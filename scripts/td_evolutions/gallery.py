"""Make the in-game portraits and guide from the same Blender renders."""
from PIL import Image, ImageDraw, ImageFont

from generate import MODELS, PACK, ROOT

ART = ROOT / ".test-sandbox/td-art"
GUIDE = ROOT / "docs/images"
ICONS = PACK / "unitpics"
SIZE = 384
ROW = SIZE + 88
GAP = 12


def font(size, weight="Bold"):
    return ImageFont.truetype(f"Lato-{weight}.ttf", size)


def gallery(page, title, keys):
    sheet = Image.new("RGB", (4*SIZE+5*GAP, 2*ROW+3*GAP), "#0c131d")
    draw = ImageDraw.Draw(sheet)
    gold = "#f7c367" if page < 3 else "#63ddc8"
    draw.rectangle((36, 68, 100, 74), fill=gold)
    draw.text((36, 105), "TOWER DEFENSE", font=font(24, "Black"), fill=gold)
    draw.text((34, 142), "Evolutions", font=font(65, "Heavy"), fill="#f4f6fb")
    draw.text((36, 242), title, font=font(34), fill="#b3c7da")
    draw.text((36, 395), f"RANK 10     /     0{page}     OF     03", font=font(19), fill="#8ba5bb")
    for slot, key in enumerate(keys, 1):
        _, original, name = MODELS[key]
        x, y = GAP + slot % 4 * (SIZE + GAP), GAP + slot // 4 * (ROW + GAP)
        with Image.open(ART / f"{key}.png") as source:
            picture = source.convert("RGB")
            picture.resize((128, 128), Image.Resampling.LANCZOS).save(ICONS / f"zzz_td_evo_{key}.png")
            sheet.paste(picture.resize((SIZE, SIZE), Image.Resampling.LANCZOS), (x, y))
        y += SIZE
        draw.rectangle((x, y, x+SIZE-1, y+87), fill="#182533")
        draw.text((x+18, y+9), original, font=font(21), fill="#abbed2")
        draw.text((x+17, y+36), name, font=font(32, "Heavy"), fill="#ffffff")
        draw.text((x+SIZE-18, y+49), f"{7*(page-1)+slot:02}", anchor="rm", font=font(24), fill=gold)
    sheet.save(GUIDE / f"td-evolutions-{page}.jpg", quality=93, subsampling=0)


if __name__ == "__main__":
    GUIDE.mkdir(exist_ok=True, parents=True)
    ICONS.mkdir(exist_ok=True)
    for index, label in enumerate(("Classic   /   I", "Classic   /   II", "Skyfair")):
        gallery(index+1, label, list(MODELS)[index*7:index*7+7])
