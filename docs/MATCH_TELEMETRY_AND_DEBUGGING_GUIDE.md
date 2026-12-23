# Within Reason — Match Telemetry, Error Review & Debugging Guide (For Agents)

Use this guide whenever investigating a live match bug, player report, Lua/COB error, pregame stall, or balance issue on a deployed `within-reason` server (or local dev instance).

---

## 1. Quick Start: Collecting Data via `npm run fetch:matches`

Every match played on `within-reason` is automatically archived under `/data/match-archive/<matchId>/` (10 GiB rolling FIFO retention with pin protection) and exposed through the Bearer-authenticated Machine API (`/api/admin/*`) and CLI helper [`scripts/fetch-match-report.mjs`](../scripts/fetch-match-report.mjs).

### Diagnostic and feedback retention

The server sweeps on startup and hourly, including after downtime. On the first sweep at least 90 days after the server-recorded match start, it removes the archived dedicated log, sanitised setup script, reports with client errors and follow-up notes, and all interview revisions. It clears corresponding counts, ratings, desync and outcome details in metadata and clears expired report summaries in open rooms. Report and interview events in the metrics database expire on this schedule or 90 days after the event itself, whichever occurs first. This also covers events for evicted archives.

**Before upgrading**, expect this cleanup on existing data even when no privacy notice is published. A pin protects the recording from size eviction only. The sweep also processes interrupted matches. It preserves replay binaries, gameplay telemetry, participants, results, match history and manually curated administrator tags and notes. Normal storage limits and account deletion handling still apply. Avoid copying feedback into notes, tags or gameplay telemetry. Chat or report messages embedded in a replay follow the replay policy.

Monitor server warnings for incomplete cleanup and failed metrics transactions. The next sweep retries failed cleanup. Check filesystem permissions, storage and database health. Inspect damaged or unindexed match directories separately and rebuild the archive index after repairing metadata. This is logical deletion from managed storage. Set independent retention for reverse proxy, host, container and mail logs, crash leftovers, player devices, diagnostic exports, external services and backups.

### Loading Credentials Safely (Important for Non-Interactive Agent Shells!)

`scripts/fetch-match-report.mjs` reads `WITHIN_REASON_URL` (default `http://localhost:8453`) and `WITHIN_REASON_ADMIN_TOKEN` from:
1. `process.env` (highest priority)
2. `.env.local` in the current working directory (git-ignored)

**Gotcha for coding agents:** Non-interactive `bash -c` tool shells often do **not** source `~/.bashrc`. If the user stored `export WITHIN_REASON_URL=...` and `export WITHIN_REASON_ADMIN_TOKEN=...` in `~/.bashrc` (or `~/.profile`), load them inside the command **without ever printing the token**:

```bash
bash -c '
set -e
eval "$(grep -E "^[[:space:]]*export[[:space:]]+WITHIN_REASON_(ADMIN_TOKEN|URL)=" ~/.bashrc 2>/dev/null || true)"
node scripts/fetch-match-report.mjs --list --limit 10
'
```

> **Security Rule:** NEVER `echo`, print, log, or paste `WITHIN_REASON_ADMIN_TOKEN` into chat, commit messages, or tool output. To verify it is present, only check `[ -n "$WITHIN_REASON_ADMIN_TOKEN" ] && echo SET`.

### Common Investigation Commands

```bash
# 1. Check archive storage usage and pinned-match warnings
npm run fetch:matches -- --storage

# 2. List recent matches (filter by mode, reports, client errors, map, or date)
npm run fetch:matches -- --list --limit 20
npm run fetch:matches -- --list --mode td --has-reports --limit 10
npm run fetch:matches -- --list --has-errors --limit 10
npm run fetch:matches -- --list --mode moba --since 2026-12-01T00:00:00Z --json

# 3. Inspect a specific match (metadata, bug reports + client console errors, telemetry, interviews)
npm run fetch:matches -- --inspect <matchId>
npm run fetch:matches -- --inspect <matchId> --json

# 4. Pull multi-match balance analytics rollup (TD waves, top leaked creeps, tower damage share, ratings)
npm run fetch:matches -- --summary --mode td --days 14
npm run fetch:matches -- --summary --mode moba --days 14 --json

# 5. Download full diagnostic bundle (.zip) or just the .sdfz replay into .test-sandbox/
npm run fetch:matches -- --download <matchId> --out .test-sandbox/diag
npm run fetch:matches -- --download <matchId> --replay-only --out .test-sandbox/diag
```

