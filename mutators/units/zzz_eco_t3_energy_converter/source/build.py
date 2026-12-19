#!/usr/bin/env python3
"""
Procedural asset generator for `zzz_eco_t3_energy_converter` ("Plasma Energy Converter").

Generates:
  - objects3d/zzz_eco_t3_energy_converter.s3o
  - unittextures/zzz_eco_t3_energy_converter_1.png
  - unittextures/zzz_eco_t3_energy_converter_2.png
  - unitpics/zzz_eco_t3_energy_converter.dds
  - units/zzz_eco_t3_energy_converter.lua
  - scripts/zzz_eco_t3_energy_converter.lua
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
    _rot_y,
    render_build_icon_dds,
    validate_s3o,
    write_s3o,
)

UNIT_ID = "zzz_eco_t3_energy_converter"

RGB = Tuple[int, int, int]
PRIMARY_RGB: RGB = (76, 72, 68)       # Gunmetal-bronze armor
TEAM_TRIM_RGB: RGB = (156, 166, 180)  # Team-plated baffles
GLOW_RGB: RGB = (255, 186, 48)        # Molten amber-gold plasma glow
METAL_RGB: RGB = (40, 38, 36)         # Heavy dark iron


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
    """Generate crisp 512x512 RGBA plasma-smelter tex1 (diffuse+teamcolor) and tex2 (glow+spec)."""
    rng = np.random.default_rng(3202)
    tex1 = Image.new("RGBA", (512, 512), (0, 0, 0, 0))
    tex2 = Image.new("RGBA", (512, 512), (0, 140, 0, 255))
    d1 = ImageDraw.Draw(tex1)
    d2 = ImageDraw.Draw(tex2)

    # Q0 [0..255, 0..255]: Gunmetal-bronze foundry armor plating (alpha=0)
    hi = _shade(PRIMARY_RGB, 30)
    lo = _shade(PRIMARY_RGB, -22)
    deep = _shade(PRIMARY_RGB, -38)
    d1.rectangle([0, 0, 255, 255], fill=(*PRIMARY_RGB, 0))
    d2.rectangle([0, 0, 255, 255], fill=(0, 150, 0, 255))

    # Heavy interlocking smelter plates & thermal heat-sink ribs
    for row in range(3):
        y0 = 8 + row * 82
        y1 = y0 + 74
        d1.rectangle([8, y0, 247, y1], fill=(*_shade(PRIMARY_RGB, (row - 1) * 5), 0), outline=(*deep, 0), width=3)
        d1.line([(12, y0 + 3), (243, y0 + 3)], fill=(*hi, 0), width=2)
        d2.rectangle([8, y0, 247, y1], fill=(0, 160, 0, 255), outline=(0, 72, 0, 255), width=3)
        # Vertical armored stiffening ribs
        for x in range(36, 236, 44):
            d1.rectangle([x, y0 + 10, x + 12, y1 - 10], fill=(*lo, 0), outline=(*deep, 0), width=1)
            d1.line([(x + 2, y0 + 10), (x + 2, y1 - 10)], fill=(*hi, 0), width=2)
            d2.rectangle([x, y0 + 10, x + 12, y1 - 10], fill=(0, 195, 0, 255))
        # Subtle warm slag-glow intake slits on middle band
        if row == 1:
            for sx in range(22, 230, 44):
                d1.rectangle([sx, y0 + 26, sx + 10, y1 - 26], fill=(*_mix(PRIMARY_RGB, GLOW_RGB, 0.7), 0))
                d2.rectangle([sx, y0 + 26, sx + 10, y1 - 26], fill=(175, 165, 0, 255))

    # Q1 [256..511, 0..255]: Team-plated armored baffle panels (alpha 220..255)
    d1.rectangle([256, 0, 511, 255], fill=(*PRIMARY_RGB, 0))
    d2.rectangle([256, 0, 511, 255], fill=(0, 160, 0, 255))
    d1.rectangle([264, 8, 503, 247], fill=(224, 228, 236, 242), outline=(*deep, 220), width=4)
    d2.rectangle([264, 8, 503, 247], fill=(0, 188, 0, 255), outline=(0, 90, 0, 255), width=4)
    # Industrial chevron markings + heavy bevel bands
    d1.polygon([(274, 152), (384, 56), (493, 152), (493, 194), (384, 98), (274, 194)], fill=(248, 250, 254, 255))
    d1.rectangle([274, 20, 493, 38], fill=(*_mix((222, 226, 234), TEAM_TRIM_RGB, 0.4), 232))
    d1.rectangle([274, 218, 493, 236], fill=(*_mix((222, 226, 234), TEAM_TRIM_RGB, 0.4), 232))
    d2.rectangle([274, 20, 493, 38], fill=(0, 225, 0, 255))

    # Q2 [0..255, 256..511]: Molten amber-gold plasma furnace glow (alpha=0, high tex2.R)
    dark_glow = _clamp((GLOW_RGB[0] * 0.36, GLOW_RGB[1] * 0.24, GLOW_RGB[2] * 0.14))
    hot_glow = _mix(GLOW_RGB, (255, 252, 225), 0.56)
    d1.rectangle([0, 256, 255, 511], fill=(*GLOW_RGB, 0))
    d2.rectangle([0, 256, 255, 511], fill=(242, 185, 0, 255))
    for band_y in range(264, 504, 24):
        d1.rectangle([6, band_y, 249, band_y + 13], fill=(*hot_glow, 0))
        d1.rectangle([6, band_y + 13, 249, band_y + 19], fill=(*dark_glow, 0))
        d2.rectangle([6, band_y, 249, band_y + 13], fill=(255, 210, 0, 255))
        d2.rectangle([6, band_y + 13, 249, band_y + 19], fill=(175, 130, 0, 255))
    # Furnace induction grid bars
    for gx in (52, 128, 204):
        d1.rectangle([gx - 5, 260, gx + 5, 507], fill=(*dark_glow, 0))
        d2.rectangle([gx - 5, 260, gx + 5, 507], fill=(135, 145, 0, 255))

    # Q3 [256..511, 256..511]: Heavy dark iron smelter machinery (alpha=0, metallic spec)
    m_hi = _shade(METAL_RGB, 34)
    m_lo = _shade(METAL_RGB, -16)
    d1.rectangle([256, 256, 511, 511], fill=(*METAL_RGB, 0))
    d2.rectangle([256, 256, 511, 511], fill=(0, 218, 0, 255))
    for y in range(260, 508, 16):
        d1.rectangle([262, y, 505, y + 7], fill=(*m_hi, 0))
        d1.rectangle([262, y + 7, 505, y + 11], fill=(*m_lo, 0))
        d2.rectangle([262, y, 505, y + 7], fill=(0, 240, 0, 255))
        d2.rectangle([262, y + 7, 505, y + 11], fill=(0, 145, 0, 255))
    for x in (310, 384, 458):
        d1.line([(x, 260), (x, 506)], fill=(*m_lo, 0), width=5)
        d2.line([(x, 260), (x, 506)], fill=(0, 105, 0, 255), width=5)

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
    """Construct industrial 6x6 Plasma Energy Converter inspired by BAR's armmmkrt3 (height ~76 elmos)."""
    base = PieceMesh("base", offset=(0.0, 0.0, 0.0))

    # --- 1. Armored hexagonal smelter foundation ---
    base.add_prism(6, r_bot=45.5, r_top=42.5, y_bot=0.0, y_top=9.0, uv_side=UV_PRIMARY, uv_cap=UV_METAL)
    base.add_prism(6, r_bot=37.5, r_top=34.5, y_bot=9.0, y_top=15.0, uv_side=UV_METAL, uv_cap=UV_PRIMARY)
    # Recessed molten slag sump glow ring
    base.add_ring(12, major_r=22.0, minor_rx=5.5, minor_ry=3.0, center=(0.0, 15.5, 0.0), uv_outer=UV_METAL, uv_inner=UV_GLOW, uv_cap=UV_GLOW)

    # --- 2. Six angled heat-sink vents around the hexagonal perimeter ---
    for i in range(6):
        ang = math.radians(i * 60.0)
        rot = lambda p, a=ang: _rot_y(p, a)
        # Main angled exhaust cowl
        base.add_tapered_box(
            x0_bot=29.0, x1_bot=44.5, z0_bot=-7.5, z1_bot=7.5, y_bot=5.0,
            x0_top=25.5, x1_top=37.5, z0_top=-5.5, z1_top=5.5, y_top=24.0,
            uv_side=UV_PRIMARY, uv_top=UV_TEAM, uv_front=UV_METAL, transform=rot,
        )
        # Stepped iron heat-sink radiator fins on flanks
        for k in range(4):
            ly = 8.0 + k * 3.8
            lx = 43.0 - k * 1.4
            base.add_box(31.0, lx, ly, ly + 1.8, -8.6, -7.0, uv_side=UV_METAL, uv_top=UV_METAL, transform=rot)
            base.add_box(31.0, lx, ly, ly + 1.8, 7.0, 8.6, uv_side=UV_METAL, uv_top=UV_METAL, transform=rot)
        # Warm amber thermal vent grille on outer face
        base.add_tapered_box(
            x0_bot=41.5, x1_bot=45.0, z0_bot=-4.2, z1_bot=4.2, y_bot=7.5,
            x0_top=35.5, x1_top=38.4, z0_top=-3.0, z1_top=3.0, y_top=21.5,
            uv_side=UV_GLOW, uv_top=UV_GLOW, uv_front=UV_GLOW, transform=rot,
        )

    # --- 3. Three metal-ingot output manifolds between alternate vents ---
    for i in range(3):
        ang = math.radians(i * 120.0 + 30.0)
        rot = lambda p, a=ang: _rot_y(p, a)
        base.add_box(30.0, 39.5, 6.0, 17.0, -5.5, 5.5, uv_side=UV_METAL, uv_top=UV_PRIMARY, uv_front=UV_TEAM, transform=rot)
        p0 = rot((34.5, 16.5, 0.0))
        p1 = rot((26.5, 29.0, 0.0))
        base.add_limb(p0, p1, r0=2.6, r1=2.2, sides=6, uv_side=UV_METAL, uv_cap=UV_TEAM)

    # --- 4. Segmented armored shell collar ---
    collar = PieceMesh("collar", offset=(0.0, 15.0, 0.0))
    collar.add_ring(12, major_r=28.5, minor_rx=6.5, minor_ry=7.0, center=(0.0, 3.5, 0.0), uv_outer=UV_PRIMARY, uv_inner=UV_METAL, uv_cap=UV_METAL)
    # 6 segmented armored dome baffle petals curving inward around the furnace core
    for i in range(6):
        ang = math.radians(i * 60.0 + 30.0)
        rot = lambda p, a=ang: _rot_y(p, a)
        # Lower armored petal
        collar.add_tapered_box(
            x0_bot=24.0, x1_bot=31.5, z0_bot=-10.0, z1_bot=10.0, y_bot=5.0,
            x0_top=21.5, x1_top=28.5, z0_top=-8.8, z1_top=8.8, y_top=20.0,
            uv_side=UV_PRIMARY, uv_top=UV_METAL, uv_front=UV_TEAM, transform=rot,
        )
        # Upper inward-curving team-plated baffle hood
        collar.add_tapered_box(
            x0_bot=21.5, x1_bot=28.5, z0_bot=-8.6, z1_bot=8.6, y_bot=20.0,
            x0_top=17.5, x1_top=23.5, z0_top=-6.8, z1_top=6.8, y_top=33.0,
            uv_side=UV_TEAM, uv_top=UV_PRIMARY, uv_front=UV_TEAM, transform=rot,
        )
        # Dark iron hinge spine on outer ridge
        collar.add_tapered_box(
            x0_bot=29.5, x1_bot=33.2, z0_bot=-2.4, z1_bot=2.4, y_bot=4.0,
            x0_top=22.0, x1_top=25.5, z0_top=-1.8, z1_top=1.8, y_top=31.0,
            uv_side=UV_METAL, uv_top=UV_METAL, uv_front=UV_METAL, transform=rot,
        )
    # Upper induction lip ring framing the elevating core
    collar.add_ring(12, major_r=20.5, minor_rx=4.8, minor_ry=4.2, center=(0.0, 33.5, 0.0), uv_outer=UV_METAL, uv_inner=UV_GLOW, uv_cap=UV_PRIMARY)
    base.children.append(collar)

    # --- 5. Elevating glowing amber-gold plasma furnace core ---
    core = PieceMesh("core", offset=(0.0, 26.0, 0.0))
    # Glowing plasma furnace drum & domed crown
    core.add_prism(12, r_bot=16.0, r_top=15.5, y_bot=-6.0, y_top=22.0, uv_side=UV_GLOW, uv_cap=UV_GLOW)
    core.add_dome(radius=15.5, height=11.0, center=(0.0, 22.0, 0.0), lat_segs=5, lon_segs=12, uv_rect=UV_GLOW)
    # Structural dark-iron induction cage staves & armored banding rings
    core.add_ring(12, major_r=16.5, minor_rx=2.8, minor_ry=3.2, center=(0.0, 2.0, 0.0), uv_outer=UV_METAL, uv_inner=UV_GLOW, uv_cap=UV_PRIMARY)
    core.add_ring(12, major_r=16.5, minor_rx=2.8, minor_ry=3.2, center=(0.0, 14.0, 0.0), uv_outer=UV_TEAM, uv_inner=UV_GLOW, uv_cap=UV_METAL)
    core.add_ring(12, major_r=14.8, minor_rx=2.8, minor_ry=3.0, center=(0.0, 24.0, 0.0), uv_outer=UV_METAL, uv_inner=UV_GLOW, uv_cap=UV_PRIMARY)
    for i in range(6):
        ang = math.radians(i * 60.0)
        ca, sa = math.cos(ang), math.sin(ang)
        core.add_limb((16.8 * ca, -4.0, 16.8 * sa), (16.4 * ca, 22.0, 16.4 * sa), r0=1.9, r1=1.7, sides=6, uv_side=UV_METAL, uv_cap=UV_TEAM)
        core.add_limb((16.4 * ca, 22.0, 16.4 * sa), (8.0 * ca, 33.0, 8.0 * sa), r0=1.7, r1=1.4, sides=6, uv_side=UV_PRIMARY, uv_cap=UV_METAL)
    # Upper rotor bearing collar
    core.add_prism(8, r_bot=9.0, r_top=7.5, y_bot=30.0, y_top=35.5, uv_side=UV_METAL, uv_cap=UV_PRIMARY)
    base.children.append(core)

    # --- 6. Rotating tri-blade induction rotor crowning the chamber (top y = 26 + 35 + 15 = 76) ---
    rotor = PieceMesh("rotor", offset=(0.0, 35.0, 0.0))
    rotor.add_prism(9, r_bot=7.8, r_top=5.2, y_bot=0.0, y_top=10.0, uv_side=UV_METAL, uv_cap=UV_TEAM)
    rotor.add_cone(9, r_bot=4.6, y_bot=10.0, y_top=15.0, uv_side=UV_GLOW, uv_cap=UV_GLOW)
    # Sleek inner induction stabilizer ring
    rotor.add_ring(12, major_r=14.5, minor_rx=2.4, minor_ry=2.6, center=(0.0, 4.5, 0.0), uv_outer=UV_METAL, uv_inner=UV_GLOW, uv_cap=UV_PRIMARY)
    # 3 sweeping induction blades at 120 deg intervals
    for i in range(3):
        ang = math.radians(i * 120.0)
        rot = lambda p, a=ang: _rot_y(p, a)
        # Main heavy armored rotor arm
        rotor.add_tapered_box(
            x0_bot=5.5, x1_bot=23.0, z0_bot=-3.8, z1_bot=3.8, y_bot=1.5,
            x0_top=4.5, x1_top=20.5, z0_top=-2.4, z1_top=2.4, y_top=7.8,
            uv_side=UV_PRIMARY, uv_top=UV_TEAM, uv_front=UV_METAL, transform=rot,
        )
        # Angled induction winglet rising outward
        rotor.add_tapered_box(
            x0_bot=18.5, x1_bot=25.5, z0_bot=-3.0, z1_bot=3.0, y_bot=3.0,
            x0_top=21.0, x1_top=27.0, z0_top=-1.8, z1_top=1.8, y_top=11.5,
            uv_side=UV_TEAM, uv_top=UV_METAL, uv_front=UV_TEAM, transform=rot,
        )
        # Glowing molten-amber induction node at blade tip
        rotor.add_prism(6, r_bot=2.5, r_top=1.4, y_bot=7.5, y_top=13.0, center=(23.8, 0.0, 0.0), uv_side=UV_GLOW, uv_cap=UV_GLOW, transform=rot)
    core.children.append(rotor)

    return base


