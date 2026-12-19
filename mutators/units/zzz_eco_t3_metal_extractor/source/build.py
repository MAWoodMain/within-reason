#!/usr/bin/env python3
"""
Procedural asset generator for `zzz_eco_t3_metal_extractor` ("Deep-Core Mantle Extractor").

Generates:
  - objects3d/zzz_eco_t3_metal_extractor.s3o
  - unittextures/zzz_eco_t3_metal_extractor_1.png
  - unittextures/zzz_eco_t3_metal_extractor_2.png
  - unitpics/zzz_eco_t3_metal_extractor.dds
  - units/zzz_eco_t3_metal_extractor.lua
  - scripts/zzz_eco_t3_metal_extractor.lua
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

UNIT_ID = "zzz_eco_t3_metal_extractor"

RGB = Tuple[int, int, int]
PRIMARY_RGB: RGB = (78, 84, 74)       # Industrial tungsten-olive
TEAM_TRIM_RGB: RGB = (146, 162, 174)  # Team armor plates
GLOW_RGB: RGB = (255, 132, 42)        # Hot molten-orange bore glow
METAL_RGB: RGB = (42, 44, 46)         # Dark steel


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
    """Generate crisp 512x512 RGBA mining-derrick tex1 (diffuse+teamcolor) and tex2 (glow+spec)."""
    rng = np.random.default_rng(3303)
    tex1 = Image.new("RGBA", (512, 512), (0, 0, 0, 0))
    tex2 = Image.new("RGBA", (512, 512), (0, 125, 0, 255))
    d1 = ImageDraw.Draw(tex1)
    d2 = ImageDraw.Draw(tex2)

    # Q0 [0..255, 0..255]: Heavy tungsten-olive industrial mining armor (alpha=0)
    hi = _shade(PRIMARY_RGB, 28)
    lo = _shade(PRIMARY_RGB, -22)
    deep = _shade(PRIMARY_RGB, -38)
    d1.rectangle([0, 0, 255, 255], fill=(*PRIMARY_RGB, 0))
    d2.rectangle([0, 0, 255, 255], fill=(0, 135, 0, 255))

    # Welded heavy-machinery plates with industrial hazard striping along bottom edge
    d1.rectangle([8, 8, 247, 196], fill=(*_shade(PRIMARY_RGB, 6), 0), outline=(*deep, 0), width=4)
    d1.line([(12, 12), (243, 12)], fill=(*hi, 0), width=2)
    d1.line([(12, 102), (243, 102)], fill=(*deep, 0), width=3)
    d1.line([(128, 12), (128, 192)], fill=(*deep, 0), width=3)
    d2.rectangle([8, 8, 247, 196], fill=(0, 148, 0, 255), outline=(0, 70, 0, 255), width=4)
    # Heavy bolts on girder intersections
    for bx in (22, 114, 142, 234):
        for by in (22, 88, 116, 182):
            d1.ellipse([bx - 4, by - 4, bx + 4, by + 4], fill=(*hi, 0), outline=(*deep, 0))
            d2.ellipse([bx - 4, by - 4, bx + 4, by + 4], fill=(0, 215, 0, 255))
    # Industrial caution hazard stripe strip (y=202..247)
    d1.rectangle([8, 202, 247, 247], fill=(*deep, 0))
    d2.rectangle([8, 202, 247, 247], fill=(0, 115, 0, 255))
    hazard = _mix(GLOW_RGB, (218, 175, 42), 0.55)
    for sx in range(-32, 260, 32):
        d1.polygon([(sx, 245), (sx + 14, 245), (sx + 30, 204), (sx + 16, 204)], fill=(*hazard, 0))

    # Q1 [256..511, 0..255]: Team armor plates (high alpha 220..255)
    d1.rectangle([256, 0, 511, 255], fill=(*PRIMARY_RGB, 0))
    d2.rectangle([256, 0, 511, 255], fill=(0, 155, 0, 255))
    d1.rectangle([264, 8, 503, 247], fill=(224, 230, 236, 242), outline=(*deep, 220), width=4)
    d2.rectangle([264, 8, 503, 247], fill=(0, 180, 0, 255), outline=(0, 88, 0, 255), width=4)
    d1.rectangle([274, 24, 493, 52], fill=(246, 250, 254, 255))
    d1.rectangle([274, 204, 493, 232], fill=(246, 250, 254, 255))
    d1.polygon([(296, 190), (356, 190), (456, 66), (396, 66)], fill=(*_mix((225, 230, 236), TEAM_TRIM_RGB, 0.35), 235))
    d2.rectangle([274, 24, 493, 52], fill=(0, 220, 0, 255))

    # Q2 [0..255, 256..511]: Hot molten-orange mantle bore glow (alpha=0, high tex2.R)
    dark_glow = _clamp((GLOW_RGB[0] * 0.34, GLOW_RGB[1] * 0.22, GLOW_RGB[2] * 0.14))
    hot_glow = _mix(GLOW_RGB, (255, 246, 210), 0.56)
    d1.rectangle([0, 256, 255, 511], fill=(*GLOW_RGB, 0))
    d2.rectangle([0, 256, 255, 511], fill=(242, 180, 0, 255))
    for band_y in range(264, 504, 26):
        d1.rectangle([6, band_y, 249, band_y + 14], fill=(*hot_glow, 0))
        d1.rectangle([6, band_y + 14, 249, band_y + 21], fill=(*dark_glow, 0))
        d2.rectangle([6, band_y, 249, band_y + 14], fill=(255, 205, 0, 255))
        d2.rectangle([6, band_y + 14, 249, band_y + 21], fill=(165, 125, 0, 255))
    # Concentric thermal bore coils
    for r, col in [(76, hot_glow), (46, (255, 248, 224))]:
        d1.ellipse([128 - r, 384 - r, 128 + r, 384 + r], outline=(*col, 0), width=5)
        d2.ellipse([128 - r, 384 - r, 128 + r, 384 + r], outline=(255, 210, 0, 255), width=5)

    # Q3 [256..511, 256..511]: Hardened dark bore steel & auger flutes (alpha=0, high spec)
    m_hi = _shade(METAL_RGB, 36)
    m_lo = _shade(METAL_RGB, -16)
    d1.rectangle([256, 256, 511, 511], fill=(*METAL_RGB, 0))
    d2.rectangle([256, 256, 511, 511], fill=(0, 224, 0, 255))
    for y in range(260, 508, 14):
        d1.rectangle([262, y, 505, y + 6], fill=(*m_hi, 0))
        d1.rectangle([262, y + 6, 505, y + 10], fill=(*m_lo, 0))
        d2.rectangle([262, y, 505, y + 6], fill=(0, 245, 0, 255))
        d2.rectangle([262, y + 6, 505, y + 10], fill=(0, 145, 0, 255))
    # Diagonal auger flute markings
    for d in range(-180, 260, 44):
        d1.line([(260 + max(0, d), 260 + max(0, -d)), (260 + min(248, d + 248), 260 + min(248, 248 - d))], fill=(*m_lo, 0), width=4)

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
    """Construct heavy 4x4 Deep-Core Mantle Extractor derrick (height ~72 elmos)."""
    base = PieceMesh("base", offset=(0.0, 0.0, 0.0))

    # --- 1. Reinforced octagonal drill collar & bore pit ---
    base.add_prism(8, r_bot=29.0, r_top=26.0, y_bot=0.0, y_top=7.5, uv_side=UV_PRIMARY, uv_cap=UV_METAL, phase=math.pi / 8)
    base.add_ring(12, major_r=17.5, minor_rx=6.5, minor_ry=5.0, center=(0.0, 9.5, 0.0), uv_outer=UV_PRIMARY, uv_inner=UV_GLOW, uv_cap=UV_METAL)
    # Molten bore glow ring inside well
    base.add_ring(12, major_r=12.5, minor_rx=2.5, minor_ry=3.2, center=(0.0, 9.0, 0.0), uv_outer=UV_GLOW, uv_inner=UV_GLOW, uv_cap=UV_GLOW)

    # --- 2. Four heavy diagonal hydraulic anchor legs ---
    for i in range(4):
        ang = math.radians(45.0 + i * 90.0)
        rot = lambda p, a=ang: _rot_y(p, a)
        # Heavy anchor footpad gripping the crust
        base.add_tapered_box(
            x0_bot=23.0, x1_bot=31.2, z0_bot=-5.8, z1_bot=5.8, y_bot=0.0,
            x0_top=22.5, x1_top=29.2, z0_top=-4.4, z1_top=4.4, y_top=6.0,
            uv_side=UV_METAL, uv_top=UV_PRIMARY, uv_front=UV_METAL, transform=rot,
        )
        # Sloped armored knee housing & hydraulic piston ram
        base.add_tapered_box(
            x0_bot=20.0, x1_bot=27.8, z0_bot=-4.2, z1_bot=4.2, y_bot=5.5,
            x0_top=16.5, x1_top=23.0, z0_top=-3.4, z1_top=3.4, y_top=16.5,
            uv_side=UV_TEAM, uv_top=UV_PRIMARY, uv_front=UV_TEAM, transform=rot,
        )
        p0 = rot((26.0, 4.0, 0.0))
        p1 = rot((17.5, 19.5, 0.0))
        base.add_limb(p0, p1, r0=2.3, r1=2.0, sides=6, uv_side=UV_METAL, uv_cap=UV_GLOW)

    # --- 3. Twin industrial ore hoppers on +X and -X ---
    for sgn in (-1.0, 1.0):
        ang = 0.0 if sgn > 0 else math.pi
        rot = lambda p, a=ang: _rot_y(p, a)
        base.add_tapered_box(
            x0_bot=18.5, x1_bot=28.8, z0_bot=-8.5, z1_bot=8.5, y_bot=6.0,
            x0_top=17.5, x1_top=27.0, z0_top=-7.2, z1_top=7.2, y_top=21.5,
            uv_side=UV_PRIMARY, uv_top=UV_METAL, uv_front=UV_TEAM, transform=rot,
        )
        # Sloped ore intake chute & hot furnace status strip
        base.add_box(26.5, 29.5, 11.0, 16.5, -5.0, 5.0, uv_side=UV_GLOW, uv_top=UV_METAL, uv_front=UV_GLOW, transform=rot)
        base.add_box(19.5, 25.5, 21.5, 24.5, -5.0, 5.0, uv_side=UV_METAL, uv_top=UV_TEAM, transform=rot)

    # --- 4. Tall tri-truss deep-bore drill tower (`derrick`) ---
    derrick = PieceMesh("derrick", offset=(0.0, 10.0, 0.0))
    pylon_angles = [math.radians(30.0 + i * 120.0) for i in range(3)]
    tier_heights = [0.0, 16.0, 32.0, 46.0]
    tier_radii = [21.5, 17.5, 13.8, 10.2]

    # Three massive angled truss pylons + armored outer shields
    for idx, ang in enumerate(pylon_angles):
        ca, sa = math.cos(ang), math.sin(ang)
        for t in range(len(tier_heights) - 1):
            p0 = (tier_radii[t] * ca, tier_heights[t], tier_radii[t] * sa)
            p1 = (tier_radii[t + 1] * ca, tier_heights[t + 1], tier_radii[t + 1] * sa)
            uv_leg = UV_TEAM if t == 1 else UV_PRIMARY
            derrick.add_limb(p0, p1, r0=2.8 - t * 0.3, r1=2.5 - t * 0.3, sides=6, uv_side=uv_leg, uv_cap=UV_METAL)
        # Heavy pylon gusset foot
        derrick.add_prism(6, r_bot=4.2, r_top=3.2, y_bot=-1.0, y_top=7.0, center=(21.5 * ca, 0.0, 21.5 * sa), uv_side=UV_METAL, uv_cap=UV_TEAM)

    # Cross-bracing rings & diagonal lattice struts connecting the 3 truss pylons
    for t in range(1, len(tier_heights)):
        y_curr = tier_heights[t]
        r_curr = tier_radii[t]
        y_prev = tier_heights[t - 1]
        r_prev = tier_radii[t - 1]
        for i in range(3):
            j = (i + 1) % 3
            a_i, a_j = pylon_angles[i], pylon_angles[j]
            pi = (r_curr * math.cos(a_i), y_curr, r_curr * math.sin(a_i))
            pj = (r_curr * math.cos(a_j), y_curr, r_curr * math.sin(a_j))
            pi_prev = (r_prev * math.cos(a_i), y_prev, r_prev * math.sin(a_i))
            # Horizontal girder
            derrick.add_limb(pi, pj, r0=1.5, r1=1.5, sides=6, uv_side=UV_METAL, uv_cap=UV_METAL)
            # Diagonal X-brace
            derrick.add_limb(pi_prev, pj, r0=1.0, r1=1.0, sides=5, uv_side=UV_PRIMARY, uv_cap=UV_METAL)

    # Upper gearbox crown deck at local y=44..49 (world y=54..59)
    derrick.add_prism(6, r_bot=12.0, r_top=10.5, y_bot=43.5, y_top=48.5, uv_side=UV_PRIMARY, uv_cap=UV_METAL)
    derrick.add_ring(12, major_r=11.0, minor_rx=2.8, minor_ry=2.4, center=(0.0, 45.5, 0.0), uv_outer=UV_TEAM, uv_inner=UV_GLOW, uv_cap=UV_METAL)
    base.children.append(derrick)

    # --- 5. Rotating helical auger / flywheel assembly (`drill`) ---
    drill = PieceMesh("drill", offset=(0.0, 12.0, 0.0))
    # Central massive bore drive shaft plunging deep into the crust
    drill.add_prism(10, r_bot=4.4, r_top=4.2, y_bot=-8.0, y_top=44.0, uv_side=UV_METAL, uv_cap=UV_METAL)
    # Heavy armored flywheel collar near base
    drill.add_ring(12, major_r=10.2, minor_rx=4.4, minor_ry=5.2, center=(0.0, 6.0, 0.0), uv_outer=UV_PRIMARY, uv_inner=UV_GLOW, uv_cap=UV_TEAM)
    # 6 stacked helical auger cutting blades spiraling upward
    for k in range(7):
        ang = math.radians(k * 52.0)
        y_mid = -1.0 + k * 5.8
        rot = lambda p, a=ang: _rot_y(p, a)
        # Opposing twin auger cutting wings at each spiral step
        for sgn in (-1.0, 1.0):
            x0, x1 = (3.8, 10.6 - k * 0.35) if sgn > 0 else (-(10.6 - k * 0.35), -3.8)
            drill.add_tapered_box(
                x0_bot=x0, x1_bot=x1, z0_bot=-2.2, z1_bot=2.2, y_bot=y_mid,
                x0_top=x0, x1_top=x1 * 0.94, z0_top=-1.4, z1_top=1.4, y_top=y_mid + 3.0,
                uv_side=UV_METAL, uv_top=UV_TEAM if k % 2 == 0 else UV_METAL, uv_front=UV_GLOW, transform=rot,
            )
    # Glowing hot seismic friction collars along the auger shaft
    for gy in (14.5, 26.5, 38.0):
        drill.add_prism(10, r_bot=5.6, r_top=5.6, y_bot=gy, y_top=gy + 2.8, uv_side=UV_GLOW, uv_cap=UV_GLOW)
    base.children.append(drill)

    # --- 6. Upper counter-rotating extraction turbine (`turbine`, top y = 57 + 15 = 72) ---
    turbine = PieceMesh("turbine", offset=(0.0, 57.0, 0.0))
    turbine.add_prism(10, r_bot=8.2, r_top=6.2, y_bot=0.0, y_top=9.5, uv_side=UV_METAL, uv_cap=UV_TEAM)
    turbine.add_dome(radius=5.8, height=5.5, center=(0.0, 9.5, 0.0), lat_segs=4, lon_segs=10, uv_rect=UV_GLOW)
    # Glowing furnace-orange seismic stabilization ring
    turbine.add_ring(12, major_r=14.2, minor_rx=3.2, minor_ry=3.4, center=(0.0, 4.5, 0.0), uv_outer=UV_TEAM, uv_inner=UV_GLOW, uv_cap=UV_GLOW)
    # 6 angled extraction exhaust turbine vanes
    for i in range(6):
        ang = math.radians(i * 60.0)
        rot = lambda p, a=ang: _rot_y(p, a)
        turbine.add_tapered_box(
            x0_bot=7.2, x1_bot=16.5, z0_bot=-2.0, z1_bot=2.0, y_bot=1.5,
            x0_top=6.5, x1_top=15.0, z0_top=-1.2, z1_top=1.2, y_top=8.2,
            uv_side=UV_PRIMARY, uv_top=UV_TEAM, uv_front=UV_GLOW, transform=rot,
        )
    base.children.append(turbine)

    return base


UNITDEF_LUA = f"""return {{
\t{UNIT_ID} = {{
\t\tactivatewhenbuilt = true,
\t\tbuildangle = 4096,
\t\tbuildpic = "{UNIT_ID}.dds",
\t\tbuildtime = 38000,
\t\tcanrepeat = false,
\t\tcollisionvolumeoffsets = "0 36 0",
\t\tcollisionvolumescales = "60 72 60",
\t\tcollisionvolumetype = "CylY",
\t\tenergycost = 45000,
\t\tenergyupkeep = 80,
\t\texplodeas = "largeBuildingExplosionGeneric",
\t\textractsmetal = 0.008,
\t\tfootprintx = 4,
\t\tfootprintz = 4,
\t\thealth = 6500,
\t\tmaxacc = 0,
\t\tmaxdec = 0,
\t\tmaxslope = 30,
\t\tmaxwaterdepth = 20,
\t\tmetalcost = 2400,
\t\tmetalstorage = 2500,
\t\tobjectname = "{UNIT_ID}.s3o",
\t\tonoffable = true,
\t\tscript = "{UNIT_ID}.lua",
\t\tseismicsignature = 0,
\t\tselfdestructas = "largeBuildingExplosionGenericSelfd",
\t\tsightdistance = 320,
\t\tyardmap = "h cbbbbbbc bssssssb bssssssb bssoossb bssoossb bssssssb bssssssb cbbbbbbc",
\t\tcustomparams = {{
\t\t\tcvbuildable = true,
\t\t\tmetal_extractor = 8,
\t\t\tmodel_author = "Within Reason",
\t\t\tremovestop = true,
\t\t\tremovewait = true,
\t\t\tstandardextractor = true,
\t\t\ttechlevel = 3,
\t\t\tunitgroup = "metal",
\t\t}},
\t\tsounds = {{
\t\t\tactivate = "mexon",
\t\t\tcanceldestruct = "cancel2",
\t\t\tdeactivate = "mexoff",
\t\t\tunderattack = "warning1",
\t\t\tworking = "mexworking",
\t\t\tcount = {{
\t\t\t\t[1] = "count6",
\t\t\t\t[2] = "count5",
\t\t\t\t[3] = "count4",
\t\t\t\t[4] = "count3",
\t\t\t\t[5] = "count2",
\t\t\t\t[6] = "count1",
\t\t\t}},
\t\t\tselect = {{
\t\t\t\t[1] = "mexselect",
\t\t\t}},
\t\t}},
\t}},
}}
"""

LUS_LUA = """local base = piece("base")
local derrick = piece("derrick")
local drill = piece("drill")
local turbine = piece("turbine")

