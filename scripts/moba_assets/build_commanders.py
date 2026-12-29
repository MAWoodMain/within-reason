#!/usr/bin/env python3
"""
Generator & verifier for Within Reason's BAR MOBA Mode class-themed
Champion Commanders (hero-scale 3D models, articulated LUS scripts,
procedural texture atlases, DDS build icons and Lv 1-10 UnitDefs).

Builds under `mutators/moba-rift/`:
  1. `zzz_moba_com_marksman`   (+ lvl2..lvl10) - Valkyrie Rail-Sniper (Marksman)
  2. `zzz_moba_com_juggernaut` (+ lvl2..lvl10) - Colossus Siege-Titan (Juggernaut)
  3. `zzz_moba_com_mage`       (+ lvl2..lvl10) - Arcanist Spell-Archon (Battle Mage)
  4. `zzz_moba_com_support`    (+ lvl2..lvl10) - Seraphim Aegis-Warden (Vanguard Support)
  5. `zzz_moba_com_reaper`     (+ lvl2..lvl10) - Revenant Scytheblade (Reaper)
  6. `zzz_moba_com_tempest`    (+ lvl2..lvl10) - Voltaic Stormcaller (Tempest)
  7. `zzz_moba_com_marshal`    (+ lvl2..lvl10) - Suncrest Standard-Bearer (Marshal)

Usage:
  python3 scripts/moba_assets/build_commanders.py
  python3 scripts/moba_assets/build_commanders.py --preview /path/to/showcase_commanders.png
"""

from __future__ import annotations

import argparse
import math
import re
import struct
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
from PIL import Image

ROOT_DIR = Path(__file__).resolve().parent.parent.parent
DEFAULT_PACK_DIR = ROOT_DIR / "mutators" / "moba-rift"

if __package__ in (None, ""):
    sys.path.insert(0, str(ROOT_DIR))
    from scripts.moba_assets.com_marshal import build_com_marshal
    from scripts.moba_assets.com_reaper import build_com_reaper
    from scripts.moba_assets.com_tempest import build_com_tempest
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
    from .com_marshal import build_com_marshal
    from .com_reaper import build_com_reaper
    from .com_tempest import build_com_tempest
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
# Transform Helpers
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


# ---------------------------------------------------------------------------
# 1. MARKSMAN — "Valkyrie Rail-Sniper" (zzz_moba_com_marksman)
#    Sleek cyber-ranger sniper-mech, sweeping V-wing thruster stabilizers,
#    sniper-hood visor + targeting monocle, reverse-joint strider legs,
#    long twin-rail Gauss Sniper Rifle + left target-painter/D-Gun gauntlet.
#    Target height: ~50 elmos.
# ---------------------------------------------------------------------------

def build_com_marksman() -> Tuple[PieceMesh, float, float, Vec3]:
    """Valkyrie Rail-Sniper — sleek aerodynamic cyber-ranger marksman commander."""
    base = PieceMesh("base", (0.0, 0.0, 0.0))

    # --- Torso (world y = 24.5) ---
    torso = PieceMesh("torso", (0.0, 24.5, 0.0))

    # Sleek armored pelvis & tactical utility belt overlapping tops of legs cleanly
    torso.add_tapered_box(
        -5.0, 5.0, -3.8, 4.2, -4.2,
        -4.4, 4.4, -3.4, 3.8, 2.2,
        uv_side=UV_METAL, uv_top=UV_PRIMARY, uv_front=UV_PRIMARY,
    )
    # Tapered front codpiece / armored waist guard + glowing belt core
    torso.add_tapered_box(
        -1.6, 1.6, 3.8, 5.2, -5.2,
        -2.6, 2.6, 3.6, 4.8, 1.6,
        uv_side=UV_TEAM, uv_top=UV_METAL, uv_front=UV_TEAM,
    )
    torso.add_box(-1.3, 1.3, 0.6, 2.4, 4.2, 5.3, uv_side=UV_GLOW, uv_front=UV_GLOW)
    # Side hip tactical armor skirts / thruster pods
    for sx in (-1.0, 1.0):
        x0, x1 = (4.2, 6.6) if sx > 0 else (-6.6, -4.2)
        torso.add_tapered_box(
            x0, x1, -3.6, 3.4, -5.6,
            x0 * 0.88, x1 * 0.90, -2.8, 2.8, 1.8,
            uv_side=UV_PRIMARY, uv_top=UV_TEAM, uv_front=UV_TEAM,
        )
        # Rear cape/cloak tail-fins hanging cleanly behind hips
        torso.add_blade(
            (sx * 2.4, 1.0, -4.2),
            (sx * 5.0, -12.4, -9.8),
            width=3.6, thickness=0.9, normal_hint=(0.0, 0.3, -1.0), uv_rect=UV_TEAM,
        )

    # Tapered narrow cyber-waist pistons
    torso.add_prism(
        sides=8, r_bot=3.9, r_top=4.6, y_bot=1.8, y_top=6.2,
        uv_side=UV_METAL, uv_cap=UV_PRIMARY, phase=math.pi / 8.0,
    )
    # Sleek forward-canting V-tapered aerodynamic chest cuirass
    torso.add_tapered_box(
        -5.0, 5.0, -4.2, 4.4, 5.4,
        -7.4, 7.4, -5.2, 5.8, 13.6,
        uv_side=UV_PRIMARY, uv_top=UV_PRIMARY, uv_front=UV_PRIMARY,
    )
    # Angled brushed-titanium pectoral cowling with glowing power chevron
    for sx in (-1.0, 1.0):
        px0, px1 = (1.4, 7.0) if sx > 0 else (-7.0, -1.4)
        torso.add_tapered_box(
            px0 * 0.86, px1 * 0.88, 4.2, 6.2, 6.6,
            px0, px1, 4.8, 7.2, 13.0,
            uv_side=UV_TEAM, uv_top=UV_PRIMARY, uv_front=UV_TEAM,
        )
    # Glowing central sniper core sternum
    torso.add_octahedron(1.5, 2.6, center=(0.0, 10.0, 6.6), uv_rect=UV_GLOW)
    # High collar cowl & dorsal spine thruster block
    torso.add_tapered_box(
        -5.6, 5.6, -5.4, 3.8, 13.2,
        -4.6, 4.6, -5.8, 2.6, 15.8,
        uv_side=UV_METAL, uv_top=UV_PRIMARY, uv_front=UV_METAL,
    )
    torso.add_tapered_box(
        -4.4, 4.4, -8.8, -4.6, 5.6,
        -5.2, 5.2, -9.4, -4.8, 14.0,
        uv_side=UV_METAL, uv_top=UV_PRIMARY,
    )
    # Glowing back thruster core vent
    torso.add_prism(
        sides=6, r_bot=1.9, r_top=1.5, y_bot=-9.9, y_top=-8.4,
        center=(0.0, 10.0, 0.0), axis="z", uv_side=UV_GLOW, uv_cap=UV_GLOW,
    )

    # --- Sweeping V-Wing Thruster Stabilizers (`wings` child of torso) ---
    wings = PieceMesh("wings", (0.0, 12.2, -6.2))
    # Central armored wing-mount hinge spine
    wings.add_tapered_box(
        -3.8, 3.8, -3.2, 1.4, -2.6,
        -2.8, 2.8, -2.8, 1.0, 3.4,
        uv_side=UV_METAL, uv_top=UV_PRIMARY,
    )
    for sx in (-1.0, 1.0):
        # Primary soaring V-wing main spar (sweeps wide and high to world y ~ 51.5)
        wings.add_limb(
            (sx * 2.2, 1.0, -1.2),
            (sx * 16.5, 11.4, -8.5),
            r0=1.55, r1=0.95, sides=6, uv_side=UV_METAL,
        )
        # Main broad swept teamcolor wing fin
        wings.add_blade(
            (sx * 2.4, 1.2, -1.0),
            (sx * 21.5, 13.8, -11.2),
            width=6.8, thickness=1.4, normal_hint=(0.0, 0.4, 1.0), uv_rect=UV_TEAM,
        )
        # Sleek titanium leading edge blade
        wings.add_blade(
            (sx * 2.8, 2.6, -0.4),
            (sx * 23.0, 15.2, -10.5),
            width=2.8, thickness=1.1, normal_hint=(0.0, 0.3, 1.0), uv_rect=UV_PRIMARY,
        )
        # Glowing plasma stabilizer strip tucked along upper wing underside
        wings.add_blade(
            (sx * 4.5, 1.0, -2.0),
            (sx * 19.2, 11.8, -10.2),
            width=1.6, thickness=0.7, normal_hint=(0.0, 0.4, 1.0), uv_rect=UV_GLOW,
        )
        # Secondary lower swept aero-cloak fin fanning down-outward
        wings.add_blade(
            (sx * 2.6, -1.0, -1.5),
            (sx * 15.8, 1.8, -9.8),
            width=4.6, thickness=1.1, normal_hint=(0.0, 0.5, 1.0), uv_rect=UV_PRIMARY,
        )
        wings.add_blade(
            (sx * 3.0, -2.4, -2.0),
            (sx * 12.0, -7.8, -9.2),
            width=3.8, thickness=0.95, normal_hint=(0.0, 0.4, 1.0), uv_rect=UV_TEAM,
        )
        # Wingtip thruster nozzle pod
        wings.add_prism(
            sides=6, r_bot=1.4, r_top=0.9, y_bot=-2.2, y_top=1.8,
            center=(sx * 9.8, 6.0, -5.8), axis="z", uv_side=UV_METAL, uv_cap=UV_GLOW,
        )
    torso.children.append(wings)

    # --- Head: Sharp Sniper-Hood Visor + Glowing Targeting Monocle ---
    head = PieceMesh("head", (0.0, 14.8, 0.8))
    # Armored neck piston
    head.add_prism(sides=6, r_bot=2.1, r_top=1.8, y_bot=-1.2, y_top=1.8, uv_side=UV_METAL)
    # Sleek helmet cranium
    head.add_ellipsoid(3.4, 3.8, 4.0, center=(0.0, 4.2, 0.0), lat_segs=5, lon_segs=8, uv_rect=UV_PRIMARY)
    # Angular sniper face-mask & recessed visor band
    head.add_tapered_box(
        -2.6, 2.6, 1.2, 4.4, 1.4,
        -3.2, 3.2, 1.0, 4.6, 4.8,
        uv_side=UV_METAL, uv_top=UV_PRIMARY, uv_front=UV_METAL,
    )
    # Glowing main visor slit + enlarged right-eye cyber targeting monocle lens!
    head.add_box(-2.8, 2.8, 3.6, 4.5, 4.1, 5.0, uv_side=UV_GLOW, uv_front=UV_GLOW)
    head.add_prism(
        sides=8, r_bot=1.35, r_top=1.15, y_bot=4.3, y_top=5.9,
        center=(-1.35, 4.1, 0.0), axis="z", uv_side=UV_METAL, uv_cap=UV_GLOW,
    )
    # Sharp swept sniper-hood cowl arching forward over brow and tapering rearward
    head.add_tapered_box(
        -4.1, 4.1, -4.6, 3.6, 4.2,
        -3.0, 3.0, -5.8, 4.9, 7.6,
        uv_side=UV_TEAM, uv_top=UV_TEAM, uv_front=UV_TEAM,
    )
    head.add_blade(
        (0.0, 7.2, 3.2), (0.0, 9.6, -7.8),
        width=2.8, thickness=1.6, normal_hint=(0.0, 1.0, 0.0), uv_rect=UV_TEAM,
    )
    # Twin sleek rangefinder ear-antennae sweeping back
    for sx in (-1.0, 1.0):
        head.add_blade(
            (sx * 3.5, 4.2, -0.4), (sx * 4.8, 9.8, -5.6),
            width=1.4, thickness=0.65, normal_hint=(1.0, 0.0, 0.0), uv_rect=UV_METAL,
        )
    torso.children.append(head)

    # --- Right Arm (-X): Sleek Pauldron + Long Twin-Rail Gauss Sniper Rifle ---
    armr = PieceMesh("armr", (-7.8, 11.4, 0.4))
    # Layered aerodynamic shoulder pauldron
    armr.add_tapered_box(
        -4.6, 1.4, -3.8, 3.8, -0.6,
        -5.8, 0.8, -3.2, 3.4, 3.8,
        uv_side=UV_TEAM, uv_top=UV_TEAM, uv_front=UV_TEAM,
        transform=_rz_tf(22.0),
    )
    armr.add_blade(
        (-2.2, 3.6, -1.2), (-6.8, 6.2, -5.2),
        width=2.4, thickness=1.0, normal_hint=(0.0, 1.0, 0.0), uv_rect=UV_PRIMARY,
    )
    # Upper arm & braced sniper forearm positioned cleanly outside ribcage
    armr.add_limb((-1.2, 0.2, 0.0), (-3.4, -4.8, 1.8), r0=2.1, r1=1.7, sides=6, uv_side=UV_METAL)
    armr.add_ellipsoid(1.9, 1.9, 1.9, center=(-3.4, -4.8, 1.8), lat_segs=4, lon_segs=8, uv_rect=UV_PRIMARY)
    armr.add_limb((-3.4, -4.8, 1.8), (-3.6, -3.2, 8.2), r0=1.85, r1=1.95, sides=6, uv_side=UV_PRIMARY)
    # Armored trigger hand
    armr.add_box(-5.2, -2.0, -4.6, -1.8, 7.0, 10.2, uv_side=UV_METAL, uv_top=UV_METAL)

    # === LONG TWIN-RAIL GAUSS SNIPER RIFLE (spans z = -6.5 to +34.5!) ===
    rx_c, ry_c = -3.6, -1.4
    # Buttstock tucked cleanly under shoulder
    armr.add_tapered_box(
        rx_c - 1.3, rx_c + 1.3, -6.8, 2.0, ry_c - 2.2,
        rx_c - 1.1, rx_c + 1.1, -5.8, 2.2, ry_c + 1.6,
        uv_side=UV_METAL, uv_top=UV_PRIMARY,
    )
    # Main gunmetal receiver & teamcolor shroud
    armr.add_box(rx_c - 1.75, rx_c + 1.75, ry_c - 1.8, ry_c + 2.3, 1.4, 12.6, uv_side=UV_METAL, uv_top=UV_PRIMARY, uv_front=UV_METAL)
    armr.add_tapered_box(
        rx_c - 2.05, rx_c + 2.05, 3.6, 11.8, ry_c - 1.2,
        rx_c - 1.5, rx_c + 1.5, 4.8, 12.4, ry_c + 2.9,
        uv_side=UV_TEAM, uv_top=UV_TEAM, uv_front=UV_TEAM,
    )
    # High-tech sniper optic scope on top rail with glowing lens
    armr.add_prism(
        sides=8, r_bot=1.15, r_top=1.35, y_bot=4.4, y_top=12.8,
        center=(rx_c, ry_c + 4.2, 0.0), axis="z", uv_side=UV_METAL, uv_cap=UV_GLOW,
    )
    armr.add_box(rx_c - 0.6, rx_c + 0.6, ry_c + 2.1, ry_c + 3.6, 5.8, 10.8, uv_side=UV_METAL)
    # Twin parallel upper & lower Gauss Accelerator Rails extending to z = 34.0!
    armr.add_box(rx_c - 1.1, rx_c + 1.1, ry_c + 0.95, ry_c + 2.3, 11.8, 34.0, uv_side=UV_METAL, uv_top=UV_PRIMARY)
    armr.add_box(rx_c - 1.1, rx_c + 1.1, ry_c - 1.6, ry_c - 0.25, 11.8, 32.4, uv_side=UV_METAL, uv_top=UV_METAL)
    # Glowing amber-gold accelerator core beam channel between the twin rails!
    armr.add_box(rx_c - 0.72, rx_c + 0.72, ry_c - 0.3, ry_c + 1.0, 11.6, 33.4, uv_side=UV_GLOW, uv_top=UV_GLOW, uv_front=UV_GLOW)
    # 5 segmented accelerator coil collars along the twin rails
    for cz in (14.4, 18.8, 23.2, 27.6, 31.6):
        armr.add_box(rx_c - 1.6, rx_c + 1.6, ry_c - 1.85, ry_c + 2.55, cz - 0.65, cz + 0.65, uv_side=UV_PRIMARY, uv_top=UV_TEAM)
    # Chamfered under-barrel stabilizer fin
    armr.add_blade(
        (rx_c, ry_c - 1.6, 24.5), (rx_c, ry_c - 3.8, 34.8),
        width=1.5, thickness=0.75, normal_hint=(1.0, 0.0, 0.0), uv_rect=UV_METAL,
    )

    armr.children.append(PieceMesh("flare_primary", (rx_c, ry_c + 0.35, 34.8)))
    torso.children.append(armr)

    # --- Left Arm (+X): Target-Painter / D-Gun Gauntlet ---
    arml = PieceMesh("arml", (7.8, 11.4, 0.4))
    arml.add_tapered_box(
        -1.4, 4.6, -3.8, 3.8, -0.6,
        -0.8, 5.8, -3.2, 3.4, 3.8,
        uv_side=UV_TEAM, uv_top=UV_TEAM, uv_front=UV_TEAM,
        transform=_rz_tf(-22.0),
    )
    arml.add_limb((1.2, 0.2, 0.0), (2.8, -5.2, 1.8), r0=2.1, r1=1.7, sides=6, uv_side=UV_METAL)
    arml.add_ellipsoid(1.9, 1.9, 1.9, center=(2.8, -5.2, 1.8), lat_segs=4, lon_segs=8, uv_rect=UV_PRIMARY)
    arml.add_limb((2.8, -5.2, 1.8), (2.8, -3.8, 8.4), r0=1.85, r1=2.1, sides=6, uv_side=UV_PRIMARY)
    # Sleek armored D-Gun & Target-Painter wrist gauntlet
    arml.add_tapered_box(
        1.0, 4.8, 4.4, 11.6, -5.6,
        1.3, 4.5, 5.0, 12.4, -1.8,
        uv_side=UV_METAL, uv_top=UV_TEAM, uv_front=UV_METAL,
    )
    # Glowing side target-painter holo-fin & barrel emitter
    arml.add_blade(
        (4.7, -3.6, 6.4), (7.2, -3.2, 13.6),
        width=2.2, thickness=0.6, normal_hint=(0.0, 1.0, 0.0), uv_rect=UV_GLOW,
    )
    arml.add_prism(
        sides=8, r_bot=1.15, r_top=0.95, y_bot=11.0, y_top=14.6,
        center=(2.8, -3.8, 0.0), axis="z", uv_side=UV_METAL, uv_cap=UV_GLOW,
    )
    arml.children.append(PieceMesh("flare_dgun", (2.8, -3.8, 15.2)))
    arml.children.append(PieceMesh("nano", (2.8, -3.0, 14.6)))
    torso.children.append(arml)

    base.children.append(torso)

    # --- Reverse-Joint (Digitigrade) Strider Legs planted strictly at y = 0.0 ---
    for name, sx in (("legl", 4.3), ("legr", -4.3)):
        leg = PieceMesh(name, (sx, 22.8, 0.0))
        # Hip ball overlapping pelvis seamlessly
        leg.add_ellipsoid(2.7, 2.7, 2.7, center=(0.0, 0.8, 0.0), lat_segs=4, lon_segs=8, uv_rect=UV_METAL)
        # Sleek forward-canting armored thigh
        leg.add_limb((0.0, 0.8, 0.0), (0.0, -7.8, 2.8), r0=2.8, r1=2.2, sides=6, uv_side=UV_PRIMARY)
        # Outer teamcolor thigh fairing plate
        tx0, tx1 = (1.6, 3.1) if sx > 0 else (-3.1, -1.6)
        leg.add_tapered_box(
            tx0, tx1, -2.0, 3.8, -7.4,
            tx0 * 0.9, tx1 * 0.95, -2.6, 2.6, 0.4,
            uv_side=UV_TEAM, uv_top=UV_TEAM, uv_front=UV_TEAM,
        )
        # Sharp forward knee-guard blade shield
        leg.add_tapered_box(
            -2.2, 2.2, 2.6, 5.2, -9.4,
            -1.4, 1.4, 3.2, 5.6, -5.2,
            uv_side=UV_TEAM, uv_top=UV_PRIMARY, uv_front=UV_TEAM,
        )
        # Reverse-joint swept-back shin strut
        leg.add_limb((0.0, -7.8, 2.8), (0.0, -15.0, -2.8), r0=2.0, r1=1.65, sides=6, uv_side=UV_METAL)
        # Glowing hydraulic knee-ankle shock piston
        leg.add_limb((0.0, -8.2, 0.8), (0.0, -14.8, -0.8), r0=0.65, r1=0.65, sides=6, uv_side=UV_GLOW)
        # Rear ankle joint housing
        leg.add_ellipsoid(2.1, 2.0, 2.2, center=(0.0, -15.0, -2.8), lat_segs=4, lon_segs=8, uv_rect=UV_PRIMARY)
        # Lower forward-angled hydraulic ankle-shin dropping cleanly into foot
        leg.add_limb((0.0, -15.0, -2.8), (0.0, -21.0, 0.6), r0=1.75, r1=1.9, sides=6, uv_side=UV_PRIMARY)
        # Sleek twin-toed strider foot + rear stabilizer heel spur planted flat at y = -22.8 (world y = 0.0!)
        leg.add_tapered_box(
            -2.6, 2.6, -2.6, 4.8, -22.8,
            -2.0, 2.0, -2.0, 3.2, -20.2,
            uv_side=UV_METAL, uv_top=UV_PRIMARY, uv_front=UV_TEAM,
        )
        leg.add_tapered_box(
            -1.6, 1.6, -5.2, -1.8, -22.8,
            -1.2, 1.2, -3.4, -1.6, -20.8,
            uv_side=UV_METAL, uv_top=UV_METAL,
        )
        # Front twin armored toe-claws
        for tx in (-1.35, 1.35):
            leg.add_tapered_box(
                tx - 0.85, tx + 0.85, 4.2, 7.2, -22.8,
                tx - 0.6, tx + 0.6, 3.8, 5.4, -21.0,
                uv_side=UV_PRIMARY, uv_top=UV_TEAM, uv_front=UV_METAL,
            )
        base.children.append(leg)

    return base, 24.5, 51.5, (0.0, 25.5, 2.5)


