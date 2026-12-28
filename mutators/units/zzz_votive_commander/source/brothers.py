"""Specialists using the Chapel's articulated lower chassis and breastplate."""

from votive import *
from infantry import legs, cuirass, shoulder


def thurifer(body, gun):
    # Twin orange fuel cells and a bell-mouthed disperser.
    for s in sides:
        x = 2.44 * s
        rod(body, rust, (x, 1, -4.61), (x, 10, -4.61), 2.1)
        for y in (1.75, 8.91):
            rod(body, tan, (x, y, -4.61), (x, y + 0.69, -4.61), 2.22)
        rod(body, brass, (x, 10, -4.61), (x, 11.23, -4.61), 2.1, 0.49)
        rod(body, steel, (x, 11.23, -4.61), (x, 11.94, -4.61), 0.68)
        rod(body, iron, (x, 0.52, -4.61), (x, 1.43, -4.61), 1.94)
    rod(body, iron, (-2.4, 5, -6.6), (2.4, 5, -6.6), 0.49)
    box(body, team, 0, 5, -6.76, 2.4, 2, 0.67, 0.89)
    rod(gun, iron, (0, 0, -1.63), (0, 0, 6), 2.18, 0.66)
    for z in (-1, 0.43, 1.86, 3.29, 4.72):
        rod(gun, rust, (0, 0, z), (0, 0, z + 0.68), 2.27 - z * 0.09)
    rod(gun, brass, (0, 0, 5.6), (0, 0, 9.9), 1.58, 1.6, 12)
    rod(gun, tan, (0, 0, 9.37), (0, 0, 10.12), 2.73, 1, 12)
    rod(gun, black, (0, 0, 10.12), (0, 0, 10.22), 2.17)
    rod(gun, rust, (0, 0, 10.22), (0, 0, 10.35), 1.56)
    rod(gun, lamp, (0, 0, 10.35), (0, 0, 10.46), 0.66)
    child(gun, "flare", 0, 0, 10.54)


def lancet(body, gun):
    # Single long rocket with open backblast cone, spare tubes on the back.
    for s in sides:
        x = 1.91 * s
        rod(body, sand, (x, -0.47, -4.24), (x, 8.55, -4.24), 1.57)
        rod(body, cream, (x, 8.55, -4.24), (x, 9.62, -4.24), 1.57)
        rod(body, rust, (x, 9.62, -4.24), (x, 11.54, -4.24), 1.19, 0.15)
    for y in (0.84, 5.96):
        box(body, tan, 0, y, -4.25, 7.27, 0.61, 3.61)
    rod(gun, olive, (0, 0, -7.2), (0, 0, 8.3), 2.32)
    rod(gun, brass, (0, 0, -6), (0, 0, -9.08), 2.32, 1.24)
    rod(gun, black, (0, 0, -9.08), (0, 0, -9.19), 2.26)
    rod(gun, rust, (0, 0, 8.3), (0, 0, 11.54), 1.72, 0.11)
    for z in (-5.4, 5.82, 7.48):
        rod(gun, tan, (0, 0, z), (0, 0, z + 0.61), 2.55)
    for i in sides:
        box(gun, cream, i * 2.21, 0, 0.21, 0.5, 2.29, 9.85)
        box(gun, team, i * 2.45, 0, 0.23, 0.19, 1.47, 6.67)
    box(gun, team, 0, 2.3, 0.26, 2.21, 0.48, 8.47)
    child(gun, "flare", 0, 0, 11.65)


