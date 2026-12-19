#!/usr/bin/env python3
"""
Procedural asset generator for `zzz_eco_t3_constructor` ("Apex Construction Mech").

Generates:
  - objects3d/zzz_eco_t3_constructor.s3o
  - unittextures/zzz_eco_t3_constructor_1.png
  - unittextures/zzz_eco_t3_constructor_2.png
  - unitpics/zzz_eco_t3_constructor.dds
  - units/zzz_eco_t3_constructor.lua
  - scripts/zzz_eco_t3_constructor.lua
  - unit.json
  - source/preview.png (multi-angle studio inspection sheet)
"""

from __future__ import annotations

import json
import math
import sys
from pathlib import Path
from typing import Dict, List, Tuple

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

REPO_ROOT = Path(__file__).resolve().parents[4]
sys.path.insert(0, str(REPO_ROOT / "scripts" / "moba_assets"))

from s3o_lib import (  # noqa: E402
    PieceMesh,
    UV_GLOW,
    UV_METAL,
    UV_PRIMARY,
    UV_TEAM,
    _load_font,
    _make_studio_backdrop,
    _render_mesh_view,
    _rot_x,
    _rot_y,
    _rot_z,
    compose_tf,
    render_build_icon_dds,
    render_showcase_sheet,
    translate_tf,
    validate_s3o,
    write_s3o,
)

UNIT_ID = "zzz_eco_t3_constructor"
UNIT_DIR = Path(__file__).resolve().parents[1]

# T3 Cobalt-Titanium Industrial Mech Palette (matches zzz_eco_t3_* suite)
PRIMARY_RGB = (54, 70, 102)     # Deep cobalt-titanium hull armor
SECONDARY_RGB = (164, 182, 214) # Brushed silver-cobalt team panel tint
GOLD_TRIM_RGB = (214, 178, 96)  # Gilded titanium industrial trim
GLOW_RGB = (46, 224, 255)       # Electric cyan-teal nano-plasma glow
METAL_RGB = (38, 44, 58)        # Forged gunmetal steel hydraulics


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


def generate_t3_mech_textures(unit_dir: Path) -> Tuple[Path, Path]:
    """Generate bespoke 512x512 T3 cobalt-titanium industrial mech RGBA tex1 & tex2."""
    rng = np.random.default_rng(202612)
    tex1 = Image.new("RGBA", (512, 512), (0, 0, 0, 0))
    tex2 = Image.new("RGBA", (512, 512), (0, 148, 0, 255))
    d1 = ImageDraw.Draw(tex1)
    d2 = ImageDraw.Draw(tex2)

    hi = _shade(PRIMARY_RGB, 34)
    lo = _shade(PRIMARY_RGB, -22)
    deep = _shade(PRIMARY_RGB, -38)

    # --- Q0 [0..255, 0..255]: Heavy cobalt-titanium mech armor with gold seams (alpha=0) ---
    d1.rectangle([0, 0, 255, 255], fill=(*PRIMARY_RGB, 0))
    d2.rectangle([0, 0, 255, 255], fill=(0, 152, 0, 255))
    d1.rectangle([8, 8, 247, 247], fill=(*PRIMARY_RGB, 0), outline=(*GOLD_TRIM_RGB, 0), width=4)
    d2.rectangle([8, 8, 247, 247], outline=(24, 230, 0, 255), width=4)

    # Upper & lower bolted armor sub-plates
    d1.rectangle([20, 20, 235, 126], fill=(*_shade(PRIMARY_RGB, 10), 0), outline=(*deep, 0), width=3)
    d1.rectangle([20, 136, 235, 235], fill=(*_shade(PRIMARY_RGB, -6), 0), outline=(*deep, 0), width=3)
    # Beveled structural ribs
    for x in (68, 128, 188):
        d1.line([(x, 22), (x, 124)], fill=(*lo, 0), width=3)
        d1.line([(x + 3, 22), (x + 3, 124)], fill=(*hi, 0), width=2)
        d2.line([(x, 22), (x, 124)], fill=(0, 96, 0, 255), width=3)
    # Industrial venting louvers + recessed cyan power conduits on lower plate
    for vy in (152, 174, 196, 214):
        d1.rectangle([34, vy, 122, vy + 8], fill=(*deep, 0), outline=(*lo, 0), width=1)
        d2.rectangle([34, vy, 122, vy + 8], fill=(0, 72, 0, 255))
    for cy in (156, 184, 210):
        d1.rectangle([138, cy, 222, cy + 7], fill=(*GLOW_RGB, 0))
        d2.rectangle([138, cy, 222, cy + 7], fill=(225, 200, 0, 255))
    # Corner gilded hex bolts
    for cx, cy in [(26, 26), (229, 26), (26, 229), (229, 229), (128, 26), (128, 229)]:
        d1.ellipse([cx - 5, cy - 5, cx + 5, cy + 5], fill=(*GOLD_TRIM_RGB, 0), outline=(*deep, 0), width=2)
        d2.ellipse([cx - 5, cy - 5, cx + 5, cy + 5], fill=(28, 235, 0, 255))

    # --- Q1 [256..511, 0..255]: Crisp teamcolor armor panels with gold trim (alpha=220..255) ---
    d1.rectangle([256, 0, 511, 255], fill=(*PRIMARY_RGB, 0))
    d2.rectangle([256, 0, 511, 255], fill=(0, 158, 0, 255))
    d1.rectangle([264, 8, 503, 247], fill=(228, 234, 246, 242), outline=(*GOLD_TRIM_RGB, 185), width=5)
    d2.rectangle([264, 8, 503, 247], fill=(0, 182, 0, 255), outline=(40, 232, 0, 255), width=5)
    # Swept industrial engineering double-chevron stripes (high alpha so teamcolor pops!)
    d1.polygon([(282, 226), (328, 226), (382, 128), (328, 30), (282, 30), (336, 128)], fill=(250, 252, 255, 255))
    d1.polygon(
        [(352, 226), (398, 226), (452, 128), (398, 30), (352, 30), (406, 128)],
        fill=(*_mix((232, 238, 248), SECONDARY_RGB, 0.30), 236),
    )
    # Upper & lower gold trim bars with dark micro-bolts
    d1.rectangle([272, 20, 495, 36], fill=(*GOLD_TRIM_RGB, 165))
    d1.rectangle([272, 220, 495, 236], fill=(*GOLD_TRIM_RGB, 165))
    d2.rectangle([272, 20, 495, 36], fill=(28, 235, 0, 255))
    d2.rectangle([272, 220, 495, 236], fill=(28, 235, 0, 255))

    # --- Q2 [0..255, 256..511]: Electric cyan-teal nano-emitter & visor glow ---
    dark_glow = _clamp_rgb(GLOW_RGB[0] * 0.25, GLOW_RGB[1] * 0.32, GLOW_RGB[2] * 0.38)
    hot_glow = _mix(GLOW_RGB, (255, 255, 255), 0.62)
    d1.rectangle([0, 256, 255, 511], fill=(*GLOW_RGB, 0))
    d2.rectangle([0, 256, 255, 511], fill=(246, 190, 0, 255))
    for band_y in range(262, 506, 18):
        d1.rectangle([6, band_y, 249, band_y + 10], fill=(*hot_glow, 0))
        d1.rectangle([6, band_y + 10, 249, band_y + 14], fill=(*dark_glow, 0))
        d2.rectangle([6, band_y, 249, band_y + 10], fill=(255, 210, 0, 255))
        d2.rectangle([6, band_y + 10, 249, band_y + 14], fill=(205, 155, 0, 255))
    # Focused hexagonal lens/core reticle
    d1.polygon([(128, 272), (228, 384), (128, 496), (28, 384)], outline=(245, 253, 255, 0), width=5)
    d2.polygon([(128, 272), (228, 384), (128, 496), (28, 384)], outline=(255, 225, 0, 255), width=5)

    # --- Q3 [256..511, 256..511]: Forged gunmetal hydraulics & claw steel ---
    m_hi = _shade(METAL_RGB, 38)
    m_lo = _shade(METAL_RGB, -20)
    d1.rectangle([256, 256, 511, 511], fill=(*METAL_RGB, 0))
    d2.rectangle([256, 256, 511, 511], fill=(0, 228, 0, 255))
    for y in range(260, 508, 16):
        d1.rectangle([262, y, 505, y + 7], fill=(*m_hi, 0))
        d1.rectangle([262, y + 7, 505, y + 12], fill=(*m_lo, 0))
        d2.rectangle([262, y, 505, y + 7], fill=(0, 245, 0, 255))
        d2.rectangle([262, y + 7, 505, y + 12], fill=(0, 175, 0, 255))
    for x in (298, 384, 470):
        d1.line([(x, 260), (x, 506)], fill=(*m_lo, 0), width=4)
        d2.line([(x, 260), (x, 506)], fill=(0, 132, 0, 255), width=4)
    # Industrial yellow-gold hydraulic collar accents
    d1.rectangle([264, 376, 503, 392], fill=(*GOLD_TRIM_RGB, 0))
    d2.rectangle([264, 376, 503, 392], fill=(22, 232, 0, 255))

    # Deterministic micro-grain without contaminating non-team alpha channels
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


