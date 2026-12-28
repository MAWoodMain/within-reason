"""Dust Column flight line. +Z is the runway heading; the center is kept open."""

from column import (
    black,
    box,
    child,
    cos,
    cream,
    export,
    glass,
    iron,
    khaki,
    lamp,
    lib,
    olive,
    panel,
    pi,
    red,
    rod,
    rub,
    rust,
    sand,
    sheet,
    shell,
    sides,
    sin,
    steel,
    tan,
    team,
    uv,
    wood,
)


def runway(b, r, width):
    child(b, "pad", 0, 2, 0)
    shell(b, khaki, [(-3, r, -r, r), (0.7, r, -r, r), (1.5, r - 2, 2 - r, r - 2)], 0.1)
    for x in range(-2, 2):
        for z in range(-3, 5):
            box(
                b,
                iron,
                (x + 0.5) * width / 2,
                1.5,
                (z + 0.5) * (r - 1) / 5,
                width / 2 - 0.2,
                0.9,
                (r - 1) / 5 - 0.25,
            )
    # Chevron and staggered runway thresholds
    for s in sides:
        for j in range(2):
            z = 19 - j * 10
            panel(
                b,
                team if j == 0 else cream,
                [(0, 2, z), (s * 19, 2, z - 19), (s * 19, 2, z - 25), (0, 2, z - 6)],
                (0, 1, 0),
            )
        box(b, cream, s * (width - 2.5), 1.95, r * 0.26, 1.5, 0.1, r * 1.38)
        for j in range(4):
            box(b, cream, s * (9 + j * 5), 1.95, r - 10, 2.7, 0.1, 11)
        for i in range(6):
            x, z = s * (width + 2), r - 6 - i * 16
            box(b, rub, x, 2.7, z, 3.4, 2.4, 5)
            box(b, lamp, x, 4.4, z, 2.8, 1.5, 3.8, 0.6)
    for z in range(26, r - 4, 12):
        box(b, tan, 0, 1.95, z, 2.5, 0.1, 7)


def hangar(b, x, z, w, d, paint):
    # Riveted Nissen hut assembled in four strapped sections with a recessed door.
    def arch(i, face):
        a = pi * i / 10
        return x + w * cos(a), 6 + w * 0.85 * sin(a), face

    for j in range(4):
        f = z - j * d / 4
        shade = team if j == 1 else paint
        for i in range(10):
            a = pi * (i + 0.5) / 10
            panel(
                b,
                shade,
                [
                    arch(i, f),
                    arch(i + 1, f),
                    arch(i + 1, f - d / 4),
                    arch(i, f - d / 4),
                ],
                (cos(a), sin(a), 0),
            )
    for f in (z, z - d, z - d * 0.5):
        for i in range(10):
            rod(b, iron if f != z else tan, arch(i, f), arch(i + 1, f), 0.74, n=5)
    for i in sides:
        box(b, rust, x + i * (w - 1), 4, z - d / 2, 2, 6, d)
    for f, s in [(z, 1), (z - d, -1)]:
        for i in range(10):
            u, v, U, V = uv(khaki if s < 0 else sand)
            b.add_tri(
                (x, 6, f), arch(i, f), arch(i + 1, f), (u, v), (U, v), (U, V), (0, 0, s)
            )
        box(b, wood, x, 3.75, f, 2 * w, 4.5, 0.7)
        for i in range(-2, 3):
            box(b, glass, x + i * 4.7, 6 + w * 0.58, f + s * 0.4, 3.9, 2.4, 0.9)
    box(b, black, x, 10, z + 0.7, w * 1.55, 16, 1)
    for s in sides:
        box(b, olive, x + s * w * 0.6, 10, z + 1.4, w * 0.34, 16, 1.1)
        box(b, team, x + s * w * 0.6, 14, z + 2, w * 0.34, 3, 0.5)
        box(b, iron, x + s * w * 0.8, 10, z + 1, 2, 16, 3)
        box(b, lamp, x + s * w * 0.7, 18, z + 2, 3, 1, 1)
    box(b, steel, x, 19, z + 1, 1.7 * w, 1.8, 4)


