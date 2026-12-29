"""Flagship designs. Coordinates in elmos, +Y up, +Z forward."""

from pelagic import *


def legs(base, w, h, d, thick):
    """Walking pontoon with split hydraulic strut, knee ram and pointed sabots."""
    r = thick
    for j, station in enumerate((1, 0, -1)):
        for i, side in enumerate(sides):
            num = str(2 * j + i + 1)
            x = side * w
            z = station * d
            elbow = (0.31 * x, 0.29 * h, 0.12 * z)
            end = (0.11 * x, -h + r * 0.35, 0.17 * z)
            hip = child(base, "leg" + num, 0.60 * x, 0.71 * h, 0.71 * z)
            rod(hip, steel, (0, 0, 0), elbow, r * 0.74, 0.88, 6)
            rod(
                hip,
                brass,
                (0, 0.55 * r, 0),
                (0.28 * x, 0.37 * h, 0.12 * z),
                0.38 * r,
                1,
                5,
            )
            knee = child(hip, "knee" + num, *elbow)
            rod(knee, iron, (0, 0, -r), (0, 0, r), r, 1, 8)
            rod(knee, tan, (0, 0, r * 0.96), (0, 0, r * 1.18), 0.6 * r, 1, 6)
            rod(knee, olive, (0, 0, 0), end, 0.72 * r, 0.45, 6)
            rod(
                knee,
                sand,
                (0, -0.15 * r, 0),
                (0.08 * x, -h * 0.65, 0.11 * z),
                1.01 * r,
                0.76,
                6,
            )
            rod(
                knee,
                team,
                (0.06 * x, -h * 0.45, 0.08 * z),
                (0.08 * x, -h * 0.59, 0.105 * z),
                0.91 * r,
                0.9,
                6,
            )
            rod(
                knee,
                tan,
                (0.08 * x, -h * 0.59, 0.105 * z),
                (0.08 * x, -h * 0.65, 0.11 * z),
                0.83 * r,
                1,
                6,
            )
            box(knee, iron, *end, r * 1.74, r * 0.7, r * 2.34, 0.64)


def gun(body, pos, size, length, count=1):
    t = child(body, "turret", *pos)
    r = size
    rod(t, black, (0, -1.7 * r, 0), (0, -0.5 * r, 0), 1.78 * r, 1, 12)
    rod(t, tan, (0, -1.2 * r, 0), (0, -0.8 * r, 0), 1.87 * r, 1, 12)
    box(t, sand, 0, 0, 0, r * (count + 1.5), r * 2, r * 3.2, 0.82)
    rod(t, brass, (0, 0.9 * r, -0.38 * r), (0, 1.13 * r, -0.38 * r), 0.75 * r, 0.82, 10)
    rod(t, lamp, (0, 1.1 * r, -0.38 * r), (0, 1.18 * r, -0.38 * r), 0.4 * r, 1, 10)
    for s in sides:
        box(
            t,
            team,
            s * r * (count + 1.2) * 0.5,
            0,
            -r * 0.4,
            r * 0.46,
            1.46 * r,
            2.2 * r,
            0.92,
        )
        box(
            t,
            lamp,
            s * r * (count + 1.2) * 0.5,
            0,
            r * 0.72,
            r * 0.29,
            0.39 * r,
            0.31 * r,
        )
    b = child(t, "barrel", 0, 0, r * 0.9)
    for i in range(count):
        cast(b, "bore", (i - (count - 1) / 2) * 1.32 * r, 0, 0, 0.69 * r, length)
    child(b, "flare", 0, 0, length)


