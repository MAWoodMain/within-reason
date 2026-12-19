#!/usr/bin/env python3
"""
Generator for the 10 neutral Gaia jungle camp monster 3D assets in
Within Reason's BAR MOBA Mode ("Summoner's Rift").

Generates under `mutators/moba-rift/`:
  - `objects3d/<unit_id>.s3o`
  - `unittextures/<unit_id>_1.png` (alpha=0 everywhere so Gaia preserves vivid hues)
  - `unittextures/<unit_id>_2.png` (R=self-illum, G=specularity)
  - `unitpics/<unit_id>.dds` (128x128 uncompressed BGRA)
  - `units/<unit_id>.lua`
  - `scripts/<unit_id>.lua`

And renders a 5x2 studio showcase contact sheet when `preview_out` is supplied.
"""

from __future__ import annotations

import math
import sys
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

SCRIPT_DIR = Path(__file__).resolve().parent
ROOT_DIR = SCRIPT_DIR.parent.parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from s3o_lib import (  # noqa: E402
    UV_GLOW,
    UV_METAL,
    UV_PRIMARY,
    UV_TEAM,
    PieceMesh,
    RGB,
    TransformFn,
    Vec3,
    _rot_x,
    _rot_y,
    _rot_z,
    render_model_card,
    render_showcase_sheet,
    write_unit_bundle,
)

DEFAULT_PACK_DIR = ROOT_DIR / "mutators" / "moba-rift"
DEFAULT_PREVIEW_OUT = Path(
    ROOT_DIR / "tmp_moba_previews" / "showcase_jungle.png"
)

# Clean solid sub-rects inside Q2 (UV_GLOW) and Q3 (UV_METAL) that avoid atlas
# stripe seams on organic eyes, magma cores, knuckles, and Gromp's throat sac.
UV_GLOW_PURE = (0.18, 0.779, 0.32, 0.788)   # pure saturated glow_rgb (y=398..403 in Q2 center)
UV_GLOW_HOT = (0.18, 0.740, 0.32, 0.758)    # luminous hot core (y=378..387 in Q2 center)
UV_METAL_SMOOTH = (0.64, 0.512, 0.72, 0.521)  # smooth glossy Q3 highlight (avoids vertical lines)


# ---------------------------------------------------------------------------
# Transform & Organic Sculpting Helpers
# ---------------------------------------------------------------------------

def _tf_local(
    offset: Vec3 = (0.0, 0.0, 0.0),
    rx_deg: float = 0.0,
    ry_deg: float = 0.0,
    rz_deg: float = 0.0,
) -> TransformFn:
    """Rotate around local origin (X -> Z -> Y), then translate to `offset`."""
    rx = math.radians(rx_deg)
    ry = math.radians(ry_deg)
    rz = math.radians(rz_deg)
    ox, oy, oz = offset

    def _apply(p: Vec3) -> Vec3:
        q = p
        if rx:
            q = _rot_x(q, rx)
        if rz:
            q = _rot_z(q, rz)
        if ry:
            q = _rot_y(q, ry)
        return (q[0] + ox, q[1] + oy, q[2] + oz)

    return _apply


def _add_local_ellipsoid(
    piece: PieceMesh,
    rx: float,
    ry: float,
    rz: float,
    center: Vec3,
    uv_rect=UV_PRIMARY,
    lat_segs: int = 6,
    lon_segs: int = 10,
    rx_deg: float = 0.0,
    ry_deg: float = 0.0,
    rz_deg: float = 0.0,
) -> None:
    """Place an ellipsoid rotated around its own center."""
    piece.add_ellipsoid(
        rx,
        ry,
        rz,
        center=(0.0, 0.0, 0.0),
        lat_segs=lat_segs,
        lon_segs=lon_segs,
        uv_rect=uv_rect,
        transform=_tf_local(center, rx_deg=rx_deg, ry_deg=ry_deg, rz_deg=rz_deg),
    )


def _add_local_cone(
    piece: PieceMesh,
    sides: int,
    r_bot: float,
    length: float,
    origin: Vec3,
    uv_side=UV_METAL,
    uv_cap=None,
    rx_deg: float = 0.0,
    ry_deg: float = 0.0,
    rz_deg: float = 0.0,
    axis: str = "y",
) -> None:
    """Place a cone starting at `origin` extending `length` along local `axis`."""
    piece.add_cone(
        sides=sides,
        r_bot=r_bot,
        y_bot=0.0,
        y_top=length,
        center=(0.0, 0.0, 0.0),
        uv_side=uv_side,
        uv_cap=uv_cap or uv_side,
        axis=axis,
        transform=_tf_local(origin, rx_deg=rx_deg, ry_deg=ry_deg, rz_deg=rz_deg),
    )


def _add_toe_fan(
    piece: PieceMesh,
    foot_center: Vec3,
    toe_len: float,
    toe_r: float,
    claw_len: float = 0.0,
    uv_toe=UV_PRIMARY,
    uv_claw=UV_METAL,
    spread_deg: float = 28.0,
    count: int = 3,
    yaw_offset: float = 0.0,
) -> None:
    """Add grounded forward toes/claws fanning cleanly along +Z with bottoms near y=0."""
    fx, fy, fz = foot_center
    for idx in range(count):
        if count == 1:
            ang_deg = yaw_offset
        else:
            frac = idx / (count - 1) - 0.5
            ang_deg = yaw_offset + frac * 2.0 * spread_deg
        ar = math.radians(ang_deg)
        sx, cz = math.sin(ar), math.cos(ar)
        tip = (fx + sx * toe_len, fy - toe_r * 0.25, fz + cz * toe_len)
        piece.add_limb((fx, fy, fz), tip, toe_r, toe_r * 0.62, sides=5, uv_side=uv_toe, uv_cap=uv_toe)
        if claw_len > 0.0:
            ctip = (tip[0] + sx * claw_len, fy - toe_r * 0.72, tip[2] + cz * claw_len)
            piece.add_limb(tip, ctip, toe_r * 0.65, 0.08, sides=5, uv_side=uv_claw, uv_cap=uv_claw)


def _add_curved_horn(
    piece: PieceMesh,
    pts: List[Tuple[Vec3, float]],
    uv_side=UV_TEAM,
    sides: int = 6,
    tip_uv=None,
) -> None:
    """Add a multi-segment tapered organic horn, antler, tail, or branch."""
    for i in range(len(pts) - 1):
        p0, r0 = pts[i]
        p1, r1 = pts[i + 1]
        seg_uv = tip_uv if (tip_uv is not None and i == len(pts) - 2) else uv_side
        piece.add_limb(p0, p1, r0, r1, sides=sides, uv_side=seg_uv, uv_cap=seg_uv)


# ---------------------------------------------------------------------------
# 1. zzz_moba_red_buff — Red Brambleback (gnarled molten-bark treant golem)
# ---------------------------------------------------------------------------

def build_red_buff() -> Tuple[PieceMesh, float, float, Vec3]:
    base = PieceMesh("base", (0.0, 0.0, 0.0))

    # Thick gnarled root-legs (hip at y=16, feet planted squarely at y=0)
    for name, sx in (("legl", -1.0), ("legr", 1.0)):
        leg = PieceMesh(name, (8.8 * sx, 16.0, -0.5))
        # Upper thigh root trunk
        leg.add_limb((0.0, 1.5, 0.0), (1.8 * sx, -7.2, 1.4), 5.6, 4.6, sides=7, uv_side=UV_PRIMARY, uv_cap=UV_PRIMARY)
        # Gnarled knee knot + glowing sap fissure
        _add_local_ellipsoid(leg, 4.8, 4.2, 4.8, (1.8 * sx, -7.6, 1.5), uv_rect=UV_TEAM, lat_segs=5, lon_segs=8)
        _add_local_ellipsoid(leg, 2.2, 1.4, 2.0, (1.8 * sx, -7.6, 5.2), uv_rect=UV_GLOW_PURE, lat_segs=4, lon_segs=6)
        # Lower flared trunk leg
        leg.add_limb((1.8 * sx, -7.6, 1.2), (2.4 * sx, -14.8, 0.6), 4.6, 5.8, sides=7, uv_side=UV_PRIMARY, uv_cap=UV_METAL)
        # Glowing ember shin seam
        leg.add_limb((2.0 * sx, -8.5, 5.2), (2.6 * sx, -13.8, 5.6), 0.9, 0.7, sides=5, uv_side=UV_GLOW_PURE, uv_cap=UV_GLOW_HOT)
        # Wide splayed root-toes on ground
        _add_toe_fan(leg, (2.4 * sx, -14.5, 1.8), toe_len=5.8, toe_r=2.1, claw_len=1.8, uv_toe=UV_PRIMARY, uv_claw=UV_METAL, spread_deg=34.0)
        # Rear stabilizing root spur
        leg.add_limb((2.2 * sx, -14.2, -1.8), (2.8 * sx, -15.4, -5.8), 2.1, 0.9, sides=5, uv_side=UV_METAL, uv_cap=UV_METAL)
        base.children.append(leg)

    # Broad hunched timber torso cracked with molten orange ember fissures
    torso = PieceMesh("torso", (0.0, 16.5, 0.0))
    # Waist trunk core
    torso.add_prism(8, 8.2, 10.6, -1.5, 6.2, center=(0.0, 0.0, 0.0), uv_side=UV_PRIMARY, uv_cap=UV_PRIMARY)
    # Glowing waist sap belt ring
    torso.add_ring(8, major_r=8.9, minor_rx=1.2, minor_ry=1.3, center=(0.0, 1.6, 0.4), uv_outer=UV_GLOW_PURE, uv_inner=UV_GLOW_HOT, uv_cap=UV_METAL)
    # Massive hunched barrel chest
    _add_local_ellipsoid(torso, 13.8, 10.2, 10.4, (0.0, 10.2, 1.4), uv_rect=UV_PRIMARY, lat_segs=7, lon_segs=12, rx_deg=12.0)
    # Broader scorched upper bark back hump
    _add_local_ellipsoid(torso, 12.6, 9.2, 9.8, (0.0, 13.2, -3.8), uv_rect=UV_TEAM, lat_segs=6, lon_segs=10, rx_deg=-14.0)
    # Recessed molten ember heart chest core + glowing diagonal bark fissures
    _add_local_ellipsoid(torso, 5.2, 5.6, 3.0, (0.0, 9.8, 9.8), uv_rect=UV_GLOW_PURE, lat_segs=5, lon_segs=8)
    torso.add_octahedron(3.8, 5.2, center=(0.0, 9.8, 10.6), uv_rect=UV_GLOW_HOT)
    for sx in (-1.0, 1.0):
        # Diagonal fiery fissure ribs across chest
        torso.add_limb((3.2 * sx, 11.4, 9.8), (8.6 * sx, 13.8, 7.6), 1.0, 0.65, sides=5, uv_side=UV_GLOW_PURE, uv_cap=UV_GLOW_HOT)
        torso.add_limb((3.0 * sx, 8.2, 10.0), (8.2 * sx, 6.2, 7.8), 0.9, 0.55, sides=5, uv_side=UV_GLOW_PURE, uv_cap=UV_GLOW_HOT)
        # Bark armor collar slabs framing ember core
        _add_local_ellipsoid(torso, 5.6, 6.2, 3.8, (8.2 * sx, 11.0, 6.8), uv_rect=UV_TEAM, lat_segs=5, lon_segs=8, ry_deg=28.0 * sx)
        # Fiery bramble spikes sprouting from upper back hump
        for j, (dx, dy, dz, hx, hy, hz, uv_t) in enumerate([
            (4.8 * sx, 18.8, -4.5, 8.8 * sx, 28.0, -8.8, UV_GLOW_PURE),
            (9.2 * sx, 16.4, -2.5, 15.6 * sx, 24.4, -6.2, UV_TEAM),
            (6.0 * sx, 14.2, -9.8, 10.4 * sx, 20.4, -15.2, UV_GLOW_PURE),
        ]):
            _add_curved_horn(
                torso,
                [
                    ((dx, dy, dz), 2.1 - j * 0.25),
                    ((0.5 * (dx + hx), 0.5 * (dy + hy) + 1.2, 0.5 * (dz + hz)), 1.35 - j * 0.15),
                    ((hx, hy, hz), 0.22),
                ],
                uv_side=UV_PRIMARY,
                tip_uv=uv_t,
                sides=5,
            )

    # Dorsal fiery spine crest
    _add_curved_horn(
        torso,
        [((0.0, 19.2, -5.8), 2.6), ((0.0, 24.5, -8.6), 1.8), ((0.0, 29.8, -11.6), 0.35)],
        uv_side=UV_TEAM,
        tip_uv=UV_GLOW_PURE,
        sides=6,
    )

    # Gnarled horned wooden head with fiery crown of branching antlers (world y up to ~48)
    head = PieceMesh("head", (0.0, 15.8, 7.6))
    # Thick timber neck
    head.add_limb((0.0, -2.8, -2.8), (0.0, 2.2, 0.8), 5.6, 4.8, sides=7, uv_side=UV_PRIMARY, uv_cap=UV_PRIMARY)
    # Carved angular mask cranium
    _add_local_ellipsoid(head, 6.2, 5.8, 5.4, (0.0, 4.0, 1.4), uv_rect=UV_PRIMARY, lat_segs=6, lon_segs=10)
    # Heavy scorched brow crest
    _add_local_ellipsoid(head, 6.6, 2.1, 3.6, (0.0, 6.4, 4.2), uv_rect=UV_TEAM, lat_segs=5, lon_segs=8, rx_deg=14.0)
    # Glowing molten eyes & inner fiery mouth
    for sx in (-1.0, 1.0):
        _add_local_ellipsoid(head, 1.55, 1.05, 1.2, (2.7 * sx, 4.5, 5.8), uv_rect=UV_GLOW_HOT, lat_segs=4, lon_segs=6, rz_deg=-18.0 * sx)
    _add_local_ellipsoid(head, 3.2, 1.5, 1.8, (0.0, 1.3, 5.6), uv_rect=UV_GLOW_PURE, lat_segs=4, lon_segs=6)
    # Wooden jaw beard + jagged fangs
    _add_local_ellipsoid(head, 4.6, 2.2, 3.2, (0.0, 0.1, 4.0), uv_rect=UV_METAL, lat_segs=4, lon_segs=8)
    for sx in (-1.0, 1.0):
        _add_local_cone(head, 5, 0.75, 2.2, (2.1 * sx, 0.9, 5.4), uv_side=UV_METAL, rx_deg=-165.0)
    # Towering crown of fiery branching antlers
    for sx in (-1.0, 1.0):
        _add_curved_horn(
            head,
            [
                ((3.8 * sx, 7.6, 0.8), 2.1),
                ((8.8 * sx, 12.2, -0.4), 1.45),
                ((12.6 * sx, 15.8, -1.8), 0.3),
            ],
            uv_side=UV_TEAM,
            tip_uv=UV_GLOW_PURE,
            sides=6,
        )
        # Inner flame prong off main antler
        _add_curved_horn(
            head,
            [
                ((6.8 * sx, 10.6, 0.2), 1.25),
                ((8.0 * sx, 16.0, 1.8), 0.25),
            ],
            uv_side=UV_PRIMARY,
            tip_uv=UV_GLOW_HOT,
            sides=5,
        )
    # Central burning crown ember bud
    head.add_octahedron(2.2, 4.2, center=(0.0, 11.2, 1.8), uv_rect=UV_GLOW_HOT)
    torso.children.append(head)

    # Massive club-like branch arms with molten orange knuckles
    for name, sx in (("arml", -1.0), ("armr", 1.0)):
        arm = PieceMesh(name, (13.6 * sx, 12.2, 1.0))
        # Gnarled massive bark shoulder pauldron + glowing cracks
        _add_local_ellipsoid(arm, 6.2, 5.4, 6.0, (2.0 * sx, 1.4, -0.4), uv_rect=UV_TEAM, lat_segs=6, lon_segs=9)
        _add_local_cone(arm, 5, 1.8, 5.8, (4.8 * sx, 4.0, -1.2), uv_side=UV_PRIMARY, rz_deg=-42.0 * sx, rx_deg=-15.0)
        _add_local_cone(arm, 5, 1.4, 4.6, (5.2 * sx, 3.2, 2.2), uv_side=UV_GLOW_PURE, rz_deg=-52.0 * sx, rx_deg=20.0)
        # Bicep branch limb
        arm.add_limb((2.2 * sx, -0.5, 0.0), (5.2 * sx, -9.2, 2.4), 4.4, 3.8, sides=7, uv_side=UV_PRIMARY, uv_cap=UV_PRIMARY)
        # Elbow moss/ember ring
        _add_local_ellipsoid(arm, 4.4, 3.6, 4.2, (5.4 * sx, -9.6, 2.6), uv_rect=UV_TEAM, lat_segs=5, lon_segs=8)
        # Huge swollen club forearm
        arm.add_limb((5.4 * sx, -9.6, 2.6), (5.6 * sx, -18.6, 7.6), 4.2, 6.5, sides=7, uv_side=UV_PRIMARY, uv_cap=UV_METAL)
        # Glowing molten knuckles & fiery cuff band
        _add_local_ellipsoid(arm, 6.2, 5.2, 5.8, (5.6 * sx, -19.2, 8.2), uv_rect=UV_METAL, lat_segs=5, lon_segs=9)
        _add_local_ellipsoid(arm, 4.6, 2.5, 3.6, (5.6 * sx, -18.6, 11.8), uv_rect=UV_GLOW_PURE, lat_segs=5, lon_segs=8)
        # 3 chunky ember-tipped claw fingers curling downward
        for ci, off_x in enumerate((-3.2, 0.0, 3.2)):
            p_start = (5.6 * sx + off_x * 0.9, -20.8, 10.6 - abs(off_x) * 0.35)
            p_end = (5.6 * sx + off_x * 1.05, -24.4 + (1.0 if ci == 1 else 0.2), 12.2 - abs(off_x) * 0.3)
            arm.add_limb(p_start, p_end, 1.55, 0.5, sides=5, uv_side=UV_GLOW_HOT if ci == 1 else UV_METAL, uv_cap=UV_GLOW_PURE)
        if name == "armr":
            arm.children.append(PieceMesh("flare", (5.6, -19.2, 12.8)))
        torso.children.append(arm)

    base.children.append(torso)
    return base, 28.0, 46.0, (0.0, 22.0, 1.0)


