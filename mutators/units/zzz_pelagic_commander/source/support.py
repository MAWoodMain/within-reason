"""Pelagic flight, industrial and coastal support flotillas. +Z bow, +Y up."""

from pelagic import *


def plate(p, color, corners, extrusion):
    back = [tuple(a + b for a, b in zip(v, extrusion)) for v in corners]
    faces = [corners, back]
    for i in range(len(corners)):
        faces.append([corners[i - 1], corners[i], back[i], back[i - 1]])
    p.add_convex_polyhedron([(f, uv(color)) for f in faces])


def lathe(p, x, y, z, r, stations, n=10):
    """Continuous pressure skin. Each station supplies Z, radius and incoming material."""
    for j in range(n):
        a, b = 2 * pi * j / n, 2 * pi * (j + 1) / n
        for (d, w, _), (D, W, c) in zip(stations, stations[1:]):
            panel(
                p,
                c,
                [
                    (x + r * u * cos(t), y + r * u * sin(t), z + v)
                    for t, u, v in [(a, w, d), (b, w, d), (b, W, D), (a, W, D)]
                ],
                None,
            )


def jet(p, x, y, z, r, length):
    # Recessed hot throat, compression collar, team sleeve and induction cone.
    lathe(
        p,
        x,
        y,
        z,
        r,
        [
            (0.01 * length, 0, None),
            (0.04 * length, 0.37, brass),
            (0.04 * length, 0.66, lamp),
            (0, 0.8, black),
            (0, 0.93, tan),
            (0.13 * length, 1, iron),
            (0.17 * length, 1.07, brass),
            (0.24 * length, 1.07, tan),
            (0.26 * length, 0.97, brass),
            (0.52 * length, 1, team),
            (0.57 * length, 1.03, brass),
            (0.86 * length, 1, sand),
            (length, 0.88, brass),
            (length, 0.77, tan),
            (0.88 * length, 0.67, olive),
            (0.88 * length, 0.33, black),
            (length, 0, steel),
        ],
    )
    for i in range(3):
        box(
            p,
            olive,
            x,
            y + r,
            z + (0.63 + i * 0.08) * length,
            r,
            0.16 * r,
            length * 0.05,
        )


def port(p, x, y, z, r, color=hair):
    lathe(
        p,
        x,
        y,
        z,
        r,
        [
            (-r, 0, None),
            (-r, 0.8, iron),
            (-0.35 * r, 1.03, brass),
            (0, 1.02, tan),
            (0, 0.83, brass),
            (-0.1 * r, 0.74, black),
            (0.1 * r, 0, color),
        ],
    )


def wing(p, s, y, stations):
    """Stations are span, camber, trailing and leading edges, then paint."""
    for (x, v, b, a, _), (X, V, B, A, col) in zip(stations, stations[1:]):
        plate(
            p,
            col,
            [
                (s * x, y + v, b),
                (s * X, y + V, B),
                (s * X, y + V, A),
                (s * x, y + v, a),
            ],
            (0, 0.86, 0),
        )
        rod(p, tan, (s * x, y + v + 0.4, a), (s * X, y + V + 0.4, A), 0.54, 0.78, 5)
    x, v, b, a, _ = stations[-1]
    rod(p, lamp, (s * x, y + v + 0.4, b), (s * x, y + v + 0.4, a), 0.48, 0.72, 5)


