"""Armada Scattershot and Cortex Sunder Cannon articulated plasma batteries."""

from math import cos, pi, sin

import mesh as m


def _armor(piece, foot, crown, side, top=None, front=None, angle=0):
    """Sloped plate between two (x, y, z, width, depth) sections."""
    def span(section):
        x, y, z, w, d = section
        return x - w / 2, x + w / 2, z - d / 2, z + d / 2, y

    def turn(point):
        x, y, z = point
        return x*cos(angle) + z*sin(angle), y, z*cos(angle) - x*sin(angle)

    piece.add_tapered_box(*span(foot), *span(crown), m.palette(side),
                          m.palette(top or side), m.palette(front or side), turn)


def _collar(piece, y0, y1, r0, r1, side, top, sides=8):
    piece.add_prism(sides, r0, r1, y0, y1, phase=pi / sides,
                    uv_side=m.palette(side), uv_cap=m.palette(top))


def _feed(pitch, x, y, cortex):
    """Open breech trough with a seated round between bolted armor rails."""
    m.box(pitch, (x, y, -.5), (9.8, .35, 18), "carbon")
    for s in (-1, 1):
        a = x + s * 3.65
        _armor(pitch, (a, y, -.5, 2.6, 18), (a, y+2.4, -.9, 2, 16),
               "armor", "team", "gunmetal")
        for z in (-7, 5.5):
            m.disk(pitch, (a, y+2.48, z), .55, .26, "gunmetal", sides=6)
        m.box(pitch, (a, y+2.52, 3), (2.1, .3, .44), "silver")
    m.disk(pitch, (x, y+.7, -4), 1.52, 6, "copper" if cortex else "brass", "z", 8)
    m.disk(pitch, (x, y+.7, -7), 1.78, .8, "armor", "z", 8)
    m.disk(pitch, (x, y+.7, -1.75), 1.61, .54, "hazard", "z", 8)
    m.bar(pitch, (x, y+.7, -1), (x, y+.7, 2), 1.48, "silver", .4, 8)
    # Raised fins around the black convector well ahead of the loading slot.
    for z in (2.5, 3.9, 5.3, 6.7, 8.1):
        _armor(pitch, (x, y, z, 4.9, .74), (x, y+1.7, z-.55, 4.7, .55),
               "gunmetal", "armor")


def _return_line(yaw, side, y):
    """Elbowed return line with flared couplings below the bearing."""
    a = 16 * side
    b = 19 * side
    route = [(a, 3, -6), (b, 4, -8), (b, y-4, -10), (b, y, -9), (a, y, -5)]
    for start, end in zip(route, route[1:]):
        m.bar(yaw, start, end, .72, "carbon", sides=6)
    for point in route[1:-1]:
        m.disk(yaw, point, 1.07, 1.1, "armor", sides=6)


def _axle(yaw, x, y, color):
    for shift, radius, depth, finish in (
        (-2.2, 6.6, 5.2, "carbon"), (0.6, 5.9, 1.5, "armor"),
        (1.6, 5, 1.2, "gunmetal"), (2.3, 3.6, .6, color),
        (2.8, 2.5, .8, "carbon"), (3.3, 1.7, .6, "silver")
    ):
        m.disk(yaw, (x + (shift if x > 0 else -shift), y, 0),
               radius, depth, finish, "x", 10)
    _return_line(yaw, 1 if x > 0 else -1, y)
    for i in range(6):
        angle = pi*i/3
        stud = (x + (2.3 if x > 0 else -2.3), y+4.2*sin(angle), 4.2*cos(angle))
        m.disk(yaw, stud, .42, .44, "silver", "x", 6)


