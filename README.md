# BAR Resume

Resume any Beyond All Reason (`.sdfz`) replay at an arbitrary timestamp `T` with friends — swapping players into any active slot and optionally filling unoccupied slots with sharded `BARb` Skirmish AIs — using **100% stock Beyond All Reason client binaries**.

## Architecture

1. **Patched `spring-dedicated` (`engine-patch/`):** Runs on the Linux host, seeds `packetCache` from the `.sdfz` up to target simulation frame `T`, synchronizes all live clients + sharded `spring-headless` `BARb` AI workers at a paused `SyncBarrier`, updates player names, and transitions cleanly into live multiplayer.
2. **Lobby Server & Web UI (`server/`, `web/`, `shared/`):** Fast (~40 ms) pure-TypeScript `.sdfz` timeline analyzer, passcode-protected WebSocket lobby, visual team/slot claiming & AI assignment, and `MatchRunner` process orchestrator.
3. **Cross-Platform Local Launcher (`launcher/`):** Zero-dependency Go binary for Windows (`.exe`) and Linux that registers `bar-resume://`, auto-detects the player's read-only BAR install, downloads missing maps/games into an isolated folder via `pr-downloader`, and launches stock `spring` directly into the resumed match without ever modifying the player's BAR installation.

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
   - `launcher/dist/bar-resume-launcher-linux-amd64` (for Linux players)
   - `launcher/dist/bar-resume-launcher-windows-amd64.exe` (for Windows friends)

2. **Port-forward on your router** to your host machine:
   - **TCP `3000`** (Web Lobby HTTP + WebSocket — or your chosen `PORT`)
   - **UDP `8452`** (Recoil `spring-dedicated` game server — or your chosen `BAR_HOST_PORT`)

3. **Start the Lobby Server:**
   ```bash
   PORT=3000 \
   BAR_HOST_PORT=8452 \
   BAR_HOST_IP="<your-public-ip-or-ddns>" \
   BAR_RESUME_HOST_SECRET="<your-host-secret>" \
   node server/dist/src/index.js
   ```
   Optional overrides: `BAR_DATA_DIR`, `BAR_DEDICATED_BIN`, `BAR_HEADLESS_BIN`.

4. **Create a room in the browser:**
   - Open `http://localhost:3000` (or `http://<your-public-ip>:3000`).
   - Enter your host secret, choose a room passcode, and upload a `.sdfz` replay (or paste a BAR replay URL).
   - Pick the resume timestamp `T`, share the `/room/<roomId>` invite URL + passcode with friends, let everyone claim slots and ready up, optionally assign unfilled slots to `BARb` AI, and click **Start Match**.

---

### 2. Player Setup — Windows Friends

1. Copy `bar-resume-launcher-windows-amd64.exe` to a permanent folder (e.g. `C:\Tools\bar-resume-launcher.exe`).
2. **One-time setup** (no Administrator rights required — registers under `HKCU\Software\Classes\bar-resume`):
   ```powershell
   .\bar-resume-launcher.exe install-uri
   ```
3. *(Optional)* Verify your Beyond All Reason install is detected:
   ```powershell
   .\bar-resume-launcher.exe check 2026.09.03
   ```
   If BAR is installed in a non-standard folder, save it once:
   ```powershell
   .\bar-resume-launcher.exe set-bar-dir "D:\Games\Beyond-All-Reason\data"
   ```
4. Open the host's lobby link in your browser, join with the passcode, claim your slot, and click **Launch BAR** (or paste the CLI fallback command shown in the lobby):
   ```powershell
   .\bar-resume-launcher.exe join "bar-resume://join?server=..."
   ```

---

### 3. Player Setup — Linux (including Host)

1. Copy `bar-resume-launcher-linux-amd64` to a permanent location (e.g. `~/.local/bin/bar-resume-launcher`) and ensure it is executable (`chmod +x`).
2. **One-time setup** (writes `~/.local/share/applications/bar-resume-launcher.desktop` and binds `x-scheme-handler/bar-resume` via `xdg-mime`):
   ```bash
   ~/.local/bin/bar-resume-launcher install-uri
   ```
3. *(Optional)* Verify BAR detection:
   ```bash
   ~/.local/bin/bar-resume-launcher check 2026.09.03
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