def airframe(name, span, height, length, stations, engines, rudder, tier):
    p = lib.PieceMesh("base")
    y = height * 0.42
    L = length * 0.5
    bomber = name in ("petrel", "albatross")
    R = height * (0.34 if bomber else 0.29)
    lathe(
        p,
        0,
        y,
        0,
        R,
        [
            (-L, 0, None),
            (-0.82 * L, 0.37, brass),
            (-0.49 * L, 0.78, olive),
            (-0.14 * L, 0.94, sand),
            (-0.1 * L, 0.99, tan),
            (0.23 * L, 1, sand),
            (0.31 * L, 1.03, brass),
            (0.55 * L, 1, team),
            (0.6 * L, 0.99, tan),
            (0.8 * L, 0.77, brass),
            (0.94 * L, 0.35, sand),
            (0.96 * L, 0, iron),
        ],
        12,
    )
    cast(p, "lamp", 0, y, 0.98 * L, 0.48 * R, 0.61 * R)
    oval(p, brass, 0, y + 0.57 * R, 0.36 * L, 0.77 * R, 0.86 * R, 0.34 * L, 10)
    oval(p, glass, 0, y + 0.7 * R, 0.36 * L, 0.68 * R, 0.81 * R, 0.31 * L, 10)
    rod(p, tan, (0, y + R, 0.66 * L), (0, y + 1.5 * R, 0.34 * L), 0.22)
    rod(p, tan, (0, y + 1.5 * R, 0.34 * L), (0, y + R, 0.04 * L), 0.22)
    for s in sides:
        wing(p, s, y, stations)
        for x, d, r, l in engines:
            jet(p, x * s, y, d, r, l)
        x, d = rudder
        plate(
            p,
            sand,
            [
                (s * x, y, d),
                (s * x, y, d + 0.44 * L),
                (s * (x + 2), height - 1, d + 0.13 * L),
                (s * (x + 2), height - 1, d - 0.1 * L),
            ],
            (0.73 * s, 0, 0),
        )
        box(p, team, s * (x + 2.35), height - 0.72, d + 0.02 * L, 0.8, 0.89, 0.26 * L)
        rod(
            p,
            lamp,
            (s * (x + 2.36), height - 0.25, d - 0.09 * L),
            (s * (x + 2.36), height - 0.25, d + 0.1 * L),
            0.24,
        )
        if bomber:
            for k in range(tier + 1):
                bx = s * (R + 1.6 + k * 2.9)
                lathe(
                    p,
                    bx,
                    y - 2,
                    1,
                    1.28,
                    [
                        (-6, 0, None),
                        (-6, 0.79, steel),
                        (-4, 1, olive),
                        (3, 1, cream),
                        (4, 0.93, rust),
                        (5, 0.72, cream),
                        (5.6, 0, brass),
                    ],
                    7,
                )
        else:
            bx = s * R * 0.95
            rod(p, iron, (bx, y, 0.2 * L), (bx, y, 0.88 * L), 0.69, 0.55)
            port(p, bx, y, 0.85 * L, 0.49)
    child(p, "flare", 0, y - R if bomber else y, 0 if bomber else L)
    export("zzz_pelagic_" + name, p, max(span, length) * 0.5, height, tier)


def flyers():
    # Mobula scallop, twin probe forks.
    airframe(
        "ray",
        30,
        10,
        30,
        [
            (1, 0, -7, 9, None),
            (6, 0.2, -6, 7, sand),
            (10, 0.8, -7, 3, team),
            (11, 1, -7.6, 2, cream),
            (15, 2.4, -10, -4, brass),
        ],
        [(5, -11, 2.1, 13)],
        (4, -10),
        1,
    )
    # Broad, gull-winged seaplane with outboard floats.
    airframe(
        "petrel",
        42,
        14,
        44,
        [
            (2, 0, -7, 9, None),
            (9, 1, -5, 10, sand),
            (11, 1.3, -5, 9, cream),
            (16, -0.5, -6, 4, team),
            (21, -1, -8, -1, sand),
        ],
        [(12, -12, 2.95, 19)],
        (1.6, -17),
        1,
    )
    # Forward-swept interceptor, long paired engines.
    airframe(
        "osprey",
        35,
        13,
        35,
        [
            (1, 0, -13, 1, None),
            (7, -0.5, -11, 2, brass),
            (13, 0.5, -5, 6, sand),
            (16, 1, -0.5, 9, team),
            (17, 1.6, 2, 11, tan),
        ],
        [(5, -16, 2.85, 21)],
        (6, -15),
        2,
    )
    # Long-range heavy with four nacelles and twin stabilizers.
    airframe(
        "albatross",
        52,
        18,
        52,
        [
            (2, 0, -15, 14, None),
            (9, 0.5, -13, 12, sand),
            (13, 1, -12, 8, team),
            (15, 1, -12, 6, cream),
            (22, 2, -16, 0, sand),
            (26, 4, -18, -8, brass),
        ],
        [(10, -20, 3.7, 25), (18, -16, 2.8, 18)],
        (10, -20),
        2,
    )
    # Miniature carrier tender with short folding delta and twin boosters.
    airframe(
        "shrimp",
        20,
        8,
        20,
        [(1, 0, -6, 8, None), (7, 1, -7, 1, team), (10, 0, -8, -4, sand)],
        [(5, -8, 1.8, 9)],
        (0.93, -7),
        1,
    )


