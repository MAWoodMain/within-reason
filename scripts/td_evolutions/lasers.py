"""The braced, stacked and winged laser towers. +Z is the beam axis."""

from math import pi

import mesh as m
from s3o_lib import _rot_y


def _column(p, y, sections, sides=12):
    for r0, r1, top, material in sections:
        p.add_prism(sides, r0, r1, y, top, uv_side=m.palette(material), phase=pi/sides)
        y = top


def _panel(p, angle, bottom, top, material):
    """Sloping shields around a mast, defined by height, radius, width and depth."""
    y, r, w, d = bottom
    ty, tr, tw, td = top
    p.add_tapered_box(-w/2, w/2, r-d/2, r+d/2, y,
                      -tw/2, tw/2, tr-td/2, tr+td/2, ty, m.palette(material),
                      transform=lambda q: _rot_y(q, angle))


def _housing(p, x, sections):
    """Loft a chamfered laser casing along Z. Each profile paints the next span."""
    prev = None
    for z, y, w, h, finish in sections:
        a, b = w/2, h/2
        c = min(a, b) * 0.49
        rim = [(x+i, y+j, z) for i, j in (
            (-a+c, b), (a-c, b), (a, b-c), (a, -b+c),
            (a-c, -b), (-a+c, -b), (-a, -b+c), (-a, b-c))]
        if prev:
            sides = [([prev[i-1], prev[i], rim[i], rim[i-1]], uv)
                     for i in range(8)]
            if start:
                sides.append((prev, uv))
            if not finish:
                sides.append((rim, uv))
            p.add_convex_polyhedron(sides)
        start, prev = prev is None, rim
        if finish:
            uv = m.palette(finish)


def _radiator(p, x, y, z, width, length, trim):
    """Louvered service hatch with a raised lip and hex fasteners."""
    m.box(p, (x, y, z), (width, .66, length), "carbon")
    for d in (-1, 1):
        sx = x + d*(width/2 - .48)
        m.box(p, (sx, y+.46, z), (1.12, .74, length), trim)
        m.box(p, (x, y+.49, z+d*(length/2-.3)), (width-2, .62, .6), "gunmetal")
        for e in (-1, 1):
            m.disk(p, (sx, y+.88, z+e*(length/2-.77)), .47, .26, "silver", sides=6)
    for i in range(6):
        m.box(p, (x, y+.4, z+(i-2.5)*length/7.6), (width-2.2, .45, length*.061), "gunmetal")


def _piston(p, start, end, r):
    """Dark hydraulic body, warm seal collar, chromium ram and end fitting."""
    def point(t):
        return tuple(a+(b-a)*t for a, b in zip(start, end))
    for t0, t1, size, color in (
        (0, .13, 1.18, "armor"), (.12, .62, 1, "gunmetal"),
        (.54, .63, 1.11, "copper"), (.61, .97, .62, "silver"),
        (.88, 1, 1.08, "armor"),
    ):
        m.bar(p, point(t0), point(t1), r*size, color, sides=5)


def _feed(p, nodes, r, finish):
    """Coolant conduit with a collar crimped onto each end."""
    for a, b in zip(nodes, nodes[1:]):
        delta = tuple((j-i)*.06 for i, j in zip(a, b))
        m.bar(p, tuple(i-j for i, j in zip(a, delta)),
              tuple(i+j for i, j in zip(b, delta)), r, finish, sides=5)
    for a, b in ((nodes[0],nodes[1]),(nodes[-1],nodes[-2])):
        m.bar(p, a, tuple((i+j)*.5 for i, j in zip(a, b)), r*1.5, "silver", sides=5)


def _focus(p, x, z, r, color):
    """Beam lens recessed behind segmented, heat-darkened aperture plates."""
    m.disk(p, (x, 0, z-1.2), r, 2.4, "carbon", "z", 10)
    m.ring(p, (x, 0, z-.5), r, .64, 1.4, "armor", "z", 10)
    m.ring(p, (x, 0, z+.2), r*.72, .53, .72, "gunmetal", "z", 10)
    m.disk(p, (x, 0, z+.1), r*.63, .35, color, "z", 10)
    m.disk(p, (x, 0, z+.34), r*.29, .2, "hot", "z", 8)
    for i in range(6):
        def rotate(v):
            u, h, d = m._rot_z(v, i*pi/3)
            return x+u, h, d
        p.add_box(-.64, .64, r-.53, r+.61, z-2, z+.42,
                  m.palette("carbon"), m.palette("silver"), transform=rotate)


