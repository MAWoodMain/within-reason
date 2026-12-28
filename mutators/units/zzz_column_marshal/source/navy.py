"""Dust Column boatyard. Run python3 -B source/navy.py to rebuild all twelve ships."""

from column import (
    black,
    box,
    brass,
    camo,
    child,
    cos,
    cream,
    export,
    glass,
    head,
    iron,
    khaki,
    lamp,
    lib,
    olive,
    oval,
    panel,
    pi,
    red,
    rod,
    rust,
    sand,
    sheet,
    shell,
    sides,
    sin,
    skin,
    steel,
    team,
    tread,
    uv,
    wood,
)


def pennant(p, x, y, z, h):
    rod(p, wood, (x, y, z), (x, y + h, z), 0.42, 0.55)
    for i in range(3):
        a, b = i * 0.21, (i + 1) * 0.21
        pts = [
            (x + sin(t * 10), y + h * (1 - u * (0.3 - 0.4 * t) - 0.1 * t), z - h * t)
            for t, u in [(a, 0), (b, 0), (b, 1), (a, 1)]
        ]
        for s in sides:
            panel(p, team if i < 2 else cream, pts, (s, 0, 0))


def helmsman(b, x, y, z, style):
    p = child(b, "crew" + str(style), x, y, z)
    box(p, olive, 0, 2, 0, 4, 4, 3, 0.9)
    head(p, style)
    for s in sides:
        rod(p, khaki, (2 * s, 3, 0), (2 * s, 1, 1), 0.8)
        rod(p, skin, (2 * s, 1, 1), (1.6 * s, 2, 3), 0.67)
    rod(p, iron, (-2, 2, 3), (2, 2, 3), 0.4)


def keel(b, w, length, h, paint, bow=0.4, x=0):
    # Stations narrow toward the bow; a flared chine rises above the water.
    def station(z, width, rise):
        def point(dx, dy):
            return (x + w * 0.5 * width * dx, h * (dy + rise), z * length * 0.5)

        return [
            point(*pair)
            for pair in (
                (-0.61, -0.72),
                (-1, 0.2),
                (-1, 0.83),
                (-0.89, 1),
                (0.89, 1),
                (1, 0.83),
                (1, 0.2),
                (0.61, -0.72),
            )
        ]

    hull = [
        station(-1, 0.81, 0),
        station(-0.83, 0.96, 0),
        station(0.32, 1, 0),
        station(0.69, 0.74 + 0.19 * bow, 0.07),
        station(1, bow, 0.24),
    ]
    for i, (a, c) in enumerate(zip(hull, hull[1:])):
        for j, col in enumerate((iron, paint, team, sand, team, paint, iron, rust)):
            k = (j + 1) % 8
            panel(b, col, [a[j], c[j], c[k], a[k]], (a[j][1] - a[k][1], a[k][0] - a[j][0], 0))
    for s, r in [(-1, hull[0]), (1, hull[-1])]:
        for j in range(1, 7):
            u, v, U, V = uv(paint)
            b.add_tri(r[0], r[j], r[j + 1], (u, v), (U, v), (U, V), (0, 0, s))
    for s in sides:
        for k in range(4):
            box(
                b,
                [camo, team, khaki, rust][k],
                x + s * w * 0.48,
                h * 0.6,
                length * (0.065 - 0.116 * k),
                w * 0.08,
                h * 0.51,
                length * 0.102,
                0.87,
            )
        rod(b, iron, (x + s * w * 0.33, h, -length * 0.4), (x + s * w * 0.33, h + 3, -length * 0.4), 0.8)
    box(b, team, x, h * 1.12, length * 0.365, w * (bow + 0.32) * 0.64, 0.6, length * 0.065)


def motor(b, x, y, z):
    box(b, iron, x, y + 2, z, 5, 4, 7, 0.85)
    for d in range(-2, 3):
        box(b, steel, x, y + 4, z + d, 3, 0.5, 0.36)
    rod(b, rust, (x, y + 2, z - 1), (x, y + 4, z - 5), 0.97)
    rod(b, black, (x, y + 4, z - 5), (x, y + 4.15, z - 5.3), 0.75)