def _build_leg_and_foot(side_sign: float) -> PieceMesh:
    """
    Build one splayed hydraulic amphibious mech leg (`lleg` or `rleg`) with its
    child stabilizer foot (`lfoot` or `rfoot`).
    `side_sign = +1.0` for left (+X), `-1.0` for right (-X).
    Pelvis sits at world y=21.0; leg offset is (side_sign * 10.2, -1.5, 0.0) -> world y=19.5.
    Foot offset is (side_sign * 2.0, -15.5, 0.5) -> world y=4.0; foot sole at local y=-4.0 -> world y=0.0.
    """
    prefix = "l" if side_sign > 0 else "r"
    s = side_sign
    leg = PieceMesh(f"{prefix}leg", (s * 10.2, -1.5, 0.0))

    # Heavy circular hip gimbal drum & outer armor cap
    leg.add_prism(
        10, r_bot=4.0, r_top=3.6, y_bot=-2.4, y_top=2.4,
        center=(0.0, 0.0, 0.0), axis="x", uv_side=UV_METAL, uv_cap=UV_PRIMARY,
    )
    leg.add_prism(
        8, r_bot=2.8, r_top=2.2, y_bot=s * 2.0 if s > 0 else -3.6, y_top=s * 3.6 if s > 0 else -2.0,
        center=(0.0, 0.0, 0.0), axis="x", uv_side=UV_TEAM, uv_cap=UV_TEAM,
    )

    # Armored heavy thigh strut sweeping down, slightly out, and forward to the knee
    knee_pt = (s * 1.4, -7.2, 2.6)
    leg.add_limb(
        (0.0, 0.0, 0.0), knee_pt,
        3.4, 2.8, sides=8, uv_side=UV_PRIMARY, uv_cap=UV_METAL,
    )
    # Outer thigh teamcolor armor plate
    x_in, x_out = (s * 1.6, s * 4.4) if s > 0 else (s * 4.4, s * 1.6)
    leg.add_tapered_box(
        x_in, x_out, -2.4, 3.6, -6.4,
        x_in, x_out, -3.2, 2.4, 1.4,
        uv_side=UV_TEAM, uv_top=UV_PRIMARY, uv_front=UV_PRIMARY,
    )
    # Rear thigh hydraulic piston rod
    leg.add_limb(
        (s * 0.4, -0.4, -2.6), (s * 1.4, -7.6, -0.8),
        1.05, 0.85, sides=6, uv_side=UV_METAL, uv_cap=UV_METAL,
    )

    # Knee joint drum & armored front knee-guard bumper
    leg.add_prism(
        10, r_bot=3.1, r_top=3.1, y_bot=-2.8, y_top=2.8,
        center=knee_pt, axis="x", uv_side=UV_METAL, uv_cap=UV_PRIMARY,
    )
    leg.add_tapered_box(
        s * 1.4 - 2.6, s * 1.4 + 2.6, 3.2, 6.2, -9.2,
        s * 1.4 - 2.2, s * 1.4 + 2.2, 3.0, 5.4, -5.0,
        uv_side=UV_PRIMARY, uv_top=UV_TEAM, uv_front=UV_TEAM,
    )

    # Heavy splayed shin column down to ankle (s*2.0, -15.5, 0.5)
    ankle_pt = (s * 2.0, -15.5, 0.5)
    leg.add_limb(
        knee_pt, ankle_pt,
        2.7, 2.3, sides=8, uv_side=UV_METAL, uv_cap=UV_METAL,
    )
    # Broad armored greave / shin guard (front + outer hydro-vane)
    leg.add_tapered_box(
        s * 2.0 - 3.3, s * 2.0 + 3.3, -1.6, 4.4, -15.0,
        s * 1.4 - 2.8, s * 1.4 + 2.8, -0.6, 4.8, -7.8,
        uv_side=UV_PRIMARY, uv_top=UV_PRIMARY, uv_front=UV_TEAM,
    )
    # Glowing cyan amphibious depth-sensor / pressure vent strip on outer shin
    vx0, vx1 = (s * 4.7, s * 5.3) if s > 0 else (s * 5.3, s * 4.7)
    leg.add_box(
        vx0, vx1, -13.6, -9.2, 0.4, 2.4,
        uv_side=UV_GLOW, uv_top=UV_GLOW, uv_front=UV_GLOW,
    )
    # Dual rear shin hydraulic damper struts
    leg.add_limb(
        (s * 1.4, -7.4, -1.6), (s * 2.0, -15.2, -2.4),
        1.1, 0.9, sides=6, uv_side=UV_METAL, uv_cap=UV_METAL,
    )

    # --- Wide Amphibious Stabilizer Foot (`lfoot` / `rfoot`) ---
    # Offset puts foot local origin at world y = 4.0, so sole at y = -4.0 rests cleanly at y = 0.0!
    foot = PieceMesh(f"{prefix}foot", ankle_pt)
    # Ankle universal collar
    foot.add_prism(
        8, r_bot=3.2, r_top=2.5, y_bot=-1.8, y_top=1.0,
        center=(0.0, 0.0, 0.0), uv_side=UV_METAL, uv_cap=UV_METAL,
    )
    # Central armored foot bridge
    foot.add_tapered_box(
        -4.2, 4.2, -3.6, 4.2, -4.0,
        -3.4, 3.4, -2.8, 3.2, -1.2,
        uv_side=UV_PRIMARY, uv_top=UV_PRIMARY, uv_front=UV_TEAM,
    )
    # Twin splayed armored front toes (+Z) for unmistakable heavy-mech grounding
    for toe_x in (-2.7, 2.7):
        toe_rot = lambda p, tx=toe_x: _rot_y(p, math.radians(-10.0 if tx > 0 else 10.0))
        foot.add_tapered_box(
            toe_x - 1.85, toe_x + 1.85, 2.2, 8.6, -4.0,
            toe_x - 1.35, toe_x + 1.35, 1.8, 6.8, -1.6,
            uv_side=UV_METAL, uv_top=UV_PRIMARY, uv_front=UV_TEAM,
            transform=toe_rot,
        )
        # Toe hydraulic knuckle
        foot.add_limb(
            (toe_x * 0.7, -1.0, 1.8), (toe_x * 1.05, -2.2, 5.8),
            0.75, 0.65, sides=6, uv_side=UV_METAL, uv_cap=UV_METAL,
        )
    # Broad rear amphibious heel stabilizer spur (-Z)
    foot.add_tapered_box(
        -3.2, 3.2, -7.8, -2.4, -4.0,
        -2.4, 2.4, -6.2, -2.2, -1.6,
        uv_side=UV_METAL, uv_top=UV_PRIMARY, uv_front=UV_PRIMARY,
    )
    # Outer amphibious stabilizer hydro-skid
    sx0, sx1 = (3.8, 5.5) if s > 0 else (-5.5, -3.8)
    foot.add_tapered_box(
        sx0, sx1, -4.4, 4.6, -4.0,
        sx0, sx1, -3.6, 3.8, -1.9,
        uv_side=UV_TEAM, uv_top=UV_TEAM, uv_front=UV_METAL,
    )

    leg.children = [foot]
    return leg


