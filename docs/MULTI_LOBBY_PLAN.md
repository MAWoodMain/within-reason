# Multi-lobby support and room browser

**Historical design.** The room browser and server pool have shipped. The original proposals below predate email sign-in. Accounts now store display names, and Can host controls room creation and host transfer. See [current access and server settings](UNRAID_DEPLOY.md) and [the multi-lobby verifier](../scripts/verify-multi-lobby.mjs).

Run one Within Reason deployment with one website and a configurable pool of dedicated game servers. People can create and prepare lobbies even when every game server is busy. Only starting a match consumes a server.

## Player experience

1. On the first visit to `/`, ask for a player name immediately. Migrate any valid saved name, apply the server's 32-character name rules, and keep the preference locally without an expiry. Provide **Change name** in the browser. Changes apply to future joins and creations, preserving identities in existing games.
2. Returning players land in the room browser. Show the number of game servers in use separately from the list of lobbies. Include empty, loading and retry states. Refresh the list without disrupting an open dialog.
3. List every lobby. Show only the current host's name and the human player count as roster information. Exclude AI and spectators. Never publish the rest of the roster, chat, passcodes, member tokens or launch data.
4. **Join** enters an open room directly. A padlock indicates a protected room and **Join** prompts for its passcode. Show **Spectate** for active matches that support live spectators and **Rejoin** for a valid membership. A protected room requires the same access to spectate. Show unavailable actions as disabled with a reason.
5. Keep `/room/<id>` invite links. Collect a missing name first, then open the intended room. Reloading a room restores that room. Visiting the homepage never forces the user back into their last room.

| Lobby | Mode | Map | Host | Players | Status | Action |
| --- | --- | --- | --- | ---: | --- | --- |
| 🔒 Thursday Night BAR | Standard | All That Glitters | Alex | 6 | Waiting | Join |
| Hold the Line | Tower Defense | Whaletail Pier | PlayerTwo | 3 | Waiting | Join |
| Mid Lane Practice | MOBA | Summoner's Rift | Alex | 8 | In game | Spectate |
| Second Chance | Resume Replay | Supreme Isthmus | James | 4 | Waiting for server | Rejoin |

### Hosting

Put **Unlock room creation** in the top-right corner. Use the existing rate-limited host login with `WITHIN_REASON_HOST_SECRET`. After login, show **Create lobby** above the list and offer **Lock room creation**. Enforce creation permission on the server for every mode, including replay uploads. Hosting access alone gives no control over another person's room.

Reuse the initial settings in [CreateRoom.ts](../web/src/components/CreateRoom.ts) in one accessible modal. Use the saved player name automatically. Give every room a title and an optional passcode, blank by default. Keep the existing in-room setup tools.

| Mode | Initial options to preserve |
| --- | --- |
| Standard | Standard BAR lobby setup |
| MOBA | Quick team and bot setup, commander rules |
| Tower Defense | Layout, wave preset, difficulty, Classic BAR or Skyfair |
| Resume Replay | File or URL, starting timestamp |

Use **Standard** wherever the UI currently calls the ordinary BAR mode “Custom Game”, including the browser, creation flow, lobby, presets and admin display. Preserve “custom units” and other unrelated terminology. [Shared types](../shared/src/types.ts) already distinguish game mode `standard` from room type `custom`, which also covers MOBA and Tower Defense. Preserve the wire format, saved presets and archived matches.

## Access and ownership

| Action | Host | Editor | Player |
| --- | :---: | :---: | :---: |
| Ready up and adjust own slot within mode rules | Yes | Yes | Yes |
| Edit maps, boxes, teams, bots, game options and custom units | Yes | Yes | No |
| Move other players or edit replay position | Yes | Yes | No |
| Grant or revoke editing, kick players or close lobby | Yes | No | No |
| Start, force-start or stop a match | Yes | No | No |

