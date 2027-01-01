"""Union flying appliances. Positive Z is the nose, Y is altitude."""
from math import cos, sin, tau
from factory import box, ball, rod, cyl, torus, piece, cable

B = 'base'
SIDES = (-1, 1)


def fans(x, y, z, r, count=5, paint='team'):
    """Counter-rotating ducted fans with a contrasting index blade."""
    for s, name in zip(SIDES, ('left', 'right')):
        pos = (x*s, y, z)
        p = piece(name, pos)
        torus(B, paint, pos, r, .16*r, n=16)
        torus(B, 'steel', (x*s, y-.15*r, z), r, .12*r, n=16)
        cyl(p, 'dark', pos, r*.26, r*.5, n=10)
        cyl(p, 'amber', (x*s, y+.27*r, z), r*.18, r*.08, n=10)
        for i in range(count):
            a = tau*i/count
            box(p, 'ivory' if i else 'yellow',
                (x*s+r*.49*cos(a), y, z-r*.49*sin(a)),
                (r*.64, .42, r*.22), .12, (.36*s, a, 0))


def face(x, y, z, w, p=B):
    box(p, 'black', (x, y, z), (w, w*.44, 1), .4)
    for s in SIDES:
        box(p, 'cyan', (x+s*w*.2, y, z+.55), (w*.12, w*.25, .42), .12)


def exhaust(x, y, z, r, p=B):
    for mat, f, off in [('steel', 1, 0), ('dark', .85, -.65), ('cyan', .64, -.8)]:
        cyl(p, mat, (x, y, z+off*r), r*f, r*(1.3 if not off else .32), 'z', 10)


def peep():
    # A webcam with an oversized focus bezel and a folding clip for a tail.
    box(B, 'ivory', (0, 4, 0), (17, 10, 10), 2)
    box(B, 'teal', (0, 4, 5), (16, 9, 2), .9)
    for mat, r, z in [('team', 5, 6), ('black', 4.4, 7.5), ('glass', 3.6, 8.5)]:
        cyl(B, mat, (0, 4, z), r, 2, 'z', bevel=.35)
    torus(B, 'cyan', (0, 4, 9.6), 2.7, .34, 'z', 16)
    ball(B, 'white', (-1, 5, 9.5), .75)
    cyl(B, 'red', (6, 6, 6), 1, 1, 'z', 8)
    box(B, 'team', (0, 3, -9), (6, 3, 12), 1, (-.35, 0, 0))
    cyl(B, 'dark', (0, 5, -14), 2, 12, 'x')
    for s in SIDES:
        rod(B, 'dark', (s*5, 4, -2), (s*13, 4, 0), 1)
    fans(13, 4, 0, 5)


def fighter(turbo):
    y = 3 if turbo else 1
    box(B, 'ivory', (0, y, 1), (8, 6, 26), 2)
    box(B, 'team', (0, y+2, 0), (6, 3, 21), 1)
    ball(B, 'glass', (0, y+3, 6), (3, 2.2, 5))
    face(0, y, 14, 6)
    exhaust(0, y, -12, 2.6)
    for s in SIDES:
        box(B, 'teal', (s*7, y, -3), (15, 2, 6), .7,
            (0, s*(.56 if turbo else -.32), 0))
        box(B, 'team', (s*3, y+2, -10), (1.5, 6, 7), .6, (-.35, 0, -.43*s))
        cyl(B, 'dark', (s*5, y-1, 2), 1.3, 16, 'z', 10)
        cyl(B, 'yellow', (s*5, y-1, 10), 1.3, 3, 'z', 10)
        if turbo:
            exhaust(s*5, y-1, -7, 1.45)
            rod(B, 'chrome', (s*3, y, 10), (s*11, y, -6), .6)
    fans(11, y+1, -6 if turbo else 0, 5 if turbo else 6, 8 if turbo else 4,
         'ivory' if turbo else 'team')
    piece('muzzle', (0, y-2, 14))


