"""Evolved Armada air defenses. The local +Z axes of the tubes are their fire lines."""

from math import cos, pi, sin

import mesh as m


def _shell(piece, center, sections, axis="y", sides=8):
    """Turn successive armoured rings, keeping the end caps inside the profile."""
    start, radius = sections[0]
    for end, outer, finish in sections[1:]:
        piece.add_prism(sides, radius, outer, start, end, center,
                        m.palette(finish), phase=pi / sides, axis=axis)
        start, radius = end, outer


def _stabilizers(base, count, phase, toe, top, height, breadth):
    # Separate foot plates with a sloping, plated actuator between foot and shoulder.
    for i in range(count):
        a = phase + i * m.TAU / count
        c, s = cos(a), sin(a)

        def radial(pt):
            x, y, z = pt
            return x*c + z*s, y, z*c - x*s

        w = breadth / 2
        base.add_box(-w-1, w+1, 0, 2.4, toe-7, toe, m.palette("carbon"), transform=radial)
        base.add_box(-w, w, 2.4, 4.2, toe-6, toe-.5, m.palette("silver"),
                     uv_front=m.palette("team"), transform=radial)
        base.add_tapered_box(-w+.4, w-.4, top-4, toe-2, 2, -w+.4, w-.4, top-4, top+2,
                             height, m.palette("gunmetal"), m.palette("silver"), transform=radial)
        base.add_tapered_box(-w+.9, w-.9, toe-4, toe-1, 4.2, -w+1, w-1, top, top+3,
                             height+.3, m.palette("gunmetal"), m.palette("armor"), transform=radial)
        # Recessed heat sink panels inset into the raked fronts.
        def grille(point):
            x, y, z = point
            slope = (y-4.2)/(height-3.9)
            return radial((x, y, toe-1 + (top+4-toe)*slope + z))

        base.add_box(-w*.48, w*.48, 5.2, 4+.52*(height-4), -.15, .3, m.palette("carbon"),
                     transform=grille)
        for i in range(3):
            y = 5.45 + (height-6)*.14*i
            base.add_box(-w*.36, w*.36, y, y+.36, .22, .52, m.palette("silver"), transform=grille)
        base.add_box(-w*.56, w*.56, 2.7, 3.6, toe-.6, toe-.3, m.palette("carbon"), transform=radial)
        for side in (-1, 1):
            x = side*w
            base.add_box(x*.73-1, x*.73+1, 4.5, height-.25, .02, .5,
                         m.palette("team"), transform=grille)
            _piston(base, radial((x, 1, toe-3)), radial((x*.85, height-1, top+1)), 1.3)
            m.disk(base, radial((x*.65, height+.45, top+1)), .66, .66, "silver", sides=6)
        base.add_box(-w*.45, w*.45, height*.7, height*.92, -.12, .28,
                     m.palette("armor"), transform=grille)
        base.add_box(-w*.39, w*.39, height*.72, height*.9, .14, .36,
                     m.palette("carbon"), transform=grille)
        base.add_box(-w*.3, w*.3, height*.745, height*.88, .29, .57,
                     m.palette("team"), transform=grille)


def _muzzles(recoil, ports):
    for i, pos in enumerate(ports, 1):
        m.make_piece(recoil, "muzzle" if i == 1 else f"muzzle{i}", pos)


def _arm(piece, x, width, profile, face, edge, transform=lambda p: p):
    """Extrude a chamfered side plate from (depth, height) pairs."""
    left, right = [[transform((x + dx, y, z)) for z, y in profile]
                   for dx in (-width/2, width/2)]
    faces = [(left, m.palette(face)), (right, m.palette(face))]
    for i in range(len(left)):
        faces.append(([left[i-1], left[i], right[i], right[i-1]], m.palette(edge)))
    piece.add_convex_polyhedron(faces)


def _piston(p, a, b, radius):
    knee = tuple(u + .58*(v-u) for u, v in zip(a, b))
    collar = tuple(u + .68*(v-u) for u, v in zip(a, b))
    m.bar(p, a, knee, radius, "gunmetal", sides=6)
    m.bar(p, knee, collar, radius*1.12, "armor", sides=6)
    m.bar(p, collar, b, radius*.68, "silver", sides=6)