def _build_construction_arm(side_sign: float) -> PieceMesh:
    """
    Build one articulated industrial construction arm (`larm` or `rarm`) with
    its focal emitter piece (`nano1` or `nano2`).
    Mounted on `torso` at (side_sign * 14.8, 12.2, 1.0).
    """
    prefix = "l" if side_sign > 0 else "r"
    nano_name = "nano1" if side_sign > 0 else "nano2"
    s = side_sign
    arm = PieceMesh(f"{prefix}arm", (s * 14.8, 12.2, 1.0))

    # Heavy shoulder pivot drum connecting cleanly into torso side housing
    arm.add_prism(
        10, r_bot=3.8, r_top=3.8, y_bot=-3.2, y_top=2.6,
        center=(0.0, 0.0, 0.0), axis="x", uv_side=UV_METAL, uv_cap=UV_PRIMARY,
    )
    # Upper arm armor sleeve descending to elbow
    elbow = (s * 1.2, -6.8, 1.8)
    arm.add_limb(
        (s * 0.4, 0.0, 0.0), elbow,
        2.8, 2.4, sides=8, uv_side=UV_PRIMARY, uv_cap=UV_METAL,
    )
    # Outer upper-arm hydraulic piston & armor shield
    ux0, ux1 = (s * 1.8, s * 4.0) if s > 0 else (s * 4.0, s * 1.8)
    arm.add_tapered_box(
        ux0, ux1, -2.2, 2.8, -6.2,
        ux0, ux1, -2.6, 2.6, 1.8,
        uv_side=UV_TEAM, uv_top=UV_PRIMARY, uv_front=UV_PRIMARY,
    )
    # Elbow actuator drum
    arm.add_prism(
        10, r_bot=3.0, r_top=3.0, y_bot=-2.8, y_top=2.8,
        center=elbow, axis="x", uv_side=UV_METAL, uv_cap=UV_PRIMARY,
    )

    # Bulky forward-projecting industrial nano-lathe forearm (+Z)
    wrist_center = (s * 0.4, -6.2, 12.8)
    arm.add_tapered_box(
        s * 0.6 - 3.2, s * 0.6 + 3.2, 1.4, 12.4, -9.2,
        s * 0.6 - 2.8, s * 0.6 + 2.8, 1.6, 12.2, -3.2,
        uv_side=UV_PRIMARY, uv_top=UV_TEAM, uv_front=UV_METAL,
    )
    # Side glowing cyan nano-plasma power rails along the forearm
    for r_sgn in (-1.0, 1.0):
        arm.add_limb(
            (s * 0.6 + r_sgn * 3.1, -6.2, 3.0),
            (s * 0.4 + r_sgn * 2.8, -6.2, 12.6),
            0.65, 0.60, sides=6, uv_side=UV_GLOW, uv_cap=UV_GLOW,
        )
    # Dorsal forearm hydraulic stabilizer cylinder
    arm.add_limb(
        (s * 0.6, -2.6, 2.2), (s * 0.4, -3.4, 11.8),
        0.95, 0.85, sides=6, uv_side=UV_METAL, uv_cap=UV_METAL,
    )

    # Heavy circular nano-emitter barrel collar + glowing plasma aperture ring
    arm.add_prism(
        12, r_bot=3.1, r_top=2.5, y_bot=12.0, y_top=14.8,
        center=(wrist_center[0], wrist_center[1], 0.0), axis="z",
        uv_side=UV_METAL, uv_cap=UV_METAL,
    )
    arm.add_prism(
        12, r_bot=2.7, r_top=2.7, y_bot=13.4, y_top=14.4,
        center=(wrist_center[0], wrist_center[1], 0.0), axis="z",
        uv_side=UV_GLOW, uv_cap=UV_GLOW,
    )

    # 3 converging industrial nano-projector claw prongs framing the glowing emitter
    for deg in (90.0, 210.0, 330.0):
        ang = math.radians(deg)
        cx, cy = math.cos(ang), math.sin(ang)
        p_root = (wrist_center[0] + cx * 3.0, wrist_center[1] + cy * 3.0, 12.6)
        p_mid = (wrist_center[0] + cx * 4.0, wrist_center[1] + cy * 4.0, 16.0)
        p_tip = (wrist_center[0] + cx * 2.1, wrist_center[1] + cy * 2.1, 19.4)
        arm.add_limb(p_root, p_mid, 0.95, 0.80, sides=6, uv_side=UV_PRIMARY, uv_cap=UV_TEAM)
        arm.add_limb(p_mid, p_tip, 0.80, 0.48, sides=6, uv_side=UV_METAL, uv_cap=UV_GLOW)
        # Inner cyan emitter filament on each claw prong
        arm.add_limb(
            (wrist_center[0] + cx * 3.1, wrist_center[1] + cy * 3.1, 15.6),
            (wrist_center[0] + cx * 1.7, wrist_center[1] + cy * 1.7, 18.9),
            0.38, 0.30, sides=6, uv_side=UV_GLOW, uv_cap=UV_GLOW,
        )

    # Glowing octahedral focal nano emitter (`nano1` / `nano2`)
    nano = PieceMesh(nano_name, (wrist_center[0], wrist_center[1], 17.8))
    nano.add_octahedron(radius=1.35, half_height=1.35, uv_rect=UV_GLOW)

    arm.children = [nano]
    return arm


