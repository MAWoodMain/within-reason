# Skyfair audio

All 24 cues are original procedural synthesis by Within Reason. No recordings, stock BAR samples, external sound libraries or musical recordings are used. The score and deterministic per-cue noise seeds are in `generate.py`. The 24-bit, 44.1 kHz dry masters in `masters/` retain the synthesized layers before the soft saturation and 16-bit runtime export. The stereo waterfront master uses circular noise and modulation, with a continuous boundary. Its runtime export is Ogg Vorbis.

## Regenerate and check

Run from the repository root.

```bash
python3 scripts/skyfair-audio/generate.py --preview /tmp/skyfair-audio-preview.wav
python3 scripts/skyfair-audio/test.py
```

Generation requires Python 3, NumPy and libsndfile with Vorbis support. The tests require libsndfile and a system Lua 5.3 or 5.4 shared library. The preview is a 29-second stereo sequence of every cue over the waterfront. Runtime files are written into their owning unit's `sounds/skyfair/` folder or the TD pack's `sounds/skyfair/` folder. The generator canonicalizes the Ogg serial and checksum for reproducible output with the same encoder version.

## Cue map

| Files | Purpose |
| --- | --- |
| `springneedle`, `spoolspinner`, `confettimortar`, `rivetpress`, `kitereel`, `lanternhouse` | Tower firing signatures and Lantern first contact |
| `pop_1` through `pop_4` | Soft float pops |
| `seam_1`, `seam_2` | Splitting canvas seams |
| `armor_1`, `armor_2` | Riveted shell cracks |
| `boss_drum`, `boss_whale` | Drum Major and Grand Whale arrivals |
| `build`, `sell`, `rank`, `leak` | Tower actions and lost lives |
| `wave_start`, `victory`, `defeat` | Wave and match stings |
| `waterfront.ogg` | Whaletail Pier ambience |

The unsynced widget reads the towers' public `td_skyfair_fire` markers and the TD rules parameters. Lantern contact follows the stealth-reveal flag near a Lantern. It groups nearby pops over 60 ms, limits them to eight simultaneous sounds and reserves the foreground for boss and leak cues. It uses the engine's battle, UI and music volume channels, stops the ambience when muted or shut down, and activates only for Skyfair selections or Whaletail Pier in TD mode. The stream is reopened at its end because the Spring API does not expose a loop flag.
