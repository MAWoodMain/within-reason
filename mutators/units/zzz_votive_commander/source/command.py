"""High Cantor and Deacon. +Z forward. The bell is suspended inside the two tines."""
from votive import *


def lower_body(base, high):
    shell(base, iron, [(14, 5, -3, 3), (17, 7.2, -4, 4), (18, 6, -3, 3)])
    shell(base, brass, [(16.2, 7.6, -4.2, 4.2), (17.5, 7.5, -4.2, 4.2)])
    box(base, tan, 0, 17, 5, 4.8, 2, 1.4)
    box(base, team, 0, 17, 5.9, 3.1, 1.2, .4)
    for s, prefix in zip(sides, ('l', 'r')):
        thigh = child(base, prefix+'thigh', s*4, 16, 0)
        rod(thigh, rub, (0, .3, 0), (0, -6, .8), 2.7)
        shell(thigh, sand, [(-5, 2.5, -1.7, 3.2), (-2, 3, -2.9, 3), (-.5, 3, -2.8, 3.1)])
        box(thigh, olive, s*2.9, -2.2, 0, 2.4, 4.6, 6, .8)
        box(thigh, cream, s*2.9, -4, 0, 2.6, 1.35, 6.4)
        shin = child(thigh, prefix+'shin', 0, -6, .9)
        rod(shin, iron, (-3.3, 0, 0), (3.3, 0, 0), 2.2)
        shell(shin, sand, [(-7, 3.4, -4.4, 2), (-2, 3.1, -3.4, 3), (0, 2.5, -1.5, 3.5)])
        shell(shin, cream, [(-6.8, 3.5, -4.5, 2.2), (-5, 3.5, -4.4, 2.7)])
        box(shin, team, s*3.2, -3.5, -.9, .5, 3.5, 3.3)
        shell(shin, cream if high else rust, [(-3.6, 1.8, 2, 3), (.4, 3, 1, 4.1), (2, 2.6, 1.3, 3.1)])
        box(shin, brass, 0, 0, 4, 2.8, .7, .4)
        foot = child(shin, prefix+'foot', 0, -7.5, -.9)
        shell(foot, black, [(-2.5, 3.7, -4, 7.4), (-1.5, 3.8, -4, 7.5)])
        shell(foot, olive, [(-1.5, 3.8, -4, 7.4), (.8, 3.4, -3.5, 5.9), (2, 3, -3, 2)])
        for z in (3.8, 5.5):
            box(foot, tan if z > 5 else sand, 0, 1.4-(z-3.8)*.4, z, 6.7, 1.2, 1.2, .91)
    # Separated burnt-orange pennants, falling between the cuisses.
    for s in sides:
        x = s*1.55
        box(base, rust, x, 11.8, 5.6, 2.7, 9.7, .6, 1.12)
        box(base, tan, x, 10, 6, .55, 4, .34)
        box(base, tan, x, 7.6, 5.6, 2.8, .65, .7)


def bell_tower(body):
    # A transverse pin suspends the bell above the helm.
    for s in sides:
        rod(body, brass, (s*2, 9, -7.5), (s*6, 15, -7.5), 1.7)
        box(body, tan, s*6, 21, -7.5, 3, 14, 3, .8)
        box(body, brass, s*6, 22, -6.1, 1.2, 9, .32)
        box(body, lamp, s*6, 23, -5.9, .5, 6.8, .35)
        box(body, cream, s*6, 27.1, -7.5, 2.8, .7, 2.8)
    rod(body, brass, (-6, 24, -7.5), (6, 24, -7.5), .56)
    bell = child(body, 'bell', 0, 24, -7.5)
    rod(bell, steel, (0, -4, 0), (0, 0, 0), .45)
    rod(bell, tan, (0, -6.5, 0), (0, -5.2, 0), 3.65, .69, 12)
    rod(bell, tan, (0, -5.2, 0), (0, -2, 0), 2.52, .81, 12)
    rod(bell, brass, (0, -5.3, 0), (0, -4.6, 0), 2.66, .98, 12)
    rod(bell, tan, (0, -2, 0), (0, -1, 0), 2.05, .42, 12)
    oval(bell, rust, 0, -7, 0, .95, 1.1, .95)


