#!/usr/bin/env python3
"""
Generator & verifier for Within Reason's BAR MOBA ("Summoner's Rift") lane minions
and allied Rift Herald Siege Ram.

Builds 5 team-colored units under `mutators/moba-rift/`:
  1. `zzz_moba_minion_melee`  - Melee Minion
  2. `zzz_moba_minion_caster` - Caster Minion
  3. `zzz_moba_minion_cannon` - Siege Cannon Minion
  4. `zzz_moba_minion_super`  - Super Minion
  5. `zzz_moba_herald_ram`    - Rift Herald Siege Ram

Usage:
  python3 scripts/moba_assets/build_minions.py
"""

from __future__ import annotations

import math
import re
import struct
import sys
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

import numpy as np
from PIL import Image

ROOT_DIR = Path(__file__).resolve().parent.parent.parent
DEFAULT_PACK_DIR = ROOT_DIR / "mutators" / "moba-rift"
DEFAULT_SHOWCASE_OUT = Path(
    ROOT_DIR / "tmp_moba_previews" / "showcase_minions.png"
)

if __package__ in (None, ""):
    sys.path.insert(0, str(ROOT_DIR))
    from scripts.moba_assets.s3o_lib import (  # type: ignore
        UV_GLOW,
        UV_METAL,
        UV_PRIMARY,
        UV_TEAM,
        PieceMesh,
        TransformFn,
        Vec3,
        _rot_x,
        _rot_y,
        _rot_z,
        compose_tf,
        render_model_card,
        render_showcase_sheet,
        translate_tf,
        write_unit_bundle,
    )
else:
    from .s3o_lib import (
        UV_GLOW,
        UV_METAL,
        UV_PRIMARY,
        UV_TEAM,
        PieceMesh,
        TransformFn,
        Vec3,
        _rot_x,
        _rot_y,
        _rot_z,
        compose_tf,
        render_model_card,
        render_showcase_sheet,
        translate_tf,
        write_unit_bundle,
    )


# ---------------------------------------------------------------------------
# Small Transform Helpers
# ---------------------------------------------------------------------------

def _rx_tf(deg: float) -> TransformFn:
    rad = math.radians(deg)
    return lambda p: _rot_x(p, rad)


def _ry_tf(deg: float) -> TransformFn:
    rad = math.radians(deg)
    return lambda p: _rot_y(p, rad)


def _rz_tf(deg: float) -> TransformFn:
    rad = math.radians(deg)
    return lambda p: _rot_z(p, rad)


def _mirror_x(p: Vec3) -> Vec3:
    return (-p[0], p[1], p[2])


# ---------------------------------------------------------------------------
# 1. Melee Minion (zzz_moba_minion_melee)
# ---------------------------------------------------------------------------

def build_minion_melee() -> Tuple[PieceMesh, float, float, Vec3]:
    """Iconic hooded frontline minion with kite shield and glowing plasma halberd."""
    base = PieceMesh("base", (0.0, 0.0, 0.0))

    # --- Torso: flared armored cloak/tunic, cuirass, team tabard & shoulder mantle ---
    torso = PieceMesh("torso", (0.0, 9.6, 0.0))
    # Stout flared bell tunic / skirt (overlaps tops of legs cleanly)
    torso.add_prism(
        sides=8, r_bot=6.2, r_top=4.6, y_bot=-3.8, y_top=1.6,
        uv_side=UV_PRIMARY, uv_cap=UV_PRIMARY, phase=math.pi / 8.0,
    )
    # Ornate belt sash & buckle
    torso.add_prism(
        sides=8, r_bot=4.9, r_top=4.9, y_bot=0.8, y_top=2.1,
        uv_side=UV_METAL, uv_cap=UV_METAL, phase=math.pi / 8.0,
    )
    torso.add_box(-1.5, 1.5, 0.5, 2.4, 4.3, 5.4, uv_side=UV_GLOW, uv_top=UV_METAL, uv_front=UV_GLOW)
    # Broad armored upper chest cuirass
    torso.add_tapered_box(
        -4.5, 4.5, -3.5, 3.6, 1.8,
        -5.6, 5.6, -4.0, 4.1, 6.4,
        uv_side=UV_PRIMARY, uv_top=UV_TEAM, uv_front=UV_TEAM,
    )
    # Bold teamcolor front & back tabard banners hanging over the skirt
    torso.add_tapered_box(
        -2.5, 2.5, 4.6, 5.7, -3.5,
        -2.9, 2.9, 3.6, 4.4, 1.4,
        uv_side=UV_TEAM, uv_top=UV_METAL, uv_front=UV_TEAM,
    )
    torso.add_tapered_box(
        -3.2, 3.2, -5.8, -4.6, -3.6,
        -4.0, 4.0, -4.4, -3.5, 5.6,
        uv_side=UV_TEAM, uv_top=UV_TEAM, uv_front=UV_TEAM,
    )
    # Shoulder cape / mantle ridge and glowing chest brooch
    torso.add_prism(
        sides=8, r_bot=5.8, r_top=4.5, y_bot=5.4, y_top=7.2,
        uv_side=UV_TEAM, uv_cap=UV_PRIMARY, phase=math.pi / 8.0,
    )
    torso.add_octahedron(1.25, 1.6, center=(0.0, 4.4, 4.4), uv_rect=UV_GLOW)
    # Back armor pack / clasp trim
    torso.add_box(-2.8, 2.8, 2.2, 5.5, -5.4, -3.6, uv_side=UV_METAL, uv_top=UV_METAL)
    torso.add_prism(sides=6, r_bot=1.1, r_top=0.8, y_bot=3.0, y_top=4.8, center=(0.0, 0.0, -5.2), uv_side=UV_GLOW)

    # --- Head: iconic pointed arcane hood with shadow recess & glowing eyes ---
    head = PieceMesh("head", (0.0, 6.4, 0.2))
    # Dark inner head cowl shadow core
    head.add_ellipsoid(3.0, 3.2, 3.0, center=(0.0, 2.4, 0.2), lat_segs=5, lon_segs=8, uv_rect=UV_PRIMARY)
    # Two piercing glowing eyes recessed beneath hood brim
    head.add_ellipsoid(0.85, 0.58, 0.65, center=(1.15, 2.65, 2.85), lat_segs=4, lon_segs=6, uv_rect=UV_GLOW)
    head.add_ellipsoid(0.85, 0.58, 0.65, center=(-1.15, 2.65, 2.85), lat_segs=4, lon_segs=6, uv_rect=UV_GLOW)
    # Thick teamcolor hood outer shell wrapping back and sides
    head.add_tapered_box(
        -4.1, 4.1, -3.8, 2.4, -0.2,
        -3.5, 3.5, -3.6, 3.4, 5.2,
        uv_side=UV_TEAM, uv_top=UV_TEAM, uv_front=UV_TEAM,
    )
    # Dramatic front peaked brow rim (gold/metal trim)
    head.add_tapered_box(
        -4.2, 4.2, 1.4, 3.7, 3.7,
        -2.2, 2.2, 1.0, 2.9, 5.8,
        uv_side=UV_METAL, uv_top=UV_TEAM, uv_front=UV_METAL,
    )
    # Swept multi-segment pointed hood tail arching backward
    head.add_cone(
        sides=7, r_bot=3.4, y_bot=0.0, y_top=6.2,
        uv_side=UV_TEAM, uv_cap=UV_PRIMARY,
        transform=compose_tf(_rx_tf(-36.0), translate_tf(0.0, 4.5, -0.6)),
    )
    head.add_cone(
        sides=6, r_bot=1.55, y_bot=0.0, y_top=4.6,
        uv_side=UV_TEAM, uv_cap=UV_TEAM,
        transform=compose_tf(_rx_tf(-72.0), translate_tf(0.0, 7.6, -4.0)),
    )
    torso.children.append(head)

    # --- Left Arm (+X): layered pauldron + bold teamcolor kite shield ---
    arml = PieceMesh("arml", (5.5, 4.5, 0.5))
    arml.add_ellipsoid(2.6, 2.3, 2.8, center=(0.9, 1.3, 0.0), lat_segs=4, lon_segs=8, uv_rect=UV_TEAM)
    arml.add_box(-0.6, 2.6, 0.3, 2.6, -2.1, 2.1, uv_side=UV_METAL, uv_top=UV_TEAM, transform=_rz_tf(-18.0))
    # Armored arm reaching out to grip shield
    arml.add_limb((0.4, 0.4, 0.0), (2.2, -1.8, 2.4), r0=1.5, r1=1.25, sides=6, uv_side=UV_PRIMARY)
    arml.add_limb((2.2, -1.8, 2.4), (3.0, -1.4, 4.6), r0=1.35, r1=1.45, sides=6, uv_side=UV_METAL)

    # Bold teamcolor kite shield facing forward-left so Blue/Red pops at RTS height
    shield_tf = compose_tf(_ry_tf(22.0), _rx_tf(-8.0), translate_tf(3.1, -0.4, 5.4))
    # Upper wide shield body
    arml.add_tapered_box(
        -3.7, 3.7, -0.65, 0.75, -0.8,
        -4.5, 4.5, -0.65, 0.75, 4.8,
        uv_side=UV_METAL, uv_top=UV_METAL, uv_front=UV_TEAM,
        transform=shield_tf,
    )
    # Tapered lower kite shield point
    arml.add_tapered_box(
        -0.9, 0.9, -0.65, 0.65, -7.2,
        -3.7, 3.7, -0.65, 0.75, -0.8,
        uv_side=UV_METAL, uv_top=UV_TEAM, uv_front=UV_TEAM,
        transform=shield_tf,
    )
    # Top arched crown bar & metallic border frame
    arml.add_box(-4.6, 4.6, 4.5, 5.6, -0.75, 1.0, uv_side=UV_METAL, uv_top=UV_METAL, transform=shield_tf)
    arml.add_box(-0.7, 0.7, -7.4, 5.1, 0.65, 1.15, uv_side=UV_METAL, uv_top=UV_METAL, transform=shield_tf)
    arml.add_box(-4.2, 4.2, 0.8, 1.8, 0.65, 1.15, uv_side=UV_METAL, uv_top=UV_METAL, transform=shield_tf)
    # Bright glowing diamond crest boss in the shield center
    arml.add_octahedron(1.55, 2.15, center=(0.0, 1.2, 1.15), uv_rect=UV_GLOW, transform=shield_tf)
    torso.children.append(arml)

    # --- Right Arm (-X): pauldron + glowing plasma halberd + flare ---
    armr = PieceMesh("armr", (-5.5, 4.5, 0.5))
    armr.add_ellipsoid(2.6, 2.3, 2.8, center=(-0.9, 1.3, 0.0), lat_segs=4, lon_segs=8, uv_rect=UV_TEAM)
    armr.add_box(-2.6, 0.6, 0.3, 2.6, -2.1, 2.1, uv_side=UV_METAL, uv_top=UV_TEAM, transform=_rz_tf(18.0))
    armr.add_limb((-0.4, 0.4, 0.0), (-2.0, -1.7, 2.2), r0=1.5, r1=1.25, sides=6, uv_side=UV_PRIMARY)
    armr.add_limb((-2.0, -1.7, 2.2), (-2.2, -0.8, 4.8), r0=1.35, r1=1.5, sides=6, uv_side=UV_METAL)

    # Long sturdy halberd shaft angled heroically forward and upward
    s_bot = (-2.3, -5.8, -4.8)
    s_top = (-2.1, 5.2, 11.2)
    armr.add_limb(s_bot, s_top, r0=0.66, r1=0.58, sides=6, uv_side=UV_METAL, uv_cap=UV_METAL)
    # Pommel counter-spike at butt end
    armr.add_octahedron(0.95, 1.3, center=s_bot, uv_rect=UV_METAL)
    # Ornate steel/team collar ferrule at head socket
    armr.add_limb((-2.15, 3.6, 8.8), (-2.1, 5.4, 11.5), r0=1.05, r1=1.22, sides=6, uv_side=UV_METAL)
    armr.add_box(-3.1, -1.1, 3.9, 5.3, 9.6, 11.4, uv_side=UV_TEAM, uv_top=UV_METAL)
    # Sleek long plasma spear-tip blade extending along shaft axis
    armr.add_blade((-2.1, 5.0, 10.8), (-2.0, 9.8, 17.6), width=2.2, thickness=0.72, normal_hint=(1.0, 0.0, 0.0), uv_rect=UV_GLOW)
    # Curved halberd crescent axe-blade: solid steel spine + glowing cutting edge
    armr.add_blade((-2.1, 4.7, 10.6), (-2.0, 1.8, 13.4), width=2.7, thickness=0.82, normal_hint=(1.0, 0.0, 0.0), uv_rect=UV_METAL)
    armr.add_blade((-2.0, 2.8, 12.2), (-2.0, -0.3, 14.5), width=2.4, thickness=0.52, normal_hint=(1.0, 0.0, 0.0), uv_rect=UV_GLOW)
    # Sharp rear armor-piercing fluke spike
    armr.add_blade((-2.1, 4.8, 10.3), (-2.1, 6.8, 6.8), width=1.25, thickness=0.62, normal_hint=(1.0, 0.0, 0.0), uv_rect=UV_METAL)

    flare = PieceMesh("flare", (-2.0, 8.6, 16.0))
    armr.children.append(flare)
    torso.children.append(armr)

    base.children.append(torso)

    # --- Legs: armored greaves + cuffed boots planted strictly at y = 0.0 ---
    for name, sx in (("legl", 2.7), ("legr", -2.7)):
        leg = PieceMesh(name, (sx, 6.8, 0.0))
        # Thigh overlapping inside skirt/torso
        leg.add_limb((0.0, 1.4, 0.0), (0.0, -2.5, 0.1), r0=1.95, r1=1.6, sides=6, uv_side=UV_PRIMARY)
        # Knee guard
        leg.add_box(-1.55, 1.55, -3.3, -1.6, 0.6, 2.2, uv_side=UV_TEAM, uv_top=UV_METAL)
        # Flared greave shin
        leg.add_limb((0.0, -2.4, 0.1), (0.0, -5.2, 0.0), r0=1.7, r1=2.05, sides=6, uv_side=UV_METAL)
        # Chunky armored boot planted flat at y = -6.8 (world y = 0.0)
        leg.add_tapered_box(
            -2.1, 2.1, -2.1, 3.6, -6.8,
            -1.75, 1.75, -1.75, 2.5, -4.6,
            uv_side=UV_PRIMARY, uv_top=UV_METAL, uv_front=UV_TEAM,
        )
        base.children.append(leg)

    return base, 14.5, 24.0, (0.0, 12.0, 1.2)


