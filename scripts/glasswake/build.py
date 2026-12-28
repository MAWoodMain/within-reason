"""Rebuild Glasswake creatures, icons and a studio sheet with Python, NumPy and Pillow.

Run python3 scripts/glasswake/build.py from the repository root. Coordinates
are in engine units, +Z forward, +Y up. All six hips are independent pivots.
"""

from math import sin, cos, tau
from pathlib import Path
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts/moba_assets"))
from s3o_lib import (  # noqa: E402
    PieceMesh,
    _collect_world_tris,
    _load_font,
    _render_mesh_view,
    validate_s3o,
    write_s3o,
)

PACK = ROOT / "mutators/glasswake"
# Diffuse RGB, team mask, luminescence, reflectivity.
TILES = {
    "ink": (13, 26, 38, 0, 0, 63),
    "slate": (23, 48, 66, 0, 0, 109),
    "teal": (25, 82, 102, 0, 0, 125),
    "jade": (54, 132, 135, 0, 5, 138),
    "foam": (162, 223, 207, 0, 12, 120),
    "ivory": (255, 228, 154, 0, 55, 83),
    "amber": (244, 111, 18, 0, 151, 88),
    "sun": (255, 190, 50, 0, 220, 60),
    "copper": (170, 75, 17, 0, 40, 90),
    "bronze": (213, 141, 65, 0, 23, 127),
    "team": (187, 209, 195, 202, 13, 107),
    "honey": (248, 131, 24, 0, 140, 115),
}


def uv(tile):
    row, col = divmod(tuple(TILES).index(tile), 4)
    x, y = 64 * col, 64 * row
    return tuple(v / 255 for v in (x + 6, y + 6, x + 57, y + 57))


def textures():
    base = np.zeros((256, 256, 4), np.uint8)
    light = np.zeros_like(base)
    light[:, :, 3] = 255
    y, x = np.mgrid[:64, :64]
    # Mineral veins and a band of refracted light on each glass face.
    vein = np.sin(x * 0.12 + np.cos(y * 0.16) + 0.21 * y)
    sparkle = np.random.default_rng(341).normal(size=x.shape)
    for idx, (tile, color) in enumerate(TILES.items()):
        row, col = divmod(idx, 4)
        cell = np.s_[row * 64 : row * 64 + 64, col * 64 : col * 64 + 64]
        shading = 6 * sparkle + 5 * vein + 25 * vein**48 + (32 - y) * 0.58 + 32 * (x < 8)
        if tile in ("amber", "honey"):
            shading = 33 * np.sin(x * 0.22) + 0.96 * (30 - y) + 4 * sparkle
            if tile == "honey":
                # Bright membranes around a staggered lattice of amber cells.
                xx = x + 1.5 * np.sin(0.2 * y)
                yy = y + 2 * np.cos(0.13 * x)

                def dist(u, v):
                    return np.hypot((u % 24) - 12, (v % 42) - 21)

                shading += 86 * (np.minimum(dist(xx, yy), dist(xx + 12, yy + 21)) > 10.4)
        base[cell][:, :, :3] = np.clip(np.array(color[:3]) + shading[:, :, None], 0, 255)
        base[cell][:, :, 3] = color[3]
        light[cell][:, :, :2] = color[4:]
    return base, light


def piece(parent, name, at):
    child = PieceMesh(name, at)
    parent.children.append(child)
    return child


def loft(p, rings, materials, sides=7, ref=(0, 0, 1)):
    join(p, sections(rings, sides, ref), materials)


def sections(rings, sides, ref):
    """Sweep cross-sections along a bent spine. Zero-radius ends close the tips."""
    xyz = np.array([r[:3] for r in rings])
    strips = []
    for i, ring in enumerate(rings):
        axis = xyz[min(i + 1, len(rings) - 1)] - xyz[max(i - 1, 0)]
        axis = axis / np.linalg.norm(axis)
        a = np.cross(ref, axis)
        a /= np.linalg.norm(a)
        b = np.cross(axis, a)
        strips.append(
            [
                xyz[i] + a * ring[3] * cos(tau * j / sides) + b * ring[-1] * sin(tau * j / sides)
                for j in range(sides)
            ]
        )
    return strips


def join(p, strips, materials):
    sides = len(strips[0])
    for i, material in enumerate(materials):
        for j in range(sides):
            k = (j + 1) % sides
            tile = material[j % len(material)] if isinstance(material, tuple) else material
            p.add_quad(strips[i][j], strips[i][k], strips[i + 1][k], strips[i + 1][j], uv(tile))


def pearl(p, center, size, tile="sun", detail=7):
    p.add_ellipsoid(*size, center=center, lat_segs=4, lon_segs=detail, uv_rect=uv(tile))