def _legs(base):
    # Four splayed clevis legs and a geared race with independent inspection hatches.
    _shell(base, (0, 0, 0), [
        (0, 14), (2, 14, "carbon"), (3, 12.4, "gunmetal"), (9, 12.4, "carbon"),
        (10.2, 14, "armor"), (11, 14, "gunmetal"), (12.6, 12, "carbon"),
        (13.5, 12, "silver"), (15, 10.5, "gunmetal")])
    for n in range(4):
        c, s = cos(pi/4+n*pi/2), sin(pi/4+n*pi/2)

        def radial(pt):
            x, y, z = pt
            return x*c + z*s, y, z*c - x*s

        base.add_box(-5, 5, 0, 1.2, 23, 28.6, m.palette("carbon"), transform=radial)
        base.add_tapered_box(-5, 5, 22, 28.4, 1.2, -4.4, 4.4, 22.8, 26, 3.9,
                             m.palette("gunmetal"), m.palette("armor"), m.palette("team"), radial)
        _arm(base, 0, 5.2, [(7, 5), (7, 12.3), (15, 12.3), (25, 4), (24, 2.4), (20, 2.4)],
             "carbon", "gunmetal", radial)
        _arm(base, 0, 4.9, [(10, 12), (14, 13.7), (20, 9), (24, 5), (20, 6.5)],
             "armor", "team", radial)
        for side in (-1, 1):
            _piston(base, radial((side*4, 8, 10)), radial((side*3, 3, 23)), 1.04)
            m.disk(base, radial((side*3.15, 4, 24.8)), .64, .62, "carbon", sides=6)
            _arm(base, side*3.9, 1, [(8, 7), (8, 12), (12, 11), (13, 8), (12, 6)],
                 "gunmetal", "armor", radial)
        base.add_box(-2, 2, 12.6, 13.8, 11.3, 14.3, m.palette("gunmetal"), transform=radial)
        m.disk(base, radial((0, 14, 12.8)), 1.1, .5, "silver", sides=6)
        # Grilles in the gaps between legs.
        c, s = cos(n*pi/2), sin(n*pi/2)
        base.add_box(-4, 4, 2, 10, 10, 12, m.palette("gunmetal"), transform=radial)
        base.add_box(-3.1, 3.1, 3, 9, 11, 12.3, m.palette("carbon"), transform=radial)
        for y in range(4, 10):
            base.add_box(-2.7, 2.7, y-.25, y+.15, 12, 12.7, m.palette("armor"), transform=radial)


def _autocannon(pitch, recoil, x, y, z):
    """Gas ram, perforated cooling shroud and open, ported muzzle brake."""
    _shell(pitch, (x, y, z), [
        (-4, 3), (1.3, 3, "carbon"), (2.8, 2.5, "armor"), (4, 2.5, "gunmetal")], "z")
    _shell(recoil, (x, y, z), [
        (1, 1.6), (5, 1.6, "silver"), (5.8, 2, "carbon"), (13, 2, "gunmetal"),
        (14, 1.3, "armor"), (20, 1.17, "carbon"), (21, 1.65, "gunmetal"),
        (24, 1.65, "carbon")], "z")
    for side in (-1, 1):
        for notch in range(4):
            m.box(recoil, (x+side*1.84, y, z+7+1.56*notch), (.22, 1.55, .86), "carbon")
        for notch in range(2):
            m.box(recoil, (x+side*1.52, y, z+21.6+1.4*notch), (.2, 1.4, .63), "armor")
    m.ring(recoil, (x, y, z+24.6), 1.21, .89, 1.3, "armor", "z", 8)
    m.bar(pitch, (x, y+2.25, z), (x, y+2.25, z+7.8), .69, "gunmetal", sides=6)
    m.bar(recoil, (x, y+2.25, z+4.8), (x, y+2.25, z+13), .4, "silver", sides=6)
    m.box(recoil, (x, y+1.85, z+12.6), (1.6, 1.7, 1.5), "armor")
    return x, y, z+25.5


