#!/usr/bin/env python3
"""
MOBA Audio Pack Builder for Within Reason's BAR MOBA Mode ("Summoner's Rift").

Generates 34 broadcast-mastered Ogg Vorbis (`.ogg`) audio assets under
`mutators/moba-rift/sounds/moba/`:
  - Part A: 18 Neural MOBA Announcer Voice Lines (`22050` Hz mono) synthesized via
    `edge-tts` (`en-GB-SoniaNeural`, `rate="-6%"`, `pitch="-3Hz"`), decoded with
    PyAV (`av`), and mastered with high-pass cleanup, warm low-mid & presence EQ,
    subtle arena hall reverb (RT60 ~ 0.65s, 14% wet), and soft-knee broadcast limiting.
  - Part B: 16 Synthesized Hextech / Sci-Fi MOBA Sound Effects (`44100` Hz stereo/mono)
    crafted with layered FM bells, band-limited brass/harp synthesis, swept resonant
    noise whooshes, seismic sub drops, and hall reverb.

Usage:
  python scripts/moba_assets/build_audio.py
  python scripts/moba_assets/build_audio.py --sfx-only
  python scripts/moba_assets/build_audio.py --verify-only
"""

from __future__ import annotations

import argparse
import asyncio
import io
import json
import math
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Callable, Dict, List, Optional, Sequence, Tuple

import numpy as np
import soundfile as sf
from scipy import ndimage, signal

ROOT_DIR = Path(__file__).resolve().parent.parent.parent
DEFAULT_OUT_DIR = ROOT_DIR / "mutators" / "moba-rift" / "sounds" / "moba"

VO_SAMPLE_RATE = 22050
SFX_SAMPLE_RATE = 44100
TARGET_PEAK_DBFS = -1.5
TARGET_PEAK_LINEAR = 10.0 ** (TARGET_PEAK_DBFS / 20.0)  # ~0.8414
# libsndfile OGG/VORBIS compression_level: 0.0 = max quality (~q10), 1.0 = min bitrate.
# 0.10 gives studio-transparent Vorbis (~q9) with negligible MDCT peak overshoot.
OGG_COMPRESSION_LEVEL = 0.10

TTS_VOICE = "en-GB-SoniaNeural"
TTS_RATE = "-6%"
TTS_PITCH = "-3Hz"


@dataclass(frozen=True)
class VoiceSpec:
    filename: str
    script: str
    category: str


@dataclass(frozen=True)
class SfxSpec:
    filename: str
    description: str
    channels: int  # 1 = mono (3D-capable), 2 = stereo (2D UI/fanfare)
    target_dbfs: float
    builder: Callable[[int, np.random.Generator], np.ndarray]


# ---------------------------------------------------------------------------
# Part A: 18 Neural MOBA Announcer Voice Lines
# ---------------------------------------------------------------------------
VOICE_SPECS: Tuple[VoiceSpec, ...] = (
    VoiceSpec("vo_welcome.ogg", "Welcome to Summoner's Rift.", "Match Flow"),
    VoiceSpec("vo_minions_spawning.ogg", "Minions have spawned.", "Match Flow"),
    VoiceSpec("vo_first_blood.ogg", "First Blood!", "Combat"),
    VoiceSpec("vo_enemy_slain.ogg", "An enemy has been slain.", "Combat"),
    VoiceSpec("vo_ally_slain.ogg", "An ally has been slain.", "Combat"),
    VoiceSpec("vo_you_slain.ogg", "You have been slain.", "Combat"),
    VoiceSpec("vo_double_kill.ogg", "Double Kill!", "Multikill"),
    VoiceSpec("vo_triple_kill.ogg", "Triple Kill!", "Multikill"),
    VoiceSpec("vo_killing_spree.ogg", "Killing Spree!", "Multikill"),
    VoiceSpec("vo_turret_destroyed.ogg", "A turret has been destroyed.", "Structures"),
    VoiceSpec("vo_inhib_destroyed.ogg", "An inhibitor has been destroyed.", "Structures"),
    VoiceSpec("vo_inhib_respawned.ogg", "An inhibitor has respawned.", "Structures"),
    VoiceSpec("vo_drake_slain.ogg", "The Elemental Drake has been slain.", "Objectives"),
    VoiceSpec("vo_dragon_soul.ogg", "Dragon Soul has been claimed!", "Objectives"),
    VoiceSpec("vo_herald_slain.ogg", "The Rift Herald has been slain.", "Objectives"),
    VoiceSpec("vo_baron_slain.ogg", "Baron Nashor has been slain!", "Objectives"),
    VoiceSpec("vo_victory.ogg", "Victory!", "Endgame"),
    VoiceSpec("vo_defeat.ogg", "Defeat.", "Endgame"),
)


# ---------------------------------------------------------------------------
# Core DSP Utilities
# ---------------------------------------------------------------------------
def _ensure_2d(audio: np.ndarray) -> Tuple[np.ndarray, bool]:
    """Return (samples, channels) view and whether input was 1-D mono."""
    arr = np.asarray(audio, dtype=np.float64)
    if arr.ndim == 1:
        return arr[:, np.newaxis], True
    return arr, False


def _restore_shape(arr_2d: np.ndarray, was_1d: bool) -> np.ndarray:
    return arr_2d[:, 0] if was_1d else arr_2d


def highpass_filter(audio: np.ndarray, sr: int, cutoff_hz: float, order: int = 4) -> np.ndarray:
    x, was_1d = _ensure_2d(audio)
    sos = signal.butter(order, cutoff_hz, btype="highpass", fs=sr, output="sos")
    y = signal.sosfilt(sos, x, axis=0)
    return _restore_shape(y, was_1d)


def lowpass_filter(audio: np.ndarray, sr: int, cutoff_hz: float, order: int = 4) -> np.ndarray:
    x, was_1d = _ensure_2d(audio)
    nyq = 0.5 * sr
    cutoff = min(cutoff_hz, nyq * 0.95)
    sos = signal.butter(order, cutoff, btype="lowpass", fs=sr, output="sos")
    y = signal.sosfilt(sos, x, axis=0)
    return _restore_shape(y, was_1d)


def bandpass_filter(
    audio: np.ndarray, sr: int, low_hz: float, high_hz: float, order: int = 2
) -> np.ndarray:
    x, was_1d = _ensure_2d(audio)
    nyq = 0.5 * sr
    lo = max(20.0, min(low_hz, nyq * 0.85))
    hi = max(lo + 30.0, min(high_hz, nyq * 0.95))
    sos = signal.butter(order, [lo, hi], btype="bandpass", fs=sr, output="sos")
    y = signal.sosfilt(sos, x, axis=0)
    return _restore_shape(y, was_1d)


def peaking_eq(audio: np.ndarray, sr: int, freq_hz: float, gain_db: float, q: float = 1.0) -> np.ndarray:
    """RBJ Audio EQ Cookbook peaking EQ biquad filter."""
    x, was_1d = _ensure_2d(audio)
    a_amp = 10.0 ** (gain_db / 40.0)
    w0 = 2.0 * math.pi * freq_hz / sr
    cos_w0 = math.cos(w0)
    sin_w0 = math.sin(w0)
    alpha = sin_w0 / (2.0 * q)

    b0 = 1.0 + alpha * a_amp
    b1 = -2.0 * cos_w0
    b2 = 1.0 - alpha * a_amp
    a0 = 1.0 + alpha / a_amp
    a1 = -2.0 * cos_w0
    a2 = 1.0 - alpha / a_amp

    b = np.array([b0 / a0, b1 / a0, b2 / a0], dtype=np.float64)
    a = np.array([1.0, a1 / a0, a2 / a0], dtype=np.float64)
    y = signal.lfilter(b, a, x, axis=0)
    return _restore_shape(y, was_1d)


def high_shelf_eq(
    audio: np.ndarray, sr: int, freq_hz: float, gain_db: float, slope: float = 0.8
) -> np.ndarray:
    """RBJ high-shelf biquad for gentle air or warmth shaping."""
    x, was_1d = _ensure_2d(audio)
    a_amp = 10.0 ** (gain_db / 40.0)
    w0 = 2.0 * math.pi * freq_hz / sr
    cos_w0 = math.cos(w0)
    sin_w0 = math.sin(w0)
    alpha = (sin_w0 / 2.0) * math.sqrt((a_amp + 1.0 / a_amp) * (1.0 / slope - 1.0) + 2.0)
    two_sqrt_a_alpha = 2.0 * math.sqrt(a_amp) * alpha

    b0 = a_amp * ((a_amp + 1.0) + (a_amp - 1.0) * cos_w0 + two_sqrt_a_alpha)
    b1 = -2.0 * a_amp * ((a_amp - 1.0) + (a_amp + 1.0) * cos_w0)
    b2 = a_amp * ((a_amp + 1.0) + (a_amp - 1.0) * cos_w0 - two_sqrt_a_alpha)
    a0 = (a_amp + 1.0) - (a_amp - 1.0) * cos_w0 + two_sqrt_a_alpha
    a1 = 2.0 * ((a_amp - 1.0) - (a_amp + 1.0) * cos_w0)
    a2 = (a_amp + 1.0) - (a_amp - 1.0) * cos_w0 - two_sqrt_a_alpha

    b = np.array([b0 / a0, b1 / a0, b2 / a0], dtype=np.float64)
    a = np.array([1.0, a1 / a0, a2 / a0], dtype=np.float64)
    y = signal.lfilter(b, a, x, axis=0)
    return _restore_shape(y, was_1d)


