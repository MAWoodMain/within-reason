"""Order strategic structures. Regenerate with python3 -B source/strategy.py."""

from votive import *
from base import plinth, drum
import regalia
from factories import buttress, banner, lancet


def foundation(radius=31):
    b = lib.PieceMesh("base")
    plinth(b, radius)
    drum(b, sand, 6, 13, radius - 2, radius - 6)
    drum(b, brass, 12, 14, radius - 4)
    for s in sides:
        for t in sides:
            x, z = (radius - 11) * s, (radius - 11) * t
            box(b, olive, x, 8, z, 14, 10, 14, 0.74)
            box(b, team, x, 14, z, 11, 3, 11, 0.85)
            box(b, brass, x, 12.5, z, 12, 1.3, 12)
            for k in (-3, 0, 3):
                box(b, iron, x + k, 15.6, z, 1, 0.8, 8)
                box(b, lamp, x + k, 9, z + t * 6.3, 1.1, 4, 1)
    return b


def pall():
    b = foundation()
    for lo, hi, radius, color in [
        (14, 17, 21, olive),
        (17, 19, 18, team),
        (19, 21, 16, tan),
        (21, 24, 10, iron),
    ]:
        drum(b, color, lo, hi, radius)
    cage = child(b, "cage", 0, 23, 0)
    drum(cage, cream, 0, 3, 12, 8)
    # Sweep four ribs from the plinth to the crown of the turning cage.
    # Each station specifies radius, elevation, half width and the outward
    # offset in the radius/elevation plane. The cross-section turns with the rib.
    profile = [
        (8, 0, 5, 1, -2),
        (20, 5, 4, 1.5, -1.5),
        (23, 12, 3.5, 2, 0),
        (23, 24, 3, 2, 0.5),
        (20, 31, 3, 1.8, 1),
        (14, 37, 2.6, 1.3, 1.6),
        (6, 40, 2, 0.5, 2),
        (2, 40, 2, 0, 2),
    ]
    for i in range(4):
        a = i * pi / 2
        rings = []
        for r, y, width, dr, dy in profile:
            rings.append(
                [
                    (
                        (r + u * dr) * sin(a) + v * cos(a),
                        y + u * dy,
                        (r + u * dr) * cos(a) - v * sin(a),
                    )
                    for u, v in ((-1, -width), (1, -width), (1, width), (-1, width))
                ]
            )
        for j, (lower, upper) in enumerate(zip(rings, rings[1:])):
            for k, c in enumerate((glass, tan, sand, tan)):
                pts = [lower[k - 1], lower[k], upper[k], upper[k - 1]]
                panel(cage, team if j in (1, 4) else c, pts, None)
        regalia.fork(cage, 23 * sin(a), 15, 23 * cos(a), 18)
    drum(cage, brass, 38, 42, 5, 3)
    core = child(b, "core", 0, 46, 0)
    light = child(core, "light", 0, 0, 0)
    regalia.bell(core, 0, -4, 0, 12.5)
    # The suspended clapper and two relief bands light up on activation.
    for s in sides:
        rod(core, glass, (0, -11, 0), (0, -11 + s * 5, 0), 5, 0.12, 6)
        rod(light, lamp, (0, -11, 0), (0, -11 + s * 5, 0), 5.2, 0.14, 6)
    drum(light, lamp, -2.5, -1.5, 12.3, 10.7)
    drum(light, lamp, 6, 7, 8.1, 7.8)
    return b


