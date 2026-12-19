#!/usr/bin/env python3
"""
River & Epic Bosses 3D Asset Builder for Within Reason's BAR MOBA Mode ("Summoner's Rift").

Generates binary `.s3o` 3D models, 512x512 RGBA procedural textures (`_1.png`, `_2.png`),
128x128 uncompressed BGRA `.dds` build icons, BAR UnitDef `.lua` files, and LUS animation
scripts under `mutators/moba-rift/` for:
  1. zzz_moba_scuttle         — Rift Scuttler (Gaia, use_teamcolor=False)
  2. zzz_moba_scuttle_shrine  — Speed & Vision Shrine (Team-owned, use_teamcolor=True)
  3. zzz_moba_drake           — Elemental Drake (Gaia, use_teamcolor=False)
  4. zzz_moba_herald          — Rift Herald (Gaia, use_teamcolor=False)
  5. zzz_moba_baron           — Baron Nashor (Gaia, use_teamcolor=False)

Usage:
  python3 scripts/moba_assets/build_epics.py
"""

from __future__ import annotations

import math
import re
import struct
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Sequence, Tuple

import numpy as np
from PIL import Image

try:
    from .s3o_lib import (
        UV_GLOW,
        UV_METAL,
        UV_PRIMARY,
        UV_TEAM,
        PieceMesh,
        RGB,
        UVRect,
        Vec3,
        _rot_x,
        _rot_y,
        _rot_z,
        _v_add,
        _v_cross,
        _v_dot,
        _v_norm,
        _v_scale,
        _v_sub,
        compose_tf,
        render_model_card,
        render_showcase_sheet,
        translate_tf,
        write_unit_bundle,
    )
except ImportError:
    from s3o_lib import (
        UV_GLOW,
        UV_METAL,
        UV_PRIMARY,
        UV_TEAM,
        PieceMesh,
        RGB,
        UVRect,
        Vec3,
        _rot_x,
        _rot_y,
        _rot_z,
        _v_add,
        _v_cross,
        _v_dot,
        _v_norm,
        _v_scale,
        _v_sub,
        compose_tf,
        render_model_card,
        render_showcase_sheet,
        translate_tf,
        write_unit_bundle,
    )

ROOT_DIR = Path(__file__).resolve().parent.parent.parent
DEFAULT_PACK_DIR = ROOT_DIR / "mutators" / "moba-rift"
DEFAULT_PREVIEW_OUT = Path(
    ROOT_DIR / "tmp_moba_previews" / "showcase_epics.png"
)


# Pure saturated emissive sub-rect inside Q2 [0.04..0.46, 0.54..0.96] (avoids band striping & blown-out white)
UV_GLOW_CORE: UVRect = (0.19, 0.776, 0.31, 0.786)


# ---------------------------------------------------------------------------
# Geometry Helpers
# ---------------------------------------------------------------------------

def _rot_xyz_tf(rx_deg: float = 0.0, ry_deg: float = 0.0, rz_deg: float = 0.0) -> Callable[[Vec3], Vec3]:
    rx, ry, rz = math.radians(rx_deg), math.radians(ry_deg), math.radians(rz_deg)

    def _tf(p: Vec3) -> Vec3:
        q = _rot_x(p, rx) if rx else p
        q = _rot_z(q, rz) if rz else q
        q = _rot_y(q, ry) if ry else q
        return q

    return _tf


def _add_tri_slab(
    piece: PieceMesh,
    p0: Vec3,
    p1: Vec3,
    p2: Vec3,
    thickness: float,
    uv_front: UVRect,
    uv_back: Optional[UVRect] = None,
    uv_edge: UVRect = UV_METAL,
) -> None:
    """Add a closed watertight finite-thickness triangular slab (ideal for wings, fins, hoods)."""
    uv_back = uv_back or uv_front
    e1 = _v_sub(p1, p0)
    e2 = _v_sub(p2, p0)
    cr = _v_cross(e1, e2)
    cr_len = math.sqrt(_v_dot(cr, cr))
    if cr_len < 1e-6:
        return
    n = _v_scale(cr, 1.0 / cr_len)
    off = _v_scale(n, thickness * 0.5)

    f0, f1, f2 = _v_add(p0, off), _v_add(p1, off), _v_add(p2, off)
    b0, b1, b2 = _v_sub(p0, off), _v_sub(p1, off), _v_sub(p2, off)
    tri_c = _v_scale(_v_add(_v_add(p0, p1), p2), 1.0 / 3.0)

    u0, v0, u1, v1 = uv_front
    uc = 0.5 * (u0 + u1)
    piece.add_tri(f0, f1, f2, (u0, v1), (u1, v1), (uc, v0), n)

    bu0, bv0, bu1, bv1 = uv_back
    buc = 0.5 * (bu0 + bu1)
    piece.add_tri(b0, b2, b1, (bu0, bv1), (buc, bv0), (bu1, bv1), _v_scale(n, -1.0))

    for fa, fb, bb, ba, ma, mb in [
        (f0, f1, b1, b0, p0, p1),
        (f1, f2, b2, b1, p1, p2),
        (f2, f0, b0, b2, p2, p0),
    ]:
        mid = _v_scale(_v_add(ma, mb), 0.5)
        edge_hint = _v_sub(mid, tri_c)
        piece.add_quad(fa, fb, bb, ba, uv_edge, edge_hint)


def _add_polyline_tube(
    piece: PieceMesh,
    pts: Sequence[Vec3],
    radii: Sequence[float],
    sides: int = 7,
    uv_side: UVRect = UV_PRIMARY,
    uv_cap: Optional[UVRect] = None,
) -> None:
    """Connect a sequence of 3D control points with tapered tube segments."""
    for i in range(len(pts) - 1):
        piece.add_limb(pts[i], pts[i + 1], radii[i], radii[i + 1], sides=sides, uv_side=uv_side, uv_cap=uv_cap)


def _add_curved_horn(
    piece: PieceMesh,
    pts: Sequence[Vec3],
    r_base: float,
    sides: int = 6,
    uv_rect: UVRect = UV_METAL,
) -> None:
    """Build a smoothly curving tapered horn or spike terminating at a sharp point."""
    n = len(pts) - 1
    for i in range(n):
        t0 = i / n
        t1 = (i + 1) / n
        r0 = r_base * ((1.0 - t0) ** 0.85)
        r1 = 0.0 if i == n - 1 else r_base * ((1.0 - t1) ** 0.85)
        piece.add_limb(pts[i], pts[i + 1], r0, r1, sides=sides, uv_side=uv_rect, uv_cap=uv_rect)


def _add_spider_leg(
    name: str,
    pivot: Vec3,
    side: float,
    hip_z_yaw_deg: float,
    reach_x: float,
    knee_y: float,
    knee_z: float,
    foot_x: float,
    foot_z: float,
    r_thick: float,
    uv_femur: UVRect = UV_PRIMARY,
    uv_knee: UVRect = UV_TEAM,
    uv_tip: UVRect = UV_METAL,
    uv_joint: UVRect = UV_METAL,
    spike_height: float = 0.0,
) -> PieceMesh:
    """Create an articulated crab/insectoid leg whose local origin sits at the body hip joint."""
    leg = PieceMesh(name, pivot)
    sx = side
    yaw = math.radians(hip_z_yaw_deg)

    def _dir(x: float, y: float, z: float) -> Vec3:
        return _rot_y((x * sx, y, z), yaw)

    p_hip = (0.0, 0.0, 0.0)
    p_knee = _dir(reach_x, knee_y, knee_z)
    p_ankle = _dir((reach_x + foot_x) * 0.55, -pivot[1] * 0.52, (knee_z + foot_z) * 0.55)
    p_foot = _dir(foot_x, -pivot[1], foot_z)

    # Hip ball joint
    leg.add_ellipsoid(r_thick * 1.15, r_thick * 1.0, r_thick * 1.15, center=p_hip, lat_segs=4, lon_segs=6, uv_rect=uv_joint)
    # Femur
    leg.add_limb(p_hip, p_knee, r_thick, r_thick * 0.84, sides=6, uv_side=uv_femur, uv_cap=uv_joint)
    # Knee cap / knuckle
    leg.add_ellipsoid(r_thick * 1.12, r_thick * 1.08, r_thick * 1.12, center=p_knee, lat_segs=4, lon_segs=6, uv_rect=uv_knee)
    # Optional menacing dorsal knee spike
    if spike_height > 0.0:
        tip = (p_knee[0] + sx * r_thick * 0.55, p_knee[1] + spike_height, p_knee[2] - r_thick * 0.35)
        leg.add_limb(p_knee, tip, r_thick * 0.58, 0.0, sides=5, uv_side=uv_tip, uv_cap=uv_tip)
    # Upper tibia -> ankle -> pointed tarsus claw grounded at y=0
    leg.add_limb(p_knee, p_ankle, r_thick * 0.82, r_thick * 0.52, sides=6, uv_side=uv_knee, uv_cap=uv_joint)
    leg.add_ellipsoid(r_thick * 0.58, r_thick * 0.52, r_thick * 0.58, center=p_ankle, lat_segs=3, lon_segs=6, uv_rect=uv_joint)
    leg.add_limb(p_ankle, p_foot, r_thick * 0.48, 0.14, sides=5, uv_side=uv_tip, uv_cap=uv_tip)
    return leg


# ---------------------------------------------------------------------------
# 1. zzz_moba_scuttle — Rift Scuttler (Jade-Teal Armored River Crab)
# ---------------------------------------------------------------------------

