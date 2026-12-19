# Design: Self-Contained Custom Units, Mode Scoping & Contributor Agent Guide

**Date:** 2026-12-19
**Status:** Approved
**Scope:** Project (touches `shared/`, `server/`, `web/`, `mutators/`, `scripts/`, CI, and repo documentation)

---

## 1. Intent & Why

The repo owner wants to invite friends—and their AI coding agents—to submit merge requests that add new custom Beyond All Reason (BAR) units and buildings to Within Reason.

Today, adding a custom unit creates unnecessary friction and merge conflicts:
- `MutatorService` only discovers pack manifests (`mutators/<pack>/pack.json`), which require pack boilerplate (`shortName`, `version`, `mutator`) and a manually maintained `files[]` array per unit, and silently skips invalid manifests with no diagnostics.
- Adding a unit to `mutators/within-reason-test-pack/` requires editing shared files (`pack.json`, `language/en/zzz_within_reason_test_pack.json`, `scripts/generate-test-mutator.py`, and hardcoded 4-unit assertions in `server/tests/mutatorService.test.ts`), guaranteeing merge conflicts across concurrent MRs.
- Units lack mode/purpose metadata: `moba-rift` units are only excluded from standard lobbies at the pack level (`kind: "mode"`), and individual custom units cannot declare which game modes they belong in (e.g., standard RTS vs. MOBA vs. mode-internal).

**Success looks like:**
1. A friend (or their coding agent) opens an MR that **only adds one self-contained folder** under `mutators/units/<unit_id>/`—touching zero existing files.
2. The unit or building automatically appears in the Custom Units Manager in the exact lobbies/modes where it belongs (and is excluded from lobbies where it does not), with working per-unit options, build-menu registration, and `.sdz` packaging.
3. Contributors and agents have a clear, authoritative guide plus automated validation (`npm run validate:units`, `npm test`, PR CI, and an optional local headless-Recoil smoke test) to verify their unit before opening an MR.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- **Drop-in per-unit folders:** Support `mutators/units/<unit_id>/unit.json` with automatic BAR VFS asset discovery (no manual `files[]` list, no `pack.json` wrapper).
- **Clean break (no backwards-compatibility shims):** We are in active development and explicitly do not maintain backwards compatibility for `within-reason-test-pack` or legacy pack-ID aliases.
- **Live examples via migration:** Migrate the 4 existing test units (`zzz_test_arc_spire`, `zzz_test_rail_bastion`, `zzz_test_prism_tank`, `zzz_test_sky_striker`) into `mutators/units/<unit_id>/` and remove `mutators/within-reason-test-pack/`.
- **Mode & purpose scoping:** Add unit-level `modes` metadata (plus optional `author` and `tags`) so units/buildings declare where they may be offered (`standard`, `moba`, `internal`), enforced in both the Custom Units Manager UI and server validation.
- **Actionable validation & testing:** Surface manifest/asset errors loudly, provide `npm run validate:units` (zero BAR install required), make Vitest dynamically validate all discovered units, add a PR CI check, and provide an optional local headless-Recoil engine verification script (`npm run verify:unit -- <unit_id>`).
- **Agent-ready documentation:** Provide a concise root `AGENTS.md` and a thorough `docs/CUSTOM_UNIT_AGENT_GUIDE.md` covering authoring, BAR/Recoil gotchas, Custom Units Manager integration, and verification steps.

### Non-Goals
- Rewriting or reorganizing `mutators/moba-rift/` into `mutators/units/` — full game modes remain `mutators/<mode>/pack.json` with `kind: "mode"`.
- Building an in-browser 3D model editor or uploading custom units dynamically through the Web UI (units are contributed via Git MRs).
- Supporting non-`zzz_` unit IDs for standalone custom units (the `zzz_` prefix is mandatory to preserve `0..T` replay catch-up UnitDefID ordering).
- Bundling BAR or RecoilEngine inside GitHub Actions runners (PR CI validates manifests, assets, S3O headers, Lua generation, and `.sdz` archives without needing BAR installed; headless engine verification runs locally when BAR is present).

