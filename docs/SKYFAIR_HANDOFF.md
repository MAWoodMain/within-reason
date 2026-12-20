# Skyfair implementation checkpoint

Select **Play Skyfair** in a Tower Defense room or on the creation screen. The preset chooses the [18-unit roster](images/skyfair-roster.png), Normal Quick 15 and [Whaletail Pier](../maps/whaletail-pier/README.md). New map downloads require launcher 0.4.0. Rebuild the launcher binaries when deploying outside Docker.

The [design plan](superpowers/plans/2026-12-20-skyfair-td-pack.md) lists the roster and release criteria. Regenerate meshes with `python3 scripts/skyfair/build.py`. See [audio sources and tests](../scripts/skyfair-audio/README.md) for the 24 original cues.

## Resume here

1. Run `npm run build` and `npm run verify:td -- skyfair --require-engine --keep-sandbox`. The two automated Quick 15 openings use the packaged map, 600 metal and 20 lives. Recoil runs only in `.test-sandbox/`. Before the weapon fix the mortar opening lost on wave 9 and the Press opening lost on wave 2 with zero kills. Needle, Press and Spinner now use beams and model collision offsets are centred. The corrected Press opening cleared wave 1 with 10 kills and zero leaks in Recoil. Recheck both full runs before tuning.
2. Check the split graph for missing and cyclic dependencies in partial custom selections. Confirm the Grand Whale releases two Clamps and four Pips, the final child delays victory, and leaks award nothing. Verify the no-AA control, Standard 30 and Endless.
3. Run a graphical co-op match with a fresh launcher cache. Check map download and reconnect, tower targeting, model readability, rank decorations, HUD and sound mix. Headless tests cannot confirm the visual or listening experience.