def aegis():
    b = foundation()
    drum(b, cream, 14, 24, 21, 18)
    drum(b, olive, 24, 27, 18)
    drum(b, black, 27, 27.1, 13)
    child(b, "flare", 0, 32, 0)
    for i, s in enumerate((1, -1)):
        hatch = child(b, "door" + str(i + 1), s * 12, 29, 0)
        box(hatch, sand, -6 * s, 0, 0, 12, 3, 23)
        box(hatch, tan, -10 * s, 2, 0, 3, 1, 23)
        rod(hatch, steel, (0, 0, -12), (0, 0, 12), 2)
        for z in (-6, 0, 6):
            box(hatch, team, -5 * s, 2, z, 6, 1, 4)
        buttress(b, 22 * s, 0, 12, 33)
        rod(b, tan, (18 * s, 12, -16), (5 * s, 46, -21), 2)
    # Open belfry behind the silo. Keep the hinges and the readiness lamp
    # clear of the travelling door panels and their stock animation.
    box(b, sand, 0, 17, -22, 21, 23, 12, 0.74)
    box(b, team, 0, 28, -22, 19, 3, 13)
    for s in sides:
        box(b, cream, s * 8, 41, -22, 4, 25, 9, 0.83)
        box(b, olive, s * 8, 31, -22, 6, 8, 10, 0.8)
        regalia.arch(b, 0, 29, -22 + s * 4, 17, 23)
    regalia.bell(b, 0, 36, -22, 5.6)
    rod(b, iron, (-8, 45, -22), (8, 45, -22), 0.8)
    box(b, brass, 0, 52, -22, 21, 2, 12)
    box(b, team, 0, 54, -22, 18, 2, 10)
    box(b, red, 0, 20, 20, 12, 13, 4)
    regalia.seal(b, 0, 20, 22, 10)
    scan = child(b, "antenna", 0, 55, -22)
    box(scan, olive, 0, 1, 0, 26, 3, 8)
    for s in sides:
        regalia.fork(scan, 9 * s, 2, 0, 14)
    for name, color in [("greenlight", lamp), ("orangelight", rust)]:
        light = child(scan, name, 0, 6, 0)
        oval(light, color, 0, 0, 0, 3.2, 4.2, 3.2)
    return b


def relic():
    b = foundation(54)
    drum(b, sand, 14, 44, 44, 37)
    drum(b, cream, 44, 52, 38, 34)
    drum(b, brass, 52, 55, 34)
    drum(b, olive, 55, 59, 32)
    drum(b, black, 59, 59.1, 22)
    child(b, "flare", 0, 7, 0)
    for i, s in enumerate((1, -1)):
        hatch = child(b, "door" + str(i + 1), 0, 62, s * 18)
        box(hatch, sand, 0, 0, -9 * s, 36, 5, 18)
        box(hatch, rust, 0, 3, -16 * s, 36, 1.4, 3)
        rod(hatch, brass, (-21, 0, 0), (21, 0, 0), 2.9)
        for j in range(-2, 3):
            box(hatch, team if j % 2 else cream, j * 7, 3, -8 * s, 5, 1, 12)
        # The silo is flanked by two bell chapels with clear, open porches.
        box(b, olive, 0, 29, 38 * s, 32, 45, 11, 0.85)
        box(b, team, 0, 52, 42 * s, 32, 5, 17, 0.9)
        box(b, brass, 0, 55, 42 * s, 29, 2, 17)
        for dx in sides:
            box(b, cream, dx * 13, 29, 49 * s, 6, 42, 11, 0.82)
        regalia.arch(b, 0, 10, 54 * s, 31, 41)
        regalia.bell(b, 0, 21, 52 * s, 8.6)
        rod(b, iron, (-13, 35, 52 * s), (13, 35, 52 * s), 1.3)
        box(b, sand, 45 * s, 26, 0, 10, 36, 34, 0.86)
        for k in (-1, 0, 1):
            lancet(b, 50 * s, 14, k * 9, 8, 28 - abs(k) * 6, (s, 0))
        regalia.fork(b, 45 * s, 42, 0, 22)
        for j, t in enumerate(sides):
            x, z = 31 * s, 31 * t
            buttress(b, x, z, 20, 66)
            if t > 0:
                banner(b, x, 32, z + 15)
            box(b, olive, x, 71, z, 19, 7, 21, 0.64)
            box(b, tan, x, 76, z, 13, 6, 15, 0.38)
            light = child(b, "light" + str(i * 2 + j + 1), x, 79, z)
            oval(light, rust, 0, 0, 0, 3, 4, 3)
    return b


