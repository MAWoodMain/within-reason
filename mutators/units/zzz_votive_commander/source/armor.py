"""The Arsenal line. Dimensions are in elmos, +Z is the direction of travel."""
from votive import *


def running_gear(base, scout=False):
    for s in sides:
        x = s * (8 if scout else 12)
        radius = 4 if scout else 3
        if not scout:
            # Wrap the road wheels in one continuous belt beneath the side plates.
            for y in (0.35, 6.15):
                box(base, tread, x, y, 0, 6, .7, 26)
            box(base, black, x, 3.2, 0, 5.5, 5, 25)
            for tip in sides:
                rod(base, tread, (x-3,3.2,12*tip), (x+3,3.2,12*tip), 3.2)
            box(base, olive, x, 7, 0, 8, 3, 31, .85)
            box(base, tan, x, 8.5, 0, 7, .6, 30)
            for i in range(-2, 3):
                c = team if i == 1 else cream if i == 2 else sand
                box(base, c, x, 9, i*6, 7.2, 2.4, 5.7, .82)
                box(base, c, x+3.5*s, 6, i*6, 1.8, 4.5, 5.7, .8)
        for i, z in enumerate((-8, 8) if scout else range(-12, 13, 6)):
            w = child(base, 'wheel%d%s' % (i, 'l' if s < 0 else 'r'), x, radius, z)
            rod(w, tread, (-3,0,0), (3,0,0), radius, n=12)
            rod(w, iron, (s*3,0,0), (s*3.3,0,0), radius*.74, n=10)
            rod(w, brass, (s*3.3,0,0), (s*3.6,0,0), radius*.55, .7)
            box(w, tan, s*3.6, 0, 0, .4, radius*.38, radius*.92)
            if scout:
                rod(base, iron, (s*4,6,z), (s*8,4,z), 1)
                box(base, team if z > 0 else sand, s*8, 8.4, z, 6.5, 1.4, 8, .8)


def hull(role):
    b = lib.PieceMesh('base')
    running_gear(b)
    shell(b, iron, [(2,8,-14,14), (7,12,-16,17)])
    shell(b, sand, [(6.8,11,-16,17), (10.5,10,-15,13), (11.4,8,-14,10)])
    shell(b, cream, [(6,7,14,17.5), (11,5,10,13)])
    box(b, tan, 0, 7, 17, 12, 1, 2)
    box(b, iron, 0, 11.2, 10, 8, 2, 4, .7)
    box(b, lamp, 0, 11.3, 11.8, 6, .75, .8)
    for s in sides:
        box(b, lamp, s*12, 7.2, 15.6, 4, 1.2, .6)
        box(b, rust, s*12, 7.2, -15.6, 4, 1.2, .6)
        for i in range(3):
            box(b, iron, s*5.3, 11.4, -13+1.4*i, 5, .9, .85)
        # Two ceremonial exhaust stacks and their gold collars.
        x = s*11.5
        h = 19 if role == 'pilgrim' else 14
        rod(b, iron, (x,9,-11), (x,h,-11), 2)
        rod(b, tan, (x,h-2,-11), (x,h,-11), 2.2, 1.15)
        rod(b, black, (x,h,-11), (x,h+.15,-11), 1.6)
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
    for s in sides:
        rod(b, tan, (s*5,8,-11), (s*5,17,-15), 1.2, .44)
        box(b, rust, s*5, 15.5, -15, 1, 2.2, 4)
        box(b, brass, s*7, 7, 0, 2, 4, 7, .8)
    t = child(b, 'turret', 0, 11, -4)
    rod(t, sand, (0,-1,0), (0,4,0), 4, .8)
    rod(t, team, (0,4,0), (0,5,0), 3.4, .8)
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
    for s in sides:
        rod(t, steel, (s*4,1,5), (s*4,9,0), 1.5)
        box(t, cream, s*4, 5, 0, 2.5, 12, 4, .75)
    g = child(t, 'gun', 0, 9, 0)
    rod(g, olive, (-6,0,0), (6,0,0), 2.3)
    box(g, tan, 0, 0, 4, 5, 4, 10)
    box(g, steel, 0, 0, 10, 3, 3, 6)
    box(g, rust, 0, 0, 13, 8, 4, 3)
    for s in sides:
        box(g, cream, s*3, 0, 16, 2, 3, 6)
        box(g, lamp, s*3, 0, 19, 2.2, 3.2, 1)
    child(g, 'nano', 0, 0, 18)