# ---------------------------------------------------------------------------
# 2. Caster Minion (zzz_moba_minion_caster)
# ---------------------------------------------------------------------------

def build_minion_caster() -> Tuple[PieceMesh, float, float, Vec3]:
    """Sleek hovering robed mage minion with tall pointed hood, floating rune mantle, and crystal staff."""
    base = PieceMesh("base", (0.0, 0.0, 0.0))

    torso = PieceMesh("torso", (0.0, 2.0, 0.0))
    # Subtle glowing arcane hover base disc & dangling energy wisps
    torso.add_ring(
        segments=10, major_r=4.2, minor_rx=0.85, minor_ry=0.55, center=(0.0, 0.0, 0.0),
        uv_outer=UV_GLOW, uv_inner=UV_GLOW, uv_cap=UV_GLOW,
    )
    # Flared layered teamcolor robe skirt
    torso.add_prism(
        sides=8, r_bot=6.0, r_top=3.4, y_bot=0.2, y_top=7.6,
        uv_side=UV_TEAM, uv_cap=UV_PRIMARY, phase=math.pi / 8.0,
    )
    # Raised outer armor robe folds / drape panels for rich silhouette
    for i in range(4):
        ang = i * 90.0 + 45.0
        tf = _ry_tf(ang)
        torso.add_tapered_box(
            -1.6, 1.6, 3.8, 6.2, 0.4,
            -1.15, 1.15, 2.5, 3.8, 7.2,
            uv_side=UV_PRIMARY, uv_top=UV_METAL, uv_front=UV_PRIMARY,
            transform=tf,
        )
    # Glowing runic waist sash + front stole banner
    torso.add_prism(
        sides=8, r_bot=3.8, r_top=3.8, y_bot=6.8, y_top=8.1,
        uv_side=UV_METAL, uv_cap=UV_METAL, phase=math.pi / 8.0,
    )
    torso.add_tapered_box(
        -1.9, 1.9, 4.9, 5.9, 1.1,
        -1.5, 1.5, 3.4, 4.3, 7.4,
        uv_side=UV_GLOW, uv_top=UV_METAL, uv_front=UV_TEAM,
    )
    # Slender mage chest & ornate flared shoulder vestment
    torso.add_tapered_box(
        -3.2, 3.2, -2.8, 3.0, 7.8,
        -4.5, 4.5, -3.4, 3.4, 12.6,
        uv_side=UV_PRIMARY, uv_top=UV_TEAM, uv_front=UV_TEAM,
    )
    torso.add_octahedron(1.15, 1.55, center=(0.0, 10.6, 3.55), uv_rect=UV_GLOW)
    torso.add_prism(
        sides=8, r_bot=4.7, r_top=3.7, y_bot=11.6, y_top=13.2,
        uv_side=UV_METAL, uv_cap=UV_PRIMARY, phase=math.pi / 8.0,
    )

    # --- Head: tall pointed wizard hood with glowing visor eyes ---
    head = PieceMesh("head", (0.0, 12.8, 0.2))
    head.add_ellipsoid(2.6, 2.7, 2.6, center=(0.0, 2.1, 0.2), lat_segs=5, lon_segs=8, uv_rect=UV_PRIMARY)
    # Glowing visor eyes
    head.add_ellipsoid(0.85, 0.48, 0.55, center=(0.95, 2.35, 2.55), lat_segs=4, lon_segs=6, uv_rect=UV_GLOW)
    head.add_ellipsoid(0.85, 0.48, 0.55, center=(-0.95, 2.35, 2.55), lat_segs=4, lon_segs=6, uv_rect=UV_GLOW)
    # Wide angled mage hat brim (teamcolor + gold trim)
    head.add_prism(
        sides=10, r_bot=5.9, r_top=4.8, y_bot=3.4, y_top=4.2,
        uv_side=UV_TEAM, uv_cap=UV_TEAM,
        transform=compose_tf(_rx_tf(-10.0), translate_tf(0.0, 0.0, 0.0)),
    )
    head.add_prism(
        sides=10, r_bot=3.7, r_top=3.4, y_bot=4.0, y_top=5.1,
        uv_side=UV_METAL, uv_cap=UV_METAL,
        transform=compose_tf(_rx_tf(-10.0), translate_tf(0.0, 0.0, -0.1)),
    )
    # Tall swept curved spire hat (reaches world y ≈ 25.0)
    head.add_cone(
        sides=8, r_bot=3.5, y_bot=0.0, y_top=6.6,
        uv_side=UV_TEAM, uv_cap=UV_PRIMARY,
        transform=compose_tf(_rx_tf(-18.0), translate_tf(0.0, 4.6, -0.2)),
    )
    head.add_cone(
        sides=6, r_bot=1.5, y_bot=0.0, y_top=4.6,
        uv_side=UV_TEAM, uv_cap=UV_TEAM,
        transform=compose_tf(_rx_tf(-52.0), translate_tf(0.0, 8.8, -2.0)),
    )
    # Floating tip crystal star on hat peak
    head.add_octahedron(0.85, 1.15, center=(0.0, 11.4, -5.2), uv_rect=UV_GLOW)
    torso.children.append(head)

    # --- Floating Back Rune Mantle (wider arc so glowing shards frame both shoulders in 3/4 view) ---
    mantle = PieceMesh("mantle", (0.0, 12.4, -3.6))
    for i, deg in enumerate((-68.0, -34.0, 0.0, 34.0, 68.0)):
        rad = math.radians(deg)
        ox = math.sin(rad) * 7.8
        oy = math.cos(rad) * 5.2 - 0.6
        oz = -0.5 - abs(deg) * 0.015
        tilt = _rz_tf(-deg * 0.85)
        mantle.add_tapered_box(
            -0.8, 0.8, -0.45, 0.45, -1.8,
            -1.15, 1.15, -0.45, 0.45, 2.0,
            uv_side=UV_METAL, uv_top=UV_TEAM, uv_front=UV_TEAM,
            transform=compose_tf(tilt, translate_tf(ox, oy, oz)),
        )
        mantle.add_octahedron(
            0.92, 1.65 if i == 2 else 1.3,
            center=(ox * 1.16, oy + 2.3, oz - 0.1),
            uv_rect=UV_GLOW,
        )
    # Outer halo arc connecting floating rune shards
    mantle.add_ring(
        segments=12, major_r=6.8, minor_rx=0.62, minor_ry=0.48,
        center=(0.0, 0.6, -0.8), uv_outer=UV_METAL, uv_inner=UV_GLOW, uv_cap=UV_METAL,
        transform=_rx_tf(82.0),
    )
    torso.children.append(mantle)

    # --- Left Arm (+X): flared bell sleeve + levitating arcane orb ---
    arml = PieceMesh("arml", (4.1, 10.6, 0.8))
    arml.add_limb((0.0, 0.6, 0.0), (1.8, -1.6, 2.2), r0=1.55, r1=2.1, sides=6, uv_side=UV_TEAM, uv_cap=UV_PRIMARY)
    arml.add_limb((1.8, -1.6, 2.2), (2.4, -0.4, 4.6), r0=2.2, r1=1.25, sides=6, uv_side=UV_PRIMARY)
    arml.add_octahedron(1.2, 1.4, center=(2.4, 1.8, 5.1), uv_rect=UV_GLOW)
    torso.children.append(arml)

    # --- Right Arm (-X): sleeve gripping long crystalline arcane staff + flare ---
    armr = PieceMesh("armr", (-4.2, 10.6, 0.8))
    armr.add_limb((0.0, 0.6, 0.0), (-1.9, -1.6, 2.0), r0=1.55, r1=2.1, sides=6, uv_side=UV_TEAM, uv_cap=UV_PRIMARY)
    armr.add_limb((-1.9, -1.6, 2.0), (-2.4, -0.6, 4.4), r0=2.15, r1=1.25, sides=6, uv_side=UV_PRIMARY)

    staff_bot = (-2.6, -8.2, 1.4)
    staff_top = (-2.6, 6.2, 6.8)
    armr.add_limb(staff_bot, staff_top, r0=0.58, r1=0.68, sides=6, uv_side=UV_METAL, uv_cap=UV_METAL)
    # Ornate ferrule rings & finial spike
    armr.add_prism(sides=6, r_bot=1.15, r_top=0.45, y_bot=0.0, y_top=1.6, center=staff_bot, uv_side=UV_METAL, transform=_rx_tf(160.0))
    # 4 curved brass prongs cradling the floating crystal
    cx, cy, cz = -2.6, 8.2, 7.6
    for i in range(4):
        ang = i * (math.pi * 0.5) + math.pi * 0.25
        px = cx + math.cos(ang) * 1.95
        pz = cz + math.sin(ang) * 1.95
        armr.add_limb(staff_top, (px, cy - 0.1, pz), r0=0.42, r1=0.35, sides=5, uv_side=UV_METAL)
        armr.add_limb((px, cy - 0.1, pz), (cx + math.cos(ang) * 1.45, cy + 2.1, cz + math.sin(ang) * 1.45), r0=0.34, r1=0.14, sides=5, uv_side=UV_METAL)
    # Glowing octahedron crystal & mini halo ring
    armr.add_octahedron(1.75, 2.7, center=(cx, cy + 0.5, cz), uv_rect=UV_GLOW)
    armr.add_ring(
        segments=8, major_r=2.55, minor_rx=0.36, minor_ry=0.36,
        center=(0.0, 0.0, 0.0), uv_outer=UV_METAL, uv_inner=UV_GLOW, uv_cap=UV_METAL,
        transform=compose_tf(_rx_tf(22.0), _rz_tf(18.0), translate_tf(cx, cy + 0.5, cz)),
    )

    flare = PieceMesh("flare", (cx, cy + 0.8, cz + 0.8))
    armr.children.append(flare)
    torso.children.append(armr)

    base.children.append(torso)
    return base, 13.0, 25.0, (0.0, 12.5, 1.0)


# ---------------------------------------------------------------------------
# 3. Siege Cannon Minion (zzz_moba_minion_cannon)
# ---------------------------------------------------------------------------

