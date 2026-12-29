"""Production halls of the Order. The shift bell swings during assembly."""

from votive import *
from regalia import arch, bell, fork, seal


def belfry(base, x, y, z, scale=1):
    """The factory itself is a tuning fork, carrying a swinging first bell."""

    def block(c, dx, dy, w, h, d, taper=1):
        box(
            base,
            c,
            x + scale * dx,
            y + scale * dy,
            z,
            scale * w,
            scale * h,
            scale * d,
            taper,
        )

    # Two bent bronze arms leave an open gap under the clapper at full swing.
    block(iron, 0, 0.15, 33, 2.3, 8)
    block(brass, 0, 1.6, 22, 0.6, 8.4)
    for side in sides:
        panel(
            base,
            prayer,
            [
                (x + side * u * scale, y + v * scale, z + side * 4.1 * scale)
                for u, v in ((-10, -0.8), (10, -0.8), (10, 1.2), (-10, 1.2))
            ],
            (0, 0, side),
        )
    for side in sides:
        rod(
            base,
            tan,
            (x + side * 8 * scale, y + scale, z),
            (x + side * 13 * scale, y + 7 * scale, z),
            3.6 * scale,
            n=6,
        )
        block(tan, side * 13, 17, 5.6, 24, 7.5, 0.87)
        block(brass, side * 13, 16, 3, 17, 7.7)
        block(lamp, side * 13, 16, 1.2, 15, 8)
        block(cream, side * 13, 27, 5.4, 1.7, 7.5)
        block(team, side * 13, 28.35, 4.7, 1.3, 6.5)
    axle = y + 23 * scale
    rod(base, iron, (x - 16 * scale, axle, z), (x + 16 * scale, axle, z), 1.1 * scale)
    for side in sides:
        rod(
            base,
            tan,
            (x + 16 * side * scale, axle, z),
            (x + 17 * side * scale, axle, z),
            2.6 * scale,
        )
    casting = child(base, "bell", x, axle, z)
    bell(casting, 0, -14 * scale, 0, 9 * scale)


def emitter(base, x, y, z):
    # Bronze faceplate and a ring of apertures around the repair beam.
    box(base, olive, x, y, z - 3, 16, 11, 13, 0.85)
    rod(base, tan, (x, y, z + 2), (x, y, z + 5), 7, 0.88, 12)
    rod(base, iron, (x, y, z + 5), (x, y, z + 5.4), 5.3, n=12)
    for i in range(8):
        u, v = 4.5 * cos(i * pi / 4), 4.5 * sin(i * pi / 4)
        box(base, cream, x + u, y + v, z + 5.5, 1, 1, 0.6)
    rod(base, lamp, (x, y, z + 5.4), (x, y, z + 6), 3.3)
    child(base, "nano", x, y, z + 6)


def banner(base, x, top, z):
    rod(base, tan, (x - 6, top, z), (x + 6, top, z), 1)
    for side in sides:
        rod(base, iron, (x + side * 4, top, z), (x + side * 4, top, z - 5), 0.6)
    box(base, red, x, top - 8, z, 9, 16, 0.8)
    box(base, tan, x, top - 15, z, 9, 1, 1)
    seal(base, x, top - 7.5, z + 0.4, 7)


def lancet(base, x, y, z, w, h, facing=(0, 1), light=lamp):
    """Gold-framed pointed glass inset flush with the wall or pier."""
    nx, nz = facing
    for i, (c, width, height) in enumerate(
        ((tan, 0.5, 1), (black, 0.38, 0.88), (glass, 0.29, 0.79), (light, 0.13, 0.63))
    ):

        def vertex(u, v):
            depth = (1 + i) * 0.14
            return (x + u * w * nz + depth * nx, y + v * h, z - u * w * nx + depth * nz)

        a, b, d = 0.03 * i, 0.56 * height, 0.8 * width
        for pts in (
            ((-width, a), (width, a), (d, b), (-d, b)),
            ((-d, b), (d, b), (0, height), (0, height)),
        ):
            panel(base, c, [vertex(*pt) for pt in pts], (nx, 0, nz))


def buttress(base, x, z, w, h):
    """Counterfort with glazed clerestory and gilded corner piers."""
    box(base, olive, x, h * 0.5, z, w, h, w * 1.2)
    box(base, sand, x, h * 0.26, z, w * 1.14, h * 0.52, w * 1.35, 0.9)
    box(base, tan, x, h * 0.51, z, w * 1.09, 1.5, w * 1.26)
    for s in sides:
        for t in sides:
            box(
                base,
                cream,
                x + s * w * 0.455,
                h * 0.51,
                z + t * w * 0.55,
                w * 0.19,
                h * 0.98,
                w * 0.21,
                0.76,
            )
        for pane in (-1, 0, 1):
            lancet(
                base,
                x + s * w * 0.5,
                h * 0.56,
                z + pane * w * 0.29,
                w * 0.24,
                h * (0.41 - abs(pane) * 0.055),
                (s, 0),
            )
        lancet(base, x, h * 0.55, z + s * w * 0.6, w * 0.54, h * 0.41, (0, s))
    box(base, tan, x, h, z, w * 1.07, 2, w * 1.3)
    box(base, team, x, h + 1.6, z, w * 0.9, 2, w * 1.16, 0.8)


