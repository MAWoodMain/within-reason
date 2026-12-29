"""The Assessor. A six-shoe walking dredger, +Y up, cutter toward +Z."""

from math import cos, pi, sin

from votive import (
    black,
    box,
    child,
    cream,
    iron,
    lamp,
    lib,
    olive,
    panel,
    rod,
    rub,
    rust,
    shell,
    sides,
    steel,
    tan,
    team,
    tread,
)


def _shoe(base, index, side, z):
    """A tracked pontoon and its inclined hydraulic walking beam."""
    leg = child(base, "leg" + str(index), side * 29, 26, z)
    rod(leg, black, (-7, 0, 0), (7, 0, 0), 6)
    rod(leg, iron, (0, 0, 0), (12 * side, -18, 0), 7, 0.82)
    for end in sides:
        rod(leg, rust, (0, 1, 6 * end), (7 * side, -8, 6 * end), 2)
        rod(leg, steel, (7 * side, -8, 6 * end), (13 * side, -17, 6 * end), 1.25)
    box(leg, team, 8 * side, -8, 0, 9, 12, 11, 0.83)
    rod(leg, steel, (10 * side, -8, 0), (14 * side, -8, 0), 4.2)
    rod(leg, black, (14 * side, -8, 0), (15 * side, -8, 0), 3.2)
    rod(leg, tan, (15 * side, -8, 0), (15.4 * side, -8, 0), 1.75, n=6)
    box(leg, tread, 13 * side, -23, 0, 18, 6, 21)
    box(leg, iron, 13 * side, -18, 0, 19, 5, 22, 0.81)
    box(leg, rust, 22 * side, -19, 0, 2, 2, 16)
    for t in range(-8, 9, 4):
        box(leg, steel, 13 * side, -24, t, 18.5, 3.8, 2.2)


def _bucket_wheel(base):
    rotor = child(base, "wheel", 0, 26, 39)
    rod(rotor, iron, (-10, 0, 0), (10, 0, 0), 13.6, n=16)
    for s in sides:
        rod(rotor, rust, (9 * s, 0, 0), (11 * s, 0, 0), 15.5, n=16)
        rod(rotor, black, (11 * s, 0, 0), (12 * s, 0, 0), 12.6, n=16)

    # Hollow scoops, open on the leading edge. The lip carries replaceable teeth.
    for i in range(8):
        a = i * pi / 4

        def point(x, r, t):
            return (x, r * cos(a) - t * sin(a), r * sin(a) + t * cos(a))

        for s in sides:
            rod(rotor, steel, point(11.7 * s, 4, 0), point(11.7 * s, 13.5, 0), 1.4, n=4)
            panel(rotor, iron, [point(11 * s, r, t) for r, t in ((13, -4), (21, -3), (22, 5), (13, 3))], (s, 0, 0))
        profile = [(13, 3), (13, -4), (21, -3), (22, 5)]
        for (r, t), (R, T), color in zip(profile, profile[1:], (black, steel, iron)):
            face = [point(-11, r, t), point(11, r, t), point(11, R, T), point(-11, R, T)]
            panel(rotor, color, face, None)
            panel(rotor, rub, face[::-1], None)
        rod(rotor, rust, point(-11, 22, 5), point(11, 22, 5), 1.2, n=4)
        for x in (-8, 0, 8):
            rod(rotor, tan, point(x, 22, 4), point(x, 23, 8), 2.4, 0.57, 4)


def _winch(base, s, suffix):
    """Spool bearings, fairlead cables and the two fixed cutter arms."""
    spool = child(base, "winch" + suffix, 35 * s, 42, 0)
    rod(spool, tread, (-8, 0, 0), (8, 0, 0), 10, n=16)
    for x in (-8, 8):
        rod(spool, team, (x - 1, 0, 0), (x + 1, 0, 0), 13, n=12)
    for x in (-5, -1.6, 1.6, 5):
        rod(spool, steel, (x - 0.6, 0, 0), (x + 0.6, 0, 0), 10.3, n=16)
    rod(spool, black, (9 * s, 0, 0), (9.7 * s, 0, 0), 10.6, n=12)
    for i in range(6):
        a = i * pi / 3
        rod(spool, tan, (10 * s, 3 * cos(a), 3 * sin(a)), (10 * s, 9 * cos(a), 9 * sin(a)), 1.8, 0.7, 4)
    rod(spool, steel, (9.7 * s, 0, 0), (11 * s, 0, 0), 4.7, n=8)
    rod(spool, rust, (11 * s, 0, 0), (12 * s, 0, 0), 3.2)
    rod(base, iron, (32 * s, 41, 0), (28 * s, 24, 0), 5)
    rod(base, olive, (22 * s, 25, 8), (17 * s, 26, 39), 7, 1.12, 6)
    rod(base, team, (16 * s, 30, 6), (16 * s, 29, 39), 4.8, 0.75, 5)
    rod(base, steel, (12 * s, 26, 39), (24 * s, 26, 39), 6.6, n=12)
    rod(base, black, (24 * s, 26, 39), (25 * s, 26, 39), 5.1)
    rod(base, rust, (25 * s, 26, 39), (26 * s, 26, 39), 3.5)
    for d in sides:
        rod(base, steel, ((35 + d * 4) * s, 51, 5), ((24 + d * 3) * s, 35, 34), 0.85, n=5)
    rod(base, tan, (19 * s, 35, 34), (29 * s, 35, 34), 2.2)
    rod(base, iron, (24 * s, 26, 39), (24 * s, 35, 34), 2.3)


