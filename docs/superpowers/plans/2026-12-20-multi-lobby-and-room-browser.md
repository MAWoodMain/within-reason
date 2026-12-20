# Multi-Lobby Support and Room Browser Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Enable one Within Reason deployment to host unlimited concurrent waiting lobbies with a public room browser, live role-based access (Host / Editor / Player) with host migration, per-browser multi-room sessions, an admin live-lobby view, and a configurable pool of dedicated BAR game servers.

**Architecture:** Replace the singleton `RoomManager.room` with a `Map<string, InternalRoom>` registry and decouple match server allocation into a synchronous, atomic `ServerPool` (port range `[BAR_HOST_PORT .. BAR_HOST_PORT + WITHIN_REASON_MAX_GAME_SERVERS - 1]`) bound per match attempt and released once after all child processes exit. Replace the single-room cookie with a signed HttpOnly browser-session ID backed by a server-side `BrowserSessionStore` enforcing non-renewing 24-hour per-room deadlines while keeping creation unlock (`within_reason_host`) strictly separate and sliding-renewed on use. Build a responsive `RoomBrowser` + accessible `CreateRoom` modal + live-role frontend, verified locally with Vitest and isolated headless Recoil before Unraid NAS deployment and multi-game benchmarking.

**Tech Stack:** TypeScript (ESM workspaces: `shared`, `server`, `web`), Express 4, `ws`, Vitest + jsdom, Vite, Go launcher (`launcher/`, dynamic `hostPort` already supported), Recoil (`spring-dedicated` / `spring-headless`), Docker / Unraid.

**Spec:** `docs/MULTI_LOBBY_PLAN.md`

## Global Constraints

- **Terminology:** Use **Standard** wherever the UI calls the ordinary BAR mode "Custom Game" (browser, creation modal, lobby, presets, admin). Preserve "custom units", wire format (`mode: 'custom'`, `gameMode: 'standard'`), saved presets, and archived matches.
- **Public Summary Allowlist:** `GET /api/rooms` exposes ONLY room ID, title, mode, map, current host display name, human player count (excluding AI and spectators), protection flag (`hasPasscode`), match/availability status, and spectator support. Never expose the rest of the roster, chat, passcodes, member tokens, or launch data.
- **Player Name:** 32-character server rules (`sanitizeDisplayName`); prompt immediately on first visit to `/`; migrate valid legacy saved name cookie; persist locally without expiry (graceful temporary fallback if storage unavailable); changes apply only to future joins/creations, preserving identities in existing rooms.
- **Optional Passcode & Room Title:** Every room (Standard, MOBA, Tower Defense, Resume Replay) has a title and an optional passcode, blank by default. Clear legacy shared passcode cookie (`within_reason_room_passcode`) and remove automatic passcode reuse across invite links.
- **Role Matrix:**
  - **Host:** all Editor actions + grant/revoke edit access, kick players, close lobby, start/force-start/stop match.
  - **Editor:** all Player actions + edit maps, boxes, teams, bots, game options, custom units, move other players, edit/replace replay.
  - **Player:** ready up and adjust own slot within mode rules.
  - Hosting creation unlock (`WITHIN_REASON_HOST_SECRET`) grants room creation (all modes including replay uploads) and **zero** control over another person's room. Promoted hosts work without the creation secret.
- **Host Migration & Lifecycle:**
  - Deliberate host leave promotes immediately. Unexpected disconnect allows `WITHIN_REASON_HOST_DISCONNECT_GRACE_SECONDS` (default `60`) after the member's last socket closes.
  - Priority: editors -> regular players -> spectators; tie-break by longest continuous connection (`connectedSince`), then stable `memberId`. If nobody remains, elect on the next eligible connection after the grace period. Former host returning after migration rejoins as a regular member.
  - Empty inactive rooms close after `WITHIN_REASON_LOBBY_IDLE_TIMEOUT_MINUTES` (default `15`); cancel cleanup on rejoin; never terminate a starting, running, or stopping match because browser tabs closed; stop active match before closing a live room.
- **Remembered Access:**
  - Creation unlock: signed HttpOnly `within_reason_host` cookie renewed on return visits; never store raw secret in browser.
  - Room access: signed HttpOnly browser session ID cookie -> server-side map of room memberships; max 24 hours from authentication; **never** renew deadline on refresh; validate deadline on HTTP, WebSocket, and launcher endpoints; expiring access must not kill an active game; do not cache authority (`isHost`/`isEditor`) in tab storage.
- **Server Pool & Ports:**
  - `BAR_HOST_PORT` (default `8452`) is the first UDP game port; `WITHIN_REASON_MAX_GAME_SERVERS` defaults to `1` when absent (router currently forwards `8452–8460`, supporting up to 9; target benchmark is 3, 4, and 5).
  - Validate positive integer counts, timer values, and final port (`<= 65535`) at startup.
  - Capacity poll every **10 seconds** while waiting + on tab return (`visibilitychange`); when full, disable **Start match** with `"Waiting for available game server"` while keeping settings/ready usable; no auto-start or queue.
  - Reserve port + mark room starting synchronously before async work; bind to room + unique `attemptId`; reject premature launch requests; release once after dedicated + worker processes exit; ignore stale callbacks.
- **Local Safety:** Never modify any local BAR installation; all Recoil tests run with `--isolation-dir` / `--write-dir` under `.test-sandbox/`. Never print or commit `WITHIN_REASON_ADMIN_TOKEN` or `WITHIN_REASON_HOST_SECRET`.

## Review Focus

1. **Stale async callbacks across rematches:** A late stdout/exit callback from an earlier match attempt must not mutate a rematch's state or release the rematch's port reservation (pinned in Task 3 & Task 5 tests).
2. **Concurrent `pr-downloader` & shared cache path races:** Two rooms starting simultaneously on cold assets must serialize `pr-downloader` per `assetCacheDir` and avoid shared writable `cache/paths` symlinks (pinned in Task 3 tests).
3. **Unseated & spectator members in roles & migration:** Members without a claimed slot (or spectators) must be eligible for host grant/revoke edit controls and follow exact migration tie-breaking (pinned in Task 2 & Task 7 tests).
4. **Live browser polling vs open modals/inputs:** A 10-second Room Browser refresh must never clear, blur, or close an open passcode, name, host-unlock, or Create Lobby dialog (pinned in Task 6 tests).
5. **Creation-secret bleed & 24-hour membership expiry:** Holding `within_reason_host` must not authorize host/editor/interview actions in another room; tokens past 24 hours must fail on REST, WS, and `/api/rooms/:id/launch` without killing an active match (pinned in Task 2, Task 4 & Task 5 tests).

---

### Task 1: Shared Multi-Lobby Contracts & Wire Types

**Recommended Model:** `flash` (single file, clear type definitions, low risk)

**Files:**
- Modify: `shared/src/types.ts`

