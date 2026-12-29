"""The Union's mobile appliance line. World coordinates in elmos, +Z forward."""
from math import cos, sin, tau
from factory import box, cyl, rod, cable, torus, piece, mesh

SIDES = (-1, 1)


def chassis(span, radius, spacing, half_count, tracked=True):
    """Motor bogies with exposed sprockets, armored fenders and a floating turntable."""
    b = "base"
    length = 2 * (spacing * half_count + radius)
    width = span * .5
    box(b, "dark", (0, radius*1.4, 0), (span*1.65, radius*1.5, length*.91), 1.25)
    for s in SIDES:
        x = s*span
        if tracked:
            box(b, "rubber", (x, radius, 0), (width-.15, 2*radius, length-2*radius))
        for i in range(-half_count, half_count + 1):
            z = i*spacing
            if not tracked or abs(i) == half_count:
                cyl(b, "rubber", (x, radius, z), radius, width, "x", 12)
                # Wide tread bars wrap the exposed ends of the track.
                for k in range(12):
                    a = tau*k/12
                    if tracked and cos(a)*i < .01:
                        continue
                    box(b, "dark", (x, radius*(1-sin(a)*.92), z+radius*cos(a)*.96),
                        (width+.34, radius*.29, radius*.16), rot=(a, 0, 0))
            cyl(b, "steel", (x+s*width*.48, radius, z), radius*.76, .8, "x", 10)
            cyl(b, "yellow" if i == 0 else "dark", (x+s*(width*.48+.51), radius, z),
                radius*.48, .45, "x", 6)
            cyl(b, "chrome", (x+s*(width*.48+.81), radius, z), radius*.17, .27, "x", 6)
        y = radius*2 + .72
        box(b, "teal", (x, y, 0), (width+1, 1.8, length), .73)
        for end in SIDES:
            box(b, "team", (x, y+.17, end*length*.35), (width+1.2, 1.7, length*.27), .48)
            box(b, "amber" if end > 0 else "red", (x, y, end*length*.5), (width*.6, 1, .4))
    box(b, "hazard", (0, radius*1.62, length*.457), (span, radius*.64, .5))
    cyl(b, "steel", (0, 2*radius, 0), span*.84, 3)
    cyl("turret", "yellow", (0, 2*radius+1.65, 0), span*.76, 1)


def dial(p, x, y, z, r):
    cyl(p, "black", (x, y, z), r, .6, "z", 12)
    cyl(p, "chrome", (x, y, z+.48), r*.82, .58, "z", 12)
    rod(p, "red", (x, y, z+.81), (x+r*.45, y+r*.52, z+.81), r*.11, 5)


