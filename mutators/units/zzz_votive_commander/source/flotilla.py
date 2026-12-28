"""The Order's support and escort fleet. Run python3 -B source/flotilla.py."""
from votive import (
    black, box, brass, child, cream, export, iron, lamp, lib, olive,
    oval, panel, rod, rust, sand, sheet, shell, sides, steel, tan, team,
)
from navy import vent


def ship(width, length, deck, bow, nose):
    """Sweep a flared gold-straked hull through the stern, beam and prow."""
    b = lib.PieceMesh("base")
    def station(z, w, rise):
        return [(x * width * w, y + rise, length * z) for x, y in (
            (-.62, -5), (-1, 1), (-1, deck - 2), (-1, deck - 1),
            (-.89, deck), (.89, deck), (1, deck - 1), (1, deck - 2),
            (1, 1), (.62, -5))]
    rings = [station(-1, .73, 0), station(-.68, 1, 0),
             station(bow, 1, 0), station(1, nose, 1.5)]
    for a, d in zip(rings, rings[1:]):
        for i, c in enumerate((iron, iron, sand, tan, sand, olive, sand, tan, sand, iron)):
            u, v = a[i-1], a[i]
            panel(b, c, [u, v, d[i], d[i-1]], (u[1]-v[1], v[0]-u[0], 0))
    for r, sign in zip((rings[0], rings[-1]), sides):
        for i in range(4):
            panel(b, sand, [r[i], r[i+1], r[-2-i], r[-1-i]], (0, 0, sign))
    for s in sides:
        x = width * .76 * s
        box(b, team, x, deck, (bow-.65)*length/2, width*.29, 1.5, length*(bow+.65))
        for z in (-.55, bow-.1):
            box(b, tan, x, deck+.8, z*length, width*.31, .5, 1.2)
        vent(b, width*.34*s, 1, -length, width*.27)
    # The fork on the prow is visible from surface level. Aft gratings read from above.
    box(b, tan, 0, deck-1, length, min(6, width*nose*1.8), 1, .9)
    box(b, tan, 0, deck-2.5, length, 1.2, 3, .9)
    for s in sides:
        box(b, tan, min(2.5, width*nose*.7)*s, deck, length, 1, 3, 1)
        for z in (-.4, -.2, 0):
            box(b, lamp, width*s, deck-3, length*z, .4, .8, 2.5)
    for z in (1.6, 3.1, 4.6):
        box(b, brass, 0, deck, z-length, width*.88, .8, .7)
    child(b, "wake", 0, 0, -length)
    return b


def bridge(b, y, z, w, h):
    shell(b, sand, [(y, w, z-w, z+w), (y+h, w*.72, z-w, z+w*.65)])
    shell(b, black, [(y+h, w*.82, z-w, z+w*.7), (y+h+3, w*.82, z-w, z+w*.7)])
    box(b, lamp, 0, y+h+1.5, z+w*.7, w*1.15, 1.3, .4)
    shell(b, cream, [(y+h+3, w*.94, z-w-1, z+w*.76), (y+h+5, w*.76, z-w+.5, z+w*.57)])
    for s in sides:
        box(b, lamp, w*.82*s, y+h+1.5, z-1, .5, 1.3, w)
        box(b, brass, w*.8*s, y+h*.5, z-w*.55, 2, h, 3)
    box(b, team, 0, y+h+5, z-1, w, .6, w)


def crane(b, y, z, salvage=False):
    crane = child(b, "crane", 0, y, z)
    rod(crane, brass, (0, 0, 0), (0, 2, 0), 6)
    box(crane, sand, 0, 5, 0, 10, 7, 9, .76)
    arm = child(crane, "arm", 0, 8, 0)
    tip = 13 if salvage else 19
    rise = 4 if salvage else 11
    for s in sides:
        x = 3*s
        rod(arm, rust, (x, 0, 0), (x, rise, tip), 2, .77)
        rod(arm, iron, (x, -4, 1), (x, rise-1, tip*.85), 1)
        rod(arm, tan, (x, 0, 0), (x*2, 0, 0), 3)
        rod(arm, lamp, (x*2, 0, 0), (x*2.1, 0, 0), 1.5)
    box(arm, cream, 0, rise, tip, 10, 4, 5, .86)
    rod(arm, brass, (0, rise, tip), (0, rise-4, tip), 2.5, 1.38)
    rod(arm, lamp, (0, rise-4, tip), (0, rise-5, tip), 2.7)
    child(arm, "nano", 0, rise-5, tip)
    if salvage:
        for s in sides:
            claw = child(arm, "left" if s < 0 else "right", 4*s, rise, tip)
            rod(claw, tan, (0, 0, 0), (s*3, -5, 2), 1.5)
            rod(claw, iron, (s*3, -5, 2), (0, -9, 3), 1.6, .35)


def warden():
    b = ship(15, 26, 7, .62, .56)
    bridge(b, 7, -12, 8, 6)
    crane(b, 7, 6)
    for s in sides:
        for z in (1, 8, 15):
            box(b, cream, 10*s, 9, z, 6, 4, 6, .85)
            box(b, rust, 10*s, 9, z, 6.2, 4.4, 1.6, .85)
        rod(b, brass, (10*s, 7, -13), (10*s, 17, -13), 1.7)
        rod(b, black, (10*s, 17, -13), (10*s, 18, -13), 1.3)
    return b


