"""Run python3 -B source/support.py to rebuild the Arsenal's field support section."""
from votive import (
    black, box, brass, child, cos, cream, export, iron, lamp, lib, olive, oval,
    pi, rod, rust, sand, sheet, shell, sides, sin, steel, tan, team, uv,
)
from armor import prow, road_wheels
from regalia import arch, bell, fork


def chassis(amphibious=False):
    hull = lib.PieceMesh('base')
    w, d = (11, 18) if amphibious else (8, 15)
    axles = [-12, -6, 0, 6, 12] if amphibious else [-10, 0, 10]
    road_wheels(hull, axles, w, 2.85 if amphibious else 4.3, .69 if amphibious else None)
    shell(hull, iron, [(3, w-2, -d+2, d-3), (7, w, -d, d)])
    shell(hull, sand, [(7, w, -d, d), (10, w+1, -d, d), (12, w-1, -d+1, d-3)])
    for s in sides:
        x = w*s
        box(hull, tan, x, 9.6, 0, 5.6, 1.5, 2*d-1, .95)
        for z in (-d*.61, 0, d*.61):
            box(hull, team if z == 0 else olive, x, 11.3, z, 6.5, 2.6, d*.6, .89)
            # Three hinged armor covers spanning the running gear.
            box(hull, cream if z else team, x+2.4*s, 10.3, z, 2.2, 3.2, d*.51, .72)
            box(hull, brass, x+3.43*s, 10, z, .47, 2.7, d*.31)
            box(hull, black, x+3.68*s, 10, z, .17, 1.2, d*.24)
        rod(hull, brass, (x*.62, 8, d-2), (x*.62, 8, d+.4), 2)
        rod(hull, lamp, (x*.62, 8, d+.4), (x*.62, 8, d+.6), 1.42)
        rod(hull, iron, (x*.62, 8, -d+2), (x*.62, 8, -d-1), 2.5, .79)
        rod(hull, rust, (x*.62, 8, -d-1), (x*.62, 8, -d-1.2), 1.3)
        for z in (-d+2, -d+4, -d+6):
            box(hull, steel, x, 12.7, z, 4, .45, .85)
    prow(hull, 8.2, d+.15, 5.3 if amphibious else 4.3)
    for y in (7, 9, 11):
        box(hull, black, 0, y, -d, w*.71, 1.53, 1)
        box(hull, brass, 0, y+.5, -d-.53, w*.81, .5, .6)
    if not amphibious:
        shell(hull, cream, [(11, 7, 0, 14), (14, 6, 1, 11)])
        shell(hull, black, [(14, 6, 1, 11), (16, 5, 2, 10)])
        box(hull, lamp, 0, 15, 10.6, 8, 1.1, .6)
        shell(hull, sand, [(16, 6, 1, 11), (17, 5, 1, 10)])
        box(hull, team, 0, 17.2, 6, 7, .6, 6)
        for s in sides:
            rod(hull, brass, (s*5,16.5,10), (s*7,12,14), .69, n=6)
            box(hull, lamp, 5.72*s, 15, 6, .9, .82, 6)
            box(hull, tan, s*3.8, 17.2, 6, .78, .65, 7)
    else:
        for s in sides:
            x = 11*s
            rod(hull, cream, (x, 11, d-6), (x, 11, d+1), 3.4, .74)
            rod(hull, olive, (x, 11, d+1), (x, 11, d+2), 2.3)
            rod(hull, lamp, (x, 11, d+2), (x, 11, d+2.4), 1.5)
            rod(hull, brass, (x,11,d-1), (x,11,d), 3.14)
            rod(hull, tan, (x*.58,10,d), (x*.8,14,d-5), .69, n=5)
    return hull


def confessor():
    b = chassis()
    # Gimballed sunburst receiver with raised feed and open center.
    rod(b, brass, (0, 11, -7), (0, 19, -7), 4, .55)
    for s in sides:
        rod(b, cream, (7*s, 12, -7), (2*s, 20, -7), 1.7, .78)
    disk = child(b, 'array', 0, 19, -7)
    rod(disk, iron, (0, 0, 0), (0, 8, -3), 1.9)
    rod(disk, brass, (0, 7, -3), (0, 9, 1), 3.1, 1.3)
    # The phase center is a bronze fork, carried on a glowing feed arm.
    rod(disk, lamp, (0, 9, 1), (0, 11.5, 6), 1)
    fork(disk, 0, 11, 6, 7.5)
    bell(disk, 0, 5.48, 6, 3.85)

    def face(r, a):
        x, y = r*cos(a), r*sin(a)
        z = .03*r*r - 2
        return x, 8 + y*.89 + z*.45, .89*z - .45*y

    for i in range(16):
        a, c = i*pi/8, (i+1)*pi/8
        rod(disk, tan, face(11, a), face(11, c), .7, n=5)
        rod(disk, cream if i%4 else team, face(3, a), face(10.5, a), .58, 2.5, 5)
        if i % 4 == 0:
            if i != 12:  # Leave the mouth of the bell unobstructed.
                rod(disk, steel, face(11, a), (0, 11.5, 6), .4, n=5)
            rod(disk, brass, face(10, a), face(12.5, a), 1.25, .45, n=5)
    return b