def build_scuttle() -> Tuple[PieceMesh, float, float, Vec3]:
    base = PieceMesh("base", (0.0, 0.0, 0.0))

    # Main domed oval armored carapace (wide crab silhouette)
    base.add_ellipsoid(12.2, 6.2, 9.8, center=(0.0, 7.6, -0.4), lat_segs=6, lon_segs=12, uv_rect=UV_PRIMARY)
    # Lower shell skirt flare / beveled rim
    base.add_ellipsoid(13.2, 2.2, 10.6, center=(0.0, 5.4, -0.3), lat_segs=4, lon_segs=12, uv_rect=UV_METAL)
    # Solid ventral plastron belly tucked underneath
    base.add_ellipsoid(10.0, 2.6, 8.0, center=(0.0, 4.0, -0.2), lat_segs=4, lon_segs=10, uv_rect=UV_TEAM)

    # Stepped overlapping dorsal seafoam-jade armor plates across the carapace
    for i, (zf, rx, ry, rz, yf) in enumerate([
        (-4.2, 8.2, 3.0, 3.6, 10.6),
        (-0.8, 10.4, 3.2, 4.0, 12.0),
        (2.8, 9.2, 2.8, 3.2, 11.4),
    ]):
        base.add_ellipsoid(rx, ry, rz, center=(0.0, yf, zf), lat_segs=4, lon_segs=10, uv_rect=UV_TEAM)
        # Lateral shell scute bumps (pivot locally at (0,0,0) before translating!)
        for sx in (-1.0, 1.0):
            base.add_cone(
                5, 1.35, 0.0, 2.5,
                center=(0.0, 0.0, 0.0),
                uv_side=UV_METAL, uv_cap=UV_PRIMARY,
                transform=compose_tf(
                    _rot_xyz_tf(rz_deg=-sx * 64.0, ry_deg=sx * (12.0 - i * 8.0)),
                    translate_tf(sx * (rx + 0.3), yf - 1.2, zf),
                ),
            )

    # Glowing aqua dorsal ridge runes along center of carapace
    for z_pos, r_w, r_h in [(-5.4, 1.5, 1.1), (-2.6, 2.2, 1.35), (0.6, 2.5, 1.5), (3.7, 1.9, 1.25)]:
        base.add_octahedron(r_w, r_h, center=(0.0, 13.7 + (1.0 - abs(z_pos) * 0.14), z_pos), uv_rect=UV_GLOW_CORE)
    # Flanking glowing chevron river-sigils on carapace shoulders
    for sx in (-1.0, 1.0):
        base.add_tapered_box(
            -0.8, 0.8, -3.2, 2.8, 0.0,
            -0.55, 0.55, -2.5, 2.1, 1.3,
            uv_side=UV_GLOW_CORE, uv_top=UV_GLOW_CORE, uv_front=UV_GLOW_CORE,
            transform=compose_tf(
                _rot_xyz_tf(rx_deg=10.0, ry_deg=sx * 24.0, rz_deg=-sx * 26.0),
                translate_tf(sx * 5.8, 12.1, -0.5),
            ),
        )
        base.add_octahedron(
            1.1, 0.9,
            center=(sx * 8.2, 10.6, 1.4),
            uv_rect=UV_GLOW_CORE,
        )

    # Cute armored brow plate & front carapace lip (+Z face)
    base.add_tapered_box(
        -7.2, 7.2, 7.2, 10.4, 6.2,
        -5.8, 5.8, 6.4, 9.5, 9.2,
        uv_side=UV_PRIMARY, uv_top=UV_TEAM, uv_front=UV_TEAM,
    )
    # Little front mandibles / mouth tufts
    for sx in (-1.0, 1.0):
        base.add_cone(
            5, 1.0, 0.0, 3.0,
            center=(0.0, 0.0, 0.0),
            uv_side=UV_METAL, uv_cap=UV_METAL,
            transform=compose_tf(
                _rot_xyz_tf(rx_deg=106.0, ry_deg=-sx * 22.0),
                translate_tf(sx * 2.2, 5.4, 8.8),
            ),
        )
        # Wide charming glowing stalk eyes rising from brow
        stalk_pts = [
            (sx * 4.4, 8.4, 8.0),
            (sx * 5.5, 11.4, 9.6),
            (sx * 6.0, 14.2, 10.5),
        ]
        _add_polyline_tube(base, stalk_pts, [1.15, 0.92, 0.78], sides=6, uv_side=UV_TEAM, uv_cap=UV_METAL)
        # Socket collar
        base.add_ellipsoid(1.75, 1.65, 1.65, center=(sx * 6.2, 14.7, 10.4), lat_segs=4, lon_segs=8, uv_rect=UV_METAL)
        # Bright solid glowing aqua eyeball facing +Z
        base.add_ellipsoid(1.62, 1.62, 1.42, center=(sx * 6.3, 14.8, 11.2), lat_segs=5, lon_segs=8, uv_rect=UV_GLOW_CORE)
        # Tiny dark glossy front pupil dot
        base.add_ellipsoid(0.62, 0.72, 0.38, center=(sx * 6.3, 14.8, 12.42), lat_segs=3, lon_segs=6, uv_rect=UV_METAL)

    # Tucked rear fanned river-crab tail flap (-Z)
    for k, (xo, yo, zo, w, yaw) in enumerate([
        (0.0, 4.9, -10.8, 3.0, 0.0),
        (3.4, 4.7, -9.8, 2.2, -26.0),
        (-3.4, 4.7, -9.8, 2.2, 26.0),
    ]):
        base.add_tapered_box(
            -w, w, -3.2, 0.5, -0.7,
            -w * 0.7, w * 0.7, -2.5, 0.2, 0.8,
            uv_side=UV_PRIMARY, uv_top=UV_TEAM, uv_front=UV_METAL,
            transform=compose_tf(_rot_xyz_tf(rx_deg=-18.0, ry_deg=yaw), translate_tf(xo, yo, zo)),
        )

    # 6 splayed articulated crab legs (legl1/2/3 on +X, legr1/2/3 on -X)
    leg_specs = [
        ("1", 10.2, 5.2, 3.2, 24.0, 5.8, 4.0, 1.4, 9.2, 3.8, 1.45),
        ("2", 11.4, 5.2, -0.4, 0.0, 6.4, 4.4, 0.0, 10.2, 0.0, 1.5),
        ("3", 10.0, 5.2, -4.0, -28.0, 5.8, 4.0, -1.6, 9.0, -4.2, 1.4),
    ]
    children: List[PieceMesh] = []
    for side, prefix in [(1.0, "legl"), (-1.0, "legr")]:
        for idx_s, px, py, pz, yaw_d, reach, ky, kz, fx, fz, rt in leg_specs:
            children.append(
                _add_spider_leg(
                    f"{prefix}{idx_s}",
                    (side * px, py, pz),
                    side,
                    yaw_d,
                    reach,
                    ky,
                    kz,
                    fx,
                    fz,
                    rt,
                    uv_femur=UV_PRIMARY,
                    uv_knee=UV_TEAM,
                    uv_tip=UV_METAL,
                    uv_joint=UV_METAL,
                    spike_height=1.1,
                )
            )

    # Twin raised charming oversized front pincer claws (clawl +X, clawr -X)
    for side, cname in [(1.0, "clawl"), (-1.0, "clawr")]:
        claw = PieceMesh(cname, (side * 8.6, 6.8, 6.4))
        p0 = (0.0, 0.0, 0.0)
        p1 = (side * 3.8, 0.8, 3.8)
        p2 = (side * 3.2, 3.2, 7.6)
        claw.add_ellipsoid(1.8, 1.6, 1.8, center=p0, lat_segs=3, lon_segs=6, uv_rect=UV_METAL)
        claw.add_limb(p0, p1, 1.8, 1.55, sides=6, uv_side=UV_TEAM, uv_cap=UV_METAL)
        claw.add_ellipsoid(1.9, 1.75, 1.9, center=p1, lat_segs=4, lon_segs=6, uv_rect=UV_METAL)
        claw.add_limb(p1, p2, 1.9, 2.55, sides=7, uv_side=UV_TEAM, uv_cap=UV_PRIMARY)
        # Bulbous armored crab claw palm
        palm_c = (side * 1.9, 5.2, 10.8)
        palm_tf = compose_tf(_rot_xyz_tf(rx_deg=-18.0, ry_deg=-side * 24.0, rz_deg=side * 16.0), translate_tf(*palm_c))
        claw.add_ellipsoid(3.8, 3.2, 4.7, center=(0.0, 0.0, 0.0), lat_segs=5, lon_segs=9, uv_rect=UV_PRIMARY, transform=palm_tf)
        # Glowing aqua ridge crest on outer claw palm
        claw.add_octahedron(1.35, 1.0, center=(side * 4.2, 6.0, 10.6), uv_rect=UV_GLOW_CORE)
        # Upper curved movable pincer blade
        _add_curved_horn(
            claw,
            [
                (side * 0.9, 6.9, 13.0),
                (side * -0.5, 8.2, 16.2),
                (side * -2.6, 7.1, 18.2),
            ],
            r_base=1.75,
            sides=6,
            uv_rect=UV_METAL,
        )
        # Lower fixed pincer blade (with slight open snap gap!)
        _add_curved_horn(
            claw,
            [
                (side * 0.9, 3.6, 13.2),
                (side * -0.5, 3.0, 16.1),
                (side * -2.3, 4.2, 17.7),
            ],
            r_base=1.4,
            sides=6,
            uv_rect=UV_TEAM,
        )
        children.append(claw)

    base.children = children
    return base, 18.0, 16.0, (0.0, 7.5, 0.0)


# ---------------------------------------------------------------------------
# 2. zzz_moba_scuttle_shrine — Speed & Vision Shrine (Team-Owned!)
# ---------------------------------------------------------------------------

def build_scuttle_shrine() -> Tuple[PieceMesh, float, float, Vec3]:
    base = PieceMesh("base", (0.0, 0.0, 0.0))

    # Subtle low floating river-stone anchor bezel rim resting just at water surface
    base.add_ring(
        12, major_r=17.5, minor_rx=2.8, minor_ry=1.6,
        center=(0.0, 1.1, 0.0),
        uv_outer=UV_PRIMARY, uv_inner=UV_GLOW, uv_cap=UV_METAL,
    )
    # Recessed arcane pool disc in center
    base.add_prism(12, 12.8, 11.4, 0.0, 1.1, center=(0.0, 0.0, 0.0), uv_side=UV_METAL, uv_cap=UV_PRIMARY)
    base.add_prism(12, 8.2, 7.4, 0.8, 1.45, center=(0.0, 0.0, 0.0), uv_side=UV_GLOW, uv_cap=UV_GLOW)

    # 4 cardinal miniature hextech river-pylon anchors framing the glowing sigil
    for k in range(4):
        ang = math.radians(45 + 90 * k)
        tf = lambda p, a=ang: _rot_y(p, a)
        base.add_tapered_box(
            -2.4, 2.4, 15.2, 21.8, 0.2,
            -1.4, 1.4, 14.0, 18.2, 5.8,
            uv_side=UV_PRIMARY, uv_top=UV_TEAM, uv_front=UV_TEAM, transform=tf,
        )
        base.add_tapered_box(
            -0.8, 0.8, 17.6, 19.6, 1.8,
            -0.6, 0.6, 14.5, 16.5, 6.2,
            uv_side=UV_GLOW, uv_top=UV_GLOW, uv_front=UV_GLOW, transform=tf,
        )

    # Outer horizontal glowing rune ring1 (spins clockwise in LUS)
    ring1 = PieceMesh("ring1", (0.0, 4.4, 0.0))
    ring1.add_ring(
        16, major_r=14.6, minor_rx=2.5, minor_ry=1.35,
        uv_outer=UV_TEAM, uv_inner=UV_GLOW, uv_cap=UV_GLOW,
    )
    # 4 cardinal rune arc tabs + 4 diagonal crystal pips so spin reads crisply
    for k in range(4):
        ang = math.radians(90 * k)
        tf = lambda p, a=ang: _rot_y(p, a)
        ring1.add_tapered_box(
            -2.1, 2.1, 13.0, 17.4, -0.9,
            -1.3, 1.3, 13.4, 16.6, 1.25,
            uv_side=UV_TEAM, uv_top=UV_TEAM, uv_front=UV_METAL, transform=tf,
        )
        d_ang = math.radians(45 + 90 * k)
        ring1.add_octahedron(
            1.4, 1.15,
            center=(math.sin(d_ang) * 14.6, 1.0, math.cos(d_ang) * 14.6),
            uv_rect=UV_GLOW,
        )

    # Inner counter-spinning rune ring2 (spins counter-clockwise in LUS)
    ring2 = PieceMesh("ring2", (0.0, 6.8, 0.0))
    ring2.add_ring(
        12, major_r=9.8, minor_rx=1.9, minor_ry=1.25,
        uv_outer=UV_METAL, uv_inner=UV_GLOW, uv_cap=UV_TEAM,
    )
    for k in range(4):
        ang = math.radians(45 + 90 * k)
        tf = lambda p, a=ang: _rot_y(p, a)
        ring2.add_tapered_box(
            -1.2, 1.2, 6.6, 11.4, -0.7,
            -0.8, 0.8, 5.4, 9.6, 1.35,
            uv_side=UV_TEAM, uv_top=UV_GLOW, uv_front=UV_TEAM, transform=tf,
        )

    # Levitating diamond crystal prism core (spins + bobs above rings)
    core = PieceMesh("core", (0.0, 12.6, 0.0))
    core.add_octahedron(4.2, 7.6, center=(0.0, 0.0, 0.0), uv_rect=UV_GLOW)
    # Ornate metallic-teamcolor equatorial collar framing the diamond crystal
    core.add_ring(
        8, major_r=4.6, minor_rx=1.1, minor_ry=1.15,
        center=(0.0, 0.0, 0.0),
        uv_outer=UV_TEAM, uv_inner=UV_GLOW, uv_cap=UV_METAL,
    )
    # 4 tiny orbiting crown diamond motes around the central prism
    for k in range(4):
        ang = math.radians(90 * k)
        core.add_octahedron(
            1.15, 1.9,
            center=(math.cos(ang) * 6.4, 0.8 if k % 2 == 0 else -0.8, math.sin(ang) * 6.4),
            uv_rect=UV_TEAM if k % 2 == 0 else UV_GLOW,
        )

    base.children = [ring1, ring2, core]
    return base, 22.0, 18.0, (0.0, 9.0, 0.0)


# ---------------------------------------------------------------------------
# 3. zzz_moba_drake — Elemental Drake (Fiery Amber-Gold Dragon)
# ---------------------------------------------------------------------------

def _build_dragon_wing(name: str, side: float) -> PieceMesh:
    """Build one huge sweeping articulated bat-like dragon wing with bone spars and fiery membranes."""
    w = PieceMesh(name, (side * 7.8, 25.0, 3.0))
    s = side

    # Key anatomical wing skeleton points (fanned wide & proudly upright so both wings dominate from every angle!)
    p_shoulder = (0.0, 0.0, 0.0)
    p_elbow = (s * 12.2, 9.6, -2.2)
    p_wrist = (s * 24.8, 24.0, 4.8)
    p_thumb_tip = (s * 26.5, 30.8, 7.2)

    # 4 sweeping bat-finger tips fanning wide outward with dramatic open curvature
    p_tip1 = (s * 44.5, 29.0, 3.0)     # sweeping outer apex tip
    p_tip2 = (s * 40.5, 14.8, -3.5)    # mid-outer spar tip
    p_tip3 = (s * 30.2, 4.0, -8.5)     # mid-inner spar tip
    p_tip4 = (s * 16.0, -3.2, -9.5)    # inner trailing edge tip
    p_root_back = (s * -1.0, -5.5, -8.8)  # membrane anchor on dragon flank

    # Scalloped inner membrane notch points for classic dragon bat-wing silhouette
    p_notch12 = (s * 36.8, 19.6, 0.2)
    p_notch23 = (s * 30.5, 8.6, -4.8)
    p_notch34 = (s * 20.4, 1.2, -7.2)
    p_notch4r = (s * 6.5, -3.6, -7.8)

    # Muscular wing arm bones (UV_PRIMARY scales + UV_TEAM golden forearm armor)
    w.add_ellipsoid(3.4, 3.0, 3.4, center=p_shoulder, lat_segs=4, lon_segs=7, uv_rect=UV_TEAM)
    w.add_limb(p_shoulder, p_elbow, 2.7, 2.2, sides=7, uv_side=UV_PRIMARY, uv_cap=UV_METAL)
    w.add_ellipsoid(2.5, 2.4, 2.5, center=p_elbow, lat_segs=3, lon_segs=6, uv_rect=UV_TEAM)
    w.add_limb(p_elbow, p_wrist, 2.2, 1.9, sides=7, uv_side=UV_TEAM, uv_cap=UV_METAL)
    w.add_ellipsoid(2.3, 2.2, 2.3, center=p_wrist, lat_segs=4, lon_segs=6, uv_rect=UV_METAL)

    # Wicked obsidian curved wing-thumb claw pointing up-forward
    _add_curved_horn(w, [p_wrist, (s * 22.8, 25.8, 5.2), p_thumb_tip], r_base=1.35, sides=5, uv_rect=UV_METAL)

    # 4 long spiked wing bone spars radiating from wrist (and inner elbow support spar)
    for tip, rb in [(p_tip1, 1.45), (p_tip2, 1.25), (p_tip3, 1.08), (p_tip4, 0.92)]:
        mid = _v_scale(_v_add(p_wrist, tip), 0.5)
        w.add_limb(p_wrist, mid, rb, rb * 0.68, sides=6, uv_side=UV_TEAM, uv_cap=UV_METAL)
        w.add_limb(mid, tip, rb * 0.68, 0.12, sides=5, uv_side=UV_METAL, uv_cap=UV_METAL)
    # Trailing inner tendon edge from elbow to root flank
    w.add_limb(p_elbow, p_tip4, 0.85, 0.45, sides=5, uv_side=UV_PRIMARY, uv_cap=UV_METAL)

    # Glowing fiery-gold thick closed wing membranes!
    mem_t = 0.72
    mem_panels = [
        # Outer fierce blazing membrane fan (wrist -> tip1 -> notch12 -> tip2)
        (p_wrist, p_tip1, p_notch12, UV_GLOW, UV_TEAM),
        (p_wrist, p_notch12, p_tip2, UV_GLOW, UV_PRIMARY),
        # Second scalloped panel (wrist -> tip2 -> notch23 -> tip3)
        (p_wrist, p_tip2, p_notch23, UV_TEAM, UV_GLOW),
        (p_wrist, p_notch23, p_tip3, UV_GLOW, UV_PRIMARY),
        # Third panel (wrist -> tip3 -> notch34 -> elbow/tip4)
        (p_wrist, p_tip3, p_notch34, UV_GLOW, UV_TEAM),
        (p_wrist, p_notch34, p_tip4, UV_PRIMARY, UV_GLOW),
        # Inner body-joining patagium triangles
        (p_wrist, p_tip4, p_elbow, UV_PRIMARY, UV_TEAM),
        (p_elbow, p_tip4, p_notch4r, UV_TEAM, UV_PRIMARY),
        (p_elbow, p_notch4r, p_root_back, UV_PRIMARY, UV_GLOW),
        (p_elbow, p_root_back, p_shoulder, UV_PRIMARY, UV_PRIMARY),
    ]
    for a, b, c, uv_f, uv_b in mem_panels:
        _add_tri_slab(w, a, b, c, thickness=mem_t, uv_front=uv_f, uv_back=uv_b, uv_edge=UV_TEAM)

    return w