If `--storage` or `--list` returns **`503 Admin API not configured`**, the server is failing closed because `WITHIN_REASON_ADMIN_TOKEN` is not yet configured in the server's environment variables (see [`docs/UNRAID_DEPLOY.md`](UNRAID_DEPLOY.md)).

---

## 2. Direct Machine API Reference (`/api/admin/*`)

All endpoints accept `Authorization: Bearer <WITHIN_REASON_ADMIN_TOKEN>` with zero cookies or CSRF tokens (implemented in [`server/src/archive/adminRoutes.ts`](../server/src/archive/adminRoutes.ts)):

| Method & Path | Purpose |
| :--- | :--- |
| `GET /api/admin/auth/status` | Auth/config status (`503` if `WITHIN_REASON_ADMIN_TOKEN` unset) |
| `GET /api/admin/storage` | Disk usage vs. budget, match count, pinned count, `pinnedWarning` (>80% pinned) |
| `GET /api/admin/matches` | Filterable match list (`mode`, `hasReports=1`, `hasErrors=1`, `pinned=1`, `map`, `since`, `limit`, `offset`) |
| `GET /api/admin/matches/:matchId` | Full JSON: `meta`, `reports[]`, `telemetry`, `interviews[]`, per-file byte sizes |
| `GET /api/admin/matches/:matchId/replay` | Raw `match.sdfz` (`application/octet-stream`) |
| `GET /api/admin/matches/:matchId/log` | `dedicated-infolog.txt` (tail-capped at 2 MiB) |
| `GET /api/admin/matches/:matchId/script` | `script-sanitized.txt` (passwords redacted as `[REDACTED]`) |
| `GET /api/admin/matches/:matchId/bundle.zip` | One-shot `.zip` containing all archived files for the match |
| `PATCH /api/admin/matches/:matchId` | Update `{ pinned?, adminNotes?, tags? }` (pins protect against 10 GiB FIFO eviction) |
| `DELETE /api/admin/matches/:matchId` | Permanently delete an archived match |
| `GET /api/admin/analytics/summary` | Aggregate balance rollup (`?mode=td\|moba\|standard&days=14`) |

Browser users can inspect the same data visually at `<WITHIN_REASON_URL>/admin` (or `#admin`).

---

## 3. What's Inside a Match Bundle & How to Triage Errors

Downloading `--download <matchId> --out .test-sandbox/diag` yields `<matchId>-bundle.zip` containing:

