"""Pressure caissons, modular utility cores and open assembly docks, +Z out to sea."""

from pelagic import *


def drum(p, c, x, y, z, r, h, t=1, n=12):
    rod(p, c, (x, y, z), (x, y + h, z), r, t, n)


def ports(p, x, y, z, r):
    cast(p, "lamp", x, y, z + r * 0.5, r * 1.1, r)


def bearings(p, y, r, n, c=tan):
    for i in range(n):
        a = (i + 0.5) * 2 * pi / n
        drum(p, c, r * cos(a), y, r * sin(a), r * 0.067, r * 0.055, n=6)


def caisson(r):
    b = lib.PieceMesh("base")
    for c, y, w, h, t in (
        (olive, -2, 1, 5, 0.92),
        (brass, 3, 0.94, 1, 1),
        (sand, 4, 0.91, 3, 0.9),
        (iron, 7, 0.8, 1, 0.95),
    ):
        drum(b, c, 0, y, 0, w * r, h, t)
    bearings(b, 7, 0.73 * r, 12)
    for s in sides:
        for t in sides:
            x, z = r * 0.68 * s, r * 0.68 * t
            drum(b, iron, x, -1, z, 0.2 * r, 5, n=8)
            drum(b, team, x, 4, z, 0.19 * r, 4, 0.76, 8)
            cast(b, "lamp", x, 9.8, z, 0.14 * r, 2.8, 2)
    return b


def pipe(p, c, points, r):
    for a, b in zip(points, points[1:]):
        rod(p, c, a, b, r, n=6)
    for x, y, z in points[1:-1]:
        oval(p, c, x, y, z, r * 1.06, r * 1.06, r * 1.06, 6)


def extractor(heavy):
    r, h = (29, 35) if heavy else (21, 24)
    b = caisson(r)
    # Stationary return hoses link the auger well with outboard ram cylinders.
    for i in range(6 if heavy else 3):
        a = i * pi / (3 if heavy else 1.5)
        x, z = cos(a) * r * 0.84, sin(a) * r * 0.84
        drum(b, olive, x, 3, z, r * 0.17, h * 0.42)
        drum(b, team, x, h * 0.42, z, r * 0.18, h * 0.18)
        drum(b, brass, x, h * 0.6, z, r * 0.16, 1.5)
        drum(b, steel, x, h * 0.6 + 1, z, r * 0.1, h * 0.21)
        pipe(
            b,
            tan,
            [
                (x, h * 0.7, z),
                (x, h * 0.82, z),
                (0.75 * x, h * 0.82, 0.75 * z),
                (0.43 * x, h * 0.53, 0.43 * z),
            ],
            r * 0.05,
        )
    drum(b, olive, 0, 7, 0, r * 0.54, h * 0.48)
    drum(b, brass, 0, h * 0.57, 0, r * 0.56, 2, 0.9)
    drum(b, lamp, 0, h * 0.65, 0, r * 0.46, 2)
    moving = child(b, "rotor", 0, h * 0.7, 0)
    drum(moving, sand, 0, 0, 0, r * 0.48, h * 0.17, 0.84)
    drum(moving, black, 0, h * 0.17, 0, r * 0.39, 1)
    for i in range(8):
        a = i * pi / 4
        rod(
            moving,
            tan if i % 2 else rust,
            (0.34 * r * cos(a), h * 0.18, 0.34 * r * sin(a)),
            (0.43 * r * cos(a + 0.2), h * 0.26, 0.43 * r * sin(a + 0.2)),
            0.08 * r,
            n=5,
        )
    drum(moving, brass, 0, h * 0.17, 0, r * 0.23, h * 0.13, 0.64)
    drum(moving, lamp, 0, h * 0.3, 0, r * 0.12, 0.4)
    export("zzz_pelagic_" + ("moho" if heavy else "mex"), b, r, h, 1 + heavy)


