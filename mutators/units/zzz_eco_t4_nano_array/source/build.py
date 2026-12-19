#!/usr/bin/env python3
"""
Procedural asset generator for `zzz_eco_t4_nano_array` ("Quantum Forge Array").

Generates:
  - objects3d/zzz_eco_t4_nano_array.s3o
  - unittextures/zzz_eco_t4_nano_array_1.png
  - unittextures/zzz_eco_t4_nano_array_2.png
  - unitpics/zzz_eco_t4_nano_array.dds
  - units/zzz_eco_t4_nano_array.lua
  - scripts/zzz_eco_t4_nano_array.lua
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

UNIT_ID = "zzz_eco_t4_nano_array"
UNIT_DIR = Path(__file__).resolve().parents[1]

# T4 Obsidian-Quantum Citadel Palette
PRIMARY_RGB = (44, 48, 72)      # Obsidian-indigo armor
SECONDARY_RGB = (185, 198, 224) # Luminous platinum / team trim
GLOW_RGB = (218, 128, 255)      # Radiant violet-gold quantum glow
GOLD_ACCENT = (255, 212, 126)   # Quantum gold harmonic accent
METAL_RGB = (30, 34, 46)        # Dark tungsten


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


def generate_t4_scifi_textures(unit_dir: Path) -> Tuple[Path, Path]:
    """Generate bespoke 512x512 T4 obsidian-indigo quantum RGBA tex1 and tex2."""
    rng = np.random.default_rng(202604)
    tex1 = Image.new("RGBA", (512, 512), (0, 0, 0, 0))
    tex2 = Image.new("RGBA", (512, 512), (0, 175, 0, 255))
    d1 = ImageDraw.Draw(tex1)
    d2 = ImageDraw.Draw(tex2)

    hi = _shade(PRIMARY_RGB, 34)
    lo = _shade(PRIMARY_RGB, -18)
    deep = _shade(PRIMARY_RGB, -30)

    # --- Q0 [0..255, 0..255]: Obsidian-indigo citadel plating + quantum hex lattice (alpha=0) ---
    d1.rectangle([0, 0, 255, 255], fill=(*PRIMARY_RGB, 0))
    d2.rectangle([0, 0, 255, 255], fill=(0, 178, 0, 255))
    # Platinum beveled frame
    d1.rectangle([8, 8, 247, 247], fill=(*PRIMARY_RGB, 0), outline=(*SECONDARY_RGB, 0), width=4)
    d2.rectangle([8, 8, 247, 247], outline=(35, 240, 0, 255), width=4)
    # Recessed hex-lattice energy grid in center of obsidian plate
    hex_r = 26
    for row in range(1, 5):
        cy = 34 + row * 46
        x_off = 24 if (row % 2) else 0
        for col in range(1, 5):
            cx = 20 + col * 52 + x_off
            if cx < 28 or cx > 228 or cy < 28 or cy > 228:
                continue
            pts = [
                (cx + int(hex_r * math.cos(math.pi / 3.0 * i)), cy + int(hex_r * math.sin(math.pi / 3.0 * i)))
                for i in range(6)
            ]
            d1.polygon(pts, fill=(*_shade(PRIMARY_RGB, 6 if (row + col) % 2 == 0 else -6), 0), outline=(*deep, 0))
            d2.polygon(pts, fill=(0, 195, 0, 255), outline=(0, 105, 0, 255))
    # Quantum harmonic vein conduits across armor
    d1.line([(20, 128), (235, 128)], fill=(*GLOW_RGB, 0), width=4)
    d2.line([(20, 128), (235, 128)], fill=(230, 210, 0, 255), width=4)
    d1.polygon([(128, 72), (184, 128), (128, 184), (72, 128)], outline=(*GOLD_ACCENT, 0), width=4)
    d2.polygon([(128, 72), (184, 128), (128, 184), (72, 128)], outline=(180, 235, 0, 255), width=4)
    d1.line([(24, 24), (231, 24)], fill=(*hi, 0), width=2)
    d1.line([(24, 231), (231, 231)], fill=(*lo, 0), width=2)

    # --- Q1 [256..511, 0..255]: Luminous platinum teamcolor panels (alpha=220..255) ---
    d1.rectangle([256, 0, 511, 255], fill=(*PRIMARY_RGB, 0))
    d2.rectangle([256, 0, 511, 255], fill=(0, 195, 0, 255))
    d1.rectangle([264, 8, 503, 247], fill=(236, 240, 250, 242), outline=(*SECONDARY_RGB, 200), width=5)
    d2.rectangle([264, 8, 503, 247], fill=(0, 205, 0, 255), outline=(55, 242, 0, 255), width=5)
    # Experimental diamond crest & luminous team stripes
    d1.polygon([(384, 26), (482, 128), (384, 230), (286, 128)], fill=(250, 252, 255, 255))
    d1.polygon([(384, 58), (450, 128), (384, 198), (318, 128)], fill=(*SECONDARY_RGB, 224))
    d1.rectangle([274, 22, 493, 36], fill=(*GOLD_ACCENT, 185))
    d1.rectangle([274, 220, 493, 234], fill=(*GOLD_ACCENT, 185))
    d2.rectangle([274, 22, 493, 36], fill=(75, 240, 0, 255))
    d2.rectangle([274, 220, 493, 234], fill=(75, 240, 0, 255))

    # --- Q2 [0..255, 256..511]: Radiant violet-gold quantum core glow ---
    dark_violet = _clamp_rgb(GLOW_RGB[0] * 0.34, GLOW_RGB[1] * 0.25, GLOW_RGB[2] * 0.44)
    hot_violet = _mix(GLOW_RGB, (255, 255, 255), 0.55)
    d1.rectangle([0, 256, 255, 511], fill=(*GLOW_RGB, 0))
    d2.rectangle([0, 256, 255, 511], fill=(246, 198, 0, 255))
    for i, band_y in enumerate(range(262, 506, 22)):
        band_col = GOLD_ACCENT if (i % 3 == 1) else hot_violet
        d1.rectangle([6, band_y, 249, band_y + 12], fill=(*band_col, 0))
        d1.rectangle([6, band_y + 12, 249, band_y + 17], fill=(*dark_violet, 0))
        d2.rectangle([6, band_y, 249, band_y + 12], fill=(255, 215, 0, 255))
        d2.rectangle([6, band_y + 12, 249, band_y + 17], fill=(215, 165, 0, 255))
    # Radiant golden-white quantum singularity emblem
    d1.polygon([(128, 272), (236, 384), (128, 496), (20, 384)], outline=(*GOLD_ACCENT, 0), width=5)
    d1.ellipse([88, 344, 168, 424], fill=(*_mix(GOLD_ACCENT, (255, 255, 255), 0.45), 0), outline=(255, 255, 255, 0), width=4)
    d2.ellipse([88, 344, 168, 424], fill=(255, 230, 0, 255))

    # --- Q3 [256..511, 256..511]: Dark tungsten heavy exoskeleton ---
    m_hi = _shade(METAL_RGB, 36)
    m_lo = _shade(METAL_RGB, -18)
    d1.rectangle([256, 256, 511, 511], fill=(*METAL_RGB, 0))
    d2.rectangle([256, 256, 511, 511], fill=(0, 232, 0, 255))
    for y in range(260, 508, 14):
        d1.rectangle([262, y, 505, y + 6], fill=(*m_hi, 0))
        d1.rectangle([262, y + 6, 505, y + 10], fill=(*m_lo, 0))
        d2.rectangle([262, y, 505, y + 6], fill=(0, 248, 0, 255))
        d2.rectangle([262, y + 6, 505, y + 10], fill=(0, 182, 0, 255))
    for x in (304, 384, 464):
        d1.line([(x, 260), (x, 506)], fill=(*m_lo, 0), width=5)
        d2.line([(x, 260), (x, 506)], fill=(0, 138, 0, 255), width=5)
    # Subtle platinum accent seam in tungsten
    d1.rectangle([266, 378, 501, 388], fill=(*SECONDARY_RGB, 0))
    d2.rectangle([266, 378, 501, 388], fill=(45, 245, 0, 255))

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
    Build the Quantum Forge Array (T4, 5x5 footprint = 80x80 elmos, height ~118 elmos).
    Pieces: base -> turret -> [ring1, ring2, core, head -> nano]
    """
    base = PieceMesh("base", (0.0, 0.0, 0.0))

    # Broad octagonal armored citadel deck (fits inside 5x5 = 80x80 elmos)
    base.add_prism(
        8, r_bot=35.5, r_top=31.8, y_bot=0.0, y_top=9.5,
        uv_side=UV_PRIMARY, uv_cap=UV_METAL, phase=math.pi / 8.0,
    )
    base.add_prism(
        8, r_bot=27.5, r_top=22.4, y_bot=9.5, y_top=19.5,
        uv_side=UV_PRIMARY, uv_cap=UV_PRIMARY, phase=math.pi / 8.0,
    )
    # Recessed tungsten reactor pedestal & radiant quantum ring seal
    base.add_prism(
        12, r_bot=19.8, r_top=18.2, y_bot=19.5, y_top=24.8,
        uv_side=UV_METAL, uv_cap=UV_METAL,
    )
    base.add_prism(
        12, r_bot=17.4, r_top=17.4, y_bot=24.8, y_top=28.0,
        uv_side=UV_GLOW, uv_cap=UV_METAL,
    )

    # 4 massive diagonal strut pylons at 45, 135, 225, 315 deg
    for k in range(4):
        ang = math.radians(45.0 + 90.0 * k)
        rot = lambda p, a=ang: _rot_y(p, a)
        # Outer fortified corner bastion footing (reaches r ~ 38.8)
        base.add_tapered_box(
            -6.8, 6.8, 28.0, 38.8, 0.0,
            -5.4, 5.4, 26.8, 36.8, 7.5,
            uv_side=UV_METAL, uv_top=UV_PRIMARY, uv_front=UV_TEAM,
            transform=rot,
        )
        # Sloped armored outer shield sweeping up to y=27
        base.add_tapered_box(
            -4.8, 4.8, 23.0, 35.0, 7.0,
            -3.0, 3.0, 16.4, 22.8, 27.0,
            uv_side=UV_PRIMARY, uv_top=UV_TEAM, uv_front=UV_TEAM,
            transform=rot,
        )
        # Twin parallel tungsten load-bearing struts bracing upper collar
        for sx in (-3.2, 3.2):
            base.add_limb(
                rot((sx, 7.2, 33.4)),
                rot((sx * 0.72, 29.8, 17.6)),
                1.6, 1.3, sides=6, uv_side=UV_METAL, uv_cap=UV_METAL,
            )
        # Glowing violet-gold energy conduit climbing each diagonal pylon
        base.add_limb(
            rot((0.0, 8.2, 34.8)),
            rot((0.0, 27.6, 20.4)),
            1.45, 1.15, sides=6, uv_side=UV_GLOW, uv_cap=UV_GLOW,
        )

    # 4 cardinal sub-reactor energy conduit decks at 0, 90, 180, 270 deg
    for k in range(4):
        ang = math.radians(90.0 * k)
        rot = lambda p, a=ang: _rot_y(p, a)
        base.add_tapered_box(
            -6.6, 6.6, 25.5, 34.4, 0.0,
            -5.2, 5.2, 24.0, 32.0, 11.5,
            uv_side=UV_PRIMARY, uv_top=UV_METAL, uv_front=UV_TEAM,
            transform=rot,
        )
        # Twin horizontal glowing power conduits feeding citadel reactor
        for sx in (-2.6, 2.6):
            base.add_limb(
                rot((sx, 11.8, 29.8)),
                rot((sx, 18.2, 19.6)),
                1.25, 1.15, sides=6, uv_side=UV_GLOW, uv_cap=UV_GLOW,
            )
        # Vertical armored exhaust fin
        base.add_tapered_box(
            -1.4, 1.4, 28.0, 33.4, 11.5,
            -0.8, 0.8, 26.8, 31.2, 17.5,
            uv_side=UV_METAL, uv_top=UV_GLOW, uv_front=UV_GLOW,
            transform=rot,
        )

    # --- Rotating colossal hexagonal emitter crown (`turret`, world y = 28.0) ---
    turret = PieceMesh("turret", (0.0, 28.0, 0.0))
    # Heavy 6-sided citadel turntable
    turret.add_prism(
        6, r_bot=19.2, r_top=17.2, y_bot=0.0, y_top=13.5,
        uv_side=UV_PRIMARY, uv_cap=UV_METAL, phase=math.pi / 6.0,
    )
    turret.add_prism(
        6, r_bot=16.6, r_top=15.0, y_bot=13.5, y_top=17.0,
        uv_side=UV_TEAM, uv_cap=UV_METAL, phase=math.pi / 6.0,
    )
    # Recessed lower singularity projector basin below the levitating core
    turret.add_prism(
        12, r_bot=10.5, r_top=7.8, y_bot=16.5, y_top=21.2,
        uv_side=UV_GLOW, uv_cap=UV_GLOW,
    )

    # 6 colossal hexagonal emitter crown spires (at 30, 90, 150, 210, 270, 330 deg)
    # Keeps a crisp front aperture along +Z (0 deg) while framing the nested gyro-rings!
    for k in range(6):
        ang = math.radians(30.0 + 60.0 * k)
        rot = lambda p, a=ang: _rot_y(p, a)
        # Lower flared shoulder rib
        turret.add_limb(
            rot((0.0, 10.0, 17.2)),
            rot((0.0, 30.0, 24.4)),
            3.3, 2.7, sides=6, uv_side=UV_PRIMARY, uv_cap=UV_METAL,
        )
        # Tall ascending crown spire sweeping slightly inward around gyro cavity
        turret.add_limb(
            rot((0.0, 30.0, 24.4)),
            rot((0.0, 58.0, 19.8)),
            2.7, 1.7, sides=6, uv_side=UV_PRIMARY, uv_cap=UV_TEAM,
        )
        # Outer luminous platinum crest blade
        turret.add_tapered_box(
            -1.9, 1.9, 22.8, 27.6, 22.0,
            -1.0, 1.0, 19.4, 24.2, 54.0,
            uv_side=UV_TEAM, uv_top=UV_GLOW, uv_front=UV_TEAM,
            transform=rot,
        )
        # Inner glowing quantum busbar facing the levitating core
        turret.add_limb(
            rot((0.0, 15.0, 16.0)),
            rot((0.0, 30.0, 20.8)),
            1.05, 0.95, sides=6, uv_side=UV_GLOW, uv_cap=UV_GLOW,
        )
        turret.add_limb(
            rot((0.0, 30.0, 20.8)),
            rot((0.0, 56.0, 17.0)),
            0.95, 0.78, sides=6, uv_side=UV_GLOW, uv_cap=UV_GLOW,
        )
        # Crown tip emitter finial
        turret.add_cone(
            6, r_bot=1.8, y_bot=57.5, y_top=64.0,
            center=rot((0.0, 0.0, 19.8)),
            uv_side=UV_GLOW, uv_cap=UV_METAL,
        )
        # Upper structural arch ribs linking spires to the elevated gantry head collar
        turret.add_limb(
            rot((0.0, 56.5, 19.6)),
            rot((0.0, 65.5, 9.2)),
            2.0, 1.8, sides=6, uv_side=UV_METAL, uv_cap=UV_METAL,
        )

    # Elevated hexagonal gantry bridge ring cradling the quad-claw head (world y = 91..95)
    turret.add_prism(
        12, r_bot=12.4, r_top=10.8, y_bot=61.5, y_top=66.5,
        uv_side=UV_PRIMARY, uv_cap=UV_TEAM,
    )
    turret.add_prism(
        12, r_bot=9.2, r_top=9.2, y_bot=59.2, y_top=61.5,
        uv_side=UV_GLOW, uv_cap=UV_GLOW,
    )

    # --- Outer nested gyro-ring (`ring1`, world y = 65.0) ---
    ring1 = PieceMesh("ring1", (0.0, 37.0, 0.0))
    ring1.add_ring(
        20, major_r=16.2, minor_rx=2.1, minor_ry=3.0,
        uv_outer=UV_PRIMARY, uv_inner=UV_GLOW, uv_cap=UV_TEAM,
    )
    for k in range(8):
        ang = math.radians(45.0 * k)
        rot = lambda p, a=ang: _rot_y(p, a)
        ring1.add_tapered_box(
            -1.2, 1.2, 15.2, 18.6, -2.0,
            -0.8, 0.8, 15.5, 18.0, 2.0,
            uv_side=UV_METAL, uv_top=UV_TEAM, uv_front=UV_GLOW,
            transform=rot,
        )

    # --- Inner nested counter-rotating gyro-ring (`ring2`, world y = 65.0) ---
    # Outer radius <= 13.4 so it clears ring1's inner radius (15.1) in full 3D precession!
    ring2 = PieceMesh("ring2", (0.0, 37.0, 0.0))
    ring2.add_ring(
        18, major_r=11.4, minor_rx=1.8, minor_ry=2.4,
        uv_outer=UV_TEAM, uv_inner=UV_GLOW, uv_cap=UV_METAL,
    )
    for k in range(4):
        ang = math.radians(90.0 * k)
        rot = lambda p, a=ang: _rot_y(p, a)
        ring2.add_tapered_box(
            -1.3, 1.3, 10.2, 13.4, -1.7,
            -0.8, 0.8, 10.6, 13.0, 1.7,
            uv_side=UV_GLOW, uv_top=UV_METAL, uv_front=UV_GLOW,
            transform=rot,
        )

    # --- Levitating octahedron quantum core (`core`, world y = 65.0) ---
    core = PieceMesh("core", (0.0, 37.0, 0.0))
    core.add_octahedron(radius=6.2, half_height=8.4, uv_rect=UV_GLOW)
    # Metallic equatorial containment belt + polar stabilizer tips
    core.add_ring(
        12, major_r=6.8, minor_rx=0.9, minor_ry=1.2,
        uv_outer=UV_METAL, uv_inner=UV_GLOW, uv_cap=UV_TEAM,
    )
    core.add_octahedron(radius=2.0, half_height=2.6, center=(0.0, 10.6, 0.0), uv_rect=UV_GLOW)
    core.add_octahedron(radius=2.0, half_height=2.6, center=(0.0, -10.6, 0.0), uv_rect=UV_GLOW)

    # --- Articulated quad-claw projector gantry (`head`, world y = 94.5 -> peak 118.5) ---
    head = PieceMesh("head", (0.0, 66.5, 2.5))
    # Armored upper projector crown housing
    head.add_prism(
        8, r_bot=10.6, r_top=8.2, y_bot=-4.5, y_top=8.5,
        uv_side=UV_PRIMARY, uv_cap=UV_TEAM, phase=math.pi / 8.0,
    )
    # Towering central obelisk quantum beacon spire reaching world y = 118.5 (+24.0 local)
    head.add_tapered_box(
        -3.4, 3.4, -8.8, 5.2, 8.0,
        -1.2, 1.2, -4.6, 2.4, 24.0,
        uv_side=UV_PRIMARY, uv_top=UV_GLOW, uv_front=UV_TEAM,
    )
    head.add_octahedron(radius=2.2, half_height=3.6, center=(0.0, 21.6, -1.0), uv_rect=UV_GLOW)

    # Swept-back dorsal quantum radiator wings (left & right)
    for side in (-1.0, 1.0):
        head.add_tapered_box(
            min(7.8 * side, 16.8 * side), max(7.8 * side, 16.8 * side), -9.6, 1.6, 2.0,
            min(6.4 * side, 13.6 * side), max(6.4 * side, 13.6 * side), -11.4, -1.0, 16.5,
            uv_side=UV_TEAM, uv_top=UV_PRIMARY, uv_front=UV_GLOW,
        )
        head.add_limb(
            (10.8 * side, 5.2, -3.4),
            (16.2 * side, 15.8, -8.8),
            1.1, 0.65, sides=6, uv_side=UV_GLOW, uv_cap=UV_GLOW,
        )

    # Central coaxial quantum emitter barrel
    head.add_prism(
        12, r_bot=5.8, r_top=4.4, y_bot=5.5, y_top=14.2,
        center=(0.0, 1.0, 0.0), uv_side=UV_METAL, uv_cap=UV_METAL, axis="z",
    )
    for cz in (8.0, 11.0, 14.0):
        head.add_prism(
            12, r_bot=5.2, r_top=5.2, y_bot=cz, y_top=cz + 1.1,
            center=(0.0, 1.0, 0.0), uv_side=UV_GLOW, uv_cap=UV_GLOW, axis="z",
        )
    head.add_dome(
        radius=3.8, height=3.2, center=(0.0, 1.0, 15.1),
        lat_segs=4, lon_segs=12, uv_rect=UV_GLOW,
        transform=compose_tf(
            translate_tf(0.0, -1.0, -15.1),
            lambda p: _rot_x(p, math.pi * 0.5),
            translate_tf(0.0, 1.0, 15.1),
        ),
    )

    # 4 articulated quad-claw projector arms at 45, 135, 225, 315 deg around +Z axis
    for k in range(4):
        ca = math.radians(45.0 + 90.0 * k)
        rx, ry = math.cos(ca), math.sin(ca)
        p_shoulder = (rx * 8.2, 1.0 + ry * 8.2, 4.6)
        p_elbow = (rx * 11.8, 1.0 + ry * 11.8, 13.8)
        p_talon = (rx * 4.4, 1.0 + ry * 4.4, 23.2)
        head.add_limb(p_shoulder, p_elbow, 2.05, 1.65, sides=6, uv_side=UV_PRIMARY, uv_cap=UV_TEAM)
        head.add_limb(p_elbow, p_talon, 1.65, 0.82, sides=6, uv_side=UV_METAL, uv_cap=UV_GLOW)
        # Luminous inner focusing conductor along claw forearm
        head.add_limb(
            (rx * 9.8, 1.0 + ry * 9.8, 13.2),
            (rx * 3.8, 1.0 + ry * 3.8, 22.0),
            0.72, 0.52, sides=6, uv_side=UV_GLOW, uv_cap=UV_GLOW,
        )

    # --- Central beam emitter (`nano`) suspended inside quad-claw aperture ---
    nano = PieceMesh("nano", (0.0, 1.0, 21.2))
    nano.add_octahedron(radius=1.8, half_height=1.8, uv_rect=UV_GLOW)

    head.children = [nano]
    turret.children = [ring1, ring2, core, head]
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
\t\tbuilddistance = 880,
\t\tbuilder = true,
\t\tbuildpic = "{UNIT_ID}.dds",
\t\tbuildtime = 520000,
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
\t\tenergycost = 420000,
\t\texplodeas = "fusionExplosion",
\t\tfootprintx = 5,
\t\tfootprintz = 5,
\t\thealth = 16500,
\t\tmaxacc = 0,
\t\tmaxdec = 4.5,
\t\tmaxslope = 15,
\t\tmaxwaterdepth = 0,
\t\tmetalcost = 18000,
\t\tmovementclass = "NANO",
\t\tobjectname = "{UNIT_ID}.s3o",
\t\treclaimspeed = 8000,
\t\trepairspeed = 8000,
\t\tscript = "{UNIT_ID}.lua",
\t\tseismicsignature = 0,
\t\tselfdestructas = "fusionExplosionSelfd",
\t\tsightdistance = 880,
\t\tterraformspeed = 20000,
\t\tturnrate = 1,
\t\tupright = true,
\t\tworkertime = 8000,
\t\tcustomparams = {{
\t\t\tisnanoturret = true,
\t\t\tmodel_author = "Within Reason",
\t\t\ttechlevel = 4,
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
local ring1 = piece("ring1")
local ring2 = piece("ring2")
local core = piece("core")
local head = piece("head")
local nano = piece("nano")

local SIG_BUILD = 1

local function BobCore()
\twhile true do
\t\tMove(core, y_axis, 3.0, 2.4)
\t\tWaitForMove(core, y_axis)
\t\tMove(core, y_axis, -3.0, 2.4)
\t\tWaitForMove(core, y_axis)
\tend
end

function script.Create()
\tSpin(ring1, y_axis, math.rad(36), math.rad(25))
\tSpin(ring2, y_axis, math.rad(-54), math.rad(35))
\tSpin(ring2, x_axis, math.rad(24), math.rad(20))
\tSpin(core, y_axis, math.rad(72), math.rad(40))
\tStartThread(BobCore)
end

function script.StartBuilding(heading, pitch)
\tSignal(SIG_BUILD)
\tSetSignalMask(SIG_BUILD)
\tlocal clampedPitch = math.max(-math.rad(35), math.min(math.rad(35), -(pitch or 0)))
\tTurn(turret, y_axis, heading or 0, math.rad(360))
\tTurn(head, x_axis, clampedPitch, math.rad(210))
\tSpin(ring1, y_axis, math.rad(165), math.rad(110))
\tSpin(ring2, y_axis, math.rad(-225), math.rad(140))
\tSpin(ring2, x_axis, math.rad(95), math.rad(80))
\tSpin(core, y_axis, math.rad(280), math.rad(160))
\tWaitForTurn(turret, y_axis)
\tSpring.UnitScript.SetUnitValue(COB.INBUILDSTANCE, 1)
\treturn true
end

function script.StopBuilding()
\tSignal(SIG_BUILD)
\tSetSignalMask(SIG_BUILD)
\tSpring.UnitScript.SetUnitValue(COB.INBUILDSTANCE, 0)
\tTurn(head, x_axis, 0, math.rad(110))
\tSpin(ring1, y_axis, math.rad(36), math.rad(70))
\tSpin(ring2, y_axis, math.rad(-54), math.rad(85))
\tSpin(ring2, x_axis, math.rad(24), math.rad(55))
\tSpin(core, y_axis, math.rad(72), math.rad(90))
end

function script.QueryNanoPiece()
\treturn nano
end

function script.Killed(recentDamage, maxHealth)
\tExplode(core, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\tExplode(head, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\tExplode(ring1, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tExplode(ring2, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tExplode(turret, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tExplode(base, SFX.SHATTER + SFX.NO_HEATCLOUD)
\treturn 0
end
"""


def render_unit_json() -> Dict[str, object]:
    return {
        "id": UNIT_ID,
        "name": "Quantum Forge Array",
        "kind": "building",
        "category": "utility",
        "description": "T4 experimental construction citadel (8000 buildpower, 880 range)",
        "author": "Within Reason",
        "modes": ["standard"],
        "tags": ["t4", "nano", "build-turret", "quantum", "builder", "economy"],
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

    t1_path, t2_path = generate_t4_scifi_textures(UNIT_DIR)
    dds_path = render_build_icon_dds(
        unit_id=UNIT_ID,
        root=root,
        accent_rgb=GLOW_RGB,
        tex1_path=t1_path,
        tex2_path=t2_path,
        pack_dir=UNIT_DIR,
        badge="T4",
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
