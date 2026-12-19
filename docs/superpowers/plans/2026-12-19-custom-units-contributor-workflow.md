# Self-Contained Custom Units, Mode Scoping & Contributor Agent Guide Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Enable friends and coding agents to add custom BAR units and buildings via zero-conflict drop-in folders (`mutators/units/<unit_id>/`), enforce per-unit game-mode scoping across server and Web UI, migrate the 4 existing units as live examples, add automated validation + local engine verification + PR CI, and ship an authoritative agent contributor guide.

**Architecture:** `MutatorService` scans `mutators/units/*/unit.json` alongside mode `pack.json` packs (`moba-rift`), auto-collecting BAR VFS assets while ignoring authoring sources (`source/`, `*.md`, `.*`) and merging `language/en/*.json`. Unit metadata gains `modes`, `author`, and `tags`; both `MutatorService` and `ModOptionsPanel` filter selectable units by the room's active `gameMode`. Validation logic lives in `MutatorService.validateAll()` and powers `npm run validate:units`, dynamic Vitest checks, and GitHub Actions PR CI, complemented by an isolated `.test-sandbox/` headless Recoil verifier (`npm run verify:unit -- <id>`).

**Tech Stack:** TypeScript (Node 22 ESM workspaces: `shared`, `server`, `web`), Express + ws, Vite, Vitest, Python 3 (unit asset generator), GitHub Actions, RecoilEngine (`spring-headless` for optional local engine verification).

**Spec:** `docs/superpowers/specs/2026-12-19-custom-units-contributor-workflow-design.md`

## Global Constraints

- Never modify or write to the user's real BAR installation; all Recoil tests/scripts must use `--isolation-dir` inside `.test-sandbox/`.
- No backwards-compatibility shims for `within-reason-test-pack`; retire that pack cleanly and preserve the exact 4 unit IDs (`zzz_test_arc_spire`, `zzz_test_rail_bastion`, `zzz_test_prism_tank`, `zzz_test_sky_striker`) so existing presets stay valid.
- Standalone unit IDs must match folder name and `/^zzz_[a-z0-9_]{1,60}$/` to preserve `0..T` replay catch-up UnitDefID ordering.
- Adjusting `barcu_*` ModOptions must NOT change composed `.sdz` SHA-256 hashes (deterministic ZIP via `buildDeterministicZip`).
- Zero new runtime npm dependencies in `package.json`.
- Strict path traversal, symlink-escape, control-character, and Lua-escaping enforcement on all discovered manifests and assets.

## Review Focus

1. **Symlink escaping a unit folder (`mutators/units/zzz_evil/units/zzz_evil.lua` -> `/etc/passwd`):** `realpathSync` check must reject any symlink resolving outside the unit directory during both discovery/validation and `.sdz` composition.
2. **Option references an undefined builder group (`effect: { kind: "builder_group", group: "missing" }` or `items[].builderGroups: ["missing"]`):** Must produce a validation error (not silently generate a no-op Lua check).
3. **Applying a Server Preset containing a `standard`-only unit inside a `moba` room (or vice versa):** UI filters incompatible IDs before sending (or handles error cleanly) and server `validateUnitIds(ids, gameMode)` always rejects mismatched modes with a clear `400` / WS error.
4. **Cross-unit VFS path collision (two units under `mutators/units/` shipping different files at the same path like `luarules/gadgets/zzz_shared.lua`):** `validateAll()` must compose all standalone units together and fail loudly with the colliding path and unit IDs.
5. **Building `yardmap` mismatch (`kind: "building"` with `footprintx = 3, footprintz = 3` and `yardmap = "oooo"` instead of 9 non-whitespace cells):** `validateAll()` must catch and report the exact expected vs. actual cell count.

---

### Task 1: Shared Protocol Types for Standalone Units, Mode Scoping & Diagnostics

**Files:**
- Modify: `shared/src/types.ts:1-125`

**Interfaces:**
- Consumes: Existing `CustomGameMode`, `CustomUnitCategory`, `BarMutatorUnitOption`, `BarMutatorCatalogEntry` in `shared/src/types.ts`.
- Produces:
  - `export type CustomUnitMode = CustomGameMode | 'internal';`
  - `BarMutatorUnitSummary` extended with `author?: string; modes?: CustomUnitMode[]; tags?: string[];`
  - `export interface MutatorDiagnostic { sourcePath: string; unitId?: string; severity: 'error' | 'warning'; code: string; message: string; }`
  - `export interface MutatorCatalogResponse { units: BarMutatorUnitSummary[]; mutators: BarMutatorCatalogEntry[]; }`

- [ ] **Step 1: Add `CustomUnitMode`, `MutatorDiagnostic`, `MutatorCatalogResponse`, and extend `BarMutatorUnitSummary` in `shared/src/types.ts`**

