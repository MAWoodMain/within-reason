# Within Reason — Development Notebook

A concise, high-level blow-by-blow log of how Within Reason (originally `bar-resume`) was designed and built, including major milestones, surprises, problems hit, and why key decisions were made. Every entry includes a UTC timestamp (`YYYY-MM-DD HH:MM UTC`) for context. Keep entries short and educational.

---

## Entry 1 — 2026-12-17 23:04 UTC: Feasibility, Recon & Design Alignment

**Goal:** Determine whether a Beyond All Reason custom client could resume a `.sdfz` replay at an arbitrary timestamp `T` with swapped players (and AI fill-ins), then lock down a clean design and implementation plan.

### Key Findings & Surprises
- **No client engine patch needed:** Recoil Engine's `spring-dedicated` (`CGameServer`) does not run the simulation—it only sequences and relays UDP packets, caching them in `packetCache` so reconnecting players can fast-forward from frame `0`. Resuming a replay at `T` maps almost 1:1 onto Recoil's existing reconnect/catch-up flow if `CGameServer` seeds `packetCache` from a filtered `.sdfz` stream and pauses at `T` until all live clients sync up.
- **Official BAR Teiserver is off-limits for custom autohosts:** So this must run standalone (host's PC + port-forwarding) launching stock Recoil in direct-connect mode (`IsHost=0`).
- **Pre-game wall-clock pitfall caught early:** Inspecting a real local `recoil_2026.09.03` `.sdfz` replay (`Kings Assault v1.3`) showed `modGameTime = 297.333s` on `NETMSG_STARTPLAYING` because players sat in the pre-game lobby for ~5 minutes. Target timestamp `T` must be counted strictly in **simulation frames** (`30 fps` via `NETMSG_KEYFRAME`/`NETMSG_NEWFRAME`), never raw packet `modGameTime`.
- **Scaling `BARb` AIs for 8v8 "what-if" games:** `spring-dedicated` can't run Skirmish AIs (`BARb`/CircuitAI) because it doesn't simulate, and cramming 12–15 `BARb` AIs into a *single* `spring-headless` process can peg one core and slow the lockstep game. Solution: shard AIs across a pool of `spring-headless` workers (~4 AIs/worker) on the host's 16-core Ryzen 9 9950X3D.
- **Zero-human-intervention testing is possible:** The host's Flatpak BAR install already includes `spring-headless` (`recoil_2026.09.03`) alongside fresh `.sdfz` replays. We can copy fixtures into an isolated `.test-sandbox/` and run full multi-client headless sync tests without ever touching the host's BAR installation.

### Design Decisions Locked In
- **Approach A chosen:** Patched `spring-dedicated` (C++ on Linux host) + Node/TS Web Lobby + tiny cross-platform local launcher (Windows `.exe` + Linux binary) invoked via `bar-resume://` URI.
- **Builder Review caught 5 real gaps before coding:** clarified port-forwarded single-match hosting + SSRF/passcode guardrails, fast packet-only replay status analysis (<100ms + `lastCommandTime` hint instead of slow headless sim), sharded `spring-headless` AI pool, reconnect-ready `packetCache` pipeline, and v1 current-engine fail-fast (with historical engine auto-download placed on the roadmap).

### Next Step
- Review and approve the three-phase implementation plans (`phase1-engine-resume-poc`, `phase2-lobby-and-analyzer`, `phase3-cross-platform-launcher`), then start Phase 1.

---

## Entry 2 — 2026-12-18 00:52 UTC: Phase 1 Complete — Patched `spring-dedicated` & Sharded `BARb` AI Takeover Verified

**Goal:** Build and prove the end-to-end replay-to-live engine resume path on Recoil `2026.09.03` with zero client binary patches: multi-client headless sync at arbitrary timestamps `T`, live player takeover with swapped names, and sharded `spring-headless` `BARb` AI takeover across both allyTeams at early (5:00) and mid-game (15:00) timestamps.

### Major Technical Discoveries & Problems Solved
- **`GflagsExt.h` macro bug in Recoil `2026.09.03`:** Upstream's `DEFINE_uint32_EX` omits the `external_name` argument; `--resume-frame` had to be registered with `DEFINE_VARIABLE_EX` directly.
- **Exact `NETMSG_RANDSEED` & `StartPlaying` timing:** Packet `#0` (`NETMSG_GAMEDATA`) carries a setup seed, while the actual simulation RNG seed arrives in the demo stream's `NETMSG_RANDSEED` before frame `0`. Replaying pre-game `NETMSG_STARTPOS`/`NETMSG_TEAM`/`NETMSG_LUAMSG` packets first and emitting `SendStartPlaying(0)` immediately before the first `KEYFRAME`/`NEWFRAME` matched frame-accurate sync checksums across all clients.
- **`SERVER_PLAYER` (`255`) pause rejection:** Stock `NetCommands.cpp:388` rejects `NETMSG_PAUSE` with `playerNum == 255`. The server must pause/unpause at `SyncBarrier` using a connected client's valid `playerNum`.
- **BAR `barwidgets.lua` user-widget VFS sandbox:** BAR strips `VFS.RAW` (`"r"`) from any user-widget `VFS.LoadFile()` path outside `LuaUI/`. Placing worker configs at `<write_dir>/LuaUI/Config/bar_resume_worker.json` (with fallback paths in `bar_resume_ai_worker.lua`) works cleanly under BAR's stock sandbox.
- **`spring-headless` skips `CGame::Draw()` / `widget:Update()`:** Because headless clients never run `Draw()`, `widget:Update()` never fires while paused at `SyncBarrier`. Waking `bar_resume_ai_worker.lua` from `widget:PlayerChanged()` (triggered by `SendJoinTeam`) plus `GameFrame()`/`GamePaused()`/`Update()` executes `/aicontrol` immediately while paused.
- **BAR `game_end.lua` caches `team.isAI` at frame `0` (critical AI takeover finding):** BAR's `LuaRules/Gadgets/game_end.lua` sets `teamInfo.isAI` once in `gadget:Initialize()` and never refreshes it after mid-game `/aicontrol`. Resigning the original demo players caused `game_end.lua` to see `allResigned == true` and call `Spring.KillTeam()` on frame `T+1` even with `BARb` attached! Solution: **never resign original demo players** (they stay disconnected, sending zero commands, keeping `allResigned == false`). Instead, during the paused `SyncBarrier`, `CGameServer` temporarily broadcasts `cheat 1`, joins each AI worker into its assigned allyTeam (`weAreAllied && cheating` satisfies stock `UnsyncedGameCommands.cpp`'s client-side `/aicontrol` check, stepping across allyTeams if needed), waits until every `BARb` reports `SKIRMAISTATE_ALIVE`, then broadcasts `cheat 0` and resigns the AI workers back to spectator before unpausing into `STATE=LIVE`.

### Verification Results (`Kings Assault v1.3`, `2026.09.03`, 12 players, isolated sandbox)
- **Headless multi-client sync (`test_headless_resume.py`, 4/4 PASS):** Verified `frame = 1800` and `frame = 9000` (+300 live frames, swapped names, live unit orders, matching checksums, zero desyncs), invalid password rejection, and out-of-order dynamic spectator/AI worker slot binding.
- **Sharded `BARb` takeover at 5:00 (`frame = 9000`, `test_ai_takeover.py`, PASS):** 1 human + 2 sharded workers splitting 6 teams across both allyTeams (`[1,2,3]` on Worker 0, `[6,7,8]` on Worker 1, testing both `"stable"` and empty `""` version resolution). Zero pre-`T` AIs; all 6 `BARb 1.6.29` instances initialized in ~0.8s via `EOH::CreateSkirmishAI` -> `AIWrapper::SendUnitEvents`; all 6 issued 50–100+ real `NETMSG_AICOMMAND`s over 600 live frames with **zero desyncs**.
- **Mid-game `BARb` adoption at 15:00 (`frame = 27000`, `test_ai_takeover.py`, PASS):** 1 human + 2 sharded workers adopting 4 mid-game bases (`t1=95`, `t2=49`, `t6=73`, `t7=47` units via `SendUnitEvents`) in ~0.8s; all 4 issued 100+ `NETMSG_AICOMMAND`s over 600 live frames (`296` and `791` observed orders on allied `t1`/`t2`) with **zero crashes, zero `BARb` init errors, and zero desyncs**. Note: fast-forwarding 27,000 frames of 12-player BAR sim under `spring-headless` with `LuaUI = 1` took ~8m22s (~54 sim fps).
- **Host BAR installation strictly untouched** (verified via mtime snapshots across all tests).

### Next Step
- Begin Phase 2 (`docs/superpowers/plans/2026-12-17-phase2-lobby-and-analyzer.md`): Pure-TS `.sdfz` Replay Analyzer, Node/TS Lobby Server, Sharded `spring-headless` AI Pool (writing configs to `LuaUI/Config/bar_resume_worker.json`), and Web UI.

---

## Entry 3 — 2026-12-18 01:25 UTC: Phase 2 Complete — Replay Analyzer, Lobby Server, Sharded AI Pool & Web UI

**Goal:** Deliver the full control plane and browser lobby for `bar-resume`: fast `.sdfz` timeline inspection, passcode-protected room & WebSocket state synchronization, `MatchRunner` orchestration of patched `spring-dedicated` + sharded `spring-headless` AI workers, and a responsive dark tactical Web UI.

### Key Engineering Highlights
- **40 ms pure-TS `.sdfz` analyzer (`server/src/analyzer/`):** Streams gzipped `spring demofile` packets directly in Node without launching an engine, parsing a real 66,129-frame, 12-player `Kings Assault v1.3` (`2026.09.03`) replay in ~40 ms (`< 250 ms` test budget) and evaluating per-player `active` / `resigned` / `disconnected` / `spectator` status + `lastCommandFrame` via binary search in `< 20 ms`.
- **Passcode-protected Lobby API & Express 5 SPA routing (`server/src/index.ts`, `rooms/roomManager.ts`):** Enforces `X-Host-Secret` room creation, single active room, constant-time passcode comparison, atomic `claim_slot` / `unclaim_slot`, `setTimestamp` claim-reset when dynamic/spectator roles shift, and Express 5 `/{*splat}` wildcard static fallback serving `web/dist`.
- **SSRF-guarded remote replay fetcher (`server/src/security/urlGuard.ts`):** Allowlists BAR replay domains, blocks private/loopback/link-local IPv4/IPv6 ranges (including DNS-resolved addresses) and redirects to disallowed targets, and enforces size/timeout caps.
- **Per-allyTeam sharded `MatchRunner` (`server/src/orchestrator/matchRunner.ts`):** Allocates AI worker `playerNum`s strictly `> maxPlayerNumSeen` sharded per `allyTeam` (`<= 4` AIs/worker), symlinks read-only BAR assets into isolated per-match temp dirs, writes `LuaUI/Config/bar_resume_worker.json`, and guards startup cancellation and clean `LIVE` exit against state races.
- **Web Lobby UI (`web/`):** Built with Vite + TypeScript into `web/dist`, featuring `/room/<roomId>` invite pre-fill, `MM:SS` timeline slider + jump input, AllyTeam player cards with `No input for Xm` stale-input badges, host `BARb AI` / `/take` toggles, live catch-up progress bar, and exact `bar-resume://join?...` + `bar-resume-launcher join "..."` CLI fallback generation.

