# Tier Start (Skip-Start Mode) — Design Document

**Date:** 2026-12-19  
**Project Directory:** `/home/matt/code/within-reason`  
**Status:** Approved (2026-12-19)

---

## 1. Intent & Why

In standard Beyond All Reason (BAR) matches, players spend the first 10–20 minutes building up a T1 economy before reaching T2, T3, or custom T4 gameplay. For casual custom lobbies with friends and `BARb` AI bots, players often want to skip straight to higher-tier action at frame 0 — for example, choosing **T2 Bots** and immediately starting with a T1 + T2 bot factory ladder, a T2 constructor, and a playable, scalable T2 economy.

Because this repository is actively extended by both humans and coding agents (for example, adding custom T3/T4 economy buildings today, and likely T3 constructors or T4 factories in the future), the Tier Start system must be **data-driven, modular, and thoroughly documented** so future additions integrate cleanly without breaking placement, economy balance, or bot compatibility.

---

## 2. Goals, Non-Goals, and Anti-Goals

### Goals
- **Lobby-Wide Tier & Economy Controls:** In standard custom lobbies, the host can enable Tier Start (`Off` / `T2` / `T3` / `T4`) and tune an **Economy Scale** slider (`0.5×` – `3.0×`, step `0.25×`, default `1.0×`).
- **Per-Slot Starting Type:** Whenever Tier Start is enabled, every human and bot slot in the lobby roster gains a **Starting Type** selector (`Auto` / `Bots` / `Vehicles` / `Air`, plus `Sea` at **T2**). Humans can change their own slot; the host can change any slot (including bots).
- **Cumulative Factory Ladder:** Each player/bot spawns with all lower-tier factories in their chosen branch plus their target tier's factory and an appropriate constructor:
  - **T2:** T1 Lab + T2 Lab + T2 Constructor + scaled T2 Economy (supports land branches + coastal & pure-water Sea).
  - **T3:** T1 Lab + T2 Lab + T3 Land Experimental Gantry + T2 Constructor (or future T3 Constructor when available) + scaled T3 Economy (land-only for v1).
  - **T4:** T1 Lab + T2 Lab + T3 Land Experimental Gantry (plus any future T4 Factory when registered & enabled) + highest available Constructor + scaled T4 Economy (land-only for v1).
- **In-Game Faction Resolution (Zero Lobby Faction Coupling):** Faction is resolved automatically in-game at match start from each team's actual spawned commander (`armcom`, `corcom`, `legcom`), preserving in-game faction switching and `Random` faction selection without requiring lobby-side faction setup.
- **Map-Variance Resilience:** Automatically handles varied maps (flat, sloped/cliffs, discrete metal spots vs. metal maps, coastal & pure-water Sea at T2, crowded ally startboxes) via terrain-aware placement, team-fair metal spot claiming, and graceful landlocked-Sea fallback.
- **Custom T3 & T4 Integration (Without Modifying `mutators/units/zzz_eco_*`):**
  - **T3** is always selectable — automatically uses custom `zzz_eco_t3_*` buildings when enabled in Custom Units, and falls back cleanly to stock BAR AFUS + T2 Moho + T2 Converters/Nanos when they are not enabled.
  - **T4** unlocks when the **4** custom `zzz_eco_t4_*` economy units (`zzz_eco_t4_singularity_reactor`, `zzz_eco_t4_matter_synthesizer`, `zzz_eco_t4_quantum_vault`, `zzz_eco_t4_nano_array`) are enabled, with a one-click helper button in the lobby UI that enables those 4 units (plus `zzz_eco_t3_metal_extractor` as a convenience).
- **Full Bot Support:** Works identically for `BARb` skirmish bots and Lua AIs, verified in automated headless Recoil runs under `.test-sandbox/` (bots produce units from spawned factories, maintain positive economy, and expand without stalling or crashing).
- **Preset Support:** `LobbyPreset` persists and restores Tier Start config and per-bot starting types cleanly.
- **Agent-Ready Maintenance Guide:** Ships `docs/TIER_START_GUIDE.md` (linked from `AGENTS.md`) explaining the declarative unit registry, placement invariants, economy-balance rules, and verification workflow for future agents modifying or extending the system (e.g., adding T3 constructors or T4 factories).