def _build_hall_ir(
    sr: int,
    rt60: float = 0.65,
    lowpass_hz: float = 4600.0,
    highpass_hz: float = 160.0,
    seed: int = 1337,
) -> np.ndarray:
    """Synthesize a clean, exponentially decaying sparse-tap arena hall impulse response."""
    rng = np.random.default_rng(seed)
    ir_len = int(sr * (rt60 * 1.18))
    ir = np.zeros(ir_len, dtype=np.float64)

    # Distinct early reflections (14 ms to 62 ms) for epic chamber sense without comb mud
    early_ms = [13.5, 19.2, 24.8, 31.1, 36.7, 42.3, 47.9, 53.4, 59.8]
    for i, ms in enumerate(early_ms):
        jitter = rng.uniform(-1.1, 1.1)
        idx = int(sr * max(0.008, (ms + jitter) / 1000.0))
        if idx < ir_len:
            sign = 1.0 if (i % 2 == 0) else -1.0
            ir[idx] += sign * (0.48 * (0.88 ** i))

    # Sparse velvet-noise diffuse late tail starting at 38 ms
    start_idx = int(sr * 0.038)
    grid_step = max(6, int(sr / 1800))  # ~1800 impulses/sec -> silky dense diffuse tail
    decay_rate = 6.907755278982137 / max(0.1, rt60)
    for base in range(start_idx, ir_len - grid_step, grid_step):
        offset = int(rng.integers(0, grid_step))
        idx = base + offset
        t = idx / sr
        env = math.exp(-decay_rate * t)
        # Smooth bloom in early tail (38ms..75ms)
        if t < 0.075:
            env *= (t - 0.038) / (0.075 - 0.038)
        sign = 1.0 if rng.random() < 0.5 else -1.0
        amp = rng.uniform(0.65, 1.15)
        ir[idx] += sign * amp * env

    # Damping filters so reverb is warm, clear, and never sibilant or boomy
    ir = highpass_filter(ir, sr, highpass_hz, order=2)
    ir = lowpass_filter(ir, sr, lowpass_hz, order=2)

    # Energy-normalize the IR so wet mix ratio is consistent across sample rates
    energy = math.sqrt(float(np.sum(ir * ir)) + 1e-12)
    ir /= energy
    return ir


def apply_hall_reverb(
    audio: np.ndarray,
    sr: int,
    rt60: float = 0.65,
    wet: float = 0.14,
    lowpass_hz: float = 4600.0,
    highpass_hz: float = 160.0,
    seed: int = 1337,
) -> np.ndarray:
    """Apply subtle hall reverb via FFT convolution, preserving stereo decorrelation."""
    x, was_1d = _ensure_2d(audio)
    n_samples, n_ch = x.shape
    ir_l = _build_hall_ir(sr, rt60=rt60, lowpass_hz=lowpass_hz, highpass_hz=highpass_hz, seed=seed)
    out_len = n_samples + len(ir_l) - 1
    out = np.zeros((out_len, n_ch), dtype=np.float64)

    for ch in range(n_ch):
        ir = (
            ir_l
            if ch == 0
            else _build_hall_ir(
                sr, rt60=rt60, lowpass_hz=lowpass_hz, highpass_hz=highpass_hz, seed=seed + 7919 * ch
            )
        )
        wet_sig = signal.fftconvolve(x[:, ch], ir, mode="full")
        dry_sig = np.pad(x[:, ch], (0, out_len - n_samples))
        out[:, ch] = (1.0 - wet) * dry_sig + wet * wet_sig

    return _restore_shape(out, was_1d)


def trim_silence(
    audio: np.ndarray,
    sr: int,
    threshold_db: float = -48.0,
    lead_pad_ms: float = 10.0,
    tail_pad_ms: float = 30.0,
) -> np.ndarray:
    """Trim leading and trailing silence below threshold_db with safety padding."""
    x, was_1d = _ensure_2d(audio)
    mag = np.max(np.abs(x), axis=1)
    peak = float(np.max(mag))
    if peak < 1e-9:
        return audio
    thresh = peak * (10.0 ** (threshold_db / 20.0))
    active = np.flatnonzero(mag > thresh)
    if len(active) == 0:
        return audio
    lead = int(sr * lead_pad_ms / 1000.0)
    tail = int(sr * tail_pad_ms / 1000.0)
    start = max(0, int(active[0]) - lead)
    end = min(x.shape[0], int(active[-1]) + tail + 1)
    return _restore_shape(x[start:end], was_1d)


