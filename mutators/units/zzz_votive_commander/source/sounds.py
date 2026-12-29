"""Saint Vesper sound bank. Run with NumPy to rebuild the mono PCM files.

The great bell answers a single hammer strike with beating pairs of bronze
modes. The suits carry the same resonance in a much smaller steel fork.
BAR registers sounds/weapons by filename and spatializes them per shot.
"""

from pathlib import Path
import wave
import numpy as np

OUT = Path(__file__).resolve().parents[1] / "sounds"
RATE = 44100
TAU = 2 * np.pi


class Strike:
    def __init__(self, name, duration):
        self.name = "zzz_votive_" + name
        self.rng = np.random.default_rng(list(self.name.encode()))
        self.t = np.arange(round(RATE * duration)) / RATE
        self.mix = np.zeros_like(self.t)

    def tone(self, at, hz, gain, decay, attack=.001, bend=0, slide=.025):
        # An exponential pitch sweep settles on the resonant frequency.
        x = np.maximum(0, self.t - at)
        phase = hz * x + bend * slide * (1 - np.exp(-x / slide))
        self.mix += gain * np.sin(TAU * phase) * (1 - np.exp(-x / attack)) * np.exp(-x / decay)

    def noise(self, at, low, high, gain, decay, attack=.001):
        x = np.maximum(0, self.t - at)
        f = np.fft.rfftfreq(len(x), 1 / RATE)
        band = (1 - np.exp(-(f / low)**4)) * np.exp(-(f / high)**2)
        v = np.fft.irfft(np.fft.rfft(self.rng.standard_normal(len(x))) * band, len(x))
        self.mix += gain * v / v.std() * (1 - np.exp(-x / attack)) * np.exp(-x / decay)

    def latch(self, at, hz, gain):
        self.noise(at, 900, 7600, .36 * gain, .009)
        self.noise(at, 80, 420, .38 * gain, .029)
        for ratio, weight in [(1, .68), (2.73, .28), (4.51, .15), (8.07, .08)]:
            self.tone(at, hz * ratio, gain * weight, .068 / np.sqrt(ratio), bend=hz * .66, slide=.003)

    def fork(self, at, hz, gain, decay, attack=.006):
        for shift, weight in [(0, .7), (2.1, .32)]:
            self.tone(at, hz + shift, gain * weight, decay, attack)
        # A short clang at the first flexural overtone gives way to the pure ring.
        self.tone(at, 6.26 * hz, gain * .13, .028, attack)
        self.tone(at, hz * 2, gain * .12, decay * .42, attack)

    def bronze(self, at, hz, gain, decay):
        # Hum, prime, tierce, quint, nominal, then progressively shorter upper modes.
        for ratio, power, sustain in [
            (.504, .60, 1.2), (1, 1, .95), (1.201, .52, .83), (1.51, .23, .57),
            (2.008, .68, .77), (2.675, .42, .46), (3.031, .26, .42), (4.13, .43, .35),
            (5.46, .28, .24), (6.91, .22, .19), (8.88, .18, .12), (12.2, .11, .08),
        ]:
            freq = hz * ratio
            self.tone(at, freq, gain * power * .68, decay * sustain, .003)
            self.tone(at, freq * 1.003, gain * power * .35, decay * sustain, .004)

    def write(self, *, weapon=False, room=.15):
        # Diffuse furnace-hall return. Keep direct transients sharp for RTS cues.
        n = len(self.mix)
        ir = self.rng.standard_normal(n) * np.exp(-self.t / room)
        ir[self.t < .024] = 0
        ir = np.convolve(ir, np.hanning(15), mode="same")
        ir *= .19 / np.linalg.norm(ir)
        ir[0] = 1
        ir[round(.043 * RATE)] += .18
        ir[round(.079 * RATE)] -= .13
        wet = np.fft.irfft(np.fft.rfft(self.mix, 2*n) * np.fft.rfft(ir, 2*n))[:n]
        wet *= np.clip((self.t[-1] - self.t) / room, 0, 1)
        wet *= np.clip(self.t / .001, 0, 1)
        # Short rapid-fire shots sit lower than selection clicks and the shift bell.
        peak = .67 if weapon else .8
        rms = .085 if weapon else .12
        wet *= min(rms / np.sqrt(np.mean(wet**2)), 1.4 / abs(wet).max())
        pcm = np.rint(32767 * peak * np.tanh(wet)).astype("<i2")
        assert np.isfinite(wet).all() and pcm[0] == pcm[-1] == 0
        folder = OUT / "weapons" if weapon else OUT
        folder.mkdir(parents=True, exist_ok=True)
        with wave.open(str(folder / (self.name + ".wav")), "wb") as f:
            f.setparams((1, 2, RATE, 0, "NONE", "not compressed"))
            f.writeframes(pcm.tobytes())


