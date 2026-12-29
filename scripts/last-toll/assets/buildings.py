"""Mercy Basin landmarks. +Y is up, entrances face +Z. The build script supplies the Order atlas."""

from math import cos, pi, sin

from factories import lancet
from regalia import arch, bell, fork, seal
from votive import (
    black,
    box,
    brass,
    child,
    cream,
    glass,
    iron,
    lamp,
    lib,
    olive,
    oval,
    panel,
    red,
    rod,
    rust,
    sand,
    shell,
    sides,
    steel,
    tan,
    team,
    uv,
)


def _court():
    b = lib.PieceMesh("base")
    shell(b, iron, [(0, 39, -37, 37), (4, 38, -36, 36)])
    shell(b, brass, [(4, 37, -35, 35), (5, 37, -35, 35)])
    shell(b, olive, [(5, 36, -34, 34), (6, 36, -34, 34)])
    for s in sides:
        for t in sides:
            box(b, team, 30 * s, 5.3, 28 * t, 9, 2, 8, 0.73)
            box(b, lamp, 30 * s, 6.4, 28 * t, 4, 0.4, 1.8)
    return b


def _stack(p, x, y, z, sections, n=12):
    """Cast a shaft in bands given by (metal, height, bottom radius, top radius)."""
    for metal, height, r, end in sections:
        rod(p, metal, (x, y, z), (x, y + height, z), r, end / r, n)
        y += height


def _dial(p, x, y, z, r):
    """Enamelled instrument face with twelve hour marks."""
    for depth, radius, metal in ((3, 1, brass), (3.5, 0.91, tan), (4, 0.81, black)):
        rod(p, metal, (x, y, z), (x, y, z + depth), r * radius, n=24)
    for i in range(12):
        a = i * pi / 6
        w = 1 if i % 3 else 1.6
        box(p, cream, x + 0.67 * r * sin(a), y + 0.67 * r * cos(a), z + 4.12, w, w, 0.5)


def fare():
    """Open tram platform with a punch drum above the gates and a glazed steel canopy."""
    b = _court()
    for z in range(-29, 34, 7):
        box(b, black, 0, 6.3, z, 22, 0.7, 3)
    for s in sides:
        box(b, steel, 7 * s, 6.9, 0, 2, 1.3, 70)
        x = 24 * s
        box(b, sand, x, 13, -3, 18, 15, 49)
        box(b, team, x, 21, -3, 20, 2, 52)
        box(b, cream, x, 12, 21, 14, 13, 3)
        box(b, black, x, 14, 22.8, 10, 6, 1)
        box(b, lamp, x, 14, 23.4, 7, 3, 0.5)
        box(b, tan, x, 10.9, 23, 12, 1.5, 5)
        for z in range(-22, 20, 9):
            lancet(b, 33 * s, 7, z, 6, 12, (s, 0))
        for z in (-24, -4, 17):
            rod(b, brass, (x, 21, z), (x, 33, z), 2)
            rod(b, tan, (x, 27, z), (s * 12, 35, z), 1.1)
            rod(b, tan, (x, 27, z), (s * 34, 31, z), 1.1)
            rod(b, cream, (s * 37, 31, z), (0, 38, z), 1.35, n=4)
        for z in (-25, -15, -5, 5, 15):
            panel(
                b,
                glass,
                [
                    (37 * s, 31.2, z - 4.6),
                    (0, 38.2, z - 4.6),
                    (0, 38.2, z + 4.6),
                    (37 * s, 31.2, z + 4.6),
                ],
                (0, 1, 0),
            )
        box(b, brass, s * 37, 31, -5, 2, 2.6, 51)
        box(b, iron, s * 13, 29, 23, 5, 22, 9)
        box(b, tan, s * 13, 40, 23, 6, 3, 10)
        rod(b, brass, (s * 10, 32, 23), (s * 17, 32, 23), 4)
        rod(b, lamp, (s * 17, 32, 23), (s * 18, 32, 23), 2.4)
    arch(b, 0, 6, 23, 28, 21)
    box(b, team, 0, 38, -6, 6, 2, 50)
    bell(b, 0, 39, -6, 6)
    drum = child(b, "counter", 0, 32, 23)
    rod(drum, black, (-11, 0, 0), (11, 0, 0), 6)
    for x in (-7, 0, 7):
        rod(drum, tan, (x - 3.1, 0, 0), (x + 3.1, 0, 0), 6.4)
        for i in range(8):
            a = pi * (i + 0.5) / 4
            rod(
                drum,
                red if i % 3 == 0 else black,
                (x - 2, 5.9 * cos(a), 5.9 * sin(a)),
                (x + 2, 5.9 * cos(a), 5.9 * sin(a)),
                1,
                n=4,
            )
    return b


