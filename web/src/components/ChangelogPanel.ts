import {
  type ChangelogEntry,
  formatChangelogTimestamp,
  getBundledChangelogEntries,
} from '../changelog.js';
import { el } from '../dom.js';

function buildEntry(entry: ChangelogEntry, expanded = false): HTMLElement {
  const summary = el(
    'summary',
    {},
    el('span', { className: 'changelog-entry-title', text: entry.title }),
    el('time', {
      className: 'changelog-entry-time',
      text: formatChangelogTimestamp(entry.isoTimestamp),
      attrs: { datetime: entry.isoTimestamp, title: entry.utcLabel },
    }),
  );
  const notes = el('ul', { className: 'changelog-bullets' },
    ...entry.changes.map(text => el('li', { text })),
  );
  return el('article', { className: 'changelog-entry' },
    el('details', { attrs: expanded ? { open: '' } : {} }, summary, notes),
  );
}

export function buildChangelogPanel(
  entries: readonly ChangelogEntry[] = getBundledChangelogEntries(),
  showLightweightLauncher = false,
): HTMLElement {
  // Older release notes still recommend the standalone download.
  if (!showLightweightLauncher) {
    const standalone = /\b(?:lightweight|standalone|browser|Within Reason|one-click) launcher\b/i;
    entries = entries.flatMap(entry => {
      if (standalone.test(entry.title)) return [];
      const changes = entry.changes.filter(change => !standalone.test(change));
      return changes.length ? [{ ...entry, changes }] : [];
    });
  }
  const list = el('div', {
    className: 'changelog-list',
    attrs: { id: 'home-changelog-list' },
  });

  if (!entries.length) {
    list.append(el('p', { className: 'changelog-empty', text: 'No updates posted yet.' }));
  }

  const features = entries.filter(entry => entry.category === 'feature');
  const recent = features.slice(0, 3);
  if (recent.length) {
    list.append(el('div', { className: 'changelog-highlights' },
      el('h3', { className: 'changelog-subtitle', text: 'Latest features' }),
      ...recent.map((entry, index) => buildEntry(entry, index === 0)),
    ));
  }

  const groups = [
    ['Earlier features', features.slice(recent.length)],
    ['Improvements', entries.filter(entry => entry.category === 'improvement')],
    ['Balance changes', entries.filter(entry => entry.category === 'balance')],
    ['Bug fixes', entries.filter(entry => entry.category === 'fix')],
  ] as const;
  for (const [label, items] of groups) {
    if (!items.length) continue;
    const group = el('details', { className: 'changelog-group' },
      el('summary', {},
        el('span', { text: label }),
        el(
          'span',
          { className: 'changelog-count' },
          String(items.length),
          el('span', {
            className: 'visually-hidden',
            text: items.length === 1 ? ' entry' : ' entries',
          }),
        ),
      ),
      ...items.map(entry => buildEntry(entry)),
    );
    // A category can open at the bottom of the scrollable panel.
    group.addEventListener('toggle', () => {
      if (group.open) {
        list.scrollTop += group.getBoundingClientRect().top - list.getBoundingClientRect().top;
      }
    });
    list.append(group);
  }

  return el(
    'aside',
    {
      className: 'panel changelog-panel',
      attrs: { 'aria-labelledby': 'changelog-heading' },
    },
    el('h2', {
      className: 'panel-title',
      text: "What's New",
      attrs: { id: 'changelog-heading' },
    }),
    list,
  );
}
