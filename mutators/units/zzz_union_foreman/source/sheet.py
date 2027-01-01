"""Create the build icons and two-view contact sheet from the Blender renders."""
from PIL import Image, ImageDraw, ImageFont
from paint import CACHE, ROOT, UNITS

ink, cream, gold = '#101c25', '#fff2d6', '#ffbc22'


def sheet(start, filename):
    units = list(UNITS.items())[start:start+8]
    page = Image.new('RGB', (1490, 100 + 400*((len(units)+1)//2)), ink)
    draw = ImageDraw.Draw(page)
    title = ImageFont.truetype('DejaVuSans-Bold.ttf', 36)
    label = ImageFont.truetype('DejaVuSans-Bold.ttf', 24)
    serial = ImageFont.truetype('DejaVuSansMono.ttf', 21)
    draw.text((21, 18), "THE UNION OF INDEPENDENT APPLIANCES", font=title, fill=cream)
    draw.text((1468, 43), f"PRODUCTION LINE   /   {start+1:02}–{start+len(units):02}", anchor='rm', font=serial, fill=gold)
    draw.rectangle((22, 72, 1467, 74), fill=gold)
    (ROOT / 'unitpics').mkdir(exist_ok=True)
    for i, (uid, (_, name, *_)) in enumerate(units):
        x, y = 21 + 730 * (i%2), 96 + 400 * (i//2)
        for j, view in enumerate(('front', 'back')):
            img = Image.open(CACHE / (uid+'-'+view+'.png')).convert('RGB')
            page.paste(img.resize((354,354), Image.Resampling.LANCZOS), (x+358*j, y))
            if not j:
                img.resize((128,128), Image.Resampling.LANCZOS).save(
                    ROOT / 'unitpics' / ('zzz_union_'+uid+'.png'))
        draw.text((x, y+361), f'{start+i+1:02}', font=serial, fill=gold)
        draw.text((x+47, y+358), name, font=label, fill=cream)
    page.save(ROOT / 'source' / filename, quality=93)


if __name__ == "__main__":
    for start in range(0, len(UNITS), 8):
        sheet(start, 'union.jpg' if not start else f'union-{start//8+1}.jpg')
