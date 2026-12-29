"""Union command and experimental machinery. Dimensions are in world elmos."""
from math import cos, sin, pi
from factory import box, cable, cyl, mesh, piece, rod

BASE = "base"
SIDES = (-1, 1)


def power_button(p, y, z, r):
    """Moulded power symbol, visible from overhead."""
    arc = [(r*sin(i*pi/12), y, z+r*cos(i*pi/12)) for i in range(-9, 10)]
    cable(p, "black", arc, r*.18)
    rod(p, "black", (0, y, z), (0, y, z-r*1.18), r*.18)


def warning(p, y, z, r):
    """Rear high voltage sticker."""
    for k, mat in enumerate(("black", "yellow")):
        d = r*(1-k*.16)
        mesh(p, mat, [(x*d, y+h*d, z-k*.04) for x, h in [(-1, -.7), (0, 1), (1, -.7)]]
             + [(0, y, z+.25)], [(0, 1, 2), (0, 3, 1), (1, 3, 2), (2, 3, 0)])
    cable(p, "black", [(.12*r, y+.46*r, z-.11), (-.16*r, y, z-.11),
                       (.16*r, y, z-.11), (-.12*r, y-.45*r, z-.11)], .074*r)


def dial(p, x, y, z, radius):
    """Pressure meter with a needle buried in the red."""
    for mat, r, offset in (("chrome", 1, 0), ("black", .87, .15), ("ivory", .76, .22)):
        cyl(p, mat, (x, y, z + radius*offset), radius*r, radius*.38, "z")
    for i in range(7):
        a = pi*i/6
        def mark(r):
            return x+r*radius*cos(a), y+r*radius*sin(a), z+.42*radius
        rod(p, "red" if i <= 1 else "black", mark(.52), mark(.72), .04*radius, 4)
    rod(p, "red", (x, y, z+.46*radius), (x+.52*radius, y+.35*radius, z+.46*radius), .08*radius)
    cyl(p, "dark", (x, y, z+.5*radius), .19*radius, .11*radius, "z", 8)


def wheel(x, y, z, side, r):
    for mat, radius, depth, offset in (
            ("rubber", 1, .88, 0), ("steel", .73, .22, .4), ("yellow", .61, .16, .5),
            ("dark", .38, .2, .57), ("chrome", .21, .18, .65)):
        cyl(BASE, mat, (x+side*offset*r, y, z), r*radius, r*depth, "x", 16)
    for i in range(12):
        a = pi*i/6
        box(BASE, "black", (x, y+cos(a)*r, z+sin(a)*r), (.92*r, .08*r, .23*r), rot=(a, 0, 0))
        if i % 2 == 0:
            cyl(BASE, "black", (x+side*.59*r, y+.48*r*cos(a), z+.48*r*sin(a)),
                .065*r, .064*r, "x", 6)


def forklift():
    box(BASE, "dark", (0, 6, -1), (18, 8, 24), 1.3)
    box(BASE, "team", (0, 10, -1), (20, 5, 25), 1)
    box(BASE, "yellow", (0, 10, -12), (17, 6, 4), 1)
    box(BASE, "dark", (0, 9, -14), (10, 3, .6))
    for y in (8, 9, 10):
        box(BASE, "steel", (0, y, -14.4), (9, .42, .4))
    cyl(BASE, "black", (0, 13, -1), 8.8, 2, n=24)
    cyl(BASE, "chrome", (0, 13.6, -1), 8.4, .52, n=24)
    for s in SIDES:
        for z in (-7.8, 6.2):
            wheel(10.4*s, 5, z, s, 4.9)
        box(BASE, "yellow", (10*s, 11, -.9), (7.1, 2.1, 23), .8)
        box(BASE, "hazard", (13.6*s, 11, -.9), (.22, 1.4, 9))
        box(BASE, "red", (6.4*s, 10.6, -14), (2.3, 1.8, .5), .2)
        # Lift rails, hydraulic rams and forks
        x = 6.7*s
        box(BASE, "dark", (x, 8.1, 12), (2.7, 13, 2.5), .3)
        box(BASE, "yellow", (x, 8.3, 13.3), (2.1, 12.2, .51))
        cyl(BASE, "steel", (x-2*s, 5.8, 12.5), .83, 7.1)
        cyl(BASE, "chrome", (x-2*s, 11, 12.5), .54, 4)
        box(BASE, "steel", (x, 5.2, 14.2), (2.7, 7, 1.3), .25)
        box(BASE, "steel", (x, 2.05, 18.4), (2.7, 1.22, 9.4), .2)
        box(BASE, "yellow", (x, 2.05, 22.7), (2.77, 1.28, .95))
        box(BASE, "black", (x, 13.9, 13.35), (3.3, 2.2, 1.8), .35)
        box(BASE, "amber", (x, 13.9, 14.31), (2.3, 1.2, .35))
    box(BASE, "dark", (0, 8, 14), (15.5, 3.6, 1.4), .4)
    box(BASE, "hazard", (0, 8, 14.8), (14.3, 2.4, .26))


