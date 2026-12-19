#!/usr/bin/env python3
"""
Summoner's Rift MOBA Structure Asset Builder for Within Reason (BAR / RecoilEngine).

Generates all 7 iconic lane & base structures under `mutators/moba-rift/`:
  1. `zzz_moba_nexus`        - Nexus (6x6)
  2. `zzz_moba_fountain`     - Nexus Obelisk / Fountain (5x5)
  3. `zzz_moba_inhibitor`    - Inhibitor (4x4)
  4. `zzz_moba_turret_t1`    - Outer Turret, Tier 1 (4x4)
  5. `zzz_moba_turret_t2`    - Inner Turret, Tier 2 (4x4)
  6. `zzz_moba_turret_t3`    - Inhibitor Turret, Tier 3 (4x4)
  7. `zzz_moba_turret_nexus` - Nexus Turret (4x4)

Every structure uses `use_teamcolor=True` so Blue Side renders Hextech Blue + marble/gold
trim and Red Side renders Crimson Red + obsidian/gold trim seamlessly in-game.

Usage:
  python3 scripts/moba_assets/build_structures.py
"""

from __future__ import annotations

import math
import sys
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Sequence, Tuple

ROOT_DIR = Path(__file__).resolve().parent.parent.parent
DEFAULT_PACK_DIR = ROOT_DIR / "mutators" / "moba-rift"
DEFAULT_PREVIEW_OUT = Path(
    ROOT_DIR / "tmp_moba_previews" / "showcase_structures.png"
)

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
        _v_dot,
        _v_norm,
        _v_scale,
        _v_sub,
        render_model_card,
        render_showcase_sheet,
        write_unit_bundle,
    )
except ImportError:
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from s3o_lib import (  # type: ignore[no-redef]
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
        _v_dot,
        _v_norm,
        _v_scale,
        _v_sub,
        render_model_card,
        render_showcase_sheet,
        write_unit_bundle,
    )


# ---------------------------------------------------------------------------
# Architectural Geometry Helpers
# ---------------------------------------------------------------------------

def _yaw_tf(deg: float) -> Callable[[Vec3], Vec3]:
    rad = math.radians(deg)
    return lambda p, r=rad: _rot_y(p, r)


def _add_swept_radial_arch(
    piece: PieceMesh,
    angle_deg: float,
    waypoints: Sequence[Tuple[float, float, float, float]],
    uv_outer: UVRect = UV_TEAM,
    uv_side: UVRect = UV_PRIMARY,
    uv_inner: UVRect = UV_GLOW,
    uv_cap: UVRect = UV_METAL,
) -> None:
    """
    Sweep a watertight rectangular beam along a curved path in a radial vertical plane.

    Each waypoint is `(r, y, half_width, half_thickness)`.
    Because the horizontal tangent vector stays constant across every station, adjacent
    segments share exact corners with zero cracks or z-fighting.
    """
    if len(waypoints) < 2:
        raise ValueError("Arch requires at least 2 waypoints")
    ang = math.radians(angle_deg)
    ca, sa = math.cos(ang), math.sin(ang)
    rad_dir = (ca, 0.0, sa)
    tang_dir = (-sa, 0.0, ca)
    up_dir = (0.0, 1.0, 0.0)

    stations: List[Tuple[Vec3, List[Vec3]]] = []
    n_pts = len(waypoints)
    for i, (r, y, hw, ht) in enumerate(waypoints):
        r0, y0 = waypoints[max(0, i - 1)][:2]
        r1, y1 = waypoints[min(n_pts - 1, i + 1)][:2]
        dr = r1 - r0
        dy = y1 - y0
        dlen = math.hypot(dr, dy)
        if dlen < 1e-6:
            nr, ny = 1.0, 0.0
        else:
            nr, ny = dy / dlen, -dr / dlen
        n_vec = _v_add(_v_scale(rad_dir, nr), _v_scale(up_dir, ny))
        c = (r * ca, y, r * sa)
        # 0: inner-left, 1: inner-right, 2: outer-right, 3: outer-left
        corners = [
            _v_add(_v_add(c, _v_scale(tang_dir, -hw)), _v_scale(n_vec, -ht)),
            _v_add(_v_add(c, _v_scale(tang_dir, hw)), _v_scale(n_vec, -ht)),
            _v_add(_v_add(c, _v_scale(tang_dir, hw)), _v_scale(n_vec, ht)),
            _v_add(_v_add(c, _v_scale(tang_dir, -hw)), _v_scale(n_vec, ht)),
        ]
        stations.append((c, corners))

    for i in range(n_pts - 1):
        c0, a = stations[i]
        c1, b = stations[i + 1]
        seg_c = _v_scale(_v_add(c0, c1), 0.5)
        for q0, q1, q2, q3, uvr in [
            (a[0], a[1], b[1], b[0], uv_inner),
            (a[1], a[2], b[2], b[1], uv_side),
            (a[2], a[3], b[3], b[2], uv_outer),
            (a[3], a[0], b[0], b[3], uv_side),
        ]:
            fc = _v_scale(_v_add(_v_add(q0, q1), _v_add(q2, q3)), 0.25)
            piece.add_quad(q0, q1, q2, q3, uvr, _v_sub(fc, seg_c))

    # Start cap
    c0, a0 = stations[0]
    c1, _ = stations[1]
    start_hint = _v_sub(c0, c1)
    piece.add_quad(a0[0], a0[3], a0[2], a0[1], uv_cap, start_hint)

    # End cap
    ce, ae = stations[-1]
    cp, _ = stations[-2]
    end_hint = _v_sub(ce, cp)
    piece.add_quad(ae[0], ae[1], ae[2], ae[3], uv_cap, end_hint)


def _add_bipyramid(
    piece: PieceMesh,
    sides: int,
    radius: float,
    h_top: float,
    h_bot: float,
    center: Vec3 = (0.0, 0.0, 0.0),
    uv_rect: UVRect = UV_GLOW,
    phase: float = 0.0,
    transform: Optional[Callable[[Vec3], Vec3]] = None,
) -> None:
    """Add a closed faceted N-sided crystal bipyramid without internal cap triangles."""
    sides = max(3, int(sides))
    top = (center[0], center[1] + h_top, center[2])
    bot = (center[0], center[1] - h_bot, center[2])
    eq: List[Vec3] = []
    for i in range(sides):
        ang = phase + (2.0 * math.pi * i) / sides
        p = (center[0] + radius * math.cos(ang), center[1], center[2] + radius * math.sin(ang))
        eq.append(transform(p) if transform is not None else p)
    if transform is not None:
        top = transform(top)
        bot = transform(bot)
    c_world = transform(center) if transform is not None else center

    u0, v0, u1, v1 = uv_rect
    uc = 0.5 * (u0 + u1)
    for i in range(sides):
        j = (i + 1) % sides
        ua = u0 + (u1 - u0) * (i / sides)
        ub = u0 + (u1 - u0) * ((i + 1) / sides)
        fc_t = _v_scale(_v_add(_v_add(eq[i], eq[j]), top), 1.0 / 3.0)
        piece.add_tri(eq[i], eq[j], top, (ua, v1), (ub, v1), (uc, v0), _v_sub(fc_t, c_world))
        fc_b = _v_scale(_v_add(_v_add(eq[j], eq[i]), bot), 1.0 / 3.0)
        piece.add_tri(eq[j], eq[i], bot, (ub, v1), (ua, v1), (uc, v0), _v_sub(fc_b, c_world))


def _add_crenellated_ring(
    piece: PieceMesh,
    count: int,
    radius: float,
    y_bot: float,
    y_top: float,
    width: float,
    depth: float,
    uv_side: UVRect = UV_PRIMARY,
    uv_top: UVRect = UV_TEAM,
    uv_front: UVRect = UV_METAL,
    phase_deg: float = 0.0,
    flare_out: float = 0.8,
) -> None:
    """Place N evenly spaced radial armored parapet merlons around the Y axis."""
    for i in range(count):
        ang = phase_deg + (360.0 * i) / count
        tf = _yaw_tf(ang)
        hw = width * 0.5
        piece.add_tapered_box(
            -hw, hw, radius - depth * 0.5, radius + depth * 0.5, y_bot,
            -hw * 0.86, hw * 0.86, radius - depth * 0.42 + flare_out, radius + depth * 0.46 + flare_out, y_top,
            uv_side=uv_side, uv_top=uv_top, uv_front=uv_front, transform=tf,
        )


def _add_crystal_band_collar(
    piece: PieceMesh,
    y_bot: float,
    y_top: float,
    r_main: float,
    r_glow: float,
    sides: int = 8,
    phase: float = math.pi / 8.0,
) -> None:
    """Add a compact stepped metallic collar sandwiching a glowing arcane seam."""
    ym1 = y_bot + (y_top - y_bot) * 0.34
    ym2 = y_bot + (y_top - y_bot) * 0.66
    piece.add_prism(sides, r_main, r_main * 1.03, y_bot, ym1, uv_side=UV_METAL, uv_cap=UV_METAL, phase=phase)
    piece.add_prism(sides, r_glow, r_glow, ym1, ym2, uv_side=UV_GLOW, uv_cap=UV_GLOW, phase=phase)
    piece.add_prism(sides, r_main * 1.03, r_main * 0.96, ym2, y_top, uv_side=UV_METAL, uv_cap=UV_TEAM, phase=phase)


# ---------------------------------------------------------------------------
# 1. Nexus (zzz_moba_nexus) — Footprint 6x6, radius ~46, height ~66
# ---------------------------------------------------------------------------

