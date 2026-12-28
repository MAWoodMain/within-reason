"""The three ringing rites. The halo spins on Z and the bells orbit on Y."""

from votive import *
from infantry import legs

pulse = hair


def crystal(piece, x, y, z, r):
    rod(piece, pulse, (x, y - r * 1.42, z), (x, y, z), r * 0.08, 12, 6)
    rod(piece, pulse, (x, y, z), (x, y + r * 1.42, z), r * 0.96, 0.08, 6)


def ring(piece, color, r, z, t, n=16):
    for j in range(n):
        a, b = 2 * pi * j / n, 2 * pi * (j + 1) / n
        rod(
            piece,
            color,
            (r * cos(a), r * sin(a), z),
            (r * cos(b), r * sin(b), z),
            t,
            1,
            6,
        )


def tabard(base, role):
    # Gold-edged pennant and twin tines of the Order.
    shell(
        base,
        tan,
        [(2.81, 0.12, 3.34, 3.69), (4.49, 1.72, 3.11, 3.6), (11.1, 1.39, 2.21, 2.81)],
    )
    shell(
        base,
        rust,
        [(3.16, 0.11, 3.59, 3.77), (4.61, 1.47, 3.41, 3.77), (11.14, 1.21, 2.37, 3)],
    )
    for s in sides:
        rod(base, tan, (s * 0.61, 7.73, 3.44), (s * 0.61, 6.19, 3.69), 0.15, 1, 5)
        rod(base, tan, (s * 0.61, 6.19, 3.69), (0, 5.73, 3.74), 0.15, 1, 5)
        x = s * 3.52
        if s == 1 or role != "husher":
            rod(base, brass, (x, 11.32, 2.04), (x, 10.21, 3.49), 0.26)
            rod(base, tan, (x, 8.56, 3.49), (x, 9.17, 3.49), 1.07, 0.65)
            rod(base, brass, (x, 9.17, 3.49), (x, 10.29, 3.49), 0.7, 0.58)
            rod(base, tan, (x, 8.45, 3.49), (x, 8.74, 3.49), 1.12)
            rod(base, tan, (x, 7.92, 3.49), (x, 8.51, 3.49), 0.37)
    box(base, tan, 0, 5.31, 3.81, 0.32, 0.86, 0.18)


