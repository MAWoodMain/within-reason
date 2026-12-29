#!/usr/bin/env python3
"""
Summoner's Rift MOBA Structure Asset Builder for Within Reason (BAR / RecoilEngine).

Generates all 8 iconic lane & base structures under `mutators/moba-rift/`:
  1. `zzz_moba_nexus`        - Nexus (10x10)
  2. `zzz_moba_fountain`     - Nexus Obelisk / Fountain Dais (4x4, non-blocking)
  3. `zzz_moba_inhibitor`    - Inhibitor (4x4)
  4. `zzz_moba_turret_t1`    - Outer Turret, Tier 1 (4x4)
  5. `zzz_moba_turret_t2`    - Inner Turret, Tier 2 (4x4)
  6. `zzz_moba_turret_t3`    - Inhibitor Turret, Tier 3 (4x4)
  7. `zzz_moba_turret_nexus` - Nexus Turret (4x4)
  8. `zzz_moba_ward`         - Stealth Ward / Perimeter Camera (1x1, non-blocking)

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
    center: Vec3 = (0.0, 0.0, 0.0),
) -> None:
    """Add a compact stepped metallic collar sandwiching a glowing arcane seam."""
    ym1 = y_bot + (y_top - y_bot) * 0.34
    ym2 = y_bot + (y_top - y_bot) * 0.66
    piece.add_prism(sides, r_main, r_main * 1.03, y_bot, ym1, center=center, uv_side=UV_METAL, uv_cap=UV_METAL, phase=phase)
    piece.add_prism(sides, r_glow, r_glow, ym1, ym2, center=center, uv_side=UV_GLOW, uv_cap=UV_GLOW, phase=phase)
    piece.add_prism(sides, r_main * 1.03, r_main * 0.96, ym2, y_top, center=center, uv_side=UV_METAL, uv_cap=UV_TEAM, phase=phase)


def _add_poly_slab(
    piece: PieceMesh,
    pts_xz: Sequence[Tuple[float, float]],
    y_bot: float,
    y_top: float,
    uv_side: UVRect = UV_PRIMARY,
    uv_top: Optional[UVRect] = None,
    uv_bot: Optional[UVRect] = None,
    center_xz: Optional[Tuple[float, float]] = None,
) -> None:
    """Extrude a star-shaped 2D XZ polygon vertically from y_bot to y_top with outward winding."""
    n = len(pts_xz)
    if n < 3:
        return
    uv_top = uv_top or uv_side
    uv_bot = uv_bot or uv_side
    if center_xz is None:
        cx = sum(p[0] for p in pts_xz) / n
        cz = sum(p[1] for p in pts_xz) / n
    else:
        cx, cz = center_xz

    c_bot = (cx, y_bot, cz)
    c_top = (cx, y_top, cz)
    centroid = (cx, 0.5 * (y_bot + y_top), cz)

    tu0, tv0, tu1, tv1 = uv_top
    tuc, tvc = 0.5 * (tu0 + tu1), 0.5 * (tv0 + tv1)
    bu0, bv0, bu1, bv1 = uv_bot
    buc, bvc = 0.5 * (bu0 + bu1), 0.5 * (bv0 + bv1)
    su0, sv0, su1, sv1 = uv_side

    for i in range(n):
        j = (i + 1) % n
        x0, z0 = pts_xz[i]
        x1, z1 = pts_xz[j]
        pb0 = (x0, y_bot, z0)
        pb1 = (x1, y_bot, z1)
        pt0 = (x0, y_top, z0)
        pt1 = (x1, y_top, z1)
        piece.add_tri(c_top, pt0, pt1, (tuc, tvc), (tu0, tv1), (tu1, tv1), (0.0, 1.0, 0.0))
        piece.add_tri(c_bot, pb1, pb0, (buc, bvc), (bu0, bv1), (bu1, bv1), (0.0, -1.0, 0.0))
        fc = (0.5 * (x0 + x1), 0.5 * (y_bot + y_top), 0.5 * (z0 + z1))
        ua = su0 + (su1 - su0) * (i / n)
        ub = su0 + (su1 - su0) * ((i + 1) / n)
        piece.add_quad(pb0, pb1, pt1, pt0, (ua, sv0, ub, sv1), _v_sub(fc, centroid))


def _add_curved_wall_arc(
    piece: PieceMesh,
    center_xz: Tuple[float, float],
    r_in: float,
    r_out: float,
    y_bot: float,
    y_top: float,
    ang_start_deg: float,
    ang_end_deg: float,
    segments: int,
    taper_in: float = 0.0,
    uv_outer: UVRect = UV_PRIMARY,
    uv_inner: UVRect = UV_PRIMARY,
    uv_top: UVRect = UV_METAL,
    uv_cap: UVRect = UV_METAL,
) -> None:
    """Build a watertight curved amphitheater wall arc spanning ang_start_deg..ang_end_deg."""
    cx, cz = center_xz
    stations = []
    for i in range(segments + 1):
        t = i / segments
        ang = math.radians(ang_start_deg + (ang_end_deg - ang_start_deg) * t)
        ca, sa = math.cos(ang), math.sin(ang)
        p_ib = (cx + r_in * ca, y_bot, cz + r_in * sa)
        p_ob = (cx + r_out * ca, y_bot, cz + r_out * sa)
        p_ot = (cx + (r_out - taper_in) * ca, y_top, cz + (r_out - taper_in) * sa)
        p_it = (cx + (r_in + taper_in) * ca, y_top, cz + (r_in + taper_in) * sa)
        mid = (cx + 0.5 * (r_in + r_out) * ca, 0.5 * (y_bot + y_top), cz + 0.5 * (r_in + r_out) * sa)
        stations.append((p_ib, p_ob, p_ot, p_it, mid))

    for i in range(segments):
        a = stations[i]
        b = stations[i + 1]
        seg_c = _v_scale(_v_add(a[4], b[4]), 0.5)
        for q0, q1, q2, q3, uvr in [
            (a[1], b[1], b[2], a[2], uv_outer),
            (b[0], a[0], a[3], b[3], uv_inner),
            (a[2], b[2], b[3], a[3], uv_top),
            (a[0], b[0], b[1], a[1], uv_cap),
        ]:
            fc = _v_scale(_v_add(_v_add(q0, q1), _v_add(q2, q3)), 0.25)
            piece.add_quad(q0, q1, q2, q3, uvr, _v_sub(fc, seg_c))

    # End caps
    a0, a1 = stations[0], stations[1]
    piece.add_quad(a0[0], a0[3], a0[2], a0[1], uv_cap, _v_sub(a0[4], a1[4]))
    be, bp = stations[-1], stations[-2]
    piece.add_quad(be[0], be[1], be[2], be[3], uv_cap, _v_sub(be[4], bp[4]))


def _rotate_piece_tree_y(piece: PieceMesh, rad: float, rotate_self_offset: bool = False) -> None:
    """Rotate a PieceMesh hierarchy's vertices, normals, and child offsets around the Y axis."""
    if rotate_self_offset:
        piece.offset = _rot_y(piece.offset, rad)
    new_verts = []
    for vx, vy, vz, nx, ny, nz, u, v in piece.vertices:
        rx, ry, rz = _rot_y((vx, vy, vz), rad)
        rnx, rny, rnz = _rot_y((nx, ny, nz), rad)
        new_verts.append((rx, ry, rz, rnx, rny, rnz, u, v))
    piece.vertices = new_verts
    for child in piece.children:
        _rotate_piece_tree_y(child, rad, rotate_self_offset=True)


def _scale_piece_tree(
    piece: PieceMesh,
    sx: float,
    sy: Optional[float] = None,
    sz: Optional[float] = None,
    scale_self_offset: bool = False,
) -> None:
    """Scale a PieceMesh hierarchy's vertices, normals (inverse-transpose), and child offsets."""
    if sy is None:
        sy = sx
    if sz is None:
        sz = sx
    if scale_self_offset:
        piece.offset = (piece.offset[0] * sx, piece.offset[1] * sy, piece.offset[2] * sz)
    inv_x, inv_y, inv_z = 1.0 / sx, 1.0 / sy, 1.0 / sz
    new_verts = []
    for vx, vy, vz, nx, ny, nz, u, v in piece.vertices:
        nnx, nny, nnz = nx * inv_x, ny * inv_y, nz * inv_z
        nlen = math.sqrt(nnx * nnx + nny * nny + nnz * nnz)
        if nlen > 1e-8:
            nnx, nny, nnz = nnx / nlen, nny / nlen, nnz / nlen
        new_verts.append((vx * sx, vy * sy, vz * sz, nnx, nny, nnz, u, v))
    piece.vertices = new_verts
    for child in piece.children:
        _scale_piece_tree(child, sx, sy, sz, scale_self_offset=True)


