# Upstream Sources & Technical Reference

Curated references for Within Reason development. Keep this file updated whenever upstream tags or local paths change.

---

## 1. Upstream Repositories

| Component | Repository | Target Version / Tag | Key Files |
| :--- | :--- | :--- | :--- |
| **Recoil Engine (C++)** | `https://github.com/beyond-all-reason/RecoilEngine` | `2026.09.03` (`1ed4ec3084a14937a18e9c1b742010f6306b8a23`) | `rts/Net/GameServer.h`, `rts/Net/GameServer.cpp`, `rts/Net/Protocol/NetMessageTypes.h`, `rts/Net/Protocol/BaseNetProtocol.h`, `rts/System/LoadSave/DemoReader.cpp`, `rts/Game/GameSetup.cpp`, `rts/builds/dedicated/main.cpp` |
| **BAR Game & LuaRules** | `https://github.com/beyond-all-reason/Beyond-All-Reason` | Match replay `gametype` | `luarules/gadgets/` (audit for synced `playerName`/`AccountID`/takeover/startbox dependencies) |
| **BARbarian AI (`BARb`)** | `https://github.com/beyond-all-reason/BARb` | Bundled with Recoil `2026.09.03` | CircuitAI-based skirmish AI attached via `/aicontrol <teamID> BARb` |
| **Demo Parser Reference** | `https://github.com/beyond-all-reason/demo-parser` | Reference | TypeScript `.sdfz` header, script, and packet stream parser |
| **BAR Lobby / Autohost** | `https://github.com/beyond-all-reason/bar-lobby`, `https://github.com/beyond-all-reason/recoil-autohost` | Reference | Engine/Rapid download conventions, `pr-downloader` usage |

---

## 2. Local Environment (Read-Only Reference — DO NOT MODIFY)

- **Host OS & CPU:** Linux, AMD Ryzen 9 9950X3D (16 cores, 59 GiB RAM)
- **Host BAR Flatpak data dir (READ-ONLY):** `~/.var/app/info.beyondallreason.bar/data/`
  - Engines: `~/.var/app/info.beyondallreason.bar/data/engine/recoil_2026.09.03/` (`spring`, `spring-dedicated`, `spring-headless`)
  - Replays: `~/.var/app/info.beyondallreason.bar/data/demos/*.sdfz`
  - Assets: `maps/`, `packages/`, `pool/`, `rapid/`
