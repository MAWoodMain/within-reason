"""Hand-shaped canvas panels, parade chassis, and twelve articulated floats."""

from math import cos, pi, sin, sqrt

from mesh import (
    TAU, PieceMesh, axis_shape, bar, box, cloth, disk, flag, make_piece, palette,
    ring, sphere, star,
)


def wheel(base, name, at, radius, width):
    p = make_piece(base, name, at)
    ring(p, (0, 0, 0), radius - .57, 1.14, width, "oak", "x", 14)
    ring(p, (0, 0, 0), radius, .53, width * .75, "brass", "x", 14)
    for sign in (-1, 1):
        disk(p, (sign * width * .50, 0, 0), radius * .31, .87, "gold", "x", 9)
        ring(p, (sign * width * .49, 0, 0), radius - .57, .54, .42, "gold", "x", 14)
    for number in range(6):
        a = number * TAU / 6
        bar(p, (0, 0, 0), (0, (radius - .58)*cos(a), (radius - .58)*sin(a)), .55,
            "brass", .68, 5)
    return p


def chassis(radius, track, half_length, wheel_count=2):
    base = PieceMesh("base")
    if wheel_count == 1:
        wheel(base, "wheel1", (0, radius, 0), radius, 3.3)
        for x in (-1, 1):
            bar(base, (x * 1.9, radius, 0), (x * 1.9, radius * 1.9, 0), .62, "brass")
    else:
        for i in range(wheel_count):
            z = -half_length + 2*half_length*i/(wheel_count - 1)
            bar(base, (-track, radius, z), (track, radius, z), .69, "iron")
            for j, side in enumerate((-1, 1)):
                wheel(base, "wheel" + str(2*i + j + 1), (side * track, radius, z), radius, 2.35)
        box(base, (0, radius + 1.1, 0), (track*1.66, 2, 2*half_length + 3), "oak")
        box(base, (0, radius + 2.2, 0), (track*1.73, .75, 2*half_length + 3.4), "brass")
    body = make_piece(base, "body", (0, radius + 2.35, 0))
    return base, body


def key(body, at, size=1.0):
    p = make_piece(body, "key", at)
    bar(p, (0, 0, .4), (0, 0, -3.2*size), .63*size, "brass")
    bar(p, (-2.5*size, 0, -3.2*size), (2.5*size, 0, -3.2*size), .51*size, "brass")
    for sign in (-1, 1):
        ring(p, (sign * 2.32*size, 1.25*size, -3.2*size), 1.4*size, .61*size,
             .72*size, "gold", "z", 10)
    return p


def stitched_ball(p, at, size, colors, panels=8, seam="stitch", open_panel=None):
    x, y, z = at
    rx, ry, rz = size

    def point(phi, theta, inflate=1):
        return (x+rx*cos(phi)*cos(theta)*inflate, y+ry*sin(phi)*inflate,
                z+rz*cos(phi)*sin(theta)*inflate)

    for segment in range(panels):
        if segment == open_panel:
            continue
        color = colors[segment % len(colors)]
        for subdivisions in range(3):
            a = TAU*(segment+subdivisions/3)/panels
            b = TAU*(segment+(subdivisions+1)/3)/panels
            for row in range(10):
                c, d = pi*(row/10 - .5), pi*((row+1)/10 - .5)
                vertices = point(c, a), point(c, b), point(d, b), point(d, a)
                q = point((c+d)*.5, (a+b)*.5)
                hint = (q[0]-x, q[1]-y, q[2]-z)
                p.add_quad(*vertices, palette(color), hint)
        a = TAU*segment/panels
        for row in range(7):
            c, d = pi*(row/7-.46), pi*(row/7-.39)
            bar(p, point(c, a-.006, 1.01), point(d, a+.014, 1.013),
                max(.16, min(size)*.030), seam, sides=4)


def pip():
    base, body = chassis(2.3, 4.75, 3.5)
    stitched_ball(body, (0, 5.1, 0), (6.1, 5.4, 6.2), ["coral"], 6)
    bar(body, (0, 4, 5.25), (0, 4.6, 7.8), .92, "coral", 1.16)
    ring(body, (0, 4.45, 6.85), 1.02, .48, .72, "stitch", "z", 10)
    key(body, (0, 4.2, -5.8), .76)
    return base


