"""Shared exporter for The Order of the Last Toll's faction-only S3O meshes and two-angle contact sheets."""
from pathlib import Path
import sys
import json
from PIL import Image, ImageDraw

SOURCE = Path(__file__).resolve().parent
ROOT = SOURCE.parent
sys.path.insert(0, str(ROOT.parent / 'zzz_dust_worker/source'))
sys.path.insert(0, str(ROOT.parents[2] / "scripts/moba_assets"))
from models import *


# Reuse the mesh primitives and surface wear from the common infantry toolkit.
# Shift the diffuse channels in-place so the menu renders use the in-game atlas.
for index, color in {
    sand: '465781', olive: '222940', tan: 'ffcd70', brass: 'bc743a',
    cream: 'fff1d1', rust: 'ec541a', lamp: '64faff', glass: '106380', red: 'bf1e37',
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

# Reuse an unused fabric slot, keeping the atlas width and all existing UVs stable.
# These narrow bands wrap across four curved pauldron faces.
prayer = wrap
band = Image.new("RGB", (512, 100), "#141a2b")
engrave = ImageDraw.Draw(band)
for y in (7, 92):
    engrave.line((0, y, 512, y), fill="#b37837", width=4)
for y, text in ((30, "WE ARE THE HAMMER AND THE STEEL"),
                (68, "WE SERVE UNTIL THE LAST BELL CALLS")):
    engrave.text((256, y), text, anchor="mm", font=lib._load_font(24, True), fill="#ffd77a")
letters = np.asarray(band.resize((128, 128), Image.Resampling.LANCZOS))
span = slice(128*prayer, 128*(prayer+1))
tex[:, span, :3] = letters
spec[:, span, 1] = letters[:, :, 0] // 2

_previews = []
_maps = ('zzz_votive_1.png', 'zzz_votive_2.png')


def render(b, yaw, w, h):
    # Vermilion is the preview player color. The actual player mask stays in Tex1.
    fg, _, baseline = lib._render_mesh_view(b, tex, spec, (205, 40, 49), (102, 228, 255),
                               w, h, yaw, 19, .89, .5, 2)
    y, x = np.indices((h, w))
    glow = np.clip(1 - ((x/w - .5)**2 + (y/h - .45)**2)*2.6, 0, 1)
    shadow = np.exp(-((x/w - .5)**2 * 22 + (y/h - baseline + .025)**2 * 380))
    bg = np.array([17, 20, 33]) + (glow*60 - shadow*44)[:, :, None]
    image = Image.fromarray(np.clip(bg, 0, 255).astype("uint8"))
    image.paste(fg, mask=fg.getchannel("A"))
    return image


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