# ---------------------------------------------------------------------------
# 2. zzz_moba_blue_buff — Blue Sentinel (ancient sapphire runic stone golem)
# ---------------------------------------------------------------------------

def build_blue_buff() -> Tuple[PieceMesh, float, float, Vec3]:
    base = PieceMesh("base", (0.0, 0.0, 0.0))

    # Heavy mossy granite pillar legs (hip at y=16.5, grounded at y=0)
    for name, sx in (("legl", -1.0), ("legr", 1.0)):
        leg = PieceMesh(name, (8.6 * sx, 16.5, 0.0))
        # Upper stone thigh monolith
        leg.add_prism(6, 4.9, 5.8, -8.5, 1.0, center=(1.2 * sx, 0.0, 0.0), uv_side=UV_PRIMARY, uv_cap=UV_METAL, phase=math.pi / 6)
        # Mossy verdigris knee cap ring + glowing rune strip
        leg.add_prism(6, 5.4, 5.2, -9.8, -6.6, center=(1.6 * sx, 0.0, 0.4), uv_side=UV_TEAM, uv_cap=UV_METAL)
        leg.add_limb((1.6 * sx, -7.2, 4.8), (1.8 * sx, -13.2, 4.6), 0.9, 0.9, sides=4, uv_side=UV_GLOW_PURE, uv_cap=UV_GLOW_HOT)
        # Lower heavy granite shin block
        leg.add_prism(6, 6.2, 4.8, -16.2, -8.5, center=(1.8 * sx, 0.0, 0.2), uv_side=UV_PRIMARY, uv_cap=UV_METAL)
        # Grounded wide mossy stone slab foot at y=0
        leg.add_tapered_box(
            1.8 * sx - 5.4, 1.8 * sx + 5.4, -5.0, 7.6, -16.5,
            1.8 * sx - 4.4, 1.8 * sx + 4.4, -4.0, 5.6, -12.6,
            uv_side=UV_METAL, uv_top=UV_TEAM, uv_front=UV_PRIMARY,
        )
        base.children.append(leg)

    # Hulking monolithic torso with bright cyan chest rune core
    torso = PieceMesh("torso", (0.0, 17.0, 0.0))
    # Stone waist pedestal + glowing loin rune
    torso.add_prism(8, 7.8, 9.6, -1.5, 5.5, center=(0.0, 0.0, 0.0), uv_side=UV_METAL, uv_cap=UV_PRIMARY, phase=math.pi / 8)
    torso.add_tapered_box(-3.8, 3.8, 5.8, 8.8, -4.8, -3.2, 3.2, 5.2, 7.8, 4.2, uv_side=UV_TEAM, uv_top=UV_TEAM, uv_front=UV_GLOW)
    # Massive monolithic upper chest slab
    torso.add_tapered_box(
        -10.2, 10.2, -7.8, 7.6, 4.5,
        -14.8, 14.8, -10.5, 10.2, 18.8,
        uv_side=UV_PRIMARY, uv_top=UV_TEAM, uv_front=UV_PRIMARY,
    )
    # Layered mossy granite shoulder bridge cap
    torso.add_tapered_box(
        -12.5, 12.5, -9.2, 7.8, 17.8,
        -9.5, 9.5, -6.5, 5.8, 22.0,
        uv_side=UV_TEAM, uv_top=UV_PRIMARY, uv_front=UV_TEAM,
    )
    # Iconic glowing cyan chest rune core + protective stone ring cradle
    torso.add_ring(
        8,
        major_r=5.8,
        minor_rx=1.7,
        minor_ry=1.6,
        center=(0.0, 0.0, 0.0),
        uv_outer=UV_METAL,
        uv_inner=UV_GLOW_PURE,
        uv_cap=UV_TEAM,
        transform=_tf_local((0.0, 12.2, 10.8), rx_deg=90.0),
    )
    torso.add_octahedron(4.2, 6.2, center=(0.0, 12.2, 11.4), uv_rect=UV_GLOW_HOT)
    # Runic chest chevron trim
    for sx in (-1.0, 1.0):
        torso.add_limb((5.5 * sx, 16.5, 9.6), (12.2 * sx, 18.0, 9.2), 1.0, 0.85, sides=4, uv_side=UV_GLOW_PURE, uv_cap=UV_GLOW_HOT)
        torso.add_limb((5.0 * sx, 9.0, 9.2), (10.5 * sx, 7.2, 8.0), 0.9, 0.7, sides=4, uv_side=UV_GLOW_PURE, uv_cap=UV_GLOW_HOT)

    # Dorsal ancient stone obelisk monoliths rising behind back
    for dx, h_top, tilt_z in ((0.0, 30.2, 0.0), (-6.8, 26.6, -16.0), (6.8, 26.6, 16.0)):
        tf = _tf_local((dx, 16.8, -8.8), rx_deg=-18.0, rz_deg=tilt_z)
        torso.add_tapered_box(-2.4, 2.4, -2.0, 2.0, 0.0, -1.2, 1.2, -1.2, 1.2, h_top - 16.8, uv_side=UV_METAL, uv_top=UV_GLOW_PURE, uv_front=UV_TEAM, transform=tf)
        torso.add_octahedron(1.5, 2.8, center=(0.0, h_top - 16.0, 0.0), uv_rect=UV_GLOW_HOT, transform=tf)

    # Floating runic shoulder monoliths (clear gap for hovering read!)
    for name, sx in (("shldrl", -1.0), ("shldrr", 1.0)):
        sh = PieceMesh(name, (19.6 * sx, 22.0, 0.0))
        sh.add_tapered_box(-3.6, 3.6, -4.4, 4.4, -2.6, -2.4, 2.4, -3.2, 3.2, 4.4, uv_side=UV_PRIMARY, uv_top=UV_TEAM, uv_front=UV_PRIMARY)
        # Glowing cyan underside rune crystal levitating the monolith
        sh.add_octahedron(2.6, 3.0, center=(0.0, -3.4, 0.0), uv_rect=UV_GLOW_PURE)
        # Small top stone cap horn
        sh.add_prism(4, 2.4, 0.9, 4.4, 8.0, uv_side=UV_TEAM, uv_cap=UV_GLOW_HOT, phase=math.pi / 4)
        torso.children.append(sh)

    # Horned stone guardian head (proud taller monolith helm!)
    head = PieceMesh("head", (0.0, 22.2, 5.4))
    # Heavy stone neck collar
    head.add_prism(6, 5.4, 4.6, -2.4, 2.8, center=(0.0, 0.0, -1.0), uv_side=UV_METAL, uv_cap=UV_PRIMARY)
    # Angular monolithic guardian helm
    head.add_tapered_box(-5.6, 5.6, -4.6, 4.8, 1.5, -4.4, 4.4, -3.8, 4.0, 8.4, uv_side=UV_PRIMARY, uv_top=UV_TEAM, uv_front=UV_PRIMARY)
    # Glowing cyan visor eyes
    head.add_box(-3.8, 3.8, 4.5, 5.9, 4.2, 5.2, uv_side=UV_GLOW_HOT, uv_top=UV_GLOW_HOT, uv_front=UV_GLOW_HOT)
    # Heavy carved jaw slab
    head.add_tapered_box(-3.6, 3.6, 2.0, 5.6, -0.5, -4.2, 4.2, 2.2, 5.2, 3.6, uv_side=UV_METAL, uv_top=UV_PRIMARY, uv_front=UV_TEAM)
    # Twin dramatic curved stone crescent horns sweeping wider outward
    for sx in (-1.0, 1.0):
        _add_curved_horn(
            head,
            [
                ((4.6 * sx, 6.8, 0.4), 2.1),
                ((8.8 * sx, 9.6, 1.0), 1.45),
                ((7.8 * sx, 13.0, 1.8), 0.35),
            ],
            uv_side=UV_METAL,
            tip_uv=UV_GLOW_PURE,
            sides=5,
        )
    # Floating tiny crown rune shard at peak
    head.add_octahedron(1.7, 2.8, center=(0.0, 11.2, 0.8), uv_rect=UV_GLOW_HOT)
    torso.children.append(head)

    # Colossal boulder-fist arms
    for name, sx in (("arml", -1.0), ("armr", 1.0)):
        arm = PieceMesh(name, (15.4 * sx, 13.5, 0.2))
        # Upper granite arm segment
        arm.add_prism(6, 4.6, 4.2, -9.2, 0.8, center=(1.8 * sx, 0.0, 0.0), uv_side=UV_PRIMARY, uv_cap=UV_METAL)
        # Elbow moss collar + glowing rune band
        arm.add_ring(6, major_r=4.6, minor_rx=1.2, minor_ry=1.3, center=(2.4 * sx, -9.0, 1.2), uv_outer=UV_GLOW_PURE, uv_inner=UV_GLOW_HOT, uv_cap=UV_METAL)
        # Massive faceted stone boulder gauntlet forearm
        arm.add_limb((2.4 * sx, -9.2, 1.2), (3.4 * sx, -18.2, 5.4), 4.6, 6.8, sides=6, uv_side=UV_TEAM, uv_cap=UV_PRIMARY)
        # Giant boulder fist block + cyan knuckle rune studs
        fist_tf = _tf_local((3.6 * sx, -19.2, 6.2), rx_deg=18.0)
        arm.add_tapered_box(-5.2, 5.2, -4.8, 5.4, -4.6, -4.4, 4.4, -4.2, 4.6, 4.2, uv_side=UV_PRIMARY, uv_top=UV_TEAM, uv_front=UV_METAL, transform=fist_tf)
        for kx in (-2.8, 0.0, 2.8):
            arm.add_octahedron(1.25, 1.45, center=(3.6 * sx + kx, -19.4, 10.6), uv_rect=UV_GLOW_HOT)
        if name == "armr":
            arm.children.append(PieceMesh("flare", (3.6, -19.2, 11.4)))
        torso.children.append(arm)

    base.children.append(torso)
    return base, 28.0, 48.0, (0.0, 23.0, 0.5)


