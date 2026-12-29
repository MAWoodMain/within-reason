"""Run python3 -B source/navy.py to export both Dock hulls and their build pictures."""
from votive import (
    black, box, brass, child, cream, export, iron, lamp, lib, olive, oval, panel,
    rod, rust, sand, sheet, shell, sides, steel, tan, team,
)

from regalia import arch, bell, seal


def lancet(p, x, y, z, w, h, glass=lamp):
    """Inlaid pointed windows on a flat port or starboard armor plate."""
    side = 1 if x > 0 else -1
    for depth, scale, color in ((.02, 1, brass), (.04, .74, black), (.06, .45, glass)):
        a = w * scale / 2
        bottom = y + (1-scale)*h*.35
        tip = y + h - (1-scale)*h*.35
        top = tip - .25*h*scale
        for outline in (((-a, bottom), (a, bottom), (a, top), (-a, top)),
                        ((-a, top), (a, top), (0, tip), (0, tip))):
            panel(p, color, [(x + side*depth*w, level, z+t) for t, level in outline], (side, 0, 0))


def vent(p, x, y, z, radius):
    rod(p, brass, (x, y, z + 1), (x, y, z - 2), radius, .92)
    rod(p, black, (x, y, z - 2), (x, y, z - 2.4), radius * .8)
    rod(p, lamp, (x, y, z - 2.4), (x, y, z - 2.6), radius * .53)


def cutter():
    hull = lib.PieceMesh("base")
    # The two gilded blades of the bow form a tuning fork when seen from above.
    for s in sides:
        p = child(hull, "pontoon" + ("l" if s < 0 else "r"), s * 10, 0, 0)
        shell(p, iron, [(-5, 3, -25, 22), (0, 5, -28, 29)])
        shell(p, sand, [(0, 5, -28, 29), (5, 5, -28, 32), (7, 4, -26, 30)])
        shell(p, tan, [(4, 5.2, -27, 32), (5.2, 5.2, -27, 32)])
        shell(p, cream, [(6, 4.6, 11, 31), (9, 3.7, 14, 27), (10, 3, 15, 26)])
        shell(p, team, [(6, 4.9, -24, 10), (8, 3.7, -25, 9)])
        # Plated ram with two exposed induction shoes on each pontoon.
        for i in range(3):
            box(p, rust, 0, 8.2, i * 2 - 20, 7.5, .7, 1)
            lancet(p, 5*s, .5, i*6-3, 4, 3.5)
        for x in sides:
            box(p, brass, x * 2.5, 10, 21, 1.7, 2, 13, .68)
            box(p, lamp, x * 2.5, 11, 21, .66, .2, 10)
        box(p, tan, 0, 9.9, 15, 6, 1.3, 1.2)
        # Brass ribs and side running lights divide the long team panels.
        for z in (-10, 6):
            box(p, tan, 0, 8, z, 8.5, 1, 1)
            box(p, brass, s * 4.3, 6.5, z, 1.2, 3.5, 1)
        box(p, olive, 0, 8.2, -2, 4, .5, 9, .84)
        box(p, lamp, 0, 8.5, -2, 1, .3, 6)
        box(p, lamp, 0, 6, 31, 4, 1, 1)
        vent(p, 0, 1, -28, 4)
    shell(hull, olive, [(1, 8, -23, 9), (6, 9, -25, 12), (8, 8, -22, 10)])
    # Bridge, bell frame and a suspended clapper.
    shell(hull, sand, [(8, 8, -22, -7), (14, 6, -21, -10)])
    shell(hull, black, [(14, 6, -21, -10), (17, 6, -21, -10)])
    box(hull, lamp, 0, 15.5, -10, 9, 1.3, .5)
    shell(hull, cream, [(17, 7, -22, -9), (19, 6, -21, -11)])
    arch(hull, 0, 18, -17, 12, 14)
    bell(hull, 0, 22, -17, 4)
    rod(hull, brass, (0, 26, -17), (0, 30, -17), .45)
    for s in sides:
        x = 6 * s
        box(hull, olive, x, 22, -17, 2.1, 12, 4, .7)
        box(hull, tan, x, 28, -17, 2.4, 2, 4)
        box(hull, lamp, x, 23, -15.1, .75, 7, .44)
        box(hull, lamp, x, 15.5, -15, .5, 1.3, 6)
        for z in (-19, -15, -11):
            box(hull, brass, s * 6, 15.5, z, .8, 3, .65)
        rod(hull, cream, (x, 23, -17), (s*10, 8, -11), .9, 1.7, 5)
    box(hull, olive, 0, 10.9, -8.65, 7.5, 6, 3.3)
    seal(hull, 0, 10.9, -7, 6)
    # Two independent recoil slides on the same elevating trunnion.
    rod(hull, brass, (0, 8, 10), (0, 10, 10), 7)
    turret = child(hull, "turret", 0, 13, 10)
    shell(turret, sand, [(-3, 7, -7, 5), (2, 7, -6, 5), (5, 5, -6, 3)])
    box(turret, team, 0, 5, -1, 8, .5, 6)
    pivot = child(turret, "pivot", 0, 0, 4)
    for i, s in enumerate(sides, 1):
        box(turret, tan, 6.7 * s, 0, 0, 1.5, 6, 9, .8)
        rod(turret, brass, (6.5*s, 0, 0), (8*s, 0, 0), 2.6)
        rod(turret, lamp, (8*s, 0, 0), (8.3*s, 0, 0), 1.3)
        tube = child(pivot, "tube" + str(i), s * 2.7, 0, 0)
        rod(tube, iron, (0, 0, -1), (0, 0, 14), 2.3, .62)
        rod(tube, cream, (0, 0, 1), (0, 0, 7), 2.4, .77)
        rod(tube, brass, (0, 0, 12), (0, 0, 15), 2)
        rod(tube, black, (0, 0, 15), (0, 0, 15.2), 1.4)
        child(tube, "flare" + str(i), 0, 0, 15.3)
    child(hull, "wake", 0, 0, -27)
    return hull


