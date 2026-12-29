"""Vehicle assembly, titan gantry, flight deck and deep-water fabrication."""

from factories import banner, belfry, buttress, emitter, floor, lancet, pinnacle
from votive import *
from regalia import arch, bell, fork, seal


def platter(base, radius, count):
    """Flush, articulated indexing table below the fabrication point."""
    p = child(base, "rotor", 0, 1.5, 0)
    for i, c in enumerate((brass, iron, tan, sand)):
        rod(p, c, (0, 0, 0), (0, 0.1 + i * 0.06, 0), radius * (1 - i * 0.09), n=24)
    for i in range(count):
        a = 2 * pi * i / count

        # A shallow quad keeps the markings below the pad and clear of the unit's feet.
        def corner(r, offset):
            angle = a + offset
            return (cos(angle) * r * radius, 0.31, sin(angle) * r * radius)

        panel(
            p,
            team if i % 2 else cream,
            [
                corner(0.49, -0.08),
                corner(0.49, 0.08),
                corner(0.7, 0.08),
                corner(0.7, -0.08),
            ],
            (0, 1, 0),
        )
    rod(p, olive, (0, 0, 0), (0, 0.34, 0), radius * 0.43, n=12)


def arsenal():
    b = lib.PieceMesh("base")
    floor(b, 54)
    platter(b, 24, 12)
    shell(b, sand, [(1, 50, -54, -28), (18, 48, -53, -30), (29, 33, -51, -33)])
    box(b, tan, 0, 28.5, -42, 67, 2, 20)
    belfry(b, 0, 29, -42)
    emitter(b, 0, 19, -30)
    for s in sides:
        x = 44 * s
        # Twin inclined tracks and hoists over banks of hydraulic rams.
        box(b, olive, x, 7, 3, 20, 12, 87)
        box(b, steel, x, 13, 8, 18, 2, 74)
        for z in range(-24, 44, 12):
            rod(b, iron, (x, 12, z), (x, 21, z), 5.6)
            rod(b, tan, (x, 21, z), (x, 23, z), 5.8)
            rod(b, team, (x, 23, z), (x, 25, z), 4)
            box(b, cream, x + s * 8, 7, z, 5, 13, 6, 0.7)
        for z in (-15, 26):
            rod(b, cream, (x, 22, z), (32 * s, 44, z), 4.7, 0.82, 6)
            rod(b, tan, (s * 51, 13, z), (s * 34, 44, z), 1.9, n=4)
            rod(b, sand, (s * 49, 9, z + 9), (s * 37, 35, z), 3.2, n=4)
            box(b, team, s * 32, 45, z, 9, 6, 9, 0.74)
            rod(b, tan, (s * 32, 48, z), (s * 32, 54, z), 4, 0.12, 4)
            rod(b, brass, (x, 15, z - 8), (32 * s, 44, z), 1.7)
            rod(b, iron, (32 * s, 44, z), (22 * s, 41, z), 3.7)
            box(b, rust, 22 * s, 40, z, 8, 7, 8, 0.8)
            rod(b, lamp, (22 * s, 38, z), (22 * s, 33, z), 2.8, 0.4)
        for z in range(-24, 49, 8):
            box(b, steel, 29 * s, 2, z, 6, 1.2, 5)
            if abs(z) >= 24:
                box(b, black, 17 * s, 1.9, z, 10, 0.6, 4)
        banner(b, 23 * s, 24, -29)
        arch(b, 23 * s, 5, -30, 17, 24)
        # Tuning anvils at the hoist pivots rise above the lift cylinders.
        fork(b, s * 44, 25, 0, 29)
        for z in range(-18, 44, 12):
            lancet(b, s * 54, 1.5, z, 7, 11, (s, 0), rust)
        for i in range(3):
            x = s * (10 + i * 12)
            box(b, cream, x, 13, -53, 4, 21, 5, 0.9)
            box(b, team, x - s * 6, 12, -53, 7, 16, 3)
            lancet(b, x - s * 6, 4, -54.5, 6, 17, (0, -1))
    return b


def spire_cap(base, x, y, z):
    for c, dy, dy2, r, r2 in [
        (tan, 0, 4, 15, 14),
        (glass, 4, 13, 12, 12),
        (tan, 13, 15, 14, 14),
        (sand, 15, 20, 14, 12),
        (team, 20, 35, 12, 4),
        (tan, 35, 37, 5, 4),
        (cream, 37, 44, 4, 1.5),
        (tan, 44, 50, 2, 0.3),
    ]:
        rod(base, c, (x, y + dy, z), (x, y + dy2, z), r, r2 / r, 10)
    for a in range(8):
        dx, dz = 12 * cos(a * pi / 4), 12 * sin(a * pi / 4)
        rod(base, lamp, (x + dx, y + 4, z + dz), (x + dx, y + 13, z + dz), 1.35, n=4)
        if a % 2 == 0:
            rod(
                base,
                brass,
                (x + dx, y + 20, z + dz),
                (x + dx / 3, y + 35, z + dz / 3),
                1.15,
                n=4,
            )


