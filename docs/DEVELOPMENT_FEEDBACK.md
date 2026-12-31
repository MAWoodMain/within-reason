# 🧪 Development feedback

The independent monitor opens **private issues** for sustained resource regressions, recurring incidents, escalations and failed repairs. The monitor never submits GitHub issues, deploys fixes or changes release approvals. Engineers decide whether to publish a reviewed draft.

## Detection

Every minute the monitor processes up to 100 [notification events](NOTIFICATIONS.md) per pass and saves its cursor in feedback.sqlite with the resulting issues. It catches up every ten seconds while behind. On first installation it consumes retained events. An expired cursor creates a gap issue and triggers reconciliation with unacknowledged open incidents. Repeated findings on the same build update the existing issue. Dismissed and resolved issues stay closed and are retained for 90 days after their last occurrence. Active issues persist. The last 10,000 audit entries are retained.

- An unacknowledged escalation or failed repair triggers review. Three distinct incidents with the same service, reason and release within 24 hours trigger a recurrence issue. These checks follow the enabled inbox categories.
- Compare the latest two stable release segments within the last 24 hours. Ignore rollout samples, missing collector or application data, stale observations and the first two minutes of each observed build. Compare only the same number of occupied and running workers.
- Use up to 60 matching samples from the preceding release, requiring at least 30. Require at least 20 readings spanning 210 seconds in each of two successive five-minute windows on the current build.
- Both windows must exceed the baseline by at least 15 percentage points of CPU, 10 points of memory or 10 points of lobby or frontend probe failure rate. These are host-level signals. Other workloads can affect them. An unavailable lobby can prevent matching, so independent incident monitoring remains important.

Each new issue appears in the operations inbox. The monitor uses existing alert subscriptions. A paused detector advances its cursor without filing issues for skipped events. Operational monitoring and emergency controls remain independent.
