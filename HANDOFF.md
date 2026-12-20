# Within Reason — Agentic Development Handoff

Read this file first when starting or resuming any session on `/home/matt/code/within-reason`.

---

## Current State

- **Active Phase:** Within Reason — Tower Defense Custom Game Mode (`feat/tower-defense-mode`, `2026-12-20`).
- **Last Completed Milestone:** Implemented, audited, and balance-tested the full Co-op **Tower Defense (`td`)** custom game mode (`mutators/tower-defense/`, `shared/src/tdCatalog.ts`, `server/src/rooms/tdTweakDefs.ts`, `roomManager.ts`, `server/src/index.ts`, `mutatorService.ts`, `web/` TD lobby UI, and `scripts/verify-td.mjs`). Features frame-0 sculpted `4480 × 3200` elmo recessed-track arenas with flat elevated build terraces and invincible walls across 4 preset layouts (`Serpentine`, `Spiral`, `Dual Merge`, `U-Bend`), zero-unit global builder UI, shared co-op Metal with `1,000,000` storage + hidden infinite Energy, 14 curated factionless BAR turrets + 16 multi-domain creeps (Standard, Swarm, Fast, Armored, Stealth, Air, Boss), lobby-configurable tower roster & wave domains, drop-in custom TD pack contract (`modes: ["td"]` + `splitInto`), native BAR XP + `+10%`/rank damage bonus + Force Level Up + 75% Sell refund, EMP & Juno cooldown abilities, togglable build timer + Next-Wave warnings, strict clean-mode LuaUI (240/330 stock BYAR widgets suppressed, 0 stray HUD elements, `gui_rank_icons_gl4.lua` preserved), and isolated headless Recoil verification (`npm run verify:td` — mechanics, 330-widget UI audit, and endless survival balance clearing 16 waves before `DEFEAT` on Wave 17).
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
