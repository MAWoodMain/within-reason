# 🔌 Port management

Open **Admin → Infrastructure → Port management**. Expand Infrastructure in the sidebar to see its pages. Sections start collapsed and remember their state while you navigate in the portal.

1. Configure UDP forwarding on the router and publish the corresponding container ports. Each row describes one existing rule. The panel does not change router or Docker settings.
2. Enter the public port first and the container port second. For example, map public UDP 30001 to container UDP 8452, then 30007 to 8454. Players connect to game.example.com on 30001 or 30007. The engine listens on 8452 or 8454. Each column must contain unique whole numbers from 1 through 65535.
3. For a router range choose **Add range**, enter the first and last public ports and leave the first container port blank for matching numbers. Set a different starting container port for a translated range. **Add to list** skips identical rows and rejects conflicts. Check the results and choose **Apply changes**. Editing a pair schedules a check after a short pause. **Test idle ports** checks all idle rows in sequence. Check results are advisory and last only while this page stays open. Active mappings stay locked until cleanup completes.
4. Open **Game servers** to set **Concurrent games**. Two saved pairs allow at most two games. Adding rows leaves the current limit unchanged. Removing rows previews reductions to concurrent games, minimum workers and spare workers before saving. Restoring server defaults in Game servers keeps your mappings.

Before any edits the list uses the host's consecutive ports with matching public numbers. Local execution can use any available container ports. Independent workers have fixed container ports, so only pairs matching provisioned slots count toward capacity. Extra forwarded pairs stay saved for future workers. Update the [scaling controller](WORKER_SCALING.md) before excluding slots. The lobby and workers must share the gameplay network namespace for bind checks. If the host range changes, saved worker mappings outside it are excluded from allocation. If none remain, no new games can start until you add a usable mapping.

## External checks

By default the lobby briefly binds an idle IPv4 UDP port. **Local bind only** confirms that the socket is available. **Cannot bind** indicates a local conflict or permissions issue. The check temporarily excludes this port from new starts.

For external testing, run the [sender](../deploy/port-check.mjs) on a machine outside the game network with Node 22 or later.

- Set WR_GAME_IPV4 to the public IPv4 address of the game network. Set WR_PUBLIC_PORTS to the permitted public ports separated by commas, for example 30001,30007. Update this list when adding new external ports.
- Set WR_PORT_CHECK_TOKEN on the sender and the lobby to the same dedicated random secret of at least 32 characters. Use private deployment settings. Keep it separate from admin credentials.
- Start the sender with `node deploy/port-check.mjs`. It listens on loopback TCP 8098 by default. Set PORT to change this. Reverse proxy POST /check over HTTPS and limit access to the lobby's outbound address. Set WR_PORT_CHECK_URL on the lobby to the full HTTPS endpoint including /check. Restart affected services when idle.
- Use **Retest**. **Verified** means the expected one-time packet arrived on the specified container port. **No reply** means the sender accepted the request but the packet did not arrive in five seconds. Check routing, port publication and firewalls, then retry. **Tester unavailable** means the external service could not confirm sending. Check its address, credentials and port allowlist.

The sender only sends to its configured address. The check covers one inbound UDP path from that sender at that time. It does not test DNS, IPv6, return traffic or a complete game handshake.