# ---------------------------------------------------------------------------
# 2. JUGGERNAUT — "Colossus Siege-Titan" (zzz_moba_com_juggernaut)
#    Broad imposing heavy dreadnought bruiser, widest silhouette of the 4!
#    Massive layered pauldrons, horned/crested battle-helm with fierce glowing
#    crimson visor slit, armored reactor furnace backpack + twin exhaust stacks,
#    seismic war-hammer/cannon (right) + curved riot bulwark tower-shield (left),
#    stout piston-driven stomper legs. Target height: ~54 elmos.
# ---------------------------------------------------------------------------

def build_com_juggernaut() -> Tuple[PieceMesh, float, float, Vec3]:
    """Colossus Siege-Titan — massive broad-shouldered dreadnought juggernaut commander."""
    base = PieceMesh("base", (0.0, 0.0, 0.0))

    # --- Torso (world y = 23.0) ---
    torso = PieceMesh("torso", (0.0, 23.0, 0.0))

    # Heavy armored dreadnought pelvis & hip engine block
    torso.add_tapered_box(
        -8.6, 8.6, -6.2, 6.4, -4.0,
        -8.0, 8.0, -6.4, 6.6, 3.4,
        uv_side=UV_PRIMARY, uv_top=UV_METAL, uv_front=UV_METAL,
    )
    # Tapered central iron-rimmed teamcolor battle-tasset apron (clean gap to stomper legs!)
    torso.add_tapered_box(
        -2.5, 2.5, 5.8, 7.4, -10.8,
        -3.5, 3.5, 6.0, 7.6, 1.0,
        uv_side=UV_TEAM, uv_top=UV_METAL, uv_front=UV_TEAM,
    )
    torso.add_box(-3.0, 3.0, -11.4, -9.8, 5.6, 7.8, uv_side=UV_METAL, uv_top=UV_METAL)
    # Massive side hip tasset plates
    for sx in (-1.0, 1.0):
        hx0, hx1 = (8.2, 11.6) if sx > 0 else (-11.6, -8.2)
        torso.add_tapered_box(
            hx0, hx1, -5.6, 5.6, -6.8,
            hx0 * 0.88, hx1 * 0.90, -4.8, 4.8, 2.4,
            uv_side=UV_PRIMARY, uv_top=UV_TEAM, uv_front=UV_TEAM,
        )

    # Massive wide V-tapered armored siege chest hull
    torso.add_tapered_box(
        -8.4, 8.4, -6.8, 7.2, 2.8,
        -13.6, 13.6, -8.4, 8.8, 17.6,
        uv_side=UV_PRIMARY, uv_top=UV_PRIMARY, uv_front=UV_PRIMARY,
    )
    # Layered sloped pectoral dreadnought plates (bold teamcolor + metal rivets)
    for sx in (-1.0, 1.0):
        px0, px1 = (2.8, 12.8) if sx > 0 else (-12.8, -2.8)
        torso.add_tapered_box(
            px0 * 0.88, px1 * 0.90, 6.6, 9.6, 4.6,
            px0, px1, 7.2, 11.2, 16.2,
            uv_side=UV_METAL, uv_top=UV_TEAM, uv_front=UV_TEAM,
        )
        # Raised angled ridge bar across each pec slab
        torso.add_box(
            min(px0, px1) + 0.6, max(px0, px1) - 0.6,
            10.2, 12.2, 9.4, 11.6,
            uv_side=UV_METAL, uv_top=UV_METAL,
        )

    # Recessed molten crimson-orange chest furnace reactor grille!
    torso.add_prism(
        sides=8, r_bot=4.6, r_top=3.9, y_bot=7.8, y_top=11.4,
        center=(0.0, 11.2, 0.0), axis="z", uv_side=UV_METAL, uv_cap=UV_METAL,
    )
    torso.add_octahedron(2.8, 3.2, center=(0.0, 11.2, 11.2), uv_rect=UV_GLOW)
    # Protective armored gorget collar (open slightly in front so fierce visor slit pops!)
    torso.add_tapered_box(
        -9.2, 9.2, -7.8, 4.4, 16.6,
        -7.8, 7.8, -7.4, 3.0, 19.8,
        uv_side=UV_METAL, uv_top=UV_TEAM, uv_front=UV_METAL,
    )

    # === ARMORED REACTOR FURNACE BACKPACK + TWIN ANGLED EXHAUST STACKS ===
    torso.add_tapered_box(
        -8.6, 8.6, -14.8, -7.6, 3.8,
        -10.2, 10.2, -13.8, -7.6, 18.0,
        uv_side=UV_PRIMARY, uv_top=UV_METAL,
    )
    # Glowing molten furnace drum embedded in backpack
    torso.add_prism(
        sides=8, r_bot=4.2, r_top=4.2, y_bot=-15.6, y_top=-13.2,
        center=(0.0, 10.8, 0.0), axis="z", uv_side=UV_METAL, uv_cap=UV_GLOW,
    )
    torso.add_box(-6.6, 6.6, 8.8, 12.8, -15.4, -13.8, uv_side=UV_GLOW)
    # Twin tall angled siege exhaust stacks reaching world y ~ 53.5!
    for sx in (-1.0, 1.0):
        stack_tf = compose_tf(_rz_tf(-sx * 16.0), _rx_tf(-10.0), translate_tf(sx * 6.8, 17.0, -11.4))
        torso.add_prism(
            sides=8, r_bot=2.5, r_top=2.1, y_bot=0.0, y_top=12.0,
            uv_side=UV_METAL, uv_cap=UV_PRIMARY, transform=stack_tf,
        )
        # Flared glowing exhaust crown rim
        torso.add_prism(
            sides=8, r_bot=2.1, r_top=2.8, y_bot=11.6, y_top=13.8,
            uv_side=UV_PRIMARY, uv_cap=UV_GLOW, transform=stack_tf,
        )
        torso.add_prism(
            sides=8, r_bot=1.7, r_top=1.7, y_bot=13.5, y_top=14.1,
            uv_side=UV_GLOW, uv_cap=UV_GLOW, transform=stack_tf,
        )

    # --- Head: Horned / Crested Battle-Helm with Fierce Glowing Crimson Visor Slit ---
    head = PieceMesh("head", (0.0, 20.2, 2.0))
    head.add_ellipsoid(4.4, 4.4, 4.6, center=(0.0, 3.8, 0.0), lat_segs=5, lon_segs=8, uv_rect=UV_PRIMARY)
    # Heavy angular armored jaw & faceplate
    head.add_tapered_box(
        -4.0, 4.0, 0.6, 5.2, 0.2,
        -4.6, 4.6, 0.2, 5.6, 5.2,
        uv_side=UV_METAL, uv_top=UV_PRIMARY, uv_front=UV_METAL,
    )
    # Fierce continuous glowing molten-crimson visor slit under heavy brow ridge!
    head.add_box(-3.9, 3.9, 3.6, 5.0, 4.8, 6.2, uv_side=UV_GLOW, uv_front=UV_GLOW)
    head.add_tapered_box(
        -4.8, 4.8, 3.6, 6.3, 5.0,
        -3.8, 3.8, 2.2, 5.0, 7.0,
        uv_side=UV_PRIMARY, uv_top=UV_TEAM, uv_front=UV_PRIMARY,
    )
    # Tall forged central battle-crest mohawk (reaches world y ~ 54.0)
    head.add_tapered_box(
        -1.3, 1.3, -5.2, 4.8, 6.6,
        -0.7, 0.7, -6.8, 2.4, 11.0,
        uv_side=UV_TEAM, uv_top=UV_GLOW, uv_front=UV_TEAM,
    )
    # Massive swept forged-steel battle horns
    for sx in (-1.0, 1.0):
        head.add_limb((sx * 3.8, 5.4, 0.4), (sx * 8.4, 7.4, 2.4), r0=1.6, r1=1.1, sides=6, uv_side=UV_METAL)
        head.add_limb((sx * 8.4, 7.4, 2.4), (sx * 9.4, 12.0, 4.2), r0=1.05, r1=0.25, sides=6, uv_side=UV_METAL)
        head.add_octahedron(0.75, 1.0, center=(sx * 9.4, 12.1, 4.2), uv_rect=UV_GLOW)
    torso.children.append(head)

    # --- Right Arm (-X): Massive Layered Pauldron + Extended Seismic War-Hammer / Siege Plasma Cannon ---
    armr = PieceMesh("armr", (-14.4, 13.8, 0.4))
    # 3-Tier massive layered pauldron armor plates with angled ridges
    armr.add_tapered_box(
        -6.8, 2.8, -7.2, 7.2, -1.6,
        -8.0, 2.0, -7.6, 7.6, 6.2,
        uv_side=UV_PRIMARY, uv_top=UV_TEAM, uv_front=UV_PRIMARY,
        transform=compose_tf(_rz_tf(20.0), translate_tf(-1.2, 1.6, 0.0)),
    )
    # Upper pauldron crown ridge + glowing molten vent
    armr.add_tapered_box(
        -5.8, 1.2, -6.2, 6.2, 5.0,
        -4.4, 0.4, -5.2, 5.2, 9.2,
        uv_side=UV_TEAM, uv_top=UV_METAL, uv_front=UV_TEAM,
        transform=compose_tf(_rz_tf(22.0), translate_tf(-1.6, 1.8, 0.0)),
    )
    armr.add_box(-9.4, -7.6, -0.4, 4.8, -4.8, 4.8, uv_side=UV_METAL, uv_top=UV_GLOW, transform=_rz_tf(24.0))
    armr.add_octahedron(1.5, 2.1, center=(-8.6, 3.6, 0.0), uv_rect=UV_GLOW)

    # Thick armored piston bicep & hydraulic power-gauntlet extended outward for bold weapon silhouette!
    armr.add_limb((-2.0, -0.4, 0.0), (-5.6, -8.2, 2.4), r0=4.0, r1=3.5, sides=6, uv_side=UV_METAL)
    armr.add_ellipsoid(3.8, 3.6, 3.8, center=(-5.6, -8.2, 2.4), lat_segs=4, lon_segs=8, uv_rect=UV_PRIMARY)
    armr.add_limb((-5.6, -8.2, 2.4), (-7.0, -9.2, 11.4), r0=3.7, r1=4.1, sides=6, uv_side=UV_PRIMARY)
    # Heavy hydraulic gauntlet cuff with teamcolor trim
    armr.add_tapered_box(
        -11.2, -2.8, 7.2, 14.6, -13.4,
        -10.6, -3.4, 7.6, 14.2, -5.0,
        uv_side=UV_TEAM, uv_top=UV_METAL, uv_front=UV_METAL,
    )

    # === SEISMIC WAR-HAMMER / SIEGE PLASMA CANNON (lifted high & proud on long haft!) ===
    hx = -7.2
    # Long reinforced steel war-hammer haft gripped boldly forward-upward (clearly visible below head!)
    armr.add_limb((hx, -21.0, 6.4), (hx, 7.6, 22.4), r0=1.45, r1=1.55, sides=6, uv_side=UV_METAL)
    armr.add_octahedron(2.0, 2.4, center=(hx, -21.8, 6.0), uv_rect=UV_METAL)
    # Massive twin-faced Seismic Hammer Head + Forward Siege Plasma Cannon Core!
    ham_tf = compose_tf(_rx_tf(22.0), translate_tf(hx, 6.2, 22.0))
    # Central armored anvil block
    armr.add_tapered_box(
        -5.4, 5.4, -7.4, 8.6, -4.8,
        -4.8, 4.8, -6.8, 8.0, 5.0,
        uv_side=UV_PRIMARY, uv_top=UV_TEAM, uv_front=UV_METAL,
        transform=ham_tf,
    )
    # Front forged-steel beveled impact/cannon bezel
    armr.add_tapered_box(
        -5.8, 5.8, 7.4, 11.0, -5.6,
        -4.5, 4.5, 10.2, 12.0, 5.6,
        uv_side=UV_METAL, uv_top=UV_METAL, uv_front=UV_METAL,
        transform=ham_tf,
    )
    # Rear rocket-booster thruster counterweight on hammer back!
    armr.add_prism(
        sides=8, r_bot=4.2, r_top=3.0, y_bot=-11.2, y_top=-7.0,
        center=(0.0, 0.0, 0.0), axis="z", uv_side=UV_METAL, uv_cap=UV_GLOW, transform=ham_tf,
    )
    # Blazing molten crimson-orange seismic reactor core recessed on sides & cannon muzzle!
    armr.add_box(-5.8, 5.8, -2.4, 2.4, -3.2, 4.4, uv_side=UV_GLOW, uv_top=UV_GLOW, transform=ham_tf)
    armr.add_prism(
        sides=8, r_bot=2.7, r_top=2.3, y_bot=11.0, y_top=12.8,
        center=(0.0, 0.0, 0.0), axis="z", uv_side=UV_GLOW, uv_cap=UV_GLOW, transform=ham_tf,
    )
    armr.children.append(PieceMesh("flare_primary", (hx, 11.0, 33.4)))
    torso.children.append(armr)

    # --- Left Arm (+X): Massive Layered Pauldron + Curved Riot Bulwark Tower-Shield + D-Gun ---
    arml = PieceMesh("arml", (14.4, 13.8, 0.4))
    arml.add_tapered_box(
        -2.8, 6.8, -7.2, 7.2, -1.6,
        -2.0, 8.0, -7.6, 7.6, 6.2,
        uv_side=UV_PRIMARY, uv_top=UV_TEAM, uv_front=UV_PRIMARY,
        transform=compose_tf(_rz_tf(-20.0), translate_tf(1.2, 1.6, 0.0)),
    )
    arml.add_tapered_box(
        -1.2, 5.8, -6.2, 6.2, 5.0,
        -0.4, 4.4, -5.2, 5.2, 9.2,
        uv_side=UV_TEAM, uv_top=UV_METAL, uv_front=UV_TEAM,
        transform=compose_tf(_rz_tf(-22.0), translate_tf(1.6, 1.8, 0.0)),
    )
    arml.add_octahedron(1.5, 2.1, center=(8.6, 3.6, 0.0), uv_rect=UV_GLOW)

    arml.add_limb((2.0, -0.4, 0.0), (4.8, -8.4, 2.2), r0=4.0, r1=3.5, sides=6, uv_side=UV_METAL)
    arml.add_ellipsoid(3.8, 3.6, 3.8, center=(4.8, -8.4, 2.2), lat_segs=4, lon_segs=8, uv_rect=UV_PRIMARY)
    arml.add_limb((4.8, -8.4, 2.2), (5.2, -7.8, 9.6), r0=3.7, r1=4.0, sides=6, uv_side=UV_PRIMARY)

    # === HEAVY CURVED RIOT BULWARK TOWER-SHIELD ===
    sh_tf = compose_tf(_ry_tf(26.0), _rx_tf(-6.0), translate_tf(7.2, -6.5, 11.8))
    # Central massive obsidian tower slab
    arml.add_tapered_box(
        -7.2, 7.2, -1.6, 1.8, -14.8,
        -8.6, 8.6, -1.6, 1.8, 12.8,
        uv_side=UV_METAL, uv_top=UV_METAL, uv_front=UV_PRIMARY,
        transform=sh_tf,
    )
    # Angled left & right curved bulwark wings for real 3D curvature!
    for wsx in (-1.0, 1.0):
        w_tf = compose_tf(
            _ry_tf(-wsx * 24.0),
            translate_tf(wsx * 8.4, 0.0, -1.2),
            sh_tf,
        )
        arml.add_tapered_box(
            -3.0, 3.0, -1.4, 1.5, -13.2,
            -3.6, 3.6, -1.4, 1.5, 11.6,
            uv_side=UV_METAL, uv_top=UV_METAL, uv_front=UV_TEAM,
            transform=w_tf,
        )
    # Heavy steel top/bottom battering frame & vertical rib
    arml.add_box(-9.0, 9.0, 11.8, 14.0, -1.8, 2.6, uv_side=UV_METAL, uv_top=UV_METAL, transform=sh_tf)
    arml.add_box(-7.6, 7.6, -15.6, -13.6, -1.8, 2.6, uv_side=UV_METAL, uv_top=UV_METAL, transform=sh_tf)
    arml.add_box(-1.6, 1.6, -14.2, 12.6, 1.6, 2.8, uv_side=UV_TEAM, uv_front=UV_TEAM, transform=sh_tf)
    # Molten glowing ramming core emblem on tower-shield face
    arml.add_octahedron(2.8, 4.4, center=(0.0, 1.2, 2.8), uv_rect=UV_GLOW, transform=sh_tf)
    # Underslung D-Gun emitter cannon protruding along inner edge of shield
    arml.add_prism(
        sides=8, r_bot=1.8, r_top=1.5, y_bot=8.2, y_top=16.8,
        center=(2.4, -8.2, 0.0), axis="z", uv_side=UV_METAL, uv_cap=UV_GLOW,
    )
    arml.children.append(PieceMesh("flare_dgun", (2.4, -8.2, 17.6)))
    arml.children.append(PieceMesh("nano", (2.4, -7.2, 16.8)))
    torso.children.append(arml)

    base.children.append(torso)

    # --- Stout Piston-Driven Stomper Legs planted strictly at y = 0.0 (wide power stance!) ---
    for name, sx in (("legl", 7.4), ("legr", -7.4)):
        leg = PieceMesh(name, (sx, 21.5, 0.0))
        # Thick armored dreadnought thigh overlapping pelvis
        leg.add_tapered_box(
            -4.1, 4.1, -4.4, 4.6, -9.2,
            -4.7, 4.7, -4.8, 5.0, 2.6,
            uv_side=UV_PRIMARY, uv_top=UV_METAL, uv_front=UV_PRIMARY,
        )
        # Massive protruding ram knee-shield with bold teamcolor plate
        leg.add_tapered_box(
            -4.5, 4.5, 3.0, 6.8, -11.4,
            -3.8, 3.8, 3.0, 6.2, -5.6,
            uv_side=UV_METAL, uv_top=UV_METAL, uv_front=UV_TEAM,
        )
        # Wide hydraulic stomper greave
        leg.add_tapered_box(
            -5.4, 5.4, -5.4, 5.8, -18.2,
            -4.2, 4.2, -4.4, 4.8, -8.8,
            uv_side=UV_PRIMARY, uv_top=UV_METAL, uv_front=UV_TEAM,
        )
        # Visible forged-steel rear hydraulic shock piston
        leg.add_limb((0.0, -5.2, -5.4), (0.0, -17.8, -6.2), r0=1.3, r1=1.3, sides=6, uv_side=UV_METAL)
        leg.add_limb((0.0, -8.8, -5.8), (0.0, -14.8, -6.0), r0=0.85, r1=0.85, sides=6, uv_side=UV_GLOW)
        # Giant multi-toed siege stomper foot planted strictly at y = -21.5 (world y = 0.0!)
        leg.add_tapered_box(
            -6.2, 6.2, -6.2, 9.6, -21.5,
            -5.0, 5.0, -5.0, 7.0, -17.0,
            uv_side=UV_METAL, uv_top=UV_PRIMARY, uv_front=UV_METAL,
        )
        # Heavy front armored toe ram bumper
        leg.add_box(-4.8, 4.8, -21.5, -18.8, 8.8, 11.2, uv_side=UV_TEAM, uv_top=UV_METAL)
        base.children.append(leg)

    return base, 29.0, 54.5, (0.0, 27.0, 2.0)