def build_nexus() -> Tuple[PieceMesh, float, float, Vec3]:
    """Grand octagonal marble plaza, 4 gilded buttress arches, dual halo rings, floating crystal."""
    base = PieceMesh("base", (0.0, 0.0, 0.0))
    oct_phase = math.pi / 8.0

    # Terraced octagonal stone/marble plaza pedestal
    base.add_prism(8, 45.0, 42.5, 0.0, 4.5, uv_side=UV_PRIMARY, uv_cap=UV_PRIMARY, phase=oct_phase)
    # Glowing recessed energy channel between steps 1 and 2
    base.add_prism(8, 39.2, 39.2, 4.5, 5.6, uv_side=UV_GLOW, uv_cap=UV_GLOW, phase=oct_phase)
    # Mid terrace
    base.add_prism(8, 37.5, 33.5, 5.5, 9.5, uv_side=UV_PRIMARY, uv_cap=UV_TEAM, phase=oct_phase)
    # Upper sanctum dais
    base.add_prism(8, 27.5, 22.8, 9.5, 13.5, uv_side=UV_TEAM, uv_cap=UV_PRIMARY, phase=oct_phase)
    # Central bronze crystal cradle bowl & luminous emitter pool
    base.add_prism(8, 16.5, 13.2, 13.5, 16.6, uv_side=UV_METAL, uv_cap=UV_METAL, phase=oct_phase)
    base.add_prism(12, 11.2, 10.6, 16.4, 17.6, uv_side=UV_GLOW, uv_cap=UV_GLOW)
    # Low perimeter bevel ring at plaza lip
    base.add_ring(8, major_r=41.0, minor_rx=3.2, minor_ry=1.6, center=(0.0, 4.5, 0.0), uv_outer=UV_METAL, uv_inner=UV_GLOW, uv_cap=UV_METAL)

    # 4 cardinal lane-approach stairways with glowing side rails
    for k in range(4):
        tf = _yaw_tf(90.0 * k)
        for step in range(3):
            z0 = 26.0 + step * 5.2
            z1 = z0 + 6.4
            yt = 11.0 - step * 3.0
            base.add_box(-7.5, 7.5, 0.0, yt, z0, z1, uv_side=UV_PRIMARY, uv_top=UV_PRIMARY, uv_front=UV_TEAM, transform=tf)
        for sx in (-1.0, 1.0):
            x0, x1 = (7.2, 9.4) if sx > 0 else (-9.4, -7.2)
            base.add_tapered_box(x0, x1, 24.0, 45.2, 0.0, x0, x1, 23.0, 39.5, 8.2, uv_side=UV_METAL, uv_top=UV_TEAM, uv_front=UV_METAL, transform=tf)
            rx0, rx1 = (7.8, 8.8) if sx > 0 else (-8.8, -7.8)
            base.add_tapered_box(rx0, rx1, 25.0, 43.0, 3.0, rx0, rx1, 24.0, 38.5, 8.8, uv_side=UV_GLOW, uv_top=UV_GLOW, uv_front=UV_GLOW, transform=tf)

    # 4 gilded corner buttress arches curving majestically inward over the crystal
    # Kept radially >= 30.8 through y=24..46 so outer halo ring (r <= 29.2) clears cleanly!
    arch_waypoints = [
        (39.8, 12.0, 4.4, 3.6),
        (41.2, 21.0, 4.0, 3.2),
        (39.2, 30.0, 3.6, 2.8),
        (35.8, 38.5, 3.2, 2.5),
        (30.4, 46.2, 2.8, 2.2),
        (22.8, 52.8, 2.3, 1.8),
        (14.0, 57.6, 1.7, 1.3),
        (9.2, 59.5, 1.1, 0.9),
    ]
    for k in range(4):
        ang = 45.0 + 90.0 * k
        tf = _yaw_tf(ang)
        # Heavy corner anchor pier
        base.add_tapered_box(
            -5.8, 5.8, 33.0, 46.2, 0.0,
            -4.6, 4.6, 33.8, 43.5, 14.5,
            uv_side=UV_PRIMARY, uv_top=UV_METAL, uv_front=UV_TEAM, transform=tf,
        )
        # Flanking buttress shoulder cheek fins
        base.add_tapered_box(
            -6.8, 6.8, 38.5, 45.0, 0.0,
            -5.2, 5.2, 37.5, 42.0, 10.5,
            uv_side=UV_METAL, uv_top=UV_TEAM, uv_front=UV_PRIMARY, transform=tf,
        )
        # Pier finial spire outside the arch curve
        ang_r = math.radians(ang)
        px, pz = 42.6 * math.cos(ang_r), 42.6 * math.sin(ang_r)
        base.add_cone(4, 3.0, 13.5, 25.0, center=(px, 0.0, pz), uv_side=UV_METAL, uv_cap=UV_TEAM, phase=ang_r)
        base.add_octahedron(1.9, 2.8, center=(px, 26.2, pz), uv_rect=UV_GLOW)

        # Sweeping gilded buttress arch curving inward
        _add_swept_radial_arch(
            base,
            angle_deg=ang,
            waypoints=arch_waypoints,
            uv_outer=UV_TEAM,
            uv_side=UV_PRIMARY,
            uv_inner=UV_GLOW,
            uv_cap=UV_METAL,
        )
        # Thin dark-metal dorsal crest blade tucked flush along arch spine
        _add_swept_radial_arch(
            base,
            angle_deg=ang,
            waypoints=[
                (43.2, 12.6, 1.15, 1.25),
                (44.1, 21.2, 1.05, 1.15),
                (41.8, 30.2, 0.95, 1.05),
                (38.1, 39.0, 0.85, 0.95),
                (32.5, 47.0, 0.75, 0.85),
                (24.6, 53.8, 0.65, 0.72),
                (16.2, 58.2, 0.50, 0.55),
            ],
            uv_outer=UV_METAL,
            uv_side=UV_METAL,
            uv_inner=UV_METAL,
            uv_cap=UV_METAL,
        )

    # Rotating outer halo ring (child of base at y=34)
    ring_outer = PieceMesh("ring_outer", (0.0, 34.0, 0.0))
    tilt_out = lambda p: _rot_x(p, math.radians(16.0))
    ring_outer.add_ring(
        16, major_r=26.2, minor_rx=3.0, minor_ry=2.4,
        uv_outer=UV_TEAM, uv_inner=UV_GLOW, uv_cap=UV_METAL,
        transform=tilt_out,
    )
    for k in range(4):
        ang_r = math.radians(90.0 * k)
        cx, cz = 26.2 * math.cos(ang_r), 26.2 * math.sin(ang_r)
        ring_outer.add_octahedron(2.5, 3.0, center=(cx, 0.0, cz), uv_rect=UV_GLOW, transform=tilt_out)
        ring_outer.add_box(
            -2.4, 2.4, -2.0, 2.0, 23.6, 28.8,
            uv_side=UV_METAL, uv_top=UV_TEAM, transform=lambda p, a=ang_r: tilt_out(_rot_y(p, a)),
        )

    # Counter-rotating inner gyro ring (child of base at y=37)
    ring_inner = PieceMesh("ring_inner", (0.0, 37.0, 0.0))
    tilt_in = lambda p: _rot_z(p, math.radians(-24.0))
    ring_inner.add_ring(
        16, major_r=19.2, minor_rx=2.3, minor_ry=2.0,
        uv_outer=UV_METAL, uv_inner=UV_GLOW, uv_cap=UV_TEAM,
        transform=tilt_in,
    )
    for k in range(4):
        ang_r = math.radians(45.0 + 90.0 * k)
        p0 = tilt_in((18.2 * math.cos(ang_r), 0.0, 18.2 * math.sin(ang_r)))
        p1 = tilt_in((13.4 * math.cos(ang_r), 0.0, 13.4 * math.sin(ang_r)))
        ring_inner.add_blade(p0, p1, width=2.8, thickness=1.4, normal_hint=(0.0, 1.0, 0.0), uv_rect=UV_TEAM)

    # Massive hovering multi-faceted crystalline core (child of base at y=39)
    crystal = PieceMesh("crystal", (0.0, 39.0, 0.0))
    _add_bipyramid(crystal, 6, radius=10.6, h_top=19.5, h_bot=16.5, uv_rect=UV_GLOW, phase=0.0)
    # Overlapping rotated secondary crystal facets for prismatic silhouette richness
    _add_bipyramid(crystal, 4, radius=8.6, h_top=15.0, h_bot=13.5, uv_rect=UV_GLOW, phase=math.pi / 4.0)
    # Equatorial bronze diamond clasp
    crystal.add_ring(6, major_r=10.2, minor_rx=1.5, minor_ry=1.6, center=(0.0, 0.0, 0.0), uv_outer=UV_METAL, uv_inner=UV_GLOW, uv_cap=UV_TEAM)
    # 4 orbiting mini crystal shards rotating with core
    for k in range(4):
        ang_r = math.radians(90.0 * k)
        sx, sz = 12.6 * math.cos(ang_r), 12.6 * math.sin(ang_r)
        sy = 4.2 if (k % 2 == 0) else -3.8
        crystal.add_octahedron(2.0, 4.4, center=(sx, sy, sz), uv_rect=UV_GLOW)
    # Floating apex zenith diamond reaching ~66 height
    crystal.add_octahedron(2.8, 4.2, center=(0.0, 22.8, 0.0), uv_rect=UV_GLOW)

    base.children = [ring_outer, ring_inner, crystal]
    return base, 46.0, 66.0, (0.0, 33.0, 0.0)


# ---------------------------------------------------------------------------
# 2. Nexus Obelisk / Fountain (zzz_moba_fountain) — Footprint 5x5, r~40, h~84
# ---------------------------------------------------------------------------

