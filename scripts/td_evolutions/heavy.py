"""Starbreaker and Event Horizon, articulated heavy beam towers (+Z forward)."""

from math import cos, pi, sin

import mesh as m


def _panel(piece, lower, upper, shell, deck=None, face=None, angle=0):
    """An armor slab spanning two horizontal sections (x, y, z, width, depth)."""
    def bounds(section):
        x, y, z, width, depth = section
        return x-width/2, x+width/2, z-depth/2, z+depth/2, y

    def turn(point):
        x, y, z = point
        return x*cos(angle) + z*sin(angle), y, z*cos(angle) - x*sin(angle)

    piece.add_tapered_box(*bounds(lower), *bounds(upper), m.palette(shell),
                          m.palette(deck or shell), m.palette(face or shell), turn)


def _drum(piece, y0, y1, r0, r1, shell, deck=None, sides=8):
    piece.add_prism(sides, r0, r1, y0, y1, phase=pi/sides,
                    uv_side=m.palette(shell), uv_cap=m.palette(deck or shell))


def _socket(piece, x, y, z, radius, light):
    """Side-mounted geared bearing with a keyed service plug."""
    sign = 1 if x > 0 else -1
    for offset, scale, material in ((0, 1, "carbon"), (1.6, .87, "armor"),
                                    (2.5, .66, "gunmetal"), (3, .42, "carbon")):
        m.disk(piece, (x + offset*sign, y, z), radius*scale, 1.9, material, "x", 10)
    m.box(piece, (x+4*sign, y, z), (.5, radius*.42, radius*.1), light)
    for i in range(4):
        phase = pi/4 + i*pi/2
        m.disk(piece, (x+3.4*sign, y+radius*.53*sin(phase), z+radius*.53*cos(phase)),
               radius*.078, .62, "silver", "x", 6)


def _grille(piece, x, y, z, width, depth, count):
    """Replaceable vent cartridge with vertical heat sink fins and end clips."""
    m.box(piece, (x, y, z), (width, 1.1, depth), "carbon")
    spacing = (depth - 1)/count
    for i in range(count):
        mid = z + (i - (count-1)/2)*spacing
        m.box(piece, (x, y+.62, mid), (width-.9, .53, spacing*.42), "gunmetal")
    for side in (-1, 1):
        m.box(piece, (x+side*width*.5, y+.42, z), (.46, .9, depth), "armor")


def _line(piece, points, radius, material):
    """Rigid bent pipe. The socket cuffs cap each mitre."""
    for a, b in zip(points, points[1:]):
        m.bar(piece, a, b, radius, material, sides=6)
    for pt in points[1:-1]:
        m.disk(piece, pt, radius*1.25, radius*2.3, "gunmetal", "z", 6)


def _ram(piece, start, end, radius):
    """Polished piston rods with telescoping sleeves and locking collars."""
    def point(t):
        return tuple(a + (b-a)*t for a, b in zip(start, end))

    m.bar(piece, start, end, radius*.54, "silver", sides=6)
    m.bar(piece, start, point(.56), radius, "gunmetal", sides=8)
    m.bar(piece, point(.44), point(.58), radius*1.09, "armor", sides=8)
    m.bar(piece, point(.89), end, radius*.95, "carbon", sides=6)


