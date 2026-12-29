"""Heights at each 8-elmo Recoil vertex and the geometry used to paint them."""

import numpy as np
from PIL import Image, ImageDraw, ImageFilter


def clamp(x):
    return np.clip(x, 0, 1)


def smooth(x):
    t = clamp(x)
    return t * t * (3 - 2 * t)


class Yard:
    def __init__(self, number, layout):
        self.id = number
        self.name = layout["name"]
        self.w, self.h = layout["w"], layout["h"]
        self.sites = {k: tuple(v) for k, v in layout.items() if isinstance(v, list)}
        s, t, a, b, c, d, e, p, q = [
            self.sites[k]
            for k in ("start1", "start2", "a", "b", "c", "d", "e", "raid1", "raid2")
        ]
        self.routes, self.rails, self.aprons, self.pads, self.mines = [], [], [], [], []
        self.size = (self.w // 8 + 1, self.h // 8 + 1)
        rng = np.random.default_rng(600 + number)

        def noise(n):
            tex = Image.fromarray(
                rng.normal(size=(round(n * self.h / self.w), n)).astype("f")
            )
            return np.asarray(tex.resize(self.size, Image.Resampling.BICUBIC))

        z, x = np.mgrid[: self.size[1], : self.size[0]].astype("f") * 8
        n1, n2, n3, n4 = noise(8), noise(23), noise(70), noise(250)
        self.grain = n1 * 0.44 + n2 * 0.36 + n3 * 0.31 + n4 * 0.6
        self.base = 74
        self.aprons = [(*s, 396), (*t, 396)]
        self.pads = [(*point, 192) for point in (a, b, c)]
        self.expansion = []
        if number == 1:
            self.routes = [
                [(680, 2820), d, (3416, 2820)],
                [(680, 2820), a, (680, 1060), e, (3416, 1060), b, (3416, 2820)],
                [p, (1300, 660), (900, 1060)],
                [q, (2796, 660), (3196, 1060)],
                [c, e],
            ]
            self.rails = [[(u, 2820), (u, 4096)] for u in (1920, 2048, 2176)]
            self.rails += [[(u, 0), (u, 1060)] for u in (1920, 2048, 2176)]
            self.aprons = [(*s, 364), (*t, 364)]
            self.expansion = [
                (980, 2570),
                (3116, 2570),
                (1120, 1340),
                (2976, 1340),
                (380, 2130),
                (3716, 2130),
            ]
        else:
            self.district()
        for u, v in (s, t):
            self.mines.extend(
                [(u - 272, v + 222), (u + 272, v + 222), (u + 248, v - 250)]
            )
        self.mines.extend(self.expansion)
        self.mines = [(round(u / 16) * 16, round(v / 16) * 16) for u, v in self.mines]
        self.rock = self.outcrops()
        self.height = self.base + self.rock * (
            184 + n1 * 40 + n2 * 34 + n3 * 15 + n4 * 9
        )
        if number == 1:
            # Sealed hot/cold reservoirs. The deck rims end well before the roads.
            radius = np.minimum(
                np.hypot(x - 1712, z - 1856), np.hypot(x - 2384, z - 1856)
            )
            shade = smooth((radius - 327) / 51)
            self.height = self.height * shade + (1 - shade) * (
                80 + 96 * smooth((radius - 200) / 36)
            )
        else:
            self.relief(x, z, n1, n2)

    def outcrops(self):
        mask = Image.new("L", self.size, 255)
        pen = ImageDraw.Draw(mask)

        def clear(x, z, r):
            pen.rectangle(((x - r) // 8, (z - r) // 8, (x + r) // 8, (z + r) // 8), 0)

        for x, z, r in self.aprons:
            clear(x, z, r + 216)
        for route in self.routes:
            pen.line(
                [(x // 8, z // 8) for x, z in route],
                0,
                116 if self.id != 8 else 166,
                joint="curve",
            )
        for point in self.sites.values():
            clear(*point, 532 if self.id != 8 else 714)
        for point in self.mines:
            clear(*point, 336)
        return np.asarray(mask.filter(ImageFilter.GaussianBlur(12)), dtype="f") / 255

    def validate(self):
        for key, point in list(self.sites.items()) + [("metal", v) for v in self.mines]:
            x, z = (round(i / 8) for i in point)
            r = 8 if key == "metal" else 15
            patch = self.height[z - r : z + r + 1, x - r : x + r + 1]
            if self.id == 4 and key in ("b", "e"):
                assert patch.max() < -32, (self.name, key, "water too shallow")
            else:
                assert patch.min() > 0 and np.ptp(patch) < 4, (
                    self.name,
                    key,
                    point,
                    patch.min(),
                    patch.max(),
                )

    def district(self):
        s, t, a, b, c, d, e, p, q = [
            self.sites[k]
            for k in ("start1", "start2", "a", "b", "c", "d", "e", "raid1", "raid2")
        ]
        if self.id == 2:
            self.routes = [
                [s, d, (660, 1970), (1720, 1060), a, (3990, 1060), c],
                [t, d, (2120, 3110), b, (4510, 3110), (5330, 2270), c],
                [p, (1720, 1060)],
                [q, (4510, 3110)],
                [(3990, 1060), e, (4510, 3110)],
            ]
            self.rails = self.routes[:2]
            self.expansion = [
                (1100, 1990),
                (1840, 1480),
                (2250, 2780),
                (3780, 2750),
                (3800, 1320),
                (4600, 880),
                (4770, 2210),
                (5560, 1160),
            ]
        elif self.id == 3:
            self.routes = [
                [s, (1030, 3720), a, (1030, 1070), c, (4090, 1070), b, (4090, 3720), t],
                [(1030, 3720), d, (4090, 3720)],
                [p, a],
                [q, b],
                [c, e],
            ]
            self.pads.append((*d, 192))
            self.expansion = [
                (1560, 3400),
                (3560, 3400),
                (680, 2900),
                (4440, 2900),
                (1340, 1720),
                (3780, 1720),
                (1810, 800),
                (3310, 800),
            ]
        elif self.id == 4:
            self.routes = [
                [s, (750, 1170)],
                [t, (760, 5280)],
                [p, c, (7330, 3072), d, q],
            ]
            self.pads = [(*a, 160), (*c, 224), (*d, 224)]
            self.expansion = [
                (576, 1500),
                (1056, 1260),
                (460, 4440),
                (870, 4860),
                (6890, 2480),
                (7520, 2230),
                (7010, 3790),
                (7580, 4120),
            ]
        elif self.id == 5:
            self.routes = [
                [s, (1450, 740), a, (3820, 740), p],
                [t, (1450, 3356), b, (3820, 3356), q],
                [(1450, 740), d, (1450, 3356)],
                [s, d, c, e, p],
                [t, d],
                [e, q],
            ]
            self.expansion = [
                (2190, 880),
                (2240, 580),
                (2190, 3216),
                (2240, 3516),
                (3330, 2130),
                (3350, 610),
                (3350, 3486),
                (2150, 1920),
            ]
        elif self.id == 6:
            self.routes = [
                [s, (1200, 3720), a, p],
                [t, (4944, 3720), b, q],
                [(1200, 3720), d, (4944, 3720)],
            ]
            self.aprons += [(*c, 436)]
            self.expansion = [
                (1490, 3980),
                (4654, 3980),
                (720, 2540),
                (5424, 2540),
                (1620, 2280),
                (4524, 2280),
                (2680, 800),
                (3450, 1100),
            ]
        elif self.id == 7:
            self.routes = [
                [s, (4160, 1230), a, c, b, (4160, 3890), t],
                [s, e, (2950, 2560), c],
                [p, a],
                [q, b],
                [c, (1510, 1930), (2560, 540), d],
            ]
            self.rails = [self.routes[-1]]
            self.expansion = [
                e,
                (4620, 2690),
                (3370, 2110),
                (3740, 1250),
                (3740, 3870),
                (1550, 2460),
                (2910, 1160),
                (2910, 3960),
            ]
        elif self.id == 8:
            self.routes = [[s, e, c, a, d, b, c], [t, e], [p, a], [q, b]]
            self.aprons += [(*c, 426), (*d, 448)]
            self.rails = [[s, e, c, a], [c, b]]
            self.expansion = [
                (1510, 4270),
                (2900, 4770),
                (3720, 3460),
                (2960, 2600),
                (3830, 1700),
                (5460, 3590),
                (6210, 4520),
                (4880, 4320),
            ]
        elif self.id == 9:
            self.routes = [
                [s, (1190, 4500), a, (1190, 1710), c, (4954, 1710), b, (4954, 4500), t],
                [a, d, b],
                [c, d, e, (3072, 5260)],
                [p, a],
                [q, b],
                [a, e, b],
            ]
            self.rails = self.routes[:3]
            self.aprons += [(*point, 392) for point in (a, b, c)]
            self.pads.append((*d, 192))
            self.expansion = [
                (1600, 2390),
                (4544, 2390),
                (1550, 4120),
                (4594, 4120),
                (2260, 1750),
                (3884, 1750),
                (2330, 3670),
                (3814, 3670),
            ]

    def relief(self, x, z, n1, n2):
        if self.id == 2:
            river = 2650 + (z - 1060) * 530 / 2050 + n2 * 22
            gorge = smooth((400 - abs(x - river)) / 160)
            deck = smooth((np.minimum(abs(z - 1060), abs(z - 3110)) - 395) / 115)
            self.height = self.height * (1 - gorge * deck) - 86 * gorge * deck
        elif self.id == 3:
            canal = (
                smooth((520 - abs(x - 2560)) / 100)
                * smooth((z - 1740) / 145)
                * smooth((3180 - z) / 110)
            )
            self.height = self.height * (1 - canal) - 62 * canal
        elif self.id == 4:
            # Low-gradient shoals for tracked amphibious units on both beaches.
            west = 1515 + 58 * np.sin(z / 630) + 26 * n1
            east = 6440 + 130 * np.cos(z / 680) + 28 * n1
            depth = -61 + 5 * np.sin(z / 1320) + 3 * n1
            dry = np.maximum(
                smooth((west - x + 318) / 620), smooth((x - east + 318) / 620)
            )
            island = smooth((640 - np.hypot(x - 3280, z - 980) + 20 * n2) / 312)
            self.height = (
                np.maximum(dry, island) * 27 + (1 - np.maximum(dry, island)) * depth
            )
            self.rock *= smooth((550 - np.minimum(x, 8192 - x)) / 280)
            self.height += self.rock * dry * 132
            self.rock *= dry
        elif self.id == 5:
            self.height += (
                104 * smooth((abs(z - 2048) - 412) / 670) * smooth((x - 1200) / 830)
            )
        elif self.id == 6:
            self.height += 90 * smooth((3500 - z) / 832)
            cut = smooth((1300 - abs(x - 3072)) / 240) * smooth((3180 - z) / 285)
            mesa = smooth((912 - np.hypot(x - 3072, z - 940)) / 184)
            self.height = (self.height * (1 - cut) - 94 * cut) * (1 - mesa) + 190 * mesa
        elif self.id == 7:
            self.height += (
                90 * smooth((abs(z - 2560) - 560) / 560) * smooth((4800 - x) / 640)
            )
        elif self.id == 8:
            for distance in [
                x + z - 1160,
                8192 - x + z - 880,
                8192 - x + 6144 - z - 684,
            ]:
                cut = smooth((-distance + 50 * n1) / 315)
                self.height = (1 - cut) * self.height - 74 * cut
        elif self.id == 9:
            # Water beyond the embankment, with dry bridges into the raid gates.
            radius = np.hypot(x - 3072, z - 3072)
            water = smooth((radius - 2780) / 130) * (1 - smooth((radius - 2970) / 155))
            bridges = smooth((abs(z - 3072) - 840) / 230) * smooth(
                (abs(x - 3072) - 1490) / 234
            )
            water *= 1 - bridges
            self.height = (1 - water) * self.height - 48 * water