**Interfaces:**
- Consumes: Existing `RoomMode`, `CustomGameMode`, `MatchStatus`, `RoomMember`, `RoomState`, `ClientWsMessage`, `ServerWsMessage` in `shared/src/types.ts`.
- Produces (exported from `shared/src/types.ts` via `shared/src/index.ts`):
  - `RoomMember`: add `isEditor: boolean;`
  - `RoomState`: add `title: string; hasPasscode: boolean; activeHostPort?: number | null;`
  - `ServerCapacityInfo`: `{ total: number; inUse: number; available: number; basePort: number; maxPort: number; }`
  - `PublicRoomStatus`: `'waiting' | 'starting' | 'in_game' | 'waiting_for_server' | 'stopped' | 'error'`
  - `PublicRoomSummary`: `{ roomId: string; title: string; mode: RoomMode; gameMode: CustomGameMode | 'resume'; mapName: string; hostName: string; humanPlayerCount: number; hasPasscode: boolean; matchStatus: MatchStatus; status: PublicRoomStatus; canSpectate: boolean; createdAt: string; }`
  - `BrowserRoomMembershipSummary`: `{ roomId: string; memberId: string; displayName: string; isHost: boolean; isEditor: boolean; expiresAt: string; }`
  - `PublicRoomsListResponse`: `{ capacity: ServerCapacityInfo; rooms: PublicRoomSummary[]; memberships: Record<string, BrowserRoomMembershipSummary>; }`
  - `AdminLiveRoomSummary`: `{ roomId: string; title: string; mode: RoomMode; gameMode: CustomGameMode | 'resume'; mapName: string; hostName: string; humanPlayerCount: number; connectedCount: number; hasPasscode: boolean; matchStatus: MatchStatus; assignedPort: number | null; matchStartedAt: string | null; durationSeconds: number | null; processCount: number; createdAt: string; idleSince: string | null; }`
  - `AdminSystemStats`: `{ cpuCount: number; loadAvg1m: number; totalMemBytes: number; freeMemBytes: number; processRssBytes: number; replayBufferBytes: number; }`
  - `AdminLiveRoomsResponse`: `{ capacity: ServerCapacityInfo; system: AdminSystemStats; rooms: AdminLiveRoomSummary[]; }`
  - `ClientWsMessage` additions: `{ type: 'grant_edit_access'; targetMemberId: string }`, `{ type: 'revoke_edit_access'; targetMemberId: string }`, `{ type: 'leave_room' }`, `{ type: 'close_room' }`.

- [ ] **Step 1: Add the multi-lobby types and field additions to `shared/src/types.ts` and initialize defaults in existing producers/fixtures**
  Keep `RoomState.title` and `RoomState.hasPasscode` present on all room states (`custom` and `resume`), add `isEditor: boolean` to `RoomMember`, and add the exact exported interfaces and `ClientWsMessage` variants above without altering any existing wire-format field names or `mode` / `gameMode` values. Populate minimal backward-compatible defaults (`isEditor: false`, `title`, `hasPasscode`) in `server/src/rooms/roomManager.ts` serialization and any strict test literals so the entire monorepo compiles cleanly after Task 1.
- [ ] **Step 2: Verify full typecheck & build**
  Run: `npm run typecheck && npm run build`
  Expected: Exit 0, zero errors.
- [ ] **Step 3: Commit**
  ```bash
  git add shared/src/types.ts server/src/rooms/roomManager.ts server/tests web/tests
  git commit -m "feat(shared): add multi-lobby, role, capacity, and admin live-room types"
  ```

---

### Task 2: Multi-Room Registry, Optional Passcodes, Roles, Host Migration & Idle Expiry in `RoomManager`

**Recommended Model:** `inherit` (core state machine with nuanced migration tie-breaks, controlled-clock timers, and permission splits)

**Files:**
- Modify: `server/src/rooms/roomManager.ts`
- Create: `server/tests/roomManagerMultiLobby.test.ts`

**Interfaces:**
- Consumes: Task 1 types (`RoomMember`, `RoomState`, `PublicRoomSummary`, `PublicRoomStatus`).
- Produces (`RoomManager` constructor & methods):
  - `constructor(options?: { now?: () => number; hostDisconnectGraceMs?: number; lobbyIdleTimeoutMs?: number; roomAccessMaxAgeMs?: number; onRoomStateChanged?: (roomId: string, state: RoomState) => void; onRoomExpired?: (roomId: string, reason: string) => void; })`
  - `createRoom(options: CreateRoomOptions)` & `createCustomRoom(options: CreateCustomRoomOptions)`: accept `passcode?: string` (blank `''` allowed by default) and `title?: string`; store in `this.rooms.set(roomId, room)` without replacing other rooms; never reject because another room has an active match.
  - `listRooms(): PublicRoomSummary[]`, `listRoomIds(): string[]`, `getReplayMemoryBytes(): number` (tracks total retained `demoBuffer` bytes across all rooms), and `getAdminRoomSnapshots(): Array<{ roomId: string; title: string; mode: RoomMode; gameMode: CustomGameMode | 'resume'; mapName: string; hostName: string; humanPlayerCount: number; connectedCount: number; hasPasscode: boolean; matchStatus: MatchStatus; assignedPort: number | null; createdAt: string; idleSince: string | null }>`
  - `getMemberRole(roomId: string, memberId: string): { isHost: boolean; isEditor: boolean } | null`
  - `grantEditAccess(roomId: string, actorMemberId: string, targetMemberId: string): RoomState`
  - `revokeEditAccess(roomId: string, actorMemberId: string, targetMemberId: string): RoomState`
  - `leaveRoom(roomId: string, memberId: string): { state: RoomState; hostChanged: boolean; newHostMemberId: string | null }` (deliberate departure: removes member & unclaims slot, promotes immediately if host)
  - `deleteRoom(roomId: string): void` (clears timers and removes room from map)
  - `setMemberConnected(roomId: string, memberId: string, connected: boolean): RoomState | null` (tracks `connectedSince` on false->true; starts `hostDisconnectGraceMs` timer when host disconnects; cancels grace timer on reconnect; promotes after grace; if 0 connected members after grace, marks awaiting-host so next eligible connection is promoted; starts/cancels `lobbyIdleTimeoutMs` timer when connected count hits/leaves 0 while `!isMatchStatusActive`)
  - `authenticateMember(roomId: string, token: string): { memberId: string; isHost: boolean; isEditor: boolean; displayName: string; expiresAt: number } | null` (returns `null` when `this.now() >= member.expiresAt`; never renews `expiresAt`)
  - `beginMatchAttempt(roomId: string, hostPort: number, attemptId: string): RoomState` & `clearMatchAttempt(roomId: string, attemptId: string): void` (binds/clears `activeHostPort` & `activeMatchAttemptId`, ignoring stale `attemptId`; `getLaunchPayload` reads `activeHostPort` and throws `409 MATCH_NOT_ACTIVE` when `!isMatchStatusActive(room.matchStatus)` or `activeHostPort == null`)
  - `setLastCompletedMatch(roomId: string, summary: LastCompletedMatchSummary): RoomState | null`
  - `updateCompletedMatchReportNote(roomId: string, matchId: string, reportId: string, postGameNote: string): RoomState | null`
  - `dispose(): void` (clears all pending timers across all rooms)
  - Helper `requireHostOrEditor(member)` used on: `updateCustomConfig`, `setModOptions`, `setTargetFrame`, `replaceReplay`, `addBot`, `removeBot`, `updateBot`, `movePlayerSlot`, `bulkAi`, `setSlotTeam`, `setSlotResourceBonus`, `balanceTeams`, etc.
  - Helper `requireHost(member)` kept strictly on: `kickMember`, `grantEditAccess`, `revokeEditAccess`, `start_match`/`force_start`/`stop_match`, `close_room`.

