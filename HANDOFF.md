# Within Reason — Agentic Development Handoff

Read this file first when starting or resuming any session on `~/code/within-reason`.

---

## Current State

- **Active Phase:** Within Reason — Production Live Telemetry, Match Archive, Co-op Tower Defense (incl. Skyfair pack), & Admin Portal (`master`, `2026-12-20`).
- **Last Completed Milestones:**
  - **User metrics** — Admin player activity and versioned TD rankings use persistent SQLite records independent of replay retention. See the durable user metrics section in `docs/MATCH_TELEMETRY_AND_DEBUGGING_GUIDE.md`. Docker and CI use Node 26.
  - **Tower Defense + Skyfair Pack (PR #6):** Full co-op Tower Defense mode (`mutators/tower-defense/`, `scripts/verify-td.mjs`), Skyfair custom creep pack (`modes: ["td"]` + `splitInto`), and Whaletail Pier map support.
  - **Match Archive, Universal In-Game Bug Reporting, Passive Telemetry, Post-Game Interviews & Admin Portal (PR #7):** 10 GiB rolling `/data/match-archive` (`MatchArchiveService`), Recoil `GAME_LUAMSG` decoding, `!bug`/`!balance`/`!ui`/`!lag` chat + `gui_wr_bug_report.lua` (`F9` + 30-line client console error ring buffer) + `zzz_wr_telemetry.lua` auto-injected into all custom matches, optional dismissible `PostGameInterview` lobby card, fail-closed `/admin` Web Portal & Bearer Machine API (`/api/admin/*`), zero-popup CLI (`npm run fetch:matches`), and live Recoil E2E verification (`npm run verify:telemetry`).
  - **2+ Player Fixed-Start Auto-Launch Fix (PR #8):** `MatchRunner` automatically sends `/forcestart` for `StartPosType = 0` matches (TD co-op & multiplayer MOBA) once all expected players/AI workers finish loading (`PLAYER_JOINED`), and TD gadgets guard gameplay `RecvLuaMsg` calls until `GameStart()`.
  - **Multi-Lobby Browser & Home Page Player Changelog (`2026-12-20`):** Multi-room registry, concurrent game server pool, Lobby Browser home page (`RoomBrowserView`), and side-by-side **What's New** panel backed by repo-root `CHANGELOG.md` with minute-precision UTC timestamps rendered in local time.
- **Git Repo:** `~/code/within-reason` → `https://github.com/MAWoodMain/within-reason` (GHCR package `ghcr.io/mawoodmain/within-reason:latest`).
- **Quickstart, Telemetry & Unraid Deployment:** See `README.md`, `docs/MATCH_TELEMETRY_AND_DEBUGGING_GUIDE.md`, and `docs/UNRAID_DEPLOY.md`.

---

## Key Documents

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
   - Always copy `.sdfz` test fixtures into `~/code/within-reason/.test-sandbox/` and run Recoil binaries with `--isolation-dir` / `--write-dir` + `--config` pointing inside `.test-sandbox/`.
2. **Model Delegation Policy (Token Optimization):**
   - **Strong model (orchestrator / `inherit`):** Architecture, C++ `RecoilEngine` netcode patches, complex debugging, spec/code review, integration decisions.
   - **Lighter subagents (`flash` / `flash_lite`):** Bounded codebase/log reading, `.sdfz` fixture inspection, unit/integration test runs, UI/boilerplate implementation once interfaces are specified.
3. **Clean Checkpoints:**
   - Commit at the end of every completed task (small, passing commits).
   - Prepend a plain-English, minute-timestamped UTC entry (`## YYYY-MM-DD HH:MM UTC — <Title>`) to `CHANGELOG.md` for every player-visible change (verified by `npm test`).
   - Append a brief, high-level timestamped entry (`YYYY-MM-DD HH:MM UTC`) to `docs/DEV_NOTEBOOK.md` at the end of every milestone (or whenever a significant technical problem is solved).
   - Update `Current State` in this `HANDOFF.md` before finishing a session or milestone.

---

## Milestone Checklist

- [x] Phase 0: Feasibility, local recon, design spec approved, plans & sources prepared
- [x] Phase 1: Patched `spring-dedicated` (`recoil_2026.09.03`) + automated headless multi-client & `BARb` AI takeover PoC
- [x] Phase 2: Pure-TS `.sdfz` Replay Analyzer + Lobby Server + Sharded `spring-headless` AI Pool + Web UI
- [x] Phase 3: Cross-platform Windows + Linux local launcher (`within-reason://` + CLI fallback + isolated `pr-downloader`)
- [x] Phase 4: Custom Multiplayer Lobbies (Map Catalog, Startbox Polygons, Dynamic ModOptions, Granular Custom Unit Mutators, Presets, Live Spectators)
- [x] Phase 5: Summoner's Rift 5v5 MOBA Mode (`mutators/moba-rift/` — Champions, Abilities, Shop, Audio Pack, Jungle/Epics, Role-Aware Bot AI, 5-Round Balance Tuning)
- [x] Phase 6: Docker/GHCR CI, Unraid Production Deployment (`play.example.com`), and Polished Visual Documentation (`README.md` + `docs/images/`)
- [x] Phase 7: Co-op Tower Defense Mode (`mutators/tower-defense/`), Custom TD Pack Contract (`Skyfair`), & Headless Verifier (`npm run verify:td`)
- [x] Phase 8: 10 GiB Match Archive, Universal In-Game Bug Reporting, Passive Telemetry, Post-Game Interviews, Admin Portal & Machine API (`npm run fetch:matches`, `npm run verify:telemetry`)
- [x] Phase 9: Multi-player `StartPosType = 0` Auto-Start (`MatchRunner`) & TD Pregame `RecvLuaMsg` Guards
