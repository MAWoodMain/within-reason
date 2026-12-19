"""Articulated Dust Column meshes. Coordinates in elmos, +Y up and +Z forward."""

from math import sin, cos, pi
import numpy as np
import s3o_lib as lib

palette = "242325 454440 93958c c18d4d e1b972 9f4a26 626337 dcdcdc f6e4bd 214050 ad3624 ffc14d a76544 5b3525 34392a 14181b 915737 6f9997 665846 392c2a ccb699 242423 7d6745 86612f".split()
(
    rub,
    iron,
    steel,
    sand,
    tan,
    rust,
    olive,
    team,
    cream,
    glass,
    red,
    lamp,
    skin,
    wood,
    fatigue,
    black,
    leather,
    sky,
    khaki,
    hair,
    wrap,
    tread,
    camo,
    brass,
) = range(len(palette))
sides = (-1, 1)
tex = np.zeros((128, len(palette) * 128, 4), np.uint8)
rng = np.random.default_rng(21)
y, x = np.indices((128, 128))
for i, c in enumerate(palette):
    tile = tex[:, 128 * i : 128 * i + 128]
    noise = rng.normal(0, 5, (128, 128))
    if i in (olive, sand, rust, tan, iron, steel, camo, cream):
        edge = np.minimum.reduce([x, y, 127 - x, 127 - y])
        noise += np.where(edge < 6, -35, np.where(edge < 9, 22, 0))
        noise += rng.normal(0, 5, (16, 16)).repeat(8, 0).repeat(8, 1)
        for _ in range(75):
            a, b = rng.integers(0, 124, 2)
            noise[a : a + 2, b : b + rng.integers(2, 14)] -= rng.uniform(15, 65)
        for a in (13, 114):
            for b in (13, 114):
                dist = (x - a) ** 2 + (y - b) ** 2
                noise[dist < 16] -= 70
                noise[dist < 6] += 95
    if i == glass:
        noise += np.where((x + y) % 100 < 19, 46, 0) + y * 0.35
    if i == wrap:
        noise -= ((x + y) % 20 < 5) * 68 + ((x - y) % 20 < 5) * 58
    if i == leather:
        noise += 10 * np.sin(0.15 * x + 0.05 * y)
    if i == tread:
        noise -= np.where((x + abs(y - 64) * 0.67) % 22 < 7, 18, 0)
    if i == camo:
        noise += np.where(
            np.sin(x * 0.13) + np.sin(y * 0.1) + np.cos(0.16 * (x + y)) > 0.6, 32, -24
        )
    tile[:, :, :3] = np.clip(
        (np.array(list(bytes.fromhex(c))) + noise[:, :, None])
        * (1 if i in (team, lamp) else 0.67),
        0,
        255,
    )
    tile[:, :, 3] = 255 if i == team else 0
spec = np.zeros_like(tex)
spec[:, :, 3] = 255
for c in (glass, steel, iron, brass):
    spec[:, 128 * c : 128 * c + 128, 1] = 65
spec[:, 128 * lamp : 128 * lamp + 128, 0] = 68


def uv(c):
    return ((c + 0.025) / len(palette), 0.025, (c + 0.975) / len(palette), 0.975)


def child(p, n, *pos):
    q = lib.PieceMesh(n, pos)
    p.children.append(q)
    return q


def box(p, c, x, y, z, w, h, d, t=1):
    p.add_tapered_box(
        x - w / 2,
        x + w / 2,
        z - d / 2,
        z + d / 2,
        y - h / 2,
        x - w * t / 2,
        x + w * t / 2,
        z - d * t / 2,
        z + d * t / 2,
        y + h / 2,
        uv(c),
    )


def rod(p, c, a, b, r, t=1, n=8):
    p.add_limb(a, b, r, r * t, n, uv(c))


def oval(p, c, x, y, z, w, h, d, n=8):
    p.add_ellipsoid(w, h, d, (x, y, z), 4, n, uv(c))


def panel(p, c, pts, hint):
    p.add_quad(*pts, uv(c), hint)