def cassock(base, body, role):
    large = role == "mantle"
    tabard(base, role)
    # Split ivory vestments and a brass collar over dark joint seals.
    shell(
        body,
        black,
        [(0, 3.18, -1.81, 1.8), (5.38, 4.62, -2.57, 2.61), (7.36, 3.31, -1.88, 2.13)],
    )
    shell(
        body,
        iron,
        [(2.05, 2.41, 1.32, 2.19), (5.83, 4.31, 1.37, 3.74), (6.8, 3.82, 1.16, 2.92)],
    )
    for s in sides:
        rod(body, cream, (s * 1.41, 0.83, 1.71), (s * 3.47, 6.39, 3.03), 0.52, 1.78, 5)
        rod(body, tan, (s * 1.01, 2.59, 2.36), (s * 2.41, 5.85, 3.81), 0.24)
        if role == "augur":
            for z in (1.27, -2.76):
                rod(
                    base, sand, (s * 5.31, 1.22, z), (s * 2.84, 10.82, z), 2.26, 0.67, 6
                )
                rod(base, tan, (s * 5.31, 1.22, z), (s * 5.18, 1.74, z), 2.31, 0.98, 6)
            rod(body, tan, (s * 2.46, 6.75, 1.73), (s * 4.03, 10.52, 1.06), 0.67)
            box(body, sand, s * 3.37, 8.47, -0.1, 1.62, 3.28, 3.96, 1.31)
        elif large:
            box(base, sand, s * 3.96, 7.94, -1.55, 3.51, 7.12, 5.06, 0.82)
            box(base, tan, s * 3.96, 4.73, -1.55, 3.61, 0.66, 5.32)
        box(base, cream, s * 2.84, 9.21, 2.23, 2.19, 4.41, 0.74, 0.73)
        if role == "augur":
            rod(
                base,
                rust,
                (s * 1.56, 10.51, -1.87),
                (s * 6.22, 4.71, -6.27),
                0.61,
                1.51,
                5,
            )
            rod(
                base,
                tan,
                (s * 6.22, 4.71, -6.27),
                (s * 6.41, 4.43, -6.57),
                0.93,
                0.86,
                5,
            )
        box(body, brass, s * 2.61, 3.9, -2.39, 2.23, 6.86, 1.9, 0.81)
    shell(
        body,
        cream,
        [(2.01, 1.51, 1.96, 3.01), (5.77, 2.71, 2.11, 4.24), (6.61, 2.25, 1.45, 3.34)],
    )
    for s in sides:
        rod(body, brass, (s * 0.91, 5.86, 4.26), (s * 0.91, 4.37, 3.84), 0.28)
        rod(body, brass, (s * 0.91, 4.37, 3.84), (0, 3.91, 3.69), 0.28)
    rod(body, brass, (0, 3.91, 3.69), (0, 2.81, 3.32), 0.28)
    box(body, iron, 0, 4.32, -3.16, 5.37, 7.61, 3.51, 0.81)
    box(body, team, 0, 4.28, -4.88, 3.83, 5.26, 0.53, 0.91)
    for s in sides:
        rod(body, tan, (s * 0.93, 5.89, -5.21), (s * 0.93, 3.93, -5.21), 0.23)
        rod(body, tan, (s * 0.93, 3.93, -5.21), (0, 3.47, -5.21), 0.23)
    box(body, tan, 0, 2.99, -5.21, 0.53, 1.16, 0.42)
    rod(body, tan, (0, 6.61, 0.93), (0, 7.32, 0.93), 3.32, 0.94, 10)
    # Shallow cast bell with a single psionic visor.
    rod(body, black, (0, 7.01, 1.18), (0, 8.12, 1.18), 2.19)
    rod(body, cream, (0, 8.05, 1.18), (0, 8.76, 1.18), 3.09, 0.81, 12)
    rod(body, black, (0, 8.72, 1.18), (0, 9.72, 1.18), 2.52, 0.97, 12)
    box(body, pulse, 0, 9.23, 3.61, 3.88, 0.71, 0.42)
    rod(body, cream, (0, 9.67, 1.18), (0, 11.19, 1.18), 2.53, 0.78, 12)
    rod(body, cream, (0, 11.18, 1.18), (0, 11.99, 1.18), 1.98, 0.43, 12)
    rod(body, tan, (0, 11.92, 1.18), (0, 12.38, 1.18), 0.69, 0.84)
    for s in sides:
        x = s * (7.48 if large else 5.78)
        w = 6.81 if large else 4.41
        if role == "husher" and s == -1:
            rod(body, black, (x, 1.67, 0), (x, 6.41, 0), 1.48)
            box(body, cream, x, 5.61, 0, 3.91, 2.84, 4.16, 0.75)
            box(body, team, x, 7.06, 0, 2.86, 0.47, 3.21)
            continue
        box(body, black, x, 5.83, 0, w, 4.61, 6.33, 0.74)
        box(body, tan, x, 4.21, 0, w + 0.13, 0.55, 6.45)
        box(body, sand, x, 6.61, 0, w, 4.21, 6.78, 0.73)
        rod(
            body,
            cream,
            (x + s * 0.4 * w, 4.32, 2.93),
            (x + s * 0.29 * w, 9.69, 2.17),
            0.72,
            0.79,
            5,
        )
        box(body, cream, x + s * 0.3 * w, 9.51, 0, 0.97, 0.71, 5.53)
        rod(
            body,
            cream,
            (x + s * w * 0.46, 4.22, -2.91),
            (x + s * w * 0.3, 9.51, -2.31),
            0.61,
            0.78,
            5,
        )
        if large:
            box(body, sand, x + s * 3.25, 5.43, 0, 3.32, 4.41, 5.41, 0.81)
            box(body, tan, x + s * 3.25, 3.38, 0, 3.62, 0.52, 5.71)
        box(body, team, x, 8.87, 0, w * 0.67, 0.67, 4.93)
        for j in sides:
            rod(
                body,
                tan,
                (x + j * w * 0.37, 5.29, 3.26),
                (x + j * w * 0.25, 8.74, 2.71),
                0.34,
            )
        box(body, black, x, 6.33, 3.17, w * 0.53, 1.86, 0.57)
        box(body, pulse, x, 6.39, 3.51, w * 0.44, 0.54, 0.28)
        rod(body, iron, (x, 4.33, 0), (x, 1.53, 0), 1.51)


def glove(hand):
    rod(hand, black, (0, 0, -1.51), (0, 0, 4.32), 1.72, 0.88)
    rod(hand, cream, (0, 0, 0.12), (0, 0, 3.57), 1.73, 1.16)
    rod(hand, tan, (0, 0, 3.19), (0, 0, 3.92), 2.16)
    box(hand, iron, 0, 0, 4.79, 3.24, 2.51, 2.11, 0.82)
    for x in (-1, 0, 1):
        box(hand, tan, x, 0.28, 5.67, 0.79, 1.66, 0.97)


def fork(piece, x, y, z, scale):
    for s in sides:
        a = x + s * 2.33 * scale
        rod(
            piece,
            tan,
            (x + s * 0.41 * scale, y, z),
            (a, y + 1.93 * scale, z),
            0.69 * scale,
            1,
            5,
        )
        box(
            piece,
            tan,
            a,
            y + 4.13 * scale,
            z,
            1.38 * scale,
            5.21 * scale,
            1.41 * scale,
            0.86,
        )
        box(
            piece,
            pulse,
            a,
            y + 5.91 * scale,
            z,
            1.36 * scale,
            0.57 * scale,
            1.54 * scale,
        )
    crystal(piece, x, y + 3.81 * scale, z, 1.27 * scale)


