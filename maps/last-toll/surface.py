"""Paint districts in world coordinates, with ore seams visible at tactical zoom."""

from math import cos, hypot, pi, sin
import random

import numpy as np
from PIL import Image, ImageDraw


# Local geology, from rusted uplands to the salt flats and lower foundry.
ROCK = [
    (124, 79, 57),
    (133, 105, 78),
    (135, 83, 51),
    (152, 132, 92),
    (88, 91, 98),
    (150, 130, 110),
    (110, 91, 85),
    (111, 59, 44),
    (91, 99, 93),
]
INK, BRONZE, IVORY = "#292b2b", "#a77449", "#f3c57a"


def geology(yard):
    dz, dx = np.gradient(yard.height, 8)
    sun = (0.82 + dx * 0.47 + dz * 0.47) / (1 + dx**2 + dz**2) ** 0.5
    ochre = np.array(ROCK[yard.id - 1], dtype="f")
    shade = (0.78 + 0.60 * sun + yard.grain * 0.15) * (1 - 0.34 * yard.rock)
    surface = shade[..., None] * ochre
    sea = np.clip((24 - yard.height) / 95, 0, 1)[..., None]
    tidal = (1 - sea) * [184, 158, 106] + sea * [43, 86, 88]
    surface = np.where(
        yard.height[..., None] < 24,
        tidal * (0.94 + yard.grain[..., None] * 0.1),
        surface,
    )
    return Image.fromarray(np.clip(surface, 6, 236).astype("uint8")).resize(
        (yard.w, yard.h), Image.Resampling.BICUBIC
    )