def breastplate(body, high):
    shell(body, black, [(0, 5.6, -3.4, 3.4), (10, 7.8, -4.5, 4.2)])
    for i in range(3):
        box(body, olive, 0, 1.5+i*1.5, 3.4+i*.26, 10+i, 1.3, 1.6, 1.1)
    shell(body, cream, [(4.2, 5.7, -4, 5), (8.8, 9, -4, 6.5), (11, 7, -3.8, 4.8)])
    for s in sides:
        rod(body, brass, (0, 5.3, 5.6), (s*6.6, 8.3, 6.4), .53)
        box(body, cream if high else rust, s*4.6, 9.4, 5.75, 5, 2.4, 1.5, .8)
        box(body, brass, s*1, 8.8, 6.6, .74, 3.8, .68)
    box(body, tan, 0, 7, 6.5, 2.7, .7, .65)
    box(body, tan, 0, 6, 6.2, .75, 1.8, 1.15)
    box(body, lamp, 0, 9.2, 6.55, .58, 1.6, .7)
    # Recessed flat face, no visible mouth or grille.
    shell(body, brass, [(10.5, 4.3, -2.6, 5.9), (11.7, 4.1, -2.6, 6)])
    shell(body, cream if high else sand, [(11.4, 3.8, -2, 5.8), (14, 3.1, -1.8, 5.6),
                                         (16.5, 3, -1.5, 5.2), (17.6, 2.1, -.8, 4.6)])
    box(body, black, 0, 14.7, 5.5, 5.8, 1.8, .84)
    box(body, lamp, 0, 14.8, 6, 5.3, .79, .3)
    box(body, tan, 0, 15.85, 5.6, 6.4, .45, 1.35)
    box(body, tan if high else rust, 0, 17.6, 1.7, 1.45, 1, 6)
    for s in sides:
        rod(body, brass, (2.6*s, 14, 2), (3.7*s, 14, 2), 1.43)
        # Layered flying buttresses sit above the rotating arms.
        box(body, olive, s*11.8, 9.3, -.8, 9.7, 5, 10.4, .84)
        for i in range(3 if high else 2):
            x = s*(12.3-i*1.4)
            y = 8.8+i*2.4
            box(body, tan, x, y, -.4, 10.4-i, .75, 12.5-i)
            box(body, sand if high else cream, x, y+1.42, -.4, 10.2-i, 2.25, 12.2-i, .8)
            box(body, team, x, y+1.3, 5.5-.5*i, 4.7, 2, .55)
        box(body, team, x, y+2.64, -.4, 5.5, .5, 7.4)
        if high:
            for i in range(3):
                width, height = 2.3, 12-2*i
                x = s*(8.7 + 3.37*i)
                box(body, sand, x, 8.9+height/2, -.5, width, height, 8, .84)
                box(body, tan, x, 8.9+height, -.5, width+.24, .63, 7.4)
                box(body, team, x, 9.35+height, -.5, width, .42, 6.4)
                for d in sides:
                    box(body, cream, x, 8.9+height/2, d*4.9-.5, width, height, 2.4, .85)
                    box(body, olive, x, 8.9+height*.32, d*6.1-.5, 1.1, height*.54, .42, .77)
            box(body, team, s*16.44, 13.8, -.5, .45, 5, 5.8)
            box(body, brass, s*16.72, 13.8, -.5, .25, 4.8, .9)
        else:
            box(body, tan, x, y+3, -.4, .86, .4, 7.5)
    box(body, iron, 0, 7, -6.6, 12, 11, 5)
    box(body, sand, 0, 7, -8.7, 9, 10.8, 3, .86)
    for y in (4, 5.5, 7, 8.5):
        box(body, black, 0, y, -10.1, 6, .83, .63)
    for s in sides:
        rod(body, brass, (s*5, 2, -8), (s*5, 13, -8), 2)
        rod(body, team if high else rust, (s*5, 5, -8), (s*5, 12, -8), 2.18)
        rod(body, lamp, (s*5, 3, -8), (s*5, 4, -8), 2.12)
    if high:
        box(body, rust, 0, -3, -5, 5.2, 12, .6)
        box(body, tan, 0, -8, -5, 5.4, .6, .9)
        bell_tower(body)
    else:
        # Deacon carries a pair of vertical welding gas reservoirs.
        for s in sides:
            rod(body, rust, (s*5, 12, -8), (s*5, 17, -8), 2.1, .94)
            rod(body, cream, (s*5, 17, -8), (s*5, 18, -8), 2, .57)
            rod(body, brass, (s*5, 18, -8), (s*5, 19, -8), .7)


