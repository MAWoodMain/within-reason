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