def penitent(body, gun):
    # Faceted cowl and a split cloak flaring away from the knees.
    shell(
        body,
        olive,
        [
            (6.32, 4.02, -3.33, 2.81),
            (10.66, 3.48, -2.93, 2.61),
            (12.39, 2.31, -2.79, 4.17),
        ],
    )
    shell(body, sand, [(11.16, 3.72, -3.16, 4.03), (12.91, 2.01, -2.42, 2.11)])
    for s in sides:
        rod(body, tan, (s * 3.27, 11.21, 3.31), (s * 2.64, 7.41, 3.03), 0.24)
        box(body, olive, s * 4.71, 7.6, -0.41, 4.74, 3.5, 6.74, 0.73)
        box(body, team, s * 4.81, 9.41, -0.59, 3.14, 0.35, 4.18)
        # A lined, pleated mantle flares clear of the heel on the upswing.
        for j in range(4):
            a, b = j * 1.19, (j + 1) * 1.19
            near = 0.57 * (j % 2)
            far = 0.57 * ((j + 1) % 2)
            rear = [
                (s * a, 8, -4.71 + near),
                (s * b, 8, -4.71 + far),
                (s * (1.35 * b + 0.49), -5.7 + far, -8.9 + far),
                (s * (1.35 * a + 0.49), -5.7 + near, -8.9 + near),
            ]
            panel(body, olive if j % 2 else sand, rear, (0, 0.3, -1))
            panel(body, olive, rear, (0, -0.3, 1))
            rod(body, tan, rear[2], rear[3], 0.16, 1, 5)
            if j == 3:
                rod(body, brass, rear[1], rear[2], 0.22, 1, 5)
        rod(body, brass, (s * 1.48, 7.37, -4.31), (s * 1.48, 6.44, -5.18), 0.26)
        rod(body, tan, (s * 1.48, 6.44, -5.18), (s * 1.48, 3.76, -6.13), 0.26)
        rod(body, tan, (s * 1.48, 3.76, -6.13), (s * 0.38, 2.56, -6.49), 0.26)
        rod(body, tan, (s * 0.38, 2.56, -6.49), (s * 0.38, 0.44, -7.16), 0.26)
    box(body, olive, 0, 7.78, -3.54, 9.56, 1.49, 2.56, 0.86)
    box(gun, olive, 0, 0, 2.47, 3.37, 3.06, 7.81)
    rod(gun, black, (0, 0, 6.12), (0, 0, 17.52), 0.85)
    for s in sides:
        box(gun, cream, s * 1.08, 0, 9.73, 0.71, 1.43, 9.61)
        box(gun, lamp, s * 1.47, 0, 9.76, 0.17, 0.57, 6.71)
    for z in (7.55, 13.81, 16.32):
        rod(gun, tan, (0, 0, z), (0, 0, z + 0.55), 1.27)
    rod(gun, iron, (0, 1.72, 2.27), (0, 1.72, 8.59), 0.78)
    rod(gun, lamp, (0, 1.72, 8.59), (0, 1.72, 8.76), 0.64)
    child(gun, "flare", 0, 0, 17.63)


