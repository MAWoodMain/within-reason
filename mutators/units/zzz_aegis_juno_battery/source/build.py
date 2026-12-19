#!/usr/bin/env python3
"""
Procedural 3D model, texture atlas, build-icon, and studio preview generator for
`zzz_aegis_juno_battery` ("Aegis-J Counter-Pulse Battery").

Outputs (all inside mutators/units/zzz_aegis_juno_battery/):
  - objects3d/zzz_aegis_juno_battery.s3o
  - unittextures/zzz_aegis_juno_battery_1.png   (Tex1: RGB albedo + A teamcolor mask)
  - unittextures/zzz_aegis_juno_battery_2.png   (Tex2: R glow, G specular/metal, B 0, A 255)
  - unitpics/zzz_aegis_juno_battery.dds         (128x128 uncompressed BGRA build icon)
  - source/preview_sheet.png                    (Multi-angle Blue/Red studio inspection sheet)
"""

from __future__ import annotations

import math
import sys
from pathlib import Path
from typing import Tuple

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
    render_model_card,
    translate_tf,
    validate_s3o,
    write_s3o,
)

UNIT_ID = "zzz_aegis_juno_battery"
UNIT_DIR = Path(__file__).resolve().parents[1]

# T2 BAR Military-EW Palette: cool gunmetal-slate armor, silver-white team panels,
# crisp electric cyan-teal EMP accent glow, dark forged steel weapon housing.
PRIMARY_RGB = (76, 86, 102)      # T2 military composite slate-grey armor
TRIM_RGB = (146, 162, 182)       # Brushed alloy edge bevels
WARNING_RGB = (222, 168, 54)     # Subtle industrial hazard striping
GLOW_RGB = (46, 224, 255)        # High-energy EMP counter-pulse cyan
METAL_RGB = (40, 46, 56)         # Dark gunmetal launcher & mechanical frames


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


def _rot_x_fn(rad: float):
    return lambda p: _rot_x(p, rad)


def _rot_y_fn(rad: float):
    return lambda p: _rot_y(p, rad)


def _rot_z_fn(rad: float):
    return lambda p: _rot_z(p, rad)


def _add_cbox(
    mesh: PieceMesh,
    cx: float,
    cy: float,
    cz: float,
    w: float,
    h: float,
    d: float,
    uv_side=UV_PRIMARY,
    uv_top=None,
    uv_front=None,
    transform=None,
) -> None:
    mesh.add_box(
        cx - w * 0.5, cx + w * 0.5,
        cy - h * 0.5, cy + h * 0.5,
        cz - d * 0.5, cz + d * 0.5,
        uv_side=uv_side,
        uv_top=uv_top,
        uv_front=uv_front,
        transform=transform,
    )


def _add_ctaper(
    mesh: PieceMesh,
    cx: float,
    y_bot: float,
    y_top: float,
    cz: float,
    w0: float,
    d0: float,
    w1: float,
    d1: float,
    uv_side=UV_PRIMARY,
    uv_top=None,
    uv_front=None,
    transform=None,
) -> None:
    mesh.add_tapered_box(
        cx - w0 * 0.5, cx + w0 * 0.5,
        cz - d0 * 0.5, cz + d0 * 0.5,
        y_bot,
        cx - w1 * 0.5, cx + w1 * 0.5,
        cz - d1 * 0.5, cz + d1 * 0.5,
        y_top,
        uv_side=uv_side,
        uv_top=uv_top,
        uv_front=uv_front,
        transform=transform,
    )


