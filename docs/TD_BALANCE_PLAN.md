# Tower Defense balance patch implementation plan

This document records experiments. See the [player changelog](../CHANGELOG.md) for shipped changes, including Classic Endless tuning and the Sky Lance.

The original Classic and Skyfair proposal used `c67b299`. The implementation starts from `0891e8f`, which includes drag placement and separate Versus lanes. All numerical changes below are experiments. Ship the smallest combination that passes the checks.

## Release decisions

1. Start with reproducible late-wave tests and Skyfair targeting diagnostics. A confirmed targeting fix can ship independently.
2. Prioritise Classic build variety. Test Pit Bull specialisation before reducing wave pressure. Keep Pulsar, Bulwark, AA, economy, XP rules, starting lives and leak costs at baseline for the first round.
3. Test Skyfair anti-air against actual Manta waves. Defer a new heavy AA building until the existing tower has been evaluated.
4. Keep bulk construction, new HUD features, Versus and other game modes out of this patch. Track construction throughput during playtests.

## 1. Establish the baseline

Report survival by wave, preset, pack, difficulty, build version and human player count. Exclude stopped games and AI slots. Separate Endless progression from Standard victories.

Use the [diagnostics guide](MATCH_TELEMETRY_AND_DEBUGGING_GUIDE.md) for local comparisons. Keep archive IDs, raw exports, replay commands and match results out of Git. Use synthetic strategy fixtures for committed tests.

| Fixture | Strategy | Question |
|---|---|---|
| A | Entrance Bulwarks with dispersed Pulsars and Pit Bulls | Does moving entrance firepower to later turns help at fixed composition? |
| B | Central Pulsar battery with Pit Bull support | Does a central battery still lead at equal cost and coverage? |
| S | Skyfair mixed ground towers and Kite Reel coverage | Are towers in range and firing effectively when needed? |

Avoid inferring causality from cumulative damage per metal. A defeated defence stops accumulating damage early. Label any missing commands or assumed placements.

## 2. Add reproducible tests before tuning

Extend [strategy scenarios](../scripts/verify/td/strategy.mjs) alongside the [balance bot](../scripts/verify/td/balance.mjs). Keep test overrides inside the isolated verifier archive. Never add lobby options or production cheats for these experiments.

- Reconstruct timed build, sell and ability commands from A, B and S when available. Replay from W1 to retain income, XP and cooldown history. Validate checkpoints against W30 lives, W39 composition and earnings, and terminal leaks. Record divergence. If only the review is available, use labelled approximations and avoid exact replay claims.
- Build a separate controlled matrix on Full Metal Plate, Serpentine, Normal Endless, 600 metal, 20 lives, timed prep. Compare A and B, A with redistributed Bulwarks, B with dispersed Pulsars, a Pit Bull/Scorpion-heavy build, and a balanced mixed build. Keep AA and detection fixed in controlled comparisons. Use the same spending ceiling per wave, legal cells, sale refunds and ability policy. Record unspent metal and failed orders.
- Compare identical rosters at different positions, then swap tower types at comparable coverage. Include a late sale of surplus Dragon's Claws at the configured refund rate as a separate transition test. Repeat with a second placement pattern. Repeating identical deterministic inputs checks reproducibility only.
- Run through W45 or defeat, extending frame limits for long waves. Treat timeouts as inconclusive. Log wave composition, HP, simulated seconds, lives, leaks by type, metal earned/spent, ranks, shots, hits, casts and effective damage per tower type by wave. Cap effective damage at remaining HP for analysis. The existing core records scaled damage before this cap.
- Verify baseline W38 and W40 enemy counts and HP against generated waves. Investigate discrepancies before comparing variants. Check W35, W39, W41 and W45 for displaced spikes.

## 3. Classic experiments in order

Use [TD gadgets](../mutators/tower-defense/luarules/gadgets/) and [the catalog](../mutators/tower-defense/luarules/configs/zzz_td_catalog.lua). Change one variable per run against baseline. Restrict the initial experiments to built-in Normal Endless after W30. Explicitly review wider applicability before shipping any shared rule.

