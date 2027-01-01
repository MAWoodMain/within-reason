# Death Valley faction trials

**Keep balance unchanged.** The most useful controller change to investigate is sending Dust's first two Technicals to patrol the flanks. Against fixed Flea raids this cost the same as guarding home and reduced the metal value of completed economic units lost through three minutes from 720 to 150 over eight paired comparisons. The second question is how to defend against Technicals after the opening. A Grunt patrol did not reliably prevent them from reaching the economy.

[All seat measurements](padl/death-valley-seats.csv) · [Matched differences](padl/death-valley-pairs.csv) · [Human evidence](DEATH_VALLEY_FLEAS.md)

## Resistance to the Armada opening

Each active row combines four wide splits and four shared approaches from two seeds and both starts. The same roster and queue were used within each defender comparison. The two Technicals cost 240 metal in total, compared with 86 for two Grunts. The cross-faction comparison measures opening performance at normal costs. Only the within-faction comparison holds the purchase cost constant.

| Defender | Policy | Flea hit economy by 180 s | Extractors lost | Economic metal lost | Fleas alive at 180 s | Median metal/s at 300 s |
|---|---|---:|---:|---:|---:|---:|
| Dust | Home | 8/8 | 8 | 720 | 2/16 | 20.68 (8) |
| Dust | Patrol | 4/8 | 3 | 150 | 0/16 | 21.62 (8) |
| Cortex | Home | 8/8 | 8 | 658 | 12/16 | 18.83 (7) |
| Cortex | Patrol | 8/8 | 8 | 658 | 12/16 | 18.83 (7) |

No defender lost a completed constructor to these fixed Flea openings by three minutes. Median five-minute income in the four fixed unpressured games per defender was 22.56 for Dust and 24.42 for Cortex. Parentheses show available five-minute observations. The Dust home guard killed most Fleas but every raid still destroyed an extractor. Survival and prevention measure different outcomes.

The patrol prevented all economic contact in four games. All four were **Dust defending the south**, across both routes and both seeds. In each one the Fleas reached both crossings, then both died by 142 seconds. The northern patrol allowed four hits and three extractor losses. Dust's first defender finished around 89 seconds versus 106–107 for Cortex. First sampled LOS on the Fleas moved from a median 136 to 128 seconds for Dust and from 135 to 119 for Cortex. Earlier visibility alone did not save the Cortex extractors. The three Dust patrol losses regained the previous sampled extractor count in 5.3, 5.3 and 55.3 seconds.

## Execution against the same Cortex controller

Sixteen fixed games per attacker span both routes, both defensive policies, two starts and two seed settings. Timings are medians in simulation seconds. The last column counts completed economic losses at build cost through 180 seconds, summed across all games.

| Attacker | Scout pair cost | Factory | Scouts 1 / 2 | Constructors 1 / 2 | First scout economic hit | Scout survivors at 180 s | Cortex metal lost |
|---|---:|---:|---:|---:|---:|---:|---:|
| Armada | 42 | 72.2 | 77.9 / 83.6 | 107.3 / 131.2 | 137.1 | 24/32 | 1,316 |
| Dust | 240 | 68.0 | 83.0 / 97.5 | 106.4 / 114.8 | 157.4 | 32/32 | 2,539 |

All 32 attacks hit the economy by three minutes. The Technicals arrived later in every pair, with a median paired delay of 19.85 seconds. They hit constructors first in ten games and extractors first in six. The Fleas opened on extractors every time. Dust inflicted more economic loss in 13 pairs, tied in one and inflicted less in two. The median paired difference was 70 metal, against 198 extra metal paid for the pair. The surviving vehicles retain value. This comparison is not a measure of net profit.

Both openings had a median four surviving extractors at three minutes and 9.48 metal/s. The human Armada examples had five each. The scripted bot lab was roughly five to six seconds later than observed, and the median fifth extractor finished around 194 seconds for Armada and 192 for Dust. The Technical opening also had a median three five-second samples in the first two minutes with energy below five and demand above generation, compared with zero for Armada. These are potential shortages. The priority for calibration is the builder routes and early power supply.

By six minutes Recoil had declared the attacker the winner in 13 of the 16 fixed Dust attacks on Cortex and two of the 16 Armada attacks. The remaining fixed games were unresolved at six minutes. Follow-up Scorpions and Pawns were released from 200 seconds onward, so these results cannot isolate the scouts. Only nine Dust versus Armada pairs still had both five-minute income readings. The median paired difference in Cortex income was −9.37 metal/s against Dust in that subset.

