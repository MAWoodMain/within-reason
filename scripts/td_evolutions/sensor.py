"""Watchtower. A two-tier rotating phased array on an armoured signal mast."""
from math import pi, sin, cos

import mesh as m


def _foundation(base):
    uv = m.palette
    for y0, y1, r0, r1, finish in (
            (0, 2, 16.5, 16.5, "carbon"),
            (2, 4, 16.5, 15, "armor"),
            (4, 11, 14.4, 12.6, "gunmetal"),
            (11, 12, 12.6, 12.6, "gold"),
            (12, 17, 12.3, 9.5, "team"),
            (17, 18, 9.5, 9.5, "silver")):
        base.add_prism(8, r0, r1, y0, y1, uv_side=uv(finish), phase=pi/8)
    for i in range(4):
        a = i*pi/2
        def turn(p):
            x, y, z = p
            return x*cos(a)-z*sin(a), y, x*sin(a)+z*cos(a)
        # Four faceted buttresses flank the lift, each with a lit status bar.
        base.add_tapered_box(-5, 5, 9, 16, 1, -3.8, 3.8, 4, 12, 15,
                             uv("carbon"), uv("silver"), uv("team"), turn)
        base.add_box(-3.8, 3.8, 3, 6, 14.9, 15.9, uv("gunmetal"), transform=turn)
        base.add_box(-2.6, 2.6, 3.9, 5.1, 15.8, 16, uv("cyan"), transform=turn)
        for x in (-4, 4):
            m.bar(base, turn((x, 2, 15)), turn((x*.8, 15, 11.5)), .7, "silver", sides=6)
        base.add_tapered_box(-1.8, 1.8, 13.8, 14.7, 7, -1, 1, 12.45, 13.2, 12.5,
                             uv("gold"), transform=turn)
        m.bar(base, turn((7.2, 15, 0)), turn((3.1, 34, 0)), 1.65, "armor", 1)
    m.disk(base, (0, 19.2, 0), 7.4, 2.5, "carbon")
    m.disk(base, (0, 20.8, 0), 6.5, 1, "cyan")
    m.bar(base, (0, 21, 0), (0, 32, 0), 6.8, "gunmetal", 4.8)
    m.disk(base, (0, 32, 0), 5.3, 2, "gold")


def _array(rotor, y, size, direction):
    """Build a bowed dish of sealed wedge panels, each with its own scan lines."""
    uv = m.palette
    def at(x, h, z):
        return direction*x*size, y+h*size, direction*(z+10)*size

    # The receiver sits at the focus of the dish on a tripod.
    for x, h in ((-15, -5.6), (15, -5.6), (0, 10)):
        surface = -5.8 + 9*(x/27)**2 - .34*h
        m.bar(rotor, at(x, h, surface-.35), at(0, 6, 13.8), .52*size, "gold", sides=6)
    for z, radius, depth, finish in ((13, 3.5, 3.5, "carbon"), (15, 3, 1.2, "silver"),
                                     (16, 2.2, 1.2, "cyan")):
        m.disk(rotor, at(0, 6, z), radius*size, depth*size, finish, "z", 10)

    # Upper contour echoes the original clipped arch. Panels tilt skyward.
    n = 12
    for i in range(n):
        def point(p):
            dx, t, depth = p
            u = (i + dx)*2/n - 1
            h = -6 + t*(18 - 9*u*u)
            return at(27*u, h, -5.8 + 9*u*u - .34*h + depth)

        def panel(left, right, bottom, top, near, far, finish):
            rotor.add_box(left, right, bottom, top, near, far, uv(finish), transform=point)

        if i in (0, n-1):
            panel(0, 1, -.12, 1.12, -3, 1, "team")
            panel(.13, .87, .16, .82, .85, 1.25, "carbon")
            panel(.33, .67, .25, .73, 1.2, 1.4, "amber")
            continue
        panel(0, 1, 0, 1, -2, 0, "gunmetal")
        panel(.045, .955, .08, .92, -1, .18, "carbon")
        for j in range(5):
            h = .13 + .16*j
            panel(.1, .9, h, h+.085, .08, .29, "cyan" if (i+j)%3 else "silver")
        panel(0, 1, .9, 1.05, -2.6, .8, "team")
        panel(0, 1, .98, 1.055, -2.8, .95, "silver")
        panel(0, 1, -.04, .07, -2.3, .5, "gold")
        panel(.08, .92, .15, .84, -2.4, -1.7, "armor" if i%3 else "team")
    for x in (-17, 17):
        m.bar(rotor, at(0, 0, -10), at(x, 5, -5.3), 1.5*size, "carbon", .9*size)
        m.bar(rotor, at(0, 0, -10), at(x, -5.7, -1.8), 1.5*size, "silver", .9*size)
    m.disk(rotor, at(0, 0, -6), 4.9*size, 10*size, "team", "z", 10)
    m.disk(rotor, at(0, 0, -1), 3.8*size, .75*size, "carbon", "z", 10)
    m.disk(rotor, at(0, 0, -.5), 2.65*size, .65*size, "cyan", "z", 10)
    m.disk(rotor, at(0, 0, -11), 3.8*size, 1.3*size, "gold", "z", 10)


def sensor():
    base = m.PieceMesh("base")
    _foundation(base)
    rotor = m.make_piece(base, "rotor", (0, 32.5, 0))
    m.bar(rotor, (0, 0, 0), (0, 42, 0), 4.2, "carbon", 2.6, 10)
    for h, r in ((2, 5), (20, 4.2), (32, 3.6)):
        m.disk(rotor, (0, h, 0), r, 2, "team", sides=10)
        m.disk(rotor, (0, h+1.4, 0), r*.95, .8, "cyan", sides=10)
    for s in (-1, 1):
        m.bar(rotor, (s*4, 3, 0), (s*3, 36, 0), .65, "silver", sides=6)
    _array(rotor, 13, .63, -1)
    _array(rotor, 40, 1, 1)
    m.bar(rotor, (0, 42, 0), (0, 55, -3), 1.5, "armor", .85)
    m.disk(rotor, (0, 55, -3), 1.7, 1, "gold", sides=8)
    m.disk(rotor, (0, 56.4, -3), 1.2, 2, "amber", sides=8)
    return base
