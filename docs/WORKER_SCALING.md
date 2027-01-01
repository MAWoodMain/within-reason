# 📈 Automatic worker scaling

Open **Admin → Infrastructure → Game servers** on a [rolling deployment](ROLLING_UPDATES.md). Set the limits and choose **Apply changes**. Settings take effect without restarting the lobby. The controller needs one explicitly named Compose service per forwarded UDP port. Changing the number of provisioned ports still requires host work. [Port management](PORT_MANAGEMENT.md) selects the slots available for games. Update the controller alongside the lobby so scaling skips excluded slots outside release warmup.

| Control | Initial setting on a three-slot host | Effect |
| --- | --- | --- |
| Automatic worker scaling | On | Turn off to keep the maximum number of workers running. |
| Minimum workers | 1 | Keep at least one ready when quiet. |
| Concurrent games | 3 | Maximum concurrent starts and normal pool size, bounded by the forwarded pool. |
| Spare workers | 1 | Keep this many extra workers above occupied slots when possible. Zero allows cold starts. |
| Idle shutdown | 15 minutes | Stop excess idle workers one at a time after this delay. |

A connected waiting room also counts toward demand. The controller adds the larger of waiting rooms or spare workers to occupied slots, then applies minimum and maximum. With defaults, expect one running worker when quiet, two during one game and three during two games. Available counts ready starts, so a newly opened room may need to wait for a worker heartbeat. Lowering the maximum limits new starts immediately. A game in progress or awaiting cleanup retains its slot even above the new limit.

The panel shows target, state, build, uptime, CPU and memory. Docker samples are collected about every 30 seconds. Stopped workers retain their container and port assignment. A controller restart begins a fresh idle observation window. The host can wake dormant workers on boot. Before a full update or rollback the controller wakes the entire provisioned pool for compatibility checks. Normal scaling resumes after draining.

## Operation and recovery

Install the [reviewed controller](ROLLING_UPDATES.md#install-on-one-trusted-docker-host) with scaling support as well as the new lobby. An older controller keeps the fixed pool running. To upgrade the controller, wait for any deployment to finish, build the new controller from the reviewed source, then stop and replace only that controller using the existing private state and socket mounts. Do not run two copies. Confirm a target appears and verify the intended policy. Keep Docker access out of the lobby and workers.

The [policy loop](../deploy/releases/scaling.mjs) decides which slot to change. The [Docker adapter](../deploy/releases/host.mjs) resolves service names exclusively from private host configuration. The [lobby](../server/src/games/controller.ts) checks current leases, game records and the observed completion time before excluding a slot from admission. The exclusion persists across restarts. A returning slot needs a fresh heartbeat before admission. After 45 seconds of observed heartbeat loss on a running idle slot the controller attempts recovery, with a two-minute retry cooldown. Lost heartbeats on occupied ports never authorize replacement.

If an idle worker will not return, check controller connectivity, available resources and worker startup. Preserve the control database and port locks. Never stop a container based only on missing metrics. Test with `node tests/releases.test.mjs` and `npm test`.