def blades(p, wind):
    # Individually swept vanes with a reinforced leading edge and a luminous tip.
    for i in range(5):
        a = i * 2 * pi / 5

        def point(u, v, d):
            x = u * cos(a) - v * sin(a)
            y = u * sin(a) + v * cos(a)
            return (x, y, d) if wind else (0.86 * x, d, 0.86 * y)

        normal = (0, 0, 1) if wind else (0, 1, 0)
        for c, start, end, width, tip in (
            (sand, 3, 15, 2, 4),
            (team, 15, 20, 4, 3.4),
            (lamp, 20, 21, 3.4, 3.2),
        ):

            def edge(r, w, s):
                return point(r, r * r * 0.017 + s * w, s * w * 0.44)

            corners = [
                edge(start, width, -1),
                edge(end, tip, -1),
                edge(end, tip, 1),
                edge(start, width, 1),
            ]
            panel(p, c, corners, normal)
            panel(p, c, corners, tuple(-k for k in normal))
            rod(p, tan, corners[0], corners[1], 0.62, n=5)


def windmill():
    b = caisson(20)
    drum(b, sand, 0, 8, 0, 11, 8, 0.75)
    drum(b, team, 0, 16, 0, 8, 6, 0.85)
    drum(b, olive, 0, 22, 0, 6.8, 30, 0.53)
    for y in (23, 26, 42, 45):
        drum(b, brass, 0, y, 0, 7 - (y - 22) * 0.103, 1)
    for s in sides:
        rod(b, tan, (14 * s, 5, 0), (4 * s, 34, 0), 1.6)
    rod(b, sand, (0, 52, -12), (0, 52, 6), 4.5, 1.3, 12)
    rod(b, brass, (0, 52, -12), (0, 52, -16), 4.5, 0.53)
    rotor = child(b, "rotor", 0, 52, 8)
    blades(rotor, True)
    rod(rotor, brass, (0, 0, -3), (0, 0, 4), 5.5, 0.86, 12)
    ports(rotor, 0, 0, 4, 3.5)
    export("zzz_pelagic_wind", b, 29, 74)


def tide():
    b = caisson(22)
    drum(b, brass, 0, 8, 0, 12, 5, 0.63)
    drum(b, olive, 0, 13, 0, 7, 11)
    rotor = child(b, "rotor", 0, 19, 0)
    blades(rotor, False)
    drum(rotor, brass, 0, -4, 0, 8, 8, 0.8)
    oval(rotor, lamp, 0, 4, 0, 5, 4, 5)
    for i in range(8):
        a = i * pi / 4
        x, z = 22 * cos(a), 22 * sin(a)
        rod(
            b, brass, (x, 23, z), (22 * cos(a + pi / 4), 23, 22 * sin(a + pi / 4)), 1.35
        )
        if i % 2 == 0:
            drum(b, sand, x, 1, z, 2.5, 23, 0.7)
            drum(b, team, x, 23, z, 2.1, 4)
            drum(b, hair, x, 27, z, 1, 0.75)
    export("zzz_pelagic_tidal", b, 24, 28)


def solar():
    b = caisson(21)
    drum(b, brass, 0, 7, 0, 11, 8, 0.68)
    rotor = child(b, "rotor", 0, 15, 0)
    for i in range(8):
        a = i * pi / 4

        def cell(r, s):
            return (
                r * (cos(a) - s * sin(a)),
                0.48 * (r - 10),
                r * (sin(a) + s * cos(a)),
            )

        for k in range(3):
            r = 10 + 7 * k
            corners = [
                cell(r, -0.36),
                cell(r + 7, -0.36),
                cell(r + 7, 0.36),
                cell(r, 0.36),
            ]
            panel(rotor, glass, corners, (0, 1, 0))
            panel(rotor, sand, corners, (0, -1, 0))
            rod(rotor, steel, corners[0], corners[3], 0.36, n=4)
            rod(rotor, brass, corners[0], corners[1], 0.8, n=5)
            rod(rotor, brass, corners[2], corners[3], 0.8, n=5)
        rod(rotor, team, corners[1], corners[2], 1.16)
        rod(rotor, lamp, cell(10, 0), cell(31, 0), 0.36, n=4)
    drum(rotor, olive, 0, -1, 0, 11, 5, 0.8)
    drum(rotor, tan, 0, 4, 0, 9, 1.5)
    oval(rotor, lamp, 0, 5, 0, 7, 6, 7, 12)
    export("zzz_pelagic_solar", b, 32, 28)


def pressure_tank(p, x, y, z, r, h, c):
    drum(p, c, x, y, z, r, h)
    oval(p, c, x, y + h, z, r, r * 0.55, r, 12)
    for v in (0.15, 0.82, 1):
        drum(p, brass, x, y + h * v, z, r * 1.04, r * 0.13)
    drum(p, olive, x, y + h + r * 0.47, z, r * 0.46, 1.4)
    drum(p, lamp, x, y + h + r * 0.47 + 1.4, z, r * 0.3, 0.6)
    ports(p, x, y + h * 0.55, z + r, r * 0.29)


