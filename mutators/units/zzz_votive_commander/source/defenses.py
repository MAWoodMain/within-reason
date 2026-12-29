"""The Order of the Last Toll. Generate fortifications via python3 -B defenses.py."""

from votive import *
from base import drum, fork, plinth, watch
import regalia


def wall(p):
    # Flush end plates mate with adjacent blocks.
    shell(p, iron, [(-4, 16, -15, 15), (3, 16, -15, 15), (6, 15, -13, 13)])
    shell(p, sand, [(4, 16, -12, 12), (12, 14, -10, 10), (13, 12, -8, 8)])
    box(p, team, 0, 13, 0, 27, 2, 17)
    # Sloped glacis and paired gilded merlons. The fork is visible from above.
    for s in sides:
        x = s * 10
        box(p, olive, x, 10, 0, 9, 10, 25, 0.85)
        box(p, cream, x, 14.7, 0, 8, 3, 22, 0.75)
        box(p, brass, x, 16.4, 0, 6.6, 1, 18)
        for k in sides:
            box(p, iron, x, 6, k * 12, 8, 10, 6, 0.8)
            box(p, tan, x, 11, k * 12, 6.8, 1, 4.8)
            box(p, lamp, x, 7, k * 14.8, 1, 4.5, 0.4)
        box(p, red, 0, 8, s * 11.5, 10, 12, 2)
        for z in (-7, 0, 7):
            box(p, brass, s * 14.5, 8, z, 2.4, 7, 2, 0.55)
        box(p, tan, s * 2.3, 14.1, 2, 1.4, 0.55, 7)
    box(p, tan, 0, 14.1, -2, 6, 0.55, 1.4)
    box(p, tan, 0, 14.1, -4, 1.4, 0.55, 4)
    regalia.arch(p, 0, 2, 13, 12, 13)
    regalia.seal(p, 0, 7.4, 12.5, 7)
    fork(p, 0, 8, -12.6, 9)


def veil(p):
    watch(p)
    drum(p, iron, 27, 31, 6, 4)
    drum(p, tan, 30, 31, 5)
    rotor = child(p, "rotor", 0, 31, 0)
    drum(rotor, cream, 0, 2, 5, 3)
    # The muffled bell turns within a pair of resonating hoops.
    for i in range(2):
        rotor.add_ring(
            16,
            9,
            1.6,
            2.3,
            (0, 0, 0),
            uv(olive),
            uv(lamp),
            uv(tan),
            transform=lambda q: (q[0], q[2] + 10, -q[1])
            if i
            else (q[1], q[2] + 10, q[0]),
        )
    rod(rotor, brass, (0, 15, 0), (0, 19, 0), 0.85)
    regalia.bell(rotor, 0, 7.3, 0, 5.3)
    drum(rotor, lamp, 5.5, 6.3, 3.7, 4.5)
    for s in sides:
        box(rotor, team, s * 9, 10, 0, 2.5, 3, 4)
        box(rotor, lamp, s * 9, 10, 2, 1, 2, 0.5)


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
            rod(p, cream, (x, 23, z), (s * 5, 38, k * 5), 2.8, 0.67, 6)
            rod(p, brass, (x, 23, z), (s * 10, 30, k * 8), 3.1, 0.85, 6)
        regalia.arch(p, 0, 7, s * 17, 17, 29)
        box(p, olive, 0, 16, s * 15, 14, 20, 4)
        for x in (-4, 0, 4):
            h = 17 if x == 0 else 13
            box(p, lamp, x, 8 + h / 2, s * 17, 1.5, h, 1)
    drum(p, tan, 40, 42, 9, 11)
    drum(p, team, 42, 44, 11)
    rotor = child(p, "rotor", 0, 44, 0)
    drum(rotor, iron, 0, 3, 10, 9)
    # A suspended reference bell between the vanes of a giant split receiver.
    box(rotor, olive, 0, 4, 0, 34, 5, 8)
    box(rotor, team, 0, 3, 0, 29, 2, 9)
    for s in sides:
        box(rotor, brass, s * 15, 15, 0, 5, 21, 6, 0.85)
        box(rotor, cream, s * 15, 25, 0, 5, 3, 7)
        for j in range(4):
            box(rotor, sand, s * 10.8, 9 + j * 3.4, 0, 6, 2.7, 5)
            box(rotor, lamp, s * 10.8, 9 + j * 3.4, 2.5, 5, 1, 0.7)
        rod(rotor, steel, (s * 12, 4, -2), (s * 12, 22, -4), 0.95, n=5)
        box(rotor, lamp, s * 15, 15, 3, 1, 16, 0.5)
    rod(rotor, tan, (-15, 21, 0), (15, 21, 0), 0.95)
    regalia.bell(rotor, 0, 11, 0, 6.2)
    drum(rotor, lamp, 6.5, 7.5, 4)


