# 🧪 Development feedback

The independent monitor opens **private issues** for sustained resource regressions, recurring incidents, escalations and failed repairs. The monitor never submits GitHub issues, deploys fixes or changes release approvals. Engineers decide whether to publish a reviewed draft.

## Detection

Every minute the monitor processes up to 100 [notification events](NOTIFICATIONS.md) per pass and saves its cursor in feedback.sqlite with the resulting issues. It catches up every ten seconds while behind. On first installation it consumes retained events. An expired cursor creates a gap issue and triggers reconciliation with unacknowledged open incidents. Repeated findings on the same build update the existing issue. Dismissed and resolved issues stay closed and are retained for 90 days after their last occurrence. Active issues persist. The last 10,000 audit entries are retained.

- An unacknowledged escalation or failed repair triggers review. Three distinct incidents with the same service, reason and release within 24 hours trigger a recurrence issue. These checks follow the enabled inbox categories.
- Compare the latest two stable release segments within the last 24 hours. Ignore rollout samples, missing collector or application data, stale observations and the first two minutes of each observed build. Compare only the same number of occupied and running workers.
- Use up to 60 matching samples from the preceding release, requiring at least 30. Require at least 20 readings spanning 210 seconds in each of two successive five-minute windows on the current build.
- Both windows must exceed the baseline by at least 15 percentage points of CPU, 10 points of memory or 10 points of lobby or frontend probe failure rate. These are host-level signals. Other workloads can affect them. An unavailable lobby can prevent matching, so independent incident monitoring remains important.

Each new issue appears in the operations inbox. The monitor uses existing alert subscriptions. A paused detector advances its cursor without filing issues for skipped events. Operational monitoring and emergency controls remain independent.

## Review and publication

Open /admin/feedback for the queue, /admin/feedback/ID for evidence and history, and /admin/regressions for thresholds and matched sample counts. Follow the incident link where available. Open, tracking, resolved and dismissed are local workflow states. Changes do not close or edit GitHub issues.

The GitHub repository is public. Review the draft first. It uses a fixed description, a reproduction prompt, validated build identifiers and a stable issue marker. Internal evidence, private URLs, player data, host configuration and raw logs stay out of the draft. Link a matching existing issue by number. Otherwise reserve publication and follow the prefilled GitHub link. Review and submit on GitHub, then link its number. A reservation survives restarts. If the result is uncertain, search the repository for the marker before releasing the reservation. The service cannot prevent a person from submitting duplicate browser forms.

## CLI and MCP

Read access requires health.read, history.read and events.read. Changes also need live monitor.manage. Use the policy revision from status for threshold changes and the individual issue revision from show for triage and publication. Refresh after a conflict.

```sh
wr feedback status --json
wr feedback list --json
wr feedback list --before 100 --json
wr feedback show 7
wr feedback set --revision 0 --cpu 15 --memory 10 --failures 10 --repeat 3 --enabled on
wr feedback tracking 7 --revision 1
wr feedback link 7 123 --revision 2
wr feedback resolved 7 --revision 3
```

To submit a reviewed new public issue, use `wr feedback publish 7 --revision 2 --confirm-public` with a local authenticated GitHub CLI. This reserves once, runs gh issue create against MAWoodMain/within-reason and records the returned number. Credentials stay on the workstation. If a command fails after reservation, verify GitHub and link any created issue. Only after verifying no submission occurred, use `wr feedback release 7 --revision N` to unlock it.

The read-only MCP tools development_feedback and development_issue return the queue, comparisons, issue evidence and public preview. Use GET /api/v1/monitor/feedback with optional before, GET /api/v1/monitor/feedback/ID and POST /api/v1/monitor/feedback. The list serves up to 100 newest records. Treat evidence as observations. Future maintenance automation should reproduce and test a proposed change in isolation before requesting approval.

## Deployment

Roll out the application, then refresh the pinned monitor using the [independent monitor procedure](MONITOR.md) while the controller is idle. Preserve the delivery directory, control file and live release journal. No additional mail provider, GitHub token or network port is needed. Back up feedback.sqlite together with the monitor data. Check CLI status, the saved notification cursor and sample freshness after startup. If reverting, restore the previous monitor pin and retain the issue database for later recovery.
