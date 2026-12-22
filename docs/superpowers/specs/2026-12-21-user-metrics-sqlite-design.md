# User Metrics & Versioned Mode Records (SQLite) — Design Specification

**Date:** 2026-12-21

**Status:** Implemented on `codex/user-metrics-collection` for review

**Branch / Scope:** `user_metrics_collection`

---

## 1. Intent & Why

Within Reason currently archives matches for debugging in `/data/match-archive/` under a 10 GiB rolling FIFO eviction budget, and players have no accounts or logins yet—only a `localStorage` display name and a 30-day browser session cookie. As a result, there is no durable record of **who has been playing what**, and historical match data is lost once old `.sdfz` replays age out.

This project introduces a durable, replay-independent **embedded SQLite database** (`/data/metrics.sqlite`) that captures per-user play history, full match settings, live autohost participation facts (joins, disconnects, defeats), and version-tagged mode outcomes directly from the server lifecycle.

It serves three goals across time:
1. **Immediate visibility ("who's been playing what"):** Admin-visible per-player activity, mode/map breakdowns, recent match histories, and version-scoped Tower Defense leaderboards in `/admin` and `npm run fetch:matches`, without leaning on `.sdfz` replays.
2. **Future Standard-mode ELO readiness:** Capture complete, immutable team rosters, AI composition/difficulty, handicaps, custom-unit/tier-start/resume flags, join/leave facts, and match outcomes so a future Standard-mode ELO engine can deterministically filter eligible matches and compute ratings retroactively.
3. **Future Account Harmonization & Mode-Specific Records:** Key player records on normalized `displayName` today, while keeping an immutable per-match participation ledger, a stable non-identifying browser session hash, and a schema built to link/merge display names into real user accounts later without data loss. Version-tag every match so balance patches in modes like Tower Defense (or MOBA) can cleanly start a fresh leaderboard era while keeping past eras queryable.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- **Durable SQLite store (`/data/metrics.sqlite`)** using Node's built-in `node:sqlite` (`DatabaseSync`, WAL mode, foreign keys enabled, versioned `schema_migrations`), completely decoupled from the 10 GiB rolling replay archive.
- **Upgrade server/CI runtime from Node 22 to Node 26 LTS** (`node:26-bookworm-slim` in `Dockerfile` and Node `26` in `.github/workflows/ci.yml`), while keeping `DatabaseSync` compatibility so local development on Node 22.22+ continues working cleanly.
- **Display-name identity with clean future account harmonization:**
  - Canonical `player_key` *(design call)*: `normalizePlayerKey(name)` strips TDF control chars (`[\r\n\0{};=[\]]`), trims, collapses internal whitespace runs to `_`, and lowercases (matching `sanitizeScriptPlayerName(name).toLowerCase()` so `"Cool Player"` in lobbies/interviews/resume and `"Cool_Player"` in custom `script.txt`/`PLAYER_JOINED`/backfilled `meta.json` always resolve to the exact same key `"cool_player"`).
  - Preserve the best human-readable `display_name` on `players` (preferring space-preserving lobby names over underscore-converted script names when updating an existing row, while recording the exact observed `display_name` on each participation/event row), plus `first_seen_at`, `last_seen_at`, and nullable `account_id` + `player_aliases` scaffolding for later harmonization.
  - Record an opaque HMAC-SHA256 `browser_session_hash` (salted with a persistent per-DB salt in `db_meta`, never storing raw session tokens or IPs) on human participation & activity rows as a future reconciliation signal.
- **Complete structured game settings & version fingerprinting on every match:**
  - Version fingerprint: `engine_version`, `game_type` (BAR game version), `mode_pack_id` (e.g. `tower-defense`, `moba-rift`), `mode_pack_version` (from `pack.json`, e.g. `td-v1`, `moba-v1`), `mutator_archive_id`, `mutator_sha256`, `git_sha`.
  - Structured lobby settings: `room_mode` (`custom` | `resume`), `game_mode` (`standard` | `moba` | `td`), `map_name`, `preset_name`, `is_ffa`, `start_pos_type`, `tier_start_tier`, `tier_start_eco_scale`, `enabled_custom_units_json`, `mod_options_json` (with bulky base64 `tweakdefs9` stripped), `map_options_json`.
  - Per-slot roster (humans, AIs, and spectators, including mid-match live spectators): `player_key` (humans only), `display_name`, `is_ai`, `ai_short_name`, `ai_version`, `ai_options_json`, `is_spectator`, `team_id`, `ally_team_id`, `faction`, `handicap`, `lane`, `start_branch`, plus live autohost facts: `actually_joined`, `joined_at`, `left_at`, `left_reason`, `defeated_at`, `result` (`win` | `loss` | `draw` | `abandoned` | `no_show` | `spectator` | `unknown`).
  - Mode-specific structured summaries on matches & participants:
    - **Tower Defense (`td`):** `td_layout`, `td_difficulty`, `td_wave_preset`, `td_creep_pack`, `td_standard_rules`, `td_rule_modifiers_json`, `wave_reached`, `lives_remaining`, `human_count`, `duration_sec`, `outcome_result` (`victory` | `defeat` | `draw` | `unknown`), enabling version-scoped, rules-aware leaderboards.
    - **MOBA (`moba`):** `moba_commander_mode`, `blue_kills`, `red_kills`, and per-participant champion `def_name`, `level`, `kills`, `deaths`, `assists`, `gold` (from existing MOBA telemetry already emitted to `MatchReportingSession`).