### Next Step
- Begin Phase 3 (`docs/superpowers/plans/2026-12-17-phase3-cross-platform-launcher.md`): Cross-platform Windows + Linux local launcher (`bar-resume://` protocol handler + CLI fallback + isolated `pr-downloader`).

---

## Entry 4 — 2026-12-18 01:41 UTC: Phase 3 Complete — Cross-Platform Launcher & Full-Stack E2E Verified

**Goal:** Ship a zero-dependency Go local launcher (`bar-resume-launcher`) for Windows and Linux supporting `bar-resume://` one-click launch, CLI fallback, read-only BAR install detection, isolated `pr-downloader` asset fetching, and verify the entire Phase 1 + Phase 2 + Phase 3 stack end-to-end.

### Key Findings & Surprises
- **Recoil `ConfigHandlerImpl` writes to "read-only" `springsettings.cfg` files:** During the first full-stack E2E run, our BAR directory mtime guardrail caught Recoil modifying both `<barDataDir>/springsettings.cfg` and `<engineDir>/springsettings.cfg` despite `--write-dir <isolatedDir>`! Tracing `ConfigHandler.cpp` revealed that `RemoveDeprecated()` and `RemoveDefaults()` call `FileConfigSource::Delete()` (which opens `r+` and rewrites) on *every* discovered `FileConfigSource`, including additional read-only data directories. Passing `--config <isolatedDir>/springsettings.cfg` restricts Recoil to a single exclusive config file while `RunJoin` seeds it from a read-only copy of `<barDataDir>/springsettings.cfg` so players keep their BAR graphics/keybind settings with zero writes to their BAR installation.
- **`SPRING_DATADIR` + `--write-dir` works symlink-free on Linux and Windows:** Because Recoil's `DataDirLocater::IsInstallDirDataDir()` detects `libunitsync.so` / `unitsync.dll` beside the engine binary, `SPRING_DATADIR=<isolatedDir>:<barDataDir>` (or `;` on Windows) plus `--write-dir <isolatedDir> --config <isolatedDir>/springsettings.cfg` finds engine `base/`, `fonts/`, `AI/`, and BAR `maps/`, `packages/`, `pool/`, `rapid/` cleanly with zero symlinks and zero admin privileges.

### Deliverables & Verification
- **Zero-dependency Go launcher (`launcher/`):** `internal/detect` (Linux Flatpak/native + Windows LocalAppData/ProgramFiles + `config.json`), `internal/launch` (strict URI/payload TDF-injection validation, isolated `SPRING_DATADIR` + `--config`, Rapid/ArchiveCache check + `pr-downloader`), `internal/uri` (user-level XDG `.desktop` + `xdg-mime` on Linux, `HKCU\Software\Classes\bar-resume` via `reg.exe` on Windows), and `cmd/bar-resume-launcher` (`join`, direct `bar-resume://...`, `install-uri`, `set-bar-dir`, `check`).
- **Cross-compilation (`launcher/scripts/build-all.sh`):** Builds `bar-resume-launcher-linux-amd64` (6.2 MB static ELF64 x86-64) and `bar-resume-launcher-windows-amd64.exe` (6.4 MB PE32+ Windows x86-64), with both Linux and `GOOS=windows GOARCH=amd64` `go vet` + full Go unit test suite passing.
- **Full-stack E2E (`tests/phase3/test_launcher_e2e.py`, PASS in ~61s):** Live Phase 2 Node server + Phase 1 patched `spring-dedicated` + sharded `BARb` AI worker + two compiled `bar-resume-launcher-linux-amd64` clients (`--engine-bin spring-headless`) progressed cleanly through `WAITING_FOR_CLIENTS -> REPLAYING_DEMO -> SYNC_BARRIER (3/3) -> LIVE` (+120 live frames, zero desyncs, clean `stop_match` teardown, and 100% untouched BAR directory mtimes).


---

## Entry 5 — 2026-12-18 06:52 UTC: Live Smoke Test Fix (`pr-downloader` BAR CDN Endpoints)

- **Problem hit during live test:** When launching a public BAR replay (`Aurelia v4.1`) not present in the local BAR `maps/` folder, stock `pr-downloader` defaulted to the legacy/unreachable `https://springfiles.springrts.com/json.php` (`Connection reset by peer`).
- **Root cause & fix:** BAR's own launcher configures `pr-downloader` via three environment variables (`PRD_HTTP_SEARCH_URL=https://files-cdn.beyondallreason.dev/find`, `PRD_RAPID_USE_STREAMER=false`, `PRD_RAPID_REPO_MASTER=https://repos-cdn.beyondallreason.dev/repos.gz`). Updated `launcher/internal/launch/launch.go` (`buildPrDownloaderEnv`) to set these defaults whenever not overridden, added unit coverage, and rebuilt both Linux and Windows `.exe` launcher binaries. Verified `aurelia_v4.1.sd7` (58 MB) downloads in ~1.1s into an isolated `--filesystem-writepath`.

---

## Entry 6 — 2026-12-18 07:04 UTC: Live-Testing Polish — Persistent Asset Cache, `bar-rts.com` Page Links & UI Launch Guard

- **Persistent isolated asset cache (`~/.bar-resume/data`) for both launcher and AI workers:** Updated `launcher/internal/launch/launch.go` (`DefaultAssetCacheDir`, `AssetCacheDir`, `BuildSpringEnvAndArgsWithCache`) so default launches persist auto-downloaded maps/games in `~/.bar-resume/data` (`%LOCALAPPDATA%\bar-resume\data` on Windows) and pass `<isolatedDir>:<cacheDir>:<barDataDir>` in `SPRING_DATADIR` while keeping per-launch temp dirs for `script.txt`/`springsettings.cfg`. Updated `server/src/orchestrator/matchRunner.ts` (`assetCacheDir`, `prDownloaderBin`) to check and auto-download missing maps/games into `~/.bar-resume/data` with BAR's 3 `PRD_*` CDN env vars before spawning `spring-headless` AI workers, and to merge `maps/` (plus `packages/`, `rapid/`, `pool/` when cached) as per-entry symlinks inside isolated work dirs without touching `barDataDir`.
- **Auto-resolve `https://bar-rts.com/replays/<id>` page links:** Updated `server/src/security/urlGuard.ts` to accept `https://bar-rts.com/replays/<32-hex-id>`, `www.bar-rts.com/replays/<id>`, and `api.bar-rts.com/replays/<id>`, validate `https://api.bar-rts.com/replays/<id>` through `validateReplayUrl` (DNS private-IP + manual redirect checks, 1 MB metadata cap), validate `fileName` (strict `.sdfz`, no path separators or `..`), and fetch from `storage.uk.cloud.ovh.net` while rejecting arbitrary non-replay paths on `bar-rts.com`. Updated `web/src/components/CreateRoom.ts` hint/placeholder text.
- **Web UI Launch Guard & Start Match readiness clarity:** Added `isLaunchEnabled(matchStatus)` in `web/src/rosterLogic.ts` and updated `web/src/components/LaunchPanel.ts` to disable **Launch BAR** (`aria-disabled="true"` + prevented click + callout) until the server is listening (`WAITING_FOR_CLIENTS` or later), and to require & display explicit reasons when **Start Match** is disabled (`Click Ready first` / `Waiting for all claimed players to ready up` / claim or assign AI).

---

## Entry 7 — 2026-12-18 08:42 UTC: Hardening Pass — Mid-Game Reconnect, UI/Server Polish, Launcher Logging & 9-AI Stress E2E

**Goal:** Resolve deferred review findings across all 3 phases, prove real mid-game crash/reconnect after `T`, add browser-launch diagnostics, and stress-test both a live public BAR replay with a missing map (`Aurelia v4.1`) and 9 sharded `BARb` AIs across 3 workers.

### Key Problems Caught & Fixed
- **Mid-game crash + reconnect after `T` (`c952ebf`, patch `0005`):**
  - Testing an actual SIGKILL crash + fresh `spring-headless` reconnect during `ResumeState::Live` uncovered three subtle Recoil edge cases: (1) `ReconnectTimeout = 60` rejected a fresh client process (`!reconnect`) for 60s instead of taking over the crashed slot, (2) a fresh client arriving in the 1s `DISCONNECTING` flush window missed full `packetCache` replay, and (3) stock `spring` re-sent the original demo player name (`UpbeatHadez`) in `NETMSG_PLAYERNAME` on reconnect, clobbering the swapped name (`TestSwappedAlice`) on all clients! All three were fixed in `GameServer.cpp` (`0005-*.patch`), along with forcing `OnlyLocal=false` for local skirmish replays, spectator `PLAYERNAME_UPDATE`, `TEAMMSG_TEAM_DIED` mirroring, and skipping pre-existing AIs in `PrepareResumeAIWorkers`.
  - Verified live: crashed Alice1 at frame `1860`, launched fresh Alice2 at `1920`, fast-forwarded `packetCache` cleanly, issued a live unit order + chat `<TestSwappedAlice>`, and matched Bob's sync checksums frame-for-frame (`4c2b92c0` .. `de56e4a4`) with zero desyncs.
- **Web UI & server validation polish (`75f6614`):**
  - Fixed `CreateRoom` form wiping inputs on validation/API errors and harmonized passcode handling; prevented `TimelinePicker` from clobbering a focused `MM:SS` input on remote WebSocket broadcasts; invalidated `LaunchPanel` preview on slot switch; added `Launch / Rejoin BAR` labeling in `LIVE` state; mapped oversized JSON bodies to HTTP `413`; added runtime type + TDF sanitization on WS `set_slot_mode`; guarded co-op same-`teamId` human+AI overlap; preserved original `matchError` on `MatchRunner.stop()`.
- **Browser-launch diagnostic logging (`127ab25`):**
  - Because browsers launch `bar-resume://` handlers with no visible terminal, added rotating UTC diagnostic logging to `~/.bar-resume/launcher.log` (`%LOCALAPPDATA%\bar-resume\launcher.log`) with automatic `token=REDACTED` sanitization, plus `room=.` / leading-`-` / `--` CLI fixes and hermetic E2E `--config`.
