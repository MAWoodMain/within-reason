"""Production halls of the Order. The shift bell swings during assembly."""

from votive import *


def belfry(base, x, y, z, scale=1):
    """A split fork on a lintel. Bell origin is the axle, not the lip."""

    def block(c, dx, dy, w, h, d):
        box(base, c, x + scale * dx, y + scale * dy, z, scale * w, scale * h, scale * d)

    for side in sides:
        block(brass, 6 * side, 4, 5, 9, 7)
        block(tan, 8 * side, 9, 8, 5, 7)
        block(tan, 10 * side, 19, 5, 19, 7)
        block(cream, 10 * side, 28, 5.4, 1.8, 7.4)
    axle = y + 23 * scale
    rod(base, iron, (x - 14 * scale, axle, z), (x + 14 * scale, axle, z), 1.1 * scale)
    bell = child(base, "bell", x, axle, z)
    for c, top, bottom, r, end in [
        (iron, 0, 2, 1.3, 1.3),
        (tan, 2, 4, 2, 3.5),
        (brass, 4, 8, 3.5, 4),
        (tan, 8, 10, 4, 5.6),
        (black, 10, 10.5, 5, 5),
        (tan, 10, 12, 1.3, 1.3),
    ]:
        rod(
            bell,
            c,
            (0, -top * scale, 0),
            (0, -bottom * scale, 0),
            r * scale,
            end / r,
            12,
        )


def emitter(base, x, y, z):
    box(base, olive, x, y, z - 3, 16, 11, 13, 0.85)
    rod(base, tan, (x, y, z + 2), (x, y, z + 5), 5, 0.8)
    rod(base, lamp, (x, y, z + 5), (x, y, z + 6), 3.3)
    child(base, "nano", x, y, z + 6)


def banner(base, x, top, z):
    rod(base, tan, (x - 6, top, z), (x + 6, top, z), 1)
    for side in sides:
        rod(base, iron, (x + side * 4, top, z), (x + side * 4, top, z - 5), 0.6)
    box(base, rust, x, top - 8, z, 9, 16, 0.8)
    box(base, tan, x, top - 15, z, 9, 1, 1)
    for side in sides:
        box(base, cream, x + side * 2, top - 6, z + 0.45, 1, 6, 0.3)
    box(base, cream, x, top - 9, z + 0.45, 5, 1, 0.3)
    box(base, cream, x, top - 11, z + 0.45, 1, 4, 0.3)


def buttress(base, x, z, w, h):
    """Laminated armour over a ribbed, recessed core."""
    box(base, olive, x, h / 2, z, w, h, w * 1.25, 0.84)
    box(base, sand, x, h * 0.32, z, w * 1.14, h * 0.52, w * 1.35, 0.87)
    for side in sides:
        box(
            base,
            cream,
            x + side * w * 0.4,
            h * 0.52,
            z,
            w * 0.22,
            h * 0.96,
            w * 1.25,
            0.8,
        )
        # Recessed lancet windows on the upper level of each buttress.
        edge = x + side * w * 0.5
        box(base, olive, edge, h * 0.8, z, 1.2, h * 0.3, w * 0.82)
        for pane in (-1, 0, 1):
            box(
                base,
                glass,
                edge + side * 0.7,
                h * 0.8,
                z + pane * w * 0.24,
                0.6,
                h * 0.23,
                w * 0.17,
            )
            box(
                base,
                lamp,
                edge + side * 1.1,
                h * 0.8,
                z + pane * w * 0.24,
                0.4,
                h * 0.18,
                w * 0.06,
            )
    box(base, tan, x, h * 0.59, z, w * 1.08, 1.6, w * 1.34)
    box(base, black, x, h * 0.79, z + w * 0.55, w * 0.51, h * 0.32, 2)
    box(base, lamp, x, h * 0.79, z + w * 0.57, w * 0.25, h * 0.23, 2)
    box(base, tan, x, h, z, w * 1.07, 2, w * 1.3)
    box(base, team, x, h + 1.6, z, w * 0.9, 2, w * 1.16, 0.8)


def floor(base, radius):
    shell(base, iron, [(-2, radius, -radius, radius), (1, radius, -radius, radius)])
    shell(
        base,
        olive,
        [
            (1, radius - 2, 2 - radius, radius - 2),
            (1.5, radius - 2, 2 - radius, radius - 2),
        ],
    )
    for s in sides:
        for i in range(4):
            z = radius - 6 - i * 10
            box(base, cream, s * (radius - 24), 1.7, z, 2, 0.5, 8)
            box(base, lamp, s * (radius - 22), 1.7, z, 1, 0.5, 3)
    child(base, "pad", 0, 2, 0)