def spin():
    """The entire washing machine slews. The drum bearings double as a Gatling drive."""
    t, g, d = "turret", "gun", "drum"
    piece(t, (0, 8, 0))
    piece(g, (0, 16, 8), t)
    piece(d, (0, 16, 10), g)
    piece("flare", (0, 16, 22), d)
    chassis(11, 3.1, 6, 2)
    box(t, "ivory", (0, 17.7, 0), (19.5, 19.4, 18), 1.25)
    box(t, "teal", (0, 25, 8.65), (19, 4, 2), .56)
    box(t, "team", (0, 27.38, -.15), (19.5, 1, 18.8), .48)
    box(t, "black", (-2, 25, 9.7), (6, 2.3, .6))
    for x in (-3.6, -1.9):
        box(t, "cyan", (x, 25, 10), (.72, 1.47, .22))
    for x in (4.5, 6.5):
        cyl(t, "amber", (x, 25, 9.9), .62, .65, "z", 8)
    dial(t, -7, 25, 9.8, 1.5)
    # Porthole bezel, dark interior, illuminated seal and the six barrel assembly.
    cyl(t, "dark", (0, 16, 9), 7.4, 1.5, "z", 24)
    torus(t, "chrome", (0, 16, 10), 6.4, .88, "z")
    cyl(t, "glass", (0, 16, 10), 5.68, .76, "z", 20)
    cyl(g, "cyan", (0, 16, 10.48), 4.65, .5, "z")
    for z, r, mat in ((11, 4.18, "dark"), (13, 3.44, "yellow"), (19, 3.52, "steel")):
        cyl(d, mat, (0, 16, z), r, 1.16, "z")
    cyl(d, "dark", (0, 16, 15), 1.5, 9, "z", 8)
    for i in range(6):
        angle = tau*i/6
        x, y = cos(angle)*2.37, 16 + sin(angle)*2.37
        cyl(d, "steel", (x, y, 15), .91, 9, "z", 8)
        cyl(d, "black", (x, y, 20.38), .98, 2, "z", 8)
        cyl(d, "orange", (x, y, 21.4), .55, .15, "z", 8)
    for s in SIDES:
        box(t, "teal", (s*9.77, 16, -2), (1.2, 11, 10), .46)
        for y in (13, 15, 17):
            box(t, "black", (s*10.42, y, -2), (.16, 1, 7))
        box(t, "hazard", (s*10.41, 20, -2), (.2, 2.2, 8))
        cable(t, "copper", [(s*9, 12, -4), (s*12, 12, -5), (s*12, 15, -10),
                            (s*9, 22, -11), (s*6, 22, -8)], .65)
    # Detergent tray, filler cap and drain hoses on the back.
    box(t, "ivory", (0, 27.91, 4.8), (15, .43, 2))
    box(t, "teal", (-4, 27.93, -2.3), (7, .61, 9), .27)
    box(t, "dark", (-4, 28.27, .42), (5, .16, 1.24))
    box(t, "hazard", (-4, 28.27, -4.1), (5.6, .16, 2.64))
    cyl(t, "black", (4.1, 28.12, -2.8), 3.14, .54, n=12)
    cyl(t, "ivory", (4.1, 28.6, -2.8), 2.48, .62, n=10)
    box(t, "teal", (4.1, 28.98, -2.8), (1, .42, 4), rot=(0, .46, 0))
    box(t, "dark", (0, 17, -9.06), (13.7, 13.75, .92), .42)
    for i in range(5):
        box(t, "steel", (0, 13.9+i*1.46, -9.62), (8.8, .65, .54))
    cable(t, "yellow", [(-4, 22, -9), (-4, 22, -11), (-1, 17, -12),
                          (4, 12, -11), (4, 12, -9)], .51)


def toast(p, x, h):
    """Broad rounded crust and toasted face, projecting through the slot."""
    profile = [(-5.4, -4), (5.4, -4), (5.4, 0), (6.42, .42), (6.65, 1.34),
               (6.14, 2.34), (4.85, 2.92), (2.4, 3.31), (-2.4, 3.31),
               (-4.85, 2.92), (-6.14, 2.34), (-6.65, 1.34), (-6.42, .42), (-5.4, 0)]
    n = len(profile)
    faces = [tuple(range(n)), tuple(reversed(range(n, 2*n)))]
    faces.extend((i, i+n, (i+1) % n+n, (i+1) % n) for i in range(n))
    for mat, scale, thickness in (("copper", 1, 1.12), ("yellow", .86, 1.17)):
        verts = [(x+s*thickness, h+y*scale, z*scale) for s in SIDES for z, y in profile]
        mesh(p, mat, verts, faces)
    for s in SIDES:
        for y, z, r in ((1.75, 2, .38), (.76, .5, .26), (1.37, -2.5, .31)):
            cyl(p, "copper", (x+s*1.18, h+y, z), r, .08, "x", 6)