def basilica():
    b = lib.PieceMesh("base")
    floor(b, 94)
    platter(b, 58, 20)
    # Great arch over a clear bay. The tallest walker is 82 elmos.
    box(b, olive, 0, 24, -77, 173, 47, 32, 0.95)
    box(b, tan, 0, 47, -77, 171, 4, 32)
    box(b, cream, 0, 55, -77, 166, 13, 29, 0.88)
    for s in sides:
        x = s * 76
        box(b, sand, x, 13, 0, 34, 24, 164)
        for z, h in [(-71, 111), (-18, 81), (36, 45), (72, 28)]:
            buttress(b, x, z, 29 if z < 0 else 23, h)
            if z < 0:
                spire_cap(b, x, h + 2, z)
            else:
                pinnacle(b, x, h + 2.6, z, 24, 29)
        # Flying buttresses on either side of the nave, beyond the build lane.
        for z, h, length, drop in (
            (-71, 97, 53, 27),
            (-18, 68, 54, 30),
            (36, 38, 36, 17),
        ):
            for side in sides:
                edge = x + side * 10
                rod(b, cream, (edge, h, z), (edge, h - drop, z + length), 3.5, n=4)
                rod(
                    b, tan, (edge, h + 3, z), (edge, h - drop + 3, z + length), 1.6, n=4
                )
        for z in (-44, 9):
            box(b, cream, x, 29, z, 28, 25, 17, 0.7)
            box(b, team, x, 43, z, 20, 4, 14)
        banner(b, x, 22, 88)
        # Vault ribs tie the lateral aisles into the overhead assembly truss.
        rod(b, cream, (x, 72, -57), (s * 34, 102, -57), 8, n=6)
        rod(b, brass, (x, 65, -57), (s * 30, 100, -57), 3)
        rod(b, tan, (x, 99, -57), (s * 31, 102, -57), 4)
        for i in range(4):
            col = s * (16 + i * 15)
            box(b, cream, col, 23, -92, 6, 45, 7, 0.85)
            box(b, tan, col, 10, -92, 8, 4, 8)
            lancet(b, col - s * 8, 8, -93, 10, 38, (0, -1))
            lancet(b, col - s * 8, 8, -61, 10, 38)
            box(b, tan, col, 23, -61, 3.5, 46, 4, 0.8)
        for z in (1, 33, 65):
            box(b, tan, x + s * 16, 12, z, 4, 21, 12, 0.75)
        # The rear gallery carries the two fixed casting bells.
        arch(b, s * 30, 61, -77, 49, 47)
        rod(b, brass, (s * 12, 94, -77), (s * 49, 94, -77), 2)
        bell(b, s * 30, 73, -77, 13.45)
        fork(b, s * 47, 110, -57, 31)
        rod(b, team, (s * 46, 110, -57), (s * 46, 115, -57), 9, 0.73, 8)
    box(b, sand, 0, 103, -57, 133, 11, 24, 0.93)
    box(b, tan, 0, 109, -57, 131, 3, 25)
    for x in (-44, -30, 30, 44):
        banner(b, x, 107, -43)
    belfry(b, 0, 110, -57, 1.85)
    emitter(b, 0, 100, -45)
    return b


def scanner(base, x, y, z):
    """Revolving fan array perched above a control room."""
    p = child(base, "rotor", x, y, z)
    rod(p, iron, (0, 0, 0), (0, 13, 0), 3)
    for i in range(-3, 4):
        dx = i * 4.5
        box(p, cream, dx, 14, i * i * 0.6, 4.6, 16 - abs(i) * 2, 3, 0.93)
        box(p, team, dx, 14, i * i * 0.6 + 1.6, 4, 11 - abs(i) * 2, 0.8)
    rod(p, tan, (0, 14, 0), (0, 14, 9), 1)
    box(p, lamp, 0, 14, 9, 4, 4, 4)


