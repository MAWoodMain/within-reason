# Phase 1: Engine Resume Patch & Headless PoC Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a patched `spring-dedicated` (`RecoilEngine` tag `2026.09.03`) that loads a `.sdfz` replay up to `--resume-frame`, maps swapped players and sharded `spring-headless` `BARb` AI workers into the match, pauses at `T` for a `NETMSG_SYNCRESPONSE` barrier, and transitions seamlessly into live multiplayer play—verified 100% automatically on this PC using stock `spring-headless`.

**Architecture:** Maintain our `RecoilEngine` changes as clean git commits/patches on a shallow local clone of tag `2026.09.03` (`engine-patch/RecoilEngine` gitignored, exported as reproducible patch series under `engine-patch/patches/`). Add a modular C++ helper (`rts/Net/ResumeController.{h,cpp}`) hooked into `rts/builds/dedicated/main.cpp` and `rts/Net/GameServer.{h,cpp}` to keep upstream merge conflicts minimal. Drive end-to-end automated verification from `tests/phase1/` using copied `.sdfz` fixtures and isolated `--isolation-dir` / `--write-dir` sandboxes.

**Tech Stack:** C++17 / CMake / Ninja (`RecoilEngine 2026.09.03`, `gflags`, `nlohmann/json` or bundled JSON parser in Recoil), Python 3 (`pytest`) for the headless multi-client integration harness, Lua (`LuaUI` widget) for `spring-headless` AI takeover automation.

**Spec:** `docs/superpowers/specs/2026-12-17-bar-resume-design.md`  
**References:** `docs/SOURCES.md`

## Global Constraints
- Never write to `~/.var/app/info.beyondallreason.bar/data` or `~/.local/state/Beyond All Reason`; all test runs use isolated dirs under `~/code/bar-resume/.test-sandbox/`.
- Local git repo only (`~/code/bar-resume`, no remote).
- Target engine version for v1: `RecoilEngine` tag `2026.09.03` (`1ed4ec3084a14937a18e9c1b742010f6306b8a23`).
- Target timestamp `T` is measured strictly in simulation frames (`30 fps`), never raw packet `modGameTime`.
- Preserve `playerID`, `teamID`, `AllyTeam`, `StartPos`, `ModOptions`, and `RandSeed` verbatim during `0..T` so historical commands stay deterministic.
- Feed filtered `0..T` packets through `packetCache` alongside live `T..now` packets so reconnect remains structurally viable.
- Update `docs/DEV_NOTEBOOK.md` (with UTC timestamps) and `HANDOFF.md` at milestone completion.
- Model delegation: strong orchestrator (`inherit`) for C++ netcode/architecture/review; lighter subagents (`flash`/`flash_lite`) for bounded log inspection, build diagnostics, and Python harness boilerplate.

## Review Focus
- **Pre-game lobby wait time in `.sdfz`:** Real replays have hundreds of seconds of pre-game `modGameTime` before frame 0 (verified: `297.333s` in local fixture); `--resume-frame` must stop on exact sim frame count (`NETMSG_KEYFRAME` / `NETMSG_NEWFRAME`), never wallclock seconds. (Pinned in Task 3 & Task 4.)
- **Mid-game historical `NETMSG_PLAYERLEFT`:** If an original player dropped before `T`, replaying `NETMSG_PLAYERLEFT` must not disconnect or trigger AFK-takeover on the new live player who claimed that slot. (Pinned in Task 3.)
- **Dynamic `NETMSG_CREATE_NEWPLAYER` collisions:** Mid-game spectators in the original replay append new `playerNum`s; AI-runner worker slots must use `playerNum`s strictly above the max `playerNum` seen in script + demo stream. (Pinned in Task 4 & Task 5.)
- **Live client input leakage during `0..T`:** A fast client or eager user sending commands/chat/pauses before `targetFrame` must have gameplay packets dropped by `CGameServer` until the sync barrier completes. (Pinned in Task 4.)
- **Commander-dead / mid-game `BARb` takeover failure:** Attaching `BARb` via `/aicontrol` to a mid-game human base (including with Commander dead or multiple workers sharded across teams) must not crash or desync the match. (Pinned in Task 5.)

---

## File Structure