- **Lightweight non-match user activity (`player_events`):** Record `lobby_created`, `bug_report`, and `interview_submitted` events keyed by `player_key`.
- **Automatic idempotent backfill from existing match archive:** On startup (and triggerable safely multiple times), scan existing `/data/match-archive/*/meta.json` (+ `telemetry.json`, `reports.jsonl`, `interviews.jsonl`) and insert any missing matches into SQLite flagged `backfilled = 1` so existing production history is immediately queryable.
- **Admin-only visibility first:**
  - Authenticated `/api/admin/metrics/*` endpoints (same fail-closed `WITHIN_REASON_ADMIN_TOKEN` + cookie/Bearer auth as existing `/api/admin/*`).
  - New **Players** and **TD Leaderboard** views inside `/admin` (`AdminPortal.ts`), with version-era filtering on TD leaderboards.
  - CLI subcommands/flags in `scripts/fetch-match-report.mjs` (`--players`, `--player <name>`, `--td-leaderboard`).

### Non-Goals
- **No login, registration, password, OAuth, or account-linking UI yet.** (Only schema readiness: nullable `account_id`, `player_aliases`, and immutable match ledger.)
- **No public player profiles, public leaderboards, or ELO ratings shown to players yet.** (Admin-only for now to avoid name-spoofing confusion before accounts exist.)
- **No ELO calculation or rating engine in this milestone.** (We store every input Standard-mode ELO will need, without computing or displaying provisional ratings yet.)
- **No new Lua combat/eco telemetry gadget changes for Standard BAR matches.** (Use existing autohost events + existing TD/MOBA telemetry.)
- **No `.sdfz` replay parsing** in the metrics pipeline.

### Anti-Goals
- **Never block or fail match start/play/finalization on metrics DB errors.** Metrics writes are non-fatal; failures log a warning without disrupting gameplay or `MatchArchiveService`.
- **Never delete user metrics when `/data/match-archive/` prunes old replays** (or when an admin deletes a single debug archive entry).
- **Never store raw passwords, admin tokens, raw browser session cookie tokens, or raw client IP addresses** in `metrics.sqlite`.
- **Never introduce native C++ SQLite addons (`better-sqlite3` / `node-gyp`)** that complicate the multi-stage Debian→Ubuntu Docker build.

---

## 3. Constraints & Runtime Environment

- **Single-container deployment on Unraid** (`Dockerfile` Stage 4 `node-builder` → Stage 5 `ubuntu:24.04` runtime), persistent volume at `/data`.
- **Node.js Runtime Upgrade:**
  - Update `Dockerfile` Stage 4 from `node:22-bookworm-slim` to **`node:26-bookworm-slim`** (Node 26 Active LTS, supported through April 2029, with mature built-in `node:sqlite`). Keeping Debian Bookworm (glibc 2.36) in Stage 4 guarantees forward compatibility when copying `/usr/local/bin/node` into Stage 5 `ubuntu:24.04` (glibc 2.39).
  - Update `.github/workflows/ci.yml` `node-version` from `"22"` to `"26"`.
  - Use `DatabaseSync` from `node:sqlite` (standard on Node 22.22+ and preserved as an alias on Node 26 LTS) so local developer environments running Node 22.22.1 continue to run builds and tests seamlessly.
- **Database File Path:**
  - Default to `<archiveDataDir>/metrics.sqlite` (i.e. `/data/metrics.sqlite` in Docker, parallel to `/data/match-archive`), overridable via `WITHIN_REASON_METRICS_DB_PATH` env var or `ServerAppOptions.metricsDbPath` (and `:memory:` supported for unit tests).
