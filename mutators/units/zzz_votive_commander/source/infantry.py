"""Tier one powered suits, with local hip, knee, ankle and weapon pivots."""

from votive import *


def legs(base, light):
    shell(base, iron, [(9.1, 3, -1.8, 1.6), (11.7, 3.6, -2, 2)])
    box(base, brass, 0, 11.25, 0, 7.4, 0.8, 4.4)
    box(base, tan, 0, 11.2, 2.4, 2, 1, 0.6)
    box(base, rust, 0, 8.7, 2.6, 1.5, 4.1, 0.32, 1.24)
    box(base, tan, 0, 7.1, 2.6, 1.6, 0.35, 0.4)
    for s, side in zip(sides, ("l", "r")):
        thigh = child(base, side + "thigh", s * 2.15, 10.5, 0)
        shin = child(thigh, side + "shin", s * 0.44, -4.6, 0.52)
        foot = child(shin, side + "foot", 0, -4.5, -0.7)
        rod(thigh, black, (0, 0, 0), (s * 0.44, -4.6, 0.52), 1.4)
        box(thigh, olive, s * 0.27, -2.15, 0.23, 3, 2.9, 3.4, 1.12)
        box(thigh, sand, s * 1.84, -1.2, 0, 1, 3.4, 3.8, 0.78)
        box(thigh, tan, s * 2.2, -2.8, 0, 0.54, 0.4, 3.6)
        rod(shin, iron, (-1.7, 0, 0), (1.7, 0, 0), 1.22)
        rod(shin, black, (0, 0, 0), (0, -4.5, -0.7), 1.24)
        if light:
            rod(shin, steel, (s, 0.1, 0), (s, -4.5, -0.7), 0.41)
            box(shin, sand, 0, -2, 0.45, 2.3, 4, 1.3)
        else:
            shell(
                shin,
                sand,
                [(-4, 1.83, -2.54, 1), (-1, 2, -2, 1.68), (0.12, 1.78, -1, 1.58)],
            )
            box(shin, brass, 0, -3.66, -0.76, 3.98, 0.49, 3.85)
            box(shin, team, 1.95 * s, -1.5, -0.23, 0.25, 1.74, 1.26)
        shell(
            shin,
            cream,
            [
                (-1.82, 0.77, 1.28, 1.99),
                (0.25, 1.62, 1.1, 2.57),
                (1.12, 1.33, 0.74, 2.1),
            ],
        )
        box(shin, tan, 0, 0.26, 2.54, 1.63, 0.37, 0.26)
        shell(foot, black, [(-1.4, 2, -2, 3.82), (-0.7, 2, -2, 3.82)])
        shell(
            foot,
            olive,
            [
                (-0.71, 1.97, -1.91, 3.74),
                (0.42, 1.81, -1.73, 3.37),
                (1.01, 1.6, -1.59, 1.04),
            ],
        )
        box(foot, tan, 0, -0.4, 3.68, 2.8, 0.47, 0.36)
        box(foot, sand, 0, 0.6, 2.48, 3.5, 0.5, 1.2, 0.88)


def cuirass(body, role):
    shell(
        body, olive, [(0, 2.95, -1.8, 1.7), (5, 4.5, -2.44, 2.49), (7.2, 3.84, -2, 1.8)]
    )
    # Fluted breastplate and the two-prong insignia.
    shell(
        body,
        sand,
        [(2.29, 2.38, 0.8, 2.57), (5.46, 4.63, 0.6, 3.65), (6.8, 3.5, 0.58, 2.7)],
    )
    for s in sides:
        rod(body, tan, (s * 0.29, 2.23, 2.65), (s * 0.29, 3.46, 3.1), 0.23, 1, 5)
        rod(body, tan, (s * 0.29, 3.43, 3.1), (s * 0.93, 3.95, 3.30), 0.23, 1, 5)
        rod(body, tan, (s * 0.93, 3.89, 3.3), (s * 0.93, 5.58, 3.76), 0.25, 1, 5)
        rod(body, cream, (s * 1.31, 3.07, 2.62), (s * 3.42, 5.69, 3.35), 0.32, 1.89, 5)
        box(body, brass, s * 2.6, 1, 2, 0.99, 1.6, 0.89)
        box(body, lamp, s * 2.6, 1.21, 2.48, 0.67, 0.23, 0.14)
    # Bell lip, faceplate, continuous luminous eye and brow.
    rod(
        body,
        rust if role == "runner" else brass,
        (0, 6.43, 0.63),
        (0, 7.31, 0.63),
        3.07,
        0.94,
        10,
    )
    shell(
        body,
        cream,
        [
            (7.16, 2.77, -1.45, 3.99),
            (7.55, 2.39, -1.13, 3.59),
            (8.88, 2.05, -1.17, 3.33),
        ],
    )
    shell(body, black, [(8.85, 2.12, -1.15, 3.49), (9.91, 2.11, -1.15, 3.49)])
    box(body, lamp, 0, 9.33, 3.52, 3.98, 0.64, 0.33)
    shell(body, tan, [(9.83, 2.25, -1.32, 3.76), (10.19, 2.21, -1.33, 3.71)])
    shell(
        body,
        rust if role == "runner" else cream,
        [(10.16, 2.2, -1.3, 3.69), (11.51, 1.56, -0.91, 2.93)],
    )
    for s in sides:
        box(body, olive, s * 2.26, 8.98, 0.53, 0.74, 2.75, 2.4, 0.86)
        box(body, tan, s * 2.63, 8.85, 0.65, 0.2, 1.4, 0.71)
        box(body, brass, s * 0.51, 8.11, 3.47, 0.26, 0.84, 0.29)


