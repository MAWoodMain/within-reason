#!/usr/bin/env python3
"""
Procedural asset generator for `zzz_eco_t3_nano_spire` ("Gantry Nano Spire").

Generates:
  - objects3d/zzz_eco_t3_nano_spire.s3o
  - unittextures/zzz_eco_t3_nano_spire_1.png
  - unittextures/zzz_eco_t3_nano_spire_2.png
  - unitpics/zzz_eco_t3_nano_spire.dds
  - units/zzz_eco_t3_nano_spire.lua
  - scripts/zzz_eco_t3_nano_spire.lua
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
    compose_tf,
    render_build_icon_dds,
    translate_tf,
    validate_s3o,
    write_s3o,
)

UNIT_ID = "zzz_eco_t3_nano_spire"
UNIT_DIR = Path(__file__).resolve().parents[1]

# T3 Cobalt-Titanium Spire Palette
PRIMARY_RGB = (56, 72, 104)     # Deep cobalt-titanium
SECONDARY_RGB = (160, 178, 210) # Gold-trim / silver-cobalt team panels
GOLD_TRIM_RGB = (212, 176, 98)  # Subtle gilded titanium filigree accent
GLOW_RGB = (58, 210, 255)       # Electric azure-cyan glow
METAL_RGB = (38, 44, 58)        # Forged steel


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


def generate_t3_scifi_textures(unit_dir: Path) -> Tuple[Path, Path]:
    """Generate bespoke 512x512 T3 cobalt-titanium sci-fi RGBA tex1 and tex2."""
    rng = np.random.default_rng(202603)
    tex1 = Image.new("RGBA", (512, 512), (0, 0, 0, 0))
    tex2 = Image.new("RGBA", (512, 512), (0, 145, 0, 255))
    d1 = ImageDraw.Draw(tex1)
    d2 = ImageDraw.Draw(tex2)

    hi = _shade(PRIMARY_RGB, 32)
    lo = _shade(PRIMARY_RGB, -22)
    deep = _shade(PRIMARY_RGB, -36)

    # --- Q0 [0..255, 0..255]: Cobalt-titanium armor with gold-trim pinstripes (alpha=0) ---
    d1.rectangle([0, 0, 255, 255], fill=(*PRIMARY_RGB, 0))
    d2.rectangle([0, 0, 255, 255], fill=(0, 148, 0, 255))
    # Interlocking precision spire armor plates
    d1.rectangle([10, 10, 245, 245], fill=(*PRIMARY_RGB, 0), outline=(*GOLD_TRIM_RGB, 0), width=4)
    d2.rectangle([10, 10, 245, 245], outline=(24, 228, 0, 255), width=4)
    d1.rectangle([22, 22, 233, 120], fill=(*_shade(PRIMARY_RGB, 8), 0), outline=(*deep, 0), width=3)
    d1.rectangle([22, 132, 233, 233], fill=(*_shade(PRIMARY_RGB, -4), 0), outline=(*deep, 0), width=3)
    # Bevel highlights & vertical structural ribs
    for x in (74, 128, 182):
        d1.line([(x, 24), (x, 118)], fill=(*lo, 0), width=3)
        d1.line([(x + 3, 24), (x + 3, 118)], fill=(*hi, 0), width=2)
        d2.line([(x, 24), (x, 118)], fill=(0, 95, 0, 255), width=3)
    # Azure plasma conduit channels recessed into lower plate
    for cy in (154, 182, 210):
        d1.rectangle([38, cy, 218, cy + 7], fill=(*GLOW_RGB, 0))
        d2.rectangle([38, cy, 218, cy + 7], fill=(225, 195, 0, 255))
    # Corner titanium bolts with gold rings
    for cx, cy in [(28, 28), (227, 28), (28, 227), (227, 227)]:
        d1.ellipse([cx - 6, cy - 6, cx + 6, cy + 6], fill=(*GOLD_TRIM_RGB, 0), outline=(*deep, 0), width=2)
        d2.ellipse([cx - 6, cy - 6, cx + 6, cy + 6], fill=(35, 235, 0, 255))

    # --- Q1 [256..511, 0..255]: Gold-trimmed teamcolor armor panels (alpha=215..255) ---
    d1.rectangle([256, 0, 511, 255], fill=(*PRIMARY_RGB, 0))
    d2.rectangle([256, 0, 511, 255], fill=(0, 155, 0, 255))
    d1.rectangle([266, 10, 501, 245], fill=(226, 232, 244, 240), outline=(*GOLD_TRIM_RGB, 190), width=5)
    d2.rectangle([266, 10, 501, 245], fill=(0, 178, 0, 255), outline=(45, 230, 0, 255), width=5)
    # Swept architectural double-chevron emblem inside teamcolor quadrant
    d1.polygon([(286, 224), (330, 224), (384, 128), (330, 32), (286, 32), (340, 128)], fill=(248, 250, 255, 255))
    d1.polygon([(354, 224), (398, 224), (452, 128), (398, 32), (354, 32), (408, 128)], fill=(*_mix((232, 238, 248), SECONDARY_RGB, 0.35), 232))
    d1.rectangle([274, 22, 493, 38], fill=(*GOLD_TRIM_RGB, 175))
    d1.rectangle([274, 218, 493, 234], fill=(*GOLD_TRIM_RGB, 175))
    d2.rectangle([274, 22, 493, 38], fill=(30, 235, 0, 255))
    d2.rectangle([274, 218, 493, 234], fill=(30, 235, 0, 255))

    # --- Q2 [0..255, 256..511]: Electric azure-cyan plasma-nano glow ---
    dark_glow = _clamp_rgb(GLOW_RGB[0] * 0.28, GLOW_RGB[1] * 0.28, GLOW_RGB[2] * 0.36)
    hot_glow = _mix(GLOW_RGB, (255, 255, 255), 0.58)
    d1.rectangle([0, 256, 255, 511], fill=(*GLOW_RGB, 0))
    d2.rectangle([0, 256, 255, 511], fill=(242, 185, 0, 255))
    for band_y in range(262, 506, 20):
        d1.rectangle([6, band_y, 249, band_y + 11], fill=(*hot_glow, 0))
        d1.rectangle([6, band_y + 11, 249, band_y + 15], fill=(*dark_glow, 0))
        d2.rectangle([6, band_y, 249, band_y + 11], fill=(255, 205, 0, 255))
        d2.rectangle([6, band_y + 11, 249, band_y + 15], fill=(205, 150, 0, 255))
    # Tri-beam plasma diamond core motif
    d1.polygon([(128, 274), (232, 384), (128, 494), (24, 384)], outline=(245, 252, 255, 0), width=5)
    d2.polygon([(128, 274), (232, 384), (128, 494), (24, 384)], outline=(255, 220, 0, 255), width=5)

    # --- Q3 [256..511, 256..511]: Forged steel structural girders ---
    m_hi = _shade(METAL_RGB, 36)
    m_lo = _shade(METAL_RGB, -20)
    d1.rectangle([256, 256, 511, 511], fill=(*METAL_RGB, 0))
    d2.rectangle([256, 256, 511, 511], fill=(0, 225, 0, 255))
    for y in range(260, 508, 16):
        d1.rectangle([262, y, 505, y + 7], fill=(*m_hi, 0))
        d1.rectangle([262, y + 7, 505, y + 12], fill=(*m_lo, 0))
        d2.rectangle([262, y, 505, y + 7], fill=(0, 242, 0, 255))
        d2.rectangle([262, y + 7, 505, y + 12], fill=(0, 175, 0, 255))
    # Cross-braced forged truss seams
    for x in (296, 384, 472):
        d1.line([(x, 260), (x, 506)], fill=(*m_lo, 0), width=4)
        d2.line([(x, 260), (x, 506)], fill=(0, 130, 0, 255), width=4)
    d1.line([(266, 266), (502, 502)], fill=(*GOLD_TRIM_RGB, 0), width=2)
    d1.line([(502, 266), (266, 502)], fill=(*GOLD_TRIM_RGB, 0), width=2)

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
    Build the Gantry Nano Spire (T3, 4x4 footprint = 64x64 elmos, height ~92 elmos).
    Pieces: base -> turret -> [ring, head -> nano]
    """
    base = PieceMesh("base", (0.0, 0.0, 0.0))

    # Tiered monumental foundation plinth within 4x4 (64x64) footprint
    base.add_prism(
        8, r_bot=25.5, r_top=22.4, y_bot=0.0, y_top=9.0,
        uv_side=UV_PRIMARY, uv_cap=UV_METAL, phase=math.pi / 8.0,
    )
    base.add_prism(
        8, r_bot=20.6, r_top=16.0, y_bot=9.0, y_top=19.5,
        uv_side=UV_PRIMARY, uv_cap=UV_PRIMARY, phase=math.pi / 8.0,
    )
    # Recessed forged steel bearing drum & azure conduit ring
    base.add_prism(
        12, r_bot=15.0, r_top=14.0, y_bot=19.5, y_top=24.0,
        uv_side=UV_METAL, uv_cap=UV_METAL,
    )
    base.add_prism(
        12, r_bot=13.2, r_top=13.2, y_bot=24.0, y_top=26.8,
        uv_side=UV_GLOW, uv_cap=UV_METAL,
    )

    # 4 massive sloped cardinal buttresses with cross-bracing
    for k in range(4):
        ang = math.radians(90.0 * k)
        rot = lambda p, a=ang: _rot_y(p, a)
        # Heavy ground anchor block
        base.add_tapered_box(
            -5.6, 5.6, 21.5, 30.6, 0.0,
            -4.6, 4.6, 20.5, 29.0, 5.5,
            uv_side=UV_METAL, uv_top=UV_PRIMARY, uv_front=UV_TEAM,
            transform=rot,
        )
        # Tall steeply sloped buttress spine
        base.add_tapered_box(
            -4.0, 4.0, 17.0, 27.6, 5.0,
            -2.6, 2.6, 13.0, 17.5, 25.0,
            uv_side=UV_PRIMARY, uv_top=UV_TEAM, uv_front=UV_TEAM,
            transform=rot,
        )
        # Glowing azure plasma channel climbing the buttress outer face
        base.add_limb(
            rot((0.0, 6.2, 27.2)),
            rot((0.0, 23.6, 16.8)),
            1.15, 0.9, sides=6, uv_side=UV_GLOW, uv_cap=UV_GLOW,
        )
        # Cross-braced lateral struts linking buttress to diagonal corner pylons
        for sgn in (-1.0, 1.0):
            base.add_limb(
                rot((3.2 * sgn, 8.5, 23.8)),
                rot((14.2 * sgn, 16.5, 14.2)),
                1.1, 1.0, sides=6, uv_side=UV_METAL, uv_cap=UV_METAL,
            )
            base.add_limb(
                rot((3.0 * sgn, 17.5, 19.6)),
                rot((14.2 * sgn, 6.5, 14.2)),
                1.0, 1.0, sides=6, uv_side=UV_METAL, uv_cap=UV_METAL,
            )

    # 4 diagonal auxiliary capacitor towers at 45, 135, 225, 315 deg
    for k in range(4):
        ang = math.radians(45.0 + 90.0 * k)
        rot = lambda p, a=ang: _rot_y(p, a)
        base.add_prism(
            6, r_bot=4.4, r_top=3.2, y_bot=0.0, y_top=17.5,
            center=rot((0.0, 0.0, 22.8)),
            uv_side=UV_PRIMARY, uv_cap=UV_TEAM,
        )
        base.add_prism(
            6, r_bot=2.4, r_top=1.6, y_bot=17.5, y_top=22.0,
            center=rot((0.0, 0.0, 22.8)),
            uv_side=UV_GLOW, uv_cap=UV_METAL,
        )

    # --- Rotating armored turret drum + 3 tall arched emitter pylons (`turret`) ---
    turret = PieceMesh("turret", (0.0, 26.8, 0.0))
    # Armored rotating turret drum
    turret.add_prism(
        12, r_bot=14.6, r_top=13.0, y_bot=0.0, y_top=14.0,
        uv_side=UV_PRIMARY, uv_cap=UV_METAL,
    )
    # Teamcolor upper turret band + glowing energy emitter waist
    turret.add_prism(
        12, r_bot=13.6, r_top=12.4, y_bot=10.0, y_top=14.6,
        uv_side=UV_TEAM, uv_cap=UV_METAL,
    )
    turret.add_prism(
        12, r_bot=10.4, r_top=9.6, y_bot=14.6, y_top=19.2,
        uv_side=UV_GLOW, uv_cap=UV_METAL,
    )
    # Central energy spire column rising inside the pylon cathedral (leaving clear space for ring)
    turret.add_prism(
        8, r_bot=5.8, r_top=4.8, y_bot=18.5, y_top=44.5,
        uv_side=UV_METAL, uv_cap=UV_METAL,
    )
    turret.add_prism(
        8, r_bot=6.2, r_top=6.2, y_bot=28.0, y_top=35.5,
        uv_side=UV_GLOW, uv_cap=UV_GLOW,
    )

    # 3 tall arched emitter pylons at 120 deg intervals (angles 60, 180, 300 from +Z)
    # Back pylon at 180 deg (-Z), flanking front pylons at +60 / -60 deg (+X/+Z and -X/+Z)
    for deg in (60.0, 180.0, 300.0):
        ang = math.radians(deg)
        rot = lambda p, a=ang: _rot_y(p, a)
        # Lower outward sweep from drum (r=13.5, y=8) to arched knee (r=19.5, y=26)
        turret.add_limb(
            rot((0.0, 8.5, 13.5)),
            rot((0.0, 26.5, 19.6)),
            3.2, 2.5, sides=6, uv_side=UV_PRIMARY, uv_cap=UV_METAL,
        )
        # Upper inward cathedral arch from knee (r=19.5, y=26.5) to crown yoke (r=9.8, y=46.5)
        turret.add_limb(
            rot((0.0, 26.5, 19.6)),
            rot((0.0, 46.5, 9.8)),
            2.5, 1.9, sides=6, uv_side=UV_PRIMARY, uv_cap=UV_TEAM,
        )
        # Outer armored crest blade at the knee
        turret.add_tapered_box(
            -1.9, 1.9, 17.8, 22.8, 19.5,
            -1.3, 1.3, 16.5, 21.2, 34.0,
            uv_side=UV_TEAM, uv_top=UV_TEAM, uv_front=UV_TEAM,
            transform=rot,
        )
        # Inner glowing plasma rail tracing the arch interior
        turret.add_limb(
            rot((0.0, 12.0, 12.2)),
            rot((0.0, 26.5, 16.6)),
            0.95, 0.85, sides=6, uv_side=UV_GLOW, uv_cap=UV_GLOW,
        )
        turret.add_limb(
            rot((0.0, 26.5, 16.6)),
            rot((0.0, 44.5, 8.6)),
            0.85, 0.75, sides=6, uv_side=UV_GLOW, uv_cap=UV_GLOW,
        )
        # Structural tie strut from pylon peak into central spire crown
        turret.add_limb(
            rot((0.0, 46.0, 9.8)),
            (0.0, 45.0, 0.0),
            1.6, 1.8, sides=6, uv_side=UV_METAL, uv_cap=UV_METAL,
        )

    # Crown yoke collar supporting the tri-beam head (world y = 71..74)
    turret.add_prism(
        12, r_bot=9.2, r_top=8.4, y_bot=42.5, y_top=46.8,
        uv_side=UV_PRIMARY, uv_cap=UV_TEAM,
    )

    # --- Floating counter-rotating gyroscopic focus ring (`ring`, world y = 58.3) ---
    ring = PieceMesh("ring", (0.0, 31.5, 0.0))
    ring.add_ring(
        18, major_r=11.6, minor_rx=2.1, minor_ry=3.2,
        uv_outer=UV_PRIMARY, uv_inner=UV_GLOW, uv_cap=UV_TEAM,
    )
    ring.add_ring(
        18, major_r=8.9, minor_rx=1.0, minor_ry=1.6,
        uv_outer=UV_GLOW, uv_inner=UV_GLOW, uv_cap=UV_GLOW,
    )
    for k in range(6):
        ang = math.radians(60.0 * k)
        rot = lambda p, a=ang: _rot_y(p, a)
        ring.add_tapered_box(
            -1.1, 1.1, 9.0, 14.2, -1.9,
            -0.8, 0.8, 9.4, 13.6, 1.9,
            uv_side=UV_METAL, uv_top=UV_TEAM, uv_front=UV_GLOW,
            transform=rot,
        )

    # --- Vertical tri-beam plasma-nano head (`head`, world y = 73.6 -> peak 92.2) ---
    head = PieceMesh("head", (0.0, 46.8, 1.5))
    # Armored gimbal housing
    head.add_prism(
        8, r_bot=7.2, r_top=6.0, y_bot=-3.2, y_top=6.4,
        uv_side=UV_PRIMARY, uv_cap=UV_TEAM, phase=math.pi / 8.0,
    )
    # Tall vertical architectural spire crest fin reaching world y = 92.2 (+18.6 local)
    head.add_tapered_box(
        -2.4, 2.4, -7.8, 4.6, 5.5,
        -1.0, 1.0, -4.4, 2.2, 18.6,
        uv_side=UV_PRIMARY, uv_top=UV_GLOW, uv_front=UV_TEAM,
    )
    # Side gold/team wing plates on vertical crest
    for side in (-1.0, 1.0):
        head.add_tapered_box(
            min(2.0 * side, 4.2 * side), max(2.0 * side, 4.2 * side), -5.6, 2.4, 5.8,
            min(1.2 * side, 2.4 * side), max(1.2 * side, 2.4 * side), -3.8, 1.4, 14.2,
            uv_side=UV_TEAM, uv_top=UV_TEAM, uv_front=UV_GLOW,
        )
    # Glowing dorsal conduit strip up the spire fin
    head.add_box(
        -0.7, 0.7, 7.2, 17.6, -5.6, -3.4,
        uv_side=UV_GLOW, uv_top=UV_GLOW, uv_front=UV_GLOW,
    )

    # Central tri-beam plasma-nano barrel & magnetic coils
    head.add_prism(
        12, r_bot=4.4, r_top=3.2, y_bot=3.8, y_top=10.6,
        center=(0.0, 1.4, 0.0), uv_side=UV_METAL, uv_cap=UV_METAL, axis="z",
    )
    for cz in (6.2, 8.6, 10.8):
        head.add_prism(
            12, r_bot=4.0, r_top=4.0, y_bot=cz, y_top=cz + 1.0,
            center=(0.0, 1.4, 0.0), uv_side=UV_GLOW, uv_cap=UV_GLOW, axis="z",
        )
    head.add_dome(
        radius=2.8, height=2.4, center=(0.0, 1.4, 11.8),
        lat_segs=4, lon_segs=10, uv_rect=UV_GLOW,
        transform=compose_tf(
            translate_tf(0.0, -1.4, -11.8),
            lambda p: _rot_x(p, math.pi * 0.5),
            translate_tf(0.0, 1.4, 11.8),
        ),
    )

    # 3 converging tri-beam emitter prongs (top, lower-left, lower-right)
    triad_angles = [math.radians(90.0), math.radians(210.0), math.radians(330.0)]
    for ta in triad_angles:
        rx, ry = math.cos(ta), math.sin(ta)
        p_root = (rx * 5.6, 1.4 + ry * 5.6, 3.6)
        p_mid = (rx * 6.8, 1.4 + ry * 6.8, 10.8)
        p_tip = (rx * 3.1, 1.4 + ry * 3.1, 17.6)
        head.add_limb(p_root, p_mid, 1.55, 1.25, sides=6, uv_side=UV_PRIMARY, uv_cap=UV_TEAM)
        head.add_limb(p_mid, p_tip, 1.25, 0.68, sides=6, uv_side=UV_METAL, uv_cap=UV_GLOW)
        # Inner azure focus rail along each prong
        head.add_limb(
            (rx * 5.2, 1.4 + ry * 5.2, 10.2),
            (rx * 2.5, 1.4 + ry * 2.5, 16.8),
            0.55, 0.42, sides=6, uv_side=UV_GLOW, uv_cap=UV_GLOW,
        )

    # --- Emitter muzzle (`nano`) at tri-beam focal convergence ---
    nano = PieceMesh("nano", (0.0, 1.4, 17.0))
    nano.add_octahedron(radius=1.3, half_height=1.3, uv_rect=UV_GLOW)

    head.children = [nano]
    turret.children = [ring, head]
    base.children = [turret]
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
    cyl_d = int(round(bounds["horiz_r"] * 1.90))
    cyl_h = int(round(bounds["height"]))
    mid_y = int(round(bounds["mid_y"]))
    return f"""return {{
\t{UNIT_ID} = {{
\t\tbuildangle = 4096,
\t\tbuilddistance = 680,
\t\tbuilder = true,
\t\tbuildpic = "{UNIT_ID}.dds",
\t\tbuildtime = 115000,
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
\t\tenergycost = 78000,
\t\texplodeas = "advmetalmaker",
\t\tfootprintx = 4,
\t\tfootprintz = 4,
\t\thealth = 6800,
\t\tmaxacc = 0,
\t\tmaxdec = 4.5,
\t\tmaxslope = 15,
\t\tmaxwaterdepth = 0,
\t\tmetalcost = 4200,
\t\tmovementclass = "NANO",
\t\tobjectname = "{UNIT_ID}.s3o",
\t\treclaimspeed = 2400,
\t\trepairspeed = 2400,
\t\tscript = "{UNIT_ID}.lua",
\t\tseismicsignature = 0,
\t\tselfdestructas = "advmetalmakerSelfd",
\t\tsightdistance = 680,
\t\tterraformspeed = 8000,
\t\tturnrate = 1,
\t\tupright = true,
\t\tworkertime = 2400,
\t\tcustomparams = {{
\t\t\tisnanoturret = true,
\t\t\tmodel_author = "Within Reason",
\t\t\ttechlevel = 3,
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
local turret = piece("turret")
local ring = piece("ring")
local head = piece("head")
local nano = piece("nano")

local SIG_BUILD = 1

function script.Create()
\tSpin(ring, y_axis, math.rad(-48), math.rad(30))
end

function script.StartBuilding(heading, pitch)
\tSignal(SIG_BUILD)
\tSetSignalMask(SIG_BUILD)
\tlocal clampedPitch = math.max(-math.rad(38), math.min(math.rad(38), -(pitch or 0)))
\tTurn(turret, y_axis, heading or 0, math.rad(360))
\tTurn(head, x_axis, clampedPitch, math.rad(220))
\tSpin(ring, y_axis, math.rad(-210), math.rad(120))
\tWaitForTurn(turret, y_axis)
\tSpring.UnitScript.SetUnitValue(COB.INBUILDSTANCE, 1)
\treturn true
end

function script.StopBuilding()
\tSignal(SIG_BUILD)
\tSetSignalMask(SIG_BUILD)
\tSpring.UnitScript.SetUnitValue(COB.INBUILDSTANCE, 0)
\tTurn(head, x_axis, 0, math.rad(120))
\tSpin(ring, y_axis, math.rad(-48), math.rad(75))
end

function script.QueryNanoPiece()
\treturn nano
end

function script.Killed(recentDamage, maxHealth)
\tExplode(head, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\tExplode(ring, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\tExplode(turret, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tExplode(base, SFX.SHATTER + SFX.NO_HEATCLOUD)
\treturn 0
end
"""


def render_unit_json() -> Dict[str, object]:
    return {
        "id": UNIT_ID,
        "name": "Gantry Nano Spire",
        "kind": "building",
        "category": "utility",
        "description": "T3 monumental engineering spire (2400 buildpower, 680 range)",
        "author": "Within Reason",
        "modes": ["standard"],
        "tags": ["t3", "nano", "build-turret", "spire", "builder", "economy"],
        "builders": {
            "commander": ["armcom", "corcom", "legcom"],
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
                "key": "t2_constructors",
                "type": "bool",
                "label": "T2 constructors can build",
                "default": True,
                "effect": {"kind": "builder_group", "group": "t2"},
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

    t1_path, t2_path = generate_t3_scifi_textures(UNIT_DIR)
    dds_path = render_build_icon_dds(
        unit_id=UNIT_ID,
        root=root,
        accent_rgb=GLOW_RGB,
        tex1_path=t1_path,
        tex2_path=t2_path,
        pack_dir=UNIT_DIR,
        badge="T3",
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