def turret(b, n, y, z, r, length, tubes=1):
    a = child(b, "ring" + str(n), 0, y, z)
    rod(a, iron, (0, 0, 0), (0, r * 0.36, 0), r, 0.94, 10)
    shell(a, camo, [(r * 0.35, r, -r, r * 0.64), (r * 1.2, r * 0.7, -r * 0.84, r * 0.46)])
    box(a, team, 0, r * 1.2, -0.2 * r, r, 0.42, 0.9 * r)
    for s in sides:
        box(a, sand, s * r * 0.86, 0.74 * r, 0, 0.3 * r, 0.6 * r, 0.94 * r, 0.75)
    p = child(a, "rack" + str(n), 0, r * 0.78, r * 0.46)
    for i in range(tubes):
        x = r * 0.42 * (i - (tubes - 1) * 0.5)
        rod(p, steel, (x, 0, 0), (x, 0, length), 0.17 * r, 0.66)
        rod(p, iron, (x, 0, length * 0.84), (x, 0, length), 0.18 * r)
        rod(p, black, (x, 0, length), (x, 0, length + 0.15), 0.13 * r)
        rod(p, team, (x, 0, length * 0.4), (x, 0, length * 0.47), 0.165 * r)
    child(p, "flare" + str(n), 0, 0, length + 0.2)
    if n == 2:
        # Stern guns stow facing aft. Reverse the local geometry and offsets,
        # preserving the ring position on deck. The script compensates in aim.
        def aft(part):
            part.vertices = [
                (-x, y, -z, -nx, ny, -nz, u, v) for x, y, z, nx, ny, nz, u, v in part.vertices
            ]
            for section in part.children:
                x, y, z = section.offset
                section.offset = (-x, y, -z)
                aft(section)

        aft(a)


def skipjack():
    b = lib.PieceMesh("base")
    keel(b, 18, 42, 4, rust, 0.11)
    turret(b, 1, 4.3, 9, 3.55, 9)
    for s in sides:
        motor(b, s * 3, 4, -15)
        rod(b, tread, (s * 8.7, 4.4, -14), (s * 8.7, 4.4, 5), 1.35)
        for d in (-7, 0):
            rod(b, iron, (s * 6, 4, d), (s * 4, 12, d), 0.41)
    helmsman(b, 0, 4, -4, 1)
    box(b, glass, 0, 6, 1, 10, 3, 0.63)
    box(b, team, 0, 12.5, -3.6, 10, 0.51, 8)
    box(b, cream, 0, 12.8, -3.6, 1.85, 0.4, 8)
    pennant(b, 5, 4, -10, 14)
    return b


def submarine(heavy):
    b = lib.PieceMesh("base")
    oval(b, olive, 0, 0, 0, 8, 7, 26, 12)
    rod(b, iron, (0, 0, -17), (0, 0, 15), 7.1, 1, 12)
    for z in (-14, 12):
        rod(b, team, (0, 0, z - 1), (0, 0, z + 1), 7.34, 1, 12)
    shell(b, camo, [(5, 3, -8, 5), (10, 2.4, -6, 1)])
    rod(b, iron, (0, 9, -3), (0, 14, -3), 0.72)
    rod(b, steel, (0, 14, -3), (0, 14, 0), 0.98)
    box(b, lamp, 0, 14, 0, 1.3, 1.1, 0.45)
    for s in sides:
        rod(b, sand, (7 * s, 0, -14), (7 * s, 0, 13), 2.3)
        oval(b, team, 7 * s, 0, 13, 2.28, 2.28, 3)
        for z in (-8, -5, -2, 1, 4):
            box(b, iron, s * 7, 2.2, z, 2, 0.58, 1.1)
        # Swept hydroplanes
        for z, w in [(-15, 11), (12, 16 if heavy else 11)]:
            pts = [(s * 4, 0, z + 4), (s * w, 0, z - 4), (s * w, 0, z - 8), (s * 4, 0, z - 4)]
            for normal in sides:
                panel(b, team if heavy else rust, pts, (0, normal, 0))
            rod(b, steel, pts[0], pts[1], 0.5)
    for z in (17, 20):
        box(b, glass, 0, 5.3 if z == 17 else 4.5, z, 7, 1, 1.5)
    box(b, team, 0, 5, -19, 1.2, 10, 7, 0.42)
    prop = child(b, "prop", 0, 0, -26)
    rod(prop, steel, (0, 0, -2), (0, 0, 3), 1.4)
    for i in range(3):
        a = i * pi * 2 / 3
        rod(prop, brass, (0, 0, 0), (sin(a) * 5.1, cos(a) * 5.1, -1), 1.2, 0.56)
    a = child(b, "ring1", 0, -3, 18)
    p = child(a, "rack1", 0, 0, 0)
    for s in sides:
        rod(p, iron, (s * 2, 0, 0), (s * 2, 0, 6), 1.6)
    child(p, "flare1", 0, 0, 7)
    if heavy:
        for s in sides:
            rod(b, rust, (s * 9, 0, -16), (s * 9, 0, 19), 2.2, 0.9)
            box(b, team, s * 9, 3, -14, 1, 7, 7, 0.6)
        b.scale_uniform(1.28)
    return b