- **Windows default BAR data dir (client launcher target, READ-ONLY):**
  - `%LOCALAPPDATA%\Programs\Beyond-All-Reason\data\` (`engine\`, `maps\`, `packages\`, `pool\`, `rapid\`, `pr-downloader.exe`)
- **Rule:** Never write to any user's BAR install directory. Always copy test `.sdfz` files into the active worktree’s `.test-sandbox/` and pass `--write-dir` / `--isolation-dir` when launching `spring`, `spring-headless`, or `spring-dedicated`.

---

## 3. Verified `.sdfz` Format (Recoil `2026.09.03`, Version 5)

Verified directly on `~/.var/app/info.beyondallreason.bar/data/demos/2026-12-17_21-32-57-555_Kings Assault v1.3_2026.09.03.sdfz`:

- **Compression:** Standard `gzip` stream.
- **Header (352 bytes, little-endian):**
  - `0..16`: `magic` = `"spring demofile\0"`
  - `16..20`: `int32 version` = `5`
  - `20..24`: `int32 headerSize` = `352`
  - `24..280`: `char versionString[256]` (null-terminated, e.g., `"2026.09.03"`)
  - `280..296`: `uint8 gameID[16]`
  - `296..304`: `uint64 unixTime`
  - `304..308`: `int32 scriptSize`
  - `308..312`: `int32 demoStreamSize`
  - `312..316`: `int32 gameTime` (seconds)
  - `316..320`: `int32 wallclockTime` (seconds)
  - `320..324`: `int32 numPlayers`
  - `324..352`: player/team stat sizes & winning ally teams size
- **Start Script:** Starts at byte offset `headerSize` (352), length `scriptSize` UTF-8 text (`[game] { ... }`).
- **Demo Packet Stream:** Immediately follows script, length `demoStreamSize`. Sequence of records:
  - `float32 modGameTime` (4 bytes) — **Note:** includes pre-game lobby/loading wait time (e.g. `297.333s` at `NETMSG_STARTPLAYING`). Do **not** use for target timestamp `T`; count simulation frames (`30 fps`) from `NETMSG_KEYFRAME` / `NETMSG_NEWFRAME` after `NETMSG_STARTPLAYING`.
  - `uint32 length` (4 bytes)
  - `uint8 payload[length]` where `payload[0]` is a `NETMSG` opcode.

---

## 4. `NETMSG` Opcode Reference (`RecoilEngine` tag `2026.09.03`)

Source: `rts/Net/Protocol/NetMessageTypes.h`

| Opcode | Name | Action During `0..targetFrame` Replay Catch-Up |
| :--- | :--- | :--- |
| `1` | `NETMSG_KEYFRAME` | **Keep** (advances/tracks `frameNum`) |
| `2` | `NETMSG_NEWFRAME` | **Keep** (advances `frameNum`) |
| `3` | `NETMSG_QUIT` | **Strip** (stop before game end) |
| `4` | `NETMSG_STARTPLAYING` | **Strip** (emitted cleanly by live handshake) |
| `5` | `NETMSG_SETPLAYERNUM` | **Strip** (per-client handshake) |
| `6` | `NETMSG_PLAYERNAME` | **Keep** during `0..T`; re-emit new player names at handoff `T` |
| `7` | `NETMSG_CHAT` | **Strip** by default (optional flag to keep) |
| `8` | `NETMSG_RANDSEED` | **Strip** (emitted cleanly from original demo seed in handshake) |
| `9` | `NETMSG_GAMEID` | **Strip** (emitted cleanly by live server) |
| `10` | `NETMSG_PATH_CHECKSUM` | **Strip** |
| `11` | `NETMSG_COMMAND` | **Keep** |
| `12` | `NETMSG_SELECT` | **Keep** |
| `13` | `NETMSG_PAUSE` | **Strip** (prevents historical pauses from stalling catch-up) |
| `14–16, 76` | `NETMSG_AICOMMAND*`, `NETMSG_AISHARE` | **Keep** |
| `19–21` | `NETMSG_USER_SPEED`, `INTERNAL_SPEED`, `CPU_USAGE` | **Strip** |
| `22–23` | `NETMSG_DIRECT_CONTROL`, `DC_UPDATE` | **Keep** |
| `26–27` | `NETMSG_SHARE`, `NETMSG_SETSHARE` | **Keep** |
| `29` | `NETMSG_PLAYERSTAT` | **Strip** |
| `30` | `NETMSG_GAMEOVER` | **Strip** (clamp `targetFrame` before game over) |
| `31–32` | `NETMSG_MAPDRAW*` | **Keep** (or strip optionally) |
| `33` | `NETMSG_SYNCRESPONSE` | **Strip** (live clients send their own sync responses) |
| `35` | `NETMSG_SYSTEMMSG` | **Strip** |
| `36` | `NETMSG_STARTPOS` | **Keep** (required for start-box placement!) |
| `38` | `NETMSG_PLAYERINFO` | **Strip** |
| `39` | `NETMSG_PLAYERLEFT` | **Strip** (prevents historical drops from marking live players disconnected / triggering AFK takeover) |
| `49` | `NETMSG_LOGMSG` | **Strip** |
| `50` | `NETMSG_LUAMSG` | **Keep** |
| `51` | `NETMSG_TEAM` | **Keep** (preserves resignations/giveaways/takes that occurred before `T`) |
| `52` | `NETMSG_GAMEDATA` | **Strip from stream** — extract original `GameData` (setupText, map/mod checksums, randSeed) to serve during live handshake |
| `53` | `NETMSG_ALLIANCE` | **Keep** |
| `54` | `NETMSG_CCOMMAND` | **Strip** (avoid replaying old admin/SPADS commands) |
| `60, 72` | `NETMSG_TEAMSTAT`, `REQUEST_TEAMSTAT` | **Strip** |
| `70–71` | `NETMSG_AI_CREATED`, `AI_STATE_CHANGED` | **Keep** (for v1 human-only replays won't appear; AI runner creates new AIs at `T`) |
| `75` | `NETMSG_CREATE_NEWPLAYER` | **Keep** (assign AI-runner & extra spectator `playerNum`s above max demo `playerNum` to prevent collisions) |
| `77–78` | `NETMSG_GAME_FRAME_PROGRESS`, `NETMSG_PING` | **Strip** |
| `61` | `NETMSG_CLIENTDATA` | **Strip** (client hardware/config metadata; live clients send their own during handshake) |

---

## 5. Recoil `2026.09.03` `GameServer` & `DemoReader` Flow (Verified Line Numbers)

All line numbers verified against `engine-patch/RecoilEngine` at tag `2026.09.03` (`1ed4ec3084a14937a18e9c1b742010f6306b8a23`).

### 5.1 `rts/builds/dedicated/main.cpp` (`GameData` & `CGameSetup` Setup)
- **CLI flags (`L46–52`):** `gflags` macros (`DEFINE_bool_EX`, `DEFINE_string_EX`, `DEFINE_uint32`, etc.); `gflags::ParseCommandLineFlags` runs at `L128` before `ParseCmdLine` (`L131`).
- **Script loading (`L148–166`):** Instantiates `ClientSetup`, `GameData`, `CGameSetup`; reads `scriptText` via `CFileHandler`, calls `dsClientSetup->LoadFromStartScript(scriptText)` and `dsGameSetup->Init(scriptText)`.
- **RNG & Checksums (`L169–219`):** Sets `dsGameData->SetRandomSeed(...)` (`L175–179`). Computes or reuses `dsMapHash`/`dsModHash` (`L181–219`) and calls `dsGameSetup->LoadStartPositions(...)`. Note: for resume mode, `GameData` (`setupText`, `mapChecksum`, `modChecksum`, `randomSeed`) and `CGameSetup` should be populated directly from packet `#0` (`NETMSG_GAMEDATA`) of the `.sdfz` so checksums, `randomSeed`, and `setupText` match verbatim.
- **Server launch (`L224–253`):** Calls `dsGameData->SetSetupText(dsGameSetup->setupText)` (`L224`) and constructs `CGameServer server(dsClientSetup, dsGameData, dsGameSetup)` (`L225`), then polls `server.HasGameID()` and `server.HasFinished()`.