# ---------------------------------------------------------------------------
# 3 & 4. zzz_moba_raptor_big / zzz_moba_raptor_small — Crimson Raptors
# ---------------------------------------------------------------------------

def _build_raptor_model(scale: float = 1.0, chick: bool = False) -> Tuple[PieceMesh, float, float, Vec3]:
    """Build either the Crimson Raptor alpha or agile smaller Raptor Chick."""
    base = PieceMesh("base", (0.0, 0.0, 0.0))
    leg_hip_y = 11.8 * scale
    leg_x = (4.4 if not chick else 4.0) * scale

    for name, sx in (("legl", -1.0), ("legr", 1.0)):
        leg = PieceMesh(name, (leg_x * sx, leg_hip_y, -0.5 * scale))
        # Muscular feathered thigh sloping back to hock
        _add_local_ellipsoid(leg, 2.2 * scale, 3.8 * scale, 2.8 * scale, (0.4 * sx, -2.6 * scale, -0.6 * scale), uv_rect=UV_PRIMARY, lat_segs=5, lon_segs=8, rx_deg=-18.0)
        leg.add_limb((0.4 * sx, -3.2 * scale, -1.0 * scale), (0.8 * sx, -6.2 * scale, -2.1 * scale), 1.8 * scale, 1.15 * scale, sides=6, uv_side=UV_TEAM, uv_cap=UV_TEAM)
        # Slender dark scaly bird shank angling forward to ground
        leg.add_limb((0.8 * sx, -6.2 * scale, -2.1 * scale), (0.9 * sx, -leg_hip_y + 0.65 * scale, 0.8 * scale), 1.05 * scale, 0.85 * scale, sides=5, uv_side=UV_METAL, uv_cap=UV_METAL)
        # Splayed bird talons grounded at y=0
        _add_toe_fan(
            leg,
            (0.9 * sx, -leg_hip_y + 0.65 * scale, 1.0 * scale),
            toe_len=3.4 * scale,
            toe_r=0.72 * scale,
            claw_len=1.35 * scale,
            uv_toe=UV_METAL,
            uv_claw=UV_METAL,
            spread_deg=32.0,
        )
        # Rear spur talon
        leg.add_limb((0.9 * sx, -leg_hip_y + 0.7 * scale, 0.2 * scale), (0.9 * sx, 0.2 - leg_hip_y, -2.5 * scale), 0.65 * scale, 0.15 * scale, sides=5, uv_side=UV_METAL, uv_cap=UV_METAL)
        base.children.append(leg)

    # Sleek leaning avian torso
    torso = PieceMesh("torso", (0.0, 12.2 * scale, -0.4 * scale))
    _add_local_ellipsoid(torso, 5.2 * scale, 4.6 * scale, 7.6 * scale, (0.0, 1.4 * scale, 0.8 * scale), uv_rect=UV_PRIMARY, lat_segs=6, lon_segs=10, rx_deg=-20.0)
    # Bright golden-amber breast ruff plumage
    _add_local_ellipsoid(torso, 4.5 * scale, 3.8 * scale, 4.2 * scale, (0.0, 2.2 * scale, 4.8 * scale), uv_rect=UV_TEAM, lat_segs=5, lon_segs=8, rx_deg=-22.0)

    # Sweeping fan tail plumage (longer & wider on adult alpha, compact cute fan on chick)
    tail_count = 3 if chick else 5
    tail_len = 7.8 if chick else 13.6
    for ti in range(tail_count):
        frac = 0.0 if tail_count == 1 else (ti / (tail_count - 1) - 0.5)
        yaw_deg = frac * (46.0 if chick else 66.0)
        ar = math.radians(yaw_deg)
        p0 = (0.0, 0.8 * scale, -5.2 * scale)
        p1 = (math.sin(ar) * (tail_len + 0.6) * scale, (5.4 - abs(frac) * 1.6) * scale, -5.2 * scale - math.cos(ar) * tail_len * scale)
        uv_f = UV_TEAM if (ti % 2 == 1 or abs(frac) > 0.35) else UV_PRIMARY
        torso.add_blade(p0, p1, width=2.8 * scale, thickness=0.62 * scale, normal_hint=(0.0, 1.0, 0.25), uv_rect=uv_f)

    # Head with fierce hooked golden beak & sweeping crest mohawk
    head_scale = 1.24 if chick else 1.0
    head = PieceMesh("head", (0.0, 4.6 * scale, 5.8 * scale))
    # Arched feathered neck
    head.add_limb((0.0, -1.6 * scale, -1.4 * scale), (0.0, 4.2 * scale, 2.0 * scale), 3.0 * scale, 2.1 * scale * head_scale, sides=6, uv_side=UV_PRIMARY, uv_cap=UV_PRIMARY)
    # Skull
    skull_c = (0.0, 5.2 * scale, 2.8 * scale)
    _add_local_ellipsoid(head, 3.0 * scale * head_scale, 2.6 * scale * head_scale, 3.6 * scale * head_scale, skull_c, uv_rect=UV_PRIMARY, lat_segs=6, lon_segs=9)
    # Fierce hooked golden upper beak + lower jaw
    beak_base = (0.0, 5.0 * scale, 5.4 * scale * head_scale)
    beak_mid = (0.0, 4.8 * scale, 8.8 * scale * head_scale)
    beak_tip = (0.0, 2.7 * scale, 10.7 * scale * head_scale)
    head.add_limb(beak_base, beak_mid, 1.8 * scale * head_scale, 1.05 * scale * head_scale, sides=5, uv_side=UV_TEAM, uv_cap=UV_TEAM)
    head.add_limb(beak_mid, beak_tip, 1.05 * scale * head_scale, 0.14 * scale, sides=5, uv_side=UV_METAL, uv_cap=UV_METAL)
    head.add_limb((0.0, 4.1 * scale, 5.0 * scale * head_scale), (0.0, 3.8 * scale, 8.0 * scale * head_scale), 1.2 * scale * head_scale, 0.35 * scale, sides=5, uv_side=UV_METAL, uv_cap=UV_METAL)
    # Glowing piercing golden eyes (smooth non-striped glow!)
    for sx in (-1.0, 1.0):
        eye_sz = 0.85 if chick else 0.72
        _add_local_ellipsoid(head, eye_sz * scale * head_scale, eye_sz * 0.9 * scale * head_scale, eye_sz * 0.9 * scale * head_scale, (2.38 * scale * head_scale * sx, 5.7 * scale, 4.1 * scale * head_scale), uv_rect=UV_GLOW_HOT, lat_segs=5, lon_segs=8)
    # Iconic sweeping crest mohawk feathers
    crest_specs = (
        [(0.0, 0.5, -1.8, 3.6, UV_TEAM), (-0.28, 0.35, -2.5, 2.8, UV_PRIMARY), (0.28, 0.35, -2.5, 2.8, UV_PRIMARY)]
        if chick
        else [
            (0.0, 0.95, -4.0, 9.2, UV_TEAM),
            (0.0, 0.72, -5.8, 7.6, UV_PRIMARY),
            (-0.4, 0.55, -5.0, 6.6, UV_TEAM),
            (0.4, 0.55, -5.0, 6.6, UV_TEAM),
        ]
    )
    for ox_f, oy_f, oz_f, blen, uvc in crest_specs:
        p0 = (ox_f * 2.2 * scale, (6.8 + oy_f * 0.4) * scale, (2.2) * scale)
        p1 = (ox_f * 6.4 * scale, (7.6 + blen * 0.68) * scale, (2.2 + oz_f * 1.45) * scale)
        head.add_blade(p0, p1, width=2.0 * scale, thickness=0.55 * scale, normal_hint=(1.0, 0.0, 0.0), uv_rect=uvc)
    head.children.append(PieceMesh("flare", (0.0, 4.2 * scale, 10.6 * scale * head_scale)))
    torso.children.append(head)

    # Widely flared predatory winged arms with layered crimson & gold feather blades
    feather_count = 3 if chick else 5
    wing_span = 6.2 if chick else 11.8
    for name, sx in (("wingl", -1.0), ("wingr", 1.0)):
        wing = PieceMesh(name, (4.8 * sx * scale, 3.0 * scale, 1.4 * scale))
        # Muscular wing arm bone + shoulder plumage
        _add_local_ellipsoid(wing, 2.8 * scale, 2.0 * scale, 2.8 * scale, (1.4 * sx * scale, 0.6 * scale, 0.0), uv_rect=UV_PRIMARY, lat_segs=5, lon_segs=8)
        wing.add_limb((0.8 * sx * scale, 0.5 * scale, 0.0), (wing_span * sx * scale, (2.6 if chick else 4.8) * scale, -0.6 * scale), 1.65 * scale, 0.85 * scale, sides=5, uv_side=UV_PRIMARY, uv_cap=UV_TEAM)
        # Flared feather blades fanning dramatically out and slightly back
        for fi in range(feather_count):
            frac = fi / max(1, feather_count - 1)
            p0 = ((2.4 + frac * (wing_span - 2.6)) * sx * scale, (1.0 + frac * (1.8 if chick else 3.4)) * scale, (0.2 - frac * 0.6) * scale)
            p1 = (
                (4.8 + frac * (5.2 if chick else 10.4)) * sx * scale,
                (1.6 + frac * (2.6 if chick else 5.2)) * scale,
                (-4.8 if chick else -7.2) * scale - (1.0 - abs(frac - 0.5) * 1.6) * (2.0 if chick else 4.6) * scale,
            )
            uv_f = UV_TEAM if (fi % 2 == 1) else UV_PRIMARY
            wing.add_blade(p0, p1, width=2.5 * scale, thickness=0.45 * scale, normal_hint=(0.0, 1.0, 0.35), uv_rect=uv_f)
        torso.children.append(wing)

    base.children.append(torso)
    radius = 16.0 if not chick else 11.0
    height = 28.0 if not chick else 19.0
    return base, radius, height, (0.0, height * 0.5, 0.0)


def build_raptor_big() -> Tuple[PieceMesh, float, float, Vec3]:
    return _build_raptor_model(scale=1.0, chick=False)


def build_raptor_small() -> Tuple[PieceMesh, float, float, Vec3]:
    return _build_raptor_model(scale=0.68, chick=True)


# ---------------------------------------------------------------------------
# 5 & 6. zzz_moba_wolf_big / zzz_moba_wolf_small — Murk Wolves
# ---------------------------------------------------------------------------

