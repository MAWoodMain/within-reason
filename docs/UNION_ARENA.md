# Union ground combat trials

These tests measure how armies trade after leaving the factory. The [arena](../scripts/verify-votive-matchups.lua) spawns completed units on Full Metal Plate 1.7 and replenishes energy throughout. It bypasses construction, the production line bonus and resource pressure. Each test gives both armies a fight order straight through the opposing ranks. This favors close combat over kiting and omits flanks, retreat and manual targeting. See the [commander matches](UNION_CAMPAIGN.md) for factory output and [specialist trials](UNION_SPECIAL.md) for smaller squads, air and naval combat.

## Reproduce the tests

Build the workspace first. With local BAR and Recoil installed, run one command at a time. Each launch creates its own profile in the worktree’s ignored test sandbox. On our shared Linux test host we serialized engine launches across worktrees and waited for over 30 GiB available memory before each final run.

```sh
npm run build
mkdir -p .test-sandbox/union-arena
run_union_arena() (
  flock 9 || exit 1
  while [ "$(awk '/MemAvailable/ {print $2}' /proc/meminfo)" -le 31457280 ]; do sleep 5; done
  node scripts/verify-factions.mjs --normal-arena "$@"
) 9>/tmp/within-reason-recoil.lock
run_union_arena --seed=4 > .test-sandbox/union-arena/control-4.log
run_union_arena --union --seed=7 > .test-sandbox/union-arena/union-7.log
run_union_arena --union --seed=4 > .test-sandbox/union-arena/union-4.log
run_union_arena --union --pelagic --seed=4 > .test-sandbox/union-arena/pelagic-4.log
run_union_arena --union --pelagic --seed=7 > .test-sandbox/union-arena/pelagic-7.log
```