def build_drake() -> Tuple[PieceMesh, float, float, Vec3]:
    base = PieceMesh("base", (0.0, 0.0, 0.0))

    # Powerful arched scaly chest & muscular dragon torso (rearing proudly)
    base.add_ellipsoid(11.4, 9.6, 13.8, center=(0.0, 21.5, 2.2), lat_segs=6, lon_segs=11, uv_rect=UV_PRIMARY)
    base.add_ellipsoid(9.2, 8.2, 11.0, center=(0.0, 17.5, -8.5), lat_segs=5, lon_segs=10, uv_rect=UV_PRIMARY)
    # Molten amber-gold ridged ventral chest armor plates (+Z belly)
    for k, (cy, cz, rx, ry, rz) in enumerate([
        (25.2, 8.2, 7.6, 3.8, 7.2),
        (20.8, 9.4, 8.4, 3.5, 6.8),
        (16.2, 7.2, 7.4, 3.0, 6.2),
        (12.8, 0.2, 6.4, 2.8, 6.8),
    ]):
        base.add_ellipsoid(rx, ry, rz, center=(0.0, cy, cz), lat_segs=4, lon_segs=8, uv_rect=UV_TEAM)
    # Glowing elemental magma heart/chest vent slats
    for sx in (-1.0, 1.0):
        base.add_tapered_box(
            -1.0, 1.0, -0.9, 1.6, -2.5,
            -0.7, 0.7, -0.7, 1.2, 2.5,
            uv_side=UV_GLOW, uv_top=UV_GLOW, uv_front=UV_GLOW,
            transform=compose_tf(_rot_xyz_tf(rx_deg=-24.0, ry_deg=sx * 24.0, rz_deg=sx * 28.0), translate_tf(sx * 6.8, 22.8, 9.5)),
        )

    # Dorsal obsidian dragon spine ridges along back
    for cy, cz, h_sp in [(28.8, -0.8, 5.8), (26.2, -5.8, 5.2), (23.2, -10.4, 4.6), (19.2, -14.2, 4.0)]:
        base.add_cone(
            5, 1.85, 0.0, h_sp,
            center=(0.0, 0.0, 0.0),
            uv_side=UV_METAL, uv_cap=UV_TEAM,
            transform=compose_tf(_rot_xyz_tf(rx_deg=-38.0), translate_tf(0.0, cy, cz)),
        )

    # Strong hind dragon legs resting firmly on ground y=0 with fanned obsidian talons
    for sx in (-1.0, 1.0):
        hip = (sx * 8.4, 15.8, -9.2)
        knee = (sx * 12.2, 11.0, -3.5)
        ankle = (sx * 11.2, 5.6, -10.0)
        foot = (sx * 11.4, 1.5, -5.8)
        base.add_ellipsoid(5.2, 6.2, 5.8, center=hip, lat_segs=4, lon_segs=8, uv_rect=UV_PRIMARY)
        base.add_limb(hip, knee, 4.2, 3.1, sides=7, uv_side=UV_PRIMARY, uv_cap=UV_METAL)
        base.add_ellipsoid(3.1, 3.0, 3.1, center=knee, lat_segs=3, lon_segs=6, uv_rect=UV_TEAM)
        base.add_limb(knee, ankle, 2.9, 2.1, sides=6, uv_side=UV_TEAM, uv_cap=UV_METAL)
        base.add_limb(ankle, foot, 2.0, 2.4, sides=6, uv_side=UV_PRIMARY, uv_cap=UV_METAL)
        base.add_ellipsoid(3.2, 1.6, 3.4, center=foot, lat_segs=3, lon_segs=6, uv_rect=UV_PRIMARY)
        for ta in (-26.0, 0.0, 26.0):
            rad = math.radians(ta)
            claw_tip = (foot[0] + math.sin(rad) * 5.8, 0.15, foot[2] + math.cos(rad) * 6.2)
            base.add_limb((foot[0], 1.3, foot[2]), claw_tip, 1.15, 0.15, sides=5, uv_side=UV_METAL, uv_cap=UV_METAL)

    # Fierce muscular forelegs / grasping front claws raised slightly ready to strike
    for sx in (-1.0, 1.0):
        sh = (sx * 9.5, 20.5, 8.2)
        elb = (sx * 12.6, 14.5, 6.0)
        hand = (sx * 11.4, 9.8, 12.4)
        base.add_ellipsoid(4.2, 4.2, 4.2, center=sh, lat_segs=4, lon_segs=7, uv_rect=UV_TEAM)
        base.add_limb(sh, elb, 3.0, 2.3, sides=6, uv_side=UV_PRIMARY, uv_cap=UV_METAL)
        base.add_limb(elb, hand, 2.2, 1.9, sides=6, uv_side=UV_TEAM, uv_cap=UV_METAL)
        for ta in (-28.0, 0.0, 28.0):
            rad = math.radians(ta)
            ct = (hand[0] + math.sin(rad) * 3.8, hand[1] - 3.6, hand[2] + math.cos(rad) * 3.8)
            base.add_limb(hand, ct, 0.9, 0.12, sides=5, uv_side=UV_METAL, uv_cap=UV_METAL)

    # Sweeping articulated S-curved serpentine tail (-Z)
    tail = PieceMesh("tail", (0.0, 13.5, -14.0))
    t_pts = [
        (0.0, 0.0, 0.0),
        (2.4, -4.5, -9.0),
        (6.8, -8.5, -18.5),
        (4.5, -9.2, -28.0),
        (-1.2, -6.4, -36.5),
        (-4.5, -3.5, -42.0),
    ]
    t_rads = [6.4, 4.9, 3.6, 2.5, 1.65, 1.05]
    _add_polyline_tube(tail, t_pts, t_rads, sides=7, uv_side=UV_PRIMARY, uv_cap=UV_TEAM)
    # Golden belly keel plates + dorsal obsidian spines along tail
    for i in range(1, len(t_pts) - 1):
        px, py, pz = t_pts[i]
        rr = t_rads[i]
        tail.add_ellipsoid(rr * 0.85, rr * 0.45, rr * 1.15, center=(px, py - rr * 0.65, pz), lat_segs=3, lon_segs=6, uv_rect=UV_TEAM)
        tail.add_cone(
            4, rr * 0.36, 0.0, rr * 1.35,
            center=(0.0, 0.0, 0.0),
            uv_side=UV_METAL, uv_cap=UV_METAL,
            transform=compose_tf(_rot_xyz_tf(rx_deg=-42.0), translate_tf(px, py + rr * 0.55, pz)),
        )
    # Deadly spear-spade tail blade with fiery glowing ember vein!
    tail_end = t_pts[-1]
    tail.add_blade(
        tail_end,
        (tail_end[0] - 4.2, tail_end[1] + 2.8, tail_end[2] - 8.5),
        width=7.8, thickness=1.8, normal_hint=(0.0, 1.0, 0.0), uv_rect=UV_METAL,
    )
    tail.add_octahedron(2.0, 3.2, center=(tail_end[0] - 1.8, tail_end[1] + 1.2, tail_end[2] - 3.6), uv_rect=UV_GLOW)

    # Arched dragon neck + horned fiery skull + flare (turns to aim!)
    head = PieceMesh("head", (0.0, 27.5, 9.5))
    n_pts = [
        (0.0, 0.0, 0.0),
        (0.0, 6.2, 4.0),
        (0.0, 12.6, 8.2),
        (0.0, 15.8, 12.8),
    ]
    n_rads = [6.4, 5.2, 4.3, 3.9]
    _add_polyline_tube(head, n_pts, n_rads, sides=8, uv_side=UV_PRIMARY, uv_cap=UV_TEAM)
    # Golden throat armor bands & dorsal neck spikes
    for i in range(len(n_pts) - 1):
        mx, my, mz = _v_scale(_v_add(n_pts[i], n_pts[i + 1]), 0.5)
        head.add_ellipsoid(3.6 - i * 0.4, 2.0, 2.6, center=(mx, my - 1.8, mz + 3.0), lat_segs=3, lon_segs=7, uv_rect=UV_TEAM)
        head.add_cone(
            4, 1.2, 0.0, 4.4 - i * 0.4,
            center=(0.0, 0.0, 0.0),
            uv_side=UV_METAL, uv_cap=UV_TEAM,
            transform=compose_tf(_rot_xyz_tf(rx_deg=-52.0), translate_tf(mx, my + 2.8, mz - 2.2)),
        )

    # Fierce angular dragon skull centered near (0, 15.6, 15.2)
    head.add_tapered_box(
        -5.0, 5.0, 11.2, 19.6, 13.0,
        -4.2, 4.2, 12.0, 18.6, 19.2,
        uv_side=UV_PRIMARY, uv_top=UV_TEAM, uv_front=UV_PRIMARY,
    )
    # Long fierce tapered upper snout
    head.add_tapered_box(
        -3.8, 3.8, 18.8, 28.4, 14.2,
        -2.2, 2.2, 19.2, 27.6, 17.6,
        uv_side=UV_PRIMARY, uv_top=UV_TEAM, uv_front=UV_METAL,
    )
    # Snout tip horn
    head.add_cone(
        5, 1.15, 0.0, 3.6,
        center=(0.0, 0.0, 0.0),
        uv_side=UV_METAL, uv_cap=UV_METAL,
        transform=compose_tf(_rot_xyz_tf(rx_deg=-25.0), translate_tf(0.0, 17.2, 26.8)),
    )
    # Open lower ferocious jaw hinged properly at (0, 13.0, 18.0) + glowing fiery magma throat interior!
    head.add_tapered_box(
        -3.2, 3.2, -0.5, 8.8, -1.5,
        -2.0, 2.0, -0.2, 9.0, 0.8,
        uv_side=UV_TEAM, uv_top=UV_GLOW_CORE, uv_front=UV_METAL,
        transform=compose_tf(_rot_xyz_tf(rx_deg=20.0), translate_tf(0.0, 12.8, 17.8)),
    )
    head.add_ellipsoid(2.6, 1.8, 4.0, center=(0.0, 13.2, 21.8), lat_segs=4, lon_segs=7, uv_rect=UV_GLOW_CORE)
    # Sharp fangs along upper jaw
    for sx in (-1.0, 1.0):
        for fz, fh in [(21.2, 2.2), (24.0, 2.5), (26.2, 2.9)]:
            head.add_cone(
                4, 0.58, 0.0, fh,
                center=(0.0, 0.0, 0.0),
                uv_side=UV_METAL, uv_cap=UV_METAL,
                transform=compose_tf(_rot_xyz_tf(rx_deg=180.0), translate_tf(sx * 2.2, 14.5, fz)),
            )
        # Intense glowing amber-gold dragon eyes + fierce swept brow crest (pivoted locally!)
        head.add_ellipsoid(1.5, 1.15, 1.75, center=(sx * 4.4, 17.2, 18.4), lat_segs=4, lon_segs=7, uv_rect=UV_GLOW_CORE)
        head.add_tapered_box(
            -1.15, 1.15, -2.5, 2.5, -0.8,
            -0.75, 0.75, -2.0, 2.1, 1.1,
            uv_side=UV_TEAM, uv_top=UV_METAL, uv_front=UV_TEAM,
            transform=compose_tf(_rot_xyz_tf(rx_deg=-8.0, ry_deg=-sx * 16.0, rz_deg=-sx * 22.0), translate_tf(sx * 4.1, 18.6, 18.6)),
        )
        # Majestic twin swept-back curved obsidian dragon horns!
        _add_curved_horn(
            head,
            [
                (sx * 3.8, 18.8, 14.8),
                (sx * 7.0, 22.8, 9.6),
                (sx * 9.8, 25.8, 3.2),
                (sx * 11.4, 27.6, -1.5),
            ],
            r_base=1.85, sides=6, uv_rect=UV_METAL,
        )
        # Secondary cheek frill spike
        _add_curved_horn(
            head,
            [
                (sx * 4.6, 15.2, 14.2),
                (sx * 8.4, 15.8, 10.6),
                (sx * 10.8, 14.8, 7.6),
            ],
            r_base=1.15, sides=5, uv_rect=UV_TEAM,
        )

    # Empty weapon muzzle inside dragon's open fiery jaws
    flare = PieceMesh("flare", (0.0, 13.8, 27.5))
    head.children = [flare]

    wingl = _build_dragon_wing("wingl", 1.0)
    wingr = _build_dragon_wing("wingr", -1.0)

    base.children = [tail, head, wingl, wingr]
    return base, 42.0, 52.0, (0.0, 24.0, 0.0)