def _add_wolf_head(
    parent: PieceMesh,
    piece_name: str,
    offset: Vec3,
    scale: float,
    yaw_deg: float,
    with_flare: bool = False,
) -> PieceMesh:
    """Build a snarling canine wolf head with pointed ears, fangs, and glowing eyes."""
    head = PieceMesh(piece_name, offset)
    tf = _tf_local((0.0, 0.0, 0.0), ry_deg=yaw_deg)

    def _p(pt: Vec3) -> Vec3:
        return tf(pt)

    # Thick furred neck bridge connecting from torso
    head.add_limb(_p((0.0, -3.4 * scale, -3.6 * scale)), _p((0.0, 1.4 * scale, 1.4 * scale)), 3.6 * scale, 2.9 * scale, sides=7, uv_side=UV_PRIMARY, uv_cap=UV_PRIMARY)
    # Ruff collar tuft under chin
    head.add_ellipsoid(3.8 * scale, 3.2 * scale, 3.0 * scale, center=(0.0, 0.0, 0.0), lat_segs=5, lon_segs=8, uv_rect=UV_TEAM, transform=_tf_local(_p((0.0, -0.4 * scale, -0.2 * scale)), ry_deg=yaw_deg))
    # Angular sculpted cranium
    head.add_ellipsoid(3.6 * scale, 3.1 * scale, 4.0 * scale, center=(0.0, 0.0, 0.0), lat_segs=6, lon_segs=9, uv_rect=UV_PRIMARY, transform=_tf_local(_p((0.0, 2.4 * scale, 2.4 * scale)), ry_deg=yaw_deg))
    # Snarling elongated upper muzzle + black obsidian nose
    head.add_limb(_p((0.0, 2.2 * scale, 4.2 * scale)), _p((0.0, 1.6 * scale, 9.6 * scale)), 2.25 * scale, 1.25 * scale, sides=6, uv_side=UV_PRIMARY, uv_cap=UV_METAL)
    head.add_ellipsoid(1.25 * scale, 0.95 * scale, 1.0 * scale, center=(0.0, 0.0, 0.0), lat_segs=4, lon_segs=6, uv_rect=UV_METAL, transform=_tf_local(_p((0.0, 1.8 * scale, 9.8 * scale)), ry_deg=yaw_deg))
    # Slightly parted lower snarling jaw
    head.add_limb(_p((0.0, 0.6 * scale, 3.8 * scale)), _p((0.0, -0.3 * scale, 8.6 * scale)), 1.65 * scale, 0.85 * scale, sides=5, uv_side=UV_METAL, uv_cap=UV_METAL)
    # Glowing predator eyes & gleaming fangs (solid crisp glow!)
    for sx in (-1.0, 1.0):
        head.add_ellipsoid(0.84 * scale, 0.58 * scale, 0.68 * scale, center=(0.0, 0.0, 0.0), lat_segs=5, lon_segs=8, uv_rect=UV_GLOW_HOT, transform=_tf_local(_p((2.15 * scale * sx, 3.2 * scale, 4.6 * scale)), ry_deg=yaw_deg, rz_deg=-18.0 * sx))
        # Upper canine fangs
        head.add_limb(_p((0.95 * scale * sx, 1.0 * scale, 8.2 * scale)), _p((0.95 * scale * sx, -0.35 * scale, 8.4 * scale)), 0.38 * scale, 0.08 * scale, sides=4, uv_side=UV_GLOW_HOT, uv_cap=UV_GLOW_HOT)
        # Sharp pointed wolf ears
        head.add_limb(_p((2.2 * scale * sx, 4.0 * scale, 1.4 * scale)), _p((3.4 * scale * sx, 7.6 * scale, 0.3 * scale)), 1.65 * scale, 0.24 * scale, sides=5, uv_side=UV_TEAM, uv_cap=UV_METAL)
        head.add_limb(_p((2.1 * scale * sx, 4.2 * scale, 2.0 * scale)), _p((3.0 * scale * sx, 6.7 * scale, 0.9 * scale)), 0.8 * scale, 0.14 * scale, sides=4, uv_side=UV_METAL, uv_cap=UV_METAL)
        # Cheek fur ruffs
        head.add_limb(_p((2.6 * scale * sx, 1.8 * scale, 2.2 * scale)), _p((5.0 * scale * sx, 1.2 * scale, -0.4 * scale)), 1.25 * scale, 0.25 * scale, sides=5, uv_side=UV_TEAM, uv_cap=UV_TEAM)

    if with_flare:
        head.children.append(PieceMesh("flare", _p((0.0, 1.1 * scale, 10.2 * scale))))
    parent.children.append(head)
    return head


def _add_canine_legs(base: PieceMesh, scale: float, x_f: float, z_f: float, x_r: float, z_r: float, hip_y: float) -> None:
    """Attach 4 grounded taut canine legs (`legfl`, `legfr`, `legrl`, `legrr`)."""
    # Forelegs
    for name, sx in (("legfl", -1.0), ("legfr", 1.0)):
        leg = PieceMesh(name, (x_f * sx, hip_y, z_f))
        leg.add_limb((0.0, 1.0 * scale, 0.0), (0.3 * sx * scale, -5.2 * scale, -0.6 * scale), 2.5 * scale, 1.65 * scale, sides=6, uv_side=UV_PRIMARY, uv_cap=UV_PRIMARY)
        leg.add_limb((0.3 * sx * scale, -5.2 * scale, -0.6 * scale), (0.35 * sx * scale, -hip_y + 0.95 * scale, 0.8 * scale), 1.55 * scale, 1.25 * scale, sides=6, uv_side=UV_TEAM, uv_cap=UV_METAL)
        _add_local_ellipsoid(leg, 1.65 * scale, 1.05 * scale, 2.2 * scale, (0.35 * sx * scale, -hip_y + 0.95 * scale, 1.5 * scale), uv_rect=UV_METAL, lat_segs=4, lon_segs=6)
        base.children.append(leg)

    # Digitigrade hind legs
    for name, sx in (("legrl", -1.0), ("legrr", 1.0)):
        leg = PieceMesh(name, (x_r * sx, hip_y - 0.5 * scale, z_r))
        _add_local_ellipsoid(leg, 2.2 * scale, 3.6 * scale, 3.2 * scale, (0.2 * sx * scale, -1.8 * scale, -0.2 * scale), uv_rect=UV_PRIMARY, lat_segs=5, lon_segs=8, rx_deg=20.0)
        leg.add_limb((0.2 * sx * scale, -2.6 * scale, -0.5 * scale), (0.4 * sx * scale, -5.8 * scale, -2.4 * scale), 1.8 * scale, 1.25 * scale, sides=6, uv_side=UV_PRIMARY, uv_cap=UV_TEAM)
        leg.add_limb((0.4 * sx * scale, -5.8 * scale, -2.4 * scale), (0.4 * sx * scale, -hip_y + 1.45 * scale, -0.4 * scale), 1.2 * scale, 1.1 * scale, sides=6, uv_side=UV_TEAM, uv_cap=UV_METAL)
        _add_local_ellipsoid(leg, 1.6 * scale, 1.05 * scale, 2.1 * scale, (0.4 * sx * scale, -hip_y + 1.45 * scale, 0.3 * scale), uv_rect=UV_METAL, lat_segs=4, lon_segs=6)
        base.children.append(leg)


def build_wolf_big() -> Tuple[PieceMesh, float, float, Vec3]:
    base = PieceMesh("base", (0.0, 0.0, 0.0))
    _add_canine_legs(base, scale=1.0, x_f=5.8, z_f=6.4, x_r=5.5, z_r=-7.2, hip_y=11.6)

    torso = PieceMesh("torso", (0.0, 12.2, 0.0))
    # Deep wolf chest + hunched shoulders + slender hindquarters
    _add_local_ellipsoid(torso, 6.8, 5.4, 7.6, (0.0, 1.6, 3.6), uv_rect=UV_PRIMARY, lat_segs=6, lon_segs=10, rx_deg=8.0)
    _add_local_ellipsoid(torso, 5.4, 4.4, 6.8, (0.0, 0.6, -4.4), uv_rect=UV_PRIMARY, lat_segs=6, lon_segs=10, rx_deg=-6.0)
    # Thick shadowy violet shoulder mane/ruff wrapping twin necks
    _add_local_ellipsoid(torso, 8.6, 5.6, 5.2, (0.0, 3.2, 6.6), uv_rect=UV_TEAM, lat_segs=6, lon_segs=10, rx_deg=14.0)
    # Glowing magenta spine crystal tufts running down dorsal ridge
    for idx, (z_off, h_s, tilt) in enumerate([(4.2, 6.4, -24.0), (0.8, 5.8, -28.0), (-2.6, 4.8, -32.0), (-6.0, 3.6, -38.0)]):
        _add_local_cone(torso, 5, 1.25 - idx * 0.14, h_s, (0.0, 4.8 - idx * 0.45, z_off), uv_side=UV_GLOW_PURE if idx % 2 == 0 else UV_TEAM, rx_deg=tilt)
    # Sleek sweeping bushy wolf tail
    _add_curved_horn(
        torso,
        [
            ((0.0, 1.2, -9.8), 1.8),
            ((0.0, 1.8, -14.8), 2.55),
            ((0.0, 3.8, -19.2), 2.05),
            ((0.0, 6.2, -21.8), 0.35),
        ],
        uv_side=UV_TEAM,
        tip_uv=UV_GLOW_PURE,
        sides=7,
    )

    # Iconic TWIN snarling wolf heads splayed clearly apart for bold silhouette
    _add_wolf_head(torso, "headl", (-5.6, 5.6, 7.8), scale=0.92, yaw_deg=-26.0, with_flare=False)
    _add_wolf_head(torso, "headr", (5.6, 5.6, 7.8), scale=0.92, yaw_deg=26.0, with_flare=False)
    torso.children.append(PieceMesh("flare", (0.0, 5.5, 17.5)))

    base.children.append(torso)
    return base, 20.0, 24.0, (0.0, 12.0, 0.0)


def build_wolf_small() -> Tuple[PieceMesh, float, float, Vec3]:
    base = PieceMesh("base", (0.0, 0.0, 0.0))
    sc = 0.72
    _add_canine_legs(base, scale=sc, x_f=3.9, z_f=4.8, x_r=3.7, z_r=-5.4, hip_y=8.2)

    torso = PieceMesh("torso", (0.0, 8.5, 0.0))
    _add_local_ellipsoid(torso, 4.2, 3.4, 5.6, (0.0, 1.0, 2.2), uv_rect=UV_PRIMARY, lat_segs=6, lon_segs=9, rx_deg=8.0)
    _add_local_ellipsoid(torso, 3.4, 2.9, 4.8, (0.0, 0.4, -3.4), uv_rect=UV_PRIMARY, lat_segs=5, lon_segs=9, rx_deg=-6.0)
    _add_local_ellipsoid(torso, 4.9, 3.5, 3.2, (0.0, 1.9, 4.4), uv_rect=UV_TEAM, lat_segs=5, lon_segs=8)
    for idx, (z_off, h_s) in enumerate([(2.4, 3.6), (-0.4, 3.0), (-3.0, 2.2)]):
        _add_local_cone(torso, 4, 0.85, h_s, (0.0, 3.3 - idx * 0.35, z_off), uv_side=UV_TEAM, rx_deg=-30.0)
    # Sleek bushy swept tail
    _add_curved_horn(
        torso,
        [
            ((0.0, 0.8, -7.2), 1.3),
            ((0.0, 1.2, -11.0), 1.75),
            ((0.0, 2.8, -14.0), 0.3),
        ],
        uv_side=UV_TEAM,
        tip_uv=UV_PRIMARY,
        sides=6,
    )
    # Sleek single snarling head
    _add_wolf_head(torso, "head", (0.0, 3.2, 5.6), scale=0.80, yaw_deg=0.0, with_flare=True)
    base.children.append(torso)
    return base, 13.0, 16.0, (0.0, 8.0, 0.0)


# ---------------------------------------------------------------------------
# 7, 8 & 9. zzz_moba_krug_big / med / small — Volcanic Rock Krugs
# ---------------------------------------------------------------------------