def foreman():
    forklift()
    t = "turret"
    piece(t, (0, 14, -1))
    piece("gun", (12.6, 20.5, -1), t)
    piece("flare", (12.6, 20.5, 14.8), "gun")
    piece("nano", (0, 21.5, 12.4), t)
    # Espresso boiler, grille and control island
    box(t, "teal", (0, 20, -4), (17, 12, 12), 1.5)
    box(t, "chrome", (0, 15, -.5), (17, 2, 18), .65)
    box(t, "black", (0, 16, 5), (13, .35, 6))
    for i in range(-5, 6):
        box(t, "steel", (i*1.1, 16.2, 5), (.56, .3, 5.4))
    box(t, "ivory", (0, 26, -1), (19, 7, 18), 1.2)
    box(t, "team", (0, 29.2, -1), (18.7, 1.6, 17.7), .7)
    box(t, "black", (0, 26, 8), (12, 5.2, .9), .4)
    for s in SIDES:
        box(t, "amber", (s*2.86, 26, 8.5), (3.71, 1.8, .35), rot=(0, -.26*s, 0))
        for y, mat in ((25, "teal"), (27.2, "red")):
            cyl(t, mat, (7.4*s, y, 8.1), .78, .55, "z", 10)
        for i in range(4):
            box(t, "dark", (9.52*s, 26, i*1.25-5), (.25, 3.1, .69))
        box(t, "team", (8*s, 19, 1), (1.7, 7.8, 7.1), .48)
        cyl(t, "steel", (7*s, 20, -10), 2.11, 10.5)
        cyl(t, "copper", (7*s, 25, -10), 1.73, 1.7)
        cable(t, "orange", [(7*s, 25.6, -10), (7*s, 27, -11.6),
                             (4*s, 27.5, -12), (3*s, 23, -12), (3*s, 21, -9.1)], .41)
    # Portafilter handle doubles as the construction emitter.
    cyl(t, "dark", (0, 22.4, 5), 3, 1)
    cyl(t, "chrome", (0, 21.35, 5), 2.41, 1.46)
    cyl(t, "copper", (0, 20.2, 5), 1.1, 1)
    cyl(t, "black", (0, 21.5, 9.25), .77, 5.5, "z")
    cyl(t, "cyan", (0, 21.5, 12), .84, .6, "z")
    cyl(t, "ivory", (0, 17.8, 5.2), 2, 2.82)
    cyl(t, "black", (0, 19.23, 5.2), 1.65, .12)
    cable(t, "ivory", [(-1.7, 18.9, 5.2), (-3.5, 18.9, 5.2),
                       (-3.5, 17, 5.2), (-1.7, 17, 5.2)], .33)
    # High-pressure steam lance with heat shield
    rod(t, "steel", (-13.5, 21, -1), (13.5, 21, -1), 2.4)
    dial(t, -11.5, 21.5, .7, 3.5)
    cable(t, "chrome", [(-11.5, 19, -1), (-12, 16, -1), (-14, 15, 2),
                        (-14, 14.5, 8), (-13, 12, 11)], .68)
    cyl(t, "black", (-14, 14.77, 5.2), 1, 4, "z")
    for mat, r, z, length in (("steel", 3, .2, 10), ("team", 3.38, .2, 6),
                              ("yellow", 2.8, 6.5, 4), ("chrome", 2.25, 9.7, 3.4),
                              ("black", 2.8, 12.7, 3), ("copper", 2.84, 13, .63),
                              ("amber", 1.81, 14.35, .4)):
        cyl("gun", mat, (12.6, 20.5, z), r, length, "z", 12)
    for i in range(3):
        cyl("gun", "black", (12.6, 20.5, i*1.25+5.2), 2.87, .52, "z", 12)
    cable("gun", "orange", [(12.6, 23, -2), (12.6, 25, 1), (12.6, 24.5, 5.7),
                            (12.6, 23, 7)], .42)
    # Grinder cap, beacon, antenna
    for y, mat, r, h in ((30, "steel", 5, 1), (31.3, "glass", 4, 2.4), (32.73, "dark", 4.6, .8)):
        cyl(t, mat, (0, y, -1), r, h)
    warning(t, 19.3, -10.06, 3.6)
    cyl(t, "ivory", (0, 33.14, -1), 3.55, .21)
    power_button(t, 33.25, -1, 2.26)
    cyl(t, "black", (-6.3, 30.5, 4.77), 1.9, 1.4)
    cyl(t, "amber", (-6.3, 32, 4.77), 1.41, 2.7, bevel=.32)
    rod(t, "steel", (7, 29.4, -7), (8, 35, -7), .27)
    cyl(t, "red", (8, 35, -7), .46, 1)


