# Granular Custom Unit Toggles & Per-Unit Options

> [!NOTE]
> **Implemented:** Drop-in per-unit folders (`mutators/units/<unit_id>/unit.json`), per-unit game-mode scoping (`modes: ["standard" | "moba" | "internal"]`), functional category browsing, server-composed `.sdz` packaging, and `barcu_*` `ModOptions` tuning are live in `server/src/mutators/mutatorService.ts` and `web/src/components/ModOptionsPanel.ts`. See **[docs/CUSTOM_UNIT_AGENT_GUIDE.md](CUSTOM_UNIT_AGENT_GUIDE.md)** for the current contributor schema and verification workflow.

## Goal

Move beyond all-or-nothing custom mutator packs (`pack.json`) to support:

1. **Per-unit / per-building enable toggles** (pick any subset of custom units & buildings across packs for a match).
2. **Generic per-unit options** declared in each unit's manifest, rendered in the lobby UI alongside the unit toggle:
   - **Builder / unlock toggles** — e.g., *"Commander can build directly"*, *"Factory tier (T1 / T2 / Both)"*, *"Factions (All / Armada / Cortex / Legion)"*.
   - **Stat & balance tuning** — e.g., cost/HP/damage/range/buildtime multipliers or direct overrides, plus arbitrary `customparams` read by the unit's LUS script.

---

## Recommended Architecture: Server-Composed `.sdz` (#2) + `ModOptions` Hybrid

Recoil only requires `script.txt` to reference **one** top-level `GameType` archive, which chains its `depend = { ... }` list. Because BAR Resume owns both the lobby server and the launcher:

