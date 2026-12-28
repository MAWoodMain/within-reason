"""Dust Column floating salvage wharf and overhead gantry drydock. +Z is open sea."""

from column import *


def beam(p, c, start, end, width):
    """Square-section structural steel between two pins."""
    a, b = np.array(start), np.array(end)
    axis = b - a
    axis = axis / np.linalg.norm(axis)
    u = np.cross(axis, (1, 0, 0) if abs(axis[1]) > 0.99 else (0, 1, 0))
    u /= np.linalg.norm(u)
    v = np.cross(axis, u)
    transform = lambda q: tuple(a + q[0] * u + q[1] * v + q[2] * axis)
    w = width / 2
    p.add_box(-w, w, -w, w, 0, np.linalg.norm(b - a), uv(c), transform=transform)


def cargo(p, x, z, paint, y=6, across=False):
    # Corrugated freight containers, contrasting drop doors and locking rods.
    def part(c, dx, dy, dz, w, h, d):
        if across:
            dx, dz, w, d = dz, dx, d, w
        box(p, c, x + dx, y + dy, z + dz, w, h, d)

    part(paint, 0, 5, 0, 10, 10, 21)
    for s in sides:
        part(iron, 0, 5, 10.5 * s, 9, 9, 0.5)
        for k in sides:
            part(steel, 2 * k, 5, 10.8 * s, 0.45, 8.5, 0.35)
    for k in range(-9, 10, 3):
        part(paint, 0, 5, k, 10.6, 10.4, 0.7)


def pontoon(p, x, z, w, d):
    box(p, rust, x, -3, z, w - 4, 9, d - 3)
    box(p, iron, x, 1.2, z, w, 6, d)
    box(p, khaki, x, 5, z, w - 0.6, 2, d - 0.5)
    box(p, team, x, 2.5, z, w + 0.4, 1.7, d + 0.3)


def pier(p, s, span, width):
    x = s * (span - width / 2)
    pontoon(p, x, 0, width, 2 * span)
    for step in range(-span + 15, span, 30):
        box(p, steel, x, 6, step, width - 2, 0.25, 1.3)
        for sign in sides:
            xx = x + sign * width / 2
            # Lashed tires on the quay walls at the waterline.
            rod(p, rub, (xx, 2, step), (xx + sign * 1.6, 2, step), 4.3)
            rod(p, black, (xx + sign * 1.6, 2, step), (xx + sign * 1.8, 2, step), 2.35)
            box(p, tan, xx - sign * 1.8, 6.2, step, 2.4, 0.5, 13)
    for sign in sides:
        xx = x + sign * (width / 2 - 3)
        for k in range(4):
            rod(
                p,
                (rust, cream, rust, lamp)[k],
                (xx, 6 + 3 * k, span - 4),
                (xx, 9 + 3 * k, span - 4),
                1.9,
            )
    box(p, team, x, 6.2, span - 4, width - 9, 0.5, 6)


def control(p, x, z, level):
    # Stacked bridge with overhanging glazed wheelhouse and rotating scanner.
    box(p, sand, x, 6 + level / 2, z, 18, level, 23, 0.83)
    for h in range(10, level + 4, 7):
        box(p, glass, x, h, z, 18.1 - (h - 10) * 0.10, 2.5, 23.2 - (h - 10) * 0.12)
    y = level + 6
    box(p, iron, x, y, z, 22, 2.3, 25)
    box(p, team, x, y + 2, z, 21, 3, 24)
    box(p, glass, x, y + 6, z, 20, 6, 22, 1.08)
    for s in sides:
        for i in (-1, 0, 1):
            beam(
                p,
                tan,
                (x + 10 * s, y + 3, z + 7 * i),
                (x + 11 * s, y + 9, z + 8 * i),
                1,
            )
            beam(
                p,
                tan,
                (x + 7 * i, y + 3, z + 11 * s),
                (x + 8 * i, y + 9, z + 12 * s),
                1,
            )
    box(p, cream, x, y + 9, z, 23, 1.7, 26)
    box(p, olive, x, y + 11, z, 19, 3, 21, 0.84)
    rod(p, iron, (x, y + 12, z), (x, y + 21, z), 2, 0.72)
    scanner = child(p, "radar", x, y + 21, z)
    box(scanner, iron, 0, 0, 0, 18, 3, 3)
    box(scanner, team, 0, 0, 1.6, 16, 2, 0.4)
    for s in sides:
        box(scanner, lamp, s * 9, 0, 0, 1, 2, 2)


def hoist(p, x, z, y, drop):
    for s in sides:
        rod(p, black, (x + 2 * s, y, z), (x + 2 * s, y - drop, z), 0.42, n=4)
    block = y - drop
    box(p, iron, x, block, z, 7, 5, 5)
    for k in (-2, 0, 2):
        beam(
            p,
            tan,
            (x + k - 1, block - 2.2, z + 2.5),
            (x + k + 1, block + 2.2, z + 2.5),
            1,
        )
    box(p, lamp, x, block - 2.7, z, 5, 1.2, 3)
    child(p, "nano", x, block - 4, z)