def toaster():
    """Twin glowing slots, two pieces of toast and an oversized ignition lever."""
    t, g = "turret", "gun"
    piece(t, (0, 9, 0))
    piece(g, (0, 14, 8), t)
    piece("flare", (0, 14, 19), g)
    chassis(11, 3.5, 10.4, 1, False)
    box(t, "dark", (0, 10.2, 0), (19, 2.7, 23), .8)
    box(t, "teal", (0, 15, 0), (18.5, 11.4, 22), 2.1)
    box(t, "chrome", (0, 20.3, 0), (16.8, 1, 20), .46)
    for s in SIDES:
        x = s*3.85
        box(t, "black", (x, 20.82, 0), (5.32, .26, 17))
        box(t, "orange", (x, 20.99, 0), (3.96, .16, 15))
        # Crown and crust on each slice, with one just starting to pop up.
        toast(t, x, 21.6+s*1.05)
        box(t, "ivory", (s*9.12, 15.2, 0), (1.3, 7.9, 16), .6)
        box(t, "black", (s*9.83, 15.2, -2), (.27, 6.85, 1.35))
        box(t, "red", (s*11, 17, -2), (3.96, 1.85, 4.54), .72)
        box(t, "team", (s*9.82, 15.2, 4.4), (.33, 7, 4))
        dial(t, s*6, 15.1, 11, 1.57)
        cable(t, "yellow", [(s*7, 12, -9), (s*7, 12, -12), (s*5, 17, -13),
                            (s*4, 18, -10)], .65)
    for z, r, depth, mat in ((11, 4, 2, "black"), (13, 3.5, 3, "steel"),
                             (15, 2.7, 3, "orange"), (16.7, 3.3, 2, "dark"),
                             (17.9, 2.8, .6, "yellow"), (18.3, 2.3, .44, "black"),
                             (18.59, 1.5, .3, "amber")):
        cyl(g, mat, (0, 14, z), r, depth, "z", 12)
    for i in range(6):
        angle = tau*i/6
        cyl(g, "dark", (3*cos(angle), 14+3*sin(angle), 15.23), .46, 2.35, "z", 6)
    box(t, "hazard", (0, 18.74, 10.93), (9, 1.23, .3))
    cyl(t, "red", (0, 14.8, -11.75), 2.12, 11.6, "x", 12, .45)
    for s in SIDES:
        cyl(t, "dark", (s*3.37, 14.8, -11.75), 2.27, 1.28, "x", 12)
    box(t, "hazard", (0, 14.8, -13.85), (4.8, 1.79, .22))