def _scale_piece_only(piece: PieceMesh, sx: float, sy: float, sz: float) -> None:
    """Scale only a single PieceMesh's local vertices (not its children)."""
    inv_x, inv_y, inv_z = 1.0 / sx, 1.0 / sy, 1.0 / sz
    new_verts = []
    for vx, vy, vz, nx, ny, nz, u, v in piece.vertices:
        nnx, nny, nnz = nx * inv_x, ny * inv_y, nz * inv_z
        nlen = math.sqrt(nnx * nnx + nny * nny + nnz * nnz)
        if nlen > 1e-8:
            nnx, nny, nnz = nnx / nlen, nny / nlen, nnz / nlen
        new_verts.append((vx * sx, vy * sy, vz * sz, nnx, nny, nnz, u, v))
    piece.vertices = new_verts


def _lift_piece_tree_y(piece: PieceMesh, dy: float) -> None:
    """Shift a piece's vertices and direct children's Y offsets upward by dy."""
    piece.vertices = [
        (vx, vy + dy, vz, nx, ny, nz, u, v)
        for vx, vy, vz, nx, ny, nz, u, v in piece.vertices
    ]
    for child in piece.children:
        child.offset = (child.offset[0], child.offset[1] + dy, child.offset[2])


# ---------------------------------------------------------------------------
# 1. Monumental Nexus (zzz_moba_nexus) — Footprint 10x10, radius ~84, height ~118
# ---------------------------------------------------------------------------

def build_nexus() -> Tuple[PieceMesh, float, float, Vec3]:
    """Monumental 1.85x LoL Nexus: terraced marble plaza, 8 bollards, 4 arches, dual halos, giant crystal."""
    base = PieceMesh("base", (0.0, 0.0, 0.0))
    oct_phase = math.pi / 8.0

    # Grand wide terraced octagonal stone/marble plaza base (r ~ 76..82)
    base.add_prism(8, 82.0, 78.0, 0.0, 7.6, uv_side=UV_PRIMARY, uv_cap=UV_PRIMARY, phase=oct_phase)
    # Beveled perimeter metal coping lip ring
    base.add_ring(8, major_r=76.5, minor_rx=5.6, minor_ry=2.6, center=(0.0, 7.6, 0.0), uv_outer=UV_METAL, uv_inner=UV_GLOW, uv_cap=UV_METAL)
    # Inlaid glowing arcane ring groove #1
    base.add_prism(16, 73.2, 73.2, 7.4, 9.4, uv_side=UV_GLOW, uv_cap=UV_GLOW)
    # Mid marble terrace
    base.add_prism(8, 70.0, 63.0, 9.2, 16.6, uv_side=UV_PRIMARY, uv_cap=UV_TEAM, phase=oct_phase)
    # Inlaid glowing arcane ring groove #2 (framing upper sanctum)
    base.add_ring(16, major_r=57.8, minor_rx=4.4, minor_ry=1.6, center=(0.0, 16.9, 0.0), uv_outer=UV_METAL, uv_inner=UV_GLOW, uv_cap=UV_GLOW)
    base.add_prism(16, 55.6, 55.6, 16.4, 17.8, uv_side=UV_GLOW, uv_cap=UV_GLOW)
    # Upper sanctum dais
    base.add_prism(8, 52.8, 44.5, 16.6, 24.4, uv_side=UV_TEAM, uv_cap=UV_PRIMARY, phase=oct_phase)
    # Central bronze crystal cradle bowl & luminous emitter pool
    base.add_prism(8, 33.0, 26.5, 24.4, 30.2, uv_side=UV_METAL, uv_cap=UV_METAL, phase=oct_phase)
    base.add_ring(16, major_r=26.6, minor_rx=4.0, minor_ry=2.6, center=(0.0, 29.8, 0.0), uv_outer=UV_METAL, uv_inner=UV_GLOW, uv_cap=UV_TEAM)
    base.add_prism(12, 22.8, 21.4, 29.6, 32.0, uv_side=UV_GLOW, uv_cap=UV_GLOW)

    # 8 armored perimeter plinth bollards flanking the 4 cardinal stairways and 4 corner piers
    for k in range(8):
        ang = 22.5 + 45.0 * k
        ang_r = math.radians(ang)
        bx, bz = 75.0 * math.cos(ang_r), 75.0 * math.sin(ang_r)
        tf = _yaw_tf(ang)
        # Heavy sloped armored plinth base seated cleanly at y=0
        base.add_prism(8, 5.4, 4.4, 0.0, 9.5, center=(bx, 0.0, bz), uv_side=UV_PRIMARY, uv_cap=UV_METAL, phase=ang_r)
        base.add_prism(8, 4.8, 3.6, 9.5, 15.6, center=(bx, 0.0, bz), uv_side=UV_TEAM, uv_cap=UV_METAL, phase=ang_r)
        # Bronze crown bezel & glowing sentinel lantern crystal
        base.add_prism(6, 4.0, 3.4, 15.6, 17.8, center=(bx, 0.0, bz), uv_side=UV_METAL, uv_cap=UV_METAL, phase=ang_r)
        base.add_octahedron(2.6, 4.4, center=(bx, 22.0, bz), uv_rect=UV_GLOW)
        # Radial spur fin anchoring bollard into outer terrace edge
        base.add_tapered_box(
            -2.4, 2.4, 64.0, 74.0, 0.0,
            -1.6, 1.6, 60.0, 71.0, 12.2,
            uv_side=UV_METAL, uv_top=UV_TEAM, uv_front=UV_PRIMARY, transform=tf,
        )

    # 4 cardinal lane-approach stairways with glowing side rails
    for k in range(4):
        tf = _yaw_tf(90.0 * k)
        for step in range(4):
            z0 = 47.0 + step * 8.4
            z1 = z0 + 10.2
            yt = 21.0 - step * 4.8
            base.add_box(-14.0, 14.0, 0.0, yt, z0, z1, uv_side=UV_PRIMARY, uv_top=UV_PRIMARY, uv_front=UV_TEAM, transform=tf)
        for sx in (-1.0, 1.0):
            x0, x1 = (13.4, 17.6) if sx > 0 else (-17.6, -13.4)
            base.add_tapered_box(x0, x1, 44.0, 81.8, 0.0, x0, x1, 42.5, 71.5, 15.8, uv_side=UV_METAL, uv_top=UV_TEAM, uv_front=UV_METAL, transform=tf)
            rx0, rx1 = (14.6, 16.4) if sx > 0 else (-16.4, -14.6)
            base.add_tapered_box(rx0, rx1, 46.0, 78.0, 5.2, rx0, rx1, 44.2, 69.5, 16.8, uv_side=UV_GLOW, uv_top=UV_GLOW, uv_front=UV_GLOW, transform=tf)

    # 4 sweeping monumental gilded buttress arches arching up to y ~ 106.5
    # Inner face stays >= 59.5 through y=48..84 so outer halo ring (max r ~ 56.8) clears cleanly!
    arch_waypoints = [
        (73.0, 22.0, 8.2, 6.6),
        (76.5, 38.0, 7.4, 5.8),
        (75.0, 54.0, 6.6, 5.2),
        (70.5, 70.0, 5.8, 4.6),
        (64.5, 84.0, 5.0, 4.0),
        (48.0, 96.2, 4.2, 3.2),
        (29.0, 103.5, 3.2, 2.4),
        (17.5, 106.5, 2.2, 1.6),
    ]
    for k in range(4):
        ang = 45.0 + 90.0 * k
        tf = _yaw_tf(ang)
        # Heavy corner anchor pier
        base.add_tapered_box(
            -10.8, 10.8, 60.5, 83.2, 0.0,
            -8.6, 8.6, 62.0, 79.0, 27.0,
            uv_side=UV_PRIMARY, uv_top=UV_METAL, uv_front=UV_TEAM, transform=tf,
        )
        # Flanking buttress shoulder cheek fins
        base.add_tapered_box(
            -12.8, 12.8, 70.0, 81.8, 0.0,
            -9.8, 9.8, 68.5, 76.5, 19.6,
            uv_side=UV_METAL, uv_top=UV_TEAM, uv_front=UV_PRIMARY, transform=tf,
        )
        # Pier finial spire outside the arch curve
        ang_r = math.radians(ang)
        px, pz = 78.8 * math.cos(ang_r), 78.8 * math.sin(ang_r)
        base.add_cone(4, 5.6, 24.5, 45.5, center=(px, 0.0, pz), uv_side=UV_METAL, uv_cap=UV_TEAM, phase=ang_r)
        base.add_octahedron(3.4, 5.2, center=(px, 47.6, pz), uv_rect=UV_GLOW)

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
        # Dark-metal dorsal crest spine nested flush along the arch exterior
        _add_swept_radial_arch(
            base,
            angle_deg=ang,
            waypoints=[
                (79.4, 22.8, 2.1, 2.3),
                (82.0, 38.4, 1.9, 2.1),
                (79.8, 54.4, 1.75, 1.9),
                (74.8, 70.6, 1.55, 1.7),
                (68.2, 84.8, 1.35, 1.5),
                (51.4, 97.4, 1.15, 1.3),
                (32.5, 104.8, 0.9, 1.0),
            ],
            uv_outer=UV_METAL,
            uv_side=UV_METAL,
            uv_inner=UV_METAL,
            uv_cap=UV_METAL,
        )

    # Massive rotating outer Hextech halo ring (r = 52, child of base at y=66)
    ring_outer = PieceMesh("ring_outer", (0.0, 66.0, 0.0))
    tilt_out = lambda p: _rot_x(p, math.radians(16.0))
    ring_outer.add_ring(
        20, major_r=52.0, minor_rx=5.4, minor_ry=4.4,
        uv_outer=UV_TEAM, uv_inner=UV_GLOW, uv_cap=UV_METAL,
        transform=tilt_out,
    )
    for k in range(4):
        ang_r = math.radians(90.0 * k)
        cx, cz = 52.0 * math.cos(ang_r), 52.0 * math.sin(ang_r)
        ring_outer.add_octahedron(4.2, 5.2, center=(cx, 0.0, cz), uv_rect=UV_GLOW, transform=tilt_out)
        ring_outer.add_box(
            -4.4, 4.4, -3.4, 3.4, 47.4, 56.6,
            uv_side=UV_METAL, uv_top=UV_TEAM, transform=lambda p, a=ang_r: tilt_out(_rot_y(p, a)),
        )

    # Counter-rotating inner Hextech halo ring (r = 38, child of base at y=70)
    ring_inner = PieceMesh("ring_inner", (0.0, 70.0, 0.0))
    tilt_in = lambda p: _rot_z(p, math.radians(-24.0))
    ring_inner.add_ring(
        20, major_r=38.0, minor_rx=4.2, minor_ry=3.6,
        uv_outer=UV_METAL, uv_inner=UV_GLOW, uv_cap=UV_TEAM,
        transform=tilt_in,
    )
    for k in range(4):
        ang_r = math.radians(45.0 + 90.0 * k)
        p0 = tilt_in((36.2 * math.cos(ang_r), 0.0, 36.2 * math.sin(ang_r)))
        p1 = tilt_in((28.2 * math.cos(ang_r), 0.0, 28.2 * math.sin(ang_r)))
        ring_inner.add_blade(p0, p1, width=4.6, thickness=2.4, normal_hint=(0.0, 1.0, 0.0), uv_rect=UV_TEAM)

    # Giant hovering multi-faceted crystal core (y = 72, radius ~ 22, half_height ~ 32)
    crystal = PieceMesh("crystal", (0.0, 72.0, 0.0))
    _add_bipyramid(crystal, 6, radius=21.8, h_top=33.0, h_bot=30.5, uv_rect=UV_GLOW, phase=0.0)
    _add_bipyramid(crystal, 4, radius=17.8, h_top=26.5, h_bot=24.5, uv_rect=UV_GLOW, phase=math.pi / 4.0)
    # Equatorial bronze diamond clasp
    crystal.add_ring(6, major_r=20.8, minor_rx=2.8, minor_ry=3.0, center=(0.0, 0.0, 0.0), uv_outer=UV_METAL, uv_inner=UV_GLOW, uv_cap=UV_TEAM)
    # 4 orbiting mini crystal shards rotating with core
    for k in range(4):
        ang_r = math.radians(90.0 * k)
        sx, sz = 24.4 * math.cos(ang_r), 24.4 * math.sin(ang_r)
        sy = 7.4 if (k % 2 == 0) else -6.8
        crystal.add_octahedron(3.6, 8.0, center=(sx, sy, sz), uv_rect=UV_GLOW)
    # Floating apex zenith diamond reaching y = 72 + 39 + 7 = 118.0
    crystal.add_octahedron(5.0, 7.0, center=(0.0, 39.0, 0.0), uv_rect=UV_GLOW)

    # Scale Nexus to heroic LoL scale (~228 elmos wide, ~218 elmos tall, footprint 14x14)
    # Keep halo rings circular (uniform 1.45x) while elevating arches & crystal to ~218 elmos.
    _scale_piece_only(base, 1.40, 1.80, 1.40)

    ring_outer.offset = (0.0, 118.0, 0.0)
    _scale_piece_tree(ring_outer, 1.45, 1.45, 1.45)

    ring_inner.offset = (0.0, 126.0, 0.0)
    _scale_piece_tree(ring_inner, 1.45, 1.45, 1.45)

    crystal.offset = (0.0, 132.0, 0.0)
    _scale_piece_tree(crystal, 1.50, 1.78, 1.50)

    base.children = [ring_outer, ring_inner, crystal]
    return base, 122.0, 218.0, (0.0, 108.0, 0.0)