| File | What to look for |
| :--- | :--- |
| `meta.json` | `gameMode`, `mapName`, `durationSec`, `outcome` (`completed`/`stopped`/`error`, `waveReached`, `livesRemaining`), `players` (no passwords/IPs), `modOptions`, `reportCount`, `clientErrorCount`, `interviewCount`, `gitSha`, `mutatorSha256`. |
| `reports.jsonl` | Crash-resilient newline-delimited JSON of every in-game `!bug`/`!balance`/`!ui`/`!lag` chat report AND every `F9` / 1-click `gui_wr_bug_report.lua` UI report. Each UI report includes `gameFrame`, `clock`, `note`, `postGameNote`, `camera`, `cursorWorld`, up to 5 `selectedUnits`, `modeState` (`td_state`, `td_wave`, `td_lives`, `metal`, etc.), and **`context.recentErrors`** (top 8 deduplicated client console errors matching `Error`, `COBThread`, `stack traceback`, `attempt to`, `Failed to load`, `Could not load`, `Invalid model`, `LUA_ERR`). |
| `telemetry.json` | Structured balance snapshot emitted by `zzz_wr_telemetry.lua` / TD / MOBA gadgets: TD per-wave `waves[]` (`totalHp`, `count`, `livesBefore`/`livesAfter`, `leakedByDef`, `durationSec`, `metalTotal`), `towers` (`built`, `sold`, `maxRank`, `totalKills`, `totalDamage`, `totalMetalInvested`), `abilities` (`empCasts`, `junoCasts`); MOBA `blueKills`/`redKills`, `turretFallTimes[]`, `champions[]`. |
| `interviews.jsonl` | Post-game player feedback (`funRating` 1–5, `difficulty`, `weakPicks`, `strongPicks`, `unfairWave`, `tags`, `reportAnnotations`, `freeText`). |
| `dedicated-infolog.txt` | `spring-dedicated` server log (connections, checksums, autohost events, disconnects, crashes). |
| `script-sanitized.txt` | Exact Recoil `script.txt` used to launch the match (`Password=` / `HostPassword=` redacted). Check `StartPosType`, `[player*]`, `[team*]`, `[ai*]`, and `[modoptions]`. |
| `match.sdfz` | Gzip-compressed Recoil demo file containing the full `script.txt` and every network packet (`STARTPLAYING`, `CHAT`, `LUAMSG`, `STARTPOS`, etc.). |

For wave-normalized rates, divide total damage by `towerWaves` (sum of each tower’s fraction of each wave in play) or `metalWaves` (the same fractions weighted by invested metal, including upgrades from purchase onward). Prep does not count. Idle towers still count. Summary rates pool damage and denominators only from matches with timing data.

Damage share measures contribution. It depends on build timing, target availability and wave progression. Versus tower totals pool all lanes. Avoid inferring individual performance or cost efficiency from these totals or the legacy API ratio `damagePerMetal`.

### Error Triage Checklist

1. **Client-side Lua / COB / Widget errors:**
   - The error filter includes server-detected desyncs even when no client filed a report. Check `meta.serverDesync.firstFrame` for the first mismatch. An empty object means the engine reported a desync without a frame. Older archives may need manual inspection of the dedicated log. Treat old logs as sensitive because they may contain spectator passwords or encoded setup data.
   - Start with `--list --has-errors` → `--inspect <matchId>` and read `context.recentErrors` on each report.
   - Note that BAR's stock startup emits benign `Failed to load: tf_*.lua (no GetInfo() call)` lines; prioritize `Error in ...`, `COBThread`, `stack traceback`, `attempt to`, `Invalid model`, and `Removed widget:` lines.
2. **Pregame stalls / match not starting / sync issues:**
   - Download `bundle.zip`, inspect `script-sanitized.txt` (`StartPosType`, `NumPlayers`, `TeamLeader`, `[ai*]`) and `dedicated-infolog.txt`.
   - Check `meta.durationSec === 0` or reports stuck at `gameFrame: 0` / `00:00`: gunzip `match.sdfz` to verify whether `NETMSG_STARTPLAYING` (opcode `4`) ever fired and inspect `NETMSG_LUAMSG` (opcode `50`) / `NETMSG_CHAT` (opcode `7`) packets.
3. **Balance & pacing issues (TD / MOBA / Custom Units):**
   - Run `--summary --mode td --days 14` to check `avgWaveReached`, `victoryRate`, `topLeakedCreeps`, and `towerStats` (damage share across all lanes and matches), then inspect individual high-wave or annotated matches (`--inspect <matchId>`).
4. **Local client logs (when debugging a playtest on the same machine):**
   - Check `~/.within-reason/launcher.log` (read-only) to find the exact launch timestamp, server URL, room ID, mutator `.sdz`, and `isolatedDir=/tmp/within-reason-launch-<id>`.
   - Inspect `/tmp/within-reason-launch-<id>/infolog.txt` and `/tmp/within-reason-launch-<id>/demos/*.sdfz` (strictly read-only — never modify `/tmp/within-reason-launch-*` or local BAR data directories).