def track(p, s, x, width, length):
    """Segmented belt around three exposed bogies, covered by a split fender."""
    z = length / 2
    x *= s
    plate(
        p,
        tread,
        [
            (x, 0, -z + 3),
            (x, 0, z - 3),
            (x, 3, z),
            (x, 7, z - 2),
            (x, 7, -z + 2),
            (x, 3, -z),
        ],
        (-s * width, 0, 0),
    )
    for k in (-1, 0, 1):
        hub = k * (z - 5)
        rod(p, iron, (x, 3.6, hub), (x + s * 0.43, 3.6, hub), 3.3, 0.84, 10)
        rod(p, brass, (x + s * 0.4, 3.6, hub), (x + s * 0.91, 3.6, hub), 1.9, 0.81, 8)
        rod(p, lamp, (x + s * 0.89, 3.6, hub), (x + s * 0.98, 3.6, hub), 0.7)
        box(
            p,
            team if not k else sand,
            x - s * width * 0.48,
            7.7,
            k * (length - 2) / 3,
            width + 1.6,
            2.7,
            (length - 3) / 3,
            0.85,
        )
    port(p, x - s * width * 0.48, 8, z - 0.6, 1.31)


def crawler(p, s, width, height):
    """Three articulated outriggers, each with a hydraulic piston and carbide shoe."""
    for i, k in enumerate((-1, 0, 1)):
        index = str(2 * i + (1 if s < 0 else 2))
        z = 7 * k
        hip = child(p, "leg" + index, 6 * s, height, z)
        reach = width / 2 - (9 if k else 7)
        rod(hip, iron, (0, 0, 0), (s * reach, 3, 4 * k), 2.2, 0.91)
        rod(hip, brass, (0, 1, 0), (s * reach, 4, 4 * k), 2.1, 0.72, 6)
        rod(
            hip, team, (s * (reach - 1.1), 3, 4 * k), (s * (reach + 1.1), 3, 4 * k), 2.6
        )
        knee = child(hip, "knee" + index, s * reach, 3, 4 * k)
        rod(knee, lamp, (s * 1, 0, 0), (s * 1.4, 0, 0), 1.25, 0.73)
        dx = s * (2 if k else 0.57)
        foot = (dx, -height - 2.45, 4 * k)
        rod(knee, sand, (0, 0, 0), foot, 2.36, 0.45, 6)
        rod(knee, steel, (-s * 1.9, 0, 0), (dx - s * 0.87, -height - 1, 4 * k), 0.77)
        rod(
            knee,
            brass,
            (-s * 1.9, 0, 0),
            (0.52 * dx - s * 1.37, -0.52 * height, 2 * k),
            1.09,
        )
        box(knee, iron, *foot, 3.4, 1.1, 4.8, 0.7)


def undercarriage(width, length, walker, y):
    p = lib.PieceMesh("base")
    w = width * 0.31
    L = length / 2
    shell(
        p,
        olive,
        [
            (y - 6, w * 0.62, -L * 0.74, L * 0.68),
            (y - 3, w, -L * 0.89, L * 0.87),
            (y + 1, w, -L * 0.94, L * 0.83),
        ],
        0.46,
    )
    shell(
        p,
        brass,
        [
            (y + 0.8, w * 1.03, -L * 0.95, L * 0.84),
            (y + 2, w * 1.02, -L * 0.95, L * 0.84),
        ],
        0.45,
    )
    shell(
        p,
        sand,
        [(y + 2, w, -L * 0.92, L * 0.82), (y + 4, w * 0.8, -L * 0.8, L * 0.71)],
        0.46,
    )
    for s in sides:
        if walker:
            crawler(p, s, width, y - 2)
        else:
            track(p, s, width / 2 - 1.4, width * 0.21, length * 0.92)
        # A pair of shutters swing out on entering water to uncover the diver jets.
        x = s * w * 0.78
        fin = child(p, "fin" + str(1 if s < 0 else 2), x, y + 3, -L * 0.52)
        rod(fin, brass, (-s, -1, 0), (s * 1.3, 1, 0), 1.53)
        jet(fin, s * 1.3, 2, -L * 0.45, 2.13, L * 0.85)
        box(fin, team, s * 1.3, 4, 0, 3.8, 0.86, L * 0.42, 0.71)
        cast(p, "lamp", w * 0.41 * s, y, L * 0.9, 1.94, 2.9)
        for j in range(3):
            box(p, lamp, s * w * 0.47, y + 4, L * (0.38 + 0.1 * j), 2.2, 0.44, 0.74)
    rod(p, iron, (0, y + 3, 0), (0, y + 5, 0), w * 0.76, 0.91, 12)
    rod(p, tan, (0, y + 4, 0), (0, y + 4.6, 0), w * 0.79, 1, 12)
    return p


