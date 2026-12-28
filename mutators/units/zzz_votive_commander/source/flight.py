"""First-tier Spire support and strike craft. +Z forward, +Y up."""
from votive import *
from air import visor, tail, plate


def nacelle(b, index, x, y, z, r):
    # A bell skirt directs thrust below each ducted fan.
    for paint, a, h, lower, upper in [
        (lamp, -5, -4, .82, .8), (tan, -4.8, -4, 1, 1),
        (olive, -4, -1, 1, .68), (brass, -1, 0, .68, .73),
        (sand, 0, 3, .73, 1), (team, 3, 4, 1, 1), (tan, 4, 4.6, 1, 1),
        (black, 4.6, 4.7, .86, .86),
    ]:
        rod(b, paint, (x, y+a, z), (x, y+h, z), r*lower, upper/lower, 10)
    fan = child(b, 'fan'+str(index), x, y+4.8, z)
    for j in range(5):
        a = j*pi*.4
        rod(fan, steel, (0, 0, 0), (.75*r*cos(a), 0, .75*r*sin(a)), .66, .8, 4)
    rod(fan, lamp, (0, 0, 0), (0, .72, 0), .93, .7)


def nozzle(b, x, y, z, r):
    for c, d, a in [(brass, 0, 1), (iron, -1, .94), (lamp, -2, .68)]:
        rod(b, c, (x, y, z+d), (x, y, z+d-1.15), r*a, .91)


def acolyte():
    b = lib.PieceMesh('base')
    shell(b, sand, [(5, 4, -8, 8), (8, 6, -10, 10), (12, 4.9, -8, 8)])
    shell(b, rust, [(10, 5.35, -9, 9), (12, 5.1, -8, 8)])
    visor(b, 3.9, 12.1, 8)
    box(b, team, 0, 12.4, -4.7, 8, 1.5, 6)
    for i, s in enumerate(sides, 1):
        box(b, brass, s*6.4, 9, 0, 5, 3, 5)
        nacelle(b, i, s*10, 8, 0, 4)
        tail(b, s, 2, 12, -5)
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
    child(lance, 'nano', 0, 0, 8)
    export('zzz_votive_acolyte', b, 16, 18)


def ark():
    b = lib.PieceMesh('base')
    shell(b, olive, [(6, 5, -16, 17), (10, 8, -18, 19), (14, 6.5, -16, 17)])
    shell(b, sand, [(10, 8.2, -18, 19), (14.5, 6.8, -16, 17)])
    visor(b, 5, 14, 17)
    box(b, team, 0, 14.6, -4, 11, 1, 21)
    for z in (-11, -6, -1, 4):
        box(b, cream, 0, 15.3, z, 12, 1, 1.55, .88)
    hook = child(b, 'hook', 0, 2, 0)
    box(hook, iron, 0, 1.5, 0, 10, 3, 10)
    for i, s in enumerate(sides, 1):
        for k, z in enumerate((-10, 10)):
            box(b, brass, s*9, 10, z, 9, 4, 6)
            nacelle(b, i+k*2, s*14, 10, z, 5)
        nozzle(b, s*4, 10, -17, 3.5)
        box(b, tan, s*6, 6, 0, 3, 9, 11, .9)
        box(b, rust, s*7.1, 5, 0, 1.5, 6, 9)
        box(hook, lamp, s*4, 1.6, 0, 1.4, 1.4, 12)
    export('zzz_votive_ark', b, 25, 18)


def mote():
    b = lib.PieceMesh('base')
    shell(b, cream, [(1, 2, -9, 9), (4, 4, -10, 13), (7, 2.5, -10, 9)])
    visor(b, 2.5, 6.3, 10)
    nozzle(b, 0, 4, -9.6, 2.8)
    rod(b, brass, (0, 6, -4), (0, 10, -4), 1.45)
    dish = child(b, 'dish', 0, 10, -4)
    rod(dish, tan, (0, 0, 0), (0, .74, 0), 4.1, 1, 12)
    rod(dish, sand, (0, .74, 0), (0, 1.6, 0), 4.1, .6, 12)
    box(dish, lamp, 0, 1.73, 0, 5, .35, .82)
    for s in sides:
        # Forward swept canards enclose two slim sensor booms.
        plate(b, sand, [(s*2, 4, -9), (s*13, 6, 3), (s*13, 6, 7), (s*2, 4, 2)], (0, 1.55, 0))
        rod(b, team, (s*12, 6, -1), (s*12, 6, 9), 1.62, .82)
        rod(b, tan, (s*12, 6, 9), (s*12, 6, 11), 1.42, .42)
        rod(b, lamp, (s*12, 6, 11), (s*12, 6, 12), .58)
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
            nozzle(b, s*x, 9, -13, 2.78)
        tail(b, s, 19, 8, -12)
        for k, x in enumerate((8, 13)):
            box(b, brass, s*x, 5, -2, 2, 5, 7)
            store(b, i+2*k, s*x, 2.45, -2, 5.3, 1.78)
    export('zzz_votive_incense', b, 26, 15)


def petrel():
    b = lib.PieceMesh('base')
    shell(b, cream, [(4.6, 2, -14, 14), (8, 5.8, -16, 19), (12, 4.3, -14, 15)])
    visor(b, 3.5, 11.8, 14)
    box(b, sand, 0, 12.4, -4.5, 7, 2, 18)
    for s in sides:
        # Inverted gull wing, each elbow carrying a slim water-skimming pod.
        plate(b, sand, [(s*3, 10, 9), (s*3, 10, -6), (s*12, 5, -7), (s*12, 5, 6)], (0, 2.4, 0))
        plate(b, team, [(s*12, 5, 6), (s*12, 5, -7), (s*23, 12, -13), (s*23, 12, -7)], (0, 2.4, 0))
        rod(b, tan, (s*12, 6, 6), (s*23, 13, -7), .92, .79)
        box(b, rust, s*23, 13, -10, 1.8, 2.7, 7)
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
