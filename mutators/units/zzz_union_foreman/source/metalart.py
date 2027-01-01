"""Union recycling, conversion and storage. Dimensions in elmos."""
from math import sin, cos, tau
from factory import box, cyl, torus, cable, mesh, piece

B = 'base'
SIDES = (-1, 1)


def footing(radius):
    cyl(B, 'rubber', (0, 1, 0), radius, 4, n=12, bevel=.8)
    cyl(B, 'teal', (0, 4, 0), radius-.8, 4, n=12, bevel=.9)
    for i in range(4):
        a = i*tau/4
        box(B, 'team', (sin(a)*(radius-2), 4, cos(a)*(radius-2)),
            (radius*.7, 4, 5), 1, (0, a, 0))


def display(p, y, z):
    box(p, 'black', (0, y, z), (13, 6, 2), .8)
    for s in SIDES:
        box(p, 'cyan', (s*3, y, z+1), (1.6, 3, .6), .22)


def mex():
    """Horseshoe magnet on a rotating induction coil."""
    footing(24)
    cyl(B, 'dark', (0, 8, 0), 19, 5, bevel=1)
    torus(B, 'copper', (0, 8, 0), 19, 1.2)
    r = piece('rotor', (0, 11, 0))
    cyl(r, 'steel', (0, 11, 0), 18, 3, bevel=.5)
    cyl(r, 'glass', (0, 13, 0), 13, 2)
    torus(r, 'cyan', (0, 14, 0), 7, .7)
    box(r, 'team', (0, 28, 0), (31, 10, 12), 2)
    for s in SIDES:
        x = 11*s
        box(r, 'team', (x, 23, 0), (9, 10, 12), .8)
        box(r, 'ivory', (x, 17, 0), (9.5, 8, 12.5), .9)
        box(r, 'black', (x, 19, 0), (10, 1, 13))
        cable(r, 'rubber', [(x, 23, -5), (x, 22, -10), (x*.5, 18, -13),
                            (x*.5, 12, -13)], 1.4)
    display(r, 28, 6)


def moho():
    """Hydraulic scrap compactor with a toothed rotary die."""
    footing(32)
    cyl(B, 'dark', (0, 10, 0), 29, 9, bevel=2)
    r = piece('rotor', (0, 16, 0))
    cyl(r, 'yellow', (0, 16, 0), 24, 4, bevel=.8)
    cyl(r, 'black', (0, 18, 0), 20, 2)
    for i in range(12):
        a = i*tau/12
        box(r, 'steel', (17*sin(a), 21, 17*cos(a)), (5, 9, 10), .65, (0, a, .32))
    for s in SIDES:
        x = 26*s
        box(B, 'teal', (x, 34, 0), (8, 57, 21), 2)
        box(B, 'ivory', (x, 36, 10), (9, 44, 6), 1)
        box(B, 'team', (x, 37, 13), (9, 21, 2), .5)
        cable(B, 'copper', [(x, 13, -7), (x, 15, -15), (x, 45, -15),
                            (x, 50, -9)], 2)
        for y in (18, 54):
            cyl(B, 'dark', (x, y, 13), 3, 2, 'z', 6)
            cyl(B, 'chrome', (x, y, 14), 1.7, 1, 'z', 6)
    box(B, 'team', (0, 60, 0), (62, 12, 26), 3)
    box(B, 'hazard', (0, 54, 13), (43, 3, 1))
    display(B, 61, 13)
    cyl(B, 'dark', (0, 67, 0), 12, 6, bevel=1)
    cyl(B, 'chrome', (0, 47, 0), 10, 16)
    for y in (44, 48, 52):
        torus(B, 'copper', (0, y, 0), 11, 1.6)
    cyl(B, 'teal', (0, 36, 0), 20, 9, bevel=1.5)
    cyl(B, 'steel', (0, 30, 0), 19, 4, bevel=1)


def coin(p, x, y, z, radius):
    cyl(p, 'yellow', (x, y, z), radius, 3, 'z', 20, .5)
    torus(p, 'copper', (x, y, z+1.5), radius*.8, .65, 'z', 16)
    box(p, 'ivory', (x, y, z+1.6), (radius*.32, radius, .7), .2)


