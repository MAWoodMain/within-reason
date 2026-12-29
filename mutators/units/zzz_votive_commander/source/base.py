"""The Order of the Last Toll infrastructure. Regenerate with python3 -B base.py."""

from votive import *
from regalia import arch, bell, seal, fork as resonator


def plinth(p, r):
    # A common stepped foundation, recessed lights and a bronze sill.
    shell(p, iron, [(-2, r, -r, r), (2, r, -r, r), (4, r - 2, 2 - r, r - 2)], 0.43)
    shell(p, olive, [(4, r - 2, 2 - r, r - 2), (6, r - 3, 3 - r, r - 3)], 0.43)
    for s in sides:
        box(p, tan, 0, 2, s * (r - 1), r, 1.3, 3)
        box(p, black, 0, 2, s * (r + 0.4), r * 0.68, 1.5, 0.5)
        box(p, lamp, 0, 2, s * (r + 0.62), r * 0.52, 0.85, 0.45)


def drum(p, c, low, high, r, top=None):
    p.add_prism(12, r, r if top is None else top, low, high, uv_side=uv(c))


def fork(p, x, y, z, h):
    """Tuning fork crest on the face of a structural pier."""
    box(p, tan, x, y - h * 0.28, z, h * 0.15, h * 0.45, 0.5)
    box(p, tan, x, y - h * 0.04, z, h * 0.55, h * 0.13, 0.5)
    for s in sides:
        box(p, tan, x + s * h * 0.21, y + h * 0.23, z, h * 0.13, h * 0.54, 0.5)


def lancet(p, x, y, z, w, h):
    """Glazed pointed furnace window with a lit mullion."""
    box(p, glass, x, y + h * .29, z, .84 * w, h * .58, w * .08)
    box(p, glass, x, y + h * .71, z, .74 * w, h * .32, w * .08, .16)
    arch(p, x, y, z, w, h)
    box(p, lamp, x, y + h * .38, z, .13 * w, h * .72, w * .11)


def solar(p):
    plinth(p, 38)
    shell(p, sand, [(6, 34, -34, 34), (9, 30, -30, 30), (17, 10, -10, 10)], 0.68)
    # Each collector has three bands of blue-black photovoltaic tiles.
    for i in range(4):
        a = i * pi / 2

        def pos(u, r):
            return (u * cos(a) + r * sin(a), 22 - r * 0.39, r * cos(a) - u * sin(a))

        for c, left, right in ((tan, -1, 1), (glass, -0.94, 0.94)):
            for r0, r1 in (
                [(10, 37)] if c == tan else [(11, 18), (18.5, 26.5), (27, 35.8)]
            ):

                def pt(f, r):
                    x, y, z = pos(f * (9 + (r - 10) * 13 / 27), r)
                    return (x, y + (0 if c == tan else 0.22), z)

                panel(
                    p,
                    c,
                    [pt(left, r0), pt(right, r0), pt(right, r1), pt(left, r1)],
                    (0, 1, 0),
                )
        # Stained glass ogives leave the broad lower cells free to track sunlight.
        for s in sides:
            rod(p, tan, pos(0, 10), pos(s * 9, 18), .85, n=4)
            rod(p, tan, pos(s * 9, 18), pos(s * 15, 37), .85, n=4)
            rod(p, team, pos(0, 18), pos(s * 7.5, 27), 1.1, n=4)
        for j in (-1, 0, 1):
            rod(
                p,
                tan if abs(j) == 1 else steel,
                pos(j * 9, 10),
                pos(j * 22, 37),
                0.76 if abs(j) == 1 else 0.43,
                n=4,
            )
        rod(p, team, pos(-22, 37), pos(22, 37), 1.72, n=6)
        for s in sides:
            rod(p, cream, pos(s * 22, 37), pos(s * 20, 37), 2.2, n=6)
    for s in sides:
        for k in sides:
            x, z = s * 24, k * 24
            box(p, cream, x, 10, z, 7, 10, 7, 0.74)
            box(p, tan, x, 15, z, 6, 1, 6)
            box(p, team, x, 17, z, 5, 4, 5, .24)
            rod(p, brass, (x, 14, z), (s * 9, 19, k * 9), 1.55, .75, 5)
            box(p, lamp, x, 11, z + 3 * k, 1.7, 6, 1.5)
    drum(p, team, 17, 18.5, 12, 10)
    drum(p, lamp, 18.5, 19, 9)
    bell(p, 0, 19, 0, 6.4)


