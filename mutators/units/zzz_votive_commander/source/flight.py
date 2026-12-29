"""First-tier Spire support and strike craft. +Z forward, +Y up."""
from votive import *
from air import bell_jet, nozzle, plate, prow, tail, visor
from regalia import arch, fork


def acolyte():
    b = lib.PieceMesh('base')
    shell(b, sand, [(5, 4, -8, 8), (8, 6, -10, 10), (12, 4.9, -8, 8)])
    shell(b, rust, [(10, 5.35, -9, 9), (12, 5.1, -8, 8)])
    visor(b, 3.9, 12.1, 8)
    prow(b, 9.15, 10, 5.25)
    box(b, team, 0, 12.4, -4.7, 8, 1.5, 6)
    for i, s in enumerate(sides, 1):
        box(b, brass, s*6.4, 9, 0, 5, 3, 5)
        bell_jet(b, i, s*10, 3, 0, 4, 9.8, 5)
        fork(b, s*2.8, 12, -6.2, 6.8)
        box(b, cream, s*6, 11, 0, 2.3, 2, 5.8, .81)
        nozzle(b, s*2.5, 8, -9, 1.8)
    # The suspended welding fork slides out while a blueprint is live.
    t = child(b, 'turret', 0, 5.4, 2)
    rod(t, brass, (0, 0, 0), (0, -1.5, 0), 3.5, .86)
    p = child(t, 'pivot', 0, -2.5, 0)
    box(p, iron, 0, 0, 0, 6, 3.4, 5)
    lance = child(p, 'lance', 0, 0, 0)
    for s in sides:
        box(lance, tan, s*1.6, 0, 4, 1.55, 1.8, 6)
        box(lance, lamp, s*1.6, 0, 7.4, 1.3, 1.5, 1.5)
        box(lance, black, s*1.6, 0, 5.9, 1.83, 2, 1)
    child(lance, 'nano', 0, 0, 8)
    export('zzz_votive_acolyte', b, 16, 18)


def ark():
    b = lib.PieceMesh('base')
    shell(b, olive, [(6, 5, -16, 17), (10, 8, -18, 19), (14, 6.5, -16, 17)])
    shell(b, sand, [(10, 8.2, -18, 19), (14.5, 6.8, -16, 17)])
    visor(b, 5, 14, 17)
    prow(b, 11, 19.25, 6.2)
    # A ribbed cargo vault, with a fork marking the center of the loading door.
    box(b, olive, 0, 10, -17.45, 7.8, 8.3, 1.8)
    fork(b, 0, 6.1, -18.58, 7.7)
    box(b, team, 0, 14.6, -4, 11, 1, 21)
    for z in (-11, -6, -1, 4):
        for s in sides:
            rod(b, cream, (s*7.3,12,z), (s*4.8,15.6,z), 1.12,.87,4)
            rod(b, tan, (s*4.8,15.6,z), (0,17.4,z), 1,.72,4)
    hook = child(b, 'hook', 0, 2, 0)
    box(hook, iron, 0, 1.5, 0, 10, 3, 10)
    for i, s in enumerate(sides, 1):
        for k, z in enumerate((-10, 10)):
            box(b, brass, s*9, 10, z, 9, 4, 6)
            bell_jet(b, i+k*2, s*14, 5, z, 5, 9.8, 5)
            box(b, sand, s*8.5, 12.3, z, 4.6, 2.8, 6.45, .75)
        nozzle(b, s*4, 10, -17, 3.5)
        box(b, tan, s*6, 6, 0, 3, 9, 11, .9)
        box(b, olive, s*7.1, 5, 0, 1.5, 6, 9)
        for z in (-3,0,3):
            box(b, lamp, s*7.9, 5.2, z, .35, 3.6, .8)
        box(hook, lamp, s*4, 1.6, 0, 1.4, 1.4, 12)
    export('zzz_votive_ark', b, 25, 18)


def mote():
    b = lib.PieceMesh('base')
    shell(b, cream, [(1, 2, -9, 9), (4, 4, -10, 13), (7, 2.5, -10, 9)])
    visor(b, 2.5, 6.3, 10, sand)
    prow(b, 4.1, 13, 3.52)
    nozzle(b, 0, 4, -9.6, 2.8)
    rod(b, brass, (0, 6, -4), (0, 10, -4), 1.45)
    dish = child(b, 'dish', 0, 10, -4)
    rod(dish, tan, (0, 0, 0), (0, .74, 0), 4.1, 1, 12)
    rod(dish, sand, (0, .74, 0), (0, 1.6, 0), 4.1, .6, 12)
    # The two illuminated vanes rotate with the receiver.
    for s in sides:
        box(dish, brass, s*1.5, 1.76, .5, 1.2, .66, 5)
        box(dish, lamp, s*1.5, 2.12, .5, .68, .25, 4.4)
    box(dish, tan, 0, 1.88, -1.7, 3.6, .57, 1)
    for s in sides:
        # Forward swept canards enclose two slim sensor booms.
        plate(b, sand, [(s*2, 4, -9), (s*13, 6, 3), (s*13, 6, 7), (s*2, 4, 2)], (0, 1.55, 0))
        rod(b, team, (s*12, 6, -1), (s*12, 6, 9), 1.62, .82)
        for offset in (-.96,.96):
            box(b, tan, s*12+offset, 6, 10.5, .96, 1, 5)
            box(b, lamp, s*12+offset, 6, 13, .89, .91, .9)
        rod(b, brass, (s*3, 5.6, -5), (s*12, 7.52, 5), .5,.78,4)
        box(b, cream, s*12, 6, 0, 3.36, 2.7, 1.9)
        rod(b, tan, (s*2, 4.7, -9), (s*13, 6.8, 3), .42)
    export('zzz_votive_mote', b, 18, 12)


