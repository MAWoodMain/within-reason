"""Union mobile repair appliances. The slewing body carries a working tool tip."""
from math import cos, sin, tau
from factory import box, ball, cable, cyl, piece, rod, torus
from groundart import dial

B = 'base'
SIDES = (-1, 1)


def eyes(p, y, z, width):
    box(p, 'glass', (0, y, z), (width, width*.4, 1.6), .6)
    for s in SIDES:
        box(p, 'cyan', (s*width*.24, y, z+.84), (width*.12, width*.25, .35), .1)


def walker(height):
    for s, name in zip(SIDES, ('left', 'right')):
        x = s*5.2
        leg = piece(name, (x, 12, 0))
        cyl(leg, 'steel', (x, 8, 0), 2.5, 9, n=10)
        cyl(leg, 'dark', (x, 7, 0), 3, 6, 'x', 10)
        cyl(leg, 'chrome', (x+s*3, 7, 0), 1.8, .8, 'x', 6)
        box(leg, 'rubber', (x, 1, 1), (8, 2, 13), .6)
        box(leg, 'teal', (x, 3.7, 1), (8, 4, 13), 1)
        box(leg, 'hazard', (x, 3.7, 7.5), (6, 2, .3))
    box(B, 'dark', (0, 12, 0), (17, 4, 10), 1)
    t = piece('turret', (0, 13, 0))
    box(t, 'ivory', (0, (height+13)/2, 0), (17, height-13, 14), 2)
    box(t, 'team', (0, 15, 0), (18, 4, 15), 1)
    eyes(t, height-5, 7, 13)
    for x in range(-5, 6, 2):
        box(t, 'dark', (x, 20, -7), (1, 5, .4))
    return t


def ck():
    t = walker(27)
    ball(t, 'team', (0, 26, 0), (9, 5, 7))
    box(t, 'yellow', (0, 26, 2), (19, 2, 16), .8)
    box(t, 'team', (0, 30, 0), (3, 2, 10), .7)
    # Cordless drill and adjustable spanner.
    box(t, 'dark', (-10, 20, 1), (4, 5, 8), .7)
    cyl(t, 'chrome', (-11, 21, 6), 2.5, 13, n=8)
    for s in SIDES:
        box(t, 'steel', (-11+s*2.5, 28, 6), (2, 5, 4), .6)
    cyl(t, 'team', (11, 20, 3), 4, 13, 'z', 12, .5)
    cyl(t, 'dark', (11, 20, 10), 3, 3, 'z', 10)
    cyl(piece('nano', (11, 20, 14), t), 'cyan', (11, 20, 13), 1, 4, 'z', 8)


def ack():
    t = walker(32)
    dial(t, 0, 20, 7, 3)
    box(t, 'teal', (0, 31, 0), (19, 4, 16), 1)
    for s in SIDES:
        x = s*11
        cyl(t, 'black', (x, 23, 0), 3.5, 13)
        for y in range(19, 29, 2):
            torus(t, 'copper', (x, y, 0), 3.6, .75, n=10)
        cable(t, 'yellow', [(x, 29, 0), (x, 34, 0), (s*6, 34, 0), (s*6, 30, 0)], 1)
        cyl(t, 'steel', (x, 23, 6), 2.7, 8, 'z')
        rod(t, 'cyan', (x, 23, 10), (x, 23, 14), 1)
    piece('nano', (11, 23, 14), t)


def rectr():
    t = walker(28)
    cable(t, 'team', [(-6, 27, 0), (-6, 32, 0), (6, 32, 0), (6, 27, 0)], 1.6)
    for w, h in [(6, 2), (2, 6)]:
        box(t, 'red', (0, 18, 7.6), (w, h, 1))
    for s in SIDES:
        x = s*11
        cable(t, 'black', [(s*6, 21, -5), (x, 18, -7), (x, 12, -5),
                           (x, 12, 4), (x, 20, 6)], 1.1)
        box(t, 'teal', (x, 21, 1), (5, 6, 11), 1)
        box(t, 'team', (x, 21, 7), (6, 12, 3), 1)
        box(t, 'chrome', (x, 21, 9), (5, 10, 2), .6)
    piece('nano', (11, 21, 10), t)


