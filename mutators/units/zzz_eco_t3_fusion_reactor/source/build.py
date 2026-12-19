#!/usr/bin/env python3
"""
Procedural asset generator for `zzz_eco_t3_fusion_reactor` ("Stellar Fusion Reactor").

Generates:
  - objects3d/zzz_eco_t3_fusion_reactor.s3o
  - unittextures/zzz_eco_t3_fusion_reactor_1.png
  - unittextures/zzz_eco_t3_fusion_reactor_2.png
  - unitpics/zzz_eco_t3_fusion_reactor.dds
  - units/zzz_eco_t3_fusion_reactor.lua
  - scripts/zzz_eco_t3_fusion_reactor.lua
  - unit.json
"""

from __future__ import annotations

import json
import math
import sys
from pathlib import Path
from typing import Tuple

import numpy as np
from PIL import Image, ImageDraw

REPO_ROOT = Path(__file__).resolve().parents[4]
UNIT_DIR = Path(__file__).resolve().parents[1]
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

UNIT_ID = "zzz_eco_t3_fusion_reactor"

RGB = Tuple[int, int, int]
PRIMARY_RGB: RGB = (62, 74, 96)     # Steel-slate armor
TEAM_TRIM_RGB: RGB = (148, 174, 212)  # Bright team trim
GLOW_RGB: RGB = (64, 224, 255)      # Intense stellar cyan-blue glow
METAL_RGB: RGB = (36, 42, 54)       # Dark reactor metal


def _clamp(rgb: Tuple[float, float, float]) -> RGB:
    return (
        int(max(0, min(255, round(rgb[0])))),
        int(max(0, min(255, round(rgb[1])))),
        int(max(0, min(255, round(rgb[2])))),
    )


def _shade(rgb: RGB, delta: float) -> RGB:
    return _clamp((rgb[0] + delta, rgb[1] + delta, rgb[2] + delta))


def _mix(a: RGB, b: RGB, t: float) -> RGB:
    return _clamp((a[0] * (1 - t) + b[0] * t, a[1] * (1 - t) + b[1] * t, a[2] * (1 - t) + b[2] * t))


