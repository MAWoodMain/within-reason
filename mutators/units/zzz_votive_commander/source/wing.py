"""The Aerie. Advanced airframes, with matching underwing racks and belly mounts."""
from votive import *
from air import bell_jet, nozzle, plate, profile, prow, shrine, tail, visor
from regalia import arch, fork


def flight_deck(w, z, rear, h, paint=sand, crest=True):
    hull = lib.PieceMesh('base')
    shell(hull, olive, [(h-4,w*.68,rear+1,z-5),(h,w,rear,z)])
    shell(hull, paint, [(h,w,rear,z),(h+2,w*.87,rear,z-3),(h+3,w*.52,rear+2,z-6)])
    visor(hull, min(w*.7,4), h+2, z-3, sand if paint==olive else cream)
    prow(hull,h-.1,z+.1,min(w,5.4))
    # Sloped escutcheon seats the fork inside the rear stations of the hull.
    shell(hull, team, [(h+2.28,.73*w,max(-11.5,rear),1.5),
                       (h+3.35,.58*w,max(-10.5,rear+.25),1)])
    if crest:
        for side in sides:
            box(hull, tan, side*1.7,h+3.49,-3, .85,.45,5)
            rod(hull, tan, (side*1.7,h+3.49,-5), (0,h+3.49,-7), .54,1,5)
        box(hull, tan, 0,h+3.49,-8,.9,.52,3)
    return hull


def sweep(p, s, a, b, paint):
    # Stations describe half-span, elevation, trailing edge and leading edge.
    x,y,z,Z = a
    u,v,t,T = b
    plate(p, paint, [(s*x,y,z),(s*u,v,t),(s*u,v,T),(s*x,y,Z)], (0,1.65,0))
    rod(p, brass, (s*x,y+.7,Z),(s*u,v+.7,T),.77,.91,6)


def drive(p, x, y, z, r, length):
    """Ribbed shells built around a blackened afterburner and hot turbine core."""
    profile(p,x,y,z,[
        (-.52,0,None), (.5,.32*r,brass), (.8,.68*r,lamp),
        (-.1,.82*r,black), (0,.92*r,tan), (1.74,r,iron), (2.1,1.07*r,tan),
        (3,1.07*r,brass), (3.3,r,sand), (6,r,sand), (6,1.04*r,team),
        (10,1.04*r,team), (10,.97*r,tan), (length-2,.91*r,sand),
        (length-2,.98*r,brass), (length,.98*r,cream), (length,.8*r,brass),
        (length-.6,.74*r,black), (length-.6,0,black),
    ])
    for i in (-1,0,1):
        box(p, steel,x,y+i*.36*r,z+length-.18,r*1.28,.35,.42)
    for i in range(3):
        d = 10.8+i*1.95
        rod(p,brass,(x,y,z+d),(x,y,z+d+.7),r*1.015,1,8)
    for s in sides:
        box(p,tan,x+s*.47*r,y+.86*r,z+length*.52,.68,.65,length*.79)


def rack(p, index, x, y, z, size):
    box(p, iron,x,y+1.3*size,z,1.4*size,2.4*size,6)
    store = child(p, 'store'+str(index),x,y,z)
    rod(store, cream,(0,0,-5),(0,0,3),1.16)
    rod(store, rust,(0,0,3),(0,0,6),1.16,.11)
    box(store, tan,0,0,-4,3.8,.52,2.2)
    store.scale_uniform(size)
    store.offset = (x,y,z)
    child(p, 'port'+str(index),x,y,z+6*size)


def seraph():
    b = flight_deck(4,21,-14,6)
    for i,s in enumerate(sides,1):
        # Split forward-swept wings and gold canards.
        sweep(b,s,(3,5,-13,3),(11,5,-7,8),sand)
        sweep(b,s,(11,5,-7,8),(15,6,-1,10),team)
        sweep(b,s,(15,6,-1,10),(19,8,8,13),cream)
        sweep(b,s,(3,6,9,15),(9,6,6,8),tan)
        # The outboard prongs curve up and ahead of the missile rails.
        for x,y,z in [(15,7.2,3),(18,8.5,8)]:
            plate(b, tan, [(s*(x-1),y,z), (s*(x+1),y,z+2),
                           (s*(x+1.6),y+2,17), (s*x,y+2,16)], (0,.84,0))
            rod(b,lamp,(s*(x+.78),y+2.82,16.38),
                (s*(x+.54),y+2.26,16.38-(16.38-z)*.28),.4,.76,4)
        drive(b,s*6,6,-18,3.1,19)
        tail(b,s,5,8,-13)
        rack(b,i,s*11,3,1,1)
    export('zzz_votive_seraph', b,23,15,2,(0,6,0))