def build_mesh() -> PieceMesh:
    """
    Build the Apex Construction Mech (`zzz_eco_t3_constructor`).
    Height ~50 elmos, grounded at y = 0, facing +Z forward, fits cleanly in 3x3 (48x48) footprint.
    Pieces:
      base -> pelvis -> [lleg -> lfoot, rleg -> rfoot,
                         torso -> [head, reactor_ring, larm -> nano1, rarm -> nano2]]
    """
    base = PieceMesh("base", (0.0, 0.0, 0.0))

    # --- Pelvis & heavy industrial waist (`pelvis`, world y = 21.0) ---
    pelvis = PieceMesh("pelvis", (0.0, 21.0, 0.0))
    # Main central armored hip chassis
    pelvis.add_tapered_box(
        -7.2, 7.2, -5.6, 5.8, -3.6,
        -8.6, 8.6, -6.2, 6.4, 3.6,
        uv_side=UV_PRIMARY, uv_top=UV_METAL, uv_front=UV_TEAM,
    )
    # Front armored codpiece / amphibious keel bumper
    pelvis.add_tapered_box(
        -3.6, 3.6, 3.8, 7.6, -4.4,
        -4.4, 4.4, 4.2, 6.8, 2.8,
        uv_side=UV_PRIMARY, uv_top=UV_TEAM, uv_front=UV_TEAM,
    )
    # Heavy horizontal steel hip axle spanning between left and right leg mounts
    pelvis.add_prism(
        10, r_bot=2.8, r_top=2.8, y_bot=-11.2, y_top=11.2,
        center=(0.0, -1.5, 0.0), axis="x", uv_side=UV_METAL, uv_cap=UV_METAL,
    )
    # Upper waist rotation bearing drum (overlaps seamlessly into torso)
    pelvis.add_prism(
        12, r_bot=6.8, r_top=6.2, y_bot=2.8, y_top=5.6,
        uv_side=UV_METAL, uv_cap=UV_METAL,
    )
    # Side armored hip skirts
    for s in (-1.0, 1.0):
        x0, x1 = (s * 7.4, s * 9.8) if s > 0 else (s * 9.8, s * 7.4)
        pelvis.add_tapered_box(
            x0, x1, -4.6, 4.6, -2.2,
            x0, x1, -4.0, 4.0, 2.8,
            uv_side=UV_TEAM, uv_top=UV_PRIMARY, uv_front=UV_PRIMARY,
        )

    lleg = _build_leg_and_foot(+1.0)
    rleg = _build_leg_and_foot(-1.0)

    # --- Broad Armored Upper Torso (`torso`, world y = 25.5) ---
    torso = PieceMesh("torso", (0.0, 4.5, 0.0))

    # Waist turret collar & glowing waist power conduit ring
    torso.add_prism(
        12, r_bot=6.6, r_top=7.4, y_bot=-0.8, y_top=2.6,
        uv_side=UV_METAL, uv_cap=UV_METAL,
    )
    torso.add_prism(
        12, r_bot=7.2, r_top=7.2, y_bot=1.4, y_top=2.5,
        uv_side=UV_GLOW, uv_cap=UV_METAL,
    )

    # Main armored broad chest hull (world y = 27.7 .. 42.2)
    torso.add_tapered_box(
        -9.6, 9.6, -7.8, 7.6, 2.2,
        -12.8, 12.8, -8.8, 9.2, 14.8,
        uv_side=UV_PRIMARY, uv_top=UV_PRIMARY, uv_front=UV_PRIMARY,
    )
    # Upper sloped chest deck / armored shoulder yoke
    torso.add_tapered_box(
        -12.8, 12.8, -8.6, 9.0, 14.4,
        -10.4, 10.4, -7.4, 6.8, 17.4,
        uv_side=UV_PRIMARY, uv_top=UV_TEAM, uv_front=UV_TEAM,
    )
    # Forward sloped heavy chest glacis armor + glowing T3 engineering core window
    torso.add_tapered_box(
        -7.2, 7.2, 6.2, 10.8, 4.2,
        -8.6, 8.6, 6.8, 11.4, 13.6,
        uv_side=UV_PRIMARY, uv_top=UV_TEAM, uv_front=UV_PRIMARY,
    )
    torso.add_tapered_box(
        -4.2, 4.2, 10.6, 11.9, 6.4,
        -4.8, 4.8, 11.0, 12.2, 11.6,
        uv_side=UV_METAL, uv_top=UV_METAL, uv_front=UV_GLOW,
    )
    # Twin diagonal chest roll-cage / engineering bumper bars framing the chest core
    for s in (-1.0, 1.0):
        torso.add_limb(
            (s * 6.8, 4.4, 10.8), (s * 7.8, 14.2, 10.4),
            1.1, 1.0, sides=6, uv_side=UV_METAL, uv_cap=UV_TEAM,
        )
        # Chest teamcolor chevron badge plates
        bx0, bx1 = (s * 5.2, s * 9.8) if s > 0 else (s * 9.8, s * 5.2)
        torso.add_tapered_box(
            bx0, bx1, 7.6, 10.6, 6.2,
            bx0, bx1, 8.2, 10.8, 13.2,
            uv_side=UV_TEAM, uv_top=UV_TEAM, uv_front=UV_TEAM,
        )

    # Broad iconic overhanging T3 shoulder pauldrons (left +X, right -X) — huge RTS silhouette read!
    for s in (-1.0, 1.0):
        px_in = s * 10.8
        px_out = s * 19.2
        x0, x1 = (px_in, px_out) if s > 0 else (px_out, px_in)
        # Main sloped pauldron armor canopy
        torso.add_tapered_box(
            x0, x1, -7.8, 7.8, 12.2,
            s * 10.2 if s > 0 else s * 17.6,
            s * 17.6 if s > 0 else s * 10.2,
            -6.4, 6.4, 19.0,
            uv_side=UV_PRIMARY, uv_top=UV_TEAM, uv_front=UV_TEAM,
        )
        # Sculpted tapered outer flank armor plate on pauldron
        fx0, fx1 = (s * 17.4, s * 19.8) if s > 0 else (s * 19.8, s * 17.4)
        fx0_t, fx1_t = (s * 16.8, s * 18.8) if s > 0 else (s * 18.8, s * 16.8)
        torso.add_tapered_box(
            fx0, fx1, -5.6, 5.6, 10.4,
            fx0_t, fx1_t, -4.4, 4.4, 17.2,
            uv_side=UV_TEAM, uv_top=UV_PRIMARY, uv_front=UV_PRIMARY,
        )
        # Metallic side armor rib & recessed cyan status strip on pauldron flank
        rx0, rx1 = (s * 18.6, s * 20.1) if s > 0 else (s * 20.1, s * 18.6)
        torso.add_box(
            rx0, rx1, 12.8, 14.6, -4.2, 4.2,
            uv_side=UV_METAL, uv_top=UV_METAL, uv_front=UV_METAL,
        )
        gx0, gx1 = (s * 19.4, s * 20.3) if s > 0 else (s * 20.3, s * 19.4)
        torso.add_box(
            gx0, gx1, 13.3, 14.1, -3.0, 3.0,
            uv_side=UV_GLOW, uv_top=UV_GLOW, uv_front=UV_GLOW,
        )
        # Glowing cyan industrial floodlight bar on pauldron front face
        lx0, lx1 = (s * 12.2, s * 16.6) if s > 0 else (s * 16.6, s * 12.2)
        torso.add_box(
            lx0, lx1, 14.4, 16.2, 6.6, 8.2,
            uv_side=UV_GLOW, uv_top=UV_GLOW, uv_front=UV_GLOW,
        )
        # Dorsal shoulder crane / comms pylon fin rising slightly above pauldron
        cx0, cx1 = (s * 11.4, s * 13.6) if s > 0 else (s * 13.6, s * 11.4)
        torso.add_tapered_box(
            cx0, cx1, -5.8, 1.4, 18.6,
            cx0, cx1, -4.8, -0.6, 22.8,
            uv_side=UV_PRIMARY, uv_top=UV_METAL, uv_front=UV_TEAM,
        )

    # Heavy dorsal power-core backpack & amphibious ballast pods (-Z)
    torso.add_tapered_box(
        -8.6, 8.6, -12.4, -7.0, 3.8,
        -7.8, 7.8, -11.8, -6.8, 16.6,
        uv_side=UV_PRIMARY, uv_top=UV_METAL, uv_front=UV_METAL,
    )
    # Twin flanking vertical amphibious ballast/exhaust stacks on backpack
    for s in (-1.0, 1.0):
        torso.add_prism(
            8, r_bot=3.1, r_top=2.5, y_bot=4.2, y_top=20.4,
            center=(s * 8.4, 0.0, -9.8), uv_side=UV_METAL, uv_cap=UV_PRIMARY,
        )
        # Glowing coolant vent collar near top of each stack
        torso.add_prism(
            8, r_bot=2.8, r_top=2.8, y_bot=16.8, y_top=18.4,
            center=(s * 8.4, 0.0, -9.8), uv_side=UV_GLOW, uv_cap=UV_GLOW,
        )
    # Central reactor core hub emerging from back face (-Z) inside `reactor_ring`
    torso.add_prism(
        12, r_bot=3.4, r_top=2.6, y_bot=-13.8, y_top=-11.2,
        center=(0.0, 10.4, 0.0), axis="z", uv_side=UV_GLOW, uv_cap=UV_GLOW,
    )

    # --- Rotating Dorsal Reactor Halo (`reactor_ring`, spins around z_axis!) ---
    # Built in XY plane centered at (0, 0, 0) via _rot_x(pi/2) so z_axis is its exact symmetry axis!
    reactor_ring = PieceMesh("reactor_ring", (0.0, 10.4, -13.0))
    to_xy = lambda p: _rot_x(p, math.pi * 0.5)
    reactor_ring.add_ring(
        18, major_r=5.8, minor_rx=1.4, minor_ry=1.8,
        uv_outer=UV_PRIMARY, uv_inner=UV_GLOW, uv_cap=UV_TEAM,
        transform=to_xy,
    )
    reactor_ring.add_ring(
        18, major_r=4.2, minor_rx=0.8, minor_ry=1.1,
        uv_outer=UV_GLOW, uv_inner=UV_GLOW, uv_cap=UV_GLOW,
        transform=to_xy,
    )
    # 6 radial gyroscopic stabilizer lugs on the reactor ring
    for k in range(6):
        ang = math.radians(60.0 * k)
        lug_tf = compose_tf(to_xy, lambda p, a=ang: _rot_z(p, a))
        reactor_ring.add_tapered_box(
            -0.85, 0.85, 4.4, 7.2, -1.1,
            -0.65, 0.65, 4.7, 6.9, 1.1,
            uv_side=UV_METAL, uv_top=UV_TEAM, uv_front=UV_GLOW,
            transform=lug_tf,
        )

    # --- Armored Sensor Head (`head`, world y = 43.0 .. 51.0) ---
    head = PieceMesh("head", (0.0, 17.4, 2.8))
    # Armored neck turret ring
    head.add_prism(
        10, r_bot=4.4, r_top=3.8, y_bot=-1.0, y_top=1.4,
        uv_side=UV_METAL, uv_cap=UV_METAL,
    )
    # Angular armored industrial sensor head casing
    head.add_tapered_box(
        -5.0, 5.0, -4.6, 5.2, 1.0,
        -4.2, 4.2, -3.8, 4.4, 5.8,
        uv_side=UV_PRIMARY, uv_top=UV_TEAM, uv_front=UV_PRIMARY,
    )
    # Wide glowing cyan panoramic optical construction visor facing +Z
    head.add_tapered_box(
        -4.3, 4.3, 4.2, 5.8, 2.2,
        -3.9, 3.9, 4.0, 5.4, 4.4,
        uv_side=UV_GLOW, uv_top=UV_GLOW, uv_front=UV_GLOW,
    )
    # Overhanging armored brow visor hood
    head.add_tapered_box(
        -4.8, 4.8, -2.8, 6.2, 4.6,
        -3.6, 3.6, -2.6, 4.6, 6.4,
        uv_side=UV_TEAM, uv_top=UV_TEAM, uv_front=UV_TEAM,
    )
    # Side ear sensor pods & twin vertical telemetry antennae (reaching world y ~50.4)
    for s in (-1.0, 1.0):
        head.add_prism(
            8, r_bot=1.7, r_top=1.4, y_bot=s * 4.4 if s > 0 else -5.8, y_top=s * 5.8 if s > 0 else -4.4,
            center=(0.0, 3.3, 0.2), axis="x", uv_side=UV_METAL, uv_cap=UV_TEAM,
        )
        head.add_limb(
            (s * 4.6, 4.4, -1.6), (s * 5.2, 8.2, -2.6),
            0.42, 0.22, sides=6, uv_side=UV_METAL, uv_cap=UV_GLOW,
        )

    # --- Twin Articulated Industrial Construction Arms ---
    larm = _build_construction_arm(+1.0)
    rarm = _build_construction_arm(-1.0)

    torso.children = [head, reactor_ring, larm, rarm]
    pelvis.children = [lleg, rleg, torso]
    base.children = [pelvis]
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


