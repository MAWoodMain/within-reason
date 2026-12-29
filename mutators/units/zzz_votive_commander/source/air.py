"""The Order of the Last Toll aviation. +Z forward. Run python3 -B air.py to rebuild."""
from votive import *
from regalia import arch, bell, seal


def plate(p, paint, face, depth):
    """Extrude a wing or swept tail fin from its four corners."""
    back = [tuple(a + b for a, b in zip(v, depth)) for v in face]
    faces = [face, back]
    for i, v in enumerate(face):
        faces.append([v, face[i-1], back[i-1], back[i]])
    p.add_convex_polyhedron([(f, uv(paint)) for f in faces])


def visor(p, w, y, z, paint=cream):
    """A pressurized helm with wraparound welding glass and an armored brow."""
    shell(p, brass, [(y-2,w,z-9,z+.8), (y,w+.2,z-9,z+1)])
    shell(p, black, [(y,w,z-9,z+.8), (y+2,w-.25,z-8,z+.1)])
    shell(p, paint, [(y+1.8,w+.35,z-8.4,z+.65), (y+3,w-.12,z-8,z-.4),
                     (y+3.95,w*.48,z-6.8,z-2.2)], .38)
    box(p, tan, 0,y+3.89,z-4.5, .8,.58,5.5,.8)
    for s in sides:
        # Flared eye slit, cowl cheek and external bronze pressure pipe.
        plate(p, lamp, [(s*.21,y+.45,z+.72), (s*.77*w,y+.68,z+.72),
                        (s*.76*w,y+1.55,z+.42), (s*.23,y+1.31,z+.42)], (0,0,.18))
        box(p, glass, s*(w-.12),y+.92,z-3.5, .36,1.1,4.8)
        rod(p, tan, (s*.2,y+1.58,z+.64), (s*w,y+1.97,z+.45), .24,1.6,4)
        rod(p, brass, (s*(w-.25),y,z-1), (s*(w+.5),y+2.5,z-5.7), .48,.75,5)
        rod(p, tan, (s*w,y+1.55,z-6), (s*(w+.65),y+1.55,z-6), 1.24,.74,8)


def prow(p, y, z, w):
    """Forward pressure bulkhead sealed with Saint Vesper's bell."""
    shell(p, brass, [(y-.68*w,.24*w,z-2,z), (y-.29*w,.64*w,z-2,z),
                     (y+.48*w,.74*w,z-2,z)])
    box(p, olive, 0,y+.02*w,z, 1.08*w,.94*w,.33,1.12)
    seal(p, 0,y,z+.16,.86*w)


def tail(p, s, x, y, z):
    # Forked rudder. The throat between the tines stays open in silhouette.
    x *= s
    plate(p, sand, [(x,y,z+5), (x,y,z-3), (x+s,y+4,z-6),
                    (x+s,y+4,z+.7)], (s*1.1,0,0))
    for d in (-4.9,-.5):
        plate(p, tan, [(x+s,y+3.7,z+d+1.2), (x+s,y+3.7,z+d-1),
                       (x+s*1.7,y+6.4,z+d-3), (x+s*1.7,y+6.4,z+d-1)], (s*1.1,0,0))
        box(p, lamp, x+s*2.23,y+6.4,z+d-2, 1.22,.43,1.95)
    rod(p, brass, (x+s*.95,y+.13,z+4), (x+s*1.95,y+3.82,z+.45), .51,.7,4)


def profile(p, x, y, z, rings, vertical=False, steps=10):
    """One continuous skin for a jet, including its recessed throat and turbine hub.

    Stations give axial distance, radius and the material of the incoming strip.
    Avoid hidden caps where the sections meet.
    """
    for j in range(steps):
        a,b = j*2*pi/steps,(j+1)*2*pi/steps
        for (d,r,_),(D,R,c) in zip(rings,rings[1:]):
            pts = []
            for t,u,v in [(a,d,r),(b,d,r),(b,D,R),(a,D,R)]:
                h,k = v*cos(t),v*sin(t)
                pts.append((x+h,y+u,z-k) if vertical else (x+h,y+k,z+u))
            panel(p,c,pts,None)


def nozzle(p, x, y, z, r):
    profile(p,x,y,z,[
        (-3.6,0,None),(-3,.34*r,brass),(-2.82,.65*r,lamp),
        (-3.55,.8*r,black),(-3.55,.91*r,tan),(-2,.97*r,iron),
        (-1.65,1.05*r,tan),(-1.25,1.05*r,brass),(0,r,steel),(0,0,iron),
    ],steps=8)


def bell_jet(p, i, x, y, z, r, height, blades):
    """A cast bronze sound bow under a caged fan. The impeller spins independently."""
    rings = [
        (0,0,None),(.1,.16,brass),(.12,.67,lamp),(.04,.85,black),
        (.04,1,tan),(.105,1,tan),(.16,.82,brass),(.40,.64,olive),
        (.42,.71,tan),(.49,.69,brass),(.52,.65,black),(.77,1,sand),
        (.91,1,team),(.93,1.05,brass),(1,1.05,tan),(1,.86,tan),(.95,.8,black),(.95,0,black),
    ]
    profile(p,x,y,z,[(d*height,w*r,c) for d,w,c in rings],vertical=True)
    for j in range(5):
        a = 2*pi*j/5
        rod(p, brass, (x+.64*r*cos(a),y+.45*height,z+.64*r*sin(a)),
            (x+r*cos(a),y+.83*height,z+r*sin(a)), .36,1.48,4)
    fan = child(p,'fan'+str(i),x,y+height,z)
    for j in range(blades):
        a = j*2*pi/blades
        face = [(r*(u*cos(a)-v*sin(a)),0,r*(u*sin(a)+v*cos(a)))
                for u,v in ((.12,-.08),(.78,.03),(.73,.29),(.14,.14))]
        plate(fan,steel,face,(0,.38,0))
    rod(fan, lamp, (0,0,0), (0,1,0), .3*r,.6)


