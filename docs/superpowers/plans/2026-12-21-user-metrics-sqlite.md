# User Metrics & Versioned Mode Records (SQLite) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Persist durable, replay-independent per-user metrics, full structured game settings, live autohost participation facts, and version-scoped Tower Defense leaderboards in embedded SQLite (`/data/metrics.sqlite`), exposed in `/admin` and `npm run fetch:matches`, while upgrading Docker/CI to Node 26 LTS.

**Architecture:** Introduce a focused `server/src/metrics/` subsystem built on Node's built-in `node:sqlite` (`DatabaseSync`, WAL mode, versioned `schema_migrations`), completely decoupled from the 10 GiB FIFO `MatchArchiveService`. Capture live match lifecycle events (start settings, `PLAYER_JOINED`/`PLAYER_LEFT`/`PLAYER_DEFEATED`, live spectators, finalize/early game-over, lobby creation, bug reports, interviews) non-fatally, run an idempotent startup backfill from existing `/data/match-archive/` entries, and surface admin-only query endpoints under `/api/admin/metrics/*`, two dedicated `/admin` tabs, and `fetch-match-report.mjs` CLI commands.

**Tech Stack:** TypeScript 5.7, Node.js 26 LTS (compatible with local Node 22.22+ via `node:sqlite` `DatabaseSync`), Express 5, Vite Web UI (vanilla TS DOM), Vitest 2.

**Spec:** [`docs/superpowers/specs/2026-12-21-user-metrics-sqlite-design.md`](../specs/2026-12-21-user-metrics-sqlite-design.md)

---

## Implementation record

