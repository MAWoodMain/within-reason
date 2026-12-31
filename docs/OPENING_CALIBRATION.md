# Expansion and the one-Technical opening

**Keep both queues and leave unit balance unchanged.** One Technical buys time for a Worker and a Scorpion while retaining early contact. Two Technicals put more pressure on constructors by three minutes and supported a stronger five-minute economy in this controller. The cheaper opening also produced more early game endings. Neither result isolates unit strength.

The [persistent route follow-up](EXPANSION_ROUTES.md) repeats this comparison with progress-aware retries and a separate outer approach. The measurements below describe the original controller.

## Dust versus the expanding Cortex opponent

[All scripted measurements](padl/calibration.csv) cover 56 isolated Recoil 2026.09.03 games on BAR test-32317-cc6cdd6. Each cell below summarizes eight attacks unless marked. Times are median elapsed seconds, counts are medians except where summed.

| Combat metric | One Technical | Two Technicals |
| --- | ---: | ---: |
| First Worker | 78.7 | 92.6 |
| Second Worker | 103.0 | 108.1 |
| First Scorpion | 123.0 | 131.8 |
| Fourth / fifth extractor | 116.9 / 127.0 | 109.2 / 149.8 |
| First economic contact | 124.8 | 126.3 |
| Economic contact by three minutes | 8/8 | 8/8 |
| Cortex extractor / constructor losses through three minutes, summed | 4 / 3 | 5 / 8 |
| Dust army metal lost through three minutes, summed | 960 | 1,560 |
| Dust live extractors at three minutes | 6 | 6 |
| Dust metal/s at three minutes | 14.67 | 14.67 |
| Dust live extractors at five minutes | 10 (7 games) | 13 |
| Dust metal/s at five minutes | 21.91 (7 games) | 25.46 |
| Game ended before six minutes | 4/8 | 1/8 |

**Paired comparisons.** Within the same seed and start, dropping the second Technical advanced the first Worker by a median 13.85 seconds. It delayed extractor four by 6.6 seconds but advanced extractor five by 24.5 seconds. Economic contact moved two seconds later by median paired difference, despite the slightly earlier group median. In all seven pairs reaching five minutes the one-Technical side had fewer live extractors, a median deficit of three and 3.58 metal/s. The unpressured comparison also favoured two at five minutes, with one trailing by a paired median of two extractors and 1.77 metal/s across eight pairs. The attackers lost zero completed extractors or Workers through the five-minute observations.

**Why investigate routing next?** The early Worker can claim the fourth nearby deposit before the commander finishes the third. That changes who walks to the next group of deposits. Through five minutes the one-Technical attacks reassigned previously claimed sites a median five times versus once with two. Even without pressure those figures were six and 3.5. Reassignments include repairs and retries. They do not prove a pathfinding failure. Test persistent expansion lanes and progress-aware retry timers before adjusting Technical cost or damage.

All five early endings showed Cortex losing most or all of its extractors while Dust still had at least nine alive at the last sample. No winner callback was recorded in these logs. One game ended at 288.3 seconds, so five-minute comparisons exclude this pair where necessary. The first GameOver at 300.1 seconds tripped the original six-minute assertion. We kept its verified snapshots through 300 seconds using the reader's explicit `--recover-game-over` option and corrected the observer to log natural endings. Other verifier failures and sync errors are rejected. The CSV flags this recovery, leaves future cells empty and records economy samples every five seconds in the source logs. For five-minute comparisons use observed time at least 300. The requested seeds do not fix the wind trace. Across paired Dust attacks the largest difference in mean wind over the first 90 seconds was 0.99. Repeated timings across starts and seeds limit independence. These are scenario tests, with no ladder win-rate interpretation.

## How closely did Cortex match high-rated players?

Medians in seconds or surviving counts. The mirror column pools both seats of eight games for descriptive purposes. They share the same battle. The human columns count one seat per game.

| Metric | Development, 45 | Held out, 15 | Cortex mirror, 16 seats |
| --- | ---: | ---: | ---: |
| Third extractor | 31.8 | 42.7 | 32.0 |
| Lab or other first factory | 67.2 | 62.0 | 73.2 |
| First mobile constructor | 94.1 | 91.7 | 100.1 |
| First armed mobile | 89.5 | 95.8 | 109.1 |
| Fourth extractor | 145.4 | 144.0 | 133.5 |
| Fifth extractor | 172.9 | 162.3 | 164.0 |
| First damage dealt | 141.4 | 139.3 | 138.8 |
| Live extractors at 180 / 300 seconds | 5 / 10 | 6 / 12 | 6 / 10 |
| Metal/s at 180 / 300 seconds | 11.86 / 22.34 | 13.86 / 25.59 | 11.02 / 20.02 |

The controller matched the held-out three-minute count and first damage closely. It still produced its first armed unit 13 seconds late and trailed by two extractors and 5.57 metal/s at five minutes. Against the two same-map openings, its first damage came about 24 seconds early and its five-minute income was near the lower example. Only 2/16 mirror seats hit an economic target by three minutes. Opposing lead bots meeting in the centre can synchronize contact. Timing alone cannot validate human-like tactics.

