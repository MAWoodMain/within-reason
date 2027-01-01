"""Tracked and wheeled Union utility vehicles. +Z points down the barrel."""
from math import pi
from factory import ball, box, cable, cyl, piece, torus
from groundart import chassis, dial, SIDES

B, T, G = 'base', 'turret', 'gun'


def mount(width, length, h, muzzle, r=3, wheels=False, x=0):
    piece(T, (0, 2*r+2, 0))
    piece(G, (x, h, 0), T)
    piece('flare', (x, h, muzzle), G)
    chassis(width*.39, r, (length/2-r)/2, 2, not wheels)
    box(T, 'teal', (0, h*.5+r+1, 0), (width*.45, h-2*r-1, 10), .9)
    for side in SIDES:
        cyl(T, 'team', (width*.22*side, h-1, 0), r, 2, 'x', 10)
        cyl(T, 'dark', ((width*.22+1)*side, h-1, 0), r*.5, 1, 'x', 8)
    # Illuminated driver display under the turret.
    box(B, 'ivory', (0, 2*r+1, length*.33), (width*.52, 4, length*.26), .8)
    box(B, 'glass', (0, 2*r+1, length*.46), (width*.38, 3, .7), .2)
    for s in SIDES:
        box(B, 'cyan', (s*width*.08, 2*r+1, length*.46+.4), (1, 2, .2))


def spout(p, x, y, rear, end, radius, paint):
    cyl(p, paint, (x, y, (rear+end)/2), radius, end-rear, 'z')
    cyl(p, 'steel', (x, y, end-.75), radius*1.12, 1.5, 'z')
    cyl(p, 'black', (x, y, end), radius*.86, .3, 'z')
    cyl(p, 'amber', (x, y, end+.17), radius*.42, .2, 'z')


def fav():
    """Roller Skate with four gum wheels and a laser toe stop."""
    piece(T, (0, 9, 0))
    piece(G, (0, 13, 0), T)
    piece('flare', (0, 13, 14), G)
    box(B, 'teal', (0, 6, 0), (14, 5, 24), 1)
    for z in (-7, 7):
        for x in (-8, 8):
            cyl(B, 'team', (x, 4, z), 4, 5, 'x', 12, .5)
            cyl(B, 'chrome', (x*1.32, 4, z), 2.7, .5, 'x', 12)
            cyl(B, 'black', (x*1.36, 4, z), 1.5, .6, 'x', 8)
    box(T, 'ivory', (0, 11, 0), (13, 6, 22), 2)
    box(T, 'teal', (0, 14, -6), (13, 9, 11), 2)
    box(T, 'team', (0, 18, -6), (14, 3, 11), 1)
    for z in (0, 3, 6):
        box(T, 'yellow', (0, 14, z), (10, 1.2, 1))
    spout(G, 0, 13, 7, 14, 2.5, 'team')


def art():
    mount(30, 35, 17, 24)
    cyl(G, 'team', (0, 17, -5), 6, 16, 'z', bevel=.8)
    spout(G, 0, 17, 2, 24, 4, 'ivory')
    for z in (4, 7, 10):
        torus(G, 'teal', (0, 17, z), 4, .65, 'z', 12)
    for x in (-9, 9):
        box(B, 'dark', (x, 10, -10), (8, 4, 13), 1)
        for z in (-13, -7):
            ball(B, 'copper', (x, 12, z), (3, 2.5, 3), 8)


def janus():
    mount(25, 33, 13, 12, 2.6, x=-6)
    piece('flare2', (6, 13, 12), G)
    for x in (-6, 6):
        box(G, 'ivory', (x, 13, 0), (11.7, 11, 20), 1.5)
        spout(G, x, 13, 9, 12, 4.3, 'teal')
        torus(G, 'team', (x, 13, 12), 4.7, .85, 'z', 14)
        box(G, 'team', (x, 18.5, -6), (11, 1.4, 6), .4)
        for z in (0, 2, 4):
            box(G, 'glass', (x, 18.5, z), (8, .5, 1))


def sam():
    """Two independently aimed leaf blowers."""
    mount(29, 41, 19, 21, 3.5, True, -6)
    piece('turret2', (6, 10, 0))
    piece('gun2', (6, 19, 0), 'turret2')
    piece('flare2', (6, 19, 21), 'gun2')
    for s, p in ((-1, G), (1, 'gun2')):
        x = s*6
        cyl(p, 'team', (x, 19, -3), 8, 10, 'x', 16, .8)
        cyl(p, 'glass', (x+s*5, 19, -3), 5.5, 1, 'x')
        for i in range(-2, 3):
            box(p, 'chrome', (x+s*5.6, 19, -3+i*2), (.6, 10-abs(i)*2, .7))
        spout(p, x, 19, 1, 21, 3, 'dark')
        cyl(p, 'ivory', (x, 19, 6), 4, 7, 'z')
        cable(p, 'teal', [(x, 23, -9), (x, 28, -9), (x, 28, 3), (x, 22, 3)], 1.3)


