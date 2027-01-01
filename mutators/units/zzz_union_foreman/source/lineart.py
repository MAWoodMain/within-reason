"""Union assembly lines. The nano heads travel along the two chrome rails."""
from math import cos, sin, tau
from factory import box, cyl, rod, cable, torus, piece
from groundart import dial

B = 'base'
SIDES = (-1, 1)


def rails(w, d, span, y, start, sea=False):
    """Side consoles with status lamps, tracks and sliding welding guns."""
    for i, s in enumerate(SIDES):
        x = s*(w-span/2)
        box(B, 'dark', (x, 0, 0), (span, 16 if sea else 6, d*2), 2)
        box(B, 'teal', (x, y/2, 0), (span, y, d*2), 3)
        box(B, 'team', (x, y-2, 0), (span+.6, 7, d*2-2), 1)
        box(B, 'black', (x, y/2, d), (span*.77, y*.39, 1), .45)
        for k, color in enumerate(['cyan', 'cyan', 'amber']):
            box(B, color, (x+(k-1)*span*.2, y/2, d+.55), (span*.13, y*.21, .6))
        for z in (-.72, .72):
            box(B, 'ivory', (x, y+2, z*d), (span*.94, 5, d*.49), 2)
            for j in range(-2, 3):
                box(B, 'black', (x, y+4.6, z*d+j*d*.075), (span*.6, .5, d*.035))
        cyl(B, 'chrome', (x, y+5, start), 2.2, 34, 'z', 10)
        for end in SIDES:
            box(B, 'dark', (x, y+5, start+end*17), (span*.75, 7, 3), .7)
        height = y+10
        head = piece('nano'+str(i+1), (x-s*11, height, start))
        box(head, 'yellow', (x, y+6, start), (12, 7, 12), 1)
        cyl(head, 'dark', (x, height, start), 5, 13, 'x', 10, .6)
        cyl(head, 'copper', (x-s*7, height, start), 4, 4, 'x', 10)
        cyl(head, 'cyan', (x-s*10, height, start), 2.4, 2, 'x', 10)


def belt(w, d, height, start, tier):
    """Continuous conveyor with a display fascia on the rear cabinet."""
    width = w*.31
    rails(w, d, width, 12+tier*3, start)
    piece('pad', (0, 4, start))
    box(B, 'dark', (0, 0, 0), (2*w-6, 5, 2*d-2), 1)
    front = -d*.36
    for j in range(12):
        step = (d-front)/12
        box(B, 'steel', (0, 3, front+step*(j+.5)), (2*(w-width), 1.8, step-.7), .3)
    for s in SIDES:
        box(B, 'hazard', (s*(w-width-3), 3.9, d*.32), (5, .4, d*1.33))
        for j in range(3):
            box(B, 'yellow', (s*w*.12, 4, d*(.43+j*.18)), (w*.31, .4, 3),
                rot=(0, -s*.59, 0))
    z = -d*.66
    box(B, 'ivory', (0, height/2, z), (w*1.92, height, d*.64), 3)
    box(B, 'team', (0, height-2, z), (w*1.95, 5, d*.66), 2)
    box(B, 'teal', (0, height*.8, front+1), (w*1.9, height*.23, 4), 1)
    box(B, 'black', (0, height*.8, front+3), (w*.79, height*.18, 2))
    for i in range(7):
        box(B, 'cyan' if i < 5 else 'amber', ((i-3)*w*.1, height*.8, front+4),
            (w*.065, height*.09, 1))
    for s in SIDES:
        dial(B, s*w*.59, height*.8, front+3, height*.095)
        for j in range(tier):
            box(B, 'ivory', (s*w*.72, height+.5, z+(j-(tier-1)/2)*6), (w*.27, .5, 3))
    return front+2


def lab():
    """Small counter-top toaster oven with two glowing heating elements."""
    z = belt(46, 46, 33, 24, 1)
    box(B, 'black', (0, 13, z), (58, 19, 4), 1.5)
    for y in (8, 16):
        cyl(B, 'orange', (0, y, z+2), 1.3, 49, 'x', 8)
    box(B, 'chrome', (0, 21, z+3), (57, 3, 4), 1)


def vp():
    """Twin front-loading washing machines."""
    z = belt(46, 46, 39, 24, 1)
    for x in (-16, 16):
        cyl(B, 'black', (x, 15, z), 12, 4, 'z', 20)
        cyl(B, 'glass', (x, 15, z+2), 10, 2, 'z', 20)
        torus(B, 'chrome', (x, 15, z+3), 10, 1.6, 'z')
        box(B, 'cyan', (x+8, 15, z+5), (2, 6, 1))


def alab():
    """A pair of industrial cordless drills charging, chucks pointing down."""
    z = belt(70, 70, 52, 32, 2)
    box(B, 'dark', (0, 19, z), (80, 32, 5), 2)
    for x in (-24, 24):
        cyl(B, 'steel', (x, 54, -35), 14, 38, 'z', 12)
        cyl(B, 'yellow', (x, 54, -30), 16, 30, 'z', 12, 2)
        box(B, 'rubber', (x, 70, -31), (17, 9, 18), 2)
        cyl(B, 'black', (x, 50, -12), 10, 11, 'z', 12)
        cyl(B, 'chrome', (x, 36, -10), 7, 20, n=10)
        cyl(B, 'copper', (x, 22, -10), 3, 12, n=8)


