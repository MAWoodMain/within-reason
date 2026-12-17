# Upstream Sources & Technical Reference

Curated references for `bar-resume` development. Keep this file updated whenever upstream tags or local paths change.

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
- **Rule:** Never write to any user's BAR install directory. Always copy test `.sdfz` files into `~/code/bar-resume/.test-sandbox/` and pass `--write-dir` / `--isolation-dir` when launching `spring`, `spring-headless`, or `spring-dedicated`.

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
