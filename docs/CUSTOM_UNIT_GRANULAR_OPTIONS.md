# Granular custom unit toggles and options

Use the [contributor guide](CUSTOM_UNIT_AGENT_GUIDE.md) for the manifest schema and verification checklist. The [Prism Vanguard manifest](../mutators/units/zzz_test_prism_tank/unit.json) is a working example of all three control types.

## From the lobby to the engine

1. [CustomUnitsPanel](../web/src/features/lobby/settings/CustomUnitsPanel.ts) displays the mode’s selectable units. The lobby stores selected IDs in `enabledCustomUnits` and option values in `modOptions`. Both fields are part of the [preset](../shared/src/contracts/catalog.ts) and [lobby](../shared/src/contracts/lobby.ts) contracts.
2. [MutatorService](../server/src/mutators/mutatorService.ts) validates the selection and composes the [match archive](CUSTOM_UNITS_NOTES.md). Changing the selected units can change the archive. Adjusting only an option value leaves its bytes and SHA-256 unchanged.
3. The match script carries each setting under `barcu_<unitId>_<key>`. Lua reads it through `Spring.GetModOptions()`. A cached archive can therefore serve matches with different balance settings.

## Example settings

| Prism Vanguard option | Control | Effect |
| --- | --- | --- |
| `barcu_zzz_test_prism_tank_commander_buildable` | Boolean, off by default | Enables the commander builder group independently of factory selection |
| `barcu_zzz_test_prism_tank_factory_tier` | List, defaults to `t1` | Selects the builder groups declared by the chosen list item |
| `barcu_zzz_test_prism_tank_health_mult` | Number, defaults to 1 | Scales the top-level health field |

The generated `zzz_mutator_buildoptions.lua` gadget registers enabled groups through `GG.DynamicBuildOptions.Add`. The generated UnitDef wrapper applies `unitdef_scale`, `unitdef_set`, `weapon_damage_scale` and `customparam` effects. A scale effect needs an existing numeric field. Check validator warnings when an option appears in the UI but has no effect in game.

## Verification

Run `npm run validate:units -- zzz_test_prism_tank` and `npm test -- server/tests/mutatorService.units.test.ts` from the repository root. With local BAR content installed, use `npm run verify:unit -- zzz_test_prism_tank --require-engine` to check spawning, health scaling and build options in Recoil.