def reservoirs():
    b = caisson(29)
    for s in sides:
        for t in sides:
            pressure_tank(b, 12 * s, 7, 12 * t, 11, 18, sand if s == t else team)
        pipe(b, tan, [(12 * s, 22, -4), (12 * s, 29, 0), (0, 29, 0), (0, 20, 4)], 1.5)
    export("zzz_pelagic_storage", b, 31, 32)


def converter():
    b = caisson(22)
    collar = child(b, "collar", 0, 0, 0)
    drum(collar, brass, 0, 7, 0, 12, 3)
    core = child(b, "core", 0, 0, 0)
    pressure_tank(core, 0, 7, 0, 10, 19, glass)
    rotor = child(core, "rotor", 0, 0, 0)
    bearings(rotor, 27, 9, 10, lamp)
    for i in range(3):
        drum(rotor, lamp, 0, 12 + 4 * i, 0, 10.5, 2)
    for s in sides:
        drum(b, sand, s * 16, 6, 0, 6, 15)
        drum(b, team, s * 16, 21, 0, 5.9, 5, 0.8)
        pipe(
            b,
            tan,
            [(16 * s, 26, 0), (16 * s, 32, 0), (11 * s, 32, 0), (7 * s, 26, 0)],
            1.83,
        )
        ports(b, 16 * s, 13, 6, 3)
    export("zzz_pelagic_converter", b, 23, 35)
    for s in sides:
        pressure_tank(b, 0, 6, s * 17, 5, 13, sand)
        for t in sides:
            pipe(
                b,
                brass,
                [(0, 20, s * 17), (13 * t, 20, s * 17), (16 * t, 14, s * 5)],
                1.3,
            )
    b.scale_uniform(1.3)
    export("zzz_pelagic_refinery", b, 30, 45, 2)


def reactor():
    b = caisson(44)
    drum(b, brass, 0, 7, 0, 27, 14, 0.81)
    drum(b, team, 0, 21, 0, 22, 8, 0.78)
    oval(b, glass, 0, 40, 0, 18, 24, 18, 16)
    for y in (33, 40, 47):
        drum(b, lamp, 0, y, 0, 19, 2)
    rotor = child(b, "rotor", 0, 40, 0)
    # Caged spherical reaction chamber, counterweighted by six coolant tanks.
    for i in range(6):
        a = i * pi / 3
        x, z = cos(a), sin(a)
        pressure_tank(b, x * 35, 6, z * 35, 10, 19, sand)
        pipe(
            rotor,
            brass,
            [
                (16 * x, -15, 16 * z),
                (23 * x, -7, 23 * z),
                (23 * x, 10, 23 * z),
                (11 * x, 22, 11 * z),
            ],
            2.3,
        )
        drum(rotor, tan, x * 23, -5, z * 23, 3.1, 10)
    drum(rotor, olive, 0, 20, 0, 15, 5, 0.85)
    drum(rotor, brass, 0, 25, 0, 13, 2)
    drum(rotor, lamp, 0, 27, 0, 8, 2)
    export("zzz_pelagic_fusion", b, 46, 70, 2)


def radar():
    b = caisson(14)
    drum(b, brass, 0, 8, 0, 9, 7, 0.75)
    drum(b, team, 0, 15, 0, 7, 6)
    drum(b, sand, 0, 21, 0, 6, 20, 0.54)
    for s in sides:
        rod(b, steel, (10 * s, 4, 0), (2 * s, 34, 0), 1.3)
    moving = child(b, "rotor", 0, 41, 0)
    drum(moving, lamp, 0, -3, 0, 4, 2)
    drum(moving, brass, 0, -1, 0, 4, 3)

    # Concave, ribbed sonar reflector and receiving horn.
    def arc(x, y):
        return (x, 6 + y, x * x * 0.043 + y * y * 0.066 - 3 - y * 0.36)

    for x in range(-15, 15, 5):
        for y in (-8, -4, 0, 4):
            corners = [arc(x, y), arc(x + 5, y), arc(x + 5, y + 4), arc(x, y + 4)]
            panel(moving, glass, corners, (0, 0.5, 1))
            panel(moving, sand, corners, (0, -0.5, -1))
            rod(moving, tan, corners[0], corners[3], 0.43, n=5)
            rod(moving, team if y == -8 else steel, corners[0], corners[1], 0.6, n=5)
        rod(moving, team, arc(x, 8), arc(x + 5, 8), 0.67, n=5)
    for y in (-8, -4, 0, 4):
        rod(moving, tan, arc(15, y), arc(15, y + 4), 0.43, n=5)
    rod(moving, brass, arc(0, 0), (0, 10, 9), 1.75, 0.52)
    oval(moving, lamp, 0, 10, 9, 2, 2, 2)
    export("zzz_pelagic_radar", b, 24, 56)