def apply_edge_fades(audio: np.ndarray, sr: int, fade_in_ms: float = 4.0, fade_out_ms: float = 28.0) -> np.ndarray:
    """Apply smooth raised-cosine fade-in and fade-out to guarantee zero clicks/pops."""
    x, was_1d = _ensure_2d(audio)
    y = x.copy()
    n = y.shape[0]
    fi = min(n // 4, max(8, int(sr * fade_in_ms / 1000.0)))
    fo = min(n // 3, max(16, int(sr * fade_out_ms / 1000.0)))
    if fi > 1:
        ramp_in = 0.5 * (1.0 - np.cos(np.linspace(0.0, math.pi, fi)))
        y[:fi] *= ramp_in[:, np.newaxis]
    if fo > 1:
        ramp_out = 0.5 * (1.0 + np.cos(np.linspace(0.0, math.pi, fo)))
        y[-fo:] *= ramp_out[:, np.newaxis]
    return _restore_shape(y, was_1d)


def broadcast_limiter_and_normalize(
    audio: np.ndarray,
    sr: int,
    target_dbfs: float = TARGET_PEAK_DBFS,
    drive_db: float = 2.0,
) -> np.ndarray:
    """
    Soft-knee broadcast limiter + peak normalization.
    Gently controls peaks for rich perceived loudness without harsh distortion,
    then normalizes exact peak to `target_dbfs`.
    """
    x, was_1d = _ensure_2d(audio)
    peak = float(np.max(np.abs(x)))
    if peak < 1e-9:
        return audio

    # Pre-normalize to unity, apply gentle drive into soft-knee envelope limiter
    y = x / peak
    drive = 10.0 ** (drive_db / 20.0)
    y = y * drive

    # Lookahead peak envelope (~3 ms window, smoothed with 25 ms release)
    win = max(16, int(sr * 0.003))
    abs_env = ndimage.maximum_filter1d(np.max(np.abs(y), axis=1), size=win, mode="nearest")
    smooth_len = max(32, int(sr * 0.018))
    kernel = np.hanning(smooth_len)
    kernel /= np.sum(kernel)
    env = np.convolve(abs_env, kernel, mode="same")
    env = np.maximum(env, abs_env * 0.85)

    # Soft-knee gain reduction above 0.72
    knee_thresh = 0.72
    over = np.maximum(0.0, env - knee_thresh)
    gain = np.where(
        env > knee_thresh,
        (knee_thresh + np.tanh(over * 1.45) / 1.45) / np.maximum(env, 1e-9),
        1.0,
    )
    y = y * gain[:, np.newaxis]

    # Gentle instantaneous safety soft-clipper for micro-transients
    y = np.tanh(y * 1.05) / math.tanh(1.05)

    # Final exact peak normalize to target_dbfs
    final_peak = float(np.max(np.abs(y)))
    target_lin = 10.0 ** (target_dbfs / 20.0)
    if final_peak > 1e-9:
        y = y * (target_lin / final_peak)

    return _restore_shape(y, was_1d)


# ---------------------------------------------------------------------------
# Part A: Neural Announcer Generation & Mastering
# ---------------------------------------------------------------------------
async def _synthesize_edge_tts_mp3(text: str, retries: int = 3) -> bytes:
    import edge_tts

    last_err: Optional[Exception] = None
    for attempt in range(retries):
        try:
            comm = edge_tts.Communicate(text, voice=TTS_VOICE, rate=TTS_RATE, pitch=TTS_PITCH)
            buf = bytearray()
            async for chunk in comm.stream():
                if chunk.get("type") == "audio":
                    buf.extend(chunk["data"])
            if len(buf) < 256:
                raise RuntimeError(f"Empty TTS audio received for {text!r}")
            return bytes(buf)
        except Exception as exc:
            last_err = exc
            await asyncio.sleep(0.5 * (attempt + 1))
    raise RuntimeError(f"edge-tts failed after {retries} attempts for {text!r}: {last_err}")


def _decode_mp3_to_mono_pcm(mp3_bytes: bytes, target_sr: int = VO_SAMPLE_RATE) -> np.ndarray:
    import av

    container = av.open(io.BytesIO(mp3_bytes), format="mp3")
    resampler = av.AudioResampler(format="fltp", layout="mono", rate=target_sr)
    chunks: List[np.ndarray] = []
    for frame in container.decode(audio=0):
        for rframe in resampler.resample(frame):
            chunks.append(rframe.to_ndarray().reshape(-1))
    for rframe in resampler.resample(None):
        chunks.append(rframe.to_ndarray().reshape(-1))
    container.close()
    if not chunks:
        raise RuntimeError("PyAV decoded zero audio frames")
    return np.concatenate(chunks).astype(np.float64)


def master_announcer_voice(raw_pcm: np.ndarray, sr: int = VO_SAMPLE_RATE, seed: int = 42) -> np.ndarray:
    """
    AAA MOBA Announcer Mastering Chain:
      1. High-pass at 75 Hz (clean sub-rumble)
      2. Warm low-mid chest boost (+2.5 dB @ 220 Hz, Q=1.1)
      3. Crisp vocal presence boost (+2.0 dB @ 3.2 kHz, Q=1.2) + subtle air polish (+0.8 dB @ 7.5 kHz)
      4. Trim raw TTS dead air tightly before reverb
      5. Epic arena hall reverb (RT60 ~ 0.65s, 14% wet)
      6. Soft-knee broadcast limiter + peak normalize to -1.5 dBFS
      7. Trim trailing reverb tail below -50 dBFS + smooth raised-cosine edge fades
    """
    y = highpass_filter(raw_pcm, sr, cutoff_hz=75.0, order=4)
    y = peaking_eq(y, sr, freq_hz=220.0, gain_db=2.5, q=1.1)
    y = peaking_eq(y, sr, freq_hz=3200.0, gain_db=2.0, q=1.2)
    y = high_shelf_eq(y, sr, freq_hz=7500.0, gain_db=0.8, slope=0.8)

    # Trim dead silence from raw TTS before hall convolution so timing is crisp
    y = trim_silence(y, sr, threshold_db=-42.0, lead_pad_ms=12.0, tail_pad_ms=35.0)
    y = apply_edge_fades(y, sr, fade_in_ms=4.0, fade_out_ms=15.0)

    # Arena hall reverb: RT60 ~ 0.65s, 14% wet mix
    y = apply_hall_reverb(
        y,
        sr,
        rt60=0.65,
        wet=0.14,
        lowpass_hz=4400.0,
        highpass_hz=180.0,
        seed=seed,
    )

    # Soft-knee broadcast limiter + normalize to -1.5 dBFS
    y = broadcast_limiter_and_normalize(y, sr, target_dbfs=TARGET_PEAK_DBFS, drive_db=2.4)

    # Trim trailing reverb tail cleanly & smooth fades for zero clicks/pops
    y = trim_silence(y, sr, threshold_db=-46.0, lead_pad_ms=8.0, tail_pad_ms=40.0)
    y = apply_edge_fades(y, sr, fade_in_ms=4.0, fade_out_ms=32.0)

    # Re-verify peak after fade/trim
    pk = float(np.max(np.abs(y)))
    if pk > 1e-9:
        y = y * (TARGET_PEAK_LINEAR / pk)
    return y.astype(np.float32)


async def build_all_voice_lines(out_dir: Path) -> List[Path]:
    written: List[Path] = []
    # Run TTS fetches with mild concurrency (4 at a time) for speed and reliability
    sem = asyncio.Semaphore(4)

    async def _one(idx: int, spec: VoiceSpec) -> Path:
        async with sem:
            mp3_bytes = await _synthesize_edge_tts_mp3(spec.script)
        raw_pcm = _decode_mp3_to_mono_pcm(mp3_bytes, target_sr=VO_SAMPLE_RATE)
        mastered = master_announcer_voice(raw_pcm, sr=VO_SAMPLE_RATE, seed=1000 + idx * 37)
        out_path = out_dir / spec.filename
        sf.write(
            str(out_path),
            mastered,
            VO_SAMPLE_RATE,
            format="OGG",
            subtype="VORBIS",
            compression_level=OGG_COMPRESSION_LEVEL,
        )
        dur = len(mastered) / VO_SAMPLE_RATE
        print(f"  [VO  {idx + 1:02d}/18] {spec.filename:<26s} {dur:4.2f}s  \"{spec.script}\"")
        return out_path

    tasks = [_one(i, spec) for i, spec in enumerate(VOICE_SPECS)]
    written = await asyncio.gather(*tasks)
    return list(written)


# ---------------------------------------------------------------------------
# Part B: Musical Hextech / Sci-Fi Synthesis Primitives
# ---------------------------------------------------------------------------
def _phase(freq: np.ndarray, sr: int) -> np.ndarray:
    return 2.0 * math.pi * np.cumsum(freq) / sr


def _env_ad(t: np.ndarray, attack: float, decay: float, curve: float = 1.0) -> np.ndarray:
    """Smooth attack-decay envelope with exponential release."""
    env = np.zeros_like(t, dtype=np.float64)
    a_mask = (t >= 0.0) & (t < attack)
    d_mask = t >= attack
    if attack > 0.0:
        env[a_mask] = np.sin(0.5 * math.pi * (t[a_mask] / attack)) ** 1.2
    env[d_mask] = np.exp(-((t[d_mask] - attack) / max(decay, 1e-4)) ** curve)
    return env


def _env_adsr(
    t: np.ndarray, attack: float, hold: float, release: float
) -> np.ndarray:
    env = np.zeros_like(t, dtype=np.float64)
    a_mask = (t >= 0.0) & (t < attack)
    h_mask = (t >= attack) & (t < attack + hold)
    r_mask = t >= attack + hold
    if attack > 0.0:
        env[a_mask] = 0.5 * (1.0 - np.cos(math.pi * t[a_mask] / attack))
    env[h_mask] = 1.0
    env[r_mask] = np.exp(-(t[r_mask] - (attack + hold)) / max(release, 1e-4))
    return env


def _fm_bell(
    t: np.ndarray,
    freq: float,
    mod_ratio: float = 2.0,
    mod_idx_start: float = 2.4,
    mod_idx_end: float = 0.15,
    decay: float = 0.45,
    attack: float = 0.004,
) -> np.ndarray:
    """Crystalline Hextech FM chime/bell voice."""
    active = t >= 0.0
    out = np.zeros_like(t, dtype=np.float64)
    ta = t[active]
    if ta.size == 0:
        return out
    env = _env_ad(ta, attack=attack, decay=decay)
    mod_env = mod_idx_end + (mod_idx_start - mod_idx_end) * np.exp(-ta / (decay * 0.35))
    mod = np.sin(2.0 * math.pi * (freq * mod_ratio) * ta)
    carrier = np.sin(2.0 * math.pi * freq * ta + mod_env * mod)
    # Subtle glass overtone
    shimmer = 0.22 * np.sin(2.0 * math.pi * (freq * 3.0) * ta) * np.exp(-ta / (decay * 0.45))
    out[active] = (carrier + shimmer) * env
    return out


def _hextech_brass(
    t: np.ndarray,
    freq: float,
    attack: float = 0.06,
    hold: float = 0.25,
    release: float = 0.35,
    detune_cents: float = 6.5,
    brightness: float = 1.0,
) -> np.ndarray:
    """Warm band-limited Hextech orchestral brass/horn voice with 3-voice unison."""
    active = t >= 0.0
    out = np.zeros_like(t, dtype=np.float64)
    ta = t[active]
    if ta.size == 0:
        return out
    env = _env_adsr(ta, attack=attack, hold=hold, release=release)
    # Brass brightness blooms slightly after onset
    bright_env = 0.35 + 0.65 * (1.0 - np.exp(-ta / max(attack * 1.4, 0.02)))
    detunes = [2.0 ** (-detune_cents / 1200.0), 1.0, 2.0 ** (detune_cents / 1200.0)]
    sig = np.zeros_like(ta)
    for d in detunes:
        f = freq * d
        for k in range(1, 9):
            if f * k > 15000.0:
                break
            harm_weight = (1.0 / (k ** 1.32)) * (brightness if k > 2 else 1.0)
            if k >= 3:
                harm_weight *= bright_env
            sig += harm_weight * np.sin(2.0 * math.pi * f * k * ta + 0.37 * k)
    out[active] = (sig / 3.2) * env
    return out


def _harp_pluck(t: np.ndarray, freq: float, decay: float = 0.55) -> np.ndarray:
    """Warm ethereal harp/celesta pluck where higher harmonics decay gracefully."""
    active = t >= 0.0
    out = np.zeros_like(t, dtype=np.float64)
    ta = t[active]
    if ta.size == 0:
        return out
    atk = np.minimum(1.0, ta / 0.0045)
    sig = np.zeros_like(ta)
    for k in range(1, 8):
        if freq * k > 16000.0:
            break
        k_decay = decay / (1.0 + 0.55 * (k - 1))
        amp = 1.0 / (k ** 1.45)
        sig += amp * np.sin(2.0 * math.pi * freq * k * ta) * np.exp(-ta / k_decay)
    out[active] = sig * atk
    return out


def _metallic_coin_hit(t: np.ndarray, f_base: float, decay: float = 0.14) -> np.ndarray:
    """Crisp gleaming metallic gold coin strike with inharmonic modal partials."""
    active = t >= 0.0
    out = np.zeros_like(t, dtype=np.float64)
    ta = t[active]
    if ta.size == 0:
        return out
    atk = np.minimum(1.0, ta / 0.0012)
    ratios = [1.0, 1.478, 2.135, 2.86, 3.69]
    weights = [1.0, 0.72, 0.45, 0.25, 0.14]
    decays = [decay, decay * 0.85, decay * 0.65, decay * 0.45, decay * 0.30]
    sig = np.zeros_like(ta)
    for r, w, d in zip(ratios, weights, decays):
        f = f_base * r
        if f < 18500.0:
            sig += w * np.sin(2.0 * math.pi * f * ta) * np.exp(-ta / d)
    # Crisp 2.5ms metallic strike click
    click = 0.35 * np.sin(2.0 * math.pi * (f_base * 1.9) * ta) * np.exp(-ta / 0.0022)
    out[active] = (sig + click) * atk
    return out


def _swept_bandpass_noise(
    rng: np.random.Generator,
    n_samples: int,
    sr: int,
    freq_curve: np.ndarray,
    bw_ratio: float = 0.42,
    block_size: int = 256,
) -> np.ndarray:
    """Smooth overlap-add block-swept bandpass filtered noise for cinematic whooshes."""
    noise = rng.standard_normal(n_samples)
    # Slight pinkening for natural cinematic air
    noise = lowpass_filter(noise, sr, 9500.0, order=1)
    out = np.zeros(n_samples, dtype=np.float64)
    hop = block_size // 2
    win = np.hanning(block_size)

    for start in range(0, n_samples, hop):
        end = min(start + block_size, n_samples)
        seg = noise[start:end]
        if seg.size < 32:
            continue
        mid = min(n_samples - 1, start + seg.size // 2)
        fc = float(np.clip(freq_curve[mid], 80.0, sr * 0.42))
        lo = max(40.0, fc * (1.0 - bw_ratio))
        hi = min(sr * 0.46, fc * (1.0 + bw_ratio))
        if hi <= lo + 25.0:
            hi = lo + 25.0
        # Pad segment slightly so filter transient doesn't click
        pad = 32
        p_start = max(0, start - pad)
        p_end = min(n_samples, end + pad)
        filt = bandpass_filter(noise[p_start:p_end], sr, lo, hi, order=2)
        trimmed = filt[(start - p_start) : (start - p_start) + seg.size]
        w = win[: seg.size] if seg.size < block_size else win
        out[start:end] += trimmed * w

    pk = float(np.max(np.abs(out)))
    if pk > 1e-9:
        out /= pk
    return out


def _pan_stereo(mono: np.ndarray, pan: float = 0.0) -> np.ndarray:
    """Equal-power stereo pan (-1.0 = left, 0.0 = center, +1.0 = right)."""
    angle = (pan + 1.0) * (math.pi / 4.0)
    return np.column_stack([mono * math.cos(angle), mono * math.sin(angle)])


# ---------------------------------------------------------------------------
# Part B: 16 Synthesized Hextech / MOBA Sound Effects
# ---------------------------------------------------------------------------
def build_sfx_level_up(sr: int, rng: np.random.Generator) -> np.ndarray:
    """~1.25s stereo: Radiant ascending D-major Hextech brass+chime arpeggio (D4-F#4-A4-D5-F#5)."""
    dur = 1.15
    t = np.arange(int(sr * dur)) / sr
    out = np.zeros((len(t), 2), dtype=np.float64)

    # D4, F#4, A4, D5, F#5
    notes = [
        (0.00, 293.66, -0.35, 0.75),
        (0.085, 369.99, -0.18, 0.78),
        (0.170, 440.00, 0.00, 0.85),
        (0.255, 587.33, 0.20, 0.95),
        (0.340, 739.99, 0.38, 1.00),
    ]
    for onset, freq, pan, vel in notes:
        chime = _fm_bell(t - onset, freq, mod_ratio=2.0, mod_idx_start=2.2, mod_idx_end=0.1, decay=0.48)
        brass = _hextech_brass(t - onset, freq * 0.5, attack=0.04, hold=0.18, release=0.35, brightness=0.85)
        out += _pan_stereo((0.72 * chime + 0.42 * brass) * vel, pan=pan)

    # Radiant golden chord bloom & crystalline shimmer tail (A5, D6)
    bloom = _hextech_brass(t - 0.30, 293.66, attack=0.08, hold=0.22, release=0.45, detune_cents=9.0)
    bloom += 0.65 * _hextech_brass(t - 0.32, 440.00, attack=0.09, hold=0.22, release=0.45, detune_cents=8.0)
    out += _pan_stereo(0.45 * bloom, 0.0)

    shimmer_l = _fm_bell(t - 0.41, 880.00, mod_ratio=3.0, mod_idx_start=1.6, decay=0.42)
    shimmer_r = _fm_bell(t - 0.46, 1174.66, mod_ratio=2.0, mod_idx_start=1.5, decay=0.45)
    out += _pan_stereo(0.32 * shimmer_l, -0.55) + _pan_stereo(0.30 * shimmer_r, 0.55)

    # Subtle radiant air lift
    whoosh_f = np.linspace(600.0, 3800.0, len(t))
    whoosh = _swept_bandpass_noise(rng, len(t), sr, whoosh_f, bw_ratio=0.35)
    whoosh *= _env_adsr(t, 0.18, 0.15, 0.25)
    out += _pan_stereo(0.14 * whoosh, 0.0)

    out = apply_hall_reverb(out, sr, rt60=0.55, wet=0.24, lowpass_hz=6800.0, seed=201)
    return out[: int(sr * 1.28)]


def build_sfx_ult_unlock(sr: int, rng: np.random.Generator) -> np.ndarray:
    """~1.75s stereo: Heroic low horn fifth (D3+A3) rising into crystalline major-9th (D5+F#5+A5+E6)."""
    dur = 1.55
    t = np.arange(int(sr * dur)) / sr
    out = np.zeros((len(t), 2), dtype=np.float64)

    # Phase 1 (0.00 - 0.58s): Heroic low horn fifth D3 (146.83) + A3 (220.00) + warm sub D2 (73.42)
    horn_d3 = _hextech_brass(t, 146.83, attack=0.14, hold=0.42, release=0.60, detune_cents=8.0, brightness=1.05)
    horn_a3 = _hextech_brass(t - 0.04, 220.00, attack=0.16, hold=0.40, release=0.58, detune_cents=7.5, brightness=1.0)
    sub_d2 = np.sin(2.0 * math.pi * 73.42 * t) * _env_adsr(t, 0.12, 0.45, 0.55)
    out += _pan_stereo(0.65 * horn_d3, -0.22) + _pan_stereo(0.58 * horn_a3, 0.22) + _pan_stereo(0.35 * sub_d2, 0.0)

    # Anticipation swell whoosh leading into the climax at t=0.42s
    swell_f = 220.0 * (2.0 ** (3.8 * np.clip(t / 0.50, 0.0, 1.0)))
    swell = _swept_bandpass_noise(rng, len(t), sr, swell_f, bw_ratio=0.38)
    swell *= _env_adsr(t, 0.34, 0.08, 0.22)
    out += _pan_stereo(0.22 * swell, 0.0)

    # Phase 2 (0.42s+): Bright crystalline Dmaj9 chord (D5, F#5, A5, E6) + warm D4 foundation
    chord_onset = 0.42
    maj9 = [
        (0.00, 587.33, -0.45, 0.90),  # D5
        (0.04, 739.99, -0.15, 0.85),  # F#5
        (0.08, 880.00, 0.20, 0.85),   # A5
        (0.12, 1318.51, 0.48, 0.78),  # E6
    ]
    for dt, freq, pan, vel in maj9:
        bell = _fm_bell(t - (chord_onset + dt), freq, mod_ratio=2.0, mod_idx_start=2.5, mod_idx_end=0.12, decay=0.68)
        pad = _hextech_brass(t - (chord_onset + dt), freq * 0.5, attack=0.08, hold=0.32, release=0.52, brightness=0.8)
        out += _pan_stereo((0.72 * bell + 0.30 * pad) * vel, pan=pan)

    # Golden sparkle cascade
    sparkles = [(0.56, 1760.0, -0.55), (0.64, 2349.32, 0.55), (0.73, 2637.02, -0.25)]
    for onset, freq, pan in sparkles:
        sp = _fm_bell(t - onset, freq, mod_ratio=1.5, mod_idx_start=1.4, decay=0.40)
        out += _pan_stereo(0.22 * sp, pan=pan)

    out = apply_hall_reverb(out, sr, rt60=0.72, wet=0.28, lowpass_hz=7200.0, seed=202)
    return out[: int(sr * 1.78)]


def build_sfx_class_pick(sr: int, rng: np.random.Generator) -> np.ndarray:
    """~0.75s stereo: Authoritative low anvil/hextech lock-in thud (90->42 Hz) + metallic chime swell (A4+E5)."""
    dur = 0.72
    t = np.arange(int(sr * dur)) / sr
    out = np.zeros((len(t), 2), dtype=np.float64)

    # Authoritative sub lock-in thud 90 -> 42 Hz
    f_thud = 42.0 + (90.0 - 42.0) * np.exp(-t / 0.045)
    thud = np.sin(_phase(f_thud, sr)) * _env_ad(t, attack=0.003, decay=0.17)
    thud_harm = 0.35 * np.sin(2.0 * _phase(f_thud, sr)) * _env_ad(t, attack=0.002, decay=0.08)

    # Mechanical Hextech anvil latch transient (crisp metallic ring)
    anvil = _metallic_coin_hit(t, 420.0, decay=0.09) + 0.55 * _metallic_coin_hit(t, 890.0, decay=0.06)
    impact_noise = bandpass_filter(rng.standard_normal(len(t)), sr, 240.0, 2400.0, order=2)
    impact_noise *= _env_ad(t, attack=0.001, decay=0.032)

    out += _pan_stereo(0.95 * thud + thud_harm + 0.35 * anvil + 0.25 * impact_noise, 0.0)

    # Metallic chime harmonic swell A4 (440 Hz) + E5 (659.25 Hz)
    chime_a = _fm_bell(t - 0.035, 440.00, mod_ratio=2.0, mod_idx_start=2.8, mod_idx_end=0.15, decay=0.45, attack=0.015)
    chime_e = _fm_bell(t - 0.075, 659.25, mod_ratio=2.0, mod_idx_start=2.4, mod_idx_end=0.10, decay=0.48, attack=0.022)
    pad_a = _hextech_brass(t - 0.04, 220.00, attack=0.05, hold=0.14, release=0.28, brightness=0.75)
    out += _pan_stereo(0.62 * chime_a, -0.32) + _pan_stereo(0.58 * chime_e, 0.32) + _pan_stereo(0.32 * pad_a, 0.0)

    out = apply_hall_reverb(out, sr, rt60=0.42, wet=0.20, lowpass_hz=6200.0, seed=203)
    return out[: int(sr * 0.78)]


def build_sfx_shop_buy(sr: int, rng: np.random.Generator) -> np.ndarray:
    """~0.55s stereo: Layered gold coin clinks (3100 Hz & 4450 Hz, 65ms apart) + warm Hextech confirmation chime."""
    dur = 0.52
    t = np.arange(int(sr * dur)) / sr
    out = np.zeros((len(t), 2), dtype=np.float64)

    coin1 = _metallic_coin_hit(t - 0.005, 3100.0, decay=0.13)
    coin2 = _metallic_coin_hit(t - 0.070, 4450.0, decay=0.15)
    # Subtle micro-rattle coin settle
    coin3 = 0.28 * _metallic_coin_hit(t - 0.115, 3780.0, decay=0.08)

    out += _pan_stereo(0.85 * coin1, -0.25) + _pan_stereo(0.90 * coin2, 0.28) + _pan_stereo(coin3, 0.08)

    # Warm Hextech confirmation chime (A4 + E5 + A5 soft bloom)
    chime1 = _fm_bell(t - 0.06, 587.33, mod_ratio=2.0, mod_idx_start=1.3, decay=0.28, attack=0.01)
    chime2 = _fm_bell(t - 0.11, 880.00, mod_ratio=2.0, mod_idx_start=1.1, decay=0.30, attack=0.01)
    out += _pan_stereo(0.45 * chime1, -0.18) + _pan_stereo(0.50 * chime2, 0.18)

    out = apply_hall_reverb(out, sr, rt60=0.32, wet=0.16, lowpass_hz=7600.0, seed=204)
    return out[: int(sr * 0.56)]


def build_sfx_shop_sell(sr: int, rng: np.random.Generator) -> np.ndarray:
    """~0.45s stereo: Soft descending two-tone coin clink (3600 Hz -> 2500 Hz)."""
    dur = 0.42
    t = np.arange(int(sr * dur)) / sr
    out = np.zeros((len(t), 2), dtype=np.float64)

    coin1 = _metallic_coin_hit(t - 0.005, 3600.0, decay=0.11)
    coin2 = _metallic_coin_hit(t - 0.080, 2500.0, decay=0.16)
    # Warm soft descending undertone
    tone1 = _fm_bell(t - 0.005, 659.25, mod_ratio=2.0, mod_idx_start=0.9, decay=0.14)
    tone2 = _fm_bell(t - 0.080, 493.88, mod_ratio=2.0, mod_idx_start=0.8, decay=0.22)

    out += _pan_stereo(0.80 * coin1 + 0.34 * tone1, 0.22)
    out += _pan_stereo(0.85 * coin2 + 0.38 * tone2, -0.22)

    out = apply_hall_reverb(out, sr, rt60=0.28, wet=0.15, lowpass_hz=6800.0, seed=205)
    return out[: int(sr * 0.46)]


def build_sfx_ability_q(sr: int, rng: np.random.Generator) -> np.ndarray:
    """~0.65s mono: Energetic plasma/overclock power-up sweep (240->960 Hz FM + bandpass whoosh + crisp spark)."""
    dur = 0.62
    t = np.arange(int(sr * dur)) / sr

    # Energetic exponential pitch rise 240 -> 960 Hz
    f_sweep = 240.0 * ((960.0 / 240.0) ** np.clip(t / 0.38, 0.0, 1.0) ** 0.85)
    ph = _phase(f_sweep, sr)
    mod_ph = _phase(f_sweep * 2.5, sr)
    mod_idx = 3.2 * np.exp(-t / 0.28) + 0.6
    fm_body = np.sin(ph + mod_idx * np.sin(mod_ph))
    fm_body += 0.45 * np.sin(2.0 * ph + 0.5 * np.sin(mod_ph))
    fm_body *= _env_adsr(t, attack=0.015, hold=0.22, release=0.16)

    # Resonant bandpass noise whoosh
    w_curve = 420.0 + 3000.0 * (np.clip(t / 0.42, 0.0, 1.0) ** 1.1)
    whoosh = _swept_bandpass_noise(rng, len(t), sr, w_curve, bw_ratio=0.35)
    whoosh *= _env_adsr(t, attack=0.03, hold=0.20, release=0.16)

    # Crisp plasma spark snap at peak of sweep (t = 0.28s) and onset (t = 0.01s)
    spark1 = _fm_bell(t - 0.01, 1480.0, mod_ratio=3.1, mod_idx_start=4.0, decay=0.065)
    spark2 = _fm_bell(t - 0.27, 2240.0, mod_ratio=2.7, mod_idx_start=3.6, decay=0.11)
    crackle = bandpass_filter(rng.standard_normal(len(t)), sr, 2400.0, 8200.0, order=2)
    crackle *= _env_ad(t - 0.26, attack=0.002, decay=0.075)

    mix = 0.72 * fm_body + 0.45 * whoosh + 0.30 * spark1 + 0.42 * spark2 + 0.35 * crackle
    mix = apply_hall_reverb(mix, sr, rt60=0.30, wet=0.14, lowpass_hz=6500.0, seed=206)
    return mix[: int(sr * 0.66)]


def build_sfx_ability_w(sr: int, rng: np.random.Generator) -> np.ndarray:
    """~0.60s mono: Tactical kinetic dash / shield hum (swept airy wind whoosh + crystalline chord shimmer)."""
    dur = 0.58
    t = np.arange(int(sr * dur)) / sr

    # Kinetic dash wind whoosh: arches 320 -> 2400 -> 650 Hz
    arch = np.sin(math.pi * np.clip(t / 0.44, 0.0, 1.0)) ** 0.85
    w_curve = 320.0 + 2150.0 * arch
    whoosh = _swept_bandpass_noise(rng, len(t), sr, w_curve, bw_ratio=0.45)
    whoosh *= _env_adsr(t, attack=0.025, hold=0.14, release=0.18)

    # Kinetic bass air punch
    f_push = 160.0 * np.exp(-t / 0.14) + 55.0
    push = np.sin(_phase(f_push, sr)) * _env_ad(t, attack=0.008, decay=0.13)

    # Crystalline protective shield chord shimmer (E4, B4, F#5, B5)
    shield = (
        0.55 * _fm_bell(t - 0.02, 329.63, mod_ratio=2.0, mod_idx_start=1.6, decay=0.34, attack=0.018)
        + 0.65 * _fm_bell(t - 0.04, 493.88, mod_ratio=2.0, mod_idx_start=1.4, decay=0.36, attack=0.020)
        + 0.50 * _fm_bell(t - 0.06, 739.99, mod_ratio=2.0, mod_idx_start=1.2, decay=0.38, attack=0.022)
        + 0.32 * _fm_bell(t - 0.09, 987.77, mod_ratio=1.5, mod_idx_start=1.0, decay=0.35, attack=0.025)
    )

    mix = 0.68 * whoosh + 0.45 * push + 0.62 * shield
    mix = apply_hall_reverb(mix, sr, rt60=0.34, wet=0.18, lowpass_hz=6800.0, seed=207)
    return mix[: int(sr * 0.62)]


def build_sfx_ability_slam(sr: int, rng: np.random.Generator) -> np.ndarray:
    """~0.85s mono: Heavy seismic sub-bass drop (140->34 Hz) + low-passed impact crunch + metallic shockwave ring."""
    dur = 0.82
    t = np.arange(int(sr * dur)) / sr

    # Heavy seismic sub drop 140 -> 34 Hz
    f_sub = 34.0 + (140.0 - 34.0) * np.exp(-t / 0.068)
    ph = _phase(f_sub, sr)
    sub = np.sin(ph) * _env_ad(t, attack=0.002, decay=0.34)
    # Warm saturated punch octave so it hits hard on all speakers
    sub_body = 0.45 * np.tanh(1.8 * np.sin(ph + 0.35 * np.sin(2.0 * ph))) * _env_ad(t, attack=0.001, decay=0.18)

    # Low-passed stone/earth impact crunch
    raw_noise = rng.standard_normal(len(t))
    crunch_lo = lowpass_filter(raw_noise, sr, 950.0, order=3) * _env_ad(t, attack=0.001, decay=0.16)
    crunch_mid = bandpass_filter(raw_noise, sr, 700.0, 2600.0, order=2) * _env_ad(t, attack=0.001, decay=0.065)

    # Metallic Hextech shockwave ring
    ring = (
        0.55 * _fm_bell(t - 0.004, 215.0, mod_ratio=1.414, mod_idx_start=3.4, mod_idx_end=0.3, decay=0.38)
        + 0.38 * _fm_bell(t - 0.008, 465.0, mod_ratio=2.24, mod_idx_start=2.8, mod_idx_end=0.2, decay=0.30)
    )

    mix = 0.95 * sub + 0.55 * sub_body + 0.72 * crunch_lo + 0.38 * crunch_mid + 0.38 * ring
    mix = apply_hall_reverb(mix, sr, rt60=0.45, wet=0.18, lowpass_hz=3800.0, highpass_hz=120.0, seed=208)
    return mix[: int(sr * 0.86)]


def build_sfx_ability_heal(sr: int, rng: np.random.Generator) -> np.ndarray:
    """~0.95s mono: Warm ethereal harp/bell ascending notes (C5->E5->G5->B5->C6) + soft airy choir pad shimmer."""
    dur = 0.90
    t = np.arange(int(sr * dur)) / sr

    # Ascending Cmaj7 harp/bell arpeggio: C5, E5, G5, B5, C6
    notes = [
        (0.00, 523.25, 0.85),
        (0.08, 659.25, 0.88),
        (0.16, 783.99, 0.92),
        (0.24, 987.77, 0.96),
        (0.32, 1046.50, 1.00),
    ]
    harp_sum = np.zeros_like(t)
    for onset, freq, vel in notes:
        hp = _harp_pluck(t - onset, freq, decay=0.48)
        bl = _fm_bell(t - onset, freq, mod_ratio=2.0, mod_idx_start=0.85, mod_idx_end=0.05, decay=0.42)
        harp_sum += (0.72 * hp + 0.34 * bl) * vel

    # Soft airy choir pad shimmer (C4 + G4 + E5 gentle detuned sine/triangle + formant air)
    pad_env = _env_adsr(t, attack=0.14, hold=0.24, release=0.36)
    pad = np.zeros_like(t)
    for f in (261.63, 392.00, 659.25):
        for det in (0.996, 1.0, 1.004):
            pad += np.sin(2.0 * math.pi * f * det * t) + 0.22 * np.sin(4.0 * math.pi * f * det * t)
    pad = lowpass_filter(pad / 9.0, sr, 2400.0, order=2) * pad_env

    # Whispery sunlit air
    air = bandpass_filter(rng.standard_normal(len(t)), sr, 1800.0, 5200.0, order=2)
    air *= _env_adsr(t, attack=0.16, hold=0.18, release=0.30)

    mix = 0.82 * harp_sum + 0.48 * pad + 0.08 * air
    mix = apply_hall_reverb(mix, sr, rt60=0.58, wet=0.26, lowpass_hz=6400.0, seed=209)
    return mix[: int(sr * 0.96)]


def build_sfx_ability_blink(sr: int, rng: np.random.Generator) -> np.ndarray:
    """~0.45s mono: Crisp sci-fi phase-warp zip (1800->280->2400 Hz rapid pitch envelope + sparkling phase transient)."""
    dur = 0.42
    t = np.arange(int(sr * dur)) / sr

    # Rapid V-shaped warp pitch curve: 1800 -> 280 (at 0.095s) -> 2400 (at 0.25s)
    t_knots = np.array([0.0, 0.095, 0.24, 0.42])
    f_knots = np.array([1800.0, 280.0, 2400.0, 2600.0])
    f_curve = np.exp(np.interp(t, t_knots, np.log(f_knots)))

    ph = _phase(f_curve, sr)
    warp = np.sin(ph + 1.4 * np.sin(1.5 * ph) * np.exp(-t / 0.16))
    warp += 0.35 * np.sin(2.0 * ph)
    warp *= _env_adsr(t, attack=0.004, hold=0.16, release=0.09)

    # Tight phase vacuum snap at midpoint (0.095s)
    w_curve = np.clip(f_curve * 1.4, 300.0, 6500.0)
    whoosh = _swept_bandpass_noise(rng, len(t), sr, w_curve, bw_ratio=0.35)
    whoosh *= _env_adsr(t, attack=0.006, hold=0.14, release=0.08)

    # Sparkling exit phase transient
    spark = _fm_bell(t - 0.11, 2100.0, mod_ratio=2.3, mod_idx_start=2.2, decay=0.14)
    spark2 = _fm_bell(t - 0.15, 3150.0, mod_ratio=1.5, mod_idx_start=1.4, decay=0.12)

    mix = 0.78 * warp + 0.42 * whoosh + 0.36 * spark + 0.24 * spark2
    mix = apply_hall_reverb(mix, sr, rt60=0.26, wet=0.15, lowpass_hz=7400.0, seed=210)
    return mix[: int(sr * 0.46)]


def build_sfx_recall_start(sr: int, rng: np.random.Generator) -> np.ndarray:
    """~1.60s mono: Mystical rising portal harmonic hum (A3+E4+A4 detuned shimmer + upward resonance sweep)."""
    dur = 1.50
    t = np.arange(int(sr * dur)) / sr

    # Mystical detuned portal chord A3 (220), E4 (329.63), A4 (440), plus gentle 5% pitch rise
    pitch_lift = 1.0 + 0.035 * (t / dur) ** 1.4
    portal = np.zeros_like(t)
    for base_f, amp in [(220.0, 0.55), (329.63, 0.45), (440.0, 0.50), (659.25, 0.28)]:
        for det in (0.994, 1.0, 1.006):
            vib = 1.0 + 0.003 * np.sin(2.0 * math.pi * 4.2 * t)
            ph = _phase(base_f * det * pitch_lift * vib, sr)
            portal += (amp / 3.0) * (np.sin(ph) + 0.25 * np.sin(2.0 * ph))
    portal *= _env_adsr(t, attack=0.22, hold=0.72, release=0.40)

    # Upward mystical resonance sweep 280 -> 2100 Hz
    r_curve = 280.0 * ((2100.0 / 280.0) ** np.clip(t / 1.30, 0.0, 1.0))
    sweep = _swept_bandpass_noise(rng, len(t), sr, r_curve, bw_ratio=0.30)
    sweep *= _env_adsr(t, attack=0.25, hold=0.68, release=0.38)

    # Delicate arcane portal chimes
    chimes = (
        0.35 * _fm_bell(t - 0.12, 880.00, mod_ratio=2.0, mod_idx_start=1.3, decay=0.55)
        + 0.30 * _fm_bell(t - 0.52, 1318.51, mod_ratio=2.0, mod_idx_start=1.2, decay=0.55)
        + 0.32 * _fm_bell(t - 0.92, 1760.00, mod_ratio=1.5, mod_idx_start=1.1, decay=0.50)
    )

    mix = 0.72 * portal + 0.42 * sweep + 0.48 * chimes
    mix = apply_hall_reverb(mix, sr, rt60=0.62, wet=0.26, lowpass_hz=6500.0, seed=211)
    return mix[: int(sr * 1.62)]


def build_sfx_recall_complete(sr: int, rng: np.random.Generator) -> np.ndarray:
    """~1.10s mono: Bright teleport arrival chime (E5->A5->E6) + clean low displacement whoosh."""
    dur = 1.02
    t = np.arange(int(sr * dur)) / sr

    # Clean low air displacement whoosh (220 -> 58 Hz sub + swept air burst)
    f_disp = 58.0 + (220.0 - 58.0) * np.exp(-t / 0.085)
    sub_disp = np.sin(_phase(f_disp, sr)) * _env_ad(t, attack=0.006, decay=0.22)

    w_curve = 2800.0 * np.exp(-t / 0.14) + 360.0
    air_disp = _swept_bandpass_noise(rng, len(t), sr, w_curve, bw_ratio=0.45)
    air_disp *= _env_ad(t, attack=0.005, decay=0.19)

    # Bright arrival chime cascade: E5 (659.25) -> A5 (880.00) -> E6 (1318.51)
    c1 = _fm_bell(t - 0.02, 659.25, mod_ratio=2.0, mod_idx_start=2.0, decay=0.52)
    c2 = _fm_bell(t - 0.09, 880.00, mod_ratio=2.0, mod_idx_start=1.9, decay=0.55)
    c3 = _fm_bell(t - 0.16, 1318.51, mod_ratio=2.0, mod_idx_start=1.7, decay=0.58)
    warm_a = _hextech_brass(t - 0.05, 440.00, attack=0.04, hold=0.18, release=0.35, brightness=0.70)

    mix = 0.65 * sub_disp + 0.42 * air_disp + 0.58 * c1 + 0.62 * c2 + 0.65 * c3 + 0.30 * warm_a
    mix = apply_hall_reverb(mix, sr, rt60=0.54, wet=0.24, lowpass_hz=7200.0, seed=212)
    return mix[: int(sr * 1.12)]


def build_sfx_recall_cancel(sr: int, rng: np.random.Generator) -> np.ndarray:
    """~0.35s mono: Gentle descending muted power-down tone (440 -> 210 Hz)."""
    dur = 0.34
    t = np.arange(int(sr * dur)) / sr

    f_down = 440.0 * ((210.0 / 440.0) ** np.clip(t / 0.28, 0.0, 1.0))
    ph = _phase(f_down, sr)
    # Warm sine + gentle soft 2nd/3rd harmonic muted with low-pass
    tone = np.sin(ph) + 0.24 * np.sin(2.0 * ph) + 0.08 * np.sin(3.0 * ph)
    tone = lowpass_filter(tone, sr, 1100.0, order=2)
    tone *= _env_adsr(t, attack=0.010, hold=0.08, release=0.14)

    # Soft airy sigh down
    w_curve = np.linspace(900.0, 260.0, len(t))
    sigh = _swept_bandpass_noise(rng, len(t), sr, w_curve, bw_ratio=0.40)
    sigh *= _env_ad(t, attack=0.012, decay=0.12)

    mix = 0.85 * tone + 0.16 * sigh
    mix = apply_hall_reverb(mix, sr, rt60=0.22, wet=0.12, lowpass_hz=3200.0, seed=213)
    return mix[: int(sr * 0.36)]


def build_sfx_ward_place(sr: int, rng: np.random.Generator) -> np.ndarray:
    """~0.60s mono: Futuristic sonar radar ping (1320 Hz pure bell + soft echo) + glass beacon lock click."""
    dur = 0.58
    t = np.arange(int(sr * dur)) / sr

    # Subtle glass beacon lock click at onset
    click = _metallic_coin_hit(t, 2640.0, decay=0.025)
    thump = np.sin(2.0 * math.pi * 190.0 * t) * _env_ad(t, attack=0.001, decay=0.028)

    # Futuristic pure sonar radar ping at 1320 Hz + soft harmonic echoes
    ping1 = _fm_bell(t - 0.022, 1320.0, mod_ratio=2.0, mod_idx_start=0.55, mod_idx_end=0.02, decay=0.22, attack=0.003)
    ping2 = 0.42 * _fm_bell(t - 0.175, 1320.0, mod_ratio=2.0, mod_idx_start=0.30, mod_idx_end=0.01, decay=0.19, attack=0.004)
    ping3 = 0.18 * _fm_bell(t - 0.325, 1320.0, mod_ratio=2.0, mod_idx_start=0.20, mod_idx_end=0.01, decay=0.16, attack=0.005)

    # Subtle glassy octave halo
    halo = 0.20 * np.sin(2.0 * math.pi * 2640.0 * np.maximum(0.0, t - 0.022)) * _env_ad(t - 0.022, 0.005, 0.15)

    mix = 0.42 * click + 0.25 * thump + 0.85 * ping1 + ping2 + ping3 + halo
    mix = apply_hall_reverb(mix, sr, rt60=0.35, wet=0.18, lowpass_hz=6200.0, seed=214)
    return mix[: int(sr * 0.62)]


def build_sfx_dgun_fire(sr: int, rng: np.random.Generator) -> np.ndarray:
    """~1.05s mono: Heavy charged plasma cannon discharge (80ms whine 400->1200 Hz -> sub boom 120->32 Hz + plasma roar)."""
    dur = 1.00
    t = np.arange(int(sr * dur)) / sr
    fire_t = 0.082

    # 1. Brief 80ms plasma capacitor charge whine (400 -> 1200 Hz)
    t_chg = np.clip(t / fire_t, 0.0, 1.0)
    f_chg = 400.0 * ((1200.0 / 400.0) ** (t_chg ** 1.3))
    ph_chg = _phase(f_chg, sr)
    charge = np.sin(ph_chg + 1.8 * np.sin(2.0 * ph_chg))
    charge_env = np.where(t < fire_t, (t / fire_t) ** 0.75, np.exp(-(t - fire_t) / 0.018))
    charge *= charge_env

    # 2. Massive sub-bass boom (120 -> 32 Hz) starting at fire_t
    tb = np.maximum(0.0, t - fire_t)
    f_boom = 32.0 + (120.0 - 32.0) * np.exp(-tb / 0.095)
    ph_boom = _phase(f_boom, sr)
    boom_gate = (t >= fire_t).astype(np.float64)
    boom = np.sin(ph_boom) * _env_ad(tb, attack=0.002, decay=0.42) * boom_gate
    boom_sat = np.tanh(2.2 * (np.sin(ph_boom) + 0.42 * np.sin(2.0 * ph_boom))) * _env_ad(tb, attack=0.002, decay=0.25) * boom_gate

    # 3. Crackling plasma roar (bandpass noise + rapid AM plasma crackle + falling resonant sweep)
    raw_n = rng.standard_normal(len(t))
    roar_curve = 2400.0 * np.exp(-tb / 0.24) + 280.0
    roar_sweep = _swept_bandpass_noise(rng, len(t), sr, roar_curve, bw_ratio=0.55)
    roar_sweep *= _env_ad(tb, attack=0.003, decay=0.38) * boom_gate

    # Electric plasma crackle
    crackle_mod = 0.55 + 0.45 * np.sin(2.0 * math.pi * 68.0 * tb + 1.2 * np.sin(2.0 * math.pi * 19.0 * tb))
    crackle = bandpass_filter(raw_n, sr, 1400.0, 6800.0, order=2) * crackle_mod
    crackle *= _env_ad(tb, attack=0.002, decay=0.28) * boom_gate

    mix = 0.42 * charge + 0.90 * boom + 0.52 * boom_sat + 0.65 * roar_sweep + 0.36 * crackle
    mix = apply_hall_reverb(mix, sr, rt60=0.42, wet=0.16, lowpass_hz=4500.0, highpass_hz=140.0, seed=215)
    return mix[: int(sr * 1.06)]


def build_sfx_ui_error(sr: int, rng: np.random.Generator) -> np.ndarray:
    """~0.22s stereo: Clean subtle low muted double-thud (170 Hz -> 130 Hz, gentle volume)."""
    dur = 0.22
    t = np.arange(int(sr * dur)) / sr

    def _muted_thud(dt: np.ndarray, freq: float) -> np.ndarray:
        active = dt >= 0.0
        out = np.zeros_like(dt)
        ta = dt[active]
        if ta.size == 0:
            return out
        f_glide = freq * (0.88 + 0.12 * np.exp(-ta / 0.025))
        ph = _phase(f_glide, sr)
        body = np.sin(ph) + 0.16 * np.sin(2.0 * ph)
        env = _env_ad(ta, attack=0.004, decay=0.042, curve=1.2)
        out[active] = body * env
        return out

    thud1 = _muted_thud(t - 0.004, 170.0)
    thud2 = _muted_thud(t - 0.088, 130.0)
    mono = lowpass_filter(0.85 * thud1 + 0.95 * thud2, sr, 520.0, order=2)
    # Subtle stereo width via tiny gentle room ambience
    stereo = _pan_stereo(mono, 0.0)
    stereo = apply_hall_reverb(stereo, sr, rt60=0.16, wet=0.08, lowpass_hz=1800.0, seed=216)
    return stereo[: int(sr * 0.23)]


SFX_SPECS: Tuple[SfxSpec, ...] = (
    SfxSpec("sfx_level_up.ogg", "Radiant D-major Hextech brass+chime arpeggio", 2, TARGET_PEAK_DBFS, build_sfx_level_up),
    SfxSpec("sfx_ult_unlock.ogg", "Heroic horn fifth rising into Dmaj9 shimmer", 2, TARGET_PEAK_DBFS, build_sfx_ult_unlock),
    SfxSpec("sfx_class_pick.ogg", "Anvil lock-in thud + metallic A4/E5 chime swell", 2, TARGET_PEAK_DBFS, build_sfx_class_pick),
    SfxSpec("sfx_shop_buy.ogg", "Gold coin double-clink + warm Hextech chime", 2, TARGET_PEAK_DBFS, build_sfx_shop_buy),
    SfxSpec("sfx_shop_sell.ogg", "Soft descending two-tone coin clink", 2, TARGET_PEAK_DBFS, build_sfx_shop_sell),
    SfxSpec("sfx_ability_q.ogg", "Plasma/overclock FM sweep + whoosh + spark", 1, TARGET_PEAK_DBFS, build_sfx_ability_q),
    SfxSpec("sfx_ability_w.ogg", "Kinetic dash wind whoosh + shield chord shimmer", 1, TARGET_PEAK_DBFS, build_sfx_ability_w),
    SfxSpec("sfx_ability_slam.ogg", "Seismic sub drop + impact crunch + shockwave", 1, TARGET_PEAK_DBFS, build_sfx_ability_slam),
    SfxSpec("sfx_ability_heal.ogg", "Ethereal Cmaj7 harp/bell + airy choir shimmer", 1, TARGET_PEAK_DBFS, build_sfx_ability_heal),
    SfxSpec("sfx_ability_blink.ogg", "Phase-warp pitch zip + sparkling phase transient", 1, TARGET_PEAK_DBFS, build_sfx_ability_blink),
    SfxSpec("sfx_recall_start.ogg", "Mystical rising portal hum + upward sweep", 1, TARGET_PEAK_DBFS, build_sfx_recall_start),
    SfxSpec("sfx_recall_complete.ogg", "Teleport arrival chime + displacement whoosh", 1, TARGET_PEAK_DBFS, build_sfx_recall_complete),
    SfxSpec("sfx_recall_cancel.ogg", "Gentle descending muted power-down tone", 1, TARGET_PEAK_DBFS, build_sfx_recall_cancel),
    SfxSpec("sfx_ward_place.ogg", "Futuristic 1320 Hz sonar ping + beacon click", 1, TARGET_PEAK_DBFS, build_sfx_ward_place),
    SfxSpec("sfx_dgun_fire.ogg", "Charged plasma whine -> sub boom + plasma roar", 1, TARGET_PEAK_DBFS, build_sfx_dgun_fire),
    SfxSpec("sfx_ui_error.ogg", "Subtle low muted double-thud (gentle volume)", 2, -5.5, build_sfx_ui_error),
)


def master_sfx(raw: np.ndarray, sr: int, target_dbfs: float) -> np.ndarray:
    """Clean DC rumble, trim silence, soft-limit/normalize, and apply click-free fades."""
    y = highpass_filter(raw, sr, cutoff_hz=26.0, order=2)
    y = trim_silence(y, sr, threshold_db=-52.0, lead_pad_ms=4.0, tail_pad_ms=24.0)
    y = broadcast_limiter_and_normalize(y, sr, target_dbfs=target_dbfs, drive_db=1.2)
    y = apply_edge_fades(y, sr, fade_in_ms=2.5, fade_out_ms=22.0)
    # Re-lock exact peak after fade
    pk = float(np.max(np.abs(y)))
    target_lin = 10.0 ** (target_dbfs / 20.0)
    if pk > 1e-9:
        y = y * (target_lin / pk)
    return y.astype(np.float32)


def build_all_sfx(out_dir: Path) -> List[Path]:
    written: List[Path] = []
    for idx, spec in enumerate(SFX_SPECS):
        rng = np.random.default_rng(5000 + idx * 101)
        raw = spec.builder(SFX_SAMPLE_RATE, rng)
        mastered = master_sfx(raw, SFX_SAMPLE_RATE, target_dbfs=spec.target_dbfs)
        out_path = out_dir / spec.filename
        sf.write(
            str(out_path),
            mastered,
            SFX_SAMPLE_RATE,
            format="OGG",
            subtype="VORBIS",
            compression_level=OGG_COMPRESSION_LEVEL,
        )
        dur = mastered.shape[0] / SFX_SAMPLE_RATE
        ch_label = "stereo" if spec.channels == 2 else "mono  "
        print(f"  [SFX {idx + 1:02d}/16] {spec.filename:<26s} {dur:4.2f}s  ({ch_label}) {spec.description}")
        written.append(out_path)
    return written


# ---------------------------------------------------------------------------
# Verification & Metrics Export
# ---------------------------------------------------------------------------
def verify_audio_pack(
    out_dir: Path,
    dump_metrics: Optional[Path] = None,
    include_vo: bool = True,
    include_sfx: bool = True,
) -> Tuple[bool, Dict]:
    expected_vo = {s.filename: s for s in VOICE_SPECS}
    expected_sfx = {s.filename: s for s in SFX_SPECS}
    all_expected: List[str] = []
    if include_vo:
        all_expected.extend(s.filename for s in VOICE_SPECS)
    if include_sfx:
        all_expected.extend(s.filename for s in SFX_SPECS)

    errors: List[str] = []
    records: List[Dict] = []
    total_bytes = 0

    for fname in all_expected:
        fp = out_dir / fname
        if not fp.is_file():
            errors.append(f"MISSING: {fname}")
            continue
        size_bytes = fp.stat().st_size
        total_bytes += size_bytes

        try:
            info = sf.info(str(fp))
            data, sr = sf.read(str(fp), dtype="float32", always_2d=True)
        except Exception as exc:
            errors.append(f"READ_FAIL {fname}: {exc}")
            continue

        finite = bool(np.all(np.isfinite(data)))
        peak = float(np.max(np.abs(data))) if data.size else 0.0
        rms = float(np.sqrt(np.mean(data.astype(np.float64) ** 2))) if data.size else 0.0
        dur = float(info.duration)

        if info.format != "OGG" or info.subtype != "VORBIS":
            errors.append(f"FORMAT_ERR {fname}: {info.format}/{info.subtype}")
        if not finite:
            errors.append(f"NAN_INF {fname}")
        if not (0.18 <= dur <= 3.8):
            errors.append(f"DUR_RANGE {fname}: {dur:.3f}s")
        if peak > 0.96 or peak < 0.20:
            errors.append(f"PEAK_RANGE {fname}: {peak:.4f}")
        if rms < 0.02:
            errors.append(f"RMS_LOW {fname}: {rms:.4f}")

        # Downsample waveform envelope to 120 bins for visual inspection sheets
        mono = np.mean(data, axis=1)
        bins = 120
        edges = np.linspace(0, len(mono), bins + 1, dtype=int)
        env_peaks: List[float] = []
        for i in range(bins):
            seg = mono[edges[i] : max(edges[i] + 1, edges[i + 1])]
            env_peaks.append(round(float(np.max(np.abs(seg))), 4))

        is_vo = fname in expected_vo
        records.append(
            {
                "filename": fname,
                "kind": "vo" if is_vo else "sfx",
                "label": expected_vo[fname].script if is_vo else expected_sfx[fname].description,
                "category": expected_vo[fname].category if is_vo else ("UI / Fanfare" if expected_sfx[fname].channels == 2 else "In-World SFX"),
                "samplerate": int(sr),
                "channels": int(info.channels),
                "duration_s": round(dur, 3),
                "size_bytes": int(size_bytes),
                "peak": round(peak, 4),
                "rms": round(rms, 4),
                "peak_dbfs": round(20.0 * math.log10(max(peak, 1e-9)), 2),
                "waveform": env_peaks,
            }
        )

    summary = {
        "out_dir": str(out_dir),
        "file_count": len(records),
        "expected_count": len(all_expected),
        "total_bytes": total_bytes,
        "total_kb": round(total_bytes / 1024.0, 2),
        "total_mb": round(total_bytes / (1024.0 * 1024.0), 3),
        "passed": len(errors) == 0 and len(records) == len(all_expected),
        "errors": errors,
        "files": records,
    }

    if dump_metrics is not None:
        dump_metrics.parent.mkdir(parents=True, exist_ok=True)
        dump_metrics.write_text(json.dumps(summary, indent=2), encoding="utf-8")

    return summary["passed"], summary


def main(argv: Optional[Sequence[str]] = None) -> int:
    parser = argparse.ArgumentParser(description="Build & verify BAR MOBA Summoner's Rift audio pack.")
    parser.add_argument("--out-dir", type=Path, default=DEFAULT_OUT_DIR, help="Output directory for .ogg files")
    parser.add_argument("--sfx-only", action="store_true", help="Build only the 16 synthesized SFX (offline-safe)")
    parser.add_argument("--vo-only", action="store_true", help="Build only the 18 neural announcer voice lines")
    parser.add_argument("--verify-only", action="store_true", help="Verify existing .ogg pack without rebuilding")
    parser.add_argument("--dump-metrics", type=Path, default=None, help="Optional JSON path to dump verification & waveform metrics")
    args = parser.parse_args(argv)

    out_dir: Path = args.out_dir.resolve()
    out_dir.mkdir(parents=True, exist_ok=True)

    if not args.verify_only:
        if not args.sfx_only:
            print(f"[build_audio] Generating 18 neural announcer voice lines ({TTS_VOICE}) -> {out_dir}")
            asyncio.run(build_all_voice_lines(out_dir))
        if not args.vo_only:
            print(f"[build_audio] Synthesizing 16 Hextech/MOBA SFX (44100 Hz) -> {out_dir}")
            build_all_sfx(out_dir)

    print(f"[build_audio] Verifying audio pack in {out_dir} ...")
    passed, summary = verify_audio_pack(
        out_dir,
        dump_metrics=args.dump_metrics,
        include_vo=not args.sfx_only,
        include_sfx=not args.vo_only,
    )
    print(
        f"[build_audio] Verified {summary['file_count']}/{summary['expected_count']} files | "
        f"Total: {summary['total_kb']:.1f} KB ({summary['total_mb']:.3f} MB) | "
        f"Status: {'PASS' if passed else 'FAIL'}"
    )
    if summary["errors"]:
        for err in summary["errors"]:
            print(f"  ERROR: {err}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
