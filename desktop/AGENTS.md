# Electron Desktop

- Read [game settings and compatibility](../docs/DESKTOP.md#game-settings-and-compatibility). [prepare.cjs](prepare.cjs) stages the Go helper, icon and `server.json`. Edit [the shared profiles](../launcher/internal/launch/settings-profiles.json) for setting IDs and labels.
- Keep privileged operations in the main process and expose narrow calls through [preload](preload.cjs). Preserve origin checks and signed updates. Advertise only public capabilities supported by both Desktop and the bundled helper. See [compatibility tests](test/client-compatibility.test.cjs).
- Desktop has its own lockfile. Run `npm ci` and `npm test` inside `desktop/`. For changes affecting the web client also run `npm test -- web/tests/desktop web/tests/clientCompatibility` from the root.