- Create: `.gitignore` — ignore `.test-sandbox/`, `engine-patch/RecoilEngine/`, `engine-patch/build/`, `node_modules/`
- Create: `engine-patch/scripts/setup-recoil.sh` — shallow-clones `RecoilEngine` tag `2026.09.03` with submodules and checks build prerequisites
- Create: `engine-patch/scripts/build-dedicated.sh` — configures & compiles only the `spring-dedicated` target into `engine-patch/build/spring-dedicated`
- Create: `engine-patch/scripts/export-patches.sh` — exports git patch series from `engine-patch/RecoilEngine` into `engine-patch/patches/`
- Create (inside Recoil patch): `rts/Net/ResumeController.h`, `rts/Net/ResumeController.cpp` — parses `resume.json`, filters demo packets `0..targetFrame`, tracks sim frame count, manages `LOADING -> REPLAY_CATCHUP -> SYNC_BARRIER -> LIVE` state machine
- Modify (inside Recoil patch): `rts/builds/dedicated/main.cpp` — adds `--resume-demo`, `--resume-frame`, `--resume-config` flags and initializes `GameData`/`GameSetup` directly from `.sdfz`'s original `NETMSG_GAMEDATA`
- Modify (inside Recoil patch): `rts/Net/GameServer.h`, `rts/Net/GameServer.cpp` — integrates `ResumeController` into `HandleConnectionAttempts`, `StartGame`, `ProcessPacket`, `CheckSync`, `SendDemoData`, and `NETMSG_AI_CREATED` permission checks
- Create: `ai-worker/LuaUI/Widgets/bar_resume_ai_worker.lua` — unsynced widget for stock `spring-headless` that runs `/aicontrol` for its assigned teams when paused at `targetFrame`
- Create: `tests/phase1/sandbox.py` — sets up isolated read-only-linked `.test-sandbox/` using copied `.sdfz` fixture + read-only mount/symlinks to host BAR assets (never writing to host BAR dir)
- Create: `tests/phase1/test_resume_filter.py` — unit tests for packet filtering, sim-frame counting, and `resume.json` validation (invoking a small C++ unit test binary or standalone filter test)
- Create: `tests/phase1/test_headless_resume.py` — automated end-to-end multi-client `spring-headless` sync test (2 swapped human clients + live command post-`T`)
- Create: `tests/phase1/test_ai_takeover.py` — automated end-to-end `BARb` AI takeover test (1 human + sharded `spring-headless` AI workers across 2 workers, plus commander-less/mid-game check)

---

### Task 1: Repo Hygiene, Isolated Sandbox Helper & Baseline `spring-dedicated` Build

**Files:**
- Create: `.gitignore`
- Create: `engine-patch/scripts/setup-recoil.sh`
- Create: `engine-patch/scripts/build-dedicated.sh`
- Create: `engine-patch/scripts/export-patches.sh`
- Create: `tests/phase1/sandbox.py`
- Test: `tests/phase1/test_sandbox_isolation.py`

**Interfaces:**
- Produces:
  - `engine-patch/build/spring-dedicated` (executable matching stock `recoil_2026.09.03` `NETWORK_VERSION`)
  - `sandbox.create_isolated_env(sandbox_dir: Path, bar_data_dir: Path, demo_src: Path) -> SandboxPaths` (returns `demo_copy`, `write_dir`, `headless_bin`, `dedicated_bin`)

- [ ] **Step 1: Write `.gitignore` and `tests/phase1/test_sandbox_isolation.py`**

```python
def test_sandbox_copies_demo_and_never_modifies_bar_dir(tmp_path):
    # Verify sandbox creates write_dir inside tmp_path, copies .sdfz,
    # symlinks read-only maps/packages/pool/rapid, and leaves source dir mtime untouched.
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pytest tests/phase1/test_sandbox_isolation.py -v`  
Expected: FAIL (`ModuleNotFoundError: No module named 'sandbox'`)