# ---------------------------------------------------------------------------
# 3. BATTLE MAGE — "Arcanist Spell-Archon" (zzz_moba_com_mage)
#    Regal levitating Hextech battle-mage hovering above a rotating octagonal
#    arcane rune vortex ring (`ring`), pleated armored battle-robe skirt,
#    ornate crescent spell-halo + 2 floating diamond crystal pylons (`halo`),
#    tall Arcane Prism Staff with floating octahedron crystal (right),
#    spell-conduit gauntlet with glowing energy orb (left), mystic crown-hood.
#    Target height: ~54 elmos.
# ---------------------------------------------------------------------------

def build_com_mage() -> Tuple[PieceMesh, float, float, Vec3]:
    """Arcanist Spell-Archon — regal levitating Hextech battle-mage commander."""
    base = PieceMesh("base", (0.0, 0.0, 0.0))

    # --- Rotating Octagonal Arcane Base Vortex Ring (`ring`, hovers y = 0.6..3.2) ---
    ring = PieceMesh("ring", (0.0, 1.9, 0.0))
    # Outer engraved Hextech brass octagonal vortex ring
    ring.add_ring(
        segments=8, major_r=13.5, minor_rx=2.2, minor_ry=1.2,
        center=(0.0, 0.0, 0.0), uv_outer=UV_METAL, uv_inner=UV_GLOW, uv_cap=UV_METAL,
    )
    # Inner radiant violet-magenta rune energy ring
    ring.add_ring(
        segments=8, major_r=8.8, minor_rx=1.5, minor_ry=0.8,
        center=(0.0, 0.4, 0.0), uv_outer=UV_GLOW, uv_inner=UV_GLOW, uv_cap=UV_GLOW,
    )
    # 8 radial brass & glowing crystal rune keystone nodes around perimeter
    for i in range(8):
        ang = (2.0 * math.pi * i) / 8.0 + math.pi / 8.0
        rx = math.cos(ang) * 14.8
        rz = math.sin(ang) * 14.8
        if i % 2 == 0:
            ring.add_octahedron(1.5, 2.2, center=(rx, 1.0, rz), uv_rect=UV_GLOW)
        else:
            ring.add_tapered_box(
                -1.2, 1.2, -1.2, 1.2, -0.6,
                -0.7, 0.7, -0.7, 0.7, 2.0,
                uv_side=UV_METAL, uv_top=UV_TEAM,
                transform=translate_tf(rx, 0.2, rz),
            )
    base.children.append(ring)

    # --- Floating Torso + Pleated Armored Battle-Robe Skirt (starts at world y = 6.5) ---
    torso = PieceMesh("torso", (0.0, 6.5, 0.0))

    # Radiant arcane levitation vortex cone beneath the robe hem
    torso.add_cone(
        sides=8, r_bot=7.0, y_bot=1.2, y_top=-4.0,
        uv_side=UV_GLOW, uv_cap=UV_GLOW,
    )
    # Main flared pleated royal indigo battle-robe skirt (y = 0.0..18.2, cinched narrow waist!)
    torso.add_prism(
        sides=8, r_bot=11.2, r_top=4.8, y_bot=0.0, y_top=18.2,
        uv_side=UV_PRIMARY, uv_cap=UV_PRIMARY, phase=math.pi / 8.0,
    )
    # 4 dramatic sculpted teamcolor pleated robe armor panels + brass hem edges
    for i in range(4):
        ang = i * 90.0 + 45.0
        tf = _ry_tf(ang)
        torso.add_tapered_box(
            -3.5, 3.5, 6.0, 12.0, -0.4,
            -2.1, 2.1, 3.2, 5.8, 17.6,
            uv_side=UV_TEAM, uv_top=UV_METAL, uv_front=UV_TEAM,
            transform=tf,
        )
        # Ornate Hextech brass pleat trim bar along bottom hem
        torso.add_box(
            -3.7, 3.7, -0.6, 1.4, 11.2, 12.5,
            uv_side=UV_METAL, uv_top=UV_METAL, transform=tf,
        )
    # Front & rear royal stole banners with glowing violet rune inlays
    torso.add_tapered_box(
        -2.8, 2.8, 9.4, 11.6, 0.8,
        -2.2, 2.2, 4.4, 6.0, 18.2,
        uv_side=UV_PRIMARY, uv_top=UV_METAL, uv_front=UV_TEAM,
    )
    torso.add_box(-0.9, 0.9, 3.0, 15.6, 10.2, 11.2, uv_side=UV_GLOW, uv_front=UV_GLOW, transform=_rx_tf(-14.0))
    torso.add_tapered_box(
        -3.6, 3.6, -11.8, -9.6, 0.4,
        -2.6, 2.6, -6.2, -4.6, 18.4,
        uv_side=UV_TEAM, uv_top=UV_METAL, uv_front=UV_TEAM,
    )

    # Ornate Hextech brass cinched waist corset & glowing arcane belt sigil
    torso.add_prism(
        sides=8, r_bot=5.2, r_top=5.1, y_bot=17.4, y_top=20.2,
        uv_side=UV_METAL, uv_cap=UV_METAL, phase=math.pi / 8.0,
    )
    torso.add_octahedron(1.9, 2.3, center=(0.0, 18.8, 5.6), uv_rect=UV_GLOW)

    # Sleek sculpted V-tapered royal indigo-slate archon chest cuirass (refined hourglass!)
    torso.add_tapered_box(
        -4.6, 4.6, -4.2, 4.6, 19.6,
        -8.2, 8.2, -5.4, 5.8, 30.2,
        uv_side=UV_PRIMARY, uv_top=UV_PRIMARY, uv_front=UV_PRIMARY,
    )
    # Sculpted gilded-brass & teamcolor diagonal stole sash / shoulder mantle lapels
    for sx in (-1.0, 1.0):
        lx0, lx1 = (2.6, 8.4) if sx > 0 else (-8.4, -2.6)
        torso.add_tapered_box(
            lx0 * 0.72, lx1 * 0.80, 4.4, 6.0, 21.8,
            lx0, lx1, 5.2, 7.2, 30.0,
            uv_side=UV_METAL, uv_top=UV_TEAM, uv_front=UV_TEAM,
        )
    # Radiant chest prism crystal in brass bezel
    torso.add_prism(
        sides=6, r_bot=2.5, r_top=2.1, y_bot=5.2, y_top=7.4,
        center=(0.0, 26.2, 0.0), axis="z", uv_side=UV_METAL, uv_cap=UV_METAL,
    )
    torso.add_octahedron(1.85, 2.7, center=(0.0, 26.2, 7.4), uv_rect=UV_GLOW)
    # High dramatic flared arcane archon collar rising behind the head
    torso.add_tapered_box(
        -7.8, 7.8, -6.2, -1.6, 29.4,
        -9.8, 9.8, -8.0, -2.4, 36.6,
        uv_side=UV_PRIMARY, uv_top=UV_METAL, uv_front=UV_PRIMARY,
    )
    torso.add_box(-9.4, 9.4, 35.6, 37.0, -8.4, -6.2, uv_side=UV_METAL, uv_top=UV_GLOW)

    # --- Head: Sleek Pointed Mystic Crown-Hood with Shadowed Face & Fierce Glowing Violet Eyes ---
    head = PieceMesh("head", (0.0, 30.4, 0.6))
    # Shadowy royal-indigo inner head core protruding forward into open hood shadow + fierce glowing violet eyes!
    head.add_ellipsoid(3.2, 3.6, 3.6, center=(0.0, 3.5, 0.6), lat_segs=5, lon_segs=8, uv_rect=UV_PRIMARY)
    head.add_ellipsoid(1.05, 0.56, 0.68, center=(1.25, 3.8, 3.95), lat_segs=4, lon_segs=6, uv_rect=UV_GLOW)
    head.add_ellipsoid(1.05, 0.56, 0.68, center=(-1.25, 3.8, 3.95), lat_segs=4, lon_segs=6, uv_rect=UV_GLOW)
    # Rear/side draped mystic hood shell (open in front so shadowy face & glowing eyes pop!)
    head.add_tapered_box(
        -4.5, 4.5, -4.6, 1.8, 0.0,
        -3.8, 3.8, -4.8, 2.8, 6.8,
        uv_side=UV_TEAM, uv_top=UV_TEAM, uv_front=UV_PRIMARY,
    )
    # Sculpted side hood cheeks framing the shadowed arcane face
    for sx in (-1.0, 1.0):
        cx0, cx1 = (2.8, 4.5) if sx > 0 else (-4.5, -2.8)
        head.add_tapered_box(
            cx0, cx1, 1.4, 3.8, 0.2,
            cx0 * 0.88, cx1 * 0.90, 1.8, 4.4, 6.4,
            uv_side=UV_TEAM, uv_top=UV_METAL, uv_front=UV_METAL,
        )
    # Gilded Hextech peaked crown brow overhanging eyes + swept hooded apex (world y ~ 53.5!)
    head.add_tapered_box(
        -4.6, 4.6, 1.6, 5.2, 5.2,
        -2.2, 2.2, 1.0, 3.8, 8.2,
        uv_side=UV_METAL, uv_top=UV_METAL, uv_front=UV_METAL,
    )
    head.add_cone(
        sides=8, r_bot=3.8, y_bot=0.0, y_top=9.2,
        uv_side=UV_TEAM, uv_cap=UV_PRIMARY,
        transform=compose_tf(_rx_tf(-26.0), translate_tf(0.0, 6.4, -0.4)),
    )
    # Triple mystic Hextech crown spires flanking the brow
    head.add_blade((0.0, 6.8, 3.6), (0.0, 13.8, 2.4), width=2.0, thickness=0.9, normal_hint=(0.0, 0.0, 1.0), uv_rect=UV_METAL)
    head.add_octahedron(1.0, 1.5, center=(0.0, 10.6, 3.5), uv_rect=UV_GLOW)
    for sx in (-1.0, 1.0):
        head.add_blade(
            (sx * 2.8, 6.2, 2.6), (sx * 5.4, 11.8, 0.8),
            width=1.65, thickness=0.75, normal_hint=(0.0, 0.0, 1.0), uv_rect=UV_METAL,
        )
    torso.children.append(head)

    # --- Ornate Crescent Spell-Halo + 2 Floating Diamond Crystal Pylons (`halo`) ---
    halo = PieceMesh("halo", (0.0, 31.8, -5.6))
    # Grand vertical arcane halo ring behind shoulders (rotated into XY plane)
    halo.add_ring(
        segments=16, major_r=11.0, minor_rx=1.6, minor_ry=1.1,
        center=(0.0, 2.0, 0.0), uv_outer=UV_METAL, uv_inner=UV_GLOW, uv_cap=UV_METAL,
        transform=_rx_tf(90.0),
    )
    # 7 radiant crescent crown prongs anchored SOLIDLY inside the halo rim (zero floating gap!)
    for deg in (-75.0, -50.0, -25.0, 0.0, 25.0, 50.0, 75.0):
        rad = math.radians(deg)
        px = math.sin(rad) * 10.8
        py = 2.0 + math.cos(rad) * 10.8
        tip_len = 5.4 if abs(deg) < 1.0 else (4.4 if abs(deg) <= 30.0 else 3.4)
        tx = math.sin(rad) * (10.8 + tip_len)
        ty = 2.0 + math.cos(rad) * (10.8 + tip_len)
        halo.add_blade(
            (px, py, 0.0), (tx, ty, -0.3),
            width=2.1, thickness=0.88, normal_hint=(0.0, 0.0, 1.0),
            uv_rect=UV_GLOW if (int(abs(deg)) % 50 == 0) else UV_METAL,
        )
    # 2 prominent floating diamond crystal pylons orbiting left and right shoulders!
    for sx in (-1.0, 1.0):
        px, py, pz = sx * 16.5, 4.2, 1.0
        # Ornate brass diamond bezel cradle
        halo.add_ring(
            segments=8, major_r=3.5, minor_rx=0.65, minor_ry=0.65,
            center=(0.0, 0.0, 0.0), uv_outer=UV_METAL, uv_inner=UV_GLOW, uv_cap=UV_METAL,
            transform=compose_tf(_rx_tf(68.0), _ry_tf(sx * 24.0), translate_tf(px, py, pz)),
        )
        # Radiant violet-magenta floating diamond crystal
        halo.add_octahedron(2.4, 4.5, center=(px, py, pz), uv_rect=UV_GLOW)
        # Upper and lower gilded crystal caps
        halo.add_cone(sides=4, r_bot=1.25, y_bot=0.0, y_top=2.2, center=(px, py + 4.4, pz), uv_side=UV_METAL)
        halo.add_cone(sides=4, r_bot=1.25, y_bot=0.0, y_top=-2.2, center=(px, py - 4.4, pz), uv_side=UV_METAL)
    torso.children.append(halo)

    # --- Right Arm (-X): Bell Sleeve + Tall Arcane Prism Staff held boldly outward (`flare_primary`) ---
    armr = PieceMesh("armr", (-8.4, 27.6, 0.8))
    # Layered archon shoulder mantle pauldron
    armr.add_tapered_box(
        -4.6, 1.6, -4.4, 4.4, -1.0,
        -5.8, 1.0, -3.8, 3.8, 3.4,
        uv_side=UV_TEAM, uv_top=UV_METAL, uv_front=UV_TEAM,
        transform=_rz_tf(22.0),
    )
    armr.add_limb((-1.2, 0.0, 0.0), (-4.6, -5.4, 3.0), r0=2.4, r1=3.2, sides=6, uv_side=UV_TEAM, uv_cap=UV_PRIMARY)
    armr.add_limb((-4.6, -5.4, 3.0), (-6.4, -4.2, 8.8), r0=3.3, r1=2.0, sides=6, uv_side=UV_PRIMARY)
    # Gilded cuff
    armr.add_prism(
        sides=8, r_bot=2.2, r_top=2.0, y_bot=7.4, y_top=9.6,
        center=(-6.4, -4.2, 0.0), axis="z", uv_side=UV_METAL, uv_cap=UV_METAL,
    )

    # === TALL ARCANE PRISM STAFF (held boldly outward, spans world y = 9.0 to 54.5!) ===
    sb = (-6.8, -24.0, 6.2)
    st = (-8.2, 10.4, 13.0)
    armr.add_limb(sb, st, r0=0.95, r1=1.15, sides=6, uv_side=UV_METAL, uv_cap=UV_METAL)
    # Finial spike at staff bottom
    armr.add_cone(sides=6, r_bot=1.55, y_bot=0.0, y_top=-3.4, center=sb, uv_side=UV_METAL)
    # Decorative mid-shaft brass ferrule collars
    for frac in (0.28, 0.62, 0.88):
        fx = sb[0] + (st[0] - sb[0]) * frac
        fy = sb[1] + (st[1] - sb[1]) * frac
        fz = sb[2] + (st[2] - sb[2]) * frac
        armr.add_octahedron(1.5, 1.3, center=(fx, fy, fz), uv_rect=UV_METAL)
    # Ornate 4-prong gilded crescent staff head cradling floating octahedron crystal
    cx, cy, cz = -8.4, 14.4, 13.8
    for i in range(4):
        ang = i * (math.pi * 0.5) + math.pi * 0.25
        px = cx + math.cos(ang) * 3.5
        pz = cz + math.sin(ang) * 3.5
        armr.add_limb(st, (px, cy - 0.5, pz), r0=0.72, r1=0.58, sides=5, uv_side=UV_METAL)
        armr.add_limb(
            (px, cy - 0.5, pz),
            (cx + math.cos(ang) * 2.3, cy + 4.2, cz + math.sin(ang) * 2.3),
            r0=0.56, r1=0.22, sides=5, uv_side=UV_METAL,
        )
    # Large radiant floating octahedron prism crystal + tilted miniature rune halo!
    armr.add_octahedron(2.9, 4.8, center=(cx, cy + 0.8, cz), uv_rect=UV_GLOW)
    armr.add_ring(
        segments=10, major_r=4.5, minor_rx=0.55, minor_ry=0.55,
        center=(0.0, 0.0, 0.0), uv_outer=UV_METAL, uv_inner=UV_GLOW, uv_cap=UV_METAL,
        transform=compose_tf(_rx_tf(24.0), _rz_tf(22.0), translate_tf(cx, cy + 0.8, cz)),
    )
    armr.children.append(PieceMesh("flare_primary", (cx, cy + 1.0, cz + 1.2)))
    torso.children.append(armr)

    # --- Left Arm (+X): Spell-Conduit Gauntlet with Levitating Energy Orb (`flare_dgun`, `nano`) ---
    arml = PieceMesh("arml", (8.4, 27.6, 0.8))
    arml.add_tapered_box(
        -1.6, 4.6, -4.4, 4.4, -1.0,
        -1.0, 5.8, -3.8, 3.8, 3.4,
        uv_side=UV_TEAM, uv_top=UV_METAL, uv_front=UV_TEAM,
        transform=_rz_tf(-22.0),
    )
    arml.add_limb((1.2, 0.0, 0.0), (4.2, -5.4, 3.0), r0=2.4, r1=3.2, sides=6, uv_side=UV_TEAM, uv_cap=UV_PRIMARY)
    arml.add_limb((4.2, -5.4, 3.0), (5.6, -3.6, 9.4), r0=3.2, r1=2.1, sides=6, uv_side=UV_PRIMARY)
    # Ornate Hextech spell-conduit bracer & open channeling prongs
    arml.add_prism(
        sides=8, r_bot=2.4, r_top=2.2, y_bot=7.6, y_top=10.8,
        center=(5.6, -3.6, 0.0), axis="z", uv_side=UV_METAL, uv_cap=UV_METAL,
    )
    for i in range(3):
        ang = math.radians(i * 120.0 + 30.0)
        arml.add_blade(
            (5.6 + math.cos(ang) * 2.1, -3.6 + math.sin(ang) * 2.1, 9.8),
            (5.6 + math.cos(ang) * 3.0, -3.6 + math.sin(ang) * 3.0, 13.8),
            width=1.2, thickness=0.5, normal_hint=(0.0, 1.0, 0.0), uv_rect=UV_METAL,
        )
    # Glowing levitating arcane energy orb hovering above casting palm!
    arml.add_ellipsoid(2.6, 2.6, 2.6, center=(5.6, -1.0, 12.8), lat_segs=5, lon_segs=8, uv_rect=UV_GLOW)
    arml.add_ring(
        segments=8, major_r=3.6, minor_rx=0.45, minor_ry=0.45,
        center=(0.0, 0.0, 0.0), uv_outer=UV_METAL, uv_inner=UV_GLOW, uv_cap=UV_METAL,
        transform=compose_tf(_rx_tf(-28.0), _rz_tf(20.0), translate_tf(5.6, -1.0, 12.8)),
    )
    arml.children.append(PieceMesh("flare_dgun", (5.6, -1.0, 15.0)))
    arml.children.append(PieceMesh("nano", (5.6, -1.0, 14.2)))
    torso.children.append(arml)

    base.children.append(torso)
    return base, 26.0, 54.5, (0.0, 27.0, 1.2)


