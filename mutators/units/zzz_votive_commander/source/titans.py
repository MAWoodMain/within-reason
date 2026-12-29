"""T2 weapon carriers and Basilica engines. +Z forward. All mounts train as a bank."""
from votive import *
from elite import legs, cuirass, mantle
from regalia import arch, bell, fork, seal
from armor import pressure_stack, prow, road_wheels


def belfry(body, y, z, r):
    # Keep the mouth clear of the armor and the transverse pivot visible
    # through the hanger. The arch seats on the fork's two iron standards.
    bell(body, 0, y, z, r)
    arch(body, 0, y-.95*r, z, 3.25*r, 3.2*r)
    rod(body, steel, (-1.1*r,y+1.48*r,z), (1.1*r,y+1.48*r,z), .068*r)
    for s in sides:
        x = s*1.55*r
        rod(body, brass, (s*r,y-1.85*r,z), (x,y-.44*r,z), .32*r, .63, 6)
        box(body, sand, x, y-.27*r, z, .68*r, 1.55*r, .83*r, .77)
        box(body, cream, x, y+.47*r, z, .64*r, .17*r, .8*r)
        fork(body, x, y+.44*r, z, 1.73*r)


def bore(pivot, index, x, y, length, radius):
    gun = child(pivot, "gun"+str(index), x, y, 0)
    def layer(c, a, b, r, t=1):
        rod(gun, c, (0, 0, length*a), (0, 0, length*b), radius*r, t)
    layer(steel, -.3, .96, .72)
    layer(olive, -.35, .35, 1.25, .86)
    layer(team, .08, .24, 1.18)
    layer(tan, .30, .38, 1.15)
    layer(prayer, .49, .69, .91)
    for side in sides:
        rod(gun, steel, (side*radius, 0, length*.36),
            (side*radius, 0, length*.59), .18*radius, n=5)
    layer(brass, .74, 1, .8, 1.4)
    layer(tan, .94, 1, 1.16)
    layer(black, 1, 1.006, .9)
    layer(lamp, 1.006, 1.01, .52)
    child(gun, "flare"+str(index), 0, 0, length*1.02)
    return gun


def suit(role):
    base = lib.PieceMesh("base")
    giant, aa = role == "sexton", role == "exarch"
    legs(base, sand if giant else cream)
    torso = child(base, "torso", 0, 17, 0)
    cuirass(torso, cream if giant else sand)
    pivot = child(torso, "pivot", 0, 3 if giant else 9, 0)
    for index, s in enumerate(sides, 1):
        x = 13*s
        rod(torso, iron, (6*s, 8, 0), (x, 8, 0), 3)
        if giant:
            mantle(torso, s, True)
            box(torso, sand, x, 5, 0, 7, 7, 7)
            gun = bore(pivot, index, x, 0, 18, 3.6)
            for sign in sides:
                box(gun, cream, sign*3.8, 0, 2, 2, 6, 16, .78)
                box(gun, rust, sign*4.8, 0, 2, .5, 2, 10)
            # Buttress spires and signal pennants at the back.
            pressure_stack(torso, s*10.75, 8, -6.3, 11, 1.76)
            box(torso, red, s*10, 7, -9, 4.7, 19, .8, 1.12)
            box(torso, tan, s*10, -.5, -9, 5.1, .65, 1)
            box(torso, prayer, s*10, 12, -9.46, 5, 3, .3)
            rod(torso, brass, (s*10,16,-7), (s*10,16,-10), 1.14, .6)
        elif aa:
            gun = bore(pivot, index, x, 0, 18, 2.3)
            for sign in sides:
                box(gun, cream, sign*2.9, 0, 1, 1.4, 6, 11)
                box(gun, tan, sign*3, 0, 6, 1.7, 6.2, 1.2)
            box(gun, team, 0, 3, 1, 5.4, 1, 10)
            # Vertical drums feed the flak guns from below their elevation axis.
            rod(gun, brass, (0,-7,-2), (0,-2,-2), 3.6)
            rod(gun, prayer, (0,-6,-2), (0,-3,-2), 3.76)
            rod(gun, brass, (s*3,0,-1), (s*4,0,-1), 3.4, .74)
            rod(gun, team, (s*4,0,-1), (s*4.3,0,-1), 1.8)
        else:
            box(pivot, olive, x, 0, 0, 8, 15, 12, .92)
            box(pivot, team, x, 7.5, 0, 8.6, 3, 10, .62)
            arch(pivot, x, -5.8, 6.35, 8.6, 14.7)
            box(pivot, prayer, x+4*s, 0, 0, 1, 4, 11)
            for j in (-1, 1):
                box(pivot, cream, x, j*6.7, .2, 9.5, 1.5, 12)
                box(pivot, tan, x+4*s, j*3.7, 0, 1.5, 2.2, 10)
                box(pivot, steel, x, j*3.7, -6, 6, 1.7, 1.6)
            for i in range(3):
                k = index+2*i
                gun = child(pivot, "gun"+str(k), x, (i-1)*4, 0)
                rod(gun, brass, (0, 0, 5), (0, 0, 8), 2.1, .91)
                rod(gun, black, (0, 0, 8), (0, 0, 8.1), 1.65)
                rod(gun, rust, (0, 0, 8.1), (0, 0, 9.8), 1.33, .16)
                child(gun, "flare"+str(k), 0, 0, 10)
    if giant:
        belfry(torso, 18.15, -7, 4.7)
        base.scale_uniform(2)
    elif aa:
        rod(torso, brass, (0, 10, -7), (0, 21, -7), 1)
        scanner = child(torso, "scanner", 0, 21, -7)
        box(scanner, sand, 0, 0, 0, 15, 3, 4, .84)
        box(scanner, lamp, 0, 0, 2, 12, 1, .5)
        for s in sides:
            box(scanner, tan, s*6, .4, 0, 2, 4, 4.4)
            fork(scanner, s*5, 1, 0, 5)
    else:
        for s in sides:
            x = s*5
            rod(torso, brass, (x, 4, -7), (x, 17, -7), 2)
            rod(torso, rust, (x, 17, -7), (x, 20, -7), 2, .18)
        rod(torso, steel, (-5,17,-7), (5,17,-7), .45)
        bell(torso, 0, 13.7, -7, 2.15)
    return base