Add `CustomUnitMode` immediately after `CustomGameMode`, add optional `author?: string`, `modes?: CustomUnitMode[]`, and `tags?: string[]` to `BarMutatorUnitSummary`, and export `MutatorDiagnostic` and `MutatorCatalogResponse`.

- [ ] **Step 2: Build `shared` and run full typecheck**

Run: `npm run typecheck`
Expected: PASS with zero TypeScript errors.

- [ ] **Step 3: Commit**

```bash
git add shared/src/types.ts
git commit -m "feat(shared): add custom unit mode scoping, attribution, and diagnostic types"
```

---

### Task 2: `MutatorService` Standalone Unit Discovery, Auto-Asset Collection, Mode Filtering & Validator

**Files:**
- Create: `server/src/mutators/unitValidator.ts`
- Modify: `server/src/mutators/mutatorService.ts`
- Modify: `server/src/mutators/index.ts`
- Test: `server/tests/mutatorService.test.ts`

**Interfaces:**
- Consumes: `CustomGameMode`, `CustomUnitMode`, `BarMutatorUnitSummary`, `MutatorDiagnostic` from `@within-reason/shared`; `buildDeterministicZip` from `./zipBuilder.js`.
- Produces:
  - `MutatorService.listUnits(gameMode?: CustomGameMode): BarMutatorUnitSummary[]`
  - `MutatorService.validateUnitIds(unitIds: string[], gameMode?: CustomGameMode): string[]`
  - `MutatorService.buildComposedUnitsForGameType(unitIds: string[], baseGameType: string, roomId: string, gameMode?: CustomGameMode): BuiltMutatorArchive`
  - `MutatorService.buildModeArchiveForGameType(modePackId: string, baseGameType: string, roomId: string, extraCustomUnitIds?: string[], gameMode?: CustomGameMode): BuiltMutatorArchive`
  - `MutatorService.getDiscoveryDiagnostics(): MutatorDiagnostic[]`
  - `MutatorService.validateAll(filterUnitIds?: string[]): { ok: boolean; checkedUnits: string[]; diagnostics: MutatorDiagnostic[] }`
  - Exported from `server/src/mutators/index.ts`: `validateStandaloneUnitDir`, `MutatorService`, `buildDeterministicZip`.

- [ ] **Step 1: Write failing tests in `server/tests/mutatorService.test.ts` for standalone unit discovery, mode filtering, symlink safety, and validator diagnostics**

Add a `describe('MutatorService standalone units & validation', ...)` block testing:
1. Discovers `mutators/units/<id>/unit.json` automatically without `pack.json` or `files[]`, excludes `unit.json`, `modinfo.lua`, `README.md`, `.hidden`, and `source/**`, and merges `language/en/*.json` into `language/en/zzz_within_reason_custom_units.json`.
2. Enforces `modes` filtering: default `modes` is `['standard']`; `modes: ['moba']` is excluded from `listUnits('standard')` and rejected by `validateUnitIds(['zzz_moba_only'], 'standard')`, while accepted by `validateUnitIds(['zzz_moba_only'], 'moba')`; `modes: ['internal']` is excluded from both `'standard'` and `'moba'`; `modes: ['standard', 'moba']` is included in both.
3. Preserves `author` and `tags` in `listUnits()` and skips `units/` directory when scanning `pack.json` packs.
4. `validateAll()` catches and reports structured diagnostics (`severity: 'error'` / `'warning'`) for:
   - folder name != `unit.json` `id` or missing `zzz_` prefix
   - option referencing undefined builder group (`builder_group` and `list` `builderGroups`)
   - symlink inside unit directory escaping unit root
   - missing `units/<id>.lua` or mismatched Lua table key
   - `kind: 'building'` with mismatched `yardmap` cell count vs `footprintx * footprintz`, and warning when a building sets `canmove = true` or `movementclass`
   - `.s3o` referencing missing `unittextures/<tex1>` / `unittextures/<tex2>` or invalid magic header
   - missing `zzz_*` `script` or `buildpic` referenced from `units/<id>.lua`
   - cross-unit VFS asset collision when two units ship different contents at the same relative path (e.g. `luarules/gadgets/zzz_shared.lua`).

- [ ] **Step 2: Run the new tests to verify they fail**

Run: `npx vitest run server/tests/mutatorService.test.ts -t "standalone units"`
Expected: FAIL because `listUnits`, `validateAll`, and `units/` discovery do not exist yet.

- [ ] **Step 3: Implement `server/src/mutators/unitValidator.ts`**