def husher(body, gun):
    # Hand-held, forward-facing tuning fork.
    rod(gun, brass, (0, 0, 5.16), (0, 0, 7.98), 0.77)
    for s in sides:
        rod(gun, tan, (0, 0, 7.78), (0, s * 1.91, 9.46), 0.76, 1, 6)
        box(gun, tan, 0, s * 1.91, 12.43, 1.82, 1.21, 6.68)
        box(gun, pulse, 0, s * 1.91, 15.29, 1.97, 1.33, 0.54)
    rod(gun, pulse, (0, 0, 8.09), (0, 0, 15.49), 0.44, 0.74)
    child(gun, "flare", 0, 0, 15.97)


def open_palm(piece, s):
    rod(piece, black, (0, 0, -1.46), (0, 0, 5.21), 1.93)
    rod(piece, cream, (0, 0, 0.19), (0, 0, 3.96), 1.91, 1.11)
    rod(piece, tan, (0, 0, 3.76), (0, 0, 4.62), 2.24)
    box(piece, iron, 0, 0.61, 5.62, 3.64, 3.78, 2.25, 1.14)
    for j in (-1.5, -0.5, 0.5, 1.5):
        rod(
            piece,
            black,
            (j, 2.32, 5.66),
            (1.25 * j, 4.96 - abs(j) * 0.47, 4.77),
            0.48,
            0.82,
            6,
        )
        rod(piece, tan, (j, 2.32, 5.66), (1.05 * j, 2.81, 5.49), 0.48, 1, 6)
    rod(piece, iron, (-s * 1.44, 0, 5.64), (-s * 2.87, 1.81, 6.53), 0.66, 0.71, 6)
    rod(piece, tan, (0, 0.61, 6.59), (0, 0.61, 7.01), 1.37, 0.87)
    rod(piece, pulse, (0, 0.61, 7.01), (0, 0.61, 7.33), 0.94, 0.83)


def mantle(body, gun):
    halo = child(body, "halo", 0, 10.79, -6.25)
    ring(halo, tan, 7.33, 0, 1.31, 20)
    ring(halo, pulse, 6.11, 0.11, 0.32, 20)
    for j in range(8):
        a = j * pi / 4
        rod(
            halo,
            cream,
            (6.44 * cos(a), 6.44 * sin(a), 0),
            (8.72 * cos(a), 8.72 * sin(a), 0),
            0.88,
            0.59,
            5,
        )
        rod(
            halo,
            pulse,
            (7.44 * cos(a), 7.44 * sin(a), 1.16),
            (7.44 * cos(a), 7.44 * sin(a), 1.55),
            0.59,
        )
    child(gun, "flare", 0, 0.61, 7.46)


def augur(body, gun):
    # Raised staff and three orbiting chimes.
    rod(gun, brass, (0, -10.43, 5.21), (0, 10.51, 5.21), 0.56)
    for y in (-9.58, -3.73, 2.41, 7.41):
        rod(gun, tan, (0, y, 5.21), (0, y + 0.84, 5.21), 0.91)
    fork(gun, 0, 9.95, 5.21, 1.17)
    child(gun, "flare", 0, 14.41, 6.84)
    bells = child(body, "bells", -6.21, 11.84, 7.74)
    for j in range(3):
        a = 2 * pi * j / 3 - 0.13
        x, z = 3.49 * cos(a), 3.49 * sin(a)
        rod(bells, tan, (x, -1.63, z), (x, -0.76, z), 2.01, 0.65, 10)
        rod(bells, brass, (x, -0.76, z), (x, 1.13, z), 1.32, 0.77, 10)
        rod(bells, tan, (x, 1.13, z), (x, 1.69, z), 1.02, 0.39, 10)
        rod(bells, pulse, (x, -0.71, z), (x, -0.28, z), 1.39, 0.96, 10)
        crystal(bells, x, -1.99, z, 0.57)


def psion(role, scale):
    large = role == "mantle"
    base = lib.PieceMesh("base")
    legs(base, not large)
    body = child(base, "torso", 0, 11.5, 0)
    cassock(base, body, role)
    x = 7.48 if large else 5.78
    hand = child(body, "tool", -x, 1.51, 0)
    gun = child(body, "gun", x, 1.51, 0)
    if large:
        open_palm(hand, -1)
        open_palm(gun, 1)
    else:
        glove(gun)
        if role == "augur":
            open_palm(hand, -1)
        else:
            glove(hand)
    child(hand, "nano", 0, 0, 6.51)
    if large:
        mantle(body, gun)
    elif role == "augur":
        augur(body, gun)
    else:
        husher(body, gun)
    return base.scale_uniform(scale)


if __name__ == "__main__":
    for role, scale, radius, height, tier in [
        ("husher", 0.85, 15, 20, 1),
        ("mantle", 1.28, 22, 40, 2),
        ("augur", 1.29, 22, 40, 2),
    ]:
        export("zzz_votive_" + role, psion(role, scale), radius, height, tier)
    sheet("psions")