def build_fountain() -> Tuple[PieceMesh, float, float, Vec3]:
    """Circular rune-inscribed fountain dais, tall fluted obelisk, crown ring, blazing orb."""
    base = PieceMesh("base", (0.0, 0.0, 0.0))

    # Circular rune-inscribed fountain basin dais
    base.add_prism(16, 39.5, 37.8, 0.0, 3.6, uv_side=UV_PRIMARY, uv_cap=UV_PRIMARY)
    # Luminous fountain water/mana moat ring inside rim
    base.add_ring(16, major_r=31.0, minor_rx=11.0, minor_ry=1.6, center=(0.0, 3.8, 0.0), uv_outer=UV_GLOW, uv_inner=UV_GLOW, uv_cap=UV_GLOW)
    # Raised outer stone rim coping
    base.add_ring(16, major_r=36.8, minor_rx=3.8, minor_ry=3.2, center=(0.0, 4.6, 0.0), uv_outer=UV_PRIMARY, uv_inner=UV_TEAM, uv_cap=UV_METAL)

    # 8 perimeter bollards (4 cardinal taller brazier pylons)
    for k in range(8):
        ang = 45.0 * k
        ang_r = math.radians(ang)
        bx, bz = 36.8 * math.cos(ang_r), 36.8 * math.sin(ang_r)
        if k % 2 == 0:
            base.add_prism(6, 3.2, 2.2, 4.0, 12.2, center=(bx, 0.0, bz), uv_side=UV_PRIMARY, uv_cap=UV_METAL, phase=ang_r)
            base.add_octahedron(2.0, 3.0, center=(bx, 15.2, bz), uv_rect=UV_GLOW)
        else:
            base.add_prism(6, 2.4, 1.9, 4.0, 8.2, center=(bx, 0.0, bz), uv_side=UV_TEAM, uv_cap=UV_METAL, phase=ang_r)

    # Inner stepped altar plinth
    base.add_prism(12, 24.5, 21.0, 3.4, 7.6, uv_side=UV_PRIMARY, uv_cap=UV_TEAM)
    base.add_prism(12, 18.8, 15.6, 7.6, 11.4, uv_side=UV_METAL, uv_cap=UV_PRIMARY)
    _add_crystal_band_collar(base, 11.4, 14.2, r_main=14.6, r_glow=13.9, sides=8, phase=math.pi / 8.0)

    # Tall regal tapered octagonal obelisk shaft
    base.add_prism(8, 12.4, 6.2, 14.0, 61.0, uv_side=UV_PRIMARY, uv_cap=UV_METAL, phase=math.pi / 8.0)
    # Two ornate collar bands framing the vertical rhythm
    _add_crystal_band_collar(base, 27.5, 31.0, r_main=11.6, r_glow=10.8, sides=8, phase=math.pi / 8.0)
    _add_crystal_band_collar(base, 45.0, 48.2, r_main=9.6, r_glow=8.9, sides=8, phase=math.pi / 8.0)

    # 4 glowing vertical rune slits along cardinal shaft faces
    for k in range(4):
        tf = _yaw_tf(90.0 * k)
        base.add_tapered_box(
            -1.4, 1.4, 10.6, 12.5, 14.2,
            -0.9, 0.9, 5.4, 6.8, 59.5,
            uv_side=UV_GLOW, uv_top=UV_GLOW, uv_front=UV_GLOW, transform=tf,
        )

    # 4 monumental fluted pillar ribs sweeping up the obelisk corners with spear finials
    for k in range(4):
        ang = 45.0 + 90.0 * k
        tf = _yaw_tf(ang)
        # Flared pedestal buttress foot anchored onto inner dais
        base.add_tapered_box(
            -3.6, 3.6, 11.5, 24.5, 3.4,
            -2.8, 2.8, 10.5, 16.5, 18.0,
            uv_side=UV_PRIMARY, uv_top=UV_METAL, uv_front=UV_TEAM, transform=tf,
        )
        # Tall fluted rib column hugging shaft
        base.add_tapered_box(
            -2.4, 2.4, 8.8, 15.6, 16.5,
            -1.6, 1.6, 5.5, 10.6, 56.5,
            uv_side=UV_METAL, uv_top=UV_TEAM, uv_front=UV_TEAM, transform=tf,
        )
        # Upper flaring blade finial crowning each rib
        ang_r = math.radians(ang)
        p0 = (8.6 * math.cos(ang_r), 55.0, 8.6 * math.sin(ang_r))
        p1 = (11.2 * math.cos(ang_r), 65.8, 11.2 * math.sin(ang_r))
        base.add_blade(p0, p1, width=3.8, thickness=1.8, normal_hint=(-math.sin(ang_r), 0.0, math.cos(ang_r)), uv_rect=UV_TEAM)

    # Floating levitating crown ring (child of base at y=64)
    crown = PieceMesh("crown", (0.0, 64.0, 0.0))
    crown.add_ring(
        16, major_r=14.6, minor_rx=2.5, minor_ry=2.6,
        uv_outer=UV_TEAM, uv_inner=UV_GLOW, uv_cap=UV_METAL,
    )
    for k in range(8):
        ang_r = math.radians(45.0 * k)
        cx, cz = 14.6 * math.cos(ang_r), 14.6 * math.sin(ang_r)
        tall = (k % 2 == 0)
        spire_h = 8.0 if tall else 4.6
        crown.add_cone(
            4, 1.8 if tall else 1.3, 1.2, 1.2 + spire_h,
            center=(cx, 0.0, cz), uv_side=UV_METAL if tall else UV_TEAM, uv_cap=UV_METAL, phase=ang_r,
        )
        if tall:
            crown.add_octahedron(1.1, 1.8, center=(cx, 1.6 + spire_h, cz), uv_rect=UV_GLOW)

    # Blazing celestial orb (child of base at y=75) with omni-directional apex flare
    orb = PieceMesh("orb", (0.0, 75.0, 0.0))
    orb.add_ellipsoid(6.2, 6.2, 6.2, lat_segs=6, lon_segs=10, uv_rect=UV_GLOW)
    orb.add_ring(
        12, major_r=8.8, minor_rx=1.2, minor_ry=1.3,
        uv_outer=UV_METAL, uv_inner=UV_GLOW, uv_cap=UV_TEAM,
        transform=lambda p: _rot_x(p, math.radians(32.0)),
    )
    orb.add_ring(
        12, major_r=8.8, minor_rx=1.2, minor_ry=1.3,
        uv_outer=UV_TEAM, uv_inner=UV_GLOW, uv_cap=UV_METAL,
        transform=lambda p: _rot_z(p, math.radians(-32.0)),
    )
    # Radiant zenith finial reaching y = 84.0
    orb.add_octahedron(2.3, 3.8, center=(0.0, 5.2, 0.0), uv_rect=UV_GLOW)

    flare = PieceMesh("flare", (0.0, 0.0, 0.0))
    orb.children = [flare]

    base.children = [crown, orb]
    return base, 40.0, 84.0, (0.0, 42.0, 0.0)


# ---------------------------------------------------------------------------
# 3. Inhibitor (zzz_moba_inhibitor) — Footprint 4x4, radius ~32, height ~40
# ---------------------------------------------------------------------------

def build_inhibitor() -> Tuple[PieceMesh, float, float, Vec3]:
    """Hexagonal temple base, front lane exit ramp (+Z), 3 curving cradle claws, domed crystal."""
    base = PieceMesh("base", (0.0, 0.0, 0.0))
    hex_phase = math.pi / 6.0  # Flat edge faces +Z

    # Hexagonal armored temple base
    base.add_prism(6, 30.2, 27.6, 0.0, 4.4, uv_side=UV_PRIMARY, uv_cap=UV_PRIMARY, phase=hex_phase)
    base.add_prism(6, 25.0, 21.8, 4.4, 8.6, uv_side=UV_TEAM, uv_cap=UV_PRIMARY, phase=hex_phase)
    # Recessed glowing energy well ring & bronze socket collar
    base.add_prism(12, 16.4, 14.0, 8.6, 11.2, uv_side=UV_METAL, uv_cap=UV_METAL)
    base.add_ring(12, major_r=15.0, minor_rx=2.4, minor_ry=1.6, center=(0.0, 10.6, 0.0), uv_outer=UV_METAL, uv_inner=UV_GLOW, uv_cap=UV_GLOW)
    base.add_prism(12, 12.6, 12.0, 10.4, 11.8, uv_side=UV_GLOW, uv_cap=UV_GLOW)

    # 6 corner beveled armor bumpers anchoring the hexagonal temple
    for k in range(6):
        tf = _yaw_tf(30.0 + 60.0 * k)
        base.add_tapered_box(
            -3.0, 3.0, 24.5, 30.8, 0.0,
            -2.1, 2.1, 22.8, 27.8, 6.2,
            uv_side=UV_METAL, uv_top=UV_TEAM, uv_front=UV_PRIMARY, transform=tf,
        )

    # Front lane exit ramp pad (+Z forward)
    base.add_tapered_box(
        -9.4, 9.4, 20.5, 32.2, 0.0,
        -8.6, 8.6, 19.8, 24.0, 5.2,
        uv_side=UV_PRIMARY, uv_top=UV_PRIMARY, uv_front=UV_TEAM,
    )
    # Glowing ramp threshold chevron strip
    base.add_tapered_box(
        -3.2, 3.2, 22.0, 31.6, 0.3,
        -2.6, 2.6, 20.6, 24.6, 5.5,
        uv_side=UV_GLOW, uv_top=UV_GLOW, uv_front=UV_GLOW,
    )
    # Flanking ramp curb rails
    for sx in (-1.0, 1.0):
        x0, x1 = (8.4, 10.8) if sx > 0 else (-10.8, -8.4)
        base.add_tapered_box(x0, x1, 20.2, 31.8, 0.0, x0, x1, 19.8, 26.8, 6.4, uv_side=UV_METAL, uv_top=UV_TEAM, uv_front=UV_METAL)

    # 3 curving metallic cradle claws (60, 180, 300 deg — framing front ramp symmetrically)
    # Inner clearance at y=21.5 stays >= 20.5 so spinning ring (outer r=19.2) clears freely!
    claw_waypoints = [
        (23.0, 8.5, 3.8, 2.9),
        (25.2, 15.0, 3.3, 2.6),
        (24.8, 21.8, 2.9, 2.3),
        (21.4, 28.0, 2.4, 1.9),
        (15.2, 33.0, 1.8, 1.5),
        (9.2, 35.8, 1.1, 1.0),
    ]
    for k in range(3):
        ang = 60.0 + 120.0 * k
        tf = _yaw_tf(ang)
        # Claw anchor socket pier
        base.add_tapered_box(
            -4.6, 4.6, 18.0, 27.6, 0.0,
            -3.8, 3.8, 19.2, 26.0, 10.2,
            uv_side=UV_METAL, uv_top=UV_TEAM, uv_front=UV_PRIMARY, transform=tf,
        )
        _add_swept_radial_arch(
            base,
            angle_deg=ang,
            waypoints=claw_waypoints,
            uv_outer=UV_METAL,
            uv_side=UV_TEAM,
            uv_inner=UV_GLOW,
            uv_cap=UV_METAL,
        )
        # Aggressive dorsal talon spur + glowing focusing tip at claw apex
        ang_r = math.radians(ang)
        p0 = (26.2 * math.cos(ang_r), 18.0, 26.2 * math.sin(ang_r))
        p1 = (29.2 * math.cos(ang_r), 26.8, 29.2 * math.sin(ang_r))
        base.add_blade(p0, p1, width=3.2, thickness=1.8, normal_hint=(-math.sin(ang_r), 0.0, math.cos(ang_r)), uv_rect=UV_METAL)
        base.add_octahedron(1.3, 1.9, center=(8.9 * math.cos(ang_r), 35.6, 8.9 * math.sin(ang_r)), uv_rect=UV_GLOW)

    # Domed faceted energy crystal (child of base at y=11.0)
    crystal = PieceMesh("crystal", (0.0, 11.0, 0.0))
    crystal.add_dome(radius=12.0, height=16.5, lat_segs=4, lon_segs=8, uv_rect=UV_GLOW)
    crystal.add_ring(8, major_r=12.0, minor_rx=1.7, minor_ry=1.8, center=(0.0, 0.9, 0.0), uv_outer=UV_METAL, uv_inner=UV_GLOW, uv_cap=UV_TEAM)
    # 6 curved bronze geodesic cage ribs hugging the dome surface
    rib_pts = []
    for s in range(5):
        phi = (math.pi * 0.46 * s) / 4.0
        rib_pts.append((12.35 * math.cos(phi), 16.6 * math.sin(phi), 0.65, 0.55))
    for k in range(6):
        _add_swept_radial_arch(
            crystal,
            angle_deg=60.0 * k,
            waypoints=rib_pts,
            uv_outer=UV_METAL,
            uv_side=UV_METAL,
            uv_inner=UV_GLOW,
            uv_cap=UV_METAL,
        )
    # Hovering apex facet crystal reaching y = 11.0 + 29.0 = 40.0
    crystal.add_octahedron(3.8, 6.2, center=(0.0, 22.8, 0.0), uv_rect=UV_GLOW)

    # Spinning horizontal ring (child of base at y=22.4 for clean separation above dais)
    ring = PieceMesh("ring", (0.0, 22.4, 0.0))
    ring.add_ring(12, major_r=17.4, minor_rx=2.3, minor_ry=1.9, uv_outer=UV_TEAM, uv_inner=UV_GLOW, uv_cap=UV_METAL)
    for k in range(3):
        ang_r = math.radians(120.0 * k)
        nx, nz = 19.2 * math.cos(ang_r), 19.2 * math.sin(ang_r)
        ring.add_octahedron(1.7, 2.5, center=(nx, 0.0, nz), uv_rect=UV_GLOW)

    base.children = [crystal, ring]
    return base, 32.0, 40.0, (0.0, 20.0, 0.0)


