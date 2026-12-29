"""Render native tower assets and pack editable scenes with Blender 5.3.

blender -b --factory-startup -t 6 --python-exit-code 1 -P scripts/td_evolutions/studio.py -- flak
Leave out the suffix to render every model. Add --angles for side and overhead views.
"""
import argparse
from math import cos, sin, radians
from pathlib import Path
import struct
import sys

import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[2]
PACK = ROOT / "mutators/tower-defense"
OUT = ROOT / ".test-sandbox/td-art"
PITCH = {"springneedle": -.31, "spoolspinner": -.14, "confettimortar": -.84,
         "rivetpress": -.22, "kitereel": -.51, "skylance": -.66, "flak": -.52,
         "cir": -.36, "mercury": -.64, "guard": -.31, "pun": -.24, "anni": -.12}
RED = {"twin", "pun", "vipe", "doom"}
FAIR = {"springneedle", "spoolspinner", "confettimortar", "rivetpress",
        "kitereel", "skylance", "lanternhouse"}


def material(name):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    tree = mat.node_tree

    def node(kind, x, y):
        n = tree.nodes.new('ShaderNode' + kind)
        n.location = (x, y)
        return n
    return mat, tree.nodes['Principled BSDF'], node, tree.links.new


def finish(key, maps):
    mat, bsdf, node, link = material("Paint, metal and signal lamps")
    tex, data = node("TexImage", -1400, 440), node("TexImage", -1400, 20)
    for image, filename in zip((tex, data), maps):
        image.image = bpy.data.images.load(str(PACK / "unittextures" / filename))
        image.image.alpha_mode = "CHANNEL_PACKED"
        image.image.pack()
        image.image.colorspace_settings.name = "Non-Color"
    team = node("MixRGB", -970, 540)
    team.label = "Team paint"
    link(tex.outputs["Alpha"], team.inputs[0])
    link(tex.outputs["Color"], team.inputs[1])
    team.inputs[2].default_value = ((.22, .77, .68, 1) if key in FAIR else
                                    (.88, .2, .16, 1) if key in RED else (.16, .42, .92, 1))
    # BAR mixes the mask into the stored RGB values before linearization.
    gamma = node('Gamma', -720, 540)
    gamma.inputs['Gamma'].default_value = 2.2
    link(team.outputs[0], gamma.inputs[0])
    link(gamma.outputs[0], bsdf.inputs['Base Color'])
    link(gamma.outputs[0], bsdf.inputs['Emission Color'])
    split = node("SeparateColor", -980, 110)
    link(data.outputs["Color"], split.inputs[0])
    strength = node('Math', -704, -220)
    strength.operation = "MULTIPLY"
    strength.inputs[1].default_value = 5.5
    link(split.outputs["Red"], strength.inputs[0])
    link(strength.outputs[0], bsdf.inputs["Emission Strength"])
    link(split.outputs["Green"], bsdf.inputs["Metallic"])
    link(split.outputs["Blue"], bsdf.inputs["Roughness"])
    return mat


