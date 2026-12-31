# 🔄 Rolling updates

See [Monitoring and recovery](RESILIENCE.md) for standby promotion and service health controls.

Use **Admin → Deployments** on a [worker deployment](INDEPENDENT_GAMES.md) with the release controller installed. Check now looks for the current master build. Deploy applies the displayed candidate. Enable automatic updates to check and apply every ten minutes. Pause stops future automatic deployments. It does not interrupt a swap. The controller requires a successful push CI run, a matching full Git revision in the official registry image and rollout protocol 1. It pins the image digest before deployment.

[Automatic worker scaling](WORKER_SCALING.md) wakes every provisioned slot before release checks that require the full pool. Give each slot an explicit unique container_name.

On a [split deployment](SERVICE_DEPLOYMENT.md), changes exclusive to the frontend or replay service skip worker warmup and the lobby lock. The steps below describe full releases.

Unsaved rooms, uploads and a fully occupied pool delay the switch. A brief admission lock covers lobby replacement, recovery of game reservations and the first idle worker. Browsers may need to reconnect. Active engines stay on their original UDP ports. The new lobby assigns starts only to its own build. Remaining old workers change one by one as their games finish, including archive processing. Offline slots need investigation. Never force-remove a worker to speed up draining.

**Roll back** returns to the preceding successful build and pauses automation. The first installation establishes a baseline. A previous build appears after the first update. A failed lobby or worker readiness check triggers a restore and pauses automation. Inspect the release history before resuming. A failed build stays excluded from automatic selection until a newer build or a manual retry. Rollback changes containers only. Keep control records, SQLite schemas, pinned content, engine interfaces and checkpoint formats compatible in both directions. For breaking changes change the rollout label and schedule a separate idle migration with a backup.

## Install on one trusted Docker host

1. Start from a tested independent deployment, with no games or waiting rooms. Back up the data and Compose configuration. Disable other updaters. Keep a private directory outside player data, mode 0700. Store the resolved Compose project as stack.json there, mode 0600. Use absolute host bind paths, a top-level project name and explicit environment maps. Escape literal dollar signs for Compose. Keep this file out of source control and do not print it.
2. Name the lobby service lobby with an explicit container_name, PORT and an admin bearer token. Replace the replicated worker service with one service per UDP port named slot1, slot2 and so on. Copy the worker settings, remove replicas and set WR_GAME_SLOT to the matching one-based number. Keep the same pool ceiling on all services. Pin the same protocol-1 image on the lobby and every slot. Keep the network owner separate and stable. Validate with docker compose config --quiet using the new file. Stop and remove only the old lobby and workers while idle. Start the new services and verify all slots in Infrastructure.
3. Build the [controller](../deploy/releases/Dockerfile) from a reviewed checkout. It has **host root privileges** via Docker. Only this isolated controller receives the socket. Never expose its state to the lobby or workers. Run one instance per project. It makes outbound GitHub API requests and uses Docker for GHCR pulls. It has no public listener. Replace the controller manually after reviewing changes to privileged code.

~~~sh
docker build -t wr-release-controller:local deploy/releases
docker run -d --name wr-release-controller --restart unless-stopped \
  -v /var/run/docker.sock:/var/run/docker.sock \
  -v "$PRIVATE_RELEASE_DIR:/state" wr-release-controller:local
~~~

4. Verify the controller heartbeat and candidate in Infrastructure before enabling automation. Preserve stack.json and release.json together across restarts. The latter journals intent and previous digests. Retain both images locally. Keep the controller after the network, workers and lobby in host boot order.

If rollback itself fails, stop the controller, check the actual container images and compare reservations with worker heartbeats. Recover the lobby first with its known good digest using Compose up with --no-deps and the lobby service only. Let incompatible busy workers finish. Repair only verified idle slots. Reconcile the private configuration and journal before restarting the controller. Never restore an old database over active leases.

Release actions use the revision shown when the panel loaded. A stale panel, an offline controller or an outstanding action prevents another request. Refresh before retrying. Automated checks can take longer than one panel refresh while Docker downloads a new image.

Run the state machine tests with `node tests/releases.test.mjs`. Rehearse a live client reconnect on staging as described in the independent worker guide before changing the protocol.

[Automation](AUTOMATION.md) starts with deployment approval required. Agent requests need a separate reviewer.
