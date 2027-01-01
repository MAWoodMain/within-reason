"""Appliances afloat. Hulls straddle Y=0, submarine origins use their stock draft."""
from math import cos, sin, tau
from factory import ball, box, cable, cyl, piece, rod, torus
from seaart import _loft

B = 'base'
SIDES = (-1, 1)


def hull(w, d, h, cabin=0):
    """Chined hull with a rolled enamel gunwale and black rub rail."""
    def rim(y, r):
        return [(x*w*r, y*h, z*d*r) for x, z in (
            (-.76, -1), (.76, -1), (1, -.86), (1, .55), (.61, .88),
            (.16, 1), (-.16, 1), (-.61, .88), (-1, .55), (-1, -.86))]
    for mat, y0, r0, y1, r1 in [
        ('dark', -1.5, .7, .2, .98), ('teal', .2, .98, .7, 1),
        ('rubber', .7, 1.03, .85, 1.03), ('team', .85, 1, 1, 1),
        ('ivory', 1, .94, 1.08, .94),
    ]:
        _loft(mat, [rim(y0, r0), rim(y1, r1)])
    # Raised pilot house with twin illuminated slit windows and running lights.
    y = h*1.85
    box(B, 'teal', (0, h*1.4, cabin), (w*1.25, h*.8, w), h*.2)
    box(B, 'glass', (0, y, cabin), (w*1.23, h*.66, w*.98), h*.16)
    box(B, 'team', (0, y+h*.4, cabin), (w*1.38, h*.25, w*1.06), h*.1)
    for s in SIDES:
        box(B, 'cyan', (s*w*.22, y, cabin+w*.49), (w*.2, h*.32, .5))
        box(B, 'red' if s == 1 else 'cyan', (s*w*.67, y+h*.4, cabin), (1, 1, 2))
        box(B, 'hazard', (s*w*.8, h*1.08, -.52*d), (w*.14, .5, .26*d))
        for i in range(4):
            z = d*(.36-i*.26)
            cyl(B, 'chrome', (s*w, h*.45, z), h*.22, .6, 'x', 8)
            cyl(B, 'black', (s*(w+.32), h*.45, z), h*.15, .3, 'x', 8)
        cyl(B, 'steel', (s*w*.46, h*.3, -d), h*.33, h*.57, 'z')
        cyl(B, 'black', (s*w*.46, h*.3, -d-h*.3), h*.24, .5, 'z')


def nozzle(slot, y, z, r, length, mat='ivory', rear=False, tubes=1):
    """Independent pan, tilt and muzzle for each surface or AA weapon."""
    turn = piece('mount'+str(slot), (0, y, z))
    barrel = piece('pipe'+str(slot), (0, y, z), turn)
    s = -1 if rear else 1
    cyl(B, 'dark', (0, y-r, z), r*1.16, r)
    cyl(turn, 'team', (0, y-r*.53, z), r*1.21, r*.45)
    box(turn, mat, (0, y, z-s*r*.3), (r*2.1, r*1.4, r*1.7), r*.35)
    for side in SIDES:
        cyl(turn, 'steel', (side*r, y, z), r*.6, r*.38, 'x')
        cyl(turn, 'cyan', (side*r*1.21, y, z), r*.31, .35, 'x')
    dia = r/(1.4+tubes)
    for i in range(tubes):
        x = (i-(tubes-1)*.5)*dia*2.4
        for m, at, radius, depth in [
            ('steel', .5, .82, .98), ('teal', .42, 1.04, .31),
            ('copper', .88, 1.16, .2), ('black', .98, .91, .08),
            ('amber', 1.03, .58, .04)
        ]:
            cyl(barrel, m, (x, y, z+s*length*at), dia*radius, depth*length, 'z', 10)
        piece('tip'+str(slot)+'_'+str(i+1), (x, y, z+s*length*1.06), barrel)
    return turn


