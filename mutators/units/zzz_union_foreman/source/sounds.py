"""Rebuild the Union appliance bank with python3 and NumPy.

The command panel uses sprung switches and short piezo chirps. Selection
adds the machine itself. Weapon transients follow actual burst timing.
No external recordings or samples are required.
"""

from pathlib import Path
import wave

import numpy as np


RATE = 44100
OUT = Path(__file__).resolve().parents[1] / "sounds"


class Clip:
    def __init__(self, name, seconds):
        self.name = name
        self.rng = np.random.default_rng(list(name.encode()))
        self.t = np.arange(round(seconds * RATE)) / RATE
        self.mix = np.zeros_like(self.t)

    def tone(self, at, pitch, gain, decay, sweep=0, rise=.001, glide=.03, flutter=0):
        # Integrate a motor's changing speed. Flutter follows the drive belt.
        t = np.maximum(self.t - at, 0)
        phase = pitch*t + sweep*glide*(1-np.exp(-t/glide))
        phase += flutter*np.sin(2*np.pi*14*t)
        self.mix += gain*np.sin(2*np.pi*phase)*np.exp(-t/decay)*(1-np.exp(-t/rise))

    def rush(self, at, low, high, gain, decay, rise=.002, pulse=0):
        # Different band limits distinguish hot steam, air flow and low impacts.
        t = np.maximum(self.t - at, 0)
        freq = np.fft.rfftfreq(len(t), 1/RATE)
        band = np.exp(-(freq/high)**4)*(1-np.exp(-(freq/low)**4))
        noise = np.fft.irfft(np.fft.rfft(self.rng.standard_normal(len(t)))*band, len(t))
        if pulse:
            noise *= .7 + .3*np.cos(2*np.pi*pulse*t)
        self.mix += gain*noise/noise.std()*np.exp(-t/decay)*(1-np.exp(-t/rise))

    def click(self, at, pitch=350, gain=.6):
        self.rush(at, 750, 6800, .35*gain, .009)
        for ratio, amp in [(1, .8), (2.57, .43), (5.12, .18)]:
            self.tone(at, pitch*ratio, amp*gain, .04/ratio, pitch, glide=.002)

    def beep(self, at, hz, gain=.3, length=.075):
        t = self.t-at
        gate = np.clip(np.minimum(t, length-t)/.005, 0, 1)
        phase = 2*np.pi*(hz*t-.3*np.exp(-np.maximum(t, 0)/.006))
        self.mix += gain*gate*(np.sin(phase) + .12*np.sin(3*phase))

    def motor(self, at, rpm, gain, decay):
        for mult, amp in [(1, .55), (2, .28), (5, .23), (11, .13)]:
            hz = rpm/60*mult
            self.tone(at, hz, gain*amp, decay, -.65*hz, .042, .065, .012*mult)
        self.rush(at, 110, 1800, .32*gain, decay, .06, rpm/60)

    def write(self, level=.096):
        # Short case reflections. Preserve headroom for massed gunfire.
        v = self.mix.copy()
        for delay, weight in [(.013, -.19), (.029, .12), (.052, .08)]:
            lag = round(delay*RATE)
            v[lag:] += weight*self.mix[:-lag]
        v *= np.clip((self.t[-1]-self.t)/.065, 0, 1)
        v *= np.clip(self.t/.0006, 0, 1)
        v *= min(level / np.sqrt(np.mean(v*v)), 1/abs(v).max())
        samples = np.rint(32767*np.tanh(v)).astype("<i2")
        assert np.isfinite(v).all() and samples[0] == samples[-1] == 0
        dest = OUT / "weapons" if self.name.endswith("_fire") else OUT
        dest.mkdir(parents=True, exist_ok=True)
        with wave.open(str(dest / f"zzz_union_{self.name}.wav"), "wb") as f:
            f.setparams((1, 2, RATE, 0, "NONE", "not compressed"))
            f.writeframes(samples.tobytes())


