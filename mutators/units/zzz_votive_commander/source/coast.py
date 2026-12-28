"""Offshore stations of the Order. Regenerate with python3 -B coast.py."""

from votive import *
from base import drum, fork


def deck(p, r):
    """Octagonal pontoons. The painted waterline is y=0."""
    shell(p, iron, [(-6, r - 4, 4 - r, r - 4), (-2, r, -r, r), (2, r, -r, r)], 0.56)
    shell(p, sand, [(2, r, -r, r), (6, r - 3, 3 - r, r - 3)], 0.56)
    drum(p, brass, 6, 7, r - 4)
    drum(p, olive, 7, 8, r - 5)
    for s in sides:
        for k in sides:
            x, z = s * r * 0.65, k * r * 0.65
            box(p, iron, x, 0, z, 12, 8, 12)
            box(p, cream, x, 5, z, 12, 5, 12, 0.8)
            box(p, team, x, 8, z, 10, 2, 10, 0.82)
            box(p, rust, x, 4, z + k * 5.7, 6, 3, 1)
            box(p, lamp, x + s * 5.6, 4, z, 1, 1.2, 7)
        box(p, tan, 0, 2, s * r, r * 0.75, 2, 1)
        for i in range(-2, 3):
            box(p, black, s * (r - 1), 3, i * 2.8, 2, 2, 1.4)


def buoy(p):
    deck(p, 17)
    drum(p, cream, 8, 12, 11, 8)
    drum(p, sand, 12, 26, 8, 5)
    drum(p, team, 16, 19, 8, 7)
    drum(p, tan, 26, 28, 7)
    drum(p, lamp, 28, 30, 6)
    array = child(p, "rotor", 0, 30, 0)
    box(array, olive, 0, 2, 0, 29, 4, 7, 0.89)
    for s in sides:
        rod(p, brass, (0, 8, s * 12), (0, 25, s * 5), 1.3)
        box(array, tan, 11 * s, 10, 0, 5, 14, 7, 0.72)
        box(array, cream, 11 * s, 18, 0, 3.7, 2, 5)
        for y in (5, 8, 11, 14):
            box(array, lamp, 11 * s, y, 3.1, 3, 1, 1)
        rod(array, steel, (11 * s, 15, 0), (0, 12, 0), 0.8)
    # The scanning head carries a suspended bronze bell.
    drum(array, brass, 6, 11, 5, 2)
    drum(array, tan, 5, 6, 5.4)
    oval(array, lamp, 0, 11, 0, 2, 2, 2)


def reef(p):
    deck(p, 21)
    drum(p, rust, 8, 11, 14, 13)
    drum(p, sand, 11, 15, 12, 10)
    drum(p, tan, 15, 17, 9, 7)
    p.add_dome(5, 4, (0, 17, 0), uv_rect=uv(lamp))
    for s in sides:
        box(p, cream, s * 13, 12, 0, 6, 9, 9, 0.64)
        box(p, rust, s * 13, 17, 0, 4, 2, 6)
        box(p, team, 0, 10, s * 15, 14, 5, 8, 0.8)
    # Launch from below the pontoon, even in shallow water.
    drum(p, brass, -8, -6, 9)
    head = child(p, "turret", 0, -11, 0)
    barrel = child(head, "barrel", 0, 0, 0)
    rod(barrel, olive, (0, 0, -10), (0, 0, 19), 4)
    for z in (-9, 0, 9, 18):
        rod(barrel, tan, (0, 0, z), (0, 0, z + 2), 4.4)
    rod(barrel, black, (0, 0, 20), (0, 0, 20.5), 3)
    child(barrel, "flare", 0, 0, 21)


def battery(p, flak):
    deck(p, 21 if flak else 28)
    drum(p, sand, 8, 15, 14 if flak else 20, 11 if flak else 16)
    drum(p, tan, 15, 17, 12 if flak else 17)
    head = child(p, "turret", 0, 23, 0)
    pivot = child(head, "pivot", 0, 0, 0)
    shell(head, olive, [(-6, 11, -10, 7), (1, 11, -11, 7), (6, 9, -10, 3)])
    box(head, team, 0, 6, -4, 13, 2, 10, 0.88)
    box(head, lamp, 0, 2, 6, 12, 1.2, 2)
    for s in sides:
        box(head, cream, s * 9, 0, -3, 5, 12, 14, 0.8)
        box(head, rust, s * 9, 6, -3, 4, 1, 10)
        rod(head, tan, (s * 10, 0, 0), (s * 14, 0, 0), 4)
        if flak:
            box(head, sand, s * 7, 10, -6, 5, 10, 6, 0.77)
            box(head, lamp, s * 7, 15, -6, 3, 2, 4)
        else:
            box(p, cream, 0, 10, 21 * s, 22, 7, 9, 0.8)
            for j in range(-2, 3):
                box(p, iron, j * 3.5, 14, s * 21, 2, 1, 5)
        tube = child(pivot, "tube" + str(1 if s < 0 else 2), s * 16, 0, 0)
        box(tube, sand, 0, 0, -1, 8, 9, 17, 0.84)
        box(tube, team, 0, 5, -1, 7, 2, 13)
        box(tube, tan, 0, 0, -9, 8, 7, 3)
        length = 16 if flak else 30
        radius = 2 if flak else 3.2
        rod(tube, steel, (0, 0, 6), (0, 0, length), radius, 0.8)
        for z in range(7, length - 3, 4):
            rod(tube, brass, (0, 0, z), (0, 0, z + 2), radius * 1.08)
        rod(tube, cream, (0, 0, length - 3), (0, 0, length + 2), radius * 1.25, 0.9)
        rod(tube, black, (0, 0, length + 2), (0, 0, length + 2.4), radius * 0.83)
        child(tube, "flare" + str(1 if s < 0 else 2), 0, 0, length + 3)


