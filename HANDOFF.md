# Within Reason — Agentic Development Handoff

Read this file first when starting or resuming any session on `/home/matt/code/within-reason`.

---

## Current State

- **Active Phase:** Within Reason — Custom Units, T3 Gantry Constructor, T2→T3 Mex Upgrades & BYAR UI Config Fix (`2026-12-19`).
- **Last Completed Milestone:** Fixed `shortName: 'BYAR'` in composed standard/custom-unit mutator `modinfo.lua` so BAR loads each player's seeded `LuaUI/Config/BYAR.lua` (preserving Old Build Menu vs. Grid Menu preferences, keeping MOBA on `'MOBA'`); fixed `zzz_eco_t3_metal_extractor` in-place T2→T3 upgrades (center 2×2 `o`-cell `h ` yardmap + LuaUI `WG.resource_spot_builder` dynamic-buildoptions sync); and added `zzz_eco_t3_constructor` (**Apex Construction Mech** — amphibious `HABOT5` T3 gantry constructor built by `armshltx`/`corgant`/`leggant` + underwater gantries, per-team faction T2 buildlist gadget, LuaUI resource-spot sync, wired into all 10 `zzz_eco_*` buildings and Tier Start `t3` constructor slots).
- **Git Repo:** `/home/matt/code/within-reason` → `https://github.com/MAWoodMain/within-reason` (GHCR package `ghcr.io/mawoodmain/within-reason:latest`).
- **Quickstart & Unraid Deployment:** See `README.md` and `docs/UNRAID_DEPLOY.md`.

---

## Key Documents

- **Quickstart ("How to Run With Friends"):** `README.md`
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
   - `/home/matt/.var/app/info.beyondallreason.bar/data` and `/home/matt/.local/state/Beyond All Reason` are **strictly read-only**.
   - Always copy `.sdfz` test fixtures into `/home/matt/code/within-reason/.test-sandbox/` and run Recoil binaries with `--isolation-dir` / `--write-dir` + `--config` pointing inside `.test-sandbox/`.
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
- [x] Phase 6: Docker/GHCR CI, Unraid Production Deployment (`bar.mawood.me`), and Polished Visual Documentation (`README.md` + `docs/images/`)