def constructor(advanced=False):
    w, h, l = (36, 34, 36) if advanced else (26, 28, 30)
    p = undercarriage(w, l, False, 8)
    t = child(p, "turret", 0, 13, 0)
    r = w * 0.23
    oval(t, brass, 0, r * 0.67, 0, r, r, r, 12)
    rod(t, team, (0, r * 0.6, 0), (0, r, 0), r * 1.04, 0.98, 12)
    rod(t, tan, (0, r, 0), (0, r * 1.09, 0), r * 0.98, 0.98, 12)
    cast(t, "visor", 0, r * 0.62, 1.04 * r, r * 0.61, r * 0.51)
    cast(t, "lamp", 0, r * 0.62, 1.18 * r, r * 0.27, 0.29 * r)
    for s in sides:
        x = s * r * 0.72
        # Exposed return line over vertical pressurized welding cylinders.
        rod(t, olive, (x, -0.5, -r * 0.87), (x, 1.2 * r, -r * 0.87), 2.22)
        for y in (1, r * 0.9):
            rod(t, cream, (x, y, -r * 0.87), (x, y + 0.79, -r * 0.87), 2.38)
        rod(t, tan, (x, 1.2 * r, -r * 0.87), (x * 0.6, 1.51 * r, -r * 0.4), 0.68)
        if advanced:
            # Outboard crane arms cradle an additional plasma cutter on either side.
            rod(t, iron, (x, 1, -4), (x * 2, 10, -4), 1.13)
            rod(t, tan, (x * 2, 10, -4), (x * 2.13, 6, 6), 1.31)
            rod(t, sand, (x * 2.13, 6, 3), (x * 2.13, 6, 10), 1.83)
            port(t, x * 2.13, 6, 10.5, 1.78, lamp)
            rod(t, team, (x * 2.13, 6, 9), (x * 2.13, 6, 12), 0.68)
    rod(t, iron, (0, r * 1.38, 0), (0, r * 1.81, 0), r * 0.54)
    b = child(t, "barrel", 0, r * 1.83, 0)
    for s in sides:
        # Insulated forked manipulator meeting at one nanolathe.
        x = s * r * 0.74
        rod(b, brass, (0, 0, 0), (x, 0, r * 0.63), 1.91)
        rod(b, team, (x, 0, r * 0.52), (x, 0, r * 1.63), 1.73, 0.79)
        rod(b, steel, (x, 0, r * 1.61), (0, 0, r * 2), 1.28)
        rod(b, iron, (x, -1.15, r * 1.52), (x, -1.15, -r * 0.4), 0.76)
        if advanced:
            port(b, x, 0, r * 1.78, 1.39)
            rod(
                b, tan, (x * 0.72, 1.1, r * 1.48), (x * 0.37, 2.8, r * 2.26), 0.71, 0.53
            )
    lathe(
        b,
        0,
        0,
        r * 2,
        1.91,
        [
            (-3, 0, None),
            (-3, 0.8, steel),
            (-1, 1.1, brass),
            (0, 1, lamp),
            (1, 0.9, tan),
            (2.5, 0.7, olive),
            (2.5, 0, hair),
        ],
    )
    child(b, "nano", 0, 0, r * 2 + 2.55)
    export(
        "zzz_pelagic_" + ("architect" if advanced else "tender"),
        p,
        l * 0.58,
        h,
        2 if advanced else 1,
    )


def battery(p, r, span):
    """Compressed-air accelerator, stepped reinforcement bands and recessed bore."""
    lathe(
        p,
        0,
        0,
        0,
        r,
        [
            (0, 0, None),
            (0, 1, iron),
            (0.27 * span, 1, team),
            (0.29 * span, 1.1, tan),
            (0.36 * span, 1.08, brass),
            (0.39 * span, 0.78, steel),
            (0.71 * span, 0.73, sand),
            (0.72 * span, 0.83, tan),
            (0.77 * span, 0.83, brass),
            (0.81 * span, 0.68, lamp),
            (0.93 * span, 0.89, iron),
            (span, 0.91, brass),
            (span, 0.69, tan),
            (0.89 * span, 0.65, olive),
            (0.89 * span, 0, black),
        ],
        12,
    )
    for s in sides:
        rod(
            p,
            brass,
            (s * r * 0.83, 0, span * 0.05),
            (s * r * 0.77, 0, span * 0.77),
            0.49,
        )
    child(p, "flare", 0, 0, span + 0.1)


