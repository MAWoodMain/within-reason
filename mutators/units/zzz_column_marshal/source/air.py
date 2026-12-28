"""From the repo root, run python3 -B mutators/units/zzz_column_marshal/source/air.py."""

from column import *


def plane():
    return lib.PieceMesh("base")


def prism(p, c, points, normal):
    """Skin an extruded trapezoid. Used for reinforced fabric wings and vanes."""
    outer = [tuple(x + dx for x, dx in zip(v, normal)) for v in points]
    faces = [points, outer]
    for i, v in enumerate(points):
        faces.append([v, points[i - 1], outer[i - 1], outer[i]])
    p.add_convex_polyhedron([(face, uv(c)) for face in faces])


def wing(p, y, z, span, sweep, root, tip, rise=0, paint=tan, thick=1.15):
    for s in sides:

        def point(t, front, up=0):
            return (
                s * t * span,
                y + t * rise + up,
                z - sweep * t + front * (root + (tip - root) * t) / 2,
            )

        for i, (a, b) in enumerate([(0, 0.54), (0.54, 0.72), (0.72, 0.93), (0.93, 1)]):
            prism(
                p,
                [paint, team, paint, rust][i],
                [point(a, -1), point(a, 1), point(b, 1), point(b, -1)],
                (0, thick, 0),
            )
        for t in (0.25, 0.42, 0.84):
            rod(p, wood, point(t, -0.96, thick), point(t, 0.96, thick), 0.12)
        rod(p, iron, point(0, 1, thick * 0.5), point(0.94, 1, thick * 0.5), 0.32)
        rod(
            p,
            steel,
            point(0.21, -0.95, thick * 0.5),
            point(0.92, -0.95, thick * 0.5),
            0.25,
        )
        oval(p, red if s == -1 else lamp, *point(0.98, 0.55, thick), 0.33, 0.34, 0.41)


def fin(p, x, y, z, width, height):
    prism(
        p,
        team,
        [
            (x, y, z - width * 0.5),
            (x, y, z + width * 0.5),
            (x, y + height, z - width * 0.15),
            (x, y + height, z - width * 0.65),
        ],
        (0.72, 0, 0),
    )
    rod(
        p,
        cream,
        (x + 0.36, y + height, z - width * 0.15),
        (x + 0.36, y + height, z - width * 0.65),
        0.4,
    )


def fuselage(p, y, tail, nose, w, c=sand):
    shell(
        p,
        c,
        [
            (y - 2.55, w * 0.56, tail * 0.68, nose * 0.92),
            (y, w, tail * 0.6, nose),
            (y + 2.2, w * 0.74, tail * 0.51, nose * 0.87),
        ],
    )
    rod(p, c, (0, y + 0.3, tail), (0, y, tail * 0.28), 1.04, w * 0.95)
    rod(p, team, (0, y + 0.24, tail * 0.82), (0, y + 0.22, tail * 0.7), w * 0.53, 1.2)
    for s in sides:
        box(p, team, s * w * 0.95, y, 1, 0.45, 1.25, 7.5)
        for i in range(4):
            box(
                p, iron, s * w * 0.93, y + 0.3, nose * 0.64 - i * 0.91, 0.56, 1.24, 0.46
            )
    rod(p, iron, (0, y + 1.7, tail * 0.37), (0, y + 6, tail * 0.44), 0.21, 0.5)
    rod(p, steel, (0, y + 6, tail * 0.44), (0, y + 2.8, tail), 0.07)


def canopy(p, y, z, w=2.7, d=5):
    shell(
        p,
        glass,
        [
            (y, w, z - d, z + d),
            (y + 2.4, w * 0.71, z - d * 0.62, z + d * 0.36),
            (y + 2.88, w * 0.46, z - d * 0.37, z + d * 0.08),
        ],
    )
    for s in sides:
        rod(p, brass, (s * w, y + 0.12, z - d), (s * w, y + 0.12, z + d), 0.21)
        for k in (-0.46, 0.24):
            rod(
                p,
                cream,
                (s * w, y, z + d * k),
                (s * w * 0.6, y + 2.71, z + d * k),
                0.17,
            )
    for k in (-0.46, 0.24):
        rod(
            p,
            cream,
            (-w * 0.6, y + 2.71, z + d * k),
            (w * 0.6, y + 2.71, z + d * k),
            0.17,
        )