- Start with only the creator as host. Give the host a **Grant edit access** / **Revoke edit access** button on each other player's roster entry. Mark editors visibly. Apply changes immediately, including on already-open sockets. Preserve match-time editing restrictions.
- On deliberate host departure, promote a connected member immediately. On an unexpected disconnect, allow 60 seconds to reconnect after the last socket for that member closes. Prefer editors, then regular players, then spectators. Break ties by longest continuous connection and stable member ID. If nobody remains, elect on the next eligible connection after the grace period.
- Keep exactly one host when eligible members are present. A former host returning after migration rejoins as a regular member. Promotion grants authority in that room only. It must work without the creation secret. Broadcast the new host to the room and update the browser listing.
- Close empty, inactive rooms after 15 minutes. Cancel cleanup on rejoin. Never terminate a starting, running or stopping match because browser tabs closed. Keep the lobby after a match for feedback and rematches. Stop the match before closing a live room.

### Remembering access

| Data | Proposed handling |
| --- | --- |
| Player name | Local preference until changed or browser data is cleared. Allow temporary use if storage is unavailable. |
| Creation unlock | Renew the signed HttpOnly host cookie on return visits. No scheduled re-entry for regular users. Explicit locking, secret rotation or browser expiry can require login again. Never store the raw secret in the browser. |
| Room access | Remember verified membership per room for at most 24 hours from authentication. Never renew this deadline on a refresh. Clear the old shared passcode cookie and remove automatic passcode reuse across invite links. |

Use a browser session ID in an HttpOnly cookie with a server-side map of room memberships. Each tab selects its own room via the URL. Scope reconnect, leave, kick and expiry to that membership. Keep the host unlock separate. Validate the deadline on every credential used to reconnect, including the WebSocket and launcher paths. Expiring remembered access must not kill an active game. Do not cache authority in tab storage.