def read_tower(path, key):
    raw = path.read_bytes()

    def text(offset):
        return raw[offset:raw.index(b'\0', offset)].decode("ascii")
    root, _, t1, t2 = struct.unpack_from('<4i', raw, 36)
    mat = finish(key, (text(t1), text(t2)))
    hierarchy = bpy.data.collections.new(f"Tower • {key}")
    bpy.context.scene.collection.children.link(hierarchy)
    models = []

    def build(offset, parent):
        name, nc, co, nv, vo, _, _, ni, io, _, x, y, z = struct.unpack_from('<10i3f', raw, offset)
        name = text(name)
        mesh = None
        if nv:
            verts = list(struct.iter_unpack('<8f', raw[vo:vo + nv*32]))
            faces = list(struct.iter_unpack('<3I', raw[io:io + ni*4]))
            mesh = bpy.data.meshes.new(name)
            mesh.from_pydata([(v[0], -v[2], v[1]) for v in verts], [], faces)
            uv = mesh.uv_layers.new()
            # V=0 is the first scanline of the S3O atlas.
            uv.uv.foreach_set('vector', [u for tri in faces for i in tri
                                         for u in (verts[i][6], 1 - verts[i][7])])
            mesh.materials.append(mat)
            mesh.update()
        obj = bpy.data.objects.new(name, mesh)
        hierarchy.objects.link(obj)
        obj.parent = parent
        obj.location = (x, -z, y)
        if name == "pitch":
            obj.rotation_euler.x = PITCH.get(key, 0)
        if mesh:
            models.append(obj)
        for child in struct.unpack_from(f'<{nc}i', raw, co):
            build(child, obj)
    build(root, None)
    bpy.context.view_layer.update()
    return [o.matrix_world @ v.co for o in models for v in o.data.vertices]


def studio(scene, size):
    world = bpy.data.worlds.new("Blue hour")
    scene.world = world
    world.color = (.36, .42, .56)
    bpy.ops.mesh.primitive_plane_add(size=size*22, location=(0, 0, -.01))
    mat, bsdf, node, link = material("Basalt")
    grain = node("TexNoise", -992, 260)
    grain.inputs['Scale'].default_value = 2800
    grain.inputs['Detail'].default_value = 2
    tone = node("ValToRGB", -590, 250)
    tone.color_ramp.elements[0].color = (.002, .004, .009, 1)
    tone.color_ramp.elements[1].color = (.032, .041, .062, 1)
    grain.inputs['Roughness'].default_value = .5
    veins = node("TexNoise", -996, -144)
    veins.inputs['Scale'].default_value = 90
    veins.inputs['Detail'].default_value = 3
    layers = node("MixRGB", -782, 154)
    layers.inputs[0].default_value = .38
    link(grain.outputs[0], layers.inputs[1])
    link(veins.outputs[0], layers.inputs[2])
    tone.color_ramp.elements[0].position = .24
    tone.color_ramp.elements[1].position = .78
    link(layers.outputs[0], tone.inputs[0])
    link(tone.outputs[0], bsdf.inputs["Base Color"])
    bump = node("Bump", -542, -12)
    bump.inputs["Strength"].default_value = .5
    bump.inputs["Distance"].default_value = .002 * size
    link(grain.outputs[0], bump.inputs["Height"])
    link(bump.outputs[0], bsdf.inputs['Normal'])
    bsdf.inputs['Roughness'].default_value = .84
    bpy.context.object.data.materials.append(mat)

    def light(name, pos, width, power, color):
        lamp = bpy.data.lights.new(name, 'AREA')
        lamp.shape = 'DISK'
        lamp.color = color
        lamp.size = width * size
        lamp.energy = power * (size ** 2)
        obj = bpy.data.objects.new(name, lamp)
        scene.collection.objects.link(obj)
        obj.location = Vector(pos) * size
        obj.rotation_euler = (Vector((0, 0, .4)) - Vector(pos)).to_track_quat('-Z', 'Y').to_euler()
    light("Softbox", (-1.1, -1.4, 1.9), 1.4, 69, (1, .86, .68))
    light("Fill", (1.25, -.7, .94), 1.4, 26, (.52, .72, 1))
    light("Strip", (-1.4, .35, .85), .48, 22, (1, .70, .39))
    light("Edge", (.35, 1.3, 1.6), .72, 82, (.54, .78, 1))
    bpy.ops.object.camera_add()
    scene.camera = bpy.context.object
    scene.camera.data.type = 'ORTHO'
    scene.camera.data.clip_end = size * 50