### Anti-Goals (Failure Conditions)
- Any workflow that requires contributors to edit a shared registry file (`pack.json`, test file, or TypeScript source) just to add a unit.
- Silent manifest skipping with no error message when a contributor makes a schema mistake.
- MOBA-specific or internal-purpose units leaking into standard RTS lobbies.
- Any verification tool touching or writing to the user's real BAR installation (`--isolation-dir` inside `.test-sandbox/` only).

---

## 3. Constraints

- **Read-only BAR installation:** All local verification/testing must strictly isolate Recoil state under `.test-sandbox/` and never write to the user's BAR data directory.
- **Deterministic `.sdz` builds & stable hashes:** Adjusting per-unit `barcu_*` ModOptions must NOT change the `.sdz` SHA-256; asset zipping remains lexicographically sorted with fixed timestamps (`buildDeterministicZip`).
- **Docker packaging:** `Dockerfile` already executes `COPY mutators ./mutators`, so placing standalone units under `mutators/units/` ensures zero Docker deployment regressions.
- **Existing presets / unit IDs:** Migrating the 4 `zzz_test_*` units preserves their exact unit IDs (`zzz_test_arc_spire`, `zzz_test_rail_bastion`, `zzz_test_prism_tank`, `zzz_test_sky_striker`) so references in presets and MOBA E2E tests stay intact.
- **Security:** Strict regex validation on unit IDs, option keys, builder IDs, relative asset paths (no `..`, no symlinks escaping the unit folder, no control characters or Lua injection).

---

## 4. Approaches Considered

| Approach | Summary | Trade-offs | Decision |
| :--- | :--- | :--- | :--- |
| **1. Self-contained per-unit folders (`mutators/units/<id>/`) with BAR VFS layout + mode scoping** | One folder per unit containing `unit.json` + standard BAR VFS subdirs (`units/`, `objects3d/`, `unittextures/`, `unitpics/`, `scripts/`, optional `sounds/`, `luarules/`, `luaui/`). Auto-discovered and auto-zipped; `pack.json` retained for full modes (`moba-rift`). | Drops legacy `within-reason-test-pack` pack ID (explicitly approved); adds a unit-folder scanner alongside `pack.json` in `MutatorService`. | **Selected** |
| **2. Flat per-unit folders with server VFS path remapping** | Contributors drop flat files (`unit.lua`, `model.s3o`, etc.) into `mutators/units/<id>/` and the server maps them into BAR VFS paths when zipping. | Breaks down for complex units (multiple textures, Assimp `.dae.lua`, custom gadgets, sounds) and obscures paths in Recoil error logs. | Rejected |
| **3. Pack-only layout (`mutators/<friend-pack>/pack.json`)** | Each friend submits a new pack folder with `pack.json` and explicit `files[]`. | Forces unnecessary pack boilerplate (`shortName`, `version`, `mutator`, `files[]`) for a pack abstraction the Custom Units Manager UI doesn't even display. | Rejected |

**Why Approach 1 won:** It gives contributors a genuine "add one folder, touch zero existing files" MR experience, stays 1:1 with BAR's real VFS so complex units (custom Lua gadgets, sounds, Assimp `.dae`/`.gltf` or `.s3o`) work without magic remapping, and naturally supports per-unit mode scoping and automated validation.

---

## 5. Architecture & Design Decisions

### 5.1 Folder Layout (`mutators/`)