# ---------------------------------------------------------------------------
# 4. zzz_moba_herald — Rift Herald (Obsidian-Violet Void Crustacean Behemoth)
# ---------------------------------------------------------------------------

def build_herald() -> Tuple[PieceMesh, float, float, Vec3]:
    base = PieceMesh("base", (0.0, 0.0, 0.0))

    # Broad hunched obsidian-violet armored crustacean carapace
    base.add_ellipsoid(18.5, 11.2, 20.0, center=(0.0, 18.5, -1.5), lat_segs=6, lon_segs=12, uv_rect=UV_PRIMARY)
    # Layered stepped dorsal Void-purple armor shell plates
    base.add_ellipsoid(16.2, 7.6, 15.8, center=(0.0, 24.0, -3.5), lat_segs=5, lon_segs=10, uv_rect=UV_TEAM)
    base.add_ellipsoid(13.8, 5.8, 12.2, center=(0.0, 27.6, -2.5), lat_segs=4, lon_segs=10, uv_rect=UV_PRIMARY)
    # Dark solid armored belly core
    base.add_ellipsoid(13.5, 6.4, 15.2, center=(0.0, 12.5, 0.0), lat_segs=4, lon_segs=10, uv_rect=UV_METAL)

    # Glowing magenta-violet corrupted Void seams along carapace flanks
    for sx in (-1.0, 1.0):
        for z_off, y_off, rot_y in [(7.5, 18.8, 22.0), (0.0, 21.0, 0.0), (-8.5, 19.2, -26.0)]:
            base.add_tapered_box(
                -1.0, 1.0, -3.8, 3.8, -0.8,
                -0.7, 0.7, -3.0, 3.0, 1.2,
                uv_side=UV_GLOW, uv_top=UV_GLOW, uv_front=UV_GLOW,
                transform=compose_tf(_rot_xyz_tf(ry_deg=sx * rot_y, rz_deg=-sx * 52.0), translate_tf(sx * 16.2, y_off, z_off)),
            )
        # Wicked curved dorsal obsidian armor spikes framing the Void Eye!
        for k, (px, py, pz, rx_d, ry_d, h_sp) in enumerate([
            (10.5, 27.2, 5.5, -24.0, 24.0, 10.2),
            (13.0, 26.8, -3.5, -36.0, 38.0, 11.4),
            (9.8, 24.5, -13.5, -52.0, 22.0, 9.6),
        ]):
            _add_curved_horn(
                base,
                [
                    (sx * px, py, pz),
                    (sx * (px + 2.8), py + h_sp * 0.55, pz - 2.6),
                    (sx * (px + 4.4), py + h_sp, pz - 6.2),
                ],
                r_base=2.2 - k * 0.25,
                sides=6,
                uv_rect=UV_METAL,
            )

    # Stubby armored segmented Void abdomen/tail (-Z) with glowing pustule nodes
    base.add_ellipsoid(10.5, 6.2, 8.8, center=(0.0, 14.8, -19.5), lat_segs=4, lon_segs=9, uv_rect=UV_TEAM)
    base.add_ellipsoid(6.8, 4.2, 6.5, center=(0.0, 12.2, -26.0), lat_segs=4, lon_segs=8, uv_rect=UV_PRIMARY)
    for sx in (-1.0, 1.0):
        base.add_octahedron(2.0, 1.8, center=(sx * 6.2, 16.8, -21.2), uv_rect=UV_GLOW)

    # Armored horned beetle faceplate tucked fiercely under brow ridge (+Z)
    base.add_tapered_box(
        -8.6, 8.6, 12.0, 21.5, 11.2,
        -6.8, 6.8, 12.8, 20.0, 20.6,
        uv_side=UV_PRIMARY, uv_top=UV_TEAM, uv_front=UV_METAL,
    )
    # Iconic thick forward-swept Void-obsidian Herald head horn
    _add_curved_horn(
        base,
        [
            (0.0, 18.8, 19.6),
            (0.0, 21.2, 25.4),
            (0.0, 25.6, 28.8),
        ],
        r_base=2.6, sides=6, uv_rect=UV_METAL,
    )
    # Jagged glowing mandibles & fierce violet slit eyes
    for sx in (-1.0, 1.0):
        base.add_ellipsoid(1.9, 1.25, 1.65, center=(sx * 4.4, 16.8, 20.8), lat_segs=4, lon_segs=6, uv_rect=UV_GLOW_CORE)
        _add_curved_horn(
            base,
            [
                (sx * 4.8, 12.6, 19.5),
                (sx * 4.2, 11.8, 24.4),
                (sx * 1.4, 12.4, 26.8),
            ],
            r_base=1.55, sides=5, uv_rect=UV_METAL,
        )

    # MASSIVE iconic glowing magenta-violet Eye of the Void atop the dorsal carapace!
    eye = PieceMesh("eye", (0.0, 32.8, -1.0))
    eye_tilt = _rot_xyz_tf(rx_deg=30.0)  # POSITIVE rx tilts +Y eye-face forward toward +Z viewer!
    # Heavy sculpted armored iris-lid bezel collar
    eye.add_ring(
        14, major_r=9.0, minor_rx=3.0, minor_ry=3.6,
        uv_outer=UV_METAL, uv_inner=UV_GLOW_CORE, uv_cap=UV_TEAM,
        transform=eye_tilt,
    )
    # Blazing oversized solid glowing magenta-violet Void orb
    eye.add_ellipsoid(8.0, 6.2, 9.6, center=(0.0, 1.0, 0.0), lat_segs=6, lon_segs=12, uv_rect=UV_GLOW_CORE, transform=eye_tilt)
    # Sharp dark vertical Void slit pupil blade cutting cleanly down the Eye!
    eye.add_tapered_box(
        -1.25, 1.25, -7.2, 7.2, 5.2,
        -0.65, 0.65, -5.8, 5.8, 8.2,
        uv_side=UV_METAL, uv_top=UV_METAL, uv_front=UV_METAL,
        transform=eye_tilt,
    )
    # 4 tiny orbiting Void energy shards hovering around the Eye
    for k in range(4):
        ang = math.radians(45 + 90 * k)
        eye.add_octahedron(
            1.5, 2.4,
            center=(math.cos(ang) * 11.8, 2.4, math.sin(ang) * 11.8),
            uv_rect=UV_GLOW_CORE,
            transform=eye_tilt,
        )

    # Empty weapon slam muzzle query point directly between the crushing pincers
    flare = PieceMesh("flare", (0.0, 14.5, 29.0))

    # TWO colossal smashing Void pincer arms (arml +X, armr -X)
    arms: List[PieceMesh] = []
    for side, aname in [(1.0, "arml"), (-1.0, "armr")]:
        arm = PieceMesh(aname, (side * 16.5, 16.5, 8.0))
        # Massive spiked pauldron shoulder cap
        arm.add_ellipsoid(5.6, 5.2, 5.8, center=(0.0, 1.5, 0.0), lat_segs=4, lon_segs=8, uv_rect=UV_TEAM)
        arm.add_cone(
            5, 2.0, 0.0, 6.2,
            center=(0.0, 0.0, 0.0),
            uv_side=UV_METAL, uv_cap=UV_METAL,
            transform=compose_tf(_rot_xyz_tf(rx_deg=-22.0, rz_deg=-side * 34.0), translate_tf(side * 2.2, 4.8, -0.5)),
        )
        p_sh = (0.0, 0.0, 0.0)
        p_elb = (side * 6.8, -2.5, 7.6)
        p_fist = (side * 3.2, -3.0, 17.5)
        arm.add_limb(p_sh, p_elb, 4.2, 3.6, sides=7, uv_side=UV_PRIMARY, uv_cap=UV_METAL)
        arm.add_ellipsoid(4.2, 3.8, 4.2, center=p_elb, lat_segs=4, lon_segs=7, uv_rect=UV_METAL)
        arm.add_limb(p_elb, p_fist, 4.0, 5.2, sides=8, uv_side=UV_TEAM, uv_cap=UV_METAL)
        # Colossal brutal battering-ram gauntlet / Void crusher claw!
        arm.add_ellipsoid(5.4, 5.0, 6.8, center=p_fist, lat_segs=5, lon_segs=9, uv_rect=UV_PRIMARY)
        # Glowing Void crushing energy ridge across gauntlet
        arm.add_octahedron(2.4, 3.2, center=(side * 6.2, -2.6, 17.8), uv_rect=UV_GLOW_CORE)
        # Giant curved serrated outer & inner pincer blades
        arm.add_blade(
            (side * 4.4, -2.2, 21.8),
            (side * 0.2, -2.0, 30.8),
            width=4.6, thickness=2.4, normal_hint=(side, 0.0, 0.0), uv_rect=UV_METAL,
        )
        arm.add_blade(
            (side * 1.4, -4.6, 21.8),
            (side * -1.4, -4.2, 28.5),
            width=3.2, thickness=1.9, normal_hint=(side, 0.0, 0.0), uv_rect=UV_METAL,
        )
        arms.append(arm)

    # 6 heavier high-arched menacing spiked insectoid legs
    leg_specs = [
        ("1", 15.2, 13.5, 4.8, 28.0, 11.8, 12.2, 3.8, 19.2, 7.6, 2.95),
        ("2", 16.8, 13.5, -2.5, 0.0, 12.6, 13.0, 0.0, 20.6, 0.0, 3.05),
        ("3", 14.8, 13.5, -10.5, -34.0, 11.8, 12.0, -3.8, 19.0, -7.8, 2.9),
    ]
    legs: List[PieceMesh] = []
    for side, prefix in [(1.0, "legl"), (-1.0, "legr")]:
        for idx_s, px, py, pz, yaw_d, reach, ky, kz, fx, fz, rt in leg_specs:
            legs.append(
                _add_spider_leg(
                    f"{prefix}{idx_s}",
                    (side * px, py, pz),
                    side,
                    yaw_d,
                    reach,
                    ky,
                    kz,
                    fx,
                    fz,
                    rt,
                    uv_femur=UV_PRIMARY,
                    uv_knee=UV_TEAM,
                    uv_tip=UV_METAL,
                    uv_joint=UV_GLOW,
                    spike_height=4.8,
                )
            )

    base.children = [eye, flare, *arms, *legs]
    return base, 36.0, 42.0, (0.0, 20.0, 0.0)


# ---------------------------------------------------------------------------
# 5. zzz_moba_baron — Baron Nashor (Colossal Three-Headed Void Raid Boss!)
# ---------------------------------------------------------------------------

