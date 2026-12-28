"""The Order of the Last Toll. Generate fortifications via python3 -B defenses.py."""

from votive import *
from base import drum, fork, plinth, watch


def wall(p):
    # Flush end plates mate with adjacent blocks.
    shell(p, iron, [(-4, 16, -15, 15), (3, 16, -15, 15), (6, 15, -13, 13)])
    box(p, sand, 0, 8, 0, 31, 10, 22, 0.91)
    box(p, team, 0, 13, 0, 28, 2, 16)
    for s in sides:
        box(p, cream, s * 10, 12, 0, 8, 8, 22, 0.91)
        box(p, tan, s * 10, 16, 0, 7, 1, 18)
        box(p, rust, 0, 8, s * 11, 8, 10, 2)
        box(p, brass, s * 15, 6, 0, 1.5, 2, 19)
        for z in (-6, 0, 6):
            box(p, iron, s * 14.7, 9.6, z, 1.8, 5, 3, 0.76)
            box(p, lamp, s * 15.4, 10, z, 0.6, 1.2, 1.5)
        fork(p, 0, 8, s * 12, 7)
        for k in sides:
            box(p, olive, k * 10, 6, s * 12, 9, 9, 5, 0.78)


def veil(p):
    watch(p)
    drum(p, iron, 27, 31, 6, 4)
    drum(p, tan, 30, 31, 5)
    rotor = child(p, "rotor", 0, 31, 0)
    drum(rotor, cream, 0, 2, 4, 3)
    drum(rotor, brass, 2, 10, 1.4)
    oval(rotor, lamp, 0, 10, 0, 4.2, 4.2, 4.2)
    # A cage of three oblique wire loops around the jammer.
    for j in range(3):
        a = j * pi / 3
        rotor.add_ring(
            16,
            9,
            1.8,
            1.8,
            (0, 0, 0),
            uv(tan),
            uv(iron),
            uv(cream),
            transform=lambda q: (
                q[0] * cos(a) - q[1] * sin(a),
                q[2] + 10,
                q[0] * sin(a) + q[1] * cos(a),
            ),
        )


def beacon(p):
    plinth(p, 22)
    drum(p, olive, 6, 15, 18, 12)
    drum(p, team, 15, 19, 12, 10)
    drum(p, sand, 19, 43, 9, 5)
    for s in sides:
        for k in sides:
            x, z = s * 12, k * 10
            box(p, sand, x, 13, z, 10, 17, 10, 0.83)
            box(p, tan, x, 22, z, 9, 2, 9)
            box(p, rust, x, 14, z + k * 4.5, 5, 12, 2)
            fork(p, x, 14, z + k * 5.5, 8)
            rod(p, cream, (x, 23, z), (s * 4, 41, k * 4), 2.5, 0.63)
    drum(p, tan, 40, 42, 9, 11)
    drum(p, team, 42, 44, 11)
    rotor = child(p, "rotor", 0, 44, 0)
    drum(rotor, iron, 0, 3, 10, 9)
    box(rotor, olive, 0, 4, 0, 34, 5, 7)
    for s in sides:
        box(rotor, tan, s * 15, 15, 0, 4, 20, 6)
        box(rotor, team, s * 15, 25, 0, 5, 3, 7)
        for j in range(5):
            box(rotor, cream, s * 10, 9 + j * 3, 0, 8, 2.5, 4)
            box(rotor, lamp, s * 10, 9 + j * 3, 2, 6, 1, 1)
        rod(rotor, steel, (s * 12, 4, -2), (0, 13, -6), 1.1)
    rod(rotor, brass, (0, 6, 0), (0, 14, 0), 1.5)
    rod(rotor, sand, (0, 14, -7), (0, 14, 3), 4, 0.85)
    rod(rotor, tan, (0, 14, 3), (0, 14, 5), 3.8)
    rod(rotor, lamp, (0, 14, 5), (0, 14, 7), 3, 0.5)


def belfry(p):
    watch(p)
    t = child(p, "turret", 0, 33, 0)
    drum(t, olive, -6, -2, 7, 5)
    box(t, cream, 0, 0, 0, 6, 10, 9, 0.76)
    box(t, tan, 0, 5, 0, 5, 1, 7)
    box(t, lamp, 0, 2, 4, 4, 1.5, 1.5)
    pivot = child(t, "pivot", 0, 0, 0)
    rod(pivot, iron, (-7, 0, 0), (7, 0, 0), 2.5)
    for i, s in enumerate(sides, 1):
        pod = child(pivot, "tube" + str(i), 8 * s, 0, 0)
        box(pod, sand, 0, 0, 0, 9, 9, 20, 0.97)
        box(pod, team, 0, 4.5, 0, 8, 1, 12)
        box(pod, cream, 0, 0, 7, 9.5, 9.5, 3)
        for z in (-6, 0):
            box(pod, tan, s * 4.5, 0, z, 1, 8, 2)
        rod(pod, iron, (0, 0, -10), (0, 0, -11), 3)
        rod(pod, brass, (0, 0, 10), (0, 0, 11), 4)
        rod(pod, rust, (0, 0, 11), (0, 0, 14), 3, 0.25)
        child(pod, "flare" + str(i), 0, 0, 14.1)


