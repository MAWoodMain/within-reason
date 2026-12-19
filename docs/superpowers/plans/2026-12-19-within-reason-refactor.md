# Within Reason Refactor & Unraid Migration Implementation Plan

> **For agentic workers:** Execute task-by-task with verification gates and clean checkpoints.

**Goal:** Refactor the entire BAR Resume project to **Within Reason** (`within-reason`, `within-reason://`), migrate GitHub/GHCR (`MAWoodMain/within-reason`, `ghcr.io/mawoodmain/within-reason:latest`), migrate the live Unraid deployment on `192.168.50.30`, and rename `~/code/bar-resume` → `~/code/within-reason`.

**Architecture:** Full clean rename across TypeScript workspaces, Vite Web UI, Express/WS server, Go launcher, AI worker widget, mutator pack, engine patch notices, Docker/Compose, scripts, and docs, while keeping server-side env var fallbacks (`BAR_RESUME_*`) and legacy launcher header recognition so existing friends get an automatic **Update Launcher** prompt.

**Tech Stack:** TypeScript (Node 22, Express 5, ws, Vite 5, Vitest), Go 1.22, C++ git patches (RecoilEngine 2026.09.03), Docker/GHCR, Unraid OS 7.4.1.

**Spec:** `docs/superpowers/specs/2026-12-19-within-reason-refactor-design.md`

## Global Constraints
- Keep `play.example.com`, ports (`8453/TCP`, `8452/UDP`), `NginxProxyManager` (`192.168.50.10`), and Unraid `Custom : br0` IP (`192.168.50.30`) unchanged.
- Keep existing icons (`web/public/*`, served at `https://play.example.com/icon-512.png`).
- Change launcher URI scheme from `bar-resume://` to `within-reason://` and bump launcher version to `0.3.0`.
- Preserve `/mnt/user/appdata/bar-resume` → `/mnt/user/appdata/within-reason` (~620 MB cache) and existing host secret.
- Remove old stopped `bar-resume` container + `my-bar-resume.xml` template on Unraid after `within-reason` is verified healthy.

## Review Focus
1. Legacy `BAR_RESUME_HOST_SECRET` / `BAR_RESUME_CACHE_DIR` / `BAR_RESUME_MAX_AIS_PER_WORKER` env vars still work when `WITHIN_REASON_*` is unset (tested in server tests).
2. Legacy `bar-resume-launcher/0.2.0` + `X-Bar-Resume-Launcher-Version` request still triggers `launcher_handshake` with `outdated: true` so existing players see Update Launcher (tested in `roomApi.test.ts`).
3. New `within-reason-launcher/0.3.0` + `X-Within-Reason-Launcher-Version: 0.3.0` triggers `launcher_handshake` with `outdated: false` (tested in `roomApi.test.ts` and Go tests).
4. Engine patch diffs (`0007`, `0010`, `0011`, `0012`) preserve valid unified diff headers/context so `git am --3way` succeeds in Docker `engine-builder`.
5. Zero leftover broken imports (`@bar-resume/shared`), dead download URLs, or stale `bar-resume://` links in UI/launcher/Dockerfile.

---

### Task 1: Workspace Packages, Shared Config, Server, AI Worker & Mutators
- Rename npm packages (`within-reason`, `@within-reason/shared`, `@within-reason/server`, `@within-reason/web`) in `package.json`, `shared/package.json`, `server/package.json`, `web/package.json`, `vitest.config.ts`, `web/tsconfig.json`, `web/vite.config.ts`, and refresh `package-lock.json`.
- Update server imports, env var readers (`WITHIN_REASON_*` with `BAR_RESUME_*` fallback), cookies (`within_reason_host`, `within_reason_room`), launcher binary allowlist (`within-reason-launcher-{windows-amd64.exe,linux-amd64}`), launcher version handshake (accept both `within-reason-launcher/` and legacy `bar-resume-launcher/`), minimum version `0.3.0`, AI worker paths (`ai-worker/LuaUI/Widgets/within_reason_ai_worker.lua`, `within_reason_worker.json`), temp dir prefix (`within-reason-match-`), and mutator labels/paths (`mutators/within-reason-test-pack/`).
- Rename `ai-worker/LuaUI/Widgets/bar_resume_ai_worker.lua` → `within_reason_ai_worker.lua` and `mutators/bar-resume-test-pack` → `mutators/within-reason-test-pack` + update `scripts/generate-test-mutator.py`.