def pinnacle(base, x, y, z, w, h):
    """Bronze ribs meet at the lantern of each tented roof."""
    box(base, team, x, y + h * 0.33, z, w, h * 0.66, w * 1.16, 0.36)
    for s in sides:
        for t in sides:
            rod(
                base,
                brass,
                (x + s * w * 0.5, y, z + t * w * 0.58),
                (x + s * w * 0.18, y + h * 0.66, z + t * w * 0.21),
                w * 0.052,
                0.75,
                4,
            )
    box(base, tan, x, y + h * 0.66, z, w * 0.43, h * 0.09, w * 0.5)
    box(base, olive, x, y + h * 0.81, z, w * 0.37, h * 0.25, w * 0.43, 0.32)
    box(base, tan, x, y + h * 0.96, z, w * 0.135, h * 0.21, w * 0.15, 0.34)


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
            z = 34 - i * 20
            h = 13 + i * 8
            buttress(b, 36 * s, z, 15, h)
            pinnacle(b, 36 * s, h + 2.6, z, 15, 10 + 1.6 * i)
            if i:
                rod(b, tan, (36 * s, h - 1, z), (36 * s, h - 9, z + 20), 1.4, n=4)
        banner(b, s * 21, 24, -22)
        arch(b, s * 21, 4, -23, 15, 26)
        rod(b, cream, (s * 32, 33, -22), (s * 17, 23, -26), 2, n=4)
        for i in range(3):
            # Armoured ribs angle in towards the rear of the nave.
            x = s * (9 + i * 12)
            box(b, cream, x, 11, -45, 4, 22, 5, 0.78)
            box(b, tan, x, 4, -45, 6, 3, 6)
            box(b, team, x - s * 6, 11, -45, 6, 13, 3)
            lancet(b, x - s * 6, 3, -46.5, 5.8, 15, (0, -1))
        for z in (31, 11, -9, -29):
            box(b, tan, 44 * s, 6, z, 4, 8, 6, 0.7)
        box(b, cream, s * 18, 1.7, 0, 1.5, 0.4, 36)
        box(b, tan, s * 7, 1.7, -8, 3, 0.6, 13)
    box(b, tan, 0, 1.7, 9, 4, 0.6, 15)
    box(b, tan, 0, 1.7, 0, 17, 0.6, 3)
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
        buttress(b, s * 53, 49, 24, 31)
        fork(b, s * 53, 33, 49, 21, rust)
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
            x = s * (33 + 14 * i)
            h = 74 - 10 * i
            rod(b, iron, (x, 16, -51), (x, h, -51), 8, 0.78)
            for y, c in ((38, sand), (h - 11, team), (h - 5, tan)):
                rod(b, c, (x, y, -51), (x, y + 4, -51), 7.5)
            rod(b, black, (x, h, -51), (x, h + 1, -51), 5)
            rod(b, rust, (x, h + 1, -51), (x, h + 1.2, -51), 3.5)
            box(b, rust, 23 * s, 9 + 7 * i, -36, 21, 4, 3)
        for i in range(5):
            z = 40 - 18 * i
            box(b, brass, s * 68, 10, z, 3, 18, 13, 0.94)
            lancet(b, s * 69.5, 3, z, 10, 15, (s, 0), rust)
        arch(b, s * 23, 5, -33.5, 26, 34)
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
        pinnacle(b, x, 37.6, -49, 19, 16)
        rod(b, cream, (x, 14, -50), (s * 32, 22, -50), 3.2, n=4)
        rod(b, tan, (x, 34, -50), (s * 22, 26, -50), 1.8, n=4)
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
        bell(b, s * 29, 26, -8, 4.7)
        fork(b, x, 15, 32, 19)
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
        arch(b, s * 20, 11, -36, 16, 27)
        fork(b, s * 49, 11, 45, 26)
        box(b, sand, s * 49, 5, 0, 18, 8, 110)
        for x in (7, 20, 33):
            box(b, steel, (x - 5) * s, 12, -60, 2, 22, 5)
            box(b, team, x * s, 12, -60, 9, 21, 2)
            lancet(b, x * s, 3, -61, 9, 19, (0, -1))
        for i in range(3):
            z = -43 + i * 21
            h = 71 - i * 14
            rod(b, cream, (40 * s, 2, z), (s * 56, h, z + 6), 9, 0.58, 4)
            for t, c in ((0.32, tan), (0.38, team), (0.73, sand), (0.8, tan)):
                a = ((40 + 16 * t) * s, 2 + (h - 2) * t, z + 6 * t)
                d = (a[0] + s * 0.97, a[1] + (h - 2) * 0.062, a[2] + 0.37)
                rod(b, c, a, d, 10 - 3.8 * t, 0.98, 4)
            rod(b, tan, (56 * s, h - 1, z + 6), (56 * s, h + 2, z + 6), 5.6, 0.8, 4)
            rod(b, lamp, (56 * s, h + 2, z + 6), (56 * s, h + 5, z + 6), 3, 0.2, 4)
            if i:
                rod(b, tan, (52 * s, h - 6, z + 5), (52 * s, h + 8, z - 16), 2.2, n=4)
            rod(b, brass, (47 * s, 16, z + 7), (56 * s, h - 11, z + 11), 1.8, n=4)
            rod(b, lamp, (47 * s, 16, z + 8), (56 * s, h - 11, z + 12), 1.3, n=4)
            box(b, team, 48 * s, 10, 15 + i * 15, 15, 3, 12, 0.8)
            box(b, lamp, 48 * s, 12, 15 + i * 15, 9, 1, 1.6)
    return b


if __name__ == "__main__":
    export("zzz_votive_chapel", chapel(), 63, 56)
    export("zzz_votive_forge", forge(), 94, 84, 2)
    export("zzz_votive_dock", dock(), 86, 56)
    export("zzz_votive_spire", spire(), 89, 76)
    sheet("factories")
