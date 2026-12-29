"""The Arsenal line. Dimensions are in elmos, +Z is the direction of travel."""
from votive import *
from regalia import bell, fork, seal


def road_wheels(base, axles, span, radius, lift=None):
    """Open steel hubs on the old cargo lifters. Keep the script's wheel pivots."""
    for s, side in zip(sides, 'lr'):
        x, y = s*span, radius+(lift or 0)
        for i, z in enumerate(axles):
            w = child(base, 'wheel%d%s' % (i, side), x, y, z)
            rod(w, tread, (-2.7,0,0), (2.7,0,0), radius, n=10)
            rod(w, steel, (s*2.7,0,0), (s*3,0,0), radius*.73, .84)
            rod(w, brass, (s*3,0,0), (s*3.25,0,0), radius*.47, .8, 6)
            box(w, black, s*3.26, 0, 0, .18, radius*.26, radius*.68)
        if lift is not None:
            for level in (.4, 2*y-.4):
                box(base, tread, x, level, 0, 5.6, .76, axles[-1]*2+2)
            box(base, black, x, y, 0, 5, y*1.5, axles[-1]*2)
            for z in (axles[0], axles[-1]):
                # The static belt must not cover rotating wheel hubs.
                rod(base, tread, (x-2.63,y,z), (x+2.63,y,z), y, n=10)


def prow(p, y, z, size):
    """Cast bell on a recessed iron escutcheon, in place of a radiator grille."""
    rod(p, brass, (0,y,z-.65*size), (0,y,z+.46), size*.83, .79, 10)
    rod(p, olive, (0,y,z+.46), (0,y,z+.6), size*.59, .98, 10)
    seal(p, 0, y, z+.59, size)


def pressure_stack(p, x, y, z, height, r):
    """Short factory chimney, iron flue and hot ring inside a bell-shaped lip."""
    top = y + height
    rod(p, iron, (x,y,z), (x,top-1,z), r, .82)
    rod(p, brass, (x,top-2.5,z), (x,top,z), r, 1.32)
    rod(p, tan, (x,top-.55,z), (x,top+.16,z), r*1.38)
    rod(p, black, (x,top+.16,z), (x,top+.28,z), r)
    rod(p, rust, (x,top+.28,z), (x,top+.34,z), r*.58, n=6)


def running_gear(base, scout=False):
    if scout:
        road_wheels(base, (-8,8), 8, 4)
    else:
        road_wheels(base, range(-12,13,6), 12, 3, 0)
    for s in sides:
        x = s * (8 if scout else 12)
        if not scout:
            box(base, olive, x, 7, 0, 8, 3, 31, .85)
            box(base, tan, x, 8.5, 0, 7, .6, 30)
            for i in range(-2, 3):
                c = team if i == 1 else cream if abs(i) == 2 else sand
                box(base, c, x, 9, i*6, 7.2, 2.4, 5.7, .73)
                box(base, c, x+3.5*s, 6.75, i*6, 1.8, 3.6, 5.7, .8)
                # Brass edges trace the ribs round the track guards.
                box(base, brass, x+4.36*s, 6.6, i*6-2, .6, 4.3, .8)
                box(base, tan, x, 10.18, i*6-2, 5.6, .45, .8)
        else:
            for z in (-8, 8):
                rod(base, iron, (s*4,6,z), (s*8,4,z), 1)
                box(base, team if z > 0 else sand, s*8, 8.4, z, 7, 1.65, 8, .75)
                box(base, tan, s*8, 9.25, z-2, 5.5, .5, .8)


def hull(role):
    b = lib.PieceMesh('base')
    running_gear(b)
    shell(b, iron, [(2,8,-14,14), (7,12,-16,17)])
    shell(b, sand, [(6.8,11,-16,17), (10.5,10,-15,13), (11.4,8,-14,10)])
    shell(b, cream, [(6,7,14,17.5), (11,5,10,13)])
    box(b, tan, 0, 7, 17, 12, 1, 2)
    box(b, iron, 0, 11.2, 10, 8, 2, 4, .7)
    box(b, lamp, 0, 11.3, 11.8, 6, .75, .8)
    prow(b, 7.1, 17.65, 5.4)
    for s in sides:
        box(b, lamp, s*12, 7.2, 15.6, 4, 1.2, .6)
        box(b, rust, s*12, 7.2, -15.6, 4, 1.2, .6)
        for i in range(3):
            box(b, iron, s*5.3, 11.4, -13+1.4*i, 5, .9, .85)
        # Low flues leave room for the barrels to traverse across the rear deck.
        pressure_stack(b, s*12, 9.5, -12, 3.3, 1.8)
        rod(b, brass, (s*11,11,-12), (s*7,8,-16), .87, n=6)
        rod(b, tan, (s*5,7,17.6), (s*6.3,11,12), .62, n=5)
        if role == 'pilgrim':
            box(b, prayer, s*16.55, 6.73, 0, .46, 3.65, 13)
        if role == 'tinker':
            box(b, rust, s*15.8, 7.75, 0, 2.4, 5.6, 12, .76)
            for z in (-3, 0, 3):
                rod(b, iron, (s*17,6,z-1), (s*17,9,z+1), .69, n=4)
        box(b, steel, s*3, 6.7, -16, 4, 4, 2)
        for y in (6, 7.4):
            box(b, black, s*3, y, -17, 3, .65, .45)
    rod(b, tan, (0,11,-1), (0,12,-1), 8, n=12)
    return b


