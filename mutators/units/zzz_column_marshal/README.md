# Dust Column

[Illustrated faction guide](../../../docs/DUST_COLUMN.md) · [Your first match](../../../docs/DUST_COLUMN.md#your-first-match) · [Compare openings](#opening-routes) · [Model gallery](#art-and-verification) · [Back to Custom Factions](../../../README.md#custom-factions)

## Take command

In Standard, Hell Raptors, Glasswake or Scavenger Siege, enable **Dust Column** under **Extra factions**. Choose **Dust** in the pregame picker, or **Dust Column** if both extra factions are enabled. Standard supports Quick Start. Standard and Scavenger Siege support [Tier Start](../../../README.md#tier-start). Bots and **Random** use stock factions.

Enable Legion in the game options to play alongside Armada, Cortex and Legion. Leave the separate **Dust Column** group under **Custom Units** off to keep its production exclusive.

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

Use these scenarios individually. The last two open a window. Leave the game in control until it exits.

```sh
npm run verify:factions -- --opening
npm run verify:factions -- --solar
npm run verify:factions -- --duels
npm run verify:factions -- --focus
npm run verify:factions -- --ballistics
npm run verify:factions -- --mixed
npm run verify:factions -- --coast
npm run verify:factions -- --pushes
npm run verify:factions -- --classic
npm run verify:factions -- --grid
```

Measured on Full Metal Plate 1.7 with Recoil 2026.09.03 and BAR test-32317-cc6cdd6. Both openings start with 1,000 metal and 1,000 energy. The Marshal builds three extractors, two solar panels and a Barracks. After training the Worker, Rebel and RPG Trooper, expand to eight extractors and six panels. Order the Worker to build an Arsenal. In the second run the Marshal adds four panels before assisting the Worker.

| Opening | Arsenal | Engineer out | Marauder out | End income, metal / energy per second | Estimated energy pressure |
| --- | ---: | ---: | ---: | ---: | ---: |
| Assist immediately | 4:40 | 5:20 | 5:50 | 21 / 150 | 135 s |
| Four more solar panels | 4:51 | 5:08 | 5:27 | 21 / 230 | 3 s |

The extra panels delay the Arsenal but get the Marauder out 23 seconds sooner. Energy pressure samples low reserves and unsatisfied demand every five frames. Production orders are mostly serial, with no injected income or instant construction. Metal spot yields will differ on other maps.

See the [Standard faction trials](../../../docs/NORMAL_FACTION_BALANCE.md) for the latest ground changes. The following combat and opening measurements predate the Scorpion and Angry Mob adjustments.

### Collision and combat

The original pack added half a unit's height to an already elevated S3O midpoint. This left the bottoms of the Scorpion and Marauder collision boxes 16 units above ground. The ballistics test runs 48 shooting lanes and checks the bottom of all 16 legacy models plus the Worker and Engineer. At 310 range, corraid scored 58/58 full hits on a stationary Scorpion. At 365 range, correap scored 87/87 on a stationary Marauder. The raised controls scored zero full hits at these distances, dealing only 37% and 32% of nominal damage. The correction changes collision offsets only.

The duels and focus tests mirror seven formations with metal budgets within 4%, clear sight and no outside assistance. Each cell reports two trials after the collision correction. Percentages are the winner's remaining health divided by its starting formation health.

| Matchup | Nearest enemy | Focus fire |
| --- | --- | --- |
| 5 Technicals vs 5 corgator | corgator 35–36% | corgator 56–60% |
| 5 Scorpions vs 4 corraid | corraid 34–35% | corraid 33–39% |
| 8 Marauders vs 5 correap | Marauders 24–26% | correap 7% once, one timeout |
| 3 Iron Caravans vs 8 corkarg | corkarg 57% | corkarg 60% |
| 8 Kilns vs 9 armvang | armvang 10% | armvang 34% |
| 4 Quad Cannons vs 3 armbrawl | Quad Cannons 35–36% | Quad Cannons 22–45% |
| 2 corsent vs 3 armbrawl | corsent 71–84% | corsent 76–84% |

Before the correction the Scorpions and Marauders won all four trials each with 51–64% and 70–75% health left. In the new focus-fire timeout, both sides had one vehicle left at 100 seconds, with 1% vs 5.8% formation health.

### Mixed forces and naval strikes

The mixed test uses normal vision and fight orders. Each composition starts 320 and 1,120 units apart, with sides swapped for each distance. Against the same Cortex formation at each tier, the Dust armor formations won 0/4 at T1, 4/4 at T2 and 0/4 at T3. The three mixed variants lost all twelve trials. At T2, replacing three Marauders with four Rocket Buggies dropped the average surviving metal margin from +26 to −35 percentage points at close range and +25 to −53 at long range. Survivors count in proportion to remaining health. These frontal attacks do not measure kiting, flanking or repairs.

The coast test runs four 40-second attacks on stationary Cortex battleships on Supreme Isthmus v2.1. Without an escort, the Gull and Titan dealt 41.25 and 29.68 damage per second per 100 metal. With a corarch escort, the Gull died before landing a hit and the Titan scored one hit before dying. Test larger bombing groups and moving targets before adjusting the Gull.

### Five-faction vehicle openings

The pushes test starts five normal economies with two local clients. Each commander builds four extractors, six solar generators and a vehicle factory. The factory queues a scout followed by tanks. At minutes 2, 3, 4 and 5 the test records completed vehicles. It then recreates those forces in isolated, mirrored lanes and gives fight orders with normal vision. Each snapshot produces eight fights, one from each side against each of four opponents. The scripted force mix is fixed and reflects differences in production cost. The two clients report the same simulation.

| Faction | First tank | Tanks at minutes 2 / 3 / 4 / 5 | Completed vehicle metal at 5 minutes |
| --- | ---: | --- | ---: |
| Armada | 103.33 s | 1 / 4 / 7 / 10 | 2,281 |
| Cortex | 106.17 s | 1 / 3 / 6 / 9 | 2,141 |
| Legion | 119.17 s | 1 / 3 / 5 / 7 | 2,123 |
| Order | 122.00 s | 0 / 3 / 6 / 9 | 2,244 |
| Dust Column | 123.67 s | 0 / 4 / 8 / 12 | 2,340 |

Dust won two of 32 fights, both against the Order at two minutes when its 120-metal Technical faced a 39-metal Courier. It lost all 24 fights with tanks present. Even the largest five-minute army by metal struggled in direct engagements. Compare a tank-first opening without the Technical and test flanking before adjusting Scorpion cost or firepower. The mirrored results describe this one opening on open ground. They are not estimates of multiplayer win rates.

### Rendered menus

The classic and grid tests select the Marshal, Barracks and Worker in LuaUI, issue build orders and check construction progress. Each checks the F9 reporter for faction errors and saves four PNG captures under the isolated profile's screenshots directory. These tests use engine selection and order APIs without physical mouse input. See the [faction guide](../../../docs/CUSTOM_FACTION_AGENT_GUIDE.md#keep-basic-buildings-easy-to-find-in-both-menus) for the two menu configurations.