def decade():
    hull(10, 30, 4)
    # Brass lawn sprinklers, one for each end of the launch.
    for i, sign in enumerate((1, -1), 1):
        z = sign*17
        p = nozzle(i, 8, z, 3.7, 9, 'yellow', sign < 0)
        rod(p, 'copper', (0, 10, z), (0, 12, z), 1)
        cyl(p, 'red', (0, 12, z), 1.4, 9, 'x', 8)
        for s in SIDES:
            cyl(p, 'steel', (s*4, 12, z), 1, 3, 'z', 8)
    box(B, 'ivory', (0, 10, 0), (9, 2, 8), .7)


def pt():
    hull(11, 23, 4)
    nozzle(1, 8, 12, 3.6, 8, 'team')
    nozzle(2, 9, -13, 4.8, 8, rear=True, tubes=2)
    # The condensation basket.
    cyl(B, 'glass', (0, 12, 0), 5.3, 6)
    torus(B, 'chrome', (0, 15, 0), 5.4, .65)
    for i in range(12):
        a = i*tau/12
        rod(B, 'steel', (5.3*cos(a), 9, 5.3*sin(a)), (5.3*cos(a), 15, 5.3*sin(a)), .35)
    ball(B, 'cyan', (0, 14, 0), 2.5)


def pship():
    hull(13, 37, 6)
    nozzle(1, 13, -21, 6, 14, rear=True)
    nozzle(2, 13, 21, 6, 14)
    # Mirrored pressure tanks, control manifold and coiled supply hose.
    for s in SIDES:
        x = s*8.7
        cyl(B, 'yellow', (x, 13, 0), 3.5, 15, 'z')
        for z in (-6, 6):
            cyl(B, 'steel', (x, 13, z), 3.8, 1.5, 'z')
        cable(B, 'rubber', [(x, 13, 7), (x, 13, 10), (x, 18, 10), (x*.4, 18, 6)], .8)
    cyl(B, 'steel', (0, 17, 0), 4.6, 9, 'x')
    for x in range(-3, 4, 2):
        torus(B, 'teal', (x, 17, 0), 4.7, 1, 'x')


def underwater(y, d, r):
    cyl(B, 'teal', (0, y, 0), r, d*1.38, 'z')
    for s in SIDES:
        ball(B, 'ivory', (0, y, s*d*.68), (r, r, d*.25))
        cyl(B, 'team', (0, y, s*d*.58), r*1.04, 3, 'z')
        box(B, 'dark', (s*10, y, -5), (9, 2, d*.52), .6, (0, .3*s, 0))
        box(B, 'team', (s*13, y, -6), (3, 2.4, d*.5), .5, (0, .3*s, 0))
        for z in (-5, 0, 5):
            cyl(B, 'cyan', (s*r, y, z), 1.2, .8, 'x', 10)
    torus(B, 'dark', (0, y, -d*.96), r*.85, 1.3, 'z')
    prop = piece('screw', (0, y, -d*.96))
    cyl(prop, 'team', (0, y, -d*.96), 2, 5, 'z')
    for i in range(3):
        a = i*tau/3
        box(prop, 'copper', (r*.38*cos(a), y+r*.38*sin(a), -d*.96),
            (r*.58, 2, 1.3), .35, (.32, 0, a))
    piece('torpedo', (0, y, d+1))


def sub():
    underwater(6, 21, 7)
    cyl(B, 'copper', (0, 6, 17), 2, 8, 'z')
    ball(B, 'red', (0, 6, 21), (8.2, 8.2, 4.5))
    torus(B, 'rubber', (0, 6, 23), 8, 1, 'z')
    cyl(B, 'black', (0, 6, 24), 6, 4, 'z')
    box(B, 'team', (0, 14, 0), (7, 6, 10), 1)
    box(B, 'glass', (0, 15, 5), (6, 2, 1))


def subk():
    underwater(4, 31, 9)
    # A powered brush running across the nose, with a hose arcing to the rear.
    box(B, 'ivory', (0, 3, 22), (29, 9, 11), 2)
    brush = piece('brush', (0, 2, 28))
    cyl(brush, 'dark', (0, 2, 28), 4, 28, 'x')
    for i in range(-6, 7):
        cyl(brush, 'cyan' if i%2 else 'teal', (i*2, 2, 28), 5, 1.6, 'x', 10)
    cable(B, 'yellow', [(0, 10, -14), (0, 18, -14), (0, 21, -9),
                        (0, 21, 10), (0, 16, 16), (0, 7, 16)], 2.2)
    for z in range(-8, 11, 3):
        cyl(B, 'dark', (0, 21, z), 2.5, 1, 'z', 10)


