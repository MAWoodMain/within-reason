"""The Union's wet appliances and magnetic tool racks."""
from math import cos, sin, tau

from factory import box, cable, cyl, piece, rod, torus

B = 'base'
SIDES = (-1, 1)


def raft(x, z):
    box(B, 'dark', (0, 4, 0), (x*2, 5, z*2), 2)
    box(B, 'teal', (0, 6, 0), (x*2-2, 3, z*2-2), 1)
    for s in SIDES:
        cyl(B, 'team', (s*(x-4), 3, 0), 4, 2*z, 'z', 10, 1)
        for end in SIDES:
            cyl(B, 'rubber', (s*(x-4), 3, end*(z-6)), 4.3, 3, 'z', 10)
            box(B, 'amber', (s*(x-4), 7.6, end*(z-6)), (3, 1.4, 2), .5)


def tide():
    raft(20, 20)
    wheel = piece('wheel', (0, 15, 0))
    for s in SIDES:
        box(B, 'ivory', (s*14, 12, 0), (6, 13, 15), 2)
        cyl(B, 'dark', (s*17, 15, 0), 4, 3, 'x')
        cyl(B, 'team', (s*19, 15, 0), 3, 2, 'x')
        torus(wheel, 'copper', (s*8, 15, 0), 8, 1, 'x')
    cyl(wheel, 'steel', (0, 15, 0), 3, 24, 'x')
    for i in range(10):
        a = tau*i/10
        y, z = cos(a), sin(a)
        box(wheel, 'team' if i % 2 else 'ivory', (0, 15+y*9, z*9), (20, 5, 1.8), .4, (a+.35, 0, 0))
        for x in (-8, 8):
            rod(wheel, 'dark', (x, 15, 0), (x, 15+y*8, z*8), .75)


def plinth(x, z):
    box(B, 'rubber', (0, 3, 0), (2*x, 6, 2*z), 2)
    box(B, 'team', (0, 6, 0), (2*x-2, 4, 2*z-2), 1.5)
    for s in SIDES:
        box(B, 'hazard', (0, 4, s*z), (x, 3, .5))


def uwes():
    plinth(30, 30)
    for x in (-18, 0, 18):
        box(B, 'ivory', (x, 12, 0), (16, 12, 49), 2)
        box(B, 'teal', (x, 18, 0), (16, 4, 49), 1.5)
        for z in (-17, 17):
            cyl(B, 'red' if z > 0 else 'black', (x, 20, z), 4, 3)
            cyl(B, 'chrome', (x, 22, z), 2.5, 2)
        box(B, 'glass', (x, 20, 0), (10, 1, 20))
        for z in range(-7, 9, 5):
            box(B, 'cyan', (x, 21, z), (7, 1, 3))
    for z in (-17, 17):
        rod(B, 'copper', (-18, 22, z), (18, 22, z), 1.4)


def uwms():
    plinth(30, 30)
    box(B, 'teal', (0, 18, 0), (52, 24, 52), 5)
    box(B, 'rubber', (0, 28, 0), (55, 4, 55), 1.8)
    box(B, 'ivory', (0, 32, 0), (56, 7, 56), 3)
    for s in SIDES:
        for p in SIDES:
            box(B, 'team', (17*s, 26, 26*p), (8, 16, 5), 1.6)
            cyl(B, 'steel', (17*s, 27, 29*p), 2.3, 2, 'z', 8)
        box(B, 'dark', (s*25, 20, 0), (5, 8, 30), 2)
        rod(B, 'chrome', (s*28, 20, -12), (s*28, 20, 12), 2)
    cyl(B, 'dark', (0, 35, 0), 13, 2)
    torus(B, 'team', (0, 37, 0), 10, 1.7)
    for a in range(3):
        box(B, 'team', (0, 37, 0), (20, 2, 2), .5, (0, tau*a/6, 0))


def uwfus():
    plinth(42, 28)
    cyl(B, 'glass', (0, 23, 0), 14, 60, 'x')
    for x in range(-20, 21, 5):
        torus(B, 'orange', (x, 23, 0), 15, 1.7, 'x')
    for s in SIDES:
        cyl(B, 'ivory', (s*31, 23, 0), 17, 14, 'x', 20, 2)
        cyl(B, 'team', (s*38, 23, 0), 12, 5, 'x', 16, 1)
        cyl(B, 'dark', (s*41, 23, 0), 8, 2, 'x')
        cyl(B, 'amber', (s*42, 23, 0), 5, 1, 'x')
        cable(B, 'copper', [(-31, 23, s*14), (-26, 23, s*21),
                            (26, 23, s*21), (31, 23, s*14)], 2.3)
        for x in (-18, 18):
            box(B, 'teal', (x, 16, s*21), (6, 21, 8), 2)