def panel():
    for name, hz in [("move", 1220), ("attack", 750), ("build", 950), ("power", 1030)]:
        c = Clip(name, .31)
        c.click(0)
        c.beep(.033, hz, .21, .047)
        if name == "move":
            c.motor(.035, 8400, .44, .085)
        elif name == "attack":
            c.click(.081, 147, .88)
            c.beep(.11, hz, .22, .05)
        elif name == "build":
            for i in range(3):
                c.click(.074+.03*i, 455, .38)
        else:
            c.tone(.04, 440, .34, .11, -255, glide=.05)
        c.write()

    # End-of-cycle timer bell. Strike excites several close metal resonances.
    c = Clip("ready", 1.16)
    c.click(0, 204)
    for hz, amp in [(901, .4), (905, .27), (1734, .18), (2741, .08), (4406, .04)]:
        c.tone(.034, hz, amp, .32*901/hz)
    c.write(.075)

    c = Clip("line", .6)
    for i in range(4):
        c.click(.051*i, 201+i*37)
    c.rush(.17, 300, 2700, .22, .095)
    c.click(.24, 116, .78)
    c.beep(.27, 922, .21)
    c.write()


def selections():
    # Portafilter lock, pressure release and the forklift reverse beeper.
    c = Clip("foreman", .79)
    c.click(0, 291)
    c.click(.073, 144, .86)
    c.rush(.066, 1200, 6800, .19, .18, .023, 26)
    for at in (.126, .36):
        c.beep(at, 916, .23, .096)
    c.write()

    c = Clip("roomba", .56)
    c.beep(0, 1430, .24, .055)
    c.motor(.044, 16300, .86, .19)
    c.tone(.095, 1550, .11, .13, -880, .028, .071)
    c.write()

    c = Clip("toaster", .63)
    c.click(0, 120, .84)
    c.tone(.018, 475, .49, .079, -366, .002, .043, .21)
    c.click(.137, 624)
    c.tone(.137, 1230, .32, .14)
    c.write()

    c = Clip("spin", .69)
    c.click(0, 166)
    c.motor(.017, 4350, .85, .3)
    for at in (.09, .204, .291, .364, .432):
        c.click(at, 155, .39)
    c.beep(.4, 1030, .19, .071)
    c.write()

    c = Clip("fridge", .76)
    c.click(0, 159)
    c.rush(.013, 1900, 6200, .14, .16, .021)
    c.motor(.064, 3650, .7, .24)
    for at in (.13, .2, .34):
        c.click(at, 593, .4)
        c.tone(at, 1320, .22, .085)
    c.write()

    c = Clip("fryer", .68)
    c.click(0, 192)
    c.beep(.048, 1250, .22)
    c.motor(.05, 9820, .78, .29)
    c.rush(.23, 810, 4900, .2, .153, .02, 37)
    c.write()

    c = Clip("dishwasher", .83)
    c.click(0, 118)
    c.rush(.041, 135, 1920, .24, .23, .065, 7)
    for i in range(13):
        c.tone(.1+.03*i, c.rng.uniform(650, 1500), .21, .027, -330, glide=.016)
    c.click(.48, 225)
    c.beep(.49, 802, .16)
    c.write()

    c = Clip("blender", .89)
    c.click(0, 92, 1)
    c.motor(.023, 5700, 1.28, .37)
    c.tone(.035, 630, .22, .33, -420, .061, .16, .13)
    c.rush(.09, 900, 4200, .17, .24, .08, 64)
    c.write()


def bubbles(c, at, count, pitch):
    for _ in range(count):
        hz = pitch*c.rng.uniform(.65, 1.6)
        c.tone(at+c.rng.uniform(0, .22), hz, .16, .028, -.55*hz, glide=.017)