def llt():
    """Flashpoint. A fast single emitter with swept stabilizers on a braced pedestal."""
    base = m.PieceMesh("base")
    _column(base, 0, [
        (13.7, 14.5, 3, "carbon"), (14, 14, 5, "armor"), (14, 12, 13, "gunmetal"),
        (12, 12, 16, "team"), (12, 10, 18, "carbon"), (10, 10, 19, "amber"), (10.2, 10.2, 21, "gunmetal"),
        (11, 8, 23, "armor"), (8, 6.2, 26, "gunmetal"), (6.2, 6.2, 48, "carbon"),
        (7, 7, 50, "silver"), (7.3, 7.3, 51, "red"),
    ])
    for angle in (pi/4, pi*.75, pi*1.25, pi*1.75):
        _panel(base, angle, (0, 15, 8, 6), (14, 14, 7, 6), "gunmetal")
        _panel(base, angle, (3, 18, 5, 1), (13, 17, 5, 1), "team")
        _panel(base, angle, (14, 14, 7, 6), (25, 7, 4, 4), "team")
        _panel(base, angle, (15, 16.22, 4.7, .38), (23, 10.53, 2.2, .39), "gunmetal")
        _panel(base, angle, (9, 17.9, 5.2, .8), (10, 17.8, 5.2, .8), "gold")
        _panel(base, angle, (23, 6.7, 4, 3.6), (48, 6.1, 3, 2.7), "armor")
        _panel(base, angle, (27, 8.4, 1.4, .5), (44, 7.6, 1.4, .6), "carbon")
        _panel(base, angle, (39, 7.96, .84, .72), (43, 7.74, .84, .72), "red")
        _piston(base, _rot_y((0, 12, 11.5), angle+pi/4),
                _rot_y((0, 37, 6.2), angle+pi/4), 1.65)
        # Cooling vanes below the cradle.
        vent = angle + pi/4
        _panel(base, vent, (4.8, 13.5, 7, 1.3), (12, 12.2, 6, 1.4), "carbon")
        for h in (6.2, 8.0, 9.8):
            _panel(base, vent, (h, 15.2-h*.18, 5.6, .8),
                   (h+.85, 15.2-h*.18, 5.6, .8), "armor")
    for angle in (0, pi):
        _panel(base, angle, (25, 6, 4.8, 3), (43, 6, 3, 1.9), "team")
    for y in (25, 27, 45.5):
        m.ring(base, (0, y, 0), 7.7, 1.6, 1, "gunmetal", sides=12)
    yaw = m.make_piece(base, "yaw", (0, 51, 0))
    _column(yaw, 0, [(8, 8, 2, "gunmetal"), (8, 6, 5, "silver")])
    pitch = m.make_piece(yaw, "pitch", (0, 16, 0))
    for side in (-1, 1):
        _panel(yaw, side*pi/2, (2, 5.5, 10, 4), (16, 9, 9, 3), "gunmetal")
        m.disk(yaw, (side*9, 16, 0), 5.6, 4, "armor", "x", 8)
        m.disk(yaw, (side*11, 16, 0), 4.5, 1, "carbon", "x", 8)
        m.disk(yaw, (side*11.6, 16, 0), 3.1, .7, "team", "x", 8)
        m.disk(yaw, (side*12, 16, 0), 1.5, .7, "silver", "x", 6)
        for dy, dz in ((0, 3.8), (0, -3.8), (3.8, 0), (-3.8, 0)):
            m.disk(yaw, (side*11.6, 16+dy, dz), .55, .47, "silver", "x", 6)
        _feed(yaw, [(side*5, 2, -2), (side*9, 5, -6), (side*11, 10, -6),
                    (side*10, 14, -3)], .83, "copper")
        _piston(yaw, (side*5.6, 3, 4), (side*10, 14, 3), 1.28)
    _housing(pitch, 0, [
        (-15, 0, 9, 8, "armor"), (-10, 0, 15, 15, "team"),
        (-7, 0, 15, 15, "carbon"), (-6.4, 0, 15, 15, "team"),
        (1, 0, 15, 15, "carbon"), (1.6, 0, 15, 15, "team"),
        (4, 0, 15, 15, "silver"), (7, 0, 12, 11, "carbon"),
        (13, 0, 10, 9, None)])
    m.disk(pitch, (0, 0, -15), 3.8, 1.4, "carbon", "z", 8)
    m.ring(pitch, (0, 0, -15.8), 2.6, .85, .7, "amber", "z", 8)
    _radiator(pitch, 0, 7.65, -3.5, 6.8, 11.1, "armor")
    _housing(pitch, 0, [(5, 5, 5, 4, "armor"), (8, 5, 6, 5, "gunmetal"),
                        (11, 5, 6, 4, None)])
    m.disk(pitch, (0, 5, 11.2), 1.6, .6, "carbon", "z", 8)
    m.disk(pitch, (0, 5, 11.55), 1, .2, "red", "z", 8)
    for side in (-1, 1):
        _housing(pitch, side*6, [
            (-20, 8, 1.2, 2, "gunmetal"), (-17, 7, 2, 3, "silver"),
            (-9, 4, 2.6, 6, "armor"), (1, 4, 2.4, 4, None)])
        _housing(pitch, side*5, [
            (4, 0, 3, 8, "team"), (12, 0, 3.2, 7, "silver"), (17, 0, 2.2, 3, None)])
    recoil = m.make_piece(pitch, "recoil")
    m.disk(recoil, (0, 0, 19), 2.9, 15, "gunmetal", "z", 10)
    m.disk(recoil, (0, 0, 18), 3.2, 5, "red", "z", 10)
    for side in (-1, 1):
        _piston(pitch, (side*6, 1, 5), (side*5.3, 1, 16), 1.14)
    for z in (14, 16, 20, 22.7):
        m.ring(recoil, (0, 0, z), 3.65, 1.25, .94, "gunmetal", "z", 10)
    for angle in range(4):
        recoil.add_box(-.85, .85, 2.5, 4, 12, 24, m.palette("silver"),
                       transform=lambda q: m._rot_z(q, pi/4 + angle*pi/2))
    _focus(recoil, 0, 27, 3.7, "red")
    m.make_piece(recoil, "muzzle", (0, 0, 27.5))
    return base