def almoner():
    b = ship(14, 19, 6, .5, .8)
    bridge(b, 6, -10, 6, 8)
    crane(b, 6, 3, True)
    for s in sides:
        x = 13*s
        box(b, rust, x, 5, 0, 5, 8, 29, .85)
        for z in (-10, -3, 4, 11):
            rod(b, black, (x, 5, z), (x+s*4, 5, z), 3.3)
            rod(b, steel, (x+s*4, 5, z), (x+s*4.3, 5, z), 1.7)
        for z in (-12, 14):
            box(b, iron, 8*s, 9, z, 3, 6, 3)
            box(b, tan, 8*s, 12, z, 4, 1, 4)
    return b


def gun(b, y, z, r):
    turret = child(b, "turret1", 0, y+r*.6, z)
    rod(turret, brass, (0, -r*.7, 0), (0, 0, 0), r)
    shell(turret, sand, [(-r*.3, r, -r, r*.6), (r*.65, r*.83, -.8*r, .5*r)])
    box(turret, team, 0, r*.65, -1, r*1.2, .6, r*.8)
    for s in sides:
        box(turret, cream, s*r*.86, r*.25, 0, r*.4, r, r*1.3, .75)
    tube = child(turret, "barrel1", 0, 0, r*.4)
    rod(tube, steel, (0, 0, 0), (0, 0, r*2), r*.38, .5)
    rod(tube, tan, (0, 0, r*1.75), (0, 0, r*2.25), r*.28)
    rod(tube, black, (0, 0, r*2.25), (0, 0, r*2.3), r*.21)
    child(tube, "flare1", 0, 0, r*2.35)


def skiff():
    b = ship(8, 21, 5, .12, .12)
    bridge(b, 5, -5, 5, 2)
    gun(b, 5, 7, 3.7)
    for s in sides:
        rod(b, sand, (10*s, 3, -18), (7*s, 4, 7), 3.5, .32)
        vent(b, 10*s, 3, -18, 3.5)
        rod(b, team, (10*s, 6, -17), (8*s, 6, -5), 1.8, .66)
        rod(b, tan, (10*s, 6, -14), (11*s, 13, -18), 1.2, .45)
    return b


def psalm():
    b = ship(13, 26, 7, .4, .35)
    bridge(b, 7, -11, 7, 5)
    # Spinning open fork array above the bridge.
    dish = child(b, "dish", 0, 17, -12)
    rod(dish, brass, (0, 0, 0), (0, 5, 0), 1.8)
    box(dish, tan, 0, 5, 0, 14, 2, 2)
    for s in sides:
        box(dish, tan, 6*s, 8, 0, 2, 7, 2)
        box(dish, lamp, 6*s, 11, 0, 2.3, 2, 2.3)
    t = child(b, "turret1", 0, 14, 8)
    rod(t, brass, (0, -7, 0), (0, -5, 0), 6)
    box(t, olive, 0, -2, 0, 8, 8, 9, .84)
    rack = child(t, "barrel1", 0, 0, 0)
    rod(rack, steel, (-6, 0, 0), (6, 0, 0), 2)
    for s in sides:
        x = 6*s
        box(rack, cream, x, 0, 0, 6, 7, 13)
        box(rack, team, x, 0, -2, 6.4, 7.4, 6)
        for y in (-1.7, 1.7):
            rod(rack, black, (x, y, 6), (x, y, 7), 1.6)
            rod(rack, rust, (x, y, 7), (x, y, 10), 1.28, .18)
        child(rack, "flare1" if s < 0 else "second", x, 0, 10)
    return b


def abbot():
    b = ship(17, 39, 8, .53, .21)
    bridge(b, 8, -8, 10, 10)
    gun(b, 8, 18, 8.5)
    for s in sides:
        x = 10*s
        box(b, sand, x, 14, -22, 8, 14, 10, .7)
        box(b, tan, x, 21, -22, 6, 2, 8)
        box(b, cream, x, 26, -22, 5, 8, 7, .7)
        box(b, brass, x, 31, -22, 4, 3, 5)
        for y in (14, 17, 20):
            box(b, rust, x, y, -26.6, 5, 1, 1.4)
        for z in (-12, -3, 6, 15):
            box(b, cream, 14*s, 9, z, 5, 3, 7, .78)
            box(b, sand, 14*s, 10.5, z, 3, .6, 5)
    box(b, brass, 0, 27, -22, 18, 2, 3)
    rod(b, tan, (0, 16, -22), (0, 26, -22), 5.5, .43)
    oval(b, brass, 0, 15, -22, 2, 2, 2)
    # Independent underwater launcher, clear of the keel in all directions.
    t = child(b, "turret2", 0, -7, 0)
    rod(t, iron, (0, 0, 0), (0, 3, 0), 4)
    tube = child(t, "barrel2", 0, 0, 0)
    rod(tube, steel, (0, 0, -5), (0, 0, 6), 2.4)
    rod(tube, tan, (0, 0, 6), (0, 0, 8), 2.7)
    child(tube, "flare2", 0, 0, 8.1)
    return b


if __name__ == "__main__":
    export("zzz_votive_warden", warden(), 35, 37, center=(0, 7, 0))
    export("zzz_votive_skiff", skiff(), 26, 19, center=(0, 4, 0))
    export("zzz_votive_psalm", psalm(), 32, 34, center=(0, 6, 0))
    export("zzz_votive_abbot", abbot(), 46, 42, center=(0, 9, 0))
    export("zzz_votive_almoner", almoner(), 29, 27, center=(0, 7, 0))
    sheet("flotilla")