def generate_industrial_textures(unit_dir: Path) -> Tuple[Path, Path]:
    """Generate crisp 512x512 RGBA sci-fi reactor tex1 (diffuse+teamcolor) and tex2 (glow+spec)."""
    rng = np.random.default_rng(3101)
    tex1 = Image.new("RGBA", (512, 512), (0, 0, 0, 0))
    tex2 = Image.new("RGBA", (512, 512), (0, 130, 0, 255))
    d1 = ImageDraw.Draw(tex1)
    d2 = ImageDraw.Draw(tex2)

    # Q0 [0..255, 0..255]: Steel-slate armored reactor hull plating (alpha=0)
    hi = _shade(PRIMARY_RGB, 28)
    lo = _shade(PRIMARY_RGB, -22)
    deep = _shade(PRIMARY_RGB, -38)
    d1.rectangle([0, 0, 255, 255], fill=(*PRIMARY_RGB, 0))
    d2.rectangle([0, 0, 255, 255], fill=(0, 145, 0, 255))

    # Modular bolted armor plates
    panels = [
        (8, 8, 122, 122),
        (132, 8, 247, 122),
        (8, 132, 122, 247),
        (132, 132, 247, 247),
    ]
    for x0, y0, x1, y1 in panels:
        d1.rectangle([x0, y0, x1, y1], fill=(*_shade(PRIMARY_RGB, 6), 0), outline=(*deep, 0), width=3)
        d1.line([(x0 + 3, y0 + 3), (x1 - 3, y0 + 3)], fill=(*hi, 0), width=2)
        d1.line([(x0 + 3, y0 + 3), (x0 + 3, y1 - 3)], fill=(*hi, 0), width=2)
        d1.line([(x0 + 3, y1 - 3), (x1 - 3, y1 - 3)], fill=(*lo, 0), width=2)
        d2.rectangle([x0, y0, x1, y1], fill=(0, 158, 0, 255), outline=(0, 75, 0, 255), width=3)
        # Corner hex rivets
        for rx, ry in [(x0 + 10, y0 + 10), (x1 - 10, y0 + 10), (x0 + 10, y1 - 10), (x1 - 10, y1 - 10)]:
            d1.ellipse([rx - 3, ry - 3, rx + 3, ry + 3], fill=(*TEAM_TRIM_RGB, 0), outline=(*deep, 0))
            d2.ellipse([rx - 3, ry - 3, rx + 3, ry + 3], fill=(0, 220, 0, 255))
        # Subtle recessed radiator louvers inside each plate
        for ly in range(y0 + 30, y1 - 24, 14):
            d1.rectangle([x0 + 18, ly, x1 - 18, ly + 5], fill=(*deep, 0))
            d1.line([(x0 + 18, ly + 6), (x1 - 18, ly + 6)], fill=(*hi, 0), width=1)
            d2.rectangle([x0 + 18, ly, x1 - 18, ly + 5], fill=(0, 82, 0, 255))

    # Glowing diagnostic conduit channels along panel cross-seams
    d1.rectangle([124, 20, 130, 235], fill=(*_mix(PRIMARY_RGB, GLOW_RGB, 0.55), 0))
    d2.rectangle([124, 20, 130, 235], fill=(140, 195, 0, 255))
    d1.rectangle([20, 124, 235, 130], fill=(*_mix(PRIMARY_RGB, GLOW_RGB, 0.55), 0))
    d2.rectangle([20, 124, 235, 130], fill=(140, 195, 0, 255))

    # Q1 [256..511, 0..255]: Teamcolor armor panels (high alpha 220..255 on crisp silver base)
    d1.rectangle([256, 0, 511, 255], fill=(*PRIMARY_RGB, 0))
    d2.rectangle([256, 0, 511, 255], fill=(0, 165, 0, 255))
    d1.rectangle([264, 8, 503, 247], fill=(224, 232, 242, 240), outline=(*lo, 220), width=4)
    d2.rectangle([264, 8, 503, 247], fill=(0, 185, 0, 255), outline=(0, 95, 0, 255), width=4)
    # Industrial diagonal identification bands
    d1.polygon([(276, 232), (328, 232), (432, 24), (380, 24)], fill=(246, 250, 255, 255))
    d1.polygon([(356, 232), (384, 232), (488, 24), (460, 24)], fill=(*_mix((220, 228, 238), TEAM_TRIM_RGB, 0.4), 232))
    d1.rectangle([274, 22, 493, 38], fill=(238, 244, 250, 245))
    d1.rectangle([274, 218, 493, 234], fill=(238, 244, 250, 245))
    d2.rectangle([274, 22, 493, 38], fill=(0, 225, 0, 255))
    d2.rectangle([274, 218, 493, 234], fill=(0, 225, 0, 255))

    # Q2 [0..255, 256..511]: Stellar cyan-blue tokamak plasma coils (alpha=0, high tex2.R glow)
    dark_glow = _clamp((GLOW_RGB[0] * 0.25, GLOW_RGB[1] * 0.32, GLOW_RGB[2] * 0.42))
    hot_glow = _mix(GLOW_RGB, (255, 255, 255), 0.58)
    d1.rectangle([0, 256, 255, 511], fill=(*GLOW_RGB, 0))
    d2.rectangle([0, 256, 255, 511], fill=(240, 190, 0, 255))
    for band_y in range(262, 506, 22):
        d1.rectangle([6, band_y, 249, band_y + 11], fill=(*hot_glow, 0))
        d1.rectangle([6, band_y + 11, 249, band_y + 16], fill=(*GLOW_RGB, 0))
        d1.rectangle([6, band_y + 16, 249, band_y + 20], fill=(*dark_glow, 0))
        d2.rectangle([6, band_y, 249, band_y + 11], fill=(255, 215, 0, 255))
        d2.rectangle([6, band_y + 11, 249, band_y + 16], fill=(235, 185, 0, 255))
        d2.rectangle([6, band_y + 16, 249, band_y + 20], fill=(165, 130, 0, 255))
    # Bright plasma core rings
    for r, col, em in [(82, hot_glow, 250), (56, (235, 252, 255), 255), (28, (255, 255, 255), 255)]:
        d1.ellipse([128 - r, 384 - r, 128 + r, 384 + r], outline=(*col, 0), width=4)
        d2.ellipse([128 - r, 384 - r, 128 + r, 384 + r], outline=(em, 220, 0, 255), width=4)

    # Q3 [256..511, 256..511]: Dark reactor metal & superconducting coils (alpha=0, high spec)
    m_hi = _shade(METAL_RGB, 34)
    m_lo = _shade(METAL_RGB, -18)
    d1.rectangle([256, 256, 511, 511], fill=(*METAL_RGB, 0))
    d2.rectangle([256, 256, 511, 511], fill=(0, 220, 0, 255))
    for y in range(260, 508, 14):
        d1.rectangle([262, y, 505, y + 6], fill=(*m_hi, 0))
        d1.rectangle([262, y + 6, 505, y + 10], fill=(*m_lo, 0))
        d2.rectangle([262, y, 505, y + 6], fill=(0, 242, 0, 255))
        d2.rectangle([262, y + 6, 505, y + 10], fill=(0, 155, 0, 255))
    for x in (304, 384, 464):
        d1.line([(x, 260), (x, 508)], fill=(*m_lo, 0), width=5)
        d2.line([(x, 260), (x, 508)], fill=(0, 110, 0, 255), width=5)

    # Subtle deterministic surface grain without disturbing alpha masks
    arr1 = np.array(tex1, dtype=np.int16)
    noise = rng.integers(-4, 5, size=(512, 512, 1), dtype=np.int16)
    arr1[:, :, :3] = np.clip(arr1[:, :, :3] + noise, 0, 255)
    arr1[:256, :256, 3] = 0
    arr1[256:, :, 3] = 0
    tex1 = Image.fromarray(arr1.astype(np.uint8), "RGBA")

    arr2 = np.array(tex2, dtype=np.uint8)
    arr2[:, :, 2] = 0
    arr2[:, :, 3] = 255
    tex2 = Image.fromarray(arr2.astype(np.uint8), "RGBA")

    p1 = unit_dir / "unittextures" / f"{UNIT_ID}_1.png"
    p2 = unit_dir / "unittextures" / f"{UNIT_ID}_2.png"
    p1.parent.mkdir(parents=True, exist_ok=True)
    tex1.save(p1, "PNG")
    tex2.save(p2, "PNG")
    return p1, p2


