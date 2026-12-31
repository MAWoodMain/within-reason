# Server changes

- Follow [a lobby edit](../docs/ARCHITECTURE.md#follow-a-lobby-edit) through creation, edits, presets and launch. Keep common validation in [lobbyValidation.ts](src/rooms/lobbyValidation.ts) and register mode behavior in [scenarioRules.ts](src/rooms/scenarioRules.ts). See [Arms Race](src/rooms/armsRaceRules.ts) for a small example.
- Validate incoming changes on the server before committing state. A rejected request must leave the room unchanged. Check [seat limits](src/rooms/rosterSeats.ts) across joins, spectator promotions, team moves and bots.
- Change TypeScript under `src/`. The root test command rebuilds `dist/` for tests that run compiled CLIs.
- From the root run `npm test -- server/tests/customRoomApi server/tests/atomicLobbyEdits server/tests/roomModeRules server/tests/rosterSeats server/tests/scenarioLaunch` and the affected mode suite. For pack assembly run `npm test -- server/tests/mutatorService`. Check the final launch plan as well as lobby state.