### 5.2 `rts/System/LoadSave/DemoReader.cpp` & `demofile.h`
- **`CheckDemoHeader` (`DemoReader.cpp:28–52`):** Validates `DEMOFILE_MAGIC` (`"spring demofile"`, 16B), `DEMOFILE_VERSION` (`5`), `headerSize == sizeof(DemoFileHeader)` (`352`), stat element sizes, and (`#ifndef _DEBUG`, `L48`) `(!SpringVersion::IsRelease() || strcmp(fileHeader.versionString, SpringVersion::GetSync().c_str()) == 0)`.
- **Constructor (`L55–108`):** Opens `.sdfz` via `CGZFileHandler`, reads `DemoFileHeader` (`L66`), reads `setupScript` of `fileHeader.scriptSize` bytes (`L83–86`), reads first `DemoStreamChunkHeader` (`float modGameTime; uint32_t length;`, `L88–89`), sets `demoTimeOffset = curTime - chunkHeader.modGameTime - 0.1f`, and computes `bytesRemaining` (`fileHeader.demoStreamSize` or until EOF if `0` due to crash).
- **`GetData(float readTime)` (`L117–153`):** Returns next `netcode::RawPacket*` whenever `readTime >= nextDemoReadTime`, advancing `chunkHeader` and `bytesRemaining`. Note `DemoReader.cpp` only supports time-ordered sequential reading; frame-based catch-up in `ResumeController` should inspect `buf->data[0]` (`NETMSG_KEYFRAME` / `NETMSG_NEWFRAME`) rather than trusting `modGameTime` (which includes pre-game lobby wait).

