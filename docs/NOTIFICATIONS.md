# 🔔 Operations notifications

Open /admin/notifications for the shared 30-day inbox and /admin/reports for a health report. Each administrator can opt their own verified account into alerts, scheduled reports, both or neither. The account that approved the CLI owns its subscription. Email starts off. An administrator cannot type an arbitrary destination or nominate another user. Signing out or revoking a device leaves account subscriptions intact. Unsubscribe before retiring a device if the account should stop receiving messages.

## Routing

The lobby projects only opted-in administrators who satisfy the current privacy requirements. It publishes pseudonymous keys and verified addresses to a private directory mounted read-only by the mail worker. Account changes trigger a refresh, with a 15-second periodic refresh as a fallback. During an outage delivery can use the last projection for up to 24 hours. If eligibility changes during an outage, delivery can lag that change until the projection refreshes or expires. A complete host failure needs independent external monitoring.

The monitor writes the inbox and pending deliveries to a separate SQLite database. Only the mail worker needs mail configuration. It shares no account database, agent tokens or Docker socket. An unavailable provider leaves the inbox usable. Failed requests retry after one, five and fifteen minutes. A stable message ID helps detect duplicates if SMTP accepted a message before the worker crashed. Provider acceptance does not guarantee inbox delivery. Each recipient is limited to 30 accepted messages per hour and pending mail expires after 24 hours.

## Defaults

- Incidents notify on opening and recovery. Unacknowledged incidents escalate once after 15 minutes from onset. Acknowledgement stops escalation, and recovery still generates a separate notice.
- Approval requests and failed recovery actions notify by default. Successful releases are optional. New installations start at the current automation journal heads to avoid replaying old actions.
- Daily reports run at 08:00 Europe/London, including daylight-saving changes. Choose Monday weekly reports or switch off the schedule. Reports summarise available samples in the preceding 24 hours or seven days. A missed run can catch up on the same local day. Previewing a report sends nothing.

## CLI and API

Reading requires health.read, history.read and events.read. Changes also require monitor.manage and live authentication. Read the latest revision before each write. A conflict requires a refresh. A delivery test sends only to the current account and is limited to one per minute. The test does not create a simulated incident.

```sh
wr notifications status --json
wr notifications subscribe all --revision 0
wr notifications test --revision 1
wr notifications set --revision 2 --schedule daily --hour 8 --escalate 15
wr notifications list --after 0 --json
wr reports weekly
```

Subscription options are off, alerts, reports and all. The set command also accepts --incidents, --recovery, --failures, --approvals and --releases with on or off. Use --schedule off to disable scheduled reports independently of alert delivery.

For Phase 8 consumers, GET /api/v1/monitor/notifications?after=0 returns up to 100 records in increasing ID order. Save the cursor after successful processing. When more is true, continue immediately. A gap indicates lost history. Reconcile current incidents before proceeding. Deduplicate on the sourceKey. The build field identifies the active release when observed and does not attribute causality. GET without a cursor shows the newest 100 first. GET /api/v1/monitor/reports?period=daily or weekly previews the summary. The MCP tools notifications and health_report are read-only. No tickets are created automatically.

## Split deployment

Deploy the updated lobby first. Wait for an idle release journal. Back up the protected project and the monitor database consistently. Refresh the pinned monitor using [monitor.jq](../deploy/services/monitor.jq), then apply [mailer.jq](../deploy/services/mailer.jq) with the same data path and a private mail directory. Its mail.json contains only the existing email provider, sender and required SMTP or Resend keys. Keep it mode 0600 outside application and controller mounts. Never include it in example configuration or support bundles.

Create monitor/delivery under application data with private permissions. The lobby creates monitor-feed-mail. Validate the private project with Compose and start only monitor and mailer without dependencies. The mail worker shares the edge network and publishes no listener. Start it after the network container on reboot. Verify the worker heartbeat, account subscription, delivery test and report preview. If necessary stop mailer and restore the previous monitor pin and project, preserving live release pins, reservations and notification data. Back up the queue with SQLite backup or stop both writers first.

See [development feedback](DEVELOPMENT_FEEDBACK.md) for private issues, matched release comparisons and reviewed publication.
