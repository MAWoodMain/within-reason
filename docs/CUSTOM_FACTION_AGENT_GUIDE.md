# Adding a playable faction

When designs, costs or media change, [refresh the Field guide](FIELD_GUIDE.md#refresh-the-catalog) and check the affected entries in the lobby browser.

For repeated Standard matchup tests, see the [faction balance plan and results](NORMAL_FACTION_BALANCE.md).
Read [AGENTS.md](../AGENTS.md) and [the custom unit guide](CUSTOM_UNIT_AGENT_GUIDE.md) first. Use a separate worktree for each faction. Start from the latest origin/master and keep each faction on its own branch. Never work directly on another faction's branch.

## First playable milestone

1. Pick a stable, unique English side name and a short namespace. Use letters and spaces for the name. The script side read by Recoil can stop at 31 bytes. Keep that prefix unique. The shared faction gadget can recover an unambiguous long name. Use the prefix zzz_ followed by your namespace for every new unit ID, script, gadget, texture, model, build picture and configuration file. Unit names and VFS paths are global across the whole match. Give the commander a distinctive build picture.
2. Create a commander pack under `mutators/units/zzz_<slug>_commander/`. Follow [Dust Column's manifest](../mutators/units/zzz_column_marshal/unit.json). The manifest ID and primary UnitDef key must match the folder. Keep the manifest group as `Factions` and omit stock builders. Add a commander translation in language/en. Never include modinfo.lua, sidedata.lua or a copy of the faction gadget.
3. Append one record to CUSTOM_FACTIONS in [shared/src/gameModes.ts](../shared/src/gameModes.ts). For a new, self-contained faction the registration looks like this.

   ```ts
   { name: 'Example', commander: 'zzz_example_commander', group: null },
   ```

   Use a string for group only when importing a pre-existing catalog group. Dust Column imports its standalone Dust Column group. The composer automatically bundles Standard members without granting their build buttons to stock factories. A player explicitly enabling an individual unit still shares it. An empty named group fails composition. Never use the commander manifest group as the import group.
4. Start with a commander, energy and metal production, a factory, a builder and an armed unit. Declare private units in the commander folder's units/ files. Each Lua file returns a table keyed by UnitDef name. Use a named build plan like [Dust Column's](../mutators/units/zzz_column_marshal/gamedata/zzz_column_plans.lua). Check every VFS.Include path in a match with only your faction enabled. Keep authoring scripts and contact sheets in source/. [Map the buildings for both menus](#keep-basic-buildings-easy-to-find-in-both-menus) as you add them.
5. Preserve commander semantics. See [the Marshal](../mutators/units/zzz_column_marshal/units/zzz_column_marshal.lua) for inheriting a fresh stock UnitDef. Set customparams.wr_faction to the exact side name, keep iscommander and commander armor, replace buildoptions and match the script's pieces to the model. Give private variants their own keys so stock and shared builders stay unchanged. Supply the names and descriptions of secondary UnitDefs in a distinct file under mutators/features/factions/language/en. Do not overwrite another pack's translations.
6. [Register the PvE modes and Tier Start base](#pve-and-tier-start). Start with a normal Standard opening and enable the new button under Extra factions. Select the new side in the pregame picker after launch. Enable Legion and Dust Column too. Test your faction alone and with every registered extra commander and all three stock factions in the same game. Keep the optional shared unit groups off for the isolation test.

## Shared integration points

- The commander ID in enabledCustomUnits is the opt-in and persists in presets. enabledFactions and FactionChoice derive from the registry. The web and desktop lobby shows an On/Off button per registered commander in [CustomUnitsPanel](../web/src/features/lobby/settings/CustomUnitsPanel.ts). Keep player selection in the pregame picker.
- RoomManager accepts stock lobby sides and clears stale custom selections before launch. Replay sanitization recognizes registered names. Bots and Random retain stock behavior. Supply the Quick Start mapping below for every faction. Test with Commander Drones and Evolving Commanders off. Those optional rules rely on stock IDs and require separate integration. This path does not add AI strategies or independent offline/LAN support.
- The [unit composer](../server/src/mutators/unitComposition.ts) assembles one deterministic archive, preserving Armada, Cortex, Random and Legion in that order before appending enabled sides in registry order. Never rely on a fixed custom side index. Identical asset paths with different contents are an error.
- [The synced gadget](../mutators/features/factions/luarules/gadgets/zzz_wr_factions.lua) supports existing start scripts, adds commanders to validStartUnits and handles human changeStartUnit messages until GameStart. Keep the stock spawn process. Spawning a second commander breaks game-end and commander tracking.
- With one extra faction, the composer supplies the native BAR picker's three-letter zzz translation using the first word of the faction name (skipping a leading The) and the commander's catalog description. With multiple extras the composer ships [a paginated picker](../mutators/features/factions/luaui/widgets/gui_factionpicker.lua) instead. It reads full names from wr_faction and uses the same start-unit messages as BAR. Keep zzz translations out of individual packs. Check every faction has a distinct commander icon.

## PvE and Tier Start

| Lobby | Commander manifest mode | Other unit packs | Starting base |
| --- | --- | --- | --- |
| Standard | `standard` | Host can share individual units | Normal, Quick Start or Tier Start |
| Hell Raptors | `siege` | Registered factions plus built-in T3 and T4 economy | Western defense with the mode’s starting resources |
| Glasswake | `glasswake` | Only registered factions | Central defender zone |
| Scavenger Siege | `scav` | Also accepts Standard units | Normal or Tier Start |

Set `"modes": ["standard", "siege", "glasswake", "scav"]` on the commander manifest. Keep the commander ID in [CUSTOM_FACTIONS](../shared/src/gameModes.ts) and keep the rest of the private roster inside the pack or its imported Standard group. The [mode filter](../shared/src/gameModes.ts) checks registration as well as the manifest for Hell Raptors and Glasswake. Do not expose individual troops in those modes. Tower Defense and MOBA use separate rosters. [Arms Race](../README.md#arms-race) uses stock factions only.

Use the lobby’s Extra factions switches to enable a pack, then choose the commander in game. BAR can keep the original stock side in the start script after the player changes factions. Read the live commander UnitDef for faction-specific behavior. Keep `customparams.iscommander` intact so Glasswake counts each defender, and check the appropriate RaptorsAI, ScavengersAI or Glasswake enemy team still starts. Leave each mode’s map, opponent and victory rules intact.

### Register a Tier Start base

Add one `registerFaction` call in [zzz_tier_start_config.lua](../mutators/features/tier-start/luarules/configs/zzz_tier_start_config.lua). The Union uses separate advanced bot and vehicle factories, while the Column and Order share one advanced factory across both branches. Update the registration whenever a builder, factory or economy building changes. Hell Raptors also uses this registry to give advanced constructors shared economy buildings and T3 factories the Apex constructor. Its opening stays unchanged.

1. Supply a unique key and the exact lower-case commander ID. The key indexes the factory and constructor tables. Missing registrations otherwise fall through to Armada. Never use a common `zzz_` prefix to identify a faction.
2. For each of `bots`, `vehicles` and `air`, list T1, T2 and T3 factories in order and set `builder` to the advanced constructor. Shared T2 ground factories are fine. The T3 factory also starts at T4. For `sea`, list the T1 and T2 shipyards and an underwater or naval builder. Test actual production and exit lanes. Auto and landlocked Sea fallback use these same branches.
3. The [Apex constructor](../mutators/units/zzz_eco_t3_constructor/luarules/gadgets/zzz_eco_t3_constructor_buildopts.lua) copies the faction’s T2 Bots builder menu when Tier Start is bundled. Make sure that builder can reach the T3 factory. Tier Start also keeps the branch’s T2 builder when Apex is enabled. Check the Apex menu after switching away from a stock side.
4. Supply both land and water tables with `mex`, `power`, `converter`, `nano` and combined `storage` UnitDef names. Match `energyMake` and `metalStorage` to the actual reactor output and depot capacity. The helper uses these numbers to size the base before economy scaling. For water, set `converters` to the desired count at 1×. The gadget caps total converter draw at 80% of actual power and starting resources at 90% of storage. Verify metal and energy income, stockpiles and placement on a metal map and a map with individual deposits.
5. Test coastal and submerged starts. Shore bases use land economy with floating nanos. Dust Column borrows the Armada floating nano because it lacks its own. Document any intentional substitutions. Shared T3 and T4 economy upgrades take priority when enabled. Follow the [Tier Start guide](TIER_START_GUIDE.md) for new tiers or different storage and production layouts.

### Verify deployment

After building, run the stock verifier and the two-client checks with a local BAR installation. The faction checks use Full Metal Plate 1.7 and Supreme Isthmus v2.1 and keep engine writes inside `.test-sandbox/`.

```sh
npm run verify:tier-start -- --require-engine
for scenario in siege glasswake scav t2 t3 t4 sea coast; do
  npm run verify:factions -- --starts="$scenario" || exit 1
  npm run verify:factions -- --starts="$scenario" --union || exit 1
done
```

The two clients start on stock sides and select the Order and Dust Column using the packaged picker. Use `--union` to select the Foreman or `--pelagic` for the Harbourmaster in place of the Order. The Scavenger Siege check includes T3. Standard covers T2 ground, T3 air, T4 ground with Apex and both submerged and shore-based T2 shipyards. Extend [the harness](../scripts/verify-factions.mjs) and [deployment observer](../scripts/verify-faction-starts.lua) with a pairing that selects your new commander and checks the actual starting units. Run the new faction alone as well, since a single extra uses BAR’s native picker. Test enabling both factions rapidly, changing tier, disabling a faction and clearing shared units. Verify the mode archive still contains the mode gadgets and only the requested commanders. Recheck balance separately from these short deployment tests.

## Quick Start and switching factions

Keep Tier Start off for these tests. The Standard lobby enables factions for the whole room. Players choose in the game before pressing Ready. Quick Start uses the host's selected mode and budget. Tier Start still overrides it in games that use Tier Start.

Add `gamedata/zzz_<slug>_quick_start.lua` inside the commander pack. Return a table keyed by the exact commander ID. BAR uses these eight building roles to plan openings on land, at sea, on metal maps and in different wind conditions.

```lua
return {
    zzz_example_commander = {
        mex = "zzz_example_mex",
        windmill = "zzz_example_wind",
        solar = "zzz_example_solar",
        tidal = "zzz_example_tide",
        converter = "zzz_example_converter",
        floatingConverter = "zzz_example_sea_converter",
        landEnergyStorage = "zzz_example_storage",
        waterEnergyStorage = "zzz_example_sea_storage",
    },
}
```

- Include each mapped unit in the commander's build options. Check actual placement on both terrain types. A structure that works on land and underwater can fill both versions of a role, as in [Dust Column](../mutators/units/zzz_column_marshal/gamedata/zzz_column_quick_start.lua). The [Order](../mutators/units/zzz_votive_commander/gamedata/zzz_votive_quick_start.lua) uses separate storage buildings.
- Mark opening factories with `customparams.quickstart_discountable = true`. Leave later factories unmarked. BAR computes the global discount using the cheapest marked factory. Check how adding a cheaper factory affects every faction. Test that the second factory is charged at full price.
- The server reads the selected BAR version's Quick Start settings from its installed Rapid package. The composed archive augments the commander table for the simulation and the preview. Keep stock budgets, sequences and placement logic in BAR. Missing package data must be resolved before launching a Quick Start economy.
- The [pregame queue widget](../mutators/features/factions/luaui/widgets/zzz_wr_faction_queue.lua) uses the classic menu mappings below to translate manually placed structures. When players switch factions it keeps the position and facing of matching buildings, removes unavailable orders, and regenerates automatic suggestions if enabled. Use consistent Armada counterparts across factions.

Run these checks after building. The preview opens a rendered window. Leave it in control until it exits.

```sh
for scenario in start combined discount sea; do
  npm run verify:factions -- --quick-"$scenario" || exit 1
  npm run verify:factions -- --quick-"$scenario" --union || exit 1
done
npm run verify:factions -- --quick-preview
```

The first check verifies role coverage for all registered custom commanders. The headless runs start two human clients as Armada and select Dust Column alongside the Order, the Union or the Pelagic Assembly through the picker. Compare economy, costs and refunds with three stock teams in normal and combined modes. The discount-only run orders two factories per custom commander. The sea run moves both human commanders to deep water on Supreme Isthmus before the opening budget is spent. The preview switches from Armada through Dust Column, the Order, the Pelagic Assembly and the Union to Cortex at one start point. It checks both generated buildings and a manually placed factory. Extend the [observer](../scripts/verify-faction-quick-start.lua) and [preview](../scripts/verify-faction-quick-preview.lua) to exercise your faction's own spawn and switches as well.

## Keep basic buildings easy to find in both menus

BAR has two build menus with different ordering rules. Check both when adding a faction or a building.

- **Grid menu** uses categories. Keep the commander's and constructors' `buildoptions` dense. Put basic economy and factories early within their categories so they appear on the home grid.
- **Build menu** is the classic flat grid. BAR looks up stock buildings in `luaui/configs/buildmenu_sorting.lua`. Unknown buildings otherwise fall back to internal IDs, so rearranging `buildoptions` alone leaves this menu out of order.

Create `gamedata/zzz_<slug>_buildmenu.lua` inside the commander pack. Return one table mapping each buildable structure to its closest vanilla counterpart. Use the same stock faction throughout for consistent ordering. Include advanced, air, naval, defensive and imported structures, even if only one constructor can build them. Here is a minimal example.

```lua
return {
    zzz_example_mex = "armmex",
    zzz_example_wind = "armwin",
    zzz_example_solar = "armsolar",
    zzz_example_barracks = "armlab",
    zzz_example_motor_pool = "armvp",
    zzz_example_airstrip = "armap",
}
```

See [Dust Column](../mutators/units/zzz_column_marshal/gamedata/zzz_column_buildmenu.lua) and [the Order](../mutators/units/zzz_votive_commander/gamedata/zzz_votive_buildmenu.lua) for complete examples. The [shared widget](../mutators/features/factions/luaui/widgets/zzz_wr_buildmenu.lua) discovers these files in the selected packs. It uses the running game's stock order and rearranges only mapped building slots in the classic menu. Use unit names instead of numeric positions. Factions with different rosters will have different absolute slots. Leave stock files and the shared widget alone when adding a faction.

After building, run both rendered checks in a graphical session.

```sh
npm run verify:factions -- --classic
npm run verify:factions -- --grid
npm run verify:factions -- --classic --union
npm run verify:factions -- --grid --union
```

The classic run loads all registered factions, checks their mappings against BAR and walks each commander's build tree for missing buildings. Both runs select the Dust Column Marshal and Worker, train a unit and start a Motor Pool. With `--union`, they give the team 6,000 starting energy for the menu check. The Foreman builds White Goods and trains a Tow Truck, which starts Small Appliances. The separate commander matches use normal starting resources. Inspect the screenshots under the printed isolated profile. Also select your own commander and land, air and naval constructors. Check their first page against the vanilla equivalent, switch builders and place a factory. Verify that stock menus have no extra buttons.

## Check hitboxes before tuning damage

Recoil adds collision offsets to the S3O midpoint. For a ground unit whose collision box should begin at ground level, set its vertical offset to half the collision height minus the model midpoint Y. A 33-unit box centered at 16.5 needs zero offset. Adding another 16 units can let a level shot pass under a tank and deal only splash damage. Check the world-space bottom in Recoil, then compare direct hits against a stationary stock target at short and long range. See [the Dust Column observer](../scripts/verify-column-ballistics.lua) for a raised control and inherited variants.

## Wreckages and reclaim parity

Every new faction must match stock BAR's wreckage economy (`dead` = 60% metal and resurrectable on normal kills, `heap` = 25% metal on overkill) so reclamation, resurrection, and battlefield rubble behave fairly against Armada, Cortex, Legion, and other custom factions.

- Add a pack-local helper such as `gamedata/zzz_<slug>_wrecks.lua` (see [Dust Column](../mutators/units/zzz_column_marshal/gamedata/zzz_column_wrecks.lua), [the Order](../mutators/units/zzz_votive_commander/gamedata/zzz_votive_wrecks.lua), and [Pelagic Assembly](../mutators/units/zzz_pelagic_commander/gamedata/zzz_pelagic_wrecks.lua)) that attaches `corpse = "DEAD"` with `dead` + `heap` using footprint-sized stock rubble models (`Units/arm1x1a.s3o`..`arm7x7a.s3o` and `arm1x1b.s3o`..`arm7x7d.s3o`), `blocking = false` on sea/sub/floating/hover/amphibious units, and `corpse = "ROCKTEETH"` on `objectify = true` walls.
- Leave `corpse` unset (and return `0` in `script.Killed`) **only** for BAR's intentional no-wreck roles: aircraft, nano turrets, T1 energy converters, kamikaze units, mines, and decoys. Do **not** strip `corpse`/`featuredefs` when wrapping stock strategic structures (`armamd`, `armsilo`, `armbrtha`, `armgate`, `armmmkr`) — attach faction-consistent `dead` + `heap` definitions instead.
- Never use `corpse = "HEAP"` alone on mobile units or buildings: BAR's post-processing clamps `_heap` features to 25% metal and disables resurrection regardless of the Lua `metal` field.
- In every shared LUS `script.Killed(recentDamage, maxHealth)`, guard `return 2` with `FeatureDefNames[UnitDefs[unitDefID].name .. "_heap"] ~= nil` (and return `0` when `wreckName == ""`) so commanders, walls, and heap-less inherited stock units (`armjamt`, `armfrad`, `armason`, `armsy`, `armasy`, `armcs`, `armacsub`) never lose their wreckage on overkill.
- Before hand-off, test every unit in the faction in isolated headless Recoil under both normal kills and heavy overkill to verify that every wreckable unit spawns a wreckage with expected metal and zero missing-model errors. See [the custom unit guide](CUSTOM_UNIT_AGENT_GUIDE.md#wreckages-corpse-featuredefs-and-scriptkilled) for the full schema.

## Acceptance checks

Run from the new worktree. Install workspace dependencies first. Use only isolated engine write directories inside .test-sandbox. Never edit a BAR installation.

```sh
npm run build
npm run typecheck
npm run validate:units
npm test
npm run verify:factions
npm run verify:factions -- --picker
npm run verify:factions -- --multiple
npm run verify:factions -- --union
npm run verify:factions -- --union --picker
npm run verify:factions -- --union --models
```

The first three faction checks exercise Dust Column on Full Metal Plate 1.7 with local BAR, Recoil and stable BARb. The picker test sends the selection message. The multiple test launches two isolated clients over loopback, adds a temporary self-contained commander to the process registry and runs a five-side game with three stock opponents. It checks both labels and sends picker clicks through the real widget using simulated drawing calls. Inspect the rendered client separately for spacing. The temporary faction never enters player matches.

For your new side, extend [the harness](../scripts/verify-factions.mjs) and its observer with the new commander ID, side, commands and expected spawns. Keep existing scenarios passing. For two custom humans, use distinct player/team records and confirm each team receives its own commander. Use actual production orders and check a builder can leave the factory. Verify menu reachability, income, weapon hits, naval placement and at least one advanced production route. Inspect infolog.txt for missing assets and Lua errors.

Extend [mutator tests](../server/tests/mutatorService.factions.test.ts) for private versus shared content and [room tests](../server/tests/customRoomApi.factions.test.ts) for Quick Start settings and launch. Cover independent toggles, delayed updates and in-game selection in [custom lobby tests](../web/tests/customLobby.test.ts) and [faction tests](../web/tests/extraFactions.test.ts). Test no extras, each alone and all together. Check stock build menus stay clean. Add a [player changelog entry](../AGENTS.md#updating-the-player-changelog-changelogmd) and share early multi-angle previews for feedback. Keep balance claims separate from smoke tests with boosted resources.

The Union checks start in isolation, once from the full script side and once by switching from Cortex. They time a six-unit run, switch products, train a Tow Truck and build Cold Reception at the advanced factory. The models check spawns every Union design on a flat map and orders the Laundry Basket to pick up and deliver a Hair Dryer. Use the sea trials to exercise naval movement. Run the [five combat exercises](UNION_COMBAT.md) to check the whole roster. For longer trials, see [commander matches](UNION_CAMPAIGN.md), [arena results](UNION_ARENA.md) and [specialist matchups](UNION_SPECIAL.md).

## Pelagic Assembly checks

Use the [model and sound sources](../mutators/units/zzz_pelagic_commander/README.md) to rebuild media. The single-pack test uses Supreme Isthmus v2.1 and verifies the private menu, both shoreline crossings, attacks, special abilities and production with a resource boost. Use the separate [ground](PELAGIC_BALANCE.md), [naval and air](PELAGIC_NAVAL.md) and [normal opening](PELAGIC_CAMPAIGN.md) reports to judge balance.

```sh
npm run verify:factions -- --pelagic
for scenario in t2 t3 t4 sea coast siege glasswake scav; do
  npm run verify:factions -- --starts="$scenario" --pelagic || exit 1
done
for scenario in quick-start quick-combined quick-discount quick-sea; do
  npm run verify:factions -- --"$scenario" --pelagic || exit 1
done
```

The two-client runs select the Assembly and Dust Column with all registered factions available. For a graphical session, run the Quick Start preview above and append `--pelagic` to the grid and classic checks. The preview visits all registered custom commanders between Armada and Cortex.
