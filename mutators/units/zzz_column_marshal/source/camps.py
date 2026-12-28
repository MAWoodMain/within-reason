"""Dust Column land production sites. X across, Z toward the exit."""

from column import *
from sites import hut


def yard(r):
    b = lib.PieceMesh("base")
    child(b, "pad", 0, 1, 0)
    box(b, iron, 0, -1.1, 0, 2 * r - 1, 3, 2 * r - 1)
    for x in sides:
        box(b, khaki, x * (r - 20), 0.52, 0, 38, 0.3, 2 * r - 2)
        box(b, wood, x * 24, 0.72, 7, 2, 0.54, 2 * r - 16)
        for z in range(-r + 20, r, 12):
            box(b, tan, x * 24, 0.87, z, 2, 0.2, 6)
        for z in range(-16, r - 2, 5):
            box(b, iron, x * 13, 0.65, z, 5, 0.44, 4.6)
    for z in (-12, 8, 28):
        for s in sides:
            panel(
                b,
                cream,
                [
                    (0, 0.95, z + 6),
                    (0, 0.95, z + 3),
                    (8 * s, 0.95, z - 1),
                    (8 * s, 0.95, z + 2),
                ],
                (0, 1, 0),
            )
    return b


def radio(b, x, y, z):
    rod(b, iron, (x, y, z), (x, y + 10, z), 1.5, 0.6)
    rotor = child(b, "radar", x, y + 10, z)
    box(rotor, iron, 0, 0, 0, 17, 2, 1.5)
    for s in sides:
        rod(rotor, steel, (0, -6, 0), (s * 6, 0, 0), 0.55)
        box(rotor, team, s * 8, 0, 0, 2.5, 6, 2)
        for q in range(3):
            box(rotor, tan, s * (q * 2 + 1), 0, 0, 1, 5, 0.62)


def lamp_post(b, x, z, h):
    box(b, wood, x, h / 2, z, 2, h, 2)
    box(b, iron, x, h, z, 7, 4.5, 2.5)
    for s in sides:
        box(b, lamp, x + s * 1.55, h, z + 1.4, 2.4, 3, 0.75)
    box(b, steel, x, h + 2.5, z, 8, 0.9, 4)
    box(b, team, x, 5, z, 3, 7, 3)


def crate(b, x, z, y, c):
    box(b, c, x, y + 2.5, z, 8, 5, 6)
    for s in sides:
        box(b, iron, x + s * 2.5, y + 2.5, z, 0.8, 5.25, 6.2)


def marquee(b, x, z, d, c):
    # Slack awning slopes, ridge rope and rolled fly over each opening.
    box(b, c, x, 6.5, z, 13, 12, d)
    for s in sides:

        def at(t, end):
            return (x + s * 8.45 * t, 18 - 6 * t - 2 * sin(t * pi), z + end * (d / 2 + 1))

        for a, q in ((0, 0.48), (0.48, 0.70), (0.70, 1)):
            panel(
                b,
                team if a == 0.48 else c,
                [at(a, -1), at(q, -1), at(q, 1), at(a, 1)],
                (s, 1, 0),
            )
            for end in sides:
                p0, p1 = at(a, end), at(q, end)
                panel(b, c, [p0, p1, (p1[0], 9, p1[2]), (p0[0], 9, p0[2])], (0, 0, end))
        for end in sides:
            pts = [
                (x + s * 5, 0.6, z + end * (d / 2 + 1)),
                (x + s * 6, 11, z + end * (d / 2 + 1)),
                at(1, end),
            ]
            rod(b, wood, *pts[:2], 0.84)
            rod(b, khaki, (x + s * 8.6, 0.5, z + end * (d / 2 + 4)), pts[2], 0.31)
        for m in (-1, 0, 1):
            box(b, glass, x + s * 6.56, 6, z + m * d * 0.31, 0.4, 3, d * 0.17)
            box(b, leather, x + s * 7, 8, z + m * d * 0.31, 2, 1, d * 0.2)
    rod(b, wood, (x, 18, z - d / 2 - 2), (x, 18, z + d / 2 + 2), 0.64)
    box(b, black, x, 4.7, z + d / 2, 8, 8, 0.55)
    rod(b, tan, (x - 5, 9, z + d / 2 + 1), (x + 5, 9, z + d / 2 + 1), 1.23)


