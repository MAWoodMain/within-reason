# The Pelagic Assembly on dry land

The Assembly won three games, lost five and timed out twice after tuning. Before the change it won two and lost eight. The revision helped most against Armada and Cortex. The Assembly still lost all four games against the other custom factions. Keeping the higher metal costs preserves its dry-land disadvantage.

## Mirrored results

Each cell gives the Assembly’s result and elapsed seconds. West and east identify the Harbourmaster’s starting side. The 20 matches and four stock controls used Full Metal Plate 1.7, Recoil 2026.09.03, Beyond All Reason test-32317-cc6cdd6 and seed 101.

| Opponent | Original west | Original east | Revised west | Revised east |
| --- | ---: | ---: | ---: | ---: |
| Armada | Loss 590.4 | Loss 591.5 | Loss 824.9 | Timeout 900.0 |
| Cortex | Loss 555.4 | Loss 701.8 | Timeout 900.0 | Win 782.4 |
| Legion | Win 485.4 | Win 440.8 | Win 425.1 | Win 411.3 |
| Dust Column | Loss 401.3 | Loss 644.7 | Loss 568.0 | Loss 624.5 |
| Order of the Last Toll | Loss 353.7 | Loss 382.7 | Loss 415.8 | Loss 413.5 |

The revised Slipway finished at 62.1 seconds on average, down from 67.9. The first Mudskipper finished at 118.9 seconds instead of 127.1. The first two waves still had the same cumulative production at 150 and 240 seconds, but by 330 seconds the Assembly had produced two extra tanks in every game. Its total vehicle investment at that point rose from 2,904 to 3,344 metal, close to Armada’s 3,406.

Other work changed the generated archives between some launches. We compared the contents. The baseline varied in naval tuning, sound and text. The revised archives differed only in translations. The costs, build orders and land weapons used here stayed fixed within each pass.

## How to reproduce the campaign

Use the local Recoil installation with Full Metal Plate 1.7 and the [Standard testing setup](NORMAL_FACTION_BALANCE.md#reproduce-a-pass). Each game gets its own isolated profile under `.test-sandbox/`. The first command after the build plays the ten revised games. The final command reproduces the four stock controls.

```sh
npm run build
node scripts/normal-campaign.mjs --home=pelagic --seed=101
node scripts/normal-campaign.mjs --home=armada --seed=101
```

Select one pair by adding, for example, `--away=order` to the Pelagic command. To inspect a single game from the east, run `node scripts/verify-factions.mjs --normal-campaign pelagic order --reverse --seed=101`. Omit `--reverse` to start in the west. The driver writes one JSON record per game including the pack name, start positions, factory and first tank times, unit counts, metal invested in vehicles, losses, first damaging contact and final result.

## What the controller tests

[The observer](../scripts/normal-campaign.lua) checks that each team starts with exactly one commander of the expected faction. For a custom opponent it sets the test-only NullAI seat’s commander choice before BAR spawns units. Both commanders build three extractors, a solar generator and a factory, then expand power and mining before assisting production. They pay normal build costs. The Slipway queues one Sandcrab and then Mudskippers. Each opponent uses its own scout and main-line tank.

The commanders start 4,096 elmos apart. Both armies depart at 150 seconds and send fresh units every 90 seconds. Units advance toward the opposing start and focus the enemy commander on sight. Games require production on both sides and damaging contact. Recoil decides victory by commander death. A game still running after 900 seconds counts as a timeout. The end-of-game cleanup can increase reported losses.

The map removes water transitions and the need to seek out metal spots. The controller cannot switch plans, reclaim wrecks or exploit the Harbourmaster’s manual weapon. Use this test to compare the cost and timing of dry openings. A pair of games cannot establish a faction's multiplayer win rate.

## Why the opening changed

The original Slipway finished at 67.9 seconds on average. The first Mudskipper followed at 127.1 seconds, leaving too little time for the second to join the 150-second wave. The Assembly fielded 264 metal in every first wave against Armada’s 481, Cortex’s 496, Legion’s 323, Dust Column’s 490 and the Order’s 529. At 330 seconds the Assembly had built 2,904 metal in vehicles every time. Only Legion fielded less, at 2,723.

The revision lowered the Slipway’s energy cost from 1,800 to 1,550 and build work from 6,900 to 6,200. Its construction speed rose from 165 to 175. Each Mudskipper now consumes 2,120 energy instead of 2,360. Metal costs, land speed and dry weapon damage stayed fixed. To reproduce the baseline, restore those four values in [the buildings](../mutators/units/zzz_pelagic_commander/units/zzz_pelagic_buildings.lua) and [mobile units](../mutators/units/zzz_pelagic_commander/units/zzz_pelagic_mobile.lua) before running the same command.

## Opening costs and stock controls

Before tuning, three extractors, a solar generator and a Slipway cost the Assembly 1,022 metal, 3,450 energy and 15,400 units of build work. Armada pays 895 metal, 3,050 energy and 13,700 units of build work for its corresponding opening. The revision brings the Assembly’s energy and build work to 3,200 and 14,700, retaining a 14% metal premium before the Assembly’s first unit, even on a metal map.

In four same-seed stock control games Armada defeated Cortex at 703.9 and 538.8 seconds and Legion at 376.8 and 399.2 seconds, west then east. The first Armada tank finished at 112.5–113.1 seconds, Cortex at 116.6–117.1 and Legion at 131.7–131.9. These controls illustrate how strongly a single opening can favor one faction.

## Launch checks

An early trial caught a dry-map production failure. The Slipway displayed the Mudskipper button but BAR rejected the orders. The Sandcrab left the yard successfully while the factory queue emptied. We exempted the amphibious hovercraft from BAR’s water-only filter and added a check for the queued tank. Setup failures, diagnostic runs and the pilot with a missing impact sound warning are excluded from the results.
