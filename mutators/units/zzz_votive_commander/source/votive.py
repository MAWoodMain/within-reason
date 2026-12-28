"""Shared exporter for The Order of the Last Toll's faction-only S3O meshes and two-angle contact sheets."""
from pathlib import Path
import sys
import json
from PIL import Image, ImageDraw

SOURCE = Path(__file__).resolve().parent
ROOT = SOURCE.parent
sys.path.insert(0, str(ROOT.parent / 'zzz_dust_worker/source'))
from build import render
from models import *


# Reuse the mesh primitives and surface wear from the common infantry toolkit.
# Shift the diffuse channels in-place so the menu renders use the in-game atlas.
for index, color in {
    sand: '474778', olive: '282849', tan: 'ffbf55', brass: 'bc7a2e',
    cream: 'ffefd7', rust: 'fc6217', lamp: '45f5ff', glass: '147792',
    iron: '414253', steel: '9397ab', hair: 'ff48e6',
}.items():
    tile = tex[:, 128 * index:128 * (index + 1), :3]
    old = np.array(list(bytes.fromhex(palette[index])))
    new = np.array(list(bytes.fromhex(color)))
    # The spare hair tile in the infantry atlas becomes a self-lit psionic lens.
    factor = 1 if index == lamp else 0.67
    if index == hair:
        spec[:, 128 * index:128 * (index + 1), 0] = 150
        tile[:] = np.clip(tile / factor + new - old, 0, 255)
    else:
        tile[:] = np.clip(tile + (new - old) * factor, 0, 255)
    palette[index] = color
    if index in (tan, brass):
        spec[:, 128 * index:128 * (index + 1), 1] = 90

_previews = []
_maps = ('zzz_votive_1.png', 'zzz_votive_2.png')


def export(uid, b, radius, height, tier=1, center=None):
    assert uid.startswith('zzz_votive_')
    for folder in ('objects3d', 'unitpics', 'unittextures'):
        (ROOT / folder).mkdir(exist_ok=True)
    save_textures()
    path = ROOT / 'objects3d' / (uid + '.s3o')
    lib.write_s3o(path, b, *_maps, radius, height, center or (0, height / 2, 0))
    lib.validate_s3o(path, *_maps)
    icon = render(b, -38, 256, 256)
    for j in range(tier):
        x = 10 + 18 * j
        ImageDraw.Draw(icon).polygon([(x,26),(x+8,8),(x+19,8),(x+11,26)],fill='#ffcd72')
    icon.resize((128,128), Image.Resampling.LANCZOS).save(ROOT / 'unitpics' / (uid + '.png'))
    _previews.append((uid, tier, render(b, -38, 308, 204), render(b, 128, 308, 204)))
    print(uid, flush=True)


def sheet(name):
    lang = ROOT.parents[1] / 'features/factions/language/en/zzz_votive.json'
    names = json.loads(lang.read_text())['units']['names'] if lang.exists() else {}
    names['zzz_votive_commander'] = 'High Cantor'
    cols = 2 if len(_previews) > 4 else 1
    page = Image.new('RGB', (632 * cols, 248 * ((len(_previews)+cols-1)//cols)), '#19182a')
    draw = ImageDraw.Draw(page)
    for i, (uid, tier, left, right) in enumerate(_previews):
        x, y = i % cols * 632, i // cols * 248
        page.paste(left, (x+6, y+5))
        page.paste(right, (x+316, y+5))
        label = names.get(uid,uid.removeprefix('zzz_votive_').replace('_',' ').title())
        draw.text((x+16,y+215), label, font=lib._load_font(19,True), fill='#f4d598')
        draw.text((x+574,y+216), 'T'+str(tier), font=lib._load_font(16,True), fill='#4de6ef')
    page.save(SOURCE / (name + '.jpg'), quality=91)
    _previews.clear()


def save_textures():
    directory = ROOT / 'unittextures'
    directory.mkdir(exist_ok=True)
    for data, name in zip((tex, spec), _maps):
        path = directory / name
        if __name__ == '__main__' or not path.exists():
            Image.fromarray(data).save(path)


if __name__ == '__main__':
    save_textures()
