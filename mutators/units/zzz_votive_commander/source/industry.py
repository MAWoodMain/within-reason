"""Wind, storage, fabrication and two grades of metal press."""

from runpy import run_path
from votive import *
from base import drum, fork, plinth


def wind(b):
    plinth(b, 21)
    drum(b, sand, 5, 13, 14, 10)
    drum(b, team, 13, 16, 11)
    drum(b, tan, 16, 18, 11, 8)
    for s in sides:
        for t in sides:
            box(b, cream, s * 10, 9, t * 10, 7, 10, 7, 0.65)
            box(b, rust, s * 10, 14, t * 10, 4, 2, 4)
    # Three twisted sails around a vertical spindle.
    rotor = child(b, "rotor", 0, 18, 0)
    drum(rotor, steel, 0, 41, 2.7)
    for h in (1, 38):
        drum(rotor, brass, h - 1, h + 1, 5)
        for i in range(3):
            a = i * 2 * pi / 3 + (h - 1) * 0.031
            rod(rotor, tan, (0, h, 0), (15 * cos(a), h, 15 * sin(a)), 1.3)
    drum(rotor, team, 39, 43, 5, 0.5)
    drum(rotor, lamp, 43, 45, 2.6)
    for i in range(3):

        def vane(v, edge):
            a = i * 2 * pi / 3 + v * 1.15 + edge * 0.29
            r = 14 + edge * 3
            return r * cos(a), 1 + 37 * v, r * sin(a)

        for j in range(12):
            lo, hi = j / 12, (j + 1) / 12
            paint = (
                tan,
                cream,
                team,
                team,
                sand,
                sand,
                sand,
                sand,
                team,
                team,
                cream,
                tan,
            )[j]
            rod(rotor, brass, vane(lo, 1), vane(hi, 1), 0.7, n=5)
            rod(rotor, steel, vane(lo, -1), vane(hi, -1), 0.6, n=5)
            for s in sides:
                a = i * 2 * pi / 3 + lo * 1.15
                panel(
                    rotor,
                    paint,
                    [vane(lo, -1), vane(lo, 1), vane(hi, 1), vane(hi, -1)],
                    (s * cos(a), 0, s * sin(a)),
                )


def vault(b):
    plinth(b, 30)
    shell(b, olive, [(6, 25, -25, 25), (19, 24, -24, 24), (25, 18, -18, 18)])
    for s in sides:
        for d in sides:
            x, z = s * 19, d * 19
            rod(b, iron, (x, 5, z), (x, 25, z), 8)
            for y, color in ((8, tan), (13, lamp), (18, lamp), (23, tan), (26, team)):
                rod(b, color, (x, y, z), (x, y + 2, z), 8.25)
            rod(b, cream, (x, 28, z), (x, 30, z), 8.2, 0.69)
            rod(b, brass, (x, 30, z), (x, 31, z), 4)
        box(b, team, 0, 16, s * 24, 22, 21, 4, 0.86)
        box(b, iron, 0, 15, s * 26, 15, 19, 2)
        box(b, brass, 0, 15, s * 27, 2, 18, 1)
        for h in (9, 19):
            box(b, steel, 0, h, s * 27, 16, 2, 1.5)
        for h in range(8, 20, 3):
            box(b, tan, s * 25, h, 0, 4, 2, 20, 0.85)
    # Reinforced lock with a tuning fork stamped into the vault lid.
    drum(b, brass, 24, 27, 16, 14)
    drum(b, sand, 27, 29, 13)
    box(b, tan, 0, 29, 4, 3, 2, 11)
    box(b, tan, 0, 29, -1, 13, 2, 3)
    for s in sides:
        box(b, tan, 5 * s, 29, -5, 3, 2, 8)


