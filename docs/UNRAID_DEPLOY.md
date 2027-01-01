# Deploying Within Reason on Unraid NAS (`play.example.com`)

This guide covers deploying `ghcr.io/mawoodmain/within-reason:latest` on Unraid with **Custom : br0** fixed-IP networking (`192.168.50.30`, or **Host** networking) behind an Nginx reverse proxy (`https://play.example.com`) and UDP port forwarding for game connections.

The addresses in this guide are examples. Replace `play.example.com` with the lobby hostname, `game.example.com` with the hostname players use for UDP, and `192.168.50.30` with the container’s LAN address. Both names can point to the same public IP. The game hostname must resolve directly to the game endpoint.

Keep real addresses and credentials in the Unraid container settings. For Docker Compose, set `BAR_HOST_IP`, `WITHIN_REASON_HOST_SECRET`, `WITHIN_REASON_ADMIN_TOKEN`, `WITHIN_REASON_EMAIL_FROM` and the [selected email provider settings](#player-accounts-and-email-sign-in) in the shell or a private `.env` next to the Compose file. Without `BAR_HOST_IP`, Compose advertises loopback for local testing. The operator CLI can read `.env.local`. The restricted diagnostics CLI reads only its environment. Set `WITHIN_REASON_URL` there to the HTTPS lobby origin.

## Ports & Network Architecture

| Traffic | Port / Protocol | Exposure | Purpose |
|---|---|---|---|
| Web UI & WebSockets | `8453/TCP` | **LAN / Nginx Reverse Proxy only** | Lobby web UI, authenticated API, `/ws`, `/downloads/*` |
| BAR Game Server(s) | `8452/UDP` (default `1` server) or `8452–8456/UDP` (example `5` servers; `8452–8460/UDP` headroom) | **Forward to the container IP on br0 or the Unraid IP in Host mode** | Stock BAR client UDP gameplay connections (`spring-dedicated`) |

## 1. Unraid Docker Container Configuration

In Unraid WebGUI → **Docker** → **Add Container**:

- **Name:** `within-reason`
- **Repository:** `ghcr.io/mawoodmain/within-reason:latest`
- **Network Type:** `Custom : br0` (Fixed IP `192.168.50.30`) — or `Host`
- **Icon URL:** `https://play.example.com/icon-512.png`
- **WebUI:** `http://[IP]:8453`
- **Extra Parameters:** `--restart unless-stopped`
- **Console shell command:** `Shell` (`sh`) or `Bash`

### Volume Mapping

| Container Path | Host Path | Access Mode | Purpose |
|---|---|---|---|
| `/data` | `/mnt/user/appdata/within-reason` | Read/Write | Accounts, metrics, BAR cache, presets and the rolling match archive |

### Optional shared map cache

Enable **Admin → Infrastructure → Map cache → Preload all maps** to fetch the current official BAR live catalogue into the lobby’s existing asset cache. Leave it off for on-demand downloads. Independent game slots must mount the same cache at `/data/cache`. Each dedicated and headless process links the selected archive from `maps/` when preloading is enabled and the name matches. Unknown names retain the normal asset lookup. Packaged scenario maps keep their existing version checks. Players still need their own copies.

On 31 December 2026 the 229 live archives totalled 21.43 GB (19.96 GiB). Allow at least 26 GiB free for a fresh install, plus space for retained versions, game packages, logs and replays. The loader reserves 5 GiB and allows up to 512 MiB for a single download. The catalogue can grow. Stopping preloading keeps downloaded files. Existing files with mismatched digests are reported as failures and left untouched.

The switch persists as `.preload-live-maps` in the asset cache. On startup and daily, the lobby verifies files against the official index, downloading one missing archive at a time while idle. A running transfer can finish when play starts. Failures retry after 30 minutes. Progress is per scan. The [analysis worker](STRATEGY_LIBRARY.md) can request its assigned map from the same cache with its scoped credential.

Open `/admin/infrastructure/map-cache` to check disk usage, free space, catalogue progress and per-file failures. **Refresh catalogue** checks the latest official list. With preloading off it only verifies existing files and reports missing archives. With it on, the scan downloads missing maps. Use **Verify** to check a single file or **Re-download** to stage a replacement. A failed transfer leaves the existing file untouched. The administrator endpoint is `GET/POST /api/admin/infrastructure/map-cache`. [CLI commands and permissions](AGENT_ACCESS.md#map-cache) use the same cache.

**Preview unused versions** lists previously verified files absent from the current catalogue. **Preview full cleanup** includes current verified files too and requires preloading off. Both require an idle server, a catalogue fetched within 24 hours and confirmation of the exact list within five minutes. Refresh first if no current inventory is available. Changed files, unknown local archives and bundled campaign maps are excluded. Old versions may be needed for replaying older games. Review the list before deletion. The verification index lives alongside the switch in `.verified-live-maps.json`.

### Environment Variables

| Variable | Value | Notes |
|---|---|---|
| `PORT` | `8453` | HTTP/WebSocket listen port (Host mode) |
| `BAR_HOST_PORT` | `8452` | First UDP port for `spring-dedicated` (multi-lobby pool allocates consecutive ports starting here) |
| `WITHIN_REASON_SHOW_LIGHTWEIGHT_LAUNCHER` | `false` | Set to `true` to show the separate launcher downloads and setup guide in browsers. Desktop handles invite links and browser lobbies by default. |
| `BAR_HOST_IP` | `game.example.com` | Public hostname sent to players' BAR launchers for UDP connect |
| `TRUST_PROXY` | `1` | Trust Nginx `X-Forwarded-For` / `X-Forwarded-Proto` for rate limiting & `Secure` cookies |
| `WITHIN_REASON_HOST_SECRET` | `<strong-random-passphrase>` | Private cookie signing key. Rotate the old shared password before upgrading. |
| `WITHIN_REASON_ADMIN_TOKEN` | `<admin-bearer-token>` | Required secret token securing both the `/admin` Web Portal (Live Lobbies & Match Archive) and the operator API (`node scripts/fetch-admin-report.mjs`) |
| `WITHIN_REASON_DIAGNOSTICS_TOKEN` | Disabled by default | Separate random secret for 30-day read-only summaries. Use at least 32 characters and enable Password Mask. |
| `WITHIN_REASON_DIAGNOSTICS_DETAIL_TOKEN` | Disabled by default | Independent secret for trusted internal match investigations. Keep it out of external tools. |
| `WITHIN_REASON_ARCHIVE_MAX_GB` | `10` | Rolling budget (in GiB) for the match archive stored at `/data/match-archive` inside `/data` (evicts oldest eligible unpinned matches first) |
| `WITHIN_REASON_MAX_GAME_SERVERS` | `1` *(example: `5`)* | Default game pool size and independent worker ceiling. Defaults to `1` (`8452/UDP`). Example: `5` uses UDP `8452–8456` (router forwarding `8452–8460` leaves headroom) |
| `WITHIN_REASON_LOBBY_IDLE_TIMEOUT_MINUTES` | `15` | Minutes before empty, inactive waiting lobbies automatically close |
| `WITHIN_REASON_HOST_DISCONNECT_GRACE_SECONDS` | `60` | Seconds before host privileges migrate to a connected player with Can host after an unexpected disconnect |

The empty-lobby timer is separate from the inactivity warning for occupied lobbies. Occupied lobbies outside gameplay warn after 25 idle minutes and close after 30.

### Player accounts and email sign-in

Plan the upgrade between matches. The server requires email and admin configuration at startup and disables guest play and shared-password hosting. Keep the existing admin token private for initial setup, recovery and automation. Use HTTPS and forward the original Host and protocol from the trusted proxy.

In **Docker → Within Reason → Edit**, add each setting as a **Variable** using the exact key below. Set `WITHIN_REASON_EMAIL_FROM` to a bare address authorized for sending, such as `signup@auth.example.com`. Choose one provider for both sign-in and account deletion codes.

**Resend (default)** — Verify a dedicated sending subdomain in Resend, publish its sending records and leave tracking disabled. Set `RESEND_API_KEY` to a sending-only key scoped to the subdomain. Leave `WITHIN_REASON_EMAIL_PROVIDER` unset or set it to `resend`.

**SMTP** — Set the following variables. You can remove `RESEND_API_KEY` when switching to SMTP.

| Key | Example | What to enter |
|---|---|---|
| `WITHIN_REASON_EMAIL_PROVIDER` | `smtp` | Selects your relay |
| `SMTP_HOST` | `smtp.example.com` | DNS name matching the relay certificate |
| `SMTP_PORT` | `587` | Use 465 for implicit TLS or 587 for STARTTLS. All ports except 465 require STARTTLS. |
| `SMTP_USER` | `signup@auth.example.com` | Relay login, which may differ from the sender |
| `SMTP_PASSWORD` | *(private)* | Relay password or app password. Mask this variable in the template. |

Omit both login fields only if your relay restricts access by source address. Allow the source IP the relay actually sees, which can differ between br0 and Host networking. Allow outbound TCP from the container to the submission port. No inbound mail port or reverse proxy entry is needed. Follow the relay's sender verification and SPF/DKIM instructions. Keep credentials out of frontend settings, command arguments, screenshots and Git.

Click **Apply** to recreate the container. In its **Console**, run the check for your provider. Replace the SMTP test address with your own inbox.

```bash
# SMTP
WITHIN_REASON_EMAIL_TEST_TO=you@example.com node /app/server/dist/src/email/verify.js

# Resend
node /app/server/dist/src/email/verify.js
```

The check uses one message and issues no valid login code. Confirm the dummy message in your inbox for SMTP or the `delivered@resend.dev` event in Resend. Relay acceptance alone cannot confirm inbox delivery.

For SMTP failures, check container DNS and outbound connectivity, certificate hostname and port, then relay authentication and sender restrictions. For accepted messages, inspect the relay queue, bounces, quota and spam folder. When rotating credentials or changing providers, edit the template between matches, apply it and repeat the check and a real sign-in before retiring the previous credentials. To roll back, restore the previous variables and apply again. There is no automatic fallback. For Compose or Linux hosts, see [account email delivery](../README.md#account-email-delivery).

1. Start the server and verify your own address on the home page. Choose a name, then visit `/#admin` and enter the admin token. In Accounts, find your verified email or player ID. Select Admin and Can host as needed and save. Sign out of the portal and sign in again to check account access.
2. Grant permissions the same way for other players. All accounts start with both permissions off. Only Can host allows room creation or automatic host transfer. Admin grants the portal and permission management. Changing either takes effect on the server immediately. A room with no eligible host waits for one.

Keep `/data/accounts.sqlite` on persistent storage and include it in private backups. It contains emails, player IDs, permissions, session digests and recent delivery limits. Use `WITHIN_REASON_ACCOUNTS_DB` to override the path. A local server without a configured cache directory uses `.test-sandbox/accounts.sqlite`. Codes and registration proofs expire after ten minutes or a restart. Each code allows five attempts. Sessions last 30 days. Players can sign out on one device or everywhere from Account.

The server allows one code per minute and five per hour per address, 15 per hour per source IP, and 95 in a rolling day across the server. Failed delivery attempts count. Ensure the proxy supplies the client IP. Players sharing a network share its hourly limit.

### Archive and privacy changes on upgrade

Back up the persistent data before upgrading. The [90-day cleanup](MATCH_TELEMETRY_AND_DEBUGGING_GUIDE.md#diagnostic-and-feedback-retention) runs at startup and hourly, including on pinned matches. It removes expired logs, scripts and feedback even when no [privacy notice](PRIVACY_NOTICES.md) is published. [Account deletion](REPLAY_ACCOUNT_DELETION.md) can also hide linked recordings pending masking or manual review. Keep `/data/metrics.sqlite` alongside the accounts database in backups.

## 2. Router Port Forwarding

For gameplay, forward UDP to the container’s fixed IP on br0 or the Unraid LAN IP in Host mode. Use that same address as the HTTP upstream for a proxy on another machine.

- **Single server (`WITHIN_REASON_MAX_GAME_SERVERS=1`, default):**
  - **External Port:** `8452` (UDP)
  - **Internal IP:** `<service LAN IP>`
  - **Internal Port:** `8452` (UDP)
- **Multi-lobby (`WITHIN_REASON_MAX_GAME_SERVERS=5` example):**
  - Forward the contiguous UDP range **`8452–8456`** (1:1 external → internal `<service LAN IP>`).
  - Forwarding **`8452–8460`** (UDP) provides headroom for up to 9 concurrent servers without needing to edit router rules when tuning `WITHIN_REASON_MAX_GAME_SERVERS`.

Do **not** port-forward TCP `8453` directly; expose the web UI exclusively through HTTPS on your Nginx reverse proxy.

## 3. Nginx Reverse Proxy Configuration (`play.example.com`)

Point `https://play.example.com` to `http://<service LAN IP>:8453` with WebSockets enabled and a 60 MB upload ceiling:

```nginx
server {
    listen 443 ssl http2;
    server_name play.example.com;

    # Your TLS certificate config here ...

    client_max_body_size 60m;

    location / {
        proxy_pass http://192.168.50.30:8453; # replace with the service LAN IP
        proxy_http_version 1.1;

        # WebSocket support (/ws)
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";

        # Forwarded client identity & HTTPS scheme (used by TRUST_PROXY=1)
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;

        proxy_read_timeout 3600s;
        proxy_send_timeout 3600s;
    }
}
```

If using **Nginx Proxy Manager**:
- **Scheme:** `http`, **Forward Hostname / IP:** `<service LAN IP>`, **Forward Port:** `8453`
- Enable **Websockets Support**, **Force SSL**, **HTTP/2 Support**
- Under **Advanced** → Custom Nginx Configuration, add:
  ```nginx
  client_max_body_size 60m;
  proxy_read_timeout 3600s;
  ```

## 4. Security Features Built In

- **Pre-Auth Gate:** Visitors can download the full Desktop installers under `/desktop/` before signing in. The lightweight launcher, uploads and online play stay behind the account gate. See [Desktop downloads](DESKTOP.md#website-downloads).
- **Pre-Upload Enforcement:** Unauthenticated multipart uploads to `POST /api/rooms` are rejected with `401` before `multer` parses or buffers any bytes.
- **Instance-Wide Brute-Force Rate Limiting:** Failed room passcodes or tokens are tracked across the entire instance (as well as per IP via `X-Forwarded-For`), with progressive instance-wide lockouts (`30s` → `2m` → `10m` → `30m`) and artificial failure delays.
- **Authenticated Launcher Downloads:** `/downloads/within-reason-launcher-{windows-amd64.exe,linux-amd64}` requires a signed-in player account.

## 5. First-Time Player Setup

1. A player with Can host signs in at `https://play.example.com`, creates a **Standard**, **MOBA (Rift)**, **Tower Defense**, or **Resume Replay** room, and shares the invite URL (`https://play.example.com/room/<roomId>`) + optional room passcode.
2. Friends open the invite URL, sign in, enter the room passcode if required (as a player or spectator), and follow the [Desktop or lightweight launcher setup](../README.md#-player-setup-windows--linux).
3. With a registered launcher, clicking **Launch BAR** automatically downloads any missing map or `.sdz` mutator into an isolated cache and opens their stock BAR client directly into the match over `game.example.com` (on the match's assigned UDP port, starting at `8452`).

### Connecting Desktop to your own server

Give players the public **HTTPS lobby address**, for example `https://play.example.com`. Include the HTTPS port if you use a nonstandard one. Leave out room paths, invite codes and the UDP game address. The Desktop download in the standard container uses the official build. Hosting that download on your domain does not change the server selected inside the app.

**Instructions to share with players**

1. Open **Desktop Home → Play**. From a lobby, press **Ctrl+Shift+H** to return home.
2. In **Multiplayer**, expand **Advanced · Change server**. Enter `https://play.example.com` using the address your host supplied, then choose **Connect to this server**. On older versions with the address field already visible, enter the same address and choose **Open lobby**.
3. Check the hostname and sign in on that server. Accounts and sessions are separate for each server. The operator sets its own privacy and retention policies.
4. Desktop reopens the last server it reached, even after you sign out. On Desktop Home, **Connect to selected server** returns to the hostname shown above it. If the server is unavailable, retry or play offline. To switch back in the official client, expand **Advanced** and choose **Use official server**.

**For hosts building their own client**

Set `DESKTOP_DEFAULT_ORIGIN` when [building Desktop](DESKTOP.md#build-settings) to offer **Use default server** on first launch. For example, run the following in Bash from the repository root on the target operating system.

```bash
cd desktop
npm ci
DESKTOP_DEFAULT_ORIGIN=https://play.example.com npm run package
```

Existing profiles keep their last successful selection. A build without a default address offers **Advanced · Choose a server**. Changing the lobby does not change the update feed. The official client can still contact its update service unless players disable automatic checks under **Settings → Desktop preferences**. Independent builds need their own [signed update channel](DESKTOP_UPDATES.md).

For [censored replay downloads](MATCH_TELEMETRY_AND_DEBUGGING_GUIDE.md#full-censored-campaign-replays), add the workstation’s separate `WITHIN_REASON_CAMPAIGN_REVIEW_KEY_SHA256` verifier to the container when idle. Remove it to disable the feature. Configure per-mode permissions in the match archive root as described in the linked guide. Only Last Toll is available without a policy file.

For restricted reporting, use a separate environment containing only the service URL and the diagnostics summary credential. Check with `npm run fetch:matches -- --summary --mode td`. A suppressed result means there are too few matches to report. Check any export for identifiability before sharing it. Granting access to the operator token, archives or raw logs defeats this separation.

## Live server settings

Open **Admin → Infrastructure → Game servers** to see current reservations, available slots, host load and memory. The panel refreshes every ten seconds. Host readings may include other containers. They do not trigger automatic scaling.

1. Provision a safe UDP range once. With `WITHIN_REASON_MAX_GAME_SERVERS=5` and base port 8452, publish and forward UDP 8452–8456. For different public and container ports or a sparse list, configure [Port management](PORT_MANAGEMENT.md). Provision extra independent workers on the host while idle.
2. Set **Concurrent games** between one and the number of forwarded pairs. With three reservations, lowering the limit to two leaves all three intact. The next start is allowed when only one remains. The public capacity count includes draining games. Servers start on demand.
3. Set **Idle lobby** (1–1440 minutes) and **Host reconnect** (1–3600 seconds). Existing timers finish on their original schedule. New timers use the saved values.
4. Select **Apply changes**. Values equal to the host default follow subsequent host changes. **Use host defaults** resets server settings when you apply and keeps saved port pairs. If someone else saved first, reload settings before editing again.

The single lobby stores overrides and the audit history in `infrastructure.sqlite` beside the match archive directory. Preserve it in backups. The panel shows the latest 20 changes with an account ID or shared admin access method. A smaller host ceiling caps an existing override until capacity is restored or settings are saved again.

**Default container updates still stop matches.** Wait until the server is idle. To separate the lobby and game processes, follow the [independent game worker setup](INDEPENDENT_GAMES.md) instead of the manual update procedure below. These controls change admission within the running lobby. They do not move matches between processes.

## 6. Updating the Container & Verifying Admin Telemetry


For containers managed manually, follow these steps.

1. After merging changes to `master`, wait for the **Build and push Docker image** step in [the Docker workflow](../.github/workflows/docker.yml) to publish `ghcr.io/mawoodmain/within-reason:latest` for the newest commit. If several pushes arrive together, queued jobs for older commits finish successfully with a skip notice in the run summary.
2. In Unraid WebGUI → **Docker**:
   - Click **Check for Updates**.
   - On the `within-reason` row, click **apply update** and wait for `"The command finished successfully!"`.
3. To add or rotate `WITHIN_REASON_ADMIN_TOKEN`, `WITHIN_REASON_ARCHIVE_MAX_GB`, or host defaults and port ceiling (`WITHIN_REASON_MAX_GAME_SERVERS`, `WITHIN_REASON_LOBBY_IDLE_TIMEOUT_MINUTES`, `WITHIN_REASON_HOST_DISCONNECT_GRACE_SECONDS`), click `within-reason` → **Edit**, update the variable, click **Apply**, and wait for recreation.
4. Open `https://play.example.com/#admin` to monitor **Live Lobbies** (server pool capacity, system CPU/RAM/RSS/replay buffer, waiting & active rooms, and emergency **Stop Match** / **Close Lobby** controls) as well as archived match telemetry, or verify the live Admin API from your workstation (after setting `WITHIN_REASON_URL` and `WITHIN_REASON_ADMIN_TOKEN` in your shell env or git-ignored `.env.local`):
   ```bash
   node scripts/fetch-admin-report.mjs --storage
   node scripts/fetch-admin-report.mjs --list --limit 10
   ```
   See [`docs/MATCH_TELEMETRY_AND_DEBUGGING_GUIDE.md`](MATCH_TELEMETRY_AND_DEBUGGING_GUIDE.md) for full telemetry inspection and error triage commands.

## Lobby database performance

Open **Infrastructure → Game servers** or run `wr status --json` with health.read.
The performance object reports p50, p95, p99 and maximum elapsed milliseconds over
the latest 512 completed API requests and 512 event-loop samples (100 ms timer
drift). API timing starts after request parsing and excludes network transit and
WebSocket traffic. Game writer queue depth is live. Busy retries, exhausted waits
and failed operations count since lobby startup. A timeout also counts as a
failure. These counters cover the game writer only. No player or request details
are recorded. Investigate sustained API p95 above 100 ms, queue growth or failures.

### Storage and migration

Use a private local SSD pool directory excluded from mover for the lobby /data
root. Mount the existing array cache, match-archive, replay-ipc, monitor,
monitor-feed and monitor-feed-mail directories back at their original subpaths.
Keep the monitor's separate data mount and the replay service mounts consistent.
Mount the exact same SSD game-service directory at /data/game-service for every
slot, including stopped slots. Never give workers the lobby root. Keep bulk
media and maps on the array. Preserve ownership and use 0700 for control.
SQLite WAL requires local filesystem locking across all processes.

1. Disable competing updaters and check that the controller is stable. Wait for
   games to finish. Stop the release controller and acquire the maintenance
   lock, then verify zero reservations and no connected players. Stop the lobby
   and all worker slots. Do not copy running databases or remove WAL files.
2. Preserve the private stack and release journal together. Make a restricted
   cold backup of the data root excluding the bulk and IPC mounts above. Include
   all database sidecars and operations snapshots. Verify file contents and run
   SQLite integrity_check on each copied database before promotion.
3. Update the private stack.json bind mounts, preserving image digests and
   other settings. Check Compose configuration and recreate all slots and the
   lobby from this stack. Check mounts, account access, capacity and worker
   builds, then restart the controller. Keep a separate scheduled backup of
   the SSD data. The Infrastructure settings snapshots alone cannot restore it.
4. Before reopening admission, revert failed migrations by stopping all new
   consumers and restoring the previous stack and cold data together. After
   writes resume, move fresh consistent data back during another drain to avoid
   losing newer state. Never let two control directories run concurrently.

### Persistence boundaries

Game, account, strategy, history and infrastructure SQLite stores use WAL with
FULL durability. Metrics retain NORMAL. Worker heartbeats run every five seconds
with a 15-second freshness check. Only the per-port lock establishes ownership.
Game progress keeps its two-second sampling interval. The lobby reads changed
revisions and routes launches, commands, completions and room saves through
a typed worker queue. Only acquisition of the write transaction is retried.
Commands can pass pending saves. Room state broadcasts and session membership
changes mark rooms for a batch after 35 ms. Abrupt loss can discard uncommitted
changes. Orderly shutdown and rolling handoff flush checkpoints before release.
Keep UI acknowledgement separate from persistence and use attempt IDs for
future storage adapters. SQLite reads, admission fences, final handoff and
other stores still have synchronous paths.

To compare deployments, sample both auth status endpoints concurrently over
loopback 64 times, pausing 550 ms between pairs. Discard the first pair. Use
a new scratch database on the target volume for 12 single-row autocommits per
journal and sync mode. Record concurrent game load and distinguish synthetic
writes from player response times.

## Scheduled database backups

See [Database backups and recovery](BACKUPS.md) for the separate array vault, deployment overlay and offline restore procedure.
