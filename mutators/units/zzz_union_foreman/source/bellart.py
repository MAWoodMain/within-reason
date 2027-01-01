"""Radio mast capped by a rotating pair of electric doorbell gongs."""
from factory import ball, box, cable, cyl, piece, rod, torus


def rad():
    b = 'base'
    box(b, 'dark', (0, 3, 0), (31, 6, 31), 2)
    box(b, 'team', (0, 7, 0), (29, 4, 29), 1)
    box(b, 'ivory', (0, 20, 0), (24, 24, 21), 3)
    box(b, 'teal', (0, 20, 10), (18, 21, 3), 1)
    cyl(b, 'black', (0, 20, 12), 7, 2, 'z')
    torus(b, 'cyan', (0, 20, 13), 5.8, .7, 'z')
    cyl(b, 'red', (0, 20, 13), 4.6, 4, 'z', bevel=1)
    for s in (-1, 1):
        for h in range(15, 27, 3):
            box(b, 'dark', (12*s, h, 0), (1, 1.5, 12), .4)
        for z in (-1, 1):
            rod(b, 'chrome', (s*10, 30, z*8), (s*4, 80, z*4), 1.4)
        cable(b, 'copper', [(s*9, 31, 0), (s*9, 40, 0), (s*4, 46, 0), (s*4, 81, 0)], 1.5)
    cyl(b, 'dark', (0, 54, 0), 4, 48)
    for h, width in [(34, 23), (55, 18), (77, 14)]:
        box(b, 'teal', (0, h, 0), (width, 5, width), 1)
        box(b, 'hazard', (0, h, width/2), (width-3, 3, 1))
    head = piece('chime', (0, 80, 0))
    cyl(head, 'team', (0, 82, 0), 10, 6, bevel=1)
    box(head, 'teal', (0, 94, 0), (13, 22, 12), 2)
    box(head, 'glass', (0, 94, 6), (12, 8, 3), 1)
    for s in (-1, 1):
        box(head, 'cyan', (s*2.7, 94, 8), (1.8, 4, 1), .4)
        cyl(head, 'black', (s*7, 96, 0), 15, 3, 'x')
        ball(head, 'team', (s*8, 96, 0), (9, 14, 14), 20)
        torus(head, 'ivory', (s*9, 96, 0), 14, 1, 'x')
        cyl(head, 'steel', (s*17, 96, 0), 3, 3, 'x')
    rod(head, 'chrome', (0, 104, 0), (0, 112, 0), 1)
    ball(head, 'amber', (0, 112, 0), 3)