def factories():
    # A conveyor indexes into place, then each line runs its own operation.
    for name, speed, teeth in [
        ("lab", 22, 5), ("vp", 14, 3), ("ap", 21, 3), ("sy", 12, 3),
        ("alab", 34, 6), ("avp", 16, 5), ("aap", 29, 7), ("asy", 11, 4),
        ("shltx", 9, 3),
    ]:
        c = Clip(name, .76)
        for i in range(teeth):
            c.click(i/speed, speed*11+i*16, .49)
        stop = teeth/speed
        c.click(stop, 106, .82)
        if name == "lab":
            c.beep(stop+.02, 1170, .22, .04)
            c.beep(stop+.09, 1170, .22, .04)
        elif name == "vp":
            c.motor(.035, 4500, .64, .32)
            c.rush(stop, 120, 1770, .28, .086)
        elif name == "ap":
            c.rush(.046, 520, 4100, .26, .22, .086, 24)
            c.tone(.055, 934, .24, .16, -762, .035, .14)
        elif name == "sy":
            c.rush(.08, 120, 1740, .19, .21)
            bubbles(c, stop, 14, 795)
        elif name == "alab":
            c.motor(.03, 18100, .78, .24)
            for i in range(6):
                c.click(stop+i*.018, 435, .46)
        elif name == "avp":
            c.rush(.075, 1480, 6200, .19, .18)
            for at in (.16, .21, .23):
                c.tone(at, c.rng.uniform(1450, 2200), .21, .079)
        elif name == "aap":
            c.motor(.024, 9050, .78, .25)
            c.rush(stop, 720, 3600, .23, .15, .03, 51)
        elif name == "asy":
            c.rush(.021, 170, 1250, .28, .25, .03, 10)
            c.rush(stop, 750, 5600, .29, .097)
        else:  # Test Kitchen oven door and timer
            c.tone(stop, 84, .61, .18, 211, glide=.016)
            for hz in (672, 679, 1580):
                c.tone(stop+.06, hz, .21, .174)
        c.write()


def stores():
    # Electromagnet pulls in scrap. The crusher follows with a hydraulic stamp.
    for name, count in [("mex", 4), ("moho", 9)]:
        c = Clip(name, .68)
        c.tone(0, 288, .5, .195, -205, .025, .064, .047)
        for i in range(count):
            c.click(.16+i*.018, c.rng.uniform(170, 780), .48)
        if name == "moho":
            c.rush(.07, 570, 4250, .18, .18)
            c.tone(.323, 71, .91, .083, 323, glide=.018)
            c.rush(.32, 92, 1270, .32, .061)
        c.write()

    for name, count, pitch in [("makr", 1, 1560), ("fmkr", 3, 1280), ("mmkr", 5, 970)]:
        c = Clip(name, .73)
        c.click(0, 240)
        if name == "mmkr":
            c.motor(.03, 6200, .73, .26)
        for i in range(count):
            at = .088+i*.069
            c.click(at, 478, .39)
            for partial in (1, 1.018, 2.36):
                c.tone(at, pitch*partial, .2/partial, .108/partial)
        if name == "fmkr":
            bubbles(c, .22, 6, 575)
        c.write()

    for name, hz in [("mstor", 151), ("uwms", 101)]:
        c = Clip(name, .63)
        c.click(0, 350)
        c.rush(.032, 270, 1860, .17, .069, pulse=38)
        c.click(.173, hz, .78)
        for partial in (1, 2.34, 4.67):
            c.tone(.176, hz*partial, .43/partial, .147)
        if name == "uwms":
            bubbles(c, .2, 7, 388)
        c.write()

    for name, hz in [("estor", 972), ("uwes", 535)]:
        c = Clip(name, .58)
        c.click(0, 286)
        c.tone(.019, hz, .31, .14, -.81*hz, .011, .113)
        c.beep(.244, hz, .2, .056)
        if name == "uwes":
            bubbles(c, .023, 9, 470)
        c.write()

    # Doorbell solenoid strikes two differently sized chime bars.
    c = Clip("rad", .91)
    for at, hz in [(0, 823), (.275, 652)]:
        c.click(at, 304, .32)
        for ratio, amp in [(1, .39), (1.006, .15), (2.74, .09)]:
            c.tone(at+.009, hz*ratio, amp, .19/ratio)
    c.write(.083)

    # Doorstop spring bouncing against the skirting board
    c = Clip("drag", .58)
    c.click(0, 166)
    for hz in (177, 431):
        c.tone(.01, hz, .33, .145, 81, flutter=.85)
    c.write()


