#!/usr/bin/env python3
"""
Reusable binary `.s3o` model builder, procedural texture atlas generator,
128x128 BGRA `.dds` build-icon renderer, and studio showcase card/sheet renderer
for BAR / RecoilEngine MOBA assets.

Follows the exact binary `.s3o` layout, top-left PNG UV quadrant conventions,
RGBA `tex1`/`tex2` semantics, and uncompressed BGRA `.dds` header established
in `scripts/generate-test-mutator.py`.
"""

from __future__ import annotations

import math
import struct
import zlib
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Sequence, Tuple

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

# ---------------------------------------------------------------------------
# UV Atlas Quadrants (top-left origin matches PNG glTexImage2D in Spring/BAR)
# ---------------------------------------------------------------------------
# Q0 [0.0..0.5, 0.0..0.5]: primary armor / stone / bark / chitin / body
# Q1 [0.5..1.0, 0.0..0.5]: teamcolor panels (structures/minions) OR secondary accent (neutral jungle)
# Q2 [0.0..0.5, 0.5..1.0]: glowing crystal / runes / eyes / ember / acid / magic
# Q3 [0.5..1.0, 0.5..1.0]: dark metal / claws / teeth / wood / weapon steel
UV_PRIMARY: "UVRect" = (0.04, 0.04, 0.46, 0.46)
UV_TEAM: "UVRect" = (0.54, 0.04, 0.96, 0.46)
UV_GLOW: "UVRect" = (0.04, 0.54, 0.46, 0.96)
UV_METAL: "UVRect" = (0.54, 0.54, 0.96, 0.96)

Vec3 = Tuple[float, float, float]
UVRect = Tuple[float, float, float, float]
RGB = Tuple[int, int, int]
TransformFn = Callable[[Vec3], Vec3]


# ---------------------------------------------------------------------------
# Vector & Transform Helpers
# ---------------------------------------------------------------------------

def _v_sub(a: Vec3, b: Vec3) -> Vec3:
    return (a[0] - b[0], a[1] - b[1], a[2] - b[2])


def _v_add(a: Vec3, b: Vec3) -> Vec3:
    return (a[0] + b[0], a[1] + b[1], a[2] + b[2])


def _v_scale(a: Vec3, s: float) -> Vec3:
    return (a[0] * s, a[1] * s, a[2] * s)


def _v_cross(a: Vec3, b: Vec3) -> Vec3:
    return (
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    )


def _v_dot(a: Vec3, b: Vec3) -> float:
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]


def _v_norm(a: Vec3) -> Vec3:
    length = math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2])
    if length < 1e-9:
        raise ValueError(f"Zero-length vector cannot be normalized: {a}")
    return (a[0] / length, a[1] / length, a[2] / length)


def _rot_x(v: Vec3, rad: float) -> Vec3:
    c, s = math.cos(rad), math.sin(rad)
    return (v[0], v[1] * c - v[2] * s, v[1] * s + v[2] * c)


def _rot_y(v: Vec3, rad: float) -> Vec3:
    c, s = math.cos(rad), math.sin(rad)
    return (v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c)


def _rot_z(v: Vec3, rad: float) -> Vec3:
    c, s = math.cos(rad), math.sin(rad)
    return (v[0] * c - v[1] * s, v[0] * s + v[1] * c, v[2])


def translate_tf(dx: float, dy: float, dz: float) -> TransformFn:
    """Return a transform callable that translates points by (dx, dy, dz)."""
    return lambda p: (p[0] + dx, p[1] + dy, p[2] + dz)


def compose_tf(*tfs: TransformFn) -> TransformFn:
    """Compose transforms so they execute left-to-right: p -> tfs[-1](...tfs[0](p))."""
    active = tuple(t for t in tfs if t is not None)

    def _apply(p: Vec3) -> Vec3:
        cur = p
        for fn in active:
            cur = fn(cur)
        return cur

    return _apply