```text
mutators/
├── moba-rift/                           # Full game mode pack (pack.json with kind: "mode")
│   └── ...
└── units/                               # Drop-in standalone custom units & buildings
    ├── zzz_test_arc_spire/
    │   ├── unit.json                    # Unit manifest (required)
    │   ├── units/
    │   │   └── zzz_test_arc_spire.lua   # BAR UnitDef (required)
    │   ├── objects3d/
    │   │   └── zzz_test_arc_spire.s3o   # 3D model (.s3o or Assimp .dae/.gltf/.obj + .dae.lua)
    │   ├── unittextures/
    │   │   ├── zzz_test_arc_spire_1.png # Tex1 (diffuse + teamcolor alpha)
    │   │   └── zzz_test_arc_spire_2.png # Tex2 (glow/reflectivity)
    │   ├── unitpics/
    │   │   └── zzz_test_arc_spire.dds   # Build icon (.dds or .png)
    │   ├── scripts/
    │   │   └── zzz_test_arc_spire.lua   # LUS animation script
    │   ├── sounds/                      # Optional custom SFX
    │   ├── luarules/gadgets/            # Optional unit-specific synced/unsynced gadget (zzz_<id>_*.lua)
    │   ├── luaui/widgets/               # Optional unit-specific widget
    │   ├── language/en/                 # Optional translation overrides (merged automatically)
    │   └── source/                      # Optional non-packaged authoring sources (.blend, .py, docs) — ignored when zipping
    ├── zzz_test_rail_bastion/
    ├── zzz_test_prism_tank/
    └── zzz_test_sky_striker/
```

**Auto-asset collection rules for `mutators/units/<unit_id>/`:**
- When zipping a standalone unit, `MutatorService` recursively walks `mutators/units/<unit_id>/` and includes every regular file at its relative VFS path **except**:
  - `unit.json`, `modinfo.lua`, `pack.json`
  - Any dot-file or dot-directory (`.*`)
  - Any Markdown file at the unit root (`*.md`, e.g., `README.md`)
  - Anything inside `source/` (contributor authoring files like `.blend` or generator `.py` scripts)
  - `language/en/*.json` (parsed and merged into the generated `language/en/zzz_within_reason_custom_units.json` instead of copied raw, preventing file collisions when multiple units are composed)
- Symlinks escaping the unit directory are rejected.
- `files[]` is **not required** in `unit.json` (eliminating the main source of manual drift).

### 5.2 Unit Manifest Schema (`unit.json`) & Mode Scoping

Shared TypeScript contract updates in `shared/src/types.ts`:

```ts
export type CustomUnitMode = CustomGameMode | 'internal';
// Currently: 'standard' | 'moba' | 'internal'

export interface BarMutatorUnitSummary {
  id: string;                            // Must match folder name & /^zzz_[a-z0-9_]{1,60}$/ for standalone units
  name: string;                          // Human-readable display name
  kind: 'unit' | 'building';
  category?: CustomUnitCategory;         // economy | defense | ground | air | naval | experimental | utility
  description: string;
  author?: string;                       // Optional contributor credit shown in UI & searchable
  modes?: CustomUnitMode[];              // Defaults: ['standard'] for standalone units; ['internal'] for kind:'mode' pack units
  tags?: string[];                       // Optional searchable labels (e.g. ['t2', 'laser', 'experimental'])
  builders?: Record<string, string[]>;   // Named builder groups -> BAR unitDef names
  options?: BarMutatorUnitOption[];      // Granular barcu_<unitId>_<key> ModOptions
}
```

**Mode-filtering semantics:**
1. **Standalone units (`mutators/units/<id>/unit.json`):**
   - If `modes` is omitted, it defaults to `['standard']`.
   - If `modes` is `['standard', 'moba']`, the unit is offered in both Standard custom lobbies and MOBA lobbies (as an Extra Custom Unit).
   - If `modes` is `['moba']`, the unit is excluded from Standard lobbies and offered only in MOBA lobbies.
   - If `modes` is `['internal']` (or empty `[]`), the unit is never offered in lobby pickers (useful for helper/spawned units or WIP units kept out of lobbies).
