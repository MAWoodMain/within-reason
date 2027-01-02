# ⌨️ Within Reason CLI & MCP Reference (`wr`)

The `wr` command-line tool (`scripts/wr.mjs`) provides account-linked access to lobbies, server health, independent diagnostics, backups, map cache, notifications, live Tower Defense director controls, development feedback, automation approvals and a local stdio Model Context Protocol (MCP) server.

Every installation belongs to the player account that approved it at `/cli`. Effective permissions are the intersection of the account's current roles (**Signed in**, **Can host**, **Admin**), the scopes approved during pairing and any narrower restrictions set in **Admin → Agents**. See [Account-linked agents](AGENT_ACCESS.md) for the security model, multi-agent onboarding runbook and HTTP API details.

---

## Installation

`wr` requires **Node.js 22 or later** and has zero third-party dependencies.

### Linux / macOS

```sh
install -Dm755 scripts/wr.mjs ~/.local/bin/wr
mkdir -p -m 700 ~/.config/within-reason/cli
printf 'https://play.example.com\n' > ~/.config/within-reason/cli/server
```

Make sure `~/.local/bin` is on your `PATH`, or invoke the script directly with `node scripts/wr.mjs ...`.

### Windows (PowerShell)

Run directly with `node scripts\wr.mjs` and pass `--server https://play.example.com` on first login, or save the origin to `%USERPROFILE%\.config\within-reason\cli\server` (or under `%XDG_CONFIG_HOME%\within-reason\cli\server`).

---

## Configuration, Storage & Multi-Agent Isolation

`wr` resolves its configuration directory from `XDG_CONFIG_HOME`:

```text
${XDG_CONFIG_HOME:-$HOME/.config}/within-reason/cli/
├── server        # Optional default HTTPS origin (e.g. https://play.example.com)
└── session.json  # Saved site origin and bearer credential (must be mode 0600 on POSIX)
```

- **Private session enforcement:** On Linux and macOS, `wr` refuses to run if `session.json` is readable or writable by group or others (anything other than `0600`). Never paste, commit or share `session.json`.
- **Origin safety:** Only `https://` origins (or `http://localhost`, `http://127.0.0.1`, `http://[::1]` for local development) without credentials, paths or queries are accepted. An existing session is never sent to a server passed on the command line.
- **Multiple accounts on one machine:** Set a separate `XDG_CONFIG_HOME` per account or agent so each installation stores its own `server` and `session.json` without overwriting another user's or agent's session:

```sh
mkdir -p -m 700 ~/.config/within-reason/my-agent/within-reason/cli
printf 'https://play.example.com\n' > ~/.config/within-reason/my-agent/within-reason/cli/server
XDG_CONFIG_HOME="$HOME/.config/within-reason/my-agent" wr auth login --name MyAgent --no-browser
XDG_CONFIG_HOME="$HOME/.config/within-reason/my-agent" wr auth status --json
```

