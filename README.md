<div align="center">

<img src="docs/images/logo.png" alt="Within Reason logo" width="112" height="112" />

# WITHIN REASON

**Self-hosted Beyond All Reason multiplayer hub — Custom Lobbies, 5v5 Summoner's Rift MOBA Mode, and Time-Travel `.sdfz` Replay Resume — using 100% stock BAR clients.**

<p>
  <a href="https://github.com/MAWoodMain/within-reason/actions/workflows/docker-publish.yml">
    <img src="https://img.shields.io/github/actions/workflow/status/MAWoodMain/within-reason/docker-publish.yml?style=for-the-badge&logo=githubactions&logoColor=white&label=GHCR%20Build" alt="GHCR Build" />
  </a>
  <img src="https://img.shields.io/badge/Container-GHCR%20Docker-2496ED?style=for-the-badge&logo=docker&logoColor=white" alt="Docker GHCR" />
  <img src="https://img.shields.io/badge/Stack-TypeScript%20%2B%20Go%20%2B%20Lua-3178C6?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript, Go, Lua" />
  <img src="https://img.shields.io/badge/Clients-Windows%20%7C%20Linux-F2A900?style=for-the-badge" alt="Windows and Linux" />
  <img src="https://img.shields.io/badge/BAR%20Client-100%25%20Stock-22C55E?style=for-the-badge" alt="100% Stock BAR Client" />
</p>

<p>
  <a href="#-four-ways-to-play">Features</a> &nbsp;•&nbsp;
  <a href="#-summoners-rift-moba-mode">MOBA Mode</a> &nbsp;•&nbsp;
  <a href="#-architecture">Architecture</a> &nbsp;•&nbsp;
  <a href="#-quick-start-docker--host">Quick Start</a> &nbsp;•&nbsp;
  <a href="#-player-setup-windows--linux">Player Setup</a> &nbsp;•&nbsp;
  <a href="#-documentation">Docs</a>
</p>

</div>

---

> [!IMPORTANT]
> **Zero client tampering:** Friends never install custom BAR builds or modify their game directory. The lightweight `within-reason` launcher downloads missing maps and server-composed `.sdz` mutators into an isolated cache and launches their **100% stock Beyond All Reason** binary straight into the match.

---

## 🎮 Four Ways to Play