def shell(p, c, layers, bevel=0.25):
    # Clipped corners with independently swept planes at each station.
    def ring(y, w, z0, z1):
        a = min(w * bevel, (z1 - z0) * 0.32)
        return [
            (x, y, z)
            for x, z in [
                (-w + a, z0),
                (w - a, z0),
                (w, z0 + a),
                (w, z1 - a),
                (w - a, z1),
                (-w + a, z1),
                (-w, z1 - a),
                (-w, z0 + a),
            ]
        ]

    rings = [ring(*a) for a in layers]
    for lo, hi in zip(rings, rings[1:]):
        for i in range(8):
            a, b = lo[i - 1], lo[i]
            panel(p, c, [a, b, hi[i], hi[i - 1]], (b[2] - a[2], 0, a[0] - b[0]))
    for r, s in zip((rings[0], rings[-1]), sides):
        u, v, U, V = uv(c)
        for i in range(1, 7):
            p.add_tri(r[0], r[i], r[i + 1], (u, v), (U, v), (U, V), (0, s, 0))


def head(p, style, h=5.95):
    # cheek, brow, nose, ear, beard and a wound scarf
    oval(p, skin, 0, h, 0.28, 1.25, 1.65, 1.3)
    oval(p, hair, 0, h - 0.69, 0.74, 1.07, 0.89, 0.91)
    rod(p, skin, (0, h + 0.3, 1.39), (0, h - 0.31, 1.69), 0.15, 1.7, 5)
    for s in sides:
        oval(p, skin, s * 1.17, h, 0.17, 0.23, 0.42, 0.3, 5)
        box(p, black, 0.53 * s, h + 0.12, 1.44, 0.48, 0.16, 0.12)
        rod(p, hair, (s * 0.18, h + 0.31, 1.51), (s * 0.93, h + 0.44, 1.25), 0.13)
    if style == 5:
        oval(p, fatigue, 0, h + 0.42, -0.38, 1.69, 1.87, 1.48)
        oval(p, olive, 0, h + 1.28, 0.47, 1.63, 0.78, 1.64)
    elif style in (2, 6):
        oval(p, olive if style == 2 else hair, 0, h + 1.08, 0.25, 1.6, 0.98, 1.65)
        oval(p, iron, 0, h + 0.76, 0.56, 1.72, 0.25, 1.77)
    else:
        col = [wrap, cream, olive, red, black][style]
        oval(p, col, 0, h + 1, 0.22, 1.55, 1.07, 1.64)
        for j in range(3):
            rod(
                p,
                col,
                (-0.019, h + 0.58 + j * 0.36, 0.19),
                (0.019, h + 1.01 + j * 0.36, 0.19),
                1.62 - j * 0.1,
                0.98,
                10,
            )
        rod(
            p,
            team if style == 4 else wood,
            (0, h + 0.92, 0.18),
            (0, h + 1.14, 0.18),
            1.58,
        )
        rod(p, col, (-1, h + 0.82, -0.24), (-1.61, h - 2.86, -1.49), 0.65, 0.59)
    if style in (1, 4, 5):
        oval(p, fatigue if style == 5 else team, 0, h - 0.89, 0.75, 1.4, 0.88, 1.14)
    oval(p, team, 0, h - 1.61, 0.18, 1.79, 0.77, 1.57)


