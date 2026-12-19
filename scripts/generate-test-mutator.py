#!/usr/bin/env python3
"""
Generator & verifier for the 4 example standalone custom units & buildings
under `mutators/units/<unit_id>/`.

Generates for each example unit/building:
  - `unit.json` (manifest with modes, category, author, tags, builders, and options)
  - `objects3d/<id>.s3o` (multi-piece binary 3D model)
  - `unittextures/<id>_1.png` & `<id>_2.png` (512x512 RGBA diffuse+teamcolor & glow+spec)
  - `unitpics/<id>.dds` (128x128 uncompressed BGRA build icon)
  - `units/<id>.lua` (BAR UnitDef)
  - `scripts/<id>.lua` (LUS animation script)

Usage:
  python3 scripts/generate-test-mutator.py
"""

from __future__ import annotations

import json
import math
import os
import struct
from dataclasses import dataclass, field
from pathlib import Path
from typing import Dict, Iterable, List, Optional, Sequence, Tuple

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT_DIR = Path(__file__).resolve().parent.parent
UNITS_ROOT = ROOT_DIR / "mutators" / "units"

# Safe inset UV bounds for the 4 texture atlas quadrants (top-left origin matches PNG glTexImage2D)
# Q0: [0.0..0.5, 0.0..0.5] = Main dark armor plating
# Q1: [0.5..1.0, 0.0..0.5] = Teamcolor accent panels
# Q2: [0.0..0.5, 0.5..1.0] = Glowing energy crystal / coil / thruster
# Q3: [0.5..1.0, 0.5..1.0] = Brushed gunmetal / barrels / treads
UV_ARMOR = (0.04, 0.04, 0.46, 0.46)
UV_TEAM = (0.54, 0.04, 0.96, 0.46)
UV_GLOW = (0.04, 0.54, 0.46, 0.96)
UV_METAL = (0.54, 0.54, 0.96, 0.96)

Vec3 = Tuple[float, float, float]
UVRect = Tuple[float, float, float, float]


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
    l = math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2])
    if l < 1e-9:
        raise ValueError(f"Zero-length vector cannot be normalized: {a}")
    return (a[0] / l, a[1] / l, a[2] / l)


def _rot_x(v: Vec3, rad: float) -> Vec3:
    c, s = math.cos(rad), math.sin(rad)
    return (v[0], v[1] * c - v[2] * s, v[1] * s + v[2] * c)


def _rot_y(v: Vec3, rad: float) -> Vec3:
    c, s = math.cos(rad), math.sin(rad)
    return (v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c)


def _rot_z(v: Vec3, rad: float) -> Vec3:
    c, s = math.cos(rad), math.sin(rad)
    return (v[0] * c - v[1] * s, v[0] * s + v[1] * c, v[2])