def _make_spoked_wheel(name: str, offset: Vec3, radius: float, width: float) -> PieceMesh:
    """Build a crisp spoked & banded armored artillery wheel centered on local X axis."""
    wheel = PieceMesh(name, offset)
    side_sign = 1.0 if offset[0] >= 0.0 else -1.0
    # Outer armored rim ring (rotate XZ ring into YZ plane around X axis)
    wheel.add_ring(
        segments=12,
        major_r=radius - 1.15,
        minor_rx=2.3,
        minor_ry=width,
        uv_outer=UV_METAL,
        uv_inner=UV_PRIMARY,
        uv_cap=UV_PRIMARY,
        transform=_rz_tf(90.0),
    )
    # Raised iron tire tread studs recessed flush with exact wheel radius (zero dip below y=0)
    for i in range(6):
        ang = (2.0 * math.pi * i) / 6.0
        wheel.add_box(
            -width * 0.48, width * 0.48,
            radius - 0.82, radius - 0.01,
            -0.85, 0.85,
            uv_side=UV_METAL, uv_top=UV_METAL,
            transform=_rx_tf(math.degrees(ang)),
        )
    # 6 stout radial spokes from hub to inner rim
    for i in range(6):
        ang = math.radians(i * 60.0 + 30.0)
        p_out = (0.0, (radius - 1.4) * math.cos(ang), (radius - 1.4) * math.sin(ang))
        wheel.add_limb((0.0, 0.0, 0.0), p_out, r0=0.72, r1=0.62, sides=6, uv_side=UV_METAL)
    # Heavy axle hub drum + bold teamcolor hub cap shield
    wheel.add_prism(
        sides=8, r_bot=radius * 0.34, r_top=radius * 0.34,
        y_bot=-width * 0.62, y_top=width * 0.62,
        axis="x", uv_side=UV_METAL, uv_cap=UV_TEAM,
    )
    cap_x = side_sign * (width * 0.56)
    wheel.add_prism(
        sides=6, r_bot=radius * 0.22, r_top=radius * 0.14,
        y_bot=cap_x - side_sign * 0.5, y_top=cap_x + side_sign * 0.65,
        axis="x", uv_side=UV_TEAM, uv_cap=UV_GLOW,
    )
    return wheel


def build_minion_cannon() -> Tuple[PieceMesh, float, float, Vec3]:
    """Wheeled heavy brass-and-teamcolor siege cannon carriage with hooded gunner cowl."""
    base = PieceMesh("base", (0.0, 0.0, 0.0))

    # --- Armored wooden/metal chassis carriage ---
    base.add_box(-8.8, 8.8, 6.2, 10.6, -13.6, 12.2, uv_side=UV_PRIMARY, uv_top=UV_PRIMARY, uv_front=UV_TEAM)
    # Side beam rails & teamcolor armored flank skirts
    for sx in (-1.0, 1.0):
        x0, x1 = (8.8, 10.6) if sx > 0 else (-10.6, -8.8)
        base.add_box(x0, x1, 5.4, 11.4, -14.8, 13.8, uv_side=UV_PRIMARY, uv_top=UV_METAL)
        fx0, fx1 = (9.6, 11.4) if sx > 0 else (-11.4, -9.6)
        base.add_tapered_box(
            fx0, fx1, -4.8, 5.2, 7.6,
            fx0, fx1, -4.0, 4.4, 13.6,
            uv_side=UV_TEAM, uv_top=UV_METAL, uv_front=UV_TEAM,
        )
        # Rear push-handles / carriage trail spars
        base.add_limb((sx * 8.2, 9.2, -13.8), (sx * 6.8, 8.2, -18.0), r0=0.85, r1=0.65, sides=6, uv_side=UV_METAL)
    # Front and rear steel axle beams spanning cleanly into wheels
    base.add_prism(sides=8, r_bot=1.35, r_top=1.35, y_bot=-13.8, y_top=13.8, center=(0.0, 5.8, 8.8), axis="x", uv_side=UV_METAL)
    base.add_prism(sides=8, r_bot=1.55, r_top=1.55, y_bot=-14.2, y_top=14.2, center=(0.0, 7.4, -8.2), axis="x", uv_side=UV_METAL)
    # Sloped armored front prow / siege bumper shield
    base.add_tapered_box(
        -9.8, 9.8, 12.2, 16.4, 4.4,
        -8.6, 8.6, 11.6, 13.4, 11.8,
        uv_side=UV_TEAM, uv_top=UV_METAL, uv_front=UV_TEAM,
    )
    # Plow bumper ram teeth + glowing headlamp core
    for tx in (-6.2, -2.2, 2.2, 6.2):
        base.add_cone(
            sides=4, r_bot=1.3, y_bot=0.0, y_top=3.2, axis="z",
            center=(tx, 5.6, 15.6), uv_side=UV_METAL,
        )
    base.add_octahedron(1.2, 1.0, center=(0.0, 9.2, 14.9), uv_rect=UV_GLOW)
    # Rear powder kegs / brass ammo rack
    for kx in (-4.4, 4.4):
        base.add_prism(sides=8, r_bot=2.2, r_top=2.2, y_bot=10.6, y_top=14.8, center=(kx, 0.0, -11.4), uv_side=UV_METAL, uv_cap=UV_PRIMARY)
    base.add_box(-3.0, 3.0, 10.6, 13.2, -13.4, -9.8, uv_side=UV_PRIMARY, uv_top=UV_METAL)

    # --- 4 Spoked Armored Wheels (exact y=0.0 ground contact) ---
    base.children.append(_make_spoked_wheel("wheelfl", (12.4, 5.8, 8.8), radius=5.8, width=2.8))
    base.children.append(_make_spoked_wheel("wheelfr", (-12.4, 5.8, 8.8), radius=5.8, width=2.8))
    base.children.append(_make_spoked_wheel("wheelrl", (12.8, 7.4, -8.2), radius=7.4, width=3.2))
    base.children.append(_make_spoked_wheel("wheelrr", (-12.8, 7.4, -8.2), radius=7.4, width=3.2))

    # --- Turret: rotating trunnion cradle + hooded minion gunner cowl ---
    turret = PieceMesh("turret", (0.0, 10.8, 0.2))
    # Turntable gear ring
    turret.add_prism(sides=10, r_bot=7.2, r_top=6.6, y_bot=-0.2, y_top=1.8, uv_side=UV_METAL, uv_cap=UV_PRIMARY)
    # Left & right armored trunnion cheeks supporting the cannon
    for sx in (-1.0, 1.0):
        cx0, cx1 = (4.6, 7.6) if sx > 0 else (-7.6, -4.6)
        turret.add_tapered_box(
            cx0, cx1, -5.2, 6.2, 1.4,
            cx0, cx1, -3.4, 4.6, 8.2,
            uv_side=UV_TEAM, uv_top=UV_METAL, uv_front=UV_TEAM,
        )
        # Side brass elevation handwheel
        turret.add_ring(
            segments=8, major_r=2.1, minor_rx=0.5, minor_ry=0.5,
            center=(0.0, 0.0, 0.0), uv_outer=UV_METAL, uv_inner=UV_METAL, uv_cap=UV_METAL,
            transform=compose_tf(_rz_tf(90.0), translate_tf(sx * 8.1, 4.8, 0.2)),
        )
    # Sloped curved teamcolor front gun-shield collar
    turret.add_tapered_box(
        -8.2, 8.2, 5.2, 7.8, 1.4,
        -7.2, 7.2, 3.8, 5.8, 6.6,
        uv_side=UV_METAL, uv_top=UV_TEAM, uv_front=UV_TEAM,
    )

    # Little hooded minion gunner crouching right behind the breech, peeking over the turret shield!
    turret.add_prism(sides=8, r_bot=3.4, r_top=2.7, y_bot=2.2, y_top=7.4, center=(0.0, 0.0, -7.2), uv_side=UV_TEAM, uv_cap=UV_PRIMARY)
    turret.add_ellipsoid(2.4, 2.4, 2.4, center=(0.0, 8.9, -6.9), lat_segs=4, lon_segs=8, uv_rect=UV_PRIMARY)
    turret.add_ellipsoid(0.66, 0.48, 0.48, center=(0.86, 9.05, -4.75), lat_segs=4, lon_segs=6, uv_rect=UV_GLOW)
    turret.add_ellipsoid(0.66, 0.48, 0.48, center=(-0.86, 9.05, -4.75), lat_segs=4, lon_segs=6, uv_rect=UV_GLOW)
    turret.add_tapered_box(
        -3.2, 3.2, -9.8, -5.0, 7.0,
        -2.4, 2.4, -9.6, -4.5, 11.4,
        uv_side=UV_TEAM, uv_top=UV_TEAM, uv_front=UV_METAL,
    )
    turret.add_cone(
        sides=6, r_bot=2.6, y_bot=0.0, y_top=4.6,
        uv_side=UV_TEAM, uv_cap=UV_PRIMARY,
        transform=compose_tf(_rx_tf(-42.0), translate_tf(0.0, 10.9, -7.8)),
    )

    # --- Barrel: massive flanged brass-and-teamcolor siege cannon + flare ---
    barrel = PieceMesh("barrel", (0.0, 5.8, 1.4))
    # Rear heavy breech dome & glowing charge ring
    barrel.add_ellipsoid(4.3, 4.1, 3.6, center=(0.0, 0.0, -4.6), lat_segs=5, lon_segs=10, uv_rect=UV_METAL)
    barrel.add_prism(sides=10, r_bot=4.4, r_top=4.4, y_bot=-4.2, y_top=-2.8, axis="z", uv_side=UV_GLOW, uv_cap=UV_METAL)
    # Main heavy cannon tube (brass & teamcolor banded jacket)
    barrel.add_prism(sides=10, r_bot=4.7, r_top=4.1, y_bot=-2.8, y_top=4.6, axis="z", uv_side=UV_TEAM, uv_cap=UV_METAL)
    barrel.add_prism(sides=10, r_bot=4.0, r_top=3.5, y_bot=4.6, y_top=13.4, axis="z", uv_side=UV_METAL, uv_cap=UV_METAL)
    # Stepped flanged brass reinforcement bands
    for fz, r_fl, thickness in ((0.6, 5.2, 1.45), (5.2, 4.65, 1.35), (10.0, 4.25, 1.25)):
        barrel.add_prism(
            sides=10, r_bot=r_fl, r_top=r_fl,
            y_bot=fz - thickness * 0.5, y_top=fz + thickness * 0.5,
            axis="z", uv_side=UV_METAL, uv_cap=UV_METAL,
        )
    # Bold teamcolor dorsal ridge crest plate along barrel top
    barrel.add_tapered_box(
        -1.9, 1.9, -2.6, 9.2, 3.6,
        -1.2, 1.2, -1.8, 8.2, 5.2,
        uv_side=UV_TEAM, uv_top=UV_TEAM, uv_front=UV_GLOW,
    )
    # Flared trumpet muzzle crown
    barrel.add_prism(sides=10, r_bot=3.5, r_top=5.1, y_bot=13.0, y_top=16.6, axis="z", uv_side=UV_METAL, uv_cap=UV_METAL)
    barrel.add_prism(sides=10, r_bot=5.1, r_top=4.5, y_bot=16.6, y_top=17.4, axis="z", uv_side=UV_METAL, uv_cap=UV_PRIMARY)
    # Glowing plasma-ring muzzle liner
    barrel.add_prism(sides=10, r_bot=2.8, r_top=2.8, y_bot=17.15, y_top=17.55, axis="z", uv_side=UV_GLOW, uv_cap=UV_PRIMARY)

    flare = PieceMesh("flare", (0.0, 0.0, 18.2))
    barrel.children.append(flare)
    turret.children.append(barrel)
    base.children.append(turret)

    return base, 22.0, 26.0, (0.0, 13.0, 0.6)


# ---------------------------------------------------------------------------
# 4. Super Minion (zzz_moba_minion_super)
# ---------------------------------------------------------------------------