def makr():
    """Coin return with a revolving token and a spring-loaded payout tray."""
    footing(20)
    box(B, 'ivory', (0, 18, 0), (27, 26, 21), 2)
    box(B, 'teal', (0, 18, 10), (23, 21, 4), 1)
    box(B, 'black', (0, 14, 12), (17, 8, 2), .7)
    box(B, 'team', (0, 10, 14), (20, 4, 7), 1)
    box(B, 'rubber', (-3, 24, 12), (11, 2, 1))
    box(B, 'dark', (7, 20, 12), (5, 15, 1))
    cyl(piece('core', (7, 15, 13)), 'amber', (7, 15, 13), 2, 2, 'z', 10)
    for s in SIDES:
        box(B, 'team', (s*13, 24, 0), (3, 10, 20), .8)
        for y in (12, 15, 18):
            box(B, 'dark', (s*13.5, y, 0), (1, 1, 13))
    cyl(piece('collar', (0, 31, 0)), 'dark', (0, 31, 0), 9, 2)
    coin(piece('rotor', (0, 32, 0)), 0, 32, 0, 8)


def mmkr():
    """Mint with a safe dial and a carousel of freshly struck coins."""
    footing(30)
    cyl(B, 'ivory', (0, 20, 0), 25, 30, bevel=2)
    for y in (9, 31):
        cyl(B, 'team', (0, y, 0), 26, 5, bevel=.6)
    cyl(piece('collar', (0, 20, 23)), 'dark', (0, 20, 23), 13, 7, 'z', bevel=1)
    torus(B, 'chrome', (0, 20, 27), 11, 1.5, 'z')
    box(B, 'black', (0, 20, 27), (7, 17, 1), .4)
    coin(piece('core', (0, 15, 28)), 0, 15, 28, 5)
    for s in SIDES:
        cable(B, 'teal', [(s*22, 7, 9), (s*27, 11, 9),
                          (s*27, 29, 9), (s*22, 33, 9)], 3)
    r = piece('rotor', (0, 35, 0))
    cyl(r, 'teal', (0, 36, 0), 24, 4, bevel=.8)
    for i in range(6):
        a = tau*i/6
        for j in range(3+i%3):
            cyl(r, 'yellow', (16*sin(a), 39+2.6*j, 16*cos(a)), 6, 2.6, n=10, bevel=.55)
    cyl(r, 'dark', (0, 46, 0), 8, 17, bevel=1)
    torus(r, 'cyan', (0, 53, 0), 8, .7)


def mstor():
    """Industrial wheelie bin with a hinged lid and heavy lifting rail."""
    footing(28)
    box(B, 'teal', (0, 29, 0), (43, 46, 36), 3)
    for s in SIDES:
        cyl(B, 'rubber', (21*s, 9, -13), 8, 7, 'x', 12, 1)
        cyl(B, 'chrome', (25*s, 9, -13), 4, 2, 'x', 8)
        box(B, 'ivory', (s*16, 30, 18), (5, 38, 4), .8)
        for z in (-11, 0, 11):
            box(B, 'dark', (s*21, 32, z), (4, 30, 4), 1)
    box(B, 'dark', (0, 48, 0), (46, 6, 39), 1)
    box(B, 'team', (0, 54, 0), (48, 7, 41), 2)
    cyl(B, 'steel', (0, 52, -21), 3, 46, 'x')
    cable(B, 'rubber', [(-12, 56, 9), (-12, 60, 9), (12, 60, 9), (12, 56, 9)], 1.3)
    box(B, 'hazard', (0, 19, 19), (27, 5, 2))
    display(B, 38, 18)


def estor():
    """Paired rechargeable cells in a charging cradle."""
    footing(21)
    for s in SIDES:
        x = 9*s
        cyl(B, 'ivory', (x, 18, 0), 9, 25, bevel=1)
        cyl(B, 'team', (x, 27, 0), 9.2, 7, bevel=1)
        cyl(B, 'chrome', (x, 32, 0), 4.5, 4, bevel=.5)
        box(B, 'white', (x, 27, 9), (5, 1.3, .6))
        if s > 0:
            box(B, 'white', (x, 27, 9), (1.3, 5, .6))
    box(B, 'teal', (0, 14, 0), (36, 16, 23), 2)
    box(B, 'black', (0, 14, 12), (23, 10, 2), .9)
    for i in range(5):
        box(B, 'cyan' if i < 4 else 'dark', ((i-2)*4, 14, 13), (2.5, 6, .6))


def drag():
    """Doorstop with a rubber sole and a steel pull ring."""
    box(B, 'rubber', (0, 1, 0), (25, 6, 30), 1)
    mesh(B, 'team', [(x, y, z) for x in (-12, 12) for y, z in
                     [(3, -14), (19, -14), (6, 14), (3, 14)]],
         [(0, 1, 2, 3), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5),
          (2, 3, 7, 6), (3, 0, 4, 7)], .8)
    box(B, 'hazard', (0, 12.6, 0), (20, .5, 18), rot=(.435, 0, 0))
    torus(B, 'steel', (0, 18, -12), 3.2, .9, 'z', 12)
