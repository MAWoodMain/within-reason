# Optional browser replay client

Recoil Web is a separate experimental project. It owns the standalone app, engine port, GPU renderer and playback protocol. This document describes possible Within Reason integrations. No player feature is available yet.

- **Replay Resume** could open the viewer at the selected activity graph frame. Preserve the tactical preview and native launch when the browser or recording is unsupported.
- **Match history and analysis** could jump to an event in an eligible finished match. Only transfer recordings the player may download in full. Follow [replay masking and deletion](REPLAY_ACCOUNT_DELETION.md). Never promote summary or diagnostic access into recording access.
- **Take control** could return a selected frame to the existing lobby flow. Recheck recording access, frame bounds and seat assignment on the server.
- **Live matches** require separate permissions, transport and native simulation compatibility tests before enabling spectating or play.

Wait for a versioned client release and a working standalone viewer before adding a dependency. Keep the host adapter optional and test origin checks, session expiry, isolation headers and fallback behaviour.