Browser cookie lifetimes are finite, so the host cookie needs renewal on use. See [Chrome's cookie lifetime guidance](https://developer.chrome.com/blog/cookie-max-age-expires) and [OWASP's storage guidance](https://cheatsheetseries.owasp.org/cheatsheets/HTML5_Security_Cheat_Sheet.html).

## Deployment and allocation

Proposed Unraid configuration for five simultaneous matches, using the existing hostname, HTTPS proxy and installation volume.

```yaml
environment:
  PORT: "8453"
  BAR_HOST_PORT: "8452"
  WITHIN_REASON_MAX_GAME_SERVERS: "5"
  WITHIN_REASON_LOBBY_IDLE_TIMEOUT_MINUTES: "15"
  WITHIN_REASON_HOST_DISCONNECT_GRACE_SECONDS: "60"
```

- Treat `BAR_HOST_PORT` as the first UDP game port. Three servers use UDP 8452–8454, five use UDP 8452–8456. Forward the configured range to the same internal ports. TCP 8453 remains behind the reverse proxy. The existing [Compose deployment](../docker-compose.yml) uses host networking.
- Default to one game server when the new setting is absent so existing deployments need no extra forwarded ports. Validate positive integer counts, timer values and the final port at startup. Report unavailable ports clearly.
- No fixed waiting-room limit. Retain upload size limits, authentication rate limits and idle cleanup. Track replay memory separately because the current implementation retains parsed replays and demo buffers even while waiting. Bound cache growth and move dormant replay data to private temporary storage if load testing requires it.
- Rooms are in memory. A service restart clears lobbies and stops all game processes. Preserve the shared asset cache, presets, archive and valid creation unlocks when the configured secret is unchanged.

### Start and release sequence

1. Poll available capacity every **10 seconds** while waiting and refresh on returning to the tab. When full, disable **Start match** with “Waiting for available game server”. Keep settings and ready controls usable. Re-enable when capacity and the existing readiness checks permit. The host still clicks Start. There is no automatic launch or guaranteed queue order.
2. On Start, check the current host, room state and readiness again. Reserve one free port and mark the room as starting in a single synchronous operation before any asynchronous preparation. If two rooms compete for the last port, exactly one succeeds. The other retains its settings and gets a retryable capacity response.
3. Bind the reservation to the room and a unique match attempt. Pass its port to the dedicated process, AI workers, resume script and launcher payload. Reject premature launch requests. The [launcher](../launcher/internal/launch/launch.go) already consumes a dynamic host port.
4. Keep the reservation until dedicated and worker processes have exited. Release once on normal completion, cancellation, crash, startup failure or shutdown. Handle game-over feedback separately from process cleanup. Ignore stale callbacks from older attempts. A rematch can receive a different port.

## Implementation sequence

| Step | Work and primary code locations | Completion check |
| --- | --- | --- |
| 1. Room isolation | Replace the singleton in [RoomManager](../server/src/rooms/roomManager.ts) with a registry keyed by room ID. Remove replacement, current-room fallbacks and single-room shutdown in [server routes](../server/src/index.ts). Scope preview caches, downloads, chat, telemetry, post-game notes and [interviews](../server/src/archive/adminRoutes.ts) by room and match. | Creating or closing B leaves A's sockets, downloads, game and reports intact. |
| 2. Server pool | Add a port allocator shared by both launch paths. Reuse the per-room runner map and isolated work directories in [MatchRunner](../server/src/orchestrator/matchRunner.ts). Coordinate concurrent downloads and shared cache writes. Add capacity polling to [LaunchPanel](../web/src/components/LaunchPanel.ts). | Five busy servers leave a sixth room fully usable. Releasing one enables a manual start within one polling interval. |
| 3. Permissions and membership | Update [session cookies](../server/src/security/sessionCookie.ts), shared contracts, REST and WebSocket authorization. Read live roles for every action, including replay replacement before upload. Add roster controls in [RosterBoard](../web/src/components/RosterBoard.ts) and implement host migration. | A promoted host can start immediately. An editor cannot start by sending a direct message. Leaving one tab preserves membership in other rooms. |
| 4. Browser and setup | Add a public, allowlisted `GET /api/rooms` summary, a lightweight capacity response and per-browser rejoin state. Update [main.ts](../web/src/main.ts), [preferences](../web/src/cookies.ts), [API client](../web/src/api.ts) and the creation forms. | First visit, returning visit, deep links, optional passcodes, all four modes and multi-tab rejoin work on desktop and mobile. |
| 5. Operations | Add an admin-only live lobby view in [AdminPortal](../web/src/components/AdminPortal.ts) with capacity, waiting rooms, duration, process counts, CPU and RAM. Keep emergency stop and close behind separate admin authorization. Update Compose, Docker, README and the [Unraid guide](UNRAID_DEPLOY.md). | Operators can identify and terminate an abandoned match without affecting other rooms. |
| 6. Verification and rollout | Run the checks below and record measured results before choosing production capacity. | Verify three concurrent games first and raise to five if the host sustains the workload. |

## Acceptance tests

- [ ] Run `npm run typecheck`, `npm run build` and `npm test`. Replace tests that expect room replacement or mandatory passcodes. Cover identical display names in separate rooms, invalid tokens, private data in public summaries and cross-room socket isolation.
- [ ] Exercise simultaneous starts, double-clicks, occupied ports, failed downloads, worker crashes, stop during startup, late callbacks, rematches and full shutdown. Check that every reservation returns exactly once and no processes remain.
- [ ] Use controlled clocks for the 10-second poll, disconnect grace period, empty-room expiry and 24-hour access limit. Test explicit leave, multiple tabs for one member, revocation, promotion without a host cookie and reconnect before and after migration.
- [ ] Test keyboard navigation and mobile layouts, including a poll while typing a passcode. Verify the launcher receives the assigned port and spectators reach the right match. Warn before a second launch when an existing launch can be detected.
- [ ] Run isolated headless Recoil matches using `--isolation-dir` and `--write-dir` under `.test-sandbox/`. Never write to a local BAR installation. Mix Standard, MOBA, Tower Defense and replay resume. Confirm demos, interviews and telemetry stay with the correct match.
- [ ] Benchmark three, four and five concurrent games on the Ryzen 7 5800X with roughly 24 GB normally free. Record CPU, peak memory, simulation speed, join latency and impact on normal server workloads, including AI-heavy games. Keep the highest stable count with headroom. Five remains an unverified target.