# ---------------------------------------------------------------------------
# 4. VANGUARD SUPPORT — "Seraphim Aegis-Warden" (zzz_moba_com_support)
#    Graceful winged paladin / nano-medic guardian:
#    3 pairs of angled metallic/glowing seraphim emitter wings (`wings`),
#    radiant crowned paladin helm with glowing emerald-teal visor,
#    tall Aegis Nano-Beacon Staff (right), curved glowing-rimmed Aegis Buckler
#    Shield (left), clean ceremonial armored greaves & tabard. Height: ~52 elmos.
# ---------------------------------------------------------------------------

def build_com_support() -> Tuple[PieceMesh, float, float, Vec3]:
    """Seraphim Aegis-Warden — graceful winged paladin vanguard support commander."""
    base = PieceMesh("base", (0.0, 0.0, 0.0))

    # --- Torso (world y = 24.5) ---
    torso = PieceMesh("torso", (0.0, 24.5, 0.0))

    # Sculpted ceremonial pearl-silver pelvis & gold belt
    torso.add_tapered_box(
        -5.6, 5.6, -4.4, 4.6, -3.4,
        -5.0, 5.0, -4.0, 4.2, 2.4,
        uv_side=UV_PRIMARY, uv_top=UV_METAL, uv_front=UV_PRIMARY,
    )
    torso.add_prism(
        sides=8, r_bot=5.4, r_top=5.4, y_bot=1.4, y_top=3.2,
        uv_side=UV_METAL, uv_cap=UV_METAL, phase=math.pi / 8.0,
    )
    torso.add_octahedron(1.6, 2.0, center=(0.0, 2.3, 5.4), uv_rect=UV_GLOW)

    # Graceful tapered teamcolor ceremonial front & rear split tabards (clean silhouette between legs!)
    torso.add_tapered_box(
        -2.2, 2.2, 4.6, 5.8, -12.6,
        -3.0, 3.0, 4.4, 5.6, 1.4,
        uv_side=UV_TEAM, uv_top=UV_METAL, uv_front=UV_TEAM,
    )
    torso.add_box(-2.5, 2.5, -13.2, -11.8, 4.4, 6.0, uv_side=UV_METAL, uv_top=UV_METAL)
    torso.add_tapered_box(
        -3.4, 3.4, -6.4, -5.0, -13.4,
        -4.2, 4.2, -5.4, -4.2, 2.2,
        uv_side=UV_TEAM, uv_top=UV_METAL, uv_front=UV_TEAM,
    )
    torso.add_box(-3.8, 3.8, -14.0, -12.6, -6.6, -4.8, uv_side=UV_METAL, uv_top=UV_METAL)
    # Ceremonial armored side hip faulds
    for sx in (-1.0, 1.0):
        fx0, fx1 = (5.4, 8.0) if sx > 0 else (-8.0, -5.4)
        torso.add_tapered_box(
            fx0, fx1, -4.0, 4.0, -6.8,
            fx0 * 0.88, fx1 * 0.90, -3.4, 3.4, 1.8,
            uv_side=UV_PRIMARY, uv_top=UV_METAL, uv_front=UV_TEAM,
        )

    # Clean sculpted alabaster-silver paladin cuirass with gold filigree ribs
    torso.add_tapered_box(
        -5.2, 5.2, -4.4, 4.8, 2.6,
        -8.4, 8.4, -5.8, 6.2, 14.4,
        uv_side=UV_PRIMARY, uv_top=UV_PRIMARY, uv_front=UV_PRIMARY,
    )
    for sx in (-1.0, 1.0):
        px0, px1 = (2.0, 8.0) if sx > 0 else (-8.0, -2.0)
        torso.add_tapered_box(
            px0 * 0.86, px1 * 0.88, 4.6, 6.6, 4.8,
            px0, px1, 5.2, 7.6, 13.6,
            uv_side=UV_TEAM, uv_top=UV_METAL, uv_front=UV_TEAM,
        )
    # Radiant emerald-teal Aegis Heart Emblem on sternum
    torso.add_prism(
        sides=8, r_bot=2.8, r_top=2.3, y_bot=5.8, y_top=7.9,
        center=(0.0, 9.5, 0.0), axis="z", uv_side=UV_METAL, uv_cap=UV_METAL,
    )
    torso.add_octahedron(2.0, 3.0, center=(0.0, 9.5, 8.0), uv_rect=UV_GLOW)
    # Winged ceremonial collar
    torso.add_prism(
        sides=8, r_bot=6.6, r_top=5.6, y_bot=13.6, y_top=15.8,
        uv_side=UV_METAL, uv_cap=UV_PRIMARY, phase=math.pi / 8.0,
    )

    # --- 3 Pairs of Angled Metallic/Glowing Seraphim Emitter Wings (`wings`) ---
    wings = PieceMesh("wings", (0.0, 12.6, -5.6))
    # Central angelic nano-generator pack on back
    wings.add_tapered_box(
        -4.4, 4.4, -4.2, 1.4, -4.4,
        -3.8, 3.8, -3.6, 1.2, 4.4,
        uv_side=UV_PRIMARY, uv_top=UV_METAL,
    )
    wings.add_octahedron(2.2, 3.2, center=(0.0, 0.4, -4.6), uv_rect=UV_GLOW)

    # 3 distinct pairs of seraphim emitter wings fanning grandly behind shoulders!
    # Tier 0 (Upper soaring wing — reaches world y ~ 53.0!), Tier 1 (Wide sweeping mid wing), Tier 2 (Lower guardian wing)
    wing_tiers = [
        # (root_y, tip_x, tip_y, tip_z, width_blade, width_glow)
        (2.4, 22.5, 15.8, -8.5, 5.4, 3.0),
        (0.0, 25.5, 5.4, -9.8, 5.2, 2.8),
        (-2.6, 19.6, -6.2, -8.8, 4.6, 2.5),
    ]
    for sx in (-1.0, 1.0):
        # Armored curved golden wing-shoulder joint arch
        wings.add_limb(
            (sx * 3.0, 2.0, -1.0), (sx * 8.6, 5.8, -3.8),
            r0=1.6, r1=1.25, sides=6, uv_side=UV_METAL,
        )
        for ry, tx, ty, tz, wb, wg in wing_tiers:
            # Polished gold-bronze leading structural feather spine
            wings.add_limb(
                (sx * 3.2, ry, -1.2),
                (sx * (tx * 0.72), ry + (ty - ry) * 0.72, tz * 0.72),
                r0=1.05, r1=0.62, sides=6, uv_side=UV_METAL,
            )
            # Pearl-silver & teamcolor core feather fairing
            wings.add_blade(
                (sx * 3.4, ry, -1.2),
                (sx * (tx * 0.78), ry + (ty - ry) * 0.78, tz * 0.78),
                width=wb, thickness=1.15, normal_hint=(0.0, 0.35, 1.0), uv_rect=UV_TEAM,
            )
            # Luminous emerald-teal energy feather blade extending gracefully past metallic core!
            wings.add_blade(
                (sx * 6.8, ry + (ty - ry) * 0.16, -2.6),
                (sx * tx, ty, tz),
                width=wg, thickness=0.72, normal_hint=(0.0, 0.35, 1.0), uv_rect=UV_GLOW,
            )
    torso.children.append(wings)

    # --- Head: Radiant Crowned Paladin Helm with Glowing Emerald-Teal Visor ---
    head = PieceMesh("head", (0.0, 15.4, 0.5))
    head.add_prism(sides=6, r_bot=2.2, r_top=2.0, y_bot=-1.0, y_top=1.8, uv_side=UV_METAL)
    # Pearl-silver knightly helm dome
    head.add_ellipsoid(3.6, 4.1, 3.9, center=(0.0, 4.4, 0.0), lat_segs=5, lon_segs=8, uv_rect=UV_PRIMARY)
    # Sculpted gold-bronze faceplate with luminous emerald-teal T-visor
    head.add_tapered_box(
        -2.9, 2.9, 1.4, 4.4, 1.2,
        -3.5, 3.5, 1.0, 4.6, 5.4,
        uv_side=UV_METAL, uv_top=UV_PRIMARY, uv_front=UV_METAL,
    )
    head.add_box(-2.8, 2.8, 3.9, 4.8, 4.1, 5.0, uv_side=UV_GLOW, uv_front=UV_GLOW)
    head.add_box(-0.55, 0.55, 2.0, 4.8, 4.1, 5.0, uv_side=UV_GLOW, uv_front=UV_GLOW)
    # Swept angelic golden wing-crests on temples + central paladin comb
    head.add_blade((0.0, 7.6, 2.6), (0.0, 10.6, -4.6), width=2.0, thickness=0.85, normal_hint=(1.0, 0.0, 0.0), uv_rect=UV_METAL)
    for sx in (-1.0, 1.0):
        head.add_blade(
            (sx * 3.4, 4.8, 0.4), (sx * 7.2, 9.2, -3.8),
            width=2.4, thickness=0.75, normal_hint=(0.0, 0.4, 1.0), uv_rect=UV_METAL,
        )
    # Floating radiant emerald-gold seraphic crown halo above helm (world y ~ 50.5)
    head.add_ring(
        segments=12, major_r=4.6, minor_rx=0.62, minor_ry=0.52,
        center=(0.0, 10.2, -0.4), uv_outer=UV_METAL, uv_inner=UV_GLOW, uv_cap=UV_GLOW,
        transform=_rx_tf(-14.0),
    )
    torso.children.append(head)

    # --- Right Arm (-X): Ceremonial Winged Pauldron + Tall Aegis Nano-Beacon Staff (bold outward silhouette!) ---
    armr = PieceMesh("armr", (-8.6, 12.2, 0.5))
    # Layered pearl-silver & teamcolor ceremonial pauldron with swept winglet
    armr.add_tapered_box(
        -5.0, 1.8, -4.4, 4.4, -0.8,
        -6.2, 1.0, -3.8, 3.8, 4.2,
        uv_side=UV_PRIMARY, uv_top=UV_TEAM, uv_front=UV_PRIMARY,
        transform=_rz_tf(22.0),
    )
    armr.add_blade((-2.6, 4.0, -1.0), (-7.8, 7.4, -4.2), width=2.6, thickness=0.85, normal_hint=(0.0, 0.5, 1.0), uv_rect=UV_METAL)
    armr.add_limb((-1.2, 0.0, 0.0), (-4.4, -6.0, 2.2), r0=2.3, r1=1.9, sides=6, uv_side=UV_PRIMARY)
    armr.add_ellipsoid(2.2, 2.1, 2.2, center=(-4.4, -6.0, 2.2), lat_segs=4, lon_segs=8, uv_rect=UV_METAL)
    armr.add_limb((-4.4, -6.0, 2.2), (-6.2, -4.8, 8.8), r0=2.1, r1=2.2, sides=6, uv_side=UV_PRIMARY)
    armr.add_box(-7.8, -4.6, -6.4, -3.2, 7.4, 10.4, uv_side=UV_METAL, uv_top=UV_METAL)

    # === TALL AEGIS NANO-BEACON STAFF (angled gracefully outward, spans world y = 7.0 to 54.0!) ===
    sb = (-6.0, -25.0, 6.2)
    st = (-8.2, 6.2, 11.8)
    armr.add_limb(sb, st, r0=0.95, r1=1.1, sides=6, uv_side=UV_METAL, uv_cap=UV_METAL)
    armr.add_cone(sides=6, r_bot=1.5, y_bot=0.0, y_top=-3.0, center=sb, uv_side=UV_METAL)
    # Pearl-silver & teamcolor ornamental collar sleeve below beacon
    armr.add_prism(
        sides=8, r_bot=1.6, r_top=2.2, y_bot=3.4, y_top=6.6,
        center=(-8.1, 0.0, 11.7), uv_side=UV_TEAM, uv_cap=UV_METAL,
    )
    # Radiant emerald-teal circular Halo Emitter + twin golden guardian prongs!
    bx, by, bz = -8.4, 10.8, 12.6
    armr.add_ring(
        segments=14, major_r=4.4, minor_rx=0.85, minor_ry=0.85,
        center=(0.0, 0.0, 0.0), uv_outer=UV_METAL, uv_inner=UV_GLOW, uv_cap=UV_GLOW,
        transform=compose_tf(_rx_tf(90.0), _ry_tf(18.0), translate_tf(bx, by, bz)),
    )
    # Suspended luminous emerald-teal nano-beacon crystal inside halo!
    armr.add_octahedron(2.1, 3.4, center=(bx, by, bz), uv_rect=UV_GLOW)
    # Top guardian lance finial spike (world y ~ 54.0!) & side golden wings on beacon head
    armr.add_blade((bx, by + 4.0, bz), (bx, by + 6.6, bz + 0.4), width=1.8, thickness=0.72, normal_hint=(0.0, 0.0, 1.0), uv_rect=UV_GLOW)
    for wsx in (-1.0, 1.0):
        armr.add_blade(
            (bx + wsx * 3.6, by - 2.0, bz), (bx + wsx * 6.8, by + 2.6, bz - 0.8),
            width=2.1, thickness=0.7, normal_hint=(0.0, 0.0, 1.0), uv_rect=UV_METAL,
        )
    armr.children.append(PieceMesh("flare_primary", (bx, by + 0.6, bz + 1.6)))
    torso.children.append(armr)

    # --- Left Arm (+X): Winged Pauldron + Curved Glowing-Rimmed Aegis Buckler Shield ---
    arml = PieceMesh("arml", (8.6, 12.2, 0.5))
    arml.add_tapered_box(
        -1.8, 5.0, -4.4, 4.4, -0.8,
        -1.0, 6.2, -3.8, 3.8, 4.2,
        uv_side=UV_PRIMARY, uv_top=UV_TEAM, uv_front=UV_PRIMARY,
        transform=_rz_tf(-22.0),
    )
    arml.add_blade((2.6, 4.0, -1.0), (7.8, 7.4, -4.2), width=2.6, thickness=0.85, normal_hint=(0.0, 0.5, 1.0), uv_rect=UV_METAL)
    arml.add_limb((1.2, 0.0, 0.0), (3.8, -6.2, 2.2), r0=2.3, r1=1.9, sides=6, uv_side=UV_PRIMARY)
    arml.add_ellipsoid(2.2, 2.1, 2.2, center=(3.8, -6.2, 2.2), lat_segs=4, lon_segs=8, uv_rect=UV_METAL)
    arml.add_limb((3.8, -6.2, 2.2), (4.8, -5.0, 9.0), r0=2.1, r1=2.2, sides=6, uv_side=UV_PRIMARY)

    # === CURVED GLOWING-RIMMED AEGIS BUCKLER SHIELD ===
    sh_tf = compose_tf(_ry_tf(24.0), _rx_tf(-8.0), translate_tf(6.6, -4.6, 10.8))
    # Upper wide curved pearl-silver buckler body
    arml.add_tapered_box(
        -5.8, 5.8, -1.1, 1.2, -1.4,
        -6.8, 6.8, -1.1, 1.2, 7.2,
        uv_side=UV_METAL, uv_top=UV_METAL, uv_front=UV_PRIMARY,
        transform=sh_tf,
    )
    # Lower gracefully tapered heater point
    arml.add_tapered_box(
        -1.4, 1.4, -1.0, 1.1, -10.8,
        -5.8, 5.8, -1.1, 1.2, -1.4,
        uv_side=UV_METAL, uv_top=UV_PRIMARY, uv_front=UV_PRIMARY,
        transform=sh_tf,
    )
    # Angled glowing emerald-teal energy rim wings framing the buckler!
    for wsx in (-1.0, 1.0):
        wing_tf = compose_tf(_ry_tf(-wsx * 22.0), translate_tf(wsx * 6.8, 0.2, -0.8), sh_tf)
        arml.add_tapered_box(
            -1.4, 1.4, -0.7, 0.9, -7.8,
            -2.0, 2.0, -0.7, 0.9, 7.6,
            uv_side=UV_GLOW, uv_top=UV_GLOW, uv_front=UV_GLOW,
            transform=wing_tf,
        )
    # Bold teamcolor & gold cross crest on buckler face + central emerald emitter gem
    arml.add_box(-1.3, 1.3, -9.8, 7.2, 1.1, 1.9, uv_side=UV_TEAM, uv_front=UV_TEAM, transform=sh_tf)
    arml.add_box(-6.4, 6.4, 1.0, 3.0, 1.1, 1.9, uv_side=UV_TEAM, uv_front=UV_TEAM, transform=sh_tf)
    arml.add_box(-6.9, 6.9, 6.8, 8.2, -1.2, 1.8, uv_side=UV_METAL, uv_top=UV_METAL, transform=sh_tf)
    arml.add_octahedron(2.1, 3.0, center=(0.0, 1.8, 2.1), uv_rect=UV_GLOW, transform=sh_tf)
    # Underslung nano/D-Gun projector emitter on forearm
    arml.add_prism(
        sides=8, r_bot=1.35, r_top=1.1, y_bot=8.2, y_top=14.6,
        center=(2.8, -5.8, 0.0), axis="z", uv_side=UV_METAL, uv_cap=UV_GLOW,
    )
    arml.children.append(PieceMesh("flare_dgun", (2.8, -5.8, 15.2)))
    arml.children.append(PieceMesh("nano", (2.8, -5.0, 14.6)))
    torso.children.append(arml)

    base.children.append(torso)

    # --- Clean Ceremonial Armored Greaves in graceful A-stance planted strictly at y = 0.0 ---
    for name, sx in (("legl", 5.4), ("legr", -5.4)):
        leg = PieceMesh(name, (sx, 22.8, 0.0))
        # Sculpted pearl-silver thigh overlapping pelvis
        leg.add_limb((0.0, 1.4, 0.0), (0.0, -9.6, 0.6), r0=3.1, r1=2.4, sides=6, uv_side=UV_PRIMARY)
        # Ornate pointed gold & teamcolor diamond knee cop
        leg.add_tapered_box(
            -2.6, 2.6, 2.0, 4.6, -11.6,
            -1.9, 1.9, 2.4, 4.8, -7.0,
            uv_side=UV_METAL, uv_top=UV_METAL, uv_front=UV_TEAM,
        )
        # Sleek tapered ceremonial alabaster greave with gold shin ridge
        leg.add_limb((0.0, -9.4, 0.6), (0.0, -19.8, 0.0), r0=2.55, r1=2.15, sides=6, uv_side=UV_PRIMARY)
        leg.add_box(-0.75, 0.75, -19.2, -11.2, 2.4, 3.6, uv_side=UV_METAL, uv_front=UV_TEAM)
        # Ceremonial armored sabaton boot planted flat at y = -22.8 (world y = 0.0!)
        leg.add_tapered_box(
            -3.0, 3.0, -3.4, 6.4, -22.8,
            -2.3, 2.3, -2.6, 4.2, -19.2,
            uv_side=UV_METAL, uv_top=UV_PRIMARY, uv_front=UV_TEAM,
        )
        base.children.append(leg)

    return base, 26.5, 53.5, (0.0, 26.5, 1.4)