def flak():
    """Shrapnel Storm – two raked banks of flak guns on a cruciform carriage."""
    base = m.PieceMesh("base")
    _legs(base)
    yaw = m.make_piece(base, "yaw", (0, 15, 0))
    _shell(yaw, (0, 0, 0), [(0, 10), (1, 10, "carbon"), (2, 9.6, "armor"), (3, 9, "gunmetal")])
    _arm(yaw, 0, 8, [(-11, 14), (-6, 3), (6, 3), (7, 6), (-3, 17), (-9, 18)],
         "gunmetal", "carbon")
    for sign in (-1, 1):
        _arm(yaw, 4*sign, 1.2, [(-10, 14), (-5, 3), (1, 4), (-6, 18)], "armor", "gunmetal")
        _piston(yaw, (5*sign, 4, 4.4), (4*sign, 13, -5), 1.3)
        m.disk(yaw, (4.5*sign, 4.6, 4.8), 1.6, 4.5, "gunmetal", "x", 8)
        m.disk(yaw, (6.8*sign, 4.6, 4.8), 1, .65, "silver", "x", 6)
    for i in range(4):
        m.box(yaw, (0, 7+i*1.4, 6.25-i*1.27), (6, .75, 1), "gunmetal")
    m.disk(yaw, (0, 16, -7), 3.7, 14, "gunmetal", "x", 10)
    pitch = m.make_piece(yaw, "pitch", (0, 16, -7))
    recoil = m.make_piece(pitch, "recoil")
    ports = []
    for y, z in [(-4.4, 4.5), (4.4, -4.5)]:
        # A full-width upper and lower breech with alloy guide rails.
        _arm(pitch, 0, 21, [(z-10,y-2), (z-9,y-3.5), (z-1,y-3.5),
                            (z+1,y-1.8), (z+1,y+1.5), (z-2,y+3.5), (z-9,y+3.5)],
             "gunmetal", "carbon")
        m.box(pitch, (0, y+.4, z-4.4), (7, 6.8, 9.6), "gunmetal")
        m.box(pitch, (0, y+4, z-4), (6.5, .55, 7.1), "team")
        for side in (-1, 1):
            x = 7.8*side
            _arm(pitch, x, 6, [(z-8.4,y+3.1), (z-8,y+4.2), (z-3,y+4.2), (z,y+2.7)],
                 "gunmetal", "armor")
            m.box(pitch, (x, y+4.15, z-5.4), (5.1, .55, 4), "carbon")
            for j in range(4):
                m.box(pitch, (x, y+4.5, z-7+j), (4.2, .38, .48), "armor")
            m.box(pitch, (x, y, z-10), (6.2, 4.9, 1.4), "armor")
            m.box(pitch, (x, y, z-10.8), (5, 3.5, .55), "gunmetal")
            m.box(pitch, (x, y, z-11.15), (3, 1, .29), "team")
            ports.append(_autocannon(pitch, recoil, x, y, z))

    for sign in (-1, 1):
        # Diagonal feed guides and outboard ammunition drums.
        _arm(pitch, sign*10.8, 1.45, [(-11, 4), (-7, 8), (4, -3), (1, -7)],
             "armor", "carbon")
        _arm(pitch, sign*11.6, .4, [(-10, 4), (-7, 7), (3, -3), (.8, -6)],
             "team", "gunmetal")
        for x, r, depth, finish in [(11.5, 4.2, 2.8, "gunmetal"), (13.1, 3.9, 1, "armor"),
                                     (13.8, 3.1, .8, "carbon"), (14.3, 1.5, .7, "silver")]:
            m.disk(pitch, (sign*x, 0, -3.5), r, depth, finish, "x", 10)
        for i in range(6):
            a = i*pi/3
            m.disk(pitch, (sign*14.25, 2.5*cos(a), -3.5+2.5*sin(a)), .38, .46, "armor", "x", 6)
    # Single tapered whip mounted off centre and a recessed two-lens rangefinder.
    m.box(pitch, (5.1, 7.6, -12), (2.6, 3.8, 3), "gunmetal")
    _shell(pitch, (5, 0, -12), [(9, 1), (12, 1, "armor"), (14, .55, "carbon"),
                               (24, .4, "gunmetal"), (25, .4, "team"), (29, .22, "silver")], sides=6)
    _arm(pitch, 0, 6.6, [(-8, 8), (0, 5), (0, 10), (-8, 11)],
         "carbon", "armor")
    m.box(pitch, (0, 8, .2), (6.6, 4, .9), "carbon")
    for x, lens in [(-1.55, "cyan"), (1.55, "amber")]:
        m.disk(pitch, (x, 8, .75), 1.36, 1, "gunmetal", "z", 8)
        m.disk(pitch, (x, 8, 1.29), .96, .18, lens, "z", 8)
    _muzzles(recoil, ports)
    return base