Create focused helper module exporting:
- `parseS3oHeader(buf: Buffer): { ok: true; tex1: string; tex2: string; rootOffset: number } | { ok: false; error: string }` (parses 52-byte Spring S3O header: 12-byte magic `"Spring unit\0"`, int32 version, 5 float32s, int32 `rootPieceOffset`, int32 `collisionData`, int32 `tex1Offset`, int32 `tex2Offset`; reads null-terminated ASCII strings at `tex1Offset`/`tex2Offset`).
- `hasValidImageMagic(filePath: string, buf: Buffer): boolean` (checks `.png` `\x89PNG\r\n\x1a\n`, `.dds` `DDS `, `.tga` non-empty >= 18 bytes, `.jpg`/`.jpeg` `FF D8`).
- `inspectUnitDefLua(unitId: string, kind: 'unit' | 'building', luaText: string): { hasMatchingKey: boolean; objectname?: string; script?: string; buildpic?: string; footprintx?: number; footprintz?: number; yardmap?: string; hasCanMoveTrue: boolean; hasMovementClass: boolean }` (extracts Lua fields cleanly ignoring `--` comments).
- `validateStandaloneUnitDir(unitDir: string, dirName: string, parsedUnit: DiscoveredUnit | null, parseErrors: MutatorDiagnostic[]): MutatorDiagnostic[]` (runs folder/ID, symlink-escape via `fs.realpathSync`, builder-group cross-reference, UnitDef Lua, building/unit sanity, asset existence, S3O texture + image magic, and custom gadget naming checks).

- [ ] **Step 4: Implement standalone unit discovery, auto-asset collection, mode filtering, and `validateAll()` in `server/src/mutators/mutatorService.ts` and re-export in `server/src/mutators/index.ts`**

Key details:
- Standalone unit regex: `STANDALONE_UNIT_ID_RE = /^zzz_[a-z0-9_]{1,60}$/`.
- Valid modes set: `VALID_UNIT_MODES = new Set<CustomUnitMode>(['standard', 'moba', 'internal'])`.
- `parseUnitSummary()` parses `author` (safe single-line string, max 64 chars), `modes` (array of valid `CustomUnitMode`), and `tags` (deduped safe strings). Default `modes` when omitted: `['standard']` for standalone units and `kind: 'units'` packs, `['internal']` for `kind: 'mode'` packs.
- Validate builder-group references in `parseUnitOptions`/`validateBuilderRefs`: return a descriptive diagnostic if an option references an undefined group.
- `discoverStandaloneUnits()` scans `<root>/units/*`: for each subdirectory, parses `unit.json` (recording diagnostics on parse/schema failure instead of silently dropping; logs a `console.warn` once per error path when constructed unless silenced via `quietDiagnostics?: boolean`), verifies directory name matches `id`, verifies `STANDALONE_UNIT_ID_RE`, and collects auto-discovered files via `collectUnitFiles(unitDir)` (skipping `unit.json`, `modinfo.lua`, `pack.json`, `*.md` at root, `.*`, `source/**`, and `language/en/*.json`; rejecting any symlink resolving outside `fs.realpathSync(unitDir)`).
- `discoverPacks()` skips the reserved directory name `'units'` so `mutators/units/` is never treated as a malformed pack.
- `buildUnitIndex()` merges standalone units first, then non-mode `pack.json` units (first wins by directory precedence).
- `listUnits(gameMode?: CustomGameMode)` returns cloned `BarMutatorUnitSummary[]` sorted by `id` (or discovery order); when `gameMode` is passed, filters to units whose `modes` include `gameMode`.
- `validateUnitIds(unitIds: string[], gameMode?: CustomGameMode)` checks regex, existence in unit index, and when `gameMode` is passed verifies `(unit.modes ?? ['standard']).includes(gameMode)` (throwing `Custom unit "<id>" is not enabled for game mode "<gameMode>"`).
- `buildComposedUnitsForGameType` and `buildModeArchiveForGameType` accept optional `gameMode?: CustomGameMode` and pass it to `validateUnitIds`.
- `validateAll(filterUnitIds?: string[])` validates all standalone units in `mutatorsDirs` (plus checks duplicate IDs across dirs, tests `.sdz` composition per unit + all units together for cross-unit VFS collisions, and runs `luac -p` if `luac` is on `PATH`).

- [ ] **Step 5: Run Vitest on `server/tests/mutatorService.test.ts`**

Run: `npx vitest run server/tests/mutatorService.test.ts`
Expected: PASS (all existing and new standalone unit tests green).

- [ ] **Step 6: Commit**

```bash
git add server/src/mutators/unitValidator.ts server/src/mutators/mutatorService.ts server/src/mutators/index.ts server/tests/mutatorService.test.ts
git commit -m "feat(mutators): support drop-in mutators/units/<id>/ folders, mode scoping, and diagnostics"
```

---

### Task 3: Migrate the 4 Existing Units to `mutators/units/` & Update Asset Generator and Dynamic Unit Tests

