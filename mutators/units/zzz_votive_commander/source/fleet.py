"""Harbor's T2 trimarans, gun decks and deep hunter. Run python3 -B source/fleet.py."""
from votive import *
from navy import lancet
from regalia import arch, bell, fork, seal


def hull(length, width, bays, split_bow=False):
    b = lib.PieceMesh('base')
    z = length / 2
    w = width / 2
    # Four longitudinal chines. The raised prow narrows to a golden ram.
    for s in sides:
        for depth, a, h, e, color in (
            (-9, .51, 1, .84, iron), (1, .84, 8, .89, sand),
            (8, .89, 10, .91, tan), (10, .91, 12, .81, olive),
        ):
            def edge(y, factor):
                offset = .95 if y < 0 else 1
                return [(s*w*factor*k, y, z*t*offset) for k,t in
                        ((0,-.92),(.78,-.92),(1,-.72),(1,.48),(.68,.80),(0,1))]
            lo, hi = edge(depth, a), edge(h, e)
            for i in range(len(lo) - 1):
                p, q = lo[i:i+2]
                panel(b, color, [p, q, hi[i+1], hi[i]], (s*(q[2]-p[2]), 0, s*(p[0]-q[0])))
                for y, ring, normal in ((depth, lo, -1), (h, hi, 1)):
                    if y not in (-9, 12):  # Chines share their cross-sections.
                        continue
                    u, v, U, V = uv(color)
                    b.add_tri((0,y,0),ring[i],ring[i+1],(u,v),(U,v),(U,V),(0,normal,0))
        # Engine casings continue forward into plated outrigger blades.
        p = child(b, 'fin' + ('l' if s < 0 else 'r'), s*.79*w, 0, 0)
        tip = z if split_bow else z*.54
        fore = tip-4 if split_bow else .5*z
        rail = tip-9 if split_bow else .475*z
        shell(p, sand, [(-4,.15*w,-.76*z,tip-9),(5,.25*w,-.9*z,tip),(13,.19*w,-.84*z,fore)])
        shell(p, cream, [(13,.19*w,-.84*z,fore),(16,.14*w,-.8*z,rail)])
        if split_bow:
            shell(p,brass,[(9,.22*w,.5*z,tip),(18,.1*w,.5*z,tip-2)])
            shell(p,tan,[(18,.1*w,.5*z,tip-2),(20,.09*w,.62*z,tip-3)])
            box(p,lamp,0,20,.8*z,.09*w,.5,.24*z)
        rod(p, brass, (0,5,-.8*z),(0,5,-.95*z), .24*w)
        rod(p, black, (0,5,-.95*z),(0,5,-z), .20*w)
        rod(p, lamp, (0,5,-z),(0,5,-z-.5), .13*w)
        pitch = 1.18*z/bays
        for i in range(bays):
            a = -.74*z + pitch*(i+.5)
            box(p,team,0,16,a,.33*w,2,pitch-2,.85)
            box(p,tan,0,16,a+pitch/2,.37*w,2.5,1.4)
            # Projecting buttresses divide the armored nave into paired lights.
            box(p,olive,.2*s*w,8.5,a,.115*w,10,pitch-.6)
            for k in sides:
                lancet(p,.2575*s*w,4.1,a+k*pitch*.22,pitch*.4,8.8)
            box(p,brass,.23*s*w,9,a+pitch/2,2.6,14,1.7,.85)
            box(p,tan,.23*s*w,14,a+pitch/2,3.2,1.7,2)
            box(p,brass,.225*s*w,3.6,a,.08*w,1.25,pitch)
            # Gilded verses run along the sloping gunwales, upright on each beam.
            extent = pitch/2-1.6
            left = a+s*extent
            right = a-s*extent
            panel(p,prayer,[(s*.188*w,13.45,left),(s*.188*w,13.45,right),
                            (s*.151*w,15.75,right),(s*.151*w,15.75,left)],(s,0,0))
            # A raised, stepped spine divides individual deck plates.
            box(p,olive,0,17,a,.18*w,1.5,pitch*.64,.74)
            box(p,brass,0,17.8,a,.06*w,.7,pitch*.53)
        for i in range(3):
            box(b,rust,s*4,12,-.86*z+i*2.3,7,1.2,1.4)
        box(b,cream,3*s,12,.76*z,2,1,.18*z)
    box(b,tan,0,12,.68*z,8,1.5,2)
    child(b,'wake',0,0,-z)
    return b


