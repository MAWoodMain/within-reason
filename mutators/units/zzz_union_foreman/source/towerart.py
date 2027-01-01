"""Union sentries. Preserve the BAR COB pivots for aiming, cycling and smart trajectory."""
from math import cos, sin, tau
from factory import box, cyl, torus, piece, rod, ball

B = 'base'


def disc(part, mat, y, r, h):
    cyl(part, mat, (0, y, 0), r, h, bevel=min(.6, h*.22, r*.08))


def pedestal(r, h, floating=False):
    if floating:
        disc(B, 'rubber', -4, r+1, 9)
        torus(B, 'team', (0, 0, 0), r, 2)
        for i in range(6):
            a = i*tau/6
            box(B, 'ivory', (r*sin(a), 0, r*cos(a)), (5, 5, 5), 1, (0, a, 0))
    disc(B, 'dark', 2, r, 4)
    disc(B, 'team', 5, r*.96, 3)
    disc(B, 'ivory', h/2+3, r*.76, h-6)
    for s in (-1, 1):
        box(B, 'teal', (r*.71*s, h/2+3, 0), (r*.2, h-6, r*.65), 1)
    box(B, 'black', (0, h*.5+3, .75*r), (.8*r, h*.45, 2), .5)
    for i in (-1, 0, 1):
        box(B, 'amber' if i == 1 else 'cyan', (i*r*.22, h*.5+3, .75*r+1),
            (.13*r, h*.28, 1), .2)
    disc(B, 'teal', h, r*.86, 3)
    disc(B, 'steel', h+2, r*.65, 2)


def lamp(part, x, y, z, r):
    cyl(part, 'ivory', (x, y, z/2), r, z, 'z', bevel=.7)
    for dz, mat in [(1, 'teal'), (.4*z, 'team'), (z-3, 'black')]:
        cyl(part, mat, (x, y, dz), r+1, 4, 'z')
    torus(part, 'chrome', (x, y, z), r*.9, 1, 'z')
    ball(part, 'cyan', (x, y, z), (r*.77, r*.77, 2))
    for j in range(4):
        box(part, 'dark', (x, y+r, z*.57+j*1.8), (r, 1, 1))


def llt():
    pedestal(15, 44)
    t = piece('turret', (0, 46, 0))
    disc(t, 'team', 49, 13, 6)
    for s in (-1, 1):
        box(t, 'dark', (s*11, 58, 0), (5, 20, 8), 1)
        cyl(t, 'team', (s*13, 67, 0), 5, 4, 'x')
    holder = piece('sleeve', (0, 67, 0), t)
    ball(holder, 'teal', (0, 66, -3), 10)
    barrel = piece('barrel', (0, 64, 21), holder)
    lamp(barrel, 0, 65, 25, 9)
    piece('flare', (0, 65, 27), barrel)


def floodlight(sea):
    h, y = (31, 40) if sea else (75, 79)
    pedestal(23 if sea else 16, h-3, sea)
    if sea:
        disc(B, 'team', 18, 18, 5)
        torus(B, 'chrome', (0, 27, 0), 20, 1)
    else:
        for i in range(3):
            disc(B, 'teal', 20+17*i, 13, 3)
    t = piece('turret', (0, h, 0))
    disc(t, 'team', h, 14, 5)
    box(t, 'teal', (0, y, -3), (11, 19, 20), 2)
    for n, s in enumerate([1, -1], 1):
        gun = piece('gunl' if s > 0 else 'gunr', (0, y, 0), t)
        lamp(gun, 13*s, y, 25, 7)
        piece('flare'+str(n), (13*s, y, 27), gun)
    if sea:
        disc(t, 'team', 53, 10, 4)
        disc(t, 'amber', 57, 6, 6)
        disc(t, 'dark', 61, 8, 2)


def hlt():
    floodlight(False)


def fhlt():
    floodlight(True)