def barracks():
    b = yard(48)
    for s in sides:
        marquee(b, s * 37, -2, 43, tan if s > 0 else olive)
        lamp_post(b, s * 32, 28, 18)
        for j in range(2):
            for i in range(4):
                oval(
                    b,
                    khaki if i % 2 else sand,
                    s * (31 + 4 * i + j),
                    2 + 2.3 * j,
                    42,
                    3,
                    1.65,
                    2.5,
                    6,
                )
        crate(b, s * 40, 30, 0.7, olive)
        crate(b, s * 40, 37, 0.7, wood)
    for i in (-1, 1):
        hut(b, i * 31, 0.55, -38, 27, 13, 16)
    hut(b, 0, 0.5, -38, 34, 18, 16)
    hut(b, 0, 18, -37, 21, 10, 14)
    radio(b, 31, 17, -38)
    antenna(b, -7, 28, -34)
    child(b, "nano", 0, 21, -29)
    box(b, iron, 0, 21, -30, 7, 4, 3)
    box(b, lamp, 0, 21, -28.4, 5, 2, 0.5)
    for x in (-39, -33, -27):
        rod(b, rust, (x, 14, -35), (x, 22, -35), 2)
        rod(b, iron, (x, 18, -35), (x, 19, -35), 2.2)
    return b


def workshop(b, z, w, d, h):
    box(b, rust, 0, h * 0.5, z, w, h, d)
    box(b, team, 0, h - 3, z, w + 1, 4, d + 1)
    box(b, tan, 0, h, z, w + 3, 2, d + 2)
    for s in sides:
        box(b, iron, s * (w / 2 - 1), h / 2, z, 3, h, d + 1)
        for i in range(5):
            box(b, glass, s * (5 + i * (w - 12) / 10), h * 0.65, z - d / 2, 5, 6, 0.7)
    # Roll-up doors for two connected workshops.
    for s in sides:
        x = s * w * 0.24
        box(b, black, x, h * 0.35, z + d / 2, w * 0.42, h * 0.7, 1.8)
        for j in range(4):
            box(
                b,
                steel,
                x,
                h * (0.14 * j + 0.1),
                z + d / 2 + 1,
                w * 0.38,
                h * 0.12,
                0.7,
            )
        box(b, lamp, x, h * 0.78, z + d / 2 + 1, w * 0.24, 1.4, 2)


