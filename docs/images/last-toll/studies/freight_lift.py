"""Blender studio study for the Muster Yard freight lift."""

import bpy as b
import math as m
import os
import sys
from pathlib import Path
from mathutils import Vector as V

# Run in Blender background mode from the repository root.
root = (
    str(Path(__file__).resolve().parents[4] / ".test-sandbox" / "mercy-lift") + os.sep
)
os.makedirs(root, exist_ok=True)

b.ops.wm.read_factory_settings(use_empty=True)
s = b.context.scene
p = m.pi


def mat(name, c, met=0.6, r=0.34, e=0):
    a = b.data.materials.new(name)
    a.use_nodes = True
    u = a.node_tree.nodes["Principled BSDF"].inputs
    c = (*c, 1)
    u["Base Color"].default_value = c
    u["Metallic"].default_value = met
    u["Roughness"].default_value = r
    u["Emission Color"].default_value = c
    u["Emission Strength"].default_value = e
    return a


iron = mat("Ferrographite", (0.063, 0.087, 0.106))
blk = mat("Charcoal", (0.012, 0.019, 0.026))
steel = mat("Mill scale", (0.19, 0.22, 0.23))
br = mat("Bell bronze", (0.72, 0.38, 0.095), 0.8, 0.26)
bron = mat("Oxidised brass", (0.345, 0.165, 0.045), 0.78)
en = mat("Enamel", (0.5, 0.024, 0.015), 0.35, 0.28)
bone = mat("Ivory", (0.82, 0.735, 0.49), 0.1)
glow = mat("Fire", (1, 0.27, 0.028), 0, 0.2, 7)
cool = mat("Switch", (0.02, 0.8, 0.95), 0, 0.2, 5)
floor = mat("Slate", (0.018, 0.031, 0.043), 0, 0.73)


def mesh(v, f, mt, be=0.025):
    d = b.data.meshes.new(mt.name)
    d.from_pydata(v, [], f)
    d.update()
    a = b.data.objects.new(d.name, d)
    s.collection.objects.link(a)
    d.materials.append(mt)
    if be:
        q = a.modifiers.new("Soft edges", "BEVEL")
        q.width = be
        q.segments = 3
        q.harden_normals = True
    return a


def box(x, y, z, w, d, h, mt, be=0.03, turn=0):
    a = mesh(
        [
            (i * w / 2, j * d / 2, k * h / 2)
            for k in [-1, 1]
            for i, j in [(-1, -1), (1, -1), (1, 1), (-1, 1)]
        ],
        [
            (0, 3, 2, 1),
            (4, 5, 6, 7),
            (0, 1, 5, 4),
            (1, 2, 6, 5),
            (2, 3, 7, 6),
            (3, 0, 4, 7),
        ],
        mt,
        be,
    )
    a.location = (x, y, z)
    a.rotation_euler.y = turn
    return a


def rev(x, y, z, prof, mt, axis=2, n=48, be=0.015):
    a = mesh(
        [
            (r * m.cos(i * p * 2 / n), r * m.sin(i * p * 2 / n), q)
            for q, r in prof
            for i in range(n)
        ],
        [
            (k + i, k + (i + 1) % n, k + (i + 1) % n + n, k + i + n)
            for k in range(0, (len(prof) - 1) * n, n)
            for i in range(n)
        ]
        + [tuple(range(n))[::-1], tuple(range((len(prof) - 1) * n, len(prof) * n))],
        mt,
        be,
    )
    a.location = (x, y, z)
    for f in a.data.polygons[:-2]:
        f.use_smooth = True
    if axis == 0:
        a.rotation_euler.y = p / 2
    if axis == 1:
        a.rotation_euler.x = -p / 2
    return a


def rod(x, y, z, r, h, mt, axis=2, n=32, be=0.015):
    return rev(x, y, z, [(-h / 2, r), (h / 2, r)], mt, axis, n, be)


