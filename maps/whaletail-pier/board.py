"""World coordinates, lane sweep, and terrain shared by the archive and preview."""

import numpy as np

WORLD = 6144
ORIGIN_X, ORIGIN_Z = 832, 1472
COLS, ROWS, CELL = 28, 20, 160
PLANK_HEIGHT = 64
ROUTE = (
    (1.5, 16), (8, 16), (8, 10), (4, 10), (4, 4), (12, 4), (12, 16),
    (16, 16), (16, 4), (24, 4), (24, 10), (20, 10), (20, 16), (26.5, 16),
)

# (west, north, east, south, corner radius), in elmos. The promenade
# surrounds the board and opens into the ferry dock and two bathing beaches.
DECKS = (
    (576, 1184, 5568, 4960, 168),
    (1196, 836, 2092, 1300, 96),
    (2608, 1004, 3536, 1320, 92),
    (4052, 836, 4948, 1300, 96),
    (3910, 4810, 5194, 5288, 104),
    (4560, 5210, 4778, 5512, 38),
    (1036, 4760, 2124, 5160, 84),
    (1338, 5086, 1546, 5438, 38),
)


def surface_mask():
    """Sweep the centreline into a two-cell road with square outside corners."""
    board = [["P"] * COLS for _ in range(ROWS)]
    for (x0, z0), (x1, z1) in zip(ROUTE, ROUTE[1:]):
        for row in range(1, ROWS - 1):
            for col in range(1, COLS - 1):
                # At bends extend one cell over the centreline in both axes.
                if min(x0, x1) - 1 <= col + 0.5 < max(x0, x1) + 1 and min(z0, z1) - 1 <= row + 0.5 < max(z0, z1) + 1:
                    board[row][col] = "T"
    for row, codes in enumerate(board):
        for col in range(COLS):
            if row in (0, ROWS - 1) or col in (0, COLS - 1):
                codes[col] = "W"
    for row in (15, 16):
        board[row][1] = "S"
        board[row][COLS - 2] = "E"
    return tuple("".join(row) for row in board)


def signed_rectangle(x, z, box):
    west, north, east, south, corner = box
    dx = abs(x - (west + east) / 2) - ((east - west) / 2 - corner)
    dz = abs(z - (north + south) / 2) - ((south - north) / 2 - corner)
    return np.hypot(np.maximum(dx, 0), np.maximum(dz, 0)) + np.minimum(np.maximum(dx, dz), 0) - corner


def deck_distance(x, z):
    distance = np.asarray(signed_rectangle(x, z, DECKS[0]))
    for box in DECKS[1:]:
        np.minimum(distance, signed_rectangle(x, z, box), out=distance)
    return distance


def tide_distance(x, z, deck):
    """A broad tidal shelf with two irregular sand spits and a ferry channel."""
    west_spit = np.hypot((x - 750) / 1.3, (z - 900) / 0.7) - 440
    east_spit = np.hypot((x - 5502) / 1.05, (z - 4788) / 1.75) - 450
    distance = np.minimum(deck - 128, np.minimum(west_spit, east_spit))
    perturbation = 33 * np.sin(x / 148 + z / 412) + 19 * np.sin(z / 88 - x / 166)
    return distance + perturbation


def elevation():
    grid = np.arange(0, WORLD + 1, 8, dtype=np.float32)
    x, z = grid[None, :], grid[:, None]
    deck = deck_distance(x, z)
    tide = tide_distance(x, z, deck)
    bed = np.clip(6 - tide * 0.17, -115, 12)
    # The playable board and apron remain entirely flat; steep sides stand in
    # for the low sea wall under the decking.
    skirt = np.clip(1 - deck / 70, 0, 1)
    return bed + (PLANK_HEIGHT - bed) * skirt


def basic_chart():
    """Flat-textured engineering build used to test delivery independently."""
    from PIL import Image, ImageDraw

    size = 1536
    grid = np.arange(size, dtype=np.float32) * WORLD / size
    deck = deck_distance(grid[None, :], grid[:, None])
    colors = np.where(deck[:, :, None] < 0, (169, 136, 97), (18, 81, 106))
    image = Image.fromarray(colors.astype(np.uint8))
    draw = ImageDraw.Draw(image)
    palette = {"T": "#eac38a", "S": "#a7cb76", "E": "#e68169", "P": "#438d81", "W": "#273f4a"}
    factor = size / WORLD
    for row, codes in enumerate(surface_mask()):
        for col, code in enumerate(codes):
            x, z = (ORIGIN_X + col * CELL) * factor, (ORIGIN_Z + row * CELL) * factor
            draw.rectangle((x, z, x + CELL * factor - 1, z + CELL * factor - 1), fill=palette[code])
    return image