@dataclass
class PieceMesh:
    """Flat-shaded hard-surface triangle mesh for one S3O piece."""

    name: str
    offset: Vec3 = (0.0, 0.0, 0.0)
    children: List["PieceMesh"] = field(default_factory=list)
    vertices: List[Tuple[float, float, float, float, float, float, float, float]] = field(default_factory=list)
    indices: List[int] = field(default_factory=list)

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
        """Add a quad (p0, p1, p2, p3 in CCW order looking from outside) mapped to uv_rect."""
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
                uc, vc = 0.5 * (u0 + u1), 0.5 * (v0 + v1)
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
        uv_side: UVRect = UV_ARMOR,
        uv_top: Optional[UVRect] = None,
        uv_front: Optional[UVRect] = None,
        transform=None,
    ) -> None:
        """Add an axis-aligned (optionally transformed) box."""
        uv_top = uv_top or uv_side
        uv_front = uv_front or uv_side
        corners = [
            (xmin, ymin, zmin),  # 0
            (xmax, ymin, zmin),  # 1
            (xmax, ymin, zmax),  # 2
            (xmin, ymin, zmax),  # 3
            (xmin, ymax, zmin),  # 4
            (xmax, ymax, zmin),  # 5
            (xmax, ymax, zmax),  # 6
            (xmin, ymax, zmax),  # 7
        ]
        if transform is not None:
            corners = [transform(c) for c in corners]
        faces = [
            ([corners[0], corners[1], corners[2], corners[3]], uv_side),  # bottom
            ([corners[4], corners[7], corners[6], corners[5]], uv_top),   # top
            ([corners[3], corners[2], corners[6], corners[7]], uv_front), # +Z front
            ([corners[1], corners[0], corners[4], corners[5]], uv_side),  # -Z back
            ([corners[0], corners[3], corners[7], corners[4]], uv_side),  # -X right
            ([corners[2], corners[1], corners[5], corners[6]], uv_side),  # +X left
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
        uv_side: UVRect = UV_ARMOR,
        uv_top: Optional[UVRect] = None,
        uv_front: Optional[UVRect] = None,
        transform=None,
    ) -> None:
        """Add a frustum / sloped-armor box."""
        uv_top = uv_top or uv_side
        uv_front = uv_front or uv_side
        corners = [
            (x0_bot, y_bot, z0_bot),  # 0
            (x1_bot, y_bot, z0_bot),  # 1
            (x1_bot, y_bot, z1_bot),  # 2
            (x0_bot, y_bot, z1_bot),  # 3
            (x0_top, y_top, z0_top),  # 4
            (x1_top, y_top, z0_top),  # 5
            (x1_top, y_top, z1_top),  # 6
            (x0_top, y_top, z1_top),  # 7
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
        uv_side: UVRect = UV_ARMOR,
        uv_cap: Optional[UVRect] = None,
        phase: float = 0.0,
        axis: str = "y",
        transform=None,
    ) -> None:
        """Add an N-sided regular frustum / cylinder along Y or Z."""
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
            else:
                raise ValueError(f"Unsupported axis: {axis}")
            if transform is not None:
                pb = transform(pb)
                pt = transform(pt)
            ring_bot.append(pb)
            ring_top.append(pt)

        faces: List[Tuple[Sequence[Vec3], UVRect]] = []
        for i in range(sides):
            j = (i + 1) % sides
            faces.append(([ring_bot[i], ring_bot[j], ring_top[j], ring_top[i]], uv_side))
        # Bottom & top caps via triangle fan around face centroid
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
        centroid = (
            0.5 * (c_bot[0] + c_top[0]),
            0.5 * (c_bot[1] + c_top[1]),
            0.5 * (c_bot[2] + c_top[2]),
        )
        for p0, p1, p2, uv_rect, hint in [
            *[(c_bot, ring_bot[(i + 1) % sides], ring_bot[i], uv_cap, _v_sub(c_bot, centroid)) for i in range(sides)],
            *[(c_top, ring_top[i], ring_top[(i + 1) % sides], uv_cap, _v_sub(c_top, centroid)) for i in range(sides)],
        ]:
            u0, v0, u1, v1 = uv_rect
            self.add_tri(p0, p1, p2, (0.5 * (u0 + u1), 0.5 * (v0 + v1)), (u0, v1), (u1, v1), hint)

        for face_pts, uv_rect in faces:
            fc = (
                sum(p[0] for p in face_pts) / 4.0,
                sum(p[1] for p in face_pts) / 4.0,
                sum(p[2] for p in face_pts) / 4.0,
            )
            self.add_quad(face_pts[0], face_pts[1], face_pts[2], face_pts[3], uv_rect, _v_sub(fc, centroid))

    def add_octahedron(
        self,
        radius: float,
        half_height: float,
        center: Vec3 = (0.0, 0.0, 0.0),
        uv_rect: UVRect = UV_GLOW,
        transform=None,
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
            hint_t = _v_sub(((top[0] + eq[i][0] + eq[j][0]) / 3.0, (top[1] + eq[i][1] + eq[j][1]) / 3.0, (top[2] + eq[i][2] + eq[j][2]) / 3.0), c)
            self.add_tri(eq[i], eq[j], top, (u0, v1), (u1, v1), (uc, v0), hint_t)
            hint_b = _v_sub(((bot[0] + eq[i][0] + eq[j][0]) / 3.0, (bot[1] + eq[i][1] + eq[j][1]) / 3.0, (bot[2] + eq[i][2] + eq[j][2]) / 3.0), c)
            self.add_tri(eq[j], eq[i], bot, (u1, v1), (u0, v1), (uc, v0), hint_b)

    def add_ring(
        self,
        segments: int,
        major_r: float,
        minor_rx: float,
        minor_ry: float,
        center: Vec3 = (0.0, 0.0, 0.0),
        uv_outer: UVRect = UV_ARMOR,
        uv_inner: UVRect = UV_GLOW,
        uv_cap: Optional[UVRect] = None,
        transform=None,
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
            # 4 quads around tube cross-section: bottom, outer, top, inner
            for q0, q1, q2, q3, uvr in [
                (a0, a1, b1, b0, uv_cap),    # bottom
                (a1, a2, b2, b1, uv_outer),  # outer
                (a2, a3, b3, b2, uv_cap),    # top
                (a3, a0, b0, b3, uv_inner),  # inner (glowing!)
            ]:
                fc = _v_scale(_v_add(_v_add(q0, q1), _v_add(q2, q3)), 0.25)
                self.add_quad(q0, q1, q2, q3, uvr, _v_sub(fc, seg_c))


def write_s3o(
    path: Path,
    root: PieceMesh,
    tex1_name: str,
    tex2_name: str,
    radius: float,
    height: float,
    mid: Vec3,
) -> None:
    """Serialize a PieceMesh hierarchy into a binary Spring/Recoil .s3o file."""
    buf = bytearray()

    def alloc_bytes(data: bytes) -> int:
        off = len(buf)
        buf.extend(data)
        return off

    def alloc_str(s: str) -> int:
        return alloc_bytes(s.encode("ascii") + b"\x00")

    # Reserve 52-byte S3OHeader at offset 0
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

        piece_offset = alloc_bytes(
            struct.pack(
                "<10i3f",
                name_offset,
                len(child_offsets),
                children_table_offset,
                len(piece.vertices),
                vertices_offset,
                0,  # vertexType = 0
                0,  # primitiveType = 0 (triangles)
                len(piece.indices),
                vertex_table_offset,
                0,  # collisionDataOffset = 0
                float(piece.offset[0]),
                float(piece.offset[1]),
                float(piece.offset[2]),
            )
        )
        return piece_offset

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


# ---------------------------------------------------------------------------
# 3D Model Builders
# ---------------------------------------------------------------------------

def build_arc_spire() -> Tuple[PieceMesh, float, float, Vec3]:
    """Building 1: zzz_test_arc_spire ('Arc Spire') — Custom Energy Pylon."""
    base = PieceMesh("base", (0.0, 0.0, 0.0))
    # Terraced octagonal pedestal
    base.add_prism(8, 20.5, 18.0, 0.0, 4.5, uv_side=UV_ARMOR, uv_cap=UV_ARMOR, phase=math.pi / 8)
    base.add_prism(8, 15.5, 12.2, 4.5, 9.0, uv_side=UV_TEAM, uv_cap=UV_ARMOR, phase=math.pi / 8)
    base.add_prism(8, 10.0, 8.2, 9.0, 12.0, uv_side=UV_METAL, uv_cap=UV_ARMOR, phase=math.pi / 8)

    # 4 bold armored buttress fins at 45, 135, 225, 315 deg
    for k in range(4):
        ang = math.radians(45 + 90 * k)
        tf = lambda p, a=ang: _rot_y(p, a)
        # Main sloped buttress rib
        base.add_tapered_box(
            -2.4, 2.4, 6.0, 21.5, 0.0,
            -1.4, 1.4, 4.5, 12.5, 22.0,
            uv_side=UV_ARMOR, uv_top=UV_TEAM, uv_front=UV_TEAM, transform=tf,
        )
        # Glowing conduit spline along outer edge of buttress
        base.add_tapered_box(
            -0.8, 0.8, 17.5, 20.0, 1.0,
            -0.7, 0.7, 10.5, 12.8, 19.5,
            uv_side=UV_GLOW, uv_top=UV_GLOW, uv_front=UV_GLOW, transform=tf,
        )

    # Central spire column
    base.add_prism(8, 6.2, 3.8, 11.5, 37.0, uv_side=UV_METAL, uv_cap=UV_ARMOR, phase=math.pi / 8)
    # 4 vertical glowing power conduits along cardinal axes
    for k in range(4):
        ang = math.radians(90 * k)
        tf = lambda p, a=ang: _rot_y(p, a)
        base.add_tapered_box(
            -1.1, 1.1, 5.2, 6.7, 11.5,
            -0.8, 0.8, 3.2, 4.4, 36.0,
            uv_side=UV_GLOW, uv_top=UV_GLOW, uv_front=UV_GLOW, transform=tf,
        )
        # Upper emitter cradle prongs around floating crystal
        base.add_tapered_box(
            -1.4, 1.4, 3.0, 5.2, 35.0,
            -1.0, 1.0, 6.8, 9.2, 42.5,
            uv_side=UV_ARMOR, uv_top=UV_METAL, uv_front=UV_TEAM, transform=tf,
        )

    # Tilted octagonal energy halo ring1 (child of base at y=26)
    ring1 = PieceMesh("ring1", (0.0, 26.0, 0.0))
    ring1.add_ring(
        8, major_r=15.5, minor_rx=2.8, minor_ry=2.2,
        uv_outer=UV_TEAM, uv_inner=UV_GLOW, uv_cap=UV_ARMOR,
        transform=lambda p: _rot_x(p, math.radians(18.0)),
    )

    # Counter-tilted octagonal energy halo ring2 (child of base at y=34)
    ring2 = PieceMesh("ring2", (0.0, 34.0, 0.0))
    ring2.add_ring(
        8, major_r=11.8, minor_rx=2.3, minor_ry=1.9,
        uv_outer=UV_METAL, uv_inner=UV_GLOW, uv_cap=UV_ARMOR,
        transform=lambda p: _rot_z(p, math.radians(-22.0)),
    )

    # Floating octahedral crystal core (child of base at y=46)
    core = PieceMesh("core", (0.0, 46.0, 0.0))
    core.add_octahedron(6.2, 8.8, uv_rect=UV_GLOW)
    core.add_ring(4, major_r=6.1, minor_rx=1.2, minor_ry=1.3, uv_outer=UV_METAL, uv_inner=UV_METAL, uv_cap=UV_TEAM)

    base.children = [ring1, ring2, core]
    return base, 30.0, 55.0, (0.0, 27.5, 0.0)


def build_rail_bastion() -> Tuple[PieceMesh, float, float, Vec3]:
    """Building 2: zzz_test_rail_bastion ('Railgun Bastion') — Heavy Twin-Rail Turret."""
    base = PieceMesh("base", (0.0, 0.0, 0.0))
    # Sloped armored octagonal bunker
    base.add_prism(8, 21.5, 16.5, 0.0, 6.5, uv_side=UV_ARMOR, uv_cap=UV_ARMOR, phase=math.pi / 8)
    base.add_prism(8, 16.5, 13.5, 6.5, 10.5, uv_side=UV_TEAM, uv_cap=UV_ARMOR, phase=math.pi / 8)
    # Collar ring
    base.add_prism(12, 11.8, 11.2, 10.5, 14.5, uv_side=UV_METAL, uv_cap=UV_METAL)
    # 4 heavy corner stabilizer anchor pads
    for k in range(4):
        ang = math.radians(45 + 90 * k)
        tf = lambda p, a=ang: _rot_y(p, a)
        base.add_tapered_box(
            -3.2, 3.2, 15.0, 22.5, 0.0,
            -2.4, 2.4, 13.5, 18.5, 5.5,
            uv_side=UV_METAL, uv_top=UV_TEAM, uv_front=UV_ARMOR, transform=tf,
        )

    turret = PieceMesh("turret", (0.0, 14.0, 0.0))
    # Angular heavy turret body (two stacked sloped tiers)
    turret.add_tapered_box(
        -11.5, 11.5, -13.0, 9.5, 0.0,
        -9.5, 9.5, -11.0, 6.5, 8.5,
        uv_side=UV_ARMOR, uv_top=UV_TEAM, uv_front=UV_ARMOR,
    )
    turret.add_tapered_box(
        -8.5, 8.5, -11.5, 4.0, 8.5,
        -6.5, 6.5, -9.5, 1.0, 11.5,
        uv_side=UV_ARMOR, uv_top=UV_ARMOR, uv_front=UV_TEAM,
    )
    # Side glowing capacitor pods
    for sx in (-1.0, 1.0):
        x0, x1 = (10.0, 13.8) if sx > 0 else (-13.8, -10.0)
        cx0, cx1 = (9.5, 12.6) if sx > 0 else (-12.6, -9.5)
        turret.add_box(cx0, cx1, 2.0, 7.2, -7.5, 3.5, uv_side=UV_GLOW, uv_top=UV_GLOW, uv_front=UV_GLOW)
        turret.add_box(x0, x1, 1.2, 8.0, -8.5, -6.2, uv_side=UV_METAL, uv_top=UV_METAL)
        turret.add_box(x0, x1, 1.2, 8.0, 2.2, 4.5, uv_side=UV_METAL, uv_top=UV_METAL)

    sleeves = PieceMesh("sleeves", (0.0, 7.0, 2.0))
    sleeves.add_tapered_box(
        -7.2, 7.2, -4.0, 10.2, -3.2,
        -6.4, 6.4, -3.0, 9.5, 3.8,
        uv_side=UV_METAL, uv_top=UV_ARMOR, uv_front=UV_METAL,
    )

    def make_rail_barrel(name: str, x_off: float) -> PieceMesh:
        b = PieceMesh(name, (x_off, 0.0, 10.0))
        # Upper and lower magnetic rail bars
        b.add_box(-1.5, 1.5, 0.7, 2.1, 0.0, 24.0, uv_side=UV_METAL, uv_top=UV_ARMOR, uv_front=UV_METAL)
        b.add_box(-1.5, 1.5, -2.1, -0.7, 0.0, 24.0, uv_side=UV_METAL, uv_top=UV_ARMOR, uv_front=UV_METAL)
        # Glowing accelerator core channel between rails
        b.add_box(-0.9, 0.9, -0.7, 0.7, 0.0, 23.0, uv_side=UV_GLOW, uv_top=UV_GLOW, uv_front=UV_GLOW)
        # Breech collar & muzzle shroud
        b.add_box(-2.0, 2.0, -2.5, 2.5, 0.0, 4.5, uv_side=UV_ARMOR, uv_top=UV_TEAM)
        b.add_box(-1.9, 1.9, -2.4, 2.4, 18.5, 22.5, uv_side=UV_ARMOR, uv_top=UV_TEAM)
        flare = PieceMesh("flare1" if name == "barrel1" else "flare2", (0.0, 0.0, 24.0))
        b.children = [flare]
        return b

    barrel1 = make_rail_barrel("barrel1", -4.5)
    barrel2 = make_rail_barrel("barrel2", 4.5)

    sleeves.children = [barrel1, barrel2]
    turret.children = [sleeves]
    base.children = [turret]
    return base, 32.0, 30.0, (0.0, 15.0, 2.0)


def build_prism_tank() -> Tuple[PieceMesh, float, float, Vec3]:
    """Unit 1: zzz_test_prism_tank ('Prism Vanguard') — Heavy Prismatic Laser Tank."""
    base = PieceMesh("base", (0.0, 0.0, 0.0))
    # Left & right armored track pods (X=±13.5)
    for sx in (-1.0, 1.0):
        tx_in = 9.5 * sx
        tx_out = 16.5 * sx
        xmin, xmax = min(tx_in, tx_out), max(tx_in, tx_out)
        # Track treads (sloped front and rear ramps)
        base.add_tapered_box(
            xmin + 0.4, xmax - 0.4, -18.5, 19.0, 0.0,
            xmin + 0.4, xmax - 0.4, -21.0, 21.5, 4.2,
            uv_side=UV_METAL, uv_top=UV_METAL, uv_front=UV_METAL,
        )
        base.add_tapered_box(
            xmin + 0.4, xmax - 0.4, -21.0, 21.5, 4.2,
            xmin + 0.4, xmax - 0.4, -18.0, 18.5, 8.2,
            uv_side=UV_METAL, uv_top=UV_METAL, uv_front=UV_METAL,
        )
        # Armored track skirt + teamcolor fender trim
        base.add_tapered_box(
            xmin, xmax, -19.5, 20.0, 4.5,
            xmin, xmax, -17.5, 18.0, 9.2,
            uv_side=UV_ARMOR, uv_top=UV_TEAM, uv_front=UV_ARMOR,
        )

    # Central hull with sloped glacis front prow
    base.add_tapered_box(
        -9.8, 9.8, -19.0, 20.5, 2.5,
        -9.2, 9.2, -17.5, 13.5, 11.0,
        uv_side=UV_ARMOR, uv_top=UV_ARMOR, uv_front=UV_TEAM,
    )
    # Sloped upper glacis wedge
    base.add_tapered_box(
        -7.2, 7.2, 12.0, 20.5, 5.0,
        -6.5, 6.5, 7.0, 14.0, 11.2,
        uv_side=UV_TEAM, uv_top=UV_TEAM, uv_front=UV_ARMOR,
    )
    # Glowing rear reactor vent
    base.add_box(-5.5, 5.5, 4.5, 9.2, -19.8, -17.2, uv_side=UV_GLOW, uv_top=UV_METAL, uv_front=UV_GLOW)
    base.add_box(-6.8, 6.8, 8.8, 10.4, -19.5, -15.5, uv_side=UV_METAL, uv_top=UV_ARMOR)

    turret = PieceMesh("turret", (0.0, 11.0, -1.0))
    # Hexagonal wedge prism turret
    turret.add_tapered_box(
        -9.2, 9.2, -11.0, 8.8, 0.0,
        -7.2, 7.2, -9.0, 6.2, 6.8,
        uv_side=UV_ARMOR, uv_top=UV_TEAM, uv_front=UV_ARMOR,
    )
    # Side stabilizer fins
    for sx in (-1.0, 1.0):
        x0, x1 = (8.5, 12.0) if sx > 0 else (-12.0, -8.5)
        turret.add_tapered_box(
            x0, x1, -9.5, 5.5, 1.2,
            x0, x1, -7.0, 3.0, 5.6,
            uv_side=UV_TEAM, uv_top=UV_ARMOR, uv_front=UV_TEAM,
        )
    # Glowing dorsal prism core housing
    turret.add_octahedron(3.8, 2.4, center=(0.0, 6.8, -1.5), uv_rect=UV_GLOW)

    barrel = PieceMesh("barrel", (0.0, 3.0, 6.0))
    # Heavy emitter shroud
    barrel.add_box(-2.4, 2.4, -2.2, 2.2, 0.0, 7.5, uv_side=UV_ARMOR, uv_top=UV_TEAM, uv_front=UV_METAL)
    # Exposed prismatic crystal barrel core
    barrel.add_prism(6, 1.5, 1.2, 6.5, 16.5, uv_side=UV_GLOW, uv_cap=UV_GLOW, axis="z")
    # Twin upper/lower focus prongs + muzzle emitter ring
    barrel.add_box(-1.6, 1.6, 1.4, 2.3, 6.5, 17.5, uv_side=UV_METAL, uv_top=UV_ARMOR)
    barrel.add_box(-1.6, 1.6, -2.3, -1.4, 6.5, 17.5, uv_side=UV_METAL, uv_top=UV_ARMOR)
    barrel.add_prism(6, 2.2, 2.0, 15.5, 18.0, uv_side=UV_METAL, uv_cap=UV_GLOW, axis="z")

    flare = PieceMesh("flare", (0.0, 0.0, 18.0))
    barrel.children = [flare]
    turret.children = [barrel]
    base.children = [turret]
    return base, 28.0, 22.0, (0.0, 11.0, 0.0)


def build_sky_striker() -> Tuple[PieceMesh, float, float, Vec3]:
    """Unit 2: zzz_test_sky_striker ('Sky Striker') — Heavy Twin-Turbine Gunship."""
    base = PieceMesh("base", (0.0, 0.0, 0.0))
    # Sleek angular main fuselage
    base.add_tapered_box(
        -5.5, 5.5, -15.5, 12.0, -3.5,
        -4.2, 4.2, -13.0, 10.0, 4.8,
        uv_side=UV_ARMOR, uv_top=UV_TEAM, uv_front=UV_ARMOR,
    )
    # Pointed nose prow
    base.add_tapered_box(
        -5.2, 5.2, 11.5, 14.0, -3.0,
        -1.6, 1.6, 18.5, 20.5, 1.2,
        uv_side=UV_ARMOR, uv_top=UV_TEAM, uv_front=UV_METAL,
    )
    # Glowing forward cockpit canopy
    base.add_tapered_box(
        -3.2, 3.2, 5.0, 14.5, 2.8,
        -2.0, 2.0, 6.5, 11.5, 6.4,
        uv_side=UV_GLOW, uv_top=UV_GLOW, uv_front=UV_GLOW,
    )
    # Dorsal engine spine + rear jet exhausts
    base.add_box(-2.8, 2.8, 4.5, 6.8, -13.5, 3.5, uv_side=UV_METAL, uv_top=UV_TEAM)
    for sx in (-2.4, 2.4):
        base.add_prism(8, 2.1, 1.6, -17.5, -13.5, center=(sx, 0.8, 0.0), uv_side=UV_METAL, uv_cap=UV_GLOW, axis="z")
    # Twin tail booms & vertical stabilizers
    for sx in (-1.0, 1.0):
        bx0, bx1 = (4.2, 6.8) if sx > 0 else (-6.8, -4.2)
        base.add_tapered_box(
            bx0, bx1, -17.5, -10.0, 0.5,
            bx0, bx1, -19.5, -13.5, 10.5,
            uv_side=UV_ARMOR, uv_top=UV_TEAM, uv_front=UV_TEAM,
        )

    def make_wing(name: str, side: float) -> PieceMesh:
        w = PieceMesh(name, (0.0, 0.0, 0.0))
        # Swept structural wing spar connecting fuselage (|x|=4.5) to ducted nacelle (|x|=12.5)
        x_in = 4.5 * side
        x_mid = 12.8 * side
        xmin, xmax = min(x_in, x_mid), max(x_in, x_mid)
        w.add_tapered_box(
            xmin, xmax, -3.5, 7.5, -0.5,
            xmin, xmax, -1.5, 6.5, 3.0,
            uv_side=UV_ARMOR, uv_top=UV_TEAM, uv_front=UV_ARMOR,
        )
        # Ducted thruster shroud centered at (17 * side, 2, 2)
        w.add_ring(
            12, major_r=5.2, minor_rx=1.6, minor_ry=3.4,
            center=(17.0 * side, 2.0, 2.0),
            uv_outer=UV_ARMOR, uv_inner=UV_METAL, uv_cap=UV_TEAM,
        )
        # Outer wingtip stabilizer finlet
        tip_x0 = 21.8 * side
        tip_x1 = 23.6 * side
        txmin, txmax = min(tip_x0, tip_x1), max(tip_x0, tip_x1)
        w.add_tapered_box(
            txmin, txmax, -1.5, 5.5, 0.5,
            txmin, txmax, -3.0, 3.5, 6.2,
            uv_side=UV_TEAM, uv_top=UV_TEAM, uv_front=UV_ARMOR,
        )

        # Spinning turbine rotor inside ducted ring
        r_name = "rotorl" if side < 0 else "rotorr"
        rotor = PieceMesh(r_name, (17.0 * side, 2.0, 2.0))
        rotor.add_prism(8, 1.4, 1.1, -1.3, 1.5, uv_side=UV_METAL, uv_cap=UV_GLOW)
        rotor.add_ring(10, major_r=3.9, minor_rx=0.65, minor_ry=0.9, uv_outer=UV_GLOW, uv_inner=UV_GLOW, uv_cap=UV_GLOW)
        for bk in range(4):
            ang = math.radians(45 + 90 * bk)
            tf = lambda p, a=ang: _rot_y(p, a)
            rotor.add_box(-0.55, 0.55, -0.45, 0.45, 1.0, 3.9, uv_side=UV_METAL, uv_top=UV_TEAM, transform=tf)
        w.children = [rotor]
        return w

    wingl = make_wing("wingl", -1.0)
    wingr = make_wing("wingr", 1.0)

    # Chin weapon pod + twin autocannon barrels + flare1/flare2
    turret = PieceMesh("turret", (0.0, -3.0, 10.0))
    turret.add_tapered_box(
        -4.2, 4.2, -4.5, 5.5, -3.2,
        -3.6, 3.6, -3.5, 4.5, 1.2,
        uv_side=UV_ARMOR, uv_top=UV_METAL, uv_front=UV_TEAM,
    )
    for bx in (-3.0, 3.0):
        turret.add_prism(8, 0.95, 0.75, 4.5, 10.0, center=(bx, 0.0, 0.0), uv_side=UV_METAL, uv_cap=UV_GLOW, axis="z")
    flare1 = PieceMesh("flare1", (-3.0, 0.0, 10.0))
    flare2 = PieceMesh("flare2", (3.0, 0.0, 10.0))
    turret.children = [flare1, flare2]

    base.children = [wingl, wingr, turret]
    return base, 28.0, 22.0, (0.0, 2.0, 0.0)


# ---------------------------------------------------------------------------
# Procedural Texture Atlas Generator (512x512 RGBA tex1 & tex2)
# ---------------------------------------------------------------------------

def generate_unit_textures(
    unit_id: str,
    armor_rgb: Tuple[int, int, int],
    trim_rgb: Tuple[int, int, int],
    glow_rgb: Tuple[int, int, int],
    metal_rgb: Tuple[int, int, int],
) -> Tuple[Path, Path]:
    """Generate 512x512 RGBA tex1 (diffuse + teamcolor alpha) and tex2 (glow + specular, A=255)."""
    tex1 = Image.new("RGBA", (512, 512), (0, 0, 0, 0))
    tex2 = Image.new("RGBA", (512, 512), (0, 120, 0, 255))
    d1 = ImageDraw.Draw(tex1)
    d2 = ImageDraw.Draw(tex2)

    # --- Quadrant 0: [0..256, 0..256] Main dark armor plating (Alpha=0 diffuse) ---
    d1.rectangle([0, 0, 255, 255], fill=(*armor_rgb, 0))
    d2.rectangle([0, 0, 255, 255], fill=(0, 115, 0, 255))
    hi = tuple(min(255, c + 24) for c in armor_rgb)
    lo = tuple(max(0, c - 18) for c in armor_rgb)
    # Crisp armor panel grid & beveled seams
    for x0, y0, x1, y1 in [(12, 12, 122, 122), (132, 12, 243, 122), (12, 132, 243, 243)]:
        d1.rectangle([x0, y0, x1, y1], fill=(*armor_rgb, 0), outline=(*lo, 0), width=3)
        d1.line([(x0 + 3, y0 + 3), (x1 - 3, y0 + 3)], fill=(*hi, 0), width=2)
        d1.line([(x0 + 3, y0 + 3), (x0 + 3, y1 - 3)], fill=(*hi, 0), width=2)
        d2.rectangle([x0, y0, x1, y1], outline=(0, 85, 0, 255), width=3)
        # Rivets in corners
        for rx, ry in [(x0 + 9, y0 + 9), (x1 - 9, y0 + 9), (x0 + 9, y1 - 9), (x1 - 9, y1 - 9)]:
            d1.ellipse([rx - 2, ry - 2, rx + 2, ry + 2], fill=(*hi, 0))
            d2.ellipse([rx - 2, ry - 2, rx + 2, ry + 2], fill=(0, 195, 0, 255))
    # Subtle accent pinstripe + cooling vents
    d1.rectangle([28, 152, 110, 162], fill=(*trim_rgb, 0))
    d2.rectangle([28, 152, 110, 162], fill=(150, 180, 0, 255))
    for vy in range(178, 226, 10):
        d1.rectangle([28, vy, 98, vy + 4], fill=(*lo, 0))
        d2.rectangle([28, vy, 98, vy + 4], fill=(0, 175, 0, 255))

    # --- Quadrant 1: [256..512, 0..256] Teamcolor accent panels (Alpha=205..255) ---
    d1.rectangle([256, 0, 511, 255], fill=(*armor_rgb, 0))
    d2.rectangle([256, 0, 511, 255], fill=(0, 130, 0, 255))
    # Recessed bright neutral-silver plate with high teamcolor alpha so player color pops cleanly
    d1.rectangle([268, 12, 499, 243], fill=(215, 220, 228, 235), outline=(*lo, 0), width=4)
    d2.rectangle([268, 12, 499, 243], fill=(0, 155, 0, 255), outline=(0, 90, 0, 255), width=4)
    # Diagonal racing stripe / chevron inside teamcolor panel
    d1.polygon([(285, 220), (335, 220), (435, 34), (385, 34)], fill=(240, 244, 248, 255))
    d1.rectangle([280, 34, 488, 52], fill=(*trim_rgb, 195))
    d2.rectangle([280, 34, 488, 52], fill=(0, 200, 0, 255))

    # --- Quadrant 2: [0..256, 256..512] Glowing energy crystal / coil / thruster ---
    dark_glow = tuple(max(15, c // 3) for c in glow_rgb)
    mid_glow = tuple(min(255, int(c * 0.85)) for c in glow_rgb)
    hot_glow = tuple(min(255, int(c * 0.55 + 115)) for c in glow_rgb)
    d1.rectangle([0, 256, 255, 511], fill=(*mid_glow, 0))
    d2.rectangle([0, 256, 255, 511], fill=(235, 165, 0, 255))
    # Faceted crystal / energy coil bands
    for band_y in range(264, 504, 24):
        d1.rectangle([8, band_y, 247, band_y + 12], fill=(*hot_glow, 0))
        d1.rectangle([8, band_y + 12, 247, band_y + 18], fill=(*dark_glow, 0))
        d2.rectangle([8, band_y, 247, band_y + 12], fill=(255, 185, 0, 255))
        d2.rectangle([8, band_y + 12, 247, band_y + 18], fill=(210, 140, 0, 255))
    d1.polygon([(128, 272), (236, 384), (128, 496), (20, 384)], outline=(255, 255, 255, 0), width=4)

    # --- Quadrant 3: [256..512, 256..512] Brushed gunmetal / barrels / treads ---
    m_hi = tuple(min(255, c + 30) for c in metal_rgb)
    m_lo = tuple(max(0, c - 26) for c in metal_rgb)
    d1.rectangle([256, 256, 511, 511], fill=(*metal_rgb, 0))
    d2.rectangle([256, 256, 511, 511], fill=(0, 215, 0, 255))
    for y in range(260, 508, 14):
        d1.rectangle([262, y, 505, y + 6], fill=(*m_hi, 0))
        d1.rectangle([262, y + 6, 505, y + 10], fill=(*m_lo, 0))
        d2.rectangle([262, y, 505, y + 6], fill=(0, 230, 0, 255))
        d2.rectangle([262, y + 6, 505, y + 10], fill=(0, 185, 0, 255))
    # Machined barrel collar rings
    for x in (310, 384, 458):
        d1.line([(x, 260), (x, 506)], fill=(*m_lo, 0), width=4)
        d2.line([(x, 260), (x, 506)], fill=(0, 165, 0, 255), width=4)

    # Subtle micro-noise texture variation on armor & gunmetal (preserving tex2 A=255, B=0)
    rng = np.random.default_rng(abs(hash(unit_id)) % (2**31))
    arr1 = np.array(tex1, dtype=np.int16)
    noise = rng.integers(-5, 6, size=(512, 512, 1), dtype=np.int16)
    arr1[:, :, :3] = np.clip(arr1[:, :, :3] + noise, 0, 255)
    tex1 = Image.fromarray(arr1.astype(np.uint8), "RGBA")

    arr2 = np.array(tex2, dtype=np.uint8)
    arr2[:, :, 2] = 0
    arr2[:, :, 3] = 255
    tex2 = Image.fromarray(arr2, "RGBA")

    unit_dir = UNITS_ROOT / unit_id
    p1 = unit_dir / "unittextures" / f"{unit_id}_1.png"
    p2 = unit_dir / "unittextures" / f"{unit_id}_2.png"
    p1.parent.mkdir(parents=True, exist_ok=True)
    tex1.save(p1, "PNG")
    tex2.save(p2, "PNG")
    return p1, p2


# ---------------------------------------------------------------------------
# 128x128 BGRA DDS Build Icon Renderer (3/4 Model Projection + Tactical UI)
# ---------------------------------------------------------------------------

def _collect_world_tris(
    piece: PieceMesh,
    parent_offset: Vec3 = (0.0, 0.0, 0.0),
) -> List[Tuple[Vec3, Vec3, Vec3, Vec3, Tuple[float, float]]]:
    """Flatten PieceMesh hierarchy into world-space triangles with normal and UV center."""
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
        uc = (v0[6] + v1[6] + v2[6]) / 3.0
        vc = (v0[7] + v1[7] + v2[7]) / 3.0
        tris.append((p0, p1, p2, n, (uc, vc)))
    for c in piece.children:
        tris.extend(_collect_world_tris(c, (ox, oy, oz)))
    return tris


def render_build_icon_dds(
    unit_id: str,
    root: PieceMesh,
    accent_rgb: Tuple[int, int, int],
    tex1_path: Path,
    tex2_path: Path,
) -> Path:
    """Render a crisp 128x128 uncompressed BGRA .dds build icon from the 3D model."""
    w, h = 128, 128
    # Dark tactical gradient background
    yy, xx = np.mgrid[0:h, 0:w]
    dist_center = np.sqrt(((xx - 64.0) / 64.0) ** 2 + ((yy - 64.0) / 64.0) ** 2)
    bg = np.zeros((h, w, 4), dtype=np.uint8)
    bg[:, :, 0] = np.clip(14 + (1.0 - dist_center * 0.7) * 18, 8, 42).astype(np.uint8)
    bg[:, :, 1] = np.clip(20 + (1.0 - dist_center * 0.7) * 26, 12, 56).astype(np.uint8)
    bg[:, :, 2] = np.clip(30 + (1.0 - dist_center * 0.7) * 34, 18, 72).astype(np.uint8)
    bg[:, :, 3] = 255
    img = Image.fromarray(bg, "RGBA")
    draw_bg = ImageDraw.Draw(img)
    # Subtle tactical grid lines
    for g in range(16, 128, 24):
        draw_bg.line([(g, 4), (g, 123)], fill=(38, 52, 68, 255), width=1)
        draw_bg.line([(4, g), (123, g)], fill=(38, 52, 68, 255), width=1)

    # Render 3/4 isometric view of the actual 3D model at 2x SSAA
    scale = 2
    rw, rh = w * scale, h * scale
    tris = _collect_world_tris(root)
    yaw = math.radians(-36.0)
    pitch = math.radians(26.0)

    def proj(p: Vec3) -> Vec3:
        p1 = _rot_y(p, yaw)
        p2 = _rot_x(p1, pitch)
        return p2

    proj_tris = []
    xs, ys = [], []
    for p0, p1, p2, n, uv in tris:
        q0, q1, q2 = proj(p0), proj(p1), proj(p2)
        qn = proj(n)
        # Backface cull in view space (+Z toward viewer after rot_x/y? Let's check cross in screen XY)
        cross_z = (q1[0] - q0[0]) * (q2[1] - q0[1]) - (q1[1] - q0[1]) * (q2[0] - q0[0])
        if cross_z <= 0:
            continue
        proj_tris.append((q0, q1, q2, qn, uv))
        xs.extend((q0[0], q1[0], q2[0]))
        ys.extend((q0[1], q1[1], q2[1]))

    min_x, max_x = min(xs), max(xs)
    min_y, max_y = min(ys), max(ys)
    span = max(max_x - min_x, max_y - min_y, 1.0)
    fit = (rw * 0.72) / span
    cx = 0.5 * (min_x + max_x)
    cy = 0.5 * (min_y + max_y)

    # Painter's algorithm sorted back-to-front by average Z
    proj_tris.sort(key=lambda t: (t[0][2] + t[1][2] + t[2][2]) / 3.0)

    t1_arr = np.array(Image.open(tex1_path).convert("RGBA"))
    t2_arr = np.array(Image.open(tex2_path).convert("RGBA"))
    light_dir = _v_norm((0.45, 0.75, 0.55))

    fg = Image.new("RGBA", (rw, rh), (0, 0, 0, 0))
    dfg = ImageDraw.Draw(fg)
    glow_layer = Image.new("RGBA", (rw, rh), (0, 0, 0, 0))
    dglow = ImageDraw.Draw(glow_layer)

    for q0, q1, q2, qn, (uc, vc) in proj_tris:
        tx = min(511, max(0, int(uc * 511)))
        ty = min(511, max(0, int(vc * 511)))
        base_col = t1_arr[ty, tx]
        alpha_team = base_col[3] / 255.0
        # Blend bright tactical cyan/accent as mock player teamcolor for crisp icon contrast
        r = base_col[0] * (1.0 - alpha_team) + accent_rgb[0] * alpha_team
        g = base_col[1] * (1.0 - alpha_team) + accent_rgb[1] * alpha_team
        b = base_col[2] * (1.0 - alpha_team) + accent_rgb[2] * alpha_team
        self_illum = t2_arr[ty, tx, 0] / 255.0
        ndotl = max(0.28, _v_dot(_v_norm(qn), light_dir) * 0.85 + 0.35)
        shade = min(1.35, ndotl + self_illum * 0.65)
        col = (
            int(min(255, r * shade)),
            int(min(255, g * shade)),
            int(min(255, b * shade)),
            255,
        )
        pts = [
            (rw * 0.5 + (q[0] - cx) * fit, rh * 0.52 - (q[1] - cy) * fit)
            for q in (q0, q1, q2)
        ]
        dfg.polygon(pts, fill=col, outline=(int(col[0] * 0.72), int(col[1] * 0.72), int(col[2] * 0.72), 255))
        if self_illum > 0.6:
            dglow.polygon(pts, fill=(*accent_rgb, 110))

    glow_blur = glow_layer.filter(ImageFilter.GaussianBlur(radius=6))
    fg_small = fg.resize((w, h), Image.Resampling.LANCZOS)
    glow_small = glow_blur.resize((w, h), Image.Resampling.LANCZOS)

    img = Image.alpha_composite(img, glow_small)
    img = Image.alpha_composite(img, fg_small)

    # Crisp tactical frame + glowing accent border + subtle CUSTOM corner chevron
    d = ImageDraw.Draw(img)
    d.rectangle([1, 1, 126, 126], outline=(*accent_rgb, 210), width=2)
    d.rectangle([3, 3, 124, 124], outline=(18, 26, 36, 200), width=1)
    # Top-left tactical CUSTOM chevron badge
    d.polygon([(2, 2), (56, 2), (46, 16), (2, 16)], fill=(*accent_rgb, 235))
    d.text((6, 3), "CUSTOM", fill=(10, 14, 20, 255))

    # Write 128-byte uncompressed BGRA DDS header + 128x128 BGRA pixels
    arr = np.array(img, dtype=np.uint8)
    bgra = arr[:, :, [2, 1, 0, 3]].tobytes()
    header = struct.pack(
        "<4s7I11I8I5I",
        b"DDS ",
        124,        # dwSize
        0x1007,     # dwFlags: CAPS | HEIGHT | WIDTH | PIXELFORMAT
        128,        # dwHeight
        128,        # dwWidth
        128 * 4,    # dwPitchOrLinearSize
        0,          # dwDepth
        0,          # dwMipMapCount
        *([0] * 11),
        32,         # ddspf.dwSize
        0x41,       # ddspf.dwFlags: RGB | ALPHAPIXELS
        0,          # ddspf.dwFourCC
        32,         # ddspf.dwRGBBitCount
        0x00FF0000, # dwRBitMask
        0x0000FF00, # dwGBitMask
        0x000000FF, # dwBBitMask
        0xFF000000, # dwABitMask
        0x1000,     # dwCaps: TEXTURE
        0, 0, 0, 0,
    )
    assert len(header) == 128
    out_path = UNITS_ROOT / unit_id / "unitpics" / f"{unit_id}.dds"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_bytes(header + bgra)
    return out_path


# ---------------------------------------------------------------------------
# UnitDefs, LUS Scripts, i18n JSON, Gadget, and pack.json
# ---------------------------------------------------------------------------

UNITDEF_FILES: Dict[str, str] = {
    "zzz_test_arc_spire": """return {
\tzzz_test_arc_spire = {
\t\tactivatewhenbuilt = true,
\t\tbuildangle = 4096,
\t\tbuildpic = "zzz_test_arc_spire.dds",
\t\tbuildtime = 3600,
\t\tcanrepeat = false,
\t\tcollisionvolumeoffsets = "0 27 0",
\t\tcollisionvolumescales = "42 54 42",
\t\tcollisionvolumetype = "CylY",
\t\tenergycost = 1200,
\t\tenergystorage = 400,
\t\tenergyupkeep = -120,
\t\texplodeas = "mediumBuildingexplosiongeneric",
\t\tfootprintx = 3,
\t\tfootprintz = 3,
\t\thealth = 1500,
\t\tmaxacc = 0,
\t\tmaxdec = 0,
\t\tmaxslope = 15,
\t\tmaxwaterdepth = 0,
\t\tmetalcost = 260,
\t\tobjectname = "zzz_test_arc_spire.s3o",
\t\tonoffable = true,
\t\tscript = "zzz_test_arc_spire.lua",
\t\tseismicsignature = 0,
\t\tselfdestructas = "mediumBuildingExplosionGenericSelfd",
\t\tsightdistance = 320,
\t\tyardmap = "ooo ooo ooo",
\t\tcustomparams = {
\t\t\tmodel_author = "Within Reason Custom Pack",
\t\t\ttechlevel = 1,
\t\t\tunitgroup = "energy",
\t\t},
\t\tsounds = {
\t\t\tcanceldestruct = "cancel2",
\t\t\tunderattack = "warning1",
\t\t\tcount = {
\t\t\t\t[1] = "count6",
\t\t\t\t[2] = "count5",
\t\t\t\t[3] = "count4",
\t\t\t\t[4] = "count3",
\t\t\t\t[5] = "count2",
\t\t\t\t[6] = "count1",
\t\t\t},
\t\t\tselect = {
\t\t\t\t[1] = "solar1",
\t\t\t},
\t\t},
\t},
}
""",
    "zzz_test_rail_bastion": """return {
\tzzz_test_rail_bastion = {
\t\tbuildangle = 32768,
\t\tbuildpic = "zzz_test_rail_bastion.dds",
\t\tbuildtime = 6000,
\t\tcanrepeat = false,
\t\tcollisionvolumeoffsets = "0 15 0",
\t\tcollisionvolumescales = "42 32 42",
\t\tcollisionvolumetype = "CylY",
\t\tenergycost = 4200,
\t\texplodeas = "mediumBuildingexplosiongeneric",
\t\tfootprintx = 3,
\t\tfootprintz = 3,
\t\thealth = 2800,
\t\tmaxacc = 0,
\t\tmaxdec = 0,
\t\tmaxslope = 15,
\t\tmaxwaterdepth = 0,
\t\tmetalcost = 420,
\t\tnochasecategory = "VTOL",
\t\tobjectname = "zzz_test_rail_bastion.s3o",
\t\tscript = "zzz_test_rail_bastion.lua",
\t\tseismicsignature = 0,
\t\tselfdestructas = "mediumBuildingExplosionGenericSelfd",
\t\tsightdistance = 680,
\t\tyardmap = "ooo ooo ooo",
\t\tcustomparams = {
\t\t\tmodel_author = "Within Reason Custom Pack",
\t\t\ttechlevel = 1,
\t\t\tunitgroup = "weapon",
\t\t},
\t\tsounds = {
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
\t\t\t\t[1] = "servmed2",
\t\t\t},
\t\t\tselect = {
\t\t\t\t[1] = "servmed2",
\t\t\t},
\t\t},
\t\tweapondefs = {
\t\t\trail_cannon = {
\t\t\t\tareaofeffect = 32,
\t\t\t\tavoidfeature = false,
\t\t\t\tcorethickness = 0.35,
\t\t\t\tcraterareaofeffect = 0,
\t\t\t\tcraterboost = 0,
\t\t\t\tcratermult = 0,
\t\t\t\tduration = 0.08,
\t\t\t\tedgeeffectiveness = 0.25,
\t\t\t\texplosiongenerator = "custom:laserhit-medium-blue",
\t\t\t\timpulsefactor = 0.25,
\t\t\t\tlaserflaresize = 8,
\t\t\t\tname = "Twin Rail Accelerator",
\t\t\t\tnoselfdamage = true,
\t\t\t\trange = 640,
\t\t\t\treloadtime = 1.25,
\t\t\t\trgbcolor = "0.2 0.95 1.0",
\t\t\t\tsoundhitwet = "sizzle",
\t\t\t\tsoundstart = "lasrhvy2",
\t\t\t\tthickness = 4.5,
\t\t\t\ttolerance = 10000,
\t\t\t\tturret = true,
\t\t\t\tweapontype = "LaserCannon",
\t\t\t\tweaponvelocity = 1400,
\t\t\t\tdamage = {
\t\t\t\t\tdefault = 240,
\t\t\t\t\tsubs = 5,
\t\t\t\t},
\t\t\t},
\t\t},
\t\tweapons = {
\t\t\t[1] = {
\t\t\t\tbadtargetcategory = "VTOL",
\t\t\t\tdef = "RAIL_CANNON",
\t\t\t\tfastautoretargeting = true,
\t\t\t\tonlytargetcategory = "NOTSUB",
\t\t\t},
\t\t},
\t},
}
""",
    "zzz_test_prism_tank": """return {
\tzzz_test_prism_tank = {
\t\tbuildpic = "zzz_test_prism_tank.dds",
\t\tbuildtime = 4500,
\t\tcanmove = true,
\t\tcollisionvolumeoffsets = "0 11 0",
\t\tcollisionvolumescales = "38 22 42",
\t\tcollisionvolumetype = "Box",
\t\tenergycost = 2400,
\t\texplodeas = "mediumExplosionGeneric",
\t\tfootprintx = 3,
\t\tfootprintz = 3,
\t\thealth = 2200,
\t\tleavetracks = true,
\t\tmaxacc = 0.06,
\t\tmaxdec = 0.12,
\t\tmaxslope = 14,
\t\tmaxwaterdepth = 12,
\t\tmetalcost = 320,
\t\tmovementclass = "TANK3",
\t\tnochasecategory = "VTOL",
\t\tobjectname = "zzz_test_prism_tank.s3o",
\t\tscript = "zzz_test_prism_tank.lua",
\t\tseismicsignature = 0,
\t\tselfdestructas = "mediumExplosionGenericSelfd",
\t\tsightdistance = 480,
\t\tspeed = 74,
\t\ttrackoffset = 6,
\t\ttrackstrength = 6,
\t\ttracktype = "StdTank",
\t\ttrackwidth = 34,
\t\tturninplace = true,
\t\tturninplaceanglelimit = 90,
\t\tturninplacespeedlimit = 2.0,
\t\tturnrate = 400,
\t\tcustomparams = {
\t\t\tmodel_author = "Within Reason Custom Pack",
\t\t\ttechlevel = 1,
\t\t\tunitgroup = "weapon",
\t\t},
\t\tsounds = {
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
\t\t\t\t[1] = "tnkt1canok",
\t\t\t},
\t\t\tselect = {
\t\t\t\t[1] = "tnkt1cansel",
\t\t\t},
\t\t},
\t\tweapondefs = {
\t\t\tprismatic_lance = {
\t\t\t\tareaofeffect = 24,
\t\t\t\tavoidfeature = false,
\t\t\t\tbeamtime = 0.18,
\t\t\t\tcorethickness = 0.35,
\t\t\t\tcraterareaofeffect = 0,
\t\t\t\tcraterboost = 0,
\t\t\t\tcratermult = 0,
\t\t\t\tedgeeffectiveness = 0.2,
\t\t\t\texplosiongenerator = "custom:laserhit-medium-blue",
\t\t\t\timpulsefactor = 0,
\t\t\t\tlaserflaresize = 7,
\t\t\t\tname = "Prismatic Lance",
\t\t\t\tnoselfdamage = true,
\t\t\t\trange = 420,
\t\t\t\treloadtime = 1.5,
\t\t\t\trgbcolor = "0.1 0.95 1.0",
\t\t\t\tsoundhitdry = "",
\t\t\t\tsoundhitwet = "sizzle",
\t\t\t\tsoundstart = "lasrmas2",
\t\t\t\tthickness = 4.0,
\t\t\t\ttolerance = 10000,
\t\t\t\tturret = true,
\t\t\t\tweapontype = "BeamLaser",
\t\t\t\tweaponvelocity = 1000,
\t\t\t\tdamage = {
\t\t\t\t\tdefault = 185,
\t\t\t\t\tsubs = 5,
\t\t\t\t},
\t\t\t},
\t\t},
\t\tweapons = {
\t\t\t[1] = {
\t\t\t\tbadtargetcategory = "VTOL",
\t\t\t\tdef = "PRISMATIC_LANCE",
\t\t\t\tonlytargetcategory = "NOTSUB",
\t\t\t},
\t\t},
\t},
}
""",
    "zzz_test_sky_striker": """return {
\tzzz_test_sky_striker = {
\t\tblocking = false,
\t\tbuildpic = "zzz_test_sky_striker.dds",
\t\tbuildtime = 6800,
\t\tcanfly = true,
\t\tcanmove = true,
\t\tcollide = true,
\t\tcollisionvolumeoffsets = "0 2 0",
\t\tcollisionvolumescales = "42 18 40",
\t\tcollisionvolumetype = "Box",
\t\tcruisealtitude = 115,
\t\tenergycost = 6000,
\t\texplodeas = "mediumExplosionGeneric",
\t\tfootprintx = 3,
\t\tfootprintz = 3,
\t\thealth = 1800,
\t\thoverattack = true,
\t\tmaxacc = 0.25,
\t\tmaxdec = 0.25,
\t\tmaxslope = 10,
\t\tmaxwaterdepth = 0,
\t\tmetalcost = 440,
\t\tnochasecategory = "VTOL",
\t\tobjectname = "zzz_test_sky_striker.s3o",
\t\tscript = "zzz_test_sky_striker.lua",
\t\tseismicsignature = 0,
\t\tselfdestructas = "mediumExplosionGenericSelfd",
\t\tsightdistance = 540,
\t\tspeed = 155,
\t\tturninplaceanglelimit = 360,
\t\tturnrate = 750,
\t\tcustomparams = {
\t\t\tmodel_author = "Within Reason Custom Pack",
\t\t\ttechlevel = 1,
\t\t\tunitgroup = "weapon",
\t\t},
\t\tsounds = {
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
\t\t\t\t[1] = "vtolarmv",
\t\t\t},
\t\t\tselect = {
\t\t\t\t[1] = "vtolarac",
\t\t\t},
\t\t},
\t\tweapondefs = {
\t\t\ttwin_plasma_autocannon = {
\t\t\t\tareaofeffect = 24,
\t\t\t\tavoidfeature = false,
\t\t\t\tburst = 2,
\t\t\t\tburstrate = 0.1,
\t\t\t\tcorethickness = 0.3,
\t\t\t\tcraterareaofeffect = 0,
\t\t\t\tcraterboost = 0,
\t\t\t\tcratermult = 0,
\t\t\t\tduration = 0.05,
\t\t\t\tedgeeffectiveness = 0.3,
\t\t\t\texplosiongenerator = "custom:plasmahit-small",
\t\t\t\timpulsefactor = 0.123,
\t\t\t\tname = "Twin Plasma Autocannon",
\t\t\t\tnoselfdamage = true,
\t\t\t\trange = 450,
\t\t\t\treloadtime = 0.45,
\t\t\t\trgbcolor = "1.0 0.72 0.15",
\t\t\t\tsoundhitwet = "sizzle",
\t\t\t\tsoundstart = "lasrfir3",
\t\t\t\tthickness = 2.8,
\t\t\t\ttolerance = 8000,
\t\t\t\tturret = true,
\t\t\t\tweapontype = "LaserCannon",
\t\t\t\tweaponvelocity = 900,
\t\t\t\tdamage = {
\t\t\t\t\tdefault = 58,
\t\t\t\t\tsubs = 5,
\t\t\t\t},
\t\t\t},
\t\t},
\t\tweapons = {
\t\t\t[1] = {
\t\t\t\tbadtargetcategory = "VTOL",
\t\t\t\tdef = "TWIN_PLASMA_AUTOCANNON",
\t\t\t\tonlytargetcategory = "NOTSUB",
\t\t\t},
\t\t},
\t},
}
""",
}

LUS_FILES: Dict[str, str] = {
    "zzz_test_arc_spire": """local base = piece("base")
local ring1 = piece("ring1")
local ring2 = piece("ring2")
local core = piece("core")

local function BobCore()
\twhile true do
\t\tMove(core, y_axis, 2.5, 3.0)
\t\tWaitForMove(core, y_axis)
\t\tMove(core, y_axis, -2.5, 3.0)
\t\tWaitForMove(core, y_axis)
\tend
end

function script.Create()
\tSpin(ring1, y_axis, math.rad(45))
\tSpin(ring2, y_axis, math.rad(-65))
\tSpin(core, y_axis, math.rad(90))
\tStartThread(BobCore)
end

function script.Killed(recentDamage, maxHealth)
\tExplode(core, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\tExplode(ring1, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tExplode(ring2, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tExplode(base, SFX.SHATTER + SFX.NO_HEATCLOUD)
\treturn 0
end
""",
    "zzz_test_rail_bastion": """local base = piece("base")
local turret = piece("turret")
local sleeves = piece("sleeves")
local barrel1 = piece("barrel1")
local barrel2 = piece("barrel2")
local flare1 = piece("flare1")
local flare2 = piece("flare2")

local SIG_AIM = 2
local SIG_RESTORE = 4
local activeBarrel = 1

local function RestoreAfterDelay()
\tSignal(SIG_RESTORE)
\tSetSignalMask(SIG_RESTORE)
\tSleep(3500)
\tTurn(sleeves, x_axis, 0, math.rad(60))
end

local function RecoilBarrel(b)
\tMove(b, z_axis, -5, 45)
\tSleep(110)
\tMove(b, z_axis, 0, 14)
end

function script.Create()
end

function script.AimFromWeapon1()
\treturn turret
end

function script.QueryWeapon1()
\tif activeBarrel == 1 then
\t\treturn flare1
\telse
\t\treturn flare2
\tend
end

function script.AimWeapon1(heading, pitch)
\tSignal(SIG_AIM)
\tSetSignalMask(SIG_AIM)
\tTurn(turret, y_axis, heading, math.rad(180))
\tTurn(sleeves, x_axis, -pitch, math.rad(120))
\tWaitForTurn(turret, y_axis)
\tWaitForTurn(sleeves, x_axis)
\tStartThread(RestoreAfterDelay)
\treturn true
end

function script.FireWeapon1()
\tlocal b = (activeBarrel == 1) and barrel1 or barrel2
\tStartThread(RecoilBarrel, b)
\tactiveBarrel = 3 - activeBarrel
end

function script.Killed(recentDamage, maxHealth)
\tExplode(barrel1, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\tExplode(barrel2, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\tExplode(sleeves, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tExplode(turret, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\tExplode(base, SFX.SHATTER + SFX.NO_HEATCLOUD)
\treturn 0
end
""",
    "zzz_test_prism_tank": """local base = piece("base")
local turret = piece("turret")
local barrel = piece("barrel")
local flare = piece("flare")

local SIG_AIM = 2
local SIG_RESTORE = 4

local function RestoreAfterDelay()
\tSignal(SIG_RESTORE)
\tSetSignalMask(SIG_RESTORE)
\tSleep(3000)
\tTurn(turret, y_axis, 0, math.rad(90))
\tTurn(barrel, x_axis, 0, math.rad(60))
end

local function RecoilBarrel()
\tMove(barrel, z_axis, -3, 36)
\tSleep(100)
\tMove(barrel, z_axis, 0, 10)
end

function script.Create()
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
\tTurn(turret, y_axis, heading, math.rad(160))
\tTurn(barrel, x_axis, -pitch, math.rad(100))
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
\tExplode(base, SFX.SHATTER + SFX.NO_HEATCLOUD)
\treturn 0
end
""",
    "zzz_test_sky_striker": """local base = piece("base")
local wingl = piece("wingl")
local wingr = piece("wingr")
local rotorl = piece("rotorl")
local rotorr = piece("rotorr")
local turret = piece("turret")
local flare1 = piece("flare1")
local flare2 = piece("flare2")

local SIG_AIM = 2
local SIG_RESTORE = 4
local activeGun = 1

local function RestoreAfterDelay()
\tSignal(SIG_RESTORE)
\tSetSignalMask(SIG_RESTORE)
\tSleep(2500)
\tTurn(turret, y_axis, 0, math.rad(180))
\tTurn(turret, x_axis, 0, math.rad(120))
end

function script.Create()
\tSpin(rotorl, y_axis, math.rad(720))
\tSpin(rotorr, y_axis, math.rad(-720))
end

function script.AimFromWeapon1()
\treturn turret
end

function script.QueryWeapon1()
\tif activeGun == 1 then
\t\treturn flare1
\telse
\t\treturn flare2
\tend
end

function script.AimWeapon1(heading, pitch)
\tSignal(SIG_AIM)
\tSetSignalMask(SIG_AIM)
\tTurn(turret, y_axis, heading, math.rad(360))
\tTurn(turret, x_axis, -pitch, math.rad(240))
\tWaitForTurn(turret, y_axis)
\tWaitForTurn(turret, x_axis)
\tStartThread(RestoreAfterDelay)
\treturn true
end

function script.Shot1()
\tactiveGun = 3 - activeGun
end

function script.Killed(recentDamage, maxHealth)
\tExplode(rotorl, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\tExplode(rotorr, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\tExplode(wingl, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tExplode(wingr, SFX.SHATTER + SFX.NO_HEATCLOUD)
\tExplode(turret, SFX.EXPLODE + SFX.NO_HEATCLOUD)
\tExplode(base, SFX.SHATTER + SFX.NO_HEATCLOUD)
\treturn 0
end
""",
}

UNIT_MANIFESTS: Dict[str, dict] = {
    "zzz_test_arc_spire": {
        "id": "zzz_test_arc_spire",
        "name": "Arc Spire",
        "kind": "building",
        "category": "economy",
        "description": "Custom Energy Pylon (+120 E/s)",
        "author": "Within Reason",
        "modes": ["standard", "moba"],
        "tags": ["energy", "pylon", "economy"],
        "builders": {
            "commander": ["armcom", "corcom", "legcom"],
            "t1": ["armck", "corck", "legck", "armcv", "corcv", "legcv", "armca", "corca", "legca"],
            "t2": ["armack", "corack", "legack", "armacv", "coracv", "legacv"],
        },
        "options": [
            {
                "key": "commander_buildable",
                "type": "bool",
                "label": "Commander can build directly",
                "default": True,
                "effect": {"kind": "builder_group", "group": "commander"},
            },
            {
                "key": "constructor_tier",
                "type": "list",
                "label": "Constructor tier",
                "default": "both",
                "items": [
                    {"key": "t1", "name": "T1 Constructors", "builderGroups": ["t1"]},
                    {"key": "t2", "name": "T2 Constructors", "builderGroups": ["t2"]},
                    {"key": "both", "name": "T1 & T2 Constructors", "builderGroups": ["t1", "t2"]},
                    {"key": "none", "name": "Commander only", "builderGroups": []},
                ],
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
                "key": "energy_mult",
                "type": "number",
                "label": "Energy output multiplier",
                "min": 0.25,
                "max": 4.0,
                "step": 0.05,
                "default": 1.0,
                "effect": {"kind": "unitdef_scale", "fields": ["energymake"]},
            },
        ],
    },
    "zzz_test_rail_bastion": {
        "id": "zzz_test_rail_bastion",
        "name": "Railgun Bastion",
        "kind": "building",
        "category": "defense",
        "description": "Custom Twin-Rail Heavy Defense Turret",
        "author": "Within Reason",
        "modes": ["standard"],
        "tags": ["turret", "railgun", "defense"],
        "builders": {
            "commander": ["armcom", "corcom", "legcom"],
            "t1": ["armck", "corck", "legck", "armcv", "corcv", "legcv", "armca", "corca", "legca"],
            "t2": ["armack", "corack", "legack", "armacv", "coracv", "legacv"],
        },
        "options": [
            {
                "key": "commander_buildable",
                "type": "bool",
                "label": "Commander can build directly",
                "default": True,
                "effect": {"kind": "builder_group", "group": "commander"},
            },
            {
                "key": "constructor_tier",
                "type": "list",
                "label": "Constructor tier",
                "default": "both",
                "items": [
                    {"key": "t1", "name": "T1 Constructors", "builderGroups": ["t1"]},
                    {"key": "t2", "name": "T2 Constructors", "builderGroups": ["t2"]},
                    {"key": "both", "name": "T1 & T2 Constructors", "builderGroups": ["t1", "t2"]},
                    {"key": "none", "name": "Commander only", "builderGroups": []},
                ],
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
                "key": "damage_mult",
                "type": "number",
                "label": "Weapon damage multiplier",
                "min": 0.25,
                "max": 4.0,
                "step": 0.05,
                "default": 1.0,
                "effect": {"kind": "weapon_damage_scale"},
            },
        ],
    },
    "zzz_test_prism_tank": {
        "id": "zzz_test_prism_tank",
        "name": "Prism Vanguard",
        "kind": "unit",
        "category": "ground",
        "description": "Custom Prismatic Beam Assault Tank",
        "author": "Within Reason",
        "modes": ["standard"],
        "tags": ["tank", "laser", "beam"],
        "builders": {
            "commander": ["armcom", "corcom", "legcom"],
            "t1": ["armvp", "corvp", "legvp", "armlab", "corlab", "leglab"],
            "t2": ["armavp", "coravp", "legavp"],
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
                "key": "factory_tier",
                "type": "list",
                "label": "Factory tier",
                "default": "t1",
                "items": [
                    {"key": "t1", "name": "T1 Factories", "builderGroups": ["t1"]},
                    {"key": "t2", "name": "T2 Factories", "builderGroups": ["t2"]},
                    {"key": "both", "name": "T1 & T2 Factories", "builderGroups": ["t1", "t2"]},
                ],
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
                "key": "damage_mult",
                "type": "number",
                "label": "Weapon damage multiplier",
                "min": 0.25,
                "max": 4.0,
                "step": 0.05,
                "default": 1.0,
                "effect": {"kind": "weapon_damage_scale"},
            },
        ],
    },
    "zzz_test_sky_striker": {
        "id": "zzz_test_sky_striker",
        "name": "Sky Striker",
        "kind": "unit",
        "category": "air",
        "description": "Custom Twin-Turbine Plasma Gunship",
        "author": "Within Reason",
        "modes": ["standard"],
        "tags": ["gunship", "air", "plasma"],
        "builders": {
            "commander": ["armcom", "corcom", "legcom"],
            "t1": ["armap", "corap", "legap"],
            "t2": ["armaap", "coraap", "legaap"],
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
                "key": "factory_tier",
                "type": "list",
                "label": "Factory tier",
                "default": "t1",
                "items": [
                    {"key": "t1", "name": "T1 Air Plant", "builderGroups": ["t1"]},
                    {"key": "t2", "name": "T2 Air Plant", "builderGroups": ["t2"]},
                    {"key": "both", "name": "T1 & T2 Air Plants", "builderGroups": ["t1", "t2"]},
                ],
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
                "key": "damage_mult",
                "type": "number",
                "label": "Weapon damage multiplier",
                "min": 0.25,
                "max": 4.0,
                "step": 0.05,
                "default": 1.0,
                "effect": {"kind": "weapon_damage_scale"},
            },
        ],
    },
}


# ---------------------------------------------------------------------------
# Verification Suite
# ---------------------------------------------------------------------------

EXPECTED_SPECS = {
    "zzz_test_arc_spire": {
        "geom_pieces": {"base", "ring1", "ring2", "core"},
        "flare_pieces": set(),
        "accent": (30, 225, 255),
    },
    "zzz_test_rail_bastion": {
        "geom_pieces": {"base", "turret", "sleeves", "barrel1", "barrel2"},
        "flare_pieces": {"flare1", "flare2"},
        "accent": (45, 235, 255),
    },
    "zzz_test_prism_tank": {
        "geom_pieces": {"base", "turret", "barrel"},
        "flare_pieces": {"flare"},
        "accent": (25, 235, 240),
    },
    "zzz_test_sky_striker": {
        "geom_pieces": {"base", "wingl", "wingr", "rotorl", "rotorr", "turret"},
        "flare_pieces": {"flare1", "flare2"},
        "accent": (255, 185, 40),
    },
}


def verify_s3o(path: Path, unit_id: str) -> str:
    data = path.read_bytes()
    magic, ver, rad, h, mx, my, mz, root_off, col_off, t1_off, t2_off = struct.unpack_from("<12si5f4i", data, 0)
    assert magic == b"Spring unit\x00", f"{path}: bad magic {magic!r}"
    assert ver == 0, f"{path}: bad version {ver}"
    assert col_off == 0, f"{path}: expected col_off=0"
    assert rad > 0 and h > 0, f"{path}: non-positive radius/height ({rad}, {h})"

    def read_cstr(off: int) -> str:
        end = data.index(b"\x00", off)
        return data[off:end].decode("ascii")

    tex1 = read_cstr(t1_off)
    tex2 = read_cstr(t2_off)
    assert tex1 == f"{unit_id}_1.png", f"{path}: unexpected tex1 {tex1}"
    assert tex2 == f"{unit_id}_2.png", f"{path}: unexpected tex2 {tex2}"

    seen_pieces: Dict[str, Tuple[int, int]] = {}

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
        assert name == name.lower(), f"{path}: non-lowercase piece {name}"
        assert vtype == 0 and ptype == 0 and p_col == 0
        assert all(math.isfinite(x) for x in (xo, yo, zo))

        if num_verts > 0:
            assert idx_count > 0 and idx_count % 3 == 0
            verts = [struct.unpack_from("<8f", data, verts_off + i * 32) for i in range(num_verts)]
            indices = struct.unpack_from(f"<{idx_count}I", data, idx_off)
            for v in verts:
                assert all(math.isfinite(x) for x in v), f"{path}:{name}: non-finite vertex"
                nlen = math.sqrt(v[3] ** 2 + v[4] ** 2 + v[5] ** 2)
                assert abs(nlen - 1.0) < 1e-4, f"{path}:{name}: non-unit normal {nlen}"
                assert 0.0 <= v[6] <= 1.0 and 0.0 <= v[7] <= 1.0, f"{path}:{name}: UV out of [0,1]: {v[6:]}"
            for t in range(0, idx_count, 3):
                i0, i1, i2 = indices[t], indices[t + 1], indices[t + 2]
                p0, p1, p2 = verts[i0][:3], verts[i1][:3], verts[i2][:3]
                n0 = verts[i0][3:6]
                cross = _v_cross(_v_sub(p1, p0), _v_sub(p2, p0))
                assert _v_dot(cross, n0) > 0, f"{path}:{name}: inverted winding on tri {t//3}"
        else:
            assert idx_count == 0

        seen_pieces[name] = (num_verts, idx_count // 3)
        if num_children > 0:
            child_offs = struct.unpack_from(f"<{num_children}i", data, children_off)
            for co in child_offs:
                walk(co)

    walk(root_off)
    spec = EXPECTED_SPECS[unit_id]
    expected_all = spec["geom_pieces"] | spec["flare_pieces"]
    assert set(seen_pieces.keys()) == expected_all, f"{path}: piece mismatch {set(seen_pieces)} != {expected_all}"
    for gp in spec["geom_pieces"]:
        assert seen_pieces[gp][0] > 0 and seen_pieces[gp][1] > 0, f"{path}:{gp} empty geometry"
    for fp in spec["flare_pieces"]:
        assert seen_pieces[fp] == (0, 0), f"{path}:{fp} flare must have 0 verts/tris"

    total_v = sum(v for v, _ in seen_pieces.values())
    total_t = sum(t for _, t in seen_pieces.values())
    return f"s3o OK ({len(data)} B, {len(seen_pieces)} pieces, {total_v} verts, {total_t} tris, r={rad}, h={h})"


def verify_textures(unit_id: str) -> str:
    unit_dir = UNITS_ROOT / unit_id
    p1 = unit_dir / "unittextures" / f"{unit_id}_1.png"
    p2 = unit_dir / "unittextures" / f"{unit_id}_2.png"
    im1 = Image.open(p1)
    im2 = Image.open(p2)
    assert im1.mode == "RGBA" and im1.size == (512, 512), f"{p1}: {im1.mode} {im1.size}"
    assert im2.mode == "RGBA" and im2.size == (512, 512), f"{p2}: {im2.mode} {im2.size}"
    a1 = np.array(im1)
    a2 = np.array(im2)
    assert int(a1[:, :, 3].min()) == 0 and int(a1[:, :, 3].max()) >= 180, f"{p1}: teamcolor alpha range invalid"
    assert int(a2[:, :, 3].min()) == 255 and int(a2[:, :, 3].max()) == 255, f"{p2}: alpha must be 255 everywhere"
    assert int(a2[:, :, 2].max()) == 0, f"{p2}: blue channel must be 0"
    assert int(a2[:, :, 0].max()) >= 220, f"{p2}: missing self-illumination glow"
    assert int(a2[:, :, 1].max()) >= 200, f"{p2}: missing metallic specular"
    return f"png OK (tex1 A=[{a1[:,:,3].min()}..{a1[:,:,3].max()}], tex2 Rmax={a2[:,:,0].max()} Gmax={a2[:,:,1].max()} A=255)"


def verify_dds(unit_id: str) -> str:
    p = UNITS_ROOT / unit_id / "unitpics" / f"{unit_id}.dds"
    data = p.read_bytes()
    expected_len = 128 + 128 * 128 * 4
    assert len(data) == expected_len, f"{p}: length {len(data)} != {expected_len}"
    hdr = struct.unpack_from("<4s7I11I8I5I", data, 0)
    assert hdr[0] == b"DDS "
    assert hdr[1] == 124
    assert hdr[2] == 0x1007
    assert hdr[3] == 128 and hdr[4] == 128 and hdr[5] == 512
    assert hdr[19] == 32 and hdr[20] == 0x41 and hdr[22] == 32
    assert hdr[23:27] == (0x00FF0000, 0x0000FF00, 0x000000FF, 0xFF000000)
    assert hdr[27] == 0x1000
    return f"dds OK ({len(data)} B, 128x128 BGRA)"


def main() -> None:
    UNITS_ROOT.mkdir(parents=True, exist_ok=True)

    builders = {
        "zzz_test_arc_spire": (
            build_arc_spire,
            ((36, 44, 58), (20, 210, 240), (30, 240, 255), (84, 94, 108)),
            (30, 225, 255),
        ),
        "zzz_test_rail_bastion": (
            build_rail_bastion,
            ((42, 48, 60), (240, 190, 50), (35, 235, 255), (90, 98, 110)),
            (45, 235, 255),
        ),
        "zzz_test_prism_tank": (
            build_prism_tank,
            ((34, 46, 54), (25, 225, 215), (20, 245, 245), (78, 86, 94)),
            (25, 235, 240),
        ),
        "zzz_test_sky_striker": (
            build_sky_striker,
            ((38, 40, 52), (255, 180, 35), (255, 175, 30), (88, 92, 104)),
            (255, 185, 40),
        ),
    }

    generated_files: List[Path] = []
    for unit_id, (builder_fn, pal, icon_accent) in builders.items():
        unit_dir = UNITS_ROOT / unit_id
        unit_dir.mkdir(parents=True, exist_ok=True)

        manifest_path = unit_dir / "unit.json"
        manifest_path.write_text(
            json.dumps(UNIT_MANIFESTS[unit_id], indent=2) + "\n",
            encoding="utf-8",
        )

        unitdef_path = unit_dir / "units" / f"{unit_id}.lua"
        unitdef_path.parent.mkdir(parents=True, exist_ok=True)
        unitdef_path.write_text(UNITDEF_FILES[unit_id], encoding="utf-8")

        lus_path = unit_dir / "scripts" / f"{unit_id}.lua"
        lus_path.parent.mkdir(parents=True, exist_ok=True)
        lus_path.write_text(LUS_FILES[unit_id], encoding="utf-8")

        root, rad, h, mid = builder_fn()
        s3o_path = unit_dir / "objects3d" / f"{unit_id}.s3o"
        write_s3o(s3o_path, root, f"{unit_id}_1.png", f"{unit_id}_2.png", rad, h, mid)
        t1_path, t2_path = generate_unit_textures(unit_id, *pal)
        render_build_icon_dds(unit_id, root, icon_accent, t1_path, t2_path)

        json.loads(manifest_path.read_text(encoding="utf-8"))
        generated_files.extend(sorted(p for p in unit_dir.rglob("*") if p.is_file()))

    # Verify everything
    forbidden = ("legion", "scavengers", "raptors")
    for p in generated_files:
        rel = p.relative_to(UNITS_ROOT).as_posix().lower()
        assert p.name.lower() != "modinfo.lua", f"Forbidden modinfo.lua found: {p}"
        for bad in forbidden:
            assert bad not in rel, f"Forbidden substring {bad!r} in path: {rel}"

    print(f"Generated {len(generated_files)} files across {len(builders)} units under {UNITS_ROOT.relative_to(ROOT_DIR)}:")
    for p in generated_files:
        print(f"  - {p.relative_to(ROOT_DIR)} ({p.stat().st_size} B)")

    print("\nVerification:")
    for unit_id in EXPECTED_SPECS:
        s3o_msg = verify_s3o(UNITS_ROOT / unit_id / "objects3d" / f"{unit_id}.s3o", unit_id)
        tex_msg = verify_textures(unit_id)
        dds_msg = verify_dds(unit_id)
        print(f"  [{unit_id}] {s3o_msg} | {tex_msg} | {dds_msg}")

    print("\nALL CHECKS PASSED!")


if __name__ == "__main__":
    main()