def cir():
    """Sky Reaper – a ring of six interceptors around a bullseye tracking eye."""
    base = m.PieceMesh("base")
    _shell(base, (0, 0, 0), [
        (0, 18), (3, 18, "carbon"), (10, 16, "gunmetal"), (13, 15, "silver"),
        (15, 14, "carbon"), (18, 14, "armor"), (20, 12, "gunmetal"), (22, 12, "carbon"),
        (23, 12, "silver"), (26, 13, "gunmetal")], sides=12)
    _stabilizers(base, 3, 0, 23, 12, 17, 13)
    for i in range(3):
        a = pi/3 + i*m.TAU/3

        def service(point):
            x, y, z = point
            return x*cos(a) + z*sin(a), y, z*cos(a) - x*sin(a)

        base.add_box(-6.6, 6.6, 1, 12, 12, 17, m.palette("armor"), transform=service)
        base.add_box(-5.8, 5.8, 1, 11.5, 15, 17.4, m.palette("carbon"), transform=service)
        for y in range(2, 12, 2):
            base.add_box(-5, 5, y, y+.75, 17, 18.3, m.palette("gunmetal"), transform=service)
        for x in (-8, 8):
            m.bar(base, service((x, 1, 15)), service((x, 16, 11)), 1.65, "carbon", sides=6)
            m.bar(base, service((x, 16, 11)), service((x*.86, 23, 8)), .78, "silver", sides=6)
    yaw = m.make_piece(base, "yaw", (0, 26, 0))
    m.disk(yaw, (0, 1, 0), 13, 2, "carbon", sides=12)
    for sign in (-1, 1):
        def mirror(point):
            x, y, z = point
            return x * sign, y, z

        # Offset forks leave clearance for the entire drum through vertical aim.
        yaw.add_tapered_box(5, 13, -7, 7, 1, 19, 25, -5, 5, 10,
                            m.palette("gunmetal"), uv_front=m.palette("silver"), transform=mirror)
        yaw.add_tapered_box(19, 25, -5, 5, 10, 22, 26, -4, 4, 25,
                            m.palette("gunmetal"), uv_front=m.palette("silver"), transform=mirror)
        yaw.add_tapered_box(12, 15, -5, 5, 2, 23, 26, -4, 4, 10,
                            m.palette("team"), transform=mirror)
        yaw.add_tapered_box(22, 26, -4, 4, 10, 23, 27, -3, 3, 22,
                            m.palette("team"), transform=mirror)
        _piston(yaw, mirror((20, 10, -4)), mirror((25, 24, -4)), 1.4)
        for x, r, depth, finish in [(21.5, 4.6, 5, "armor"), (24.2, 6.4, 4, "carbon"),
                                     (26.5, 5, 1, "armor"), (27.6, 4, 1.4, "gunmetal"),
                                     (28.6, 2.3, 1, "carbon"), (29, 1.5, .9, "silver")]:
            m.disk(yaw, mirror((x, 25, 0)), r, depth, finish, "x", 10)
        for n in range(6):
            a = n*pi/3
            m.disk(yaw, mirror((28.3, 25+3.1*sin(a), 3.1*cos(a))), .42, .46, "silver", "x", 6)

    pitch = m.make_piece(yaw, "pitch", (0, 25, 0))
    recoil = m.make_piece(pitch, "recoil")
    for z, r, width, depth, finish in [
        (-6, 18.8, 3.8, 2.4, "armor"), (0, 19, 4.6, 10, "gunmetal"),
        (5.5, 18.9, 4.2, 1.2, "carbon"), (6.4, 19.6, 1.3, .8, "silver"),
        (6.6, 17.6, 1.2, 1.2, "gunmetal")]:
        m.ring(pitch, (0, 0, z), r, width, depth, finish, "z", sides=24)
    _shell(pitch, (0, 0, 0), [
        (-9, 3.7), (-7, 5.5, "silver"), (8, 5.5, "gunmetal"), (10, 4.4, "team"),
        (11, 4, "armor"), (11.6, 3.2, "carbon"), (12.6, 2, "gunmetal"),
        (12.85, 1.45, "cyan")], "z", 12)
    ports = []
    for i in range(3):
        angle = i * m.TAU / 3
        c, s = cos(angle), sin(angle)

        def spoke(point):
            x, y, z = point
            return x*c + y*s, y*c - x*s, z

        for offset in (0, pi/3):
            def clamp(point):
                return spoke(m._rot_z(point, offset))

            pitch.add_box(-2.2, 2.2, 20.6, 21.8, -6.4, 6.4, m.palette("gunmetal"), transform=clamp)
            pitch.add_box(-1.3, 1.3, 21.8, 22.2, -4, 4, m.palette("carbon"), transform=clamp)
            for j in range(4):
                pitch.add_box(-1, 1, 22.1, 22.6, -3.45+2*j, -2.55+2*j,
                              m.palette("armor"), transform=clamp)
            # Short team-painted rim panels with a raised center ridge.
            def rim(point):
                return clamp(m._rot_z(point, pi/6))

            pitch.add_tapered_box(-8, 8, -5, 5, 19, -5.8, 5.8, -4.5, 4.5, 21.5,
                                  m.palette("armor"), m.palette("team"), transform=rim)
            pitch.add_box(-4, 4, 21.45, 21.82, -2, -.4, m.palette("gunmetal"), transform=rim)
            for x in (-4, 4):
                pitch.add_box(x-.65, x+.65, 19, 20.4, 6, 7.3, m.palette("carbon"), transform=rim)
        pitch.add_tapered_box(-4, 4, -10, 9, 4, -6, 6, -10, 9, 17.2,
                              m.palette("armor"), uv_front=m.palette("carbon"), transform=spoke)
        pitch.add_box(-4.4, 4.4, 16.6, 18.2, -11, 10.5, m.palette("gunmetal"), transform=spoke)
        for x in (-4.6, 4.6):
            pitch.add_box(x-.65, x+.65, 7, 16.6, -9, 9.5, m.palette("carbon"), transform=spoke)
            pitch.add_box(x-.42, x+.42, 8, 16, 9.25, 10, m.palette("gunmetal"), transform=spoke)

        pitch.add_box(-3, 3, 17.6, 18.6, 8, 10, m.palette("silver"), transform=spoke)
        for y in (8, 14):
            x, y, _ = spoke((0, y, 0))
            m.disk(pitch, (x, y, -10.4), 2.75, 1.1, "carbon", "z", 8)
            m.disk(pitch, (x, y, -11), 1.8, .6, "gunmetal", "z", 8)
            _shell(pitch, (x, y, 0), [
                (8, 2.95), (10, 2.95, "silver"), (10.7, 2.5, "gunmetal")], "z")
            _shell(recoil, (x, y, 0), [
                (8, 2), (12, 2, "ceramic"), (13, 1.9, "coral"), (16, 1.3, "armor"), (18, .2, "silver")], "z")
            ports.append((x, y, 18))
        # Gaps between launchers keep the ring clearly legible from altitude.
        for dx in (-1, 1):
            pitch.add_box(3.7*dx-.36, 3.7*dx+.36, 10, 12.5, 9, 9.6,
                          m.palette("amber"), transform=spoke)
    _muzzles(recoil, ports)
    return base