def _load_font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    candidates = (
        [
            "/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        ]
        if bold
        else [
            "/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        ]
    )
    for fp in candidates:
        if Path(fp).is_file():
            try:
                return ImageFont.truetype(fp, size)
            except OSError:
                pass
    return ImageFont.load_default()


# ---------------------------------------------------------------------------
# PieceMesh Geometry Builder
# ---------------------------------------------------------------------------

@dataclass
class PieceMesh:
    """Flat-shaded triangle mesh hierarchy for one binary S3O piece."""

    name: str
    offset: Vec3 = (0.0, 0.0, 0.0)
    children: List["PieceMesh"] = field(default_factory=list)
    vertices: List[Tuple[float, float, float, float, float, float, float, float]] = field(default_factory=list)
    indices: List[int] = field(default_factory=list)

    def scale_uniform(self, factor: float) -> "PieceMesh":
        """Recursively scale piece offsets and vertex positions by `factor` (normals/UVs invariant)."""
        if abs(factor - 1.0) < 1e-6:
            return self
        ox, oy, oz = self.offset
        self.offset = (ox * factor, oy * factor, oz * factor)
        if self.vertices:
            self.vertices = [
                (vx * factor, vy * factor, vz * factor, nx, ny, nz, u, v)
                for (vx, vy, vz, nx, ny, nz, u, v) in self.vertices
            ]
        for child in self.children:
            child.scale_uniform(factor)
        return self

    def add_tri(
        self,
        p0: Vec3,
        p1: Vec3,
        p2: Vec3,
        uv0: Tuple[float, float],
        uv1: Tuple[float, float],
        uv2: Tuple[float, float],
        outward_hint: Optional[Vec3] = None,
    ) -> None:
        """Add a triangle; if outward_hint is given and dot(normal, hint) < 0, flip winding."""
        e1 = _v_sub(p1, p0)
        e2 = _v_sub(p2, p0)
        cross = _v_cross(e1, e2)
        length = math.sqrt(_v_dot(cross, cross))
        if length < 1e-7:
            return
        n = (cross[0] / length, cross[1] / length, cross[2] / length)
        if outward_hint is not None and _v_dot(n, outward_hint) < 0:
            p1, p2 = p2, p1
            uv1, uv2 = uv2, uv1
            n = (-n[0], -n[1], -n[2])

        base = len(self.vertices)
        self.vertices.append((p0[0], p0[1], p0[2], n[0], n[1], n[2], uv0[0], uv0[1]))
        self.vertices.append((p1[0], p1[1], p1[2], n[0], n[1], n[2], uv1[0], uv1[1]))
        self.vertices.append((p2[0], p2[1], p2[2], n[0], n[1], n[2], uv2[0], uv2[1]))
        self.indices.extend((base, base + 1, base + 2))

    def add_quad(
        self,
        p0: Vec3,
        p1: Vec3,
        p2: Vec3,
        p3: Vec3,
        uv_rect: UVRect,
        outward_hint: Optional[Vec3] = None,
    ) -> None:
        """Add a quad (p0, p1, p2, p3 in CCW order from outside) mapped to uv_rect."""
        u0, v0, u1, v1 = uv_rect
        self.add_tri(p0, p1, p2, (u0, v1), (u1, v1), (u1, v0), outward_hint)
        self.add_tri(p0, p2, p3, (u0, v1), (u1, v0), (u0, v0), outward_hint)

    def add_convex_polyhedron(
        self,
        faces: Sequence[Tuple[Sequence[Vec3], UVRect]],
        centroid: Optional[Vec3] = None,
    ) -> None:
        """Add a closed convex polyhedron whose faces are auto-oriented away from centroid."""
        if centroid is None:
            pts = [p for face_pts, _ in faces for p in face_pts]
            n_pts = max(1, len(pts))
            centroid = (
                sum(p[0] for p in pts) / n_pts,
                sum(p[1] for p in pts) / n_pts,
                sum(p[2] for p in pts) / n_pts,
            )
        for face_pts, uv_rect in faces:
            if len(face_pts) < 3:
                continue
            fc = (
                sum(p[0] for p in face_pts) / len(face_pts),
                sum(p[1] for p in face_pts) / len(face_pts),
                sum(p[2] for p in face_pts) / len(face_pts),
            )
            hint = _v_sub(fc, centroid)
            if len(face_pts) == 4:
                self.add_quad(face_pts[0], face_pts[1], face_pts[2], face_pts[3], uv_rect, hint)
            else:
                u0, v0, u1, v1 = uv_rect
                uc = 0.5 * (u0 + u1)
                for i in range(1, len(face_pts) - 1):
                    self.add_tri(
                        face_pts[0],
                        face_pts[i],
                        face_pts[i + 1],
                        (u0, v1),
                        (u1, v1),
                        (uc, v0),
                        hint,
                    )

    def add_box(
        self,
        xmin: float,
        xmax: float,
        ymin: float,
        ymax: float,
        zmin: float,
        zmax: float,
        uv_side: UVRect = UV_PRIMARY,
        uv_top: Optional[UVRect] = None,
        uv_front: Optional[UVRect] = None,
        transform: Optional[TransformFn] = None,
    ) -> None:
        """Add an axis-aligned (optionally transformed) box."""
        uv_top = uv_top or uv_side
        uv_front = uv_front or uv_side
        corners = [
            (xmin, ymin, zmin),
            (xmax, ymin, zmin),
            (xmax, ymin, zmax),
            (xmin, ymin, zmax),
            (xmin, ymax, zmin),
            (xmax, ymax, zmin),
            (xmax, ymax, zmax),
            (xmin, ymax, zmax),
        ]
        if transform is not None:
            corners = [transform(c) for c in corners]
        faces = [
            ([corners[0], corners[1], corners[2], corners[3]], uv_side),
            ([corners[4], corners[7], corners[6], corners[5]], uv_top),
            ([corners[3], corners[2], corners[6], corners[7]], uv_front),
            ([corners[1], corners[0], corners[4], corners[5]], uv_side),
            ([corners[0], corners[3], corners[7], corners[4]], uv_side),
            ([corners[2], corners[1], corners[5], corners[6]], uv_side),
        ]
        self.add_convex_polyhedron(faces)

    def add_tapered_box(
        self,
        x0_bot: float,
        x1_bot: float,
        z0_bot: float,
        z1_bot: float,
        y_bot: float,
        x0_top: float,
        x1_top: float,
        z0_top: float,
        z1_top: float,
        y_top: float,
        uv_side: UVRect = UV_PRIMARY,
        uv_top: Optional[UVRect] = None,
        uv_front: Optional[UVRect] = None,
        transform: Optional[TransformFn] = None,
    ) -> None:
        """Add a frustum / sloped-armor box."""
        uv_top = uv_top or uv_side
        uv_front = uv_front or uv_side
        corners = [
            (x0_bot, y_bot, z0_bot),
            (x1_bot, y_bot, z0_bot),
            (x1_bot, y_bot, z1_bot),
            (x0_bot, y_bot, z1_bot),
            (x0_top, y_top, z0_top),
            (x1_top, y_top, z0_top),
            (x1_top, y_top, z1_top),
            (x0_top, y_top, z1_top),
        ]
        if transform is not None:
            corners = [transform(c) for c in corners]
        faces = [
            ([corners[0], corners[1], corners[2], corners[3]], uv_side),
            ([corners[4], corners[7], corners[6], corners[5]], uv_top),
            ([corners[3], corners[2], corners[6], corners[7]], uv_front),
            ([corners[1], corners[0], corners[4], corners[5]], uv_side),
            ([corners[0], corners[3], corners[7], corners[4]], uv_side),
            ([corners[2], corners[1], corners[5], corners[6]], uv_side),
        ]
        self.add_convex_polyhedron(faces)

    def add_prism(
        self,
        sides: int,
        r_bot: float,
        r_top: float,
        y_bot: float,
        y_top: float,
        center: Vec3 = (0.0, 0.0, 0.0),
        uv_side: UVRect = UV_PRIMARY,
        uv_cap: Optional[UVRect] = None,
        phase: float = 0.0,
        axis: str = "y",
        transform: Optional[TransformFn] = None,
    ) -> None:
        """Add an N-sided regular frustum / cylinder along axis 'x', 'y', or 'z'."""
        uv_cap = uv_cap or uv_side
        ring_bot: List[Vec3] = []
        ring_top: List[Vec3] = []
        for i in range(sides):
            ang = phase + (2.0 * math.pi * i) / sides
            ca, sa = math.cos(ang), math.sin(ang)
            if axis == "y":
                pb = (center[0] + r_bot * ca, center[1] + y_bot, center[2] + r_bot * sa)
                pt = (center[0] + r_top * ca, center[1] + y_top, center[2] + r_top * sa)
            elif axis == "z":
                pb = (center[0] + r_bot * ca, center[1] + r_bot * sa, center[2] + y_bot)
                pt = (center[0] + r_top * ca, center[1] + r_top * sa, center[2] + y_top)
            elif axis == "x":
                pb = (center[0] + y_bot, center[1] + r_bot * ca, center[2] + r_bot * sa)
                pt = (center[0] + y_top, center[1] + r_top * ca, center[2] + r_top * sa)
            else:
                raise ValueError(f"Unsupported axis: {axis!r} (expected 'x', 'y', or 'z')")
            if transform is not None:
                pb = transform(pb)
                pt = transform(pt)
            ring_bot.append(pb)
            ring_top.append(pt)

        c_bot = (
            sum(p[0] for p in ring_bot) / sides,
            sum(p[1] for p in ring_bot) / sides,
            sum(p[2] for p in ring_bot) / sides,
        )
        c_top = (
            sum(p[0] for p in ring_top) / sides,
            sum(p[1] for p in ring_top) / sides,
            sum(p[2] for p in ring_top) / sides,
        )
        centroid = _v_scale(_v_add(c_bot, c_top), 0.5)

        u0, v0, u1, v1 = uv_cap
        uc, vc = 0.5 * (u0 + u1), 0.5 * (v0 + v1)
        for i in range(sides):
            j = (i + 1) % sides
            self.add_tri(c_bot, ring_bot[j], ring_bot[i], (uc, vc), (u0, v1), (u1, v1), _v_sub(c_bot, centroid))
            self.add_tri(c_top, ring_top[i], ring_top[j], (uc, vc), (u0, v1), (u1, v1), _v_sub(c_top, centroid))

        for i in range(sides):
            j = (i + 1) % sides
            q0, q1, q2, q3 = ring_bot[i], ring_bot[j], ring_top[j], ring_top[i]
            fc = _v_scale(_v_add(_v_add(q0, q1), _v_add(q2, q3)), 0.25)
            # Slice UV horizontally across the quadrant for clean wraparound detail
            su0, sv0, su1, sv1 = uv_side
            tu0 = su0 + (su1 - su0) * (i / sides)
            tu1 = su0 + (su1 - su0) * ((i + 1) / sides)
            self.add_quad(q0, q1, q2, q3, (tu0, sv0, tu1, sv1), _v_sub(fc, centroid))

    def add_octahedron(
        self,
        radius: float,
        half_height: float,
        center: Vec3 = (0.0, 0.0, 0.0),
        uv_rect: UVRect = UV_GLOW,
        transform: Optional[TransformFn] = None,
    ) -> None:
        """Add an 8-face faceted crystal octahedron."""
        top = (center[0], center[1] + half_height, center[2])
        bot = (center[0], center[1] - half_height, center[2])
        eq = [
            (center[0] + radius, center[1], center[2]),
            (center[0], center[1], center[2] + radius),
            (center[0] - radius, center[1], center[2]),
            (center[0], center[1], center[2] - radius),
        ]
        if transform is not None:
            top = transform(top)
            bot = transform(bot)
            eq = [transform(p) for p in eq]
        c = transform(center) if transform is not None else center
        u0, v0, u1, v1 = uv_rect
        uc = 0.5 * (u0 + u1)
        for i in range(4):
            j = (i + 1) % 4
            fc_t = _v_scale(_v_add(_v_add(top, eq[i]), eq[j]), 1.0 / 3.0)
            self.add_tri(eq[i], eq[j], top, (u0, v1), (u1, v1), (uc, v0), _v_sub(fc_t, c))
            fc_b = _v_scale(_v_add(_v_add(bot, eq[i]), eq[j]), 1.0 / 3.0)
            self.add_tri(eq[j], eq[i], bot, (u1, v1), (u0, v1), (uc, v0), _v_sub(fc_b, c))

    def add_ring(
        self,
        segments: int,
        major_r: float,
        minor_rx: float,
        minor_ry: float,
        center: Vec3 = (0.0, 0.0, 0.0),
        uv_outer: UVRect = UV_PRIMARY,
        uv_inner: UVRect = UV_GLOW,
        uv_cap: Optional[UVRect] = None,
        transform: Optional[TransformFn] = None,
    ) -> None:
        """Add a closed polygonal halo ring in the XZ plane (around Y) with rectangular cross-section."""
        uv_cap = uv_cap or uv_outer
        r_in = major_r - minor_rx * 0.5
        r_out = major_r + minor_rx * 0.5
        hy = minor_ry * 0.5

        rings: List[Tuple[Vec3, Vec3, Vec3, Vec3, Vec3]] = []
        for i in range(segments):
            ang = (2.0 * math.pi * i) / segments
            ca, sa = math.cos(ang), math.sin(ang)
            p_in_bot = (center[0] + r_in * ca, center[1] - hy, center[2] + r_in * sa)
            p_out_bot = (center[0] + r_out * ca, center[1] - hy, center[2] + r_out * sa)
            p_out_top = (center[0] + r_out * ca, center[1] + hy, center[2] + r_out * sa)
            p_in_top = (center[0] + r_in * ca, center[1] + hy, center[2] + r_in * sa)
            tube_c = (center[0] + major_r * ca, center[1], center[2] + major_r * sa)
            if transform is not None:
                p_in_bot = transform(p_in_bot)
                p_out_bot = transform(p_out_bot)
                p_out_top = transform(p_out_top)
                p_in_top = transform(p_in_top)
                tube_c = transform(tube_c)
            rings.append((p_in_bot, p_out_bot, p_out_top, p_in_top, tube_c))

        for i in range(segments):
            j = (i + 1) % segments
            a0, a1, a2, a3, ca_c = rings[i]
            b0, b1, b2, b3, cb_c = rings[j]
            seg_c = _v_scale(_v_add(ca_c, cb_c), 0.5)
            for q0, q1, q2, q3, uvr in [
                (a0, a1, b1, b0, uv_cap),
                (a1, a2, b2, b1, uv_outer),
                (a2, a3, b3, b2, uv_cap),
                (a3, a0, b0, b3, uv_inner),
            ]:
                fc = _v_scale(_v_add(_v_add(q0, q1), _v_add(q2, q3)), 0.25)
                self.add_quad(q0, q1, q2, q3, uvr, _v_sub(fc, seg_c))

    def add_ellipsoid(
        self,
        rx: float,
        ry: float,
        rz: float,
        center: Vec3 = (0.0, 0.0, 0.0),
        lat_segs: int = 6,
        lon_segs: int = 8,
        uv_rect: UVRect = UV_PRIMARY,
        transform: Optional[TransformFn] = None,
    ) -> None:
        """Add a smooth faceted ellipsoid centered at `center` with outward normals away from center."""
        lat_segs = max(2, int(lat_segs))
        lon_segs = max(3, int(lon_segs))
        u0, v0, u1, v1 = uv_rect

        def _pt(phi: float, theta: float) -> Vec3:
            cp = math.cos(phi)
            p = (
                center[0] + rx * cp * math.cos(theta),
                center[1] + ry * math.sin(phi),
                center[2] + rz * cp * math.sin(theta),
            )
            return transform(p) if transform is not None else p

        c_world = transform(center) if transform is not None else center
        south = _pt(-math.pi * 0.5, 0.0)
        north = _pt(math.pi * 0.5, 0.0)

        rings: List[List[Vec3]] = []
        for li in range(1, lat_segs):
            phi = -math.pi * 0.5 + (math.pi * li) / lat_segs
            ring = [_pt(phi, (2.0 * math.pi * lj) / lon_segs) for lj in range(lon_segs)]
            rings.append(ring)

        # South polar cap
        r_bot = rings[0]
        v_bot_edge = v1 - (v1 - v0) / lat_segs
        for j in range(lon_segs):
            jn = (j + 1) % lon_segs
            ua = u0 + (u1 - u0) * (j / lon_segs)
            ub = u0 + (u1 - u0) * ((j + 1) / lon_segs)
            um = 0.5 * (ua + ub)
            fc = _v_scale(_v_add(_v_add(south, r_bot[jn]), r_bot[j]), 1.0 / 3.0)
            self.add_tri(south, r_bot[jn], r_bot[j], (um, v1), (ub, v_bot_edge), (ua, v_bot_edge), _v_sub(fc, c_world))

        # Middle latitude quad bands
        for ri in range(len(rings) - 1):
            ra = rings[ri]
            rb = rings[ri + 1]
            va = v1 - (v1 - v0) * ((ri + 1) / lat_segs)
            vb = v1 - (v1 - v0) * ((ri + 2) / lat_segs)
            for j in range(lon_segs):
                jn = (j + 1) % lon_segs
                ua = u0 + (u1 - u0) * (j / lon_segs)
                ub = u0 + (u1 - u0) * ((j + 1) / lon_segs)
                fc = _v_scale(_v_add(_v_add(ra[j], ra[jn]), _v_add(rb[jn], rb[j])), 0.25)
                self.add_quad(ra[j], ra[jn], rb[jn], rb[j], (ua, vb, ub, va), _v_sub(fc, c_world))

        # North polar cap
        r_top = rings[-1]
        v_top_edge = v0 + (v1 - v0) / lat_segs
        for j in range(lon_segs):
            jn = (j + 1) % lon_segs
            ua = u0 + (u1 - u0) * (j / lon_segs)
            ub = u0 + (u1 - u0) * ((j + 1) / lon_segs)
            um = 0.5 * (ua + ub)
            fc = _v_scale(_v_add(_v_add(north, r_top[j]), r_top[jn]), 1.0 / 3.0)
            self.add_tri(north, r_top[j], r_top[jn], (um, v0), (ua, v_top_edge), (ub, v_top_edge), _v_sub(fc, c_world))

    def add_cone(
        self,
        sides: int,
        r_bot: float,
        y_bot: float,
        y_top: float,
        center: Vec3 = (0.0, 0.0, 0.0),
        uv_side: UVRect = UV_PRIMARY,
        uv_cap: Optional[UVRect] = None,
        phase: float = 0.0,
        axis: str = "y",
        transform: Optional[TransformFn] = None,
    ) -> None:
        """Add an N-sided cone along axis 'x', 'y', or 'z' (ideal for horns, spikes, claws, hats)."""
        sides = max(3, int(sides))
        uv_cap = uv_cap or uv_side
        ring: List[Vec3] = []
        for i in range(sides):
            ang = phase + (2.0 * math.pi * i) / sides
            ca, sa = math.cos(ang), math.sin(ang)
            if axis == "y":
                p = (center[0] + r_bot * ca, center[1] + y_bot, center[2] + r_bot * sa)
            elif axis == "z":
                p = (center[0] + r_bot * ca, center[1] + r_bot * sa, center[2] + y_bot)
            elif axis == "x":
                p = (center[0] + y_bot, center[1] + r_bot * ca, center[2] + r_bot * sa)
            else:
                raise ValueError(f"Unsupported axis: {axis!r} (expected 'x', 'y', or 'z')")
            ring.append(transform(p) if transform is not None else p)

        if axis == "y":
            apex = (center[0], center[1] + y_top, center[2])
            base_c = (center[0], center[1] + y_bot, center[2])
        elif axis == "z":
            apex = (center[0], center[1], center[2] + y_top)
            base_c = (center[0], center[1], center[2] + y_bot)
        else:
            apex = (center[0] + y_top, center[1], center[2])
            base_c = (center[0] + y_bot, center[1], center[2])

        if transform is not None:
            apex = transform(apex)
            base_c = transform(base_c)
        centroid = _v_add(_v_scale(base_c, 0.72), _v_scale(apex, 0.28))

        su0, sv0, su1, sv1 = uv_side
        cu0, cv0, cu1, cv1 = uv_cap
        cuc, cvc = 0.5 * (cu0 + cu1), 0.5 * (cv0 + cv1)
        for i in range(sides):
            j = (i + 1) % sides
            ua = su0 + (su1 - su0) * (i / sides)
            ub = su0 + (su1 - su0) * ((i + 1) / sides)
            um = 0.5 * (ua + ub)
            fc_s = _v_scale(_v_add(_v_add(ring[i], ring[j]), apex), 1.0 / 3.0)
            self.add_tri(ring[i], ring[j], apex, (ua, sv1), (ub, sv1), (um, sv0), _v_sub(fc_s, centroid))
            self.add_tri(base_c, ring[j], ring[i], (cuc, cvc), (cu0, cv1), (cu1, cv1), _v_sub(base_c, centroid))

    def add_limb(
        self,
        p0: Vec3,
        p1: Vec3,
        r0: float,
        r1: float,
        sides: int = 6,
        uv_side: UVRect = UV_PRIMARY,
        uv_cap: Optional[UVRect] = None,
    ) -> None:
        """Add a tapered polygonal tube connecting any two 3D points p0 -> p1 with an orthonormal frame."""
        sides = max(3, int(sides))
        uv_cap = uv_cap or uv_side
        diff = _v_sub(p1, p0)
        length = math.sqrt(_v_dot(diff, diff))
        if length < 1e-6:
            return
        t = _v_scale(diff, 1.0 / length)
        ref = (0.0, 1.0, 0.0) if abs(t[1]) < 0.9 else (1.0, 0.0, 0.0)
        u = _v_norm(_v_cross(ref, t))
        v = _v_cross(t, u)

        def _ring(pt: Vec3, rad: float) -> List[Vec3]:
            out: List[Vec3] = []
            for i in range(sides):
                ang = (2.0 * math.pi * i) / sides
                ca, sa = math.cos(ang) * rad, math.sin(ang) * rad
                out.append((pt[0] + u[0] * ca + v[0] * sa, pt[1] + u[1] * ca + v[1] * sa, pt[2] + u[2] * ca + v[2] * sa))
            return out

        centroid = _v_scale(_v_add(p0, p1), 0.5)
        su0, sv0, su1, sv1 = uv_side
        cu0, cv0, cu1, cv1 = uv_cap
        cuc, cvc = 0.5 * (cu0 + cu1), 0.5 * (cv0 + cv1)

        if r0 <= 1e-5 and r1 > 1e-5:
            ring1 = _ring(p1, r1)
            for i in range(sides):
                j = (i + 1) % sides
                ua = su0 + (su1 - su0) * (i / sides)
                ub = su0 + (su1 - su0) * ((i + 1) / sides)
                fc = _v_scale(_v_add(_v_add(p0, ring1[i]), ring1[j]), 1.0 / 3.0)
                self.add_tri(p0, ring1[j], ring1[i], (0.5 * (ua + ub), sv1), (ub, sv0), (ua, sv0), _v_sub(fc, centroid))
                self.add_tri(p1, ring1[i], ring1[j], (cuc, cvc), (cu0, cv1), (cu1, cv1), _v_sub(p1, centroid))
        elif r1 <= 1e-5 and r0 > 1e-5:
            ring0 = _ring(p0, r0)
            for i in range(sides):
                j = (i + 1) % sides
                ua = su0 + (su1 - su0) * (i / sides)
                ub = su0 + (su1 - su0) * ((i + 1) / sides)
                fc = _v_scale(_v_add(_v_add(ring0[i], ring0[j]), p1), 1.0 / 3.0)
                self.add_tri(ring0[i], ring0[j], p1, (ua, sv1), (ub, sv1), (0.5 * (ua + ub), sv0), _v_sub(fc, centroid))
                self.add_tri(p0, ring0[j], ring0[i], (cuc, cvc), (cu0, cv1), (cu1, cv1), _v_sub(p0, centroid))
        elif r0 > 1e-5 and r1 > 1e-5:
            ring0 = _ring(p0, r0)
            ring1 = _ring(p1, r1)
            for i in range(sides):
                j = (i + 1) % sides
                ua = su0 + (su1 - su0) * (i / sides)
                ub = su0 + (su1 - su0) * ((i + 1) / sides)
                fc = _v_scale(_v_add(_v_add(ring0[i], ring0[j]), _v_add(ring1[j], ring1[i])), 0.25)
                self.add_quad(ring0[i], ring0[j], ring1[j], ring1[i], (ua, sv0, ub, sv1), _v_sub(fc, centroid))
                self.add_tri(p0, ring0[j], ring0[i], (cuc, cvc), (cu0, cv1), (cu1, cv1), _v_sub(p0, centroid))
                self.add_tri(p1, ring1[i], ring1[j], (cuc, cvc), (cu0, cv1), (cu1, cv1), _v_sub(p1, centroid))

    def add_blade(
        self,
        p0: Vec3,
        p1: Vec3,
        width: float,
        thickness: float,
        normal_hint: Vec3 = (0.0, 1.0, 0.0),
        uv_rect: UVRect = UV_METAL,
    ) -> None:
        """Add a diamond-section sword, axe blade, wing-blade, or fin between p0 and p1."""
        diff = _v_sub(p1, p0)
        length = math.sqrt(_v_dot(diff, diff))
        if length < 1e-6:
            return
        t = _v_scale(diff, 1.0 / length)
        nh = _v_norm(normal_hint)
        if abs(_v_dot(t, nh)) > 0.92:
            nh = (0.0, 0.0, 1.0) if abs(t[2]) < 0.85 else (1.0, 0.0, 0.0)
        w_dir = _v_norm(_v_cross(nh, t))
        n_dir = _v_cross(t, w_dir)

        def _diamond(frac: float, hw: float, ht: float) -> List[Vec3]:
            c = _v_add(p0, _v_scale(diff, frac))
            return [
                _v_add(c, _v_scale(w_dir, hw)),
                _v_add(c, _v_scale(n_dir, ht)),
                _v_add(c, _v_scale(w_dir, -hw)),
                _v_add(c, _v_scale(n_dir, -ht)),
            ]

        hw0, ht0 = width * 0.36, thickness * 0.50
        hw1, ht1 = width * 0.50, thickness * 0.50
        hw2, ht2 = width * 0.42, thickness * 0.38
        r0 = _diamond(0.0, hw0, ht0)
        r1 = _diamond(0.16, hw1, ht1)
        r2 = _diamond(0.76, hw2, ht2)

        centroid = _v_add(p0, _v_scale(diff, 0.45))
        u0, v0, u1, v1 = uv_rect
        uc, vc = 0.5 * (u0 + u1), 0.5 * (v0 + v1)

        # Base cap
        for i in range(4):
            j = (i + 1) % 4
            self.add_tri(p0, r0[j], r0[i], (uc, vc), (u0, v1), (u1, v1), _v_sub(p0, centroid))

        # Two beveled body bands
        for ra, rb, va, vb in [(r0, r1, v1, v1 - (v1 - v0) * 0.2), (r1, r2, v1 - (v1 - v0) * 0.2, v0 + (v1 - v0) * 0.22)]:
            for i in range(4):
                j = (i + 1) % 4
                fc = _v_scale(_v_add(_v_add(ra[i], ra[j]), _v_add(rb[j], rb[i])), 0.25)
                self.add_quad(ra[i], ra[j], rb[j], rb[i], (u0, vb, u1, va), _v_sub(fc, centroid))

        # Tapered sharp blade tip
        for i in range(4):
            j = (i + 1) % 4
            fc = _v_scale(_v_add(_v_add(r2[i], r2[j]), p1), 1.0 / 3.0)
            self.add_tri(r2[i], r2[j], p1, (u0, v0 + (v1 - v0) * 0.22), (u1, v0 + (v1 - v0) * 0.22), (uc, v0), _v_sub(fc, centroid))

    def add_dome(
        self,
        radius: float,
        height: float,
        center: Vec3 = (0.0, 0.0, 0.0),
        lat_segs: int = 4,
        lon_segs: int = 10,
        uv_rect: UVRect = UV_PRIMARY,
        transform: Optional[TransformFn] = None,
    ) -> None:
        """Add a closed hemispherical dome rising from y=center[1] to y=center[1]+height."""
        lat_segs = max(2, int(lat_segs))
        lon_segs = max(3, int(lon_segs))
        u0, v0, u1, v1 = uv_rect
        uc, vc = 0.5 * (u0 + u1), 0.5 * (v0 + v1)

        def _pt(phi: float, theta: float) -> Vec3:
            cp = math.cos(phi)
            p = (
                center[0] + radius * cp * math.cos(theta),
                center[1] + height * math.sin(phi),
                center[2] + radius * cp * math.sin(theta),
            )
            return transform(p) if transform is not None else p

        base_c = transform(center) if transform is not None else center
        centroid = transform((center[0], center[1] + height * 0.35, center[2])) if transform is not None else (center[0], center[1] + height * 0.35, center[2])
        apex = _pt(math.pi * 0.5, 0.0)

        rings: List[List[Vec3]] = []
        for li in range(lat_segs):
            phi = (math.pi * 0.5 * li) / lat_segs
            rings.append([_pt(phi, (2.0 * math.pi * lj) / lon_segs) for lj in range(lon_segs)])

        # Flat bottom cap
        r0 = rings[0]
        for j in range(lon_segs):
            jn = (j + 1) % lon_segs
            self.add_tri(base_c, r0[jn], r0[j], (uc, vc), (u0, v1), (u1, v1), _v_sub(base_c, centroid))

        # Curved side bands
        for ri in range(len(rings) - 1):
            ra = rings[ri]
            rb = rings[ri + 1]
            va = v1 - (v1 - v0) * (ri / lat_segs)
            vb = v1 - (v1 - v0) * ((ri + 1) / lat_segs)
            for j in range(lon_segs):
                jn = (j + 1) % lon_segs
                ua = u0 + (u1 - u0) * (j / lon_segs)
                ub = u0 + (u1 - u0) * ((j + 1) / lon_segs)
                fc = _v_scale(_v_add(_v_add(ra[j], ra[jn]), _v_add(rb[jn], rb[j])), 0.25)
                self.add_quad(ra[j], ra[jn], rb[jn], rb[j], (ua, vb, ub, va), _v_sub(fc, centroid))

        # Top cap
        r_top = rings[-1]
        v_top_edge = v0 + (v1 - v0) / lat_segs
        for j in range(lon_segs):
            jn = (j + 1) % lon_segs
            ua = u0 + (u1 - u0) * (j / lon_segs)
            ub = u0 + (u1 - u0) * ((j + 1) / lon_segs)
            um = 0.5 * (ua + ub)
            fc = _v_scale(_v_add(_v_add(apex, r_top[j]), r_top[jn]), 1.0 / 3.0)
            self.add_tri(apex, r_top[j], r_top[jn], (um, v0), (ua, v_top_edge), (ub, v_top_edge), _v_sub(fc, centroid))


# ---------------------------------------------------------------------------
# Binary S3O Serialization & Validation
# ---------------------------------------------------------------------------

def write_s3o(
    path: Path | str,
    root: PieceMesh,
    tex1_name: str,
    tex2_name: str,
    radius: float,
    height: float,
    mid: Vec3,
) -> Path:
    """Serialize a PieceMesh hierarchy into a binary Spring/Recoil `.s3o` file."""
    path = Path(path)
    buf = bytearray()

    def alloc_bytes(data: bytes) -> int:
        off = len(buf)
        buf.extend(data)
        return off

    def alloc_str(s: str) -> int:
        return alloc_bytes(s.encode("ascii") + b"\x00")

    buf.extend(b"\x00" * 52)
    tex1_offset = alloc_str(tex1_name)
    tex2_offset = alloc_str(tex2_name)

    def write_piece_recursive(piece: PieceMesh) -> int:
        child_offsets = [write_piece_recursive(c) for c in piece.children]
        name_offset = alloc_str(piece.name)

        if child_offsets:
            children_table_offset = alloc_bytes(struct.pack(f"<{len(child_offsets)}i", *child_offsets))
        else:
            children_table_offset = 0

        if piece.vertices:
            v_bytes = b"".join(struct.pack("<8f", *v) for v in piece.vertices)
            vertices_offset = alloc_bytes(v_bytes)
            idx_bytes = struct.pack(f"<{len(piece.indices)}I", *piece.indices)
            vertex_table_offset = alloc_bytes(idx_bytes)
        else:
            vertices_offset = 0
            vertex_table_offset = 0

        return alloc_bytes(
            struct.pack(
                "<10i3f",
                name_offset,
                len(child_offsets),
                children_table_offset,
                len(piece.vertices),
                vertices_offset,
                0,
                0,
                len(piece.indices),
                vertex_table_offset,
                0,
                float(piece.offset[0]),
                float(piece.offset[1]),
                float(piece.offset[2]),
            )
        )

    root_offset = write_piece_recursive(root)
    header = struct.pack(
        "<12si5f4i",
        b"Spring unit\x00",
        0,
        float(radius),
        float(height),
        float(mid[0]),
        float(mid[1]),
        float(mid[2]),
        root_offset,
        0,
        tex1_offset,
        tex2_offset,
    )
    buf[0:52] = header
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(bytes(buf))
    return path


def validate_s3o(
    path: Path | str,
    expected_tex1: Optional[str] = None,
    expected_tex2: Optional[str] = None,
) -> Dict[str, Any]:
    """Validate binary `.s3o` header, hierarchy, finite coords, unit normals, UVs, and winding."""
    path = Path(path)
    data = path.read_bytes()
    if len(data) < 52:
        raise ValueError(f"{path}: truncated header ({len(data)} bytes)")
    magic, ver, rad, h, mx, my, mz, root_off, col_off, t1_off, t2_off = struct.unpack_from("<12si5f4i", data, 0)
    if magic != b"Spring unit\x00":
        raise ValueError(f"{path}: bad magic {magic!r}")
    if ver != 0:
        raise ValueError(f"{path}: unexpected version {ver}")
    if col_off != 0:
        raise ValueError(f"{path}: expected col_off=0, got {col_off}")
    if not all(math.isfinite(v) for v in (rad, h, mx, my, mz)):
        raise ValueError(f"{path}: non-finite header floats")
    if rad <= 0.0 or h <= 0.0:
        raise ValueError(f"{path}: non-positive radius/height ({rad}, {h})")

    def read_cstr(off: int) -> str:
        end = data.index(b"\x00", off)
        return data[off:end].decode("ascii")

    tex1 = read_cstr(t1_off)
    tex2 = read_cstr(t2_off)
    if expected_tex1 is not None and tex1 != expected_tex1:
        raise ValueError(f"{path}: expected tex1 {expected_tex1!r}, got {tex1!r}")
    if expected_tex2 is not None and tex2 != expected_tex2:
        raise ValueError(f"{path}: expected tex2 {expected_tex2!r}, got {tex2!r}")

    pieces: Dict[str, Tuple[int, int]] = {}

    def walk(off: int) -> None:
        (
            name_off,
            num_children,
            children_off,
            num_verts,
            verts_off,
            vtype,
            ptype,
            idx_count,
            idx_off,
            p_col,
            xo,
            yo,
            zo,
        ) = struct.unpack_from("<10i3f", data, off)
        name = read_cstr(name_off)
        if name != name.lower():
            raise ValueError(f"{path}: piece name must be lowercase, got {name!r}")
        if vtype != 0 or ptype != 0 or p_col != 0:
            raise ValueError(f"{path}:{name}: invalid piece type/collision flags")
        if not all(math.isfinite(x) for x in (xo, yo, zo)):
            raise ValueError(f"{path}:{name}: non-finite piece offset")
        if name in pieces:
            raise ValueError(f"{path}: duplicate piece name {name!r}")

        if num_verts > 0:
            if idx_count <= 0 or idx_count % 3 != 0:
                raise ValueError(f"{path}:{name}: bad index count {idx_count}")
            verts = [struct.unpack_from("<8f", data, verts_off + i * 32) for i in range(num_verts)]
            indices = struct.unpack_from(f"<{idx_count}I", data, idx_off)
            for v in verts:
                if not all(math.isfinite(x) for x in v):
                    raise ValueError(f"{path}:{name}: non-finite vertex value")
                nlen = math.sqrt(v[3] * v[3] + v[4] * v[4] + v[5] * v[5])
                if abs(nlen - 1.0) > 1e-4:
                    raise ValueError(f"{path}:{name}: non-unit normal length {nlen}")
                if not (0.0 <= v[6] <= 1.0 and 0.0 <= v[7] <= 1.0):
                    raise ValueError(f"{path}:{name}: UV out of [0,1]: {v[6:]}")
            for t in range(0, idx_count, 3):
                i0, i1, i2 = indices[t], indices[t + 1], indices[t + 2]
                if max(i0, i1, i2) >= num_verts:
                    raise ValueError(f"{path}:{name}: index out of bounds")
                p0, p1, p2 = verts[i0][:3], verts[i1][:3], verts[i2][:3]
                n0 = verts[i0][3:6]
                cross = _v_cross(_v_sub(p1, p0), _v_sub(p2, p0))
                if _v_dot(cross, n0) <= 0.0:
                    raise ValueError(f"{path}:{name}: inverted winding on tri {t // 3}")
        elif idx_count != 0:
            raise ValueError(f"{path}:{name}: empty vertex list has non-zero index count")

        pieces[name] = (num_verts, idx_count // 3)
        if num_children > 0:
            child_offs = struct.unpack_from(f"<{num_children}i", data, children_off)
            for co in child_offs:
                walk(co)

    walk(root_off)
    total_v = sum(v for v, _ in pieces.values())
    total_t = sum(t for _, t in pieces.values())
    if total_v == 0 or total_t == 0:
        raise ValueError(f"{path}: model has zero vertices/indices")

    return {
        "ok": True,
        "size_bytes": len(data),
        "pieces": pieces,
        "vertices": total_v,
        "triangles": total_t,
        "radius": rad,
        "height": h,
        "mid": (mx, my, mz),
        "tex1": tex1,
        "tex2": tex2,
        "summary": f"s3o OK ({len(data)} B, {len(pieces)} pieces, {total_v} verts, {total_t} tris, r={rad:.1f}, h={h:.1f})",
    }


# ---------------------------------------------------------------------------
# Procedural Texture Atlas Generator (512x512 RGBA tex1 & tex2)
# ---------------------------------------------------------------------------

def _clamp_rgb(rgb: Tuple[float, float, float]) -> RGB:
    return (
        int(max(0, min(255, round(rgb[0])))),
        int(max(0, min(255, round(rgb[1])))),
        int(max(0, min(255, round(rgb[2])))),
    )


def _shade(rgb: RGB, delta: float) -> RGB:
    return _clamp_rgb((rgb[0] + delta, rgb[1] + delta, rgb[2] + delta))


def _mix(a: RGB, b: RGB, t: float) -> RGB:
    t = max(0.0, min(1.0, t))
    return _clamp_rgb((a[0] * (1.0 - t) + b[0] * t, a[1] * (1.0 - t) + b[1] * t, a[2] * (1.0 - t) + b[2] * t))


def _paint_style_quad(
    d1: ImageDraw.ImageDraw,
    d2: ImageDraw.ImageDraw,
    ox: int,
    oy: int,
    base_rgb: RGB,
    accent_rgb: RGB,
    glow_rgb: RGB,
    style: str,
    rng: np.random.Generator,
    base_spec: int = 115,
) -> None:
    """Paint a 256x256 procedural fantasy material patch with alpha=0 into tex1 and spec/glow into tex2."""
    hi = _shade(base_rgb, 34)
    lo = _shade(base_rgb, -28)
    deep = _shade(base_rgb, -48)
    d1.rectangle([ox, oy, ox + 255, oy + 255], fill=(*base_rgb, 0))
    d2.rectangle([ox, oy, ox + 255, oy + 255], fill=(0, base_spec, 0, 255))

    if style == "hextech":
        # Marble/stone panels with ornate gold filigree trim and glowing arcane runes
        d1.rectangle([ox + 10, oy + 10, ox + 245, oy + 245], fill=(*base_rgb, 0), outline=(*accent_rgb, 0), width=5)
        d1.rectangle([ox + 22, oy + 22, ox + 233, oy + 233], fill=(*_shade(base_rgb, 10), 0), outline=(*lo, 0), width=3)
        d2.rectangle([ox + 10, oy + 10, ox + 245, oy + 245], outline=(0, 220, 0, 255), width=5)
        # Inner gold beveled frame
        for cx, cy in [(ox + 22, oy + 22), (ox + 233, oy + 22), (ox + 22, oy + 233), (ox + 233, oy + 233)]:
            d1.ellipse([cx - 10, cy - 10, cx + 10, cy + 10], fill=(*accent_rgb, 0), outline=(*hi, 0), width=2)
            d2.ellipse([cx - 10, cy - 10, cx + 10, cy + 10], fill=(60, 235, 0, 255))
        # Subtle panel cross-seam and glowing diamond rune
        d1.line([(ox + 24, oy + 128), (ox + 231, oy + 128)], fill=(*lo, 0), width=3)
        d1.line([(ox + 128, oy + 24), (ox + 128, oy + 231)], fill=(*lo, 0), width=3)
        cx, cy = ox + 128, oy + 128
        d1.polygon([(cx, cy - 42), (cx + 42, cy), (cx, cy + 42), (cx - 42, cy)], outline=(*accent_rgb, 0), width=5)
        d2.polygon([(cx, cy - 42), (cx + 42, cy), (cx, cy + 42), (cx - 42, cy)], outline=(90, 230, 0, 255), width=5)
        d1.polygon([(cx, cy - 22), (cx + 22, cy), (cx, cy + 22), (cx - 22, cy)], outline=(*glow_rgb, 0), width=3)
        d2.polygon([(cx, cy - 22), (cx + 22, cy), (cx, cy + 22), (cx - 22, cy)], outline=(200, 195, 0, 255), width=3)

    elif style == "stone":
        # Chiseled temple ashlar blocks with mortar seams, chips, and subtle cracks
        d2.rectangle([ox, oy, ox + 255, oy + 255], fill=(0, 72, 0, 255))
        row_h = 42
        for row in range(6):
            y0 = oy + row * row_h + 2
            y1 = min(oy + 253, y0 + row_h - 4)
            offset_x = 34 if (row % 2) else 0
            x = ox - offset_x
            while x < ox + 256:
                bw = int(rng.integers(58, 92))
                x0 = max(ox + 2, x + 2)
                x1 = min(ox + 253, x + bw - 2)
                if x1 > x0 + 6:
                    tint = int(rng.integers(-18, 20))
                    d1.rectangle([x0, y0, x1, y1], fill=(*_shade(base_rgb, tint), 0), outline=(*deep, 0), width=3)
                    d1.line([(x0 + 3, y0 + 3), (x1 - 3, y0 + 3)], fill=(*_shade(hi, tint // 2), 0), width=2)
                    d1.line([(x0 + 3, y0 + 3), (x0 + 3, y1 - 3)], fill=(*_shade(hi, tint // 2), 0), width=2)
                    d2.rectangle([x0, y0, x1, y1], outline=(0, 42, 0, 255), width=3)
                x += bw
        # Carved hairline cracks
        for _ in range(9):
            px = int(rng.integers(ox + 18, ox + 236))
            py = int(rng.integers(oy + 18, oy + 236))
            pts = [(px, py)]
            for _s in range(4):
                px = int(np.clip(px + rng.integers(-24, 25), ox + 4, ox + 251))
                py = int(np.clip(py + rng.integers(-18, 22), oy + 4, oy + 251))
                pts.append((px, py))
            d1.line(pts, fill=(*deep, 0), width=2)

    elif style == "bark":
        # Gnarled wood grain ridges with fiery/magical fissures
        d2.rectangle([ox, oy, ox + 255, oy + 255], fill=(0, 58, 0, 255))
        for i in range(28):
            bx = ox + int((i + 0.5) * 256 / 28)
            col = hi if (i % 3 == 0) else (lo if (i % 2 == 0) else deep)
            pts = []
            phase = float(rng.uniform(0.0, 6.28))
            for sy in range(0, 257, 16):
                wx = int(np.clip(bx + math.sin(sy * 0.045 + phase) * 8.0 + rng.uniform(-2.0, 2.0), ox + 1, ox + 254))
                pts.append((wx, oy + sy))
            d1.line(pts, fill=(*col, 0), width=int(rng.integers(3, 7)))
        # Glowing sap/ember fissures
        for _ in range(5):
            bx = int(rng.integers(ox + 28, ox + 228))
            pts = []
            for sy in range(int(rng.integers(0, 60)), int(rng.integers(190, 256)), 20):
                bx = int(np.clip(bx + rng.integers(-10, 11), ox + 14, ox + 242))
                pts.append((bx, oy + sy))
            if len(pts) >= 2:
                d1.line(pts, fill=(*_mix(base_rgb, glow_rgb, 0.72), 0), width=3)
                d2.line(pts, fill=(195, 115, 0, 255), width=3)
        # Subtle knothole swirl
        kx, ky = ox + int(rng.integers(75, 180)), oy + int(rng.integers(75, 180))
        for r in (28, 19, 11):
            d1.ellipse([kx - r, ky - r * 1.25, kx + r, ky + r * 1.25], outline=(*deep, 0), width=3)

    elif style == "chitin":
        # Segmented overlapping carapace plates with glossy specular ridge
        d2.rectangle([ox, oy, ox + 255, oy + 255], fill=(0, 185, 0, 255))
        for band in range(6):
            y0 = oy + band * 44 - 6
            pts = [
                (ox - 4, y0),
                (ox + 259, y0),
                (ox + 259, y0 + 36),
                (ox + 128, y0 + 50),
                (ox - 4, y0 + 36),
            ]
            col = _shade(base_rgb, (band % 2) * 14 - 7)
            d1.polygon(pts, fill=(*col, 0), outline=(*deep, 0))
            d1.line([(ox + 6, y0 + 8), (ox + 128, y0 + 20), (ox + 250, y0 + 8)], fill=(*hi, 0), width=3)
            d2.line([(ox + 6, y0 + 8), (ox + 128, y0 + 20), (ox + 250, y0 + 8)], fill=(0, 232, 0, 255), width=4)
            d2.line([(ox, y0 + 36), (ox + 128, y0 + 50), (ox + 255, y0 + 36)], fill=(0, 82, 0, 255), width=3)
        # Central ridge spine
        d1.line([(ox + 128, oy), (ox + 128, oy + 255)], fill=(*accent_rgb, 0), width=4)
        d2.line([(ox + 128, oy), (ox + 128, oy + 255)], fill=(35, 225, 0, 255), width=4)

    elif style == "scales":
        # Overlapping dragon/serpent scales with bright rim highlights
        d2.rectangle([ox, oy, ox + 255, oy + 255], fill=(0, 165, 0, 255))
        r_s = 22
        for row in range(-1, 13):
            cy = oy + row * 22
            x_off = 20 if (row % 2) else 0
            for col_i in range(-1, 8):
                cx = ox + col_i * 40 + x_off
                tint = int(rng.integers(-14, 15))
                scol = _shade(base_rgb, tint)
                d1.ellipse([cx - r_s, cy - r_s, cx + r_s, cy + r_s], fill=(*scol, 0), outline=(*deep, 0), width=2)
                d1.arc([cx - r_s + 3, cy - r_s + 3, cx + r_s - 3, cy + r_s - 3], start=20, end=160, fill=(*hi, 0), width=2)
                d2.ellipse([cx - r_s, cy - r_s, cx + r_s, cy + r_s], fill=(0, int(150 + tint * 2), 0, 255), outline=(0, 75, 0, 255), width=2)
                d2.arc([cx - r_s + 3, cy - r_s + 3, cx + r_s - 3, cy + r_s - 3], start=20, end=160, fill=(0, 232, 0, 255), width=2)

    elif style == "fur":
        # Layered directional fur tufts & shadow streaks
        d2.rectangle([ox, oy, ox + 255, oy + 255], fill=(0, 48, 0, 255))
        for _ in range(420):
            fx = int(rng.integers(ox - 6, ox + 256))
            fy = int(rng.integers(oy - 8, oy + 252))
            fl = int(rng.integers(14, 30))
            sway = int(rng.integers(-7, 8))
            t = float(rng.uniform(-30, 34))
            d1.line([(fx, fy), (fx + sway, fy + fl)], fill=(*_shade(base_rgb, t), 0), width=int(rng.integers(2, 5)))
            if t > 18:
                d2.line([(fx, fy), (fx + sway, fy + fl)], fill=(0, 78, 0, 255), width=2)

    elif style == "swamp":
        # Mottled amphibian skin with bumpy warts & bioluminescent pores
        d2.rectangle([ox, oy, ox + 255, oy + 255], fill=(0, 118, 0, 255))
        for _ in range(42):
            bx = int(rng.integers(ox + 4, ox + 252))
            by = int(rng.integers(oy + 4, oy + 252))
            rx = int(rng.integers(12, 34))
            ry = int(rng.integers(10, 28))
            col = _mix(base_rgb, lo if rng.random() < 0.55 else hi, float(rng.uniform(0.3, 0.75)))
            d1.ellipse([bx - rx, by - ry, bx + rx, by + ry], fill=(*col, 0))
            d2.ellipse([bx - rx, by - ry, bx + rx, by + ry], fill=(0, int(rng.integers(95, 165)), 0, 255))
        for _ in range(18):
            px = int(rng.integers(ox + 12, ox + 244))
            py = int(rng.integers(oy + 12, oy + 244))
            pr = int(rng.integers(4, 10))
            d1.ellipse([px - pr, py - pr, px + pr, py + pr], fill=(*_mix(base_rgb, glow_rgb, 0.65), 0), outline=(*deep, 0), width=1)
            d2.ellipse([px - pr, py - pr, px + pr, py + pr], fill=(175, 195, 0, 255))

    elif style == "void":
        # Dark obsidian shards carved with glowing purple/void veins
        d2.rectangle([ox, oy, ox + 255, oy + 255], fill=(0, 195, 0, 255))
        for _ in range(14):
            cx = int(rng.integers(ox + 12, ox + 244))
            cy = int(rng.integers(oy + 12, oy + 244))
            rad = int(rng.integers(24, 58))
            sides = int(rng.integers(4, 7))
            pts = [
                (
                    int(np.clip(cx + rad * math.cos(2 * math.pi * k / sides + 0.3) * rng.uniform(0.7, 1.1), ox, ox + 255)),
                    int(np.clip(cy + rad * math.sin(2 * math.pi * k / sides + 0.3) * rng.uniform(0.7, 1.1), oy, oy + 255)),
                )
                for k in range(sides)
            ]
            d1.polygon(pts, fill=(*_shade(base_rgb, int(rng.integers(-16, 22))), 0), outline=(*_shade(deep, -10), 0))
            d2.polygon(pts, fill=(0, int(rng.integers(165, 232)), 0, 255))
        # Jagged glowing energy veins
        for _ in range(8):
            vx = int(rng.integers(ox + 10, ox + 246))
            vy = int(rng.integers(oy + 10, oy + 246))
            pts = [(vx, vy)]
            for _s in range(5):
                vx = int(np.clip(vx + rng.integers(-48, 49), ox + 4, ox + 251))
                vy = int(np.clip(vy + rng.integers(-48, 49), oy + 4, oy + 251))
                pts.append((vx, vy))
            d1.line(pts, fill=(*_mix(glow_rgb, (255, 255, 255), 0.25), 0), width=3)
            d2.line(pts, fill=(240, 215, 0, 255), width=3)
    else:
        raise ValueError(f"Unknown texture style: {style!r}")


def generate_moba_textures(
    unit_id: str,
    pack_dir: Path | str,
    primary_rgb: RGB,
    secondary_rgb: RGB,
    glow_rgb: RGB,
    metal_rgb: RGB,
    style: str = "hextech",
    use_teamcolor: bool = True,
) -> Tuple[Path, Path]:
    """
    Generate 512x512 RGBA `unittextures/{unit_id}_1.png` (diffuse + teamcolor alpha)
    and `unittextures/{unit_id}_2.png` (R=self-illum, G=specularity, B=0, A=255).

    When `use_teamcolor=True`, Q1 carries alpha 215..255 on a bright silver base so BAR
    tints it vividly in Blue or Red teamcolor. When `use_teamcolor=False`, Q1 stays at
    alpha=0 with `secondary_rgb` so neutral Gaia jungle monsters retain vivid fantasy hues.
    """
    pack_dir = Path(pack_dir)
    # Keep procedural artwork stable across Python processes and hash seeds.
    rng = np.random.default_rng(zlib.crc32(f"{unit_id}:{style}".encode("utf-8")))

    tex1 = Image.new("RGBA", (512, 512), (0, 0, 0, 0))
    tex2 = Image.new("RGBA", (512, 512), (0, 120, 0, 255))
    d1 = ImageDraw.Draw(tex1)
    d2 = ImageDraw.Draw(tex2)

    # --- Q0 [0..255, 0..255]: primary material (alpha=0) ---
    base_spec = {
        "hextech": 135,
        "stone": 72,
        "bark": 58,
        "chitin": 185,
        "scales": 170,
        "fur": 48,
        "swamp": 120,
        "void": 195,
    }.get(style, 115)
    _paint_style_quad(d1, d2, 0, 0, primary_rgb, secondary_rgb, glow_rgb, style, rng, base_spec=base_spec)

    # --- Q1 [256..511, 0..255]: teamcolor OR secondary accent ---
    if use_teamcolor:
        lo_p = _shade(primary_rgb, -32)
        d1.rectangle([256, 0, 511, 255], fill=(*primary_rgb, 0))
        d2.rectangle([256, 0, 511, 255], fill=(0, 145, 0, 255))
        # High-alpha bright neutral-silver panel so BAR teamcolor pops vividly
        d1.rectangle([264, 8, 503, 247], fill=(224, 228, 236, 238), outline=(*lo_p, 215), width=4)
        d2.rectangle([264, 8, 503, 247], fill=(0, 165, 0, 255), outline=(0, 95, 0, 255), width=4)
        # Subtle chevron & crest trim inside Q1
        d1.polygon([(284, 228), (336, 228), (440, 28), (388, 28)], fill=(246, 248, 252, 255))
        d1.rectangle([274, 26, 493, 46], fill=(*_mix((215, 220, 228), secondary_rgb, 0.35), 220))
        d1.rectangle([274, 210, 493, 230], fill=(*_mix((215, 220, 228), secondary_rgb, 0.25), 225))
        d2.rectangle([274, 26, 493, 46], fill=(0, 210, 0, 255))
    else:
        # Neutral Gaia jungle mob: alpha=0 everywhere so vibrant fantasy colors survive!
        _paint_style_quad(d1, d2, 256, 0, secondary_rgb, primary_rgb, glow_rgb, style, rng, base_spec=max(55, base_spec - 10))

    # --- Q2 [0..255, 256..511]: glowing crystal / runes / eyes / ember / magic ---
    dark_glow = _clamp_rgb((glow_rgb[0] * 0.35, glow_rgb[1] * 0.35, glow_rgb[2] * 0.35))
    hot_glow = _mix(glow_rgb, (255, 255, 255), 0.52)
    d1.rectangle([0, 256, 255, 511], fill=(*glow_rgb, 0))
    d2.rectangle([0, 256, 255, 511], fill=(235, 175, 0, 255))
    for band_y in range(264, 504, 28):
        d1.rectangle([8, band_y, 247, band_y + 14], fill=(*hot_glow, 0))
        d1.rectangle([8, band_y + 14, 247, band_y + 20], fill=(*dark_glow, 0))
        d2.rectangle([8, band_y, 247, band_y + 14], fill=(255, 195, 0, 255))
        d2.rectangle([8, band_y + 14, 247, band_y + 20], fill=(205, 145, 0, 255))
    d1.polygon([(128, 274), (234, 384), (128, 494), (22, 384)], outline=(255, 255, 255, 0), width=4)
    d2.ellipse([86, 342, 170, 426], fill=(255, 210, 0, 255))

    # --- Q3 [256..511, 256..511]: dark metal / claws / teeth / wood / weapon steel ---
    m_hi = _shade(metal_rgb, 32)
    m_lo = _shade(metal_rgb, -28)
    m_spec = 220 if style in ("hextech", "void", "chitin", "scales", "stone") else 145
    d1.rectangle([256, 256, 511, 511], fill=(*metal_rgb, 0))
    d2.rectangle([256, 256, 511, 511], fill=(0, m_spec, 0, 255))
    for y in range(260, 508, 16):
        d1.rectangle([262, y, 505, y + 7], fill=(*m_hi, 0))
        d1.rectangle([262, y + 7, 505, y + 11], fill=(*m_lo, 0))
        d2.rectangle([262, y, 505, y + 7], fill=(0, min(245, m_spec + 18), 0, 255))
        d2.rectangle([262, y + 7, 505, y + 11], fill=(0, max(70, m_spec - 38), 0, 255))
    for x in (312, 384, 456):
        d1.line([(x, 260), (x, 506)], fill=(*m_lo, 0), width=4)
        d2.line([(x, 260), (x, 506)], fill=(0, max(65, m_spec - 52), 0, 255), width=4)

    # Subtle deterministic micro-grain (leaving tex1 alpha intact!)
    arr1 = np.array(tex1, dtype=np.int16)
    noise = rng.integers(-5, 6, size=(512, 512, 1), dtype=np.int16)
    arr1[:, :, :3] = np.clip(arr1[:, :, :3] + noise, 0, 255)
    # Guarantee clean alpha=0 in Q0, Q2, Q3 so stray noise/draws can never tint non-team panels
    arr1[:256, :256, 3] = 0
    arr1[256:, :, 3] = 0
    if not use_teamcolor:
        arr1[:256, 256:, 3] = 0
    tex1 = Image.fromarray(arr1.astype(np.uint8), "RGBA")

    arr2 = np.array(tex2, dtype=np.uint8)
    arr2[:, :, 2] = 0
    arr2[:, :, 3] = 255
    tex2 = Image.fromarray(arr2, "RGBA")

    p1 = pack_dir / "unittextures" / f"{unit_id}_1.png"
    p2 = pack_dir / "unittextures" / f"{unit_id}_2.png"
    p1.parent.mkdir(parents=True, exist_ok=True)
    tex1.save(p1, "PNG")
    tex2.save(p2, "PNG")
    return p1, p2


# ---------------------------------------------------------------------------
# Mesh Flattening & Software Z-Buffer Studio Renderer
# ---------------------------------------------------------------------------

def _collect_world_tris(
    piece: PieceMesh,
    parent_offset: Vec3 = (0.0, 0.0, 0.0),
) -> List[Tuple[Vec3, Vec3, Vec3, Vec3, Tuple[float, float], Tuple[float, float], Tuple[float, float]]]:
    """Flatten PieceMesh hierarchy into world-space triangles with normal and per-vertex UVs."""
    ox = parent_offset[0] + piece.offset[0]
    oy = parent_offset[1] + piece.offset[1]
    oz = parent_offset[2] + piece.offset[2]
    tris = []
    for i in range(0, len(piece.indices), 3):
        v0 = piece.vertices[piece.indices[i]]
        v1 = piece.vertices[piece.indices[i + 1]]
        v2 = piece.vertices[piece.indices[i + 2]]
        p0 = (v0[0] + ox, v0[1] + oy, v0[2] + oz)
        p1 = (v1[0] + ox, v1[1] + oy, v1[2] + oz)
        p2 = (v2[0] + ox, v2[1] + oy, v2[2] + oz)
        n = (v0[3], v0[4], v0[5])
        tris.append((p0, p1, p2, n, (v0[6], v0[7]), (v1[6], v1[7]), (v2[6], v2[7])))
    for c in piece.children:
        tris.extend(_collect_world_tris(c, (ox, oy, oz)))
    return tris


def _render_mesh_view(
    root: PieceMesh,
    t1_arr: np.ndarray,
    t2_arr: np.ndarray,
    team_rgb: RGB,
    glow_tint: RGB,
    width: int,
    height: int,
    yaw_deg: float = -38.0,
    pitch_deg: float = 24.0,
    pad_frac: float = 0.78,
    y_center_frac: float = 0.50,
    ssaa: int = 2,
    edge_darken: float = 0.0,
) -> Tuple[Image.Image, Image.Image, float]:
    """
    Software z-buffer render a PieceMesh with affine UV texturing, key+rim+hemisphere lighting,
    tex2 specular and self-illumination bloom.

    Returns (fg_rgba, glow_rgba, shadow_y_norm) at requested (width, height).
    """
    rw, rh = width * ssaa, height * ssaa
    yaw = math.radians(yaw_deg)
    pitch = math.radians(pitch_deg)

    def proj(p: Vec3) -> Vec3:
        return _rot_x(_rot_y(p, yaw), pitch)

    tris = _collect_world_tris(root)
    proj_tris = []
    xs: List[float] = []
    ys: List[float] = []
    for p0, p1, p2, n, uv0, uv1, uv2 in tris:
        q0, q1, q2 = proj(p0), proj(p1), proj(p2)
        qn = proj(n)
        cross_z = (q1[0] - q0[0]) * (q2[1] - q0[1]) - (q1[1] - q0[1]) * (q2[0] - q0[0])
        if cross_z <= 0.0:
            continue
        proj_tris.append((q0, q1, q2, qn, uv0, uv1, uv2))
        xs.extend((q0[0], q1[0], q2[0]))
        ys.extend((q0[1], q1[1], q2[1]))

    if not proj_tris:
        empty = Image.new("RGBA", (width, height), (0, 0, 0, 0))
        return empty, empty.copy(), 0.78

    min_x, max_x = min(xs), max(xs)
    min_y, max_y = min(ys), max(ys)
    span_x = max(max_x - min_x, 1e-3)
    span_y = max(max_y - min_y, 1e-3)
    fit = min((rw * pad_frac) / span_x, (rh * pad_frac) / span_y)
    cx = 0.5 * (min_x + max_x)
    cy = 0.5 * (min_y + max_y)

    rgb_buf = np.zeros((rh, rw, 3), dtype=np.float32)
    alpha_buf = np.zeros((rh, rw), dtype=np.uint8)
    glow_buf = np.zeros((rh, rw, 4), dtype=np.float32)
    z_buf = np.full((rh, rw), -1e30, dtype=np.float32)

    key_dir = _v_norm((0.46, 0.70, 0.54))
    rim_dir = _v_norm((-0.68, 0.34, -0.45))
    view_dir = (0.0, 0.0, 1.0)
    half_vec = _v_norm(_v_add(key_dir, view_dir))
    team_vec = np.array(team_rgb, dtype=np.float32)
    glow_vec = np.array(glow_tint, dtype=np.float32)
    tex_h, tex_w = t1_arr.shape[:2]

    max_sy = 0.0
    for q0, q1, q2, qn, uv0, uv1, uv2 in proj_tris:
        x0 = rw * 0.5 + (q0[0] - cx) * fit
        y0 = rh * y_center_frac - (q0[1] - cy) * fit
        x1 = rw * 0.5 + (q1[0] - cx) * fit
        y1 = rh * y_center_frac - (q1[1] - cy) * fit
        x2 = rw * 0.5 + (q2[0] - cx) * fit
        y2 = rh * y_center_frac - (q2[1] - cy) * fit
        max_sy = max(max_sy, y0, y1, y2)

        ix0 = max(0, int(math.floor(min(x0, x1, x2))))
        ix1 = min(rw - 1, int(math.ceil(max(x0, x1, x2))))
        iy0 = max(0, int(math.floor(min(y0, y1, y2))))
        iy1 = min(rh - 1, int(math.ceil(max(y0, y1, y2))))
        if ix1 < ix0 or iy1 < iy0:
            continue

        denom = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2)
        if abs(denom) < 1e-6:
            continue
        inv_denom = 1.0 / denom

        nn = _v_norm(qn)
        ndotl_key = max(0.0, _v_dot(nn, key_dir))
        ndotl_rim = max(0.0, _v_dot(nn, rim_dir))
        ndoth = max(0.0, _v_dot(nn, half_vec))
        spec_pow = ndoth ** 18
        hemi = 0.5 * (nn[1] + 1.0)
        amb_r = 0.22 + 0.16 * hemi
        amb_g = 0.23 + 0.17 * hemi
        amb_b = 0.26 + 0.21 * hemi

        px = np.arange(ix0, ix1 + 1, dtype=np.float32) + 0.5
        py = np.arange(iy0, iy1 + 1, dtype=np.float32) + 0.5
        gx, gy = np.meshgrid(px, py)

        w0 = ((y1 - y2) * (gx - x2) + (x2 - x1) * (gy - y2)) * inv_denom
        w1 = ((y2 - y0) * (gx - x2) + (x0 - x2) * (gy - y2)) * inv_denom
        w2 = 1.0 - w0 - w1

        inside = (w0 >= -1e-4) & (w1 >= -1e-4) & (w2 >= -1e-4)
        if not inside.any():
            continue

        z_val = w0 * q0[2] + w1 * q1[2] + w2 * q2[2]
        z_sub = z_buf[iy0:iy1 + 1, ix0:ix1 + 1]
        mask = inside & (z_val > z_sub)
        if not mask.any():
            continue

        z_sub[mask] = z_val[mask]
        alpha_buf[iy0:iy1 + 1, ix0:ix1 + 1][mask] = 255

        uu = w0[mask] * uv0[0] + w1[mask] * uv1[0] + w2[mask] * uv2[0]
        vv = w0[mask] * uv0[1] + w1[mask] * uv1[1] + w2[mask] * uv2[1]
        tx = np.clip((uu * (tex_w - 1)).astype(np.int32), 0, tex_w - 1)
        ty = np.clip((vv * (tex_h - 1)).astype(np.int32), 0, tex_h - 1)

        s1 = t1_arr[ty, tx].astype(np.float32)
        s2 = t2_arr[ty, tx].astype(np.float32)
        t_alpha = s1[:, 3:4] / 255.0
        # Match Spring teamcolor modulation: neutral silver base tinted crisply by team color
        base_col = s1[:, :3] * (1.0 - t_alpha) + (s1[:, :3] / 255.0) * team_vec * t_alpha
        self_illum = s2[:, 0:1] / 255.0
        spec_amt = s2[:, 1:2] / 255.0

        lit_r = amb_r + ndotl_key * 0.92 + ndotl_rim * 0.28 + self_illum[:, 0] * 0.72
        lit_g = amb_g + ndotl_key * 0.90 + ndotl_rim * 0.36 + self_illum[:, 0] * 0.72
        lit_b = amb_b + ndotl_key * 0.86 + ndotl_rim * 0.50 + self_illum[:, 0] * 0.72

        spec_add = (spec_pow * 155.0) * spec_amt
        shaded = np.empty_like(base_col)
        shaded[:, 0] = base_col[:, 0] * lit_r + spec_add[:, 0]
        shaded[:, 1] = base_col[:, 1] * lit_g + spec_add[:, 0]
        shaded[:, 2] = base_col[:, 2] * lit_b + spec_add[:, 0]
        if edge_darken > 0.0:
            edge = np.minimum(np.minimum(w0[mask], w1[mask]), w2[mask])
            ef = np.where(edge < 0.04, 1.0 - edge_darken, 1.0)[:, None]
            shaded *= ef

        rgb_sub = rgb_buf[iy0:iy1 + 1, ix0:ix1 + 1]
        rgb_sub[mask] = np.clip(shaded, 0.0, 255.0)

        glow_mask = self_illum[:, 0] > 0.55
        if glow_mask.any():
            g_sub = glow_buf[iy0:iy1 + 1, ix0:ix1 + 1]
            gm = np.zeros_like(mask)
            gm[mask] = glow_mask
            g_sub[gm, :3] = glow_vec
            g_sub[gm, 3] = np.clip(self_illum[glow_mask, 0] * 145.0, 0.0, 145.0)

    fg_arr = np.zeros((rh, rw, 4), dtype=np.uint8)
    fg_arr[:, :, :3] = rgb_buf.astype(np.uint8)
    fg_arr[:, :, 3] = alpha_buf
    fg_img = Image.fromarray(fg_arr, "RGBA").resize((width, height), Image.Resampling.LANCZOS)

    glow_img = Image.fromarray(glow_buf.astype(np.uint8), "RGBA")
    glow_img = glow_img.filter(ImageFilter.GaussianBlur(radius=max(2, ssaa * 3))).resize((width, height), Image.Resampling.LANCZOS)
    return fg_img, glow_img, float(np.clip(max_sy / rh, 0.55, 0.94))


# ---------------------------------------------------------------------------
# 128x128 Uncompressed BGRA DDS Build Icon Renderer
# ---------------------------------------------------------------------------

def render_build_icon_dds(
    unit_id: str,
    root: PieceMesh,
    accent_rgb: RGB,
    tex1_path: Path | str,
    tex2_path: Path | str,
    pack_dir: Path | str,
    badge: str = "MOBA",
) -> Path:
    """Render a crisp 128x128 uncompressed BGRA `.dds` build icon under `unitpics/{unit_id}.dds`."""
    w, h = 128, 128
    yy, xx = np.mgrid[0:h, 0:w]
    dist = np.sqrt(((xx - 64.0) / 64.0) ** 2 + ((yy - 64.0) / 64.0) ** 2)
    bg = np.zeros((h, w, 4), dtype=np.uint8)
    bg[:, :, 0] = np.clip(14 + (1.0 - dist * 0.72) * 18, 8, 42).astype(np.uint8)
    bg[:, :, 1] = np.clip(19 + (1.0 - dist * 0.72) * 24, 12, 54).astype(np.uint8)
    bg[:, :, 2] = np.clip(29 + (1.0 - dist * 0.72) * 34, 18, 72).astype(np.uint8)
    bg[:, :, 3] = 255
    img = Image.fromarray(bg, "RGBA")

    draw_bg = ImageDraw.Draw(img)
    for g in range(16, 128, 24):
        draw_bg.line([(g, 4), (g, 123)], fill=(38, 52, 68, 255), width=1)
        draw_bg.line([(4, g), (123, g)], fill=(38, 52, 68, 255), width=1)

    t1_arr = np.array(Image.open(tex1_path).convert("RGBA"))
    t2_arr = np.array(Image.open(tex2_path).convert("RGBA"))
    fg, glow, shadow_y = _render_mesh_view(
        root, t1_arr, t2_arr, team_rgb=accent_rgb, glow_tint=accent_rgb,
        width=w, height=h, yaw_deg=-36.0, pitch_deg=26.0, pad_frac=0.76, y_center_frac=0.52, ssaa=2,
    )

    sh_layer = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    sd = ImageDraw.Draw(sh_layer)
    sy = int(shadow_y * h)
    sd.ellipse([26, max(12, sy - 9), 102, min(122, sy + 7)], fill=(0, 0, 0, 120))
    sh_layer = sh_layer.filter(ImageFilter.GaussianBlur(radius=3))

    img = Image.alpha_composite(img, sh_layer)
    img = Image.alpha_composite(img, glow)
    img = Image.alpha_composite(img, fg)

    d = ImageDraw.Draw(img)
    d.rectangle([1, 1, 126, 126], outline=(*accent_rgb, 215), width=2)
    d.rectangle([3, 3, 124, 124], outline=(16, 22, 32, 200), width=1)
    if badge:
        bfont = _load_font(9, bold=True)
        tw = int(d.textlength(badge, font=bfont))
        bw = max(38, tw + 16)
        d.polygon([(2, 2), (bw, 2), (bw - 9, 15), (2, 15)], fill=(*accent_rgb, 240))
        d.text((6, 3), badge, fill=(10, 14, 20, 255), font=bfont)

    arr = np.array(img, dtype=np.uint8)
    bgra = arr[:, :, [2, 1, 0, 3]].tobytes()
    header = struct.pack(
        "<4s7I11I8I5I",
        b"DDS ",
        124,
        0x1007,
        128,
        128,
        128 * 4,
        0,
        0,
        *([0] * 11),
        32,
        0x41,
        0,
        32,
        0x00FF0000,
        0x0000FF00,
        0x000000FF,
        0xFF000000,
        0x1000,
        0, 0, 0, 0,
    )
    assert len(header) == 128
    out_path = Path(pack_dir) / "unitpics" / f"{unit_id}.dds"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_bytes(header + bgra)
    return out_path


# ---------------------------------------------------------------------------
# Studio Showcase Card & Contact Sheet Renderer
# ---------------------------------------------------------------------------

def _make_studio_backdrop(w: int, h: int, accent_rgb: RGB) -> Image.Image:
    yy, xx = np.mgrid[0:h, 0:w]
    nx = (xx - w * 0.5) / (w * 0.55)
    ny = (yy - h * 0.44) / (h * 0.58)
    d = np.sqrt(nx * nx + ny * ny)
    fall = np.clip(1.0 - d * 0.72, 0.0, 1.0)
    bg = np.zeros((h, w, 4), dtype=np.uint8)
    bg[:, :, 0] = np.clip(13 + fall * (18 + accent_rgb[0] * 0.06), 0, 255).astype(np.uint8)
    bg[:, :, 1] = np.clip(17 + fall * (22 + accent_rgb[1] * 0.06), 0, 255).astype(np.uint8)
    bg[:, :, 2] = np.clip(26 + fall * (30 + accent_rgb[2] * 0.08), 0, 255).astype(np.uint8)
    bg[:, :, 3] = 255
    return Image.fromarray(bg, "RGBA")


def render_model_card(
    root: PieceMesh,
    tex1_path: Path | str,
    tex2_path: Path | str,
    accent_rgb: RGB,
    title: str,
    subtitle: str = "",
    size: Tuple[int, int] = (380, 380),
    yaw_deg: float = -38.0,
    pitch_deg: float = 24.0,
    dual_team: bool = False,
    blue_rgb: RGB = (45, 138, 255),
    red_rgb: RGB = (235, 68, 68),
) -> Image.Image:
    """
    Software-render a high-resolution studio preview card of a `PieceMesh` at 2x SSAA
    with key + cool rim lighting, self-illumination bloom, contact shadow, and title footer.

    When `dual_team=True`, renders both Blue Side and Red Side teamcolor variants
    (side-by-side on wide cards, or large Blue render + crisp Red inset corner preview).
    """
    w, h = int(size[0]), int(size[1])
    footer_h = 58 if subtitle else 42
    stage_h = h - footer_h

    t1_arr = np.array(Image.open(tex1_path).convert("RGBA"))
    t2_arr = np.array(Image.open(tex2_path).convert("RGBA"))

    card = _make_studio_backdrop(w, h, accent_rgb)
    draw = ImageDraw.Draw(card)

    def _draw_shadow(cx: float, cy: float, rx: float, ry: float, strength: int = 135) -> None:
        nonlocal card
        sh = Image.new("RGBA", (w, h), (0, 0, 0, 0))
        sd = ImageDraw.Draw(sh)
        sd.ellipse([cx - rx, cy - ry, cx + rx, cy + ry], fill=(0, 0, 0, strength))
        sh = sh.filter(ImageFilter.GaussianBlur(radius=max(4, int(min(rx, ry) * 0.45))))
        card = Image.alpha_composite(card, sh)

    if dual_team and w >= h * 1.32:
        # Side-by-side Blue | Red split stage
        half_w = w // 2
        for idx, (label, col) in enumerate([("BLUE", blue_rgb), ("RED", red_rgb)]):
            ox = idx * half_w
            fg, glow, sy = _render_mesh_view(
                root, t1_arr, t2_arr, team_rgb=col, glow_tint=col,
                width=half_w, height=stage_h, yaw_deg=yaw_deg, pitch_deg=pitch_deg,
                pad_frac=0.78, y_center_frac=0.50, ssaa=2,
            )
            _draw_shadow(ox + half_w * 0.5, sy * stage_h - 4, half_w * 0.30, stage_h * 0.06, 130)
            card.alpha_composite(glow, (ox, 0))
            card.alpha_composite(fg, (ox, 0))
            draw = ImageDraw.Draw(card)
            pfont = _load_font(10, bold=True)
            tag_x = ox + 10
            tw = int(draw.textlength(label, font=pfont))
            bw = max(44, tw + 16)
            draw.rounded_rectangle([tag_x, 10, tag_x + bw, 28], radius=4, fill=(*col, 225))
            draw.text((tag_x + (bw - tw) // 2, 12), label, fill=(255, 255, 255, 255), font=pfont)
        draw = ImageDraw.Draw(card)
        draw.line([(half_w, 10), (half_w, stage_h - 10)], fill=(70, 86, 112, 180), width=1)
    elif dual_team:
        # Large Blue render + crisp Red inset in upper-right corner
        fg_b, glow_b, sy_b = _render_mesh_view(
            root, t1_arr, t2_arr, team_rgb=blue_rgb, glow_tint=blue_rgb,
            width=w, height=stage_h, yaw_deg=yaw_deg, pitch_deg=pitch_deg,
            pad_frac=0.78, y_center_frac=0.52, ssaa=2,
        )
        _draw_shadow(w * 0.44, sy_b * stage_h - 4, w * 0.28, stage_h * 0.055, 140)
        card.alpha_composite(glow_b, (0, 0))
        card.alpha_composite(fg_b, (0, 0))

        iw = int(w * 0.33)
        ih = int(stage_h * 0.35)
        ix0, iy0 = w - iw - 10, 10
        inset = _make_studio_backdrop(iw, ih, red_rgb)
        fg_r, glow_r, sy_r = _render_mesh_view(
            root, t1_arr, t2_arr, team_rgb=red_rgb, glow_tint=red_rgb,
            width=iw, height=ih, yaw_deg=yaw_deg + 14.0, pitch_deg=pitch_deg,
            pad_frac=0.78, y_center_frac=0.52, ssaa=2,
        )
        sh_i = Image.new("RGBA", (iw, ih), (0, 0, 0, 0))
        ImageDraw.Draw(sh_i).ellipse([iw * 0.22, sy_r * ih - 7, iw * 0.78, sy_r * ih + 5], fill=(0, 0, 0, 115))
        inset = Image.alpha_composite(inset, sh_i.filter(ImageFilter.GaussianBlur(radius=3)))
        inset = Image.alpha_composite(inset, glow_r)
        inset = Image.alpha_composite(inset, fg_r)
        idraw = ImageDraw.Draw(inset)
        idraw.rectangle([0, 0, iw - 1, ih - 1], outline=(*red_rgb, 220), width=2)
        pfont = _load_font(10, bold=True)
        rw_t = int(idraw.textlength("RED", font=pfont))
        idraw.rectangle([0, 0, rw_t + 14, 17], fill=(*red_rgb, 235))
        idraw.text((7, 2), "RED", fill=(255, 255, 255, 255), font=pfont)
        card.alpha_composite(inset, (ix0, iy0))

        draw = ImageDraw.Draw(card)
        bw_t = int(draw.textlength("BLUE", font=pfont))
        draw.rounded_rectangle([12, 12, 12 + bw_t + 16, 30], radius=4, fill=(*blue_rgb, 225))
        draw.text((20, 14), "BLUE", fill=(255, 255, 255, 255), font=pfont)
    else:
        fg, glow, sy = _render_mesh_view(
            root, t1_arr, t2_arr, team_rgb=accent_rgb, glow_tint=accent_rgb,
            width=w, height=stage_h, yaw_deg=yaw_deg, pitch_deg=pitch_deg,
            pad_frac=0.78, y_center_frac=0.51, ssaa=2,
        )
        _draw_shadow(w * 0.5, sy * stage_h - 4, w * 0.30, stage_h * 0.055, 145)
        card.alpha_composite(glow, (0, 0))
        card.alpha_composite(fg, (0, 0))
        draw = ImageDraw.Draw(card)

    # Studio pedestal accent arc
    draw.arc([int(w * 0.16), stage_h - 32, int(w * 0.84), stage_h + 12], start=192, end=348, fill=(*accent_rgb, 75), width=2)

    # Clean footer bar with crisp title & subtitle
    draw.rectangle([0, stage_h, w, h], fill=(10, 13, 20, 245))
    draw.line([(0, stage_h), (w, stage_h)], fill=(*accent_rgb, 185), width=2)
    tfont = _load_font(16, bold=True)
    sfont = _load_font(12, bold=False)
    draw.text((14, stage_h + 9), title, fill=(242, 246, 252, 255), font=tfont)
    if subtitle:
        draw.text((14, stage_h + 32), subtitle, fill=(168, 184, 208, 255), font=sfont)

    # Outer card border
    draw.rectangle([0, 0, w - 1, h - 1], outline=(52, 66, 88, 255), width=1)
    return card.convert("RGB")


def render_showcase_sheet(
    cards: Sequence[Image.Image],
    out_path: Path | str,
    title: str,
    subtitle: str = "",
    cols: int = 4,
) -> Path:
    """Compose preview cards into a polished dark-themed studio contact sheet PNG."""
    out_path = Path(out_path)
    if not cards:
        raise ValueError("render_showcase_sheet requires at least one card image")
    cols = max(1, min(int(cols), len(cards)))
    rows = (len(cards) + cols - 1) // cols
    cell_w = max(c.width for c in cards)
    cell_h = max(c.height for c in cards)
    pad = 22
    gap = 18
    header_h = 84 if subtitle else 66

    total_w = pad * 2 + cols * cell_w + (cols - 1) * gap
    total_h = header_h + pad + rows * cell_h + (rows - 1) * gap + pad

    sheet = Image.new("RGB", (total_w, total_h), (9, 12, 18))
    d = ImageDraw.Draw(sheet)

    # Header banner
    d.rectangle([0, 0, total_w, header_h], fill=(14, 19, 30))
    d.rectangle([0, header_h - 3, total_w, header_h], fill=(60, 175, 255))
    hfont = _load_font(26, bold=True)
    sfont = _load_font(14, bold=False)
    cfont = _load_font(13, bold=True)
    d.text((pad, 16), title, fill=(244, 248, 255), font=hfont)
    if subtitle:
        d.text((pad, 50), subtitle, fill=(158, 178, 206), font=sfont)

    pill = f"{len(cards)} ASSETS"
    pw = int(d.textlength(pill, font=cfont)) + 24
    d.rounded_rectangle([total_w - pad - pw, 22, total_w - pad, 50], radius=12, fill=(28, 42, 66), outline=(72, 145, 235), width=1)
    d.text((total_w - pad - pw + 12, 28), pill, fill=(195, 225, 255), font=cfont)

    for idx, card in enumerate(cards):
        r, c = divmod(idx, cols)
        row_cols = min(cols, len(cards) - r * cols)
        center_offset = (cols - row_cols) * (cell_w + gap) // 2
        x = pad + center_offset + c * (cell_w + gap) + (cell_w - card.width) // 2
        y = header_h + pad + r * (cell_h + gap) + (cell_h - card.height) // 2
        d.rectangle([x - 2, y - 2, x + card.width + 1, y + card.height + 1], outline=(42, 54, 74), width=1)
        sheet.paste(card.convert("RGB"), (x, y))

    out_path.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(out_path, "PNG")
    return out_path


# ---------------------------------------------------------------------------
# End-to-End Unit Bundle Writer
# ---------------------------------------------------------------------------

def write_unit_bundle(
    pack_dir: Path | str,
    unit_id: str,
    root: PieceMesh,
    radius: float,
    height: float,
    mid: Vec3,
    tex_cfg: Dict[str, Any],
    unitdef_lua: str,
    lus_lua: str,
    icon_accent_rgb: RGB,
    badge: str = "MOBA",
) -> Dict[str, Any]:
    """Write `.s3o`, `_1.png`, `_2.png`, `.dds`, `units/*.lua`, and `scripts/*.lua`, then validate."""
    pack_dir = Path(pack_dir)
    s3o_path = pack_dir / "objects3d" / f"{unit_id}.s3o"
    tex1_name = f"{unit_id}_1.png"
    tex2_name = f"{unit_id}_2.png"

    write_s3o(s3o_path, root, tex1_name, tex2_name, radius, height, mid)
    t1_path, t2_path = generate_moba_textures(
        unit_id=unit_id,
        pack_dir=pack_dir,
        primary_rgb=tex_cfg["primary_rgb"],
        secondary_rgb=tex_cfg["secondary_rgb"],
        glow_rgb=tex_cfg["glow_rgb"],
        metal_rgb=tex_cfg["metal_rgb"],
        style=tex_cfg.get("style", "hextech"),
        use_teamcolor=tex_cfg.get("use_teamcolor", True),
    )
    dds_path = render_build_icon_dds(
        unit_id=unit_id,
        root=root,
        accent_rgb=icon_accent_rgb,
        tex1_path=t1_path,
        tex2_path=t2_path,
        pack_dir=pack_dir,
        badge=badge,
    )

    unitdef_path = pack_dir / "units" / f"{unit_id}.lua"
    unitdef_path.parent.mkdir(parents=True, exist_ok=True)
    unitdef_path.write_text(unitdef_lua, encoding="utf-8")

    lus_path = pack_dir / "scripts" / f"{unit_id}.lua"
    lus_path.parent.mkdir(parents=True, exist_ok=True)
    lus_path.write_text(lus_lua, encoding="utf-8")

    s3o_info = validate_s3o(s3o_path, expected_tex1=tex1_name, expected_tex2=tex2_name)
    return {
        "unit_id": unit_id,
        "s3o": s3o_path,
        "tex1": t1_path,
        "tex2": t2_path,
        "dds": dds_path,
        "unitdef": unitdef_path,
        "lus": lus_path,
        "validation": s3o_info,
    }