def crane(b, x, z, h, reach):
    box(b, iron, x, 4, z, 14, 8, 14, 0.85)
    box(b, team, x, 9, z, 12, 3, 12)
    for s in sides:
        for q in sides:
            rod(b, sand, (x + 5 * s, 10, z + 5 * q), (x + 3 * s, h, z + 3 * q), 1.2)
            for i in range(4):
                y = 10 + (h - 10) * i / 4
                r = 5 - 0.5 * i
                rod(
                    b,
                    iron,
                    (x + r * s, y, z + r * q),
                    (x + (r - 0.5) * s, y + (h - 10) / 4, z - (r - 0.5) * q),
                    0.63,
                )
    box(b, tan, x, h - 1, z, 11, 4, 11)
    box(b, iron, x, h + 6, z - 6, 12, 10, 9)
    box(b, team, x, h + 5, z - 6, 12.5, 3, 10)
    box(b, rust, x, h + 6, z, 8, 12, 6)
    box(b, glass, x, h + 8, z + 3, 7, 4, 1)
    box(b, cream, x, h + 12, z, 10, 1.4, 8)
    for s in sides:
        xx = x + 2 * s
        rod(b, tan, (xx, h + 13, z), (xx, h + 13, z + reach), 1.1)
        rod(b, iron, (xx, h + 7, z), (xx, h + 13, z + reach), 1.1)
        rod(b, steel, (xx, h + 13, z), (xx, h + 20, z + 3), 0.72)
        rod(b, rub, (xx, h + 20, z + 3), (xx, h + 13, z + reach), 0.36)
        for i in range(5):
            a = i * reach / 5
            rod(
                b,
                rust,
                (xx, h + 13, z + a),
                (xx, h + 7 + (i + 1) * 1.2, z + a + reach / 5),
                0.73,
            )
    box(b, team, x, h + 13, z + reach, 7, 4, 4)
    for s in sides:
        rod(
            b,
            black,
            (x + s * 1.8, h + 12, z + reach),
            (x + s * 1.8, h - 7, z + reach),
            0.43,
        )
    box(b, iron, x, h - 7, z + reach, 6, 4, 5)
    box(b, lamp, x, h - 9, z + reach, 4, 1, 4)
    child(b, "nano", x, h - 10, z + reach)


def wreck(b, x, z):
    # An incomplete pickup in the service queue.
    box(b, iron, x, 4, z, 11, 3, 26)
    box(b, camo, x, 7, z + 7, 12, 5, 14, 0.9)
    box(b, sand, x, 10, z + 3, 12, 7, 8, 0.8)
    box(b, glass, x, 11, z + 6, 9, 4, 2, 0.72)
    box(b, team, x, 14, z + 3, 12, 1, 9)
    box(b, steel, x, 5, z + 14, 13, 2, 1.6)
    box(b, black, x, 8, z + 14, 6, 2, 1)
    for s in sides:
        box(b, lamp, x + s * 4, 8, z + 14, 1.6, 2, 1)
        box(b, glass, x + s * 5.5, 11, z + 3, 1, 4, 6)
        box(b, rust, x + s * 5, 8, z - 7, 1.2, 5, 12)
        rod(b, rub, (x + s * 4, 4, z + 9), (x + s * 7.6, 4, z + 9), 3.6)
        rod(b, steel, (x + s * 7.6, 4, z + 9), (x + s * 8, 4, z + 9), 1.8)
        box(b, rust, x + s * 4, 2, z - 9, 4, 4, 4, 0.43)
        box(b, tan, x + s * 4, 6, z - 9, 3, 6, 3, 0.65)


def motor_pool():
    b = yard(48)
    workshop(b, -38, 64, 16, 22)
    radio(b, 0, 23, -38)
    crane(b, 37, -15, 24, 25)
    wreck(b, -37, 4)
    for j in range(4):
        box(b, olive, 11 + j * 4, 25, -38, 3, 5, 10)
        box(b, iron, 11 + j * 4, 28, -38, 2, 1, 7)
    for x in (-40, -33):
        for i in range(3 if x < -36 else 4):
            b.add_ring(
                10, 2.8, 1.4, 2.4, (x, 2 + i * 2.6, 27), uv(rub), uv(black), uv(tread)
            )
    for s in sides:
        lamp_post(b, 33 * s, 40, 19)
        crate(b, 41 * s, 41, 0.7, tan)
        for j in range(2):
            x = s * (37 + j * 7)
            rod(b, iron, (x, 0, -38), (x, 18, -38), 3.4)
            rod(b, rust, (x, 1, -38), (x, 17, -38), 3.6)
            rod(b, team, (x, 10, -38), (x, 14, -38), 3.75)
            rod(b, steel, (x, 18, -38), (x, 19, -38), 3, 0.65)
    for z in (-23, 20, 29):
        crate(b, 38, z, 0.7, olive)
        crate(b, 38, z, 5.8, wood)
    for x in (-39, -32):
        rod(b, rust, (x, 0, -20), (x, 14, -20), 3)
        rod(b, steel, (x, 9, -20), (x, 10, -20), 3.3)
    return b