def store(b, i, x, y, z, length, r):
    payload = child(b, 'rack'+str(i), x, y, z)
    rod(payload, iron, (0, 0, -length), (0, 0, length*.7), r)
    rod(payload, rust, (0, 0, length*.7), (0, 0, length), r, .56)
    rod(payload, tan, (0, 0, -length*.7), (0, 0, -length*.5), r*1.05)
    box(payload, cream, 0, 0, -length*.82, 3*r, .63, length*.35)


def incense():
    b = lib.PieceMesh('base')
    shell(b, olive, [(3, 4, -12, 13), (8, 8, -16, 18), (12, 6, -15, 14)])
    visor(b, 4, 12, 14)
    prow(b, 8.45, 18, 5.7)
    box(b, rust, 0, 12.25, -5.6, 9, 1, 17)
    for s in sides:
        box(b, tan, s*2.6, 12.8, -3, 1.5, .6, 10)
        box(b, tan, s*1.3, 12.8, -8, 4, .6, 1.5)
    for i, s in enumerate(sides, 1):
        # A squat flying wing with stepped outriggers over two bomb rails.
        plate(b, sand, [(s*5, 7, 14), (s*5, 7, -14), (s*22, 6, -14), (s*22, 6, -4)], (0, 3, 0))
        rod(b, tan, (s*5, 9, 14), (s*22, 8, -4), 1.04, .67)
        for x, z in [(9, 6), (15, 0)]:
            box(b, team, s*x, 10, (z-13)/2, 5, 3.5, 13+z, .85)
            box(b, cream, s*x, 10.1, z, 5, 3.5, 3, .84)
            box(b, black, s*x, 10.1, z+1.51, 3.4, 2.7, .51)
            arch(b, s*x, 8.7, z+1.77, 3.68, 3.26)
            for k in range(3):
                box(b, iron, s*x, 11.95, z-3-2*k, 3.9, .71, 1.08, .91)
            box(b, tan, s*x, 11.9, -11.7, 4.55, .55, 1.18)
            nozzle(b, s*x, 9, -13, 2.78)
        tail(b, s, 19, 8, -12)
        for k, x in enumerate((8, 13)):
            box(b, brass, s*x, 5, -2, 2, 5, 7)
            store(b, i+2*k, s*x, 2.45, -2, 5.3, 1.78)
    export('zzz_votive_incense', b, 26, 15)


def petrel():
    b = lib.PieceMesh('base')
    shell(b, cream, [(4.6, 2, -14, 14), (8, 5.8, -16, 19), (12, 4.3, -14, 15)])
    visor(b, 3.5, 11.8, 14, sand)
    prow(b, 8.5, 19, 5.15)
    box(b, sand, 0, 12.4, -4.5, 7, 2, 18)
    for z in (-7,-4,-1,2):
        box(b, brass, 0, 13.56, z, 5.38, .59, 1.38, .85)
    for s in sides:
        # Inverted gull wing, each elbow carrying a slim water-skimming pod.
        plate(b, sand, [(s*3, 10, 9), (s*3, 10, -6), (s*12, 5, -7), (s*12, 5, 6)], (0, 2.4, 0))
        plate(b, team, [(s*12, 5, 6), (s*12, 5, -7), (s*23, 12, -13), (s*23, 12, -7)], (0, 2.4, 0))
        rod(b, tan, (s*12, 6, 6), (s*23, 13, -7), .92, .79)
        # Split hydrofoil tips and pressure collars on the float nacelles.
        box(b, sand, s*22.2, 13.36, -9, 4.1, 3, 3, .9)
        for x in (21.2,23.5):
            box(b, tan, s*x, 13.55, -12, 1.33, 2.55, 10)
            box(b, lamp, s*x, 13.55, -16.7, 1.39, 2.63, .78)
        for z in (-8,3,8):
            rod(b, brass, (s*12,5,z),(s*12,5,z+1.34), 2.84)
        box(b, sand, s*12, 7.47, 4, 3.16, .92, 9)
        rod(b, olive, (s*12, 5, -10), (s*12, 5, 11), 2.6)
        rod(b, cream, (s*12, 5, 11), (s*12, 5, 14), 2.6, .36)
        nozzle(b, s*12, 5, -10, 2.56)
        tail(b, s, 2.5, 12, -13)
        nozzle(b, s*2.5, 8, -15, 2.15)
    box(b, brass, 0, 4, 1, 3, 3, 16)
    store(b, 1, 0, 2.2, 1, 11, 2)
    export('zzz_votive_petrel', b, 27, 18)


if __name__ == '__main__':
    acolyte()
    ark()
    mote()
    incense()
    petrel()
    sheet('flight')
