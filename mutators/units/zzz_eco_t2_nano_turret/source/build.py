#!/usr/bin/env python3
"""
Procedural asset generator for `zzz_eco_t2_nano_turret` ("Heavy Nano Turret").

Generates:
  - objects3d/zzz_eco_t2_nano_turret.s3o
  - unittextures/zzz_eco_t2_nano_turret_1.png
  - unittextures/zzz_eco_t2_nano_turret_2.png
  - unitpics/zzz_eco_t2_nano_turret.dds
  - units/zzz_eco_t2_nano_turret.lua
  - scripts/zzz_eco_t2_nano_turret.lua
  - unit.json
"""

from __future__ import annotations

import json
import math
import sys
from pathlib import Path
from typing import Dict, List, Tuple

import numpy as np
from PIL import Image, ImageDraw

REPO_ROOT = Path(__file__).resolve().parents[4]
sys.path.insert(0, str(REPO_ROOT / "scripts" / "moba_assets"))

from s3o_lib import (  # noqa: E402
    PieceMesh,
    UV_GLOW,
    UV_METAL,
    UV_PRIMARY,
    UV_TEAM,
    _rot_x,
    _rot_y,
    _rot_z,
    compose_tf,
    render_build_icon_dds,
    translate_tf,
    validate_s3o,
    write_s3o,
)

UNIT_ID = "zzz_eco_t2_nano_turret"
UNIT_DIR = Path(__file__).resolve().parents[1]

# Industrial T2 Palette
PRIMARY_RGB = (74, 86, 102)     # Industrial steel-slate
SECONDARY_RGB = (132, 152, 178) # Silver-blue
GLOW_RGB = (46, 245, 195)       # Bright emerald-cyan nano glow
METAL_RGB = (42, 48, 56)        # Dark gunmetal


def _clamp_rgb(r: float, g: float, b: float) -> Tuple[int, int, int]:
    return (
        int(max(0, min(255, round(r)))),
        int(max(0, min(255, round(g)))),
        int(max(0, min(255, round(b)))),
    )


def _shade(rgb: Tuple[int, int, int], delta: float) -> Tuple[int, int, int]:
    return _clamp_rgb(rgb[0] + delta, rgb[1] + delta, rgb[2] + delta)


def _mix(a: Tuple[int, int, int], b: Tuple[int, int, int], t: float) -> Tuple[int, int, int]:
    return _clamp_rgb(
        a[0] * (1.0 - t) + b[0] * t,
        a[1] * (1.0 - t) + b[1] * t,
        a[2] * (1.0 - t) + b[2] * t,
    )