def build_model() -> PieceMesh:
    """Construct monumental 8x8 tokamak-dome Stellar Fusion Reactor (height ~96 elmos)."""
    base = PieceMesh("base", offset=(0.0, 0.0, 0.0))

    # --- 1. Heavy octagonal armored foundation deck ---
    base.add_prism(8, r_bot=60.0, r_top=57.0, y_bot=0.0, y_top=7.0, uv_side=UV_PRIMARY, uv_cap=UV_METAL, phase=math.pi / 8)
    base.add_prism(8, r_bot=54.5, r_top=49.5, y_bot=7.0, y_top=14.0, uv_side=UV_PRIMARY, uv_cap=UV_PRIMARY, phase=math.pi / 8)
    base.add_prism(8, r_bot=42.0, r_top=38.0, y_bot=14.0, y_top=20.0, uv_side=UV_METAL, uv_cap=UV_METAL, phase=math.pi / 8)

    # Central magnetic confinement sump & plasma emitter pedestal
    base.add_prism(12, r_bot=25.0, r_top=21.0, y_bot=18.0, y_top=25.0, uv_side=UV_METAL, uv_cap=UV_GLOW)
    base.add_ring(16, major_r=31.0, minor_rx=4.5, minor_ry=3.2, center=(0.0, 21.0, 0.0), uv_outer=UV_TEAM, uv_inner=UV_GLOW, uv_cap=UV_METAL)
    base.add_prism(12, r_bot=13.0, r_top=10.0, y_bot=24.0, y_top=29.0, uv_side=UV_GLOW, uv_cap=UV_GLOW)

    # --- 2. Four massive diagonal radiator coolant wing-fins ---
    for i in range(4):
        ang = math.radians(45.0 + i * 90.0)
        rot = lambda p, a=ang: _rot_y(p, a)
        # Main sloped radiator fin buttress extending out along +X in local space
        base.add_tapered_box(
            x0_bot=33.0, x1_bot=58.5, z0_bot=-9.0, z1_bot=9.0, y_bot=6.0,
            x0_top=29.0, x1_top=50.0, z0_top=-5.5, z1_top=5.5, y_top=36.0,
            uv_side=UV_PRIMARY, uv_top=UV_TEAM, uv_front=UV_PRIMARY, transform=rot,
        )
        # Swept upper radiator blade crest rising toward containment ring
        base.add_tapered_box(
            x0_bot=29.5, x1_bot=49.0, z0_bot=-5.0, z1_bot=5.0, y_bot=36.0,
            x0_top=27.0, x1_top=39.0, z0_top=-3.0, z1_top=3.0, y_top=58.0,
            uv_side=UV_TEAM, uv_top=UV_METAL, uv_front=UV_TEAM, transform=rot,
        )
        # Stepped dark-metal radiator cooling louver fins on both flanks
        for k in range(5):
            ly = 11.0 + k * 5.2
            lx_end = 56.5 - k * 1.8
            base.add_box(35.0, lx_end, ly, ly + 2.2, -10.2, -8.2, uv_side=UV_METAL, uv_top=UV_METAL, transform=rot)
            base.add_box(35.0, lx_end, ly, ly + 2.2, 8.2, 10.2, uv_side=UV_METAL, uv_top=UV_METAL, transform=rot)
        # Glowing cyan coolant vent core on outer nose of each wing-fin
        base.add_tapered_box(
            x0_bot=55.0, x1_bot=59.2, z0_bot=-3.6, z1_bot=3.6, y_bot=9.0,
            x0_top=47.0, x1_top=51.0, z0_top=-2.4, z1_top=2.4, y_top=34.0,
            uv_side=UV_GLOW, uv_top=UV_GLOW, uv_front=UV_GLOW, transform=rot,
        )

    # --- 3. Four cardinal perimeter plasma conduits & pump manifolds ---
    for i in range(4):
        ang = math.radians(i * 90.0)
        rot = lambda p, a=ang: _rot_y(p, a)
        # Armored manifold housing
        base.add_tapered_box(
            x0_bot=40.0, x1_bot=56.0, z0_bot=-11.5, z1_bot=11.5, y_bot=7.0,
            x0_top=41.0, x1_top=53.0, z0_top=-9.0, z1_top=9.0, y_top=24.0,
            uv_side=UV_PRIMARY, uv_top=UV_METAL, uv_front=UV_TEAM, transform=rot,
        )
        # Twin vertical plasma accumulator cylinders
        for sz in (-5.5, 5.5):
            base.add_prism(8, r_bot=3.8, r_top=3.4, y_bot=24.0, y_top=44.0, center=(46.5, 0.0, sz), uv_side=UV_METAL, uv_cap=UV_TEAM, transform=rot)
            base.add_prism(8, r_bot=4.2, r_top=4.2, y_bot=31.0, y_top=36.0, center=(46.5, 0.0, sz), uv_side=UV_GLOW, uv_cap=UV_GLOW, transform=rot)
            # Angled high-pressure plasma conduit feeding inward to chamber
            p0 = rot((46.5, 42.0, sz))
            p1 = rot((33.5, 52.0, sz * 0.7))
            base.add_limb(p0, p1, r0=2.5, r1=2.2, sides=6, uv_side=UV_METAL, uv_cap=UV_GLOW)
        # Outer armored team-colored intake bumper
        base.add_box(53.0, 57.5, 8.0, 19.0, -6.5, 6.5, uv_side=UV_TEAM, uv_top=UV_TEAM, uv_front=UV_GLOW, transform=rot)

    # --- 4. Six curved superconducting containment ribs arching over the core ---
    for i in range(6):
        ang = math.radians(i * 60.0 + 30.0)
        ca, sa = math.cos(ang), math.sin(ang)
        pts = [
            (37.0 * ca, 18.0, 37.0 * sa),
            (43.5 * ca, 36.0, 43.5 * sa),
            (42.5 * ca, 55.0, 42.5 * sa),
            (34.5 * ca, 71.0, 34.5 * sa),
            (22.0 * ca, 80.5, 22.0 * sa),
        ]
        radii = [4.0, 3.6, 3.3, 3.0, 2.7]
        for s in range(len(pts) - 1):
            uv_s = UV_TEAM if s in (1, 2) else UV_PRIMARY
            base.add_limb(pts[s], pts[s + 1], r0=radii[s], r1=radii[s + 1], sides=6, uv_side=uv_s, uv_cap=UV_METAL)
        # Inner glowing superconducting induction rail hugging each rib
        glow_pts = [
            (33.5 * ca, 22.0, 33.5 * sa),
            (39.0 * ca, 38.0, 39.0 * sa),
            (38.0 * ca, 54.0, 38.0 * sa),
            (30.5 * ca, 68.5, 30.5 * sa),
            (20.0 * ca, 77.5, 20.0 * sa),
        ]
        for s in range(len(glow_pts) - 1):
            base.add_limb(glow_pts[s], glow_pts[s + 1], r0=1.25, r1=1.15, sides=6, uv_side=UV_GLOW, uv_cap=UV_GLOW)
        # Rib anchor knuckle at base
        base.add_prism(6, r_bot=5.8, r_top=4.6, y_bot=14.0, y_top=22.0, center=(37.0 * ca, 0.0, 37.0 * sa), uv_side=UV_METAL, uv_cap=UV_TEAM)

    # Upper collector bridge ring supporting the stabilizer crown
    base.add_ring(12, major_r=22.0, minor_rx=5.5, minor_ry=5.0, center=(0.0, 80.5, 0.0), uv_outer=UV_PRIMARY, uv_inner=UV_GLOW, uv_cap=UV_METAL)

    # --- 5. Central spherical magnetic confinement core (animated: spin + bob) ---
    core = PieceMesh("core", offset=(0.0, 48.0, 0.0))
    core.add_ellipsoid(15.5, 15.5, 15.5, center=(0.0, 0.0, 0.0), lat_segs=8, lon_segs=14, uv_rect=UV_GLOW)
    # Tilted intersecting magnetic containment bands around sphere
    core.add_ring(
        16, major_r=17.4, minor_rx=2.1, minor_ry=2.8, center=(0.0, 0.0, 0.0),
        uv_outer=UV_METAL, uv_inner=UV_GLOW, uv_cap=UV_TEAM,
        transform=lambda p: _rot_x(p, math.radians(34.0)),
    )
    core.add_ring(
        16, major_r=17.4, minor_rx=2.1, minor_ry=2.8, center=(0.0, 0.0, 0.0),
        uv_outer=UV_TEAM, uv_inner=UV_GLOW, uv_cap=UV_METAL,
        transform=lambda p: _rot_z(p, math.radians(-34.0)),
    )
    # Polar magnetic injector caps
    core.add_prism(8, r_bot=7.0, r_top=4.0, y_bot=14.0, y_top=19.5, uv_side=UV_METAL, uv_cap=UV_GLOW)
    core.add_prism(8, r_bot=4.0, r_top=7.0, y_bot=-19.5, y_top=-14.0, uv_side=UV_METAL, uv_cap=UV_GLOW)
    base.children.append(core)

    # --- 6. Horizontal spinning plasma containment torus ---
    torus = PieceMesh("torus", offset=(0.0, 48.0, 0.0))
    torus.add_ring(16, major_r=28.5, minor_rx=7.2, minor_ry=8.4, center=(0.0, 0.0, 0.0), uv_outer=UV_PRIMARY, uv_inner=UV_GLOW, uv_cap=UV_TEAM)
    # Upper and lower glowing accelerator coil rings
    torus.add_ring(16, major_r=28.5, minor_rx=3.2, minor_ry=2.6, center=(0.0, 5.4, 0.0), uv_outer=UV_GLOW, uv_inner=UV_GLOW, uv_cap=UV_GLOW)
    torus.add_ring(16, major_r=28.5, minor_rx=3.2, minor_ry=2.6, center=(0.0, -5.4, 0.0), uv_outer=UV_GLOW, uv_inner=UV_GLOW, uv_cap=UV_GLOW)
    # 8 superconducting electromagnet clamp pods straddling the torus
    for i in range(8):
        ang = math.radians(i * 45.0)
        rot = lambda p, a=ang: _rot_y(p, a)
        torus.add_box(24.0, 33.4, -7.2, 7.2, -2.8, 2.8, uv_side=UV_METAL, uv_top=UV_TEAM, uv_front=UV_METAL, transform=rot)
        torus.add_box(33.2, 35.2, -3.5, 3.5, -1.6, 1.6, uv_side=UV_GLOW, uv_top=UV_GLOW, transform=rot)
    base.children.append(torus)

    # --- 7. Upper counter-rotating magnetic stabilizer crown (top y = 82 + 14 = 96) ---
    crown = PieceMesh("crown", offset=(0.0, 82.0, 0.0))
    crown.add_prism(8, r_bot=10.5, r_top=8.0, y_bot=0.0, y_top=6.5, uv_side=UV_METAL, uv_cap=UV_TEAM)
    crown.add_cone(8, r_bot=5.0, y_bot=6.5, y_top=14.0, uv_side=UV_GLOW, uv_cap=UV_GLOW)
    crown.add_ring(12, major_r=20.5, minor_rx=4.0, minor_ry=4.2, center=(0.0, 3.2, 0.0), uv_outer=UV_TEAM, uv_inner=UV_GLOW, uv_cap=UV_METAL)
    # 4 swept stabilizer vanes with glowing plasma coil emitters
    for i in range(4):
        ang = math.radians(i * 90.0)
        rot = lambda p, a=ang: _rot_y(p, a)
        crown.add_tapered_box(
            x0_bot=8.0, x1_bot=28.5, z0_bot=-3.0, z1_bot=3.0, y_bot=1.0,
            x0_top=7.0, x1_top=25.0, z0_top=-1.8, z1_top=1.8, y_top=8.5,
            uv_side=UV_PRIMARY, uv_top=UV_TEAM, uv_front=UV_GLOW, transform=rot,
        )
        crown.add_prism(6, r_bot=2.8, r_top=1.6, y_bot=6.0, y_top=12.5, center=(24.0, 0.0, 0.0), uv_side=UV_GLOW, uv_cap=UV_GLOW, transform=rot)
    base.children.append(crown)

    return base