### 5.3 `rts/Net/GameServer.cpp` & `GameServer.h`
- **Initial `serverFrameNum` (`GameServer.h:255`):** Initialized to `-1`. First `NETMSG_KEYFRAME` increments it to `0` (`serverKeyframeInterval = 16`, `GameServer.cpp:102`).
- **`Initialize()` (`GameServer.cpp:158–283`):**
  - `aiControlFlags.fill(true);` (`L195`) — `/aicontrol` (`NETMSG_AI_CREATED`) is **blocked by default** for all players unless explicitly allowed.
  - `StripGameSetupText` (`L182`, `L342–361`) removes `password` keys from `[playerN]` sections in `myGameData->setupText` before storing/packing.
  - If `myGameSetup->hostDemo`, `demoReader.reset(new CDemoReader(...))` (`L185–188`), and `players[0..numDemoPlayers-1].isFromDemo = true` (`L205–212`).
- **`HandleConnectionAttempts()` (`L1870–1944`):**
  - Reads `NETMSG_ATTEMPTCONNECT` (`L1890–1907`: `netversion`, `name`, `passwd`, `version`, `platform`, `reconnect`, `netloss`).
  - Checks `netversion == NETWORK_VERSION` (`L1909`), then calls `BindConnection(...)` (`L1912`).
- **`BindConnection(...)` (`L2934–3119`):**
  - First connecting client sets `refClientVersion = {clientName, clientVersion}` (`L2953–2954`); subsequent clients must match `clientVersion == refClientVersion.second` (`L2963`).
  - Matches `clientName` against `players[i].name` (`L2973–2974`), rejects `gp.isFromDemo` (`L2977–2978`), optionally calls `AddAdditionalUser` if `demoReader || allowSpecJoin` (`L3017–3026`), and validates `CheckPlayerPassword(newPlayerNumber, clientPassword)` (`L3029–3031`).
  - On accept (`L3084–3118`): sends `myGameData->Pack()` (`NETMSG_GAMEDATA`, `L3085`), `SendSetPlayerNum(newPlayerNumber)` (`L3086`), `SendJoinTeam` if non-demo non-spec (`L3089–3102`), `SendCurrentFrameProgress` if `gameHasStarted` (`L3105–3108`), and replays entire `packetCache` (`L3111–3112`).
- **`CheckForGameStart` (`L2191–2237`) & `StartGame` (`L2239–2326`):**
  - `CheckForGameStart` waits until non-demo players reach `GameParticipant::INGAME` (with a 30s `UNCONNECTED` fallback at `L2204`), broadcasts `SendStartPlaying(countdownMs)` (`L2227`), then calls `StartGame(forced)` (`L2235`).
  - `StartGame`: sets `gameHasStarted = true` (`L2242`), clears `packetCache` ONLY if `!canReconnect && !allowSpecJoin` (`L2245–2246`), calls `UserSpeedChange` (`L2252`). If `demoReader` is set, returns early (`L2254–2259`); otherwise broadcasts `SendStartPos` for all teams (`L2261–2310`), `SendStartPlaying(0)` (`L2312`), and calls `CreateNewFrame(true, false)` (`L2325`).