def _build_krug_model(scale: float, variant: str) -> Tuple[PieceMesh, float, float, Vec3]:
    """Build Ancient Krug (layered basalt turtle-golem), medium Krug, or pebble Mini Krug."""
    base = PieceMesh("base", (0.0, 0.0, 0.0))
    hip_y = (7.6 if variant != "small" else 6.6) * scale
    fx = (11.6 if variant == "big" else (10.2 if variant == "med" else 7.4)) * scale
    rx_pos = (10.6 if variant == "big" else (9.2 if variant == "med" else 6.8)) * scale
    fz = (8.2 if variant != "small" else 5.2) * scale
    rz_pos = (-8.6 if variant != "small" else -5.4) * scale

    # 4 sturdy chunky squat rock legs grounded cleanly at y=0
    for name, sx, z_off, rad_mul in (
        ("legfl", -1.0, fz, 1.18 if variant == "big" else 1.04),
        ("legfr", 1.0, fz, 1.18 if variant == "big" else 1.04),
        ("legrl", -1.0, rz_pos, 1.0),
        ("legrr", 1.0, rz_pos, 1.0),
    ):
        px = fx if z_off > 0 else rx_pos
        leg = PieceMesh(name, (px * sx, hip_y, z_off))
        leg.add_limb((0.0, 0.8 * scale, 0.0), (1.8 * sx * scale, -hip_y + 1.6 * scale, 0.4 * scale), 3.1 * scale * rad_mul, 3.6 * scale * rad_mul, sides=6, uv_side=UV_PRIMARY, uv_cap=UV_METAL)
        # Magma knee/ankle seam ring on big/med krugs
        if variant != "small":
            leg.add_ring(6, major_r=3.4 * scale * rad_mul, minor_rx=0.8 * scale, minor_ry=0.72 * scale, center=(1.4 * sx * scale, -hip_y * 0.45, 0.3 * scale), uv_outer=UV_GLOW_PURE, uv_inner=UV_GLOW_HOT, uv_cap=UV_METAL)
        # Broad stone foot pad at y=0
        leg.add_prism(6, 4.1 * scale * rad_mul, 3.5 * scale * rad_mul, -hip_y, -hip_y + 2.3 * scale, center=(1.9 * sx * scale, 0.0, 0.8 * scale), uv_side=UV_METAL, uv_cap=UV_TEAM)
        base.children.append(leg)

    torso = PieceMesh("torso", (0.0, (8.6 if variant != "small" else 6.8) * scale, -0.4 * scale))

    if variant == "small":
        # Cute/fierce rounded pebble-beetle Mini Krug!
        _add_local_ellipsoid(torso, 8.2 * scale, 5.8 * scale, 8.0 * scale, (0.0, 1.2 * scale, 0.0), uv_rect=UV_GLOW_PURE, lat_segs=6, lon_segs=10)
        # Left & right domed basalt shell halves leaving glowing center crack!
        for sx in (-1.0, 1.0):
            _add_local_ellipsoid(torso, 5.4 * scale, 6.7 * scale, 8.6 * scale, (4.0 * sx * scale, 1.8 * scale, -0.2 * scale), uv_rect=UV_PRIMARY if sx < 0 else UV_TEAM, lat_segs=6, lon_segs=10, rz_deg=-10.0 * sx)
        # Cute rocky crest cap
        _add_local_ellipsoid(torso, 5.6 * scale, 3.4 * scale, 5.2 * scale, (0.0, 6.5 * scale, -1.0 * scale), uv_rect=UV_TEAM, lat_segs=5, lon_segs=8)
    else:
        # Glowing smooth molten amber core visible inside fissures between layered rock carapace slabs
        _add_local_ellipsoid(torso, 11.2 * scale, 6.0 * scale, 11.8 * scale, (0.0, 1.4 * scale, 0.0), uv_rect=UV_GLOW_PURE, lat_segs=6, lon_segs=10)
        # Lower stone underbelly shield
        _add_local_ellipsoid(torso, 11.6 * scale, 3.6 * scale, 12.0 * scale, (0.0, -2.0 * scale, 0.2 * scale), uv_rect=UV_METAL, lat_segs=5, lon_segs=10)
        # Layered volcanic basalt carapace plates (tucked low over flanks for dramatic molten seams!)
        plate_specs = (
            [
                # (rx, ry, rz, cx, cy, cz, uv, tilt_x, tilt_z)
                (9.0, 5.8, 8.4, 0.0, 6.4, -0.8, UV_PRIMARY, -6.0, 0.0),
                (6.8, 4.6, 6.4, 0.0, 9.2, -2.2, UV_TEAM, -12.0, 0.0),
                (6.9, 5.6, 7.8, -7.8, 2.4, 2.2, UV_PRIMARY, 10.0, 26.0),
                (6.9, 5.6, 7.8, 7.8, 2.4, 2.2, UV_PRIMARY, 10.0, -26.0),
                (6.6, 5.0, 7.4, -7.4, 2.2, -5.6, UV_TEAM, -14.0, 24.0),
                (6.6, 5.0, 7.4, 7.4, 2.2, -5.6, UV_TEAM, -14.0, -24.0),
            ]
            if variant == "big"
            else [
                (8.4, 5.4, 8.4, 0.0, 5.2, -0.6, UV_PRIMARY, -5.0, 0.0),
                (6.6, 5.0, 7.4, -6.8, 2.0, 0.4, UV_TEAM, 4.0, 28.0),
                (6.6, 5.0, 7.4, 6.8, 2.0, 0.4, UV_TEAM, 4.0, -28.0),
                (6.2, 4.4, 6.0, 0.0, 2.6, -7.4, UV_PRIMARY, -22.0, 0.0),
            ]
        )
        for prx, pry, prz, pcx, pcy, pcz, uvc, tx, tz in plate_specs:
            _add_local_ellipsoid(
                torso,
                prx * scale,
                pry * scale,
                prz * scale,
                (pcx * scale, pcy * scale, pcz * scale),
                uv_rect=uvc,
                lat_segs=5,
                lon_segs=8,
                rx_deg=tx,
                rz_deg=tz,
            )
        # Jagged volcanic ridge spikes along shell spine
        if variant == "big":
            for sx in (-1.0, 1.0):
                _add_local_cone(torso, 5, 2.4 * scale, 5.8 * scale, (3.6 * sx * scale, 9.6 * scale, -3.2 * scale), uv_side=UV_METAL, rx_deg=-24.0, rz_deg=-18.0 * sx)
            _add_local_cone(torso, 5, 2.8 * scale, 6.6 * scale, (0.0, 10.6 * scale, -0.6 * scale), uv_side=UV_TEAM, rx_deg=-14.0)
        # Stubby rocky tail
        _add_local_cone(torso, 5, 2.8 * scale, 5.8 * scale, (0.0, -0.2 * scale, -11.8 * scale), uv_side=UV_METAL, rx_deg=-96.0)

    # Organic sculpted rocky turtle-golem head peeking out beneath front carapace
    if variant == "small":
        head = PieceMesh("head", (0.0, -0.2 * scale, 6.8 * scale))
        _add_local_ellipsoid(head, 5.4 * scale, 3.8 * scale, 4.6 * scale, (0.0, 0.8 * scale, 1.4 * scale), uv_rect=UV_PRIMARY, lat_segs=6, lon_segs=9)
        _add_local_ellipsoid(head, 5.0 * scale, 1.8 * scale, 3.2 * scale, (0.0, 2.8 * scale, 2.4 * scale), uv_rect=UV_TEAM, lat_segs=5, lon_segs=8, rx_deg=12.0)
        # Big adorable glowing smooth amber eyes!
        for sx in (-1.0, 1.0):
            _add_local_ellipsoid(head, 1.75 * scale, 1.65 * scale, 1.25 * scale, (2.4 * sx * scale, 1.5 * scale, 4.6 * scale), uv_rect=UV_GLOW_HOT, lat_segs=6, lon_segs=9)
            _add_local_cone(head, 4, 0.9 * scale, 2.4 * scale, (2.0 * sx * scale, -1.2 * scale, 4.4 * scale), uv_side=UV_METAL, rx_deg=110.0)
        head.children.append(PieceMesh("flare", (0.0, 0.2 * scale, 6.0 * scale)))
    else:
        head = PieceMesh("head", (0.0, 0.8 * scale, 11.4 * scale))
        # Sculpted angular basalt cranium + overhanging stone brow ridge
        _add_local_ellipsoid(head, 6.4 * scale, 4.2 * scale, 5.6 * scale, (0.0, 1.8 * scale, 1.6 * scale), uv_rect=UV_PRIMARY, lat_segs=6, lon_segs=9)
        _add_local_ellipsoid(head, 6.6 * scale, 2.0 * scale, 4.2 * scale, (0.0, 3.8 * scale, 3.4 * scale), uv_rect=UV_TEAM, lat_segs=5, lon_segs=9, rx_deg=14.0)
        # Sculpted protruding rocky underbite jaw + glowing amber maw crack
        _add_local_ellipsoid(head, 5.6 * scale, 2.4 * scale, 5.0 * scale, (0.0, -1.5 * scale, 3.2 * scale), uv_rect=UV_METAL, lat_segs=5, lon_segs=9, rx_deg=8.0)
        _add_local_ellipsoid(head, 4.0 * scale, 1.05 * scale, 2.0 * scale, (0.0, -0.1 * scale, 5.4 * scale), uv_rect=UV_GLOW_PURE, lat_segs=4, lon_segs=7)
        for sx in (-1.0, 1.0):
            # Smooth glowing magma eyes tucked beneath heavy stone brow
            _add_local_ellipsoid(head, 1.65 * scale, 1.15 * scale, 1.2 * scale, (2.8 * sx * scale, 2.1 * scale, 5.2 * scale), uv_rect=UV_GLOW_HOT, lat_segs=5, lon_segs=8, rz_deg=-15.0 * sx)
            # Blunt obsidian lower tusks
            _add_local_cone(head, 5, 1.1 * scale, 3.2 * scale, (3.2 * sx * scale, -0.6 * scale, 5.8 * scale), uv_side=UV_METAL, rx_deg=18.0)
        head.children.append(PieceMesh("flare", (0.0, 0.0, 7.6 * scale)))

    torso.children.append(head)
    base.children.append(torso)
    radius = {"big": 22.0, "med": 15.0, "small": 10.0}[variant]
    height = {"big": 24.0, "med": 17.0, "small": 11.0}[variant]
    return base, radius, height, (0.0, height * 0.48, 0.0)


def build_krug_big() -> Tuple[PieceMesh, float, float, Vec3]:
    return _build_krug_model(scale=1.0, variant="big")


def build_krug_med() -> Tuple[PieceMesh, float, float, Vec3]:
    return _build_krug_model(scale=0.71, variant="med")


def build_krug_small() -> Tuple[PieceMesh, float, float, Vec3]:
    return _build_krug_model(scale=0.50, variant="small")


# ---------------------------------------------------------------------------
# 10. zzz_moba_gromp — Gromp (giant plump bioluminescent swamp toad)
# ---------------------------------------------------------------------------

def build_gromp() -> Tuple[PieceMesh, float, float, Vec3]:
    base = PieceMesh("base", (0.0, 0.0, 0.0))

    # Folded muscular webbed hind frog legs (grounded at y=0)
    for name, sx in (("legl", -1.0), ("legr", 1.0)):
        leg = PieceMesh(name, (10.5 * sx, 8.2, -6.5))
        # Huge bulging squatting frog thigh
        _add_local_ellipsoid(leg, 5.2, 5.8, 7.4, (2.2 * sx, -0.2, 1.8), uv_rect=UV_PRIMARY, lat_segs=6, lon_segs=10, rx_deg=-26.0, ry_deg=24.0 * sx)
        # Bioluminescent venom spot on outer thigh
        _add_local_ellipsoid(leg, 1.8, 1.8, 2.2, (6.4 * sx, 1.4, 2.0), uv_rect=UV_GLOW_PURE, lat_segs=4, lon_segs=7)
        # Lower bent shin sloping back down to ankle
        leg.add_limb((3.8 * sx, -2.6, 5.6), (4.6 * sx, -7.2, -2.2), 3.1, 2.1, sides=6, uv_side=UV_TEAM, uv_cap=UV_TEAM)
        # Wide splayed 3-toed webbed frog foot flat on ground
        _add_toe_fan(leg, (4.8 * sx, -7.4, -0.8), toe_len=8.4, toe_r=1.15, claw_len=0.0, uv_toe=UV_PRIMARY, spread_deg=32.0, yaw_offset=18.0 * sx)
        # Webbing membrane wedge between hind toes
        leg.add_tapered_box(
            -3.6, 3.6, 0.0, 5.8, -0.45,
            -4.4, 4.4, 2.0, 7.2, 0.25,
            uv_side=UV_TEAM, uv_top=UV_TEAM, uv_front=UV_TEAM,
            transform=_tf_local((4.8 * sx, -7.75, -0.8), ry_deg=18.0 * sx),
        )
        base.children.append(leg)

    # Stout bowed front frog forelegs bracing the plump body
    for name, sx in (("armfl", -1.0), ("armfr", 1.0)):
        arm = PieceMesh(name, (9.4 * sx, 9.0, 7.2))
        arm.add_limb((0.0, 0.5, 0.0), (2.8 * sx, -4.4, 2.2), 2.8, 2.2, sides=6, uv_side=UV_PRIMARY, uv_cap=UV_PRIMARY)
        arm.add_limb((2.8 * sx, -4.4, 2.2), (1.8 * sx, -8.2, 3.8), 2.2, 2.0, sides=6, uv_side=UV_TEAM, uv_cap=UV_TEAM)
        _add_toe_fan(arm, (1.8 * sx, -8.2, 4.2), toe_len=4.6, toe_r=0.95, claw_len=0.0, uv_toe=UV_PRIMARY, spread_deg=35.0, yaw_offset=12.0 * sx)
        base.children.append(arm)

    # Huge plump squatting swamp toad body
    torso = PieceMesh("torso", (0.0, 9.2, -1.2))
    # Pear-shaped wide frog trunk angled upward toward snout
    _add_local_ellipsoid(torso, 12.6, 9.2, 12.8, (0.0, 2.4, -0.4), uv_rect=UV_PRIMARY, lat_segs=7, lon_segs=12, rx_deg=-18.0)
    # Cool bog-teal arched dorsal saddle
    _add_local_ellipsoid(torso, 10.2, 5.2, 10.6, (0.0, 6.2, -2.6), uv_rect=UV_TEAM, lat_segs=6, lon_segs=10, rx_deg=-22.0)
    # Bioluminescent emerald-cyan venom spots/warts glowing across back!
    for wx, wy, wz, wr in [
        (0.0, 10.6, -2.8, 2.2),
        (-5.6, 8.8, -1.4, 1.9),
        (5.6, 8.8, -1.4, 1.9),
        (-4.2, 8.0, -7.2, 1.7),
        (4.2, 8.0, -7.2, 1.7),
        (-8.6, 5.6, -4.6, 1.5),
        (8.6, 5.6, -4.6, 1.5),
        (0.0, 7.6, -8.8, 1.8),
    ]:
        _add_local_ellipsoid(torso, wr, wr * 0.72, wr, (wx, wy, wz), uv_rect=UV_GLOW_PURE, lat_segs=4, lon_segs=7)
    # Tiny signature glowing swamp toadstools sprouting off rear hump
    for mx, my, mz, mh, mr in ((-5.2, 7.8, -6.2, 3.6, 2.1), (4.6, 7.2, -7.4, 2.8, 1.65)):
        torso.add_limb((mx, my, mz), (mx * 1.08, my + mh, mz - 0.5), 0.55, 0.42, sides=5, uv_side=UV_TEAM, uv_cap=UV_TEAM)
        torso.add_dome(mr, mr * 0.72, center=(mx * 1.08, my + mh - 0.2, mz - 0.5), lat_segs=4, lon_segs=8, uv_rect=UV_GLOW_HOT)

    # Wide grinning blunt toad head + puffed glowing throat sac + bulging GOLDEN eyes!
    head = PieceMesh("head", (0.0, 5.8, 8.2))
    # Broad blunt toad snout
    _add_local_ellipsoid(head, 9.8, 5.6, 7.2, (0.0, 1.8, 2.4), uv_rect=UV_PRIMARY, lat_segs=6, lon_segs=10)
    # Wide grinning upper lip rim
    _add_local_ellipsoid(head, 10.1, 2.1, 6.2, (0.0, 0.8, 4.4), uv_rect=UV_TEAM, lat_segs=5, lon_segs=10)
    # Massive puffed glowing emerald-cyan throat sac underneath jaw (smooth bioluminescence!)
    _add_local_ellipsoid(head, 8.0, 5.4, 6.4, (0.0, -3.0, 3.8), uv_rect=UV_GLOW_PURE, lat_segs=7, lon_segs=12)
    # Glowing mouth venom line inside grin
    _add_local_ellipsoid(head, 6.8, 0.85, 2.2, (0.0, 0.2, 7.8), uv_rect=UV_GLOW_HOT, lat_segs=4, lon_segs=8)
    # Twin iconic bulging GOLDEN eyes perched high on head!
    for sx in (-1.0, 1.0):
        # Swamp-teal eyelid ridge dome
        _add_local_ellipsoid(head, 3.6, 3.2, 3.5, (5.2 * sx, 6.8, 3.2), uv_rect=UV_TEAM, lat_segs=6, lon_segs=10)
        # Smooth glossy golden-amber eyeball orb
        _add_local_ellipsoid(head, 2.6, 2.5, 2.6, (5.6 * sx, 7.0, 4.8), uv_rect=UV_METAL_SMOOTH, lat_segs=7, lon_segs=12)
        # Subtle dark emerald horizontal toad pupil + bright glint
        _add_local_ellipsoid(head, 1.4, 0.42, 0.55, (5.8 * sx, 7.1, 7.1), uv_rect=UV_TEAM, lat_segs=4, lon_segs=7)
        _add_local_ellipsoid(head, 0.48, 0.42, 0.4, (6.3 * sx, 7.7, 7.1), uv_rect=UV_GLOW_HOT, lat_segs=4, lon_segs=6)
    # Mouth venom spit emission point
    head.children.append(PieceMesh("flare", (0.0, 0.4, 10.2)))

    torso.children.append(head)
    base.children.append(torso)
    return base, 20.0, 24.0, (0.0, 11.5, 0.0)