### Non-Goals
- **Interactive pre-game manual base placement UI:** Deferred; automatic placement around the chosen start point is the chosen v1 approach (Approach 1).
- **MOBA mode or Replay Resume support:** Tier Start applies strictly to standard custom lobbies (`gameMode === 'standard'`). It is hidden and ignored in `moba` mode and `resume` rooms.
- **Custom `BARb` AI build-order profiles for custom `zzz_eco_t3/t4_*` buildings:** Bots operate their pre-spawned T3/T4 economy and scale normally using stock BAR buildings. Teaching `BARb` to build additional custom `zzz_eco_*` structures is out of scope for v1 (noted as a future extension point in `docs/TIER_START_GUIDE.md`).
- **Creating new T4 factory units or modifying `mutators/units/zzz_eco_*`:** Out of scope here; T4 starts use the T3 Experimental Gantry + existing custom T4 economy until future additions register T4 factories or water variants in the config table.
- **T3 / T4 water or Sea starts:** Intentionally disallowed for v1 because custom `zzz_eco_t3_*` and `zzz_eco_t4_*` structures are land-only (`maxwaterdepth = 0`) and excluded from naval constructors. `Sea` branch is available at **T2 only** for now, and T3/T4 water support is documented in `docs/TIER_START_GUIDE.md` as an explicit future extension point if T3/T4 water buildings are added later.

### Anti-Goals (Failure Conditions)
- **Modifying the local BAR installation:** Never write to `~/.var/app/info.beyondallreason.bar/data` or any user BAR folder; all headless Recoil tests stay inside `.test-sandbox/`.
- **Fighting BAR's built-in Quick Start gadget:** If both are enabled simultaneously, `game_quick_start` would deduct 800m and compete for the same metal spots. Tier Start must suppress `quick_start` automatically when active.
- **Unplayable spawns or instant E-stalls:** Spawning factories with blocked exit lanes, overlapping buildings, land buildings underwater, or converters drawing more energy than the spawned reactors produce is a hard failure.
- **Allies stealing each other's mexes:** Metal spots must be partitioned by nearest commander so teammates spawning close together don't lose their local mexes to whichever `teamID` is processed first.
- **Shifting stock BAR `UnitDefID`s or colliding gadget names:** All mutator gadgets and config files must be prefixed with `zzz_`.

---

## 3. Approaches Considered & Chosen

### Approach 1 (Selected): Automatic Smart-Placement Gadget (`zzz_tier_start`)
- **How it works:** When Tier Start is active, `MutatorService` composes a lightweight `zzz_tier_start` LuaRules gadget + declarative config table into the match's `.sdz` mutator (working both standalone and merged with any enabled custom units). On `GameFrame(1)`, right after BAR's `game_initial_spawn` spawns each team's commander with its in-game chosen faction, the gadget automatically places the cumulative factory ladder, constructor, and scaled economy around each commander using BAR's metal-spot finder, traversability grid, `Spring.Pos2BuildPos`, and `Spring.TestBuildOrder`.
- **Trade-offs:** Zero pre-game friction, works identically for humans and bots across arbitrary map geometry, and cleanly scoped. Players control where their base forms via their commander start point rather than hand-placing individual starter buildings.

### Approach 2 (Rejected): Hybrid Pre-Game Manual Placement + Auto-Spawn Fallback
- **How it works:** Builds all of Approach 1 (still required for bots and unplaced buildings), plus a custom LuaUI pre-game placement widget and temporary commander buildlist injection so humans can manually place ghost buildings before `GameStart`.
- **Trade-offs:** Gives pixel-level layout control to humans, but roughly doubles complexity (unsynced/synced protocol, custom UI, pre-game buildlist shims, partial-placement reconciliation) and slows down match starts. Can still be layered on top of Approach 1 in the future if ever wanted.

### Approach 3 (Ruled Out): Starting Resource Boost + Instant-Build Commander Aura
- **How it works:** Give huge starting resources, temporarily unlock higher-tier factories on commanders, and grant 100× buildpower for 30 seconds.
- **Why ruled out:** Fails the bot requirement (`BARb` will not exploit a temporary instant-build window or build T2/T3 factories with its commander) and still forces manual base building at match start.

