# Tower Defense Custom Game Mode Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver a complete, tested, balanced Co-op Tower Defense custom game mode (`tower-defense`) for `within-reason` with lobby-configurable tower rosters and wave domains, drop-in custom TD unit/tower pack support, clean custom LuaUI suppressing all stray BAR RTS elements, and verified escalating-difficulty survival balance in headless Recoil.

**Architecture:** Ships a `kind: "mode"` pack under `mutators/tower-defense/` paired with `'td'` mode support across `shared/`, `server/`, and `web/`. At match start on `Full Metal Plate 1.7`, synced LuaRules sculpts a `4480 × 3200` elmo recessed-track arena with flat elevated build terraces and non-projectile-blocking invincible walls, puts all co-op players onto shared `teamId = 0` with zero starting units, global LOS, huge Metal storage, and hidden infinite Energy, and runs a data-driven wave/XP/ability engine fed by stock BAR clones (`tweakdefs9`) plus any composed `modes: ["td"]` custom packs (`zzz_td_custom_packs.lua`).

**Tech Stack:** TypeScript (Node/Express/WebSocket/Vitest), RecoilEngine LuaRules & LuaUI (`BYAR`), `spring-headless` sandbox verification.

**Spec:** [2026-12-20-tower-defense-design.md](file:///home/matt/code/within-reason/docs/superpowers/specs/2026-12-20-tower-defense-design.md)

## Global Constraints

- NEVER modify `/home/matt/.var/app/info.beyondallreason.bar/data` or any local BAR directory. All Recoil verification must run with `--isolation-dir` / `--write-dir` inside `.test-sandbox/`.
- Prefix all custom unit defs and custom LuaRules gadgets with `zzz_` (e.g., `zzz_td_*`) so stock BAR `UnitDefID`s never shift.
- Never ship `modinfo.lua` inside `mutators/tower-defense/` or any `mutators/units/<id>/` folder (`MutatorService` generates it dynamically).
- Do NOT ship a replacement `gamedata/unitdefs_post.lua` in the mode `.sdz`; use `modOptions.tweakdefs9` to clone/adjust stock BAR turrets and creeps cleanly.
- V1 TD rooms lock map to `'Full Metal Plate 1.7'` (`full_metal_plate_1.7.sd7`), `startPosType = 0`, `isFfa = false`, `deathmode = 'neverend'`, `td_mode = '1'`, `globallos = '1'`, and shared co-op `teamId = 0` (`allyTeamId = 0`) + synthetic `NullAI` creep team (`teamId = 1`, `allyTeamId = 1`).
- Arena scale is `28 × 20` tiles × `160` elmos (`4480 × 3200` elmos): `TRACK` width `2` tiles (`320` elmos), `BUILD_PAD` width `>= 2` tiles (`320+` elmos) dead-flat at `baseH + 24` (cliff lip strictly inside outer 16 elmos of `TRACK`), `WALL` blocks `blocking = true` for movement only (`Spring.SetUnitBlocking(u, true, false, false)`) so flat lasers never detonate on divider walls.
- Stealth creeps enforce strict true-sight (`minCloakDistance = 0`, `stealth = true`, `initCloaked = true`), revealed ONLY inside `Sensor Beacon` (`650` elmos) or `Juno Pulse` (`520` elmos, `12s`).
- Tower XP preserves native BAR `experience` + rank chevrons (`gui_rank_icons_gl4.lua` kept in clean-mode allowlist) and layers `+10%` damage per rank (Ranks `0..10`) for both organic XP and paid `td_levelup`; `td_sell` refunds `75%` of total `investedMetal`.
- `gui_td_clean_mode.lua` must suppress ALL stray BAR RTS UI elements (including hidden `gui_spectator_hud.lua`, top bar, build menus, order menu, resource bars, idle builder icons, pregame UI, awards/stats panels, and RTS notification alerts) without mutating saved BAR user config.
- Use only verified BYAR stock unitDef names (`armllt`, `corhllt`, `armhlt`, `armclaw`, `armguard`, `corpun`, `armpb`, `corvipe`, `armamb`, `armanni`, `cordoom`, `armflak`, `armcir`, `armmercury`, `armrad`; creeps: `armpw`, `armflea`, `armflash`, `armham`, `armstump`, `armbull`, `corsumo`, `corgol`, `armgremlin`, `armspy`, `armfig`, `armkam`, `armbrawl`, `armblade`, `corape`, `corcrwh`, `armbanth`, `corkorg`).

## Review Focus

1. **Hidden & late-loading stock BAR UI leaks:** Stock BYAR has 335 widgets including `hidden = true` (`gui_spectator_hud.lua`) and late-loading pregame/notification/stats panels (`gui_top_bar.lua`, `gui_buildmenu.lua`, `gui_ordermenu.lua`, `gui_pregameui.lua`, `gui_idle_builders.lua`, `gui_advplayerslist*`, `gui_awards.lua`) plus LuaRules audio gadgets (`Notifications`, `Music API`) — pinned by Task 6's allowlist audit and Task 7's headless UI audit.
2. **Energy-per-shot turret stalling & wreck blocking:** Stock BAR turrets like `armanni` / `cordoom` / `armpb` require Energy per shot and creeps leave corpses if unstripped — pinned by Task 2 (`tdTweakDefs.ts` unit tests) and Task 7 (live firing & zero-wreck assertions in headless Recoil).
3. **Terrain slope rejecting large-footprint turrets on elevated pads:** Sculpting `+24` terraces can create slope lips that make `Spring.TestBuildOrder` reject `4×4` turrets like `armanni`/`cordoom` — pinned by Task 4's flatness invariant and Task 7's `armanni`/`cordoom` edge-pad placement test in headless Recoil.
4. **Stealth creeps accidentally proximity-decloaked by track-side towers:** Without `minCloakDistance = 0` + explicit aura reveal, LLTs near the track edge decloak stealth creeps automatically — pinned by Task 2 (`tdTweakDefs.ts` check) and Task 7's headless Stealth isolation test (LLT alone cannot shoot Stealth creep; Sensor Beacon & Juno reveal it).
5. **Runaway or trivial endless balance:** Waves must strictly escalate in effective threat so a smart defense survives early/mid rounds (including special domains) and **ultimately loses** to late/endless rounds — pinned by Task 7's automated multi-wave headless Recoil balance simulation.

---

### Task 1: Shared TD Types, Catalog Constants & Custom TD Pack Contract

**Files:**
- Create: `shared/src/tdCatalog.ts`
- Modify: `shared/src/types.ts` (`CustomGameMode`, `BarMutatorUnitSummary`, TD manifest types)
- Modify: `shared/src/index.ts` (re-export `tdCatalog.ts`)
- Modify: `server/src/mutators/unitValidator.ts` (accept `'td'` in `modes`, validate optional `td` block in `unit.json`)
- Modify: `server/src/mutators/mutatorService.ts` (accept `'td'` in `VALID_UNIT_MODES`, preserve `td` metadata on discovered units, emit `luarules/configs/zzz_td_custom_packs.lua` in `buildModeArchiveForGameType` when extra `'td'` units are composed)
- Test: `server/tests/mutatorService.test.ts`

**Interfaces:**
- Produces in `shared/src/types.ts`:
  - `export type CustomGameMode = 'standard' | 'moba' | 'td';`
  - `export type TdLayoutId = 'serpentine' | 'spiral' | 'dual_merge' | 'u_bend';`
  - `export type TdDomainId = 'standard' | 'swarm' | 'fast' | 'armored' | 'stealth' | 'air' | 'boss';`
  - `export type TdTowerCategory = 'basic' | 'splash' | 'heavy' | 'anti_air' | 'support';`
  - `export type TdWavePresetId = 'quick_15' | 'standard_30' | 'endless';`
  - `export type TdDifficultyId = 'casual' | 'normal' | 'hard' | 'insane';`
  - `export type TdPrepMode = 'timed' | 'manual' | 'auto';`
  - `export interface TdUnitSplitConfig { unitId: string; count: number; }`
  - `export interface TdTowerManifestConfig { role: 'tower'; category: TdTowerCategory; cost: number; footprint?: [number, number]; counters?: TdDomainId[]; levelCostMult?: number; sellRefundRatio?: number; packTag?: string; }`
  - `export interface TdCreepManifestConfig { role: 'creep'; domains: TdDomainId[]; tier: number; hp: number; speed: number; bounty: number; livesCost?: number; splitInto?: TdUnitSplitConfig; packTag?: string; }`
  - `export type TdUnitManifestConfig = TdTowerManifestConfig | TdCreepManifestConfig;`
  - `BarMutatorUnitSummary.td?: TdUnitManifestConfig;`
- Produces in `shared/src/tdCatalog.ts`:
  - `TD_MAP_NAME = 'Full Metal Plate 1.7'`, `TD_MAP_FILE_NAME = 'full_metal_plate_1.7.sd7'`, `TD_MODE_PACK_ID = 'tower-defense'`
  - `TD_LAYOUTS`, `TD_DOMAINS`, `TD_TOWER_CATEGORIES`, `TD_WAVE_PRESETS`, `TD_DIFFICULTIES`, `TD_PREP_MODES`
  - `TD_BUILTIN_TOWERS` (14 entries with `id: 'zzz_td_twr_*'`, `sourceUnitDef`, `name`, `category`, `cost`, `footprint`, `counters`, `rangeOverride?`, `levelCostMult`, `description`)
  - `TD_BUILTIN_CREEPS` (16 verified BYAR entries with `id: 'zzz_td_crp_*'`, `sourceUnitDef`, `name`, `domains`, `tier`, `baseHp`, `baseSpeed`, `baseBounty`, `livesCost`)
  - `TD_DEFAULT_MOD_OPTIONS: Readonly<Record<string, string>>`
  - `parseTdCsvList(raw: string | undefined, fallback: readonly string[]): string[]`
  - `detectTdDomainCoverageWarnings(enabledTowerIds: readonly string[], enabledDomains: readonly TdDomainId[], customUnits?: readonly BarMutatorUnitSummary[]): string[]`

- [ ] **Step 1: Write failing tests in `server/tests/mutatorService.test.ts`**
  - Add test cases asserting:
    1. Standalone unit with `modes: ['td']` and valid `td: { role: 'tower', ... }` passes `validateStandaloneUnitDir` and appears in `listUnits('td')` (not `listUnits('standard')`).
    2. Standalone unit with `modes: ['td']` and valid `td: { role: 'creep', domains: ['swarm'], tier: 1, hp: 100, speed: 70, bounty: 5, splitInto: { unitId: 'zzz_btd_red', count: 2 } }` passes validation.
    3. Invalid `td` block (negative cost, unknown category/domain, invalid `splitInto.count <= 0`) produces a validation error diagnostic.
    4. `buildModeArchiveForGameType('tower-defense', ..., extraTdUnitIds, 'td')` writes `luarules/configs/zzz_td_custom_packs.lua` into the `.sdz` containing the tower & creep entries (including `splitInto`).
- [ ] **Step 2: Run test to verify failure**
  - Run: `npx vitest run server/tests/mutatorService.test.ts`
  - Expected: FAIL (`'td'` not valid mode / `zzz_td_custom_packs.lua` not emitted).
- [ ] **Step 3: Implement `shared/src/tdCatalog.ts`, update `shared/src/types.ts` & `shared/src/index.ts`, and update `unitValidator.ts` & `mutatorService.ts`**
  - Implement exact types, 14 curated built-in towers, 16 verified built-in creeps, `detectTdDomainCoverageWarnings`, `td` manifest parsing/validation, and `renderTdCustomPacksLua(units)` in `mutatorService.ts` called when `gameMode === 'td'` and extra custom units are composed into a mode archive.
- [ ] **Step 4: Build shared & run tests**
  - Run: `npm run build && npx vitest run server/tests/mutatorService.test.ts`
  - Expected: PASS.
- [ ] **Step 5: Commit**
  - `git commit -m "feat(td): add shared TD catalog types and custom pack contract"`

---

### Task 2: Server TD Mode Wiring, Shared Co-op Launch Plan & `tweakdefs9` Generator

**Files:**
- Create: `server/src/rooms/tdTweakDefs.ts`
- Modify: `server/src/rooms/roomManager.ts` (support `gameMode === 'td'`: map/startbox lock, single Defenders ally team, shared `teamId = 0` for all co-op players + `NullAI` creep team `teamId = 1`, `td_*` modOptions normalization, `tweakdefs9` injection)
- Modify: `server/src/index.ts` (accept `'td'` in `parseOptionalGameModeQuery`, `handleCreateCustomRoom`, `GET /api/rooms/:id/mutators/:mutatorFile`, `GET /api/rooms/:id/launch`, WS `update_custom_config`, WS `start_match`)
- Test: `server/tests/tdRoomApi.test.ts`

**Interfaces:**
- Consumes: `TD_MAP_NAME`, `TD_MAP_FILE_NAME`, `TD_MODE_PACK_ID`, `TD_BUILTIN_TOWERS`, `TD_BUILTIN_CREEPS`, `TD_DEFAULT_MOD_OPTIONS`, `CustomGameMode` from `within-reason-shared`.
- Produces:
  - `buildTdTweakDefs(): string` in `server/src/rooms/tdTweakDefs.ts` — produces self-contained Lua snippet for `modOptions.tweakdefs9` cloning all `TD_BUILTIN_TOWERS` into `zzz_td_twr_*` (energy zeroed, `energyPerShot = 0`, `buildTime = 1`, `corpse = ""`, `maxSlope = 36`, `reclaimable = false`, `canSelfD = false`, range caps applied, `customParams.td_role = "tower"`) and `TD_BUILTIN_CREEPS` into `zzz_td_crp_*` (`weapons = {}`, `corpse = ""`, `explodeAs = "small_unitex"`, `selfDExplosion = "small_unitex"`, `turnInPlace = true`, strict stealth `minCloakDistance = 0` + `stealth = true` + `initCloaked = true` for `'stealth'` domain, `customParams.td_role = "creep"`).
  - Server REST & WS support for `gameMode: 'td'` rooms with `TD_LOCKED` error code on illegal mutations (changing map, enabling FFA, changing ally team count, enabling Tier Start).

- [ ] **Step 1: Write failing tests in `server/tests/tdRoomApi.test.ts`**
  - Test `buildTdTweakDefs()` output contains every `zzz_td_twr_*` & `zzz_td_crp_*`, zeroes `energyPerShot` / `energyCost` / `energyUse`, strips creep `weapons = {}` and `corpse = ""`, sets `minCloakDistance = 0` + `stealth = true` for stealth creeps, and validates cleanly with `luac -p` (if `luac` is installed).
  - Test creating a `'td'` room via REST `POST /api/rooms` (`gameMode: 'td'`): locks map to `'Full Metal Plate 1.7'`, `startPosType = 0`, `isFfa = false`, single `allyTeams` entry (`Defenders (Co-op)`), merges `TD_DEFAULT_MOD_OPTIONS`, forces `deathmode = 'neverend'`, `td_mode = '1'`, `globallos = '1'`.
  - Test `TD_LOCKED` rejections for Tier Start, map change, FFA, and `setAllyTeamCount`.
  - Test `buildCustomLaunchPlan` with 2 human players in a `'td'` room: both human players receive **`teamId = 0`, `allyTeamId = 0`** (shared co-op Metal/towers!), one synthetic `NullAI` Creep team gets `teamId = 1`, `allyTeamId = 1`, `modOptions.td_player_team = '0'`, `modOptions.td_creep_team = '1'`, and `modOptions.tweakdefs9` is populated (non-empty base64).
  - Test `GET /api/catalog/custom-units?mode=td` returns HTTP 200 and only `'td'`-scoped units.
- [ ] **Step 2: Run test to verify failure**
  - Run: `npx vitest run server/tests/tdRoomApi.test.ts`
  - Expected: FAIL (`gameMode must be 'standard' or 'moba'`).
- [ ] **Step 3: Implement `server/src/rooms/tdTweakDefs.ts` and wire `'td'` in `roomManager.ts` & `server/src/index.ts`**
  - Ensure `buildCustomLaunchPlan` shares `teamId = 0` across all non-spectator human players in `'td'` rooms (`teamLeader = firstHumanPlayerNum`), and creates synthetic `NullAI` Creep team (`teamId = 1`, `allyTeamId = 1`, `name = 'TD_Creeps'`).
  - Handle `TD_MODE_PACK_ID` archive composition in `index.ts` alongside `MOBA_MODE_PACK_ID` (helper `getModePackIdForGameMode(gameMode)` keeps the code DRY!).
- [ ] **Step 4: Run full server test suite**
  - Run: `npm run build && npx vitest run server/tests/tdRoomApi.test.ts server/tests/customRoomApi.test.ts server/tests/customMatchRunner.test.ts`
  - Expected: PASS (zero regressions in standard/MOBA tests).
- [ ] **Step 5: Commit**
  - `git commit -m "feat(td): wire server TD mode, shared co-op launch plan, and tweakdefs9"`

---

### Task 3: Web Lobby UI — Tower Defense Host Tab, Arena Preview, Roster & Configurable Tower/Wave Settings

**Files:**
- Modify: `web/src/customLobbyLogic.ts` (add `isTdRoom(state)` + TD helper utilities)
- Modify: `web/src/components/CreateRoom.ts` (add `'td'` host mode tab `'Tower Defense'` with badge `'CO-OP'` and `buildTdHostForm()`)
- Modify: `web/src/components/MapAndBoxesPanel.ts` (add `renderTdArenaCard(state, isHost)` with layout preset buttons + inline SVG track/pad/wall preview for all 4 presets)
- Modify: `web/src/components/RosterBoard.ts` (add single Co-op Defenders team view for `isTdRoom`, hiding FFA/team-count/MOBA-lanes/skirmish-AI controls)
- Modify: `web/src/components/ModOptionsPanel.ts` (add `renderTdPanel(state, isHost)`: Wave Preset, Difficulty, Starting Metal, Lives, Prep Timer & Mode, Special Domain toggles, Creep Pack selector, **Lobby-Configurable Tower Roster** grouped by role with select-all/per-tower toggles & counter-coverage warning banner, plus Custom TD Units/Packs bar)
- Modify: `web/src/main.ts` (`updateModeBranding` for `'TOWER DEFENSE • CO-OP'` `.mode-td`)
- Modify: `web/src/custom-ux.css` (polished TD styling matching MOBA/custom lobby design language)
- Test: `web/tests/tdLobby.test.ts`

**Interfaces:**
- Consumes: `TD_MAP_NAME`, `TD_LAYOUTS`, `TD_DOMAINS`, `TD_TOWER_CATEGORIES`, `TD_WAVE_PRESETS`, `TD_DIFFICULTIES`, `TD_PREP_MODES`, `TD_BUILTIN_TOWERS`, `TD_DEFAULT_MOD_OPTIONS`, `parseTdCsvList`, `detectTdDomainCoverageWarnings` from `within-reason-shared`.
- Produces:
  - `isTdRoom(state)` in `web/src/customLobbyLogic.ts`.
  - Full interactive TD lobby creation & configuration writing `td_layout`, `td_difficulty`, `td_wave_preset`, `td_domains`, `td_enabled_towers`, `td_creep_pack`, `td_start_metal`, `td_lives`, `td_prep_seconds`, `td_prep_mode` via `onSetModOptions`.

- [ ] **Step 1: Write failing tests in `web/tests/tdLobby.test.ts`**
  - Test `isTdRoom` returns `true` iff `mode === 'custom' && customLobby?.gameMode === 'td'`.
  - Test `CreateRoomView` renders `'Tower Defense'` host tab and submits `{ mode: 'custom', gameMode: 'td', mapName: 'Full Metal Plate 1.7', modOptions: { td_layout, td_difficulty, td_wave_preset, ... } }`.
  - Test `MapAndBoxesPanel` renders `.td-arena-card` with 4 layout preset buttons, SVG preview, and emits `td_layout` update when host switches preset (and hides Browse Maps / Start Pos / start-box canvas).
  - Test `RosterBoard` renders single Co-op Defenders team, hides FFA/team count/Add Bot/MOBA lane selectors, and shows players + spectators.
  - Test `ModOptionsPanel` renders `.td-settings-panel` (hiding `.tier-start-bar` and stock BAR ModOptions tabs), toggles individual towers in `td_enabled_towers`, toggles special domains in `td_domains`, displays coverage warning banner when `'air'` is enabled with all anti-air towers unchecked or `'stealth'` is enabled with Sensor Beacon unchecked, and lists `modes: ['td']` custom unit packs in the Custom TD Packs section.
- [ ] **Step 2: Run test to verify failure**
  - Run: `npx vitest run web/tests/tdLobby.test.ts`
  - Expected: FAIL.
- [ ] **Step 3: Implement TD web lobby UI components and CSS**
  - Follow existing `custom-ux.css` conventions (container queries, crisp visual hierarchy, accessible buttons/labels, clear warning callouts).
- [ ] **Step 4: Build & run full web test suite**
  - Run: `npm run build && npx vitest run web/tests/`
  - Expected: PASS.
- [ ] **Step 5: Commit**
  - `git commit -m "feat(td): add Tower Defense web lobby UI, arena preview, and roster/wave configurator"`

---

### Task 4: TD Mode Pack Foundation — `pack.json`, `zzz_td_wall`, Layouts, Catalog & Frame-0 Sculpted Arena

**Files:**
- Create: `mutators/tower-defense/pack.json`
- Create: `mutators/tower-defense/units/zzz_td_wall.lua`
- Create: `mutators/tower-defense/luarules/configs/zzz_td_layouts.lua`
- Create: `mutators/tower-defense/luarules/configs/zzz_td_catalog.lua`
- Create: `mutators/tower-defense/luarules/gadgets/zzz_td_arena.lua`
- Test: `server/tests/tdModePack.test.ts` (static archive build, `luac -p` syntax check on all TD Lua files, layout invariant assertions via Lua/Node check)

**Interfaces:**
- Produces (Lua synced globals under `GG.TD` and `GameRulesParams`):
  - `GG.TD.layouts` (`serpentine`, `spiral`, `dual_merge`, `u_bend`): each `28 × 20` grid (`TILE_SIZE = 160`, `4480 × 3200` elmos centered on map) with `cells[row][col]` in `{'TRACK', 'BUILD_PAD', 'WALL', 'SPAWN', 'EXIT'}` and `lanes = { [laneId] = { id, ownerTeamId, spawn, exit, waypoints } }`.
  - `GG.TD.catalog`: merged built-in + optional `zzz_td_custom_packs.lua` towers & creeps filtered by `td_enabled_towers`, `td_domains`, `td_creep_pack`, exposing `towersByDef`, `towerList`, `creepsByDef`, `creepsByDomain`, `rankThresholds`, `getLevelUpCost(defName, currentRank, currentExp)`.
  - `GG.TD.arena`: `{ originX, originZ, cols, rows, tileSize, baseH, padH, layoutId, cells, lanes, wallUnitIDs }` + `GG.TD.ValidateBuildPos(defName, wx, wz, facing) -> (ok, snapX, snapZ, reason)`.
  - `GameRulesParams`: `td_arena_origin_x`, `td_arena_origin_z`, `td_arena_cols`, `td_arena_rows`, `td_arena_tile_size`, `td_arena_layout`, `td_arena_base_h`, `td_arena_pad_h`, `td_arena_grid_rle` (compact string encoding cells for LuaUI), `td_arena_lanes_json` (compact serialized waypoints/portals for LuaUI).

- [ ] **Step 1: Create `mutators/tower-defense/pack.json` and `units/zzz_td_wall.lua`**
  - `zzz_td_wall.lua` uses stock BAR dragon's-teeth/fortification `.s3o` (`armdrag.s3o` or verified stock BAR model in BYAR archive; verify exact model path from read-only BYAR archive!), `footprintX = 4`, `footprintZ = 4`, `maxDamage = 999999`, `corpse = ""`, `canReclaim = false`, `reclaimable = false`, `selectable = false`, `blocking = true`, `canSelfD = false`, `sightDistance = 0`, `stealth = true`.
- [ ] **Step 2: Create `zzz_td_layouts.lua` & `zzz_td_catalog.lua`**
  - Verify programmatically that all 4 layouts satisfy: `TRACK` corridors are `2` tiles wide (`320` elmos), `BUILD_PAD` regions are `>= 2` tiles wide, `WALL` never sits between a `BUILD_PAD` and its facing `TRACK`, and every lane waypoint lies on a `TRACK`/`SPAWN`/`EXIT` tile!
- [ ] **Step 3: Create `zzz_td_arena.lua`**
  - Frame-0 `Spring.SetHeightMapFunc`:
    - `BUILD_PAD` & `WALL` squares set to `baseH + 24`.
    - `TRACK`, `SPAWN`, `EXIT` squares set to `baseH`, with transition ramp strictly inside the outer `16`-elmo lip of `TRACK` tiles bordering `BUILD_PAD` so every square inside every `BUILD_PAD` tile is 100% flat!
  - Clears all pre-existing map features inside arena bounds.
  - Spawns invincible `zzz_td_wall` units on `WALL` tiles on Gaia team with `Spring.SetUnitBlocking(u, true, false, false)` (blocks movement, does NOT block projectiles!) + `Spring.SetUnitNoSelect(u, true)` + `Spring.SetUnitNoMinimap(u, true)`.
  - Implements `GG.TD.ValidateBuildPos` checking snapped 16-elmo footprint lies strictly on `BUILD_PAD` tiles and has no overlapping tower units.
- [ ] **Step 4: Write & run `server/tests/tdModePack.test.ts`**
  - Asserts `MutatorService.hasModePack('tower-defense') === true`, `buildModeArchiveForGameType('tower-defense', ...)` builds a valid `.sdz`, and `luac -p` passes on all Lua files in `mutators/tower-defense/`.
  - Run: `npx vitest run server/tests/tdModePack.test.ts`
  - Expected: PASS.
- [ ] **Step 5: Commit**
  - `git commit -m "feat(td): add tower-defense mode pack, wall unit, layouts, catalog, and terrain sculpting"`

---

### Task 5: TD Synced Gameplay Gadgets — Core Economy, Build/XP/Sell, Stealth True-Sight, Waves & EMP/Juno Abilities

**Files:**
- Create: `mutators/tower-defense/luarules/gadgets/zzz_td_core.lua`
- Create: `mutators/tower-defense/luarules/gadgets/zzz_td_waves.lua`
- Create: `mutators/tower-defense/luarules/gadgets/zzz_td_abilities.lua`
- Create: `mutators/tower-defense/luarules/gadgets/zzz_td_silence_bar_audio.lua`
- Modify: `server/tests/tdModePack.test.ts` (verify `luac -p` on all new gadgets + archive inclusion)

**Interfaces:**
- Consumes: `GG.TD.arena`, `GG.TD.catalog`, `GG.TD.ValidateBuildPos` from Task 4.
- Produces (Synced `RecvLuaMsg` protocol & `GameRulesParams` / `UnitRulesParams` consumed by LuaUI in Task 6):
  - `RecvLuaMsg` commands (validated to accept only players on `td_player_team` or authorized observer in headless test):
    - `td_build:<defName>:<wx>:<wz>:<facing>`
    - `td_levelup:<unitID>`
    - `td_sell:<unitID>`
    - `td_send_now`
    - `td_prep_mode:<timed|manual|auto>`
    - `td_ability:<emp|juno>:<wx>:<wz>`
  - `GameRulesParams` (public):
    - `td_state` (`"PREP" | "WAVE_ACTIVE" | "VICTORY" | "DEFEAT"`)
    - `td_wave`, `td_total_waves` (`0` = endless), `td_lives`, `td_max_lives`, `td_creeps_alive`
    - `td_prep_mode` (`"timed" | "manual" | "auto"`), `td_prep_remaining_frames`
    - `td_next_wave_json` (JSON: `{ wave, title, domains, totalHp, bountyTotal, entries: [{ defName, name, count, hp, domains }] }`)
    - `td_emp_ready_frame`, `td_emp_cooldown_frames`, `td_emp_radius` (`360`)
    - `td_juno_ready_frame`, `td_juno_cooldown_frames`, `td_juno_radius` (`520`)
    - `td_stats_kills`, `td_stats_leaks`, `td_stats_towers_built`, `td_stats_total_metal_earned`
    - `td_last_event` (`"<frame>:<kind>:<msg>"` for toast/banner feedback)
    - `td_catalog_json` (serialized enabled tower list + costs/roles/ranges/footprints for LuaUI build dock!)
  - `UnitRulesParams` on each player tower:
    - `td_rank` (`0..10`), `td_dmg_mult` (`1.0..2.0`), `td_invested_metal`, `td_levelup_cost` (`0` at max rank), `td_sell_refund`, `td_kills`, `td_damage_dealt`

- [ ] **Step 1: Implement `zzz_td_core.lua`**
  - Frame 0: destroy default Commanders on player team (`td_player_team = 0`), enable `Spring.SetGlobalLos(0, true)`, set `ms = 1000000`, `es = 1000000`, `e = 1000000`, `m = td_start_metal`, disable passive metal/reclaim.
  - Refresh Energy to `1,000,000` and Metal storage to `1,000,000` every 30 frames.
  - Handle `td_build`, `td_levelup`, `td_sell` cleanly with strict validation and `UnitRulesParams` updates.
  - `UnitPreDamaged`:
    - Return `0` for `zzz_td_wall` and for player towers (pacifist v1).
    - Apply `1.0 + 0.10 * rank` damage multiplier when `attackerID` is a player tower; accumulate `td_damage_dealt`.
  - Track organic XP rank-ups (check tower XP every 15 frames or on `UnitDamaged`/`UnitDestroyed`) so organic rank-ups also bump `td_rank`, `td_dmg_mult`, `td_levelup_cost`, and spawn a subtle rank-up CEG.
  - Strict true-sight Stealth tracker (every 10 frames): iterates active stealth creeps; reveals (`Spring.SetUnitCloak(u, false)` + `Spring.SetUnitStealth(u, false)`) iff within `650` elmos of an alive `Sensor Beacon` (`zzz_td_twr_sensor` or custom tower with `counters` containing `'stealth'`) OR `junoRevealUntil[u] > frame`; otherwise restores cloak (`Spring.SetUnitCloak(u, true, 4)` + `Spring.SetUnitStealth(u, true)`).
- [ ] **Step 2: Implement `zzz_td_waves.lua`**
  - Builds wave generator supporting `quick_15`, `standard_30`, and `endless` with progressive difficulty scaling:
    - Early waves (1–5): approachable Standard/Swarm/Fast waves to build initial economy.
    - Mid waves (6–15): introduces Armored, Stealth (with clear advance warning!), Air, and Wave 10 Boss.
    - Late waves (16–30): multi-domain combined waves (e.g., Stealth + Fast, Air + Armored, Double Boss at 20 & 30) with strong exponential scaling (`~1.24^wave` HP growth plus increasing count & speed scaling).
    - Endless waves (31+ or when `endless` preset selected): relentless exponential HP + speed + multi-boss scaling (`1.30^(wave - 20)`) guaranteed to eventually break through any fixed arena defense so round count is the ultimate challenge!
  - Publishes `td_next_wave_json` before wave 1 and immediately upon each wave starting.
  - Supports `splitInto` in `UnitDestroyed` (spawns child creeps at parent's position inheriting parent's current waypoint index — ready for BTD Bloons!).
  - Awards kill bounties to team 0, tracks kills on attacker tower (`td_kills`), awards wave-clear bonus, handles `PREP`/`WAVE_ACTIVE`/`VICTORY`/`DEFEAT` + `td_prep_mode` (`timed`/`manual`/`auto`) + `td_send_now`.
  - Staggered waypoint navigation (`CMD.MOVE` every 15 frames bucketed, plus anti-stall nudge if a creep hasn't moved).
- [ ] **Step 3: Implement `zzz_td_abilities.lua` & `zzz_td_silence_bar_audio.lua`**
  - `EMP Strike`: 35s cooldown, 360-elmo radius, `Spring.SetUnitHealth(u, { paralyze = maxHP * 2.5 })` (calibrated for ~5s stun on normal creeps, ~2s on bosses), real BAR EMP CEG (`"empblast"` / `"emp_explosion"` with safe pcall fallback) + sound.
  - `Juno Pulse`: 25s cooldown, 520-elmo radius, sets `GG.TD.junoRevealUntil[u] = frame + 12*30`, applies 40% movement speed slow for 6s (20% on bosses) via synced `Spring.SetUnitMoveDef` / `Spring.MoveCtrl.SetGroundMoveTypeData(u, { maxSpeed = slowedSpeed })` (and `SetAirMoveTypeData` for air creeps!) restoring original speed when slow expires!
  - `zzz_td_silence_bar_audio.lua`: silences BAR RTS notification/commander/music gadgets (`"Notifications"`, `"Notifications Broadcaster"`, `"Music API for Gadgets"`, `"Battle Volume Controller"`).
- [ ] **Step 4: Run `luac -p` & mode pack tests**
  - Run: `npx vitest run server/tests/tdModePack.test.ts`
  - Expected: PASS.
- [ ] **Step 5: Commit**
  - `git commit -m "feat(td): implement synced TD core, waves, XP/force-level, stealth, and EMP/Juno gadgets"`

---

### Task 6: Custom TD LuaUI & Strict Zero-Stray-UI Clean Mode

**Files:**
- Create: `mutators/tower-defense/luaui/widgets/gui_td_clean_mode.lua`
- Create: `mutators/tower-defense/luaui/widgets/gui_td_builder.lua`
- Create: `mutators/tower-defense/luaui/widgets/gui_td_hud.lua`
- Modify: `server/tests/tdModePack.test.ts` (assert `luac -p` on all LuaUI widgets + static audit of `gui_td_clean_mode.lua` allowlist verifying blocked stray BAR widgets are NOT allowed and `gui_rank_icons_gl4.lua` IS allowed)

**Interfaces:**
- Consumes: all `GameRulesParams` (`td_state`, `td_wave`, `td_lives`, `td_prep_*`, `td_next_wave_json`, `td_emp_*`, `td_juno_*`, `td_arena_*`, `td_catalog_json`), `UnitRulesParams` (`td_rank`, `td_dmg_mult`, `td_levelup_cost`, `td_sell_refund`, `td_kills`, `td_damage_dealt`), and `Spring.SendLuaRulesMsg` commands from Task 5.
- Produces: complete self-contained TD HUD, placement/ability reticle renderer, and strict session-only clean-UI sandbox.

- [ ] **Step 1: Implement `gui_td_clean_mode.lua`**
  - Activates only when `Spring.GetModOptions().td_mode == "1"`.
  - Session-only `widgetHandler:RemoveWidget(w)` (never mutates user config).
  - Explicitly blocks `gui_spectator_hud.lua` even though it is `hidden = true`!
  - Allowlists ONLY:
    - TD widgets (`gui_td_*`, `gfx_td_*`, `snd_td_*`, `zzz_td_*`)
    - Minimal core rendering/font/camera/healthbar/range/selection/chat/minimap/options/pause/rank-chevron stock files (explicitly keeping `gui_rank_icons_gl4.lua`, `gui_healthbars_gl4.lua`, `gui_attackrange_gl4.lua`, `gui_selectedunits_gl4.lua`, `gui_cursor.lua`, `gui_chat.lua`, `gui_minimap.lua`, `gui_options.lua`, `gui_pausescreen.lua`, `gui_flowui.lua`, `gui_fonthandler.lua`, `gui_cache_icons.lua`, `api_unit_tracker_gl4.lua`, `api_shared_state.lua`, `cmd_gamespeed.lua`, `cmd_autoquit.lua`, `map_lighting_adjuster.lua`, `map_edge_extension2.lua`).
    - Explicitly suppresses ALL stock RTS HUD/economy/build/order/idle/notification/stats/awards/playerlist widgets (`gui_top_bar*`, `gui_ecostats*`, `gui_buildmenu*`, `gui_gridmenu*`, `gui_ordermenu*`, `gui_buildbar*`, `gui_pregame*`, `gui_factionpicker*`, `gui_idle_builders*`, `gui_advplayerslist*`, `gui_tooltip*`, `gui_info*`, `gui_gameinfo*`, `gui_messages*`, `death_messages*`, `gui_commanderhurt*`, `gui_teamstats*`, `gui_awards*`, `gui_vote_interface*`, `gui_spectator_hud*`, `snd_notifications*`, etc.).
  - Emits one structured `Spring.Echo("TD_UI_AUDIT:...")` summary once clean pass finishes so headless/manual checks can verify zero stray widgets survived.
- [ ] **Step 2: Implement `gui_td_builder.lua`**
  - Decodes `td_arena_grid_rle` & `td_arena_lanes_json` on init/update.
  - Draws crisp world-space ground overlays: subtle track channel tint, build-pad grid highlights when placing a tower, glowing green Spawn portal(s), red Exit core(s), and directional lane chevrons.
  - Exports `WG.TDBuilder` API (`startBuild(defName)`, `startAbility('emp' | 'juno')`, `cancel()`, `getMode()`) used by `gui_td_hud.lua`.
  - In build mode: snaps mouse world ray to 16-elmo build grid, runs exact off-track `BUILD_PAD` + overlap check, draws green/red footprint quad + range circle, sends `td_build:...` on left click (`Shift` keeps build mode active, right-click/`Esc` cancels).
  - In ability mode: draws `360`-elmo cyan EMP ring or `520`-elmo gold/magenta Juno ring at cursor, sends `td_ability:...` on left click.
- [ ] **Step 3: Implement `gui_td_hud.lua`**
  - Clean, modern dark-glass HUD using OpenGL (`gl.Rect`, `gl.Text`, `gl.Texture` for `#unitDefID` BAR unitpics) with zero overlap with minimap or chat:
    - **Top Center Bar:** Wave `X / N` (or `Wave X • Endless`), Lives (`♥ 20/20`, red pulse on leak), Shared Metal (`⬡ 600`), Prep Countdown / **"Send Now"** button, and **`Timed | Manual | Auto`** prep-mode cycle button.
    - **Top Right Next-Wave Card:** Next wave title, domain pills (`AIR`, `STEALTH`, `ARMORED`, `SWARM`, `FAST`, `BOSS`), creep icons + counts + HP.
    - **Bottom Center Build Dock:** Category tabs (`Basic`, `Splash`, `Heavy`, `Anti-Air`, `Support`, plus dynamic custom pack tabs), tower buttons with BAR unitpic, name, Metal cost, hotkey (`1–9`), hover tooltip (range, role, counters).
    - **Bottom Right Tactical & Inspector Panel:** Always-visible **EMP (`Q`)** & **Juno (`W`)** buttons with live cooldown overlay; when a friendly tower is selected, displays tower name, BAR Rank (`Rank X / 10`), XP progress bar, `+X0% DMG` bonus, kills/damage, **"Force Level Up (X M)"** [`U`] button, and **"Sell (+Y M)"** [`X`] button.
    - **Game Over Banner (center modal on `VICTORY` or `DEFEAT`):** Rounds Survived, Total Kills, Leaks, Towers Built, Total Metal Earned.
- [ ] **Step 4: Add static UI clean-mode & syntax assertions to `server/tests/tdModePack.test.ts` and run**
  - Run: `npx vitest run server/tests/tdModePack.test.ts`
  - Expected: PASS.
- [ ] **Step 5: Commit**
  - `git commit -m "feat(td): implement custom TD LuaUI HUD, global builder, and strict clean-mode suppression"`

---

### Task 7: Isolated Headless Recoil Functional Verification & Escalating-Difficulty Balance Playtest

**Files:**
- Create: `scripts/verify-td.mjs`
- Modify: `package.json` (add `"verify:td": "node scripts/verify-td.mjs"`)
- Modify (as needed for bugfixes/balance tuning): `mutators/tower-defense/luarules/gadgets/zzz_td_*.lua`, `server/src/rooms/tdTweakDefs.ts`, `shared/src/tdCatalog.ts`

**Interfaces:**
- Consumes: `MutatorService`, `ModOptionsCatalogService`, `buildTdTweakDefs`, `tower-defense` pack, read-only local `spring-headless` + `Full Metal Plate 1.7` + `byar:test` inside `.test-sandbox/`.
- Produces: reproducible `npm run verify:td` verifier covering BOTH functional mechanics AND multi-wave balance escalation.

- [ ] **Step 1: Create `scripts/verify-td.mjs` with 2 headless Recoil scenarios**
  - **Scenario 1 (`td-mechanics`):** Isolated `.test-sandbox/` run with an observer gadget (`zzz_verify_td_observer.lua`) that exercises and echoes structured markers for:
    - `TDV_ARENA`: verifies frame-0 terrain sculpting (`padH - baseH == 24`, flat interior across `BUILD_PAD` cells), `zzz_td_wall` count > 0 and invulnerability, zero starting player units, `ms >= 1000000`, `e >= 1000000`.
    - `TDV_BUILD`: verifies `td_build` succeeds on `BUILD_PAD` (including `zzz_td_twr_llt`, `zzz_td_twr_anni` 4×4 heavy turret, `zzz_td_twr_flak`, `zzz_td_twr_sensor`), rejects placement on `TRACK` and `WALL`.
    - `TDV_COMBAT_XP`: spawns Wave 1, verifies creeps march along waypoints without stalling, towers fire & kill creeps with zero corpses left on track, `td_levelup` advances rank & increases damage (`td_dmg_mult > 1.0`), `td_sell` refunds `75%` of `investedMetal` cleanly.
    - `TDV_STEALTH`: spawns a Stealth creep (`zzz_td_crp_stealth_*`), verifies track-side LLT alone does NOT decloak it (`isCloaked == true`), then places `Sensor Beacon` or casts `Juno Pulse` and verifies it IS decloaked (`isCloaked == false`) and slowed!
    - `TDV_EMP`: casts `EMP Strike` on active creeps and verifies `paralyzeDamage > 0` / stunned state + cooldown set.
    - `TDV_PREP_TOGGLE`: toggles `td_prep_mode:manual`, verifies next wave pauses past normal prep duration, then triggers `td_send_now` and verifies next wave starts immediately.
    - `TDV_LEAK_DEFEAT`: lets a wave leak uncontested with low lives and verifies `td_lives` decrements to `0` and `td_state == "DEFEAT"`.
    - Zero Lua/engine errors (`ERROR`, `stack traceback`, `attempt to`, `could not open`, `Invalid model`) in `infolog.txt`.
  - **Scenario 2 (`td-balance-endless`):** Runs `td_wave_preset = "endless"`, `td_difficulty = "normal"`, `td_prep_mode = "auto"`, with an automated smart TD defense bot inside the observer gadget that spends earned Metal building a balanced mix of Basic, Splash, Heavy, Anti-Air, and Sensor Beacon towers, force-levels key towers, and casts EMP/Juno on dense waves/stealth rounds.
    - Logs per-wave telemetry (`TDV_WAVE_END: wave=N totalHp=H domains=... lives=L towers=T metal=M`).
    - Asserts:
      1. `totalHp` monotonically/strictly escalates across waves (late waves dramatically harder than early waves).
      2. Smart defense survives early & mid rounds (`maxWaveSurvived >= 10`, successfully clearing Swarm, Fast, Armored, Stealth, Air, and Wave 10 Boss!).
      3. Smart defense **ultimately gets overwhelmed and reaches `td_state == "DEFEAT"`** (e.g., between Waves 14 and 35 depending on bot efficiency) — proving rounds genuinely scale in difficulty until you lose!
  - **Scenario 3 (`td-ui-audit`):** Static + runtime inspection verifying `gui_td_clean_mode.lua` suppresses every known stray stock BYAR widget (checked against the real BYAR widget inventory) while preserving `gui_rank_icons_gl4.lua` and all `gui_td_*` widgets, and confirming `zzz_td_silence_bar_audio.lua` removes stock RTS notification gadgets.
- [ ] **Step 2: Run `npm run verify:td`**
  - Fix any Recoil/BAR runtime bugs, terrain flatness quirks, unitDef issues, or balance issues revealed by the real engine!
  - Re-run until ALL 3 scenarios pass with zero Lua errors and a crisp, fun difficulty curve.
- [ ] **Step 3: Commit**
  - `git commit -m "test(td): add headless Recoil functional, UI audit, and endless balance verifier"`

---

### Task 8: Full-Stack Verification, Final Whole-Branch Review & Clean Checkpoints

**Files:**
- Modify: `docs/DEV_NOTEBOOK.md` (append timestamped milestone entry)
- Modify: `HANDOFF.md` (update Current State)

- [ ] **Step 1: Run complete verification suite**
  - `npm run build`
  - `npm run typecheck`
  - `npm run validate:units`
  - `npm test`
  - `npm run verify:td`
- [ ] **Step 2: Whole-branch final review (fresh `inherit` reviewer)**
  - Review full branch diff against the spec, Global Constraints, UI cleanliness requirement, and balance test results; fix any Critical/Important findings and re-run verification.
- [ ] **Step 3: Update `docs/DEV_NOTEBOOK.md` and `HANDOFF.md` and commit**
  - `git commit -m "docs(td): update DEV_NOTEBOOK and HANDOFF for Tower Defense mode"`
