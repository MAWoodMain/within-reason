# Homepage Player Changelog Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a player-friendly **What's New** changelog panel beside Active Lobbies on the Lobby Browser home page, backed by a timestamped repo-root `CHANGELOG.md` with backfilled history and enforced in the repo's agent docs.

**Architecture:** Repo-root `CHANGELOG.md` uses a strict heading format (`## YYYY-MM-DD HH:MM UTC — Title`) with plain-English bullets and is bundled into `web` at build time via Vite `?raw` import. A pure module (`web/src/changelog.ts`) parses, validates, and formats UTC minute timestamps into the player's local date & time (no seconds), and a focused UI component (`web/src/components/ChangelogPanel.ts`) mounts inside a responsive CSS Grid alongside `Active Lobbies` in `RoomBrowserView`.

**Tech Stack:** TypeScript 5.7, Vite 5 (`?raw` static text import), Vanilla DOM helpers (`web/src/dom.ts`), CSS Grid + logical properties + `scrollbar-color`/`scrollbar-width` (with `@supports not (scrollbar-color: auto)` fallback), Vitest.

**Spec:** `docs/superpowers/specs/2026-12-20-homepage-changelog-design.md`

## Global Constraints

- Entries live in repo-root `CHANGELOG.md` using `## YYYY-MM-DD HH:MM UTC — <Title>` headings and plain-English player-understandable bullets (no raw git commit dumps, internal file paths, or developer jargon).
- Timestamps use minute precision (date & time, no seconds): authored in UTC (`YYYY-MM-DD HH:MM UTC`), rendered in `<time datetime="...">` in each player's local timezone with the UTC string in `title`.
- Side-by-side desktop layout (Option B) on the Lobby Browser home page: Active Lobbies on the left, scrollable **What's New** `<aside>` on the right, stacking vertically on narrow screens without cramping the room table.
- Must pass `npm run typecheck`, `npm run build`, and `npm test`.
- `Dockerfile` stage 4 (`node-builder`) must `COPY CHANGELOG.md ./CHANGELOG.md`.
- Match the existing BAR tactical dark theme, semantic accessibility (`<aside>`, `<h2>`, `<h3>`, `<article>`, `<time>`, `<ul>`), and `prefers-contrast: more` / `forced-colors: active` / `prefers-reduced-motion` support.

## Review Focus

1. **Invalid or second-precision timestamps in `CHANGELOG.md`** (e.g. `2026-12-20 22:57:12 UTC`, impossible calendar date `2026-02-30 12:00 UTC`, or missing `UTC`): `validateChangelogMarkdown` rejects them with clear line-referenced errors so broken timestamps fail `npm test`.
2. **Out-of-order entries in `CHANGELOG.md`** (appending at the bottom instead of prepending at the top): `validateChangelogMarkdown` enforces non-increasing chronological order (newest first).
3. **Malformed sections or Windows line endings (`\r\n`)**: parser normalizes CRLF, tolerates a top `#` title and intro text before the first `##`, ignores blank lines, and `validateChangelogMarkdown` rejects any `##` entry with an empty title or zero bullet points.
4. **Locale/timezone edge cases during local-time rendering**: `formatChangelogTimestamp` never outputs seconds and falls back gracefully to `YYYY-MM-DD HH:MM UTC` if `Intl.DateTimeFormat` fails or receives an invalid ISO string.
5. **Empty changelog list & responsive/accessibility integrity**: `buildChangelogPanel([])` renders a calm empty state instead of throwing, and `RoomBrowserView` renders `<aside aria-labelledby="changelog-heading">` alongside Active Lobbies with accessible `<time datetime>` elements.

---

## File Structure