# ---------------------------------------------------------------------------
# UnitDef & LUS Animation Generators
# ---------------------------------------------------------------------------

def _make_unitdef_lua(cfg: Dict[str, Any]) -> str:
    uid = cfg["id"]
    scale = float(cfg.get("scale", 1.0))
    fp = int(cfg.get("footprint", 3 if cfg["movementclass"] == "BOT3" else 2))
    r = cfg["radius"] * scale
    h = cfg["height"] * scale
    col_x = int(round(r * 1.45))
    col_y = int(round(h))
    col_z = int(round(r * 1.50))
    mid_y = int(round(h * 0.48))
    w_name = cfg["weapon_name"]
    w_key = w_name.lower().replace(" ", "_").replace("-", "_")
    w_def = w_key.upper()
    rgb = cfg["weapon_rgb"]
    ceg = cfg.get("explosiongenerator", "custom:plasmahit-small")
    w_vel = cfg.get("weaponvelocity", 850)
    w_dur = cfg.get("duration", 0.06)
    w_thick = cfg.get("thickness", 3.6)
    sound_start = cfg.get("soundstart", "lasrfir3")

    return f"""return {{
\t{uid} = {{
\t\tbuildpic = "{uid}.dds",
\t\tbuildtime = 1000,
\t\tcanattack = true,
\t\tcanguard = true,
\t\tcanmove = true,
\t\tcanpatrol = true,
\t\tcanstop = true,
\t\tcapturable = false,
\t\tcollisionvolumeoffsets = "0 {mid_y} 0",
\t\tcollisionvolumescales = "{col_x} {col_y} {col_z}",
\t\tcollisionvolumetype = "Box",
\t\tcorpse = "",
\t\tenergycost = 0,
\t\texplodeas = "{cfg['explodeas']}",
\t\tfootprintx = {fp},
\t\tfootprintz = {fp},
\t\thealth = {cfg['health']},
\t\tmaxacc = 0.2,
\t\tmaxdec = 0.3,
\t\tmaxslope = 36,
\t\tmaxwaterdepth = 30,
\t\tmetalcost = 0,
\t\tmovementclass = "{cfg['movementclass']}",
\t\tmovestate = 0,
\t\tnochasecategory = "VTOL",
\t\tobjectname = "{uid}.s3o",
\t\tpower = 100,
\t\treclaimable = false,
\t\tscript = "{uid}.lua",
\t\tseismicsignature = 0,
\t\tselfdestructas = "{cfg['explodeas']}",
\t\tsightdistance = 360,
\t\tspeed = {cfg['speed']},
\t\tturninplace = true,
\t\tturnrate = 850,
\t\tcustomparams = {{
\t\t\tbounty_metal = "{cfg['bounty_metal']}",
\t\t\tis_jungle_mob = "1",
\t\t\tmoba_camp_unit = "1",
\t\t\tmodel_author = "Within Reason MOBA Pack",
\t\t}},
\t\tsounds = {{
\t\t\tcanceldestruct = "cancel2",
\t\t\tunderattack = "warning1",
\t\t}},
\t\tweapondefs = {{
\t\t\t{w_key} = {{
\t\t\t\tareaofeffect = {cfg.get('aoe', 16)},
\t\t\t\tavoidfeature = false,
\t\t\t\tavoidfriendly = false,
\t\t\t\tcorethickness = 0.32,
\t\t\t\tcraterareaofeffect = 0,
\t\t\t\tcraterboost = 0,
\t\t\t\tcratermult = 0,
\t\t\t\tduration = {w_dur},
\t\t\t\tedgeeffectiveness = 0.25,
\t\t\t\texplosiongenerator = "{ceg}",
\t\t\t\timpulsefactor = 0,
\t\t\t\tname = "{w_name}",
\t\t\t\tnoselfdamage = true,
\t\t\t\trange = {cfg['range']},
\t\t\t\treloadtime = {cfg['reloadtime']},
\t\t\t\trgbcolor = "{rgb}",
\t\t\t\tsoundhitwet = "sizzle",
\t\t\t\tsoundstart = "{sound_start}",
\t\t\t\tthickness = {w_thick},
\t\t\t\ttolerance = 10000,
\t\t\t\tturret = true,
\t\t\t\tweapontype = "LaserCannon",
\t\t\t\tweaponvelocity = {w_vel},
\t\t\t\tdamage = {{
\t\t\t\t\tdefault = {cfg['damage']},
\t\t\t\t\tsubs = 5,
\t\t\t\t}},
\t\t\t}},
\t\t}},
\t\tweapons = {{
\t\t\t[1] = {{
\t\t\t\tbadtargetcategory = "VTOL",
\t\t\t\tdef = "{w_def}",
\t\t\t\tonlytargetcategory = "NOTSUB",
\t\t\t}},
\t\t}},
\t}},
}}
"""


def _make_golem_lus(has_floating_shoulders: bool) -> str:
    extra_decl = 'local shldrl = piece("shldrl")\nlocal shldrr = piece("shldrr")\n' if has_floating_shoulders else ""
    extra_start = "\tStartThread(HoverMonoliths)\n" if has_floating_shoulders else ""
    extra_fn = (
        """local function HoverMonoliths()
\twhile true do
\t\tMove(shldrl, y_axis, 1.8, 2.2)
\t\tMove(shldrr, y_axis, -1.8, 2.2)
\t\tWaitForMove(shldrl, y_axis)
\t\tMove(shldrl, y_axis, -1.8, 2.2)
\t\tMove(shldrr, y_axis, 1.8, 2.2)
\t\tWaitForMove(shldrl, y_axis)
\tend
end

"""
        if has_floating_shoulders
        else ""
    )
    extra_explode = (
        "\tExplode(shldrl, SFX.EXPLODE + SFX.NO_HEATCLOUD)\n\tExplode(shldrr, SFX.EXPLODE + SFX.NO_HEATCLOUD)\n"
        if has_floating_shoulders
        else ""
    )
    return f"""local base = piece("base")
local torso = piece("torso")
local head = piece("head")
local legl = piece("legl")
local legr = piece("legr")
local arml = piece("arml")
local armr = piece("armr")
local flare = piece("flare")
{extra_decl}
local SIG_WALK = 1
local SIG_AIM = 2
local moving = false
local swingArm = 1

{extra_fn}local function WalkLoop()
\tSignal(SIG_WALK)
\tSetSignalMask(SIG_WALK)
\twhile moving do
\t\tTurn(legl, x_axis, math.rad(22), math.rad(110))
\t\tTurn(legr, x_axis, math.rad(-22), math.rad(110))
\t\tTurn(arml, x_axis, math.rad(-16), math.rad(95))
\t\tTurn(armr, x_axis, math.rad(16), math.rad(95))
\t\tMove(torso, y_axis, 1.4, 8.0)
\t\tSleep(340)
\t\tTurn(legl, x_axis, math.rad(-22), math.rad(110))
\t\tTurn(legr, x_axis, math.rad(22), math.rad(110))
\t\tTurn(arml, x_axis, math.rad(16), math.rad(95))
\t\tTurn(armr, x_axis, math.rad(-16), math.rad(95))
\t\tMove(torso, y_axis, 0.0, 8.0)
\t\tSleep(340)
\tend
end

local function IdleLoop()
\twhile true do
\t\tif not moving then
\t\t\tMove(torso, y_axis, 0.8, 1.6)
\t\t\tSleep(900)
\t\t\tMove(torso, y_axis, -0.4, 1.6)
\t\t\tSleep(900)
\t\telse
\t\t\tSleep(250)
\t\tend
\tend
end

local function PunchAnim(arm)
\tTurn(arm, x_axis, math.rad(-58), math.rad(360))
\tSleep(130)
\tTurn(arm, x_axis, math.rad(18), math.rad(240))
\tSleep(180)
\tTurn(arm, x_axis, 0, math.rad(140))
end

function script.Create()
\tStartThread(IdleLoop)
{extra_start}end

function script.StartMoving()
\tmoving = true
\tStartThread(WalkLoop)
end

function script.StopMoving()
\tmoving = false
\tSignal(SIG_WALK)
\tTurn(legl, x_axis, 0, math.rad(140))
\tTurn(legr, x_axis, 0, math.rad(140))
\tTurn(arml, x_axis, 0, math.rad(140))
\tTurn(armr, x_axis, 0, math.rad(140))
\tMove(torso, y_axis, 0, 10.0)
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
\tTurn(head, x_axis, -pitch * 0.4, math.rad(180))
\tWaitForTurn(torso, y_axis)
\treturn true
end

function script.FireWeapon1()
\tlocal arm = (swingArm == 1) and armr or arml
\tStartThread(PunchAnim, arm)
\tswingArm = 3 - swingArm
end

function script.Killed(recentDamage, maxHealth)
{extra_explode}\tExplode(head, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\tExplode(arml, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tExplode(armr, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tExplode(legl, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tExplode(legr, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tExplode(torso, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\treturn 0
end
"""


def _make_raptor_lus() -> str:
    return """local base = piece("base")
local torso = piece("torso")
local head = piece("head")
local legl = piece("legl")
local legr = piece("legr")
local wingl = piece("wingl")
local wingr = piece("wingr")
local flare = piece("flare")

local SIG_WALK = 1
local SIG_AIM = 2
local moving = false

local function WalkLoop()
\tSignal(SIG_WALK)
\tSetSignalMask(SIG_WALK)
\twhile moving do
\t\tTurn(legl, x_axis, math.rad(30), math.rad(220))
\t\tTurn(legr, x_axis, math.rad(-30), math.rad(220))
\t\tTurn(wingl, z_axis, math.rad(-16), math.rad(140))
\t\tTurn(wingr, z_axis, math.rad(16), math.rad(140))
\t\tMove(torso, y_axis, 1.1, 9.0)
\t\tSleep(190)
\t\tTurn(legl, x_axis, math.rad(-30), math.rad(220))
\t\tTurn(legr, x_axis, math.rad(30), math.rad(220))
\t\tTurn(wingl, z_axis, math.rad(12), math.rad(140))
\t\tTurn(wingr, z_axis, math.rad(-12), math.rad(140))
\t\tMove(torso, y_axis, 0.0, 9.0)
\t\tSleep(190)
\tend
end

local function PeckAnim()
\tTurn(head, x_axis, math.rad(38), math.rad(420))
\tTurn(wingl, z_axis, math.rad(-26), math.rad(260))
\tTurn(wingr, z_axis, math.rad(26), math.rad(260))
\tSleep(110)
\tTurn(head, x_axis, 0, math.rad(240))
\tTurn(wingl, z_axis, 0, math.rad(180))
\tTurn(wingr, z_axis, 0, math.rad(180))
end

function script.Create()
end

function script.StartMoving()
\tmoving = true
\tStartThread(WalkLoop)
end

function script.StopMoving()
\tmoving = false
\tSignal(SIG_WALK)
\tTurn(legl, x_axis, 0, math.rad(200))
\tTurn(legr, x_axis, 0, math.rad(200))
\tTurn(wingl, z_axis, 0, math.rad(180))
\tTurn(wingr, z_axis, 0, math.rad(180))
\tMove(torso, y_axis, 0, 10.0)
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
\tTurn(torso, y_axis, heading, math.rad(320))
\tTurn(head, x_axis, -pitch * 0.5, math.rad(240))
\tWaitForTurn(torso, y_axis)
\treturn true
end

function script.FireWeapon1()
\tStartThread(PeckAnim)
end

function script.Killed(recentDamage, maxHealth)
\tExplode(head, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\tExplode(wingl, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tExplode(wingr, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tExplode(legl, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tExplode(legr, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tExplode(torso, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\treturn 0
end
"""