def bloom(scene):
    tree = bpy.data.node_groups.new('Lens glow', 'CompositorNodeTree')
    scene.compositing_node_group = tree
    tree.interface.new_socket(name="Image", in_out='OUTPUT', socket_type='NodeSocketColor')
    src = tree.nodes.new('CompositorNodeRLayers')
    glare = tree.nodes.new('CompositorNodeGlare')
    out = tree.nodes.new('NodeGroupOutput')
    src.location.x, glare.location.x, out.location.x = -580, -240, 140
    glare.inputs["Type"].default_value = "Fog Glow"
    glare.inputs["Strength"].default_value = .26
    glare.inputs["Threshold"].default_value = 1.6
    glare.inputs["Size"].default_value = .3
    tree.links.new(src.outputs["Image"], glare.inputs["Image"])
    tree.links.new(glare.outputs["Image"], out.inputs["Image"])


def setup(key, args):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = args.samples
    scene.cycles.max_bounces = 3
    scene.cycles.use_denoising = True
    scene.cycles.use_adaptive_sampling = True
    scene.render.threads_mode = "FIXED"
    scene.render.threads = args.threads
    scene.render.resolution_x = scene.render.resolution_y = args.size
    scene.render.resolution_percentage = 100
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.look = 'AgX - Medium High Contrast'
    points = read_tower(PACK / "objects3d" / f"zzz_td_evo_{key}.s3o", key)
    size = max(max(p[i] for p in points) - min(p[i] for p in points) for i in range(3))
    studio(scene, size)
    bloom(scene)

    def portrait(yaw, elevation, suffix):
        a, h = radians(yaw), radians(elevation)
        toward = Vector((sin(a)*cos(h), -cos(a)*cos(h), sin(h)))
        cam = scene.camera
        q = (-toward).to_track_quat('-Z', 'Y')
        rot = q.inverted()
        camera_pts = [rot @ pt for pt in points]
        lo, hi = zip(*[(min(p[i] for p in camera_pts), max(p[i] for p in camera_pts))
                       for i in range(3)])
        cam.rotation_euler = q.to_euler()
        center = q @ ((Vector(lo) + Vector(hi)) / 2)
        cam.location = center + toward * (size * 4)
        cam.data.ortho_scale = max(hi[i] - lo[i] for i in range(2)) / .84
        scene.render.filepath = f"//{key}{suffix}.png"
        if not suffix:
            # Frame the tower itself when the project opens in the editor.
            bpy.ops.object.select_all(action='DESELECT')
            layout = bpy.data.screens.get("Layout") or bpy.data.screens[0]
            for area in layout.areas:
                if area.type == "VIEW_3D":
                    view = area.spaces.active
                    view.region_3d.view_location = center
                    view.region_3d.view_distance = size * 2
                    view.region_3d.view_rotation = q
                    view.region_3d.view_perspective = 'ORTHO'
                    view.overlay.show_overlays = False
                    view.shading.type = 'MATERIAL'
                    view.shading.use_scene_lights = True
                    view.shading.use_scene_world = True
            bpy.context.preferences.filepaths.save_version = 0
            bpy.ops.wm.save_as_mainfile(filepath=str(OUT / f"{key}.blend"), compress=True)
        bpy.ops.render.render(write_still=True)
    portrait(-50, 27, '')
    if args.angles:
        portrait(90, 12, '-side')
        portrait(30, 70, '-top')


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("suffix", nargs="*")
    parser.add_argument("--size", type=int, default=560)
    parser.add_argument("--samples", type=int, default=14)
    parser.add_argument("--threads", type=int, default=6)
    parser.add_argument("--angles", action="store_true")
    args = parser.parse_args(sys.argv[sys.argv.index("--")+1:] if "--" in sys.argv else [])
    OUT.mkdir(exist_ok=True, parents=True)
    available = sorted(p.stem.removeprefix("zzz_td_evo_") for p in (PACK / "objects3d").glob("zzz_td_evo_*.s3o"))
    for key in args.suffix or available:
        if key not in available:
            parser.error(f"Unknown tower {key}")
        setup(key, args)