# ---------------------------------------------------------------------------
# 2. Grand LoL Fountain Sanctuary & Obelisk (zzz_moba_fountain) — 12x12 non-blocking
# ---------------------------------------------------------------------------

def build_fountain() -> Tuple[PieceMesh, float, float, Vec3]:
    """
    Monumental True-LoL-Scale Fountain Sanctuary (~430 elmos across, obelisk h~188).

    Built with front = +Z (wide ceremonial steps toward Nexus) and back = -Z (towering
    Nexus Obelisk & 7-pillar semicircular colonnade), then rotated -45 deg around Y so:
      - Red Side (facing = 0, identity) looks SW (-0.707, 0, +0.707) toward Red Nexus
      - Blue Side (facing = 2, 180 deg) looks NE (+0.707, 0, -0.707) toward Blue Nexus
    """
    base = PieceMesh("base", (0.0, 0.0, 0.0))

    # --- 1. Massive low-profile Chamfered Octagonal Marble & Obsidian Plaza (r = 215, y = 0..4.5) ---
    plaza_outer: List[Tuple[float, float]] = []
    # Sweeping back semicircle centered at (0, 0), radius 215 (-180 deg -> 0 deg)
    for i in range(25):
        ang = math.radians(-180.0 + (180.0 * i) / 24.0)
        plaza_outer.append((215.0 * math.cos(ang), 215.0 * math.sin(ang)))
    # Chamfered octagonal front apron opening cleanly toward Nexus (+Z)
    plaza_outer.extend([
        (206.0, 62.0),
        (178.0, 120.0),
        (124.0, 160.0),
        (-124.0, 160.0),
        (-178.0, 120.0),
        (-206.0, 62.0),
    ])
    _add_poly_slab(
        base, plaza_outer, 0.0, 2.2,
        uv_side=UV_METAL, uv_top=UV_METAL, uv_bot=UV_METAL, center_xz=(0.0, 0.0),
    )

    plaza_mid: List[Tuple[float, float]] = []
    for i in range(25):
        ang = math.radians(-180.0 + (180.0 * i) / 24.0)
        plaza_mid.append((208.5 * math.cos(ang), 208.5 * math.sin(ang)))
    plaza_mid.extend([
        (199.0, 60.0),
        (172.0, 116.0),
        (119.0, 156.0),
        (-119.0, 156.0),
        (-172.0, 116.0),
        (-199.0, 60.0),
    ])
    _add_poly_slab(
        base, plaza_mid, 2.2, 3.25,
        uv_side=UV_TEAM, uv_top=UV_TEAM, uv_bot=UV_METAL, center_xz=(0.0, 0.0),
    )

    plaza_inner: List[Tuple[float, float]] = []
    for i in range(25):
        ang = math.radians(-180.0 + (180.0 * i) / 24.0)
        plaza_inner.append((202.0 * math.cos(ang), 202.0 * math.sin(ang)))
    plaza_inner.extend([
        (192.0, 57.0),
        (165.0, 111.0),
        (113.0, 151.0),
        (-113.0, 151.0),
        (-165.0, 111.0),
        (-192.0, 57.0),
    ])
    _add_poly_slab(
        base, plaza_inner, 3.25, 4.5,
        uv_side=UV_PRIMARY, uv_top=UV_PRIMARY, uv_bot=UV_PRIMARY, center_xz=(0.0, 0.0),
    )

    # Flush dark-obsidian radial floor inlay bands on the marble dais
    for k in range(8):
        ang_r = math.radians(22.5 + 45.0 * k)
        tf = lambda p, a=ang_r: _rot_y(p, a)
        base.add_box(-3.6, 3.6, 4.35, 4.66, 86.0, 184.0, uv_side=UV_METAL, uv_top=UV_METAL, uv_front=UV_METAL, transform=tf)
        base.add_box(-1.2, 1.2, 4.45, 4.74, 88.0, 182.0, uv_side=UV_GLOW, uv_top=UV_GLOW, uv_front=UV_GLOW, transform=tf)

    # --- 2. Wide 3-Tier Ceremonial Descending Steps on Front (+Z, width ~190..216 elmos) ---
    step_specs = [
        (95.0, 155.0, 174.0, 3.45),
        (102.0, 172.0, 192.0, 2.30),
        (109.0, 190.0, 210.0, 1.15),
    ]
    for hw, z0, z1, yt in step_specs:
        base.add_box(-hw, hw, 0.0, yt, z0, z1, uv_side=UV_PRIMARY, uv_top=UV_PRIMARY, uv_front=UV_TEAM)
        # Luminous gold/arcane riser accent strip along step front edge
        base.add_box(
            -(hw - 3.5), hw - 3.5, max(0.0, yt - 0.45), yt + 0.12, z1 - 1.8, z1 + 0.25,
            uv_side=UV_GLOW, uv_top=UV_GLOW, uv_front=UV_GLOW,
        )

    # Sculpted flanking stair cheek curbs + twin stair-foot sentinel lantern bollards
    for sx in (-1.0, 1.0):
        x0, x1 = (95.0, 114.0) if sx > 0 else (-114.0, -95.0)
        base.add_tapered_box(
            x0, x1, 148.0, 210.0, 0.0,
            x0 * 0.99, x1 * 0.99, 144.0, 198.0, 14.2,
            uv_side=UV_PRIMARY, uv_top=UV_METAL, uv_front=UV_TEAM,
        )
        gx0, gx1 = (101.0, 108.0) if sx > 0 else (-108.0, -101.0)
        base.add_tapered_box(
            gx0, gx1, 150.0, 203.0, 4.0,
            gx0, gx1, 146.5, 195.0, 15.0,
            uv_side=UV_GLOW, uv_top=UV_GLOW, uv_front=UV_GLOW,
        )
        bx = 105.0 * sx
        base.add_prism(8, 9.2, 7.2, 0.0, 20.5, center=(bx, 0.0, 204.0), uv_side=UV_METAL, uv_cap=UV_TEAM, phase=math.pi / 8.0)
        base.add_prism(8, 7.6, 9.4, 20.5, 24.0, center=(bx, 0.0, 204.0), uv_side=UV_TEAM, uv_cap=UV_METAL, phase=math.pi / 8.0)
        _add_bipyramid(base, 6, radius=5.2, h_top=8.8, h_bot=3.8, center=(bx, 28.5, 204.0), uv_rect=UV_GLOW)

    # --- 3. Inlaid Floor Summoning Ring & 5 Commander Spawn Medallions (flush y = 4.6..5.2) ---
    ring_c = (0.0, 4.78, 6.0)
    base.add_ring(32, major_r=86.0, minor_rx=7.5, minor_ry=0.75, center=ring_c, uv_outer=UV_METAL, uv_inner=UV_TEAM, uv_cap=UV_METAL)
    base.add_ring(32, major_r=78.5, minor_rx=6.8, minor_ry=0.92, center=(0.0, 4.86, 6.0), uv_outer=UV_GLOW, uv_inner=UV_GLOW, uv_cap=UV_GLOW)
    base.add_ring(28, major_r=70.5, minor_rx=3.8, minor_ry=0.72, center=ring_c, uv_outer=UV_METAL, uv_inner=UV_GLOW, uv_cap=UV_METAL)
    base.add_ring(24, major_r=46.0, minor_rx=4.5, minor_ry=0.82, center=(0.0, 4.84, 6.0), uv_outer=UV_GLOW, uv_inner=UV_GLOW, uv_cap=UV_GLOW)
    # Central sanctuary crest medallion
    base.add_prism(12, 26.0, 23.5, 4.4, 5.05, center=(0.0, 0.0, 6.0), uv_side=UV_METAL, uv_cap=UV_TEAM)
    base.add_prism(8, 13.5, 12.2, 4.85, 5.22, center=(0.0, 0.0, 6.0), uv_side=UV_GLOW, uv_cap=UV_GLOW, phase=math.pi / 8.0)
    # 8 radial glowing rune spokes inside summoning circle
    for k in range(8):
        ang_r = math.radians(45.0 * k)
        tf = lambda p, a=ang_r: _v_add(_rot_y(p, a), (0.0, 0.0, 6.0))
        base.add_box(-2.0, 2.0, 4.55, 5.02, 25.0, 74.5, uv_side=UV_GLOW, uv_top=UV_GLOW, uv_front=UV_GLOW, transform=tf)

    # 5 Iconic LoL Commander Spawn Medallions in forward-facing semicircle arc (r = 112 toward +Z)
    for deg_off in (-56.0, -28.0, 0.0, 28.0, 56.0):
        ang_r = math.radians(deg_off)
        mx = 112.0 * math.sin(ang_r)
        mz = 112.0 * math.cos(ang_r)
        base.add_ring(16, major_r=16.0, minor_rx=3.8, minor_ry=0.68, center=(mx, 4.80, mz), uv_outer=UV_METAL, uv_inner=UV_TEAM, uv_cap=UV_METAL)
        base.add_prism(12, 13.4, 12.6, 4.50, 4.96, center=(mx, 0.0, mz), uv_side=UV_TEAM, uv_cap=UV_TEAM)
        base.add_prism(8, 9.6, 9.0, 4.75, 5.16, center=(mx, 0.0, mz), uv_side=UV_GLOW, uv_cap=UV_GLOW, phase=math.pi / 8.0)

    # --- 4. Sweeping Rear Semicircular Colonnade Amphitheater (7 Fluted Marble Pillars + Entablature) ---
    wall_c = (0.0, 0.0)
    # Low rear perimeter marble parapet wall
    _add_curved_wall_arc(
        base, wall_c, r_in=191.0, r_out=209.0, y_bot=0.0, y_top=22.0,
        ang_start_deg=-168.0, ang_end_deg=-12.0, segments=20, taper_in=1.6,
        uv_outer=UV_PRIMARY, uv_inner=UV_PRIMARY, uv_top=UV_TEAM, uv_cap=UV_METAL,
    )
    # Glowing inner arcane channel along rear parapet wall
    _add_curved_wall_arc(
        base, wall_c, r_in=189.6, r_out=192.2, y_bot=11.5, y_top=14.8,
        ang_start_deg=-166.0, ang_end_deg=-14.0, segments=20,
        uv_outer=UV_GLOW, uv_inner=UV_GLOW, uv_top=UV_GLOW, uv_cap=UV_GLOW,
    )
    # Dark obsidian-bronze upper parapet coping rail
    _add_curved_wall_arc(
        base, wall_c, r_in=190.5, r_out=210.0, y_bot=21.8, y_top=26.4,
        ang_start_deg=-169.0, ang_end_deg=-11.0, segments=20,
        uv_outer=UV_METAL, uv_inner=UV_METAL, uv_top=UV_METAL, uv_cap=UV_METAL,
    )
    # Raised inner rear throne sanctuary wall behind the Obelisk
    _add_curved_wall_arc(
        base, wall_c, r_in=193.0, r_out=211.0, y_bot=26.0, y_top=44.0,
        ang_start_deg=-122.0, ang_end_deg=-58.0, segments=10, taper_in=1.2,
        uv_outer=UV_PRIMARY, uv_inner=UV_TEAM, uv_top=UV_METAL, uv_cap=UV_METAL,
    )

    # 7 tall fluted marble pillars with gilded capitals & inward-facing sanctuary banners
    pillar_angles = [-162.0, -138.0, -114.0, -90.0, -66.0, -42.0, -18.0]
    for idx, ang_deg in enumerate(pillar_angles):
        ang_r = math.radians(ang_deg)
        px = 196.0 * math.cos(ang_r)
        pz = 196.0 * math.sin(ang_r)
        is_center = (idx == 3)
        rad_s = 1.18 if is_center else 1.0

        # Heavy octagonal stepped plinth
        base.add_prism(8, 15.2 * rad_s, 12.6 * rad_s, 0.0, 12.0, center=(px, 0.0, pz), uv_side=UV_PRIMARY, uv_cap=UV_METAL, phase=ang_r)
        base.add_prism(8, 12.4 * rad_s, 10.6 * rad_s, 12.0, 20.0, center=(px, 0.0, pz), uv_side=UV_METAL, uv_cap=UV_TEAM, phase=ang_r)

        # Tall fluted marble shaft (12-sided column + 4 vertical pilaster ribs + glowing collar)
        base.add_prism(12, 9.6 * rad_s, 8.2 * rad_s, 20.0, 94.0, center=(px, 0.0, pz), uv_side=UV_PRIMARY, uv_cap=UV_METAL, phase=ang_r)
        _add_crystal_band_collar(base, 54.0, 60.0, r_main=9.8 * rad_s, r_glow=9.2 * rad_s, sides=8, phase=ang_r, center=(px, 0.0, pz))
        for fl in range(4):
            fl_r = ang_r + math.radians(90.0 * fl)
            ftf = lambda p, x=px, z=pz, a=fl_r: _v_add(_rot_y(p, a), (x, 0.0, z))
            base.add_tapered_box(
                -1.8 * rad_s, 1.8 * rad_s, 7.6 * rad_s, 10.6 * rad_s, 20.0,
                -1.3 * rad_s, 1.3 * rad_s, 6.4 * rad_s, 9.0 * rad_s, 93.0,
                uv_side=UV_METAL, uv_top=UV_TEAM, uv_front=UV_TEAM, transform=ftf,
            )

        # Flared gilded capital supporting entablature arch
        base.add_prism(8, 8.4 * rad_s, 14.6 * rad_s, 93.0, 104.5, center=(px, 0.0, pz), uv_side=UV_TEAM, uv_cap=UV_METAL, phase=ang_r)
        base.add_prism(8, 15.2 * rad_s, 15.2 * rad_s, 104.0, 107.5, center=(px, 0.0, pz), uv_side=UV_METAL, uv_cap=UV_METAL, phase=ang_r)

        # Finial lantern spire crowning the entablature above every pillar
        fin_h = 26.0 if is_center else 18.0
        base.add_prism(6, 7.8 * rad_s, 5.2 * rad_s, 118.0, 118.0 + fin_h * 0.55, center=(px, 0.0, pz), uv_side=UV_METAL, uv_cap=UV_TEAM, phase=ang_r)
        _add_bipyramid(base, 6, radius=5.6 * rad_s, h_top=fin_h * 0.65, h_bot=4.2, center=(px, 118.0 + fin_h * 0.72, pz), uv_rect=UV_GLOW)

        # Hanging teamcolor sanctuary banners on the 6 flanking pillars facing inward
        if not is_center:
            in_ang = ang_r + math.pi
            in_yaw = math.atan2(math.cos(in_ang), math.sin(in_ang))
            btf = lambda p, x=px, z=pz, yw=in_yaw: _v_add(
                _rot_y(p, yw),
                (x + 11.2 * math.sin(yw), 0.0, z + 11.2 * math.cos(yw)),
            )
            base.add_box(-7.5, 7.5, 86.0, 89.2, -1.6, 1.6, uv_side=UV_METAL, uv_top=UV_METAL, transform=btf)
            base.add_tapered_box(
                -2.2, 2.2, -0.7, 0.7, 36.0,
                -6.4, 6.4, -0.7, 0.7, 86.4,
                uv_side=UV_TEAM, uv_top=UV_METAL, uv_front=UV_TEAM, transform=btf,
            )
            base.add_box(-3.2, 3.2, 46.0, 81.0, 0.4, 1.1, uv_side=UV_GLOW, uv_top=UV_GLOW, uv_front=UV_GLOW, transform=btf)

    # Curved upper entablature arch & cornice uniting all 7 colonnade pillars (y = 104..119)
    _add_curved_wall_arc(
        base, wall_c, r_in=185.0, r_out=207.0, y_bot=104.0, y_top=108.5,
        ang_start_deg=-166.0, ang_end_deg=-14.0, segments=22,
        uv_outer=UV_METAL, uv_inner=UV_METAL, uv_top=UV_METAL, uv_cap=UV_METAL,
    )
    _add_curved_wall_arc(
        base, wall_c, r_in=187.0, r_out=205.0, y_bot=108.5, y_top=112.5,
        ang_start_deg=-165.0, ang_end_deg=-15.0, segments=22,
        uv_outer=UV_GLOW, uv_inner=UV_GLOW, uv_top=UV_GLOW, uv_cap=UV_GLOW,
    )
    _add_curved_wall_arc(
        base, wall_c, r_in=183.0, r_out=209.0, y_bot=112.5, y_top=119.0,
        ang_start_deg=-167.0, ang_end_deg=-13.0, segments=22, taper_in=-1.2,
        uv_outer=UV_PRIMARY, uv_inner=UV_TEAM, uv_top=UV_METAL, uv_cap=UV_METAL,
    )

    # --- 5. Twin Golden Shopkeeper / Lantern Pedestals flanking front wings (x = ±145, z = +55) ---
    for sx in (-1.0, 1.0):
        sc = (145.0 * sx, 0.0, 55.0)
        # Stepped marble & gilded bronze kiosk plinth
        base.add_prism(8, 22.0, 18.5, 4.0, 11.5, center=sc, uv_side=UV_PRIMARY, uv_cap=UV_METAL, phase=math.pi / 8.0)
        base.add_prism(8, 17.5, 14.5, 11.5, 18.0, center=sc, uv_side=UV_TEAM, uv_cap=UV_METAL, phase=math.pi / 8.0)
        # Ornate lantern column shaft + glowing collar
        base.add_prism(8, 11.8, 9.6, 18.0, 42.0, center=sc, uv_side=UV_PRIMARY, uv_cap=UV_METAL, phase=math.pi / 8.0)
        _add_crystal_band_collar(base, 27.5, 32.5, r_main=11.6, r_glow=10.8, sides=8, phase=math.pi / 8.0, center=sc)
        # Broad flared gilded brazier bowl
        base.add_prism(8, 10.6, 20.5, 41.5, 49.5, center=sc, uv_side=UV_METAL, uv_cap=UV_TEAM, phase=math.pi / 8.0)
        base.add_ring(12, major_r=19.8, minor_rx=3.8, minor_ry=2.6, center=(sc[0], 50.0, sc[2]), uv_outer=UV_TEAM, uv_inner=UV_GLOW, uv_cap=UV_METAL)
        # 4 slender bronze lantern canopy arches meeting in a spire above the glowing shop brazier
        for k in range(4):
            ang_r = math.radians(45.0 + 90.0 * k)
            ca, sa = math.cos(ang_r), math.sin(ang_r)
            p_low = (sc[0] + 18.0 * ca, 49.0, sc[2] + 18.0 * sa)
            p_mid = (sc[0] + 15.5 * ca, 68.0, sc[2] + 15.5 * sa)
            p_top = (sc[0] + 3.2 * ca, 81.5, sc[2] + 3.2 * sa)
            base.add_limb(p_low, p_mid, r0=1.9, r1=1.5, sides=6, uv_side=UV_METAL, uv_cap=UV_METAL)
            base.add_limb(p_mid, p_top, r0=1.5, r1=1.1, sides=6, uv_side=UV_TEAM, uv_cap=UV_METAL)
        base.add_cone(8, 6.2, 80.0, 91.0, center=sc, uv_side=UV_METAL, uv_cap=UV_TEAM, phase=math.pi / 8.0)
        # Glowing warm-gold arcane shopkeeper brazier crystal hovering inside the lantern canopy
        _add_bipyramid(base, 6, radius=9.2, h_top=14.8, h_bot=9.6, center=(sc[0], 62.5, sc[2]), uv_rect=UV_GLOW)
        _add_bipyramid(base, 4, radius=6.8, h_top=11.4, h_bot=7.2, center=(sc[0], 62.5, sc[2]), uv_rect=UV_GLOW, phase=math.pi / 4.0)

    # --- 6. Towering Central Fountain Nexus Obelisk at (0, 0, -155), height ~188 elmos ---
    ob_c = (0.0, 0.0, -155.0)
    # Massive layered stone & obsidian plinth
    base.add_prism(8, 38.0, 32.0, 3.5, 16.5, center=ob_c, uv_side=UV_PRIMARY, uv_cap=UV_TEAM, phase=math.pi / 8.0)
    base.add_prism(8, 30.5, 25.5, 16.5, 26.5, center=ob_c, uv_side=UV_METAL, uv_cap=UV_PRIMARY, phase=math.pi / 8.0)
    _add_crystal_band_collar(base, 26.5, 33.5, r_main=25.0, r_glow=23.6, sides=8, phase=math.pi / 8.0, center=ob_c)

    # Towering regal tapered octagonal obelisk shaft (y = 33..134)
    base.add_prism(8, 22.8, 11.4, 33.0, 134.0, center=ob_c, uv_side=UV_PRIMARY, uv_cap=UV_METAL, phase=math.pi / 8.0)
    _add_crystal_band_collar(base, 64.0, 71.0, r_main=20.6, r_glow=19.4, sides=8, phase=math.pi / 8.0, center=ob_c)
    _add_crystal_band_collar(base, 98.0, 104.5, r_main=16.8, r_glow=15.6, sides=8, phase=math.pi / 8.0, center=ob_c)

    # 4 vertical glowing arcane rune slits along cardinal obelisk faces
    for k in range(4):
        ang_r = math.radians(90.0 * k)
        tf = lambda p, a=ang_r: _v_add(_rot_y(p, a), ob_c)
        base.add_tapered_box(
            -2.4, 2.4, 19.2, 22.8, 34.0,
            -1.5, 1.5, 9.8, 12.0, 130.0,
            uv_side=UV_GLOW, uv_top=UV_GLOW, uv_front=UV_GLOW, transform=tf,
        )

    # 4 monumental diagonal buttress piers + soaring bronze spear ribs & flaring finials
    for k in range(4):
        ang = 45.0 + 90.0 * k
        ang_r = math.radians(ang)
        tf = lambda p, a=ang_r: _v_add(_rot_y(p, a), ob_c)
        base.add_tapered_box(
            -6.8, 6.8, 20.0, 44.0, 3.5,
            -5.0, 5.0, 18.0, 29.0, 38.0,
            uv_side=UV_PRIMARY, uv_top=UV_METAL, uv_front=UV_TEAM, transform=tf,
        )
        base.add_tapered_box(
            -4.2, 4.2, 16.0, 26.8, 35.0,
            -2.6, 2.6, 9.8, 17.5, 125.0,
            uv_side=UV_METAL, uv_top=UV_TEAM, uv_front=UV_TEAM, transform=tf,
        )
        p0 = (ob_c[0] + 15.2 * math.cos(ang_r), 120.0, ob_c[2] + 15.2 * math.sin(ang_r))
        p1 = (ob_c[0] + 22.5 * math.cos(ang_r), 146.0, ob_c[2] + 22.5 * math.sin(ang_r))
        base.add_blade(p0, p1, width=7.2, thickness=3.2, normal_hint=(-math.sin(ang_r), 0.0, math.cos(ang_r)), uv_rect=UV_TEAM)

    # Floating rotating outer energy halo crown (child at y = 141)
    crown = PieceMesh("crown", (0.0, 141.0, -155.0))
    crown.add_ring(
        20, major_r=28.0, minor_rx=4.4, minor_ry=4.6,
        uv_outer=UV_TEAM, uv_inner=UV_GLOW, uv_cap=UV_METAL,
    )
    for k in range(8):
        ang_r = math.radians(45.0 * k)
        cx, cz = 28.0 * math.cos(ang_r), 28.0 * math.sin(ang_r)
        tall = (k % 2 == 0)
        spire_h = 15.5 if tall else 8.8
        crown.add_cone(
            4, 3.4 if tall else 2.4, 2.2, 2.2 + spire_h,
            center=(cx, 0.0, cz), uv_side=UV_METAL if tall else UV_TEAM, uv_cap=UV_METAL, phase=ang_r,
        )
        if tall:
            crown.add_octahedron(2.2, 3.4, center=(cx, 2.8 + spire_h, cz), uv_rect=UV_GLOW)

    # Counter-rotating tilted inner halo ring (child at y = 156)
    ring_inner = PieceMesh("ring_inner", (0.0, 156.0, -155.0))
    tilt_in = lambda p: _rot_x(p, math.radians(24.0))
    ring_inner.add_ring(
        18, major_r=20.5, minor_rx=3.0, minor_ry=3.2,
        uv_outer=UV_METAL, uv_inner=UV_GLOW, uv_cap=UV_TEAM,
        transform=tilt_in,
    )
    for k in range(4):
        ang_r = math.radians(90.0 * k)
        ring_inner.add_octahedron(
            2.2, 3.6, center=(20.5 * math.cos(ang_r), 0.0, 20.5 * math.sin(ang_r)),
            uv_rect=UV_GLOW, transform=tilt_in,
        )

    # Blazing glowing crystal core & laser spire tip (child at y = 165, reaching y = 188)
    orb = PieceMesh("orb", (0.0, 165.0, -155.0))
    _add_bipyramid(orb, 6, radius=12.4, h_top=18.0, h_bot=14.5, uv_rect=UV_GLOW, phase=0.0)
    _add_bipyramid(orb, 4, radius=9.8, h_top=14.5, h_bot=11.5, uv_rect=UV_GLOW, phase=math.pi / 4.0)
    orb.add_ring(
        16, major_r=16.2, minor_rx=2.2, minor_ry=2.2,
        uv_outer=UV_METAL, uv_inner=UV_GLOW, uv_cap=UV_TEAM,
        transform=lambda p: _rot_x(p, math.radians(34.0)),
    )
    orb.add_ring(
        16, major_r=16.2, minor_rx=2.2, minor_ry=2.2,
        uv_outer=UV_TEAM, uv_inner=UV_GLOW, uv_cap=UV_METAL,
        transform=lambda p: _rot_z(p, math.radians(-34.0)),
    )
    # Zenith laser spire tip reaching y = 165 + 23 = 188.0
    orb.add_octahedron(4.2, 6.8, center=(0.0, 16.2, 0.0), uv_rect=UV_GLOW)

    flare = PieceMesh("flare", (0.0, 4.0, 0.0))
    orb.children = [flare]

    base.children = [crown, ring_inner, orb]

    # Rotate whole Sanctuary -45 deg around Y so local front (+Z) faces SW (-0.707, +0.707)
    # for Red (facing=0) and NE (+0.707, -0.707) for Blue (facing=2).
    _rotate_piece_tree_y(base, -math.pi / 4.0)
    return base, 220.0, 188.0, (0.0, 82.0, 0.0)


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

    # Scale Inhibitor to grand hexagonal crystal shrine (~136 elmos wide, ~115 elmos tall, 9x9)
    _scale_piece_only(base, 2.15, 2.65, 2.15)

    crystal.offset = (0.0, 31.0, 0.0)
    _scale_piece_tree(crystal, 2.20, 2.88, 2.20)

    ring.offset = (0.0, 62.0, 0.0)
    _scale_piece_tree(ring, 2.15, 2.15, 2.15)

    base.children = [crystal, ring]
    return base, 68.0, 115.0, (0.0, 56.0, 0.0)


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

    # Scale T1 Turret to monumental LoL scale (7x7 footprint, r~53, h~155 elmos)
    _scale_piece_only(base, 1.92, 2.62, 1.92)
    turret.offset = (0.0, 115.0, 0.0)
    _scale_piece_tree(turret, 2.12, 2.12, 2.12)

    base.children = [turret]
    return base, 53.0, 155.0, (0.0, 78.0, 0.0)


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

    # Scale T2 Turret to monumental LoL scale (7x7 footprint, r~55, h~165 elmos)
    _scale_piece_only(base, 1.86, 2.52, 1.86)
    turret.offset = (0.0, 123.5, 0.0)
    _scale_piece_tree(turret, 2.15, 2.15, 2.15)

    base.children = [turret]
    return base, 55.0, 165.0, (0.0, 82.0, 0.0)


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

    # Scale T3 Turret to monumental LoL scale (7x7 footprint, r~57, h~175 elmos)
    _scale_piece_only(base, 1.88, 2.52, 1.88)
    turret.offset = (0.0, 131.0, 0.0)
    _scale_piece_tree(turret, 2.18, 2.18, 2.18)

    base.children = [turret]
    return base, 57.0, 175.0, (0.0, 88.0, 0.0)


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

    # Scale Nexus Turret to monumental LoL scale (7x7 footprint, r~58, h~185 elmos)
    _scale_piece_only(base, 1.88, 2.52, 1.88)
    ring_lower.offset = (0.0, 111.0, 0.0)
    _scale_piece_tree(ring_lower, 1.88, 1.88, 1.88)
    ring_upper.offset = (0.0, 141.0, 0.0)
    _scale_piece_tree(ring_upper, 2.08, 2.08, 2.08)
    turret.offset = (0.0, 136.0, 0.0)
    _scale_piece_tree(turret, 2.20, 2.20, 2.20)

    base.children = [ring_lower, ring_upper, turret]
    return base, 58.0, 185.0, (0.0, 92.0, 0.0)


