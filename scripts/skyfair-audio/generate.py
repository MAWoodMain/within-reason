#!/usr/bin/env python3
"""Synthesize Skyfair's original dry cues. Requires NumPy and libsndfile for Vorbis."""
from __future__ import annotations

import argparse
import ctypes as C
import ctypes.util
import hashlib
import math
from pathlib import Path
import struct
import wave

import numpy as np

RATE = 44100
ROOT = Path(__file__).resolve().parents[2]
SOURCE = Path(__file__).resolve().parent
COMMON = ROOT / "mutators/tower-defense/sounds/skyfair"
TOWERS = ("springneedle", "spoolspinner", "confettimortar", "rivetpress", "kitereel", "lanternhouse")
COMMON_NAMES = (
    "pop_1", "pop_2", "pop_3", "pop_4", "seam_1", "seam_2",
    "armor_1", "armor_2", "boss_drum", "boss_whale",
    "build", "sell", "rank", "leak", "wave_start", "victory", "defeat",
)


def seed_for(name: str) -> int:
    return int.from_bytes(hashlib.sha256(name.encode()).digest()[:8], "little")


class Score:
    def __init__(self, name: str, duration: float):
        self.samples = np.zeros(round(duration * RATE))
        self.rng = np.random.default_rng(seed_for(name))

    def layer(self, start: float, data: np.ndarray, gain: float = 1.0):
        i = round(start * RATE)
        n = min(len(data), len(self.samples) - i)
        if n > 0:
            self.samples[i:i+n] += data[:n] * gain

    def tone(self, start: float, dur: float, f0: float, f1: float | None = None,
             gain: float = 1, attack: float = .003, decay: float = 3,
             partials=(1.0,), vibrato: float = 0):
        n = max(1, round(dur * RATE))
        t = np.arange(n) / RATE
        f1 = f0 if f1 is None else f1
        phase = 2 * np.pi * (f0*t + (f1-f0)*t*t/(2*dur))
        if vibrato:
            phase += vibrato * np.sin(2*np.pi*5.2*t)
        out = np.zeros(n)
        for i, amp in enumerate(partials):
            out += amp * np.sin(phase*(i+1))
        env = np.minimum(1, t/max(attack, 1/RATE)) * np.exp(-decay*t/dur)
        env *= np.minimum(1, (dur-t)/max(.006, dur*.08))
        self.layer(start, out*env, gain)

    def bell(self, start: float, dur: float, f: float, gain: float = 1):
        n = round(dur * RATE)
        t = np.arange(n) / RATE
        out = np.zeros(n)
        for ratio, amp, loss in ((1, 1, 4), (2.01, .52, 6), (2.76, .35, 8),
                                 (4.18, .2, 11), (5.42, .09, 16)):
            out += amp*np.sin(2*np.pi*f*ratio*t)*np.exp(-loss*t/dur)
        out *= np.minimum(1, t/.002)*np.minimum(1, (dur-t)/.012)
        self.layer(start, out, gain)

    def noise(self, start: float, dur: float, low: float, high: float,
              gain: float = 1, attack: float = .003, decay: float = 4,
              flutter: float = 0):
        n = max(16, round(dur*RATE))
        t = np.arange(n) / RATE
        raw = self.rng.standard_normal(n)
        freq = np.fft.rfftfreq(n, 1/RATE)
        shape = (1-np.exp(-(freq/max(low, 1))**4))*np.exp(-(freq/high)**4)
        out = np.fft.irfft(np.fft.rfft(raw)*shape, n)
        out /= max(np.std(out), 1e-9)
        env = np.minimum(1, t/max(attack, 1/RATE))*np.exp(-decay*t/dur)
        env *= np.minimum(1, (dur-t)/max(.004, dur*.06))
        if flutter:
            env *= .55 + .45*np.sin(2*np.pi*flutter*t)**2
        self.layer(start, out*env, gain)

    def hammer(self, start: float, f: float, gain: float = 1):
        self.noise(start, .045, 900, 7000, .30*gain, .001, 7)
        self.bell(start, .23, f, .44*gain)
        self.tone(start, .14, f*.47, f*.28, .45*gain, .001, 5)


