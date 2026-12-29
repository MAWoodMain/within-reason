"""High Cantor and Deacon. +Z forward. The bell is suspended inside the two tines."""
from votive import *
from regalia import bell, fork
from vestments import chest, tabard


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
    tabard(base, 16.7, 5.8, 11.4, 6)


def bell_tower(body):
    # The swing pivot still belongs to the bell. The surrounding fork stays
    # fixed to the pressure pack as the clapper clears the back of the helm.
    for s in sides:
        rod(body, brass, (s*1.5, 12, -7), (s*6.7, 17, -7), 1.54)
        box(body, brass, s*6.7, 23.7, -7, 2.8, 15, 2.8, .84)
        box(body, tan, s*6.7, 30.9, -7, 2.7, 1.5, 2.7)
        for d in sides:
            box(body, black, s*6.7, 23.6, -7+d*1.23, 1.6, 12.7, .5)
            box(body, lamp, s*6.7, 24, -7+d*1.48, .8, 11.4, .25)
        rod(body, tan, (s*7.7, 28.5, -7), (s*8.5, 28.5, -7), 1.2)
    rod(body, steel, (-6.7, 28.5, -7), (6.7, 28.5, -7), .5)
    bell(child(body, 'bell', 0, 28.5, -7), 0, -7.81, 0, 5)


def pauldron(body, side, high):
    # Cast in one piece around the bicep. The outside edge drops appreciably
    # below the inside edge to protect the exposed joint of the pressure suit.
    def point(angle, y, r):
        return (side*(11.8+r*cos(angle)), y-.21*r*cos(angle), r*1.08*sin(angle)-.5)

    profile = [(8.5, 3.8, olive), (8, 5.7, olive), (8.3, 6.75, brass), (9.2, 6.75, tan),
               (9.5, 6.5, brass), (12.8, 6.2, prayer),
               (13.4, 6.25, tan if high else cream), (15.7, 5.35, team),
               (17.1, 3.6, team), (17.55, 1.7, brass)]
    for j in range(12):
        a = (j-.5)*pi/6
        b = (j+.5)*pi/6
        for (y, r, _), (Y, R, color) in zip(profile, profile[1:]):
            face = [point(a, y, r), point(b, y, r), point(b, Y, R), point(a, Y, R)]
            normal = (side*cos(a), r-R, sin(a))
            if color == prayer:
                # Both domes carry the creed left to right, even on the mirrored arm.
                u, v, U, V = uv(prayer)
                step = (U-u)/4
                start = u + ((j+2) % 4)*step
                stop = start + step
                if side > 0:
                    start, stop = U-(start-u), U-(stop-u)
                body.add_quad(*face, (start, v, stop, V), normal)
            else:
                panel(body, color, face, normal)
        # Narrow raised ribs divide the enamel crown into six flutes.
        if j % 2 == 0:
            for (y, r, _), (Y, R, _) in zip(profile[6:], profile[7:]):
                panel(body, tan if high else iron,
                      [point(a, y+.1, r+.09), point(a+.11, y+.1, r+.09),
                       point(a+.11, Y+.1, R+.09), point(a, Y+.1, R+.09)],
                      (side*cos(a), .5, sin(a)))
    rod(body, brass, (side*11.8, 16, -.5), (side*11.8, 17.9, -.5), 2.45, .88)
    rod(body, tan, (side*11.8, 17.9, -.5), (side*11.8, 18.2, -.5), 1.55)
    rod(body, olive, (side*11.8, 7.8, -.5), (side*11.8, 10.5, -.5), 5.6, .9)


