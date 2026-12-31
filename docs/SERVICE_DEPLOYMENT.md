# 🧩 Independent services

The single-host deployment keeps one public address and the same UDP ports. The [gateway](../deploy/services/gateway.conf) handles HTTP and WebSocket forwarding. It keeps the original Host and proxy chain for the trusted ingress. The [frontend](../server/src/services/frontend.ts) serves the website, signed Desktop feed and installers. Only the lobby receives authenticated API requests, launcher downloads and WebSocket upgrades. The lobby still owns rooms, player identity, admission and campaign credit. [Game workers](INDEPENDENT_GAMES.md) own active matches.

The [replay service](../server/src/services/replay.ts) parses uploaded recordings and owns the finished archive, including publication, indexing, retention, masking and bundles. The lobby authorizes access before calling the [private client](../server/src/services/replayClient.ts). Both processes see the same archive paths for authorized file streaming and metrics. Workers only write staging files. A failed publication leaves the game reservation and staged data intact for retry. Pending account masks must be delivered before reads resume. Do not start a second archive writer or mount the private socket into a worker.

## Failure boundaries

- A frontend outage interrupts page loads and installers. Existing lobby connections and matches can continue.
- A lobby outage interrupts API requests and WebSockets. The gateway and frontend remain available. Active workers retain their UDP sockets. Waiting rooms still live in memory.
- A replay outage delays uploads, archive reads and completion processing. Never delete pending control records to release capacity.
- The gateway remains a single ingress. A future standby lobby must acquire the existing admission lock before accepting traffic. Never direct traffic to two active writers.

Use the [rolling deployment guide](ROLLING_UPDATES.md) and [scaling settings](WORKER_SCALING.md) for operator controls. Keep the network owner stable and reserve internal loopback ports 18453 and 18454. Only the infrastructure controller needs host Docker access.