def twin():
    """Crossfire. Two independent red-beam gimbals with armored cowlings."""
    base = m.PieceMesh("base")
    _column(base, 0, [
        (15.5, 15.5, 3, "carbon"), (15.5, 14.4, 4, "silver"),
        (14.4, 11, 10, "gunmetal"), (11, 10, 12, "armor"),
        (10, 8.5, 31, "carbon"), (9, 9, 32, "gold"), (9, 7, 35, "gunmetal"),
        (7, 6, 47, "armor"), (7, 7, 49, "carbon"),
    ], 8)
    for i in range(4):
        a = i*pi/2
        _panel(base, a, (0, 12, 10, 7), (9, 11, 9, 8), "team")
        _panel(base, a, (9, 11, 9, 8), (15, 9, 6.8, 4), "silver")
        _panel(base, a, (2, 15.55, 7, .5), (5, 15.5, 7, .6), "carbon")
        _panel(base, a, (2.8, 15.84, 5, .3), (4, 15.84, 5, .3), "red")
        _panel(base, a, (12, 10, 5, 4), (30, 8, 5, 3), "team")
        for h in (16, 20, 24):
            _panel(base, a, (h, 13.7-h*.14, 5.4, 1.2),
                   (h+1.4, 13.5-h*.14, 5.4, 1.2), "gunmetal")
        _panel(base, a+pi/4, (8, 11, 2, 4), (30, 8, 2, 3), "armor")
        _panel(base, a+pi/4, (33, 7.5, 2, 1.1), (46, 6, 2, 1), "copper")
        _piston(base, _rot_y((0, 7, 13), a+pi/4), _rot_y((0, 30, 9), a+pi/4), 1.5)
        _panel(base, a, (34, 7.1, 5.9, 1.9), (46, 6.5, 4.5, 2), "gunmetal")
        for y in (37, 40, 43):
            _panel(base, a, (y, 10-y*.055, 3.7, 1), (y+.87, 10-y*.055, 3.7, 1), "carbon")
    for suffix, h in (("", 49), ("2", 76)):
        yaw = m.make_piece(base, "yaw"+suffix, (0, h, 0))
        _column(yaw, 0, [(8, 8, 1.5, "team"), (8, 6.8, 3.5, "gunmetal")])
        pitch = m.make_piece(yaw, "pitch"+suffix, (0, 13, 0))
        for side in (-1, 1):
            _panel(yaw, side*pi/2, (2, 5, 8, 5), (13, 9, 10, 4), "armor")
            if not suffix:
                _panel(yaw, side*pi/2, (13, 9, 10, 4), (25, 6, 7, 4), "gunmetal")
            m.disk(yaw, (side*10, 13, 0), 5.8, 5, "carbon", "x", 8)
            m.disk(yaw, (side*12.6, 13, 0), 5, 1.1, "team", "x", 8)
            m.disk(yaw, (side*13.5, 13, 0), 3.2, 1.2, "gunmetal", "x", 8)
            m.ring(yaw, (side*14, 13, 0), 2.4, .7, .65, "red", "x", 8)
            m.disk(yaw, (side*14, 13, 0), 1.1, .9, "silver", "x", 6)
            for dy in (-2.85, 2.85):
                for dz in (-2.85, 2.85):
                    m.disk(yaw, (side*13.2, 13+dy, dz), .52, .5, "armor", "x", 6)
            _feed(yaw, [(side*6, 2, -1), (side*10, 4, -2),
                        (side*12, 9, -2), (side*10, 12, -2)], 1.07, "carbon")
        if not suffix:
            _column(yaw, 24, [(8, 8, 25.5, "armor"), (7, 7, 27, "red")])
        _housing(pitch, 0, [
            (-11, 0, 9, 9, "carbon"), (-8, 0, 14, 14, "team"),
            (-5, 0, 14, 14, "carbon"), (-4.3, 0, 14, 14, "team"),
            (5, 0, 14, 14, "armor"), (6, 0, 13, 13, "gunmetal"),
            (10, 0, 11, 10, None)])
        # Swept dorsal fins make each head read separately when seen from above.
        for side in (-1, 1):
            _housing(pitch, side*5, [
                (-14, 6.5, 1.4, 2.6, "gunmetal"), (-12, 6, 1.8, 3, "team"),
                (-6, 5, 2.7, 4.3, "armor"), (4, 5, 2.2, 2.5, None)])
        m.disk(pitch, (0, 0, -11.4), 4.5, 1, "armor", "z", 8)
        m.disk(pitch, (0, 0, -12.1), 3.3, .7, "carbon", "z", 8)
        m.box(pitch, (0, 0, -12.5), (1, 4.1, .35), "red")
        _radiator(pitch, 0, 7.1, -2, 7.2, 11, "team")
        recoil = m.make_piece(pitch, "recoil"+suffix)
        m.disk(recoil, (0, 0, 14), 3.5, 11, "carbon", "z", 8)
        m.disk(recoil, (0, 0, 13), 3.9, 4, "red", "z", 8)
        for side in (-1, 1):
            _housing(recoil, side*4.1, [
                (8, 0, 3, 7, "team"), (14, 0, 3, 7, "silver"), (19, 0, 2, 4, None)])
            _piston(recoil, (side*5.3, .15, 9), (side*5, .15, 18), .88)
        for z in (12, 14, 16):
            m.disk(recoil, (0, 0, z), 4, .95, "gunmetal", "z", 8)
        _focus(recoil, 0, 21, 4.2, "red")
        m.make_piece(recoil, "muzzle"+suffix, (0, 0, 21.5))
    return base


