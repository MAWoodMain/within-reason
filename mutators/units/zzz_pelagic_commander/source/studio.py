"""Open all Pelagic models as fully articulated Blender scenes, with packed textures."""

import argparse
import json
from pathlib import Path
import sys
import importlib.util

import bpy

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location(
    "order_studio", ROOT.parent / "zzz_votive_commander/source/studio.py"
)
studio = importlib.util.module_from_spec(spec)
spec.loader.exec_module(studio)
studio.ROOT = ROOT


def coating():
    """Port the Recoil diffuse, team paint, specular and illumination masks to Cycles."""
    mat = bpy.data.materials.new("Pressure hull • polished brass, enamel and glass")
    if not mat.node_tree:
        mat.use_nodes = True
    nodes = mat.node_tree.nodes
    link = mat.node_tree.links.new
    shader = nodes.get("Principled BSDF")
    shader.inputs["Roughness"].default_value = 0.33

    def texture(index, y):
        node = nodes.new("ShaderNodeTexImage")
        node.location = (-1050, y)
        node.image = bpy.data.images.load(
            str(ROOT / "unittextures" / f"zzz_pelagic_{index}.png")
        )
        node.image.alpha_mode = "CHANNEL_PACKED"
        if index == 2:
            node.image.colorspace_settings.name = "Non-Color"
        node.image.pack()
        return node

    diffuse = texture(1, 350)
    masks = nodes.new("ShaderNodeSeparateColor")
    masks.location = (-700, -110)
    link(texture(2, -100).outputs["Color"], masks.inputs[0])
    paint = nodes.new("ShaderNodeMixRGB")
    paint.label = "Team paint"
    paint.location = (-685, 330)
    paint.inputs[2].default_value = (0.73, 0.068, 0.009, 1)
    link(diffuse.outputs["Alpha"], paint.inputs[0])
    link(diffuse.outputs["Color"], paint.inputs[1])
    link(paint.outputs[0], shader.inputs["Base Color"])
    link(diffuse.outputs["Color"], shader.inputs["Emission Color"])
    for i, (socket, gain) in enumerate([("Emission Strength", 7), ("Metallic", 1.75)]):
        scale = nodes.new("ShaderNodeMath")
        scale.operation = "MULTIPLY"
        scale.location = (-420, -70 - 200 * i)
        scale.inputs[1].default_value = gain
        link(masks.outputs[i], scale.inputs[0])
        link(scale.outputs[0], shader.inputs[socket])
    return mat


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--size", type=int, default=800)
    parser.add_argument("--samples", type=int, default=12)
    parser.add_argument("--render", nargs="*", default=[])
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1 :])
    args.out.mkdir(parents=True, exist_ok=True)
    data = ROOT.parents[1] / "features/factions/language/en/zzz_pelagic.json"
    names = {
        "zzz_pelagic_commander": "The Harbourmaster",
        **json.loads(data.read_text())["units"]["names"],
    }
    wanted = {"zzz_pelagic_" + key for key in args.render}
    if wanted - names.keys():
        parser.error("Specify valid short unit IDs")
    bpy.ops.wm.read_factory_settings(use_empty=True)
    blank = bpy.context.scene
    stage = studio.lights()
    mat = coating()
    scenes = {}
    for uid, name in names.items():
        scenes[uid] = studio.build_scene(uid, name, mat, stage, args.size, args.samples)
    assert set(names) == {
        path.stem for path in (ROOT / "objects3d").glob("zzz_pelagic_*.s3o")
    }
    rig = {obj.get("piece") for obj in scenes["zzz_pelagic_stormbreak"].objects}
    assert {"door1", "door2", "greenlight", "orangelight", "antenna"} <= rig
    bpy.context.window.scene = next(iter(scenes.values()))
    bpy.data.scenes.remove(blank)
    for area in bpy.context.screen.areas:
        if area.type == "VIEW_3D":
            area.spaces.active.region_3d.view_perspective = "CAMERA"
            area.spaces.active.overlay.show_overlays = False
            area.spaces.active.shading.type = "MATERIAL"
    bpy.ops.wm.save_as_mainfile(
        filepath=str(args.out.resolve() / "Pelagic Assembly.blend"), compress=True
    )
    for uid, scene in scenes.items():
        if uid in wanted:
            scene.render.filepath = str(
                args.out.resolve() / (uid.removeprefix("zzz_pelagic_") + ".png")
            )
            bpy.ops.render.render(scene=scene.name, write_still=True)


if __name__ == "__main__":
    main()