def generate_textures(unit_dir: Path) -> Tuple[Path, Path]:
    """Generate 512x512 RGBA tex1 and tex2 matching BAR S3O quadrant UVs."""
    rng = np.random.default_rng(20261219)
    tex1 = Image.new("RGBA", (512, 512), (0, 0, 0, 0))
    tex2 = Image.new("RGBA", (512, 512), (0, 140, 0, 255))
    d1 = ImageDraw.Draw(tex1)
    d2 = ImageDraw.Draw(tex2)

    hi = _shade(PRIMARY_RGB, 34)
    lo = _shade(PRIMARY_RGB, -24)
    deep = _shade(PRIMARY_RGB, -38)

    # --- Q0 [0..255, 0..255]: T2 Reinforced Military Armor Plates (alpha=0, no teamcolor) ---
    d1.rectangle([0, 0, 255, 255], fill=(*PRIMARY_RGB, 0))
    d2.rectangle([0, 0, 255, 255], fill=(0, 138, 0, 255))

    d1.rectangle([8, 8, 247, 247], fill=(*PRIMARY_RGB, 0), outline=(*TRIM_RGB, 0), width=4)
    d2.rectangle([8, 8, 247, 247], outline=(0, 210, 0, 255), width=4)

    d1.rectangle([18, 18, 237, 118], fill=(*_shade(PRIMARY_RGB, 10), 0), outline=(*deep, 0), width=3)
    d1.rectangle([18, 132, 237, 237], fill=(*_shade(PRIMARY_RGB, -6), 0), outline=(*deep, 0), width=3)

    for x in (70, 128, 186):
        d1.line([(x, 20), (x, 116)], fill=(*lo, 0), width=3)
        d1.line([(x + 3, 20), (x + 3, 116)], fill=(*hi, 0), width=2)
        d2.line([(x, 20), (x, 116)], fill=(0, 90, 0, 255), width=3)

    # Subtle industrial hazard accent strip + recessed vent slats in lower plate
    d1.rectangle([28, 142, 227, 154], fill=(*deep, 0))
    for hx in range(28, 224, 24):
        d1.polygon(
            [(hx, 154), (hx + 10, 154), (hx + 16, 142), (hx + 6, 142)],
            fill=(*WARNING_RGB, 0),
        )
    for vy in (168, 186, 204, 220):
        d1.rectangle([34, vy, 221, vy + 8], fill=(*deep, 0))
        d1.line([(34, vy + 9), (221, vy + 9)], fill=(*hi, 0), width=1)
        d2.rectangle([34, vy, 221, vy + 8], fill=(0, 65, 0, 255))

    for cx, cy in [(26, 26), (229, 26), (26, 229), (229, 229)]:
        d1.ellipse([cx - 5, cy - 5, cx + 5, cy + 5], fill=(*TRIM_RGB, 0), outline=(*deep, 0), width=2)
        d2.ellipse([cx - 5, cy - 5, cx + 5, cy + 5], fill=(0, 225, 0, 255))

    # --- Q1 [256..511, 0..255]: Crisp Teamcolor Armor & Identification Chevrons (alpha=220..255) ---
    d1.rectangle([256, 0, 511, 255], fill=(*PRIMARY_RGB, 0))
    d2.rectangle([256, 0, 511, 255], fill=(0, 150, 0, 255))

    d1.rectangle([264, 8, 503, 247], fill=(224, 232, 242, 236), outline=(*deep, 60), width=5)
    d2.rectangle([264, 8, 503, 247], fill=(0, 175, 0, 255), outline=(0, 95, 0, 255), width=5)

    d1.polygon(
        [(288, 212), (332, 212), (384, 128), (332, 44), (288, 44), (340, 128)],
        fill=(248, 250, 255, 255),
    )
    d1.polygon(
        [(356, 212), (400, 212), (452, 128), (400, 44), (356, 44), (408, 128)],
        fill=(230, 238, 248, 245),
    )
    d1.rectangle([272, 16, 495, 32], fill=(*_shade(PRIMARY_RGB, -14), 85))
    d1.rectangle([272, 224, 495, 240], fill=(*_shade(PRIMARY_RGB, -14), 85))
    d1.rectangle([284, 20, 483, 27], fill=(*GLOW_RGB, 0))
    d2.rectangle([284, 20, 483, 27], fill=(210, 195, 0, 255))

    # --- Q2 [0..255, 256..511]: Electric Cyan EMP Capacitor & Sensor Core Glow ---
    dark_glow = _clamp_rgb(GLOW_RGB[0] * 0.24, GLOW_RGB[1] * 0.30, GLOW_RGB[2] * 0.38)
    hot_glow = _mix(GLOW_RGB, (255, 255, 255), 0.62)
    d1.rectangle([0, 256, 255, 511], fill=(*GLOW_RGB, 0))
    d2.rectangle([0, 256, 255, 511], fill=(240, 190, 0, 255))

    for band_y in range(264, 504, 20):
        d1.rectangle([8, band_y, 247, band_y + 10], fill=(*hot_glow, 0))
        d1.rectangle([8, band_y + 10, 247, band_y + 15], fill=(*dark_glow, 0))
        d2.rectangle([8, band_y, 247, band_y + 10], fill=(255, 210, 0, 255))
        d2.rectangle([8, band_y + 10, 247, band_y + 15], fill=(185, 145, 0, 255))

    for rad in (88, 56, 28):
        d1.ellipse(
            [128 - rad, 384 - rad, 128 + rad, 384 + rad],
            outline=(245, 253, 255, 0),
            width=4,
        )
        d2.ellipse(
            [128 - rad, 384 - rad, 128 + rad, 384 + rad],
            outline=(255, 230, 0, 255),
            width=4,
        )

    # --- Q3 [256..511, 256..511]: Dark Gunmetal Tubes, Chassis & Mechanical Frames ---
    m_hi = _shade(METAL_RGB, 34)
    m_lo = _shade(METAL_RGB, -18)
    d1.rectangle([256, 256, 511, 511], fill=(*METAL_RGB, 0))
    d2.rectangle([256, 256, 511, 511], fill=(0, 218, 0, 255))

    for y in range(262, 506, 16):
        d1.rectangle([264, y, 503, y + 6], fill=(*m_hi, 0))
        d1.rectangle([264, y + 6, 503, y + 11], fill=(*m_lo, 0))
        d2.rectangle([264, y, 503, y + 6], fill=(0, 240, 0, 255))
        d2.rectangle([264, y + 6, 503, y + 11], fill=(0, 155, 0, 255))

    for x in (304, 384, 464):
        d1.line([(x, 260), (x, 506)], fill=(*m_lo, 0), width=4)
        d2.line([(x, 260), (x, 506)], fill=(0, 115, 0, 255), width=4)

    arr1 = np.array(tex1, dtype=np.int16)
    noise = rng.integers(-4, 5, size=(512, 512, 1), dtype=np.int16)
    arr1[:, :, :3] = np.clip(arr1[:, :, :3] + noise, 0, 255)
    arr1[:256, :256, 3] = 0
    arr1[256:, :, 3] = 0
    tex1 = Image.fromarray(arr1.astype(np.uint8), "RGBA")

    tex_dir = unit_dir / "unittextures"
    tex_dir.mkdir(parents=True, exist_ok=True)
    t1_path = tex_dir / f"{UNIT_ID}_1.png"
    t2_path = tex_dir / f"{UNIT_ID}_2.png"
    tex1.save(t1_path)
    tex2.save(t2_path)
    return t1_path, t2_path