def build_minion_super() -> Tuple[PieceMesh, float, float, Vec3]:
    """Towering broad-shouldered mech-juggernaut minion with twin war-gauntlets and spinning halo."""
    base = PieceMesh("base", (0.0, 0.0, 0.0))

    # --- Torso: hulking V-tapered armored chest, reactor core, waist banner ---
    torso = PieceMesh("torso", (0.0, 16.5, 0.0))
    # Armored pelvis block & waist pistons
    torso.add_tapered_box(
        -6.6, 6.6, -4.8, 4.8, -3.6,
        -6.2, 6.2, -5.0, 5.2, 2.2,
        uv_side=UV_PRIMARY, uv_top=UV_METAL, uv_front=UV_TEAM,
    )
    # Hanging bold teamcolor waist tabard banner between legs
    torso.add_tapered_box(
        -2.8, 2.8, 4.6, 5.8, -11.4,
        -3.6, 3.6, 4.6, 5.8, -1.8,
        uv_side=UV_TEAM, uv_top=UV_METAL, uv_front=UV_TEAM,
    )
    torso.add_box(-3.1, 3.1, -11.8, -10.5, 4.5, 6.0, uv_side=UV_METAL, uv_top=UV_METAL)
    # Side hip tasset armor flaps
    for sx in (-1.0, 1.0):
        x0, x1 = (6.0, 8.8) if sx > 0 else (-8.8, -6.0)
        torso.add_tapered_box(
            x0, x1, -4.2, 4.2, -5.8,
            x0 * 0.9, x1 * 0.85, -3.6, 3.6, 1.8,
            uv_side=UV_TEAM, uv_top=UV_METAL, uv_front=UV_TEAM,
        )
    # Massive broad-shouldered V-tapered chest hull
    torso.add_tapered_box(
        -6.5, 6.5, -5.5, 5.6, 1.8,
        -11.2, 11.2, -7.2, 7.2, 12.2,
        uv_side=UV_PRIMARY, uv_top=UV_TEAM, uv_front=UV_PRIMARY,
    )
    # Bold layered teamcolor pectoral armor plates angled forward
    for sx in (-1.0, 1.0):
        px0, px1 = (1.6, 10.6) if sx > 0 else (-10.6, -1.6)
        torso.add_tapered_box(
            px0 * 0.85, px1 * 0.88, 5.4, 7.6, 3.2,
            px0, px1, 5.8, 8.8, 11.2,
            uv_side=UV_METAL, uv_top=UV_TEAM, uv_front=UV_TEAM,
        )
    # Glowing chest reactor core inside octagonal brass bezel
    torso.add_prism(
        sides=8, r_bot=3.9, r_top=3.3, y_bot=6.2, y_top=8.9,
        center=(0.0, 7.6, 0.0), axis="z", uv_side=UV_METAL, uv_cap=UV_METAL,
    )
    torso.add_octahedron(2.55, 2.75, center=(0.0, 7.6, 8.5), uv_rect=UV_GLOW)
    # Raised gorget / collar protecting the horned helm
    torso.add_prism(
        sides=8, r_bot=7.8, r_top=6.6, y_bot=11.4, y_top=13.8,
        uv_side=UV_METAL, uv_cap=UV_TEAM, phase=math.pi / 8.0,
    )
    # Armored back reactor housing & twin exhaust vents
    torso.add_tapered_box(
        -6.4, 6.4, -10.8, -6.2, 2.6,
        -8.0, 8.0, -10.2, -6.2, 12.4,
        uv_side=UV_PRIMARY, uv_top=UV_METAL,
    )
    for sx in (-1.0, 1.0):
        torso.add_prism(
            sides=6, r_bot=1.8, r_top=1.35, y_bot=10.8, y_top=15.4,
            center=(sx * 4.4, 0.0, -8.8), uv_side=UV_METAL, uv_cap=UV_GLOW,
        )

    # --- Head: massive horned/crested juggernaut helm (reaches world y ≈ 37.8) ---
    head = PieceMesh("head", (0.0, 12.6, 1.4))
    head.add_ellipsoid(3.8, 3.8, 4.0, center=(0.0, 3.2, 0.0), lat_segs=5, lon_segs=8, uv_rect=UV_PRIMARY)
    # Armored face mask & jaw guard
    head.add_tapered_box(
        -3.2, 3.2, 0.6, 4.3, 0.2,
        -3.8, 3.8, 0.2, 4.5, 4.2,
        uv_side=UV_METAL, uv_top=UV_TEAM, uv_front=UV_METAL,
    )
    # Fierce glowing visor eyes
    head.add_box(-2.9, -0.5, 2.9, 4.1, 3.6, 4.8, uv_side=UV_GLOW, uv_front=UV_GLOW)
    head.add_box(0.5, 2.9, 2.9, 4.1, 3.6, 4.8, uv_side=UV_GLOW, uv_front=UV_GLOW)
    # Bold central teamcolor mohawk crest reaching y = 37.8
    head.add_tapered_box(
        -1.1, 1.1, -4.4, 4.0, 5.2,
        -0.65, 0.65, -5.8, 2.2, 8.7,
        uv_side=UV_TEAM, uv_top=UV_GLOW, uv_front=UV_TEAM,
    )
    # Twin heavy swept curved horns
    for sx in (-1.0, 1.0):
        head.add_limb((sx * 3.1, 4.6, 0.2), (sx * 6.8, 6.2, 1.8), r0=1.25, r1=0.88, sides=6, uv_side=UV_METAL)
        head.add_limb((sx * 6.8, 6.2, 1.8), (sx * 7.4, 9.8, 3.2), r0=0.86, r1=0.22, sides=6, uv_side=UV_METAL)
        head.add_octahedron(0.65, 0.85, center=(sx * 7.4, 9.9, 3.2), uv_rect=UV_GLOW)
    torso.children.append(head)

    # --- Floating Radiant Command Aura Ring (spins around Z axis behind shoulders) ---
    aura_ring = PieceMesh("aura_ring", (0.0, 9.4, -7.8))
    aura_ring.add_ring(
        segments=16, major_r=9.6, minor_rx=1.35, minor_ry=1.0,
        uv_outer=UV_METAL, uv_inner=UV_GLOW, uv_cap=UV_METAL,
        transform=_rx_tf(90.0),
    )
    # 8 radial floating keystone prisms around the halo
    for i in range(8):
        ang = math.radians(i * 45.0)
        rx = math.cos(ang) * 11.1
        ry = math.sin(ang) * 11.1
        tf = compose_tf(_rz_tf(i * 45.0 - 90.0), translate_tf(rx, ry, 0.0))
        uv_k = UV_GLOW if (i % 2 == 0) else UV_TEAM
        aura_ring.add_tapered_box(
            -1.05, 1.05, -0.65, 0.65, -0.9,
            -0.5, 0.5, -0.45, 0.45, 1.9,
            uv_side=uv_k, uv_top=UV_METAL, uv_front=uv_k,
            transform=tf,
        )
    torso.children.append(aura_ring)

    # --- Twin Giant Pauldrons & Energy War-Gauntlets / Siege Hammers ---
    for name, sx in (("arml", 1.0), ("armr", -1.0)):
        arm = PieceMesh(name, (sx * 12.2, 8.6, 0.2))
        # Huge layered teamcolor shoulder pauldrons
        arm.add_tapered_box(
            -4.6, 4.6, -5.8, 5.8, -0.2,
            -5.8, 5.8, -6.4, 6.4, 6.0,
            uv_side=UV_TEAM, uv_top=UV_TEAM, uv_front=UV_TEAM,
            transform=compose_tf(_rz_tf(-sx * 22.0), translate_tf(sx * 1.4, 0.6, 0.0)),
        )
        # Outer secondary layered pauldron flange + glowing energy seam
        arm.add_tapered_box(
            -1.2, 1.2, -5.0, 5.0, -4.4,
            -1.6, 1.6, -5.6, 5.6, 1.8,
            uv_side=UV_METAL, uv_top=UV_GLOW, uv_front=UV_METAL,
            transform=compose_tf(_rz_tf(-sx * 28.0), translate_tf(sx * 6.0, 2.2, 0.0)),
        )
        arm.add_octahedron(1.5, 2.0, center=(sx * 6.1, 2.2, 0.0), uv_rect=UV_GLOW)
        # Massive armored bicep & elbow joint
        arm.add_limb((sx * 1.2, -0.6, 0.0), (sx * 3.8, -6.4, 1.8), r0=3.4, r1=2.9, sides=6, uv_side=UV_PRIMARY)
        arm.add_ellipsoid(3.1, 2.9, 3.1, center=(sx * 3.8, -6.4, 1.8), lat_segs=4, lon_segs=8, uv_rect=UV_METAL)
        # Giant forged Hextech war-gauntlet / siege hammer-fist (solid metal+team faces, crisp glowing emitter!)
        gf_tf = compose_tf(_rx_tf(12.0), translate_tf(sx * 4.2, -8.8, 6.6))
        arm.add_tapered_box(
            -3.9, 3.9, -4.2, 4.6, -3.8,
            -4.8, 4.8, -4.6, 5.2, 4.2,
            uv_side=UV_TEAM, uv_top=UV_METAL, uv_front=UV_TEAM,
            transform=gf_tf,
        )
        # Massive beveled steel hammer ram-plate face
        arm.add_tapered_box(
            -5.2, 5.2, 3.8, 5.8, -3.8,
            -4.4, 4.4, 5.8, 6.8, 3.2,
            uv_side=UV_METAL, uv_top=UV_METAL, uv_front=UV_METAL,
            transform=gf_tf,
        )
        # Central armored bezel + bright glowing energy emitter crystal on strike face
        arm.add_octahedron(2.3, 2.6, center=(0.0, 0.2, 6.9), uv_rect=UV_GLOW, transform=gf_tf)
        # Twin sleek gold/metal knuckle guard ribs framing the emitter
        arm.add_box(-5.3, 5.3, -3.9, -2.5, 3.4, 5.8, uv_side=UV_TEAM, uv_top=UV_METAL, uv_front=UV_METAL, transform=gf_tf)
        arm.add_box(-5.3, 5.3, 2.7, 4.1, 3.4, 5.8, uv_side=UV_TEAM, uv_top=UV_METAL, uv_front=UV_METAL, transform=gf_tf)
        # Side glowing vent strips (narrow accents, not huge flat striped boxes)
        arm.add_box(-5.35, -4.35, -2.0, 2.2, 0.6, 2.6, uv_side=UV_GLOW, uv_front=UV_GLOW, transform=gf_tf)
        arm.add_box(4.35, 5.35, -2.0, 2.2, 0.6, 2.6, uv_side=UV_GLOW, uv_front=UV_GLOW, transform=gf_tf)
        # Heavy side siege-ram flange spike
        arm.add_limb((sx * 8.6, -8.0, 10.6), (sx * 11.4, -7.8, 12.6), r0=1.6, r1=0.25, sides=4, uv_side=UV_METAL)

        if name == "armr":
            arm.children.append(PieceMesh("flare", (sx * 4.2, -8.8, 12.8)))
        torso.children.append(arm)

    base.children.append(torso)

    # --- Heavy Armored Legs planted strictly at y = 0.0 ---
    for name, sx in (("legl", 5.6), ("legr", -5.6)):
        leg = PieceMesh(name, (sx, 14.5, 0.0))
        # Thick armored thigh overlapping pelvis
        leg.add_tapered_box(
            -3.3, 3.3, -3.2, 3.3, -6.2,
            -3.8, 3.8, -3.6, 3.8, 2.0,
            uv_side=UV_PRIMARY, uv_top=UV_METAL, uv_front=UV_PRIMARY,
        )
        # Bulky knee shield with teamcolor plate
        leg.add_tapered_box(
            -3.6, 3.6, 2.2, 4.8, -7.6,
            -3.2, 3.2, 2.2, 4.4, -3.8,
            uv_side=UV_METAL, uv_top=UV_METAL, uv_front=UV_TEAM,
        )
        # Massive flared piston greave
        leg.add_tapered_box(
            -4.4, 4.4, -4.4, 4.8, -12.2,
            -3.4, 3.4, -3.4, 3.8, -6.0,
            uv_side=UV_TEAM, uv_top=UV_METAL, uv_front=UV_TEAM,
        )
        # Wide heavy stomp foot planted flat at y = -14.5 (world y = 0.0)
        leg.add_tapered_box(
            -5.0, 5.0, -4.8, 7.6, -14.5,
            -4.1, 4.1, -4.2, 5.6, -11.4,
            uv_side=UV_METAL, uv_top=UV_PRIMARY, uv_front=UV_METAL,
        )
        # Front toe ram bumper
        leg.add_box(-3.6, 3.6, -14.5, -12.5, 7.0, 8.6, uv_side=UV_TEAM, uv_top=UV_METAL)
        base.children.append(leg)

    return base, 24.0, 39.0, (0.0, 19.5, 0.4)


# ---------------------------------------------------------------------------
# 5. Rift Herald Siege Ram (zzz_moba_herald_ram)
# ---------------------------------------------------------------------------

