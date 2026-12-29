"""Draw the concept sheet from the repository root using the Lato font family."""

from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
import numpy as np
import random
import math

R = random.Random(17)
np.random.seed(17)
S = 2
N = 1024 * S
Y, X = np.ogrid[:N, :N]
X = X.astype("f") / S
Y = Y.astype("f") / S


def noise(n):
    return np.asarray(
        Image.fromarray(np.random.randn(n, n).astype("f")).resize((N, N), 3)
    )


a, b, c, e, g, h = [noise(i) for i in [9, 24, 53, 145, 377, 970]]


def q(x):
    return np.clip(x, 0, 1)


U = np.minimum(X, 1024 - X)
t = np.minimum(
    np.minimum(U - 36, np.maximum(U - 227, Y - 185)), np.maximum(U - 290, 765 - Y)
)
t = np.minimum(t, 993 - Y)
t = np.minimum(
    t, np.maximum(Y - 86, np.minimum(abs(U - 343) - 145, abs(U - 512) - 130))
)
rock = q((-t + 17 * a + 11 * b + 6 * c + 3 * e + 22) / 82)
Z = rock * (132 + 30 * a + 22 * b + 16 * c + 9 * e + 4 * g + 2 * h)
Z += np.sin(Z * 0.23) * 2
zy, zx = np.gradient(Z)
light = (1 + zx * 0.56 + zy * 0.75) / np.sqrt(1 + zx * zx + zy * zy)
bright = (62 + 26 * a + 14 * b + 5 * c + 10 * e + 10 * g + 11 * h) * (
    1 - rock * 0.34
) + rock * (light * 62 + 16)
ice = np.array([1.15, 0.93, 0.76])
rgb = np.stack(
    [bright * (1.13 + rock * 0.2) + 8, bright * 0.85 + 6, bright * 0.69 + 6], 2
)
im = Image.fromarray(np.clip(rgb, 6, 230).astype("uint8"))
d = ImageDraw.Draw(im, "RGBA")


def rect(x, y, x2, y2, f, o=None, w=1):
    d.rectangle(tuple(int(i * S) for i in (x, y, x2, y2)), f, o, max(1, int(w * S)))


def L(p, f, w):
    d.line(
        [(int(x * S), int(y * S)) for x, y in p], f, max(1, int(w * S)), joint="curve"
    )


def circ(x, y, r, f, o=None, w=1):
    d.ellipse(
        [(int((x - r) * S), int((y - r) * S)), (int((x + r) * S), int((y + r) * S))],
        f,
        o,
        max(1, int(w * S)),
    )


def txt(x, y, s, n=18, f="#f8f6e4", anc="mm", face="Heavy"):
    ft = ImageFont.truetype(
        "/usr/share/fonts/truetype/lato/Lato-" + face + ".ttf", round(n * S)
    )
    d.text((x * S, y * S), s, font=ft, fill=f, anchor=anc)


def poly(points, color):
    d.polygon([(int(x * S), int(y * S)) for x, y in points], color)


def paving(x, y, x2, y2):
    rect(x - 3, y - 3, x2 + 3, y2 + 3, (33, 32, 25, 155), "#826549")
    for bx in range(x, x2, 36):
        for by in range(y, y2, 36):
            f = R.randrange(82, 116)
            rect(
                bx,
                by,
                min(bx + 35, x2),
                min(by + 35, y2),
                (f, f - 6, f - 12, 190),
                (34, 29, 18, 90),
                0.5,
            )


def road(p):
    for c, w in [
        ((63, 50, 41, 200), 100),
        ("#ad845c", 89),
        ("#484541", 85),
        ("#6c665b", 73),
        ((38, 32, 26, 74), 35),
    ]:
        L(p, c, w)


def rails(x, y, y2):
    for i in range(y, y2, 7):
        rect(x - 11, i, x + 11, i + 2, "#342d25")
    for i in [-7, 7]:
        rect(x + i - 2, y, x + i + 2, y2, "#201f1a")
        rect(x + i - 1, y, x + i, y2, "#bcae8f")


