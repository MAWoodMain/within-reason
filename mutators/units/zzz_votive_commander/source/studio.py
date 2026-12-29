"""Import the actual Order S3Os into Blender. See the faction README for commands."""
import argparse
import json
import struct
import sys
from pathlib import Path

import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[1]


def coating():
    """Combine the player's team paint with the two packed BAR texture maps."""
    mat = bpy.data.materials.new("Saint Vesper • field enamel")
    if not mat.node_tree:
        mat.use_nodes = True
    nodes = mat.node_tree.nodes
    link = mat.node_tree.links.new
    shader = nodes.get("Principled BSDF")
    shader.inputs["Roughness"].default_value = .36

    def texture(index, y):
        node = nodes.new("ShaderNodeTexImage")
        node.location = (-1050, y)
        node.image = bpy.data.images.load(str(ROOT / "unittextures" / f"zzz_votive_{index}.png"))
        node.image.alpha_mode = 'CHANNEL_PACKED'
        if index == 2:
            node.image.colorspace_settings.name = 'Non-Color'
        node.image.pack()
        return node

    diffuse = texture(1, 350)
    masks = nodes.new("ShaderNodeSeparateColor")
    masks.location = (-700, -110)
    link(texture(2, -100).outputs["Color"], masks.inputs[0])
    paint = nodes.new("ShaderNodeMixRGB")
    paint.label = "Team paint"
    paint.location = (-685, 330)
    paint.inputs[2].default_value = (.46, .012, .024, 1)
    link(diffuse.outputs["Alpha"], paint.inputs[0])
    link(diffuse.outputs["Color"], paint.inputs[1])
    link(paint.outputs[0], shader.inputs["Base Color"])
    link(diffuse.outputs["Color"], shader.inputs["Emission Color"])
    for i, (socket, gain) in enumerate([("Emission Strength", 11), ("Metallic", 2.3)]):
        scale = nodes.new("ShaderNodeMath")
        scale.operation = 'MULTIPLY'
        scale.location = (-420, -70 - 200*i)
        scale.inputs[1].default_value = gain
        link(masks.outputs[i], scale.inputs[0])
        link(scale.outputs[0], shader.inputs[socket])
    return mat


def import_unit(path, group, mat):
    """Read the triangulated S3O format emitted by write_s3o, retaining empty pivots."""
    data = path.read_bytes()
    magic, version, radius, height, *rest = struct.unpack_from("<12si5f4i", data)
    assert magic == b'Spring unit\0' and version == 0
    points = []

    def piece(offset, parent=None, origin=Vector()):
        (name, count, table, nv, verts, vtype, mode, ni, indices, _, x, y, z) = struct.unpack_from(
            "<10i3f", data, offset)
        assert vtype == mode == 0 and ni % 3 == 0
        title = data[name:data.index(0, name)].decode("ascii")
        local = Vector((x, -z, y))
        pos = origin + local
        mesh = None
        if nv:
            mesh = bpy.data.meshes.new(title)
            # S3O duplicates corners at hard edges. Weld positions while retaining
            # loop UVs so each plate remains editable and adjacent UV islands stay split.
            coords, mapping, uv = {}, [], []
            for x, y, z, _, _, _, u, v in struct.iter_unpack("<8f", data[verts:verts+32*nv]):
                xyz = (x, -z, y)
                mapping.append(coords.setdefault(xyz, len(coords)))
                uv.append((u, 1-v))
            points.extend(pos + Vector(v) for v in coords)
            order = struct.unpack_from(f"<{ni}I", data, indices)
            faces = [tuple(mapping[j] for j in order[i:i+3]) for i in range(0, ni, 3)]
            mesh.from_pydata(list(coords), [], faces)
            mesh.materials.append(mat)
            mesh.uv_layers.new().uv.foreach_set("vector", [n for j in order for n in uv[j]])
            mesh.update()
        obj = bpy.data.objects.new(title, mesh)
        obj["piece"] = title
        group.objects.link(obj)
        obj.parent = parent
        obj.location = local
        if not mesh:
            obj.empty_display_size = radius * .02
        for child in struct.unpack_from(f"<{count}I", data, table):
            piece(child, obj, pos)
        return obj

    root = piece(rest[3])
    low, high = [Vector(tuple(fn(a) for a in zip(*points))) for fn in (min, max)]
    return root, points, low, high