def extractor(p, advanced):
    plinth(p, 30)
    # Retain the drill mounting and roof clearance below the new cast crown.
    h = 46 if advanced else 34
    drum(p, brass, 6, 8, 12, 11)
    drum(p, black, 8, 8.3, 9)
    rotor = child(p, "rotor", 0, 8, 0)
    drum(rotor, iron, 0, h - 16, 4.6)
    # Two bright helical cutting flutes wind around the spindle.
    for j in sides:

        def flute(i):
            return (j * 5 * sin(i * pi / 4), i * 1.65, j * 5 * cos(i * pi / 4))

        for i in range((h - 16) // 2 + 1):
            rod(rotor, tan, flute(i), flute(i + 1), 1.65, n=5)
    for s in sides:
        if not advanced:
            box(p, olive, 0, 7, s * 21, 23, 5, 9, 0.8)
            box(p, team, 0, 10, s * 21, 14, 1, 6)
        x = 15 * s
        box(p, sand, x, h / 2 - 2, 0, 13, h - 10, 18, 0.88)
        for k in sides:
            box(p, cream, x, 15, 10 * k, 10, 20, 10, 0.75)
            box(p, brass, x, 25, 10 * k, 7.8, 2, 8)
            rod(p, steel, (x, 22, 10 * k), (x, h - 7, k * 6), 2.4)
            if advanced:
                box(p, olive, 21 * s, 14, 16 * k, 11, 20, 11, 0.83)
                rod(p, team, (s * 21, 24, k * 16), (s * 21, 33, k * 16), 4.6)
                rod(p, tan, (s * 21, 33, k * 16), (s * 21, 35, k * 16), 4.6, 0.8)
                rod(p, brass, (s * 21, 35, k * 16), (s * 15, h - 7, k * 5), 1.4)
        box(p, brass, s * 21, h - 10, 0, 2, 12, 10)
        for y in (-13, -10, -7):
            box(p, lamp if y == -10 else iron, s * 22, h + y, 0, 1, 2, 7)
        box(p, team, s * 21, 11, 0, 3, 10, 9, 0.85)
        for k in sides:
            # Drill guides are cathedral windows looking onto the screw.
            lancet(p, x, 9, k * 15, 9, 16)
        arch(p, 0, 6, s * 9, 21, h - 10)
    shell(p, olive, [(h - 11, 19, -8, 8), (h - 7, 21, -10, 10)])
    shell(p, team, [(h - 7, 21, -10, 10), (h - 3, 18, -8, 8)])
    drum(p, tan, h - 3, h - 1, 7, 6)
    bell(p, 0, h - 1, 0, 6 if advanced else 4.9)
    for s in sides:
        box(p, cream, 13 * s, h - 3, 0, 7, 4, 15, 0.83)
        if advanced:
            resonator(p, 13 * s, h - 2, 0, 14)
        else:
            box(p, sand, 13 * s, h + 1, 0, 6, 5, 13, .27)
            box(p, lamp, 13 * s, h + 4, 0, 2, 1, 4)


def tide(p):
    p.add_ring(16, 15, 5, 9, (0, 1, 0), uv(olive), uv(iron), uv(tan))
    p.add_ring(16, 15, 4, 2, (0, 6, 0), uv(cream), uv(lamp), uv(sand))
    for s in sides:
        x = s * 17
        box(p, iron, x, -1, 0, 10, 8, 39, 1.08)
        box(p, sand, x, 6, 0, 10, 7, 39, 0.85)
        box(p, team, x, 10, 0, 9, 2, 20, 0.89)
        for j in range(-2, 3):
            box(p, tan, x + s * 4.45, 6, 3 * j, 1.3, 5, 1.6)
        for k in sides:
            box(p, cream, x, 10, 14 * k, 8, 4, 8, 0.79)
            box(p, rust, x, 6, 19 * k, 8, 4, 2)
        resonator(p, x, 11, -14, 12)
        rod(p, brass, (x, 11, -11), (x, 11, 11), .9, n=5)
        for d in sides:
            rod(p, brass, (x + d*3, 12, 11), (x + d*3, 12, -11), .75, n=5)
        lancet(p, x, 3, 20, 8, 9)
        rod(p, steel, (x, 0, 0), (0, -5, 0), 1.7)
    rotor = child(p, "rotor", 0, 0, 0)
    drum(rotor, iron, -8, 9, 4)
    bell(rotor, 0, 9, 0, 7)
    for i in range(8):
        a = i * pi / 4
        rod(
            rotor,
            steel,
            (2 * cos(a), 4, 2 * sin(a)),
            (10 * cos(a + 0.4), 7, 10 * sin(a + 0.4)),
            1.5,
            1.35,
            n=4,
        )


def reactor(p):
    plinth(p, 46)
    drum(p, olive, 6, 11, 31, 29)
    drum(p, brass, 11, 14, 27, 24)
    drum(p, black, 14, 15, 22)
    core = child(p, "rotor", 0, 15, 0)
    drum(core, lamp, 0, 19, 13, 10)
    # The great cast bell forms the upper housing of the reactor.
    drum(core, team, 17, 19, 14)
    bell(core, 0, 19, 0, 13)
    for i in range(8):
        a = i * pi / 4
        rod(
            core,
            olive,
            (15 * cos(a), 0, 15 * sin(a)),
            (11 * cos(a + 0.4), 18, 11 * sin(a + 0.4)),
            2.4,
            0.81,
            n=5,
        )
    for s in sides:
        for k in sides:
            # Paired belfries, each with its own heat exchanger and split crown.
            x, z = s * 26, k * 21
            box(p, sand, x, 20, z, 20, 30, 20, 0.73)
            box(p, tan, x, 35, z, 15, 2, 15)
            box(p, team, x, 38, z, 14, 4, 14, 0.91)
            resonator(p, x, 39, z, 15)
            box(p, olive, x, 17, z + k * 11, 12, 25, 10, 0.83)
            lancet(p, x, 8, z + k * 16, 11, 20)
            rod(p, cream, (x, 30, k * 32), (x, 35, k * 23), 3, .5, 5)
            box(p, brass, x, 30, z + k * 11, 10, 2, 9)
            rod(p, tan, (x, 29, z), (s * 13, 9, k * 10), 2.3)
            for y in (11, 15, 19, 23, 27):
                box(p, iron, x + s * 8.6, y, z, 3, 2, 11)
        box(p, olive, 0, 10, s * 36, 30, 9, 12, 0.82)
        arch(p, 0, 8, 23 * s, 49, 26)
        box(p, team, 0, 15, s * 36, 22, 2, 8)
        for j in (-1, 0, 1):
            box(p, lamp, j * 7, 11, s * 41.6, 5, 1, 1)
        box(p, cream, s * 35, 11, 0, 13, 12, 24, 0.84)
        for j in range(-2, 3):
            box(p, iron, s * 35, 17, 3.5 * j, 8, 1, 2)


def watch(p):
    plinth(p, 14)
    shell(p, sand, [(6, 11, -11, 11), (12, 9, -9, 9), (24, 7, -7, 7)], 0.46)
    for s in sides:
        box(p, cream, 9 * s, 11, 0, 5, 14, 10, 0.8)
        box(p, tan, 9 * s, 19, 0, 4, 2, 8)
        box(p, rust, 0, 15, s * 9, 8, 14, 2)
        arch(p, 0, 7, s * 10, 11, 16)
        rod(p, brass, (s * 11, 6, 0), (s * 8, 23, 0), 2, .6, 5)
    seal(p, 0, 14, 10, 7.3)
    fork(p, 0, 14, -10, 10)
    drum(p, tan, 23, 25, 9)
    drum(p, team, 25, 27, 9, 7)


def radar(p):
    watch(p)
    drum(p, steel, 27, 35, 3)
    drum(p, tan, 33, 35, 5)
    array = child(p, "rotor", 0, 35, 0)
    box(array, sand, 0, 2, 0, 25, 4, 6, 0.95)
    for s in sides:
        # Split waveguides carry receiver strips on both faces of the yoke.
        box(array, tan, s * 10.6, 8, 0, 4, 12, 5, 0.8)
        box(array, cream, s * 10.6, 14, 0, 3.5, 2, 4)
        box(array, team, s * 8, 8, 0, 3, 9, 5.3)
        for y in (6, 8, 10):
            box(array, lamp, s * 8, y, 0, 2.6, .8, 5.8)
    rod(array, iron, (-10, 14, 0), (10, 14, 0), .74)
    bell(array, 0, 7, 0, 4.8)


def tower(p):
    watch(p)
    turret = child(p, "turret", 0, 31, 0)
    shell(turret, olive, [(-5, 8, -8, 4), (1, 10, -10, 5), (5, 8, -8, 3)])
    for s in sides:
        box(turret, team, s * 9, 0, -2, 5, 10, 13, 0.86)
        box(turret, cream, s * 9, 6, -2, 5, 2, 12, 0.83)
        rod(turret, tan, (s * 11, 0, 0), (s * 12, 0, 0), 3)
        rod(turret, iron, (s * 12, 0, 0), (s * 12.6, 0, 0), 2.1)
        rod(turret, lamp, (s * 12.6, 0, 0), (s * 13, 0, 0), 1.1)
        box(turret, lamp, s * 8, 1, 4.5, 3, 1, 1)
        rod(turret, brass, (s * 7, 6, -7), (s * 9, 4, 4), 1.3, .75, 5)
        box(turret, sand, s * 9, 7.3, -3, 4, 2, 10, .25)
        box(turret, brass, s * 9, 8, -3, 1.5, 1, 5)
    box(turret, tan, 0, 5, -3, 10, 1, 7)
    box(turret, prayer, 0, 1, -9.8, 12, 4, 1)
    for j in range(-2, 3):
        box(turret, iron, 1.8 * j, 5.5, -3, 1.1, 0.5, 5)
    barrel = child(turret, "barrel", 0, 0, 0)
    rod(barrel, steel, (0, 0, 0), (0, 0, 18), 3.4, 0.75)
    for z in (5, 7, 9, 11):
        rod(barrel, tan, (0, 0, z), (0, 0, z + 1), 3.6)
    rod(barrel, iron, (0, 0, 14), (0, 0, 19), 4, 0.85)
    rod(barrel, tan, (0, 0, 17), (0, 0, 18.8), 3.4, 1.19)
    for s in sides:
        box(barrel, tan, 4 * s, 0, 15, 1.5, 3, 9)
        box(barrel, lamp, 4.7 * s, 0, 15, .4, 1.1, 7)
    rod(barrel, lamp, (0, 0, 19), (0, 0, 19.1), 2.1)
    child(barrel, "flare", 0, 0, 19.2)


if __name__ == "__main__":
    for name, build, radius, height, tier in [
        ("solar", solar, 48, 26, 1),
        ("tide", tide, 31, 23, 1),
        ("mex", lambda p: extractor(p, False), 40, 40, 1),
        ("moho", lambda p: extractor(p, True), 44, 56, 2),
        ("tower", tower, 26, 38, 1),
        ("radar", radar, 30, 50, 1),
        ("reactor", reactor, 60, 52, 2),
    ]:
        base = lib.PieceMesh("base")
        build(base)
        export("zzz_votive_" + name, base, radius, height, tier)
    sheet("base")
