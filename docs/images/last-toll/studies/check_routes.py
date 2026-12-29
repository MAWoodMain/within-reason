"""Check four routes against the simplified 1024-square mask, at four elmos per pixel.

This hand-traced mask needs updating when the drawing changes. No engine data is used.
"""

from PIL import Image, ImageDraw
import numpy as np

i = Image.new("L", (1024, 1024), 0)
d = ImageDraw.Draw(i)
for r in [
    (281, 675, 743, 959),
    (124, 215, 899, 300),
    (124, 640, 899, 730),
    (124, 260, 214, 687),
    (810, 260, 900, 687),
    (472, 150, 552, 290),
]:
    d.rectangle(r, fill=1)
for x in [327, 697]:
    p = [(x, 0), (x, 154), (230 if x < 512 else 794, 257)]
    d.line(p, fill=1, width=85, joint="curve")
for x in [170, 854]:
    d.rectangle((x - 72, 369, x + 72, 552), fill=1)
    d.ellipse((x - 30, 421, x + 30, 481), fill=0)
    d.rectangle(
        (x - 73 if x < 512 else x + 52, 338, x - 52 if x < 512 else x + 73, 361), fill=0
    )
    d.rectangle(
        (x - 73 if x < 512 else x + 52, 543, x - 52 if x < 512 else x + 73, 566), fill=0
    )
    d.rectangle((x - 72, 375, x - 29, 551), fill=1)
    d.rectangle((x + 29, 375, x + 72, 551), fill=1)
for x, y in [
    (326, 798),
    (332, 909),
    (449, 827),
    (574, 827),
    (698, 798),
    (692, 909),
    (245, 667),
    (779, 667),
    (274, 285),
    (750, 285),
    (143, 600),
    (881, 600),
]:
    d.ellipse((x - 10, y - 10, x + 10, y + 10), fill=0)
arr = np.asarray(i)
for x in [170, 854]:
    for u in [395, 629]:
        p = [
            (u, 853),
            (u, 698),
            (x, 698),
            (x, 541),
            (x - 49 if x < 512 else x + 49, 515),
            (x - 49 if x < 512 else x + 49, 392),
            (x, 370),
            (x, 251),
            (512, 251),
            (512, 188),
        ]
        for a, b in zip(p, p[1:]):
            for v, w in np.linspace(
                a, b, 1 + max(abs(a[0] - b[0]), abs(a[1] - b[1])), dtype=int
            ):
                assert np.all(arr[w - 14 : w + 14, v - 14 : v + 14]), (u, x, v, w)
        print(u, x, "deployed to lift around built lamps")
