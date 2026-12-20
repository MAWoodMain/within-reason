"""Procedural Skyfair mesh vocabulary and the six tower models."""

from math import cos, pi, sin
from pathlib import Path
import sys

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "moba_assets"))
from s3o_lib import PieceMesh, _rot_x, _rot_z


TAU = 2 * pi
# RGB, team mask, emissive, metal, painted finish. Atlas tiles include mip padding.
MATERIALS = {
    "teal": ((40, 108, 111), 0, 0, 85, "paint"),
    "navy": ((36, 50, 71), 0, 0, 64, "paint"),
    "brass": ((211, 151, 64), 0, 0, 190, "metal"),
    "gold": ((249, 193, 88), 0, 0, 130, "metal"),
    "iron": ((84, 92, 91), 0, 0, 165, "metal"),
    "steel": ((192, 197, 184), 0, 0, 193, "metal"),
    "ivory": ((235, 208, 153), 0, 0, 45, "paper"),
    "team": ((229, 229, 229), 255, 0, 80, "paint"),
    "oak": ((151, 96, 52), 0, 0, 55, "wood"),
    "dark": ((37, 27, 30), 0, 0, 30, "paint"),
    "glass": ((252, 175, 49), 0, 143, 180, "glass"),
    "sage": ((127, 225, 184), 0, 36, 76, "paper"),
    "coral": ((212, 77, 68), 0, 0, 35, "cloth"),
    "turquoise": ((54, 169, 159), 0, 0, 36, "cloth"),
    "plum": ((116, 71, 113), 0, 0, 29, "cloth"),
    "blue": ((47, 71, 116), 0, 0, 18, "cloth"),
    "cream": ((243, 213, 159), 0, 0, 28, "cloth"),
    "rust": ((179, 92, 62), 0, 0, 97, "paint"),
    "sun": ((240, 146, 50), 0, 0, 28, "cloth"),
    "white": ((253, 238, 201), 0, 0, 25, "paper"),
    "stitch": ((239, 193, 121), 0, 0, 36, "cloth"),
}


def palette(name):
    index = tuple(MATERIALS).index(name)
    x, y = index % 8 * 64, index // 8 * 64
    return tuple(value / 511 for value in (x + 7, y + 7, x + 56, y + 56))


def textures():
    diffuse = np.empty((512, 512, 4), dtype=np.uint8)
    diffuse[:] = (37, 38, 52, 0)
    material = np.empty_like(diffuse)
    material[:] = (0, 0, 0, 255)
    yy, xx = np.mgrid[0:64, 0:64]
    random = np.random.default_rng(30497)
    for index, (base, alpha, glow, metal, finish) in enumerate(MATERIALS.values()):
        row, col = index // 8 * 64, index % 8 * 64
        grain = random.uniform(-3, 3, (64, 64))
        if finish == "cloth":
            grain += 3.2 * np.sin(xx * pi / 2) + 2.8 * np.cos(yy * pi / 2)
        elif finish == "wood":
            grain += 5 * np.sin(xx * 0.44 + np.sin(yy * 0.13)) + 3 * np.cos(xx * 1.04)
        elif finish == "metal":
            grain += 9 * np.cos((yy - 23) / 13) + 3 * np.sin(xx / 7)
        elif finish == "glass":
            grain += 12 * np.cos((yy - 32) / 10)
        else:
            grain += 3 * np.sin((yy + xx) / 12)
        diffuse[row:row + 64, col:col + 64, :3] = np.clip(np.array(base) + grain[:, :, None], 0, 255)
        diffuse[row:row + 64, col:col + 64, 3] = alpha
        material[row:row + 64, col:col + 64, :] = (glow, metal, 0, 255)
    return diffuse, material


def make_piece(parent, name, at=(0, 0, 0)):
    child = PieceMesh(name, at)
    parent.children.append(child)
    return child


def box(p, at, size, material):
    x, y, z = at
    w, h, d = (n / 2 for n in size)
    p.add_box(x - w, x + w, y - h, y + h, z - d, z + d, palette(material))


