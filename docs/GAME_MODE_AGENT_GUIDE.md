# Adding a custom game mode

Start with the [lobby workflow](ARCHITECTURE.md#follow-a-lobby-edit). Use a new mode ID when players need a distinct lobby, pack and match history. For variants that share those, follow Tower Defense's `td_variant` option. Resume Replay is a separate room type.

## Register the mode

1. Choose a stable lowercase ID. Add it to `CUSTOM_GAME_MODES` and `GAME_MODES` in [gameModes.ts](../shared/src/gameModes.ts). Specify hosting availability, AI, Tier Start, factions and unit eligibility. Put shared choices, defaults and pure roster calculations in `shared/src/modes/<id>.ts`. Re-export through the shared package so both clients and server use the same values.
2. Add `mutators/<folder>/pack.json` with `"kind": "mode"`. Follow the [Arms Race manifest](../mutators/arms-race/pack.json). The registry's `packId` must equal the manifest ID, which can differ from the lobby ID. [Pack lookup](../server/src/mutators/modePacks.ts) derives the mapping. Standard has no pack.
3. Keep gameplay files inside the pack. Prefix custom gadgets and unit IDs with `zzz_`. Gate the gadget on a mode option set by the server. Check that a Standard host cannot inject the option. Follow the [unit](CUSTOM_UNIT_AGENT_GUIDE.md) and [faction](CUSTOM_FACTION_AGENT_GUIDE.md) guides for standalone additions.

## Follow one setting from host to engine

| Layer | Where to work | What to verify |
| --- | --- | --- |
| Host | [CreateRoom](../web/src/components/CreateRoom.ts) and `web/src/features/modes/hostForms.ts` | Add a tab and [cover](../AGENTS.md#create-lobby-cover-art). Keep mode-specific controls in a sibling module. Switching tabs must preserve selections without sending another mode's options. |
| Lobby | [ModOptionsPanel](../web/src/components/ModOptionsPanel.ts) and [shared contracts](../shared/src/contracts/) | Reuse controls and defaults for edits. Check host permissions, spectator views and saved presets. |
| Creation | [Custom room route](../server/src/routes/customRooms.ts) and [room archives](../server/src/mutators/roomArchives.ts) | Handle a missing pack and reject incompatible mutators. Verify the resulting archive includes the intended content. |
| Rules | [Scenario registry](../server/src/rooms/scenarioRules.ts) and `server/src/rooms/modes/<id>.ts` | Register a mode descriptor. Normalize and validate creation, edits and launch on the server. Reject invalid edits without mutating the room. |
| Launch | [Launch plan](../server/src/rooms/customLaunch.ts) and [script generator](../server/src/orchestrator/scriptGenerator.ts) | Check seat limits, teams, AI and map requirements. Derive engine-only values at launch. Inspect the generated script and ensure the lobby stays unchanged. |

Choose a [settings profile](DESKTOP.md#game-settings-and-compatibility). Register a dedicated pack in [settings-profiles.json](../launcher/internal/launch/settings-profiles.json) or document sharing Regular like Arms Race. Verify coverage in the [Desktop test](../desktop/test/shell.test.cjs) and actual pack selection in the [launcher test](../launcher/internal/launch/settings_test.go).

For required maps, check [client compatibility](../shared/src/clientCompatibility.ts) and the [map generator](../scripts/README.md). For campaign progression, follow [campaign production](ORDER_CAMPAIGN_PRODUCTION.md#adding-another-story).

## Keep past matches readable

Check history, metrics, feedback and [masked replay settings](../server/src/analyzer/sanitizeReplay.ts). Test that gameplay options survive masking while private data stays excluded. For new reporting fields, follow the [telemetry guide](MATCH_TELEMETRY_AND_DEBUGGING_GUIDE.md).

Use `isCustomGameMode` to recognize historical IDs and `isHostableGameMode` for new games. Reverse Tower Defense (`rtd`) remains registered for history, diagnostics and local tests. Keep it out of host tabs and public catalogs. The creation route and [match start](../server/src/orchestrator/startMatch.ts) must reject it even though its internal launch planner still works.

## Before handoff

- [ ] Extend the registry and room browser tests. Add behavior tests for the submitted payload, invalid settings, full teams, spectators and launch output. See [Arms Race API tests](../server/tests/armsRaceRoomApi.test.ts).
- [ ] Run the focused checks below and your new suites, then the [full checks](ARCHITECTURE.md#local-checks).

  ```sh
  npm test -- server/tests/gameModes.test.ts server/tests/roomModeRules.test.ts server/tests/atomicLobbyEdits.test.ts server/tests/rtdRoomApi.test.ts web/tests/roomBrowser.test.ts
  ```

- [ ] Inspect the cover and controls at desktop and phone widths. Exercise the pack with an [isolated engine verifier](../scripts/README.md) under `.test-sandbox/`. Check startup, progression and victory or defeat. Report unavailable engine checks.
- [ ] Update the player guide, README mode count and links, relevant handoff notes and [player changelog](../AGENTS.md#updating-the-player-changelog-changelogmd).