def switch():
    """High-voltage knife switch. A porcelain handle swings in front of the coils."""
    b = _court()
    for s in sides:
        x = s * 21
        _stack(
            b,
            x,
            6,
            -5,
            [
                (iron, 5, 16, 14),
                (team, 3, 14, 14),
                (tan, 2, 15, 15),
                (glass, 29, 10, 10),
                (brass, 3, 15, 13),
                (cream, 5, 10, 8),
                (tan, 3, 9, 7),
                (steel, 4, 4, 3),
            ],
        )
        for i in range(6):
            y = 17 + 4.5 * i
            b.add_ring(12, 11, 4, 2.7, (x, y, -5), uv(brass), uv(rust), uv(tan))
        oval(b, lamp, x, 60, -5, 3.5, 3.5, 3.5)
        # Return bus and contacts either side of the swing.
        rod(b, brass, (x, 11, -16), (x, 12, -28), 3)
        rod(b, tan, (x, 12, -28), (0, 12, -28), 2.4)
        rod(b, steel, (x, 14, 3), (x, 13, 23), 3)
        _stack(
            b,
            x,
            6,
            23,
            [
                (iron, 9, 8, 7),
                (team, 2, 8, 8),
                (sand, 19, 6, 5),
                (tan, 3, 7, 6),
                (lamp, 3, 4, 4),
            ],
        )
        rod(b, brass, (x, 36, 23), (s * 13, 40, 23), 2.3)
    box(b, iron, 0, 11, 22, 20, 12, 14, 0.8)
    rod(b, tan, (0, 16, 14), (0, 16, 31), 6)
    rod(b, olive, (0, 16, 31), (0, 16, 33), 4)
    seal(b, 0, 16, 33, 5.6)
    lever = child(b, "lever", 0, 16, 22)
    for s in sides:
        box(lever, brass, 2 * s, 14, 0, 2.6, 29, 4)
    box(lever, team, 0, 27, 0, 9, 5, 6)
    rod(lever, cream, (0, 29, 0), (0, 38, 0), 2.4)
    rod(lever, tan, (-7, 39, 0), (7, 39, 0), 2.7)
    return b


def eye():
    """Enemy rangefinder. Narrow, unadorned Cortex tower with two objective lenses."""
    b = lib.PieceMesh("base")
    _stack(
        b,
        0,
        0,
        0,
        [
            (black, 5, 33, 31),
            (steel, 3, 30, 29),
            (iron, 11, 25, 17),
            (team, 4, 18, 18),
            (black, 23, 13, 10),
            (steel, 5, 16, 18),
            (iron, 4, 18, 18),
            (rust, 2, 13, 13),
        ],
        8,
    )
    for s in sides:
        for t in sides:
            x, z = s * 22, t * 22
            box(b, iron, x, 5, z, 17, 10, 17, 0.8)
            rod(b, steel, (x, 9, z), (s * 8, 48, t * 8), 4, 0.66, 4)
            rod(b, team, (x, 10, z), (s * 9, 35, t * 9), 4, 0.5, 4)
            box(b, rust, x, 10, z, 8, 2, 8)
        for h in (28, 33, 38):
            box(b, rust, 0, h, s * 11.6, 9, 1, 2)
    optic = child(b, "optic", 0, 57, 0)
    box(optic, black, 0, 6, 0, 57, 10, 12)
    box(optic, iron, 0, 8, 0, 26, 14, 20, 0.68)
    box(optic, team, 0, 12, 8, 14, 3, 4)
    for s in sides:
        x = 23 * s
        for c, z0, z1, r in [
            (iron, -14, 1, 10),
            (team, 1, 4, 10.6),
            (steel, 4, 14, 9),
            (black, 14, 16, 8),
            (rust, 16, 17, 6.5),
            (cream, 17, 17.6, 3.5),
        ]:
            rod(optic, c, (x, 7, z0), (x, 7, z1), r, n=8)
        box(optic, black, x, 15, 8, 19, 2, 21)
        box(optic, rust, x, 16, 3, 13, 1, 3)
        rod(optic, steel, (s * 7, 10, -4), (s * 7, 21, -4), 0.8)
    return b