def twinpod():
    base, body = chassis(3.45, 8.35, 5.9)
    stitched_ball(body, (0, 8.75, 0), (11.4, 8.9, 10.2), ["turquoise"], 10, open_panel=2)
    # A peeled seam shows the two coral parcels even at RTS zoom.
    sphere(body, (0, 8.4, 2.9), (7.0, 6.9, 6.05), "dark", 18)
    for x in (-2.4, 2.4):
        stitched_ball(body, (x, 6.9, 8.65), (2.44, 3.25, 2.64), ["coral"], 5)
    for s in (-1, 1):
        points = [(0, 17.45, .8), (s*2.6, 14.8, 6.1),
                  (s*3.65, 11.4, 9.4), (s*4.3, 7.9, 9.7),
                  (s*3.8, 4.5, 8.3), (0, .1, .8)]
        for a, b in zip(points, points[1:]):
            bar(body, a, b, .52, "cream", sides=6)
        for x, y, z in points[1:5]:
            sphere(body, (x, y, z+.2), (.65, .65, .62), "brass", 8)
    key(body, (0, 8.9, -9.5), 1.17)
    return base


def concertina():
    base, body = chassis(4.35, 10.5, 8.8)
    bellows = make_piece(body, "bellows", (0, 8.6, 0))
    profile = [(i*2.1 - 12.6, 10.9 if i % 2 else 7.4) for i in range(13)]
    axis_shape(bellows, profile, (0, 0, 0), "plum",
               striped=["plum", "plum", "coral", "plum"]*3, sides=24)
    for z in (-12.2, 12.2):
        disk(body, (0, 8.6, z), 10.1, 2.15, "cream", "z", 18)
        ring(body, (0, 8.6, z), 10.1, .85, 2.35, "brass", "z", 18)
    box(body, (0, 8.6, 13.45), (8.1, 9.0, .7), "teal")
    for x in (-2.4, 2.4):
        for y in (6.1, 8.6, 11.1):
            sphere(body, (x, y, 14.0), (.67, .67, .4), "gold", 8)
    key(body, (0, 8.7, -13.3), .96)
    return base


def carousel():
    base, body = chassis(5.7, 13.3, 10.7)
    disk(body, (0, 3, 0), 14.7, 4.7, "teal", sides=20)
    ring(body, (0, 1.2, 0), 14.7, .9, 1, "brass", sides=20)
    ring(body, (0, 5.3, 0), 14.7, .9, 1, "brass", sides=20)
    bar(body, (0, 3, 0), (0, 22, 0), 1.5, "brass")
    canopy = make_piece(body, "canopy")
    axis_shape(canopy, [(19, 15.8), (20.3, 15.8), (24.0, 12.8), (28, 6.2), (29.7, .6)],
               (0, 0, 0), "coral", "y", striped=["coral", "cream"]*8, sides=48)
    flag(canopy, (0, 28.8, 0), 8.3, 7.8, "turquoise")
    for i in range(8):
        a = i * TAU / 8
        x, z = cos(a)*11, sin(a)*11
        bar(canopy, (x, 5.4, z), (x, 21.5, z), .62, "brass")
        sphere(canopy, (x*1.41, 18.9, z*1.41), (.6, .8, .6), "gold", 8)
    for x, z in [(-4, 4.2), (5.6, -.8), (-5, -4.9)]:
        sphere(canopy, (x, 10.1, z), (3.5, 4.9, 3.6), "turquoise", 14)
        ring(canopy, (x, 10.1, z), 3.55, .7, .42, "stitch", sides=12)
    key(body, (0, 4.6, -14.3), 1.1)
    return base


def button():
    base, body = chassis(3.1, 0, 0, 1)
    disk(body, (0, 4.3, 0), 6.5, 2.75, "sun", "z", 20)
    ring(body, (0, 4.3, 1.45), 5.66, .53, .52, "gold", "z", 20)
    ring(body, (0, 4.3, -1.45), 5.66, .53, .52, "gold", "z", 20)
    for x in (-1.25, 1.25):
        for y in (3.05, 5.55):
            disk(body, (x, y, 1.42), .65, .3, "dark", "z", 8)
    bar(body, (-1.33, 3.05, 1.66), (1.33, 5.55, 1.66), .32, "cream", sides=5)
    bar(body, (-1.33, 5.55, 1.69), (1.33, 3.05, 1.69), .31, "cream", sides=5)
    key(body, (0, 3.3, -1.22), .6)
    return base


