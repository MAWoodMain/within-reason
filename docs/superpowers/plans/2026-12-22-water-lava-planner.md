# Water / Lava Planner Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a standard-lobby Water / Lava Planner modal and subtle live lobby-map overlay backed by reusable terrain metadata and heightmap proxy endpoints, rendering BAR-accurate unit fordability and scrubbable lava tides in WebGL (with Canvas 2D fallback).

**Architecture:** Extend `MapMetadataResolver` and `ModOptionsCatalogService` on the Express server to expose cached `/api/catalog/map-terrain` (elevation range, map flags, and SDP built-in lava config) and `/api/catalog/heightmap` (same-origin `height.png` proxy). Put BAR's exact depth-band, lava-composition, tide-simulation, and modOption-diff math in a shared pure module (`shared/src/waterLavaLogic.ts`). Build a reusable WebGL1 fragment-shader renderer with automatic Canvas 2D LUT fallback (`web/src/components/WaterLavaCanvasRenderer.ts`), a dedicated `WaterLavaPlannerModal` with SVG tide timeline/scrubber, and wire both into `MapAndBoxesPanel` for standard custom lobbies only.

**Tech Stack:** TypeScript 5.7, Express 5, Vite 5, WebGL1 + Canvas 2D, Vitest (`environment: 'node'`, no jsdom, zero new runtime or dev dependencies).

**Spec:** `docs/superpowers/specs/2026-12-21-water-lava-planner-design.md`

## Global Constraints

- Zero new npm, dev, or Docker runtime dependencies (`server` uses only `express`, `multer`, `ws`; `web` uses vanilla TypeScript + Vite; production Docker stage 5 has no `p7zip`).
- Same-origin auth & CSP: all catalog terrain/heightmap endpoints must pass `requireAnyAuthenticatedAccess` and return strict content-types; WebGL textures must load from same-origin authenticated endpoints.
- Standard custom lobbies only (`state.mode === 'custom'`, `!isMobaRoom(state)`, `!isTdRoom(state)`).
- Never modify any local BAR installation; all SDP reads are strictly read-only.
- Permissions: editing lobby settings requires `canEdit && !isMatchStatusActive(state.matchStatus)`; non-editors and locked lobbies open the planner in read-only exploration mode without committing modOptions.
- Draft & Apply: modal edits stay local until **Apply to Lobby** sends one atomic `onSetModOptions({ updates })` call; never send WebSocket updates during slider drags.
- BAR exact `modoptions.lua` defaults: `map_waterlevel=0` (`-10000..10000`), `map_waterislava=false`, `map_lavatiderhythm='default'`, `map_lavatidemode='lavastartlow'`, `map_lavahighlevel=0` (`0..10000`), `map_lavahighdwell=60` (`1..30000`), `map_lavalowlevel=0` (`0..10000`), `map_lavalowdwell=300` (`1..30000`), `map_tweaklava=''`, `disablemapdamage=false`.
- BAR `gamedata/movedefs.lua` depth thresholds: `0` (dry), `5` (`TICK`), `8` (`MIN_SHALLOW` ships), `15` (`SUBMERGED` subs/capitals), `20` (`MAX_SHALLOW` standard bots/tanks max fordable).
- Player-visible changes require a plain-text, minute-precision UTC entry prepended to `CHANGELOG.md` (validated by `web/tests/changelog.test.ts`).

## Review Focus

- **Flat heightmaps (`minHeight === maxHeight`) or non-finite bounds:** height normalization, flood-% preset computation, area stats, and WebGL uniform math must never produce `NaN` or divide by zero (pinned in Tasks 1 & 4).
- **Degenerate lava tides (`highLevel === lowLevel` or `dwellSeconds === 0` in `map_tweaklava`):** analytical tide simulation must terminate cleanly without infinite zero-dt loops and produce a valid finite timeline (pinned in Task 1).
- **Rapid map switching while terrain/heightmap requests are in flight:** stale async responses for a previous map must be ignored so Map A's heightmap or `minHeight`/`maxHeight` is never applied over Map B (pinned in Task 6).
- **Native lava maps with tide overrides and `voidWater: true` maps:** overriding or disabling tides on a native lava map must emit `map_waterislava: '1'` (required by BAR `modules/lava.lua`); `voidWater: true` must disable lava activation and surface the void-water warning (pinned in Tasks 1 & 5).
- **Extreme `map_waterlevel` + lava composition (`waterLevel < 0`, `waterLevel > maxHeight`, or out-of-slider manual input):** slider bounds clamp cleanly to map range while numeric inputs accept `-10000..10000`, and submerged check `H_orig < waterLevel + lavaLevel` holds across negative/positive combinations (pinned in Tasks 1 & 5).

---

## File Structure