| Mode | Highlights |
| :--- | :--- |
| **⚔️ Custom Multiplayer Lobbies** | Full BAR map catalog browser with official & free-draw startbox polygons, dynamic `ModOptions`, granular custom unit/building mutators, reusable presets, live spectator joins, lobby chat, and sharded `BARb` Skirmish AIs. |
| **Tower Defense** | Defend together in Co-op or compete in [Versus](#tower-defense-versus) with 2–4 players, independent lanes and optional sabotage. |
| **🏆 Summoner's Rift MOBA (5v5)** | Complete 3-lane MOBA conversion on `Rifted_V2` with 4 bespoke evolving Champion classes (Lv 1–10), Q/W/E/R/B action bar, Fountain Item Shop, 22 turrets, 6 inhibitors, 12 neutral jungle camps, Rift Herald, Elemental Drakes, Baron Nashor, custom audio pack, and full 5v5 role-aware MOBA bot AI. |
| **⏪ Time-Travel Replay Resume** | Upload any `.sdfz` file or paste a `bar-rts.com/replays/<id>` link, scrub to any exact moment `T` with an instant Battle Activity Graph + 2D Tactical Minimap + Chat/Event feed, assign friends or `BARb` AIs to any commander slot, and play out the alternate timeline live. |

---

## 🖥️ Web Lobby Showcase

### Custom Multiplayer Lobby
Create a lobby in one click (starts on a default map — browse and switch maps inside the lobby), paint custom or official polygon startboxes, tune `ModOptions` and per-unit mutators, and balance teams with humans, spectators, or `BARb` bots.

<p align="center">
  <img src="docs/images/webui-custom-lobby.png" alt="Within Reason Standard Lobby with Supreme Isthmus startbox editor and 4v4 roster" width="100%" />
</p>

### Time-Travel Replay Resume
Pure-TypeScript `.sdfz` analysis (~38 ms) powers a live **Battle Activity Chart**, **2D Tactical Minimap** with build/combat/ping trails, and **Synchronized Chat & Event Feed** with one-click `Jump -15s` buttons so your group can pick the exact turning point of any match.

<p align="center">
  <img src="docs/images/webui-replay-resume.png" alt="Within Reason Replay Resume Lobby with activity graph, 2D tactical minimap, and synchronized events" width="100%" />
</p>

---

## Tower Defense Versus

Choose **Tower Defense → Versus** when creating a lobby. Two to four players defend identical lanes on Full Metal Plate 1.7. Each player gets their own lives, metal, towers and ability cooldowns. After a timed preparation period, every lane receives the same wave. The next preparation period starts when all surviving lanes are clear.

At zero lives, you can still watch other lanes using the standings panel. The last survivor wins. If the last defenders fall on the same simulation frame, they draw.

**Allow sabotage** defaults to off. When the host enables it, use **Send Sabotage** during preparation to buy one group of extra creeps for an opponent. The purchase comes out of your tower budget. Each lane can receive two groups per wave. These creeps cause normal leak damage and pay no bounty.

Versus uses endless waves and built-in units. Co-op remains the default and keeps its existing layouts, custom packs and shared economy.

## 🏆 Summoner's Rift MOBA Mode

A full-featured 5v5 MOBA mutator (`mutators/moba-rift/`) built natively for Beyond All Reason — automatically packaged and synced to players when a MOBA lobby launches.

<p align="center">
  <img src="docs/images/webui-moba-lobby.png" alt="Within Reason 5v5 Summoner's Rift MOBA Lobby with Blue and Red lane assignments" width="100%" />
</p>

### Key Gameplay Systems
- **4 Bespoke Class Champions (40 Evolving UnitDefs, Lv 1–10):** **Marksman** (*Valkyrie Rail-Sniper*), **Juggernaut** (*Colossus Siege-Titan*), **Battle Mage** (*Arcanist Spell-Archon*), and **Vanguard Support** (*Seraphim Aegis-Warden*) — each with custom 3D models, articulated Lua scripts, passive stats, `Q`/`W` active abilities, `E` Stealth Wards, `R` D-Gun Ultimate (unlocked at Lv 4), and `B` Fountain Recall.
- **Clean MOBA Combat:** Commander death explosions and craters are disabled (`explodeas = ""`) and corpse reclaim gold is stripped so teamfights play cleanly without accidental map-wiping blasts.
- **Gold = Metal, Mana = Energy:** Last-hit bounties, turret plating, shutdown streaks, and a 6-slot **Fountain Item Shop** (`[P]` in Fountain) with Boots, Infinity Core, Rapid-Fire Coil, Titan Plating, Arcane Reactor, Sniper Optics, Nano-Siphon, Phantom Cloak, and Oracle Sweeper.
- **Full Objective & Jungle Loop:** 3 lanes with Melee/Caster/Cannon/Super minion waves, Early Fortification on Outer Turrets, Respawning Inhibitors, 12 mirrored Jungle Camps (Blue/Red Buffs, Gromp, Wolves, Raptors, Krugs), Scuttle Crab Vision Shrines, Rift Herald, Elemental Drakes, and Baron Nashor.
- **Role-Aware Bot AI:** Bots autonomously pick classes, clear Top/Jungle/Mid/Bot/Support roles, buy items in Fountain, dodge turret aggro, contest Drake & Baron, and push lanes — supporting 1v1, 3v3, 5v5, or mixed human + bot games.

<p align="center">
  <img src="docs/images/moba-champions.png" alt="4 bespoke BAR MOBA Class Champion Commanders in Blue and Red variants" width="100%" />
</p>

<details open>
<summary><b>🐉 Jungle Monsters, Epic Bosses & Monumental Structures (True 1:1 World Scale)</b></summary>
<br />

<p align="center">
  <img src="docs/images/moba-jungle-epics.png" alt="True 1:1 world-scale lineup comparing Champion vs Murk Wolf, Blue Buff, Red Buff, Rift Herald, Elemental Drake, and Baron Nashor" width="100%" />
</p>

<p align="center">
  <img src="docs/images/moba-structures.png" alt="True-to-scale lineup of Stealth Ward, Inhibitor, T1-T3 Turrets, Nexus Turret, Nexus, and Fountain Sanctuary" width="100%" />
</p>

</details>

<details>
<summary><b>🗺️ Rifted_V2 Tactical Map & In-Game Action Bar / Item Shop Preview</b></summary>
<br />

<p align="center">
  <img src="docs/images/moba-hud-shop.png" alt="MOBA in-game HUD with Champion Class Picker, Action Bar, and Fountain Item Shop" width="100%" />
</p>

<p align="center">
  <img src="docs/images/moba-rift-map.jpg" alt="Rifted_V2 tactical layout showing lanes, turrets, inhibitors, jungle camps, Baron pit, and Drake pit" width="760" />
</p>

</details>

---

## 🏗️ Architecture

```mermaid
flowchart LR
    subgraph Clients["Players (Windows & Linux)"]
        Browser["Web Browser\nLobby UI + Live WS"]
        Launcher["within-reason Launcher (Go)\nwithin-reason:// URI Handler\nIsolated Map & .sdz Cache"]
        StockBAR["100% Stock BAR Client\n(Original install read-only)"]
    end

    subgraph Server["Within Reason Server (Docker / Linux Host)"]
        WebAPI["Node + Express + WS Server\n.sdfz Analyzer · Catalogs · Presets\nServer-Composed .sdz Mutators"]
        Dedicated["Patched spring-dedicated\n(Recoil 2026.09.03)\nSyncBarrier · Replay Catch-Up · Live UDP"]
        AI["Sharded spring-headless Pool\nBARb Skirmish & Lua AI Workers"]
    end

    Browser <-->|"HTTPS + WebSocket (8453/TCP)"| WebAPI
    Browser -->|"within-reason://launch"| Launcher
    Launcher -->|"Fetch payload & .sdz"| WebAPI
    Launcher -->|"Launch isolated"| StockBAR
    StockBAR <-->|"Game traffic (8452+/UDP)"| Dedicated
    WebAPI <-->|"Autohost UDP"| Dedicated
    Dedicated <-->|"Local UDP"| AI
```

| Directory | Responsibility |
| :--- | :--- |
| [`server/`](server/) | Express + WebSocket lobby server, pure-TS `.sdfz` analyzer & tactical preview extractor, BAR map/ModOptions catalog services, dynamic `.sdz` mutator packager, and `MatchRunner` process orchestrator. |
| [`web/`](web/) | Zero-framework TypeScript + Vite SPA for hosting/joining rooms, map & startbox polygon editing, ModOptions/custom-unit configuration, replay scrubbing, and live match telemetry. |
| [`shared/`](shared/) | Shared TypeScript protocol contracts for REST, WebSockets, room state, and launcher payloads. |
| [`engine-patch/`](engine-patch/) | Minimal C++ patch to `spring-dedicated` (`recoil_2026.09.03`) for frame-exact `.sdfz` packet-cache seeding, `SyncBarrier` handoff, dynamic player/spectator names, and mid-game reconnects. |
| [`launcher/`](launcher/) | Zero-dependency Go binary (`windows/amd64` + `linux/amd64`) implementing `within-reason://` URI registration, read-only BAR detection, isolated `pr-downloader` caching, and `.sdz` syncing. |
| [`mutators/`](mutators/) | Drop-in custom units & buildings under [`mutators/units/`](mutators/units/) (see [Agent & Contributor Guide](docs/CUSTOM_UNIT_AGENT_GUIDE.md)) plus the full `moba-rift/` 5v5 MOBA mode. |
| [`ai-worker/`](ai-worker/) | Headless LuaUI worker widget for sharded `BARb` AI takeover and mid-match coordination. |

---

## 🚀 Quick Start (Docker & Host)

### Option A — Docker / GHCR (Recommended for Servers & Unraid)

Prebuilt images with the patched `spring-dedicated`, Recoil runtime, Node server, Web UI, and Windows/Linux launchers are published automatically to GitHub Container Registry:

```bash
docker run -d \
  --name within-reason \
  --restart unless-stopped \
  -p 8453:8453/tcp \
  -p 8452:8452/udp \
  -v /path/to/within-reason-data:/data \
  -e BAR_HOST_IP="<your-public-ip-or-domain>" \
  -e WITHIN_REASON_HOST_SECRET="<strong-random-secret>" \
  ghcr.io/mawoodmain/within-reason:latest
```

- **Ports:** Expose `8453/TCP` behind HTTPS (e.g. Nginx reverse proxy with WebSockets) and port-forward **`8452/UDP`** on your router for single-server BAR gameplay connections (default `WITHIN_REASON_MAX_GAME_SERVERS=1`).
- **Multi-Lobby Port Range:** Each concurrent game server uses one sequential UDP port starting at `BAR_HOST_PORT` (`8452`). For example, setting `WITHIN_REASON_MAX_GAME_SERVERS=5` uses **UDP `8452–8456`** (`-p 8452-8456:8452-8456/udp` or `network_mode: host`); forwarding **UDP `8452–8460`** on your router leaves headroom to scale up without updating router rules.
- **Unraid NAS:** See the step-by-step Unraid + Nginx Proxy Manager guide in **[docs/UNRAID_DEPLOY.md](docs/UNRAID_DEPLOY.md)**.

### Option B — Run Directly on a Linux Host

```bash
# 1. Install dependencies & build Web UI, Server, and Go Launchers
npm install
npm run build
bash launcher/scripts/build-all.sh

# 2. Start the lobby server (pass your public IP/DDNS for friends, or 127.0.0.1 for local testing)
bash scripts/start-host.sh --host-ip "<your-public-ip-or-ddns>"
```

`start-host.sh` persists a host secret in `~/.within-reason/host-secret`, auto-detects your read-only BAR directory, and prints invite and launcher download links.

<details>
<summary><b>⚙️ Environment Variables Reference</b></summary>

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `PORT` | `8453` (Docker) / `3000` (local) | HTTP + WebSocket server port |
| `BAR_HOST_PORT` | `8452` | First UDP port for `spring-dedicated` (`8452`..`8452 + maxServers - 1`) |
| `BAR_HOST_IP` | `127.0.0.1` | Public IP/hostname sent to players' launchers for UDP connect |
| `WITHIN_REASON_HOST_SECRET` | *(required)* | Secret passphrase to unlock the Host Console and room creation |
| `WITHIN_REASON_ADMIN_TOKEN` | *(optional)* | Bearer token enabling the `/admin` portal (Live Lobbies & Match Archive) |
| `WITHIN_REASON_MAX_GAME_SERVERS` | `1` | Max concurrent `spring-dedicated` matches. Example: `5` uses UDP `8452–8456` (forwarding `8452–8460` leaves headroom) |
| `WITHIN_REASON_LOBBY_IDLE_TIMEOUT_MINUTES` | `15` | Minutes before empty, inactive waiting lobbies expire automatically |
| `WITHIN_REASON_HOST_DISCONNECT_GRACE_SECONDS` | `60` | Grace period before host control transfers after an unexpected disconnect |
| `TRUST_PROXY` | `1` (Docker) | Trust reverse-proxy `X-Forwarded-*` headers for rate limiting & `Secure` cookies |
| `BAR_DATA_DIR` | `/data/cache` (Docker) | Base BAR data directory (read-only on local desktop installs) |
| `WITHIN_REASON_CACHE_DIR` | `/data/cache` (Docker) | Persistent cache for `pr-downloader` maps, engines, and composed mutators |

</details>

---

## 💻 Player Setup (Windows & Linux)

Players only need to register the launcher **once** — after that, clicking **Launch BAR** in any lobby opens their stock BAR client straight into the game.

### Windows
1. Open the host's invite link (`https://<host>/room/<roomId>`), enter the room passcode, and click **Launcher → Download Windows (.exe)** (save it somewhere permanent, e.g. `C:\Tools\within-reason-launcher.exe`).
2. Register the `within-reason://` handler (no Admin privileges required):
   ```powershell
   .\within-reason-launcher.exe install-uri
   ```
3. *(Optional)* Verify BAR installation detection:
   ```powershell
   .\within-reason-launcher.exe check 2026.09.03
   # If installed in a custom path:
   .\within-reason-launcher.exe set-bar-dir "D:\Games\Beyond-All-Reason\data"
   ```
4. Pick your team/slot (or join as a Spectator), click **Mark Ready**, and click **Launch BAR** once the match starts. If you ever disconnect mid-game, click **Launch / Rejoin BAR** to jump right back in.

### Linux
1. Download `within-reason-launcher-linux-amd64` from the lobby, place it at `~/.local/bin/within-reason-launcher`, and mark executable (`chmod +x`).
2. Register the `x-scheme-handler/within-reason` desktop entry:
   ```bash
   ~/.local/bin/within-reason-launcher install-uri
   ```
3. *(Optional)* Verify BAR detection:
   ```bash
   ~/.local/bin/within-reason-launcher check 2026.09.03
   ```

> [!TIP]
> Diagnostics are logged automatically (with auth tokens redacted) to `%LOCALAPPDATA%\within-reason\launcher.log` on Windows and `~/.within-reason/launcher.log` on Linux.

---

## 🧪 Automated Tests

```bash
# TypeScript build + full Vitest suite (analyzer, lobby API, Web UI, MatchRunner, live headless MOBA E2E)
npm run build && npm test

# Go launcher unit tests, Linux + Windows vet, and cross-compile
cd launcher && go test ./... -count=1 -v && go vet ./... && GOOS=windows GOARCH=amd64 go vet ./...
cd .. && bash launcher/scripts/build-all.sh

# Full-stack headless Recoil & BARb AI E2E suite (isolated .test-sandbox)
.venv/bin/pytest tests/phase3/test_launcher_e2e.py -v
```

---

## 📚 Documentation

| Guide | Description |
| :--- | :--- |
| **[Multi-lobby and room browser plan](docs/MULTI_LOBBY_PLAN.md)** | Planned player and host flows, game server allocation, deployment and acceptance tests |
| **[docs/CUSTOM_UNIT_AGENT_GUIDE.md](docs/CUSTOM_UNIT_AGENT_GUIDE.md)** | **Contributor & coding-agent playbook** for adding drop-in custom units & buildings (`mutators/units/<id>/`), mode scoping, and verification |
| **[AGENTS.md](AGENTS.md)** | Quick repo orientation, safety rules, and validation commands for AI coding agents |
| **[docs/UNRAID_DEPLOY.md](docs/UNRAID_DEPLOY.md)** | Deploying `ghcr.io/mawoodmain/within-reason:latest` on Unraid NAS behind Nginx / Nginx Proxy Manager |
| **[docs/CUSTOM_UNITS_NOTES.md](docs/CUSTOM_UNITS_NOTES.md)** | Architecture notes for custom `.sdz` unit & mode mutators and replay catch-up compatibility |
| **[docs/CUSTOM_UNIT_GRANULAR_OPTIONS.md](docs/CUSTOM_UNIT_GRANULAR_OPTIONS.md)** | Architecture of per-unit toggles, server-composed `.sdz` archives, and `ModOptions` tuning |
| **[docs/SOURCES.md](docs/SOURCES.md)** | Upstream RecoilEngine, `.sdfz` format, and BAR protocol references |
| **[docs/DEV_NOTEBOOK.md](docs/DEV_NOTEBOOK.md)** | Chronological engineering log and milestone history |
| **[HANDOFF.md](HANDOFF.md)** | Current project status and contributor/agent operating conventions |