def whistler():
    base, body = chassis(2.65, 5.4, 5.8)
    stitched_ball(body, (0, 3.85, 1), (5.8, 4.5, 10.7), ["coral", "sun"], 8)
    for s in (-1, 1):
        fin = make_piece(body, "leftfin" if s < 0 else "rightfin", (s*3.9, 4.5, -2.5))
        cloth(fin, [(0, 0, 4), (s*7.5, 1.4, -4.75), (s*1.7, .45, -8.7), (0, 0, -5.4)], "cream")
        bar(fin, (0, 0, 4), (s*7.5, 1.4, -4.75), .37, "brass")
    cloth(body, [(0, 5.9, 1.9), (0, 11.1, -6.8), (0, 7.15, -9.7), (0, 4.9, -8.8)], "cream")
    ring(body, (0, 3.8, 10.55), 2.25, .55, .7, "brass", "z")
    key(body, (0, 3.5, -9.1), .65)
    return base


def clamp():
    base, body = chassis(4.8, 11.1, 8.0)
    axis_shape(body, [(0, 11.9), (3.2, 14.9), (10, 13.8), (14.1, 10.1), (17, 4.2), (18, .4)],
               (0, 0, 0), "rust", "y", striped=["rust", "teal", "rust", "rust"]*4, sides=32)
    ring(body, (0, 4.2, 0), 15, 1.55, 2.1, "brass", sides=24)
    for i in range(12):
        a = i * TAU / 12
        sphere(body, (14.9*cos(a), 4.4, 14.9*sin(a)), (.82, .86, .82), "gold", 8)
    for s in (-1, 1):
        p = make_piece(body, "leftclaw" if s < 0 else "rightclaw", (s*8.7, 5.2, 8.2))
        bar(p, (0, 0, 0), (s*4.6, -.1, 5), 2.3, "iron")
        p.add_blade((s*4.6, -.1, 4), (s*5.1, .45, 13.3), 6, 3.8, uv_rect=palette("rust"))
        p.add_blade((s*4.6, -.1, 4), (s*.6, .22, 10.5), 3.8, 2.8, uv_rect=palette("brass"))
        disk(p, (s*4.2, 1.6, 5), 1.42, 1.1, "gold", sides=9)
    key(body, (0, 6.4, -13.6), 1.17)
    return base


def mistbell():
    base, body = chassis(3.5, 7.7, 5.8)
    bell = make_piece(body, "bell", (0, 14, 0))
    profile = [(-13.3, 11.3), (-10.5, 10.0), (-5.9, 8), (0.5, 6.8), (4.2, 4.05), (5.1, 1.5)]
    # Real openings in the lower bell read as translucent cutouts without blend sorting.
    for index in range(12):
        a, b = index*TAU/12, (index+1)*TAU/12
        for row, ((y0, r0), (y1, r1)) in enumerate(zip(profile, profile[1:])):
            if row in (1, 2) and index % 3 == 1:
                continue
            verts = [(r0*cos(a),y0,r0*sin(a)), (r0*cos(b),y0,r0*sin(b)),
                     (r1*cos(b),y1,r1*sin(b)), (r1*cos(a),y1,r1*sin(a))]
            cloth(bell, verts, "sage" if index % 3 == 0 else "turquoise")
        bar(bell, (11.3*cos(a),-13.1,11.3*sin(a)), (4.05*cos(a),4.21,4.05*sin(a)), .37, "stitch")
    ring(bell, (0, -13, 0), 11.3, 1.23, 1.3, "steel")
    disk(bell, (0, 5.2, 0), 2.25, 1.5, "brass")
    clapper = make_piece(bell, "clapper", (0, -6.6, 0))
    bar(clapper, (0, 0, 0), (0, -5.2, 0), .52, "brass")
    sphere(clapper, (0, -5.3, 0), (2.05, 2.05, 2.05), "glass")
    key(body, (0, 2.9, -9.0), .85)
    return base


def kite_panel(p, points, cloth_a, cloth_b):
    a, b, c, d = points
    cloth(p, [a, b, c], cloth_a)
    cloth(p, [a, c, d], cloth_b)
    for start, end in [(a,b), (b,c), (c,d), (d,a), (a,c)]:
        bar(p, start, end, .27, "stitch", sides=5)


def streamers(parent, scale=1):
    p = make_piece(parent, "tail", (0, -.7, -9.4*scale))
    for s, material in [(-1, "coral"), (1, "cream")]:
        points = [(s*1.25*scale, 0, 0), (s*3.5*scale,-1.55,-5.5*scale),
                  (s*2.7*scale, .55,-10*scale), (s*4.7*scale,-1.8,-15*scale)]
        for a, b in zip(points, points[1:]):
            cloth(p, [a, b, (b[0]+s*1.2*scale,b[1],b[2]), (a[0]+s*1.2*scale,a[1],a[2])], material)


