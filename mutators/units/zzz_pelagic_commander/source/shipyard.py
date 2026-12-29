"""Create lathed and chamfered diving equipment in Blender. +Z is the spindle."""

import bpy
import bmesh
import json
import math
from pathlib import Path

bpy.ops.wm.read_factory_settings(use_empty=True)
parts = {}


def lathe(name, stations, n=12, bevel=0.015):
    """Each profile station specifies its axial position, radius and alloy."""
    bm = bmesh.new()
    colors = list(dict.fromkeys(color for _, _, color in stations))
    prev = None
    edges = []
    for depth, r, color in stations:
        ring = [
            bm.verts.new(
                (r * math.cos(i * math.tau / n), r * math.sin(i * math.tau / n), depth)
            )
            for i in range(n)
        ]
        if prev:
            for i in range(n):
                face = bm.faces.new((prev[i - 1], prev[i], ring[i], ring[i - 1]))
                face.material_index = colors.index(color)
                if color == "brass":
                    edges.append(bm.edges.get((ring[i], ring[i - 1])))
        else:
            bm.faces.new(ring[::-1])
        prev = ring
    bm.faces.new(ring).material_index = colors.index(color)
    if bevel:
        bmesh.ops.bevel(
            bm,
            geom=edges,
            offset=bevel,
            segments=1,
            affect="EDGES",
            clamp_overlap=True,
            material=colors.index("tan"),
        )
    bmesh.ops.triangulate(bm, faces=list(bm.faces))
    bm.normal_update()
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    parts[name] = [
        (colors[p.material_index], [tuple(mesh.vertices[i].co) for i in p.vertices])
        for p in mesh.polygons
    ]


lathe(
    "lamp",
    [
        (-1, 0.65, "iron"),
        (-0.48, 0.97, "iron"),
        (-0.1, 1, "brass"),
        (0.06, 0.94, "tan"),
        (0.07, 0.81, "olive"),
        (-0.04, 0.71, "glass"),
        (0.03, 0.55, "lamp"),
        (0.09, 0.33, "hair"),
    ],
)
lathe(
    "visor",
    [
        (-1, 0.8, "iron"),
        (-0.38, 0.91, "team"),
        (-0.27, 1, "brass"),
        (-0.1, 0.99, "tan"),
        (0.02, 0.84, "olive"),
        (0.13, 0.75, "glass"),
        (0.21, 0.63, "lamp"),
        (0.28, 0.50, "glass"),
        (0.31, 0.34, "lamp"),
    ],
    16,
)
lathe(
    "bore",
    [
        (0, 0.81, "black"),
        (0.14, 0.95, "sand"),
        (0.22, 0.95, "brass"),
        (0.34, 0.62, "iron"),
        (0.60, 0.61, "steel"),
        (0.66, 0.77, "brass"),
        (0.7, 0.77, "lamp"),
        (0.74, 0.77, "tan"),
        (0.8, 0.73, "sand"),
        (0.92, 0.79, "brass"),
        (1, 0.74, "tan"),
        (1, 0.52, "iron"),
        (0.92, 0.5, "black"),
        (0.9, 0.5, "lamp"),
    ],
    10,
)
lathe(
    "tank",
    [
        (-1, 0.35, "iron"),
        (-0.9, 0.85, "sand"),
        (-0.76, 1, "brass"),
        (-0.61, 1, "tan"),
        (-0.57, 0.96, "iron"),
        (0.53, 0.96, "team"),
        (0.57, 1, "iron"),
        (0.69, 1, "brass"),
        (0.8, 0.86, "tan"),
        (0.91, 0.69, "sand"),
        (1, 0.33, "iron"),
    ],
    10,
)
lathe(
    "pump",
    [
        (-1, 0.58, "iron"),
        (-0.8, 0.97, "brass"),
        (-0.7, 0.97, "tan"),
        (-0.6, 0.82, "iron"),
        (0.45, 0.82, "sand"),
        (0.55, 1, "brass"),
        (0.81, 1, "olive"),
        (0.99, 0.88, "tan"),
        (1, 0.69, "iron"),
        (0.78, 0.51, "lamp"),
        (0.6, 0.31, "black"),
    ],
    10,
)
Path(__file__).with_name(".components.json").write_text(json.dumps(parts))