def eclipse():
    b = flight_deck(6,19,-10,7,olive)
    for s in sides:
        sweep(b,s,(4,6,-8,17),(13,6,-13,10),olive)
        sweep(b,s,(13,6,-13,10),(20,5,-10,3),sand)
        sweep(b,s,(20,5,-10,3),(24,5,-14,-1),team)
        sweep(b,s,(24,5,-14,-1),(30,6,-18,-10),olive)
        # Low, serrated resonators stay inside the flying wing's radar profile.
        for x,z in [(16,-10),(19,-9),(26,-15)]:
            plate(b,olive,[(s*(x-1.7),6.6,z+9), (s*(x+1.5),6.6,z+8),
                           (s*(x+1.8),6.6,z-5),(s*x,6.6,z-3)], (0,.88,0))
            rod(b,brass,(s*(x+1.8),7.05,z-5),(s*(x+1.5),7.05,z+8),.39,.44,4)
        # Shrouded rectangular exhausts cut into the wing.
        box(b, olive,s*9,7,-4,7,5,17,.8)
        box(b, lamp,s*9,7,-12.62,4,.86,.45)
        box(b, black,s*9,8,4.5,4,1.6,.75)
        plate(b,sand,[(s*6,9.46,-3), (s*12,9.46,-3),
                       (s*11,9.46,4.46), (s*8,9.46,4.46)], (0,.56,0))
        box(b, brass,s*9,9.84,-3.4,6,.67,1)
        for j in range(3):
            box(b, steel,s*9,9.6,-6-j*1.8,4,.45,.9)
    for i,x in enumerate((-3,0,3),1):
        bomb = child(b,'store'+str(i),x,2.4,0)
        rod(bomb, iron,(0,0,-4),(0,0,3),1.45)
        rod(bomb, rust,(0,0,3),(0,0,5),1.45,.51)
        child(b,'port'+str(i),x,1,0)
    export('zzz_votive_eclipse',b,33,13,2,(0,6,0))


def herald():
    b = flight_deck(5.5,20,-13,8)
    for i,s in enumerate(sides,1):
        sweep(b,s,(4,7,-10,11),(16,7,-13,4),sand)
        sweep(b,s,(16,7,-13,4),(20,8,-14,2),cream)
        sweep(b,s,(20,8,-14,2),(23,8,-15,-2),team)
        drive(b,s*9,9,-22,4.2,27)
        tail(b,s,8,12,-15)
        # Matched shoulder vanes straddle the heavy missile rails.
        for x in (16,21):
            plate(b,sand,[(s*x,8.1,0), (s*x,8.1,-13),
                           (s*x,12,-17), (s*x,12,-9)], (s*1.35,0,0))
            box(b,tan,s*(x+.7),12.1,-13.2,1.65,.74,8.6)
            box(b,lamp,s*(x+.7),12.5,-15.4,.65,.4,4.15)
        rack(b,i,s*15,4.3,4,1.53)
        rack(b,i+2,s*20,4.6,-2,1.53)
    export('zzz_votive_herald',b,27,19,2,(0,8,0))


