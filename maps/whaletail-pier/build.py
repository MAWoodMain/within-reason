#!/usr/bin/env python3
"""Build the Whaletail Pier standalone Recoil archive without MapConv."""

import argparse
from io import BytesIO
from pathlib import Path
import re
import struct
import subprocess
from tempfile import TemporaryDirectory

import numpy as np
from PIL import Image
from board import ROUTE, WORLD, basic_chart, elevation, surface_mask

HERE = Path(__file__).resolve().parent
ARCHIVE_NAME = "whaletail_pier_1.0.sd7"
SQUARE_SIZE, TILE_SIZE = 8, 32
SMF_WIDTH = WORLD // SQUARE_SIZE
MIN_HEIGHT, MAX_HEIGHT = -120.0, 120.0
MAP_HEADER = struct.Struct("<16s7i2f7i")
TILE_HEADER = struct.Struct("<16s4i")
TILE_BYTES = 680
MINIMAP_BYTES = 699048


def check_layout():
    layouts = HERE.parents[1] / "mutators" / "tower-defense" / "luarules" / "configs" / "zzz_td_layouts.lua"
    pier = layouts.read_text().split("whaletail_pier = {", 1)[1]
    cells, lanes = pier.split("lanes = {", 1)
    rows = tuple(re.findall(r'"([PTSWE]+)"', cells))
    route = lanes.split("waypoints = {", 1)[1].split("\n\t\t\t\t}", 1)[0]
    points = tuple(
        (float(x), float(z))
        for x, z in re.findall(r"gx\s*=\s*([\d.]+),\s*gz\s*=\s*([\d.]+)", route)
    )
    if rows != surface_mask() or points != ROUTE:
        raise ValueError("Whaletail Pier terrain mask or waypoints differ from the TD layout")


def bc1(image):
    """Pillow's DDS encoder returns the raw BC1 blocks after its header."""
    with BytesIO() as dds:
        image.save(dds, format="DDS", pixel_format="DXT1")
        encoded = dds.getvalue()
    if encoded[84:88] != b"DXT1":
        raise RuntimeError("Expected a BC1-compressed DDS")
    return encoded[128:]


def tile_levels(image):
    """Reorder the BC1 blocks of each mip into world-space SMT tiles."""
    tile_count = WORLD // TILE_SIZE
    levels = []
    for mip in range(4):
        dimension = WORLD >> mip
        blocks_in_tile = (TILE_SIZE >> mip) // 4
        bc_image = image.resize((dimension, dimension), Image.Resampling.LANCZOS)
        blocks = np.frombuffer(bc1(bc_image), dtype=np.uint8).reshape(
            tile_count, blocks_in_tile, tile_count, blocks_in_tile, 8
        )
        tiles = blocks.transpose(0, 2, 1, 3, 4).reshape(tile_count ** 2, -1)
        levels.append(tiles)
    return np.concatenate(levels, axis=1)


def write_tiles(path, image):
    # Recoil's tile index refers to the deduplicated SMT order. Use a void
    # dtype to compare exact bytes without treating them as text.
    tiles = tile_levels(image)
    unique_tiles, indices = np.unique(tiles.view(f"V{TILE_BYTES}"), return_inverse=True)
    tile_count = len(unique_tiles)
    with path.open("wb") as stream:
        stream.write(TILE_HEADER.pack(b"spring tilefile", 1, tile_count, TILE_SIZE, 1))
        stream.write(unique_tiles.tobytes())
    return struct.pack("<3i", 1, tile_count, tile_count) + path.name.encode("ascii") + b"\0" + indices.astype("<i4").tobytes()


def write_smf(path, chart, tile_index, features):
    heights = elevation()
    height_map = np.rint((heights - MIN_HEIGHT) * (65536 / (MAX_HEIGHT - MIN_HEIGHT))).astype("<u2").tobytes()
    type_map = bytes((SMF_WIDTH // 2) ** 2)
    metal_map = bytes((SMF_WIDTH // 2) ** 2)
    grass_map = bytes((SMF_WIDTH // 4) ** 2)
    minimap = b"".join(
        bc1(chart.resize((size, size), Image.Resampling.LANCZOS))
        for size in (1024, 512, 256, 128, 64, 32, 16, 8, 4)
    )
    assert len(minimap) == MINIMAP_BYTES
    extra = struct.pack("<3i", 12, 1, MAP_HEADER.size + 12)
    data = (grass_map, height_map, type_map, tile_index, minimap, metal_map, features)
    offsets = []
    offset = MAP_HEADER.size + len(extra)
    for blob in data:
        offsets.append(offset)
        offset += len(blob)
    header = MAP_HEADER.pack(
        b"spring map file", 1, 0x57545010, SMF_WIDTH, SMF_WIDTH, SQUARE_SIZE,
        SQUARE_SIZE, TILE_SIZE, MIN_HEIGHT, MAX_HEIGHT, *offsets[1:], 1
    )
    path.write_bytes(header + extra + b"".join(data))


def archive(root, destination):
    files = sorted(str(path.relative_to(root)) for path in root.rglob("*") if path.is_file())
    # Disable file timestamps and solid blocks. The launcher and game server
    # can pin a digest, while the engine can independently read each member.
    with TemporaryDirectory(prefix="whaletail-archive-", dir=destination.parent) as tmp:
        staged = Path(tmp) / destination.name
        subprocess.run(
            ["7z", "a", "-t7z", "-mx=7", "-mmt=1", "-ms=off", "-mtc=off", "-mta=off", "-mtm=off", "-bb0", str(staged), *files],
            cwd=root, check=True, stdout=subprocess.DEVNULL,
        )
        staged.replace(destination)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path)
    parser.add_argument("--preview", type=Path)
    parser.add_argument("--preview-only", action="store_true")
    parser.add_argument("--flat-test", action="store_true", help="create a test-textured engineering build")
    args = parser.parse_args()

    check_layout()
    destination = HERE.parents[1] / ".test-sandbox" / "whaletail-flat" if args.flat_test else HERE
    output = (args.output or destination / ARCHIVE_NAME).resolve()
    preview = args.preview or destination / "preview.webp"
    if args.flat_test:
        surface = chart = basic_chart()
    else:
        from artwork import paint_pier
        surface, chart = paint_pier()
    preview.parent.mkdir(parents=True, exist_ok=True)
    chart.resize((1200, 1200), Image.Resampling.LANCZOS).save(preview, quality=90)
    if args.preview_only:
        return

    output.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(prefix="whaletail-map-") as tmp:
        root = Path(tmp)
        (root / "maps").mkdir()
        (root / "mapinfo.lua").write_bytes((HERE / "mapinfo.lua").read_bytes())
        Image.new("RGB", (32, 32), (127, 127, 127)).save(root / "maps" / "whaletail_detail.png")
        if args.flat_test:
            features = struct.pack("<2i", 0, 0)
        else:
            from scenery import write_scenery
            features = write_scenery(root)
        tile_index = write_tiles(root / "maps" / "whaletail_pier.smt", surface)
        write_smf(root / "maps" / "whaletail_pier.smf", chart, tile_index, features)
        archive(root, output)
    print(f"Built {output} ({output.stat().st_size:,} bytes)")


if __name__ == "__main__":
    main()
