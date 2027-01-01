# 🩺 Independent diagnostics

The split stack runs a separate, pinned monitor on the edge network. It keeps its own SQLite database. Losing the lobby does not stop collection or interrupt active games. The gateway and frontend are still required for browser access. A host outage requires external monitoring.

## Data boundaries

The release controller runs a separate [collector](../deploy/releases/collector.mjs) process. Every 20 seconds it inspects the fixed service list and reads at most 200 recent lines per container. It exports only state, revision, uptime inputs, resource percentages and counts of recognised error categories. No raw lines, player reports, environment variables or command arguments are forwarded. Unrecognised messages are dropped. Sampling is best effort. Busy logs may be truncated.

The monitor probes lobby and frontend over loopback every ten seconds. CPU and memory are OS counters, network rates cover the shared edge network excluding loopback, disk usage covers the monitor data filesystem. The lobby exports reservation counts, heartbeat state and the latest settings backup verification every 15 seconds. Stale data is marked unavailable. A stopped spare is normal. Only a missing heartbeat on a reserved slot indicates an occupied worker outage.

An incident opens after 60 seconds by default. Acknowledgement records a human or agent decision. Only a healthy observation closes it. A later recurrence gets a new ID. Inspect the timeline from five minutes before onset to five minutes after recovery for deployments, setting revisions and container restarts. Keep seven days by default, up to 30 days and 50,000 events. Active incidents survive retention.

## Access

The gateway forwards /api/v1/monitor/ to the isolated monitor. It verifies administrator accounts and approved CLI grants through the lobby. If the lobby cannot be reached, a read-only projection of hashed, unexpired admin credentials supports existing logins for up to 30 minutes after publication. A rejected credential never falls back. During an outage revocations can lag until the projection expires. New sign-ins and changes require the lobby except for the emergency stop. The monitor has no Docker socket, raw log mount, account database or admin token.

## Installation

Use a split deployment with the matching lobby and frontend installed first. Upgrade the pinned release controller from deploy/releases while the release journal is idle. Keep a private copy of the project, journal and gateway file. Create private directories monitor and monitor-feed under the application data directory and telemetry under the release state directory.

Render [monitor.jq](../deploy/services/monitor.jq) with jq --arg data, --arg releases and --arg image (verified application digest) against the private project. Protect the rendered file, validate with docker compose config --quiet and update only the monitor using compose up -d --no-deps --pull never monitor. Verify /ready on internal loopback port 18455. Render the [gateway](../deploy/services/gateway.conf) with the existing public port, test with nginx -t and reload nginx gracefully. A file bind mount needs an in-place copy to preserve its inode. Keep port 18455 private. Include the monitor after the network owner in boot ordering. Back up the monitor database using a consistent SQLite snapshot. Exclude transient feeds from published archives.

The monitor remains pinned across game releases. Refresh it explicitly after reviewing changes to the feed or API. To revert, restore the previous gateway configuration and reload, stop the monitor, then restore the previous controller and project while idle. Preserve current release pins and the live journal. Never restore stale reservations or restart occupied slots.

## During an incident

Bookmark /admin/diagnostics. Check the timestamp, host trends and per-service state. Use /admin/logs to filter by service, level or text. Open /admin/incidents and select an incident to bookmark its timeline at /admin/incidents/ID. Acknowledging a fault leaves it open until recovery. The diagnostics settings control this monitor only. Existing [lobby alerts](RESILIENCE.md) have their own policy.

The same operations work from an approved CLI. Replace the example revision and IDs with values returned by the server.

```sh
wr monitor --json
wr logs --service lobby --level warning --json
wr logs --search restarted --before 300 --json
wr incidents --json
wr incidents 27 --json
wr incidents ack 27
wr monitor set --revision 0 --days 7 --cpu 90 --memory 90 --disk 90 --delay 60
```

Use the last event ID as the exclusive cursor for the next 100 events. Thresholds are percentages from 1 to 100. The delay is 0–300 seconds. Reducing retention deletes older history on the next sample.

## [Phase 7C integration](AUTOMATION.md)

Use the same account credentials and versioned JSON routes under `/api/v1/monitor/`. GET status requires health.read and history.read. GET logs, incidents and incidents/ID require events.read. POST settings takes a revision and the complete policy. POST incidents/ID/ack takes an empty JSON object. Both writes require monitor.manage and live authorisation. Treat HTTP 409 as a reason to re-read state and review the decision. Each successful write records an audit event. Future agent tools should present the observed state before proposing changes and keep diagnostics separate from release and rollback approvals.

See [operations notifications](NOTIFICATIONS.md) for account subscriptions, escalation and scheduled reports.

See [development feedback](DEVELOPMENT_FEEDBACK.md) for private issues, matched release comparisons and reviewed publication.

See [database recovery](BACKUPS.md) for the independent backup worker. Recovery incidents use the existing subscription and escalation rules.
