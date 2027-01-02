# Within Reason — Coding Agent Guide

Welcome to `within-reason`, a self-hosted Beyond All Reason (BAR) multiplayer hub for custom lobbies, Co-op and Versus Tower Defense, 5v5 Summoner's Rift MOBA mode, and `.sdfz` replay resume.

---

## Deployment privacy

Keep real deployment URLs, IP addresses, LAN hostnames, and private configuration out of tracked files, screenshots, and commit messages. Use `play.example.com` for the lobby and `game.example.com` for gameplay in examples. Read operator settings from the environment or ignored local files.

## Working Across Multiple Chats

Manage Git worktrees yourself so the user can start independent chats in the same project folder.

1. **Check first.** Run `git status --short --branch` and `git worktree list`. Treat the original checkout as shared even when clean. Read-only investigations can use it. Never switch branches, stash, reset, clean, or commit another chat's work there.
2. **Isolate each implementation task.** Reuse a worktree already dedicated to this chat for follow-ups. Otherwise, fetch the latest default branch and create a unique branch and worktree outside the shared checkout. For example, replace `task-name` with a unique task slug and run these commands from the repository root.

   ```bash
   git fetch origin master
   git worktree add --no-track -b codex/task-name ../within-reason-task-name origin/master
   cd ../within-reason-task-name
   git pull --ff-only origin master
   ```

   If the sibling directory is unavailable, use a unique writable directory outside the repository. If setup fails, resolve the blocker before editing. Keep all edits, dependency installs, builds, tests, and commits in the task worktree. Verify the working directory and branch before staging specific files.
3. **Avoid shared resource conflicts.** Choose unused development ports, keep engine runs in the worktree's own `.test-sandbox/`, and stagger heavy BAR tests when resources are busy. Coordinate shared deployments and stop only processes you started.
4. **Publish and verify.** Push task commits frequently unless the user says otherwise. Check for upstream changes before integration and preserve concurrent edits, especially other entries in `CHANGELOG.md`. While work remains unmerged, report the branch and worktree path at handoff. Cleanup instructions do not authorize a merge.

### Required cleanup after every integration

The agent that completes or observes a confirmed merge must finish cleanup before handoff, including when the merge happens in a later chat. Cover all local and remote branches created for the task, including temporary integration branches and differently named upstream branches. Honor explicit user requests to retain branches.

1. **Verify the merge on the remote.** Run `git fetch --prune origin`, `git worktree list`, and `git branch -vv`. Confirm the intended change is on the remote default branch. For each candidate, verify its exact tip with `git merge-base --is-ancestor <tip> origin/master`. Check local and remote tips independently. Preserve unmerged commits, ambiguous squash or rebase results, active work, and default or protected branches. Never bulk-delete the merged branch list.
2. **Release task worktrees.** Stop only processes you started. Check `git status --short --branch` in each task worktree, preserve deliverables and inspect ignored files that might contain user data. From outside the worktree, run `git worktree remove <path>` only for clean, idle worktrees you created for the task. Never force removal or switch another chat's checkout.
3. **Delete merged task branches locally and remotely.** From a checkout containing the merged commits, use `git branch -d <local-branch>`. For each verified remote branch, use `git push --force-with-lease=refs/heads/<remote-branch>:<verified-tip> origin --delete <remote-branch>` so a concurrent push blocks deletion. Use the full verified commit ID. Skip already absent branches. Never use `git branch -D` or an unconditional force push. If a tip changed, fetch again and reassess.
4. **Verify and report.** Run `git fetch --prune origin`, `git branch -a`, `git worktree list`, and `git ls-remote --heads origin`. Report the integrated commit, cleanup completed, and any retained task branches or worktrees with the specific reason. If cleanup is blocked, preserve the work and report what remains.


---

## Investigating Match Bugs, Logs & Balance Telemetry?

> **Read [`docs/MATCH_TELEMETRY_AND_DEBUGGING_GUIDE.md`](docs/MATCH_TELEMETRY_AND_DEBUGGING_GUIDE.md) first.**

The server archives available match files (`/data/match-archive/<matchId>/`, 10 GiB default rolling budget plus pins) with `.sdfz` replays, sanitized scripts, server logs, mid-game `!bug`/`!balance`/`!ui`/`!lag` & `F9` widget reports (including client console errors), passive balance telemetry, and post-game player interviews. The server expires separate diagnostic logs, scripts and feedback after 90 days, even for pinned matches. See [account deletion and replay masking](docs/REPLAY_ACCOUNT_DELETION.md) for additional restrictions.