UNITDEF_LUA = f"""return {{
\t{UNIT_ID} = {{
\t\tactivatewhenbuilt = true,
\t\tbuildangle = 4096,
\t\tbuildpic = "{UNIT_ID}.dds",
\t\tbuildtime = 165000,
\t\tcanrepeat = false,
\t\tcollisionvolumeoffsets = "0 38 0",
\t\tcollisionvolumescales = "88 76 88",
\t\tcollisionvolumetype = "CylY",
\t\tenergycost = 220000,
\t\texplodeas = "fusionExplosion",
\t\tfootprintx = 6,
\t\tfootprintz = 6,
\t\thealth = 4200,
\t\tmaxacc = 0,
\t\tmaxdec = 0,
\t\tmaxslope = 15,
\t\tmaxwaterdepth = 0,
\t\tmetalcost = 4200,
\t\tobjectname = "{UNIT_ID}.s3o",
\t\tscript = "{UNIT_ID}.cob",
\t\tseismicsignature = 0,
\t\tselfdestructas = "fusionExplosionSelfd",
\t\tsightdistance = 320,
\t\tyardmap = "oooooo oooooo oooooo oooooo oooooo oooooo",
\t\tcustomparams = {{
\t\t\tenergyconv_capacity = 3500,
\t\t\tenergyconv_efficiency = 0.02,
\t\t\tmodel_author = "Within Reason",
\t\t\tremovestop = true,
\t\t\tremovewait = true,
\t\t\ttechlevel = 3,
\t\t\tunitgroup = "metal",
\t\t}},
\t\tsounds = {{
\t\t\tactivate = "arm-bld-mm-activate",
\t\t\tcanceldestruct = "cancel2",
\t\t\tdeactivate = "arm-bld-mm-deactivate",
\t\t\tunderattack = "warning1",
\t\t\tworking = "arm-bld-metalmaker",
\t\t\tcount = {{
\t\t\t\t[1] = "count6",
\t\t\t\t[2] = "count5",
\t\t\t\t[3] = "count4",
\t\t\t\t[4] = "count3",
\t\t\t\t[5] = "count2",
\t\t\t\t[6] = "count1",
\t\t\t}},
\t\t\tselect = {{
\t\t\t\t[1] = "metlon1",
\t\t\t}},
\t\t}},
\t}},
}}
"""