def _add_baron_head_geometry(
    mesh: PieceMesh,
    scale: float,
    origin: Vec3 = (0.0, 0.0, 0.0),
    yaw_deg: float = 0.0,
    pitch_deg: float = 0.0,
    side_sign: float = 0.0,
) -> Vec3:
    """Build Baron's iconic fanged, multi-eyed, horned Void-serpent head; return muzzle point."""
    tf = compose_tf(_rot_xyz_tf(rx_deg=pitch_deg, ry_deg=yaw_deg), translate_tf(*origin))
    s = scale

    # Heavy armored viper cranium
    mesh.add_tapered_box(
        -7.2 * s, 7.2 * s, -5.0 * s, 7.2 * s, -3.5 * s,
        -5.8 * s, 5.8 * s, -3.8 * s, 5.8 * s, 6.2 * s,
        uv_side=UV_PRIMARY, uv_top=UV_PRIMARY, uv_front=UV_TEAM, transform=tf,
    )
    # Sculpted arched crown plate
    mesh.add_ellipsoid(6.8 * s, 4.2 * s, 7.4 * s, center=(0.0, 5.8 * s, 0.2 * s), lat_segs=4, lon_segs=9, uv_rect=UV_PRIMARY, transform=tf)

    # Long fierce upper snout jaw
    mesh.add_tapered_box(
        -5.6 * s, 5.6 * s, 6.2 * s, 19.2 * s, 0.0 * s,
        -3.2 * s, 3.2 * s, 7.0 * s, 18.6 * s, 4.8 * s,
        uv_side=UV_PRIMARY, uv_top=UV_TEAM, uv_front=UV_METAL, transform=tf,
    )
    # Wicked curved snout horn
    _add_curved_horn(
        mesh,
        [tf((0.0, 4.6 * s, 16.5 * s)), tf((0.0, 7.6 * s, 19.2 * s)), tf((0.0, 10.6 * s, 17.8 * s))],
        r_base=1.55 * s, sides=5, uv_rect=UV_METAL,
    )

    # Wide gaping lower jaw hinged cleanly near (0, -1.2*s, 5.4*s)
    jaw_tf = compose_tf(_rot_xyz_tf(rx_deg=26.0), translate_tf(0.0, -1.2 * s, 5.4 * s), tf)
    mesh.add_tapered_box(
        -4.6 * s, 4.6 * s, -0.4 * s, 12.2 * s, -2.6 * s,
        -2.6 * s, 2.6 * s, 0.4 * s, 12.8 * s, 0.5 * s,
        uv_side=UV_TEAM, uv_top=UV_GLOW_CORE, uv_front=UV_METAL, transform=jaw_tf,
    )
    # Bioluminescent acid-green glowing inner maw / venom tongue!
    mesh.add_ellipsoid(3.4 * s, 2.1 * s, 5.6 * s, center=(0.0, -0.4 * s, 9.6 * s), lat_segs=4, lon_segs=8, uv_rect=UV_GLOW_CORE, transform=tf)
    mesh.add_cone(
        5, 1.4 * s, 0.0, 9.0 * s,
        center=(0.0, 0.0, 0.0),
        uv_side=UV_GLOW_CORE, uv_cap=UV_GLOW_CORE,
        transform=compose_tf(_rot_xyz_tf(rx_deg=102.0), tf),
    )

    # Rows of wicked sharp curved pale-bone fangs (upper giant front fangs + lower teeth!)
    for sx in (-1.0, 1.0):
        # Giant signature front upper viper fangs
        _add_curved_horn(
            mesh,
            [tf((sx * 2.8 * s, 0.2 * s, 16.5 * s)), tf((sx * 2.6 * s, -3.4 * s, 17.2 * s)), tf((sx * 2.2 * s, -6.2 * s, 16.2 * s))],
            r_base=1.15 * s, sides=5, uv_rect=UV_METAL,
        )
        # Rear upper teeth
        for fz, fh in [(10.2, 3.2), (13.4, 3.6)]:
            mesh.add_cone(
                4, 0.72 * s, 0.0, fh * s,
                center=(0.0, 0.0, 0.0),
                uv_side=UV_METAL, uv_cap=UV_METAL,
                transform=compose_tf(_rot_xyz_tf(rx_deg=180.0), translate_tf(sx * 3.6 * s, 0.2 * s, fz * s), tf),
            )
        # Lower jaw upward fangs
        for fz, fh in [(6.2, 2.9), (9.8, 3.8)]:
            mesh.add_cone(
                4, 0.68 * s, 0.0, fh * s,
                center=(0.0, 0.0, 0.0),
                uv_side=UV_METAL, uv_cap=UV_METAL,
                transform=compose_tf(translate_tf(sx * 2.6 * s, 0.2 * s, fz * s), jaw_tf),
            )

        # Multiple eerie bioluminescent lime-green Void eyes along brow ridges!
        for ex, ey, ez, er in [
            (5.4, 3.8, 6.2, 1.75),
            (4.8, 5.2, 3.2, 1.25),
            (5.6, 2.8, 9.6, 1.15),
        ]:
            mesh.add_ellipsoid(
                er * s, er * 0.85 * s, er * 1.15 * s,
                center=(sx * ex * s, ey * s, ez * s),
                lat_segs=4, lon_segs=6, uv_rect=UV_GLOW_CORE, transform=tf,
            )

        # Giant swept-back jagged royal Void horns / mandibles framing skull
        _add_curved_horn(
            mesh,
            [
                tf((sx * 5.8 * s, 5.2 * s, -1.2 * s)),
                tf((sx * 10.5 * s, 10.6 * s, -7.2 * s)),
                tf((sx * 13.8 * s, 15.8 * s, -13.0 * s)),
            ],
            r_base=2.2 * s, sides=6, uv_rect=UV_METAL,
        )
        # Lower flared jaw cheek-horns
        _add_curved_horn(
            mesh,
            [
                tf((sx * 6.2 * s, 0.2 * s, -0.5 * s)),
                tf((sx * 10.6 * s, 1.2 * s, -5.0 * s)),
                tf((sx * 12.6 * s, -1.2 * s, -8.8 * s)),
            ],
            r_base=1.5 * s, sides=5, uv_rect=UV_TEAM,
        )

    return tf((0.0, -1.2 * s, 19.5 * s))


def build_baron() -> Tuple[PieceMesh, float, float, Vec3]:
    base = PieceMesh("base", (0.0, 0.0, 0.0))

    # --- Jagged Void Pit rocky crater ring + bubbling bioluminescent acid pool ---
    base.add_prism(14, 36.0, 31.0, 0.0, 4.2, center=(0.0, 0.0, 0.0), uv_side=UV_PRIMARY, uv_cap=UV_GLOW_CORE)
    # Glowing bubbling acid-void core pool inside the crater rim
    base.add_prism(12, 24.5, 23.0, 2.2, 4.8, center=(0.0, 0.0, 0.0), uv_side=UV_GLOW_CORE, uv_cap=UV_GLOW_CORE)
    for k in range(10):
        ang = (2.0 * math.pi * k) / 10.0
        rad = 32.5 + (k % 2) * 3.0
        h_rock = 9.8 + (k % 3) * 3.8
        sx_r = 4.6 + (k % 2) * 1.2
        base.add_cone(
            5, sx_r, 0.0, h_rock,
            center=(0.0, 0.0, 0.0),
            uv_side=UV_METAL if (k % 2 == 0) else UV_PRIMARY,
            uv_cap=UV_PRIMARY,
            transform=compose_tf(
                _rot_xyz_tf(rx_deg=14.0 if (k % 2 == 0) else -10.0, ry_deg=math.degrees(ang) + 18.0, rz_deg=16.0),
                translate_tf(math.cos(ang) * rad, 1.2, math.sin(ang) * rad),
            ),
        )
        # Glowing acid fissures nestled around crater rim
        if k % 2 == 0:
            base.add_ellipsoid(
                3.2, 2.0, 2.8,
                center=(math.cos(ang + 0.25) * 23.0, 5.0, math.sin(ang + 0.25) * 23.0),
                lat_segs=3, lon_segs=6, uv_rect=UV_GLOW_CORE,
            )

    # Thick coiled Void-serpent lower coils surging up from the pit!
    coil_pts: List[Vec3] = []
    coil_rads: List[float] = []
    num_c = 12
    for i in range(num_c):
        t = i / (num_c - 1)
        ang = t * math.pi * 2.15 + 0.4
        rad = 21.5 * (1.0 - t * 0.85)
        y = 5.5 + t * 22.0
        coil_pts.append((math.cos(ang) * rad, y, math.sin(ang) * rad - 2.0 * t))
        coil_rads.append(12.2 + 3.8 * math.sin(t * math.pi * 0.6))
    _add_polyline_tube(base, coil_pts, coil_rads, sides=9, uv_side=UV_PRIMARY, uv_cap=UV_TEAM)
    # Bone dorsal spikes jutting from the thick lower coil
    for i in range(1, num_c - 2, 2):
        px, py, pz = coil_pts[i]
        out_ang = math.atan2(pz, px)
        base.add_cone(
            5, 2.8, 0.0, 11.5,
            center=(0.0, 0.0, 0.0),
            uv_side=UV_METAL, uv_cap=UV_METAL,
            transform=compose_tf(
                _rot_xyz_tf(ry_deg=-math.degrees(out_ang) + 90.0, rx_deg=34.0),
                translate_tf(px + math.cos(out_ang) * 7.5, py + 4.5, pz + math.sin(out_ang) * 7.5),
            ),
        )

    # --- Mid vertical armored serpent torso ---
    mid_body = PieceMesh("mid_body", (0.0, 26.0, -3.0))
    m_pts = [
        (0.0, 0.0, 0.0),
        (1.6, 10.5, -1.8),
        (0.8, 21.5, 0.2),
        (0.0, 31.0, 2.5),
    ]
    m_rads = [16.5, 14.8, 13.6, 12.8]
    _add_polyline_tube(mid_body, m_pts, m_rads, sides=10, uv_side=UV_PRIMARY, uv_cap=UV_TEAM)

    # Emerald-jade segmented ventral chest/rib armor plates (+Z front)
    for k, (px, py, pz, rx, rz) in enumerate([
        (0.3, 4.5, 11.8, 12.2, 6.2),
        (1.3, 12.5, 10.4, 11.2, 5.8),
        (1.0, 20.5, 11.2, 10.4, 5.4),
        (0.2, 28.0, 12.8, 9.8, 5.2),
    ]):
        mid_body.add_ellipsoid(rx, 4.4, rz, center=(px, py, pz), lat_segs=4, lon_segs=8, uv_rect=UV_TEAM)

    # Glowing bioluminescent acid venom sacs pulsing along both flanks + dorsal bone spines!
    for k in range(3):
        py = 7.5 + k * 9.5
        pz = -0.5 + k * 1.2
        for sx in (-1.0, 1.0):
            # Armored collar socket
            mid_body.add_ellipsoid(4.2, 4.8, 4.4, center=(sx * 11.6, py, pz + 2.2), lat_segs=3, lon_segs=7, uv_rect=UV_METAL)
            # Bulging glowing lime-green acid sac
            mid_body.add_ellipsoid(4.2, 4.6, 4.2, center=(sx * 14.0, py, pz + 3.0), lat_segs=4, lon_segs=8, uv_rect=UV_GLOW_CORE)
        # Double rows of towering dorsal bone spines (-Z back, splayed outward for clean silhouette!)
        for sx in (-1.0, 1.0):
            _add_curved_horn(
                mid_body,
                [
                    (sx * 5.2, py + 1.5, pz - 10.8),
                    (sx * 10.2, py + 7.2, pz - 16.5),
                    (sx * 14.0, py + 12.6, pz - 20.5),
                ],
                r_base=2.8 - k * 0.2, sides=5, uv_rect=UV_METAL,
            )

    # --- Upper body + iconic flaring cobra Void hood + THREE serpent heads! ---
    upper_body = PieceMesh("upper_body", (0.0, 30.0, 2.0))
    u_pts = [
        (0.0, 0.0, 0.0),
        (0.0, 10.5, 2.8),
        (0.0, 19.5, 6.8),
    ]
    u_rads = [12.8, 13.2, 11.2]
    _add_polyline_tube(upper_body, u_pts, u_rads, sides=10, uv_side=UV_PRIMARY, uv_cap=UV_TEAM)
    # Broad emerald upper chest shield
    upper_body.add_ellipsoid(11.6, 8.2, 7.6, center=(0.0, 10.5, 9.8), lat_segs=4, lon_segs=9, uv_rect=UV_TEAM)
    upper_body.add_octahedron(3.8, 5.2, center=(0.0, 11.5, 16.2), uv_rect=UV_GLOW_CORE)

    # Flaring cobra-like Baron neck hood / bone-rib crest fanning wide left & right!
    for sx in (-1.0, 1.0):
        p_root_lo = (sx * 8.5, 1.5, 0.5)
        p_root_hi = (sx * 7.2, 19.5, 1.8)
        p_r1 = (sx * 28.5, 5.5, -2.5)
        p_r2 = (sx * 37.5, 16.5, -2.8)
        p_r3 = (sx * 31.8, 28.5, -1.8)
        p_r4 = (sx * 16.5, 34.5, -0.5)
        # Watertight rich emerald/violet cobra hood membrane slabs
        _add_tri_slab(upper_body, p_root_lo, p_r1, p_r2, thickness=1.9, uv_front=UV_TEAM, uv_back=UV_PRIMARY, uv_edge=UV_METAL)
        _add_tri_slab(upper_body, p_root_lo, p_r2, p_root_hi, thickness=1.9, uv_front=UV_PRIMARY, uv_back=UV_PRIMARY, uv_edge=UV_METAL)
        _add_tri_slab(upper_body, p_root_hi, p_r2, p_r3, thickness=1.9, uv_front=UV_TEAM, uv_back=UV_PRIMARY, uv_edge=UV_METAL)
        _add_tri_slab(upper_body, p_root_hi, p_r3, p_r4, thickness=1.9, uv_front=UV_PRIMARY, uv_back=UV_TEAM, uv_edge=UV_METAL)
        # Curved pale-bone radiating crest ribs!
        for tip_p, rb in [(p_r1, 2.1), (p_r2, 2.5), (p_r3, 2.4), (p_r4, 2.0)]:
            anchor = p_root_lo if tip_p is p_r1 else p_root_hi
            mid_p = _v_scale(_v_add(anchor, tip_p), 0.5)
            mid_p = (mid_p[0], mid_p[1] + 2.2, mid_p[2] - 1.5)
            _add_curved_horn(upper_body, [anchor, mid_p, (tip_p[0] + sx * 4.0, tip_p[1] + 2.4, tip_p[2] - 1.5)], r_base=rb, sides=5, uv_rect=UV_METAL)
        # Bioluminescent venom glow orbs embedded on hood face
        upper_body.add_ellipsoid(2.9, 3.6, 2.2, center=(sx * 22.0, 15.0, -0.2), lat_segs=4, lon_segs=7, uv_rect=UV_GLOW_CORE)
        upper_body.add_ellipsoid(2.4, 2.9, 2.0, center=(sx * 24.5, 24.2, 0.2), lat_segs=4, lon_segs=7, uv_rect=UV_GLOW_CORE)

    # Tall central crown dorsal spire rising behind the main head
    _add_curved_horn(
        upper_body,
        [(0.0, 18.0, -4.5), (0.0, 28.5, -9.8), (0.0, 38.0, -13.5)],
        r_base=3.4, sides=6, uv_rect=UV_METAL,
    )

    # --- HUGE central terrifying fanged serpent head (head_main + flare_main) ---
    head_main = PieceMesh("head_main", (0.0, 19.5, 6.8))
    muzzle_main = _add_baron_head_geometry(head_main, scale=1.22, origin=(0.0, 1.0, 1.5), pitch_deg=4.0)
    flare_main = PieceMesh("flare_main", muzzle_main)
    head_main.children = [flare_main]

    # --- TWO smaller flanking secondary serpent heads splayed wider for crisp 3-head silhouette! ---
    def _build_side_head(name: str, flare_name: str, side: float) -> PieceMesh:
        h = PieceMesh(name, (side * 14.5, 11.2, 5.2))
        # Muscular sinuous side neck curving boldly outward & forward from Baron's shoulders
        sn_pts = [
            (0.0, 0.0, 0.0),
            (side * 9.5, 3.0, 4.2),
            (side * 16.5, 6.2, 10.5),
        ]
        _add_polyline_tube(h, sn_pts, [5.8, 4.8, 4.2], sides=7, uv_side=UV_PRIMARY, uv_cap=UV_TEAM)
        # Neck emerald ventral ridge & glowing side pustule
        h.add_ellipsoid(3.4, 2.2, 3.6, center=(side * 9.0, 1.6, 5.8), lat_segs=3, lon_segs=6, uv_rect=UV_TEAM)
        h.add_octahedron(2.2, 2.2, center=(side * 12.8, 4.8, 6.4), uv_rect=UV_GLOW_CORE)
        muzzle = _add_baron_head_geometry(
            h,
            scale=0.72,
            origin=(side * 16.5, 6.2, 11.2),
            yaw_deg=side * 28.0,
            pitch_deg=10.0,
            side_sign=side,
        )
        h.children = [PieceMesh(flare_name, muzzle)]
        return h

    head_l = _build_side_head("head_l", "flare_l", 1.0)
    head_r = _build_side_head("head_r", "flare_r", -1.0)

    upper_body.children = [head_main, head_l, head_r]
    mid_body.children = [upper_body]
    base.children = [mid_body]
    return base, 54.0, 92.0, (0.0, 44.0, 0.0)