def tower(b, x, z, advanced):
    h = 42 if advanced else 24
    if advanced:
        box(b, sand, x, h / 2 + 1, z, 20, h, 20, 0.69)
        box(b, team, x, h - 8, z, 16, 5, 16)
        for i in range(4):
            box(b, glass, x, 7 + 6 * i, z + 9.55 - i * 0.45, 9, 2, 1.1)
    else:
        for s in sides:
            for k in sides:
                rod(
                    b,
                    wood,
                    (x + 10 * s, 1, z + 10 * k),
                    (x + 7 * s, h, z + 7 * k),
                    1.55,
                )
                rod(
                    b, iron, (x + 10 * s, 1, z + 10 * k), (x - 7 * s, h, z + 7 * k), 0.9
                )
                rod(
                    b, iron, (x + 10 * s, 1, z + 10 * k), (x + 7 * s, h, z - 7 * k), 0.9
                )
        box(b, rust, x, 5, z, 15, 8, 13)
    box(b, iron, x, h, z, 30, 2, 28)
    box(b, team, x, h + 3, z, 21, 5.2, 20)
    box(b, glass, x, h + 9, z, 21, 7, 20, 1.22)
    for s in sides:
        for i in (-1, 0, 1):
            rod(
                b,
                sand,
                (x + i * 10, h + 5, z + s * 10),
                (x + i * 12.5, h + 13, z + s * 12),
                0.7,
            )
            rod(
                b,
                sand,
                (x + s * 10, h + 5, z + i * 10),
                (x + s * 12.5, h + 13, z + i * 12),
                0.7,
            )
    box(b, tan, x, h + 14, z, 29, 3, 28, 0.85)
    box(b, iron, x, h + 16, z, 11, 2, 10)
    radar = child(b, "radar", x, h + 17, z)
    rod(radar, iron, (0, 0, 0), (0, 10, 0), 1.6)
    for i in range(-2, 3):
        box(radar, team if i == 0 else olive, i * 4.6, 7, abs(i) * 1.5, 4.6, 8.5, 2)
    box(radar, lamp, 0, 12, 0, 2.4, 2, 2.4)
    for s in sides:
        rod(b, steel, (x + s * 11, h + 14, z - 9), (x + s * 11, h + 24, z - 9), 0.5)
        box(b, red, x + s * 11, h + 24, z - 9, 1.8, 3, 1.8)


def windsock(b, x, z):
    rod(b, iron, (x, 1, z), (x, 32, z), 0.97, 0.6)
    for i in range(5):
        rod(
            b,
            rust if i % 2 == 0 else cream,
            (x - 4 * i, 32 - i, z - i),
            (x - 4 * i - 4, 31 - i, z - i - 1),
            3.5 - 0.42 * i,
            (3.08 - 0.42 * i) / (3.5 - 0.42 * i),
        )
    rod(b, black, (x, 32, z), (x + 0.15, 32, z), 2.7)


def turbine_rack(b, x, z):
    # Engines in shipping cradles awaiting fitment
    for offset in (-7, 7):
        center = z + offset
        for s in sides:
            box(b, wood, x + 4 * s, 3, center, 2.5, 4, 13)
        rod(b, iron, (x - 7, 9, center), (x + 7, 9, center), 5, 1.13, 12)
        rod(b, team, (x, 9, center), (x + 3, 9, center), 5.5, 1.05, 12)
        rod(b, steel, (x + 7, 9, center), (x + 9, 9, center), 5.7, 1, 12)
        rod(b, black, (x + 9, 9, center), (x + 9.2, 9, center), 4.8)
        rod(b, steel, (x + 9.2, 9, center), (x + 11, 9, center), 2, 0.15)
        for j in range(8):
            a = pi * j / 4
            rod(
                b,
                steel,
                (x + 9.3, 9, center),
                (x + 9.3, 9 + 4.8 * sin(a), center + 4.8 * cos(a)),
                0.45,
                n=4,
            )


def hoist(b, x, z):
    box(b, iron, x, 4, z, 10, 6, 10, 0.8)
    for s in sides:
        rod(b, sand, (x + s * 2, 6, z), (x + s * 2, 26, z - 3), 1.35)
        rod(b, rust, (x + s * 2, 26, z - 3), (x - 11 + s * 2, 21, z - 3), 1.6)
    box(b, team, x, 25, z - 3, 7, 5, 7)
    box(b, iron, x - 11, 21, z - 3, 6, 5, 5)
    box(b, lamp, x - 14, 21, z - 3, 1.5, 3.5, 3.5)
    child(b, "nano", x - 15, 21, z - 3)


