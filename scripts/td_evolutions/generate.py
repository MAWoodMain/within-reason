"""Build native TD evolution meshes and shared material maps with Blender.

Run python3 scripts/td_evolutions/generate.py [suffix ...] with Pillow and NumPy.
No installed game assets are used. See README.md for portraits and review sheets.
"""
import argparse
from importlib import import_module
from pathlib import Path
import json
import runpy
import shlex
import subprocess
import tempfile
import numpy as np
import sys

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
PACK = ROOT / "mutators/tower-defense"
sys.path.insert(0, str(ROOT / "scripts/skyfair"))
import build as art
import materials
from s3o_lib import _collect_world_tris, validate_s3o, write_s3o

# Order follows the in-game categories, not the filenames of the sculpting tools.
MODELS = {
    "llt": ("lasers", "Light Laser", "Flashpoint"),
    "twin": ("lasers", "Twin Guard", "Crossfire"),
    "hlt": ("lasers", "Heavy Laser", "Sun Lance"),
    "claw": ("ambush", "Dragon's Claw", "Storm Talon"),
    "guard": ("plasma", "Gauntlet Plasma", "Scattershot"),
    "pun": ("plasma", "Agitator Plasma", "Sunder Cannon"),
    "pb": ("ambush", "Pit Bull", "Rail Driver"),
    "vipe": ("ambush", "Scorpion", "Deathstinger"),
    "anni": ("heavy", "Pulsar", "Starbreaker"),
    "doom": ("heavy", "Bulwark", "Event Horizon"),
    "flak": ("aa", "Arbalest Flak", "Shrapnel Storm"),
    "cir": ("aa", "Chainsaw", "Sky Reaper"),
    "mercury": ("aa", "Mercury AA", "Orbital Strike"),
    "sensor": ("sensor", "Sensor Beacon", "Watchtower"),
    "springneedle": ("fairguns", "Spring Needle", "Silver Stitch"),
    "spoolspinner": ("fairguns", "Spool Spinner", "Snare Loom"),
    "confettimortar": ("fairguns", "Confetti Mortar", "Grand Finale"),
    "rivetpress": ("fairlights", "Rivet Press", "Piledriver"),
    "kitereel": ("fairlance", "Kite Reel", "Windlass"),
    "skylance": ("fairlance", "Sky Lance", "Cloud Piercer"),
    "lanternhouse": ("fairlights", "Lantern House", "Festival Lights"),
}
TEXTURES = ("zzz_td_evolved_1.png", "zzz_td_evolved_2.png")


def pieces(piece, parent=(0, 0, 0)):
    offset = tuple(a + b for a, b in zip(parent, piece.offset))
    yield piece, offset
    for child in piece.children:
        yield from pieces(child, offset)


def finish(key, model, blender, directory):
    # Blender handles hard-surface modeling and AO. Leave the pivots and
    # hierarchy untouched so all animation data remains in local space.
    data = {}
    for piece, offset in pieces(model):
        triangles = []
        for i in range(0, len(piece.indices), 3):
            verts = [piece.vertices[j] for j in piece.indices[i:i+3]]
            u, v = verts[0][6:]
            triangles.append([int(u*8)+8*int(v*8), *(vert[:3] for vert in verts)])
        data[piece.name] = (offset, triangles)
    path = directory / (key + ".json")
    skyfair = MODELS[key][0].startswith("fair")
    edge = tuple(art.mesh.MATERIALS).index("brass" if skyfair else "armor")
    path.write_text(json.dumps(dict(pieces=data, edge=edge, width=.16 if skyfair else .26)))
    subprocess.run([*blender, "--background", "--factory-startup", "--python-exit-code", "1",
                    "--python", str(Path(__file__).with_name("finish.py").resolve()), "--", str(path)], check=True)
    result = json.loads(path.read_text())
    for piece, _ in pieces(model):
        piece.vertices.clear()
        piece.indices.clear()
        for tri in result.get(piece.name, []):
            piece.add_tri(*(p[:3] for p in tri), *(p[3:] for p in tri))


def atlas():
    diffuse, spec = materials.textures()
    def shades(layer, count):
        copies = []
        for factor in (1, .83, .65, .45):
            tile = layer.copy()
            tile[:, :, :count] = layer[:, :, :count] * factor
            copies.append(tile)
        return np.vstack((np.hstack(copies[:2]), np.hstack(copies[2:])))
    return shades(diffuse, 4), shades(spec, 2)


def generate(key, blender, directory):
    module, _, name = MODELS[key]
    model = getattr(import_module(module), key)()
    finish(key, model, blender, directory)
    art.compact(model)
    filename = "zzz_td_evo_" + key
    path = PACK / "objects3d" / (filename + ".s3o")
    path.parent.mkdir(exist_ok=True)
    coords = [v for tri in _collect_world_tris(model) for v in tri[:3]]
    height = max(y for x, y, z in coords)
    center = height / 2
    radius = max((x*x + z*z + (y-center)**2)**.5 for x, y, z in coords)
    write_s3o(path, model, *TEXTURES, radius, height, (0, center, 0))
    print(name, validate_s3o(path, *TEXTURES)["summary"], flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("keys", nargs="*")
    parser.add_argument("--blender", default="blender", help="Blender command, including any Flatpak arguments")
    args = parser.parse_args()
    art.mesh.skylance = runpy.run_path(str(ROOT / "mutators/units/zzz_skyfair_skylance/source/generate.py"))["skylance"]
    materials.install()
    textures = atlas()
    for filename, pixels in zip(TEXTURES, textures):
        art.write_png(PACK / "unittextures", filename, Image.fromarray(pixels))
    scratch = ROOT / ".test-sandbox"
    scratch.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=scratch) as folder:
        for key in args.keys or MODELS:
            generate(key, shlex.split(args.blender), Path(folder))


if __name__ == "__main__":
    main()