def generators():
    c = Clip("solar", .52)
    for i in range(4):
        c.click(i*.043, 385-i*41, .43)
    c.tone(.167, 720, .27, .09, -530, glide=.033)
    c.write()

    c = Clip("advsol", .61)
    for t in (0, .074, .099):
        c.click(t, 404)
        c.rush(t, 1450, 5600, .11, .023)
    for hz in (100, 200, 398):
        c.tone(.129, hz, .18, .28, rise=.022, flutter=.02)
    c.beep(.26, 1046, .16, .08)
    c.write()

    c = Clip("win", .71)
    c.click(0, 442)
    c.motor(.02, 3700, .56, .311)
    c.rush(.026, 115, 1390, .28, .31, .05, 9)
    c.write()

    c = Clip("tide", .7)
    for i in range(4):
        c.click(i*.107, 144, .45)
        c.rush(i*.107, 210, 2330, .18, .072, .017)
    bubbles(c, .15, 12, 835)
    c.write()

    for name, hz, pulse in [("geo", 127, 19), ("fus", 1370, 36), ("afus", 87, 8), ("uwfus", 225, 14)]:
        c = Clip(name, .78)
        c.click(0, 191)
        c.rush(.027, 280, 4520, .2, .27, .058, pulse)
        c.tone(.06, hz, .42, .29, -.46*hz, .066, .164, .039)
        if name == "geo":
            c.motor(.09, 4620, .82, .32)
        elif name == "fus":
            c.tone(.072, 1397, .16, .25, -644, .067, .16)
            c.click(.396, 277)
        elif name == "afus":
            c.tone(.021, 162, .46, .31, 290, glide=.047)
            c.rush(.215, 93, 1340, .31, .19)
        else:
            bubbles(c, .14, 18, 640)
        c.write()

    for name, rpm in [("uwmme", 3250), ("uwmmm", 7430)]:
        c = Clip(name, .69)
        c.motor(0, rpm, .73, .28)
        c.rush(.02, 164, 1160, .24, .23, .014, rpm/600)
        bubbles(c, .106, 12, rpm/10)
        c.click(.34, 162, .53)
        c.write()

    for name, hits in [("nanotc", 5), ("nanotcplat", 3)]:
        c = Clip(name, .61)
        for i in range(hits):
            c.click(i*.036, 266+i*55, .49)
        c.motor(hits*.036, 13600, .73, .116)
        if name == "nanotcplat":
            bubbles(c, .142, 7, 615)
        c.write()


def ratchet(c, at, count, period, pitch):
    for i in range(count):
        c.click(at + i*period, pitch*(1.1 if i%2 else 1), .49)


def arc(c, at, length):
    # Mains hum beneath the irregular crackle of electrical contacts.
    c.tone(at, 100, .43, length, flutter=.086)
    c.tone(at, 400, .19, length, flutter=.043)
    for _ in range(round(length*68)):
        start = at+c.rng.uniform(0, length)
        c.rush(start, 1100, 6300, .26, .006)
        c.tone(start, c.rng.uniform(610, 1330), .19, .017, 820)


def clang(c, at, pitch):
    c.click(at, pitch, .74)
    for ratio in (1, 1.037, 2.61, 4.85):
        c.tone(at, pitch*ratio, .26/ratio, .175/ratio)


def builders():
    # Handyman ratchet, Electrician contacts, Mechanic impact wrench.
    c = Clip("ck", .58)
    ratchet(c, 0, 6, .024, 405)
    c.click(.19, 155)
    c.beep(.223, 874, .21, .046)
    c.write()

    c = Clip("ack", .65)
    c.click(0, 237)
    arc(c, .042, .145)
    c.beep(.244, 1160, .22, .071)
    c.write()

    c = Clip("acv", .68)
    c.motor(0, 13800, .75, .24)
    ratchet(c, .134, 8, .027, 152)
    c.rush(.34, 810, 5550, .24, .087)
    c.write()

    # Defibrillator capacitor charge and discharge.
    c = Clip("rectr", .77)
    c.tone(0, 1620, .26, .351, -1290, .019, .24)
    c.click(.34, 113)
    c.rush(.34, 116, 3310, .39, .052)
    c.beep(.428, 935, .23, .065)
    c.write()

    c = Clip("cv", .81)
    c.motor(0, 3380, .93, .34)
    clang(c, .11, 182)
    for at in (.19, .421):
        c.beep(at, 746, .23, .097)
    c.write()

    c = Clip("ca", .67)
    c.tone(0, 577, .3, .21, -420, .021, .11, .083)
    ratchet(c, .026, 7, .036, 510)
    clang(c, .307, 213)
    c.write()

    c = Clip("aca", .61)
    for rpm in (10600, 11200):
        c.motor(.016, rpm, .47, .243)
    for at in (0, .082, .2):
        c.beep(at, 1235, .19, .039)
    c.write()

    c = Clip("cs", .69)
    c.rush(0, 130, 1430, .25, .27, pulse=11)
    ratchet(c, .025, 4, .053, 290)
    clang(c, .26, 479)
    c.write()

    c = Clip("acsub", .82)
    c.click(0, 145)
    for at in (.02, .31):
        c.rush(at, 180, 2580, .17, .15, .03)
        bubbles(c, at, 11, 529)
    c.write()


