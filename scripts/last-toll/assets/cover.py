"""Render the Last Toll lobby cover from the playable S3O models in Blender."""

from pathlib import Path
import random
import shutil
import sys

import bpy as b
from mathutils import Vector as V

root = Path(__file__).resolve().parents[3]
out = root / ".test-sandbox/last-toll-assets"
(out / "unittextures").mkdir(parents=True, exist_ok=True)
for index in (1, 2):
    shutil.copyfile(
        root / f"mutators/last-toll/unittextures/zzz_lt_{index}.png",
        out / f"unittextures/zzz_votive_{index}.png",
    )

sys.path.insert(0, str(root / "mutators/units/zzz_votive_commander/source"))
import studio  # noqa: E402

b.ops.wm.read_factory_settings(use_empty=True)
s = b.context.scene
studio.ROOT = out
mat = studio.coating()


def place(key, x, y, z, size, ang):
    obj, _, lo, hi = studio.import_unit(
        root / "mutators/last-toll/objects3d" / ("zzz_lt_" + key + ".s3o"),
        s.collection,
        mat,
    )
    obj.scale *= size / hi.z
    obj.location = (x, y, z)
    obj.rotation_euler.z = ang
    return obj


suit = place("suit", 1.92, 0, 0, 4, -0.49)
for a in suit.children_recursive:
    if a.get("piece") == "rarm":
        a.rotation_euler.x = -0.18
    if a.get("piece") == "larm":
        a.rotation_euler.x = -0.5
place("lift", 1.52, 5, -0.3, 5.65, 0.21)
place("hall", 6.8, 5, 0, 3.6, -0.9)
place("pump", -4, 5, -1, 2.6, 0.4)
place("eye", -3, 11, 0, 5, 0.78)


def coat(name, rgb, glow=0):
    m = b.data.materials.new(name)
    m.use_nodes = True
    p = m.node_tree.nodes["Principled BSDF"].inputs
    p["Base Color"].default_value = (*rgb, 1)
    p["Emission Color"].default_value = (*rgb, 1)
    p["Emission Strength"].default_value = glow
    return m


dark = coat("Slate", (0.025, 0.034, 0.054))
rust = coat("Old iron", (0.093, 0.053, 0.035))
hot = coat("Sparks", (1, 0.156, 0.015), 8)
blue = coat("LED", (0.1, 0.53, 0.84), 3)


def box(x, y, z, w, d, h, m):
    v = [
        (a * w / 2, c * d / 2, e * h / 2)
        for e in [-1, 1]
        for a, c in [(-1, -1), (1, -1), (1, 1), (-1, 1)]
    ]
    f = [
        (0, 3, 2, 1),
        (4, 5, 6, 7),
        (0, 1, 5, 4),
        (1, 2, 6, 5),
        (2, 3, 7, 6),
        (3, 0, 4, 7),
    ]
    data = b.data.meshes.new("Plate")
    data.from_pydata(v, [], f)
    data.materials.append(m)
    obj = b.data.objects.new("Plate", data)
    s.collection.objects.link(obj)
    obj.location = (x, y, z)
    return obj


r = random.Random(41)
box(0, 0, -0.15, 60, 60, 0.3, dark)
for i in range(33):
    x = r.uniform(-12, 12)
    y = r.uniform(9, 15)
    h = r.uniform(4, 14)
    box(x, y, h / 2, 0.8, 1, h, dark)
    for j in range(8):
        z = h * r.random()
        box(x, y - 0.52, z, 0.92, 0.2, 0.19, rust)
        box(x, y - 0.633, z, 0.52, 0.03, 0.045, hot if x > -0.9 else dark)
for i in range(7):
    x = -7 + 1.13 * i
    box(x, 3, 2, 0.4, 0.4, 8, dark)
    for j in range(4):
        box(x, 3, 2 * j, 0.45, 0.45, 0.1, rust)
for i in range(230):
    x = r.uniform(-1, 6)
    y = r.uniform(-2.7, 4.5)
    z = r.uniform(0.3, 5)
    if 1 < x < 3 and y < 2:
        continue
    q = r.uniform(0.004, 0.015)
    box(x, y, z, q, q, r.uniform(0.014, 0.092), hot).rotation_euler.y = r.uniform(
        0.18, 0.7
    )


def area(loc, size, pwr, color, t=(2, 0, 3)):
    d = b.data.lights.new("Work", "AREA")
    d.size = size
    d.color = color
    d.energy = pwr
    obj = b.data.objects.new("Work", d)
    s.collection.objects.link(obj)
    obj.location = loc
    obj.rotation_euler = (V(t) - obj.location).to_track_quat("-Z", "Y").to_euler()


area((0.1, -3, 6), 3, 375, (1, 0.68, 0.45))
area((4.4, -1, 3), 2, 300, (0.22, 0.61, 1))
area((3.8, 2.5, 5), 2, 1400, (1, 0.28, 0.04))
area((0.25, 2, 1), 1, 620, (1, 0.18, 0.022))
area((0.25, 2, 5), 2, 620, (0.19, 0.64, 1))
area((2.5, 6, 1.5), 1, 800, (1, 0.3, 0.055), (2, 4, 2))
s.world = b.data.worlds.new("Air")
s.world.color = (0.035, 0.046, 0.085)
fog = b.data.materials.new("Haze")
fog.use_nodes = True
fog.node_tree.nodes.remove(fog.node_tree.nodes.get("Principled BSDF"))
vol = fog.node_tree.nodes.new("ShaderNodeVolumeScatter")
vol.inputs["Density"].default_value = 0.023
fog.node_tree.links.new(
    vol.outputs[0], fog.node_tree.nodes.get("Material Output").inputs["Volume"]
)
box(0, 10, 4, 40, 16, 15, fog)
b.ops.object.camera_add(location=(0, -10, 2.05))
c = s.camera = b.context.object
c.rotation_euler = (V((0, 0, 3.30)) - c.location).to_track_quat("-Z", "Y").to_euler()
c.data.lens = 45
c.data.dof.use_dof = True
c.data.dof.focus_distance = 9.66
c.data.dof.aperture_fstop = 0.52
s.render.engine = "CYCLES"
s.cycles.samples = 20
s.cycles.max_bounces = 4
s.cycles.volume_bounces = 1
s.cycles.use_denoising = True
s.render.resolution_x = 1600
s.render.resolution_y = 660
s.render.resolution_percentage = 100
s.render.image_settings.file_format = "WEBP"
s.render.image_settings.quality = 96
s.view_settings.look = "AgX - Medium High Contrast"
s.render.filepath = str(out / "cover.webp")
if "draft" in sys.argv:
    s.render.resolution_percentage = 50
    s.cycles.samples = 5
    s.render.filepath = str(out / "draft.webp")
b.ops.render.render(write_still=True)