def generate_t2_scifi_textures(unit_dir: Path) -> Tuple[Path, Path]:
    """Generate bespoke 512x512 industrial sci-fi RGBA tex1 and tex2 following UV quadrants."""
    rng = np.random.default_rng(202602)
    tex1 = Image.new("RGBA", (512, 512), (0, 0, 0, 0))
    tex2 = Image.new("RGBA", (512, 512), (0, 125, 0, 255))
    d1 = ImageDraw.Draw(tex1)
    d2 = ImageDraw.Draw(tex2)

    hi = _shade(PRIMARY_RGB, 28)
    lo = _shade(PRIMARY_RGB, -24)
    deep = _shade(PRIMARY_RGB, -40)

    # --- Q0 [0..255, 0..255]: Industrial steel-slate armor plating (alpha=0) ---
    d1.rectangle([0, 0, 255, 255], fill=(*PRIMARY_RGB, 0))
    d2.rectangle([0, 0, 255, 255], fill=(0, 120, 0, 255))
    panels = [
        (10, 10, 122, 118),
        (132, 10, 245, 118),
        (10, 128, 152, 245),
        (162, 128, 245, 245),
    ]
    for x0, y0, x1, y1 in panels:
        d1.rectangle([x0, y0, x1, y1], fill=(*PRIMARY_RGB, 0), outline=(*deep, 0), width=3)
        d1.line([(x0 + 3, y0 + 3), (x1 - 3, y0 + 3)], fill=(*hi, 0), width=2)
        d1.line([(x0 + 3, y0 + 3), (x0 + 3, y1 - 3)], fill=(*hi, 0), width=2)
        d1.line([(x0 + 3, y1 - 3), (x1 - 3, y1 - 3)], fill=(*lo, 0), width=2)
        d2.rectangle([x0, y0, x1, y1], outline=(0, 72, 0, 255), width=3)
        for rx, ry in [(x0 + 9, y0 + 9), (x1 - 9, y0 + 9), (x0 + 9, y1 - 9), (x1 - 9, y1 - 9)]:
            d1.ellipse([rx - 2, ry - 2, rx + 2, ry + 2], fill=(*SECONDARY_RGB, 0))
            d2.ellipse([rx - 2, ry - 2, rx + 2, ry + 2], fill=(0, 205, 0, 255))

    # Cooling louver vents & emerald diagnostic indicator strip
    for vy in range(148, 224, 11):
        d1.rectangle([24, vy, 134, vy + 5], fill=(*deep, 0))
        d1.line([(24, vy + 6), (134, vy + 6)], fill=(*hi, 0), width=1)
        d2.rectangle([24, vy, 134, vy + 5], fill=(0, 175, 0, 255))
    d1.rectangle([176, 146, 232, 156], fill=(*GLOW_RGB, 0))
    d2.rectangle([176, 146, 232, 156], fill=(210, 185, 0, 255))
    # Subtle industrial diagonal warning stripes
    for sx in range(168, 240, 16):
        d1.polygon(
            [(sx, 232), (sx + 7, 232), (sx + 13, 214), (sx + 6, 214)],
            fill=(*SECONDARY_RGB, 0),
        )
        d2.polygon(
            [(sx, 232), (sx + 7, 232), (sx + 13, 214), (sx + 6, 214)],
            fill=(0, 190, 0, 255),
        )

    # --- Q1 [256..511, 0..255]: Teamcolor armor panels (alpha=215..255) ---
    d1.rectangle([256, 0, 511, 255], fill=(*PRIMARY_RGB, 0))
    d2.rectangle([256, 0, 511, 255], fill=(0, 140, 0, 255))
    d1.rectangle([266, 10, 501, 245], fill=(218, 224, 234, 238), outline=(*deep, 205), width=4)
    d2.rectangle([266, 10, 501, 245], fill=(0, 168, 0, 255), outline=(0, 92, 0, 255), width=4)
    # Industrial chevron stripe + silver-blue frame bands
    d1.polygon([(284, 224), (340, 224), (446, 30), (390, 30)], fill=(244, 248, 254, 255))
    d1.rectangle([274, 24, 493, 44], fill=(*_mix((220, 228, 238), SECONDARY_RGB, 0.4), 215))
    d1.rectangle([274, 212, 493, 232], fill=(*_mix((220, 228, 238), SECONDARY_RGB, 0.4), 215))
    d2.rectangle([274, 24, 493, 44], fill=(0, 212, 0, 255))
    d2.rectangle([274, 212, 493, 232], fill=(0, 212, 0, 255))

    # --- Q2 [0..255, 256..511]: Emerald-cyan nano emitter glow ---
    dark_glow = _clamp_rgb(GLOW_RGB[0] * 0.32, GLOW_RGB[1] * 0.32, GLOW_RGB[2] * 0.32)
    hot_glow = _mix(GLOW_RGB, (255, 255, 255), 0.56)
    d1.rectangle([0, 256, 255, 511], fill=(*GLOW_RGB, 0))
    d2.rectangle([0, 256, 255, 511], fill=(238, 175, 0, 255))
    for band_y in range(264, 504, 22):
        d1.rectangle([8, band_y, 247, band_y + 11], fill=(*hot_glow, 0))
        d1.rectangle([8, band_y + 11, 247, band_y + 16], fill=(*dark_glow, 0))
        d2.rectangle([8, band_y, 247, band_y + 11], fill=(255, 198, 0, 255))
        d2.rectangle([8, band_y + 11, 247, band_y + 16], fill=(195, 145, 0, 255))
    # Coaxial lens reticle inside Q2
    for r, col, r_glow in [(84, hot_glow, 245), (56, (235, 255, 248), 255), (26, (255, 255, 255), 255)]:
        d1.ellipse([128 - r, 384 - r, 128 + r, 384 + r], outline=(*col, 0), width=4)
        d2.ellipse([128 - r, 384 - r, 128 + r, 384 + r], outline=(r_glow, 210, 0, 255), width=4)

    # --- Q3 [256..511, 256..511]: Machined dark gunmetal servos & rails ---
    m_hi = _shade(METAL_RGB, 34)
    m_lo = _shade(METAL_RGB, -22)
    d1.rectangle([256, 256, 511, 511], fill=(*METAL_RGB, 0))
    d2.rectangle([256, 256, 511, 511], fill=(0, 215, 0, 255))
    for y in range(260, 508, 14):
        d1.rectangle([262, y, 505, y + 6], fill=(*m_hi, 0))
        d1.rectangle([262, y + 6, 505, y + 10], fill=(*m_lo, 0))
        d2.rectangle([262, y, 505, y + 6], fill=(0, 236, 0, 255))
        d2.rectangle([262, y + 6, 505, y + 10], fill=(0, 178, 0, 255))
    for x in (306, 384, 462):
        d1.line([(x, 260), (x, 506)], fill=(*m_lo, 0), width=5)
        d2.line([(x, 260), (x, 506)], fill=(0, 140, 0, 255), width=5)

    arr1 = np.array(tex1, dtype=np.int16)
    noise = rng.integers(-4, 5, size=(512, 512, 1), dtype=np.int16)
    arr1[:, :, :3] = np.clip(arr1[:, :, :3] + noise, 0, 255)
    arr1[:256, :256, 3] = 0
    arr1[256:, :, 3] = 0
    tex1 = Image.fromarray(arr1.astype(np.uint8), "RGBA")

    arr2 = np.array(tex2, dtype=np.uint8)
    arr2[:, :, 2] = 0
    arr2[:, :, 3] = 255
    tex2 = Image.fromarray(arr2, "RGBA")

    p1 = unit_dir / "unittextures" / f"{UNIT_ID}_1.png"
    p2 = unit_dir / "unittextures" / f"{UNIT_ID}_2.png"
    p1.parent.mkdir(parents=True, exist_ok=True)
    tex1.save(p1, "PNG")
    tex2.save(p2, "PNG")
    return p1, p2


