"""Test Kitchen walkers. Keep the COB joint, smart trajectory and muzzle interfaces."""
from math import cos, sin, tau
from factory import ball, box, cable, cyl, mesh, piece, rod, torus


def iron_plate(parent, y, height, scale, paint):
    # A flat heel, broad shoulders and tapering press tip.
    outline = [(-15, -21), (-20, -14), (-20, 1), (-13, 18), (-5, 29),
               (0, 32), (5, 29), (13, 18), (20, 1), (20, -14), (15, -21)]
    n = len(outline)
    points = [(x*scale, h, z*scale) for h in (y, y+height) for x, z in outline]
    faces = [tuple(range(n)), tuple(reversed(range(n, n*2)))]
    faces.extend((i, i+n, n+(i+1)%n, (i+1)%n) for i in range(n))
    mesh(parent, paint, points, faces, .45)


def banth():
    waist = piece('pelvis', (0, 33, 0))
    box(waist, 'dark', (0, 33, 0), (34, 11, 19), 2)
    cyl(waist, 'steel', (0, 39, 0), 15, 6)
    piece('aimy1', (0, 41, 0), waist)
    body = piece('torso', (0, 41, 0), 'aimy1')
    for y, h, size, paint in [(41, 4, 1, 'chrome'), (45, 3, .98, 'amber'),
                               (48, 8, .99, 'teal'), (56, 6, .91, 'ivory'),
                               (62, 4, .78, 'team')]:
        iron_plate(body, y, h, size, paint)
    # Insulated loop handle and thumb rest.
    cable(body, 'ivory', [(0, 63, -12), (0, 79, -12), (0, 83, -8),
                          (0, 83, 12), (0, 78, 17), (0, 62, 17)], 5, 10)
    cyl(body, 'rubber', (0, 83, 3), 5.3, 18, 'z')
    box(body, 'red', (0, 87, 13), (7, 3, 6), 1)
    head = piece('head', (0, 70, 14), body)
    box(head, 'teal', (0, 70, 17), (25, 13, 15), 3)
    box(head, 'black', (0, 70, 24), (22, 10, 5), 2)
    for sign, side in [(-1, 'r'), (1, 'l')]:
        box(head, 'cyan', (5*sign, 70, 27), (4, 6, 1), .4, (0, 0, sign*.26))
        for j in range(4):
            cyl(body, 'dark', (19.7*sign, 52, -11+3.4*j), 1.35, 2, 'x', 8)
        cable(body, 'copper', [(16*sign, 59, -5), (17*sign, 70, -5),
                               (12*sign, 72, -12), (11*sign, 72, -20)], 2)
        x = 15*sign
        thigh = piece(side+'thigh', (x, 33, 0), waist)
        box(thigh, 'steel', (x, 26, 0), (11, 19, 13), 2)
        box(thigh, 'team', (x, 27, 6), (13, 12, 6), 2)
        shin = piece(side+'leg', (x, 16, 1), thigh)
        cyl(shin, 'dark', (x, 16, 1), 8, 17, 'x', 12)
        cyl(shin, 'amber', (x+sign*9, 16, 1), 5, 2, 'x', 10)
        box(shin, 'ivory', (x, 13, 5), (14, 15, 14), 2)
        box(shin, 'hazard', (x, 15, 12), (11, 5, 1))
        foot = piece(side+'foot', (x, 4.5, 1), shin)
        box(foot, 'rubber', (x, 3, -3), (21, 6, 18), 1.5)
        toe = piece(side+'toe', (x, .3, 5), foot)
        box(toe, 'teal', (x, 4, 11), (21, 8, 14), 2)
        box(toe, 'team', (x, 4, 18), (15, 4, 1))
    piece('aimx1', (0, 72, -9), body)
    for sign, side in [(-1, 'r'), (1, 'l')]:
        x = 29*sign
        cap = piece(side+'shoulder', (18*sign, 72, -9), 'aimx1')
        cyl(cap, 'steel', (20*sign, 72, -9), 6, 20, 'x')
        arm = piece(side+'uparm', (25*sign, 72, -9), cap)
        box(arm, 'team', (x, 71, -9), (17, 15, 21), 3)
        box(arm, 'ivory', (x, 74, -9), (19, 7, 21), 2)
        for i in range(3):
            box(arm, 'dark', (x, 77.5, -14+5*i), (11, 1, 2))
        cyl(arm, 'chrome', (x, 59, -9), 6, 14)
        elbow = piece(side+'loarm', (x, 51, -9), arm)
        box(elbow, 'teal', (x, 51, -1), (16, 16, 33), 3)
        cyl(elbow, 'steel', (x+sign*8, 51, -9), 6, 3, 'x')
        cyl(elbow, 'team', (x+sign*10, 51, -9), 4, 2, 'x')
        barrel = piece(side+'barrel', (x, 51, 14), elbow)
        cyl(barrel, 'dark', (x, 51, 17), 7, 12, 'z')
        torus(barrel, 'chrome', (x, 51, 21), 6, 1.5, 'z', 16)
        cyl(barrel, 'amber', (x, 51, 23), 4, 1, 'z')
        piece(side+'flare', (x, 51, 24), barrel)
    antenna = piece('antenna', (18, 70, -20), body)
    cyl(antenna, 'steel', (18, 72, -20), 1, 32)
    ball(antenna, 'red', (18, 88, -20), 2)
    box(body, 'teal', (0, 68, -21), (30, 34, 13), 3)
    box(body, 'hazard', (0, 71, -28), (24, 6, 1))
    cyl(body, 'dark', (-9, 85, -21), 5, 6)
    cyl(body, 'red', (-9, 88, -21), 3, 3)
    piece('missleflare', (-9, 90, -21), body)
    turret = piece('turret', (7, 90, -21), body)
    cyl(turret, 'chrome', (7, 87, -21), 6, 8)
    box(turret, 'team', (7, 92, -21), (14, 10, 14), 2)
    cyl(turret, 'black', (7, 92, -11), 5, 10, 'z')
    cyl(turret, 'cyan', (7, 92, -6), 3, 1, 'z')
    piece('laserflare', (7, 92, -5), turret)


