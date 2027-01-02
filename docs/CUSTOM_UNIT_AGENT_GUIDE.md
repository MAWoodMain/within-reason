# Contributor & Agent Guide: Adding Custom Units & Buildings

When designs, costs or media change, [refresh the Field guide](FIELD_GUIDE.md#refresh-the-catalog) and check the affected entries in the lobby browser.

This guide explains how to author, test, and submit a **custom unit or building** for **Within Reason** so it appears automatically in the **Custom Units Manager**, composes cleanly into deterministic `.sdz` mutator archives, and works reliably in Beyond All Reason (BAR).

It is written for both **human contributors** and **AI coding agents** preparing merge requests (MRs).

---

## 1. What to include in a merge request

Every custom unit or building is a **single self-contained folder** under `mutators/units/<unit_id>/`:

- Keep game assets and scripts under `mutators/units/<unit_id>/`. The lobby discovers the manifest automatically. The Field guide uses a [checked-in snapshot and field notes](FIELD_GUIDE.md#refresh-the-catalog). Include both for new designs.
- Add a [player changelog entry](../AGENTS.md#updating-the-player-changelog-changelogmd). Standalone units need no central registration.
- Within Reason automatically discovers every `mutators/units/*/unit.json`, collects its BAR VFS assets, wires `GG.DynamicBuildOptions`, wraps `units/<id>.lua` with `Spring.GetModOptions()` balance hooks, merges English translations, exposes the unit in the Custom Units Manager UI, and tests it in Vitest + PR CI.

### Naming Rules (Mandatory)
- `<unit_id>` **must** match `/^zzz_[a-z0-9_]{1,60}$/` (lowercase ASCII letters, digits, underscores, starting with `zzz_`).
- The folder name under `mutators/units/` **must** match `unit.json`'s `"id"` **and** the top-level Lua table key in `units/<unit_id>.lua`.
- Prefixing with `zzz_<yourname_or_theme>_<unitname>` (for example, `zzz_alex_ion_mortar` or `zzz_frost_cryo_tower`) reduces naming collisions and keeps new definitions after stock BAR definitions in sorted order. [Replay compatibility](CUSTOM_UNITS_NOTES.md) also depends on matching game content and synced behavior.

---

## 2. Folder Structure & Ignored Authoring Files

```text
mutators/units/zzz_your_unit_id/
├── unit.json                           # REQUIRED: manifest (UI metadata, modes, builders, options)
├── units/
│   └── zzz_your_unit_id.lua            # REQUIRED: BAR UnitDef table returning { zzz_your_unit_id = { ... } }
├── objects3d/
│   └── zzz_your_unit_id.s3o            # 3D model (.s3o OR Assimp .dae/.gltf/.obj + .dae.lua)
├── unittextures/
│   ├── zzz_your_unit_id_1.png          # Tex1: RGB diffuse + Alpha teamcolor mask
│   └── zzz_your_unit_id_2.png          # Tex2: R glow/emissive, G metallic/reflectivity, B 0, A 255
├── unitpics/
│   └── zzz_your_unit_id.dds            # Build menu icon (128x128 .dds or .png)
├── scripts/
│   └── zzz_your_unit_id.lua            # LUS (Lua Unit Script) animation & weapon aiming script
├── sounds/                             # OPTIONAL: custom .wav / .ogg SFX
├── luarules/gadgets/                   # OPTIONAL: unit-specific synced/unsynced LuaRules gadget (zzz_<unit_id>_*.lua)
├── luaui/widgets/                      # OPTIONAL: unit-specific LuaUI widget
├── language/en/                        # OPTIONAL: localized unit name/description JSON (auto-merged)
├── README.md                           # IGNORED during .sdz packaging (human notes welcome)
└── source/                             # IGNORED during .sdz packaging (keep .blend, generator .py, refs here)
```

### Auto-Asset Packaging Rules
`MutatorService` automatically zips every regular file in `mutators/units/<unit_id>/` at its exact relative BAR VFS path—**you do not need a `files[]` array in `unit.json`**.

The following paths are **automatically excluded** from the `.sdz`:
- `unit.json`, `pack.json`, `modinfo.lua`
- Root-level Markdown files (`*.md`, such as `README.md`)
- Dot-files and dot-directories (`.*`)
- Anything inside `source/` (put `.blend` project files, Python mesh scripts, or concept renders here!)
- `language/en/*.json` (parsed and merged into the single generated `language/en/zzz_within_reason_custom_units.json` so multiple custom units never collide)

> [!WARNING]
> **Never include `modinfo.lua` or `luarules/gadgets/zzz_mutator_buildoptions.lua`** in your unit folder. Both are generated dynamically by `MutatorService`. Also never use symlinks pointing outside your unit directory (rejected for security).

---

## 3. Live Working Examples in This Repo

Use the existing units and buildings under `mutators/units/` as live templates:

| Folder | Kind | Category | Modes | Demonstrates |
| :--- | :--- | :--- | :--- | :--- |
| [`mutators/units/zzz_test_arc_spire/`](../mutators/units/zzz_test_arc_spire/) | `building` | `economy` | `["standard", "moba"]` | Energy building (`energymake`, `yardmap`), spinning halo LUS, multi-mode opt-in, constructor builders |
| [`mutators/units/zzz_test_rail_bastion/`](../mutators/units/zzz_test_rail_bastion/) | `building` | `defense` | `["standard"]` | Heavy twin-rail defense turret, alternating barrel recoil LUS, `weapon_damage_scale` option |
| [`mutators/units/zzz_test_prism_tank/`](../mutators/units/zzz_test_prism_tank/) | `unit` | `ground` | `["standard"]` | Mobile beam assault tank, factory builders (`t1`/`t2`), turret/barrel aiming & recoil LUS |
| [`mutators/units/zzz_test_sky_striker/`](../mutators/units/zzz_test_sky_striker/) | `unit` | `air` | `["standard"]` | Twin-turbine gunship (`canfly = true`, `hoverattack = true`), spinning rotors, air plant builders |
| [`mutators/units/zzz_eco_t2_nano_turret/`](../mutators/units/zzz_eco_t2_nano_turret/), [`zzz_eco_t3_nano_spire/`](../mutators/units/zzz_eco_t3_nano_spire/), [`zzz_eco_t4_nano_array/`](../mutators/units/zzz_eco_t4_nano_array/) | `building` | `utility` | `["standard"]` | Stationary `movementclass = "NANO"` build turrets (T2–T4) with rotating emitter heads & `workertime` scaling |
| [`mutators/units/zzz_eco_t3_fusion_reactor/`](../mutators/units/zzz_eco_t3_fusion_reactor/), [`zzz_eco_t4_singularity_reactor/`](../mutators/units/zzz_eco_t4_singularity_reactor/) | `building` | `economy` | `["standard"]` | High-tier T3/T4 power generators (`techlevel = 3`/`4`, multi-piece LUS animations) |
| [`mutators/units/zzz_eco_t3_energy_converter/`](../mutators/units/zzz_eco_t3_energy_converter/), [`zzz_eco_t4_matter_synthesizer/`](../mutators/units/zzz_eco_t4_matter_synthesizer/) | `building` | `economy` | `["standard"]` | BAR energy converters using binary `.cob` scripts (`MMStatus`) compiled by `source/build.py` |
| [`mutators/units/zzz_eco_t3_metal_extractor/`](../mutators/units/zzz_eco_t3_metal_extractor/) | `building` | `economy` | `["standard"]` | T3 metal extractor with 64-cell high-res `h ` yardmap for in-place upgrade over stock `armmoho` |
| [`mutators/units/zzz_eco_t3_resource_vault/`](../mutators/units/zzz_eco_t3_resource_vault/), [`zzz_eco_t4_quantum_vault/`](../mutators/units/zzz_eco_t4_quantum_vault/) | `building` | `economy` | `["standard"]` | Combined high-capacity T3/T4 metal + energy storage vaults |

---

## 4. `unit.json` Complete Schema Reference

### Full Example (Building)

```json
{
  "id": "zzz_alex_ion_pylon",
  "name": "Ion Pylon",
  "kind": "building",
  "category": "economy",
  "group": "T3 Eco",
  "description": "High-output plasma capacitor (+150 E/s)",
  "author": "Alex",
  "modes": ["standard"],
  "tags": ["energy", "pylon", "t1"],
  "builders": {
    "commander": ["armcom", "corcom", "legcom"],
    "t1": ["armck", "corck", "legck", "armcv", "corcv", "legcv", "armca", "corca", "legca"],
    "t2": ["armack", "corack", "legack", "armacv", "coracv", "legacv"]
  },
  "options": [
    {
      "key": "commander_buildable",
      "type": "bool",
      "label": "Commander can build directly",
      "default": true,
      "effect": { "kind": "builder_group", "group": "commander" }
    },
    {
      "key": "constructor_tier",
      "type": "list",
      "label": "Constructor tier",
      "default": "both",
      "items": [
        { "key": "t1", "name": "T1 Constructors", "builderGroups": ["t1"] },
        { "key": "t2", "name": "T2 Constructors", "builderGroups": ["t2"] },
        { "key": "both", "name": "T1 & T2 Constructors", "builderGroups": ["t1", "t2"] },
        { "key": "none", "name": "Commander only", "builderGroups": [] }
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
      "key": "energy_mult",
      "type": "number",
      "label": "Energy output multiplier",
      "min": 0.25,
      "max": 4.0,
      "step": 0.05,
      "default": 1.0,
      "effect": { "kind": "unitdef_scale", "fields": ["energymake"] }
    }
  ]
}
```

### Field Reference

| Field | Required | Type | Notes |
| :--- | :---: | :--- | :--- |
| `id` | Yes | `string` | Must match folder name and `/^zzz_[a-z0-9_]{1,60}$/`. |
| `name` | Yes | `string` | Display name in Custom Units Manager and in-game English tooltips (unless overridden in `language/en/*.json`). |
| `kind` | Yes | `"unit" \| "building"` | Displays the `Unit` or `Building` badge in the UI and enables building-specific validation checks (`yardmap`, movement). |
| `category` | Recommended | `CustomUnitCategory` | Places the unit in the right Custom Units Manager tab: `"economy"`, `"defense"`, `"ground"`, `"air"`, `"naval"`, `"experimental"`, or `"utility"`. (If omitted, inferred from keywords.) |
| `group` | Optional | `string` | Optional collection/pack label (max 64 chars, no control chars), e.g. `"T3 Eco"`, `"T4 Eco"`, or `"Dust Column"`. When 2+ units share a `group` in the active mode, Within Reason automatically renders quick toggle & filter pills in the lobby bar and Custom Units Manager so hosts can toggle the whole group and still tweak individual units. |
| `description` | Yes | `string` | Short summary shown on the unit card and used as fallback in-game tooltip description. |
| `author` | Optional | `string` | Contributor credit (max 64 chars, no control chars). Displayed as `· by <author>` on the card and searchable in the modal. |
| `modes` | Optional | `CustomUnitMode[]` | Use [custom mode IDs](../shared/src/gameModes.ts) or `"internal"`. Defaults to `["standard"]`. The mode rules below determine which units players can select. |
| `tags` | Optional | `string[]` | Extra searchable keywords (max 32 chars each), e.g. `["laser", "anti-air", "t2"]`. |
| `builders` | Optional | `Record<string, string[]>` | Named groups of BAR builder UnitDef IDs that receive this unit via `GG.DynamicBuildOptions.Add`. |
| `options` | Optional | `BarMutatorUnitOption[]` | Per-unit controls rendered in the Custom Units Manager `Options ▾` drawer and passed via `ModOptions` key `barcu_<unitId>_<optKey>`. |

### Mode & Purpose Scoping (`modes`)

Use `modes` to control which lobbies offer your unit or building. The table compares Standard and MOBA. [Shared eligibility rules](../shared/src/gameModes.ts) also cover the following cases.

- Scavenger Siege (`scav`) accepts Standard units and units explicitly marked `scav`.
- Hell Raptors (`siege`) and Glasswake (`glasswake`) accept only [registered faction commanders](CUSTOM_FACTION_AGENT_GUIDE.md#pve-and-tier-start) with the corresponding mode. Hell Raptors also bundles the T3 and T4 economy sets automatically.
- The Forty-First Answer (`lasttoll`) accepts only its designated campaign commander. Reverse Tower Defense (`rtd`) and [Arms Race](../README.md#arms-race) (`armsrace`) have no selectable custom units.

| `modes` value | Standard RTS Lobby | MOBA Lobby (`Extra Custom Units`) | When to use |
| :--- | :---: | :---: | :--- |
| Omitted or `["standard"]` | Shown & allowed | Hidden & rejected | Normal RTS custom units & buildings (default) |
| `["standard", "moba"]` | Shown & allowed | Shown & allowed | Units/buildings balanced and functional in both RTS and MOBA |
| `["moba"]` | Hidden & rejected | Shown & allowed | Optional MOBA-specific add-ons that would break or feel out of place in normal RTS |
| `["td"]` | Hidden & rejected | Hidden & rejected | Co-op Tower Defense towers and creeps |
| `["internal"]` (or `[]`) | Hidden & rejected | Hidden & rejected | Helper/spawned/morph-target units or WIP units kept out of lobby pickers |

> [!NOTE]
> Full game modes (like `mutators/moba-rift/` with `pack.json` `kind: "mode"`) automatically keep their mode-internal structures, minions, jungle camps, and champions out of the selectable custom units catalog so they never clutter standard lobbies.

### Tower Defense units

Set `"modes": ["td"]` and add a top-level `td` object matching [TdUnitManifestConfig](../shared/src/contracts/units.ts). Versus uses the built-in roster.

- A [tower](../mutators/units/zzz_skyfair_skylance/unit.json) sets `role` to `tower` and specifies a TD category and cost. The TD category describes the tower’s combat role and is separate from the manifest’s top-level catalog category.
- A [creep](../mutators/units/zzz_skyfair_grandwhale/unit.json) sets `role` to `creep` and supplies `domains`, `tier`, `hp`, `speed` and `bounty`. Optional `splitInto` names a TD creep by `unitId` and specifies a `count`. The server includes descendants and rejects missing targets, non-creeps and cycles.
- Adding a standalone unit makes it discoverable. Inclusion in the named Skyfair preset also depends on the [explicit roster](../shared/src/tdCatalog.ts). Test TD gameplay with `npm run verify:td` after building.

### Option Types & Effects (`options[]`)

Every option is exposed to Recoil as `Spring.GetModOptions()["barcu_<unitId>_<key>"]`, so tuning sliders or toggling options **never changes the `.sdz` SHA-256** and never forces players to re-download the archive.

1. **`type: "bool"`** — `{ key, type: "bool", label, desc?, default: true|false, effect? }`
2. **`type: "number"`** — `{ key, type: "number", label, desc?, min, max, step, default, effect? }`
3. **`type: "list"`** — `{ key, type: "list", label, desc?, default, items: [{ key, name, desc?, builderGroups? }], effect? }`

Supported `effect` objects (auto-generated into `units/<id>.lua` or `luarules/gadgets/zzz_mutator_buildoptions.lua`):

| `effect.kind` | Extra Fields | What `MutatorService` Automatically Generates |
| :--- | :--- | :--- |
| `builder_group` | `group: string` | On a `bool` option: adds all builders in `builders[group]` via `GG.DynamicBuildOptions.Add` when enabled. |
| *(list `builderGroups`)* | `items[].builderGroups: string[]` | On a `list` option: activates the listed `builders` groups for the selected choice. |
| `unitdef_scale` | `fields: string[]` | Multiplies each numeric field on the UnitDef (integer-rounded with `math.max(1, ...)` for `metalcost`, `energycost`, `buildtime`, `health`, `maxdamage`, `buildcostmetal`, `buildcostenergy`). |
| `unitdef_set` | `field: string` | Directly assigns `_ud[field] = _val` (useful for booleans like `cancloak` or strings/numbers). |
| `weapon_damage_scale` | *(none)* | Multiplies every numeric armor entry in every `weapondefs[*].damage[*]` table (`math.max(1, floor(dmg * _val + 0.5))`). |
| `customparam` | `param: string` | Writes `tostring(_val)` to `_ud.customparams[param]`, readable inside your LUS script or custom LuaRules gadget! |

> [!TIP]
> If you declare `builders` without any `builder_group` or `builderGroups` options, **all** groups in `builders` are enabled automatically. Every `group` referenced by an option **must** exist as a key in `builders` (enforced by `npm run validate:units`).

> [!WARNING]
> **`unitdef_scale` only scales top-level numeric fields that actually exist in `units/<id>.lua`.**
> For example, scaling `fields: ["energymake"]` silently does nothing if your UnitDef uses `energyupkeep = -120` instead of `energymake = 120`, and `unitdef_scale` cannot scale nested `customparams.*` fields (like `energyconv_capacity`). `npm run validate:units` warns (`MISSING_SCALED_UNITDEF_FIELD`) whenever a `unitdef_scale` field is missing from the top-level UnitDef table.

---

## 5. BAR Builder UnitDef ID Quick Reference

Copy-paste these exact BAR UnitDef names into `unit.json`'s `builders` map:

| Role | Armada | Cortex | Legion |
| :--- | :--- | :--- | :--- |
| **Commanders** | `armcom` | `corcom` | `legcom` |
| **T1 Bot Constructors** | `armck` | `corck` | `legck` |
| **T1 Vehicle Constructors** | `armcv` | `corcv` | `legcv` |
| **T1 Air Constructors** | `armca` | `corca` | `legca` |
| **T1 Hover Constructors** | `armch` | `corch` | `legch` |
| **T1 Naval Constructors** | `armcs` | `corcs` | `legcs` |
| **T2 Bot Constructors** | `armack` | `corack` | `legack` |
| **T2 Vehicle Constructors** | `armacv` | `coracv` | `legacv` |
| **T2 Air Constructors** | `armaca` | `coraca` | `legaca` |
| **T2 Naval Constructors** | `armacsub` | `coracsub` | `legacsub` |
| **T1 Bot Labs** | `armlab` | `corlab` | `leglab` |
| **T2 Adv. Bot Labs** | `armalab` | `coralab` | `legalab` |
| **T1 Vehicle Plants** | `armvp` | `corvp` | `legvp` |
| **T2 Adv. Vehicle Plants** | `armavp` | `coravp` | `legavp` |
| **T1 Aircraft Plants** | `armap` | `corap` | `legap` |
| **T2 Adv. Aircraft Plants** | `armaap` | `coraap` | `legaap` |
| **T1 Shipyards** | `armsy` | `corsy` | `legsy` |
| **T2 Adv. Shipyards** | `armasy` | `corasy` | `legasy` |
| **Hovercraft Platforms** | `armhp` | `corhp` | `leghp` |
| **Seaplane Platforms** | `armplat` | `corplat` | `legplat` |
| **T3 Experimental Gantries** | `armshltx` | `corgant` | `leggant` |

*(If a builder doesn't exist in a specific BAR version—for instance if Legion isn't enabled—the generated `zzz_mutator_buildoptions.lua` safely checks `if builderDef then` and skips it without error.)*

---

## 6. Authoring Mobile Units (`units/<id>.lua` & `scripts/<id>.lua`)

### UnitDef Rules & BAR `unitdefs_post.lua` Gotchas
BAR runs `gamedata/unitdefs_post.lua` on every loaded UnitDef. To avoid load-time Lua errors:
1. **Top-level return table:** `units/zzz_my_unit.lua` must return `{ zzz_my_unit = { ... } }` with the exact lowercase ID.
2. **Required `customparams`:** Always include `techlevel` (`1`, `2`, `3`, or `4`) and `unitgroup` (`"weapon"`, `"energy"`, `"metal"`, `"builder"`, `"util"`, `"aa"`, `"explo"`, etc.) so BAR's UI, build menus, and `BARb` AI categorize your unit properly.
3. **Weapon def linking:** Keys in `weapondefs = { my_laser = { ... } }` are referenced in `weapons = { [1] = { def = "MY_LASER", ... } }` (case-insensitive, conventionally UPPERCASE in `weapons[].def`). Always include `damage = { default = <number> }`.
4. **Movement classes (Ground / Amphib / Naval):** Use valid BAR `movementclass` strings such as `BOT2`, `BOT3`, `BOT4`, `TANK2`, `TANK3`, `TANK4`, `HOVER3`, `BOAT4`, `UBOAT3`, or omit `movementclass` and set `canfly = true`, `cruisealtitude = 120`, `hoverattack = true` for gunships/aircraft.
5. **Collision volume:** Always define `collisionvolumeoffsets`, `collisionvolumescales`, and `collisionvolumetype` (`"Box"`, `"CylY"`, or `"Sphere"`) matching your 3D model dimensions so projectiles hit accurately.
6. **Explosion & Sound references:** Reuse stock BAR CEGs (`custom:laserhit-medium-blue`, `custom:plasmahit-small`, `mediumExplosionGeneric`, `largeBuildingExplosionGeneric`) and sound names unless you bundle your own under `sounds/` and `gamedata/explosions/`.

### LUS Script (`scripts/<id>.lua`) Rules
- Every `piece("name")` call **must** match an exact lowercase piece name in your `.s3o` (or `.dae`) hierarchy.
- Implement `script.Create()`, `script.Killed(recentDamage, maxHealth)` (see [Wreckages (`corpse`, `featuredefs`, and `script.Killed`)](#wreckages-corpse-featuredefs-and-scriptkilled) below — do **not** blindly return `0` on wreckable ground/naval units or buildings), and for each weapon `N`:
  - `script.AimFromWeaponN()` (returns turret/pivot piece)
  - `script.QueryWeaponN()` (returns muzzle/flare piece)
  - `script.AimWeaponN(heading, pitch)` (uses `Signal`/`SetSignalMask`, turns pieces, calls `WaitForTurn`, returns `true`)
  - `script.FireWeaponN()` or `script.ShotN()` (recoil / alternating barrel toggle)
- **Reading custom options in LUS:** Any option with `effect: { kind: "customparam", param: "foo" }` is available via `UnitDefs[unitDefID].customParams.foo`.

### Wreckages (`corpse`, `featuredefs`, and `script.Killed`)
In stock BAR, reclaimable wreckages are a core part of combat economy and resurrection gameplay. Every custom unit and building must match stock BAR's wreckage rules:
- **Which units MUST leave wreckages:** All non-aircraft mobile units (bots, vehicles, hovers, ships, submarines, commanders, experimentals) and all buildings (factories, extractors, energy generators, T2+ energy converters, storage, radars, jammers, shields, defenses, superweapons).
- **Intentional no-wreck exceptions (omit `corpse` and return `0`):** Aircraft (`canfly = true`), stationary nano build turrets (`isnanoturret = true`), T1 energy converters (`armmakr`/`armfmkr` equivalents costing ~1 metal), kamikaze/suicide units, mines, decoys, volatile Moho geothermal plants, and floating dragon's teeth.
- **Define BOTH `dead` and `heap` (never `HEAP`-only):**
  - BAR's post-processing scales `_dead` corpses to **60% of `metalcost`** (and keeps them resurrectable by default) while clamping `_heap` features to **25% of `metalcost`** and `resurrectable = 0`. Using `corpse = "HEAP"` alone silently cuts reclaim metal by more than half and disables resurrection even if you specify a higher `metal` value in Lua.
  - Set `corpse = "DEAD"` with `featuredefs.dead` (`category = "corpses"`, `featuredead = "HEAP"`, `reclaimable = true`, `damage = floor(health * 0.6)`, `metal = floor(metalcost * 0.6)`) and `featuredefs.heap` (`blocking = false`, `category = "heaps"`, `reclaimable = true`, `resurrectable = 0`, `damage = floor(health * 0.3)`, `metal = floor(metalcost * 0.25)`).
  - For units without custom wrecked `.s3o` meshes, use BAR's footprint-sized rubble models (`Units/arm1x1a.s3o`..`Units/arm7x7a.s3o` for `dead`, `Units/arm1x1b.s3o`..`Units/arm7x7d.s3o` for `heap`, clamped to `1..7`).
  - Set `dead.blocking = false` (and `height = 4`) on naval, submarine, floating, hover, and amphibious units so sunken wrecks do not block pathing; keep `blocking = true` and `height = 20` on dry-land structures and ground units.
  - For walls with `customparams.objectify = true`, set `corpse = "ROCKTEETH"` with a `rockteeth` heap (`blocking = false`, `metal = 2`, `object = "Units/arm1x1b.s3o"`, `resurrectable = 0`) matching `armdrag`.
- **Match `script.Killed(recentDamage, maxHealth)` to the defined corpses:**
  - Return `1` for normal kills (`dead`) and `2` only on overkill (`recentDamage > maxHealth * 0.5`) **when a `_heap` feature actually exists**. Returning `2` on a unit that only defines `dead` (such as commanders, walls, or inherited stock units like `armjamt`, `armfrad`, `armason`, `armsy`, `armasy`, `armcs`, `armacsub`) spawns **no wreckage at all**.
  - Safe shared-script pattern:
    ```lua
    local def = UnitDefs[unitDefID]
    local hasWreck = def.wreckName and def.wreckName ~= ""
    local hasHeap = FeatureDefNames[def.name .. "_heap"] ~= nil

    function script.Killed(recentDamage, maxHealth)
        -- Explode pieces...
        if not hasWreck then return 0 end
        if hasHeap and recentDamage and maxHealth and recentDamage > maxHealth * 0.5 then
            return 2
        end
        return 1
    end
    ```
  - Standalone `mutators/units/<unit_id>/` packs must define `corpse` and `featuredefs` inline (do not `VFS.Include` a helper from another unit pack).
  - For T2+ energy converters using the shared COB script (`build_converter_cob()`), setting `corpse = "DEAD"` and `featuredefs` is enough — COB's `Killed` spawns `dead` automatically, while T1 converters with `corpse = nil` spawn nothing.

### Custom Abilities & LuaRules Gadgets (Optional)
If your unit has a special mechanic (aura, blink, shield burst, passive regen, summon):
- Place it in `mutators/units/<unit_id>/luarules/gadgets/zzz_<unit_id>_ability.lua`.
- **Prefix the filename with `zzz_<unit_id>_`** so it never collides with stock BAR gadgets or another contributor's unit!
- **Replay-sync hygiene:** Never call `math.random()` inside `gadget:Initialize()`. If your unit may be used in replay-resume matches, gate periodic global logic cleanly or trigger strictly from unit events (`UnitCreated`, `UnitDamaged`, `UnitDestroyed`, `AllowCommand`) filtered to `unitDefID == MY_DEF_ID`.

---

## 7. Authoring Buildings (Economy, Defense, Utility & Custom Factories)

Buildings live in the exact same `mutators/units/<unit_id>/` folder with `"kind": "building"` in `unit.json`, and have a few BAR-specific requirements that differ from mobile units:

### Static Building Checklist
1. **No movement fields (except stationary Nano Build Turrets — see below):** Omit `canmove`, `movementclass`, `speed`, `maxacc`, `maxdec`, and `turnrate`. (`npm run validate:units` warns if a `"building"` sets `canmove = true` or `movementclass`, except for `movementclass = "NANO"` build turrets.)
2. **Footprint & `yardmap` (Critical!):**
   - `footprintx` and `footprintz` are in **16-elmo footprint squares** (e.g., `3x3` = 48×48 elmos, `4x4` = 64×64 elmos).
   - Standard `yardmap` **must** contain exactly `footprintx * footprintz` non-whitespace characters.
   - **High-resolution `h ` yardmaps** (used by Metal Extractors for in-place upgrades) start with `h ` and **must** contain exactly `(footprintx * 2) * (footprintz * 2)` non-whitespace characters (e.g., 64 cells for a `4x4` mex). `npm run validate:units` validates both formats automatically!
   - Common `yardmap` characters:
     - `o` — impassable/occupied by building (standard for economy, defense, radar, storage)
     - `y` — always open/passable (e.g., open exit lane or landing pad)
     - `c` — passable while building/opening, closed when idle (used in factory build bays!)
     - `e` — passable only when yard is closed
     - `b` / `s` — high-res mex buildable/solid footprint masks (used in stock `armmoho` `h ` yardmaps)
   - Example for a `3x3` turret or pylon: `footprintx = 3, footprintz = 3, yardmap = "ooo ooo ooo"` (9 cells).
3. **Terrain & Water Placement:**
   - **Land building:** `maxslope = 15`, `maxwaterdepth = 0` (or `12` to allow shallow coast).
   - **Floating / Naval building:** `minwaterdepth = 15`, `waterline = 0` (and use naval builders `armcs`/`corcs`/`legcs`).
4. **Economy / Utility fields:**
   - Energy generator: `energymake = 120`, `energystorage = 400`, `customparams = { unitgroup = "energy", techlevel = 1 }` (see `zzz_test_arc_spire`).
   - Metal extractor: `extractsmetal = 0.004`, `customparams = { metal_extractor = 4, standardextractor = true, unitgroup = "metal", ... }` (see `zzz_eco_t3_metal_extractor`).
   - Energy converter: `customparams = { energyconv_capacity = 600, energyconv_efficiency = 0.01724, unitgroup = "metal", ... }` — **must use a `.cob` script** (see below!).
   - Defense turret: `category = "defense"`, `sightdistance`, `weapondefs`, `weapons`, turret/sleeves/barrel pieces in LUS (see `zzz_test_rail_bastion`).
   - Radar / Jammer / Shield: `radardistance = 2100`, `radardistancejam = 500`, `energyupkeep = 50`.
5. **Builders in `unit.json`:** Buildings are normally built by **Commanders & Constructors** (`armcom`/`corcom`/`legcom`, `armck`/`corck`/`legck`, `armcv`/`corcv`/`legcv`, `armca`/`corca`/`legca`, T2 `armack`/`armacv`, etc.) rather than factories.

### Special BAR Building Recipes & Gotchas

#### 1. Stationary Nano Build Turrets (`armnanotc` Style)
In Recoil/BAR, stationary construction turrets that assist, reclaim, repair, and patrol **must** follow stock `armnanotc` / `armnanotct2` conventions:
- **Required fields:** `builder = true`, `canassist = true`, `canreclaim = true`, `canrepair = true`, `canpatrol = true`, `canmove = false`, `movementclass = "NANO"`, `maxdec = 4.5`, `turnrate = 1`, `workertime = <bp>`, `builddistance = <range>`, and `customparams = { isnanoturret = true, unitgroup = "builder", ... }`.
- **Omit `yardmap`!** If you omit `movementclass = "NANO"` on a stationary `builder = true` building, Recoil classifies it as an immobile factory (`isFactory = true`, `canAssist = false`) and it will contribute **0 buildpower** when ordered to assist!
- Reference examples: [`mutators/units/zzz_eco_t2_nano_turret/`](../mutators/units/zzz_eco_t2_nano_turret/), [`zzz_eco_t3_nano_spire/`](../mutators/units/zzz_eco_t3_nano_spire/), [`zzz_eco_t4_nano_array/`](../mutators/units/zzz_eco_t4_nano_array/).

#### 2. Energy Converters Require Binary `.cob` (Not LUS `.lua`)
BAR's stock `luarules/gadgets/game_energy_conversion.lua` toggles converter status visuals by calling `Spring.CallCOBScript(unitID, "MMStatus", 0, 1 | 0)`. In Recoil `2026.09.03`, calling `Spring.CallCOBScript` on a unit whose `script` is a Lua Unit Script (`.lua`) throws a fatal `LUA_ERRRUN` runtime error!
- Always give buildings with `customparams.energyconv_capacity` a binary **`.cob`** script defining an `MMStatus(active)` function (`npm run validate:units` emits `warning:ENERGY_CONVERTER_REQUIRES_COB` if you use `.lua`).
- You do **not** need external Bos2Cob binaries: see the zero-dependency Python COB v4 compiler inside [`mutators/units/zzz_eco_t3_energy_converter/source/build.py`](../mutators/units/zzz_eco_t3_energy_converter/source/build.py) and [`zzz_eco_t4_matter_synthesizer/source/build.py`](../mutators/units/zzz_eco_t4_matter_synthesizer/source/build.py) for copy-pasteable templates!

#### 3. High-Resolution `h ` Metal Extractor Yardmaps (In-Place Upgrades)
Stock BAR Metal Extractors (`armmex`, `armmoho`) use double-resolution `h ` yardmaps (`(footprintx * 2) * (footprintz * 2)` cells) so BAR's `unit_mex_upgrade_reclaimer.lua` lets constructors place higher-tier extractors directly on top of lower-tier extractors for automatic reclaim-and-upgrade.
- For a standard `4x4` T2/T3 Metal Extractor, match stock `armmoho`:
  ```lua
  footprintx = 4,
  footprintz = 4,
  yardmap = "h cbbbbbbc bssssssb bsssossb bsobbssb bssbbosb bssosssb bssssssb cbbbbbbc",
  ```
- Reference example: [`mutators/units/zzz_eco_t3_metal_extractor/units/zzz_eco_t3_metal_extractor.lua`](../mutators/units/zzz_eco_t3_metal_extractor/units/zzz_eco_t3_metal_extractor.lua).

### Custom Factories (Buildings That Build Units)
If your building is a **custom factory**, also include:
- In `units/<id>.lua`:
  - `builder = true`, `workertime = 150`, `canmove = true` *(factories in Spring/Recoil use `canmove = true` only for rally-point move orders; keep `speed = 0` and omit `movementclass`)*, `buildoptions = { "armpw", "zzz_my_custom_unit" }`.
  - A `yardmap` with `c` (closing bay) or `y` (open exit) cells facing south (`+Z`) so built units can walk/drive out, e.g. for a `6x6` factory: `"oooooo oooooo ocyyco ocyyco ocyyco ocyyco"`.
  - `customparams = { unitgroup = "builder", techlevel = 1 }`.
- In `scripts/<id>.lua`:
  - Implement `script.QueryBuildInfo()` returning the build pad piece (e.g., `pad`) and `script.QueryNanoPiece()` returning the nano emitter piece (e.g., `nano1`).
  - Implement `script.Activate()` / `script.Deactivate()` to open/close bay doors and set `Spring.SetUnitCOBValue(unitID, COB.YARD_OPEN, 1)` and `COB.INBUILDSTANCE, 1` when building.

---

## 8. 3D Models, Textures & Build Icons

Recoil supports both workflows below. For a 3D preview in the Field guide, use an S3O v0 model. The guide shows the build picture for other model formats. Supply a portrait for either workflow. The guide supports WAV and Ogg clips and can display designs without audio.

### Path A: Blender / Assimp (`.dae`, `.gltf`, `.glb`, `.obj`) — Recommended for Hand-Modeled Assets
1. Export your hierarchical mesh from Blender as **COLLADA (`.dae`)** or **glTF (`.gltf`/`.glb`)** into `objects3d/zzz_your_unit_id.dae` (use lowercase piece/object names matching `scripts/zzz_your_unit_id.lua`, +Z forward, +Y up, scale roughly 1 Blender meter = 10–15 elmos; a T1 tank is ~36×22×42 elmos).
2. Add a companion metadata file `objects3d/zzz_your_unit_id.dae.lua`:
   ```lua
   return {
     radius = 28.0,
     height = 22.0,
     midpos = { 0, 11, 0 },
     tex1 = "zzz_your_unit_id_1.png",
     tex2 = "zzz_your_unit_id_2.png",
     invertteamcolor = false,
   }
   ```
3. Point `objectname = "zzz_your_unit_id.dae"` in `units/zzz_your_unit_id.lua`.

### Path B: Procedural Binary `.s3o` (Python) — Great for Coding Agents
- See [`scripts/generate-test-mutator.py`](../scripts/generate-test-mutator.py) (`PieceMesh` + `write_s3o`) and [`scripts/moba_assets/s3o_lib.py`](../scripts/moba_assets/s3o_lib.py) for complete zero-Blender Python builders that output valid binary `.s3o` meshes, 512×512 RGBA `tex1`/`tex2` textures, and rendered 128×128 BGRA `.dds` build icons.
- If you write a Python generator for your unit, put the script inside `mutators/units/<unit_id>/source/build.py` — it stays version-controlled with your unit and is automatically excluded from the `.sdz`!

### Texture & Build Icon Conventions
- **`unittextures/<id>_1.png` (or `.dds`) — Tex1:**
  - `RGB`: Base albedo/diffuse color.
  - `Alpha`: **Teamcolor mask** (`0` = pure texture color, `255` = full player teamcolor).
- **`unittextures/<id>_2.png` (or `.dds`) — Tex2:**
  - `R`: Self-illumination / emissive glow (`0` = none, `255` = bright glow).
  - `G`: Reflectivity / metallic specular (`0` = matte, `255` = glossy metal).
  - `B`: Unused (`0`).
  - `A`: Alpha mask (`255` opaque; `< 128` transparent cutout).
- **`unitpics/<id>.dds` (or `.png`):** 128×128 (or 96×96) build-menu icon shown in commanders/factories.

### Visual Progress Checkpoints (Strongly Recommended for Agents & Custom Models)
When designing new custom models—especially multi-unit sets or new building tiers—**don't wait until the very end to show visuals**:
1. **Start with a quick concept picture or design sheet** (silhouette, architectural motifs, tier progression, color/glow accents) and share it with the user before investing heavily in mesh details so they can steer the aesthetic direction early.
2. **Render multi-angle studio 3D previews during modeling** (e.g., isometric hero view + top-down + Blue/Armada vs. Red/Cortex teamcolor comparison + build-icon grid) and present them to the user as progress checkpoints.
3. **Inspect your own renders critically** for inverted face normals, floating/clipped geometry, muddied teamcolor masks, unreadable silhouettes at RTS zoom distance, or mismatched footprint scale.
4. Keep preview PNGs and generator scripts under `mutators/units/<unit_id>/source/` (automatically excluded from `.sdz` archives).

---

## 9. How the Custom Units Manager Works

When the Within Reason server starts (or handles catalog requests):
1. [MutatorCatalog](../server/src/mutators/mutatorCatalog.ts) scans `mutators/units/*/unit.json` (plus any custom directory in `BAR_MUTATORS_DIR`).
2. Authenticated requests to `GET /api/catalog/mutators` return `{ units, mutators }`. Use `GET /api/catalog/custom-units?mode=td` for just `{ units }`. Both endpoints accept any ID in [CUSTOM_GAME_MODES](../shared/src/gameModes.ts) as the optional mode filter. The result can be empty.
3. In the web lobby ([CustomUnitsPanel.ts](../web/src/features/lobby/settings/CustomUnitsPanel.ts)), clicking **Manage Custom Units** opens the Custom Units Manager modal:
   - Filters automatically by the room's active `gameMode`.
   - Organizes units into functional category tabs (`Economy & Energy`, `Defense & Fortifications`, `Ground Combat`, `Air & Gunships`, `Naval & Amphibious`, `Experimentals & Superweapons`, `Support & Utility`).
   - Displays `Unit` / `Building` badges, descriptions, and `by <author>` attribution.
   - Searches across `name`, `description`, `kind`, `category`, `author`, and `tags`.
   - Renders each unit's `Options ▾` drawer (`bool` toggle, `number` slider, `list` dropdown) emitting `barcu_<unitId>_<key>` ModOptions.
   - Persists enabled unit selections and `barcu_*` tuning inside **Server Presets** (stripping mode-incompatible units automatically when applying a preset to a different mode).
4. On match start, `MutatorService` combines enabled units, required dependencies and applicable mode or feature files into a deterministic `.sdz`, stamps `modinfo.lua` with the room's exact BAR `gameType`, generates `luarules/gadgets/zzz_mutator_buildoptions.lua`, and serves the `.sdz` automatically to every player's `within-reason` launcher and headless AI worker.

---

## 10. Mandatory Verification Checklist (Run Before Opening an MR)

Every contributor and coding agent **must** run through these checks before opening a merge request:

### Step 1 — Static & Archive Validation (Works Everywhere, No BAR Install Needed)
```bash
npm run validate:units -- zzz_your_unit_id
```
Verify exit code `0` and `[OK] zzz_your_unit_id (...)` with **zero errors** (and review any warnings). This checks:
- `unit.json` schema, folder/ID match, `zzz_` prefix, `modes`, `category`, `author`, `tags`, and builder-group cross-references
- `units/<id>.lua` table key match, building `yardmap` cell count (`footprintx * footprintz`), and building/unit movement sanity
- All referenced `zzz_*` models, `.s3o` binary headers & `tex1`/`tex2` textures, scripts, and buildpics (+ image magic bytes)
- Symlink-escape safety, Lua syntax (when `luac` is installed), `.sdz` composition, and cross-unit VFS path collisions

Also validate across ALL units together to verify zero cross-unit collisions:
```bash
npm run validate:units
```

### Step 2 — Refresh the Field guide, build and run tests

[Regenerate the catalog](FIELD_GUIDE.md#refresh-the-catalog) and check the new entry and field notes. Regeneration needs a matching local BAR package. The tests use the checked-in snapshot.
```bash
npm run build && npm test
```
The [composition tests](../server/tests/mutatorService.test.ts) validate all discovered units and build sample archives. For focused checks use `npm test -- server/tests/mutatorService` to include the unit, faction, feature and mode suites.

### Step 3 — Live Isolated Headless Recoil Engine Smoke Test (Recommended When BAR Is Installed Locally)
```bash
# Verify a single unit or building:
npm run verify:unit -- zzz_your_unit_id --require-engine

# Or verify an entire set composed together in one .sdz:
npm run verify:unit -- zzz_unit_a zzz_unit_b zzz_unit_c --require-engine
```
This runs stock `spring-headless` strictly inside `.test-sandbox/` (your real BAR install is never modified) and verifies for every listed unit:
- `VERIFY_UNITDEF_OK` — BAR's `unitdefs_post.lua` loaded your UnitDef cleanly and applied `barcu_<id>_health_mult=1.5` scaling (when declared)
- `VERIFY_SPAWN_OK` — `Spring.CreateUnit` spawned your unit/building and stepped 30 frames with zero LUS/COB/model/texture errors
- `VERIFY_BUILDOPTS_OK` — `GG.DynamicBuildOptions` registered the build button on your configured builder (`Spring.FindUnitCmdDesc`)
- **Wreckage check:** When verifying in Recoil, kill the unit/building with both normal damage (≤ 50% recent damage) and overkill (> 50% recent damage) and confirm that every wreckable unit spawns its expected `_dead` (60% metal) and `_heap` (25% metal) feature, while aircraft, nanos, T1 converters, kamikaze units, and decoys leave none.

*(If BAR is not installed on your machine, omit `--require-engine`; the script runs static validation and skips the engine phase cleanly.)*

### Step 4 — Automated Balance & Pacing Playtesting (Essential Before Hand-Off!)
Static validation (`validate:units`) and engine smoke tests (`verify:unit`) only confirm your unit **boots without crashing**—they do **not** prove it is well-balanced or fun to play. Human players will always do the final tuning through real matches, but **never hand the user an untested or wildly unbalanced setup**.

Before finishing your MR (whenever BAR is installed locally), run a short automated headless Recoil playtest inside `.test-sandbox/` (with `--isolation-dir` / `--write-dir` so the local BAR install stays untouched) tailored to what you added:
- **Economy buildings & build turrets:** Script a live multi-minute progression run (e.g., T2 → T3 → T4 ramp) and verify real build durations with intended constructors/nano turrets, active energy-converter metal output, vault storage headroom, and realistic payback times (catching stalled ramps, non-assisting turrets, broken converter scripts, or runaway exponential spikes).
- **Combat units & defenses:** Run scripted headless duels (1v1, cost-equalized squads, and counter matchups against stock BAR units of the same tier) verifying aiming/tracking, projectile travel, effective DPS, range, survivability, and cost efficiency.
- **Report your playtest findings:** Summarize the measured metrics (build times, payback curves, DPS/metal ratios, or match progression timestamps) and any balance adjustments you made in your PR description or final response.

### Step 5 — Manual Custom Units Manager Sanity Check (Optional but Recommended)
Follow the [Linux host setup](../README.md#option-b--run-directly-on-a-linux-host) with `--host-ip 127.0.0.1`, sign in with Can host, create a room in the intended mode, open **Manage Custom Units**, and confirm:
1. Your unit/building appears under the expected category tab (and **does not** appear in a MOBA lobby unless `"moba"` is in `modes`).
2. Toggling it on enables the `Options ▾` drawer and every control updates cleanly.
3. Launching a solo test match lets your commander/factory build it with the right icon, 3D model, teamcolors, textures, weapon fire, and death animation.

### Step 6 — Clean MR Diff Check
```bash
git status
```
For a new standalone unit, expect its folder, its [pack snapshot](../web/src/atlas/custom/) named `<unit_id>.json`, [lore.ts](../web/src/atlas/lore.ts) and the player changelog. Check the snapshot diff for changes to other packs. Exclude sandbox artifacts and unrelated changes.
