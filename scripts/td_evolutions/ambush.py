"""Deployed ambush towers with articulated weapons, +Z down the barrel."""
from math import cos, pi, sin

import mesh as m


def _plate(piece, x, width, profile, side, edge=None, angle=0):
    """Extrude a convex side elevation of (forward, height) pairs around Y."""
    def point(u, z, y):
        return u*cos(angle) + z*sin(angle), y, z*cos(angle) - u*sin(angle)

    a, b = [[point(x + dx, z, y) for z, y in profile] for dx in (-width/2, width/2)]
    faces = [(a, m.palette(side)), (b, m.palette(side))]
    for i in range(len(a)):
        faces.append(([a[i-1], a[i], b[i], b[i-1]], m.palette(edge or side)))
    piece.add_convex_polyhedron(faces)


def _collar(piece, bottom, top, r0, r1, material, cap=None, sides=8):
    piece.add_prism(sides, r0, r1, bottom, top, phase=pi/sides,
                    uv_side=m.palette(material), uv_cap=m.palette(cap or material))


def _mount(root, height, muzzle, pivot=(0, 0, 0)):
    yaw = m.make_piece(root, "yaw", (0, height, 0))
    pitch = m.make_piece(yaw, "pitch", pivot)
    slide = m.make_piece(pitch, "recoil")
    m.make_piece(slide, "muzzle", muzzle)
    return yaw, pitch, slide


def _fastener(piece, at, size=.62):
    """Washer with a steel hex head on a horizontal panel."""
    x, y, z = at
    m.disk(piece, at, size, .42, "carbon", sides=8)
    m.disk(piece, (x, y+.24, z), size*.67, .38, "silver", sides=6)


def _piston(piece, a, b, r, sides=8):
    """Dark barrel, machined gland and polished ram rod between two joints."""
    def point(t):
        return tuple(x+(y-x)*t for x, y in zip(a, b))

    m.bar(piece, a, point(.6), r, "gunmetal", sides=sides)
    m.bar(piece, point(.56), point(.66), 1.12*r, "armor", sides=sides)
    m.bar(piece, point(.64), b, .64*r, "silver", sides=sides)


def _feed(piece, points, r, material="carbon"):
    # Overlap the segment ends inside the bends.
    for a, b in zip(points, points[1:]):
        delta = [y-x for x,y in zip(a,b)]
        length = sum(d*d for d in delta)**.5
        extend = [d*r*.55/length for d in delta]
        m.bar(piece, [x-d for x,d in zip(a,extend)], [x+d for x,d in zip(b,extend)],
              r, material, sides=6)


def _well(base, radius, y, thickness):
    """Sunken bearing race, oil seal and bolted rim above the lift shaft."""
    m.ring(base, (0, y-thickness/2, 0), radius, 2.8, thickness, "gunmetal", sides=16)
    m.ring(base, (0, y+.05, 0), radius, 2.35, .45, "armor", sides=16)
    m.ring(base, (0, y-.8, 0), radius-1.35, .65, .6, "carbon", sides=16)
    for i in range(8):
        a = (i+.5)*pi/4
        _fastener(base, (radius*sin(a), y+.33, radius*cos(a)))


