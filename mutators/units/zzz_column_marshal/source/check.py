"""Check the Dust Column asset set. Run python3 -B source/check.py from the unit folder."""
import argparse
import json
import struct
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT.parents[2] / "scripts/moba_assets"))
from s3o_lib import validate_s3o

MAPS = ("zzz_column_1.png", "zzz_column_2.png")
FACTORIES = {
    "zzz_column_" + name for name in (
        "barracks", "motor_pool", "arsenal", "foundry",
        "airstrip", "aerodrome", "wharf", "drydock",
    )
}


def check_model(path):
    info = validate_s3o(path, *MAPS)
    required = {"base"}
    if path.stem in FACTORIES:
        required.update(("pad", "nano", "radar"))
    if path.stem == "zzz_column_marshal":
        required.update(("turret", "barrel", "flare", "whip", "boom", "nano"))
        required.update(f"wheel{i}{side}" for i in range(4) for side in "lr")
    if path.stem == "zzz_column_engineer":
        # The siege engineer shares the Dust Worker's walking and digging script.
        required.update(("turret", "body0", "barrel", "flare", "thigh0l", "thigh0r", "knee0l", "knee0r"))
    if path.stem.startswith("zzz_column_sea_"):
        if path.stem in {"zzz_column_sea_welder", "zzz_column_sea_salvager"}:
            required.update(("crane", "jib", "nano"))
        else:
            # The ship script indexes each independently rotating gun from 1.
            count = max(1, sum(name.startswith("ring") for name in info["pieces"]))
            required.update(f"{part}{i}" for part in ("ring", "rack", "flare")
                            for i in range(1, count + 1))
    missing = required.difference(info["pieces"])
    if missing:
        raise ValueError(f"missing animation pieces {sorted(missing)}")
    return info


def check_png(path):
    with Image.open(path, formats=["PNG"]) as image:
        image.load()
        if path.name in MAPS:
            if image.mode != "RGBA" or image.size != (3072, 128):
                raise ValueError("expected 24 RGBA texture tiles of 128 × 128 pixels")
            alpha = image.getextrema()[3]
            if path.name == MAPS[0] and alpha != (0, 255):
                raise ValueError("missing team-color mask")
            if path.name == MAPS[1] and alpha != (255, 255):
                raise ValueError("unexpected transparent material")
        else:
            if image.size != (128, 128):
                raise ValueError("expected a 128 × 128 build icon")
            if not image.getbbox() or image.convert("RGB").getcolors(1):
                raise ValueError("blank build icon")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--partial", action="store_true", help="check only already exported assets")
    partial = parser.parse_args().partial
    models = {p.stem for p in (ROOT / "objects3d").glob("zzz_column_*.s3o")}
    icons = {p.stem for p in (ROOT / "unitpics").glob("zzz_column_*.png")}
    if not models:
        sys.exit("No Dust Column meshes found")
    expected = models | icons
    if not partial:
        expected.update(FACTORIES, {"zzz_column_marshal", "zzz_column_engineer"})
        for group in ("air", "base", "heavy", "navy", "strategy", "support"):
            manifest = ROOT / "source" / (group + ".json")
            names = json.loads(manifest.read_text(encoding="utf-8"))["units"]["names"]
            expected.update(name for name in names if name.startswith("zzz_column_"))

    errors = []
    pieces = triangles = 0
    for uid in sorted(expected):
        try:
            info = check_model(ROOT / "objects3d" / (uid + ".s3o"))
            pieces += len(info["pieces"])
            triangles += info["triangles"]
        except (OSError, ValueError, struct.error, RecursionError) as exc:
            errors.append(f"{uid}: {exc}")
    for path in [ROOT / "unittextures" / name for name in MAPS] + [
        ROOT / "unitpics" / (uid + ".png") for uid in sorted(expected)
    ]:
        try:
            check_png(path)
        except (OSError, ValueError) as exc:
            errors.append(f"{path.name}: {exc}")
    if errors:
        sys.exit("\n".join(errors))
    print(f"{len(models)} models, {pieces} pieces, {triangles:,} triangles, {len(icons)} icons, {len(MAPS)} textures OK")


if __name__ == "__main__":
    main()