def build_mesh() -> PieceMesh:
    """
    Build the Heavy Nano Turret (T2, 3x3 footprint = 48x48 elmos, height ~58 elmos).
    Pieces: base -> [ring, turret -> head -> nano]
    """
    base = PieceMesh("base", (0.0, 0.0, 0.0))

    # Compact armored octagonal bunker plinth
    base.add_prism(
        8, r_bot=18.8, r_top=16.8, y_bot=0.0, y_top=6.5,
        uv_side=UV_PRIMARY, uv_cap=UV_METAL, phase=math.pi / 8.0,
    )
    base.add_prism(
        8, r_bot=16.2, r_top=12.6, y_bot=6.5, y_top=14.0,
        uv_side=UV_PRIMARY, uv_cap=UV_PRIMARY, phase=math.pi / 8.0,
    )
    # Recessed gunmetal turntable race & glowing power seal
    base.add_prism(
        12, r_bot=11.6, r_top=11.0, y_bot=14.0, y_top=16.2,
        uv_side=UV_METAL, uv_cap=UV_METAL,
    )
    base.add_prism(
        12, r_bot=10.2, r_top=10.2, y_bot=16.2, y_top=18.2,
        uv_side=UV_GLOW, uv_cap=UV_METAL,
    )

    # 4 heavy stabilizer outriggers at 45, 135, 225, 315 deg
    for k in range(4):
        ang = math.radians(45.0 + 90.0 * k)
        rot = lambda p, a=ang: _rot_y(p, a)
        # Anchor footpad sitting squarely on terrain within 3x3 (48x48) footprint
        base.add_tapered_box(
            -4.2, 4.2, 16.5, 22.8, 0.0,
            -3.4, 3.4, 15.8, 21.6, 3.6,
            uv_side=UV_METAL, uv_top=UV_PRIMARY, uv_front=UV_TEAM,
            transform=rot,
        )
        # Sloped armored outrigger shoulder strut
        base.add_tapered_box(
            -3.0, 3.0, 12.2, 20.4, 3.4,
            -2.4, 2.4, 10.6, 15.4, 12.2,
            uv_side=UV_PRIMARY, uv_top=UV_TEAM, uv_front=UV_TEAM,
            transform=rot,
        )
        # Hydraulic stabilizer piston connecting footpad to bunker collar
        base.add_limb(
            rot((0.0, 3.2, 19.8)),
            rot((0.0, 13.8, 12.0)),
            1.15, 0.95, sides=6, uv_side=UV_METAL, uv_cap=UV_METAL,
        )
        # Glowing outrigger status bar
        base.add_box(
            -1.4, 1.4, 4.2, 6.2, 19.6, 21.0,
            uv_side=UV_GLOW, uv_top=UV_GLOW, uv_front=UV_GLOW,
            transform=rot,
        )

    # 4 cardinal bunker intake/conduit blisters
    for k in range(4):
        ang = math.radians(90.0 * k)
        rot = lambda p, a=ang: _rot_y(p, a)
        base.add_tapered_box(
            -4.0, 4.0, 15.4, 19.2, 1.2,
            -3.2, 3.2, 14.0, 17.4, 8.2,
            uv_side=UV_METAL, uv_top=UV_PRIMARY, uv_front=UV_PRIMARY,
            transform=rot,
        )
        base.add_box(
            -2.2, 2.2, 3.2, 5.2, 18.0, 19.3,
            uv_side=UV_GLOW, uv_top=UV_GLOW, uv_front=UV_GLOW,
            transform=rot,
        )

    # --- Rotating telemetry collar (`ring`) around the neck ---
    ring = PieceMesh("ring", (0.0, 16.8, 0.0))
    ring.add_ring(
        16, major_r=12.4, minor_rx=1.6, minor_ry=2.2,
        uv_outer=UV_PRIMARY, uv_inner=UV_GLOW, uv_cap=UV_TEAM,
    )
    for k in range(6):
        ang = math.radians(60.0 * k)
        rot = lambda p, a=ang: _rot_y(p, a)
        ring.add_tapered_box(
            -1.1, 1.1, 12.6, 15.2, -1.2,
            -0.7, 0.7, 12.6, 14.4, 1.8,
            uv_side=UV_METAL, uv_top=UV_TEAM, uv_front=UV_GLOW,
            transform=rot,
        )

    # --- Heavy twin-servo rotating pedestal (`turret`) ---
    turret = PieceMesh("turret", (0.0, 18.2, 0.0))
    # Armored rotating turret drum
    turret.add_prism(
        10, r_bot=10.6, r_top=9.6, y_bot=0.0, y_top=12.5,
        uv_side=UV_PRIMARY, uv_cap=UV_METAL, phase=math.pi / 10.0,
    )
    # Team-colored front chest plate on turret pedestal
    turret.add_tapered_box(
        -5.8, 5.8, 7.6, 11.4, 1.8,
        -4.6, 4.6, 7.2, 10.2, 11.4,
        uv_side=UV_PRIMARY, uv_top=UV_TEAM, uv_front=UV_TEAM,
    )
    # Rear counterweight capacitor housing + twin vertical energy cells
    turret.add_tapered_box(
        -7.2, 7.2, -12.6, -6.4, 1.5,
        -6.0, 6.0, -11.4, -6.0, 13.0,
        uv_side=UV_PRIMARY, uv_top=UV_METAL, uv_front=UV_PRIMARY,
    )
    for sx in (-3.6, 3.6):
        turret.add_prism(
            8, r_bot=1.9, r_top=1.7, y_bot=3.0, y_top=14.8,
            center=(sx, 0.0, -11.4),
            uv_side=UV_GLOW, uv_cap=UV_METAL,
        )
        turret.add_prism(
            8, r_bot=2.2, r_top=2.2, y_bot=13.6, y_top=15.4,
            center=(sx, 0.0, -11.4),
            uv_side=UV_METAL, uv_cap=UV_TEAM,
        )

    # Twin-servo side trunnion drums and rising gantry yoke arms
    for side in (-1.0, 1.0):
        # Heavy horizontal servo drum
        turret.add_prism(
            10, r_bot=4.4, r_top=4.0,
            y_bot=min(7.2 * side, 12.6 * side),
            y_top=max(7.2 * side, 12.6 * side),
            center=(0.0, 9.2, 0.5),
            uv_side=UV_METAL, uv_cap=UV_TEAM, axis="x",
        )
        # Rising armored gantry arm cradling the pitching head
        x0 = min(7.2 * side, 11.2 * side)
        x1 = max(7.2 * side, 11.2 * side)
        turret.add_tapered_box(
            x0, x1, -4.6, 5.4, 9.0,
            min(7.4 * side, 10.4 * side), max(7.4 * side, 10.4 * side), -3.2, 4.4, 23.0,
            uv_side=UV_PRIMARY, uv_top=UV_TEAM, uv_front=UV_TEAM,
        )
        # Outer glowing servo telemetry strip
        sx_out = 10.6 * side
        turret.add_box(
            min(sx_out, sx_out + 0.8 * side), max(sx_out, sx_out + 0.8 * side),
            12.2, 19.6, -1.0, 2.2,
            uv_side=UV_GLOW, uv_top=UV_GLOW, uv_front=UV_GLOW,
        )
        # Upper trunnion axle pin
        turret.add_prism(
            10, r_bot=2.8, r_top=2.8,
            y_bot=min(6.4 * side, 11.8 * side),
            y_top=max(6.4 * side, 11.8 * side),
            center=(0.0, 20.8, 1.2),
            uv_side=UV_METAL, uv_cap=UV_GLOW, axis="x",
        )

    # --- Elevated dual-arm gantry cradle (`head`) at world y = 39.0 ---
    head = PieceMesh("head", (0.0, 20.8, 1.2))
    # Central armored projector breech block
    head.add_tapered_box(
        -6.6, 6.6, -7.2, 5.8, -4.8,
        -5.8, 5.8, -6.2, 5.0, 6.0,
        uv_side=UV_PRIMARY, uv_top=UV_TEAM, uv_front=UV_METAL,
    )
    # Armored top hood & precision telemetry fin reaching world y = 58.0 (+19.0 local)
    head.add_tapered_box(
        -4.8, 4.8, -5.2, 4.4, 6.0,
        -3.2, 3.2, -3.6, 2.8, 10.2,
        uv_side=UV_TEAM, uv_top=UV_PRIMARY, uv_front=UV_TEAM,
    )
    head.add_tapered_box(
        -1.2, 1.2, -4.2, 1.8, 10.2,
        -0.6, 0.6, -2.4, 0.8, 19.0,
        uv_side=UV_METAL, uv_top=UV_GLOW, uv_front=UV_GLOW,
    )
    # Overhead cooling rails on breech
    for sx in (-4.4, 4.4):
        head.add_prism(
            6, r_bot=1.0, r_top=0.9, y_bot=-5.6, y_top=4.6,
            center=(sx, 6.6, 0.0), uv_side=UV_METAL, uv_cap=UV_GLOW, axis="z",
        )

    # Twin precision emitter forks (left & right, each with upper + lower tine)
    for side in (-1.0, 1.0):
        fx0 = min(3.8 * side, 6.8 * side)
        fx1 = max(3.8 * side, 6.8 * side)
        # Outer fork cheek mount
        head.add_tapered_box(
            fx0, fx1, 4.2, 10.6, -4.2,
            min(4.0 * side, 6.4 * side), max(4.0 * side, 6.4 * side), 4.6, 9.8, 4.8,
            uv_side=UV_PRIMARY, uv_top=UV_TEAM, uv_front=UV_METAL,
        )
        # Upper emitter prong sweeping forward & slightly inward
        head.add_limb(
            (5.1 * side, 2.8, 9.2),
            (3.6 * side, 1.8, 17.8),
            1.35, 0.72, sides=6, uv_side=UV_METAL, uv_cap=UV_GLOW,
        )
        # Lower emitter prong
        head.add_limb(
            (5.1 * side, -2.4, 9.2),
            (3.6 * side, -1.6, 17.8),
            1.35, 0.72, sides=6, uv_side=UV_METAL, uv_cap=UV_GLOW,
        )
        # Glowing emerald inner focus rail between prongs
        head.add_box(
            min(3.7 * side, 4.4 * side), max(3.7 * side, 4.4 * side),
            -1.0, 1.2, 7.6, 16.2,
            uv_side=UV_GLOW, uv_top=UV_GLOW, uv_front=UV_GLOW,
        )

    # Central coaxial nano projector lens housing + glowing emerald-cyan lens
    head.add_prism(
        12, r_bot=4.2, r_top=3.4, y_bot=4.8, y_top=9.6,
        center=(0.0, 0.2, 0.0), uv_side=UV_METAL, uv_cap=UV_METAL, axis="z",
    )
    head.add_prism(
        12, r_bot=3.0, r_top=2.3, y_bot=9.6, y_top=12.4,
        center=(0.0, 0.2, 0.0), uv_side=UV_GLOW, uv_cap=UV_GLOW, axis="z",
    )
    head.add_dome(
        radius=2.2, height=1.8, center=(0.0, 0.2, 12.2),
        lat_segs=4, lon_segs=10, uv_rect=UV_GLOW,
        transform=compose_tf(
            translate_tf(0.0, -0.2, -12.2),
            lambda p: _rot_x(p, math.pi * 0.5),
            translate_tf(0.0, 0.2, 12.2),
        ),
    )

    # --- Nano beam emission point (`nano`) centered between the twin forks ---
    nano = PieceMesh("nano", (0.0, 0.2, 16.8))
    nano.add_octahedron(radius=1.0, half_height=1.0, uv_rect=UV_GLOW)

    head.children = [nano]
    turret.children = [head]
    base.children = [ring, turret]
    return base