- **`SendDemoData(int targetFrameNum)` (`L455–552`) & `SkipTo(int targetFrameNum)` (`L405–441`):**
  - `SendDemoData` loops `demoReader->GetData(modGameTime)` (`L465`). On `NETMSG_NEWFRAME` / `NETMSG_KEYFRAME` (`L476–492`), increments `serverFrameNum++` (`L480`), inserts into `outstandingSyncFrames` if `targetFrameNum == -1` (`L483–486`), calls `CheckSync()` (`L487`), and calls `Broadcast(rpkt)` (`L490`).
  - On `NETMSG_CREATE_NEWPLAYER` (`L494–511`), unpacks `playerNum`, `spectator`, `team`, `name`, calls `AddAdditionalUser(..., fromDemo=true, ..., playerNum)` (`L503`), and broadcasts `rpkt`.
  - Unconditionally strips `NETMSG_GAMEDATA`, `NETMSG_SETPLAYERNUM`, `NETMSG_USER_SPEED`, `NETMSG_INTERNAL_SPEED` (`L513–519`); executes server-side `/cheat` check on `NETMSG_CCOMMAND` (`L520–532`); broadcasts all other opcodes via `Broadcast(rpkt)` (`L534`).
  - `SkipTo` (`L405–441`) fast-reads `SendDemoData(targetFrameNum)` while advancing `modGameTime = demoReader->GetNextDemoReadTime() + 0.001f` and calling `udpListener->Update()` every 20 frames.
- **`Broadcast(...)` (`L554–565`):**
  - Sends `packet` to every `GameParticipant` (`L556–558`).
  - Appends to `packetCache` if `canReconnect || allowSpecJoin || !gameHasStarted` (`L560–561`) — note `canReconnect` becomes `true` as soon as any UDP client connects (`L2948–2949`).
  - Writes to `demoRecorder` if active (`L563–564`).
- **`CheckSync()` (`L592–791`):**
  - Iterates `outstandingSyncFrames` (`L603`). When `!HasLocalClient()` (always true on `spring-dedicated`, `L622–671`), computes majority `correctChecksum` across connected non-disconnecting players' `syncResponse[outstandingSyncFrame]`.
  - Marks `p.desynced = (haveCorrectChecksum && pChecksum != correctChecksum)` (`L696`), populates `desyncGroups` / `desyncSpecs`, warns after `SYNCCHECK_TIMEOUT = 300` frames (`L686`, `L708–715`), logs `SyncError` on mismatch (`L722–765`), and erases `outstandingSyncFrame` once `completeResponseSet == true` (`L770–778`).
- **`ProcessPacket(...)` (`L1042–1867`):**
  - `NETMSG_PAUSE` (`L1075–1096`): validates `inbuf[1] == a`, rejects spectators when `demoReader == nullptr`, toggles/sets `isPaused`, and broadcasts `SendPause(a, inbuf[2])` (`L1093`).
  - `NETMSG_PLAYERNAME` (`L1119–1139`): validates `playerNum == a`, reads `players[playerNum].name`, sets `players[playerNum].myState = GameParticipant::INGAME` (`L1129`), broadcasts `SendPlayerInfo(a, 0, 0)` (`L1130`) and `SendPlayerName(playerNum, players[playerNum].name)` (`L1132`).
  - `NETMSG_COMMAND` (`L1214–1233`): validates `playerNum == a`; forwards via `Broadcast(packet)` (`L1228`) when `demoReader == nullptr` (or `ALLOW_DEMO_GODMODE` is defined — note `ALLOW_DEMO_GODMODE` **is** defined at `GameServer.cpp:64`, so resume mode must explicitly gate client gameplay packets during `ReplayingDemo`!).
  - `NETMSG_SYNCRESPONSE` (`L1358–1383`): records `p.syncResponse[frameNum] = checkSum` if `frameNum` is in `outstandingSyncFrames` (`L1369–1370`), updates `p.lastFrameResponse`, and echoes every `syncResponseEchoInterval` (`60` frames, `L111`, `L1379–1381`).
  - `NETMSG_AI_CREATED` (`L1632–1700`): checks `aiControlFlags[playerId]` (`L1648`), checks `weAreLeader || singlePlayer || (weAreAllied && (cheating || !tai->HasLeader()))` (`L1671`), reserves ID via `ReserveSkirmishAIId()` (`L1677`), registers `players[playerId].aiClientLinks[skirmishAIId]` (`L1682`) and `skirmishAIs[skirmishAIId]` (`L1684–1687`), and broadcasts `SendAICreated` (`L1690`). Note: `ValidateAICommandTeam` (`L1946–1993`, called from `ServerReadNet` at `L2039`) authorizes `NETMSG_AICOMMAND*` / `NETMSG_AISHARE` by checking `skirmishAI.second.hostPlayer == player.id` (`L1973`) or `skirmishAIs[aiID].second.team == aiTeamID` (`L1987`), which works automatically for spectator AI workers once `NETMSG_AI_CREATED` succeeds.