def build_model() -> PieceMesh:
    """
    Build the Aegis-J Counter-Pulse Battery 3D hierarchy (3x3 footprint = 48x48 elmos).

    Hierarchy:
      base
       ├── turret             (slews Y toward incoming Juno)
       │    └── rack          (pitches X to launch elevation)
       │         ├── tube1..4 (recoiling missile canisters)
       │         └── flare1..4(muzzle emitter points)
       ├── radar_mast         (offset sensor tower at rear-right)
       │    └── radar_dish    (continuously spinning phased-array dish)
       └── beacon             (pulsing EMP status emitter on left capacitor bank)
    """
    base = PieceMesh("base", offset=(0.0, 0.0, 0.0))

    # 1. Heavy Octagonal Armored Foundation Plinth (fits cleanly within 48x48 elmo 3x3 yard)
    base.add_prism(
        sides=8, r_bot=23.2, r_top=20.6, y_bot=0.0, y_top=5.6,
        uv_side=UV_METAL, uv_cap=UV_PRIMARY, phase=math.pi / 8.0,
    )
    base.add_prism(
        sides=8, r_bot=19.8, r_top=17.4, y_bot=5.4, y_top=9.0,
        uv_side=UV_PRIMARY, uv_cap=UV_PRIMARY, phase=math.pi / 8.0,
    )

    # 2. Four Heavy Corner Armored Buttress Stabilizer Legs (diagonal X-brace silhouette)
    for deg in (45, 135, 225, 315):
        tf = _rot_y_fn(math.radians(deg))
        _add_ctaper(
            base, cx=0.0, y_bot=0.0, y_top=6.4, cz=19.8,
            w0=8.4, d0=9.4, w1=5.6, d1=6.2,
            uv_side=UV_PRIMARY, uv_top=UV_PRIMARY, transform=tf,
        )
        _add_cbox(
            base, cx=0.0, cy=1.4, cz=23.0, w=6.4, h=2.8, d=3.6,
            uv_side=UV_METAL, transform=tf,
        )
        _add_ctaper(
            base, cx=0.0, y_bot=4.8, y_top=9.0, cz=17.4,
            w0=5.8, d0=4.2, w1=4.4, d1=2.6,
            uv_side=UV_TEAM, uv_top=UV_TEAM, transform=tf,
        )

    # 3. Four Cardinal Armored Skirt Panels & Glowing Status Strips
    for deg in (0, 90, 180, 270):
        tf = _rot_y_fn(math.radians(deg))
        _add_ctaper(
            base, cx=0.0, y_bot=2.6, y_top=7.8, cz=18.8,
            w0=10.6, d0=4.2, w1=9.0, d1=3.0,
            uv_side=UV_METAL, uv_top=UV_PRIMARY, transform=tf,
        )
        _add_cbox(
            base, cx=0.0, cy=6.2, cz=20.4, w=6.8, h=1.1, d=0.9,
            uv_side=UV_GLOW, uv_front=UV_GLOW, transform=tf,
        )

    # 4. Central Turret Collar & Illuminated Slewing Ring
    base.add_prism(
        sides=12, r_bot=14.6, r_top=13.2, y_bot=8.8, y_top=11.6,
        uv_side=UV_METAL, uv_cap=UV_METAL,
    )
    base.add_ring(
        segments=16, major_r=12.6, minor_rx=0.9, minor_ry=0.65,
        center=(0.0, 11.4, 0.0),
        uv_outer=UV_GLOW, uv_inner=UV_GLOW, uv_cap=UV_GLOW,
    )

    # 5. Offset Left EMP Chaff Capacitor Bank (distinctive asymmetric EW silhouette)
    _add_cbox(base, cx=-15.2, cy=10.0, cz=-10.2, w=7.2, h=8.0, d=9.2, uv_side=UV_PRIMARY, uv_top=UV_TEAM)
    _add_cbox(base, cx=-15.2, cy=14.6, cz=-10.2, w=5.8, h=1.4, d=7.4, uv_side=UV_TEAM)
    for dz in (-2.7, 2.7):
        base.add_prism(
            sides=10, r_bot=1.45, r_top=1.35, y_bot=15.0, y_top=19.4,
            center=(-15.2, 0.0, -10.2 + dz),
            uv_side=UV_GLOW, uv_cap=UV_METAL,
        )
        base.add_ring(
            segments=10, major_r=1.72, minor_rx=0.32, minor_ry=0.32,
            center=(-15.2, 17.2, -10.2 + dz),
            uv_outer=UV_METAL, uv_inner=UV_METAL, uv_cap=UV_METAL,
        )
    # Central insulated emitter pedestal supporting the beacon crystal
    base.add_prism(
        sides=8, r_bot=1.35, r_top=1.05, y_bot=15.0, y_top=20.2,
        center=(-15.2, 0.0, -10.2),
        uv_side=UV_METAL, uv_cap=UV_METAL,
    )

    # --- BEACON PIECE (glowing capacitor status emitter on left bank) ---
    beacon = PieceMesh("beacon", offset=(-15.2, 22.4, -10.2))
    beacon.add_octahedron(radius=1.55, half_height=1.95, center=(0.0, 0.0, 0.0), uv_rect=UV_GLOW)
    beacon.add_ring(
        segments=12, major_r=1.95, minor_rx=0.32, minor_ry=0.28,
        center=(0.0, -1.6, 0.0),
        uv_outer=UV_METAL, uv_inner=UV_METAL, uv_cap=UV_METAL,
    )
    base.children.append(beacon)

    # --- RADAR MAST & SPINNING PHASED-ARRAY TRACKING DISH (rear-right armored tower) ---
    radar_mast = PieceMesh("radar_mast", offset=(14.4, 8.8, -12.4))
    _add_ctaper(
        radar_mast, cx=0.0, y_bot=0.0, y_top=13.2, cz=0.0,
        w0=6.4, d0=6.4, w1=4.2, d1=4.2,
        uv_side=UV_PRIMARY, uv_top=UV_METAL,
    )
    _add_cbox(radar_mast, cx=0.0, cy=7.6, cz=2.5, w=3.2, h=6.4, d=1.2, uv_side=UV_TEAM)
    radar_mast.add_prism(
        sides=10, r_bot=2.2, r_top=1.7, y_bot=13.0, y_top=18.2,
        uv_side=UV_METAL, uv_cap=UV_METAL,
    )
    radar_mast.add_ring(
        segments=12, major_r=2.1, minor_rx=0.42, minor_ry=0.42,
        center=(0.0, 16.8, 0.0),
        uv_outer=UV_GLOW, uv_inner=UV_GLOW, uv_cap=UV_GLOW,
    )

    radar_dish = PieceMesh("radar_dish", offset=(0.0, 18.8, 0.0))
    _add_cbox(radar_dish, cx=0.0, cy=0.6, cz=-0.4, w=3.2, h=2.8, d=3.2, uv_side=UV_METAL)
    dish_tilt = _rot_x_fn(math.radians(-16.0))
    _add_ctaper(
        radar_dish, cx=0.0, y_bot=0.8, y_top=6.6, cz=0.8,
        w0=14.2, d0=1.8, w1=10.8, d1=1.4,
        uv_side=UV_TEAM, uv_top=UV_TEAM, uv_front=UV_METAL, transform=dish_tilt,
    )
    _add_cbox(
        radar_dish, cx=0.0, cy=3.7, cz=1.75, w=11.0, h=3.8, d=0.7,
        uv_side=UV_METAL, transform=dish_tilt,
    )
    _add_cbox(
        radar_dish, cx=0.0, cy=3.7, cz=2.15, w=8.8, h=1.4, d=0.45,
        uv_side=UV_GLOW, uv_front=UV_GLOW, transform=dish_tilt,
    )
    # Forward-pointing phased-array feed horn
    radar_dish.add_cone(
        sides=8, r_bot=1.05, y_bot=1.8, y_top=4.6,
        center=(0.0, 3.7, 0.0), axis="z",
        uv_side=UV_GLOW, uv_cap=UV_METAL,
        transform=dish_tilt,
    )
    for sx in (-6.8, 6.8):
        _add_cbox(
            radar_dish, cx=sx, cy=3.7, cz=1.35, w=0.9, h=4.8, d=2.2,
            uv_side=UV_PRIMARY, transform=dish_tilt,
        )
    radar_mast.children.append(radar_dish)
    base.children.append(radar_mast)

    # --- TURRET PIECE (central slewing armored carriage) ---
    turret = PieceMesh("turret", offset=(0.0, 11.6, 1.0))
    turret.add_prism(
        sides=8, r_bot=11.4, r_top=10.0, y_bot=0.0, y_top=5.8,
        uv_side=UV_PRIMARY, uv_cap=UV_PRIMARY, phase=math.pi / 8.0,
    )
    for sx in (-9.4, 9.4):
        _add_ctaper(
            turret, cx=sx, y_bot=2.0, y_top=12.4, cz=-0.6,
            w0=3.6, d0=11.2, w1=2.8, d1=7.6,
            uv_side=UV_PRIMARY, uv_top=UV_PRIMARY,
        )
        _add_ctaper(
            turret, cx=sx + (1.5 if sx > 0 else -1.5), y_bot=3.2, y_top=10.8, cz=-0.6,
            w0=1.2, d0=8.6, w1=0.9, d1=6.2,
            uv_side=UV_TEAM, uv_top=UV_TEAM,
        )
        turret.add_prism(
            sides=10, r_bot=2.5, r_top=2.1, y_bot=-1.2, y_top=1.2,
            center=(0.0, 9.6, -0.4), axis="x",
            uv_side=UV_METAL, uv_cap=UV_METAL,
            transform=translate_tf(sx + (1.4 if sx > 0 else -1.4), 0.0, 0.0),
        )
    # Rear counterweight bustle with cyan heat-sink vents
    _add_cbox(turret, cx=0.0, cy=5.4, cz=-9.2, w=12.4, h=5.6, d=5.2, uv_side=UV_METAL, uv_top=UV_PRIMARY)
    _add_cbox(turret, cx=0.0, cy=6.6, cz=-11.9, w=9.2, h=2.2, d=0.8, uv_side=UV_GLOW)

    # --- RACK PIECE (2x2 Quad-Cell Counter-Pulse Launcher Pod, pivots on X) ---
    # Built pitched upward 38 degrees (+Z forward, +Y up) so the idle silhouette
    # reads immediately as an angled anti-missile launcher battery!
    rack = PieceMesh("rack", offset=(0.0, 9.8, -0.4))
    rest_tilt = _rot_x_fn(math.radians(-38.0))

    _add_cbox(
        rack, cx=0.0, cy=1.6, cz=0.6, w=15.6, h=13.4, d=19.8,
        uv_side=UV_PRIMARY, uv_top=UV_TEAM, uv_front=UV_METAL, transform=rest_tilt,
    )
    _add_ctaper(
        rack, cx=0.0, y_bot=8.2, y_top=11.0, cz=0.0,
        w0=14.6, d0=17.4, w1=11.2, d1=13.2,
        uv_side=UV_TEAM, uv_top=UV_TEAM, transform=rest_tilt,
    )
    for sx in (-8.1, 8.1):
        _add_cbox(
            rack, cx=sx, cy=1.6, cz=0.6, w=1.0, h=9.6, d=16.8,
            uv_side=UV_METAL, transform=rest_tilt,
        )
        _add_cbox(
            rack, cx=sx + (0.45 if sx > 0 else -0.45), cy=3.4, cz=1.4, w=0.45, h=1.8, d=12.4,
            uv_side=UV_GLOW, transform=rest_tilt,
        )
    # Rear blast exhaust shroud
    _add_cbox(
        rack, cx=0.0, cy=1.6, cz=-9.8, w=13.2, h=10.6, d=2.2,
        uv_side=UV_METAL, transform=rest_tilt,
    )

    # Four individual armored launch tubes (2x2 grid) + nose cones + flare emitters
    tube_coords = [
        ("tube1", "flare1", -3.8, 4.6),
        ("tube2", "flare2", 3.8, 4.6),
        ("tube3", "flare3", -3.8, -1.4),
        ("tube4", "flare4", 3.8, -1.4),
    ]
    for tube_name, flare_name, tx, ty in tube_coords:
        tube = PieceMesh(tube_name, offset=(0.0, 0.0, 0.0))
        _add_cbox(
            tube, cx=tx, cy=ty, cz=10.4, w=5.8, h=5.2, d=3.6,
            uv_side=UV_METAL, uv_front=UV_METAL, transform=rest_tilt,
        )
        _add_cbox(
            tube, cx=tx, cy=ty, cz=12.15, w=4.4, h=3.8, d=0.55,
            uv_side=UV_GLOW, uv_front=UV_GLOW, transform=rest_tilt,
        )
        # Sleek counter-pulse missile nosecone seated inside each launch cell
        tube.add_cone(
            sides=10, r_bot=1.55, y_bot=10.6, y_top=15.0,
            center=(tx, ty, 0.0), axis="z",
            uv_side=UV_TEAM, uv_cap=UV_GLOW,
            transform=rest_tilt,
        )
        rack.children.append(tube)

        fx, fy, fz = rest_tilt((tx, ty, 13.6))
        flare = PieceMesh(flare_name, offset=(fx, fy, fz))
        flare.add_octahedron(radius=0.18, half_height=0.18, uv_rect=UV_GLOW)
        rack.children.append(flare)

    turret.children.append(rack)
    base.children.append(turret)
    return base


