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

### What the fast simulator measures

The [arena formations](../scripts/verify-votive-matchups.lua) specify whole units. One model game samples a series of these fights. Each pairing gets the same random schedules. Mirrored games reverse the direction and income shocks. The four plans are light troops only, mobile or mixed groups, progression from light through mobile to advanced, and advanced to heavy. Progression changes phase every three waves. These are matched formation classes, so this model does not discover asymmetric build orders.

Each wave builds for 50–80 seconds. Income produces one mean formation budget per 65 seconds scaled by 0.8 or 1.2, with independent ±30% fluctuations. Spending caps at 1.2 budgets. Unspent metal carries forward. Each side commits its production plus returning survivors. The smaller number of affordable formation copies sets the scale for both sides' measured losses. Unmatched metal survives. Net remaining metal divided by mean formation cost damages the opposing base, which starts with 1.5 points. Either 25% or 65% of surviving value returns. Each wave also consumes 15 or 45 seconds of travel and the measured fight duration. At 20 minutes remaining games score half a point each.

These assumptions deliberately vary income and reinforcement pressure. They omit construction order, unit pathing between encounters, repair, reclaim and scouting decisions. Use the model to identify sensitivity to repeated exchanges. Check the actual production and commander outcomes before drawing gameplay conclusions. Report raw margins alongside scores. More resamples reduce Monte Carlo noise without adding independent Recoil observations.