def works(body, hand, advanced):
    box(body, cream, 0, 5, -4.21, 7.43, 7.46, 3.67, 0.91)
    box(body, team, 0, 5.12, -6.11, 5.81, 5.63, 0.51)
    for s in sides:
        box(body, tan, s * 1.07, 5.74, -6.46, 0.58, 2.96, 0.36)
        rod(body, tan, (s * 1.07, 4.32, -6.46), (0, 3.61, -6.46), 0.31)
    box(body, tan, 0, 3.08, -6.46, 0.58, 1.35, 0.36)
    if advanced:
        # Tall stepped gantry with an offset hoist.
        for s in sides:
            x = s * 3.63
            rod(body, iron, (x, 2, -4.14), (x, 12, -4.14), 1.41, 0.69)
            box(body, tan, x, 11.21, -4.14, 1.91, 6.28, 2.41, 0.73)
            box(body, lamp, x, 14.38, -4.14, 1.41, 0.72, 1.6)
            rod(body, cream, (x, 11.61, -4.14), (x * 1.86, 8.18, -0.97), 0.66)
        box(body, olive, 0, 12.82, -5, 8.34, 1.59, 1.87)
        rod(body, iron, (0, 12.81, -5), (0, 11.38, -8), 0.42)
        rod(body, brass, (0, 11.38, -8), (0, 9.22, -8), 0.71, 1.81)
        rod(body, tan, (0, 9.22, -8), (0, 8.61, -8), 1.61)
        rod(body, lamp, (0, 8.61, -8), (0, 8.16, -8), 0.72)
    else:
        # Curate's blue welding canisters.
        for s in sides:
            x = s * 4.3
            rod(body, glass, (x, 1, -4.32), (x, 9, -4.32), 1.36)
            for y in (1.81, 7.41):
                rod(body, cream, (x, y, -4.32), (x, y + 1, -4.32), 1.53)
            rod(body, lamp, (x, 9, -4.32), (x, 9.74, -4.32), 1.13)
    rod(hand, cream, (0, 0, -1.16), (0, 0, 4.28), 1.83)
    rod(hand, lamp, (0, 0, 4.28), (0, 0, 7.81), 1.36, 0.29)
    for s in sides:
        box(hand, tan, s * 1.51, 0, 5.58, 0.81, 1.16, 4.67)
        box(hand, iron, s * 1.51, 0, 7.51, 0.89, 1.61, 1.52)
    child(hand, "nano", 0, 0, 8.21)


def gauntlet(hand, builder):
    box(hand, sand, 0, -0.41, 0.51, 3.21, 3.81, 4.31, 0.93)
    box(hand, tan, 0, -0.41, 2.47, 3.56, 3.81, 0.72)
    if builder:
        box(hand, iron, 0, -2.2, 2.83, 1.04, 4.4, 0.97)
        box(hand, cream, 0, -4.18, 2.83, 4.21, 3.41, 6.62, 0.85)
        box(hand, rust, 0, -4.18, 3.14, 4.28, 3.51, 1.17)
        child(hand, "flare", 0, 0, 3)
    else:
        box(hand, iron, 0, -0.62, 3.61, 2.83, 2.58, 1.84)
        for x in (-1, 0, 1):
            box(hand, cream, x, -0.61, 4.47, 0.78, 1.82, 0.61)
        child(hand, "nano", 0, 0, 4.86)


def suit(role, scale):
    base = lib.PieceMesh("base")
    light = role in ("penitent", "curate")
    builder = role in ("prelate", "curate")
    legs(base, light)
    body = child(base, "torso", 0, 11.5, 0)
    cuirass(body, "runner" if role == "thurifer" else role)
    box(body, iron, 0, 4.31, -2.64, 6.67, 6.59, 2.41)
    chassis = "chime" if builder else "runner" if light else "cantor"
    hand = child(body, "tool", shoulder(body, -1, chassis), 1.31, 0)
    if role == "lancet":
        rod(body, steel, (3.73, 7.21, 0), (7.18, 7.21, 0), 1.41)
        box(body, sand, 6.72, 3.93, 0, 3.86, 5.05, 3.87)
        box(body, cream, 6.72, 0, 0.81, 3.59, 3.72, 5.01, 0.81)
        gun = child(body, "gun", 7.14, 7.33, 0)
    else:
        gun = child(body, "gun", shoulder(body, 1, chassis), 1.31, 0)
    if builder:
        gauntlet(gun, True)
        works(body, hand, role == "prelate")
    else:
        gauntlet(hand, False)
        {"thurifer": thurifer, "lancet": lancet, "penitent": penitent}[role](body, gun)
    return base.scale_uniform(scale)


if __name__ == "__main__":
    for role, scale, radius, height, tier in [
        ("thurifer", 1, 15, 24, 1),
        ("lancet", 1, 15, 23, 1),
        ("curate", 0.88, 13, 20, 1),
        ("penitent", 1.08, 18, 26, 2),
        ("prelate", 1.21, 20, 32, 2),
    ]:
        export("zzz_votive_" + role, suit(role, scale), radius, height, tier)
    sheet("brothers")
