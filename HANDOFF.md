# Within Reason — Agentic Development Handoff

Start with the [repository workflow](AGENTS.md#working-across-multiple-chats) and the [architecture guide](docs/ARCHITECTURE.md). This handoff covers current behavior. The original plans and milestones below are historical.

---

## Where to leave updates

Keep feature details with their implementation guides. Update this index when a workflow, capability or link changes. See [adding modes](docs/GAME_MODE_AGENT_GUIDE.md), [TD experiments](docs/TD_BALANCE_PLAN.md), [Skyfair](docs/SKYFAIR_HANDOFF.md) and [campaign production](docs/ORDER_CAMPAIGN_PRODUCTION.md). Independent [player notes](AGENTS.md#updating-the-player-changelog-changelogmd) can ship alongside a branch without editing a shared heading.

## Current State
- [Live director](docs/LIVE_DIRECTOR.md) runs inside synced co-op Tower Defense. The pressure module measures combat time, route progress, damage, reserves and votes. Test both autohost directions with the isolated td-mechanics scenario.
- [Development feedback](docs/DEVELOPMENT_FEEDBACK.md) consumes operational notices and compares stable releases in the pinned monitor.
- [Notifications](docs/NOTIFICATIONS.md) adds account subscriptions, independent delivery and scheduled reports.
- [Independent diagnostics](docs/MONITOR.md) uses a pinned monitor and a fixed-service collector in the release controller.
- [Agent operations](docs/AUTOMATION.md) adds independent emergency stop, bounded recovery and account-separated approvals. For requester notes, update the independently pinned monitor, frontend and installed wr MCP adapter together. Restart the adapter to refresh tool schemas.
- [BAR usernames](README.md#bar-username) are optional, self-reported account settings. They are non-unique and confer no permissions or match ownership. The [public importer](server/src/bar/public.ts) caches a private, ID-pinned profile in the accounts database. Only the owner sees combined history. [Skill balancing](README.md#skill-balancing) reads cached ratings without making network calls during lobby commands.
- [Account-linked agents](docs/AGENT_ACCESS.md) use scoped credentials checked against current account permissions. See the [CLI and MCP reference](docs/CLI.md) for all `wr` commands, multi-agent `XDG_CONFIG_HOME` isolation and MCP tool schemas.
- [Monitoring and recovery](docs/RESILIENCE.md) adds admin policies, configuration snapshots and a prewarmed lobby handoff. Upgrade the separate release controller too.
- [Waiting room recovery](docs/INDEPENDENT_GAMES.md) checkpoints sessions and room state alongside independent games.

- [Admin navigation](docs/ADMIN.md) uses a compact mobile menu, browser history and direct links under /admin/.
- [Lobby feedback](docs/ARCHITECTURE.md#lobby-feedback) covers pending commands, per-member patches and reconnect recovery.
- [Database recovery](docs/BACKUPS.md) covers scheduled online backups, verification, staged recovery and offline restores.
- [Lobby performance](docs/UNRAID_DEPLOY.md#lobby-database-performance) covers game persistence, SSD migration and status counters.
- 🔌 [Port management](docs/PORT_MANAGEMENT.md) maps forwarded UDP ports and caps admission. Deploy the matching scaler for sparse worker pools. External verification requires an off-network sender.
- [Live server settings](docs/UNRAID_DEPLOY.md#live-server-settings) control admission and future lobby timers. The default container owns its games. The optional [independent worker deployment](docs/INDEPENDENT_GAMES.md) restores active rooms after a lobby restart. [Rolling updates](docs/ROLLING_UPDATES.md) replace only idle workers. [Worker scaling](docs/WORKER_SCALING.md) shares the release controller and protects reservations during idle shutdown.
- [Independent services](docs/SERVICE_DEPLOYMENT.md) split ingress, static downloads and replay processing from the lobby. Only one process owns the finished archive.

- [Extra factions](docs/CUSTOM_FACTION_AGENT_GUIDE.md#pve-and-tier-start) work in Standard, Hell Raptors, Glasswake and Scavenger Siege. Standard and Scavenger Siege support faction-specific Tier Start. Hell Raptors and Glasswake accept registered commanders. [Hell Raptors](docs/HELL_RAPTORS.md) defaults to Normal and bundles T3 and T4 economy for all factions. Use `npm run verify:siege -- --conversion-only` to check extractor restrictions and faction build menus. Use the two-client deployment checks in the guide when adding a faction or changing a roster.
- The [Field guide](docs/FIELD_GUIDE.md) opens at `/#guide` from the lobby browser and room header. Desktop opens the guide in an independent window that shares the lobby session and stays visible during matches. Older clients and browsers blocking pop-ups use a minimizable panel. The web build discovers one [snapshot per pack](web/src/atlas/custom/) and bundles its referenced custom media. The guide shows a portrait for custom models in formats other than S3O. New designs also need field notes. The authenticated server supplies stock media from Rapid. Follow the [refresh instructions](docs/FIELD_GUIDE.md#refresh-the-catalog) when updating rosters or stats.
- Every Create Lobby tab uses a [responsive cover](web/src/components/LobbyCover.ts). Follow the [cover art checklist](AGENTS.md#create-lobby-cover-art) when adding a new mode or a visually distinct variant. The [lobby test](web/tests/roomBrowser.test.ts) checks the artwork for every tab plus Skyfair and Versus.
- Keep game mode and faction posters in [docs/posters/](docs/posters/). Name each file `<name>-poster.png` in lowercase with hyphens, add it to the gallery there and link to that copy from guides.
- The illustrated guides for [Dust Column](docs/DUST_COLUMN.md), [The Order of the Last Toll](docs/ORDER_OF_THE_LAST_TOLL.md), [The Pelagic Assembly](docs/PELAGIC_ASSEMBLY.md) and [The Union of Independent Appliances](docs/UNION_OF_INDEPENDENT_APPLIANCES.md) include faction histories and first-match instructions. The Order’s [art and audio guide](mutators/units/zzz_votive_commander/README.md#artwork) covers the 92 models, the Blender scene builder and the 30 sound effects. Regenerate the game assets from the faction’s Python sources. The studio scenes and contact sheets stay outside match downloads.
- [The Forty-First Answer](docs/ORDER_OF_THE_LAST_TOLL.md#the-forty-first-answer) is a nine-mission campaign for one or two allied Order commanders. The lobby mode `lasttoll` requires launcher 0.5.0 or later. Each `lt_mission` value from 1 to 9 selects a [fixed map and starts](shared/src/lastTollMaps.ts). Keep the 18 mission designs in the [campaign pack](mutators/last-toll/), separate from the Order’s regular roster. See the [plot](docs/ORDER_CAMPAIGN.md), [mission guide](docs/ORDER_CAMPAIGN_MISSIONS.md) and [battlefields](docs/ORDER_CAMPAIGN_PRODUCTION.md). Use `npm run verify:last-toll -- 1` for Muster Yard and add `--coop` for two clients. Run scenarios sequentially in the harness’s isolated profiles. Use `npm run verify:last-toll -- --graphics --audio` to check the [packaged dialogue](docs/ORDER_CAMPAIGN_PRODUCTION.md#dialogue-and-voice-cues), effects and return button. Run `npm run verify:last-toll -- 2 --delay-arsenal` to test patrols during a slow opening.
- [Individual replay review](docs/MATCH_TELEMETRY_AND_DEBUGGING_GUIDE.md#individual-campaign-review) supports per-mode review, orders and censored recording grants for all nine modes via the separately paired wr-campaign-replays reader. Use --list MODE to select a mode. The default remains Last Toll. Use --orders for a separate timeline of build commands. The offline Linux operator app also supports task-specific extracts. Only the operator opens a bundle. Reinstall after changing the parser or reader. Test with synthetic bundles via `npm run test:campaign-review`.
- [Adding another story](docs/ORDER_CAMPAIGN_PRODUCTION.md#adding-another-story) covers the shared registry, engine victory rules and stage telemetry. The [admin balance dashboard](docs/MATCH_TELEMETRY_AND_DEBUGGING_GUIDE.md#campaign-balance) separates solo and co-op runs. Last Toll v2 adds objective timing. Historical results can supply counts even when times are unavailable.
- [Last Toll progression](docs/ORDER_OF_THE_LAST_TOLL.md#unlocking-missions) starts with mission 1 on account-enabled servers. The [accounts database](server/src/security/accounts.ts) stores a completed mission count per account and [campaign](shared/src/campaigns.ts) in `campaign_progress`. An engine victory advances each connected commander by at most one chapter. Replaying older wins preserves progress. The host and every commander need access to the selected mission. Spectators can watch without earning credit. Earlier match records grant no unlocks. Servers without accounts allow all nine missions.
- The [web lobby](README.md#-eight-ways-to-play) defaults to Standard and groups seven experimental modes below it. Resume Replay appears separately under Continue a game. The [special features table](README.md#special-features) links to player instructions for custom factions, Tier Start, map planning and other tools. Preparing rooms share a configurable pool of dedicated servers. Occupied lobbies warn after 25 idle minutes and close after 30 outside gameplay.
- [Arms Race](README.md#arms-race) uses the `armsrace` [mode pack](mutators/arms-race/) for 2–16 players including bots. One game clock gates stock units for every side. Each commander can choose one permanent bonus per transition. With BAR and Comet Catcher Remake 1.8 installed, run `npm run verify:arms-race` for isolated PvP and co-op checks across the six eras.
- Reverse Tower Defense is disabled for hosting and match starts. Keep the `rtd` ID for historical matches and diagnostics. The [mode pack](mutators/reverse-td/) uses a fixed-step Lua simulation in `mutators/reverse-td` and stock BAR models. Run `npm run verify:rtd:balance` for the [balance matrix](docs/RTD_BALANCE.md) and `npm run verify:rtd` for isolated Recoil checks. With a display available, `npm run verify:rtd:graphics` exercises planner clicks and captures the battle. Run one engine at a time.
- The Union keeps 108 designs in the Foreman pack. Regenerate its 108 original models and 181 sound effects with the [Blender workshop](mutators/units/zzz_union_foreman/source/README.md). The production gadget uses BAR’s build speed modifier on individual factories. Run `npm run verify:factions -- --union` to check the spawn, timings, model changes and advanced factory path. Run `npm run verify:factions -- --union --models` to load all 108 rigs and exercise the Laundry Basket transport. The [combat exercises](docs/UNION_COMBAT.md) cover all 108 roles. Recoil truncates direct start-script sides to 31 bytes. Keep long names unique within that prefix.
- Tower Defense has [stronger ranks and 21 tower evolutions](docs/TD_EVOLUTIONS.md). The lobby enables evolutions by default. Turning them off leaves the rank bonuses in place. Each built-in evolution swaps to an articulated model. See the [Blender workflow](scripts/td_evolutions/README.md) for the assets and portraits.
- [Tower Defense Versus](README.md#tower-defense-versus) generates a centered arena for 2–16 defenders at launch. Run `npm run verify:td -- td-versus` for every roster size and `npm run verify:td -- td-versus-load` for a full-capacity wave 46 stress test. Both use simulated player identities in isolated Recoil matches.
- Online players sign in by email. **Can host** and **Admin** are independent grants. See [account setup](docs/UNRAID_DEPLOY.md#player-accounts-and-email-sign-in) and [privacy notices](docs/PRIVACY_NOTICES.md).
- Players can use the lightweight launcher or [Desktop](docs/DESKTOP.md) on Windows and Linux. Desktop also supports offline skirmishes, Tower Defense, LAN duels and local replay playback. The [profile catalog](launcher/internal/launch/settings-profiles.json) feeds both the launcher and Desktop. Scavenger Siege and Last Toll inherit Regular settings on first use with separate profiles. The [Desktop notice](docs/DESKTOP.md#game-settings-and-compatibility) warns about missing capabilities at connection time. Website downloads require [Desktop release approval](docs/DESKTOP_UPDATES.md) before a new bundled launcher reaches players.
- The [archive index](server/src/archive/archiveIndex.ts) rebuilds from per-match metadata. The default 10 GiB rolling budget protects pinned and active recordings from eviction. Logs, scripts and feedback expire after 90 days even on pinned matches. [Account deletion](docs/REPLAY_ACCOUNT_DELETION.md) can mask or quarantine linked recordings. SQLite gameplay metrics survive ordinary archive eviction.
- Use the [restricted diagnostic summary](docs/MATCH_TELEMETRY_AND_DEBUGGING_GUIDE.md) for machine analysis. Keep raw archives, player logs and admin credentials in the human operator environment.
- [Strategy library](docs/STRATEGY_LIBRARY.md) adds a separate SQLite database, scoped machine client, [server-managed public replay collection](docs/STRATEGY_LIBRARY.md#autonomous-collection) with a separate opt-in worker and browser map playback. Operator import and agent credentials are separate. Raw replay files and the local study stay private. The optional [shared map cache](docs/UNRAID_DEPLOY.md#optional-shared-map-cache) supplies all game slots and the assigned replay worker. Manage it under Infrastructure → Map cache or with [wr map-cache](docs/AGENT_ACCESS.md#map-cache). Update the worker separately from the lobby.
- The [Standard faction balance plan](docs/NORMAL_FACTION_BALANCE.md) covers paired Recoil campaigns, combat measurements and the separate resampling model. The [120-duel study](docs/BAR_REPLAY_STUDY.md) adds PADL and replay-derived opponents. [Death Valley Fleas](docs/DEATH_VALLEY_FLEAS.md) compares two human openings and tests Dust Technical routes on Ravaged. The [expansion calibration](docs/OPENING_CALIBRATION.md) compares one and two Technicals. The [route trials](docs/EXPANSION_ROUTES.md) repeat the comparison with persistent builders and two attack approaches.
- See [AGENTS.md](AGENTS.md) for shared checkout rules, isolated worktrees, verification and cleanup. Dated plans and the milestone checklist below record earlier work.

---

## Key Documents

- [Architecture and local checks](docs/ARCHITECTURE.md) covers the shared mode registry, room changes, match launch and generated game content.
- **CLI & MCP Reference (`wr`):** `docs/CLI.md` (and [Account-linked agents](docs/AGENT_ACCESS.md))
- **Quickstart ("How to Run With Friends"):** `README.md`
- **Match Telemetry, Error Review & Debugging Guide (For Agents):** `docs/MATCH_TELEMETRY_AND_DEBUGGING_GUIDE.md`
- **Unraid Deployment & Container Update Guide:** `docs/UNRAID_DEPLOY.md`
- **Approved Design Spec:** `docs/superpowers/specs/2026-12-17-bar-resume-design.md`
- **Upstream Sources & Protocol Reference:** `docs/SOURCES.md`
- **Development Notebook (update at every milestone!):** `docs/DEV_NOTEBOOK.md`
- **Custom Units Contributor Guide:** `docs/CUSTOM_UNIT_AGENT_GUIDE.md`
- **Tier Start Maintenance & Extension Guide:** `docs/TIER_START_GUIDE.md`
- **Phase 1 Plan (Engine Patch & Headless PoC):** `docs/superpowers/plans/2026-12-17-phase1-engine-resume-poc.md`
- **Phase 2 Plan (Replay Analyzer, Lobby Server & Web UI):** `docs/superpowers/plans/2026-12-17-phase2-lobby-and-analyzer.md`
- **Phase 3 Plan (Cross-Platform Windows + Linux Local Launcher):** `docs/superpowers/plans/2026-12-17-phase3-cross-platform-launcher.md`

---

## Standing Rules (Must Follow Every Session)

1. **NEVER modify the user's BAR installation:**
   - `~/.var/app/info.beyondallreason.bar/data` and `~/.local/state/Beyond All Reason` are **strictly read-only**.
   - Always copy `.sdfz` test fixtures into the active worktree’s `.test-sandbox/` and run Recoil binaries with `--isolation-dir` / `--write-dir` + `--config` pointing inside `.test-sandbox/`.
2. **Model Delegation Policy (Token Optimization):**
   - **Strong model (orchestrator / `inherit`):** Architecture, C++ `RecoilEngine` netcode patches, complex debugging, spec/code review, integration decisions.
   - **Lighter subagents (`flash` / `flash_lite`):** Bounded codebase/log reading, `.sdfz` fixture inspection, unit/integration test runs, UI/boilerplate implementation once interfaces are specified.
3. **Clean Checkpoints:**
   - Commit at the end of every completed task (small, passing commits).
   - [ ] Follow the [documentation checklist](AGENTS.md#documentation-checklist) for every addition or change. Update both README tables and their linked sections wherever affected.
   - Prepend a plain-English, minute-timestamped UTC entry (`## YYYY-MM-DD HH:MM UTC — <Title>`) to `CHANGELOG.md` for every player-visible change (verified by `npm test`).
   - Append a brief, high-level timestamped entry (`YYYY-MM-DD HH:MM UTC`) to `docs/DEV_NOTEBOOK.md` at the end of every milestone (or whenever a significant technical problem is solved).
   - Update `Current State` in this `HANDOFF.md` before finishing a session or milestone.

---

## Original milestone checklist

- [x] Phase 0: Feasibility, local recon, design spec approved, plans & sources prepared
- [x] Phase 1: Patched `spring-dedicated` (`recoil_2026.09.03`) + automated headless multi-client & `BARb` AI takeover PoC
- [x] Phase 2: Pure-TS `.sdfz` Replay Analyzer + Lobby Server + Sharded `spring-headless` AI Pool + Web UI
- [x] Phase 3: Cross-platform Windows + Linux local launcher (`within-reason://` + CLI fallback + isolated `pr-downloader`)
- [x] Phase 4: Custom Multiplayer Lobbies (Map Catalog, Startbox Polygons, Dynamic ModOptions, Granular Custom Unit Mutators, Presets, Live Spectators)
- [x] Phase 5: Summoner's Rift 5v5 MOBA Mode (`mutators/moba-rift/` — Champions, Abilities, Shop, Audio Pack, Jungle/Epics, Role-Aware Bot AI, [5v5 bot balance runs](docs/MOBA_BALANCE.md))
- [x] Phase 6: Docker/GHCR CI, Unraid Production Deployment (`play.example.com`), and Polished Visual Documentation (`README.md` + `docs/images/`)
- [x] Phase 7: Co-op Tower Defense Mode (`mutators/tower-defense/`), Custom TD Pack Contract (`Skyfair`), & Headless Verifier (`npm run verify:td`)
- [x] Phase 8: 10 GiB Match Archive, Universal In-Game Bug Reporting, Passive Telemetry, Post-Game Interviews, Admin Portal & Machine API (`npm run fetch:matches`, `npm run verify:telemetry`)
- [x] Phase 9: Multi-player `StartPosType = 0` Auto-Start (`MatchRunner`) & TD Pregame `RecvLuaMsg` Guards