def paint(yard):
    surface = geology(yard)
    draw = ImageDraw.Draw(surface, "RGBA")
    rng = random.Random(617 + yard.id)

    def ring(x, z, r, color, border=None, width=1):
        draw.ellipse((x - r, z - r, x + r, z + r), color, border, width)

    def strip(route, width, color):
        draw.line(route, color, width, joint="curve")
        for x, z in route:
            ring(x, z, width // 2, color)

    def pave(x, z, r):
        draw.rectangle((x - r - 5, z - r - 5, x + r + 5, z + r + 5), INK, BRONZE, 4)
        for i in range(x - r, x + r, 96):
            for j in range(z - r, z + r, 96):
                tone = rng.randrange(85, 107)
                draw.rectangle(
                    (i, j, min(i + 93, x + r), min(j + 93, z + r)),
                    (tone, tone - 4, tone - 9),
                    "#746755",
                    2,
                )
                for p in (i + 8, min(i + 84, x + r - 8)):
                    for q in (j + 8, min(j + 84, z + r - 8)):
                        ring(p, q, 3, "#494741")

    def caution(x, z, width):
        draw.rectangle((x, z, x + width, z + 20), INK)
        for i in range(x, x + width - 26, 32):
            draw.polygon(
                [(i, z), (i + 13, z), (i + 27, z + 20), (i + 14, z + 20)], "#d99c40"
            )

    def sleepers(route):
        for (x, z), (a, b) in zip(route, route[1:]):
            length = hypot(a - x, b - z)
            if not length:
                continue
            u, v = (a - x) / length, (b - z) / length
            for s in range(0, int(length), 24):
                p, q = x + s * u, z + s * v
                draw.line(
                    (p - v * 44, q + u * 44, p + v * 44, q - u * 44), "#372d26", 11
                )
            for shift in (-29, 29):
                line = (x - v * shift, z + u * shift, a - v * shift, b + u * shift)
                draw.line(line, "#231f1d", 12)
                draw.line(line, "#ad9981", 5)

    def vat(x, z, hot):
        for r, color in [
            (300, INK),
            (284, BRONZE),
            (231, "#463b31"),
            (209, "#992f16" if hot else "#194c51"),
        ]:
            ring(x, z, r, color)
        for i in range(40):
            u, v = cos(i * pi / 20), sin(i * pi / 20)
            draw.line((x + 227 * u, z + 227 * v, x + 279 * u, z + 279 * v), INK, 14)
            ring(x + 256 * u, z + 256 * v, 5, IVORY)
        for i in range(70, 210, 28):
            ring(x, z, i, None, "#f99c31" if hot else "#4f9392", 6)
        ring(x, z, 69, INK, BRONZE, 8)

    def conduit(points, color=BRONZE):
        for width, tone in [(58, INK), (44, color), (12, "#dcad75")]:
            strip(points, width, tone)
        for (x, z), (a, b) in zip(points, points[1:]):
            count = int(hypot(a - x, b - z) / 150)
            for j in range(1, count):
                p, q = x + (a - x) * j / count, z + (b - z) * j / count
                ring(p, q, 29, INK)
                ring(p, q, 22, color)

    # Industrial traces are ground paint. Keep every crossing level and leave
    # intact room for players to choose the footprint of their own factories.
    if yard.id == 1:
        for z in (1610, 2102):
            conduit([(995, z), (3101, z)])
        for x in (680, 3416):
            sleepers([(x - 220, 1220), (x - 220, 2650)])
            sleepers([(x + 220, 1220), (x + 220, 2650)])
    elif yard.id == 2:
        for x, z in [yard.sites["a"], yard.sites["b"]]:
            for v in (-220, 220):
                conduit([(x - 570, z + v), (x + 570, z + v)])
                for offset in (-500, -100, 300):
                    caution(x + offset, z + v - 10, 200)
    elif yard.id == 3:
        for x in (1830, 3290):
            conduit([(x, 3700), (x, 1250), (2560, 1250)])
            for z in (1940, 2950):
                ring(x, z, 150, INK, BRONZE, 17)
                for r in (32, 64, 98, 120):
                    ring(x, z, r, None, "#53847b", 7)
        for z in (1780, 3110):
            for x in (2080, 2560):
                caution(x, z, 480)
    elif yard.id == 4:
        for x, z in [(1240, 2860), (1240, 3180), (6820, 4420), (6820, 1270)]:
            for offset in (-38, 38):
                conduit(
                    [(x, z + offset), (x + (530 if x < 3000 else -530), z + offset)]
                )
        # Inlaid lead line inscribed on the strait floor at the crossing.
        for x in range(1700, 6500, 148):
            ring(x, 4990 + sin(x / 590) * 410, 23, None, "#b2a67b", 7)
    elif yard.id == 5:
        for r in range(275, 910, 94):
            ring(2650, 2048, r, None, "#464951", 15)
            ring(2650, 2048, r - 9, None, "#b09a78", 4)
    elif yard.id == 6:
        for r in (560, 606):
            ring(3072, 940, r, None, INK, 14)
        for x in (1540, 4604):
            for z in range(2100, 3440, 90):
                caution(x - 90, z, 180)
        for i in range(11):
            draw.rectangle((3024, 3990 + 83 * i, 3120, 4020 + 83 * i), "#dec692")
    elif yard.id == 7:
        for offset in range(3):
            sleepers([(870, 2450 + offset * 110), (1650, 2450 + offset * 110)])
        for z in (860, 3570):
            for x in (2030, 2380):
                caution(x - 140, z, 280)
    elif yard.id == 8:
        for i in (-1, 1):
            conduit(
                [
                    (3240 + i * 246, 1370),
                    (3310 + i * 246, 3910 - i * 246),
                    (6350, 3950 - i * 246),
                ],
                "#bc552c",
            )
            vat(2500, 3920 + i * 386, True)
    elif yard.id == 9:
        for radius in (716, 778):
            ring(3072, 3072, radius, None, INK, 28)
            ring(3072, 3072, radius, None, BRONZE, 16)
        for x, z in (yard.sites[k] for k in ("a", "b", "c")):
            for offset in (-420, 420):
                conduit([(x + offset, z - 280), (x + offset, z + 280)], "#497571")
    for x, z, r in yard.aprons:
        pave(x, z, r)
    for width, color in [
        (326, INK),
        (314, BRONZE),
        (298, "#574e43"),
        (260, "#726c61"),
        (164, "#59564e"),
        (96, "#665d51"),
    ]:
        for road in yard.routes:
            strip(road, width, color)
    for road in yard.routes:
        for (x, z), (a, b) in zip(road, road[1:]):
            length = hypot(a - x, b - z)
            if not length:
                continue
            u, v = (a - x) / length, (b - z) / length
            for s in range(90, int(length) - 90, 92):
                draw.line(
                    (x + s * u, z + s * v, x + (s + 39) * u, z + (s + 39) * v),
                    "#b9a37b",
                    6,
                )
    for route in yard.rails:
        sleepers(route)
    for x, z, radius in yard.pads:
        pave(x, z, radius)
        for delta in (-radius, radius - 20):
            caution(x - 128, z + delta, 256)
        ring(x, z, radius - 34, "#494940", "#212522", 13)
        ring(x, z, radius - 57, None, "#bc9357", 7)
        for i in range(8):
            t = i * pi / 4
            ring(
                x + cos(t) * (radius - 41), z + sin(t) * (radius - 41), 8, IVORY, INK, 2
            )
    if yard.id == 1:
        for x, hot in [(1712, False), (2384, True)]:
            pave(x, 1856, 328)
            vat(x, 1856, hot)
            caution(x - 128, 1536, 256)
            caution(x - 128, 2150, 256)

    # Baked mineral seams have no collision hulls or reclaimable value.
    for x, z in yard.mines:
        ring(x, z, 57, "#473b30", "#242923", 7)
        ring(x, z, 47, "#5a5042", "#bea66f", 4)
        for i in range(6):
            angle = i * pi / 3
            p, q = x + cos(angle) * 29, z + sin(angle) * 29
            ring(p, q, 15, "#83998c", "#161d20", 4)
            ring(p - 3, q - 3, 6, "#b1e0cb")
        ring(x, z, 18, "#95beaa", "#304d4a", 5)

    # Reuse the same wear across tile boundaries to keep the map cache small.
    rng = np.random.default_rng(yard.id)
    flecks = rng.normal(0, 4, (256, 256)).astype(np.int16)
    for top in range(0, yard.h, 256):
        block = np.array(surface.crop((0, top, yard.w, top + 256)), dtype=np.int16)
        block += np.tile(flecks, (1, yard.w // 256))[..., None]
        surface.paste(Image.fromarray(np.clip(block, 0, 255).astype("uint8")), (0, top))
    chart = surface.resize(
        (1024, round(1024 * yard.h / yard.w)), Image.Resampling.LANCZOS
    )
    return surface, chart