def matins():
    b = foundation()
    drum(b, olive, 14, 23, 23, 20)
    drum(b, tan, 21, 24, 22)
    drum(b, black, 24, 26, 19)
    turret = child(b, "turret", 0, 26, 0)
    drum(turret, sand, 0, 5, 23, 21)
    for s in sides:
        box(turret, sand, 17 * s, 13, 0, 13, 26, 32, 0.86)
        box(turret, brass, 17 * s, 24, 0, 14, 2, 32)
        box(turret, cream, 17 * s, 27, 0, 13, 5, 30, 0.75)
        box(turret, team, 17 * s, 29, 0, 9, 2, 23)
        # Graduated pipe organ vents down the rear of each trunnion.
        for k in (-1, 0, 1):
            x = (17 + 3.4 * k) * s
            h = 31 - abs(k) * 5
            rod(turret, brass, (x, 4, -16), (x, h, -16), 1.6, n=6)
            rod(turret, tan, (x, h - 2, -16), (x, h, -16), 1.8, 1.16, 6)
            rod(turret, black, (x, h, -16), (x, h + 0.3, -16), 1.25, n=6)
        box(turret, red, s * 17, 14, 15, 11, 17, 3)
        regalia.arch(turret, 17 * s, 5, 17, 13, 20)
        regalia.seal(turret, 17 * s, 13, 16.5, 8.7)
        rod(turret, brass, (10 * s, 17, 0), (25 * s, 17, 0), 10)
        rod(turret, olive, (25 * s, 17, 0), (26 * s, 17, 0), 8)
        rod(turret, lamp, (26 * s, 17, 0), (27 * s, 17, 0), 3)
    sleeve = child(turret, "sleeve", 0, 17, 0)
    box(sleeve, olive, 0, 0, 0, 19, 19, 24)
    for s in sides:
        rod(sleeve, steel, (s * 7, 0, 7), (s * 7, 0, 30), 2.4)
        rod(sleeve, rust, (s * 7, 0, 21), (s * 7, 0, 27), 2.8)
    barrel = child(sleeve, "barrel", 0, 0, 0)
    rod(barrel, iron, (0, 0, 1), (0, 0, 72), 7.8, 0.61, 12)
    # Seven bronze reinforcement rings taper into a flared bell-mouth.
    for k in range(7):
        z = 14 + k * 5
        rod(
            barrel,
            tan if k % 2 == 0 else brass,
            (0, 0, z),
            (0, 0, z + 2),
            8.8 - 0.35 * k,
            1,
            10,
        )
    for s in sides:
        box(barrel, cream, 5 * s, 0, 52, 3, 7, 27)
        box(barrel, lamp, 6.6 * s, 0, 52, 1, 2, 22)
        rod(barrel, sand, (0, 6 * s, 42), (0, 7 * s, 63), 2, 0.68, 5)
    for z, end, color, r, tip in [
        (60, 64, sand, 8, 6.5),
        (64, 70, brass, 6.5, 8),
        (70, 73, tan, 8, 10.5),
        (73, 74, brass, 10.5, 10.5),
        (74, 74.5, black, 8.7, 8.7),
        (74.5, 75, lamp, 5, 5),
    ]:
        rod(barrel, color, (0, 0, z), (0, 0, end), r, tip / r, 12)
    child(barrel, "flare", 0, 0, 76)
    return b


if __name__ == "__main__":
    export("zzz_votive_pall", pall(), 42, 65, 2)
    export("zzz_votive_aegis", aegis(), 44, 71, 2, (0, 29, 0))
    export("zzz_votive_relic", relic(), 69, 82, 2, (0, 36, 0))
    export("zzz_votive_matins", matins(), 43, 58, 2)
    sheet("strategy")