def render(name: str) -> np.ndarray:
    if name == "springneedle":
        s = Score(name, .34)
        s.tone(0, .20, 820, 260, .45, .008, 2, (1, .36, .17))
        s.tone(.08, .16, 310, 710, .25, .006, 4)
        s.noise(.125, .09, 1800, 9500, .36, .001, 6)
        s.bell(.129, .18, 1550, .15)
    elif name == "spoolspinner":
        s = Score(name, .52)
        for i in range(8):
            at = i*.045 - i*i*.002
            s.tone(at, .085, 460+i*27, 330+i*19, .28, .001, 5, (1, .42, .23))
            s.noise(at, .025, 650, 4200, .12, .001, 7)
        s.bell(.27, .22, 620, .17)
    elif name == "confettimortar":
        s = Score(name, .85)
        s.tone(0, .36, 145, 57, .76, .002, 3, (1, .38, .14))
        s.noise(.005, .21, 100, 1900, .40, .003, 5)
        s.bell(.012, .45, 240, .25)
        s.noise(.12, .62, 2200, 8500, .11, .05, 3, 31)
    elif name == "rivetpress":
        s = Score(name, .70)
        s.hammer(0, 370, .9)
        s.hammer(.145, 285, 1.25)
        s.tone(.145, .30, 105, 49, .56, .001, 4)
        s.noise(.16, .17, 1800, 6300, .18, .003, 5)
    elif name == "kitereel":
        s = Score(name, .58)
        s.noise(0, .42, 850, 6500, .22, .10, 1.8, 47)
        s.tone(.02, .36, 330, 1550, .30, .025, 1.2, (1, .3, .16))
        s.bell(.35, .20, 1040, .22)
    elif name == "lanternhouse":
        s = Score(name, 1.0)
        s.bell(0, .75, 880, .50)
        s.bell(.14, .78, 1320, .30)
        s.tone(.02, .44, 440, 444, .12, .045, 3)
    elif name.startswith("pop_"):
        k = int(name[-1])-1
        s = Score(name, .26)
        s.tone(0, .17, 310+k*57, 118+k*12, .62, .001, 3.8, (1, .25))
        s.noise(.001, .06, 550+k*120, 4500+k*450, .23, .001, 6)
        s.tone(.047, .10, 580+k*45, 390+k*32, .15, .002, 5)
    elif name.startswith("seam_"):
        k = int(name[-1])-1
        s = Score(name, .64)
        s.tone(0, .26, 245+k*40, 96, .40, .001, 3)
        s.noise(.012, .51, 900+k*420, 8500, .40, .017, 2.5, 46+k*11)
        for i in range(4):
            s.tone(.05+i*.065, .04, 850+i*160, 370+i*45, .11, .001, 5)
    elif name.startswith("armor_"):
        k = int(name[-1])-1
        s = Score(name, .59)
        s.hammer(0, 220+k*66, .9)
        s.noise(.008, .25, 1500, 7600, .25, .001, 5, 63)
        s.bell(.068, .41, 670+k*170, .22)
    elif name == "boss_drum":
        s = Score(name, 1.62)
        for at in (0, .235):
            s.tone(at, .24, 185, 78, .58, .001, 3)
            s.noise(at, .18, 1300, 8000, .32, .001, 4, 72)
        s.tone(.54, .83, 126, 58, .68, .004, 2.5, (1, .42, .15))
        s.noise(.54, .36, 280, 2700, .24, .002, 4, 58)
    elif name == "boss_whale":
        s = Score(name, 2.35)
        for f in (81, 83.2, 121.5):
            s.tone(.02, 2.20, f*.81, f, .23, .23, 1.0, (1, .50, .23, .12), .20)
        s.noise(.04, 1.85, 140, 1100, .065, .35, 1.2)
    elif name == "build":
        s = Score(name, .50)
        s.hammer(0, 470, .5)
        s.bell(.085, .38, 740, .44)
    elif name == "sell":
        s = Score(name, .48)
        s.bell(0, .35, 920, .39)
        s.bell(.11, .35, 620, .30)
    elif name == "rank":
        s = Score(name, .94)
        for at, f in ((0, 523.25), (.13, 659.25), (.26, 783.99)):
            s.bell(at, .65, f, .37)
    elif name == "leak":
        s = Score(name, .76)
        for at, f in ((0, 390), (.23, 310)):
            s.tone(at, .47, f, f*.74, .43, .009, 2, (1, .25, .12))
            s.noise(at, .065, 850, 3300, .11, .001, 5)
    elif name == "wave_start":
        s = Score(name, 1.05)
        for at, f in ((0, 293.66), (.20, 440), (.39, 587.33)):
            s.tone(at, .58, f, f*.999, .34, .012, 2.5, (1, .35, .18))
            s.bell(at, .52, f*2, .15)
    elif name == "victory":
        s = Score(name, 1.65)
        for at, f in ((0, 523.25), (.19, 659.25), (.38, 783.99), (.65, 1046.5)):
            s.bell(at, .90, f, .38)
            s.tone(at, .52, f/2, f/2, .14, .012, 3, (1, .2))
    elif name == "defeat":
        s = Score(name, 1.48)
        for at, f in ((0, 392), (.26, 329.63), (.53, 261.63)):
            s.tone(at, .88, f, f*.997, .39, .015, 2.2, (1, .34, .12))
            s.bell(at, .72, f/2, .14)
    else:
        raise ValueError(name)
    return s.samples