def _cutter(base):
    mount = child(base, "turret", 0, 67, -5)
    rod(mount, black, (0, -12, 0), (0, -6, 0), 14, n=12)
    rod(mount, rust, (0, -10, 0), (0, -9, 0), 14.5, n=12)
    rod(mount, steel, (-18, 0, 0), (18, 0, 0), 5.5)
    gun = child(mount, "pitch", 0, 0, 0)
    shell(gun, iron, [(-7, 9, -16, 8), (6, 10, -14, 6), (10, 6, -12, 5)])
    box(gun, team, 0, 10, -4, 11, 2, 15, 0.92)
    for s in sides:
        box(mount, olive, 14 * s, -1, 0, 7, 18, 16, 0.8)
        box(mount, team, 14 * s, 8.3, 0, 6, 2, 13)
        rod(mount, team, (18 * s, 0, 0), (19 * s, 0, 0), 4.4, n=6)
        rod(mount, black, (19 * s, 0, 0), (20 * s, 0, 0), 2.8, n=6)
        box(gun, rust, 7 * s, 0, 17, 3.4, 10, 22, 0.86)
        box(gun, steel, 7 * s, 0, 26, 3.7, 9, 5)
        box(gun, lamp, 7 * s, 0, 28.7, 2, 6, 0.6)
    rod(gun, black, (0, 0, 4), (0, 0, 30), 6.8, 0.78)
    for z in (10, 14, 18, 22):
        rod(gun, steel, (0, 0, z), (0, 0, z + 2), 7)
    for color, z, depth, r in ((team, 26, 6, 7), (iron, 32, 1, 5.6), (lamp, 33, 0.5, 4)):
        rod(gun, color, (0, 0, z), (0, 0, z + depth), r)
    child(gun, "flare", 0, 0, 34)


def assessor():
    base = lib.PieceMesh("base")
    shell(base, black, [(15, 21, -42, 11), (25, 30, -48, 14), (32, 29, -45, 13)])
    shell(base, iron, [(27, 32, -47, 16), (38, 29, -49, 11), (44, 22, -40, 7)])
    shell(base, olive, [(42, 22, -26, 10), (50, 26, -24, 14), (56, 18, -22, 10)])
    box(base, black, 0, 50, 13, 29, 6, 4)
    box(base, rust, 0, 50, 15, 25, 3, 1)
    box(base, cream, 0, 50, 15.6, 9, 2.1, 0.5)
    for i, z in enumerate((-33, -4, 25)):
        # Each tripod has the outer two shoes on one side and opposite middle shoe.
        for j, s in enumerate(sides):
            _shoe(base, 2 * i + 1 + (i + j) % 2, s, z)
    for s, suffix in zip(sides, "lr"):
        # The forward shoes hang beyond the main hull. Sliding their upper
        # joints inside this outrigger keeps them seated throughout the stride.
        box(base, iron, s * 26, 24, -4, 13, 12, 77, 0.82)
        box(base, steel, s * 26, 30, 23, 10, 1.4, 21)
        box(base, black, s * 26, 25, 34.5, 9, 6, 1)
        box(base, lamp, s * 26, 26, 35.2, 6, 2, 0.7)
        _winch(base, s, suffix)
        # Heat exchangers above the rear counterweight.
        box(base, team, 24 * s, 38, -31, 14, 17, 26, 0.81)
        box(base, iron, 30.7 * s, 36, -32, 2, 9, 19)
        for z in (-38, -34, -30, -26):
            rod(base, tan, (32 * s, 33, z - 1), (32 * s, 39, z + 1), 1.15, n=4)
        for z in (-40, -36, -32, -28, -24):
            box(base, black, 24 * s, 46.6, z, 8, 0.8, 2)
        for z in (-31, -41):
            rod(base, iron, (14 * s, 38, z), (14 * s, 54, z), 5, 0.86)
            rod(base, steel, (14 * s, 51, z), (14 * s, 54, z), 5.2)
            rod(base, black, (14 * s, 54, z), (14 * s, 55, z), 4)
            rod(base, rust, (14 * s, 55, z), (14 * s, 55.2, z), 2.8)
        for i in range(4):
            rod(base, tan, (s * (7 + i * 4), 29, -47.5), (s * (10 + i * 4), 36, -49.3), 1.2, n=4)
    _bucket_wheel(base)
    _cutter(base)
    return base