def render_unitdef_lua() -> str:
    return f"""return {{
\t{UNIT_ID} = {{
\t\tbuilddistance = 220,
\t\tbuilder = true,
\t\tbuildpic = "{UNIT_ID}.dds",
\t\tbuildtime = 36000,
\t\tcanassist = true,
\t\tcanguard = true,
\t\tcanmove = true,
\t\tcanpatrol = true,
\t\tcanreclaim = true,
\t\tcanrepair = true,
\t\tcanrestore = true,
\t\tcanstop = true,
\t\tcantbetransported = true,
\t\tcollisionvolumeoffsets = "0 25 0",
\t\tcollisionvolumescales = "42 50 42",
\t\tcollisionvolumetype = "CylY",
\t\tenergycost = 32000,
\t\tenergymake = 60,
\t\tenergystorage = 400,
\t\texplodeas = "mediumBuildingExplosionGeneric",
\t\tfootprintx = 3,
\t\tfootprintz = 3,
\t\thealth = 4800,
\t\tmaxacc = 0.14,
\t\tmaxdec = 0.45,
\t\tmaxslope = 17,
\t\tmaxwaterdepth = 32,
\t\tmetalcost = 1850,
\t\tmetalmake = 1.5,
\t\tmetalstorage = 200,
\t\tmovementclass = "HABOT5",
\t\tobjectname = "{UNIT_ID}.s3o",
\t\tradardistance = 50,
\t\tscript = "{UNIT_ID}.lua",
\t\tseismicsignature = 0,
\t\tselfdestructas = "mediumBuildingExplosionGenericSelfd",
\t\tsightdistance = 450,
\t\tspeed = 54,
\t\tterraformspeed = 2500,
\t\tturninplace = true,
\t\tturninplaceanglelimit = 140,
\t\tturninplacespeedlimit = 2.0,
\t\tturnrate = 680,
\t\tupright = true,
\t\tworkertime = 750,
\t\tbuildoptions = {{ "armfus" }},
\t\tcustomparams = {{
\t\t\tmodel_author = "Within Reason",
\t\t\ttechlevel = 3,
\t\t\tunitgroup = "buildert3",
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
\t\t\t\t[1] = "kbarmmov",
\t\t\t}},
\t\t\tselect = {{
\t\t\t\t[1] = "kbarmsel",
\t\t\t}},
\t\t}},
\t}},
}}
"""