def soldier(p, j, k):
    mob = k == 3
    style = [0, 1, 2, 3, 4, 5, 6][j] if mob else k
    coat = [tan, khaki, olive, rust, iron, camo, cream][style] if k != 4 else rust
    pants = khaki if style in (0, 4, 6) else fatigue
    shell(
        p,
        coat,
        [
            (-0.65, 2, -1.31, 1.19),
            (1.45, 1.59, -1.32, 1.1),
            (3.95, 2.11, -1.16, 1.63),
            (4.66, 1.47, -0.86, 1.24),
        ],
    )
    shell(p, wood, [(0.1, 1.99, -1.4, 1.27), (0.78, 1.9, -1.38, 1.26)])
    box(p, brass, 0, 0.42, 1.32, 0.85, 0.51, 0.22)
    head(p, style)
    for s in sides:
        rod(p, leather, (s * 1.49, 4.45, 0.28), (s * 1.22, 0.55, 1.16), 0.29)
        box(p, wood, s * 1.34, 1.18, 1.34, 1.02, 1.28, 0.72)
        box(p, leather, s * 1.34, 1.62, 1.69, 1.08, 0.48, 0.14)
        leg = child(p, "thigh%d%s" % (j, "l" if s < 0 else "r"), s * 0.91, -0.18, 0)
        rod(leg, pants, (0, 0.21, 0), (0.28 * s, -3.29, 0.53), 1.04, 0.8, 7)
        box(leg, khaki, s * 0.92, -1.55, 0.1, 0.53, 1.43, 1.25)
        shin = child(leg, "knee%d%s" % (j, "l" if s < 0 else "r"), 0.28 * s, -3, 0.51)
        rod(shin, pants, (0, 0.1, 0), (s * 0.27, -2.85, -0.66), 0.82, 0.77, 7)
        oval(shin, leather, 0, 0, 0.53, 0.66, 0.72, 0.29, 6)
        rod(shin, wood, (s * 0.23, -2, -0.57), (s * 0.31, -3.53, -0.7), 0.79, 0.88)
        box(shin, wood, s * 0.31, -3.41, -0.16, 1.46, 1.08, 2.71, 0.82)
        box(shin, black, s * 0.31, -3.93, -0.16, 1.55, 0.32, 2.77)
    if k == 0:
        box(p, leather, 0, 2.03, -1.89, 3.64, 4.18, 2.46, 0.85)
        rod(p, olive, (-2.68, 4, -2.19), (2.68, 4, -2.19), 0.9)
        for s in sides:
            box(p, wood, s * 1.18, 2.09, -2.31, 0.4, 5.5, 1.72)
    elif k == 2:
        for s in sides:
            rod(p, olive, (s, -0.32, -2), (s, 5.44, -1.6), 0.7)
    elif k == 4:
        # High-contrast vest and trailing headscarf distinguish the runner at map zoom.
        box(p, wood, 0, 2.21, -1.65, 3.61, 4.08, 1.79, 0.86)
        for x in (-1.24, 1.24):
            rod(p, team, (x, 4.54, 0.6), (x, 1.43, 1.68), 0.33)
            box(p, team, x, 2.23, -2.43, 0.49, 3.95, 0.45)
        rod(p, red, (-0.87, 5.6, -1.16), (-2.11, 4.8, -4.87), 0.69, 0.46)
        rod(p, team, (-0.87, 5.6, -1.16), (-0.85, 4.3, -5.23), 0.73, 0.44)
        for a in range(-2, 3):
            rod(p, red, (a * 0.72, 0.84, 1.46), (a * 0.72, 3.34, 1.55), 0.35)
        box(p, iron, 0, 1.97, 1.85, 3.8, 0.66, 0.28)
        box(p, brass, 0, 2.04, 2, 0.86, 1, 0.22)
    elif k == 5:
        rod(p, olive, (0, 0.5, -1.86), (0, 4, -2), 1.34)
    g = child(p, "barrel" if not mob or j == 0 else "arm%d" % j, 0, 3.82, 0.5)
    for s in sides:
        elbow = (s * 2.46, -1.58, 0.68)
        hand = (s * 1.62, -1.04, 2.6)
        if k in (1, 2, 5):
            hand = (0.92, -0.52 if k != 2 else 0.27, 1.61 if s == 1 else 4.19)
        if mob:
            hand = (s * 2.65, 1.25 + (j + s) % 3, 1.96)
            elbow = (s * 3.19, 0.32, 0.69)
        if k == 0:
            hand = (1.51, -2, 2.28) if s == 1 else (0.14, 0.03, 2.29)
        if k == 4:
            hand = (s * 2.15, -2.9, 1.62)
        arm = child(p, "offhand", 0, 3.82, 0.5) if k == 4 and s < 0 else g
        rod(arm, coat, (s * 1.8, 0.04, -0.29), elbow, 0.9, 0.81, 7)
        rod(arm, skin, elbow, hand, 0.66, 0.74, 7)
        oval(arm, leather if k == 0 else skin, *hand, 0.59, 0.61, 0.61, 6)
        if mob and s == 1 and j:
            dx, dy, dz = hand
            rod(
                g,
                wood if j % 2 else iron,
                hand,
                (dx + 1, dy + 3.62, dz - 0.11),
                0.24,
                1.6,
            )
            if j % 2 == 0:
                box(g, steel, dx + 0.91, dy + 3.55, dz, 2.26, 0.93, 0.7)
    if mob and not j:
        rod(g, wood, (2.62, -4, 2), (2.62, 12, 2), 0.24)
        flag = child(g, "banner", 2.62, 12, 2)
        for i in range(4):
            for s in sides:
                panel(
                    flag,
                    team,
                    [
                        (a * 2, y, -a * 0.7 + sin(a * 1.6) * 0.87)
                        for a, y in [(i, 0), (i + 1, -0.23), (i + 1, -5), (i, -4.81)]
                    ],
                    (0, 0, s),
                )
        for a in range(1, 4):
            for y in (-1.65, -3.24):
                rod(
                    flag,
                    cream,
                    ((a - 1) * 2, y, -(a - 1) * 0.7 + sin((a - 1) * 1.6) * 0.87),
                    (a * 2, y, -a * 0.7 + sin(a * 1.6) * 0.87),
                    0.19,
                )
    if k == 0:
        rod(g, wood, (-0.67, 1.73, 2.33), (4, -5.98, 2.31), 0.24)
        rod(g, wood, (3.7, -5.55, 2.32), (5, -7.8, 2.31), 0.23)
        rod(g, steel, (4.6, -7.1, 2.31), (5.3, -8.3, 2.31), 0.32)
        for s in sides:
            panel(
                g,
                steel,
                [
                    (4.95, -7.8, 1.06),
                    (4.95, -7.8, 3.56),
                    (6.25, -10.04, 3.47),
                    (6.25, -10.04, 1.15),
                ],
                (s, s, 0),
            )
            panel(
                g,
                iron,
                [
                    (6.25, -10.04, 1.15),
                    (6.25, -10.04, 3.47),
                    (6.65, -10.65, 2.65),
                    (6.65, -10.65, 1.97),
                ],
                (s, s, 0),
            )
    if k == 2:
        rod(g, olive, (1.48, 0.61, -4.8), (1.48, 0.61, 6.45), 0.72)
        rod(g, iron, (1.48, 0.61, -3.62), (1.48, 0.61, -5.56), 0.76, 1.59)
        rod(g, sand, (1.48, 0.61, 6), (1.48, 0.61, 7.49), 0.59, 1.56)
        rod(g, olive, (1.48, 0.61, 7.49), (1.48, 0.61, 10), 0.94, 0.04)
        box(g, iron, 1.48, 0.02, 2.31, 0.66, 2.65, 0.81)
    if k in (1, 5):
        box(g, wood, 0.9, -0.26, 0.46, 0.91, 1.15, 3.28, 0.84)
        box(g, iron, 0.9, -0.2, 3, 0.91, 1.01, 4.1)
        rod(g, black, (0.9, 0, 3), (0.9, 0, 12 if k == 5 else 8), 0.26)
        rod(g, leather, (0.9, 0.04, 3.65), (0.9, 0.04, 5.8), 0.49)
        rod(g, iron, (0.9, -0.14, 2.57), (0.9, -2.29, 3.53), 0.54, 0.88, 5)
        if k == 5:
            rod(g, iron, (0.9, 0.87, 1.2), (0.9, 0.87, 5), 0.45)
            rod(g, black, (0.9, 0, 10), (0.9, 0, 12), 0.5)
            box(g, black, 0.9, 0.4, 3, 0.47, 0.89, 1.31)
        else:
            box(g, iron, 0.9, 0.35, 7, 0.27, 0.86, 0.29)
    if j == 0:
        child(g, "flare", 1, 0.25, [3, 8, 10, 3, 2, 12][k])


