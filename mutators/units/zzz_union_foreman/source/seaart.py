"""Union vacuum, basket gunship and dish carrier, in BAR world coordinates."""

from math import cos, sin, tau
from factory import box, cable, cyl, mesh, piece, rod, torus

B = 'base'
SIDES = (-1, 1)


def roomba():
    # Rubber collision collar over a floating brush deck.
    for y, r, h, mat in [
        (1.1, 6.2, 1.35, 'rubber'),
        (2.35, 7.5, 1.9, 'dark'),
        (1.7, 7.66, 0.46, 'team'),
        (3.33, 7.7, 0.52, 'rubber'),
        (3.81, 7.55, 0.53, 'ivory'),
        (4.16, 6.85, 0.2, 'teal'),
        (4.28, 5.76, 0.21, 'ivory'),
    ]:
        cyl(B, mat, (0, y, 0), r, h, n=24)
    for s in SIDES:
        # Three sweeper bristles on each side of the bumper.
        cx, cz = s * 5.65, 4.2
        cyl(B, 'dark', (cx, 0.78, cz), 0.78, 1.1, n=8)
        for i in range(3):
            a = i * tau / 3 + 0.33
            rod(B, 'steel', (cx, 0.62, cz), (cx + 2.77 * cos(a), 0.28, cz + 2.77 * sin(a)), 0.24, 5)
        box(B, 'team', (s * 6.24, 4.29, 0), (1, 0.32, 3.8), 0.1)
        box(B, 'glass', (s * 1.29, 2.58, 7.36), (2.7, 1.35, 0.44), 0.13, (0, s * 0.18, 0))
        box(B, 'amber', (s * 1.22, 2.58, 7.58), (1.24, 0.51, 0.21), 0.06, (0, s * 0.18, s * 0.23))
        box(B, 'hazard', (s * 3.17, 4.4, 4.45), (2.96, 0.14, 1.06), 0, (0, s * 0.61, 0))

    # Sideways bundle of blasting cartridges, two black retaining bands and
    # unequal fuse wires rising over the lid into the timer.
    box(B, 'dark', (0, 4.58, -3.86), (9, 0.71, 3.43), 0.26)
    for z in (-4.71, -3.07):
        cyl(B, 'red', (0, 5.61, z), 0.83, 9.55, 'x', 10)
        for s in SIDES:
            cyl(B, 'copper', (4.8 * s, 5.61, z), 0.55, 0.24, 'x', 8)
            cyl(B, 'rubber', (3.05 * s, 5.61, z), 0.91, 0.83, 'x', 10)
    for s, mat in zip(SIDES, ('yellow', 'copper')):
        cable(
            B,
            mat,
            [
                (4.9 * s, 5.61, -3.07),
                (5.6 * s, 5.61, -2.92),
                (5.9 * s, 5.5, -1.13),
                (4.9 * s, 5.16, 0.21),
                (2.29 * s, 4.91, 1.39),
            ],
            0.16,
        )
    box(B, 'dark', (0, 6.56, -3.87), (3.89, 0.91, 2.27), 0.26)
    # Final second on the seven-segment display.
    for z in (-4.49, -3.24):
        box(B, 'orange', (-0.73, 7.04, z), (0.94, 0.13, 0.21))
    for x in (-1.14, -0.32, 0.95):
        box(B, 'orange', (x, 7.04, -3.87), (0.21, 0.14, 1.38))
    for y, r, h, mat in [(4.62, 2.88, 0.52, 'yellow'), (4.96, 2.44, 0.41, 'dark')]:
        cyl(B, mat, (0, y, 1.21), r, h)
    piece('lidar', (0, 5.1, 1.21))
    for y, r, h, mat in [
        (5.69, 2.24, 1.12, 'glass'),
        (6.32, 2.45, 0.45, 'steel'),
        (6.79, 2.14, 0.67, 'red'),
        (7.12, 1.7, 0.2, 'orange'),
    ]:
        cyl('lidar', mat, (0, y, 1.21), r, h)
    box('lidar', 'cyan', (0, 5.71, 3.43), (1.36, 0.47, 0.19), 0.08)
    piece('flare', (0, 2.41, 7.82))


def _loft(mat, rings, parent=B):
    """Connect matching contours, capping both ends."""
    n = len(rings[0])
    faces = [list(reversed(range(n))), list(range(n * (len(rings) - 1), n * len(rings)))]
    for k in range(0, (len(rings) - 1) * n, n):
        for i in range(n):
            j = (i + 1) % n
            faces.append((k + i, k + j, k + n + j, k + n + i))
    mesh(parent, mat, [v for row in rings for v in row], faces)


