# Within Reason

Host custom Beyond All Reason lobbies (with dynamic ModOptions, startbox polygons, presets, and custom unit mutators) or resume any `.sdfz` replay at an arbitrary timestamp `T` with friends — swapping players into any active slot and optionally filling unoccupied slots with sharded `BARb` Skirmish AIs — using **100% stock Beyond All Reason client binaries**.

## Architecture

1. **Patched `spring-dedicated` (`engine-patch/`):** Runs on the Linux host, seeds `packetCache` from the `.sdfz` up to target simulation frame `T`, synchronizes all live clients + sharded `spring-headless` `BARb` AI workers at a paused `SyncBarrier`, updates player names, supports immediate mid-game crash/reconnect recovery, and transitions cleanly into live multiplayer.
2. **Lobby Server & Web UI (`server/`, `web/`, `shared/`):** Fast (~38 ms) pure-TypeScript `.sdfz` timeline analyzer, instant **Activity Chart + 2D Tactical Minimap + Synchronized Chat/Event Preview**, Local BAR Replay browser, direct `bar-rts.com/replays/<id>` URL resolution, passcode-protected WebSocket lobby with bulk `BARb` AI controls, live `In-Game` connection badges + server log drawer, built-in Windows/Linux launcher downloads, and `MatchRunner` process orchestrator with BAR CDN auto-download into `~/.within-reason/data`.
3. **Cross-Platform Local Launcher (`launcher/`):** Zero-dependency Go binary for Windows (`.exe`) and Linux that registers `within-reason://`, auto-detects the player's read-only BAR install, downloads missing maps/games once into a persistent isolated `~/.within-reason/data` (`%LOCALAPPDATA%\within-reason\data`) cache via BAR's official CDN, logs diagnostics to `launcher.log` (with tokens redacted), and launches stock `spring` directly into the resumed match without ever modifying the player's BAR installation.

---

## How to Run With Friends

### 1. Host Setup (Linux)

1. **Build the Web UI, Lobby Server, and Launcher binaries** (if not already built):
   ```bash
   npm install
   npm run build
   bash launcher/scripts/build-all.sh
   ```
   This produces:
   - `launcher/dist/within-reason-launcher-linux-amd64` (for Linux players)
   - `launcher/dist/within-reason-launcher-windows-amd64.exe` (for Windows friends)

2. **Port-forward on your router** to your host machine:
   - **TCP `3000`** (Web Lobby HTTP + WebSocket — or your chosen `PORT`)
   - **UDP `8452`** (Recoil `spring-dedicated` game server — or your chosen `BAR_HOST_PORT`)

3. **Start the Lobby Server** (easiest via the host helper script):
   ```bash
   # For friends over the internet (pass your public IP or DDNS hostname):
   bash scripts/start-host.sh --host-ip "<your-public-ip-or-ddns>"

   # Or for local-only testing on this PC:
   bash scripts/start-host.sh --host-ip 127.0.0.1
   ```
   `start-host.sh` auto-builds any missing server/UI/launcher artifacts, persists a host secret in `~/.within-reason/host-secret`, auto-detects your read-only BAR directory, and prints the invite & Windows launcher download URLs.  
   *(You can also run `node server/dist/src/index.js` directly with `PORT`, `BAR_HOST_PORT`, `BAR_HOST_IP`, `WITHIN_REASON_HOST_SECRET`, and optional `BAR_DATA_DIR`, `WITHIN_REASON_CACHE_DIR`, `BAR_DEDICATED_BIN`, `BAR_HEADLESS_BIN`.)*

4. **Create a room in the browser:**
   - Open `http://localhost:3000` (or `http://<your-public-ip>:3000`).
   - Enter your host secret, choose a room passcode, and pick a replay via **Local BAR Replays** (browse your BAR `demos/` in one click), **Replay URL** (paste a `https://bar-rts.com/replays/<id>` page link or direct `.sdfz` URL), or **Upload `.sdfz`**.
   - Use the **Activity Graph, 2D Tactical Minimap, and Chat/Event Preview** to pick the exact timestamp `T`, share the `/room/<roomId>` invite URL + passcode with friends, use **Fill unclaimed with BARb AI** if short-handed, click **Ready** → **Start Match**, and once the status turns to **Waiting for Clients**, click **Launch BAR**.

---

### 2. Player Setup — Windows Friends

1. Open the host's lobby link (`http://<host-ip>:3000/room/<roomId>`) and click **Download Windows Launcher (.exe)** inside the *"First time? Download Launcher"* panel (or get `within-reason-launcher-windows-amd64.exe` directly from the host), and save it to a permanent folder (e.g. `C:\Tools\within-reason-launcher.exe`).
2. **One-time setup** (no Administrator rights required — registers under `HKCU\Software\Classes\within-reason`):
   ```powershell
   .\within-reason-launcher.exe install-uri
   ```
3. *(Optional)* Verify your Beyond All Reason install is detected:
   ```powershell
   .\within-reason-launcher.exe check 2026.09.03
   ```
   If BAR is installed in a non-standard folder, save it once:
   ```powershell
   .\within-reason-launcher.exe set-bar-dir "D:\Games\Beyond-All-Reason\data"
   ```
4. Join the room with the passcode, claim your slot, click **Ready**, wait for the host to start the match, and click **Launch BAR** (or paste the CLI fallback command). If anything fails when clicking a browser link, check `%LOCALAPPDATA%\within-reason\launcher.log`.
   *(If you crash mid-game, simply click **Launch / Rejoin BAR** again to catch right back up!)*

---

### 3. Player Setup — Linux (including Host)

1. Copy `within-reason-launcher-linux-amd64` to a permanent location (e.g. `~/.local/bin/within-reason-launcher`) and ensure it is executable (`chmod +x`).
2. **One-time setup** (writes `~/.local/share/applications/within-reason-launcher.desktop` and binds `x-scheme-handler/within-reason` via `xdg-mime`):
   ```bash
   ~/.local/bin/within-reason-launcher install-uri
   ```
3. *(Optional)* Verify BAR detection:
   ```bash
   ~/.local/bin/within-reason-launcher check 2026.09.03
   ```
4. Click **Launch BAR** in the web lobby once the match starts, or run the CLI fallback command directly.

---

## Running Automated Tests

```bash
# Phase 2: TypeScript replay analyzer, lobby server, MatchRunner, and Web UI
npm test

# Phase 3: Go launcher unit tests + Linux/Windows vet + cross-compile
cd launcher && go test ./... -count=1 -v && go vet ./... && GOOS=windows GOARCH=amd64 go vet ./...
cd .. && bash launcher/scripts/build-all.sh

# Phase 1 + Phase 3: Full-stack headless Recoil & BARb AI E2E tests (isolated sandbox)
.venv/bin/pytest tests/phase3/test_launcher_e2e.py -v
```