def claw():
    """Storm Talon. Four raised lightning traps frame a forked arc emitter."""
    base = m.PieceMesh("base")
    _collar(base, 0, 3, 13, 12, "carbon", "armor")
    _well(base, 9.8, 6, 3.2)
    _collar(base, 2.8, 25, 6, 5.5, "carbon")
    for i in range(4):
        a = i*pi/2
        _plate(base, 0, 10, [(6, .1), (15.8, .1), (15.8, 3.6), (8, 5)], "silver", "gunmetal", a)
        _plate(base, 0, 6, [(8, 3), (15.5, 3), (15.5, 4.6), (9, 6)], "carbon", "team", a)
        m.disk(base, (12*sin(a), 5, 12*cos(a)), 2, 1.5, "carbon", sides=8)
        _fastener(base, (12*sin(a), 5.8, 12*cos(a)), 1.3)
        for side in (-1, 1):
            u = side*4
            _fastener(base, (u*cos(a) + 13*sin(a), 4.15, 13*cos(a) - u*sin(a)), .65)
        # Telescoping diagonal braces and braided power supply around the post.
        b = a+pi/4
        _piston(base, (8*sin(b), 3.2, 8*cos(b)), (6*sin(b), 23.5, 6*cos(b)), 1)
        _feed(base, [(r*sin(b+.19), y, r*cos(b+.19)) for r, y in
                     [(7, 4), (8.7, 8), (8.7, 16), (6.1, 23)]], .52, "copper")
        _plate(base, 0, 4, [(4, 5), (8.3, 5), (6.5, 24), (4, 24)], "armor", "team", a)
        _plate(base, 0, 1.6, [(6, 7), (8.45, 7), (7.3, 20), (6, 20)], "armor", "carbon", a)
        for y in (10, 14, 18):
            r = 8.65-y*.09
            _plate(base, 0, .88, [(6, y), (r+.55, y), (r+.4, y+2.5), (6, y+2.5)], "carbon", "cyan", a)
    for y in (8, 12, 16, 20):
        m.disk(base, (0, y, 0), 7, 1.2, "copper", sides=12)
    yaw, pitch, slide = _mount(base, 29, (0, 0, 13), (0, 0, 8))
    _collar(yaw, -6, -4, 8, 10, "gunmetal")
    _collar(yaw, -4, 3, 10, 10, "team", "armor")
    _collar(yaw, -3.6, -2.4, 10.3, 10.3, "gunmetal")
    _collar(yaw, 3, 5, 10, 7, "silver", "carbon")

    # The four diagonal hatch leaves of the Claw now carry live electrodes.
    for i in range(4):
        a = (i+.5)*pi/2
        _plate(yaw, 0, 8, [(5, 1), (11, 1), (18, 7), (17, 12), (7, 9)], "gunmetal", "silver", a)
        _plate(yaw, 0, 6.5, [(7, 7), (15, 8), (17, 13), (8, 10)], "armor", "team", a)
        _plate(yaw, 0, 4, [(9, 10), (16, 10), (16.3, 13.4), (9, 11)], "carbon", "carbon", a)
        for k in range(4):
            z, y = 9.5+k, 11.05+k*.33
            _plate(yaw, 0, 3.8, [(z, y-.35), (z+.5, y-.1), (z+.5, y+.45), (z, y+.28)],
                   "carbon", "silver" if k == 3 else "armor", a)
        _plate(yaw, 0, 3, [(13, 12), (17.7, 10), (16, 17), (10.5, 21)], "gunmetal", "silver", a)
        _plate(yaw, 0, 3.25, [(13.6, 12), (15.7, 15.7), (10.5, 21)], "armor", "cyan", a)
        _plate(yaw, 0, 8.25, [(13, 3), (17.2, 6.5), (16.5, 7.6), (12.5, 4.1)], "carbon", "carbon", a)
        # Busbars run from the center collector to each insulated assembly.
        for side in (-1, 1):
            u = 2.7*side
            _feed(yaw, [(u*cos(a)+z*sin(a), y, z*cos(a)-u*sin(a))
                        for z,y in [(4.5, 5.6), (5.2, 8.7), (7.6, 10.2), (11.5, 11)]], .44)
            _fastener(yaw, (u*cos(a)+14*sin(a), 12.17, 14*cos(a)-u*sin(a)), .6)
        # Three short ribs on the back of each capacitor.
        for u in (-2.5, 0, 2.5):
            _plate(yaw, u, 1.2, [(17.3, 7), (18.3, 7), (17.7, 10), (16.5, 10)], "carbon", "armor", a)
    m.disk(yaw, (0, 6, 0), 5.8, 2.2, "copper", sides=12)
    m.sphere(yaw, (0, 8, 0), (4, 5, 4), "cyan")
    m.disk(yaw, (0, 12, 0), 3.4, 1.4, "gunmetal", sides=12)
    m.disk(yaw, (0, 12.8, 0), 2.7, .8, "armor", sides=12)
    m.disk(yaw, (0, 13.3, 0), 1.8, .4, "carbon", sides=12)
    for i in range(6):
        a = i*pi/3
        m.bar(yaw, (4.2*sin(a), 7, 4.2*cos(a)), (3*sin(a), 12.5, 3*cos(a)), .46, "gunmetal", sides=6)
    m.ring(yaw, (0, 9, 0), 4.3, 1.2, 1.4, "silver")
    for s in (-1, 1):
        m.disk(yaw, (s*9.5, 0, 0), 2.8, 1, "carbon", "x", 8)
        m.disk(yaw, (s*10.1, 0, 0), 2.0, .5, "armor", "x", 8)
        m.disk(yaw, (s*10.5, 0, 0), 1.2, .5, "cyan", "x", 8)
    m.disk(pitch, (0, 0, 1), 4, 5, "carbon", "z", 8)
    m.ring(pitch, (0, 0, 3), 3.6, 1, 1.35, "silver", "z", 8)
    m.disk(slide, (0, 0, 5), 2.4, 5, "cyan", "z")
    for z in (4, 5.5, 7):
        m.ring(slide, (0, 0, z), 2.4, .7, .8, "copper", "z", 10)
    m.disk(slide, (0, 0, 7.5), 1.8, 1, "hot", "z")
    for s in (-1, 1):
        _plate(slide, s*3.2, 1.6, [(1, -3), (8, -2), (13, 0), (8, 2), (1, 3)], "silver", "armor")
        _plate(slide, s*3.2, 1.8, [(5, -1), (13, 0), (5, 1)], "cyan")
    return base


