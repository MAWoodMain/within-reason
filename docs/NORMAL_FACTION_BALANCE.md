# Standard faction balance plan

Goal: Dust Column and The Order of the Last Toll should have viable openings and counters against Armada, Cortex and Legion without erasing their different strengths. Keep stock definitions untouched. Use the two private packs, Tier Start off, no shared unlocks, no commander modifiers and normal resources for match tests. Use local isolated Recoil profiles only. No deployment or player data is required.

## Iteration protocol

1. Freeze the base revision and record game and engine versions. Check both factions' actual build paths, costs, energy use and production timestamps. Play mirrored games with legal orders, swapping map ends. Include stock pairs. Separate engine wins, time limits, controller stalls and setup failures. A spawn, boosted economy or smoke test is never a win.
2. Screen all ten unordered pairs in Recoil. Use the same 16 existing near-equal-metal formations, from scouts and stun support through advanced armor, at short and long range in both directions. Vary spacing and engagement distance with the seed. Keep combat energy available to isolate weapons. Reject missing contact, interference and incomplete runs. Score surviving metal weighted by remaining health as a fraction of each army's cost. Inspect actual budgets, especially where unit counts round unevenly. Compare to stock vs stock under identical rules.
3. Run at least 100,000 fast model games per pass using measured encounters. Vary economy, distance, army mix and timing. Compare paired seeds, stock controls and sensitivity to assumptions. These reuse a small number of engine observations. Do not interpret precision from resampling as confidence in player win rates. Check naval, air, production and ballistics separately in Recoil.
4. Investigate formations whose mean survival margin exceeds 25 percentage points in magnitude against at least two stock factions. Compare direction, range and composition. Prioritize repeated problems corroborated by a second test. Review armor, hits, build time and intended counters before tuning. Treat isolated specialist losses, script failures and unequal spending as diagnostics. Do not target parity in every duel.
5. Change a narrow set of custom stats at a time. Prefer private definitions. Check shared uses, descriptions and progression if touching standalone content. Repeat the same matrix and model, compare the affected formations with baseline and check adjacent roles. Reject regressions or overshoots, then repeat with a smaller adjustment. Reserve fresh seeds for confirmation. Report residual weaknesses and uncertainty.
6. Stop when corroborated outliers have improved without a new broad advantage, or further edits lack reliable evidence. Record unresolved scenarios for additional independent games. Run build, typecheck, unit validation, automated tests and affected engine checks. Keep raw engine profiles and logs in the ignored sandbox. Publish the plan, commands, counts, results, decisions and limitations.

## Generalization

The metal plate removes terrain and resource placement differences. Before claiming competitive parity, repeat normal-cost games on open, choke and sparse-metal maps, test teams and human micro, check reclaim and transitions, and review air and water opportunities on mixed maps. Keep Quick Start discount and placement regressions separate from default openings. Stock bots do not know custom build trees. No scripted or resampled result alone establishes a ladder win rate.

## Reproduce a pass

Start from a clean build with local Recoil, BAR and Full Metal Plate 1.7 available. Run the engines serially. One arena seed runs 640 combat trials in a single isolated game. Save each revision in its own directory. Do not mix balance versions in one model input.

```sh
npm run build
node scripts/simulate-normal.test.mjs
out=.test-sandbox/pass-1
mkdir -p "$out"
for seed in 4 7; do
  node scripts/verify-factions.mjs --normal-arena --seed=$seed > "$out/arena-$seed.log" || exit 1
done
node scripts/simulate-normal.mjs --games=1000000 --seed=42 "$out"/arena-*.log > "$out/model.json"
node scripts/normal-campaign.mjs --seed=101 > "$out/standard.jsonl"
node scripts/normal-campaign.mjs --home=dust --away=cortex --flank > "$out/flank.jsonl"
```

The campaign driver plays each selected pair twice. Filter with `--home` or `--away` using the lowercase names dust, order, armada, cortex and legion. The away team is always a stock army. For a single launch use `node scripts/verify-factions.mjs --normal-campaign dust cortex --reverse --seed=101`. The regular plan queues a scout then tanks, starting 4,096 elmos apart and sending waves from 150 seconds at 90-second intervals. With `--late` the separation doubles, the opening economy expands and the first wave leaves at 300 seconds. With `--flank` both sides skip the scout and approach by opposing routes. Both focus the commander when visible. NullAI leaves control to the test script. Recoil determines the winner under commander death rules. A game still live after 900 seconds is a timeout. End-of-game destruction can inflate the defeated side's unit losses.

Use `--comet` for Comet Catcher Remake 1.8. Both commanders use the five nearest legal metal spots and six solar generators from rotational starts, 6,112 elmos apart on the x-axis. On this map `--late` changes the first attack time only.

### What the fast simulator measures

