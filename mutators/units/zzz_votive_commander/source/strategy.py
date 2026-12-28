"""Order strategic structures. Regenerate with python3 -B source/strategy.py."""

from votive import *
from base import plinth, drum, fork
from factories import buttress, banner


def foundation(radius=31):
    b = lib.PieceMesh("base")
    plinth(b, radius)
    drum(b, sand, 6, 13, radius - 2, radius - 6)
    drum(b, brass, 12, 14, radius - 4)
    for s in sides:
        for t in sides:
            x, z = (radius - 11) * s, (radius - 11) * t
            box(b, olive, x, 8, z, 14, 10, 14, 0.74)
            box(b, team, x, 14, z, 11, 3, 11, 0.85)
            for k in (-3, 0, 3):
                box(b, iron, x + k, 15.6, z, 1, 0.8, 8)
    return b


def pall():
    b = foundation()
    for lo, hi, radius, color in [
        (14, 17, 21, olive),
        (17, 19, 18, team),
        (19, 21, 16, tan),
        (21, 24, 10, iron),
    ]:
        drum(b, color, lo, hi, radius)
    cage = child(b, "cage", 0, 23, 0)
    drum(cage, cream, 0, 3, 12, 8)
    # Opposed, incomplete meridians make a turning orrery around the source.
    for i in range(4):
        a = i * pi / 2

        def pos(j):
            r = 23 * sin(j * pi / 12)
            return r * sin(a), 23 - 21 * cos(j * pi / 12), r * cos(a)

        for j in range(10 if i % 2 else 8):
            rod(cage, tan if j in (1, 5, 9) else sand, pos(j), pos(j + 1), 3.1)
            oval(cage, brass, *pos(j + 1), 3.1, 3.1, 3.1)
        oval(cage, lamp, *pos(10 if i % 2 else 8), 3.4, 3.4, 3.4)
    core = child(b, "core", 0, 46, 0)
    light = child(core, "light", 0, 0, 0)
    for s in sides:
        rod(core, glass, (0, 0, 0), (0, s * 17, 0), 9, 0.05, 6)
        rod(light, lamp, (0, 0, 0), (0, s * 17, 0), 9.2, 0.08, 6)
    drum(core, tan, -2, 2, 10)
    return b


def aegis():
    b = foundation()
    drum(b, cream, 14, 24, 21, 18)
    drum(b, olive, 24, 27, 18)
    drum(b, black, 27, 27.1, 13)
    child(b, "flare", 0, 32, 0)
    for i, s in enumerate((1, -1)):
        hatch = child(b, "door" + str(i + 1), s * 12, 29, 0)
        box(hatch, sand, -6 * s, 0, 0, 12, 3, 23)
        box(hatch, tan, -10 * s, 2, 0, 3, 1, 23)
        rod(hatch, steel, (0, 0, -12), (0, 0, 12), 2)
        for z in (-6, 0, 6):
            box(hatch, team, -5 * s, 2, z, 6, 1, 4)
        buttress(b, 22 * s, 0, 12, 33)
        rod(b, tan, (18 * s, 12, -16), (5 * s, 46, -21), 2)
    box(b, sand, 0, 30, -22, 20, 48, 12, 0.56)
    for y in (23, 34, 45, 53):
        box(b, team, 0, y, -22, 17, 3, 12)
    scan = child(b, "antenna", 0, 55, -22)
    box(scan, cream, 0, 1, 0, 28, 4, 9)
    for s in sides:
        box(scan, tan, 12 * s, 8, 0, 5, 15, 8, 0.7)
        box(scan, glass, 7 * s, 8, 0, 5, 10, 4)
        box(scan, lamp, 7 * s, 8, 2, 2, 7, 1)
    for name, color in [("greenlight", lamp), ("orangelight", rust)]:
        light = child(scan, name, 0, 6, 0)
        oval(light, color, 0, 0, 0, 3.2, 4.2, 3.2)
    return b