def commander():
    base = lib.PieceMesh("base")
    legs(base, 17, 18, 16, 2.42)
    p = child(base, "body", 0, 14, 0)
    shell(p, olive, [(-4, 7, -8, 8), (1, 12, -11, 9), (17, 10, -9, 9), (22, 8, -7, 8)])
    rod(p, brass, (0, 0, 0), (0, 4, 0), 12, 0.95, 16)
    rod(p, lamp, (0, 2, 0), (0, 2.65, 0), 12.3, 1, 16)
    oval(p, brass, 0, 16, 0, 11, 14, 10.4, 16)
    rod(p, tan, (0, 8, 0), (0, 9, 0), 11.1, 1, 16)
    cast(p, "visor", 0, 17, 10, 7.7, 7)
    cast(p, "lamp", 0, 17, 12.3, 2.3, 2.4)
    # Rivets on the diver's faceplate.
    for i in range(12):
        a = i * pi / 6
        rod(
            p,
            cream,
            (6.9 * sin(a), 17 + 6.9 * cos(a), 8.5),
            (6.9 * sin(a), 17 + 6.9 * cos(a), 9.7),
            0.44,
            0.8,
            6,
        )
    for i, s in enumerate(sides):
        cast(p, "tank", s * 7, 14, -9, 4.4, 14, 2)
        rod(p, steel, (s * 7, 26, -9), (s * 7, 32 + i * 4, -9), 0.66)
        rod(p, lamp, (s * 7, 31 + i * 4, -9), (s * 7, 33 + i * 4, -9), 1.17)
        rod(p, brass, (s * 8, 15, 0), (s * 15, 15, 0), 5, 0.88)
        cast(p, "lamp", s * 12.6, 16, 5.1, 3.6, 5.4)
        arm = child(p, "arm" + str(i + 1), s * 13, 13, 0)
        rod(arm, iron, (0, 0, 0), (s * 3, -9, 0), 3.8, 0.68)
        rod(arm, team, (s * 1, -1, 0), (s * 3, -7, 0), 4, 0.81)
        rod(arm, tan, (s * 3, -8, -3), (s * 3, -8, 4), 3.6, 0.82)
        cast(arm, "pump", s * 3, -8, 7, 3.4, 5.5)
        for side in sides:
            rod(
                arm,
                brass,
                (s * 3, -8 + side * 2, 10),
                (s * 3, -8 + side * 4, 15),
                1.4,
                0.75,
                6,
            )
            rod(
                arm,
                tan,
                (s * 3, -8 + side * 4, 15),
                (s * 3, -8 + side * 2, 19),
                1,
                0.25,
                6,
            )
        child(arm, "nano2" if i else "nano", s * 3, -8, 14)
        for j in range(3):
            box(p, steel, s * 6, 4 + j * 1.25, 9, 4, 0.52, 1)
    gun(p, (0, 31, 0), 3.6, 14, 2)
    export("zzz_pelagic_commander", base, 25, 52)


commander()
sheet("command")


def crawler(heavy):
    base = lib.PieceMesh("base")
    legs(base, 22, 21, 21, 3.55)
    p = child(base, "body", 0, 16, 0)
    shell(p, olive, [(-5, 10, -14, 15), (1, 16, -18, 17), (8, 15, -16, 18)])
    shell(p, brass, [(6, 16, -17, 18), (8, 16, -17, 18), (11, 14, -16, 17)])
    if heavy:
        # T-head, split bow armor, recessed sonar gallery and twin sea batteries.
        shell(p, sand, [(10, 14, -16, 13), (20, 11, -13, 11)])
        box(p, iron, 0, 11, 14, 44, 13, 10, 0.86)
        box(p, tan, 0, 17, 14, 42, 2.5, 10, 0.95)
        box(p, glass, 0, 12, 19, 19, 5, 1)
        for i in range(-3, 4):
            box(p, lamp, i * 2.45, 12, 19.5, 1.3, 3.7 - abs(i) * 0.6, 1)
        for s in sides:
            cast(p, "visor", s * 14.5, 11, 20, 5.2, 6)
            cast(p, "tank", s * 13, 13, -5, 5.8, 13)
            cast(p, "pump", s * 7, 7, -15, 5, 5, -1)
            box(p, brass, s * 12, 19, -5, 2, 2, 17)
        gun(p, (0, 24, -4), 5.65, 23, 2)
        export("zzz_pelagic_hammerhead", base, 31, 46, 2)
    else:
        oval(p, brass, 0, 8, -2, 15.8, 13, 18, 12)
        rod(p, team, (0, 9, -2), (0, 13, -2), 15.9, 0.95, 12)
        for s in sides:
            cast(p, "lamp", s * 7, 9, 20, 6.3, 9)
            rod(p, steel, (s * 7, 13, -11), (s * 10, 23, -18), 1)
            rod(p, lamp, (s * 10, 22, -17), (s * 11, 25, -19), 1.9)
            cast(p, "pump", s * 6, 5, -16, 4.7, 5, -1)
        gun(p, (0, 23, -1), 3.5, 17)
        export("zzz_pelagic_sandcrab", base.scale_uniform(0.37), 12, 15)


