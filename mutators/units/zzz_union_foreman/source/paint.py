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
    'ck': ('builderart', 'Handyman', 20, 30, 15),
    'ack': ('builderart', 'Electrician', 16, 35, 17.5),
    'rectr': ('builderart', 'Defibrillator', 20, 32, 16),
    'cv': ('builderart', 'Tow Truck', 26, 30, 15),
    'acv': ('builderart', 'Mechanic', 24, 43, 21.5),
    'ca': ('builderart', 'Ceiling Hoist', 16, 11, 4),
    'aca': ('builderart', 'Service Drone', 20, 14, 4),
    'cs': ('builderart', 'Deckhand', 26, 33, 5),
    'acsub': ('builderart', 'Diver', 26, 32, 7),
    'pw': ('botart', 'Hair Dryer', 17, 30, 15.0),
    'rock': ('botart', 'Staple Gun', 17, 28, 14.0),
    'ham': ('botart', 'Soda Siphon', 17, 30, 15.0),
    'jeth': ('botart', 'Air Filter', 17, 30, 15.0),
    'war': ('botart', 'Nail Gun', 18, 32, 16.0),
    'fast': ('botart', 'Milk Frother', 22, 40, 20.0),
    'zeus': ('botart', 'Live Wire', 20, 36, 18.0),
    'fido': ('botart', 'Tennis Server', 18, 32, 16.0),
    'snipe': ('botart', 'Laser Pointer', 24, 44, 22.0),
    'aak': ('botart', 'Air Purifier', 18, 32, 16.0),
    'spid': ('botart', 'Circuit Breaker', 17, 19, 9.5),
    'fav': ('truckart', 'Roller Skate', 15, 18, 8),
    'art': ('truckart', 'Potato Cannon', 22, 24, 12),
    'janus': ('truckart', 'Twin Tub', 19, 19, 8),
    'sam': ('truckart', 'Leaf Blower', 24, 28, 14),
    'pincer': ('truckart', 'Wet Vac', 20, 21, 10),
    'croc': ('truckart', 'Drain Cleaner', 33, 30, 15),
    'mart': ('truckart', 'Canning Machine', 27, 23, 11),
    'merl': ('truckart', 'Bottle Rocket', 34, 33, 15),
    'york': ('truckart', 'Dust Collector', 23, 31, 15),
    'seer': ('truckart', 'Scanner', 21, 30, 15),
    'peep': ('airart', 'Webcam', 20, 10.2, 3),
    'fig': ('airart', 'Desk Fan', 18, 8, 0),
    'thund': ('airart', 'Bread Dropper', 21, 16, 10),
    'atlas': ('airart', 'Laundry Basket', 28, 23, 12),
    'kam': ('airart', 'Coffee Grinder', 18, 15, 6),
    'pnix': ('airart', 'Carpet Cleaner', 25, 13, 5),
    'lance': ('airart', 'Harpoon', 25, 12, 2),
    'hawk': ('airart', 'Turbo Fan', 18, 9, 3),
    'awac': ('airart', 'Smoke Detector', 20, 10, 4),
    'decade': ('fleetart', 'Sprinkler', 25, 14, 5),
    'pt': ('fleetart', 'Mist Collector', 22, 10, 5),
    'pship': ('fleetart', 'Power Washer', 30, 22, 5),
    'sub': ('fleetart', 'Plunger', 16, 16, 7),
    'subk': ('fleetart', 'Pool Cleaner', 18, 19, 0),
    'crus': ('fleetart', 'Deep Clean', 45, 35, 5),
    'aas': ('fleetart', 'Extractor Hood', 27, 30, 5),
    'bats': ('fleetart', 'Water Hammer', 46, 40, 18),
    'mship': ('fleetart', 'Fire Hose', 38, 50, 7),
    'llt': ('towerart', 'Night Light', 38, 78, 35),
    'rl': ('towerart', 'Fly Swatter', 34, 64, 27),
    'hlt': ('towerart', 'Floodlight', 38, 96, 26),
    'guard': ('towerart', 'Pressure Cooker', 32, 36, 17),
    'flak': ('towerart', 'Bug Zapper', 25, 54, 15),
    'brtha': ('towerart', 'Complaint Department', 58, 88, 42),
    'fhlt': ('towerart', 'Lighthouse', 42, 64, 28),
    'frt': ('towerart', 'Salt Shaker', 40, 60, 30),
    'fflak': ('towerart', 'Pepper Mill', 27, 41, 15),
    'tl': ('towerart', 'Drain Snake', 23, 7, 0),
    'atl': ('towerart', 'Garbage Disposal', 24, 15, 1),
    'arad': ('signalart', 'Switchboard', 43, 80, 40),
    'jamt': ('signalart', 'White Noise', 44, 82, 41),
    'frad': ('signalart', 'Baby Monitor', 32, 59, 24.5),
    'ason': ('signalart', 'Fish Finder', 28, 53, 24),
    'gate': ('signalart', 'Splash Guard', 31, 37, 18.5),
    'amd': ('signalart', 'Smoke Alarm', 44, 78, 39),
    'silo': ('signalart', 'Final Notice', 56, 80, 37),
    'banth': ('apexart', 'Steam Iron', 51, 96, 44),
    'vang': ('apexart', 'Food Processor', 45, 62, 30),
}
