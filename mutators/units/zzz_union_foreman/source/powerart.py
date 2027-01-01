"""Union energy appliances. Keep stock COB pivots and piece names except for the heat pump."""
from math import sin, cos, tau
from factory import ball, box, cable, cyl, piece, rod, torus

B = 'base'


def plinth(w, d):
    box(B, 'rubber', (0, 1, 0), (w, 4, d), 1)
    box(B, 'teal', (0, 5, 0), (w-1, 6, d-1), 2)
    box(B, 'hazard', (0, 5, d/2), (w*.42, 3, 1))
    for s in (-1, 1):
        box(B, 'team', (s*w*.38, 5, d/2), (w*.17, 4, 1), .4)


def rotor(p, h, r, vertical=False):
    axis = 'z' if vertical else 'y'
    for i in range(5):
        a = tau*i/5
        x, y = r*.55*cos(a), r*.55*sin(a)
        pos = (x, h+y, 0) if vertical else (x, h, y)
        size = (r*.8, r*.32, 2) if vertical else (r*.8, 2, r*.32)
        box(p, 'team' if i == 0 else 'ivory', pos, size, .9,
            (.22, 0, a) if vertical else (.22, -a, 0))
    cyl(p, 'team', (0, h, 0), r*.28, 6, axis, bevel=1)
    torus(p, 'teal', (0, h, 0), r, 1.3, axis, 32)


def win():
    plinth(28, 28)
    for y, r, length, color in [(12, 10, 12, 'ivory'), (18, 11, 4, 'team'),
                                 (34, 4, 32, 'steel'), (47, 6, 7, 'teal')]:
        cyl(B, color, (0, y, 0), r, length, bevel=.45)
    cable(B, 'copper', [(8, 14, 0), (8, 24, 0), (5, 28, 0), (5, 45, 0)], 1)
    head = piece('turbine', (0, 62, 0))
    for s in (-1, 1):
        rod(head, 'dark', (s*5, 48, 0), (s*15, 49, 0), 2)
        rod(head, 'team', (s*15, 49, 0), (s*20, 62, 0), 2)
    torus(head, 'chrome', (0, 62, 3), 19, 1, 'z')
    for i in range(8):
        a = i*tau/8
        rod(head, 'steel', (0, 62, 6), (19*cos(a), 62+19*sin(a), 3), .5)
    cyl(head, 'teal', (0, 62, 6), 5, 4, 'z', bevel=.65)
    cyl(piece('emit', (0, 62, 8), head), 'amber', (0, 62, 8), 3, 1, 'z')
    rotor(piece('blades', (0, 62, 0), head), 62, 18.5, True)


def solar():
    plinth(38, 38)
    cyl(B, 'ivory', (0, 17, 0), 12, 20, bevel=2)
    torus(B, 'team', (0, 22, 0), 12, 2)
    ball(piece('emit', (0, 26, 0)), 'amber', (0, 26, 0), (9, 6, 9))
    # Four hinged deck-chair slats fold outward when the collector opens.
    for i, (x, z) in enumerate([(0, -1), (-1, 0), (0, 1), (1, 0)], 1):
        p = piece('dish'+str(i), (x*17, 7, z*17))
        def slab(mat, offset, y, distance, w, h, d):
            box(p, mat, (x*distance+z*offset, y, z*distance-x*offset),
                (w, h, d) if z else (d, h, w), .45)
        slab('ivory', 0, 21, 17, 31, 29, 4)
        slab('team', 0, 32, 19, 29, 5, 1)
        slab('teal', 0, 18, 19, 28, 21, 1)
        for j in range(-2, 3):
            slab('dark', j*4, 18, 19.6, 2, 13, 1)
        for j in (-1, 0, 1):
            for k in (-1, 0, 1):
                slab('glass', j*9, 21+k*8, 15, 8.4, 7.5, 1)
        cyl(p, 'team', (17*x, 7, 17*z), 3, 29, 'x' if z else 'z', bevel=.5)


def advsol():
    plinth(40, 40)
    frame = piece('container', (0, 8, 0))
    cyl(frame, 'team', (0, 11, 0), 14, 8, bevel=1)
    cyl(frame, 'steel', (0, 17, 0), 8, 9)
    bed = piece('solarbase', (0, 21, 0), frame)
    box(bed, 'ivory', (0, 21, 0), (34, 6, 45), 2)
    box(bed, 'glass', (0, 24, 0), (30, 2, 41), 1)
    for j in range(-3, 4):
        cyl(bed, 'cyan' if j%2 else 'teal', (j*4, 25, 0), 1.5, 37, 'z', 8)
    for s in (-1, 1):
        box(bed, 'team', (s*17, 25, 0), (5, 11, 43), 2)
        for z in range(-12, 13, 4):
            box(bed, 'dark', (s*17, 30.5, z), (3, .6, 2))


