# Pelagic Assembly ground trials

The [Assembly](PELAGIC_ASSEMBLY.md) can use the same vehicles at sea and on land. This test measures their performance on open dry ground. It uses the [Standard balance protocol](NORMAL_FACTION_BALANCE.md) and keeps the existing five factions' formations intact. See the [commander games](PELAGIC_CAMPAIGN.md) for production timing and the [fleet trials](PELAGIC_NAVAL.md) for combat at sea.

## What a trial measures

Each seed pairs the Assembly against Armada, Cortex, Legion, Dust Column and The Order of the Last Toll. Each opponent fields 16 formations, each tested at two distances in both directions. That gives 64 engagements per opponent and 320 per seed. The [formation definitions](../scripts/verify-votive-matchups.lua) specify whole units. For example, the armor test spends 2,420 metal on 11 Mudskippers against each opponent's tank line. The assault test spends 30,450 on six Dreadnoughts and one Hammerhead. The map is Full Metal Plate 1.7 with Recoil 2026.09.03 and BAR test-32317-cc6cdd6.

Both sides get combat energy and a Fight order. The test stops combat when one side is gone or after 50 seconds (75 for the heavy formations). Three more seconds let shells land. The margin is each army's surviving metal as a percentage of its starting cost, weighted by remaining health, with the opponent's percentage subtracted from the Assembly's. A positive margin favors the Assembly. The harness rejects crossfire between lanes, missing contact, large budget discrepancies and any Pelagic combat type that never hits a target with its land weapon across a pass.

The [repeated push model](NORMAL_FACTION_BALANCE.md#what-the-fast-simulator-measures) resamples these engagements. It varies budgets, travel, reinforcement timing and surviving forces, giving half a point for a timeout. A series of small advantages can compound quickly. Increasing the model sample size adds no new engine observations. These tests omit construction delays, scouting, fleet support, manual targeting and retreat.

## Initial findings

With seed 4 the Assembly spent between 6.9% less and 3.4% more metal per fight than its opponent. Its average spending deficit ranged from 0.7% against Armada to 1.7% against Legion. All 320 engagements passed the combat checks. The outer verifier rejected the initial run after a sound loading warning, so these numbers describe the tuning baseline only. A separate, interrupted control run is excluded.

The most reliable opening was the Mudskipper tank line. It finished within half a point of the opposition on average, ranging from −29.2 against the Order to +11.8 against Legion. Smaller formations were vulnerable to infantry. Sending four Cuttlefish with just two Mudskippers against tanks lost by 57.6 points. These tests gave the mortars no spotting support or retreat orders.

Scout and advanced formations struggled against several factions. Four Sandcrabs lost by 34.9 points on average and eight lost by 7.6. Ten Sandcrabs accompanying a single tank lost by 54.2. The three advanced Hammerhead formations lost by 32 to 45 points. Four Hammerheads and one Lobster had about 1,120 combined nominal damage per second against eight Tollers' 2,057, before splash or missed shots.

Dreadnoughts did well against long-range formations and mixed heavy forces (+32.7 and +32.0) but struggled against grouped heavy assault units (−31.0). Cortex won all three categories. A blanket buff to the battleship risks making the favorable matches even more one-sided.

## Changes and retest

The Sandcrab's land beam rose from 29 to 33 damage per shot. The Hammerhead's land gun rose from 565 damage every 2.4 seconds to 725 every 2 seconds. This leaves its nominal sustained damage per metal below the Toller's while retaining a range advantage. Neither change affects torpedoes. Seed 4 repeats the previous spacing and distances. Seed 15 tests tighter spacing and an extra 32 units of separation between the two front lines.

On seed 4 the mean margin improved from −22.5 to −14.9 points. Four Sandcrabs improved to −19.9 and eight to +12.3. The heavy assault group of four Hammerheads and one Lobster improved from −45.3 to −9.9. The two smaller advanced groups with artillery improved from −32.4 and −43.3 to −18.4 and −30.6 respectively. Unchanged armies can shift too, since a new engagement duration can change the sequence of random draws later in the run.

Both revised trials passed the full verifier using the same archive. Seed 15 produced a −14.5 point mean margin. Across both seeds the Assembly averaged −14.7 points, with a larger penalty at short range (−17.4) than at long range (−12.0). In 640 engagements the Assembly was the sole survivor 206 times, its opponent 417 times. Both armies had units left in 15 engagements and two ended in mutual destruction.

Each row covers 128 revised engagements. The first three numeric columns are margins in percentage points. Model scores give half credit for timeouts and average the two revised simulations equally. Each of the three passes, including the baseline, supplied measurements for a separate million simulated games, 200,000 per opponent.

| Opponent | Initial seed 4 | Revised seed 4 | Revised seed 15 | Revised sole survivals | Revised model score | Model timeouts |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Armada | −20.8 | −13.2 | −14.1 | 47 | 19.8% | 2.6% |
| Cortex | −36.3 | −29.8 | −28.2 | 19 | 4.1% | 3.3% |
| Legion | −13.8 | −5.2 | −3.5 | 59 | 49.1% | 10.3% |
| Dust Column | −9.4 | +1.1 | +0.6 | 58 | 35.9% | 5.4% |
| The Order of the Last Toll | −32.2 | −27.5 | −27.1 | 23 | 4.8% | 1.1% |

**Dry terrain remains a serious disadvantage against Cortex and the Order.** The model repeatedly sends lightly screened artillery and scout-heavy groups into unfavorable fights. It also shows how much the matchup depends on composition. Against Dust, the advanced and heavy plan scored above 98% on both revised seeds while the mobile plan stayed below 5%. Treat these scores as stress tests. A player can choose a different army and avoid repeated losses to the same counter.

The tank line stayed close to even on both seeds. The revised Hammerhead group gained a substantial advantage against Dust but still struggled against the Order. Further broad increases would risk widening that gap. The next useful checks are mixed shore approaches, artillery screened by anchored Barnacles and alternative openings against Cortex and the Order.

## Reproduction

Use the local BAR installation and maps described in the [faction guide](CUSTOM_FACTION_AGENT_GUIDE.md). Keep each balance revision in a separate output directory. Omit `--pelagic` for the historical ten-pair control matrix, which must be analyzed separately.

```sh
npm run build
node --test scripts/simulate-normal.test.mjs
out=.test-sandbox/pelagic-ground
mkdir -p "$out"
for seed in 4 15; do
  node scripts/verify-factions.mjs --normal-arena --pelagic --seed="$seed" > "$out/arena-$seed.log" || exit 1
  node scripts/simulate-normal.mjs --games=1000000 --seed=42 "$out/arena-$seed.log" > "$out/model-$seed.json" || exit 1
done
```