def prop(p, n, x, y, z, r, blades=3, vertical=False):
    a = child(p, ("rotor" if vertical else "prop") + str(n), x, y, z)

    def pt(angle, t):
        u, v = r * t * cos(angle), r * t * sin(angle)
        return (u, 0, v) if vertical else (u, v, 0)

    for i in range(blades):
        angle = (i + 0.19) * pi * 2 / blades
        rod(a, iron, pt(angle, 0.1), pt(angle, 0.89), 0.63, 0.84, 5)
        rod(a, lamp, pt(angle, 0.89), pt(angle, 1), 0.54, 0.79, 5)
    oval(a, rust, 0, 0, 0, 1.25, 1.26, 1.2)


def piston(p, i, x, y, z, r):
    rod(p, olive, (x, y, z - 5), (x, y, z), r, 0.93, 12)
    rod(p, team, (x, y, z - 3), (x, y, z - 1.6), r * 1.04)
    rod(p, black, (x, y, z), (x, y, z + 0.65), r * 0.82, 1, 12)
    for j in range(8):
        t = pi * j / 4
        rod(
            p,
            steel,
            (x, y, z + 0.6),
            (x + r * cos(t) * 0.88, y + r * sin(t) * 0.88, z + 0.6),
            0.4,
        )
    prop(p, i, x, y, z + 1.1, r * 2.18)


def ordnance(p, s, x, y, z, r, length):
    """External stores and their independent hardpoints."""
    box(p, iron, s * x, y + r + 0.4, z, 0.82, 2.5, 3.8)
    m = child(p, "store1" if s < 0 else "store2", s * x, y, z)
    rod(m, cream, (0, 0, -length * 0.5), (0, 0, length * 0.29), r)
    rod(m, rust, (0, 0, length * 0.29), (0, 0, length * 0.50), r, 0.24)
    rod(m, iron, (0, 0, -length * 0.52), (0, 0, -length * 0.34), r * 1.1)
    box(m, olive, 0, 0, -length * 0.37, r * 3, 0.54, 2.1)
    child(p, "port1" if s < 0 else "port2", s * x, y, z + length * 0.5)


def thorn():
    b = plane()
    fuselage(b, 8, -16, 12, 3.2)
    canopy(b, 9.8, 1.4)
    wing(b, 6.8, 4, 21, 5, 10, 4, 1)
    wing(b, 8.35, -13, 8, 1.3, 5.5, 2, 0, olive, 0.72)
    fin(b, -0.36, 8.5, -13.5, 6, 6)
    piston(b, 1, 0, 8, 13, 3.1)
    for s in sides:
        ordnance(b, s, 8, 5, 2, 0.92, 9)
    export("zzz_column_air_thorn", b, 20, 15)


def moth():
    b = plane()
    # Survey glider. A pair of split bamboo spars braces a high fabric wing.
    shell(b, olive, [(3, 1, -4, 5), (5, 2.55, -6, 8), (7, 2, -5, 6)])
    canopy(b, 6.5, 2.6, 1.8, 3.4)
    wing(b, 9.1, 2, 19, 2, 7, 4.5, 1, cream, 0.73)
    for s in sides:
        rod(b, wood, (s * 1.9, 5, 3), (s * 12, 9.7, 2), 0.26)
        rod(b, wood, (s * 1.9, 5, -1), (s * 12, 9.7, -1), 0.26)
        rod(b, iron, (s * 2, 5, -3), (s * 5, 5, -8), 0.38)
        rod(b, wood, (s * 5, 5, -5), (s * 5, 5, -16), 0.4)
        rod(b, iron, (s * 6, 9.3, 2), (s * 5, 5, -11), 0.23)
        fin(b, s * 5 - 0.36, 5, -14, 4, 4)
    box(b, tan, 0, 5, -14, 11, 0.74, 3.24)
    rod(b, iron, (0, 5, -4), (0, 5, -7), 1.48)
    prop(b, 1, 0, 5, -7.65, 3.7)
    oval(b, iron, 0, 3.45, 5, 1.75, 1.6, 1.6)
    rod(b, sky, (0, 3, 5.2), (0, 2, 6.73), 1, 0.7)
    export("zzz_column_air_moth", b, 17, 12)


