"""Create the build icons and two-view contact sheet from the Blender renders."""
from PIL import Image, ImageDraw, ImageFont
from paint import CACHE, ROOT, UNITS

ink, cream, gold = '#101c25', '#fff2d6', '#ffbc22'
page = Image.new('RGB', (1490, 1700), ink)
draw = ImageDraw.Draw(page)
title = ImageFont.truetype('DejaVuSans-Bold.ttf', 36)
label = ImageFont.truetype('DejaVuSans-Bold.ttf', 24)
serial = ImageFont.truetype('DejaVuSansMono.ttf', 21)
draw.text((21, 18), "THE UNION OF INDEPENDENT APPLIANCES", font=title, fill=cream)
draw.text((1468, 43), "PRODUCTION LINE   /   01–08", anchor='rm', font=serial, fill=gold)
draw.rectangle((22, 72, 1467, 74), fill=gold)
(ROOT / 'unitpics').mkdir(exist_ok=True)
for i, (uid, (_, name, *_)) in enumerate(UNITS.items()):
    x, y = 21 + 730 * (i%2), 96 + 400 * (i//2)
    for j, view in enumerate(('front', 'back')):
        img = Image.open(CACHE / (uid+'-'+view+'.png')).convert('RGB')
        page.paste(img.resize((354,354), Image.Resampling.LANCZOS), (x+358*j, y))
        if not j:
            img.resize((128,128), Image.Resampling.LANCZOS).save(
                ROOT / 'unitpics' / ('zzz_union_'+uid+'.png'))
    draw.text((x, y+361), f'{i+1:02}', font=serial, fill=gold)
    draw.text((x+47, y+358), name, font=label, fill=cream)
page.save(ROOT / 'source/union.jpg', quality=93)
