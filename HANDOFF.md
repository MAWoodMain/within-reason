# BAR Resume — Agentic Development Handoff

Read this file first when starting or resuming any session on `~/code/bar-resume`.

---

## Current State

- **Active Phase:** All 3 phases COMPLETE on branch `feat/phase3-cross-platform-launcher` — ready to merge into `master` and play with friends!
- **Last Completed Milestone:** Phase 3 — Zero-dependency Go cross-platform launcher (`bar-resume-launcher` for Linux + Windows amd64), user-level `bar-resume://` protocol registration, isolated `SPRING_DATADIR` + `--write-dir` + `--config` launch, and full-stack Phase 1 + 2 + 3 E2E verification (`tests/phase3/test_launcher_e2e.py`, PASS with zero desyncs and zero modifications to BAR directories).
- **Git Repo:** Local-only git repo at `~/code/bar-resume` (**no remote configured** — do not add one unless asked).
- **Quickstart Guide:** See `README.md` for step-by-step host + Windows/Linux friend setup instructions.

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