# ---------------------------------------------------------------------------
# 4. Outer Turret — Tier 1 (zzz_moba_turret_t1) — Footprint 4x4, r~28, h~62
# ---------------------------------------------------------------------------

def _build_turret_head_crystal(
    turret: PieceMesh,
    orb_y: float,
    orb_r: float,
    orb_hh: float,
    flare_z: float,
    with_focus_ring: bool = False,
) -> None:
    """Attach spinning arcane crystal `orb` (+ optional `focus_ring`) and fixed `flare` to turret."""
    orb = PieceMesh("orb", (0.0, orb_y, 0.6))
    _add_bipyramid(orb, 6, radius=orb_r, h_top=orb_hh, h_bot=orb_hh * 0.88, uv_rect=UV_GLOW)
    _add_bipyramid(orb, 4, radius=orb_r * 0.78, h_top=orb_hh * 0.78, h_bot=orb_hh * 0.72, uv_rect=UV_GLOW, phase=math.pi / 4.0)
    orb.add_ring(6, major_r=orb_r * 0.96, minor_rx=1.2, minor_ry=1.2, uv_outer=UV_METAL, uv_inner=UV_GLOW, uv_cap=UV_TEAM)

    flare = PieceMesh("flare", (0.0, orb_y, flare_z))
    children = [orb, flare]
    if with_focus_ring:
        focus_ring = PieceMesh("focus_ring", (0.0, orb_y, 0.6))
        focus_ring.add_ring(
            12, major_r=orb_r + 3.8, minor_rx=1.8, minor_ry=1.6,
            uv_outer=UV_TEAM, uv_inner=UV_GLOW, uv_cap=UV_METAL,
            transform=lambda p: _rot_x(p, math.radians(24.0)),
        )
        for k in range(2):
            ang_r = math.radians(180.0 * k)
            focus_ring.add_octahedron(1.5, 2.2, center=((orb_r + 3.8) * math.cos(ang_r), 0.0, (orb_r + 3.8) * math.sin(ang_r)), uv_rect=UV_GLOW, transform=lambda p: _rot_x(p, math.radians(24.0)))
        children.append(focus_ring)
    turret.children = children


def build_turret_t1() -> Tuple[PieceMesh, float, float, Vec3]:
    """Classic Summoner's Rift sentinel tower with fluted column, parapet, rotating crystal head."""
    base = PieceMesh("base", (0.0, 0.0, 0.0))
    oct_phase = math.pi / 8.0

    # Stepped octagonal stone/hextech plinth
    base.add_prism(8, 25.8, 23.4, 0.0, 5.0, uv_side=UV_PRIMARY, uv_cap=UV_PRIMARY, phase=oct_phase)
    base.add_prism(8, 19.6, 16.5, 5.0, 10.6, uv_side=UV_TEAM, uv_cap=UV_METAL, phase=oct_phase)
    # 4 cardinal stone anchor buttress feet
    for k in range(4):
        tf = _yaw_tf(90.0 * k)
        base.add_tapered_box(
            -3.8, 3.8, 16.5, 27.6, 0.0,
            -2.6, 2.6, 12.2, 20.5, 9.8,
            uv_side=UV_PRIMARY, uv_top=UV_METAL, uv_front=UV_TEAM, transform=tf,
        )

    # Fluted tapered tower column
    base.add_prism(8, 12.6, 8.8, 10.6, 38.2, uv_side=UV_PRIMARY, uv_cap=UV_METAL, phase=oct_phase)
    _add_crystal_band_collar(base, 23.2, 26.2, r_main=11.6, r_glow=10.8, sides=8, phase=oct_phase)
    # 4 vertical pilaster ribs + cardinal glowing slits
    for k in range(4):
        tf_d = _yaw_tf(45.0 + 90.0 * k)
        base.add_tapered_box(-2.0, 2.0, 9.2, 13.8, 10.4, -1.3, 1.3, 6.8, 10.2, 37.8, uv_side=UV_METAL, uv_top=UV_TEAM, uv_front=UV_PRIMARY, transform=tf_d)
        tf_c = _yaw_tf(90.0 * k)
        base.add_tapered_box(-1.0, 1.0, 9.6, 11.4, 13.0, -0.75, 0.75, 7.6, 8.9, 36.2, uv_side=UV_GLOW, uv_top=UV_GLOW, uv_front=UV_GLOW, transform=tf_c)

    # Armored shoulder parapet balcony
    base.add_prism(8, 8.9, 15.0, 36.8, 41.2, uv_side=UV_PRIMARY, uv_cap=UV_METAL, phase=oct_phase)
    base.add_prism(8, 15.0, 14.2, 41.2, 43.2, uv_side=UV_TEAM, uv_cap=UV_METAL, phase=oct_phase)
    _add_crenellated_ring(base, 8, radius=13.8, y_bot=41.5, y_top=45.6, width=4.6, depth=2.6, phase_deg=22.5, flare_out=0.6)
    base.add_prism(12, 10.2, 9.6, 42.4, 44.6, uv_side=UV_METAL, uv_cap=UV_METAL)

    # Rotating sentinel turret head holding arcane crystal
    turret = PieceMesh("turret", (0.0, 44.0, 0.0))
    # Rear sculpted cowl housing backing the crystal
    turret.add_tapered_box(-8.2, 8.2, -9.8, 2.0, 0.0, -6.2, 6.2, -8.2, -1.0, 10.2, uv_side=UV_PRIMARY, uv_top=UV_TEAM, uv_front=UV_METAL)
    turret.add_tapered_box(-5.2, 5.2, -10.4, -3.5, 4.0, -3.0, 3.0, -8.0, -2.5, 14.4, uv_side=UV_METAL, uv_top=UV_TEAM, uv_front=UV_TEAM)
    # Armored shoulder pauldrons & forward cradle jaws
    for sx in (-1.0, 1.0):
        x0, x1 = (6.8, 10.8) if sx > 0 else (-10.8, -6.8)
        turret.add_tapered_box(x0, x1, -6.5, 5.5, 0.5, x0 * 0.96, x1 * 0.96, -5.0, 3.8, 8.2, uv_side=UV_TEAM, uv_top=UV_METAL, uv_front=UV_METAL)
        # Forward curving jaw pincer framing the orb
        p0 = (7.6 * sx, 4.0, 2.6)
        p1 = (5.0 * sx, 7.8, 11.4)
        turret.add_blade(p0, p1, width=2.8, thickness=1.8, normal_hint=(0.0, 1.0, 0.0), uv_rect=UV_METAL)

    _build_turret_head_crystal(turret, orb_y=9.8, orb_r=5.2, orb_hh=8.2, flare_z=6.6, with_focus_ring=False)
    base.children = [turret]
    return base, 28.0, 62.0, (0.0, 31.0, 0.0)


# ---------------------------------------------------------------------------
# 5. Inner Turret — Tier 2 (zzz_moba_turret_t2) — Footprint 4x4, r~30, h~68
# ---------------------------------------------------------------------------