def rocket(b, x, z, h):
    rod(b, iron, (x, 0, z), (x, 9, z), 7)
    rod(b, olive, (x, 8, z), (x, h - 7, z), 4.8)
    rod(b, cream, (x, h - 7, z), (x, h, z), 4.8, 0.8)
    rod(b, red, (x, h, z), (x, h + 10, z), 4, 0.09)
    for i in (9, h - 13):
        rod(b, team, (x, i, z), (x, i + 3, z), 5)
    for a in range(4):
        dx, dz = sin(a * pi / 2), cos(a * pi / 2)
        rod(
            b,
            tan,
            (x + dx * 7, 7, z + dz * 7),
            (x + dx * 4, 19, z + dz * 4),
            1.75,
            0.53,
            4,
        )


def arsenal():
    b = yard(72)
    workshop(b, -52, 76, 32, 30)
    for s in sides:
        x = s * 26
        for i in range(4):
            box(b, rust, x, 34, -62 + i * 6, 17, 6, 5)
            box(b, iron, x, 37, -62 + i * 6, 13, 1, 3)
        for j in range(2):
            x = s * (48 + 14 * j)
            rod(b, iron, (x, 1, -58), (x, 36 + j * 8, -58), 6, 0.66)
            for y in (12, 24, 34 + j * 8):
                rod(b, team, (x, y, -58), (x, y + 3, -58), 6 - y * 0.038)
            rod(b, black, (x, 36 + j * 8, -58), (x, 37 + j * 8, -58), 3.7)
        for z in (-32, -15, 2, 19, 36, 53):
            box(b, camo, s * 33, 7, z, 9, 14, 16, 0.62)
            box(b, tan, s * 33, 14, z, 7, 1, 16)
            if z in (-32, 19, 53):
                box(b, team, s * 33, 9, z, 9, 3, 16.5)
        lamp_post(b, 44 * s, 61, 28)
        crate(b, 55 * s, 60, 1, rust)
        crate(b, 64 * s, 60, 1, khaki)
    hut(b, 0, 31, -51, 28, 14, 23)
    radio(b, 0, 48, -51)
    antenna(b, -10, 45, -43)
    crane(b, 53, -25, 37, 54)
    box(b, rust, -53, 4, 2, 29, 7, 86)
    for z, h in ((-28, 57), (-10, 48), (8, 39)):
        rocket(b, -49, z, h)
        rocket(b, -63, z, h - 9)
    for s in sides:
        for i in range(3):
            x = s * (48 + i * 8)
            for z in (25, 34, 43):
                crate(b, x, z, 8 if s == -1 else 0.7, khaki if i % 2 else olive)
    for x in (45, 55, 65):
        rod(b, olive, (x, 1, 1), (x, 22, 1), 4)
        rod(b, team, (x, 12, 1), (x, 16, 1), 4.2)
        rod(b, tan, (x, 22, 1), (x, 25, 1), 4, 0.5)
    return b


def furnace(b, x, z):
    # Firebrick smelter, structural girdles and slag vents.
    rod(b, iron, (x, 0, z), (x, 12, z), 16, 1, 12)
    rod(b, camo, (x, 12, z), (x, 43, z), 16, 0.77, 12)
    rod(b, rust, (x, 43, z), (x, 59, z), 12, 0.61, 12)
    rod(b, steel, (x, 59, z), (x, 64, z), 8, 1, 12)
    rod(b, lamp, (x, 64, z), (x, 64.4, z), 6, 0.9, 12)
    for y, r, c in ((11, 16, team), (25, 15, iron), (40, 13.6, team), (55, 9.8, iron)):
        rod(b, c, (x, y, z), (x, y + 3, z), r)
    for a in range(6):

        def pt(r, y):
            return (x + r * cos(a * pi / 3), y, z + r * sin(a * pi / 3))

        rod(b, sand, pt(17, 0), pt(14, 43), 1.8)
        rod(b, iron, pt(14, 43), pt(9, 54), 1.8)
    box(b, iron, x, 9, z + 15, 14, 16, 4, 0.8)
    box(b, red, x, 7, z + 17, 11, 10, 2)
    box(b, lamp, x, 6, z + 18, 8, 8, 1)