def compute_bounds(root: PieceMesh) -> Dict[str, float]:
    xs: List[float] = []
    ys: List[float] = []
    zs: List[float] = []

    def walk(piece: PieceMesh, ox: float, oy: float, oz: float) -> None:
        px, py, pz = ox + piece.offset[0], oy + piece.offset[1], oz + piece.offset[2]
        for v in piece.vertices:
            xs.append(v[0] + px)
            ys.append(v[1] + py)
            zs.append(v[2] + pz)
        for child in piece.children:
            walk(child, px, py, pz)

    walk(root, 0.0, 0.0, 0.0)
    min_x, max_x = min(xs), max(xs)
    min_y, max_y = min(ys), max(ys)
    min_z, max_z = min(zs), max(zs)
    height = max_y - min_y
    mid_y = 0.5 * (min_y + max_y)
    horiz_r = max(math.hypot(x, z) for x, z in zip(xs, zs))
    sphere_r = max(math.sqrt(x * x + (y - mid_y) ** 2 + z * z) for x, y, z in zip(xs, ys, zs))
    return {
        "min_x": min_x,
        "max_x": max_x,
        "min_y": min_y,
        "max_y": max_y,
        "min_z": min_z,
        "max_z": max_z,
        "height": height,
        "mid_y": mid_y,
        "horiz_r": horiz_r,
        "radius": sphere_r,
    }