UNITDEF_LUA = f"""return {{
\t{UNIT_ID} = {{
\t\tactivatewhenbuilt = true,
\t\tbuildangle = 4096,
\t\tbuildpic = "{UNIT_ID}.dds",
\t\tbuildtime = 1100000,
\t\tcanrepeat = false,
\t\tcollisionvolumeoffsets = "0 48 0",
\t\tcollisionvolumescales = "116 96 116",
\t\tcollisionvolumetype = "CylY",
\t\tenergycost = 280000,
\t\tenergymake = 14000,
\t\tenergystorage = 50000,
\t\texplodeas = "customfusionexplo",
\t\tfootprintx = 8,
\t\tfootprintz = 8,
\t\thealth = 22000,
\t\tmaxacc = 0,
\t\tmaxdec = 0,
\t\tmaxslope = 15,
\t\tmaxwaterdepth = 0,
\t\tmetalcost = 38000,
\t\tobjectname = "{UNIT_ID}.s3o",
\t\tscript = "{UNIT_ID}.lua",
\t\tseismicsignature = 0,
\t\tselfdestructas = "advancedFusionExplosionSelfd",
\t\tsightdistance = 360,
\t\tyardmap = "oooooooo oooooooo oooooooo oooooooo oooooooo oooooooo oooooooo oooooooo",
\t\tcustomparams = {{
\t\t\tmodel_author = "Within Reason",
\t\t\tremovestop = true,
\t\t\tremovewait = true,
\t\t\ttechlevel = 3,
\t\t\tunitgroup = "energy",
\t\t}},
\t\tsounds = {{
\t\t\tcanceldestruct = "cancel2",
\t\t\tunderattack = "warning1",
\t\t\tcount = {{
\t\t\t\t[1] = "count6",
\t\t\t\t[2] = "count5",
\t\t\t\t[3] = "count4",
\t\t\t\t[4] = "count3",
\t\t\t\t[5] = "count2",
\t\t\t\t[6] = "count1",
\t\t\t}},
\t\t\tselect = {{
\t\t\t\t[1] = "fusion1",
\t\t\t}},
\t\t}},
\t}},
}}
"""