- Use only the read-only diagnostics CLI for routine machine analysis. Supply WITHIN_REASON_URL and WITHIN_REASON_DIAGNOSTICS_TOKEN through an isolated environment. Keep admin credentials, original recordings, local player files and raw logs outside agent access. Never print tokens or fall back to the operator API.
  ```bash
  npm run fetch:matches -- --summary --mode td
  ```
- **Never print or log `WITHIN_REASON_ADMIN_TOKEN`, `WITHIN_REASON_HOST_SECRET` or either diagnostic credential.**

## Operations CLI & MCP (`wr`)

> **Read [`docs/CLI.md`](docs/CLI.md) and [`docs/AGENT_ACCESS.md`](docs/AGENT_ACCESS.md) before using `wr` or MCP operational tools.**

- Prefer the configured `within-reason` MCP server tools for supported health, monitor, logs, incidents, diagnostics, backups, releases, automation, scaling, live director, notifications, and development feedback operations.
- When running `wr` (`scripts/wr.mjs`) directly in a shell, use your own agent's dedicated `XDG_CONFIG_HOME` directory rather than sharing or overwriting another account's `session.json`. Never print or commit `session.json`.
- Include a clear 1–500 character plain-text approval note (what changes, why, and expected player impact) on deploy, rollback, and maintenance proposals. Keep `wr` separate from restricted match-review and campaign-replay workflows.

---

## Adding a playable faction?

Read [the faction integration guide](docs/CUSTOM_FACTION_AGENT_GUIDE.md) before editing the registry, lobby or build tree. It covers private rosters, multi-faction matches and engine tests.

## Adding Custom Units or Buildings?

> **Read [`docs/CUSTOM_UNIT_AGENT_GUIDE.md`](docs/CUSTOM_UNIT_AGENT_GUIDE.md) first.**