def render_unitdef_lua(bounds: Dict[str, float]) -> str:
    cyl_d = int(round(bounds["horiz_r"] * 1.92))
    cyl_h = int(round(bounds["height"]))
    mid_y = int(round(bounds["mid_y"]))
    return f"""return {{
\t{UNIT_ID} = {{
\t\tbuildangle = 4096,
\t\tbuilddistance = 520,
\t\tbuilder = true,
\t\tbuildpic = "{UNIT_ID}.dds",
\t\tbuildtime = 22000,
\t\tcanassist = true,
\t\tcanfight = true,
\t\tcanguard = true,
\t\tcanpatrol = true,
\t\tcanreclaim = true,
\t\tcanrepair = true,
\t\tcanrepeat = false,
\t\tcanrestore = true,
\t\tcanstop = true,
\t\tcantbetransported = true,
\t\tcollisionvolumeoffsets = "0 {mid_y} 0",
\t\tcollisionvolumescales = "{cyl_d} {cyl_h} {cyl_d}",
\t\tcollisionvolumetype = "CylY",
\t\tenergycost = 13500,
\t\texplodeas = "advmetalmaker",
\t\tfootprintx = 3,
\t\tfootprintz = 3,
\t\thealth = 2400,
\t\tmaxacc = 0,
\t\tmaxdec = 4.5,
\t\tmaxslope = 15,
\t\tmaxwaterdepth = 0,
\t\tmetalcost = 850,
\t\tmovementclass = "NANO",
\t\tobjectname = "{UNIT_ID}.s3o",
\t\treclaimspeed = 600,
\t\trepairspeed = 600,
\t\tscript = "{UNIT_ID}.lua",
\t\tseismicsignature = 0,
\t\tselfdestructas = "advmetalmakerSelfd",
\t\tsightdistance = 540,
\t\tterraformspeed = 3000,
\t\tturnrate = 1,
\t\tupright = true,
\t\tworkertime = 600,
\t\tcustomparams = {{
\t\t\tisnanoturret = true,
\t\t\tmodel_author = "Within Reason",
\t\t\ttechlevel = 2,
\t\t\tunitgroup = "builder",
\t\t}},
\t\tsounds = {{
\t\t\tbuild = "nanlath1",
\t\t\tcanceldestruct = "cancel2",
\t\t\trepair = "repair1",
\t\t\tunderattack = "warning1",
\t\t\tworking = "reclaim1",
\t\t\tcant = {{
\t\t\t\t[1] = "cantdo4",
\t\t\t}},
\t\t\tcount = {{
\t\t\t\t[1] = "count6",
\t\t\t\t[2] = "count5",
\t\t\t\t[3] = "count4",
\t\t\t\t[4] = "count3",
\t\t\t\t[5] = "count2",
\t\t\t\t[6] = "count1",
\t\t\t}},
\t\t\tok = {{
\t\t\t\t[1] = "varmmove",
\t\t\t}},
\t\t\tselect = {{
\t\t\t\t[1] = "varmsel",
\t\t\t}},
\t\t}},
\t}},
}}
"""