LUS_LUA = """local base = piece("base")
local core = piece("core")
local torus = piece("torus")
local crown = piece("crown")

local function OscillateCore()
\twhile true do
\t\tMove(core, y_axis, 2.8, 2.2)
\t\tWaitForMove(core, y_axis)
\t\tMove(core, y_axis, -2.8, 2.2)
\t\tWaitForMove(core, y_axis)
\tend
end

function script.Create()
\tSpin(torus, y_axis, math.rad(38))
\tSpin(crown, y_axis, math.rad(-54))
\tSpin(core, y_axis, math.rad(24))
\tStartThread(OscillateCore)
end

function script.Killed(recentDamage, maxHealth)
\tExplode(core, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\tExplode(torus, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tExplode(crown, SFX.EXPLODE_ON_HIT + SFX.NO_HEATCLOUD)
\tExplode(base, SFX.SHATTER + SFX.NO_HEATCLOUD)
\treturn 0
end
"""

UNIT_MANIFEST = {
    "id": UNIT_ID,
    "name": "Stellar Fusion Reactor",
    "kind": "building",
    "category": "economy",
    "description": "T3 high-density fusion complex (+14,000 E/s, 50k E storage; volatile)",
    "author": "Within Reason",
    "modes": ["standard"],
    "tags": ["t3", "energy", "fusion", "reactor", "economy"],
    "builders": {
        "commander": ["armcom", "corcom", "legcom"],
        "t2": ["armack", "corack", "legack", "armacv", "coracv", "legacv", "armaca", "coraca", "legaca"],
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
            "effect": {"kind": "unitdef_scale", "fields": ["metalcost", "energycost", "buildtime"]},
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
            "key": "energy_mult",
            "type": "number",
            "label": "Energy output multiplier",
            "min": 0.25,
            "max": 4.0,
            "step": 0.05,
            "default": 1.0,
            "effect": {"kind": "unitdef_scale", "fields": ["energymake"]},
        },
    ],
}