def legs(body, width, depth, thick):
    height = body.offset[1]
    for sign, prefix in ((-1, "l"), (1, "r")):
        for i, side in enumerate((1, 0, -1)):
            x = sign * width * (0.34 if side else 0.42)
            z = side * depth * 0.31
            leg = piece(body, prefix + str(i + 1), (x, 0, z))
            dx = sign * width * (0.79 if side else 1) - x
            dz = side * depth * 0.85 - z
            loft(
                leg,
                [
                    (0, 0, 0, 0),
                    (0.25 * dx, 0, 0.17 * dz, thick),
                    (0.6 * dx, 0.27 * height, 0.43 * dz, thick * 0.76),
                    (0.65 * dx, 0.25 * height, 0.48 * dz, thick * 0.81),
                    (0.83 * dx, -0.09 * height, 0.69 * dz, thick * 0.96),
                    (0.97 * dx, -0.62 * height, 0.9 * dz, thick * 0.48),
                    (dx, -height, dz, 0),
                ],
                ["ink", "slate", "bronze", "teal", "slate", "ivory"],
                6,
            )


def shell(body, center, size, tile, n=12, sweep=0):
    """Overhanging ridged shield with scalloped tips and bright exposed rim."""
    x, y, z = center
    w, h, d = size
    rows = []
    for r, lift in [(0, -0.33), (1, -0.05), (0.95, 0.08), (0.76, 0.58), (0.39, 0.91), (0, 1)]:
        row = []
        for j in range(n):
            a = tau * j / n
            flare = (j % 2) * r**3
            row.append(
                (
                    x + w * r * cos(a) * (1 + 0.07 * flare),
                    y + h * (lift - 0.18 * flare),
                    z + d * r * sin(a) * (1 + 0.12 * flare) - sweep * r**2 * abs(cos(a)),
                )
            )
        rows.append(row)
    for k, mat in enumerate(["ink", "bronze", tile, tile, "teal"]):
        for j in range(n):
            i = (j + 1) % n
            color = "jade" if k == 2 and j % 4 == 0 else mat
            body.add_quad(rows[k][j], rows[k + 1][j], rows[k + 1][i], rows[k][i], uv(color))


def skip():
    root = PieceMesh("base")
    body = piece(root, "body", (0, 4, 0))
    legs(body, 9.5, 10, 1)
    pearl(body, (0, 0, 0), (4, 2.1, 8), "ink")
    for i, (z, w) in enumerate([(-8, 2.2), (-5, 3.8), (-2, 5), (1, 5.6), (4, 5.4)]):
        shell(body, (0, 0.36, z), (w, w * 0.65, 4.1), ["slate", "teal", "team", "teal", "slate"][i], 8, 1.6)
    jaw = piece(body, "weapon", (0, 0, 6))
    piece(jaw, "muzzle", (0, 0, 6))
    for s in (-1, 1):
        pearl(body, (2 * s, -0.3, 6.3), (1.48, 1.45, 1.4), "amber")
        pearl(body, (s, -0.3, 7.3), (0.75, 1, 0.8))
        loft(
            jaw,
            [
                (2 * s, 0.2, -2, 0),
                (3 * s, 0.9, 1, 1.58, 1.05),
                (3.2 * s, 0.3, 3, 1.2, 0.67),
                (2 * s, -0.44, 6.4, 0),
            ],
            ["teal", "jade", "ivory"],
            6,
            (0, 1, 0),
        )
    return root


def crab(width, height, depth, thickness, armor):
    root = PieceMesh("base")
    body = piece(root, "body", (0, height, 0))
    legs(body, width, depth, thickness)
    pearl(body, (0, 0, 0), (0.64 * width, 0.58 * height, 0.73 * depth), "ink", 12)
    for s in (-1, 1):
        for i in range(3):
            angle = 0.2 + i * 0.34
            pearl(
                body,
                (0.67 * s * width * sin(angle), -0.18 * height, 0.73 * depth * cos(angle)),
                (0.125 * width, 0.275 * height, 0.13 * depth),
                "amber" if i != 1 else "sun",
            )
    shell(body, (0, 0.1 * height, 0), (0.79 * width, 0.87 * height, 0.8 * depth), armor, 16)
    return root, body