def barnacle():
    base = lib.PieceMesh("base")
    legs(base, 9.6, 6, 9, 1.66)
    p = child(base, "body", 0, 5, 0)
    rod(p, iron, (0, -2, 0), (0, 4, 0), 8, 0.9, 12)
    rod(p, brass, (0, 2, 0), (0, 5, 0), 8.6, 0.85, 12)
    rod(p, lamp, (0, 5, 0), (0, 6.5, 0), 7)
    rod(p, team, (0, 6.5, 0), (0, 9, 0), 8, 0.62, 12)
    for i in range(8):
        a = i * pi / 4
        rod(
            p,
            tan,
            (sin(a) * 7, -1, cos(a) * 7),
            (sin(a) * 9, 5, cos(a) * 9),
            1.45,
            0.41,
            5,
        )
    gun(p, (0, 10.5, 0), 2.5, 8, 2)
    export("zzz_pelagic_barnacle", base, 14, 18)


def mudskipper():
    base = lib.PieceMesh("base")
    p = child(base, "body", 0, 7, 0)
    shell(p, olive, [(-6, 7, -12, 13), (-1, 11, -15, 16), (4, 11, -14, 17)])
    shell(p, brass, [(2, 11, -15, 17), (5, 11, -15, 17), (7, 9, -13, 14)])
    box(p, sand, 0, 7, 9, 15, 3, 10, 0.72)
    cast(p, "pump", 0, -3, 14, 2.7, 3)
    child(p, "tube", 0, -4, 17)
    for i, s in enumerate(sides):
        cast(p, "lamp", s * 6, 4, 16.9, 2.6, 5)
        f = child(p, "fin" + str(i + 1), s * 10, -2, 0)
        box(f, tread, s * 2, -2, 0, 6, 6, 26, 0.94)
        cast(f, "tank", s * 2, 3, 0, 3.8, 16)
        cast(f, "pump", s * 2, 3, -13, 3, 3.6, -1)
        for j in range(5):
            rod(
                f,
                steel,
                (s * 3.7, -2, j * 5 - 10),
                (s * 5.1, -2, j * 5 - 10),
                1.75,
                1,
                8,
            )
            box(p, iron, s * 4, 7, -9 - j, 5, 1, 0.55)
    gun(p, (0, 11, -2), 3.9, 16)
    export("zzz_pelagic_mudskipper", base, 21, 22)


crawler(False)
crawler(True)
barnacle()
mudskipper()
sheet("shore")