The 24 unpressured Cortex controls reached median six and ten live extractors at three and five minutes. Under the three rushes the corresponding counts were five and seven (23 five-minute observations). Against Armada the first damage dealt by Cortex fell to 105 seconds. Armada itself finished its lab at 59.5 seconds, first Flea at 65.2, first constructor at 94.6 and first damage at 103.5 versus pilot targets 58, 61, 91 and 125. Keep this aggressive profile separate from the stock mirror.

## What the replays support

We reused the [screened 120-duel study](BAR_REPLAY_STUDY.md) with its original historical OpenSkill split. The top decile contributed 45 development and 15 held-out focal players, all distinct. The commander built extractor three in 37/45 and 11/15 games respectively. A mobile constructor built extractor four in 35/45 and 11/15. So the controller keeps the commander available after the opening and sends constructors to expand independently.

Only two high-rated focal seats played Ravaged Remake v1.2. Both were Cortex and both were in development. One started two extractors and an early lab, then a constructor completed extractors three and four at 116 and 142 seconds. We followed the other sequence, three commander extractors, three wind, lab, constructor, three Grunts and another constructor. Its first two Grunts took different routes in the position samples. Both players had five surviving extractors at three minutes, eleven at five and first dealt damage near 163 seconds. The two starts demonstrate different ways to reach similar economies.

The [human quartiles](padl/expansion-targets.csv) use raw frames, linear interpolation and the historical match rating already adjusted for uncertainty. A hit means positive, non-paralyzing opposing damage, including defensive fire. Economic contact covers extractors and mobile constructors. Among the 15 held-out players only three hit those targets by 180 seconds. Eight did so by six minutes. Hit-time summaries condition on an observed event. No contact by the cutoff stays missing. The cross-map comparison is a check on scale, with no independent Ravaged holdout. The earlier study already reported aggregate holdout statistics.

## What the controller does

- On Ravaged, discover deposits within 2,650 engine units of the public start. Build near the inner edge of the first two deposits. Assign available builders to unclaimed sites by squared travel distance plus 0.3 times squared distance from home. Recheck every second, release a site after completion, builder death, an empty order or 55 seconds, and cool down unsuccessful assignments for 15 seconds. Repair abandoned friendly construction. The third mobile constructor adds power before joining expansion. Surviving completed extractors are counted independently of unfinished ones.
- Cortex sends its lead Grunt through the centre. Others patrol the two approaches. In the Cortex mirror only, the second Grunt also probes the outer lane. This tests a route suggested by the position samples. It changes both the opposing queue and the patrol pattern, so the comparison cannot isolate either effect.
- Armada keeps the [pilot Flea sequence](BAR_REPLAY_STUDY.md#four-faction-tests-on-ravaged-remake) as a raid stress test. Its source rating was 20.88. Dust uses two starting extractors, four wind, Motor Pool, wind, solar and wind. Both Dust variants build one Technical, optionally a second, then a Worker. Resume production after the Worker and three live extractors or after 25 seconds waiting for expansion. Follow with Worker, two Scorpions, Worker and further Scorpions. Omitting one Technical saves 120 metal. The old four-Technical script used a different economy and expansion policy.
- Both attacking queues split approaches and target visible constructors or extractors. In the unpressured controls armies stay near home. All production uses normal costs, construction and placement. Routes, reservations and targeting are scripted hypotheses. The controller knows the map and own units. It uses LOS for explicit enemy targeting. No human in this study played Dust.

## Reproduction

Use local Ravaged Remake v1.2 and the [isolated verifier](../scripts/README.md). From the repository root run the following Bash commands. The matrix uses four requested seed values and both orientations, with eight games per condition. Keep runs in separate logs. Check the build before pooling. The original experiment interleaved variants, which can give different wind from a sequential repeat.

```bash
set -e
npm run build:server
npm run test:scripts
mkdir -p .test-sandbox
out=$(mktemp -d .test-sandbox/calibration-XXXXXX)
for seed in 307 509 701 907; do
  for side in forward reverse; do
    for mode in combat peace; do
      for opening in one two flea mirror; do
        args=(--flea --calibrated "--seed=$seed")
        if [[ $side == reverse ]]; then args+=(--reverse); fi
        if [[ $mode == peace ]]; then args+=(--peace); fi
        case $opening in
          one) away=dust; args+=(--one-technical) ;;
          two) away=dust ;;
          flea) away=armada ;;
          mirror) away=cortex; if [[ $mode == peace ]]; then continue; fi ;;
        esac
        node scripts/verify-factions.mjs --normal-campaign cortex "$away" "${args[@]}" \
          > "$out/${opening}_${seed}_${side}_${mode}.log" 2>&1
      done
    done
  done
done
node scripts/simulation/calibration.mjs "$out"/*.log > "$out/results.csv"
```

With the original private study evidence, regenerate the aggregate targets using
`node scripts/simulation/expansion-targets.mjs .test-sandbox/study/PADL.jsonl.gz`.
Only aggregate replay statistics and synthetic trial measurements are tracked.
