# Where to change Within Reason

For a system diagram, see [Architecture](../README.md#-architecture). Start with the workflow below that matches the behavior you want to change.

## Machine access

[Account-linked agents](AGENT_ACCESS.md) use the [account database](../server/src/security/agents.ts) and an isolated [versioned router](../server/src/routes/agents.ts). Extend the shared capability list and enforce the same account and scope checks on every new command. Keep privileged controller operations outside this router.

## Runtime capacity

[Infrastructure](../server/src/orchestrator/infrastructure.ts) stores one revision per settings change. The [admin panel](../web/src/features/admin/InfrastructurePanel.ts) reads and updates it through authenticated GET and PUT requests to `/api/admin/infrastructure`. Writes include the last observed revision. A stale revision returns 409. [Server startup](../server/src/index.ts) binds the policy to local admission and lobby timers. [ServerPool](../server/src/orchestrator/serverPool.ts) checks the limit synchronously before claiming a UDP port. [Port management](PORT_MANAGEMENT.md) keeps reservations, worker slots and engine scripts on container ports. Room state and player launch payloads use the public side of each pair.

This is a single-writer design. [Runtime settings](../shared/src/contracts/lobby.ts) describe desired capacity separately from reservations. In [independent mode](INDEPENDENT_GAMES.md) the lobby owns admission, workers own execution, and a private SQLite database records the handoff. [Restart tests](../server/tests/independentGames.test.ts) cover abrupt lobby loss, graceful shutdown, client reconnect, AI lifetime, offline completion and slot reuse. The single-container path retains its original shutdown behavior.

The [release controller](ROLLING_UPDATES.md) owns Docker changes. The [rollout state machine](../deploy/releases/rollout.mjs) consumes revisioned admin requests and checks reservations before replacing an incompatible idle slot. The lobby and workers have no Docker access. [Worker scaling](WORKER_SCALING.md) uses the same serialized controller loop with separate policy, host adapter and admission checks.
The [service deployment](SERVICE_DEPLOYMENT.md) separates static traffic and the single archive writer from admission. Replay requests use a versioned private Unix socket.

## Public replay analysis

The [strategy library](STRATEGY_LIBRARY.md) separates the [operator worker](../scripts/public-replays/collect.py), [server analysis and storage](../server/src/strategy/), [machine client](../scripts/strategy-library.mjs) and [browser](../web/src/components/StrategyLibrary.ts). It uses its own credential scopes and database, independent of hosted matches.

## Mode ownership

Follow [adding a mode](GAME_MODE_AGENT_GUIDE.md) for the complete checklist. [Shared mode data](../shared/src/modes/) supplies defaults and choices. [Hosting forms](../web/src/features/modes/hostForms.ts) keep selections per dialog. [Server descriptors](../server/src/rooms/modes/) define the rules for creation, edits and launch. Keep engine-only changes on the script draft.

For seats, follow [human joins and moves](../server/src/rooms/customPlayers.ts) and [bots](../server/src/rooms/lobbyRoster.ts) to [capacity checks](../server/src/rooms/rosterSeats.ts). Test both [seat allocation](../server/tests/rosterSeats.test.ts) and [launch isolation](../server/tests/scenarioLaunch.test.ts).

## Follow a lobby edit

1. **Define the rule.** [gameModes.ts](../shared/src/gameModes.ts) maps each custom mode to a pack, bot permissions, Tier Start rules and unit eligibility. Replay resume has its own room type. Add message fields in [protocol.ts](../shared/src/contracts/protocol.ts), room state in [lobby.ts](../shared/src/contracts/lobby.ts) and saved settings in [catalog.ts](../shared/src/contracts/catalog.ts). Import shared APIs through `@within-reason/shared`.
2. **Display the control.** [RoomCatalogs](../web/src/features/lobby/roomCatalogs.ts) loads maps, units, settings and presets for the active room. [ModOptionsPanel](../web/src/components/ModOptionsPanel.ts) coordinates the settings panels. The [unit picker](../web/src/features/lobby/settings/CustomUnitsPanel.ts), [map picker](../web/src/components/MapPicker.ts), [start box editor](../web/src/features/lobby/maps/startBoxEditor.ts) and [preset toolbar](../web/src/features/lobby/settings/PresetsToolbar.ts) own their controls. See [roster actions](../web/src/features/lobby/roster/rosterActions.ts) for team changes. Lobby styles live under [components](../web/src/components/). Shared variables live in [tokens.css](../web/src/tokens.css).
3. **Apply the change on the server.** The [server entry point](../server/src/index.ts) connects [HTTP routes](../server/src/routes/customRooms.ts) and [WebSocket configuration commands](../server/src/websocket/configuration.ts) to [RoomManager](../server/src/rooms/roomManager.ts). Check [initial creation](../server/src/rooms/customRoom.ts), [edits and presets](../server/src/rooms/lobbyEdits.ts) and [roster actions](../server/src/rooms/lobbyRoster.ts). Keep common validation in [lobbyValidation.ts](../server/src/rooms/lobbyValidation.ts). Register mode-specific rules in [scenarioRules.ts](../server/src/rooms/scenarioRules.ts). [Room archive selection](../server/src/mutators/roomArchives.ts) controls how packs are composed for creation, edits and launch.
4. **Check the final match.** [Custom launch](../server/src/rooms/customLaunch.ts) and [replay launch](../server/src/rooms/resumeLaunch.ts) translate room state into teams, slots and game options. [MutatorService](../server/src/mutators/mutatorService.ts) packages custom content. [MatchRunner](../server/src/orchestrator/matchRunner.ts) coordinates [asset preparation](../server/src/orchestrator/matchAssets.ts), [isolated directories](../server/src/orchestrator/matchIsolation.ts), [start scripts](../server/src/orchestrator/scriptGenerator.ts) and [process lifetimes](../server/src/orchestrator/matchProcesses.ts).

For a regression, pair a browser test with the relevant `server/tests/customRoomApi.*.test.ts` case. Assert that the accepted setting reaches the launch plan and that an invalid request leaves the room unchanged.

### Lobby feedback

The browser requests `sync=1` on the room WebSocket. Each connection starts with a
numbered full state after member-specific campaign progress has been applied.
Subsequent patches replace changed top-level fields and remove omitted keys.
After separate chat or match status events the next state is full. A revision
gap triggers a fresh connection. Older clients continue to get full states.
A new browser waits for a numbered snapshot before sending action envelopes.

[RoomSocketClient](../web/src/api.ts) tracks individual lobby commands by an
increasing ID per connection. The server checks live membership and permissions
and replies to the sender after handling the command. An acknowledgement means
the lobby accepted the action. Durable storage can still be pending. Keep
preset confirmation, chat and activity on their dedicated paths.

Only the local Ready display is speculative. Match eligibility, permissions
and seats come from the latest server state. Identical pending clicks are
suppressed while distinct settings edits remain possible. On rejection the
preview clears. If confirmation is missing after 45 seconds the client
reconnects without repeating the command. Check the refreshed room before
trying again. See the [socket tests](../server/tests/lobbyFeedback.test.ts)
and [client tests](../web/tests/lobbyFeedback.test.ts).

## Game data and native clients

| Change | Source and checks |
| --- | --- |
| A unit or faction | Follow the [unit](CUSTOM_UNIT_AGENT_GUIDE.md) or [faction](CUSTOM_FACTION_AGENT_GUIDE.md) guide. Refresh the [Field guide](FIELD_GUIDE.md#refresh-the-catalog) when designs, media or stats change. |
| Arms Race | Keep the [era schedule](../README.md#arms-race) in sync with the [unit rules and bonus choices](../mutators/arms-race/luarules/configs/). Run `npm run verify:arms-race` to check transitions in Recoil. |
| Tower Defense waves | [Blueprints](../mutators/tower-defense/luarules/configs/zzz_td_wave_blueprints.lua) feed the [planner](../mutators/tower-defense/luarules/configs/zzz_td_wave_plan.lua). The [preview encoder](../mutators/tower-defense/luarules/configs/zzz_td_wave_preview.lua) and [spawn queue](../mutators/tower-defense/luarules/gadgets/zzz_td_waves.lua) consume the same plan. Check [Lua fixtures](../server/tests/tdModePack.test.ts) and [engine scenarios](../scripts/verify/td/). |
| Built-in Tower Defense catalog | Edit [tdCatalog.ts](../shared/src/tdCatalog.ts). Run `npx tsc -b shared && node scripts/generate-td-catalog.mjs` and include the [generated Lua table](../mutators/tower-defense/luarules/configs/zzz_td_builtin.lua). |
| MOBA widgets | Use the [override guide](../scripts/moba_assets/widgets/README.md) to verify the upstream base and rebuild patches. [Shared widget rules](../mutators/moba-rift/luaui/include/moba_widget_rules.lua) control chat and team visibility. |
| Last Toll scenes | Use the [campaign registry](../shared/src/campaigns.ts) for story order, unlocks and statistics. Edit [mission timings](../mutators/last-toll/luarules/configs/zzz_lt_timing.lua) to keep the mission director and camera in sync. See [campaign production](ORDER_CAMPAIGN_PRODUCTION.md). |
| Desktop settings or launcher support | The Go launcher and Desktop share [profile IDs and labels](../launcher/internal/launch/settings-profiles.json). Read [Desktop compatibility](DESKTOP.md#game-settings-and-compatibility) before relying on new client behavior. |
| Match records | Start with [match reporting](../server/src/orchestrator/matchReportingSession.ts), [archive indexing](../server/src/archive/archiveIndex.ts) and the [admin views](../web/src/features/admin/). Read the [diagnostics guide](MATCH_TELEMETRY_AND_DEBUGGING_GUIDE.md) before investigating match data. |

## Local checks

Use Node 26, npm and Python 3. Some Lua fixtures also need a system Lua library. From the repository root run `npm ci`, then select the checks that cover your change.

```sh
npm test -- server/tests/gameModes.test.ts web/tests/roomBrowser.test.ts
npm run test:scripts
npm run typecheck
npm run build
npm run validate:units
npm test
```

The root test command builds shared and server code before Vitest runs. [Desktop](DESKTOP.md#build-and-run-the-beta) has a separate lockfile. Run Go tests from [launcher](../launcher/) with `go test ./...`. [Engine checks](../scripts/README.md) use local BAR content read-only and isolated worktree directories under `.test-sandbox/`. See [repository safety rules](../AGENTS.md#standing-safety-rules) and the relevant mode guide.

The historical analyzer and resume benchmarks are optional. They only run with the matching, approved test fixture at `.test-sandbox/fixtures/kings_assault_2026.09.03.sdfz`. Keep personal recordings outside this directory. Multi-lobby verification also discovers replay fixtures here.

## Independent service health

See [diagnostics](MONITOR.md) for outage access, service history, incident timelines and controller installation.

See [automation](AUTOMATION.md) for the independent stop switch, controller policy and approval queue.

See [operations notifications](NOTIFICATIONS.md) for account subscriptions, escalation and scheduled reports.

See [development feedback](DEVELOPMENT_FEEDBACK.md) for private issues, matched release comparisons and reviewed publication.