def fig():
    fighter(False)


def hawk():
    fighter(True)


def thund():
    box(B, 'teal', (0, 8, 0), (16, 9, 25), 2)
    box(B, 'ivory', (0, 12, 0), (17, 6, 24), 2)
    face(0, 9, 13, 12)
    for s in SIDES:
        box(B, 'black', (4*s, 15, 0), (6, 1, 18), .4)
        for z in (-4, 4):
            box(B, 'copper', (4*s, 16, z), (4, 6, 7), .9)
            box(B, 'yellow', (4*s, 19, z), (3, 1, 6), .4)
        box(B, 'team', (s*10, 8, 0), (5, 3, 19), .6)
        exhaust(s*4, 9, -13, 3)
        cyl(B, 'steel', (s*5, 3, 0), 2, 18, 'z', 10)
    fans(15, 9, 0, 5)
    piece('muzzle', (0, 2, 0))


def kam():
    cyl(B, 'teal', (0, 6, 0), 7, 7, bevel=.7)
    cyl(B, 'team', (0, 10, 0), 7.4, 2)
    cyl(B, 'glass', (0, 13, 0), 6.5, 5)
    cyl(B, 'ivory', (0, 16, 0), 7, 2)
    cyl(B, 'red', (0, 17, 0), 2, 2)
    for i in range(9):
        a = tau*i/9
        ball(B, 'copper', (6*cos(a), 12+i%2, 6*sin(a)), (1.2, .8, 1), 8)
    face(0, 7, 7, 8)
    box(B, 'ivory', (0, 7, 0), (26, 2, 4), .5)
    fans(13, 9, 0, 5)
    exhaust(0, 6, -7, 3)
    t = piece('turret', (0, 2, 0))
    cyl(t, 'dark', (0, 2, 0), 4, 3)
    p = piece('spout', (0, 1, 0), t)
    cyl(p, 'chrome', (0, 1, 5), 1.6, 11, 'z')
    cyl(p, 'team', (0, 1, 10), 2, 3, 'z')
    cyl(p, 'black', (0, 1, 11.5), 1.3, .5, 'z')
    piece('muzzle', (0, 1, 12), p)


def pnix():
    box(B, 'team', (0, 6, -3), (15, 9, 29), 3)
    box(B, 'ivory', (0, 10, -4), (12, 5, 23), 2)
    box(B, 'glass', (0, 12, -4), (8, 4, 16), 1.5)
    face(0, 8, 11, 10)
    box(B, 'teal', (0, 4, 15), (31, 6, 8), 2)
    cyl(B, 'dark', (0, 3, 18), 2.6, 30, 'x')
    for i in range(-6, 7):
        cyl(B, 'yellow' if i%2 else 'team', (i*2.1, 3, 18), 2.8, 1.6, 'x', 10)
    for s in SIDES:
        exhaust(4*s, 6, -18, 3.8)
        rod(B, 'chrome', (s*5, 5, -12), (s*15, 5, -5), 1.4)
        rod(B, 'chrome', (s*12, 5, 16), (s*15, 5, -5), 1.4)
    fans(15, 7, -5, 7)
    piece('muzzle', (0, 1, 0))


def lance():
    cyl(B, 'ivory', (0, 4, 0), 4, 36, 'z', bevel=.6)
    cyl(B, 'team', (0, 4, 12), 4.5, 8, 'z')
    exhaust(0, 4, -18, 4)
    ball(B, 'glass', (0, 7, 4), (3, 3, 6))
    cyl(B, 'steel', (0, 0, 2), 2.6, 34, 'z')
    cyl(B, 'yellow', (0, 0, 18), 2.8, 4, 'z')
    for s in SIDES:
        box(B, 'teal', (s*9, 4, -3), (20, 2.6, 7), .7, (0, .4*s, 0))
        box(B, 'team', (s*3, 0, 17), (2, 3, 10), .6, (0, -.6*s, 0))
        box(B, 'team', (s*6, 5, -14), (12, 1.6, 5), .6, (0, .45*s, .3*s))
    fans(16, 6, -6, 5)
    piece('muzzle', (0, -2, 6))


