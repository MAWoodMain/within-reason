# Tier Start (Skip-Start Mode) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` (recommended) or `superpowers:executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a lobby-wide Tier Start (`Off` / `T2` / `T3` / `T4`) + Economy Scale (`0.5×`–`3.0×`) mode with per-slot Starting Type (`Auto` / `Bots` / `Vehicles` / `Air`, plus `Sea` at T2 only), automatic in-game faction & terrain-aware base spawning for humans and `BARb` bots, headless Recoil verification, and an agent-ready maintenance guide.

**Architecture:** Shared types and preset contracts define `TierStartConfig` and per-slot `startBranch`. `RoomManager` validates T4 custom-unit gating, auto-downgrades `T4 → T3` on unit removal, coerces `sea → auto` at T3/T4, suppresses BAR `quick_start`, and serializes `zzz_tier_start_*` modOptions. `MutatorService` composes `mutators/features/tier-start/` (standalone or merged with `enabledCustomUnits`) into one deterministic `.sdz` containing the declarative `zzz_tier_start_config.lua` registry and `zzz_tier_start.lua` smart-placement gadget; `ModOptionsPanel` and `RosterBoard` expose the lobby controls.

**Tech Stack:** TypeScript (ESM workspaces: `shared`, `server`, `web`), Vitest, Recoil/BAR LuaRules gadgets (`luac -p` + isolated `spring-headless` inside `.test-sandbox/`).

**Spec:** `docs/superpowers/specs/2026-12-19-tier-start-design.md`

## Global Constraints

- NEVER modify any local BAR installation (`/home/matt/.var/app/info.beyondallreason.bar/data`, `~/.local/state/Beyond All Reason`); all Recoil runs MUST use `--isolation-dir` / `--write-dir` inside `.test-sandbox/`.
- NEVER modify `mutators/units/zzz_eco_*` in v1.
- All custom Lua gadgets/configs MUST be prefixed with `zzz_` and live under `mutators/features/tier-start/` (outside `mutators/units/` so drop-in unit auto-discovery and `npm run validate:units` ignore them).
- Tier Start applies ONLY to standard custom lobbies (`gameMode === 'standard'`); hidden and rejected/ignored in `moba` and `resume` modes.
- Economy Scale is clamped/validated to `[0.5, 3.0]` with step `0.25` and default `1.0`.
- T4 gating, auto-downgrade (`t4 → t3`), and UI lock badge require ONLY the 4 units `zzz_eco_t4_singularity_reactor`, `zzz_eco_t4_matter_synthesizer`, `zzz_eco_t4_quantum_vault`, `zzz_eco_t4_nano_array` (`TIER_START_REQUIRED_T4_UNITS`). The UI's one-click "Enable T4 Eco" button also enables `zzz_eco_t3_metal_extractor` as a convenience (`TIER_START_RECOMMENDED_T4_UNITS`).
- `Sea` starting branch is allowed at `t2` ONLY; disallowed at `t3` and `t4` (slots with `sea` coerce to `auto` on tier switch to `t3`/`t4`, and pure-water spawns at `t3`/`t4` skip cleanly with a team chat notice).
- When Tier Start is active, the generated start script MUST force `modOptions.quick_start = 'disabled'` while preserving the room's stored `custom.modOptions.quick_start`.
- `LobbyPreset.tierStart` uses `TierStartConfig | null | undefined`: `undefined` preserves current room Tier Start; `null` clears it to Off; an object applies it.
- Energy-stall invariant: spawned converter total capacity MUST NOT exceed `80%` of spawned power reactor energy output.

## Review Focus

- **Preset disables T4 units while T4 Tier Start is preserved:** Built-in or user preset clears `enabledCustomUnits` (leaving `tierStart: undefined`) while room is on `T4` → room MUST auto-downgrade `tierStart.tier` from `'t4'` to `'t3'` instead of staying in an invalid T4 state (tested in Task 4 & Task 5).
- **Non-host human attempts to edit another player's or bot's `startBranch`, or sets `sea` at T3/T4:** `RoomManager.updateSlotSettings` MUST reject editing another slot for non-hosts and reject `'sea'` whenever `tierStart.tier` is `'t3'` or `'t4'` (tested in Task 4).
- **Host disables `zzz_eco_t3_metal_extractor` while on `T4`:** Must NOT downgrade `T4 → T3` (only the 4 `TIER_START_REQUIRED_T4_UNITS` trigger downgrade), whereas disabling `zzz_eco_t4_quantum_vault` MUST downgrade `T4 → T3` (tested in Task 4).
- **Standalone Tier Start (zero custom units) vs. merged Tier Start + custom units `.sdz` download & launch:** `GET /api/rooms/:id/mutators/:fileName` and `start_match` MUST build, serve, and mount the `.sdz` when `tierStart` is active even when `enabledCustomUnits` is empty, and remove the mutator cleanly when both `tierStart` and `enabledCustomUnits` are cleared (tested in Task 3 & Task 4).
- **BAR `quick_start` conflict & restoration:** Enabling Tier Start while `custom.modOptions.quick_start = 'enabled'` MUST emit `quick_start = 'disabled'` in the start script without mutating `custom.modOptions.quick_start`, so turning Tier Start off restores the user's `quick_start` setting (tested in Task 4).