def blowers():
    # The blade pass rate and air duct bandwidth distinguish similar fans.
    for name, rpm, band, blades, whine in [
        ("pw", 15320, 5150, 43, 1100), ("jeth", 5410, 2420, 14, 345),
        ("aak", 6950, 3150, 21, 680), ("sam", 12500, 4100, 54, 537),
        ("york", 8140, 2080, 35, 791), ("fig", 4610, 1750, 9, 295),
        ("hawk", 17410, 5550, 72, 1380), ("aas", 3940, 1490, 17, 214),
    ]:
        c = Clip(name, .72)
        c.click(0, rpm/39)
        c.motor(.022, rpm, .72, .29)
        c.rush(.04, band*.15, band, .21, .28, .073, blades)
        c.tone(.032, whine, .23, .28, -.7*whine, .055, .101)
        if name in ("aak", "jeth"):
            c.beep(.25, whine*2, .18, .071)
        elif name == "york":
            ratchet(c, .137, 6, .025, 393)
        elif name == "sam":
            c.rush(.228, 120, 2580, .34, .097)
        elif name == "aas":
            bubbles(c, .11, 7, 583)
        c.write()


def tools():
    for name, hits, pitch in [("rock", 1, 497), ("war", 3, 208)]:
        c = Clip(name, .63)
        c.click(0, 317)
        for i in range(hits):
            at = .088 + i*.083
            c.rush(at, 325, 3880, .28, .024)
            c.click(at, pitch, .82)
            c.tone(at+.008, pitch*2, .22, .069, 410, glide=.005)
        c.write()

    # Siphon and frother both aerate liquid, one with gas and one with a whisk.
    c = Clip("ham", .71)
    c.click(0, 547)
    c.rush(.026, 1800, 7800, .17, .23, .023)
    bubbles(c, .08, 19, 1150)
    c.write()

    c = Clip("fast", .65)
    c.motor(0, 17900, .7, .28)
    bubbles(c, .113, 23, 914)
    c.click(.368, 334)
    c.write()

    c = Clip("zeus", .73)
    c.tone(0, 532, .38, .21, -439, .008, .095, .16)
    arc(c, .085, .272)
    c.write()

    c = Clip("spid", .56)
    c.click(0, 108)
    arc(c, .018, .064)
    c.click(.122, 326)
    c.tone(.125, 143, .44, .132, 235, glide=.017)
    c.write()

    # Tennis ball rebounds at shortening intervals.
    c = Clip("fido", .77)
    c.motor(0, 9200, .58, .117)
    for at, amp in [(.068, .68), (.289, .52), (.442, .32), (.546, .23)]:
        c.rush(at, 530, 3300, amp*.29, .023)
        c.tone(at, 268, amp, .046, 378, glide=.006)
    c.write()

    c = Clip("snipe", .51)
    c.click(0, 521)
    c.tone(.031, 1614, .25, .086, -1227, glide=.017)
    c.beep(.161, 1274, .18, .059)
    c.write()