def kettle():
    b = plane()
    fuselage(b, 8, -18, 13, 3.7, olive)
    canopy(b, 10, -2, 2.86, 5.7)
    wing(b, 6.4, 1, 22, 1.2, 10, 6, 0, sand)
    wing(b, 15.2, 4, 24, 1.2, 10, 7, 0, cream)
    wing(b, 9, -14, 9, 1.75, 5, 2, 0, tan, 0.7)
    fin(b, -0.36, 9, -15, 6, 6)
    for s in sides:
        for x in (6, 17):
            for d in (-3, 3):
                rod(b, wood, (s * x, 6.6, d), (s * (x + 1), 15.3, d + 3), 0.39)
        for a, c in ((6, 18), (17, 7)):
            rod(b, steel, (a * s, 6.9, -2.9), (c * s, 15.45, 0.1), 0.125)
        ordnance(b, s, 4.5, 3.9, 2, 1.39, 7.2)
        box(b, iron, 6 * s, 5.5, -1.1, 2, 1, 5)
    piston(b, 1, 0, 8, 14, 3.4)
    export("zzz_column_air_kettle", b, 23, 16)


def sidewinder():
    b = plane()
    fuselage(b, 8, -15, 17, 2.9, olive)
    rod(b, iron, (0, 8, 13), (0, 8, 23), 2.6, 0.08)
    rod(b, cream, (0, 8, 15), (0, 8, 16), 2.21, 0.87)
    canopy(b, 10, 9, 2.5, 5.45)
    wing(b, 7, -5, 20, -8, 14, 3, -1, camo, 1.42)
    wing(b, 8, 12, 9, 3.9, 4, 1.74, 0, tan, 0.8)
    for s in sides:
        x = s * 4.55
        rod(b, iron, (x, 8, -16), (x, 8, 6.2), 2.5, 0.97)
        rod(b, black, (x, 8, -15), (x, 8, -16.4), 2.1)
        rod(b, lamp, (x, 8, -15), (x, 8, -16.6), 1.4)
        rod(b, team, (x, 8, -13), (x, 8, -10), 2.6)
        rod(b, tan, (x, 8, -6), (x, 8, 4.2), 2.62)
        rod(b, black, (x, 8, 6), (x, 8, 6.4), 2.06)
        for i in range(4):
            box(b, black, x, 10.6, -2 + i * 1.28, 2.8, 0.42, 0.74)
        prism(
            b,
            team,
            [(x, 9, -13), (x, 9, -5), (x + 4 * s, 16, -13), (x + 4 * s, 16, -17)],
            (0.72, 0, 0),
        )
        rod(b, cream, (x + 4 * s + 0.36, 16, -13), (x + 4 * s + 0.36, 16, -17), 0.4)
        ordnance(b, s, 10, 5, -1, 1.03, 10)
    export("zzz_column_air_needle", b, 21, 16, 2)