Use the following workflow for standalone units and buildings.
- Add **one self-contained folder** under `mutators/units/<unit_id>/` (with `unit.json` and standard BAR VFS subfolders).
- The server discovers standalone units automatically. [Refresh the Field guide snapshot](docs/FIELD_GUIDE.md#refresh-the-catalog), add field notes and add the player changelog entry.
- Validate before opening a merge request:
  ```bash
  npm run validate:units -- <unit_id>
  npm run build && npm test
  # Optional (if BAR is installed locally — isolated inside .test-sandbox/):
  npm run verify:unit -- <unit_id> [<unit_id_2> ...]
  ```
- **Visual checkpoints & playtesting:** Share concept art / multi-angle 3D renders early so the user can steer aesthetics, and run automated headless Recoil balance/progression playtests inside `.test-sandbox/` before hand-off (see [`docs/CUSTOM_UNIT_AGENT_GUIDE.md`](docs/CUSTOM_UNIT_AGENT_GUIDE.md) §8 & §10).

---

## Extending Tier Start (Skip-Start Mode)?

> **Read [`docs/TIER_START_GUIDE.md`](docs/TIER_START_GUIDE.md) before modifying Tier Start.**

- All starting factories, constructors, economy blueprints, and placement constants live declaratively in [`mutators/features/tier-start/luarules/configs/zzz_tier_start_config.lua`](mutators/features/tier-start/luarules/configs/zzz_tier_start_config.lua) (consumed by `zzz_tier_start.lua`).
- Validate any Tier Start changes with `npm run build && npm test` and, when BAR is installed locally, the isolated headless Recoil + `BARb` harness:
  ```bash
  npm run verify:tier-start
  ```

---

## Standing Safety Rules

1. **NEVER modify any local BAR installation** (e.g., `~/.var/app/info.beyondallreason.bar/data`, `~/.local/state/Beyond All Reason`, or Windows `Beyond-All-Reason/data`). Always run Recoil/Spring binaries with `--isolation-dir` / `--write-dir` pointing inside `.test-sandbox/`.
2. **Always prefix custom unit IDs and custom LuaRules gadgets with `zzz_`** (e.g., `zzz_alice_siege_walker`) so stock BAR `UnitDefID`s never shift during `0..T` replay catch-up.
3. **Never ship `modinfo.lua` inside a unit folder** — `MutatorService` generates `modinfo.lua` and `luarules/gadgets/zzz_mutator_buildoptions.lua` dynamically per match.
4. **Always add a player-facing changelog entry for any player-visible change** (see below).

---

## Adding a game mode

Follow the [mode guide](docs/GAME_MODE_AGENT_GUIDE.md) for registry entries, hosting forms, server rules, launch plans and compatibility. Each subsystem has local instructions in its own AGENTS.md.

## Create Lobby cover art

Every new game mode needs its own cover in **Create Lobby**. Include it in the same change as the host tab.

1. Save a compressed, text-free WebP in [web/public/](web/public/) with a lowercase, hyphenated name. Aim for a 3:1 panorama with the main action on the right and the left half dark enough for text. Keep documentation posters in [docs/posters/](docs/posters/).
2. Use [lobbyCover](web/src/components/LobbyCover.ts) in the [hosting forms](web/src/features/modes/hostForms.ts). Pass the filename without its extension as `art`, a short label as `kicker`, a title and a one- or two-sentence objective. Keep all copy in HTML. Use [lobby-cover.css](web/src/lobby-cover.css) for responsive layout and accent colors.
3. Give visually distinct variants such as Skyfair their own artwork and extend the variant checks in [roomBrowser.test.ts](web/tests/roomBrowser.test.ts). Run `npm test -- web/tests/roomBrowser.test.ts` and inspect the selected tab on desktop and phone widths. Check the subject stays visible and the text remains readable when it moves below the image.

## Documentation checklist

- [ ] **For every addition or change**, review the [README](README.md) navigation, [game modes](README.md#-eight-ways-to-play) and [special features](README.md#special-features) tables, linked player instructions, relevant guides under `docs/` and [handoff notes](HANDOFF.md). Update affected entries before handoff. Give each new mode or feature an emoji, a linked name and a short description of what players can do. Keep the mode count and heading links in sync, check that links and images resolve, and add a [player changelog](#updating-the-player-changelog-changelogmd) entry for player-visible changes.

## Updating the Player Changelog (`CHANGELOG.md`)

The home page **What's New** panel combines [CHANGELOG.md](CHANGELOG.md) with [individual entries](web/src/changelog/). For parallel work, add one Markdown file per entry in `web/src/changelog/`, for example `20261231-1420-lobby-tabs.md`. Use a unique slug and the format below. You can still prepend an entry to CHANGELOG.md. Use only one location per entry.

- **Required for every player-visible change:** Whenever you add or modify features, game modes, custom units/buildings, balance values, lobby/web UI behavior, launcher behavior, or gameplay bug fixes, add a new entry before finishing. (Skip only for purely internal docs/test/CI refactors with zero player-visible effect.)
- **Write in player-understandable plain text:** Describe what changed for players in plain English without Markdown emphasis/backticks (bullets render directly as plain text). Avoid file paths, commit hashes, function names, or internal implementation jargon.
- **Required heading format (minute-precision UTC, no seconds):**
  ```markdown
  ## YYYY-MM-DD HH:MM UTC — Short Player-Friendly Title
  <!-- improvement -->
  - Plain-English summary of a player-visible change or fix.
  ```
- Choose one category comment under the heading by primary player impact. Use `<!-- feature -->` for new capabilities, `<!-- improvement -->` for refinements, `<!-- balance -->` for tuning or `<!-- fix -->` for bug fixes. The three newest features lead the panel.
- **Newest-first & verified by tests:** The panel sorts by UTC minute. Keep the archive newest first. Each separate file needs one dated heading, a category and bullets. `npm test` (`web/tests/changelog.test.ts`) validates the heading format, calendar validity, minute-only precision, non-empty bullets, and newest-first order.

---

## Quick Repo Map & Commands

| Path | Responsibility |
| :--- | :--- |
| `desktop/` | Electron app, engine installation, offline play and signed update client. See [Desktop](docs/DESKTOP.md). |
| `mutators/units/<unit_id>/` | Drop-in standalone custom units & buildings (auto-discovered via `unit.json`) |
| `mutators/features/tier-start/` | Tier Start (T2/T3/T4 skip-start) feature pack (`zzz_tier_start_config.lua` + `zzz_tier_start.lua`) |
| `mutators/features/telemetry/` | Universal in-game bug reporter widget (`gui_wr_bug_report.lua`) & passive telemetry gadget (`zzz_wr_telemetry.lua`), auto-injected into all custom matches |
| `mutators/tower-defense/` | Co-op and Versus Tower Defense game mode (`pack.json`, sculpted arena, wave/tower/ability gadgets, clean-mode HUD) |
| `mutators/moba-rift/` | Full 5v5 MOBA game mode (`pack.json` with `kind: "mode"`) |
| [Architecture guide](docs/ARCHITECTURE.md) | Where to change lobby behavior, match startup, game content and client settings |
| `shared/src/gameModes.ts` | Mode IDs, faction registry, lobby capabilities and custom unit eligibility |
| `shared/src/contracts/` | REST, WebSocket, lobby, launch and archive contracts re-exported by `shared/src/types.ts` |
| `server/src/archive/` | `MatchArchiveService` (10 GiB rolling archive, redaction, `.zip` bundles, analytics) & `/api/admin/*` + interview routes (`adminRoutes.ts`) |
| `server/src/orchestrator/` | `MatchRunner`, `AutohostUdpServer` (`GAME_LUAMSG`), `MatchReportingSession`, and `scriptGenerator.ts` |
| `server/src/mutators/` | `MutatorService`, unit validator (`unitValidator.ts`), CLI validators, deterministic `.sdz` builder |
| `CHANGELOG.md` and `web/src/changelog/*.md` | Player-facing home page changelog (`## YYYY-MM-DD HH:MM UTC — Title`), bundled into web UI and format-tested by Vitest |
| `web/src/changelog.ts` | Pure Markdown changelog parser, validator, bundled loader, and local minute-precision timestamp formatter |
| `web/src/components/ChangelogPanel.ts` | Home page **What's New** `<aside>` panel rendered beside Active Lobbies in `RoomBrowserView` |
| `web/src/components/ModOptionsPanel.ts` | Lobby settings and Tier Start controls |
| `web/src/features/lobby/settings/CustomUnitsPanel.ts` | Custom Units Manager, faction toggles and per-unit options |
| `web/src/components/AdminPortal.ts` | `/admin` (`#admin`) Match Archive & Telemetry Portal UI |
| `web/src/components/PostGameInterview.ts` | Optional, dismissible post-game lobby feedback card |
| `scripts/wr.mjs` | Account-linked operations CLI (`wr`) and local stdio MCP server (`wr mcp`). See [CLI & MCP reference](docs/CLI.md) and [Account-linked agents](docs/AGENT_ACCESS.md). |
| `scripts/fetch-match-report.mjs` | Zero-popup Bearer-token CLI for restricted diagnostics (`npm run fetch:matches`) |
| `scripts/validate-custom-units.mjs` | Zero-BAR-required static + `.sdz` validator (`npm run validate:units`) |
| `scripts/verify-unit-engine.mjs` | Isolated headless Recoil smoke verifier (`npm run verify:unit -- <id>`) |
| `scripts/verify-tier-start.mjs` | Isolated headless Recoil + `BARb` Tier Start verifier (`npm run verify:tier-start`) |
| `scripts/verify-td.mjs` | Isolated headless Recoil Tower Defense mechanics, clean-mode UI, endless balance & telemetry verifier (`npm run verify:td`) |
| `scripts/verify-telemetry-e2e.mjs` | Isolated live `spring-dedicated` + `spring-headless` telemetry/report/archive/bundle E2E verifier (`npm run verify:telemetry`) |
| `docs/MATCH_TELEMETRY_AND_DEBUGGING_GUIDE.md` | Agent guide for fetching match reports/telemetry, triaging Lua/server errors, and updating Unraid |
| `docs/TIER_START_GUIDE.md` | Agent maintenance & extension guide for Tier Start (T3 cons, T4 factories, Sea starts) |
| `docs/UNRAID_DEPLOY.md` | Unraid Docker deployment, env vars, Nginx proxy, and container update procedure |
| `HANDOFF.md` | Current project status and development conventions |

### Common Commands

```bash
npm ci                                   # Install locked workspace dependencies
npm run build                            # Build shared, server, and web UI
npm run typecheck                        # Full TypeScript typecheck
npm run validate:units                   # Validate all custom units & buildings
npm run validate:units -- <unit_id>      # Validate a single custom unit/building
npm run fetch:matches -- --summary --mode td  # Restricted diagnostics
npm run verify:unit -- <unit_id>         # Optional local headless Recoil engine smoke test
npm run verify:tier-start                # Optional local headless Recoil + BARb Tier Start verifier
npm run verify:td                        # Optional local headless Recoil TD mechanics/UI/balance/telemetry verifier
npm run verify:telemetry                 # Optional local live Recoil E2E telemetry & bundle.zip verifier
npm run test:scripts                     # Test simulation and verifier helpers
npm test                                 # Build shared/server and run Vitest
```
