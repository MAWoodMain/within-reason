import { describe, expect, it, vi } from 'vitest';
import { parseChangelogMarkdown } from '../src/changelog.js';
import { buildChangelogPanel } from '../src/components/ChangelogPanel.js';
import { RoomBrowserView } from '../src/components/RoomBrowser.js';
import { savePlayerName } from '../src/cookies.js';
import {
  findNodes,
  collectAllText,
  createFakeDom,
  flushRealTimers,
} from './fixtures/roomBrowser.js';

describe('Changelog panel', () => {
  it('renders the What’s New changelog panel beside Active Lobbies with minute-precision timestamps', async () => {
    const dom = createFakeDom();
    savePlayerName('CommanderAlex');
    vi.stubGlobal('fetch', async () =>
      new Response(
        JSON.stringify({
          capacity: { total: 2, inUse: 0, available: 2, basePort: 8452, maxPort: 8453 },
          rooms: [],
          memberships: {},
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const view = new RoomBrowserView(dom.root, {
      onEnterRoom: () => {},
    });
    try {
      await flushRealTimers();

      const grid = dom.rootNode.querySelector('.room-browser-main-grid');
      expect(grid).not.toBeNull();

      const lobbiesSection = grid?.querySelector('.room-browser-panel');
      expect(lobbiesSection?.getAttribute('aria-labelledby')).toBe('room-browser-heading');
      expect(lobbiesSection?.querySelector('#room-browser-heading')?.tagName).toBe('H1');

      const changelogAside = grid?.querySelector('.changelog-panel');
      expect(changelogAside?.tagName).toBe('ASIDE');
      expect(changelogAside?.getAttribute('aria-labelledby')).toBe('changelog-heading');

      const heading = changelogAside?.querySelector('#changelog-heading');
      expect(heading?.tagName).toBe('H2');
      expect(heading?.textContent).toBe("What's New");

      const entries = findNodes(
        changelogAside,
        (n) => n.tagName === 'ARTICLE' && n.classList.contains('changelog-entry'),
      );
      expect(entries.length).toBeGreaterThanOrEqual(10);

      const firstEntry = entries[0];
      const entryTitle = firstEntry.querySelector('.changelog-entry-title');
      expect(entryTitle?.tagName).toBe('SPAN');
      expect(entryTitle?.textContent.trim().length).toBeGreaterThan(0);
      expect(findNodes(firstEntry, (n) => n.tagName === 'H3')).toHaveLength(0);

      const timeEl = findNodes(firstEntry, (n) => n.tagName === 'TIME')[0];
      expect(timeEl?.getAttribute('datetime')).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}Z$/);
      expect(timeEl?.getAttribute('title')).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC$/);
      expect(timeEl?.textContent).not.toMatch(/:\d{2}:\d{2}/);

      const bullets = findNodes(firstEntry, (n) => n.tagName === 'LI');
      expect(bullets.length).toBeGreaterThan(0);
    } finally {
      view.destroy();
    }
  });

  it('leads with features and keeps every other note in a closed category', () => {
    createFakeDom();
    const categories = ['fix', 'balance', 'feature', 'feature', 'feature', 'feature'];
    const entries = parseChangelogMarkdown(categories.map((category, i) =>
      `## 2026-12-20 12:0${6 - i} UTC — Update ${i}\n<!-- ${category} -->\n- Note`
    ).join('\n'));
    const panel = buildChangelogPanel(entries);
    const highlights = panel.querySelector('.changelog-highlights');
    const sectionHeading = highlights?.querySelector('.changelog-subtitle');
    expect(sectionHeading?.tagName).toBe('H3');
    expect(sectionHeading?.textContent).toBe('Latest features');
    const titles = findNodes(highlights, n => n.classList.contains('changelog-entry-title'));
    expect(titles.every(n => n.tagName === 'SPAN')).toBe(true);
    expect(titles.map(n => n.textContent)).toEqual(['Update 2', 'Update 3', 'Update 4']);
    const groups = findNodes(panel, n => n.classList.contains('changelog-group'));
    expect(groups.map(group => group.querySelector('.changelog-entry-title')?.textContent))
      .toEqual(['Update 5', 'Update 1', 'Update 0']);
    const counts = findNodes(panel, n => n.classList.contains('changelog-count'));
    expect(counts.every(c => c.querySelector('.visually-hidden')?.textContent.includes('entr'))).toBe(true);
    expect(groups.every(group => group.getAttribute('open') === null)).toBe(true);
    expect(findNodes(panel, n => n.getAttribute('open') === '')).toHaveLength(1);
  });

  it('renders a calm empty state when buildChangelogPanel receives no entries', () => {
    createFakeDom();
    const panel = buildChangelogPanel([]);
    expect(panel.tagName).toBe('ASIDE');
    expect(collectAllText(panel)).toContain('No updates posted yet.');
  });
});