def bastion(p, flak):
    r = 30 if flak else 38
    plinth(p, r)
    drum(p, sand, 6, 15, r - 2, r - 9)
    drum(p, tan, 15, 17, r - 8)
    drum(p, team, 17, 19, r - 9, r - 11)
    for s in sides:
        for k in sides:
            x, z = s * (r - 11), k * (r - 11)
            box(p, olive, x, 10, z, 12, 13, 12, 0.76)
            box(p, cream, x, 17, z, 10, 4, 10, 0.77)
            box(p, rust, x, 10, z + k * 5, 8, 8, 2)
            fork(p, x, 10, z + k * 6, 6)
    t = child(p, "turret", 0, 29, 0)
    drum(t, iron, -10, -7, r - 12, r - 14)
    pivot = child(t, "pivot", 0, 0, 0)
    rod(pivot, steel, (-17, 0, 0), (17, 0, 0), 3)
    for s in sides:
        x = 16 * s
        box(t, sand, x, 0, -4, 9, 19, 27, 0.88)
        box(t, tan, x, 9, -4, 8, 2, 25)
        box(t, team, x, 11, -4, 8, 2, 21)
        if flak:
            # Slotted horns distinguish the flak battery at combat zoom.
            for z, h in ((-11, 11), (-6, 7)):
                box(t, cream, x, 12 + h / 2, z, 7, h, 4, 0.86)
                box(t, tan, x, 12 + h, z, 7, 2, 4)
                box(t, lamp, x, 13 + h, z, 5, 1, 2)
        else:
            box(t, cream, x, 13, -9, 8, 3, 9, 0.83)
        box(t, lamp, x, 3, 9, 6, 2, 2)
        rod(t, brass, (20 * s, 0, 0), (22 * s, 0, 0), 6, 0.89)
        rod(t, iron, (22 * s, 0, 0), (23 * s, 0, 0), 3)
        for y in (-5, 0, 5):
            box(t, iron, x, y, -17, 6, 2, 3)
    if flak:
        # Stagger the firing sequence diagonally.
        box(pivot, olive, 0, 0, -3, 22, 21, 12)
        box(pivot, rust, 0, 0, -9, 10, 16, 1)
        fork(pivot, 0, 0, -9.5, 12)
        for i, (x, y) in enumerate([(-5, 5), (5, -5), (5, 5), (-5, -5)], 1):
            tube = child(pivot, "tube" + str(i), x, y, 0)
            rod(tube, steel, (0, 0, 0), (0, 0, 26), 3.4, 0.74)
            for z in (6, 10, 14):
                rod(tube, tan, (0, 0, z), (0, 0, z + 2), 4)
            rod(tube, olive, (0, 0, 21), (0, 0, 28), 3.4, 1.25)
            rod(tube, lamp, (0, 0, 28), (0, 0, 28.2), 2.4)
            child(tube, "flare" + str(i), 0, 0, 28.3)
    else:
        for i, s in enumerate(sides, 1):
            tube = child(pivot, "tube" + str(i), 6 * s, 0, 0)
            box(tube, olive, 0, 0, -4, 11.8, 15, 24)
            box(tube, cream, 0, 8, -4, 10, 2, 20)
            rod(tube, iron, (0, 0, 6), (0, 0, 40), 5, 0.81)
            for z in (9, 13, 17, 21):
                rod(tube, tan, (0, 0, z), (0, 0, z + 2), 5.6)
            rod(tube, sand, (0, 0, 31), (0, 0, 40), 5.5)
            rod(tube, brass, (0, 0, 40), (0, 0, 42), 5.6)
            rod(tube, lamp, (0, 0, 42), (0, 0, 42.2), 3)
            child(tube, "flare" + str(i), 0, 0, 42.3)


if __name__ == "__main__":
    for name, build, radius, height, tier in [
        ("wall", wall, 23, 17, 1),
        ("belfry", belfry, 25, 39, 1),
        ("rampart", lambda p: bastion(p, False), 49, 44, 2),
        ("choir", lambda p: bastion(p, True), 43, 54, 2),
        ("beacon", beacon, 41, 71, 2),
        ("veil", veil, 30, 51, 1),
    ]:
        base = lib.PieceMesh("base")
        build(base)
        export("zzz_votive_" + name, base, radius, height, tier)
    sheet("defenses")