def vang():
    # Six articulated rubber suction feet. The COB spreads the corner legs at spawn.
    for row, direction in [('b', -1), ('m', 0), ('f', 1)]:
        for side, sign in [('l', 1), ('r', -1)]:
            key = row+side
            def pos(height, distance):
                return (6*sign, height, distance*direction) if direction else (distance*sign, height, 0)
            hip = piece(key+'hip', pos(15.5, 10 if direction else 12))
            thigh = piece(key+'thigh', pos(15.5, 19 if direction else 21), hip)
            leg = piece(key+'leg', pos(26, 31 if direction else 32), thigh)
            foot = piece(key+'foot', pos(11, 38 if direction else 39), leg)
            rod(hip, 'dark', pos(15, 10), pos(15, 21), 4)
            rod(thigh, 'team', pos(15, 19), pos(26, 31), 5)
            rod(leg, 'steel', pos(26, 31), pos(10, 38), 4)
            ball(leg, 'ivory', pos(26, 31), 6, 10)
            cyl(foot, 'rubber', pos(3, 38), 7, 6, n=12)
            cyl(foot, 'teal', pos(8, 38), 6, 6, n=12)
            cyl(foot, 'amber', pos(6, 38), 6.5, 1, n=12)
    b = 'base'
    cyl(b, 'dark', (0, 14, 0), 18, 11)
    cyl(b, 'ivory', (0, 23, 0), 22, 12, bevel=1)
    cyl(b, 'team', (0, 29, 0), 22, 5)
    for i in range(16):
        a = i*tau/16
        box(b, 'teal', (22*sin(a), 23, 22*cos(a)), (4, 6, 1), .3, (0, a, 0))
    piece('turretmidpoint', (0, 39, 0))
    piece('aimy1', (0, 32, 0))
    head = piece('turret', (0, 34, 0), 'aimy1')
    cyl(head, 'steel', (0, 33, 0), 20, 5)
    # Processor bowl and feed chute on the rotating turntable.
    for paint, y, r, height in [('teal', 37, 15, 5), ('glass', 46, 14, 15),
                                 ('chrome', 54, 15, 2), ('team', 57, 15, 5),
                                 ('ivory', 61, 7, 5)]:
        cyl(head, paint, (0, y, -14), r, height, n=20)
    cable(head, 'ivory', [(0, 54, -26), (0, 54, -34), (0, 39, -34), (0, 39, -26)], 2)
    for sign in [-1, 1]:
        box(head, 'ivory', (13*sign, 41, 5), (9, 16, 23), 2)
        cyl(head, 'team', (18*sign, 42, 4), 7, 5, 'x')
        cyl(head, 'black', (21*sign, 42, 4), 5, 2, 'x')
        for i in range(4):
            box(head, 'cyan', (14*sign, 41+i*3, -14), (1, 1, 3+i))
    pivot = piece('aimx1', (0, 42, 4), head)
    sleeve = piece('sleeve', (0, 42, 4), pivot)
    box(sleeve, 'dark', (0, 42, 9), (18, 18, 20), 2)
    barrel = piece('barrel', (0, 42, 20), sleeve)
    cyl(barrel, 'chrome', (0, 42, 26), 8, 22, 'z')
    for z in range(20, 34, 4):
        torus(barrel, 'copper', (0, 42, z), 8, 1.5, 'z', 16)
    cyl(barrel, 'black', (0, 42, 37), 10, 7, 'z')
    torus(barrel, 'team', (0, 42, 40), 10, 2, 'z', 16)
    cyl(barrel, 'amber', (0, 42, 41), 4, 1, 'z')
    for i in range(4):
        a = i*tau/4
        box(barrel, 'chrome', (6*sin(a), 42+6*cos(a), 41), (3, 7, 1), .4, (0, 0, .35-a))
    piece('flare', (0, 42, 42), barrel)