def backpack(body, role):
    box(body, iron, 0, 4.6, -3, 6.4, 6.83, 2.5)
    box(body, tan, 0, 5.6, -3.9, 4.34, 0.48, 2.3)
    box(body, team, 0, 7, -3.9, 4, 2.69, 2.03)
    for s in sides:
        box(body, cream, s * 1.65, 3.96, -4.35, 0.46, 3, 0.49)
    for j in range(3):
        box(body, lamp if j == 2 else steel, 0, 2.77 + j * 0.81, -4.33, 3, 0.34, 0.37)
    for s in sides:
        x = 3.08 * s
        if role == "runner":
            # Swept twin boosters.
            rod(body, sand, (x, 2, -3.5), (x * 1.43, 9.5, -6.64), 1.4, 0.45)
            rod(body, tan, (x, 2, -3.5), (x, 1, -3.1), 1.08, 1.35)
            rod(body, lamp, (x, 1.03, -3.1), (x, 0.72, -2.98), 0.9)
        elif role == "chime":
            # Folded missiles and tall twin receiver masts.
            rod(body, cream, (x, 1, -4), (x, 8, -4), 1.11)
            rod(body, rust, (x, 8, -4), (x, 10, -4), 1.11, 0.22)
            box(body, tan, s * 1.52, 10.87, -3.78, 0.7, 6.6, 1.1)
            box(body, lamp, s * 1.52, 13.42, -3.78, 0.83, 0.57, 1.21)
        else:
            box(body, sand, x, 5, -3.58, 2.53, 7.04, 2.82, 0.83)
            for j in range(3):
                box(body, tan, x, 5.46 + j, -4.9, 1.76, 0.49, 0.4)
            rod(body, brass, (x, 2.42, -3.6), (x, 0.66, -3.6), 0.8, 1.42)
            rod(body, lamp, (x, 0.64, -3.6), (x, 0.51, -3.6), 0.61)


def shoulder(body, s, role):
    light = role == "runner"
    x = s * (5.55 if light else 6.71)
    w = 3.6 if light else 5.72
    box(body, olive, x, 5.29, 0, w, 4, 5.7, 0.83)
    box(body, tan, x, 4.21, 0, w + 0.21, 0.49, 5.89)
    box(body, cream if role == "chime" else sand, x, 6.48, 0, w, 2.91, 6.41, 0.86)
    box(body, team, x, 8.04, 0, w * 0.78, 0.68, 5.36, 0.88)
    for step in range(2):
        box(
            body,
            tan,
            x + s * (w * 0.33 - step * 0.15),
            7.6 + step * 0.86,
            0,
            0.51,
            0.88,
            6.13 - step,
            0.9,
        )
    # Outer buttress and an open arch over the team plate.
    for j in sides:
        a = x + j * w * 0.31
        box(body, cream, a, 6.11, 3.09, 0.54, 2.91, 0.81, 0.86)
        rod(body, cream, (a, 7.4, 3.11), (x, 8.52, 2.65), 0.39, 1, 5)
    box(body, tan, x, 5.02, 3.36, w * 0.84, 0.44, 0.61)
    box(body, team, x, 6.42, 3.06, w * 0.47, 1.83, 0.48)
    for i in sides:
        rod(
            body,
            cream,
            (x + s * w * 0.48, 5.16, i * 1.36),
            (x + s * w * 0.32, 8.1, i * 1.36),
            0.43,
            0.83,
            5,
        )
    rod(body, black, (x, 4, 0), (x, 1.77, 0), 1.32)
    return x