- [ ] **Step 3: Implement `tests/phase1/sandbox.py` and Recoil setup/build/patch scripts**
  - `sandbox.py`: copies `.sdfz` into `sandbox_dir/demos/`, symlinks `maps`, `packages`, `pool`, `rapid`, and `engine/recoil_2026.09.03/AI` read-only into `write_dir`, and ensures `springsettings.cfg` + `infolog.txt` write strictly inside `write_dir`.
  - `setup-recoil.sh`: clones `https://github.com/beyond-all-reason/RecoilEngine.git` at tag `2026.09.03` (`--depth 1 --branch 2026.09.03 --recurse-submodules --shallow-submodules`) into `engine-patch/RecoilEngine`.
  - `build-dedicated.sh`: configures CMake with Ninja building **only** `spring-dedicated` (disabling graphical/SDL/OpenGL/AI targets not needed by dedicated server to keep compile times fast) and copies binary to `engine-patch/build/spring-dedicated`.

- [ ] **Step 4: Run baseline build & sandbox verification**

Run:
- `pytest tests/phase1/test_sandbox_isolation.py -v` -> Expected: PASS
- `bash engine-patch/scripts/setup-recoil.sh && bash engine-patch/scripts/build-dedicated.sh`
- `./engine-patch/build/spring-dedicated --sync-version` -> Expected: matches `~/.var/app/info.beyondallreason.bar/data/engine/recoil_2026.09.03/spring-dedicated --sync-version`

- [ ] **Step 5: Commit**

```bash
git add .gitignore engine-patch/scripts tests/phase1/sandbox.py tests/phase1/test_sandbox_isolation.py
git commit -m "chore(phase1): add isolated sandbox helper and Recoil 2026.09.03 dedicated build scripts"
```

---

### Task 2: Audit Local Replay & BAR `LuaRules` Synced Player Dependencies

**Files:**
- Create: `tests/phase1/inspect_fixture.py`
- Update: `docs/SOURCES.md` (append verified findings on `playerName`/`AccountID` and `NETMSG` sequence in `2026.09.03`)

**Interfaces:**
- Produces: verified fixture metadata (`tests/phase1/fixture_meta.json` generated at test time, not committed with large `.sdfz`) and documented rules for whether `NETMSG_GAMEDATA` names can be rewritten upfront vs. emitted via `NETMSG_PLAYERNAME` at `T`.

- [ ] **Step 1: Inspect `rts/Net/GameServer.cpp` & `rts/System/LoadSave/DemoReader.cpp` in local clone**
  - Delegate a `flash` subagent to trace `CGameServer::HandleConnectionAttempts`, `CGameServer::StartGame`, `CGameServer::SendDemoData`, `CGameServer::CheckSync`, `CGameServer::ProcessPacket` (`NETMSG_AI_CREATED`, `NETMSG_PLAYERNAME`), and `CGameServer::Broadcast` (`packetCache`).
  - Record exact line numbers and packet flows.

- [ ] **Step 2: Write `tests/phase1/inspect_fixture.py` to scan a local `.sdfz` replay**
  - Counts exact sim frames (`NETMSG_KEYFRAME` / `NETMSG_NEWFRAME`), lists all `NETMSG` opcodes present, finds `maxPlayerNum` (including `NETMSG_CREATE_NEWPLAYER`), and confirms exact byte layout of packet `#0` (`NETMSG_GAMEDATA`).

- [ ] **Step 3: Run inspection on the user's local replay (read-only) and update `docs/SOURCES.md`**

Run: `python3 tests/phase1/inspect_fixture.py "$HOME/.var/app/info.beyondallreason.bar/data/demos/2026-12-17_21-32-57-555_Kings Assault v1.3_2026.09.03.sdfz"`  
Expected: Prints exact frame count, opcode histogram, `maxPlayerNum`, and `NETMSG_GAMEDATA` breakdown without modifying source file.

- [ ] **Step 4: Commit**

```bash
git add tests/phase1/inspect_fixture.py docs/SOURCES.md
git commit -m "docs(phase1): document 2026.09.03 GameServer flow and sdfz opcode audit"
```

---

### Task 3: `ResumeController` C++ Module (Config Parser, Sim-Frame Counter & Packet Filter)

**Files:**
- Create (in Recoil clone): `rts/Net/ResumeController.h`, `rts/Net/ResumeController.cpp`
- Create (in Recoil clone): `test/engine/Net/testResumeController.cpp` (or standalone CTest / host test binary `engine-patch/build/test_resume_controller`)
- Create: `engine-patch/patches/` (exported via `export-patches.sh`)