def aerie():
    b = lib.PieceMesh("base")
    floor(b, 78)
    # Split runway with a recessed landing disc.
    for i, c in enumerate((cream, olive, team, iron)):
        rod(b, c, (0, 1.5, 0), (0, 1.66 + i * 0.08, 0), 49 - i * 3, n=24)
    for z in range(-31, 73, 12):
        box(b, cream, 0, 2, z, 2, 0.5, 8)
    for s in sides:
        for z in range(-32, 69, 10):
            box(b, team, s * 23, 2, z, 4, 0.6, 8)
        for z in (-27, 27):
            box(b, tan, s * 13, 2, z, 16, 0.7, 3)
    box(b, sand, 0, 19, -63, 99, 37, 25)
    box(b, tan, 0, 38, -63, 102, 3, 26)
    box(b, cream, 0, 42, -63, 89, 6, 24, 0.8)
    belfry(b, 0, 45, -63, 1.5)
    emitter(b, 0, 32, -51)
    for s in sides:
        x = s * 61
        buttress(b, x, -54, 27, 64)
        banner(b, x, 53, -35)
        arch(b, x, 32, -36, 18, 29)
        # Glazed launch-control chapels either side of the nano aperture.
        for dx in (14, 28, 41):
            lancet(b, dx * s, 5, -50.5, 11, 31)
            box(b, tan, (dx - 6) * s, 19, -50.5, 2, 35, 3, 0.8)
        for dx in (6, 18, 30, 42):
            lancet(b, dx * s, 4, -75.5, 11, 32, (0, -1))
            if dx != 6 or s > 0:
                box(b, cream, (dx - 6) * s, 19, -75.5, 2, 36, 3, 0.7)
        # Vertical launch nozzles on outriggers.
        for z in (-15, 24, 57):
            h = 27 - z * 0.2
            rod(b, sand, (x, 1, z), (x, h - 8, z), 16, 0.88, 12)
            for i, c in enumerate((team, tan, black, lamp, glass, olive)):
                y = h - 8 + i * 1.5
                rod(b, c, (x, y, z), (x, y + 1.55, z), 15 - i * 2, n=12)
            for sign in sides:
                rod(
                    b,
                    cream,
                    (x + sign * 13, 2, z),
                    (x + sign * 13, h + 7, z - 9),
                    3.5,
                    0.6,
                    4,
                )
            # The outer row of vanes forms a descending set of listening forks.
            box(b, tan, x + s * 12, h + 7, z - 9, 6, 2, 6)
            fork(b, x + s * 12, h + 8, z - 9, h * 0.82)
    scanner(b, -61, 66, -54)
    pinnacle(b, 61, 66.6, -54, 25, 23)
    return b


def harbor():
    b = lib.PieceMesh("base")
    child(b, "pad", 0, 0, 0)
    # Overhead travel crane above the open slipway.
    for z in (-72, -51):
        box(b, sand, 0, 55, z, 157, 9, 11)
        box(b, tan, 0, 60, z, 157, 2, 11)
        for x in range(-48, 49, 16):
            box(b, team, x, 55, z, 13, 6, 12)
    box(b, cream, 0, 61, -61, 60, 5, 34)
    belfry(b, 0, 63, -61, 1.1)
    emitter(b, 0, 52, -45)
    for s in sides:
        x = 79 * s
        box(b, iron, x, 0, 0, 32, 19, 184)
        box(b, cream, x, 10, 0, 32, 8, 183, 0.92)
        box(b, sand, x, 17, 0, 30, 8, 175, 0.95)
        buttress(b, x, -63, 26, 66)
        banner(b, x, 49, -44)
        if s < 0:
            fork(b, x, 68, -63, 27)
        # Overhead ribs leave the hull channel clear below the crane.
        for z in (-72, -51):
            rod(b, tan, (x, 54, z), (s * 29, 61, z), 3, n=4)
            rod(b, cream, (x, 38, z), (s * 57, 53, z), 4, n=4)
        box(b, tan, s * 46, 60, -61, 33, 3, 16)
        arch(b, s * 44, 61.5, -61, 29, 30)
        rod(b, tan, (s * 32, 77, -61), (s * 56, 77, -61), 1.2)
        bell(b, s * 44, 66, -61, 7.2)
        for z in range(-69, 89, 22):
            box(b, tan, x + s * 14, 8, z, 5, 15, 10, 0.9)
            box(b, team, x, 21, z, 21, 3, 16)
            box(b, lamp, x - s * 14, 14, z, 4, 4, 13)
        # Paired cantilevered fitting stations above the outer pontoons.
        for z in (-22, 35):
            box(b, olive, x, 28, z, 23, 14, 25)
            rod(b, cream, (x, 32, z), (58 * s, 68, z - 19), 6, 0.75, 6)
            rod(b, steel, (x, 19, z - 18), (58 * s, 68, z - 19), 3)
            rod(b, tan, (58 * s, 68, z - 19), (41 * s, 68, z - 19), 4)
            box(b, team, s * 41, 68, z - 19, 10, 10, 12, 0.75)
            rod(b, iron, (s * 41, 68, z - 19), (s * 41, 39, z - 19), 1)
            box(b, rust, s * 41, 41, z - 19, 7, 7, 7)
            box(b, olive, s * 41, 68, z - 13.6, 8, 8, 2)
            seal(b, s * 41, 68, z - 12.6, 7)
            box(b, tan, s * 58, 69, z - 19, 14, 4, 14)
            pinnacle(b, s * 58, 71, z - 19, 13, 17)
            for i in range(3):
                lancet(b, s * 90.5, 22, z + 8 * i - 8, 7, 12, (s, 0))
        for c, lower, upper, r in [
            (olive, 20, 31, 10),
            (tan, 31, 34, 11),
            (lamp, 34, 40, 8),
            (tan, 40, 43, 10),
        ]:
            rod(b, c, (x, lower, 76), (x, upper, 76), r)
    scanner(b, 79, 68, -63)
    return b


if __name__ == "__main__":
    export("zzz_votive_arsenal", arsenal(), 73, 58)
    export("zzz_votive_basilica", basilica(), 147, 164, 3)
    export("zzz_votive_aerie", aerie(), 108, 92, 2)
    export("zzz_votive_harbor", harbor(), 135, 95, 2)
    sheet("halls")