- Create: `web/src/vite-env.d.ts` — Vite client ambient types so `*.md?raw` imports typecheck cleanly under `tsc`.
- Create: `web/src/changelog.ts` — Pure parser (`parseChangelogMarkdown`), strict validator (`validateChangelogMarkdown`), local minute-precision formatter (`formatChangelogTimestamp`), and default bundled entries (`getBundledChangelogEntries`).
- Create: `CHANGELOG.md` — Repo-root player-facing changelog backfilled from git history (`2026-12-18` through `2026-12-20`).
- Create: `web/src/components/ChangelogPanel.ts` — Semantic `<aside>` **What's New** panel builder.
- Create: `web/tests/changelog.test.ts` — Unit tests for parser, validator, formatter, and integrity check on the real `CHANGELOG.md`.
- Modify: `Dockerfile` — Copy `CHANGELOG.md` into stage 4 (`node-builder`) before `npm run build`.
- Modify: `web/src/components/RoomBrowser.ts` — Wrap `listPanel` and `buildChangelogPanel()` in `.room-browser-main-grid`.
- Modify: `web/src/styles.css` — Widen `.room-browser-container`, add `.room-browser-main-grid` (responsive 2-column -> 1-column), style `.changelog-panel` / `.changelog-list` / `.changelog-entry`, add scrollbar + high-contrast + `forced-colors` rules.
- Modify: `web/tests/roomBrowser.test.ts` — Verify home page renders **What's New** alongside Active Lobbies and handles empty entries cleanly.
- Modify: `AGENTS.md`, `HANDOFF.md`, `docs/DEV_NOTEBOOK.md` — Require future player-facing changes to prepend a timestamped plain-English entry to `CHANGELOG.md`, and record this milestone.

---

### Task 1: Changelog Parser, Validator & Local-Time Formatter

**Files:**
- Create: `web/src/vite-env.d.ts`
- Create: `web/src/changelog.ts`
- Test: `web/tests/changelog.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export interface ChangelogEntry {
    /** ISO 8601 UTC minute string, e.g. "2026-12-20T22:57Z" */
    isoTimestamp: string;
    /** Raw canonical UTC display string, e.g. "2026-12-20 22:57 UTC" */
    utcLabel: string;
    /** Unix epoch milliseconds for ordering checks */
    epochMs: number;
    /** Plain-English entry heading */
    title: string;
    /** Plain-English bullet points */
    changes: string[];
  }

  export interface ChangelogValidationResult {
    valid: boolean;
    entries: ChangelogEntry[];
    errors: string[];
  }

  export function parseChangelogMarkdown(raw: string): ChangelogEntry[];
  export function validateChangelogMarkdown(raw: string): ChangelogValidationResult;
  export function formatChangelogTimestamp(
    isoTimestamp: string,
    options?: { locale?: string; timeZone?: string },
  ): string;
  ```

- [ ] **Step 1: Write failing unit tests in `web/tests/changelog.test.ts`**

  Test cases:
  - `parses valid entries with CRLF line endings and optional document intro` — asserts 2 entries, exact `isoTimestamp`, `utcLabel`, `title`, and `changes` arrays.
  - `rejects timestamps with seconds, missing UTC, or impossible calendar dates` — tests `2026-12-20 22:57:12 UTC`, `2026-02-30 12:00 UTC`, and `2026-12-20 22:57` and asserts `valid === false` with descriptive `errors`.
  - `rejects entries that are not sorted newest-first` — older heading before newer heading yields `valid === false`.
  - `rejects entries with empty title or zero bullet items` — heading with no bullets yields `valid === false`.
  - `formats timestamps in requested locale and timezone without seconds and falls back safely` — checks `formatChangelogTimestamp('2026-12-20T22:57Z', { locale: 'en-US', timeZone: 'America/New_York' })` contains `Dec 20, 2026`, `5:57`, does NOT contain `:00` seconds; checks invalid ISO string falls back without throwing.

- [ ] **Step 2: Run test to verify it fails**

  Run: `npx vitest run web/tests/changelog.test.ts`
  Expected: FAIL because `web/src/changelog.ts` does not exist yet.