**Interfaces:**
- Produces:
  ```cpp
  enum class ResumeState { Disabled, WaitingForClients, ReplayingDemo, SyncBarrier, Live };
  struct ResumeSlotConfig { int playerNum; std::string role; std::string newName; std::string password; int teamId; };
  struct ResumeAIWorkerConfig { int workerIndex; int playerNum; std::string name; std::string password; std::vector<int> assignedTeams; };
  class CResumeController {
  public:
      bool LoadConfig(const std::string& demoPath, uint32_t targetFrame, const std::string& configJsonPath);
      bool ShouldReplayDemoPacket(const uint8_t* data, size_t len, uint32_t& inOutFrameNum) const;
      bool ShouldAcceptClientPacket(int playerNum, uint8_t opcode) const;
      bool IsAuthorizedAIWorker(int playerNum, int teamId) const;
      const ResumeSlotConfig* FindSlotByPassword(const std::string& passwd) const;
      const ResumeAIWorkerConfig* FindAIWorkerByPassword(const std::string& passwd) const;
      ResumeState GetState() const;
      void TransitionTo(ResumeState next);
  };
  ```

- [ ] **Step 1: Write failing C++ unit tests for `CResumeController`**
  - Test 1: `LoadConfig` parses `resume.json` (`slots`, `aiWorkers`, `handoffCountdownSec`, `keepDemoChat`) and rejects duplicate passwords or colliding `playerNum`s.
  - Test 2: `ShouldReplayDemoPacket` strips `NETMSG_PLAYERLEFT`, `NETMSG_PAUSE`, `NETMSG_USER_SPEED`, `NETMSG_INTERNAL_SPEED`, `NETMSG_QUIT`, `NETMSG_GAMEOVER`, `NETMSG_SYNCRESPONSE`, `NETMSG_PING`, `NETMSG_PLAYERINFO`, `NETMSG_GAMEDATA`, `NETMSG_RANDSEED`, `NETMSG_GAMEID`, `NETMSG_STARTPLAYING`, `NETMSG_SETPLAYERNUM`, `NETMSG_CCOMMAND`, `NETMSG_CHAT` (when `keepDemoChat=false`).
  - Test 3: `ShouldReplayDemoPacket` keeps `NETMSG_KEYFRAME`, `NETMSG_NEWFRAME`, `NETMSG_COMMAND`, `NETMSG_SELECT`, `NETMSG_LUAMSG`, `NETMSG_TEAM`, `NETMSG_STARTPOS`, `NETMSG_SHARE`, `NETMSG_ALLIANCE`, `NETMSG_CREATE_NEWPLAYER`, and advances `inOutFrameNum` accurately on `KEYFRAME`/`NEWFRAME` independent of packet `modGameTime`.
  - Test 4: `ShouldAcceptClientPacket` drops `NETMSG_COMMAND`/`NETMSG_LUAMSG`/`NETMSG_PAUSE` from clients while in `ReplayingDemo`, allows `NETMSG_SYNCRESPONSE`/`NETMSG_PING`/`NETMSG_CPU_USAGE`, and allows all gameplay packets in `Live`.
  - Test 5: `IsAuthorizedAIWorker` returns `true` only for the worker's `assignedTeams` and `false` for other teams or human slots.

- [ ] **Step 2: Run unit test to verify it fails**

Run: compile & run `test_resume_controller`  
Expected: FAIL (missing `ResumeController.h` / undefined symbols)

- [ ] **Step 3: Implement `rts/Net/ResumeController.{h,cpp}`**
  - Use Recoil's bundled JSON library (e.g. `jsoncpp` already linked into Recoil; verify exact header in `rts/lib/`).
  - Keep `ResumeController` completely decoupled from `UDPConnection` so it compiles cleanly into a standalone unit test binary as well as `spring-dedicated`.

- [ ] **Step 4: Run unit tests to verify all 5 pass & export patches**

Run: `./engine-patch/build/test_resume_controller` and `bash engine-patch/scripts/export-patches.sh`  
Expected: 100% PASS; `engine-patch/patches/` updated.

- [ ] **Step 5: Commit**

```bash
git add engine-patch/patches
git commit -m "feat(phase1): add CResumeController config parser, frame counter, and packet filter"
```