def geo():
    plinth(60, 60)
    box(B, 'ivory', (0, 27, 0), (52, 43, 51), 4)
    box(B, 'teal', (0, 45, 0), (56, 7, 55), 2)
    box(B, 'team', (0, 33, 26), (46, 8, 2), 1)
    for i in range(6):
        box(B, 'dark', (0, 12+3*i, 26), (42, 2, 2), .5)
    for s in (-1, 1):
        for i in range(4):
            z = i*11-17
            cable(B, 'copper', [(23*s, 39, z), (30*s, 39, z), (32*s, 35, z),
                                (32*s, 10, z), (29*s, 5, z)], 2)
    cyl(B, 'black', (0, 48, 0), 24, 2)
    rotor(piece('fan', (0, 51, 0)), 51, 23)
    for r in (7, 13, 19, 24):
        torus(B, 'chrome', (0, 55, 0), r, .6)
    for s in (-1, 1):
        rod(B, 'dark', (-18, 55, s*18), (18, 55, -s*18), .9)


def collar(name, x, y, r):
    p = piece(name, (x, y, 0))
    torus(p, 'dark', (x, y, 0), r, 2)
    for j in range(8):
        a = tau*j/8
        box(p, 'team' if j%2 else 'chrome', (x+r*cos(a), y, r*sin(a)),
            (5, 6, r*.52), 1, (0, -a, 0))


def fus():
    plinth(90, 55)
    # Double electric kettle with insulated handles and pouring lips.
    for i, x in enumerate((-21, 21), 1):
        for y, r, length, color in [(10, 20, 8, 'steel'), (29, 18, 33, 'ivory'),
                                     (44, 18, 7, 'team'), (48, 16, 3, 'chrome')]:
            cyl(B, color, (x, y, 0), r, length, bevel=1)
        cable(B, 'rubber', [(x, 43, -13), (x, 43, -23), (x, 38, -28),
                            (x, 23, -28), (x, 17, -15)], 3)
        rod(B, 'teal', (x, 33, 13), (x, 48, 27), 6)
        rod(B, 'black', (x, 47, 26), (x, 49, 28), 4)
        box(B, 'glass', (x+9, 29, 15), (6, 17, 4), 1)
        glow = piece('emit'+str(i), (x+9, 29, 17))
        for y in range(24, 36, 4):
            box(glow, 'cyan', (x+9, y, 17), (4, 2, 1))
        collar('collar'+str(i), x, 16, 18)
        lid = piece('ball'+str(i), (x, 50, 0))
        ball(lid, 'teal', (x, 49, 0), (14, 5, 14))
        box(lid, 'team', (x, 55, 0), (15, 5, 6), 2)


def afus():
    plinth(92, 92)
    cyl(B, 'teal', (0, 32, 0), 33, 52, bevel=3)
    cyl(B, 'ivory', (0, 58, 0), 30, 31, bevel=4)
    ball(B, 'team', (0, 70, 0), (28, 11, 28), 20)
    cyl(B, 'steel', (0, 81, 0), 12, 5, bevel=1)
    torus(B, 'red', (0, 85, 0), 15, 2)
    for a in (0, tau/3, -tau/3):
        rod(B, 'red', (0, 84, 0), (15*cos(a), 85, 15*sin(a)), 1.5)
    for x in (-34, 34):
        for z in (-32, 32):
            cyl(B, 'steel', (x, 23, z), 10, 34, bevel=1.4)
            for y in (14, 35):
                torus(B, 'team', (x, y, z), 10, 2)
            cable(B, 'copper', [(x, 40, z), (x, 63, z), (.78*x, 70, .78*z),
                                (.48*x, 70, .48*z)], 4, 10)
    collar('collar1', 0, 45, 32)
    collar('collar2', 0, 58, 31)
    cyl(B, 'black', (0, 26, 33), 15, 8, 'z')
    torus(B, 'team', (0, 26, 37), 14, 3, 'z')
    cyl(piece('emit', (0, 26, 37)), 'amber', (0, 26, 37), 12, 1, 'z')
    for x in (-8, -4, 0, 4, 8):
        rod(B, 'dark', (x, 14, 38), (x, 38, 38), 1)
