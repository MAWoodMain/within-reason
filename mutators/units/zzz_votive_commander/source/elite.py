"""T2 bell-gunners. +Z is the line of fire, Y=0 is the sole plane."""

from votive import *
from regalia import bell, fork, seal, arch
from vestments import chest, helm, pauldron, tabard


def legs(base, plate):
    shell(base, iron, [(12, 5, -3, 3), (15, 7, -4, 4), (17, 6, -3, 3)])
    shell(base, brass, [(15, 7, -4.3, 4.3), (16.4, 7, -4.3, 4.3)])
    for side, tag in [(-1, "l"), (1, "r")]:
        thigh = child(base, tag+"thigh", side*4.5, 15, 0)
        rod(thigh, black, (0, 0, 0), (side, -6, 1), 2.7)
        box(thigh, plate, side, -2.6, 0.5, 6, 5, 6, 1.1)
        box(thigh, tan, side*4, -2.7, .6, .8, 4, 5.6, 1.2)
        shin = child(thigh, tag+"shin", side, -6, 1)
        rod(shin, iron, (-3, 0, 0), (3, 0, 0), 2.5)
        shell(shin, olive, [(-6, 3.4, -4.8, 2), (-1, 3.1, -3, 2), (1, 2, -1, 2)])
        shell(shin, plate, [(-5.6, 4, -3, 3), (-.6, 3.6, -1, 4), (2, 2.6, 0, 3)])
        box(shin, tan, 0, -1, 3.8, 6.1, 1, .6)
        shell(shin, cream, [(-3.48, .91, 2.33, 4.33), (.12, 2.63, 2.53, 5.01),
                            (1.62, 2.28, 2.21, 4.57)])
        rod(shin, brass, (side*3.14,-.81,.56), (side*4.07,-.81,.56), 2.17, .86)
        rod(shin, team, (side*4.07,-.81,.56), (side*4.46,-.81,.56), 1.43, .84)
        rod(shin, steel, (0,-.58,-2.51), (0,-5.95,-4.73), 1.01)
        rod(shin, brass, (0,-3.41,-3.67), (0,-4.62,-4.16), 1.25, n=6)
        foot = child(shin, tag+"foot", 0, -6, -1)
        shell(foot, tread, [(-3, 4, -4.7, 6.8), (-1.7, 4, -4.7, 6.8)])
        shell(foot, olive, [(-1.7, 4, -4.6, 6.7), (.6, 3.5, -4, 6), (1, 3, -3.6, 3)])
        box(foot, brass, 0, -.7, 6.3, 5, 1.7, 1, .8)
        box(foot, plate, 0, .26, 4.85, 6.86, 1.35, 2.71, .87)
    # The second shift wears the pennant fastened with an outsized keeper.
    tabard(base, 15, 5.48, 11.12, 5.42)
    box(base, brass, 0, 15.5, 4.7, 5, 2.4, 2)
    box(base, lamp, 0, 15.6, 5.8, 2, .7, .3)


def cuirass(torso, plate):
    shell(torso, olive, [(-1, 5, -3, 4), (6, 7.5, -5, 5), (11, 7, -4, 4)])
    for i in range(2):
        shell(torso, sand, [(i*2, 5.7, -3, 4.5), (i*2+1.7, 6.5, -3, 5.2)])
    shell(torso, plate, [(3, 5.5, -4, 5), (8, 8.5, -5, 7), (12, 7, -5, 4)])
    shell(torso, tan, [(7.3, 8.4, -5, 7), (8.2, 8.6, -5, 7.2)])
    for s in sides:
        rod(torso, cream, (s*2.4, 4.25, 5.85), (s*6.1, 9.3, 6.53), .57, 1.93, 5)
        rod(torso, brass, (s*2.7, 4.32, 5.78), (s*6.8, 9.3, 6.44), .51, 1.74, 5)
    chest(torso, 7.03, 7.36, 5.85)
    shell(torso, brass, [(10.4, 4.6, -2, 5.3), (12.22, 4.3, -2, 5.7)])
    helm(torso, 11.53, 1.97, 1.45, cream)
    shell(torso, iron, [(0, 5, -8, -3), (11, 7, -9.5, -3), (13, 5, -8.5, -3)])
    box(torso, team, 0, 6.2, -9.2, 9.8, 7, 1.1)
    for i in range(3):
        box(torso, black, 0, 5+i*1.5, -9.8, 7, .7, .5)


def mantle(torso, side, heavy):
    span = 12 if heavy else 10.5
    pauldron(torso, span * side, 6.6, 12.48 if heavy else 10.81, 13.2, 8.55,
             sand if heavy else cream)
    # Reinforcing the inner edge keeps the recoil off the embossed band.
    rod(torso, brass, (side * (span-3), 8, 4.7), (side * (span-2), 14.3, 3.7), .49, n=5)