The [control](NORMAL_FACTION_BALANCE.md#reproduce-a-pass) covers all ten pairings among the five prior factions. The Union run uses the same 16 opposing formations, with Union troops on team zero in every fight. Each seed plays both directions at two starting distances against all five opponents for 320 engagements. Facing swaps by reversing the units’ starting positions and orders. The seed sets Recoil randomness, spacing and separation. The harness checks each Union starting cost against the other side’s actual metal investment and rejects discrepancies above 9%. It also rejects cross-lane hits, complete misses and incomplete matrices.

Both sides start on hold fire. They engage after one second and stop on elimination or at 50 seconds, extended to 75 for experimentals. After three seconds for shots in flight, each surviving unit contributes its metal cost multiplied by its remaining health fraction. Divide each army’s surviving value by its own starting budget. The tables report the mean difference in percentage points, Union minus opponent, counting every engagement equally. A victory requires the complete elimination of one side with survivors on the other. Both sides surviving and mutual destruction are separate outcomes.

## Reference run

Tests used Recoil 2026.09.03 and Beyond All Reason test-32317-cc6cdd6. Seed 4 put the front ranks 230 and 850 elmos apart with 88 between units. Experimental armies started 450 and 1,450 apart with 140 between units. Seed 7 increased each starting distance by 48 and reduced spacing by 12.

The 640 control fights produced a wide spread. Each column below compares the named faction with the other four before the Union joined. A formation that looks overwhelming in one matchup can be near average across opponents.

| Formations | Armada | Cortex | Legion | Dust Column | Order |
| --- | ---: | ---: | ---: | ---: | ---: |
| All 16 | −2.4 | +17.8 | −6.0 | −22.1 | +12.8 |
| Advanced | +14.7 | +33.4 | −3.8 | −63.8 | +19.5 |
| Experimental | −50.5 | +36.3 | +39.7 | −30.9 | +5.2 |

## What changed

The first 320 Union fights at seed 4 produced 140 victories, 167 losses, three mutual kills and ten with survivors on both sides. The mean margin was −6.4. The combat observer completed all 320, though the initial harness also reported a sound-loading warning in headless mode. The Roomba detonation file was present in the test archive. The control also logged loading warnings for stock impacts with sound disabled.

* Cold Reception lost 54 of 60 engagements across three advanced formations. Losses were broad, even with supporting bots. The first adjustment increased health from 5,100 to 6,100 and damage from 255 every 1.2 seconds to 300 every 1.1. The coolant blast grew from 40 to 76, with edge effectiveness rising from 25% to 50%.
* Ten Industrial Blenders swept 20 of 20 assault tests at a mean of +51.4. In the mixed heavy row, four Blenders escorting six siege walkers averaged −37.2. Smaller specialist squads were less dominant too. To preserve the ability to close the distance, we kept 16,000 health and reduced blade damage per strike from 660 to 590 and damage against commanders from 330 to 295.
* Five and eleven Spin Cycles averaged +2.1 and +3.1. Six Toasters scored +19.0 against mixed light troops while twelve averaged −10.2 against heavier brawlers. Three Roombas removed 77.5% of scout value but never survived, making this a weak use of disposable charges. Those results gave little basis for changing the first-tier weapons.

The first retest stopped under memory pressure before completing its final experimental wave. We excluded this run from the totals. In the completed assault row, ten Blenders still won all 20 fights. The specialist test isolated a large difference between hold position and maneuver orders. The arena uses maneuver, which allows the blades to pursue targets. We tried 450 damage per strike and 225 against commanders. Cold Reception kept the first adjustment after its smaller squad results against tanks came close to the equivalent Armada Bull tests.

## Final results against the original five opponents

Both final seeds passed with the same faction archive. The 640 Union fights, 320 baseline fights and 640 controls give 1,600 completed engagements. Only the 640 final fights appear below. Each opponent faced the Union in 128 fights. The maximum metal discrepancy was 8.6%.

| Opponent | Wins | Losses | Mutual kills | Both survived | Mean margin |
| --- | ---: | ---: | ---: | ---: | ---: |
| Armada | 48 | 71 | 1 | 8 | −6.2 |
| Cortex | 39 | 85 | 1 | 3 | −15.7 |
| Legion | 62 | 62 | 0 | 4 | +0.7 |
| Dust Column | 86 | 34 | 5 | 3 | +17.3 |
| Order | 46 | 76 | 5 | 1 | −9.2 |
| Original five | 281 | 328 | 12 | 19 | −2.6 |

The first ten formations averaged +0.5. The advanced groups improved from −54.9 at seed 4 to −23.8 at the same seed and −24.9 on the fresh seed. That leaves a clear weakness against advanced armies, especially Cortex and the Order. Cold Reception came close to stock heavy tank performance against light tanks in the separate specialist test. More direct damage would also help against Dust Column, where it already won by large margins. Test supporting the fridge with long-range fire or using the advanced bot factory before increasing its damage again.

Experimentals averaged +8.5, down from +21.5 in the first pass. Blenders still excel when a large force can close. Screening siege walkers against mixed enemy armies went poorly against all five factions. The two mixed tests change the opposing lineup too, so they cannot tell us whether a single extra Blender would fix that matchup. Try defensive terrain, active retreat and flanking before treating these straight-line results as evidence of competitive parity.

### By formation

Each opponent cell averages eight fights. The test names identify the matching opposing army in the [formation list](../scripts/verify-votive-matchups.lua). The last column averages all 40 engagements in that row.

| Test | Union formation | Metal | Armada | Cortex | Legion | Dust Column | Order | Mean |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| wheel | 11 Roller Skates | 341 | +10.5 | −22.6 | −6.6 | −22.2 | −25.6 | −13.3 |
| foot | 3 Roombas | 180 | −31.7 | −30.4 | −23.9 | −9.4 | −10.4 | −21.2 |
| line | 8 Hair Dryers | 432 | −1.6 | +32.1 | +41.3 | +35.7 | +34.3 | +28.4 |
| brawler | 12 Toasters | 1,320 | −28.1 | −11.1 | −5.0 | +17.2 | −24.6 | −10.3 |
| husher | 2 Spin Cycles and 4 Roombas | 690 | −24.4 | −43.1 | +31.9 | −1.6 | −2.5 | −7.9 |
| flame | 6 Toasters | 660 | +2.0 | +20.0 | +28.7 | +44.0 | +4.8 | +19.9 |
| escort | 3 Spin Cycles and 2 Toasters | 895 | −13.4 | +8.8 | −14.4 | −0.1 | +15.4 | −0.7 |
| armor | 11 Spin Cycles | 2,475 | +11.9 | +10.5 | +0.9 | +22.4 | −11.2 | +6.9 |
| armor_mix | 6 Spin Cycles and 2 Twin Tubs | 1,830 | +5.9 | −5.0 | +60.7 | −21.1 | −31.1 | +1.9 |
| tank_hunter | 5 Spin Cycles | 1,125 | +1.8 | −2.9 | −22.9 | +19.1 | +13.9 | +1.8 |
| shock | 4 Cold Receptions and 2 Live Wires | 4,700 | −32.7 | −50.1 | −30.2 | +14.9 | −58.4 | −31.3 |
| augur | 2 Cold Receptions | 2,000 | −44.6 | −42.7 | +2.3 | +52.9 | −31.8 | −12.8 |
| platoon | 2 Cold Receptions and 3 Tennis Servers | 2,900 | −49.1 | −43.1 | −40.1 | +43.4 | −56.3 | −29.0 |
| assault | 10 Industrial Blenders | 30,000 | +54.9 | +34.1 | +18.2 | +30.6 | +26.9 | +32.9 |
| lance | 5 Industrial Blenders and 5 Food Processors | 31,500 | +68.6 | −50.7 | +45.6 | +89.2 | +54.8 | +41.5 |
| heavy_mix | 4 Industrial Blenders and 6 Food Processors | 31,800 | −30.1 | −54.8 | −75.8 | −38.3 | −45.0 | −48.8 |

## Pelagic Assembly

Once both factions were available together, we ran the same 16 formations against the [Pelagic Assembly](PELAGIC_BALANCE.md) from both directions and both distances. Passing both faction flags selects just this pairing. The Union is team zero. The observer checked that every participating Pelagic unit type landed a hit with its main land weapon during each pass.

| Seed | Union wins | Union losses | Mutual kills | Both survived | Mean margin |
| --- | ---: | ---: | ---: | ---: | ---: |
| 4 | 42 | 17 | 4 | 1 | +16.7 |
| 7 | 42 | 16 | 4 | 2 | +15.7 |
| Both | 84 | 33 | 8 | 3 | +16.2 |

Spin Cycles beat Mudskippers in all eight armor fights, averaging +19.4 points. Ten Blenders swept the assault row at +58.1. The mixed heavy force lost seven fights and timed out once at a mean of −66.6. The Assembly also won all eight scout vehicle and all eight shock fights. The [two commander games](UNION_CAMPAIGN.md) favored the Union's vehicle rush. Testing a coastline and naval support would help establish how far that advantage travels beyond flat land.

Across all six opponents the Union won 365 of 768 final fights, lost 361, traded to mutual destruction in 20 and left both sides alive in 22. The mean margin was +0.5 points. The range from −15.7 against Cortex to +17.3 against Dust Column makes individual matchups important. We kept the existing tuning for this comparison.

## Repeated attacks in the model

The [ground push simulator](../scripts/simulate-normal.mjs) reused the two final arena logs for the original five opponents to test how repeated trades changed the outcome. It ran 100,000 schedules per opponent from both map ends, one million model games in all. The underlying evidence is still 640 measured fights. Each of the four plans accounted for a quarter of the games. A base still standing on both sides at the time limit counted as half a point for each. See the [model assumptions](NORMAL_FACTION_BALANCE.md#what-the-fast-simulator-measures) for wave budgets and returning survivors.

```sh
node --test scripts/simulate-normal.test.mjs
node scripts/simulate-normal.mjs --games=1000000 --seed=42 \
  .test-sandbox/union-arena/union-4.log .test-sandbox/union-arena/union-7.log
```

| Opponent | Light only | Mobile | Progress to advanced | Advanced to heavy | Union score overall |
| --- | ---: | ---: | ---: | ---: | ---: |
| Armada | 11.6% | 47.3% | 8.7% | 33.1% | 25.1% |
| Cortex | 38.1% | 46.3% | 16.0% | 2.0% | 25.6% |
| Legion | 64.6% | 83.2% | 57.3% | 31.4% | 59.1% |
| Dust Column | 82.3% | 76.3% | 91.3% | 96.5% | 86.6% |
| Order | 30.5% | 38.4% | 13.4% | 15.4% | 24.4% |

The model carries survivors into later waves, so small advantages can compound. It caps production equally and leaves out the Union’s factory streak, switching costs and commander assistance. The mobile plan came closest to even against Armada and Cortex. Repeated advanced attacks against Cortex were especially costly. A player can switch to another branch, retreat or choose different targets. The model does none of these. Use these scores to plan further playtests, not to forecast a player’s chance of winning.
