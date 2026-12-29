"""Verify archived height, metal, road connectivity and delivery data without Recoil."""

from hashlib import sha256
import json
from pathlib import Path
import subprocess

from PIL import Image, ImageDraw, ImageFilter
import numpy as np

from build import HEADER, LAYOUTS, VERSION
from terrain import Yard

HERE = Path(__file__).resolve().parent


def routes(yard):
    # Use a conservative, square 112-elmo clearance on dry terrain and a
    # four-connected flood fill. Keep ships and airborne insertions separate.
    dz, dx = np.gradient(yard.height, 8)
    slope = np.hypot(dx, dz)
    passable = (yard.height > 0) & (slope < np.tan(np.radians(14)))
    if yard.id == 4:
        # Both shore slopes must admit ATANK3. The island stays offshore.
        passable = (yard.height > -246) & (slope < np.tan(np.radians(16)))
        assert yard.height[280:640, 241:748].max() < -30
        assert slope[288:641, 100:900].max() < np.tan(np.radians(14))
        assert yard.height[225, 410] < -30
    region = Image.fromarray(passable.astype("uint8")).filter(ImageFilter.MinFilter(15))

    def cell(k):
        return tuple(round(i / 8) for i in yard.sites[k])

    assert region.getpixel(cell("start1")) == 1
    ImageDraw.floodfill(region, cell("start1"), 2)
    for key in yard.sites:
        island = (yard.id == 6 and key in ("c", "e")) or (yard.id == 4 and key == "a")
        assert (region.getpixel(cell(key)) == 2) != island, (yard.name, key)


def verify(number, layout, entry):
    yard = Yard(number, layout)
    path = HERE / f"lt_{number:02}_{VERSION}.sd7"
    assert entry["fileName"] == path.name and entry["version"] == VERSION
    assert entry["name"] == f"{yard.name} {VERSION}"
    assert entry["sizeBytes"] == path.stat().st_size
    assert entry["sha256"] == sha256(path.read_bytes()).hexdigest()
    smf = subprocess.check_output(
        ["7z", "e", "-so", str(path), f"maps/lt_{number:02}.smf"]
    )
    sig, ver, _, w, h, ss, scale, tile, lo, hi, h_off, _, _, _, metal_off, _, _ = (
        HEADER.unpack_from(smf)
    )
    assert sig == b"spring map file\0" and ver == 1
    assert (w * ss, h * ss, scale, tile) == (yard.w, yard.h, 8, 32)
    height = np.frombuffer(
        smf, dtype="<u2", count=(w + 1) * (h + 1), offset=h_off
    ).reshape(h + 1, w + 1)
    actual = lo + height * (hi - lo) / 65536
    assert np.abs(actual - yard.height).max() < 0.01, yard.name
    yard.height = actual
    yard.validate()
    metal = np.frombuffer(
        smf, dtype=np.uint8, count=w * h // 4, offset=metal_off
    ).reshape(h // 2, w // 2)
    assert metal.sum() == 2000 * len(yard.mines)
    for x, z in yard.mines:
        i, j = z // 16, x // 16
        assert metal[i - 2 : i + 2, j - 2 : j + 2].sum() == 2000
    routes(yard)
    print(f"{yard.name}: {yard.w} × {yard.h}, {len(yard.mines)} seams, routes OK")


if __name__ == "__main__":
    catalog = json.loads((HERE / "catalog.json").read_text())
    assert len(catalog) == len(LAYOUTS) == 9
    for i, (layout, entry) in enumerate(zip(LAYOUTS, catalog), 1):
        verify(i, layout, entry)
