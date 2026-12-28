"""Siege Engineer. Retain the Worker gait, shoulder pivot and nano query point."""
from column import *


def suit(body):
    shell(body, rust, [(-.7, 2.2, -1.4, 1.3), (1, 1.85, -1.4, 1.3),
                       (3.8, 2.35, -1.3, 1.7), (4.6, 1.6, -.9, 1.35)])
    box(body, leather, 0, .45, 0, 4.4, 1, 2.9)
    box(body, brass, 0, .45, 1.5, 1, .66, .25)
    for s in sides:
        rod(body, team, (s*1.35, 1, 1.32), (s*1.8, 4.15, 1.2), .36)
        box(body, tan, s*1.65, .6, 1.4, 1.26, 1.55, .88)
        box(body, wood, s*1.65, .95, 1.85, 1.27, .45, .15)
        leg = child(body, "thigh0" + ("l" if s < 0 else "r"), s, -.2, 0)
        rod(leg, khaki, (0, .15, 0), (s*.35, -3.3, .6), 1.12, .85)
        box(leg, leather, s*.99, -1.58, .15, .55, 1.5, 1.45)
        shin = child(leg, "knee0" + ("l" if s < 0 else "r"), s*.35, -3.1, .55)
        rod(shin, fatigue, (0, 0, 0), (.31*s, -3.4, -.64), .94, .86)
        oval(shin, iron, 0, 0, .65, .85, .85, .49)
        box(shin, sand, 0, .1, 1, 1.15, 1, .38, .78)
        box(shin, wood, .31*s, -3.35, .02, 1.8, 1.3, 2.95, .79)
        box(shin, tread, .31*s, -4, .02, 1.9, .39, 3.1)
        box(shin, steel, .31*s, -3.3, 1.19, 1.64, .91, .84, .83)
    # Cloth hood, flip-down optical shield and a caged work lamp.
    oval(body, wrap, 0, 6, .15, 1.59, 1.78, 1.64)
    oval(body, team, 0, 4.8, .43, 1.97, .79, 1.62)
    box(body, black, 0, 6.4, 1.38, 3.05, 1.59, .77)
    box(body, glass, 0, 6.47, 1.82, 2.63, 1.03, .17)
    box(body, sky, -.66, 6.76, 1.92, .99, .14, .06)
    oval(body, sand, 0, 7.33, .14, 1.92, 1.29, 1.93)
    oval(body, tan, 0, 7.34, .39, 2.21, .28, 2.34)
    box(body, team, 0, 8.04, .22, .63, 1.41, 2.9, .62)
    rod(body, iron, (0, 7.98, 1.1), (0, 7.98, 2.23), .57)
    rod(body, lamp, (0, 7.98, 2.21), (0, 7.98, 2.32), .41)
    for s in sides:
        rod(body, iron, (s*1.42, 6.32, 0), (s*1.99, 6.32, 0), .83)
        rod(body, team, (s*1.96, 6.32, 0), (s*2.22, 6.32, 0), .57)


def compressor(body):
    box(body, iron, 0, 3, -2.09, 4.61, 6.55, 1.83)
    for s in sides:
        x = s*1.58
        rod(body, tan, (x, 0, -3.22), (x, 6.59, -3.22), 1.1)
        oval(body, sand, x, 6.53, -3.22, 1.11, .74, 1.11)
        for y in (.1, 4.8, 6.36):
            rod(body, iron, (x, y, -3.22), (x, y+.32, -3.22), 1.18)
        rod(body, team, (x, 2.89, -3.22), (x, 4.47, -3.22), 1.15)
        rod(body, brass, (x, 7, -3.22), (x, 7.67, -3.22), .28)
        rod(body, red, (x-.5, 7.68, -3.22), (x+.5, 7.68, -3.22), .15)
    box(body, black, 0, 2.55, -4.15, 2.51, 4.65, 1.1)
    for i in range(6):
        box(body, steel, 0, 1+i*.43, -4.74, 2.1, .18, .22)
    rod(body, brass, (0, 4.25, -4), (0, 4.25, -4.98), .8)
    rod(body, cream, (0, 4.25, -4.96), (0, 4.25, -5.05), .62)
    rod(body, red, (0, 4.25, -5.1), (.31, 4.65, -5.1), .07)


def breaker(body):
    tool = child(body, "barrel", 0, 3.82, .5)
    for s in sides:
        elbow = (s*2.72, -1.86, .75)
        grip = (1.15+s*1.91, -1.26, 3.28)
        rod(tool, rust, (s*1.98, 0, -.36), elbow, 1, .8)
        box(tool, olive, s*2.27, -.12, -.22, 1.93, 1.87, 2.5, .74)
        box(tool, team, s*2.27, -.12, -.22, 2.08, .57, 2.65, .92)
        rod(tool, fatigue, elbow, grip, .77, .84)
        oval(tool, leather, *grip, .78, .76, .79)
    # A hose loop starts close to the shoulder pivot so it moves with the arm.
    hose = [(2.58, 0, -.61), (3.86, .28, .15), (4.27, -.3, 1.42),
            (4.52, -2.65, 3.5), (3.89, -3.6, 4.17), (2.64, -3.91, 4.38)]
    for a, b in zip(hose, hose[1:]):
        rod(tool, black, a, b, .24)
    rod(tool, iron, (-1.65, -1.26, 3.28), (3.93, -1.26, 3.28), .35)
    # Pneumatic body with a fluted steel piston and tapering chisel.
    def axis(d):
        return 1.15+.23*d, -1.26-d, 3.28+.25*d

    for d0, d1, r, c, taper in [
        (-.67, .25, 1, steel, 1.17), (.25, 3.66, 1.32, sand, .87),
        (.67, 1.72, 1.35, team, .95), (3.28, 5.85, 1.15, iron, .67),
        (5.72, 7.18, .65, steel, 1), (7, 7.63, .78, brass, .79),
        (7.59, 8.57, .54, iron, .16),
    ]:
        rod(tool, c, axis(d0), axis(d1), r, taper)
    for i in range(4):
        d = 3.51+i*.56
        rod(tool, brass, axis(d), axis(d+.24), 1.25-i*.085)
    child(tool, "flare", *axis(6.8))


def engineer():
    base = lib.PieceMesh('base')
    turret = child(base, 'turret', 0, 7.5, 0)
    body = child(turret, 'body0', 0, 0, 0)
    suit(body)
    compressor(body)
    breaker(body)
    return base.scale_uniform(1.8)


if __name__ == "__main__":
    export('zzz_column_engineer', engineer(), 17, 30, tier=2)
    sheet('engineer')