**Files:**
- Delete: `mutators/within-reason-test-pack/` (entire directory)
- Create: `mutators/units/zzz_test_arc_spire/` (`unit.json` + migrated assets, `modes: ["standard", "moba"]`, `author: "Within Reason"`, `tags: ["energy", "pylon", "economy"]`)
- Create: `mutators/units/zzz_test_rail_bastion/` (`unit.json` + migrated assets, `modes: ["standard"]`, `author: "Within Reason"`, `tags: ["turret", "railgun", "defense"]`)
- Create: `mutators/units/zzz_test_prism_tank/` (`unit.json` + migrated assets, `modes: ["standard"]`, `author: "Within Reason"`, `tags: ["tank", "laser", "beam"]`)
- Create: `mutators/units/zzz_test_sky_striker/` (`unit.json` + migrated assets, `modes: ["standard"]`, `author: "Within Reason"`, `tags: ["gunship", "air", "plasma"]`)
- Modify: `scripts/generate-test-mutator.py`
- Modify: `server/tests/mutatorService.test.ts`

**Interfaces:**
- Consumes: `MutatorService.listUnits`, `MutatorService.validateAll`, `MutatorService.buildComposedUnitsForGameType` from Task 2.
- Produces: 4 live standalone example units/buildings under `mutators/units/` and dynamic Vitest coverage over all discovered repo units.

- [ ] **Step 1: Update `scripts/generate-test-mutator.py` to generate each unit directly into `mutators/units/<unit_id>/` with `unit.json`**

Modify `PACK_DIR` -> `UNITS_ROOT = ROOT_DIR / "mutators" / "units"`. For each of the 4 units, write:
- `mutators/units/<id>/unit.json` (with `id`, `name`, `kind`, `category`, `description`, `author: "Within Reason"`, `modes` (`["standard", "moba"]` for `zzz_test_arc_spire`, `["standard"]` for the other 3), `tags`, `builders`, `options` — NO `files[]` array!)
- `units/<id>.lua`, `objects3d/<id>.s3o`, `unittextures/<id>_1.png`, `unittextures/<id>_2.png`, `unitpics/<id>.dds`, `scripts/<id>.lua`
Do NOT write a static `luarules/gadgets/zzz_mutator_buildoptions.lua` or `pack.json` (both are generated dynamically by `MutatorService`).

- [ ] **Step 2: Run `python3 scripts/generate-test-mutator.py` and delete `mutators/within-reason-test-pack/`**

Run: `python3 scripts/generate-test-mutator.py && rm -rf mutators/within-reason-test-pack`
Expected: 4 folders created under `mutators/units/zzz_test_*` with all assets and `unit.json`; `mutators/within-reason-test-pack` removed.

- [ ] **Step 3: Update `server/tests/mutatorService.test.ts` to test migrated units and dynamically validate ALL units in `mutators/units/`**

Replace the hardcoded `within-reason-test-pack` test with:
1. A dynamic test that runs `svc.validateAll()` against the real repo `mutators/` directory and asserts `result.ok === true`, zero error diagnostics, `checkedUnits.length >= 4`, and that every unit in `svc.listUnits()` composes cleanly into a valid ZIP.
2. Specific assertions on the 4 example units (`zzz_test_arc_spire`, `zzz_test_rail_bastion`, `zzz_test_prism_tank`, `zzz_test_sky_striker`) verifying `listUnits('standard')` includes all 4, `listUnits('moba')` includes `zzz_test_arc_spire` and excludes `zzz_test_prism_tank`, and `buildComposedUnitsForGameType(['zzz_test_prism_tank'], ...)` excludes the other 3 units and emits the expected wrapped Lua, buildoptions gadget, and language JSON.

- [ ] **Step 4: Run Vitest on `server/tests/mutatorService.test.ts`**

Run: `npx vitest run server/tests/mutatorService.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add mutators/ scripts/generate-test-mutator.py server/tests/mutatorService.test.ts
git commit -m "refactor(mutators): migrate 4 example units to mutators/units/<id>/ and retire within-reason-test-pack"
```

---

### Task 4: Server API Mode Enforcement & Clean Custom Units Endpoint

**Files:**
- Modify: `server/src/index.ts:764-860,1090-1325,2130-2350,2635-2685`
- Modify: `server/tests/customRoomApi.test.ts`
- Modify: `server/tests/mobaE2e.test.ts`

**Interfaces:**
- Consumes: `MutatorService.listUnits(gameMode?)`, `MutatorService.buildComposedUnitsForGameType(..., gameMode)`, `MutatorService.buildModeArchiveForGameType(..., gameMode)` from Task 2; `MutatorCatalogResponse` from Task 1.
- Produces:
  - `GET /api/catalog/mutators` -> `{ units: BarMutatorUnitSummary[], mutators: BarMutatorCatalogEntry[] }` (optional `?mode=standard|moba` query param filters `units`).
  - `GET /api/catalog/custom-units` -> `{ units: BarMutatorUnitSummary[] }` (optional `?mode=standard|moba`).
  - Mode-validated `enabledCustomUnits` on `POST /api/rooms/custom` and WS `update_custom_config`.