def courier():
    b = lib.PieceMesh('base')
    running_gear(b, True)
    shell(b, olive, [(2,4,-10,10), (6,7,-13,14), (8,6,-12,12)])
    shell(b, cream, [(8,6,-12,12), (10,4,-10,6)])
    shell(b, glass, [(9,5,1,9), (12,4,0,4)])
    box(b, sand, 0, 12, 2, 9, 1.5, 5, .82)
    box(b, lamp, 0, 6, 14, 7, .9, .6)
    prow(b, 6.5, 14, 3.6)
    for s in sides:
        rod(b, tan, (s*4,12,4), (s*5,8.2,10), .43, n=5)
        rod(b, sand, (s*5,7,-9), (s*5,14,-15), 1.75, .42, 5)
        rod(b, tan, (s*5,10,-11), (s*5,13,-14), 1.4, .62, 5)
        box(b, rust, s*5, 13.5, -15, .7, 2, 4)
        box(b, brass, s*7, 7, 0, 2, 4, 7, .8)
        rod(b, steel, (s*7.9,5,-3), (s*7.9,8,3), .63, n=6)
    t = child(b, 'turret', 0, 11, -4)
    rod(t, sand, (0,-1,0), (0,4,0), 4, .8)
    rod(t, team, (0,4,0), (0,5,0), 3.4, .8)
    # This aerial turns with the laser so it stays clear of the beam.
    fork(t, 0, 1, -3.55, 6)
    g = child(t, 'gun', 0, 3, 2)
    box(g, iron, 0, 0, 3, 2.6, 2.5, 9)
    box(g, tan, 0, 0, 7, 3, 3, 2)
    box(g, lamp, 0, 0, 8, 2, 1.5, .4)
    child(g, 'flare', 0, 0, 8.3)
    return b


def tinker(t):
    # A forked welding arm on a counterweighted crane.
    box(t, rust, 0, 3, -4, 11, 7, 8, .82)
    box(t, team, 0, 6.5, -4, 9, 1, 5)
    box(t, brass, 0, 3, -8, 10, 1.4, 1)
    # The crank pin doubles as the small shift bell's yoke.
    bell(t, 0, 2.9, 2.4, 2.55)
    rod(t, brass, (0,7,2.4), (0,9,0), .58)
    for s in sides:
        rod(t, steel, (s*4,1,5), (s*4,9,0), 1.5)
        box(t, cream, s*4, 5, 0, 2.5, 12, 4, .75)
    g = child(t, 'gun', 0, 9, 0)
    rod(g, olive, (-6,0,0), (6,0,0), 2.3)
    box(g, tan, 0, 0, 4, 5, 4, 10)
    box(g, steel, 0, 0, 10, 3, 3, 6)
    box(g, rust, 0, 0, 13, 8, 4, 3)
    for s in sides:
        rod(g, brass, (s*5.9,0,0), (s*6.7,0,0), 1.85, .8)
        rod(g, iron, (s*3,0,1), (s*3,0,8), .75)
        rod(g, steel, (s*3,0,8), (s*3,0,13), .43)
        box(g, cream, s*3, 0, 16, 2, 3, 6)
        box(g, lamp, s*3, 0, 19, 2.2, 3.2, 1)
    child(g, 'nano', 0, 0, 18)


def pilgrim(t):
    shell(t, sand, [(0,8,-8,8), (5,9,-7,7), (8,6,-6,4)])
    # A suspended foundry bell rides between the two armored trunnions.
    bell(t, 0, 9.24, -2, 3)
    rod(t, tan, (-5,13.84,-2), (5,13.84,-2), .39, n=6)
    for s in sides:
        rod(t, brass, (s*6,6,-2), (s*4,14.6,-2), 1.4, .63, 6)
        box(t, team, s*5.5, 7.7, 0, 2.5, .9, 6)
        box(t, cream, s*8, 4, -1, 4, 6, 13, .7)
        box(t, prayer, s*8, 4, -1, 4.5, 2.8, 13)
        box(t, lamp, s*7, 4, 6, 2, 1, 1.4)
        g = child(t, 'gun' if s < 0 else 'twin', s*2.6, 4, 6)
        rod(g, iron, (0,0,0), (0,0,17), 1.9, .78)
        for z in (2,5,8):
            rod(g, tan, (0,0,z), (0,0,z+1), 2)
        rod(g, steel, (0,0,14), (0,0,17), 1.8, 1.18)
        rod(g, tan, (0,0,17), (0,0,18), 2.25)
        rod(g, black, (0,0,18), (0,0,18.1), 1.6)
        child(g, 'flare' if s < 0 else 'flare2', 0, 0, 18.2)