- [ ] **Step 3: Implement `web/src/vite-env.d.ts` and `web/src/changelog.ts`**

  - `web/src/vite-env.d.ts`: `/// <reference types="vite/client" />`
  - `web/src/changelog.ts`:
    - Strict heading regex: `/^##\s+(\d{4})-(\d{2})-(\d{2})\s+(\d{2}):(\d{2})\s+UTC\s+—\s+(.+)$/` (exact minute precision, UTC, em-dash separator).
    - Validate real calendar date/time by comparing `Date.UTC(y, m - 1, d, hh, mm)` parts back against `(y, m, d, hh, mm)` so `2026-02-30` or `25:99` fails.
    - Bullet lines match `/^-\s+(.+)$/`; multi-line indentation/blank lines ignored cleanly; any malformed `##` heading or entry with 0 bullets records an error in `validateChangelogMarkdown`.
    - Check non-increasing `epochMs` across consecutive entries in `validateChangelogMarkdown`.
    - `formatChangelogTimestamp` uses `Intl.DateTimeFormat(options?.locale, { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', ...(options?.timeZone ? { timeZone: options.timeZone } : {}) })` wrapped in `try/catch`, falling back to `YYYY-MM-DD HH:MM UTC` (or raw input if unparseable).

- [ ] **Step 4: Run test to verify it passes**

  Run: `npx vitest run web/tests/changelog.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit**

  ```bash
  git add web/src/vite-env.d.ts web/src/changelog.ts web/tests/changelog.test.ts
  git commit -m "feat(web): add player changelog markdown parser, validator, and formatter"
  ```

---

### Task 2: Backfill Root `CHANGELOG.md`, Bundled Loader & `Dockerfile` Copy

**Files:**
- Create: `CHANGELOG.md`
- Modify: `web/src/changelog.ts`
- Modify: `web/tests/changelog.test.ts`
- Modify: `Dockerfile:119-125`

**Interfaces:**
- Consumes: `parseChangelogMarkdown`, `validateChangelogMarkdown` from `web/src/changelog.ts`
- Produces:
  ```ts
  export function getBundledChangelogEntries(): readonly ChangelogEntry[];
  ```

- [ ] **Step 1: Write failing integrity test in `web/tests/changelog.test.ts`**

  Import `../../CHANGELOG.md?raw` and `getBundledChangelogEntries` from `../src/changelog.js`. Assert:
  - `validateChangelogMarkdown(rawChangelog)` returns `valid: true` and `errors: []`.
  - `entries.length >= 10` (historic milestones bridged).
  - `getBundledChangelogEntries()` returns the same parsed entries.

- [ ] **Step 2: Run test to verify it fails**

  Run: `npx vitest run web/tests/changelog.test.ts`
  Expected: FAIL because `CHANGELOG.md` and `getBundledChangelogEntries` do not exist yet.

- [ ] **Step 3: Author repo-root `CHANGELOG.md`, export `getBundledChangelogEntries()`, and update `Dockerfile`**

  - Write `CHANGELOG.md` with plain, player-understandable patch notes and real UTC minute timestamps (newest first), covering:
    - `2026-12-20 23:33 UTC — Spectators No Longer Block Match Start`
    - `2026-12-20 22:57 UTC — Multi-Lobby Browser & Multiple Concurrent Matches`
    - `2026-12-20 20:42 UTC — Tower Defense, MOBA & Dust Column Balance Update`
    - `2026-12-20 19:03 UTC — Instant Post-Game Feedback`
    - `2026-12-20 18:17 UTC — Late-Game Tower Defense Rebalance & Minimap Fix`
    - `2026-12-20 15:48 UTC — Faster Auto-Start for Co-op & Team Matches`
    - `2026-12-20 15:08 UTC — In-Game Bug Reporter (F9) & Post-Game Survey`
    - `2026-12-20 12:47 UTC — Skyfair Tower Defense Pack & Whaletail Pier Map`
    - `2026-12-20 01:55 UTC — Co-op Tower Defense Mode`
    - `2026-12-19 22:51 UTC — Dust Column Unit Pack, New Voices & Aegis-J Anti-Juno`
    - `2026-12-19 19:08 UTC — Tier 3/4 Economy Buildings & Apex Construction Mech`
    - `2026-12-19 14:27 UTC — Tier Start (Skip-Start Mode for T2, T3 & T4)`
    - `2026-12-19 04:55 UTC — 5v5 Summoner's Rift MOBA Mode`
    - `2026-12-18 23:41 UTC — Custom Multiplayer Lobbies, Start Boxes & Floating Chat`
    - `2026-12-18 01:44 UTC — Replay Resume Launch & Desktop Launcher`
  - Import `changelogMarkdown from '../../CHANGELOG.md?raw'` in `web/src/changelog.ts` and cache `getBundledChangelogEntries()`.
  - Add `COPY CHANGELOG.md ./CHANGELOG.md` in `Dockerfile` stage 4 (`node-builder`) right before `COPY shared/src ./shared/src`.