def fridge():
    """Side-by-side refrigerator. Cryogenic accelerator replaces the ice dispenser."""
    t, g = "turret", "gun"
    piece(t, (0, 11, 0))
    piece(g, (0, 19, 11), t)
    piece("flare", (0, 19, 31), g)
    chassis(17, 4.5, 8.88, 2)
    # Keep the heavy track shoulders broad, using interlocking skirts and tow eyes.
    for s in SIDES:
        for i in range(-2, 3):
            x, z = s*21.6, 8.4*i
            box("base", "teal" if abs(i) == 1 else "team", (x, 8.7, z), (1.76, 4, 8.13), .57)
            box("base", "steel", (x+s*.97, 9.21, z), (.49, 1, 5.67))
        box("base", "dark", (s*10.1, 7.3, 20.63), (3.2, 4.1, 3.1), .53)
        torus("base", "yellow", (s*10.1, 5, 22.47), 2.08, .62, "z", 10)
        for z in (-20, -18, -16):
            box("base", "steel", (s*8.52, 9.64, z), (7.8, .9, 1.2))
    box(t, "dark", (0, 12.5, 0), (29, 3.3, 24), 1.4)
    box(t, "teal", (0, 23.75, -1.25), (26, 22.5, 22.5), 1.9)
    box(t, "black", (0, 24, 9.8), (25.2, 21, 1.1), .53)
    for s in SIDES:
        # Distinct enamel freezer doors with top hinges, and steel pull handles.
        box(t, "ivory", (s*6.45, 24, 11.46), (12.52, 21.86, 3.88), 1.18)
        box(t, "steel", (s*10.63, 34.98, 9.57), (2.37, .89, 4.86), .42)
        x = s*1.94
        cable(t, "dark", [(x, 25.3, 13), (x, 25.3, 15.25),
                          (x, 32.5, 15.25), (x, 32.5, 13)], .59)
        cyl(t, "chrome", (x, 28.9, 15.25), .64, 5.5, "y", 8)
        # Copper refrigerant lines run through externally mounted coolant reservoirs.
        x = s*14.6
        cyl(t, "steel", (x, 22, -5), 3.6, 15, "y", 12)
        cyl(t, "cyan", (x, 22, -5), 3.73, 10, "y", 12)
        for h in (16.85, 22, 27.15):
            cyl(t, "black", (x, h, -5), 4, 1.46, "y", 12)
        cable(t, "copper", [(x, 29, -5), (x, 31.5, -5), (x, 31.5, 5),
                            (x, 25, 7), (s*12, 25, 7)], .84)
        cable(t, "yellow", [(x, 14.6, -5), (x, 13, -5), (x, 13, -14.5),
                            (s*5, 13, -14.5), (s*5, 20, -12)], .62)
        box(t, "team", (s*12.91, 21.5, 4.5), (1.6, 15, 8), .77)
        box(t, "hazard", (s*13.78, 26, 4.5), (.38, 3, 6.56))
        for y in (17, 19, 21):
            box(t, "dark", (s*13.83, y, 4.5), (.6, .8, 5.45))
        box(t, "team", (s*9, 35, -1), (3.6, .44, 18.5))
    # Radiator grille and a roof-mounted condenser fan under a cross brace.
    for i in range(8):
        box(t, "black", (0, 16+i*2.2, -12.47), (20, 1.35, .94))
    cyl(t, "dark", (0, 35.1, -2), 6.55, .5, n=24)
    torus(t, "steel", (0, 35.39, -2), 6.31, .46)
    for i in range(6):
        a = i*tau/6
        box(t, "steel", (3.38*cos(a), 35.44, -2+3.38*sin(a)), (4, .26, 1.84), rot=(0, .32-a, 0))
    cyl(t, "yellow", (0, 35.86, -2), 1.6, .66, n=8)
    for s in SIDES:
        rod(t, "black", (s*4.5, 36, -6.5), (-s*4.5, 36, 2.5), .23)
    # Smiley magnet, tiny memo and status panel.
    cyl(t, "yellow", (8.2, 29.5, 13.55), 2.73, .56, "z")
    for s in SIDES:
        cyl(t, "black", (8.2+s*.84, 30.28, 13.91), .32, .18, "z", 6)
    cable(t, "black", [(6.86, 29, 13.88), (7.67, 28.34, 13.88),
                       (8.73, 28.34, 13.88), (9.54, 29, 13.88)], .21)
    box(t, "teal", (-7.63, 28.9, 13.51), (5.73, 6.93, .32), rot=(0, 0, .16))
    cyl(t, "red", (-7.8, 31.76, 13.83), .92, .53, "z", 8)
    for y in (27.95, 29.24):
        rod(t, "white", (-9.37, y-.32, 13.7), (-5.89, y+.32, 13.7), .21)
    box(t, "dark", (0, 19, 13.44), (12.7, 11, 1.78), .83)
    for z, r, length, mat in ((14.8, 5.2, 2, "steel"), (16, 4.35, 2, "dark"),
                              (22, 2.57, 11.3, "cyan"), (27, 4.26, 2, "teal"),
                              (28.6, 3.88, 1.6, "chrome"), (29.51, 3.44, .66, "black"),
                              (29.93, 2.36, .5, "cyan")):
        cyl(g, mat, (0, 19, z), r, length, "z", 12)
    for z in (18, 20.3, 22.6, 24.9):
        cyl(g, "steel", (0, 19, z), 3.58, .87, "z", 12)
    for s in SIDES:
        cyl(g, "dark", (s*3.8, 19, 21.66), .78, 12, "z", 8)
        box(g, "yellow", (s*3.77, 19, 26.32), (1.3, 2.3, 3.6), .31)
