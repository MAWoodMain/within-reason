"""Render the exported production models with the repository's S3O studio rig."""
import sys
from pathlib import Path
import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from paint import UNITS, ROOT, MAPS, CACHE
sys.path.insert(0, str(ROOT.parent / "zzz_votive_commander/source"))
import studio


def enamel():
    mat = bpy.data.materials.new('Union • Safety enamel')
    if not mat.node_tree:
        mat.use_nodes = True
    nodes = mat.node_tree.nodes
    link = mat.node_tree.links.new
    shader = nodes.get("Principled BSDF")
    shader.inputs["Roughness"].default_value = .36
    textures = []
    for i, name in enumerate(MAPS):
        node = nodes.new("ShaderNodeTexImage")
        node.location = (-1024, 300-500*i)
        node.image = bpy.data.images.load(str(ROOT / "unittextures" / name))
        node.image.alpha_mode = 'CHANNEL_PACKED'
        if i:
            node.image.colorspace_settings.name = 'Non-Color'
        node.image.pack()
        textures.append(node)
    masks = nodes.new("ShaderNodeSeparateColor")
    masks.location = (-700, -150)
    link(textures[1].outputs[0], masks.inputs[0])
    paint = nodes.new("ShaderNodeMixRGB")
    paint.label = "Team paint"
    paint.location = (-685, 330)
    paint.inputs[2].default_value = (1, .23, .008, 1)
    link(textures[0].outputs["Alpha"], paint.inputs[0])
    link(textures[0].outputs[0], paint.inputs[1])
    link(paint.outputs[0], shader.inputs["Base Color"])
    link(textures[0].outputs[0], shader.inputs["Emission Color"])
    for i, (socket, gain) in enumerate([("Emission Strength", 6), ("Metallic", 2.15)]):
        scale = nodes.new("ShaderNodeMath")
        scale.operation = 'MULTIPLY'
        scale.location = (-420, -70 - 200*i)
        scale.inputs[1].default_value = gain
        link(masks.outputs[i], scale.inputs[0])
        link(scale.outputs[0], shader.inputs[socket])
    return mat


def render(uid):
    scene = bpy.data.scenes.new(UNITS[uid][1])
    group = bpy.data.collections.new(scene.name)
    scene.collection.children.link(group)
    scene.collection.children.link(stage)
    root, points, low, high = studio.import_unit(
        ROOT / 'objects3d' / ('zzz_union_'+uid+'.s3o'), group, mat)
    scale = 4 / max(high-low)
    root.scale *= scale
    root.location.z -= low.z * scale
    camera = bpy.data.cameras.new(scene.name)
    eye = bpy.data.objects.new('Studio', camera)
    scene.collection.objects.link(eye)
    scene.camera = eye
    camera.type = 'ORTHO'
    scene.world = bpy.data.worlds[0]
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 8
    scene.cycles.max_bounces = 3
    scene.cycles.use_denoising = True
    scene.render.resolution_x = scene.render.resolution_y = 480
    scene.render.resolution_percentage = 100
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.exposure = -.4
    scene.view_settings.look = 'AgX - Medium High Contrast'
    scene.render.image_settings.file_format = 'PNG'
    for view, angle in (('back', (-1, .85, .9)), ('front', (.7, -1, .55))):
        direction = Vector(angle).normalized()
        rot = direction.to_track_quat('Z', 'Y')
        eye.rotation_euler = rot.to_euler()
        projected = [rot.inverted() @ (p * scale + root.location) for p in points]
        lo, hi = [Vector(tuple(fn(a) for a in zip(*projected))) for fn in (min, max)]
        camera.ortho_scale = max((hi-lo).xy) * 1.12
        eye.location = direction * 12 + rot @ ((hi+lo)*.5)
        scene.render.filepath = str(CACHE / (uid+'-'+view+'.png'))
        bpy.ops.render.render(scene=scene.name, write_still=True)
    return scene


bpy.ops.wm.read_factory_settings(use_empty=True)
blank = bpy.context.scene
stage = studio.lights()
mat = enamel()
units = sys.argv[sys.argv.index('--')+1:]
scenes = [render(uid) for uid in units or UNITS]
if not units:
    bpy.context.window.scene = scenes[0]
    bpy.data.scenes.remove(blank)
    for image in bpy.data.images:
        if image.packed_file:
            image.filepath_raw = '//../unittextures/' + image.name
    for scene in scenes:
        scene.render.filepath = '//' + scene.name + '.png'
    for area in bpy.context.screen.areas:
        if area.type == 'VIEW_3D':
            area.spaces.active.region_3d.view_perspective = 'CAMERA'
            area.spaces.active.overlay.show_overlays = False
            area.spaces.active.shading.type = 'MATERIAL'
    bpy.ops.wm.save_as_mainfile(filepath=str(CACHE / 'Union.blend'), compress=True,
                               relative_remap=False)