def vehicles():
    c = Clip("fav", .59)
    c.rush(0, 138, 1700, .22, .21, pulse=48)
    for at in (.019, .058, .221, .26):
        c.click(at, 269)
    c.tone(.25, 1162, .18, .066, -654, flutter=.19)
    c.write()

    c = Clip("art", .69)
    c.click(0, 192)
    c.rush(.048, 173, 1520, .22, .093)
    c.tone(.118, 91, .86, .115, 426, glide=.023)
    c.write()

    c = Clip("janus", .74)
    for at, rpm in [(0, 3190), (.172, 4110)]:
        c.click(at, rpm/21)
        c.motor(at, rpm, .66, .185)
        bubbles(c, at, 6, 483)
    c.write()

    c = Clip("pincer", .75)
    c.motor(0, 11500, .84, .3)
    c.rush(.103, 152, 1830, .24, .21, pulse=18)
    bubbles(c, .172, 21, 622)
    c.write()

    c = Clip("croc", .78)
    c.rush(0, 95, 1010, .29, .22, pulse=8)
    bubbles(c, .01, 24, 373)
    c.tone(.284, 411, .41, .103, -298, glide=.069, flutter=.35)
    c.write()

    c = Clip("mart", .69)
    for at in (0, .17):
        c.rush(at, 520, 3710, .24, .065)
        clang(c, at+.067, 381)
    c.write()

    c = Clip("merl", .77)
    c.click(0, 326)
    c.rush(.022, 1200, 5320, .16, .166)
    c.tone(.058, 1431, .33, .214, -1136, .043, .205)
    clang(c, .356, 589)
    c.write()

    c = Clip("seer", .72)
    for at, pitch, sweep in [(0, 941, -745), (.231, 225, 767)]:
        c.click(at, 297, .4)
        c.tone(at, pitch, .23, .126, sweep, .012, .125, .045)
    c.beep(.407, 1033, .16, .056)
    c.write()


def aircraft():
    c = Clip("peep", .51)
    c.tone(0, 760, .28, .079, -425, flutter=.11)
    c.click(.092, 632)
    c.click(.136, 278)
    c.beep(.181, 1282, .18, .047)
    c.write()

    c = Clip("thund", .7)
    for at in (0, .128):
        c.click(at, 211)
        c.tone(at+.015, 309, .43, .096, -240, flutter=.28)
    c.rush(.293, 141, 810, .31, .086)
    c.write()

    c = Clip("atlas", .75)
    c.motor(0, 4200, .72, .31)
    for i in range(5):
        c.rush(.054*i, 680, 2980, .17, .043)
    c.click(.291, 121)
    c.beep(.344, 657, .2, .084)
    c.write()

    c = Clip("kam", .68)
    c.motor(0, 7860, .94, .27)
    for _ in range(18):
        c.click(c.rng.uniform(.06, .36), c.rng.uniform(260, 741), .33)
    c.write()

    c = Clip("pnix", .76)
    c.motor(0, 9400, .65, .27)
    for at in (.045, .247):
        c.rush(at, 950, 5180, .21, .137, .023, 27)
        c.tone(at, 432, .27, .125, 353, glide=.089)
    c.write()

    c = Clip("lance", .68)
    ratchet(c, 0, 6, .033, 201)
    c.tone(.044, 728, .29, .14, -508, .012, .081)
    clang(c, .219, 304)
    c.write()

    c = Clip("awac", .63)
    c.motor(0, 7420, .6, .278)
    for at in (.062, .18):
        c.beep(at, 1552, .18, .048)
    c.write()


def fleet():
    c = Clip("decade", .72)
    for at in (0, .127, .251):
        c.click(at, 506, .42)
        c.rush(at, 1100, 6680, .17, .1, .009)
    bubbles(c, .232, 6, 1310)
    c.write()

    c = Clip("pt", .68)
    c.rush(0, 730, 4400, .18, .25, .027)
    for i in range(5):
        c.tone(.07+i*.063, 761+i*87, .31, .042, -314, glide=.016)
    c.write()

    for name, pressure, rpm in [("pship", 5740, 9560), ("crus", 3310, 6650), ("mship", 1880, 3140)]:
        c = Clip(name, .76)
        c.click(0, rpm/24)
        c.motor(.01, rpm, .73, .27)
        c.rush(.116, pressure/6, pressure, .29, .193, .017, rpm/430)
        if name == "crus":
            bubbles(c, .144, 19, 743)
        elif name == "mship":
            clang(c, .318, 164)
        else:
            c.tone(.071, 1220, .2, .14, -900, glide=.059)
        c.write()

    c = Clip("sub", .65)
    c.tone(0, 134, .57, .128, 301, glide=.053)
    c.tone(.186, 542, .67, .061, -430, glide=.022)
    bubbles(c, .195, 8, 489)
    c.write()

    c = Clip("subk", .81)
    c.motor(0, 5310, .86, .324)
    bubbles(c, .055, 17, 437)
    c.tone(.307, 863, .24, .191)
    c.write()

    c = Clip("bats", .87)
    for at, amp in [(0, .82), (.138, .55), (.248, .33)]:
        c.tone(at, 77, amp, .136, 220, glide=.009)
        c.rush(at, 92, 1480, amp*.33, .064)
        c.tone(at, 291, amp*.47, .15)
    bubbles(c, .248, 10, 480)
    c.write()


