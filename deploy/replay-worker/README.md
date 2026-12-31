# Dedicated replay worker

Run one worker on a separate Linux x86-64 machine or VM with dedicated compute, storage and network capacity. The game server coordinates jobs over HTTPS. It does not need the unit, its dependencies, or access to this machine. A worker sharing the game host, disk or uplink can still cause contention. Use a separate network or bandwidth shaping if necessary.

The [systemd unit](within-reason-replay.service) is opt-in. It limits the process tree to one CPU, 4 GiB RAM, no swap, 128 tasks and low I/O priority. It requests read and write limits of 64 and 32 MB/s respectively for the sandbox device. Use cgroup v2 and a local block-backed filesystem with the I/O controller enabled. These limits do not cap total disk space. Allocate a separate volume with space for the engine, game packages, maps, temporary tables, evidence and at least 4 GiB of free headroom. Monitor actual disk use. The sandbox must permit execution of the verified engine binaries.

## Prepare the worker

1. On a dedicated Ubuntu 24.04 x86-64 host, install Node.js 22.13+ with npm on the system PATH, Python 3.11+ with venv, curl, 7z, CA certificates and the stock Recoil runtime libraries. For example, after provisioning Node.js:

   ```sh
   sudo apt-get update
   sudo apt-get install -y python3-venv curl 7zip ca-certificates libsdl2-2.0-0 \
     libatomic1 libcurl4t64 libgcc-s1 libjsoncpp25 liblzma5 libminizip1t64 \
     libstdc++6 libunwind8 zlib1g
   command -v node npm 7z curl
   ```

   If the archive utility only provides `7zz`, install a compatible `7z` command such as Ubuntu's `p7zip-full`.

2. Use a separate build account to check out the same reviewed revision as the server under `/opt/within-reason`. Keep the checkout and virtual environment read-only to the service user. From this checkout run:

   ```sh
   npm ci
   npm run build:server
   python3 -m venv .venv
   .venv/bin/python3 -m pip install duckdb==1.5.2
   .venv/bin/python3 -B scripts/public-replays/service.py --help
   ```

3. Create the unprivileged account and private storage. Mount any dedicated volume at the sandbox path before assigning ownership.

   ```sh
   sudo useradd --system --user-group --no-create-home --shell /usr/sbin/nologin wr-replay
   sudo install -d -m 0700 -o wr-replay -g wr-replay /opt/within-reason/.test-sandbox
   sudo install -d -m 0700 /etc/within-reason
   sudo touch /etc/within-reason/replay-worker.env
   sudo chmod 0600 /etc/within-reason/replay-worker.env
   sudoedit /etc/within-reason/replay-worker.env
   ```

   To continue an existing observer study, securely provision its private key at `/opt/within-reason/.test-sandbox/public-duel-pseudonyms.key` before the first job. Restrict it to the service account with mode 0600. Without the same key the worker cannot recognize returning players from that study.

4. Set only `WITHIN_REASON_URL` (the HTTPS origin, for example `https://play.example.com`) and `WITHIN_REASON_REPLAY_IMPORT_TOKEN` (the same independent random credential configured for public import on the server) in the root-owned file. Use one `NAME=value` assignment per line. Keep admin, strategy and match diagnostics credentials off the worker. Do not print the environment or put secrets in command arguments.

   The worker can download supported assets. For an existing read-only asset collection, optionally set `BAR_DATA_DIR` and `BAR_ENGINE_DIR` to absolute paths accessible to the service, outside home directories. The unit hides user home directories. Provide outbound HTTPS to the server, public BAR tables and demos, BAR asset services and official engine release hosts, plus DNS and loopback networking. No new public listener is needed.

## Start, verify and maintain

```sh
sudo systemd-analyze verify deploy/replay-worker/within-reason-replay.service
sudo install -m 0644 deploy/replay-worker/within-reason-replay.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now within-reason-replay.service
systemctl is-active within-reason-replay.service
```

Confirm a fresh worker check-in in the administration dashboard. Enable scheduling there when ready and check that discovery populates the queue. Check the first accepted duel in the [strategy library](../../docs/STRATEGY_LIBRARY.md). The service polls even when scheduling is disabled, restarts after unexpected failures and terminates its process group when stopped.

Pause scheduling before maintenance and wait for active work to stop. Run `sudo systemctl stop within-reason-replay.service` before updating the checkout or moving storage. Preserve the private sandbox and pseudonym key across updates. Keep the worker and server revisions aligned. Rebuild the server dependencies, reinstall the unit if it changed, reload systemd, restart the service and confirm a fresh check-in before resuming scheduling. For a permanent shutdown, disable scheduling and run `sudo systemctl disable --now within-reason-replay.service`.