def well():
    """A flared brass horn rises from a sunken pick-up, flanked by two tuning forks."""
    b = lib.PieceMesh("base")
    _stack(b, 0, 0, 0, [(iron, 4, 38, 37), (brass, 2, 37, 36), (black, 1, 35, 35)], 24)
    b.add_ring(24, 32, 5, 5, (0, 8, 0), uv(olive), uv(steel), uv(tan))
    # Turn the hollow horn wall in concentric bands so the dark throat remains open.
    profile = [
        (5, 7),
        (8, 22),
        (13, 32),
        (20, 39),
        (24, 41),
        (24, 44),
        (21, 44),
        (17, 41),
        (10, 34),
        (6, 23),
        (3, 7),
    ]

    def at(t, d, h):
        return (d * cos(t), h, d * sin(t) - 5)

    for i in range(16):
        a = i * pi / 8
        angle = a + pi / 8
        for j, ((r, y), (R, Y)) in enumerate(zip(profile, profile[1:])):
            color = (brass, brass, tan, brass, tan, tan, brass, brass, iron, black)[j]
            panel(
                b,
                color,
                [at(a, r, y), at(a, R, Y), at(angle, R, Y), at(angle, r, y)],
                None,
            )
        if i % 2 == 0:
            rod(b, team, at(a, 9, 22), at(a, 21, 39), 1.5, n=5)
        box(b, lamp, 32 * cos(a), 10.6, 32 * sin(a), 2.4, 1, 2.4)
    for s in sides:
        x = 27 * s
        _stack(b, x, 6, -3, [(iron, 7, 7, 6), (team, 3, 6, 6), (brass, 2, 6, 6)])
        fork(b, x, 18, -3, 28)
        rod(b, steel, (x, 14, -3), (s * 6, 19, -5), 2)
    box(b, olive, 0, 15, 22, 25, 17, 16, 0.87)
    _dial(b, 0, 21, 28, 15)
    needle = child(b, "needle", 0, 21, 33)
    rod(needle, rust, (0, -4, 0), (0, 11, 0), 1.8, 0.2, 5)
    rod(needle, tan, (0, 0, -2), (0, 0, 2), 2.8)
    return b


def school():
    """A clock tower behind a hinged rooftop landing stage. Two classrooms below."""
    b = _court()
    box(b, cream, 0, 16, -5, 62, 20, 47)
    box(b, brass, 0, 26, -5, 65, 2, 49)
    box(b, sand, 0, 28, -5, 66, 2, 50)
    box(b, iron, 0, 16, 19, 13, 20, 3)
    arch(b, 0, 6, 21, 16, 20)
    seal(b, 0, 13, 20.5, 6)
    for s in sides:
        box(b, team, s * 19, 25, 20, 26, 3, 5)
        for i in range(3):
            lancet(b, s * (12 + 7 * i), 9, 18.6, 6, 13)
        for z in range(-22, 18, 9):
            lancet(b, s * 31, 9, z, 7, 14, (s, 0))
        box(b, team, s * 23, 32, -15, 21, 8, 26, 0.5)
        box(b, tan, s * 23, 36, -15, 9, 1, 14)
        box(b, brass, s * 12, 40, -13, 2.4, 26, 22)
        for z in (-18, -9):
            lancet(b, 13.2 * s, 37, z, 6, 14, (s, 0))
    box(b, cream, 0, 41, -14, 23, 25, 22)
    _dial(b, 0, 42, -3, 10)
    rod(b, tan, (0, 42, 1.8), (0, 48, 1.8), 0.72)
    rod(b, red, (0, 42, 2.1), (-4, 40, 2.1), 0.94)
    box(b, brass, 0, 54, -14, 29, 2, 27)
    box(b, team, 0, 60, -14, 28, 11, 26, 0.15)
    oval(b, tan, 0, 66, -14, 2, 2, 2)
    rod(b, black, (-26, 31, 4), (26, 31, 4), 2.6)
    dock = child(b, "dock", 0, 31, 4)
    box(dock, olive, 0, 0, 16, 48, 3, 32)
    for s in sides:
        box(dock, tan, 23 * s, 1, 16, 2, 2.6, 32)
        for z in range(4, 32, 6):
            box(dock, lamp, 20 * s, 1.6, z, 2, 1, 3)
        rod(dock, steel, (25 * s, 0, 0), (19 * s, 0, 0), 2)
    dock.add_ring(16, 11, 1.7, 0.34, (0, 1.56, 16), uv(cream), uv(cream))
    for s in sides:
        box(dock, cream, 3.8 * s, 1.65, 16, 2, 0.5, 12)
    box(dock, cream, 0, 1.65, 16, 6, 0.5, 2)
    return b