- **Concurrency & Durability:**
  - Single Express server process; enable `PRAGMA journal_mode = WAL;`, `PRAGMA foreign_keys = ON;`, `PRAGMA busy_timeout = 5000;`, and `PRAGMA synchronous = NORMAL;`.
  - Cleanly close the SQLite connection inside `ServerApp.close()`.

---

## 4. Approaches Considered

| Approach | Summary | Trade-offs | Decision |
| :--- | :--- | :--- | :--- |
| **1. Dedicated JSONL ledger + JSON rollups** (`/data/user-metrics/matches.jsonl`) | Append-only JSONL match log with derived in-memory player/leaderboard indexes. | Zero dependencies and simple files, but requires full scans/re-indexing for arbitrary multi-dimensional filters (player × mode × version × settings) and a migration rewrite once accounts and ELO tables arrive. | Rejected — user prefers a real database foundation from the start. |
| **2. Embedded SQLite via built-in `node:sqlite` + Node 26 LTS upgrade** (`/data/metrics.sqlite`) | Relational SQLite schema (`players`, `player_aliases`, `matches`, `match_participants`, `player_events`, `schema_migrations`) using Node's built-in `node:sqlite` (`DatabaseSync`) with WAL mode, upgrading Docker/CI to Node 26 LTS. | Real SQL indexes for per-player queries, Standard ELO replay, and version-scoped TD leaderboards; zero native C++ build dependencies (`no node-gyp`); clean migration path to future `accounts` and `elo_*` tables; brings container/CI onto current Active LTS (Node 26). | **Chosen** — user requested a database and flagged Node 22 as outdated. |
| **3. Keep metadata inside `MatchArchiveService`** | Stop pruning `meta.json` when FIFO deletes replays and query player metrics from `match-archive/index.json`. | Conflates debug archive retention/deletion with canonical player/leaderboard records; poor fit for non-match activity and future ELO/accounts. | Rejected. |

---

## 5. Data Model & Schema (`schema_migrations` v1)

All timestamps are ISO-8601 UTC strings (`TEXT`). All JSON bag columns store compact JSON strings (`TEXT`).

### 5.1 `schema_migrations` & `db_meta`
- `schema_migrations(version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)`
- `db_meta(key TEXT PRIMARY KEY, value TEXT NOT NULL)`
  - Stores `session_hash_salt` (random 32-byte hex generated once on DB init) used to compute `HMAC-SHA256(salt, browserSessionId)` for `browser_session_hash`.

### 5.2 `players` & `player_aliases` (Harmonization-Ready)
- **`players`**:
  - `player_key TEXT PRIMARY KEY` — canonical `normalizePlayerKey(name)` (strip `[\r\n\0{};=[\]]`, trim, replace `\s+` with `_`, lowercase)
  - `display_name TEXT NOT NULL` — latest human-friendly display name (when upserting an existing row, a script/backfill name containing `_` never overwrites a lobby display name that differs only by spaces vs. underscores)
  - `account_id TEXT NULL` — reserved for future authenticated accounts (nullable today)
  - `first_seen_at TEXT NOT NULL`
  - `last_seen_at TEXT NOT NULL`
  - `last_match_at TEXT NULL` (updated only for counted matches where the player actually participated, not no-shows or pre-start aborts)
- **`player_aliases`** (reserved for future account harmonization / manual admin merges; empty in v1):
  - `alias_key TEXT PRIMARY KEY` (normalized former display name)
  - `canonical_player_key TEXT NOT NULL REFERENCES players(player_key)`
  - `account_id TEXT NULL`
  - `linked_at TEXT NOT NULL`
  - `reason TEXT NULL`

### 5.3 `matches` (Immutable Match Ledger)
One row per started match, upserted/updated on finalize (and early game-over):
- **Identity & timing:**
  - `match_id TEXT PRIMARY KEY` (matches `MatchArchiveService` `matchId` when archive is active, or generated with the same format)
  - `room_id TEXT NOT NULL`
  - `started_at TEXT NOT NULL`
  - `ended_at TEXT NULL`
  - `duration_sec REAL NOT NULL DEFAULT 0`
  - `backfilled INTEGER NOT NULL DEFAULT 0` (`0` = live recorded, `1` = backfilled from archive)