def _make_wolf_lus(two_headed: bool) -> str:
    if two_headed:
        head_decl = 'local headl = piece("headl")\nlocal headr = piece("headr")\n'
        bite_fn = """local biteHead = 1
local function BiteAnim()
\tlocal h = (biteHead == 1) and headl or headr
\tTurn(h, x_axis, math.rad(28), math.rad(360))
\tMove(torso, z_axis, 2.2, 22.0)
\tSleep(120)
\tTurn(h, x_axis, 0, math.rad(220))
\tMove(torso, z_axis, 0, 14.0)
\tbiteHead = 3 - biteHead
end"""
        aim_head = "\tTurn(headl, x_axis, -pitch * 0.4, math.rad(220))\n\tTurn(headr, x_axis, -pitch * 0.4, math.rad(220))\n"
        explode_heads = "\tExplode(headl, SFX.EXPLODE + SFX.NO_HEATCLOUD)\n\tExplode(headr, SFX.EXPLODE + SFX.NO_HEATCLOUD)\n"
    else:
        head_decl = 'local head = piece("head")\n'
        bite_fn = """local function BiteAnim()
\tTurn(head, x_axis, math.rad(28), math.rad(360))
\tMove(torso, z_axis, 1.8, 22.0)
\tSleep(110)
\tTurn(head, x_axis, 0, math.rad(220))
\tMove(torso, z_axis, 0, 14.0)
end"""
        aim_head = "\tTurn(head, x_axis, -pitch * 0.5, math.rad(220))\n"
        explode_heads = "\tExplode(head, SFX.EXPLODE + SFX.NO_HEATCLOUD)\n"

    return f"""local base = piece("base")
local torso = piece("torso")
{head_decl}local legfl = piece("legfl")
local legfr = piece("legfr")
local legrl = piece("legrl")
local legrr = piece("legrr")
local flare = piece("flare")

local SIG_WALK = 1
local SIG_AIM = 2
local moving = false

local function WalkLoop()
\tSignal(SIG_WALK)
\tSetSignalMask(SIG_WALK)
\twhile moving do
\t\tTurn(legfl, x_axis, math.rad(28), math.rad(220))
\t\tTurn(legrr, x_axis, math.rad(28), math.rad(220))
\t\tTurn(legfr, x_axis, math.rad(-28), math.rad(220))
\t\tTurn(legrl, x_axis, math.rad(-28), math.rad(220))
\t\tMove(torso, y_axis, 0.9, 8.0)
\t\tSleep(180)
\t\tTurn(legfl, x_axis, math.rad(-28), math.rad(220))
\t\tTurn(legrr, x_axis, math.rad(-28), math.rad(220))
\t\tTurn(legfr, x_axis, math.rad(28), math.rad(220))
\t\tTurn(legrl, x_axis, math.rad(28), math.rad(220))
\t\tMove(torso, y_axis, 0.0, 8.0)
\t\tSleep(180)
\tend
end

{bite_fn}

function script.Create()
end

function script.StartMoving()
\tmoving = true
\tStartThread(WalkLoop)
end

function script.StopMoving()
\tmoving = false
\tSignal(SIG_WALK)
\tTurn(legfl, x_axis, 0, math.rad(220))
\tTurn(legfr, x_axis, 0, math.rad(220))
\tTurn(legrl, x_axis, 0, math.rad(220))
\tTurn(legrr, x_axis, 0, math.rad(220))
\tMove(torso, y_axis, 0, 10.0)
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
{aim_head}\tWaitForTurn(torso, y_axis)
\treturn true
end

function script.FireWeapon1()
\tStartThread(BiteAnim)
end

function script.Killed(recentDamage, maxHealth)
{explode_heads}\tExplode(legfl, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tExplode(legfr, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tExplode(legrl, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tExplode(legrr, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tExplode(torso, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\treturn 0
end
"""


def _make_krug_lus() -> str:
    return """local base = piece("base")
local torso = piece("torso")
local head = piece("head")
local legfl = piece("legfl")
local legfr = piece("legfr")
local legrl = piece("legrl")
local legrr = piece("legrr")
local flare = piece("flare")

local SIG_WALK = 1
local SIG_AIM = 2
local moving = false

local function WalkLoop()
\tSignal(SIG_WALK)
\tSetSignalMask(SIG_WALK)
\twhile moving do
\t\tTurn(legfl, x_axis, math.rad(18), math.rad(110))
\t\tTurn(legrr, x_axis, math.rad(18), math.rad(110))
\t\tTurn(legfr, x_axis, math.rad(-18), math.rad(110))
\t\tTurn(legrl, x_axis, math.rad(-18), math.rad(110))
\t\tMove(torso, y_axis, 0.8, 6.0)
\t\tSleep(280)
\t\tTurn(legfl, x_axis, math.rad(-18), math.rad(110))
\t\tTurn(legrr, x_axis, math.rad(-18), math.rad(110))
\t\tTurn(legfr, x_axis, math.rad(18), math.rad(110))
\t\tTurn(legrl, x_axis, math.rad(18), math.rad(110))
\t\tMove(torso, y_axis, 0.0, 6.0)
\t\tSleep(280)
\tend
end

local function SlamAnim()
\tTurn(torso, x_axis, math.rad(18), math.rad(220))
\tMove(head, z_axis, 1.8, 16.0)
\tSleep(140)
\tTurn(torso, x_axis, 0, math.rad(120))
\tMove(head, z_axis, 0, 10.0)
end

function script.Create()
end

function script.StartMoving()
\tmoving = true
\tStartThread(WalkLoop)
end

function script.StopMoving()
\tmoving = false
\tSignal(SIG_WALK)
\tTurn(legfl, x_axis, 0, math.rad(140))
\tTurn(legfr, x_axis, 0, math.rad(140))
\tTurn(legrl, x_axis, 0, math.rad(140))
\tTurn(legrr, x_axis, 0, math.rad(140))
\tMove(torso, y_axis, 0, 8.0)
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
\tTurn(head, x_axis, -pitch * 0.4, math.rad(160))
\tWaitForTurn(torso, y_axis)
\treturn true
end

function script.FireWeapon1()
\tStartThread(SlamAnim)
end

function script.Killed(recentDamage, maxHealth)
\tExplode(head, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\tExplode(legfl, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tExplode(legfr, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tExplode(legrl, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tExplode(legrr, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tExplode(torso, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\treturn 0
end
"""


def _make_gromp_lus() -> str:
    return """local base = piece("base")
local torso = piece("torso")
local head = piece("head")
local legl = piece("legl")
local legr = piece("legr")
local armfl = piece("armfl")
local armfr = piece("armfr")
local flare = piece("flare")

local SIG_WALK = 1
local SIG_AIM = 2
local moving = false

local function CroakLoop()
\twhile true do
\t\tMove(torso, y_axis, 0.9, 1.8)
\t\tTurn(head, x_axis, math.rad(-5), math.rad(12))
\t\tSleep(950)
\t\tMove(torso, y_axis, -0.3, 1.8)
\t\tTurn(head, x_axis, math.rad(3), math.rad(12))
\t\tSleep(950)
\tend
end

local function HopLoop()
\tSignal(SIG_WALK)
\tSetSignalMask(SIG_WALK)
\twhile moving do
\t\tTurn(legl, x_axis, math.rad(24), math.rad(140))
\t\tTurn(legr, x_axis, math.rad(24), math.rad(140))
\t\tTurn(armfl, x_axis, math.rad(-18), math.rad(120))
\t\tTurn(armfr, x_axis, math.rad(-18), math.rad(120))
\t\tMove(torso, y_axis, 3.2, 16.0)
\t\tSleep(240)
\t\tTurn(legl, x_axis, 0, math.rad(140))
\t\tTurn(legr, x_axis, 0, math.rad(140))
\t\tTurn(armfl, x_axis, 0, math.rad(120))
\t\tTurn(armfr, x_axis, 0, math.rad(120))
\t\tMove(torso, y_axis, 0.0, 18.0)
\t\tSleep(240)
\tend
end

local function SpitAnim()
\tTurn(head, x_axis, math.rad(-14), math.rad(220))
\tMove(head, z_axis, -1.2, 14.0)
\tSleep(100)
\tTurn(head, x_axis, math.rad(8), math.rad(320))
\tMove(head, z_axis, 1.6, 24.0)
\tSleep(120)
\tTurn(head, x_axis, 0, math.rad(160))
\tMove(head, z_axis, 0, 12.0)
end

function script.Create()
\tStartThread(CroakLoop)
end

function script.StartMoving()
\tmoving = true
\tStartThread(HopLoop)
end

function script.StopMoving()
\tmoving = false
\tSignal(SIG_WALK)
\tTurn(legl, x_axis, 0, math.rad(160))
\tTurn(legr, x_axis, 0, math.rad(160))
\tTurn(armfl, x_axis, 0, math.rad(160))
\tTurn(armfr, x_axis, 0, math.rad(160))
\tMove(torso, y_axis, 0, 12.0)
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
\tTurn(torso, y_axis, heading, math.rad(260))
\tTurn(head, x_axis, -pitch * 0.6, math.rad(220))
\tWaitForTurn(torso, y_axis)
\treturn true
end

function script.FireWeapon1()
\tStartThread(SpitAnim)
end

function script.Killed(recentDamage, maxHealth)
\tExplode(head, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\tExplode(legl, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tExplode(legr, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tExplode(armfl, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tExplode(armfr, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tExplode(torso, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\treturn 0
end
"""


# ---------------------------------------------------------------------------
# Asset Specs Registry (ALL 10 set use_teamcolor=False!)
# ---------------------------------------------------------------------------

