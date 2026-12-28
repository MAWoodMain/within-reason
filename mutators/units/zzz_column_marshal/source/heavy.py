"""Dust Column heavy salvage rigs. Run from the faction directory with python3 -B source/heavy.py."""
from column import *


def tracks(b, spacing, last):
    """Broad crawler tracks salvaged from ore haulers, six road wheels per side."""
    for s in sides:
        x = s * spacing
        for i in range(6):
            a = child(b, "wheel%d%s" % (i, 'l' if s < 0 else 'r'), x, 6.2, last * (2*i/5 - 1))
            rod(a, rub, (-5.8,0,0), (5.8,0,0), 5.35, 1, 12)
            rod(a, iron, (s*5.8,0,0), (s*6,0,0), 4.46, 1, 12)
            rod(a, sand, (s*6,0,0), (s*6.5,0,0), 3.4, .93)
            rod(a, iron, (s*6.5,0,0), (s*7,0,0), 1.8)
            for j in range(5):
                t = j * pi * .4
                box(a, steel, s*6.55, 2.55*sin(t), 2.55*cos(t), .28, .64, .64)
        box(b, tread, x, 6, 0, 11, 11, last*2)
        for face in sides:
            for i in range(-6,7):
                box(b, rub, x, 6.2 + face*5.8, last*i/6, 13, 1.24, last/6-.25)
            for i in range(-2,3):
                b.add_box(-6.5,6.5,-.66,.66,-1.6,1.6,uv(rub),
                          transform=lambda v: lib._v_add((x,6.2,face*last),
                            lib._rot_x(lib._v_add(v,(0,0,face*5.8)),i*pi/5)))
        box(b, iron, x, 13, 0, 15, 2, 2*last+10)
        for j in range(6):
            z = last*(j-2.5)/3
            box(b, camo if j%3==0 else tan, x, 15, z, 14, 4, last/3-.4, .8)
            box(b, iron, x+s*6, 14, z+1.5, 1.8, 2, 2)


def diesel(b, x, y, z, length):
    rod(b, iron, (x,y,z),(x,y+length,z), 1.7)
    for i in range(0, length-2, 3):
        rod(b, steel, (x,y+i,z),(x,y+i+.65,z), 1.95)
    rod(b, black, (x,y+length,z),(x,y+length+.3,z),1.35)


def tube(p, size, reach, main=True):
    rod(p, steel, (0,0,0),(0,0,reach), size, .74)
    for i in range(4):
        z = (i+.2)*size*1.4
        rod(p, iron if i%2==0 else sand, (0,0,z),(0,0,z+size*1.14),size*1.32)
    if main:
        rod(p, iron, (0,0,reach-3*size),(0,0,reach),size*1.18)
        for j in range(3):
            box(p, black, 0, 0, reach-(j+.6)*size, size*2.42, size*.8, size*.51)
        rod(p, brass, (0,0,reach),(0,0,reach+.5),size*1.18)
    rod(p, black, (0,0,reach+.5),(0,0,reach+.59),size*.68)


