#!/usr/bin/env python3
"""
Procedural asset generator for `zzz_eco_t3_resource_vault` ("Hyper-Capacitor Reserve").

Generates:
  - objects3d/zzz_eco_t3_resource_vault.s3o
  - unittextures/zzz_eco_t3_resource_vault_1.png
  - unittextures/zzz_eco_t3_resource_vault_2.png
  - unitpics/zzz_eco_t3_resource_vault.dds
  - units/zzz_eco_t3_resource_vault.lua
  - scripts/zzz_eco_t3_resource_vault.lua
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

UNIT_ID = "zzz_eco_t3_resource_vault"

RGB = Tuple[int, int, int]
PRIMARY_RGB: RGB = (70, 78, 88)       # Fortified slate-gray
TEAM_TRIM_RGB: RGB = (158, 174, 196)  # Crisp team-banded plates
GLOW_RGB: RGB = (72, 232, 164)        # Emerald-gold capacitor glow
METAL_RGB: RGB = (40, 44, 52)         # Heavy gunmetal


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
    """Generate crisp 512x512 RGBA armored-vault tex1 (diffuse+teamcolor) and tex2 (glow+spec)."""
    rng = np.random.default_rng(3404)
    tex1 = Image.new("RGBA", (512, 512), (0, 0, 0, 0))
    tex2 = Image.new("RGBA", (512, 512), (0, 140, 0, 255))
    d1 = ImageDraw.Draw(tex1)
    d2 = ImageDraw.Draw(tex2)

    # Q0 [0..255, 0..255]: Fortified bunker-vault composite armor (alpha=0)
    hi = _shade(PRIMARY_RGB, 30)
    lo = _shade(PRIMARY_RGB, -22)
    deep = _shade(PRIMARY_RGB, -38)
    d1.rectangle([0, 0, 255, 255], fill=(*PRIMARY_RGB, 0))
    d2.rectangle([0, 0, 255, 255], fill=(0, 148, 0, 255))

    # Thick reinforced bunker-vault blocks & blast-door ribs
    for row in range(2):
        for col in range(2):
            x0 = 8 + col * 124
            y0 = 8 + row * 124
            x1 = x0 + 116
            y1 = y0 + 116
            d1.rectangle([x0, y0, x1, y1], fill=(*_shade(PRIMARY_RGB, 5), 0), outline=(*deep, 0), width=4)
            d1.rectangle([x0 + 12, y0 + 12, x1 - 12, y1 - 12], fill=(*_shade(PRIMARY_RGB, -4), 0), outline=(*hi, 0), width=2)
            d2.rectangle([x0, y0, x1, y1], fill=(0, 158, 0, 255), outline=(0, 75, 0, 255), width=4)
            # Corner locking lugs
            for rx, ry in [(x0 + 10, y0 + 10), (x1 - 10, y0 + 10), (x0 + 10, y1 - 10), (x1 - 10, y1 - 10)]:
                d1.rectangle([rx - 4, ry - 4, rx + 4, ry + 4], fill=(*TEAM_TRIM_RGB, 0), outline=(*deep, 0))
                d2.rectangle([rx - 4, ry - 4, rx + 4, ry + 4], fill=(0, 220, 0, 255))
            # Armored charge-level indicator slit
            d1.rectangle([x0 + 26, y0 + 52, x1 - 26, y0 + 62], fill=(*_mix(PRIMARY_RGB, GLOW_RGB, 0.6), 0))
            d2.rectangle([x0 + 26, y0 + 52, x1 - 26, y0 + 62], fill=(150, 185, 0, 255))

    # Q1 [256..511, 0..255]: Crisp team-banded fortress plates (high alpha 220..255)
    d1.rectangle([256, 0, 511, 255], fill=(*PRIMARY_RGB, 0))
    d2.rectangle([256, 0, 511, 255], fill=(0, 165, 0, 255))
    d1.rectangle([264, 8, 503, 247], fill=(226, 232, 240, 242), outline=(*deep, 220), width=4)
    d2.rectangle([264, 8, 503, 247], fill=(0, 188, 0, 255), outline=(0, 92, 0, 255), width=4)
    # Crisp horizontal team bands + armored diamond emblem
    d1.rectangle([274, 24, 493, 48], fill=(248, 250, 255, 255))
    d1.rectangle([274, 208, 493, 232], fill=(248, 250, 255, 255))
    d1.polygon([(384, 68), (446, 128), (384, 188), (322, 128)], fill=(*_mix((226, 232, 240), TEAM_TRIM_RGB, 0.35), 248), outline=(*lo, 225), width=4)
    d2.rectangle([274, 24, 493, 48], fill=(0, 228, 0, 255))

    # Q2 [0..255, 256..511]: Emerald-gold supercapacitor coil glow (alpha=0, high tex2.R)
    gold_tint: RGB = (232, 224, 108)
    dark_glow = _clamp((GLOW_RGB[0] * 0.28, GLOW_RGB[1] * 0.34, GLOW_RGB[2] * 0.28))
    hot_glow = _mix(GLOW_RGB, gold_tint, 0.42)
    bright_core = _mix(hot_glow, (255, 255, 242), 0.52)
    d1.rectangle([0, 256, 255, 511], fill=(*GLOW_RGB, 0))
    d2.rectangle([0, 256, 255, 511], fill=(240, 190, 0, 255))
    for band_y in range(262, 506, 22):
        d1.rectangle([6, band_y, 249, band_y + 10], fill=(*bright_core, 0))
        d1.rectangle([6, band_y + 10, 249, band_y + 16], fill=(*hot_glow, 0))
        d1.rectangle([6, band_y + 16, 249, band_y + 20], fill=(*dark_glow, 0))
        d2.rectangle([6, band_y, 249, band_y + 10], fill=(255, 215, 0, 255))
        d2.rectangle([6, band_y + 10, 249, band_y + 16], fill=(230, 185, 0, 255))
        d2.rectangle([6, band_y + 16, 249, band_y + 20], fill=(155, 130, 0, 255))
    # High-voltage vertical capacitor busbar tracks
    for bx in (64, 192):
        d1.rectangle([bx - 4, 260, bx + 4, 507], fill=(*bright_core, 0))
        d2.rectangle([bx - 4, 260, bx + 4, 507], fill=(255, 225, 0, 255))

    # Q3 [256..511, 256..511]: Heavy gunmetal silo & bulkhead steel (alpha=0, high spec)
    m_hi = _shade(METAL_RGB, 34)
    m_lo = _shade(METAL_RGB, -16)
    d1.rectangle([256, 256, 511, 511], fill=(*METAL_RGB, 0))
    d2.rectangle([256, 256, 511, 511], fill=(0, 222, 0, 255))
    for y in range(260, 508, 16):
        d1.rectangle([262, y, 505, y + 7], fill=(*m_hi, 0))
        d1.rectangle([262, y + 7, 505, y + 11], fill=(*m_lo, 0))
        d2.rectangle([262, y, 505, y + 7], fill=(0, 242, 0, 255))
        d2.rectangle([262, y + 7, 505, y + 11], fill=(0, 148, 0, 255))
    for x in (312, 384, 456):
        d1.line([(x, 260), (x, 506)], fill=(*m_lo, 0), width=5)
        d2.line([(x, 260), (x, 506)], fill=(0, 110, 0, 255), width=5)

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
    """Construct fortified 6x6 Hyper-Capacitor Reserve bunker-vault (height ~58 elmos)."""
    base = PieceMesh("base", offset=(0.0, 0.0, 0.0))

    # --- 1. Sloped heavy fortress base deck ---
    base.add_tapered_box(
        x0_bot=-44.5, x1_bot=44.5, z0_bot=-44.5, z1_bot=44.5, y_bot=0.0,
        x0_top=-39.5, x1_top=39.5, z0_top=-39.5, z1_top=39.5, y_top=12.0,
        uv_side=UV_PRIMARY, uv_top=UV_METAL, uv_front=UV_PRIMARY,
    )

    # --- 2. Four heavy sloped corner armor bastions ---
    for sx in (-1.0, 1.0):
        for sz in (-1.0, 1.0):
            cx, cz = sx * 34.0, sz * 34.0
            base.add_tapered_box(
                x0_bot=cx - 10.5, x1_bot=cx + 10.5, z0_bot=cz - 10.5, z1_bot=cz + 10.5, y_bot=0.0,
                x0_top=cx - 7.5, x1_top=cx + 7.5, z0_top=cz - 7.5, z1_top=cz + 7.5, y_top=24.0,
                uv_side=UV_PRIMARY, uv_top=UV_TEAM, uv_front=UV_TEAM,
            )
            # Outer buttress rib on each corner bastion
            bx = cx + sx * 8.5
            bz = cz + sz * 8.5
            base.add_tapered_box(
                x0_bot=bx - 3.5, x1_bot=bx + 3.5, z0_bot=bz - 3.5, z1_bot=bz + 3.5, y_bot=0.0,
                x0_top=bx - 2.2, x1_top=bx + 2.2, z0_top=bz - 2.2, z1_top=bz + 2.2, y_top=18.0,
                uv_side=UV_METAL, uv_top=UV_METAL, uv_front=UV_METAL,
            )

    # --- 3. Cardinal armored blast walls & recessed central capacitor bay ---
    for i in range(4):
        ang = math.radians(i * 90.0)
        rot = lambda p, a=ang: _rot_y(p, a)
        # Sloped blast bulkhead wall
        base.add_tapered_box(
            x0_bot=33.0, x1_bot=42.5, z0_bot=-16.0, z1_bot=16.0, y_bot=6.0,
            x0_top=30.0, x1_top=38.0, z0_top=-13.0, z1_top=13.0, y_top=22.0,
            uv_side=UV_PRIMARY, uv_top=UV_TEAM, uv_front=UV_PRIMARY, transform=rot,
        )
        # Glowing emerald-gold status bar recessed into blast wall
        base.add_box(38.2, 40.5, 11.5, 16.0, -9.5, 9.5, uv_side=UV_GLOW, uv_top=UV_GLOW, uv_front=UV_GLOW, transform=rot)

    # Central armored supercapacitor cradle deck
    base.add_tapered_box(
        x0_bot=-21.5, x1_bot=21.5, z0_bot=-15.5, z1_bot=15.5, y_bot=12.0,
        x0_top=-19.0, x1_top=19.0, z0_top=-13.0, z1_top=13.0, y_top=17.0,
        uv_side=UV_METAL, uv_top=UV_METAL, uv_front=UV_TEAM,
    )

    # --- 4. Four armored cylindrical liquid-metal containment silos (`silos`) ---
    silos = PieceMesh("silos", offset=(0.0, 12.0, 0.0))
    silo_coords = [(-22.5, -22.5), (22.5, -22.5), (22.5, 22.5), (-22.5, 22.5)]
    for sx, sz in silo_coords:
        # Main armored pressure vessel
        silos.add_prism(12, r_bot=12.2, r_top=11.8, y_bot=0.0, y_top=24.0, center=(sx, 0.0, sz), uv_side=UV_PRIMARY, uv_cap=UV_METAL)
        # Heavy reinforcing gunmetal belly bands
        silos.add_ring(12, major_r=12.3, minor_rx=1.8, minor_ry=2.6, center=(sx, 7.5, sz), uv_outer=UV_METAL, uv_inner=UV_METAL, uv_cap=UV_METAL)
        silos.add_ring(12, major_r=12.1, minor_rx=1.8, minor_ry=2.6, center=(sx, 16.5, sz), uv_outer=UV_METAL, uv_inner=UV_METAL, uv_cap=UV_METAL)
        # Armored team-banded domed pressure cap (top local y=30 -> world y=42)
        silos.add_dome(radius=11.8, height=6.5, center=(sx, 24.0, sz), lat_segs=4, lon_segs=12, uv_rect=UV_TEAM)
        silos.add_prism(8, r_bot=3.8, r_top=3.0, y_bot=29.0, y_top=32.5, center=(sx, 0.0, sz), uv_side=UV_METAL, uv_cap=UV_GLOW)
        # Vertical pressure gauge sight slit facing outward
        ang_out = math.atan2(sz, sx)
        gx = sx + math.cos(ang_out) * 12.0
        gz = sz + math.sin(ang_out) * 12.0
        silos.add_prism(6, r_bot=1.5, r_top=1.5, y_bot=4.5, y_top=21.0, center=(gx, 0.0, gz), uv_side=UV_GLOW, uv_cap=UV_GLOW)

    # Overhead cross-manifold liquid-metal transfer pipes connecting the 4 silos
    for i in range(4):
        x0, z0 = silo_coords[i]
        x1, z1 = silo_coords[(i + 1) % 4]
        silos.add_limb((x0, 21.5, z0), (x1, 21.5, z1), r0=2.4, r1=2.4, sides=6, uv_side=UV_METAL, uv_cap=UV_TEAM)
    base.children.append(silos)

    # --- 5. Twin glowing emerald-gold supercapacitor coils (`coils`) ---
    coils = PieceMesh("coils", offset=(0.0, 14.0, 0.0))
    for cx in (-9.5, 9.5):
        # Central glowing capacitor core cylinder
        coils.add_prism(12, r_bot=5.6, r_top=5.4, y_bot=2.0, y_top=27.0, center=(cx, 0.0, 0.0), uv_side=UV_GLOW, uv_cap=UV_GLOW)
        # 5 stacked heavy dielectric insulator fin rings
        for k in range(5):
            ry = 5.5 + k * 4.6
            coils.add_ring(
                12, major_r=7.6, minor_rx=3.2, minor_ry=1.9, center=(cx, ry, 0.0),
                uv_outer=UV_METAL if k % 2 == 0 else UV_TEAM, uv_inner=UV_GLOW, uv_cap=UV_PRIMARY,
            )
        # High-voltage collector dome cap
        coils.add_dome(radius=6.2, height=4.5, center=(cx, 27.0, 0.0), lat_segs=4, lon_segs=10, uv_rect=UV_TEAM)
        coils.add_prism(8, r_bot=2.8, r_top=2.2, y_bot=30.0, y_top=32.5, center=(cx, 0.0, 0.0), uv_side=UV_GLOW, uv_cap=UV_GLOW)

    # High-voltage plasma busbars & armored bridge arch uniting the twin coils
    coils.add_box(-9.5, 9.5, 13.0, 16.0, -2.0, 2.0, uv_side=UV_GLOW, uv_top=UV_GLOW, uv_front=UV_GLOW)
    coils.add_box(-9.5, 9.5, 25.0, 29.0, -3.2, 3.2, uv_side=UV_PRIMARY, uv_top=UV_TEAM, uv_front=UV_METAL)
    # Central beacon pedestal bridge at local y=28..31 (world y=42..45)
    coils.add_prism(8, r_bot=6.8, r_top=5.8, y_bot=27.5, y_top=31.0, center=(0.0, 0.0, 0.0), uv_side=UV_METAL, uv_cap=UV_PRIMARY)
    base.children.append(coils)

    # --- 6. Slowly rotating top status beacon ring (`beacon`, top y = 44 + 14 = 58) ---
    beacon = PieceMesh("beacon", offset=(0.0, 44.0, 0.0))
    beacon.add_prism(8, r_bot=5.2, r_top=3.6, y_bot=0.0, y_top=6.5, uv_side=UV_METAL, uv_cap=UV_TEAM)
    # Faceted glowing emerald-gold reserve telemetry crystal (apex at y=14 -> world y=58)
    beacon.add_octahedron(radius=4.2, half_height=4.2, center=(0.0, 9.8, 0.0), uv_rect=UV_GLOW)
    # Outer rotating status telemetry ring
    beacon.add_ring(12, major_r=17.0, minor_rx=3.4, minor_ry=3.6, center=(0.0, 4.5, 0.0), uv_outer=UV_TEAM, uv_inner=UV_GLOW, uv_cap=UV_PRIMARY)
    # 4 radial sensor struts with glowing corner status pips
    for i in range(4):
        ang = math.radians(i * 90.0 + 45.0)
        rot = lambda p, a=ang: _rot_y(p, a)
        beacon.add_box(4.2, 16.5, 3.2, 5.8, -1.3, 1.3, uv_side=UV_METAL, uv_top=UV_PRIMARY, transform=rot)
        beacon.add_prism(6, r_bot=2.2, r_top=1.6, y_bot=4.0, y_top=8.5, center=(17.0, 0.0, 0.0), uv_side=UV_GLOW, uv_cap=UV_GLOW, transform=rot)
    base.children.append(beacon)

    return base


UNITDEF_LUA = f"""return {{
\t{UNIT_ID} = {{
\t\tbuildangle = 4096,
\t\tbuildpic = "{UNIT_ID}.dds",
\t\tbuildtime = 105000,
\t\tcanrepeat = false,
\t\tcollisionvolumeoffsets = "0 29 0",
\t\tcollisionvolumescales = "88 58 88",
\t\tcollisionvolumetype = "Box",
\t\tenergycost = 68000,
\t\tenergystorage = 250000,
\t\texplodeas = "advenergystorage",
\t\tfootprintx = 6,
\t\tfootprintz = 6,
\t\thealth = 28000,
\t\tmaxacc = 0,
\t\tmaxdec = 0,
\t\tmaxslope = 15,
\t\tmaxwaterdepth = 0,
\t\tmetalcost = 4600,
\t\tmetalstorage = 50000,
\t\tobjectname = "{UNIT_ID}.s3o",
\t\tscript = "{UNIT_ID}.lua",
\t\tseismicsignature = 0,
\t\tselfdestructas = "advenergystorageSelfd",
\t\tsightdistance = 260,
\t\tyardmap = "oooooo oooooo oooooo oooooo oooooo oooooo",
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
\t\t\t\t[1] = "storngy1",
\t\t\t}},
\t\t}},
\t}},
}}
"""

LUS_LUA = """local base = piece("base")
local silos = piece("silos")
local coils = piece("coils")
local beacon = piece("beacon")