def belfry(p):
    watch(p)
    t = child(p, "turret", 0, 33, 0)
    drum(t, olive, -6, -2, 7, 5)
    box(t, cream, 0, -1, 0, 6, 7, 9, 0.76)
    regalia.fork(t, 0, 1, 0, 7)
    box(t, lamp, 0, 1, 4, 4, 1.5, 1.5)
    pivot = child(t, "pivot", 0, 0, 0)
    rod(pivot, iron, (-7, 0, 0), (7, 0, 0), 2.5)
    for i, s in enumerate(sides, 1):
        pod = child(pivot, "tube" + str(i), 8 * s, 0, 0)
        # Rocket casings are reused vaulted furnace vents.
        rod(pod, sand, (0, 0, -10), (0, 0, 10), 4.5)
        for z, c in ((-9, brass), (-3, team), (4, cream), (8, tan)):
            rod(pod, c, (0, 0, z), (0, 0, z + 2), 4.9)
        box(pod, olive, 0, 4.2, -1, 6, 2, 17, 0.5)
        box(pod, team, 0, 5.3, -1, 3, 0.6, 14)
        box(pod, lamp, s * 4.5, 0, -1, 0.8, 1, 14)
        rod(pod, black, (0, 0, -10), (0, 0, -11), 3.6)
        rod(pod, rust, (0, 0, -11), (0, 0, -11.5), 2.2)
        rod(pod, black, (0, 0, 10), (0, 0, 11), 4)
        rod(pod, rust, (0, 0, 11), (0, 0, 14), 3, 0.2)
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
            box(p, brass, x, 15, z, 11, 2, 11)
            box(p, cream, x, 18, z, 10, 4, 10, 0.67)
            box(p, red, x, 10, z + k * 5, 8, 9, 2)
            if k > 0:
                regalia.seal(p, x, 10, z + 6, 6)
            else:
                fork(p, x, 10, z - 6, 7)
        for k in (-1, 0, 1):
            x = k * (r - 12) * 0.45
            rod(p, brass, (x, 6, s * (r - 3)), (x * 0.8, 16, s * (r - 9)), 1.7, n=4)
        box(p, olive, (r - 6) * s, 10, 0, 6, 9, r - 5, 0.8)
        for z in (-8, -4, 0, 4, 8):
            box(p, lamp, (r - 3) * s, 10, z, 1, 5, 1.25)
    t = child(p, "turret", 0, 29, 0)
    drum(t, iron, -10, -7, r - 12, r - 14)
    pivot = child(t, "pivot", 0, 0, 0)
    rod(pivot, steel, (-17, 0, 0), (17, 0, 0), 3)
    for s in sides:
        x = 16 * s
        # Fluted shoulders carry separate tracking forks on the flak battery.
        box(t, sand, x, 0, -4, 10, 19, 27, 0.88)
        box(t, brass, x, 9, -4, 10, 2, 28)
        box(t, cream, x, 11, -4, 10, 3, 26, 0.74)
        box(t, team, x, 12.5, -4, 6, 1, 18)
        if flak:
            regalia.fork(t, x, 10, -9, 15)
        else:
            for z in (-11, -6, -1):
                box(t, iron, x, 13, z, 7, 2, 2)
        regalia.arch(t, x, -7, 10, 9, 15)
        box(t, lamp, x, 0, 10, 2, 8, 1)
        rod(t, brass, (20 * s, 0, 0), (22 * s, 0, 0), 7, 0.89)
        rod(t, iron, (22 * s, 0, 0), (23 * s, 0, 0), 5)
        rod(t, team, (23 * s, 0, 0), (24 * s, 0, 0), 3.5)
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
            rod(tube, olive, (0, 0, 21), (0, 0, 26), 3.4)
            rod(tube, brass, (0, 0, 26), (0, 0, 28), 3.4, 1.25)
            rod(tube, lamp, (0, 0, 28), (0, 0, 28.2), 2.4)
            child(tube, "flare" + str(i), 0, 0, 28.3)
    else:
        for i, s in enumerate(sides, 1):
            tube = child(pivot, "tube" + str(i), 6 * s, 0, 0)
            box(tube, olive, 0, 0, -4, 11.8, 15, 24)
            box(tube, cream, 0, 8, -4, 10, 2, 20)
            box(tube, red, 0, 0, -16, 8, 12, 1)
            fork(tube, 0, 0, -16.5, 10)
            rod(tube, iron, (0, 0, 6), (0, 0, 40), 5, 0.81)
            for z in (9, 13, 17, 21):
                rod(tube, tan, (0, 0, z), (0, 0, z + 2), 5.6)
            rod(tube, sand, (0, 0, 29), (0, 0, 38), 5.5, 0.85)
            rod(tube, brass, (0, 0, 38), (0, 0, 41), 4.7, 1.25)
            rod(tube, tan, (0, 0, 41), (0, 0, 42), 5.9)
            rod(tube, black, (0, 0, 42), (0, 0, 42.1), 4.5)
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