def mercury():
    """Orbital Strike – two stepped launch silos with exposed heavy warheads."""
    base = m.PieceMesh("base")
    _shell(base, (0, 0, 0), [
        (0, 24), (4, 24, "carbon"), (9, 23, "armor"), (26, 21, "gunmetal"),
        (29, 20, "carbon"), (34, 17, "armor"), (38, 17, "carbon"),
        (40, 17, "armor"), (43, 12, "gunmetal"), (47, 11, "carbon"),
        (49, 11, "armor"), (53, 11, "carbon"), (56, 11, "gunmetal")])
    _stabilizers(base, 2, pi/2, 31, 16, 31, 20)
    for i in range(8):
        a = pi*i/4

        def radial(pt):
            x, y, z = pt
            return x*cos(a)+z*sin(a), y, z*cos(a)-x*sin(a)

        # An access panel in each section of the azimuth bearing.
        base.add_box(-5, 5, 35, 38.6, 15.2, 16.4, m.palette("gunmetal"), transform=radial)
        base.add_box(-4.6, 4.6, 35.6, 37.9, 16, 16.8, m.palette("carbon"), transform=radial)
        for j in (-3, -1, 1, 3):
            base.add_box(j-.6, j+.6, 36, 37.7, 16.6, 17.2, m.palette("armor"), transform=radial)
        base.add_tapered_box(-3.4, 3.4, 11, 14, 40, -3, 3, 9, 11, 46,
                             m.palette("gunmetal"), m.palette("silver"), transform=radial)
        base.add_box(-2.5, 2.5, 50, 55, 9.5, 10.8, m.palette("gunmetal"), transform=radial)
        base.add_box(-1.6, 1.6, 50.6, 54.6, 10.6, 11.1, m.palette("armor"), transform=radial)
    # Twin armored hoppers are keyed to the front and back of the tall octagonal column.
    for sign in (-1, 1):
        _shell(base, (0, 0, sign*21), [
            (0, 10), (3, 10, "carbon"), (16, 10, "gunmetal"), (18, 10, "armor"),
            (20, 8, "gunmetal"), (21, 7, "silver"), (23, 7, "carbon")])
        for side in (-1, 1):
            m.disk(base, (side*5, 23, sign*21), 1, .75, "silver", sides=6)
            for x in (14, 17):
                m.bar(base, (side*x, 5, sign*16), (side*x*.8, 23, sign*15), 1.25, "armor", sides=6)
            m.box(base, (side*9, 10, sign*21), (1.4, 11.7, 6.8), "team")
            m.box(base, (side*9, 14, sign*21), (1.8, .58, 7), "silver")
        m.disk(base, (0, 23.1, sign*21), 3.5, 1, "gunmetal", sides=8)
        m.disk(base, (0, 23.6, sign*21), 2.4, .5, "armor", sides=6)
        for x in (-4, 4):
            m.box(base, (x, 10, sign*30.1), (1, 13, 1.5), "silver")
        m.box(base, (0, 8, sign*30), (5, 8, 1), "carbon")
        for y in (5.5, 8, 10.5):
            m.box(base, (0, y, sign*30.8), (4, 1, .8), "armor")
        for x in (-12, 12):
            m.bar(base, (x, 5, sign*20), (x*.8, 27, sign*17), 2.7, "carbon")
            m.bar(base, (x*.8, 27, sign*17), (x*.6, 39, sign*14), 1.5, "silver")
        m.box(base, (0, 27, sign*19.5), (13, 7, 2), "armor")
        m.box(base, (0, 27, sign*21), (10, 4.8, 1.2), "carbon")
        for x in (-3,0,3):
            m.box(base, (x, 27, sign*21.6), (1.7, 3.4, .7), "gunmetal")
    yaw = m.make_piece(base, "yaw", (0, 56, 0))
    yaw.add_tapered_box(-10, 10, -12, 12, 0, -9, 9, -8, 8, 18,
                         m.palette("gunmetal"), m.palette("silver"), m.palette("team"))
    m.disk(yaw, (0, 13, 0), 6.8, 33, "silver", "x", 8)
    m.box(yaw, (0, 18, 0), (12, 3, 18), "carbon")
    m.box(yaw, (0, 19.6, 0), (9, 1.4, 14), "armor")
    m.box(yaw, (0, 20.5, 0), (7.5, .7, 11.3), "carbon")
    for z in range(-4, 5, 2):
        m.box(yaw, (0, 21, z), (6, .4, 1.1), "gunmetal")
    for x, lens in [(-3, "cyan"), (3, "amber")]:
        m.disk(yaw, (x, 13, 10), 3.2, 4, "carbon", "z", 10)
        m.disk(yaw, (x, 13, 12.3), 2.7, 1, "armor", "z", 10)
        m.disk(yaw, (x, 13, 13.1), 2.1, .8, "gunmetal", "z", 10)
        m.disk(yaw, (x, 13, 13.6), 1.4, .4, lens, "z", 8)
    for y in (4, 6, 8):
        m.box(yaw, (0, y, 12-y*.22), (11, 1.4, 1.65), "gunmetal")
    pitch = m.make_piece(yaw, "pitch", (0, 13, 0))
    recoil = m.make_piece(pitch, "recoil")
    ports = []
    for sign in (-1, 1):
        x = 22 * sign
        # Octagonal layered breech with a pair of split guidance rails.
        _shell(pitch, (x, 0, 0), [
            (-23, 8), (-19, 11, "armor"), (-14, 11, "gunmetal"), (-12, 11, "carbon"),
            (-3, 11, "team"), (1, 11, "armor"), (3, 9, "carbon"), (5, 8, "gunmetal")], "z")
        m.disk(pitch, (x, 0, -23.5), 7, 1.5, "carbon", "z", 8)
        m.ring(pitch, (x, 0, -24.6), 5.3, 1.8, 1.2, "armor", "z", 8)
        for y in range(-3, 4, 2):
            m.box(pitch, (x, y, -24.8), (6, 1, 1.3), "gunmetal")
        # Trunnion cover with recessed fasteners.
        m.disk(pitch, (sign*32, 0, -7), 6.4, 2.4, "gunmetal", "x", 8)
        m.disk(pitch, (sign*33.5, 0, -7), 5.4, 1, "armor", "x", 8)
        m.disk(pitch, (sign*34.1, 0, -7), 3.4, 1, "carbon", "x", 8)
        for j in range(6):
            a = pi*j/3
            m.disk(pitch, (sign*34, 4.4*cos(a), -7+4.4*sin(a)), .6, .6, "carbon", "x", 6)
        for side in (-1, 1):
            rail = x+side*8
            m.box(pitch, (rail, 0, 9), (4, 10, 24), "gunmetal")
            m.box(pitch, (rail, 4.8, 8), (3.7, 1.8, 19), "armor")
            m.box(pitch, (rail, 5.9, 9), (2.5, .8, 16), "carbon")
            for z in range(3, 16, 3):
                m.box(pitch, (rail, 6.4, z), (2, .48, 1.5), "gunmetal")
            m.box(pitch, (rail, 0, 20), (4.8, 11, 3.6), "armor")
            m.box(pitch, (rail, 0, 22), (3, 8, .8), "carbon")
            m.box(pitch, (rail, 1, 22.4), (1.4, 4, .5), "hazard")
            m.bar(pitch, (rail+side*2, 0, 0), (rail+side*2, 0, 19), .85, "silver", sides=6)
            for z in (5, 14):
                m.box(pitch, (rail+side*1.65, 0, z), (2.8, 10.8, 2.4), "carbon")
        m.box(pitch, (x, -7.5, 8), (13, 3, 23), "armor")
        _shell(recoil, (x, 0, 0), [
            (1, 5.5), (13, 5.5, "silver"), (15, 5.5, "carbon"),
            (20, 5.5, "ceramic"), (22, 5.3, "hazard"), (24, 5.2, "ceramic"),
            (29, 4, "gunmetal"), (34, 1.2, "armor"), (35, .25, "silver")], "z", 10)
        _arm(recoil, x, .9, [(6, 4), (6, 8), (10, 8), (16, 4)], "armor", "silver")
        # Swept dielectric fins on the exposed side of each launcher.
        pitch.add_tapered_box(x-2, x+2, -18, -6, 9, x-1, x+1, -24, -17, 19,
                              m.palette("gunmetal"), m.palette("team"), m.palette("armor"))
        for i in (-1, 1):
            m.bar(pitch, (x+i*4, 10, -4), (x+i*4, 10, -18), .85, "silver", sides=6)
            for z in (-6, -15):
                m.box(pitch, (x+i*4, 10, z), (2.5, 3, 2), "carbon")
        ports.append((x, 0, 35.5))
    _muzzles(recoil, ports)
    return base
