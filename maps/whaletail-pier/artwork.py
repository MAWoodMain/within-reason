"""Original overhead artwork for the Whaletail Pier terrain and minimap."""

from math import atan2, cos, pi, sin, tau
from random import Random

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

from board import (
    CELL, COLS, ORIGIN_X, ORIGIN_Z, ROUTE, ROWS, WORLD, deck_distance, surface_mask,
    tide_distance,
)
from scenery import AWNINGS, BOATS

SIZE = 3072
SCALE = SIZE / WORLD
INK = (26, 47, 51)
IVORY = (251, 230, 182)
HONEY = (204, 143, 66)
CORAL = (175, 74, 51)
TEAL = (50, 121, 111)


def mix(rgb, color, amount):
    rgb[:] += (np.array(color, dtype=np.float32) - rgb) * np.asarray(amount, dtype=np.float32)[..., None]


def sea_and_deck():
    rng = np.random.default_rng(860)
    axis = np.arange(SIZE, dtype=np.float32) / SCALE
    x, z = axis[None, :], axis[:, None]
    deck = deck_distance(x, z)
    tide = tide_distance(x, z, deck)
    rgb = np.empty((SIZE, SIZE, 3), dtype=np.float32)
    shelf = np.clip(1 - tide / 700, 0, 1) ** 1.7
    rgb[:] = (14, 72, 102)
    mix(rgb, (15, 112, 137), np.clip(1 - tide / 1900, 0, .72))
    mix(rgb, (60, 151, 146), shelf)
    waves = .5 + .5 * np.sin(z * .039 + np.sin(x * .016) * .7 + np.sin(x * .004 + z * .006) * 1.2)
    wind = .5 + .5 * np.sin(x * .031 - z * .022 + np.sin(x * .006 + z * .009) * 1.3)
    arc = waves ** 11 * wind ** 3
    mix(rgb, (105, 177, 169), arc * (.20 + .2 * shelf))
    swell = np.sin(z * .009 + x * .002 + np.sin(x * .003) * 1.5) * 4
    salt = rng.normal(0, 1.6, (SIZE, SIZE)).astype(np.float32)
    rgb += (swell + salt)[..., None]

    # The edge of the tidal shelf mixes bright sand, broken waves and foam.
    sand = np.clip(-tide / 54, 0, 1)
    sand_wear = (.65 + .35 * waves) * (.95 + .05 * wind)
    mix(rgb, (216, 186, 132), sand * sand_wear)
    for distance, strength, width in ((8, .79, 7), (36, .62, 8), (70, .42, 9), (123, .33, 8), (201, .19, 13)):
        line = tide - distance + 9 * np.sin(x / 21 + z / 39) * wind
        foam = np.exp(-np.square(line / width)) * (.35 + .65 * wind)
        mix(rgb, (229, 247, 211), foam * strength)
    mix(rgb, (77, 99, 91), np.clip(1 - abs(deck - 41) / 39, 0, .82))

    is_deck = deck <= 0
    seam = np.mod(z, 24)
    plank_id = (axis // 24).astype(int)
    plank_tone = rng.uniform(-18, 18, max(plank_id) + 1)[plank_id][:, None]
    joints = np.mod(x + (plank_id[:, None] * 179) % 239, 440)
    grain = (
        np.sin(z * 1.56 + np.sin(x * .021) * .77 + np.sin(z * .21) * 1.9)
        + .45 * np.sin(z * 2.37 + np.sin(x * .053) * .48)
    )
    tone = plank_tone + grain * 2.4 + salt + np.sin(x / 55 + z / 19) * 2
    tone += np.where(seam < 2.8, -16, np.where(seam < 5, 9, 0))
    tone -= np.where(joints < 3, 19, 0)
    wood = np.array((173, 128, 88), dtype=np.float32) + tone[..., None]
    rgb[is_deck] = wood[is_deck]

    # A tall dark blue enamel fascia and thin sunlit brass rail.
    mix(rgb, (33, 64, 71), ((deck <= 0) & (deck > -25)) * .95)
    mix(rgb, (210, 153, 91), ((deck < -24) & (deck > -32)) * .91)
    mix(rgb, (69, 55, 46), ((deck < -34) & (deck > -38)) * .80)
    return Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8))


def shifted(rgb, tone):
    return tuple(max(0, min(255, channel + tone)) for channel in rgb)