def angler():
    base = lib.PieceMesh("base")
    p = child(base, "body", 0, 9, 0)
    rod(p, olive, (0, 0, -28), (0, 0, -7), 4, 2.1, 12)
    rod(p, sand, (0, 0, -9), (0, 0, 14), 8.4, 1.06, 12)
    oval(p, brass, 0, 0, 14, 9, 9, 11, 12)
    for z, c in [(-18, iron), (-9, tan), (-6, team), (8, team), (10, tan)]:
        rod(p, c, (0, 0, z), (0, 0, z + 2), 6.8 if z == -18 else 9.1, 1, 12)
    for i, s in enumerate(sides):
        f = child(p, "fin" + str(i + 1), s * 6, 0, 3)
        box(f, brass, s * 4, 0, -3, 8, 1.4, 14, 0.7)
        cast(f, "tank", s * 6, 0, -4, 2, 11)
        box(p, team, 0, s * 4, -24, 2, 8, 6, 0.6)
        cast(p, "lamp", s * 4, 3, 23.5, 2, 6)
    # Lure supported by a segmented, forward-swept aerial.
    rod(p, brass, (0, 7, 10), (0, 12, 16), 0.74)
    rod(p, steel, (0, 12, 16), (0, 10, 24), 0.57)
    oval(p, lamp, 0, 10, 24, 1.65, 1.65, 1.65)
    t = child(p, "turret", 0, -3, 21)
    b = child(t, "barrel", 0, 0, 0)
    cast(b, "pump", 0, 0, 2, 4.1, 4)
    child(b, "flare", 0, 0, 6)
    r = child(p, "rotor", 0, 0, -29)
    for i in range(5):
        a = i * pi / 2.5
        rod(r, tan, (0, 0, 0), (5 * sin(a), 5 * cos(a), 0), 0.5, 2.4, 6)
    rod(r, steel, (0, 0, -3), (0, 0, 3), 1.5)
    export("zzz_pelagic_angler", base, 26, 22, 2)

    base = lib.PieceMesh("base")
    p = child(base, "body", 0, 6, 0)
    cast(p, "tank", 0, 0, 0, 5.8, 8)
    cast(p, "visor", 0, 0, 7, 4.8, 3)
    box(p, brass, 0, 0, -2, 14, 1.5, 4)
    export("zzz_pelagic_decoy", base, 9, 12, 2)


def bridge(p, x, y, z, r):
    # Raised iron citadel with wraparound glass and forward viewports.
    for h, w, c in [
        (0, 1, iron),
        (0.45, 1.16, brass),
        (0.8, 1, glass),
        (1.15, 1.1, tan),
    ]:
        box(p, c, x, y + h * r, z, r * 2 * w, r * 0.5, r * 2 * w, 0.94)
    for i in range(-2, 3):
        box(p, lamp, x + i * 0.36 * r, y + 0.8 * r, z + r, 0.27 * r, 0.21 * r, 0.15 * r)
    rod(p, iron, (x, y + 1.2 * r, z), (x, y + 2.2 * r, z), 0.18 * r)
    rod(p, lamp, (x, y + 2 * r, z), (x, y + 2.4 * r, z), 0.22 * r)


def dreadnought():
    base = lib.PieceMesh("base")
    legs(base, 36, 24, 41, 5)
    p = child(base, "body", 0, 19, 0)
    shell(p, olive, [(-6, 15, -40, 39), (0, 23, -44, 48), (8, 24, -47, 50)], 0.72)
    shell(p, brass, [(7, 24, -47, 50), (10, 24, -47, 50), (13, 22, -46, 48)], 0.72)
    shell(p, sand, [(13, 21, -45, 46), (15, 19, -43, 45)], 0.72)
    bridge(p, 0, 19, -23, 9)
    for s in sides:
        cast(p, "tank", s * 20, 10, -16, 6, 30)
        cast(p, "pump", s * 11, 8, -39, 7.2, 9, -1)
        cast(p, "lamp", s * 10, 7, 46, 5, 10)
        for i in range(5):
            box(p, lamp, s * 23, 6, -19 + i * 8, 1.2, 1.4, 4)
        for z in (-31, -16):
            cast(p, "pump", s * 13, 20, z, 4.7, 9, 2)
        box(p, team, s * 6, 15.2, 35, 2.4, 1.1, 19)
    gun(p, (0, 26, 11), 8.3, 33, 3)
    export("zzz_pelagic_dreadnought", base, 56, 60, 3)


