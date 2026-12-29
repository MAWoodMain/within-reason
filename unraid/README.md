# Within Reason Updater for Unraid

Keep a [Within Reason](../README.md) game server up to date without scheduling
restarts during matches. This Unraid plugin checks for new Docker images,
waits for the server to be idle, then replaces the container and checks its
health. You can run several servers, including compatible forks, and choose a
different policy for each one.

For example, you can update your regular server after five quiet minutes,
monitor a test fork without restarting it, and leave a tournament server
disabled. **New matches are disabled by default.** Upgrading from the original
plugin preserves the existing policy for the original server.

## Before you install

- Use Unraid 7.2 or newer with Docker enabled. The plugin has been tested on
  Unraid 7.4.1. [Set up your game server first](../docs/UNRAID_DEPLOY.md).
- Check that the container reports **healthy** in Docker. Set a strong
  `WITHIN_REASON_ADMIN_TOKEN` in the game container. The plugin uses it
  inside that container. You do not need to paste it into the plugin.
- Use a trusted repository and a tag you want to follow, such as
  `ghcr.io/mawoodmain/within-reason:latest`. A fork needs compatible lobby
  and health APIs. See [Compatibility](#compatibility) for the full list.
- Back up your appdata. Give each server its own writable `/data` directory
  and its own IP or ports. Exclude managed servers from other automatic
  updaters so a second scheduler cannot restart them during a game.

## Install and enable

1. In the Unraid web interface, go to **Plugins → Install Plugin**.
2. Paste the URL below and click **Install**. This is a commit-pinned build.
   Unraid runs plugins as root, so [review the installer](https://github.com/MAWoodMain/within-reason/blob/714a9d0dbf19c29e4b7d831925eab7c2c1eebc9c/unraid/within-reason-updater.plg)
   before installing it.

   ```text
   https://raw.githubusercontent.com/MAWoodMain/within-reason/714a9d0dbf19c29e4b7d831925eab7c2c1eebc9c/unraid/within-reason-updater.plg
   ```

3. Open **Settings → User Utilities → Within Reason Updater**. Allow up to a
   minute for the first scan, then reload the page if prompted.
4. Find your server by its container name and full image reference. Check the
   match reasons. Choose **Monitor only** and click **Apply**.
5. Select **Check now**. Verify the lobby counts and running image.
   A successful registry check shows **Up to date** or an available image.
6. When ready, choose **Automatically update when idle**, set the quiet
   period, and click **Apply**. Repeat for any other servers you trust.

**Older server builds** cannot lock new joins. The updater requires zero rooms
and reservations at consecutive checks and checks once more before stopping.
A player can still join in that final gap. If you cannot accept that risk,
stay in Monitor only until a maintenance-capable server is installed.

## Everyday use

| Update policy | What happens |
| --- | --- |
| Disabled | The local scan still lists the container. No lobby checks, image pulls or restarts for this instance. |
| Monitor only | Checks lobbies and downloads new images. Leaves the running container alone. |
| Automatically update when idle | Checks readiness and switches empty servers after download. Idle rooms and older servers still use the configured quiet period. |

Status refreshes every ten seconds. Look under **Next** to see what the server
is waiting for. **Refresh status** reads the latest results without triggering a
download or discarding your edits. Expand **Recent deployments since boot** to
see successful updates and failures.

To start a registry check immediately, save your policy with **Apply** first.

- **Check & update now** checks for a new image and switches when the server
  is idle. Players, running games, the quiet period and quarantine still apply.
- **Check now** in Monitor only mode downloads the image and leaves the
  running server alone.

The server stays online during downloads. Docker may spend several minutes
extracting layers on a busy disk. The elapsed time and timeout show how long
the step has run and its limit. Layer counts reflect the progress Docker has
reported so far. They cannot predict when the server will switch.

**Disabled** stops future checks. Let any replacement already in progress
finish before manually changing the container.

The updater follows the configured tag. A server on `myorg/within-reason:beta`
stays on `beta`. Renaming the container or changing the image reference creates
a separate selection. Check the policy again after editing either. Recreating
a container with the same name and image reference reuses its saved policy.

To uninstall, open **Plugins → Installed Plugins** and remove Within Reason
Updater. This removes the schedule and plugin files. Your game containers,
appdata, saved policies and failed-image records remain.

### Finding a missing fork

Discovery scans Docker containers on this Unraid host, including stopped
containers. It checks for variations of “Within Reason” in container names,
image references and image metadata, plus server-specific settings or the
maintenance label. A match is a suggestion. The plugin does not search remote
registries for other people's repositories.

If your fork has no recognizable metadata, edit the container in Unraid
Docker and add a **Label** with key `me.mawood.within-reason.discover` and
value `true`. Applying Docker edits can restart the server, so do this when
idle. Refresh the updater after a minute. The label makes the fork visible
without enabling updates.

## Troubleshooting

| What you see | What to check |
| --- | --- |
| No containers or an old scan time | Check that the array is started and Docker is running. Wait a minute and refresh. Check the discovery label if needed. |
| Container inactive | Start it from Docker when you want it running. The plugin never starts an intentionally stopped server. |
| Cannot read lobby status | Check the server's admin token, Node runtime and authenticated rooms API. Keep secrets out of support logs. |
| Registry pull failed | Check the image reference, network and registry access from the Unraid host. Private registries require working Docker credentials there. |
| Startup test failed | The live server has not been stopped. Check Docker storage and try Check & update now, or wait ten minutes for another attempt. |
| Server deferred maintenance | Even with zero players in rooms, open connections, writes or an existing maintenance lock can block the switch. The next scan retries. |
| Maintenance check timed out | Check Docker responsiveness. The running server may briefly hold a lock even if the response timed out. |
| Waiting for consecutive empty lobby checks | Older servers must have no rooms at all. An abandoned lobby can remain until its own timeout expires. |
| Unsupported configuration | Compare the container with the requirements below. A server with the maintenance protocol cannot automatically downgrade to an older protocol. |
| Failed image quarantined | Check the Unraid notification and server logs. A different image ID can retry automatically. |
| Interrupted deployment | Disable updates for that instance and follow the recovery steps below. |

## Compatibility

The automatic replacement path supports standalone Docker containers with
one network (host, standard bridge or a fixed IPv4 address on a named Docker network such as br0), bind
mounts only, a writable bind at `/data`, and the image's default command and
entrypoint. The server needs Node with built-in fetch, a Docker health check,
`/api/health` and the authenticated `/api/admin/rooms` response used by Within
Reason. The host needs Bash, Docker, jq, curl, flock and standard Unraid tools.

Compose services and images pinned by digest or image ID are listed for
reference only. Manage those through their original deployment method.
Names ending in `-previous` are reserved for rollback and excluded from scans.

## How updates work

1. A one-minute cron job scans Docker metadata. Each enabled instance gets
   its own lock, idle timer, settings, history and quarantine. Every five
   minutes the worker pulls the selected tag and compares the downloaded
   image ID with the running one. A changed tag can point to an older build.
2. The worker probes the server from inside its container. Connected members,
   game processes or reserved ports defer the update.
   For the original server and official image with maintenance support, the
   updater starts a test copy first. This gives cold storage time to load the
   server while the live instance stays online. The test has no network,
   published ports, production credentials or access to saved games. It
   checks local health with temporary data and can take up to ten minutes.
   The result is cached for ten minutes per image. A failed test leaves the
   live server alone. The updater checks activity again before switching.
   Protocol 1 servers use
   an authenticated 90-second maintenance lock to block new writes and
   WebSocket joins while the swap begins.
   If the final probe finds zero rooms, the plugin requests an immediate
   lock. The server checks again for rooms, clients, reserved capacity and
   writes before closing admission. A new room cancels the fast path.
   Older servers ignore the extra request field and retain the quiet period.
3. The worker saves the running configuration in memory, stops the old
   container and renames it to `<name>-previous`. It uses the Docker Engine
   socket to create the replacement with the original settings. Docker has
   up to two minutes to create the container. The saved Unraid XML template
   is unchanged. Overrides equal to an old image default cannot be
   distinguished from inherited defaults.
4. The worker verifies the network name, static IP, MAC and extra hosts
   before release. After startup, it allows up to three minutes to check
   the expected image, Docker health and server API. It repeats verification
   after five seconds. A protocol 1 replacement starts in maintenance mode
   with a bounded expiry. On success the worker reopens the server and
   removes the stopped backup container.

### Recovery

On failed validation the worker attempts to restore the original container
and quarantines the failed image for that instance. **Rollback cannot undo writes
to `/data`.** The worker checks for players on
legacy servers. If a startup lock may have expired, the updater requires
a fresh maintenance lock before removing a running replacement. If these
checks fail, it keeps both containers for review.

After a power loss or interrupted swap, inspect both containers in Docker.
Check image IDs, mounts and activity before stopping anything. Never run both
containers against the same data directory or IP. If restoring the original,
first ensure the replacement is idle and stopped, free the original name,
rename the stopped backup to its original name and start it. Verify health
and lobby access before enabling updates again. A remaining `-previous`
container blocks another deployment.

### Maintaining the plugin

Persistent settings and quarantine records live under
`/boot/config/plugins/within-reason-updater/`. The discovery inventory,
per-instance status and history live in RAM under
`/var/run/within-reason-updater/`. The self-contained installer works offline
at boot. Unraid checks the plugin manifest on the upstream master branch for
plugin updates, independently of the container tags.

Edit the source files in this directory and regenerate the installer from the
repository root. Keep the published install URL pinned to a tested commit.

```sh
python3 unraid/package.py
bash unraid/test.sh
bash unraid/test-trigger.sh
php -n unraid/test-page.php
npm run build
npm test
```

The shell tests simulate Docker operations, including discovery, opt-in,
custom tags, legacy updates, rollback and quarantine. The application tests
cover admission control and connected lobbies.
