#!/usr/bin/env python3
"""Generate Skyfair VFS assets and render the original meshes.

Install Pillow and NumPy, then run python3 scripts/skyfair/build.py.
Pass unit names without spaces to rebuild a subset.
"""

from argparse import ArgumentParser
from copy import deepcopy
import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

import animation
import floats
import mesh
from roster import FLOATS, TOWERS, PREFIX, Tower, key, manifest, unit_definition
from s3o_lib import _collect_world_tris, _load_font, _render_mesh_view, _rot_x, write_s3o


ROOT = Path(__file__).resolve().parents[2]
PRIMARY_TEAM = (60, 210, 191)
SECOND_TEAM = (237, 94, 74)
IMPACT_TINTS = {
    "springneedle": ("1 .62 .21", 6, 2.5),
    "spoolspinner": (".23 .83 .75", 14, 4.6),
    "confettimortar": ("1 .50 .30", 29, 8),
    "rivetpress": ("1 .74 .25", 11, 4),
    "kitereel": (".84 .94 .56", 12, 4),
}


def lua(value, depth=0):
    if isinstance(value, bool):
        return str(value).lower()
    if isinstance(value, str):
        return json.dumps(value)
    if isinstance(value, (int, float)):
        return str(value)
    pad = "  " * (depth + 1)
    if isinstance(value, dict):
        entries = [f"{pad}{k} = {lua(v, depth + 1)}," for k, v in value.items()]
    else:
        entries = [f"{pad}{lua(v, depth + 1)}," for v in value]
    return "{\n" + "\n".join(entries) + "\n" + "  " * depth + "}"


def write_text(folder, name, text):
    folder.mkdir(parents=True, exist_ok=True)
    (folder / name).write_text(text, encoding="utf-8")


def write_png(folder, name, image):
    folder.mkdir(parents=True, exist_ok=True)
    image.save(folder / name, optimize=True)


def compact(piece):
    """Weld vertices sharing position, normal and UV while retaining the flat shading."""
    seen = {}
    unique = []
    old = piece.vertices
    remapped = []
    for source in piece.indices:
        vertex = tuple(round(v, 6) for v in old[source])
        if vertex not in seen:
            seen[vertex] = len(unique)
            unique.append(vertex)
        remapped.append(seen[vertex])
    piece.vertices = unique
    piece.indices = remapped
    for child in piece.children:
        compact(child)


def rotate_pitch(root, angle):
    for child in root.children:
        child.offset = _rot_x(child.offset, angle)
        rotate_pitch(child, angle)
    root.vertices = [
        (*_rot_x(v[:3], angle), *_rot_x(v[3:6], angle), *v[6:])
        for v in root.vertices
    ]


def show_idle(root, unit):
    root = deepcopy(root)
    root.children = [p for p in root.children if not p.name.startswith("rank")]
    if key(unit) in animation.IDLE_PITCH:
        yaw = next(c for c in root.children if c.name == "yaw")
        pitch = next(c for c in yaw.children if c.name == "pitch")
        rotate_pitch(pitch, animation.IDLE_PITCH[key(unit)])
    return root