def pb():
    """Rail Driver. Reinforced four-legged lift with an offset gauss rail."""
    base = m.PieceMesh("base")
    _collar(base, 0, 3, 15.8, 15.8, "carbon", "gunmetal")
    _well(base, 10.9, 10, 7.2)
    m.ring(base, (0, 5, 0), 13.2, 2.6, 4.6, "gunmetal", sides=8)
    m.ring(base, (0, 6.5, 0), 13.4, 2.5, .65, "team", sides=8)
    for i in range(4):
        a = (i+.5)*pi/2
        _plate(base, 0, 6, [(9, .4), (18.6, .4), (18.4, 4), (12, 9), (9, 9)], "gunmetal", "silver", a)
        _plate(base, 0, 4, [(12, 4), (18.6, 3), (14, 9), (11, 10)], "armor", "team", a)
        _plate(base, 0, 4.4, [(14, 6.7), (16, 6.9), (15, 8.2), (13.5, 8)], "carbon", angle=a)
        _fastener(base, (15*sin(a), 8.1, 15*cos(a)), .8)
        # Recessed radiator cassettes between the buttresses.
        angle = i*pi/2
        _plate(base, 0, 9, [(11.8,3), (15.1,3), (14,8), (11.8,9)], "armor", "carbon", angle)
        for y in (4, 5.2, 6.4, 7.6):
            z = 15.8-y*.22
            _plate(base, 0, 7.4, [(z-.8,y), (z+.45,y), (z+.2,y+.5), (z-.8,y+.5)],
                   "gunmetal", "armor", angle)
        for s in (-1, 1):
            _plate(base, s*3.3, 1, [(10, 3), (17, 2), (16, 3.4), (10, 7.2)], "armor", angle=a)
    m.disk(base, (0, 6, 0), 6.2, 7.6, "carbon", sides=12)
    for y in (5, 7, 9):
        m.disk(base, (0, y, 0), 7, .8, "armor", sides=12)
    yaw, pitch, slide = _mount(base, 45, (0, 0, 22), (-3.7, 0, 0))

    # Three telescoping sections with inset stabilizers and coupling bands.
    _collar(yaw, -35.6, -30, 8.2, 7.8, "gunmetal", "silver", 12)
    _collar(yaw, -34.1, -33, 8.3, 8.3, "team", sides=12)
    m.box(yaw, (0, -19, 0), (8, 26, 8), "carbon")
    for i in range(3):
        y = i*8 - 30
        m.box(yaw, (0, y+3.4, 0), (11, 6.4, 8.4), "armor")
        m.box(yaw, (0, y+.8, 0), (11.6, 1.3, 9.2), "silver")
        for s in (-1, 1):
            m.box(yaw, (0, y+4, s*4.3), (6.8, 4.9, .6), "team")
            for dy in (3, 4.8):
                m.box(yaw, (0, y+dy, s*4.7), (4.6, .7, .45), "carbon")
            m.disk(yaw, (s*5.6, y+4, 0), 1.8, .8, "silver", "x", 8)
            m.disk(yaw, (s*6.1, y+4, 0), .9, .6, "carbon", "x", 6)
            m.box(yaw, (s*5.6, y+6.2, 0), (.5, .6, 7.6), "gunmetal")
            m.box(yaw, (s*5.6, y+2.1, 3), (.6, .7, 1.5), "hazard")
            m.box(yaw, (s*4.7, y+3.8, 4.4), (.95, 4.4, .5), "gunmetal")
    for x in (-4.5, 4.5):
        _piston(yaw, (x, -30, -5), (x, -6.5, -5), 1.36)
        m.disk(yaw, (x, -26, -5), 1.6, 1, "team", sides=8)
        _feed(yaw, [(x, -31, -4), (x*1.58, -28, -5.1), (x*1.58, -24, -5.1),
                    (x*1.36, -21, -5.1), (x*1.36, -8, -5.1), (x, -7, -4)], .5, "copper")
        _feed(yaw, [(x, -31, 2), (x*1.41, -26, 3), (x*1.41, -10, 3), (x, -7, 3)], .56)
    _collar(yaw, -8, -6, 8, 8, "gunmetal", "carbon")
    _collar(yaw, -7.8, -7.3, 8.25, 8.25, "silver")
    _plate(yaw, 4.9, 5.5, [(-6, -7), (5.5, -7), (5.5, 4), (2, 8), (-4, 8), (-7, 4)], "team", "armor")
    _plate(yaw, 4.9, 3.6, [(-6.5, 3), (5.8, 3), (5.8, 4), (2, 8.5), (-4, 8.5), (-7, 4)], "silver", "team")
    # The bearing carries an offset forward rangefinder and service panel.
    m.box(yaw, (4.9, .3, 5.7), (4.2, 5, 1.2), "gunmetal")
    m.disk(yaw, (4.9, 1, 6.6), 1.55, 1.5, "carbon", "z", 10)
    m.disk(yaw, (4.9, 1, 7.4), 1.03, .25, "amber", "z", 10)
    m.box(yaw, (4.9, 8.55, -1), (3.25, .5, 5.7), "carbon")
    for z in (-3, -1.6, -.2, 1.2):
        m.box(yaw, (4.9, 8.9, z), (3.35, .48, .61), "armor")
    for x, r, tint in ((7.8,5,"carbon"), (8.4,4,"silver"), (9,3,"team"), (9.5,2,"gunmetal"), (9.8,.9,"armor")):
        m.disk(yaw, (x, 0, 0), r, .85, tint, "x", 10)
    for i in range(6):
        a = i*pi/3
        m.disk(yaw, (9.05, 3.55*sin(a), 3.55*cos(a)), .47, .6, "carbon", "x", 6)
    # Long split accelerator. The hot copper rails are visible through the gap.
    m.disk(pitch, (0, 0, 0), 5.2, 11.6, "gunmetal", "x", 10)
    m.disk(pitch, (-6, 0, 0), 3.8, 1, "silver", "x", 10)
    m.disk(pitch, (-6.7, 0, 0), 2.6, .6, "team", "x", 10)
    m.disk(pitch, (-7.1, 0, 0), 1.5, .5, "gunmetal", "x", 10)
    m.disk(pitch, (-7.4, 0, 0), .9, .35, "amber", "x", 10)
    m.disk(pitch, (0, 0, -5), 4.7, 8, "carbon", "z", 8)
    for z in (-9, -7, -5):
        m.ring(pitch, (0, 0, z), 4.7, 1, 1, "silver", "z", 8)
    m.box(pitch, (0, 4.65, -4.3), (6.8, 1.3, 8), "gunmetal")
    m.box(pitch, (0, 5.4, -4.3), (5.5, .55, 7.8), "team")
    for side in (-1, 1):
        for z in (-7, -1.5):
            _fastener(pitch, (2*side, 5.72, z), .58)
        _feed(pitch, [(side*3, -2, -7), (side*5.5, -3, -6), (side*5.6, -3, .5),
                      (side*3, -2.8, 3)], .65)
    for z in (-4, -5):
        m.box(pitch, (0, 5.8, z), (5.1, .6, .6), "carbon")
    m.disk(slide, (0, 0, 5), 4.6, 7, "carbon", "z", 8)
    m.disk(slide, (0, 0, 8.4), 3.7, 1, "amber", "z", 8)
    m.disk(slide, (0, 0, 8.9), 2.4, 1, "hot", "z", 8)
    for s in (-1, 1):
        _plate(slide, s*3, 2.6, [(3,-3.8), (19,-3), (22,-1.7), (22,1.7), (17,3), (3,3.8)], "silver", "armor")
        _plate(slide, s*3, 2.9, [(9,-.4), (20,-.4), (22,.9), (12,.9)], "amber")
        m.box(slide, (s*1.5, 0, 15), (.6, 2.1, 12), "copper")
        for z in (8, 11, 14, 17):
            m.box(slide, (s*3, 0, z), (3.6, 6.6, 1.5), "gunmetal")
            m.box(slide, (s*3, 3.35, z), (3.2, .6, 1.5), "team")
            _fastener(slide, (s*3.5, 3.63, z), .55)
            m.box(slide, (s*4.86, 0, z), (.3, 3.8, .85), "armor")
            m.box(slide, (s*5.07, .3, z), (.25, 1.6, .45), "amber")
    return base