---

### Task 4: Wire `ResumeController` into `spring-dedicated` (`main.cpp` & `GameServer.cpp`)

**Files:**
- Modify (in Recoil clone): `rts/builds/dedicated/main.cpp`
- Modify (in Recoil clone): `rts/Net/GameServer.h`, `rts/Net/GameServer.cpp`
- Export to: `engine-patch/patches/`
- Test: `tests/phase1/test_headless_resume.py`

**Interfaces:**
- Consumes: `CResumeController` (Task 3), `sandbox.create_isolated_env` (Task 1)
- Produces: patched `engine-patch/build/spring-dedicated` accepting:
  ```bash
  spring-dedicated --resume-demo <path.sdfz> --resume-frame <N> --resume-config <resume.json> [--isolation-dir <dir>]
  ```
  and emitting machine-readable status lines to stdout:
  - `[BarResume] STATE=WAITING_FOR_CLIENTS expected=<K>`
  - `[BarResume] STATE=REPLAYING_DEMO targetFrame=<N>`
  - `[BarResume] STATE=SYNC_BARRIER frame=<N> synced=<synced>/<total>`
  - `[BarResume] STATE=LIVE frame=<N>`

- [ ] **Step 1: Write failing end-to-end headless test `tests/phase1/test_headless_resume.py`**
  - Copies the user's real `.sdfz` replay into `.test-sandbox/`, picks 2 active original player slots (`slotA`, `slotB`), generates `resume.json` mapping them to `"TestSwappedAlice"` and `"TestSwappedBob"` with fresh passwords, `--resume-frame 1800` (1 minute in-game for fast CI feedback, plus a parameterized 5-minute `9000`-frame check).
  - Launches patched `spring-dedicated` + two stock `spring-headless` clients (`IsHost=0`, `MyPlayerName=TestSwappedAlice/Bob`, `MyPasswd=...`).
  - Asserts:
    1. Both clients connect and authenticate into their remapped `playerNum`s.
    2. Server logs `STATE=REPLAYING_DEMO`, `STATE=SYNC_BARRIER` with **matching sync checksums** (zero `Desync` lines in server or client infologs), and `STATE=LIVE`.
    3. Server emits `NETMSG_PLAYERNAME` updates at handoff.
    4. Live test widget on Alice's headless client issues a real order after `STATE=LIVE`, and both clients run 300+ live frames post-`T` with **zero desyncs**.
    5. Verify host BAR directory mtimes are unchanged.

- [ ] **Step 2: Run test to verify it fails**

Run: `pytest tests/phase1/test_headless_resume.py -v`  
Expected: FAIL (unrecognized `--resume-demo` flag on baseline `spring-dedicated`)

- [ ] **Step 3: Implement `main.cpp` and `GameServer.{h,cpp}` hooks**
  - `main.cpp`: Add `DEFINE_string_EX(resume_demo, ...)`, `DEFINE_uint32_EX(resume_frame, ...)`, `DEFINE_string_EX(resume_config, ...)`. When set, open `.sdfz` via `CDemoReader`, extract original `NETMSG_GAMEDATA` (exact `setupText`, map/mod checksums, `randSeed`), initialize `CGameSetup` + `GameData`, and pass `CResumeController` to `CGameServer`.
  - `GameServer.cpp`:
    - Authenticate connecting clients via `FindSlotByPassword` / `FindAIWorkerByPassword` (falling back to normal auth when disabled); add dynamic AI-worker spectators via `NETMSG_CREATE_NEWPLAYER` cleanly without colliding with replay players.
    - When all expected human + AI-worker clients finish loading, stream filtered demo packets from `CDemoReader` through `Broadcast()` (populating `packetCache` cleanly for reconnect readiness!) up to `targetFrame`, sending `NETMSG_GAME_FRAME_PROGRESS` periodically so clients show catch-up progress.
    - Drop non-meta client packets while in `ReplayingDemo`.
    - At `targetFrame`: broadcast `NETMSG_PAUSE(true)`, enter `SyncBarrier`, wait for all connected clients to report `NETMSG_SYNCRESPONSE` at `targetFrame` and verify `CheckSync()` passes, broadcast `NETMSG_PLAYERNAME` updates for swapped human names, run `handoffCountdownSec`, broadcast `NETMSG_PAUSE(false)`, enter `Live`.
    - In `NETMSG_AI_CREATED` handler: permit `IsAuthorizedAIWorker(playerNum, aiTeamId)` even though the worker is a spectator.