- [ ] **Step 4: Run test to verify it passes**

  Run: `npx vitest run web/tests/changelog.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit**

  ```bash
  git add CHANGELOG.md web/src/changelog.ts web/tests/changelog.test.ts Dockerfile
  git commit -m "docs: backfill player-facing CHANGELOG.md and wire build bundling"
  ```

---

### Task 3: Side-by-Side "What's New" Changelog Panel on the Home Page

**Files:**
- Create: `web/src/components/ChangelogPanel.ts`
- Modify: `web/src/components/RoomBrowser.ts:277-325`
- Modify: `web/src/styles.css:3946-4160,4250-4360`
- Test: `web/tests/roomBrowser.test.ts`

**Interfaces:**
- Consumes: `ChangelogEntry`, `formatChangelogTimestamp`, `getBundledChangelogEntries` from `web/src/changelog.js`; `el` from `web/src/dom.js`
- Produces:
  ```ts
  export function buildChangelogPanel(
    entries?: readonly ChangelogEntry[],
  ): HTMLElement;
  ```

- [ ] **Step 1: Write failing tests in `web/tests/roomBrowser.test.ts`**

  Add tests asserting:
  - Mounting `RoomBrowserView` renders `.room-browser-main-grid` containing both `section[aria-labelledby="room-browser-heading"]` (`Active Lobbies`) and `aside[aria-labelledby="changelog-heading"]` (`What's New`).
  - The changelog panel renders `<article class="changelog-entry">` items with `<h3>` titles, `<time datetime="...Z" title="... UTC">` timestamps formatted without seconds, and `<ul><li>` plain-English change items.
  - `buildChangelogPanel([])` renders a calm `"No updates posted yet."` empty state without throwing.

- [ ] **Step 2: Run test to verify it fails**

  Run: `npx vitest run web/tests/roomBrowser.test.ts`
  Expected: FAIL because `buildChangelogPanel` and the changelog `<aside>` do not exist yet.

