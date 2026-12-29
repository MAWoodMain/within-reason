"""Tier one powered suits, with local hip, knee, ankle and weapon pivots."""

from votive import *
from regalia import bell, fork
from vestments import chest, fist, helm, pauldron, tabard


def legs(base, light, choir=False):
    shell(base, iron, [(9.1, 3, -1.8, 1.6), (11.7, 3.6, -2, 2)])
    box(base, brass, 0, 11.25, 0, 7.4, 0.8, 4.4)
    box(base, tan, 0, 11.2, 2.4, 2, 1, 0.6)
    if not choir:
        tabard(base, 11, 2.71, 4.62 if light else 6.64, 2.48)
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
            shell(shin, sand, [(-4.18, 1.6, -1.84, 1.1), (-1.32, 1.28, -.91, 1.5)])
            rod(shin, brass, (s*1.27, -.67, .14), (s*1.43, -3.48, -.48), .35, .82, 5)
        else:
            shell(
                shin,
                sand,
                [(-4, 1.83, -2.54, 1), (-1, 2, -2, 1.68), (0.12, 1.78, -1, 1.58)],
            )
            box(shin, brass, 0, -3.66, -0.76, 3.98, 0.49, 3.85)
            rod(shin, brass, (1.62*s,-.69,-.21), (2.22*s,-.69,-.21), 1.23, .94)
            rod(shin, team, (2.22*s,-.69,-.21), (2.44*s,-.69,-.21), .84)
            rod(shin, steel, (0,-.61,-1.42), (0,-3.96,-2.29), .68, 1.13)
            rod(shin, brass, (0,-2.22,-1.96), (0,-2.76,-2.11), .92, n=6)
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
    # Bell badge held between fluted breastplates.
    shell(
        body,
        sand,
        [(2.29, 2.38, 0.8, 2.57), (5.46, 4.63, 0.6, 3.65), (6.8, 3.5, 0.58, 2.7)],
    )
    for s in sides:
        rod(body, cream, (s * 1.31, 3.07, 2.62), (s * 3.42, 5.69, 3.35), 0.32, 1.89, 5)
        box(body, brass, s * 2.6, 1, 2, 0.99, 1.6, 0.89)
        box(body, lamp, s * 2.6, 1.21, 2.48, 0.67, 0.23, 0.14)
    chest(body, 4.49, 3.68, 3.34)
    rod(body, brass, (0, 6.43, .63), (0, 7.31, .63), 3.07, .94, 10)
    enamel = rust if role in ('runner', 'thurifer') else cream
    helm(body, 7.16, 1.27, 1, enamel)


def backpack(body, role):
    box(body, iron, 0, 4.6, -3, 6.4, 6.83, 2.5)
    box(body, tan, 0, 5.6, -3.9, 4.34, 0.48, 2.3)
    box(body, team, 0, 7, -3.9, 4, 2.69, 2.03)
    for s in sides:
        box(body, cream, s * 1.65, 3.96, -4.35, 0.46, 3, 0.49)
    for j in range(3):
        box(body, lamp if j == 2 else steel, 0, 2.77 + j * 0.81, -4.33, 3, 0.34, 0.37)
    if role == "cantor":
        # Infantry carry a small copy of the command bell in a tuning fork.
        fork(body, 0, 6.61, -3.92, 8.63)
        rod(body, steel, (-1.7, 13.62, -3.92), (1.7, 13.62, -3.92), .22, n=5)
        bell(body, 0, 11.88, -3.92, 1.19)
        rod(body, tan, (0,13.62,-4.34), (0,13.62,-3.5), .17, n=5)
    elif role == "runner":
        # Recess the receiver into the pack so the scout keeps its low profile.
        fork(body, 0, 4.59, -5.09, 6.13)
    elif role == "chime":
        fork(body, 0, 7.56, -3.78, 8.9)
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
        else:
            box(body, sand, x, 5, -3.58, 2.53, 7.04, 2.82, 0.83)
            for j in range(3):
                box(body, tan, x, 5.46 + j, -4.9, 1.76, 0.49, 0.4)
            rod(body, brass, (x, 2.42, -3.6), (x, 0.66, -3.6), 0.8, 1.42)
            rod(body, lamp, (x, 0.64, -3.6), (x, 0.51, -3.6), 0.61)


def shoulder(body, s, role):
    light = role in ("runner", "penitent")
    x = s * (5.55 if light else 6.71)
    enamel = {
        "chime": cream, "prelate": cream, "curate": cream, "thurifer": rust,
        "penitent": olive, "lancet": red,
    }.get(role, sand)
    w, h = (4.84, 4.76) if light else (6.92, 6.42)
    pauldron(body, x, 3.68, w, 6.18 if light else 7.48, h, enamel)
    rod(body, black, (x, 4, 0), (x, 1.77, 0), 1.61)
    rod(body, brass, (x, 2.73, 0), (x, 3.52, 0), 1.97, 1.19)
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
    rod(hand, sand, (0,-.67,-1.45), (0,-.91,3.15), 2.1, .92)
    box(hand, cream, 0, .81, 1.18, 3.23, 1.18, 3.52, .87)
    fist(hand, -.91, 5.03)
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
