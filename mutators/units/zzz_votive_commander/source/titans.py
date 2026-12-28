"""T2 weapon carriers and Basilica engines. +Z forward. All mounts train as a bank."""
from votive import *
from elite import legs, cuirass, mantle


def belfry(body, x, y, z, scale):
    def at(a, b):
        return x+a*scale, y+b*scale, z
    for s in sides:
        rod(body, brass, at(0, -2), at(s*5, 1), scale)
        box(body, tan, *at(s*5, 6), 1.7*scale, 12*scale, 2*scale)
        box(body, cream, *at(s*5, 12), 2*scale, scale, 2.2*scale)
    rod(body, steel, at(-5, 10), at(5, 10), .55*scale)
    rod(body, tan, at(0, 3), at(0, 5), 3.6*scale, .67)
    rod(body, brass, at(0, 5), at(0, 9.8), 2.52*scale, .58)
    oval(body, rust, *at(0, 2.5), scale, scale, scale)


def bore(pivot, index, x, y, length, radius):
    gun = child(pivot, "gun"+str(index), x, y, 0)
    def layer(c, a, b, r, t=1):
        rod(gun, c, (0, 0, length*a), (0, 0, length*b), radius*r, t)
    layer(steel, -.3, .96, .72)
    layer(olive, -.35, .35, 1.25, .86)
    layer(team, .08, .24, 1.18)
    layer(tan, .30, .38, 1.15)
    layer(sand, .49, .69, .91)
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
            box(torso, sand, s*10, 15, -5, 4, 12, 5, .74)
            box(torso, tan, s*10, 21, -5, 3.6, .9, 4.6)
            box(torso, rust, s*10, 7, -8, 3.5, 19, .8, 1.12)
            box(torso, tan, s*10, -.5, -8, 4, .65, 1)
        elif aa:
            gun = bore(pivot, index, x, 0, 18, 2.3)
            for sign in sides:
                box(gun, cream, sign*2.9, 0, 1, 1.4, 6, 11)
                box(gun, tan, sign*3, 0, 6, 1.7, 6.2, 1.2)
            box(gun, team, 0, 3, 1, 5.4, 1, 10)
            rod(gun, brass, (0, -7, -2), (0, -2, -2), 3.6)
        else:
            box(pivot, olive, x, 0, 0, 9, 15, 12, .88)
            box(pivot, team, x, 7.5, 0, 7, 1, 10)
            for j in (-1, 1):
                box(pivot, cream, x, j*6.7, .2, 9.5, 1.5, 12)
                box(pivot, tan, x+4*s, j*3.7, 0, 1.5, 2.2, 10)
            for i in range(3):
                k = index+2*i
                gun = child(pivot, "gun"+str(k), x, (i-1)*4, 0)
                rod(gun, brass, (0, 0, 5), (0, 0, 8), 2.1, .91)
                rod(gun, black, (0, 0, 8), (0, 0, 8.1), 1.65)
                rod(gun, rust, (0, 0, 8.1), (0, 0, 9.8), 1.33, .16)
                child(gun, "flare"+str(k), 0, 0, 10)
    if giant:
        belfry(torso, 0, 14, -7, 1.25)
        base.scale_uniform(2)
    elif aa:
        rod(torso, brass, (0, 10, -7), (0, 21, -7), 1)
        scanner = child(torso, "scanner", 0, 21, -7)
        box(scanner, sand, 0, 0, 0, 15, 3, 4, .84)
        box(scanner, lamp, 0, 0, 2, 12, 1, .5)
        for s in sides:
            box(scanner, tan, s*6, .4, 0, 2, 4, 4.4)
    else:
        for i in range(-1, 2):
            x = i*4
            rod(torso, brass, (x, 4, -7), (x, 17, -7), 2)
            rod(torso, rust, (x, 17, -7), (x, 20, -7), 2, .18)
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
            knee = child(hip, k+"shin", s*8, -11, 3*z)
            shell(knee, olive, [(-12, 8, -8, 8), (2, 6, -7, 7)])
            shell(knee, sand, [(-8, 9, -9, 9), (3, 7, -8, 8)])
            box(knee, tan, 0, -7, 0, 18, 2, 18)
            box(knee, team, 8*s, -2, 0, 2, 8, 10)
            foot = child(knee, k+"foot", 0, -12, 0)
            shell(foot, black, [(-6, 10, -11, 11), (-4, 10, -11, 11)])
            shell(foot, steel, [(-4, 10, -11, 11), (2, 6, -7, 7)])
    shell(b, iron, [(19, 16, -24, 24), (34, 25, -32, 32)])
    shell(b, sand, [(30, 29, -36, 36), (41, 26, -33, 33)])
    shell(b, brass, [(39, 28, -35, 35), (41, 28, -35, 35)])
    for s in sides:
        box(b, cream, 0, 35, 34*s, 32, 7, 6, .8)
        box(b, lamp, 0, 35, 37*s, 22, 2, 1)
        for z in (-23, -9, 5, 19):
            box(b, cream, 25*s, 40, z, 9, 10, 11, .68)
            box(b, team, 25*s, 45, z, 6, 1, 7)
    t = child(b, "torso", 0, 42, 0)
    rod(t, olive, (0, -2, 0), (0, 10, 0), 22, .89, 12)
    shell(t, sand, [(5, 25, -25, 18), (13, 22, -21, 14)])
    belfry(t, 0, 14, -15, 2)
    for s in sides:
        x = s*13
        box(t, cream, x, 14, -14, 9, 14, 12, .83)
        box(t, team, x, 21, -14, 7, 1, 10)
        box(t, tan, s*23, 14, 6, 4, 15, 14)
    pivot = child(t, "pivot", 0, 19, 8)
    rod(pivot, iron, (-26, 0, 0), (26, 0, 0), 5)
    for i, x in enumerate((-16, 16, -5.3, 5.3), 1):
        bore(pivot, i, x, 0, 41 if i <= 2 else 46, 4.1)
    return b