def shelf():
    base = lib.PieceMesh("base")
    p = child(base, "body", 0, 15, 0)
    shell(p, olive, [(-15, 31, -72, 74), (-4, 49, -81, 80), (12, 52, -83, 83)], 0.54)
    shell(p, brass, [(11, 53, -82, 82), (18, 55, -85, 85)], 0.42)
    shell(p, iron, [(18, 54, -84, 84), (21, 54, -84, 84)], 0.42)
    for s in sides:
        cast(p, "tank", s * 51, 7, -10, 11.9, 65)
        cast(p, "pump", s * 47, 4, -67, 12, 16, -1)
        cast(p, "lamp", s * 29, 8, 82, 7, 12)
        for i in range(13):
            box(p, lamp, s * 32, 22, 12 * i - 72, 1.8, 1, 5)
        box(p, cream, s * 27, 21.2, 0, 1.65, 1, 149)
        for i in range(4):
            box(p, cream, s * (6 + i * 4.3), 21.4, 65, 2.3, 1, 19)
        for i in range(3):
            cast(p, "pump", s * 47, 20, 10 + i * 19, 7, 6, 2)
    pad = child(p, "pad", 0, 23, -29)
    for h, r, c in [
        (-2.4, 25, tan),
        (-1.9, 23, iron),
        (-1.4, 17, lamp),
        (-0.9, 15, olive),
    ]:
        rod(pad, c, (0, h, 0), (0, h + 0.5, 0), r, 1, 20)
    for i in range(5):
        box(p, cream, 0, 21.4, 3 + i * 11, 1.5, 1, 6)
    bridge(p, 42, 25, -36, 11)
    radar = child(p, "rotor", 42, 50, -36)
    box(radar, sand, 0, 1, 0, 29, 6, 6, 0.85)
    box(radar, lamp, 0, 1, 3, 25, 2.5, 1)
    gun(p, (-42, 30, -17), 5, 15, 2)
    # Outboard gantry and suspended nano-welder.
    rod(p, brass, (-45, 21, -58), (-45, 47, -58), 4)
    box(p, team, -31, 46, -58, 37, 6, 6)
    rod(p, tan, (-46, 30, -58), (-26, 47, -58), 1.7)
    cast(p, "lamp", -15, 44, -54, 4, 6)
    child(p, "nano", -15, 44, -53)
    export("zzz_pelagic_shelf", base, 86, 72, 3)


def abyssal():
    base = lib.PieceMesh("base")
    p = child(base, "body", 0, 0, 0)
    for y, h, r, t, c in [
        (0, 10, 60, 0.85, iron),
        (10, 4, 54, 1, brass),
        (14, 18, 50, 0.8, olive),
        (32, 6, 41, 1, tan),
        (38, 5, 40, 1, team),
        (43, 6, 36, 1, steel),
    ]:
        rod(p, c, (0, y, 0), (0, y + h, 0), r, t, 16)
    for i in range(8):
        a = pi * i / 4
        x, z = sin(a) * 50, cos(a) * 50
        rod(p, brass, (x, 0, z), (x * 0.68, 33, z * 0.68), 12, 0.68)
        cast(p, "pump", x, 16, z, 10.5, 14, 2)
        cast(p, "tank", x * 0.67, 41, z * 0.67, 5, 14, 2)
    t = child(p, "turret", 0, 66, 0)
    rod(t, iron, (0, -21, 0), (0, -11, 0), 31, 0.88, 16)
    for s in sides:
        box(t, sand, s * 21, -4, 0, 16, 36, 41, 0.77)
        cast(t, "lamp", s * 21, 0, 20, 6.8, 10)
        cast(t, "tank", s * 21, -2, -18, 8, 19, 2)
        rod(t, brass, (s * 13, 0, 0), (s * 30, 0, 0), 13)
        rod(t, lamp, (s * 30, 0, 0), (s * 31, 0, 0), 7)
    b = child(t, "barrel", 0, 0, 0)
    cast(b, "bore", 0, 0, -19, 17, 107)
    for i in range(5):
        z = 15 + i * 5.4
        rod(b, brass, (0, 0, z), (0, 0, z + 2.6), 14 - i * 0.46, 1, 12)
        rod(b, lamp, (0, 0, z + 2.5), (0, 0, z + 3.3), 13.7 - i * 0.46, 1, 12)
    child(b, "flare", 0, 0, 88)
    export("zzz_pelagic_abyssal", base, 69, 90, 3)


angler()
dreadnought()
shelf()
abyssal()
sheet("ocean")