def scribe(b):
    plinth(b, 20)
    drum(b, olive, 6, 13, 14, 10)
    drum(b, tan, 13, 15, 10)
    drum(b, team, 15, 17, 9)
    turret = child(b, "turret", 0, 17, 0)
    drum(turret, iron, 0, 3, 9)
    for s in sides:
        box(turret, sand, s * 8, 5, 0, 6, 11, 12, 0.84)
        rod(turret, cream, (s * 5, 10, 0), (s * 11, 10, 0), 6)
        rod(turret, team, (s * 11, 10, 0), (s * 12, 10, 0), 4.5)
        rod(turret, tan, (s * 12, 10, 0), (s * 13, 10, 0), 2.5)
        box(turret, rust, s * 8, 6, 6, 3, 6, 1)
    pen = child(turret, "pen", 0, 10, 0)
    rod(pen, brass, (0, 0, -7), (0, 0, 6), 4.7)
    rod(pen, lamp, (0, 0, 6), (0, 0, 14), 2.2)
    rod(pen, tan, (0, 0, -7), (0, 0, -10), 4.8, 0.63)
    for s in sides:
        box(pen, team, s * 4, 0, 10, 3, 5, 11)
        box(pen, cream, s * 4, 0, 16, 3, 5, 3)
        box(pen, lamp, s * 4, 0, 17.5, 2, 3, 1)
    child(pen, "flare", 0, 0, 17)


def press(b, advanced):
    # The shared converter COB lifts the core 10 elmos when the press
    # engages, exposing an incandescent shaft and spinning its crown.
    plinth(b, 30 if advanced else 22)
    h = 29 if advanced else 20
    collar = child(b, "collar", 0, 6, 0)
    drum(collar, olive, 0, h - 4, 13, 10)
    for y in range(2, h - 4, 4):
        drum(collar, brass, y, y + 1, 13.2 - 3 * y / (h - 4))
    drum(collar, team, h - 5, h - 1, 11)
    drum(collar, tan, h - 1, h, 11, 10)
    core = child(collar, "core", 0, h, 0)
    drum(core, lamp, -12, 1, 7)
    for y in (-10, -7, -4, -1):
        drum(core, rust, y, y + 1, 8)
    drum(core, cream, 0, 3, 10, 8)
    rotor = child(core, "rotor", 0, 3, 0)
    drum(rotor, brass, 0, 4, 7, 3)
    drum(rotor, lamp, 4, 5, 3)
    for i in range(6):
        a = i * pi / 3
        rod(rotor, team, (4 * cos(a), 2, 4 * sin(a)), (9 * cos(a), 1, 9 * sin(a)), 1.7)
    for s in sides:
        for t in sides:
            x, z = (s * 20, t * 14) if advanced else (s * 13, t * 10)
            height = h + 14 if advanced else h
            box(b, sand, x, height / 2 + 2, z, 10, height - 5, 10, 0.79)
            box(b, team, x, height - 1, z, 8, 4, 8)
            box(b, tan, x, height + 1, z, 9, 1, 9)
            box(b, rust, x, 12, z + t * 4.7, 4, 11, 1)
            rod(b, steel, (x, height - 6, z), (s * 8, h - 3, t * 6), 1.2)
            if advanced:
                for k in sides:
                    box(b, cream, x + k * 2.7, height + 5, z, 3, 8, 7, 0.73)
                box(b, olive, x, 22, z + t * 6, 10, 32, 7, 0.7)
                box(b, tan, x, 38, z + t * 6, 8, 1.5, 5)
                fork(b, x, 25, z + t * 9.2, 10)
        # Ingot feed conveyor.
        z = 20 if advanced else 15
        box(b, iron, 0, 7, s * z, 14, 3, 12)
        for j in (-4, 0, 4):
            box(b, tan, 0, 9, s * (z + j), 10, 2.5, 3.7, 0.79)
        for k in sides:
            box(b, steel, k * 7, 9, s * z, 1, 3, 12)
        if advanced:
            for y in range(8, 29, 4):
                box(b, brass, 20 * s, y, 0, 12, 2, 17)
            box(b, lamp, 20 * s, 17, 0, 9, 24, 15)
            box(b, team, 20 * s, 30, 0, 11, 3, 16)


if __name__ == "__main__":
    for key, build, radius, height, tier in [
        ("wind", wind, 37, 63, 1),
        ("vault", vault, 41, 31, 1),
        ("scribe", scribe, 28, 33, 1),
        ("mill", lambda b: press(b, False), 33, 34, 1),
        ("mint", lambda b: press(b, True), 46, 52, 2),
    ]:
        base = lib.PieceMesh("base")
        build(base)
        export("zzz_votive_" + key, base, radius, height, tier)
    sheet("industry")
    compiler = ROOT.parent / "zzz_eco_t3_energy_converter/source/build.py"
    (ROOT / "scripts" / "zzz_votive_press.cob").write_bytes(
        run_path(str(compiler))["build_converter_cob"]()
    )
