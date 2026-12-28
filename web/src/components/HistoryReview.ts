import type { HistoryReviewRow, PlayerAccount } from '@within-reason/shared';
import { accountRequest } from '../api.js';
import { el } from '../dom.js';
import { shortModeName } from '../gameModes.js';
import { formatDurationShort } from './PostGameInterview.js';

export function historyReview(user: PlayerAccount) {
  const path = 'admin/accounts/' + user.id + '/history';
  const panel = el('details', { className: 'history-review' });
  const name = el('input', { className: 'input', attrs: {
    type: 'search', 'aria-label': 'Past player name', maxlength: '128',
  } });
  name.value = user.name;
  const status = el('p', { attrs: { role: 'status' } });
  const results = el('div', { className: 'account-list' });
  function button(text: string, action: () => void) {
    const node = el('button', { text, className: 'btn btn-secondary btn-sm', attrs: { type: 'button' } });
    node.onclick = action;
    return node;
  }
  let sequence = 0;
  async function load(linked: boolean, page = 0, query = name.value.trim(), notice = '') {
    const request = ++sequence;
    const search = { name: query, linked, page };
    results.replaceChildren();
    status.textContent = 'Loading games…';
    try {
      const { rows, more } = await accountRequest<{ rows: HistoryReviewRow[]; more: boolean }>(path, search);
      if (request !== sequence) return;
      const selected = new Set<HistoryReviewRow>();
      const verb = linked ? 'Unlink' : 'Link';
      const apply = button(verb + ' selected', async () => {
        if (!selected.size || !window.confirm(
          verb + ' ' + selected.size + ' selected player slots ' + (linked ? 'from ' : 'to ') +
          user.name + ' (' + user.email + ')? ' +
          (linked ? 'This removes the reviewed links only.' : 'This grants access to the selected match summaries. Verify each slot first.'),
        )) return;
        apply.disabled = true;
        const items = [...selected].map(({ match, participant }) => ({ match, participant }));
        results.replaceChildren();
        status.textContent = 'Saving…';
        try {
          const { changed } = await accountRequest<{ changed: number }>(path, { ...search, selected: items });
          if (request === sequence) await load(linked, page, query, verb + 'ed ' + changed + '. ');
        } catch (error) {
          if (request === sequence) status.textContent = error instanceof Error ? error.message : 'Could not save links.';
        }
      });
      apply.disabled = true;
      status.textContent = notice + (linked ? 'Manually linked games' : 'Unlinked slots for “' + query + '”') +
        ' · Page ' + (page + 1) + (rows.length ? '' : ' · No games on this page.');
      for (const row of rows) {
        const check = el('input', { attrs: { type: 'checkbox' } });
        check.onchange = () => {
          if (check.checked) selected.add(row);
          else selected.delete(row);
          apply.disabled = !selected.size;
          apply.textContent = verb + ' selected (' + selected.size + ')';
        };
        results.append(el('label', {}, check, el('div', {},
          el('strong', { text: row.name + (row.spectator ? ' · Spectator' : ' · Player') }),
          ' · Slot ' + row.slot + ' · ' + row.map + ' · ' + shortModeName(row.mode) + ' · ' + formatDurationShort(row.seconds),
          el('div', { className: 'field-hint', text: new Date(row.started).toLocaleString() +
            ' · ' + row.match + (row.imported ? ' · Archived roster only, attendance unconfirmed' : ' · Joined') }))));
      }
      results.append(el('div', { className: 'account-search' },
        page > 0 && button('Previous', () => void load(linked, page - 1, query)),
        !!rows.length && apply, more && button('Next', () => void load(linked, page + 1, query))));
    } catch (error) {
      if (request === sequence) status.textContent = error instanceof Error ? error.message : 'Could not load games.';
    }
  }
  name.oninput = () => {
    sequence++;
    results.replaceChildren();
    status.textContent = '';
  };
  name.onkeydown = event => { if (event.key === 'Enter') void load(false); };
  panel.append(el('summary', { text: 'Review match history' }),
    el('p', { className: 'field-hint', text: 'Names can repeat. Verify each player and game independently before linking. Other players keep their own slots. Selections apply to this page only.' }),
    el('div', { className: 'account-search' }, name,
      button('Find past games', () => void load(false)),
      button('Review manual links', () => void load(true))), status, results);
  return panel;
}