def _make_insect_leg(name: str, offset: Vec3, knee_rel: Vec3, foot_rel: Vec3) -> PieceMesh:
    """Build an articulated armored chitinous insectoid leg touching foot_rel (world y = 0.0)."""
    leg = PieceMesh(name, offset)
    sx = 1.0 if offset[0] >= 0.0 else -1.0
    # Armored hip socket ball
    leg.add_ellipsoid(2.6, 2.3, 2.6, center=(0.0, 0.0, 0.0), lat_segs=4, lon_segs=8, uv_rect=UV_METAL)
    # Muscular upper femur carapace
    leg.add_limb((0.0, 0.0, 0.0), knee_rel, r0=2.35, r1=1.85, sides=6, uv_side=UV_PRIMARY)
    # Teamcolor knee-plate shield & glowing joint orb
    kx, ky, kz = knee_rel
    leg.add_tapered_box(
        -2.2, 2.2, -2.0, 2.0, -1.6,
        -1.5, 1.5, -1.5, 1.5, 2.8,
        uv_side=UV_TEAM, uv_top=UV_METAL, uv_front=UV_TEAM,
        transform=compose_tf(_rz_tf(-sx * 24.0), translate_tf(kx, ky + 0.5, kz)),
    )
    leg.add_octahedron(1.25, 1.35, center=(kx + sx * 1.4, ky + 0.4, kz), uv_rect=UV_GLOW)
    # Curved sharp lower tibia blade terminating cleanly inside foot pad (exact world y = 0.0)
    fx, fy, fz = foot_rel
    mid_pt = (
        kx + (fx - kx) * 0.48 + sx * 1.2,
        ky + (fy - ky) * 0.45,
        kz + (fz - kz) * 0.48,
    )
    leg.add_limb(knee_rel, mid_pt, r0=1.85, r1=1.5, sides=6, uv_side=UV_METAL)
    leg.add_limb(mid_pt, (fx, fy + 1.0, fz), r0=1.45, r1=0.82, sides=5, uv_side=UV_METAL)
    # Planted foot pad resting cleanly at y = foot_rel[1] (world y = 0.0)
    leg.add_prism(
        sides=6, r_bot=1.95, r_top=1.15, y_bot=fy, y_top=fy + 1.55,
        center=(fx, 0.0, fz), uv_side=UV_METAL, uv_cap=UV_PRIMARY,
    )
    return leg


def build_herald_ram() -> Tuple[PieceMesh, float, float, Vec3]:
    """Allied Void-Armored Siege Ram (summoned Rift Herald) with glowing eye ridge, banners & 6 legs."""
    base = PieceMesh("base", (0.0, 0.0, 0.0))

    # --- Torso: thick segmented Void beetle carapace ---
    torso = PieceMesh("torso", (0.0, 12.2, 0.0))
    # Armored underbelly & sternum hull
    torso.add_ellipsoid(11.6, 5.8, 13.8, center=(0.0, -0.6, -1.0), lat_segs=6, lon_segs=10, uv_rect=UV_PRIMARY)
    # 4 overlapping thick dorsal obsidian carapace shell segments
    shell_specs = [
        # (z_center, width_x, height_y, len_z, pitch_deg)
        (6.4, 12.6, 7.6, 7.4, 12.0),
        (0.2, 13.8, 9.2, 8.2, 4.0),
        (-6.2, 12.2, 8.0, 7.8, -12.0),
        (-12.2, 9.2, 5.8, 6.8, -24.0),
    ]
    for sc_z, wx, hy, lz, pitch in shell_specs:
        tf = compose_tf(_rx_tf(pitch), translate_tf(0.0, 1.4, sc_z))
        torso.add_dome(
            radius=1.0, height=1.0, lat_segs=4, lon_segs=10, uv_rect=UV_PRIMARY,
            transform=compose_tf(
                lambda p, wx=wx, hy=hy, lz=lz: (p[0] * wx, p[1] * hy, p[2] * lz),
                tf,
            ),
        )
        # Sharp obsidian-metal dorsal spine ridge crest along segment center
        torso.add_tapered_box(
            -1.4, 1.4, -lz * 0.65, lz * 0.6, hy * 0.72,
            -0.55, 0.55, -lz * 0.48, lz * 0.42, hy * 1.18,
            uv_side=UV_METAL, uv_top=UV_GLOW, uv_front=UV_METAL,
            transform=tf,
        )

    # Rear spiked tail abdomen with glowing Void energy vents
    torso.add_cone(
        sides=7, r_bot=5.8, y_bot=0.0, y_top=9.5, axis="z",
        uv_side=UV_PRIMARY, uv_cap=UV_METAL,
        transform=compose_tf(_rx_tf(196.0), translate_tf(0.0, 0.4, -14.2)),
    )
    torso.add_octahedron(1.9, 2.2, center=(0.0, 3.6, -15.8), uv_rect=UV_GLOW)

    # Bold teamcolor banner plates & raised allied war-pennant fins along both flanks!
    for sx in (-1.0, 1.0):
        # Angled heavy flank armor shield (instant Blue/Red teamcolor readability)
        flank_tf = compose_tf(_rz_tf(-sx * 24.0), translate_tf(sx * 12.2, 2.4, 0.2))
        torso.add_tapered_box(
            -1.4, 1.4, -8.8, 8.6, -3.2,
            -1.1, 1.1, -7.4, 7.6, 4.4,
            uv_side=UV_TEAM, uv_top=UV_METAL, uv_front=UV_TEAM,
            transform=flank_tf,
        )
        # Front-flank trim plate
        torso.add_box(-1.6, 1.6, -2.0, 3.4, -6.5, 6.5, uv_side=UV_METAL, uv_top=UV_GLOW, transform=flank_tf)
        # Swept-back armored allied war-banner pennant fin (integrated silhouette, not a square paddle!)
        torso.add_limb((sx * 7.8, 7.2, 2.2), (sx * 11.4, 16.4, -7.8), r0=0.95, r1=0.38, sides=6, uv_side=UV_METAL)
        torso.add_blade(
            (sx * 8.2, 8.2, 0.6), (sx * 11.6, 17.0, -9.2),
            width=5.4, thickness=1.05, normal_hint=(sx, 0.0, 0.0), uv_rect=UV_TEAM,
        )
        torso.add_blade(
            (sx * 9.0, 8.4, -2.0), (sx * 12.2, 13.8, -11.4),
            width=3.6, thickness=0.85, normal_hint=(sx, 0.0, 0.0), uv_rect=UV_METAL,
        )
        torso.add_octahedron(1.05, 1.35, center=(sx * 11.4, 16.8, -8.2), uv_rect=UV_GLOW)

    # --- Dorsal Eye of the Herald (almond Void eye nestled inside obsidian eyelid brows) ---
    eye = PieceMesh("eye", (0.0, 10.6, -1.2))
    # Jagged obsidian brow cradle framing the dorsal Void Eye
    eye.add_ring(
        segments=10, major_r=4.9, minor_rx=1.7, minor_ry=1.6,
        uv_outer=UV_PRIMARY, uv_inner=UV_METAL, uv_cap=UV_PRIMARY,
        transform=_rx_tf(8.0),
    )
    # Left & right curved carapace eyelid arches pinching around the glowing eye slit
    for sx in (-1.0, 1.0):
        eye.add_tapered_box(
            -0.8, 0.8, -4.4, 4.4, 0.4,
            -0.55, 0.55, -2.6, 2.6, 4.4,
            uv_side=UV_PRIMARY, uv_top=UV_METAL, uv_front=UV_PRIMARY,
            transform=compose_tf(_rz_tf(sx * 32.0), translate_tf(sx * 3.1, 0.6, 0.0)),
        )
    # Luminous violet Void eye orb & razor pupil ridge
    eye.add_ellipsoid(2.6, 3.8, 3.2, center=(0.0, 2.3, 0.0), lat_segs=6, lon_segs=8, uv_rect=UV_GLOW)
    eye.add_octahedron(1.25, 3.4, center=(0.0, 2.6, 2.3), uv_rect=UV_PRIMARY)
    torso.children.append(eye)

    # --- Massive Battering-Ram Horned Carapace Head + flare ---
    head = PieceMesh("head", (0.0, -0.8, 11.8))
    # Heavy sloped siege impact prow / skull
    head.add_tapered_box(
        -8.6, 8.6, -3.2, 6.2, -4.4,
        -6.8, 6.8, -2.6, 4.8, 5.2,
        uv_side=UV_PRIMARY, uv_top=UV_TEAM, uv_front=UV_METAL,
    )
    # Reinforced metallic battering-ram forehead crest shield
    head.add_tapered_box(
        -6.6, 6.6, 2.4, 8.4, -2.6,
        -3.6, 3.6, 3.6, 10.6, 4.4,
        uv_side=UV_METAL, uv_top=UV_TEAM, uv_front=UV_TEAM,
    )
    # Fierce glowing Void visor cracks & central eye gem on ram prow
    head.add_octahedron(2.1, 1.8, center=(0.0, 1.6, 8.2), uv_rect=UV_GLOW)
    head.add_ellipsoid(1.3, 0.72, 0.85, center=(3.4, 1.4, 6.0), lat_segs=4, lon_segs=6, uv_rect=UV_GLOW)
    head.add_ellipsoid(1.3, 0.72, 0.85, center=(-3.4, 1.4, 6.0), lat_segs=4, lon_segs=6, uv_rect=UV_GLOW)
    # Twin huge forward-swept curved Void battering horns
    for sx in (-1.0, 1.0):
        head.add_limb((sx * 5.6, 2.8, 2.0), (sx * 8.4, 4.2, 7.6), r0=2.3, r1=1.65, sides=6, uv_side=UV_PRIMARY)
        head.add_limb((sx * 8.4, 4.2, 7.6), (sx * 5.8, 2.2, 13.4), r0=1.62, r1=0.32, sides=6, uv_side=UV_METAL)
        head.add_octahedron(0.95, 1.2, center=(sx * 6.8, 3.2, 10.5), uv_rect=UV_GLOW)
        # Lower armored pincers / mandibles flanking impact ram
        head.add_limb((sx * 6.2, -2.2, 3.6), (sx * 7.8, -3.2, 8.4), r0=1.55, r1=1.05, sides=5, uv_side=UV_METAL)
        head.add_limb((sx * 7.8, -3.2, 8.4), (sx * 4.2, -2.8, 12.2), r0=1.0, r1=0.25, sides=5, uv_side=UV_METAL)

    head.children.append(PieceMesh("flare", (0.0, 1.0, 11.4)))
    torso.children.append(head)
    base.children.append(torso)

    # --- 6 Articulated Chitinous Legs (exact world y = 0.0) ---
    leg_configs = [
        ("legl1", (9.6, 9.8, 7.8), (6.8, 3.8, 4.6), (9.8, -9.8, 8.2)),
        ("legr1", (-9.6, 9.8, 7.8), (-6.8, 3.8, 4.6), (-9.8, -9.8, 8.2)),
        ("legl2", (11.2, 9.8, -0.5), (7.8, 4.4, 0.0), (11.2, -9.8, 0.2)),
        ("legr2", (-11.2, 9.8, -0.5), (-7.8, 4.4, 0.0), (-11.2, -9.8, 0.2)),
        ("legl3", (9.6, 9.8, -9.0), (6.8, 4.2, -4.4), (9.8, -9.8, -8.4)),
        ("legr3", (-9.6, 9.8, -9.0), (-6.8, 4.2, -4.4), (-9.8, -9.8, -8.4)),
    ]
    for name, off, knee, foot in leg_configs:
        base.children.append(_make_insect_leg(name, off, knee, foot))

    return base, 28.0, 32.0, (0.0, 16.0, 1.2)


# ---------------------------------------------------------------------------
# BAR UnitDef & LUS Script Generators
# ---------------------------------------------------------------------------

COMMON_SOUNDS = """\t\tsounds = {
\t\t\tcanceldestruct = "cancel2",
\t\t\tunderattack = "warning1",
\t\t\tcant = {
\t\t\t\t[1] = "cantdo4",
\t\t\t},
\t\t\tcount = {
\t\t\t\t[1] = "count6",
\t\t\t\t[2] = "count5",
\t\t\t\t[3] = "count4",
\t\t\t\t[4] = "count3",
\t\t\t\t[5] = "count2",
\t\t\t\t[6] = "count1",
\t\t\t},
\t\t\tok = {
\t\t\t\t[1] = "kbarmmov",
\t\t\t},
\t\t\tselect = {
\t\t\t\t[1] = "kbarmsel",
\t\t\t},
\t\t},"""