function script.Create()
\tSpin(beacon, y_axis, math.rad(28))
end

function script.Killed(recentDamage, maxHealth)
\tExplode(beacon, SFX.EXPLODE_ON_HIT + SFX.NO_HEATCLOUD)
\tExplode(coils, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\tExplode(silos, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tExplode(base, SFX.SHATTER + SFX.NO_HEATCLOUD)
\treturn 0
end
"""

UNIT_MANIFEST = {
    "id": UNIT_ID,
    "name": "Hyper-Capacitor Reserve",
    "kind": "building",
    "category": "economy",
    "description": "T3 armored dual resource reserve (250k E + 50k M storage, high armor)",
    "author": "Within Reason",
    "modes": ["standard"],
    "tags": ["t3", "storage", "vault", "energy", "metal", "economy"],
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
            "key": "storage_mult",
            "type": "number",
            "label": "Storage capacity multiplier",
            "min": 0.25,
            "max": 4.0,
            "step": 0.05,
            "default": 1.0,
            "effect": {"kind": "unitdef_scale", "fields": ["energystorage", "metalstorage"]},
        },
    ],
}


def main() -> None:
    root = build_model()
    tex1_name = f"{UNIT_ID}_1.png"
    tex2_name = f"{UNIT_ID}_2.png"
    s3o_path = UNIT_DIR / "objects3d" / f"{UNIT_ID}.s3o"

    write_s3o(s3o_path, root, tex1_name, tex2_name, radius=54.0, height=58.0, mid=(0.0, 28.0, 0.0))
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