---

## File Structure

- `shared/src/types.ts` — Tier Start types (`TierStartTier`, `TierStartBranch`, `TierStartConfig`), canonical unit-set & scale constants, extensions to `CustomLobbyConfig`, `SlotAssignment`, `LobbyPreset`, `LobbyPresetBot`, `ClientWsMessage`.
- `server/src/catalog/presetStore.ts` — Persist/sanitize/clone `LobbyPreset.tierStart` (`TierStartConfig | null | undefined`) and `LobbyPresetBot.startBranch`.
- `mutators/features/tier-start/luarules/configs/zzz_tier_start_config.lua` — Declarative registry of factions, cumulative factory ladders, constructor priority lists, economy blueprints (T2 land/water, T3 stock/custom, T4 custom), and tier water gating.
- `mutators/features/tier-start/luarules/gadgets/zzz_tier_start.lua` — Synced frame-1 smart-placement gadget (faction detection, fair metal-spot partitioning, coastal/pure-water T2 handling, T3/T4 water guard, traversability + spiral placement, factory exit clearance, volatile reactor spacing, energy-stall cap, stockpile top-up).
- `server/src/mutators/mutatorService.ts` — Feature-pack discovery (`mutators/features/<id>/`) and unified `buildStandardMutatorForGameType` composing standalone features, standalone custom units, or merged units + features into one deterministic `.sdz` with `luac -p` checks.
- `server/src/rooms/roomManager.ts` — `tierStart` & `startBranch` validation, T4 unit gating & auto-downgrade, T3/T4 `sea` coercion, `zzz_tier_start_*` modOptions emission, `quick_start` suppression.
- `server/src/index.ts` — Unified standard-mode mutator resolver (`resolveStandardMutator`) across room creation, `update_custom_config`, mutator download endpoint, and `start_match`; WS/REST forwarding for `tierStart` and `startBranch`.
- `web/src/customLobbyLogic.ts` — Pure Tier Start UI logic (`getTierStartReadiness`, `formatTierStartPreview`, `isSeaBranchAllowed`, `mergeUnitsForTierStart`, `TIER_START_BRANCHES`).
- `web/src/components/ModOptionsPanel.ts` — Tier Start bar (tier selector, T4 lock + one-click enable, T3 custom-eco hint, Eco Scale slider + live preview, Quick Start pause notice) and preset save/apply integration.
- `web/src/components/RosterBoard.ts` — Conditional per-slot Starting Type selector on human & bot rows.
- `web/src/main.ts`, `web/src/custom-ux.css`, `web/src/roster.css` — Wire callbacks and styling.
- `scripts/verify-tier-start.mjs`, `package.json` — Isolated headless Recoil + `BARb` verification harness inside `.test-sandbox/`.
- `docs/TIER_START_GUIDE.md`, `AGENTS.md`, `docs/DEV_NOTEBOOK.md`, `HANDOFF.md` — Agent maintenance guide and milestone checkpoints.

---

### Task 1: Shared Types, Constants & Preset Persistence

**Files:**
- Modify: `shared/src/types.ts`
- Modify: `server/src/catalog/presetStore.ts`
- Test: `server/tests/catalog.test.ts`

**Interfaces:**
- Consumes: Existing `CustomLobbyConfig`, `SlotAssignment`, `LobbyPreset`, `LobbyPresetBot`, `ClientWsMessage` in `shared/src/types.ts`.
- Produces:
  - `export type TierStartTier = 't2' | 't3' | 't4';`
  - `export type TierStartBranch = 'auto' | 'bots' | 'vehicles' | 'air' | 'sea';`
  - `export interface TierStartConfig { tier: TierStartTier; ecoScale: number; }`
  - `export const TIER_START_ECO_SCALE_MIN = 0.5;`
  - `export const TIER_START_ECO_SCALE_MAX = 3.0;`
  - `export const TIER_START_ECO_SCALE_STEP = 0.25;`
  - `export const TIER_START_ECO_SCALE_DEFAULT = 1.0;`
  - `export const TIER_START_REQUIRED_T4_UNITS: readonly string[] = ['zzz_eco_t4_singularity_reactor', 'zzz_eco_t4_matter_synthesizer', 'zzz_eco_t4_quantum_vault', 'zzz_eco_t4_nano_array'];`
  - `export const TIER_START_RECOMMENDED_T4_UNITS: readonly string[] = [...TIER_START_REQUIRED_T4_UNITS, 'zzz_eco_t3_metal_extractor'];`
  - `export const TIER_START_CUSTOM_T3_UNITS: readonly string[] = ['zzz_eco_t3_metal_extractor', 'zzz_eco_t3_fusion_reactor', 'zzz_eco_t3_energy_converter', 'zzz_eco_t3_resource_vault', 'zzz_eco_t3_nano_spire'];`
  - `CustomLobbyConfig.tierStart?: TierStartConfig`
  - `SlotAssignment.startBranch?: TierStartBranch`
  - `LobbyPreset.tierStart?: TierStartConfig | null`
  - `LobbyPresetBot.startBranch?: TierStartBranch`
  - `ClientWsMessage` fields: `tierStart?: TierStartConfig | null` on `update_custom_config`, `startBranch?: TierStartBranch` on `add_ai_slot`, `startBranch?: TierStartBranch | null` on `update_slot_settings`.

