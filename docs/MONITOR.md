# 🩺 Independent diagnostics

The split stack runs a separate, pinned monitor on the edge network. It keeps its own SQLite database. Losing the lobby does not stop collection or interrupt active games. The gateway and frontend are still required for browser access. A host outage requires external monitoring.

## Data boundaries

The release controller runs a separate [collector](../deploy/releases/collector.mjs) process. Every 20 seconds it inspects the fixed service list and reads at most 200 recent lines per container. It exports only state, revision, uptime inputs, resource percentages and counts of recognised error categories. No raw lines, player reports, environment variables or command arguments are forwarded. Unrecognised messages are dropped. Sampling is best effort. Busy logs may be truncated.

The monitor probes lobby and frontend over loopback every ten seconds. CPU and memory are OS counters, network rates cover the shared edge network excluding loopback, disk usage covers the monitor data filesystem. The lobby exports reservation counts, heartbeat state and the latest settings backup verification every 15 seconds. Stale data is marked unavailable. A stopped spare is normal. Only a missing heartbeat on a reserved slot indicates an occupied worker outage.

An incident opens after 60 seconds by default. Acknowledgement records a human or agent decision. Only a healthy observation closes it. A later recurrence gets a new ID. Inspect the timeline from five minutes before onset to five minutes after recovery for deployments, setting revisions and container restarts. Keep seven days by default, up to 30 days and 50,000 events. Active incidents survive retention.

## Access

The gateway forwards /api/v1/monitor/ to the isolated monitor. It verifies administrator accounts and approved CLI grants through the lobby. If the lobby cannot be reached, a read-only projection of hashed, unexpired admin credentials supports existing logins for up to 30 minutes after publication. A rejected credential never falls back. During an outage revocations can lag until the projection expires. New sign-ins and changes require the lobby. The monitor has no Docker socket, raw log mount, account database or admin token.

## Installation

Use a split deployment with the matching lobby and frontend installed first. Upgrade the pinned release controller from deploy/releases while the release journal is idle. Keep a private copy of the project, journal and gateway file. Create private directories monitor and monitor-feed under the application data directory and telemetry under the release state directory.

Render [monitor.jq](../deploy/services/monitor.jq) with jq --arg data, --arg releases and --arg image (verified application digest) against the private project. Protect the rendered file, validate with docker compose config --quiet and update only the monitor using compose up -d --no-deps --pull never monitor. Verify /ready on internal loopback port 18455. Render the [gateway](../deploy/services/gateway.conf) with the existing public port, test with nginx -t and reload nginx gracefully. A file bind mount needs an in-place copy to preserve its inode. Keep port 18455 private. Include the monitor after the network owner in boot ordering. Back up the monitor database using a consistent SQLite snapshot. Exclude transient feeds from published archives.

The monitor remains pinned across game releases. Refresh it explicitly after reviewing changes to the feed or API. To revert, restore the previous gateway configuration and reload, stop the monitor, then restore the previous controller and project while idle. Preserve current release pins and the live journal. Never restore stale reservations or restart occupied slots.
