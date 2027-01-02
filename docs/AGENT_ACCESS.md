# 🔑 Account-linked agents

Each installation belongs to the account that approves it in the browser. The effective permissions are the intersection of the account's current roles, the original approval and any narrower administrator restrictions. Hosting and administration are independent. Removing a role removes grants that depended on it. Granting a role later requires fresh browser approval for additional capabilities.

For every `wr` subcommand, flag, scope and MCP tool schema, see the [CLI and MCP reference](CLI.md).

## Sign in

Run `wr auth login` on a configured machine. For a new installation use Node.js 22 or later and run `node scripts/wr.mjs auth login --server https://play.example.com` with your actual site. To install on Linux, copy `scripts/wr.mjs` to `~/.local/bin/wr` with mode `0755` and put the public site origin in `~/.config/within-reason/cli/server`. The CLI respects `XDG_CONFIG_HOME`. The optional `--name` flag replaces the default workstation name. Use `--no-browser` for a remote terminal.

1. The CLI opens `/cli`. Sign in with your usual player account and accept any active [privacy notice](PRIVACY_NOTICES.md). Unacknowledged notices block pairing approval and return HTTP `428` on agent and monitor requests. Enter the short code **only from the terminal you started**. A device name is a label supplied by the requester.
2. Review the permissions, choose 1, 7 or 30 days and approve. Keep only the permissions you need. The CLI saves its credential in a private `session.json` file (mode `0600`). Never paste the file into a chat or commit it.
3. Use `wr auth status` to see your roles and active scopes. Use `wr auth logout` to disconnect. Account → Manage CLI access lists and revokes your installations.

## Dedicated agent accounts and MCP

When setting up a dedicated account for an automated agent—or running multiple agent installations alongside a personal CLI on the same workstation—follow this order so you do not have to re-pair:

1. **Register the agent's account and accept notices.** Sign up on the site with the agent's dedicated email address and acknowledge any active [privacy notice](PRIVACY_NOTICES.md) (including the adult declaration when enabled on the server).
2. **Grant account roles before pairing.** Have an existing administrator open `/admin/accounts` and enable **Admin** (and **Can host** if the agent should create presets). Capabilities tied to roles granted *after* pairing cannot be used until the installation pairs again.
3. **Create an isolated `XDG_CONFIG_HOME` directory.** Give each agent its own config root so its `session.json` stays separate from `~/.config/within-reason/cli/session.json`:

   ```sh
   mkdir -p -m 700 ~/.config/within-reason/my-agent/within-reason/cli
   printf 'https://play.example.com\n' > ~/.config/within-reason/my-agent/within-reason/cli/server
   ```

4. **Pair as the dedicated account.** Run `wr auth login` with that `XDG_CONFIG_HOME`, sign in as the agent account at `/cli`, and approve only the required scopes:

   ```sh
   XDG_CONFIG_HOME="$HOME/.config/within-reason/my-agent" \
     ~/.local/bin/wr auth login --name MyAgent --no-browser
   XDG_CONFIG_HOME="$HOME/.config/within-reason/my-agent" \
     ~/.local/bin/wr auth status --json
   ```

5. **Configure MCP and optional notifications.** Point the agent's MCP client at the absolute `wr` executable and pass the same `XDG_CONFIG_HOME` in `env`:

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

   **MCP prerequisites:** `wr mcp` calls `GET /api/v1/monitor/automation` during `tools/list`, so MCP requires an **Admin** account with `health.read`, `history.read` and `events.read` approved, plus the **MCP** toggle enabled under `/admin/integrations`. Verify with `XDG_CONFIG_HOME=... wr integrations --json`, and optionally opt the agent's mailbox into alerts or reports via `wr notifications subscribe` (see [Operations notifications](NOTIFICATIONS.md)).

### Commands