- [ ] **Step 1: Write failing preset persistence tests in `server/tests/catalog.test.ts`**

Add tests asserting:
1. Saving a preset with `tierStart: { tier: 't2', ecoScale: 1.75 }` and `bots: [{ allyTeamId: 1, aiShortName: 'BARb', aiKind: 'skirmish', startBranch: 'vehicles' }]` persists and reloads both fields verbatim.
2. Saving a preset with `tierStart: null` persists `tierStart: null` (distinct from built-in presets where `tierStart` is `undefined`).
3. Saving a preset with out-of-range `ecoScale` (e.g. `5.0` or `0.1`) clamps/sanitizes to `[0.5, 3.0]`, and invalid `tier` or invalid `startBranch` is stripped/ignored cleanly on load.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run server/tests/catalog.test.ts`
Expected: FAIL (missing `tierStart` / `startBranch` fields or stripped by `PresetStore`).

- [ ] **Step 3: Add Tier Start types and constants to `shared/src/types.ts`**

Add the exact types, constants, and optional fields listed in `Interfaces` above. Ensure `shared` builds cleanly (`npm run build -w shared`).

- [ ] **Step 4: Update `server/src/catalog/presetStore.ts` to sanitize, clone, and persist `tierStart` and `bots[].startBranch`**

Preserve the exact 3-way semantics of `tierStart`:
- `undefined` → omit property (built-in / legacy preset does not touch room's Tier Start).
- `null` → store `tierStart: null` (explicitly clears room's Tier Start on apply).
- `{ tier, ecoScale }` → validate `tier` in `{'t2','t3','t4'}`, clamp `ecoScale` to `[0.5, 3.0]` rounded to 2 decimals.
Also sanitize `bot.startBranch` against `{'auto','bots','vehicles','air','sea'}`.

- [ ] **Step 5: Build `shared` and run `server/tests/catalog.test.ts`**

Run: `npm run build -w shared && npx vitest run server/tests/catalog.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add shared/src/types.ts server/src/catalog/presetStore.ts server/tests/catalog.test.ts
git commit -m "feat(tier-start): add shared types, constants, and preset persistence"
```

---

### Task 2: Tier Start Declarative Lua Registry & Smart-Placement Gadget

**Files:**
- Create: `mutators/features/tier-start/luarules/configs/zzz_tier_start_config.lua`
- Create: `mutators/features/tier-start/luarules/gadgets/zzz_tier_start.lua`

**Interfaces:**
- Consumes:
  - ModOptions: `zzz_tier_start_tier` (`'t2' | 't3' | 't4'`), `zzz_tier_start_eco_scale` (`'0.5'`..`'3'`), `zzz_tier_start_team_branches` (comma-separated `teamId:branch`, e.g. `'0:bots,1:auto'`).
  - BAR runtime globals: `UnitDefNames`, `UnitDefs`, `Game`, `Spring`, `GG.resource_spot_finder` (`isMetalMap`, `metalSpotsList`), optional `common/traversability_grid`.
- Produces:
  - `luarules/configs/zzz_tier_start_config.lua` returning table with:
    - `TIER_ORDER = { "t2", "t3", "t4" }`
    - `WATER_ALLOWED_TIERS = { t2 = true }`
    - `FACTORIES` (faction `arm`/`cor`/`leg` × branch `bots`/`vehicles`/`air`/`sea` × tier `t1`/`t2`/`t3`/`t4` preference lists — cumulative spawning walks `t1..targetTier`)
    - `CONSTRUCTORS` (faction × branch × tier preference lists, plus optional `keepT2Constructor` flag for future T3 constructors)
    - `ECONOMY` (`t2_land`, `t2_water`, `t3_land`, `t4_land` blueprints with ordered `{ units = {...}, baseCount, minCount, role, volatile? }` preference entries and `stockpile = { metal, energy }`)
    - `FACTION_PREFIXES = { arm = "arm", cor = "cor", leg = "leg" }`
    - `resolveFirstUnitDefID(candidates, UnitDefNames)` helper
  - `luarules/gadgets/zzz_tier_start.lua` (synced gadget, `layer = 20`, runs once on `GameFrame(1)`):
    - Detects faction per team from live commander's `unitDef.name` prefix (`arm`/`cor`/`leg`, fallback `arm`).
    - Partitions metal spots within `1400` elmos of active commanders by **nearest commander** (deterministic tie-break by `teamID`) before placing mexes.
    - Handles T2 land, T2 coastal Sea (commander on dry land `y >= 0` + `sea` branch → shipyards/sea con/floating nanos in water, T2 eco on dry shore), T2 pure-water Sea (`y < 0` → all underwater T2 buildings), and T2 landlocked Sea fallback (`bots` + team chat notice).
    - Enforces T3/T4 land-only v1 policy: coerces `sea` → `bots`, and if commander spawned in water (`y < 0`) with no usable dry land within `1400` elmos, emits a team chat notice and skips cleanly.
    - Places buildings in priority order: largest factory → smaller factories (with open exit-lane check in front of facing direction) → constructors near primary factory exit → nano turrets within `0.85 * buildDistance` of primary factories → volatile reactors on rear semicircle with spacing padding → converters (capped at `<= 0.80 * spawnedEnergyOutput`) & storage on rear semicircle.
    - Tops up team metal & energy stockpiles to `min(target * ecoScale, storage * 0.90)` after storage structures spawn.
    - Emits structured `[zzz_tier_start]` summary log line per spawned team (for headless verification & debugging).

- [ ] **Step 1: Create `mutators/features/tier-start/luarules/configs/zzz_tier_start_config.lua`**

Implement the full declarative config table matching every verified Armada, Cortex, Legion, and custom `zzz_eco_*` UnitDef ID from Spec §4.4 (including `leganavalmex`, `leganavalfusion`, `leganavaleconv`, `leguwmstore`, `leguwestore`, `armuwadvms`/`armuwadves`, `coruwadvms`/`coruwadves`, `legadvshipyard`, `leganavyconsub`). Add clear inline comments explaining every section for future agents.

- [ ] **Step 2: Create `mutators/features/tier-start/luarules/gadgets/zzz_tier_start.lua`**

Implement the synced gadget with defensive `pcall` around optional BAR modules (`common/traversability_grid`), deterministic tie-breaking, nearest-commander metal spot partitioning, factory exit clearance verification, volatile reactor spacing, energy-stall safety cap (`<= 80%` converter draw of total spawned `energyMake`), and structured `[zzz_tier_start]` `Spring.Echo` logging.

- [ ] **Step 3: Syntax-check and static-verify both Lua files**

Run: `luac -p mutators/features/tier-start/luarules/configs/zzz_tier_start_config.lua mutators/features/tier-start/luarules/gadgets/zzz_tier_start.lua`
Expected: Exit code 0 with zero syntax errors.

- [ ] **Step 4: Commit**

```bash
git add mutators/features/tier-start/
git commit -m "feat(tier-start): add declarative config registry and smart-placement Lua gadget"
```

---

### Task 3: Feature-Pack Discovery & Composition in `MutatorService`

**Files:**
- Modify: `server/src/mutators/mutatorService.ts`
- Test: `server/tests/mutatorService.test.ts`

**Interfaces:**
- Consumes: `mutators/features/tier-start/` from Task 2; existing `MutatorService` archive builder & `luac -p` checker.
- Produces:
  - `export const TIER_START_FEATURE_ID = 'tier-start';`
  - `MutatorService.hasFeaturePack(featureId: string): boolean`
  - `MutatorService.buildStandardMutatorForGameType(options: { unitIds?: string[]; featureIds?: string[]; baseGameType: string; roomId: string; gameMode?: CustomGameMode }): BuiltMutatorArchive`
    - Accepts featureIds only, unitIds only, or both merged into a single deterministic `.sdz` archive (rejects if both are empty).
    - Validates every `.lua` file inside each feature pack with `luac -p` during build.
    - Archive ID format:
      - Units only → preserves existing `custom-units-<hash>` compatibility.
      - Features only or Units + Features → `custom-std-<hash>` (where hash covers sorted unit IDs, sorted feature IDs, and feature file content hashes so Lua edits automatically bust cache!).
    - Ensures `mutators/features/` is NEVER discovered by `listUnits()` or `listCatalog()`.

- [ ] **Step 1: Write failing tests in `server/tests/mutatorService.test.ts`**

Add tests asserting:
1. `mutatorService.hasFeaturePack('tier-start')` returns `true`, and `listUnits()` / `listCatalog()` do NOT include any entries from `mutators/features/tier-start`.
2. `buildStandardMutatorForGameType({ featureIds: ['tier-start'], baseGameType, roomId })` produces a valid `.sdz` zip containing `modinfo.lua`, `luarules/configs/zzz_tier_start_config.lua`, and `luarules/gadgets/zzz_tier_start.lua`, with `modinfo.lua` depending on `baseGameType`.
3. `buildStandardMutatorForGameType({ unitIds: ['zzz_eco_t3_fusion_reactor'], featureIds: ['tier-start'], baseGameType, roomId })` produces a single `.sdz` containing BOTH the custom unit files + `zzz_mutator_buildoptions.lua` AND the `zzz_tier_start*` Lua files, with a deterministic hash that changes if a feature file changes.
4. Rejects unknown feature IDs and rejects when both `unitIds` and `featureIds` are empty.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run server/tests/mutatorService.test.ts`
Expected: FAIL (`hasFeaturePack` / `buildStandardMutatorForGameType` not defined).