def render_preview_sheet(root: PieceMesh, t1_path: Path, t2_path: Path, out_path: Path) -> None:
    """Render a multi-angle studio inspection sheet (Blue/Red hero + rear-3/4 + top-down)."""
    card_hero = render_model_card(
        root, t1_path, t2_path,
        accent_rgb=GLOW_RGB,
        title="Aegis-J Counter-Pulse Battery (Hero Blue / Red)",
        subtitle="T2 Anti-Juno Stockpile Interceptor · 3x3 Footprint · 1400 Elmo Coverage",
        size=(760, 420),
        yaw_deg=-36.0,
        pitch_deg=24.0,
        dual_team=True,
    )
    card_rear = render_model_card(
        root, t1_path, t2_path,
        accent_rgb=GLOW_RGB,
        title="Rear 3/4 Angle (Radar & Capacitor Array)",
        subtitle="Phased-array dish + left dielectric bank + blast vents",
        size=(380, 340),
        yaw_deg=142.0,
        pitch_deg=22.0,
        dual_team=False,
    )
    card_top = render_model_card(
        root, t1_path, t2_path,
        accent_rgb=GLOW_RGB,
        title="RTS Top-Down Silhouette",
        subtitle="Readability check at typical BAR zoom",
        size=(380, 340),
        yaw_deg=-18.0,
        pitch_deg=62.0,
        dual_team=False,
    )

    sheet = Image.new("RGB", (780, 790), (8, 11, 17))
    sheet.paste(card_hero, (10, 10))
    sheet.paste(card_rear, (10, 440))
    sheet.paste(card_top, (390, 440))
    out_path.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(out_path)


