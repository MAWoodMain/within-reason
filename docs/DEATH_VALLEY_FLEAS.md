# Death Valley Flea openings and Dust Column

The [Strategy library](STRATEGY_LIBRARY.md) has four manually reviewed entries on Death Valley v1.0.1. Search for the titles below. All four link to the corresponding seats. They describe the first six minutes of two public ranked duels on BAR test-32018-ad135b9. The same pair played on consecutive days with sides reversed geographically. Neither game has a study split. Keep both together in development and exclude them from future independent validation.

## Three extractors into two Fleas and two construction bots

The Armada player completed two extractors, wind, a third extractor, two more wind turbines and a bot lab. The lab finished at 66–67 seconds. Each lab produced two Fleas by 79 seconds, then two construction bots by 129 seconds. Each bot finished a separate extractor between 167.8 and 173.8 seconds. Both games show five extractors alive at three minutes and seven at four. Completion times are calibration targets. They cannot establish when orders were issued.

## Opposite flanks into a rear economy raid

From the south, Armada (47.4) sent the first Flea east and the second west against Cortex (48.0). At 120 seconds their sampled x positions differed by 4,133 engine units. They converged on the northern base. Cortex first had LOS on them at 137.1 and 138.6 seconds. The second Flea first damaged an extractor at 138.3 seconds and destroyed it at 146.4, then destroyed a wind turbine at 157.1. The other Flea damaged a different extractor and died to the commander. One Grunt killed the next three Fleas by 166 seconds. Cortex had three extractors alive at 180 seconds and ten by 360.

## Shared centre approach into separated Flea probes

From the north, Armada (47.0) issued both Fleas move orders through the same central point against Cortex (48.5). At 90 seconds their sampled positions were roughly 152 units apart. They separated, one taking the west edge and one doubling back through the middle toward the east. A Grunt and the commander killed them at about 150 and 188 seconds. Neither recorded damage. The first Pawn finished at 129 seconds, before either loss. There is no evidence here that losing the Fleas caused the Pawn transition.

## Two-extractor bot lab into a forward Grunt screen

In the shared approach game Cortex completed two extractors, four wind turbines and the lab at 59.7 seconds. A construction bot at 78 seconds and Grunts at 87 and 97 preceded the third extractor at 103. Cortex saw the first Flea at 103.8 seconds. The first Grunt covered the centre while the second moved back along the western side and intercepted that Flea. Five extractors survived at three minutes. This is a candidate defence. The earlier lab, different force positions and reversed starts confound the route comparison. LOS does not establish human attention.

## Tests on the original map

The [Death Valley trials](DEATH_VALLEY_TRIALS.md) follow up all four questions below with mirrored Recoil games. The earlier transfer experiment used Ravaged.

## Transfer to Dust Column

A Technical is a more expensive wheeled substitute. The [existing Ravaged harness](EXPANSION_ROUTES.md) tests the approach to contact. It does not reproduce Death Valley terrain, human micro or either complete build order. The two-Technical Dust queue, persistent Worker expansion, Cortex controller, legal construction, LOS targeting and final objectives stay fixed. The two vehicles leave separately. Sharing a waypoint does not require waiting for each other.

A preliminary exact-centre waypoint at (2560,2560) registered zero visits from eight Technicals in four runs. That establishes a failed route check, without identifying its cause. Exclude those runs and their four controls. In the final comparison both vehicles use (2960,2960) for the shared approach. Standard sends the second to (2160,2160) instead. Outer uses the terrain-adjusted wide pair. A visit requires a sample within 300 units. The standard versus shared comparison isolates the second waypoint. Outer also changes travel distance and terrain.

### Paired tests on Ravaged Remake v1.2

[Both seats in all 12 runs](padl/death-valley-transfer.csv) use Recoil 2026.09.03 and BAR test-32317-cc6cdd6. Four games per row cover seeds 307 and 509 and both starts. All 24 Technicals visited their assigned waypoint. A Technical delivered first economic damage in every game, hitting a constructor eight times and an extractor four times. Loss columns are totals across four games through 180 seconds and include damage by follow-up units.

| Approach | Median first economic damage (s) | Cortex constructors lost | Cortex extractors lost | Dust Workers lost | Dust army metal lost |
|---|---:|---:|---:|---:|---:|
| Shared inner | 128.95 | 6 | 2 | 0 | 360 |
| Standard split | 128.15 | 5 | 2 | 0 | 600 |
| Outer split | 143.85 | 6 | 0 | 2 | 600 |

The shared approach differed from standard by at most 3.2 seconds in each pair. Outer arrived 12.2–19.2 seconds later than standard in every pair. The shared approach saved 120 army metal in two pairs and tied in two. One shared game ended before five minutes. Leave later snapshots missing. Sampled wind varied slightly even with matching seeds. These results do not establish a universally better route or justify a balance change.

### Using the observations

- **Execution tested.** Keep the standard split as a baseline and use the shared crossing to probe early force preservation. Use the outer split to stress exposure of Dust Workers. A hit by a later Scorpion would not demonstrate Technical delivery.
- **Resistance question.** Give stock Armada the observed two-Flea, two-constructor queue against Dust and a stock control. Compare the rear raid with a shared approach and a hold. Measure first sight, time until economic damage, losses and income recovery. Verify both routes on the actual map before attributing a defended raid to faction strength.
- **Adaptation question.** Compare a fixed route with redirection of the second scout after a visible interception. Log prior orders, new orders and contacts. Include runs without a cue and charge real production costs. The human data do not establish a deliberate reaction.
- **Counterplay question.** Compare a forward light-unit screen with a home guard at matched cost. Check both approaches and both starts on unseen seeds. The two-extractor Cortex opening also costs early income, so measure it separately from the patrol policy.

### Reproduce the route transfer

Use a local BAR data directory with Ravaged installed. Keep the output directory private. The old six-condition route pairing script expects a different matrix.

```bash
set -e
npm run build:server
npm run test:scripts
mkdir -p .test-sandbox
out=$(mktemp -d .test-sandbox/flea-transfer-XXXXXX)
for seed in 307 509; do
  for side in forward reverse; do
    for route in outer shared-centre standard; do
      flags=(--normal-campaign cortex dust --flea --calibrated --routes "--seed=$seed")
      if [[ $route != standard ]]; then flags+=("--$route"); fi
      if [[ $side == reverse ]]; then flags+=(--reverse); fi
      node scripts/verify-factions.mjs "${flags[@]}" > "$out/${seed}_${side}_${route}.log" 2>&1
    done
  done
done
node scripts/simulation/calibration.mjs "$out"/*.log > "$out/results.csv"
```