# ---------------------------------------------------------------------------
# Commander Class Specifications (Models, Palettes, Weapons, Metadata)
# ---------------------------------------------------------------------------

COMMANDER_SPECS: List[Dict[str, Any]] = [
    {
        "class_id": "marksman",
        "base_id": "zzz_moba_com_marksman",
        "title": "MARKSMAN · Valkyrie Rail-Sniper",
        "display_name": "Valkyrie Rail-Sniper (Marksman)",
        "short_name": "Valkyrie Rail-Sniper",
        "role_label": "Marksman",
        "description": "Sleek V-wing cyber-ranger Marksman Commander armed with a long twin-rail Gauss Sniper Rifle and D-Gun gauntlet.",
        "badge": "ADC",
        "builder": build_com_marksman,
        "accent": (255, 184, 52),
        "tex_cfg": {
            "primary_rgb": (108, 118, 134),
            "secondary_rgb": (232, 178, 68),
            "glow_rgb": (255, 192, 56),
            "metal_rgb": (54, 60, 72),
            "style": "hextech",
            "use_teamcolor": True,
        },
        "yaw_deg": 42.0,
        "pitch_deg": 16.0,
        "weapon": {
            "key": "valkyrie_railgun",
            "name": "Valkyrie Railgun",
            "weapontype": "BeamLaser",
            "rgbcolor": "1.0 0.72 0.18",
            "explosiongenerator": "custom:laserhit-medium-red",
            "reloadtime": 0.75,
            "base_range": 310,
            "beamtime": 0.12,
            "thickness": 3.4,
            "corethickness": 0.32,
            "weaponvelocity": 1500,
            "soundstart": "lasrfir1",
        },
        "lus_kind": "strider",
    },
    {
        "class_id": "juggernaut",
        "base_id": "zzz_moba_com_juggernaut",
        "title": "JUGGERNAUT · Colossus Siege-Titan",
        "display_name": "Colossus Siege-Titan (Juggernaut)",
        "short_name": "Colossus Siege-Titan",
        "role_label": "Juggernaut",
        "description": "Heavily armored dreadnought Juggernaut Commander wielding a Seismic War-Hammer Plasma Cannon and Riot Bulwark Tower-Shield.",
        "badge": "TNK",
        "builder": build_com_juggernaut,
        "accent": (255, 96, 44),
        "tex_cfg": {
            "primary_rgb": (48, 52, 62),
            "secondary_rgb": (224, 126, 48),
            "glow_rgb": (255, 86, 36),
            "metal_rgb": (96, 102, 116),
            "style": "hextech",
            "use_teamcolor": True,
        },
        "yaw_deg": 35.0,
        "pitch_deg": 18.0,
        "weapon": {
            "key": "siege_plasma_cannon",
            "name": "Siege Plasma Cannon",
            "weapontype": "LaserCannon",
            "rgbcolor": "1.0 0.34 0.12",
            "explosiongenerator": "custom:laserhit-medium-red",
            "reloadtime": 0.85,
            "base_range": 310,
            "duration": 0.08,
            "thickness": 4.0,
            "corethickness": 0.36,
            "weaponvelocity": 840,
            "soundstart": "lasrfir3",
        },
        "lus_kind": "juggernaut",
    },
    {
        "class_id": "mage",
        "base_id": "zzz_moba_com_mage",
        "title": "BATTLE MAGE · Arcanist Spell-Archon",
        "display_name": "Arcanist Spell-Archon (Mage)",
        "short_name": "Arcanist Spell-Archon",
        "role_label": "Mage",
        "description": "Levitating Hextech Battle Mage Commander hovering above a rotating rune ring, armed with an Arcane Prism Staff and spell-conduit orb.",
        "badge": "MGE",
        "builder": build_com_mage,
        "accent": (196, 92, 255),
        "tex_cfg": {
            "primary_rgb": (46, 50, 92),
            "secondary_rgb": (228, 190, 88),
            "glow_rgb": (204, 88, 255),
            "metal_rgb": (188, 154, 74),
            "style": "hextech",
            "use_teamcolor": True,
        },
        "yaw_deg": 26.0,
        "pitch_deg": 17.0,
        "weapon": {
            "key": "arcane_plasma_bolt",
            "name": "Arcane Plasma Bolt",
            "weapontype": "LaserCannon",
            "rgbcolor": "0.72 0.32 1.0",
            "explosiongenerator": "custom:laserhit-medium-purple",
            "reloadtime": 0.70,
            "base_range": 310,
            "duration": 0.08,
            "thickness": 3.4,
            "corethickness": 0.34,
            "weaponvelocity": 880,
            "soundstart": "lasrfir3",
        },
        "lus_kind": "mage",
    },
    {
        "class_id": "support",
        "base_id": "zzz_moba_com_support",
        "title": "VANGUARD SUPPORT · Seraphim Aegis-Warden",
        "display_name": "Seraphim Aegis-Warden (Support)",
        "short_name": "Seraphim Aegis-Warden",
        "role_label": "Support",
        "description": "Winged paladin Vanguard Support Commander bearing an Aegis Nano-Beacon Staff and glowing-rimmed Aegis Buckler Shield.",
        "badge": "SUP",
        "builder": build_com_support,
        "accent": (42, 232, 188),
        "tex_cfg": {
            "primary_rgb": (208, 214, 224),
            "secondary_rgb": (230, 192, 96),
            "glow_rgb": (46, 238, 192),
            "metal_rgb": (196, 162, 86),
            "style": "hextech",
            "use_teamcolor": True,
        },
        "yaw_deg": 26.0,
        "pitch_deg": 17.0,
        "weapon": {
            "key": "aegis_pulse_lance",
            "name": "Aegis Pulse Lance",
            "weapontype": "BeamLaser",
            "rgbcolor": "0.18 0.92 0.74",
            "explosiongenerator": "custom:laserhit-medium-green",
            "reloadtime": 0.75,
            "base_range": 310,
            "beamtime": 0.12,
            "thickness": 3.4,
            "corethickness": 0.32,
            "weaponvelocity": 1450,
            "soundstart": "lasrfir1",
        },
        "lus_kind": "support",
    },
    {
        "class_id": "reaper",
        "base_id": "zzz_moba_com_reaper",
        "title": "REAPER · Revenant Scytheblade",
        "display_name": "Revenant Scytheblade (Reaper)",
        "short_name": "Revenant Scytheblade",
        "role_label": "Reaper",
        "description": "Agile Reaper Commander with a crimson energy scythe for finishing wounded enemies.",
        "badge": "FIN",
        "builder": build_com_reaper,
        "accent": (255, 66, 92),
        "tex_cfg": {
            "primary_rgb": (62, 28, 42),
            "secondary_rgb": (215, 32, 61),
            "glow_rgb": (255, 35, 68),
            "metal_rgb": (110, 98, 126),
            "style": "hextech",
            "use_teamcolor": True,
        },
        "yaw_deg": -19.0,
        "pitch_deg": 14.0,
        "weapon": {
            "key": "crescent_arc",
            "name": "Crescent Arc",
            "weapontype": "LaserCannon",
            "rgbcolor": "1.0 0.12 0.24",
            "explosiongenerator": "custom:laserhit-medium-red",
            "reloadtime": 0.60,
            "base_range": 310,
            "duration": 0.06,
            "thickness": 3.8,
            "corethickness": 0.32,
            "weaponvelocity": 1050,
            "soundstart": "lasrfir3",
        },
        "lus_kind": "reaper",
    },
    {
        "class_id": "tempest",
        "base_id": "zzz_moba_com_tempest",
        "title": "TEMPEST · Voltaic Stormcaller",
        "display_name": "Voltaic Stormcaller (Tempest)",
        "short_name": "Voltaic Stormcaller",
        "role_label": "Tempest",
        "description": "Tempest Commander with twin Tesla coils and pulse gauntlets for controlling enemy advances.",
        "badge": "CTL",
        "builder": build_com_tempest,
        "accent": (82, 207, 255),
        "tex_cfg": {
            "primary_rgb": (207, 232, 246),
            "secondary_rgb": (84, 141, 214),
            "glow_rgb": (45, 211, 255),
            "metal_rgb": (26, 45, 72),
            "style": "hextech",
            "use_teamcolor": True,
        },
        "yaw_deg": 24.0,
        "pitch_deg": 16.0,
        "weapon": {
            "key": "voltaic_pulse",
            "name": "Voltaic Pulse",
            "weapontype": "BeamLaser",
            "rgbcolor": "0.24 0.84 1.0",
            "explosiongenerator": "custom:laserhit-medium-blue",
            "reloadtime": 0.80,
            "base_range": 310,
            "beamtime": 0.10,
            "thickness": 3.2,
            "corethickness": 0.36,
            "weaponvelocity": 1500,
            "soundstart": "lasrfir1",
        },
        "lus_kind": "tempest",
    },
    {
        "class_id": "marshal",
        "base_id": "zzz_moba_com_marshal",
        "title": "MARSHAL · Suncrest Standard-Bearer",
        "display_name": "Suncrest Standard-Bearer (Marshal)",
        "short_name": "Suncrest Standard-Bearer",
        "role_label": "Marshal",
        "description": "Golden Marshal Commander carrying twin battle standards, a solar cannon and a shield to lead the charge.",
        "badge": "LDR",
        "builder": build_com_marshal,
        "accent": (255, 209, 82),
        "tex_cfg": {
            "primary_rgb": (230, 164, 52),
            "secondary_rgb": (232, 202, 148),
            "glow_rgb": (255, 234, 146),
            "metal_rgb": (38, 62, 122),
            "style": "hextech",
            "use_teamcolor": True,
        },
        "yaw_deg": 22.0,
        "pitch_deg": 16.0,
        "weapon": {
            "key": "solar_cannon",
            "name": "Solar Cannon",
            "weapontype": "LaserCannon",
            "rgbcolor": "1.0 0.78 0.21",
            "explosiongenerator": "custom:laserhit-medium-red",
            "reloadtime": 0.90,
            "base_range": 310,
            "duration": 0.10,
            "thickness": 4.2,
            "corethickness": 0.40,
            "weaponvelocity": 920,
            "soundstart": "lasrfir3",
        },
        "lus_kind": "marshal",
    },
]