---

## 6. Vendored JSON Parser & Dedicated Build Linking (`RecoilEngine`)

- **Bundled JSON libraries in `RecoilEngine`:**
  - **`prd::jsoncpp`** (from `tools/pr-downloader/src/lib/jsoncpp/`, CMake target `pr-jsoncpp` aliased to `prd::jsoncpp`). Already included in `rts/` via `#include <json/json.h>` (e.g., `rts/Lua/LuaUtils.cpp:29`, `rts/Game/IGameCommands.h:15`).
  - **`rts/lib/simdjson`** is also present in `rts/lib/` (used by `GLTFParser.cpp`), but is **not** linked into `engine-dedicated`.
- **`rts/builds/dedicated/CMakeLists.txt`:**
  - Lines `23–48` assemble `engineDedicatedLibraries`, explicitly linking **`prd::jsoncpp`** (`L24`), `lua`, `archives_nothreadpool`, `7zip`, `${SPRING_MINIZIP_LIBRARY}`, `ZLIB::ZLIB`, `gflags_nothreads_static`, `Tracy::TracyClient`, `headlessStubs`, `engineSystemNet`, `nowide::nowide`, `fmt::fmt`, `prd::base64`, `smmalloc`, and optional `mimalloc-static`.
  - **Recommendation for Task 3–4:** Use **`prd::jsoncpp`** (`#include <json/json.h>`) in `ResumeController.cpp` so zero new CMake library dependencies are needed for `engine-dedicated` (and standalone unit tests can link `pr-jsoncpp` or compile `jsoncpp.cpp` directly).

---

## 7. Version & `NETWORK_VERSION` Pinning (`ConfigureVersion.cmake`)

- **`rts/build/cmake/ConfigureVersion.cmake` (`L28–53`)** delegates to `fetch_spring_version(${SOURCE_ROOT} SPRING_ENGINE)` in `rts/build/cmake/UtilVersion.cmake` (`L145–204`) and configures `rts/System/VersionGenerated.h.template`:
  - Because `engine-patch/RecoilEngine/.git` exists (`UtilVersion.cmake:150`), it runs `git describe --tags --abbrev=7 --always --candidates 999 --match "[0-9]*"` (`UtilGit.cmake:72–74`).
  - When `HEAD` is exactly at tag `2026.09.03`, `SPRING_VERSION_ENGINE = "2026.09.03"` and `SPRING_VERSION_ENGINE_RELEASE = 1`.
  - **Effect of Task 3–4 commits:** Once new commits are added on top of tag `2026.09.03`, `git describe` returns `"2026.09.03-<N>-g<sha>"`, causing `SPRING_VERSION_ENGINE` (`SpringVersion::GetSync()`, `--sync-version`) to become `"2026.09.03-<N>-g<sha> <branch>"` and `SPRING_VERSION_ENGINE_RELEASE` to become `0`.
  - `NETWORK_VERSION` (`rts/Net/Protocol/BaseNetProtocol.h:29`) is `atoi(SpringVersion::GetMajor().c_str())` = `2026`, so `NETWORK_VERSION` stays `2026` regardless of extra commits.
  - Note that `CGameServer::BindConnection` (`GameServer.cpp:2953–2965`) checks `clientVersion` against the first connected client (`refClientVersion`), **not** against the server's `SpringVersion::GetFull()`, and `CheckDemoHeader` (`DemoReader.cpp:48`) skips the `versionString` equality check when `!SpringVersion::IsRelease()`. However, if `--sync-version` must remain `"2026.09.03"` on patched builds, `ConfigureVersion.cmake` has no built-in override flag — either pass an optional `-DFORCE_SPRING_VERSION=2026.09.03` hook in `ConfigureVersion.cmake` (with `SPRING_VERSION_ENGINE_RELEASE=1`) or build from a gitless export with a `VERSION` file (`2026.09.03`). Never move the `2026.09.03` git tag locally, as `git format-patch 2026.09.03..HEAD` depends on it.