| Experiment | Implementation | Decision |
|---|---|---|
| Pit Bull | In `zzz_td_core.lua` UnitPreDamaged, test 1.15 then 1.20 for non-paralysing hits from `zzz_td_twr_pb` against armored ground creeps. Use catalog domains, including armored bosses. Apply once alongside rank scaling before damage, XP and telemetry accounting. | Compare Tzars and Juggernauts separately. Verify ordinary, air and non-armored boss damage is unchanged. Check XP progression under late construction before altering XP. |
| W40 pressure | In [wave planning](../mutators/tower-defense/luarules/configs/zzz_td_wave_plan.lua), test 12 then 11 final Juggernauts. Apply after count scaling and rounding, before totals and spawn scheduling. Preserve disabled-domain fallbacks, other groups and split packs. | Prefer a local adjustment if only W40 remains problematic. Measure lost bounty and W41 survival. |
| Sustained pressure | Independently test 1.15 then 1.14 in place of the 1.16 post-W30 HP factor. Preserve the W30 base, horde growth, speed and bounty formulas. | At W40 these reduce individual HP by about 8% and 16%. Use only if long clears persist across multiple waves and builds. |
| Active defence | In `zzz_td_abilities.lua`, test boss EMP 2.0 → 2.5 seconds, then 3.0 only if needed. Separately test boss Juno speed multiplier 0.80 → 0.75 for six seconds. | Replay equal cast timings, then compare cooldown-aware use inside overlapping coverage. Check recovery, repeated casts and normal enemies. Keep cooldowns fixed. |

Avoid a hidden W31 change to tower or ability behaviour in the release. If a combat change wins, test it across Classic presets and difficulties with a consistent player-facing rule. If earlier progression regresses, retain baseline combat and prefer a wave-specific adjustment. Do not automatically stack HP, count and ability reductions.

## 4. Skyfair experiments

Use Whaletail Pier, Normal, Skyfair-only towers and creeps. Start with `td-skyfair-mortar`, `td-skyfair-press`, `td-skyfair-splits`, `td-skyfair-no-aa`, `td-skyfair-standard30` and `td-skyfair-endless`. Add focused moving-target tests and fixture S. Edit existing weapon definitions under `mutators/units/<id>/units/<id>.lua`.

1. **Confetti Mortar** — instrument firing, travel time, impact distance and splash hits on straights, corners and dense packs. Inspect high trajectory, velocity 450 and radius 166. Compare trajectory and lead separately before changing damage. Require improved moving-pack damage per shot across two layouts without breaking early waves or hitting air.
2. **Kite Reel** — measure active coverage, missile tracking, overkill and time to kill on W27, W30, W32 and W34. Fix confirmed misses first. Test damage 220 → 264 and 275 separately, keeping applicable damage entries consistent. Compare equal AA spending. Require fewer Manta leaks and continued failure of the no-AA control.
3. **Spool Spinner and Rivet Press** — measure the Spinner against tight ground packs and the Press against sustained armor on W29–35. Check firing uptime, rank, build timing and effective damage per metal. Hold stats unless repeated role-specific tests show a deficit.
4. **Conditional heavy AA** — if affordable mixed builds still fail against Mantas, prototype a slow, long-range single-target tower in its own `zzz_skyfair_*` folder following the [unit guide](CUSTOM_UNIT_AGENT_GUIDE.md). Verify discovery, pack filtering, visuals and validation. Require Kite Reel to remain competitive against swarms. Schedule separately.

## 5. Release gates and follow-up

