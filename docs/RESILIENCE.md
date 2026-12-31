# 🛟 Monitoring and recovery

On a split worker deployment, open **Admin → Monitoring** for a one-minute sample of host memory, one-minute load relative to available CPUs, lobby RSS and reserved slots. The cards show the latest sample. The charts show peaks over the retention window (7 days by default). Load includes waiting tasks and can exceed 100%. A missing lobby cannot collect samples or serve the dashboard. Use independent host monitoring for complete outages.

The panel shows active alerts for 90% memory or load by default, late controller reports, failed releases, unhealthy services and backup failures. Acknowledge an alert to mark it seen. It clears on a healthy sample and a recurrence requires new acknowledgement. Alerts stay in the panel.

## Backups & recovery

Open **Admin → Backups & recovery**. A checksum-verified local configuration backup runs at startup if due and daily thereafter. Keep seven by default. Choose zero hours to pause the schedule. **Back up now** uses the same retention limit. **Restore** applies the selected limits, timers, scaling and recovery policy. Reload first if another operator changed settings. Make a fresh backup before replacing settings.

The private operations directory beside the lobby archive holds history.sqlite and timestamped JSON snapshots. Keep a separate protected off-host backup of persistent data and the controller state. Configuration snapshots exclude identities, session credentials, recordings, game leases, release images and the controller journal. They cannot repair disk loss. Do not roll back live worker state from a filesystem backup.

Waiting room recovery is on by default. Disabling it clears waiting checkpoints and blocks rolling handoff while rooms are waiting. Active games remain independently leased. Keep it enabled during upgrades. Use a maintenance window with no waiting rooms for rollback to a pre-checkpoint build.

## Controller

Rebuild the pinned controller from deploy/releases when upgrading this capability. Keep its existing private state and Docker mount confined to that container. Wait for an idle release journal first. Automatic updates and manual rollback remain on [Deployments](ROLLING_UPDATES.md).

With prewarming enabled, a standby-capable image loads the server modules and validates launch configuration in an isolated Compose run container. Only after readiness and the old lobby's admission lock does the controller stop the old process and promote the standby under the stable lobby name. Database opening, session recovery and port binding happen during promotion. Expect a short WebSocket reconnect. The gateway and game workers stay up. Older images use the regular fenced replacement. Use the controller for updates. Running Compose up on the entire project can conflict with the promoted one-off container.

When automatic recovery is enabled the controller restarts persistently unhealthy gateway, frontend or replay services outside deployments after a minute. Lobby restart requires [independent approval](AUTOMATION.md), waiting room persistence and a maintenance lock. Game workers remain under the separate lease-aware scaler. Inspect repeated failures and disable recovery before host maintenance.

## Independent service health

See [diagnostics](MONITOR.md) for outage access, service history, incident timelines and controller installation.