def bridge(b, y, z, w, paint=sand):
    p = child(b, "house", 0, y, z)
    shell(p, paint, [(0, 7, -7, 7), (5, 6, -6, 6)])
    shell(p, iron, [(5, 6, -6, 6), (9, 7, -7, 7)])
    for s in sides:
        for i in range(-1, 2):
            box(p, glass, i * 3.5, 7, s * 6.88, 3.1, 3, 0.5)
            box(p, glass, s * 6.88, 7, i * 3.5, 0.5, 3, 3.1)
        box(p, team, s * 6.7, 2, 0, 0.67, 2.4, 9)
        rod(p, rust, (s * 5, 3, -7), (s * 5, 11, -8), 1.24)
        rod(p, black, (s * 5, 11, -8), (s * 5, 11.5, -8), 1.1)
        box(p, lamp, s * 6, 10, 7, 1.1, 0.88, 1)
    box(p, team, 0, 9.5, 0, 15, 1, 15)
    box(p, cream, 0, 10.1, 0, 3, 0.44, 15)
    p.scale_uniform(w / 15)
    p.offset = (0, y, z)


def gantry(b, y, z, w, h):
    for s in sides:
        rod(b, steel, (s * w, y, z), (s * w * 0.65, y + h, z), 0.73)
        rod(b, wood, (s * w, y, z - 5), (s * w * 0.65, y + h, z), 0.68)
        rod(b, iron, (s * w, y, z), (s * w * 0.8, y + h * 0.58, z), 0.73)
        box(b, team, s * w * 0.65, y + h, z, 2, 1.7, 2)
    box(b, team, 0, y + h, z, w * 1.81, 0.87, 1.66)
    box(b, lamp, 0, y + h + 1, z, 4, 1, 1.29)


def drums(b, x, y, z, count):
    for i in range(count):
        c = [rust, olive, red, khaki][i % 4]
        v = z + i * 4.5
        rod(b, c, (x, y, v), (x, y + 5.5, v), 2)
        for r in (1, 4):
            rod(b, iron, (x, y + r, v), (x, y + r + 0.5, v), 2.2)


def rockets(b, n, y, z, cols, rows):
    ring = child(b, "ring" + str(n), 0, y, z)
    rod(ring, iron, (0, 0, 0), (0, 2, 0), cols * 2)
    box(ring, team, 0, 4, 0, cols * 3, 5, 7, 0.8)
    rack = child(ring, "rack" + str(n), 0, rows * 2 + 5, 0)
    for c in range(cols):
        x = 4.25 * (c - (cols - 1) * 0.5)
        for r in range(rows):
            h = 4.25 * (r - (rows - 1) * 0.5)
            box(rack, camo if (r + c) % 2 else olive, x, h, 0, 4, 4, 15)
            rod(rack, iron, (x, h, 7), (x, h, 8), 1.94)
            rod(rack, cream, (x, h, 8), (x, h, 9), 1.48)
            rod(rack, red, (x, h, 9), (x, h, 12), 1.49, 0.05)
            box(rack, black, x, h, -7.65, 3, 3, 0.42)
    for s in sides:
        box(rack, team, 0, 0, s * 4, cols * 4.25 + 0.4, rows * 4.25 + 0.4, 1.33)
    child(rack, "flare" + str(n), 0, 0, 12)


def fish(b, n, y, z):
    a = child(b, "ring" + str(n), 0, y, z)
    p = child(a, "rack" + str(n), 0, 0, 0)
    for s in sides:
        rod(p, iron, (s * 2, 0, -5), (s * 2, 0, 7), 1.89)
        rod(p, steel, (s * 2, 0, 7), (s * 2, 0, 8), 1.5)
    child(p, "flare" + str(n), 0, 0, 9)


