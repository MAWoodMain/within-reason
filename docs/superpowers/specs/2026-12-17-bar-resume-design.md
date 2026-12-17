# BAR Resume — Design Document

**Date:** 2026-12-17  
**Project Directory:** `~/code/bar-resume` (standalone local Git repository, no remote)  
**Status:** Approved (2026-12-17)

---

## 1. Intent & Why

A small group of friends wants to take **Beyond All Reason (BAR)** replays—either their own games or publicly posted BAR replays—pick an arbitrary timestamp `T`, gather in a private lobby, reassign/swap who controls each original player's army (with optional AI fill-ins if the lobby has fewer humans than the original match), and resume playing the game live from that exact moment to see how the match plays out differently.

It is built for fun, "what-if" friend sessions rather than competitive ranked play or public matchmaking.

---

## 2. Goals, Non-Goals, and Anti-Goals

### Goals
- **Replay-to-Live Resume:** Load any recent BAR `.sdfz` replay (local upload or downloaded public BAR replay) and a target in-game timestamp `T`, then resume live multiplayer play from frame `T * 30` with zero desyncs across connected players.
- **Visual Player-to-Slot Mapping:** Provide a private web lobby where friends visually inspect the original match roster (teams, ally teams, alive/resigned status at timestamp `T`) and claim any original player slot or spectator slot—no in-game text commands required for mapping.
- **Unrestricted Player & `BARb` AI Combinations:** Allow any mix of humans and `BARb` AIs—from filling 1–2 missing slots all the way up to 1 human + 15 `BARb` AIs in an 8v8—by distributing `BARb` instances across a pool of server-side `spring-headless` workers (defaulting to ~3–4 AIs per worker) so no single simulation thread bottlenecks lockstep speed. Any unclaimed active slot can alternatively be left open for teammates to `/take` at `T`.
- **Unmodified Stock BAR Engine on Clients:** Players run their normal unmodified stock Recoil Engine (`spring` / `spring.exe`) binary—never patching their client engine or touching their normal BAR installation/settings/cache.
- **Cross-Platform Client Support (Windows + Linux):** Most friends play on Windows; the host/developer runs Linux. The lobby UI runs in any browser, and the small local launcher helper works on both Windows and Linux.
- **100% Automated Headless Verification on Host PC:** End-to-end automated testing on this Linux PC using `spring-headless` + patched `spring-dedicated` + copied local `.sdfz` test fixtures, verifying multi-client catch-up, sync checksums, post-resume commands, and `BARb` AI takeover without human intervention.
- **Agentic-Development Friendly & Dev Notebook:** Tracked in local git with clean milestone commits, concise `HANDOFF.md` checkpoints, self-contained verification scripts, and a concise high-level **`docs/DEV_NOTEBOOK.md`** recording key milestones, major problems encountered, and how they were solved for posterity and learning.

### Non-Goals
- **Official BAR Teiserver integration:** We will not connect to, spoof, or register custom autohosts on BAR's official production Teiserver/Tachyon matchmaking network.
- **Instant seeking / state snapshots:** Recoil Engine does not have multiplayer-sync-safe state snapshots (`.ssf`/`creg`). Catching up by fast-forwarding frames `0..T` is expected and acceptable.
- **Local Engine Version Check (v1) + Historical Version Roadmap:** For v1, assume friends are on the current BAR engine (`recoil_2026.09.03`)—the local launcher checks the installed engine version and fails fast with a clear "Update BAR Lobby" message if mismatched (while still using `pr-downloader` into an isolated cache for missing maps and BAR Rapid game archives). Full multi-version historical engine auto-downloading and multi-version `spring-dedicated` management are explicitly scoped to the post-v1 Roadmap.
- **Public multi-tenant SaaS / user accounts / ratings:** No accounts, OAuth, or OpenSkill tracking. Invite-link / room-code private rooms with display names are sufficient.
- **Resuming matches whose original replay relied on native C++ Skirmish AIs (`[AIx]`) before `T`:** Out of scope for v1 (LuaAIs like Raptors/Scavengers run in synced `LuaRules` and work naturally; native Skirmish AIs *taking over human slots at `T`* ARE in scope).

