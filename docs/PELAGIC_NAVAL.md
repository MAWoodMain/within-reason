# Pelagic sea and air combat

These [Assembly](../mutators/units/zzz_pelagic_commander/) trials measure how much of a formation survives a head-on engagement. They bypass construction, scouting routes and field repairs. A ship with half its health left contributes half its metal cost. Each result is the Assembly's surviving percentage of its initial metal minus the opponent's, in percentage points. A positive margin at the time limit can occur while both fleets are still fighting.

## Reproduce

Use a local BAR installation with Supreme Isthmus v2.1 and Full Metal Plate 1.7. Build the workspaces first. The verifier creates a fresh profile under `.test-sandbox/` for every run. Run one at a time.

```sh
npm run build
node scripts/verify-factions.mjs --pelagic-naval --seed=41
node scripts/verify-factions.mjs --pelagic-naval --seed=83
node scripts/verify-factions.mjs --pelagic-air
```

### Open water

The [naval observer](../scripts/verify-pelagic-naval.lua) compares six formations against Armada, Cortex, Legion, Dust Column and the Order. The Mudskipper meets light submarines, frigates and destroyers. The Angler hunts light submarines, the Hammerhead meets submarine hunters and the Dreadnought exchanges broadsides with battleships. A Mudskipper mirror checks whether two skimming hulls can engage each other. Four repetitions per pairing give 124 encounters.

The observer reads actual metal prices from Recoil and chooses whole units within 6% of the cheaper fleet. Line widths match across sides. Four separate bays run concurrently, with a check for crossfire. The two lines switch ends and creation order at each distance. Unspotted approaches start 330 and 710 elmos apart, with three seconds before opening fire. The battleships start 630 and 880 elmos apart with mutual spotting, hold broadside for 18 seconds, then close. A trial ends four seconds after one line falls or at 60 seconds, whichever comes first. First hit times of −1 flag a side that never dealt weapon damage. The harness rejects encounters without contact.

### Air

The [fighter observer](../scripts/verify-votive-dogfights.lua) flies the Ray against five basic fighters and the Osprey against six advanced fighters, including both Legion choices. Each matchup uses spacings of 48 and 84 elmos, gaps of 1,240 and 2,320 elmos and both approach directions. The 88 sorties each last 16 seconds and run separately. Crashing aircraft score zero. Whole squadrons cost within 1% of the Assembly formation. These results cover dogfighting only. Bombers, anti-air batteries and carrier deployments need separate checks.

## December 2026 results

Recoil 2026.09.03 and BAR test-32317-cc6cdd6. Each table cell is the mean survival margin in percentage points. The fighter pass used seed 1. Legion has two advanced interceptor choices.

| Fighter | Armada | Cortex | Dust | Order | Legion | Legion alternative |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Ray | +23.9 | +25.2 | +4.7 | −3.3 | −25.5 | |
| Osprey | +8.2 | +4.9 | +25.6 | −3.9 | +8.4 (Ajax) | −10.0 (Venator) |