def missile(sea):
    h, y = (22, 44) if sea else (31, 48)
    pedestal(21, h-3, sea)
    t = piece('turret', (0, h, 0))
    disc(t, 'team', h, 17, 6)
    for s in (-1, 1):
        box(t, 'teal', (15*s, (h+y)/2, 0), (5, y-h+3, 10), 1)
        cyl(t, 'chrome', (17*s, y, 0), 5, 4, 'x')
    rack = piece('launcher', (0, y, 0), t)
    cover = piece('sleeve', (0, y, 22), rack)
    tip = piece('barrel', (0, y+3, 27), cover)
    if sea:
        cyl(rack, 'ivory', (0, y, 2), 12, 31, 'z', bevel=1)
        cyl(cover, 'team', (0, y, 18), 12, 8, 'z')
        cyl(tip, 'chrome', (0, y, 23), 11, 4, 'z')
        for i in range(6):
            a = i*tau/6
            cyl(tip, 'black', (7*sin(a), y+7*cos(a), 25), 2, 1, 'z', 8)
    else:
        box(rack, 'dark', (0, y, 0), (22, 14, 23), 2)
        box(cover, 'team', (0, y, 16), (26, 14, 19), 2)
        for x in (-7, 0, 7):
            for dy in (-3, 3):
                box(tip, 'black', (x, y+dy, 25), (5, 4, 2), .5)
                box(tip, 'amber', (x, y+dy, 26), (3, 1, 1))
        for s in (-1, 1):
            box(rack, 'ivory', (s*10, y+7, 0), (4, 4, 29), 1)
    piece('flare', (0, y+(5 if sea else 3), 28), rack)


def rl():
    missile(False)


def frt():
    missile(True)


def guard():
    pedestal(25, 14)
    t = piece('turret', (0, 17, 0))
    disc(t, 'teal', 17, 19, 6)
    for s in (-1, 1):
        box(t, 'dark', (s*20, 24, 0), (6, 16, 10), 1)
        cyl(t, 'team', (s*23, 29, 0), 6, 5, 'x')
    pot = piece('sleeves', (0, 29, 0), t)
    disc(pot, 'ivory', 29, 17, 18)
    disc(pot, 'team', 38, 18, 4)
    disc(pot, 'steel', 41, 15, 2)
    box(pot, 'black', (0, 44, 0), (15, 4, 6), 1)
    for i, x in enumerate((-4, 4), 1):
        barrel = piece('barrel'+str(i), (0, 27, 19), pot)
        nozzle(barrel, x, 27, 14, 21, 3.5)
        piece('flare'+str(i), (x, 27, 35), barrel)
    piece('turretmidpoint', (0, 28, 0))


def nozzle(part, x, y, z, length, r):
    cyl(part, 'steel', (x, y, z+length/2), r*.8, length, 'z')
    for dz, mat in [(1, 'team'), (length-3, 'dark')]:
        cyl(part, mat, (x, y, z+dz), r, 6, 'z')
    cyl(part, 'black', (x, y, z+length), r*.68, .8, 'z')
    torus(part, 'amber', (x, y, z+length), r*.74, .35, 'z', 12)


def brtha():
    pedestal(28, 54)
    for y in (14, 26, 38):
        box(B, 'dark', (0, y, 20), (25, 9, 6), 1)
        box(B, 'ivory', (0, y, 24), (22, 7, 4), .7)
        box(B, 'steel', (0, y, 27), (8, 2, 3), .4)
    t = piece('turret', (0, 57, 0))
    disc(t, 'teal', 57, 23, 6)
    for s in (-1, 1):
        box(t, 'team', (s*17, 68, -10), (7, 25, 19), 2)
        cyl(t, 'chrome', (s*21, 75, -10), 8, 3, 'x')
    boom = piece('sleeve', (0, 75, -10), t)
    box(boom, 'ivory', (0, 76, 2), (26, 24, 54), 3)
    box(boom, 'hazard', (0, 89, 15), (24, 2, 12))
    barrel = piece('barrel', (0, 77, 31), boom)
    nozzle(barrel, 0, 77, 26, 63, 10)
    for z in (37, 43, 49, 55, 61, 67):
        cyl(barrel, 'copper', (0, 77, z), 10, 3, 'z')
    piece('flare', (0, 77, 89), barrel)


