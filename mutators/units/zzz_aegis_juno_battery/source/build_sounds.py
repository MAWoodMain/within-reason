#!/usr/bin/env python3
"""
Procedural 16-bit PCM 44.1kHz mono WAV SFX synthesizer for `zzz_aegis_juno_battery`.

All sounds are written into BAR's auto-scanned subdirectories:
  - sounds/weapons/zzz_aegis_juno_lock.wav       (Tactical phased-array lock chirp)
  - sounds/weapons/zzz_aegis_juno_launch.wav     (Pneumatic canister pop + counter-missile ignition)
  - sounds/weapons/zzz_aegis_juno_intercept.wav  (High-altitude EMP chaff flak airburst)
  - sounds/buildings/zzz_aegis_juno_select.wav   (Phased-array station telemetry hum + double ping)
  - sounds/buildings/zzz_aegis_juno_ok.wav       (Mechanical autoloader latch + confirm chime)

Mono 16-bit PCM ensures proper OpenAL 3D spatialization in Recoil/BAR and automatic
registration by BAR's `gamedata/sounds.lua`.
"""

from __future__ import annotations

import wave
from pathlib import Path

import numpy as np

SR = 44100
UNIT_DIR = Path(__file__).resolve().parents[1]


def _fft_filter(x: np.ndarray, lo_hz: float | None = None, hi_hz: float | None = None) -> np.ndarray:
    """Zero-phase brickwall-smoothed frequency filter via rFFT."""
    n = len(x)
    spec = np.fft.rfft(x)
    freqs = np.fft.rfftfreq(n, d=1.0 / SR)
    mask = np.ones_like(freqs)
    if lo_hz is not None and lo_hz > 0:
        # Smooth 4th-order high-pass rolloff
        mask *= 1.0 / np.sqrt(1.0 + (lo_hz / np.maximum(freqs, 1e-6)) ** 6)
    if hi_hz is not None and hi_hz > 0:
        mask *= 1.0 / np.sqrt(1.0 + (freqs / hi_hz) ** 6)
    return np.fft.irfft(spec * mask, n=n)


def _soft_clip(x: np.ndarray, drive: float = 1.4) -> np.ndarray:
    return np.tanh(x * drive) / np.tanh(drive)


def _fade_edges(x: np.ndarray, fade_in_s: float = 0.004, fade_out_s: float = 0.025) -> np.ndarray:
    out = x.copy()
    n_in = min(len(out), int(SR * fade_in_s))
    n_out = min(len(out), int(SR * fade_out_s))
    if n_in > 1:
        out[:n_in] *= np.linspace(0.0, 1.0, n_in)
    if n_out > 1:
        out[-n_out:] *= np.linspace(1.0, 0.0, n_out)
    return out


def _write_wav(path: Path, samples: np.ndarray, peak: float = 0.88) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    x = np.nan_to_num(samples, nan=0.0, posinf=0.0, neginf=0.0)
    x = _fade_edges(x)
    mx = float(np.max(np.abs(x)))
    if mx > 1e-6:
        x = x * (peak / mx)
    pcm = np.clip(x * 32767.0, -32768.0, 32767.0).astype("<i2")
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(pcm.tobytes())
    print(f"[sound] Wrote {path.relative_to(UNIT_DIR)} ({len(pcm) / SR:.2f}s, {path.stat().st_size} B)")


def make_lock_chirp(rng: np.random.Generator) -> np.ndarray:
    """Crisp triple-pulse tactical phased-array radar lock acquisition chirp."""
    dur = 0.42
    t = np.linspace(0.0, dur, int(SR * dur), endpoint=False)
    sig = np.zeros_like(t)

    # Three escalating precision telemetry pings
    pulses = [(0.01, 0.075, 1180.0, 1480.0), (0.11, 0.075, 1480.0, 1860.0), (0.21, 0.16, 1980.0, 2240.0)]
    for t0, length, f0, f1 in pulses:
        mask = (t >= t0) & (t < t0 + length)
        lt = t[mask] - t0
        env = np.sin(np.pi * np.clip(lt / length, 0.0, 1.0)) ** 0.55 * np.exp(-lt * 6.5)
        phase = 2.0 * np.pi * (f0 * lt + 0.5 * (f1 - f0) * (lt ** 2) / length)
        # Clean carrier + subtle FM metallic harmonic
        tone = np.sin(phase + 0.35 * np.sin(phase * 2.01)) + 0.25 * np.sin(phase * 3.0)
        sig[mask] += env * tone

    # Subtle filtered static bed beneath lock acquisition
    noise = _fft_filter(rng.standard_normal(len(t)), lo_hz=2200, hi_hz=6800)
    sig += noise * np.exp(-t * 9.0) * 0.06
    return _soft_clip(sig, drive=1.2)