def render_lus_lua() -> str:
    return """local base = piece("base")
local pelvis = piece("pelvis")
local lleg = piece("lleg")
local lfoot = piece("lfoot")
local rleg = piece("rleg")
local rfoot = piece("rfoot")
local torso = piece("torso")
local head = piece("head")
local reactor_ring = piece("reactor_ring")
local larm = piece("larm")
local rarm = piece("rarm")
local nano1 = piece("nano1")
local nano2 = piece("nano2")

local SIG_WALK = 1
local SIG_BUILD = 2

local isMoving = false
local isBuilding = false
local nanoToggle = false

local function WalkLoop()
\tSignal(SIG_WALK)
\tSetSignalMask(SIG_WALK)

\twhile isMoving do
\t\t-- Step A: left leg forward, right leg back
\t\tTurn(lleg, x_axis, math.rad(-24), math.rad(105))
\t\tTurn(lfoot, x_axis, math.rad(18), math.rad(95))
\t\tTurn(rleg, x_axis, math.rad(22), math.rad(105))
\t\tTurn(rfoot, x_axis, math.rad(-14), math.rad(95))
\t\tMove(pelvis, y_axis, 1.4, 9)
\t\tif not isBuilding then
\t\t\tTurn(torso, y_axis, math.rad(7), math.rad(45))
\t\t\tTurn(larm, x_axis, math.rad(9), math.rad(55))
\t\t\tTurn(rarm, x_axis, math.rad(-9), math.rad(55))
\t\tend
\t\tSleep(250)
\t\tif not isMoving then
\t\t\tbreak
\t\tend

\t\tMove(pelvis, y_axis, -0.5, 10)
\t\tTurn(lfoot, x_axis, math.rad(4), math.rad(80))
\t\tTurn(rfoot, x_axis, math.rad(-4), math.rad(80))
\t\tSleep(130)
\t\tif not isMoving then
\t\t\tbreak
\t\tend

\t\t-- Step B: right leg forward, left leg back
\t\tTurn(rleg, x_axis, math.rad(-24), math.rad(105))
\t\tTurn(rfoot, x_axis, math.rad(18), math.rad(95))
\t\tTurn(lleg, x_axis, math.rad(22), math.rad(105))
\t\tTurn(lfoot, x_axis, math.rad(-14), math.rad(95))
\t\tMove(pelvis, y_axis, 1.4, 9)
\t\tif not isBuilding then
\t\t\tTurn(torso, y_axis, math.rad(-7), math.rad(45))
\t\t\tTurn(larm, x_axis, math.rad(-9), math.rad(55))
\t\t\tTurn(rarm, x_axis, math.rad(9), math.rad(55))
\t\tend
\t\tSleep(250)
\t\tif not isMoving then
\t\t\tbreak
\t\tend

\t\tMove(pelvis, y_axis, -0.5, 10)
\t\tTurn(rfoot, x_axis, math.rad(4), math.rad(80))
\t\tTurn(lfoot, x_axis, math.rad(-4), math.rad(80))
\t\tSleep(130)
\tend
end

function script.Create()
\tSpin(reactor_ring, z_axis, math.rad(65), math.rad(40))
end

function script.StartMoving()
\tisMoving = true
\tStartThread(WalkLoop)
end

function script.StopMoving()
\tisMoving = false
\tSignal(SIG_WALK)
\tMove(pelvis, y_axis, 0, 12)
\tTurn(lleg, x_axis, 0, math.rad(120))
\tTurn(rleg, x_axis, 0, math.rad(120))
\tTurn(lfoot, x_axis, 0, math.rad(120))
\tTurn(rfoot, x_axis, 0, math.rad(120))
\tif not isBuilding then
\t\tTurn(torso, y_axis, 0, math.rad(90))
\t\tTurn(larm, x_axis, 0, math.rad(90))
\t\tTurn(rarm, x_axis, 0, math.rad(90))
\tend
end

function script.StartBuilding(heading, pitch)
\tSignal(SIG_BUILD)
\tSetSignalMask(SIG_BUILD)
\tisBuilding = true

\tlocal clampedPitch = math.max(-math.rad(32), math.min(math.rad(32), -(pitch or 0)))
\tTurn(torso, y_axis, heading or 0, math.rad(280))
\tTurn(head, x_axis, clampedPitch * 0.5, math.rad(160))
\tTurn(larm, x_axis, math.rad(-26) + clampedPitch, math.rad(210))
\tTurn(rarm, x_axis, math.rad(-26) + clampedPitch, math.rad(210))
\tTurn(larm, y_axis, math.rad(-10), math.rad(150))
\tTurn(rarm, y_axis, math.rad(10), math.rad(150))
\tSpin(reactor_ring, z_axis, math.rad(220), math.rad(120))

\tWaitForTurn(torso, y_axis)
\tWaitForTurn(larm, x_axis)
\tSpring.UnitScript.SetUnitValue(COB.INBUILDSTANCE, 1)
\treturn true
end

function script.StopBuilding()
\tSignal(SIG_BUILD)
\tSetSignalMask(SIG_BUILD)
\tisBuilding = false
\tSpring.UnitScript.SetUnitValue(COB.INBUILDSTANCE, 0)

\tTurn(torso, y_axis, 0, math.rad(140))
\tTurn(head, x_axis, 0, math.rad(120))
\tTurn(larm, x_axis, 0, math.rad(140))
\tTurn(rarm, x_axis, 0, math.rad(140))
\tTurn(larm, y_axis, 0, math.rad(120))
\tTurn(rarm, y_axis, 0, math.rad(120))
\tSpin(reactor_ring, z_axis, math.rad(65), math.rad(85))
end

function script.QueryNanoPiece()
\tnanoToggle = not nanoToggle
\tif nanoToggle then
\t\treturn nano1
\tend
\treturn nano2
end

function script.Killed(recentDamage, maxHealth)
\tExplode(head, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\tExplode(reactor_ring, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\tExplode(larm, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\tExplode(rarm, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\tExplode(torso, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tExplode(lleg, SFX.FALL + SFX.NO_HEATCLOUD)
\tExplode(rleg, SFX.FALL + SFX.NO_HEATCLOUD)
\tExplode(pelvis, SFX.SHATTER + SFX.NO_HEATCLOUD)
\treturn 0
end
"""