# ---------------------------------------------------------------------------
# BAR UnitDef `.lua` Definitions
# ---------------------------------------------------------------------------

def _sounds_block(ok: str = "servmed2", select: str = "servmed2") -> str:
    return f"""\t\tsounds = {{
\t\t\tcanceldestruct = "cancel2",
\t\t\tunderattack = "warning1",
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
\t\t\t\t[1] = "{ok}",
\t\t\t}},
\t\t\tselect = {{
\t\t\t\t[1] = "{select}",
\t\t\t}},
\t\t}},"""


UNITDEFS: Dict[str, str] = {
    "zzz_moba_scuttle": f"""return {{
\tzzz_moba_scuttle = {{
\t\tbuildpic = "zzz_moba_scuttle.dds",
\t\tbuildtime = 1500,
\t\tcanattack = false,
\t\tcanmove = true,
\t\tcapturable = false,
\t\tcollisionvolumeoffsets = "0 15 0",
\t\tcollisionvolumescales = "68 30 64",
\t\tcollisionvolumetype = "CylY",
\t\tcorpse = "",
\t\tenergycost = 600,
\t\texplodeas = "mediumExplosionGeneric",
\t\tfootprintx = 3,
\t\tfootprintz = 3,
\t\thealth = 1200,
\t\tmaxacc = 0.14,
\t\tmaxdec = 0.22,
\t\tmaxslope = 36,
\t\tmaxwaterdepth = 120,
\t\tmetalcost = 85,
\t\tmovementclass = "BOT2",
\t\tobjectname = "zzz_moba_scuttle.s3o",
\t\treclaimable = false,
\t\tscript = "zzz_moba_scuttle.lua",
\t\tseismicsignature = 0,
\t\tselfdestructas = "mediumExplosionGenericSelfd",
\t\tsightdistance = 380,
\t\tspeed = 92,
\t\tturninplace = true,
\t\tturninplaceanglelimit = 140,
\t\tturninplacespeedlimit = 2.0,
\t\tturnrate = 720,
\t\tcustomparams = {{
\t\t\tbounty_metal = "85",
\t\t\tis_jungle_mob = "1",
\t\t\tmoba_boss_type = "scuttle",
\t\t\tmodel_author = "Within Reason MOBA Pack",
\t\t}},
{_sounds_block(ok="kbcormov", select="kbcorsel")}
\t}},
}}
""",
    "zzz_moba_scuttle_shrine": f"""return {{
\tzzz_moba_scuttle_shrine = {{
\t\tblocking = false,
\t\tbuildpic = "zzz_moba_scuttle_shrine.dds",
\t\tbuildtime = 1000,
\t\tcanattack = false,
\t\tcapturable = false,
\t\tcollide = false,
\t\tcollisionvolumeoffsets = "0 12 0",
\t\tcollisionvolumescales = "60 24 60",
\t\tcollisionvolumetype = "CylY",
\t\tcorpse = "",
\t\tenergycost = 0,
\t\texplodeas = "mediumExplosionGeneric",
\t\tfootprintx = 3,
\t\tfootprintz = 3,
\t\thealth = 99999,
\t\tlevelground = false,
\t\tmaxacc = 0,
\t\tmaxdec = 0,
\t\tmaxslope = 60,
\t\tmaxwaterdepth = 120,
\t\tmetalcost = 0,
\t\tobjectname = "zzz_moba_scuttle_shrine.s3o",
\t\tpower = 50,
\t\tradardistance = 720,
\t\treclaimable = false,
\t\tscript = "zzz_moba_scuttle_shrine.lua",
\t\tseismicsignature = 0,
\t\tselfdestructas = "mediumExplosionGenericSelfd",
\t\tsightdistance = 720,
\t\tusebuildinggrounddecal = false,
\t\tcustomparams = {{
\t\t\tmoba_role = "scuttle_shrine",
\t\t\tmodel_author = "Within Reason MOBA Pack",
\t\t}},
{_sounds_block(ok="solar1", select="solar1")}
\t}},
}}
""",
    "zzz_moba_drake": f"""return {{
\tzzz_moba_drake = {{
\t\tbuildpic = "zzz_moba_drake.dds",
\t\tbuildtime = 8500,
\t\tcanmove = true,
\t\tcapturable = false,
\t\tcollisionvolumeoffsets = "0 68 0",
\t\tcollisionvolumescales = "185 145 205",
\t\tcollisionvolumetype = "Box",
\t\tcorpse = "",
\t\tenergycost = 4000,
\t\texplodeas = "largeExplosionGeneric",
\t\tfootprintx = 6,
\t\tfootprintz = 6,
\t\thealth = 7500,
\t\tmaxacc = 0.08,
\t\tmaxdec = 0.14,
\t\tmaxslope = 36,
\t\tmaxwaterdepth = 60,
\t\tmetalcost = 220,
\t\tmovementclass = "BOT3",
\t\tnochasecategory = "VTOL",
\t\tobjectname = "zzz_moba_drake.s3o",
\t\treclaimable = false,
\t\tscript = "zzz_moba_drake.lua",
\t\tseismicsignature = 0,
\t\tselfdestructas = "largeExplosionGenericSelfd",
\t\tsightdistance = 560,
\t\tspeed = 65,
\t\tturninplace = true,
\t\tturninplaceanglelimit = 120,
\t\tturninplacespeedlimit = 1.5,
\t\tturnrate = 420,
\t\tcustomparams = {{
\t\t\tbounty_metal = "220",
\t\t\tis_jungle_mob = "1",
\t\t\tmoba_boss_type = "drake",
\t\t\tmodel_author = "Within Reason MOBA Pack",
\t\t}},
{_sounds_block(ok="servmed2", select="servmed2")}
\t\tweapondefs = {{
\t\t\telemental_breath = {{
\t\t\t\tareaofeffect = 56,
\t\t\t\tavoidfeature = false,
\t\t\t\tcorethickness = 0.45,
\t\t\t\tcraterareaofeffect = 0,
\t\t\t\tcraterboost = 0,
\t\t\t\tcratermult = 0,
\t\t\t\tduration = 0.12,
\t\t\t\tedgeeffectiveness = 0.35,
\t\t\t\texplosiongenerator = "custom:plasmahit-small",
\t\t\t\timpulsefactor = 0.25,
\t\t\t\tlaserflaresize = 10,
\t\t\t\tname = "Elemental Breath",
\t\t\t\tnoselfdamage = true,
\t\t\t\trange = 430,
\t\t\t\treloadtime = 1.50,
\t\t\t\trgbcolor = "1.0 0.55 0.12",
\t\t\t\tsoundhitwet = "sizzle",
\t\t\t\tsoundstart = "lasrhvy2",
\t\t\t\tthickness = 10.5,
\t\t\t\ttolerance = 10000,
\t\t\t\tturret = true,
\t\t\t\tweapontype = "LaserCannon",
\t\t\t\tweaponvelocity = 780,
\t\t\t\tdamage = {{
\t\t\t\t\tdefault = 140,
\t\t\t\t\tsubs = 5,
\t\t\t\t}},
\t\t\t}},
\t\t}},
\t\tweapons = {{
\t\t\t[1] = {{
\t\t\t\tbadtargetcategory = "VTOL",
\t\t\t\tdef = "ELEMENTAL_BREATH",
\t\t\t\tonlytargetcategory = "NOTSUB",
\t\t\t}},
\t\t}},
\t}},
}}
""",
    "zzz_moba_herald": f"""return {{
\tzzz_moba_herald = {{
\t\tbuildpic = "zzz_moba_herald.dds",
\t\tbuildtime = 9500,
\t\tcanmove = true,
\t\tcapturable = false,
\t\tcollisionvolumeoffsets = "0 50 0",
\t\tcollisionvolumescales = "146 103 152",
\t\tcollisionvolumetype = "Box",
\t\tcorpse = "",
\t\tenergycost = 5000,
\t\texplodeas = "largeExplosionGeneric",
\t\tfootprintx = 5,
\t\tfootprintz = 5,
\t\thealth = 9000,
\t\tmaxacc = 0.08,
\t\tmaxdec = 0.14,
\t\tmaxslope = 36,
\t\tmaxwaterdepth = 60,
\t\tmetalcost = 260,
\t\tmovementclass = "BOT3",
\t\tnochasecategory = "VTOL",
\t\tobjectname = "zzz_moba_herald.s3o",
\t\treclaimable = false,
\t\tscript = "zzz_moba_herald.lua",
\t\tseismicsignature = 0,
\t\tselfdestructas = "largeExplosionGenericSelfd",
\t\tsightdistance = 520,
\t\tspeed = 64,
\t\tturninplace = true,
\t\tturninplaceanglelimit = 120,
\t\tturninplacespeedlimit = 1.5,
\t\tturnrate = 380,
\t\tcustomparams = {{
\t\t\tbounty_metal = "260",
\t\t\tis_jungle_mob = "1",
\t\t\tmoba_boss_type = "herald",
\t\t\tmodel_author = "Within Reason MOBA Pack",
\t\t}},
{_sounds_block(ok="servmed2", select="servmed2")}
\t\tweapondefs = {{
\t\t\tvoid_crush_slam = {{
\t\t\t\tareaofeffect = 48,
\t\t\t\tavoidfeature = false,
\t\t\t\tcorethickness = 0.5,
\t\t\t\tcraterareaofeffect = 0,
\t\t\t\tcraterboost = 0,
\t\t\t\tcratermult = 0,
\t\t\t\tduration = 0.08,
\t\t\t\tedgeeffectiveness = 0.4,
\t\t\t\texplosiongenerator = "custom:plasmahit-small",
\t\t\t\timpulsefactor = 0.65,
\t\t\t\tlaserflaresize = 10,
\t\t\t\tname = "Void Crush Slam",
\t\t\t\tnoselfdamage = true,
\t\t\t\trange = 240,
\t\t\t\treloadtime = 1.45,
\t\t\t\trgbcolor = "0.90 0.25 1.0",
\t\t\t\tsoundhitwet = "sizzle",
\t\t\t\tsoundstart = "lasrmas2",
\t\t\t\tthickness = 10.5,
\t\t\t\ttolerance = 14000,
\t\t\t\tturret = true,
\t\t\t\tweapontype = "LaserCannon",
\t\t\t\tweaponvelocity = 720,
\t\t\t\tdamage = {{
\t\t\t\t\tdefault = 165,
\t\t\t\t\tsubs = 5,
\t\t\t\t}},
\t\t\t}},
\t\t}},
\t\tweapons = {{
\t\t\t[1] = {{
\t\t\t\tbadtargetcategory = "VTOL",
\t\t\t\tdef = "VOID_CRUSH_SLAM",
\t\t\t\tonlytargetcategory = "NOTSUB",
\t\t\t}},
\t\t}},
\t}},
}}
""",
    "zzz_moba_baron": f"""return {{
\tzzz_moba_baron = {{
\t\tbuildangle = 32768,
\t\tbuildpic = "zzz_moba_baron.dds",
\t\tbuildtime = 18000,
\t\tcapturable = false,
\t\tcollisionvolumeoffsets = "0 112 0",
\t\tcollisionvolumescales = "210 230 198",
\t\tcollisionvolumetype = "CylY",
\t\tcorpse = "",
\t\tenergycost = 12000,
\t\texplodeas = "commander_explosion",
\t\tfootprintx = 8,
\t\tfootprintz = 8,
\t\thealth = 18500,
\t\tmaxacc = 0,
\t\tmaxdec = 0,
\t\tmaxslope = 60,
\t\tmaxwaterdepth = 60,
\t\tmetalcost = 450,
\t\tnochasecategory = "VTOL",
\t\tobjectname = "zzz_moba_baron.s3o",
\t\treclaimable = false,
\t\tscript = "zzz_moba_baron.lua",
\t\tseismicsignature = 0,
\t\tselfdestructas = "commander_explosion",
\t\tsightdistance = 720,
\t\tyardmap = "oooooooo oooooooo oooooooo oooooooo oooooooo oooooooo oooooooo oooooooo",
\t\tcustomparams = {{
\t\t\tbounty_metal = "450",
\t\t\tis_jungle_mob = "1",
\t\t\tmoba_boss_type = "baron",
\t\t\tmodel_author = "Within Reason MOBA Pack",
\t\t}},
{_sounds_block(ok="servmed2", select="servmed2")}
\t\tweapondefs = {{
\t\t\tcorrosive_acid_spit = {{
\t\t\t\tareaofeffect = 64,
\t\t\t\tavoidfeature = false,
\t\t\t\tcorethickness = 0.45,
\t\t\t\tcraterareaofeffect = 0,
\t\t\t\tcraterboost = 0,
\t\t\t\tcratermult = 0,
\t\t\t\tduration = 0.11,
\t\t\t\tedgeeffectiveness = 0.35,
\t\t\t\texplosiongenerator = "custom:laserhit-medium-blue",
\t\t\t\timpulsefactor = 0.3,
\t\t\t\tlaserflaresize = 12,
\t\t\t\tname = "Corrosive Acid Spit",
\t\t\t\tnoselfdamage = true,
\t\t\t\trange = 540,
\t\t\t\treloadtime = 1.20,
\t\t\t\trgbcolor = "0.65 0.25 1.0",
\t\t\t\tsoundhitwet = "sizzle",
\t\t\t\tsoundstart = "lasrhvy2",
\t\t\t\tthickness = 10.0,
\t\t\t\ttolerance = 10000,
\t\t\t\tturret = true,
\t\t\t\tweapontype = "LaserCannon",
\t\t\t\tweaponvelocity = 920,
\t\t\t\tdamage = {{
\t\t\t\t\tdefault = 260,
\t\t\t\t\tsubs = 5,
\t\t\t\t}},
\t\t\t}},
\t\t\tacid_pool_barrage = {{
\t\t\t\tareaofeffect = 96,
\t\t\t\tavoidfeature = false,
\t\t\t\tburst = 3,
\t\t\t\tburstrate = 0.2,
\t\t\t\tcraterareaofeffect = 0,
\t\t\t\tcraterboost = 0,
\t\t\t\tcratermult = 0,
\t\t\t\tedgeeffectiveness = 0.45,
\t\t\t\texplosiongenerator = "custom:plasmahit-small",
\t\t\t\timpulsefactor = 0.25,
\t\t\t\tname = "Acid Pool Barrage",
\t\t\t\tnoselfdamage = true,
\t\t\t\trange = 560,
\t\t\t\treloadtime = 3.2,
\t\t\t\trgbcolor = "0.35 1.0 0.45",
\t\t\t\tsize = 8.5,
\t\t\t\tsoundhitwet = "splsmed",
\t\t\t\tsoundstart = "lasrfir3",
\t\t\t\tsprayangle = 1200,
\t\t\t\ttolerance = 10000,
\t\t\t\tturret = true,
\t\t\t\tweapontype = "Cannon",
\t\t\t\tweaponvelocity = 440,
\t\t\t\tdamage = {{
\t\t\t\t\tdefault = 110,
\t\t\t\t\tsubs = 5,
\t\t\t\t}},
\t\t\t}},
\t\t}},
\t\tweapons = {{
\t\t\t[1] = {{
\t\t\t\tbadtargetcategory = "VTOL",
\t\t\t\tdef = "CORROSIVE_ACID_SPIT",
\t\t\t\tfastautoretargeting = true,
\t\t\t\tonlytargetcategory = "NOTSUB",
\t\t\t}},
\t\t\t[2] = {{
\t\t\t\tbadtargetcategory = "VTOL",
\t\t\t\tdef = "ACID_POOL_BARRAGE",
\t\t\t\tfastautoretargeting = true,
\t\t\t\tonlytargetcategory = "NOTSUB",
\t\t\t}},
\t\t}},
\t}},
}}
""",
}