def _cluster(recoil, x):
    """Three short exposed plasma channels terminate in one flared muzzle."""
    m.disk(recoil, (x, 0, 13), 5.6, 11, "armor", "z", 12)
    m.disk(recoil, (x, 0, 18.9), 5.9, 2.4, "carbon", "z", 12)
    m.disk(recoil, (x, 0, 25.2), 4.7, 11, "gunmetal", "z", 12)
    # Pressure bands and an inset axial coolant pipe along the barrel seam.
    for z in (12, 15.2, 17, 20.2):
        m.disk(recoil, (x, 0, z), 5.95, .65, "brass" if z == 20.2 else "gunmetal", "z", 12)
    for side in (-1, 1):
        m.box(recoil, (x+4.55*side, 0, 25), (1, 3.8, 11.5), "carbon")
        m.disk(recoil, (x+5*side, 0, 25), .8, 10, "brass", "z", 6)
        for z in (21, 28):
            m.disk(recoil, (x+5*side, 0, z), 1.3, 1, "armor", "z", 6)
        m.box(recoil, (x + 3.4*side, 3.45, 24.5), (1.6, 1.4, 11), "silver")
    m.box(recoil, (x, 4.4, 24.5), (3.4, 1.4, 11.2), "armor")
    m.box(recoil, (x, 5.14, 24.5), (1.85, .35, 11), "carbon")
    m.disk(recoil, (x, 5.3, 24.6), .58, 10, "silver", "z", 6)
    m.disk(recoil, (x, 0, 30.2), 6, 2.6, "gunmetal", "z", 12)
    m.disk(recoil, (x, 0, 33.7), 6.3, 4.8, "gunmetal", "z", 12)
    for side in (-1, 1):
        m.box(recoil, (x+4*side, 4.5, 33.5), (1.2, 1.15, 4.6), "armor")
    m.ring(recoil, (x, 0, 36.3), 5.85, 1.4, 1.5, "armor", "z", 12)
    m.disk(recoil, (x, 0, 36.35), 5.16, .95, "carbon", "z", 12)
    for dx, dy in ((0, 2.65), (-2.34, -1.35), (2.34, -1.35)):
        m.ring(recoil, (x+dx, dy, 37), 1.77, .64, 1.7, "silver", "z", 8)
        m.disk(recoil, (x+dx, dy, 37.04), 1.46, .42, "gunmetal", "z", 8)
        m.disk(recoil, (x+dx, dy, 37.31), .84, .3, "amber", "z", 8)


def guard():
    """Scattershot. An eight-ribbed armored bastion with paired tri-bore guns."""
    base = m.PieceMesh("base")
    _collar(base, 0, 2, 25, 25, "carbon", "armor")
    _collar(base, 2, 3, 24.5, 24.4, "armor", "gunmetal")
    _collar(base, 3, 14.6, 22.5, 17.9, "gunmetal", "silver")
    for i in range(8):
        angle = i * pi / 4
        _armor(base, (0, 2, 18, 11, 10), (0, 15.5, 15, 6.9, 8),
               "armor", "gunmetal", "carbon", angle)
        _armor(base, (0, 3, 22.3, 9.2, 2.3), (0, 13.7, 18.9, 5.7, 2.2),
               "gunmetal", "armor", "team", angle)
        _armor(base, (0, 13.9, 18, 5.8, 3.4), (0, 15.9, 17.8, 5.8, 3.4),
               "brass", "hazard", "armor", angle)
        m.disk(base, (17.7*sin(angle), 16, 17.7*cos(angle)), .84, .4, "carbon", sides=6)
        for r, y in ((22.7, 5.5), (22.15, 7.2), (21.61, 8.9)):
            _armor(base, (0, y, r, 5, .75), (0, y+.65, r-.21, 4.6, .75),
                   "carbon", "armor", angle=angle)
        a = angle + pi/8
        m.bar(base, (22.7*sin(a), 3, 22.7*cos(a)),
              (18.5*sin(a), 14, 18.5*cos(a)), 1, "silver", sides=6)
    m.disk(base, (0, 15.2, 0), 16.5, 2, "carbon")
    m.disk(base, (0, 16.4, 0), 16.2, .9, "brass")
    yaw = m.make_piece(base, "yaw", (0, 17, 0))
    _collar(yaw, -.3, 2.3, 17, 16, "gunmetal", "armor", 12)
    # A three-lens rangefinder sits between the trunnions.
    _armor(yaw, (0, 2, 11, 15, 7), (0, 5.3, 11, 11, 5.3),
           "gunmetal", "armor")
    for x in (-3.5, 0, 3.5):
        m.disk(yaw, (x, 3.7, 14.4), 1.38, 2, "carbon", "z", 8)
        m.disk(yaw, (x, 3.7, 15.5), .9, .6, "cyan", "z", 8)
    pitch = m.make_piece(yaw, "pitch", (0, 14, 0))
    recoil = m.make_piece(pitch, "recoil")
    for side in (-1, 1):
        _armor(yaw, (13*side, 1, 0, 7, 18), (16*side, 16, 0, 5.8, 11),
               "armor", "gunmetal", "silver")
        _axle(yaw, 18*side, 14, "brass")
        for y in (4, 6, 8):
            z = 9.2 - (y-1) * 3.5/15
            _armor(yaw, ((13+.2*y)*side, y, z, 4, .8),
                   ((13+.2*y)*side, y+.9, z-.21, 4, .8), "carbon", "armor")
        for z in (-5, 5):
            m.bar(yaw, (16*side, 1, z), (19*side, 13, z), 1.15, "silver")
            m.bar(yaw, (16*side, 1, z), (17.5*side, 7, z), 1.7, "carbon")
        x = side*7
        _armor(pitch, (x, -6.1, 0, 11.6, 19), (x, 1, 0, 13.9, 25),
               "gunmetal", "armor", "brass")
        _armor(pitch, (x, 1, 0, 13.9, 25), (x, 7.9, 0, 10, 19),
               "silver", "armor", "armor")
        _feed(pitch, x, 7.95, False)
        for sx in (-1, 1):
            m.box(pitch, (x+5.45*sx, 7.35, -.5), (.46, .88, 17.3), "gunmetal")
        _armor(pitch, (x, 6, 10, 10.3, .9), (x, 7.9, 9.44, 9.2, .9),
               "gunmetal", "silver")
        m.disk(pitch, (x, 0, -12), 5.7, 3.4, "gunmetal", "z", 12)
        m.ring(pitch, (x, 0, -13.8), 4, 1.1, .9, "brass", "z", 12)
        _cluster(recoil, x)
        m.make_piece(recoil, "muzzle" if side == -1 else "muzzle2", (x, 0, 38))
    return base