## Counterplay discovery

Patrolling replaces home guard orders for the same two units. There is no change to purchase cost or tech. The tests compare patrols against guards within each faction. All effects below are paired through three minutes.

- **Dust against Fleas.** Patrols reduced economic losses in six comparisons and tied twice. The median saving was 90 metal. Five-minute income improved in six and fell in two. Keep both starts in the suite and adjust the northern patrol before generalising the result.
- **Cortex against Fleas.** Patrolling changed neither the economic loss nor the number of surviving Fleas in any of the eight pairs. Test an earlier second defender or a tighter perimeter.
- **Cortex against Technicals.** Patrols delayed economic contact in seven of eight pairs by a median 5.7 seconds across all pairs. Economic loss fell from 1,554 to 985 metal in aggregate but improved in just three pairs. The patrol lost six constructors versus four for the guard, and five fewer extractors. Army losses rose from 86 to 559 metal. All 32 Technicals survived to three minutes. This is not a reliable counter. A sensible next test is a legal alternative to the Grunt pair with its tech and fielding time charged.

Identical requested seeds did not guarantee identical wind. Across the primary comparisons the maximum absolute difference in the first 90 seconds of mean wind was 5.32. As a sensitivity check, keeping pairs within one unit of mean wind retained six execution pairs and five Dust versus Flea patrol pairs. Their median raid delay and economic saving were 18.1 seconds and 90 metal respectively. The samples are small, and the orientation effect remains important.

## Adaptation after interception

The controller could redirect the second unit only on a lead-unit cue. There were **zero switches in 12 adaptive holds**. Across the full study all 120 ordered scout crossings were observed. Nineteen games ended before the six-minute cutoff and 65 reached it.

| Attack against patrol | Lead cue by 180 s | Redirects | Delay to order | Second scout hit economy after order | Reached detour exit |
|---|---:|---:|---|---:|---:|
| Fleas against Cortex | 0/4 | 0 | Unknown | No opportunities | No opportunities |
| Technicals against Cortex | 2/4 | 2 | 1.13–1.60 s | 2/2 | 2/2 |
| Fleas against Dust, exploratory | 4/4 | 4 | 1.17–1.77 s | 4/4 | 3/4 |

Both Technicals survived through three minutes in all four reactive attacks and all four matched fixed attacks. In the two redirects, the second Technical inflicted its next economic damage 46.1 and 59.0 seconds after the new order. The first of those games had already seen economic damage before the cue. The other two cues arrived after 210 seconds, outside the window. No adaptive versus fixed Dust attack pair had both five-minute snapshots. There is insufficient evidence to prefer this detour for Technicals.

**Exploratory follow-up.** Against Dust's patrol on the split route, fixed Fleas reached the economy in two of four games. Reactive Fleas reached it in all four. Both south-side defences that had stopped contact now conceded an extractor hit at 170.4 or 171.9 seconds. Three of eight attacking Fleas survived to three minutes with redirection versus zero of eight without it. Total extractor losses stayed at two in each condition. In one northern trial the second Flea scored another hit but died before reaching the detour exit. A hit alone does not confirm a completed detour. Orders used no extra units or metal. The delays reflect scripted decision intervals, not estimated human reactions.

**Next test.** Keep the fixed and adaptive Flea variants. Compare a mobile reserve near the rear extractors with the two-unit patrol, and let the defender respond only to visible changes of direction. Check the result on unused seeds before changing faction costs, speed or weapons.

## Design and interpretation

![Death Valley orders for split, shared and reactive approaches, with alternative defender positions](figures/death-valley-routes.webp)

The figure shows the south-side policy on height shading derived from the Death Valley v1.0.1 height field. The detour origin is illustrative. The scout's actual position depends on when the lead comes under fire. The same scout markers apply to Fleas and Technicals. The guard and patrol markers show alternatives, not simultaneous deployments.

We used the [two Death Valley replays](DEATH_VALLEY_FLEAS.md) for the starting areas, opening roles and route hypotheses. Both replays involved the same two people. No human results enter the simulation counts. The replays used BAR test-32018-ad135b9. The trial used test-32317-cc6cdd6 and Recoil 2026.09.03 on the same map revision, with normal resources, real construction, no free units and no balance edits. Each game ended at commander defeat or six minutes. Results estimate the behaviour of these scripts only.