def bar(a, c, w, d, mt, cyl=False):
    v = V(c) - V(a)
    loc = V(a) + v / 2
    h = (
        rod(*loc, w / 2, v.length, mt, 2, 16, 0.005)
        if cyl
        else box(*loc, w, d, v.length, mt, 0.015)
    )
    h.rotation_euler = v.to_track_quat("Z", "Y").to_euler()


font_path = os.environ.get("LATO_BLACK", root + "Lato-Black.ttf")
if not os.path.isfile(font_path):
    font_path = "/usr/share/fonts/truetype/lato/Lato-Black.ttf"
font = b.data.fonts.load(font_path) if os.path.isfile(font_path) else None


def label(x, y, z, st, size, mt):
    d = b.data.curves.new(st, "FONT")
    d.body = st
    d.font = font or d.font
    d.align_x = "CENTER"
    d.align_y = "CENTER"
    d.size = size
    d.extrude = 0.004
    d.bevel_depth = 0.004
    a = b.data.objects.new(st, d)
    s.collection.objects.link(a)
    a.location = (x, y, z)
    a.rotation_euler.x = p / 2
    d.materials.append(mt)


box(0, 0, -0.2, 2000, 2000, 0.4, floor, 0)
for z, w, d, h, mt in [
    (0.18, 10.4, 8.5, 0.35, blk),
    (0.54, 10, 8.4, 0.55, iron),
    (0.9, 10.25, 8.6, 0.22, steel),
    (0.83, 10.33, 8.66, 0.08, bron),
    (1.05, 8.6, 8, 0.16, blk),
]:
    box(0, 0, z, w, d, h, mt, 0.06)
for i in range(16):
    y = -3.85 + i * 0.51
    box(0, y, 1.165, 5.18, 0.49, 0.1, iron if i % 4 else steel, 0.017)
    for k in [-1, 1]:
        for x in [0.8, 2.1]:
            rod(x * k, y, 1.221, 0.052, 0.035, bron, 2, 6, 0.004)
for j in range(3):
    for k in [-1, 1]:
        a = box(k * 0.36, -2.7 + j * 0.5, 1.23, 0.84, 0.2, 0.026, br, 0.01)
        a.rotation_euler.z = k * -0.46