def waterfront(duration=18):
    """Circular stereo synthesis. All noise and modulation wrap at the loop boundary."""
    n = round(duration*RATE)
    t = np.arange(n)/RATE
    rng = np.random.default_rng(seed_for("waterfront"))
    f = np.fft.rfftfreq(n, 1/RATE)
    def circular_noise(lo, hi):
        data = rng.standard_normal(n)
        filt = (1-np.exp(-(f/lo)**4))*np.exp(-(f/hi)**4)
        data = np.fft.irfft(np.fft.rfft(data)*filt, n)
        return data/max(np.std(data), 1e-9)
    # Integer cycles over the full loop keep the sea and wind continuous.
    swell = .56 + .19*np.sin(2*np.pi*3*t/duration+.8) + .15*np.sin(2*np.pi*5*t/duration)
    wash = circular_noise(65, 920)*swell
    foam = circular_noise(950, 4200)*(.42+.19*np.sin(2*np.pi*4*t/duration))
    wind = circular_noise(100, 510)
    left = .061*wash + .019*foam + .022*wind + .018*circular_noise(240, 1900)
    right = .054*wash + .014*foam + .018*wind + .025*circular_noise(240, 1900)
    # Soft distant buoy bells and gull-like calls, wholly inside the loop.
    for at, pan, freq in ((2.3, -.55, 620), (11.2, .65, 510)):
        m = round(1.2*RATE)
        tt = np.arange(m)/RATE
        bell = (np.sin(2*np.pi*freq*tt) + .36*np.sin(2*np.pi*freq*2.01*tt))
        bell *= np.minimum(1, tt/.007)*np.exp(-tt*5)*np.minimum(1, (1.2-tt)/.04)*.055
        i = round(at*RATE)
        left[i:i+m] += bell*(1-pan)/2
        right[i:i+m] += bell*(1+pan)/2
    for at, pan in ((5.1, .7), (5.6, .8), (14.0, -.7)):
        m = round(.36*RATE)
        tt = np.arange(m)/RATE
        phase = 2*np.pi*(1150*tt + 240*np.sin(np.pi*tt/.36)*.36/np.pi)
        call = np.sin(phase)*np.sin(np.pi*tt/.36)**2*.035
        i = round(at*RATE)
        left[i:i+m] += call*(1-pan)/2
        right[i:i+m] += call*(1+pan)/2
    return np.column_stack((left, right))


def peak_normalize(samples, peak):
    return samples * (peak/max(np.max(np.abs(samples)), 1e-12))