def bulwark():
    root, body = crab(19, 8, 17, 2.25, "slate")
    for s in (-1, 1):
        shell(body, (8 * s, 1, 4.2), (8.5, 6.6, 9), "teal", 10, 4.5)
        shell(body, (8 * s, 0.2, -4.5), (7.9, 5.7, 9.1), "team", 10, 3.5)
    # Thick, steeply raked wedge of armor over the face.
    shell(body, (0, 3, 3), (10, 7, 11), "teal", 10, 3)
    jaw = piece(body, "weapon", (0, -0.9, 10))
    piece(jaw, "muzzle", (0, 0, 5))
    pearl(jaw, (0, 0, 2), (2.2, 1.8, 2.7))
    for s in (-1, 1):
        loft(
            jaw,
            [(5 * s, 0, -4, 0), (5.8 * s, -0.4, 1, 2.1), (4.1 * s, -1, 4.4, 1.57), (1.9 * s, -0.9, 6.6, 0)],
            ["ink", "slate", "bronze"],
            6,
            (0, 1, 0),
        )
    return root


def horn(p, base, length, radius, bend, sides=10):
    """Fluted, hollow lip. Sweep along a quadratic spine, then line the bore."""
    x, y, z = base
    dx, dz = bend

    def row(t, r):
        return (x + dx * t * t, y + t * length, z + dz * t * t, r * radius)

    flutes = ("honey", "amber", "copper", "amber")
    outer = [(0, 0), (0.15, 0.77), (0.4, 0.49), (0.72, 0.58), (0.94, 0.91), (1, 1)]
    inner = [(1, 0.86), (0.94, 0.79), (0.72, 0.49), (0.49, 0)]
    rings = sections([row(*v) for v in outer], sides, (0, 0, 1))
    # Reuse the same tangent frames inside the bore for consistent wall thickness.
    for j, (t, r) in enumerate(inner[:-1]):
        center = np.array(row(t, 0)[:3])
        rings.append(center + (np.array(rings[len(outer) - 1 - j]) - center) * r / outer[-1 - j][1])
    rings.append([row(*inner[-1])[:3]] * sides)
    join(p, rings, ["ink", "bronze", flutes, flutes, "sun", "ivory", "amber", "copper", "sun"])
    return tuple(row(1, 0)[:3])


def bell():
    root, body = crab(18, 10, 17, 2.25, "teal")
    for s in (-1, 1):
        shell(body, (8 * s, 3, -1), (6.4, 5.8, 10), "team", 8, 2)
        pearl(body, (5 * s, 2, -9), (4.5, 5.5, 5), "honey", 10)
    weapon = piece(body, "weapon", (0, 6, -4))
    mouth = horn(weapon, (0, -3, 0), 15, 7.8, (0, 19), 16)
    piece(weapon, "muzzle", mouth)
    return root


def crown():
    root, body = crab(45, 22, 42, 7, "slate")
    for s in (-1, 1):
        for i in range(3):
            shell(
                body,
                ((22 if i == 1 else 17) * s, 4, (1 - i) * 17),
                (15, 13, 18),
                "team" if i == 1 else "teal",
                12,
                6,
            )
        # Crystalline forward spurs distinguish the boss at ground level.
        loft(
            body,
            [
                (18 * s, 1, 16, 0),
                (22 * s, 3, 22, 7),
                (21 * s, 1, 30, 4.6),
                (17 * s, -4, 36, 2.8),
                (12 * s, -9, 39, 0),
            ],
            ["slate", "teal", "bronze", "ivory"],
            8,
            (0, 1, 0),
        )
        for x, z, height, r in [
            (21, -13, 25, 6),
            (14, -21, 31, 5.7),
            (25, 1, 18, 4.8),
            (14, 10, 19, 5.2),
            (12, -3, 32, 6.35),
            (6, 17, 17, 4.5),
        ]:
            horn(body, (x * s, 8, z), height, r, (0.42 * x * s, z * 0.43))
    horn(body, (0, 10, -21), 36, 7.1, (0, -11))
    weapon = piece(body, "weapon", (0, 14, 0))
    mouth = horn(weapon, (0, -4, -4), 39, 8.6, (0, 10), 16)
    piece(weapon, "muzzle", mouth)
    return root


