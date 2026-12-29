"""The Order's support and escort fleet. Run python3 -B source/flotilla.py."""
from votive import (
    black, box, brass, child, cream, export, iron, lamp, lib, olive,
    panel, rod, rust, sand, sheet, shell, sides, steel, tan, team,
)
from navy import lancet, vent
from regalia import arch, bell, fork, seal


def ship(width, length, deck, bow, nose, windows=True):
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
    # Reinforce the bow. Narrow scout craft carry a single edged cutwater.
    if nose >= .3:
        box(b, brass, 0, deck*.55, length, 7.5, deck+2, 2, 1.15)
        box(b, olive, 0, deck*.55, length+.9, 6.7, deck+1, .9)
        seal(b, 0, deck*.55, length+1.35, min(deck, 6.4))
    else:
        box(b, tan, 0, deck*.55, length, 1.7, deck+2.5, 1.6)
    if windows:
        # Small lancets along the hull are backed by a raised steel strake.
        panel_end = length*(bow-.05)
        panel_start = -.61*length
        bay = (panel_end-panel_start)/5
        for s in sides:
            box(b, olive, width*s, deck/2, (panel_start+panel_end)/2, .55, deck-2, bay*5)
            for i in range(5):
                lancet(b, (width+.275)*s, 1.15, panel_start+bay*(i+.5), min(3.3, bay*.78), deck-2.3)
            for i in (0, 2, 5):
                box(b, brass, width*s, deck/2, panel_start+bay*i, 1.65, deck+1, .88, .88)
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
        # Mullions divide the armored visor. A pair of fly braces supports the roof.
        for k in (-.29, .29):
            box(b, brass, w*.82*s, y+h+1.5, z-1+k*w, .72, 3, .6)
        box(b, tan, w*.27*s, y+h+1.5, z+w*.7, .62, 3, .7)
        rod(b, brass, (w*1.15*s, y, z-w*.55), (w*.77*s, y+h+3, z-w*.55), 1.3, .63, 5)
        if h >= 5:
            box(b, olive, s*w*.86, y+h*.49, z, .36*w, h, .68*w)
            lancet(b, s*w*1.04, y+.3, z, .53*w, h-.6)
        box(b, lamp, s*w*.27, y+h+1.5, z-w, w*.43, 1.2, .5)
        if h >= 5:
            for i in range(2):
                rise = h*(.58+i*.26)
                box(b, brass, s*w*(.16+i*.27), y+.5*rise, z-w, w*.17, rise, 1.8)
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
    box(arm, cream, 0, rise, tip, 10, 4, 5)
    # The acoustic bell at the end of the boom doubles as a casting head.
    bell(arm, 0, rise-4, tip, 3.4)
    rod(arm, lamp, (0, rise-4, tip), (0, rise-5, tip), 2.4)
    for s in sides:
        rod(arm, tan, (3*s, 0, 0), (3*s, rise+3, tip*.4), .63, 1, 5)
        rod(arm, tan, (3*s, rise+3, tip*.4), (3*s, rise+1, tip), .63, 1, 5)
    seal(arm, 0, rise, tip+2.5, 3.8)
    # Keep the fork on the moving jib so the rotating head clears it.
    fork(arm, 0, rise+1.8, tip, 6 if salvage else 8, rust if salvage else lamp)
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
        rod(b, tan, (10*s, 15, -13), (10*s, 17, -13), 2.1)
        rod(b, black, (10*s, 17, -13), (10*s, 18, -13), 1.6)
        rod(b, rust, (10*s, 18, -13), (10*s, 18.2, -13), 1)
        rod(b, iron, (11*s, 9, -13), (11*s, 9, -4), 1.25)
    return b


def almoner():
    b = ship(14, 19, 6, .5, .8, windows=False)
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
        rod(turret, brass, (s*r, 0, 0), (s*r*1.17, 0, 0), r*.28)
        rod(turret, lamp, (s*r*1.17, 0, 0), (s*r*1.21, 0, 0), r*.15)
    tube = child(turret, "barrel1", 0, 0, r*.4)
    rod(tube, steel, (0, 0, 0), (0, 0, r*2), r*.38, .5)
    rod(tube, tan, (0, 0, r*1.75), (0, 0, r*2.25), r*.28)
    rod(tube, black, (0, 0, r*2.25), (0, 0, r*2.3), r*.21)
    child(tube, "flare1", 0, 0, r*2.35)


def skiff():
    b = ship(8, 21, 5, .12, .12, windows=False)
    bridge(b, 5, -5, 5, 2)
    gun(b, 5, 7, 3.7)
    for s in sides:
        rod(b, sand, (10*s, 3, -18), (7*s, 4, 7), 3.5, .32)
        vent(b, 10*s, 3, -18, 3.5)
        rod(b, team, (10*s, 6, -17), (8*s, 6, -5), 1.8, .66)
        # Matching raked stabilizers form a stern fork in silhouette.
        rod(b, olive, (10*s, 6, -12), (11*s, 13, -18), 2, .57, 5)
        rod(b, tan, (10*s, 6, -10), (11*s, 13, -17), .85, .65, 5)
        rod(b, lamp, (11*s, 13, -18), (11*s, 14, -18), .85)
        rod(b, brass, (10*s, 4, -5), (4*s, 5, 14), 1.3, .38, 5)
    box(b, olive, 0, 12.4, -7, 5, 1, 4)
    bell(b, 0, 13, -7, 2)
    arch(b, 0, 12, -7, 6, 5)
    return b


def psalm():
    b = ship(13, 26, 7, .4, .35)
    bridge(b, 7, -11, 7, 5)
    # Spinning open fork array above the bridge.
    dish = child(b, "dish", 0, 17, -12)
    fork(dish, 0, 0, 0, 14)
    for s in sides:
        rod(dish, brass, (0, 3.5, 0), (s*8, 6, 0), .9, .77, 5)
        fork(dish, s*8, 5, 0, 6.5)
        for z in (-14, -7, 0, 7):
            box(b, cream, s*11, 8, z, 3, 2, 3, .6)
    t = child(b, "turret1", 0, 14, 8)
    rod(t, brass, (0, -7, 0), (0, -5, 0), 6)
    box(t, olive, 0, -2, 0, 8, 8, 9, .84)
    rack = child(t, "barrel1", 0, 0, 0)
    rod(rack, steel, (-6, 0, 0), (6, 0, 0), 2)
    for s in sides:
        x = 6*s
        box(rack, cream, x, 0, 0, 6, 7, 13)
        box(rack, team, x, 0, -2, 6.4, 7.4, 6)
        box(rack, brass, x, 0, 2, 6.75, 7.7, 1.5)
        arch(rack, x, -3.5, 6.5, 6, 9)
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
        rod(b, olive, (x, 32, -22), (x, 36, -22), 2.5, .24, 6)
        box(b, olive, x+s*3.5, 15, -22, 1.5, 11, 6)
        lancet(b, x+s*4.25, 10, -22, 5, 10)
        rod(b, cream, (x, 28, -22), (s*14, 8, -12), 1.2, 1.6, 5)
    arch(b, 0, 17, -22, 19, 18)
    box(b, brass, 0, 29, -22, 16, 1.6, 2)
    bell(b, 0, 19, -22, 6.1)
    box(b, olive, 0, 13, 1, 10, 10, 3)
    seal(b, 0, 13, 2.5, 8)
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
