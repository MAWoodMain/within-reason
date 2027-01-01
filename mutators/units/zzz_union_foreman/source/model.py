"""Run inside Blender. Bake procedural mesh parts and UVs for the shared S3O writer."""
from importlib import import_module
from pathlib import Path
import json
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
import factory
from paint import CACHE, UNITS


def bake(uid):
    factory.parts.clear()
    factory.piece('base', (0, 0, 0), None)
    getattr(import_module(UNITS[uid][0]), uid)()
    scene = {}
    for name, (parent, pivot, bm) in factory.parts.items():
        layer = factory.unwrap(bm)
        origin = factory.parts[parent][1] if parent else pivot
        vertices, indices = {}, []
        for triangle in bm.calc_loop_triangles():
            # Clamped bevels on narrow trim can leave coincident corners.
            a, b, c = (loop.vert.co - pivot for loop in triangle)
            if (b-a).cross(c-a).length_squared < 1e-12:
                continue
            for loop in triangle:
                u, v = loop[layer].uv
                corner = (*(loop.vert.co - pivot), *loop.face.normal, u, 1-v)
                indices.append(vertices.setdefault(corner, len(vertices)))
        scene[name] = dict(parent=parent, offset=list(pivot-origin), vertices=list(vertices), indices=indices)
        bm.free()
    (CACHE / (uid+'.json')).write_text(json.dumps(scene))


for uid in sys.argv[sys.argv.index('--')+1:] or UNITS:
    bake(uid)