# ---------------------------------------------------------------------------
# UnitDef Generator (Lv 1-10 per Commander Class, Zero Duplicate Models/Tex)
# ---------------------------------------------------------------------------

def unit_id_for_level(base_id: str, lvl: int) -> str:
    return base_id if lvl == 1 else f"{base_id}lvl{lvl}"


def format_commander_unitdef(spec: Dict[str, Any], lvl: int) -> str:
    """Render one engine-verified BAR MOBA Champion Commander UnitDef for level 1..10."""
    base_id = spec["base_id"]
    uid = unit_id_for_level(base_id, lvl)
    class_id = spec["class_id"]
    w = spec["weapon"]
    w_key = w["key"]

    health = int(math.floor(2200 + (lvl - 1) * 380 + (lvl - 1) * (lvl - 1) * 5))
    autoheal = 8 + (lvl - 1) * 2
    power = 1000 + lvl * 150
    target_dps = 155 + (lvl - 1) * 35
    w_range = int(w["base_range"] + (lvl - 1) * 5)
    reloadtime = float(w["reloadtime"])
    dmg_default = int(math.floor(target_dps * reloadtime + 0.5))
    dmg_subs = max(5, dmg_default // 4)

    display_name = (
        spec["display_name"]
        if lvl == 1
        else f"{spec['short_name']} Lv.{lvl} ({spec['role_label']})"
    )

    if w["weapontype"] == "BeamLaser":
        extra_weapon_lines = (
            f"\t\t\t\tbeamtime = {w['beamtime']:.2f},\n"
            f"\t\t\t\tcorethickness = {w['corethickness']:.2f},\n"
            f"\t\t\t\tlaserflaresize = 8,\n"
        )
    else:
        extra_weapon_lines = (
            f"\t\t\t\tcorethickness = {w['corethickness']:.2f},\n"
            f"\t\t\t\tduration = {w['duration']:.2f},\n"
            f"\t\t\t\tlaserflaresize = 8,\n"
        )

    return f"""return {{
\t{uid} = {{
\t\tautoheal = {autoheal},
\t\tbuilddistance = 380,
\t\tbuilder = true,
\t\tbuildpic = "{base_id}.dds",
\t\tbuildtime = 75000,
\t\tcanattack = true,
\t\tcancapture = false,
\t\tcancloak = true,
\t\tcanmanualfire = true,
\t\tcanmove = true,
\t\tcanreclaim = false,
\t\tcanresurrect = false,
\t\tcapturable = false,
\t\tcloakcost = 0,
\t\tcloakcostmoving = 0,
\t\tcollisionvolumeoffsets = "0 26 0",
\t\tcollisionvolumescales = "28 52 28",
\t\tcollisionvolumetype = "CylY",
\t\tcorpse = "",
\t\tdescription = "{spec['description']}",
\t\tenergycost = 26000,
\t\tenergymake = 20,
\t\tenergystorage = 1000,
\t\texplodeas = "",
\t\tfootprintx = 3,
\t\tfootprintz = 3,
\t\thealth = {health},
\t\tidleautoheal = 0,
\t\tmaxacc = 0.22,
\t\tmaxdec = 1.15,
\t\tmaxslope = 20,
\t\tmaxwaterdepth = 35,
\t\tmetalcost = 2700,
\t\tmetalmake = 0,
\t\tmetalstorage = 0,
\t\tmincloakdistance = 50,
\t\tmovementclass = "COMMANDERBOT",
\t\tname = "{display_name}",
\t\tnochasecategory = "VTOL",
\t\tobjectname = "{base_id}.s3o",
\t\tpower = {power},
\t\tradardistance = 700,
\t\treclaimable = false,
\t\tscript = "{base_id}.lua",
\t\tseismicsignature = 0,
\t\tselfdestructas = "",
\t\tshowplayername = true,
\t\tsightdistance = 500,
\t\tspeed = 65,
\t\tturninplace = true,
\t\tturninplaceanglelimit = 140,
\t\tturninplacespeedlimit = 1.5,
\t\tturnrate = 1200,
\t\tupright = true,
\t\tworkertime = 300,
\t\tbuildoptions = {{
\t\t\t[1] = "zzz_moba_ward",
\t\t}},
\t\tcustomparams = {{
\t\t\tiscommander = true,
\t\t\tmoba_class_commander = "{class_id}",
\t\t\tmoba_level = "{lvl}",
\t\t\tmodel_author = "Within Reason MOBA Pack",
\t\t\tparalyzemultiplier = 0,
\t\t\treaimtime = 5,
\t\t}},
\t\tsounds = {{
\t\t\tcanceldestruct = "",
\t\t\tunderattack = "",
\t\t}},
\t\tweapondefs = {{
\t\t\t{w_key} = {{
\t\t\t\tareaofeffect = 14,
\t\t\t\tavoidfeature = false,
\t\t\t\tavoidfriendly = false,
\t\t\t\tcollidefriendly = false,
{extra_weapon_lines}\t\t\t\tcraterareaofeffect = 0,
\t\t\t\tcraterboost = 0,
\t\t\t\tcratermult = 0,
\t\t\t\tedgeeffectiveness = 0.2,
\t\t\t\texplosiongenerator = "{w['explosiongenerator']}",
\t\t\t\timpulsefactor = 0,
\t\t\t\tname = "{w['name']}",
\t\t\t\tnoselfdamage = true,
\t\t\t\trange = {w_range},
\t\t\t\treloadtime = {reloadtime:.2f},
\t\t\t\trgbcolor = "{w['rgbcolor']}",
\t\t\t\tsoundhitwet = "sizzle",
\t\t\t\tsoundstart = "{w['soundstart']}",
\t\t\t\tthickness = {w['thickness']:.1f},
\t\t\t\ttolerance = 16000,
\t\t\t\tturret = true,
\t\t\t\tweapontype = "{w['weapontype']}",
\t\t\t\tweaponvelocity = {w['weaponvelocity']},
\t\t\t\tdamage = {{
\t\t\t\t\tdefault = {dmg_default},
\t\t\t\t\tsubs = {dmg_subs},
\t\t\t\t}},
\t\t\t}},
\t\t\tdisintegrator = {{
\t\t\t\tareaofeffect = 72,
\t\t\t\tavoidfeature = false,
\t\t\t\tavoidfriendly = false,
\t\t\t\tavoidground = false,
\t\t\t\tavoidneutral = false,
\t\t\t\tcegtag = "dgunprojectile",
\t\t\t\tcommandfire = true,
\t\t\t\tcraterareaofeffect = 0,
\t\t\t\tcraterboost = 0,
\t\t\t\tcratermult = 0,
\t\t\t\tedgeeffectiveness = 0.55,
\t\t\t\tenergypershot = 400,
\t\t\t\texplosiongenerator = "custom:expldgun",
\t\t\t\tfirestarter = 100,
\t\t\t\timpulseboost = 0,
\t\t\t\timpulsefactor = 0,
\t\t\t\tname = "Disintegrator",
\t\t\t\tnoexplode = false,
\t\t\t\tnoselfdamage = true,
\t\t\t\trange = 350,
\t\t\t\treloadtime = 22.0,
\t\t\t\tsoundhit = "xplomas2",
\t\t\t\tsoundhitwet = "sizzle",
\t\t\t\tsoundstart = "disigun1",
\t\t\t\tsoundtrigger = true,
\t\t\t\ttolerance = 20000,
\t\t\t\tturret = true,
\t\t\t\tweapontype = "DGun",
\t\t\t\tweaponvelocity = 540,
\t\t\t\tdamage = {{
\t\t\t\t\tcommanders = 650,
\t\t\t\t\tdefault = 650,
\t\t\t\t}},
\t\t\t}},
\t\t}},
\t\tweapons = {{
\t\t\t[1] = {{
\t\t\t\tbadtargetcategory = "VTOL",
\t\t\t\tdef = "{w_key.upper()}",
\t\t\t\tonlytargetcategory = "NOTSUB",
\t\t\t}},
\t\t\t[2] = {{
\t\t\t\tdef = "DISINTEGRATOR",
\t\t\t\tonlytargetcategory = "NOTSUB",
\t\t\t}},
\t\t}},
\t}},
}}
"""


# ---------------------------------------------------------------------------
# Articulated LUS Scripts (Safe Nil-Guarded Helpers, All Required Callbacks)
# ---------------------------------------------------------------------------

def generate_commander_lus(lus_kind: str) -> str:
    """Generate an articulated, nil-safe LUS script tailored to the Commander class."""
    extra_pieces = ""
    extra_create = ""
    move_body = ""
    stop_body = ""
    fire1_body = ""
    explode_extra = ""

    if lus_kind in ("strider", "reaper", "tempest"):
        extra_pieces = """local wings = piece("wings")
local legl = piece("legl")
local legr = piece("legr")
"""
        move_body = """local function StrideWalk()
\tSignal(SIG_MOVE)
\tSetSignalMask(SIG_MOVE)
\tlocal step = 0
\twhile true do
\t\tlocal dir = (step % 2 == 0) and 1 or -1
\t\tsafeTurn(legl, x_axis, math.rad(30 * dir), math.rad(250))
\t\tsafeTurn(legr, x_axis, math.rad(-30 * dir), math.rad(250))
\t\tsafeMove(torso, y_axis, 1.4, 14)
\t\tsafeTurn(torso, x_axis, math.rad(7), math.rad(110))
\t\tsafeTurn(wings, x_axis, math.rad(-10), math.rad(120))
\t\tif not isAiming and not isBuilding then
\t\t\tsafeTurn(arml, x_axis, math.rad(-14 * dir), math.rad(160))
\t\t\tsafeTurn(armr, x_axis, math.rad(10 * dir), math.rad(140))
\t\tend
\t\tSleep(210)
\t\tsafeMove(torso, y_axis, -0.5, 16)
\t\tSleep(130)
\t\tstep = step + 1
\tend
end"""
        stop_body = """\tsafeTurn(legl, x_axis, 0, math.rad(260))
\tsafeTurn(legr, x_axis, 0, math.rad(260))
\tsafeMove(torso, y_axis, 0, 14)
\tsafeTurn(torso, x_axis, 0, math.rad(150))
\tsafeTurn(wings, x_axis, 0, math.rad(140))
\tif not isAiming and not isBuilding then
\t\tsafeTurn(arml, x_axis, 0, math.rad(180))
\t\tsafeTurn(armr, x_axis, 0, math.rad(180))
\tend"""
        fire1_body = """\tsafeMove(armr, z_axis, -3.4, 48)
\tsafeTurn(armr, x_axis, math.rad(-10), math.rad(260))
\tSleep(90)
\tsafeMove(armr, z_axis, 0, 16)
\tsafeTurn(armr, x_axis, 0, math.rad(180))"""
        explode_extra = """\tsafeExplode(wings, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tsafeExplode(legl, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tsafeExplode(legr, SFX.SHATTER + SFX.NO_HEATCLOUD)"""

    elif lus_kind in ("juggernaut", "marshal"):
        extra_pieces = """local legl = piece("legl")
local legr = piece("legr")
"""
        move_body = """local function StrideWalk()
\tSignal(SIG_MOVE)
\tSetSignalMask(SIG_MOVE)
\tlocal step = 0
\twhile true do
\t\tlocal dir = (step % 2 == 0) and 1 or -1
\t\tsafeTurn(legl, x_axis, math.rad(24 * dir), math.rad(185))
\t\tsafeTurn(legr, x_axis, math.rad(-24 * dir), math.rad(185))
\t\tsafeMove(torso, y_axis, 1.8, 12)
\t\tif not isAiming and not isBuilding then
\t\t\tsafeTurn(torso, y_axis, math.rad(6 * dir), math.rad(90))
\t\t\tsafeTurn(arml, x_axis, math.rad(-12 * dir), math.rad(120))
\t\t\tsafeTurn(armr, x_axis, math.rad(14 * dir), math.rad(130))
\t\tend
\t\tSleep(260)
\t\tsafeMove(torso, y_axis, -0.8, 18)
\t\tSleep(160)
\t\tstep = step + 1
\tend
end"""
        stop_body = """\tsafeTurn(legl, x_axis, 0, math.rad(200))
\tsafeTurn(legr, x_axis, 0, math.rad(200))
\tsafeMove(torso, y_axis, 0, 14)
\tif not isAiming and not isBuilding then
\t\tsafeTurn(torso, y_axis, 0, math.rad(160))
\t\tsafeTurn(arml, x_axis, 0, math.rad(160))
\t\tsafeTurn(armr, x_axis, 0, math.rad(160))
\tend"""
        fire1_body = """\tsafeTurn(armr, x_axis, math.rad(-24), math.rad(380))
\tsafeMove(armr, z_axis, -2.6, 40)
\tSleep(130)
\tsafeTurn(armr, x_axis, math.rad(12), math.rad(460))
\tsafeMove(armr, z_axis, 1.8, 42)
\tSleep(110)
\tsafeTurn(armr, x_axis, 0, math.rad(200))
\tsafeMove(armr, z_axis, 0, 16)"""
        explode_extra = """\tsafeExplode(legl, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tsafeExplode(legr, SFX.SHATTER + SFX.NO_HEATCLOUD)"""

    elif lus_kind == "mage":
        extra_pieces = """local ring = piece("ring")
local halo = piece("halo")
"""
        extra_create = """\tsafeSpin(ring, y_axis, math.rad(48))
\tStartThread(ArcaneHover)"""
        move_body = """local function ArcaneHover()
\twhile true do
\t\tsafeMove(torso, y_axis, 2.2, 3.2)
\t\tsafeMove(halo, y_axis, 1.2, 2.2)
\t\tif torso then WaitForMove(torso, y_axis) else Sleep(650) end
\t\tsafeMove(torso, y_axis, -0.4, 3.2)
\t\tsafeMove(halo, y_axis, -0.6, 2.2)
\t\tif torso then WaitForMove(torso, y_axis) else Sleep(650) end
\tend
end

local function StrideWalk()
\tSignal(SIG_MOVE)
\tSetSignalMask(SIG_MOVE)
\tsafeTurn(torso, x_axis, math.rad(11), math.rad(110))
\tsafeTurn(halo, x_axis, math.rad(-14), math.rad(120))
\tsafeSpin(ring, y_axis, math.rad(105))
end"""
        stop_body = """\tsafeTurn(torso, x_axis, 0, math.rad(130))
\tsafeTurn(halo, x_axis, 0, math.rad(130))
\tsafeSpin(ring, y_axis, math.rad(48))"""
        fire1_body = """\tsafeTurn(armr, x_axis, math.rad(-22), math.rad(380))
\tsafeMove(armr, z_axis, 2.4, 32)
\tSleep(120)
\tsafeTurn(armr, x_axis, 0, math.rad(210))
\tsafeMove(armr, z_axis, 0, 16)"""
        explode_extra = """\tsafeExplode(ring, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\tsafeExplode(halo, SFX.EXPLODE + SFX.NO_HEATCLOUD)"""

    elif lus_kind == "support":
        extra_pieces = """local wings = piece("wings")
local legl = piece("legl")
local legr = piece("legr")
"""
        extra_create = """\tStartThread(SeraphimWingPulse)"""
        move_body = """local function SeraphimWingPulse()
\twhile true do
\t\tsafeMove(wings, y_axis, 1.2, 2.0)
\t\tsafeTurn(wings, x_axis, math.rad(-6), math.rad(14))
\t\tif wings then WaitForMove(wings, y_axis) else Sleep(700) end
\t\tsafeMove(wings, y_axis, -0.4, 2.0)
\t\tsafeTurn(wings, x_axis, math.rad(4), math.rad(14))
\t\tif wings then WaitForMove(wings, y_axis) else Sleep(700) end
\tend
end

local function StrideWalk()
\tSignal(SIG_MOVE)
\tSetSignalMask(SIG_MOVE)
\tlocal step = 0
\twhile true do
\t\tlocal dir = (step % 2 == 0) and 1 or -1
\t\tsafeTurn(legl, x_axis, math.rad(25 * dir), math.rad(220))
\t\tsafeTurn(legr, x_axis, math.rad(-25 * dir), math.rad(220))
\t\tsafeMove(torso, y_axis, 1.2, 12)
\t\tsafeTurn(torso, x_axis, math.rad(6), math.rad(100))
\t\tif not isAiming and not isBuilding then
\t\t\tsafeTurn(arml, x_axis, math.rad(-14 * dir), math.rad(150))
\t\t\tsafeTurn(armr, x_axis, math.rad(12 * dir), math.rad(150))
\t\tend
\t\tSleep(225)
\t\tsafeMove(torso, y_axis, -0.4, 14)
\t\tSleep(135)
\t\tstep = step + 1
\tend
end"""
        stop_body = """\tsafeTurn(legl, x_axis, 0, math.rad(230))
\tsafeTurn(legr, x_axis, 0, math.rad(230))
\tsafeMove(torso, y_axis, 0, 12)
\tsafeTurn(torso, x_axis, 0, math.rad(140))
\tif not isAiming and not isBuilding then
\t\tsafeTurn(arml, x_axis, 0, math.rad(170))
\t\tsafeTurn(armr, x_axis, 0, math.rad(170))
\tend"""
        fire1_body = """\tsafeTurn(armr, x_axis, math.rad(-18), math.rad(340))
\tsafeMove(armr, z_axis, 2.2, 30)
\tSleep(110)
\tsafeTurn(armr, x_axis, 0, math.rad(200))
\tsafeMove(armr, z_axis, 0, 14)"""
        explode_extra = """\tsafeExplode(wings, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\tsafeExplode(legl, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tsafeExplode(legr, SFX.SHATTER + SFX.NO_HEATCLOUD)"""
    else:
        raise ValueError(f"Unknown commander lus_kind: {lus_kind!r}")

    # Reuse the existing walking rigs but animate each new weapon independently.
    if lus_kind == "reaper":
        fire1_body = """\tsafeTurn(armr, x_axis, math.rad(-24), math.rad(380))
\tsafeTurn(armr, y_axis, math.rad(-28), math.rad(360))
\tSleep(90)
\tsafeTurn(armr, x_axis, math.rad(12), math.rad(420))
\tsafeTurn(armr, y_axis, math.rad(16), math.rad(480))
\tSleep(100)
\tsafeTurn(armr, x_axis, 0, math.rad(200))
\tsafeTurn(armr, y_axis, 0, math.rad(200))"""
    elif lus_kind == "tempest":
        fire1_body = """\tsafeMove(wings, y_axis, 1.8, 24)
\tsafeMove(armr, z_axis, 2.2, 32)
\tSleep(120)
\tsafeMove(wings, y_axis, 0, 12)
\tsafeMove(armr, z_axis, 0, 16)"""
    elif lus_kind == "marshal":
        fire1_body = """\tsafeMove(armr, z_axis, -3.6, 45)
\tsafeTurn(armr, x_axis, math.rad(-12), math.rad(240))
\tSleep(130)
\tsafeMove(armr, z_axis, 0, 16)
\tsafeTurn(armr, x_axis, 0, math.rad(160))"""

    return f"""local base = piece("base")
local torso = piece("torso")
local head = piece("head")
local arml = piece("arml")
local armr = piece("armr")
local flare_primary = piece("flare_primary")
local flare_dgun = piece("flare_dgun")
local nano = piece("nano")
{extra_pieces}
local SIG_MOVE = 1
local SIG_AIM = 2
local SIG_RESTORE = 4
local SIG_FIRE = 8
local SIG_BUILD = 16
local SIG_DGUN = 32

local isAiming = false
local isBuilding = false
local dgunAimUntil = 0

local function safeTurn(p, axis, target, speed)
\tif p then Turn(p, axis, target, speed) end
end

local function safeMove(p, axis, target, speed)
\tif p then Move(p, axis, target, speed) end
end

local function safeSpin(p, axis, speed, accel)
\tif p then
\t\tif accel then Spin(p, axis, speed, accel) else Spin(p, axis, speed) end
\tend
end

local function safeExplode(p, flags)
\tif p then Explode(p, flags) end
end

{move_body}

local function RestoreAfterDelay()
\tSignal(SIG_RESTORE)
\tSetSignalMask(SIG_RESTORE)
\tSleep(2800)
\tisAiming = false
\tif not isBuilding then
\t\tsafeTurn(torso, y_axis, 0, math.rad(200))
\t\tsafeTurn(armr, x_axis, 0, math.rad(180))
\t\tsafeTurn(arml, x_axis, 0, math.rad(180))
\tend
end

local function PrimaryRecoil()
\tSignal(SIG_FIRE)
\tSetSignalMask(SIG_FIRE)
{fire1_body}
end

local function DGunRecoil()
\tSignal(SIG_DGUN)
\tSetSignalMask(SIG_DGUN)
\tsafeTurn(arml, x_axis, math.rad(-26), math.rad(420))
\tsafeMove(arml, z_axis, -2.8, 42)
\tSleep(140)
\tsafeTurn(arml, x_axis, 0, math.rad(210))
\tsafeMove(arml, z_axis, 0, 16)
end

function script.Create()
{extra_create}
end

function script.StartMoving()
\tStartThread(StrideWalk)
end

function script.StopMoving()
\tSignal(SIG_MOVE)
{stop_body}
end

function script.StartBuilding(heading, pitch)
\tSignal(SIG_BUILD)
\tSetSignalMask(SIG_BUILD)
\tisBuilding = true
\tsafeTurn(torso, y_axis, heading or 0, math.rad(300))
\tsafeTurn(arml, x_axis, -(pitch or 0) * 0.5 - math.rad(16), math.rad(260))
\tif torso then WaitForTurn(torso, y_axis) end
\tSetUnitValue(COB.INBUILDSTANCE, 1)
end

function script.StopBuilding()
\tSignal(SIG_BUILD)
\tisBuilding = false
\tSetUnitValue(COB.INBUILDSTANCE, 0)
\tsafeTurn(arml, x_axis, 0, math.rad(220))
\tif not isAiming then
\t\tsafeTurn(torso, y_axis, 0, math.rad(220))
\tend
end

function script.QueryNanoPiece()
\treturn nano or arml or torso or base
end

function script.AimFromWeapon(num)
\treturn torso or base
end

function script.QueryWeapon(num)
\tif num == 2 then
\t\treturn flare_dgun or arml or torso or base
\tend
\treturn flare_primary or armr or torso or base
end

function script.AimWeapon(num, heading, pitch)
\t-- Both weapons turn the torso. Manual fire must be able to finish a
\t-- half-turn without the next automatic shot cancelling its aim thread.
\t-- Release on firing, or after a half-turn plus two frames if cancelled.
\tlocal frame = Spring.GetGameFrame()
\tif num == 2 then
\t\tdgunAimUntil = frame + math.ceil(Game.gameSpeed / 2) + 2
\telseif frame < dgunAimUntil then
\t\treturn false
\tend
\tSignal(SIG_AIM)
\tSignal(SIG_RESTORE)
\tSetSignalMask(SIG_AIM)
\tisAiming = true
\tsafeTurn(torso, y_axis, heading or 0, math.rad(360))
\tif num == 2 then
\t\tsafeTurn(arml, x_axis, -(pitch or 0) * 0.65, math.rad(320))
\telse
\t\tsafeTurn(armr, x_axis, -(pitch or 0) * 0.65, math.rad(320))
\tend
\tif torso then WaitForTurn(torso, y_axis) end
\tStartThread(RestoreAfterDelay)
\treturn true
end

function script.FireWeapon(num)
\tif num == 2 then
\t\tdgunAimUntil = 0
\t\tStartThread(DGunRecoil)
\telse
\t\tStartThread(PrimaryRecoil)
\tend
end

function script.Killed(recentDamage, maxHealth)
\tsafeExplode(head, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\tsafeExplode(arml, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tsafeExplode(armr, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tsafeExplode(torso, SFX.EXPLODE + SFX.NO_HEATCLOUD)
{explode_extra}
\treturn 0
end
"""


# ---------------------------------------------------------------------------
# Verification Helpers
# ---------------------------------------------------------------------------

def _verify_commander_bundle(bundle: Dict[str, Any], root: PieceMesh) -> None:
    """Verify LUS callbacks, piece references, emitter pieces, textures, DDS, and Y bounds."""
    unit_id = bundle["unit_id"]
    pieces = set(bundle["validation"]["pieces"].keys())
    lus_text = Path(bundle["lus"]).read_text(encoding="utf-8")

    required_callbacks = (
        "script.Create",
        "script.StartMoving",
        "script.StopMoving",
        "script.StartBuilding",
        "script.StopBuilding",
        "script.QueryNanoPiece",
        "script.AimFromWeapon",
        "script.QueryWeapon",
        "script.AimWeapon",
        "script.FireWeapon",
        "script.Killed",
    )
    for cb in required_callbacks:
        if f"function {cb}(" not in lus_text:
            raise ValueError(f"{unit_id}: missing LUS callback {cb}")

    for pname in re.findall(r'piece\("([^"]+)"\)', lus_text):
        if pname not in pieces:
            raise ValueError(f"{unit_id}: LUS references unknown piece {pname!r} (available: {sorted(pieces)})")

    for emitter in ("flare_primary", "flare_dgun", "nano"):
        if emitter not in pieces:
            raise ValueError(f"{unit_id}: missing required emitter piece {emitter!r}")
        if bundle["validation"]["pieces"][emitter] != (0, 0):
            raise ValueError(f"{unit_id}: emitter piece {emitter!r} must have 0 verts/tris")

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

    def _collect_y(p: PieceMesh, py: float = 0.0) -> List[float]:
        cur_y = py + p.offset[1]
        vals = [v[1] + cur_y for v in p.vertices]
        for c in p.children:
            vals.extend(_collect_y(c, cur_y))
        return vals

    ys = _collect_y(root)
    bundle["min_y"] = min(ys)
    bundle["max_y"] = max(ys)


def _check_balanced_lua(text: str, label: str) -> None:
    """Lightweight structural syntax verifier (balanced braces/parens/quotes/blocks)."""
    depth_brace = 0
    depth_paren = 0
    in_str = False
    esc = False
    for ch in text:
        if in_str:
            if esc:
                esc = False
            elif ch == "\\":
                esc = True
            elif ch == '"':
                in_str = False
        else:
            if ch == '"':
                in_str = True
            elif ch == "{":
                depth_brace += 1
            elif ch == "}":
                depth_brace -= 1
            elif ch == "(":
                depth_paren += 1
            elif ch == ")":
                depth_paren -= 1
            if depth_brace < 0 or depth_paren < 0:
                raise ValueError(f"{label}: unbalanced delimiter (brace={depth_brace}, paren={depth_paren})")
    if in_str or depth_brace != 0 or depth_paren != 0:
        raise ValueError(f"{label}: unclosed literal or delimiter (str={in_str}, brace={depth_brace}, paren={depth_paren})")


# ---------------------------------------------------------------------------
# Public Entry Point
# ---------------------------------------------------------------------------

def build_all(pack_dir: Path, preview_out: Optional[Path] = None) -> List[Dict[str, Any]]:
    """
    Build all class-themed Champion Commander models/textures/DDS/LUS scripts
    plus Lv 1-10 UnitDefs under `pack_dir`, and optionally render a
    dual-team showcase PNG sheet.
    """
    pack_dir = Path(pack_dir)
    results: List[Dict[str, Any]] = []
    cards: List[Image.Image] = []

    for spec in COMMANDER_SPECS:
        base_id = spec["base_id"]
        root, radius, height, mid = spec["builder"]()
        lus_lua = generate_commander_lus(spec["lus_kind"])
        _check_balanced_lua(lus_lua, f"scripts/{base_id}.lua")

        lvl1_unitdef = format_commander_unitdef(spec, 1)
        _check_balanced_lua(lvl1_unitdef, f"units/{base_id}.lua")

        bundle = write_unit_bundle(
            pack_dir=pack_dir,
            unit_id=base_id,
            root=root,
            radius=radius,
            height=height,
            mid=mid,
            tex_cfg=spec["tex_cfg"],
            unitdef_lua=lvl1_unitdef,
            lus_lua=lus_lua,
            icon_accent_rgb=spec["accent"],
            badge=spec["badge"],
        )
        _verify_commander_bundle(bundle, root)
        v = bundle["validation"]

        # Record Lv 1 full bundle entry
        results.append(
            {
                "id": base_id,
                "name": spec["display_name"],
                "kind": "unit",
                "category": "ground",
                "description": spec["description"],
                "files": [
                    f"units/{base_id}.lua",
                    f"objects3d/{base_id}.s3o",
                    f"unittextures/{base_id}_1.png",
                    f"unittextures/{base_id}_2.png",
                    f"unitpics/{base_id}.dds",
                    f"scripts/{base_id}.lua",
                ],
                "validation": v,
                "min_y": bundle["min_y"],
                "max_y": bundle["max_y"],
                "level": 1,
                "class_id": spec["class_id"],
            }
        )

        # Write Lv 2..10 lightweight UnitDefs sharing the exact same .s3o, textures, DDS, and LUS!
        for lvl in range(2, 11):
            uid = unit_id_for_level(base_id, lvl)
            ud_lua = format_commander_unitdef(spec, lvl)
            _check_balanced_lua(ud_lua, f"units/{uid}.lua")
            ud_path = pack_dir / "units" / f"{uid}.lua"
            ud_path.parent.mkdir(parents=True, exist_ok=True)
            ud_path.write_text(ud_lua, encoding="utf-8")
            results.append(
                {
                    "id": uid,
                    "name": f"{spec['short_name']} Lv.{lvl} ({spec['role_label']})",
                    "kind": "unit",
                    "category": "ground",
                    "description": spec["description"],
                    "files": [f"units/{uid}.lua"],
                    "level": lvl,
                    "class_id": spec["class_id"],
                }
            )

        if preview_out is not None:
            w = spec["weapon"]
            sub = f"{w['name']}    /    {w['weapontype']}    ·    D-Gun ultimate"
            card = render_model_card(
                root=root,
                tex1_path=bundle["tex1"],
                tex2_path=bundle["tex2"],
                accent_rgb=spec["accent"],
                title=spec["title"],
                subtitle=sub,
                size=(560, 406),
                yaw_deg=spec["yaw_deg"],
                pitch_deg=spec["pitch_deg"],
                dual_team=True,
            )
            cards.append(card)

    if preview_out is not None and cards:
        render_showcase_sheet(
            cards=cards,
            out_path=preview_out,
            title="WITHIN REASON   /   MOBA CHAMPIONS",
            subtitle=f"{len(cards)} classes   ·   Blue and red team colors   ·   Levels 1–10",
            cols=4,
        )

    return results


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Build & verify BAR MOBA class-themed Champion Commanders"
    )
    parser.add_argument(
        "--pack-dir",
        type=Path,
        default=DEFAULT_PACK_DIR,
        help="Target mutator pack directory (default: mutators/moba-rift)",
    )
    parser.add_argument(
        "--preview",
        type=Path,
        default=None,
        help="Optional path to render the studio showcase PNG sheet",
    )
    args = parser.parse_args()

    results = build_all(args.pack_dir, preview_out=args.preview)
    base_entries = [r for r in results if r.get("level") == 1]
    print(f"Built {len(base_entries)} Champion Commander models & {len(results)} Lv 1-10 UnitDefs under {args.pack_dir}:")
    for b in base_entries:
        v = b["validation"]
        print(
            f"  [{b['id']}] {v['summary']} | "
            f"y=[{b['min_y']:.2f}..{b['max_y']:.2f}]"
        )
    if args.preview is not None:
        print(f"Showcase sheet written to: {args.preview}")


if __name__ == "__main__":
    main()