def build_converter_cob() -> bytes:
    """Compile a minimal COB v4 script matching this S3O's exact piece hierarchy.

    BAR's stock `game_energy_conversion.lua` calls `Spring.CallCOBScript(uID, "MMStatus", 0, 1|0)`,
    which requires a COB script in Recoil (calling it on an LUS unit throws a Lua runtime error).
    """
    import struct

    pieces = ["base", "collar", "core", "rotor"]
    core_idx = pieces.index("core")
    rotor_idx = pieces.index("rotor")
    LINEAR = 65536
    ANG = 182  # COB angular constant (~65536 / 360)

    def u32(v: int) -> int:
        return v & 0xFFFFFFFF

    code: list[int] = []
    scripts: list[tuple[str, int]] = []

    # Script 0: MMStatus(state)
    scripts.append(("MMStatus", len(code)))
    code += [0x10022000]  # CREATE_LOCAL (local 0 = state)
    code += [0x10021002, 0, 0x10023004, 0]  # static[0] = state
    code += [0x10021002, 0, 0x10066000]  # JUMP_NOT_EQUAL else_addr
    else_patch = len(code)
    code.append(0)
    # Active: move core +10 elmos Y at 12 elmos/s, spin rotor +180 deg/s
    code += [0x10021001, u32(12 * LINEAR), 0x10021001, u32(10 * LINEAR), 0x10001000, core_idx, 1]
    code += [0x10021001, u32(60 * ANG), 0x10021001, u32(180 * ANG), 0x10003000, rotor_idx, 1]
    code += [0x10064000]  # JUMP end_addr
    end_patch = len(code)
    code.append(0)
    # Idle: move core back to 0 Y at 10 elmos/s, stop rotor spin
    code[else_patch] = len(code)
    code += [0x10021001, u32(10 * LINEAR), 0x10021001, 0, 0x10001000, core_idx, 1]
    code += [0x10021001, u32(45 * ANG), 0x10004000, rotor_idx, 1]
    code[end_patch] = len(code)
    code += [0x10021001, 0, 0x10065000]  # return 0

    # Script 1: Create()
    scripts.append(("Create", len(code)))
    code += [0x10021001, 0, 0x10023004, 0]  # static[0] = 0
    code += [0x10021001, 0, 0x10065000]  # return 0

    # Script 2: Killed(severity, corpsetype)
    scripts.append(("Killed", len(code)))
    code += [0x10022000, 0x10022000]  # local 0 = severity, local 1 = corpsetype
    for p_idx in range(len(pieces)):
        code += [0x10021001, 0xA0, 0x10071000, p_idx]  # EXPLODE (BITMAPONLY | NOHEATCLOUD)
    code += [0x10021001, 0, 0x10023002, 1]  # corpsetype = 0
    code += [0x10021002, 1, 0x10065000]  # return corpsetype

    n_scripts = len(scripts)
    n_pieces = len(pieces)
    off_code = 44
    off_script_ptrs = off_code + 4 * len(code)
    off_script_names = off_script_ptrs + 4 * n_scripts
    off_piece_names = off_script_names + 4 * n_scripts
    off_names = off_piece_names + 4 * n_pieces

    name_buf = bytearray()
    script_name_offs: list[int] = []
    for name, _ in scripts:
        script_name_offs.append(off_names + len(name_buf))
        name_buf.extend(name.encode("ascii") + b"\x00")
    piece_name_offs: list[int] = []
    for pname in pieces:
        piece_name_offs.append(off_names + len(name_buf))
        name_buf.extend(pname.encode("ascii") + b"\x00")

    header = struct.pack(
        "<11i",
        4,  # VersionSignature (COB v4)
        n_scripts,
        n_pieces,
        len(code),
        1,  # NumberOfStaticVars
        0,  # Unknown_2
        off_script_ptrs,
        off_script_names,
        off_piece_names,
        off_code,
        off_names,
    )
    return (
        header
        + struct.pack(f"<{len(code)}I", *code)
        + struct.pack(f"<{n_scripts}i", *(ptr for _, ptr in scripts))
        + struct.pack(f"<{n_scripts}i", *script_name_offs)
        + struct.pack(f"<{n_pieces}i", *piece_name_offs)
        + bytes(name_buf)
    )

