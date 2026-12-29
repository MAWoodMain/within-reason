"""The three ringing rites. The halo spins on Z and the bells orbit on Y."""

from votive import *
from infantry import legs
from regalia import bell, fork
from vestments import chest, helm, pauldron

pulse = hair


def crystal(piece, x, y, z, r):
    rod(piece, pulse, (x, y - r * 1.42, z), (x, y, z), r * 0.08, 12, 6)
    rod(piece, pulse, (x, y, z), (x, y + r * 1.42, z), r * 0.96, 0.08, 6)


def ring(piece, color, r, z, t, n=16):
    piece.add_ring(n, r, 2*t, 1.45*t, uv_outer=uv(color), uv_inner=uv(color),
                   transform=lambda p: (p[0], p[2], z+p[1]))


def tabard(base, role):
    # Gold-edged pennant and twin tines of the Order.
    shell(
        base,
        tan,
        [(2.81, 0.12, 3.34, 3.69), (4.49, 1.72, 3.11, 3.6), (11.1, 1.39, 2.21, 2.81)],
    )
    shell(
        base,
        red,
        [(3.16, 0.11, 3.59, 3.77), (4.61, 1.47, 3.41, 3.77), (11.14, 1.21, 2.37, 3)],
    )
    for s in sides:
        rod(base, tan, (s * 0.61, 7.73, 3.44), (s * 0.61, 6.19, 3.69), 0.15, 1, 5)
        rod(base, tan, (s * 0.61, 6.19, 3.69), (0, 5.73, 3.74), 0.15, 1, 5)
        x = s * 3.52
        if s == 1 or role != "husher":
            rod(base, brass, (x, 11.32, 2.04), (x, 10.21, 3.49), 0.26)
            bell(base, x, 8.47, 3.49, 1.09)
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
    chest(body, 4.58, 3.86, 3.48)
    box(body, iron, 0, 4.32, -3.16, 5.37, 7.61, 3.51, 0.81)
    box(body, team, 0, 4.28, -4.88, 3.83, 5.26, 0.53, 0.91)
    for s in sides:
        rod(body, tan, (s * 0.93, 5.89, -5.21), (s * 0.93, 3.93, -5.21), 0.23)
        rod(body, tan, (s * 0.93, 3.93, -5.21), (0, 3.47, -5.21), 0.23)
    box(body, tan, 0, 2.99, -5.21, 0.53, 1.16, 0.42)
    rod(body, tan, (0, 6.61, 0.93), (0, 7.32, 0.93), 3.32, 0.94, 10)
    helm(body, 7.16, 1.27, 1, cream, eye=pulse)
    for s in sides:
        x = s * (7.48 if large else 5.78)
        # The augur's free hand projects bells above the smaller left shoulder.
        width = 8.6 if large else 5.5
        pauldron(body, x, 3.61, width, 7.34 if large else 6.28,
                 6.74 if large else 5.53, cream if role == "husher" else sand, pulse)
        rod(body, iron, (x, 4.33, 0), (x, 1.53, 0), 1.58)


def glove(hand):
    rod(hand, black, (0, 0, -1.51), (0, 0, 4.32), 1.72, 0.88)
    rod(hand, cream, (0, 0, 0.12), (0, 0, 3.57), 1.73, 1.16)
    rod(hand, tan, (0, 0, 3.19), (0, 0, 3.92), 2.16)
    box(hand, iron, 0, 0, 4.79, 3.24, 2.51, 2.11, 0.82)
    for x in (-1, 0, 1):
        box(hand, tan, x, 0.28, 5.67, 0.79, 1.66, 0.97)


def husher(body, gun):
    # A fork grows from the silent receiver. Nested wavefronts align with its lance.
    fork(body, 0, 6.6, -4.17, 10.11, pulse)
    crystal(body, 0, 13.14, -4.17, 1.26)
    for z, r in ((10.8, 2.1), (13.55, 1.22)):
        ring(gun, pulse, r, z, .18, 10)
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


def mantle(body, gun, hand):
    halo = child(body, "halo", 0, 10.79, -6.25)
    ring(halo, brass, 7.47, 0, 1.13, 24)
    ring(halo, tan, 8.57, 0, .28, 24)
    ring(halo, pulse, 6.11, 0.11, 0.32, 20)
    # The halo rotates as one unit. Eight vanes sweep the edge of the shield.
    for j in range(8):
        a = j * pi / 4
        rod(halo, tan, (8.33*cos(a),8.33*sin(a),0),
            (10.46*cos(a),10.46*sin(a),0), .87, .32, 5)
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
    fork(body, 0, 7.75, -4.33, 8.7, pulse)
    for piece in (gun, hand):
        ring(piece, pulse, 2.61, 7.58, .22, 12)
    child(gun, "flare", 0, 0.61, 7.46)


def augur(body, gun):
    # Raised staff and three orbiting chimes.
    rod(gun, brass, (0, -10.43, 5.21), (0, 10.51, 5.21), 0.56)
    for y in (-9.58, -3.73, 2.41, 7.41):
        rod(gun, tan, (0, y, 5.21), (0, y + 0.84, 5.21), 0.91)
    # A captured arc jumps between the contacts via the stone.
    fork(gun, 0, 9.56, 5.21, 10.56, pulse)
    crystal(gun, 0, 15.73, 5.21, 1.19)
    for side in sides:
        points = [(2.1*side,18.59,5.21), (.66*side,17.54,5.37),
                  (1.21*side,17.19,5.41), (0,15.81,5.24)]
        for start, end in zip(points, points[1:]):
            rod(gun, pulse, start, end, .21, .81, 4)
    child(gun, "flare", 0, 14.41, 6.84)
    bells = child(body, "bells", -6.21, 11.84, 7.74)
    for j in range(3):
        a = 2 * pi * j / 3 - 0.13
        x, z = 3.49 * cos(a), 3.49 * sin(a)
        bell(bells, x, -1.64, z, 2.03)
        rod(bells, pulse, (x, -.72, z), (x, -.35, z), 1.38, .95, 10)
        crystal(bells, x, -2.41, z, .67)


def psion(role, scale):
    large = role == "mantle"
    base = lib.PieceMesh("base")
    legs(base, not large, choir=True)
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
        mantle(body, gun, hand)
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
