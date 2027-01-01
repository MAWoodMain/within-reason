"""Switchboard, sound systems and strategic appliances."""
from math import cos, sin, tau
from factory import ball, box, cable, cyl, piece, rod, torus

B = 'base'
SIDES = (-1, 1)


def foot(r):
    cyl(B, 'rubber', (0, 2, 0), r, 5, bevel=.7)
    cyl(B, 'team', (0, 6, 0), r-.5, 4, bevel=.5)
    cyl(B, 'teal', (0, 9, 0), r-2, 3)


def arad():
    """Telephone exchange with a scanning handset."""
    foot(16)
    box(B, 'ivory', (0, 28, 0), (23, 39, 21), 3)
    box(B, 'teal', (0, 29, 10), (19, 30, 2), .6)
    box(B, 'black', (0, 39, 11), (16, 5, 2))
    for x in range(-6, 7, 3):
        box(B, 'cyan' if x <= 0 else 'amber', (x, 39, 12), (2, 3, 1))
    for i in range(4):
        for x in (-5, 0, 5):
            box(B, 'team' if x == 5 else 'ivory', (x, 18+i*5, 12), (4, 4, 3), .5)
    for s in SIDES:
        box(B, 'team', (s*11, 28, -1), (3, 28, 12), 1)
        for h in range(21, 37, 3):
            box(B, 'dark', (s*12.5, h, 0), (1, 1, 7))
        rod(B, 'chrome', (s*8, 46, 0), (s*5, 60, 0), 2)
    cyl(B, 'dark', (0, 53, 0), 4, 13)
    d = piece('dish', (0, 60, 0))
    cyl(d, 'team', (0, 60, 0), 9, 4)
    box(d, 'teal', (0, 68, 0), (7, 14, 7), 1)
    box(d, 'team', (0, 75, 0), (35, 8, 9), 2)
    for s in SIDES:
        cyl(d, 'team', (s*15, 72, 0), 8, 12, bevel=1)
        cyl(d, 'black', (s*15, 65, 0), 9, 4)
        torus(d, 'cyan', (s*15, 63, 0), 6, 1)
    cable(B, 'copper', [(9, 40, -7), (14, 50, -7), (10, 57, -7), (5, 57, 0)], 1)


def jamt():
    """Stacked loudspeakers and rotating sirens."""
    foot(16)
    box(B, 'team', (0, 35, 0), (25, 51, 23), 3)
    box(B, 'black', (0, 35, 11), (22, 47, 3), 1)
    for y in (24, 46):
        torus(B, 'chrome', (0, y, 13), 9, 1, 'z')
        ball(B, 'dark', (0, y, 13), (8, 8, 3))
        cyl(B, 'teal', (0, y, 16), 5, 2, 'z')
        ball(B, 'cyan', (0, y, 17), (3, 3, 1))
    for s in SIDES:
        box(B, 'ivory', (s*12, 35, 0), (3, 39, 13), 1)
        for i in range(-4, 5):
            box(B, 'dark', (s*14, 35+i*4, 0), (1, 2, 9))
    cyl(B, 'chrome', (0, 65, 0), 6, 12)
    d = piece('dish', (0, 71, 0))
    cyl(d, 'teal', (0, 71, 0), 8, 12)
    for s in SIDES:
        for x, r, color in [(9, 5, 'dark'), (12, 7, 'team'), (15, 9, 'ivory'), (17, 10, 'ivory')]:
            cyl(d, color, (s*x, 71, 0), r, 3, 'x')
        cyl(d, 'black', (s*19, 71, 0), 8, 1, 'x')
        cyl(d, 'amber', (s*20, 71, 0), 3, 2, 'x')


def frad():
    """A teddy bear baby monitor on a buoy."""
    cyl(B, 'rubber', (0, 0, 0), 20, 10)
    torus(B, 'team', (0, 5, 0), 17, 5)
    cyl(B, 'teal', (0, 10, 0), 16, 7)
    for s in SIDES:
        box(B, 'hazard', (0, 10, s*16), (14, 4, 2))
    cyl(B, 'steel', (0, 19, 0), 7, 16)
    d = piece('dish', (0, 25, 0))
    cyl(d, 'team', (0, 25, 0), 12, 5)
    ball(d, 'ivory', (0, 39, 0), (15, 15, 14), 18)
    for s in SIDES:
        ball(d, 'team', (s*11, 50, 0), 6)
        cyl(d, 'teal', (s*11, 50, 5), 4, 2, 'z')
    cyl(d, 'black', (0, 39, 11), 10, 7, 'z')
    torus(d, 'chrome', (0, 39, 15), 8, 1, 'z')
    ball(d, 'glass', (0, 39, 15), (7, 7, 3))
    ball(d, 'cyan', (-2, 41, 18), 2)
    rod(d, 'chrome', (0, 49, -6), (0, 57, -9), 1)
    ball(d, 'amber', (0, 57, -9), 2)