def stripe(x, y, w):
    rect(x, y, x + w, y + 8, "#282524")
    for j in range(int(w / 12)):
        poly(
            [
                (x + j * 12, y),
                (x + j * 12 + 5, y),
                (x + j * 12 + 10, y + 8),
                (x + j * 12 + 5, y + 8),
            ],
            "#e3a44e",
        )


def bld(x, y, w, h, roof="#855036"):
    rect(x + 8, y + 9, x + w + 15, y + h + 16, (16, 13, 13, 150))
    rect(x - 3, y - 3, x + w + 3, y + h + 3, "#342822", "#1c1917", 2)
    rect(x, y, x + w, y + h, roof, "#ac8f71", 1)
    for i in range(4, w - 3, 5):
        L([(x + i, y + 2), (x + i, y + h - 2)], (13, 14, 15, 93), 1.5)
    rect(x + 2, y + 2, x + w - 2, y + 3, "#e3b579")
    rect(x + 1, y + h - 4, x + w - 1, y + h - 2, "#41342a")
    for i in range(0, w - 9, 21):
        rect(x + 5 + i, y + h + 1, x + 9 + i, y + h + 2, "#ffb660")


def tank(x, y, r):
    circ(x + 6, y + 7, r + 1, (20, 16, 14, 200))
    circ(x, y, r, "#553726", "#1f1f1b", 1)
    circ(x - 1, y - 1, r - 2, "#998067", "#cfb498", 1)
    circ(x - 1, y - 1, r * 0.68, None, "#443c31", 1)
    circ(x, y, r * 0.22, "#2e2a25", "#caa57f")


def pipe(p):
    for w, c in [(16, "#2b241f"), (11, "#815a3e"), (7, "#b0825c"), (3, "#c99e66")]:
        L(p, c, w)


paving(118, 210, 906, 289)
paving(95, 654, 932, 715)
paving(281, 732, 743, 959)
paving(414, 82, 611, 212)
road([(170, 260), (170, 687), (855, 687), (855, 260), (170, 260)])
for x in [327, 697]:
    road([(x, -20), (x, 154), (230 if x < 512 else 794, 257)])
for x in [481, 512, 543]:
    rails(x, 743, 1024)
    rails(x, 21, 271)
for x in [312, 546]:
    rect(x, 769, x + 166, 940, None, "#a5cdc1", 2)
    stripe(x + 14, 765, 138)
for x in [170, 854]:
    paving(x - 73, 370, x + 73, 552)
    for i in [-1, 1]:
        rails(x + i * 57, 309, 608)
    for r, col in [(54, "#151a17"), (51, "#a5794c"), (46, "#54534b"), (32, "#d2b765")]:
        circ(x, 451, r, "#49453b", col, 3)
    stripe(x - 36, 390, 72)
    for y in [338, 543]:
        bld(x - 73 if x < 512 else x + 52, y, 21, 23, "#6e7366")
# cooling block
paving(341, 341, 683, 592)
for i in [344, 585]:
    stripe(345, i, 330)
for i in [365, 379, 550, 564]:
    pipe([(291, i), (743, i)])
for x in [363, 633]:
    for y in [363, 539]:
        bld(x, y, 31, 31)
for x, col, edge in [(435, "#1a5c5b", "#5caaa3"), (587, "#922e14", "#fca947")]:
    y = 465
    for r, f, o in [
        (79, "#40352a", "#272522"),
        (74, "#76573d", "#daa265"),
        (64, "#473629", "#27211b"),
        (53, col, edge),
    ]:
        circ(x, y, r, f, o, 3)
    for i in range(36):
        sn, cs = math.sin(i * math.pi / 18), math.cos(i * math.pi / 18)
        L([(x + sn * 63, y + cs * 63), (x + sn * 75, y + cs * 75)], "#322a23", 3)
    for i in range(9):
        circ(x, y, R.randint(10, 49), None, edge, 1)
    circ(x, y, 17, "#201f1c", edge, 2)
    for j in [-1, 1]:
        for i in [-1, 1]:
            tank(x + i * 57, y + j * 70, 11)
for x in [71, 912]:
    for y in [259, 678]:
        tank(x + 20, y, 20)
        for i in [0, 23]:
            bld(x + i, y + 28, 18, 27, "#544f45")