def stormbreak():
    """Vertical launch well and independently slewing acquisition array."""
    b = caisson(29)
    drum(b, sand, 0, 7, 0, 21, 12, 0.82)
    drum(b, brass, 0, 19, 0, 18, 2)
    drum(b, team, 0, 21, 0, 16, 5)
    drum(b, black, 0, 26, 0, 14, 1)
    for i in range(4):
        a = i * pi / 2
        x, z = 23 * cos(a), 23 * sin(a)
        cast(b, "tank", x, 13, z, 5, 8, 2)
        pipe(b, brass, [(x, 20, z), (x, 23, z), (0.62 * x, 23, 0.62 * z)], 1.4)
    # BAR's armamd.cob drives the two lid hinges and readiness indicators.
    for i, s in enumerate((1, -1)):
        door = child(b, "door" + str(i + 1), s * 8, 28, 0)
        box(door, iron, -s * 4, 0, 0, 8, 2, 14)
        box(door, team, -s * 4, 1, 0, 7, 1, 12)
        box(door, tan, -s * 7, 2, 0, 1, 1, 13)
        rod(door, brass, (0, 0, -7), (0, 0, 7), 1.25)
    array = child(b, "antenna", 0, 27, 0)
    for i in range(16):
        a = i * pi / 8

        def point(r, y, offset):
            return (r * cos(a + offset), y, r * sin(a + offset))

        for y, c in ((1, brass), (4, lamp), (6, brass)):
            rod(array, c, point(13, y, 0), point(13, y, pi / 8), 1.12)
        if i % 4 == 0:
            rod(array, steel, point(13, 0, 0), point(18, 9, 0), 1.8)
            rod(array, team, point(18, 9, -0.26), point(18, 9, 0.26), 2.3)
            rod(array, hair, point(18, 11, -0.19), point(18, 11, 0.19), 0.7)
    for name, color in (("greenlight", lamp), ("orangelight", rust)):
        lights = child(array, name, 0, 12, 0)
        for s in sides:
            drum(lights, color, 18 * s, 0, 0, 2.3, 3, 0.6)
    child(b, "flare", 0, 42, 0)
    export("zzz_pelagic_stormbreak", b, 31, 42, 2)


