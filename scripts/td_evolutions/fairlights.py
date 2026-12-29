"""Skyfair's Piledriver and Festival Lights, using the stock Skyfair rigs."""
from math import cos, sin

import mesh as m


def _piece(parent, name):
    return next(p for p in parent.children if p.name == name)


def _lantern(base, x, z, color):
    """Pleated paper lantern hung from a canopy rib, with brass end caps."""
    m.bar(base, (x, 46, z), (x, 43, z), .24, "gold", sides=5)
    m.axis_shape(base, [(-2.7, 1), (-1.6, 1.85), (1.6, 1.85), (2.7, 1)],
                 (x, 40.7, z), color, "y", 8, [color, "hot"] * 4)
    for y in (38, 43.4):
        m.disk(base, (x, y, z), 1.18, .68, "brass", sides=8)
    m.bar(base, (x, 37.8, z), (x, 35.1, z), .3, "coral", .82, sides=5)


def lanternhouse():
    """Festival Lights. The new pagoda rides above the lighthouse balcony."""
    base = m.lanternhouse()
    lens = _piece(base, "lens")
    # Keep the gallery and striped lower tower. Replace the old roof and
    # supporting bars above the rail with a kingpost through the rotating lens.
    kept = []
    for i in range(0, len(base.indices), 3):
        tri = [base.vertices[j] for j in base.indices[i:i + 3]]
        if all(v[1] < 33 for v in tri):
            kept.extend(tri)
    base.vertices = kept
    base.indices = list(range(len(kept)))
    lens.offset = (0, 37.2, 0)
    m.disk(base, (0, 37, 0), 1.9, 19, "brass", sides=8)
    m.disk(base, (0, 28.9, 0), 4, 1.8, "teal", sides=10)

    # The original amber Fresnel lens now has a turquoise counterpart.
    m.disk(lens, (0, 0, -3.6), 7.3, 7.4, "teal", "z")
    m.disk(lens, (0, 0, -7.55), 6.65, 1.15, "cyan", "z")
    for sign in (-1, 1):
        m.disk(lens, (0, 0, sign * 8.35), 3.2, 1.2, "teal", "z", 10)
        m.star(lens, (0, 0, sign * 9), 3.1, sign=sign, material="hot")
        m.ring(lens, (0, 0, sign * 6), 7.35, .8, 1.5, "brass", "z")
    for r in (4.3, 6.8):
        m.ring(lens, (0, 0, -8.2), r, .55, .68, "gold", "z")

    # Flared, ribbed tent and a second tier of illuminated palace windows.
    m.disk(base, (0, 46, 0), 15.8, 1.35, "brass", sides=16)
    m.axis_shape(base, [(46.6, 15.75), (49, 10), (52.6, 6.6)], (0, 0, 0),
                 "teal", "y", 16, ["teal", "team"] * 8)
    m.disk(base, (0, 52.6, 0), 7.2, 1.25, "gold", sides=8)
    m.disk(base, (0, 55.3, 0), 5.8, 4.5, "glass", sides=8)
    m.disk(base, (0, 57.7, 0), 9.1, 1.05, "brass", sides=16)
    m.axis_shape(base, [(58.1, 9), (60.7, 4.4), (64.6, 1.2)],
                 (0, 0, 0), "coral", "y", 16, ["coral", "cream"] * 4)
    for i in range(8):
        angle = m.TAU * i / 8
        x, z = cos(angle), sin(angle)
        m.bar(base, (6*x, 52.6, 6*z), (6*x, 58, 6*z), .61, "teal", sides=5)
        m.bar(base, (6.7*x, 52.6, 6.7*z), (10*x, 49, 10*z), .52, "gold", sides=5)
        m.bar(base, (10*x, 49, 10*z), (15.7*x, 46.6, 15.7*z), .55, "gold", sides=5)
        _lantern(base, 14.6*x, 14.6*z, "glass" if i % 2 else "red")
    m.sphere(base, (0, 64.9, 0), (1.8, 1.8, 1.8), "gold", 8)
    m.flag(base, (0, 65, 0), 10.6, 10.4, "team")
    m.ring(base, (0, 24.8, 0), 7.5, 1.2, 2.4, "team", sides=8)
    m.ring(base, (0, 11.4, 0), 10.5, 1.35, 1.5, "brass", sides=8)
    return base