def crane(b, y, z, heavy):
    a = child(b, "crane", 0, y, z)
    rod(a, iron, (0, 0, 0), (0, 2, 0), 6)
    box(a, sand, 0, 4, 0, 10, 5, 9, 0.88)
    box(a, team, 0, 5, -5, 11, 6, 4)
    box(a, glass, 3, 6, 1, 4, 4, 5)
    p = child(a, "jib", 0, 6, 0)
    for s in sides:
        rod(p, brass, (s * 2, 0, 0), (s * 1, 10, 20), 1.18, 0.64)
        rod(p, steel, (s * 2, 0, -4), (s * 1, 13, 3), 0.72)
        rod(p, iron, (s * 1, 13, 3), (s * 1, 10, 20), 0.28)
        for step in range(4):
            rod(
                p,
                brass,
                (s * 1.8, step * 2.5, step * 5),
                (-s * 1.8, step * 2.5 + 2.5, step * 5 + 5),
                0.39,
            )
    box(p, team, 0, 10, 20, 5, 4, 4)
    rod(p, black, (0, 10, 20), (0, 4, 20), 0.42)
    box(p, iron, 0, 4, 20, 3, 2, 3)
    box(p, lamp, 0, 3, 21, 2.6, 1.4, 2)
    child(p, "nano", 0, 3, 22)
    if heavy:
        for s in sides:
            rod(p, steel, (0, 4, 20), (s * 4, 1, 20), 0.7)
            rod(p, rust, (s * 4, 1, 20), (s * 3, -2, 20), 0.65, 0.5)
        p.scale_uniform(1.33)
        p.offset = (0, 6, 0)


def tug(heavy):
    b = lib.PieceMesh("base")
    if heavy:
        for s in sides:
            keel(b, 13, 74, 6, olive, 0.68, s * 12)
            drums(b, s * 12, 7, -28, 5)
            gantry(b, 7, s * 23, 14, 6)
        box(b, sand, 0, 5.6, 0, 35, 3, 52)
        bridge(b, 7, -12, 16, camo)
        pennant(b, -6, 7, -20, 21)
        crane(b, 7, 7, True)
    else:
        keel(b, 29, 50, 5.4, rust, 0.66)
        bridge(b, 5.4, -8, 13)
        for s in sides:
            drums(b, s * 10, 5.4, -14, 3)
            for i in range(4):
                z = i * 7 - 13
                rod(b, tread, (s * 13, 4, z), (s * 15, 4, z), 2.71)
                rod(b, iron, (s * 15, 4, z), (s * 15.1, 4, z), 1.34)
        pennant(b, -3, 5.4, -18, 17)
        crane(b, 5.4, 6, False)
    return b


def jackal():
    b = lib.PieceMesh("base")
    keel(b, 25, 68, 6, camo, 0.19)
    turret(b, 1, 6, 16, 6.5, 14, 2)
    bridge(b, 6, -4, 15)
    pennant(b, 4, 6, -17, 19)
    for s in sides:
        motor(b, s * 4, 6, -25)
        rod(b, team, (s * 8, 6, -19), (s * 8, 6, -8), 1.7)
        for i in range(5):
            box(b, olive, s * 11, 7, i * 5 - 13, 2, 3, 4, 0.81)
    return b


def kite():
    b = lib.PieceMesh("base")
    for s in sides:
        keel(b, 9, 51, 4, olive, 0.23, s * 9)
        motor(b, s * 9, 4, -17)
    box(b, wood, 0, 4, 0, 25, 1.6, 26)
    helmsman(b, 0, 5, -7, 4)
    gantry(b, 5, -10, 7, 10)
    rockets(b, 1, 5, 7, 2, 1)
    return b


def dredger():
    b = lib.PieceMesh("base")
    keel(b, 35, 79, 7, olive, 0.23)
    bridge(b, 7, -4, 18, khaki)
    turret(b, 1, 7, 19, 7.2, 16)
    fish(b, 2, -3, 29)
    gantry(b, 7, -24, 11, 14)
    pennant(b, 3, 7, -19, 21)
    for s in sides:
        for j in range(3):
            d = 3 + j * 4
            rod(b, rust, (s * d, 7, -26), (s * d, 13, -26), 1.71)
            oval(b, cream, s * d, 13, -26, 1.72, 1.71, 1.72)
        rod(b, iron, (s * 12, 8, -12), (s * 12, 8, 6), 2.54)
        rod(b, team, (s * 12, 8, 5), (s * 12, 8, 7), 2.7)
        oval(b, sand, s * 12, 8, 7, 2.5, 2.5, 2.5)
    return b