### Anti-Goals (What Would Make This a Failure)
- **Modifying or corrupting a user's existing BAR installation:** Must never write to `~/.var/app/info.beyondallreason.bar/data`, `~/.local/state/Beyond All Reason`, or `%LOCALAPPDATA%\Programs\Beyond-All-Reason\data`. All writes go to an isolated `--write-dir` managed by `bar-resume`.
- **Requiring friends to install/compile C++ toolchains or heavy launchers:** Friends on Windows should only need a small prebuilt/portable launcher helper + their browser.
- **Silent desyncs or broken unit ownership at handoff:** Resuming into a desynced game or a game where players cannot control the army they claimed is a hard failure.

---

## 3. Constraints & Verified Environment Facts

### Local Environment (Verified Read-Only)
- **Host OS & Hardware:** Linux on AMD Ryzen 9 9950X3D (16 cores, 59 GiB RAM), with `git`, `cmake`, `ninja`, `g++`, `node`, `npm`, `python3`, `flatpak`. Easily supports running `spring-dedicated` + the host's own `spring` client + 3–4 sharded `spring-headless` AI workers concurrently.
- **v1 Deployment Model:** Hosted directly on this Linux PC with router port-forwarding (1 HTTP/WebSocket port for the lobby + 1 UDP port for `spring-dedicated`, supporting **one active match at a time** for v1). Because the lobby port will be internet-reachable when port-forwarded, the server enforces a simple room passcode/host secret, strict upload size limits (`.sdfz` max size), and URL allowlisting (only BAR's official replay hosts when fetching public replay URLs, preventing SSRF).
- **Host's untouched BAR install:** `~/.var/app/info.beyondallreason.bar/data/`
  - Installed engines: `recoil_2026.07.04` and `recoil_2026.09.03` (each ships `spring`, `spring-dedicated`, and `spring-headless`).
  - Fresh personal `.sdfz` replays in `demos/` (e.g., `2026-12-17_21-32-57-555_Kings Assault v1.3_2026.09.03.sdfz`, version 5 header, 352 bytes, engine `2026.09.03`, `gametype=Beyond All Reason test-32279-1d0dc3b`).
  - Windows default BAR data path: `%LOCALAPPDATA%\Programs\Beyond-All-Reason\data\` (with `engine\`, `maps\`, `packages\`, `pool\`, `rapid\`, and `pr-downloader.exe`).
- **Workspace isolation:** Must live in `~/code/bar-resume` (completely separate from `~/code/SigCap`). Local git repository, **no remote configured**.

### Engine & Replay Constraints
- **Deterministic lockstep:** All clients must run the exact Recoil Engine version, BAR Rapid `gametype`, and `mapname` from the `.sdfz`.
- **Strict `NETWORK_VERSION` matching:** `CGameServer` rejects clients whose compiled `NETWORK_VERSION` does not match `spring-dedicated`.
- **Simulation frames vs. wall-clock demo time:** Verified in local `.sdfz` inspection—packet header `modGameTime` includes pre-game lobby/loading wait time (e.g., `t=297.333s` at `NETMSG_STARTPLAYING`). Target timestamp `T` **must** be measured in simulation frames (`30 frames/sec` from `NETMSG_NEWFRAME` / `NETMSG_KEYFRAME` after `NETMSG_STARTPLAYING`), not raw `modGameTime`.
- **Skirmish AI hosting:** `spring-dedicated` does not run a simulation and therefore cannot execute Skirmish AIs (`BARb`). Any AI fill-in must be hosted by a simulating client—either a server-side `spring-headless` bot runner or a designated human client.

---

## 4. Approaches Considered & Chosen Approach

### Approach A (Selected): Patched `spring-dedicated` + Web Lobby + Tiny Cross-Platform Local Launcher
- **Server (Linux — host's PC with router port-forwarding, 1 active match at a time):**
  - Node/TypeScript lobby server + Web UI for uploading `.sdfz` (or fetching public BAR replay URLs from an allowlisted domain), inspecting timeline/roster, picking timestamp `T`, claiming/swapping player slots, and configuring `BARb` AI / `/take` for unfilled slots. Protected with a simple host/room passcode and upload/URL safety limits.
  - Spawns a **lightly patched `spring-dedicated`** (compiled from `beyond-all-reason/RecoilEngine` tag `2026.09.03`) to replay filtered packets `0..T` and transition seamlessly into live multiplayer relay.
  - Spawns a **pool of stock `spring-headless` AI runner workers** (`ceil(numAIs / maxAIsPerWorker)`, default `maxAIsPerWorker = 4`) alongside `spring-dedicated` whenever unfilled slots are assigned to `BARb` AI. Each worker connects as a dedicated spectator/AI-host and issues `/aicontrol` for its assigned teams at frame `T`, avoiding single-thread AI CPU bottlenecks even in 1-human + 15-AI 8v8 matches.
- **Clients (Windows & Linux):**
  - Open the lobby URL in any browser to pick slots.
  - Run a **tiny local launcher helper** (cross-platform Windows `.exe` + Linux binary, invoked via a `bar-resume://` custom URI with a copy-paste CLI fallback so plain-HTTP port-forwarded lobbies never hit browser Mixed-Content / Private Network Access blocks). It locates the player's existing BAR data directory **read-only**, verifies the matching Recoil engine version is present (failing fast with a clear "Update BAR" message in v1), prepares an isolated `--write-dir` (downloading missing map/game Rapid archives into our own isolated cache via `pr-downloader` if needed), writes a temporary client `script.txt` (`IsHost=0`, `HostIP`, `HostPort`, `MyPlayerName`, `MyPasswd`), and spawns stock `spring`.
- **Why chosen:** Fastest path to playing with friends; cleanly handles mixed Windows clients + Linux host PC (only the Linux host needs the patched C++ `spring-dedicated` binary); scales cleanly to arbitrary `BARb` AI counts across the host's 16 cores; avoids heavy Electron/Tauri cross-platform installer maintenance; preserves 100% authentic Recoil UDP netcode.

### Approach B (Rejected): All-in-One Standalone Desktop App (Electron / Tauri)
- Single desktop app combining replay browser, lobby UI, `pr-downloader`, and engine launcher.
- **Why rejected:** Heavier upfront UI and cross-platform packaging/distribution burden for a small friend group before core resume mechanics are even proven. (Approach A's web UI + local helper can always be wrapped in Tauri later if desired.)

### Approach C (Rejected): Clean-Room UDP Relay Server (No C++ `RecoilEngine` Patch)
- Reimplement Recoil's custom `UDPConnection` transport and `NETMSG_*` relay protocol in Go/Rust/TS to avoid compiling `RecoilEngine`.
- **Why rejected:** Recoil's custom reliable UDP layer is undocumented outside C++ source (`rts/Net/Protocol/`), creating high risk of subtle packet-loss/framing bugs and brittle maintenance compared to a small, focused patch in `rts/Net/GameServer.cpp`.

---

## 5. Decided Design & Architecture

### 5.1 High-Level Flow
1. **Create Room:** Host opens Web Lobby, uploads a `.sdfz` file (or pastes a public BAR replay download URL), and selects target timestamp `T` (in in-game `MM:SS`).
2. **Analyze Replay (Fast Packet-Stream Pass — Designer Call):** Server parses `.sdfz` header, `script.txt`, and packet stream up to `targetFrame = T * 30` in pure TypeScript (<100ms, requiring no server-side simulation or map/game download) to determine:
   - Engine version, BAR `gametype`, `mapname`, total duration.
   - All original `[playerN]`, `[teamN]`, `[allyteamN]` entries.
   - Each player's packet-observable status at `T`: `spectator`, `resigned` (`TEAMMSG_DIE` / giveaway), `disconnected` (`NETMSG_PLAYERLEFT` without reconnect), or `active` — plus a **"last command time"** hint (e.g., `"last input 14:22"` vs `"no input for 6m"`) so players can easily spot combat-eliminated players who never formally resigned without waiting for a headless simulation pass.
3. **Join & Map Slots:** Friends open the room invite link (with room passcode), enter a display name, and visually claim original active player slots (or spectator slots). Any unclaimed active slot can be toggled between:
   - **`BARb` AI takeover** (default option when short on players, with difficulty profile selection if supported by `BARb`), with no arbitrary cap on AI count, or
   - **Unclaimed (`/take`-able)** by teammates at frame `T`.
4. **Asset Check & Launch:** Clicking **Launch** invokes `bar-resume://join?...` (with a copy-paste CLI fallback). Each player's local launcher verifies the required Recoil engine binary exists in their existing BAR install (read-only; failing fast with a clear "Update BAR" message in v1 if mismatched), checks `gametype` and `mapname`, and fetches any missing map/game Rapid archive into an isolated cache (`~/.bar-resume/data` / `%LOCALAPPDATA%\bar-resume\data`) via `pr-downloader`.
5. **Server Start & Catch-Up (`0..T`):**
   - Lobby server starts patched `spring-dedicated` with `--resume-demo <path.sdfz> --resume-frame <targetFrame>` and a generated slot-mapping config (mapping each `playerNum` → new player's temporary `MyPasswd`, display name, and whether the slot is human, AI-filled, or unclaimed).
   - If any slots use `BARb` AI, the server shards them across a pool of stock `spring-headless` workers (`ceil(numAIs / maxAIsPerWorker)`, default 4 AIs/worker), each connecting to `127.0.0.1:<port>` as a dedicated spectator/AI-host slot with dynamically non-colliding `playerNum`s.
   - Human clients connect via stock `spring` with `IsHost=0`, `HostIP`, `HostPort`, `MyPlayerName`, `MyPasswd`.
   - `CGameServer` authenticates each client into its assigned `playerNum` via `MyPasswd`, sends `NETMSG_SETPLAYERNUM` and the original replay's `NETMSG_GAMEDATA` (keeping `playerID`, `teamID`, `AllyTeam`, `StartPos`, `ModOptions`, and `RandSeed` identical so all historical unit IDs and orders remain deterministic).
   - Once all expected clients (humans + `spring-headless` AI workers) finish loading (`NETMSG_STARTPLAYING`), `CGameServer` streams filtered demo packets from frame `0` through `targetFrame` (recording them into `packetCache` alongside subsequent live packets so mid-game reconnect after `T` remains structurally supported — Designer Call), dropping all live gameplay packets from clients until `targetFrame`.
6. **Handoff at Frame `T`:**
   - At `targetFrame`, `CGameServer` emits `NETMSG_PAUSE(paused=true)` and waits until all connected clients reach `targetFrame` and report matching `NETMSG_SYNCCHECK` checksums.
   - Server sends `NETMSG_PLAYERNAME` updates (if not rewritten safely upfront) so in-game nametags show the new players' names.
   - For AI-filled slots, each `spring-headless` AI worker issues `/aicontrol <teamID> BARb ...` for its assigned shard of teams (with server permissions configured to allow AI-runner slots to attach AIs to their designated teams).
   - After a brief countdown (e.g., 3 seconds), `CGameServer` sends `NETMSG_PAUSE(paused=false)` and transitions into standard live `CGameServer` relay mode.

### 5.2 Critical Packet Filtering Rules (`0..targetFrame`)
During replay playback (`0..targetFrame`), patched `CGameServer` must filter/handle demo stream packets carefully:
- **Strip / Suppress from demo stream:**
  - `NETMSG_GAMEDATA`, `NETMSG_RANDSEED`, `NETMSG_GAMEID`, `NETMSG_STARTPLAYING`, `NETMSG_SETPLAYERNUM` (generated cleanly by live server handshake, not duplicated from demo).
  - `NETMSG_PLAYERLEFT` (prevents historical disconnects/AFKs from marking the new live player's slot disconnected or triggering BAR's drop-takeover gadgets).
  - `NETMSG_PAUSE`, `NETMSG_USER_SPEED`, `NETMSG_INTERNAL_SPEED` (prevents historical pauses/speed changes from stalling catch-up).
  - `NETMSG_QUIT`, `NETMSG_GAMEOVER` (never replay past game end; clamp `targetFrame` before game over).
  - `NETMSG_SYNCCHECK`, `NETMSG_PING`, `NETMSG_PLAYERINFO` (server generates live sync/ping/info).
  - Optional/configurable: `NETMSG_CHAT` / `NETMSG_SYSTEMMSG` (strip by default so old chat doesn't confuse new players).
- **Preserve verbatim:**
  - Frame progression (`NETMSG_KEYFRAME` / `NETMSG_NEWFRAME`), `NETMSG_COMMAND`, `NETMSG_SELECT`, `NETMSG_AICOMMAND`, `NETMSG_AICOMMANDS`, `NETMSG_LUAMSG`, `NETMSG_TEAM` (except handle `TEAMMSG_GIVEAWAY` / resignation inspection carefully in the lobby analyzer), `NETMSG_SHARE`, `NETMSG_MAPDRAW`, `NETMSG_STARTPOS`, and `NETMSG_CREATE_NEWPLAYER` (ensuring dynamic spectator player indices from the original game do not collide with the live AI-runner spectator slot).

### 5.3 Phased Delivery & Risk-First Order
1. **Phase 1 — Core Engine Patch & Headless PoC (De-risks 90% of project):**
   - Build `spring-dedicated` from `beyond-all-reason/RecoilEngine` tag `2026.09.03`.
   - Implement `--resume-demo`, `--resume-frame`, slot-mapping config, packet filtering, pause-at-`T` sync barrier, and live handoff in `CGameServer`.
   - Write an automated headless test harness using stock `spring-headless` + copied local `.sdfz` fixture verifying: 2+ swapped clients catch up to `T`, pass `NETMSG_SYNCCHECK`, execute live commands post-`T`, and stay in sync.
   - Verify `BARb` AI mid-game takeover via `spring-headless` + `/aicontrol` at `T` (including commander-present and commander-dead cases).
2. **Phase 2 — Replay Analyzer & Lobby Server + Web UI:**
   - Parse `.sdfz` headers, `script.txt`, and frame-accurate player status at `T` (alive/resigned/spectator).
   - Build Node/TypeScript lobby server + WebSocket room state + browser UI (upload `.sdfz` or BAR replay URL, timestamp picker, visual slot claiming, AI/`/take` toggles, ready status, server launch logs/progress).
3. **Phase 3 — Cross-Platform Local Launcher Helper (Windows + Linux):**
   - Build lightweight local companion for Windows and Linux that detects existing BAR install read-only, creates isolated `--write-dir`, invokes `pr-downloader` into isolated cache if map/game version is missing, generates temporary client `script.txt`, and launches stock `spring`.
   - Integrate with Web Lobby (via `bar-resume://` deep link or local helper API) so joining a game is a single click from the browser.

### 5.4 Designer Calls (Settled for v1 — Open to Override)
- **Fast packet-stream replay analysis over headless simulation:** Status at `T` uses instant (<100ms) packet parsing (`resigned` / `disconnected` / `spectator` / `active` + `lastCommandTime` hint) rather than running a slow headless simulation every time the user moves the timestamp slider.
- **Reconnect-ready `packetCache` pipeline:** `CGameServer` feeds filtered `0..T` packets through its normal `packetCache` alongside live `T..now` packets so mid-game reconnect remains structurally viable without a rewrite; Phase 1 MVP tests one-shot resume first, with reconnect verification as a follow-up test case.
- **URI-scheme launch handoff:** Browser-to-launcher handoff uses `bar-resume://join?...` (with a copy-paste CLI fallback) rather than browser-to-localhost HTTP calls, avoiding HTTPS Mixed-Content and Private Network Access issues on a port-forwarded plain-HTTP host.
- **Agentic development convention:** Strong model orchestrates architecture, C++ netcode, and integration review; bounded tasks (log parsing, file research, boilerplate, test runs, UI scaffolding) are delegated to lighter subagents (`flash` / `flash_lite`). Each milestone ends with a clean local git commit and updated `HANDOFF.md`.

### 5.5 Roadmap (Post-v1)
- **Historical Recoil Engine Auto-Download & Multi-Version Support:** Auto-download historical Recoil engine archives (`.7z`) from GitHub releases into an isolated cache inside the local launcher, paired with a build matrix/cache of patched `spring-dedicated` binaries keyed by Recoil engine tag so older public replays work one-click.
- **Optional Mid-Game Reconnect UI:** Expose a "Rejoin Match" button in the Web Lobby for players who crash/drop after frame `T`.
- **Optional Standalone Desktop Wrapper:** Wrap the Web Lobby + local helper in a single Tauri app if friends prefer a one-click desktop client later.

---

## 6. Upstream Sources & Technical References

All upstream dependencies are open-source under the Beyond All Reason / Recoil ecosystem:
- **Engine (C++):** `https://github.com/beyond-all-reason/RecoilEngine` (target tag: `2026.09.03`)
  - Key files: `rts/Net/GameServer.cpp`, `rts/Net/GameServer.h`, `rts/Net/Protocol/NetMessage.h`, `rts/System/LoadSave/DemoReader.cpp`, `rts/Game/GameSetup.cpp`, `rts/builds/dedicated/main.cpp`
- **BAR Game Data & Lua Gadgets:** `https://github.com/beyond-all-reason/Beyond-All-Reason` (for auditing synced `LuaRules` gadgets regarding `playerName`, `AccountID`, drop/takeover, and start boxes)
- **BARbarian AI:** `https://github.com/beyond-all-reason/BARb` (CircuitAI-based skirmish AI)
- **Demo Parser Reference:** `https://github.com/beyond-all-reason/demo-parser` (TypeScript `.sdfz` parser for header/script/packet formats)
- **Lobby & Autohost References:** `https://github.com/beyond-all-reason/bar-lobby`, `https://github.com/beyond-all-reason/recoil-autohost`
- **Asset Downloader:** `pr-downloader` (bundled with BAR / Recoil engine releases)

---

## 7. Left to the Builder

The builder is free to decide the following implementation details:
- Exact CLI flag syntax and JSON schema for the slot-mapping config passed to patched `spring-dedicated`.
- Exact language/packaging of the tiny cross-platform local launcher helper (e.g., Go single-binary, Rust single-binary, or small Node/Bun-compiled executable — whichever gives the cleanest zero-dependency Windows `.exe` + Linux binary build from this Linux machine).
- Web Lobby frontend stack (e.g., plain TypeScript + Vite + minimal framework, Tailwind or vanilla CSS) and WebSocket library choice.
- Internal layout of `~/code/bar-resume` (monorepo folders, CMake/Docker build wrapper for `RecoilEngine`, test fixture management).
- Exact mechanism for how the `spring-headless` AI runner triggers `/aicontrol` at frame `T` (e.g., small LuaUI widget in the isolated `--write-dir`, server-injected command, or stdin command pipe).
- Specific BARb difficulty/profile options exposed in the UI after Phase 1 confirms what `/aicontrol` accepts cleanly.