def render_unit_json() -> Dict[str, object]:
    return {
        "id": UNIT_ID,
        "name": "Apex Construction Mech",
        "kind": "unit",
        "category": "utility",
        "group": "T3 Eco",
        "description": "T3 amphibious gantry construction mech (750 buildpower, 220 range, builds faction T2 & T3/T4 structures)",
        "author": "Within Reason",
        "modes": ["standard"],
        "tags": ["t3", "constructor", "gantry", "builder", "economy", "amphibious"],
        "builders": {
            "gantry": ["armshltx", "corgant", "leggant"],
            "gantry_uw": ["armshltxuw", "corgantuw", "leggantuw"],
        },
        "options": [
            {
                "key": "gantry_buildable",
                "type": "bool",
                "label": "Experimental Gantries can build",
                "default": True,
                "effect": {"kind": "builder_group", "group": "gantry"},
            },
            {
                "key": "uw_gantry_buildable",
                "type": "bool",
                "label": "Underwater Gantries can build",
                "default": True,
                "effect": {"kind": "builder_group", "group": "gantry_uw"},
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
                "effect": {"kind": "unitdef_scale", "fields": ["workertime"]},
            },
        ],
    }


def _render_angle_card(
    root: PieceMesh,
    t1_arr: np.ndarray,
    t2_arr: np.ndarray,
    team_rgb: Tuple[int, int, int],
    title: str,
    subtitle: str,
    yaw_deg: float,
    pitch_deg: float,
    team_tag: str,
    size: Tuple[int, int] = (420, 420),
) -> Image.Image:
    w, h = size
    footer_h = 56
    stage_h = h - footer_h
    card = _make_studio_backdrop(w, h, GLOW_RGB)

    fg, glow, sy = _render_mesh_view(
        root,
        t1_arr,
        t2_arr,
        team_rgb=team_rgb,
        glow_tint=GLOW_RGB,
        width=w,
        height=stage_h,
        yaw_deg=yaw_deg,
        pitch_deg=pitch_deg,
        pad_frac=0.80,
        y_center_frac=0.51,
        ssaa=2,
    )

    sh = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    sd = ImageDraw.Draw(sh)
    sd.ellipse([w * 0.22, sy * stage_h - 14, w * 0.78, sy * stage_h + 8], fill=(0, 0, 0, 140))
    sh = sh.filter(ImageFilter.GaussianBlur(radius=8))
    card = Image.alpha_composite(card, sh)
    card.alpha_composite(glow, (0, 0))
    card.alpha_composite(fg, (0, 0))

    draw = ImageDraw.Draw(card)
    pfont = _load_font(11, bold=True)
    tw = int(draw.textlength(team_tag, font=pfont))
    draw.rounded_rectangle([12, 12, 28 + tw, 32], radius=5, fill=(*team_rgb, 230))
    draw.text((20, 15), team_tag, fill=(255, 255, 255, 255), font=pfont)

    draw.rectangle([0, stage_h, w, h], fill=(10, 13, 20, 245))
    draw.line([(0, stage_h), (w, stage_h)], fill=(*GLOW_RGB, 190), width=2)
    tfont = _load_font(16, bold=True)
    sfont = _load_font(12, bold=False)
    draw.text((14, stage_h + 8), title, fill=(242, 246, 252, 255), font=tfont)
    draw.text((14, stage_h + 30), subtitle, fill=(168, 184, 208, 255), font=sfont)
    draw.rectangle([0, 0, w - 1, h - 1], outline=(52, 66, 88, 255), width=1)
    return card.convert("RGB")