def gull():
    b = plane()
    fuselage(b, 11, -19, 16, 3.65)
    canopy(b, 13, 6)
    wing(b, 11, -15, 10, 1.5, 5.5, 3, 1, olive, 0.76)
    for s in sides:
        # Bent wings carry a motor on the elbow above each outrigger float.
        prism(
            b,
            cream,
            [(0, 12, -4), (0, 12, 8), (s * 10, 8, 7), (s * 10, 8, -4)],
            (0, 1.6, 0),
        )
        prism(
            b,
            team,
            [(s * 10, 8, -4), (s * 10, 8, 7), (s * 16, 10, 5), (s * 16, 10, -4.6)],
            (0, 1.6, 0),
        )
        prism(
            b,
            sand,
            [(s * 16, 10, -4.6), (s * 16, 10, 5), (s * 27, 14, -1), (s * 27, 14, -5.7)],
            (0, 1.6, 0),
        )
        rod(b, iron, (s * 10, 9, 7), (s * 27, 15, -1), 0.46)
        fin(b, s * 7 - 0.36, 12, -16, 5.9, 5.45)
        piston(b, 1 if s < 0 else 2, s * 10, 9.6, 8, 2.68)
        x = s * 10
        for z in (-3, 3):
            rod(b, steel, (x, 2, z * 1.5), (x, 9, z), 0.43)
            rod(b, iron, (x, 2, z * 1.5), (s * 3, 10, z), 0.27)
        rod(b, olive, (x, 2, -10), (x, 2, 10), 1.61)
        rod(b, rust, (x, 2, 10), (x, 3, 13), 1.61, 0.41)
        rod(b, team, (x, 2, -8), (x, 2, -5), 1.7)
        box(b, iron, s * 3, 8, 2, 1.1, 3.7, 6)
        ordnance(b, s, 3, 4.9, 2, 1.48, 12)
    export("zzz_column_air_gull", b, 26, 18, 2)


def squall():
    b = plane()
    fuselage(b, 8, -22, 21, 5.76, camo)
    wing(b, 9, 2, 34, 5, 16, 7.23, 1, sand, 2.06)
    wing(b, 10, -17, 14, 2, 8, 5, 0, tan)
    canopy(b, 10.1, 10.3, 4, 7.32)
    oval(b, glass, 0, 8, 18, 3.62, 2.93, 4.53, 12)
    box(b, brass, 0, 8, 20, 0.44, 5.2, 5.33)
    for i, s in enumerate(sides):
        for j in range(2):
            x = s * (11 + j * 12)
            z = 9 - j * 3
            rod(b, olive, (x, 9, z), (x, 9, -8), 3.45, 0.28)
            piston(b, 1 + i + 2 * j, x, 9, z, 2.54)
        for z in range(4):
            box(b, black, s * 3.62, 10.4, -z * 1.57, 1.9, 0.74, 0.62)
        fin(b, s * 10 - 0.36, 11, -18, 8, 8)
        ordnance(b, s, 3.8, 3.7, 4, 1.92, 10)
        rod(b, steel, (s * 3, 10, -6), (s * 10, 16, -17), 0.126)
    oval(b, team, 0, 11, -2, 2.51, 2, 2.43)
    for s in sides:
        rod(b, iron, (s * 0.74, 11.6, -3), (s * 0.74, 12.45, -9), 0.25)
    export("zzz_column_air_squall", b, 31, 19, 2)


def skids(b, span):
    for s in sides:
        x = s * span
        rod(b, iron, (x, 1, -9), (x, 1, 9), 0.56)
        rod(b, steel, (x, 1, 9), (x, 2.6, 11), 0.55)
        for z in (-6, 6):
            rod(b, steel, (x, 1, z), (x * 0.51, 6, z * 0.66), 0.49)
            rod(b, rust, (x * 0.51, 6, z * 0.66), (x * 0.81, 3, z * 0.87), 0.67)


def cockpit(b, w, z):
    shell(
        b, glass, [(7, w, 3, z), (10, w - 0.34, 3, z - 0.92), (13, w * 0.71, 3, z - 4)]
    )
    for s in sides:
        rod(b, iron, (s * w, 6.5, 5), (s * w * 0.72, 13, 5), 0.35)
        rod(b, cream, (s * w * 0.72, 13, z - 4), (s * w * 0.93, 7, z - 0.56), 0.28)
    rod(b, sand, (0, 13, z - 4), (0, 7, z), 0.25)
    box(b, team, 0, 13.25, (z - 1) / 2, w * 1.63, 0.62, z - 6)
    box(b, lamp, 0, 6.8, z, 1.76, 0.7, 0.34)