def _flywheel(yaw, side):
    """Two great toothed wheels with a fixed fairground star on each hub."""
    x = 15.45 * side
    m.ring(yaw, (x, 22, 0), 7.8, 1.6, 2.6, "brass", "x", 20)
    m.disk(yaw, (x, 22, 0), 3.8, 3.2, "team", "x", 12)
    m.star(yaw, (x + side * 1.64, 22, 0), 3.16, normal="x", sign=side)
    for i in range(12):
        a = m.TAU * i / 12
        y, z = cos(a), sin(a)
        if i % 2 == 0:
            m.bar(yaw, (x, 22, 0), (x, 22 + y*7.4, z*7.4), 1.28, "coral", .96, 5)
        yaw.add_box(-1.25, 1.25, 8.25, 9.75, -1.08, 1.08, m.palette("gold"),
                    transform=lambda p: (x+p[0], 22 + y*p[1] - z*p[2], z*p[1] + y*p[2]))


def rivetpress():
    """Piledriver. Flywheels, pressure vessels and a gilded star-shaped die."""
    base = m.rivetpress()
    yaw = _piece(base, "yaw")
    pitch = _piece(yaw, "pitch")
    ram = _piece(pitch, "recoil")
    _piece(ram, "muzzle").offset = (0, 0, 27)

    # Keep the pennant on the rear corner of the slewing carriage.
    flag = _piece(base, "rankflag")
    base.children.remove(flag)
    yaw.children.append(flag)
    flag.offset = (0, 2, -1)
    _piece(base, "rankcrest").offset = (0, 0, 1.6)
    m.disk(base, (0, 5.4, 19.5), 3.1, 1.9, "teal", "z", 10)
    m.disk(yaw, (0, 7.6, 0), 18.5, 1.8, "teal")
    m.ring(yaw, (0, 8.58, 0), 15.2, 4, .34, "team")
    m.ring(yaw, (0, 8.6, 0), 12.6, .9, .4, "brass")
    for step in range(16):
        angle = m.TAU * step / 16
        x, z = cos(angle), sin(angle)
        m.bar(yaw, (13.5*x, 8.8, 13.5*z), (16.4*x, 8.8, 16.4*z),
              .42, "ivory", .73, 4)
    m.ring(yaw, (0, 8.5, 0), 18, 1, 1.15, "gold")
    m.bar(yaw, (-12, 8, -8), (-15.4, 8, -11.78), 1.25, "brass")

    # The original guide cylinders drive a much larger hammer.
    m.disk(ram, (0, 0, 18.8), 8.7, 4.75, "teal", "z", 8)
    m.ring(ram, (0, 0, 21), 8.3, 1.1, 1.5, "gold", "z", 8)
    m.disk(ram, (0, 0, 22), 6.3, 2.2, "navy", "z", 8)
    m.disk(ram, (0, 0, 23.4), 4.8, 1, "amber", "z", 10)
    m.disk(ram, (0, 0, 25), 3.6, 2.25, "brass", "z", 10)
    m.star(ram, (0, 0, 26.2), 3.3, material="hot")

    for side in (-1, 1):
        _flywheel(yaw, side)
        m.bar(yaw, (14*side, 8, 4), (12*side, 21, 0), 2.3, "navy", 1.7, 6)
        m.disk(yaw, (14*side, 9.25, 4), 3.1, 1.8, "brass", sides=8)
        m.box(ram, (side*9, 0, 15.6), (4, 12.5, 4.6), "team")
        for y in (-4, 4):
            m.disk(ram, (9*side, y, 18.1), 1.3, 1.5, "gold", "z", 6)
        # Twin steam stacks ride the pitch carriage. The rear brass
        # manifolds connect each one back into the original press housing.
        x = side * 5.2
        m.disk(pitch, (x, 10, -5.2), 3.2, 8.2, "team", sides=10)
        for y in (7.6, 13.7):
            m.disk(pitch, (x, y, -5.2), 3.7, 1.2, "gold", sides=10)
        m.disk(pitch, (x, 15, -5.2), 2.65, 2, "glass", sides=10)
        pitch.add_prism(10, 3.1, 4.1, 15.8, 18.4, (x, 0, -5.2), m.palette("brass"))
        m.disk(pitch, (x, 18.47, -5.2), 3.4, .18, "dark", sides=10)
        m.disk(pitch, (x, 18.58, -5.2), 1.9, .15, "amber", sides=10)
        m.bar(pitch, (x, 10, -7), (x, 10, -12), 1.25, "copper")
        m.bar(pitch, (x, 10, -12), (x, 0, -12), 1.25, "copper")
        m.bar(pitch, (x, 0, -12), (x, 0, -8), 1.25, "copper")
        for y in (0, 10):
            m.sphere(pitch, (x, y, -12), (1.5, 1.5, 1.5), "gold", 8)
    return base