def carillon():
    b = lib.PieceMesh("base")
    for idx, z in enumerate(sides):
        for i, s in enumerate(sides):
            k = "leg"+str(2*idx+i+1)
            hip = child(b, k, s*20, 29, 20*z)
            rod(hip, iron, (-7, 0, 0), (7, 0, 0), 6)
            rod(hip, sand, (0, 0, 0), (s*8, -11, 3*z), 7, .81)
            box(hip, cream, s*7, -6, z, 8, 12, 13, .8)
            for sign in sides:
                rod(hip, brass, (s*6,2,sign*6), (s*10,-6,sign*6+z), 1.55, n=6)
                rod(hip, steel, (s*10,-6,sign*6+z), (s*13,-11,sign*6+3*z), 1, n=6)
            knee = child(hip, k+"shin", s*8, -11, 3*z)
            shell(knee, olive, [(-12, 8, -8, 8), (2, 6, -7, 7)])
            shell(knee, sand, [(-8, 9, -9, 9), (3, 7, -8, 8)])
            shell(knee, tan, [(-8,9.4,-9.4,9.4), (-6,9,-9,9)])
            box(knee, team, 8*s, -2, 0, 2, 8, 10)
            arch(knee, 0, -6, 8.9, 11, 11)
            box(knee, lamp, 0, -1, 8.7, 1.5, 6, .8)
            foot = child(knee, k+"foot", 0, -12, 0)
            shell(foot, black, [(-6, 10, -11, 11), (-4, 10, -11, 11)])
            shell(foot, steel, [(-4, 10, -11, 11), (2, 6, -7, 7)])
            for toe in (-5,0,5):
                box(foot, brass, toe, -3, 10*z, 3.4, 4, 4, .68)
    shell(b, iron, [(19, 16, -24, 24), (34, 25, -32, 32)])
    shell(b, sand, [(30, 29, -36, 36), (41, 26, -33, 33)])
    shell(b, brass, [(39, 28, -35, 35), (41, 28, -35, 35)])
    prow(b, 32, 37.5, 14)
    for s in sides:
        box(b, cream, 0, 35, 34*s, 32, 7, 6, .8)
        box(b, lamp, 0, 35, 37*s, 22, 2, 1)
        for z in (-21, -7, 7, 21):
            box(b, cream, 26*s, 36, z, 11, 13, 10, .68)
            box(b, team, 26*s, 42.5, z, 7, 1.8, 7)
            box(b, olive, s*31, 36, z, 1.7, 8, 6)
            box(b, lamp, s*31.9, 36, z, .6, 6, 1.5)
            rod(b, tan, (s*32,31,z+4), (s*29.8,42,z+3), .82, .78, 5)
        rod(b, tan, (s*9,28,35), (s*18,40,33), 1.4, n=5)
    t = child(b, "torso", 0, 42, 0)
    rod(t, olive, (0, -2, 0), (0, 10, 0), 22, .89, 12)
    shell(t, sand, [(5, 25, -25, 18), (13, 22, -21, 14)])
    belfry(t, 19, -17, 8.9)
    for s in sides:
        pressure_stack(t, s*20, 9, -13, 17, 2.27)
        rod(t, sand, (s*23,10,11), (s*23,19,8), 6, .92)
        rod(t, brass, (s*25,19,8), (s*29,19,8), 6, .86)
        rod(t, team, (s*29,19,8), (s*30,19,8), 3.7)
    pivot = child(t, "pivot", 0, 19, 8)
    rod(pivot, iron, (-26, 0, 0), (26, 0, 0), 5)
    for i, x in enumerate((-16, 16, -5.3, 5.3), 1):
        bore(pivot, i, x, 0, 41 if i <= 2 else 46, 4.1)
    return b


