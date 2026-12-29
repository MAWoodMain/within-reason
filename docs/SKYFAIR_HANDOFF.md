# Skyfair implementation checkpoint

Select **Play Skyfair** in a Tower Defense room or on the creation screen. The preset chooses seven towers and twelve creeps from the [current catalog](../shared/src/tdCatalog.ts), Normal Quick 15 and [Whaletail Pier](../maps/whaletail-pier/README.md). New map downloads require launcher 0.4.0. Rebuild the launcher binaries when deploying outside Docker.

The [design plan](superpowers/plans/2026-12-20-skyfair-td-pack.md) lists the roster and release criteria. The [original roster image](images/skyfair-roster.png) predates the Sky Lance. With Pillow and NumPy installed, run `python3 scripts/skyfair/build.py` for the original 18 units and `python3 mutators/units/zzz_skyfair_skylance/source/generate.py` for the Sky Lance. See [audio sources and tests](../scripts/skyfair-audio/README.md) for the 24 original cues.

Lantern House gains detection range with each paid rank. At rank 10 it can [evolve alongside the six Skyfair weapons](TD_EVOLUTIONS.md#skyfair). The sale refund includes metal spent on ranks and evolution.

## Original 18-unit headless Recoil results

These results predate later balance changes. Run `npm run build` and `npm run verify:td` for current results.

- Both Quick 15 openings (`td-skyfair-mortar` and `td-skyfair-press`) clear Wave 15 with `VICTORY`, 20/20 lives, 406 kills, 0 leaks, and 0 infolog errors.
- Split-graph validation rejects missing targets, non-creep targets, and cycles in `MutatorService.validateUnitIds` and `npm run validate:units`, and transitively includes descendants on partial TD selections (`POST /api/rooms`, WS `update_custom_config`, `zzz_td_catalog.lua` BFS worklist, and `zzz_td_waves.lua` depth guard).
- In `td-skyfair-splits`, a Wave 5 Twinpod leak awards `0` metal and spawns `0` Pips (`-2` lives). The Wave 15 Grand Whale releases `2` Clamps and `4` Pips with the final surviving child holding `WAVE_ACTIVE` until killed before `VICTORY`.
- `td-skyfair-no-aa` confirms waves 1–7 clear with 0 leaks and Wave 8 air leaks 10 lives (defeat on Wave 12).
- `td-skyfair-standard30` and `td-skyfair-endless` stress runs clear through Wave 21 (including Wave 15 Grand Whale and Wave 20 double boss) with peak 40 simultaneous bodies, 0 stuck creeps, 0 infolog errors, non-runaway income (`25,646M`), and clean escalation to defeat on Wave 22.

## Resume here

1. Run a graphical co-op match with a fresh launcher cache (and rebuild launcher 0.4.0 binaries if deploying outside Docker). Check map download and reconnect, tower targeting, model readability, rank decorations, HUD, and sound mix. Headless tests cannot confirm the visual or listening experience.