def fuel_store(b, x, z, n):
    # Salvaged horizontal aviation fuel tanks, tied down with hoop straps.
    for i in range(n):
        y = z - 14 * i
        box(b, iron, x, 3, y, 17, 4, 12)
        rod(b, rust if i % 2 == 0 else olive, (x - 9, 9, y), (x + 9, 9, y), 6, n=12)
        for s in sides:
            rod(b, steel, (x + s * 6, 9, y), (x + s * 7, 9, y), 6.2, n=12)
            rod(b, khaki, (x + s * 9, 9, y), (x + s * 10, 9, y), 5.5, 0.65)
        rod(b, team, (x - 1.6, 9, y), (x + 1.6, 9, y), 6.15, n=12)
        rod(b, iron, (x, 15, y), (x, 16, y), 1.8)


def canopy(b, x, z):
    # Sagging patchwork canvas fly over the spare parts rack.
    for s in sides:
        for k in sides:
            rod(b, wood, (x + 8 * s, 1, z + k * 14), (x + 8 * s, 15, z + k * 14), 0.85)
        rod(b, steel, (x, 1, z + 14 * s), (x, 20, z + 14 * s), 0.8)
        for j in range(-2, 2):

            def corner(i, e):
                return x + i * 4, 13 + 4 * (1 - abs(i / 2)) + e * e * 2, z + 14 * e

            pts = [corner(j, s), corner(j + 1, s), corner(j + 1, 0), corner(j, 0)]
            panel(b, team if j == -1 else tan if j == 0 else sand, pts, (0, 1, 0))
            panel(b, khaki, pts, (0, -1, 0))
            rod(b, wood, pts[0], pts[1], 0.48, n=5)
    for i in (-1, 0, 1):
        box(b, wood, x, 4, z + 8 * i, 11, 6, 7, 0.95)
        box(b, khaki, x, 8, z + 8 * i, 8, 3, 6)


def airstrip():
    b = lib.PieceMesh("base")
    runway(b, 64, 36)
    hangar(b, 0, -36, 28, 24, sand)
    tower(b, -46, -38, False)
    windsock(b, 55, 45)
    hoist(b, 54, -9)
    canopy(b, -52, 8)
    fuel_store(b, 49, -35, 2)
    turbine_rack(b, -53, 43)
    return b


def aerodrome():
    b = lib.PieceMesh("base")
    runway(b, 80, 44)
    for s in sides:
        hangar(b, 28 * s, -45, 26, 30, olive)
        # Blast walls between the runway and the stockpiles.
        for i in range(-1, 3):
            box(b, khaki, s * 50, 4, i * 24, 4, 6, 23, 0.8)
            box(b, team, s * 50, 6, i * 24, 4.3, 2, 13)
    tower(b, -64, -21, True)
    windsock(b, 70, 57)
    hoist(b, 65, 17)
    canopy(b, 65, -13)
    fuel_store(b, -66, 49, 3)
    fuel_store(b, 67, -45, 2)
    turbine_rack(b, -65, -58)
    # A steel maintenance truss slung between the two hangars.
    for s in sides:
        for a in (-8, 8):
            rod(b, iron, (a, 18, -58 + s * 6), (a, 39, -58 + s * 6), 1.1)
        for j in (34, 39):
            rod(b, tan, (-33, j, -58 + s * 6), (33, j, -58 + s * 6), 1.2)
        for i in range(-4, 4):
            rod(
                b,
                rust,
                (i * 8, 34 + 5 * (i % 2), -58 + s * 6),
                ((i + 1) * 8, 39 - 5 * (i % 2), -58 + s * 6),
                0.9,
            )
        rod(b, iron, (30 * s, 27, -58), (30 * s, 45, -58), 1.3)
        box(b, lamp, 30 * s, 46, -58, 3, 2, 3)
    box(b, iron, 0, 41, -58, 20, 4, 15)
    box(b, team, 0, 44, -58, 15, 3, 12)
    rod(b, steel, (0, 45, -58), (0, 56, -58), 0.85)
    box(b, lamp, 0, 56, -58, 2, 2, 2)
    return b


if __name__ == "__main__":
    export("zzz_column_airstrip", airstrip(), 78, 54, 1)
    export("zzz_column_aerodrome", aerodrome(), 96, 72, 2)
    sheet("airfields")