# ---------------------------------------------------------------------------
# 8. Stealth Ward / Perimeter Camera (zzz_moba_ward) — Footprint 1x1, r~12, h~28
# ---------------------------------------------------------------------------

def build_ward() -> Tuple[PieceMesh, float, float, Vec3]:
    """League-style Hextech Perimeter Camera / Sentinel Ward with tripod, wing vanes, scanner, eye."""
    base = PieceMesh("base", (0.0, 0.0, 0.0))

    # Sleek 3-legged metallic sensor tripod pedestal anchored cleanly at y = 0.0
    base.add_prism(6, 3.4, 2.8, 3.2, 6.2, uv_side=UV_METAL, uv_cap=UV_TEAM, phase=math.pi / 6.0)
    base.add_ring(12, major_r=3.2, minor_rx=0.9, minor_ry=0.9, center=(0.0, 4.4, 0.0), uv_outer=UV_METAL, uv_inner=UV_GLOW, uv_cap=UV_METAL)
    for k in range(3):
        ang = 90.0 + 120.0 * k
        ang_r = math.radians(ang)
        tf = _yaw_tf(ang)
        fx, fz = 8.0 * math.cos(ang_r), 8.0 * math.sin(ang_r)
        hx, hz = 2.4 * math.cos(ang_r), 2.4 * math.sin(ang_r)
        # Splayed metallic tripod strut
        base.add_limb((hx, 4.8, hz), (fx, 1.0, fz), r0=1.05, r1=0.78, sides=6, uv_side=UV_METAL, uv_cap=UV_METAL)
        # Wide flat armored footpad grounded flush at y = 0.0
        base.add_prism(6, 2.1, 1.5, 0.0, 1.35, center=(fx, 0.0, fz), uv_side=UV_PRIMARY, uv_cap=UV_TEAM, phase=ang_r)
        base.add_octahedron(0.68, 0.9, center=(fx * 0.94, 1.7, fz * 0.94), uv_rect=UV_GLOW)
        # Sleek teamcolor ankle gusset connecting leg into stem
        base.add_tapered_box(
            -0.8, 0.8, 2.2, 5.2, 2.6,
            -0.6, 0.6, 1.4, 3.6, 6.8,
            uv_side=UV_TEAM, uv_top=UV_METAL, uv_front=UV_TEAM, transform=tf,
        )

    # Slender tapered armored pylon stem rising to y = 19.0
    base.add_prism(6, 2.8, 2.1, 5.6, 10.6, uv_side=UV_PRIMARY, uv_cap=UV_METAL, phase=math.pi / 6.0)
    _add_crystal_band_collar(base, 10.4, 12.2, r_main=2.5, r_glow=2.2, sides=6, phase=math.pi / 6.0)
    base.add_prism(6, 2.0, 1.45, 12.2, 17.6, uv_side=UV_PRIMARY, uv_cap=UV_METAL, phase=math.pi / 6.0)
    base.add_prism(8, 2.6, 3.1, 17.2, 18.8, uv_side=UV_METAL, uv_cap=UV_TEAM)

    # Bold teamcolor Hextech wing-vanes flanking the pylon stem (+X / -X)
    for sx in (-1.0, 1.0):
        base.add_blade((2.1 * sx, 8.6, 0.0), (5.8 * sx, 16.4, -0.6), width=2.2, thickness=0.95, normal_hint=(0.0, 0.0, 1.0), uv_rect=UV_TEAM)
        base.add_blade((3.2 * sx, 12.2, -0.2), (6.4 * sx, 20.6, -1.2), width=1.6, thickness=0.72, normal_hint=(0.0, 0.0, 1.0), uv_rect=UV_METAL)
        base.add_octahedron(0.65, 1.25, center=(5.5 * sx, 16.6, -0.5), uv_rect=UV_GLOW)
    # Rear stabilizer fin (-Z)
    base.add_blade((0.0, 9.6, -2.0), (0.0, 17.8, -4.4), width=1.8, thickness=0.78, normal_hint=(1.0, 0.0, 0.0), uv_rect=UV_TEAM)

    # Rotating optical scanner collar ring (child of base at y = 19.2)
    scanner = PieceMesh("scanner", (0.0, 19.2, 0.0))
    scanner.add_ring(
        12, major_r=4.6, minor_rx=1.45, minor_ry=1.35,
        uv_outer=UV_METAL, uv_inner=UV_GLOW, uv_cap=UV_TEAM,
    )
    # Primary forward camera lens hood & glowing optic (+Z)
    scanner.add_tapered_box(
        -1.9, 1.9, 3.8, 6.2, -1.15,
        -1.5, 1.5, 4.0, 5.9, 1.15,
        uv_side=UV_METAL, uv_top=UV_TEAM, uv_front=UV_METAL,
    )
    scanner.add_prism(8, 1.25, 1.05, 5.8, 6.75, axis="z", uv_side=UV_METAL, uv_cap=UV_GLOW)
    # Rear telemetry counter-sensor pod (-Z)
    scanner.add_box(-1.3, 1.3, -0.95, 0.95, -5.8, -3.8, uv_side=UV_TEAM, uv_top=UV_METAL, uv_front=UV_METAL)
    scanner.add_prism(6, 0.85, 0.72, -6.4, -5.6, axis="z", uv_side=UV_GLOW, uv_cap=UV_GLOW)
    # Side mini glowing optical slits (±X)
    for sx in (-1.0, 1.0):
        x0, x1 = (4.8, 5.9) if sx > 0 else (-5.9, -4.8)
        scanner.add_box(x0, x1, -0.65, 0.65, -1.0, 1.0, uv_side=UV_GLOW, uv_top=UV_GLOW, uv_front=UV_GLOW)

    # Floating glowing faceted sentinel eye prism (child of base at y = 23.0)
    eye = PieceMesh("eye", (0.0, 23.0, 0.0))
    _add_bipyramid(eye, 6, radius=2.55, h_top=4.8, h_bot=3.1, uv_rect=UV_GLOW, phase=0.0)
    _add_bipyramid(eye, 4, radius=2.05, h_top=3.7, h_bot=2.5, uv_rect=UV_GLOW, phase=math.pi / 4.0)
    # Tilted metallic iris halo encircling the sentinel eye
    eye.add_ring(
        10, major_r=3.35, minor_rx=0.65, minor_ry=0.7,
        uv_outer=UV_METAL, uv_inner=UV_GLOW, uv_cap=UV_TEAM,
        transform=lambda p: _rot_x(p, math.radians(24.0)),
    )

    base.children = [scanner, eye]
    # Keep Ward compact & readable (~1.15x)
    _scale_piece_tree(base, 1.15, 1.15, 1.15)
    return base, 14.0, 32.0, (0.0, 16.0, 0.0)