def _fan(x, name):
    # Direct-drive cooker fan. The copper heating element lies under the rotor.
    z = 1
    piece(name, (x, 13, z))
    for y, r, h, mat in [
        (9.2, 4.6, 1.5, 'dark'),
        (9, 4.88, 0.49, 'yellow'),
        (8.3, 3.79, 0.41, 'amber'),
        (10.83, 6.52, 2.62, 'teal'),
        (11, 6.62, 1.3, 'team'),
        (12.24, 6.2, 0.46, 'black'),
    ]:
        cyl(B, mat, (x, y, z), r, h, n=24)
    torus(B, 'ivory', (x, 12.84, z), 6, 0.77)
    torus(B, 'orange', (x, 12.51, z), 4.54, 0.18)
    for j in range(9):
        a = j * tau / 9
        _loft(
            'steel',
            [
                [
                    (x + u * cos(a) - v * sin(a), y + 0.32 * v, z + u * sin(a) + v * cos(a))
                    for u, v in ((1, -0.45), (5, -0.1), (4.92, 1.42), (1, 0.44))
                ]
                for y in (12.69, 13)
            ],
            name,
        )
    cyl(name, 'black', (x, 13.09, z), 1.86, 1.56, n=12)
    cyl(name, 'yellow', (x, 13.91, z), 1.46, 0.49, n=12)
    cyl(name, 'amber', (x, 14.19, z), 0.88, 0.32, n=8)


def fryer():
    # Cream upper shell, pull-out frying basket, recessed control glass.
    box(B, 'dark', (0, 12.4, -0.55), (15.1, 13.81, 19.32), 2.96)
    box(B, 'teal', (0, 9.11, 1.29), (14.84, 7.92, 18.92), 2.46)
    box(B, 'team', (0, 12.61, 0.14), (15.36, 1.67, 20.9), 0.82)
    box(B, 'ivory', (0, 16.91, 0.21), (15.71, 7.96, 21.61), 2.89)
    box(B, 'glass', (0, 16.63, 10.56), (12.36, 5.38, 2.71), 1.28)
    # Angry digital thermostat slits with a selector dial between them.
    for s in SIDES:
        box(B, 'amber', (s * 3.27, 16.7, 11.96), (2.98, 0.81, 0.27), 0.09, (0, 0, s * 0.31))
    cyl(B, 'chrome', (0, 16.7, 12.01), 1.49, 0.84, 'z')
    cyl(B, 'black', (0, 16.7, 12.48), 1.25, 0.28, 'z')
    box(B, 'red', (0.31, 17.3, 12.67), (0.3, 1.04, 0.21), 0, (0, 0, -0.48))
    box(B, 'black', (0, 8.91, 11.44), (2.88, 8.32, 2.64), 0.77)
    box(B, 'yellow', (0, 9.12, 12.44), (2.09, 6.74, 1.24), 0.49)
    box(B, 'hazard', (0, 20.91, 6.27), (8.81, 0.17, 2.47))
    # Top vents and spinning side blowers.
    box(B, 'dark', (0, 20.84, -1.29), (9.65, 0.6, 10.22), 0.25)
    for i in range(6):
        box(B, 'steel', (0, 21.22, -5.1 + i * 1.52), (8.81, 0.59, 0.71), 0.18, (-0.3, 0, 0))
    # Removable grease filter between the rudders.
    box(B, 'black', (0, 16.77, -10.53), (9.42, 4.1, 0.79), 0.28)
    for y in (15.52, 16.73, 17.94):
        box(B, 'steel', (0, y, -10.96), (7.61, 0.54, 0.44), 0.09, (0.33, 0, 0))
    for s in SIDES:
        _fan(14 * s, 'fanl' if s < 0 else 'fanr')
        box(B, 'team', (7.83 * s, 17.07, 0), (0.28, 1.35, 9.77), 0.12)
        for d in (-1, 1):
            cyl(B, 'steel', (8 * s, 17.07, 4 * d), 0.49, 0.37, 'x', 6)
            rod(B, 'steel', (6 * s, 10, 5 * d), (11 * s, 10.6, 5 * d), 0.76)
            rod(B, 'dark', (4 * s, 6.8, 5 * d), (6.38 * s, 1.2, 7 * d), 0.67)
        rod(B, 'steel', (6.38 * s, 1.2, -9), (6.38 * s, 1.2, 9), 0.73)
        rod(B, 'yellow', (6.38 * s, 1.2, 9), (6.38 * s, 2.42, 10.22), 0.73)
        cable(B, 'copper', [(7.08 * s, 15, 6), (8.23 * s, 16, 7), (11 * s, 15, 8), (13 * s, 11, 7)], 0.39)
        # Swept rudders and feed pipes.
        _loft(
            'teal',
            [
                [(s * x, y, z) for y, z in ((11, -13), (11, -17), (20, -20), (19, -16.47))]
                for x in (4.31, 5.97)
            ],
        )
        rod(B, 'yellow', (5.1 * s, 20, -20), (5.1 * s, 19, -16.47), 0.89, 6)
        box(B, 'team', (4.7 * s, 11.55, -13.44), (3.83, 4.24, 10.09), 1.16)
        cyl(B, 'dark', (4.7 * s, 11.55, -18.38), 1.81, 2.18, 'z')
        cyl(B, 'cyan', (4.7 * s, 11.55, -19.48), 1.23, 0.34, 'z')
    # Underslung twin flame burners.
    piece('turret', (0, 4.43, 8))
    cyl('turret', 'rubber', (0, 4.43, 8), 3.1, 2.06)
    piece('gun', (0, 3, 8), 'turret')
    box('gun', 'steel', (0, 3, 8), (8, 2.68, 4), 0.81)
    for s in SIDES:
        for z, r, h, mat in [
            (11, 1.34, 8, 'dark'),
            (13, 1.44, 3, 'copper'),
            (15, 1.52, 1, 'yellow'),
            (16.71, 1.28, 2.5, 'black'),
            (18, 1, 0.43, 'orange'),
        ]:
            cyl('gun', mat, (s * 2.2, 3, z), r, h, 'z', 10)
        piece('flare' if s < 0 else 'flare2', (s * 2.2, 3, 18.35), 'gun')


