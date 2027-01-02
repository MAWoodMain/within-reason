# 🛠️ Agent operations and recovery

The independent monitor owns rules, the stop switch and approval queue. Only the release controller operates containers. Its read-only control mount accepts fixed actions. Paths, images, commands and container names never come from agents. The monitor has no Docker socket.

## Defaults

- Scaling follows the existing configured limits. Idle workers missing heartbeats for 45 seconds restart. Repeated failures can recreate an idle worker using its pinned image. Repairs are limited to three per slot per hour with two minutes between attempts. The lobby must confirm the slot is unreserved and fence it before any change. Occupied slots cannot be selected.
- Failed scheduled settings backups retry at most three times per hour, two minutes apart, with verification. Unhealthy frontend, gateway and replay containers require the recovery setting as well as the services rule. Restarts have a ten minute cooldown.
- The existing transactional restore protects a failed switch. A separate rollback rule watches the first five minutes after deployment for a newly installed component reporting unhealthy for a full minute. This rule allows one rollback per hour and pauses automatic deployments. Missing telemetry alone never triggers a rollback.
- Start with automatic deployment paused. Discovery still runs every ten minutes. An administrator can explicitly deploy a candidate or enable unattended updates in Deployments. Agent deploy and rollback commands always create requests bound to the exact release revision and SHA.
- Lobby restarts require a second account, room persistence and a successful maintenance lock. They are limited to two per hour and at least ten minutes apart. No arbitrary shell, occupied worker restart or data deletion operation exists.

## Emergency stop

Stop prevents new controller actions, cancels queued proposals and pauses rollouts at safe boundaries. An operation already running, a critical switch or a safety restore can finish. Games, scheduled snapshots, monitoring and Docker restart policies continue. During a lobby outage, an unexpired cached administrator grant can only read or stop. Resuming needs live authorisation. Missing control state blocks controller automation. Inspect current release state and the action journal before resuming.

## Approval notes

Under **Admin → Automation → Approvals**, read the requester note alongside the action, account and target build. The confirmation repeats the note and release target. A note describes the requester’s intent. It cannot change the approved operation or its permissions. Older entries without notes remain reviewable.

MCP deployment, rollback and maintenance requests require a short plain-text note explaining what changes, why and the expected player impact. For example, “Fix reconnect failures after a lobby update. Players may briefly lose the lobby connection. Running matches continue.” Keep notes to 500 characters or fewer and omit sensitive details. Anyone with access to automation history can read them.

The CLI accepts an optional `--note` on deploy, rollback, remediation request and remediation execute. Browser maintenance requests also accept a note. Notes stay with their proposals and are excluded from outbound alerts. Update the independent monitor before using the new frontend and CLI, then restart the local MCP adapter to load its new tool schemas.

## Operator workflow

Use /admin/automation for diagnostics and emergency stop, /admin/automation/rules for switches, /admin/automation/history for results, /admin/approvals to request or review work and /admin/integrations for MCP. Each page supports browser history. Use the revision from the latest automation status for rule changes, resume and approval. Use the release revision for a deploy or rollback request.

```sh
wr diagnose --json
wr diagnose incident 27
wr automation status
wr automation rules
wr automation history --json
wr automation rule backup off --revision 6
wr automation stop
wr automation resume --revision 8
wr remediation plan 27
wr remediation execute 27
wr remediation request lobby --note "Restore room creation after a failed health check. Browsers may briefly reconnect."
wr approvals
wr approvals approve 10 --revision 10
wr approvals deny 11 --revision 11
wr integrations
```

Execution submits an eligible backup or lobby proposal. A separate account approves it within 15 minutes. The controller has up to one minute to claim it. Approvals require automation.approve plus the operation grant on the reviewer. Both accounts must retain their grant through execution. Use automation.request for maintenance, releases.deploy or releases.rollback for exact builds and automation.manage for rule changes, stop and resume. Existing installations need fresh pairing for additional grants. A conflict requires a fresh review. Check history for verified completion.

## MCP

Configure a local client with the installed executable after running `wr auth login`. Use an absolute executable path if your client lacks the shell `PATH`. When isolating a dedicated agent account on the same workstation, pass its `XDG_CONFIG_HOME` in `env` (see [Dedicated agent accounts and MCP](AGENT_ACCESS.md#dedicated-agent-accounts-and-mcp)). No public port or additional secret is required.

```json
{"mcpServers":{"within-reason":{"command":"wr","args":["mcp"]}}}
```

The [stdio adapter](https://modelcontextprotocol.io/specification/2025-06-18/basic/transports) exposes fixed tools for service health, diagnostics, incidents, logs, backups, notifications, development feedback, releases, planning, requests, live director, spare capacity, acknowledgement and emergency stop (see the full tool list in [CLI and MCP reference](CLI.md#exposed-mcp-tools-27)). Because `tools/list` queries the monitor automation endpoint, MCP requires an **Admin** account with `events.read`, `history.read` and `health.read` approved at pairing, plus the **MCP** switch enabled at `/admin/integrations`. It checks the installation and adapter switch on each call. It cannot approve requests or resume automation. The switch does not revoke an installation or disable ordinary CLI use. Restrict or revoke linked devices separately.

## Installation and Phase 7D

Deploy the application first and wait for an idle release journal. Pause automatic deployment. Refresh the pinned monitor with the new digest using the [monitor procedure](MONITOR.md). Wait for monitor/control/state.json under application data. Replace the controller with the matching build, adding only the monitor/control directory as a read-only mount at /control. Keep its telemetry directory writable. Protect the previous project, journal and images. Verify both health and CLI access. To revert, stop the controller while idle, restore previous service pins and mount configuration, and retain the latest live journal.

GET /api/v1/monitor/diagnose accepts an optional incident id. GET /api/v1/monitor/automation returns policy, proposals and bounded history. For future delivery use the source and monotonically increasing id pair as an event key. Save a separate cursor per source and detect gaps after 500 records per source. Incident IDs and timestamps identify onset, acknowledgement and recovery. [Notifications](NOTIFICATIONS.md) consumes these events for the operations inbox and opted-in delivery.

The lobby filters both browser and agent grants through the same monitor permission list. Verify rule access from an approved installation after upgrading the lobby.

[Live director](LIVE_DIRECTOR.md) tools also require online lobby checks. The host chooses whether a match can be observed or tuned. The MCP switch controls adapter availability. The per-game adaptive rule operates in the simulation independently of infrastructure automation.

The local adapter checks workers.scale against the live lobby identity before advertising or invoking spare capacity controls. It omits scaling during offline monitor access.