# ---------------------------------------------------------------------------
# UnitDef & LUS Script Generators
# ---------------------------------------------------------------------------

def _yardmap(size: int) -> str:
    row = "o" * size
    return " ".join([row] * size)


def _format_customparams(params: Dict[str, Any]) -> str:
    lines = ['\t\t\tmodel_author = "Within Reason MOBA Pack",']
    for k, v in params.items():
        if isinstance(v, (int, float)):
            lines.append(f"\t\t\t{k} = {v},")
        else:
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
    customparams: Dict[str, Any],
    weapon_block: str = "",
    select_sound: str = "servmed2",
    blocking: Optional[bool] = None,
    levelground: Optional[bool] = None,
    metalcost: int = 0,
    buildtime: int = 1000,
    power: int = 500,
    maxwaterdepth: int = 15,
    radardistance: Optional[int] = None,
    selfdestructas_override: Optional[str] = None,
) -> str:
    if selfdestructas_override is not None:
        selfdestructas = selfdestructas_override
    else:
        selfdestructas = explodeas if explodeas == "commander_explosion" else "mediumBuildingExplosionGenericSelfd"
    extra_lines = ""
    if blocking is not None:
        extra_lines += f'\t\tblocking = {"true" if blocking else "false"},\n'
    if levelground is not None:
        extra_lines += f'\t\tlevelground = {"true" if levelground else "false"},\n'
    if radardistance is not None:
        extra_lines += f"\t\tradardistance = {radardistance},\n"
    if customparams.get("moba_role") == "turret":
        extra_lines += "\t\tidleautoheal = 0,\n"
    if customparams.get("moba_role") == "ward":
        extra_lines += "\t\tcancloak = true,\n\t\tinitcloaked = true,\n\t\tstealth = true,\n"
        extra_lines += "\t\tmincloakdistance = 0,\n\t\tcloakcost = 0,\n"
    nochase = '\t\tnochasecategory = "VTOL",\n' if ("moba_tier" in customparams) else ""
    return f"""return {{
\t{unit_id} = {{
\t\tbuildangle = 32768,
\t\tbuildpic = "{unit_id}.dds",
\t\tbuildtime = {buildtime},
\t\tcanrepeat = false,
\t\tcapturable = false,
{extra_lines}\t\tcollisionvolumeoffsets = "0 {col_offset_y} 0",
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
\t\tmaxwaterdepth = {maxwaterdepth},
\t\tmetalcost = {metalcost},
{nochase}\t\tobjectname = "{unit_id}.s3o",
\t\tpower = {power},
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
\t\tMove(crystal, y_axis, 4.8, 4.0)
\t\tWaitForMove(crystal, y_axis)
\t\tMove(crystal, y_axis, -4.8, 4.0)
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
local ring_inner = piece("ring_inner")
local orb = piece("orb")
local flare = piece("flare")

local function BobOrb()
\twhile true do
\t\tMove(orb, y_axis, 3.6, 3.2)
\t\tWaitForMove(orb, y_axis)
\t\tMove(orb, y_axis, -3.6, 3.2)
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
\tSpin(ring_inner, y_axis, math.rad(-38))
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
\tExplode(ring_inner, SFX.SHATTER + SFX.NO_HEATCLOUD)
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
\t\tMove(crystal, y_axis, 3.2, 3.0)
\t\tWaitForMove(crystal, y_axis)
\t\tMove(crystal, y_axis, -1.2, 3.0)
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


WARD_LUS = """local base = piece("base")
local scanner = piece("scanner")
local eye = piece("eye")