| File | Responsibility |
| :--- | :--- |
| `shared/src/types.ts` | Shared terrain metadata, default lava config, fordability band, tide timeline, and planner draft/stats/warning types |
| `shared/src/waterLavaLogic.ts` | Pure BAR water/lava constants, depth classification, unit filter passability, `map_tweaklava` parser, exact `map_lava.lua` piecewise-linear tide simulator, histogram area/preset/startbox flood calculators, warning detector, and minimal `modOptions` diff builder |
| `shared/src/index.ts` | Re-export `waterLavaLogic.js` |
| `server/src/catalog/modOptionsParser.ts` | `trimBarMapVersion`, `parseLuaLavaConfig`, `ModOptionsCatalogService.getMapDefaultLavaConfig()`, and adding water/lava/deform options to `buildFallbackCatalog` |
| `server/src/catalog/index.ts` | Re-export new lava config parser helpers |
| `server/src/analyzer/mapMetadata.ts` | Expand `MapMetadataResolver` with cached `getMapTerrainDetails()` (`minDepth`, `maxDepth`, flags) and bounded-LRU `getHeightmapImage()` (`height.png` proxy) |
| `server/src/index.ts` | Register authenticated `GET /api/catalog/map-terrain` and `GET /api/catalog/heightmap` routes |
| `web/src/api.ts` | Client `fetchMapTerrain(mapName, token?)` and `getCatalogHeightmapUrl(mapName, token?)` helpers |
| `web/src/components/WaterLavaCanvasRenderer.ts` | Shared WebGL1 fragment shader renderer (`texture-mq.jpg` + `height.png`), context-loss + automatic Canvas 2D 256-entry LUT fallback, and `HeightmapSampler` (256×256 grid for cursor elevation, area stats, and startbox flood %) |
| `web/src/components/WaterLavaPlannerModal.ts` | Interactive planner dialog: Water/Lava controls, unit-class filter pills & legend, hover cursor readout, start-box overlay, SVG tide timeline + clickable playhead + scrubber + Play/Pause/Speed + Quick Jump, warnings, Draft & Apply / read-only mode |
| `web/src/components/MapAndBoxesPanel.ts` | **Water / Lava** button + active status badge, map terrain/heightmap loading with race-safe sequence guard, subtle live water/lava backdrop drawn into `minimapCanvas` underneath start boxes, overlay hide/show toggle & tide caption, modal lifecycle |
| `web/src/custom-ux.css` | Styles for planner modal, controls, unit-class pills, color legend, tide SVG chart & scrubber, warnings, and main-map badge/toggle |
| `CHANGELOG.md` | Player-facing What's New entry |
| `web/tests/waterLavaLogic.test.ts` | Unit tests for Task 1 (pure BAR physics, tides, diffing, flood %, edge cases) |
| `server/tests/catalog.test.ts` | Unit tests for Task 2 (SDP lava config parsing & fallback modoptions) |
| `server/tests/waterLavaApi.test.ts` | API & resolver tests for Task 3 (`/api/catalog/map-terrain` & `/api/catalog/heightmap`) |
| `web/tests/waterLavaRenderer.test.ts` | Unit tests for Task 4 (Canvas 2D LUT fallback, WebGL uniform/fallback path, `HeightmapSampler`) |
| `web/tests/waterLavaPlannerModal.test.ts` | Unit tests for Task 5 (modal states, Draft & Apply, native lava lock, tide scrubbing, read-only, fallback) |
| `web/tests/customLobby.test.ts` | Integration tests for Task 6 (`MapAndBoxesPanel` button, live overlay, race-safe map switching, MOBA/TD exclusion) |

---

### Task 1: Shared Terrain Types & Pure Water / Lava Physics Engine

**Files:**
- Modify: `shared/src/types.ts` (append terrain & water/lava planner types after `BarMapCatalogEntry`)
- Create: `shared/src/waterLavaLogic.ts`
- Modify: `shared/src/index.ts:1-2`
- Test: `web/tests/waterLavaLogic.test.ts` (Vitest includes `web/tests/**/*.test.ts` and aliases `@within-reason/shared`)

**Interfaces:**
- Consumes: `CustomAllyTeamConfig`, `StartBoxPoint`, `StartBoxRect` from `shared/src/types.ts`
- Produces:
  - Types in `shared/src/types.ts`: `LavaTideStage`, `MapDefaultLavaConfig`, `MapTerrainMetadata`, `WaterDepthBandId` (`'dry' | 'tick_shallow' | 'land_fordable' | 'ford_and_ship' | 'ford_and_sub' | 'deep'`), `WaterUnitFilterId` (`'all' | 'bots_tanks' | 'ticks' | 'ships' | 'subs' | 'amphib_hover'`), `LavaTideRhythmMode` (`'default' | 'enabled' | 'disabled'`), `LavaTideStartMode` (`'lavastartlow' | 'lavastarthigh'`), `LavaTideKeyframe`, `LavaTideTimeline`, `WaterLavaDraftState`, `WaterLavaAreaStats`, `StartboxFloodSummary`, `WaterLavaWarning`
  - Constants & functions in `shared/src/waterLavaLogic.ts`:
    - `BAR_WATER_DEPTH` (`{ NONE: 0, TICK: 5, MIN_SHALLOW: 8, SUBMERGED: 15, MAX_SHALLOW: 20, DEPTH_MOD_START: 4 }`)
    - `BAR_WATER_LAVA_DEFAULTS` (exact BAR `modoptions.lua` defaults + `LAVA_RISE_SPEED = 4.5`, `LAVA_FALL_SPEED = 7.5`, `DEFAULT_STATIC_LAVA_LEVEL = 4`, `DEFAULT_STATIC_LAVA_SPEED = 1.5`, `DEFAULT_STATIC_LAVA_DWELL = 30000`)
    - `WATER_LAVA_MODOPTION_KEYS` (readonly tuple of the 8 standard keys + `map_tweaklava`)
    - `normalizedHeightToElmos(hNorm: number, minHeight: number, maxHeight: number): number`
    - `computeWaterDepth(origHeight: number, waterLevel: number): number`
    - `classifyWaterDepthBand(depth: number): WaterDepthBandId`
    - `isUnitClassPassableAtDepth(filter: WaterUnitFilterId, depth: number): boolean`
    - `isPointSubmergedInLava(origHeight: number, waterLevel: number, lavaLevel: number): boolean`
    - `parseTweakLavaString(raw: string | undefined): { valid: boolean; stages: LavaTideStage[] }`
    - `isNativeLavaMap(terrain: MapTerrainMetadata | null): boolean`
    - `isLavaEffectivelyActive(draft: WaterLavaDraftState, terrain: MapTerrainMetadata | null): boolean`
    - `parseWaterLavaDraftFromModOptions(modOptions: Record<string, string>, terrain: MapTerrainMetadata | null): WaterLavaDraftState`
    - `buildWaterLavaModOptionUpdates(draft: WaterLavaDraftState, currentModOptions: Record<string, string>, terrain: MapTerrainMetadata | null, options?: { clearTweakLava?: boolean; enableMapDeform?: boolean }): Record<string, string | null>`
    - `resolveLavaTideSchedule(draft: WaterLavaDraftState, terrain: MapTerrainMetadata | null): { stages: LavaTideStage[]; initialLevel: number; initialGrow: number; isStatic: boolean; source: 'default_map' | 'default_static' | 'standard' | 'tweaklava' | 'disabled'; invalidTweakLava: boolean }`
    - `simulateLavaTideTimeline(schedule: ReturnType<typeof resolveLavaTideSchedule>, options?: { maxDurationSec?: number; cycles?: number }): LavaTideTimeline`
    - `evaluateLavaLevelAtTime(timeline: LavaTideTimeline, timeSec: number): { level: number; phase: 'hold' | 'rising' | 'falling'; rate: number; stageIndex: number }`
    - `computeWaterLevelForFloodFraction(histogram: Uint32Array, minHeight: number, maxHeight: number, targetFraction: number): number`
    - `computeAreaStatsFromHistogram(histogram: Uint32Array, minHeight: number, maxHeight: number, waterLevel: number, lavaLevel: number | null): WaterLavaAreaStats`
    - `computeStartboxFloodSummaries(grid: Uint8Array, gridWidth: number, gridHeight: number, minHeight: number, maxHeight: number, allyTeams: CustomAllyTeamConfig[], waterLevel: number, lavaLevel: number | null, isFfa?: boolean): StartboxFloodSummary[]`
    - `detectWaterLavaWarnings(draft: WaterLavaDraftState, modOptions: Record<string, string>, terrain: MapTerrainMetadata | null, floodSummaries: StartboxFloodSummary[]): WaterLavaWarning[]`
    - `hasActiveWaterLavaOverlay(modOptions: Record<string, string>, terrain: MapTerrainMetadata | null): boolean`
    - `formatWaterLavaBadgeLabel(modOptions: Record<string, string>, terrain: MapTerrainMetadata | null): string | null`

