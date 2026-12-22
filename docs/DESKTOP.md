# Within Reason Desktop rollout

## Goal

Keep the website usable independently for accounts, invites, lobby setup, administration and replay analysis. Give Windows and Linux x64 players one installed app for joining through either the website or the app. Keep the lightweight launcher working throughout the transition.

## Delivery plan and acceptance criteria

1. **Desktop beta with installed BAR.** Package Electron and the existing Go launcher. Reuse the hosted lobby at its canonical origin so browser security rules, cookies, WebSockets and account checks work together. Offer a bundled offline start page. A player must be able to sign up, restart, rejoin, launch, leave a game and log out. Reject wrong-server links. Keep the browser and desktop sessions independent. Validate on Windows 11 and Linux before promoting builds.
2. **Browser migration.** Offer the desktop download alongside the original launcher. Keep the same join URL format and route subsequent requests to the running app. Make handler takeover explicit and preserve existing data directory choices. Test invites from a cold start and a running app. Reinstall the original handler to roll back. Keep downloads available until both platforms pass the release checklist and users have had a migration window.
3. **Standalone installation.** Confirm engine and content distribution rights. Publish a versioned manifest of supported platforms, engine versions, verified downloads, sizes and digests. Stage downloads under app storage, verify before extraction, reject archive traversal, atomically promote and retain the last working version. Handle cancellation, interrupted transfers, disk space, repair and version conflicts. Reuse installed content read-only. Keep independent settings and keybindings. Test with no BAR installation and a disconnected second launch.
4. **Offline play.** Start with an installed-content skirmish against BARb. Expand to teams, start positions, saved presets, local replay playback, and offline mutator composition using shared server logic. Verify Tower Defense and Tier Start in isolated graphical and headless tests. Keep local profiles separate from account IDs. Never grant online roles from cached data. Account expiry must leave local games running.
5. **LAN and replay resume.** Implement explicit LAN opt-in, address and firewall controls, peer version checks and disconnect handling. Build and test the patched dedicated engine on Windows and Linux before enabling offline resume. Exercise catch-up, AI handoff and shutdown. Keep ordinary solo games independent of a dedicated process.
6. **Updates and retirement.** Sign releases and update metadata. Verify updates, defer during games and support rollback. Publish checksums and stable download links. Test upgrade, uninstall and restoration of protocol associations. Review failure reports and support demand before removing the lightweight download. Keep the website and protocol compatible.
7. **Optional account features.** Scope replay history and presets by permanent player ID. Define privacy, retention, deletion and conflict handling before adding sync, friends or statistics.

## Trust boundaries

The hosted lobby owns online sign-in and authorization. Hosting and administration are independent server grants. The application must never collect email codes outside that page, copy browser cookies into Go or execute server-specified programs. A browser join passes the existing match credential to the launcher. Treat the entire URI as private. A desktop preference or user agent is never proof of identity. Only the local home screen can configure native settings. Do not accept arbitrary server changes from protocol links.

## Release checklist

- Test Windows 11, Ubuntu and Fedora, including Wayland and X11, with normal user privileges. Check paths with spaces, non-ASCII names and missing dependencies.
- Test clean install, existing BAR, custom data directory, Linux Flatpak data, no game content, wrong engine version, interrupted download and offline startup.
- Test new and returning accounts, duplicate names, host and admin independently, expired sessions, device logout, logout everywhere, revoked access and room passwords.
- Test the existing browser handler, desktop takeover, duplicate clicks, a second instance, wrong origin, malformed requests, game failure, successful return and rollback. Inspect logs for private links.
- Play a real mixed Windows/Linux match, then a disconnected solo game on each platform. Verify installation files are unchanged. Record versions, results and regressions before promotion.
- Keep builds as internal artifacts until signing, release review and platform tests are complete. Never publish deployment credentials.

## Build and run the beta

From a native x64 Linux or Windows checkout, install Go 1.22 or newer, Node 22.12 or newer and npm. The desktop package has its own lockfile to keep Electron out of the server build.

```sh
cd desktop
npm ci
npm test
npm start
npm run package
npm run smoke
```

The package script builds the Go executable, bundles the app icon and creates a Windows user installer or a Linux AppImage in desktop/dist. Build on the target OS for release testing. Linux developers with Wine can also run npm run package:windows to cross-build an installer. The smoke test needs a graphical session and exercises the unpacked client against a loopback fixture, including restarting offline. Keep the AppImage at a stable location and mark it executable. Linux browser link registration requires xdg-mime. Builds are unsigned by default.

Open Desktop, enter the HTTPS server origin and choose Open lobby. Loopback HTTP is supported for local development. The lobby uses the normal email code flow. The app remembers the last reachable server and uses a separate persistent browser profile for each server. Use Ctrl+Shift+H to return home or cancel a reconnect. Sign out in Account before leaving a shared machine.

To enable browser launches, first connect to the same server in Desktop, return home, then select Use Desktop and confirm. This updates the current user's protocol association. To roll back, run the original launcher's install-uri command from its permanent location. A browser launch still uses the existing room token, which can be visible in the OS protocol command line. Desktop passes it to the bundled helper over standard input.

For offline play, install BAR, a map and stable BARb, then open BAR once to build its archive index. Choose the data folder if detection fails. Desktop selects an installed engine with BARb and the most recently modified indexed game archive. Pick a map and faction and start the skirmish. Offline settings and demos live in the launcher's offline directory per engine version. The data folder choice is shared with the lightweight launcher.

Set DESKTOP_DEFAULT_ORIGIN to a public HTTPS origin without a trailing slash at desktop build time to prefill the server. Leave it unset for a generic build. Set VITE_DESKTOP_DOWNLOAD_URL to a public HTTPS download page at web build time (or as a Docker build argument) to display a Desktop link in the browser. Never put credentials in either value. The hosted lobby must be updated separately to hide the lightweight installer inside Desktop.

The current beta requires an existing installation. Managed installs, automatic updates, offline custom modes, LAN, offline replay resume and account extensions are future phases. Existing server-hosted modes stay available through the online lobby.

## Account integration test

After building the app and running npm ci and npm run build in the repository root, run node scripts/verify-desktop-accounts.mjs there. This starts the real local server with an in-memory email delivery callback and a temporary database. It tests registration, restart, session restoration and server logout without contacting an email provider.
