import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import rawChangelog from '../../CHANGELOG.md?raw';

import {
  formatChangelogTimestamp,
  getBundledChangelogEntries,
  parseChangelogMarkdown,
  validateChangelogMarkdown,
  validateChangelogSources,
  validateBundledChangelog,
} from '../src/changelog.js';

describe('changelog parser, validator, and formatter', () => {
  it('shows every dated heading in the bundled changelog, including the first', () => {
    const headings = [...rawChangelog.matchAll(/## \d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC — (.+)/g)];
    expect(parseChangelogMarkdown(rawChangelog).map(entry => entry.title)).toEqual(
      headings.map(match => match[1].trim()),
    );
  });

  it('parses valid entries with CRLF line endings and optional document intro', () => {
    const raw = [
      '# Within Reason Changelog',
      '',
      'Player-facing updates and balance changes.',
      '',
      '## 2026-12-20 22:57 UTC — Multi-Lobby Browser',
      '- Browse and join live lobbies directly from the home page.',
      '- Run multiple matches at once when extra servers are available.',
      '',
      '## 2026-12-20 20:42 UTC — Balance Update',
      '<!-- balance -->',
      '- Rebalanced late-game Tower Defense waves and turret damage.',
      '',
    ].join('\r\n');

    const validation = validateChangelogMarkdown(raw);
    expect(validation.valid).toBe(true);
    expect(validation.errors).toEqual([]);
    expect(validation.entries).toHaveLength(2);

    const parsed = parseChangelogMarkdown(raw);
    expect(parsed).toEqual([
      {
        isoTimestamp: '2026-12-20T22:57Z',
        utcLabel: '2026-12-20 22:57 UTC',
        epochMs: Date.UTC(2026, 11, 20, 22, 57),
        category: 'improvement',
        title: 'Multi-Lobby Browser',
        changes: [
          'Browse and join live lobbies directly from the home page.',
          'Run multiple matches at once when extra servers are available.',
        ],
      },
      {
        isoTimestamp: '2026-12-20T20:42Z',
        utcLabel: '2026-12-20 20:42 UTC',
        epochMs: Date.UTC(2026, 11, 20, 20, 42),
        category: 'balance',
        title: 'Balance Update',
        changes: [
          'Rebalanced late-game Tower Defense waves and turret damage.',
        ],
      },
    ]);
  });

  it('rejects unknown, duplicate and misplaced categories', () => {
    for (const body of [
      ['<!-- typo -->', '- Note'],
      ['<!-- fix -->', '<!-- feature -->', '- Note'],
      ['- Note', '<!-- balance -->'],
    ]) {
      const raw = ['## 2026-12-20 22:57 UTC — Update', ...body].join('\n');
      expect(validateChangelogMarkdown(raw).valid).toBe(false);
    }
  });

  it('rejects timestamps with seconds, missing UTC, or impossible calendar dates', () => {
    const withSeconds = [
      '## 2026-12-20 22:57:12 UTC — Has Seconds',
      '- Should fail because seconds are not allowed.',
    ].join('\n');
    const secResult = validateChangelogMarkdown(withSeconds);
    expect(secResult.valid).toBe(false);
    expect(secResult.errors.length).toBeGreaterThan(0);

    const impossibleDate = [
      '## 2026-02-30 12:00 UTC — Impossible Calendar Date',
      '- February 30 does not exist.',
    ].join('\n');
    const dateResult = validateChangelogMarkdown(impossibleDate);
    expect(dateResult.valid).toBe(false);
    expect(dateResult.errors.some((e) => /invalid calendar date/i.test(e))).toBe(true);

    const missingUtc = [
      '## 2026-12-20 22:57 — Missing UTC',
      '- Missing timezone marker.',
    ].join('\n');
    const utcResult = validateChangelogMarkdown(missingUtc);
    expect(utcResult.valid).toBe(false);
    expect(utcResult.errors.length).toBeGreaterThan(0);
  });

  it('rejects entries that are not sorted newest-first', () => {
    const outOfOrder = [
      '## 2026-12-19 14:27 UTC — Older Release',
      '- Added Tier Start.',
      '',
      '## 2026-12-20 22:57 UTC — Newer Release',
      '- Added Lobby Browser.',
    ].join('\n');

    const result = validateChangelogMarkdown(outOfOrder);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => /newest-first/i.test(e))).toBe(true);
  });

  it('rejects entries with empty title or zero bullet items', () => {
    const emptyBullets = [
      '## 2026-12-20 22:57 UTC — No Bullets Yet',
      '',
      '## 2026-12-20 20:42 UTC — Valid Release',
      '- Has a real bullet.',
    ].join('\n');

    const result = validateChangelogMarkdown(emptyBullets);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => /at least one bullet/i.test(e))).toBe(true);

    const emptyTitle = [
      '## 2026-12-20 22:57 UTC —    ',
      '- Bullet under empty title.',
    ].join('\n');
    const titleResult = validateChangelogMarkdown(emptyTitle);
    expect(titleResult.valid).toBe(false);
  });

  it('formats timestamps in requested locale and timezone without seconds and falls back safely', () => {
    const formatted = formatChangelogTimestamp('2026-12-20T22:57Z', {
      locale: 'en-US',
      timeZone: 'America/New_York',
    });
    expect(formatted).toContain('Dec 20, 2026');
    expect(formatted).toContain('5:57');
    expect(formatted).not.toMatch(/:\d{2}:\d{2}/);

    const invalidTzFallback = formatChangelogTimestamp('2026-12-20T22:57Z', {
      locale: 'en-US',
      timeZone: 'Invalid/Zone_Name',
    });
    expect(invalidTzFallback).toBe('2026-12-20 22:57 UTC');

    const invalidIsoFallback = formatChangelogTimestamp('not-a-timestamp');
    expect(invalidIsoFallback).toBe('not-a-timestamp');
  });

  it('validates the bundled repo-root CHANGELOG.md with backfilled player entries', () => {
    const result = validateChangelogMarkdown(rawChangelog);
    expect(result.errors).toEqual([]);
    expect(result.valid).toBe(true);
    expect(result.entries.length).toBeGreaterThanOrEqual(10);
    const bundled = validateBundledChangelog();
    expect(bundled.errors).toEqual([]);
    expect(getBundledChangelogEntries()).toEqual(bundled.entries);
    const dir = new URL('../src/changelog/', import.meta.url);
    const notes = readdirSync(dir).filter(file => file.endsWith('.md')).sort()
      .flatMap(file => parseChangelogMarkdown(readFileSync(new URL(file, dir), 'utf8')));
    expect(bundled.entries).toEqual([...result.entries, ...notes].sort((a, b) => b.epochMs - a.epochMs));
  });
});

describe('independent player notes', () => {
  const history = '## 2026-12-20 14:20 UTC — Previous\n- First note';
  const note = '## 2026-12-21 14:20 UTC — Update\n<!-- fix -->\n- Fixed it';

  it('sorts by UTC across branches with deterministic ties and preserves the archive', () => {
    const result = validateChangelogSources(history, {
      'z.md': note, 'a.md': note.replace('Update', 'Another'),
      'older.md': note.replace('12-21', '12-18').replace('Update', 'Older'),
    });
    expect(result.errors).toEqual([]);
    expect(result.entries.map(entry => entry.title)).toEqual(['Another', 'Update', 'Previous', 'Older']);
    expect(result.entries[0].category).toBe('fix');
  });

  it.each([note + '\n' + history, '', note.replace('<!-- fix -->', ''), note.replace('12-21', '02-31'),
    history.replace('- First note', '<!-- feature -->\n- First note')])('identifies a bad or duplicated fragment by path', raw => {
    const result = validateChangelogSources(history, { 'branch.md': raw });
    expect(result.valid).toBe(false);
    expect(result.errors[0]).toContain('branch.md');
  });
});