- [ ] **Step 1: Update `server/tests/customRoomApi.test.ts` and `server/tests/mobaE2e.test.ts` with failing tests for the new catalog shape and mode enforcement**

1. In `server/tests/customRoomApi.test.ts`:
   - Replace references to `within-reason-test-pack` with `enabledCustomUnits` (`['zzz_test_arc_spire', 'zzz_test_prism_tank']`) and assertions against `GET /api/catalog/mutators` (`body.units`) and `GET /api/catalog/custom-units?mode=standard` / `?mode=moba`.
   - Add a test verifying that enabling a `standard`-only unit (`zzz_test_prism_tank`) in a `moba` room is rejected with HTTP `400` / WS `INVALID_MUTATOR` error, while enabling a `["standard", "moba"]` unit (`zzz_test_arc_spire`) in a `moba` room succeeds.
2. In `server/tests/mobaE2e.test.ts`:
   - Verify existing `zzz_test_arc_spire` composed archive test passes with `gameMode: 'moba'` and add check that `zzz_test_prism_tank` is rejected for `'moba'`.

- [ ] **Step 2: Run `customRoomApi.test.ts` to verify failure before server updates**

Run: `npx vitest run server/tests/customRoomApi.test.ts`
Expected: FAIL on missing `/api/catalog/custom-units`, missing `body.units`, and missing mode rejection.

- [ ] **Step 3: Update `server/src/index.ts`**

1. Add helper `parseOptionalGameModeQuery(raw: unknown): CustomGameMode | undefined` (accepts `'standard'` | `'moba'`, rejects invalid non-empty values with `400`).
2. Update `GET /api/catalog/mutators` to return `{ units: mutatorService.listUnits(mode), mutators: mutatorService.listCatalog() }`.
3. Add `GET /api/catalog/custom-units` (same `requireAnyAuthenticatedAccess` guard) returning `{ units: mutatorService.listUnits(mode) }`.
4. Pass `gameMode` (`'moba'` for MOBA rooms, `'standard'` for standard rooms) to `mutatorService.buildModeArchiveForGameType(...)` and `mutatorService.buildComposedUnitsForGameType(...)` in `POST /api/rooms/custom`, WS `update_custom_config`, `/api/rooms/:id/mutators/:mutatorFile`, and `start_match`.

- [ ] **Step 4: Run server tests**

Run: `npm run build && npx vitest run server/tests/customRoomApi.test.ts server/tests/mutatorService.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add server/src/index.ts server/tests/customRoomApi.test.ts server/tests/mobaE2e.test.ts
git commit -m "feat(server): expose mode-filtered custom units catalog and enforce unit game modes"
```

---

### Task 5: Custom Units Manager UI Mode Filtering, Author Attribution & Tag Search

**Files:**
- Modify: `web/src/api.ts:390-398`
- Modify: `web/src/customLobbyLogic.ts:133-145`
- Modify: `web/src/main.ts:632-652`
- Modify: `web/src/components/ModOptionsPanel.ts:141-225,713-748,960-985,1173-1210,1328-1450,1557-1779`
- Modify: `web/src/custom-ux.css`
- Test: `web/tests/customLobby.test.ts`

**Interfaces:**
- Consumes: `MutatorCatalogResponse`, `BarMutatorUnitSummary` (`author`, `modes`, `tags`), `CustomGameMode` from `@within-reason/shared`.
- Produces:
  - `filterCustomUnitsForMode(units: BarMutatorUnitSummary[], gameMode?: CustomGameMode): BarMutatorUnitSummary[]` in `web/src/customLobbyLogic.ts`.
  - `ModOptionsPanel.setCustomUnitsCatalog(units: BarMutatorUnitSummary[]): void` (while keeping `setMutatorCatalog` feeding `units` cleanly for any callers).

- [ ] **Step 1: Write failing tests in `web/tests/customLobby.test.ts`**

1. Test `filterCustomUnitsForMode(units, 'standard')` includes `modes: undefined` (default `standard`) and `modes: ['standard', 'moba']`, and excludes `modes: ['moba']` and `modes: ['internal']`.
2. Test `filterCustomUnitsForMode(units, 'moba')` includes `modes: ['moba']` and `modes: ['standard', 'moba']`, and excludes `modes: ['standard']` and `modes: ['internal']`.
3. Test `ModOptionsPanel` Custom Units Modal:
   - In a `standard` room, MOBA-only units are hidden; in a `moba` room, `standard`-only units are hidden and `moba`-compatible units appear.
   - Unit card renders `author` attribution (`by <author>`) when provided.
   - Modal search matches against `author` and `tags` as well as `name`, `description`, `kind`, and `category`.
   - Applying a Server Preset in a `moba` room filters out `enabledCustomUnits` IDs that aren't allowed in `moba` before calling `onUpdateCustomConfig`.