def uwmme():
    plinth(29, 29)
    cyl(B, 'teal', (0, 17, 0), 17, 24, bevel=2)
    cyl(B, 'team', (0, 26, 0), 19, 5, bevel=1)
    cyl(B, 'ivory', (0, 32, 0), 16, 10, bevel=2)
    rotor = piece('rotor', (0, 37, 0))
    cyl(rotor, 'glass', (0, 37, 0), 12, 3)
    for i in range(6):
        a = tau*i/6
        box(rotor, 'cyan', (7*sin(a), 39, 7*cos(a)), (2, 1, 7), .4, (0, a+.45, 0))
    cyl(rotor, 'chrome', (0, 40, 0), 4, 4, n=6)
    for s in SIDES:
        cable(B, 'copper', [(0, 19, s*14), (0, 19, s*22), (s*17, 19, s*22),
                            (s*22, 14, s*22), (s*22, 6, s*22)], 4)
        cyl(B, 'steel', (s*22, 9, s*22), 6, 4)
        cyl(B, 'dark', (s*22, 15, -s*20), 5, 20)
        cyl(B, 'amber', (s*22, 25, -s*20), 4, 4)


def rack(offset):
    cyl(B, 'dark', (0, offset+4, 0), 15, 8, bevel=1)
    cyl(B, 'team', (0, offset+8, 0), 14, 5, bevel=1)
    turret = piece('turret', (0, offset+10, 0))
    cyl(turret, 'steel', (0, offset+12, 0), 11, 5)
    y = offset+23
    for s in SIDES:
        box(turret, 'teal', (s*9, y-5, 0), (6, 17, 11), 2)
        cyl(turret, 'team', (s*12, y, 0), 5, 4, 'x', 12, 1)
        cyl(turret, 'chrome', (s*14, y, 0), 3, 1, 'x', 6)
    head = piece('head', (0, y, 0), turret)
    cyl(head, 'ivory', (0, y, -2), 7, 18, 'z', 12, 1.5)
    cyl(head, 'dark', (0, y, -11), 5, 4, 'z')
    cyl(head, 'team', (0, y, 7), 7, 4, 'z')
    cyl(head, 'black', (0, y, 11), 4, 5, 'z')
    nano = piece('nano', (0, y, 15), head)
    cyl(nano, 'cyan', (0, y, 14), 2.5, 2, 'z')
    for s in SIDES:
        cable(head, 'chrome', [(s*5, y, 7), (s*6, y, 13), (s*4, y, 16)], 1.2)
    for z in (-7, -3, 1):
        box(head, 'glass', (0, y+7, z), (6, 1, 2), .4)


def nanotc():
    rack(0)


def nanotcplat():
    raft(19, 19)
    cyl(B, 'ivory', (0, 12, 0), 12, 13)
    for s in SIDES:
        cable(B, 'copper', [(s*15, 6, 0), (s*15, 13, 0), (s*11, 16, 0)], 1.8)
    rack(18)


def coin_spinner(y, r):
    collar = piece('collar', (0, y-3, 0))
    cyl(collar, 'steel', (0, y-2, 0), r+1, 2)
    core = piece('core', (0, y, 0))
    cyl(core, 'glass', (0, y-6, 0), 1.8, 11)
    cyl(core, 'cyan', (0, y, 0), 2.2, 2)
    rotor = piece('rotor', (0, y, 0))
    cyl(rotor, 'copper', (0, y, 0), r, 3, bevel=.6)
    cyl(rotor, 'yellow', (0, y+1.5, 0), r*.82, 1)
    box(rotor, 'black', (0, y+2, 0), (r*1.25, .6, r*.26))
    for s in SIDES:
        box(rotor, 'amber', (0, y+2, s*r*.5), (r*.6, .6, 1.5))


def fmkr():
    raft(20, 20)
    box(B, 'ivory', (0, 14, 0), (26, 16, 28), 3)
    box(B, 'team', (0, 20, 0), (27, 4, 29), 1)
    box(B, 'glass', (0, 14, 14), (18, 6, 2), 1)
    for x in (-5, 0, 5):
        box(B, 'cyan', (x, 14, 15), (3, 2, 1))
    coin_spinner(23, 10)


def uwmmm():
    raft(36, 29)
    for s in SIDES:
        x = s*23
        cyl(B, 'ivory', (x, 19, 0), 10, 44, 'z', 16, 2)
        for z in (-14, 14):
            cyl(B, 'team', (x, 19, z), 11, 5, 'z')
        for z in (-22, 22):
            cyl(B, 'dark', (x, 19, z), 7, 4, 'z')
            cyl(B, 'cyan', (x, 19, z), 4, 5, 'z')
        cable(B, 'copper', [(x, 23, -9), (x, 32, -9), (s*11, 32, -9), (0, 23, -9)], 2)
    cyl(B, 'teal', (0, 18, 0), 14, 24)
    cyl(B, 'team', (0, 29, 0), 16, 6, bevel=1)
    cyl(B, 'dark', (0, 32, 0), 14, 4)
    coin_spinner(35, 13)