def convoy():
    b = lib.PieceMesh('base')
    tracks(b, 25, 30)
    shell(b, iron, [(4,18,-34,35),(12,22,-37,38),(19,20,-33,32)])
    shell(b, sand, [(15,23,-34,37),(19,23,-34,35),(24,18,-30,29)])
    # Forward plough made from a dismantled excavator bucket.
    for s in sides:
        x = 15*s
        rod(b, steel, (x,12,24),(x,6,40),2)
        rod(b, rust, (x,12,36),(x,8,40),3)
        for i in range(6):
            z=43-i*1.5
            box(b, sand if i>1 else team, s*(2.5+i*5), 10, z, 5, 16, 3.5, .93)
            box(b, iron, s*(2.5+i*5), 3.2, z+1, 5, 4.5, 4)
            box(b, steel, s*(2.5+i*5), 2, z+3, 2.5, 2.8, 4, .7)
        for z in (-21,-8,5,18):
            box(b, olive, s*22,18,z,7,7,12,.9)
            box(b, team, s*22,18,z,7.6,7.3,3)
        for x in (9,15):
            box(b, lamp, s*x, 20, 34, 4, 2, 2)
        diesel(b, s*17, 23, -27, 18)
    # Elevated cab with armored windows and rear ventilation grilles.
    shell(b, rust, [(21,17,-33,-11),(29,15,-31,-12),(35,14,-28,-13)])
    box(b, tan, 0,35,-21,30,1.7,19)
    for s in sides:
        for j in range(3):
            box(b, glass, s*14.9,31,-27+5*j,1.5,4,4)
            box(b, glass, s*(2.4+j*4.9),31,-12.9,4,4,2)
            box(b, cream, s*14.9,28,-24+5*j,1.5,1,4)
        for i in range(5):
            box(b, iron, s*8.4,22+1.8*i,-32+i*.36,10,1,3)
        box(b, team, s*10.5,35.8,-21,5,.7,18)
    antenna(b, 14,35,-24)
    rod(b, steel,(0,24,12),(0,27,12),15)
    t = child(b,'turret',0,31,11)
    shell(t, olive, [(-6,14,-14,13),(-1,18,-12,14),(6,14,-10,10)])
    box(t, team,0,6,-2,26,1,5)
    for s in sides:
        box(t, camo,s*14,1,-4,6,8,12,.82)
        box(t, rust,s*12,3,7,5,6,8,.86)
        box(t, lamp,s*12,3,11,3,2,.5)
    p = child(t,'pivot',0,2,9)
    rod(p, iron,(-9,0,0),(9,0,0),5)
    for i, s in enumerate(sides):
        gun=child(p,'gun%d'%i,s*5,0,0)
        tube(gun,3.05,35)
        child(gun,'flare%d'%i,0,0,36)
    # Independent gunner's station above the cab.
    m = child(b,'secondary',0,39,-21)
    shell(m, sand,[(-3.4,7,-6,5),(2,5,-6,4)])
    box(m, team,0,2,-4,10,1,3)
    auto = child(m,'autogun',0,0,3)
    tube(auto,1.17,13,False)
    child(auto,'tip',0,0,14)
    return b


def siege():
    b = lib.PieceMesh('base')
    tracks(b, 19, 26)
    shell(b, rust, [(5,13,-30,33),(14,17,-34,35),(16,16,-34,32)])
    for s in sides:
        box(b, olive, s*9,18,22,13,7,19,.88)
        box(b, glass, s*9,20,31,10,3,1.2)
        box(b, tan, s*9,22,23,14,1.3,19)
        box(b, team, s*9,23,19,13,1,6)
        diesel(b,s*17,15,-24,13)
        for z in (-17,-7,3):
            box(b, iron, s*16, 16, z, 6, 6, 5)
            rod(b, steel, (s*14, 16, z),(s*24, 7, z),1.4)
        rod(b, iron, (s*15, 14, -28),(s*17, 6, -37),2.5)
        box(b,sand,s*17,6,-37,14,9,2.8,.8)
        for x in (11,15,19,23):
            box(b, steel,s*x,4,-37,2,7,4)
        box(b, lamp, s*8,14,34,6,2,2)
    antenna(b, -22,16,-17)
    # Recovered industrial pressure vessel on a rotating ring mount.
    rod(b, iron, (0,16,-6),(0,21,-6),13,1,12)
    t = child(b,'turret',0,21,-6)
    shell(t, sand, [(-1,13,-14,13),(4,14,-14,14)])
    for s in sides:
        box(t, olive, s*11.7,9,0,6,16,20,.8)
        box(t, team, s*11.7,10,0,6.5,5,21,.92)
        rod(t, iron,(s*14,13,0),(s*16,13,0),5)
        rod(t, brass,(s*16,13,0),(s*16.3,13,0),3.5)
        for i in range(4):
            x = s*(2.7+4.7*i)
            rod(t, iron,(x,4,-15),(x,4,-23),2.8)
            rod(t, brass,(x,4,-22),(x,4,-25),2.26)
            rod(t, red,(x,4,-25),(x,4,-26),1.65)
    p = child(t,'pivot',0,13,0)
    box(p,iron,0,0,-4,17,14,22)
    for s in sides:
        rod(p, steel, (s*6,-5,-9),(s*6,-5,18),1.85)
    gun = child(p,'gun0',0,0,0)
    tube(gun,5.9,64)
    for s in sides:
        rod(gun, steel,(s*6,-5,8),(s*6,-5,27),1.2)
    rod(gun, team, (0,0,25),(0,0,30),6.8)
    for z in (33,37,41):
        rod(gun, iron, (0,0,z),(0,0,z+2.6),5.5)
    child(gun,'flare0',0,0,65)
    return b