def wharf():
    p = lib.PieceMesh("base")
    child(p, "pad", 0, 0, 0)
    for side in sides:
        pier(p, side, 62, 23)
    pontoon(p, 0, -53, 78, 18)
    cargo(p, -21, -54, team, across=True)
    cargo(p, 5, -54, rust, across=True)
    cargo(p, 30, -54, olive, across=True)
    control(p, -51, -15, 12)
    cargo(p, -51, 17, rust)
    cargo(p, -51, 17, tan, y=16.3)
    cargo(p, -51, 40, olive)
    cargo(p, 51, 32, team)
    cargo(p, 51, -44, rust)
    # Single lattice jib, A-frame stay and concrete counterweight.
    rod(p, iron, (51, 6, -9), (51, 19, -9), 10, 0.78, 10)
    box(p, rust, 51, 19, -9, 18, 8, 24)
    box(p, team, 51, 23, -9, 20, 4, 24)
    box(p, tan, 51, 30, -16, 15, 10, 10)
    box(p, glass, 51, 32, -16, 15.5, 5, 10.5)
    box(p, iron, 51, 36, -16, 16, 2, 12)
    for z in (-11, -3):
        beam(p, rust, (54, 23, z), (53, 53, z), 2.6)
        beam(p, sand, (39, 23, z), (53, 53, z), 2.4)
        beam(p, black, (53, 53, z), (10, 63, z), 0.64)
        beam(p, tan, (45, 23, z), (10, 63, z), 2.4)
        beam(p, tan, (36, 23, z), (6, 60, z), 2.4)
        for i in range(6):
            a, b = i / 6, (i + 1) / 6
            beam(
                p,
                rust,
                (45 - 35 * a, 23 + 40 * a, z),
                (36 - 30 * b, 23 + 37 * b, z),
                1.5,
            )
            beam(
                p,
                rust,
                (36 - 30 * b, 23 + 37 * b, z),
                (45 - 35 * b, 23 + 40 * b, z),
                1.1,
            )
    box(p, iron, 53, 53, -7, 4, 4, 13)
    box(p, team, 8, 61, -7, 8, 5, 13)
    box(p, lamp, 8, 64, -7, 4, 1.5, 4)
    hoist(p, 8, -7, 59, 18)
    return p


def drydock():
    p = lib.PieceMesh("base")
    child(p, "pad", 0, 0, 0)
    for side in sides:
        pier(p, side, 94, 30)
    pontoon(p, 0, -86, 128, 16)
    for i, c in enumerate((olive, rust, tan, iron, team)):
        cargo(p, 25 * i - 50, -86, c, across=True)
    for x, z, c in ((-82, 23, team), (-82, 46, olive), (-82, 69, tan), (79, -68, rust)):
        cargo(p, x, z, c)
        cargo(p, x, z, sand if c == team else team, y=16.3)
    for z in (23, 46, 69):
        cargo(p, -70, z, rust)
    control(p, 79, 38, 22)
    # Twin acetylene tanks and a salvaged deck boiler.
    for side in sides:
        x = side * 6
        rod(p, iron, (x - 79, 6, -69), (x - 79, 26, -69), 5.4)
        oval(p, tan, x - 79, 26, -69, 5.5, 3.6, 5.5)
        rod(p, rust, (x - 79, 12, -69), (x - 79, 20, -69), 5.6)
        rod(p, steel, (79 + x, 12, 56), (79 + x, 12, 78), 5.8)
        for pos in (59, 74):
            rod(p, olive, (79 + x, 12, pos), (79 + x, 12, pos + 2), 6.1)
    # Two reinforced A-frame piers support a high-clearance travelling gantry.
    # Keep the bottom of the block over the 44-elmo capital ship envelope.
    for side in sides:
        x = 79 * side
        for end in sides:
            z = -19 + end * 23
            box(p, iron, x, 9, z, 23, 6, 12)
            box(p, team, x, 14, z, 21, 4, 11)
            for face in sides:
                u, v = x + face * 8, x + face * 5
                beam(p, rust, (u, 16, z), (v, 69, -19 + end * 6), 5)
                for i in range(4):
                    a = (
                        x + face * (8 - i * 0.75),
                        16 + i * 13.25,
                        -19 + end * (23 - 4.25 * i),
                    )
                    b = (
                        x - face * (8 - (i + 1) * 0.75),
                        16 + (i + 1) * 13.25,
                        -19 + end * (23 - 4.25 * (i + 1)),
                    )
                    beam(p, tan, a, b, 1.6)
        box(p, team, x, 39, -19, 19, 6, 36)
        for dz in (-8, 8):
            box(p, iron, x, 68, -19 + dz, 25, 5, 8)
        box(p, team, x, 77, -19, 18, 17, 24)
        box(p, cream, x, 86, -19, 20, 2, 26)
        box(p, lamp, x, 88, -19, 4, 3, 4)
    for z in (-27, -11):
        for y in (70, 83):
            box(p, sand, 0, y, z, 156, 4, 5)
        for i in range(14):
            a, b = 10 * i - 70, 10 * i - 60
            y = 71 + i % 2 * 11
            beam(p, rust, (a, y, z), (b, 153 - y, z), 2.8)
    for i in range(-60, 61, 20):
        box(p, iron, i, 82, -19, 2, 2, 16)
    # Trolley on its rails and suspended welder.
    box(p, iron, -25, 81, -19, 17, 14, 16)
    box(p, team, -25, 87, -19, 21, 5, 25)
    box(p, iron, -25, 70, -19, 14, 10, 12)
    hoist(p, -25, -19, 65, 11)
    # Offset crane cab with a striped sunshade.
    box(p, sand, 59, 71, -3, 17, 10, 10)
    box(p, glass, 59, 73, -3, 17.5, 5, 10.5)
    box(p, cream, 59, 77, -3, 19, 2, 12)
    for i in (52, 59, 66):
        box(p, team, i, 78, -3, 3, 1, 12)
    return p


if __name__ == "__main__":
    export("zzz_column_wharf", wharf(), 76, 65, 1)
    export("zzz_column_drydock", drydock(), 115, 90, 2)
    sheet("shipyards")
