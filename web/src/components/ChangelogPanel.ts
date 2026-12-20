import {
  type ChangelogEntry,
  formatChangelogTimestamp,
  getBundledChangelogEntries,
} from '../changelog.js';
import { el } from '../dom.js';

export function buildChangelogPanel(
  entries: readonly ChangelogEntry[] = getBundledChangelogEntries(),
): HTMLElement {
  const header = el(
    'div',
    { className: 'changelog-header' },
    el('h2', {
      className: 'panel-title',
      text: "What's New",
      attrs: { id: 'changelog-heading' },
    }),
    el('span', {
      className: 'changelog-subtitle',
      text: 'Patch notes',
    }),
  );

  const list = el('div', {
    className: 'changelog-list',
    attrs: { id: 'home-changelog-list' },
  });

  if (entries.length === 0) {
    list.append(
      el('p', {
        className: 'changelog-empty',
        text: 'No updates posted yet.',
      }),
    );
  } else {
    for (let i = 0; i < entries.length; i += 1) {
      const entry = entries[i];
      const bulletList = el('ul', { className: 'changelog-bullets' });
      for (const change of entry.changes) {
        bulletList.append(el('li', { text: change }));
      }

      const article = el(
        'article',
        {
          className:
            i === 0
              ? 'changelog-entry is-latest'
              : 'changelog-entry',
        },
        el(
          'div',
          { className: 'changelog-entry-header' },
          el('h3', {
            className: 'changelog-entry-title',
            text: entry.title,
          }),
          el('time', {
            className: 'changelog-entry-time',
            text: formatChangelogTimestamp(entry.isoTimestamp),
            attrs: {
              datetime: entry.isoTimestamp,
              title: entry.utcLabel,
            },
          }),
        ),
        bulletList,
      );
      list.append(article);
    }
  }

  return el(
    'aside',
    {
      className: 'panel changelog-panel',
      attrs: { 'aria-labelledby': 'changelog-heading' },
    },
    header,
    list,
  );
}
