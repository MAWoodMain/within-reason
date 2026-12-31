# Shared contracts and game data

- Keep browser and server consumers on `@within-reason/shared`. Export contracts through [types.ts](src/types.ts) and public modules through [index.ts](src/index.ts). Keep runtime imports browser-safe. Builds regenerate `dist/` from source.
- Start mode changes in [gameModes.ts](src/gameModes.ts). Keep IDs stable for saved rooms, archives and replays. Check message, lobby and preset types together in [contracts](src/contracts/).
- From the root run `npm run typecheck` and `npm test -- server/tests/gameModes server/tests/roomModeRules web/tests/roomBrowser`.
- After `npx tsc -b shared`, regenerate changed [TD data](src/tdCatalog.ts) with `node scripts/generate-td-catalog.mjs` or [map requirements](src/clientCompatibility.ts) with `node scripts/generate-map-capabilities.mjs`. Include the generated Lua or Go snapshot in the same commit.