def ason():
    """Sonar fish circling above a depth gauge."""
    foot(26)
    cyl(B, 'ivory', (0, 19, 0), 20, 18, bevel=2)
    for i in range(16):
        a = i*tau/16
        box(B, 'glass', (20*sin(a), 19, 20*cos(a)), (6, 12, 2), .6, (0, a, 0))
        box(B, 'cyan', (21*sin(a), 17+i%5, 21*cos(a)), (4, 3+i%5, 1), 0, (0, a, 0))
    torus(B, 'team', (0, 28, 0), 19, 3)
    cyl(B, 'chrome', (0, 33, 0), 5, 11)
    d = piece('dish', (0, 39, 0))
    ball(d, 'team', (3, 42, 0), (16, 9, 8), 16)
    for s in SIDES:
        box(d, 'teal', (-16, 42+s*4, 0), (14, 6, 4), 1, (0, 0, -s*.62))
        cyl(d, 'black', (10, 43, s*7), 4, 3, 'z')
        cyl(d, 'cyan', (10, 43, s*9), 2, 1, 'z')
    box(d, 'ivory', (0, 42, 0), (5, 19, 17), 2)


def gate():
    """Raised splash dome on a segmented drainboard."""
    foot(29)
    cyl(B, 'ivory', (0, 13, 0), 27, 8, bevel=1)
    for i in range(12):
        a = tau*i/12
        box(B, 'teal', (25*sin(a), 16, 25*cos(a)), (10, 8, 6), 1, (0, a, 0))
        box(B, 'amber', (28*sin(a), 16, 28*cos(a)), (6, 3, 1), 0, (0, a, 0))
    cyl(B, 'black', (0, 17, 0), 22, 5)
    p = piece('shield', (0, 20, -5))
    ball(p, 'glass', (0, 18, 0), (20, 16, 20), 24)
    for y,r in [(21,20),(26,17.5),(30,13.5)]:
        torus(p, 'cyan', (0, y, 0), r, .8)
    cyl(p, 'chrome', (0, 33, 0), 9, 3)
    cyl(p, 'team', (0, 36, 0), 6, 4, bevel=.8)


def amd():
    """Smoke alarm surrounded by vent slots, with a high-mounted test beacon."""
    foot(27)
    cyl(B, 'ivory', (0, 17, 0), 26, 17, bevel=2)
    for i in range(24):
        a = tau*i/24
        box(B, 'dark', (26*sin(a), 17, 26*cos(a)), (4, 10, 2), .6, (0, a, 0))
    torus(B, 'team', (0, 24, 0), 20, 3)
    cyl(B, 'black', (0, 25, 0), 16, 3)
    piece('flare', (-.2, 29.7, 0))
    for i,s in enumerate((1, -1)):
        p = piece(f'door{i+1}', (10.3 if i == 0 else -10.7, 25 if i == 0 else 16.6, 0))
        box(p, 'teal', (s*7, 27, 0), (13.5, 3, 23), 1)
        box(p, 'hazard', (s*3, 29, 0), (4, 1, 20))
    for s in SIDES:
        rod(B, 'chrome', (s*10, 25, 18), (s*4, 61, 18), 2)
    box(B, 'teal', (0, 55, 18), (18, 22, 9), 2)
    box(B, 'team', (0, 66, 18), (19, 5, 10), 1)
    box(B, 'black', (0, 55, 23), (13, 13, 3))
    for y, name, color in [(58, 'greenlight', 'cyan'), (52, 'orangelight', 'amber')]:
        box(piece(name, (0, .4, .4)), color, (0, y, 25), (10, 4, 2), .5)
    rod(B, 'steel', (4, 66, 18), (4, 75, 18), 2)
    a = piece('antenna', (4.2, 74.8, 17.5))
    box(a, 'ivory', (4, 75, 18), (27, 6, 7), 1)
    for s in SIDES:
        box(a, 'red', (4+s*12, 75, 18), (4, 7, 8), 1)


def silo():
    """Final Notice, a giant mail slot with a red delivery flag."""
    foot(46)
    box(B, 'teal', (0, 30, 0), (68, 44, 68), 6)
    box(B, 'team', (0, 51, 0), (66, 9, 66), 3)
    box(B, 'ivory', (0, 58, 0), (44, 11, 44), 3)
    box(B, 'black', (0, 63, 0), (38, 2, 30))
    piece('flare', (0, 3, 0))
    for i,s in enumerate((1, -1)):
        door = piece(f'door{i+1}', (0, 64.5, 6.5*s))
        box(door, 'team', (0, 66, 7*s), (36, 5, 13.5), 1)
        box(door, 'hazard', (0, 69, 3*s), (32, 1, 4))
        # Envelope badge on both faces of the housing.
        box(B, 'ivory', (0, 29, 34*s), (44, 26, 3), 1)
        for t in SIDES:
            rod(B, 'dark', (t*20, 40, 36*s), (0, 27, 36*s), 1.4)
            rod(B, 'chrome', (t*20, 18, 36*s), (t*6, 30, 36*s), 1)
            for j in range(4):
                box(B, 'black', (34*s, 20+6*j, 15*t), (2, 4, 19), .6)
        cyl(B, 'red', (0, 27, 37*s), 5, 3, 'z')
    for i, (x,z) in enumerate([(24,-24), (24,24), (-24,24), (-24,-24)], 1):
        cyl(B, 'dark', (x, 56, z), 6, 5)
        ball(piece(f'light{i}', (x, 54, z)), 'amber', (x, 59, z), 4)
    cyl(B, 'dark', (36, 33, 0), 7, 7, 'x')
    box(B, 'red', (39, 56, 0), (4, 46, 5), .7)
    box(B, 'red', (39, 73, -8), (4, 13, 20), .7)
