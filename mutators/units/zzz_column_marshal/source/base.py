"""Dust Column infrastructure models. Run from this directory with python3 -B base.py."""

from column import *
from sites import hut


def tube(p, c, x, z, y0, y1, r, t=1, n=10):
    rod(p, c, (x, y0, z), (x, y1, z), r, t, n)


def plinth(p, r):
    shell(p, iron, [(-2, r, -r, r), (2, r, -r, r), (3, r - 1, 1 - r, r - 1)])
    shell(p, sand, [(3, r - 1, 1 - r, r - 1), (4, r - 2, 2 - r, r - 2)])
    for s in sides:
        box(p, team, 0, 1.9, s * (r - 0.2), r * 0.9, 1.6, 1)
        for j in sides:
            box(p, steel, j * r * 0.63, 2, s * (r - 0.7), 2, 3, 2)


def tank(p, x, z, y, h, r, color):
    tube(p, iron, x, z, y, y + h, r)
    tube(p, color, x, z, y + 1, y + h - 1, r * 1.025)
    tube(p, team, x, z, y + h * 0.56, y + h * 0.73, r * 1.06)
    tube(p, steel, x, z, y + h, y + h + r * 0.42, r, 0.72)
    tube(p, iron, x, z, y + h + r * 0.42, y + h + r * 0.42 + 1, r * 0.38)
    for j in (-1, 1):
        tube(p, wood, x + j * r * 0.89, z, y, y + h, r * 0.2)


def tower(p, y, h, r, w):
    for s in sides:
        for j in sides:
            rod(p, sand, (s * r, y, j * r), (s * w, y + h, j * w), 1.55, 0.79)
            for i in range(4):
                a = r + (w - r) * i / 4
                b = r + (w - r) * (i + 1) / 4
                rod(
                    p,
                    iron,
                    (s * a, y + h * i / 4, j * a),
                    (-s * b, y + h * (i + 1) / 4, j * b),
                    0.66,
                )
                rod(
                    p,
                    rust,
                    (s * a, y + h * i / 4, j * a),
                    (s * b, y + h * (i + 1) / 4, -j * b),
                    0.66,
                )
            box(p, team, s * r, y + 1.3, j * r, 4.5, 3, 4.5, 0.85)
    box(p, wood, 0, y + h, 0, 2 * w + 4, 1.5, 2 * w + 4)