---

## 4. Decided Design & Architecture

### 4.1 Data Model & Shared Contracts (`shared/src/types.ts`)

```ts
export type TierStartTier = 't2' | 't3' | 't4';
export type TierStartBranch = 'auto' | 'bots' | 'vehicles' | 'air' | 'sea';

export interface TierStartConfig {
  tier: TierStartTier;
  /** Economy scale multiplier, clamped to [0.5, 3.0], step 0.25, default 1.0 */
  ecoScale: number;
}
```

- `CustomLobbyConfig`: add optional `tierStart?: TierStartConfig`. Absent/undefined means Tier Start is **Off**.
- `SlotAssignment`: add optional `startBranch?: TierStartBranch` (omitted or `'auto'` means Auto). Follows the exact same lifecycle, permission, and validation pattern as `lane?: MobaLaneRole` in `roomManager.ts`.
- `LobbyPreset`: add optional `tierStart?: TierStartConfig | null`.
  - **Preset-apply semantics (matches `enabledCustomUnits`):** `undefined` (built-in or legacy presets) leaves the room's current `tierStart` untouched (except triggering the T4→T3 auto-downgrade if the preset clears required T4 units); `null` (user-saved preset with Tier Start explicitly Off) resets the room's Tier Start back to Off; a `TierStartConfig` object applies that tier and scale.
- `LobbyPresetBot`: add optional `startBranch?: TierStartBranch`.

### 4.2 Lobby State, Permissions & `modOptions` Contract (`server/src/rooms/roomManager.ts`)