def build_turret_t2() -> Tuple[PieceMesh, float, float, Vec3]:
    """Reinforced turret with 4 flared angled buttress shields, heavier pauldrons, dual prongs."""
    base = PieceMesh("base", (0.0, 0.0, 0.0))
    oct_phase = math.pi / 8.0

    # Reinforced wider stepped plinth
    base.add_prism(8, 28.4, 25.0, 0.0, 5.6, uv_side=UV_PRIMARY, uv_cap=UV_PRIMARY, phase=oct_phase)
    base.add_prism(8, 22.6, 18.8, 5.6, 11.8, uv_side=UV_TEAM, uv_cap=UV_METAL, phase=oct_phase)

    # Thick armored tower column with dual metal/glow collars
    base.add_prism(8, 14.2, 10.2, 11.8, 43.2, uv_side=UV_PRIMARY, uv_cap=UV_METAL, phase=oct_phase)
    _add_crystal_band_collar(base, 22.0, 25.4, r_main=13.4, r_glow=12.6, sides=8, phase=oct_phase)
    _add_crystal_band_collar(base, 33.8, 37.0, r_main=12.0, r_glow=11.2, sides=8, phase=oct_phase)

    # 4 heavy flared angled buttress shields at diagonals
    for k in range(4):
        ang = 45.0 + 90.0 * k
        tf = _yaw_tf(ang)
        # Main armored sloped shield slab
        base.add_tapered_box(
            -4.6, 4.6, 14.0, 29.6, 0.0,
            -3.0, 3.0, 9.6, 14.8, 31.8,
            uv_side=UV_PRIMARY, uv_top=UV_METAL, uv_front=UV_TEAM, transform=tf,
        )
        # Twin flanking bronze armor ribs cleanly framing a recessed glowing energy channel
        for sx in (-1.0, 1.0):
            rx0, rx1 = (1.6, 2.9) if sx > 0 else (-2.9, -1.6)
            base.add_tapered_box(
                rx0, rx1, 25.0, 30.5, 1.8,
                rx0 * 0.85, rx1 * 0.85, 12.2, 16.0, 29.6,
                uv_side=UV_METAL, uv_top=UV_METAL, uv_front=UV_METAL, transform=tf,
            )
        base.add_tapered_box(
            -1.45, 1.45, 25.4, 29.8, 2.4,
            -0.95, 0.95, 12.6, 15.6, 28.4,
            uv_side=UV_GLOW, uv_top=UV_GLOW, uv_front=UV_GLOW, transform=tf,
        )
        # Cardinal reinforcing pilaster
        tf_c = _yaw_tf(90.0 * k)
        base.add_tapered_box(-1.5, 1.5, 10.6, 13.4, 12.0, -1.1, 1.1, 8.6, 10.6, 42.0, uv_side=UV_GLOW, uv_top=UV_GLOW, uv_front=UV_GLOW, transform=tf_c)

    # Heavy shoulder bastion parapet
    base.add_prism(8, 10.4, 17.6, 41.2, 46.2, uv_side=UV_PRIMARY, uv_cap=UV_METAL, phase=oct_phase)
    base.add_prism(8, 17.6, 16.4, 46.2, 48.6, uv_side=UV_TEAM, uv_cap=UV_METAL, phase=oct_phase)
    _add_crenellated_ring(base, 8, radius=16.0, y_bot=46.6, y_top=51.8, width=5.4, depth=3.2, phase_deg=22.5, flare_out=1.0)
    base.add_prism(12, 11.6, 10.8, 47.2, 49.6, uv_side=UV_METAL, uv_cap=UV_METAL)

    # Rotating turret head with heavier pauldrons + dual floating charge prongs
    turret = PieceMesh("turret", (0.0, 49.0, 0.0))
    turret.add_tapered_box(-9.6, 9.6, -11.0, 2.4, 0.0, -7.4, 7.4, -9.2, -0.8, 11.2, uv_side=UV_PRIMARY, uv_top=UV_TEAM, uv_front=UV_METAL)
    turret.add_tapered_box(-6.0, 6.0, -11.8, -4.0, 4.5, -3.4, 3.4, -8.8, -2.2, 15.6, uv_side=UV_METAL, uv_top=UV_TEAM, uv_front=UV_TEAM)

    for sx in (-1.0, 1.0):
        # Heavier teamcolor pauldron armor
        x0, x1 = (7.8, 13.0) if sx > 0 else (-13.0, -7.8)
        turret.add_tapered_box(x0, x1, -8.0, 6.5, 0.0, x0 * 0.94, x1 * 0.94, -6.2, 4.8, 10.4, uv_side=UV_TEAM, uv_top=UV_METAL, uv_front=UV_METAL)
        # Outer bronze pauldron lip
        px0, px1 = (11.8, 14.0) if sx > 0 else (-14.0, -11.8)
        turret.add_tapered_box(px0, px1, -6.2, 4.8, 2.2, px0 * 1.04, px1 * 1.04, -4.6, 3.0, 8.8, uv_side=UV_METAL, uv_top=UV_TEAM, uv_front=UV_TEAM)
        # Floating charge prongs flanking the crystal with glowing tip nodes
        turret.add_blade((9.4 * sx, 3.2, 1.6), (8.0 * sx, 15.8, 9.8), width=3.4, thickness=1.9, normal_hint=(sx, 0.0, 0.0), uv_rect=UV_TEAM)
        turret.add_limb((7.6 * sx, 7.0, 4.2), (6.8 * sx, 14.8, 9.4), r0=0.65, r1=0.45, sides=6, uv_side=UV_GLOW, uv_cap=UV_GLOW)
        turret.add_octahedron(1.25, 2.1, center=(7.8 * sx, 16.4, 10.0), uv_rect=UV_GLOW)

    _build_turret_head_crystal(turret, orb_y=10.6, orb_r=5.8, orb_hh=8.4, flare_z=7.4, with_focus_ring=False)
    base.children = [turret]
    return base, 30.0, 68.0, (0.0, 34.0, 0.0)


# ---------------------------------------------------------------------------
# 6. Inhibitor Turret — Tier 3 (zzz_moba_turret_t3) — Footprint 4x4, r~31, h~72
# ---------------------------------------------------------------------------

def build_turret_t3() -> Tuple[PieceMesh, float, float, Vec3]:
    """Fortress spire with triple-ringed collar, golden crown crest, spinning focus ring."""
    base = PieceMesh("base", (0.0, 0.0, 0.0))
    oct_phase = math.pi / 8.0

    # Heavy fortress citadel base
    base.add_prism(8, 29.8, 26.8, 0.0, 6.0, uv_side=UV_PRIMARY, uv_cap=UV_PRIMARY, phase=oct_phase)
    base.add_ring(8, major_r=25.8, minor_rx=3.2, minor_ry=1.6, center=(0.0, 6.2, 0.0), uv_outer=UV_METAL, uv_inner=UV_GLOW, uv_cap=UV_GLOW)
    base.add_prism(8, 23.2, 19.2, 6.0, 13.0, uv_side=UV_TEAM, uv_cap=UV_METAL, phase=oct_phase)

    # Central hextech marble column
    base.add_prism(8, 14.4, 10.2, 13.0, 46.5, uv_side=UV_PRIMARY, uv_cap=UV_METAL, phase=oct_phase)

    # 4 soaring fortress fin buttresses + 4 cardinal rune conduits
    for k in range(4):
        ang = 45.0 + 90.0 * k
        tf = _yaw_tf(ang)
        base.add_tapered_box(
            -4.4, 4.4, 16.0, 30.6, 0.0,
            -3.0, 3.0, 14.0, 22.8, 12.6,
            uv_side=UV_METAL, uv_top=UV_TEAM, uv_front=UV_PRIMARY, transform=tf,
        )
        _add_swept_radial_arch(
            base,
            angle_deg=ang,
            waypoints=[
                (23.5, 9.0, 2.8, 2.6),
                (21.4, 19.5, 2.4, 2.2),
                (17.8, 29.5, 2.0, 1.8),
                (13.2, 38.5, 1.6, 1.5),
            ],
            uv_outer=UV_TEAM,
            uv_side=UV_PRIMARY,
            uv_inner=UV_GLOW,
            uv_cap=UV_METAL,
        )
        tf_c = _yaw_tf(90.0 * k)
        base.add_tapered_box(-1.6, 1.6, 11.2, 13.4, 13.0, -1.1, 1.1, 8.6, 10.5, 45.5, uv_side=UV_GLOW, uv_top=UV_GLOW, uv_front=UV_GLOW, transform=tf_c)

    # Ornate triple-ringed collar around upper neck
    base.add_ring(12, major_r=13.2, minor_rx=2.8, minor_ry=2.2, center=(0.0, 34.8, 0.0), uv_outer=UV_METAL, uv_inner=UV_GLOW, uv_cap=UV_TEAM)
    base.add_ring(12, major_r=15.6, minor_rx=3.0, minor_ry=2.4, center=(0.0, 39.8, 0.0), uv_outer=UV_TEAM, uv_inner=UV_GLOW, uv_cap=UV_METAL)
    base.add_ring(12, major_r=18.2, minor_rx=3.2, minor_ry=2.5, center=(0.0, 44.8, 0.0), uv_outer=UV_METAL, uv_inner=UV_GLOW, uv_cap=UV_TEAM)

    # Golden crown crest parapet (8 flaring crown blades)
    base.add_prism(8, 10.6, 17.8, 45.5, 50.8, uv_side=UV_PRIMARY, uv_cap=UV_METAL, phase=oct_phase)
    for k in range(8):
        ang_r = math.radians(22.5 + 45.0 * k)
        p0 = (16.4 * math.cos(ang_r), 48.0, 16.4 * math.sin(ang_r))
        p1 = (19.6 * math.cos(ang_r), 56.4 if (k % 2 == 0) else 53.6, 19.6 * math.sin(ang_r))
        base.add_blade(p0, p1, width=3.8, thickness=1.8, normal_hint=(-math.sin(ang_r), 0.0, math.cos(ang_r)), uv_rect=UV_TEAM if (k % 2 == 0) else UV_METAL)
    base.add_prism(12, 11.8, 11.2, 49.6, 52.4, uv_side=UV_METAL, uv_cap=UV_METAL)

    # Rotating turret head with spinning focus ring
    turret = PieceMesh("turret", (0.0, 52.0, 0.0))
    turret.add_tapered_box(-9.2, 9.2, -10.8, 1.5, 0.0, -7.2, 7.2, -9.2, -1.6, 11.6, uv_side=UV_PRIMARY, uv_top=UV_TEAM, uv_front=UV_METAL)
    turret.add_blade((0.0, 7.2, -7.8), (0.0, 19.6, -10.6), width=4.8, thickness=2.2, normal_hint=(1.0, 0.0, 0.0), uv_rect=UV_TEAM)
    for sx in (-1.0, 1.0):
        x0, x1 = (7.4, 11.6) if sx > 0 else (-11.6, -7.4)
        turret.add_tapered_box(x0, x1, -7.5, 4.5, 0.5, x0 * 0.94, x1 * 0.94, -6.0, 3.0, 9.8, uv_side=UV_TEAM, uv_top=UV_METAL, uv_front=UV_METAL)
        # Forward twin sweeping jaw-blades (kept wide enough to clear focus_ring r=9.6!)
        turret.add_blade((11.2 * sx, 3.6, 1.0), (11.6 * sx, 13.8, 8.6), width=3.0, thickness=1.6, normal_hint=(sx, 0.0, 0.0), uv_rect=UV_METAL)

    _build_turret_head_crystal(turret, orb_y=11.0, orb_r=5.8, orb_hh=9.0, flare_z=7.6, with_focus_ring=True)
    base.children = [turret]
    return base, 31.0, 72.0, (0.0, 36.0, 0.0)


# ---------------------------------------------------------------------------
# 7. Nexus Turret (zzz_moba_turret_nexus) — Footprint 4x4, r~32, h~76
# ---------------------------------------------------------------------------