def avp():
    """Cold-store lockers with vertical handles and cooling pipes."""
    z = belt(70, 70, 76, 32, 2)
    for s in SIDES:
        x = s*22
        box(B, 'dark', (x, 29, z), (44, 45, 4), 1)
        box(B, 'teal', (x, 29, z+2), (42, 43, 4), 1.8)
        cable(B, 'chrome', [(s*6, y, z+dz) for y, dz in
              ((21, 3), (24, 8), (43, 8), (46, 3))], 1.6)
        for j in range(4):
            box(B, 'cyan', (s*27, 15+j*3, z+4), (21, 1, .7))
        for offset in (0, 9):
            x = s*(51+offset)
            cable(B, 'copper', [(x, y, dz) for y, dz in
                  ((13, -6), (43, -6), (48, -11), (48, z-3))], 3)


def shltx():
    """Test Kitchen. A range cooker with extractor chimney and gas rings."""
    z = belt(94, 94, 84, 48, 3)
    box(B, 'black', (0, 31, z), (121, 49, 6), 2)
    box(B, 'glass', (0, 31, z+3), (108, 39, 2), 1)
    box(B, 'chrome', (0, 52, z+7), (113, 5, 10), 2)
    for i in range(-4, 5):
        box(B, 'orange', (i*11, 29, z+4), (6, 23, 1))
    for x in (-54, 54):
        cyl(B, 'black', (x, 86, -60), 22, 5)
        for r in (10, 17):
            torus(B, 'cyan', (x, 89, -60), r, 1.5)
    box(B, 'steel', (0, 97, -64), (43, 26, 36), 4)
    box(B, 'teal', (0, 109, -64), (53, 9, 44), 4)
    for j in range(-2, 3):
        box(B, 'black', (0, 113.5, -64+j*6), (38, 1, 3))


def fan(x, y, z, r):
    cyl(B, 'dark', (x, y, z), r, 8, n=24)
    torus(B, 'chrome', (x, y+4, z), r*.94, r*.085)
    for i in range(7):
        a = tau*i/7
        box(B, 'steel', (x+r*.51*cos(a), y+4, z-r*.51*sin(a)),
            (r*.71, 2, r*.27), .8, (0, a+.34, 0))
    cyl(B, 'team', (x, y+5, z), r*.24, 4, n=12)


def hangar(d, advanced):
    piece('pad', (0, 12, 0))
    rails(70, d, 29, 18, 0)
    box(B, 'ivory', (0, 3, 0), (88, 11, 2*d), 3)
    cyl(B, 'dark', (0, 10, 0), 41, 3, n=24)
    torus(B, 'yellow', (0, 11, 0), 36, 1)
    box(B, 'ivory', (0, 11.5, 0), (31, .5, 6))
    for s in SIDES:
        box(B, 'ivory', (s*15, 11.5, 0), (6, .5, 39))
        x = s*55
        for end in SIDES:
            fan(x, 23, end*(d-15), 14)
        y = 56 if advanced else 36
        box(B, 'teal', (x, y/2, -d+6), (27, y, 12), 2)
        box(B, 'team', (x, y, -d+6), (27, 12, 13), 2)
        box(B, 'amber', (x, y+8, -d+6), (16, 5, 6), 1)
    if advanced:
        box(B, 'ivory', (0, 22, -55), (83, 37, 26), 3)
        for x in (-21, 21):
            fan(x, 42, -55, 18)


def ap():
    hangar(46, False)


def aap():
    hangar(70, True)


def dock(w, advanced):
    """Open keel channel between pontoons, taps aimed into the slipway."""
    piece('pad', (0, 0, 0))
    rails(w, w, w*.32, 20, 0, sea=True)
    for s in SIDES:
        x = s*w*.84
        for z in (-.65*w, .65*w):
            torus(B, 'orange', (x, 26, z), w*.105, w*.035)
        if advanced:
            cyl(B, 'ivory', (x, 29, -60), 14, 46, bevel=2)
            torus(B, 'team', (x, 41, -60), 14, 2)
            dial(B, x, 40, -46, 7)
            cyl(B, 'steel', (x, 54, -60), 8, 6)
            torus(B, 'red', (x, 58, -60), 10, 2)
            for a in ('x', 'z'):
                cyl(B, 'red', (x, 58, -60), 1.5, 20, a, 8)
        else:
            cyl(B, 'red' if s < 0 else 'cyan', (x, 29, -30), 6, 8)
        cable(B, 'chrome', [(x, 29, -w*.65), (x, 47, -w*.65), (x-s*4, 51, -w*.65),
              (x-s*16, 51, -w*.65), (x-s*20, 47, -w*.65), (x-s*20, 41, -w*.65)], 3, 10)
        cyl(B, 'teal', (x-s*20, 41, -w*.65), 4, 5)


def sy():
    dock(46, False)


def asy():
    dock(94, True)