def render_lus_lua() -> str:
    return """local base = piece("base")
local ring = piece("ring")
local turret = piece("turret")
local head = piece("head")
local nano = piece("nano")

local SIG_BUILD = 1

function script.Create()
\tSpin(ring, y_axis, math.rad(32), math.rad(25))
end

function script.StartBuilding(heading, pitch)
\tSignal(SIG_BUILD)
\tSetSignalMask(SIG_BUILD)
\tlocal clampedPitch = math.max(-math.rad(42), math.min(math.rad(42), -(pitch or 0)))
\tTurn(turret, y_axis, heading or 0, math.rad(360))
\tTurn(head, x_axis, clampedPitch, math.rad(240))
\tSpin(ring, y_axis, math.rad(150), math.rad(90))
\tWaitForTurn(turret, y_axis)
\tSpring.UnitScript.SetUnitValue(COB.INBUILDSTANCE, 1)
\treturn true
end

function script.StopBuilding()
\tSignal(SIG_BUILD)
\tSetSignalMask(SIG_BUILD)
\tSpring.UnitScript.SetUnitValue(COB.INBUILDSTANCE, 0)
\tTurn(head, x_axis, 0, math.rad(140))
\tSpin(ring, y_axis, math.rad(32), math.rad(60))
end

function script.QueryNanoPiece()
\treturn nano
end

function script.Killed(recentDamage, maxHealth)
\tExplode(head, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\tExplode(turret, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\tExplode(ring, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tExplode(base, SFX.SHATTER + SFX.NO_HEATCLOUD)
\treturn 0
end
"""