for k in [-1, 1]:
    for x, z, w, mt in [
        (1.57, 1.225, 0.22, blk),
        (1.57, 1.255, 0.145, steel),
        (2.49, 1.218, 0.085, br),
        (2.77, 1.165, 0.42, bron),
    ]:
        box(k * x, 0, z, w, 8.5, 0.1, mt, 0.015)
    for i in range(12):
        box(k * (0.34 + i * 0.39), -4.205, 0.55, 0.21, 0.025, 0.51, br, 0.005, k * 0.43)
    for x in [3.45, 4.55]:
        box(k * x, -4.26, 0.57, 1.09, 0.26, 0.82, iron, 0.08)
        for dz in [-0.14, 0, 0.14]:
            box(k * x, -4.41, 0.54 + dz, 0.82, 0.1, 0.075, blk)
    box(k * 3.93, -3.98, 1.17, 2.05, 0.61, 0.34, bron, 0.06)
    for i in range(3):
        box(k * (3.37 + i * 0.53), -4.3, 1.16, 0.38, 0.07, 0.115, glow)
    # paired drums
    x = k * 4.03
    box(x, -2.43, 1.45, 2, 2.32, 1, iron, 0.085)
    for j in [-1, 1]:
        rod(x + j * 0.8, -2.34, 1.97, 0.91, 0.2, bron, 0)
        rod(x + j * 0.94, -2.34, 1.97, 0.735, 0.15, iron, 0)
        rod(x + j * 1.05, -2.34, 1.97, 0.465, 0.19, en, 0, 12)
        rod(x + j * 1.17, -2.34, 1.97, 0.25, 0.13, br, 0, 8)
    for i in range(-6, 7):
        rod(x + 0.106 * i, -2.34, 1.97, 0.706, 0.102, blk if i % 2 else iron, 0)
    for j in [-1, 1]:
        bar(
            (x + j * 0.63, -2.97, 2.25),
            (x + j * 0.73, 0.28, 8.62),
            0.142,
            0.15,
            steel,
            True,
        )
    # columns and stepped base
    for z, w, d, h, mt in [
        (1.4, 2.48, 4.4, 0.8, iron),
        (1.84, 2.38, 4.1, 0.17, br),
        (2.43, 2.21, 3.88, 1.12, iron),
        (3, 2.23, 3.68, 0.19, bron),
        (5.94, 1.8, 2.58, 5.9, iron),
        (8.94, 1.98, 2.8, 0.28, br),
        (9.55, 1.88, 2.62, 1.05, iron),
        (10.12, 2.03, 2.77, 0.18, bron),
        (10.36, 1.68, 2.36, 0.34, steel),
        (10.65, 1.32, 1.95, 0.25, iron),
        (10.86, 1.04, 1.56, 0.15, br),
    ]:
        box(x, 1.57, z, w, d, h, mt, 0.055)
    for dy in [-0.8, 0, 0.8]:
        box(k * 4.94, 1.57 + dy, 5.92, 0.18, 0.65, 5.55, blk)
        for edge in [-1, 1]:
            box(k * 5.025, 1.57 + dy + edge * 0.28, 5.9, 0.15, 0.085, 5.61, bron, 0.015)
        box(k * 5.06, 1.57 + dy, 5.51, 0.15, 0.31, 4.48, en)
        box(k * 5.05, 1.57 + dy, 8.18, 0.13, 0.21, 0.55, glow)
    for i in range(7):
        box(k * 5.16, 0.22 + 0.46 * i, 2.43, 0.19, 0.23, 0.8, steel)
    box(x, 0.25, 5.86, 1.29, 0.19, 5.38, en, 0.07)
    for j in [-1, 1]:
        box(x + j * 0.713, 0.18, 5.9, 0.136, 0.22, 5.53, br)
        box(x + j * 0.46, 0.135, 6, 0.049, 0.045, 5.1, bron)
    box(x, 0.069, 6.57, 0.94, 0.15, 1.48, blk)
    label(x, -0.022, 6.6, "17", 0.85, bone)
    for i in range(3):
        for j in [-1, 1]:
            box(
                x + j * 0.18,
                0.08,
                4.55 + i * 0.34,
                0.442,
                0.08,
                0.11,
                br,
                0.02,
                j * 0.56,
            )
    rod(x, 1.52, 11.12, 0.41, 0.45, blk)
    rod(x, 1.52, 11.33, 0.29, 0.33, glow)
    rod(x, 1.52, 11.55, 0.365, 0.14, br)
    for dx in [-0.61, 0.61]:
        bar((x + dx, 2.43, 8.78), (x + dx, 3.78, 1.28), 0.29, 0.39, steel)
    for z in [8.36, 9.55]:
        rod(x, 0.19, z, 0.51, 0.55, steel, 1)
        rod(x, -0.14, z, 0.36, 0.16, bron, 1, 12)
        rod(x, -0.243, z, 0.24, 0.112, blk, 1)
        rod(x, -0.316, z, 0.145, 0.09, glow, 1)
    for y in [-3.99, -2.02, 0.08, 2, 3.98]:
        rod(k * 2.88, y, 1.625, 0.056, 1.01, br)
    for z in [1.58, 2.11]:
        rod(k * 2.88, 0, z, 0.05, 8.03, br, 1)
    for y in [-0.62, 2.93]:
        for z in [2.22, 2.64]:
            box(x, y, z, 1.5, 0.073, 0.11, glow)
    # brace
    bar((k * 3.23, 1.57, 6.44), (k * 0.92, 1.57, 9.53), 0.58, 0.89, iron)
    bar((k * 3.2, 1.06, 6.48), (k * 0.92, 1.06, 9.53), 0.11, 0.11, br)
    for j in range(3):
        box(
            k * (2.41 + 0.21 * j),
            1.56,
            8.81 - 0.15 * j,
            0.22,
            1.38,
            1.22 + j * 0.31,
            bron,
        )
