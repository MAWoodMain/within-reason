# Adding a playable faction

Read [AGENTS.md](../AGENTS.md) and [the custom unit guide](CUSTOM_UNIT_AGENT_GUIDE.md) first. Use a separate worktree for each faction. Start from the latest origin/master and keep each faction on its own branch. Never work directly on another faction's branch.

## First playable milestone

1. Pick a stable, unique English side name and a short namespace. Use letters and spaces for the name. Use the prefix zzz_ followed by your namespace for every new unit ID, script, gadget, texture, model, build picture and configuration file. Unit names and VFS paths are global across the whole match. Give the commander a distinctive build picture.
2. Create a Standard-only commander pack under `mutators/units/zzz_<slug>_commander/`. Follow [Dust Column's manifest](../mutators/units/zzz_column_marshal/unit.json). The manifest ID and primary UnitDef key must match the folder. Keep the manifest group as `Factions` and omit stock builders. Add a commander translation in language/en. Never include modinfo.lua, sidedata.lua or a copy of the faction gadget.
3. Append one record to CUSTOM_FACTIONS in [shared/src/types.ts](../shared/src/types.ts). For a new, self-contained faction the registration looks like this.

   ```ts
   { name: 'Example', commander: 'zzz_example_commander', group: null },
   ```

   Use a string for group only when importing a pre-existing catalog group. Dust Column imports its standalone Dust Column group. The composer automatically bundles Standard members without granting their build buttons to stock factories. A player explicitly enabling an individual unit still shares it. An empty named group fails composition. Never use the commander manifest group as the import group.
4. Start with a commander, energy and metal production, a factory, a builder and an armed unit. Declare private units in the commander folder's units/ files. Each Lua file returns a table keyed by UnitDef name. Use a named build plan like [Dust Column's](../mutators/units/zzz_column_marshal/gamedata/zzz_column_plans.lua). Check every VFS.Include path in a match with only your faction enabled. Keep authoring scripts and contact sheets in source/. [Map the buildings for both menus](#keep-basic-buildings-easy-to-find-in-both-menus) as you add them.
5. Preserve commander semantics. See [the Marshal](../mutators/units/zzz_column_marshal/units/zzz_column_marshal.lua) for inheriting a fresh stock UnitDef. Set customparams.wr_faction to the exact side name, keep iscommander and commander armor, replace buildoptions and match the script's pieces to the model. Give private variants their own keys so stock and shared builders stay unchanged. Supply the names and descriptions of secondary UnitDefs in a distinct file under mutators/features/factions/language/en. Do not overwrite another pack's translations.
6. Enable the new button under Extra factions in a Standard lobby with Tier Start off. Select the side on a human player slot. Enable Legion and Dust Column too. Test your faction alone and with both custom commanders and all three stock factions in the same game. Keep the optional shared unit groups off for the isolation test.

## Shared integration points

- The commander ID in enabledCustomUnits is the opt-in and persists in presets. enabledFactions and FactionChoice derive from the registry. The Standard web and desktop lobby use ModOptionsPanel and RosterBoard. Avoid adding hard-coded side buttons or a maximum side count.
- RoomManager validates human choices and reconciles disabled sides. Replay sanitization recognizes registered names. Bots and Random retain stock behavior. When extra factions are enabled, the launch plan disables Quick Start because BAR only has stock opening blueprints. The stored lobby preference survives. Test with Commander Drones and Evolving Commanders off. Those optional rules rely on stock IDs and require separate integration. This path does not add AI strategies, Tier Start blueprints or independent offline/LAN support.
- MutatorService.appendResolvedUnitEntries composes one deterministic archive, preserving Armada, Cortex, Random and Legion in that order before appending enabled sides in registry order. Never rely on a fixed custom side index. Identical asset paths with different contents are an error.
- [The synced gadget](../mutators/features/factions/luarules/gadgets/zzz_wr_factions.lua) restores lobby choices after BAR initializes, adds commanders to validStartUnits and handles human changeStartUnit messages until GameStart. Keep the stock spawn process. Spawning a second commander breaks game-end and commander tracking.
- With one extra faction, the composer supplies the native BAR picker's three-letter zzz translation using the first word of the faction name (skipping a leading The) and the commander's catalog description. With multiple extras the composer ships [a paginated picker](../mutators/features/factions/luaui/widgets/gui_factionpicker.lua) instead. It reads full names from wr_faction and uses the same start-unit messages as BAR. Keep zzz translations out of individual packs. Check every faction has a distinct commander icon.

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
```

The classic run loads all registered factions, checks their mappings against BAR and walks each commander's build tree for missing buildings. Both runs select the Dust Column Marshal and Worker, train a unit and start a Motor Pool. Inspect the screenshots under the printed isolated profile. Also select your own commander and land, air and naval constructors. Check their first page against the vanilla equivalent, switch builders and place a factory. Verify that stock menus have no extra buttons.

## Check hitboxes before tuning damage

Recoil adds collision offsets to the S3O midpoint. For a ground unit whose collision box should begin at ground level, set its vertical offset to half the collision height minus the model midpoint Y. A 33-unit box centered at 16.5 needs zero offset. Adding another 16 units can let a level shot pass under a tank and deal only splash damage. Check the world-space bottom in Recoil, then compare direct hits against a stationary stock target at short and long range. See [the Dust Column observer](../scripts/verify-column-ballistics.lua) for a raised control and inherited variants.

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
```

The last three are Dust Column regressions on Full Metal Plate 1.7 with local BAR, Recoil and stable BARb. The picker test sends the selection message. The multiple test launches two isolated clients over loopback, adds a temporary self-contained commander to the process registry and runs a five-side game with three stock opponents. It checks both labels and sends picker clicks through the real widget using simulated drawing calls. Inspect the rendered client separately for spacing. The temporary faction never enters player matches.

For your new side, extend [the harness](../scripts/verify-factions.mjs) and its observer with the new commander ID, side, commands and expected spawns. Keep existing scenarios passing. For two custom humans, use distinct player/team records and confirm each team receives its own commander. Use actual production orders and check a builder can leave the factory. Verify menu reachability, income, weapon hits, naval placement and at least one advanced production route. Inspect infolog.txt for missing assets and Lua errors.

Extend server/tests/mutatorService.test.ts for private versus shared content, server/tests/customRoomApi.test.ts for selection, disabled-side fallback and launch, and web/tests/customLobby.test.ts for simultaneous toggles and slot choices. Test no extras, each alone and both together. Check stock build menus stay clean. Add a player-facing CHANGELOG.md entry and share early multi-angle previews for feedback. Keep balance claims separate from smoke tests with boosted resources.