See [CLI and MCP reference](CLI.md#command-reference) for all flags, scopes and examples. Quick highlights:

- Use [independent diagnostics](MONITOR.md) with `wr monitor`, `wr logs` and `wr incidents`. Administrators must explicitly approve `monitor.manage` at pairing to change thresholds or acknowledge incidents. Existing grants remain unchanged.

- [Live director](LIVE_DIRECTOR.md) uses separate admin grants for wave observations and tuning. Use `wr director list` to inspect wave pressure. With director.manage, `voteeasy` and `votetough` share one operator vote per active adaptive wave. Pair again to add these permissions to an existing installation.
- `wr rooms`, `wr presets` and, with explicit host approval, `wr presets create FILE.json`.
- `wr status`, `wr workers`, `wr history`, `wr releases` and `wr matches td` for authorised operational and aggregate data.
- `wr scale 1 --revision N` uses the revision returned by status. For optional release actions use `wr deploy SHA --revision N` or `wr rollback SHA --revision N` with the release revision. Add `--note "Explain the change and expected player impact"` to include [review context](AUTOMATION.md#approval-notes).
- Add `--json` for compact output. Errors exit nonzero. The CLI never sends an existing session to a server supplied on the command line.

### Administration

Use **Agents** to review owners, last use and expiry or revoke access. **Agent permissions** can restrict or pause an installation within the owner's approved ceiling. **Audit history** shows recent actions, including refused commands from recognised agents. Pairing requires an actual player account. The bootstrap admin token can administer installations but cannot become an agent identity.


## Version 1 API

The base path is `/api/v1/agents`. Use HTTPS. Request a login with POST /device and a short installation name. Display the returned code to the user and open /cli. Keep the device secret private. POST /token with the device secret every five seconds for up to ten minutes. A 202 means pending, 403 denied, 410 expired or consumed, 429 slow down. A successful exchange returns a bearer credential once. A lobby restart cancels pending codes.

Use the credential only as an Authorization bearer on the agent and monitor APIs. There is no cookie or admin token fallback. GET /me returns the agent ID, current account roles, original ceiling after role changes, active scopes and expiry. POST /logout revokes that installation. Account deletion and signing out everywhere revoke all linked installations. Signing out of just the browser leaves approved agents connected.

| Account permission | Default grants | Optional grants |
| --- | --- | --- |
| Signed in | GET /rooms (counts and modes), GET /presets | |
| Can host | Player grants | POST /presets with name and modOptions, create only |
| Admin | GET /status, /history, /map-cache, /releases and /matches/summary?mode=td, POST /scale | POST /map-cache with maps.manage, [Approval requests and automation controls](AUTOMATION.md) |

Send JSON for writes. Scaling takes revision from /status and spare from zero to the configured maximum. Automatic scaling must be on. This changes the spare target only. Releases take revision from /releases and the exact full sha of the candidate or previous release. A 202 queues a request for a separate administrator to approve. Use /api/v1/monitor/automation for these proposals. Direct agent deploy and rollback endpoints return 410. On 409 read current state and review before retrying. Unhealthy service recovery stays with the controller. Direct restarts, personal match data, raw logs, arbitrary host commands, credentials and backup restores are outside this API.

Accounts hold credential digests, permissions and the latest 10,000 audit events. Protect account database backups. Revocations made after a restored database snapshot can be lost. Invalidate prior grants before reopening an old account database. Events retain time, agent ID, actor, action, outcome and bounded change details, excluding request bodies and credentials. Deleting an account removes its agents and anonymises the actor field. Keep each device private and revoke lost installations promptly.

See [operations notifications](NOTIFICATIONS.md) for account subscriptions, escalation and scheduled reports.

See [development feedback](DEVELOPMENT_FEEDBACK.md) for private issues, matched release comparisons and reviewed publication.

## Map cache

The [Infrastructure page](UNRAID_DEPLOY.md#optional-shared-map-cache) and CLI operate on the same shared storage. Use `health.read` for status and list. Changes and cleanup previews require the optional administrator grant `maps.manage`. Existing devices keep their original permissions. Pair again to add the grant. The agent API uses GET and POST at `/api/v1/agents/map-cache`.

~~~sh
wr map-cache status --json
wr map-cache list --json
wr map-cache enable
wr map-cache refresh
wr map-cache verify otago_1.43.sd7
wr map-cache download otago_1.43.sd7
wr map-cache unused
wr map-cache unused --confirm PREVIEW_TOKEN
~~~

Use the exact filename from list. Refresh and individual checks run in the background. Check status again for the outcome. **download** also replaces an existing file after validation. **unused** previews retired versions. To remove all verified copies, run `wr map-cache disable`, then `wr map-cache clear`. Inspect the preview and submit `wr map-cache clear --confirm PREVIEW_TOKEN` only if those files should be removed. A new preview supersedes the previous one. Expired or changed plans require a fresh preview.

### Lobby performance

Use `wr status --json` (health.read) or MCP health. Read performance.apiMs,
performance.eventLoopDelayMs and performance.gameWrites for latency, timer
drift and game database contention. See [sampling and migration](UNRAID_DEPLOY.md#lobby-database-performance).

## Recovery controls

[Database backups](BACKUPS.md#commands) are available through the monitor API, CLI and MCP. Restore commands prepare private copies only.