def chapel():
    b = lib.PieceMesh("base")
    floor(b, 47)
    shell(b, sand, [(1, 42, -46, -22), (22, 38, -44, -26)])
    box(b, tan, 0, 21, -35, 60, 3, 20)
    box(b, cream, 0, 24, -35, 59, 4, 19, 0.92)
    for s in sides:
        box(b, olive, 36 * s, 5, 3, 19, 9, 75)
        for i in range(4):
            buttress(b, 36 * s, 34 - i * 20, 15, 16 + i * 9)
        banner(b, s * 21, 24, -22)
        for i in range(3):
            # Armoured ribs angle in towards the rear of the nave.
            x = s * (9 + i * 12)
            box(b, cream, x, 11, -45, 4, 22, 5, 0.78)
            box(b, tan, x, 4, -45, 6, 3, 6)
            box(b, team, x - s * 6, 11, -45, 6, 13, 2, 0.75)
        for z in (31, 11, -9, -29):
            box(b, tan, 44 * s, 6, z, 4, 8, 6, 0.7)
        box(b, cream, s * 18, 1.7, 0, 1.5, 0.4, 36)
        box(b, tan, s * 2, 1.7, 8, 2, 0.6, 16)
        box(b, tan, s * 7, 1.7, -7, 3, 0.6, 16)
    box(b, tan, 0, 1.7, 0, 16, 0.6, 3)
    belfry(b, 0, 26, -35)
    emitter(b, 0, 16, -23)
    return b


def forge():
    b = lib.PieceMesh("base")
    floor(b, 70)
    # Refractory crucible with several stepped concentric moulds.
    for i, c in enumerate((brass, tan, iron, rust, olive, sand)):
        rod(b, c, (0, 1.5, 0), (0, 1.6 + i * 0.07, 0), 36 - 3 * i, n=16)
    shell(b, sand, [(1, 61, -70, -35), (33, 54, -68, -38)])
    box(b, tan, 0, 34, -52, 100, 4, 32)
    box(b, cream, 0, 37, -52, 90, 5, 32, 0.88)
    belfry(b, 0, 39, -53, 1.55)
    emitter(b, 0, 27, -37)
    for s in sides:
        box(b, olive, s * 53, 10, 0, 29, 20, 121)
        buttress(b, s * 53, 49, 24, 23)
        for i in range(2):
            # Two visible banks of induction coils, with vented furnace caps.
            z = 17 - i * 31
            x = 53 * s
            h = 32 + i * 11
            rod(b, sand, (x, 16, z), (x, h, z), 14, n=12)
            for j, c in enumerate((tan, rust, brass, rust, tan)):
                y = h - 10 + j * 2
                rod(b, c, (x, y, z), (x, y + 1.8, z), 14.5, n=12)
            rod(b, team, (x, h, z), (x, h + 4, z), 14, 0.76, 12)
            rod(b, black, (x, h + 4, z), (x, h + 5, z), 8)
            for j in (-1, 0, 1):
                box(b, steel, x + j * 4, h + 5, z, 1.5, 1, 13)
        for x in (9, 25, 41):
            rod(b, brass, (x * s, 4, -68), (x * s, 32, -68), 3)
            for y in (6, 26):
                rod(b, tan, (x * s, y, -68), (x * s, y + 3, -68), 4)
            for y in (11, 15, 19):
                box(b, rust, (x - 5) * s, y, -69, 7, 2, 2)
        banner(b, s * 53, 20, 66)
        # Banks of exhaust pipes to either side of the great bell.
        for i in range(3):
            x = s * (28 + 14 * i)
            h = 74 - 10 * i
            rod(b, iron, (x, 16, -51), (x, h, -51), 8, 0.78)
            for y, c in ((38, sand), (h - 11, team), (h - 5, tan)):
                rod(b, c, (x, y, -51), (x, y + 4, -51), 7.5)
            rod(b, black, (x, h, -51), (x, h + 1, -51), 5)
            rod(b, rust, (x, h + 1, -51), (x, h + 1.2, -51), 3.5)
            box(b, rust, 23 * s, 9 + 7 * i, -36, 21, 4, 3)
        for i in range(5):
            box(b, steel, s * 69, 8, 40 - 18 * i, 3, 13, 8, 0.8)
    return b