def _format_unitdef(
    unit_id: str,
    name: str,
    description: str,
    footprint: int,
    health: int,
    speed: int,
    movementclass: str,
    explodeas: str,
    selfdestructas: str,
    col_offset: str,
    col_scale: str,
    metalcost: int,
    energycost: int,
    buildtime: int,
    minion_type: str,
    bounty_metal: int,
    weapon_key: str,
    weapon_block: str,
    sightdistance: int = 580,
) -> str:
    return f"""return {{
\t{unit_id} = {{
\t\tbuildpic = "{unit_id}.dds",
\t\tbuildtime = {buildtime},
\t\tcanmove = true,
\t\tcapturable = false,
\t\tcollisionvolumeoffsets = "{col_offset}",
\t\tcollisionvolumescales = "{col_scale}",
\t\tcollisionvolumetype = "Box",
\t\tcorpse = "",
\t\tdescription = "{description}",
\t\tenergycost = {energycost},
\t\texplodeas = "{explodeas}",
\t\tfootprintx = {footprint},
\t\tfootprintz = {footprint},
\t\thealth = {health},
\t\tidleautoheal = 0,
\t\tmaxacc = 0.2,
\t\tmaxdec = 0.3,
\t\tmaxslope = 36,
\t\tmaxwaterdepth = 24,
\t\tmetalcost = {metalcost},
\t\tmovementclass = "{movementclass}",
\t\tmovestate = 1,
\t\tname = "{name}",
\t\tnochasecategory = "VTOL",
\t\tobjectname = "{unit_id}.s3o",
\t\treclaimable = false,
\t\tscript = "{unit_id}.lua",
\t\tseismicsignature = 0,
\t\tselfdestructas = "{selfdestructas}",
\t\tsightdistance = {sightdistance},
\t\tspeed = {speed},
\t\tturninplace = true,
\t\tturninplaceanglelimit = 140,
\t\tturninplacespeedlimit = 2.0,
\t\tturnrate = 900,
\t\tcustomparams = {{
\t\t\tbounty_metal = "{bounty_metal}",
\t\t\tis_lane_minion = "1",
\t\t\tmoba_minion_type = "{minion_type}",
\t\t\tmodel_author = "Within Reason MOBA Pack",
\t\t\ttechlevel = 1,
\t\t\tunitgroup = "weapon",
\t\t}},
{COMMON_SOUNDS}
\t\tweapondefs = {{
{weapon_block}
\t\t}},
\t\tweapons = {{
\t\t\t[1] = {{
\t\t\t\tbadtargetcategory = "VTOL",
\t\t\t\tdef = "{weapon_key.upper()}",
\t\t\t\tonlytargetcategory = "NOTSUB",
\t\t\t}},
\t\t}},
\t}},
}}
"""


UNITDEFS: Dict[str, str] = {
    "zzz_moba_minion_melee": _format_unitdef(
        unit_id="zzz_moba_minion_melee",
        name="Melee Minion",
        description="Frontline armored lane minion wielding shield and plasma halberd",
        footprint=2,
        health=560,
        speed=82,
        movementclass="BOT2",
        explodeas="smallExplosionGeneric",
        selfdestructas="smallExplosionGenericSelfd",
        col_offset="0 12 0",
        col_scale="22 24 22",
        metalcost=60,
        energycost=300,
        buildtime=800,
        minion_type="melee",
        bounty_metal=21,
        sightdistance=580,
        weapon_key="minion_halberd",
        weapon_block="""\t\t\tminion_halberd = {
\t\t\t\tareaofeffect = 12,
\t\t\t\tavoidfeature = false,
\t\t\t\tcorethickness = 0.35,
\t\t\t\tcraterareaofeffect = 0,
\t\t\t\tcraterboost = 0,
\t\t\t\tcratermult = 0,
\t\t\t\tduration = 0.05,
\t\t\t\tedgeeffectiveness = 0.2,
\t\t\t\texplosiongenerator = "custom:plasmahit-small",
\t\t\t\timpulsefactor = 0,
\t\t\t\tlaserflaresize = 5,
\t\t\t\tname = "Plasma Halberd",
\t\t\t\tnoselfdamage = true,
\t\t\t\trange = 125,
\t\t\t\treloadtime = 1.10,
\t\t\t\trgbcolor = "0.45 0.90 1.0",
\t\t\t\tsoundhitwet = "sizzle",
\t\t\t\tsoundstart = "lasrfir1",
\t\t\t\tthickness = 3.0,
\t\t\t\ttolerance = 10000,
\t\t\t\tturret = true,
\t\t\t\tweapontype = "LaserCannon",
\t\t\t\tweaponvelocity = 850,
\t\t\t\tdamage = {
\t\t\t\t\tdefault = 24,
\t\t\t\t\tsubs = 5,
\t\t\t\t},
\t\t\t},""",
    ),
    "zzz_moba_minion_caster": _format_unitdef(
        unit_id="zzz_moba_minion_caster",
        name="Caster Minion",
        description="Backline arcane lane minion firing glowing energy bolts",
        footprint=2,
        health=340,
        speed=82,
        movementclass="BOT2",
        explodeas="smallExplosionGeneric",
        selfdestructas="smallExplosionGenericSelfd",
        col_offset="0 13 0",
        col_scale="20 26 20",
        metalcost=45,
        energycost=250,
        buildtime=700,
        minion_type="caster",
        bounty_metal=14,
        sightdistance=680,
        weapon_key="minion_arcane_bolt",
        weapon_block="""\t\t\tminion_arcane_bolt = {
\t\t\t\tareaofeffect = 14,
\t\t\t\tavoidfeature = false,
\t\t\t\tavoidfriendly = false,
\t\t\t\tavoidneutral = false,
\t\t\t\tcollidefriendly = false,
\t\t\t\tcorethickness = 0.35,
\t\t\t\tcraterareaofeffect = 0,
\t\t\t\tcraterboost = 0,
\t\t\t\tcratermult = 0,
\t\t\t\tduration = 0.08,
\t\t\t\tedgeeffectiveness = 0.2,
\t\t\t\texplosiongenerator = "custom:plasmahit-small",
\t\t\t\tfiretolerance = 32768,
\t\t\t\timpulsefactor = 0,
\t\t\t\tlaserflaresize = 6,
\t\t\t\tname = "Arcane Bolt",
\t\t\t\tnoselfdamage = true,
\t\t\t\trange = 390,
\t\t\t\treloadtime = 1.30,
\t\t\t\trgbcolor = "0.55 0.85 1.0",
\t\t\t\tsoundhitwet = "sizzle",
\t\t\t\tsoundstart = "lasrfir3",
\t\t\t\tthickness = 2.8,
\t\t\t\ttolerance = 16000,
\t\t\t\tturret = true,
\t\t\t\tweapontype = "LaserCannon",
\t\t\t\tweaponvelocity = 760,
\t\t\t\tdamage = {
\t\t\t\t\tdefault = 34,
\t\t\t\t\tsubs = 5,
\t\t\t\t},
\t\t\t},""",
    ),
    "zzz_moba_minion_cannon": _format_unitdef(
        unit_id="zzz_moba_minion_cannon",
        name="Siege Cannon Minion",
        description="Heavy wheeled siege carriage firing explosive brass cannon shells",
        footprint=3,
        health=1200,
        speed=76,
        movementclass="BOT3",
        explodeas="mediumExplosionGeneric",
        selfdestructas="mediumExplosionGenericSelfd",
        col_offset="0 13 0",
        col_scale="30 26 36",
        metalcost=160,
        energycost=900,
        buildtime=1800,
        minion_type="cannon",
        bounty_metal=60,
        sightdistance=740,
        weapon_key="minion_siege_cannon",
        weapon_block="""\t\t\tminion_siege_cannon = {
\t\t\t\tareaofeffect = 24,
\t\t\t\tavoidfeature = false,
\t\t\t\tavoidfriendly = false,
\t\t\t\tavoidneutral = false,
\t\t\t\tcollidefriendly = false,
\t\t\t\tcraterareaofeffect = 0,
\t\t\t\tcraterboost = 0,
\t\t\t\tcratermult = 0,
\t\t\t\tedgeeffectiveness = 0.25,
\t\t\t\texplosiongenerator = "custom:plasmahit-small",
\t\t\t\tfiretolerance = 32768,
\t\t\t\timpulsefactor = 0.123,
\t\t\t\tname = "Siege Cannon Shell",
\t\t\t\tnoselfdamage = true,
\t\t\t\trange = 450,
\t\t\t\treloadtime = 1.80,
\t\t\t\trgbcolor = "1.0 0.80 0.30",
\t\t\t\tsoundhitwet = "sizzle",
\t\t\t\tsoundstart = "cannon1",
\t\t\t\ttolerance = 16000,
\t\t\t\tturret = true,
\t\t\t\tweapontype = "Cannon",
\t\t\t\tweaponvelocity = 440,
\t\t\t\tdamage = {
\t\t\t\t\tdefault = 92,
\t\t\t\t\tsubs = 5,
\t\t\t\t},
\t\t\t},""",
    ),
    "zzz_moba_minion_super": _format_unitdef(
        unit_id="zzz_moba_minion_super",
        name="Super Minion",
        description="Towering armored juggernaut minion with twin siege hammer-fists",
        footprint=3,
        health=3200,
        speed=78,
        movementclass="BOT3",
        explodeas="mediumExplosionGeneric",
        selfdestructas="mediumExplosionGenericSelfd",
        col_offset="0 19 0",
        col_scale="36 38 30",
        metalcost=280,
        energycost=1600,
        buildtime=2800,
        minion_type="super",
        bounty_metal=90,
        sightdistance=580,
        weapon_key="minion_super_smash",
        weapon_block="""\t\t\tminion_super_smash = {
\t\t\t\tareaofeffect = 32,
\t\t\t\tavoidfeature = false,
\t\t\t\tcorethickness = 0.4,
\t\t\t\tcraterareaofeffect = 0,
\t\t\t\tcraterboost = 0,
\t\t\t\tcratermult = 0,
\t\t\t\tduration = 0.06,
\t\t\t\tedgeeffectiveness = 0.3,
\t\t\t\texplosiongenerator = "custom:laserhit-medium-blue",
\t\t\t\timpulsefactor = 0.2,
\t\t\t\tlaserflaresize = 7,
\t\t\t\tname = "Siege Hammer Smash",
\t\t\t\tnoselfdamage = true,
\t\t\t\trange = 155,
\t\t\t\treloadtime = 1.15,
\t\t\t\trgbcolor = "1.0 0.78 0.25",
\t\t\t\tsoundhitwet = "sizzle",
\t\t\t\tsoundstart = "cannon1",
\t\t\t\tthickness = 4.2,
\t\t\t\ttolerance = 10000,
\t\t\t\tturret = true,
\t\t\t\tweapontype = "LaserCannon",
\t\t\t\tweaponvelocity = 900,
\t\t\t\tdamage = {
\t\t\t\t\tdefault = 145,
\t\t\t\t\tsubs = 5,
\t\t\t\t},
\t\t\t},""",
    ),
    "zzz_moba_herald_ram": _format_unitdef(
        unit_id="zzz_moba_herald_ram",
        name="Rift Herald Siege Ram",
        description="Void-armored allied siege ram with devastating battering charge",
        footprint=3,
        health=5500,
        speed=92,
        movementclass="BOT3",
        explodeas="mediumExplosionGeneric",
        selfdestructas="mediumExplosionGenericSelfd",
        col_offset="0 16 0",
        col_scale="40 32 42",
        metalcost=350,
        energycost=2200,
        buildtime=3600,
        minion_type="herald_ram",
        bounty_metal=100,
        sightdistance=580,
        weapon_key="herald_battering_ram",
        weapon_block="""\t\t\therald_battering_ram = {
\t\t\t\tareaofeffect = 36,
\t\t\t\tavoidfeature = false,
\t\t\t\tcorethickness = 0.4,
\t\t\t\tcraterareaofeffect = 0,
\t\t\t\tcraterboost = 0,
\t\t\t\tcratermult = 0,
\t\t\t\tduration = 0.07,
\t\t\t\tedgeeffectiveness = 0.3,
\t\t\t\texplosiongenerator = "custom:plasmahit-small",
\t\t\t\timpulsefactor = 0.3,
\t\t\t\tlaserflaresize = 8,
\t\t\t\tname = "Void Battering Charge",
\t\t\t\tnoselfdamage = true,
\t\t\t\trange = 140,
\t\t\t\treloadtime = 1.35,
\t\t\t\trgbcolor = "0.85 0.30 1.0",
\t\t\t\tsoundhitwet = "sizzle",
\t\t\t\tsoundstart = "cannon1",
\t\t\t\tthickness = 4.6,
\t\t\t\ttolerance = 10000,
\t\t\t\tturret = true,
\t\t\t\tweapontype = "LaserCannon",
\t\t\t\tweaponvelocity = 860,
\t\t\t\tdamage = {
\t\t\t\t\tdefault = 320,
\t\t\t\t\tsubs = 5,
\t\t\t\t},
\t\t\t},""",
    ),
}