- Save a local baseline versus candidate table per strategy with W30 lives, W38 and W40 duration, boss leaks, W45 survival or defeat wave, and spend. Compare matched clears and report failures separately. A faster defeat is not a faster clear.
- Target three distinct Classic compositions surviving W40, including a mixed build. Preserve the successful central strategy. Seek shorter sustained stalls without making every strategy clear W45. Check W50 pressure if all candidates clear W45.
- Assert unchanged Classic W1–30 generated waves and unchanged non-target packs, disabled domains and difficulties. Run Standard and Endless solo and with two human controllers sharing resources. Check mixed packs, Hard and Insane, boss effects, split descendants, refunds, UI and telemetry. Keep Skyfair AA necessary.
- Add regression assertions to [tdModePack.test.ts](../server/tests/tdModePack.test.ts) and engine scenarios for selected changes. Run `npm run build`, `npm run typecheck`, `npm run validate:units`, `npm test` and `npm run verify:td`. Run Recoil only with isolation and write paths inside `.test-sandbox/`. Record unavailable checks as pending.
- Keep harness, Classic tuning and Skyfair fixes in separate commits. Add a [player changelog entry](../AGENTS.md#updating-the-player-changelog-changelogmd) for shipped gameplay changes. Record final values and rejected variants before merging.
- Review the first ten completed runs per affected pack and reassess after two weeks. Split by player count and version. Compare W30 lives, W38–45 survival among entrants, Manta leaks, tower diversity and interviews. Flag repeated-player bias. Revert the affected tuning commit if an unintended pack changes, a targeting regression appears or a previously viable strategy consistently fails in matched checks.
- Drag placement and cost preview shipped separately. Follow up on multi-sell, wave warnings and tower statistics. Measure placement throughput before attributing unspent metal to excess income.

## Running the comparison

After building, use the opt-in observer on the installed Recoil game version. Defaults are Normal Endless, timed 20-second preparation, 600 metal, 20 lives, seed 1729, no casts and a W45 cutoff. The default verification suite does not run the matrix.

```sh
npm run verify:td -- td-strategy --strategy mixed --require-engine
npm run verify:td -- td-strategy --strategy mixed --variant pb15 --require-engine
npm run verify:td -- td-strategy --strategy sky2 --variant flat --require-engine
```

- Compare entrance and late (same Bulwark roster), central and spread (same Pulsar roster), heavy, mixed, and sale (mixed with four Claws sold after W25). Append 2 to reverse field placement. The opening is shared. Towers are bought in preparation only, with sensor, flak and Mercury targets based on cumulative earnings. The same budget rule applies to every build. Leaks and sales can change the next budget. Compare actual spend, ranks and counts before drawing conclusions.
- Sky and sky2 use the first hook and central terrace respectively for additional mortars. Use lowercase names. Skyfair variants are base, flat, fast, lead, 264, 275, combined264, combined and current. The reference uses high trajectory and 220 damage. Combined264 and combined use the lower arc with 264 or 275 damage respectively. Current loads the checked-out weapons. Use --all-packs for mixed creeps on the pier.
- Classic trials support base, current, pb15, pb20, boss12, boss11, hp15, hp14, emp25, emp30 and juno. For ability comparisons use the same --policy fixed or --policy ready on both sides. Fixed casts every 60 simulated seconds on the first bend. Ready targets the live boss covered by the most ground towers when cooldowns allow, requiring at least two towers. Use --preset standard_30 and --difficulty hard or insane for regression checks with the current rules.
- Supply --replay with a local v5 demo for approximate frame-based order reconstruction on the matching map. This replaces the synthetic policy. Sales and level-ups require a verified mapping of unit IDs and are logged as failed instead of applied to unrelated towers. Frame drift, changes to the engine or game version and the missing sales can change later purchase success. Replay outcomes alone cannot decide a release.
- TRIAL_WAVE contains state, lives, simulated combat seconds, composition, HP, income, remaining metal, cumulative net spend, failed orders, leak types and cumulative casts. PREP means cleared. TRIAL_TOWER reports wave damage capped at remaining HP alongside raw damage, peak current rank, investment and projectile counts. Hits count victim events including splash. Landed counts projectiles credited with at least one hit. Flight is in frames. Miss is horizontal distance at projectile destruction for targets still alive. In-range samples are geometric opportunities once per second, before aiming and reload. TRIAL_KILLS measures time from spawn to credited kill. TRIAL_BUILD logs the actual snapped grid coordinates and TRIAL_SELL records refunds. In the synthetic scenarios, construction at W0 precedes wave 1 and construction at Wn precedes wave n+1. Timed-out and interrupted runs are inconclusive. A completed trial may end in defeat.

## First round decisions (historical)

- Use the low Confetti Mortar trajectory. Keep velocity 450, splash radius 166, ground damage 440 and air damage zero. Moving packs took more damage per shot on both tested layouts. The velocity-only and lead-only alternatives did not justify changing those settings.
- Set both Kite Reel damage entries to 264. Equal-cost batteries intercepted more Mantas. Increasing damage to 275 did not extend survival on the central layout. Keep the existing targeting, cost, reload and range. The no-AA control still fails. Defer the heavy AA tower.
- Keep Spool Spinner and Rivet Press unchanged. The trials show different opportunities to fire, and do not isolate a repeated damage deficit at comparable coverage. Weapon edits apply wherever these Skyfair towers are selected, including mixed games.
- Treat entrance and late Bulwarks as one composition. Central and dispersed Pulsars are also one composition. A different placement, sale or cast policy alone cannot satisfy the three-composition target.
- Retain the Classic rules. Neither Pit Bull bonus established a new viable heavy build. Dropping to 12 Juggernauts or 15% health growth left the mixed build stuck at W40. Dropping to 11 or 14% respectively helped the mixed and Pulsar builds, but neither met the three-composition target. The 14% trial shortened several long clears and is the strongest candidate for another round. Keep 14 Juggernauts and 16% post-W30 growth until that target is met. The experiments remain independent.
- Keep the existing boss effects. Neither EMP duration nor the stronger Juno slow got the mixed defence through W40 under either cast policy.
- Timed demo reconstruction diverged from recorded outcomes. Only completed synthetic runs with verified placements and no failed orders inform these decisions. The solo bot can spend instantly during preparation, so these runs cannot establish human building speed or the effect of drag placement.
- Two people still need to play Standard and Endless with a shared defence. The first ten completed games per affected pack and the two-week review require deployment and fresh telemetry.


## Follow-up decisions

These decisions supersede the first round where listed. Use `--variant current` for the checked-out rules. The default `base` still represents the original reference.

- Apply the revised curve only to solo and co-op Normal Endless with all built-in towers, all domains and the built-in enemy pack. Keep other modes, rosters, difficulties and presets on their original curves. Keep wave composition and health through W30. Reduce kill bounties on W20–30 to 92%, leaving clear bonuses intact. Multiply damage XP by 1.25 until rank 3, leaving kill XP and purchased rank thresholds unchanged.
- Use 12% health growth after W30. Increase regular ground group sizes by one percentage point per wave, capped at 10% before rounding. Keep the body limits and divide each affected group’s reward across its new size. Keep the W40 boss and air counts, existing abilities and Pit Bull damage. Three different compositions met the W40 target. The 13% alternative left longer stalls in the central layout.
- Compare `horde12` and `horde13` for the health and count change alone. Use `hordexp` to add early XP, then `tempo` to add the bounty adjustment. `tempo13` uses the higher growth rate. All use synthetic preparation orders, which cannot measure human building speed.
- Add Sky Lance as a single-target heavy air option. On the pier, `paired` buys three Kite Reels for each Lance bought by `lance` after the same six-Reel opening. Check actual investment because earlier leaks affect budgets. The central test matched spending and the first hook spent one additional group on Lances. Keep the cheaper Reel for early coverage.
- Keep Rivet Press unchanged. Compare `press` and `spinner` for a 4,500-metal substitution. Compare `spinner` and `reach` for the same Spinner placement at 285 and 350 range. The longer range gave more firing opportunities against tight ground packs in both layouts. Use 350 without changing per-shot damage. These weapon settings also apply where the tower is selected in a mixed pack.
- Run `npm run verify:telemetry -- --td-coop --require-engine` and repeat with `--endless`. Two local clients share a team, build once each, launch the wave, reject a stale refund and confirm a group sale. For a human test, also check drag placement, warnings, selection changes, inspecting the arena and reopening results.
- After deployment use the first ten completed matches per affected pack and the two-week review described above. Separate versions when comparing damage because the new counter excludes overkill. Record human feedback on the recap and whether players have time to spend available metal.