def render_unit_json() -> Dict[str, object]:
    return {
        "id": UNIT_ID,
        "name": "Heavy Nano Turret",
        "kind": "building",
        "category": "utility",
        "description": "T2 armored construction turret (600 buildpower, 520 range)",
        "author": "Within Reason",
        "modes": ["standard"],
        "tags": ["t2", "nano", "build-turret", "builder", "economy"],
        "builders": {
            "commander": ["armcom", "corcom", "legcom"],
            "t1": [
                "armck", "corck", "legck",
                "armcv", "corcv", "legcv",
                "armca", "corca", "legca",
            ],
            "t2": [
                "armack", "corack", "legack",
                "armacv", "coracv", "legacv",
                "armaca", "coraca", "legaca",
            ],
        },
        "options": [
            {
                "key": "commander_buildable",
                "type": "bool",
                "label": "Commander can build directly",
                "default": False,
                "effect": {"kind": "builder_group", "group": "commander"},
            },
            {
                "key": "constructor_tier",
                "type": "list",
                "label": "Constructor tier",
                "default": "t2",
                "items": [
                    {"key": "t2", "name": "T2 Constructors", "builderGroups": ["t2"]},
                    {"key": "both", "name": "T1 & T2 Constructors", "builderGroups": ["t1", "t2"]},
                    {"key": "none", "name": "Commander only", "builderGroups": []},
                ],
            },
            {
                "key": "cost_mult",
                "type": "number",
                "label": "Cost multiplier",
                "min": 0.25,
                "max": 3.0,
                "step": 0.05,
                "default": 1.0,
                "effect": {
                    "kind": "unitdef_scale",
                    "fields": ["metalcost", "energycost", "buildtime"],
                },
            },
            {
                "key": "health_mult",
                "type": "number",
                "label": "Health multiplier",
                "min": 0.25,
                "max": 4.0,
                "step": 0.05,
                "default": 1.0,
                "effect": {"kind": "unitdef_scale", "fields": ["health"]},
            },
            {
                "key": "workertime_mult",
                "type": "number",
                "label": "Buildpower multiplier",
                "min": 0.25,
                "max": 4.0,
                "step": 0.05,
                "default": 1.0,
                "effect": {"kind": "unitdef_scale", "fields": ["workertime", "reclaimspeed", "repairspeed"]},
            },
            {
                "key": "range_mult",
                "type": "number",
                "label": "Build range multiplier",
                "min": 0.5,
                "max": 2.0,
                "step": 0.05,
                "default": 1.0,
                "effect": {"kind": "unitdef_scale", "fields": ["builddistance"]},
            },
        ],
    }