The implementation on `codex/user-metrics-collection` uses the SQLite types
already supplied by the locked Node typings. A single admin component handles
both metrics tabs. The runner integration test uses a simulated autohost.
On Node 22.22.1 and 26.15.1 the build succeeded and Vitest reported 412
passing tests with two local replay tests skipped. The original checklist
below describes the proposed sequence, including the suggested test-first
steps. For operational instructions see the [telemetry guide](../../MATCH_TELEMETRY_AND_DEBUGGING_GUIDE.md#durable-user-metrics).

## Global Constraints

- **Node runtime:** Upgrade `Dockerfile` Stage 4 to `node:26-bookworm-slim` (Bookworm glibc 2.36 for `ubuntu:24.04` runtime compatibility) and `.github/workflows/ci.yml` to `node-version: "26"`; use `DatabaseSync` from `node:sqlite` so local Node 22.22+ works identically.
- **Zero native SQLite addons:** Never add `better-sqlite3`, `sqlite3`, or `node-gyp` dependencies.
- **SQLite pragmas & path:** Default DB path is `<archiveDataDir>/metrics.sqlite` (overridable via `WITHIN_REASON_METRICS_DB_PATH` or `ServerAppOptions.metricsDbPath`, `:memory:` for tests); enable `PRAGMA journal_mode = WAL`, `PRAGMA foreign_keys = ON`, `PRAGMA busy_timeout = 5000`, and `PRAGMA synchronous = NORMAL`; close cleanly in `ServerApp.close()`.
- **Canonical `player_key`:** Strip `[\r\n\0{};=[\]]`, trim, replace `\s+` with `_`, lowercase — merging space-containing lobby names (`"Cool Player"`) and underscore script/archive names (`"Cool_Player"`) into `"cool_player"`, while preserving space-formatted `players.display_name` when present.
- **Non-fatal writes & data hygiene:** Metrics DB failures must never fail room creation, match start, autohost handling, match finalization, or interview submission; never store passwords, tokens, raw browser session IDs, or IPs (only `HMAC-SHA256(db_meta.session_hash_salt, browserSessionId)`); strip `tweakdefs9` from `mod_options_json`.
- **Admin-only visibility:** All REST endpoints live under `/api/admin/metrics/*` behind existing fail-closed `WITHIN_REASON_ADMIN_TOKEN` auth (cookie or Bearer); no public player stats or ELO ratings exposed yet.
- **Decoupled retention:** Deleting or FIFO-evicting a match in `/data/match-archive/` must never delete its rows in `metrics.sqlite`.

## Review Focus

1. **Duplicate / re-finalized match writes (early game-over + final cleanup):** `MatchReportingSession` calls `publishGameOverSummary()` on `SERVER_GAMEOVER` and later `finalize()` when the server exits; both must idempotently update the same `matches` row without duplicating `match_participants`, double-counting player aggregates, or overwriting `ended_at`/join timestamps with worse data. *(Pinned in Task 2 & Task 4 tests.)*
2. **Space vs. underscore display-name collisions across live & backfilled records:** A player named `"Alice Smith"` creates a lobby, plays a custom match (where Recoil/archive records `"Alice_Smith"`), files an in-game bug report, and submits a post-game interview; all must roll up under one `player_key = "alice_smith"` while keeping `display_name = "Alice Smith"`. *(Pinned in Task 1, Task 2 & Task 3 tests.)*
3. **Force-started no-shows & pre-start aborted/errored matches:** A rostered human who never triggers `PLAYER_JOINED` on a completed match must get `result = 'no_show'` and be excluded from `matchesPlayed`, `wins/losses`, `human_player_count`, and TD Leaderboard squads; a launch error or `duration_sec = 0` pre-start stop must stay in `matches` without inflating player counts or `lastMatchAt`. *(Pinned in Task 2 & Task 3 tests.)*
4. **Corrupt/partial archive directories & re-running backfill:** Backfill encountering a match directory missing `meta.json`, containing malformed JSON, or already present in SQLite (both live-recorded and previously backfilled) must skip cleanly without crashing startup or duplicating `player_events`. *(Pinned in Task 3 tests.)*
5. **URL-encoded / special-character `playerKey` and invalid query parameters on `/api/admin/metrics/*`:** Requests with unknown `sort`, negative/huge `limit`/`offset`, non-boolean `standardRulesOnly`, or URL-encoded `playerKey` values (`alice_smith`, non-existent player) must validate cleanly (400/404) without SQL errors or 500s. *(Pinned in Task 5 tests.)*

---

## File Structure

| Path | Responsibility |
| :--- | :--- |
| `Dockerfile` | Upgrade Stage 4 `node-builder` from `node:22-bookworm-slim` to `node:26-bookworm-slim` |
| `.github/workflows/ci.yml` | Upgrade `node-version` from `"22"` to `"26"` |
| `shared/src/types.ts` | Shared metrics contracts (`MetricsPlayerSummary`, `MetricsPlayerDetail`, `MetricsOverviewResponse`, `TdLeaderboardResponse`, query/row types) |
| `shared/src/metrics.ts` | Pure helpers: `normalizePlayerKey`, `choosePreferredDisplayName`, `stripBulkyModOptions`, `evaluateTdStandardRules` |
| `shared/src/index.ts` | Re-export `metrics.ts` |
| `server/src/types/node-sqlite.d.ts` | Ambient TypeScript declarations for `node:sqlite` (`DatabaseSync`, `StatementSync`) compatible with Node 22 & Node 26 |
| `server/src/metrics/schema.ts` | Versioned SQLite DDL (`schema_migrations` v1), PRAGMA setup, and `db_meta` salt initialization |
| `server/src/metrics/userMetricsService.ts` | Core SQLite lifecycle & write operations (player upsert, match start, autohost join/leave/defeat/spectator, match finalize, player events, session HMAC) |
| `server/src/metrics/metricsQueries.ts` | Parameterized SQL read queries (`getOverview`, `listPlayers`, `getPlayerDetail`, `getTdLeaderboard`) |
| `server/src/metrics/archiveBackfill.ts` | Idempotent scan/import of `/data/match-archive/*/meta.json` + `telemetry.json` + `reports.jsonl` + `interviews.jsonl` |
| `server/src/metrics/index.ts` | Barrel export + `resolveMetricsDbPath` config helper |
| `server/src/orchestrator/matchReportingSession.ts` | Track live autohost participant state (`PLAYER_JOINED`, `PLAYER_LEFT`, `PLAYER_DEFEATED`, live spectators, `startedLive`) and forward start/events/finalize to `UserMetricsService` |
| `server/src/orchestrator/matchRunner.ts` | Forward `PLAYER_JOINED`, `PLAYER_LEFT`, `PLAYER_DEFEATED`, and live spectator additions to `MatchReportingSession` |
| `server/src/index.ts` | Instantiate `UserMetricsService`, run non-fatal startup backfill, populate rich `MatchMetricsStartMetadata`, record `lobby_created`, wire into `adminRoutes` & `ServerApp.close()` |
| `server/src/archive/adminMetricsRoutes.ts` | Express sub-handlers for `/api/admin/metrics/overview`, `/players`, `/players/:playerKey`, `/leaderboards/td` |
| `server/src/archive/adminRoutes.ts` | Mount `adminMetricsRoutes` on `adminRouter` and emit `interview_submitted` event to `UserMetricsService` |
| `web/src/api.ts` | Typed admin fetchers for `/api/admin/metrics/*` |
| `web/src/components/AdminPlayersTab.ts` | Admin Portal **Players** overview, filter/sort table, and Player Detail drawer |
| `web/src/components/AdminTdLeaderboardTab.ts` | Admin Portal **TD Leaderboard** version-era & settings filter bar + ranked table |
| `web/src/components/AdminPortal.ts` | 3-tab view switcher (`Matches & Telemetry`, `Players`, `TD Leaderboard`) and cross-tab navigation callbacks |
| `web/src/admin-interview.css` | Styles for Admin Portal tabs, Players table/detail drawer, and TD Leaderboard filters/badges |
| `scripts/fetch-match-report.mjs` | CLI commands `--players`, `--player <name>`, `--td-leaderboard` (+ filter flags & `--json`) |
| `docs/MATCH_TELEMETRY_AND_DEBUGGING_GUIDE.md` | Document new CLI flags & `/api/admin/metrics/*` endpoints |

---

### Task 1: Node 26 Runtime Upgrade, `node:sqlite` Types & Shared Metrics Helpers

**Files:**
- Modify: `Dockerfile:109,153`
- Modify: `.github/workflows/ci.yml:20`
- Create: `server/src/types/node-sqlite.d.ts`
- Create: `shared/src/metrics.ts`
- Modify: `shared/src/types.ts` (append shared metrics contracts)
- Modify: `shared/src/index.ts`
- Test: `server/tests/metricsHelpers.test.ts`

**Interfaces:**
- Consumes: `TD_DEFAULT_MOD_OPTIONS`, `TD_DOMAINS`, `TD_BUILTIN_TOWERS`, `SKYFAIR_TOWERS`, `SKYFAIR_UNITS` from `shared/src/tdCatalog.ts`; `CustomGameMode`, `RoomMode`, `MatchArchiveOutcome`, `MatchInterviewDifficulty`, `TierStartTier`, `MobaLaneRole`, `TierStartBranch` from `shared/src/types.ts`.
- Produces:
  - `normalizePlayerKey(name: string): string`
  - `choosePreferredDisplayName(existing: string | null, incoming: string, preferSpaceVariant?: boolean): string`
  - `stripBulkyModOptions(modOptions: Record<string, string> | undefined): Record<string, string>`
  - `evaluateTdStandardRules(input: { modOptions?: Record<string, string>; enabledCustomUnits?: readonly string[]; humanHandicaps?: readonly number[] }): { isStandard: boolean; modifiers: string[] }`
  - Shared types in `shared/src/types.ts`: `MetricsParticipantResult`, `MetricsPlayerEventType`, `MetricsOverviewResponse`, `MetricsPlayersQuery`, `MetricsPlayerSummary`, `MetricsPlayersListResponse`, `MetricsPlayerMatchEntry`, `MetricsPlayerDetailResponse`, `TdLeaderboardQuery`, `TdLeaderboardEntry`, `TdLeaderboardResponse`, `MetricsVersionEra`.

- [ ] **Step 1: Write the failing unit tests in `server/tests/metricsHelpers.test.ts`**

```ts
import { describe, expect, it } from 'vitest';
import {
  choosePreferredDisplayName,
  evaluateTdStandardRules,
  normalizePlayerKey,
  SKYFAIR_OPTIONS,
  SKYFAIR_UNITS,
  stripBulkyModOptions,
  TD_DEFAULT_MOD_OPTIONS,
} from '@within-reason/shared';

describe('metrics shared helpers', () => {
  it('merges space and underscore display name variants into the same canonical key', () => {
    expect(normalizePlayerKey('Cool Player')).toBe('cool_player');
    expect(normalizePlayerKey('Cool_Player')).toBe('cool_player');
    expect(normalizePlayerKey('  Cool   Player;\r\n ')).toBe('cool_player');
    expect(normalizePlayerKey('   ')).toBe('');
  });

  it('preserves space-formatted display name when an underscore variant arrives later', () => {
    expect(choosePreferredDisplayName('Cool Player', 'Cool_Player')).toBe('Cool Player');
    expect(choosePreferredDisplayName('Cool_Player', 'Cool Player')).toBe('Cool Player');
    expect(choosePreferredDisplayName('Alice', 'ALICE')).toBe('ALICE');
  });

  it('strips bulky tweakdefs9 base64 blobs while preserving gameplay modOptions', () => {
    const cleaned = stripBulkyModOptions({
      td_mode: '1',
      td_difficulty: 'hard',
      tweakdefs9: 'base64blob...',
    });
    expect(cleaned).toEqual({ td_mode: '1', td_difficulty: 'hard' });
  });

  it('classifies unmodified builtin and Skyfair TD configs as standard rules and flags overrides', () => {
    expect(
      evaluateTdStandardRules({ modOptions: { ...TD_DEFAULT_MOD_OPTIONS } }),
    ).toEqual({ isStandard: true, modifiers: [] });

    expect(
      evaluateTdStandardRules({
        modOptions: { ...SKYFAIR_OPTIONS },
        enabledCustomUnits: [...SKYFAIR_UNITS],
        humanHandicaps: [0, 0],
      }),
    ).toEqual({ isStandard: true, modifiers: [] });

    const modified = evaluateTdStandardRules({
      modOptions: {
        ...TD_DEFAULT_MOD_OPTIONS,
        td_start_metal: '5000',
        td_lives: '99',
        td_domains: 'standard,swarm',
      },
      enabledCustomUnits: ['zzz_custom_super_tower'],
      humanHandicaps: [0, 25],
    });
    expect(modified.isStandard).toBe(false);
    expect(modified.modifiers).toEqual(
      expect.arrayContaining([
        'td_start_metal=5000',
        'td_lives=99',
        'td_domains=custom',
        'custom_units=1',
        'handicap=25',
      ]),
    );
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run server/tests/metricsHelpers.test.ts`
Expected: FAIL because `normalizePlayerKey` / `shared/src/metrics.ts` are not defined yet.

- [ ] **Step 3: Update runtime pins, add `node:sqlite` ambient types, shared types, and `shared/src/metrics.ts`**

1. Update `Dockerfile` line 109 (`FROM node:26-bookworm-slim AS node-builder`) and comment on line 153 (`# Copy Node 26 runtime binary from official node:26-bookworm-slim stage`).
2. Update `.github/workflows/ci.yml` line 20 to `node-version: "26"`.
3. Create `server/src/types/node-sqlite.d.ts` declaring `module 'node:sqlite'` with `DatabaseSync` (`constructor(location: string)`, `exec(sql: string): void`, `prepare(sql: string): StatementSync`, `close(): void`) and `StatementSync` (`run(...params): { changes: number | bigint; lastInsertRowid: number | bigint }`, `get(...params): Record<string, unknown> | undefined`, `all(...params): Array<Record<string, unknown>>`), using `SQLInputValue = string | number | bigint | Uint8Array | null`. Guard against conflicting declarations if newer `@types/node` is installed by checking `npm run typecheck`.
4. Implement `shared/src/metrics.ts` exporting `normalizePlayerKey`, `choosePreferredDisplayName`, `stripBulkyModOptions`, and `evaluateTdStandardRules` matching Spec §5.2 & §6.3 (order-independent CSV set comparison via `parseTdCsvList`, checking `td_start_metal`, `td_lives`, `td_prep_seconds`, `td_prep_mode`, `td_domains`, `td_enabled_towers`, extra `enabledCustomUnits`, and non-zero `humanHandicaps`).
5. Append the shared metrics types to `shared/src/types.ts` and re-export `./metrics.js` from `shared/src/index.ts`.

- [ ] **Step 4: Run tests and typecheck**

Run: `npx vitest run server/tests/metricsHelpers.test.ts && npm run typecheck`
Expected: PASS (all assertions green, zero TypeScript errors).

- [ ] **Step 5: Commit**

```bash
git add Dockerfile .github/workflows/ci.yml server/src/types/node-sqlite.d.ts shared/src/metrics.ts shared/src/types.ts shared/src/index.ts server/tests/metricsHelpers.test.ts
git commit -m "feat(metrics): bump Node 26 LTS, add node:sqlite types and shared metrics helpers"
```

---

### Task 2: SQLite Schema, Migrations & Core `UserMetricsService` Write Path

**Files:**
- Create: `server/src/metrics/schema.ts`
- Create: `server/src/metrics/userMetricsService.ts`
- Create: `server/src/metrics/index.ts`
- Test: `server/tests/userMetricsService.write.test.ts`

**Interfaces:**
- Consumes: `DatabaseSync` from `node:sqlite`; helpers & types from `@within-reason/shared`.
- Produces:
  - `resolveMetricsDbPath(options?: { dataDir?: string; dbPath?: string; env?: NodeJS.ProcessEnv }): string`
  - `runMetricsMigrations(db: DatabaseSync): void`
  - `ensureSessionHashSalt(db: DatabaseSync): string`
  - `export interface MatchMetricsParticipantInput { slotIndex: number; playerNum?: number; displayName: string; isAi: boolean; aiShortName?: string; aiVersion?: string; aiOptions?: Record<string, string>; isSpectator: boolean; teamId?: number; allyTeamId?: number; faction?: string; handicap?: number; lane?: MobaLaneRole; startBranch?: TierStartBranch; browserSessionHash?: string | null; }`
  - `export interface MatchMetricsStartInput { matchId: string; roomId: string; startedAt: string; roomMode: RoomMode; gameMode: CustomGameMode; mapName: string; engineVersion: string; gameType: string; modePackId?: string | null; modePackVersion?: string | null; mutatorArchiveId?: string | null; mutatorSha256?: string | null; gitSha?: string | null; presetName?: string | null; isFfa?: boolean; startPosType?: number | null; tierStart?: TierStartConfig | null; enabledCustomUnits?: string[]; modOptions?: Record<string, string>; mapOptions?: Record<string, string>; participants: MatchMetricsParticipantInput[]; backfilled?: boolean; }`
  - `export interface MatchMetricsFinalizeInput { matchId: string; endedAt: string; durationSec: number; startedLive: boolean; outcome: MatchArchiveOutcome; telemetry?: MatchTelemetrySnapshot | null; }`
  - `export class UserMetricsService`:
    - `constructor(options: { dbPath: string })`
    - `readonly db: DatabaseSync` (or internal accessor for `metricsQueries.ts` / `archiveBackfill.ts`)
    - `close(): void`
    - `hashBrowserSession(sessionId: string | null | undefined): string | null`
    - `upsertPlayer(displayName: string, seenAtIso: string, options?: { lastMatchAt?: string; preferSpaceVariant?: boolean }): string | null`
    - `recordPlayerEvent(input: { displayName: string; eventType: MetricsPlayerEventType; createdAt?: string; roomId?: string | null; matchId?: string | null; gameMode?: CustomGameMode | null; browserSessionHash?: string | null; metadata?: Record<string, unknown>; dedupKey?: string }): void`
    - `recordMatchStart(input: MatchMetricsStartInput): void`
    - `recordMatchStartedLive(matchId: string): void`
    - `recordParticipantJoin(matchId: string, playerNum: number, displayName: string, joinedAtIso: string): void`
    - `recordLiveSpectatorJoin(matchId: string, participant: { playerNum: number; displayName: string; joinedAtIso: string; browserSessionHash?: string | null }): void`
    - `recordParticipantLeave(matchId: string, playerNum: number, leftAtIso: string, reasonCode: number): void`
    - `recordParticipantDefeated(matchId: string, playerNum: number, defeatedAtIso: string): void`
    - `finalizeMatch(input: MatchMetricsFinalizeInput): void`

- [ ] **Step 1: Write the failing tests in `server/tests/userMetricsService.write.test.ts`**

Test assertions to include:
1. Opens file-backed SQLite DB in WAL mode with `foreign_keys = ON`, runs migration v1 idempotently on reopen, persists a stable `session_hash_salt` in `db_meta`, and `hashBrowserSession('raw-token')` returns deterministic 64-char hex that never contains the raw token.
2. `recordMatchStart` + `recordParticipantJoin` + `recordParticipantLeave` + `finalizeMatch` on a Standard 2v2 match:
   - Winning team humans who joined get `result = 'win'`; losing team humans who joined get `result = 'loss'`.
   - A rostered human who never triggered `recordParticipantJoin` (`actually_joined = 0`) gets `result = 'no_show'`, does NOT increment `matches.human_player_count`, and does NOT update `players.last_match_at`.
   - `tweakdefs9` is stripped from `mod_options_json`; `handicap`, `ai_options_json`, `tier_start_tier`, `preset_name`, `is_ffa`, `start_pos_type`, and version fields are persisted.
3. Calling `finalizeMatch` twice (early `publishGameOverSummary` followed by final `finalize` with updated `endedAt`) updates the same `matches` row idempotently without duplicating `match_participants` or clobbering `joined_at`/`left_at` *(Review Focus #1)*.
4. A pre-start aborted match (`outcome.status = 'stopped'`, `startedLive = false`, `durationSec = 0`) or error match (`outcome.status = 'error'`) stores the match row but sets participants to `'no_show'`/`'unknown'` and leaves `players.last_match_at` unchanged *(Review Focus #3)*.
5. Live spectator joining mid-match via `recordLiveSpectatorJoin` inserts a new `match_participants` row (`is_spectator = 1`, `actually_joined = 1`, `result = 'spectator'`) and increments `spectator_count`.
6. MOBA match finalization maps `telemetry.champions` by `team_id` onto `match_participants` (`moba_champion`, `moba_level`, `moba_kills`, `moba_deaths`, `moba_assists`, `moba_gold`) and populates `moba_blue_kills` / `moba_red_kills`.
7. Space/underscore harmonization: `recordPlayerEvent` (`lobby_created`) with `"Cool Player"` followed by `recordMatchStart` with `"Cool_Player"` produces one `players` row with `player_key = "cool_player"` and `display_name = "Cool Player"` *(Review Focus #2)*.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run server/tests/userMetricsService.write.test.ts`
Expected: FAIL because `server/src/metrics/userMetricsService.ts` does not exist yet.

- [ ] **Step 3: Implement `schema.ts`, `userMetricsService.ts`, and `index.ts`**

1. In `server/src/metrics/schema.ts`, define migration v1 creating `schema_migrations`, `db_meta`, `players`, `player_aliases`, `matches`, `match_participants`, `player_events`, and the indexes from Spec §5. Configure `WAL`, `foreign_keys = ON`, `busy_timeout = 5000`, `synchronous = NORMAL` on open. Run migrations inside a transaction (`BEGIN IMMEDIATE ... COMMIT`).
2. In `server/src/metrics/userMetricsService.ts`, implement all write methods per Spec §5 & §6:
   - `recordMatchStart` runs inside a transaction (`INSERT OR IGNORE` guard so duplicate start calls are safe), computes `td_standard_rules` and `td_rule_modifiers_json` for TD matches via `evaluateTdStandardRules`, extracts `td_layout`/`td_difficulty`/`td_wave_preset`/`td_creep_pack` or `moba_commander_mode` from `modOptions`, strips `tweakdefs9`, and sets initial `actually_joined = backfilled ? null : 0` for human participants.
   - `finalizeMatch` runs inside a transaction: updates `matches` outcome/telemetry/counts, computes `human_player_count` from active non-spectator humans (`actually_joined = 1` for live, `actually_joined IS NULL` for backfilled), derives each participant's `result` using Spec §6.1, writes MOBA champion stats matched by `team_id`, and updates `players.last_match_at` only for counted matches and counted participants (Spec §6.2).
   - `recordPlayerEvent` ensures the `players` row exists first and supports idempotent deduplication when `dedupKey` is supplied (store `dedup_key TEXT NULL` with a partial unique index `WHERE dedup_key IS NOT NULL` on `player_events` so backfill never inserts duplicate report/interview events).
3. Export from `server/src/metrics/index.ts` alongside `resolveMetricsDbPath`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run server/tests/userMetricsService.write.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add server/src/metrics/schema.ts server/src/metrics/userMetricsService.ts server/src/metrics/index.ts server/tests/userMetricsService.write.test.ts
git commit -m "feat(metrics): add SQLite schema, migrations, and UserMetricsService write path"
```

---

### Task 3: Metrics Query Engine & Idempotent Archive Backfill

**Files:**
- Create: `server/src/metrics/metricsQueries.ts`
- Create: `server/src/metrics/archiveBackfill.ts`
- Modify: `server/src/metrics/userMetricsService.ts` (delegate read & backfill methods)
- Modify: `server/src/metrics/index.ts`
- Test: `server/tests/userMetricsService.read.test.ts`
- Test: `server/tests/archiveBackfill.test.ts`

**Interfaces:**
- Consumes: `UserMetricsService` & SQLite schema from Task 2; `MatchArchiveMeta`, `MatchTelemetrySnapshot`, `MatchBugReport`, `MatchInterviewSubmission`, and metrics response types from `@within-reason/shared`.
- Produces (exposed as methods on `UserMetricsService` and pure functions in `metricsQueries.ts` / `archiveBackfill.ts`):
  - `getOverview(options?: { days?: number }): MetricsOverviewResponse`
  - `listPlayers(query?: MetricsPlayersQuery): MetricsPlayersListResponse`
  - `getPlayerDetail(playerKey: string, query?: { mode?: CustomGameMode | 'resume'; limit?: number; offset?: number }, archivedMatchIds?: ReadonlySet<string>): MetricsPlayerDetailResponse | null`
  - `getTdLeaderboard(query?: TdLeaderboardQuery, archivedMatchIds?: ReadonlySet<string>): TdLeaderboardResponse`
  - `backfillFromArchive(archiveDir: string): Promise<{ scanned: number; importedMatches: number; skippedExisting: number; importedEvents: number; errors: number }>`

- [ ] **Step 1: Write failing tests in `server/tests/userMetricsService.read.test.ts` and `server/tests/archiveBackfill.test.ts`**

`userMetricsService.read.test.ts` assertions:
1. `listPlayers` computes accurate `matchesPlayed` (excluding spectator-only, no-shows, pre-start 0s aborts, and `'error'` matches), `matchesSpectated`, `wins`, `losses`, `draws`, `totalDurationSec`, `favoriteMode`, `favoriteMap`, `modeBreakdown`, `lobbiesHosted`, `reportsSubmitted`, `interviewsSubmitted`; supports `search`, `mode`, `days`, `sort` (`matches`|`lastSeen`|`playtime`|`wins`), `limit`, and `offset`.
2. `getPlayerDetail` returns per-mode stats (Standard PvP vs. vs-AI breakdown, TD best wave + victories, MOBA top lane/champions + avg KDA, Resume count), top maps, frequent teammates/opponents, recent `player_events`, and paginated match history with `hasArchive` flag; returns `null` for unknown `playerKey`.
3. `getTdLeaderboard`:
   - Ranks victories ahead of defeats on non-endless presets, breaks ties by `waveReached DESC`, `livesRemaining DESC`, `durationSec ASC` (victories) / `durationSec DESC` (defeats/stopped).
   - Includes `outcome_status = 'stopped'` runs with `td_wave_reached > 0` (Endless quit), excludes Wave 0 / pre-start stops and AI-only runs.
   - Excludes `td_standard_rules = 0` runs when `standardRulesOnly` is omitted or `true`; includes them with `tdRuleModifiers` populated when `standardRulesOnly: false`.
   - Filters cleanly by `packVersion` (`td-v1` vs `td-v2`), `difficulty`, `layout`, `wavePreset`, `creepPack`, `minHumans`, `maxHumans`, and returns distinct `availablePackVersions` ordered newest-first.
   - Excludes `actually_joined = 0` no-shows from squad `players` and squad-size filtering *(Review Focus #3)*.

`archiveBackfill.test.ts` assertions:
1. Given a temp archive directory containing: a Standard match, a TD match with `telemetry.json` + `reports.jsonl` + `interviews.jsonl`, a corrupt directory with invalid JSON `meta.json`, and a directory missing `meta.json`:
   - First `backfillFromArchive` imports the 2 valid matches (`backfilled = 1`, `actually_joined = NULL`), extracts TD settings (`td_layout`, `td_difficulty`, `td_wave_preset`, `td_creep_pack`, `td_standard_rules`, `td_wave_reached`, `td_lives_remaining`), imports reports & interviews into `player_events`, and skips the 2 bad dirs without throwing *(Review Focus #4)*.
   - Second `backfillFromArchive` on the same dir imports `0` new matches and `0` new events (strictly idempotent).
   - A match already recorded live (`backfilled = 0`) is never overwritten by backfill, and a lobby space-formatted `display_name` is preserved when backfill imports an underscore variant *(Review Focus #2 & #4)*.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run server/tests/userMetricsService.read.test.ts server/tests/archiveBackfill.test.ts`
Expected: FAIL because query and backfill modules do not exist yet.

- [ ] **Step 3: Implement `metricsQueries.ts`, `archiveBackfill.ts`, and delegate from `UserMetricsService`**

1. Implement parameterized SQL queries in `server/src/metrics/metricsQueries.ts` adhering strictly to the counted-match and counted-participant rules in Spec §6.2 and TD leaderboard ranking rules in Spec §6.3 & §8.1.
2. Implement `backfillFromArchive` in `server/src/metrics/archiveBackfill.ts`: read subdirectories of `archiveDir`, parse `meta.json` (plus optional `telemetry.json`, `reports.jsonl`, `interviews.jsonl`), skip existing `match_id`s, infer `modePackId`/`modePackVersion` from `mutatorArchiveId`/`gameType` where detectable (e.g. `tower-defense` + `td-v1`, `moba-rift` + `moba-v1`, or `null` if unknown), and insert via `UserMetricsService` inside per-match transactions with deterministic `dedupKey`s (`report:${matchId}:${reportId}`, `interview:${matchId}:${playerKey}`).
3. Expose `getOverview`, `listPlayers`, `getPlayerDetail`, `getTdLeaderboard`, and `backfillFromArchive` on `UserMetricsService`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run server/tests/userMetricsService.read.test.ts server/tests/archiveBackfill.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add server/src/metrics/metricsQueries.ts server/src/metrics/archiveBackfill.ts server/src/metrics/userMetricsService.ts server/src/metrics/index.ts server/tests/userMetricsService.read.test.ts server/tests/archiveBackfill.test.ts
git commit -m "feat(metrics): add SQLite player/leaderboard queries and idempotent archive backfill"
```

---

### Task 4: Wire Live Lifecycle Capture into `MatchRunner`, `MatchReportingSession` & `server/src/index.ts`

**Files:**
- Modify: `server/src/orchestrator/matchReportingSession.ts`
- Modify: `server/src/orchestrator/matchRunner.ts`
- Modify: `server/src/rooms/roomManager.ts` (if needed to preserve original lobby `displayName` + `browserSessionHash` per slot/member, or map via `server/src/index.ts`)
- Modify: `server/src/index.ts`
- Test: `server/tests/metricsLifecycle.test.ts`

**Interfaces:**
- Consumes: `UserMetricsService`, `MatchMetricsStartInput`, `MatchMetricsParticipantInput`, `resolveMetricsDbPath` from `server/src/metrics/index.js`; `MutatorService` pack metadata (`version`).
- Produces:
  - `ServerAppOptions.metricsDbPath?: string`, `ServerAppOptions.userMetricsService?: UserMetricsService`, and `ServerApp.userMetricsService: UserMetricsService`
  - Extended `MatchArchiveStartMetadata` (optional `metrics?: Omit<MatchMetricsStartInput, 'matchId' | 'startedAt'>`) passed from `server/src/index.ts` to `MatchRunner` → `MatchReportingSession`
  - New `MatchReportingSession` hooks: `recordPlayerJoined(playerNum, name, isLiveSpectator?, browserSessionHash?)`, `recordPlayerLeft(playerNum, reasonCode)`, `recordPlayerDefeated(playerNum)`.

- [ ] **Step 1: Write failing integration tests in `server/tests/metricsLifecycle.test.ts`**

Test assertions:
1. Drive `MatchReportingSession` with a real in-memory `UserMetricsService` + temp `MatchArchiveService`:
   - `start()` records `matches` (`outcome_status = 'in_progress'`) + `match_participants` with full settings (`presetName`, `tierStart`, `enabledCustomUnits`, `modePackVersion: 'td-v1'`, `handicap`, `aiOptions`, `browserSessionHash`).
   - `markLive()`, `recordPlayerJoined(0, 'Alice_Smith')`, `recordPlayerJoined(2, 'LateSpec', true)`, `handlePlayerChat(0, '!bug broken wave')`, `recordPlayerLeft(0, 1)`, `handleLuaMsg(0, 'WR_TELEMETRY:...')`, `recordGameOver([0])`, `publishGameOverSummary()`, and `finalize()` all persist cleanly with zero duplicate rows and accurate `result` / `bug_report` event *(Review Focus #1)*.
2. Boot `createServerApp({ ..., metricsDbPath: ':memory:', matchController: mockController })`:
   - Creating a custom room records a `lobby_created` event for the host with `browser_session_hash` set.
   - Pre-existing archive entries in `archiveDir` are automatically backfilled into `userMetricsService` on startup.
   - Closing `serverApp.close()` cleanly closes the SQLite DB without error.
3. Verify non-fatal resilience: if `userMetricsService` throws on a write, `MatchReportingSession` still completes archiving and returns the `LastCompletedMatchSummary`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run server/tests/metricsLifecycle.test.ts`
Expected: FAIL because `MatchReportingSession` and `createServerApp` are not wired to `UserMetricsService` yet.

- [ ] **Step 3: Wire `UserMetricsService` into `MatchReportingSession`, `MatchRunner`, and `server/src/index.ts`**

1. In `server/src/orchestrator/matchReportingSession.ts`: accept optional `metricsService?: UserMetricsService` in `MatchReportingSessionOptions`; wrap every metrics call in a helper `runMetricsSafe(label, fn)` that logs a warning on error without throwing. Call `recordMatchStart`, `recordMatchStartedLive`, `recordParticipantJoin` / `recordLiveSpectatorJoin`, `recordParticipantLeave`, `recordParticipantDefeated`, `recordPlayerEvent('bug_report')`, and `finalizeMatch` on both `publishGameOverSummary()` and `finalize()`.
2. In `server/src/orchestrator/matchRunner.ts`: accept optional `metricsService` in `MatchRunnerOptions`, pass it to `MatchReportingSession`, and invoke `recordPlayerJoined` on `PLAYER_JOINED`, `recordPlayerLeft` on `PLAYER_LEFT`, `recordPlayerDefeated` on `PLAYER_DEFEATED`, and pass late live-spectator flag when `mappedLiveSlot !== undefined`.
3. In `server/src/index.ts`:
   - Create `userMetricsService` (using `options.userMetricsService` or `new UserMetricsService({ dbPath: resolveMetricsDbPath(...) })`), expose on `ServerApp`, and close it inside `close()`.
   - Track `browserSessionId` per `(roomId, memberId)` (already stored in `browserSessionStore` — add a lookup helper or map by `memberId`) to populate `browserSessionHash` on lobby creation and match participants.
   - Resolve `modePackId` (`tower-defense` / `moba-rift`) and `modePackVersion` from `mutatorService` catalog when building `customArchiveMetadata` (and capture `presetName`, `isFfa`, `startPosType`, `tierStart`, `enabledCustomUnits`, `mapOptions`, per-slot `playerNum`, lobby `displayName`, `handicap`, `aiVersion`, `aiOptions`, `lane`, `startBranch`).
   - Record `lobby_created` after `createCustomRoom` and `createResumeRoom`.
   - Trigger non-fatal `void userMetricsService.backfillFromArchive(matchArchiveService.archiveDir).catch(...)` after `matchArchiveService.init()`.

- [ ] **Step 4: Run new and existing server tests**

Run: `npx vitest run server/tests/metricsLifecycle.test.ts server/tests/matchRunnerArchive.test.ts server/tests/customRoomApi.test.ts server/tests/tdRoomApi.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add server/src/orchestrator/matchReportingSession.ts server/src/orchestrator/matchRunner.ts server/src/index.ts server/tests/metricsLifecycle.test.ts
git commit -m "feat(metrics): capture live match lifecycle, autohost events, and startup backfill"
```

---

### Task 5: Admin Metrics REST Endpoints (`/api/admin/metrics/*`)

**Files:**
- Create: `server/src/archive/adminMetricsRoutes.ts`
- Modify: `server/src/archive/adminRoutes.ts` (accept `userMetricsService`, mount metrics router inside `adminRouter`, record `interview_submitted` event on `POST /api/rooms/:roomId/matches/:matchId/interview`)
- Test: `server/tests/adminMetricsRoutes.test.ts`

**Interfaces:**
- Consumes: `UserMetricsService` query & event methods from Tasks 2–3; `MatchArchiveService` (`listMatches` / archive existence check); `adminRouter` auth middleware in `adminRoutes.ts`.
- Produces:
  - `registerAdminMetricsRoutes(adminRouter: express.Router, deps: { userMetricsService: UserMetricsService; matchArchiveService: MatchArchiveService }): void`
  - Endpoints:
    - `GET /api/admin/metrics/overview`
    - `GET /api/admin/metrics/players`
    - `GET /api/admin/metrics/players/:playerKey`
    - `GET /api/admin/metrics/leaderboards/td`

- [ ] **Step 1: Write failing API tests in `server/tests/adminMetricsRoutes.test.ts`**

Test assertions:
1. Fail-closed auth: all 4 endpoints return `503` when `adminToken` is unset and `401` when unauthenticated; succeed with `200` using Bearer token or admin session cookie.
2. `GET /api/admin/metrics/overview?days=30` returns totals, mode breakdown, top maps, and known `versionEras`.
3. `GET /api/admin/metrics/players?search=alice&mode=td&sort=wins&limit=10&offset=0` returns filtered/sorted players; invalid `sort=bogus` or `limit=abc` returns `400 INVALID_QUERY` *(Review Focus #5)*.
4. `GET /api/admin/metrics/players/:playerKey` normalizes URL-encoded keys (`Cool%20Player` → `cool_player`), returns `200` with full detail + `hasArchive` booleans, and returns `404 PLAYER_NOT_FOUND` for unknown players *(Review Focus #5)*.
5. `GET /api/admin/metrics/leaderboards/td` defaults `standardRulesOnly=true`, honors `packVersion`, `difficulty`, `layout`, `wavePreset`, `creepPack`, `minHumans`, `maxHumans`, and `standardRulesOnly=false`; invalid boolean returns `400 INVALID_QUERY`.
6. Submitting a post-game interview via `POST /api/rooms/:roomId/matches/:matchId/interview` records an `interview_submitted` event in `userMetricsService` (visible on player detail).
7. Deleting a match from `MatchArchiveService` sets `hasArchive: false` on player history & TD leaderboard rows without removing the metrics records.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run server/tests/adminMetricsRoutes.test.ts`
Expected: FAIL with 404 on `/api/admin/metrics/*`.

- [ ] **Step 3: Implement `adminMetricsRoutes.ts` and mount in `adminRoutes.ts`**

1. Create `server/src/archive/adminMetricsRoutes.ts` with strict query parsers (`days` 1..365, `limit` 1..200, `offset` >= 0, valid `mode` in `standard|moba|td|resume`, valid `sort` in `matches|lastSeen|playtime|wins`, boolean `standardRulesOnly`, integer `minHumans`/`maxHumans` 1..32). Resolve `archivedMatchIds` from `matchArchiveService` so responses accurately set `hasArchive`.
2. Mount `registerAdminMetricsRoutes(adminRouter, ...)` in `server/src/archive/adminRoutes.ts` right after admin auth middleware (so all metrics routes automatically inherit rate limiting, `Cache-Control: no-store`, and fail-closed token/cookie auth).
3. In `POST /api/rooms/:roomId/matches/:matchId/interview`, call `userMetricsService.recordPlayerEvent({ displayName: actor.playerName, eventType: 'interview_submitted', ... })` non-fatally.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run server/tests/adminMetricsRoutes.test.ts server/tests/adminApi.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add server/src/archive/adminMetricsRoutes.ts server/src/archive/adminRoutes.ts server/src/index.ts server/tests/adminMetricsRoutes.test.ts
git commit -m "feat(metrics): add authenticated /api/admin/metrics endpoints and interview tracking"
```

---

### Task 6: Admin Portal UI (`Players` & `TD Leaderboard` Tabs)

**Files:**
- Modify: `web/src/api.ts`
- Create: `web/src/components/AdminPlayersTab.ts`
- Create: `web/src/components/AdminTdLeaderboardTab.ts`
- Modify: `web/src/components/AdminPortal.ts`
- Modify: `web/src/admin-interview.css`
- Test: `web/tests/adminMetricsTabs.test.ts`

**Interfaces:**
- Consumes: Shared metrics types from `@within-reason/shared`; DOM helpers (`el`, `clearChildren`) from `web/src/dom.js`; `formatDurationShort` from `web/src/components/PostGameInterview.js`.
- Produces:
  - Client API functions in `web/src/api.ts`:
    - `fetchAdminMetricsOverview(days?: number): Promise<MetricsOverviewResponse>`
    - `fetchAdminMetricsPlayers(query?: MetricsPlayersQuery): Promise<MetricsPlayersListResponse>`
    - `fetchAdminMetricsPlayerDetail(playerKey: string, query?: { mode?: CustomGameMode | 'resume'; limit?: number; offset?: number }): Promise<MetricsPlayerDetailResponse>`
    - `fetchAdminTdLeaderboard(query?: TdLeaderboardQuery): Promise<TdLeaderboardResponse>`
  - View controllers:
    - `AdminPlayersTab` (`mount`, `focusPlayer(playerKey)`, `refresh()`, `destroy()`)
    - `AdminTdLeaderboardTab` (`mount`, `refresh()`, `destroy()`)
  - 3-tab navigation in `AdminPortal`: `'matches'` | `'players'` | `'td-leaderboard'`, with `onOpenArchivedMatch(matchId)` and `onOpenPlayer(playerKey)` cross-tab callbacks.

- [ ] **Step 1: Write failing DOM/logic tests in `web/tests/adminMetricsTabs.test.ts`**

Test assertions (following `web/tests/adminAndInterview.test.ts` JSDOM / fetch-mock conventions):
1. `AdminPortal` renders the 3 tabs (`Matches & Telemetry`, `Players`, `TD Leaderboard`) once authenticated and switches views cleanly.
2. `Players` tab renders overview KPIs, player rows with W/L/mode breakdown, triggers `fetchAdminMetricsPlayers` with search/mode/sort filters, and opens the Player Detail drawer on row click; clicking an archived match link switches to `Matches & Telemetry` and selects that `matchId`.
3. `TD Leaderboard` tab defaults the Version Era dropdown to the latest available `packVersion` (with an `"All versions"` option) and `Include Modified Rules` unchecked (`standardRulesOnly: true`), displays a `"Modified Rules"` badge when `tdStandardRules === false`, and clicking a player name jumps to `Players` focused on that player.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run web/tests/adminMetricsTabs.test.ts`
Expected: FAIL because the new API fetchers and tab components do not exist yet.

- [ ] **Step 3: Implement `web/src/api.ts` fetchers, `AdminPlayersTab.ts`, `AdminTdLeaderboardTab.ts`, `AdminPortal.ts` tabs, and CSS**

1. Add the 4 typed fetchers to `web/src/api.ts` (`credentials: 'same-origin'`, `parseJsonResponse`).
2. Create `web/src/components/AdminPlayersTab.ts` rendering the overview KPI strip, filter bar (search, mode, timeframe, sort), paginated player table, and Player Detail drawer (per-mode stats, top maps, recent events, recent match history with archive deep-link).
3. Create `web/src/components/AdminTdLeaderboardTab.ts` rendering the filter bar (Version Era dropdown, Difficulty, Layout, Wave Preset, Creep Pack, Squad Size Solo/2P/3P+/Any, Include Modified Rules checkbox) and ranked table with clickable squad names and archive links.
4. Wire the 3-tab switcher into `web/src/components/AdminPortal.ts` (keeping existing Matches & Telemetry behavior unchanged) and add clean matching styles in `web/src/admin-interview.css`.

- [ ] **Step 4: Run web tests and build**

Run: `npx vitest run web/tests/adminMetricsTabs.test.ts web/tests/adminAndInterview.test.ts web/tests/api.test.ts && npm run build`
Expected: PASS and clean Vite + tsc build.

- [ ] **Step 5: Commit**

```bash
git add web/src/api.ts web/src/components/AdminPlayersTab.ts web/src/components/AdminTdLeaderboardTab.ts web/src/components/AdminPortal.ts web/src/admin-interview.css web/tests/adminMetricsTabs.test.ts
git commit -m "feat(web): add Players and versioned TD Leaderboard tabs to Admin Portal"
```

---

### Task 7: CLI Metrics Commands (`scripts/fetch-match-report.mjs`) & Full Verification

**Files:**
- Modify: `scripts/fetch-match-report.mjs`
- Modify: `server/tests/fetchMatchReportCli.test.ts`
- Modify: `docs/MATCH_TELEMETRY_AND_DEBUGGING_GUIDE.md`
- Modify: `docs/DEV_NOTEBOOK.md`
- Modify: `HANDOFF.md`

**Interfaces:**
- Consumes: `/api/admin/metrics/players`, `/api/admin/metrics/players/:playerKey`, `/api/admin/metrics/leaderboards/td` from Task 5.
- Produces: CLI commands in `scripts/fetch-match-report.mjs`:
  - `--players [--mode <standard|moba|td|resume>] [--days <n>] [--sort <matches|lastSeen|playtime|wins>] [--search <q>] [--limit <n>] [--json]`
  - `--player <displayName> [--mode <mode>] [--limit <n>] [--json]`
  - `--td-leaderboard [--pack-version <ver>] [--difficulty <diff>] [--layout <layout>] [--wave-preset <preset>] [--creep-pack <pack>] [--include-modified] [--limit <n>] [--json]`

- [ ] **Step 1: Write failing CLI tests in `server/tests/fetchMatchReportCli.test.ts`**

Add test cases verifying `parseCliArgs` and formatted/JSON output helpers for:
- `--players --mode standard --days 30 --sort playtime --limit 25`
- `--player "Cool Player" --mode td` (verifies `encodeURIComponent` / canonical lookup URL)
- `--td-leaderboard --pack-version td-v1 --difficulty hard --include-modified` (verifies `standardRulesOnly=false` when `--include-modified` is passed, and `standardRulesOnly=true` by default)
- Conflicting command rejection (`--players --list`).

- [ ] **Step 2: Run CLI test to verify it fails**

Run: `npx vitest run server/tests/fetchMatchReportCli.test.ts`
Expected: FAIL on unknown flags `--players`, `--player`, `--td-leaderboard`.

- [ ] **Step 3: Implement CLI commands & update agent/handoff docs**

1. Extend `parseCliArgs`, `printHelp`, and command execution/printers in `scripts/fetch-match-report.mjs` for `players`, `player`, and `td-leaderboard`, preserving secret redaction and `--json` support.
2. Document the new CLI commands, `/api/admin/metrics/*` endpoints, and `/data/metrics.sqlite` in `docs/MATCH_TELEMETRY_AND_DEBUGGING_GUIDE.md`, append a milestone entry to `docs/DEV_NOTEBOOK.md`, and update `HANDOFF.md`.

- [ ] **Step 4: Run full verification suite**

Run: `npm run typecheck && npm run build && npm test`
Expected: All shared, server, and web builds and tests PASS cleanly.

- [ ] **Step 5: Commit**

```bash
git add scripts/fetch-match-report.mjs server/tests/fetchMatchReportCli.test.ts docs/MATCH_TELEMETRY_AND_DEBUGGING_GUIDE.md docs/DEV_NOTEBOOK.md HANDOFF.md
git commit -m "feat(cli): add player metrics and TD leaderboard commands to fetch-match-report"
```