- **Mode & Version Fingerprint (for Leaderboard Eras & ELO Rulesets):**
  - `room_mode TEXT NOT NULL` (`'custom'` | `'resume'`)
  - `game_mode TEXT NOT NULL` (`'standard'` | `'moba'` | `'td'`)
  - `map_name TEXT NOT NULL`
  - `engine_version TEXT NOT NULL DEFAULT ''`
  - `game_type TEXT NOT NULL DEFAULT ''` (BAR base game version string)
  - `mode_pack_id TEXT NULL` (`'tower-defense'` | `'moba-rift'` | `NULL`)
  - `mode_pack_version TEXT NULL` (from `pack.json`, e.g. `'td-v1'`, `'moba-v1'`)
  - `mutator_archive_id TEXT NULL`
  - `mutator_sha256 TEXT NULL`
  - `git_sha TEXT NULL`
- **Structured Game Settings:**
  - `preset_name TEXT NULL`
  - `is_ffa INTEGER NOT NULL DEFAULT 0`
  - `start_pos_type INTEGER NULL`
  - `tier_start_tier TEXT NULL` (`'t2'` | `'t3'` | `'t4'` | `NULL`)
  - `tier_start_eco_scale REAL NULL`
  - `enabled_custom_units_json TEXT NULL` (JSON string array of custom unit IDs)
  - `mod_options_json TEXT NOT NULL DEFAULT '{}'` (sanitized modOptions, omitting base64 `tweakdefs9`)
  - `map_options_json TEXT NOT NULL DEFAULT '{}'`
- **Composition & Outcome (ELO-Ready):**
  - `human_player_count INTEGER NOT NULL DEFAULT 0` (active non-spectator humans: for live matches, humans with `actually_joined = 1`; for backfilled matches, rostered non-spectator humans; initialized to rostered count at start and updated on finalization)
  - `rostered_human_count INTEGER NOT NULL DEFAULT 0` (non-spectator humans originally rostered at match start)
  - `ai_player_count INTEGER NOT NULL DEFAULT 0`
  - `spectator_count INTEGER NOT NULL DEFAULT 0`
  - `ally_team_count INTEGER NOT NULL DEFAULT 0`
  - `started_live INTEGER NOT NULL DEFAULT 0` (`1` once `SERVER_STARTPLAYING` or completed/duration > 0 is observed; distinguishes live matches from pre-start aborts/launch errors)
  - `outcome_status TEXT NOT NULL DEFAULT 'in_progress'` (`'in_progress'` | `'completed'` | `'stopped'` | `'error'`)
  - `outcome_result TEXT NULL` (`'victory'` | `'defeat'` | `'draw'` | `'unknown'`)
  - `winner TEXT NULL` (stringified winner from telemetry/engine if present)
  - `winning_ally_teams_json TEXT NOT NULL DEFAULT '[]'` (JSON array of winning `allyTeamId` numbers)
  - `outcome_detail TEXT NULL`
- **Mode-Specific Query Columns (Indexed for Leaderboards / Summaries):**
  - **TD:** `td_layout TEXT NULL`, `td_difficulty TEXT NULL`, `td_wave_preset TEXT NULL`, `td_creep_pack TEXT NULL`, `td_standard_rules INTEGER NULL` (`1` = unmodified standard rules for that creep pack, `0` = custom rule modifiers/custom units/handicap), `td_rule_modifiers_json TEXT NULL` (JSON string array of non-default override summaries, e.g. `["td_start_metal=5000","td_lives=99"]`), `td_wave_reached INTEGER NULL`, `td_lives_remaining INTEGER NULL`
  - **MOBA:** `moba_commander_mode TEXT NULL`, `moba_blue_kills INTEGER NULL`, `moba_red_kills INTEGER NULL`
- **Indexes:**
  - `idx_matches_mode_started (game_mode, started_at DESC)`
  - `idx_matches_td_lb (game_mode, mode_pack_version, td_standard_rules, td_difficulty, td_layout, td_wave_preset, td_wave_reached DESC)`
  - `idx_matches_started (started_at DESC)`