def make_launch(rng: np.random.Generator) -> np.ndarray:
    """Punchy canister ejection thump + rapid high-velocity counter-missile booster roar + plasma whine."""
    dur = 0.95
    t = np.linspace(0.0, dur, int(SR * dur), endpoint=False)

    # Layer 1: Pneumatic tube ejection pop / mechanical breech thump (0..0.14s)
    thump_freq = 165.0 * np.exp(-t * 19.0) + 46.0
    thump_phase = 2.0 * np.pi * np.cumsum(thump_freq) / SR
    thump = np.sin(thump_phase) * np.exp(-t * 16.0) * 1.15

    # Metallic tube ring transient
    ring = (
        np.sin(2.0 * np.pi * 640.0 * t) * 0.30
        + np.sin(2.0 * np.pi * 1120.0 * t) * 0.18
    ) * np.exp(-t * 28.0)

    # Layer 2: Solid-fuel counter-missile ignition whoosh (band-shaped rocket noise)
    raw_noise = rng.standard_normal(len(t))
    low_roar = _fft_filter(raw_noise, lo_hz=90.0, hi_hz=720.0)
    mid_jet = _fft_filter(raw_noise, lo_hz=700.0, hi_hz=3600.0)
    hi_hiss = _fft_filter(raw_noise, lo_hz=3400.0, hi_hz=11000.0)

    jet_env = (1.0 - np.exp(-t * 42.0)) * np.exp(-np.maximum(0.0, t - 0.07) * 3.4)
    hiss_env = (1.0 - np.exp(-t * 60.0)) * np.exp(-np.maximum(0.0, t - 0.05) * 4.8)
    rocket = low_roar * jet_env * 1.1 + mid_jet * jet_env * 0.95 + hi_hiss * hiss_env * 0.45

    # Layer 3: Rising electric EMP guidance whine (distinguishes it from dumb rockets)
    whine_freq = 420.0 + 1350.0 * (1.0 - np.exp(-t * 4.5))
    whine_phase = 2.0 * np.pi * np.cumsum(whine_freq) / SR
    whine = (
        np.sin(whine_phase) * 0.18 + np.sin(whine_phase * 2.0) * 0.07
    ) * np.exp(-np.maximum(0.0, t - 0.06) * 4.2) * (1.0 - np.exp(-t * 25.0))

    mix = thump + ring + rocket + whine
    return _soft_clip(mix, drive=1.55)


def make_intercept(rng: np.random.Generator) -> np.ndarray:
    """High-altitude EMP chaff airburst: razor snap + resonant shockwave + crackling ionized tail."""
    dur = 1.25
    t = np.linspace(0.0, dur, int(SR * dur), endpoint=False)

    # Layer 1: Razor-sharp electromagnetic discharge snap (first 45ms)
    snap_noise = _fft_filter(rng.standard_normal(len(t)), lo_hz=1800.0, hi_hz=14000.0)
    snap = snap_noise * np.exp(-t * 48.0) * 1.45

    # Layer 2: Deep resonant airburst punch (sweeping 140Hz -> 34Hz)
    boom_freq = 34.0 + 115.0 * np.exp(-t * 11.0)
    boom_phase = 2.0 * np.pi * np.cumsum(boom_freq) / SR
    boom = np.sin(boom_phase) * np.exp(-t * 5.2) * 1.2

    # Layer 3: Mid-band shockwave body
    blast_noise = _fft_filter(rng.standard_normal(len(t)), lo_hz=110.0, hi_hz=1600.0)
    blast = blast_noise * (1.0 - np.exp(-t * 95.0)) * np.exp(-t * 4.0) * 0.95

    # Layer 4: Descending EMP pulse sweep + shimmering ionized chaff crackle tail
    emp_freq = 1650.0 * np.exp(-t * 3.4) + 140.0
    emp_phase = 2.0 * np.pi * np.cumsum(emp_freq) / SR
    emp_sweep = np.sin(emp_phase + 0.9 * np.sin(emp_phase * 1.5)) * np.exp(-t * 4.4) * 0.42

    # Sparse high-voltage arcs in the tail (0.08s..1.1s)
    crackle_base = _fft_filter(rng.standard_normal(len(t)), lo_hz=3200.0, hi_hz=12500.0)
    spark_gate = (np.abs(rng.standard_normal(len(t))) > 2.35).astype(np.float64)
    # Smear tiny sparks over ~2ms
    kernel = np.exp(-np.linspace(0.0, 5.0, int(SR * 0.004)))
    spark_env = np.convolve(spark_gate, kernel, mode="same")
    spark_env = np.clip(spark_env, 0.0, 1.0) * np.exp(-t * 2.5)
    crackle = crackle_base * spark_env * 0.55

    mix = snap + boom + blast + emp_sweep + crackle
    return _soft_clip(mix, drive=1.65)