def build_scene(uid, name, mat, studio, size, samples):
    scene = bpy.data.scenes.new(name)
    group = bpy.data.collections.new(name)
    scene.collection.children.link(group)
    scene.collection.children.link(studio)
    group.asset_mark()
    root, points, low, high = import_unit(ROOT / "objects3d" / (uid + ".s3o"), group, mat)
    scale = 4 / max(high - low)
    root.scale *= scale
    shift = Vector(((low.x+high.x)*.5, (low.y+high.y)*.5, low.z)) * scale
    root.location = root.location * scale - shift
    camera = bpy.data.cameras.new(name)
    eye = bpy.data.objects.new("Portrait", camera)
    scene.collection.objects.link(eye)
    scene.camera = eye
    camera.type = 'ORTHO'
    # Frame every limb and antenna, including long horizontal weapons.
    direction = Vector((.55, -1, .32 if high.z-low.z > (high.y-low.y)*.9 else .64)).normalized()
    rotation = direction.to_track_quat('Z', 'Y')
    eye.rotation_euler = rotation.to_euler()
    projected = [rotation.inverted() @ (p * scale - shift) for p in points]
    lo, hi = [Vector(tuple(fn(a) for a in zip(*projected))) for fn in (min, max)]
    camera.ortho_scale = max((hi-lo).xy) * 1.14
    eye.location = direction * 12 + rotation @ ((hi+lo)*.5)
    scene.world = bpy.data.worlds[0]
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = samples
    scene.cycles.max_bounces = 3
    scene.cycles.use_denoising = True
    scene.render.resolution_x = scene.render.resolution_y = size
    scene.render.resolution_percentage = 100
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.look = 'AgX - Medium High Contrast'
    scene.render.image_settings.file_format = 'PNG'
    return scene


def lights():
    stage = bpy.data.collections.new("Studio")
    world = bpy.data.worlds.new("Foundry")
    world.color = (.16, .21, .34)
    if world.node_tree:
        world.node_tree.nodes["Background"].inputs["Color"].default_value = (*world.color, 1)
    bpy.ops.mesh.primitive_plane_add(size=200, location=(0, 0, -.005))
    floor = bpy.context.object
    stage.objects.link(floor)
    mat = bpy.data.materials.new("Basalt")
    mat.diffuse_color = (.016, .021, .034, 1)
    if not mat.node_tree:
        mat.use_nodes = True
    surface = mat.node_tree.nodes.get("Principled BSDF")
    surface.inputs["Base Color"].default_value = mat.diffuse_color
    surface.inputs["Roughness"].default_value = .68
    floor.data.materials.append(mat)
    for name, pos, color, power, size in [
        ("Key", (-4,-5,7), (1,.79,.55), 1200, 4),
        ("Fill", (5,-4,4), (.55,.73,1), 700, 3),
        ("Edge", (-2,4,5), (.36,.66,1), 1600, 2.5),
        ("Furnace", (4,3,2), (1,.32,.09), 500, 2),
    ]:
        lamp = bpy.data.lights.new(name, 'AREA')
        lamp.energy, lamp.color, lamp.size = power, color, size
        ob = bpy.data.objects.new(name, lamp)
        stage.objects.link(ob)
        ob.location = pos
        ob.rotation_euler = (Vector((0,0,1.6))-ob.location).to_track_quat('-Z','Y').to_euler()
    return stage


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--size", type=int, default=800)
    parser.add_argument("--samples", type=int, default=12)
    parser.add_argument("--render", nargs="*", default=[])
    parser.add_argument("--save", action="store_true", help="Save a scene for every unit")
    args = parser.parse_args(sys.argv[sys.argv.index("--")+1:])
    args.out.mkdir(parents=True, exist_ok=True)
    data = ROOT.parents[1] / "features/factions/language/en/zzz_votive.json"
    names = {"zzz_votive_commander":"High Cantor", **json.loads(data.read_text())["units"]["names"]}
    wanted = {"zzz_votive_"+key for key in args.render}
    if wanted - names.keys() or not (wanted or args.save):
        parser.error("Specify --save or --render with valid short unit IDs")
    bpy.ops.wm.read_factory_settings(use_empty=True)
    blank = bpy.context.scene
    stage = lights()
    mat = coating()
    scenes = {}
    for uid, name in names.items():
        if args.save or uid in wanted:
            scenes[uid] = build_scene(uid, name, mat, stage, args.size, args.samples)
    bpy.context.window.scene = next(iter(scenes.values()))
    bpy.data.scenes.remove(blank)
    if args.save:
        for area in bpy.context.screen.areas:
            if area.type == 'VIEW_3D':
                area.spaces.active.region_3d.view_perspective = 'CAMERA'
                area.spaces.active.overlay.show_overlays = False
                area.spaces.active.shading.type = 'MATERIAL'
        bpy.ops.wm.save_as_mainfile(filepath=str(args.out.resolve() / "Saint Vesper.blend"), compress=True)
    for uid, scene in scenes.items():
        if uid in wanted:
            scene.render.filepath = str(args.out.resolve() / (uid[11:] + ".png"))
            bpy.ops.render.render(scene=scene.name, write_still=True)


if __name__ == "__main__":
    main()