def drill(p, advanced):
    r, h = (28, 48) if advanced else (21, 31)
    plinth(p, r)
    tower(p, 4, h, 11, 4)
    tube(p, iron, 0, 0, 3, 8, 9)
    tube(p, team, 0, 0, 7, 9, 8.5)
    rotor = child(p, "rotor", 0, 4, 0)
    tube(rotor, steel, 0, 0, 0, h, 3)
    for i in range(int(h // 4) - 1):
        a = i * pi * 0.6
        rod(
            rotor,
            brass,
            (4 * sin(a), 3 + i * 4, 4 * cos(a)),
            (4 * sin(a + pi * 0.6), 7 + i * 4, 4 * cos(a + pi * 0.6)),
            1.35,
        )
    box(p, team, 0, h + 6, 0, 11, 3, 10)
    box(p, tan, 0, h + 8, 0, 11, 2, 10, 0.7)
    tube(p, lamp, 0, 0, h + 9, h + 11, 1.55, 0.78)
    for s in sides:
        x = s * (r - 6)
        tank(p, x, 6, 4, 18 if advanced else 12, 4.4, rust)
        rod(p, steel, (x, 4, 8), (x, 10, -7), 1)
        if advanced:
            tank(p, x, -7, 4, 24, 5, olive)
            rod(p, brass, (x, 25, -7), (s * 5, 37, 0), 1.25)
        else:
            box(p, olive, x, 7, -7, 7, 6, 8, 0.92)
    hut(p, 0, 4, r - 6, 18, 10, 9)
    antenna(p, 4, h + 6, -3)
    if advanced:
        for x in [-17, 17]:
            rod(p, iron, (x, 4, -18), (x, 41, -18), 3, 0.74)
            for y in [10, 20, 30, 40]:
                tube(p, team, x, -18, y, y + 2, 3.06 - (y - 10) * 0.025)
            rod(p, steel, (x, 39, -18), (x, 20, -8), 0.94)
        hut(p, 0, 4, -19, 20, 16, 12)


def windmill(p):
    plinth(p, 15)
    tower(p, 4, 37, 8, 3)
    box(p, olive, 0, 45, 0, 8, 7, 13, 0.86)
    rod(p, iron, (0, 45, -4), (0, 45, -21), 1)
    box(p, team, 0, 45, -18, 1, 9, 8, 0.8)
    box(p, tan, 0, 45, -21, 1.2, 8, 1)
    rotor = child(p, "rotor", 0, 45, 9)
    for i in range(8):

        def pos(r, a, depth=0):
            angle = (i + a) * pi / 4
            return (sin(angle) * r, cos(angle) * r, depth)

        rod(rotor, steel, (0, 0, 0), pos(23, 0.1), 0.69)
        for lo, hi, c in [(7, 18, cream), (18, 21, team), (21, 23, rust)]:
            pts = [
                pos(lo, 0.1, 0),
                pos(lo, 0.78, -2),
                pos(hi, 0.78, -2),
                pos(hi, 0.1, 0),
            ]
            for s in sides:
                panel(rotor, c, pts, (0, 0, s))
    rod(rotor, steel, (0, 0, -4), (0, 0, 1), 4)
    rod(rotor, team, (0, 0, 1), (0, 0, 5), 3, 0.42)
    for s in sides:
        tank(p, 0, s * 10, 4, 8, 3.5, brass)


def depot(p):
    plinth(p, 29)
    for x in [-18, 0, 18]:
        tank(p, x, -13, 4, 24, 8, olive if x else rust)
        for z in [6, 18]:
            box(p, wood, x, 10, z, 15, 12, 11)
            for i in [-5, 5]:
                box(p, steel, x + i, 10, z, 1.3, 12.4, 11.4)
            box(p, team, x, 11, z + 5.64, 8, 2, 0.3)
    box(p, iron, 0, 26, -13, 40, 3, 3)
    tank(p, -8, 10, 16, 8, 3.8, brass)
    hut(p, 9, 16, 13, 19, 9, 14)
    antenna(p, 15, 25, 8)


def wall(p):
    box(p, iron, 0, 1, 0, 30, 6, 30, 0.85)
    for s in sides:
        box(p, sand, 7 * s, 8, 0, 13, 12, 24, 0.78)
        box(p, team, 7 * s, 10, 0, 12, 2, 22, 0.95)
        for j in sides:
            rod(p, rust, (s * 12, 3, j * 11), (s * 2, 17, -j * 3), 1.4, 1, 5)
            box(p, khaki, s * 8, 4, j * 13, 10, 5, 4, 0.6)
    box(p, iron, 0, 15, 0, 19, 1, 3)


def solar(p):
    plinth(p, 25)
    tank(p, 0, 0, 4, 15, 6, rust)
    for i in range(4):
        a = pi * i / 2

        def at(x, z):
            return (
                x * cos(a) + z * sin(a),
                6 + (z - 9) * 0.56,
                z * cos(a) - x * sin(a),
            )

        for u in range(4):
            for v in range(4):
                lo = 8 + v * 6
                hi = lo + 5.6
                x1, x2 = (u - 2) * 0.46, (u - 1) * 0.46 - 0.022
                pts = [
                    at(x1 * lo, lo),
                    at(x2 * lo, lo),
                    at(x2 * hi, hi),
                    at(x1 * hi, hi),
                ]
                for s in sides:
                    panel(p, glass if v < 3 else team, pts, (0, s, 0))
        for w in [-0.93, 0, 0.93]:
            rod(p, tan, at(w * 8, 8), at(w * 32, 32), 0.65)
        for d in [8, 32]:
            rod(p, steel, at(-0.93 * d, d), at(0.93 * d, d), 0.73)
        for x in [-14, 14]:
            xx, y, zz = at(x, 29)
            rod(p, iron, (xx * 0.72, 3, zz * 0.72), (xx, y, zz), 1.25)
    tube(p, lamp, 0, 0, 20, 28, 2.7)
    tube(p, team, 0, 0, 27, 29, 3.5, 0.75)


def pontoon(p, r):
    y = 3
    shell(p, iron, [(-3, r - 4, -r + 3, r - 3), (y, r, -r, r)])
    box(p, wood, 0, y + 0.4, 0, 1.8 * r, 1.3, 1.8 * r)
    for s in sides:
        x = s * (r - 2)
        rod(p, rust, (x, 0, -r), (x, 0, r), 3.6)
        for j in [-0.8, -0.3, 0.3, 0.8]:
            rod(
                p,
                team if abs(j) > 0.5 else steel,
                (x, 0, r * j - 1.35),
                (x, 0, r * j + 1.35),
                3.85,
            )
        for t in sides:
            tube(p, iron, x, t * (r - 3), 2, 6, 1.3)
            tube(p, lamp, x, t * (r - 3), 6, 7, 1)
    for i in range(-2, 3):
        box(p, leather, 0, 4, i * r * 0.34, 1.9 * r, 0.3, 0.39)


def power(p, sea):
    if sea:
        pontoon(p, 37)
    else:
        plinth(p, 40)
    for s in sides:
        x = s * 21
        tube(p, iron, x, -12, 4, 10, 14)
        tube(p, team, x, -12, 10, 13, 13)
        tube(p, sand, x, -12, 13, 39, 13, 0.58, 14)
        tube(p, cream, x, -12, 39, 50, 7.6, 1.32, 14)
        tube(p, team, x, -12, 50, 53, 10.3)
        tube(p, black, x, -12, 53, 53.4, 8.5)
        tube(p, lamp, x, -12, 53.4, 54, 7.5)
        for dx in sides:
            rod(p, brass, (x + dx * 6, 24, -6), (x + dx * 6, 24, 10), 1.6)
            rod(p, brass, (x + dx * 6, 24, 10), (x + dx * 6, 6, 10), 1.6)
        tank(p, x, 18, 4, 18, 8, olive)
        for dx in [-3, 2]:
            tube(p, rust, x + dx, 18, 22, 32, 1.2)
    hut(p, 0, 4, 19, 22, 14, 23)
    antenna(p, 9, 18, 12)
    rotor = child(p, "rotor", 0, 30, -12)
    tube(p, iron, 0, -12, 4, 30, 7)
    for s in sides:
        box(rotor, steel, 0, 0, 0, 15, 2, 2)
        box(rotor, team, 0, 0, 0, 2, 2, 15)
        box(rotor, cream, s * 6, 0, 0, 3, 2.1, 5)
    if sea:
        for s in sides:
            rod(p, olive, (s * 31, 3, -27), (s * 31, 3, 27), 5)
            rod(p, cream, (s * 31, 3, -10), (s * 31, 3, 10), 5.2)
    else:
        for s in sides:
            for dz in (-23, -5, 13):
                tube(p, steel, s * 35, dz, 3, 20, 2)
                tube(p, red, s * 35, dz, 16, 19, 2.2)


def waterwheel(p):
    pontoon(p, 20)
    for s in sides:
        box(p, sand, s * 12, 8, 0, 6, 10, 14, 0.67)
        box(p, team, s * 12, 11, 0, 5, 1.5, 12)
    rotor = child(p, "rotor", 0, 11, 0)
    rod(rotor, steel, (-17, 0, 0), (17, 0, 0), 1.7)
    for i in range(10):
        a = pi * i / 5
        for s in sides:
            rod(rotor, iron, (s * 7, 0, 0), (s * 7, 11 * cos(a), 11 * sin(a)), 0.85)
        rod(
            rotor,
            team if i % 2 else brass,
            (-8, 11 * cos(a), 11 * sin(a)),
            (8, 11 * cos(a), 11 * sin(a)),
            2,
            1,
            5,
        )


def signals(p, slug):
    buoy = slug == "buoy"
    jam = slug == "jammer"
    advanced = slug == "longwave"
    h = 50 if advanced else 22 if (buoy or jam) else 32
    if buoy:
        pontoon(p, 20)
    else:
        plinth(p, 20 if advanced else 14)
    tower(p, 4, h, 9 if advanced else 6, 4)
    for s in sides:
        tank(p, s * (13 if advanced else 9), 0, 4, 10, 3.5, olive)
    if buoy:
        box(p, cream, 0, 11, -10, 16, 12, 6)
        box(p, red, 0, 12, -10, 16.5, 3, 6.5)
        tube(p, black, 0, 0, -11, -2, 6, 0.8)
    q = child(p, "rotor", 0, h + 5, 0)
    tube(q, steel, 0, 0, 0, 9, 2)
    if jam or buoy:
        for i in range(3):
            tube(q, team if i == 1 else tan, 0, 0, 2 + i * 4, 5 + i * 4, 10 - i, 0.75)
        tube(q, iron, 0, 0, 12, 23, 0.98, 0.63)
        tube(q, lamp, 0, 0, 22, 24, 1.3)
        for s in sides:
            rod(q, steel, (3 * s, 2, 0), (12 * s, 18, 0), 0.68)
            oval(q, team, 12 * s, 18, 0, 2, 2, 2)
        return
    w = 20 if advanced else 14
    for y in [5, 14] if advanced else [7]:
        for i in range(-3, 4):
            z = i * i * 0.46
            x = i * w / 4
            box(q, olive if i % 2 else tan, x, y, z, w * 0.25, 8, 2)
            box(q, team, x, y, z + 1.1, w * 0.25, 2, 0.6)
            rod(q, steel, (x, y, z - 1), (0, y, -5), 0.45)
    rod(q, brass, (0, 7, 0), (0, 7, 14), 0.7)
    oval(q, iron, 0, 7, 14, 1.5, 1.5, 2)
    tube(q, lamp, 0, 0, 17 if advanced else 11, 20 if advanced else 14, 1.3)


def economy():
    models = [
        ("mex", 24, 48, 1, drill, False),
        ("wind", 28, 68, 1, windmill),
        ("solar", 32, 30, 1, solar),
        ("depot", 34, 36, 1, depot),
        ("tide", 24, 24, 1, waterwheel),
        ("wall", 17, 17, 1, wall),
        ("radar", 21, 51, 1, signals, "radar"),
        ("buoy", 24, 51, 1, signals, "buoy"),
        ("jammer", 22, 51, 1, signals, "jammer"),
        ("longwave", 30, 75, 2, signals, "longwave"),
        ("moho", 34, 65, 2, drill, True),
        ("reactor", 49, 54, 2, power, False),
        ("turbine", 47, 54, 2, power, True),
    ]
    for name, r, h, t, f, *args in models:
        p = lib.PieceMesh("base")
        f(p, *args)
        export("zzz_column_base_" + name, p, r, h, t)


def crane(p):
    plinth(p, 20)
    tube(p, olive, 0, 0, 4, 15, 12, 0.65)
    tube(p, team, 0, 0, 12, 14, 9)
    t = child(p, "turret", 0, 15, 0)
    box(t, iron, 0, 0, 0, 16, 4, 14)
    box(t, sand, 0, 8, -3, 9, 13, 9, 0.9)
    box(t, glass, 0, 11, -3, 9.5, 4, 9.5)
    box(t, team, 0, 14, -3, 10, 2, 10)
    antenna(t, -3, 14, -4)
    g = child(t, "barrel", 0, 8, 3)
    for s in sides:
        rod(t, brass, (s * 5, 1, -6), (s * 6, 8, 3), 1.5)
        rod(g, sand, (s * 5, 0, 0), (s * 2, 4, 18), 1.4)
        rod(g, steel, (s * 5, 0, 0), (s * 2, -1, 18), 1.2)
        box(g, olive, s * 5, 0, -2, 4, 5, 8)
    rod(g, team, (0, 1.7, 14), (0, 1.7, 21), 3)
    rod(g, steel, (0, 1.7, 21), (0, 1.7, 24), 3.2, 0.72)
    rod(g, lamp, (0, 1.7, 24), (0, 1.7, 25), 1.6, 0.65)
    child(g, "flare", 0, 1.7, 25)


def sub_launcher(p, heavy):
    r = 29 if heavy else 21
    pontoon(p, r)
    hut(p, 0, 4, -3, 22, 14, 18)
    antenna(p, 8, 18, -8)
    for s in sides:
        tank(p, s * (r - 7), 0, 4, 13, 4, olive)
        for i in (-1, 1):
            box(p, iron, s * (r - 6), -3, i * 13, 4, 8, 6)
    count = 4 if heavy else 2
    if heavy:
        for s in sides:
            box(p, iron, s * 12, 7, 15, 14, 6, 8)
            tube(p, tan, s * 12, 15, 10, 17, 5, 0.61)
            tube(p, team, s * 12, 15, 17, 19, 3.5)
        tube(p, iron, 0, 0, 17, 26, 2)
        box(p, cream, 0, 26, 0, 22, 3, 3)
    tube(p, iron, 0, 0, -9, 2, 8)
    t = child(p, "turret", 0, -9, 0)
    g = child(t, "barrel", 0, 0, 0)
    box(t, iron, 0, 0, 0, count * 7, 2, 10)
    for i in range(count):
        x = (i - (count - 1) / 2) * 6.6
        rod(g, olive, (x, 0, -11), (x, 0, 15), 3)
        rod(g, team, (x, 0, 9), (x, 0, 11), 3.2)
        rod(g, black, (x, 0, 15), (x, 0, 15.3), 2.4)
        child(g, "flare" + str(i + 1), x, 0, 16)


def pillbox(p, name, r, h, count, l, bore):
    sea = name == "fort"
    aa = name in ("flak", "battery")
    heavy = name in ("battery", "bastion", "howitzer")
    if sea:
        pontoon(p, r)
    else:
        plinth(p, r)
    if name in ("nest", "flak"):
        tower(p, 4, h - 11, 8, 5)
        box(p, olive, 0, h - 7, 0, 17, 2, 17)
    else:
        tube(p, wood, 0, 0, 4, h - 8, r * 0.78, 0.74)
        tube(p, sand, 0, 0, 6, h - 9, r * 0.79, 0.72)
        for i in range(10):
            a = i * pi / 5
            x, z = r * 0.69 * cos(a), r * 0.69 * sin(a)
            rod(
                p,
                khaki if i % 3 else tan,
                (x, 4, z),
                (x * 0.79, h - 8, z * 0.79),
                r * 0.18,
                0.8,
            )
        tube(p, team, 0, 0, h - 10, h - 8, r * 0.6)
        for s in sides:
            tank(p, s * (r - 7), r * 0.45, 4, 7 if not heavy else 13, r * 0.14, olive)
            box(p, wood, s * (r - 9), 7, -r * 0.56, r * 0.4, 6, r * 0.36)
    tube(p, steel, 0, 0, h - 8, h - 5, r * 0.55)
    t = child(p, "turret", 0, h - 5, 0)
    tube(t, olive, 0, 0, 0, 3, r * 0.48)
    if name in ("nest", "flak", "mortar"):
        gunner = child(t, "crew", -4, 2, -4)
        box(gunner, khaki, 0, 1, 0, 4, 5, 3)
        head(gunner, 2)
        for s in sides:
            rod(gunner, olive, (s * 2, 3, 0), (s * 2 + 2, 1, 4), 0.9)
        box(t, team, 0, 5, 4, 13, 5, 1, 0.88)
        for s in sides:
            box(t, olive, s * 5, 5, 1, 3, 7, 7)
    else:
        shell(
            t,
            camo,
            [
                (1, r * 0.46, -r * 0.39, 7),
                (9, r * 0.41, -r * 0.42, 6),
                (11, r * 0.33, -r * 0.36, 4),
            ],
        )
        box(t, team, 0, 6, -r * 0.41, r * 0.61, 3, 2)
        tube(t, iron, -5, -3, 11, 13, 4)
        tube(t, tan, -5, -3, 13, 14, 3.8)
        box(t, glass, 5, 11, -3, 6, 3, 6)
        box(t, team, 5, 13, -3, 6, 1, 6)
        antenna(t, 6, 10, -7)
        if heavy:
            for s in sides:
                box(t, iron, s * r * 0.47, 6, -4, 5, 10, 15)
                for z in range(-9, 3, 3):
                    rod(t, brass, (s * r * 0.47, 11, z), (s * r * 0.47, 13, z), 1.1)
        if name == "battery":
            box(t, steel, 0, 14, -9, 16, 4, 2)
            box(t, team, 0, 14, -7, 14, 3, 1)
    g = child(t, "barrel", 0, 5, 2)
    for i in range(count):
        x = (i - (count - 1) / 2) * (2 * bore + 1.5)
        rod(g, iron, (x, 0, 0), (x, 0, l), bore, 0.8)
        rod(
            g,
            rust if name == "mortar" else olive,
            (x, 0, 0),
            (x, 0, l * 0.46),
            bore * 1.17,
        )
        rod(g, team, (x, 0, l * 0.38), (x, 0, l * 0.48), bore * 1.23)
        rod(g, steel, (x, 0, l * 0.81), (x, 0, l), bore * 1.09)
        rod(g, black, (x, 0, l), (x, 0, l + 0.19), bore * 0.76)
        if name in ("bastion", "howitzer"):
            for s in sides:
                box(g, iron, x + s * bore, 0, l * 0.92, bore, bore * 1.88, bore * 2.95)
                rod(
                    g,
                    steel,
                    (x + s * bore, 0, 1),
                    (x + s * bore, -bore * 0.88, l * 0.58),
                    0.84,
                )
        child(g, "flare" + str(i + 1), x, 0, l + 0.8)


def defenses():
    p = lib.PieceMesh("base")
    crane(p)
    export("zzz_column_base_nano", p, 24, 40)
    for slug, heavy in [("torpedo", False), ("reef", True)]:
        p = lib.PieceMesh("base")
        sub_launcher(p, heavy)
        export("zzz_column_base_" + slug, p, 35 if heavy else 26, 30, 1 + heavy)
    for name, sz, h, n, length, bore, tier in [
        ("nest", 14, 28, 1, 16, 1, 1),
        ("gun", 21, 24, 1, 24, 2.5, 1),
        ("mortar", 21, 17, 1, 14, 3, 1),
        ("flak", 15, 26, 2, 18, 1.3, 1),
        ("fort", 28, 22, 2, 24, 2.3, 1),
        ("bastion", 35, 34, 2, 44, 4.2, 2),
        ("battery", 26, 29, 4, 24, 1.8, 2),
        ("howitzer", 36, 28, 1, 65, 5, 2),
    ]:
        p = lib.PieceMesh("base")
        pillbox(p, name, sz, h, n, length, bore)
        export("zzz_column_base_" + name, p, sz + 7, h + 9, tier)


if __name__ == "__main__":
    economy()
    defenses()
    sheet("base")