The Ray led all 16 sorties against Armada and Cortex yet lost all eight against Legion's cheaper fighters. The Osprey's strongest result came against Dust's Needle, which also struggled in [the Order's trials](NORMAL_FACTION_BALANCE.md#air-and-naval-checks). We left the fighters unchanged. The Ray's opposite results against the three stock foes make a blanket reduction risky. Check the Ray against guarded bombers and include other fighter costs before changing it.

### Naval tuning

We ran three passes at seed 41. Each cell below averages 20 encounters across the five opponents. The four mirror fights are separate. The initial Mudskipper averages hide a major targeting fault. The Jackal and Dredger had collision boxes above the waterline and took no torpedo hits in eight encounters, giving the Assembly a margin of −100 points. The other four destroyer matchups all favoured the Assembly by at least 61 points.

| Formation and target | Initial | First adjustment | Second adjustment |
| --- | ---: | ---: | ---: |
| Mudskipper vs light subs | +81.4 | +33.6 | +7.2 |
| Mudskipper vs frigates | +4.9 | −7.0 | −16.0 |
| Mudskipper vs destroyers | +36.6 | +59.6 | +10.8 |
| Angler vs light subs | +99.5 | −18.6 | −8.2 |
| Hammerhead vs hunters | +73.9 | +21.9 | +6.9 |
| Dreadnought vs battleships | +29.4 | +19.8 | +19.8 |

- **Mudskipper.** Use the deck gun against hulls whose collision volume sits entirely above the waterline. That brought back return fire against Dust. Initial torpedo damage dropped from 170 to 115 against surface ships and from 200 to 45 against submarines. Destroyers and submarines still struggled, so the next pass used 70 against heavy ships, 36 against submarines and 120 against other surface targets. Deck gun damage against light and heavy ships dropped from 125 to 82 and 43 respectively. Frigates can now counter the tank in an open-water fight.
- **Angler.** Permanent sonar stealth prevented any opponent from landing a weapon hit across all 20 encounters. The Angler now gives away its position to sonar for five seconds after firing. All five opponents hit back. After the resulting losses we raised base torpedo damage from 241 to 260. The tests use no decoys.
- **Hammerhead.** Its heavy armour made it too efficient against submarines. Torpedo damage against submarines dropped from 601 to 210 then 185. The first adjustment also reduced surface damage from 510 to 350. The hunter trials directly measure only the submarine change.
- **Dreadnought.** Reducing damage from 1,070 to 950 per naval shell kept the lead over slow battleships while narrowing the Cortex gap. Legion's shorter range is a major disadvantage in the spotted 880-elmo starts. Check mixed fleets with screening ships before a further reduction.

### Independent seed check

Using the second adjustment at seed 83, every side landed a hit in all 124 encounters. Eight fights still had ships on both sides after 60 seconds. The four mirrors averaged +1.3 points. Every other cell below averages four encounters.

| Formation and target | Armada | Cortex | Legion | Dust | Order |
| --- | ---: | ---: | ---: | ---: | ---: |
| Mudskipper vs light subs | +1.5 | +0.4 | −22.6 | +24.5 | +42.5 |
| Mudskipper vs frigates | −20.1 | −7.1 | −26.1 | −14.0 | −12.5 |
| Mudskipper vs destroyers | −0.2 | +25.6 | −22.1 | +18.4 | +29.3 |
| Angler vs light subs | −2.6 | −17.0 | −0.3 | +16.4 | −31.4 |
| Hammerhead vs hunters | −15.3 | +4.7 | +9.5 | −1.7 | +40.8 |
| Dreadnought vs battleships | −2.5 | +16.9 | +51.2 | +6.2 | +23.3 |

Across the four naval passes we measured 496 encounters including 16 mirrors. Only the last two passes use the final tuning. The Order's submarines still struggle against amphibious armour, yet its Diver holds a strong lead over Anglers. The Dreadnought's advantage over Legion also persisted. Both seeds use the same open-water lanes, so these results say little about defended beaches, different player tactics or full-game win rates.

### Beach assaults

The [shore test](../scripts/verify-pelagic-coast.lua) runs on both sides of the central isthmus. Repeat each command from the same build used for the fleet trials.

```sh
node scripts/verify-factions.mjs --pelagic-coast --seed=41
node scripts/verify-factions.mjs --pelagic-coast --seed=83
```

Eleven Mudskippers start 480 elmos offshore, drive across the surf and fight inland against a stationary line of tanks. The test follows the shoreline at 64-elmo intervals, using the [ground trial's armour formations](../scripts/verify-votive-matchups.lua). The Assembly spends 2,420 metal against 2,350–2,475. Defenders line up either 144 or 368 elmos inland. Each cell below averages the surviving percentage-point margin over both approaches and both seeds.

| Defender position | Armada | Cortex | Legion | Dust | Order | Mean |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 144 elmos inland | +2.5 | −4.5 | −23.2 | +12.5 | −12.1 | −5.0 |
| 368 elmos inland | +10.1 | +10.1 | +9.8 | +18.5 | −0.3 | +9.6 |

Of 440 Mudskippers, 438 reached land in dry configuration. Every group dealt damage after switching to its land weapon. Defenders hit the attackers while afloat in all 20 close deployments and nine of the 20 inland deployments. Legion held the strongest close line. The Assembly did better when defenders gave it room to land.

Both sides still had survivors at 65 seconds in all 40 completed trials. These snapshots measure a forced landing against stationary tanks. They leave out fortifications, pursuit, naval support and whether the attackers could hold the beach. An interrupted attempt at seed 83 was discarded and rerun in full.
