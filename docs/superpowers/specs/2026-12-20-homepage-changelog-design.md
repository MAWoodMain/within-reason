# Homepage Player Changelog — Design Spec

**Date:** 2026-12-20  
**Size:** Small change  
**Status:** Proposed (awaiting approval)

## Intent & Why

Players landing on the Within Reason home page (the **Lobby Browser**) currently have no way to see what changed since their last session — new game modes, balance updates, custom unit packs, or bug fixes. Adding a player-friendly **What's New** panel beside Active Lobbies surfaces those changes immediately in plain English, and updating the repo's agent documentation ensures future changes keep the changelog up to date automatically.

## Goals

- Add a scrollable **What's New** changelog panel on the Lobby Browser home page (`RoomBrowserView`) right alongside **Active Lobbies** on desktop (stacking below on narrow/mobile viewports).
- Store entries in a single repo-root `CHANGELOG.md` using a clean, strict Markdown format (`## YYYY-MM-DD HH:MM UTC — Title` followed by plain-English bullets) bundled into the web UI at build time.
- Backfill historic player-facing entries bridging the gap from Within Reason's initial release through today's Multi-Lobby Browser, Co-op Tower Defense, Skyfair pack, MOBA, Dust Column, Tier Start, and recent balance/stability fixes.
- Display minute-precision timestamps (date & time, no seconds): authored in UTC (`YYYY-MM-DD HH:MM UTC`), rendered in `<time datetime="...">` in each player's local timezone with the UTC timestamp in the tooltip.
- Update `AGENTS.md` and `HANDOFF.md` to require future player-facing changes to prepend a timestamped, player-understandable entry to `CHANGELOG.md`.
- Validate `CHANGELOG.md` format, timestamps, and newest-first ordering in `npm test`.

## Non-Goals & Anti-Goals

- **No developer jargon:** Never dump raw git commit messages, file paths, function names, or internal refactors into player-facing notes.
- **No backend API or database:** Build-time inclusion via Vite keeps the home page fast with zero extra network calls.
- **No cramped room table:** Widen `.room-browser-container` appropriately on desktop so Active Lobbies stays comfortable beside the changelog column.

## Constraints

- Must pass `npm run typecheck`, `npm run build`, and `npm test`.
- `Dockerfile` (stage 4 `node-builder`) must `COPY CHANGELOG.md ./CHANGELOG.md` so production container builds include the root changelog file.
- Match the existing BAR tactical dark theme, keyboard/screen-reader accessibility (`<section aria-labelledby>`, `<article>`, `<time>`), and `forced-colors` / `prefers-reduced-motion` media queries.

## Approaches Considered

1. **Approach A — Full-width stacked panel below Active Lobbies + root `CHANGELOG.md`:** Kept the room table full width at `1140px`, but pushed updates below the fold whenever lobbies are active.
2. **Approach B (Selected) — Side-by-side desktop grid (Active Lobbies left, scrollable What's New right) + root `CHANGELOG.md`:** Surfaces patch notes immediately beside the lobby list on desktop while keeping a single GitHub-readable Markdown file that is trivial for agents and humans to prepend to.
3. **Approach C — Typed TypeScript data module (`shared/src/changelog.ts`):** Supported structured category filter pills without a Markdown parser, at the cost of being less pleasant to read directly on GitHub.

## Decided Details vs. Builder Calls

- **Decided:** Side-by-side desktop layout (Option B), root `CHANGELOG.md` source, backfilled historic entries, minute-precision date & time timestamps (no seconds), and mandatory agent doc rules (`AGENTS.md`, `HANDOFF.md`).
- **Builder calls:**
  - Exact desktop container width and grid split (proposed: `min(1340px, 100%)` with `minmax(0, 1fr) 360px` above `980px`, stacking vertically below `980px`).
  - Parser/formatter placement (`web/src/changelog.ts`) and Vite raw import wiring (`../../CHANGELOG.md?raw` + `web/src/vite-env.d.ts` if needed).
  - Scrollable panel height cap on desktop so the changelog stays tidy alongside an empty or populated lobby table.