for z, w, d, h, mt in [
    (9.28, 6.57, 1.76, 0.36, bron),
    (9.74, 6.54, 1.51, 0.68, iron),
    (10.15, 6.55, 1.77, 0.19, br),
    (10.33, 6.12, 1.42, 0.18, steel),
]:
    box(0, 1.57, z, w, d, h, mt)
label(0, 0.796, 9.76, "M U S T E R     •     X V I I", 0.475, bone)
for k in [-1, 1]:
    for i in range(5):
        box(k * (2.13 + i * 0.17), 0.76, 9.76, 0.085, 0.1, 0.48, br)
    rod(k * 2.97, 1.6, 5.32, 0.112, 7.98, steel)
# bell
rod(0, 1.57, 8.67, 0.23, 1.52, bron)
rev(
    0,
    1.57,
    5.99,
    [
        (0, 0.946),
        (-0.4, 1.49),
        (-0.43, 1.62),
        (-0.31, 1.67),
        (-0.23, 1.67),
        (0, 1.43),
        (0.4, 1.22),
        (1.62, 0.94),
        (1.89, 0.8),
        (2.01, 0.6),
        (2.095, 0.32),
    ],
    br,
    2,
    96,
)
for z, r, h in [
    (6.07, 1.42, 0.09),
    (6.24, 1.314, 0.042),
    (7.46, 1.03, 0.064),
    (7.59, 1.005, 0.081),
    (8.12, 0.432, 0.138),
]:
    rod(0, 1.57, z, r, h, bron, 2, 64)
rod(0, 1.57, 5.44, 0.096, 1.32, blk)
rod(0, 1.57, 5.025, 0.272, 0.46, bron)


def look(a, t):
    a.rotation_euler = (V(t) - a.location).to_track_quat("-Z", "Y").to_euler()


def area(loc, w, pow, col, t=(0, 0, 4)):
    d = b.data.lights.new("Studio", "AREA")
    d.color = col
    d.energy = pow
    d.shape = "DISK"
    d.size = w
    a = b.data.objects.new("Light", d)
    s.collection.objects.link(a)
    a.location = loc
    look(a, t)


area((-6, -7, 17), 8, 4250, (1, 0.81, 0.6))
area((10, -4, 11), 7, 2700, (0.55, 0.75, 1))
area((-5, 8, 12), 7, 5100, (0.52, 0.75, 1))
area((0, -12, 5), 6, 1100, (1, 0.67, 0.49))
area((0, 1.6, 8.6), 2, 120, (1, 0.58, 0.24), (0, 1.6, 6.6))
w = b.data.worlds.new("Studio")
s.world = w
w.color = (0.25, 0.31, 0.43)
b.ops.object.camera_add(location=(13, -28, 16.8))
a = b.context.object
s.camera = a
look(a, (0, 0, 5))
a.data.type = "ORTHO"
a.data.ortho_scale = 18.6
s.render.engine = "CYCLES"
s.cycles.samples = 32
s.cycles.max_bounces = 5
s.cycles.use_denoising = True
s.render.resolution_x = 1440
s.render.resolution_y = 1320
s.render.resolution_percentage = 100
s.render.image_settings.file_format = "JPEG"
s.render.image_settings.quality = 96
s.view_settings.look = "AgX - Medium High Contrast"
s.render.filepath = root + "lift.jpg"
if "draft" in sys.argv:
    s.render.resolution_percentage = 50
    s.cycles.samples = 4
    s.render.filepath = root + "draft.jpg"
else:
    b.ops.file.pack_all()
    b.ops.wm.save_as_mainfile(filepath=root + "FreightLift.blend")
b.ops.render.render(write_still=True)
