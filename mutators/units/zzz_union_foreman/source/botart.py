"""Walking power tools. All heights are in elmos from the sole of the boot."""
from math import cos, sin, tau
from factory import box, cyl, torus, piece, ball, cable, rod

SIDES = (-1, 1)


def walker(hip, width=6, pairs=1):
    """Alternating gait groups on a shared gearbox, with a swivel above."""
    for i in range(pairs):
        z = (i-(pairs-1)/2)*7
        for s in SIDES:
            x = s*width
            p = piece('boot'+str(2*i+int(s > 0)+1), (x, hip, z))
            rod(p, 'steel', (x, hip, z), (x+s, 4, z+1), 1.7)
            box(p, 'teal', (x+s, hip*.55, z+1), (4.8, hip*.55, 4.5), .8)
            cyl(p, 'team', (x+s, hip*.64, z+1), 2.7, 5, 'x', 10)
            cyl(p, 'chrome', (x+4*s, hip*.64, z+1), 1.4, 1, 'x', 8)
            d = 6 if pairs > 1 else 10
            box(p, 'rubber', (x+s, 1, z+1), (6, 2, d), .45)
            box(p, 'ivory', (x+s, 3, z+1), (6, 3, d), .8)
            box(p, 'team', (x+s, 3, z+d*.5), (6, 2, 2.5), .4)
    box('base', 'dark', (0, hip-1, 0), (width*2+4, 5, pairs*5+4), 1)
    cyl('base', 'steel', (0, hip+1, 0), width+1, 3)
    t = piece('turret', (0, hip+2, 0))
    box(t, 'teal', (0, hip+4, 0), (width*2+3, 5, 12), 1)
    box(t, 'black', (0, hip+4, 6), (11, 4, 2), .7)
    for s in SIDES:
        box(t, 'cyan', (3*s, hip+4, 7), (2, 2.6, 1), .35)
        cyl(t, 'team', (s*(width+1), hip+4, 0), 3.6, 3, 'x', 12)
    box(t, 'hazard', (0, hip+4, -6), (10, 2, 1))
    return t


def gun(y, z, parent='turret', x=0, suffix=''):
    p = piece('gun'+suffix, (x, y, 0), parent)
    piece('flare'+suffix, (x, y, z), p)
    return p


def nozzle(p, y, z, radius, color='cyan', x=0):
    cyl(p, 'dark', (x, y, z-2), radius, 4, 'z')
    cyl(p, 'black', (x, y, z), radius*.8, 1, 'z')
    cyl(p, color, (x, y, z+.6), radius*.54, .5, 'z')


def pw():
    walker(10, 5)
    p = gun(22, 17)
    cyl(p, 'ivory', (0, 22, 0), 7, 15, 'z', bevel=1)
    cyl(p, 'team', (0, 22, 9), 5, 6, 'z')
    nozzle(p, 22, 16, 3.6, 'amber')
    cyl(p, 'teal', (0, 22, -7), 7.5, 4, 'z')
    for x in range(-4, 5, 2):
        box(p, 'black', (x, 22, -9), (1, 10-abs(x), 1))
    for s in SIDES:
        cyl(p, 'team', (s*7, 22, 0), 3, 1, 'x')
        cyl(p, 'chrome', (s*7.6, 22, 0), 1, 1, 'x')


def rock():
    walker(10)
    p = gun(21, 15)
    box(p, 'steel', (0, 20, 1), (14, 7, 25), 1)
    box(p, 'team', (0, 25, 1), (16, 6, 26), 1.5, (.12, 0, 0))
    box(p, 'black', (0, 20, 12), (11, 5, 6), .7)
    box(p, 'amber', (0, 21, 15), (7, 1, 1))
    cyl(p, 'dark', (0, 22, -8), 4, 18, 'x')
    for s in SIDES:
        cyl(p, 'ivory', (s*9, 22, -8), 2.5, 1, 'x')
        for i in range(6):
            box(p, 'chrome', (s*7, 20, i*2-3), (2, 4, 1))


def ham():
    walker(10, 7)
    p = gun(22, 16)
    cyl(p, 'team', (0, 22, -2), 7, 17, 'z', bevel=1)
    torus(p, 'chrome', (0, 22, 5), 7, 1, 'z')
    cyl(p, 'ivory', (0, 22, 9), 4, 7, 'z')
    nozzle(p, 22, 15, 5)
    for s in SIDES:
        cyl(p, 'teal', (s*9, 21, -1), 3.5, 14, 'z', bevel=.5)
        ball(p, 'chrome', (s*9, 21, 6), 3)
        cable(p, 'copper', [(s*9, 21, -7), (s*9, 21, -13), (s*4, 21, -13), (s*4, 21, -8)], .8)


def jeth():
    walker(10)
    p = gun(22, 12)
    box(p, 'ivory', (0, 22, 0), (20, 14, 17), 2)
    box(p, 'team', (0, 22, 7), (22, 16, 4), 1)
    box(p, 'black', (0, 22, 9), (19, 12, 1))
    for x in range(-8, 9, 2):
        box(p, 'chrome', (x, 22, 10), (.9, 11, 2))
    nozzle(p, 22, 12, 4)
    for y in range(18, 27, 2):
        box(p, 'teal', (0, y, -9), (16, 1, 2))