def requiem():
    b = lib.PieceMesh("base")
    road_wheels(b, (-25, -15, -5, 5, 15, 25), 24, 5, .69)
    shell(b, iron, [(3, 22, -28, 28), (12, 24, -34, 36)])
    shell(b, sand, [(11, 27, -34, 36), (19, 20, -30, 30)])
    prow(b, 12, 36, 12)
    for s in sides:
        for z in (-23, 0, 23):
            x = 23*s
            box(b, tan, x, 12, z, 13, 3, 22)
            box(b, cream, x, 16, z, 13, 7, 22, .67)
            box(b, team, x, 19.5, z, 7, 1, 13)
            box(b, prayer, 29*s, 13, z, 2.5, 5, 17)
            for i in (-9, 9):
                rod(b, brass, (30*s,8,z+i), (27*s,19,z+i*.76), 1.25, .8, 5)
        pressure_stack(b, 23*s, 18, -27, 8.5, 2.6)
        rod(b, tan, (8*s,10,36), (16*s,19,30), 1.55, n=6)
        box(b, lamp, s*12, 13, 35, 9, 2, 2)
        for i in range(4):
            box(b, black, s*9, 18, -30+i*3, 12, 2, 2)
    t = child(b, "torso", 0, 21, 0)
    shell(t, olive, [(-3, 17, -21, 12), (9, 16, -22, 10), (15, 10, -16, 6)])
    for s in sides:
        x = s*12
        box(t, sand, x, 10, -5, 10, 11, 31, .74)
        box(t, tan, x, 15.5, -5, 8, 1, 25)
        box(t, team, x, 16, -5, 6, 1, 20)
        arch(t, x, 5, 10, 8, 11)
        box(t, lamp, x, 10, 10, 1.5, 6, .9)
        for z in (-16, -9, -2, 5):
            rod(t, brass, (s*17,5,z), (s*15,15,z), .72, n=5)
        box(t, prayer, s*16.78, 9, -5.5, 1, 5, 22)
        for y in (4, 7, 10):
            box(t, steel, s*7, y, -22, 9.5, 1.35, 2.5)
    pivot = child(t, "pivot", 0, 10, 9)
    gun = child(pivot, "gun1", 0, 0, 0)
    rod(gun, brass, (0, 0, -7), (0, 0, 22), 7, .65)
    for i in range(3):
        rod(gun, lamp, (0, 0, 5*i), (0, 0, 5*i+1.5), 7.2-i*.4)
    for s in sides:
        x = s*6
        rod(gun, brass, (s*4,0,12), (x,0,18), 3.87)
        box(gun, sand, x, 0, 30, 6, 8, 29, .84)
        box(gun, lamp, s*3.1, 0, 31, 1.1, 4, 28)
        box(gun, tan, x, 0, 43, 6.4, 9, 4)
        box(gun, tan, x, 4, 30, 1.3, .64, 24)
        box(gun, brass, s*9, 0, 27, 1.64, 4.7, 16)
        rod(gun, steel, (s*10,0,20), (s*10,0,37), .8, n=6)
    child(gun, "flare1", 0, 0, 45.5)
    belfry(t, 17.5, -14, 4.05)
    return b


if __name__ == "__main__":
    export("zzz_votive_carillon", carillon(), 58, 81, tier=3)
    export("zzz_votive_sexton", suit("sexton"), 53, 92, tier=3)
    export("zzz_votive_requiem", requiem(), 53, 47, tier=3)
    export("zzz_votive_exarch", suit("exarch"), 27, 41, tier=2)
    export("zzz_votive_martyr", suit("martyr"), 25, 37, tier=2)
    sheet("titans")