### Task 2: Web UI Branding, Launcher Links & Storage Keys
- Update `web/index.html`, `web/src/**`, and `web/tests/**` to **Within Reason**, `within-reason://`, `within-reason-launcher`, `within_reason_*` cookies/localStorage, `__WITHIN_REASON_GIT_SHA__`, and updated GitHub URLs (`https://github.com/MAWoodMain/within-reason`).

### Task 3: Go Launcher Refactor (`within-reason://`, `v0.3.0`)
- Rename module in `launcher/go.mod` to `within-reason/launcher` and move `launcher/cmd/bar-resume-launcher` → `launcher/cmd/within-reason-launcher`.
- Update `launcher/internal/{detect,uri,launch}` to use `within-reason://`, `HKCU\Software\Classes\within-reason`, `x-scheme-handler/within-reason`, `within-reason-launcher.desktop`, `~/.within-reason` / `%LOCALAPPDATA%\within-reason`, `WITHIN_REASON_*` env vars (with `BAR_RESUME_*` fallback), headers `User-Agent: within-reason-launcher/0.3.0` + `X-Within-Reason-Launcher-Version: 0.3.0`, and `LauncherVersion = "0.3.0"`.
- Update `launcher/scripts/build-all.sh`, all Go unit tests, verify `go test ./...` + Linux/Windows `go vet`, and rebuild binaries.

### Task 4: Engine Patch Notices, Dockerfile, Compose, Scripts, Tests & Docs
- Update `[BAR Resume]` → `[Within Reason]` in `engine-patch/patches/{0007,0010,0011,0012}*.patch` without altering hunk line counts.
- Update `Dockerfile`, `docker-compose.yml`, `scripts/start-host.sh`, `tests/phase1/**`, `tests/phase3/**`, `README.md`, `HANDOFF.md`, `docs/UNRAID_DEPLOY.md`, and `docs/DEV_NOTEBOOK.md`.

### Task 5: Local Verification & Merge to `master`
- Run `npm test`, `npm run typecheck`, `npm run build`, Go tests/vet/build, verify zero stale `bar-resume` references in active code.
- Commit cleanly on `refactor_unraid_deployment` and fast-forward/merge into `master`.

### Task 6: GitHub Rename & GHCR Image Publish
- Rename `MAWoodMain/bar-resume` → `MAWoodMain/within-reason` and update description via GitHub API.
- Update git `origin` remote to `https://github.com/MAWoodMain/within-reason.git`, push `master`.
- Monitor GitHub Actions workflow `.github/workflows/docker.yml` until `ghcr.io/mawoodmain/within-reason:latest` finishes building and confirm public package visibility.

### Task 7: Live Unraid Migration (`https://nas.example.com`)
- Stop `bar-resume`, rename `/mnt/user/appdata/bar-resume` → `/mnt/user/appdata/within-reason`, deploy `within-reason` on `Custom : br0` (`192.168.50.30`) with `ghcr.io/mawoodmain/within-reason:latest`, `Autostart: On`, `--restart unless-stopped`, existing host secret in `WITHIN_REASON_HOST_SECRET`, and verify `(healthy)` + live `https://play.example.com`.
- Remove old stopped `bar-resume` container and `my-bar-resume.xml` template.

### Task 8: Local Repo Rename & Antigravity Handoff
- Rename `~/code/bar-resume` → `~/code/within-reason` and run `git worktree repair`.
- Verify live `https://play.example.com` and report exact Antigravity sidebar update step for the user.
