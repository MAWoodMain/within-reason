# Within Reason Updater

For Unraid 7.2+ with Bash, jq, curl, flock, Docker and a single running
DockerMan container named within-reason. Requires the standard GHCR latest
image, admin token configured in the server, Docker health check, writable
/data bind mount and either a static br0 address or host networking.
Exclude this container from other updaters. Keep appdata backed up.

Install the raw, commit-pinned within-reason-updater.plg URL under Plugins →
Install Plugin. Review it first, as Unraid runs plugins as root. The manifest
contains the complete installation and runs offline at boot. Plugin updates
track master after merge. Under Settings → Within Reason Updater verify
the first check, choose automatic updates and Apply. Monitor is the initial
policy. Pause stops future checks. Remove through Plugins to unschedule.
Settings and quarantine survive uninstall.

Every minute the worker checks the local server using docker exec. No NAS
network route to br0 or extra credential file is required. Every five minutes
it pulls latest, comparing the local image ID with the running container.
A newer tag can download during games. A server with protocol 1 never automatically downgrades to a legacy build.
The lock becomes available when the server changes reach the normal CI image.

Before protocol 1 the old server cannot lock admission. The plugin
requires zero rooms and zero reservations at successive one-minute samples
for the quiet period, then checks again immediately before stopping. A join
in that final gap is still possible. For zero tolerance, keep Monitor enabled
until the first maintenance-capable release is installed manually.
Legacy releases verify Docker health and the admin rooms API. If rollback
is needed but an active replacement cannot be confirmed empty, both containers
are retained for manual review. Protocol 1 upgrades use a 90-second atomic admission lease. Replacement servers
start with a bounded maintenance deadline until health and admin checks pass.

The worker uses Docker Engine locally to preserve the running container's
bind mounts, host config, network, labels and environment overrides. It does
not edit the saved XML template. Image defaults that were explicitly set
to the same value are indistinguishable from inherited defaults. Review
template changes separately. Unsupported configurations defer deployment.
The original container remains stopped as within-reason-previous during
validation. On failure the worker restores it and quarantines the image ID.
A different release retries automatically. Rollback does not revert /data.
If power fails mid-swap, pause updates, inspect both containers and their
image IDs, and ensure only one uses the data directory and IP. Restore the
original name before restarting the previous container. The worker refuses
further deployments while within-reason-previous exists.

Regenerate with python3 unraid/package.py after changing any source. Run
bash unraid/test.sh for the simulated Docker tests, npm run build and npm
test for the application. Check the page and Unraid notifications after
installation. History and current state are in RAM under /var/run/within-reason-updater.