def war():
    walker(12, 9)
    p = gun(24, 18)
    box(p, 'team', (0, 25, -1), (13, 13, 21), 2)
    box(p, 'teal', (0, 24, -11), (14, 12, 5), 1)
    cyl(p, 'steel', (0, 24, 11), 5, 9, 'z')
    nozzle(p, 24, 18, 3, 'amber')
    for s in SIDES:
        cyl(p, 'dark', (s*10, 23, 0), 7, 6, 'x')
        cyl(p, 'ivory', (s*13, 23, 0), 6, 2, 'x')
        for i in range(8):
            a = tau*i/8
            cyl(p, 'copper', (s*14, 23+4*cos(a), 4*sin(a)), 1, 1, 'x', 6)


def fast():
    walker(18)
    p = gun(30, 23)
    cyl(p, 'team', (0, 30, -2), 6, 23, 'z', bevel=1)
    cyl(p, 'teal', (0, 30, -11), 7, 6, 'z')
    cyl(p, 'chrome', (0, 30, 15), 1.5, 14, 'z')
    whisk = piece('whisk', (0, 30, 20), p)
    torus(whisk, 'ivory', (0, 30, 20), 5, 1, 'z')
    for i in range(5):
        a = tau*i/5
        rod(whisk, 'steel', (0, 30, 20), (5*cos(a), 30+5*sin(a), 20), .7)
    ball(whisk, 'cyan', (0, 30, 21), 2)
    for s in SIDES:
        box(p, 'ivory', (s*6, 31, 0), (2, 4, 10), .7)


def zeus():
    walker(12, 9)
    p = gun(26, 17)
    box(p, 'ivory', (0, 26, -4), (24, 15, 13), 2)
    for s in SIDES:
        x = s*7
        cyl(p, 'team', (x, 26, 4), 6, 8, 'z')
        cyl(p, 'glass', (x, 26, 10), 3, 10, 'z')
        for z in range(7, 15, 2):
            cyl(p, 'copper', (x, 26, z), 4, 1, 'z')
        ball(p, 'cyan', (x, 26, 16), 3)
        cable(p, 'rubber', [(x, 26, -8), (x, 26, -15), (x, 34, -15), (x, 34, 0), (x, 29, 0)], 1.4)
    rod(p, 'cyan', (-5, 26, 16), (5, 26, 16), .5)


def fido():
    walker(9, 7, 2)
    p = gun(21, 16)
    box(p, 'teal', (0, 21, 0), (20, 12, 22), 2)
    box(p, 'team', (0, 28, -5), (23, 5, 15), 1)
    for s in SIDES:
        cyl(p, 'rubber', (s*8, 21, 9), 5, 10)
        cyl(p, 'ivory', (s*8, 26, 9), 4, 2)
        for i in range(-1, 2):
            ball(p, 'yellow', (s*5, 30, -5+i*5), 2.8)
    nozzle(p, 21, 15, 3.6, 'yellow')


def snipe():
    walker(18, 7)
    p = gun(31, 30)
    cyl(p, 'ivory', (0, 31, -2), 6, 26, 'z', bevel=1)
    cyl(p, 'team', (0, 31, 13), 5, 10, 'z')
    cyl(p, 'dark', (0, 31, 21), 3, 14, 'z')
    for z in (17, 20, 23):
        cyl(p, 'chrome', (0, 31, z), 4, 1, 'z')
    nozzle(p, 31, 29, 4, 'red')
    box(p, 'teal', (0, 37, -3), (6, 6, 9), .6)
    cyl(p, 'black', (0, 41, -3), 3, 16, 'z')
    cyl(p, 'cyan', (0, 41, 5), 2, 1, 'z')
    box(p, 'hazard', (0, 31, -15), (9, 4, 2))


def aak():
    walker(11, 6)
    box('turret', 'ivory', (0, 22, 0), (10, 15, 13), 2)
    cyl('turret', 'team', (0, 29, 0), 5, 4)
    for s in SIDES:
        x = s*10
        t = piece('mount'+str(int(s > 0)+1), (x, 23, 0))
        cyl(t, 'steel', (x, 19, 0), 2, 13)
        p = gun(23, 9, t, x, '2' if s > 0 else '')
        box(p, 'teal', (x, 23, 0), (9, 14, 14), 1)
        box(p, 'team', (x, 23, 6), (10, 14, 4), 1)
        for y in range(19, 28, 4):
            nozzle(p, y, 9, 2, 'amber', x)
        for y in range(18, 29, 2):
            box(p, 'chrome', (x, y, -7), (7, 1, 1))


def spid():
    walker(6, 10, 3)
    p = gun(14, 12)
    box(p, 'ivory', (0, 14, 0), (17, 8, 19), 1)
    box(p, 'black', (0, 18, 0), (12, 1, 13))
    box(p, 'red', (0, 19, 0), (8, 3, 10), .5, (.3, 0, 0))
    for s in SIDES:
        cyl(p, 'team', (s*6, 14, 10), 3, 5, 'z')
        cyl(p, 'cyan', (s*6, 14, 13), 2, 1, 'z')
    nozzle(p, 14, 12, 2)