# ---------------------------------------------------------------------------
# LUS Animation Scripts
# ---------------------------------------------------------------------------

LUS_SCRIPTS: Dict[str, str] = {
    "zzz_moba_scuttle": """local base = piece("base")
local clawl = piece("clawl")
local clawr = piece("clawr")
local legl1 = piece("legl1")
local legl2 = piece("legl2")
local legl3 = piece("legl3")
local legr1 = piece("legr1")
local legr2 = piece("legr2")
local legr3 = piece("legr3")

local SIG_WALK = 2
local isMoving = false

local function IdleLoop()
\twhile true do
\t\tMove(base, y_axis, 0.8, 1.8)
\t\tTurn(clawl, y_axis, math.rad(12), math.rad(35))
\t\tTurn(clawr, y_axis, math.rad(-12), math.rad(35))
\t\tSleep(900)
\t\tMove(base, y_axis, 0.0, 1.8)
\t\tTurn(clawl, y_axis, math.rad(-8), math.rad(35))
\t\tTurn(clawr, y_axis, math.rad(8), math.rad(35))
\t\tSleep(900)
\tend
end

local function WalkLoop()
\tSignal(SIG_WALK)
\tSetSignalMask(SIG_WALK)
\tlocal step = math.rad(20)
\tlocal lift = math.rad(14)
\tlocal spd = math.rad(170)
\twhile isMoving do
\t\t-- Tripod A
\t\tTurn(legl1, y_axis, step, spd)
\t\tTurn(legl1, z_axis, lift, spd)
\t\tTurn(legr2, y_axis, -step, spd)
\t\tTurn(legr2, z_axis, -lift, spd)
\t\tTurn(legl3, y_axis, step, spd)
\t\tTurn(legl3, z_axis, lift, spd)
\t\t-- Tripod B
\t\tTurn(legr1, y_axis, step, spd)
\t\tTurn(legr1, z_axis, 0, spd)
\t\tTurn(legl2, y_axis, -step, spd)
\t\tTurn(legl2, z_axis, 0, spd)
\t\tTurn(legr3, y_axis, step, spd)
\t\tTurn(legr3, z_axis, 0, spd)
\t\tTurn(base, z_axis, math.rad(4), math.rad(35))
\t\tSleep(140)
\t\t-- Swap
\t\tTurn(legl1, y_axis, -step, spd)
\t\tTurn(legl1, z_axis, 0, spd)
\t\tTurn(legr2, y_axis, step, spd)
\t\tTurn(legr2, z_axis, 0, spd)
\t\tTurn(legl3, y_axis, -step, spd)
\t\tTurn(legl3, z_axis, 0, spd)
\t\tTurn(legr1, y_axis, -step, spd)
\t\tTurn(legr1, z_axis, -lift, spd)
\t\tTurn(legl2, y_axis, step, spd)
\t\tTurn(legl2, z_axis, lift, spd)
\t\tTurn(legr3, y_axis, -step, spd)
\t\tTurn(legr3, z_axis, -lift, spd)
\t\tTurn(base, z_axis, math.rad(-4), math.rad(35))
\t\tSleep(140)
\tend
end

function script.Create()
\tStartThread(IdleLoop)
end

function script.StartMoving()
\tisMoving = true
\tStartThread(WalkLoop)
end

function script.StopMoving()
\tisMoving = false
\tSignal(SIG_WALK)
\tlocal spd = math.rad(140)
\tfor _, leg in ipairs({legl1, legl2, legl3, legr1, legr2, legr3}) do
\t\tTurn(leg, y_axis, 0, spd)
\t\tTurn(leg, z_axis, 0, spd)
\tend
\tTurn(base, z_axis, 0, math.rad(40))
end

function script.Killed(recentDamage, maxHealth)
\tExplode(clawl, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\tExplode(clawr, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\tfor _, leg in ipairs({legl1, legl2, legl3, legr1, legr2, legr3}) do
\t\tExplode(leg, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tend
\tExplode(base, SFX.SHATTER + SFX.NO_HEATCLOUD)
\treturn 0
end
""",
    "zzz_moba_scuttle_shrine": """local base = piece("base")
local ring1 = piece("ring1")
local ring2 = piece("ring2")
local core = piece("core")

local function BobCrystal()
\twhile true do
\t\tMove(core, y_axis, 2.2, 2.6)
\t\tWaitForMove(core, y_axis)
\t\tMove(core, y_axis, -1.8, 2.6)
\t\tWaitForMove(core, y_axis)
\tend
end

function script.Create()
\tSpin(ring1, y_axis, math.rad(42))
\tSpin(ring2, y_axis, math.rad(-72))
\tSpin(core, y_axis, math.rad(88))
\tStartThread(BobCrystal)
end

function script.Killed(recentDamage, maxHealth)
\tExplode(core, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\tExplode(ring1, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tExplode(ring2, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tExplode(base, SFX.SHATTER + SFX.NO_HEATCLOUD)
\treturn 0
end
""",
    "zzz_moba_drake": """local base = piece("base")
local tail = piece("tail")
local head = piece("head")
local flare = piece("flare")
local wingl = piece("wingl")
local wingr = piece("wingr")

local SIG_AIM = 2
local SIG_RESTORE = 4

local function WingFlapLoop()
\twhile true do
\t\tTurn(wingl, z_axis, math.rad(20), math.rad(34))
\t\tTurn(wingr, z_axis, math.rad(-20), math.rad(34))
\t\tTurn(wingl, x_axis, math.rad(-8), math.rad(16))
\t\tTurn(wingr, x_axis, math.rad(-8), math.rad(16))
\t\tMove(base, y_axis, 2.6, 4.0)
\t\tSleep(950)
\t\tTurn(wingl, z_axis, math.rad(-14), math.rad(34))
\t\tTurn(wingr, z_axis, math.rad(14), math.rad(34))
\t\tTurn(wingl, x_axis, math.rad(6), math.rad(16))
\t\tTurn(wingr, x_axis, math.rad(6), math.rad(16))
\t\tMove(base, y_axis, 0.0, 4.0)
\t\tSleep(950)
\tend
end

local function TailSwayLoop()
\twhile true do
\t\tTurn(tail, y_axis, math.rad(18), math.rad(20))
\t\tSleep(1300)
\t\tTurn(tail, y_axis, math.rad(-18), math.rad(20))
\t\tSleep(1300)
\tend
end

local function RestoreAfterDelay()
\tSignal(SIG_RESTORE)
\tSetSignalMask(SIG_RESTORE)
\tSleep(3200)
\tTurn(head, y_axis, 0, math.rad(70))
\tTurn(head, x_axis, 0, math.rad(60))
end

local function BreathRecoil()
\tMove(head, z_axis, 4.0, 32)
\tTurn(wingl, z_axis, math.rad(30), math.rad(95))
\tTurn(wingr, z_axis, math.rad(-30), math.rad(95))
\tSleep(180)
\tMove(head, z_axis, 0, 14)
end

function script.Create()
\tStartThread(WingFlapLoop)
\tStartThread(TailSwayLoop)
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
\tTurn(head, y_axis, heading, math.rad(160))
\tTurn(head, x_axis, -pitch * 0.6, math.rad(110))
\tWaitForTurn(head, y_axis)
\tStartThread(RestoreAfterDelay)
\treturn true
end

function script.FireWeapon1()
\tStartThread(BreathRecoil)
end

function script.Killed(recentDamage, maxHealth)
\tExplode(head, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\tExplode(wingl, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tExplode(wingr, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tExplode(tail, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tExplode(base, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\treturn 0
end
""",
    "zzz_moba_herald": """local base = piece("base")
local eye = piece("eye")
local flare = piece("flare")
local arml = piece("arml")
local armr = piece("armr")
local legl1 = piece("legl1")
local legl2 = piece("legl2")
local legl3 = piece("legl3")
local legr1 = piece("legr1")
local legr2 = piece("legr2")
local legr3 = piece("legr3")

local SIG_WALK = 2
local SIG_AIM = 4
local isMoving = false

local function EyePulseLoop()
\twhile true do
\t\tMove(eye, y_axis, 2.2, 3.0)
\t\tTurn(eye, z_axis, math.rad(6), math.rad(14))
\t\tSleep(900)
\t\tMove(eye, y_axis, -1.2, 3.0)
\t\tTurn(eye, z_axis, math.rad(-6), math.rad(14))
\t\tSleep(900)
\tend
end

local function WalkLoop()
\tSignal(SIG_WALK)
\tSetSignalMask(SIG_WALK)
\tlocal step = math.rad(18)
\tlocal lift = math.rad(12)
\tlocal spd = math.rad(120)
\twhile isMoving do
\t\tTurn(legl1, y_axis, step, spd)
\t\tTurn(legl1, z_axis, lift, spd)
\t\tTurn(legr2, y_axis, -step, spd)
\t\tTurn(legr2, z_axis, -lift, spd)
\t\tTurn(legl3, y_axis, step, spd)
\t\tTurn(legl3, z_axis, lift, spd)
\t\tTurn(legr1, y_axis, step, spd)
\t\tTurn(legr1, z_axis, 0, spd)
\t\tTurn(legl2, y_axis, -step, spd)
\t\tTurn(legl2, z_axis, 0, spd)
\t\tTurn(legr3, y_axis, step, spd)
\t\tTurn(legr3, z_axis, 0, spd)
\t\tSleep(220)
\t\tTurn(legl1, y_axis, -step, spd)
\t\tTurn(legl1, z_axis, 0, spd)
\t\tTurn(legr2, y_axis, step, spd)
\t\tTurn(legr2, z_axis, 0, spd)
\t\tTurn(legl3, y_axis, -step, spd)
\t\tTurn(legl3, z_axis, 0, spd)
\t\tTurn(legr1, y_axis, -step, spd)
\t\tTurn(legr1, z_axis, -lift, spd)
\t\tTurn(legl2, y_axis, step, spd)
\t\tTurn(legl2, z_axis, lift, spd)
\t\tTurn(legr3, y_axis, -step, spd)
\t\tTurn(legr3, z_axis, -lift, spd)
\t\tSleep(220)
\tend
end

local function SlamAnim()
\tTurn(arml, x_axis, math.rad(-32), math.rad(190))
\tTurn(armr, x_axis, math.rad(-32), math.rad(190))
\tSleep(140)
\tTurn(arml, x_axis, math.rad(28), math.rad(290))
\tTurn(armr, x_axis, math.rad(28), math.rad(290))
\tMove(base, z_axis, 4.5, 45)
\tSleep(160)
\tMove(base, z_axis, 0, 22)
\tTurn(arml, x_axis, 0, math.rad(110))
\tTurn(armr, x_axis, 0, math.rad(110))
end

function script.Create()
\tStartThread(EyePulseLoop)
end

function script.StartMoving()
\tisMoving = true
\tStartThread(WalkLoop)
end

function script.StopMoving()
\tisMoving = false
\tSignal(SIG_WALK)
\tlocal spd = math.rad(110)
\tfor _, leg in ipairs({legl1, legl2, legl3, legr1, legr2, legr3}) do
\t\tTurn(leg, y_axis, 0, spd)
\t\tTurn(leg, z_axis, 0, spd)
\tend
end

function script.AimFromWeapon1()
\treturn base
end

function script.QueryWeapon1()
\treturn flare
end

function script.AimWeapon1(heading, pitch)
\tSignal(SIG_AIM)
\tSetSignalMask(SIG_AIM)
\treturn true
end

function script.FireWeapon1()
\tStartThread(SlamAnim)
end

function script.Killed(recentDamage, maxHealth)
\tExplode(eye, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\tExplode(arml, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\tExplode(armr, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\tfor _, leg in ipairs({legl1, legl2, legl3, legr1, legr2, legr3}) do
\t\tExplode(leg, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tend
\tExplode(base, SFX.SHATTER + SFX.NO_HEATCLOUD)
\treturn 0
end
""",
    "zzz_moba_baron": """local base = piece("base")
local mid_body = piece("mid_body")
local upper_body = piece("upper_body")
local head_main = piece("head_main")
local flare_main = piece("flare_main")
local head_l = piece("head_l")
local flare_l = piece("flare_l")
local head_r = piece("head_r")
local flare_r = piece("flare_r")

local SIG_AIM1 = 2
local SIG_AIM2 = 4
local SIG_RESTORE = 8
local activeSideHead = 1

local function IdleWeaveLoop()
\twhile true do
\t\tTurn(mid_body, z_axis, math.rad(4), math.rad(6))
\t\tTurn(head_l, x_axis, math.rad(-10), math.rad(16))
\t\tTurn(head_r, x_axis, math.rad(8), math.rad(16))
\t\tSleep(1400)
\t\tTurn(mid_body, z_axis, math.rad(-4), math.rad(6))
\t\tTurn(head_l, x_axis, math.rad(8), math.rad(16))
\t\tTurn(head_r, x_axis, math.rad(-10), math.rad(16))
\t\tSleep(1400)
\tend
end

local function RestoreAfterDelay()
\tSignal(SIG_RESTORE)
\tSetSignalMask(SIG_RESTORE)
\tSleep(4500)
\tTurn(head_main, x_axis, 0, math.rad(50))
\tTurn(head_l, y_axis, 0, math.rad(60))
\tTurn(head_r, y_axis, 0, math.rad(60))
end

local function MainHeadLunge()
\tMove(head_main, z_axis, 6.0, 48)
\tSleep(160)
\tMove(head_main, z_axis, 0, 18)
end

local function SideHeadLunge(h)
\tMove(h, z_axis, 5.0, 42)
\tSleep(140)
\tMove(h, z_axis, 0, 16)
end

function script.Create()
\tStartThread(IdleWeaveLoop)
end

function script.AimFromWeapon1()
\treturn upper_body
end

function script.QueryWeapon1()
\treturn flare_main
end

function script.AimWeapon1(heading, pitch)
\tSignal(SIG_AIM1)
\tSetSignalMask(SIG_AIM1)
\tTurn(upper_body, y_axis, heading, math.rad(95))
\tTurn(head_main, x_axis, -pitch * 0.65, math.rad(80))
\tWaitForTurn(upper_body, y_axis)
\tStartThread(RestoreAfterDelay)
\treturn true
end

function script.FireWeapon1()
\tStartThread(MainHeadLunge)
end

function script.AimFromWeapon2()
\treturn upper_body
end

function script.QueryWeapon2()
\tif activeSideHead == 1 then
\t\treturn flare_l
\telse
\t\treturn flare_r
\tend
end

function script.AimWeapon2(heading, pitch)
\tSignal(SIG_AIM2)
\tSetSignalMask(SIG_AIM2)
\tlocal yaw = math.max(math.rad(-42), math.min(math.rad(42), heading * 0.35))
\tTurn(head_l, y_axis, yaw, math.rad(100))
\tTurn(head_r, y_axis, yaw, math.rad(100))
\tStartThread(RestoreAfterDelay)
\treturn true
end

function script.FireWeapon2()
\tlocal h = (activeSideHead == 1) and head_l or head_r
\tStartThread(SideHeadLunge, h)
\tactiveSideHead = 3 - activeSideHead
end

function script.Killed(recentDamage, maxHealth)
\tExplode(head_main, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\tExplode(head_l, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\tExplode(head_r, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\tExplode(upper_body, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\tExplode(mid_body, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tExplode(base, SFX.SHATTER + SFX.NO_HEATCLOUD)
\treturn 0
end
""",
}