def vault():
    """Rock-backed filing vault. Recessed portcullis slides into the safe above."""
    b = _court()
    shell(b, iron, [(5, 36, -32, 19), (25, 35, -31, 17), (35, 29, -30, 15)])
    box(b, brass, 0, 36, -7, 57, 3, 40)
    box(b, olive, 0, 39, -7, 53, 4, 37, 0.86)
    for s in sides:
        for z in (-21, -7, 7):
            x = s * 32
            box(b, steel, x, 16, z, 13, 23, 12, 0.64)
            rod(b, iron, (x, 27, z), (s * 24, 39, z), 4, 0.8, 5)
            box(b, brass, s * 36, 13, z, 3, 12, 5, 0.82)
        box(b, black, s * 24, 21, 20, 16, 30, 10)
        for i in range(5):
            box(b, sand, s * 24, 9 + i * 5.8, 25, 15, 5, 4)
            box(b, tan, s * 24, 9 + i * 5.8, 27, 7, 1.5, 1)
        box(b, brass, s * 14, 21, 22, 4, 32, 13)
        box(b, team, s * 14, 27, 29, 3, 14, 1)
        box(b, lamp, s * 14, 17, 29, 2, 4, 1)
    box(b, black, 0, 15, 20, 24, 18, 4)
    gate = child(b, "shutter", 0, 6, 23)
    for j in range(5):
        box(gate, steel, 0, 1.5 + 3 * j, 0, 24, 2.8, 1.5)
    box(gate, brass, 0, 1, 0, 24, 2, 2.5)
    box(b, olive, 0, 30, 25, 24, 17, 2)
    rod(b, tan, (0, 30, 25), (0, 30, 27), 9)
    rod(b, black, (0, 30, 27), (0, 30, 28), 7)
    seal(b, 0, 30, 28, 10)
    # Golden rails guard the roof trays of archival reels.
    for z in (-24, -4):
        box(b, tan, 0, 41, z, 48, 2, 1.5)
    for x in (-18, 0, 18):
        rod(b, black, (x, 41, -14), (x, 44, -14), 7)
        rod(b, brass, (x, 44, -14), (x, 47, -14), 8.2, n=12)
        rod(b, cream, (x, 47, -14), (x, 47.6, -14), 3)
        for j in range(6):
            a = j * pi / 3
            dx, dz = x + 5 * cos(a), -14 + 5 * sin(a)
            rod(b, iron, (dx, 47, dz), (dx, 47.3, dz), 1.75, n=6)
    return b