def kite():
    root = PieceMesh("base")
    body = piece(root, "body", (0, 0, 0))
    tail = piece(body, "tail", (0, 0, -6))
    loft(
        tail,
        [
            (0, 0, 1, 0),
            (0, 0, 0, 2.7, 1.6),
            (0, 1, -5, 1.4, 0.6),
            (0, 3, -10, 0.82, 0.6),
            (0, 2.7, -16, 0.42),
            (0, 0, -21, 0),
        ],
        ["slate", "team", "teal", "jade", "ivory"],
        6,
        (0, 1, 0),
    )
    pearl(body, (0, 0, 1), (5.65, 2.4, 9), "amber", 10)
    shell(body, (0, 0.6, 4), (5.8, 2.8, 7), "slate", 12, 2)
    shell(body, (0, 0.2, -2), (4, 2.2, 6.2), "teal", 8, 1)
    for s, name in [(-1, "wingl"), (1, "wingr")]:
        wing = piece(body, name, (s * 3, 0, 0))
        # Airfoil sections taper toward a curved point on either side.
        profile = [
            (0, 0, 8, -8, 1.66),
            (5, 1, 8.5, -6.5, 1.58),
            (11, 3.4, 7, -5, 0.93),
            (16, 3, 3, -5, 0.62),
            (20, 1.5, -3, -8, 0.42),
            (22, -1, -12, -12, 0),
        ]
        rows = []
        for x, y, fore, aft, h in profile:
            rows.append(
                [
                    (x * s, y + h * k, aft + (fore - aft) * t)
                    for t, k in [
                        (0, 0),
                        (0.1, 0.26),
                        (0.52, 0.9),
                        (0.87, 1),
                        (1, 0),
                        (0.77, -0.6),
                        (0.14, -0.24),
                    ]
                ]
            )
        for i in range(len(rows) - 1):
            for j, tile in enumerate(["ivory", "teal", "jade", "foam", "slate", "teal", "ivory"]):
                k = (j + 1) % 7
                if i == 0 and j in (1, 2, 5):
                    tile = "honey"
                if i == 1 and j == 2:
                    tile = "team"
                wing.add_quad(
                    rows[i][j],
                    rows[i][k],
                    rows[i + 1][k],
                    rows[i + 1][j],
                    uv(tile),
                    (0, 1 if j < 4 else -1, 0),
                )
    weapon = piece(body, "weapon", (0, -0.7, 7))
    pearl(weapon, (0, 0, 1.4), (2.5, 1.37, 2.23), "sun")
    piece(weapon, "muzzle", (0, 0, 4))
    return root


def studio(root, maps, size, yaw, pitch):
    width, height = size
    fg, glow, ground = _render_mesh_view(
        root, *maps, (255, 94, 33), (255, 149, 28), width, height, yaw, pitch, pad_frac=0.89
    )
    background = Image.new("RGBA", size, (27, 44, 54))
    shadow = Image.new("RGBA", size)
    y = height * (ground - 0.044)
    ImageDraw.Draw(shadow).ellipse(
        (0.16 * width, y - 0.06 * height, 0.84 * width, y + 0.02 * height), fill=(0, 5, 10, 179)
    )
    background.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(0.03 * height)))
    background.alpha_composite(glow)
    background.alpha_composite(fg)
    return background.convert("RGB")


def build():
    for folder in ("objects3d", "unitpics", "unittextures"):
        (PACK / folder).mkdir(parents=True, exist_ok=True)
    out = ROOT / ".test-sandbox"
    out.mkdir(exist_ok=True)
    maps = textures()
    models = [skip, bulwark, bell, kite, crown]
    sheet = Image.new("RGB", (1060, 340 * len(models)), "#10212d")
    for i, create in enumerate(models):
        name = create.__name__
        uid = "zzz_gw_" + name
        model = create()
        coords = np.array([pt for tri in _collect_world_tris(model) for pt in tri[:3]])
        extent = np.ptp(coords, axis=0)
        radius = np.max(np.linalg.norm(coords[:, [0, 2]], axis=1))
        tex = [uid + "_1.png", uid + "_2.png"]
        for file, data in zip(tex, maps):
            Image.fromarray(data).save(PACK / "unittextures" / file)
        path = write_s3o(
            PACK / "objects3d" / (uid + ".s3o"),
            model,
            *tex,
            radius,
            extent[1],
            (0, 0 if name == "kite" else extent[1] * 0.5, 0),
        )
        validate_s3o(path, *tex)
        print(name, np.round(extent, 1), len(coords) // 3, flush=True)
        card = Image.new("RGB", (1060, 336), "#1b2c36")
        hero = studio(model, maps, (476, 320), 49, 23 if name != "kite" else 40)
        card.paste(hero, (0, 8))
        card.paste(studio(model, maps, (322, 320), 0, 89), (476, 8))
        icon = studio(model, maps, (168, 168), 38, 38)
        icon.resize((128, 128), Image.Resampling.LANCZOS).save(PACK / "unitpics" / (uid + ".png"))
        card.paste(icon, (845, 114))
        pen = ImageDraw.Draw(card)
        pen.text((850, 63), name.upper(), font=_load_font(27, True), fill="#ffc571")
        pen.text((850, 38), "GLASSWAKE    /    0" + str(i + 1), font=_load_font(13, True), fill="#96cbc9")
        sheet.paste(card, (0, 340 * i))
        card.save(out / (uid + ".png"))
    sheet.save(out / "glasswake-models.png")


if __name__ == "__main__":
    build()
