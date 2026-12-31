# Independent game workers

The [Compose overlay](../docker-compose.games.yml) runs one lobby and one worker container per provisioned UDP port on a single Linux host. A worker runs one match at a time, including its dedicated server, AI processes, autohost socket, reporting and replay capture. The lobby can restart while players remain connected to that UDP port. Waiting rooms checkpoint to the private game database. Reconnect with the original link and browser session before the host grace or idle deadline expires.

The standard [single-container setup](UNRAID_DEPLOY.md) stays available. Switching modes requires an idle server. A local match cannot be handed to a worker halfway through.

## First installation

1. Finish all games. Remove the retired Within Reason Updater from Unraid and disable other automatic container replacement for this stack. Stop the old lobby, back up its data and retain its image for rollback. Keep the same public gameplay address, host secret and account database.
2. Use a **single local filesystem** with working SQLite locks and atomic directory renames. Keep all paths on that filesystem. Use a direct local pool path on Unraid, outside mover and network shares. Keep the original data private. Do not mount a Docker socket. The overlay uses host networking, so the host must own the forwarded address. A dedicated br0 address from an old container does not automatically follow it.
3. Set these Compose variables alongside the existing lobby settings. Choose an image built from this implementation, pinned by digest or commit tag. Both services must start from the same build.

| Variable | Meaning |
| --- | --- |
| `WR_GAME_IMAGE` | Immutable Within Reason image reference |
| `WR_GAME_DATA` | Absolute path to the existing appdata root on the Docker host |
| `WITHIN_REASON_MAX_GAME_SERVERS` | Number of worker containers and UDP port ceiling, starting at 8452 |

4. Create private directories `game-service`, `cache` and `match-archive/.workers` under that root if missing. The application creates `game-service/control` with mode 0700. Only trusted services may read or write this directory. It contains launch data, active room credentials, session bindings and replay data until cleanup. Keep it out of downloadable shares. Workers share the cache, metrics and staging directories without mounting the accounts database or receiving the admin token.
5. For an existing installation, **preserve metrics**. With all writers stopped, move the existing `metrics.sqlite` and any matching `-wal` and `-shm` files together into `game-service/` after backup. Do not overwrite another database. Both services use this location. Leave accounts, infrastructure settings, strategies and the finished archive in their existing locations. Keep the configured public UDP range forwarded to this host.
6. From the repository root, validate and launch the stack. The quiet validation avoids printing secrets.

```sh
docker compose -f docker-compose.yml -f docker-compose.games.yml config --quiet
docker compose -f docker-compose.yml -f docker-compose.games.yml up -d
```

Check **Admin → Infrastructure**. Expect one compatible worker per port. Lower **Concurrent games** to change admission immediately. This leaves the underlying containers running. Unavailable workers and workers on other builds do not accept new games. The lobby never falls back to running games locally in this mode.

On a [scaling deployment](WORKER_SCALING.md) the controller also starts and stops idle workers. The replicated overlay alone has no controller.

## Replace only the lobby

First test on a staging host with a human client and a bot. Start a match, note its UDP port and confirm the client is playing. Recreate only the lobby with the same pinned image.

```sh
docker compose -f docker-compose.yml -f docker-compose.games.yml up -d --no-deps --force-recreate within-reason
```

Verify uninterrupted play, automatic lobby reconnection, the same reserved port and no second launch. Finish the match and check for one archive, correct progress and a free slot. Test another match ending during lobby downtime. Results and campaign credit should appear after recovery. Test a replay resume and a late spectator before production rollout.

Avoid stack-wide restarts, scale-down, worker recreation, changing the port range or switching storage during games. Worker shutdown requests drain, subject to Docker's grace period. A worker or host crash still ends its game. This phase supports lobby replacement with a compatible schema and runtime. For manual changes update both images while idle. For automated upgrades use [rolling updates](ROLLING_UPDATES.md).

## Recovery and implementation

- The [controller](../server/src/games/controller.ts) records the attempt, immutable launch and room checkpoint in one transaction. It restores leases before accepting HTTP requests. Browser memberships retain their original expiry. Account checks still use the current login database. Only active attempts and unconsumed completions are restored.
- [Workers](../server/src/games/worker.ts) hold a SQLite write lock on a separate file for each port. Another lock excludes a second lobby. The local [control database](../server/src/games/store.ts) carries version-matched launches, attempt-specific commands and the latest progress. Heartbeat loss prevents admission. It never authorizes a duplicate launch. A replacement taking the released lock marks an interrupted attempt failed. Do not delete lock files or control records to free a slot.
- Startup is serialized for the shared downloader. Each running container keeps its own engine and AI processes. The lobby verifies pinned mutator bytes on reattachment. Preserve the cache. A missing pin or incompatible port range requires restoring the original files or configuration.
- Workers stage recordings under `match-archive/.workers`. The [replay service](SERVICE_DEPLOYMENT.md) or the embedded archive owner publishes finished recordings, applies pending account masks and manages retention after engine cleanup. Post-game summaries can therefore appear later than in local mode. Reserve space for active and unpublished games beyond the archive budget. If publication fails, restore storage access and space. The lobby retries while retaining the slot.
- To return to local execution, wait for all slots to release and verify archive publication. Stop both services, move the closed metrics database and sidecars back, then start the original single-container configuration on the same data root. Never run both modes concurrently.