local function BobEye()
\twhile true do
\t\tMove(eye, y_axis, 1.0, 1.5)
\t\tWaitForMove(eye, y_axis)
\t\tMove(eye, y_axis, -0.7, 1.5)
\t\tWaitForMove(eye, y_axis)
\tend
end

function script.Create()
\tSpin(scanner, y_axis, math.rad(48))
\tSpin(eye, y_axis, math.rad(-72))
\tStartThread(BobEye)
end

function script.Killed(recentDamage, maxHealth)
\tExplode(eye, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\tExplode(scanner, SFX.SHATTER + SFX.NO_HEATCLOUD)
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
\tMove(orb, y_axis, 4.8, 42)
\tSpin(orb, y_axis, math.rad(220))
\tSleep(130)
\tMove(orb, y_axis, 0.0, 18)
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
                footprint=14,
                health=8500,
                sightdistance=850,
                col_offset_y=109,
                col_scale_xz=212,
                col_scale_y=218,
                explodeas="commander_explosion",
                customparams={"moba_role": "nexus", "moba_structure": "1"},
                select_sound="solar1",
            ),
            "lus": NEXUS_LUS,
        },
        {
            "id": "zzz_moba_fountain",
            "name": "Fountain Sanctuary",
            "category": "objective",
            "description": "Monumental invulnerable LoL-scale corner Fountain Sanctuary & Obelisk that heals allies and obliterates enemies.",
            "badge": "FOUNTAIN",
            "builder": build_fountain,
            "yaw_deg": 24.0,
            "pitch_deg": 26.0,
            "icon_accent_rgb": (255, 212, 85),
            "tex_cfg": {
                "primary_rgb": (176, 172, 164),
                "secondary_rgb": (246, 204, 86),
                "glow_rgb": (255, 228, 120),
                "metal_rgb": (58, 54, 62),
                "style": "hextech",
                "use_teamcolor": True,
            },
            "unitdef": _make_structure_unitdef(
                unit_id="zzz_moba_fountain",
                footprint=12,
                health=999999,
                sightdistance=900,
                col_offset_y=80,
                col_scale_xz=48,
                col_scale_y=160,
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
                blocking=False,
                levelground=False,
                power=500,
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
                footprint=9,
                health=4600,
                sightdistance=620,
                col_offset_y=58,
                col_scale_xz=128,
                col_scale_y=115,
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
                footprint=7,
                health=5600,
                sightdistance=660,
                col_offset_y=78,
                col_scale_xz=102,
                col_scale_y=155,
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
                    w_range=580,
                    reloadtime=1.15,
                    damage=310,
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
                footprint=7,
                health=5600,
                sightdistance=680,
                col_offset_y=82,
                col_scale_xz=106,
                col_scale_y=165,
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
                    w_range=580,
                    reloadtime=1.10,
                    damage=330,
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
                footprint=7,
                health=6000,
                sightdistance=700,
                col_offset_y=88,
                col_scale_xz=110,
                col_scale_y=175,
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
                    w_range=600,
                    reloadtime=1.05,
                    damage=370,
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
                footprint=7,
                health=5500,
                sightdistance=720,
                col_offset_y=92,
                col_scale_xz=112,
                col_scale_y=185,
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
                    w_range=600,
                    reloadtime=1.00,
                    damage=390,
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
        {
            "id": "zzz_moba_ward",
            "name": "Stealth Ward",
            "category": "utility",
            "description": "Cloaked ward with 720 sight and 780 radar for 150s. Limit 3, or 4 for Vanguard Support.",
            "badge": "WARD",
            "builder": build_ward,
            "yaw_deg": -32.0,
            "pitch_deg": 20.0,
            "icon_accent_rgb": (92, 232, 224),
            "tex_cfg": {
                "primary_rgb": (96, 108, 126),
                "secondary_rgb": (236, 194, 82),
                "glow_rgb": (92, 240, 255),
                "metal_rgb": (68, 76, 92),
                "style": "hextech",
                "use_teamcolor": True,
            },
            "unitdef": _make_structure_unitdef(
                unit_id="zzz_moba_ward",
                footprint=1,
                health=180,
                sightdistance=720,
                col_offset_y=16,
                col_scale_xz=20,
                col_scale_y=32,
                explodeas="smallExplosionGeneric",
                customparams={
                    "moba_role": "ward",
                    "moba_structure": "1",
                    "bounty_metal": "30",
                    "techlevel": 1,
                    "unitgroup": "util",
                },
                select_sound="servmed2",
                blocking=False,
                metalcost=40,
                buildtime=150,
                power=50,
                maxwaterdepth=80,
                radardistance=780,
                selfdestructas_override="smallExplosionGeneric",
            ),
            "lus": WARD_LUS,
        },
    ]


# ---------------------------------------------------------------------------
# Public Entry Point
# ---------------------------------------------------------------------------

def build_all(pack_dir: Path, preview_out: Optional[Path] = None) -> List[dict]:
    """Generate all 8 Summoner's Rift structure bundles and optional dual-team showcase sheet."""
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