UNIT_MANIFEST = {
    "id": UNIT_ID,
    "name": "Plasma Energy Converter",
    "kind": "building",
    "category": "economy",
    "description": "T3 energy-to-metal converter (3,500 E/s -> 70 M/s at 50 E/M; volatile)",
    "author": "Within Reason",
    "modes": ["standard"],
    "tags": ["t3", "metal", "converter", "energy-converter", "economy"],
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
            "key": "energyconv_capacity",
            "type": "number",
            "label": "Conversion capacity (E/s)",
            "min": 1000,
            "max": 10000,
            "step": 250,
            "default": 3500,
            "effect": {"kind": "customparam", "param": "energyconv_capacity"},
        },
    ],
}


def main() -> None:
    root = build_model()
    tex1_name = f"{UNIT_ID}_1.png"
    tex2_name = f"{UNIT_ID}_2.png"
    s3o_path = UNIT_DIR / "objects3d" / f"{UNIT_ID}.s3o"

    write_s3o(s3o_path, root, tex1_name, tex2_name, radius=52.0, height=76.0, mid=(0.0, 36.0, 0.0))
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

    cob_path = UNIT_DIR / "scripts" / f"{UNIT_ID}.cob"
    cob_path.parent.mkdir(parents=True, exist_ok=True)
    cob_path.write_bytes(build_converter_cob())
    obsolete_lua = UNIT_DIR / "scripts" / f"{UNIT_ID}.lua"
    if obsolete_lua.exists():
        obsolete_lua.unlink()

    manifest_path = UNIT_DIR / "unit.json"
    manifest_path.write_text(json.dumps(UNIT_MANIFEST, indent=2) + "\n", encoding="utf-8")

    info = validate_s3o(s3o_path, expected_tex1=tex1_name, expected_tex2=tex2_name)
    print(f"[{UNIT_ID}] {info['summary']}")
    print(f"  pieces: {info['pieces']}")
    print(f"  tex1={t1_path.name}, tex2={t2_path.name}, dds={dds_path.name}")


if __name__ == "__main__":
    main()