# ---------------------------------------------------------------------------
# Asset Specs & Showcase Build Pipeline
# ---------------------------------------------------------------------------

EPIC_SPECS: List[Dict[str, Any]] = [
    {
        "unit_id": "zzz_moba_baron",
        "title": "Baron Nashor",
        "subtitle": "Colossal Raid Boss  |  18,500 HP  |  h=230",
        "badge": "BOSS",
        "scale": 2.55,
        "builder": build_baron,
        "tex_cfg": {
            "style": "void",
            "use_teamcolor": False,
            "primary_rgb": (54, 24, 92),
            "secondary_rgb": (38, 128, 88),
            "glow_rgb": (108, 255, 84),
            "metal_rgb": (146, 134, 162),
        },
        "icon_accent_rgb": (118, 255, 92),
        "card_yaw": -22.0,
        "card_pitch": 15.0,
        "dual_team": False,
    },
    {
        "unit_id": "zzz_moba_drake",
        "title": "Elemental Drake",
        "subtitle": "Giant Winged Dragon  |  7,500 HP  |  h=145",
        "badge": "DRAKE",
        "scale": 2.90,
        "builder": build_drake,
        "tex_cfg": {
            "style": "scales",
            "use_teamcolor": False,
            "primary_rgb": (168, 52, 24),
            "secondary_rgb": (232, 134, 34),
            "glow_rgb": (255, 198, 42),
            "metal_rgb": (64, 38, 30),
        },
        "icon_accent_rgb": (255, 148, 28),
        "card_yaw": -14.0,
        "card_pitch": 17.0,
        "dual_team": False,
    },
    {
        "unit_id": "zzz_moba_herald",
        "title": "Rift Herald",
        "subtitle": "Giant Void Boss  |  9,000 HP  |  h=103",
        "badge": "VOID",
        "scale": 2.45,
        "builder": build_herald,
        "tex_cfg": {
            "style": "void",
            "use_teamcolor": False,
            "primary_rgb": (48, 26, 78),
            "secondary_rgb": (124, 48, 182),
            "glow_rgb": (244, 68, 255),
            "metal_rgb": (36, 26, 48),
        },
        "icon_accent_rgb": (236, 68, 255),
        "card_yaw": -34.0,
        "card_pitch": 30.0,
        "dual_team": False,
    },
    {
        "unit_id": "zzz_moba_scuttle",
        "title": "Rift Scuttler",
        "subtitle": "Gaia River Crab  |  1,200 HP  |  h=30",
        "badge": "RIVER",
        "scale": 2.00,
        "builder": build_scuttle,
        "tex_cfg": {
            "style": "chitin",
            "use_teamcolor": False,
            "primary_rgb": (24, 148, 134),
            "secondary_rgb": (68, 206, 178),
            "glow_rgb": (65, 255, 225),
            "metal_rgb": (56, 82, 86),
        },
        "icon_accent_rgb": (55, 248, 220),
        "card_yaw": -34.0,
        "card_pitch": 25.0,
        "dual_team": False,
    },
    {
        "unit_id": "zzz_moba_scuttle_shrine",
        "title": "Speed & Vision Shrine",
        "subtitle": "Team Beacon  |  Blue / Red  |  Sight 720",
        "badge": "VISION",
        "scale": 1.50,
        "builder": build_scuttle_shrine,
        "tex_cfg": {
            "style": "hextech",
            "use_teamcolor": True,
            "primary_rgb": (44, 56, 74),
            "secondary_rgb": (224, 184, 78),
            "glow_rgb": (80, 235, 255),
            "metal_rgb": (92, 108, 126),
        },
        "icon_accent_rgb": (70, 210, 255),
        "card_yaw": -35.0,
        "card_pitch": 28.0,
        "dual_team": True,
    },
]


def _verify_bundle(bundle: Dict[str, Any], use_teamcolor: bool) -> Dict[str, Any]:
    unit_id = bundle["unit_id"]
    t1 = np.array(Image.open(bundle["tex1"]).convert("RGBA"))
    t2 = np.array(Image.open(bundle["tex2"]).convert("RGBA"))
    if t1.shape != (512, 512, 4) or t2.shape != (512, 512, 4):
        raise ValueError(f"{unit_id}: expected 512x512 RGBA textures")
    if use_teamcolor:
        if int(t1[:, :, 3].max()) < 200 or int(t1[:, :, 3].min()) != 0:
            raise ValueError(f"{unit_id}: teamcolor tex1 alpha invalid [{t1[:,:,3].min()}..{t1[:,:,3].max()}]")
    else:
        if int(t1[:, :, 3].max()) != 0:
            raise ValueError(f"{unit_id}: Gaia mob tex1 must have alpha=0 everywhere, got max={t1[:,:,3].max()}")
    if int(t2[:, :, 3].min()) != 255 or int(t2[:, :, 2].max()) != 0:
        raise ValueError(f"{unit_id}: tex2 B/A channel violation")

    dds_bytes = Path(bundle["dds"]).read_bytes()
    expected_len = 128 + 128 * 128 * 4
    if len(dds_bytes) != expected_len:
        raise ValueError(f"{unit_id}: DDS length {len(dds_bytes)} != {expected_len}")
    hdr = struct.unpack_from("<4s7I11I8I5I", dds_bytes, 0)
    if hdr[0] != b"DDS " or hdr[1] != 124 or hdr[3] != 128 or hdr[4] != 128:
        raise ValueError(f"{unit_id}: invalid DDS header")

    lus_text = Path(bundle["lus"]).read_text(encoding="utf-8")
    referenced = set(re.findall(r'piece\("([^"]+)"\)', lus_text))
    s3o_pieces = set(bundle["validation"]["pieces"].keys())
    missing = referenced - s3o_pieces
    if missing:
        raise ValueError(f"{unit_id}: LUS references missing S3O pieces: {sorted(missing)}")

    return {
        "tex1_alpha": (int(t1[:, :, 3].min()), int(t1[:, :, 3].max())),
        "tex2_r_max": int(t2[:, :, 0].max()),
        "tex2_g_max": int(t2[:, :, 1].max()),
        "dds_bytes": len(dds_bytes),
        "lus_pieces_ok": len(referenced),
    }


def build_all(pack_dir: Path = DEFAULT_PACK_DIR, preview_out: Optional[Path] = None) -> List[dict]:
    """Generate and validate all 5 River & Epic Boss units, optionally rendering showcase_epics.png."""
    pack_dir = Path(pack_dir)
    results: List[dict] = []
    cards: List[Image.Image] = []

    for spec in EPIC_SPECS:
        uid = spec["unit_id"]
        scale = float(spec.get("scale", 1.0))
        root, rad, h, mid = spec["builder"]()
        if abs(scale - 1.0) > 1e-6:
            root.scale_uniform(scale)
            rad = rad * scale
            h = h * scale
            mid = (mid[0] * scale, mid[1] * scale, mid[2] * scale)
        bundle = write_unit_bundle(
            pack_dir=pack_dir,
            unit_id=uid,
            root=root,
            radius=rad,
            height=h,
            mid=mid,
            tex_cfg=spec["tex_cfg"],
            unitdef_lua=UNITDEFS[uid],
            lus_lua=LUS_SCRIPTS[uid],
            icon_accent_rgb=spec["icon_accent_rgb"],
            badge=spec["badge"],
        )
        checks = _verify_bundle(bundle, spec["tex_cfg"]["use_teamcolor"])
        bundle["checks"] = checks
        results.append(bundle)

        if preview_out is not None:
            info = bundle["validation"]
            sub = f"{spec['subtitle']}  ({info['triangles']} tris)"
            card = render_model_card(
                root=root,
                tex1_path=bundle["tex1"],
                tex2_path=bundle["tex2"],
                accent_rgb=spec["icon_accent_rgb"],
                title=spec["title"],
                subtitle=sub,
                size=(440, 440),
                yaw_deg=spec["card_yaw"],
                pitch_deg=spec["card_pitch"],
                dual_team=spec["dual_team"],
            )
            cards.append(card)

    if preview_out is not None and cards:
        render_showcase_sheet(
            cards=cards,
            out_path=Path(preview_out),
            title="SUMMONER'S RIFT  //  RIVER & EPIC BOSSES",
            subtitle="Gaia fantasy bosses (teamcolor off) + team-owned Speed & Vision Shrine (Blue / Red)  |  Binary S3O + 512px RGBA + 128px DDS",
            cols=3,
        )

    return results


if __name__ == "__main__":
    built = build_all(DEFAULT_PACK_DIR, DEFAULT_PREVIEW_OUT)
    print(f"Built {len(built)} River & Epic Boss units under {DEFAULT_PACK_DIR}:")
    for b in built:
        info = b["validation"]
        chk = b["checks"]
        print(
            f"  [{b['unit_id']}] {info['summary']} | "
            f"tex1_A={chk['tex1_alpha']} tex2_Rmax={chk['tex2_r_max']} Gmax={chk['tex2_g_max']} | "
            f"dds={chk['dds_bytes']} B | lus_pieces={chk['lus_pieces_ok']}"
        )
    print(f"Showcase sheet: {DEFAULT_PREVIEW_OUT}")