See [Dedicated agent accounts and MCP setup](AGENT_ACCESS.md#dedicated-agent-accounts-and-mcp) for the full onboarding sequence.

---

## Global Flags, Output & Error Handling

| Flag | Behavior |
| --- | --- |
| `--help` | Prints the built-in command summary and exits `0`. |
| `--json` | Prints compact single-line JSON to `stdout` (and `{"error":"..."}` to `stderr` on failure). Without `--json`, responses are pretty-printed JSON. |

- Login instructions and pairing codes always go to `stderr` so `stdout` stays machine-parseable.
- All errors exit with code `1`.
- **Optimistic concurrency (`--revision N`):** Most mutating commands require the current integer `revision` returned by the matching read command (`wr status`, `wr releases`, `wr monitor`, `wr automation status`, `wr notifications status`, `wr backups status`, `wr feedback status`/`show`, `wr director list`). On HTTP `409`, re-read the live state and review what changed before retrying.

### Common HTTP Errors

| HTTP Status | CLI Message | Typical Cause & Next Step |
| --- | --- | --- |
| `400` | `Invalid arguments.` | Check flag values, integer IDs, or exact 40-char commit SHA. |
| `401` | `Session expired or revoked. Run wr auth login.` | Pairing expired (1/7/30 days) or was revoked in `/cli` or `/admin/agents`. |
| `403` | `Permission denied. Check the approving account and CLI grants.` | Account lacks the required role, or this installation was not approved for that scope. |
| `404` | `Command unavailable on this server.` | Feature/service is not enabled on the target deployment, or the ID does not exist. |
| `409` | `State changed. Check the current revision.` | Revision is stale or state changed concurrently. Re-read and review before retrying. |
| `410` | `Pairing expired. Run wr auth login again.` | The 10-minute pairing code expired or was already consumed. |
| `428` | `Review account notices in your browser.` | The owning account has an unacknowledged [privacy notice](PRIVACY_NOTICES.md). Sign in on the site and accept it. |
| `429` | `Rate limited. Try again later.` | Wait briefly before retrying. |
| `503` | `Service unavailable. Try again later.` | Backing service (lobby, monitor, recovery worker or worker pool) is unavailable. |

---

## Command Reference

### Authentication

| Command | Scope / Role | Description |
| --- | --- | --- |
| `wr auth login [--server URL] [--name NAME] [--no-browser]` | Account at `/cli` | Starts device pairing, prints a 10-minute `XXXX-XXXX` code to `stderr`, opens `/cli` unless `--no-browser` is passed, polls every 5 s, and writes `session.json` (`0600`). Fails if already logged in (`wr auth logout` first). |
| `wr auth status` | Any paired session | Shows the agent ID, owning account ID, installation name, creation/expiry timestamps, roles (`admin`, `can_host`), approved ceiling and active scopes. |
| `wr auth logout` | Any paired session | Revokes this installation on the server and deletes local `session.json`. |

`--name` accepts 1–48 characters matching `[a-zA-Z0-9][a-zA-Z0-9 ._()-]*` (defaults to `CLI <hostname>`).

---

### Lobbies & Presets

| Command | Required Scope | Description |
| --- | --- | --- |
| `wr rooms` | `rooms.read` | Returns current server slot availability (`available`, `inUse`) and active room summaries (`gameMode`, `status`, `humanPlayerCount`). |
| `wr presets` | `presets.read` | Lists saved server presets (`id`, `name`, `builtIn`). |
| `wr presets create FILE.json` | `presets.create` *(Can host)* | Creates a new shared preset from a local JSON file containing at least `name` and `modOptions`. |

---

### Server Health, Capacity, Releases & Match Summaries

| Command | Required Scope | Description |
| --- | --- | --- |
| `wr status` | `health.read` | Returns lobby health, worker pool status, reservations, scaling policy, revision and lobby performance counters (`performance.apiMs`, `performance.eventLoopDelayMs`, `performance.gameWrites`). |
| `wr workers` | `health.read` | Shortcut returning only the `workers` array from `wr status`. |
| `wr history` | `history.read` | Returns resource history and lobby alerts. |
| `wr releases` | `events.read` | Returns release revision, current build, rollback target, candidate builds and recent deployment events. |
| `wr matches MODE` | `matches.summary` | Returns aggregate anonymous match summary for a game mode (`td`, `rtd`, `moba`, `standard`, `scav`, `glasswake`, `lasttoll`, `armsrace`, `siege`, etc.). |
| `wr scale SPARE --revision N` | `workers.scale` | Updates the desired spare worker count (`0`..configured maximum) using the revision from `wr status`. Requires automatic scaling to be enabled. |
| `wr deploy SHA --revision N [--note TEXT]` | `releases.deploy` | Queues a deployment proposal for the exact 40-character commit `SHA` using the revision from `wr releases`. Requires independent approval by a second admin account. |
| `wr rollback SHA --revision N [--note TEXT]` | `releases.rollback` | Queues a rollback proposal for the exact 40-character `SHA` (and pauses automatic updates) using the revision from `wr releases`. Requires independent approval by a second admin account. |

`--note` accepts 1–500 plain-text characters describing what changes, why and expected player impact (see [Approval notes](AUTOMATION.md#approval-notes)).

---

### Independent Monitor, Logs & Incidents

These commands talk to the independent monitor (`/api/v1/monitor/*`), which remains readable during lobby outages using a short-lived hashed credential projection. Writes require live lobby authentication and `monitor.manage`. See [Independent diagnostics](MONITOR.md).

| Command | Required Scope | Description |
| --- | --- | --- |
| `wr monitor` | `health.read`, `history.read` | Returns independent host trends, service probe states, policy thresholds and `revision`. |
| `wr monitor set --revision N [--cpu N] [--memory N] [--disk N] [--days N] [--delay SECONDS]` | `monitor.manage` *(live)* | Updates one or more monitor thresholds (`1–100` %), retention (`days`) or incident open delay (`0–300` s). |
| `wr logs [--service ROLE] [--level LEVEL] [--search TEXT] [--before ID]` | `events.read` | Lists up to 100 sanitised service events. Pass the last event ID to `--before` to paginate older events. |
| `wr incidents` | `events.read` | Lists recent open and closed incidents. |
| `wr incidents ID [--before EVENT]` | `events.read` | Shows the timeline for incident `ID`. Use `--before` to paginate timeline events. |
| `wr incidents ack ID` | `monitor.manage` *(live)* | Acknowledges open incident `ID` (stops escalation; incident remains open until recovery). |

---

### Diagnostics, Automation, Approvals & Remediation

See [Agent operations and recovery](AUTOMATION.md) for rule defaults, emergency stop semantics and two-account approval rules.

| Command | Required Scope | Description |
| --- | --- | --- |
| `wr diagnose` | `health.read`, `history.read`, `events.read` | Diagnoses current capacity, recent incidents and release regressions. |
| `wr diagnose incident ID` | `health.read`, `history.read`, `events.read` | Diagnoses a specific incident ID and previews any eligible remediation plan. |
| `wr automation [status\|rules]` | `health.read`, `history.read`, `events.read` | Shows automation `revision`, emergency `stopped` state, rule toggles, offline status and pending proposal count. |
| `wr automation history` | `health.read`, `history.read`, `events.read` | Shows recent automation and controller action history. |
| `wr automation stop` | `automation.manage` | Emergency stop: blocks new controller actions, cancels pending proposals and pauses rollouts at safe boundaries. Works even during a lobby outage with a valid cached admin grant. |
| `wr automation resume --revision N` | `automation.manage` *(live)* | Resumes automation after an emergency stop using the current automation revision. |
| `wr automation rule KEY on\|off --revision N` | `automation.manage` *(live)* | Enables or disables an automation rule (e.g. `backup`, `services`, `mcp`, `rollback`) using the current automation revision. |
| `wr approvals` | `health.read`, `history.read`, `events.read` | Lists automation `revision` and pending/recent approval proposals (with requester notes). |
| `wr approvals approve ID --revision N` | `automation.approve` + operation scope *(live)* | Approves pending proposal `ID`. Must be run by a **different** administrator account from the requester within 15 minutes. |
| `wr approvals deny ID --revision N` | `automation.approve` *(live)* | Denies pending proposal `ID`. |
| `wr remediation plan ID` | `health.read`, `history.read`, `events.read` | Alias for diagnosing incident `ID` and inspecting its eligible remediation plan. |
| `wr remediation execute ID [--note TEXT]` | `automation.request` *(live)* | Diagnoses incident `ID` and submits its eligible `backup` or `lobby` proposal for independent approval. |
| `wr remediation request backup\|lobby [--note TEXT]` | `automation.request` *(live)* | Directly queues a settings `backup` or `lobby` restart proposal for independent approval. |
| `wr integrations` | `health.read`, `history.read`, `events.read` | Reports whether the MCP switch (`rules.mcp`) is enabled, transport metadata, revision and active scopes. |

---

### Operations Notifications & Health Reports

Subscriptions belong to the account that approved the CLI. See [Operations notifications](NOTIFICATIONS.md).

| Command | Required Scope | Description |
| --- | --- | --- |
| `wr notifications [status]` | `health.read`, `history.read`, `events.read` | Shows notification `revision`, global policy, mailer health, your current subscription mode, subscriber count and inbox cursor. |
| `wr notifications list [--after ID]` | `health.read`, `history.read`, `events.read` | Lists inbox events (newest 100 without `--after`, or up to 100 ascending events after cursor `ID`). |
| `wr notifications subscribe alerts\|reports\|all\|off --revision N` | `health.read`, `history.read`, `events.read`, `monitor.manage` *(live)* | Sets email delivery preference for the current account only. |
| `wr notifications test --revision N` | `health.read`, `history.read`, `events.read`, `monitor.manage` *(live)* | Queues a test email to the current account only (rate-limited to 1/minute; creates no incident). |
| `wr notifications set --revision N [options]` | `health.read`, `history.read`, `events.read`, `monitor.manage` *(live)* | Updates notification policy: `--schedule daily\|weekly\|off`, `--hour UK_HOUR`, `--escalate MINUTES`, and `--incidents\|--recovery\|--failures\|--approvals\|--releases on\|off`. |
| `wr reports [daily\|weekly]` | `health.read`, `history.read`, `events.read` | Previews a 24-hour (`daily`, default) or 7-day (`weekly`) health report without sending email. |

---

### Database Backups & Recovery

Backup commands queue work on the network-isolated recovery worker. Restore writes only to an isolated private directory and never touches live databases. See [Database backups and recovery](BACKUPS.md).

| Command | Required Scope | Description |
| --- | --- | --- |
| `wr backups [status]` | `events.read` | Shows backup worker status, `revision`, retention policy, recovery point count and newest point. |
| `wr backups list` | `events.read` | Lists all recovery points with epoch-millisecond IDs, verification status and manifest metadata. |
| `wr backups create` | `events.read`, `monitor.manage` *(live)* | Queues an on-demand online SQLite + config backup. Poll `wr backups status` for completion. |
| `wr backups verify ID` | `events.read`, `monitor.manage` *(live)* | Queues SHA-256 and SQLite integrity verification for recovery point `ID`. |
| `wr backups test ID` | `events.read`, `monitor.manage` *(live)* | Queues an isolated full restore drill for point `ID` and discards the temporary output. |
| `wr backups restore ID` | `events.read`, `monitor.manage` *(live)* | Stages a verified isolated copy of point `ID` in a private directory (retained 24 hours). |
| `wr backups policy --revision N --quarters N --hours N --days N --weeks N --months N` | `events.read`, `monitor.manage` *(live)* | Updates retention slot counts across all five intervals. |

---

### Shared Map Cache

Manages the shared map cache used by game workers and the replay worker. See [Map cache](AGENT_ACCESS.md#map-cache).

| Command | Required Scope | Description |
| --- | --- | --- |
| `wr map-cache [status]` | `health.read` | Shows shared map cache state, summary counts and any map verification failures. |
| `wr map-cache list` | `health.read` | Lists all tracked map archives with filenames, sizes and verification state. |
| `wr map-cache enable` / `disable` / `refresh` | `maps.manage` | Enables/disables the shared cache or starts a background inventory refresh. |
| `wr map-cache verify FILE` | `maps.manage` | Queues verification for an exact archive filename from `list` (`.sd7` or `.sdz`). |
| `wr map-cache download FILE` | `maps.manage` | Downloads (or replaces after validation) an exact archive filename. |
| `wr map-cache unused [--confirm TOKEN]` | `maps.manage` | Without `--confirm`, returns a preview plan and UUID token for retired map versions. Pass `--confirm TOKEN` after review to remove them. |
| `wr map-cache clear [--confirm TOKEN]` | `maps.manage` | After `wr map-cache disable`, previews removal of all verified copies; pass `--confirm TOKEN` to execute. |

---

### Live Tower Defense Director

Inspects and tunes opted-in co-op Tower Defense matches. See [Live co-op director](LIVE_DIRECTOR.md).

| Command | Required Scope | Description |
| --- | --- | --- |
| `wr director [list]` | `director.read` | Lists active opted-in games with wave pressure telemetry, allowed actions, `attempt` UUID, `wave` and `revision`. |
| `wr director watch` | `director.read` | Polls every 5 seconds and prints one JSON summary line per sample until interrupted. |
| `wr director ACTION ATTEMPT --wave N --revision N` | `director.manage` | Sends a director action for a reviewed `ATTEMPT` UUID, wave and revision. |

Allowed `ACTION` values: `pause`, `resume`, `manual`, `adaptive`, `easier` (−5%), `harder` (+5%), `ease10` (−10%), `raise10` (+10%), `voteeasy`, `votetough`.

---

### Development Feedback & GitHub Publication

Reviews private monitor-generated regression/recurrence issues and optionally publishes reviewed drafts via a local authenticated GitHub CLI (`gh`). See [Development feedback](DEVELOPMENT_FEEDBACK.md).

| Command | Required Scope | Description |
| --- | --- | --- |
| `wr feedback status` | `health.read`, `history.read`, `events.read` | Shows detector status, policy `revision`, thresholds and release comparison metadata. |
| `wr feedback [list] [--before ID]` | `health.read`, `history.read`, `events.read` | Lists up to 100 newest private issues (paginate with `--before ID`). |
| `wr feedback show ID` | `health.read`, `history.read`, `events.read` | Shows full evidence, issue `revision` and the sanitised public draft for issue `ID`. |
| `wr feedback set --revision N [--enabled on\|off] [--cpu N] [--memory N] [--failures N] [--repeat N]` | `health.read`, `history.read`, `events.read`, `monitor.manage` *(live)* | Updates regression detector toggle or thresholds using the policy revision from `status`. |
| `wr feedback open\|tracking\|resolved\|dismissed ID --revision N` | `health.read`, `history.read`, `events.read`, `monitor.manage` *(live)* | Updates local triage state using the individual issue `revision` from `show`. |
| `wr feedback publish ID --revision N --confirm-public` | `health.read`, `history.read`, `events.read`, `monitor.manage` *(live)* + local `gh` | Reserves the issue, creates a public GitHub issue via `gh issue create`, and links the returned issue number. Review `wr feedback show ID` first. |
| `wr feedback link ID NUMBER --revision N` | `health.read`, `history.read`, `events.read`, `monitor.manage` *(live)* | Links private issue `ID` to an existing GitHub issue `NUMBER`. |
| `wr feedback release ID --revision N` | `health.read`, `history.read`, `events.read`, `monitor.manage` *(live)* | Releases a stuck publication reservation after verifying on GitHub that no issue was created. |

---

## MCP Stdio Server (`wr mcp`)

`wr mcp` starts a local newline-delimited JSON-RPC 2.0 MCP server (`protocolVersion: "2025-06-18"`) over `stdin`/`stdout`. It spawns no shell commands, accepts no client-chosen URLs and checks live permissions plus the administrator MCP toggle on every call.

### Prerequisites

1. **Admin account with monitor read scopes:** `tools/list` queries `GET /api/v1/monitor/automation`, which requires an **Admin** account with `health.read`, `history.read` and `events.read` approved at pairing. A non-admin account (or an admin installation missing any of those three scopes) cannot list MCP tools.
2. **Privacy notice acknowledged:** Any pending [privacy notice](PRIVACY_NOTICES.md) blocks API calls with HTTP `428`.
3. **MCP toggle enabled:** Enable **MCP** under `/admin/integrations` (or via `wr automation rule mcp on --revision N`). Verify readiness with `wr integrations --json`.

### Client Configuration

For a single-account workstation:

```json
{
  "mcpServers": {
    "within-reason": {
      "command": "/home/user/.local/bin/wr",
      "args": ["mcp"]
    }
  }
}
```

For an isolated dedicated agent account (recommended when running multiple agents alongside a personal CLI):

```json
{
  "mcpServers": {
    "within-reason": {
      "command": "/home/user/.local/bin/wr",
      "args": ["mcp"],
      "env": {
        "XDG_CONFIG_HOME": "/home/user/.config/within-reason/my-agent"
      }
    }
  }
}
```

Use an absolute path to `wr` if your MCP host does not inherit `~/.local/bin` on `PATH`. Restart or reload the MCP client after upgrading `wr` or changing grants so updated tool schemas load.

### Exposed MCP Tools (27)

All tools require the baseline MCP prerequisites (`health.read`, `history.read`, `events.read` + `rules.mcp`). Tools with an additional scope are hidden from `tools/list` if the installation lacks that grant. During a lobby outage (`offline: true`), write tools are hidden except `stop_automation`, and lobby-only tools (`scale`, `director_games`, `director_change`) are omitted.

| Tool | Type | Additional Scope | Arguments | Description |
| --- | --- | --- | --- | --- |
| `health` | Read | *(baseline)* | — | Service health, worker capacity, reservations and lobby performance. |
| `monitor` | Read | *(baseline)* | — | Independent host resource trends and service probe states. |
| `backups` | Read | `events.read` | — | Private recovery point metadata, health and retention policy. |
| `backup_create` | Write | `monitor.manage` | `revision` | Queue an online backup. |
| `backup_verify` | Write | `monitor.manage` | `revision`, `id` | Queue hash and SQLite integrity verification for point `id`. |
| `backup_test` | Write | `monitor.manage` | `revision`, `id` | Queue a full isolated restore drill for point `id`. |
| `backup_restore` | Write | `monitor.manage` | `revision`, `id` | Stage an isolated private copy of point `id` (never modifies live data). |
| `backup_policy` | Write | `monitor.manage` | `revision`, `quarters`, `hours`, `days`, `weeks`, `months` | Update backup retention slot counts. |
| `development_feedback` | Read | *(baseline)* | — | List private regression/recurrence issues and release comparisons. |
| `development_issue` | Read | *(baseline)* | `id` | Inspect evidence and sanitised public draft for issue `id`. |
| `notifications` | Read | *(baseline)* | `after` | Read operations inbox events after cursor `after`. |
| `health_report` | Read | *(baseline)* | — | Preview the 24-hour daily service health report. |
| `diagnose` | Read | *(baseline)* | — | Diagnose capacity, recent incidents and release regressions. |
| `incidents` | Read | *(baseline)* | — | List recent incidents. |
| `timeline` | Read | *(baseline)* | `id` | Read the timeline for incident `id`. |
| `logs` | Read | *(baseline)* | — | Read sanitised service events. |
| `releases` | Read | *(baseline)* | — | Inspect current release, candidates and rollback target. |
| `automation` | Read | *(baseline)* | — | Read recovery rules, proposals and latest 50 history entries. |
| `plan` | Read | *(baseline)* | `id` | Diagnose incident `id` and preview an eligible remediation plan. |
| `request_maintenance` | Write | `automation.request` | `action` (`backup`\|`lobby`), `note` | Queue a settings backup or lobby restart for independent approval. |
| `request_deploy` | Write | `releases.deploy` | `sha`, `revision`, `note` | Queue deployment of exact 40-char `sha` for independent approval. |
| `request_rollback` | Write | `releases.rollback` | `sha`, `revision`, `note` | Queue rollback to exact 40-char `sha` for independent approval. |
| `acknowledge` | Write | `monitor.manage` | `id` | Acknowledge open incident `id`. |
| `director_games` | Read | `director.read` | — | Read opted-in co-op TD wave samples and allowed changes. |
| `director_change` | Write | `director.manage` | `attempt`, `wave`, `revision`, `action` | Request one listed TD director action. |
| `scale` | Write | `workers.scale` | `revision`, `spare` | Adjust spare worker target within pool limits. |
| `stop_automation` | Write | `automation.manage` | — | Emergency stop; cancels pending requests. Available offline. |

- `request_maintenance`, `request_deploy` and `request_rollback` **require** a non-empty `note` (1–500 plain-text characters) explaining what changes, why and the expected player impact.
- MCP intentionally does **not** expose request approval (`approvals approve`), automation resume (`automation resume`) or GitHub publication (`feedback publish`).

---

## Capability Scopes Reference

| Scope | Required Role | Pre-selected at `/cli` | Allows |
| --- | --- | --- | --- |
| `rooms.read` | Signed in | Yes | View lobby availability and room counts (`wr rooms`). |
| `presets.read` | Signed in | Yes | List lobby presets (`wr presets`). |
| `presets.create` | Can host | No | Create shared lobby presets (`wr presets create`). |
| `health.read` | Admin | Yes | Inspect workers, lobby health, performance, map cache status and monitor status. |
| `history.read` | Admin | Yes | Read resource history, alerts and monitor trends. |
| `events.read` | Admin | Yes | Read deployments, logs, incidents, backups metadata and operations inbox. |
| `monitor.manage` | Admin | No | Acknowledge incidents, change monitor/notification/feedback/backup settings, subscribe/test mail, queue backup jobs and publish/triage feedback. |
| `automation.request` | Admin | No | Submit maintenance (`backup` / `lobby`) proposals for independent approval. |
| `automation.manage` | Admin | No | Trigger emergency stop, resume automation and toggle recovery/MCP rules. |
| `automation.approve` | Admin | No | Approve or deny another administrator's pending proposals (also requires the proposal's operation scope). |
| `matches.summary` | Admin | Yes | Read anonymous aggregate match summaries (`wr matches MODE`). |
| `director.read` | Admin | No | Observe opted-in co-op Tower Defense wave stats. |
| `director.manage` | Admin | No | Tune or cast the operator vote on opted-in co-op Tower Defense games. |
| `maps.manage` | Admin | No | Enable, disable, refresh, verify, download and prune shared map cache files. |
| `workers.scale` | Admin | Yes | Adjust spare worker count within configured pool limits. |
| `releases.deploy` | Admin | No | Queue deployment proposals for exact verified builds. |
| `releases.rollback` | Admin | No | Queue rollback proposals and pause automatic updates. |