def _hull():
    # Flared double chine with a hard rub rail and prow stripe.
    contour = (
        (0, 39),
        (10, 31),
        (17, 16),
        (17, -27),
        (13, -36),
        (-13, -36),
        (-17, -27),
        (-17, 16),
        (-10, 31),
    )

    def ring(y, w, length):
        return [(x * w, y, z * length) for x, z in contour]

    keel = ring(-6, 0.71, 0.85)
    belt = ring(0.5, 0.96, 0.96)
    rail = ring(4.3, 1, 1)
    deck = ring(6.6, 0.95, 0.97)
    _loft('dark', [keel, belt])
    _loft('teal', [belt, rail])
    _loft('ivory', [rail, deck])
    _loft('black', [ring(3.1, 1.013, 0.997), ring(4.5, 1.013, 1.005)])
    _loft('steel', [deck, ring(7, 0.87, 0.92)])
    for s in SIDES:
        for z in (10, -2, -14, -26):
            box(B, 'team', (16.3 * s, 5, z), (4, 6.7, 10.7), 1.3)
            box(B, 'dark', (17.9 * s, 5, z), (1.6, 3, 8.41), 0.55)
            for d in (-1, 1):
                cyl(B, 'cyan', (s * 18.7, 5, z + 2 * d), 0.77, 0.4, 'x', 8)
        # Stern impellers and mooring bollards.
        for z, r, h, mat in [
            (-34, 4.55, 6, 'dark'),
            (-36, 4.69, 1.41, 'yellow'),
            (-37, 3.92, 2.4, 'rubber'),
            (-38.3, 2.88, 0.7, 'cyan'),
        ]:
            cyl(B, mat, (8 * s, 2, z), r, h, 'z', 12)
        for z in (-29, 26):
            cyl(B, 'dark', (7 * s, 8, z), 1.1, 2.4, n=8)
            cyl(B, 'yellow', (7 * s, 9.24, z), 1.5, 0.65, n=8)
        rod(B, 'yellow', (s * 14, 7.51, 15), (s * 6.4, 7.51, 30), 0.55)
    box(B, 'hazard', (0, 7, 31), (7.5, 0.58, 3.24))