def crus():
    hull(16, 55, 7)
    nozzle(1, 17, 31, 8.5, 23, tubes=2)
    nozzle(2, 15, -32, 6.7, 16, 'teal', True)
    piece('torpedo', (0, -4, 53))
    # Industrial detergent hopper with a side-loading drum.
    box(B, 'ivory', (0, 24, 0), (19, 17, 18), 2)
    for s in SIDES:
        cyl(B, 'glass', (s*10, 24, 0), 6, 1.5, 'x')
        torus(B, 'team', (s*11, 24, 0), 6, 1.4, 'x')
        for z in (-13, 13):
            cyl(B, 'chrome', (s*9, 14, z), 3.4, 13)
            cyl(B, 'teal', (s*9, 21, z), 3.5, 2)
    for x in (-5, 0, 5):
        box(B, 'black', (x, 26, 9), (3, 9, 1))
        box(B, 'cyan', (x, 24+x*.35, 10), (2, 3, 1))


def aas():
    hull(15, 36, 6)
    nozzle(2, 13, 21, 6, 12, tubes=2)
    nozzle(3, 13, -21, 6, 12, 'team', True, 2)
    # Flaring cooker hood with a radial vent.
    _loft('ivory', [[(x*r, h, z*r*.74) for x,z in ((1,1),(-1,1),(-1,-1),(1,-1))]
                    for h, r in ((14, 14), (21, 8))])
    box(B, 'team', (0, 15, 0), (30, 3, 22), 1)
    cyl(B, 'dark', (0, 23, 0), 7, 5)
    torus(B, 'chrome', (0, 26, 0), 7, 1)
    fan = piece('fan', (0, 26, 0))
    for i in range(6):
        a = i*tau/6
        box(fan, 'teal', (3.6*cos(a), 26, 3.6*sin(a)), (5, 1, 2.4), .3, (.45, -a, 0))
    cyl(fan, 'amber', (0, 26, 0), 2, 2)


def bats():
    hull(30, 72, 12)
    # Twin hydraulic hammers with massive shock-absorbing side caps.
    for i, side in enumerate((-1, 1), 1):
        z = side*40
        p = nozzle(i, 27, z, 15, 34, 'team', side < 0, 3)
        for s in SIDES:
            cyl(p, 'steel', (s*20, 27, z), 10, 9, 'x')
            cyl(p, 'hazard', (s*23, 27, z), 11, 3, 'x')
            cyl(p, 'dark', (s*26, 27, z), 11, 4, 'x')
    box(B, 'ivory', (0, 33, 0), (25, 13, 21), 2)
    for s in SIDES:
        cyl(B, 'teal', (s*17, 30, 0), 5, 21)
        cyl(B, 'dark', (s*17, 41, 0), 4, 2)
    for x in range(-8, 9, 4):
        box(B, 'dark', (x, 40, 0), (2, 1, 14))


def mship():
    hull(21, 40, 8)
    nozzle(1, 21, 21, 10, 19, 'red', tubes=2)
    nozzle(2, 17, -24, 7.5, 11, rear=True, tubes=2)
    # Fire-engine reel and a brass coupling on the forward launcher.
    cyl(B, 'steel', (0, 28, -2), 10, 24, 'x')
    for x in range(-9, 10, 3):
        torus(B, 'red', (x, 28, -2), 10, 1.6, 'x')
    for s in SIDES:
        cyl(B, 'team', (s*12, 28, -2), 13, 2, 'x')
        cyl(B, 'dark', (s*13, 28, -2), 4, 3, 'x')
        cable(B, 'yellow', [(s*15, 27, -2), (s*15, 18, -2),
                            (s*15, 14, 4), (s*15, 14, 14), (s*12, 14, 19)], 1.6)