- [ ] **Step 4: Rebuild `spring-dedicated`, run `test_headless_resume.py`, and export patches**

Run:
- `bash engine-patch/scripts/build-dedicated.sh`
- `pytest tests/phase1/test_headless_resume.py -v` -> Expected: PASS (zero desyncs, live post-`T` frames advance cleanly)
- `bash engine-patch/scripts/export-patches.sh`

- [ ] **Step 5: Commit**

```bash
git add engine-patch/patches tests/phase1/test_headless_resume.py
git commit -m "feat(phase1): implement CGameServer replay-to-live resume and headless multi-client sync test"
```

---

### Task 5: `spring-headless` AI Worker Widget & Sharded `BARb` Takeover Verification

**Files:**
- Create: `ai-worker/LuaUI/Widgets/bar_resume_ai_worker.lua`
- Create: `tests/phase1/test_ai_takeover.py`

**Interfaces:**
- Consumes: patched `spring-dedicated` (`--resume-demo`, `--resume-frame`, `--resume-config` with `aiWorkers`), stock `spring-headless`
- Produces:
  - `ai-worker/LuaUI/Widgets/bar_resume_ai_worker.lua` reading `<write_dir>/bar_resume_worker.json` (`{ "targetFrame": N, "assignments": [{ "teamId": 1, "aiShortName": "BARb", "aiVersion": "", "name": "BARb_1", "options": {} }] }`) and executing `/aicontrol` once `Spring.GetGameFrame() >= targetFrame`.

- [ ] **Step 1: Write failing test `tests/phase1/test_ai_takeover.py`**
  - Launches patched `spring-dedicated` + 1 human `spring-headless` client + **2 sharded `spring-headless` AI workers** (splitting e.g. 6 unfilled teams: 3 teams on worker 0, 3 teams on worker 1) resuming a real replay at `frame = 9000` (5:00) and verifying:
    1. Neither AI worker runs any AI during `0..targetFrame`.
    2. At `targetFrame`, both workers attach `BARb` via `/aicontrol` without init failures (`[BarResumeAIWorker] attached team=<id>` logged for every assigned team).
    3. Match unpauses into `Live`, runs 600+ frames (20s sim time), `BARb` issues actual `NETMSG_AICOMMAND`s, and zero desyncs occur across all clients.
  - Second test case: tests attaching `BARb` at a later timestamp (`15:00`, `frame = 27000`) to verify mid-game / potentially commander-less base adoption and log any `BARb` quirks into `docs/DEV_NOTEBOOK.md`.

- [ ] **Step 2: Run test to verify it fails**

Run: `pytest tests/phase1/test_ai_takeover.py -v`  
Expected: FAIL (missing `bar_resume_ai_worker.lua`)

- [ ] **Step 3: Implement `ai-worker/LuaUI/Widgets/bar_resume_ai_worker.lua`**
  - Minimal unsynced LuaUI widget enabled in the AI worker's isolated `write_dir`.
  - Reads `bar_resume_worker.json` on `widget:Initialize()`.
  - In `widget:Update()`, once `Spring.GetGameFrame() >= targetFrame` (and only once), iterates `assignments` and invokes `Spring.SendCommands("aicontrol ...")`, logging each result.

- [ ] **Step 4: Run `test_ai_takeover.py` and verify PASS**

Run: `pytest tests/phase1/test_ai_takeover.py -v`  
Expected: PASS (all assigned `BARb` AIs attach cleanly across both sharded workers, issue commands, zero desyncs).

- [ ] **Step 5: Update `docs/DEV_NOTEBOOK.md` (with UTC timestamp) and `HANDOFF.md`, then commit**

```bash
git add ai-worker/LuaUI/Widgets/bar_resume_ai_worker.lua tests/phase1/test_ai_takeover.py docs/DEV_NOTEBOOK.md HANDOFF.md
git commit -m "feat(phase1): add sharded spring-headless BARb AI takeover worker and E2E tests"
```