def signals():
    c = Clip("arad", .72)
    ratchet(c, 0, 5, .037, 536)
    for pitch in (437, 481):
        c.beep(.233, pitch, .19, .175)
    c.write()

    c = Clip("jamt", .68)
    c.click(0, 236)
    c.rush(.018, 190, 6170, .19, .232, pulse=17)
    c.tone(.07, 312, .22, .19, 836, glide=.115, flutter=.17)
    c.write()

    c = Clip("frad", .77)
    c.rush(0, 663, 2650, .15, .25, pulse=9)
    for at in (.021, .316):
        c.tone(at, 657, .25, .11, 314, glide=.068, flutter=.092)
    c.write()

    c = Clip("ason", .83)
    for at, gain in [(0, .24), (.174, .11), (.348, .06)]:
        c.tone(at, 994, gain, .163, -172, glide=.012)
    bubbles(c, .15, 12, 530)
    c.write(.081)

    c = Clip("gate", .81)
    for hz in (127, 254, 507):
        c.tone(0, hz, .24, .31, -.68*hz, .061, .103, .06)
    c.rush(.082, 134, 2740, .19, .213, .054)
    bubbles(c, .21, 17, 884)
    c.write()

    c = Clip("amd", .71)
    c.click(0, 173)
    for at in (.045, .187, .329):
        c.beep(at, 1327, .17, .064)
        c.tone(at, 664, .16, .062, 306)
    c.write(.074)

    c = Clip("silo", .82)
    clang(c, 0, 112)
    c.rush(.094, 345, 3120, .22, .19, pulse=41)
    ratchet(c, .086, 8, .034, 351)
    c.click(.42, 121, .93)
    c.beep(.46, 558, .2, .088)
    c.write()


def defenses():
    for name, lamps, hum in [("llt", 1, 381), ("hlt", 3, 179), ("fhlt", 2, 228)]:
        c = Clip(name, .64)
        for i in range(lamps):
            c.click(i*.062, hum+i*34)
            c.tone(i*.062, 1270, .18, .08, -710, glide=.032)
        c.tone(.039, hum, .29, .281, flutter=.024)
        if name == "fhlt":
            c.rush(.077, 167, 1880, .19, .193, pulse=8)
        c.write()

    c = Clip("rl", .54)
    c.rush(0, 570, 3130, .2, .111, .042)
    c.click(.126, 189)
    c.rush(.126, 105, 5530, .37, .023)
    c.tone(.134, 212, .29, .101, flutter=.59)
    c.write()

    c = Clip("guard", .8)
    clang(c, 0, 309)
    c.rush(.075, 1440, 6780, .21, .264, .053, 25)
    c.tone(.116, 1290, .19, .196, -533, .043, .118, .06)
    c.write()

    c = Clip("flak", .61)
    c.tone(0, 287, .27, .16, 170, flutter=.61)
    arc(c, .137, .093)
    c.click(.251, 218)
    c.write()

    # Complaint Department typewriter carriage and margin bell.
    c = Clip("brtha", .83)
    for at in (0, .044, .113, .198, .226):
        c.click(at, c.rng.uniform(236, 532))
    c.rush(.235, 391, 1800, .16, .098, pulse=62)
    clang(c, .334, 1052)
    c.write()

    c = Clip("tl", .7)
    c.motor(0, 3690, .81, .27)
    c.tone(.066, 181, .34, .201, flutter=.88)
    ratchet(c, .125, 6, .037, 383)
    c.write()

    c = Clip("frt", .62)
    for at in (0, .146):
        c.rush(at, 1700, 7650, .17, .063, .013)
        for _ in range(7):
            c.click(at+c.rng.uniform(0, .082), c.rng.uniform(570, 866), .21)
    c.write()

    c = Clip("fflak", .73)
    for at in (0, .21):
        c.rush(at, 246, 2980, .21, .115, .012, 43)
        c.tone(at, 319, .29, .124, -145, flutter=.24)
        ratchet(c, at+.033, 4, .028, 276)
    c.write()

    c = Clip("atl", .78)
    c.motor(0, 4380, .92, .34)
    for _ in range(13):
        c.click(c.rng.uniform(.069, .34), c.rng.uniform(111, 424), .51)
    bubbles(c, .186, 11, 392)
    c.write()