JUNGLE_SPECS: List[Dict[str, Any]] = [
    {
        "id": "zzz_moba_red_buff",
        "title": "Red Brambleback",
        "subtitle": "Buff Golem  |  HP 2600  |  110g",
        "badge": "BUFF",
        "builder": build_red_buff,
        "lus_fn": lambda: _make_golem_lus(has_floating_shoulders=False),
        "movementclass": "BOT3",
        "footprint": 4,
        "scale": 1.85,
        "explodeas": "mediumExplosionGeneric",
        "health": 2600,
        "speed": 68,
        "range": 180,
        "damage": 68,
        "reloadtime": 1.35,
        "bounty_metal": "110",
        "weapon_name": "Molten Slam",
        "weapon_rgb": "1.0 0.42 0.08",
        "explosiongenerator": "custom:plasmahit-small",
        "thickness": 4.8,
        "duration": 0.07,
        "weaponvelocity": 900,
        "soundstart": "lasrfir3",
        "radius": 28.0,
        "height": 46.0,
        "accent_rgb": (255, 118, 28),
        "tex_cfg": {
            "primary_rgb": (96, 52, 34),
            "secondary_rgb": (166, 76, 34),
            "glow_rgb": (255, 118, 20),
            "metal_rgb": (54, 40, 34),
            "style": "bark",
            "use_teamcolor": False,
        },
        "yaw_deg": -34.0,
        "pitch_deg": 20.0,
    },
    {
        "id": "zzz_moba_blue_buff",
        "title": "Blue Sentinel",
        "subtitle": "Buff Golem  |  HP 2600  |  110g",
        "badge": "BUFF",
        "builder": build_blue_buff,
        "lus_fn": lambda: _make_golem_lus(has_floating_shoulders=True),
        "movementclass": "BOT3",
        "footprint": 4,
        "scale": 1.85,
        "explodeas": "mediumExplosionGeneric",
        "health": 2600,
        "speed": 66,
        "range": 180,
        "damage": 65,
        "reloadtime": 1.40,
        "bounty_metal": "110",
        "weapon_name": "Runic Crush",
        "weapon_rgb": "0.18 0.88 1.0",
        "explosiongenerator": "custom:laserhit-medium-blue",
        "thickness": 4.6,
        "duration": 0.07,
        "weaponvelocity": 900,
        "soundstart": "lasrhvy2",
        "radius": 28.0,
        "height": 48.0,
        "accent_rgb": (48, 222, 255),
        "tex_cfg": {
            "primary_rgb": (68, 98, 146),
            "secondary_rgb": (54, 138, 126),
            "glow_rgb": (38, 224, 255),
            "metal_rgb": (42, 56, 82),
            "style": "stone",
            "use_teamcolor": False,
        },
        "yaw_deg": -34.0,
        "pitch_deg": 20.0,
    },
    {
        "id": "zzz_moba_raptor_big",
        "title": "Crimson Raptor",
        "subtitle": "Raptor Alpha  |  HP 1050  |  55g",
        "badge": "JNG",
        "builder": build_raptor_big,
        "lus_fn": _make_raptor_lus,
        "movementclass": "BOT3",
        "footprint": 3,
        "scale": 1.90,
        "explodeas": "smallExplosionGeneric",
        "health": 1050,
        "speed": 86,
        "range": 155,
        "damage": 42,
        "reloadtime": 1.15,
        "bounty_metal": "55",
        "weapon_name": "Talon Strike",
        "weapon_rgb": "1.0 0.35 0.18",
        "explosiongenerator": "custom:plasmahit-small",
        "thickness": 3.4,
        "duration": 0.06,
        "weaponvelocity": 850,
        "soundstart": "lasrfir3",
        "radius": 16.0,
        "height": 28.0,
        "accent_rgb": (246, 86, 52),
        "tex_cfg": {
            "primary_rgb": (176, 30, 38),
            "secondary_rgb": (236, 148, 34),
            "glow_rgb": (255, 228, 68),
            "metal_rgb": (78, 52, 34),
            "style": "scales",
            "use_teamcolor": False,
        },
        "yaw_deg": -44.0,
        "pitch_deg": 20.0,
    },
    {
        "id": "zzz_moba_raptor_small",
        "title": "Raptor Chick",
        "subtitle": "Raptor Pack  |  HP 320  |  18g",
        "badge": "JNG",
        "builder": build_raptor_small,
        "lus_fn": _make_raptor_lus,
        "movementclass": "BOT2",
        "footprint": 2,
        "scale": 1.85,
        "explodeas": "smallExplosionGeneric",
        "health": 320,
        "speed": 92,
        "range": 140,
        "damage": 16,
        "reloadtime": 1.05,
        "bounty_metal": "18",
        "weapon_name": "Beak Snap",
        "weapon_rgb": "1.0 0.56 0.22",
        "explosiongenerator": "custom:plasmahit-small",
        "thickness": 2.4,
        "duration": 0.05,
        "weaponvelocity": 850,
        "soundstart": "lasrfir3",
        "radius": 11.0,
        "height": 19.0,
        "accent_rgb": (250, 142, 48),
        "tex_cfg": {
            "primary_rgb": (214, 72, 46),
            "secondary_rgb": (246, 180, 52),
            "glow_rgb": (255, 238, 82),
            "metal_rgb": (82, 56, 38),
            "style": "scales",
            "use_teamcolor": False,
        },
        "yaw_deg": -44.0,
        "pitch_deg": 20.0,
    },
    {
        "id": "zzz_moba_wolf_big",
        "title": "Greater Murk Wolf",
        "subtitle": "Twin-Headed  |  HP 1200  |  65g",
        "badge": "JNG",
        "builder": build_wolf_big,
        "lus_fn": lambda: _make_wolf_lus(two_headed=True),
        "movementclass": "BOT3",
        "footprint": 3,
        "scale": 2.00,
        "explodeas": "smallExplosionGeneric",
        "health": 1200,
        "speed": 90,
        "range": 155,
        "damage": 44,
        "reloadtime": 1.10,
        "bounty_metal": "65",
        "weapon_name": "Shadow Fang",
        "weapon_rgb": "0.88 0.28 1.0",
        "explosiongenerator": "custom:laserhit-medium-blue",
        "thickness": 3.4,
        "duration": 0.06,
        "weaponvelocity": 850,
        "soundstart": "lasrfir3",
        "radius": 20.0,
        "height": 24.0,
        "accent_rgb": (228, 78, 255),
        "tex_cfg": {
            "primary_rgb": (68, 58, 98),
            "secondary_rgb": (122, 74, 158),
            "glow_rgb": (242, 68, 255),
            "metal_rgb": (38, 34, 54),
            "style": "fur",
            "use_teamcolor": False,
        },
        "yaw_deg": -46.0,
        "pitch_deg": 21.0,
    },
    {
        "id": "zzz_moba_wolf_small",
        "title": "Murk Wolf",
        "subtitle": "Pack Wolf  |  HP 420  |  22g",
        "badge": "JNG",
        "builder": build_wolf_small,
        "lus_fn": lambda: _make_wolf_lus(two_headed=False),
        "movementclass": "BOT2",
        "footprint": 2,
        "scale": 1.95,
        "explodeas": "smallExplosionGeneric",
        "health": 420,
        "speed": 96,
        "range": 140,
        "damage": 18,
        "reloadtime": 1.00,
        "bounty_metal": "22",
        "weapon_name": "Pack Bite",
        "weapon_rgb": "0.85 0.72 0.35",
        "explosiongenerator": "custom:plasmahit-small",
        "thickness": 2.4,
        "duration": 0.05,
        "weaponvelocity": 850,
        "soundstart": "lasrfir3",
        "radius": 13.0,
        "height": 16.0,
        "accent_rgb": (196, 156, 255),
        "tex_cfg": {
            "primary_rgb": (64, 70, 96),
            "secondary_rgb": (108, 92, 144),
            "glow_rgb": (248, 214, 72),
            "metal_rgb": (36, 38, 54),
            "style": "fur",
            "use_teamcolor": False,
        },
        "yaw_deg": -46.0,
        "pitch_deg": 20.0,
    },
    {
        "id": "zzz_moba_krug_big",
        "title": "Ancient Krug",
        "subtitle": "Basalt Golem  |  HP 1350  |  55g",
        "badge": "JNG",
        "builder": build_krug_big,
        "lus_fn": _make_krug_lus,
        "movementclass": "BOT3",
        "footprint": 4,
        "scale": 2.05,
        "explodeas": "mediumExplosionGeneric",
        "health": 1350,
        "speed": 62,
        "range": 160,
        "damage": 52,
        "reloadtime": 1.45,
        "bounty_metal": "55",
        "weapon_name": "Basalt Bash",
        "weapon_rgb": "1.0 0.65 0.16",
        "explosiongenerator": "custom:plasmahit-small",
        "thickness": 4.0,
        "duration": 0.07,
        "weaponvelocity": 820,
        "soundstart": "lasrfir3",
        "radius": 22.0,
        "height": 24.0,
        "accent_rgb": (255, 166, 32),
        "tex_cfg": {
            "primary_rgb": (78, 70, 68),
            "secondary_rgb": (132, 94, 68),
            "glow_rgb": (255, 168, 26),
            "metal_rgb": (44, 38, 38),
            "style": "stone",
            "use_teamcolor": False,
        },
        "yaw_deg": -40.0,
        "pitch_deg": 25.0,
    },
    {
        "id": "zzz_moba_krug_med",
        "title": "Krug",
        "subtitle": "Magma Stone  |  HP 580  |  24g",
        "badge": "JNG",
        "builder": build_krug_med,
        "lus_fn": _make_krug_lus,
        "movementclass": "BOT2",
        "footprint": 3,
        "scale": 1.95,
        "explodeas": "smallExplosionGeneric",
        "health": 580,
        "speed": 68,
        "range": 140,
        "damage": 26,
        "reloadtime": 1.30,
        "bounty_metal": "24",
        "weapon_name": "Stone Ram",
        "weapon_rgb": "1.0 0.72 0.22",
        "explosiongenerator": "custom:plasmahit-small",
        "thickness": 3.0,
        "duration": 0.06,
        "weaponvelocity": 820,
        "soundstart": "lasrfir3",
        "radius": 15.0,
        "height": 17.0,
        "accent_rgb": (255, 184, 48),
        "tex_cfg": {
            "primary_rgb": (94, 84, 76),
            "secondary_rgb": (148, 108, 74),
            "glow_rgb": (255, 186, 42),
            "metal_rgb": (48, 42, 40),
            "style": "stone",
            "use_teamcolor": False,
        },
        "yaw_deg": -40.0,
        "pitch_deg": 25.0,
    },
    {
        "id": "zzz_moba_krug_small",
        "title": "Mini Krug",
        "subtitle": "Pebble Beetle  |  HP 220  |  12g",
        "badge": "JNG",
        "builder": build_krug_small,
        "lus_fn": _make_krug_lus,
        "movementclass": "BOT2",
        "footprint": 2,
        "scale": 1.95,
        "explodeas": "smallExplosionGeneric",
        "health": 220,
        "speed": 76,
        "range": 125,
        "damage": 12,
        "reloadtime": 1.15,
        "bounty_metal": "12",
        "weapon_name": "Pebble Nip",
        "weapon_rgb": "1.0 0.80 0.26",
        "explosiongenerator": "custom:plasmahit-small",
        "thickness": 2.2,
        "duration": 0.05,
        "weaponvelocity": 800,
        "soundstart": "lasrfir3",
        "radius": 10.0,
        "height": 11.0,
        "accent_rgb": (255, 206, 62),
        "tex_cfg": {
            "primary_rgb": (108, 94, 82),
            "secondary_rgb": (164, 120, 78),
            "glow_rgb": (255, 208, 58),
            "metal_rgb": (54, 46, 42),
            "style": "stone",
            "use_teamcolor": False,
        },
        "yaw_deg": -36.0,
        "pitch_deg": 26.0,
    },
    {
        "id": "zzz_moba_gromp",
        "title": "Gromp",
        "subtitle": "Ranged Toad  |  HP 1750  |  90g",
        "badge": "JNG",
        "builder": build_gromp,
        "lus_fn": _make_gromp_lus,
        "movementclass": "BOT3",
        "footprint": 4,
        "scale": 2.10,
        "explodeas": "mediumExplosionGeneric",
        "health": 1750,
        "speed": 64,
        "range": 280,
        "damage": 52,
        "reloadtime": 1.45,
        "bounty_metal": "90",
        "weapon_name": "Venom Spit",
        "weapon_rgb": "0.25 1.0 0.45",
        "explosiongenerator": "custom:plasmahit-small",
        "thickness": 4.2,
        "duration": 0.14,
        "weaponvelocity": 650,
        "soundstart": "lasrmas2",
        "radius": 20.0,
        "height": 24.0,
        "accent_rgb": (56, 252, 138),
        "tex_cfg": {
            "primary_rgb": (48, 132, 78),
            "secondary_rgb": (38, 112, 126),
            "glow_rgb": (52, 255, 146),
            "metal_rgb": (228, 190, 44),
            "style": "swamp",
            "use_teamcolor": False,
        },
        "yaw_deg": -36.0,
        "pitch_deg": 22.0,
    },
]


# ---------------------------------------------------------------------------
# Entrypoint
# ---------------------------------------------------------------------------

def build_all(pack_dir: Path, preview_out: Optional[Path] = None) -> List[dict]:
    """Generate and validate all 10 jungle monster unit bundles and optional showcase sheet."""
    pack_dir = Path(pack_dir)
    results: List[dict] = []
    cards = []

    for spec in JUNGLE_SPECS:
        scale = float(spec.get("scale", 1.0))
        root, radius, height, mid = spec["builder"]()
        if abs(scale - 1.0) > 1e-6:
            root.scale_uniform(scale)
            radius = radius * scale
            height = height * scale
            mid = (mid[0] * scale, mid[1] * scale, mid[2] * scale)
        unitdef_lua = _make_unitdef_lua(spec)
        lus_lua = spec["lus_fn"]()

        res = write_unit_bundle(
            pack_dir=pack_dir,
            unit_id=spec["id"],
            root=root,
            radius=radius,
            height=height,
            mid=mid,
            tex_cfg=spec["tex_cfg"],
            unitdef_lua=unitdef_lua,
            lus_lua=lus_lua,
            icon_accent_rgb=spec["accent_rgb"],
            badge=spec["badge"],
        )
        results.append(res)

        if preview_out is not None:
            v = res["validation"]
            sub = f"{spec['subtitle']}  |  {v['triangles']} tris"
            card = render_model_card(
                root=root,
                tex1_path=res["tex1"],
                tex2_path=res["tex2"],
                accent_rgb=spec["accent_rgb"],
                title=spec["title"],
                subtitle=sub,
                size=(360, 380),
                yaw_deg=spec["yaw_deg"],
                pitch_deg=spec["pitch_deg"],
                dual_team=False,
            )
            cards.append(card)

    if preview_out is not None and cards:
        render_showcase_sheet(
            cards=cards,
            out_path=Path(preview_out),
            title="SUMMONER'S RIFT  —  NEUTRAL JUNGLE CAMPS (GAIA)",
            subtitle="All 10 custom binary S3O monsters rendered with use_teamcolor=False (organic fantasy hues preserved on Gaia team)",
            cols=5,
        )

    return results


if __name__ == "__main__":
    out_results = build_all(DEFAULT_PACK_DIR, preview_out=DEFAULT_PREVIEW_OUT)
    total_tris = 0
    for item in out_results:
        v = item["validation"]
        total_tris += v["triangles"]
        print(f"  [OK] {item['unit_id']:<24} {v['summary']}")
    print(f"Total: {len(out_results)} jungle monsters, {total_tris} triangles")
    print(f"Showcase: {DEFAULT_PREVIEW_OUT}")