def build_turret_nexus() -> Tuple[PieceMesh, float, float, Vec3]:
    """Ornate twin-guardian spire with winged buttresses, double halo rings, luminous crystal apex."""
    base = PieceMesh("base", (0.0, 0.0, 0.0))
    oct_phase = math.pi / 8.0

    # Royal sanctum dais
    base.add_prism(12, 30.8, 27.6, 0.0, 5.4, uv_side=UV_PRIMARY, uv_cap=UV_PRIMARY)
    base.add_ring(12, major_r=26.6, minor_rx=2.8, minor_ry=1.6, center=(0.0, 5.6, 0.0), uv_outer=UV_METAL, uv_inner=UV_GLOW, uv_cap=UV_GLOW)
    base.add_prism(8, 23.6, 19.6, 5.4, 12.6, uv_side=UV_TEAM, uv_cap=UV_PRIMARY, phase=oct_phase)

    # Central slender hextech sanctuary column
    base.add_prism(8, 12.8, 9.0, 12.6, 48.0, uv_side=UV_PRIMARY, uv_cap=UV_METAL, phase=oct_phase)
    _add_crystal_band_collar(base, 26.0, 29.0, r_main=11.8, r_glow=11.0, sides=8, phase=oct_phase)
    for k in range(4):
        tf_c = _yaw_tf(90.0 * k)
        base.add_tapered_box(-1.3, 1.3, 10.4, 12.2, 12.6, -0.95, 0.95, 7.8, 9.4, 46.8, uv_side=UV_GLOW, uv_top=UV_GLOW, uv_front=UV_GLOW, transform=tf_c)

    # Twin-guardian sweeping wing buttresses (±X) + sculpted fore/aft fins (±Z)
    for sx in (-1.0, 1.0):
        ang = 0.0 if sx > 0 else 180.0
        tf = _yaw_tf(ang)
        # Anchor pedestal foot
        base.add_tapered_box(
            -4.4, 4.4, 15.0, 30.8, 0.0,
            -3.0, 3.0, 12.5, 22.0, 13.0,
            uv_side=UV_METAL, uv_top=UV_TEAM, uv_front=UV_PRIMARY, transform=tf,
        )
        # Primary sweeping guardian wing arch (stays outside r=22.4 at y=44 so lower halo clears!)
        _add_swept_radial_arch(
            base,
            angle_deg=ang,
            waypoints=[
                (20.0, 10.5, 2.8, 2.4),
                (24.8, 20.0, 2.4, 2.1),
                (27.8, 30.5, 2.0, 1.8),
                (27.4, 41.0, 1.7, 1.5),
                (23.8, 50.5, 1.4, 1.2),
            ],
            uv_outer=UV_TEAM,
            uv_side=UV_PRIMARY,
            uv_inner=UV_GLOW,
            uv_cap=UV_METAL,
        )
        # Soaring angelic wing feathers embedded solidly into the curved arch
        base.add_blade((22.6 * sx, 17.5, 0.0), (31.8 * sx, 38.0, 0.0), width=5.6, thickness=2.0, normal_hint=(0.0, 0.0, 1.0), uv_rect=UV_TEAM)
        base.add_blade((26.2 * sx, 29.0, 0.0), (30.8 * sx, 49.5, 0.0), width=4.8, thickness=1.8, normal_hint=(0.0, 0.0, 1.0), uv_rect=UV_PRIMARY)
        base.add_blade((25.8 * sx, 39.0, 0.0), (24.5 * sx, 58.5, 0.0), width=3.8, thickness=1.5, normal_hint=(0.0, 0.0, 1.0), uv_rect=UV_TEAM)
        # Curved inner glowing wing tendon nested flush along the arch underside
        _add_swept_radial_arch(
            base,
            angle_deg=ang,
            waypoints=[
                (19.2, 12.0, 0.72, 0.65),
                (23.1, 20.5, 0.68, 0.60),
                (25.9, 30.5, 0.62, 0.55),
                (25.6, 40.8, 0.56, 0.50),
                (22.4, 49.6, 0.45, 0.42),
            ],
            uv_outer=UV_GLOW,
            uv_side=UV_GLOW,
            uv_inner=UV_GLOW,
            uv_cap=UV_GLOW,
        )

    # Fore/aft sleek guardian fins (±Z)
    for sz in (-1.0, 1.0):
        tf = _yaw_tf(90.0 if sz > 0 else 270.0)
        base.add_tapered_box(
            -3.6, 3.6, 15.0, 29.0, 0.0,
            -2.4, 2.4, 11.2, 18.0, 14.0,
            uv_side=UV_PRIMARY, uv_top=UV_METAL, uv_front=UV_TEAM, transform=tf,
        )
        base.add_blade((0.0, 12.5, 16.5 * sz), (0.0, 34.0, 21.0 * sz), width=4.2, thickness=1.8, normal_hint=(1.0, 0.0, 0.0), uv_rect=UV_METAL)

    # Flared upper sanctuary chalice
    base.add_prism(8, 9.4, 16.4, 46.8, 52.2, uv_side=UV_PRIMARY, uv_cap=UV_METAL, phase=oct_phase)
    base.add_prism(12, 11.8, 10.6, 51.6, 54.4, uv_side=UV_METAL, uv_cap=UV_TEAM)

    # Double counter-rotating halo rings framing the apex
    ring_lower = PieceMesh("ring_lower", (0.0, 44.0, 0.0))
    tilt_l = lambda p: _rot_x(p, math.radians(11.0))
    ring_lower.add_ring(16, major_r=19.8, minor_rx=2.4, minor_ry=2.0, uv_outer=UV_TEAM, uv_inner=UV_GLOW, uv_cap=UV_METAL, transform=tilt_l)
    for k in range(4):
        ang_r = math.radians(45.0 + 90.0 * k)
        ring_lower.add_octahedron(1.6, 2.3, center=(19.8 * math.cos(ang_r), 0.0, 19.8 * math.sin(ang_r)), uv_rect=UV_GLOW, transform=tilt_l)

    ring_upper = PieceMesh("ring_upper", (0.0, 56.0, 0.0))
    tilt_u = lambda p: _rot_z(p, math.radians(-15.0))
    ring_upper.add_ring(16, major_r=15.4, minor_rx=2.0, minor_ry=1.8, uv_outer=UV_METAL, uv_inner=UV_GLOW, uv_cap=UV_TEAM, transform=tilt_u)

    # Rotating guardian turret head + luminous crystal apex reaching y=76
    turret = PieceMesh("turret", (0.0, 54.0, 0.0))
    turret.add_tapered_box(-7.8, 7.8, -9.2, 1.8, 0.0, -5.8, 5.8, -7.8, -1.2, 10.8, uv_side=UV_PRIMARY, uv_top=UV_TEAM, uv_front=UV_METAL)
    # Regal twin guardian horn crests framing the crystal apex (kept within r <= 11.8 so ring_upper clears!)
    for sx in (-1.0, 1.0):
        x0, x1 = (6.0, 9.6) if sx > 0 else (-9.6, -6.0)
        turret.add_tapered_box(x0, x1, -6.2, 4.0, 0.5, x0 * 0.92, x1 * 0.92, -4.8, 2.8, 8.8, uv_side=UV_TEAM, uv_top=UV_METAL, uv_front=UV_METAL)
        turret.add_blade((7.8 * sx, 6.4, -0.4), (9.8 * sx, 19.8, 2.8), width=2.8, thickness=1.6, normal_hint=(sx, 0.0, 0.0), uv_rect=UV_TEAM)

    _build_turret_head_crystal(turret, orb_y=11.5, orb_r=6.2, orb_hh=10.5, flare_z=7.6, with_focus_ring=False)
    base.children = [ring_lower, ring_upper, turret]
    return base, 32.0, 76.0, (0.0, 38.0, 0.0)


# ---------------------------------------------------------------------------
# UnitDef & LUS Script Generators
# ---------------------------------------------------------------------------

def _yardmap(size: int) -> str:
    row = "o" * size
    return " ".join([row] * size)


def _format_customparams(params: Dict[str, str]) -> str:
    lines = ['\t\t\tmodel_author = "Within Reason MOBA Pack",']
    for k, v in params.items():
        lines.append(f'\t\t\t{k} = "{v}",')
    return "\n".join(lines)


def _make_structure_unitdef(
    unit_id: str,
    footprint: int,
    health: int,
    sightdistance: int,
    col_offset_y: int,
    col_scale_xz: int,
    col_scale_y: int,
    explodeas: str,
    customparams: Dict[str, str],
    weapon_block: str = "",
    select_sound: str = "servmed2",
) -> str:
    selfdestructas = explodeas if explodeas == "commander_explosion" else "mediumBuildingExplosionGenericSelfd"
    nochase = '\t\tnochasecategory = "VTOL",\n' if ("moba_tier" in customparams) else ""
    return f"""return {{
\t{unit_id} = {{
\t\tbuildangle = 32768,
\t\tbuildpic = "{unit_id}.dds",
\t\tbuildtime = 1000,
\t\tcanrepeat = false,
\t\tcapturable = false,
\t\tcollisionvolumeoffsets = "0 {col_offset_y} 0",
\t\tcollisionvolumescales = "{col_scale_xz} {col_scale_y} {col_scale_xz}",
\t\tcollisionvolumetype = "CylY",
\t\tcorpse = "",
\t\tenergycost = 0,
\t\texplodeas = "{explodeas}",
\t\tfootprintx = {footprint},
\t\tfootprintz = {footprint},
\t\thealth = {health},
\t\tmaxacc = 0,
\t\tmaxdec = 0,
\t\tmaxslope = 60,
\t\tmaxwaterdepth = 15,
\t\tmetalcost = 0,
{nochase}\t\tobjectname = "{unit_id}.s3o",
\t\tpower = 500,
\t\treclaimable = false,
\t\trepairable = false,
\t\tscript = "{unit_id}.lua",
\t\tseismicsignature = 0,
\t\tselfdestructas = "{selfdestructas}",
\t\tsightdistance = {sightdistance},
\t\tyardmap = "{_yardmap(footprint)}",
\t\tcustomparams = {{
{_format_customparams(customparams)}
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
\t\t\t\t[1] = "{select_sound}",
\t\t\t}},
\t\t}},
{weapon_block}\t}},
}}
"""


def _make_beam_laser_weapon(
    name: str,
    def_key: str,
    w_range: int,
    reloadtime: float,
    damage: int,
    rgbcolor: str,
    thickness: float,
    beamtime: float,
    soundstart: str,
    explosiongenerator: str = "custom:laserhit-medium-blue",
) -> str:
    upper = def_key.upper()
    return f"""\t\tweapondefs = {{
\t\t\t{def_key} = {{
\t\t\t\tareaofeffect = 24,
\t\t\t\tavoidfeature = false,
\t\t\t\tavoidfriendly = false,
\t\t\t\tbeamtime = {beamtime},
\t\t\t\tcollidefriendly = false,
\t\t\t\tcorethickness = 0.45,
\t\t\t\tcraterareaofeffect = 0,
\t\t\t\tcraterboost = 0,
\t\t\t\tcratermult = 0,
\t\t\t\tedgeeffectiveness = 0.25,
\t\t\t\texplosiongenerator = "{explosiongenerator}",
\t\t\t\timpulsefactor = 0,
\t\t\t\tlaserflaresize = 12,
\t\t\t\tname = "{name}",
\t\t\t\tnoselfdamage = true,
\t\t\t\trange = {w_range},
\t\t\t\treloadtime = {reloadtime},
\t\t\t\trgbcolor = "{rgbcolor}",
\t\t\t\tsoundhitdry = "",
\t\t\t\tsoundhitwet = "sizzle",
\t\t\t\tsoundstart = "{soundstart}",
\t\t\t\tthickness = {thickness},
\t\t\t\ttolerance = 16000,
\t\t\t\tturret = true,
\t\t\t\tweapontype = "BeamLaser",
\t\t\t\tweaponvelocity = 1600,
\t\t\t\tdamage = {{
\t\t\t\t\tdefault = {damage},
\t\t\t\t\tsubs = {damage},
\t\t\t\t}},
\t\t\t}},
\t\t}},
\t\tweapons = {{
\t\t\t[1] = {{
\t\t\t\tdef = "{upper}",
\t\t\t\tfastautoretargeting = true,
\t\t\t\tonlytargetcategory = "NOTSUB",
\t\t\t}},
\t\t}},
"""