def infantry(k, b):
    # Each marcher owns both knees and independent shoulders.
    t = child(b, "turret", 0, 7.29, 0)
    for j, (x, z) in enumerate(
        [(0, 0), (-6, -5), (7, -4), (8, 5), (-8, 4), (-1, -11), (6, -12)]
        if k == 3
        else [(0, 0)]
    ):
        soldier(child(t, "body%d" % j, x, 0, z), j, k)


def wheels(b, tracked, axles, w, r, paint):
    for s in sides:
        x = w * s
        for i, z in enumerate(axles):
            wheel = child(
                b,
                "wheel%d%s" % (i, "l" if s < 0 else "r"),
                x,
                r + (0.69 if tracked else 0),
                z,
            )

            def disc(c, a, b, size, t=1, n=12):
                rod(wheel, c, (s * a, 0, 0), (s * b, 0, 0), size * r, t, n)

            disc(rub if tracked else tread, -2.13, 2.13, 1)
            disc(rub, 2.13, 2.55, 1, 0.88)
            disc(steel, 2.54, 2.69, 0.72 if tracked else 0.61)
            disc(paint, 2.69, 2.82, 0.6 if tracked else 0.48)
            disc(iron, 2.82, 3, 0.25, 1, 6)
            for j in range(5):
                t = j * 2 * pi / 5
                box(
                    wheel,
                    black,
                    s * 2.87,
                    r * 0.37 * cos(t),
                    r * 0.37 * sin(t),
                    0.18,
                    0.42,
                    0.42,
                )
            if not tracked:
                for j in range(14):
                    t = j * 2 * pi / 14
                    wheel.add_box(
                        -2.33,
                        2.33,
                        r - 0.2,
                        r + 0.23,
                        -0.57,
                        0.57,
                        uv(iron if j % 7 == 0 else rub),
                        transform=lambda v: lib._rot_x(v, t),
                    )
        if tracked:
            end = axles[-1]
            for y in (0.41, 2 * r + 1):
                box(b, tread, x, y, 0, 5.28, 0.76, end * 2 + 2.4)
            for sign in sides:
                for j in range(-3, 4):
                    t = sign * j * 0.455
                    b.add_box(
                        -2.69,
                        2.69,
                        -0.87,
                        0.87,
                        -0.4,
                        0.4,
                        uv(rub),
                        transform=lambda v: (
                            x + v[0],
                            r + 0.69 + lib._rot_x(v, t)[1] - sin(t) * (r + 0.4) * sign,
                            sign * (end + (r + 0.4) * cos(t)) + lib._rot_x(v, t)[2],
                        ),
                    )
            for j in range(-5, 6):
                box(b, iron, x, 2 * r + 1.35, j * 2.5, 5.44, 0.36, 1.34)