def pilgrim(t):
    shell(t, sand, [(0,8,-8,8), (5,9,-7,7), (8,6,-6,4)])
    rod(t, brass, (0,8,-1), (0,9,-1), 4)
    rod(t, team, (0,9,-1), (0,10,-1), 3.8, .75)
    for s in sides:
        box(t, cream, s*8, 4, -1, 4, 6, 13, .7)
        box(t, tan, s*8, 4, -1, 4.5, 1, 13)
        box(t, lamp, s*7, 4, 6, 2, 1, 1.4)
        g = child(t, 'gun' if s < 0 else 'twin', s*2.6, 4, 6)
        rod(g, iron, (0,0,0), (0,0,17), 1.9, .78)
        for z in (2,5,8):
            rod(g, tan, (0,0,z), (0,0,z+1), 2)
        rod(g, steel, (0,0,14), (0,0,18), 2.2)
        rod(g, black, (0,0,18), (0,0,18.1), 1.6)
        child(g, 'flare' if s < 0 else 'flare2', 0, 0, 18.2)


def censer(t):
    for s in sides:
        box(t, cream, s*7, 4, 0, 3, 10, 11, .65)
        rod(t, team, (s*7,7,0), (s*9,7,0), 3)
    g = child(t, 'gun', 0, 7, 0)
    # Bell mouth mortar, canted into travel position by the script.
    rod(g, olive, (0,0,-4), (0,0,10), 4.8, .78, 12)
    for z in range(0, 8, 2):
        rod(g, rust, (0,0,z), (0,0,z+.6), 4.65, n=12)
    rod(g, brass, (0,0,8), (0,0,14), 4, 1.42, 12)
    rod(g, tan, (0,0,14), (0,0,15), 5.8, n=12)
    rod(g, black, (0,0,15), (0,0,15.1), 4.8, n=12)
    rod(g, rust, (0,0,15.1), (0,0,15.2), 2)
    child(g, 'flare', 0, 0, 15.3)


def reliquary(t):
    box(t, sand, 0, 4, 0, 7, 11, 8, .8)
    dish = child(t, 'scanner', 0, 10, 0)
    box(dish, tan, 0, 1, 0, 9, 3, 2)
    box(dish, lamp, 0, 1, 1, 8, 2, .5)
    for s in sides:
        g = child(t, 'gun' if s < 0 else 'twin', s*7, 5, 0)
        box(g, olive, 0, 0, 0, 7.5, 7.5, 14)
        box(g, cream, 0, 0, 0, 8, 8, 11)
        box(g, team, 0, 0, 1, 8.4, 8.4, 3.5)
        box(g, tan, 0, 0, 6, 8, 8, 1)
        for x in sides:
            for y in sides:
                rod(g, iron, (x*1.8,y*1.8,7), (x*1.8,y*1.8,7.5), 1.6)
                rod(g, rust, (x*1.8,y*1.8,7.5), (x*1.8,y*1.8,9), 1, .1)
        child(g, 'flare' if s < 0 else 'flare2', 0, 0, 9.1)


def lancer(t):
    shell(t, cream, [(0,8,-9,6), (4,7,-8,5), (6,5,-7,4)])
    box(t, team, 0, 6, -3, 8, 1, 6)
    g = child(t, 'gun', 0, 3.8, 4)
    box(g, iron, 0, 0, 8, 5.5, 4.8, 17)
    for z in range(4, 17, 3):
        box(g, lamp, 0, 0, z, 5.8, 5.2, 1)
    for s in sides:
        box(g, sand, s*3, 0, 13, 1.7, 4.5, 23)
        box(g, tan, s*2.4, 0, 22, 2, 4.8, 6)
        box(g, lamp, s*1.2, 0, 22, .5, 2.5, 6)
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