def main() -> None:
    print(f"[build] Generating 3D assets for {UNIT_ID} ...")
    t1_path, t2_path = generate_textures(UNIT_DIR)
    root = build_model()

    s3o_path = UNIT_DIR / "objects3d" / f"{UNIT_ID}.s3o"
    s3o_path.parent.mkdir(parents=True, exist_ok=True)
    write_s3o(
        s3o_path,
        root,
        tex1_name=t1_path.name,
        tex2_name=t2_path.name,
        radius=30.0,
        height=40.0,
        mid=(0.0, 17.0, 0.0),
    )
    meta = validate_s3o(s3o_path)
    print(f"[build] Validated {s3o_path.name}: {meta}")

    pic_path = render_build_icon_dds(
        unit_id=UNIT_ID,
        root=root,
        accent_rgb=GLOW_RGB,
        tex1_path=t1_path,
        tex2_path=t2_path,
        pack_dir=UNIT_DIR,
        badge="T2",
    )
    print(f"[build] Wrote build icon: {pic_path}")

    preview_path = UNIT_DIR / "source" / "preview_sheet.png"
    render_preview_sheet(root, t1_path, t2_path, preview_path)
    print(f"[build] Wrote studio preview sheet: {preview_path}")


if __name__ == "__main__":
    main()