def _make_turret_bolt_weapon(
    name: str,
    def_key: str,
    w_range: int,
    reloadtime: float,
    damage: int,
    thickness: float,
    velocity: int,
    soundstart: str = "lasrhvy2",
    rgbcolor: str = "0.28 0.88 1.0",
) -> str:
    upper = def_key.upper()
    return f"""\t\tweapondefs = {{
\t\t\t{def_key} = {{
\t\t\t\tareaofeffect = 24,
\t\t\t\tavoidfeature = false,
\t\t\t\tavoidfriendly = false,
\t\t\t\tcollidefriendly = false,
\t\t\t\tcorethickness = 0.42,
\t\t\t\tcraterareaofeffect = 0,
\t\t\t\tcraterboost = 0,
\t\t\t\tcratermult = 0,
\t\t\t\tduration = 0.09,
\t\t\t\tedgeeffectiveness = 0.25,
\t\t\t\texplosiongenerator = "custom:laserhit-medium-blue",
\t\t\t\timpulsefactor = 0.12,
\t\t\t\tlaserflaresize = 9,
\t\t\t\tname = "{name}",
\t\t\t\tnoselfdamage = true,
\t\t\t\trange = {w_range},
\t\t\t\treloadtime = {reloadtime},
\t\t\t\trgbcolor = "{rgbcolor}",
\t\t\t\tsoundhitwet = "sizzle",
\t\t\t\tsoundstart = "{soundstart}",
\t\t\t\tthickness = {thickness},
\t\t\t\ttolerance = 12000,
\t\t\t\tturret = true,
\t\t\t\tweapontype = "LaserCannon",
\t\t\t\tweaponvelocity = {velocity},
\t\t\t\tdamage = {{
\t\t\t\t\tdefault = {damage},
\t\t\t\t\tsubs = 5,
\t\t\t\t}},
\t\t\t}},
\t\t}},
\t\tweapons = {{
\t\t\t[1] = {{
\t\t\t\tbadtargetcategory = "VTOL",
\t\t\t\tdef = "{upper}",
\t\t\t\tfastautoretargeting = true,
\t\t\t\tonlytargetcategory = "NOTSUB",
\t\t\t}},
\t\t}},
"""


NEXUS_LUS = """local base = piece("base")
local ring_outer = piece("ring_outer")
local ring_inner = piece("ring_inner")
local crystal = piece("crystal")

local function BobCrystal()
\twhile true do
\t\tMove(crystal, y_axis, 2.8, 2.4)
\t\tWaitForMove(crystal, y_axis)
\t\tMove(crystal, y_axis, -2.8, 2.4)
\t\tWaitForMove(crystal, y_axis)
\tend
end

function script.Create()
\tSpin(ring_outer, y_axis, math.rad(28))
\tSpin(ring_inner, y_axis, math.rad(-46))
\tSpin(crystal, y_axis, math.rad(55))
\tStartThread(BobCrystal)
end

function script.Killed(recentDamage, maxHealth)
\tExplode(crystal, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\tExplode(ring_inner, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tExplode(ring_outer, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tExplode(base, SFX.SHATTER + SFX.NO_HEATCLOUD)
\treturn 0
end
"""

FOUNTAIN_LUS = """local base = piece("base")
local crown = piece("crown")
local orb = piece("orb")
local flare = piece("flare")

local function BobOrb()
\twhile true do
\t\tMove(orb, y_axis, 1.8, 2.0)
\t\tWaitForMove(orb, y_axis)
\t\tMove(orb, y_axis, -1.8, 2.0)
\t\tWaitForMove(orb, y_axis)
\tend
end

local function PulseOrb()
\tSpin(orb, y_axis, math.rad(240))
\tSleep(140)
\tSpin(orb, y_axis, math.rad(65))
end

function script.Create()
\tSpin(crown, y_axis, math.rad(22))
\tSpin(orb, y_axis, math.rad(65))
\tStartThread(BobOrb)
end

function script.AimFromWeapon1()
\treturn orb
end

function script.QueryWeapon1()
\treturn flare
end

function script.AimWeapon1(heading, pitch)
\treturn true
end

function script.FireWeapon1()
\tStartThread(PulseOrb)
end

function script.Killed(recentDamage, maxHealth)
\tExplode(orb, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\tExplode(crown, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tExplode(base, SFX.SHATTER + SFX.NO_HEATCLOUD)
\treturn 0
end
"""

INHIBITOR_LUS = """local base = piece("base")
local crystal = piece("crystal")
local ring = piece("ring")

local function PulseCrystal()
\twhile true do
\t\tMove(crystal, y_axis, 1.4, 1.6)
\t\tWaitForMove(crystal, y_axis)
\t\tMove(crystal, y_axis, -0.4, 1.6)
\t\tWaitForMove(crystal, y_axis)
\tend
end

function script.Create()
\tSpin(ring, y_axis, math.rad(42))
\tSpin(crystal, y_axis, math.rad(22))
\tStartThread(PulseCrystal)
end

function script.Killed(recentDamage, maxHealth)
\tExplode(crystal, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\tExplode(ring, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tExplode(base, SFX.SHATTER + SFX.NO_HEATCLOUD)
\treturn 0
end
"""


def _make_turret_lus(extra_pieces: Sequence[str] = (), extra_create: Sequence[str] = (), extra_explode: Sequence[str] = ()) -> str:
    extra_decl = "\n".join(f'local {p} = piece("{p}")' for p in extra_pieces)
    if extra_decl:
        extra_decl += "\n"
    extra_cr = "\n".join(f"\t{line}" for line in extra_create)
    if extra_cr:
        extra_cr += "\n"
    extra_ex = "\n".join(f"\tExplode({p}, SFX.SHATTER + SFX.NO_HEATCLOUD)" for p in extra_explode)
    if extra_ex:
        extra_ex += "\n"

    return f"""local base = piece("base")
local turret = piece("turret")
local orb = piece("orb")
local flare = piece("flare")
{extra_decl}
local SIG_AIM = 2

local function RecoilOrb()
\tMove(orb, y_axis, 2.2, 22)
\tSpin(orb, y_axis, math.rad(220))
\tSleep(130)
\tMove(orb, y_axis, 0.0, 9)
\tSpin(orb, y_axis, math.rad(68))
end

function script.Create()
\tSpin(orb, y_axis, math.rad(68))
{extra_cr}end

function script.AimFromWeapon1()
\treturn turret
end

function script.QueryWeapon1()
\treturn flare
end

function script.AimWeapon1(heading, pitch)
\tSignal(SIG_AIM)
\tSetSignalMask(SIG_AIM)
\tTurn(turret, y_axis, heading, math.rad(360))
\tWaitForTurn(turret, y_axis)
\treturn true
end

function script.FireWeapon1()
\tStartThread(RecoilOrb)
end

function script.Killed(recentDamage, maxHealth)
\tExplode(orb, SFX.EXPLODE + SFX.NO_HEATCLOUD)
{extra_ex}\tExplode(turret, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\tExplode(base, SFX.SHATTER + SFX.NO_HEATCLOUD)
\treturn 0
end
"""


# ---------------------------------------------------------------------------
# Structure Catalog Specification
# ---------------------------------------------------------------------------