def paint_board(image):
    mask = surface_mask()
    rng = Random(95873)
    draw = ImageDraw.Draw(image)
    size = int(CELL * SCALE)
    x0, z0 = round(ORIGIN_X * SCALE), round(ORIGIN_Z * SCALE)
    palette = {"S": (145, 179, 97), "E": (197, 93, 75), "T": (223, 186, 128)}
    road = tuple(palette)

    def lane_planks(x, y, color, row, col):
        for board_y in range(y, y + size, 10):
            left = x - (row * 97 + col * 53 + board_y * 19) % 57
            for start in range(left, x + size, 59):
                lx, rx = max(start, x), min(start + 58, x + size - 1)
                if lx > rx:
                    continue
                by = min(board_y + 9, y + size - 1)
                tone = rng.randrange(-13, 13)
                draw.rectangle((lx, board_y, rx, by), shifted(color, tone))
                draw.line((lx, board_y, rx, board_y), shifted(color, tone + 16))
                draw.line((lx, by, rx, by), shifted(color, tone - 25))
                if rx - lx >= 7:
                    grain_start = rng.randrange(lx, rx - 3)
                    draw.line((grain_start, board_y + 2, rx - 1, board_y + 2), shifted(color, tone - 6))
                for rivet_x in (start + 2, start + 55):
                    if lx < rivet_x < rx:
                        draw.point((rivet_x, board_y + 5), shifted(color, tone - 53))
                        draw.point((rivet_x, board_y + 6), shifted(color, tone + 17))

    for row, codes in enumerate(mask):
        for col, code in enumerate(codes):
            x, y = x0 + col * size, z0 + row * size
            cell = (x, y, x + size - 1, y + size - 1)
            if code in road:
                lane_planks(x, y, palette[code], row, col)
            elif code == "P":
                base = shifted(TEAL, rng.randrange(-9, 10))
                draw.rectangle(cell, (37, 80, 78))
                draw.rounded_rectangle((x + 1, y + 1, x + size - 2, y + size - 2), 5, fill=base)
                draw.line((x + 5, y + 2, x + size - 6, y + 2), shifted(base, 23))
                draw.line((x + 6, y + size - 3, x + size - 6, y + size - 3), shifted(base, -18))
                for i in range(140):
                    dot_x, dot_y = rng.randrange(x + 4, x + size - 4), rng.randrange(y + 4, y + size - 4)
                    draw.point((dot_x, dot_y), shifted(base, rng.randrange(-15, 13)))
                for rx, ry in ((x + 6, y + 6), (x + 73, y + 6), (x + 6, y + 73), (x + 73, y + 73)):
                    draw.ellipse((rx - 1, ry - 1, rx + 1, ry + 1), shifted(base, -27))
                    draw.point((rx, ry - 1), shifted(base, 45))
            else:
                sleeper = (40, 61, 65)
                draw.rectangle(cell, sleeper)
                draw.rounded_rectangle((x + 1, y + 1, x + size - 2, y + size - 2), 5, fill=shifted(sleeper, 7), outline=(67, 87, 86))
                draw.rounded_rectangle((x + 8, y + 8, x + size - 9, y + size - 9), 8, fill=(53, 72, 74), outline=(31, 46, 50), width=3)
                for ry in (y + 12, y + size - 13):
                    for rx in (x + 12, x + size - 13):
                        draw.ellipse((rx - 2, ry - 2, rx + 3, ry + 3), (126, 105, 73))
                        draw.point((rx, ry - 1), (184, 145, 88))

    # Only continuous interfaces get a brass backing strip. The recess remains
    # easy to read against the adjacent pads, including its square corners.
    for row, codes in enumerate(mask):
        for col, code in enumerate(codes):
            if code not in road:
                continue
            x, y = x0 + col * size, z0 + row * size
            edges = (
                ((x, y + 1, x + size - 1, y + 1), mask[row - 1][col]),
                ((x, y + size - 2, x + size - 1, y + size - 2), mask[row + 1][col]),
                ((x + 1, y, x + 1, y + size - 1), codes[col - 1]),
                ((x + size - 2, y, x + size - 2, y + size - 1), codes[col + 1]),
            )
            for line, neighbor in edges:
                if neighbor not in road:
                    draw.line(line, (116, 86, 59), width=4)
                    draw.line(line, (222, 166, 91), width=1)

    def arc_arrow(x, y, angle):
        # Clay stencil with a pale offset stroke, weathered like the boards.
        c, s = cos(angle), sin(angle)
        for offset in (-11, 10):
            shape = ((-9, -20), (5, -20), (21, 0), (5, 20), (-9, 20), (7, 0))
            points = [(x + c * (u + offset) - s * v, y + s * (u + offset) + c * v) for u, v in shape]
            draw.polygon([(px + 1, py + 2) for px, py in points], fill=(245, 211, 158))
            draw.polygon(points, fill=(159, 85, 51))

    for (x, z), (u, v) in zip(ROUTE, ROUTE[1:]):
        distance = abs(u - x) + abs(v - z)
        angle = atan2(v - z, u - x)
        count = max(1, int(distance / 2.8))
        for index in range(count):
            t = (index + 0.5) / count
            arc_arrow(x0 + (x + (u - x) * t) * size, z0 + (z + (v - z) * t) * size, angle)

    # Ferry and ticket booths use low-contrast painted gate stripes. The HUD
    # can layer its own game-state rings directly over the centre of each gate.
    for col, kind in ((1, "S"), (26, "E")):
        x, y = x0 + col * size, z0 + 15 * size
        for stripe in (x + 5, x + size - 10):
            for top in range(y + 7, y + size * 2 - 8, 12):
                draw.line((stripe, top + 4, stripe + 4, top), fill=IVORY, width=2)
        cx, cy = x + size / 2, y + size
        mark = shifted(palette[kind], -31)
        draw.ellipse((cx - 23, cy - 23, cx + 23, cy + 23), outline=mark, width=3)
        draw.ellipse((cx - 18, cy - 18, cx + 18, cy + 18), outline=IVORY, width=2)

    # Narrow gilded lines frame the dark bumper rail and continue through the
    # queueing apron. Everything here is painted into the wood.
    for offset, color in ((5, INK), (9, HONEY), (12, (88, 72, 52))):
        draw.rectangle((x0 - offset, z0 - offset, x0 + COLS * size + offset, z0 + ROWS * size + offset), outline=color, width=2)


