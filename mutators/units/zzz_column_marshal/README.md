# Dust Column

In a Standard lobby with Tier Start off, enable Dust Column under Extra factions and select it on your player slot. Enable Legion in the game options for four sides in one match. Leave the standalone Dust Column unit group off to keep its production exclusive. Random and bots use stock factions.

## Opening routes

Start with metal extractors and energy. The Marshal has a custom rig and uses BAR commander mechanics. A Field Worker expands your build menu. The 85 reachable units and buildings include 15 existing Dust Column designs and a private version of the original Worker.

| Route | Start | Next step |
| --- | --- | --- |
| Ground | Barracks or Motor Pool | Train a Field Worker, then build an Arsenal for advanced troops and Siege Engineers. |
| Heavy | Siege Engineer | Build the Foundry to produce Iron Caravans, Kilns and Skywardens. |
| Air | Airstrip | Move troops with a Lifter. A Worker or flying constructor can build the Aerodrome. |
| Sea | Wharf | Train a construction tug to build the Drydock in deep water. |
| Strategic | Siege Engineer | Add advanced extraction and power, the Mirage plasma shield, Umbrella missile defense and SCUD Storm. Provide storage for the howitzer's 1,900 energy per shot. |

## Art and verification

[Marshal](source/marshal.jpg) · [Engineer](source/engineer.jpg) · [Factories](source/camps.jpg) · [Base](source/base.jpg) · [Support](source/support.jpg) · [Heavy armor](source/heavy.jpg) · [Airfields](source/airfields.jpg) · [Aircraft](source/air.jpg) · [Shipyards](source/shipyards.jpg) · [Fleet](source/navy.jpg) · [Strategic buildings](source/strategy.jpg)

The game uses the committed exports. To rebuild them, run these commands in this folder with Python, Pillow and the existing Dust Worker mesh tools available.

```sh
for name in marshal engineer camps airfields shipyards support heavy strategy air navy base localize check
do
  python3 -B "source/$name.py" || exit 1
done
```

See the [faction integration guide](../../../docs/CUSTOM_FACTION_AGENT_GUIDE.md) for registration and compatibility. Run the following from the repository root with Recoil, stable BARb, an indexed BAR game, Full Metal Plate 1.7 and Supreme Isthmus v2.1 available locally.

```sh
npm run verify:factions
for test in picker roster combat air sea strategy
do
  npm run verify:factions -- "--$test" || exit 1
done
```

The first two runs check all four spawns, then issue real factory orders. The picker run switches from Cortex using the pregame message. Ordinary starting resources last through the first Rebel. Later tests supply resources or accelerate construction. The roster check walks the production tree and samples income. Combat measures hits against selected targets. Air and sea exercise factories, transport, construction, sonar and weapons. Strategy checks converters, shield charge, interceptor stockpiling and Foundry production. These are headless regression tests. Competitive balance and the rendered multiplayer experience need human playtesting.

## Playtest baseline

Use these scenarios individually. Only the last one opens a window. Leave the game in control until it exits.

```sh
npm run verify:factions -- --opening
npm run verify:factions -- --solar
npm run verify:factions -- --duels
npm run verify:factions -- --focus
npm run verify:factions -- --grid
```

Measured on Full Metal Plate 1.7 with Recoil 2026.09.03 and BAR test-32317-cc6cdd6. Both openings start with 1,000 metal and 1,000 energy. The Marshal builds three extractors, two solar panels and a Barracks. After training the Worker, Rebel and RPG Trooper, expand to eight extractors and six panels. Order the Worker to build an Arsenal. In the second run the Marshal adds four panels before assisting the Worker.

| Opening | Arsenal | Engineer out | Marauder out | End income, metal / energy per second | Estimated energy pressure |
| --- | ---: | ---: | ---: | ---: | ---: |
| Assist immediately | 4:40 | 5:20 | 5:50 | 21 / 150 | 135 s |
| Four more solar panels | 4:51 | 5:08 | 5:27 | 21 / 230 | 3 s |

The extra panels delay the Arsenal but get the Marauder out 23 seconds sooner. Energy pressure samples low reserves and unsatisfied demand every five frames. Production orders are mostly serial, with no injected income or instant construction. Metal spot yields will differ on other maps.

Each combat scenario mirrors seven formations. Teams have metal budgets within 4%, clear sight and no outside assistance. The first test targets the nearest enemy. The second focuses one enemy at a time. The ranges below cover the winning side's remaining health as a share of the entire formation's starting health across all four trials.

| Matchup | Winner in all four trials | Remaining health |
| --- | --- | ---: |
| 5 Technicals vs 5 corgator | corgator | 35–58% |
| 5 Scorpions vs 4 corraid | Scorpions | 51–64% |
| 8 Marauders vs 5 correap | Marauders | 70–75% |
| 3 Iron Caravans vs 8 corkarg | corkarg | 56–62% |
| 8 Kilns vs 9 armvang | armvang | 10–34% |
| 4 Quad Cannons vs 3 armbrawl | Quad Cannons | 15–52% |
| 2 corsent vs 3 armbrawl | corsent | 77–85% |

These results flag the Marauder's strength and Iron Caravan's vulnerability for mixed-army testing. The Technical's speed, different factory investments, terrain, repair, scouting and raiding are outside this comparison. No combat values were changed in this pass.

The graphical test selects the Marshal, Barracks and Worker in LuaUI, reads their visible grid cells, issues orders using those IDs and checks actual construction progress. It also checks the F9 reporter for faction errors and saves four PNG captures under the isolated profile's screenshots directory. It exercises the engine's selection and order APIs without physical mouse input.