- [x] **Step 1: Write failing unit tests in `web/tests/waterLavaLogic.test.ts`**

Create `web/tests/waterLavaLogic.test.ts` asserting:
- Depth band boundaries: `classifyWaterDepthBand(0) === 'dry'`, `(0.1) === 'tick_shallow'`, `(5) === 'tick_shallow'`, `(5.1) === 'land_fordable'`, `(7.9) === 'land_fordable'`, `(8) === 'ford_and_ship'`, `(15) === 'ford_and_ship'`, `(15.1) === 'ford_and_sub'`, `(20) === 'ford_and_sub'`, `(20.1) === 'deep'`.
- Unit passability: `bots_tanks` true for `D <= 20`, false for `20.1`; `ticks` true for `D <= 5`, false for `5.1`; `ships` true for `D >= 8`, false for `7.9`; `subs` true for `D >= 15`, false for `14.9`; `amphib_hover` true for `-100` and `500`.
- Lava + water composition: `isPointSubmergedInLava(110, 20, 100) === true` (`110 < 20 + 100`), `isPointSubmergedInLava(125, 20, 100) === false`, and negative waterLevel `isPointSubmergedInLava(75, -20, 100) === true`, `isPointSubmergedInLava(85, -20, 100) === false`.
- `parseTweakLavaString`: parses `"{0, 6, 60}, {100, 3, 20}"` into two stages; rejects `"{-1, 6, 60}"`, `"{10, 0, 60}"`, `"bad"`, `""`.
- Tide simulation matching `map_lava.lua`:
  - Standard `lavastartlow` (`low=20, lowDwell=300, high=140, highDwell=60`): starts at `21` (`low+1`) holding until `t=300`, rises at `4.5 elmo/s` (`dt = (140-21)/4.5 ≈ 26.44s`) to `140` at `t≈326.44`, holds `60s` until `t≈386.44`, falls at `7.5 elmo/s` (`dt = 120/7.5 = 16s`) to `20` at `t≈402.44`.
  - Standard `lavastarthigh` starts at `high+1` holding `highDwell`, then falls at `7.5 elmo/s`.
  - Native Hotstepper 5 config (`initialLevel=100, initialGrow=7.5, stages=[{90,7.5,300},{215,3,5},...]`): holds at `100` for `300s`, then rises at `3 elmo/s` to `215`.
  - Single-stage static config (`initialGrow=0, stages=[{4, 1.5, 30000}]`): marked `isStatic: true`, stays at `4`.
  - **Review Focus (degenerate tides):** `low=100, high=100` and `map_tweaklava="{100, 5, 0},{100, 5, 0}"` both terminate cleanly with finite `durationSec` and no `NaN`.
- `buildWaterLavaModOptionUpdates`:
  - Native lava map with `tides='enabled'` MUST emit `map_waterislava: '1'` and `map_lavatiderhythm: 'enabled'`.
  - Native lava map reset to `tides='default'` emits `map_waterislava: null` and `map_lavatiderhythm: null`.
  - Non-lava map switching from Lava back to Water emits `null` for `map_waterislava` and all 6 `map_lava*` keys.
  - Default values emit `null` (not `'0'`/`'default'`) when clearing previously modified keys, and omit unchanged default keys.
  - `enableMapDeform: true` emits `disablemapdamage: null`.