def winch(b):
    # Powered fork extends towards the buildpoint.
    t = child(b, "turret", 0, 4.5, 6.5)
    rod(t, iron, (0, -1, 0), (0, 0.87, 0), 2.06)
    w = child(t, "barrel", 0, -1.15, 0)
    rod(w, rust, (0, 0, -1.9), (0, 0, 3), 1.55)
    ram = child(w, "ram", 0, 0, 2)
    rod(ram, steel, (0, 0, -1.6), (0, 0, 2.89), 0.91)
    for s in sides:
        box(ram, iron, s * 1.12, 0, 3.1, 1, 1.63, 3)
        box(ram, lamp, s * 1.12, 0, 4.17, 0.76, 1.76, 0.75)
    child(ram, "nano", 0, 0, 4.5)


def rigger():
    b = plane()
    skids(b, 5.74)
    box(b, sand, 0, 6, 0.5, 7.15, 2.46, 16.15, 0.87)
    cockpit(b, 3.41, 9.5)
    winch(b)
    for i, s in enumerate(sides):
        x = s * 3
        box(b, rust, x, 8, -3, 2.84, 5, 8, 0.86)
        for j in range(3):
            box(b, black, x + s * 1.3, 9, -4 + j, 0.61, 2, 0.46)
        # Compressed gas bottles and exposed copper feed lines.
        rod(b, team, (s * 5, 5.8, -4), (s * 5, 5.8, 3), 1.31)
        rod(b, brass, (s * 5, 5.8, 3), (s * 5, 5.8, 3.8), 0.61)
        rod(b, brass, (s * 5, 5.8, 3.8), (s * 2, 5.4, 5.7), 0.24)
        rod(b, iron, (x, 8, -6), (0, 15, 0), 0.44)
        rod(b, iron, (x, 6, -4), (x, 7, -16), 0.45)
        fin(b, x - 0.36, 7, -15, 4, 4)
    box(b, sand, 0, 7, -15, 8, 0.67, 3)
    rod(b, iron, (0, 7, -4), (0, 8, -8), 2.04)
    prop(b, 1, 0, 8, -8.9, 4.7)
    rod(b, steel, (0, 7, 0), (0, 16, 0), 0.92)
    prop(b, 1, 0, 16, 0, 16.8, 3, True)
    export("zzz_column_air_rigger", b, 17, 17)


def forge():
    b = plane()
    skids(b, 7.6)
    shell(b, sand, [(5, 4, -13, 12), (8, 5, -14, 14), (11, 4.2, -12, 7)])
    cockpit(b, 4.55, 14.5)
    winch(b)
    for s in sides:
        x = s * 5.21
        for k in (-9, -3, 3):
            box(b, olive, x, 6.7, k, 4.4, 4.86, 5.9, 0.86)
            box(b, wood, x, 6.7, k, 4.62, 5.04, 1.32)
        rod(b, steel, (s * 3, 9, -7), (s * 13, 11, 0), 0.88)
        rod(b, steel, (s * 3, 9, 7), (s * 13, 11, 0), 0.88)
        fin(b, s * 3.36 - 0.36, 9, -11, 5.76, 6)
        x = s * 16.4
        for dz in (-5, 5):
            rod(b, iron, (s * 3, 9, dz), (x, 11, 0), 0.84)
        b.add_ring(18, 8.16, 1.72, 3.8, (x, 11, 0), uv(team), uv(iron), uv(tan))
        rod(b, iron, (x, 7.2, 0), (x, 11, 0), 2.52, 0.64)
        prop(b, 1 if s < 0 else 2, x, 11.4, 0, 6.96, 6, True)
    for z in range(-9, 2, 2):
        box(b, black, 0, 11.4, z, 5, 0.88, 1)
    export("zzz_column_air_forge", b, 24, 16, 2)


