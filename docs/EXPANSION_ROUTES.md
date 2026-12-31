# Dust Column expansion and attack routes

**Use one Technical as the economy-first test and keep two as the constructor-pressure test.** The previous five-minute deficit for one Technical disappeared with persistent expansion. Changing the attack route moved economic contact by about 20–24 seconds, much more than changing the queue. Keep the route in each strategy profile and leave faction balance unchanged.

## Measured results

We ran 48 evaluation games on Ravaged Remake v1.2 with Recoil 2026.09.03 and BAR test-32317-cc6cdd6. Each condition covers four seed settings and both starting positions. Eight development games on seed 101 were excluded. [Measurements](padl/routes.csv) cover both seats. [Paired differences](padl/route-pairs.csv) subtract right from left within a seed and orientation, then report the median and sign counts. Group medians below can differ from the median of differences.

| Dust approach | Technicals | First economic hit (s) | Live extractors at 3 / 5 min | Metal/s at 5 min | Cortex constructors lost by 3 min, total | Dust wins before 6 min |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Hold | 1 | — | 8 / 14 | 27.27 | 0 | — |
| Hold | 2 | — | 7 / 13 | 25.44 | 0 | — |
| Standard | 1 | 123.2 | 8 / 14 | 27.24 | 4 | 4/8 |
| Standard | 2 | 122.6 | 7.5 / 14 | 27.27 | 8 | 6/8 |
| Outer | 1 | 148.0 | 7 / 13 | 25.49 | 7 | 8/8 |
| Outer | 2 | 150.0 | 7 / 13.5 | 25.49 | 15 | 5/8 |

**Expansion.** Compared with the [original measurements](padl/calibration.csv), one Technical on the standard attack gained a paired median three surviving extractors and 5.36 metal/s at five minutes. Repeat site claims fell by five. All seven comparable games improved on both economic measures. The eighth original game ended before five minutes. Without pressure the same queue gained four extractors and 5.36 metal/s across eight pairs, with zero repeat claims in all eight new runs. Standard two-Technical attacks gained one extractor and 1.80 metal/s. Both controllers changed, so combat results include the stronger Cortex expansion. Across both teams and all new games through five minutes we logged 17 stalled orders, 27 empty orders and two attempts to resume unfinished construction. A repeat claim may also replace a loss.

**Queues.** One Technical advanced the first Worker by a median 13.85 seconds in each condition. On the standard approach it advanced the first Scorpion by 5.8 seconds and the fifth extractor by 17.1 seconds. In both attack conditions the paired median difference at five minutes was zero for live extractors and income. Two Technicals inflicted more early constructor losses on each approach. The second unit costs 120 metal. Standard Dust combat losses through three minutes totalled 960 metal with one and 1,440 with two.

**Routes.** All 48 attacking Technicals reached their assigned waypoint radius. All 32 attacks damaged an enemy constructor or extractor by three minutes. Taking the outer route delayed economic contact in every pair, by a median 19.6 seconds for one Technical and 23.95 seconds for two. Outer attacks cost Dust five Workers across 16 games by three minutes, versus zero on the standard route. The single-Technical outer attack also lost less army metal through five minutes than its standard counterpart (2,255 versus 3,365 in total). These tradeoffs make both routes worth testing. The six-minute result alone would hide the early exposure.

**Limits.** Every game reached five minutes. Recoil reported Dust as winner in 23 games before the six-minute cutoff. The remaining nine attacks were unresolved and the 16 hold controls were unpressured. Blank winner fields and missing later snapshots are censored. This is one scripted opponent on one map, with repeated timings and a finite set of nearby deposits. The largest paired difference in mean wind over the first 90 seconds between Dust queues was 0.63. These results do not estimate human win rates or identify which individual controller change caused the gains. Verify the outer opening against opponents that patrol or fortify those corridors before drawing a balance conclusion.

## What changed

The [previous test](OPENING_CALIBRATION.md) used the nearest available deposit with a home-distance penalty. A fixed 55-second deadline could interrupt a long journey or an active build. The new [controller](../scripts/verify-flea.lua) runs only with `--calibrated --routes`. All previous commands still use their original strategies.

