# Phase 2: Replay Analyzer, Lobby Server, AI Pool & Web UI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a Node/TypeScript lobby server and browser UI that parses `.sdfz` replays in <100ms, lets friends join a passcode-protected room and visually claim/swap original player slots (or assign `BARb` AI / `/take`), orchestrates patched `spring-dedicated` + a sharded `spring-headless` AI worker pool, and serves one-click `bar-resume://` launch payloads.

**Architecture:** Clean Node/TypeScript monorepo workspace under `server/` (Express/Fastify + `ws` WebSocket) and `web/` (Vite + TypeScript frontend) sharing types in `shared/`. Replay analysis runs purely in TypeScript over decompressed `.sdfz` streams with no server-side engine simulation required. Process orchestration spawns one active `spring-dedicated` + `ceil(numAIs / maxAIsPerWorker)` `spring-headless` workers in isolated temp dirs.

**Tech Stack:** Node.js 20+, TypeScript, Vitest, Express (or Fastify), `ws`, Vite (minimal vanilla/Preact/React TS UI).

**Spec:** `docs/superpowers/specs/2026-12-17-bar-resume-design.md`  
**Depends On:** Phase 1 (`engine-patch/build/spring-dedicated`, `ai-worker/LuaUI/Widgets/bar_resume_ai_worker.lua`)

## Global Constraints
- Single active match at a time on the host's port-forwarded Linux PC (1 HTTP/WS port + 1 UDP port).
- Port-forward hardening: room passcode + host secret, `.sdfz` upload size limit (default 50 MB), SSRF allowlist for public BAR replay URLs (`api.bar-rts.com`, `storage.uk.cloud.ovh.net`, `beyondallreason.info` — reject private IPs/non-HTTPS).
- Fast packet-stream replay analysis (<100ms): emit `active` / `resigned` / `disconnected` / `spectator` + `lastCommandFrame` hint at any timestamp `T`.
- Unrestricted player/`BARb` combos via sharded `spring-headless` worker pool (`maxAIsPerWorker = 4` default).
- Never modify the host's BAR install dir; read BAR assets read-only when running `spring-headless` AI workers.
- Update `docs/DEV_NOTEBOOK.md` (with UTC timestamps) and `HANDOFF.md` on completion.

## Review Focus
- **SSRF / malicious URL fetch:** Submitting `http://127.0.0.1/...`, `file://...`, or a redirect to a private IP when fetching a public BAR replay URL must be rejected before connecting. (Pinned in Task 2.)
- **Oversized / corrupt / gzip-bomb `.sdfz`:** Uploading a truncated file, non-demo gzip, or gzip bomb expanding past a safe limit (e.g., 256 MB uncompressed) must return a clean 400 error without crashing the Node server. (Pinned in Task 1 & Task 2.)
- **Timestamp clamped past game end or before frame 0:** Selecting `T = 0` or `T >= totalGameSeconds` must clamp cleanly and reject invalid ranges. (Pinned in Task 1.)
- **Zombie `spring-dedicated` / `spring-headless` processes:** Canceling a room, server crash, or match end must cleanly SIGTERM/SIGKILL child processes and wipe temporary per-match dirs so the UDP port is always freed. (Pinned in Task 3.)
- **Slot race conditions & passcode enforcement:** Two friends clicking "Claim Slot 3" simultaneously must serialize cleanly (one wins, one gets a conflict); unauthenticated clients must never receive `launch` passwords or mutate room state. (Pinned in Task 2.)

---

## File Structure