def helicopter(heavy):
    b = plane()
    size = 1.24 if heavy else 1
    skids(b, 5.61)
    shell(
        b,
        olive if heavy else tan,
        [(4.5, 2.7, -9, 12), (7.6, 4.3, -10, 13), (11, 4.1, -9, 7), (13, 2.82, -7, 4)],
    )
    cockpit(b, 3.95, 13.44)
    for s in sides:
        x = s * 3.6
        rod(b, camo, (x, 11, 2), (x, 11, -8), 1.87)
        rod(b, team, (x, 11, -3), (x, 11, -5), 1.96)
        rod(b, iron, (x, 11, -8), (x, 11, -10), 1.5)
        rod(b, black, (x, 11, -9.5), (x, 11, -10.17), 1.16)
        box(b, team, x, 8, 0, 1.9, 0.88, 7.85)
    rod(b, sand, (0, 8, -7), (0, 10, -21), 2.5, 0.32)
    rod(b, team, (0, 9, -13), (0, 9.3, -15), 1.72, 0.94)
    wing(b, 9.55, -17, 6, 1.85, 4.35, 2.43, 0, tan, 0.7)
    fin(b, -0.36, 9.76, -19, 5.5, 4.65)
    rod(b, steel, (0, 12, 0), (0, 19 if heavy else 16, 0), 0.81)
    prop(b, 1, 0, 16, 0, 18, 4 if heavy else 3, True)
    if heavy:
        prop(b, 2, 0, 19, 0, 16, 4, True)
        wing(b, 7, -1, 13, 2, 7, 4, 1, olive, 1.52)
        for s in sides:
            x = 9 * s
            rod(b, iron, (x, 6, -7), (x, 6, 3), 2.48)
            rod(b, rust, (x, 6, 3), (x, 6, 3.54), 2.43)
            for i in range(6):
                a = i * pi / 3
                rod(
                    b,
                    black,
                    (x + 1.45 * sin(a), 6 + 1.45 * cos(a), 3.4),
                    (x + 1.45 * sin(a), 6 + 1.45 * cos(a), 3.65),
                    0.57,
                )
            child(b, "port1" if s < 0 else "port2", x, 6, 4)
    else:
        a = child(b, "tailrotor", 1.05, 11.4, -20)
        for j in range(3):
            angle = j * 2 * pi / 3
            rod(a, iron, (0, 0, 0), (0, 3.8 * sin(angle), 3.8 * cos(angle)), 0.34)
        t = child(b, "turret", 0, 4.46, 9)
        rod(t, iron, (0, -1.4, 0), (0, 0.65, 0), 1.9)
        w = child(t, "barrel", 0, -1.32, 0)
        box(w, olive, 0, 0, 0, 2.99, 1.9, 4)
        for s in sides:
            rod(w, iron, (s * 0.61, 0, 1), (s * 0.61, 0, 6.5), 0.46)
            child(w, "port1" if s < 0 else "port2", s * 0.61, 0, 6.5)
    b.scale_uniform(size)
    export(
        "zzz_column_air_hornet" if heavy else "zzz_column_air_shrike",
        b,
        20 * size,
        20 * size if heavy else 17,
        2 if heavy else 1,
    )