- [ ] **Step 3: Implement feature discovery and `buildStandardMutatorForGameType` in `server/src/mutators/mutatorService.ts`**

Add `resolveFeaturesDir` (sibling `features/` under each mutators dir), safe recursive file collection (rejecting `modinfo.lua`, `pack.json`, hidden/traversal paths), `luac -p` syntax verification on feature `.lua` files, content-hashed cache keys, and `buildStandardMutatorForGameType`. Keep `buildComposedUnitsForGameType` delegating or fully backward-compatible.

- [ ] **Step 4: Run tests and unit validator**

Run: `npx vitest run server/tests/mutatorService.test.ts && npm run validate:units`
Expected: All `mutatorService.test.ts` tests PASS and `validate:units` reports zero warnings/errors.

- [ ] **Step 5: Commit**

```bash
git add server/src/mutators/mutatorService.ts server/tests/mutatorService.test.ts
git commit -m "feat(tier-start): support feature-pack composition in MutatorService"
```

---

### Task 4: Room State, Validation, `modOptions` Serialization & Server API Wiring

**Files:**
- Modify: `server/src/rooms/roomManager.ts`
- Modify: `server/src/index.ts`
- Test: `server/tests/customRoomApi.test.ts`

**Interfaces:**
- Consumes: Task 1 types/constants (`TierStartConfig`, `TierStartBranch`, `TIER_START_REQUIRED_T4_UNITS`, `TIER_START_ECO_SCALE_MIN/MAX`) and Task 3 (`MutatorService.buildStandardMutatorForGameType`, `TIER_START_FEATURE_ID`).
- Produces:
  - `RoomManager.createCustomRoom` accepts optional `tierStart?: TierStartConfig` and `bots[].startBranch?: TierStartBranch`.
  - `RoomManager.updateCustomConfig` accepts `tierStart?: TierStartConfig | null`:
    - Rejects non-null `tierStart` in `moba` mode (`400`).
    - Validates `tier` (`'t2'|'t3'|'t4'`) and `ecoScale` in `[0.5, 3.0]`.
    - Validates `tier === 't4'` against the **effective** `enabledCustomUnits` (post-patch) containing all 4 `TIER_START_REQUIRED_T4_UNITS`; otherwise throws `RoomError('TIER_START_MISSING_T4_UNITS', ..., 400)`.
    - If `enabledCustomUnits` is updated and drops any of the 4 `TIER_START_REQUIRED_T4_UNITS` while `tierStart.tier === 't4'` (and `patch.tierStart` wasn't explicitly set to `'t4'`), auto-downgrades `custom.tierStart.tier = 't3'`. (Dropping `zzz_eco_t3_metal_extractor` alone does NOT downgrade.)
    - When `custom.tierStart?.tier` becomes `'t3'` or `'t4'`, coerces any slot with `slot.startBranch === 'sea'` to `'auto'`.
  - `RoomManager.updateSlotSettings` accepts `startBranch?: TierStartBranch | null`:
    - Human may update own claimed slot; host may update any slot (including bots).
    - Rejects `'sea'` when `custom.tierStart?.tier` is `'t3'` or `'t4'`.
  - `RoomManager.addAiSlot` accepts optional `startBranch?: TierStartBranch` (same T3/T4 `'sea'` guard).
  - `RoomManager.buildCustomStartScriptInput()` when `custom.gameMode === 'standard' && custom.tierStart`:
    - Sets `modOptions.zzz_tier_start_tier = custom.tierStart.tier`.
    - Sets `modOptions.zzz_tier_start_eco_scale = String(custom.tierStart.ecoScale)`.
    - Sets `modOptions.zzz_tier_start_team_branches = '<teamId>:<branch>,...'` for all active teams (default `'auto'`).
    - Sets `modOptions.quick_start = 'disabled'` in emitted `modOptions` WITHOUT mutating `custom.modOptions.quick_start`.
  - `server/src/index.ts`:
    - Unified helper `resolveStandardCustomMutators(roomId, baseGameType, enabledUnits, tierStart)` used across `POST /api/rooms/custom`, WS `update_custom_config`, `GET /api/rooms/:id/mutators/:fileName`, and WS `start_match`.
    - Forwards `tierStart` on `update_custom_config` & `POST /api/rooms/custom`, and `startBranch` on `update_slot_settings` & `add_ai_slot`.

- [ ] **Step 1: Write failing API & RoomManager tests in `server/tests/customRoomApi.test.ts`**

Add tests covering every Review Focus & spec rule:
1. Setting `tierStart: { tier: 't2', ecoScale: 1.5 }` without any custom units builds & attaches a `custom-std-*` mutator archive and serves it via `GET /api/rooms/:id/mutators/:fileName`; clearing `tierStart: null` clears `custom.mutators`.
2. Setting `tierStart: { tier: 't4', ecoScale: 1 }` without the 4 required T4 units fails with `TIER_START_MISSING_T4_UNITS`; sending `enabledCustomUnits: [...TIER_START_RECOMMENDED_T4_UNITS]` alongside `tierStart: { tier: 't4', ecoScale: 1 }` succeeds and builds a merged `.sdz` containing both custom units and `zzz_tier_start.lua`.
3. Disabling `zzz_eco_t3_metal_extractor` while on `T4` keeps `tier === 't4'`; disabling `zzz_eco_t4_quantum_vault` (or applying an `enabledCustomUnits: []` clear) auto-downgrades `tierStart.tier` from `'t4'` → `'t3'`.
4. Setting `startBranch: 'sea'` succeeds at `T2` (self for human, host for bot), fails for non-host editing another player's/bot's slot, auto-coerces to `'auto'` when switching `T2 → T3`, and rejects `'sea'` while at `T3`/`T4`.
5. `buildCustomStartScriptInput()` emits `zzz_tier_start_tier`, `zzz_tier_start_eco_scale`, `zzz_tier_start_team_branches`, and forces `quick_start: 'disabled'` while keeping `custom.modOptions.quick_start = 'enabled'` intact after clearing `tierStart`.
6. Rejects `tierStart` in `moba` mode.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run server/tests/customRoomApi.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement Tier Start state, validation, and start-script serialization in `server/src/rooms/roomManager.ts`**

Follow the exact `lane` / `enabledCustomUnits` patterns in `roomManager.ts` and implement all rules in `Interfaces` above.

- [ ] **Step 4: Wire `resolveStandardCustomMutators` and WS/REST handlers in `server/src/index.ts`**

Ensure `update_custom_config` handles simultaneous `enabledCustomUnits` + `tierStart` updates (validating & computing the effective `tierStart` — including T4→T3 downgrade — before building the `.sdz`), `GET /api/rooms/:id/mutators/:fileName` rebuilds/serves feature-only and merged archives cleanly, and `start_match` mounts the composed archive.

- [ ] **Step 5: Run tests**

Run: `npx vitest run server/tests/customRoomApi.test.ts server/tests/roomApi.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add server/src/rooms/roomManager.ts server/src/index.ts server/tests/customRoomApi.test.ts
git commit -m "feat(tier-start): wire RoomManager validation, modOptions, and server mutator composition"
```

---

### Task 5: Lobby Web UI — Tier Start Bar, One-Click T3/T4 Helpers, Preset Wiring & Per-Slot Start Type

**Files:**
- Modify: `web/src/customLobbyLogic.ts`
- Modify: `web/src/components/ModOptionsPanel.ts`
- Modify: `web/src/components/RosterBoard.ts`
- Modify: `web/src/main.ts`
- Modify: `web/src/custom-ux.css`
- Modify: `web/src/roster.css`
- Test: `web/tests/customLobby.test.ts`
- Test: `web/tests/roster.test.ts`

**Interfaces:**
- Consumes: Task 1 shared types & constants (`TierStartTier`, `TierStartBranch`, `TierStartConfig`, `TIER_START_*`), Task 4 WS payloads (`update_custom_config.tierStart`, `update_slot_settings.startBranch`, `add_ai_slot.startBranch`).
- Produces:
  - In `web/src/customLobbyLogic.ts`:
    - `export const TIER_START_BRANCHES: readonly { key: TierStartBranch; label: string; short: string }[]`
    - `export function isSeaBranchAllowed(tier: TierStartTier | null | undefined): boolean` (`tier === 't2'`)
    - `export function getTierStartReadiness(enabledUnits: readonly string[] | undefined): { hasAllT4Required: boolean; missingT4Units: string[]; hasAnyCustomT3: boolean; hasAllCustomT3: boolean }`
    - `export function mergeUnitsForTierEnable(enabledUnits: readonly string[] | undefined, target: 't3' | 't4'): string[]` (for `'t3'` adds `TIER_START_CUSTOM_T3_UNITS`; for `'t4'` adds `TIER_START_RECOMMENDED_T4_UNITS`, preserving existing units without duplicates)
    - `export function formatTierStartPreview(tier: TierStartTier, ecoScale: number, enabledUnits: readonly string[] | undefined): string`
  - In `ModOptionsPanel.ts`:
    - `ModOptionsConfigUpdatePayload` adds `tierStart?: TierStartConfig | null`.
    - Renders a **Tier Start** bar right below the Custom Units bar in standard custom lobbies only (hidden in MOBA/resume):
      - Segmented buttons: `Off` | `T2` | `T3` | `T4` (disabled for non-hosts; `T4` shows lock badge when `!hasAllT4Required`; clicking `T4` or **"Enable T4 Eco"** button when locked enables `mergeUnitsForTierEnable(enabled, 't4')` + sets `tierStart: { tier: 't4', ecoScale }` in one `onUpdateCustomConfig` call).
      - When `T3` active and `!hasAllCustomT3`, shows subtle hint + host **"Enable Custom T3 Eco"** button.
      - When active, renders Economy Scale range slider (`0.5`–`3.0`, step `0.25`) + formatted label (`1.0× Standard`, `0.5× Lean`, `2.0× Boom`) + `formatTierStartPreview(...)` line.
      - When active and `custom.modOptions.quick_start` is non-empty and not `'disabled'`, shows notice badge: `"BAR Quick Start is paused while Tier Start is active"`.
    - Preset save writes `tierStart: custom.tierStart ?? null` and `bots[].startBranch`.
    - Preset apply: if `preset.tierStart !== undefined`, includes `tierStart: preset.tierStart` in the `onUpdateCustomConfig` patch; if `preset.tierStart === undefined`, omits `tierStart` so room's current Tier Start is preserved (and server auto-downgrades T4→T3 if preset cleared T4 units).
  - In `RosterBoard.ts`:
    - `RosterBoardProps.onUpdateSlotSettings` and `onAddAiSlot` accept `startBranch?: TierStartBranch | null`.
    - When `!isMoba && state.customLobby?.tierStart`, renders a compact Starting Type `<select>` on every human & bot slot row (`Auto`, `Bots`, `Vehicles`, `Air`, `Sea`), with `Sea` option `disabled` + tooltip `"Sea start is T2-only until T3/T4 water buildings are added"` when `tier !== 't2'`. Editable by slot owner (human self) or host (any slot including bots).

- [ ] **Step 1: Write failing unit tests in `web/tests/customLobby.test.ts` and `web/tests/roster.test.ts`**

Add tests for:
1. `isSeaBranchAllowed('t2') === true`, `isSeaBranchAllowed('t3') === false`, `isSeaBranchAllowed('t4') === false`.
2. `getTierStartReadiness` distinguishes all-4 T4 required vs missing one (and ignores missing `zzz_eco_t3_metal_extractor` for `hasAllT4Required`).
3. `mergeUnitsForTierEnable` adds `TIER_START_RECOMMENDED_T4_UNITS` for `'t4'` and `TIER_START_CUSTOM_T3_UNITS` for `'t3'` without duplicates.
4. `formatTierStartPreview` reflects T2, T3 stock vs T3 custom, T4 custom, and `ecoScale` scaling.

- [ ] **Step 2: Run web tests to verify failure**

Run: `npx vitest run web/tests/customLobby.test.ts web/tests/roster.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement helpers in `web/src/customLobbyLogic.ts`**

Implement the exact exported functions and constants in `Interfaces`.

- [ ] **Step 4: Implement Tier Start bar & preset wiring in `web/src/components/ModOptionsPanel.ts`, per-slot Starting Type in `web/src/components/RosterBoard.ts`, WS forwarding in `web/src/main.ts`, and styles in `web/src/custom-ux.css` & `web/src/roster.css`**

Keep non-host views read-only for lobby-wide Tier Start controls, while letting each human edit their own slot's Starting Type (and host edit any slot).

- [ ] **Step 5: Run typecheck, full build, and web tests**

Run: `npm run typecheck && npm run build && npx vitest run web/tests/customLobby.test.ts web/tests/roster.test.ts`
Expected: Zero TS errors, clean build, all tests PASS.

- [ ] **Step 6: Commit**

```bash
git add web/src/customLobbyLogic.ts web/src/components/ModOptionsPanel.ts web/src/components/RosterBoard.ts web/src/main.ts web/src/custom-ux.css web/src/roster.css web/tests/customLobby.test.ts web/tests/roster.test.ts
git commit -m "feat(tier-start): add lobby Tier Start controls, one-click T3/T4 helpers, and per-slot start type UI"
```

---

### Task 6: Isolated Headless Recoil + `BARb` Verification Harness & Engine Tuning

**Files:**
- Create: `scripts/verify-tier-start.mjs`
- Modify: `package.json` (add `"verify:tier-start": "node scripts/verify-tier-start.mjs"`)
- Modify (if real-engine tuning reveals issues): `mutators/features/tier-start/luarules/gadgets/zzz_tier_start.lua`, `mutators/features/tier-start/luarules/configs/zzz_tier_start_config.lua`

**Interfaces:**
- Consumes: Built `server` (`MutatorService`), `mutators/features/tier-start/`, read-only local BAR data dir (`resolveDefaultBarDataDir`, `resolveEngineDir`), isolated write dir inside `.test-sandbox/tier-start-verify/`.
- Produces:
  - `scripts/verify-tier-start.mjs` running isolated `spring-headless` matches with an ephemeral verification observer gadget (just like `cliVerifyEngine.ts`) across scenarios:
    1. **T2 (`1.0×`):** Team 0 (`BARb`, `bots`) vs Team 1 (`BARb`, `vehicles`), asserting T1+T2 labs, T2 con, active mex extraction (`metalIncome > 0`), net positive energy (`energyIncome > 0`), zero `zzz_tier_start` Lua errors, and `BARb` producing units within 60s of simulation (`1800` frames).
    2. **T2 Air (`2.0×`):** Verify `ecoScale = 2.0` scales building counts cleanly without E-stall.
    3. **T3 Stock (`1.0×`, no custom units):** Verify T1+T2+T3 Gantry + stock AFUS + T2 converters + `BARb` activity.
    4. **T3 Custom (`1.0×`, `zzz_eco_t3_*` enabled):** Verify custom T3 Fusion, Converters, Vault, Nano Spires, Deep-Core Mexes spawn & extract properly.
    5. **T4 Custom (`1.0×`, `zzz_eco_t4_*` + `zzz_eco_t3_metal_extractor` enabled):** Verify T1+T2+T3 Gantry + Singularity Reactor + Matter Synthesizers + Quantum Vault + Nano Arrays spawn with positive net energy and zero errors.
    6. **Coastal Sea T2 (optional auto-run when `Supreme Isthmus v2.1` is locally cached):** Verify coastal Sea split-base places shipyards in water and T2 eco on land (or graceful fallback on land-only map).

- [ ] **Step 1: Implement `scripts/verify-tier-start.mjs` and add `"verify:tier-start"` script to `package.json`**

Use `--isolation-dir` / `--write-dir` strictly inside `.test-sandbox/tier-start-verify/`, never touching `~/.var/app/info.beyondallreason.bar/data`. Support optional CLI filter (e.g. `npm run verify:tier-start -- t2 t3_custom t4`) for fast iteration.

- [ ] **Step 2: Run full headless verification suite**

Run: `npm run build && npm run verify:tier-start`
Expected: Every scenario passes with exact expected factory ladders, active mex extraction, positive net energy, `BARb` unit production verified, and zero Lua errors in `infolog.txt`.

- [ ] **Step 3: Fix any real-engine placement, mex-extraction, or `BARb` findings and re-run `npm run verify:tier-start`**

Verify all fixes cleanly and ensure `luac -p` passes on updated Lua files.

- [ ] **Step 4: Commit**

```bash
git add scripts/verify-tier-start.mjs package.json mutators/features/tier-start/
git commit -m "test(tier-start): add isolated headless Recoil + BARb verifier and engine fixes"
```

---

### Task 7: Agent Maintenance Guide, `AGENTS.md` Pointer & Project Checkpoints

**Files:**
- Create: `docs/TIER_START_GUIDE.md`
- Modify: `AGENTS.md`
- Modify: `docs/DEV_NOTEBOOK.md`
- Modify: `HANDOFF.md`

**Interfaces:**
- Consumes: Final verified file paths, schema keys, and CLI commands from Tasks 1–6.
- Produces:
  - `docs/TIER_START_GUIDE.md` covering:
    1. Architecture & file map (UI → Shared → RoomManager → MutatorService → `modOptions` → Lua).
    2. Declarative registry reference (`zzz_tier_start_config.lua`: `FACTORIES`, `CONSTRUCTORS`, `ECONOMY`, `WATER_ALLOWED_TIERS`).
    3. Concrete copy-paste extension recipes for future agents:
       - Adding a T3 Constructor (including `keepT2Constructor` semantics and `BARb` verification).
       - Adding a T4 Factory.
       - Adding new custom economy buildings or a new tier (matched power↔converter scaling & 80% energy-stall guard).
       - Enabling T3/T4 Water / Sea starts once underwater T3/T4 eco units exist (exact files to lift the T2-only Sea guard).
       - Adding a new faction or branch.
    4. Invariants to preserve (fair nearest-commander mex partitioning, factory exit clearance, volatile reactor spacing, `quick_start` suppression, `zzz_` prefixing, zero local BAR install writes).
    5. Verification commands (`npm test`, `npm run validate:units`, `npm run verify:tier-start`).
  - `AGENTS.md` updated with a concise pointer to `docs/TIER_START_GUIDE.md` and `npm run verify:tier-start`.
  - `docs/DEV_NOTEBOOK.md` & `HANDOFF.md` updated with timestamped milestone summary.

- [ ] **Step 1: Write `docs/TIER_START_GUIDE.md` and update `AGENTS.md`**

Ensure every file path, function name, Lua table key, and unit ID matches the actual implemented code verbatim.

- [ ] **Step 2: Update `docs/DEV_NOTEBOOK.md` and `HANDOFF.md`**

Append concise timestamped entry (`2026-12-19`) and refresh `Current State` in `HANDOFF.md`.

- [ ] **Step 3: Run full verification suite**

Run: `npm run typecheck && npm run build && npm run validate:units && npm test`
Expected: Zero errors, all unit/integration/E2E tests PASS.

- [ ] **Step 4: Commit**

```bash
git add docs/TIER_START_GUIDE.md AGENTS.md docs/DEV_NOTEBOOK.md HANDOFF.md
git commit -m "docs(tier-start): add agent maintenance guide and update repo handoff"
```
