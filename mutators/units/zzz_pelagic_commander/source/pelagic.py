"""Shared pressure-shell palette, player paint, icon rendering and S3O export."""

from pathlib import Path
import sys
import json
from PIL import Image, ImageDraw

SOURCE = Path(__file__).resolve().parent
ROOT = SOURCE.parent
sys.path.insert(0, str(ROOT.parent / "zzz_dust_worker/source"))
sys.path.insert(0, str(ROOT.parents[2] / "scripts/moba_assets"))
from models import *

# Keep the infantry toolkit's scratched plates, edge wear and fabric patterns.
for index, color in {
    sand: "227a85",
    olive: "142943",
    tan: "ffca67",
    brass: "d08338",
    cream: "ffecbd",
    rust: "ff6214",
    lamp: "2df7ff",
    glass: "0a5987",
    iron: "304858",
    steel: "91b6c1",
    hair: "fcfff3",
}.items():
    tile = tex[:, 128 * index : 128 * (index + 1), :3]
    old = np.array(list(bytes.fromhex(palette[index])))
    new = np.array(list(bytes.fromhex(color)))
    factor = 1 if index == lamp else 0.67
    if index == hair:
        spec[:, 128 * index : 128 * (index + 1), 0] = 163
        tile[:] = new
    else:
        tile[:] = np.clip(tile + (new - old) * factor, 0, 255)
    palette[index] = color
    if index in (tan, brass):
        spec[:, 128 * index : 128 * (index + 1), 1] = 98
spec[:, 128 * lamp : 128 * (lamp + 1), 0] = 122

_previews = []
_maps = ("zzz_pelagic_1.png", "zzz_pelagic_2.png")


def render(b, yaw, w, h):
    # Vermilion is the preview player color. The actual player mask stays in Tex1.
    fg, _, baseline = lib._render_mesh_view(
        b, tex, spec, (241, 76, 27), (102, 228, 255), w, h, yaw, 19, 0.89, 0.5, 2
    )
    y, x = np.indices((h, w))
    glow = np.clip(1 - ((x / w - 0.5) ** 2 + (y / h - 0.45) ** 2) * 2.6, 0, 1)
    shadow = np.exp(-((x / w - 0.5) ** 2 * 22 + (y / h - baseline + 0.025) ** 2 * 380))
    bg = np.array([10, 24, 39]) + (glow * 60 - shadow * 44)[:, :, None]
    image = Image.fromarray(np.clip(bg, 0, 255).astype("uint8"))
    image.paste(fg, mask=fg.getchannel("A"))
    return image


def export(uid, b, radius, height, tier=1, center=None):
    assert uid.startswith("zzz_pelagic_")
    for folder in ("objects3d", "unitpics", "unittextures"):
        (ROOT / folder).mkdir(exist_ok=True)
    save_textures()
    path = ROOT / "objects3d" / (uid + ".s3o")
    lib.write_s3o(path, b, *_maps, radius, height, center or (0, height / 2, 0))
    lib.validate_s3o(path, *_maps)
    icon = render(b, -38, 256, 256)
    for j in range(tier):
        x = 10 + 18 * j
        ImageDraw.Draw(icon).polygon(
            [(x, 26), (x + 8, 8), (x + 19, 8), (x + 11, 26)], fill="#ffcd72"
        )
    icon.resize((128, 128), Image.Resampling.LANCZOS).save(
        ROOT / "unitpics" / (uid + ".png")
    )
    _previews.append((uid, tier, render(b, -38, 308, 204), render(b, 128, 308, 204)))
    print(uid, flush=True)


def sheet(name):
    lang = ROOT.parents[1] / "features/factions/language/en/zzz_pelagic.json"
    names = json.loads(lang.read_text())["units"]["names"] if lang.exists() else {}
    names["zzz_pelagic_commander"] = "The Harbourmaster"
    cols = 2 if len(_previews) > 4 else 1
    page = Image.new(
        "RGB", (632 * cols, 248 * ((len(_previews) + cols - 1) // cols)), "#071f32"
    )
    draw = ImageDraw.Draw(page)
    for i, (uid, tier, left, right) in enumerate(_previews):
        x, y = i % cols * 632, i // cols * 248
        page.paste(left, (x + 6, y + 5))
        page.paste(right, (x + 316, y + 5))
        label = names.get(
            uid, uid.removeprefix("zzz_pelagic_").replace("_", " ").title()
        )
        draw.text(
            (x + 16, y + 215), label, font=lib._load_font(19, True), fill="#f4d598"
        )
        draw.text(
            (x + 574, y + 216),
            "T" + str(tier),
            font=lib._load_font(16, True),
            fill="#4de6ef",
        )
    page.save(SOURCE / (name + ".jpg"), quality=91)
    _previews.clear()


def save_textures():
    directory = ROOT / "unittextures"
    directory.mkdir(exist_ok=True)
    for data, name in zip((tex, spec), _maps):
        path = directory / name
        if __name__ == "__main__" or not path.exists():
            Image.fromarray(data).save(path)


if __name__ == "__main__":
    save_textures()


_parts = json.loads((SOURCE / ".components.json").read_text())


def cast(p, shape, x, y, z, radius, length, direction=1):
    for color, vertices in _parts[shape]:
        u, v, U, V = uv(globals()[color])
        coords = []
        for a, b, c in vertices:
            a, b, c = a * radius, b * radius, c * length
            if direction == -1:
                c, a = -c, -a
            elif direction == 2:
                b, c = c, -b
            coords.append((x + a, y + b, z + c))
        p.add_tri(*coords, (u, v), (U, v), (U, V))