def awac():
    cyl(B, 'teal', (0, 4, 0), 11, 6, bevel=1)
    box(B, 'dark', (0, 4, 0), (33, 3, 5), .5)
    fans(15, 6, 0, 4)
    face(0, 4, 11, 8)
    p = piece('sensor', (0, 7, 0))
    cyl(p, 'ivory', (0, 8, 0), 11.5, 4, n=24, bevel=.7)
    torus(p, 'team', (0, 10, 0), 9, 1)
    cyl(p, 'red', (0, 10, 0), 3, 2)
    for i in range(16):
        a = tau*i/16
        box(p, 'dark' if i else 'cyan', (6*cos(a), 10, -6*sin(a)),
            (3.2, .7, 1.3), .2, (0, a, 0))
    for s in SIDES:
        exhaust(s*4, 4, -10, 2.6)


def atlas():
    """Keep the stock transport COB's attachment height, jet pivots and telescoping hooks."""
    b = piece('body', (0, 15.6, 0))
    box(b, 'teal', (0, 13, 0), (22, 4, 35), 1.4)
    box(b, 'dark', (0, 15, 0), (20, 2, 31), .5)
    box(b, 'team', (0, 23, 0), (24, 3, 38), 1)
    box(b, 'glass', (0, 24, 0), (20, 2, 34), .8)
    for s, side in zip(SIDES, ('r', 'l')):
        for z in range(-15, 16, 5):
            box(b, 'ivory', (s*10, 19, z), (2, 9, 2), .35)
        box(b, 'ivory', (s*10, 19, 0), (2, 1.4, 33), .3)
        for x in range(-9, 10, 3):
            box(b, 'ivory', (x, 19, s*16), (1.6, 8, 2), .3)
        cable(b, 'chrome', [(s*10, 24, -9), (s*7, 28, -8),
                            (s*7, 28, 8), (s*10, 24, 9)], 1)
        jet = piece('jet'+side, (s*16.2, 13.26, 1.8), b)
        cyl(jet, 'team', (s*17, 13, 2), 5.5, 19, 'z', bevel=.7)
        cyl(jet, 'ivory', (s*17, 13, 10), 6, 4, 'z')
        cyl(jet, 'black', (s*17, 13, 12), 5, 1, 'z')
        torus(jet, 'cyan', (s*17, 13, 12.6), 3.5, .6, 'z')
        exhaust(s*17, 13, -8, 5, jet)
        piece('thrust'+side, (s*18.9, 13.26, -3), jet)

        hook = piece(side+'hookbase', (s*3.96, 10.74, 0))
        box(hook, 'teal', (s*6, 10, 0), (8, 4, 8), .6)
        first = piece(side+'hookext1', (s*8.19, 8.35, 0), hook)
        box(first, 'steel', (s*8, 7, 0), (4, 5, 6), .6)
        second = piece(side+'hookext2', (s*8.19, 5.65, 0), first)
        box(second, 'chrome', (s*8, 3.5, 0), (3, 6, 4), .4)
        claw = piece(side+'hook', (s*8.19+.07, .65, 0), second)
        box(claw, 'yellow', (s*7, 1, 0), (6, 3, 7), .5)
    rear = piece('backwing', (0, 13.8, -20.52))
    box(rear, 'ivory', (0, 14, -20), (31, 3, 8), .9)
    wing = piece('centerwing', (0, 12, 0))
    box(wing, 'dark', (0, 12, 0), (35, 3, 9), .8)
    pad = piece('centerpadd', (0, 12, 0), wing)
    box(pad, 'hazard', (0, 10, 0), (13, 2, 9), .4)
    face(0, 16, 19, 14, piece('w_glass', (0, 12, 19.8)))
    piece('thrustm', (0, 14.76, -30))
    piece('link', (0, 2, 0))