def diver():
    hull = lib.PieceMesh("base")
    # A manta profile. Swept hydroplanes brace the twin impeller pods.
    rod(hull, olive, (0, 0, -24), (0, 0, -8), 3, 3, 12)
    rod(hull, sand, (0, 0, -8), (0, 0, 15), 9, .91, 12)
    rod(hull, tan, (0, 0, 14), (0, 0, 16), 8.6, .94, 12)
    oval(hull, cream, 0, 0, 15, 8, 8, 12, 12)
    # Ballast hood and the keel listening port below the foundry seal.
    box(hull, olive, 0, .8, 25.8, 9, 9, 2.4, .73)
    seal(hull, 0, 1.9, 27, 6)
    box(hull, black, 0, -2.5, 26.2, 8, 3.5, 2)
    box(hull, lamp, 0, -2.5, 27.2, 6, 1, .3)
    for s in sides:
        x = 13 * s
        rod(hull, sand, (s * 5, 0, 5), (x, 0, -8), 7, .7)
        rod(hull, tan, (x, 0, -5), (s * 22, 0, -16), 3.4, .22)
        rod(hull, olive, (x, 0, -20), (x, 0, 4), 4.2, .88)
        rod(hull, team, (x, 0, -13), (x, 0, -2), 4.4)
        oval(hull, cream, x, 0, 4, 3.7, 3.7, 6)
        vent(hull, x, 0, -20, 4.2)
        # Swept dorsal fins have a bronze leading edge and fluted root.
        rod(hull, olive, (x, 2, -13), (x, 10, -20), 3.4, .38, 5)
        rod(hull, tan, (x, 3, -10), (x, 10, -19), 1.2, .68, 5)
        for z in (-12, -3):
            rod(hull, brass, (x, 0, z), (x, 0, z+1), 4.62)
        # The sonar head is a horizontal fork straddling the pressure hull.
        rod(hull, tan, (x, 0, 6), (s*10, 0, 17), 2.1, .6)
        rod(hull, lamp, (s*10, 0, 17), (s*10, 0, 19), 1.3, .6)
    shell(hull, sand, [(6, 5, -10, 9), (11, 4, -7, 5)])
    shell(hull, team, [(11, 4, -7, 5), (13, 3, -6, 4)])
    box(hull, black, 0, 10, 6.5, 6.5, 2, 2)
    box(hull, lamp, 0, 10, 7.5, 5, 1, .5)
    for s in sides:
        for z in (-6, -3, 0):
            rod(hull, brass, (s*5, 7, z), (s*8.8, 2.5, z), .55)
        box(hull, olive, s*4.7, 9, -1, 1.1, 5, 9)
        for z in (-3, 0, 2):
            lancet(hull, s*5.25, 7.4, z, 1.6, 3.7)
        box(hull, tan, s*1.95, 13, -1, .86, 1.3, 7)
    box(hull, tan, 0, 13, -4.5, 4.4, 1.3, .86)
    for i in range(3):
        box(hull, brass, 0, 8.9, 9 + i * 2, 6, .9, 1)
    screw = child(hull, "screw", 0, 0, -25)
    rod(screw, steel, (0, 0, 2), (0, 0, -2), 2, .5)
    for s in sides:
        box(screw, tan, 0, 2.5 * s, 0, 2, 5, .7)
        box(screw, tan, 2.5 * s, 0, 0, 5, 2, .7)
    child(hull, "wake", 0, 0, -27)
    # Underbelly mount keeps the tube submerged during shallow-water turns.
    turret = child(hull, "turret", 0, -8, 7)
    rod(turret, brass, (0, -3, 0), (0, 2, 0), 4)
    pivot = child(turret, "pivot", 0, -2, 0)
    tube = child(pivot, "tube1", 0, 0, 0)
    rod(tube, iron, (0, 0, -5), (0, 0, 7), 2.6)
    rod(tube, tan, (0, 0, 7), (0, 0, 9), 2.9)
    rod(tube, black, (0, 0, 9), (0, 0, 9.2), 2.2)
    child(tube, "flare1", 0, 0, 9.3)
    return hull


if __name__ == "__main__":
    export("zzz_votive_cutter", cutter(), 37, 34, center=(0, 6, 0))
    export("zzz_votive_diver", diver(), 30, 26, center=(0, 0, 0))
    sheet("navy")
