"""The Order of the Last Toll aviation. +Z forward. Run python3 -B air.py to rebuild."""
from votive import *


def plate(p, paint, face, depth):
    """Extrude a wing or swept tail fin from its four corners."""
    back = [tuple(a + b for a, b in zip(v, depth)) for v in face]
    faces = [face, back]
    for i, v in enumerate(face):
        faces.append([v, face[i-1], back[i-1], back[i]])
    p.add_convex_polyhedron([(f, uv(paint)) for f in faces])


def visor(p, w, y, z):
    shell(p, brass, [(y-2, w, z-9, z+0.4), (y, w, z-9, z+0.5)])
    shell(p, black, [(y, w, z-9, z+0.5), (y+1.7, w-.4, z-9, z)])
    box(p, lamp, 0, y+.8, z+.34, w*1.45, .78, .7)
    shell(p, cream, [(y+1.6, w+.2, z-9, z+.6), (y+3.5, w-.9, z-8, z-1)])
    box(p, tan, 0, y+3.5, z-5, .76, .3, 6)


def tail(p, s, x, y, z):
    # Paired aerials. Each is a half of the Order insignia.
    plate(p, sand, [(s*x, y, z+5), (s*x, y, z-2), (s*(x+1), y+6, z-4),
                    (s*(x+1), y+6, z-1)], (s*.84, 0, 0))
    box(p, tan, s*(x+1.42), y+6, z-2.5, 1.1, .64, 3.4)
    box(p, rust, s*(x+1.42), y+5.3, z-2, 1.22, .84, 3.7)


def swift():
    b = lib.PieceMesh('base')
    shell(b, olive, [(1.4, 2, -9, 12), (4, 4, -11, 15), (6.4, 3, -9, 12)])
    shell(b, sand, [(5, 3.9, -11, 15), (7.1, 2.7, -10, 10)])
    visor(b, 2.6, 6.8, 10)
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
        rod(b, brass, (x, 5, -10), (x, 5, -12), 3.1, .86)
        rod(b, black, (x, 5, -12), (x, 5, -14), 2.7, .85)
        rod(b, lamp, (x, 5, -14), (x, 5, -14.2), 1.8)
        tail(b, s, 4.4, 7, -11)
        box(b, iron, s*10, 3, -2, 1.3, 2.6, 5)
        m = child(b, 'rocket'+str(i), s*10, 1.65, -2)
        rod(m, cream, (0, 0, -5), (0, 0, 3), 1.04)
        rod(m, rust, (0, 0, 3), (0, 0, 6), 1.04, .16)
        box(m, iron, 0, 0, -4, 3.2, .58, 2.5)
        child(b, 'flare'+str(i), s*10, 1.65, 4)
    export('zzz_votive_swift', b, 20, 13, center=(0, 5.5, 0))


def bell_jet(p, i, x):
    # Flaring bell-shaped exhausts and counterrotating impellers.
    for paint, y0, y1, r0, r1 in [
        (lamp, 1, 2, 4.4, 4.4), (tan, 1.5, 2.4, 6.2, 6.2),
        (olive, 2.4, 6.5, 6.2, 4.2), (brass, 6.5, 7.6, 4.4, 4.5),
        (sand, 7.6, 12, 4.5, 6), (team, 12, 14.5, 6, 6),
        (tan, 14.5, 15, 6.1, 6.1), (black, 15, 15.1, 5, 5),
    ]:
        rod(p, paint, (x, y0, -1), (x, y1, -1), r0, r1/r0, 12)
    fan = child(p, 'fan'+str(i), x, 15.15, -1)
    for j in range(8):
        a = j*pi/4
        rod(fan, steel, (0, 0, 0), (4.4*cos(a), 0, 4.4*sin(a)), .88, .52, 4)
    rod(fan, lamp, (0, 0, 0), (0, .95, 0), 1.6, .65)


def vesper():
    b = lib.PieceMesh('base')
    shell(b, olive, [(3, 4, -11, 6), (7, 7.4, -12, 12), (10, 6.9, -12, 13)])
    shell(b, tan, [(9, 7.4, -12, 13), (10, 7.4, -12, 13)])
    shell(b, sand, [(10, 7.4, -12, 13), (13, 5.5, -11, 9)])
    visor(b, 4.5, 12, 12)
    box(b, team, 0, 13, -4.2, 8, .9, 11, .9)
    box(b, tan, 0, 13.55, -3, 4.84, .42, 1)
    box(b, tan, 0, 13.55, -6, 1, .42, 6)
    turret = child(b, 'turret', 0, 5.3, 9.7)
    rod(turret, brass, (0, -1, 0), (0, 2, 0), 3.5)
    pivot = child(turret, 'pivot', 0, -2.1, 0)
    box(pivot, iron, 0, 0, 0, 6.5, 3.5, 4, .88)
    for i, s in enumerate(sides, 1):
        box(b, tan, s*1.92, 13.55, -.9, 1, .42, 4.5)
        box(b, iron, s*9, 8.5, -1, 7, 4, 13)
        for k in range(3):
            box(b, cream if k == 0 else sand, s*(7+k), 12-k*.9, -1, 3, 2, 14.5, .88)
            box(b, rust, s*(7+k), 12-k*.9, 6.15, 2, 1.6, 1)
        bell_jet(b, i, s*15)
        tail(b, s, 4.2, 11, -11)
        rod(b, brass, (s*3.5, 7, -10), (s*3.5, 7, -14), 2.7, .75)
        rod(b, lamp, (s*3.5, 7, -14), (s*3.5, 7, -14.2), 1.55)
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