- **Review Focus (flat heightmap):** `normalizedHeightToElmos(0.5, 100, 100) === 100`, `computeWaterLevelForFloodFraction(hist, 100, 100, 0.5) === 100`, `computeAreaStatsFromHistogram` produces valid percentages summing to `100` with no `NaN`.
- Startbox flood summary & warnings: polygon and rectangle startboxes compute accurate `submergedPct`; `disablemapdamage='1'` or `notDeformable=true` with `waterLevel !== 0` produces deform warning; `voidWater=true` disables lava (`isLavaEffectivelyActive === false`) and produces void-water warning; `submergedPct > 50` emits warning and `> 90` emits critical.

- [x] **Step 2: Run test to verify it fails**

Run: `npx vitest run web/tests/waterLavaLogic.test.ts`
Expected: FAIL (missing exports from `@within-reason/shared`).

- [x] **Step 3: Add types to `shared/src/types.ts`, implement `shared/src/waterLavaLogic.ts`, and re-export from `shared/src/index.ts`**

Follow the exact types and formulas in Spec §5.1 & §5.2. For `simulateLavaTideTimeline`, implement the exact two-branch `map_lava.lua` transition algorithm analytically with a hard event cap (e.g., 200 events) and `maxDurationSec` cap (default `3600`s) so degenerate zero-delta or zero-dwell loops always terminate cleanly. For `computeStartboxFloodSummaries`, test each grid sample `(u, v)` against `team.startPoly` (point-in-polygon ray cast on normalized `[0, 1]` coords) when `startPoly.length >= 3`, otherwise `team.startBox` rect bounds.

- [x] **Step 4: Run tests and verify they pass**

Run: `npx vitest run web/tests/waterLavaLogic.test.ts`
Expected: PASS (all tests green).

- [x] **Step 5: Commit**

```bash
git add shared/src/types.ts shared/src/waterLavaLogic.ts shared/src/index.ts web/tests/waterLavaLogic.test.ts
git commit -m "feat(shared): add water/lava planner types and BAR physics/tide engine"
```

---

### Task 2: Server SDP Built-In Lava Config Parser & Fallback ModOptions

**Files:**
- Modify: `server/src/catalog/modOptionsParser.ts` (add `trimBarMapVersion`, `parseLuaLavaConfig`, `ModOptionsCatalogService.getMapDefaultLavaConfig()`, and add water/lava/deform options to `buildFallbackCatalog` around lines 1554–1779)
- Modify: `server/src/catalog/index.ts`
- Test: `server/tests/catalog.test.ts`

**Interfaces:**
- Consumes: `LavaTideStage`, `MapDefaultLavaConfig` from `@within-reason/shared`; existing `tokenizeLua`, `LuaTokenParser`, `readFileFromSdp`, `resolveLatestBarRapidVersion`, `resolveRapidByGameType` in `server/src/catalog/modOptionsParser.ts`
- Produces:
  - `trimBarMapVersion(mapName: string): string`
  - `parseLuaLavaConfig(luaSource: string): MapDefaultLavaConfig | null`
  - `ModOptionsCatalogService.getMapDefaultLavaConfig(mapName: string, requestedGameType?: string): MapDefaultLavaConfig | null`

- [ ] **Step 1: Write failing tests in `server/tests/catalog.test.ts`**

Add a `describe('BAR lava map config parsing', ...)` block testing:
- `trimBarMapVersion('AcidicQuarry 5.17') === 'AcidicQuarry'`, `trimBarMapVersion('All That Glitters v2.2.3') === 'All That Glitters'`, `trimBarMapVersion('Forge') === 'Forge'`.
- `parseLuaLavaConfig` parses:
  - Hotstepper-style `local conf = { level = 100, damage = 130, tideRhythm = { { 90, 7.5, 5 * 60 }, { 215, 3, 5 } } } return conf` → `initialLevel: 100`, `initialGrow: 7.5`, `damagePerSecond: 130`, `tideRhythm: [{ targetLevel: 90, speed: 7.5, dwellSeconds: 300 }, { targetLevel: 215, speed: 3, dwellSeconds: 5 }]`, `source: 'sdp'`.
  - Stronghold-style `local config = { grow = 0, level = 5, tideRhythm = { { 4, 1.5, 5 * 6000 } } } return config` → preserves explicit `initialGrow: 0` (does not fall back to `7.5`).
  - Minimal table with missing `level`/`grow`/`damage` applies BAR defaults (`1`, `7.5`, `100`).
  - Invalid/empty Lua returns `null`.
- `ModOptionsCatalogService.getMapDefaultLavaConfig` against a synthetic SDP containing `common/configs/lavamaps/hotstepper 5.lua` and `common/configs/lavamaps/acidicquarry.lua`:
  - `'Hotstepper 5'` matches exact file first (preserving the `5`).
  - `'AcidicQuarry 5.17'` falls back to version-trimmed `acidicquarry.lua`.
  - `'Supreme Isthmus v2.1'` returns `null`.
- Fallback catalog (`buildFallbackCatalog` when no SDP is present) includes `map_waterlevel`, `map_waterislava`, `map_lavatiderhythm`, `map_lavatidemode`, `map_lavahighlevel`, `map_lavahighdwell`, `map_lavalowlevel`, `map_lavalowdwell`, `map_tweaklava`, and `disablemapdamage` with BAR's exact defaults.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run server/tests/catalog.test.ts`
Expected: FAIL (missing `trimBarMapVersion`, `parseLuaLavaConfig`, `getMapDefaultLavaConfig`).

- [ ] **Step 3: Implement SDP lava config helpers and fallback modoptions in `server/src/catalog/modOptionsParser.ts` and export from `server/src/catalog/index.ts`**