def gauntlet(torso, side, shield=False):
    arm = child(torso, "tool" if side < 0 else "brace", side*11, 7, 0)
    rod(arm, iron, (0, 1, 0), (side, -6, 1), 2.6)
    box(arm, sand, side, -5, 2, 6, 7.4, 7, .9)
    box(arm, cream, side, -4.5, 2, 6.6, 2.8, 7.4, .9)
    box(arm, tan, side, -6, 2, 6.8, .6, 7.5, 1)
    for i in range(3):
        box(arm, brass, side, -8+i*1.4, 5.3, 4.9, 1.15, 2)
    if shield:
        shell(arm, tan, [(-14, 2, 7, 9), (-10, 6, 6, 10), (2, 6, 6, 10), (5, 3, 7, 9)])
        shell(arm, sand, [(-12.6, 2, 8, 10), (-9, 5, 8, 10.6), (1.7, 5, 8, 10.6), (4, 2, 8, 10)])
        # Keep an unobstructed gold bell above the projecting shield boss.
        arch(arm, 0, -8.56, 10.82, 9.12, 11.98)
        seal(arm, 0, -3.61, 10.57, 6.1)
        box(arm, red, 0, -8.64, 10.66, 4.58, 1.19, .42)
        for s in sides:
            rod(arm, tan, (s*3.64,-8.61,10.77), (0,-11.86,10.22), .53, n=5)
    if side < 0:
        child(arm, "nano", 0, -6, 11 if shield else 6.4)


def toller():
    base = lib.PieceMesh("base")
    legs(base, sand)
    torso = child(base, "torso", 0, 17, 0)
    cuirass(torso, sand)
    for s in sides:
        mantle(torso, s, True)
        # Reinforced power reservoirs and their capacity bands.
        x = s*6
        rod(torso, olive, (x, 0, -7), (x, 15, -7), 2.6)
        rod(torso, tan, (x, 14.9, -7), (x, 16, -7), 2.6, .65)
        for y, c in ((1, brass), (10, lamp), (14, tan)):
            rod(torso, c, (x, y, -7), (x, y+.8, -7), 2.8)
    fork(torso, 0, 7.34, -9.52, 12.65)
    rod(torso, steel, (-2.5, 18.5, -9.52), (2.5, 18.5, -9.52), .31, n=5)
    bell(torso, 0, 16.05, -9.52, 1.68)
    rod(torso, tan, (0,18.5,-10.08), (0,18.5,-8.96), .26, n=5)
    gauntlet(torso, -1, True)
    box(torso, iron, 12.5, 4, 0, 6.6, 7.5, 7)
    gun = child(torso, "gun", 12.5, 1, 1)
    rod(gun, olive, (0, 0, -6), (0, 0, 10), 4.5, .7)
    for i in range(3):
        rod(gun, cream, (0, 0, i*2), (0, 0, i*2+1), 4.65, .95)
    # One flared bell with twin plasma cores.
    rod(gun, brass, (0, 0, 5), (0, 0, 13), 3.5, 1.4, 12)
    rod(gun, tan, (0, 0, 12), (0, 0, 14), 5, 1.05, 12)
    rod(gun, black, (0, 0, 14), (0, 0, 14.2), 4.1, n=12)
    for s in sides:
        y = 1.8*s
        rod(gun, steel, (0, y, 14), (0, y, 14.5), 1.8)
        rod(gun, lamp, (0, y, 14.5), (0, y, 14.8), 1.3)
    child(gun, "flare", 0, 0, 15)
    return base


def organ():
    base = lib.PieceMesh("base")
    legs(base, cream)
    torso = child(base, "torso", 0, 17, 0)
    cuirass(torso, cream)
    for s in sides:
        mantle(torso, s, False)
        gauntlet(torso, s)
    for x in (4, 7):
        rod(torso, brass, (x, 1, -8), (x, 13, -8), 1.6)
        rod(torso, rust, (x, 13, -8), (x, 16, -8), 1.6, .35)
        rod(torso, tan, (x, 5, -8), (x, 6, -8), 1.85)
    # A sighting fork clear of the upper flight of the five pipes.
    fork(torso, 3.36, 9.49, -9.81, 13.21)
    # Shoulder yoke offset to clear the helm at high elevation.
    box(torso, olive, -10, 16.4, -4, 6, 6.3, 6)
    rod(torso, brass, (-19, 19, -4), (-1, 19, -4), 2)
    gun = child(torso, "gun", -10, 19, -4)
    box(gun, sand, 0, 0, -.5, 17.5, 4.3, 6.2, .9)
    box(gun, team, 0, 2.2, -.5, 14, .6, 5)
    for i in range(-2, 3):
        x, end = i*3.4, 21-3*abs(i)
        rod(gun, steel, (x, 0, 1), (x, 0, end), 1.6, .7)
        rod(gun, tan, (x, 0, end-4), (x, 0, end), 1.25, 1.35)
        rod(gun, black, (x, 0, end), (x, 0, end+.2), 1.25)
        rod(gun, rust, (x, 0, end+.2), (x, 0, end+.4), .75)
    box(gun, brass, 0, 0, 8, 17, 3.2, 1.5)
    child(gun, "flare", 0, 0, 21.5)
    return base


if __name__ == "__main__":
    export("zzz_votive_toller", toller(), 26, 35, tier=2)
    export("zzz_votive_organ", organ(), 26, 39, tier=2)
    sheet("elite")