def _galley():
    # The dishwasher door is the forward face of the bridge. An overloaded
    # rack of porcelain and silverware sticks up above the weather deck.
    box(B, 'teal', (0, 15, -10), (27.91, 18, 31), 2.25)
    box(B, 'rubber', (0, 16, 4.76), (25.55, 17.44, 3.74), 1.33)
    box(B, 'ivory', (0, 14.41, 6.31), (24.26, 13.1, 2.29), 0.86)
    box(B, 'glass', (0, 22.59, 6.18), (25.38, 4.58, 3.71), 1.02)
    box(B, 'chrome', (0, 18, 8.52), (18.44, 1.34, 1.92), 0.54)
    box(B, 'hazard', (6.22, 12.17, 7.54), (7.5, 2.63, 0.28))
    box(B, 'dark', (0, 24, -10.4), (25.72, 2, 25.56), 0.82)
    for s in SIDES:
        box(B, 'chrome', (8.7 * s, 18, 7.71), (1.12, 1.79, 2.72))
        box(B, 'amber', (5.37 * s, 22.7, 8.11), (6.91, 1.43, 0.55), 0.18, (0, 0, s * 0.18))
        box(B, 'ivory', (13.1 * s, 23, -10), (2.43, 4.72, 28), 0.89)
        box(B, 'team', (13.9 * s, 16, -9.73), (2.11, 8.52, 23.76), 0.84)
        # Outboard hoses with a separate hot inlet and an armored drain.
        for z, mat in [(-17, 'yellow'), (-13, 'rubber')]:
            cable(
                B,
                mat,
                [
                    (13 * s, 20, z),
                    (16 * s, 20, z),
                    (18 * s, 18, z + 2),
                    (18 * s, 14, z + 9),
                    (16 * s, 12, z + 11),
                    (14 * s, 12, z + 11),
                ],
                0.82,
            )
        for y in (26, 29):
            rod(B, 'chrome', (11 * s, y, -22), (11 * s, y, 1), 0.39)
        for z in (-22, -15, -7, 1):
            rod(B, 'steel', (11 * s, 24, z), (11 * s, 29.5, z), 0.4)
        # Forks double as the funnels.
        x = s * 8
        box(B, 'dark', (x, 15, -26), (6, 17, 6.8), 1)
        box(B, 'yellow', (x, 21, -26), (6.4, 2, 7.24), 0.61)
        box(B, 'chrome', (x, 27, -26), (2.48, 10, 1.5), 0.55)
        box(B, 'chrome', (x, 31, -26), (5.4, 3.15, 1.5), 0.69)
        for i in (-1, 0, 1):
            box(B, 'chrome', (x + 2.06 * i, 34.58, -26), (1.13, 6.1, 1.5), 0.39)
    cyl(B, 'chrome', (0, 22.7, 8.34), 1.57, 1.21, 'z')
    cyl(B, 'red', (0, 22.7, 8.98), 1.1, 0.42, 'z')
    for i in range(5):
        z = -2.22 - i * 4.42
        cyl(B, 'ivory', (0, 24.39, z), 9.51, 1.48, 'z', 24, 0.41)
        cyl(B, 'white', (0, 24.39, z + 0.78), 7.48, 0.36, 'z', 24)
        torus(B, 'teal', (0, 24.39, z + 0.72), 8.38, 0.34, 'z')
        rod(B, 'steel', (-11, 26, z + 1.62), (11, 26, z + 1.62), 0.31)
    # Ventilated pump cabinet between the funnels.
    box(B, 'teal', (0, 11, -28), (8, 9, 9), 1.21)
    for z in (-31, -29, -27):
        box(B, 'black', (0, 15.5, z), (6.7, 0.71, 1.23))


def dishwasher():
    _hull()
    _galley()
    # Twin high pressure rinse cannons. Each rotates with the spray head.
    cyl(B, 'dark', (0, 8.2, 17.67), 9.42, 3.1, n=20)
    cyl(B, 'yellow', (0, 9.36, 17.67), 9.55, 1.2, n=20)
    piece('turret', (0, 10, 17.67))
    cyl('turret', 'teal', (0, 12.89, 17.67), 8.81, 5.94, n=16, bevel=1.04)
    box('turret', 'ivory', (0, 15.5, 16), (15, 4.54, 10), 1.51)
    box('turret', 'team', (0, 17.82, 15.23), (10.23, 0.74, 4.97), 0.32)
    piece('gun', (0, 14.2, 20.48), 'turret')
    for x, name in ((-3.16, 'flare'), (3.16, 'flare2')):
        for z, r, h, mat in [
            (23, 2.39, 7, 'dark'),
            (27, 2.49, 1.89, 'yellow'),
            (30, 1.54, 6.94, 'chrome'),
            (34, 2.15, 3.84, 'dark'),
            (35, 2.33, 1.29, 'copper'),
            (36, 1.51, 0.49, 'cyan'),
        ]:
            cyl('gun', mat, (x, 14.2, z), r, h, 'z', 12)
        piece(name, (x, 14.2, 36.41), 'gun')
    piece('torpedo', (0, -1.81, 37))
