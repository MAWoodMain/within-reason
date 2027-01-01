"""Texture atlas shared by the Union's production lines."""
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT.parents[2] / '.test-sandbox' / 'union-studio'
CACHE.mkdir(parents=True, exist_ok=True)
MAPS = 'zzz_union_1.png', 'zzz_union_2.png'

# sRGB, emissive, gloss
PAINT = {
    'teal': ('08898c', 0, 40), 'ivory': ('efe5cf', 0, 35),
    'yellow': ('ffc31f', 0, 39), 'black': ('161920', 0, 30),
    'steel': ('667381', 0, 70), 'dark': ('303f48', 0, 42),
    'chrome': ('c6d4dd', 0, 124), 'rubber': ('221f22', 0, 3),
    'team': ('ffc323', 0, 34), 'amber': ('ffaa21', 186, 5),
    'cyan': ('56ffff', 160, 5), 'red': ('fc3820', 5, 26),
    'orange': ('ff6211', 6, 20), 'copper': ('cf7439', 0, 88),
    'glass': ('073a4c', 12, 120), 'white': ('fefff4', 8, 32),
    'hazard': ('ffbd09', 0, 30),
}
SLOTS = 8, 4

if __name__ == '__main__':
    import numpy as np
    from PIL import Image

    rng = np.random.default_rng(46)
    side = 128
    diffuse = np.zeros((SLOTS[1]*side, SLOTS[0]*side, 4), dtype=np.uint8)
    masks = diffuse.copy()
    masks[:, :, 3] = 255
    y, x = np.indices((side, side))
    for i, (paint, (color, light, gloss)) in enumerate(PAINT.items()):
        r, c = divmod(i, SLOTS[0])
        rect = np.s_[r*side:r*side+side, c*side:c*side+side]
        rgb = np.broadcast_to(list(bytes.fromhex(color)), (side, side, 3)).copy()
        if paint == 'hazard':
            rgb[(x + y/4) % 24 < 12] = (24, 22, 18)
        # Subtle uneven edge wear. Keep the outer few pixels as UV bleed.
        edge = np.minimum.reduce((x, y, 127-x, 127-y))
        wear = rng.normal(0, 3, edge.shape) + rng.normal(0, 1.7, (side, 1))
        if not light and paint != 'rubber':
            wear += 20 * np.exp(-abs(edge - 8)/1.8) - 10 * np.exp(-abs(edge - 12)/3.5)
            chips = (edge < 13) & (rng.random(edge.shape) > .96)
            rgb[chips] = (115, 128, 135)
        diffuse[rect][:, :, :3] = np.clip(rgb + wear[..., None], 0, 255)
        diffuse[rect][:, :, 3] = 255 if paint == 'team' else 0
        masks[rect][:, :, :2] = light, gloss
    (ROOT / 'unittextures').mkdir(exist_ok=True)
    for image, name in zip((diffuse, masks), MAPS):
        Image.fromarray(image).save(ROOT / 'unittextures' / name)

# Source, display title, radius, height, midpoint
UNITS = {
    'foreman': ('heroart', 'The Foreman', 21, 33, 16.5),
    'roomba': ('seaart', 'Roomba of Doom', 9, 8, 4),
    'toaster': ('groundart', 'The Toaster', 20, 24, 12),
    'spin': ('groundart', 'Spin Cycle', 21, 28, 14),
    'fridge': ('groundart', 'Cold Reception', 27, 35, 17.5),
    'fryer': ('seaart', 'Air Fryer', 22, 22, 11),
    'dishwasher': ('seaart', 'The Dishwasher', 40, 38, 13),
    'blender': ('heroart', 'The Industrial Blender', 56, 100, 50),
    'rad': ('bellart', 'Doorbell', 58, 115, 57.5),
    'mex': ('metalart', 'Scrap Magnet', 32, 33, 16.5),
    'moho': ('metalart', 'Scrap Crusher', 48, 70, 35),
    'makr': ('metalart', 'Coin Return', 29, 40, 20),
    'mmkr': ('metalart', 'Mint', 43, 55, 27.5),
    'mstor': ('metalart', 'Bulk Bin', 42, 61, 30.5),
    'estor': ('metalart', 'Power Bank', 28, 34, 17),
    'drag': ('metalart', 'Doorstop', 22, 22, 11),
    'solar': ('powerart', 'Sun Lounger', 40, 43, 16),
    'win': ('powerart', 'Ceiling Fan', 24, 84, 18),
    'advsol': ('powerart', 'Tanning Bed', 27, 32, 10),
    'geo': ('powerart', 'Heat Pump', 38, 51, 20),
    'fus': ('powerart', 'Kettle', 56, 64, 25),
    'afus': ('powerart', 'Boiler Room', 65, 85, 32),
    'tide': ('waterart', 'Water Wheel', 26, 26, 13),
    'fmkr': ('waterart', 'Change Machine', 26, 26, 13),
    'uwms': ('waterart', 'Watertight Bin', 40, 38, 19),
    'uwes': ('waterart', 'Marine Battery', 38, 23, 11.5),
    'uwfus': ('waterart', 'Immersion Heater', 50, 40, 20),
    'uwmme': ('waterart', 'Sump Pump', 39, 42, 21),
    'uwmmm': ('waterart', 'Desalinator', 44, 38, 19),
    'nanotc': ('waterart', 'Tool Rack', 23, 32, 16),
    'nanotcplat': ('waterart', 'Pontoon Workshop', 30, 50, 25),
    'lab': ('lineart', 'Small Appliances', 50, 34, 17),
    'vp': ('lineart', 'White Goods', 54, 40, 20),
    'ap': ('lineart', 'Ventilation Works', 74, 48, 24),
    'sy': ('lineart', 'Sink Works', 53, 54, 21),
    'alab': ('lineart', 'Power Tools', 80, 75, 37.5),
    'avp': ('lineart', 'Cold Chain', 80, 78, 39),
    'aap': ('lineart', 'Convection Works', 80, 68, 34),
    'asy': ('lineart', 'Pressure Works', 103, 64, 22),
    'shltx': ('lineart', 'Test Kitchen', 108, 114, 57),
}