def sentry(name, r, h):
    b = caisson(r)
    drum(b, sand, 0, 7, 0, r * 0.7, h - 22, 0.7)
    drum(b, brass, 0, h - 15, 0, r * 0.53, 2)
    drum(b, lamp, 0, h - 13, 0, r * 0.45, 1)
    t = child(b, "turret", 0, h - 8, 0)
    drum(t, olive, 0, -4, 0, r * 0.56, 4, 0.89)
    barrel = child(t, "barrel", 0, 0, 0)
    rod(t, black, (-r * 0.75, 0, 0), (r * 0.75, 0, 0), 3)
    for s in sides:
        x = s * r * 0.65
        box(t, sand, x, 0, 0, 6, 11, 13, 0.76)
        rod(t, brass, (x, 0, 0), (x + 4 * s, 0, 0), 4.5)
        rod(t, team, (x + 4 * s, 0, 0), (x + 5 * s, 0, 0), 3.2)
        ports(t, x, 0, 6, 2.2)
    if name == "nano":
        oval(barrel, team, 0, 0, -1, 9, 7, 9, 12)
        rod(barrel, brass, (0, 0, 4), (0, 0, 9), 7, 0.81)
        ports(barrel, 0, 0, 9, 5)
        for i in range(3):
            a = i * 2 * pi / 3
            x, y = cos(a), sin(a)
            pipe(
                barrel,
                tan,
                [(7 * x, 7 * y, 0), (10 * x, 10 * y, 9), (7 * x, 7 * y, 15)],
                1.7,
            )
            oval(barrel, lamp, 7 * x, 7 * y, 15, 1.5, 1.5, 1.5)
        child(barrel, "flare", 0, 0, 13)
    elif name == "aa":
        for s in sides:
            x = 5.5 * s
            box(barrel, team, x, 0, -2, 10, 14, 16, 0.94)
            box(barrel, brass, x, 0, 6, 10, 14, 2, 0.94)
            for y in (-3, 3):
                rod(barrel, iron, (x, y, -11), (x, y, 10), 3)
                rod(barrel, black, (x, y, 10), (x, y, 10.5), 2.4)
                rod(barrel, cream, (x, y, 10.5), (x, y, 13), 1.88, 0.05)
        child(barrel, "flare", 0, 0, 14)
    else:
        box(barrel, team, 0, 0, -1, 11, 10, 11, 0.83)
        rod(barrel, brass, (0, 0, 4), (0, 0, 10), 4, 0.83)
        rod(barrel, iron, (0, 0, 10), (0, 0, 18), 2.7, 0.8)
        for z in (11, 13, 15):
            rod(barrel, lamp, (0, 0, z), (0, 0, z + 0.74), 2.75)
        rod(barrel, brass, (0, 0, 17), (0, 0, 20), 3.5, 0.86)
        rod(barrel, black, (0, 0, 20), (0, 0, 20.25), 2.2)
        child(barrel, "flare", 0, 0, 21)
    export("zzz_pelagic_" + name, b, r + 3, h)


def flight_deck(b):
    # Landing beacons and segmented, recessed helipad marking.
    for i in range(24):
        a = i * pi / 12
        c = lamp if i % 3 == 0 else steel
        rod(
            b,
            c,
            (27 * cos(a), 1, 27 * sin(a)),
            (27 * cos(a + 0.22), 1, 27 * sin(a + 0.22)),
            1,
            n=4,
        )
    for s in sides:
        box(b, cream, 10 * s, 1.2, 0, 4, 0.4, 30)
    box(b, cream, 0, 1.2, 0, 16, 0.4, 4)


