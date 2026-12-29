#!/usr/bin/env python3
"""Bake The Forty-First Answer into nine independent Recoil SMF/SMT maps."""

import argparse
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import struct
import subprocess
from tempfile import TemporaryDirectory

import numpy as np
from PIL import Image

from terrain import Yard
from surface import paint

HERE = Path(__file__).resolve().parent
LAYOUTS = json.loads((HERE / "layouts.json").read_text())
VERSION = "1.0"
MIN_Y, MAX_Y = -240.0, 640.0
HEADER = struct.Struct("<16s7i2f7i")


# The Whaletail Pier format, generalized for rectangular industrial districts.
def bc1(image):
    with BytesIO() as stream:
        image.save(stream, format="DDS", pixel_format="DXT1")
        dds = stream.getvalue()
    if dds[84:88] != b"DXT1":
        raise ValueError("Pillow must include the DDS DXT1 encoder")
    return dds[128:]


def write_tiles(path, texture):
    cols, rows = texture.width // 32, texture.height // 32
    levels = []
    for mip in range(4):
        side = 32 >> mip
        image = (
            texture
            if not mip
            else texture.resize((cols * side, rows * side), Image.Resampling.BOX)
        )
        blocks = np.frombuffer(bc1(image), dtype=np.uint8).reshape(
            rows, side // 4, cols, side // 4, 8
        )
        levels.append(blocks.transpose(0, 2, 1, 3, 4).reshape(rows * cols, -1))
    tiles = np.concatenate(levels, axis=1)
    unique, indices = np.unique(tiles.view("V680"), return_inverse=True)
    with path.open("wb") as stream:
        stream.write(struct.pack("<16s4i", b"spring tilefile", 1, len(unique), 32, 1))
        stream.write(unique.tobytes())
    return (
        struct.pack("<3i", 1, len(unique), len(unique))
        + path.name.encode("ascii")
        + b"\0"
        + indices.astype("<i4").tobytes()
    )


def write_smf(path, yard, chart, index):
    w, h = yard.w // 8, yard.h // 8
    assert yard.height.shape == (h + 1, w + 1)
    assert yard.height.min() >= MIN_Y and yard.height.max() < MAX_Y
    heights = np.rint((yard.height - MIN_Y) * (65536 / (MAX_Y - MIN_Y))).astype("<u2")
    # 16 cells × 125 units, scaled by maxMetal=1 and the Tithe's 0.001.
    metal = np.zeros((h // 2, w // 2), dtype=np.uint8)
    for x, z in yard.mines:
        i, j = round(z / 16), round(x / 16)
        metal[i - 2 : i + 2, j - 2 : j + 2] = 125
    assert metal.sum() == len(yard.mines) * 2000
    minimap = b"".join(
        bc1(chart.resize((size, size), Image.Resampling.LANCZOS))
        for size in (1024, 512, 256, 128, 64, 32, 16, 8, 4)
    )
    assert len(minimap) == 699048
    extra = struct.pack("<3i", 12, 1, HEADER.size + 12)
    grass, types, features = bytes(w * h // 16), bytes(w * h // 4), bytes(8)
    data = [grass, heights.tobytes(), types, index, minimap, metal.tobytes(), features]
    offsets = [HEADER.size + len(extra)]
    for blob in data[:-1]:
        offsets.append(offsets[-1] + len(blob))
    header = HEADER.pack(
        b"spring map file",
        1,
        0x4C540100 + yard.id,
        w,
        h,
        8,
        8,
        32,
        MIN_Y,
        MAX_Y,
        *offsets[1:],
        1,
    )
    path.write_bytes(header + extra + b"".join(data))


def info(yard, prefix):
    template = (HERE / "mapinfo.lua.in").read_text()
    teams = []
    for i, name in enumerate(("start1", "start2", "raid1")):
        x, z = yard.sites[name]
        teams.append(f"\t\t[{i}] = {{ startPos = {{ x = {x}, z = {z} }} }},")
    return (
        template.replace("@NAME@", yard.name)
        .replace("@FILE@", prefix)
        .replace("@VERSION@", VERSION)
        .replace("@TEAMS@", "\n".join(teams))
    )


def bake(job):
    number, out, preview_only = job
    yard = Yard(number, LAYOUTS[number - 1])
    yard.validate()
    prefix = f"lt_{number:02}"
    surface, chart = paint(yard)
    chart.save(out / f"{prefix}.webp", quality=92)
    if preview_only:
        return
    target = out / f"{prefix}_{VERSION}.sd7"
    with TemporaryDirectory(prefix=prefix, dir=out) as tmp:
        root = Path(tmp)
        maps = root / "maps"
        maps.mkdir()
        (root / "mapinfo.lua").write_text(info(yard, prefix))
        rng = np.random.default_rng(617)
        detail = rng.normal(128, 9, (128, 128)).astype(np.uint8)
        Image.fromarray(detail).convert("RGB").save(maps / "lt_detail.png")
        index = write_tiles(maps / f"{prefix}.smt", surface)
        write_smf(maps / f"{prefix}.smf", yard, chart, index)
        files = sorted(
            str(path.relative_to(root)) for path in root.rglob("*") if path.is_file()
        )
        staged = root / target.name
        subprocess.run(
            [
                "7z",
                "a",
                "-t7z",
                "-mx=5",
                "-mmt=1",
                "-ms=off",
                "-mtc=off",
                "-mta=off",
                "-mtm=off",
                "-bb0",
                staged.name,
                *files,
            ],
            cwd=root,
            check=True,
            stdout=subprocess.DEVNULL,
        )
        subprocess.run(
            ["7z", "t", staged.name], cwd=root, check=True, stdout=subprocess.DEVNULL
        )
        staged.replace(target)
    print(f"Built {target.name} ({target.stat().st_size:,} bytes)", flush=True)


def catalog(out):
    entries = []
    for i, layout in enumerate(LAYOUTS, 1):
        path = out / f"lt_{i:02}_{VERSION}.sd7"
        if not path.is_file():
            return
        entries.append(
            dict(
                name=f"{layout['name']} {VERSION}",
                version=VERSION,
                fileName=path.name,
                sizeBytes=path.stat().st_size,
                sha256=sha256(path.read_bytes()).hexdigest(),
            )
        )
    (out / "catalog.json").write_text(json.dumps(entries, indent=2) + "\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("missions", nargs="*", type=int)
    parser.add_argument("--output", type=Path, default=HERE)
    parser.add_argument("--jobs", type=int, default=1)
    parser.add_argument("--preview-only", action="store_true")
    args = parser.parse_args()
    args.output.mkdir(exist_ok=True, parents=True)
    missions = sorted(set(args.missions)) or range(1, 10)
    if not all(1 <= i <= 9 for i in missions):
        parser.error("Mission numbers must be between 1 and 9")
    with ThreadPoolExecutor(max_workers=args.jobs) as pool:
        list(pool.map(bake, [(n, args.output, args.preview_only) for n in missions]))
    if not args.preview_only:
        catalog(args.output)