def anchor(p):
    deck(p, 20)
    drum(p, cream, 8, 11, 14, 10)
    drum(p, olive, 11, 25, 10, 7)
    drum(p, tan, 24, 26, 9)
    for s in sides:
        box(p, rust, 0, 17, s * 8, 8, 12, 3)
        fork(p, 0, 17, s * 9.5, 9)
        rod(p, team, (s * 14, 8, 0), (s * 7, 23, 0), 3)
    head = child(p, "turret", 0, 32, 0)
    barrel = child(head, "barrel", 0, 0, 0)
    for s in sides:
        box(head, sand, s * 9, -1, 0, 6, 14, 11, 0.85)
        box(head, tan, s * 9, 6, 0, 5, 2, 10)
        rod(head, steel, (s * 5, 0, 0), (s * 12, 0, 0), 3)
        # Open pincers around the nano emitter.
        box(barrel, cream, s * 5, 0, 9, 4, 7, 18, 0.8)
        box(barrel, tan, s * 5, 0, 17, 4.5, 7, 4)
        box(barrel, lamp, s * 5, 0, 19, 2, 5, 1)
    rod(barrel, iron, (0, 0, -8), (0, 0, 8), 6)
    rod(barrel, team, (0, 0, -6), (0, 0, 1), 6.5)
    rod(barrel, lamp, (0, 0, 8), (0, 0, 14), 3.2, 0.66)
    child(barrel, "flare", 0, 0, 15)


def font(p):
    # Sealed accumulator anchored to the seabed.
    shell(p, iron, [(-2, 28, -28, 28), (3, 28, -28, 28), (6, 25, -25, 25)], 0.5)
    drum(p, sand, 6, 15, 21)
    drum(p, team, 15, 18, 21)
    drum(p, tan, 18, 19, 21, 20)
    p.add_dome(20, 10, (0, 19, 0), uv_rect=uv(cream))
    for s in sides:
        for k in sides:
            x, z = s * 18, k * 18
            rod(p, olive, (x, 5, z), (x, 20, z), 6)
            rod(p, brass, (x, 20, z), (x, 23, z), 6, 0.83)
            rod(p, team, (x, 23, z), (x, 24, z), 4.6)
            rod(p, tan, (x, 22, z), (x * 0.25, 29, z * 0.25), 1.4)
        box(p, sand, 0, 11, 23 * s, 18, 14, 10, 0.78)
        box(p, lamp, 0, 11, 28 * s, 12, 2, 1.5)
        box(p, rust, 23 * s, 11, 0, 9, 13, 14, 0.8)
    drum(p, olive, 27, 30, 9)
    drum(p, tan, 30, 31, 8)
    drum(p, lamp, 31, 32, 5)


def current(p):
    deck(p, 37)
    drum(p, tan, 8, 10, 23, 20)
    drum(p, glass, 10, 27, 17, 13)
    core = child(p, "rotor", 0, 10, 0)
    for i in range(8):
        a = i * pi / 4

        def spoke(r, h, angle):
            return (r * cos(angle), h, r * sin(angle))

        rod(core, cream, spoke(18, 0, a), spoke(14, 19, a + 0.5), 2, 0.83)
        rod(core, lamp, spoke(17, 0, a + 0.25), spoke(14, 19, a + 0.75), 1.4)
        rod(core, tan, spoke(6, 20, a), spoke(17, 24, a + 0.55), 2.6, 0.7, n=5)
    drum(core, team, 17, 20, 16)
    drum(core, brass, 20, 26, 7, 5)
    core.add_dome(5, 3, (0, 26, 0), uv_rect=uv(lamp))
    for s in sides:
        x = s * 27
        box(p, sand, x, 23, 0, 15, 35, 27, 0.77)
        box(p, team, x, 41, 0, 12, 4, 21)
        box(p, tan, x, 44, 0, 13, 2, 23)
        for k in sides:
            box(p, cream, x, 49, k * 7, 10, 8, 7, 0.72)
            box(p, lamp, x, 54, k * 7, 7, 2, 5)
            box(p, olive, x, 19, k * 17, 12, 21, 11, 0.74)
            rod(p, brass, (x, 29, k * 17), (x, 41, k * 7), 2)
            box(p, rust, x, 19, k * 22, 8, 15, 3)
            fork(p, x, 19, k * 23.5, 11)
        for y in range(14, 38, 5):
            box(p, iron, s * 34, y, 0, 3, 2, 16)
        box(p, cream, 0, 12, s * 28, 30, 10, 13, 0.85)
        for j in (-1, 0, 1):
            box(p, glass, j * 8, 17, s * 28, 6, 1, 10)
            box(p, lamp, j * 8, 12, s * 34, 5, 2, 2)


if __name__ == "__main__":
    for name, build, radius, height, tier, mid in [
        ("buoy", buoy, 32, 49, 1, 20),
        ("reef", reef, 30, 21, 1, 3),
        ("breakwater", lambda p: battery(p, False), 41, 30, 1, 12),
        ("halo", lambda p: battery(p, True), 33, 39, 1, 16),
        ("anchor", anchor, 32, 39, 1, 16),
        ("font", font, 38, 32, 1, 16),
        ("current", current, 53, 55, 2, 24),
    ]:
        model = lib.PieceMesh("base")
        build(model)
        export("zzz_votive_" + name, model, radius, height, tier, (0, mid, 0))
    sheet("coast")