def skimmer():
    base = PieceMesh("base")
    body = make_piece(base, "body")
    spear = (0, 1.4, 12.3)
    for s in (-1, 1):
        wing = make_piece(body, "leftfin" if s < 0 else "rightfin")
        kite_panel(wing, (spear, (s*12.6, -.25, -3), (0, -.4, -10), (s*1.8, 2.0, -1.4)),
                   "sun" if s < 0 else "coral", "cream")
    bar(body, (0, -.4, -10), spear, .44, "oak")
    streamers(body, .77)
    return base


def manta():
    base = PieceMesh("base")
    body = make_piece(base, "body")
    sphere(body, (0, .15, .5), (3.8, 2.1, 11.9), "navy", 16)
    for s in (-1, 1):
        wing = make_piece(body, "leftfin" if s < 0 else "rightfin", (s*2.6, .25, 0))
        a, b, c, d = (0, .7, 10.7), (s*10.5, 2, 7), (s*25.2, -.62, -6.5), (s*9.1, -.8, -4.3)
        kite_panel(wing, (a,b,c,d), "turquoise", "blue")
        kite_panel(wing, ((0, 0, -10.5), d, c, (s*15.7, -1, -10.45)), "cream", "coral")
        for z in (3.1, 6.4):
            sphere(wing, (s*5.6, 1.12, z), (1.2, .36, .95), "gold", 8)
    streamers(body, 1.11)
    return base


def drummajor():
    base, body = chassis(6.45, 14.6, 12.4, 3)
    box(body, (0, 1.9, 0), (30, 4.25, 29.2), "teal")
    box(body, (0, 4.0, 0), (30.5, 1.1, 29.7), "brass")
    drum = make_piece(body, "drum", (0, 18.7, 2.5))
    axis_shape(drum, [(-8.3, 13.8), (0, 14.3), (8.3, 13.8)],
               (0, 0, 0), "coral", striped=["coral", "cream"]*8, sides=32)
    for z in (-8.7, 8.7):
        ring(drum, (0, 0, z), 14.1, 1.9, 2.2, "brass", "z", 24)
        disk(drum, (0, 0, z), 13.7, 1.2, "ivory", "z", 28)
    star(drum, (0, 0, 9.36), 8.1, material="navy")
    star(drum, (0, 0, 9.42), 4.2, material="coral")
    for s in (-1, 1):
        mallet = make_piece(body, "leftmallet" if s < 0 else "rightmallet", (s*11.9, 9.5, 10.2))
        bar(mallet, (0, 0, 0), (-s*5.8, 15.6, 3.3), .86, "oak")
        sphere(mallet, (-s*5.8, 15.6, 3.3), (2.65, 2.65, 2.65), "coral")
    flag(body, (0, 27, -8), 15.4, 12.1, "turquoise")
    key(body, (0, 9.2, -13.4), 1.38)
    return base


