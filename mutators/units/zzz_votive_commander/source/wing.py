"""The Aerie. Advanced airframes, with matching underwing racks and belly mounts."""
from votive import *
from air import plate, visor, tail


def flight_deck(w, z, rear, h, paint=sand):
    hull = lib.PieceMesh('base')
    shell(hull, olive, [(h-4,w*.68,rear+1,z-5),(h,w,rear,z)])
    shell(hull, paint, [(h,w,rear,z),(h+2,w*.87,rear,z-3),(h+3,w*.52,rear+2,z-6)])
    visor(hull, min(w*.7,4), h+2, z-3)
    box(hull, team, 0,h+3,-5, 1.3*w,.6,12,.92)
    for side in sides:
        box(hull, tan, side*1.7,h+3.43,-3, .85,.45,5)
        rod(hull, tan, (side*1.7,h+3.43,-5), (0,h+3.43,-7), .54)
    box(hull, tan, 0,h+3.43,-8,.9,.52,3)
    return hull


def sweep(p, s, a, b, paint):
    # Stations describe half-span, elevation, trailing edge and leading edge.
    x,y,z,Z = a
    u,v,t,T = b
    plate(p, paint, [(s*x,y,z),(s*u,v,t),(s*u,v,T),(s*x,y,Z)], (0,1.65,0))
    rod(p, brass, (s*x,y+.7,Z),(s*u,v+.7,T),.77,.91,6)


def drive(p, x, y, z, r, length):
    for color,a,b,R,t in [
        (lamp,-.2,0,.62,1), (iron,0,2,.84,1.14), (tan,2,3,1,1),
        (sand,3,length,1,.9), (team,6,10,1.03,.97),
        (cream,length-2,length,.98,1), (black,length,length+.33,.78,1),
    ]:
        rod(p, color,(x,y,z+a),(x,y,z+b),r*R,t,10)
    for i in (-1,0,1):
        box(p, steel,x,y+i*.36*r,z+length+.4,r,.35,.3)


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
        drive(b,s*6,6,-18,3.1,19)
        tail(b,s,5,8,-13)
        rack(b,i,s*11,3,1,1)
    export('zzz_votive_seraph', b,23,15,2,(0,6,0))


def eclipse():
    b = flight_deck(6,19,-10,7,olive)
    for i,s in enumerate(sides,1):
        sweep(b,s,(4,6,-8,17),(13,6,-13,10),olive)
        sweep(b,s,(13,6,-13,10),(20,5,-10,3),sand)
        sweep(b,s,(20,5,-10,3),(24,5,-14,-1),team)
        sweep(b,s,(24,5,-14,-1),(30,6,-18,-10),olive)
        # Shrouded rectangular exhausts cut into the wing.
        box(b, olive,s*9,7,-4,7,5,17,.8)
        box(b, lamp,s*9,7,-12.62,4,.86,.45)
        box(b, black,s*9,8,4.5,4,1.6,.75)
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
        box(b, tan,s*9,13.2,0,2,.75,9)
        rack(b,i,s*15,4.3,4,1.53)
        rack(b,i+2,s*20,4.6,-2,1.53)
    export('zzz_votive_herald',b,27,19,2,(0,8,0))


def oracle():
    b = flight_deck(4.8,20,-18,6,cream)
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
    box(dome, team,0,3.2,0,12,.65,3)
    box(dome, tan,0,3.2,3,7,.65,2)
    export('zzz_votive_oracle',b,30,18,2,(0,7,0))


def lift(p,i,x,z):
    for paint,y0,y1,w,t in [(lamp,3,4,3,1),(tan,4,5,5,1),(olive,5,9,5,.72),
                             (sand,9,14,3.6,1.4),(team,14,15,5,1),(black,15,15.2,4.3,1)]:
        rod(p,paint,(x,y0,z),(x,y1,z),w,t,12)
    fan = child(p,'fan'+str(i),x,15.3,z)
    for j in range(6):
        a = j*pi/3
        rod(fan,steel,(0,0,0),(3.9*cos(a),0,3.9*sin(a)),1,.49,4)
    rod(fan,tan,(0,0,0),(0,1.2,0),1.3,.65)


def hover(gunship):
    b = flight_deck(8 if gunship else 6,17,-17,11)
    for i,s in enumerate(sides,1):
        if gunship:
            box(b, sand,s*12,10,0,11,5,23,.88)
            for j in range(3):
                box(b, cream,s*(8+j*2.7),14-j,0,2,6,21)
                box(b, tan,s*(8+j*2.7),17-j,0,2.2,.6,21)
            lift(b,i,s*19,8)
            lift(b,i+2,s*19,-8)
            tail(b,s,6,13,-14)
        else:
            box(b, rust,s*10,10,4,14,5,9,.89)
            box(b, cream,s*10,13,4,9,2,7,.9)
            lift(b,i,s*16,4)
            box(b, tan,s*4,11,-14,2.2,5,12)
    if not gunship:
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