def experimental():
    c = Clip("banth", .94)
    clang(c, 0, 99)
    c.rush(.044, 112, 1330, .33, .245)
    for at in (.106, .316):
        c.rush(at, 1190, 6300, .24, .155, .014)
        c.tone(at, 765, .19, .12, -318, .03, .076)
    c.click(.524, 155)
    c.write()

    c = Clip("vang", .91)
    clang(c, 0, 129)
    c.motor(.067, 9520, 1.08, .372)
    for i in range(10):
        at = .109+.029*i+.082*(1-.69**i)
        c.rush(at, 191, 2080, .33, .031)
        c.click(at, 196+12*i, .53)
    c.write()


def weapons():
    c = Clip("foreman_fire", .267)
    c.rush(0, 1250, 6200, .17, .052)
    c.tone(0, 199, .53, .061, 1320, glide=.025)
    c.tone(0, 98, .57, .076, 543, glide=.037)
    c.write(.061)

    c = Clip("roomba_fire", 1.04)
    c.rush(0, 1100, 8200, .7, .027)
    c.rush(.004, 48, 890, .58, .166)
    c.tone(.002, 51, 1, .21, 276, glide=.027)
    for i in range(12):
        c.click(c.rng.uniform(.09, .54), c.rng.uniform(130, 810), .29)
    c.write(.11)

    for unit, pulse in [("toaster", 17), ("fryer", 49)]:
        c = Clip(unit + "_fire", .78)
        c.click(0, 385)
        c.rush(.013, 55, 720, .41, .23, .015, pulse)
        c.rush(.025, 1200, 4600, .14, .19, .06, pulse)
        if unit == "toaster":
            for i in range(10):
                c.rush(c.rng.uniform(.07, .46), 730, 5600, .19, .006)
        else:
            c.motor(.004, 7300, .58, .28)
        c.write(.067)

    for unit, count, step, decay, base in [("spin", 6, .1, .045, 112), ("dishwasher", 2, .2, .16, 64)]:
        c = Clip(unit + "_fire", count*step+decay*3)
        for i in range(count):
            at = i*step
            c.rush(at, 650, 6500, .59, .015)
            c.rush(at, 83, 1100, .45, decay)
            c.tone(at, base, .94, decay, 270, glide=.015)
            c.click(at+.051, 265+19*i, .47)
        c.write(.061 if unit == "spin" else .091)

    c = Clip("fridge_fire", .68)
    c.rush(0, 980, 5800, .31, .136)
    c.tone(0, 110, .73, .113, 330)
    for hz in (1510, 1600, 2250, 3320):
        c.tone(.032, hz, .088, .137, -450, .016)
    c.write(.078)

    c = Clip("blender_fire", .294)
    c.rush(0, 126, 2900, .37, .082, pulse=83)
    c.tone(.006, 74, .86, .099, 151, glide=.025)
    c.click(.025, 185, .92)
    c.tone(.026, 693, .2, .036, -200)
    c.write(.069)


if __name__ == "__main__":
    panel()
    selections()
    factories()
    stores()
    generators()
    builders()
    blowers()
    tools()
    vehicles()
    aircraft()
    fleet()
    signals()
    defenses()
    experimental()
    weapons()