def requiem():
    b = lib.PieceMesh("base")
    wheels(b, True, (-25, -15, -5, 5, 15, 25), 24, 5, sand)
    shell(b, iron, [(3, 22, -28, 28), (12, 24, -34, 36)])
    shell(b, sand, [(11, 27, -34, 36), (19, 20, -30, 30)])
    for s in sides:
        for z in (-23, 0, 23):
            x = 23*s
            box(b, tan, x, 12, z, 13, 3, 22)
            box(b, cream, x, 16, z, 13, 7, 22, .77)
            box(b, team, x, 20, z, 8, 1, 15)
            for i in (-6, 0, 6):
                box(b, olive, 29*s, 15, z+i, 2, 4, 3)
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
    pivot = child(t, "pivot", 0, 10, 9)
    gun = child(pivot, "gun1", 0, 0, 0)
    rod(gun, brass, (0, 0, -7), (0, 0, 22), 7, .65)
    for i in range(3):
        rod(gun, lamp, (0, 0, 5*i), (0, 0, 5*i+1.5), 7.2-i*.4)
    for s in sides:
        x = s*5
        box(gun, sand, x, 0, 30, 6, 8, 29, .84)
        box(gun, lamp, x*.48, 0, 31, 1, 3, 28)
        box(gun, tan, x, 0, 43, 6.4, 9, 4)
    child(gun, "flare1", 0, 0, 45.5)
    belfry(t, 0, 12, -13, 1.1)
    return b


if __name__ == "__main__":
    export("zzz_votive_carillon", carillon(), 58, 81, tier=3)
    export("zzz_votive_sexton", suit("sexton"), 53, 92, tier=3)
    export("zzz_votive_requiem", requiem(), 53, 47, tier=3)
    export("zzz_votive_exarch", suit("exarch"), 27, 41, tier=2)
    export("zzz_votive_martyr", suit("martyr"), 25, 37, tier=2)
    sheet("titans")
