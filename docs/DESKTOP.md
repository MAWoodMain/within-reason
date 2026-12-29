# Within Reason Desktop rollout

## Goal

Keep the website usable independently for accounts, invites, lobby setup, administration and replay analysis. Give Windows and Linux x64 players one installed app for joining through either the website or the app. Continue to support the lightweight browser launcher. Desktop takes over browser launches on first run, including the first run after upgrading from an opt-in version.

## Delivery plan and acceptance criteria

1. **Desktop beta with installed BAR.** Package Electron and the existing Go launcher. Reuse the hosted lobby at its canonical origin so browser security rules, cookies, WebSockets and account checks work together. Offer a bundled offline start page. A player must be able to sign up, restart, rejoin, launch, leave a game and log out. Reject wrong-server links. Keep the browser and desktop sessions independent. Validate on Windows 11 and Linux before promoting builds.
2. **Browser coexistence.** Offer the desktop download alongside the original launcher. Keep the same join URL format and route subsequent requests to the running app. Explain automatic handler takeover and preserve existing data directory choices. Test invites from a cold start and a running app. Reinstall the original handler to roll back. Keep both downloads available.
3. **Standalone installation.** Confirm engine and content distribution rights. Publish a versioned manifest of supported platforms, engine versions, verified downloads, sizes and digests. Stage downloads under app storage, verify before extraction, reject archive traversal, atomically promote and retain the last working version. Handle cancellation, interrupted transfers, disk space, repair and version conflicts. Reuse installed content read-only. Keep independent settings and keybindings. Test with no BAR installation and a disconnected second launch.
4. **Offline play.** Start with an installed-content skirmish against BARb. Expand to teams, start positions, saved presets, local replay playback, and offline mutator composition using shared server logic. Verify Tower Defense and Tier Start in isolated graphical and headless tests. Keep local profiles separate from account IDs. Never grant online roles from cached data. Account expiry must leave local games running.
5. **LAN and replay resume.** Implement explicit LAN opt-in, address and firewall controls, peer version checks and disconnect handling. Build and test the patched dedicated engine on Windows and Linux before enabling offline resume. Exercise catch-up, AI handoff and shutdown. Keep ordinary solo games independent of a dedicated process.
6. **Updates.** Sign releases and update metadata. Verify updates, defer during games and support rollback. Publish checksums and stable download links. Test upgrade, uninstall and restoration of protocol associations. Keep the website and protocol compatible.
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