- [ ] **Step 2: Run web tests to verify failure**

Run: `npx vitest run web/tests/customLobby.test.ts`
Expected: FAIL on missing `filterCustomUnitsForMode` and modal assertions.

- [ ] **Step 3: Implement UI mode filtering, author display, tag search, and preset filtering**

1. In `web/src/customLobbyLogic.ts`: export `filterCustomUnitsForMode(units: BarMutatorUnitSummary[], gameMode: CustomGameMode = 'standard'): BarMutatorUnitSummary[]` checking `(u.modes ?? ['standard']).includes(gameMode)`.
2. In `web/src/api.ts`: update `fetchMutatorCatalog()` return type to `Promise<MutatorCatalogResponse>` (using `MutatorCatalogResponse` from `@within-reason/shared`).
3. In `web/src/main.ts`: store `customUnitsCatalog: BarMutatorUnitSummary[]` from `res.units` (falling back to flattening `filterUnitMutatorPacks(res.mutators)` if empty) and pass it to `this.modOptionsPanel?.setCustomUnitsCatalog(...)`.
4. In `web/src/components/ModOptionsPanel.ts`:
   - Add `setCustomUnitsCatalog(units: BarMutatorUnitSummary[])` (and keep `setMutatorCatalog` populating units from packs if `setCustomUnitsCatalog` wasn't called directly).
   - Update `getAllCustomUnits(gameMode?: CustomGameMode)` to use `filterCustomUnitsForMode(..., gameMode ?? this.latestState?.customLobby?.gameMode ?? 'standard')`.
   - Include `unit.author` and `(unit.tags ?? []).join(' ')` in modal search matching.
   - Render compact `by <author>` meta element on unit card when `unit.author` is set (and style `.cu-unit-author` in `web/src/custom-ux.css`).
   - When applying a Server Preset in `buildPresetsToolbar`, filter `selectedPreset.enabledCustomUnits` to IDs allowed for the current room's `gameMode` (when catalog is loaded).
5. Update any remaining `within-reason-test-pack` mock data in `web/tests/customLobby.test.ts`.

- [ ] **Step 4: Run web tests & full typecheck/build**

Run: `npm run build && npx vitest run web/tests/customLobby.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add web/src/api.ts web/src/customLobbyLogic.ts web/src/main.ts web/src/components/ModOptionsPanel.ts web/src/custom-ux.css web/tests/customLobby.test.ts
git commit -m "feat(web): filter Custom Units Manager by lobby mode and display unit author/tags"
```

---

### Task 6: Validation CLI (`npm run validate:units`), Local Engine Smoke Test (`npm run verify:unit`) & PR CI Workflow

**Files:**
- Create: `server/src/mutators/cliValidate.ts`
- Create: `scripts/validate-custom-units.mjs`
- Create: `server/src/mutators/cliVerifyEngine.ts`
- Create: `scripts/verify-unit-engine.mjs`
- Create: `.github/workflows/ci.yml`
- Modify: `package.json`
- Test: `server/tests/mutatorService.test.ts` (CLI exit code smoke test)

**Interfaces:**
- Consumes: `MutatorService.validateAll`, `MutatorService.buildComposedUnitsForGameType`, `MatchRunner` helpers (`resolveDefaultBarDataDir`, `resolveEngineDir`, `findRepoRoot`), `ModOptionsCatalogService` from `server/src/`.
- Produces:
  - `npm run validate:units [-- <unit_id> ...]` (zero BAR install required; exits 0 on pass, 1 on any error; prints structured summary + errors/warnings).
  - `npm run verify:unit -- <unit_id>` (runs isolated `spring-headless` smoke test inside `.test-sandbox/` when local BAR is installed; verifies `UnitDefNames[id]`, `GG.DynamicBuildOptions`, spawning, `barcu_*` option override, and zero unit errors in `infolog.txt`; exits 0 with clear skip note or `--require-engine` to fail if BAR isn't installed).
  - `.github/workflows/ci.yml` running `npm ci`, `npm run build`, `npm run validate:units`, and `npm test` on PRs and pushes to `main`/`master`.

- [ ] **Step 1: Add CLI test in `server/tests/mutatorService.test.ts` verifying `scripts/validate-custom-units.mjs` succeeds on valid repo units and fails on an invalid temp unit dir**

Write a test invoking `node scripts/validate-custom-units.mjs` (via `execFileSync` with `BAR_MUTATORS_DIR` pointing at valid and invalid temp fixtures) asserting exit code `0` on valid units and non-zero with diagnostic output on invalid units.

- [ ] **Step 2: Run the CLI test to verify it fails**

Run: `npx vitest run server/tests/mutatorService.test.ts -t "validate-custom-units"`
Expected: FAIL because script does not exist yet.

- [ ] **Step 3: Implement `cliValidate.ts`, `scripts/validate-custom-units.mjs`, `cliVerifyEngine.ts`, `scripts/verify-unit-engine.mjs`, `package.json` scripts, and `.github/workflows/ci.yml`**

1. `server/src/mutators/cliValidate.ts`: exports `runValidateCustomUnitsCli(argv: string[]): number`. Instantiates `MutatorService`, runs `validateAll(filterIds)`, prints a clean per-unit table (`id`, `kind`, `category`, `modes`, `status`) plus all errors/warnings, and returns `0` or `1`.
2. `scripts/validate-custom-units.mjs`: thin ESM wrapper importing `../server/dist/src/mutators/cliValidate.js` (checking build exists or instructing `npm run build`), calling `process.exit(runValidateCustomUnitsCli(process.argv.slice(2)))`.
3. `server/src/mutators/cliVerifyEngine.ts`: exports `runVerifyUnitEngineCli(argv: string[]): Promise<number>`.
   - Parses `<unit_id>` and optional `--require-engine` flag.
   - Runs `validateAll([unitId])` first.
   - Checks local BAR data dir (`resolveDefaultBarDataDir()`) and `spring-headless` (`resolveEngineDir()`). If absent and `--require-engine` is not set, prints clear notice explaining local BAR is needed for live engine verification and exits `0` (exits `1` with `--require-engine`).
   - Otherwise, creates an isolated run dir under `<repo>/.test-sandbox/verify-unit-<id>-<ts>/`, builds the composed `.sdz` for `[unitId]`, adds a temporary verification gadget `luarules/gadgets/zzz_verify_unit_smoke.lua` into a test `.sdz` overlay (never modifying the repo unit folder or user BAR dir!), launches `spring-headless` with `--isolation-dir`, checks `infolog.txt` for markers (`VERIFY_UNITDEF_OK`, `VERIFY_BUILDOPTS_OK`, `VERIFY_SPAWN_OK`) and zero Lua/model/texture errors, cleans up `.test-sandbox/` run dir, and prints a clear pass/fail report.
4. `scripts/verify-unit-engine.mjs`: thin ESM wrapper invoking `runVerifyUnitEngineCli`.
5. `package.json`: add `"validate:units": "npm run build && node scripts/validate-custom-units.mjs"` (or `"validate:units": "tsc -b shared server && node scripts/validate-custom-units.mjs"` for speed!) and `"verify:unit": "tsc -b shared server && node scripts/verify-unit-engine.mjs"`.
6. `.github/workflows/ci.yml`: runs on `pull_request` and `push` to `main`/`master`; checks out repo, sets up Node 22 with npm cache, runs `npm ci`, `npm run build`, `npm run validate:units`, and `npm test`.

- [ ] **Step 4: Run `npm run validate:units`, Vitest CLI test, and live `npm run verify:unit -- zzz_test_arc_spire`**

Run: `npm run validate:units && npx vitest run server/tests/mutatorService.test.ts -t "validate-custom-units"`
Expected: PASS (4 units validated, 0 errors, CLI test green).
If local BAR is installed, also run: `npm run verify:unit -- zzz_test_arc_spire` and `npm run verify:unit -- zzz_test_prism_tank`
Expected: PASS (`VERIFY_UNITDEF_OK`, `VERIFY_BUILDOPTS_OK`, `VERIFY_SPAWN_OK`, zero errors).

- [ ] **Step 5: Commit**

```bash
git add server/src/mutators/cliValidate.ts server/src/mutators/cliVerifyEngine.ts scripts/validate-custom-units.mjs scripts/verify-unit-engine.mjs package.json .github/workflows/ci.yml server/tests/mutatorService.test.ts
git commit -m "feat(mutators): add validate:units CLI, isolated verify:unit engine smoke test, and PR CI"
```

---

### Task 7: Author Agent Guide (`AGENTS.md`, `docs/CUSTOM_UNIT_AGENT_GUIDE.md`), Refresh Existing Docs & Final Verification

**Files:**
- Create: `AGENTS.md`
- Create: `docs/CUSTOM_UNIT_AGENT_GUIDE.md`
- Modify: `README.md`
- Modify: `docs/CUSTOM_UNITS_NOTES.md`
- Modify: `docs/CUSTOM_UNIT_GRANULAR_OPTIONS.md`
- Modify: `docs/DEV_NOTEBOOK.md`
- Modify: `HANDOFF.md`

**Interfaces:**
- Consumes: All finalized folder layouts, `unit.json` schema, `modes` semantics, CLI commands (`npm run validate:units`, `npm run verify:unit`), and 4 live examples from Tasks 1–6.
- Produces: Complete contributor & coding-agent documentation aligned 100% with the implemented system.

- [ ] **Step 1: Write concise root `AGENTS.md`**

Include:
- Repo overview & build/test commands (`npm run build`, `npm test`, `npm run validate:units`, `npm run verify:unit -- <id>`).
- Standing safety rule (never modify user's BAR installation; isolate engine runs in `.test-sandbox/`).
- Clear pointer: *"Adding or updating a custom unit or building? Read `docs/CUSTOM_UNIT_AGENT_GUIDE.md` first — MRs should only add a single folder under `mutators/units/<unit_id>/` and modify zero existing files."*

- [ ] **Step 2: Write comprehensive `docs/CUSTOM_UNIT_AGENT_GUIDE.md`**

Cover every section from the approved spec:
1. **Quick Start & Zero-Conflict MR Contract** (1 folder under `mutators/units/zzz_<name>/`, 0 edits to shared files, `source/` & `README.md` ignored during packaging).
2. **Live Examples in This Repo** (table pointing to all 4 migrated examples: `zzz_test_arc_spire`, `zzz_test_rail_bastion`, `zzz_test_prism_tank`, `zzz_test_sky_striker`).
3. **`unit.json` Complete Schema Reference** (every field, `kind`, all 7 `category` values, `modes` semantics `standard`/`moba`/`internal` and how to exclude special-purpose units from standard lobbies, `author`, `tags`, `builders`, all 5 `options` effect kinds and how `barcu_<unitId>_<key>` ModOptions work).
4. **BAR Builder UnitDef ID Quick Reference** (Armada, Cortex, Legion Commanders, T1/T2 Constructors, Naval/Hover Constructors, Bot Labs, Vehicle Plants, Air Plants, Shipyards, Hover Platforms, Seaplanes, Experimental Gantries).
5. **Authoring Mobile Units (`units/<id>.lua` & `scripts/<id>.lua`)** (UnitDef structure, `customparams.unitgroup` & `techlevel`, weaponDefs/weapons matching, LUS piece matching, replay-sync `zzz_` & RNG rules, optional custom `luarules/gadgets/zzz_<id>_*.lua`).
6. **Authoring Buildings (Economy, Defense, Utility & Custom Factories)** (`kind: "building"`, `yardmap` cell count = `footprintx * footprintz`, `maxslope`/`maxwaterdepth`/`minwaterdepth` for land vs. naval buildings, constructor `builders`, custom factory `builder = true`, `workertime`, `buildoptions`, `yardmap` `c`/`y` cells, LUS `QueryBuildInfo`/`QueryNanoPiece`).
7. **3D Models, Textures & Build Icons** (Path A: Blender Assimp `.dae`/`.gltf` + `.dae.lua`; Path B: procedural `.s3o` via `scripts/generate-test-mutator.py` / `scripts/moba_assets/s3o_lib.py`; `tex1` diffuse + teamcolor alpha & `tex2` glow/reflectivity; `unitpics/<id>.dds`).
8. **How the Custom Units Manager Works** (mode filtering, category tabs, search by name/desc/author/tags, options drawer, `.sdz` deterministic caching, Server Presets).
9. **Mandatory Verification Checklist for Agents & Contributors** (`npm run validate:units -- <id>`, `npm run build && npm test`, local Web Lobby UI check, optional `npm run verify:unit -- <id>`, `git status` clean-MR check).

- [ ] **Step 3: Update `README.md`, `docs/CUSTOM_UNITS_NOTES.md`, `docs/CUSTOM_UNIT_GRANULAR_OPTIONS.md`, `docs/DEV_NOTEBOOK.md`, and `HANDOFF.md`**

Link `docs/CUSTOM_UNIT_AGENT_GUIDE.md` prominently in `README.md` (Docs table + quick contributor callout), update outdated `within-reason-test-pack` / `pack.json` notes in `CUSTOM_UNITS_NOTES.md` and `CUSTOM_UNIT_GRANULAR_OPTIONS.md`, append a timestamped entry to `docs/DEV_NOTEBOOK.md`, and update `Current State` in `HANDOFF.md`.

- [ ] **Step 4: Run full end-to-end verification**

Run: `npm run build && npm run validate:units && npm test`
Expected: PASS across all workspaces (`shared`, `server`, `web`), zero validation errors, zero test regressions.

- [ ] **Step 5: Commit**

```bash
git add AGENTS.md docs/CUSTOM_UNIT_AGENT_GUIDE.md README.md docs/CUSTOM_UNITS_NOTES.md docs/CUSTOM_UNIT_GRANULAR_OPTIONS.md docs/DEV_NOTEBOOK.md HANDOFF.md
git commit -m "docs: add custom unit contributor agent guide and refresh mutator docs"
```