def cleaver(angle, lift):
    """Folded blade with a swept tip, ground bevel and two hex fasteners."""
    def point(x, y, z):
        return cos(angle)*x+sin(angle)*z, 34+lift*y, -sin(angle)*x+cos(angle)*z
    outline = [(10, 0, -5), (28, 0, -7), (42, 8, -4), (51, 14, 9),
               (38, 8, 5), (27, 0, 6), (10, 0, 4)]
    faces = [(0, 1, 5, 6), (1, 2, 4, 5), (2, 3, 4)]
    mesh("rotor", "steel", [point(x, y+h, z) for h in (-1.5, 1.5) for x, y, z in outline],
         faces + [tuple(i+7 for i in face) for face in faces]
         + [(i, (i+1)%7, (i+1)%7+7, i+7) for i in range(7)])
    for i in range(3):
        a, b = outline[i], outline[i+1]
        mesh("rotor", "chrome",
             [point(x, y+h, z+shift) for x, y, z in (a, b)
              for h, shift in ((-1.5, 0), (1.5, 0), (0, -4 if x < 50 else -.15))],
             [(0, 1, 2), (3, 5, 4), (0, 1, 4, 3), (1, 2, 5, 4), (2, 0, 3, 5)])
    box("rotor", "yellow", point(21, 0, 0), (12, 4.2, 12), .6, (0, angle, 0))
    box("rotor", "hazard", point(24.5, 0, 0), (3.8, 4.5, 12), rot=(0, angle, 0))
    for z in (-3, 3):
        cyl("rotor", "dark", point(20, 0, z), 1.48, 5, n=6)


def blender():
    piece("flare", (0, 34, 51))
    piece("rotor", (0, 34, 0))
    box(BASE, "dark", (0, 11, 0), (48, 15, 45), 4)
    for s in SIDES:
        for z in (-15.3, 0, 15.3):
            wheel(s*24, 7.6, z, s, 7.4)
        box(BASE, "team", (s*24, 17, 0), (15, 5, 49), 2)
        box(BASE, "hazard", (s*31.55, 17, 0), (.5, 3, 22))
        for z in (-23, 23):
            box(BASE, "black", (s*24, 16, z), (12, 7, 6), 1.5)
            box(BASE, "amber" if z > 0 else "red", (s*24, 16, z*1.13), (8, 3, 1), .35)
    cyl(BASE, "teal", (0, 20, 0), 24, 14, n=24, bevel=2)
    cyl(BASE, "steel", (0, 25.2, 0), 22, 3, n=24)
    box(BASE, "dark", (0, 17.5, -24), (15, 13, 3), 1)
    warning(BASE, 17, -25.6, 6.2)
    box(BASE, "ivory", (0, 16, 22.5), (33, 16, 8), 3)
    dial(BASE, 0, 16, 27, 7.4)
    for side in SIDES:
        for i, mat in enumerate(("teal", "orange", "red")):
            box(BASE, mat, (side*11.5, 12.3+3.7*i, 26.5), (5.7, 3, 2), .5)
        cable(BASE, "orange", [(side*12, 21, -18), (side*22, 22, -22),
                               (side*28, 12, -17), (side*29, 10, -21)], 1.4)
    # The safety interlock has been bridged. The cutting assembly spins outside the jug.
    cyl(BASE, "chrome", (0, 34, 0), 12, 19, n=24)
    cyl("rotor", "dark", (0, 34, 0), 17, 12, n=24, bevel=1.8)
    for y in (30, 38):
        cyl("rotor", "amber", (0, y, 0), 17.3, 1, n=24)
    for i in range(4):
        cleaver(pi*(.125+i*.5), 1 if i%2 else -1)
    # Tapered, smoked glass jar. Axial flutes, measurement ticks and a steel spout.
    n = 12
    vertices = [(r*sin(2*pi*(i+.5)/n), y, r*cos(2*pi*(i+.5)/n))
                for y, r in ((46, 16), (90, 27)) for i in range(n)]
    mesh(BASE, "glass", vertices, [tuple(range(n)), tuple(range(n, 2*n))]
         + [(i, (i+1)%n, (i+1)%n+n, i+n) for i in range(n)])
    for i in range(n):
        rod(BASE, "teal" if i%2 else "chrome", vertices[i], vertices[i+n], 1 if i%2 else 1.4)
    for i in range(10):
        y = 52+i*3.5
        box(BASE, "ivory", (0, y, (16+(y-46)*.25)*cos(pi/n)), (8 if i%2 else 4, 1, 1))
    for y, mat, r, h in (
            (44, "steel", 20, 5), (47, "team", 19, 4), (49, "amber", 18.7, 1.3),
            (88, "chrome", 27.5, 3), (90.8, "black", 28.5, 3), (93, "teal", 28, 4),
            (95, "team", 24, 3), (97, "steel", 12, 3), (99, "yellow", 10, 2.5)):
        cyl(BASE, mat, (0, y, 0), r, h, n=24, bevel=.48)
    power_button(BASE, 100.33, 0, 6.3)
    # Oversized insulated handle on the right.
    cable(BASE, "ivory", [(20, 85, 0), (32, 85, 0), (38, 79, 0),
                          (35, 61, 0), (28, 54, 0), (14, 54, 0)], 4, 8)
    rod(BASE, "rubber", (38, 79, 0), (35, 61, 0), 4.75)
    for s in SIDES:
        rod(BASE, "ivory", (-23, 89, 10*s), (-36, 92, 1.5*s), 2)
        cable(BASE, "copper", [(14*s, 45, -10), (19*s, 50, -15),
                               (23*s, 82, -21), (13*s, 89, -18)], 1.2)