def whale_body(p):
    # Cross sections along Z form a round nose and a raised, tapered tail root.
    profile = [(-29,21,2.6,3), (-25,16,6,6), (-16,14.9,11.1,10.7),
               (-4,17.5,15,13.4), (8,19,17.5,15.1), (18,19,16.9,14.9),
               (25,18.3,12.2,12.2), (30,18.3,5,6), (31,18.5,.25,.3)]
    sides = 32
    for j, ((z0, y0, rx0, ry0), (z1, y1, rx1, ry1)) in enumerate(zip(profile, profile[1:])):
        for i in range(sides):
            a, b = i*TAU/sides, (i+1)*TAU/sides
            # Cream belt follows the mouth where the red belly meets blue canvas.
            color = "blue" if i < sides//2 else ("cream" if i in (16,31) or j%2 else "coral")
            points = [(rx0*cos(a),y0+ry0*sin(a),z0), (rx0*cos(b),y0+ry0*sin(b),z0),
                      (rx1*cos(b),y1+ry1*sin(b),z1), (rx1*cos(a),y1+ry1*sin(a),z1)]
            p.add_quad(*points, palette(color), (cos((a+b)/2), sin((a+b)/2), .12))
        for s in (-1, 1):
            for i in range(4):
                f, g = i*.25, i*.25+.12
                x0, x1 = (rx0 + f*(rx1-rx0))*s*1.007, (rx0+g*(rx1-rx0))*s*1.008
                yl, yr = y0+f*(y1-y0), y0+g*(y1-y0)
                bar(p, (x0, yl+.14, z0+f*(z1-z0)), (x1, yr+.14, z0+g*(z1-z0)), .24,
                    "stitch", sides=4)
    for s in (-1, 1):
        disk(p, (s*15.98, 24.5, 19.1), 3.4, 1.14, "brass", "x")
        sphere(p, (s*16.57, 24.5, 19.1), (.91, 2.48, 2.48), "dark", 14)
        sphere(p, (s*17.2, 25.5, 19.7), (.31, .64, .55), "white", 8)
        def canvas(point):
            _, y, z = point
            for (z0, y0, rx0, ry0), (z1, y1, rx1, ry1) in zip(profile, profile[1:]):
                if z0 <= z <= z1:
                    fraction = (z - z0) / (z1 - z0)
                    cy = y0 + (y1 - y0) * fraction
                    rx = rx0 + (rx1 - rx0) * fraction
                    ry = ry0 + (ry1 - ry0) * fraction
                    return s * (.52 + rx * sqrt(max(0, 1 - ((y - cy) / ry)**2))), y, z
            return point

        star(p, (s*14.2, 28.2, 8.8), 4.15, "x", s, project=canvas)
        star(p, (s*12.5, 24.1, -4.5), 3.8, "x", s, project=canvas)
        star(p, (s*10.8, 20.16, -13.3), 3.35, "x", s, project=canvas)


def grandwhale():
    base, body = chassis(7.5, 16.2, 23.0, 3)
    box(base, (0, 10.4, 0), (36.4, 4.5, 54.5), "teal")
    box(base, (0, 12.9, 0), (37.0, .9, 55.2), "brass")
    for s in (-1, 1):
        for z in (-19, -7, 5, 17):
            x = s*18.26
            cloth(base, [(x,12.6,z-5.8),(x,10.45,z-3.7),(x,9.4,z),(x,10.4,z+3.7),(x,12.6,z+5.8)], "coral")
            cloth(base, [(x*1.003,12.6,z-5.0),(x*1.003,11.15,z-3.4),(x*1.003,10.45,z),
                         (x*1.003,11.15,z+3.4),(x*1.003,12.6,z+5)], "cream")
            sphere(base, (x, 12.75, z+5.2), (.78,.78,.78), "gold", 8)
    whale_body(body)
    for s in (-1, 1):
        fin = make_piece(body, "leftfin" if s < 0 else "rightfin", (s*15, 17, 8.6))
        fin.add_blade((0,0,0), (s*10.7,-4.8,-11.1), 10, 3.5, uv_rect=palette("blue"))
        bar(fin, (0, 0, 0), (s*10.7,-4.8,-11.1), .5, "brass")
    tail = make_piece(body, "tail", (0, 19.3, -24))
    axis_shape(tail, [(0,4.4),(4.0,3.85),(12,2.65)], (0,0,-3.2), "blue", "y", sides=18)
    for s in (-1, 1):
        tail.add_blade((0, 6, -4.2), (s*18, 16.8, -8.4), 16.5, 3.25,
                       normal_hint=(.12, .42, -.89), uv_rect=palette("blue"))
        for a, b in zip([(0,7,-4),(s*5,12,-6.4),(s*11,14,-7.4)],
                        [(s*5,12,-6.4),(s*11,14,-7.4),(s*18,16.8,-8.4)]):
            bar(tail, a, b, .50, "gold", sides=6)
    box(body, (0, 31.8, 3), (12.9, 2.4, 29.4), "oak")
    box(body, (0, 33, 3), (13.6, .65, 30.2), "brass")
    for s in (-1, 1):
        x = s*6.45
        for z in (-11, -5.5, 0, 5.5, 11, 17):
            bar(body, (x,33,z), (x,36.35,z), .48, "brass")
            sphere(body, (x,36.3,z), (.62,.62,.62), "gold", 8)
        bar(body, (x,35.75,-11.5), (x,35.75,17.3), .49, "brass")
    pennants = make_piece(body, "pennants", (0,34,3))
    for x, z, h, c in [(-4, 9, 10, "coral"), (4.6, -.2, 8.1, "turquoise"), (-4.9,-10.9,7.8,"sun")]:
        flag(pennants, (x,0,z), h, 7.2, c)
    key(body, (0, 4.2, -27), 1.29)
    return base