def render_preview_sheet(
    root: PieceMesh,
    t1_path: Path,
    t2_path: Path,
    bounds: Dict[str, float],
    out_path: Path,
) -> Path:
    t1_arr = np.array(Image.open(t1_path).convert("RGBA"))
    t2_arr = np.array(Image.open(t2_path).convert("RGBA"))

    arm_blue = (45, 138, 255)
    cor_red = (232, 66, 66)
    leg_green = (58, 198, 122)

    cards = [
        _render_angle_card(
            root, t1_arr, t2_arr, arm_blue,
            "Front 3/4 Hero (Armada Blue)",
            "Dual nano claws, panoramic visor, splayed amphibious legs",
            yaw_deg=-34.0, pitch_deg=20.0, team_tag="ARMADA",
        ),
        _render_angle_card(
            root, t1_arr, t2_arr, cor_red,
            "Rear 3/4 Dorsal Reactor (Cortex Red)",
            "Rotating dorsal reactor_ring & twin ballast stacks",
            yaw_deg=142.0, pitch_deg=22.0, team_tag="CORTEX",
        ),
        _render_angle_card(
            root, t1_arr, t2_arr, leg_green,
            "Side Profile (Legion Green)",
            f"Height {bounds['height']:.1f} elmos, grounded y={bounds['min_y']:.1f}, +Z forward",
            yaw_deg=-90.0, pitch_deg=8.0, team_tag="LEGION",
        ),
        _render_angle_card(
            root, t1_arr, t2_arr, arm_blue,
            "Top-Down RTS Silhouette",
            "3x3 footprint (48x48 elmos), broad teamcolor pauldrons",
            yaw_deg=-22.0, pitch_deg=68.0, team_tag="RTS VIEW",
        ),
    ]

    return render_showcase_sheet(
        cards,
        out_path=out_path,
        title="Apex Construction Mech (zzz_eco_t3_constructor)",
        subtitle="T3 Amphibious Gantry Constructor  •  750 BP  •  220 Range  •  4800 HP  •  HABOT5",
        cols=2,
    )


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

    t1_path, t2_path = generate_t3_mech_textures(UNIT_DIR)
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
    unitdef_path.write_text(render_unitdef_lua(), encoding="utf-8")

    lus_path = UNIT_DIR / "scripts" / f"{UNIT_ID}.lua"
    lus_path.parent.mkdir(parents=True, exist_ok=True)
    lus_path.write_text(render_lus_lua(), encoding="utf-8")

    manifest_path = UNIT_DIR / "unit.json"
    manifest_path.write_text(json.dumps(render_unit_json(), indent=2) + "\n", encoding="utf-8")

    preview_path = render_preview_sheet(
        root,
        t1_path,
        t2_path,
        bounds,
        UNIT_DIR / "source" / "preview.png",
    )

    info = validate_s3o(s3o_path, expected_tex1=tex1_name, expected_tex2=tex2_name)
    print(f"[{UNIT_ID}] {info['summary']}")
    print(
        f"  bounds:  X[{bounds['min_x']:.1f}, {bounds['max_x']:.1f}] "
        f"Y[{bounds['min_y']:.1f}, {bounds['max_y']:.1f}] "
        f"Z[{bounds['min_z']:.1f}, {bounds['max_z']:.1f}]"
    )
    print(f"  pieces:  {info['pieces']}")
    print(f"  icon:    {dds_path}")
    print(f"  preview: {preview_path}")


if __name__ == "__main__":
    main()