def foundry():
    b = yard(96)
    workshop(b, -76, 104, 35, 40)
    hut(b, 0, 41, -75, 52, 19, 29)
    radio(b, 0, 65, -75)
    for s in sides:
        x = s * 73
        # Open front, enough room through the center for walking siege vehicles.
        furnace(b, x, -20)
        for z in (37, 70):
            box(b, iron, x, 6, z, 35, 12, 26, 0.83)
            box(b, team, x, 12, z, 28, 2, 21)
            rod(b, iron, (x, 13, z), (x, 18, z), 11)
            # Canted hydraulic lifting arms flank both sides of the assembly line.
            rod(b, sand, (x, 16, z), (x + s * 11, 47, z), 5)
            rod(b, steel, (x - s * 7, 16, z), (x + s * 2, 39, z), 2.5)
            rod(b, iron, (x + s * 11, 47, z - 6), (x + s * 11, 47, z + 6), 6)
            rod(b, camo, (x + s * 11, 47, z), (x - s * 11, 58, z), 4.8, 0.75)
            rod(b, iron, (x - s * 10, 58, z), (x - s * 16, 48, z), 3.7)
            box(b, team, x - s * 16, 47, z, 7, 5, 7)
            rod(b, lamp, (x - s * 16, 45, z), (x - s * 18, 41, z), 2.7, 0.6)
        for j in range(2):
            xx = x + s * (j * 19 - 9)
            h = 78 + 15 * j
            rod(b, rust, (xx, 0, -82), (xx, h, -82), 11, 0.56)
            for i in (1, 2, 3, 4):
                y = h * (i * 0.23)
                rod(
                    b, team if i == 2 else tan, (xx, y, -82), (xx, y + 5, -82), 11.7 - i
                )
            rod(b, iron, (xx, h, -82), (xx, h + 3, -82), 6.9)
            rod(b, black, (xx, h + 3, -82), (xx, h + 3.2, -82), 5)
            rod(b, steel, (xx, 34, -82), (x, 34, -44), 3)
        # Raised rear gantry with a pendant nano welding head.
        box(b, olive, x, 41, -49, 15, 82, 16, 0.74)
        box(b, team, x, 72, -49, 14, 8, 15)
        rod(b, steel, (x, 64, -49), (s * 53, 83, -49), 2.5)
        lamp_post(b, s * 54, 86, 30)
        for j in range(3):
            box(b, steel, x, 4, 7 + j * 5, 27, 7, 4)
    for y in (82, 95):
        box(b, sand, 0, y, -49, 161, 4, 9)
    for j in range(-6, 6):
        a = j * 13
        rod(b, rust, (a, 82, -49), (a + 6.5, 95, -49), 1.7)
        rod(b, rust, (a + 6.5, 95, -49), (a + 13, 82, -49), 1.7)
    box(b, team, 0, 89, -49, 23, 17, 14)
    for s in sides:
        rod(b, iron, (s * 7, 84, -49), (s * 7, 61, -49), 1)
    box(b, iron, 0, 60, -49, 20, 6, 9)
    box(b, lamp, 0, 56, -49, 15, 2, 7)
    child(b, "nano", 0, 55, -49)
    return b


if __name__ == "__main__":
    export("zzz_column_barracks", barracks(), 61, 40, 1)
    export("zzz_column_motor_pool", motor_pool(), 62, 45, 1)
    export("zzz_column_arsenal", arsenal(), 91, 68, 2)
    export("zzz_column_foundry", foundry(), 128, 98, 3)
    sheet("camps")