### 5.4 `match_participants` (Humans, AIs & Spectators)
One row per slot in the match (including late-joining live spectators):
- `id INTEGER PRIMARY KEY AUTOINCREMENT`
- `match_id TEXT NOT NULL REFERENCES matches(match_id) ON DELETE CASCADE`
- `slot_index INTEGER NOT NULL` (unique within `match_id` via `UNIQUE(match_id, slot_index)`)
- `player_num INTEGER NULL` (engine `playerNum` when known, for mapping `PLAYER_JOINED`/`PLAYER_LEFT`/`PLAYER_DEFEATED`)
- `player_key TEXT NULL REFERENCES players(player_key)` (`NULL` for AI rows)
- `display_name TEXT NOT NULL`
- `is_ai INTEGER NOT NULL DEFAULT 0`
- `ai_short_name TEXT NULL`
- `ai_version TEXT NULL`
- `ai_options_json TEXT NULL` (e.g., BARb profile/difficulty)
- `is_spectator INTEGER NOT NULL DEFAULT 0`
- `team_id INTEGER NULL`
- `ally_team_id INTEGER NULL`
- `faction TEXT NULL`
- `handicap INTEGER NOT NULL DEFAULT 0`
- `lane TEXT NULL` (MOBA lane)
- `start_branch TEXT NULL` (Tier Start branch)
- `actually_joined INTEGER NULL` (`1` = `PLAYER_JOINED` observed, `0` = never joined, `NULL` = unknown/backfilled)
- `joined_at TEXT NULL`
- `left_at TEXT NULL`
- `left_reason TEXT NULL` (`'lost'` | `'left'` | `'kicked'` | `'other'`)
- `defeated_at TEXT NULL`
- `result TEXT NOT NULL DEFAULT 'unknown'` (`'win'` | `'loss'` | `'draw'` | `'abandoned'` | `'no_show'` | `'spectator'` | `'unknown'`)
- `browser_session_hash TEXT NULL` (HMAC-SHA256 of human member's browser session ID)
- **MOBA per-player telemetry (nullable, populated from `telemetry.champions` matched by `team_id`):**
  - `moba_champion TEXT NULL`, `moba_level INTEGER NULL`, `moba_kills INTEGER NULL`, `moba_deaths INTEGER NULL`, `moba_assists INTEGER NULL`, `moba_gold REAL NULL`
- **Indexes:**
  - `idx_participants_player (player_key, match_id)`
  - `idx_participants_match (match_id)`

### 5.5 `player_events` (Non-Match Activity)
- `id INTEGER PRIMARY KEY AUTOINCREMENT`
- `player_key TEXT NOT NULL REFERENCES players(player_key)`
- `display_name TEXT NOT NULL`
- `event_type TEXT NOT NULL` (`'lobby_created'` | `'bug_report'` | `'interview_submitted'`)
- `room_id TEXT NULL`
- `match_id TEXT NULL`
- `game_mode TEXT NULL`
- `browser_session_hash TEXT NULL`
- `metadata_json TEXT NOT NULL DEFAULT '{}'` (e.g. `{ "category": "bug" }`, `{ "funRating": 5, "difficulty": "just_right" }`, `{ "roomMode": "custom", "mapName": "..." }`)
- `created_at TEXT NOT NULL`
- **Indexes:**
  - `idx_player_events_player (player_key, created_at DESC)`
  - `idx_player_events_dedup (event_type, match_id, player_key)` (for idempotent backfill of reports/interviews)

---

## 6. Match Outcome, Participation Counting & TD Eligibility Semantics

### 6.1 Participant `result` Derivation
When a match finalizes (or early game-over publishes), each participant's `result` is derived deterministically *(design call for no-shows and pre-start aborts)*:
1. If `is_spectator = 1` → `'spectator'`.
2. If the participant is human (`is_ai = 0`) and `actually_joined = 0` (live-tracked and confirmed they never connected to the Recoil server) → `'no_show'`. No-shows never receive `'win'` or `'loss'` even on a `completed` match. (Backfilled matches have `actually_joined = NULL`, so rostered non-spectator humans are treated as having participated.)
3. If `outcome_status` is `'stopped'` or `'error'` (match did not reach game over):
   - If the match started live (`started_live = 1`), the participant is human, `actually_joined = 1`, and `left_at IS NOT NULL` before stop → `'abandoned'`; otherwise `'unknown'`.
4. If `outcome_status = 'completed'`:
   - If `outcome_result = 'draw'` → `'draw'`.
   - For **TD (`game_mode = 'td'`)**: participating non-spectator defenders (allyTeam 0) get `'win'` if `outcome_result = 'victory'` (or `0` in `winning_ally_teams`), `'loss'` if `outcome_result = 'defeat'`, else `'unknown'`.
   - For **Standard & MOBA** (and Resume): if `winning_ally_teams` is non-empty and participant has an `ally_team_id`:
     - `'win'` if `ally_team_id` is in `winning_ally_teams`
     - `'loss'` otherwise.
   - If `winning_ally_teams` is empty, fall back to telemetry `winner` if it uniquely identifies a team/side (`'blue'` → allyTeam 0, `'red'` → allyTeam 1 in MOBA; numeric `allyTeamId` in Standard); otherwise `'unknown'`.
5. `actually_joined`, `left_at`, `left_reason`, and `defeated_at` are stored independently of `result`, so a future ELO engine can apply its own minimum-duration, disconnect, or AI-exclusion rules without losing raw ground truth.

### 6.2 Counting Rules for Player Aggregates & Squad Attribution *(design call)*
- **Counted match:** A match counts toward player aggregates (`matchesPlayed`, `matchesSpectated`, `wins`, `losses`, `draws`, `totalDurationSec`, `lastMatchAt`) only when `outcome_status != 'error'` AND `(outcome_status = 'completed' OR (started_live = 1 AND duration_sec > 0))`. Pre-start aborts (`duration_sec = 0`, `started_live = 0`) and launch errors remain in `matches` for auditability but do not pollute player stats.
- **Counted participant:** On live matches, only humans with `actually_joined = 1` count toward `matchesPlayed` / `matchesSpectated` / `human_player_count` / TD Leaderboard squad attribution (so a force-started no-show isn't credited for a game or TD high score they never loaded into). On backfilled matches (`actually_joined IS NULL`), rostered humans count normally.

### 6.3 TD Standard Rules & Leaderboard Eligibility *(design call)*
- **`td_standard_rules` (materialized on `matches` both live and during backfill):** Equals `1` when all of the following hold for a TD match, else `0` (with non-default overrides listed in `td_rule_modifiers_json`):
  - `td_start_metal` is unset or equals `TD_DEFAULT_MOD_OPTIONS.td_start_metal` (`'600'`),
  - `td_lives` is unset or equals `TD_DEFAULT_MOD_OPTIONS.td_lives` (`'20'`),
  - `td_prep_seconds` is unset or equals `TD_DEFAULT_MOD_OPTIONS.td_prep_seconds` (`'20'`),
  - `td_prep_mode` is unset or equals `TD_DEFAULT_MOD_OPTIONS.td_prep_mode` (`'timed'`),
  - `td_domains` (when set) matches the full set of all 7 `TD_DOMAINS` (order-independent),
  - `td_enabled_towers` (when set) matches the standard roster for `td_creep_pack` (`SKYFAIR_TOWERS` for `'skyfair'`, `TD_BUILTIN_TOWERS` IDs for `'builtin'`, order-independent),
  - `enabledCustomUnits` has no extra units beyond the selected pack (empty for `'builtin'`; subset of `SKYFAIR_UNITS` for `'skyfair'`),
  - all human defenders have `handicap === 0`.
- **Leaderboard run eligibility:** `game_mode = 'td'`, `outcome_status IN ('completed', 'stopped')`, `td_wave_reached IS NOT NULL AND td_wave_reached > 0`, and `human_player_count > 0` (so Endless TD runs ended by players quitting after reaching a wave are ranked, while aborted Wave 0 / pre-start stops and AI-only runs are excluded).
- **Standard-rules filter:** `standardRulesOnly` defaults to `true` on `GET /api/admin/metrics/leaderboards/td` so modified/sandbox runs cannot dominate competitive leaderboards, with an explicit toggle in `/admin` (`standardRulesOnly=false`) and `--include-modified` flag in CLI to inspect modified/playtest runs (badged with their rule overrides).

---

## 7. Server Lifecycle Capture & Backfill

### 7.1 Live Capture Hooks
All metrics writes go through a dedicated `UserMetricsService` (`server/src/metrics/userMetricsService.ts`) wrapped in non-fatal `try/catch` helpers:
1. **Lobby Creation (`server/src/index.ts`):** When a custom or resume room is created, record a `lobby_created` event for the host (`displayName` + `browserSessionHash`).
2. **Match Start (`server/src/index.ts` + `MatchReportingSession`):**
   - Extend `MatchArchiveStartMetadata` (or pass parallel `MatchMetricsStartMetadata`) with the full structured settings (`presetName`, `isFfa`, `startPosType`, `tierStart`, `enabledCustomUnits`, `mapOptions`, `modePackId`, `modePackVersion`, per-slot `playerNum`, `handicap`, `aiVersion`, `aiOptions`, `lane`, `startBranch`, `browserSessionHash`).
   - Resolve `modePackVersion` from `MutatorService` for `td` (`tower-defense`) and `moba` (`moba-rift`), and capture `mutatorArchiveId` / `mutatorSha256`.
   - Insert the initial `matches` (`outcome_status = 'in_progress'`) + `match_participants` rows and upsert `players` rows.
3. **Live Autohost Events (`MatchRunner` → `MatchReportingSession`):**
   - `PLAYER_JOINED`: record `actually_joined = 1`, `joined_at` for that `playerNum` (and if it's a late-joining live spectator not in the initial roster, insert a new `match_participants` spectator row!).
   - `PLAYER_LEFT`: record `left_at` and mapped `left_reason` (`0 → 'lost'`, `1 → 'left'`, `2 → 'kicked'`).
   - `PLAYER_DEFEATED`: record `defeated_at`.
4. **In-Game Reports & Post-Game Interviews:**
   - On accepted bug report (`MatchReportingSession.recordReport`), insert a `player_events` (`bug_report`) row.
   - On interview submission (`adminRoutes.ts` interview endpoint), upsert/record a `player_events` (`interview_submitted`) row.
5. **Early Game-Over & Match Finalization (`MatchReportingSession.publishGameOverSummary` / `finalize`):**
   - Update the `matches` row with `ended_at`, `duration_sec`, `outcome_*`, `winning_ally_teams_json`, TD fields (`td_wave_reached`, `td_lives_remaining`), MOBA fields (`moba_blue_kills`, `moba_red_kills`), and update `match_participants` (`result`, autohost join/leave/defeat timestamps, MOBA champion/KDA/gold) plus `players.last_match_at` in a single SQLite transaction.

### 7.2 Automatic Idempotent Archive Backfill
- On server startup (non-blocking or fast synchronous pass after `MatchArchiveService.init()`), `UserMetricsService.backfillFromArchive(archiveDir)` scans existing `/data/match-archive/<matchId>/meta.json` (+ `telemetry.json`, `reports.jsonl`, `interviews.jsonl`):
  - Skips any `match_id` already present in `matches`.
  - Populates `matches` with `backfilled = 1`, deriving `td_*` and `moba_*` settings from `modOptions` and `telemetry.json`, and inferring `mode_pack_id` / `mode_pack_version` where present (or `'legacy-unknown'` / `NULL` if unavailable in older archives).
  - Populates `match_participants` with `actually_joined = NULL` (explicitly distinguishing backfilled roster entries from live-verified joins).
  - Imports bug reports and interviews into `player_events` idempotently.

---

## 8. API, Admin Portal & CLI Surfaces (Admin-Only)

All endpoints live under `/api/admin/metrics/*`, reusing the existing fail-closed `WITHIN_REASON_ADMIN_TOKEN` auth middleware (cookie or Bearer).

### 8.1 Admin REST Endpoints
- `GET /api/admin/metrics/overview?days=30`
  - High-level summary: total tracked players, active players in window (7d / 30d), total matches by mode (`standard`, `moba`, `td`, `resume`), total play hours, top maps, and known version eras per mode.
- `GET /api/admin/metrics/players?search=&mode=&sort=matches|lastSeen|playtime|wins&days=&limit=50&offset=0`
  - Paginated table of players with: `playerKey`, `displayName`, `matchesPlayed` (excluding spectator-only), `matchesSpectated`, `wins`, `losses`, `draws`, `totalDurationSec`, `favoriteMode`, `favoriteMap`, `modeBreakdown` (`standard`/`moba`/`td`/`resume` counts), `lobbiesHosted`, `reportsSubmitted`, `interviewsSubmitted`, `firstSeenAt`, `lastSeenAt`, `lastMatchAt`.
- `GET /api/admin/metrics/players/:playerKey?mode=&limit=50&offset=0`
  - Detailed player dossier: aggregate stats per mode (Standard W/L + PvP vs. vs-AI breakdown; TD best wave + victory count + difficulties played; MOBA W/L + top lanes/champions + avg KDA; Resume count), top maps, frequent teammates/opponents, recent activity events, and paginated match history (with settings summary, version badge, teammates/opponents, and link to archive match detail if still archived).
- `GET /api/admin/metrics/leaderboards/td?packVersion=&difficulty=&layout=&wavePreset=&creepPack=&minHumans=&maxHumans=&standardRulesOnly=true&limit=50`
  - Version-scoped Tower Defense leaderboard of eligible runs (`outcome_status IN ('completed', 'stopped')`, `td_wave_reached > 0`, `human_player_count > 0`; `standardRulesOnly` defaults to `true`) ranked by:
    1. `outcome_result = 'victory'` first (for non-endless presets) or `td_wave_reached DESC` (for endless / general ranking),
    2. `td_wave_reached DESC`,
    3. `td_lives_remaining DESC`,
    4. `duration_sec ASC` (fastest clear tiebreaker for victories; `duration_sec DESC` for defeats/stopped runs).
  - Returns distinct available `packVersions` (and `mutatorSha256` fingerprints) so the UI can offer a version-era dropdown (defaulting to the latest active TD pack version, plus an "All versions" option).
  - Each row includes `matchId`, `startedAt`, `modePackVersion`, `mutatorSha256`, `mapName`, `tdLayout`, `tdDifficulty`, `tdWavePreset`, `tdCreepPack`, `tdStandardRules`, `tdRuleModifiers`, `waveReached`, `livesRemaining`, `outcomeStatus`, `outcomeResult`, `durationSec`, `players` (participating human defender display names), and `hasArchive` (whether the match is still in `/data/match-archive`).

### 8.2 Admin Portal UI (`/admin`)
Add a clean top-level view switcher inside `AdminPortal.ts`:
1. **Matches & Telemetry** (existing dashboard: live rooms, storage, analytics, match archive list + detail drawer)
2. **Players** (new):
   - Overview KPI strip (Total Players, Active 7d/30d, Matches by Mode, Total Hours).
   - Searchable, sortable player table (Mode filter, Timeframe filter, Sort by matches / playtime / wins / last seen).
   - Click a player row to open a **Player Detail** drawer/panel showing per-mode breakdown, top maps, recent matches (clicking an archived match jumps directly to its Match Detail in the Matches tab), and recent lobby/report/interview activity.
3. **TD Leaderboard** (new):
   - Filter bar: **Version Era** (`modePackVersion` dropdown, defaulting to latest version, with "All Versions"), **Difficulty**, **Layout**, **Wave Preset**, **Creep Pack**, **Squad Size** (Solo / 2P / 3P+ / Any), and **Include Modified Rules** checkbox (unchecked by default).
   - Ranked table showing Rank, Squad (clickable player names), Wave Reached, Outcome & Lives, Duration, Settings badges (plus a "Modified Rules" tooltip badge when `tdStandardRules` is false), Version tag, Date, and Archive link.

### 8.3 CLI (`scripts/fetch-match-report.mjs` / `npm run fetch:matches`)
Add matching flags using the existing Bearer auth & env loading:
- `--players [--mode <mode>] [--days <n>] [--sort <field>] [--limit <n>]` — print formatted player metrics table.
- `--player <displayName> [--mode <mode>] [--limit <n>]` — print player summary & recent match history.
- `--td-leaderboard [--pack-version <ver>] [--difficulty <diff>] [--layout <layout>] [--wave-preset <preset>] [--include-modified] [--limit <n>]` — print version-scoped TD leaderboard.
- All flags honor existing `--json` output mode.

---

## 9. How This Sets Up Future Milestones

1. **Future User Accounts & Harmonization:**
   - Add an `accounts` table in migration v2, populate `players.account_id` and `player_aliases`, and optionally assist verification using `browser_session_hash`.
   - Because `match_participants` stores every individual match record immutably, merging two display names into one account immediately rolls up their combined history without double-counting or corrupting raw records.
2. **Future Standard-Mode ELO:**
   - Add `elo_ratings` and `elo_history` tables in a future migration.
   - Replay `matches` (`WHERE game_mode = 'standard' AND room_mode = 'custom' AND outcome_status = 'completed'`) ordered by `ended_at ASC`, applying whatever eligibility rules are chosen later (e.g., `ai_player_count = 0`, `is_ffa = 0`, `enabled_custom_units_json IS NULL`, `tier_start_tier IS NULL`, `duration_sec >= 120`, `handicap = 0`), with full visibility into who joined and disconnected.
3. **Future Mode Balance Patches & Leaderboard Eras:**
   - Bumping `"version"` in `mutators/tower-defense/pack.json` (e.g. `td-v1` → `td-v2`) automatically tags all subsequent TD matches with `td-v2`, cleanly starting a fresh default leaderboard while preserving `td-v1` runs in the Version Era selector.
   - Even if a developer forgets to bump `pack.json`, `mutator_sha256` and `git_sha` are still recorded on every match so runs can still be distinguished or retroactively grouped.

---

## 10. What Is Left to the Builder

- Exact TypeScript types in `shared/src/types.ts` and API client functions in `web/src/api.ts`.
- Exact SQLite migration runner implementation details, prepared statement caching, and TypeScript typing shims if `@types/node` on local Node 22 lacks `node:sqlite` declarations (a small ambient `.d.ts` or `@types/node` update is fine as long as `npm run typecheck` and `npm test` pass cleanly on both Node 22 and Node 26).
- Exact CSS layout and visual polish in `web/src/admin-interview.css` matching the existing `/admin` portal theme.
- Unit and integration test layout (`server/tests/userMetricsService.test.ts`, `server/tests/adminMetricsRoutes.test.ts`, `web/tests/adminPortal.test.ts`, CLI tests).
- Player-facing `CHANGELOG.md` update: because this milestone is admin-only infrastructure and `/admin` UI (not player-visible), `CHANGELOG.md` can be skipped unless any player-visible change is introduced.