The [arena formations](../scripts/verify-votive-matchups.lua) specify whole units. One model game samples a series of these fights. Each pairing gets the same random schedules. Mirrored games reverse the direction and income shocks. The four plans are light troops only, mobile or mixed groups, progression from light through mobile to advanced, and advanced to heavy. Progression changes phase every three waves. These are matched formation classes, so this model does not discover asymmetric build orders.

Each wave builds for 50–80 seconds. Income produces one mean formation budget per 65 seconds scaled by 0.8 or 1.2, with independent ±30% fluctuations. Spending caps at 1.2 budgets. Unspent metal carries forward. Each side commits its production plus returning survivors. The smaller number of affordable formation copies sets the scale for both sides' measured losses. Unmatched metal survives. Net remaining metal divided by mean formation cost damages the opposing base, which starts with 1.5 points. Either 25% or 65% of surviving value returns. Each wave also consumes 15 or 45 seconds of travel and the measured fight duration. At 20 minutes remaining games score half a point each.

These assumptions deliberately vary income and reinforcement pressure. They omit construction order, unit pathing between encounters, repair, reclaim and scouting decisions. Use the model to identify sensitivity to repeated exchanges. Check the actual production and commander outcomes before drawing gameplay conclusions. Report raw margins alongside scores. More resamples reduce Monte Carlo noise without adding independent Recoil observations.

## December 2026 test record

Baseline game definitions were from `4d2d2e5`. The test harness was added in `ab1bc75`. All runs used Recoil 2026.09.03 and BAR test-32317-cc6cdd6. Start with the harness revision to reproduce the baseline. Each score below is from a separate simulation of the specified build. Counts exclude stopped runs, client duplicates and repeated analyses of the same seeds.

### Diagnosing the openings

At five minutes, the normal opening test gave Dust 2,340 metal in vehicles, the Order 2,244, Armada 2,281, Cortex 2,141 and Legion 2,123. Dust's first tank took about 123 seconds, slower than stock's 103–119 seconds. In the mirrored minute 2–5 snapshots Dust lost all 24 fights against stock. This agreed with the Scorpion losing both nearest-target and focus-fire duels against Raiders by about a third of starting health. The ballistics check recorded 58/58 direct hits against a stationary Scorpion at 310 range. Its moving-target accuracy is a strength, so restoring the previous raised hitbox or matching the strongest frontal candidate would be risky.

A six-way Scorpion sweep replayed minute 3–5 vehicles against all three stock armies from both sides. Margins below are health-weighted surviving metal percentages for Dust minus the opponent. Each row contains 18 fights.

| Health | Damage | Wins | Timeouts | Mean margin in points |
| ---: | ---: | ---: | ---: | ---: |
| 1,210 | 102 | 0 | 0 | −34.6 |
| 1,320 | 110 | 6 | 0 | −11.5 |
| 1,350 | 115 | 7 | 1 | −7.6 |
| 1,400 | 120 | 11 | 0 | +4.0 |
| 1,450 | 125 | 11 | 1 | +8.7 |
| 1,500 | 130 | 14 | 0 | +23.3 |

The 1,400/120 candidate was closest overall. Its individual means were −3.7 against Armada, +31.5 against Cortex and −15.8 against Legion. We kept the same metal, energy and build work. The 1,500/130 variant overcorrected. Separately, Angry Mobs lost the brawler formation against all three stock factions by 30–48 points. Test more health and enough reach to fire before the group is picked apart. Hold Rebels steady. Four Rebels already beat equivalent scout spending while ten struggled against line infantry.

The Order's Cantor sweep compared 48 with 45 damage per shot at 48, 64 and 80 elmos of spacing, two ranges and both directions, using seed 311. Of 384 fights per version, 180 put Cantor formations against stock. Their average margin fell from +16.9 to +10.0 points and wins from 128 to 116. The Husher combination fell from +24.7 to +5.9, but the three-Cantor line already struggled and slipped from −9.7 to −18.5. Nine Cantors still beat most opposing brawlers. A stronger general reduction risks making smaller groups unviable. Unchanged stock-facing formations shifted by 2.6 points between runs, a reminder that changing one fight can change later random draws in the same game.

### Air and naval checks

Separate tests completed 36 fighter engagements, 44 interceptor sorties, 32 fleet battles and four bombing lanes. The Order's Seraph averaged +8.2 against Hawk, +0.4 against Vamp, +15.6 against Ajax, −1.2 against Venator and +25.1 against Dust Needle in the interceptor test. Check Needle directly against stock before changing it. On Supreme Isthmus v2.1 the Order's advanced fleet averaged −17.0 against Armada, +1.1 against Cortex and +37.1 against Legion. Its Legion margin was concentrated at the wider gap. The coast test reproduced the vulnerability of unsupported Dust bombers to dedicated anti-air. These results do not support a general air or naval change.