---

## 8. `NETMSG_PLAYERNAME` vs `NETMSG_GAMEDATA` Handoff Rule

Verified across `rts/Game/PreGame.cpp:440–475`, `rts/Game/LoadScreen.cpp:182–201`, `rts/Net/GameServer.cpp:1119–1139`, and `rts/Net/NetCommands.cpp:451–473`:
1. **Do NOT rewrite `NETMSG_GAMEDATA` names upfront.** Keep original `NETMSG_GAMEDATA` (`setupText`, `mapChecksum`, `modChecksum`, `randomSeed`) 100% verbatim during `0..T` so `GameSetup` checksums, `accountid`/`skill` customOpts, and any synced `LuaRules` checks during `0..T` remain identical to the original match.
2. **Client loading behavior (`LoadScreen.cpp:189–191`):** When a client finishes loading, it sends `NETMSG_PLAYERNAME(gu->myPlayerNum, p->name)` where `p->name` came from `NETMSG_GAMEDATA` (the **original** name, not `ClientSetup::myPlayerName`).
3. **Server handling (`GameServer.cpp:1119–1139`):** In resume mode:
   - Accept `NETMSG_PLAYERNAME` from connecting clients during `WaitingForClients` solely to transition `players[playerNum].myState = GameParticipant::INGAME` and reset pathing display, **suppressing** premature `Broadcast(SendPlayerName(...))` before `0..T` replay begins (historical `NETMSG_PLAYERNAME` packets in `0..T` stream naturally from the demo).
   - At handoff `T` (during `SyncBarrier`, after all clients sync at `targetFrame` and before unpausing), update `players[slot.playerNum].name = slot.newName` and emit `Broadcast(CBaseNetProtocol::Get().SendPlayerName(slot.playerNum, slot.newName))` for each swapped human slot.
   - **Client handling (`NetCommands.cpp:451–473`):** `NETMSG_PLAYERNAME` sets `player->name`, `player->SetReadyToStart(...)`, `player->active = true`, and updates `wordCompletion`. Because `Broadcast(...)` delivers it to all clients at the exact paused frame `T` (and appends it to `packetCache`), all clients apply the name change deterministically on the same frame and reconnecting clients receive it automatically.

---

## 9. BAR `LuaRules` Synced Player Dependencies (`Beyond All Reason test-32279-1d0dc3b`)

