"""Rebuild mission-only models, textures, icons, translations and manifest."""

import json
from pathlib import Path
import sys

from PIL import Image, ImageDraw
import numpy as np

ROOT = Path(__file__).resolve().parents[3]
PACK = ROOT / "mutators/last-toll"
sys.path.insert(0, str(ROOT / "mutators/units/zzz_votive_commander/source"))
from votive import tex, spec, lib, render, skin, wood, fatigue  # noqa: E402
import vehicles  # noqa: E402

# Key, display name, role, tactical description, radius, height.
CAST = [
    ("suit", "Forty-One", "ground", "Repair the empty training suit to reveal the tram route.", 20, 27),
    ("lift", "Freight Lift", "utility", "Light the two yards and secure the loading deck.", 60, 84),
    ("train", "Turnspit", "ground", "Rack locomotive. Open a route across the gorge.", 30, 29),
    ("fare", "Fare House", "utility", "Tram depot. Bring Turnspit to the ticket counter.", 52, 50),
    ("jack", "Copper Jack", "ground", "Feed cable to both transformer pads.", 22, 26),
    ("switch", "Weigh Switch", "utility", "Divert mill power to the pump starter.", 53, 60),
    ("plumb", "Plumb", "naval", "Survey submarine. Follow the island cable.", 26, 24),
    ("eye", "Needle Eye", "defense", "Hostile rangefinder. Sever its cable or destroy the tower.", 54, 76),
    ("sister", "Still Sister", "ground", "Park the listening rig by the well.", 25, 40),
    ("well", "Listening Well", "utility", "Silence the hammers to hear the taps.", 51, 52),
    ("kite", "Kite", "air", "Twin-boom rescue plane. Keep the corridor clear.", 32, 21),
    ("school", "Windlass School", "utility", "Cliffside classrooms with a folding rescue dock.", 54, 62),
    ("clerk", "The Clerk", "ground", "Carry the archive copy to the rail exit.", 22, 24),
    ("vault", "Carbon Vault", "utility", "Personnel archive. Repair the shutters to recover the carbon.", 51, 55),
    ("assessor", "The Assessor", "experimental", "Cortex bucket dredger. Trap its tracks in molten iron.", 84, 80),
    ("hall", "Casting Hall", "utility", "Turn the ladle to pour across a spill channel.", 55, 57),
    ("car", "Night Car", "ground", "Deliver the new watch and bring the old crew home.", 29, 28),
    ("pump", "Heart Pump", "utility", "Refit the service yard and relieve the watch.", 54, 50),
]
MAPS = ("zzz_lt_1.png", "zzz_lt_2.png")


def atlas():
    # Unused skin and cloth slots become the yard signs and cab plates.
    for i, text in [(skin, "17"), (wood, "41"), (fatigue, "40")]:
        sign = Image.new("RGB", (128, 128), "#151b27")
        pen = ImageDraw.Draw(sign)
        pen.rectangle((5, 5, 122, 122), outline="#ad6a30", width=6)
        pen.text((64, 64), text, fill="#ffe6ab", font=lib._load_font(77, True), anchor="mm")
        tex[:, i * 128 : (i + 1) * 128, :3] = np.asarray(sign)
    for img, name in zip((tex, spec), MAPS):
        Image.fromarray(img).save(PACK / "unittextures" / name)


def manifest():
    units = []
    labels = dict(names={}, descriptions={})
    for key, name, category, description, *_ in CAST:
        uid = "zzz_lt_" + key
        labels["names"][uid] = name
        labels["descriptions"][uid] = description
        kind = "building" if category in ("utility", "defense") else "unit"
        files = [
            "units/zzz_lt_assets.lua",
            f"objects3d/{uid}.s3o",
            *["unittextures/" + t for t in MAPS],
            f"unitpics/{uid}.png",
            "scripts/zzz_lt_assets.lua",
        ]
        units.append(dict(id=uid, name=name, kind=kind, category=category, description=description, files=files))
    meta = dict(
        id="lasttoll",
        kind="mode",
        name="The Forty-First Answer",
        shortName="BYAR",
        version="lasttoll-v2",
        mutator="WithinReasonLastToll",
        description="Lead the Order of the Last Toll through nine solo or co-op missions in Mercy Basin.",
        units=units,
    )
    (PACK / "pack.json").write_text(json.dumps(meta, indent=2) + "\n")
    (PACK / "language/en/zzz_lt_assets.json").write_text(json.dumps(dict(units=labels), indent=2) + "\n")


def model(key):
    if key == "assessor":
        from dredger import assessor

        return assessor()
    if hasattr(vehicles, key):
        return getattr(vehicles, key)()
    import buildings

    return getattr(buildings, key)()


def main():
    for folder in ("objects3d", "unitpics", "unittextures", "language/en"):
        (PACK / folder).mkdir(parents=True, exist_ok=True)
    atlas()
    manifest()
    selected = [row for row in CAST if not sys.argv[1:] or row[0] in sys.argv[1:]]
    assert selected
    sheet = Image.new("RGB", (1200, 243 * ((len(selected) + 1) // 2)), "#111620")
    draw = ImageDraw.Draw(sheet)
    for i, (key, name, _, desc, radius, height) in enumerate(selected):
        unit = model(key)
        path = PACK / "objects3d" / ("zzz_lt_" + key + ".s3o")
        center = (0, 0 if key == "plumb" else height / 2, 0)
        lib.write_s3o(path, unit, *MAPS, radius, height, center)
        lib.validate_s3o(path, *MAPS)
        icon = render(unit, -38, 256, 256).resize((128, 128), Image.Resampling.LANCZOS)
        icon.save(PACK / "unitpics" / (path.stem + ".png"))
        x, y = (i % 2) * 600, (i // 2) * 243
        for dx, angle in ((0, -38), (296, 128)):
            sheet.paste(render(unit, angle, 293, 205), (x + 6 + dx, y + 4))
        draw.text((x + 20, y + 213), name, font=lib._load_font(18, True), fill="#f2c884")
        print(path.name, path.stat().st_size, flush=True)
    out = ROOT / ".test-sandbox/last-toll-assets"
    out.mkdir(parents=True, exist_ok=True)
    sheet.save(out / "cast.jpg", quality=94)


if __name__ == "__main__":
    main()