def make_select(rng: np.random.Generator) -> np.ndarray:
    """Clean futuristic radar-battery activation hum + twin telemetry confirmation ping."""
    dur = 0.52
    t = np.linspace(0.0, dur, int(SR * dur), endpoint=False)

    # Warm low-frequency radar capacitor hum (110 Hz + 220 Hz)
    hum_env = np.sin(np.pi * np.clip(t / dur, 0.0, 1.0)) ** 0.65
    hum = (
        np.sin(2.0 * np.pi * 112.0 * t) * 0.24
        + np.sin(2.0 * np.pi * 224.0 * t) * 0.14
        + np.sin(2.0 * np.pi * 336.0 * t) * 0.06
    ) * hum_env

    # Crisp twin sonar/telemetry pings (A5 -> E6)
    pings = np.zeros_like(t)
    for t0, freq in [(0.025, 880.0), (0.135, 1318.5)]:
        mask = t >= t0
        lt = t[mask] - t0
        pings[mask] += (
            (np.sin(2.0 * np.pi * freq * lt) + 0.22 * np.sin(2.0 * np.pi * freq * 2.0 * lt))
            * np.exp(-lt * 16.0)
            * 0.55
        )

    air = _fft_filter(rng.standard_normal(len(t)), lo_hz=1200.0, hi_hz=4200.0) * hum_env * 0.03
    return _soft_clip(hum + pings + air, drive=1.15)


def make_ok(rng: np.random.Generator) -> np.ndarray:
    """Crisp autoloader relay click + affirmative electronic chime when queueing interceptors."""
    dur = 0.36
    t = np.linspace(0.0, dur, int(SR * dur), endpoint=False)

    # Short mechanical latch click
    click = _fft_filter(rng.standard_normal(len(t)), lo_hz=900.0, hi_hz=5500.0) * np.exp(-t * 95.0) * 0.65

    # Ascending clean affirmative chime (G5 -> B5)
    chime = np.zeros_like(t)
    for t0, freq in [(0.015, 784.0), (0.095, 1174.66)]:
        mask = t >= t0
        lt = t[mask] - t0
        chime[mask] += (
            (np.sin(2.0 * np.pi * freq * lt) + 0.18 * np.sin(2.0 * np.pi * freq * 2.0 * lt))
            * np.exp(-lt * 17.0)
            * 0.52
        )

    return _soft_clip(click + chime, drive=1.15)


def main() -> None:
    rng = np.random.default_rng(20261220)
    _write_wav(UNIT_DIR / "sounds" / "weapons" / "zzz_aegis_juno_lock.wav", make_lock_chirp(rng), peak=0.80)
    _write_wav(UNIT_DIR / "sounds" / "weapons" / "zzz_aegis_juno_launch.wav", make_launch(rng), peak=0.90)
    _write_wav(UNIT_DIR / "sounds" / "weapons" / "zzz_aegis_juno_intercept.wav", make_intercept(rng), peak=0.92)
    _write_wav(UNIT_DIR / "sounds" / "buildings" / "zzz_aegis_juno_select.wav", make_select(rng), peak=0.72)
    _write_wav(UNIT_DIR / "sounds" / "buildings" / "zzz_aegis_juno_ok.wav", make_ok(rng), peak=0.72)


if __name__ == "__main__":
    main()