def bridge(b, z, height, radar=False, flagship=False):
    # Tall lancet windows with stepped side buttresses.
    p = child(b, 'tower', 0, 12, z)
    h = height
    shell(p, sand, [(0,12,-12,12),(h*.6,9,-10,10),(h,8,-9,8)])
    for s in sides:
        for i in range(3):
            top = h*(1-.16*i)
            box(p,cream,s*(8+1.4*i),top/2,6-6*i,5,top,4,.63)
            box(p,tan,s*(8+1.4*i),top,6-6*i,3.5,2,3.6,.7)
            if not flagship:
                box(p,olive,s*(10+1.4*i),top*.51,6-6*i,1.8,top*.92,4.4)
                lancet(p,s*(10.9+1.4*i),top*.12,6-6*i,3.8,top*.8)
        box(p,lamp,s*5.5,h*.55,10,1.6,h*.59,2.8)
    # The bell badge on the armored forepeak is visible between gun decks.
    box(p,olive,0,h*.49,10,9,h*.95,4)
    seal(p,0,h*.52,12,min(h*.89,8.5))
    arch(p,0,0,12.2,11,h+1)
    shell(p,tan,[(h,9,-10,9),(h+2,11,-11,11)])
    shell(p,black,[(h+2,11,-11,11),(h+6,11,-11,11)])
    shell(p,cream,[(h+6,12,-12,12),(h+9,9,-10,9)])
    for s in sides:
        box(p,lamp,s*4,h+4,11,7.2,2,.5)
        box(p,lamp,s*11,h+4,0,.5,2,15)
        for offset in (-5,0,5):
            box(p,brass,s*11,h+4,offset,.9,4,.85)
        box(p,brass,s*4,h+4,11,1,4,.9)
        box(p,lamp,s*4,h+4,-11,7.2,2,.5)
        # Organ-like flues of the foundry furnace rise against the aft wall.
        for i in range(3):
            top = h+1-2*i
            x = s*(1.6+2.8*i)
            box(p,brass,x,top*.5,-11,2.2,top,4)
            box(p,tan,x,top-1,-11,2.5,1,4.6)
            box(p,rust,x,top-2.2,-13,1.4,.8,.6)
    if radar:
        # The entire crown spins with the flak ship's acquisition radar.
        rod(p,brass,(0,h+9,0),(0,h+15,0),4)
        dish = child(p,'radar',0,h+15,0)
        box(dish,team,0,1,0,31,4,5)
        for s in sides:
            rod(dish,brass,(0,0,0),(s*15,4,0),1.3,1,5)
            fork(dish,s*12,2,0,9)
            fork(dish,s*6,2,0,12)
        fork(dish,0,2,0,16)
    elif flagship:
        # The six chapels share a nave. Flying braces run outboard to the fins.
        for s in sides:
            x = s*11
            box(p,brass,x,h+20,0,4,27,6)
            box(p,cream,x,h+30,0,5,11,7,.77)
            box(p,tan,x,h+36,0,5,3,7)
            box(p,olive,x,h+23,3,3.5,24,1.4)
            box(p,lamp,x,h+24,3.8,1.2,21,.55)
            box(p,rust,x,h+18,-4,4,18,2)
            for i in range(3):
                a = -12+11*i
                top = h+7-5*i
                x = s*(15+1.5*i)
                box(p,sand,x,top/2,a,11,top,10.8,.75)
                box(p,cream,x,top,a,10,3,10)
                box(p,tan,x,top+2,a,10,2,10)
                rod(p,olive,(x,top+3,a),(x,top+13,a),5,.22,6)
                rod(p,tan,(x,top+12,a),(x,top+16,a),1.3,.39,5)
                box(p,olive,x+s*4.8,top*.5,a,2,top*.85,8.5)
                lancet(p,x+s*5.8,top*.1,a,7.5,top*.78)
                rod(p,tan,(x,top-1,a-4),(s*26,3,a-4),1.5,.75,5)
                rod(p,cream,(x,top-6,a+4),(s*25,4,a+4),1.25,.7,5)
        # Keep the front of the bell open throughout its recoil-triggered swing.
        arch(p,0,h+8,-3.5,24,31)
        box(p,tan,0,h+31,0,23,3,4)
        striker = child(p,'bell',0,h+30,0)
        bell(striker,0,-14.1,0,8.8)
    else:
        for s in sides:
            box(p,olive,s*6,h+17,0,3.6,18,5,.69)
            box(p,tan,s*6,h+25,0,3.6,4,5)
            box(p,lamp,s*6,h+16,2.3,1.2,14,.8)
            box(p,rust,s*6,h+16,-3,3,14,2)
        arch(p,0,h+9,0,14,19)
        box(p,brass,0,h+21,0,12,1.2,2)
        bell(p,0,h+13,0,4.8)