def _anchor(base, angle):
    """Recessed ram held between two team-painted armor ribs."""
    _armor(base, (0, 0, 20.5, 14, 12), (0, 3, 20, 14, 12),
           "carbon", "armor", angle=angle)
    _armor(base, (0, 3, 20, 12, 11), (0, 9, 19, 12, 10),
           "gunmetal", "silver", angle=angle)
    _armor(base, (0, 4, 25.3, 3, 1.6), (0, 9, 23.8, 3, 1.6),
           "carbon", angle=angle)
    for y in (4.4, 6.2, 8):
        z = 26.1 - (y-4)*.3
        _armor(base, (0, y, z, 2.9, .7), (0, y+.66, z-.2, 2.9, .7),
               "armor", angle=angle)
    for s in (-1, 1):
        x = 3.7*s
        _armor(base, (x, 3, 21.5, 5.4, 10.3), (x, 12, 19, 4.3, 8),
               "team", angle=angle)
        _armor(base, (x, 12, 19, 4.3, 8), (x, 13, 18.8, 4.3, 8),
               "gunmetal", "silver", angle=angle)
        _armor(base, (x, 12.8, 18.5, 3.2, 5.6), (x, 13.4, 18.5, 3.2, 5.6),
               "carbon", angle=angle)
        for z in (16.7, 20.3):
            m.disk(base, (x*cos(angle) + z*sin(angle), 13.5,
                          z*cos(angle) - x*sin(angle)), .68, .43, "armor", sides=6)
        # Stepped fracture seam on the reactive armor.
        _armor(base, (x, 6.7, 25.19, 5, .48), (x, 7.4, 24.9, 4.9, .48),
               "carbon", "silver", angle=angle)


def _siege_tube(recoil, x):
    """Segmented heat jacket, under-barrel return cylinders and a split brake."""
    m.disk(recoil, (x, 0, 19), 4.2, 21, "gunmetal", "z", 10)
    m.disk(recoil, (x, 0, 19.8), 4.35, 11, "copper", "z", 10)
    for z in (14, 17, 20, 23, 26):
        m.disk(recoil, (x, 0, z), 4.9, 2, "armor", "z", 10)
    for s in (-1, 1):
        m.bar(recoil, (x + 2.7*s, -4.1, 9), (x + 2.7*s, -4.1, 26),
              1.1, "silver", sides=6)
        m.disk(recoil, (x+2.7*s, -4.1, 16), 1.55, 7.8, "carbon", "z", 8)
        m.disk(recoil, (x+2.7*s, -4.1, 20), 1.67, .9, "armor", "z", 8)
    m.box(recoil, (x, 4.7, 19), (2.2, 1.5, 19.8), "carbon")
    m.disk(recoil, (x, 5.3, 19.6), .65, 17, "silver", "z", 6)
    for z in (13.5, 20.2, 26.2):
        m.box(recoil, (x, 5.55, z), (2.5, 1.2, 1), "armor")
    m.disk(recoil, (x, 0, 28.9), 5.5, 2.6, "carbon", "z", 8)
    m.disk(recoil, (x, 0, 32.5), 4.9, 6.5, "armor", "z", 8)
    m.disk(recoil, (x, 0, 35.9), 5.6, 2.6, "gunmetal", "z", 8)
    m.disk(recoil, (x, 0, 37.3), 4.2, .8, "carbon", "z", 8)
    m.ring(recoil, (x, 0, 37.8), 3, 1, .4, "armor", "z", 10)
    m.disk(recoil, (x, 0, 37.85), 1.68, .45, "amber", "z", 10)
    for s in (-1, 1):
        _armor(recoil, (x+5*s, -4, 33, 2.5, 10),
               (x+5*s, 4, 34.5, 2.5, 13), "gunmetal", "silver", "armor")
        m.box(recoil, (x+5*s, 4.1, 34), (1.78, .55, 11), "carbon")
        for z in (30, 38.5):
            m.disk(recoil, (x+5*s, 4.4, z), .55, .42, "armor", sides=6)
        for z in (30, 32.8, 35.6):
            m.box(recoil, (x+6.28*s, 0, z), (.28, 5.6, 1.6), "carbon")
            m.box(recoil, (x+6.47*s, 0, z), (.2, 3.6, .71), "copper")