def combat(name, w, h, l, y, level):
    p = undercarriage(w, l, level == 2, y)
    t = child(p, "turret", 0, y + 5, 0)
    r = w * 0.25
    shell(
        t,
        team,
        [
            (0, 0.78 * r, -r, r * 0.54),
            (2, r, -r, r * 0.52),
            (4, 0.91 * r, -r, r * 0.53),
        ],
        0.42,
    )
    shell(
        t,
        brass,
        [(4, 0.93 * r, -r, r * 0.54), (5.2, 0.81 * r, -r * 0.76, r * 0.37)],
        0.33,
    )
    b = child(t, "barrel", 0, 6.35, 0)
    if name == "skiff":
        # Twin four-cell launch boxes with tracking optics in between.
        for s in sides:
            x = s * 5.1
            box(b, sand, x, 1, 1, 6.4, 6.8, 12, 0.95)
            for k in (-3.3, 3.3):
                box(b, brass, x, 1, k, 6.79, 7.24, 0.9, 0.95)
            box(b, team, x, 1, -0.5, 6.53, 7, 3.6, 0.95)
            port(b, x, 4.5, 2.9, 0.93, lamp)
            box(b, tan, x, 1, 6.3, 6.62, 7, 0.66)
            box(b, black, x, 1, 7, 5.79, 6, 0.45)
            for j in sides:
                for k in sides:
                    rod(
                        b,
                        cream,
                        (x + j * 1.4, 1 + k * 1.4, 7),
                        (x + j * 1.4, 1 + k * 1.4, 9),
                        1.16,
                        0.21,
                    )
        port(b, 0, 1.25, 5, 1.93, lamp)
        child(b, "flare", 0, 1, 9.1)
    elif name == "lobster":
        # Raptorial claws form an open pair of rails around the bore.
        for s in sides:
            x = s * 6
            rod(b, sand, (x, 0, -4), (x, 0, 10), 3.11, 0.88)
            rod(b, brass, (x, 0, 9), (s * 3.2, 0, 17), 2.9, 0.19, 6)
            rod(b, tan, (x, 0, 9), (s * 8.5, 0, 14), 1.84, 0.14, 6)
            rod(b, lamp, (x, 2.91, 0), (x, 2.67, 9), 0.49)
            rod(t, steel, (x, 5, -4), (s * 10, 11, 8), 0.39, 0.5)
        battery(b, 2.31, 13)
    else:
        heavy = name == "kraken"
        size = 4.9 if heavy else 3.1
        battery(b, size, 25 if heavy else 19)
        for s in sides:
            x = s * (size + 1.86)
            rod(b, brass, (0, 0, 0), (x, 0, 0), size * 0.87)
            rod(b, sand, (x, 0, -8), (x, 0, 5), size * 0.61)
            port(b, x, 0, 5.2, size * 0.49, lamp)
            if heavy:
                # Thick armored shields over the shoulder pivots.
                plate(
                    t,
                    brass,
                    [
                        (s * 10, 1, -11),
                        (s * 10, 1, 8),
                        (s * 10, 4, 9),
                        (s * 10, 9, 0),
                        (s * 10, 9, -8),
                    ],
                    (s * 2, 0, 0),
                )
                box(t, team, s * 12.2, 4, -1, 0.6, 4, 12, 0.75)
                box(t, lamp, s * 12.6, 4, -3, 0.5, 1, 6, 0.64)
                rod(t, olive, (x, 1, -9), (x, 9, -9), 2.12)
                rod(t, tan, (x, 8, -9), (x, 9.75, -9), 2.34)
                rod(t, lamp, (x, 9.75, -9), (x, 10, -9), 1.57)
    export("zzz_pelagic_" + name, p, l * 0.57, h, level)


if __name__ == "__main__":
    constructor()
    constructor(True)
    combat("skiff", 30, 24, 30, 8, 1)
    combat("cuttlefish", 30, 26, 34, 8, 1)
    combat("lobster", 34, 32, 36, 13, 2)
    combat("kraken", 42, 34, 44, 16, 2)
    flyers()
    sheet("support")