def truck(long):
    length = 46 if long else 40
    offset = 15 if long else 12
    box(B, 'dark', (0, 8, 0), (25, 7, length), 2)
    box(B, 'teal', (0, 13, 0), (34, 4, length), 1.2)
    box(B, 'hazard', (0, 8, length/2), (22, 4, 1))
    for s in SIDES:
        x = s*14
        for i, z in enumerate((-offset, -offset+11, offset)):
            wheel = piece('wheel'+str(i)+('l' if s < 0 else 'r'), (x, 5.5, z))
            cyl(wheel, 'rubber', (x, 5.5, z), 5.5, 7, 'x', 12, .6)
            cyl(wheel, 'chrome', (x+s*3.6, 5.5, z), 3.8, .8, 'x', 12)
            cyl(wheel, 'team', (x+s*4, 5.5, z), 2.6, 1, 'x', 6)
            for a in (0, tau/3, -tau/3):
                cyl(wheel, 'steel', (x+s*4.5, 5.5+1.5*cos(a), z+1.5*sin(a)), .5, .6, 'x', 6)
        box(B, 'amber', (x, 13, length/2), (4, 2, 1))
        box(B, 'red', (x, 13, -length/2), (4, 2, 1))


def cv():
    truck(True)
    box(B, 'ivory', (0, 18, 15), (26, 9, 15), 2)
    box(B, 'glass', (0, 23, 15), (25, 7, 14), 2)
    eyes(B, 23, 22, 16)
    box(B, 'team', (0, 27, 15), (27, 3, 16), 1)
    box(B, 'dark', (0, 29, 15), (18, 1.5, 4))
    for s in SIDES:
        cyl(B, 'amber', (s*7, 30, 15), 2, 2)
        box(B, 'team', (s*13, 17, -9), (6, 6, 26), 1)
        box(B, 'steel', (s*13, 20, -9), (3, 1, 9))
    t = piece('turret', (0, 15, -6))
    cyl(t, 'steel', (0, 16, -6), 8, 3)
    box(t, 'yellow', (0, 22, -13), (7, 6, 22), 1, (.49, 0, 0))
    rod(t, 'black', (0, 26, -22), (0, 18, -22), .7)
    cable(t, 'chrome', [(0, 19, -22), (0, 16, -22), (4, 16, -22), (4, 19, -22)], 1)
    cyl(piece('nano', (0, 26, -23), t), 'cyan', (0, 26, -23), 2, 2, 'z')


def acv():
    truck(False)
    t = piece('turret', (0, 15, 0))
    cyl(t, 'steel', (0, 16, 0), 14, 4)
    box(t, 'ivory', (0, 26, -3), (27, 18, 25), 3)
    box(t, 'team', (0, 34, -3), (28, 6, 26), 2)
    eyes(t, 31, 10, 16)
    dial(t, 0, 23, 10, 4)
    for s in SIDES:
        x = s*14
        cyl(t, 'teal', (x, 26, 0), 7, 6, 'x', 12)
        cyl(t, 'yellow', (x+s*3, 26, 0), 4, 1, 'x', 6)
        cable(t, 'copper', [(x, 26, -3), (x, 36, -12), (s*9, 42, -12), (0, 42, -12)], 1)
        box(t, 'steel', (x, 26, 11), (5, 5, 17), 1)
        for h in (-4, 4):
            box(t, 'team', (x, 26+h, 18), (6, 4, 8), 1)
        cyl(t, 'cyan', (x, 26, 20), 2, 2, 'z')
    piece('nano', (14, 26, 21), t)