On the Play tab choose **Use official server**, or open **Advanced · Change server** to enter another HTTPS lobby address and choose **Connect to this server**. After a successful switch, **Connect to selected server** opens the displayed host. Signing out keeps your server choice. To return to the official service, look under Advanced. See [instructions for self-hosted servers](UNRAID_DEPLOY.md#connecting-desktop-to-your-own-server). Loopback HTTP is supported for local development. The lobby uses the normal email code flow. The app remembers the last reachable server and uses a separate persistent browser profile for each server. Use Ctrl+Shift+H to return home or cancel a reconnect. Sign out in Account before leaving a shared machine.

Select **[Field guide](FIELD_GUIDE.md)** beside your name in the lobby browser or beside **Copy Link** in a room. Drag the window to a second monitor before joining a match. It stays open when the lobby minimizes. Either link brings the same window back. Returning to Desktop Home closes it.

Start the packaged app once and use the same server in Desktop and your browser. After confirming the browser association, Desktop removes the standard per-user lightweight launcher and its matching Linux menu entry. It keeps settings, BAR data, downloaded installers and custom copies. If the OS blocks registration, choose Settings → Desktop preferences → Use Desktop and confirm. To switch back, download and run the lightweight launcher again. Restarting Desktop from the same location respects that choice. A browser launch still uses the existing room token, which can be visible in the OS protocol command line. Desktop passes it to the bundled helper over standard input.

## Choose an engine

**We recommend a separate Within Reason engine for advanced features.** It keeps a tested Recoil version and the required game files available even when a regular BAR update changes the default engine. It is a separate installation of stock Recoil. It does not include a patched replay server.

- **Separate installation.** In Installation & settings select Install separate engine. Allow at least 4 GiB of free space and internet access. Desktop downloads Recoil, BAR, Supreme Isthmus and Full Metal Plate directly from upstream. It checks the pinned engine archive before extraction, checks both maps and the game package, and runs the game's content validator. A repair uses a second slot under Desktop's user data directory. Cancellation leaves the active slot unchanged. Retry starts a new transfer. Subsequent repairs replace the inactive slot.
- **Existing BAR.** Desktop checks the launcher preference and the standard Windows, Linux native and Flatpak data locations. Use Rescan after installing an engine. Choose an entry in Existing BAR engines or browse to a BAR root, data folder, engine folder or individual recoil_VERSION directory. Existing installations require indexed content for offline play. Open BAR once with a map and stable BARb installed if the library is empty. Changing the Desktop selection leaves the lightweight launcher's configuration alone.
- **Version selection.** Offline games use the chosen engine. Online games need the exact version requested by the server in the selected installation. Choosing a folder never overrides the multiplayer version requirement. Desktop keeps offline demos per engine version.

## Game settings and compatibility

Open **Settings → Game settings** or press Ctrl+, to use a global profile, save separately by mode or disable saving. Online and offline matches share the chosen profiles. **Copy settings from BAR** imports a snapshot into the selected profile and leaves the source unchanged.

The [profile list](../launcher/internal/launch/settings-profiles.json) includes Regular, Tower Defense, Reverse Tower Defense, MOBA, Hell Raptors, Glasswake, Scavenger Siege and The Forty-First Answer (Last Toll). With separate profiles enabled, Scavenger Siege and Last Toll each start with your Regular settings unless you imported settings for that mode. After a clean exit each saves separately. [Arms Race](../README.md#arms-race) shares the Regular profile.

When Desktop connects or reconnects, the lobby lists features missing from its bundled launcher. Older builds use Regular settings for Scavenger Siege and Last Toll. Whaletail Pier requires launcher 0.4.0 or later and Last Toll maps require 0.5.0 or later. Dismiss the notice to continue using supported modes. Browsers use the last verified launcher version for an early warning and recheck when the launcher connects. A new browser cannot identify its registered launcher until the first launch.

If a map requires a newer helper, Match Control names the map and shows how to update. Older Desktop builds may also show a generic error. Return to the lobby for the specific requirement. After installing the update, reopen Desktop and rejoin the room.

Open **Settings → Desktop → Updates** to check for an update. Only published, signed website builds receive automatic updates. A server update alone does not change the bundled launcher. Website downloads follow the [Desktop release approval process](DESKTOP_UPDATES.md).

When adding a native capability, update the helper’s [client-info record](../launcher/internal/launch/client_info.go) and the [server guidance](../server/src/clientCompatibility.ts). Desktop queries the bundled executable and advertises each supported `WithinReasonFeatures/<id>` token. These hints never grant access. Room membership, campaign progress, required launcher versions and map downloads are still verified independently.

For a new hosted map, update the [shared requirements](../shared/src/clientCompatibility.ts) and map catalog. Run `npx tsc -b shared && node scripts/generate-map-capabilities.mjs` and commit the [generated allowlist](../launcher/internal/launch/map-capabilities.json). The server test compares every map descriptor and requirement with this snapshot. Run `go test ./...` from `launcher/` to verify that the helper reports the required capabilities.

## Local games and recordings

- Choose Single player to play a skirmish against one to four enemy BARb bots with up to three allied bots. Use a map with enough start positions. Tower Defense uses Full Metal Plate 1.7, NullAI and the bundled TD pack. It creates a local overlay in the offline profile.
- A LAN duel needs two compatible installations on the same trusted private IPv4 subnet. Choose the host interface, map and faction, then create a private invite. Share only with the other player. Start hosting and have the guest paste the invite and join. Recoil uses UDP 28452. Desktop leaves the firewall alone. Each invite carries the host address, a match password and the required engine, game and map names. The engine performs its own content checks.
- Replays lists recordings from the current offline profile and selected installation. Watch opens a local recording with the selected engine. The right game version and map must be installed. To take over a replay, use the online lobby. Offline takeover requires the patched dedicated server, frame and player selection, and local AI orchestration.
- See [Desktop update releases](DESKTOP_UPDATES.md) for how signed updates work. Website builds check automatically and install verified updates on normal exit. Disable installation on exit or automatic downloads in Settings → Desktop preferences. Generic builds have no feed.

## Build settings

Set DESKTOP_DEFAULT_ORIGIN to a public HTTPS origin without a trailing slash at desktop build time. The website build workflow passes this setting from the repository Actions secret. The address is readable in the distributed app, so it must never contain credentials. Self-hosted builds with this setting show **Use default server**. Leave it unset for a generic build and choose the address under Advanced. The last successful connection takes precedence on startup.

### Website downloads

The Docker publishing workflow reuses the most recent manually approved Desktop. See [approval and publication](DESKTOP_UPDATES.md) for the owner-only release procedure. Only the signed-out welcome screen, browser lobby and download help show the recommendations. The desktop app hides them. Public downloads under /desktop/ work without a GitHub or player account. The lightweight launcher's /downloads/ routes still require sign-in.

The website hides the lightweight launcher by default. Set `WITHIN_REASON_SHOW_LIGHTWEIGHT_LAUNCHER=true` in the server environment and restart the server (recreate the container for Compose) to show its header controls, setup guide and browser launch fallback. This setting only changes the website. Existing authenticated downloads and launch links keep working. Publish a Desktop release with browser link support before retiring the separate download.

For local development, build Desktop before starting Vite or running npm run build. The web build discovers installers under desktop/dist matching the version in desktop/package.json. For a manual Docker build, stage the tested installers in web/public/desktop before building. The directory is public, so keep only intended downloads there. When neither installer exists the site can link to a public HTTPS download page using VITE_DESKTOP_DOWNLOAD_URL. If that is also unset, browser play stays available without broken links.

The web lobby retains its existing server-hosted modes. Offline replay takeover, additional local custom modes, saved local presets and cloud account extensions remain future work.

## Account integration test

After building the app and running npm ci and npm run build in the repository root, run node scripts/verify-desktop-accounts.mjs there. This starts the real local server with an in-memory email delivery callback and a temporary database. It tests registration, restart, session restoration and server logout without contacting an email provider.