def muster():
    # One working bell. The second stays silent. The faint delayed response is
    # the tuning forks inside the suits, vibrating in sympathy with the nominal.
    for name, hz, length in [("bell", 173, 4.1), ("hall", 257, 2.25)]:
        s = Strike(name, length)
        s.latch(0, 96, .85)
        s.noise(.065, 75, 580, 1.3, .068)
        s.noise(.065, 950, 6800, .82, .019)
        s.bronze(.065, hz, 1, length * .31)
        for i in range(4):
            s.fork(length * .19 + .046*i, hz * 2.008 + i * .55, .23, length * .18, .052)
        s.write(room=length * .13)


def responses():
    # Pneumatic armor locks, engine start, turbine, hull and workshop.
    for name, base, delay, fork in [
        ("suit", 213, .085, 521), ("armor", 126, .128, 346), ("engine", 82, .193, 261),
        ("ship", 105, .164, 431), ("wing", 315, .072, 692), ("tool", 274, .107, 627),
        ("move", 186, .064, 346), ("attack", 143, .051, 434), ("build", 265, .086, 521),
    ]:
        order = name in ("move", "attack", "build")
        s = Strike(name, .34 if order else .62)
        s.latch(0, base * 1.4, .74)
        s.noise(.012, 400, 3600, .11, delay, .023)
        s.latch(delay, base, 1)
        s.fork(delay, fork, .29, .074 if order else .145)
        if name == "wing":
            s.tone(0, 818, .24, .19, .065, -494, .097)
            s.noise(.01, 120, 670, .29, .174, .044)
        elif name == "ship":
            s.noise(.03, 75, 650, .24, .23, .025)
            s.tone(.015, 87, .31, .22, .028, 37, .064)
        elif name in ("armor", "engine"):
            for i in range(4):
                s.latch(.034*i, 152 + i*11, .35)
            s.tone(delay, base * .71, .44, .086, bend=87)
        elif name in ("build", "tool"):
            s.latch(delay + .047, 514, .51)
        s.write(room=.08)

    for name, hz in [("cantor", 173), ("forge", 227), ("shrine", 346), ("watch", 286)]:
        s = Strike(name, .81)
        s.latch(0, hz, 1)
        s.bronze(.003, hz, .41, .196)
        s.fork(.078, hz * 2.008, .17, .21)
        if name == "forge":
            s.noise(0, 80, 530, .52, .13, .012)
            s.latch(.148, 124, 1.1)
        s.write()

    s = Strike("choir", .88)
    s.noise(0, 610, 3400, .14, .16, .072)
    for hz in (346, 348, 694):
        s.fork(.014, hz, .18, .255, .073)
        s.tone(0, hz, .065, .165, .03, -127, .049)
    s.write(room=.21)


def weapons():
    # Pressure wave, propellant, then the jacket of the casting rings.
    for name, hz, length in [
        ("flak", 374, .24), ("cannon", 267, .43), ("mortar", 186, .59),
        ("broadside", 146, .72), ("peal", 109, 1.06),
    ]:
        s = Strike(name, length)
        s.noise(0, 830, 8200, .75, .016)
        s.noise(.002, 67, 1270, .58, length * .17)
        s.tone(0, 42 + hz * .15, 1.12, length * .17, bend=162, slide=.021)
        s.bronze(.008, hz, .29, length * .33)
        s.latch(length * .32, hz * 1.8, .32)
        s.write(weapon=True, room=length * .24)

    for name, hz, length in [("pulse", 290, .18), ("carbine", 575, .25), ("lance", 185, .66)]:
        s = Strike(name, length)
        s.latch(0, 200, .7)
        s.tone(0, hz, .8, length * .19, bend=hz * 3, slide=length * .093)
        s.tone(0, hz * .5, .64, length * .26, bend=hz, slide=length * .063)
        s.fork(.008, hz * 2.008, .23, length * .28)
        s.noise(.002, 350, 4200, .25, length * .21)
        s.write(weapon=True, room=length * .23)

    for name, hz, high, length in [
        ("missile", 397, 4800, .44), ("torpedo", 197, 860, .69),
        ("furnace", 92, 2700, .72), ("release", 463, 3700, .28),
    ]:
        s = Strike(name, length)
        s.latch(0, hz, .62)
        s.noise(.009, 68, high, .25, length * .29, .013)
        s.noise(.014, 54, 380, .46, length * .24, .012)
        s.tone(.012, hz * .52, .23, length * .23, .01, hz * 1.6, length * .19)
        s.fork(.014, hz, .14, length * .22)
        s.write(weapon=True, room=length * .19)

    # Stillness pulls the sound inward, then seals it off.
    s = Strike("stillness", .48)
    s.fork(0, 693, .34, .18)
    s.noise(0, 460, 3800, .21, .13)
    s.mix = s.mix[::-1].copy()
    s.tone(0, 75, .58, .092, bend=960, slide=.033)
    s.write(weapon=True, room=.035)

    s = Strike("arc", .71)
    for t in (0, .019, .071, .112):
        s.noise(t, 960, 9800, .7, .009)
        s.noise(t, 70, 1820, .65, .032)
        s.tone(t, 114, .75, .056, bend=703, slide=.007)
    s.fork(.112, 693, .28, .14)
    s.write(weapon=True, room=.14)


if __name__ == "__main__":
    muster()
    responses()
    weapons()