def pun():
    """Sunder Cannon. Four armored outriggers and twin furnace-fed howitzers."""
    base = m.PieceMesh("base")
    _collar(base, 0, 2, 24.6, 24.6, "carbon", "armor")
    _collar(base, 2, 9, 24, 21, "gunmetal", "silver")
    _collar(base, 9, 10, 20, 20, "carbon", "armor")
    for i in range(4):
        _anchor(base, pi/4 + i*pi/2)
        # Rectangular heat exchangers face the gaps between the four anchors.
        for j in range(-3, 4):
            _armor(base, (2*j, 3, 21.7, 1.3, 2.2), (2*j, 8, 19.9, 1.3, 2.2),
                   "carbon", "silver", "carbon", i*pi/2)
    m.disk(base, (0, 10.5, 0), 17, 1.5, "armor")
    yaw = m.make_piece(base, "yaw", (0, 11, 0))
    _collar(yaw, 0, 2.8, 18, 17, "carbon", "gunmetal", 12)
    # Nose shield with a recessed heat strip under each barrel.
    _armor(yaw, (0, 2, 12, 15, 6), (0, 6, 11, 19, 5),
           "gunmetal", "armor", "carbon")
    for x in (-4.5, 4.5):
        _armor(yaw, (x, 3.8, 14.25, 6.6, .7), (x, 5, 13.8, 7.4, .7), "red")
    pitch = m.make_piece(yaw, "pitch", (0, 15, 0))
    recoil = m.make_piece(pitch, "recoil")
    for s in (-1, 1):
        # Angular counterweight and a high, canted side shield over the axle.
        _armor(yaw, (14*s, 1, -1, 6, 17), (16*s, 16, -1, 5, 14),
               "gunmetal", "armor")
        _armor(yaw, (16*s, 14, -.5, 5.4, 16), (17*s, 24, -4, 4, 11),
               "armor", "silver", "team")
        _axle(yaw, 18*s, 15, "red")
        m.box(yaw, (17*s, 24.2, -4), (3, .55, 9.4), "team")
        m.box(yaw, (17*s, 24.6, -5.2), (2.8, .5, 6), "carbon")
        for z in (-7.5, -6, -4.5, -3):
            m.box(yaw, (17*s, 25, z), (2.81, .66, .75), "armor")
        m.bar(yaw, (17*s, 4, 8.5), (17*s, 14, 5), 1.2, "silver")
        m.bar(yaw, (17*s, 7.5, 7.3), (17*s, 8.5, 6.95), 2.25, "armor")
        m.bar(yaw, (17*s, 4, 8.5), (17*s, 8, 7.1), 2.1, "carbon")
        x = 7*s
        _armor(pitch, (x, -6.3, 0, 10.8, 17), (x, 3.3, 2, 13.4, 22),
               "carbon", "armor", "gunmetal")
        _armor(pitch, (x, 3.3, 2, 13.4, 22), (x, 7, -.5, 10, 20),
               "gunmetal", "armor", "silver")
        _feed(pitch, x, 7.01, True)
        # Spaced deflector over the nose, anchored on two black rails.
        _armor(pitch, (x, 4.8, 11.8, 9, 1.6), (x, 8.4, 9.3, 8, 1.1),
               "carbon", "armor")
        _armor(pitch, (x, 5.4, 11.8, 7, 1.1), (x, 7.6, 10.1, 6, 1),
               "armor", "silver", "team")
        # Dorsal capacitor and furnace outlets at the back of each breech.
        m.box(pitch, (x, 1.6, -10.7), (11, 13, 5), "armor")
        m.box(pitch, (x, 1.6, -13), (9, 11, 2), "carbon")
        for y in (-2, .5, 3, 5.5):
            m.box(pitch, (x, y, -14), (7, .75, .5), "copper")
            m.box(pitch, (x, y+.8, -14), (7, .6, 1.4), "gunmetal")
        for dx in (-4, 4):
            m.disk(pitch, (x+dx, 1.5, -14.25), .52, 10, "armor", sides=6)
            for y in (-3, 6):
                m.disk(pitch, (x+dx, y, -14.25), .86, 1, "gunmetal", sides=6)
        _siege_tube(recoil, x)
        m.make_piece(recoil, "muzzle" if s == -1 else "muzzle2", (x, 0, 39))
    return base