2. **Mode packs (`mutators/<mode>/pack.json` with `kind: "mode"`, e.g. `moba-rift`):**
   - Units inside a `kind: "mode"` pack remain non-selectable as standalone custom units (their `modes` default to `['internal']`, or whatever the pack declares, and `buildUnitIndex()` continues to exclude `kind: "mode"` packs). Thus MOBA structures, minions, jungle camps, and champions are never offered in Standard lobbies or duplicated in MOBA's Extra Custom Units modal.
3. **Enforcement in both layers:**
   - **Web UI (`ModOptionsPanel`):** Determines the room's active mode (`custom.gameMode ?? 'standard'`) and only displays units whose `modes` include that mode. Also displays optional `author` attribution on unit cards and includes `author` and `tags` in the modal search box.
   - **Server (`MutatorService` + `server/src/index.ts`):**
     - `MutatorService.listUnits(gameMode?: CustomGameMode)` returns standalone/selectable units, optionally filtered by `gameMode`.
     - `MutatorService.validateUnitIds(unitIds, gameMode?: CustomGameMode)` rejects unknown IDs AND rejects units whose `modes` do not include `gameMode` with a descriptive error (e.g., `Custom unit "zzz_moba_turret" is not enabled for game mode "standard"`).
     - `GET /api/catalog/mutators` returns `{ units: BarMutatorUnitSummary[], mutators: BarMutatorCatalogEntry[] }` (accepting optional `?mode=standard|moba` to filter `units`), and `GET /api/catalog/custom-units` exposes `{ units: BarMutatorUnitSummary[] }` cleanly as well.
     - On `POST /api/rooms/custom` and WS `update_custom_config`, `enabledCustomUnits` is validated against the room's `gameMode`. When applying a Server Preset that includes units incompatible with the current mode, incompatible IDs are either rejected cleanly or filtered on the client before sending (builder's call; server always enforces).

### 5.3 Discovery, Diagnostics & `MutatorService` Cleanup

- **Discovery order in `MutatorService`:**
  1. For each root in `mutatorsDirs`:
     - Scan `<root>/units/*/unit.json` for standalone custom units.
     - Scan `<root>/*/pack.json` (skipping the reserved `units/` directory) for mode packs (such as `moba-rift`) and any remaining pack-format directories (used by synthetic unit tests or future themed packs).
  2. First directory wins on duplicate IDs (preserving `BAR_MUTATORS_DIR` override precedence).
  3. **No silent failures:** Parse errors during discovery are recorded in a diagnostics list (`MutatorDiagnostic { sourcePath, unitId?, severity: 'error' | 'warning', code, message }`) and logged once via `console.warn` on startup / exposed via `mutatorService.validateAll()`.
- **Clean removal of `within-reason-test-pack`:**
  - Migrate the 4 units into `mutators/units/zzz_test_arc_spire/`, `zzz_test_rail_bastion/`, `zzz_test_prism_tank/`, and `zzz_test_sky_striker/`.
  - Set `modes: ["standard", "moba"]` on `zzz_test_arc_spire` (or keep `["standard"]` and update `mobaE2e.test.ts` — see below: setting `modes: ["standard", "moba"]` on at least `zzz_test_arc_spire` or testing explicit mode compatibility in `mobaE2e.test.ts` makes the existing MOBA + extra custom unit E2E test work naturally AND demonstrates multi-mode tagging!).
  - Delete `mutators/within-reason-test-pack/`.
  - Update `scripts/generate-test-mutator.py` so running it regenerates the 4 example folders under `mutators/units/` (emitting `unit.json` per folder, no `pack.json`).
  - Update `server/tests/mutatorService.test.ts`, `server/tests/customRoomApi.test.ts`, and `web/tests/customLobby.test.ts` to use the new standalone unit catalog and dynamically test every unit discovered in `mutators/units/`.

### 5.4 Validation CLI, Headless Engine Smoke Test & PR CI