- **Room config updates:** Host can set/clear `tierStart` via `updateCustomConfig` (ignored/rejected in `moba` mode).
  - Validation: `tier` must be `'t2' | 't3' | 't4'`; `ecoScale` must be finite and clamped/validated to `[0.5, 3.0]` (rounded to 2 decimal places).
  - If `tier === 't4'` and the required custom T4 economy units (`zzz_eco_t4_singularity_reactor`, `zzz_eco_t4_matter_synthesizer`, `zzz_eco_t4_quantum_vault`, `zzz_eco_t4_nano_array`) are not all present in `enabledCustomUnits`, reject with a clear validation error (`TIER_START_MISSING_T4_UNITS`) unless the client sends the updated `enabledCustomUnits` alongside `tierStart` (e.g., via the UI's one-click button). If the host later disables a required T4 economy unit while `tierStart.tier === 't4'`, automatically step `tierStart.tier` down to `'t3'` so the room never enters an invalid launch state (Designer Call).
- **Per-slot branch updates:** Via `updateSlotSettings` (same permissions as faction/lane: a human player may update their own claimed slot's `startBranch`; the host may update any slot including AI bots). Reset/ignored when `tierStart` is off or in `moba` mode.
  - **T3/T4 Sea guard:** When `tierStart.tier` is `'t3'` or `'t4'`, `startBranch: 'sea'` is disallowed (rejected on direct slot update, and any existing slot with `startBranch === 'sea'` is automatically coerced to `'auto'` when the host switches the lobby tier from `'t2'` to `'t3'` or `'t4'`).
- **Start script `modOptions` emitted when `tierStart` is active (`custom.gameMode === 'standard'`):**
  - `zzz_tier_start_tier`: `'t2' | 't3' | 't4'`
  - `zzz_tier_start_eco_scale`: stringified number, e.g. `'1'` or `'1.5'`
  - `zzz_tier_start_team_branches`: comma-separated `teamId:branch` pairs for all active teams (e.g. `'0:bots,1:vehicles,2:auto'`), built from the final resolved `teamId` assignments right alongside `moba_team_lanes`.
  - **Conflict guard:** Automatically set `modOptions.quick_start = 'disabled'` in the generated start script whenever `tierStart` is active so BAR's `game_quick_start.lua` never interferes. (The user's stored `custom.modOptions.quick_start` is preserved if they later turn Tier Start back off.)

### 4.3 Mutator Packaging & Composition (`server/src/mutators/mutatorService.ts`, `server/src/index.ts`)

- **Feature directory:** Store the Tier Start Lua files under `mutators/features/tier-start/` (outside `mutators/units/` so unit auto-discovery and `npm run validate:units` never treat it as a standalone custom unit):
  - `mutators/features/tier-start/luarules/configs/zzz_tier_start_config.lua`
  - `mutators/features/tier-start/luarules/gadgets/zzz_tier_start.lua`
- **Unified standard-mode mutator composition:** Extend `MutatorService` so a standard custom match can compose:
  1. Custom units only (`enabledCustomUnits.length > 0`, no feature packs) — existing behavior,
  2. Feature packs only (e.g. `tier-start` with zero custom units) — new,
  3. Custom units + feature packs merged into one deterministic `.sdz` archive (e.g. `tier-start` + `zzz_eco_t3_*` / `zzz_eco_t4_*` + any other custom units).
- Cache key and deterministic archive hash incorporate sorted `enabledCustomUnits` + sorted `enabledFeatures` + `baseGameType` + Lua file content hashes so edits to the gadget/config always invalidate cleanly and clients download one `.sdz` per match.
- `server/src/index.ts` resolves the active standard mutator archive whenever `enabledCustomUnits`, `tierStart`, or `gameType` changes, and mounts it at match launch identically to existing custom-unit mutators.

### 4.4 Declarative Lua Registry (`zzz_tier_start_config.lua`)

All unit IDs, tier ladders, constructor priorities, and economy blueprints live in `zzz_tier_start_config.lua` rather than hardcoded inside placement logic. Every unit reference is either a single unit name or an ordered **preference list** resolved at runtime against `UnitDefNames[name]` so optional custom units (or future additions like T3 constructors / T4 factories) activate automatically when loaded and fall back gracefully when absent.

#### Faction Detection
Derived from the team's spawned commander `unitDef.name`:
- Starts with `arm` → `'arm'` (Armada)
- Starts with `cor` → `'cor'` (Cortex)
- Starts with `leg` → `'leg'` (Legion)
- Fallback → `'arm'`

#### Cumulative Factory Ladders & Constructors (Verified BAR UnitDef Names)

| Branch | Tier | Factories Spawned (cumulative) | Constructor Priority List (first loaded in `UnitDefNames`) |
| :--- | :--- | :--- | :--- |
| **Bots** | T2 | T1 Bot Lab (`armlab`/`corlab`/`leglab`) + T2 Bot Lab (`armalab`/`coralab`/`legalab`) | `armack` / `corack` / `legack` |
| **Vehicles** | T2 | T1 Veh Plant (`armvp`/`corvp`/`legvp`) + T2 Veh Plant (`armavp`/`coravp`/`legavp`) | `armacv` / `coracv` / `legacv` |
| **Air** | T2 | T1 Air Plant (`armap`/`corap`/`legap`) + T2 Air Plant (`armaap`/`coraap`/`legaap`) | `armaca` / `coraca` / `legaca` |
| **Sea** | T2 | T1 Shipyard (`armsy`/`corsy`/`legsy`) + T2 Shipyard (`armasy`/`corasy`/`legadvshipyard`) | `armacsub` / `coracsub` / `leganavyconsub` |
| **Any Land** | T3 | All T2 factories for branch + T3 Land Gantry (`armshltx` / `corgant` / `leggant`) | Future T3 con slot (empty today) → branch T2 con |
| **Sea** | T3 / T4 | *Disallowed in v1* (revisit when T3/T4 water buildings exist; see `docs/TIER_START_GUIDE.md`) | — |
| **Any Land** | T4 | All T3 factories for branch + future T4 factory slot (empty today, auto-spawns if registered & loaded) | Future T4/T3 con slot → branch T2 con |

*(Note: When a future agent adds a T3 constructor that cannot build T2 structures, the config schema includes a `keepT2Constructor = true` flag so both the T2 and T3 constructors can spawn together — documented in `docs/TIER_START_GUIDE.md`.)*

#### Economy Blueprints (`ecoScale = 1.0` Baseline)

Every slot is an ordered preference list (`preferred` → `fallback`). When a fallback has different unit power (e.g. stock AFUS = 3,000 E/s vs. custom `zzz_eco_t3_fusion_reactor` = 14,000 E/s), each alternative carries its own `baseCount` so stock-T3 and custom-T3 both land on balanced, playable economies:

- **T2 Baseline (`1.0×`):**
  - **Mexes:** up to `3` T2 Mex (`armmoho`/`cormoho`/`legmoho` on land; UW `armuwmme`/`coruwmme`/`leganavalmex` in water) on claimed metal spots (or clustered near base on metal maps).
  - **Power:** `1` T2 Fusion (`armfus`/`corfus`/`legfus` on land; UW `armuwfus`/`coruwfus`/`leganavalfusion` in water) (~1,000–1,100 E/s).
  - **Converters:** `1` T2 Energy Converter (`armmmkr`/`cormmkr`/`legadveconv` on land; UW `armuwmmm`/`coruwmmm`/`leganavaleconv` in water) (600 E/s → +10.3 M/s, leaving ~400–500 E/s headroom).
  - **Buildpower (Nanos):** `2` Nano Turrets — on land, prefers `zzz_eco_t2_nano_turret` (count `1`, WT 600) if enabled, else stock `armnanotc`/`cornanotc`/`legnanotc` (count `2`, WT 200 each); for Sea shipyards, `2` floating nanos (`armnanotcplat`/`cornanotcplat`/`legnanotcplat`) in water near the shipyards.
  - **Storage:** `1` Metal Storage + `1` Energy Storage (land: `armmstor`/`armestor`, `cormstor`/`corestor`, `legmstor`/`legestor`; water: `armuwadvms`/`armuwadves`, `coruwadvms`/`coruwadves`, `leguwmstore`/`leguwestore`).
  - **Starting Stockpile:** `2,500 M / 6,000 E` × `ecoScale`, clamped to team storage capacity.
- **T3 Baseline (`1.0×`, land-only in v1):**
  - **Mexes:** up to `4` — prefers `zzz_eco_t3_metal_extractor`, fallback stock T2 Mex (`armmoho`/`cormoho`/`legmoho`).
  - **Power:** prefers `1` `zzz_eco_t3_fusion_reactor` (+14,000 E/s), fallback `2` stock AFUS (`armafus`/`corafus`/`legafus`).
  - **Converters:** matched to whichever Power tier actually resolved:
    - Custom T3 power → `3` `zzz_eco_t3_energy_converter` (10,500 E/s → +210 M/s; ~3,500 E/s headroom).
    - Stock AFUS power → `6` stock T2 Converters (3,600 E/s → ~62 M/s; ~2,400 E/s headroom).
  - **Buildpower (Nanos):** prefers `2` `zzz_eco_t3_nano_spire` (WT 2,400 each), else `3` `zzz_eco_t2_nano_turret`, else `6` stock Nano Turrets.
  - **Storage:** prefers `1` `zzz_eco_t3_resource_vault` (50k M / 250k E), fallback `2` stock M + `2` stock E storage.
  - **Starting Stockpile:** `8,000 M / 25,000 E` × `ecoScale`, clamped to team storage capacity.
- **T4 Baseline (`1.0×`, land-only in v1):**
  - **Mexes:** up to `4` — prefers `zzz_eco_t3_metal_extractor`, fallback stock T2 Mex.
  - **Power:** `1` `zzz_eco_t4_singularity_reactor` (+70,000 E/s), fallback T3 Fusion → stock AFUS.
  - **Converters:** `3` `zzz_eco_t4_matter_synthesizer` (52,500 E/s → +1,102.5 M/s; ~17,500 E/s headroom), fallback T3 Converter → stock T2 Converter.
  - **Buildpower (Nanos):** `2` `zzz_eco_t4_nano_array` (WT 8,000 each), fallback T3 Nano Spire → T2/stock Nanos.
  - **Storage:** `1` `zzz_eco_t4_quantum_vault` (250k M / 1M E), fallback T3 Vault → stock storage.
  - **Starting Stockpile:** `25,000 M / 100,000 E` × `ecoScale`, clamped to team storage capacity.

#### Economy Scaling & Energy-Safety Invariant
- Scaled count = `math.max(minCount, math.floor(baseCount * ecoScale + 0.5))` (`minCount = 1` for power, storage, and nanos; `minCount = 0` for converters; mex cap scales linearly with `minCount = 1`).
- **Energy-Stall Safety Guard:** Before spawning converters, compute total energy output of the actually spawned power reactors (reading `UnitDefs[defID].energyMake`) and cap converter count so `converterCount * converterCapacity <= 0.80 * totalEnergyOutput`. This guarantees no combination of `ecoScale`, partial custom-unit selection, or map fallback can ever spawn a team in an immediate energy stall.

### 4.5 Smart Terrain Placement Algorithm (`zzz_tier_start.lua`)

1. **Trigger & Idempotency:** Runs once on `GameFrame(1)` (after `game_initial_spawn.lua` spawns commanders and resolves `Random` faction). Guarded by a one-shot flag (`hasSpawned = true`) and skips Gaia, spectator-only teams, or teams with no alive commander.
2. **Collect All Commanders First:** Snapshot every active team's commander `(unitID, teamID, allyTeamID, x, y, z, faction)` before placing any structures.
3. **Fair Metal Spot Partitioning:**
   - Read `GG.resource_spot_finder.isMetalMap` and `GG.resource_spot_finder.metalSpotsList` (with graceful fallback if absent).
   - On standard spot maps, partition each spot within `1400` elmos of any commander to the **single nearest commander** (deterministic tie-break by `teamID`) so adjacent allies never steal each other's local metal spots.
   - Sort each team's owned spots by distance to its commander and place up to `mexCap` mexes using `Spring.Pos2BuildPos(defID, sx, gy, sz)` + `Spring.TestBuildOrder(defID, bx, by, bz, facing) == 2`. On metal maps, place `mexCap` mexes in a tidy arc near the commander.
4. **Branch Resolution (`auto`, Coastal vs. Pure-Water Sea at T2, and T3/T4 Water Guard):**
   - **At T2:**
     - For `'auto'`: if commander spawned in water (`y < 0`), resolve to `'sea'`; otherwise deterministically pick a land branch (`bots` or `vehicles`, with a smaller share for `air` in team games so `BARb` bots don't get stranded without ground presence in 1v1).
     - For `'sea'`: probe for a valid shipyard site within `1400` elmos of the commander (`groundHeight < -waterDepth`). If none exists (landlocked map/spawn), fall back to `'bots'` on land and send a brief team notice via `Spring.SendMessageToTeam`.
     - **Coastal Sea vs. Pure-Water Sea (T2):** If the commander is on dry land (`y >= 0`) and resolved to `'sea'` (e.g., coastal shore on Supreme Isthmus), split the base naturally: place T1+T2 shipyards, sea T2 constructor, and floating nanos in the nearby water, and place the T2 economy buildings (and land mexes) on dry land near the commander. If the commander spawned in water (`y < 0`), place both shipyards and underwater T2 economy structures in water.
   - **At T3 & T4 (land-only in v1):**
     - Any `'sea'` branch (if manually passed via raw modOptions) is coerced to `'bots'`.
     - If a commander spawned in water (`y < 0`), check for usable dry land within `1400` elmos; if none exists (pure-water map), emit a clear team chat notice explaining that pure-water T3/T4 starts are not supported yet and skip spawning cleanly (zero broken underwater placements or crashes).
5. **Layout Order & Constraints (per team):**
   - Compute base facing `facing` (`0..3`) pointing from commander toward map center.
   - Use BAR's `common/traversability_grid` around the commander (with automatic spiral-grid fallback if the helper module is unavailable) + `Spring.Pos2BuildPos` + `Spring.TestBuildOrder == 2` + collision tracking against already-placed footprints.
   - **Placement sequence (largest / most constrained first):**
     1. **Factories (T3 Gantry → T2 Lab → T1 Lab):** Search near the commander on flat traversable ground; verify an open exit clearance zone in front of the factory's facing edge so produced units never spawn wedged against cliffs or sibling buildings.
     2. **Constructors:** Spawn immediately beside the highest-tier factory's exit pad.
     3. **Nano Turrets:** Place in a ring within `UnitDefs[nanoDefID].buildDistance * 0.85` of the primary factory cluster (prioritizing coverage of the T3 Gantry / T2 Lab).
     4. **Volatile Power Reactors (Fusion / AFUS / T3 Fusion / T4 Singularity):** Search on the rear semicircle (away from map center) with extra clearance padding (`>= 128` elmos from factories and between volatile reactors when space permits) to prevent chain-explosion wipes.
     5. **Converters & Storage:** Fill rear semicircle slots behind factories/nanos.
6. **Stockpile Top-Up:** After all buildings spawn (so new storage buildings have raised the team's `metalStorage` / `energyStorage` caps), set team metal/energy to at least `min(targetStockpile, currentStorage * 0.90)`.

### 4.6 Lobby Web UI (`web/src/components/ModOptionsPanel.ts`, `web/src/components/RosterBoard.ts`)

- **Tier Start Bar (in `ModOptionsPanel`, standard custom mode only):**
  - Placed prominently next to the Custom Units bar so hosts never have to dig through raw BAR modoptions.
  - **Starting Tier** selector: `Off` | `T2` | `T3` | `T4`.
    - When the 4 required `zzz_eco_t4_*` units (`zzz_eco_t4_singularity_reactor`, `zzz_eco_t4_matter_synthesizer`, `zzz_eco_t4_quantum_vault`, `zzz_eco_t4_nano_array`) are not all enabled, `T4` shows a subtle lock badge; clicking it (or clicking an adjacent **"Enable T4 Eco"** button) enables those 4 units (plus `zzz_eco_t3_metal_extractor` as a convenience) and selects `T4` in one host action.
    - When `T3` is selected and `zzz_eco_t3_*` units are not enabled, show an inline info hint with a one-click **"Enable Custom T3 Eco"** button (leaving stock BAR T3 eco active if ignored).
  - **Economy Scale** slider (`0.5×` – `3.0×`, step `0.25×`, default `1.0×`) visible when Tier Start is not `Off`, showing live scale value and a compact 1-line preview of what each player gets (e.g., `"T1 + T2 Lab, T2 Con, 3 Mohos, 1 Fusion, 1 T2 Conv, 2 Nanos"`).
  - When `quick_start` modoption is non-disabled while Tier Start is active, show a concise badge: `"BAR Quick Start is paused while Tier Start is active"`.
- **Per-Slot Starting Type (`RosterBoard`):**
  - Rendered on every human and bot slot row **only when `tierStart` is active** (hidden when `Off`, matching MOBA `lane` behavior).
  - Compact select/pill: `Auto`, `Bots`, `Vehicles`, `Air`, and `Sea` (at **T2** only; disabled/hidden with tooltip `"Sea start is T2-only until T3/T4 water buildings are added"` when Tier is `T3` or `T4`).
  - Editable by the slot's owning human player (for their own slot) or by the host (for any slot, including bots).

### 4.7 Documentation for Future Agents (`docs/TIER_START_GUIDE.md` & `AGENTS.md`)

A dedicated guide at `docs/TIER_START_GUIDE.md` (linked from `AGENTS.md` right below the Custom Unit Agent Guide) containing:
1. **End-to-End Architecture Map:** Exact file paths from Web UI → Shared Types → `RoomManager` → `MutatorService` → `modOptions` → Lua config & gadget.
2. **How the Declarative Registry Works (`zzz_tier_start_config.lua`):** Full schema reference for `FACTORIES`, `CONSTRUCTORS`, `ECONOMY`, and `TIER_ORDER`.
3. **Copy-Paste Extension Recipes for Future Agents:**
   - *Adding a T3 Constructor* (registering in `CONSTRUCTORS`, `keepT2Constructor` flag, verifying buildlist & `BARb` compatibility).
   - *Adding a T4 Factory* (registering in `FACTORIES.t4`, branch mapping, fallback behavior when disabled).
   - *Adding New Economy Buildings or a T5 Tier* (preference lists, matched power↔converter scaling, energy-stall safety guard).
   - *Adding a New Faction or Branch* (commander prefix detection, land vs. water variants).
   - *Enabling T3 / T4 Water Starts Later* (where to lift the T2-only Sea guard in `RoomManager`, `RosterBoard`, and `zzz_tier_start_config.lua` once underwater T3/T4 eco units exist).
4. **Invariants You Must Preserve:** Fair metal-spot partitioning, factory exit clearance, volatile reactor spacing, `quick_start` suppression, `zzz_` naming discipline, and non-destructive BAR testing.
5. **Verification Playbook:** How to run unit tests (`npm test`) and isolated headless Recoil verification in `.test-sandbox/` checking exact spawned counts, metal extraction, net positive energy, and 60–120s `BARb` AI activity across T2, T3 (stock + custom), and T4.

### 4.8 Verification Strategy

1. **Automated Unit & Integration Tests (`npm test`):**
   - `shared` / `server`: `RoomManager` validation (T4 unit gating, auto-downgrade on unit disable, `ecoScale` clamping, `startBranch` permissions, `quick_start` suppression, `zzz_tier_start_*` modOptions serialization, MOBA/resume exclusion), `MutatorService` composition (feature-only `.sdz`, merged units+feature `.sdz`, `luac -p` syntax check on generated/bundled Lua), `PresetStore` persistence.
   - `web`: `customLobbyLogic` helpers (T4 lock/unlock state, preview summary, slot visibility).
2. **Isolated Headless Recoil Engine Verification (`.test-sandbox/`):**
   - Automated verification script (e.g. `scripts/verify-tier-start.mjs`) running real `spring-headless` matches against a stock land map (and ideally a water/coastal map if cached locally) with `BARb` bots across:
     - **T2 Bots / Vehicles / Air** (`1.0×` and `2.0×`) — verify T1+T2 labs, T2 con, mexes actively extracting, positive net E, and `BARb` producing T2 units within 60s.
     - **T3 Stock** (no custom units) and **T3 Custom** (`zzz_eco_t3_*` enabled) — verify fallback vs custom buildings and `BARb` producing from Gantry/T2 lab.
     - **T4 Custom** (`zzz_eco_t4_*` enabled) — verify Singularity Reactor, Matter Synthesizers, Quantum Vault, Nano Arrays, positive net E, no crashes/errors in `infolog.txt`.

---

## 5. Designer Calls (Settled for v1 — Open to Override)

- **Auto-downgrade on T4 unit removal:** Server-side T4 gating, auto-downgrade, and UI lock badge require only the **4** `zzz_eco_t4_*` units (`zzz_eco_t4_singularity_reactor`, `zzz_eco_t4_matter_synthesizer`, `zzz_eco_t4_quantum_vault`, `zzz_eco_t4_nano_array`) — `zzz_eco_t3_metal_extractor` is included by the UI's one-click **"Enable T4 Eco"** button as a convenience, not a hard gate (since T4 mexes already fall back cleanly to T2 Mohos). If the host has `T4` selected and unchecks one of the 4 required `zzz_eco_t4_*` units, automatically step `tierStart.tier` down to `'t3'` rather than leaving an invalid state.
- **Preset-apply semantics:** `LobbyPreset.tierStart` uses `TierStartConfig | null | undefined` (matching `enabledCustomUnits`): `undefined` on built-in/legacy presets preserves the room's current Tier Start, whereas `null` on a user-saved preset with Tier Start Off explicitly turns Tier Start off.
- **Coastal Sea split-base at T2:** When a commander spawns on dry land and selects `Sea` at T2, shipyards, sea constructor, and floating nanos spawn in the nearby water while T2 economy structures spawn on dry shore near the commander (pure-water T2 spawns place everything in water).
- **Auto-branch weighting:** When a slot is set to `'auto'` on land, pick deterministically from `bots` / `vehicles` (weighted higher for reliable `BARb` play) and `air` (smaller share in team games; never solo-air in 1v1 bots).
- **Feature directory layout:** Place non-unit lobby feature gadgets under `mutators/features/<feature_id>/` so `mutators/units/` stays strictly for zero-conflict drop-in units.

---

## 6. Left to the Builder

The builder may decide the following implementation details without revisiting this spec:
- Exact visual layout/CSS tokens for the Tier Start bar in `ModOptionsPanel.ts` and the Start Type selector in `RosterBoard.ts` (matching existing `custom-ux.css` and `roster.css` styles).
- Exact spiral search radii, angular step sizes, and spacing tolerances in `zzz_tier_start.lua` (tuned against real maps during `.test-sandbox/` headless verification).
- Internal helper decomposition in `MutatorService` for merging `mutators/features/` files alongside `mutators/units/` files and `luac -p` syntax validation.
- Exact structure and CLI flags of the headless verification script under `scripts/`.