- [ ] **Step 3: Implement `ChangelogPanel.ts`, wire into `RoomBrowser.ts`, and style in `web/src/styles.css`**

  - `web/src/components/ChangelogPanel.ts`:
    - Build `<aside class="panel changelog-panel" aria-labelledby="changelog-heading">`.
    - Header with `<h2 id="changelog-heading" class="panel-title">What's New</h2>` and subtle badge/subtitle (`Latest updates`).
    - Scrollable `<div class="changelog-list">` holding each `<article class="changelog-entry">` (`<h3>` title, `<time datetime={entry.isoTimestamp} title={entry.utcLabel}>{formatChangelogTimestamp(entry.isoTimestamp)}</time>`, `<ul><li>` items — all via `text` / `textContent`).
    - Empty fallback `<p class="changelog-empty">No updates posted yet.</p>` when `entries.length === 0`.
  - `web/src/components/RoomBrowser.ts`:
    - Wrap `listPanel` and `buildChangelogPanel()` in `<div class="room-browser-main-grid">` inside `container` (between `this.capacityRegionEl` and `buildLauncherDownloadBox`).
  - `web/src/styles.css`:
    - Widen `.room-browser-container` to `width: min(1340px, 100%)`.
    - Add `.room-browser-main-grid` (`display: grid; grid-template-columns: minmax(0, 1fr) 360px; align-items: start; gap: 0.9rem;`) and stack to `grid-template-columns: 1fr` below `980px`.
    - Ensure `.room-browser-panel` and `.changelog-panel` have `min-inline-size: 0`.
    - Style `.changelog-list` with `max-block-size: min(640px, 68dvh); overflow-y: auto; scrollbar-gutter: stable; overscroll-behavior: contain; scrollbar-width: thin; scrollbar-color: var(--scrollbar-thumb) var(--scrollbar-track);`, plus `@supports not (scrollbar-color: auto)` WebKit scrollbar fallback (with `scrollbar-width: auto` reset), `@media (prefers-contrast: more)` high-contrast thumb/track, and `.changelog-panel` / `.changelog-entry` in `@media (forced-colors: active)`.

- [ ] **Step 4: Run tests, typecheck, and production Vite build**

  Run: `npx vitest run web/tests/roomBrowser.test.ts web/tests/changelog.test.ts && npm run typecheck && npm run build`
  Expected: All tests PASS, typecheck exits 0, Vite build succeeds.

- [ ] **Step 5: Commit**

  ```bash
  git add web/src/components/ChangelogPanel.ts web/src/components/RoomBrowser.ts web/src/styles.css web/tests/roomBrowser.test.ts
  git commit -m "feat(web): add side-by-side What's New changelog panel to home page"
  ```

---

### Task 4: Require Player Changelog Notes in Agent Docs & Full Verification

**Files:**
- Modify: `AGENTS.md`
- Modify: `HANDOFF.md`
- Modify: `docs/DEV_NOTEBOOK.md`
- Modify: `CHANGELOG.md` (add entry for this homepage changelog feature itself!)

- [ ] **Step 1: Add the homepage changelog entry to `CHANGELOG.md`**

  Prepend a concise, player-friendly entry at the top of `CHANGELOG.md` with current UTC minute timestamp announcing the new **What's New** panel on the home page.

- [ ] **Step 2: Update `AGENTS.md` and `HANDOFF.md`**

  - In `AGENTS.md`:
    - Add a dedicated section **Updating the Player Changelog (`CHANGELOG.md`)** and a numbered item under **Standing Safety Rules** (or **Standing Rules**) requiring every player-facing change (new modes, custom units, balance tweaks, UI updates, gameplay/lobby bug fixes) to prepend a timestamped (`## YYYY-MM-DD HH:MM UTC — <Title>`, minute precision, no seconds) plain-English entry to `CHANGELOG.md` and verify with `npm test`.
    - Add `CHANGELOG.md`, `web/src/changelog.ts`, and `web/src/components/ChangelogPanel.ts` to the Quick Repo Map table.
  - In `HANDOFF.md`:
    - Under **Standing Rules → Clean Checkpoints**, require prepending a player-friendly, minute-timestamped UTC entry to `CHANGELOG.md` whenever shipping a player-facing change.
    - Update **Current State** with the homepage changelog milestone.
  - Append a brief timestamped entry to `docs/DEV_NOTEBOOK.md`.

- [ ] **Step 3: Run full verification suite**

  Run: `npm run typecheck && npm run build && npm test`
  Expected: All workspaces typecheck, build cleanly, and 100% of Vitest tests pass.

- [ ] **Step 4: Commit**

  ```bash
  git add CHANGELOG.md AGENTS.md HANDOFF.md docs/DEV_NOTEBOOK.md
  git commit -m "docs: require player-facing changelog notes in agent guides"
  ```
