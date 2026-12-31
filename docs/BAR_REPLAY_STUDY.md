# What 120 BAR duels tell us about faction tests

**Test the first raid and the economy behind it together.** The lower-rated group finished its first factory sooner than the top group. At three minutes the top group had more metal income, and its first damage came sooner. On Ravaged Remake, Dust Column could field two fast vehicles but paid much more for them than Armada paid for two Fleas. A test that stops at first factory would miss that cost.

This is a 31 December 2026 study of public stock play followed by separate scripted experiments. It does not estimate ladder win rates for custom factions. No faction stats changed.

See the [strategy library](STRATEGY_LIBRARY.md) for importing these observations and exploring buildouts, combat locations and strategy evidence on the map.

## Sample and settings

We used [BAR's public match tables](https://github.com/beyond-all-reason/data-processing) and [public recordings](https://www.beyondallreason.info/replays). From public ranked duels on locally available maps and matching builds, choose one focal seat per match before playback, with no repeated focal player. Prefer closer opponents and underrepresented maps within each quota. Keep both wins and losses. Require at least 365 seconds for six full minutes of observation. This excludes very early defeats. No pilot games were reused.

- The reference pool was 2,205 distinct public ranked duel players from 25 October through 23 November UTC. We used each player's latest pregame pair in that period. The [BAR match rating](https://www.beyondallreason.info/microblogs/136) is max(0, historical skill − uncertainty). The 50th and 90th percentiles were 17.93 and 31.80. Exclude focal uncertainty at or above the reference upper quartile, 7.617. Provisional status was unavailable.
- We screened 153 games from 24 November through 20 December. Of 73 high, 52 middle and 28 lower candidates, we excluded 11, 11 and 3 respectively. Eight eligible games remained in reserve. The 25 differences comprised 15 custom start-box overrides, five draft or naval rule variants including three tax changes, four experimental roster variants including two with commander builders and altered death rules, and one with assist drones.
- Compare embedded settings with the reviewed common ranked configuration. The retained matches had 1,000 initial metal and energy, all 13 multipliers at 1, no unit tweaks, no AI, no handicaps and default Quick Start. Ignore date, map start-box set, pause and unit-control widget flags, absent versus disabled build-specific toggles and dry=0. Restrict maps to the six below. This is a conservative allowlist comparison, not independent verification of every upstream map default.
- Recoil 2026.09.03 and game builds 32018, 32071, 32159, 32235 and 32279 contributed 7, 12, 30, 35 and 36 games respectively. Historical joins succeeded for 240/240 seats. Displayed lobby rating differed from the official two-decimal result in 67 seats, including 29 focal seats. Uncertainty differed in 35. Never reapply the uncertainty penalty to a displayed rating.
- There were 155 unique players across both seats. One appeared 21 times. Each focal player counts once. A 90/30 development and validation split keeps both seats together, with zero overlapping identities. The holdout has 15 high, 10 middle and 5 lower players. It was fixed before tuning, after initial exploratory inspection of some records. The two chosen Cortex examples are in development.

## Opening evidence

Medians use elapsed simulation seconds and completed units. Parentheses give the middle 50% of factory times. A first armed unit includes scouts. First damage includes defensive fire and excludes three focal seats with no recorded hit before cutoff. A constructor first means a basic constructor completed before the first armed mobile unit.

| Focal band | Games | First factory | First armed | First damage | Constructor first | Live extractors at 180s | Metal/s at 180s |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Top decile | 60 | 65.7 (56–73) | 91.0 | 140.9 | 34 | 5 | 13.2 |
| Middle | 40 | 65.3 (59–75) | 112.3 | 183.8 | 30 | 4 | 10.1 |
| Below median | 20 | 58.5 (53–65) | 92.2 | 168.6 | 9 | 4 | 9.5 |

The groups won 35, 24 and 6 games respectively. Median absolute opponent gaps were 3.9, 1.0 and 1.4 rating points. No causal skill effect follows from these comparisons. Among 33 high-rated players with gaps at most five, median first damage was 140.3 seconds. Limiting that band to 37 players who appeared only once in either seat moved it to 153.4 seconds. All 60 high-rated focal players had uncertainty below five.

| Map | High | Middle | Lower |
| --- | ---: | ---: | ---: |
| Canis River v1.4 | 33 | 7 | 2 |
| Comet Catcher Remake 1.8 | 13 | 8 | 4 |
| Onyx Cauldron 2.2.2 | 7 | 6 | 3 |
| Eye Of Horus 1.7.1 | 5 | 2 | 1 |
| Ravaged Remake v1.2 | 2 | 10 | 6 |
| Avalanche 3.4 | 0 | 7 | 4 |

On Canis River, median first damage was 137 versus 142 seconds for high and middle. On Comet it was 170 versus 147. Use map-specific opposition. The [aggregate table](padl/bands.csv) gives quartiles by build, map, rating gap and sensitivity filter. Slash-separated values are Q1/median/Q3. mex counts completions. Metal and energy are instantaneous income. Tight counts five-second samples with stock below 5% and demand above both income and use, a shortage indicator only. com_max is maximum sampled commander displacement in elmos.

## PADL and reliability

The [PADL v0.1 contract and synthetic example](padl/README.md) separate facts from interpretations. The private compressed JSONL holds both seats, including 17,520 states, 232,648 order callbacks, 16,711 creations, 15,463 completions, 3,007 destroyed units, 96,330 positive damage callbacks grouped into 24,008 records, 19,623 LOS entries and 20,279 radar entries. Of 15,223 noninitial completions, 15,221 had a builder reference. There were no duplicate completion IDs. We observed no transfer events. The stream occupied 177,473,754 bytes before and 20,965,327 bytes after compression, about 739 and 87 kB per seat including shared facts.

All 120 games reached six minutes twice with no reported desync. The shared channels from the lean and extended observers agreed exactly, including creation, completion, destruction, first damage, builder and resource samples. Extra channels such as orders and visibility were captured only in pass two. Of 720 first-factory, third-extractor and first-armed completions, 710 appeared in the first snapshot at or after the event. Ten happened on the snapshot frame after sampling and were confirmed five seconds later. This checks internal consistency. It does not certify the live game independently. Playback used observer-instrumented copies of the matching game packages. Cosmetic holiday objects were filtered. No original replays, account IDs, chat or raw player traces are in the repository.

## What counts as a reaction?

For each focal seat we considered its first LOS of a mobile armed enemy other than a commander. We looked for a fresh unshifted, non-Lua direct attack order against that exact unit within 30 seconds. There were two unseen cases and two incomplete windows. Contact alone does not establish awareness. Automatic fire, manoeuvres and prior radar information make this a narrow measure.

| Band | Complete opportunities | New direct orders | Median delay among orders | Contact destroyed within window | Income dips / returns |
| --- | ---: | ---: | ---: | ---: | ---: |
| High | 60 | 1 | 6.70s | 17 | 3 / 3 |
| Middle | 37 | 3 | 8.33s | 16 | 3 / 1 |
| Lower | 19 | 0 | unknown | 9 | 3 / 3 |

Two of four explicitly targeted contacts and 40 of 112 other contacts were destroyed. At gaps up to five the order counts were 0/33, 3/37 and 0/18. Against first scout contacts they were 1/37, 1/14 and 0/5. With uncertainty below five they were 1/60, 3/35 and 0/15. These sparse, dissimilar encounters cannot establish relative reaction speed or effectiveness. Manual trace checks of three positives and two negatives showed movement orders in both groups. A negative means no qualifying explicit order. Income returning to 90% within the window is descriptive only. Intent, genuine cancellation, detailed reclaim and overflow, shared vision, sustained recovery and reliable labels for tech pivots remain unverified.

The geometric raid rule flagged 43/60, 21/40 and 9/20 focal seats. It detects mobile damage against economy outside the attacker's home circle. Incidental fire can qualify. These labels remain candidates.

## Stock calibration

The two Cortex Comet openings start with two extractors, solar, a light laser, a third extractor, solar and a vehicle plant. The scout profile produces two scouts and a constructor. The raider profile produces an Incisor and a constructor. The prefixes come from separate actual games. Expansion assignments, attack routing, reinforcement and fallback production are scripted.

In mirrored stock tests against Armada the factory finished at 97.8–98.8s versus 86.9 and 80.8s in the examples. First scout was 106.7–107.7s versus 96.0s. First raider was 114.4–115.4s versus 98.7s. The seven Comet holdout games included just three Cortex vehicle starts, all constructor-first with factories at 22.4, 56.3 and 85.3s. Neither pressure profile represents that mix. Both lost both stock tests. Use them as stress cases. We retained the legal metal-spot placement after a faster fixed-coordinate experiment missed a deposit.

## Four faction tests on Ravaged Remake

The [expansion calibration and one-Technical comparison](OPENING_CALIBRATION.md) follow these initial tests. [Route trials](EXPANSION_ROUTES.md) extend the comparison to expansion corridors and approach terrain. The original commands below retain their original queues.

The [Flea controller](../scripts/verify-flea.lua) ran 60 six-minute scenarios with normal resources on BAR test-32317-cc6cdd6. Each condition used seeds 101 and 307 and both start orientations. See [measurements](padl/flea.csv) and [PADL experiment records](padl/experiments.jsonl). Two initial Dust defender runs failed a verifier assertion that expected the attacking scout in the defending queue. Both were repeated with the correct defender check. No failed trial was scored.

The reference is [pilot](BAR_REPLAY_PILOT.md) game 8, Armada, rating 20.88 and uncertainty 5.50. Its observed economy was two extractors, four wind, bot lab, wind, two solar, wind and two more extractors. The production prefix was two Fleas, constructor, two Fleas, constructor, three Pawns and two constructors. Our proposed controller splits scouts between two approaches, checks visible workers and extractors, and sends reinforcements. The recorded build order cannot establish the actual routes, assignments or intent. The first two constructors attempt one expansion each, then guard the factory. Later orders continue producing raiders. The engine handles affordability, terrain and construction. Blocked orders can delay expansion. The controller has no general replanning or rebuild algorithm.

### 1. Resistance

With Armada attacking, Dust's first tower cost 85 metal and finished at median 54s, versus 90 metal and 60s for Cortex. First outgoing damage by Armada came at median 110s against Dust and 147s against Cortex. Both defenders took a hit to an extractor or constructor before 180s in two of four games. The other openings did not deliver economic contact in that window.

Across the four starts, Dust registered two extractor destructions, Cortex one and neither lost a constructor by three minutes. The four corresponding pressure-free starts per defender had no such losses. Metal income still measured 5.61/s at five minutes in all of these trials. **The defender baseline stalled at two completed extractors even without pressure.** The loss callback includes unfinished sites. A lost construction site is a plausible explanation, and no subsequent replacement was confirmed. Treat recovery time as unknown. This setup cannot establish superior economic defence.

### 2. Execution

Both attackers faced the same Cortex controller. Times are median seconds. Dust uses a Motor Pool, Technical, Worker and Scorpion. The Technical costs 120 metal versus 21 for a Flea, with 555 versus 60 health and 285 versus 140 weapon range. Substituting the unit changes the economic commitment and the combat threat.

| Completion or event | Pilot Armada | Scripted Armada | Scripted Dust |
| --- | ---: | ---: | ---: |
| Factory | 58 | 66 | 62 |
| Scout 1 | 61 | 72 | 75 |
| Scout 2 | 64 | 78 | 94 |
| Constructor 1 | 91 | 101 | 112 |
| Extractor 3 | 125 | 137 | 206 |
| Extractor 4 | 159 | 175 | 280 |
| First damage dealt | 125 | 147 | 123 |
| Extractors complete by 180s | 4 | 4 | 2 |

Dust delivered economic contact before 180s in four of four games but still had only two extractors in the unpressured controls. This is evidence to test a cheaper one-Technical opening. The Armada script trails the reference and remains a scenario approximation.

### 3. Adaptation

The fixed controller keeps advancing. The adaptive variant checks once per second for a tower in LOS within 580 elmos, commits after two seconds, withdraws for 12 seconds, then reverses approaches once. It spends no extra resources on the switch. The measured delay is scripted. Costs include the detour and lost units. With a tower, all eight adaptive runs switched and resumed. With the tower omitted, none of eight switched. The no-tower opponent still fields mobile defenders.

At three minutes median Armada combat losses rose from 84 to 138 metal and median surviving combat units fell from 3.5 to 3. Cortex extractor destruction callbacks rose from one to three across four games. Dust lost 240 metal and retained two mobile combat units at the median in both policies. Its first economic hit preceded the cue in all four adaptive runs. This rule reacts too late to change Dust's initial contact. Do not interpret the 12-second resumption as economic recovery.

### 4. Counterplay discovery and familiarity

The [counter database](padl/counter-trials.json) contains eight effective unit fingerprints and 288 isolated engagements over two seeds, two initial ranges, mirrored directions, direct and flank approaches, and separate metal and construction-work budgets. Whole-unit rounding changes the actual budgets. Inspect both costs. Independent lanes on Full Metal Plate use spawned forces without support. They measure combat only. Survival at 45 seconds on both sides is a timeout. Zero loss remains zero.

- Against three Technicals (360 metal), 17 Fleas won 1/16 and seven Pawns (378 metal) won 16/16, including 8/8 on seed 307. The Pawns lost no units in 10/16 and cleared the opposing force in median 7.6s. Mixed Fleas and Pawns won 14/16.
- The seven Pawns require 11,550 build work versus 5,760 for the Technicals. The nearest whole-unit work match used three Pawns (4,950 work). They won 0/16. Work excludes factory cost, builder assistance and stalls. Against a Technical plus a Scorpion the corresponding work-matched Pawns won 6/16, all direct approaches.
- Profiles are frozen before play. Unfamiliar uses the human-derived Flea prefix, informed alternates scouts and Pawns using public capabilities, experienced queues seven Pawns before constructors based on the first arena seed. All three use the same legal Armada lab, tower, targeting rules and public spawns against Dust. Familiarity is a scenario variable, independent of OpenSkill. The policy cannot inspect the opponent's production queue.

| Armada defence | First constructor, median seconds | Extractor / worker destruction events by 180s across four games |
| --- | ---: | ---: |
| Unfamiliar | 112 | 2 / 2 |
| Informed | 116 | 5 / 5 |
| Experienced | 145 | 0 / 0 |

The seventh Pawn finished at 130–136s. All four experienced games still took economic damage, and some early contacts arrived before all seven were ready. Delaying constructors also delays exposure. The zero losses cannot be credited solely to combat performance. Two seeds and mirrored starts are dependent trials. These counts are descriptive, with no demonstrated expert policy or transferable counter across maps. Test earlier worker production with a smaller Pawn screen next.

The database keys include game, engine, pack and fingerprint revision. Regenerate after balance or controller changes. It records engine-reported HP, movement, costs, work, sensors, weapon and target fields. Missing projectile speed, slope sentinels and unmodelled abilities or synergies are unknown. Classifying a Technical as a scout is a hypothesis about its role, not evidence of human play with custom units.

## Reproduce the faction tests

Run from an isolated worktree with local BAR assets and the required maps. The verifier selects the installed game build. Check its printed revision before comparing. Use both seeds and repeat each campaign with and without --reverse. The first positional faction defends in Flea scenarios.

```sh
npm run build:server
npm run test:scripts
node scripts/simulation/read-padl.mjs docs/padl/example.jsonl synthetic
node scripts/normal-campaign.mjs --home=armada --away=cortex --comet --opening=scouts --seed=101
node scripts/verify-factions.mjs --normal-campaign dust armada --flea --seed=101
node scripts/verify-factions.mjs --normal-campaign cortex dust --flea --seed=101 --adaptive
node scripts/verify-factions.mjs --normal-campaign armada dust --flea --knowledge=experienced --seed=307
mkdir -p .test-sandbox/counters
for seed in 101 307; do
  node scripts/verify-factions.mjs --normal-arena --counters --seed=$seed > ".test-sandbox/counters/$seed.log" || exit 1
done
node scripts/simulation/counter-db.mjs .test-sandbox/counters/{101,307}.log > .test-sandbox/counters/results.json
```

Use scouts or raiders on Comet. For Ravaged use cortex against armada or dust, and dust against armada. Add --peace to hold attacks at home. Use --adaptive and --no-tower separately and together against Cortex. The Armada defence against Dust requires --knowledge=unfamiliar, informed or experienced. The [PADL reader](../scripts/simulation/read-padl.mjs) also accepts a private compressed study file with an optional match key. The data collection scripts remain local research tooling. The repository contains the executable opponents, validation tools, synthetic example and aggregate or scripted results.