def pincer():
    mount(31, 31, 16, 19)
    cyl(T, 'ivory', (0, 13, 0), 10, 10, bevel=1)
    cyl(T, 'team', (0, 19, 0), 11, 4, bevel=1)
    cyl(T, 'teal', (0, 21, 0), 8, 2)
    spout(G, 0, 16, 5, 19, 2.7, 'black')
    for z in range(10, 17, 2):
        torus(G, 'steel', (0, 16, z), 2.8, .5, 'z', 12)
    box(G, 'team', (0, 16, 18), (16, 4, 3), .8)
    for s in SIDES:
        box(T, 'dark', (s*10, 16, 0), (3, 6, 5), .7)


def croc():
    mount(40, 56, 21, 33, 4)
    box(T, 'ivory', (0, 16, -2), (28, 11, 22), 2)
    cyl(G, 'team', (0, 21, 1), 8, 19, 'x', bevel=1)
    for x in (-10, 10):
        torus(G, 'steel', (x, 21, 1), 7, 1, 'x')
        cyl(G, 'teal', (x, 21, 1), 5, 2, 'x')
    spout(G, 0, 21, 6, 33, 4, 'dark')
    for z in range(10, 30, 3):
        torus(G, 'copper', (0, 21, z), 4, .85, 'z', 12)
    piece('turret2', (0, 12, -18))
    piece('gun2', (0, 20, -18), 'turret2')
    piece('flare2', (0, 20, -11), 'gun2')
    cyl('turret2', 'teal', (0, 13, -18), 6, 9)
    box('gun2', 'team', (0, 20, -18), (13, 7, 12), 1)
    for x in (-3, 3):
        spout('gun2', x, 20, -16, -11, 2.5, 'steel')


def mart():
    mount(40, 48, 16, 31, 3.6)
    box(G, 'team', (0, 16, -4), (18, 12, 18), 2)
    spout(G, 0, 16, 4, 31, 3.6, 'ivory')
    for z in (7, 24):
        cyl(G, 'teal', (0, 16, z), 5, 4, 'z')
    for x in (-13, 13):
        for z in (-13, -4, 5):
            cyl(T, 'chrome', (x, 15, z), 4, 10, n=12)
            cyl(T, 'teal', (x, 15, z), 4.1, 7, n=12)
            torus(T, 'steel', (x, 20, z), 3.8, .5, n=12)
    dial(G, 5, 17, 5, 2)


def merl():
    mount(46, 54, 21, 26, 4.5, True)
    box(T, 'team', (0, 14, 0), (24, 7, 42), 2)
    cyl(G, 'ivory', (0, 21, -4), 9, 32, 'z', bevel=1)
    cyl(G, 'teal', (0, 21, -2), 9.25, 15, 'z')
    ball(G, 'ivory', (0, 21, 12), (9, 9, 8))
    cyl(G, 'chrome', (0, 21, 20), 4, 7, 'z')
    cyl(G, 'red', (0, 21, 24), 5, 4, 'z')
    for x in (-12, 12):
        box(G, 'team', (x, 21, -16), (8, 2, 14), .8)
        box(T, 'hazard', (x, 18, 0), (4, 1, 21))


def york():
    mount(31, 38, 23, 22, 3.4)
    box(T, 'teal', (0, 15, 0), (21, 13, 20), 2)
    spout(G, 0, 23, -6, 22, 4.5, 'ivory')
    cyl(G, 'team', (0, 23, 18), 6, 6, 'z')
    for x in (-10, 10):
        cyl(T, 'glass', (x, 20, -7), 5, 18)
        for y in (12, 28):
            cyl(T, 'team', (x, y, -7), 5.5, 4, bevel=.6)
        for y in (16, 19, 22):
            torus(T, 'chrome', (x, y, -7), 5, .45, n=12)
        cable(T, 'teal', [(x, 28, -7), (x, 31, -7), (0, 31, -7), (0, 25, -7)], 1)


def seer():
    piece(T, (0, 16, 0))
    chassis(11, 3, 7, 2)
    box(B, 'ivory', (0, 11, 0), (19, 8, 26), 2)
    cyl(B, 'dark', (0, 16, 0), 7, 4)
    box(T, 'team', (0, 22, 0), (25, 9, 17), 2)
    box(T, 'glass', (0, 22, 8), (21, 5, 3), .6)
    box(T, 'red', (0, 22, 9.6), (18, 1, .3))
    box(T, 'teal', (0, 27, 0), (24, 2, 16), .6)
    for x in range(-8, 9, 2):
        box(T, 'black', (x, 28, 0), (.6 if x%4 else 1.2, .5, 10))