def anni():
    """Pulsar's gold battery doors and rising neck carry a forked beam lens."""
    base = m.PieceMesh("base")
    _drum(base, 0, 4, 33, 32, "carbon", "armor")
    _drum(base, 4, 30, 28, 24, "gunmetal")
    _drum(base, 30, 33, 25, 25, "team", "silver")
    _drum(base, 33, 40, 24, 19, "armor", "carbon")
    for quadrant in range(4):
        a = quadrant*pi/2
        for side in (-1, 1):
            x = 9*side
            _panel(base, (x, 2, 25, 16, 13), (x, 30, 22, 13, 12),
                   "armor", "silver", "carbon", a)
            _panel(base, (x, 7, 31, 10, 1.5), (x, 27, 29, 9, 1.5),
                   "silver", "silver", "gunmetal", a)
            _panel(base, (x, 10, 31.5, 3.7, 1), (x, 26, 30, 3.7, 1),
                   "hazard", angle=a)
            for y in (12, 24):
                z = 31.47 - (y-10)*.095
                _panel(base, (x, y, z, 9, 1.06), (x, y+.75, z-.07, 9, 1.06),
                       "armor", angle=a)
            _panel(base, (x, 30, 22, 12, 11), (x, 36, 20, 10, 10),
                   "team", "team", angle=a)
            _panel(base, (x, 35.8, 21, 9, 7), (x, 36.4, 21, 8, 6),
                   "carbon", "gunmetal", angle=a)
            for dx in (-2.7, 2.7):
                cap = ((x+dx)*cos(a)+22*sin(a), 36.5, 22*cos(a)-(x+dx)*sin(a))
                m.disk(base, cap, .64, .7, "silver", sides=6)
            for y in (4, 6, 8):
                _panel(base, (x, y, 31, 8, 2), (x, y+1, 31, 8, 2), "armor", angle=a)
        b = a + pi/4
        _panel(base, (0, 1, 31, 12, 9), (0, 28, 24, 6, 7),
               "carbon", "silver", "team", b)
        _panel(base, (0, 3, 35, 5, 2), (0, 24, 28, 3, 2),
               "gunmetal", "armor", "gunmetal", b)
        for r, y in ((35, 5), (29, 23)):
            m.bar(base, (r*sin(b), y, r*cos(b)), ((r+1.2)*sin(b), y, (r+1.2)*cos(b)),
                  1.6, "silver", sides=6)
        # Exposed feed lines from the four corner buttresses to the lift.
        for bearing in (b-.1, b+.1):
            radial = sin(bearing), cos(bearing)
            start = (25*radial[0], 26, 25*radial[1])
            knee = (19*radial[0], 40, 19*radial[1])
            end = (14*radial[0], 58, 14*radial[1])
            m.bar(base, start, knee, 1.45, "silver")
            m.bar(base, knee, end, 1.1, "armor")
            m.disk(base, knee, 1.65, 3, "gunmetal", sides=8)
        _panel(base, (0, 35, 16, 11, 8), (0, 55, 10, 8, 6),
               "silver", "ceramic", "team", a)
        _panel(base, (0, 37, 19, 7, 1.7), (0, 51, 14, 4, 1.6),
               "gunmetal", "armor", "armor", a)
    _drum(base, 38, 58, 14, 11, "carbon")
    for y in (44, 49, 54):
        _drum(base, y, y+1.6, 14, 14, "armor" if y != 49 else "cyan")
    _drum(base, 56, 60, 14, 19, "gunmetal", "silver")
    _drum(base, 60, 62, 19, 19, "carbon")

    yaw = m.make_piece(base, "yaw", (0, 62, 0))
    _drum(yaw, 0, 5, 19, 23, "team", "carbon")
    for s in (-1, 1):
        _panel(yaw, (15*s, 2, 0, 10, 24), (17*s, 21, 0, 7, 15),
               "gunmetal", "silver", "team")
        _panel(yaw, (15*s, 5, 11, 6, 2), (17*s, 17, 8, 3, 2),
               "carbon", "armor", "gunmetal")
        _socket(yaw, 20*s, 19, 0, 8, "cyan")

    pitch = m.make_piece(yaw, "pitch", (0, 19, 0))
    m.disk(pitch, (0, 0, 0), 7, 34, "armor", "x")
    m.disk(pitch, (0, 0, -3), 12, 29, "gunmetal", "z", 10)
    for s in (-1, 1):
        _panel(pitch, (8*s, 3, -5, 11, 30), (8*s, 12, -9, 8, 24),
               "armor", "team", "silver")
        # Swept heat vanes and a narrow aerial above the breech.
        _panel(pitch, (10*s, 9, -13, 5, 16), (12*s, 15, -19, 3.7, 9),
               "team", "gunmetal", "armor")
        _grille(pitch, 8*s, 12, -4, 5.7, 12, 7)
        for y in (-5, -2, 1):
            m.box(pitch, (9.5*s, y, -12), (3, 1.3, 8), "armor")
        for z in (-1, 1):
            _ram(yaw, (19.5*s, 4, z*10), (20.5*s, 16, z*4), 1.55)
        _line(pitch, [(6*s, 10, -15), (6*s, 15, -14), (3*s, 15, -10),
                      (3*s, 15, 1), (5*s, 10, 5)], .7, "copper")
    # Retractable comms mast and optics pack flank the pressure manifold.
    m.disk(pitch, (-10, 15, -18), 1.4, 2.7, "silver", sides=8)
    m.bar(pitch, (-10, 16, -18), (-10, 27, -20), .61, "carbon", .26)
    m.disk(pitch, (-10, 27, -20), .65, 1, "red", sides=6)
    m.box(pitch, (11, 15, -18), (4, 3.8, 5), "armor")
    m.disk(pitch, (11, 16, -15), 1.1, 2, "carbon", "z", 8)
    m.disk(pitch, (11, 16, -13.9), .71, .5, "cyan", "z", 8)
    m.box(pitch, (0, 12, -5), (6, 2, 23), "carbon")
    m.disk(pitch, (0, 13, -4), 1.8, 18, "armor", "z", 8)
    for z in (-11, -7, -3, 1):
        m.disk(pitch, (0, 13, z), 2.05, 1.2, "gunmetal", "z", 8)
    for z in (-8, 0):
        m.box(pitch, (0, 15.65, z), (9, .98, 1.05), "silver")
        for x in (-4, 4):
            m.box(pitch, (x, 13.7, z), (.85, 4, 1.4), "gunmetal")
    for z in (-18, 8):
        m.disk(pitch, (0, 0, z), 11.4, 2, "silver", "z", 10)
    m.disk(pitch, (0, 0, -19.5), 8, 1.6, "team", "z", 10)
    m.disk(pitch, (0, 0, -20.5), 5.4, 1, "carbon", "z", 10)
    for i in (-2, -1, 0, 1, 2):
        m.box(pitch, (i*1.8, 0, -21), (.86, 9-abs(i), 1.5), "armor")

    recoil = m.make_piece(pitch, "recoil")
    # A continuous exposed plasma core within three split accelerator stages.
    m.disk(recoil, (0, 0, 21), 4.2, 27, "carbon", "z")
    for z in (17, 27):
        m.disk(recoil, (0, 0, z), 4.6, 2.6, "cyan", "z", 12)
    for z, r in ((12, 10), (22, 9), (32, 8)):
        m.ring(recoil, (0, 0, z), r-2, 3.7, 3.4, "gunmetal", "z", 12)
        m.ring(recoil, (0, 0, z+2), r-2, 3, 1, "armor", "z", 12)
        m.box(recoil, (0, r-.3, z), (6, 1.5, 3.5), "armor")
        for x in (-1.7, 1.7):
            m.disk(recoil, (x, r+.5, z), .7, .66, "carbon", sides=6)
    for s in (-1, 1):
        _panel(recoil, (9*s, -4, 22, 5, 29), (9*s, 4, 23, 5, 31),
               "team", "silver", "gunmetal")
        _panel(recoil, (8*s, -3.9, 39, 5, 12), (8*s, 4, 37, 4, 9),
               "silver", "ceramic", "team")
        for y in (-1.6, 1.6):
            m.bar(recoil, (11.5*s, y, 11), (11.5*s, y, 35), .76, "gunmetal", sides=6)
        for z in (17, 27):
            m.box(recoil, (9*s, 4.3, z), (3.2, 1.1, 7.6), "gunmetal")
            m.box(recoil, (9*s, 4.9, z), (1.2, .5, 5.8), "hazard")
        for z in (12, 22, 32):
            m.box(recoil, (9*s, 0, z), (7.6, 9, 1.5), "armor")
            m.disk(recoil, (12.9*s, 0, z), 1.65, 1.2, "silver", "x", 6)
    m.disk(recoil, (0, 0, 35), 5, 3, "silver", "z", 12)
    m.disk(recoil, (0, 0, 37), 4, 2, "cyan", "z", 12)
    m.disk(recoil, (0, 0, 38.2), 2.4, 1, "hot", "z", 10)
    m.make_piece(recoil, "muzzle", (0, 0, 39))
    return base