1. **`npm run validate:units` (`scripts/validate-custom-units.ts` or `.mjs` runnable via `tsx`/compiled `server`):**
   - Runs with **zero BAR installation required** (works locally on any machine and in GitHub Actions).
   - Accepts optional unit ID filter(s): `npm run validate:units` (all units) or `npm run validate:units -- zzz_my_unit`.
   - Checks every unit in `mutators/units/`:
     1. Folder name matches `unit.json` `id`, and `id` matches `/^zzz_[a-z0-9_]{1,60}$/`.
     2. Full `unit.json` schema validation (including verifying every `builder_group` option and `list` item `builderGroups` references an existing key in `builders`, and every `modes` / `category` value is valid).
     3. Required `units/<id>.lua` exists and contains a top-level definition key matching `<id>`.
     4. Building vs. unit sanity checks from `units/<id>.lua`:
        - For `kind: "building"`: if `yardmap`, `footprintx`, and `footprintz` are present, verify non-whitespace `yardmap` length equals `footprintx * footprintz`; warn if a building sets `canmove = true` or `movementclass`.
        - For `kind: "unit"`: warn if `yardmap` is set on a mobile unit.
     5. Asset cross-checks from `units/<id>.lua`:
        - If `objectname` is declared and starts with `zzz_` (or is non-empty local asset), verify `objects3d/<objectname>` exists; if it's a `.s3o`, parse the binary 52-byte header (`Spring unit\0`, non-zero root offset) and verify both referenced `tex1` and `tex2` files exist under `unittextures/` with valid PNG/DDS magic bytes.
        - If `script` starts with `zzz_`, verify `scripts/<script>` exists.
        - If `buildpic` starts with `zzz_`, verify `unitpics/<buildpic>` exists and has valid DDS/PNG magic bytes.
     6. Safety checks on custom gadgets/widgets inside the unit folder (warn if a Lua file under `luarules/gadgets/` lacks `zzz_` prefix or collides with `zzz_mutator_buildoptions.lua`).
     7. Full `.sdz` composition via `MutatorService.buildComposedUnitsForGameType([id], 'Beyond All Reason test-validation', 'validate')` + ZIP integrity check (`unzip -t` or Python `zipfile.testzip()`), plus Lua syntax validation of generated/unit `.lua` files if `luac`/`luajit` is available (and balanced-block/regex checks always).
     8. Cross-unit collision check: compose ALL standalone units together into one `.sdz` to prove no two units have conflicting VFS asset paths!
   - Exits `0` with a clean summary table on success, or non-zero with exact file paths and fix hints on any error.

2. **`npm run verify:unit -- <unit_id>` (Optional Local Headless Recoil Smoke Test):**
   - For contributors who have BAR + `spring-headless` installed locally (auto-detected via `resolveDefaultBarDataDir()` / `resolveEngineDir()`, skipping with a clear instructions message if not installed).
   - Composes a `.sdz` for `<unit_id>` plus a tiny temporary verification gadget (mounted only in the isolated `.test-sandbox/` run) that:
     - Verifies `UnitDefNames[unit_id]` loaded cleanly in BAR's `unitdefs_post.lua` pipeline.
     - Verifies `GG.DynamicBuildOptions` registered the unit on its expected default builders.
     - Spawns an instance of the unit on a test map and steps a few frames, checking `infolog.txt` for zero Lua/model/texture/weapon errors.
     - Optionally verifies `barcu_<unit_id>_*` ModOption scaling took effect in `UnitDefs`.
   - Never touches the user's real BAR install.

3. **GitHub Actions PR CI (`.github/workflows/ci.yml`):**
   - Triggers on `pull_request` (and push to `main`/`master`).
   - Runs `npm ci`, `npm run build`, `npm run validate:units`, and `npm test` (excluding BAR-dependent E2E tests when BAR isn't present — `mobaE2e.test.ts` already skips live engine tests gracefully when BAR isn't installed; verify this!).

