"""Blender mesh pass. Chamfer large hard edges and bake occlusion into atlas UVs."""
import json
import math
from pathlib import Path
import sys

import bmesh
from mathutils import Vector
from mathutils.bvhtree import BVHTree


def shell(triangles):
    bm = bmesh.new()
    vertices = {}
    for material, *points in triangles:
        verts = []
        for point in points:
            key = tuple(point)
            if key not in vertices:
                vertices[key] = bm.verts.new(point)
            verts.append(vertices[key])
        if len(set(verts)) != 3:
            continue
        if bm.faces.get(verts):
            # Coincident faces of closed solids and double-sided pennants
            # must not become one non-manifold face.
            verts = [bm.verts.new(v.co) for v in verts]
        bm.faces.new(verts).material_index = material
    bm.normal_update()
    # Rejoin the triangulated panels so a rectangular armor plate takes one
    # texture tile. Leave non-planar, material and open boundaries intact.
    edges = [e for e in bm.edges if e.is_contiguous and e.calc_face_angle(1) < .001
             and e.link_faces[0].material_index == e.link_faces[1].material_index]
    if edges:
        bmesh.ops.dissolve_edges(bm, edges=edges, use_verts=False)
    bm.normal_update()
    return bm


def bevel(bm, highlight, width):
    # Preserve slender cables, lights and vents. Avoid beveling joints of
    # overlapping solids where more than two faces meet along an edge.
    edges = [e for e in bm.edges if e.is_contiguous and e.is_convex
             and e.calc_length() > width*8 and .75 < e.calc_face_angle(0) < 2.3
             and all(v.is_manifold for v in e.verts)
             and all(f.calc_area() > width*width*48 for f in e.link_faces)]
    if edges:
        bmesh.ops.bevel(bm, geom=edges, offset=width, segments=1, affect='EDGES',
                        clamp_overlap=True, material=highlight)
    bm.normal_update()


def hemisphere():
    for i in range(16):
        t = (i+.5) / 16
        angle = 2.399963 * i
        yield Vector((math.sqrt(t)*math.cos(angle), math.sqrt(t)*math.sin(angle), math.sqrt(1-t)))


RAYS = list(hemisphere())


def unwrap(bm, offset, tree):
    uv = bm.loops.layers.uv.new()
    for f in bm.faces:
        n = f.normal
        if n.length < .5:
            continue
        center = f.calc_center_median() + offset + n * .04
        rotation = n.to_track_quat('Z', 'Y')
        blocked = sum(tree.ray_cast(center, rotation @ ray, 14)[0] is not None for ray in RAYS)
        # Four diffuse and reflection levels share one material atlas.
        shade = min(3, (blocked + 2) // 5)
        tile = f.material_index
        tx, ty = tile % 8 + (shade % 2)*8, tile // 8 + (shade // 2)*8
        # Local planar projection, with smaller fittings using only the
        # center of a material swatch rather than an entire panel seam.
        u = max(f.edges, key=lambda e: e.calc_length())
        u = (u.verts[1].co - u.verts[0].co).normalized()
        v = n.cross(u)
        points = [(loop.vert.co.dot(u), loop.vert.co.dot(v)) for loop in f.loops]
        left, bottom = map(min, zip(*points))
        right, top = map(max, zip(*points))
        w, h = right-left, top-bottom
        for loop, (x, y) in zip(f.loops, points):
            loop[uv].uv = ((tx + .5 + (x-left-w/2)*.78/max(4, w))/16,
                           (ty + .5 + (y-bottom-h/2)*.78/max(4, h))/16)
    bmesh.ops.triangulate(bm, faces=list(bm.faces))
    return [[[*loop.vert.co, *loop[uv].uv] for loop in f.loops]
            for f in bm.faces if f.calc_area() > 1e-5]


def finish(path):
    data = json.loads(path.read_text())
    meshes = {}
    vertices, indices = [], []
    for name, (offset, triangles) in data["pieces"].items():
        if not triangles:
            continue
        bm = shell(triangles)
        bevel(bm, data["edge"], data["width"])
        meshes[name] = bm, Vector(offset)
        bm.verts.index_update()
        start = len(vertices)
        vertices.extend(v.co + Vector(offset) for v in bm.verts)
        indices.extend([start + v.index for v in f.verts] for f in bm.faces)
    tree = BVHTree.FromPolygons(vertices, indices)
    output = {}
    for name, (bm, offset) in meshes.items():
        output[name] = unwrap(bm, offset, tree)
        bm.free()
    path.write_text(json.dumps(output))


for filename in sys.argv[sys.argv.index("--")+1:]:
    finish(Path(filename))