def bulwark():
    b = lib.PieceMesh('base')
    wheels(b,False,[-26,-14,-2,13,25],18,5.85,olive)
    shell(b,iron,[(4,14,-32,33),(11,16,-34,34),(15,15,-33,32)])
    shell(b,sand,[(13,16,10,33),(24,14,13,29)])
    box(b,tan,0,24,21,31,1.7,19)
    box(b,iron,0,8,33,38,3,2.5)
    for s in sides:
        box(b, glass,s*7.6,21,30.7,12,4,2)
        box(b, glass,s*14.9,21,24,1.7,4,9)
        box(b, lamp,s*11,12,33,6,2,2)
        box(b,team,s*13,16,22,6,3,19)
        box(b,rust,s*18,13,-1,8,2,64,.95)
        box(b,olive,s*13,17,-12,9,6,36)
        diesel(b,s*16,14,8,14)
        for j in range(6):
            box(b, steel, s*18,17,-27+j*5.9,3,5,4)
    for i in range(6):
        box(b, black,0,10+i*1.2,33,12, .65, 1)
    antenna(b,13,24,15)
    rod(b,iron,(0,16,-13),(0,24,-13),11)
    t = child(b,'turret',0,25,-13)
    shell(t, olive,[(-2,12,-11,11),(5,10,-8,8)])
    p = child(t,'pivot',0,8,0)
    rod(p,iron,(-16,0,0),(16,0,0),3)
    for i,s in enumerate(sides):
        box(p, rust, s*14,0,0,15.4,13,19)
        box(p, team, s*14,0,0,16,14,4)
        for j in range(4):
            x=s*(10.8+6.4*(j%2))
            y=3 if j<2 else -3
            rod(p,iron,(x,y,-12),(x,y,12),3)
            rod(p,steel,(x,y,11),(x,y,12.5),3.2)
            rod(p,black,(x,y,12.5),(x,y,13),2.4)
            rod(p,tan,(x,y,-13),(x,y,-12),2.5)
            child(p,'flare%d'%(i*4+j),x,y,13.1)
    rod(t,steel,(0,5,0),(0,20,0),2)
    scanner=child(t,'scanner',0,22,0)
    # Hinged dirty orange radar panels.
    for j in range(-2,3):
        box(scanner,rust,j*4,0,j*j*.6,4,8,1.8)
        for y in (-2,0,2):
            box(scanner,tan,j*4,y,j*j*.6+1,3.6,.8,.5)
    rod(scanner, iron,(0,0,0),(0,0,5),.45)
    oval(scanner, lamp,0,0,5,1,1,1)
    # Armored machine-gun cupola over the windscreen.
    m = child(b,'secondary',0,28,21)
    shell(m,olive,[(-3.2,7,-7,6),(2.6,6,-5,4)])
    box(m, team,0,3,-1,10,1,4)
    auto = child(m,'autogun',0,0,3)
    tube(auto,1.8,16,False)
    child(auto,'tip',0,0,17)
    return b


if __name__ == '__main__':
    export('zzz_column_heavy_convoy', convoy(), 46, 47, tier=3)
    export('zzz_column_heavy_siege', siege(), 43, 42, tier=3)
    export('zzz_column_heavy_bulwark', bulwark(), 38, 51, tier=3)
    sheet('heavy')
