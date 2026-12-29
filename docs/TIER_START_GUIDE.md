# Agent & Maintainer Guide: Tier Start (Skip-Start Mode)

This guide explains how **Tier Start** (T2 / T3 / T4 skip-start bases) is wired from the Web Lobby UI down to the synced Recoil Lua gadget, and gives copy-paste recipes for extending it (adding T3 constructors, T4 factories, new economy buildings or tiers, T3/T4 sea starts, or new factions/branches) without breaking multiplayer invariants.

---

## 1. End-to-End Architecture & File Map

Standard and Scavenger Siege support Tier Start. Scavenger Siege bundles the feature with its mode pack and activates it only when the host chooses a tier. Hell Raptors and Glasswake keep their own openings. [Arms Race](../README.md#arms-race) locks the opening to T1 so every side follows the same five-minute unlock schedule.

Tier Start is implemented as a **feature pack** under [`mutators/features/tier-start/`](../mutators/features/tier-start/)—completely separate from selectable custom units under [`mutators/units/`](../mutators/units/)—and composed dynamically into the lobby's `custom-std-<hash>.sdz` archive whenever `customLobby.tierStart` is active.

```text
Web Lobby UI (ModOptionsPanel + RosterBoard + customLobbyLogic)
  │  tierStart: { tier: 't2' | 't3' | 't4', ecoScale: 0.5..3.0 }
  │  slot.startBranch: 'auto' | 'bots' | 'vehicles' | 'air' | 'sea'
  ▼
Shared Contracts (shared/src/contracts/lobby.ts + catalog.ts)
  │  TIER_START_* constants, CustomLobbyConfig.tierStart, LobbyPreset.tierStart
  ▼
Server Validation & Launch Plan (server/src/rooms/lobbyValidation.ts + customLaunch.ts)
  │  validateTierStartConfig, assertT4UnitsEnabled, assertStartBranchAllowedForTier
  │  buildCustomLaunchPlan() emits ModOptions:
  │    - zzz_tier_start_tier          = "t2" | "t3" | "t4"
  │    - zzz_tier_start_eco_scale     = "0.5" .. "3.0"
  │    - zzz_tier_start_team_branches = "0:bots,1:vehicles,..."
  │    - quick_start                  = "disabled" (ephemeral in launch plan only)
  ▼
Mutator Composition (server/src/mutators/roomArchives.ts -> server/src/mutators/mutatorService.ts)
  │  resolveStandardCustomMutators() passes featureIds: [TIER_START_FEATURE_ID]
  │  buildStandardMutatorForGameType() zips enabled units + mutators/features/tier-start/
  ▼
Synced Lua Runtime (Recoil GameFrame(1), right after BAR game_initial_spawn.lua)
  │  luarules/configs/zzz_tier_start_config.lua   (single source of truth for UnitDefs)
  │  luarules/gadgets/zzz_tier_start.lua          (two-pass mex + smart base placement)
  ▼
Isolated Headless Verifier (scripts/verify-tier-start.mjs)
     npm run verify:tier-start  (runs real spring-headless + BARb inside .test-sandbox/)
```

### File Map

| Path | Responsibility |
| :--- | :--- |
| [`mutators/features/tier-start/luarules/configs/zzz_tier_start_config.lua`](../mutators/features/tier-start/luarules/configs/zzz_tier_start_config.lua) | Single source of truth for `TIER_ORDER`, `WATER_ALLOWED_TIERS`, `PLACEMENT`, `FACTORIES`, `CONSTRUCTORS`, `ECONOMY`, and runtime `UnitDefNames` helpers. |
| [`mutators/features/tier-start/luarules/gadgets/zzz_tier_start.lua`](../mutators/features/tier-start/luarules/gadgets/zzz_tier_start.lua) | Synced gadget (`layer = 20`) running on `GameFrame(1)` (with optional `GameFrame(2)` stockpile top-up via `applyPendingStockpileTopUps`). |
| [`shared/src/contracts/lobby.ts`](../shared/src/contracts/lobby.ts) | `TierStartTier`, `TierStartBranch`, `TierStartConfig`, `TIER_START_ECO_SCALE_*`, `TIER_START_REQUIRED_T4_UNITS`, `TIER_START_RECOMMENDED_T4_UNITS`, `TIER_START_CUSTOM_T3_UNITS`. |
| [lobbyValidation.ts](../server/src/rooms/lobbyValidation.ts) | Validates the tier, starting branch, required T4 units and edits. |
| [customRoom.ts](../server/src/rooms/customRoom.ts) and [lobbyEdits.ts](../server/src/rooms/lobbyEdits.ts) | Apply the initial configuration, edits and presets. |
| [customLaunch.ts](../server/src/rooms/customLaunch.ts) | `buildCustomLaunchPlan()` writes the selected tier, economy scale and branch choices to ModOptions. |
| [`server/src/catalog/presetStore.ts`](../server/src/catalog/presetStore.ts) | Server preset persistence & sanitization (`VALID_TIER_START_TIERS`, `VALID_TIER_START_BRANCHES`, `sanitizeTierStart`, `sanitizeStartBranch`, `sanitizeFaction`) for `tierStart` and `bots[].startBranch`. |
| [`server/src/mutators/mutatorService.ts`](../server/src/mutators/mutatorService.ts) | `buildStandardMutatorForGameType` combines units and the Tier Start feature. The [catalog](../server/src/mutators/mutatorCatalog.ts) resolves the feature directory and [packFiles.ts](../server/src/mutators/packFiles.ts) collects the files. |
| [`server/src/mutators/roomArchives.ts`](../server/src/mutators/roomArchives.ts) | `resolveStandardCustomMutators()` wiring `featureIds = tierStart ? [TIER_START_FEATURE_ID] : []`. |
| [`web/src/customLobbyLogic.ts`](../web/src/customLobbyLogic.ts) | `TIER_START_BRANCHES`, `isSeaBranchAllowed`, `getTierStartReadiness`, `mergeUnitsForTierEnable`, `formatTierStartEcoScaleLabel`, `formatTierStartPreview`. |
| [`web/src/components/ModOptionsPanel.ts`](../web/src/components/ModOptionsPanel.ts) | `renderTierStartBar()` segmented `Off / T2 / T3 / T4` bar, `Enable T4 Eco` / `Enable Custom T3 Eco` one-click helpers, `Eco Scale` slider, and live preview text. |
| [`web/src/features/lobby/roster/customSlot.ts`](../web/src/features/lobby/roster/customSlot.ts) | Per-slot `Starting Type` selector (`.tier-start-branch-select` / `.tier-start-branch-badge`) visible for human and bot slots in non-MOBA rooms when Tier Start is active. |
| [`scripts/verify-tier-start.mjs`](../scripts/verify-tier-start.mjs) | Isolated headless `spring-headless` + `BARb` verification suite (`npm run verify:tier-start`). |

---

## 2. Declarative Registry Reference (`zzz_tier_start_config.lua`)

Every unit ID, economy ratio, and placement parameter used by `zzz_tier_start.lua` lives in [`mutators/features/tier-start/luarules/configs/zzz_tier_start_config.lua`](../mutators/features/tier-start/luarules/configs/zzz_tier_start_config.lua). The file is **strict Lua 5.1 compatible**.

### Core Tables & Constants

- **`Config.TIER_ORDER = { "t2", "t3", "t4" }`** & **`Config.TIER_INDEX = { t2 = 1, t3 = 2, t4 = 3 }`** — Ordered selectable Tier Start levels and their 1-based ordinal indices.
- **`Config.FACTORY_TIER_ORDER = { "t1", "t2", "t3", "t4" }`** — Cumulative factory ladder order (includes `t1`).
- **`Config.WATER_ALLOWED_TIERS = { t2 = true }`** — Tiers where Sea / pure-water starts are permitted (`t3` and `t4` are land-only in v1).
- **`Config.FACTION_PREFIXES = { arm = "arm", cor = "cor", leg = "leg" }`** & **`Config.DEFAULT_FACTION = "arm"`** — Stock prefix map. `Config.detectFaction(commanderName)` checks exact `Config.CUSTOM_COMMANDERS` entries first.
- **`Config.VALID_BRANCHES`** — `{ auto = true, bots = true, vehicles = true, air = true, sea = true }`.
- **`Config.AUTO_LAND_TEAM_ROTATION`** — `{ "bots", "vehicles", "bots", "air", "vehicles" }`. Used in team games (`allyTeamSize >= 2`) when a slot chooses `auto`; 1v1 / solo (`allyTeamSize <= 1`) alternates `bots` and `vehicles` (`(teamID % 2) == 0`).
- **`Config.PLACEMENT`** — Global placement & safety constants:
  - `METAL_SPOT_CLAIM_RADIUS = 1400`, `WATER_SEARCH_RADIUS = 1400`, `DRY_LAND_SEARCH_RADIUS = 1400`
  - `VOLATILE_SPACING_IDEAL = 128`, `VOLATILE_SPACING_RELAXED = 64`, `VOLATILE_SPACING_MIN = 16`
  - `NANO_BUILD_DISTANCE_RATIO = 0.85`
  - `ENERGY_STALL_MAX_CONVERTER_RATIO = 0.80`
  - `STOCKPILE_STORAGE_CLAMP_RATIO = 0.90`
  - `ECO_SCALE_MIN = 0.5`, `ECO_SCALE_MAX = 3.0`, `ECO_SCALE_DEFAULT = 1.0`

### `Config.FACTORIES[faction][branch][tier]`

Each slot is an ordered array of unit name strings (or `{ arm=..., cor=..., leg=... }` tables):

```lua
Config.FACTORIES.arm.bots = {
	t1 = { "armlab" },
	t2 = { "armalab" },
	t3 = { "armshltx" },
	t4 = {}, -- Extension point: register future Armada T4 bot factory here
}
```

At runtime, `resolveFactoriesForTeam(faction, branch)` calls `Config.getFactoryTierLadder(targetTier)` (`t1 .. targetTier`), resolves the first loaded `UnitDef` from each non-empty tier list via `Config.resolveFirstUnitDefID`, and reverses the result so the **highest-tier / largest factory spawns first** and claims prime flat ground.

### `Config.CONSTRUCTORS[faction][branch]`

```lua
Config.CONSTRUCTORS = {
	keepT2Constructor = false,
	arm = {
		bots = {
			t2 = { "armack" },
			t3 = {},
			t4 = {},
			keepT2Constructor = false,
		},
		...
	},
}
```

`resolveConstructorsForTeam(faction, branch)` walks downward from `targetTier` to `t2` using `Config.TIER_ORDER` / `Config.TIER_INDEX` and picks the first loaded unit candidate. If a `t3` or `t4` constructor resolves **and** `Config.CONSTRUCTORS.keepT2Constructor == true` or `branchTable.keepT2Constructor == true`, the `t2` constructor is spawned alongside it.

### `Config.ECONOMY[key]`

Keys follow `<tier>_<ecoMode>` (`t2_land`, `t2_water`, `t3_land`, `t4_land`). Each blueprint contains role lists (`mex`, `power`, `converter`, `nano`, `storage`, `metalStorage`, `energyStorage`) and `stockpile = { metal = <number>, energy = <number> }`.

Each role list is an ordered array of entries evaluated top-to-bottom by `Config.resolveEconomyEntry(entries, unitDefNames, faction, matchPowerId)`:

```lua
{
	id           = "custom_t3_fus",                -- optional; pairs power -> converter
	matchPowerId = "custom_t3_fus",                -- optional; on converter entries
	units        = { "zzz_eco_t3_fusion_reactor" }, -- or { { arm = "...", cor = "...", leg = "..." } }
	baseCount    = 1,                              -- count at ecoScale = 1.0
	minCount     = 1,                              -- floor after scaleCount()
	role         = "power",                        -- "mex" | "power" | "converter" | "nano" | "storage"
	volatile     = true,                           -- true for explosive reactors needing rear spacing
	water        = false,                          -- true for underwater / floating naval structures
	energyMake   = 14000,                          -- fallback E/s if UnitDefs[defID].energyMake is 0/absent
	energyDraw   = 3500,                           -- fallback E/s draw if customParams.energyconv_capacity is absent
}
```

**Storage resolution rule:** `spawnBaseForTeam` checks `ecoBlueprint.storage` (combined metal+energy vaults) first. If no entry resolves (e.g., `t2_land` or stock-only `t3_land` without `zzz_eco_t3_resource_vault`), it falls back to spawning **both** `metalStorage` and `energyStorage`.

### Runtime Resolution Helpers

- **`Config.resolveFirstUnitDefID(candidates, unitDefNames, faction)`** — Accepts a string, an array of strings, a single `{ arm=..., cor=..., leg=... }` table, or an array of strings/tables; returns `(defID, unitName)` for the first entry present in `unitDefNames` (default `UnitDefNames`).
- **`Config.resolveEconomyEntry(entries, unitDefNames, faction, matchPowerId)`** — Prefers entries where `entry.matchPowerId == matchPowerId`, then entries with `matchPowerId == nil`, then any loaded fallback entry; returns `(entry, defID, unitName)`.
- **`Config.detectFaction(commanderName)`** — Matches `Config.FACTION_PREFIXES` case-insensitively against the team's live commander `UnitDef.name`, defaulting to `Config.DEFAULT_FACTION` (`"arm"`).
- **`Config.getFactoryTierLadder(targetTier)`** — Returns `{ "t1", ..., targetTier }` from `Config.FACTORY_TIER_ORDER`.

---

## 3. Copy-Paste Extension Recipes for Future Agents

### Recipe 1: Adding a T3 Constructor

Because `Config.resolveFirstUnitDefID` resolves against `UnitDefNames` at runtime, adding a custom T3 constructor (for example, `zzz_arm_t3_con` or per-faction `zzz_*`) requires **only** editing `Config.CONSTRUCTORS` in [`zzz_tier_start_config.lua`](../mutators/features/tier-start/luarules/configs/zzz_tier_start_config.lua)—and lobbies where that custom unit is disabled automatically fall back to the stock `t2` constructor (`armack` / `corack` / `legack`).

**Option A — T3 constructor can build all T2 and T3 buildings (replaces T2 con):**

```lua
-- In mutators/features/tier-start/luarules/configs/zzz_tier_start_config.lua
arm = {
	bots = {
		t2 = { "armack" },
		t3 = { "zzz_arm_t3_con" }, -- Loaded when enabled; falls back to armack when disabled
		t4 = {},
		keepT2Constructor = false,
	},
	...
}
```

**Option B — T3 constructor can only build T3/T4 structures (needs T2 con too):**

Set `keepT2Constructor = true` on that branch table (or on `Config.CONSTRUCTORS.keepT2Constructor = true` globally):

```lua
arm = {
	bots = {
		t2 = { "armack" },
		t3 = { "zzz_arm_t3_con" },
		t4 = {},
		keepT2Constructor = true, -- Spawns BOTH zzz_arm_t3_con and armack on T3/T4 starts
	},
	...
}
```

**Checklist after editing:**
1. *(Optional UI polish)* Update `formatTierStartPreview` in [`web/src/customLobbyLogic.ts`](../web/src/customLobbyLogic.ts) if the custom T3 constructor is enabled (e.g., check `set.has('zzz_arm_t3_con')`).
2. **Verify with `BARb` AI:** Add or run a scenario in [`scripts/verify-tier-start.mjs`](../scripts/verify-tier-start.mjs) with your T3 constructor unit ID in `unitIds` and run:
   ```bash
   npm run build && npm run verify:tier-start -- t3_custom --require-engine
   ```
   Confirm `TSV_INITIAL_UNITS` spawns the expected constructor(s), `BARb` builds/assists without stalling, and `infolog.txt` has zero Lua errors.

---

### Recipe 2: Adding a T4 Factory

`Config.FACTORY_TIER_ORDER` already includes `"t4"`, and `resolveFactoriesForTeam` already walks `t1 .. targetTier` in reverse order (largest/highest-tier first).

1. Register the factory unit ID(s) in `Config.FACTORIES.<faction>.<branch>.t4` in [`zzz_tier_start_config.lua`](../mutators/features/tier-start/luarules/configs/zzz_tier_start_config.lua):

```lua
Config.FACTORIES.arm.bots = {
	t1 = { "armlab" },
	t2 = { "armalab" },
	t3 = { "armshltx" },
	t4 = { "zzz_arm_t4_gantry" }, -- Placed FIRST (largest footprint) on prime flat ground
}
```

2. Ensure the T4 factory has a standard factory `yardmap` (with `c` / `y` exit cells facing `+Z`) so `isFactoryExitClear()` in `zzz_tier_start.lua` can validate its exit corridor and `Spring.TestMoveOrder` checks.
3. Update `formatTierStartPreview` in [`web/src/customLobbyLogic.ts`](../web/src/customLobbyLogic.ts) (which currently formats `T1–T3 Factories` for `t4`) and add assertions to `t4_custom` in [`scripts/verify-tier-start.mjs`](../scripts/verify-tier-start.mjs).

---

### Recipe 3: Adding New Custom Economy Buildings or a New Tier (e.g., `t5`)

#### Adding a New Economy Building to an Existing Tier
Prepend your entry to the target role list in `Config.ECONOMY.<tier>_<mode>` in [`zzz_tier_start_config.lua`](../mutators/features/tier-start/luarules/configs/zzz_tier_start_config.lua) **above** the lower-priority fallback entries.

If you add a new `power` generator, give it a unique `id` and add paired `converter` entries with matching `matchPowerId` whose total draw does not exceed 80% of the generator's output:

```lua
power = {
	{
		id = "custom_t4_antimatter",
		units = { "zzz_eco_t4_antimatter_reactor" },
		baseCount = 1,
		minCount = 1,
		role = "power",
		volatile = true,      -- Enforces rear semicircle + 128-elmo ideal reactor spacing
		energyMake = 120000,  -- Fallback if UnitDef.energyMake is omitted
	},
	-- existing custom_t4_singularity / custom_t3_fus / stock_afus fallbacks follow...
},
converter = {
	{
		matchPowerId = "custom_t4_antimatter",
		units = { "zzz_eco_t4_matter_synthesizer" },
		baseCount = 5,        -- 5 * 17,500 = 87,500 <= 0.80 * 120,000 (96,000)
		minCount = 0,
		role = "converter",
		energyDraw = 17500,
	},
	...
}
```

> [!NOTE]
> Even if a power plant + converter pairing is misconfigured or `ecoScale` rounds unevenly, `zzz_tier_start.lua` enforces `ENERGY_STALL_MAX_CONVERTER_RATIO = 0.80` at runtime:
> `safeMaxConv = mathFloor((totalEnergyMake * 0.80) / convDraw)`.

#### Adding a New Tier (e.g., `t5`)
1. [`shared/src/contracts/lobby.ts`](../shared/src/contracts/lobby.ts): Add `'t5'` to `TierStartTier` and define any required unit constants (`TIER_START_REQUIRED_T5_UNITS` if gated).
2. [`server/src/rooms/lobbyValidation.ts`](../server/src/rooms/lobbyValidation.ts): Add `'t5'` to `VALID_TIER_START_TIERS`, update error messages in `validateTierStartConfig`, and check required units in [room creation](../server/src/rooms/customRoom.ts), `resolveNextTierStartConfig()` and `assertStartBranchAllowedForTier()`.
3. [`server/src/catalog/presetStore.ts`](../server/src/catalog/presetStore.ts): Add `'t5'` to `VALID_TIER_START_TIERS` so saved/loaded server presets preserve the new tier instead of dropping `tierStart`.
4. [`web/src/customLobbyLogic.ts`](../web/src/customLobbyLogic.ts) & [`web/src/components/ModOptionsPanel.ts`](../web/src/components/ModOptionsPanel.ts): Add `'t5'` to `formatTierStartPreview`, readiness helpers (`getTierStartReadiness`, `mergeUnitsForTierEnable`), and `tierChoices` inside `renderTierStartBar()`.
5. [`mutators/features/tier-start/luarules/configs/zzz_tier_start_config.lua`](../mutators/features/tier-start/luarules/configs/zzz_tier_start_config.lua): Add `"t5"` to `TIER_ORDER`, `TIER_INDEX`, `FACTORY_TIER_ORDER`, `FACTORIES`, `CONSTRUCTORS`, and `Config.ECONOMY.t5_land`.

---

### Recipe 4: Enabling T3 / T4 Water / Sea Starts

In v1, T3 and T4 are **land-only** because nearly all `zzz_eco_t3_*` and `zzz_eco_t4_*` structures have `maxwaterdepth = 0` (except shallow-water `zzz_eco_t3_metal_extractor` at `maxwaterdepth = 20`). Once underwater T3/T4 economy buildings and/or T3/T4 naval shipyards exist, lift the T2-only guard across **all four** places below:

1. **Lua Config & Gadget ([`mutators/features/tier-start/luarules/configs/zzz_tier_start_config.lua`](../mutators/features/tier-start/luarules/configs/zzz_tier_start_config.lua) & [`zzz_tier_start.lua`](../mutators/features/tier-start/luarules/gadgets/zzz_tier_start.lua)):**
   - Enable `t3 = true` (and/or `t4 = true`) in `Config.WATER_ALLOWED_TIERS`.
   - Populate `Config.FACTORIES[faction].sea.t3` (and `.t4`) plus `Config.CONSTRUCTORS[faction].sea.t3` (and `.t4`).
   - Add `Config.ECONOMY.t3_water` (and `t4_water`) blueprints with `water = true` on all underwater/floating entries (`mex`, `power`, `converter`, `nano`, `storage` / `metalStorage` / `energyStorage`).
   - Update `coastal_sea` floating nano resolution in `zzz_tier_start.lua` (`if team.baseMode == "coastal_sea" and Config.ECONOMY.t2_water then nanoEntries = Config.ECONOMY.t2_water.nano ...`), which currently hardcodes `t2_water.nano` instead of resolving `Config.ECONOMY[targetTier .. "_water"]` first (matching `spawnDiscreteMexes`).
2. **Web UI Helper ([`web/src/customLobbyLogic.ts`](../web/src/customLobbyLogic.ts)):**
   - Update `isSeaBranchAllowed(tier)` (currently `return tier === 't2';`) to allow `'t3'` / `'t4'`.
3. **Server Guards ([`server/src/rooms/lobbyValidation.ts`](../server/src/rooms/lobbyValidation.ts)):**
   - Update `assertStartBranchAllowedForTier(branch, tierStart)` (currently rejects `branch === 'sea'` for `t3`/`t4`).
   - Update [lobby edits](../server/src/rooms/lobbyEdits.ts) in `updateCustomConfig()` (around `custom.tierStart.tier === 't3' || custom.tierStart.tier === 't4'` resetting `slot.startBranch = 'auto'`).
   - Update `recordStandardTeamBranch()` inside [buildCustomLaunchPlan](../server/src/rooms/customLaunch.ts) (`if (branch === 'sea' && custom.tierStart.tier !== 't2')`).
4. **Tests & Headless Verifier:**
   - Update `server/tests/customRoomApi.tierStart.test.ts` and `web/tests/customLobby.tierStart.test.ts` Sea-guard assertions, and add T3/T4 coastal scenarios to `scripts/verify-tier-start.mjs`.

---

### Recipe 5: Adding a New Faction or Branch

#### Adding a custom faction

Follow [PvE and Tier Start](CUSTOM_FACTION_AGENT_GUIDE.md#pve-and-tier-start). Use `registerFaction` in the config to register an exact commander, branch ladders, builders and economy. The optional Apex constructor reads the same config. Keep the lobby side picker restricted to stock factions.

#### Adding a stock game faction
1. [`mutators/features/tier-start/luarules/configs/zzz_tier_start_config.lua`](../mutators/features/tier-start/luarules/configs/zzz_tier_start_config.lua):
   - Add the commander name prefix to `Config.FACTION_PREFIXES` (note: `Config.detectFaction` iterates `pairs(Config.FACTION_PREFIXES)`—ensure prefixes do not ambiguously shadow each other).
   - Add `Config.FACTORIES.<faction>` and `Config.CONSTRUCTORS.<faction>` covering all branches (`bots`, `vehicles`, `air`, `sea`).
   - Add `<faction> = "..."` keys to every faction-keyed `{ arm = "...", cor = "...", leg = "..." }` table in `Config.ECONOMY`.
2. [`mutators/features/tier-start/luarules/gadgets/zzz_tier_start.lua`](../mutators/features/tier-start/luarules/gadgets/zzz_tier_start.lua):
   - Check `isCommanderUnitDef(ud)`: it inspects `ud.customParams.iscommander` first, then falls back to `^armcom` / `^corcom` / `^legcom`. Ensure your new faction's commander sets `customparams = { iscommander = true }` (or add its name pattern to `isCommanderUnitDef`).
3. [`shared/src/gameModes.ts`](../shared/src/gameModes.ts), [`server/src/rooms/lobbyValidation.ts`](../server/src/rooms/lobbyValidation.ts) & [`server/src/catalog/presetStore.ts`](../server/src/catalog/presetStore.ts):
   - If the new faction is selectable in the lobby UI, also add it to `FactionChoice`, `validateFaction()`, and `sanitizeFaction()` in `presetStore.ts` (otherwise saved/loaded presets will drop the new faction).
4. [`scripts/verify-tier-start.mjs`](../scripts/verify-tier-start.mjs):
   - Update the faction key check (`k == "arm" or k == "cor" or k == "leg"`) inside `auditTierStartConfigUnitDefs()` so `TSV_CONFIG_AUDIT` includes the new faction's stock `UnitDefNames`.

#### Adding a New Branch (e.g., `hover`)
1. [`shared/src/contracts/lobby.ts`](../shared/src/contracts/lobby.ts): Add `'hover'` to `TierStartBranch`.
2. [`server/src/rooms/lobbyValidation.ts`](../server/src/rooms/lobbyValidation.ts): Add `'hover'` to `VALID_TIER_START_BRANCHES` and `validateStartBranch` error message.
3. [`server/src/catalog/presetStore.ts`](../server/src/catalog/presetStore.ts): Add `'hover'` to `VALID_TIER_START_BRANCHES` so `bots[].startBranch` survives preset save/load.
4. [`web/src/customLobbyLogic.ts`](../web/src/customLobbyLogic.ts): Add `{ key: 'hover', label: 'Hover', short: 'Hov' }` to `TIER_START_BRANCHES`.
5. [`mutators/features/tier-start/luarules/configs/zzz_tier_start_config.lua`](../mutators/features/tier-start/luarules/configs/zzz_tier_start_config.lua): Add `hover = true` to `Config.VALID_BRANCHES` and populate `FACTORIES[faction].hover` and `CONSTRUCTORS[faction].hover` for every faction.

---

## 4. Non-Negotiable Invariants

1. **Cumulative Factory Ladder (Largest First):** `resolveFactoriesForTeam` always spawns `t1 .. targetTier` in descending tier order (`t4 -> t3 -> t2 -> t1`) so experimental gantries claim prime flat terrain before smaller labs occupy it.
2. **Nearest-Commander Two-Pass Metal Spot Partitioning:** `runTierStart()` executes Pass 1 (`partitionMetalSpots` + `spawnDiscreteMexes` for **all** eligible teams) *before* Pass 2 (`spawnBaseForTeam`). This guarantees an earlier team's factories or reactors can never cover a later team's metal spots. Ties are broken deterministically by ascending `teamID`, `dist2`, `x`, `z`. On metal maps or when `GG.resource_spot_finder` / `GG.metalSpots` reports no discrete spots, Pass 2 falls back cleanly to `spawnMetalMapMexes`.
3. **Factory Exit-Lane Clearance:** Every ground/sea factory must pass `isFactoryExitClear` (`Spring.Pos2BuildPos(defID, rawX, rawGy, rawZ, facing)`, `Spring.TestBuildOrder == 2`, `Spring.GetGroundNormal` slope check, `Spring.TestMoveOrder` using the branch constructor, and an unblocked `makeExitCorridorRect`). Only T1/T2 air plants skip ground exit checks—T3/T4 gantries spawned for an `air` branch still build ground units and receive full ground exit clearance checks (`isAirFactory == false`).
4. **Volatile Reactor Spacing:** Explosive power generators (`volatile = true`) place in the rear semicircle with three progressive padding passes (`VOLATILE_SPACING_IDEAL = 128`, `VOLATILE_SPACING_RELAXED = 64`, `VOLATILE_SPACING_MIN = 16`) so chain-reaction blast damage is minimized without silently dropping power on tight terrain.
5. **80% Energy-Stall Converter Cap & 90% Stockpile Clamp:** `spawnBaseForTeam` strictly caps spawned energy converters so `totalConvDraw <= 0.80 * totalEnergyMake` (`ENERGY_STALL_MAX_CONVERTER_RATIO = 0.80`), preventing frame-1 energy stalls. Starting resource top-ups are clamped to `0.90` of post-spawn storage (`STOCKPILE_STORAGE_CLAMP_RATIO = 0.90`) with a one-shot `GameFrame(2)` retry (`applyPendingStockpileTopUps`).
6. **Non-Destructive BAR `quick_start` Suppression:** `RoomManager.buildCustomLaunchPlan()` sets `modOptions.quick_start = 'disabled'` **only in the generated launch plan** while `custom.tierStart` is active. Never mutate `custom.modOptions.quick_start`, so disabling Tier Start restores the host's prior BAR `quick_start` choice automatically.
7. **`zzz_` Prefixing Everywhere:** All Tier Start configs, gadgets, and emitted ModOptions (`zzz_tier_start_config.lua`, `zzz_tier_start.lua`, `zzz_tier_start_*`) are prefixed with `zzz_` to avoid colliding with stock BAR files and to preserve replay-resume `UnitDefID` stability.
8. **Zero Local BAR Install Writes:** Never modify `~/.var/app/info.beyondallreason.bar/data`, `~/.local/state/Beyond All Reason`, or any local BAR install. Headless runs must always use `--isolation-dir` / `--write-dir` inside `.test-sandbox/` with file-only symlinks under `AI/`.
9. **Feature Pack vs. Unit Pack Separation:** `mutators/features/tier-start/` is a `features/` pack (never add `unit.json`, `pack.json`, or `modinfo.lua` inside it). `MutatorService.buildStandardMutatorForGameType` composes it via `TIER_START_FEATURE_ID = 'tier-start'` alongside any enabled `mutators/units/<unit_id>/` units into one `custom-std-<hash>.sdz`.

---

## 5. Verification Playbook

Run the static + TypeScript + Vitest checks on every change (works anywhere, no BAR install required):

```bash
npm run typecheck
npm run build
npm run validate:units
npm test
```

When BAR + `spring-headless` is installed locally, run the isolated headless Recoil + `BARb` verification harness (`scripts/verify-tier-start.mjs`) inside `.test-sandbox/`:

```bash
# Run all 7 scenarios (60s = 1800 frames each, ~1–2 min total)
npm run verify:tier-start

# Fail instead of skipping if local BAR is missing (recommended for local sign-off)
npm run verify:tier-start -- --require-engine

# Filter to specific scenarios or aliases:
npm run verify:tier-start -- t2 t3_custom t4
npm run verify:tier-start -- t3_stock coastal landlocked

# Useful debug flags:
npm run verify:tier-start -- t3_custom --frames 900 --keep-sandbox
npm run verify:tier-start -- t2_coastal --coastal-map "Supreme Isthmus v2.1"
```

### What `npm run verify:tier-start` Verifies
- **`TSV_CONFIG_AUDIT`** (`t2_landlocked` scenario): audits all non-`zzz_` stock Armada, Cortex, and Legion `UnitDefNames` referenced in `zzz_tier_start_config.lua` inside a live BAR + Legion match.
- **`TSV_INITIAL_UNITS` & `TSV_UNIT_META`**: confirms exact cumulative factories, constructors, mexes, power, converters, nanos, and storage spawn at expected elevations (`groundY < 0` for shipyards, `groundY >= 0` for land reactors in `coastal_sea`).
- **`TSV_MEX_EXTRACT` & `TSV_ECO`**: asserts frame-90 active metal extraction (`active == total`, `mInc > 0`), positive energy income, no frame-90 E-stall, and `convDraw <= 0.80 * energyMake`.
- **`TSV_BARB`**: verifies `BARb` AI actively builds/produces mobile units from the spawned factories by `targetFrame`.
- **Zero Errors:** scans `infolog.txt` for any Lua/engine/COB/model/texture errors touching `zzz_tier_start`, `zzz_mutator_buildoptions`, `game_energy_conversion`, or enabled custom units.
