# Development scripts

Use the root npm commands from [package.json](../package.json). The verification commands and `npm test` compile shared and server code incrementally because some tests launch the built Node CLIs. Direct callers of `scripts/verify-*.mjs` should run `npm run build:server` first.

| Location | What belongs here |
| --- | --- |
| [wr.mjs](wr.mjs) | [Account-linked command line](../docs/AGENT_ACCESS.md) with browser sign-in and JSON output |
| `scripts/verify-*.mjs` | Existing command entry points, including mode-specific observers and assertions |
| [verify-arms-race.mjs](verify-arms-race.mjs) | Run `npm run verify:arms-race` with Comet Catcher Remake 1.8 installed. The [observer](verify-arms-race.lua) checks two synchronized clients through 25 minutes of PvP and 15 minutes against BARb. |
| [verify/assets.mjs](verify/assets.mjs) | Asset cache lookup, engine AI discovery and helpers for sharing immutable assets with isolated runs |
| [verify/td/](verify/td/) | [Match isolation](verify/td/match.mjs), [mechanics](verify/td/mechanics.mjs), [balance](verify/td/balance.mjs), [Skyfair](verify/td/skyfair.mjs), [strategy](verify/td/strategy.mjs), [evolutions](verify/td/evolutions.mjs), [UI audit](verify/td/uiAudit.mjs) and [Versus](verify/td/versus.mjs). Only the [load observer](verify/td/versusOverlay.mjs) supplies a wave 46 starting point in its archive. |
| [verify/td/scenarios.mjs](verify/td/scenarios.mjs) | Tower Defense CLI arguments, aliases, defaults and group expansion |
| [verify/harness.test.mjs](verify/harness.test.mjs) | Engine-free tests of shared helpers and TD scenario selection |
| [simulation/matchups.mjs](simulation/matchups.mjs) | Factions shared by arena validation and the [campaign driver](normal-campaign.mjs), including campaign filters |
| [simulation/arena.mjs](simulation/arena.mjs) | Arena measurement validation, mirrored matchups and formation groups |
| [simulation/ground-pushes.mjs](simulation/ground-pushes.mjs) | Seeded model behind the [ground push simulator](simulate-normal.mjs) |
| [simulate-normal.test.mjs](simulate-normal.test.mjs) | Faction simulation and input checks using generated measurements |
| [generate-map-capabilities.mjs](generate-map-capabilities.mjs) | Rebuild the launcher's embedded map allowlist from [shared map requirements](../shared/src/clientCompatibility.ts) after compiling `shared` |

Add shared verification code under `verify/` and mode-specific helpers under `verify/<mode>/`. Keep the existing command entry points stable for guides and external scripts. Keep engine output in the worktree's `.test-sandbox/` and pass both `--isolation-dir` and `--write-dir` to headless clients. The patched dedicated server uses `--isolation-dir` as its write directory and rejects `--write-dir`. Run it from that isolated directory. Only link assets the engine will read. Use real directories for logs and generated files.

Run `npm run test:scripts` for the Node tests above and `npm run verify:td -- --list-scenarios` to check scenario selection without starting Recoil. For a focused Vitest run, pass a filename prefix such as `npm test -- server/tests/customRoomApi`, `npm test -- server/tests/mutatorService` or `npm test -- web/tests/customLobby` to include the related suites. Shared setup for those suites lives in [server/tests/fixtures](../server/tests/fixtures). Browser and admin tests use [web/tests/fixtures](../web/tests/fixtures).

## Public replay collection and analysis

For scheduled collection use the [dedicated worker setup](../deploy/replay-worker/README.md) and [administration dashboard](../docs/STRATEGY_LIBRARY.md#autonomous-collection). The [strategy library guide](../docs/STRATEGY_LIBRARY.md) covers the [isolated worker](public-replays/collect.py) and [machine interface](strategy-library.mjs). Run `npm run test:scripts` and `python3 -B scripts/public-replays/discover.test.py` for offline checks.

## Replay-derived Standard trials

[Study and commands](../docs/BAR_REPLAY_STUDY.md) cover the optional Cortex profiles in
[normal campaigns](normal-campaign.lua), the [Flea opening](verify-flea.lua) and the
[scout counter arena](verify-counters.lua). Use [counter-db.mjs](simulation/counter-db.mjs)
to validate the arena logs and reject repeated trials or mixed revisions.

For [sustained expansion and Technical comparisons](../docs/OPENING_CALIBRATION.md),
[expansion-targets.mjs](simulation/expansion-targets.mjs) aggregates the private study and
[calibration.mjs](simulation/calibration.mjs) checks calibrated logs against five-second
snapshots. Use the Cortex mirror to check stock timings before comparing Dust queues.

[Route trials](../docs/EXPANSION_ROUTES.md) add opt-in persistent expansion and outer
attacks. The [Flea transfer](../docs/DEATH_VALLEY_FLEAS.md) adds --shared-centre for two attacking Technicals. [route-pairs.mjs](simulation/route-pairs.mjs) checks and compares complete
mirrored Dust matrices. [ravaged-routes.mjs](simulation/ravaged-routes.mjs) summarizes
observed midline crossings in the private replay evidence.

For the [Death Valley trials](../docs/DEATH_VALLEY_TRIALS.md), use
[death-valley.mjs](simulation/death-valley.mjs) to run the primary matrix or its
separate follow-up. [valley-pairs.mjs](simulation/valley-pairs.mjs) requires
both orientations and checks defender costs before comparing patrols with guards.

See [diagnostics](../docs/MONITOR.md) for wr monitor, logs and incidents.

Use [automation](../docs/AUTOMATION.md) for wr mcp, diagnose, approvals and recovery controls.

See [operations notifications](../docs/NOTIFICATIONS.md) for wr notifications and wr reports.

See [development feedback](../docs/DEVELOPMENT_FEEDBACK.md) for wr feedback and the reviewed GitHub workflow.