def armament(gun, role):
    if role == "runner":
        box(gun, iron, 0, 0, 2, 2.8, 2.8, 6)
        for s in sides:
            box(gun, cream, s * 1.34, 0, 3, 0.65, 2.2, 4)
            box(gun, tan, s * 1.16, 0, 6, 0.46, 1.33, 3.4)
        rod(gun, lamp, (0, 0, 5), (0, 0, 7.39), 0.64)
        child(gun, "flare", 0, 0, 7.6)
    elif role == "cantor":
        box(gun, olive, 0, 0, 3, 4.66, 4.58, 8, 0.84)
        box(gun, cream, 0, 2.23, 3, 3.95, 0.76, 6.4, 0.83)
        box(gun, brass, 2.31, 0, 1, 1.12, 3.3, 4)
        for i in range(4):
            box(gun, rust, 2.91, 0, -0.34 + i * 0.9, 0.47, 2.1, 0.48)
        rod(gun, iron, (0, 0, 6.6), (0, 0, 9.41), 2.11, 0.87, 10)
        rod(gun, tan, (0, 0, 8.53), (0, 0, 9.34), 2.01, 1, 10)
        for x, y in [(0, 0.97), (-0.91, -0.52), (0.91, -0.52)]:
            rod(gun, black, (x, y, 9.4), (x, y, 10.87), 0.79)
            rod(gun, lamp, (x, y, 10.87), (x, y, 10.95), 0.43)
        child(gun, "flare", 0, 0, 11)
    else:
        box(gun, sand, 0, 0, 1.9, 5.42, 5.42, 9)
        box(gun, team, 0, 2.74, 2, 4.86, 0.38, 5.6)
        box(gun, cream, 2.74, 0, 2, 0.38, 4.86, 5.6)
        for z in (-1.74, 5.74):
            box(gun, tan, 0, 0, z, 5.74, 5.74, 0.68)
        for x in sides:
            for y in sides:
                rod(
                    gun,
                    iron,
                    (x * 1.29, y * 1.29, 6.4),
                    (x * 1.29, y * 1.29, 7.5),
                    1.22,
                )
                rod(
                    gun,
                    rust,
                    (x * 1.29, y * 1.29, 7.5),
                    (x * 1.29, y * 1.29, 8.88),
                    0.81,
                    0.15,
                )
        child(gun, "flare", 0, 0, 9)


def suit(role):
    base = lib.PieceMesh("base")
    legs(base, role == "runner")
    body = child(base, "torso", 0, 11.5, 0)
    cuirass(body, role)
    backpack(body, role)
    hand = child(body, "tool", shoulder(body, -1, role), 2, 0)
    box(hand, sand, 0, -0.68, 1, 3.56, 3.61, 4.96, 0.86)
    box(hand, tan, 0, -0.68, 3.41, 3.44, 3.44, 0.68)
    box(hand, iron, 0, -0.91, 4.58, 3, 2.85, 1.82)
    for x in (-1, 0, 1):
        box(hand, cream, x, -0.91, 5.32, 0.77, 1.8, 0.7)
    child(hand, "nano", 0, -0.91, 5.61)
    if role == "chime":
        # Clear the overhead firing arc by mounting the pod on the shoulder.
        box(body, iron, 4.78, 5.07, 0, 2.45, 3.42, 4.13)
        box(body, cream, 6.72, 2.16, 0, 4.47, 5.04, 4.35, 0.86)
        box(body, tan, 6.72, 0.43, 0, 4.61, 0.61, 4.48)
        box(body, olive, 6.72, -1.65, 0.4, 3.8, 3.18, 4)
        box(body, iron, 6.72, -3.7, 0.92, 3, 1.84, 3.25)
        gun = child(body, "gun", 7.02, 7.06, 0)
    else:
        gun = child(body, "gun", shoulder(body, 1, role), 1.24, 0)
    armament(gun, role)
    return base.scale_uniform(0.86 if role == "runner" else 1)


if __name__ == "__main__":
    for role, radius, height in [
        ("runner", 12, 20),
        ("cantor", 15, 23),
        ("chime", 16, 26),
    ]:
        export("zzz_votive_" + role, suit(role), radius, height)
    sheet("infantry")