for x in [252, 730]:
    for i in range(4):
        bld(x, 396 + i * 36, 34, 29, "#745442" if i % 2 else "#5c6a63")
for x in [436, 554]:
    bld(x, 100, 34, 104)
    for y in [115, 185]:
        tank(x + 17, y, 16)
stripe(464, 202, 96)
for x in [173, 828]:
    for y in [795, 842, 891]:
        bld(x, y, 44, 32)
        tank(x + 50, y + 14, 15)
for x in [401, 605]:
    for i in range(4):
        bld(x, 42 + i * 42, 17, 30)
for i in range(170):
    x, y = R.randrange(1024), R.randrange(1024)
    if rock[y * S, x * S] > 0.35:
        continue
    r = R.expovariate(0.16)
    for j in range(6, 0, -1):
        circ(x, y, j * r * 0.25, (20, 15, 11, 15))
for i in range(6500):
    x, y = R.randrange(1024), R.randrange(1024)
    if (
        rock[y * S, x * S] < 0.1
        or (y > 710 and 275 < x < 753)
        or (y < 216 and (280 < x < 380 or 644 < x < 744))
    ):
        continue
    r = min(5, R.expovariate(0.65))
    circ(x + r * 0.4, y + r * 0.6, r, "#271d19")
    circ(x, y, r, "#795344", "#987353", 0.5)
del d
rgb = np.asarray(im, dtype="f")
rgb += (c * 3 + e * 4 + g * 5 + h * 7 + np.random.randn(N, N) * 6)[:, :, None]
im = Image.fromarray(np.clip(rgb, 0, 255).astype("uint8"))
d = ImageDraw.Draw(im, "RGBA")
ink = "#101e20"
white = "#f7f1df"
gold = "#ffc56a"
teal = "#9fe4d7"
red = "#ff856e"


def tag(x, y, s, width, color=white):
    rect(x - width / 2, y - 16, x + width / 2, y + 16, (14, 25, 27, 235))
    txt(x, y, s, 19, color)


def obj(x, y):
    for r, col in [(20, ink), (16, gold), (8, ink)]:
        poly([(x - r, y), (x, y + r), (x + r, y), (x, y - r)], col)


for x in [170, 854]:
    obj(x, 451)
    tag(x, 512, "WEST LAMP" if x < 512 else "EAST LAMP", 140)
for x in [395, 629]:
    circ(x, 853, 19, ink, white, 2)
    poly([(x, 841), (x + 10, 862), (x, 858), (x - 10, 862)], white)
tag(512, 911, "DEPLOYMENT", 166)
obj(512, 144)
tag(512, 235, "FREIGHT LIFT", 166)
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
    circ(x, y, 13, ink, teal, 1.5)
    txt(x, y, "M", 15, teal)
for x in [327, 697]:
    for y in range(44, 130, 24):
        L([(x - 14, y - 6), (x, y + 4), (x + 14, y - 6)], ink, 8)
        L([(x - 14, y - 6), (x, y + 4), (x + 14, y - 6)], red, 5)
rect(0, 0, 282, 110, (12, 23, 25, 229))
txt(20, 25, "01   /   MERCY BASIN", 17, gold, "lm")
txt(18, 59, "Muster Yard", 37, white, "lm", "Black")
txt(20, 92, "4096 × 4096 ELMOS", 15, white, "lm", "Bold")
rect(0, 969, 1024, 1024, ink)
txt(24, 997, "TERRAIN STUDY", 18, gold, "lm")
circ(324, 997, 12, ink, teal, 1.5)
txt(324, 997, "M", 15, teal)
txt(346, 997, "Metal", 20, white, "lm")
obj(490, 997)
txt(520, 997, "Objective", 20, white, "lm")
L([(702, 990), (716, 1000), (730, 990)], red, 5)
txt(741, 997, "Raid", 20, white, "lm")
txt(993, 997, "NORTH  ↑", 17, white, "rm")
im = im.resize((1400, 1400), 1)
Path(".test-sandbox/mercy-yard").mkdir(parents=True, exist_ok=True)
im.save(".test-sandbox/mercy-yard/muster-yard-study.png")
im.resize((840, 840), 1).save(".test-sandbox/mercy-yard/study.png")