def dock():
    b = lib.PieceMesh("base")
    child(b, "pad", 0, 0, 0)
    # The pontoons carry a gantry above the stern of the slip.
    box(b, sand, 0, 22, -50, 99, 8, 12)
    box(b, tan, 0, 26, -50, 99, 2, 14)
    emitter(b, 0, 22, -43)
    belfry(b, 0, 27, -50)
    for s in sides:
        x = s * 51
        box(b, black, x, 0, 0, 23, 15, 122)
        box(b, cream, x, 7, 0, 24, 7, 124, 0.85)
        box(b, sand, x, 11, 0, 22, 5, 121, 0.88)
        buttress(b, x, -49, 18, 35)
        for i in range(4):
            z = -24 + i * 21
            box(b, brass, x + 11 * s, 7, z, 3, 10, 10)
            rod(b, iron, (x + 11 * s, 7, z), (x + 12.7 * s, 7, z), 4)
            rod(b, lamp, (x + 12.7 * s, 7, z), (x + 13 * s, 7, z), 1.5)
            box(b, team, x, 14, z, 18, 1.5, 16)
            box(b, tan, x, 15, z, 19, 2, 3)
            box(b, lamp, x - s * 10, 10, z, 2, 3, 10)
        # Inward-leaning twin hoists, clear of the launch lane.
        rod(b, tan, (x, 14, 12), (s * 29, 47, -8), 3.5)
        rod(b, steel, (x, 14, -24), (s * 29, 47, -8), 2)
        box(b, cream, s * 29, 47, -8, 8, 8, 10, 0.7)
        rod(b, black, (s * 29, 47, -8), (s * 29, 31, -8), 0.65)
        box(b, rust, s * 29, 32, -8, 5, 6, 5, 0.7)
        for c, bottom, h, r in [(iron, 12, 6, 6), (lamp, 18, 5, 4), (tan, 23, 2, 6)]:
            rod(b, c, (x, bottom, 53), (x, bottom + h, 53), r)
    return b


def spire():
    b = lib.PieceMesh("base")
    floor(b, 62)
    # Circular landing mat with three rows of runway lights.
    for i, c in enumerate((cream, sand, tan, iron)):
        rod(b, c, (0, 1.5, 0), (0, 1.6 + i * 0.1, 0), 35 - 3 * i, n=24)
    for i in range(3):
        for s in sides:
            rod(b, cream, (s * 16, 2, 15 - i * 11), (0, 2, 23 - i * 11), 1.6)
    box(b, olive, 0, 12, -48, 82, 24, 25, 0.85)
    box(b, tan, 0, 24, -48, 76, 2, 23)
    box(b, cream, 0, 30, -48, 71, 11, 22, 0.85)
    emitter(b, 0, 19, -37)
    belfry(b, 0, 35, -48, 1.4)
    for s in sides:
        banner(b, s * 20, 32, -35)
        box(b, sand, s * 49, 5, 0, 18, 8, 110)
        for y in (5, 12, 19):
            box(b, tan, s * 17, y, -60, 32, 1, 3)
            box(b, glass, s * 17, y + 2.5, -60, 31, 3.5, 2)
        for x in (7, 20, 33):
            box(b, steel, x * s, 12, -60, 2, 22, 5)
        for i in range(3):
            z = -43 + i * 21
            h = 71 - i * 14
            rod(b, cream, (40 * s, 2, z), (s * 56, h, z + 6), 9, 0.58, 4)
            for t, c in ((0.32, tan), (0.38, team), (0.73, sand), (0.8, tan)):
                a = ((40 + 16 * t) * s, 2 + (h - 2) * t, z + 6 * t)
                d = (a[0] + s * 0.97, a[1] + (h - 2) * 0.062, a[2] + 0.37)
                rod(b, c, a, d, 10 - 3.8 * t, 0.98, 4)
            rod(b, tan, (56 * s, h - 1, z + 6), (56 * s, h + 2, z + 6), 5.6, 0.8, 4)
            rod(b, lamp, (56 * s, h + 2, z + 6), (56 * s, h + 6, z + 6), 3, 0.2, 4)
            box(b, team, 48 * s, 10, 15 + i * 15, 15, 3, 12, 0.8)
            box(b, lamp, 48 * s, 12, 15 + i * 15, 9, 1, 1.6)
    return b


if __name__ == "__main__":
    export("zzz_votive_chapel", chapel(), 63, 56)
    export("zzz_votive_forge", forge(), 94, 84, 2)
    export("zzz_votive_dock", dock(), 86, 56)
    export("zzz_votive_spire", spire(), 89, 76)
    sheet("factories")