def main() -> None:
    root = build_model()
    tex1_name = f"{UNIT_ID}_1.png"
    tex2_name = f"{UNIT_ID}_2.png"
    s3o_path = UNIT_DIR / "objects3d" / f"{UNIT_ID}.s3o"

    write_s3o(s3o_path, root, tex1_name, tex2_name, radius=68.0, height=96.0, mid=(0.0, 46.0, 0.0))
    t1_path, t2_path = generate_industrial_textures(UNIT_DIR)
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
    unitdef_path.write_text(UNITDEF_LUA, encoding="utf-8")

    lus_path = UNIT_DIR / "scripts" / f"{UNIT_ID}.lua"
    lus_path.parent.mkdir(parents=True, exist_ok=True)
    lus_path.write_text(LUS_LUA, encoding="utf-8")

    manifest_path = UNIT_DIR / "unit.json"
    manifest_path.write_text(json.dumps(UNIT_MANIFEST, indent=2) + "\n", encoding="utf-8")

    info = validate_s3o(s3o_path, expected_tex1=tex1_name, expected_tex2=tex2_name)
    print(f"[{UNIT_ID}] {info['summary']}")
    print(f"  pieces: {info['pieces']}")
    print(f"  tex1={t1_path.name}, tex2={t2_path.name}, dds={dds_path.name}")


if __name__ == "__main__":
    main()