def shrine(p, y, z, r):
    """The aircrew's shift bell hangs clear of the fuselage inside a pointed rib."""
    bell(p,0,y+.79*r,z,r)
    arch(p,0,y-.3*r,z,3*r,3.01*r)


def swift():
    b = lib.PieceMesh('base')
    shell(b, olive, [(1.4, 2, -9, 12), (4, 4, -11, 15), (6.4, 3, -9, 12)])
    shell(b, sand, [(5, 3.9, -11, 15), (7.1, 2.7, -10, 10)])
    visor(b, 2.6, 6.8, 10)
    prow(b, 4.2, 15, 3.9)
    for i, s in enumerate(sides, 1):
        # Broad delta armor with raked gilded leading edges.
        for x, X, color in [(3, 9, sand), (9, 12, team), (12, 15, cream), (15, 16, tan)]:
            def section(t, forward):
                return (s*t, 3+.09*t, 13-1.24*t if forward else -9-.08*t)
            plate(b, color, [section(x, 1), section(X, 1), section(X, 0), section(x, 0)],
                  (0, 1.6, 0))
        rod(b, tan, (s*3, 4, 9.35), (s*16, 5.25, -6.8), .54, .64)
        x = s*5
        rod(b, sand, (x, 5, -11), (x, 5, 4), 3, .81)
        rod(b, tan, (x, 5, 4), (x, 5, 5), 2.5)
        rod(b, black, (x, 5, 5), (x, 5, 5.2), 1.92)
        for k in range(3):
            box(b, steel, x, 4+k, 5.25, 2.8, .33, .33)
        rod(b, team, (x, 5, -7), (x, 5, -3), 3)
        nozzle(b,x,5,-11,3)
        for z in (-9.5,-2,0):
            rod(b, brass, (x,5,z),(x,5,z+.65), 3.08 if z<0 else 2.82)
        # Reverse-swept ear at the wing tip.
        plate(b, olive, [(s*14,6,-10),(s*16,6,-13),(s*17,6,-8),(s*15,6,-4)], (0,.8,0))
        rod(b,tan,(s*16,6.5,-13),(s*17,6.5,-8),.52,1,4)
        tail(b, s, 4.4, 7, -11)
        box(b, iron, s*10, 3, -2, 1.3, 2.6, 5)
        m = child(b, 'rocket'+str(i), s*10, 1.65, -2)
        rod(m, cream, (0, 0, -5), (0, 0, 3), 1.04)
        rod(m, rust, (0, 0, 3), (0, 0, 6), 1.04, .16)
        box(m, iron, 0, 0, -4, 3.2, .58, 2.5)
        child(b, 'flare'+str(i), s*10, 1.65, 4)
    export('zzz_votive_swift', b, 20, 13, center=(0, 5.5, 0))


def vesper():
    b = lib.PieceMesh('base')
    shell(b, olive, [(3, 4, -11, 6), (7, 7.4, -12, 12), (10, 6.9, -12, 13)])
    shell(b, tan, [(9, 7.4, -12, 13), (10, 7.4, -12, 13)])
    shell(b, sand, [(10, 7.4, -12, 13), (13, 5.5, -11, 9)])
    visor(b, 4.5, 12, 12)
    box(b, team, 0, 13, -4.2, 8, .9, 11, .9)
    prow(b, 9.7, 13.25, 4.8)
    shrine(b, 13.42, -5, 2.2)
    turret = child(b, 'turret', 0, 5.3, 9.7)
    rod(turret, brass, (0, -1, 0), (0, 2, 0), 3.5)
    pivot = child(turret, 'pivot', 0, -2.1, 0)
    box(pivot, iron, 0, 0, 0, 6.5, 3.5, 4, .88)
    for i, s in enumerate(sides, 1):
        box(b, iron, s*9, 8.5, -1, 7, 4, 13)
        for k in range(3):
            box(b, cream if k == 0 else sand, s*(7+k), 12-k*.9, -1, 3, 2, 14.5, .88)
            box(b, rust, s*(7+k), 12-k*.9, 6.15, 2, 1.6, 1)
        bell_jet(b, i, s*15, 1, -1, 6.2, 14.15, 8)
        tail(b, s, 4.2, 11, -11)
        nozzle(b,s*3.5,7,-11,2.7)
        barrel = child(pivot, 'barrel'+str(i), s*1.65, 0, 1)
        rod(barrel, tan, (0, 0, 0), (0, 0, 4), 1.24, .86)
        rod(barrel, iron, (0, 0, 4), (0, 0, 8), .88)
        rod(barrel, brass, (0, 0, 7), (0, 0, 9), 1.16)
        rod(barrel, black, (0, 0, 9), (0, 0, 9.2), .78)
        child(barrel, 'flare'+str(i), 0, 0, 9.3)
    export('zzz_votive_vesper', b, 23, 18)


if __name__ == '__main__':
    swift()
    vesper()
    sheet('air')
