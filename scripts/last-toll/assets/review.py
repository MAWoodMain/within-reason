"""Blender review scenes built directly from the campaign S3Os and their atlases."""
import json
from pathlib import Path
import shutil
import sys

import bpy

ROOT = Path(__file__).resolve().parents[3]
PACK = ROOT / "mutators/last-toll"
OUT = ROOT / ".test-sandbox/last-toll-assets"
sys.path.insert(0, str(ROOT / "mutators/units/zzz_votive_commander/source"))
import studio  # noqa: E402


def main():
    actors = json.loads((PACK / "language/en/zzz_lt_assets.json").read_text())["units"]["names"]
    requested = set(sys.argv[sys.argv.index("--") + 1:]) if "--" in sys.argv else set()
    missing = requested.difference(uid.removeprefix("zzz_lt_") for uid in actors)
    if missing:
        raise ValueError(f"No campaign models named {sorted(missing)}")

    bpy.ops.wm.read_factory_settings(use_empty=True)
    blank = bpy.context.scene
    # The Order studio reads its faction's fixed atlas names. Stage the campaign
    # atlas under those names in the scratch folder and pack it into the scene.
    studio.ROOT = OUT
    (OUT / "unittextures").mkdir(parents=True, exist_ok=True)
    for n in (1, 2):
        shutil.copyfile(PACK / f"unittextures/zzz_lt_{n}.png", OUT / f"unittextures/zzz_votive_{n}.png")
    lights = studio.lights()
    material = studio.coating()
    studio.ROOT = PACK
    scenes = {
        uid.removeprefix("zzz_lt_"): studio.build_scene(uid, title, material, lights, 850, 12)
        for uid, title in actors.items()
    }
    bpy.context.window.scene = scenes["suit"]
    bpy.data.scenes.remove(blank)
    bpy.ops.wm.save_as_mainfile(filepath=str(OUT / "Mercy Basin.blend"), compress=True)
    for key in sorted(requested):
        scene = scenes[key]
        scene.render.filepath = str(OUT / (key + ".png"))
        bpy.ops.render.render(scene=scene.name, write_still=True)


if __name__ == "__main__":
    main()