def oracle():
    b = flight_deck(4.8,20,-18,6,cream,crest=False)
    for s in sides:
        sweep(b,s,(3,5,-8,7),(21,6,-10,3),cream)
        sweep(b,s,(21,6,-10,3),(26,6,-10,2),team)
        sweep(b,s,(26,6,-10,2),(29,6,-10,0),sand)
        drive(b,s*15,5,-13,3.6,21)
        sweep(b,s,(2,5,-19,-12),(11,5,-21,-17),sand)
        tail(b,s,9,6,-17)
    rod(b,brass,(0,8,-3),(0,14,-3),3,.77)
    dome = child(b,'dish',0,14,-3)
    for c,y,r,t in [(sand,-1,7,1.64),(tan,0,11.5,1),(black,1,11,1),(cream,2,11,.71)]:
        rod(dome,c,(0,y,0),(0,y+1,0),r,t,20)
    box(dome, lamp,0,1.5,10.9,5,.85,.59)
    # The dish turns as one wheel. Twelve bronze hour marks surround
    # a laid-down fork that points along the sweep direction of the sensor.
    rod(dome,team,(0,3,0),(0,3.38,0),7.5,.93,16)
    for i in range(12):
        a = i*pi/6
        rod(dome,tan,(7*cos(a),3.11,7*sin(a)),(10.5*cos(a),2.27,10.5*sin(a)),.58,.8,4)
    for s in sides:
        box(dome,tan,2.45*s,3.68,1.65,1.5,.75,7.55)
        box(dome,lamp,2.45*s,4.03,2.3,.59,.35,5.3)
        rod(dome,tan,(2.45*s,3.68,-2),(0,3.68,-4),.85,1,5)
    box(dome,tan,0,3.68,-5,1.65,.75,2.85)
    export('zzz_votive_oracle',b,30,18,2,(0,7,0))


def lift(p,i,x,z):
    bell_jet(p,i,x,3,z,5,12.3,6)


def hover(gunship):
    b = flight_deck(8 if gunship else 6,17,-17,11,crest=not gunship)
    for i,s in enumerate(sides,1):
        if gunship:
            box(b, sand,s*12,10,0,11,5,23,.88)
            for j in range(3):
                # A rank of organ pipes along each shoulder of the gunship.
                x = s*(8+j*2.7)
                box(b, cream,x,14-j,0,2.43,6,21,.86)
                mouth = 12 - j*1.74
                profile(b,x,17-j,0,[
                    (-12,0,None),(-12,1.25,black),(-11,1.25,tan),(-11,1.08,brass),
                    (mouth-1,1.1,brass),(mouth-1,1.27,tan),(mouth,1.27,tan),
                    (mouth,.88,tan),(mouth-.8,.77,black),(mouth-.8,0,black),
                ],steps=6)
                for z in (-6,2):
                    box(b, olive, x,17.5-j,z, 2.41,1.65,1.29,.87)
            lift(b,i,s*19,8)
            lift(b,i+2,s*19,-8)
            tail(b,s,6,13,-14)
            arch(b, s*11, 7.46, 11.55, 6.15, 6.5)
            box(b, lamp, s*11, 10, 11.56, 1.1, 3.47, .68)
        else:
            box(b, rust,s*10,10,4,14,5,9,.89)
            box(b, cream,s*10,13,4,9,2,7,.9)
            lift(b,i,s*16,4)
            box(b, tan,s*4,11,-14,2.2,5,12)
            fork(b,s*9,13,3,7)
            arch(b,s*9,7.6,8.6,5,5.67)
            box(b, lamp,s*9,10,8.62,1.06,2.8,.65)
    if gunship:
        shrine(b,14.33,-4.8,2.35)
        for s in sides:
            nozzle(b,s*4,10.4,-16,2.62)
    else:
        lift(b,3,0,-18)
    mount = child(b,'mount',0,7,8)
    rod(mount, brass,(0,-2,0),(0,2,0),4)
    pivot = child(mount,'pivot',0,-2.6,0)
    box(pivot,iron,0,0,0,8,4,6,.88)
    if gunship:
        for i,s in enumerate(sides,1):
            x = 2.3*s
            rod(pivot,sand,(x,0,1),(x,0,10),2)
            for z in (5,7,9):
                rod(pivot,tan,(x,0,z),(x,0,z+1),2.15)
            rod(pivot,iron,(x,0,10),(x,0,14),2.1,.85)
            rod(pivot,lamp,(x,0,14),(x,0,14.3),1.26)
            child(pivot,'port'+str(i),x,0,14.5)
        export('zzz_votive_judgement',b,27,20,2,(0,10,0))
    else:
        arm = child(pivot,'arm',0,0,2)
        box(arm,cream,0,0,3,5,3,8)
        for s in sides:
            box(arm,tan,s*2,0,8,1.5,3,5)
            box(arm,lamp,s*2,0,10.65,1.4,2,.48)
        child(arm,'nano',0,0,10.9)
        export('zzz_votive_archon',b,25,17,2,(0,10,0))


if __name__ == '__main__':
    hover(False)
    seraph()
    eclipse()
    hover(True)
    oracle()
    herald()
    sheet('wing')