1. **Asset Composition (Server-Composed `.sdz`):**
   - Each custom unit/building lives in a self-contained folder (or is indexed individually inside `mutators/<pack>/`) with its own `unit.lua`, `.s3o`, textures, `.dds` icon, LUS script, and manifest entry (`unit.json` or extended `pack.json`).
   - At match start, `MutatorService` (`server/src/mutators/mutatorService.ts`) zips **only the enabled units** plus a generated `modinfo.lua` (depending on the room's base `gameType`) and a generated `luarules/gadgets/zzz_mutator_buildoptions.lua` into a single deterministic `.sdz` keyed by the SHA-256 of the enabled unit set.
   - Disabled units are never included in the `.sdz` or registered in `UnitDefs`.
   - Uses the existing single-`.sdz` launcher download/cache flow (`launcher/internal/launch/launch.go`) with zero launcher protocol changes.

2. **Per-Unit Options via `Spring.GetModOptions()` (Zero Re-Downloads While Tuning):**
   - Recoil exposes `Spring.GetModOptions()` in **both** `units/*.lua` (UnitDef load time) and `luarules/gadgets/*.lua` (runtime).
   - Keep the generated `.sdz` pure for a given set of enabled unit IDs, and pass per-unit option values via `customLobby.modOptions` using a deterministic namespaced key (e.g. `barcu_<unitId>_<optKey>`):
     - **Builder toggles:** Generated `zzz_mutator_buildoptions.lua` reads `Spring.GetModOptions()` before calling `GG.DynamicBuildOptions.Add(builtDef.id, builderDef.id)` (e.g., conditionally adding `"armcom", "corcom", "legcom"` when `commander_buildable == "1"`).
     - **Stat tuning:** Either wrap each packaged `units/<id>.lua` with a small helper that applies `Spring.GetModOptions()` overrides/multipliers to the returned unitdef table (cost, health, buildtime, speed, weapon damage/range, `customparams`), or emit a shared `unitdefs_post` / `tweakunits` hook.
   - **Why this hybrid is ideal:**
     - Adjusting unit sliders or toggling *"Commander can build directly"* between matches **does not change the `.sdz` SHA-256**, so clients never re-download assets while tuning balance.
     - All per-unit options automatically persist inside **Server Presets** (`presets.json`) because they live in `modOptions` (or alongside enabled unit IDs in the preset payload).

*(Future scale note: Once the unit library grows large enough that mixing subsets causes frequent `.sdz` cache misses, `MutatorService` can evolve cleanly to Approach #3 — one static cached `.sdz` per unit + a tiny generated `modinfo.lua` wrapper whose `depend` table chains the base BAR version and all selected unit archives.)*

---

## Proposed Unit Manifest Schema

Extend unit entries in `pack.json` (or standalone `mutators/units/<id>/unit.json`) with `builders` and generic `options`:

```json
{
  "id": "zzz_test_prism_tank",
  "name": "Prism Vanguard",
  "kind": "unit",
  "description": "Fast medium laser assault tank.",
  "files": [
    "units/zzz_test_prism_tank.lua",
    "objects3d/zzz_test_prism_tank.s3o",
    "unittextures/zzz_test_prism_tank_tex1.png",
    "unittextures/zzz_test_prism_tank_tex2.png",
    "unitpics/zzz_test_prism_tank.dds",
    "scripts/zzz_test_prism_tank.lua",
    "language/en/zzz_test_prism_tank.json"
  ],
  "builders": {
    "commander": ["armcom", "corcom", "legcom"],
    "t1": ["armvp", "corvp", "legvp", "armlab", "corlab", "leglab"],
    "t2": ["armavp", "coravp", "legavp"]
  },
  "options": [
    {
      "key": "commander_buildable",
      "type": "bool",
      "label": "Commander can build directly",
      "default": false,
      "effect": { "kind": "builder_group", "group": "commander" }
    },
    {
      "key": "factory_tier",
      "type": "list",
      "label": "Factory tier",
      "default": "t1",
      "items": [
        { "key": "t1", "name": "T1 Factories", "builderGroups": ["t1"] },
        { "key": "t2", "name": "T2 Factories", "builderGroups": ["t2"] },
        { "key": "both", "name": "T1 & T2 Factories", "builderGroups": ["t1", "t2"] }
      ]
    },
    {
      "key": "cost_mult",
      "type": "number",
      "label": "Cost multiplier",
      "min": 0.25,
      "max": 3.0,
      "step": 0.05,
      "default": 1.0,
      "effect": { "kind": "unitdef_scale", "fields": ["metalcost", "energycost", "buildtime"] }
    },
    {
      "key": "health_mult",
      "type": "number",
      "label": "Health multiplier",
      "min": 0.25,
      "max": 4.0,
      "step": 0.05,
      "default": 1.0,
      "effect": { "kind": "unitdef_scale", "fields": ["health"] }
    },
    {
      "key": "damage_mult",
      "type": "number",
      "label": "Weapon damage multiplier",
      "min": 0.25,
      "max": 4.0,
      "step": 0.05,
      "default": 1.0,
      "effect": { "kind": "weapon_damage_scale" }
    }
  ]
}
```

---

## Key Code Touchpoints

- **`shared/src/types.ts`**
  - Add `BarMutatorUnitOption` (`bool | number | list`), extend `BarMutatorUnitSummary` with `options?: BarMutatorUnitOption[]`.
  - Extend `CustomLobbyConfig` (and `LobbyPreset`) with `enabledCustomUnits?: string[]` (or per-pack unit selection) and `customUnitOptions?: Record<string, Record<string, string>>` (or store option values directly under `barcu_<unitId>_<key>` in `modOptions`).
- **`server/src/mutators/mutatorService.ts`**
  - Support building a composed `.sdz` from a list of selected unit IDs (while remaining backwards-compatible with whole-pack selection).
  - Auto-generate `luarules/gadgets/zzz_mutator_buildoptions.lua` reading `Spring.GetModOptions()` for builder groups.
  - Wrap each included `units/<id>.lua` with a tiny Lua post-processor applying declared `unitdef_scale` / `unitdef_set` / `weapon_damage_scale` / `customparam` effects from `Spring.GetModOptions()`.
  - Keep existing safety validations (strict ID regex, Lua string escaping, deterministic ZIP sorting/timestamps, SHA-256 caching).
- **`server/src/rooms/roomManager.ts` & `server/src/index.ts`**
  - Accept unit-level toggles and per-unit option updates over WS (`update_custom_config` / `set_mod_options`) and wire them into `MutatorService` on `start_match`.
  - Include selected custom units + options in Server Presets (`PresetStore`).
- **`web/src/components/ModOptionsPanel.ts`**
  - Expand the **Custom Unit Packs** card so hosts can toggle individual units/buildings (plus quick "Enable All / Disable All" per pack) and expand a compact per-unit options drawer (`bool` toggle, `number` slider, `list` select) for each enabled unit.
- **Verification**
  - Unit tests in `server/tests/mutatorService.test.ts` verifying partial unit inclusion (disabled unit excluded from `.sdz`), deterministic hash stability when only `modOptions` change, and generated Lua syntax.
  - Headless Recoil E2E check verifying: (a) toggling a unit off omits it from `UnitDefs`, (b) toggling `commander_buildable = false` removes it from `armcom` build options while keeping it in factory build options, and (c) `cost_mult` / `health_mult` actually modifies the live `UnitDefs[id]` values in-engine.