def vipe():
    """Deathstinger. Split hatch, articulated red spine and swept stinger pod."""
    base = m.PieceMesh("base")
    _collar(base, 0, 2.8, 23, 23.5, "carbon", "team")
    m.ring(base, (0, 5, 0), 16.6, 8.8, 4.8, "gunmetal", sides=8)
    _well(base, 12.6, 9.4, 6.7)
    m.disk(base, (0, 3.3, 0), 11.9, 1.3, "carbon", sides=12)
    _collar(base, 3, 11.5, 8, 8, "gunmetal", "carbon", 12)
    for y in (6, 9):
        m.ring(base, (0, y, 0), 8.6, 1.5, .7, "armor", sides=8)
    for s in (-1, 1):
        # The hatch locks still straddle the front and rear of the octagonal pit.
        a = pi if s == -1 else 0
        _plate(base, 0, 8.4, [(12, 1), (23, 1), (23, 8), (18, 13), (12, 13)], "armor", "team", a)
        for y in (3.2, 5.4, 7.6):
            m.box(base, (0, y, s*23), (6, 1.1, .6), "carbon")
        m.disk(base, (0, 13, s*15.5), 2.1, .8, "gunmetal", sides=8)
        _fastener(base, (0, 13.45, s*15.5), 1.55)
        _plate(base, 0, 6, [(17.5, 12), (22, 7.5), (22, 9.5), (18, 13.5)], "armor", "carbon", a)
        for z in (18.6, 20):
            _plate(base, 0, 5.5, [(z, 31-z), (z+.7, 30.3-z), (z+.7, 31.2-z), (z, 31.9-z)],
                   "gunmetal", "armor", a)
        # Doors deploy at the sides as a pair of upturned mandibles.
        for sign in (-1, 1):
            x, z = s*16.7, sign*15.4
            m.disk(base, (x, 1.4, z), 6.1, 2.7, "team", sides=6)
            m.disk(base, (x, 3, z), 5.1, 1.1, "carbon", sides=6)
            m.bar(base, (x, 3, z), (s*14.6, 9, sign*10), 3.1, "gunmetal")
            _piston(base, (x+s*3.7, 3, z), (x+s*3.6, 10, sign*10), 1.15, sides=6)
            _fastener(base, (x, 3.6, z+sign*3.4), .95)
            _feed(base, [(s*9,5,sign*12), (s*10, 8, sign*16),
                         (s*13.5,10,sign*16), (s*15, 11, sign*13)], .75)
        _plate(base, s*17.2, 5.6, [(-15, 5), (12, 5), (16, 11), (9, 17), (-10, 17), (-16, 12)], "armor", "silver")
        _plate(base, s*20, 2, [(-13, 8), (11, 8), (15, 11), (9, 15), (-10, 15)], "team")
        _plate(base, s*17, 5, [(-10, 16), (6, 16), (-7, 21), (-14, 21)], "gunmetal", "team")
        _plate(base, s*17, 4, [(5, 16), (15, 11), (16, 18), (12, 23)], "armor", "silver")
        _plate(base, s*17, 4.4, [(11, 17), (15, 15), (15, 18), (12, 21)], "carbon", "team")
        _plate(base, s*17, 3.6, [(-7, 18), (2, 17), (2, 18.2), (-7, 21.5)], "gunmetal", "carbon")
        for z in (-6.2, -4.3, -2.4, -.5):
            y = 18.9-.355*z
            _plate(base, s*17, 3.9, [(z, y-1), (z+1, y-1), (z+1, y), (z, y+.35)], "carbon", "armor")
        for x in (-1, 1):
            _fastener(base, (s*17+x*1.4, 21, -9), .78)
        for z in (-9, -6, -3):
            _plate(base, s*21, .6, [(z, 9), (z+1.6, 9), (z+4, 14), (z+2.4, 14)], "carbon")
        for x, r, color in ((21.3, 3.5, "carbon"), (22, 2.6, "silver"), (22.6, 1.6, "gunmetal")):
            m.disk(base, (s*x, 11.5, 8), r, .9, color, "x", 8)

    yaw, pitch, slide = _mount(base, 46, (0, 0, 16), (8.4, 0, 0))
    m.disk(yaw, (0, -34, 0), 9, 2.6, "armor", sides=12)
    m.disk(yaw, (0, -35, 0), 9.5, .75, "carbon", sides=12)
    m.box(yaw, (-1, -7, -11.8), (10, 2.4, 5.6), "gunmetal")
    # Paired hydraulics on the back of the mast. Armoured conduits protect
    # the cabling that runs alongside the front faces of the lift links.
    for s in (-1, 1):
        _piston(yaw, (s*3-1,-34,-7), (s*3-1,-7,-13), 1.24)
        _feed(yaw, [(-1+s*5, -34, 5), (-1+s*8, -30, 4.6),
                    (-1+s*8, -16, 2), (-1+s*6.6, -11, 1), (-1+s*3, -8, -4)], .75)
        _feed(yaw, [(-1+s*6, -34, -6), (-1+s*7, -29, -7),
                    (-1+s*7, -13, -10), (-1+s*6, -6, -10)], .54, "copper")
    # Reverse rake and overhanging neck, like a scorpion ready to strike.
    _plate(yaw, -1, 9, [(-6, -34), (5, -34), (0, -6), (-11, -6)], "gunmetal", "carbon")
    for i in range(4):
        z, y = -5.8-i*1.2, -33+i*6.45
        _plate(yaw, -1, 13, [(z, y), (z+10, y), (z+9.6, y+5), (z-2, y+6)], "team", "armor")
        _plate(yaw, -1, 13.6, [(z-.2, y+1), (z+5, y+1), (z+1, y+5), (z-1.4, y+5)], "carbon", "team")
        _plate(yaw, -1, 7, [(z, y+.8), (z+11, y+.8), (z+11, y+3.7), (z, y+4.5)], "gunmetal")
        _plate(yaw, -1, 4.5, [(z+9, y+1.5), (z+11.4, y+1.5), (z+11.4, y+2.8), (z+9, y+2.8)], "red")
        for side in (-1, 1):
            m.disk(yaw, (-1 + 7*side, y+3, z+2), 1.25, .7, "armor", "x", 6)
            m.disk(yaw, (-1 + 7.4*side, y+3, z+2), .75, .45, "carbon", "x", 6)
            m.box(yaw, (-1+6.6*side, y+4.45, z+6.9), (.5,.8,4), "gunmetal")
            m.box(yaw, (-1+6.6*side, y+2.2, z+7.3), (.5,2.1,2.9), "armor")
    _plate(yaw, -2.7, 10.8, [(-11,-10), (-1,-9), (4,-3), (2,4), (-7,6), (-14,0)], "carbon", "team")
    _plate(yaw, -3, 11.4, [(-13, 0), (-6, -3), (1, -2), (4, 3), (-5, 8), (-11, 6)], "team", "armor")
    _plate(yaw, -3, 5, [(-11, 4), (3, 2), (-4, 8.5), (-11, 7)], "gunmetal", "team")
    for x, r, color in ((-9, 4, "armor"), (-9.6, 3, "carbon"), (-10.3, 2, "red")):
        m.disk(yaw, (x, 0, -3), r, .85, color, "x", 10)

    m.box(yaw, (-3, 7.6, -6.6), (5.3, .9, 6), "gunmetal")
    m.box(yaw, (-3, 8.3, -6.6), (4.7, .55, 5.7), "carbon")
    for z in (-8.8, -7.35, -5.9, -4.45):
        m.box(yaw, (-3, 8.7, z), (4.6, .7, .64), "armor")
    m.box(yaw, (-3, 2, 3.3), (6.2, 4.3, 2.4), "gunmetal")
    m.box(yaw, (-3, 2.5, 4.65), (5.6, 2, .65), "carbon")
    for x in (-4.6, -2.8):
        m.disk(yaw, (x, 2.5, 5.1), .7, .55, "red", "z", 8)
    for z in (-8.4,-3.6):
        m.disk(yaw, (-9.1, 4.3, z), .75, .9, "carbon", "x", 6)

    # A single faceted launcher with a recessed incandescent triangular sight.
    m.disk(pitch, (0, 0, 0), 4, 12, "gunmetal", "x", 8)
    m.disk(slide, (0, 0, 1), 5.3, 21, "carbon", "z", 8)
    _plate(slide, 0, 11, [(-10, -3), (7, -4), (12, .5), (8, 6), (-6, 6), (-11, 2)], "team", "gunmetal")
    _plate(slide, 0, 7, [(-7, 4), (11, 2), (12, 4), (6, 7), (-7, 7)], "armor", "team")
    m.box(slide, (0, 7, -3.1), (5.5, .45, 6.4), "carbon")
    for z in (-5.35, -3.85, -2.35, -.85):
        m.box(slide, (0, 7.4, z), (5, .55, .6), "armor")
    m.box(slide, (0, 7, 3.45), (6.9, .45, 4.7), "gunmetal")
    m.box(slide, (0, 7.3, 3.45), (6.5, .4, 4.25), "team")
    for side in (-1, 1):
        for z in (2.35, 4.55):
            _fastener(slide, (side*2.45, 7.5, z), .51)
        m.box(slide, (side*4.5, 6.1, 0), (1.25, .6, 10), "armor")
        m.box(slide, (side*5.5, 1.5, 6.7), (.6, 4.6, 3.5), "carbon")
        for y in (.3, 1.55, 2.8):
            m.box(slide, (side*5.9, y, 6.7), (.45, .5, 2.9), "armor")
    for x, r, color in ((5.8, 4.7, "gunmetal"), (6.6, 3.4, "silver"), (7.3, 2.5, "team")):
        m.disk(pitch, (x, 0, 0), r, 1, color, "x", 8)
    for z, r, depth, color in ((-10, 4, 3, "armor"), (-12, 3, 1.5, "amber"),
                               (11.5, 5.8, 2, "armor"), (13, 5.5, 1.6, "gunmetal"),
                               (14, 4.4, 1, "red"), (14.6, 3.5, 1, "carbon")):
        m.disk(slide, (0, 0, z), r, depth, color, "z", 8)
    m.ring(slide, (0, 0, 15.5), 3.3, .65, 1.1, "armor", "z", 8)
    m.disk(slide, (0, 0, 15.4), 2.2, .8, "hot", "z", 3)
    for s in (-1, 1):
        _plate(slide, s*4, 2.8, [(4, -4), (8, -7), (18, -3), (10, -3)], "team", "silver")
    return base