def tempest():
    b = lib.PieceMesh("base")
    keel(b, 35, 88, 7, steel, 0.3)
    bridge(b, 7, 0, 17, camo)
    rockets(b, 1, 7, 22, 3, 2)
    turret(b, 2, 7, -26, 6, 12, 2)
    gantry(b, 7, -11, 8, 20)
    radar = child(b, "radar", 0, 28, -11)
    box(radar, team, 0, 4, 0, 22, 6, 2)
    box(radar, iron, 0, 2, 0, 4, 6, 4)
    for x in range(-10, 11, 2):
        box(radar, steel, x, 4, 0, 0.59, 7, 2.6)
    for s in sides:
        drums(b, s * 12, 7, -6, 4)
    return b


def monitor():
    b = lib.PieceMesh("base")
    keel(b, 42, 97, 8, rust, 0.64)
    bridge(b, 8, -19, 22)
    pennant(b, -7, 8, -31, 28)
    turret(b, 1, 8, 15, 14, 28)
    for s in sides:
        for i in range(5):
            box(b, camo, 17 * s, 10, i * 8 - 22, 6, 6, 7, 0.8)
        drums(b, s * 7, 8, -40, 2)
        rod(b, iron, (s * 18, 4, -31), (s * 18, 4, 26), 4)
    return b


def flare():
    b = lib.PieceMesh("base")
    keel(b, 41, 108, 8, camo, 0.29)
    bridge(b, 8, -20, 24)
    pennant(b, -6, 8, -34, 26)
    for s in sides:
        drums(b, s * 14, 8, -36, 6)
        for j in range(4):
            x = s * (j * 4 + 2)
            rod(b, iron, (x, 10, -46), (x, 10, -35), 1.93)
            rod(b, red, (x, 10, -35), (x, 10, -30), 1.85, 0.12)
    box(b, iron, 0, 11, 14, 27, 6, 24, 0.82)
    box(b, team, 0, 14, 14, 22, 1, 18)
    rockets(b, 1, 14, 14, 6, 3)
    return b


def fortress():
    b = lib.PieceMesh("base")
    keel(b, 59, 151, 10, iron, 0.36)
    turret(b, 1, 10, 41, 14, 29, 3)
    turret(b, 2, 10, -48, 14, 29, 3)
    fish(b, 4, -4, 58)
    shell(b, sand, [(10, 21, -31, 23), (20, 18, -27, 20)])
    bridge(b, 20, 6, 24, olive)
    rockets(b, 3, 20, -15, 4, 2)
    gantry(b, 20, -6, 15, 23)
    pennant(b, -9, 20, -3, 30)
    for s in sides:
        for i in range(7):
            box(b, team if i % 3 == 1 else camo, s * 25, 10, i * 12 - 41, 8, 10, 11, 0.75)
        for i in range(3):
            x, z = s * 14, i * 6 - 21
            rod(b, rust, (x, 20, z), (x, 35, z), 2.9, 0.81)
            rod(b, iron, (x, 34, z), (x, 36, z), 2.61)
            rod(b, black, (x, 36, z), (x, 36.2, z), 2)
        drums(b, s * 13, 20, 5, 3)
        for j in range(6):
            box(b, glass, s * 19, 16, j * 7 - 21, 2, 2, 5)
    return b


if __name__ == "__main__":
    for name, model, radius, height, tier in [
        ("welder", tug(False), 30, 26, 1),
        ("skipjack", skipjack(), 24, 17, 1),
        ("jackal", jackal(), 36, 24, 1),
        ("needle", submarine(False), 27, 21, 1),
        ("kite", kite(), 29, 17, 1),
        ("dredger", dredger(), 44, 28, 1),
        ("salvager", tug(True), 45, 32, 2),
        ("stingray", submarine(True), 37, 26, 2),
        ("tempest", tempest(), 48, 36, 2),
        ("monitor", monitor(), 53, 36, 2),
        ("flare", flare(), 59, 35, 2),
        ("fortress", fortress(), 85, 49, 2),
    ]:
        mid = (0, 1, 0) if name in ("needle", "stingray") else (0, height * 0.34, 0)
        export("zzz_column_sea_" + name, model, radius, height, tier, mid)
    sheet("navy")