def main() -> None:
    root = build_mesh()
    bounds = compute_bounds(root)

    tex1_name = f"{UNIT_ID}_1.png"
    tex2_name = f"{UNIT_ID}_2.png"
    s3o_path = UNIT_DIR / "objects3d" / f"{UNIT_ID}.s3o"
    write_s3o(
        s3o_path,
        root,
        tex1_name=tex1_name,
        tex2_name=tex2_name,
        radius=bounds["radius"],
        height=bounds["height"],
        mid=(0.0, bounds["mid_y"], 0.0),
    )

    t1_path, t2_path = generate_t2_scifi_textures(UNIT_DIR)
    dds_path = render_build_icon_dds(
        unit_id=UNIT_ID,
        root=root,
        accent_rgb=GLOW_RGB,
        tex1_path=t1_path,
        tex2_path=t2_path,
        pack_dir=UNIT_DIR,
        badge="T2",
    )

    unitdef_path = UNIT_DIR / "units" / f"{UNIT_ID}.lua"
    unitdef_path.parent.mkdir(parents=True, exist_ok=True)
    unitdef_path.write_text(render_unitdef_lua(bounds), encoding="utf-8")

    lus_path = UNIT_DIR / "scripts" / f"{UNIT_ID}.lua"
    lus_path.parent.mkdir(parents=True, exist_ok=True)
    lus_path.write_text(render_lus_lua(), encoding="utf-8")

    manifest_path = UNIT_DIR / "unit.json"
    manifest_path.write_text(json.dumps(render_unit_json(), indent=2) + "\n", encoding="utf-8")

    info = validate_s3o(s3o_path, expected_tex1=tex1_name, expected_tex2=tex2_name)
    print(f"[{UNIT_ID}] {info['summary']}")
    print(
        f"  bounds: X[{bounds['min_x']:.1f}, {bounds['max_x']:.1f}] "
        f"Y[{bounds['min_y']:.1f}, {bounds['max_y']:.1f}] "
        f"Z[{bounds['min_z']:.1f}, {bounds['max_z']:.1f}]"
    )
    print(f"  pieces: {info['pieces']}")
    print(f"  icon:   {dds_path}")


if __name__ == "__main__":
    main()
