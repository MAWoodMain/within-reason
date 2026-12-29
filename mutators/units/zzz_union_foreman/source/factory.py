"""Blender mesh construction helpers. Model in world elmos, +Y up and +Z forward."""
import bmesh
from math import cos, sin, tau
from mathutils import Euler, Matrix, Vector
from paint import PAINT, SLOTS

parts = {}


def piece(name, pos, parent='base'):
    assert name not in parts and (not parent or parent in parts)
    parts[name] = (parent, Vector(pos), bmesh.new())
    return name


def mesh(piece, mat, vertices, faces, bevel=0):
    target = parts[piece][2]
    verts = [target.verts.new(v) for v in vertices]
    polygons = [target.faces.new([verts[i] for i in face]) for face in faces]
    for face in polygons:
        face.material_index = list(PAINT).index(mat)
    bmesh.ops.recalc_face_normals(target, faces=polygons)
    if bevel > 0:
        edges = list(dict.fromkeys(e for f in polygons for e in f.edges))
        bmesh.ops.bevel(target, geom=edges + verts, offset=bevel, segments=1,
                        affect='EDGES', material=list(PAINT).index(mat), clamp_overlap=True)


def box(piece, mat, center, size, bevel=0, rot=(0, 0, 0)):
    transform = Euler(rot).to_matrix() @ Matrix.Diagonal(Vector(size) * .5)
    vertices = [Vector(center) + transform @ Vector((x, y, z))
                for z in (-1, 1) for x, y in ((1, 1), (-1, 1), (-1, -1), (1, -1))]
    mesh(piece, mat, vertices, _strip(4), min(bevel, min(size)*.45))


def _strip(n):
    return [tuple(reversed(range(n))), tuple(range(n, 2*n))] + [
        (i, (i+1) % n, (i+1) % n+n, i+n) for i in range(n)]


def _ring(axis, r, n):
    direction = Vector(dict(x=(1, 0, 0), y=(0, 1, 0), z=(0, 0, 1))[axis]
                       if isinstance(axis, str) else axis).normalized()
    frame = Vector((0, 0, 1)).rotation_difference(direction)
    return direction, [frame @ Vector((cos(tau*i/n)*r, sin(tau*i/n)*r, 0)) for i in range(n)]


def cyl(piece, mat, center, radius, length, axis='y', n=16, bevel=0):
    normal, circle = _ring(axis, radius, n)
    vertices = [Vector(center) + normal*(length*z) + offset
                for z in (-.5, .5) for offset in circle]
    mesh(piece, mat, vertices, _strip(n), min(bevel, length*.45, radius*.5))


def rod(piece, mat, a, b, r, n=8):
    diff = Vector(b) - Vector(a)
    cyl(piece, mat, Vector(a) + diff*.5, r, diff.length, diff, n)


def cable(piece, mat, points, r, n=6):
    points = list(map(Vector, points))
    normal, circle = _ring(points[1]-points[0], r, n)
    vertices = []
    for i, point in enumerate(points):
        tangent = (points[min(len(points)-1, i+1)] - points[max(0, i-1)]).normalized()
        transport = normal.rotation_difference(tangent)
        circle = [transport @ v for v in circle]
        vertices.extend(point + v for v in circle)
        normal = tangent
    faces = [tuple(reversed(range(n))), tuple(range(len(vertices)-n, len(vertices)))]
    for i in range(len(points)-1):
        faces += [tuple(k+i*n for k in f) for f in _strip(n)[2:]]
    mesh(piece, mat, vertices, faces)


def torus(piece, mat, center, radius, tube, axis='y', n=24):
    normal, circle = _ring(axis, 1, n)
    vertices, faces = [], []
    for i, radial in enumerate(circle):
        for j in range(6):
            t = tau*j/6
            vertices.append(Vector(center) + radial*(radius+tube*cos(t)) + normal*(tube*sin(t)))
            a, b = 6*i, 6*((i+1) % n)
            faces.append((a+j, b+j, b+(j+1) % 6, a+(j+1) % 6))
    mesh(piece, mat, vertices, faces)


def ball(piece, mat, center, r, n=12):
    target = parts[piece][2]
    scale = Matrix.Diagonal(r if isinstance(r, (list, tuple)) else (r, r, r)).to_4x4()
    verts = bmesh.ops.create_uvsphere(target, u_segments=n, v_segments=max(n//2, 3),
                                      radius=1, matrix=Matrix.Translation(center) @ scale)['verts']
    for v in verts:
        for face in v.link_faces:
            face.material_index = list(PAINT).index(mat)


def unwrap(bm):
    """Project polygon islands onto the nearest plane in their paint swatch."""
    bm.normal_update()
    layer = bm.loops.layers.uv.verify()
    for face in bm.faces:
        axes = sorted(range(3), key=lambda i: abs(face.normal[i]))[:2]
        if face.material_index == list(PAINT).index('hazard'):
            axes.sort(key=lambda i: max(v.co[i] for v in face.verts)-min(v.co[i] for v in face.verts), reverse=True)
        low = [min(v.co[k] for v in face.verts) for k in axes]
        spans = [max(v.co[k] for v in face.verts)-low[d] for d, k in enumerate(axes)]
        row, col = divmod(face.material_index, SLOTS[0])
        for loop in face.loops:
            u, v = [(.06 + .88*(loop.vert.co[k]-low[d])/max(spans[d], .0001))
                    for d, k in enumerate(axes)]
            loop[layer].uv = ((col+u)/SLOTS[0], 1-(row+v)/SLOTS[1])
    return layer