def _battery(base, suffix, height, depth, radius, light):
    """Independent azimuth decks with an outboard pitch pivot."""
    yaw = m.make_piece(base, "yaw"+suffix, (0, height, 0))
    pitch = m.make_piece(yaw, "pitch"+suffix, (0, 0, depth))
    recoil = m.make_piece(pitch, "recoil"+suffix)
    _drum(yaw, -radius-1, -radius+2, 17, 20, "armor")
    _drum(yaw, -radius+2, radius-2, 21, 21, "gunmetal", "armor")
    _drum(yaw, radius-2, radius, 21, 17, "armor", "carbon")
    _drum(yaw, -radius+2, -radius+3, 21.35, 21.35, "carbon")
    # Exhaust vanes on the back of each rotating deck.
    m.box(yaw, (0, 0, -20), (19, radius*1.25, 3), "carbon")
    for i in range(-2, 3):
        m.box(yaw, (i*3.6, 0, -22), (1.8, radius, 2.4), "armor")
    for s in (-1, 1):
        m.box(yaw, (s*10, 0, -19), (2.5, radius*1.15, 4), "gunmetal")
        m.box(yaw, (s*10, radius*.35, -21), (1.7, 1, 1), light)
    return yaw, pitch, recoil


def doom():
    """Bulwark's three stacked lasers with a coronagraph on the main array."""
    base = m.PieceMesh("base")
    _drum(base, 0, 4, 33, 33, "carbon", "silver")
    _drum(base, 4, 36, 30, 25, "gunmetal")
    _drum(base, 36, 40, 26, 22, "armor", "carbon")
    _drum(base, 40, 97, 14, 14, "carbon")
    for quadrant in range(4):
        a = quadrant*pi/2
        # Broad redoubt shields above alternating recessed grille banks.
        _panel(base, (0, 3, 26, 19, 12), (0, 33, 22, 17, 12),
               "silver", "armor", "carbon", a)
        for i in range(5):
            y = 6+i*4
            z = 32-(y-3)*4/30
            _panel(base, (0, y, z, 15, .6), (0, y+2, z, 15, .8),
                   "gunmetal", "armor", "armor", a)
        _panel(base, (0, 24, 27, 19, 10), (0, 39, 22, 17, 9),
               "armor", "silver", "team", a)
        _panel(base, (0, 30, 29, 10, 3), (0, 33, 28, 10, 3), "carbon", angle=a)
        _panel(base, (0, 31, 30, 7, 1.5), (0, 32, 29.6, 7, 1.5), "red", angle=a)
        a += pi/4
        _panel(base, (0, 1, 32, 17, 9), (0, 8, 30, 16, 11),
               "carbon", "armor", "team", a)
        _panel(base, (0, 6, 30, 9, 8), (0, 36, 21, 6, 7),
               "gunmetal", "silver", "team", a)
        _panel(base, (0, 8, 33, 5, 1.6), (0, 26, 27, 3, 1.8),
               "armor", "silver", "gunmetal", a)
        for b in (a-.18, a+.18):
            start = (32*sin(b), 7, 32*cos(b))
            end = (22*sin(b), 34, 22*cos(b))
            m.bar(base, start, end, 1.65, "silver")
            m.bar(base, start, (28*sin(b), 18, 28*cos(b)), 2.3, "gunmetal")
            m.disk(base, (28*sin(b), 18, 28*cos(b)), 2.45, 2, "armor", sides=6)

    # Twin outriggers feeding the light red tracking laser.
    low, elbow, red = _battery(base, "3", 53, 20, 8, "red")
    m.disk(elbow, (0, 0, 0), 3.5, 34, "armor", "x")
    m.box(red, (0, 0, 5), (22, 5, 5), "carbon")
    for s in (-1, 1):
        _panel(low, (18*s, -6, 6, 8, 29), (17*s, 6, 8, 8, 30),
               "team", "armor", "silver")
        _socket(low, 21*s, 0, 16, 5, "red")
        m.box(low, (21*s, 0, 1), (2.6, 9, 11), "gunmetal")
        for y in (-2, 2):
            m.box(low, (22*s, y, 1), (1.5, 1.4, 9), "armor")
        m.disk(red, (10*s, 0, 8), 3.6, 15, "silver", "z", 8)
        m.disk(red, (10*s, 0, 13), 4.2, 4, "gunmetal", "z", 8)
        m.disk(red, (10*s, 0, 16), 2.7, 2, "carbon", "z", 8)
        m.disk(red, (10*s, 0, 17), 1.2, 1, "red", "z", 8)
    m.disk(red, (0, 0, 9), 3.8, 8, "gunmetal", "z", 8)
    m.disk(red, (0, 0, 13), 2.4, 2, "red", "z", 8)
    m.make_piece(red, "muzzle3", (0, 0, 14))

    # Intermediate green laser with a rectangular induction cage.
    mid, elbow, green = _battery(base, "2", 73, 22, 10, "lime")
    m.disk(elbow, (0, 0, 0), 5, 27, "gunmetal", "x")
    for s in (-1, 1):
        _panel(mid, (15*s, -8, 6, 13, 31), (15*s, 8, 6, 9, 37),
               "armor", "silver", "team")
        _socket(mid, 20*s, 0, 15, 7, "lime")
        _grille(mid, 15*s, 8, 2, 6, 14, 6)
        _ram(mid, (21*s, -5, -9), (22*s, 1, 11), 1.5)
        m.box(green, (6*s, 0, 9), (3, 9, 19), "armor")
        m.box(green, (6*s, 0, 10), (4, 2.1, 19), "gunmetal")
        m.box(green, (6*s, 0, 16), (5, 11, 4), "gunmetal")
        m.box(green, (6*s, 1, 18), (2, 1.3, 1.4), "lime")
    m.disk(green, (0, 0, 8), 5.8, 17, "carbon", "z", 8)
    m.disk(green, (0, 0, 18), 5, 4, "armor", "z", 8)
    m.disk(green, (0, 0, 20), 3, 2, "lime", "z", 8)
    m.make_piece(green, "muzzle2", (0, 0, 21))

    # Main beam. A heavy arched housing frames a dark center and bright halo.
    _drum(base, 84, 88, 15, 15, "armor")
    top, elbow, blue = _battery(base, "", 104, 22, 15, "cyan")
    _drum(top, 15, 17, 16, 14, "armor", "gunmetal")
    _drum(top, 17, 18, 12, 11, "carbon")
    # Access hatch, reinforcing ribs and armored feed pipes.
    _panel(top, (0, 17, -1, 11, 24), (0, 19, -1, 10, 21), "armor", "team")
    _grille(top, 0, 19, -5, 7, 10, 5)
    m.box(top, (0, 19, 5), (7, .9, 6), "carbon")
    m.box(top, (0, 19.6, 5), (5.8, .8, 4.8), "gunmetal")
    m.box(top, (0, 20, 5), (3.6, .9, .8), "silver")
    m.disk(elbow, (0, 0, 0), 9, 33, "carbon", "x")
    for s in (-1, 1):
        _panel(top, (17*s, -12, 5, 12, 30), (18*s, 4, 5, 13, 39),
               "gunmetal", "team", "team")
        _panel(top, (18*s, 4, 5, 13, 39), (11*s, 14, 3, 13, 29),
               "armor", "team", "team")
        _panel(top, (14*s, 9, -7, 10, 24), (18*s, 19, -14, 8, 14),
               "team", "armor", "gunmetal")
        _grille(top, 18*s, 19, -14, 6, 12, 6)
        _line(top, [(9*s, 15, -11), (9*s, 19, -8), (9*s, 19, 7),
                    (7*s, 15, 14), (7*s, 11, 17)], .95, "armor")
        for z in (-5, 4):
            m.box(top, (9*s, 18, z), (3.4, 5.6, 1.4), "gunmetal")
            m.disk(top, (9*s, 21, z), .73, .9, "silver", sides=6)
        _socket(top, 24*s, 0, 8, 10, "cyan")
        # Reinforced rear radiator stacks and contrasting edge lights.
        _panel(top, (20*s, -7, -9, 8, 12), (20*s, 7, -10, 8, 13),
               "gunmetal", "armor")
        for i in range(4):
            m.box(top, (23*s, -4.5+i*3, -10), (4, 1.5, 9), "silver")
        _panel(top, (17*s, -9, 21, 9, 2), (17*s, 4, 24, 11, 2),
               "carbon", "armor", "gunmetal")
        _panel(top, (17*s, 4, 24, 11, 2), (12*s, 12, 19, 9, 2),
               "carbon", "armor", "team")
        for y in (-5, -2, 1):
            m.box(top, (17*s, y, 24+.24*y), (7, 1.3, 3), "armor")
    m.disk(blue, (0, 0, 6), 10, 16, "gunmetal", "z", 12)
    m.disk(blue, (0, 0, 12), 10.8, 3.5, "armor", "z", 12)
    m.disk(blue, (0, 0, 16), 8, 8, "carbon", "z", 12)
    m.ring(blue, (0, 0, 20), 10, 5, 5, "gunmetal", "z", 16)
    m.ring(blue, (0, 0, 23), 9, 1.6, 2.5, "cyan", "z", 16)
    m.ring(blue, (0, 0, 20), 5.7, 1.6, 2.5, "violet", "z", 16)
    for i in range(6):
        a = i*pi/3
        m.bar(blue, (11*sin(a), 11*cos(a), 19), (11*sin(a), 11*cos(a), 24),
              1.55, "silver", 1.1, sides=6)
    m.make_piece(blue, "muzzle", (0, 0, 24))
    return base