def hall():
    """Twin spill channels below a pivoting cradle and a tilt-cast vessel."""
    b = _court()
    _stack(b, 0, 6, 0, [(iron, 6, 25, 23), (tan, 1.5, 24, 24), (black, 2, 21, 21)], 16)
    for s in sides:
        x = s * 26
        box(b, iron, x, 10, 0, 26, 8, 16)
        box(b, rust, x, 14, 0, 26, 0.6, 10)
        for t in sides:
            box(b, brass, x, 14, t * 7, 26, 5, 2)
            _stack(
                b,
                x,
                6,
                t * 20,
                [
                    (iron, 10, 8, 7),
                    (team, 4, 7, 7),
                    (steel, 9, 6, 5),
                    (brass, 3, 6, 7),
                    (black, 1, 5, 5),
                    (rust, 0.5, 3, 3),
                ],
                8,
            )
    cradle = child(b, "ladle", 0, 15, 0)
    rod(cradle, steel, (0, 0, 0), (0, 3, 0), 22, n=16)
    rod(cradle, olive, (0, 3, 0), (0, 5, 0), 21, n=16)
    for t in sides:
        box(cradle, iron, 0, 14, 18 * t, 20, 28, 8, 0.7)
        rod(cradle, brass, (0, 24, 12 * t), (0, 24, 23 * t), 6)
        rod(cradle, team, (0, 24, 23 * t), (0, 24, 25 * t), 4.5)
        rod(cradle, tan, (0, 24, 25 * t), (0, 24, 26 * t), 2)
    pot = child(cradle, "pot", 0, 24, 0)
    _stack(
        pot,
        0,
        -12,
        0,
        [
            (iron, 2, 9, 12),
            (team, 5, 12, 13),
            (brass, 2, 14, 14),
            (olive, 10, 13, 17),
            (tan, 2, 18, 18),
            (rust, 0.4, 16, 16),
        ],
        16,
    )
    for s in sides:
        x = s * 21
        box(pot, iron, x, 6, 0, 15, 4, 11)
        box(pot, rust, x, 8, 0, 15, 0.5, 7)
        for t in sides:
            box(pot, tan, x, 9, t * 5, 15, 3, 2)
            rod(pot, brass, (s * 10, -5, t * 6), (s * 22, 5, t * 4), 1.5)
    for x, z in ((-4, 8), (-8, -4), (4, 0), (7, -8)):
        oval(pot, cream, x, 10.4, z, 3, 0.65, 1.7)
    return b


def pump():
    """Paired open flywheels and a red left-hand valve on the pressure manifold."""
    b = _court()
    box(b, iron, 0, 15, 0, 26, 18, 54)
    box(b, team, 0, 25, 0, 24, 5, 52, 0.82)
    _stack(
        b,
        0,
        27,
        -8,
        [
            (steel, 6, 10, 10),
            (brass, 2, 12, 12),
            (sand, 9, 9, 8),
            (tan, 2, 10, 9),
            (iron, 3, 7, 6),
        ],
    )
    rod(b, brass, (-32, 26, 0), (32, 26, 0), 3.6)
    for s, name in zip(sides, ("left", "right")):
        x = s * 21
        box(b, olive, s * 30, 14, 0, 7, 18, 24, 0.75)
        rod(b, steel, (s * 27, 26, 0), (s * 34, 26, 0), 5.6)
        rod(b, lamp, (s * 34, 26, 0), (s * 35, 26, 0), 3)
        wheel = child(b, name, x, 26, 0)
        for r, w, d, c in ((18, 5, 7, iron), (18, 3, 7.4, brass), (20, 1.5, 3, tan)):
            wheel.add_ring(
                24,
                r,
                w,
                d,
                uv_outer=uv(c),
                uv_inner=uv(c),
                transform=lambda v: (v[1], v[0], v[2]),
            )
        for i in range(8):
            a = i * pi / 4
            rod(
                wheel,
                team if not i else steel,
                (0, 0, 0),
                (0, 16 * cos(a), 16 * sin(a)),
                2.3,
                0.72,
                4,
            )
        rod(wheel, tan, (-5, 0, 0), (5, 0, 0), 5)
        for t in sides:
            z = 25 * t
            rod(b, steel, (0, 12, z), (30 * s, 12, z), 4)
            rod(b, brass, (30 * s, 12, z), (30 * s, 5, z), 4.2)
            rod(b, tan, (s * 15, 12, z), (s * 18, 12, z), 5)
    rod(b, brass, (0, 19, 24), (0, 19, 34), 5)
    valve = child(b, "valve", 0, 19, 34)
    valve.add_ring(
        16,
        11,
        3,
        3,
        uv_outer=uv(red),
        uv_inner=uv(red),
        transform=lambda v: (v[0], v[2], v[1]),
    )
    for i in range(5):
        a = i * 2 * pi / 5
        rod(valve, red, (0, 0, 0), (11 * sin(a), 11 * cos(a), 0), 1.5, n=5)
    rod(valve, tan, (0, 0, -1), (0, 0, 2.5), 3)
    rod(valve, cream, (0, 11, 0), (0, 11, 4), 1.5)
    rod(b, iron, (0, 36, -5), (0, 36, 3), 6)
    _dial(b, 0, 36, 2, 8)
    rod(b, lamp, (0, 36, 7), (-4, 39, 7), 0.86, 0.23)
    return b