def flak():
    pedestal(18, 13)
    t = piece('xturret', (0, 16, 0))
    disc(t, 'team', 16, 15, 5)
    for s in (-1, 1):
        rod(t, 'teal', (s*13, 16, 0), (s*13, 35, -17), 3)
        cyl(t, 'ivory', (s*13, 31, -13), 7, 5, 'x')
    for i, (y, z) in enumerate(((28, -9), (34, -17))):
        pivot = piece('yturret'+str(i+1), (0, y, z), t)
        box(pivot, 'dark', (0, y, z), (23, 7, 11), 1)
        for j, x in enumerate((6, -7) if not i else (-7, 6)):
            n = str(i*2+j+1)
            barrel = piece('barrel'+n, (x, y, z), pivot)
            nozzle(barrel, x, y, z, 23, 3)
            for dz in range(5, 18, 4):
                cyl(barrel, 'cyan', (x, y, z+dz), 3, 1, 'z', 10)
            piece('flare'+n, (x, y, z+23), barrel)


def fflak():
    pedestal(19, 26, True)
    for y in (10, 15, 20):
        disc(B, 'dark', y, 15, 3)
    t = piece('turret', (0, 30, 0))
    ball(t, 'team', (0, 31, -2), (15, 10, 13))
    disc(t, 'chrome', 41, 4, 4)
    for n, x in enumerate((6, -6), 1):
        pivot = piece('sleeve'+str(n), (0, 30, 0), t)
        cyl(pivot, 'ivory', (x, 30, 10), 6, 17, 'z')
        barrel = piece('barrel'+str(n), (x, 30, 23), pivot)
        nozzle(barrel, x, 30, 18, 14, 5)
        piece('flare'+str(n), (x, 30, 32), barrel)


def drain(large):
    r = 23 if large else 19
    disc(B, 'dark', -1, r+1, 5)
    torus(B, 'team', (0, 1, 0), r, 2)
    t = piece('turret', (0, 0 if large else 2, 0))
    disc(t, 'teal', 2, r-3, 6)
    disc(t, 'black', 5, r-6, 2)
    torus(t, 'chrome', (0, 6, 0), r-6, 1)
    if large:
        for i in range(8):
            a = i*tau/8
            box(t, 'ivory', (12*sin(a), 7, 12*cos(a)), (6, 4, 8), .8, (0, a+.3, 0))
        disc(t, 'amber', 7, 5, 3)
    else:
        for x in range(-8, 9, 4):
            box(t, 'steel', (x, 6, 0), (2, 2, 23-abs(x)), .4)
    y = -17 if large else -11
    launcher = piece('launcher', (0, y+7 if large else y+3, 0), t)
    box(launcher, 'teal', (0, y*.55, -4), (20, -y, 18), 2)
    cyl(launcher, 'ivory', (0, y, 1), 9, 26, 'z', bevel=.6)
    torus(launcher, 'team', (0, y, 13), 9, 1.5, 'z')
    cyl(launcher, 'black', (0, y, 14), 8, 1, 'z')
    if large:
        hinge = piece('hinge', (0, y, 15), launcher)
        door = piece('door', (0, y, 15), hinge)
        box(hinge, 'chrome', (0, y+9, 15), (17, 3, 3), .4)
        cyl(door, 'steel', (0, y, 16), 8, 2, 'z')
        box(door, 'hazard', (0, y, 17), (13, 5, 1))
    else:
        for side, x in (('l', 5), ('r', -5)):
            door = piece('door'+side, (x, y-1, 15), launcher)
            box(door, 'steel', (x, y, 16), (9, 14, 2), .5)
            box(door, 'cyan', (x, y, 17), (2, 7, 1))
    piece('flare', (1 if large else 0, y, 21 if large else 15), launcher)


def tl():
    drain(False)


def atl():
    drain(True)