### 5.5 Agent & Contributor Documentation

1. **Root `AGENTS.md`:**
   - Concise entry point automatically read by coding agents (Codex, Claude Code, Cursor, Antigravity, etc.).
   - Summarizes repo structure, standing safety rules (never touch real BAR install; use `.test-sandbox/`), build/test commands, and explicitly routes any task involving custom units or buildings to `docs/CUSTOM_UNIT_AGENT_GUIDE.md`.
2. **`docs/CUSTOM_UNIT_AGENT_GUIDE.md`:**
   - Self-contained, copy-paste-ready playbook specifically designed for AI agents and human contributors submitting custom-unit MRs:
     - **The Golden Rule:** Add one folder `mutators/units/zzz_<name>/`, modify zero existing files.
     - **Folder structure & ignored paths** (`source/`, `README.md`, `language/en/` auto-merge).
     - **Complete `unit.json` schema & examples** (all categories, `modes` semantics & when to exclude from `standard`, `author`, `tags`, `builders`, and all 5 `options` effect types).
     - **BAR Builder ID Quick Reference Table** (Armada, Cortex, Legion Commanders, T1/T2 Constructors, Bot Labs, Vehicle Plants, Air Plants, Shipyards, Hover Platforms, Seaplanes, Gantries).
     - **Authoring `units/<id>.lua` & `scripts/<id>.lua`** (BAR `unitdefs_post.lua` gotchas, `customparams.unitgroup` & `techlevel`, weaponDefs/weapons matching, piece names matching `.s3o`/`.dae`, `barcu_*` ModOptions auto-wrapping, replay-sync safety, custom LuaRules gadgets).
     - **Authoring Buildings (Economy, Defense, Utility & Factories)** (`kind: "building"`, `yardmap` cell rules vs `footprintx`/`footprintz`, `maxslope`/`maxwaterdepth`/`minwaterdepth` for land vs naval structures, constructor builder groups, and custom factory `builder = true` / `workertime` / `buildoptions` / LUS `QueryBuildInfo` & `QueryNanoPiece`).
     - **3D Models, Textures & Icons** (Blender `.dae`/`.gltf` + `.dae.lua` path vs. procedural `.s3o` Python helper path, `tex1`/`tex2` channel layout, `unitpics/*.dds` format).
     - **How the Custom Units Manager Works** (category tabs, search, options drawer, preset persistence, `.sdz` composition).
     - **Mandatory Verification Checklist** (`npm run validate:units -- <id>`, `npm run build && npm test`, local Web Lobby inspection, optional `npm run verify:unit -- <id>`, `git status` check).
3. **Update existing docs:** Update `README.md`, `docs/CUSTOM_UNITS_NOTES.md`, and `docs/CUSTOM_UNIT_GRANULAR_OPTIONS.md` to reference `mutators/units/<id>/` and link to `docs/CUSTOM_UNIT_AGENT_GUIDE.md`.

---

## 6. Left to the Builder

The following implementation details are intentionally left to the builder:
- Exact UI styling/layout of the optional `author` label and `tags` pills on unit cards in `web/src/components/ModOptionsPanel.ts` and `web/src/custom-ux.css` (keep it compact and consistent with existing card design).
- Exact TypeScript/Node runner mechanics for `scripts/validate-custom-units` and `scripts/verify-unit-engine` (e.g., compiling via `server` build or running via Node ESM / Vitest helper — prefer zero new runtime npm dependencies).
- Whether `ModOptionsPanel` filters out mode-incompatible units when applying a saved Server Preset before sending `update_custom_config` (server must still validate regardless).
- Whether `unit.json` optionally allows an explicit `files` override field for advanced edge cases, as long as omitting `files` auto-collects the folder cleanly.
- Exact implementation of the temporary smoke-test gadget inside `verify:unit` (as long as it runs strictly inside `.test-sandbox/` and cleans up after itself).