def sphere(p, at, size, material, detail=12):
    p.add_ellipsoid(*size, center=at, lat_segs=max(5, detail // 2),
                    lon_segs=detail, uv_rect=palette(material))


def bar(p, start, end, radius, material, end_radius=None, sides=8):
    p.add_limb(start, end, radius, radius if end_radius is None else end_radius,
               sides, palette(material))


def ring(p, at, radius, width, depth, material, axis="y", sides=16):
    if axis == "z":
        rotate = lambda q: _rot_x(q, pi / 2)
    elif axis == "x":
        rotate = lambda q: _rot_z(q, -pi / 2)
    else:
        rotate = lambda q: q
    p.add_ring(sides, radius, width, depth, uv_outer=palette(material),
               uv_inner=palette(material), transform=lambda q: tuple(a+b for a,b in zip(rotate(q), at)))


def disk(p, at, radius, depth, material, axis="y", sides=16):
    p.add_prism(sides, radius, radius, -depth / 2, depth / 2, at,
                palette(material), axis=axis)


def flag(p, at, height, width, material="coral"):
    x, y, z = at
    bar(p, (x, y, z), (x, y + height, z), 0.42, "brass")
    sphere(p, (x, y + height, z), (0.8, 0.8, 0.8), "gold", 8)
    cloth(p, [(x, y + height - 1, z), (x, y + height * 0.48, z),
              (x + width * .48, y + height * .60, z - .45),
              (x + width, y + height * .68, z + .30),
              (x + width * .48, y + height * .90, z - .45)], material)


def cloth(p, vertices, material):
    uv = palette(material)
    uv0 = (uv[0], uv[1])
    uv1 = (uv[2], uv[1])
    uv2 = (uv[2], uv[3])
    for i in range(1, len(vertices) - 1):
        p.add_tri(vertices[0], vertices[i], vertices[i + 1], uv0, uv1, uv2)
        p.add_tri(vertices[0], vertices[i + 1], vertices[i], uv0, uv2, uv1)


def star(p, at, radius, normal="z", sign=1, material="gold", project=lambda q: q):
    points = []
    for number in range(10):
        angle = TAU * number / 10
        r = radius * (0.45 if number % 2 else 1)
        u, v = r * sin(angle), r * cos(angle)
        x, y, z = at
        points.append((x + u, y + v, z) if normal == "z" else (x, y + v, z + sign * u))
    uv = palette(material)
    direction = (0, 0, sign) if normal == "z" else (sign, 0, 0)
    for number in range(10):
        p.add_tri(project(at), project(points[number]), project(points[(number + 1) % 10]),
                  (uv[0], uv[1]), (uv[2], uv[1]), (uv[2], uv[3]), direction)


def plinth(radius):
    base = PieceMesh("base")
    phase = pi / 8
    base.add_prism(8, radius, radius - 0.35, 0, 0.8, uv_side=palette("brass"), phase=phase)
    base.add_prism(8, radius - 0.35, radius - 1.45, 0.8, 4.8,
                   uv_side=palette("navy"), phase=phase)
    base.add_prism(8, radius - 1.45, radius - 3.0, 4.8, 6.6,
                   uv_side=palette("teal"), phase=phase)
    shade = radius * cos(phase)
    panels = [(0.8, radius - .35), (4.8, radius - 1.45), (6.6, radius - 3.0)]
    for (y0, r0), (y1, r1) in zip(panels, panels[1:]):
        z0, z1 = r0 * cos(phase) + .045, r1 * cos(phase) + .045
        base.add_quad((-2.9,y0,z0), (2.9,y0,z0), (2.9,y1,z1), (-2.9,y1,z1),
                      palette("team"), (0, 0, 1))
    for corner in range(8):
        angle = TAU * corner / 8
        for offset in [-2.85, 2.85]:
            x = (shade - 0.70) * cos(angle) + offset * sin(angle)
            z = (shade - 0.70) * sin(angle) - offset * cos(angle)
            sphere(base, (x, 2.45, z), (.72, .72, .72), "gold", 8)
    return base


def rank_trim(base, radius):
    band = make_piece(base, "rankband")
    ring(band, (0, 5.1, 0), radius - 1.4, 1.25, 1.15, "gold", sides=8)
    pennant = make_piece(base, "rankflag")
    flag(pennant, (-radius * 0.70, 5.5, -radius * 0.49), 17, 8)
    crest = make_piece(base, "rankcrest")
    disk(crest, (0, 5.4, radius * .87), 4, 1, "brass", "z", sides=10)
    star(crest, (0, 5.4, radius * .87 + .55), 3.1)


def axis_shape(p, profile, center, material, axis="z", sides=20, striped=None, inward=False):
    """Lathe a connected profile. Each panel can be individually painted."""
    cx, cy, cz = center
    strips = striped or [material]
    for (h0, r0), (h1, r1) in zip(profile, profile[1:]):
        for i in range(sides):
            a, b = TAU * i / sides, TAU * (i + 1) / sides
            def point(h, r, angle):
                u, v = r * cos(angle), r * sin(angle)
                return (cx + u, cy + h, cz + v) if axis == "y" else (cx + u, cy + v, cz + h)
            radial = point(0, 1, (a + b) / 2)
            hint = tuple((value - center[j]) * (-1 if inward else 1)
                         for j, value in enumerate(radial))
            p.add_quad(point(h0, r0, a), point(h0, r0, b), point(h1, r1, b), point(h1, r1, a),
                       palette(strips[i * len(strips) // sides]), hint)


def coil(p, start, end, radius, turns, tube, material):
    count = int(turns * 12)
    x, y, z = start
    x1, y1, z1 = end
    previous = (x + radius, y, z)
    for i in range(1, count + 1):
        t = i / count
        theta = TAU * turns * t
        following = (x + (x1-x)*t + radius*cos(theta), y+(y1-y)*t,
                     z+(z1-z)*t + radius*sin(theta))
        bar(p, previous, following, tube, material, sides=5)
        previous = following


def trunnion(base, height, spacing, rear=0):
    yaw = make_piece(base, "yaw", (0, 0, rear))
    disk(yaw, (0, 7.5, 0), spacing + 2, 1.4, "brass")
    for x in (-spacing, spacing):
        bar(yaw, (x, 8, -4), (x, height, 0), 2.2, "teal", 1.85)
        disk(yaw, (x, height, 0), 3.4, 2.1, "brass", "x")
        disk(yaw, (x * 1.12, height, 0), 2.0, 1.6, "gold", "x")
    return make_piece(yaw, "pitch", (0, height, 0))


def springneedle():
    base = plinth(15.5)
    pitch = trunnion(base, 20, 6.4, -2.3)
    rank_trim(base, 15.5)
    spring = make_piece(base, "spring")
    coil(spring, (0, 8.6, -3), (0, 19, -3), 4.4, 3.5, 0.78, "steel")
    disk(base, (0, 8.6, -3), 5, 1.4, "brass")
    disk(pitch, (0, .2, 2.7), 4.9, 11.6, "teal", "z")
    for z in (-2.8, 7.4):
        disk(pitch, (0, .2, z), 5, 1.35, "brass", "z")
    needle = make_piece(pitch, "recoil")
    bar(needle, (0, 0, 4), (0, 0, 16), 1.35, "steel")
    needle.add_blade((0, 0, 13), (0, 0, 22), 6.1, 2.4, uv_rect=palette("steel"))
    make_piece(needle, "muzzle", (0, 0, 22))
    return base


def spoolspinner():
    base = plinth(15.5)
    base.add_prism(8, 9.8, 6.1, 6.6, 13.1, uv_side=palette("teal"))
    disk(base, (0, 13.2, 0), 11.4, 1.65, "brass")
    yaw = make_piece(base, "yaw", (0, 15, 0))
    rotor = make_piece(yaw, "rotor")
    disk(rotor, (0, 0, 0), 12, 2.1, "oak", sides=20)
    ring(rotor, (0, 0, 0), 12, 1.15, 1.9, "brass", sides=20)
    for idx, thread in enumerate(("coral", "sun", "turquoise", "cream", "blue")):
        angle = idx * TAU / 5
        x, z = 8.0 * sin(angle), 8.0 * cos(angle)
        disk(rotor, (x, 3.3, z), 2.55, 5.5, thread, sides=10)
        for y in range(2, 6):
            ring(rotor, (x, y, z), 2.55, .27, .32, "stitch", sides=10)
        for y in (1.1, 6.2):
            disk(rotor, (x, y, z), 3.35, 1.0, "oak", sides=10)
        disk(rotor, (x, 6.85, z), .96, .75, "gold", sides=8)
    pitch = make_piece(yaw, "pitch", (0, 5.9, 0))
    nozzle = make_piece(pitch, "recoil")
    disk(nozzle, (0, 1.2, 2.6), 3.15, 10.2, "coral", "z")
    ring(nozzle, (0, 1.2, 8.05), 3.14, 1.1, 1.2, "brass", "z")
    disk(nozzle, (0, 1.2, 7.8), 2.65, .24, "dark", "z")
    make_piece(nozzle, "muzzle", (0, 1.2, 9))
    rank_trim(base, 15.5)
    return base


def confettimortar():
    base = plinth(22)
    pitch = trunnion(base, 21, 10.35, -0.4)
    recoil = make_piece(pitch, "recoil")
    axis_shape(recoil, [(-11, 4.9), (-8, 8.25), (0, 8.95), (10, 10.7), (13, 12.5)],
               (0, 0, 0), "coral", striped=["coral", "cream"] * 8, sides=32)
    disk(recoil, (0, 0, -10.5), 4.8, 1.1, "brass", "z")
    ring(recoil, (0, 0, -3.0), 8.55, 1.15, 2.1, "brass", "z", 24)
    ring(recoil, (0, 0, 13), 11.65, 2.65, 2.5, "brass", "z", 32)
    axis_shape(recoil, [(4, 7.3), (12.9, 10.5)], (0, 0, 0), "dark", inward=True)
    disk(recoil, (0, 0, 4), 7.4, .25, "dark", "z")
    for i in range(12):
        angle = TAU * i / 12
        sphere(recoil, (11.65 * cos(angle), 11.65 * sin(angle), 14.3), (.53, .53, .48), "gold", 8)
    make_piece(recoil, "muzzle", (0, 0, 15.1))
    rank_trim(base, 22)
    return base


def rivetpress():
    base = plinth(22)
    pitch = trunnion(base, 22, 12, -2)
    box(pitch, (0, 0, -1), (20, 11, 16.5), "teal")
    box(pitch, (0, 6, -2), (15.5, 2, 13), "brass")
    for i in (-1, 1):
        x = 7.4 * i
        for y in (-3.6, 3.6):
            disk(pitch, (x, y, 6.3), 2.85, 13, "brass", "z")
            ring(pitch, (x, y, 12), 2.9, .8, 1.25, "steel", "z")
        box(pitch, (i * 10.15, 0, -2), (1.0, 5.4, 9), "rust")
    ram = make_piece(pitch, "recoil")
    box(ram, (0, 0, 15), (17.3, 8, 3.0), "iron")
    for x in (-6.8, 6.8):
        bar(ram, (x, 0, 5), (x, 0, 17), 1.8, "steel")
    disk(ram, (0, 0, 17), 3.9, 2.9, "gold", "z", 8)
    disk(ram, (0, 0, 19.6), 2.5, 4.0, "brass", "z", 8)
    make_piece(ram, "muzzle", (0, 0, 22))
    rank_trim(base, 22)
    return base


def kitereel():
    base = plinth(15.5)
    pitch = trunnion(base, 19.5, 7.1)
    reel = make_piece(pitch, "reel")
    disk(reel, (0, 0, 0), 6, 10.5, "ivory", "x")
    for x in (-5.7, 5.7):
        disk(reel, (x, 0, 0), 7.0, 1.25, "coral", "x")
        disk(reel, (x * 1.18, 0, 0), 2.9, 1.5, "brass", "x")
    for x in range(-4, 5):
        ring(reel, (x, 0, 0), 6.1, .65, .49, "stitch", "x")
    for x in (-6.2, 6.2):
        bar(pitch, (x, 0, 0), (x * .88, 4, 13), 1.61, "teal", 2.25)
        disk(pitch, (x * .88, 4, 13), 2.9, 2.1, "gold", "z")
    bar(pitch, (-5.1, 4, 13), (5.1, 4, 13), 1.24, "brass")
    recoil = make_piece(pitch, "recoil")
    bar(recoil, (0, 3.3, 3), (0, 4.0, 15), .67, "stitch")
    recoil.add_blade((0, 4, 12), (0, 4, 18.4), 4, 1.7, uv_rect=palette("steel"))
    make_piece(recoil, "muzzle", (0, 4, 18.4))
    rank_trim(base, 15.5)
    return base


def lanternhouse():
    base = plinth(15.5)
    axis_shape(base, [(6.5, 9.0), (28.5, 5.1)], (0, 0, 0), "teal", axis="y",
               sides=16, striped=["coral", "cream"] * 4)
    for idx in range(4):
        angle = (idx + .5) * TAU / 4
        x, z = cos(angle), sin(angle)
        bar(base, (10.9*x, 6, 10.9*z), (6.1*x, 28, 6.1*z), 1.7, "ivory", 1.1, 4)
        nx, nz = -z, x
        bar(base, (10.8*x, 8, 10.8*z), (6.0*nx, 27, 6.0*nz), .9, "oak", .7, 4)
    disk(base, (0, 27.2, 0), 12.1, 1.8, "brass")
    for idx in range(8):
        angle = idx * TAU / 8
        x, z = 11.6 * cos(angle), 11.6 * sin(angle)
        bar(base, (x, 28, z), (x, 32.4, z), .58, "brass")
    ring(base, (0, 32.2, 0), 11.6, .8, 1, "gold", sides=16)
    for idx in range(6):
        angle = idx * TAU / 6
        x, z = 5.6 * cos(angle), 5.6 * sin(angle)
        bar(base, (x, 27, z), (x, 44, z), .77, "teal")
    axis_shape(base, [(42.3, 7.9), (45.5, 6.2), (47.8, 2.3), (48.6, .6)],
               (0, 0, 0), "teal", axis="y")
    ring(base, (0, 42.5, 0), 7.8, 1.05, .9, "brass")
    flag(base, (0, 48, 0), 8.5, 7.6)
    lens = make_piece(base, "lens", (0, 36.7, 0))
    disk(lens, (0, 0, 3.6), 7.3, 7.6, "teal", "z")
    disk(lens, (0, 0, 7.4), 6.65, 1.15, "glass", "z")
    for r in (2.1, 4.3, 6.8):
        ring(lens, (0, 0, 8.0 + (6.8-r)*.14), r, .5, .55, "gold", "z")
    for i in range(10):
        a = TAU * i / 10
        sphere(lens, (7 * cos(a), 7 * sin(a), 8.25), (.5, .5, .5), "gold", 8)
    return base
