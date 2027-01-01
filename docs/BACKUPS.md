# Database backups and recovery

Open **Infrastructure → Backups** at `/admin/infrastructure/backups`. The older
**Operations → Settings recovery** page restores server settings only. Its
backup action and automation rule remain separate.

## Protection and limits

Every UTC quarter hour the network-isolated recovery worker takes a SQLite
online backup of each database. Committed WAL entries are included. Each file
has a consistent point in time, with a small time skew between files. A restore
cannot resume engine processes. The nominal recovery point objective is 15
minutes while backups are healthy. A late or failed job can increase data loss.

| Source | Included |
| --- | --- |
| Lobby SSD | Accounts, campaign progress, infrastructure, history, strategy library, game control, metrics |
| Independent monitor | Monitoring, development feedback and notification delivery databases |
| Configuration | Controller stack, release journal, gateway configuration, automation state and mail configuration |

The manifest lists nine databases and five configuration files. Bulk recordings,
archive files, map cache, server images, host OS, historical settings snapshot
files and local workstation credentials are outside the backup. Back up any
irreplaceable recordings separately. These copies are on the same NAS and do
not protect against loss of the entire host. They include credentials and
personal information. Keep them private, outside exports and web roots.
Never upload a raw bundle to an external service.

Each numbered directory holds gzip files and a versioned manifest with SHA-256
hashes. The worker unpacks each file and checks hashes, expected tables and
SQLite integrity before publishing the directory by rename. Checksums detect
damage but do not authenticate an untrusted source. The worker tests a complete
restore daily and discards the test files. **Verify** checks one selected point.
**Test restore** runs the full drill on demand. **Restore isolated copy** keeps
the verified files in a private restore-ID tree for 24 hours. It never writes
to the live databases. One staged recovery at a time is supported.

Keep the newest snapshot in each of 96 quarter hours, 168 hours, 30 days,
12 Monday-based weeks and 12 calendar months. Intervals overlap. Empty intervals
do not consume a slot. Manual points are protected for at least 24 hours.
Pruning follows successful publication. A damaged manifest suspends cleanup
and raises an incident. Inspect the affected point privately before moving
it out of the vault. A new worker heartbeat is expected within three minutes,
a successful backup within 20 minutes and a restore drill within 26 hours.
Monitor incident delays, acknowledgement and email subscriptions apply. The
monitor and mailer must be healthy to send notices.

## Install or update on a split deployment

1. Select a tested application image pinned by digest. The monitor and recovery
   service are independently pinned. Refresh them together for recovery changes.
   Use the controller's authoritative stack and mount paths, including the direct
   SSD root for the lobby. The worker runs as UID 0 with all capabilities dropped.
   Check read and traversal permissions without granting public access.
2. Create two separate root-owned 0700 directories for VAULT and STATUS on the
   array outside all source paths. Do not give the lobby or monitor the vault.
   The monitor sees only a read-only status projection and writes a fixed request
   file in its own data directory. The worker has no network or Docker socket.
3. With no release in progress, stop the release controller briefly to prevent
   overwriting its cached stack. Save its stack and journal together. From a
   private shell with the paths and image digest set, apply the overlay below.
   Keep generated Compose files private. Running games can stay up.

~~~sh
umask 077
jq --arg releases "$RELEASES" --arg vault "$VAULT" --arg status "$STATUS" \
  --arg image "$IMAGE" -f deploy/services/recovery.jq \
  "$RELEASES/stack.json" > "$RELEASES/next.json"
docker compose -f "$RELEASES/next.json" config --quiet
mv "$RELEASES/next.json" "$RELEASES/stack.json"
docker compose -f "$RELEASES/stack.json" up -d --no-deps --pull never monitor recovery
~~~

4. Verify both service health checks and restart the controller. Confirm a
   recent automatic point, a successful test and the expected source inventory.
   On failure restore the saved stack, recreate the previous monitor and
   restart the controller. Preserve all backup data.

## Commands

~~~sh
wr backups status --json
wr backups list --json
wr backups create
wr backups verify ID
wr backups test ID
wr backups restore ID
wr backups policy --revision N --quarters 96 --hours 168 --days 30 --weeks 12 --months 12
~~~

IDs are UTC epoch milliseconds from the list. Writes queue one operation.
Poll status for the completed action, ID and success. A queued response alone
does not mean the backup succeeded. Check revision before saving policy.
The monitor API at `/api/v1/monitor/backups` requires events.read for metadata
and additionally monitor.manage plus fresh authentication for changes. MCP
offers backups and backup_create, backup_verify, backup_test, backup_restore
and backup_policy. Writes require the current revision. No interface returns
file contents. Keep the private audit journal with the vault.

## Disaster recovery

If the monitor or lobby is lost, choose a numbered point from the private
vault. Use an empty, private, root-owned output directory on healthy storage.
Use an image supporting the manifest version. The following operation works
without production access and refuses to overwrite existing output.

~~~sh
docker run --rm --network none --read-only --cap-drop ALL --tmpfs /data \
  --tmpfs /tmp -v "$VAULT:/vault:ro" -v "$OUTPUT:/output" \
  "$IMAGE" node /app/server/dist/src/services/restore.js "$ID"
~~~

Before production activation, drain games and lock admission. Stop the release
controller, recovery service, monitor, mailer, lobby and worker slots. Preserve
the current DB directories with sidecars and configuration for rollback.
Prepare new private database directories from the verified restore tree.
Never mix an older database with existing WAL, SHM or journal files. Match
the mounted paths and permissions, including the shared game-service directory
for every slot. Preserve separate array mounts as described in the [storage
guide](UNRAID_DEPLOY.md#storage-and-migration).

Review account deletions, consent, sessions, agent grants and changed privileges
since the point before allowing traffic. Reapply revocations and deletions.
Reconcile old reservations and pending deliveries or approvals. Inspect
stack and release state together, especially if a release was in progress.
Prefer current trusted deployment configuration when restoring player data.
Recover lost configuration only after reviewing host paths, image digests and
rotated secrets. Start with admission closed and outbound mail disabled. Check
logins, progress, worker ownership and controller health before reopening.
Roll back with the preserved directories if checks fail.

## Future off-site copies

Only finalized numbered bundles are candidates for a future remote sink.
Keep separate credentials, encryption keys and retention for the remote copy.
Require an authenticated encrypted envelope, verified remote download and
an isolated restore before counting remote coverage. No uploads run today.