def gun(b, index, z, aa=False, missiles=False):
    # The aft battery is built facing the stern to keep the silhouette readable.
    sign = 1 if index == 1 else -1
    w = 9 if aa else 13
    rod(b,brass,(0,12,z),(0,17,z),w, .84, 12)
    turret = child(b,'turret'+str(index),0,22,z)
    shell(turret,sand,[(-5,w,-9,9),(2,w,-9,9),(7,.8*w,-8,8)])
    box(turret,team,0,7,0,w,1,10)
    for s in sides:
        box(turret,tan,s*.82*w,6,0,2,3,12)
        rod(turret,brass,(s*w,1,0),(s*(w+2),1,0),4)
        rod(turret,lamp,(s*(w+2),1,0),(s*(w+2.5),1,0),2.3)
    pivot = child(turret,'rack'+str(index),0,0,sign*7)
    if missiles:
        for s in sides:
            box(pivot,sand,s*7,2,6,13,20,21,.9)
            box(pivot,tan,s*7,2,17,12,19,2)
            box(pivot,iron,s*7,2,18,10,17,1)
            # Two organ banks, with their arched cowls fixed to the elevating rack.
            arch(pivot,s*7,-7,18,11,22)
            box(pivot,olive,s*13,2,8,2.1,17,12)
            for a in (4,8,12):
                lancet(pivot,14.05*s,-5,a,3.7,14,rust)
            box(pivot,cream,s*7,12,6,9,4,19,.75)
            box(pivot,team,s*7,14,6,5,.85,12)
            for i in range(3):
                y = -3+i*5
                rod(pivot,black,(s*7,y,18),(s*7,y,20),2.5)
                rod(pivot,rust,(s*7,y,20),(s*7,y,22),2.1,.3)
                child(pivot,'flare1_'+str(1+i+(3 if s>0 else 0)),s*7,y,23)
        return
    length = 17 if aa else 25
    for j in range(2 if aa else 3):
        x = 8*j-4 if aa else (j-1)*6
        tube = child(pivot,'tube%d_%d'%(index,j+1),x,0,0)
        rod(tube,steel,(0,0,0),(0,0,sign*length),2.2,.8)
        rod(tube,cream,(0,0,0),(0,0,sign*length*.5),3,.84)
        rod(tube,brass,(0,0,sign*(length-5)),(0,0,sign*(length-1)),2.25,1.4)
        rod(tube,tan,(0,0,sign*(length-1)),(0,0,sign*length),3.16)
        rod(tube,black,(0,0,sign*length),(0,0,sign*(length+.5)),1.8)
        child(tube,'flare%d_%d'%(index,j+1),0,0,sign*(length+1))


def bishop():
    b = hull(80,36,3,True)
    bridge(b,-19,8)
    rod(b,brass,(0,12,13),(0,17,13),11,.84)
    crane = child(b,'crane',0,17,13)
    box(crane,sand,0,8,0,16,16,16,.72)
    jib = child(crane,'jib',0,14,0)
    for s in sides:
        rod(jib,tan,(0,0,0),(s*10,0,0),5)
        box(jib,rust,s*6,0,13,5,6,38)
        rod(jib,cream,(s*6,0,-5),(s*6,12,10),1.7)
        rod(jib,steel,(s*6,12,10),(s*6,2,31),1.2)
        box(jib,team,s*6,0,25,6,7,10)
        rod(jib,iron,(s*6,0,32),(s*6,-8,32),1.3)
        # The twin gantries carry the fork tips and a central casting bell.
        box(jib,brass,s*6,0,32,6,6,4)
        box(jib,lamp,s*6,0,34,3,3,1)
        rod(jib,brass,(s*6,11,10),(s*6,3,10),.9,1,5)
        box(crane,olive,s*7,6,0,2.5,11,12)
        for a in (-3,3):
            lancet(crane,s*8.25,1,a,5,9,rust)
    arch(jib,0,1,10,13,13)
    box(jib,brass,0,-8,32,16,2,6)
    bell(jib,0,-13,32,3.75)
    rod(jib,lamp,(0,-13,32),(0,-14,32),3)
    child(jib,'nano',0,-14,32)
    return b