- Create: `shared/src/types.ts` — shared TypeScript interfaces (`ReplaySummary`, `ReplayPlayerStatus`, `RoomState`, `SlotAssignment`, `ResumeConfigJson`, `LaunchPayload`, WebSocket messages)
- Create: `server/src/analyzer/sdfzParser.ts` — pure-TS `.sdfz` header, `script.txt`, and packet stream parser (with safe decompression cap)
- Create: `server/src/analyzer/timeline.ts` — evaluates per-player status (`active`, `resigned`, `disconnected`, `spectator`, `lastCommandFrame`) at any `targetFrame` in <100ms
- Create: `server/src/security/urlGuard.ts` — allowlist + DNS/IP private-range SSRF guard for fetching public BAR replay URLs
- Create: `server/src/rooms/roomManager.ts` — single-active-room state machine, passcode/host-token auth, atomic slot claiming, `resume.json` + `LaunchPayload` generation
- Create: `server/src/orchestrator/matchRunner.ts` — spawns/monitors patched `spring-dedicated` + sharded `spring-headless` AI worker pool, parses `[BarResume] STATE=...` stdout events, tears down cleanly on exit/abort
- Create: `server/src/index.ts` — HTTP API + WebSocket server + static serving of built `web/` bundle
- Create: `web/src/` — clean browser Lobby UI (Create Room / Upload `.sdfz` or BAR URL, Timestamp Slider with live roster status, Team/Slot Claim & AI/`/take` grid, Live Catch-Up Status bar, One-Click `bar-resume://` Launch button + CLI fallback copy box)
- Test: `server/tests/*.test.ts` — Vitest unit & integration tests (including live E2E test against Phase 1's `spring-dedicated`!)

---

### Task 1: Shared Types & Pure-TS `.sdfz` Replay Analyzer

**Files:**
- Create: `package.json`, `tsconfig.base.json`, `shared/src/types.ts`
- Create: `server/src/analyzer/sdfzParser.ts`, `server/src/analyzer/timeline.ts`
- Test: `server/tests/analyzer.test.ts`

**Interfaces:**
- Produces:
  - `parseSdfzBuffer(gzBuffer: Buffer, maxDecompressedBytes?: number): ParsedReplay`
  - `analyzeAtFrame(replay: ParsedReplay, targetFrame: number): ReplaySnapshotAtFrame` (returns `players: ReplayPlayerStatus[]`, `maxPlayerNumSeen: number`, `totalFrames: number`)

- [ ] **Step 1: Write failing tests in `server/tests/analyzer.test.ts`**
  - Parses copied real local `2026.09.03` `.sdfz` fixture in `< 250ms` (and subsequent `analyzeAtFrame` calls in `< 20ms`).
  - Extracts exact `engineVersion` (`"2026.09.03"`), `mapName`, `gameType`, `players`, `teams`, `allyTeams`, `totalFrames` (counting `KEYFRAME`/`NEWFRAME`, ignoring pre-game `modGameTime`).
  - Correctly flags `spectator`, `resigned` (`NETMSG_TEAM` die/giveaway), `disconnected` (`NETMSG_PLAYERLEFT` without return), `active`, and accurate `lastCommandFrame`.
  - Rejects corrupt gzip, non-`spring demofile` magic, and oversized decompression payloads cleanly with typed `InvalidReplayError`.
  - Clamps/validates `targetFrame` bounds (`1 <= targetFrame < totalFrames`).

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- server/tests/analyzer.test.ts`  
Expected: FAIL

- [ ] **Step 3: Implement `shared/src/types.ts`, `sdfzParser.ts`, and `timeline.ts`**
  - Implement streaming `zlib.createGunzip()` with hard byte limit (default 256 MB) to prevent gzip bombs.
  - Parse Spring TDF `script.txt` (`[section] { key=value; }`) and single-pass packet index (`KEYFRAME`/`NEWFRAME`, `COMMAND`, `TEAM`, `PLAYERLEFT`, `CREATE_NEWPLAYER`).

- [ ] **Step 4: Run tests to verify PASS**

Run: `npm test -- server/tests/analyzer.test.ts`  
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add package.json tsconfig.base.json shared/ server/src/analyzer/ server/tests/analyzer.test.ts
git commit -m "feat(phase2): add shared types and pure-TS sdfz replay analyzer"
```

---

### Task 2: Lobby Room Manager, Passcode Auth, URL Guard & HTTP/WS API

**Files:**
- Create: `server/src/security/urlGuard.ts`
- Create: `server/src/rooms/roomManager.ts`
- Create: `server/src/index.ts`
- Test: `server/tests/urlGuard.test.ts`, `server/tests/roomApi.test.ts`

**Interfaces:**
- Consumes: `parseSdfzBuffer`, `analyzeAtFrame` (Task 1)
- Produces:
  - HTTP Endpoints:
    - `POST /api/rooms` (host secret + multipart `.sdfz` upload or `{ replayUrl, passcode }`) -> `{ roomId, hostToken }`
    - `POST /api/rooms/:id/join` (`{ passcode, displayName }`) -> `{ memberId, joinToken }`
    - `GET /api/rooms/:id/launch?token=<joinToken>` -> `LaunchPayload` (exact contract consumed by Phase 3 launcher!)
  - WebSocket `/ws?room=<id>&token=<joinToken>`:
    - Client -> Server: `set_timestamp`, `claim_slot`, `unclaim_slot`, `set_slot_mode` (`ai` | `unclaimed`, `aiOptions`), `set_ready`, `start_match`, `stop_match`
    - Server -> Client: `room_state`, `match_status`, `error`

- [ ] **Step 1: Write failing tests in `server/tests/urlGuard.test.ts` and `server/tests/roomApi.test.ts`**
  - `urlGuard`: accepts `https://api.bar-rts.com/...` and BAR replay storage hosts; rejects `http://127.0.0.1`, `http://169.254.169.254`, `file://`, non-allowlisted domains, and redirects to private IPs.
  - `roomApi`: enforces host secret on create, enforces room passcode on join, handles concurrent `claim_slot` races atomically (only 1 wins), rejects `GET /launch` with invalid token, generates valid `ResumeConfigJson` with non-colliding `aiWorkers` `playerNum`s (`> maxPlayerNumSeen`) sharded at `maxAIsPerWorker = 4`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test -- server/tests/urlGuard.test.ts server/tests/roomApi.test.ts`  
Expected: FAIL

- [ ] **Step 3: Implement `urlGuard.ts`, `roomManager.ts`, and `server/src/index.ts`**

- [ ] **Step 4: Run tests to verify PASS**

Run: `npm test -- server/tests/urlGuard.test.ts server/tests/roomApi.test.ts`  
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add server/src/security/ server/src/rooms/ server/src/index.ts server/tests/urlGuard.test.ts server/tests/roomApi.test.ts
git commit -m "feat(phase2): add passcode-protected lobby API, WebSocket room manager, and SSRF guard"
```

---

### Task 3: Match Orchestrator (`spring-dedicated` + Sharded `spring-headless` AI Pool)

**Files:**
- Create: `server/src/orchestrator/matchRunner.ts`
- Modify: `server/src/index.ts` (connect `start_match` / `stop_match` to `MatchRunner` and broadcast `match_status` over WebSocket)
- Test: `server/tests/matchRunner.test.ts`

**Interfaces:**
- Consumes: `ResumeConfigJson` (Task 2), `engine-patch/build/spring-dedicated` & `ai-worker/LuaUI/Widgets/bar_resume_ai_worker.lua` (Phase 1)
- Produces:
  - `class MatchRunner extends EventEmitter`: `start(config: MatchStartOptions): Promise<void>`, `stop(): Promise<void>`, emits `state` (`WAITING_FOR_CLIENTS` | `REPLAYING_DEMO` | `SYNC_BARRIER` | `LIVE` | `STOPPED` | `ERROR`)

- [ ] **Step 1: Write failing test `server/tests/matchRunner.test.ts`**
  - Starts a real match via `MatchRunner` with 1 test headless human client + 5 AI slots (verifying `MatchRunner` automatically shards into **2** `spring-headless` workers: 4 + 1 AIs).
  - Asserts state transitions `WAITING_FOR_CLIENTS -> REPLAYING_DEMO -> SYNC_BARRIER -> LIVE`.
  - Calls `stop()` and asserts zero surviving child processes (`spring-dedicated` and `spring-headless`) and cleanup of temporary per-match dir.

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- server/tests/matchRunner.test.ts`  
Expected: FAIL

- [ ] **Step 3: Implement `server/src/orchestrator/matchRunner.ts` and wire into `server/src/index.ts`**
  - Creates isolated temp dir per match, writes `resume.json` and per-worker `bar_resume_worker.json` + symlinks `bar_resume_ai_worker.lua` + read-only BAR asset symlinks.
  - Parses `[BarResume] STATE=...` lines from `spring-dedicated` stdout and forwards live progress to WebSocket clients.
  - Registers `SIGINT`/`SIGTERM` cleanup hooks so no orphan Recoil processes survive server exit.

- [ ] **Step 4: Run test to verify PASS**

Run: `npm test -- server/tests/matchRunner.test.ts`  
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add server/src/orchestrator/ server/src/index.ts server/tests/matchRunner.test.ts
git commit -m "feat(phase2): add MatchRunner orchestrating patched spring-dedicated and sharded AI pool"
```

---

### Task 4: Web Lobby Frontend UI

**Files:**
- Create: `web/package.json`, `web/vite.config.ts`, `web/index.html`, `web/src/main.ts`, `web/src/api.ts`, `web/src/components/` (`CreateRoom`, `TimelinePicker`, `RosterBoard`, `LaunchPanel`)
- Test: `web/tests/roster.test.ts` (component/state tests) + `npm run build`

**Interfaces:**
- Consumes: Lobby HTTP + WebSocket API (Task 2 & 3)
- Produces: Built static bundle served by `server/src/index.ts` that emits `bar-resume://join?server=...&room=...&token=...` links and CLI copy-paste fallback commands.

- [ ] **Step 1: Write failing UI state tests (`web/tests/roster.test.ts`)**
  - Verifies formatting of `MM:SS` <-> frame count (`* 30`), rendering of `resigned` / `disconnected` / `lastCommandFrame` warning badges, slot claim/unclaim actions, AI vs `/take` toggle, and generation of exact `bar-resume://join?...` URI + CLI fallback string.

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- web/tests/roster.test.ts`  
Expected: FAIL

- [ ] **Step 3: Implement `web/` Lobby UI (delegate boilerplate styling/components to `flash` subagent)**
  - Clean dark tactical UI (BAR-friendly aesthetic):
    - Host view: Upload `.sdfz` or paste BAR replay URL + set room passcode + share invite link.
    - Timeline bar: `MM:SS` slider + numeric input updating roster status live.
    - Team columns (`AllyTeam 0` vs `AllyTeam 1`): each original player card shows original name, team color/ID, status badge (`Active` / `Resigned` / `No input for Xm`), **Claim Slot** button, or **BARb AI / `/take`** toggle.
    - Launch Panel: Ready button, host **Start Match** / **Stop Match** controls, live server status badge (`Waiting -> Catching Up -> Syncing -> LIVE`), and one-click **Launch BAR** (`bar-resume://...`) + copyable CLI fallback.

- [ ] **Step 4: Run tests & production build, then update `docs/DEV_NOTEBOOK.md` (timestamped) and `HANDOFF.md`**

Run: `npm test -- web/tests/roster.test.ts && npm run build`  
Expected: PASS, bundle served cleanly by `server/`.

- [ ] **Step 5: Commit**

```bash
git add web/ docs/DEV_NOTEBOOK.md HANDOFF.md
git commit -m "feat(phase2): add Web Lobby UI with visual slot mapping and launch panel"
```