- [ ] **Step 1: Write failing unit tests in `server/tests/roomManagerMultiLobby.test.ts` (TDD)**
  Cover:
  1. Creating rooms A and B simultaneously (including identical display names in separate rooms) without replacing A; optional blank passcode (`hasPasscode: false`) joins with `''`, while protected room (`hasPasscode: true`) rejects wrong/empty passcode.
  2. Public summary (`listRooms()`) excludes AI and spectators from `humanPlayerCount`, returns only current host name, and contains no member tokens, passcodes, roster array, or chat.
  3. Role matrix: Editor can edit map/boxes/teams/bots/modOptions/replay targetFrame and move other players; Editor CANNOT kick, grant/revoke edit access, or start; Player cannot edit lobby settings; revoking edit access immediately blocks subsequent edits.
  4. Host migration with `vi.useFakeTimers()`:
     - Deliberate `leaveRoom` by host promotes immediately.
     - Unexpected disconnect waits 60s (`hostDisconnectGraceMs`); reconnecting at 59s cancels migration; expiring at 60s promotes Editor > Player > Spectator, tie-breaking by earliest `connectedSince` then `memberId`; former host reconnecting after migration returns as regular non-host, non-editor member.
     - Unseated members & spectators participate properly in grant/revoke edit and priority order (Review Focus #3).
     - If room is empty when grace expires, next eligible connecting member becomes host.
  5. Empty inactive room idle cleanup (`15m` via fake timers): triggers `onRoomExpired` when empty and `IDLE`/`STOPPED`; cancelled if a member reconnects before 15m; NEVER expires while match status is active (`WAITING_FOR_CLIENTS` / `LIVE` / etc.).
  6. 24-hour non-renewing member deadline (`roomAccessMaxAgeMs`): `authenticateMember` succeeds at 23h59m (without extending deadline) and returns `null` at 24h00m01s (Review Focus #5).
  7. `beginMatchAttempt` / `getLaunchPayload`: rejects `getLaunchPayload` with `409` while `IDLE`/`STOPPED`, returns attempt's `hostPort` while active, and ignores `clearMatchAttempt` with a stale `attemptId`.
  8. `setLastCompletedMatch(roomId, ...)` and `updateCompletedMatchReportNote(roomId, ...)` target only the named room.
- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run server/tests/roomManagerMultiLobby.test.ts`
  Expected: FAIL (missing methods / singleton behavior).
- [ ] **Step 3: Implement multi-room `RoomManager` in `server/src/rooms/roomManager.ts`**
  Keep existing method signatures compatible where unchanged (adding optional `roomId` handling and cleanly refactoring `this.room` -> `this.rooms.get(roomId)`). Ensure `dispose()` clears all grace and idle timers so Vitest exits cleanly without open handles.
- [ ] **Step 4: Run tests to verify pass**
  Run: `npx vitest run server/tests/roomManagerMultiLobby.test.ts`
  Expected: PASS, output pristine.
- [ ] **Step 5: Commit**
  ```bash
  git add server/src/rooms/roomManager.ts server/tests/roomManagerMultiLobby.test.ts
  git commit -m "feat(rooms): support multi-room registry, editor role, host migration, and idle expiry"
  ```

---

### Task 3: Server Pool Port Allocator & Concurrent `MatchRunner` Coordination

**Recommended Model:** `inherit` (concurrency, atomic reservation, child-process exit release, and `pr-downloader` mutex)

**Files:**
- Create: `server/src/orchestrator/serverPool.ts`
- Modify: `server/src/orchestrator/matchRunner.ts`
- Create: `server/tests/serverPoolAndConcurrency.test.ts`

**Interfaces:**
- Consumes: `ServerCapacityInfo` (`shared/src/types.ts`).
- Produces (`server/src/orchestrator/serverPool.ts`):
  - `export interface MultiLobbyPoolConfig { basePort: number; maxGameServers: number; lobbyIdleTimeoutMinutes: number; hostDisconnectGraceSeconds: number; }`
  - `export function parseMultiLobbyConfig(env?: NodeJS.ProcessEnv, overrides?: Partial<MultiLobbyPoolConfig>): MultiLobbyPoolConfig` — defaults: `basePort=8452`, `maxGameServers=1`, `lobbyIdleTimeoutMinutes=15`, `hostDisconnectGraceSeconds=60`; throws descriptive `Error` if non-integer, `<= 0`, `basePort < 1`, or `basePort + maxGameServers - 1 > 65535`.
  - `export interface PortReservation { roomId: string; port: number; attemptId: string; reservedAt: number; release: () => boolean; }`
  - `export class ServerPool`:
    - `constructor(basePort: number, maxGameServers: number)`
    - `reserve(roomId: string): PortReservation | null` (synchronous, atomic: picks lowest free port in `[basePort .. basePort + maxGameServers - 1]`; rejects/returns `null` if full; throws `Error('ROOM_ALREADY_RESERVED')` if `roomId` already holds an active reservation)
    - `release(attemptId: string): boolean` (idempotent: returns `true` only on first release for that exact `attemptId`; ignores unknown/stale attempts)
    - `getReservation(roomId: string): PortReservation | null`
    - `getCapacity(): ServerCapacityInfo`
    - `listReservations(): Array<{ roomId: string; port: number; attemptId: string; reservedAt: number }>`
- Produces (`server/src/orchestrator/matchRunner.ts`):
  - In-process per-`assetCacheDir` async serialization lock around `ensureAssets()` (`pr-downloader`), so simultaneous starts targeting the same `assetCacheDir` queue cleanly rather than running parallel `pr-downloader` processes against shared files.
  - Isolated per-process `<writeDir>/cache/paths` directory instead of symlinking directly to shared `<assetCacheDir>/cache/paths` (keep atomic `ArchiveCache*.lua` copy-seed + atomic rename persist).
  - `MatchRunner` emits `'cleanup_complete'` (or invokes `onProcessExit?: () => void`) ONLY inside `terminateAndCleanup` after all `children` (`spring-dedicated` + workers) have exited and cleanup finishes (and also if `start()` fails before spawning).
  - `MatchControllerContext`: add optional `attemptId?: string`, `onCleanupComplete?: (attemptId?: string) => void`.
  - `createMatchRunnerController`: tracks `{ runner, attemptId, hostPort, startedAt }` per `roomId`, removes from `runners` ONLY if the stored entry's `attemptId` matches, invokes `onCleanupComplete` exactly once after process exit, and adds `getRuntimeInfo(roomId)` (`{ assignedPort, startedAt, processCount } | null`) and `stopAllMatches(): Promise<void>`.
  - Detect UDP port bind failure (`bind` / `address already in use` / `EADDRINUSE` in dedicated stderr/infolog) and surface a clear `matchError` message naming the occupied port.

- [ ] **Step 1: Write failing tests in `server/tests/serverPoolAndConcurrency.test.ts` (TDD)**
  Cover:
  1. `parseMultiLobbyConfig`: defaults (`maxGameServers=1`, `basePort=8452`, `15m`, `60s`), valid multi-server (`basePort=8452, maxGameServers=5`), invalid values (`0`, `-1`, `'abc'`, `basePort=65535` with `maxGameServers=2` -> throws).
  2. `ServerPool`: reserving up to `maxGameServers`, returning `null` on `(N+1)`th synchronous call, race between two rooms for last slot gives exactly one winner, releasing returns the port for reuse, double-release & stale-`attemptId` release return `false` and NEVER release a newer attempt's port (Review Focus #1).
  3. `MatchRunner` `ensureAssets` concurrency serialization: two concurrent starts against the same `assetCacheDir` execute `pr-downloader` strictly sequentially (overlap counter stays `<= 1`) and isolate `<writeDir>/cache/paths` (not a symlink to shared cache) (Review Focus #2).
  4. `createMatchRunnerController` lifecycle: `onCleanupComplete` does NOT fire when `WAITING_FOR_CLIENTS` resolves, fires **once** only after `stopMatch` or dedicated crash/exit finishes, works cleanly on immediate rematch with a different port, ignores stale callbacks from attempt #1, and `stopAllMatches()` stops multiple running rooms with zero remaining processes.
  5. Occupied UDP port error surfaces a clear error mentioning the port and triggers cleanup + reservation release.
- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run server/tests/serverPoolAndConcurrency.test.ts`
  Expected: FAIL.
- [ ] **Step 3: Implement `server/src/orchestrator/serverPool.ts` and update `server/src/orchestrator/matchRunner.ts`**
  Keep `createMatchRunnerController` backward-compatible for all existing `matchRunner.test.ts` and `customMatchRunner.test.ts` callers.
- [ ] **Step 4: Run targeted & existing runner tests**
  Run: `npx vitest run server/tests/serverPoolAndConcurrency.test.ts server/tests/matchRunner.test.ts server/tests/customMatchRunner.test.ts`
  Expected: PASS, output pristine.
- [ ] **Step 5: Commit**
  ```bash
  git add server/src/orchestrator/serverPool.ts server/src/orchestrator/matchRunner.ts server/tests/serverPoolAndConcurrency.test.ts
  git commit -m "feat(orchestrator): add atomic ServerPool allocator and concurrent MatchRunner lifecycle"
  ```

---

### Task 4: Browser Session Store & Multi-Room Cookie Handling

**Recommended Model:** `flash` (focused security/session modules + controlled-clock unit tests)

**Files:**
- Create: `server/src/security/browserSessionStore.ts`
- Modify: `server/src/security/sessionCookie.ts`
- Create: `server/tests/browserSessionStore.test.ts`

**Interfaces:**
- Consumes: `Request`, `Response` (`express`).
- Produces (`server/src/security/browserSessionStore.ts`):
  - `export const ROOM_ACCESS_MAX_AGE_MS = 24 * 60 * 60 * 1000;`
  - `export interface StoredRoomMembership { roomId: string; memberId: string; token: string; authenticatedAt: number; expiresAt: number; }`
  - `export class BrowserSessionStore`:
    - `constructor(options?: { now?: () => number; maxAgeMs?: number })`
    - `createSessionId(): string` (32 random bytes hex)
    - `setMembership(sessionId: string, roomId: string, memberId: string, token: string, expiresAt?: number): StoredRoomMembership` (sets `expiresAt = authenticatedAt + maxAgeMs` once on fresh auth; never extends on read)
    - `getMembership(sessionId: string, roomId: string): StoredRoomMembership | null` (prunes and returns `null` if `now() >= expiresAt`)
    - `listMemberships(sessionId: string): StoredRoomMembership[]` (returns only unexpired memberships, pruning expired ones)
    - `removeMembership(sessionId: string, roomId: string): void` (scopes leave to that single room)
    - `revokeMember(roomId: string, memberId: string): void` (scopes kick/leave across all sessions holding that member)
    - `revokeRoom(roomId: string): void` (cleans up all sessions referencing a closed/expired room)
- Produces (`server/src/security/sessionCookie.ts`):
  - `export const BROWSER_SESSION_COOKIE = 'within_reason_browser';`
  - `SessionCookieSigner` additions:
    - `getBrowserSessionId(req: Request): string | null`
    - `setBrowserSessionCookie(req: Request, res: Response, sessionId: string): void` (HttpOnly, `SameSite=Lax`, `Path=/`, `Secure` when HTTPS)
    - `ensureBrowserSessionId(req: Request, res: Response, store: BrowserSessionStore): string`
    - `renewHostCookieIfValid(req: Request, res: Response): boolean` (verifies `within_reason_host`; if valid, re-issues cookie with fresh sliding Max-Age; returns `true`/`false`)
    - `clearHostCookie(req: Request, res: Response): void` (clears ONLY `within_reason_host`, leaving `within_reason_browser` intact!)
    - `clearLegacyRoomCookie(req: Request, res: Response): void` (expires old `within_reason_room` cookie)

- [ ] **Step 1: Write failing tests in `server/tests/browserSessionStore.test.ts` (TDD)**
  Cover:
  1. Storing memberships for Room A and Room B under one `sessionId`; leaving Room A leaves Room B intact.
  2. Strict 24-hour non-renewing deadline (`now` advancing): reading at 12h and 23h59m succeeds without extending `expiresAt`; reading at 24h00m01s returns `null` and prunes the entry (Review Focus #5).
  3. `revokeMember(roomId, memberId)` removes only that kicked member from that room across sessions without touching other rooms.
  4. `revokeRoom(roomId)` purges closed room from all browser sessions.
  5. `SessionCookieSigner`: `renewHostCookieIfValid` renews `within_reason_host` TTL on return visit; `clearHostCookie` clears only `within_reason_host` without clearing `within_reason_browser`; `clearLegacyRoomCookie` emits `Max-Age=0` for `within_reason_room`; tampered browser session cookie is rejected.
- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run server/tests/browserSessionStore.test.ts`
  Expected: FAIL.
- [ ] **Step 3: Implement `server/src/security/browserSessionStore.ts` and update `server/src/security/sessionCookie.ts`**
- [ ] **Step 4: Run tests to verify pass**
  Run: `npx vitest run server/tests/browserSessionStore.test.ts`
  Expected: PASS, output pristine.
- [ ] **Step 5: Commit**
  ```bash
  git add server/src/security/browserSessionStore.ts server/src/security/sessionCookie.ts server/tests/browserSessionStore.test.ts
  git commit -m "feat(security): add server-side BrowserSessionStore and sliding host cookie renewal"
  ```

---

### Task 5: Multi-Room HTTP/WS Server Integration, Live Auth & Admin Live Lobbies API

**Recommended Model:** `inherit` (high-integration server routes, WebSocket live authorization, synchronous reservation, and admin emergency controls)

**Files:**
- Modify: `server/src/index.ts`
- Modify: `server/src/archive/adminRoutes.ts`
- Modify: `server/tests/roomApi.test.ts`
- Modify: `server/tests/securityHardening.test.ts`
- Create: `server/tests/multiLobbyServer.test.ts`

**Interfaces:**
- Consumes: `RoomManager` (Task 2), `ServerPool` & `parseMultiLobbyConfig` & `createMatchRunnerController` (Task 3), `BrowserSessionStore` & `SessionCookieSigner` (Task 4).
- Produces (HTTP & WS API on `createServerApp`):
  - `ServerAppOptions` additions: `maxGameServers?: number`, `lobbyIdleTimeoutMinutes?: number`, `hostDisconnectGraceSeconds?: number`, `now?: () => number`, `roomAccessMaxAgeMs?: number`.
  - `GET /api/rooms` -> `200 PublicRoomsListResponse` (public allowlisted summaries + `capacity` + `memberships` for caller's valid browser session; clears legacy `within_reason_room` cookie if present; renews `within_reason_host` if valid).
  - `GET /api/capacity` -> `200 ServerCapacityInfo`.
  - `GET /api/auth/status` -> `{ authenticated: boolean; role: 'host' | 'none'; downloadsUnlocked: boolean; roomMemberships: Record<string, BrowserRoomMembershipSummary>; }` (keep `roomSession` optional/deprecated only if needed or migrate cleanly alongside web; renew `within_reason_host` if valid; clear legacy `within_reason_room`).
  - `POST /api/auth/logout` -> clears ONLY `within_reason_host` (locks room creation without dropping active room memberships).
  - `POST /api/rooms` & `POST /api/rooms/custom`: enforce creation secret/cookie; accept optional blank `passcode` and `title`; NEVER replace or close other rooms; register membership in `BrowserSessionStore` + set `within_reason_browser` cookie.
  - `POST /api/rooms/:id/join`: accept optional `passcode` (empty allowed when room has no passcode); register membership in `BrowserSessionStore` + set `within_reason_browser` cookie; allow spectating protected rooms only with valid passcode (same auth).
  - `POST /api/rooms/:id/leave`: authenticates member (token or browser session for `:id`), calls `roomManager.leaveRoom`, removes only that room from `BrowserSessionStore`, closes that member's sockets in `:id`, broadcasts updated `room_state` (including immediate host migration).
  - `DELETE /api/rooms/:id`: authenticates live **host** of `:id` (NOT creation cookie!), stops any active match first (waiting for process exit & port release), cleans `previewCache`, `BrowserSessionStore.revokeRoom`, closes room sockets with `1000` `'Lobby closed by host'`, deletes room.
  - `POST /api/rooms/:id/replay`: pre-upload auth middleware checks live room **host OR editor** (via token or browser session for `:id`) BEFORE `multer` parses bytes — works WITHOUT creation secret, rejects non-editor/other-room users with `403`/`401` before buffering bytes!
  - Room-scoped REST (`GET /api/rooms/:id`, `/launch`, `/preview`, `/minimap`, `/maps/:file`, `/mutators/:mutatorFile`): resolve token from query/Bearer OR `BrowserSessionStore.getMembership(sessionId, roomId)` (fixing the `extractToken` empty-string bug); enforce 24h expiry; `GET /api/rooms/:id/launch` rejects premature requests with `409 MATCH_NOT_ACTIVE` and returns the active attempt's reserved `hostPort`.
  - `GET /downloads/:filename` and `/api/catalog/*`: allow valid host cookie/header OR any unexpired membership in `BrowserSessionStore` OR explicit `?room=<id>&token=<t>` (remove `getActiveRoomId()` fallback!).
  - WebSocket `/ws?room=<id>&token=<t>` (also allowing `token` omitted when valid browser session cookie holds membership for `room`):
    - Validate 24h expiry on upgrade.
    - Drop stale `client.isHost`; check `roomManager.getMemberRole(roomId, memberId)` live on EVERY message (`start_match`/`force_start`/`stop_match`/`kick_member`/`grant_edit_access`/`revoke_edit_access`/`close_room` require live `isHost`; config/slot-move/replay actions require live `isHost || isEditor`).
    - On `start_match`: re-check live host, room state, readiness; synchronously `pool.reserve(roomId)` + `roomManager.beginMatchAttempt(roomId, port, attemptId)` + mark `WAITING_FOR_CLIENTS` BEFORE any async work; if `pool.reserve` returns `null`, send `error` `{ code: 'SERVER_POOL_FULL', message: 'All game servers are currently in use. Waiting for available game server.' }` without changing room settings; guard `emitStatus`, `emitTelemetry`, `onMatchArchived`, and `onCleanupComplete` by `attemptId` so stale callbacks are ignored!
    - Handle `grant_edit_access`, `revoke_edit_access`, `leave_room`, `close_room`.
    - Wire `onRoomExpired` to clean up `previewCache`, `BrowserSessionStore.revokeRoom`, and close any remaining sockets.
  - `close()` on `ServerApp`: calls `matchController.stopAllMatches()`, `roomManager.dispose()`, closes WS & HTTP server.
  - `server/src/archive/adminRoutes.ts`:
    - Fix `authenticateRoomMemberOrHost`: remove `sessionSigner.hasValidHostCookie(req)` bypass; authenticate strictly via room member token or `BrowserSessionStore.getMembership(sessionId, roomId)` (Review Focus #5).
    - Pass `roomId` into `roomManager.updateCompletedMatchReportNote(roomId, ...)`.
    - Add admin-only routes (behind `requireAdminAuth`): `GET /api/admin/rooms` (`AdminLiveRoomsResponse`, including `replayBufferBytes` from `roomManager.getReplayMemoryBytes()`), `POST /api/admin/rooms/:id/stop`, `DELETE /api/admin/rooms/:id`. Bound `previewCache` growth (evict on room close/expiry and cap entries).

- [ ] **Step 1: Write failing integration tests in `server/tests/multiLobbyServer.test.ts` (TDD)**
  Cover:
  1. Creating Room A and Room B concurrently leaves A's sockets, downloads, active match, and reports completely intact when B is created, updated, or closed.
  2. Public `GET /api/rooms` allowlist: shows only host name and human count (no AI/spectators, no tokens, passcodes, chat, or roster); `GET /api/capacity` reflects live `inUse`/`available`.
  3. Simultaneous `start_match` across 2 rooms with `maxGameServers=1`: exactly one reserves port 8452 and starts; the second gets `SERVER_POOL_FULL` with settings intact; stopping/finishing room 1 releases port 8452 once and room 2 can start; double-clicking `start_match` on one room is rejected cleanly without leaking a port; stale callbacks from attempt #1 are ignored during rematch #2 (Review Focus #1).
  4. Premature `GET /api/rooms/:id/launch` while `IDLE` returns `409`; active match returns its assigned port (`8452` for room 1, `8453` for room 2).
  5. Live permissions: promoted host (with NO creation secret!) can start match and replace replay via `POST /api/rooms/:id/replay`; Editor can edit map/options and replace replay, CANNOT `start_match` even by direct WS message; revoking editor takes effect immediately on already-open WS; creation-secret holder has NO host/editor/interview control over another person's room (Review Focus #5).
  6. Multi-room browser session: joining Room A and Room B with same cookieJar keeps both memberships; leaving Room A preserves Room B; 24h expiry rejects REST, WS, and `/launch` without killing an active match (Review Focus #5).
  7. Admin routes: `GET /api/admin/rooms` returns capacity, rooms, process counts, system CPU/RAM; `POST /api/admin/rooms/:id/stop` and `DELETE /api/admin/rooms/:id` require admin auth and terminate only the targeted room without affecting other rooms.
  8. `app.close()` stops all running matches across multiple rooms and releases all reservations.
- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run server/tests/multiLobbyServer.test.ts`
  Expected: FAIL.
- [ ] **Step 3: Implement changes in `server/src/index.ts` and `server/src/archive/adminRoutes.ts`, and update obsolete singleton assertions in `server/tests/roomApi.test.ts` and `server/tests/securityHardening.test.ts`**
  Update `server/src/index.ts` CLI entrypoint to parse `BAR_HOST_PORT`, `WITHIN_REASON_MAX_GAME_SERVERS`, `WITHIN_REASON_LOBBY_IDLE_TIMEOUT_MINUTES`, and `WITHIN_REASON_HOST_DISCONNECT_GRACE_SECONDS` via `parseMultiLobbyConfig(process.env)` at startup.
- [ ] **Step 4: Run full server test suite**
  Run: `npx vitest run server/tests/`
  Expected: All server tests PASS, output pristine.
- [ ] **Step 5: Commit**
  ```bash
  git add server/src/index.ts server/src/archive/adminRoutes.ts server/tests/multiLobbyServer.test.ts server/tests/roomApi.test.ts server/tests/securityHardening.test.ts
  git commit -m "feat(server): wire multi-lobby routes, server pool, live WS auth, and admin live rooms"
  ```

---

### Task 6: Frontend Preferences, API Client, Room Browser, First-Visit Flow & Create Lobby Modal

**Recommended Model:** `inherit` (routing, accessible modals, live-refresh DOM stability, and `Standard` rename)

**Files:**
- Modify: `web/src/cookies.ts`
- Modify: `web/src/api.ts`
- Create: `web/src/components/RoomBrowser.ts`
- Modify: `web/src/components/CreateRoom.ts`
- Modify: `web/src/main.ts`
- Modify: `web/src/styles.css`
- Modify: `web/tests/cookies.test.ts`
- Modify: `web/tests/api.test.ts`
- Create: `web/tests/roomBrowser.test.ts`

**Interfaces:**
- Consumes: Task 1 shared types (`PublicRoomSummary`, `PublicRoomsListResponse`, `ServerCapacityInfo`, `BrowserRoomMembershipSummary`), Task 5 HTTP/WS endpoints.
- Produces:
  - `web/src/cookies.ts`:
    - `getSavedPlayerName(): string` (reads `localStorage['within_reason_player_name']`; if absent, migrates valid legacy `within_reason_player_name` cookie with 32-char sanitization; falls back cleanly to in-memory variable if `localStorage` throws)
    - `savePlayerName(name: string): string` (sanitizes to 32-char rules, writes `localStorage` with in-memory fallback, expires legacy cookies)
    - `clearLegacyPasscodeCookie(): void` (clears `within_reason_room_passcode` on init/migration)
  - `web/src/api.ts`:
    - `fetchPublicRooms(): Promise<PublicRoomsListResponse>`
    - `fetchCapacity(): Promise<ServerCapacityInfo>`
    - `leaveRoom(roomId: string, token?: string): Promise<void>`
    - `closeRoom(roomId: string, token?: string): Promise<void>`
    - `createRoom` / `createCustomRoom` / `joinRoom`: `passcode?: string` (optional, blank default), `title?: string` on `createRoom` too.
    - `RoomSocketClient`: methods `grantEditAccess(targetMemberId)`, `revokeEditAccess(targetMemberId)`, `leaveRoom()`, `closeRoom()`, plus optional token when cookie session is active.
    - Admin API methods: `fetchAdminLiveRooms()`, `adminStopRoom(roomId)`, `adminCloseRoom(roomId)`.
  - `web/src/components/RoomBrowser.ts`:
    - `export class RoomBrowserView`:
      - Renders top bar controls: **Change name** button, **Unlock room creation** (or **Lock room creation** when unlocked), and **Create lobby** above the lobby list when unlocked.
      - Separate capacity banner (`X of Y game servers in use` / `All Y game servers in use`).
      - Renders lobby list (desktop table + responsive mobile cards) with columns: Lobby (🔒 if `hasPasscode`), Mode (`Standard` / `Tower Defense` / `MOBA` / `Resume Replay`), Map, Host, Players (`humanPlayerCount`), Status (`Waiting`, `In game`, `Waiting for server`, etc.), Action (`Join`, `Spectate`, `Rejoin`, or disabled with reason).
      - Empty, loading, and error+retry states.
      - Background refresh (`10s` interval + `visibilitychange` + manual refresh) updates ONLY the `#room-browser-list-region` and `#room-browser-capacity-region` containers — NEVER re-renders or closes an open Name, Host Unlock, Passcode, or Create Lobby modal (Review Focus #4).
      - Accessible modals (`role="dialog"`, `aria-modal="true"`, `Escape` closes, restores focus on close, distinct element IDs).
  - `web/src/components/CreateRoom.ts`:
    - Accessible modal-ready creation flow preserving all 4 modes' initial options (`Standard`, `MOBA`, `Tower Defense`, `Resume Replay`), using saved player name automatically, optional blank passcode, title input on all 4 modes, and renaming `"Custom Game"` / `"New Custom Game"` / `"Create Custom Lobby"` -> `"Standard"` / `"Create Standard Lobby"`.
  - `web/src/main.ts`:
    - First visit to `/` or `/room/<id>` prompts for player name immediately before entering browser or intended room.
    - Returning visit to `/` ALWAYS lands in `RoomBrowserView` (never forces user back into last room).
    - `/room/<id>` restores membership via browser session cookie (or joins open room directly, or prompts passcode for protected room); reloading `/room/<id>` restores that room.
    - Remove `isHost` authority caching from `sessionStorage` — derive live `isHost` and `isEditor` from `roomState.members.find(m => m.memberId === currentMemberId)` on every state push!
    - Add **Close lobby** (host-only, inline confirm if match active) and **Leave** (`leaveRoom` API) returning to `/`.
    - Rename `"CUSTOM LOBBY"` header badge to `"STANDARD"` for standard mode.

- [ ] **Step 1: Write failing tests in `web/tests/roomBrowser.test.ts` and update `web/tests/cookies.test.ts` + `web/tests/api.test.ts` (TDD)**
  Cover:
  1. `cookies.ts`: migrates legacy `within_reason_player_name` cookie into `localStorage` (32-char sanitized), clears `within_reason_room_passcode`, works when `localStorage.setItem` throws `SecurityError`.
  2. `RoomBrowserView`: first-visit name prompt blocks until valid name; returning visitor sees capacity separate from lobbies, empty/loading/retry states, 🔒 padlock on protected rooms, `Join` / `Spectate` / `Rejoin` / disabled-with-reason buttons, and `Standard` mode label (no `"Custom Game"`).
  3. Live refresh during open modal: while Passcode modal or Create Lobby modal is open and user has typed into an input, firing a 10-second poll updates the background room list WITHOUT closing the modal, clearing the input value, or stealing `document.activeElement` (Review Focus #4).
  4. Keyboard navigation: `Escape` closes modals and restores trigger focus.
  5. Host unlock (`Unlock room creation` -> `Create lobby` + `Lock room creation`), Create Lobby modal preserves Standard / MOBA / Tower Defense / Resume Replay options with blank-by-default passcode and auto-filled saved name.
  6. Deep link `/room/<id>`: collects missing name first, then enters open room or prompts passcode for protected room; visiting `/` never auto-redirects into a previous room.
- [ ] **Step 2: Run tests to verify they fail**
  Run: `npx vitest run web/tests/cookies.test.ts web/tests/api.test.ts web/tests/roomBrowser.test.ts`
  Expected: FAIL.
- [ ] **Step 3: Implement `cookies.ts`, `api.ts`, `RoomBrowser.ts`, `CreateRoom.ts`, `main.ts`, and responsive styles in `styles.css`**
- [ ] **Step 4: Run tests to verify pass**
  Run: `npx vitest run web/tests/cookies.test.ts web/tests/api.test.ts web/tests/roomBrowser.test.ts`
  Expected: PASS, output pristine.
- [ ] **Step 5: Commit**
  ```bash
  git add web/src/cookies.ts web/src/api.ts web/src/components/RoomBrowser.ts web/src/components/CreateRoom.ts web/src/main.ts web/src/styles.css web/tests/cookies.test.ts web/tests/api.test.ts web/tests/roomBrowser.test.ts
  git commit -m "feat(web): add room browser, first-visit name flow, create modal, and Standard naming"
  ```

---

### Task 7: Frontend Role Permissions (`Host` vs `Editor` vs `Player`), Capacity Polling & Second-Launch Warning

**Recommended Model:** `inherit` (coordinates `RosterBoard`, `LaunchPanel`, `MapAndBoxesPanel`, `ModOptionsPanel`, `TimelinePicker`, `ReplayPreview`)

**Files:**
- Modify: `web/src/rosterLogic.ts`
- Modify: `web/src/components/RosterBoard.ts`
- Modify: `web/src/components/LaunchPanel.ts`
- Modify: `web/src/components/MapAndBoxesPanel.ts`
- Modify: `web/src/components/ModOptionsPanel.ts`
- Modify: `web/src/components/TimelinePicker.ts`
- Modify: `web/src/components/ReplayPreview.ts`
- Modify: `web/src/main.ts`
- Modify: `web/tests/roster.test.ts`
- Modify: `web/tests/customLobby.test.ts`
- Modify: `web/tests/tdLobby.test.ts`

**Interfaces:**
- Consumes: Task 1 `RoomMember.isEditor`, `ServerCapacityInfo`, Task 6 `fetchCapacity` & `RoomSocketClient.grantEditAccess` / `revokeEditAccess`.
- Produces:
  - `RosterBoardProps` additions: `onGrantEditAccess?: (memberId: string) => void; onRevokeEditAccess?: (memberId: string) => void;`
  - `RosterBoard.render(state, currentMemberId, isHost, isEditor = false)` (derives `canEdit = isHost || isEditor`):
    - Renders visible `EDITOR` badge on every editor member across seated slot cards, spectators, and unseated members section (Review Focus #3).
    - Renders host-only **Grant edit access** / **Revoke edit access** button on every non-host member (seated, spectator, and unseated).
    - Enables team moves, bot management, resource bonuses, balance, drag-and-drop, and unclaiming other players for `canEdit`; keeps **Kick** strictly `isHost`.
  - `MapAndBoxesPanel.render(..., canEdit)`, `ModOptionsPanel.render(..., canEdit)`, `TimelinePicker.render(..., canEdit)`, `ReplayPreview.render(..., canEdit)`: accept `canEdit` (`isHost || isEditor`) so editors have full setup control while respecting active-match locks.
  - `LaunchPanelProps` additions: `fetchCapacity?: () => Promise<ServerCapacityInfo>; onGrantEditAccess?: (memberId: string) => void; onRevokeEditAccess?: (memberId: string) => void; onCloseLobby?: () => void;`
  - `LaunchPanel`:
    - Polls `fetchCapacity()` every **10 seconds** while `!activeMatch` and on `visibilitychange` (cleans up interval on `destroy()`).
    - When `capacity.available === 0`, disables **Start match** with `"Waiting for available game server"` while keeping Ready and all lobby setup controls usable; re-enables automatically when capacity frees up and readiness passes.
    - Keeps **Start match**, **Force Start**, **Stop Match**, **Kick**, and **Close lobby** strictly `isHost`.
    - Tracks recent/active local launch via `localStorage` (`within_reason_active_launch`) + `BroadcastChannel` (if available) and displays an inline warning/confirmation before triggering a second `within-reason://join` launch when an existing active launch is detected.
  - Rename remaining `"Custom Match"` fallback in `MapAndBoxesPanel.ts:492` -> `"Standard Match"`.

- [ ] **Step 1: Write/update failing tests in `web/tests/roster.test.ts`, `web/tests/customLobby.test.ts`, and `web/tests/tdLobby.test.ts` (TDD)**
  Cover:
  1. Editor (`isHost: false, isEditor: true`) can edit map/boxes/options/custom-units/bots/teams/replay-position and move other players, CANNOT start/force-start/stop, kick, grant/revoke edit, or close lobby.
  2. Host sees **Grant edit access** / **Revoke edit access** on seated, spectator, AND unseated non-host members; `EDITOR` badge displays on editors (Review Focus #3).
  3. `LaunchPanel` 10-second capacity polling with `vi.useFakeTimers()`: disables **Start match** with `"Waiting for available game server"` when `available === 0`, keeps Ready usable, re-enables after next 10s poll or `visibilitychange` when `available >= 1`.
  4. Second-launch detection warns before triggering a second `within-reason://join` launch when another launch is active.
  5. Update obsolete `"Custom Game"` / mandatory-passcode assertions in `customLobby.test.ts` and `tdLobby.test.ts` to match `"Standard"` and optional blank passcodes.
- [ ] **Step 2: Run web tests to verify failures**
  Run: `npx vitest run web/tests/roster.test.ts web/tests/customLobby.test.ts web/tests/tdLobby.test.ts`
  Expected: FAIL.
- [ ] **Step 3: Implement role threading, roster controls, capacity polling, and second-launch warning across the components**
- [ ] **Step 4: Run full web test suite**
  Run: `npx vitest run web/tests/`
  Expected: All web tests PASS, output pristine.
- [ ] **Step 5: Commit**
  ```bash
  git add web/src/rosterLogic.ts web/src/components/ web/src/main.ts web/tests/
  git commit -m "feat(web): add Editor role permissions, 10s capacity polling, and launch warning"
  ```

---

### Task 8: Admin Live Lobbies Portal & Deployment Configuration / Docs

**Recommended Model:** `flash` (well-scoped AdminPortal section + Docker/Compose/docs + focused tests)

**Files:**
- Modify: `web/src/components/AdminPortal.ts`
- Modify: `web/src/admin-interview.css`
- Modify: `web/tests/adminAndInterview.test.ts`
- Modify: `docker-compose.yml`
- Modify: `README.md`
- Modify: `docs/UNRAID_DEPLOY.md`

**Interfaces:**
- Consumes: Task 1 `AdminLiveRoomsResponse`, `AdminLiveRoomSummary`, `AdminSystemStats`; Task 6 `fetchAdminLiveRooms`, `adminStopRoom`, `adminCloseRoom`.
- Produces:
  - Live Lobbies panel/section in `AdminPortal` (rendered after admin authentication, auto-refreshable):
    - Displays server pool capacity (`inUse / total`), waiting room count, host CPU count / 1m load / RAM usage / Node RSS.
    - Lists every live & waiting room with title, mode (`Standard`/`MOBA`/`TD`/`Resume`), host, players/connected, status, assigned port, match duration, process count.
    - Emergency **Stop Match** (when active) and **Close Lobby** buttons with inline confirmation, calling `adminStopRoom` / `adminCloseRoom` and refreshing the live list without touching other rooms.
  - Updated `docker-compose.yml`, `README.md`, and `docs/UNRAID_DEPLOY.md` documenting `WITHIN_REASON_MAX_GAME_SERVERS` (default `1`, example `5` using UDP `8452–8456`, noting `8452–8460` headroom), `WITHIN_REASON_LOBBY_IDLE_TIMEOUT_MINUTES` (`15`), `WITHIN_REASON_HOST_DISCONNECT_GRACE_SECONDS` (`60`), and UDP range port-forwarding guidance.

- [ ] **Step 1: Write failing tests in `web/tests/adminAndInterview.test.ts` (TDD)**
  Cover:
  1. `AdminPortal` fetches and renders Live Lobbies capacity, system CPU/RAM strip, waiting & active rooms with duration, port, and process counts.
  2. Clicking emergency **Stop Match** or **Close Lobby** prompts confirmation, invokes `POST /api/admin/rooms/:id/stop` or `DELETE /api/admin/rooms/:id`, and refreshes the live list.
- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run web/tests/adminAndInterview.test.ts`
  Expected: FAIL.
- [ ] **Step 3: Implement Live Lobbies in `web/src/components/AdminPortal.ts` + CSS and update `docker-compose.yml`, `README.md`, and `docs/UNRAID_DEPLOY.md`**
- [ ] **Step 4: Run tests and full typecheck/build**
  Run: `npx vitest run web/tests/adminAndInterview.test.ts && npm run typecheck && npm run build`
  Expected: PASS, output pristine.
- [ ] **Step 5: Commit**
  ```bash
  git add web/src/components/AdminPortal.ts web/src/admin-interview.css web/tests/adminAndInterview.test.ts docker-compose.yml README.md docs/UNRAID_DEPLOY.md
  git commit -m "feat(admin,docs): add Admin Live Lobbies monitor/controls and multi-server deploy docs"
  ```

---

### Task 9: Isolated Headless Recoil Multi-Match Verification & Full Acceptance Suite

**Recommended Model:** `inherit` (real Recoil engine harness + full-repo acceptance verification)

**Files:**
- Create: `scripts/verify-multi-lobby.mjs`
- Modify: `package.json` (add `"verify:multi-lobby": "node scripts/verify-multi-lobby.mjs"`)

**Interfaces:**
- Consumes: Built `server/dist` (`createServerApp`), local Recoil binaries (`spring-dedicated`, `spring-headless`) running strictly with `--isolation-dir` / `--write-dir` under `.test-sandbox/multi-lobby-verify/`.
- Produces: Automated multi-match verifier that starts concurrent matches across distinct pool ports (mixing Standard, MOBA, Tower Defense, and replay resume where fixtures exist), verifies distinct UDP ports in `GET /api/rooms/:id/launch`, verifies spectators reach the right match, verifies demos/interviews/telemetry archive under each match's own `roomId`/`matchId`, stops matches cleanly, confirms every port reservation returns exactly once, and confirms zero stray child processes remain.

- [ ] **Step 1: Run full static, unit, and build checks**
  Run: `npm run typecheck && npm run build && npm test`
  Expected: All test files pass, 0 failures, pristine output.
- [ ] **Step 2: Write `scripts/verify-multi-lobby.mjs` and register `verify:multi-lobby` in `package.json`**
  Strictly isolate all Recoil writes under `.test-sandbox/multi-lobby-verify/` (never touch local BAR installation). Support graceful skip/clear message only if local BAR binaries are absent, and run real multi-match verification when present.
- [ ] **Step 3: Run `npm run verify:multi-lobby` and verify zero lingering processes**
  Run: `npm run verify:multi-lobby`
  Expected: PASS with logged port assignments, archived match IDs per room, and 0 stray processes.
- [ ] **Step 4: Commit**
  ```bash
  git add scripts/verify-multi-lobby.mjs package.json
  git commit -m "test(e2e): add isolated headless Recoil multi-lobby concurrent verification script"
  ```

---

### Task 10: Deploy to Unraid NAS (`nas`) & Benchmark 3, 4, and 5 Concurrent Games

**Recommended Model:** `inherit` (coordinator + `browser` subagent on `flash` for Unraid WebGUI deployment)

**Files:**
- Modify: `docs/MULTI_LOBBY_PLAN.md` (update status & record measured Ryzen 7 5800X benchmark results and chosen production `WITHIN_REASON_MAX_GAME_SERVERS`)

**Interfaces:**
- Consumes: Final whole-branch-reviewed code, GitHub Actions GHCR image (`ghcr.io/mawoodmain/within-reason:latest`), Unraid WebGUI on `nas` (logged in via browser), router UDP forwarding `8452–8460`.
- Produces: Live deployed multi-lobby server on `play.example.com` with benchmarked `WITHIN_REASON_MAX_GAME_SERVERS` (starting at 3, testing 4 and 5 including AI-heavy games, recording CPU, peak RAM, simulation speed, join latency, and impact on host workloads, then locking in the highest stable count with headroom).

- [ ] **Step 1: Confirm branch merge / push strategy and trigger GHCR build**
  Merge/push the verified implementation (per user's approval) so GitHub Actions builds `ghcr.io/mawoodmain/within-reason:latest` (or deploy via Unraid container update once published).
- [ ] **Step 2: Update `within-reason` container on Unraid (`nas`) via browser subagent**
  Pull updated image, configure `WITHIN_REASON_MAX_GAME_SERVERS=3`, `WITHIN_REASON_LOBBY_IDLE_TIMEOUT_MINUTES=15`, `WITHIN_REASON_HOST_DISCONNECT_GRACE_SECONDS=60` (keeping `BAR_HOST_PORT=8452`, `PORT=8453`), verify `https://play.example.com` Room Browser, Admin Live Lobbies, and `GET /api/capacity`.
- [ ] **Step 3: Run progressive load benchmarks (3, 4, and 5 concurrent games including AI-heavy matches)**
  Measure and record CPU load, peak memory, simulation speed, join latency, and impact on normal NAS workloads via `/api/admin/rooms` and Unraid dashboard. Set `WITHIN_REASON_MAX_GAME_SERVERS` to the highest stable count with safe headroom.
- [ ] **Step 4: Record measured results and mark `docs/MULTI_LOBBY_PLAN.md` implemented**
  ```bash
  git add docs/MULTI_LOBBY_PLAN.md
  git commit -m "docs: record multi-lobby NAS benchmark results and mark rollout complete"
  ```