def lifter():
    b = plane()
    shell(b, sand, [(7, 4, -16, 15), (11, 5, -17, 18), (13, 4, -16, 13)])
    cockpit(b, 4.71, 18)
    box(b, olive, 0, 10, -15, 9, 8, 6, 0.72)
    for s in sides:
        rod(b, iron, (s * 5, 8, -13), (s * 5, 8, 13), 1.08)
        for z in (-12, 10):
            rod(b, rust, (s * 4, 8, z), (s * 7, 2, z), 0.84)
            rod(b, rub, (s * 6.3, 2, z), (s * 8, 2, z), 1.89)
            rod(b, steel, (s * 7, 2, z), (s * 8.25, 2, z), 0.97)
        for z in range(-9, 10, 4):
            box(b, glass, s * 5, 10.5, z, 0.5, 2.6, 3.15)
            rod(b, team, (s * 5, 8.2, z - 2), (s * 5, 12.45, z + 1), 0.42)
        box(b, rust, s * 4.5, 14, -3, 3.6, 3.62, 10, 0.78)
        rod(b, iron, (s * 4.5, 14, -7), (s * 4.5, 14, -11), 1.22)
    for i, (z, y) in enumerate([(-13, 21), (10, 17)]):
        rod(b, olive, (0, 12, z), (0, y - 2, z), 4.28, 0.42)
        rod(b, steel, (0, y - 3, z), (0, y, z), 0.76)
        prop(b, i + 1, 0, y, z, 14.4, 4, True)
    hook = child(b, "hook", 0, 2, 0)
    box(hook, team, 0, 0.6, 0, 9, 1, 8)
    for s in sides:
        rod(hook, steel, (s * 4, 1, 0), (s * 3, 7, 0), 0.56)
        box(hook, iron, s * 4, 0.7, 0, 1.65, 1.33, 10)
    export("zzz_column_air_lifter", b, 24, 22)


def lantern():
    b = plane()
    # Layered canvas gores around a rigid keel. The gondola carries the radar.
    sections = [
        (-26, 0.15),
        (-23, 5),
        (-19, 7.95),
        (-14, 9.56),
        (-7, 10.4),
        (7, 10.4),
        (14, 9.56),
        (19, 7.95),
        (23, 5),
        (26, 0.15),
    ]
    for i in range(16):
        a, beta = i * pi / 8, (i + 1) * pi / 8
        for (z, r), (zz, rr) in zip(sections, sections[1:]):
            p = (r * cos(a), 19 + r * sin(a), z)
            q = (r * cos(beta), 19 + r * sin(beta), z)
            pp = (rr * cos(a), 19 + rr * sin(a), zz)
            qq = (rr * cos(beta), 19 + rr * sin(beta), zz)
            panel(b, cream if i % 2 else tan, [p, q, qq, pp], (cos(a), sin(a), 0))
            if abs(z) in (14, 7):
                rod(
                    b,
                    team if abs(z) == 7 else wood,
                    p,
                    q,
                    0.96 if abs(z) == 7 else 0.46,
                )
    for s in sides:
        rod(b, rust, (0, 19, 25 * s), (0, 19, 26.6 * s), 2.2, 0.43)
    box(b, team, 0, 5, 1, 7.65, 4, 21, 0.84)
    box(b, rust, 0, 3.14, 1, 7.89, 1.41, 20)
    box(b, glass, 0, 6, 9, 7.94, 1.94, 5.17)
    for s in sides:
        for z in (-8, 0, 8):
            rod(b, wood, (s * 3, 5, z), (s * 8, 14, z * 1.5), 0.37)
        x = s * 9
        rod(b, iron, (s * 3, 5, 0), (x, 6, -1), 0.91)
        piston(b, 1 if s < 0 else 2, x, 6, 1.5, 1.98)
    wing(b, 18, -17, 15, 5, 10, 4, 0, olive)
    fin(b, -0.36, 23, -19, 10, 8)
    rod(b, steel, (0, 27, 0), (0, 32, 0), 0.78)
    d = child(b, "dish", 0, 32, 0)
    rod(d, iron, (0, 0, 0), (0, 0.76, 0), 5.74, 1.12, 12)
    rod(d, team, (0, 0.76, 0), (0, 1.86, 0), 6.46, 0.53, 12)
    box(d, cream, 0, 1.88, 0, 6, 0.4, 1.55)
    export("zzz_column_air_lantern", b, 26, 34, 2)


if __name__ == "__main__":
    rigger()
    moth()
    thorn()
    helicopter(False)
    kettle()
    lifter()
    forge()
    sidewinder()
    helicopter(True)
    gull()
    squall()
    lantern()
    sheet("air")