def _get_structure_specs() -> List[Dict[str, Any]]:
    return [
        {
            "id": "zzz_moba_nexus",
            "name": "Nexus",
            "category": "objective",
            "description": "Primary base core protected by Nexus Turrets. Destroy the enemy Nexus to win.",
            "badge": "NEXUS",
            "builder": build_nexus,
            "yaw_deg": -16.0,
            "pitch_deg": 24.0,
            "icon_accent_rgb": (70, 175, 255),
            "tex_cfg": {
                "primary_rgb": (118, 122, 134),
                "secondary_rgb": (232, 188, 76),
                "glow_rgb": (115, 232, 255),
                "metal_rgb": (76, 74, 70),
                "style": "hextech",
                "use_teamcolor": True,
            },
            "unitdef": _make_structure_unitdef(
                unit_id="zzz_moba_nexus",
                footprint=6,
                health=15000,
                sightdistance=750,
                col_offset_y=33,
                col_scale_xz=88,
                col_scale_y=66,
                explodeas="commander_explosion",
                customparams={"moba_role": "nexus", "moba_structure": "1"},
                select_sound="solar1",
            ),
            "lus": NEXUS_LUS,
        },
        {
            "id": "zzz_moba_fountain",
            "name": "Nexus Obelisk",
            "category": "objective",
            "description": "Invulnerable spawn fountain obelisk that obliterates enemies with a true-damage solar beam.",
            "badge": "OBELISK",
            "builder": build_fountain,
            "yaw_deg": -22.0,
            "pitch_deg": 20.0,
            "icon_accent_rgb": (255, 212, 85),
            "tex_cfg": {
                "primary_rgb": (128, 124, 114),
                "secondary_rgb": (244, 200, 82),
                "glow_rgb": (255, 232, 122),
                "metal_rgb": (86, 74, 54),
                "style": "hextech",
                "use_teamcolor": True,
            },
            "unitdef": _make_structure_unitdef(
                unit_id="zzz_moba_fountain",
                footprint=5,
                health=999999,
                sightdistance=800,
                col_offset_y=42,
                col_scale_xz=72,
                col_scale_y=84,
                explodeas="commander_explosion",
                customparams={"moba_role": "fountain", "moba_structure": "1"},
                weapon_block=_make_beam_laser_weapon(
                    name="Nexus Obelisk Judgment Beam",
                    def_key="fountain_obelisk_beam",
                    w_range=520,
                    reloadtime=0.25,
                    damage=1200,
                    rgbcolor="1.0 0.92 0.45",
                    thickness=7.0,
                    beamtime=0.14,
                    soundstart="lasrmas2",
                ),
                select_sound="solar1",
            ),
            "lus": FOUNTAIN_LUS,
        },
        {
            "id": "zzz_moba_inhibitor",
            "name": "Inhibitor",
            "category": "objective",
            "description": "Lane seal structure. Destroying it unlocks Super Minion waves in that lane.",
            "badge": "INHIB",
            "builder": build_inhibitor,
            "yaw_deg": -34.0,
            "pitch_deg": 26.0,
            "icon_accent_rgb": (80, 205, 255),
            "tex_cfg": {
                "primary_rgb": (102, 110, 126),
                "secondary_rgb": (222, 180, 74),
                "glow_rgb": (110, 232, 255),
                "metal_rgb": (68, 76, 90),
                "style": "hextech",
                "use_teamcolor": True,
            },
            "unitdef": _make_structure_unitdef(
                unit_id="zzz_moba_inhibitor",
                footprint=4,
                health=7000,
                sightdistance=620,
                col_offset_y=20,
                col_scale_xz=60,
                col_scale_y=40,
                explodeas="mediumBuildingexplosiongeneric",
                customparams={"moba_role": "inhibitor", "moba_structure": "1"},
                select_sound="solar1",
            ),
            "lus": INHIBITOR_LUS,
        },
        {
            "id": "zzz_moba_turret_t1",
            "name": "Outer Turret",
            "category": "turret",
            "description": "Tier 1 lane sentinel tower firing focused arcane bolts (300 Metal bounty).",
            "badge": "T1 TOWER",
            "builder": build_turret_t1,
            "yaw_deg": -38.0,
            "pitch_deg": 21.0,
            "icon_accent_rgb": (95, 190, 255),
            "tex_cfg": {
                "primary_rgb": (124, 120, 112),
                "secondary_rgb": (214, 174, 78),
                "glow_rgb": (105, 224, 255),
                "metal_rgb": (72, 76, 86),
                "style": "stone",
                "use_teamcolor": True,
            },
            "unitdef": _make_structure_unitdef(
                unit_id="zzz_moba_turret_t1",
                footprint=4,
                health=5500,
                sightdistance=620,
                col_offset_y=31,
                col_scale_xz=52,
                col_scale_y=62,
                explodeas="mediumBuildingexplosiongeneric",
                customparams={
                    "moba_role": "turret",
                    "moba_tier": "1",
                    "moba_structure": "1",
                    "bounty_metal": "300",
                },
                weapon_block=_make_turret_bolt_weapon(
                    name="Outer Turret Arcane Bolt",
                    def_key="moba_turret_t1_bolt",
                    w_range=540,
                    reloadtime=1.2,
                    damage=180,
                    thickness=4.2,
                    velocity=1100,
                    soundstart="lasrhvy2",
                ),
            ),
            "lus": _make_turret_lus(),
        },
        {
            "id": "zzz_moba_turret_t2",
            "name": "Inner Turret",
            "category": "turret",
            "description": "Tier 2 reinforced bastion tower with buttress shields and charge prongs (400 Metal bounty).",
            "badge": "T2 TOWER",
            "builder": build_turret_t2,
            "yaw_deg": -38.0,
            "pitch_deg": 21.0,
            "icon_accent_rgb": (85, 185, 255),
            "tex_cfg": {
                "primary_rgb": (110, 114, 124),
                "secondary_rgb": (228, 184, 72),
                "glow_rgb": (115, 232, 255),
                "metal_rgb": (66, 72, 86),
                "style": "stone",
                "use_teamcolor": True,
            },
            "unitdef": _make_structure_unitdef(
                unit_id="zzz_moba_turret_t2",
                footprint=4,
                health=6500,
                sightdistance=640,
                col_offset_y=34,
                col_scale_xz=56,
                col_scale_y=68,
                explodeas="mediumBuildingexplosiongeneric",
                customparams={
                    "moba_role": "turret",
                    "moba_tier": "2",
                    "moba_structure": "1",
                    "bounty_metal": "400",
                },
                weapon_block=_make_turret_bolt_weapon(
                    name="Inner Turret Reinforced Bolt",
                    def_key="moba_turret_t2_bolt",
                    w_range=540,
                    reloadtime=1.15,
                    damage=220,
                    thickness=5.2,
                    velocity=1200,
                    soundstart="lasrhvy2",
                ),
            ),
            "lus": _make_turret_lus(),
        },
        {
            "id": "zzz_moba_turret_t3",
            "name": "Inhibitor Turret",
            "category": "turret",
            "description": "Tier 3 fortress spire guarding the Inhibitor with a spinning focus ring (450 Metal bounty).",
            "badge": "T3 TOWER",
            "builder": build_turret_t3,
            "yaw_deg": -38.0,
            "pitch_deg": 21.0,
            "icon_accent_rgb": (105, 198, 255),
            "tex_cfg": {
                "primary_rgb": (114, 120, 134),
                "secondary_rgb": (238, 194, 78),
                "glow_rgb": (126, 236, 255),
                "metal_rgb": (68, 74, 88),
                "style": "hextech",
                "use_teamcolor": True,
            },
            "unitdef": _make_structure_unitdef(
                unit_id="zzz_moba_turret_t3",
                footprint=4,
                health=7500,
                sightdistance=660,
                col_offset_y=36,
                col_scale_xz=58,
                col_scale_y=72,
                explodeas="mediumBuildingexplosiongeneric",
                customparams={
                    "moba_role": "turret",
                    "moba_tier": "3",
                    "moba_structure": "1",
                    "bounty_metal": "450",
                },
                weapon_block=_make_turret_bolt_weapon(
                    name="Inhibitor Turret High-Impact Bolt",
                    def_key="moba_turret_t3_bolt",
                    w_range=560,
                    reloadtime=1.1,
                    damage=250,
                    thickness=6.0,
                    velocity=1350,
                    soundstart="lasrmas2",
                ),
            ),
            "lus": _make_turret_lus(
                extra_pieces=("focus_ring",),
                extra_create=("Spin(focus_ring, y_axis, math.rad(-54))",),
                extra_explode=("focus_ring",),
            ),
        },
        {
            "id": "zzz_moba_turret_nexus",
            "name": "Nexus Turret",
            "category": "turret",
            "description": "Twin-guardian winged spire defending the Nexus with double halo rings (350 Metal bounty).",
            "badge": "NX TOWER",
            "builder": build_turret_nexus,
            "yaw_deg": -22.0,
            "pitch_deg": 20.0,
            "icon_accent_rgb": (120, 205, 255),
            "tex_cfg": {
                "primary_rgb": (126, 126, 138),
                "secondary_rgb": (246, 204, 88),
                "glow_rgb": (140, 240, 255),
                "metal_rgb": (76, 74, 68),
                "style": "hextech",
                "use_teamcolor": True,
            },
            "unitdef": _make_structure_unitdef(
                unit_id="zzz_moba_turret_nexus",
                footprint=4,
                health=7000,
                sightdistance=680,
                col_offset_y=38,
                col_scale_xz=60,
                col_scale_y=76,
                explodeas="mediumBuildingexplosiongeneric",
                customparams={
                    "moba_role": "turret",
                    "moba_tier": "nexus",
                    "moba_structure": "1",
                    "bounty_metal": "350",
                },
                weapon_block=_make_turret_bolt_weapon(
                    name="Nexus Guardian Beam-Bolt",
                    def_key="moba_turret_nexus_bolt",
                    w_range=560,
                    reloadtime=1.0,
                    damage=270,
                    thickness=6.4,
                    velocity=1400,
                    soundstart="lasrmas2",
                ),
            ),
            "lus": _make_turret_lus(
                extra_pieces=("ring_lower", "ring_upper"),
                extra_create=(
                    "Spin(ring_lower, y_axis, math.rad(34))",
                    "Spin(ring_upper, y_axis, math.rad(-48))",
                ),
                extra_explode=("ring_lower", "ring_upper"),
            ),
        },
    ]


# ---------------------------------------------------------------------------
# Public Entry Point
# ---------------------------------------------------------------------------

def build_all(pack_dir: Path, preview_out: Optional[Path] = None) -> List[dict]:
    """Generate all 7 Summoner's Rift structure bundles and optional dual-team showcase sheet."""
    pack_dir = Path(pack_dir)
    specs = _get_structure_specs()
    results: List[dict] = []
    cards = []

    for spec in specs:
        unit_id = spec["id"]
        root, radius, height, mid = spec["builder"]()
        bundle = write_unit_bundle(
            pack_dir=pack_dir,
            unit_id=unit_id,
            root=root,
            radius=radius,
            height=height,
            mid=mid,
            tex_cfg=spec["tex_cfg"],
            unitdef_lua=spec["unitdef"],
            lus_lua=spec["lus"],
            icon_accent_rgb=spec["icon_accent_rgb"],
            badge=spec["badge"],
        )
        v = bundle["validation"]
        rel_files = [
            str(bundle[k].relative_to(pack_dir).as_posix())
            for k in ("s3o", "tex1", "tex2", "dds", "unitdef", "lus")
        ]
        results.append(
            {
                "id": unit_id,
                "name": spec["name"],
                "kind": "building",
                "category": spec["category"],
                "description": spec["description"],
                "files": rel_files,
                "vertices": v["vertices"],
                "triangles": v["triangles"],
                "pieces": len(v["pieces"]),
                "radius": v["radius"],
                "height": v["height"],
            }
        )
        print(f"  [{unit_id}] {v['summary']}")

        if preview_out is not None:
            cards.append(
                render_model_card(
                    root=root,
                    tex1_path=bundle["tex1"],
                    tex2_path=bundle["tex2"],
                    accent_rgb=spec["icon_accent_rgb"],
                    title=f"{spec['name']}  ({unit_id})",
                    subtitle=f"{v['triangles']} tris  |  {len(v['pieces'])} pieces  |  r={radius:.0f}  h={height:.0f}",
                    size=(540, 360),
                    yaw_deg=spec["yaw_deg"],
                    pitch_deg=spec["pitch_deg"],
                    dual_team=True,
                )
            )

    if preview_out is not None:
        sheet_path = render_showcase_sheet(
            cards=cards,
            out_path=Path(preview_out),
            title="SUMMONER'S RIFT — STRUCTURES SHOWCASE (BLUE | RED)",
            subtitle="Hextech & Sentinel stone architecture with dynamic BAR teamcolor modulation (2x SSAA software render)",
            cols=2,
        )
        print(f"  [showcase] wrote {sheet_path}")

    return results


if __name__ == "__main__":
    print(f"Building Summoner's Rift structures into {DEFAULT_PACK_DIR} ...")
    build_all(DEFAULT_PACK_DIR, preview_out=DEFAULT_PREVIEW_OUT)
    print("Done.")