Audited read-only from `packages/7f73e4132643185b0fc9d98c44b5b45c.sdp` + `pool/`:
- **`rts/Lua/LuaSyncedRead.cpp:436–442, 2200–2244`:** When `gameSetup->hostDemo == false` (true on live clients receiving original `NETMSG_GAMEDATA`), `Spring.GetPlayerInfo(playerID)` IS accessible to synced `LuaRules` gadgets and returns `name`, `active`, `spectator`, `team`, `allyTeam`, `ping`, `cpuUsage`, `countryCode`, `rank`, `hasSkirmishAIsInTeam`, and `customOpts` (`accountid`, `skill`, etc.).
- **`luarules/gadgets/api_permissions.lua`:** Reads `BAR.Utilities.GetAccountID(playerID)` (`customtable.accountid`) in synced `GameStart`/`PlayerAdded`/`PlayerChanged` and sets `GameRulesParam("IsPlayerAccount" .. accountID, true)`. Keeping `NETMSG_GAMEDATA` verbatim preserves all original `accountid`s.
- **`luarules/gadgets/unit_hats.lua` & `game_draft_spawn_order.lua`:** Read `customtable.accountid` and `customtable.skill` via `Spring.GetPlayerInfo`. Preserving `NETMSG_GAMEDATA` verbatim keeps `0..T` deterministic.
- **`luarules/gadgets/game_end.lua`:** Caches `{active, spectator, teamID, allyTeamID}` per `playerID` and checks `GetTeamInfo` `hasLeader` + `spectator` (`allResigned`). Does not key off `playerName` or `accountid`.
- **`luarules/gadgets/cmd_idle_players.lua`:** Synced gadget checks `active`, `spectator`, `ping < maxPing`, and `RecvLuaMsg("idleplayers ...")`, and counts `aiOwners[playerID]` (`GetAIInfo`) for hosted engine AIs. Only passes `name` to `SendToUnsynced` notifications. **Implication:** Stripping historical `NETMSG_PLAYERLEFT` prevents false AFK/disconnect state on live players taking over slots where the original player dropped before `T`, and `NETMSG_TEAM` keeps genuine resignations/giveaways intact.
- **`luarules/gadgets/game_replace_afk_players.lua`:** Disabled (`enabled = false`).
- **`luarules/gadgets/game_initial_spawn.lua` & `game_startbox_config.lua`:** Validate `NETMSG_STARTPOS` against `AllyTeam` and `mapmetadata_startbox*` modoptions. Keeping `ModOptions`, `AllyTeam`, `StartPosType`, and `NETMSG_STARTPOS` verbatim preserves spawn rules.

---

## 10. Sample `.sdfz` Audit (`2026-12-17_21-32-57-555_Kings Assault v1.3_2026.09.03.sdfz`)

Inspected read-only via `tests/phase1/inspect_fixture.py`:
- **Header & Script:** Demo v5 (`headerSize = 352`), `versionString = "2026.09.03"`, `gameID = 0855246b70ff799eccd70c1afd8a61b0`, `gametype = "Beyond All Reason test-32279-1d0dc3b"`, `mapname = "Kings Assault v1.3"`, `startpostype = 2`, `numPlayers = 12` (`playerNum` `0..11`, `maxPlayerNum = 11`, `0` mid-game `NETMSG_CREATE_NEWPLAYER`).
- **Frame & Timing Audit:** `390,940` total packets (`10,090,103` stream bytes). Exact sim frames: **`66,129`** (`4,134` `NETMSG_KEYFRAME` + `61,995` `NETMSG_NEWFRAME`, keyframes `0..66128`), `headerGameTime = 2199s`, `wallclockTime = 2638s`. `modGameTime` at `NETMSG_STARTPLAYING` is **`435.523s`** and at frame `0` is **`439.553s`** (confirming `modGameTime` cannot be used as target `T`).
- **Packet `#0` (`NETMSG_GAMEDATA`, opcode `52`):** Verified exact layout against `rts/Game/GameData.cpp:35–75`:
  - `offset 0`: `uint8 opcode = 52`
  - `offset 1..2`: `uint16 packetSize = 3575`
  - `offset 3..4`: `uint16 compressedSize = 3438`
  - `offset 5..3442`: `zlib` deflate stream (`3438` bytes -> inflates to `8875` bytes, matching header `setupScript` byte-for-byte)
  - `offset 3443..3506`: `uint8 mapChecksum[64]` (SHA-512)
  - `offset 3507..3570`: `uint8 modChecksum[64]` (SHA-512)
  - `offset 3571..3574`: `uint32 randomSeed = 1305892305` (`0x4dd655d1`)
- **Notable stream events:** `NETMSG_PLAYERLEFT` appears twice (`frame 64910` `playerNum=2`, `frame 66096` `playerNum=4`); `NETMSG_TEAM` appears `19` times; `NETMSG_CLIENTDATA` (opcode `61`) appears `12` times; `NETMSG_STARTPLAYING` appears `2` times.