def annotate_promenade(surface):
    """Paint weathered woodwork, edge detail, and the sea's scattered whitecaps."""
    rng = Random(86314)
    draw = ImageDraw.Draw(surface)
    for n in range(1480):
        x, y = rng.randrange(SIZE), rng.randrange(SIZE)
        distance = float(deck_distance(np.float32(x / SCALE), np.float32(y / SCALE)))
        if distance < 66:
            continue
        amount = rng.randrange(4, 23)
        length = rng.randrange(4, 27)
        bend = rng.randrange(-4, 5)
        color = shifted(surface.getpixel((x, y)), amount)
        draw.line(((x, y), (x + length // 2, y + bend), (x + length, y + bend // 2)), color, 1)
        if n % 10 == 0:
            draw.line(((x + 2, y + 3), (x + 3 + length // 2, y + 3 + bend)), shifted(color, 6), 1)

    def bollards(x, y):
        for (ex, ey, size, color) in ((3, 4, 8, (73, 56, 43)), (0, 0, 7, INK), (-1, -1, 4, HONEY)):
            draw.ellipse((x + ex - size, y + ey - size, x + ex + size, y + ey + size), fill=color)

    for world_x in range(750, 5500, 124):
        for world_z in (1226, 4914):
            if abs(float(deck_distance(np.float32(world_x), np.float32(world_z)))) < 95:
                bollards(world_x * SCALE, world_z * SCALE)
    for world_z in range(1410, 4780, 124):
        for world_x in (625, 5519):
            bollards(world_x * SCALE, world_z * SCALE)

    # A compass and whaletail painted on the main welcoming pier.
    cx, cy = 3072 * SCALE, 1220 * SCALE
    for radius, color in ((88, (51, 74, 73)), (84, IVORY), (77, (91, 111, 97))):
        draw.ellipse((cx - radius, cy - radius, cx + radius, cy + radius), outline=color, width=2)
    for step in range(16):
        theta = step * tau / 16
        length = 76 if step % 4 == 0 else 49
        tex = cos(theta), sin(theta)
        draw.polygon(
            [(cx + length * tex[0], cy + length * tex[1]),
             (cx - 6 * tex[1], cy + 6 * tex[0]),
             (cx + 6 * tex[1], cy - 6 * tex[0])],
            IVORY if step % 4 == 0 else HONEY,
        )
    draw.ellipse((cx - 49, cy - 49, cx + 49, cy + 49), fill=(37, 76, 82), outline=IVORY, width=2)
    tail = ((-37, -12), (-24, -17), (-10, -12), (0, -8), (10, -12), (24, -17), (37, -12),
            (24, -6), (14, 10), (4, 17), (4, 28), (-4, 28), (-4, 17), (-14, 10), (-24, -6))
    draw.polygon([(cx + x, cy + y) for x, y in tail], fill=IVORY)

    # Ferry embarkation and boarding markings on the outer side of the barrier.
    for x0, z0 in ((4648, 5002), (1442, 5024)):
        x, z = x0 * SCALE, z0 * SCALE
        draw.rounded_rectangle((x - 72, z - 32, x + 72, z + 32), 12, fill=(64, 86, 81), outline=IVORY, width=2)
        for offset in (-48, -18, 12, 42):
            draw.line((x + offset - 7, z - 12, x + offset, z, x + offset - 7, z + 12), (236, 193, 111), 4)


def add_minimap_scenery(image):
    """Draw illustrations aligned with the independent in-engine features."""
    canvas = Image.new("RGBA", image.size)
    shade = Image.new("RGBA", image.size)
    shadow = ImageDraw.Draw(shade)
    out = ImageDraw.Draw(canvas)
    for _kind, x, z, color in AWNINGS:
        x, y = x * SCALE, z * SCALE
        bounds = (x - 71, y - 37, x + 71, y + 37)
        shadow.rounded_rectangle((x - 63, y - 31, x + 90, y + 61), 13, fill=(22, 26, 29, 135))
        out.rounded_rectangle(bounds, 8, fill=INK)
        for index in range(11):
            left = x - 65 + index * 12
            hue = color if index % 2 == 0 else IVORY
            out.rounded_rectangle((left, y - 34, left + 11, y + 34), 3, fill=hue)
            out.rectangle((left + 1, y - 24, left + 10, y - 23), shifted(hue, 21))
            out.rectangle((left + 1, y + 13, left + 10, y + 16), shifted(hue, -22))
        out.line((x - 68, y - 2, x + 68, y - 2), (104, 74, 50), 2)
        out.line((x - 64, y - 1, x + 64, y - 1), (255, 243, 214), 1)

    for _kind, x, z, heading, color in BOATS:
        x, y = x * SCALE, z * SCALE
        angle = heading * tau / 65536
        c, s = cos(angle), sin(angle)

        def move(points):
            return [(x + c * u + s * v, y - s * u + c * v) for u, v in points]

        hull = ((0, -111), (27, -82), (41, -42), (41, 64), (24, 89), (-24, 89), (-41, 64), (-41, -42), (-27, -82))
        for waterline in (11, 5):
            outline = [(u * (1 + waterline / 51), v * (1 + waterline / 130)) for u, v in hull]
            out.line(move((*outline, outline[0])), (180, 224, 201, 125 - waterline * 4), 2)
        shadow.polygon([(u + 10, v + 9) for u, v in move(hull)], fill=(5, 33, 50, 130))
        out.polygon(move(hull), INK)
        out.polygon(move([(u * .91, v * .95) for u, v in hull]), color)
        out.polygon(move([(u * .77, v * .86) for u, v in hull]), (191, 140, 91))
        for plank in range(-60, 73, 8):
            out.line(move(((-28, plank), (28, plank))), (157, 108, 72), 1)
        out.polygon(move(((-28, -41), (28, -41), (28, 26), (-28, 26))), INK)
        out.polygon(move(((-23, -38), (23, -38), (23, 21), (-23, 21))), IVORY)
        for wx in (-18, -5, 8):
            out.polygon(move(((wx, -36), (wx + 10, -36), (wx + 10, -26), (wx, -26))), (52, 106, 116))
        out.line(move(((-24, 11), (24, 11))), color, 5)
        out.line(move(((-22, 68), (22, 68))), color, 5)
        out.line(move(((-29, 28), (-29, 71))), HONEY, 2)
        out.line(move(((29, 28), (29, 71))), HONEY, 2)
    return Image.alpha_composite(Image.alpha_composite(image.convert("RGBA"), shade.filter(ImageFilter.GaussianBlur(5))), canvas).convert("RGB")


def paint_pier():
    surface = sea_and_deck()
    paint_board(surface)
    annotate_promenade(surface)
    return surface, add_minimap_scenery(surface)