def drone(advanced):
    radius = 6 if advanced else 7
    y = 8 if advanced else 6
    box(B, 'ivory', (0, y, 0), (13, 7, 21 if advanced else 14), 2)
    box(B, 'team', (0, y+3, 0), (12, 3, 19 if advanced else 13), 1)
    eyes(B, y, 10 if advanced else 7, 10)
    for s in SIDES:
        x = s*12
        for index, z in enumerate((-9, 9) if advanced else (0,)):
            rod(B, 'dark', (s*5, y, z*.6), (x, y, z), 2)
            torus(B, 'teal', (x, y, z), radius, 1.3, n=16)
            torus(B, 'team', (x, y+1, z), radius, .6, n=16)
            r = piece('fan'+str(index)+('l' if s < 0 else 'r'), (x, y, z))
            cyl(r, 'chrome', (x, y, z), 2, 4, n=10)
            for i in range(3):
                a = i*tau/3
                box(r, 'dark', (x+2.8*cos(a), y, z-2.8*sin(a)), (radius-2, .7, 2),
                    rot=(.2, a, 0))
        cable(B, 'steel', [(s*4, y, -4), (s*6, 1, -5), (s*6, 1, 5), (s*4, y, 4)], .75)
    t = piece('turret', (0, y-3, 0))
    cyl(t, 'dark', (0, y-4, 0), 4, 3)
    torus(t, 'yellow', (0, y-4, 0), 4, .6)
    cyl(piece('nano', (0, y-6, 0), t), 'cyan', (0, y-5.5, 0), 2, 1)


def ca():
    drone(False)


def aca():
    drone(True)


def cs():
    box(B, 'dark', (0, -3, 0), (28, 13, 49), 4)
    box(B, 'teal', (0, 3, 0), (30, 6, 50), 2)
    box(B, 'ivory', (0, 12, -10), (22, 14, 19), 2)
    box(B, 'glass', (0, 16, -10), (23, 6, 20), 2)
    eyes(B, 16, 0, 14)
    box(B, 'team', (0, 20, -10), (25, 4, 21), 1.3)
    cyl(B, 'amber', (0, 23, -10), 2, 3)
    for s in SIDES:
        torus(B, 'orange', (s*12, 11, -10), 4, 1.2, 'x', 14)
        for z in (-19, 0, 19):
            cyl(B, 'rubber', (s*15, 2, z), 3, 3, 'x', 10)
    t = piece('turret', (0, 6, 13))
    cyl(t, 'steel', (0, 8, 13), 8, 4)
    box(t, 'yellow', (0, 13, 13), (6, 12, 6), 1)
    box(t, 'team', (0, 18, 17), (6, 5, 17), 1)
    box(t, 'hazard', (0, 18, 25), (6, 4, 1))
    cyl(piece('nano', (0, 13, 24), t), 'cyan', (0, 14, 24), 2, 4)


def acsub():
    ball(B, 'teal', (0, 5, -4), (14, 13, 28), 20)
    for z in (-14, 0):
        torus(B, 'team', (0, 5, z), 12, 2, 'z', 18)
    for s in SIDES:
        x = s*14
        cyl(B, 'ivory', (x, 6, -6), 5, 28, 'z', 12, .8)
        cyl(B, 'dark', (x, 6, -21), 4, 3, 'z')
        cyl(B, 'cyan', (x, 6, -23), 3, 1, 'z')
        rod(B, 'team', (x, 6, 7), (x, 1, 23), 2.5)
        cyl(B, 'chrome', (x, 1, 25), 2, 6, 'z')
    t = piece('turret', (0, 10, 15))
    ball(t, 'team', (0, 10, 15), 12, 16)
    cyl(t, 'glass', (0, 10, 24), 8, 6, 'z')
    torus(t, 'copper', (0, 10, 27), 8, 1.5, 'z')
    eyes(t, 10, 27, 12)
    for x in (-5, 0, 5):
        box(t, 'steel', (x, 10, 28.5), (.7, 13, .7))
    cyl(piece('nano', (0, 2, 25), t), 'cyan', (0, 2, 25), 2, 4, 'z')
