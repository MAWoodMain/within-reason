# Standard faction balance plan

See the [120-duel study](BAR_REPLAY_STUDY.md) for replay-derived opponent profiles and the [initial plan](BAR_REPLAY_PLAN.md) for sampling goals. See [opening calibration](OPENING_CALIBRATION.md) for the sustained expansion and paired Technical trials, followed by [persistent expansion and terrain-aware attacks](EXPANSION_ROUTES.md).

For the five matchups added by The Pelagic Assembly, see the [Pelagic ground trials](PELAGIC_BALANCE.md).

Dust Column and The Order of the Last Toll should have viable openings and counters against Armada, Cortex and Legion without erasing their different strengths. Keep stock definitions untouched. Use the two private packs, Tier Start off, no shared unlocks, no commander modifiers and normal resources for match tests. Use local isolated Recoil profiles only. No deployment or player data is required.

The Union of Independent Appliances has a separate [arena and simulation report](UNION_ARENA.md), [air, land and sea tests](UNION_SPECIAL.md) and [commander games](UNION_CAMPAIGN.md) against all six opponents. The [Union and Pelagic comparison](UNION_ARENA.md#pelagic-assembly) uses both factions together.

## Outcome

The opening revision helps Dust Column contest the first few minutes and reduces the Order's advantage with massed Cantors. The final revision also gives Iron Caravans a smaller boost than the first heavy test. Stock armies, income and costs are unchanged. Scorpions and Angry Mobs use the same definitions when shared as standalone Standard units.

**Full-game parity remains unproven.** Dust still struggles in frontal advanced battles. The Order's direct vehicle opening beat every stock opponent on Full Metal Plate. Read the [commander games](#direct-commander-games) separately from the [model results](#repeated-ground-pushes). We completed 54 scripted Recoil games, counting timeouts separately from wins. There were 3,840 measured all-pairs engagements across six complete matrices, plus focused checks. The six million model games reuse those measurements, including a baseline subset. They are not six million independent engine games.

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

The campaign driver plays each selected pair twice. Filter with `--home` or `--away` using the lowercase names dust, order, armada, cortex and legion. These comparisons use a stock away team. For [The Pelagic Assembly’s campaign](PELAGIC_CAMPAIGN.md), use `--home=pelagic` to face all five opponents, or add `--away=dust` or another name to test one opponent. For a single launch use `node scripts/verify-factions.mjs --normal-campaign dust cortex --reverse --seed=101`. The regular plan queues a scout then tanks, starting 4,096 elmos apart and sending waves from 150 seconds at 90-second intervals. With `--late` the separation doubles, the opening economy expands and the first wave leaves at 300 seconds. With `--flank` both sides skip the scout and approach by opposing routes. Both focus the commander when visible. NullAI leaves control to the test script. Recoil determines the winner under commander death rules. A game still live after 900 seconds is a timeout. End-of-game destruction can inflate the defeated side's unit losses.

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

The 1,400/120 candidate was closest overall. Its individual means were −3.7 against Armada, +31.5 against Cortex and −15.8 against Legion. We kept the same metal, energy and build work. The 1,500/130 variant overcorrected. Separately, Angry Mobs lost the brawler formation against all three stock factions by 30–48 points. We increased Angry Mob health from 1,380 to 1,500 and range from 215 to 260 so they could fire sooner. We left Rebels unchanged. Four Rebels already beat equivalent scout spending while ten struggled against line infantry.

The Order's Cantor sweep compared 48 with 45 damage per shot at 48, 64 and 80 elmos of spacing, two ranges and both directions, using seed 311. Of 384 fights per version, 180 put Cantor formations against stock. Their average margin fell from +16.9 to +10.0 points and wins from 128 to 116. The Husher combination fell from +24.7 to +5.9, but the three-Cantor line already struggled and slipped from −9.7 to −18.5. Nine Cantors still beat most opposing brawlers. A stronger general reduction risks making smaller groups unviable. Unchanged stock-facing formations shifted by 2.6 points between runs, a reminder that changing one fight can change later random draws in the same game.

### Air and naval checks

Separate tests completed 36 fighter engagements, 44 interceptor sorties, 32 fleet battles and four bombing lanes. The Order's Seraph averaged +8.2 against Hawk, +0.4 against Vamp, +15.6 against Ajax, −1.2 against Venator and +25.1 against Dust Needle in the interceptor test. Check Needle directly against stock before changing it. On Supreme Isthmus v2.1 the Order's advanced fleet averaged −17.0 against Armada, +1.1 against Cortex and +37.1 against Legion. Its Legion margin was concentrated at the wider gap. The coast test reproduced the vulnerability of unsupported Dust bombers to dedicated anti-air. These results do not support a general air or naval change.

### Direct commander games

Full Metal Plate 1.7, seed 101. Times in seconds give the end of each game, first from the west then the east. The 900-second limit is censored. The revised pack is `e2d7277`. Vehicle-only games exercise the Scorpion change. They cannot establish whether the Cantor or Angry Mob is balanced.

| Dust opponent | Original from west / east | Revised from west / east |
| --- | --- | --- |
| Armada | Loss 541.1 / loss 601.5 | Timeout / loss 892.1 |
| Cortex | Loss 707.4 / loss 697.3 | Win 421.9 / timeout |
| Legion | Loss 511.8 / loss 503.4 | Timeout / loss 758.7 |

These six pairwise comparisons show a longer defense against Armada and Legion and a winning opening against Cortex. Only one of six revised games ended in a Dust win. Keep investigating the early production delay and how the fast vehicles approach a defended commander. Games can end with surviving forces destroyed as part of team cleanup, so we did not infer a winner from the number of surviving units.

In the separate tank-first flanking test, Dust originally lost from both directions at 263.7 and 261.7 seconds. The revised force won from the west at 252.9 and lost from the east at 259.6 seconds. It had completed 11 tanks in both games. Cortex had completed six from one start and seven from the other. A single production cycle can change a result.

On Comet Catcher Remake 1.8, Cortex defeated Dust in 524.3 and 551.6 seconds before tuning and 848.7 and 774.5 seconds afterward. Average survival rose by 273.65 seconds. Both original Order games against Cortex reached 900 seconds with combat. All twelve sides earned 13.5 metal per second at the four-minute sample. Dust had spent 1,230 metal on seven vehicles, the Order 1,264 on six and Cortex 1,201 on six. Income parity alone did not prevent losses.

### Stock controls and Order tank rushes

All six stock controls used the same Full Metal Plate opening and swapped map ends. Armada against Cortex timed out once and Armada won the reverse game at 534.3 seconds. Armada beat Legion at 398.2 and 388.6 seconds. Cortex beat Legion at 364.3 and 359.7. This script favors some armies even among stock factions. One opening cannot represent every role or optimal strategy.

The Order swept all six tank rushes. Its wins against Armada took 421.7 and 420.4 seconds, Cortex 413.5 and 399.1, and Legion 331.6 and 336.4. The Cantor change has no effect on this route. We tried two isolated Pilgrim alternatives, increasing build work from 3,950 to 4,250 or reducing health from 2,070 to 1,960. All other settings stayed at the final ground revision. Each alternative faced all three stock opponents twice on Full Metal Plate and Cortex twice on Comet Catcher.

Both Pilgrim alternatives won six of six on Full Metal Plate. Slower production led to a timeout and a win at 813.6 seconds on Comet. Lower health led to a win at 884.2 and a timeout. Neither change reliably addressed the sweep, and isolated same-cost armor fights were much closer. We kept the original Pilgrim. The scripts focus visible commanders without retreat, repairs or defensive commander abilities. Test other counters before generalizing from this rush.

Finally we tested the retained settings against Cortex with `--late --seed=203` on Full Metal Plate. Both Dust and the Order reached the time limit from both ends. This changes the starts, economy, timing and seed together, so it cannot identify which factor mattered. Across all 54 scripted games, 20 were baseline games on Full Metal Plate, six compared the original and revised armies on Comet, eight retested Dust on Full Metal Plate, 16 tested the Pilgrim alternatives and four used later attacks.

### Advanced units

The instrumented Rocket Buggy trial used five Marauders and four Buggies against four Reapers and two artillery vehicles. The four baseline lanes averaged 74.2 rockets fired, 69.2 damage events, 3,793 damage and zero friendly damage. Turning faster, launching faster or ignoring friendlies did little. The baseline 1,120-elmo starts yielded only 24 shots per lane compared with 124.5 at 320. A vehicle that outruns its own screen is a poor proxy for a player kiting from safety. A second 24-fight sweep tested extra vision and durability or faster reloads. The best variant in that narrow test saw 510 elmos and reloaded in 5.2 seconds. Its margin was −33.7 versus −43.4 for the concurrent control.

For the Iron Caravan, 72 fights per version covered three opponents, two distances, mirrored starts, normal and perfect spotting, and three heavy formations. The candidate had 37,000 health, 1,085 broadside damage and an autocannon with 425 range and 82 damage. Commander damage on the broadside stayed at 655. Across the 48 fights per version that included Caravans, the mean moved from −18.5 to +0.6 points. The average absolute margin fell from 42.1 to 37.0. Against Cortex and Legion deficits narrowed from −37.0 and −54.0 to −18.0 and −30.7. Against Armada a +35.5 lead widened to +50.5. The other 24 fights per version placed unsupported Kilns against mobile units. Neither version had a positive result there. Keep Kilns behind a screen and test them against static targets before increasing siege damage.

We dropped the Buggy changes. In a fresh all-pairs trial, the two mixed formations with Buggies still trailed by 70.8 and 68.6 points. The wider spotting and faster reload did not reliably fix the losses. Buffing the weapon until it wins an unsupported charge could make it oppressive with active control. The Marauder-only control still beat the Cortex armor and artillery column at both ranges.

We reduced the Caravan adjustment to 35,500 health, 1,050 broadside damage and a 405-range, 80-damage autocannon. In the final 24-lane mixed check against Cortex, the Caravan pair's margins at 320 and 1,120 moved from −8.1 and −28.2 to +2.8 and −14.4. The mixed heavy group still lost by 39.6 and 45.0 points. In the 14 mirrored duels, Kargs still defeated the Caravans with 51–55% health remaining. Raiders defeated the new Scorpions with only 7.5% remaining, down from about 35%. In the same mixed check at T1, Scorpions moved from −42.7 and −39.7 to +7.8 and +7.0 against the same Cortex force. The Scorpion and RPG Trooper mix moved from −39.6 and −29.1 to +2.1 and +5.0.

### Repeated ground pushes

Each pass used one million model games split evenly over ten pairs, with random schedule seed 42 and four equally represented plans. The pooled baseline used arena seeds 4 and 7. We also ran seed 4 alone for a like-for-like opening comparison. The opening revision used seed 4. The larger Caravan and Buggy experiment used seed 12. The final ground revision (`a94c442`) repeats seed 4 and uses seed 15 for a fresh spacing. The model reuses observations and random schedules. Sample size for a single formation against one opponent at one seed is four Recoil fights. Read changes of a few points cautiously.

The original harness caught interference between long-range heavy formations in two later attempts. We discarded both runs in full and isolated the heavy formations in separate waves from revision `1204bbc` onward. The change also affects the sequence of random draws. The opening and experimental passes used those separated waves. Stopped runs during memory pressure did not enter the results. Run serially to avoid exhausting memory.

The table averages each faction against Armada, Cortex and Legion with equal weight. **Margin** is the observed Recoil difference in surviving metal adjusted for health, in percentage points. **Score** is the percentage of modeled games won plus half the percentage that timed out. The following four columns split the score by plan. **Limit** gives the percentage of model games that timed out. Positive margins favor the custom army. A score of 50 gives both armies equal credit.

| Pass | Arena seed | Army | Margin | Score | Rush | Mobile | Tech | Late | Limit |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Original pooled | 4, 7 | Dust | -31.8 | 9.6 | 25.8 | 3.3 | 8.2 | 0.9 | 1.1 |
| Original pooled | 4, 7 | Order | +10.8 | 74.2 | 92.6 | 82.6 | 81.1 | 40.5 | 8.9 |
| Original | 4 | Dust | -31.3 | 10.5 | 29.6 | 2.9 | 8.7 | 0.9 | 1.4 |
| Original | 4 | Order | +10.9 | 74.4 | 92.2 | 80.6 | 80.2 | 44.6 | 9.2 |
| Opening | 4 | Dust | -21.5 | 26.9 | 60.7 | 23.8 | 22.2 | 0.8 | 4.9 |
| Opening | 4 | Order | +7.9 | 68.1 | 78.9 | 77.9 | 70.8 | 44.8 | 11.0 |
| Experimental | 12 | Dust | -23.8 | 15.5 | 34.0 | 14.8 | 11.9 | 1.3 | 4.4 |
| Experimental | 12 | Order | +5.6 | 67.2 | 87.3 | 68.5 | 74.0 | 39.1 | 10.8 |
| Final | 4 | Dust | -20.9 | 24.8 | 54.5 | 23.6 | 19.9 | 1.1 | 5.7 |
| Final | 4 | Order | +7.5 | 67.1 | 80.5 | 75.3 | 70.9 | 41.8 | 12.3 |
| Final | 15 | Dust | -24.6 | 21.6 | 53.5 | 14.9 | 17.5 | 0.8 | 4.0 |
| Final | 15 | Order | +4.9 | 62.8 | 82.6 | 62.7 | 68.1 | 37.8 | 12.5 |

#### Final matchups

Each cell combines arena seeds 4 and 15 with equal weight. Model scores give half credit to timeouts. Stock controls illustrate how a repeated favorable matchup compounds over many waves.

| First army | Opponent | Recoil margin in points | Model score (%) | Model timeouts (%) |
| --- | --- | ---: | ---: | ---: |
| Armada | Cortex | -12.0 | 34.7 | 22.5 |
| Armada | Legion | +4.2 | 73.9 | 2.2 |
| Cortex | Legion | +21.4 | 89.9 | 4.5 |
| Dust | Armada | -14.0 | 21.6 | 5.8 |
| Dust | Cortex | -29.3 | 14.9 | 4.7 |
| Dust | Legion | -25.0 | 33.1 | 3.8 |
| Order | Armada | +12.4 | 74.3 | 15.9 |
| Order | Cortex | -5.0 | 45.0 | 19.1 |
| Order | Dust | +27.1 | 90.3 | 4.0 |
| Order | Legion | +11.1 | 75.6 | 2.3 |

## Where to test next

1. **Dust advanced forces.** Test Marauders screening Rocket Buggies using movement orders that stop the Buggies behind the tanks. Compare against the same formations advancing together, then repeat with raiders on the flanks. Measure volleys before contact, surviving value and whether the enemy can close. Do not treat a kiting weapon like a front-line tank.
2. **Order vehicle pressure.** Repeat the rush against a defensive opening, include commander retreat and defensive fire, and vary the wave interval. Collect at least two more maps and mirrored seeds before changing the Pilgrim. Check that weaker pushes still have a role against Legion.
3. **Other roles and team play.** Test Kilns against static defenses with allied spotting, Needle against each stock interceptor and mixed fleets with different screens. Add 2v2 lanes, reclaim and contested expansion. Check Quick Start separately. Use human matches to evaluate timing, readability and counterplay.

The current stopping point reflects the limits of the scripted evidence. Repeating the same orders or increasing the number of resamples cannot settle these questions.