def shroud():
    b = chassis()
    # The interference generator is a bell suspended in a rotating resonator.
    rod(b, olive, (0, 11, -8), (0, 16, -8), 6, .7)
    cage = child(b, 'array', 0, 16, -8)
    bell(cage, 0, 5.3, 0, 6.55)
    cage.add_ring(12, 8, 1.5, 1.5, (0, 1.6, 0), uv(team), uv(brass))
    cage.add_ring(12, 7, .66, .66, (0, 4, 0), uv(lamp), uv(steel))
    rod(cage, brass, (-8, 15.5, 0), (8, 15.5, 0), .7)
    arch(cage, 0, 2, 0, 16, 18.6)
    for s in sides:
        box(cage, sand, s*8, 9, 0, 3, 16, 4.1, .73)
        box(cage, lamp, s*8, 9, 2, 1.1, 10, .53)
        fork(cage, s*8, 14.7, 0, 6)
        for z in sides:
            rod(cage, cream, (s*5, 1, z*6), (s*8, 9, 0), 1.14, .59, 5)
    return b


def ferryman():
    b = chassis(True)
    for s in sides:
        # High-visibility pressure bottles and bronze couplings.
        x = 11*s
        rod(b, rust, (x, 15, -14), (x, 15, 11), 3, n=12)
        for z in (-13, -3, 8):
            rod(b, tan, (x, 15, z), (x, 15, z+2), 3.3, n=12)
        for z in (-14, 11):
            oval(b, cream, x, 15, z, 2.9, 2.9, 2.8)
    shell(b, cream, [(12, 7, 0, 16), (16, 6, 2, 11)])
    box(b, olive, 0, 15, 11.8, 8, 2.6, 1.8)
    box(b, lamp, 0, 15, 12.8, 6, 1.2, .6)
    box(b, team, 0, 16.3, 6, 8, .8, 6)
    rod(b, brass, (0, 11, -7), (0, 16, -7), 6, .85)
    mount = child(b, 'mount', 0, 16, -7)
    # A diving bell hangs in the gantry. Its tether clears the moving jib.
    bell(mount, 0, 2.5, -3, 3.1)
    rod(mount, iron, (0,7.4,-3), (0,12,0), .5, n=6)
    for s in sides:
        rod(mount, sand, (4*s, 0, -1), (3*s, 12, 0), 2.5, .7)
        rod(mount, brass, (4*s, 1, -5), (3*s, 9, -1), .95, .73, 6)
        rod(mount, steel, (3*s, 0, 4), (3*s, 12, 0), .8)
    rod(mount, tan, (-6, 12, 0), (6, 12, 0), 2.5)
    jib = child(mount, 'jib', 0, 12, 0)
    box(jib, cream, 0, 0, 5, 5, 4, 17, .8)
    box(jib, team, 0, 2, 5, 3.5, .6, 11)
    rod(jib, iron, (0, 0, 13), (0, 0, 17), 2.1, 1.3)
    rod(jib, lamp, (0, 0, 17), (0, 0, 18), 2.4)
    for s in sides:
        rod(jib, brass, (s*2, 0, 15), (s*3.4, 0, 18), 1.35)
        box(jib, tan, s*3.4, 0, 20.4, 2.5, 2.5, 6)
        box(jib, lamp, s*3.4, 0, 23, 1.8, 1.8, 1.3)
        rod(jib, steel, (s*3, 0, 1), (s*3, 0, 10), .75, n=6)
        rod(jib, sand, (s*3, 0, 6), (s*3, 0, 13), 1.1, n=6)
    child(jib, 'nano', 0, 0, 18)
    return b


def crusader():
    b = chassis(True)
    rod(b, brass, (0, 12, -2), (0, 15, -2), 8)
    mount = child(b, 'mount', 0, 15, -2)
    shell(mount, sand, [(0, 10, -11, 9), (5, 10, -10, 8), (8, 7, -9, 5)])
    shell(mount, tan, [(4, 10.3, -10, 8), (5, 10.2, -10, 8)])
    shell(mount, team, [(8, 7, -9, 5), (9, 6, -8, 4)])
    rod(mount, olive, (0, 9, -4), (0, 11, -4), 3.3)
    box(mount, lamp, 0, 10, -.9, 4, 1, .6)
    pivot = child(mount, 'pivot', 0, 3.5, 7)
    for i, s in enumerate(sides, 1):
        box(mount, cream, 9*s, 4, -1, 5, 8, 14, .74)
        rod(mount, brass, (s*11,4,-1), (s*12,4,-1), 3.45, .8)
        rod(mount, lamp, (s*12,4,-1), (s*12.4,4,-1), 1.72, .8)
        box(mount, olive, 9*s, 8, -1, 3, .7, 8)
        for z in (-3, 0, 3):
            box(mount, brass, 9*s, 8.5, z, 4, .6, 1)
        fork(mount, s*5, 7, -8, 9)
        rod(mount, tan, (s*10,6,-6), (s*5,10,-8), .8, n=6)
        tube = child(pivot, 'tube'+str(i), 3*s, 0, 0)
        rod(tube, iron, (0, 0, -1), (0, 0, 20), 2.3, .7)
        rod(tube, cream, (0, 0, 1), (0, 0, 7), 2.7, .85)
        for z in (7, 10, 13):
            rod(tube, tan, (0, 0, z), (0, 0, z+1), 2.3, .95)
        rod(tube, sand, (0,0,16), (0,0,21), 2, 1.35)
        rod(tube, tan, (0,0,21), (0,0,22), 2.83)
        rod(tube, black, (0,0,22), (0,0,22.3), 2.2)
        rod(tube, lamp, (0,0,22.3), (0,0,22.5), 1.2)
        child(tube, 'flare'+str(i), 0, 0, 22.6)
    return b


if __name__ == '__main__':
    export('zzz_votive_confessor', confessor(), 22, 38, center=(0, 13, 0))
    export('zzz_votive_shroud', shroud(), 22, 37, center=(0, 14, 0))
    export('zzz_votive_ferryman', ferryman(), 24, 31, center=(0, 13, 0))
    export('zzz_votive_crusader', crusader(), 24, 31, center=(0, 12, 0))
    sheet('support')