---

## 4. Reproducing & Verifying Fixes Safely

Always follow the Standing Safety Rules in [`AGENTS.md`](../AGENTS.md):
- **NEVER** modify `~/.var/app/info.beyondallreason.bar/data` or any user BAR installation.
- Put any downloaded bundles, `.sdfz` inspections, or temporary headless engine repros inside `.test-sandbox/` and remove temporary directories in `finally`.
- **Git worktree note:** If running live Recoil tests from a git worktree where `engine-patch/build/spring-dedicated` is built in the main checkout, pass `BAR_DEDICATED_BIN=/path/to/main-repo/engine-patch/build/spring-dedicated` (or rely on the stock Recoil `spring-dedicated` in engineDir for custom-mode tests).

```bash
# Fast static + unit verification
npm run build && npm run typecheck && npm run validate:units && npm test

# Isolated live Recoil verifiers (inside .test-sandbox/)
# MOBA 5v5, two headless clients through frame 18000. Set BAR_DEDICATED_BIN
# if the dedicated server is outside engine-patch/build.
WR_MOBA_SYNC_TEST=1 npm test -- server/tests/mobaE2e.test.ts
npm run verify:td           # TD mechanics, clean-mode 330-widget audit, endless balance, bug widget & telemetry
npm run verify:telemetry    # Live spring-dedicated + spring-headless E2E: !bug + WR_REPORT + WR_TELEMETRY -> bundle.zip
npm run verify:tier-start   # Tier Start + BARb verification
```

---

## 5. Updating a Production Unraid Deployment

After a fix PR merges to `master`:
1. Confirm the GitHub Actions workflow **`Build and Push Docker Image to GHCR`** succeeded for the latest `master` commit (`ghcr.io/mawoodmain/within-reason:latest`).
2. Update the `within-reason` container on the Unraid Docker page (**Docker → Check for Updates → apply update**). See [`docs/UNRAID_DEPLOY.md`](UNRAID_DEPLOY.md) §6 for full steps.
3. Verify the live instance responds cleanly via `npm run fetch:matches -- --storage`.

## Durable user metrics

The server uses built-in SQLite on Node 26 (local Node 22.22+ also works).
The default Docker database is `/data/metrics.sqlite`. To relocate it, set
`WITHIN_REASON_METRICS_DB_PATH` to a persistent, writable file path outside
the replay archive. Keep the database private. Use a SQLite-aware backup or
stop the server before copying the database and its WAL files.

At startup the server imports missing completed and stopped matches, launch
errors, reports and interviews from the archive. Older rosters cannot prove
who joined, so imported matches count rostered players. New records use
autohost joins and exclude no-shows. Deleting a replay or archive entry
does not delete these records. Names are unverified and can be reused.
Spaces and underscores resolve to the same player. The server retains a
database-specific HMAC of the browser session ID for future reconciliation.

Use **Players** and **TD Leaderboard** in the authenticated admin portal or
run the CLI with the credentials described above.

```bash
npm run fetch:matches -- --players --mode standard --days 30 --sort playtime
npm run fetch:matches -- --player "Cool Player" --limit 10 --json
npm run fetch:matches -- --td-leaderboard --pack-version td-v1 --difficulty hard
npm run fetch:matches -- --td-leaderboard --include-modified --min-humans 2
```

The admin API exposes GET requests under `/api/admin/metrics/` for
`overview`, `players`, `players/:playerKey` and `leaderboards/td`. Use
`limit` (1–200) and `offset` to page through records. TD rankings include
stopped endless runs with positive wave progress. Modified rules and Versus
are hidden by default. The portal selects the most recently played known
pack version. The CLI includes all versions unless given `--pack-version`.
