# Within Reason — Agentic Development Handoff

Read this file first when starting or resuming any session on `~/code/within-reason`.

---

## Current State

- **Active Phase:** Within Reason — Drop-In Custom Units Contributor Workflow, T3/T4 Economy Pack & Agent Guide (`2026-12-19`).
- **Last Completed Milestone:** Refactored custom units into zero-conflict drop-in folders (`mutators/units/<unit_id>/unit.json`) with per-unit `modes` scoping, validator (`npm run validate:units`), multi-unit isolated headless Recoil verifier (`npm run verify:unit -- <id1> [<id2> ...]`), PR CI, and `docs/CUSTOM_UNIT_AGENT_GUIDE.md`; dogfood-tested the workflow with a cold subagent to add 10 custom-modeled T3 & T4 economy buildings + T2–T4 nano build turrets (`zzz_eco_*`), upgraded `unitValidator.ts` (NANO turrets, high-res `h ` mex yardmaps, `.cob` energy converter warning, `MISSING_SCALED_UNITDEF_FIELD`), fixed `zzz_test_arc_spire` (`energymake = 120`), and expanded the agent guide with visual progress checkpoints, automated playtesting guidance, and BAR building recipes.
- **Git Repo:** `~/code/within-reason` → `https://github.com/MAWoodMain/within-reason` (GHCR package `ghcr.io/mawoodmain/within-reason:latest`).
- **Quickstart & Unraid Deployment:** See `README.md` and `docs/UNRAID_DEPLOY.md`.

---

## Key Documents

- **Quickstart ("How to Run With Friends"):** `README.md`
- **Approved Design Spec:** `docs/superpowers/specs/2026-12-17-bar-resume-design.md`
- **Upstream Sources & Protocol Reference:** `docs/SOURCES.md`
- **Development Notebook (update at every milestone!):** `docs/DEV_NOTEBOOK.md`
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