- **Real public-replay missing-map & 9-AI 3-worker stress E2E (`5dae8bc`):**
  - Caught missing WebSocket status during `MatchRunner` `pr-downloader` fetches (now emits `"Downloading missing map Aurelia v4.1..."`) and forwarded `[BarResume]` stdout lines to server logs for live visibility.
  - Verified full live chain on `https://bar-rts.com/replays/02d1246bd7affd694189f069c49809af` (`Aurelia v4.1`, map absent from local BAR install): resolved URL -> `MatchRunner` auto-downloaded `aurelia_v4.1.sd7` (60.5 MB) into shared isolated cache -> `bar-resume-launcher` skipped duplicate download -> `BARb` attached -> `LIVE` +120 frames, zero desyncs, BAR dirs untouched.
  - Verified **1 human + 9 `BARb` AIs across 3 concurrent `spring-headless` workers (`4+1+4`)** on `Kings Assault v1.3`: synced `4/4`, all 9 `BARb` AIs attached and issued live commands over `+300` live frames with zero desyncs and zero surviving child processes.

---

## Entry 8 — 2026-12-18 09:55 UTC: Friend-Readiness Refinements — Local Replay Browser, Instant 2D Tactical Minimap Preview, Live Telemetry & `WaitingForClients` Reconnect

**Goal:** Remove real-world friction for hosting with Windows/Linux friends and add an instant visual replay preview so selecting the right resume timestamp `T` is effortless.