def antenna(b, x, y, z):
    post = child(b, "whip", x, y, z)
    rod(post, iron, (0, 0, 0), (0, 12, -2.51), 0.21, 0.49, 5)
    rod(post, steel, (0, 0, 0), (0, 2, 0), 0.43)
    for i in range(2):
        for s in sides:
            panel(
                post,
                team,
                (
                    [(0, 11.9, -2.5), (0, 9.2, -2), (0.6, 8.7, -5), (0.6, 11.4, -5.5)]
                    if i == 0
                    else [(0.6, 11.4, -5.5), (0.6, 8.7, -5), (0, 9.6, -8), (0, 11, -8)]
                ),
                (s, 0, 0),
            )


def armor(b, k):
    heavy = k == 9
    w = 12.4 if heavy else 10.45
    paint = {7: olive, 8: sand, 9: rust}[k]
    wheels(b, True, [-12, -6, 0, 6, 12], w, 2.94, paint)
    shell(b, iron, [(2, w - 3, -14, 13), (7, w, -16, 17)])
    shell(
        b,
        paint,
        [
            (6, w, -16, 17),
            (8.6, w + 0.34, -16, 16.8),
            (11.9 if heavy else 10.4, w - 2, -14, 10),
        ],
    )
    for s in sides:
        x = s * w
        box(b, paint, x, 8.05, 0, 6, 0.85, 33)
        for i in range(-2, 3):
            z = i * 5.76
            box(
                b,
                paint if i != 1 else team,
                x + s * 2.94,
                7.12,
                z,
                1.06,
                3.79,
                5.37,
                0.88,
            )
            box(b, steel, x + s * 3.55, 8.36, z, 0.26, 0.61, 3.44)
        box(b, black, x * 0.67, 9.15, 16, 3, 1.8, 1)
        rod(b, lamp, (x * 0.67, 9.27, 16), (x * 0.67, 9.27, 16.7), 0.66)
        rod(b, wood, (x * 0.64, 8, -16), (x * 0.64, 12, -16), 1.41)
        for i in range(5):
            box(b, iron, s * 3.1, 12 if heavy else 10.45, -13 + i * 0.96, 5, 0.4, 0.46)
        if heavy:
            for j in range(3):
                box(b, camo if j % 2 else tan, x, 10.46, 7.6 * j - 8, 5.7, 4.3, 7, 0.75)
            box(b, iron, s * 6, 6, 17.5, 11, 6.8, 1.24, 0.79)
            for a in range(4):
                box(b, steel, s * (2 + a * 2.55), 3.6, 18.1, 1.38, 2.53, 1.1)
    antenna(b, -w + 2, 10, -12)
    rod(b, iron, (0, 10, 0), (0, 13 if heavy else 11.6, 0), 7)
    h = 16 if heavy else 14
    t = child(b, "turret", 0, h, 0)
    g = child(t, "barrel", 0, 0, 3)
    if k == 7:
        shell(t, olive, [(-3, 8, -7, 6), (2, 6, -7, 4)])
        box(t, team, 0, 2, -3, 10, 0.55, 5)
        for s in sides:
            box(t, khaki, 7 * s, 0, -4, 4, 5, 7)
            box(t, team, 7 * s, 0, -6, 4.2, 5.2, 1.34)
            rod(t, steel, (7 * s, 0, 0), (7 * s, 0, 4), 2)
            for a in sides:
                x, y = 5.4 * s, 2.35 * a
                rod(g, iron, (x, y, -5), (x, y, 16), 1.02, 0.65)
                rod(g, steel, (x, y, 12.7), (x, y, 16), 0.93)
                rod(g, black, (x, y, 15.9), (x, y, 16.2), 0.62)
                for z in range(2, 9, 2):
                    rod(g, rub, (x, y, z), (x, y, z + 0.82), 1.1)
                box(g, olive, x, y, -2, 3.4, 3.7, 7)
                child(g, "muzzle%d" % ((s + 1) + (a + 1) // 2), x, y, 16)
        child(g, "flare", 5.4, 2.35, 16)
    else:
        u = 10 if heavy else 8.2
        shell(
            t,
            paint,
            [(-3.65, u - 1, -10, 6), (-1.75, u, -10, 8), (2.92, u - 2.2, -8, 4)],
        )
        rod(t, iron, (-2.6, 2.9, -3), (-2.6, 3.84, -3), 2.9)
        rod(t, paint, (-2.6, 3.82, -3), (-2.6, 4.13, -3), 2.5)
        box(t, glass, 2, 3.28, 1, 3, 1, 1.74)
        for s in sides:
            box(t, team, s * (u - 0.5), 0, -2, 1.11, 3.3, 8, 0.89)
            box(t, leather, s * (u - 1), 0, -8.46, 3.53, 4, 5, 0.89)
            for j in (0, 1, 2):
                rod(
                    t,
                    iron,
                    (s * (u - 1), -0.8, j * 1.45),
                    (s * (u + 1), 1.62, j * 1.45 + 1),
                    0.65,
                )
        rod(t, olive, (-6, 1, -10), (6, 1, -10), 2.1)
        for s in sides:
            rod(t, wood, (s * 3, 1, -10), (s * 3.56, 1, -10), 2.22)
        size = 1.57 if heavy else 1.04
        box(g, iron, 0, 0, 3, 6, 5, 5, 0.8)
        rod(g, iron, (0, 0, 3), (0, 0, 22), size * 1.22, 0.72)
        rod(g, paint, (0, 0, 6), (0, 0, 13), size * 1.45, 0.89)
        rod(g, team, (0, 0, 11), (0, 0, 12), size * 1.47)
        rod(g, steel, (0, 0, 19), (0, 0, 22), size * 1.24)
        rod(g, black, (0, 0, 22), (0, 0, 22.2), size * 0.81)
        if heavy:
            for z in [19.6, 21]:
                box(g, black, 0, 0, z, 4, 0.93, 0.66)
        child(g, "flare", 0, 0, 22.25)


def cab(b, paint, L, w, buggy, tractor):
    z = L - (6 if tractor else 9)
    roof = 16 if buggy else 19 if tractor else 17.5
    W = w - 1.24
    if not buggy:
        box(b, paint, 0, 9, z, 2 * w, 4.63, 11, 0.95)
        box(b, glass, 0, 10 + (roof - 10) / 2, z, 2 * W, roof - 10, 10, 0.78)
        box(b, paint, 0, roof, z, 1.76 * W, 0.86, 9.47, 0.92)
        for s in sides:
            box(b, paint, s * (w - 0.48), 8, z, 0.72, 6, 9.25)
            box(b, team, s * w, 9, z, 0.45, 1.63, 9)
            box(b, iron, s * w, 10.31, z - 2.84, 0.64, 0.55, 1.95)
            box(b, steel, s * (w + 0.33), 4, z, 2, 0.65, 10)
            rod(b, iron, (s * W, 12, z + 4), (s * (w + 1.2), 13, z + 4), 0.24)
            box(b, iron, s * (w + 1.2), 13, z + 4, 1, 2, 0.72)
        rod(b, iron, (0, 10, z + 5.27), (0, roof, z + 4.1), 0.24)
    else:
        for s in sides:
            box(b, wood, s * 3, 10, z - 1, 5, 6, 2)
            rod(b, iron, (s * W, 10, z - 13), (s * W * 0.8, roof, z - 4), 0.48)
            rod(b, team, (s * W * 0.8, roof, z - 4), (s * W * 0.8, roof, z + 4), 0.51)
            rod(b, iron, (s * W, 10, z - 5), (-s * W * 0.8, roof, z - 4), 0.38)
            rod(b, iron, (s * W, 10, z + s * 5), (s * W, 6, z - s * 5), 0.4)
        rod(b, olive, (3, 8, z), (3, 13, z), 1.87)
        oval(b, skin, 3, 14, z, 1.44, 1.62, 1.38)
        oval(b, team, 3, 14.81, z, 1.59, 0.94, 1.62)
        rod(b, iron, (-W * 0.8, roof, z + 4), (W * 0.8, roof, z + 4), 0.4)
    for s in sides:
        for a in sides:
            rod(b, paint, (s * W, 10, z + a * 5), (s * W * 0.8, roof, z + a * 4), 0.55)
    if not tractor:
        box(b, paint, 0, 9, L - 2, 2 * w - 1, 3, 5, 0.89)
        for i in range(-2, 3):
            box(b, iron, i * 1.06, 10.58, L - 2, 0.5, 0.22, 2.8)


def truck(b, k):
    long = k in (11, 12)
    buggy = k == 10
    tractor = k == 13
    L = 21 if long else 15
    w = 8 if buggy else 9.53
    paint = {6: cream, 10: rust, 11: olive, 12: tan, 13: olive}[k]
    axles = [-15, -6, 7, 15] if k == 11 else [-15, -6, 14] if long else [-10, 10]
    wheels(b, False, axles, w, 5.42 if tractor else 4.51, paint)
    shell(b, iron, [(3, w - 2, -L, L), (6, w, -L, L)])
    shell(b, paint, [(5, w, -L, L), (8.65, w - 0.5, -L, L - 1)])
    cab(b, paint, L, w, buggy, tractor)
    for s in sides:
        x = s * w
        for z in axles:
            box(b, paint, x, 11 if tractor else 9.55, z, 5.39, 1.29, 10.2, 0.86)
        box(b, red, x * 0.7, 6, -L, 3, 1, 0.62)
        box(b, black, x * 0.68, 7.8, L, 4, 2.75, 0.62)
        for j in (-1, 1):
            rod(b, lamp, (x * 0.68 + j, 7.9, L), (x * 0.68 + j, 7.9, L + 0.7), 0.78)
        if not buggy:
            box(b, paint, x * 0.92, 10, -L / 2 - 1, 1.26, 4, L - 2)
            box(b, team, x * 0.99, 10, -L / 2 - 1, 0.61, 1.53, L - 2)
            for z in range(-L + 1, -2, 5):
                box(b, iron, x, 10, z, 0.71, 4.4, 0.66)
        if long or tractor:
            rod(b, iron, (x, 10, 0), (x, 20, -0.8), 0.68)
            rod(b, black, (x, 20, -0.8), (x, 21, -1.52), 0.65)
    box(b, iron, 0, 7, L, 9, 3, 0.74)
    for i in range(-3, 4):
        box(b, steel, i * 1.17, 7, L + 0.46, 0.46, 2.56, 0.45)
    box(b, steel, 0, 4.22, L, 2 * w + 1, 1.36, 2)
    box(b, iron, 0, 5, -L, 2 * w, 0.8, 1.65)
    antenna(b, -w, 10, -L + 2)
    if k == 12:
        # Civilian timber cargo rails and a tarpaulin over the centre load.
        for s in sides:
            for j in range(3):
                box(b, leather, s * 8.9, 12 + j * 1.78, -10, 1, 1.52, 20)
            for z in (-19, -12, -5):
                box(b, wood, s * 9.5, 14, z, 0.65, 7, 1)
        for i in (-1, 0, 1):
            rod(b, red, (5 * i, 13, -21), (5 * i, 13, -1), 2.52)
            for z in (-20, -4):
                rod(b, iron, (5 * i, 13, z), (5 * i, 13, z + 1), 2.72)
        shell(b, khaki, [(15, 8, -19, -2), (18, 7, -18, -3), (20, 4, -17, -4)])
        for z in (-8, -15):
            rod(b, wood, (-8, 18, z), (8, 18, z), 0.46)
        return
    if tractor:
        for s in sides:
            rod(b, olive, (s * 4, 14, -16), (s * 4, 14, 0.3), 4.12, 1, 12)
            for z in (-12, -8):
                rod(b, team, (s * 4, 14, z), (s * 4, 14, z + 1.32), 4.25)
            rod(b, iron, (s * 4, 18, -10), (s * 4, 20, -10), 1.39)
            rod(b, red, (s * 4, 20, -10), (s * 4, 20.62, -10), 1.79)
            rod(b, black, (s * 4, 19, -10), (s * 2, 22, -5), 0.56)
            box(b, olive, s * 10, 11, -10, 5.24, 1.7, 13)
            for j in range(3):
                box(b, iron, s * 9, 13.13 + 1.5 * j, 9, 1, 0.42, 9.6)
            for z in (-15, -4):
                rod(b, lamp, (s * 4, 14, z), (s * 4, 14, z + 1.7), 4.36)
            rod(b, steel, (s * 4, 14, -16.2), (s * 4, 14, -17.21), 1.45)
            rod(b, iron, (s * 4, 14, -17), (0, 11, -18), 0.73)
    if k == 6:
        box(b, cream, 0, 10, -14.67, 17, 4, 1)
        rod(b, rub, (8, 10, -9), (5.41, 10, -9), 4.54)
        rod(b, iron, (5.41, 10, -9), (5, 10, -9), 2.64)
        for a in (-1, 1):
            box(b, olive, a * 3.3, 11, -12.6, 4, 4, 3.29)
        for a in range(-2, 3):
            rod(b, lamp, (a * 2.4, 18.71, 8), (a * 2.4, 18.71, 9), 0.91)
    z = -8 if long else -6
    h = 21 if not tractor else 22
    rod(b, iron, (0, 8, z), (0, h, z), 1.25 if k == 6 else 2.51)
    t = child(b, "turret", 0, h, z)
    g = child(t, "barrel", 0, 0, 0)
    if k == 6:
        rod(t, khaki, (0, -9, -5), (0, -3, -5), 2.12)
        oval(t, skin, 0, -1.82, -4.89, 1.54, 1.76, 1.51)
        oval(t, team, 0, -0.93, -4.91, 1.78, 0.96, 1.78)
        for s in sides:
            rod(t, olive, (s * 1.77, -3.19, -4.91), (s * 1.38, -0.92, -1.78), 0.73)
        box(g, iron, 0, 0, 1, 2.44, 2.34, 7)
        box(g, olive, -2, 0.11, 1, 2.51, 3, 3)
        rod(g, iron, (0, 0, 4), (0, 0, 15), 0.71, 0.65)
        for a in range(5, 10):
            rod(g, steel, (0, 0, a), (0, 0, a + 0.51), 0.75)
        rod(g, black, (0, 0, 13.3), (0, 0, 15), 0.72)
        child(g, "flare", 0, 0, 15)
    elif k == 11:
        box(g, iron, 0, -1, 0, 10, 2, 32)
        missile = child(g, "rocket", 0, 2.4, 0)
        rod(missile, tan, (0, 0, -14), (0, 0, 12), 4, 1, 12)
        rod(missile, red, (0, 0, 12), (0, 0, 23), 4, 0.03, 12)
        for z in (-12, -9, 8):
            rod(missile, team, (0, 0, z), (0, 0, z + 1.48), 4.11)
        for s in sides:
            box(missile, olive, s * 4, 0, -11, 6, 1, 7)
            box(missile, olive, 0, s * 4, -11, 1, 6, 7)
            box(g, olive, s * 5, -1, 0, 1, 3, 32)
        child(g, "flare", 0, 2.4, 23)
    elif buggy:
        box(g, olive, 0, 0, 0, 15, 8, 11)
        for i, x in enumerate((-4.6, 0, 4.6)):
            for j in sides:
                rod(g, iron, (x, j * 2, -6), (x, j * 2, 7), 1.93)
                rod(g, black, (x, j * 2, 7), (x, j * 2, 7.2), 1.61)
                tip = child(g, "rocket%d" % (i * 2 + (j + 1) // 2), x, j * 2, 7.2)
                rod(tip, red, (0, 0, 0), (0, 0, 3), 1.49, 0.05)
                child(g, "muzzle%d" % (i * 2 + (j + 1) // 2), x, j * 2, 10)
        child(g, "flare", 0, 0, 10)
    else:
        box(g, olive, 0, 0, 0, 6, 4, 6)
        for s in sides:
            rod(g, olive, (s * 2, -0.5, 1), (s * 2, -0.5, 10.55), 1.12)
            rod(g, brass, (s * 2, -0.5, 9.2), (s * 2, -0.5, 11.12), 1.33)
            box(g, team, s * 3.05, 0, -0.25, 0.56, 3.03, 4.25)
        rod(g, black, (0, 0, 4), (0, 0, 6.2), 1.91)
        rod(g, steel, (0, 0, 1), (0, 0, 14), 1.29)
        rod(g, lamp, (0, 0, 12), (0, 0, 15), 1.48, 1.66)
        rod(g, black, (0, 0, 15), (0, 0, 15.32), 2.32)
        for s in sides:
            rod(t, iron, (0, 0, -2), (s * 3, -5, -5), 0.73)
        child(g, "flare", 0, 0, 15)


def vehicle(k, b):
    if k in (7, 8, 9):
        armor(b, k)
    else:
        truck(b, k)
