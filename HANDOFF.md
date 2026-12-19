# BAR Resume — Agentic Development Handoff

Read this file first when starting or resuming any session on `~/code/bar-resume`.

---

## Current State

- **Active Phase:** Launcher Sense & Outdated Version Handshake (`v0.2.0`) + Custom Lobby UX Overhaul + Granular Custom Units on `feat/custom-unit-mutators` (ready for the user's review & merge to `master`).
- **Last Completed Milestone:** Launcher Availability Sense & Version Handshake (`2026-12-19 00:10 UTC`): bumped Go launcher to `0.2.0` with `User-Agent: bar-resume-launcher/0.2.0` & `X-Bar-Resume-Launcher-Version` headers (rebuilt Linux & Windows binaries), added server-side `launcher_handshake` WS event + semver `isLauncherVersionOutdated` check on `GET /api/rooms/:id/launch` (ignoring web UI `web-preview` checks), and added Web UI first-visit amber cue on `⬇ Launcher`, `⬇ Update Launcher` alert when outdated, and 3.2s launch-click handshake watchdog auto-opening the Launcher Help modal if neither focus loss nor server handshake occurs — `143/143` JS/TS tests + all Go tests passing.
- **Git Repo:** `~/code/bar-resume` → `https://github.com/MAWoodMain/bar-resume` (GHCR package `ghcr.io/mawoodmain/bar-resume:latest`).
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
   - Always copy `.sdfz` test fixtures into `~/code/bar-resume/.test-sandbox/` and run Recoil binaries with `--isolation-dir` / `--write-dir` + `--config` pointing inside `.test-sandbox/`.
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
- [x] Phase 3: Cross-platform Windows + Linux local launcher (`bar-resume://` + CLI fallback + isolated `pr-downloader`)