def card(root, t1, t2, size, team=PRIMARY_TEAM, yaw=35, pitch=28, dark=False):
    fg, glow, shadow = _render_mesh_view(
        root, t1, t2, team, (255, 186, 72), size, size, yaw, pitch,
        pad_frac=.84, y_center_frac=.49, ssaa=2,
    )
    fill = (20, 33, 48, 255) if dark else (244, 230, 204, 255)
    ink = (33, 50, 61, 255) if dark else (234, 215, 182, 255)
    background = Image.new("RGBA", (size, size), fill)
    draw = ImageDraw.Draw(background)
    for i in range(size//12, size, size//6):
        draw.line((i, 0, i, size), fill=ink)
        draw.line((0, i, size, i), fill=ink)
    shadow_layer = Image.new("RGBA", background.size)
    draw = ImageDraw.Draw(shadow_layer)
    draw.ellipse((size*.20, size*(shadow-.063), size*.80, size*(shadow+.014)),
                 fill=(46, 23, 11, 73))
    background.alpha_composite(shadow_layer.filter(ImageFilter.GaussianBlur(size*.029)))
    background.alpha_composite(glow)
    background.alpha_composite(fg)
    return background.convert("RGB")


def impact(unit):
    tint, count, size = IMPACT_TINTS[key(unit)]
    # Dry paper flecks, deliberately small enough to preserve lane visibility.
    return {"zzz_skyfair_" + key(unit) + "_impact": {
        "usedefaultexplosions": False,
        "paper": {
            "air": True, "ground": True, "water": True,
            "class": "CSimpleParticleSystem", "count": 1,
            "properties": {
                "airdrag": 0.90,
                "colormap": f"{tint} 0.95   .98 .89 .66 .78   .43 .27 .11 .02",
                "directional": True,
                "emitrot": 27,
                "emitrotspread": 72,
                "emitvector": "0, 1, 0",
                "gravity": "0, -0.16, 0",
                "numparticles": count,
                "particlelife": 12,
                "particlelifespread": 8,
                "particlesize": size,
                "particlesizespread": 2.0,
                "particlespeed": 2.8 if count < 25 else 5.5,
                "particlespeedspread": 2.5,
                "pos": "0, 2, 0",
                "sizegrowth": -0.08,
                "texture": "plasma",
            },
        },
    }}


def make_unit(unit, t1, t2, previews):
    ident = PREFIX + key(unit)
    directory = ROOT / "mutators" / "units" / ident
    tower = isinstance(unit, Tower)
    root = getattr(mesh if tower else floats, key(unit))()
    compact(root)
    idle = show_idle(root, unit)
    tris = _collect_world_tris(idle)
    coords = [vertex for triangle in tris for vertex in triangle[:3]]
    extents = [max(p[i] for p in coords) - min(p[i] for p in coords) for i in (0,1,2)]
    dims = tuple(max(8, e * .91) for e in extents)
    radius = max(((p[0]**2 + p[2]**2) ** .5) for p in coords)
    tex1, tex2 = ident + "_1.png", ident + "_2.png"
    write_s3o(directory / "objects3d" / (ident + ".s3o"), root, tex1, tex2,
              radius, extents[1], (0, extents[1]*.48 if tower or unit.domain != "air" else 0, 0))
    write_png(directory / "unittextures", tex1, Image.fromarray(t1))
    write_png(directory / "unittextures", tex2, Image.fromarray(t2))
    write_text(directory, "unit.json", json.dumps(manifest(unit), indent=2) + "\n")
    write_text(directory / "units", ident + ".lua", "return " + lua(unit_definition(unit, dims)) + "\n")
    write_text(directory / "scripts", ident + ".lua", animation.script(unit, root))
    if key(unit) in IMPACT_TINTS:
        write_text(directory / "effects", ident + ".lua", "return " + lua(impact(unit)) + "\n")
    if key(unit) == "kitereel":
        hook = mesh.PieceMesh("hook")
        mesh.bar(hook, (0,0,-3.5), (0,0,3.5), .5, "brass")
        hook.add_blade((0,0,.5), (0,0,5.7), 3.1, 1.2, uv_rect=mesh.palette("steel"))
        write_s3o(directory / "objects3d" / "zzz_skyfair_kitehook.s3o", hook, tex1, tex2, 6, 2, (0,0,0))
    yaw = 61 if key(unit) == "grandwhale" else 35
    write_png(directory / "unitpics", ident + ".png", card(idle, t1, t2, 128, yaw=yaw, dark=True))
    image = None
    if previews:
        image = card(idle, t1, t2, 206, yaw=yaw)
        contact = Image.new("RGB", (618, 206))
        contact.paste(image, (0, 0))
        contact.paste(card(idle, t1, t2, 206, yaw=25, pitch=73), (206, 0))
        contact.paste(card(idle, t1, t2, 206, team=SECOND_TEAM, yaw=145), (412, 0))
        write_png(directory / "source", "turnaround.png", contact)
        write_text(directory / "source", "README.md",
                   f"# {unit.name}\n\n"
                   "Editable procedural mesh, palettes, art previews and rig generation live in "
                   "[scripts/skyfair](../../../../scripts/skyfair).\n\n"
                   f"Rebuild with `python3 scripts/skyfair/build.py {key(unit)}`.\n")
    print(unit.name, flush=True)
    return image


def showcase(images, destination):
    cols = min(len(images), 6)
    rows = (len(images) + cols - 1)//cols
    sheet = Image.new("RGB", (cols*208, 72+rows*232), (244,232,211))
    draw = ImageDraw.Draw(sheet)
    draw.polygon([(20, 20), (59, 27), (20, 40)], fill=(203,77,64))
    draw.rectangle((19,20,21,49), fill=(175,93,62))
    draw.text((75, 14), "SKYFAIR", font=_load_font(39, bold=True), fill=(24,49,69))
    for i, (unit, image) in enumerate(images):
        x, y = i%cols*208, 63+i//cols*232
        sheet.paste(image, (x+1, y))
        draw.text((x+104, y+213), unit.name, anchor="mt",
                  font=_load_font(15, bold=True), fill=(24,49,69))
    write_png(destination.parent, destination.name, sheet)


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("units", nargs="*", help="Lowercase unit names, omitting spaces")
    parser.add_argument("--sheet", type=Path, help="Path for the illustrated roster sheet")
    parser.add_argument("--skip-turnarounds", action="store_true")
    args = parser.parse_args()
    units = [u for u in (*TOWERS, *FLOATS) if not args.units or key(u) in args.units]
    missing = set(args.units) - {key(u) for u in units}
    if missing:
        parser.error("Unknown units " + ", ".join(sorted(missing)))
    if args.sheet and args.skip_turnarounds:
        parser.error("--sheet requires turnaround renders")
    t1, t2 = mesh.textures()
    images = [(unit, make_unit(unit, t1, t2, not args.skip_turnarounds)) for unit in units]
    if args.sheet:
        showcase(images, args.sheet)


if __name__ == "__main__":
    main()