def dock(name, tier, width, height):
    b = lib.PieceMesh("base")
    flight = name.startswith("air")
    giant = name == "gantry"
    shell(b, olive, [(-3, 62, -62, 62), (0, 62, -62, 62), (1, 61, -61, 61)], 0.16)
    box(b, iron, 0, 1, -2, 76, 0.2, 106)
    child(b, "pad", 0, 1, 0)
    if flight:
        flight_deck(b)
    else:
        for j in range(-4, 5):
            box(b, olive, 0, 1.3, 10 * j, 75, 0.48, 2)
            for s in sides:
                rod(
                    b, tan, (27 * s, 1.35, j * 10), (18 * s, 1.35, j * 10 + 3), 0.9, n=4
                )
    # Twin side caissons support telescoping nano manipulators.
    for i, s in enumerate(sides):
        x = s * 53
        box(b, sand, x, 5, 0, 20, 10, 110, 0.93)
        box(b, brass, x, 10, 0, 19, 2, 107)
        box(b, olive, x, 13, 0, 18, 5, 105, 0.82)
        for j in range(-5, 6):
            box(b, steel, s * 40, 1.5, 10 * j, 3, 0.6, 8)
            box(b, lamp, s * 40, 2, 10 * j, 2, 0.4, 5)
        for z in (-53, 53):
            drum(b, iron, x, 0, z, 9, 10)
            drum(b, team, x, 10, z, 9, 7, 0.87)
            drum(b, brass, x, 17, z, 8, 2)
            drum(b, lamp, x, 19, z, 5, 1)
            cast(
                b,
                "lamp",
                x,
                7,
                z + 10 * (1 if z > 0 else -1),
                3.8,
                4,
                1 if z > 0 else -1,
            )
        if flight:
            for z in (13, 34):
                drum(b, brass, x, 15, z, 9, 3)
                drum(b, black, x, 18, z, 8, 1)
                for j in range(6):
                    a = j * pi / 3
                    rod(
                        b,
                        sand,
                        (x, 19, z),
                        (x + 7 * cos(a), 19, z + 7 * sin(a)),
                        1.85,
                        0.51,
                        5,
                    )
                drum(b, lamp, x, 19, z, 2.5, 1)
        else:
            for j in range(tier + 1):
                pressure_tank(
                    b, x, 15, 8 + 14 * j, 6, 7 + 2 * tier, team if j == 0 else sand
                )
        y = height * 128 / width
        box(b, sand, x, (y + 3) / 2, -23, 18, y - 19, 32, 0.79)
        box(b, team, x, y - 8, -23, 16, 8, 27, 0.94)
        box(b, brass, x, y - 3, -23, 17, 2, 27)
        for t in sides:
            drum(b, steel, x + 6 * t, 15, -10, 2, y - 24)
            drum(b, lamp, x + 6 * t, y - 8, -10, 1.8, 7)
        for z in range(-32, -15, 4):
            box(b, black, x, y - 1.6, z, 10, 1.4, 2.35)
        cast(b, "pump", x + 7 * s, (y + 7) * 0.5, -23, 4.5, (y - 21) * 0.48, 2)
        if tier == 2:
            # Elevated aft control bridge and diverging handrails.
            rod(b, brass, (x, y - 18, -30), (0.49 * x, 28, -53), 3)
            rod(b, steel, (x, y - 10, -32), (0.49 * x, 31, -53), 1.5)
            cast(b, "tank", x * 0.62, 24, -53, 5.6, 10, 2)
        if tier > 1:
            pipe(b, tan, [(x, 16, -43), (x, y - 17, -43), (x, y - 17, -36)], 2.3)
            for j in range(tier):
                box(b, lamp, x, y - 17 - j * 4, -9, 7, 2, 3)
        arm = child(b, "crane" + str(i + 1), x, y - 9, -14)
        rod(arm, brass, (0, 0, 0), (-12 * s, 0, 14), 4.6, 0.72)
        rod(arm, steel, (0, -7, 0), (-12 * s, -2, 14), 2)
        oval(arm, sand, -12 * s, 0, 14, 6, 6, 6)
        ports(arm, -12 * s, 0, 19, 4)
        child(arm, "nano" if i == 0 else "nano2", -12 * s, 0, 22)
        if giant:
            rod(b, team, (x, 18, 45), (x, y - 12, -11), 4, 0.68, 6)
            rod(b, brass, (x, 18, 37), (x, y - 20, -11), 1.5)
    if giant:
        for j in range(10):
            x = -50 + j * 10
            rod(b, brass, (x, y - 2, -28), (x + 10, y - 13, -28), 1.7, n=5)
            rod(b, brass, (x, y - 13, -28), (x + 10, y - 2, -28), 1.7, n=5)
        for level in (y - 2, y - 13):
            box(b, sand, 0, level, -28, 96, 3, 8)
            box(b, lamp, 0, level, -24, 66, 1, 0.5)
    else:
        box(b, sand, 0, 7, -53, 90, 12, 17, 0.95)
        box(b, brass, 0, 13, -53, 88, 2, 16)
        box(b, team, 0, 16, -53, 51, 6, 13, 0.85)
        if tier == 2:
            shell(b, olive, [(19, 20, -60, -46), (28, 24, -62, -42)])
            shell(b, glass, [(28, 24, -62, -42), (33, 24, -62, -42)])
            shell(b, brass, [(33, 25, -63, -41), (35, 21, -61, -44)])
            for j in range(-2, 3):
                box(b, lamp, j * 8, 31, -42, 6, 2, 1)
            if flight:
                for s in sides:
                    drum(b, steel, s * 19, 35, -51, 0.9, 8)
                    drum(b, team, s * 19, 41, -51, 1.7, 2)
                    drum(b, hair, s * 19, 43, -51, 1, 1)
        for j in range(-3, 4):
            box(b, lamp, j * 6, 16, -46, 4, 2, 1)
    b.scale_uniform(width / 128)
    export("zzz_pelagic_" + name, b, width * 0.6, height, tier)


if __name__ == "__main__":
    extractor(False)
    extractor(True)
    windmill()
    solar()
    tide()
    reservoirs()
    converter()
    reactor()
    radar()
    sentry("turret", 14, 30)
    sentry("aa", 21, 40)
    sentry("nano", 21, 36)
    dock("yard", 1, 128, 55)
    dock("advanced", 2, 160, 70)
    dock("air", 1, 128, 45)
    dock("air2", 2, 160, 55)
    dock("gantry", 3, 192, 110)
    stormbreak()
    sheet("structures")
