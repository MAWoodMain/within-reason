# 🔔 Operations notifications

Open /admin/notifications for the shared 30-day inbox and /admin/reports for a health report. Each administrator can opt their own verified account into alerts, scheduled reports, both or neither. The account that approved the CLI owns its subscription. Email starts off. An administrator cannot type an arbitrary destination or nominate another user. Signing out or revoking a device leaves account subscriptions intact. Unsubscribe before retiring a device if the account should stop receiving messages.

## Routing

The lobby projects only opted-in administrators who satisfy the current privacy requirements. It publishes pseudonymous keys and verified addresses to a private directory mounted read-only by the mail worker. Account changes trigger a refresh, with a 15-second periodic refresh as a fallback. During an outage delivery can use the last projection for up to 24 hours. If eligibility changes during an outage, delivery can lag that change until the projection refreshes or expires. A complete host failure needs independent external monitoring.

The monitor writes the inbox and pending deliveries to a separate SQLite database. Only the mail worker needs mail configuration. It shares no account database, agent tokens or Docker socket. An unavailable provider leaves the inbox usable. Failed requests retry after one, five and fifteen minutes. A stable message ID helps detect duplicates if SMTP accepted a message before the worker crashed. Provider acceptance does not guarantee inbox delivery. Each recipient is limited to 30 accepted messages per hour and pending mail expires after 24 hours.

## Defaults

- Incidents notify on opening and recovery. Unacknowledged incidents escalate once after 15 minutes from onset. Acknowledgement stops escalation, and recovery still generates a separate notice.
- Approval requests and failed recovery actions notify by default. Successful releases are optional. New installations start at the current automation journal heads to avoid replaying old actions.
- Daily reports run at 08:00 Europe/London, including daylight-saving changes. Choose Monday weekly reports or switch off the schedule. Reports summarise available samples in the preceding 24 hours or seven days. A missed run can catch up on the same local day. Previewing a report sends nothing.