def cannon(gun):
    rod(gun, iron, (0, 0, -3), (0, 0, 14), 3, .84, 12)
    rod(gun, sand, (0, 0, -2), (0, 0, 5.4), 3.9, 1, 12)
    for z in (-1.8, 4.6, 11.6):
        rod(gun, tan, (0, 0, z), (0, 0, z+1), 4, 1, 12)
    for z in (5.8, 7.1, 8.4, 9.7, 11):
        rod(gun, lamp, (0, 0, z), (0, 0, z+.64), 3, 1, 12)
    for i in range(6):
        x, y = 3.4*cos(i*pi/3), 3.4*sin(i*pi/3)
        rod(gun, olive, (x, y, 5), (x, y, 12), .64, 1, 6)
        rod(gun, tan, (x, y, 6), (x, y, 7), .81, 1, 6)
    rod(gun, steel, (0, 0, 12.6), (0, 0, 16), 3.6, .84, 12)
    rod(gun, black, (0, 0, 16), (0, 0, 16.2), 2.5, 1, 12)
    rod(gun, lamp, (0, 0, 16.2), (0, 0, 16.3), 1.43, 1, 12)
    child(gun, 'flare', 0, 0, 16.4)


def clamp(tool):
    rod(tool, cream, (0, 0, -2), (0, 0, 4), 3.2, 1.1)
    rod(tool, brass, (0, 0, 3.9), (0, 0, 4.7), 3.65)
    rod(tool, iron, (0, 0, 4.7), (0, 0, 6.2), 2.8)
    rod(tool, lamp, (0, 0, 6.2), (0, 0, 6.5), 1.58)
    for s in sides:
        rod(tool, iron, (-2, s*2, 6), (2, s*2, 6), 1.1)
        box(tool, tan, 0, s*2.6, 8.1, 3.6, 1.7, 4.5, .85)
        for x in (-1, 1):
            rod(tool, brass, (x, s*2.6, 10), (x, s*1, 11), .84, .58, 5)
    child(tool, 'nano', 0, 0, 10.8)


def crane(body):
    # Jointed welding boom on the Deacon's pack, along with a hand-carried toolbox.
    for s in sides:
        box(body, cream, s*11.9, 1, 0, 4.8, 5, 5, .82)
        box(body, iron, s*11.9, -2, .5, 3.7, 2.7, 3.6)
    box(body, tan, -12, -6, .5, 5, 5, 9)
    box(body, iron, -12, -5, .5, 5.4, 1, 9.4)
    for z in (-2.6, 3.6):
        box(body, brass, -12, -6, z, 5.6, 5.3, 1)
    gun = child(body, 'gun', 12, -1, 0)
    child(gun, 'flare', 0, 0, 1)
    rod(body, iron, (0, 12, -7), (7, 21, -7), 2.5)
    rod(body, tan, (7, 21, -7), (15, 22, -5), 1.8)
    rod(body, steel, (7, 21, -7), (7, 21, -3.5), 2.6)
    tool = child(body, 'tool', 15, 22, -5)
    rod(tool, brass, (-2, 0, 0), (2, 0, 0), 2.4)
    rod(tool, iron, (0, 0, 0), (0, -2, 9), 1.8, .9)
    rod(tool, tan, (0, -2, 9), (0, -6, 13), 1.5)
    rod(tool, iron, (0, -6, 13), (0, -7, 16), 1.2, .6)
    rod(tool, lamp, (0, -7, 16), (0, -7.5, 17), .85, .7)
    child(tool, 'nano', 0, -7.5, 17)


def suit(high):
    base = lib.PieceMesh('base')
    lower_body(base, high)
    body = child(base, 'torso', 0, 17, 0)
    breastplate(body, high)
    for s in sides:
        rod(body, rub, (s*11.6, 9, 0), (s*12, 2, 0), 2.4)
        rod(body, cream, (s*11.6, 6.7, 0), (s*12, 4.8, 0), 2.9)
    if high:
        cannon(child(body, 'gun', 12, 3, 0))
        clamp(child(body, 'tool', -12, 3, 0))
    else:
        crane(body)
        base.scale_uniform(.61)
    return base


if __name__ == '__main__':
    export('zzz_votive_commander', suit(True), 26, 45, center=(0, 17, 0))
    export('zzz_votive_deacon', suit(False), 16, 26, center=(0, 11, 0))
    sheet('command')
