# Within Reason Refactor & Unraid Migration Design

**Date:** 2026-12-19
**Status:** Approved

## Intent & Why
The project has expanded beyond replay resuming into custom Beyond All Reason lobbies, startbox drawing, presets, and custom unit mutators. Renaming from **BAR Resume** (`bar-resume`) to **Within Reason** (`within-reason`) aligns the brand, packages, launcher URI scheme, GitHub repository, GHCR image, local checkout, and Unraid deployment under one consistent name.

## Goals
- Rename all user-facing branding, npm workspaces (`@within-reason/*`), Go launcher module/binary/URI scheme (`within-reason://`), HTTP headers, cookies/storage keys, AI worker widget, mutator test pack, scripts, docs, and in-game engine SyncBarrier chat notices (`[Within Reason]`).
- Keep `play.example.com`, ports (`8453/TCP`, `8452/UDP`), `NginxProxyManager` (`192.168.50.10`), and Unraid `Custom : br0` fixed IP (`192.168.50.30`) completely unchanged.
- Rename GitHub repo `MAWoodMain/bar-resume` → `MAWoodMain/within-reason`, publish `ghcr.io/mawoodmain/within-reason:latest` (public), and migrate the live Unraid deployment while preserving `/mnt/user/appdata/within-reason` (~620 MB BAR map/package cache) and the existing host secret.
- Remove the old stopped `bar-resume` container and `my-bar-resume.xml` template on Unraid once `within-reason` is verified healthy.
- Rename `~/code/bar-resume` → `~/code/within-reason` and repair git worktrees cleanly.

## Non-Goals
- No domain, TLS, Nginx Proxy Manager, or router port-forwarding changes.
- No visual redesign or icon replacement (keep existing icon set served at `https://play.example.com/icon-512.png`).
- No editing of Antigravity's internal desktop app state files (user will re-point the sidebar project entry to `~/code/within-reason`).

## Approaches Considered
1. **UI-only rebrand** — Fast, but leaves `bar-resume://` links, `ghcr.io/mawoodmain/bar-resume`, and `bar-resume` containers out of sync. Rejected.
2. **Hard clean break everywhere** — Clean, but breaks any env var still named `BAR_RESUME_*` and gives legacy launcher users no version-mismatch prompt. Rejected.
3. **Full clean rename + lightweight server compatibility (Selected)** — Cleanly renames all code, packages, launcher (`within-reason://`, v`0.3.0`), GitHub, GHCR, and Unraid to `within-reason`, while keeping server fallbacks for `BAR_RESUME_{HOST_SECRET,CACHE_DIR,MAX_AIS_PER_WORKER}` and recognizing legacy `bar-resume-launcher/*` User-Agent/headers as outdated so existing players get the in-app **Update Launcher** prompt.

## Constraints & Verification
- Never modify `~/.var/app/info.beyondallreason.bar/data` or `~/.local/state/Beyond All Reason`.
- Never expose or log `WITHIN_REASON_HOST_SECRET` / `BAR_RESUME_HOST_SECRET` values.
- All Vitest tests, TypeScript builds, Go tests + Linux/Windows `go vet` + cross-compiles, and `git am` patch checks must pass before pushing.
- Verify live `within-reason` Unraid container `(healthy)` and `https://play.example.com` response before deleting the old `bar-resume` container/template.