def furnace_helm(body, high):
    # Varr's enclosed furnace visor. A separate brass respirator and armored
    # feed tubes sit below the luminous, down-sloping sight.
    color = cream if high else rust
    rod(body, brass, (0, 10, 3), (0, 12, 3), 4.1)
    shell(body, black, [(11.4, 2.65, -.6, 6.2), (14.5, 3.3, -.6, 6.6),
                        (16.2, 3.15, -.5, 6.65)])
    body.add_dome(3.7, 3.1, (0, 15.4, 3.2), 3, 12, uv(color))
    for s in sides:
        rod(body, brass, (s*2.7, 14.5, 3), (s*3.7, 14.5, 3), 1.6)
        rod(body, iron, (s*3.7, 14.5, 3), (s*4, 14.5, 3), 1.15)
        rod(body, color, (s*2.9, 15.8, 6.4), (s*.12, 15.2, 6.9), .63, .85, 6)
        rod(body, lamp, (s*2.4, 14.8, 6.68), (s*.32, 14.25, 6.9), .37, .73, 6)
        rod(body, brass, (s*2.77, 14.25, 5.8), (s*1.63, 12.2, 6.7), .7)
        rod(body, iron, (s*1.61, 12.2, 6.74), (s*4, 12.15, 4.4), .54)
        rod(body, steel, (s*4, 12.15, 4.4), (s*4.3, 12.4, 1.7), .51)
    shell(body, brass, [(11.6, 1.1, 5.5, 7.4), (13.5, 1.47, 5.5, 7.7),
                        (14.4, .48, 5.5, 7.1)])
    for x in (-.67, 0, .67):
        box(body, black, x, 12.75, 7.56, .34, 1.65, .31)
    box(body, tan, 0, 17.8, 3.16, 1.18, 1.55, 5.1, .65)


def breastplate(body, high):
    shell(body, black, [(0, 5.6, -3.4, 3.4), (10, 7.8, -4.5, 4.2)])
    for i in range(3):
        box(body, iron, 0, 1.5+i*1.5, 3.4+i*.26, 10+i, 1.3, 1.6, 1.1)
    shell(body, olive, [(3.6, 5.7, -4, 5.9), (7.6, 9, -4, 7), (11.4, 7, -3.8, 6.1)])
    for s in sides:
        # Three reliquary ribs brace the central cast emblem.
        for i in range(3):
            rod(body, cream if i == 1 else tan, (s*2.5, 5.35+i*1.62, 7.1),
                (s*(6+.4*i), 6.6+i*1.52, 6.48), .54, 1.13, 5)
        pauldron(body, s, high)
    chest(body, 7.25, 7.68, 6.72)
    furnace_helm(body, high)
    box(body, iron, 0, 7, -6.6, 12, 11, 5)
    box(body, sand, 0, 7, -8.7, 9, 10.8, 3, .86)
    for y in (4, 5.5, 7, 8.5):
        box(body, black, 0, y, -10.1, 6, .83, .63)
    # A fork crosses the heat exchanger, visible from the player's side.
    fork(body, 0, 2, -10.7, 10.6)
    for s in sides:
        rod(body, brass, (s*5, 2, -8), (s*5, 13, -8), 2)
        rod(body, team if high else rust, (s*5, 5, -8), (s*5, 12, -8), 2.18)
        rod(body, lamp, (s*5, 3, -8), (s*5, 4, -8), 2.12)
    if high:
        box(body, red, 0, -3, -5, 5.2, 12, .6)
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
        box(body, iron, s*11.9, -2.1, .5, 3.7, 3.3, 3.6)
        rod(body, brass, (s*11.9, -.65, 0), (s*11.9, .1, 0), 3.35)
    # A riveter with a replaceable square die in the Deacon's free hand.
    rod(body, steel, (12, -2, -4), (12, -2, 8), .91)
    rod(body, iron, (12, -5.4, 7), (12, .8, 7), 2.34)
    for y in (-5.8, 1.2):
        box(body, tan, 12, y, 7, 4.8, 1.36, 4.8, .93)
    box(body, tan, -12, -6, .5, 5, 5, 9)
    box(body, iron, -12, -5, .5, 5.4, 1, 9.4)
    for z in (-2.6, 3.6):
        box(body, brass, -12, -6, z, 5.6, 5.3, 1)
    # The hand-carried toolbox bears the Deacon's resonant gauge.
    fork(body, -12, -8.1, 5.29, 6.9)
    gun = child(body, 'gun', 12, -1, 0)
    child(gun, 'flare', 0, 0, 1)
    rod(body, iron, (0, 12, -7), (7, 21, -7), 2.5)
    rod(body, tan, (7, 21, -7), (15, 22, -5), 1.8)
    rod(body, steel, (7, 21, -7), (7, 21, -3.5), 2.6)
    tool = child(body, 'tool', 15, 22, -5)
    rod(tool, brass, (-2, 0, 0), (2, 0, 0), 2.4)
    # Stay high over the fluted shoulder and retain the welding tip position.
    rod(tool, iron, (0, 0, 0), (0, -.7, 10.9), 1.8, .9)
    rod(tool, steel, (-2, -.7, 10.9), (2, -.7, 10.9), 1.94)
    rod(tool, tan, (0, -.7, 10.9), (0, -6, 13), 1.5)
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