def knell():
    b = lib.PieceMesh('base')
    rod(b,sand,(0,0,-31),(0,0,19),4,2.6,12)
    oval(b,cream,0,0,19,10.4,10.4,17,12)
    rod(b,tan,(0,0,18),(0,0,21),11,1,12)
    shell(b,olive,[(4,6,-14,14),(13,4,-9,9),(17,3,-5,6)])
    box(b,team,0,17,0,6,1,10)
    box(b,lamp,0,14,8,6,2,2)
    # Recess the forward hydrophone behind a bronze bell with swept side vanes.
    box(b,olive,0,0,34,12,11,5)
    seal(b,0,0,36.5,9)
    for z in (-3,2):
        box(b,tan,0,17.5,z,6.5,.8,.9)
    for s in sides:
        x = s*13
        rod(b,sand,(0,0,9),(x,0,-7),7)
        rod(b,cream,(x,0,-24),(x,0,16),5,.85)
        rod(b,team,(x,0,-15),(x,0,9),5.5)
        rod(b,tan,(x,0,16),(x,0,27),4.5,.35)
        rod(b,brass,(x,0,-23),(x,0,-27),5.2)
        rod(b,black,(x,0,-27),(x,0,-27.6),4.6)
        rod(b,lamp,(x,0,-27.6),(x,0,-28),2.7)
        rod(b,olive,(x,2,-18),(x,11,-25),3.4,.68,5)
        rod(b,tan,(x,4,-15),(x,12,-24),1.4,.71,5)
        # Twin acoustic horns sweep forward like the tips of a fork.
        rod(b,olive,(x,0,17),(s*11,0,31),3.3,.57)
        rod(b,lamp,(s*11,0,31),(s*11,0,33),1.75,.47)
        rod(b,tan,(s*4,6,25),(s*10,1,30),1.2,.7,5)
        for z in (-12,-4,4):
            rod(b,brass,(x,0,z),(x,0,z+1.4),5.85)
        box(b,sand,s*4.5,10,0,2,11,17)
        for z in (-6,-2,2,6):
            lancet(b,s*5.5,6,z,3.3,9)
        rod(b,cream,(s*5,11,-8),(x,5,-11),1.2,1.5,5)
        rod(b,cream,(s*5,11,5),(x,5,3),1.2,1.5,5)
        rod(b,olive,(0,0,-21),(s*10,0,-32),3,.3)
    screw = child(b,'screw',0,0,-32)
    rod(screw,iron,(0,0,1),(0,0,-3),3,.4)
    for s in sides:
        box(screw,tan,s*4,0,0,8,2,1)
        box(screw,tan,0,s*4,0,2,8,1)
    child(b,'wake',0,0,-36)
    turret = child(b,'turret1',0,-9,17)
    rod(turret,brass,(0,3,0),(0,-3,0),5)
    rack = child(turret,'rack1',0,-3,0)
    for i,s in enumerate(sides,1):
        tube = child(rack,'tube1_'+str(i),s*3,0,0)
        rod(tube,iron,(0,0,-6),(0,0,9),2.6)
        rod(tube,tan,(0,0,9),(0,0,11),2.8)
        rod(tube,black,(0,0,11),(0,0,11.5),2.4)
        child(tube,'flare1_'+str(i),0,0,12)
    return b


if __name__ == '__main__':
    export('zzz_votive_bishop',bishop(),48,53,2,(0,11,0))
    b = hull(142,54,5)
    bridge(b,0,26,flagship=True)
    shell(b,sand,[(-6,13,44,66),(5,23,37,73),(12,23,36,73)],.64)
    shell(b,tan,[(10,23.4,36,73.5),(12,23.4,36,73.5)],.64)
    shell(b,cream,[(12,23,43,73),(16,19,46,70)],.67)
    for s in sides:
        box(b,sand,12*s,16,56,8,2,16,.8)
        for i in range(3):
            box(b,tan,12*s,17,51+4*i,7,1,2)
        box(b,lamp,8*s,7,73,5,2,1)
        rod(b,brass,(s*19,13,49),(s*10,13,72),1.9,.7,5)
    box(b,olive,0,8,73,11,14,4)
    seal(b,0,8,75,10)
    arch(b,0,1,74.5,13,16)
    gun(b,1,37)
    gun(b,2,-37)
    export('zzz_votive_cathedral',b,79,85,2,(0,15,0))
    b = hull(108,44,4,True)
    bridge(b,-24,13)
    gun(b,1,16,missiles=True)
    export('zzz_votive_dirge',b,61,53,2,(0,12,0))
    export('zzz_votive_knell',knell(),40,34,2,(0,0,0))
    b = hull(94,38,4)
    bridge(b,0,10,radar=True)
    gun(b,1,23,aa=True)
    gun(b,2,-23,aa=True)
    export('zzz_votive_sanctum',b,55,48,2,(0,12,0))
    sheet('fleet')