def hlt():
    """Sun Lance. A solar concentrator between winged green-beam cannons."""
    base = m.PieceMesh("base")
    _column(base, 0, [
        (15.5, 15.5, 4, "gunmetal"), (15.5, 14, 7, "silver"),
        (13, 9, 28, "carbon"), (9, 8, 31, "armor"), (8, 6, 60, "gunmetal"),
        (7.5, 8, 64, "armor"), (8, 8, 66, "lime"), (8, 9, 68, "carbon"),
    ])
    for i in range(4):
        a = i*pi/2
        _panel(base, a+pi/4, (0, 14, 8, 8), (9, 13, 7, 7), "gunmetal")
        _panel(base, a+pi/4, (9, 13, 7, 7), (28, 9, 4, 3), "ceramic")
        _panel(base, a+pi/4, (2, 18, 4.5, 1), (8, 16.8, 5, 1), "team")
        _panel(base, a, (5, 13.8, 7, 3), (27, 9, 5, 3.5), "team")
        _panel(base, a, (8, 14.9, 2.7, .6), (25, 11, 2, .8), "hazard")
        _panel(base, a, (30, 7, 6, 4), (60, 6, 3, 3), "armor")
        _panel(base, a, (34, 9, 3, .6), (58, 7.5, 1.5, .6), "carbon")
        _panel(base, a, (53, 7.9, 1.6, .65), (58, 7.57, 1.5, .65), "lime")
        _piston(base, _rot_y((0, 10, 14.7), a+pi/4), _rot_y((0, 34, 9), a+pi/4), 1.48)
        _feed(base, [_rot_y(pt, a+pi/4) for pt in
                     ((0, 29, 9), (0, 33, 11), (0, 56, 9), (0, 61, 6))], .92, "armor")
        _panel(base, a+pi/4, (28, 9, 3.7, 3.5), (62, 7, 3.7, 3), "carbon")
    for y, radius in ((31, 10.2), (34, 10.1), (57, 8.8), (59, 8.8)):
        m.ring(base, (0, y, 0), radius, 2.2, 1, "gunmetal", sides=12)
    yaw = m.make_piece(base, "yaw", (0, 68, 0))
    _column(yaw, 0, [(9, 11, 3, "team"), (11, 11, 5, "silver")])
    pitch = m.make_piece(yaw, "pitch", (0, 11, 0))
    recoil = m.make_piece(pitch, "recoil")
    m.disk(yaw, (0, 8, 0), 6.8, 24, "gunmetal", "x", 10)
    _housing(pitch, 0, [
        (-17, 2, 9, 10, "gunmetal"), (-11, 2, 17, 17, "armor"),
        (5, 2, 17, 17, "team"), (12, 2, 11, 12, None)])
    m.disk(pitch, (0, 11, 0), 7, 2.7, "carbon", sides=10)
    m.ring(pitch, (0, 12.5, 0), 6, 1, 1, "armor", sides=10)
    m.disk(pitch, (0, 12.3, 0), 4.6, 1, "gunmetal", sides=10)
    m.disk(pitch, (0, 13, 0), 2, 1, "lime", sides=10)
    m.disk(pitch, (0, 2, 12.1), 4.6, .8, "carbon", "z", 8)
    m.ring(pitch, (0, 2, 12.6), 3.6, .7, .6, "armor", "z", 8)
    m.disk(pitch, (0, 2, 12.65), 2.2, .7, "lime", "z", 8)
    for i in range(10):
        _panel(pitch, i*pi/5, (11.4, 6, 1.3, 3), (13.7, 7.3, .85, 1.6), "silver")
    for side in (-1, 1):
        x = side*13
        _housing(pitch, x, [
            (-13, 0, 12, 11, "armor"), (-9, 0, 17, 15, "gunmetal"),
            (7, 0, 17, 15, "silver"), (11, 0, 15, 13, "carbon"),
            (14, 0, 13, 12, None)])
        _housing(pitch, side*15.5, [
            (-22, 1, 6, 4, "team"), (-13, 4.5, 11, 8, "ceramic"),
            (-5, 6, 16, 8, "ceramic"), (-1, 6, 16, 8, "gunmetal"), (-.44, 6, 16, 8, "ceramic"),
            (6, 6, 16, 8, "carbon"),
            (8, 5, 15, 7, "armor"), (11, 4, 13, 6, None)])
        _housing(pitch, side*14, [
            (-25, 4, 3.2, 2.3, "gunmetal"), (-20, 5, 4, 3, "silver"),
            (-12, 7, 6, 3, "team"), (-4, 8, 6, 2, None)])
        _radiator(pitch, side*16, 10.1, .5, 7, 10.6, "armor")
        _feed(pitch, [(side*5, 8, -10), (side*6, 11, -12),
                      (side*11, 11, -10), (side*12, 9, -4)], .93, "carbon")
        _piston(pitch, (side*20, 6, -4), (side*16, 4, -21), 1.31)
        m.disk(pitch, (side*21, 0, 0), 6.5, 4, "carbon", "x", 10)
        m.disk(pitch, (side*23, 0, 0), 5.4, 1.5, "team", "x", 10)
        m.ring(pitch, (side*24, 0, 0), 4, 1.1, 1, "armor", "x", 10)
        m.disk(pitch, (side*24, 0, 0), 2.6, 1.4, "lime", "x", 10)
        m.disk(recoil, (x, 0, 20), 3.4, 18, "silver", "z", 8)
        m.disk(recoil, (x, 0, 20), 3.8, 9, "lime", "z", 8)
        for z in (15, 24):
            m.disk(recoil, (x, 0, z), 5.5, 2, "gunmetal", "z", 8)
            m.ring(recoil, (x, 0, z), 5.65, .55, .8, "silver", "z", 8)
        for d in (-1, 1):
            m.box(recoil, (x+d*4.5, 0, 20), (1.5, 3.6, 13), "armor")
            m.disk(recoil, (x+d*5, 0, 20), .8, 8, "silver", "z", 6)
            m.box(recoil, (x, d*4.5, 20), (3, 1.9, 11), "gunmetal")
        for z in (17.2, 21.5):
            m.disk(recoil, (x, 0, z), 4.34, 2.2, "armor", "z", 8)
        _focus(recoil, x, 29, 4, "lime")
        m.make_piece(recoil, "muzzle" if side == 1 else "muzzle2", (x, 0, 29.5))
    return base