LUS_SCRIPTS: Dict[str, str] = {
    "zzz_moba_minion_melee": """local base = piece("base")
local torso = piece("torso")
local head = piece("head")
local arml = piece("arml")
local armr = piece("armr")
local flare = piece("flare")
local legl = piece("legl")
local legr = piece("legr")

local SIG_MOVE = 1
local SIG_AIM = 2
local SIG_ATTACK = 4
local isAttacking = false

local function ResetPose()
\tTurn(legl, x_axis, 0, math.rad(280))
\tTurn(legr, x_axis, 0, math.rad(280))
\tMove(torso, y_axis, 0, 14)
\tTurn(torso, y_axis, 0, math.rad(200))
\tTurn(torso, x_axis, 0, math.rad(200))
\tif not isAttacking then
\t\tTurn(arml, x_axis, 0, math.rad(240))
\t\tTurn(armr, x_axis, 0, math.rad(240))
\tend
end

local function Walk()
\tSignal(SIG_MOVE)
\tSetSignalMask(SIG_MOVE)
\tlocal step = 0
\twhile true do
\t\tlocal dir = (step % 2 == 0) and 1 or -1
\t\tTurn(legl, x_axis, math.rad(34 * dir), math.rad(320))
\t\tTurn(legr, x_axis, math.rad(-34 * dir), math.rad(320))
\t\tMove(torso, y_axis, 1.4, 16)
\t\tTurn(torso, y_axis, math.rad(8 * dir), math.rad(120))
\t\tif not isAttacking then
\t\t\tTurn(arml, x_axis, math.rad(-16 * dir), math.rad(180))
\t\t\tTurn(armr, x_axis, math.rad(18 * dir), math.rad(180))
\t\tend
\t\tSleep(190)
\t\tMove(torso, y_axis, -0.4, 16)
\t\tSleep(110)
\t\tstep = step + 1
\tend
end

local function CleaveSwing()
\tSignal(SIG_ATTACK)
\tSetSignalMask(SIG_ATTACK)
\tisAttacking = true
\tTurn(armr, x_axis, math.rad(-78), math.rad(560))
\tTurn(torso, x_axis, math.rad(-10), math.rad(240))
\tSleep(130)
\tTurn(armr, x_axis, math.rad(52), math.rad(720))
\tTurn(torso, x_axis, math.rad(14), math.rad(320))
\tSleep(160)
\tTurn(armr, x_axis, 0, math.rad(320))
\tTurn(torso, x_axis, 0, math.rad(240))
\tSleep(140)
\tisAttacking = false
end

function script.Create()
end

function script.StartMoving()
\tStartThread(Walk)
end

function script.StopMoving()
\tSignal(SIG_MOVE)
\tResetPose()
end

function script.AimFromWeapon1()
\treturn torso
end

function script.QueryWeapon1()
\treturn flare
end

function script.AimWeapon1(heading, pitch)
\tSignal(SIG_AIM)
\tSetSignalMask(SIG_AIM)
\tTurn(torso, y_axis, heading, math.rad(320))
\tWaitForTurn(torso, y_axis)
\treturn true
end

function script.FireWeapon1()
\tStartThread(CleaveSwing)
end

function script.Killed(recentDamage, maxHealth)
\tExplode(head, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\tExplode(arml, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tExplode(armr, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tExplode(torso, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\tExplode(legl, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tExplode(legr, SFX.SHATTER + SFX.NO_HEATCLOUD)
\treturn 0
end
""",
    "zzz_moba_minion_caster": """local base = piece("base")
local torso = piece("torso")
local head = piece("head")
local mantle = piece("mantle")
local arml = piece("arml")
local armr = piece("armr")
local flare = piece("flare")

local SIG_MOVE = 1
local SIG_AIM = 2
local SIG_CAST = 4

local function HoverBob()
\twhile true do
\t\tMove(torso, y_axis, 1.8, 3.6)
\t\tMove(mantle, y_axis, 0.9, 2.2)
\t\tWaitForMove(torso, y_axis)
\t\tMove(torso, y_axis, -0.4, 3.6)
\t\tMove(mantle, y_axis, -0.6, 2.2)
\t\tWaitForMove(torso, y_axis)
\tend
end

local function Glide()
\tSignal(SIG_MOVE)
\tSetSignalMask(SIG_MOVE)
\tTurn(torso, x_axis, math.rad(10), math.rad(120))
\tTurn(mantle, x_axis, math.rad(-14), math.rad(140))
end

local function CastThrust()
\tSignal(SIG_CAST)
\tSetSignalMask(SIG_CAST)
\tTurn(armr, x_axis, math.rad(-32), math.rad(460))
\tTurn(arml, x_axis, math.rad(-22), math.rad(360))
\tMove(armr, z_axis, 2.8, 28)
\tSleep(140)
\tTurn(armr, x_axis, 0, math.rad(220))
\tTurn(arml, x_axis, 0, math.rad(180))
\tMove(armr, z_axis, 0, 14)
end

function script.Create()
\tStartThread(HoverBob)
end

function script.StartMoving()
\tStartThread(Glide)
end

function script.StopMoving()
\tSignal(SIG_MOVE)
\tTurn(torso, x_axis, 0, math.rad(140))
\tTurn(mantle, x_axis, 0, math.rad(140))
end

function script.AimFromWeapon1()
\treturn torso
end

function script.QueryWeapon1()
\treturn flare
end

function script.AimWeapon1(heading, pitch)
\tSignal(SIG_AIM)
\tSetSignalMask(SIG_AIM)
\tTurn(torso, y_axis, heading, math.rad(300))
\tTurn(armr, x_axis, -pitch * 0.4, math.rad(220))
\tWaitForTurn(torso, y_axis)
\treturn true
end

function script.FireWeapon1()
\tStartThread(CastThrust)
end

function script.Killed(recentDamage, maxHealth)
\tExplode(head, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\tExplode(mantle, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tExplode(arml, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tExplode(armr, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\tExplode(torso, SFX.SHATTER + SFX.NO_HEATCLOUD)
\treturn 0
end
""",
    "zzz_moba_minion_cannon": """local base = piece("base")
local wheelfl = piece("wheelfl")
local wheelfr = piece("wheelfr")
local wheelrl = piece("wheelrl")
local wheelrr = piece("wheelrr")
local turret = piece("turret")
local barrel = piece("barrel")
local flare = piece("flare")

local SIG_AIM = 2
local SIG_RESTORE = 4

local function RestoreAfterDelay()
\tSignal(SIG_RESTORE)
\tSetSignalMask(SIG_RESTORE)
\tSleep(3200)
\tTurn(turret, y_axis, 0, math.rad(100))
\tTurn(barrel, x_axis, 0, math.rad(80))
end

local function RecoilBarrel()
\tMove(barrel, z_axis, -4.4, 52)
\tSleep(130)
\tMove(barrel, z_axis, 0, 12)
end

function script.Create()
end

function script.StartMoving()
\tSpin(wheelfl, x_axis, math.rad(340), math.rad(420))
\tSpin(wheelfr, x_axis, math.rad(340), math.rad(420))
\tSpin(wheelrl, x_axis, math.rad(266), math.rad(340))
\tSpin(wheelrr, x_axis, math.rad(266), math.rad(340))
end

function script.StopMoving()
\tStopSpin(wheelfl, x_axis, math.rad(360))
\tStopSpin(wheelfr, x_axis, math.rad(360))
\tStopSpin(wheelrl, x_axis, math.rad(280))
\tStopSpin(wheelrr, x_axis, math.rad(280))
end

function script.AimFromWeapon1()
\treturn turret
end

function script.QueryWeapon1()
\treturn flare
end

function script.AimWeapon1(heading, pitch)
\tSignal(SIG_AIM)
\tSetSignalMask(SIG_AIM)
\tTurn(turret, y_axis, heading, math.rad(170))
\tTurn(barrel, x_axis, -pitch, math.rad(120))
\tWaitForTurn(turret, y_axis)
\tWaitForTurn(barrel, x_axis)
\tStartThread(RestoreAfterDelay)
\treturn true
end

function script.FireWeapon1()
\tStartThread(RecoilBarrel)
end

function script.Killed(recentDamage, maxHealth)
\tExplode(barrel, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\tExplode(turret, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\tExplode(wheelfl, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tExplode(wheelfr, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tExplode(wheelrl, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tExplode(wheelrr, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tExplode(base, SFX.SHATTER + SFX.NO_HEATCLOUD)
\treturn 0
end
""",
    "zzz_moba_minion_super": """local base = piece("base")
local torso = piece("torso")
local head = piece("head")
local aura_ring = piece("aura_ring")
local arml = piece("arml")
local armr = piece("armr")
local flare = piece("flare")
local legl = piece("legl")
local legr = piece("legr")

local SIG_MOVE = 1
local SIG_AIM = 2
local SIG_ATTACK = 4
local isAttacking = false

local function StompWalk()
\tSignal(SIG_MOVE)
\tSetSignalMask(SIG_MOVE)
\tlocal step = 0
\twhile true do
\t\tlocal dir = (step % 2 == 0) and 1 or -1
\t\tTurn(legl, x_axis, math.rad(28 * dir), math.rad(180))
\t\tTurn(legr, x_axis, math.rad(-28 * dir), math.rad(180))
\t\tMove(torso, y_axis, 1.8, 12)
\t\tTurn(torso, y_axis, math.rad(6 * dir), math.rad(90))
\t\tif not isAttacking then
\t\t\tTurn(arml, x_axis, math.rad(-18 * dir), math.rad(140))
\t\t\tTurn(armr, x_axis, math.rad(18 * dir), math.rad(140))
\t\tend
\t\tSleep(270)
\t\tMove(torso, y_axis, -0.8, 18)
\t\tSleep(150)
\t\tstep = step + 1
\tend
end

local function DoubleSmash()
\tSignal(SIG_ATTACK)
\tSetSignalMask(SIG_ATTACK)
\tisAttacking = true
\tTurn(arml, x_axis, math.rad(-82), math.rad(460))
\tTurn(armr, x_axis, math.rad(-82), math.rad(460))
\tTurn(torso, x_axis, math.rad(-12), math.rad(180))
\tSleep(180)
\tTurn(arml, x_axis, math.rad(48), math.rad(680))
\tTurn(armr, x_axis, math.rad(48), math.rad(680))
\tTurn(torso, x_axis, math.rad(18), math.rad(280))
\tSleep(190)
\tTurn(arml, x_axis, 0, math.rad(240))
\tTurn(armr, x_axis, 0, math.rad(240))
\tTurn(torso, x_axis, 0, math.rad(180))
\tSleep(150)
\tisAttacking = false
end

function script.Create()
\tSpin(aura_ring, z_axis, math.rad(55))
end

function script.StartMoving()
\tStartThread(StompWalk)
end

function script.StopMoving()
\tSignal(SIG_MOVE)
\tTurn(legl, x_axis, 0, math.rad(200))
\tTurn(legr, x_axis, 0, math.rad(200))
\tMove(torso, y_axis, 0, 12)
\tTurn(torso, y_axis, 0, math.rad(160))
\tTurn(torso, x_axis, 0, math.rad(160))
\tif not isAttacking then
\t\tTurn(arml, x_axis, 0, math.rad(180))
\t\tTurn(armr, x_axis, 0, math.rad(180))
\tend
end

function script.AimFromWeapon1()
\treturn torso
end

function script.QueryWeapon1()
\treturn flare
end

function script.AimWeapon1(heading, pitch)
\tSignal(SIG_AIM)
\tSetSignalMask(SIG_AIM)
\tTurn(torso, y_axis, heading, math.rad(240))
\tWaitForTurn(torso, y_axis)
\treturn true
end

function script.FireWeapon1()
\tStartThread(DoubleSmash)
end

function script.Killed(recentDamage, maxHealth)
\tExplode(aura_ring, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\tExplode(head, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\tExplode(arml, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tExplode(armr, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tExplode(torso, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\tExplode(legl, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tExplode(legr, SFX.SHATTER + SFX.NO_HEATCLOUD)
\treturn 0
end
""",
    "zzz_moba_herald_ram": """local base = piece("base")
local torso = piece("torso")
local head = piece("head")
local eye = piece("eye")
local flare = piece("flare")
local legl1 = piece("legl1")
local legl2 = piece("legl2")
local legl3 = piece("legl3")
local legr1 = piece("legr1")
local legr2 = piece("legr2")
local legr3 = piece("legr3")

local SIG_MOVE = 1
local SIG_AIM = 2
local SIG_ATTACK = 4

local function PulseEye()
\twhile true do
\t\tMove(eye, y_axis, 1.1, 2.6)
\t\tWaitForMove(eye, y_axis)
\t\tMove(eye, y_axis, -0.5, 2.6)
\t\tWaitForMove(eye, y_axis)
\tend
end

local function TripodWalk()
\tSignal(SIG_MOVE)
\tSetSignalMask(SIG_MOVE)
\tlocal step = 0
\twhile true do
\t\tlocal dir = (step % 2 == 0) and 1 or -1
\t\tTurn(legl1, y_axis, math.rad(18 * dir), math.rad(220))
\t\tTurn(legr2, y_axis, math.rad(-18 * dir), math.rad(220))
\t\tTurn(legl3, y_axis, math.rad(18 * dir), math.rad(220))
\t\tTurn(legr1, y_axis, math.rad(-18 * dir), math.rad(220))
\t\tTurn(legl2, y_axis, math.rad(18 * dir), math.rad(220))
\t\tTurn(legr3, y_axis, math.rad(-18 * dir), math.rad(220))
\t\tMove(torso, y_axis, 1.3, 14)
\t\tSleep(170)
\t\tMove(torso, y_axis, -0.4, 14)
\t\tSleep(110)
\t\tstep = step + 1
\tend
end

local function RamCharge()
\tSignal(SIG_ATTACK)
\tSetSignalMask(SIG_ATTACK)
\tMove(torso, z_axis, -4.0, 26)
\tTurn(head, x_axis, math.rad(-18), math.rad(240))
\tSleep(160)
\tMove(torso, z_axis, 5.5, 68)
\tTurn(head, x_axis, math.rad(22), math.rad(420))
\tSleep(190)
\tMove(torso, z_axis, 0, 24)
\tTurn(head, x_axis, 0, math.rad(180))
end

function script.Create()
\tStartThread(PulseEye)
end

function script.StartMoving()
\tStartThread(TripodWalk)
end

function script.StopMoving()
\tSignal(SIG_MOVE)
\tTurn(legl1, y_axis, 0, math.rad(240))
\tTurn(legl2, y_axis, 0, math.rad(240))
\tTurn(legl3, y_axis, 0, math.rad(240))
\tTurn(legr1, y_axis, 0, math.rad(240))
\tTurn(legr2, y_axis, 0, math.rad(240))
\tTurn(legr3, y_axis, 0, math.rad(240))
\tMove(torso, y_axis, 0, 14)
end

function script.AimFromWeapon1()
\treturn head
end

function script.QueryWeapon1()
\treturn flare
end

function script.AimWeapon1(heading, pitch)
\tSignal(SIG_AIM)
\tSetSignalMask(SIG_AIM)
\tTurn(torso, y_axis, heading * 0.4, math.rad(220))
\tTurn(head, y_axis, heading * 0.6, math.rad(260))
\tWaitForTurn(head, y_axis)
\treturn true
end

function script.FireWeapon1()
\tStartThread(RamCharge)
end

function script.Killed(recentDamage, maxHealth)
\tExplode(eye, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\tExplode(head, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\tExplode(torso, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\tExplode(legl1, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tExplode(legl2, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tExplode(legl3, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tExplode(legr1, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tExplode(legr2, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tExplode(legr3, SFX.SHATTER + SFX.NO_HEATCLOUD)
\treturn 0
end
""",
}