def write_wave(path: Path, samples: np.ndarray, bits: int):
    path.parent.mkdir(parents=True, exist_ok=True)
    channels = 1 if samples.ndim == 1 else samples.shape[1]
    limit = (1 << (bits-1))-1
    data = np.rint(np.clip(samples, -1, 1)*limit).astype(np.int32).ravel()
    if bits == 24:
        raw = np.column_stack((data & 255, (data >> 8) & 255, (data >> 16) & 255)).astype(np.uint8).tobytes()
    else:
        raw = data.astype("<i2").tobytes()
    with wave.open(str(path), "wb") as out:
        out.setparams((channels, bits//8, RATE, len(samples), "NONE", "not compressed"))
        out.writeframes(raw)


def canonical_ogg(path: Path):
    """Fix the container serial and CRC so repeated renders have identical bytes."""
    data = bytearray(path.read_bytes())
    pos = 0
    while pos < len(data):
        if data[pos:pos+4] != b"OggS":
            raise ValueError("Invalid Ogg page")
        segments = data[pos+26]
        size = 27+segments+sum(data[pos+27:pos+27+segments])
        data[pos+14:pos+18] = struct.pack("<I", 0x534B5946)
        data[pos+22:pos+26] = b"\0"*4
        crc = 0
        for byte in data[pos:pos+size]:
            crc ^= byte << 24
            for _ in range(8):
                crc = ((crc << 1) ^ (0x04C11DB7 if crc & 0x80000000 else 0)) & 0xffffffff
        data[pos+22:pos+26] = struct.pack("<I", crc)
        pos += size
    path.write_bytes(data)


def write_ogg(path: Path, samples: np.ndarray):
    class Info(C.Structure):
        _fields_ = [("frames", C.c_int64), ("samplerate", C.c_int), ("channels", C.c_int),
                    ("format", C.c_int), ("sections", C.c_int), ("seekable", C.c_int)]
    libname = ctypes.util.find_library("sndfile")
    if not libname:
        raise RuntimeError("libsndfile is required to encode the stereo Ogg Vorbis loop")
    lib = C.CDLL(libname)
    lib.sf_open.argtypes = [C.c_char_p, C.c_int, C.POINTER(Info)]
    lib.sf_open.restype = C.c_void_p
    lib.sf_writef_float.argtypes = [C.c_void_p, C.POINTER(C.c_float), C.c_int64]
    lib.sf_writef_float.restype = C.c_int64
    lib.sf_close.argtypes = [C.c_void_p]
    path.parent.mkdir(parents=True, exist_ok=True)
    info = Info(0, RATE, 2, 0x200000 | 0x0060, 0, 0)  # SF_FORMAT_OGG | SF_FORMAT_VORBIS
    handle = lib.sf_open(str(path).encode(), 0x20, C.byref(info))
    if not handle:
        raise RuntimeError("Unable to open Vorbis output")
    floats = np.ascontiguousarray(samples, dtype=np.float32)
    written = lib.sf_writef_float(handle, floats.ctypes.data_as(C.POINTER(C.c_float)), len(floats))
    lib.sf_close(handle)
    if written != len(floats):
        raise RuntimeError("Incomplete Vorbis output")
    canonical_ogg(path)


def preview(cues: dict[str, np.ndarray], ambience: np.ndarray, path: Path):
    duration = 29
    out = np.zeros((RATE*duration, 2))
    out[:len(ambience)] += ambience*.40
    out[len(ambience):] += ambience[:len(out)-len(ambience)]*.40
    schedule = [
        (.5, "springneedle", -.5), (1.25, "spoolspinner", .3),
        (2.0, "confettimortar", -.3), (3.1, "rivetpress", .3),
        (4.05, "kitereel", .65), (4.85, "lanternhouse", -.6),
        (6.2, "pop_1", -.5), (6.4, "pop_2", .2), (6.6, "pop_3", .7),
        (6.8, "pop_4", -.2), (7.6, "seam_1", -.3), (8.5, "seam_2", .5),
        (9.3, "armor_1", -.3), (10.1, "armor_2", .4), (11.0, "boss_drum", 0),
        (13.1, "boss_whale", 0), (15.8, "build", -.4), (16.5, "sell", .4),
        (17.2, "rank", 0), (18.4, "leak", 0), (19.4, "wave_start", 0),
        (21.0, "victory", 0), (23.1, "defeat", 0),
    ]
    for at, name, pan in schedule:
        data = cues[name]*.62
        i = round(at*RATE)
        out[i:i+len(data), 0] += data*math.sqrt((1-pan)/2)
        out[i:i+len(data), 1] += data*math.sqrt((1+pan)/2)
    # Fade the preview endpoints only; the exported ambience is circular.
    fade = round(.25*RATE)
    out[:fade] *= np.linspace(0, 1, fade)[:, None]
    out[-fade:] *= np.linspace(1, 0, fade)[:, None]
    write_wave(path, peak_normalize(out, .90), 16)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--preview", type=Path, help="write a stereo demonstration WAV")
    args = parser.parse_args()
    cues = {}
    for name in (*TOWERS, *COMMON_NAMES):
        # Dry masters are stored at 24 bits; runtime exports use 16-bit mono PCM.
        master = peak_normalize(render(name), .96)
        write_wave(SOURCE / "masters" / (name + ".wav"), master, 24)
        cue = peak_normalize(np.tanh(master*1.12), .82)
        cues[name] = cue
        if name in TOWERS:
            dest = ROOT / "mutators/units" / ("zzz_skyfair_" + name) / "sounds/skyfair"
        else:
            dest = COMMON
        write_wave(dest / (name + ".wav"), cue, 16)
    ambience = peak_normalize(waterfront(), .90)
    write_wave(SOURCE / "masters/waterfront.wav", ambience, 24)
    ambience = peak_normalize(ambience, .55)
    write_ogg(COMMON / "waterfront.ogg", ambience)
    if args.preview:
        write_wave_preview = args.preview
        write_wave_preview.parent.mkdir(parents=True, exist_ok=True)
        preview(cues, ambience, write_wave_preview)
    print(f"Rendered {len(cues)} mono cues and one stereo loop.")


if __name__ == "__main__":
    main()