def relic():
    b = foundation(54)
    drum(b, sand, 14, 44, 44, 37)
    drum(b, cream, 44, 52, 38, 34)
    drum(b, brass, 52, 55, 34)
    drum(b, olive, 55, 59, 32)
    drum(b, black, 59, 59.1, 22)
    child(b, "flare", 0, 7, 0)
    for i, s in enumerate((1, -1)):
        hatch = child(b, "door" + str(i + 1), 0, 62, s * 18)
        box(hatch, sand, 0, 0, -9 * s, 36, 5, 18)
        box(hatch, rust, 0, 3, -16 * s, 36, 1.4, 3)
        rod(hatch, brass, (-21, 0, 0), (21, 0, 0), 2.9)
        for j in range(-2, 3):
            box(hatch, team if j % 2 else cream, j * 7, 3, -8 * s, 5, 1, 12)
        box(b, olive, 0, 24, 41 * s, 31, 37, 14, 0.85)
        box(b, team, 0, 39, 42 * s, 30, 7, 15, 0.9)
        fork(b, 0, 24, 48 * s, 20)
        for j, t in enumerate(sides):
            x, z = 31 * s, 31 * t
            buttress(b, x, z, 20, 66)
            banner(b, x, 49, z + 15)
            box(b, team, x, 68, z, 18, 5, 18, 0.77)
            box(b, tan, x, 74, z, 13, 8, 13, 0.38)
            light = child(b, "light" + str(i * 2 + j + 1), x, 79, z)
            oval(light, rust, 0, 0, 0, 3, 4, 3)
    return b


def matins():
    b = foundation()
    drum(b, olive, 14, 23, 23, 20)
    drum(b, tan, 21, 24, 22)
    drum(b, black, 24, 26, 19)
    turret = child(b, "turret", 0, 26, 0)
    drum(turret, sand, 0, 5, 23, 21)
    for s in sides:
        box(turret, sand, 17 * s, 13, 0, 13, 26, 32, 0.86)
        box(turret, cream, 17 * s, 25, 0, 13, 7, 28, 0.73)
        box(turret, team, 17 * s, 29, 0, 8, 2, 18)
        rod(turret, brass, (10 * s, 17, 0), (25 * s, 17, 0), 10)
        rod(turret, olive, (25 * s, 17, 0), (26 * s, 17, 0), 8)
        rod(turret, lamp, (26 * s, 17, 0), (27 * s, 17, 0), 3)
    sleeve = child(turret, "sleeve", 0, 17, 0)
    box(sleeve, olive, 0, 0, 0, 19, 19, 24)
    for s in sides:
        rod(sleeve, steel, (s * 7, 0, 7), (s * 7, 0, 30), 2.4)
        rod(sleeve, rust, (s * 7, 0, 21), (s * 7, 0, 27), 2.8)
    barrel = child(sleeve, "barrel", 0, 0, 0)
    rod(barrel, iron, (0, 0, 1), (0, 0, 72), 7.8, 0.61, 12)
    for k in range(7):
        z = 14 + k * 5
        rod(barrel, tan, (0, 0, z), (0, 0, z + 2), 8.8 - 0.36 * k, 1, 12)
    for s in sides:
        box(barrel, cream, 5 * s, 0, 52, 3, 7, 27)
        box(barrel, lamp, 6.6 * s, 0, 52, 1, 2, 22)
    for z, length, color, radius in [
        (64, 8, sand, 7),
        (71, 3, brass, 7.4),
        (74, 1, black, 5),
        (75, 0.2, lamp, 3),
    ]:
        rod(barrel, color, (0, 0, z), (0, 0, z + length), radius, 1, 12)
    child(barrel, "flare", 0, 0, 76)
    return b


if __name__ == "__main__":
    export("zzz_votive_pall", pall(), 42, 65, 2)
    export("zzz_votive_aegis", aegis(), 44, 71, 2, (0, 29, 0))
    export("zzz_votive_relic", relic(), 69, 82, 2, (0, 36, 0))
    export("zzz_votive_matins", matins(), 43, 58, 2)
    sheet("strategy")