- **Allocation.** Two requested seed settings (307, 509) crossed with both starts give four blocks. Within a block, each of Dust defending against Armada, Cortex defending against Armada and Cortex defending against Dust plays a hold and both routes against both defences. Each Cortex matchup also has an adaptive split against the screen and an adaptive hold. These 19 conditions give 76 primary games. The additional eight games test Armada adaptation against Dust with a hold in each block. They reuse the primary fixed controls and were chosen after seeing few lead Flea cues against Cortex. Treat them as exploratory. Seed 101 was used only for placement and patrol pilots.
- **Production.** Both attackers build two extractors, wind, a third extractor, two wind turbines and the factory. The first two scouts precede two constructors. The defenders start with two extractors, four wind turbines, the factory and the third extractor. They train a constructor, two light units and another constructor. Later production and power are scripted hypotheses. Follow-up attackers wait until 200 seconds before being ordered out. Both expansion workers initially prefer deposits to the west of the southern start, rotated for the opposite side. The commander pursues more distant deposits. Progress checks and retries are shared with the [Ravaged tests](EXPANSION_ROUTES.md).
- **Navigation.** Starts at (2656,6512) and (3488,656) approximate the recorded starting areas. The southern split uses (3972,3584) and (2172,3584). The shared crossing is (3072,3584). Both routes then use (4992,1152) and (1152,1152) before a fight order toward the opposite public start. Orders rotate through 180 degrees on reversal. Crossing coverage counts an own-position sample within 300 units. It does not certify the exact path or a successful hit. Home guards fight toward the two near-base positions. The screen sends just the first two combat units farther out to patrol. The rest keep their home orders.
- **Adaptation.** The first damage to or loss of the lead scout is an own-unit cue. At the first one-second update at least one second later, through 180 seconds, redirect the surviving second scout once, via (640,2080) and (992,480), then resume the original fight order. No enemy location or future outcome is consulted. The policy does not redirect on damage to the second scout alone. There is no extra purchase. Measure time, survival and later economic hits as opportunity costs. Holds keep both armies home. They check for unnecessary switches without simulating a threat-free attack.
- **Measurements.** The first scout raid counts damage to an extractor, constructor, wind turbine or solar generator. The older economicHit column covers extractors and constructors hit by any attacker. These are different endpoints. Losses count completed units only. Economic metal is the build cost of lost extractors, constructors and power generators, excluding forgone output and repair costs. Recovery measures the first five-second snapshot regaining the surviving extractor count sampled before the first extractor loss by 180 seconds. Expansion can restore that count without rebuilding the same site. A blank means unobserved or inapplicable. Missing later snapshots contribute no zeroes. Pair effects subtract the right condition from the left within each block. Repeated controls and the two starts are correlated. Avoid treating all games as independent samples.

## Reproduce

Install the reviewed Death Valley v1.0.1 archive under the normal BAR map search path. Its SHA-256 is in the [duel registry](../server/src/strategy/duelMaps.json). The verifier copies it into each isolated profile and removes that copy after success. Run from the repository root with Node 22 or later. The runner prints its private output directory on the first line. Adjust the worker count to available memory. Keep the engine logs private.

```bash
set -e
npm run build:server
npm run test:scripts
mkdir -p .test-sandbox
result=$(mktemp -d .test-sandbox/valley-study-XXXXXX)
node scripts/simulation/death-valley.mjs 2 > "$result/primary.txt"
node scripts/simulation/death-valley.mjs 2 --followup > "$result/followup.txt"
main=$(head -1 "$result/primary.txt")
extra=$(head -1 "$result/followup.txt")
node scripts/simulation/calibration.mjs "$main"/*.log "$extra"/*.log > "$result/seats.csv"
node scripts/simulation/valley-pairs.mjs "$main"/*.log "$extra"/*.log > "$result/pairs.csv"
```

For one run, use `node scripts/verify-factions.mjs --normal-campaign cortex dust --flea --death-valley --screen --adaptive --seed=307`. The first faction defends. Omit `--screen` for the home guard, omit `--adaptive` for fixed orders and add `--reverse` to swap starts. The default attack splits. Add `--shared-centre` for the common crossing. Use `--peace` without `--screen` for the unpressured control.
