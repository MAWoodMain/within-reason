"""Pelagic hydrophones and pressure weapons. Rebuild with Python 3 and NumPy.

Mono PCM for Recoil's positional audio. The repeating UI pips use a short
return from the inside of a steel tank. Special actions have a much longer
echo so a surfaced drone or a new sonar contact stands out in the mix.
"""

from pathlib import Path
import wave

import numpy as np

RATE = 44100
OUT = Path(__file__).resolve().parents[1] / 'sounds'


class Cue:
    def __init__(self, name, seconds):
        self.name = name
        self.random = np.random.default_rng(list(name.encode()))
        self.time = np.arange(round(seconds * RATE)) / RATE
        self.samples = np.zeros_like(self.time)

    def pulse(self, start, pitch, decay, level, sweep=0, speed=.016, attack=.001):
        """Decaying oscillator, with an optional sweep from pitch+sweep to pitch."""
        t = np.maximum(0, self.time - start)
        cycles = pitch * t - sweep * speed * np.expm1(-t / speed)
        self.samples += level * np.sin(2*np.pi*cycles) * np.exp(-t/decay) * -np.expm1(-t/attack)

    def jet(self, start, low, high, decay, level, attack=.002):
        """Band-limited turbulent flow, from a pump rumble to a relief valve."""
        t = np.maximum(0, self.time - start)
        freq = np.fft.rfftfreq(len(t), 1/RATE)
        band = np.exp(-(freq/high)**4) * -np.expm1(-(freq/low)**4)
        phases = self.random.uniform(-np.pi, np.pi, len(freq))
        noise = np.fft.irfft(band * np.exp(1j*phases), len(t))
        self.samples += level * noise / noise.std() * np.exp(-t/decay) * -np.expm1(-t/attack)

    def bubbles(self, start, duration, count):
        # The smaller the cavity, the higher and shorter its rising chirp.
        for _ in range(count):
            delay, size = self.random.uniform(size=2)
            hz = 3200 / (1 + 7*size)
            self.pulse(start + delay*duration, hz, 12/hz, .08 * (1-delay), -.4*hz, 3/hz)

    def piston(self, start, pitch, level):
        self.jet(start, 660, 6300, .007, .45*level)
        self.jet(start, 60, 360, .041, .37*level)
        for mode, power in [(1, .74), (2.62, .34), (4.95, .15), (7.8, .08)]:
            self.pulse(start, pitch*mode, .058/mode**.5, power*level, 250, .004)

    def ping(self, start, pitch, decay, level):
        self.pulse(start, pitch, decay, level, 70, .006, .005)
        self.pulse(start, pitch*2.009, decay*.46, .18*level, 130, .006, .004)
        self.jet(start, 150, 1300, .02, .3*level)

    def save(self, weapon=False, echo=.043, rms=None):
        # Hydrophone return and short hull reflections, with highs absorbed.
        dry = self.samples
        wet = dry.copy()
        for distance, strength in [(1, .25), (1.36, -.14), (2.71, .1), (3.49, -.05)]:
            i = round(distance * echo * RATE)
            if i < len(wet):
                wet[i:] += np.convolve(dry, np.hanning(17)/8, 'same')[:-i] * strength
        wet *= np.clip((self.time[-1]-self.time)/.05, 0, 1)
        wet *= np.clip(self.time/.001, 0, 1)
        target = rms or (.057 if weapon else .092)
        soft = .7 * np.tanh(wet * target / (.7 * np.sqrt(np.mean(wet**2))))
        pcm = np.rint(soft * 32767).astype('<i2')
        assert np.isfinite(soft).all() and pcm[0] == pcm[-1] == 0 and soft.std() > .025
        folder = OUT / 'weapons' if weapon else OUT
        folder.mkdir(parents=True, exist_ok=True)
        with wave.open(str(folder / f'zzz_pelagic_{self.name}.wav'), 'wb') as wav:
            wav.setparams((1, 2, RATE, 0, 'NONE', 'not compressed'))
            wav.writeframes(pcm.tobytes())