local function StartDrilling()
\tSpin(drill, y_axis, math.rad(190), math.rad(55))
\tSpin(turbine, y_axis, math.rad(-135), math.rad(40))
end

local function StopDrilling()
\tStopSpin(drill, y_axis, math.rad(50))
\tStopSpin(turbine, y_axis, math.rad(40))
end

function script.Create()
\tStartDrilling()
end

function script.Activate()
\tStartDrilling()
end

function script.Deactivate()
\tStopDrilling()
end

function script.Killed(recentDamage, maxHealth)
\tExplode(turbine, SFX.EXPLODE_ON_HIT + SFX.NO_HEATCLOUD)
\tExplode(drill, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\tExplode(derrick, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tExplode(base, SFX.SHATTER + SFX.NO_HEATCLOUD)
\treturn 0
end
"""

UNIT_MANIFEST = {
    "id": UNIT_ID,
    "name": "Deep-Core Mantle Extractor",
    "kind": "building",
    "category": "economy",
    "description": "T3 deep-bore metal extractor (2x Moho yield, 2.5k M storage, -80 E/s upkeep)",
    "author": "Within Reason",
    "modes": ["standard"],
    "tags": ["t3", "metal", "mex", "extractor", "economy"],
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
            "key": "extraction_mult",
            "type": "number",
            "label": "Extraction rate multiplier",
            "min": 0.25,
            "max": 4.0,
            "step": 0.05,
            "default": 1.0,
            "effect": {"kind": "unitdef_scale", "fields": ["extractsmetal"]},
        },
    ],
}


def main() -> None:
    root = build_model()
    tex1_name = f"{UNIT_ID}_1.png"
    tex2_name = f"{UNIT_ID}_2.png"
    s3o_path = UNIT_DIR / "objects3d" / f"{UNIT_ID}.s3o"

    write_s3o(s3o_path, root, tex1_name, tex2_name, radius=40.0, height=72.0, mid=(0.0, 34.0, 0.0))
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