- **Expansion.** On Ravaged Remake v1.2, orient both axes relative to the start. Share deposits within 850 engine units, then prioritize three corridors within 2,650 units. The commander works across the map (relative z above −600). Of the remaining sites, the first Worker follows the edge and the second takes the middle (relative x above 500). Choose the closest available site within a corridor, giving unfinished friendly extractors a 500-unit preference. A builder takes another corridor when its own has no available site, then stays on that route. The third Worker can join after building power. Both sides use this logic.
- **Recovery.** Check once per simulation second. A gain of more than 24 units toward the closest approach or any increase in construction progress refreshes the assignment. Release a dropped order immediately. Stop an active order after 22 seconds without progress. Back off a failed site for 6, 12, 24, 48, then 60 seconds. Completion resets the penalty. A destroyed builder gives up its reservation. The next builder can repair the unfinished extractor. These are test parameters. A long terrain detour or resource shortage can still trigger a retry.
- **Attack.** The standard Technicals pass through (2960,2960) and, for the second vehicle, (2160,2160). The outer trial moves those waypoints toward (3920,3920) and (1200,1200). For each, inspect 25 candidates within ±128 on each axis. Minimize the largest height step to four neighbours 64 units away plus distance from the intended waypoint divided by 32. Recoil handles pathfinding. A visit requires an own-position sample within 300 units. Routes keep the same world-side order when spawns swap. Later Scorpions, final objectives and LOS targeting are unchanged.
- **Controls.** The one- and two-Technical queues, costs, production reserve and building placements are unchanged. All trials use the same Cortex opponent policy and normal resources. In hold trials both armies stay home. The standard versus outer comparison varies the waypoint policy. It cannot separate the effect of the wider approach from the local terrain adjustment. Neither test reads hidden enemy positions.

## Should strategy include terrain and routes?

Yes. Store the map revision, spawn orientation, traversable corridors by movement class, resource clusters, waypoints and alternative paths alongside the build order. Compare ordered and realized movement, travel time, visible threats, economic contact and losses. A vehicle route may fail for a different movement class, and hills or chokepoints can change whether a force arrives together. Only the Ravaged ground corridors and local height heuristic are implemented here. Slope limits, line of fire, choke capacity and threat-dependent rerouting remain unmeasured.

We checked [PADL](padl/README.md#map-specific-strategy-evidence) positions from all 18 focal players on this map. Over the first three minutes, both high-rated players sent an armed mobile across the inner part of the midline. One also crossed on the outside. Of the other 16 players, six had only inner crossings, two used both, and eight had no qualifying crossing observed. The sample supports testing multiple routes. It is too small to rank them by skill.

The offline rule estimates the first outbound crossing of x = z from consecutive five-second positions of each completed armed mobile built after game start. It linearly interpolates the crossing and calls it inner within 880 units of 2560 on the x axis, halfway between the trial waypoint offsets. The threshold is a scenario convention. A missed sample, death, turn between samples or an early fight on home territory can prevent detection. The simulation's waypoint visits use a different measure. Neither measurement proves a player intended a raid.

## Reproduction

From the worktree root with BAR assets and Ravaged installed, run in Bash. The original batch ran the six conditions for each seed and orientation concurrently in isolated profiles. Sequential repeats can differ with wind. Keep engine logs private.

```bash
set -e
npm run build:server
npm run test:scripts
mkdir -p .test-sandbox
out=$(mktemp -d .test-sandbox/routes-XXXXXX)
for seed in 307 509 701 907; do
  for start in forward reverse; do
    for approach in hold standard outer; do
      for queue in one two; do
        flags=(--normal-campaign cortex dust --flea --calibrated --routes "--seed=$seed")
        if [[ $start == reverse ]]; then flags+=(--reverse); fi
        if [[ $queue == one ]]; then flags+=(--one-technical); fi
        if [[ $approach == hold ]]; then flags+=(--peace); fi
        if [[ $approach == outer ]]; then flags+=(--outer); fi
        node scripts/verify-factions.mjs "${flags[@]}" \
          > "$out/${seed}_${start}_${approach}_${queue}.log" 2>&1
      done
    done
  done
done
node scripts/simulation/calibration.mjs "$out"/*.log > "$out/routes.csv"
node scripts/simulation/route-pairs.mjs "$out"/*.log > "$out/route-pairs.csv"
```

With the original private PADL stream, reproduce the human counts with
`node scripts/simulation/ravaged-routes.mjs .test-sandbox/study/PADL.jsonl.gz`.