### Key Highlights & Discoveries
- **Upstream `/aicontrol` option check:** Auditing `UnsyncedGameCommands.cpp:957-980` revealed that stock `spring-headless` `/aicontrol` leaves `aiOptions` unparsed (`// Note: Shouldn't we parse options here..?`), so we intentionally avoided adding a fake `BARb` difficulty dropdown and focused on high-impact bulk controls instead.
- **Local BAR Replay browser & built-in launcher downloads (`4c76fcc`):** Added host-only `GET /api/local-replays` + `localReplayFile` creation (solving Linux file-picker friction with hidden `.var/app/.../demos/`) and allowlisted `GET /downloads/bar-resume-launcher-{windows-amd64.exe,linux-amd64}` with a collapsible setup card in the Web UI.
- **Instant Replay Timeline & 2D Tactical Minimap Preview (`5ac9c4e`):**
  - Extended pure-TS `.sdfz` extraction (`37.9 ms` median on 36-min `Kings Assault v1.3`, 173 KB payload) to decode exact `NETMSG_STARTPOS (36)`, positional `NETMSG_COMMAND (11)` (`move`/`combat`/`build`), `NETMSG_MAPDRAW (32)` pings/labels, `NETMSG_CHAT (7)`, and resignations/disconnects.
  - Added `MapMetadataResolver` + authenticated `/api/rooms/:id/preview` & `/minimap` proxy (handling BAR's `.sd7`-suffixed `live_maps.validated.json` -> `api.bar-rts.com/maps/<slug>/texture-mq.jpg` with offline tactical-grid fallback).
  - Built interactive `<canvas>` Battle Intensity chart (click/drag scrubbing), live 2D Tactical Minimap (rolling 45s order activity overlay + start positions + map pings), and synchronized clickable Chat/Events feed (`Jump -15s`).
- **Live in-game telemetry & bulk AI controls (`5b048e3`):** Added `connectedPlayerNums`, `syncProgress`, and a 30-line sanitized `recentLogs` ring buffer to `RoomState` / `LaunchPanel` ("Live Server Log" drawer), green/amber `In-Game` / `Waiting for BAR...` slot badges on `RosterBoard`, and host bulk buttons (`Fill unclaimed with BARb AI` / `Set all AI to /take`).
- **`CLIENT_DISCONNECTED`, `WaitingForClients` immediate takeover & pre-`T` resigned-slot E2E (`a62064a`, patch `0006`):**
  - Broadened `GetResumeConnectionFlags` so a friend who closes/reopens BAR during `WaitingForClients` or `SyncBarrier` takes over immediately instead of hitting the 60s `ReconnectTimeout`, suppressed spurious pre-demo `Broadcast(SendPlayerLeft)` into `packetCache`, and emitted `[BarResume] CLIENT_DISCONNECTED player=<N>` across all disconnect paths.
  - Verified live on `Supreme Isthmus v2.1` (`2026-12-06`) resuming past early resignations (frame `3635` -> `3935`): analyzer + live Lua both confirmed `resignedSpec=true` & `resignedTeamDead=true` with matching sync checksums (`0x49f665b2` -> `0x5b8258b1`) and zero desyncs.
- **Host quickstart script (`scripts/start-host.sh`):** Added one-command host launcher with persistent `~/.bar-resume/host-secret`, artifact checks, LAN/public IP display, and router port-forward banner.

---

## Entry 9 — 2026-12-18 16:51 UTC: First Full 30-Minute Graphical Playtest, 8x Faster Headless Catch-Up & In-Game `[BAR Resume]` Notices

**Milestone:** A tester completed the first full 30-minute live graphical match resumed from a real BAR replay (`frame 10440` -> `54180`, 39,000+ live `BARb` AI commands, **zero desyncs**!). The playtest surfaced two high-impact UX & catch-up speed issues that we diagnosed and fixed immediately:

### Key Findings & Fixes
- **8x faster headless AI worker catch-up (`MatchRunner` high-bandwidth `springsettings.cfg` + `100x` `NETMSG_USER_SPEED` catch-up boost, patch `0007`):**
  - *Observed live:* The user's graphical BAR client caught up to `05:48` (`frame 10440`) quickly, while `worker-0` (`spring-headless`) sat at ~30% CPU and took ~2 minutes.
  - *Two root causes found:*
    1. `MatchRunner` wrote minimal `springsettings.cfg` files leaving `spring-dedicated` and `spring-headless` workers on Recoil's low defaults (`LinkIncomingMaxPacketRate = 64`, `LinkOutgoingBandwidth = 65536`, `UseNetMessageSmoothingBuffer = 1`, `ServerSleepTime = 5`). Updated `server/src/orchestrator/matchRunner.ts` to write high-bandwidth netcode keys (`LinkOutgoingBandwidth = 2097152`, `LinkIncomingMaxPacketRate = 4096`, `LinkIncomingPeakBandwidth/Sustained = 2097152`, `MaximumTransmissionUnit = 0`, `ServerSleepTime = 1`) for `spring-dedicated` and matching high-bandwidth + headless-stripped settings (`UseNetMessageSmoothingBuffer = 0`, `VSync = 0`, particles/shadows/grass/decals/water = `0`) for `spring-headless` AI workers, with unit coverage in `server/tests/matchRunner.test.ts`.
    2. Even with high-bandwidth netcode, auditing Recoil's `rts/Game/Game.cpp:1825-1836` revealed an `#ifdef HEADLESS` sleep throttle inside `CGame::SimFrame()` (`msecSleepTime = (1000 / (30 * gs->wantedSpeedFactor) - simTime) * 0.5`) that hard-caps stock `spring-headless` at **~60 sim fps** whenever `gs->wantedSpeedFactor == 1.0`! Broadcasting `SendUserSpeed(SERVER_PLAYER, 100.0f)` at the start of `ReplayingDemo` and restoring `SendUserSpeed(SERVER_PLAYER, userSpeedFactor)` (`1.0f`) at `EnterResumeSyncBarrier()` completely eliminates the headless sleep throttle during catch-up (and for mid-game reconnects replaying `packetCache`) without patching client binaries, altering audio pitch (`SendInternalSpeed`), or hurting graphical UI responsiveness (`GetNetMessageProcessingTimeLimit()`).
  - *Measured speedup:*
    - `Aurelia v4.1` (`targetFrame = 3600`, `test_public_bar_rts_replay_missing_map_and_barb_e2e`): **3,600-frame catch-up dropped from `61.73s` (~58 sim fps) to `7.75s` (~465 sim fps — 8.0x faster!)**, cutting total E2E runtime (including 60.5 MB map download, `BARb` attach, and +120 live frames) from **81.15s -> 26.76s**.
    - `Kings Assault v1.3` 4+1 sharded AI E2E (`server/tests/matchRunner.test.ts`, `targetFrame = 1800`): dropped from **54.1s -> 29.2s** total runtime (with zero desyncs).
- **Clear in-game `[BAR Resume]` status notices during `SyncBarrier` (`engine-patch/RecoilEngine/rts/Net/GameServer.{h,cpp}`, patch `0007`):**
  - *Observed live:* While paused at `SyncBarrier` waiting on slower clients or AI workers, players saw BAR's pause overlay with no explanation.
  - *Fix:* Added `SendResumeNoticeToConnectedClients(text, syncedOnly)` using `CBaseNetProtocol::Get().SendSystemMessage(SERVER_PLAYER, text)` sent directly to connected clients (`p.SendData(pkt)`) **without** touching `packetCache` (so transient status lines never pollute reconnect history).
  - Periodic `[BAR Resume] Paused while syncing at MM:SS (X/Y ready — waiting on: Name1, Name2)...` notices (every 4s + on ready-count changes, using configured `newName` / `worker.name`) are sent **only** to clients that have already reached `resumeSyncTargetFrame` (preventing a burst of queued stale notices when a slower client finishes catching up), followed by `[BAR Resume] All clients synced at MM:SS! Attaching BARb AI...`, `[BAR Resume] Ready! Resuming live match in <N>s...`, and `[BAR Resume] Match is LIVE! Have fun!` on unpause.
  - Verified live across `test-resume-controller.sh` (239/239 assertions), `matchRunner.test.ts` (8/8), `test_public_bar_rts_replay_missing_map_and_barb_e2e` (PASS, zero notice burst, exact `[BAR Resume]` sequence observed in client stdout), and `test_headless_resume.py -k reconnect` (2/2 PASS).

---

### Entry 10 — 2026-12-18 17:04 UTC — BAR Tactical UI, Public Security Hardening & Docker/GHCR Packaging
- **BAR Tactical Web UI Redesign (`477dfc4`):**
  - Reskinned the Web Lobby with a dark armored military RTS theme (`#070a0f` grid backdrop, `#0e131b` chamfered plates, BAR Gold `#f2a900`, Armada Steel-Blue vs. Cortex Crimson ally columns & preview canvas, Rajdhani/Inter/JetBrains Mono typography, custom SVG hex-chevron insignia) and removed all generic filler/waffle copy.
- **Public-Facing Security Hardening (`play.example.com` behind Nginx Reverse Proxy):**
  - Added `AuthRateLimiter` (`server/src/security/authRateLimiter.ts`) enforcing **instance-wide** progressive failed-auth lockouts (`30s` → `2m` → `10m` → `30m` across all IPs combined) plus per-IP lockouts and server-side failure delays across all auth/join/download/WS endpoints, with `TRUST_PROXY=1` support for Nginx `X-Forwarded-For` / `X-Forwarded-Proto`.
  - Added HMAC-SHA256 signed `HttpOnly; SameSite=Lax` (`Secure` on HTTPS) session cookies (`server/src/security/sessionCookie.ts`) with `/api/auth/{status,host,logout}`.
  - Enforced pre-upload host authentication **before `multer` parses multipart uploads** on `POST /api/rooms` (rejecting unauthenticated uploads with `401` and `Connection: close` before reading bytes), gated `/downloads/*` behind host or room-member auth, and added strict security headers (`CSP`, `X-Frame-Options: DENY`, `nosniff`, `noindex`).
  - Updated the Web UI to show only a minimal Host Sign-In / Room Join gate before authentication (no upload forms or download links exposed pre-auth), and to prominently embed direct Windows/Linux Launcher download links + copyable `install-uri` setup commands once past security.
- **Clean-Container Support & Docker/GHCR Packaging (`Dockerfile`, `.github/workflows/docker.yml`, `docs/UNRAID_DEPLOY.md`):**
  - Extended `MatchRunner` with `BAR_ENGINE_DIR` / `BAR_ENGINES_ROOT` resolution and automatic creation of fresh `barDataDir === assetCacheDir` (`/data/cache`) for Unraid volume mounts with no pre-installed BAR client.
  - Built a 5-stage `Dockerfile` compiling patched Recoil `2026.09.03` `spring-dedicated`, bundling stock `recoil_2026.09.03` (`spring-headless`, `pr-downloader`, `BARb`), cross-compiling Windows & Linux Go launchers, and packaging Node 22 + compiled server/web artifacts into `ghcr.io/mawoodmain/bar-resume:latest` (`8453/TCP` Web/WS + `8452/UDP` game traffic).

---

### Entry 11 — 2026-12-18 18:45 UTC — Live Cross-Platform Unraid Test & BARb AI Worker NAS Loading Fix
- **First Live Unraid + Cross-Platform Test (`play.example.com`):**
  - Diagnosed `br0` macvlan isolation (`192.168.50.10` NPM couldn't reach Unraid host IP `192.168.50.20`) → moved `bar-resume` onto `br0` (`192.168.50.30`), verified `https://play.example.com` live with Let's Encrypt TLS, and spotted an unrelated `192.168.50.10` IP conflict with another device.
  - Added BAR tactical favicon/app icons, self-installing double-click Windows launcher (`%LOCALAPPDATA%\BAR-Resume\bar-resume-launcher.exe`, zero PowerShell needed), exact-revision GitHub source audit link, and 30-day cookie persistence (`bar_resume_host`, `bar_resume_room`, `bar_resume_player_name`, `bar_resume_room_passcode` with auto-clear on wrong password).
  - Real Linux (`PlayerOne`) + Windows (`PlayerTwo`) clients connected over `game.example.com:8452/UDP` with 100% matching map/mod checksums and resumed live human play cleanly.
- **Root Cause & Fix for Multi-BARb Timeout on Unraid NAS (`patch 0008` + `MatchRunner`):**
  - When 2 `spring-headless` AI workers booted simultaneously in empty `/tmp` directories on the NAS, both inflated 19,072 BAR archive files (~3.28 GB) in parallel (~2m total), tripping `InitialNetworkTimeout = 60` in `spring-dedicated` while still loading; their post-load auto-reconnect then failed with `-> User is not ingame`.
  - **Engine patch `0008` (`GameServer.cpp`):** Never timeout-kill local `IsAIWorkerPlayer` connections during `WaitingForClients` (`MatchRunner` already monitors OS exit directly).
  - **`MatchRunner`:** Bumped server/worker timeouts (`InitialNetworkTimeout`/`NetworkTimeout`/`ReconnectTimeout`/`HangTimeout`) from `60` → `300`, added persistent `<assetCacheDir>/cache/paths` symlink + `ArchiveCache*.lua` pre-seeding and atomic write-back (skipping the 19,072-file scan on repeat runs), and staggered multi-worker spawns (`1500ms`).
  - **Launcher & Web Lobby:** Added `LogFlush = 1` + `60s` connect timeouts in isolated client `springsettings.cfg`, and disabled the **Launch BAR** button with `"Downloading map/game on server…"` while `pr-downloader` is still fetching assets.

### 12. 2026-12-18 19:00 UTC — Live Playtest Polish: Real Player Names from Frame -1, Takeable Unclaimed Teammates, Stop-Match Confirmation & In-Room Replay Switching
- **Actual player names everywhere (`0009`):** `CResumeController::RewriteSetupTextPlayerNames` now rewrites `[PLAYER<n>] Name=...;` inside `GameData`'s TDF `setupText` before `NETMSG_GAMEDATA` is sent (preserving `mapChecksum`, `modChecksum`, and `randomSeed`, sanitizing TDF-unsafe chars, and disambiguating unclaimed collisions with `_orig`). During `ReplayingDemo`, `GameServer` also substitutes `players[n].name` into replayed demo `NETMSG_PLAYERNAME` packets so `player->active = true` runs at the exact demo frame without overwriting lobby names back to original replay names. Verified in live 2-client headless E2E (`[Initial Spawn]`, HUD/chat, `frame=1800..2100`, zero desyncs).
- **Takeable unclaimed slots (`0009`):** Added `CGameServer::DisconnectUnclaimedResumeSlots()` right before unpausing `SyncBarrier -> Live`. For every unclaimed slot on an AllyTeam that has at least one live human or AI controller (plus unclaimed spectators), the server broadcasts `NETMSG_PLAYERLEFT(playerNum, 0)` (normal connection drop without resigning), causing BAR's `cmd_idle_players.lua` to drop `numActivePlayers` to `0` so teammates immediately get the `[Take]` button and `/take` command while keeping units alive. AI-assigned slots and completely uncontrolled AllyTeams are left intact so BAR's `game_end.lua` never triggers spurious team/allyTeam wipeouts.
- **Stop Match confirmation:** `LaunchPanel` now requires a two-step confirmation (`Stop Match` → distinct inline `Are you sure?` panel with `Cancel` / `Yes, Stop Match`, disabling the original button to prevent double-click accidents, auto-cancelling after 10s).
- **In-room replay switching:** Added `POST /api/rooms/:id/replay` + `RoomManager.replaceReplay` + host **Change Replay** inline drawer in `TimelinePicker` (supporting Replay URL, `.sdfz` upload, and Server Replays), preserving `roomId`, passcode, members, and live WebSockets while resetting claims/readiness, invalidating `previewCache`, and pushing the new replay/map/minimap/roster live to every connected friend.
- **Clean AI worker exit at GameOver:** After a full 46-minute 4-human vs 4-BARb live match on Unraid completed cleanly, `AI worker 0` (`spring-headless`) exited cleanly (`code=0`) at GameOver while humans were still on the post-game stats screen (`spring-dedicated` still ticking `LIVE_SYNC`), causing `MatchRunner` to flag `ERROR` and terminate the server early. Updated `MatchRunner` so a clean (`code=0, signal=null`) AI worker exit during `LIVE` is logged without erroring or killing `spring-dedicated` (letting players finish viewing post-game stats until `spring-dedicated` exits cleanly as `STOPPED`), and stripped noisy `[VFS]`/`[~CPoolArchive]` teardown lines from real worker crash tails.
- **Dynamic "Join as Spectator" slots:** Added `claim_spectator` WS message + `RoomManager.claimSpectator` + always-visible **Spectators** header with a **Join as Spectator** button in `RosterBoard`. Friends can now spectate any replay even when it had zero original spectators (allocates a dynamic spectator slot strictly above `maxPlayerNumSeen`, preserved across timeline scrubs and automatically pruned when unclaimed or switched).
- **46-BARb mega-game RAM scaling fix (`0010`):** Live 46-BARb test on Unraid spawned 12 `spring-headless` processes (`maxAIsPerWorker=4`), consuming `23.6 GiB` RAM (~2 GiB fixed engine/map footprint per process) and wedging the 31 GiB NAS (`load 89`). Bumped `DEFAULT_MAX_AIS_PER_WORKER` to `24` (configurable via `BAR_RESUME_MAX_AIS_PER_WORKER`) so 46 BARbs run in just 2–3 worker processes (~5–7 GiB total), scaled `GameServer.cpp`'s AI attach barrier timeout dynamically (`clamp(count*3, 30, 180)` seconds) with live `"Attaching BARb AI (X/N ready)..."` progress notices (`0010`), and added an AI worker & estimated RAM hint to `LaunchPanel`.
- **Relaxed auth rate limiter & Force Start (`0011`):** Relaxed `AuthRateLimiter` defaults (`perIp: 20/40/80 -> 15s/60s/5m`, `global: 60/120/250 -> 15s/60s/5m`, `350ms` delay, `10m` window) so friends retrying stale cookies/passcodes aren't locked out. Added host **Force Start** (WS `force_start` + 2-step confirmation in `LaunchPanel` + `<resume.json>.forcestart` trigger consumed in `WaitingForClients` once connected clients & all AI workers are `INGAME`); `DisconnectUnclaimedResumeSlots` now also broadcasts `NETMSG_PLAYERLEFT(playerNum, 0)` for any unconnected human slot so teammates can immediately `/take` their units (while preserving their slot password for mid-game reconnect).
- **Per-player live loading telemetry, collapsible launcher box & dead-team AI skip (`0012`):** Collapsed `LauncherDownloadBox` by default on both the entry page (`CreateRoom`) and lobby sidebar (`LaunchPanel`). Added `CLIENT_LOADED` and `CLIENT_SYNCED` engine telemetry lines + `MatchTelemetry.playerStates` so every player's live phase (`Waiting for BAR…` → `Loading map…` → `Loaded ✓` → `Catching up…` / `Syncing…` → `Synced ✓` → `In-Game` / `Disconnected`) is displayed in both `LaunchPanel` and `RosterBoard`. Also wired `BAR_RESUME_AI_SKIP:<teamId>` from `bar_resume_ai_worker.lua` plus a 15s AI-attach idle fallback in `GameServer.cpp` so already-dead teams at `targetFrame` (like `team=30` in the 25v25 test) never stall the attach barrier.
- **Launcher user settings preservation (`LuaUI/Config/BYAR.lua` + `uikeys.txt`):** Discovered BAR's `luaui/barwidgets.lua` loads `LuaUI/Config/BYAR.lua` via raw `io.open()` relative to `--write-dir` (ignoring `SPRING_DATADIR`), causing widget toggles, HUD layout, keybinds, and presets to fall back to defaults in isolated temp dirs. Added `seedIsolatedUserSettings` in `launcher/internal/launch/launch.go` to read-only copy `uikeys.txt`, `optionsPresets.json`, `chobby_config.json`, `favourite_maps.txt`, `LuaUI/Config/*` (skipping `pip_history.bin`), and `LuaMenu/Config/*`, plus merge engine + user `springsettings.cfg`, without touching the user's stock BAR install.

---

### Entry 13 — 2026-12-18 22:07 UTC — Custom BAR Lobbies v1 (Dual-Mode Rooms, Dynamic ModOptions, Start Boxes & Live Headless E2E)

**Milestone:** Implemented a full first pass of **Custom BAR Lobbies** (`mode: 'custom' | 'resume'`) on branch `support_custom_lobbies` — making creating fresh BAR games from scratch the primary room experience while keeping Replay Resume intact as a sibling mode, with zero C++ engine patches required and future custom `.sdz` mutator hooks built in.

### Key Architectural Highlights
- **Zero-patch Recoil dedicated hosting (`AutohostInterface` + `script.txt`):** Confirmed patched `spring-dedicated` falls through to stock `script.txt` hosting when `--resume-demo` is omitted and natively exposes Recoil's UDP `AutohostInterface` (`SERVER_STARTED`, `PLAYER_JOINED`, `PLAYER_READY`, `PLAYER_LEFT`, `SERVER_STARTPLAYING`, `SERVER_GAMEOVER`, `/forcestart`). Built `server/src/orchestrator/scriptGenerator.ts`, `server/src/orchestrator/autohostUdp.ts`, and `MatchRunner`'s `custom` branch — including unconditional `ensureAssets`, `games/` read-only mount (for future `.sdz` mutators), space-to-underscore player name sanitization matching `ClientSetup::SanityCheck`, and deferred `spring-headless` AI worker spawning on first human join (avoiding Recoil's 30s `CheckForGameStart` auto-start before humans launch BAR).
- **Live BAR Catalog, Dynamic `ModOptions.lua` Parser & Presets (`server/src/catalog/`):** Built a zero-dependency pure-TS Lua parser that reads BAR's `ModOptions.lua` (all 10 sections, lock/unlock rules, `tweakdefs1..29`/`tweakunits1..29`), `LuaAI.lua` (`RaptorsAI`, `ScavengersAI`, `SimpleAI`, etc.), and `BARb` profiles straight from BAR's installed `.sdp` + `pool/` (with offline fallback); combined BAR's official `lobby_maps.validated.json` + `teiserver_maps.validated.json` (228 live maps with official startbox polygons & `mapmetadata_startboxes_set`); and added `PresetStore` with built-in presets + Chobby `optionsPresets.json` import.
- **Dual-Mode `RoomManager`, REST/WS API & Custom Lobby Web UI:** Extended `shared/src/types.ts`, `RoomManager`, `server/src/index.ts`, and `web/src/` with `MapAndBoxesPanel` (searchable map browser + official polygon presets + interactive click-drag start boxes), `ModOptionsPanel` (section tabs, search, Modified Only filter, base64-decoded Lua Tweaks editor, preset save/apply/Chobby import), custom `RosterBoard` (flexible AllyTeams, Join Team, Factions, Colors, Handicaps, `BARb` profiles + LuaAIs, Balance Teams, Kick), and live `LobbyChat`.
- **Verification:** Full monorepo build (`tsc -b && vite build`) + **13/13 Vitest suites, 107/107 tests passing**, including a real live headless Custom Lobby E2E test (`spring-dedicated` + `spring-headless` human client + deferred sharded `BARb` AI worker transitioning cleanly through `AutohostInterface` `LIVE` and `STOPPED`).

---

### Entry 14 — 2026-12-18 22:38 UTC — End-to-End Custom Unit & Building `.sdz` Mutator Pack (`bar-resume-test-pack`)

**Milestone:** Built the full custom unit/building mutator pipeline (Server `.sdz` packaging + Go launcher SHA-256 downloader/cache + Web UI pack picker) AND authored the first 4 fully custom BAR units & buildings with brand-new procedural 3D `.s3o` models, RGBA `.png` textures (`tex1` + `tex2` glow/specular), 128×128 `.dds` build icons, LUS animation scripts, i18n JSON, and `GG.DynamicBuildOptions` build-menu integration.

### Key Highlights
- **Custom 3D Models & Pack (`scripts/generate-test-mutator.py`, `mutators/bar-resume-test-pack/`):**
  - **Arc Spire (`zzz_test_arc_spire`):** Custom energy building (+120 E/s, 400 storage), 4 articulated `.s3o` pieces (`base`, counter-spinning `ring1`/`ring2`, bobbing `core`).
  - **Railgun Bastion (`zzz_test_rail_bastion`):** Custom heavy twin-rail defense turret, 7 articulated `.s3o` pieces (`base`, `turret`, `sleeves`, recoiling `barrel1`/`barrel2`, `flare1`/`flare2`).
  - **Prism Vanguard (`zzz_test_prism_tank`):** Custom prismatic beam assault tank, 4 articulated `.s3o` pieces (`base`, `turret`, `barrel`, `flare`).
  - **Sky Striker (`zzz_test_sky_striker`):** Custom twin-turbine plasma gunship, 8 articulated `.s3o` pieces (`base`, `wingl`/`wingr`, spinning `rotorl`/`rotorr`, chin `turret`, `flare1`/`flare2`).
  - Wired into Commanders, T1/T2 Constructors, Vehicle/Bot Labs, and Aircraft Plants cleanly via `luarules/gadgets/zzz_mutator_buildoptions.lua` (`GG.DynamicBuildOptions.Add`) + localized via `language/en/zzz_bar_resume_test_pack.json` without shadowing any stock BAR `unitdefs_post.lua` file.
- **Server & Launcher Distribution (`server/src/mutators/`, `launcher/internal/launch/launch.go`, `web/`):**
  - Pure-TS deterministic ZIP builder (`zipBuilder.ts`) + `MutatorService` dynamically stamps `modinfo.lua` (`depend = { "<room gameType>" }`) and serves authenticated `/api/rooms/:id/mutators/:id.sdz` (~1.05 MB).
  - `MatchRunner.mountCustomMutators` safely replaces symlinked `games/` with a real isolated directory so read-only `barDataDir/games` is never touched.
  - Go launcher enforces strict same-origin downloads + redirect guard + 100 MiB cap + SHA-256 verification, caches under `<cacheDir>/mutators/<sha256>.sdz`, and mounts into `<isolatedDir>/games/<fileName>`.
- **Live Recoil Headless Verification:** Spawned real `spring-dedicated` + `spring-headless` with `bar-resume-test-pack`, confirmed all 4 UnitDefs (`id=575..578`) and Commander build-menu options loaded cleanly, and commanded the live Commander to construct all 4 custom units/buildings to `100%` completion with exact piece counts (`4, 7, 4, 8`) and zero S3O/LUS/i18n errors.

---

### 2026-12-18 23:20 UTC — Custom Lobby UX Overhaul & Map Browser Repair (`feat/custom-unit-mutators`)
- **Live Playtest Confirmation:** User live-playtested all 4 custom units & buildings in `bar-resume-test-pack` inside BAR and confirmed all 4 worked.
- **Map Browser Thumbnail Fix & Popularity Tracking:**
  - Root-caused missing preview thumbnails: `.map-picker-grid` lacked `grid-auto-rows: max-content; align-content: start; min-height: 0;`, causing CSS Grid inside the fixed-height flex modal to compress 120 cards into 22px strips and collapse `.map-card-thumb-wrap` to `0px`. Fixed with explicit `4:3` card layout, `Escape` close, and `48`-card `Show More` pagination.
  - Added persistent server-side `MapStatsStore` (`<assetCacheDir>/map-stats.json`, atomic temp-file write) recording `playCount` and `lastPlayedAt` whenever a match starts (`custom` or `resume`), surfaced on `GET /api/catalog/maps`, Map Browser cards/badges, and Sort modes (`Popular`, `Recently Played`, `A–Z`, `Size`).
- **Roster, FFA, & Member UX:**
  - Removed redundant faction & team `<select>` dropdowns from custom lobby cards; replaced Bonus with an inline popover (presets + slider + steppers) and `+ Add Bot` with a categorized multi-add popover (`×1/×2/×4`, BARb/PvE/Simple).
  - Separated true teamless **FFA** mode (`customLobby.isFfa`, unique `allyTeamId = 0..N-1` per combatant, `P1/P2/...` startboxes, no Team columns) from team counts (`2 Teams`–`8 Teams` without misleading FFA labels).
  - Enforced no stateless members in custom mode (every joiner is auto-seated or spectating; `unclaim_slot` and removing human slots rejected), added host `Kick` buttons in both `RosterBoard` and `Lobby Members`, moved `Copy Link` onto the top header `ROOM` pill, and removed the right-sidebar `Invite Link` box.
- **ModOptions Ordering, Scroll Stability & Server Presets:**
  - Fixed BAR section ordering (`Main` first, `Extras`, `Experimental`, `Raptors`, `Scavengers`, `Other`, `Cheats` last) in both `modOptionsParser.ts` and `ModOptionsPanel.ts` (previously inverted ascending by BAR's `weight`, putting `Cheats` first).
  - Wrapped options in a fixed-height `.modopt-scroll-viewport` (`480px`, preserving `scrollTop`) so narrow search filters never shrink page height or drag scroll; surfaced **`Server Presets`** (`Saved on server`, persisted in `<assetCacheDir>/presets.json`).
- **Verification:** Live browser verification on `http://localhost:3000` confirmed 4:3 map thumbnails (`234×175.6px`), `0px` scroll jump during search, teamless FFA view, header Copy Link, and 0 console/API errors; full suite `npm run build && npm test` passed (`14/14` test files, `125/125` tests).

---

### 2026-12-18 23:41 UTC — Shift-Lasso Startbox Polygons, Minimal Collapsible Sidebar, Floating Chat & Granular Custom Units (`feat/custom-unit-mutators`)
- **Shift-Lasso Custom Startboxes & BAR Native Polygon Encoding:**
  - Added `CustomAllyTeamConfig.startPoly?: StartBoxPoint[]` (`0..1` normalized vertices) and pure RDP simplification/edge-clamping helpers (`simplifyStartPolygon`, `clampPointToMap`, `polygonBoundingRect`, `normalizePolyPoints`).
  - `MapAndBoxesPanel` supports holding `Shift` + drag to free-draw custom lasso polygons with live canvas preview, pointer-captured edge conformance along `[0, 1]` borders in both box and lasso modes, automatic preservation of other teams' polygons, and a subtle caption below the map.
  - `scriptGenerator.ts` encodes custom polygons into BAR's canonical `mapmetadata_startbox_override` (`base64url(zlib(json))` in `0..200` space, verified against BAR's `luarules/gadgets/include/startbox_utilities.lua`).
- **Top-Bar Leave, Collapsible Minimal Right Pane & Floating Chat Bubble:**
  - Moved `Leave` to `.header-pills` in `main.ts` and removed it from the bottom of `LaunchPanel`.
  - Added `localStorage`-persisted collapse toggle (`Collapse ▸` / `◂ Expand`) on `Match Control` narrowing `.lobby-sidebar` from `360px` to a sticky `210px` minimal dock (`Ready`, `Start Match` / `Force Start` / `Stop Match`, `Launch BAR`).
  - Detached `LobbyChat` into a fixed bottom-right floating corner bubble (`button.chat-fab` with unread badge + expandable `section.chat-popover` + `Escape` close).
- **Granular Custom Unit Toggles & Per-Unit Options (`docs/CUSTOM_UNIT_GRANULAR_OPTIONS.md`):**
  - Extended `mutators/bar-resume-test-pack/pack.json` with `files`, `builders` (`commander`/`t1`/`t2`), and `options` (`commander_buildable`, `constructor_tier`/`factory_tier`, `cost_mult`, `health_mult`, `energy_mult`/`damage_mult`).
  - `MutatorService.buildComposedUnitsForGameType` composes a deterministic `.sdz` (`custom-units-<hash12>`) containing **only** enabled units' assets, filtered English i18n, Lua 5.1 `Spring.GetModOptions()` unitdef stat wrappers (`unitdef_scale`, `unitdef_set`, `weapon_damage_scale`, `customparam`), and a dynamic `zzz_mutator_buildoptions.lua` reading `barcu_<unitId>_<optKey>` — keeping `.sdz` SHA-256 invariant while tuning balance options.
  - Upgraded `ModOptionsPanel` with per-unit toggles, pack `Enable All`/`Disable All`, expandable `Options ▾` drawers, and Server Preset persistence (`PresetStore.enabledCustomUnits`).
- **Verification:** Live headless Recoil probe verified partial `.sdz` inclusion (`prism_exists=true`, `spire_exists=false`), live UnitDef scaling (`metalCost=160` at `0.5×`, `health=4400` at `2.0×`, `dmg0=278` at `1.5×`), and clean `game_startbox_config.lua` loading of `mapmetadata_startbox_override`. Live browser check confirmed Shift-drawn edge-clamped polygon, `360px -> 210px` sidebar collapse (`+150px` primary workspace), floating chat bubble, and clean granular unit pack drawer with `0` console errors. Full suite: `14/14` test files, `136/136` tests passing.

---

### 2026-12-18 23:56 UTC — Auth Antispam Relaxation, Minimal Meta, Top-Bar Launcher Modal & Functional Custom Units Modal (`feat/custom-unit-mutators`)
- **Auth Rate Limiter & Antispam Tuning (`authRateLimiter.ts`, `server/src/index.ts`):**
  - Relaxed production defaults (`windowMs: 5m`, `failDelayMs: 150ms`, per-IP steps `40 -> 10s / 100 -> 30s / 200 -> 2m`, global `150 -> 10s / 350 -> 30s / 750 -> 2m`).
  - Scoped brute-force failure recording strictly to credential-entry endpoints (`POST /api/auth/host`, `requireHostAuthPreUpload`, `GET /api/local-replays`, `POST /api/rooms/:id/join`). Passive/token-authenticated read routes (`GET /api/rooms/:id`, `/preview`, `/minimap`, `/launch`, `/mutators/:file`, `/api/catalog/*`, `GET /api/presets`, `GET /downloads/*`) and `/ws` 401 upgrades no longer record failures or sleep, eliminating false-positive lockouts on room restarts/reconnects while keeping brute-force lockout protection intact (`securityHardening.test.ts` regression added).
- **Minimal Metadata, Default-Collapsed Right Pane & Top-Bar Launcher Modal:**
  - Replaced noisy boxed `.meta-chips` in `MapAndBoxesPanel`, `TimelinePicker`, and `LaunchPanel` with a clean muted inline metadata line (`24×24 · By Nikuksis · Certified`) + unobtrusive `ⓘ` popover for technical IDs (`Map ID`, `Game`, `Engine`).
  - Defaulted `LaunchPanel` right pane to collapsed (`210px` minimal sticky dock) when unset in `localStorage`, removed the sidebar `<details>` launcher box, and moved Launcher download to a top-bar `⬇ Launcher` (OS-aware direct download) + `?` help modal (`LauncherDownloadBox.ts`, `main.ts`).
- **Functional Custom Units Modal (No "Packs" Concept in UI):**
  - Added `CustomUnitCategory` (`economy`, `defense`, `ground`, `air`, `naval`, `experimental`, `utility`) in `shared/src/types.ts`, `pack.json`, and `MutatorService`.
  - Replaced "Custom Unit Packs (Mutators)" cards in `ModOptionsPanel` with a compact `Custom Units` bar + `Manage Custom Units` modal flattening all units into functional categories (`Economy & Energy`, `Defense & Fortifications`, `Ground Combat`, `Air & Gunships`) with search, category tabs, `Enable All`/`Clear All`, per-unit toggles, and live scroll-preserving `Options ▾` drawers.
- **Verification:** `npm run build && npm run typecheck && npm test` passed (`14/14` test files, `138/138` tests). Live browser verification confirmed default `210px` collapsed sidebar, top-bar `⬇ Launcher | ? | Leave`, `0` map `.meta-chip` boxes + working `ⓘ` popover, and the functional Custom Units modal with `0` console errors.

---

### 2026-12-19 00:10 UTC — Launcher Availability Sense, Launch-Click Watchdog & Version Handshake (`feat/custom-unit-mutators`)
- **Go Launcher `0.2.0` (`launcher/internal/launch/launch.go`, `main.go`, `launcher/dist/`):**
  - Exported `LauncherVersion = "0.2.0"`, set `User-Agent: bar-resume-launcher/0.2.0` and `X-Bar-Resume-Launcher-Version: 0.2.0` on `/launch` and mutator download requests, and rebuilt both Linux (`bar-resume-launcher-linux-amd64`) and Windows (`bar-resume-launcher-windows-amd64.exe`) binaries.
- **Server Handshake & Semver Check (`server/src/index.ts`, `shared/src/types.ts`):**
  - Added `launcher_handshake` WS event emitted strictly to the launching member when `GET /api/rooms/:id/launch` is called by the native Go launcher (`X-Bar-Resume-Launcher-Version` or `bar-resume-launcher/` / `Go-http-client/` UA, explicitly ignoring `X-Bar-Resume-Client: web-preview`).
  - Added `isLauncherVersionOutdated` against `MIN_RECOMMENDED_LAUNCHER_VERSION = '0.2.0'` so legacy `0.1.0` launchers trigger `outdated: true`.
- **Web UI Sense & Watchdog (`web/src/main.ts`, `LaunchPanel.ts`, `LauncherDownloadBox.ts`, `api.ts`, `styles.css`):**
  - Persists browser launcher state in `localStorage` (`bar_resume_launcher_state`): first-time visitors see a subtle amber `.is-first-visit` highlight on top-bar `⬇ Launcher`, verified users see a quiet `.is-verified` state, and outdated launchers switch to amber `⬇ Update Launcher` + non-blocking warning banner.
  - Clicking `Launch BAR` runs a `3200ms` watchdog that cancels on `launcher_handshake`, `window.blur`, or `document.visibilitychange`, and otherwise opens the Launcher Help & Download modal with a contextual warning notice.
- **Verification:** `npm run build && npm run typecheck && npm test` (`14/14` test files, `143/143` tests) and `cd launcher && go test ./...` all passed.

---

### 2026-12-19 00:30 UTC — Full Rebrand to Within Reason (`within-reason://`), GitHub/GHCR & Unraid Migration
- **Codebase & Workspaces:** Renamed root and workspace packages (`within-reason`, `@within-reason/{shared,server,web}`), Web UI title/branding (`WITHIN REASON`), cookies/storage keys (`within_reason_*`), AI worker (`within_reason_ai_worker.lua`, `within_reason_worker.json`), mutator test pack (`mutators/within-reason-test-pack/`), and in-game SyncBarrier chat notices (`[Within Reason]` in `engine-patch/patches/{0007,0010,0011,0012}`).
- **Go Launcher `0.3.0` (`within-reason://`):** Switched URI scheme to `within-reason://join?...`, renamed Go module (`within-reason/launcher`), command (`cmd/within-reason-launcher`), XDG/Windows registry entries, cache/log dir (`~/.within-reason`, `%LOCALAPPDATA%\within-reason`), and headers (`within-reason-launcher/0.3.0`, `X-Within-Reason-Launcher-Version: 0.3.0`).
- **Backwards Compatibility:** Server falls back to legacy `BAR_RESUME_{HOST_SECRET,CACHE_DIR,MAX_AIS_PER_WORKER}` env vars when `WITHIN_REASON_*` is unset and treats legacy `bar-resume-launcher/*` clients as outdated to trigger the in-app **Update Launcher** prompt.
- **GitHub, GHCR & Unraid:** Renamed `MAWoodMain/bar-resume` → `MAWoodMain/within-reason`, published `ghcr.io/mawoodmain/within-reason:latest`, migrated Unraid container on `Custom : br0` (`192.168.50.30`, `play.example.com` unchanged) + `/mnt/user/appdata/within-reason`, and cleaned up old `bar-resume` container/template.

---

### 2026-12-19 11:22 UTC — Drop-In Custom Units (`mutators/units/<id>/`), Mode Scoping & Contributor Agent Guide (`feat/custom-units-contributor-workflow`)
- **Zero-Conflict Drop-In Layout (`server/src/mutators/mutatorService.ts`, `unitValidator.ts`, `shared/src/types.ts`):**
  - Added automatic discovery of standalone custom units and buildings under `mutators/units/<unit_id>/unit.json` with auto-collected BAR VFS assets (ignoring `unit.json`, `modinfo.lua`, `pack.json`, root `*.md`, `.*`, `source/**`, and auto-merging `language/en/*.json`) and symlink-escape protection via `fs.realpathSync`.
  - Retired `mutators/within-reason-test-pack/` cleanly and migrated all 4 example units/buildings (`zzz_test_arc_spire`, `zzz_test_rail_bastion`, `zzz_test_prism_tank`, `zzz_test_sky_striker`) into `mutators/units/<id>/` (updating `scripts/generate-test-mutator.py` and switching Vitest to dynamically validate all discovered units).
- **Mode & Purpose Scoping (`modes`, `author`, `tags`):**
  - Extended `BarMutatorUnitSummary` with `modes?: ('standard' | 'moba' | 'internal')[]` (default `['standard']` for standalone units, `['internal']` for `kind: 'mode'` packs like `moba-rift`), `author`, and `tags`.
  - Exposed mode-filtered `GET /api/catalog/custom-units` and `units` on `GET /api/catalog/mutators`, enforced `gameMode` on room creation & WS `update_custom_config`, and updated `ModOptionsPanel` to filter by room mode, show `by <author>`, search author/tags, and strip mode-incompatible units when applying Server Presets.
- **Validation Tooling, Engine Smoke Test, CI & Agent Guide:**
  - Added `npm run validate:units` (`cliValidate.ts` — checks manifest, `zzz_` ID/folder match, builder-group refs, building `yardmap` cell counts & movement sanity, `.s3o` headers + textures, image magic bytes, Lua syntax, `.sdz` composition, and cross-unit VFS collisions), `npm run verify:unit -- <id>` (`cliVerifyEngine.ts` — isolated `.test-sandbox/` `spring-headless` smoke test verifying `UnitDefNames`, `barcu_*` scaling, spawning, and `GG.DynamicBuildOptions`), `.github/workflows/ci.yml`, root `AGENTS.md`, and `docs/CUSTOM_UNIT_AGENT_GUIDE.md`.

---

### 2026-12-19 12:45 UTC — Dogfood Test, 10 T3/T4 Economy & Nano Turret Buildings, Validator/CLI Upgrades & Guide Polish
- **Cold-Agent Dogfood Test & 10 New Custom Buildings (`mutators/units/zzz_eco_*`):**
  - Ran a cold contributor subagent in an isolated worktree using only the repo's `AGENTS.md` and `docs/CUSTOM_UNIT_AGENT_GUIDE.md` to build a T3 & T4 economy expansion + higher-tier build turrets with zero edits to existing files.
  - Imported all 10 custom-modeled buildings into `mutators/units/`: `zzz_eco_t2_nano_turret`, `zzz_eco_t3_nano_spire`, `zzz_eco_t4_nano_array` (T2–T4 stationary NANO build turrets), `zzz_eco_t3_fusion_reactor`, `zzz_eco_t3_energy_converter`, `zzz_eco_t3_metal_extractor` (upgraded to stock BAR's 64-cell `h ` mex yardmap for in-place `armmoho` upgrades), `zzz_eco_t3_resource_vault`, `zzz_eco_t4_singularity_reactor`, `zzz_eco_t4_matter_synthesizer`, and `zzz_eco_t4_quantum_vault`.
- **Validator, Example & Multi-Unit Verify Improvements (`unitValidator.ts`, `cliVerifyEngine.ts`, `zzz_test_arc_spire`):**
  - Allowed stationary `movementclass = "NANO"` build turrets without false `BUILDING_HAS_MOVEMENT` warnings; added high-res `h ` yardmap length validation (`(fx*2)*(fz*2)`); added `ENERGY_CONVERTER_REQUIRES_COB` warning when `energyconv_capacity` uses LUS `.lua` (BAR's `game_energy_conversion.lua` calls `Spring.CallCOBScript(..., "MMStatus", ...)`); added `MISSING_SCALED_UNITDEF_FIELD` warning when a `unitdef_scale` field is missing from `units/<id>.lua`.
  - Fixed `zzz_test_arc_spire` (`units/zzz_test_arc_spire.lua` + `scripts/generate-test-mutator.py`) to set `energymake = 120` so its `energy_mult` slider works properly.
  - Upgraded `npm run verify:unit` to accept multiple unit IDs in a single composed `.sdz` smoke test (`10/10` `zzz_eco_*` buildings verified together in 16s).
- **Agent Guide Expansion (`docs/CUSTOM_UNIT_AGENT_GUIDE.md`, `AGENTS.md`):**
  - Added Visual Progress Checkpoints (concept art & studio Blue/Red 3D renders for early user review), Automated Balance & Pacing Playtesting guidance, and Special BAR Building Recipes & Gotchas (NANO build turrets, `.cob` energy converters, `h ` mex yardmaps, and top-level `unitdef_scale` rules).

---

### 2026-12-19 14:27 UTC — Tier Start (T2 / T3 / T4 Skip-Start Mode), Feature-Pack Composition & Headless Verifier (`feat/tier-start`)
- **Declarative Feature Pack (`mutators/features/tier-start/`):**
  - Added `luarules/configs/zzz_tier_start_config.lua` (single source of truth for `FACTORIES`, `CONSTRUCTORS` with `keepT2Constructor` support, `ECONOMY` blueprints with `matchPowerId` pairings, `WATER_ALLOWED_TIERS = { t2 = true }`, `PLACEMENT` constants, and runtime `UnitDefNames` fallback resolution) and `luarules/gadgets/zzz_tier_start.lua` (`GameFrame(1)` smart-placement gadget).
  - Gadget enforces two-pass nearest-commander metal spot partitioning (`partitionMetalSpots` + `spawnDiscreteMexes` before `spawnBaseForTeam`), descending cumulative factory ladders (`t1 .. targetTier`) with `Spring.Pos2BuildPos(..., facing)` + `Spring.TestMoveOrder` exit-lane clearance, volatile reactor rear spacing, `0.80` energy-stall converter capping, `0.90` storage-clamped resource stockpiles (with `GameFrame(2)` top-up), and T2 coastal vs. pure-water Sea starts (with landlocked fallback).
- **Mutator Composition, Server Validation & Lobby UI (`mutatorService.ts`, `roomManager.ts`, `shared/src/types.ts`, `web/src/`):**
  - Extended `MutatorService` with `TIER_START_FEATURE_ID = 'tier-start'` and `buildStandardMutatorForGameType({ unitIds, featureIds, ... })` to compose selected `mutators/units/` and `mutators/features/tier-start/` into one deterministic `custom-std-<hash>.sdz`.
  - Added `TierStartConfig` / `TierStartBranch` contracts, T4 unit gating (`TIER_START_REQUIRED_T4_UNITS`), T2-only Sea branch guards, `buildCustomLaunchPlan()` emission of `zzz_tier_start_*` + ephemeral `quick_start = 'disabled'`, preset persistence (`tierStart`, `bots[].startBranch`), `ModOptionsPanel` Tier Start bar + Eco Scale slider + one-click `Enable T4 Eco` / `Enable Custom T3 Eco` helpers, and `RosterBoard` per-slot `Starting Type` selector.
- **Headless Engine Verification & Agent Guide (`scripts/verify-tier-start.mjs`, `docs/TIER_START_GUIDE.md`):**
  - Added isolated `.test-sandbox/` `spring-headless` + `BARb` harness (`npm run verify:tier-start`) covering `t2`, `t2_2x`, `t3_stock`, `t3_custom`, `t4_custom`, `t2_coastal`, and `t2_landlocked` (+ live 78+ stock Armada/Cortex/Legion `UnitDefNames` audit), plus `docs/TIER_START_GUIDE.md` and updated `AGENTS.md` / `HANDOFF.md`.

---

### 2026-12-19 19:08 UTC — BYAR UI Config Regression Fix, T3 Extractor In-Place Upgrades & T3 Gantry Constructor (`zzz_eco_t3_constructor`)
- **UI Grid Menu Regression Fix (`server/src/mutators/mutatorService.ts`, `server/tests/mutatorService.test.ts`):**
  - Changed composed standard (`buildStandardMutatorForGameType`) and custom-unit (`buildComposedUnitsForGameType`) `modinfo.lua` `shortName` from `'BRSD'` / `'BRCU'` to `'BYAR'` (keeping MOBA on `'MOBA'`), so BAR's `luaui/barwidgets.lua` loads the player's seeded `LuaUI/Config/BYAR.lua` (preserving Old Build Menu vs. Grid Menu and all widget settings) and stock BAR gadgets checking `Game.gameShortName == "BYAR"` work properly.
- **T3 Metal Extractor T2-Upgrade Fix (`mutators/units/zzz_eco_t3_metal_extractor/`):**
  - Moved the T3 extractor's `h ` yardmap `o` cells to the center 2×2 (`h cbbbbbbc bssssssb bssssssb bssoossb bssoossb bssssssb bssssssb cbbbbbbc`), clearing all T1/T1.5/T2 extractor `o` cells while blocking T3-on-T3 stacking and T2 downgrades.
  - Added `luaui/widgets/zzz_eco_t3_metal_extractor_ui.lua` (`layer = 0`) to sync `GG.DynamicBuildOptions` into `WG.resource_spot_builder.GetMexConstructors()`, fixing Extractor Snap click-swallowing and enabling right-click T2→T3 Quick Build upgrades.
  - Verified live in isolated headless Recoil (`Spring.TestBuildOrder == 2` across all T1/T1.5/T2 extractors, `== 0` for T3-on-T3 and T2-on-T3, live `armack` upgrade with 640 M refund and zero Lua errors).
- **T3 Gantry Constructor (`mutators/units/zzz_eco_t3_constructor/` + Eco & Tier Start Wiring):**
  - Added **Apex Construction Mech** (`zzz_eco_t3_constructor`), a T3 amphibious (`HABOT5`, 3×3) construction mech built by `armshltx`/`corgant`/`leggant` and underwater gantries (`armshltxuw`/`corgantuw`/`leggantuw`) with 750 buildpower, 220 build range, 4800 HP, speed 54, procedural 3D `.s3o` model + textures + `.dds` icon + LUS animation script, per-team faction buildlist gadget (`armack`/`corack`/`legack`), and LuaUI mex/geo spot sync widget.
  - Wired `zzz_eco_t3_constructor` into all 10 `zzz_eco_*` buildings (`t3_constructors` option, enabled by default) and Tier Start (`zzz_tier_start_config.lua` with `keepT2Constructor = true`, `TIER_START_CUSTOM_T3_UNITS`, `TIER_START_RECOMMENDED_T4_UNITS`, and `formatTierStartPreview`).
  - Verified with `npm run typecheck`, `npm run build`, `npm run validate:units` (15/15 `[OK]`), `npm test` (15/15 files, 183/183 tests), `npm run verify:unit` (all 11 `zzz_eco_*` units composed together), and `npm run verify:tier-start -- t3_custom t4_custom --require-engine` (2/2 PASS).

---

### 2026-12-19 20:30 UTC — T3 Constructor Build Menu & Custom Start Box Fixes
- **T3 Constructor Build Menu (`mutators/units/zzz_eco_t3_constructor/`):**
  - Seeded static `buildoptions = { "armfus" }` in `units/zzz_eco_t3_constructor.lua` + `source/build.py` so BAR's `luaui/configs/unit_buildmenu_config.lua` registers `units.isBuilder[t3ConDefID]` for both `gui_buildmenu` and `gui_gridmenu`, and stripped `armfus` per-team for Cortex/Legion in `luarules/gadgets/zzz_eco_t3_constructor_buildopts.lua` via `GG.DynamicBuildOptions.Remove`.
- **Custom Drawn Start Boxes (`server/src/orchestrator/scriptGenerator.ts`, `server/src/index.ts`, `web/src/components/MapAndBoxesPanel.ts`, `web/src/main.ts`):**
  - Emitted `mapmetadata_startbox_override` in `generateCustomStartScript` whenever `startPosType === 2` and no official `startBoxesSetEncoded` is set (so dragged boxes, quick presets, and saved presets no longer fall back to BAR's hardcoded E vs W fallback).
  - Seeded official map startboxes from `mapCatalogService` on `POST /api/rooms/custom` (fixing default `Supreme Isthmus v2.1` lobbies holding E vs W while displaying SW/NE), preserved untouched team shapes during normal drag in `MapAndBoxesPanel.ts`, and stripped stale `startPoly` when applying presets with `startBoxes` in `web/src/main.ts`.
  - Verified with `npm run typecheck`, `npm run build`, `npm run validate:units` (29/29 `[OK]`), `npm test` (15/15 files, 187/187 tests), `npm run verify:unit -- zzz_eco_t3_constructor --require-engine`, and live headless Recoil + LuaUI probes on `Supreme Isthmus v2.1`.

---

### 2026-12-19 20:39 UTC — Custom Unit/Building Groups (`T3 Eco`, `T4 Eco`, `Dust Column`, `Within Reason Classics`)
- **Zero-Conflict Schema & Catalog (`shared/src/types.ts`, `server/src/mutators/mutatorService.ts`, `mutators/units/*/unit.json`):**
  - Added optional `group?: string` to `BarMutatorUnitSummary` (trimmed, max 64 chars, no control chars) so any contributor pack automatically surfaces group toggles with zero TypeScript changes.
  - Tagged all 29 units/buildings: `T3 Eco` (7 — including `zzz_eco_t2_nano_turret` and `zzz_eco_t3_constructor`), `T4 Eco` (4), `Dust Column` (14), and `Within Reason Classics` (4), and documented `group` in `docs/CUSTOM_UNIT_AGENT_GUIDE.md`.
- **Non-Locking Group Toggle & Filter UI (`web/src/customLobbyLogic.ts`, `web/src/components/ModOptionsPanel.ts`, `web/src/custom-ux.css`):**
  - Added `deriveCustomUnitGroups` (featured ordering + `minUnits = 2` filter so single-unit groups don't clutter MOBA lobbies) and `toggleCustomUnitGroup` operating on the existing flat `enabledCustomUnits: string[]` list (so presets and individual per-unit overrides keep working seamlessly).
  - Rendered inline quick group toggle pills (`.cu-bar-groups` / `.cu-bar-group-btn`) directly on the Custom Units lobby bar and split toggle + filter pills (`.cu-groups-strip`, `.cu-group-toggle`, `.cu-group-filter-btn`) inside the Custom Units Manager modal using `aria-pressed="false" | "mixed" | "true"` + `enabled/total` counts so hosts can enable a group, filter to it, and disable individual units without losing group state clarity.
- **Verification:** `npm run typecheck`, `npm run build`, `npm run validate:units` (29/29 `[OK]`), and `npm test` (15/15 test files, 190/190 tests passed).

---

### 2026-12-20 01:55 UTC — Tower Defense Custom Game Mode (`mutators/tower-defense/`, `td`)
- **Design Spec & Architecture (`docs/superpowers/specs/2026-12-20-tower-defense-design.md`, `docs/superpowers/plans/2026-12-20-tower-defense-mode.md`):**
  - Added full Co-op Tower Defense game mode (`CustomGameMode = 'td'`, `mutators/tower-defense/` with `kind: "mode"`, locked in v1 to `Full Metal Plate 1.7` / `full_metal_plate_1.7.sd7`) with a zero-conflict drop-in TD Content Pack contract (`unit.json` `"modes": ["td"]` + `"td"` tower/creep metadata including `splitInto` for future BTD Bloons/Towers packs, auto-compiled by `MutatorService` into `luarules/configs/zzz_td_custom_packs.lua`).
- **Server & Shared Wiring (`shared/src/tdCatalog.ts`, `server/src/rooms/tdTweakDefs.ts`, `server/src/rooms/roomManager.ts`, `server/src/index.ts`, `server/src/mutators/`):**
  - Curated 14 factionless BAR turrets (`zzz_td_twr_*`) and 16 multi-domain pacifist creeps (`zzz_td_crp_*`) cloned dynamically via `tweakdefs9` (zeroed energy cost/upkeep/per-shot, zero corpses, strict true-sight stealth `minCloakDistance = 0` + `stealth = true` + `initCloaked = true`).
  - Shared Recoil co-op team (`teamId = 0`, `allyTeamId = 0` for all human defenders) + synthetic `NullAI` creep team (`teamId = 1`, `allyTeamId = 1`), `deathmode = 'neverend'`, `globallos = '1'`, and `TD_LOCKED` room guards.
- **Web Lobby UI (`web/src/components/{CreateRoom,MapAndBoxesPanel,RosterBoard,ModOptionsPanel}.ts`, `web/src/customLobbyLogic.ts`, `web/src/main.ts`, `web/src/custom-ux.css`):**
  - Added `Tower Defense (CO-OP)` host tab, `.td-arena-card` with 4 selectable layout presets (`Serpentine`, `Spiral`, `Dual Merge`, `U-Bend`) + inline SVG previews, single `Defenders (Co-op • Shared Metal)` roster suppressing all Standard/MOBA clutter, and `.td-settings-panel` with lobby-configurable tower roster, special domain toggles, counter-coverage warnings, and Custom TD Packs bar.
- **Synced Recoil LuaRules & Custom Clean LuaUI (`mutators/tower-defense/`):**
  - `zzz_td_arena.lua` sculpts a `4480 × 3200` elmo (`28×20` tiles × `160` elmos) recessed track (`baseH`) with dead-flat `+24`-elmo elevated build terraces and non-projectile-blocking invincible `zzz_td_wall` dividers/perimeters (`Spring.SetUnitBlocking(u, true, false, false)`).
  - `zzz_td_core.lua`, `zzz_td_waves.lua`, `zzz_td_abilities.lua`, `zzz_td_silence_bar_audio.lua`: zero starting player units, `1,000,000` Metal storage + hidden infinite Energy, BAR native XP + `+10%`/rank damage bonus (Ranks 0–10) + Force Level Up (`td_levelup`), 75% Sell refund (`td_sell`), strict true-sight Stealth tracker (`Sensor Beacon` 650 elmos / `Juno Pulse` 12s), EMP Strike (`35s` CD, `360` elmos, exact `paralyzeDeclineRate` duration), Juno Pulse (`25s` CD, `520` elmos, decloak + 40%/20% speed slow), togglable inter-round prep timer (`timed`/`manual`/`auto` + `Send Now`), Next-Wave warnings, and relentless endless difficulty escalation.
  - `gui_td_clean_mode.lua`, `gui_td_builder.lua`, `gui_td_hud.lua`: complete replacement HUD + snapped build ghost / AoE reticles + strict session-only clean mode (`handler = true`) suppressing 240/330 stock BYAR widgets (including `gui_spectator_hud.lua` and all RTS bars/menus/notifications) while preserving `gui_rank_icons_gl4.lua`.
- **Headless Recoil & Balance Verification (`scripts/verify-td.mjs`, `npm run verify:td`):**
  - Isolated `.test-sandbox/` runs on `Full Metal Plate 1.7` verified all core mechanics (`td-mechanics`, 0 Lua errors, live `TD_UI_AUDIT` 164 removed / 63 kept), exhaustive 330-widget BYAR clean-UI audit (`td-ui-audit`, 0 stray HUD widgets), and automated endless survival balance (`td-balance-endless`, smart defense cleared 16 waves including Swarm, Fast, Armored, Stealth, Air, Titan & Juggernaut/Dragon bosses before being overwhelmed to `DEFEAT` on Wave 17).

---

### 2026-12-20 23:40 UTC — Home Page Player Changelog (`CHANGELOG.md` + `ChangelogPanel`)
- **Player-Facing Changelog & Historic Backfill (`CHANGELOG.md`, `web/src/changelog.ts`, `Dockerfile`):**
  - Created repo-root `CHANGELOG.md` with plain-English historic entries bridging Replay Resume launch through Multi-Lobby Browser, Co-op Tower Defense, Skyfair, MOBA, Dust Column, Tier Start, and recent balance/spectator fixes, using strict minute-precision UTC headings (`## YYYY-MM-DD HH:MM UTC — Title`).
  - Added pure parser, validator, bundled Vite `?raw` loader, and `Intl.DateTimeFormat` local-time formatter (no seconds, safe fallback to UTC) in `web/src/changelog.ts`, plus `COPY CHANGELOG.md ./CHANGELOG.md` in `Dockerfile` stage 4.
- **Home Page Side-by-Side Panel (`web/src/components/ChangelogPanel.ts`, `web/src/components/RoomBrowser.ts`, `web/src/styles.css`):**
  - Placed a scrollable **What's New** `<aside>` panel alongside **Active Lobbies** in `.room-browser-main-grid` (`minmax(0, 1fr) 360px`, stacking cleanly below `980px`) with accessible `<article>` / `<time datetime>` markup, `scrollbar-gutter: stable`, `overscroll-behavior: contain`, high-contrast scrollbar overrides, and `forced-colors` support.
- **Agent Docs & Verification (`AGENTS.md`, `HANDOFF.md`, `web/tests/changelog.test.ts`, `web/tests/roomBrowser.test.ts`):**
  - Updated `AGENTS.md` and `HANDOFF.md` to require future player-visible changes to prepend a timestamped, player-understandable entry to `CHANGELOG.md` (format- and order-checked by `npm test`).

## 2026-12-22 — Durable user metrics

Added SQLite match records, event capture and startup archive import.
The admin portal and reporting CLI provide player history and versioned TD
rankings. Docker and CI now use Node 26. The telemetry guide covers storage,
identity limitations, authentication and filters.

## 2026-12-29 11:14 UTC — Lobby, launch and content organization

The [architecture guide](ARCHITECTURE.md) traces a change from the shared mode registry to the lobby, launch plan and engine. Server routes, room validation, process management and archive indexing now have separate modules. The launcher and Desktop share a profile list. The Field guide exporter uses portraits for custom models the viewer cannot read. [Focused checks](../scripts/README.md) cover the smaller suites.

## 2026-12-29 14:53 UTC — Arms Race

[Arms Race](../README.md#arms-race) brings five timed unlocks to stock BAR matches. A shared clock controls what every side can build, while each commander picks permanent bonuses independently. The [Recoil verifier](../scripts/verify-arms-race.mjs) covers PvP and co-op against BARb.