# ---------------------------------------------------------------------------
# Unit Specs & Palettes
# ---------------------------------------------------------------------------

MINION_SPECS: List[Dict[str, Any]] = [
    {
        "unit_id": "zzz_moba_minion_melee",
        "title": "Melee Minion",
        "subtitle": "HP 560 | SPD 82 | RNG 125 | DMG 24 | 2x2",
        "builder": build_minion_melee,
        "badge": "MELEE",
        "accent": (65, 195, 255),
        "tex_cfg": {
            "primary_rgb": (48, 56, 78),
            "secondary_rgb": (222, 184, 84),
            "glow_rgb": (78, 228, 255),
            "metal_rgb": (132, 144, 166),
            "style": "hextech",
            "use_teamcolor": True,
        },
        "yaw_deg": -36.0,
        "pitch_deg": 20.0,
    },
    {
        "unit_id": "zzz_moba_minion_caster",
        "title": "Caster Minion",
        "subtitle": "HP 340 | SPD 82 | RNG 390 | DMG 34 | 2x2",
        "builder": build_minion_caster,
        "badge": "CASTER",
        "accent": (90, 210, 255),
        "tex_cfg": {
            "primary_rgb": (44, 52, 82),
            "secondary_rgb": (232, 192, 92),
            "glow_rgb": (108, 232, 255),
            "metal_rgb": (168, 146, 94),
            "style": "hextech",
            "use_teamcolor": True,
        },
        "yaw_deg": -34.0,
        "pitch_deg": 18.0,
    },
    {
        "unit_id": "zzz_moba_minion_cannon",
        "title": "Siege Cannon Minion",
        "subtitle": "HP 1200 | SPD 76 | RNG 450 | DMG 68 | 3x3",
        "builder": build_minion_cannon,
        "badge": "SIEGE",
        "accent": (245, 192, 74),
        "tex_cfg": {
            "primary_rgb": (76, 54, 42),
            "secondary_rgb": (232, 186, 84),
            "glow_rgb": (255, 204, 72),
            "metal_rgb": (166, 134, 78),
            "style": "hextech",
            "use_teamcolor": True,
        },
        "yaw_deg": -40.0,
        "pitch_deg": 22.0,
    },
    {
        "unit_id": "zzz_moba_minion_super",
        "title": "Super Minion",
        "subtitle": "HP 3200 | SPD 78 | RNG 155 | DMG 145 | 3x3",
        "builder": build_minion_super,
        "badge": "SUPER",
        "accent": (255, 198, 66),
        "tex_cfg": {
            "primary_rgb": (54, 60, 82),
            "secondary_rgb": (244, 198, 76),
            "glow_rgb": (255, 214, 92),
            "metal_rgb": (158, 152, 142),
            "style": "hextech",
            "use_teamcolor": True,
        },
        "yaw_deg": -36.0,
        "pitch_deg": 18.0,
    },
    {
        "unit_id": "zzz_moba_herald_ram",
        "title": "Rift Herald Siege Ram",
        "subtitle": "HP 5500 | SPD 92 | RNG 140 | DMG 320 | 3x3",
        "builder": build_herald_ram,
        "badge": "HERALD",
        "accent": (196, 88, 255),
        "tex_cfg": {
            "primary_rgb": (38, 24, 58),
            "secondary_rgb": (182, 86, 255),
            "glow_rgb": (224, 88, 255),
            "metal_rgb": (86, 72, 112),
            "style": "void",
            "use_teamcolor": True,
        },
        "yaw_deg": -42.0,
        "pitch_deg": 24.0,
    },
]


# ---------------------------------------------------------------------------
# Extra Consistency Verification
# ---------------------------------------------------------------------------

def _verify_lus_and_textures(bundle: Dict[str, Any], root: PieceMesh) -> None:
    """Verify LUS script callbacks, piece names match S3O, texture channels, and DDS header."""
    unit_id = bundle["unit_id"]
    pieces = set(bundle["validation"]["pieces"].keys())
    lus_text = Path(bundle["lus"]).read_text(encoding="utf-8")

    required_callbacks = (
        "script.Create",
        "script.StartMoving",
        "script.StopMoving",
        "script.AimFromWeapon1",
        "script.QueryWeapon1",
        "script.AimWeapon1",
        "script.FireWeapon1",
        "script.Killed",
    )
    for cb in required_callbacks:
        if f"function {cb}(" not in lus_text:
            raise ValueError(f"{unit_id}: missing LUS callback {cb}")

    for pname in re.findall(r'piece\("([^"]+)"\)', lus_text):
        if pname not in pieces:
            raise ValueError(f"{unit_id}: LUS references unknown piece {pname!r} (available: {sorted(pieces)})")

    if "flare" in pieces and bundle["validation"]["pieces"]["flare"] != (0, 0):
        raise ValueError(f"{unit_id}: flare piece must have 0 verts/tris")

    im1 = np.array(Image.open(bundle["tex1"]).convert("RGBA"))
    im2 = np.array(Image.open(bundle["tex2"]).convert("RGBA"))
    if int(im1[:, :, 3].min()) != 0 or int(im1[:, :, 3].max()) < 200:
        raise ValueError(f"{unit_id}: unexpected tex1 teamcolor alpha range [{im1[:, :, 3].min()}..{im1[:, :, 3].max()}]")
    if int(im2[:, :, 3].min()) != 255 or int(im2[:, :, 2].max()) != 0:
        raise ValueError(f"{unit_id}: invalid tex2 B/A channels")

    dds_data = Path(bundle["dds"]).read_bytes()
    if len(dds_data) != 128 + 128 * 128 * 4:
        raise ValueError(f"{unit_id}: invalid DDS size {len(dds_data)}")
    magic = struct.unpack_from("<4s", dds_data, 0)[0]
    if magic != b"DDS ":
        raise ValueError(f"{unit_id}: bad DDS magic {magic!r}")

    # Report lowest/highest world vertex Y across geometry pieces to catch floating/sinking limbs
    def _collect_y(p: PieceMesh, py: float = 0.0) -> List[float]:
        cur_y = py + p.offset[1]
        vals = [v[1] + cur_y for v in p.vertices]
        for c in p.children:
            vals.extend(_collect_y(c, cur_y))
        return vals

    ys = _collect_y(root)
    bundle["min_y"] = min(ys)
    bundle["max_y"] = max(ys)


# ---------------------------------------------------------------------------
# Entrypoint
# ---------------------------------------------------------------------------

def build_all(pack_dir: Path, preview_out: Optional[Path] = None) -> List[Dict[str, Any]]:
    """Build all 5 lane minion bundles under `pack_dir` and optionally render a dual-team showcase PNG."""
    pack_dir = Path(pack_dir)
    results: List[Dict[str, Any]] = []
    cards: List[Image.Image] = []

    for spec in MINION_SPECS:
        uid = spec["unit_id"]
        root, radius, height, mid = spec["builder"]()
        bundle = write_unit_bundle(
            pack_dir=pack_dir,
            unit_id=uid,
            root=root,
            radius=radius,
            height=height,
            mid=mid,
            tex_cfg=spec["tex_cfg"],
            unitdef_lua=UNITDEFS[uid],
            lus_lua=LUS_SCRIPTS[uid],
            icon_accent_rgb=spec["accent"],
            badge=spec["badge"],
        )
        _verify_lus_and_textures(bundle, root)
        results.append(bundle)

        if preview_out is not None:
            v = bundle["validation"]
            sub = f"{spec['subtitle']}  |  {v['triangles']} tris"
            card = render_model_card(
                root=root,
                tex1_path=bundle["tex1"],
                tex2_path=bundle["tex2"],
                accent_rgb=spec["accent"],
                title=f"{spec['title']}  ({uid})",
                subtitle=sub,
                size=(560, 380),
                yaw_deg=spec["yaw_deg"],
                pitch_deg=spec["pitch_deg"],
                dual_team=True,
            )
            cards.append(card)

    if preview_out is not None and cards:
        render_showcase_sheet(
            cards=cards,
            out_path=preview_out,
            title="BAR MOBA — Lane Minions & Herald Siege Ram",
            subtitle="Dual-team teamcolor verification (Blue Side vs Red Side) | Hextech & Void procedural PBR-like atlases",
            cols=3,
        )

    return results


def main() -> None:
    results = build_all(DEFAULT_PACK_DIR, preview_out=DEFAULT_SHOWCASE_OUT)
    print(f"Built {len(results)} MOBA minion assets under {DEFAULT_PACK_DIR}:")
    for b in results:
        v = b["validation"]
        print(
            f"  [{b['unit_id']}] {v['summary']} | "
            f"y=[{b['min_y']:.2f}..{b['max_y']:.2f}] | "
            f"tex1={Path(b['tex1']).name} dds={Path(b['dds']).name}"
        )
    print(f"Showcase sheet written to: {DEFAULT_SHOWCASE_OUT}")


if __name__ == "__main__":
    main()