def controls():
    # The Harbourmaster's loaded cranes strain against the hull.
    cue = Cue('master', .83)
    cue.piston(0, 118, .5)
    cue.jet(0, 54, 308, .19, .17)
    for partial, level in [(1, .36), (2.03, .22), (3.1, .08)]:
        cue.pulse(.015, 233*partial, .19, level, -96*partial, .11, .03)
    cue.piston(.123, 274, .3)
    cue.ping(.146, 822, .17, .37)
    cue.save(echo=.082)

    cue = Cue('flight', .52)
    cue.jet(0, 480, 5710, .125, .23, .027)
    cue.pulse(.009, 1480, .124, .08, -480, .12, .017)
    cue.ping(.006, 822, .054, .41)
    cue.ping(.152, 822, .084, .28)
    cue.save()

    cue = Cue('select', .41)
    cue.piston(0, 221, .48)
    cue.ping(.012, 822, .1, .61)
    cue.bubbles(.016, .12, 6)
    cue.save()

    cue = Cue('move', .32)
    cue.piston(0, 304, .36)
    cue.ping(0, 629, .036, .4)
    cue.ping(.073, 842, .055, .5)
    cue.save(echo=.028)

    cue = Cue('build', .54)
    cue.piston(0, 151, .56)
    cue.jet(.02, 580, 4110, .092, .23, .04)
    cue.pulse(.02, 475, .1, .17, -340, .076)
    cue.piston(.154, 234, .5)
    cue.ping(.178, 671, .079, .33)
    cue.save()

    cue = Cue('deploy', .83)
    cue.jet(0, 390, 5500, .18, .23, .018)
    cue.pulse(.01, 451, .14, .29, -364, .17)
    for index in range(4):
        cue.piston(.034 + .064*index, 179 - 26*index, .5)
    cue.piston(.306, 74, 1)
    cue.jet(.31, 50, 440, .13, .23)
    cue.save(rms=.073)

    cue = Cue('sonar', 1.54)
    cue.ping(0, 1038, .225, .51)
    cue.ping(.443, 1047, .18, .23)
    cue.jet(0, 65, 227, .55, .106, .052)
    cue.bubbles(.08, .5, 21)
    cue.save(echo=.163, rms=.062)

    cue = Cue('dive', .96)
    cue.jet(0, 90, 470, .26, .26, .048)
    cue.jet(0, 430, 4100, .1, .13, .021)
    cue.piston(0, 101, .48)
    cue.pulse(.023, 88, .18, .21, 373, .125)
    cue.bubbles(.046, .68, 97)
    cue.save(echo=.104, rms=.055)


def weapons():
    cue = Cue('beam', .28)
    for offset in [0, .006]:
        cue.pulse(offset, 362, .053, .36, 1930, .033)
    cue.jet(0, 550, 6700, .041, .18)
    cue.pulse(.01, 133, .061, .41, 313, .02)
    cue.save(weapon=True)

    cue = Cue('missile', .58)
    cue.piston(0, 136, .66)
    cue.jet(0, 900, 8150, .056, .39)
    cue.jet(.012, 110, 1670, .15, .48, .028)
    cue.pulse(.022, 1700, .12, .15, -1370, .12, .04)
    cue.save(weapon=True)

    cue = Cue('torpedo', .79)
    cue.piston(0, 124, .66)
    cue.jet(.013, 62, 270, .13, .36)
    cue.jet(.032, 230, 2550, .14, .16, .04)
    cue.pulse(.025, 415, .23, .38, -320, .26, .053)
    cue.bubbles(.071, .54, 195)
    cue.save(weapon=True, echo=.086)

    for name, size in [('light', .47), ('heavy', 1)]:
        cue = Cue(name, .87*size)
        cue.jet(0, 780, 7700, .024*size, .66)
        cue.jet(.003, 163, 2020, .087*size, .41)
        cue.jet(.008, 48, 156/size, .19*size, .5)
        cue.pulse(0, 61/size, .125*size, .8, 408, .013*size)
        cue.piston(.082*size, 147/size, .38)
        cue.jet(.094*size, 570, 4300, .089*size, .21)
        cue.save(weapon=True, echo=.08*size)

    # The Abyssal Cannon opens two valves before the main reservoir empties.
    # A steel ring and a delayed bubble collapse carry beyond the first blast.
    cue = Cue('abyssal', 2.38)
    cue.piston(0, 164, .72)
    cue.piston(.039, 109, .67)
    cue.jet(.011, 900, 6200, .084, .32, .039)
    cue.jet(.072, 420, 8100, .047, .71)
    cue.jet(.076, 97, 1560, .16, .63)
    cue.jet(.081, 34, 152, .42, .56)
    cue.pulse(.073, 46, .32, .96, 338, .036)
    for pitch, level in [(154, .31), (391, .18), (915, .074)]:
        cue.pulse(.078, pitch, .37, level, pitch * .21, .11)
    cue.jet(.46, 280, 2800, .23, .14, .053)
    cue.pulse(.51, 59, .19, .52, 112, .045)
    cue.bubbles(.51, .95, 74)
    cue.save(weapon=True, echo=.206, rms=.075)

    cue = Cue('impact', 1.03)
    cue.jet(0, 420, 7000, .042, .51)
    cue.jet(.01, 53, 630, .166, .62)
    cue.jet(.032, 44, 129, .257, .53)
    cue.pulse(0, 52, .167, .72, 223, .048)
    for _ in range(24):
        delay = cue.random.uniform(.04, .58)
        cue.jet(delay, 340, 5170, .017, .09 * (1-delay))
    # Recoil resolves impact sounds directly under sounds/ in headless mode.
    cue.save(echo=.112, rms=.057)


if __name__ == '__main__':
    controls()
    weapons()