def censer(t):
    for s in sides:
        fork(t, s*7, 8, -2, 6, rust)
        box(t, cream, s*7, 4, 0, 3, 10, 11, .65)
        rod(t, team, (s*7,7,0), (s*9,7,0), 3)
        rod(t, tan, (s*9,7,0), (s*9.5,7,0), 1.9, .65)
        rod(t, brass, (s*7,2,6), (s*7,7,2), .85, n=5)
    g = child(t, 'gun', 0, 7, 0)
    # Bell mouth mortar, canted into travel position by the script.
    rod(g, olive, (0,0,-4), (0,0,10), 4.8, .78, 12)
    for z in range(0, 8, 2):
        rod(g, rust, (0,0,z), (0,0,z+.6), 4.65, n=12)
    rod(g, brass, (0,0,8), (0,0,12), 4, 1.18, 12)
    rod(g, tan, (0,0,12), (0,0,14), 4.72, 1.24, 12)
    rod(g, tan, (0,0,8), (0,0,9), 4.3, n=12)
    rod(g, tan, (0,0,14), (0,0,15), 5.8, n=12)
    rod(g, black, (0,0,15), (0,0,15.1), 4.8, n=12)
    rod(g, rust, (0,0,15.1), (0,0,15.2), 2)
    child(g, 'flare', 0, 0, 15.3)


def reliquary(t):
    box(t, sand, 0, 4, 0, 7, 11, 8, .8)
    dish = child(t, 'scanner', 0, 10, 0)
    box(dish, tan, 0, 1, 0, 9, 3, 2)
    box(dish, lamp, 0, 1, 1, 8, 2, .5)
    box(t, sand, 0, 5, 3.7, 5.4, 6, .6)
    seal(t, 0, 5, 3.98, 5)
    for s in sides:
        fork(dish, s*3.2, 1, 0, 5)
        g = child(t, 'gun' if s < 0 else 'twin', s*7, 5, 0)
        shell(g, cream, [(-4,3,-6,6),(-2,4,-7,7),(3,4,-7,7),(5,2.3,-6,6)])
        box(g, olive, 0, 0, 0, 7.5, 7.5, 14.1)
        box(g, team, 0, 0, 1, 8.4, 8.4, 3.5)
        for z in (-5,4):
            box(g, tan, 0, 0, z, 8.5, 8.8, 1)
        for y in (-2,0,2):
            box(g, steel, 0,y,-7.1,6,.8,.4)
        box(g, tan, 0, 0, 6, 8, 8, 1)
        for x in sides:
            for y in sides:
                rod(g, iron, (x*1.8,y*1.8,7), (x*1.8,y*1.8,7.5), 1.6)
                rod(g, rust, (x*1.8,y*1.8,7.5), (x*1.8,y*1.8,9), 1, .1)
        child(g, 'flare' if s < 0 else 'flare2', 0, 0, 9.1)


def lancer(t):
    shell(t, cream, [(0,8,-9,6), (4,7,-8,5), (6,5,-7,4)])
    box(t, team, 0, 6, -3, 8, 1, 6)
    for s in sides:
        # Exposed pulse capacitors are slung on either side of the mantlet.
        rod(t, olive, (s*7,4,-8), (s*7,4,4), 2.3)
        for z in (-7,-4,-1,2):
            rod(t, brass, (s*7,4,z), (s*7,4,z+1), 2.5)
        rod(t, lamp, (s*7,4,4), (s*7,4,4.5), 1.59)
    g = child(t, 'gun', 0, 3.8, 4)
    box(g, iron, 0, 0, 8, 5.5, 4.8, 17)
    for z in range(4, 13, 3):
        box(g, lamp, 0, 0, z, 5.8, 5.2, 1)
    for s in sides:
        box(g, sand, s*3.2, 0, 13, 2.5, 4.5, 23)
        box(g, tan, s*3.2, 0, 22, 2.8, 4.8, 6)
        box(g, lamp, s*1.8, 0, 21, .65, 3, 8)
        box(g, brass, s*4, 0, 9, 1.4, 2.4, 15)
        rod(g, steel, (s*4.8,0,3), (s*4.8,0,14), .58, n=6)
    child(g, 'flare', 0, 0, 25)


if __name__ == '__main__':
    export('zzz_votive_courier', courier(), 16, 18)
    for mount, height in [(tinker,24), (pilgrim,22), (censer,26), (reliquary,25), (lancer,19)]:
        role = mount.__name__
        base = hull(role)
        turret = child(base, 'turret', 0, 12, -1)
        rod(turret, olive, (0,0,0), (0,2,0), 7)
        mount(turret)
        export('zzz_votive_' + role, base, 24, height)
    sheet('armor')