Use `LuaTokenParser` to locate the first assigned table (`local <ident> = { ... }` or `return { ... }`), parse numeric `level`/`grow`/`damage` and 3-tuple `tideRhythm` arrays (reusing the parser's built-in arithmetic evaluation for `5 * 60` and `5 * 6000`). Cache parsed results per `(gameType, mapNameLower)` on `ModOptionsCatalogService`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run server/tests/catalog.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add server/src/catalog/modOptionsParser.ts server/src/catalog/index.ts server/tests/catalog.test.ts
git commit -m "feat(server): parse BAR SDP built-in lava configs and add fallback water/lava modoptions"
```

---

### Task 3: Server Terrain Metadata & Heightmap Proxy Endpoints

**Files:**
- Modify: `server/src/analyzer/mapMetadata.ts` (expand `dimsCache` → full `detailsCache` storing `minHeight`, `maxHeight`, `notDeformable`, `voidWater`, `voidGround`, `tidalStrength`; add bounded LRU `heightmapCache` + `getMapTerrainDetails` + `getHeightmapImage`)
- Modify: `server/src/index.ts:1374-1425` (add `GET /api/catalog/map-terrain` and `GET /api/catalog/heightmap`)
- Test: `server/tests/waterLavaApi.test.ts`

**Interfaces:**
- Consumes: `MapTerrainMetadata` from `@within-reason/shared`; `MapCatalogService.findMap`, `ModOptionsCatalogService.getMapDefaultLavaConfig`
- Produces:
  - `MapMetadataResolver.getMapTerrainDetails(mapName: string, options?: { fallbackFileName?: string }): Promise<Omit<MapTerrainMetadata, 'defaultLava'>>`
  - `MapMetadataResolver.getHeightmapImage(mapName: string, options?: { fallbackFileName?: string }): Promise<Buffer | null>`
  - HTTP `GET /api/catalog/map-terrain?map=<name>[&gameType=<gt>]` → `200 MapTerrainMetadata` (or `400 INVALID_MAP` / `401`)
  - HTTP `GET /api/catalog/heightmap?map=<name>` → `200 image/png` with `Cache-Control: private, max-age=3600` (or `400 INVALID_MAP` / `401` / `404 HEIGHTMAP_UNAVAILABLE`)

- [ ] **Step 1: Write failing tests in `server/tests/waterLavaApi.test.ts`**

Using a mock `fetchImpl` and `createServerApp` (following `server/tests/customRoomApi.test.ts` auth setup):
- Unauthenticated `GET /api/catalog/map-terrain?map=Supreme%20Isthmus%20v2.1` and `GET /api/catalog/heightmap?map=Supreme%20Isthmus%20v2.1` return `401`.
- Authenticated `GET /api/catalog/map-terrain` without `map` returns `400 INVALID_MAP`.
- Authenticated `GET /api/catalog/map-terrain?map=Supreme%20Isthmus%20v2.1` with mocked `api.bar-rts.com` response `{ width: 24, height: 24, minDepth: -148, maxDepth: 655, notDeformable: false, voidWater: false, voidGround: false, tidalStrength: 20 }` returns `200` with `minHeight: -148` (signed, NOT negated), `maxHeight: 655`, `widthElmos: 12288`, `heightElmos: 12288`, `hasHeightmap: true`, `notDeformable: false`, `voidWater: false`, `tidalStrength: 20`, and caches subsequent calls (single upstream fetch).
- Native lava map includes `defaultLava` from `ModOptionsCatalogService`.
- Unknown local-only map returns `200` with `hasHeightmap: false`, `minHeight: null`, `maxHeight: null`, `slug: null` (never `404`).
- Authenticated `GET /api/catalog/heightmap?map=Supreme%20Isthmus%20v2.1` proxies PNG bytes with `content-type: image/png` and caches them; rejects non-PNG content-type or oversized (> 8 MB) payload with `404 HEIGHTMAP_UNAVAILABLE`; returns `404 HEIGHTMAP_UNAVAILABLE` when map slug is unknown.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run server/tests/waterLavaApi.test.ts`
Expected: FAIL (endpoints return 404 / methods undefined).

- [ ] **Step 3: Extend `MapMetadataResolver` and add routes in `server/src/index.ts`**

In `MapMetadataResolver`:
- Keep `DEFAULT_MAX_HEIGHTMAP_BYTES = 8 * 1024 * 1024` and `MAX_CACHED_HEIGHTMAPS = 16` (LRU eviction).
- Resolve slug via `this.resolveMap(mapName)` first; if null and `options?.fallbackFileName` is provided, validate via `sanitizeMapFileName(options.fallbackFileName)`.
- In `getHeightmapImage`, validate `contentType` starts with `image/png` or `application/octet-stream` AND verify PNG magic bytes (`89 50 4E 47 0D 0A 1A 0A`).
- In `server/src/index.ts`, resolve optional `fallbackFileName` via `mapCatalogService.findMap(mapName)` when `mapMetadata.resolveMap` misses, and attach `defaultLava = modOptionsCatalogService.getMapDefaultLavaConfig(mapName, gameType)`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run server/tests/waterLavaApi.test.ts server/tests/analyzer.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add server/src/analyzer/mapMetadata.ts server/src/index.ts server/tests/waterLavaApi.test.ts
git commit -m "feat(server): add authenticated /api/catalog/map-terrain and /api/catalog/heightmap endpoints"
```

---

### Task 4: Client Terrain API & Shared WebGL + Canvas 2D Fallback Renderer

**Files:**
- Modify: `web/src/api.ts:445-465` (add `fetchMapTerrain` and `getCatalogHeightmapUrl`)
- Create: `web/src/components/WaterLavaCanvasRenderer.ts`
- Test: `web/tests/waterLavaRenderer.test.ts`

**Interfaces:**
- Consumes: `MapTerrainMetadata`, `WaterUnitFilterId`, `BAR_WATER_DEPTH`, `classifyWaterDepthBand`, `isUnitClassPassableAtDepth`, `normalizedHeightToElmos` from `@within-reason/shared`
- Produces:
  - In `web/src/api.ts`:
    - `fetchMapTerrain(mapName: string, token?: string, gameType?: string): Promise<MapTerrainMetadata>`
    - `getCatalogHeightmapUrl(mapName: string, token?: string): string`
  - In `web/src/components/WaterLavaCanvasRenderer.ts`:
    - `export interface HeightmapSampleGrid { width: number; height: number; pixels: Uint8Array; histogram: Uint32Array; }`
    - `export function extractHeightmapSampleGrid(source: CanvasImageSource, maxDim?: number): HeightmapSampleGrid | null` (decodes once onto a ≤256×256 offscreen 2D canvas, populates `pixels` from red channel and 256-bin `histogram`)
    - `export function sampleHeightAtNormalized(grid: HeightmapSampleGrid, u: number, v: number, minHeight: number, maxHeight: number): number`
    - `export function buildWaterLavaLut(params: WaterLavaRenderParams): Uint8ClampedArray` (256 × 4 RGBA lookup table matching the WebGL fragment shader's exact colors & unit-filter highlighting)
    - `export interface WaterLavaRenderParams { minHeight: number; maxHeight: number; waterLevel: number; lavaActive: boolean; lavaLevel: number; unitFilter: WaterUnitFilterId; overlayOpacity: number; timeSec: number; }`
    - `export class WaterLavaCanvasRenderer`:
      - `readonly backend: 'webgl' | 'canvas2d'`
      - `setTextures(minimap: CanvasImageSource | null, heightmap: CanvasImageSource | null, sampleGrid?: HeightmapSampleGrid | null): void`
      - `render(targetWidth: number, targetHeight: number, params: WaterLavaRenderParams): HTMLCanvasElement | null`
      - `destroy(): void`

- [ ] **Step 1: Write failing tests in `web/tests/waterLavaRenderer.test.ts`**

Test:
- `getCatalogHeightmapUrl('Supreme Isthmus v2.1', 'tok123') === '/api/catalog/heightmap?map=Supreme%20Isthmus%20v2.1&token=tok123'`.
- `sampleHeightAtNormalized`: clamps `u, v` to `[0, 1]`, maps `0 → minHeight`, `255 → maxHeight`, and handles flat heightmap (`minHeight === maxHeight`) cleanly without `NaN`.
- `buildWaterLavaLut`:
  - Water mode (`lavaActive: false`, `unitFilter: 'all'`): dry pixels (`D <= 0`) have `alpha === 0` (clean minimap); submerged pixels (`D > 0`) have distinct RGBA values across `tick_shallow`, `land_fordable`, `ford_and_ship`, `ford_and_sub`, and `deep`.
  - Unit filter `'ships'`: highlights `D >= 8` and dims/marks `D < 8` distinctly.
  - Lava mode (`lavaActive: true`): safe land (`H_orig >= waterLevel + lavaLevel`) has `alpha === 0`; submerged lava (`H_orig < waterLevel + lavaLevel`) has warm orange/red RGBA (`r > b`, `alpha > 0`).
  - **Review Focus (flat heightmap):** `minHeight === maxHeight` produces finite RGBA bytes with no `NaN`.
- `WaterLavaCanvasRenderer` automatically falls back to `'canvas2d'` when `canvas.getContext('webgl')` returns `null` (Node/headless environment) and renders valid RGBA pixels via `buildWaterLavaLut` without throwing; also handles simulated `webglcontextlost` by falling back cleanly.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run web/tests/waterLavaRenderer.test.ts`
Expected: FAIL (module not found).

- [ ] **Step 3: Implement API helpers in `web/src/api.ts` and `WaterLavaCanvasRenderer.ts`**

Key WebGL1 & API implementation details (from Spec §5.3):
- `fetchMapTerrain(mapName, token?, gameType?)` uses `credentials: 'same-origin'` and sets `Authorization: Bearer ${token}` when `token` is provided; `getCatalogHeightmapUrl(mapName, token?)` mirrors `getCatalogMinimapUrl`.
- Upload both `u_minimap` and `u_heightmap` with `gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1)` and `gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE)`, `CLAMP_TO_EDGE`, `LINEAR` filtering.
- Fragment shader computes `float origH = mix(u_minHeight, u_maxHeight, texture2D(u_heightmap, v_uv).r);`, `float depth = u_waterLevel - origH;`, blends water depth bands (with crisp shoreline rim around `depth == 0`, `8`, `20` and unit-class highlighting for `u_unitFilter`) OR glowing molten lava gradient (with shoreline coast highlight and gentle procedural shimmer driven by `u_timeSec` when `u_lavaActive > 0.5`).
- Fallback Canvas 2D path draws `minimap` (if present) then composites a `Uint8ClampedArray` `ImageData` built via `buildWaterLavaLut(params)` onto the offscreen canvas.
- Release WebGL textures/buffers/program in `destroy()`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run web/tests/waterLavaRenderer.test.ts web/tests/api.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add web/src/api.ts web/src/components/WaterLavaCanvasRenderer.ts web/tests/waterLavaRenderer.test.ts
git commit -m "feat(web): add terrain API helpers and WebGL/Canvas2D water-lava shader renderer"
```

---

### Task 5: Water / Lava Planner Modal UI & Interactive Tide Timeline

**Files:**
- Create: `web/src/components/WaterLavaPlannerModal.ts`
- Modify: `web/src/custom-ux.css` (append `.wl-modal-*`, `.wl-tide-*`, `.wl-legend-*`, `.wl-warning-*`, and `.map-wl-btn` / `.map-wl-overlay-bar` styles)
- Test: `web/tests/waterLavaPlannerModal.test.ts`

**Interfaces:**
- Consumes:
  - `@within-reason/shared`: all water/lava types & pure functions from Task 1
  - `WaterLavaCanvasRenderer`, `HeightmapSampleGrid`, `sampleHeightAtNormalized` from Task 4
  - `ALLY_BOX_COLORS`, `normalizePolyPoints`, `polygonCentroid` from `web/src/customLobbyLogic.ts`
  - `computeMinimapViewport` from `web/src/previewLogic.ts`
  - `clearChildren`, `el` from `web/src/dom.ts`
- Produces:
  - `export interface WaterLavaPlannerModalProps`:
    ```ts
    export interface WaterLavaPlannerModalProps {
      mapName: string;
      mapDisplayName: string;
      mapWidth: number;
      mapHeight: number;
      allyTeams: CustomAllyTeamConfig[];
      isFfa: boolean;
      modOptions: Record<string, string>;
      terrain: MapTerrainMetadata | null;
      terrainLoading: boolean;
      minimapImage: HTMLImageElement | null;
      heightmapImage: HTMLImageElement | null;
      sampleGrid: HeightmapSampleGrid | null;
      canEdit: boolean;
      onApply: (updates: Record<string, string | null>) => void;
      onClose: () => void;
    }
    ```
  - `export class WaterLavaPlannerModal`:
    - `open(props: WaterLavaPlannerModalProps): void`
    - `updateContext(partial: Partial<WaterLavaPlannerModalProps>): void` (updates terrain/heightmap/canEdit live while open without clobbering unsaved draft edits unless map changed)
    - `isOpen(): boolean`
    - `close(): void`

- [ ] **Step 1: Write failing tests in `web/tests/waterLavaPlannerModal.test.ts`**

Using the lightweight fake `document`/`window` pattern from `web/tests/customLobby.test.ts`:
- Opens dialog (`role="dialog"`, `aria-modal="true"`) showing map title, elevation range badge, Water/Lava mode toggle, Water Level slider + numeric input, unit-class filter pills (`All`, `Bots / Tanks`, `Ticks`, `Ships`, `Subs`, `Amphib / Hover`), and area breakdown.
- **Draft & Apply isolation:** changing sliders/inputs does NOT call `onApply`; clicking **Reset to Map Default** resets the local draft to BAR defaults without calling `onApply`; clicking **Apply to Lobby** calls `onApply` once with the exact minimal diff and closes the modal; clicking **Cancel** or pressing `Escape` closes without calling `onApply`.
- **Read-only mode (`canEdit: false`):** **Apply to Lobby** button is disabled/hidden with a read-only notice, while local Water Level / unit filters / Lava Tide scrubber remain interactive for exploration.
- **Review Focus (native lava map & `voidWater`):**
  - When `terrain.defaultLava` is non-null (and `!voidWater`), the `(Water)` toggle is disabled, Lava mode is forced active, and switching Tides to `Custom` then clicking **Apply to Lobby** emits `map_waterislava: '1'` + `map_lavatiderhythm: 'enabled'`.
  - When `terrain.voidWater` is `true`, renders the void-water warning banner.
- **Lava Tide Timeline & Scrubber:**
  - In Lava mode with `Custom` tides or multi-stage `defaultLava`, renders the SVG elevation-vs-time chart, time scrubber `<input type="range">`, Play/Pause + speed controls (`1×`, `10×`, `30×`), and Quick Jump plateau buttons.
  - Moving the time scrubber or clicking a Quick Jump button updates the displayed time, elevation, and phase badge (`Holding Low`, `Rising`, `Holding High`, `Falling`).
- **Existing `map_tweaklava`:** displays read-only custom rhythm badge + timeline preview and a "Switch to Standard High/Low" button that schedules `map_tweaklava: null` on Apply.
- **Review Focus (extreme waterLevel & missing heightmap):**
  - Entering manual numeric `waterLevel = 1500` (above slider's map `maxHeight`) is accepted and preserved in `onApply` (`map_waterlevel: '1500'`).
  - When `terrain.hasHeightmap === false`, renders an inline "Terrain heightmap unavailable for this map" fallback notice while keeping controls and the lava tide elevation chart fully functional.
- **Deform warning fix button:** when `modOptions.disablemapdamage === '1'` and `waterLevel !== 0`, renders the warning + "Enable Map Deformation" button (for editors) that clears `disablemapdamage: null` on Apply.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run web/tests/waterLavaPlannerModal.test.ts`
Expected: FAIL (module not found).

- [ ] **Step 3: Implement `WaterLavaPlannerModal.ts` and add CSS to `web/src/custom-ux.css`**

Follow the modal layout in Spec §5.4B:
- Two-column upper body (preview canvas + cursor readout + unit pills + color legend on the left; Mode, Water Level + 25%/50%/75% Flood quick buttons, and Lava Tide controls on the right), full-width Lava Tide Timeline panel below when tides are active, warnings + footer actions (`Reset to Map Default`, `Cancel`, `Apply to Lobby`) at bottom.
- Use `requestAnimationFrame` ONLY while lava playback is actively playing (or brief lava shimmer while modal is open and lava is active, cleanly cancelled in `close()`).
- Draw start boxes onto a crisp transparent overlay `<canvas>` on top of the preview canvas, plus hover crosshair + cursor elevation/depth/passability readout bar using `sampleHeightAtNormalized`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run web/tests/waterLavaPlannerModal.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add web/src/components/WaterLavaPlannerModal.ts web/src/custom-ux.css web/tests/waterLavaPlannerModal.test.ts
git commit -m "feat(web): implement Water/Lava Planner modal with interactive tide timeline"
```

---

### Task 6: Main Lobby `MapAndBoxesPanel` Integration & Live Subtle Overlay

**Files:**
- Modify: `web/src/components/MapAndBoxesPanel.ts` (add **Water / Lava** button in `.custom-map-actions`, terrain + heightmap loader with monotonic request sequence, shared `WaterLavaCanvasRenderer` drawn in `drawCanvas` underneath start boxes, overlay hide/show toggle & tide summary caption, `WaterLavaPlannerModal` integration & cleanup in `destroy()` / mode exits)
- Test: `web/tests/customLobby.test.ts`

**Interfaces:**
- Consumes:
  - `fetchMapTerrain`, `getCatalogHeightmapUrl` from `web/src/api.js`
  - `WaterLavaCanvasRenderer`, `extractHeightmapSampleGrid`, `type HeightmapSampleGrid` from `./WaterLavaCanvasRenderer.js`
  - `WaterLavaPlannerModal` from `./WaterLavaPlannerModal.js`
  - `hasActiveWaterLavaOverlay`, `formatWaterLavaBadgeLabel`, `parseWaterLavaDraftFromModOptions`, `resolveLavaTideSchedule`, `simulateLavaTideTimeline`, `evaluateLavaLevelAtTime` from `@within-reason/shared`
- Produces:
  - No breaking changes to `MapAndBoxesPanel` constructor or public methods (`render`, `setMapCatalog`, `destroy`).

- [ ] **Step 1: Write failing tests in `web/tests/customLobby.test.ts`**

Add a `describe('MapAndBoxesPanel Water / Lava Planner integration', ...)` block testing:
- In a standard custom lobby, renders the **Water / Lava** button next to **Browse Maps** for editors AND renders it for non-editors (`canEdit: false`) so all lobby members can inspect.
- Does NOT render the **Water / Lava** button in MOBA or Tower Defense lobbies.
- Displays active badge text on the button when `map_waterlevel: '45'` (`Water +45`) or `map_waterislava: '1'` (`Lava` / `Lava Tides`).
- Clicking **Water / Lava** opens `WaterLavaPlannerModal`; applying changes inside the modal invokes `props.onSetModOptions({ updates })`.
- When water/lava overlay is active, renders the compact `Hide water overlay` / `Show water overlay` toggle button and (for lava tides) a tide summary caption (`Lava Tides: ... · Open Planner to scrub`).
- **Review Focus (rapid map switching race):** start rendering Map A (leaving its `fetchMapTerrain` promise pending), switch to Map B and resolve Map B's terrain (`minHeight: 100, maxHeight: 800`), then resolve Map A's stale promise (`minHeight: -148, maxHeight: 655`) — verify the panel keeps Map B's terrain metadata and ignores Map A's late response.
- Calling `destroy()` closes the planner modal and destroys the shared renderer cleanly.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run web/tests/customLobby.test.ts`
Expected: FAIL (Water/Lava button and modal wiring missing).

- [ ] **Step 3: Wire terrain loading, subtle live overlay, and modal into `web/src/components/MapAndBoxesPanel.ts`**

Key details:
- Track `terrainLoadSeq` and `loadedTerrainMapKey`; increment `terrainLoadSeq` whenever `custom.mapName` changes, and bail on stale `fetchMapTerrain` or `heightmapImage.onload` callbacks.
- In `drawCanvas()` (around lines 1716–1755), when `!this.hideWaterOverlay && hasActiveWaterLavaOverlay(custom.modOptions, this.terrainMeta) && this.terrainMeta?.hasHeightmap && this.heightmapImageReady`, render the static water or initial lava surface (`timeSec: 0`, `overlayOpacity: 0.62`, `unitFilter: 'all'`) via the shared `WaterLavaCanvasRenderer` and draw the resulting canvas into `ctx` at `(vp.offsetX, vp.offsetY, vp.drawW, vp.drawH)` right before the start boxes are drawn. (No animation loop on the main lobby map.)
- Pass `this.props.onSetModOptions` into `WaterLavaPlannerModal`'s `onApply`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run web/tests/customLobby.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add web/src/components/MapAndBoxesPanel.ts web/tests/customLobby.test.ts
git commit -m "feat(web): integrate Water/Lava Planner and live map overlay into standard lobby"
```

---

### Task 7: Player Changelog & Final End-to-End Verification

**Files:**
- Modify: `CHANGELOG.md:1-15` (prepend minute-precision UTC entry in plain English without Markdown formatting inside bullets)

- [ ] **Step 1: Prepend player-facing entry to `CHANGELOG.md`**

Use `date -u '+%Y-%m-%d %H:%M UTC'` for the heading timestamp:
```markdown
## YYYY-MM-DD HH:MM UTC — Water and Lava Map Planner for Standard Lobbies
- Added a Water and Lava Planner in standard custom lobbies to preview submerged terrain, dry land, and unit fordability for bots, tanks, ticks, ships, submarines, and amphibious units before launching.
- Added an interactive lava tide timeline with a time scrubber, playback controls, and automatic support for built-in BAR lava map schedules.
- Added a live water and lava overlay on the main lobby map alongside start boxes, plus warnings for flooded start boxes and disabled map deformation.
```

- [ ] **Step 2: Run full build, typecheck, and Vitest test suite**

Run: `npm run build && npm run typecheck && npm test`
Expected: All builds, typechecks, and Vitest suites (including `web/tests/changelog.test.ts`, `server/tests/waterLavaApi.test.ts`, `server/tests/catalog.test.ts`, `web/tests/waterLavaLogic.test.ts`, `web/tests/waterLavaRenderer.test.ts`, `web/tests/waterLavaPlannerModal.test.ts`, and `web/tests/customLobby.test.ts`) PASS with zero errors.

- [ ] **Step 3: Commit**

```bash
git add CHANGELOG.md
git commit -m "docs: add Water and Lava Planner entry to player changelog"
```
