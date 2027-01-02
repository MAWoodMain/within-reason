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
  const findButton = button('Find past games', () => {
    if (!name.value.trim()) return;
    void load(false);
  });
  findButton.disabled = !name.value.trim();

  let sequence = 0;
  async function load(linked: boolean, page = 0, query = name.value.trim(), notice = '') {
    if (!linked && !query) return;
    const request = ++sequence;
    const search = { name: query, linked, page };
    results.replaceChildren();
    status.textContent = 'Loading games…';
    try {
      const { rows, more } = await accountRequest<{ rows: HistoryReviewRow[]; more: boolean }>(path, search);
      if (request !== sequence) return;
      const selected = new Set<HistoryReviewRow>();
      const checkboxes: HTMLInputElement[] = [];
      const verb = linked ? 'Unlink' : 'Link';
      const confirmBox = el('div', {
        className: 'history-review-confirm',
        attrs: { role: 'region', 'aria-label': `Confirm ${verb.toLowerCase()}` },
      });
      confirmBox.hidden = true;

      const syncControls = () => {
        apply.disabled = !selected.size;
        apply.textContent = selected.size ? `${verb} selected (${selected.size})` : `${verb} selected`;
        selectAll.textContent = selected.size === rows.length && rows.length > 0 ? 'Clear selection' : 'Select all on page';
        confirmBox.hidden = true;
        confirmBox.replaceChildren();
      };

      const selectAll = button('Select all on page', () => {
        const selectEverything = selected.size < rows.length;
        selected.clear();
        checkboxes.forEach((box, idx) => {
          box.checked = selectEverything;
          if (selectEverything) selected.add(rows[idx]);
        });
        syncControls();
      });

      const runApply = async () => {
        apply.disabled = true;
        confirmBox.hidden = true;
        const items = [...selected].map(({ match, participant }) => ({ match, participant }));
        results.replaceChildren();
        status.textContent = 'Saving…';
        try {
          const { changed } = await accountRequest<{ changed: number }>(path, { ...search, selected: items });
          if (request === sequence) await load(linked, page, query, verb + 'ed ' + changed + '. ');
        } catch (error) {
          if (request === sequence) status.textContent = error instanceof Error ? error.message : 'Could not save links.';
        }
      };

      const apply = button(verb + ' selected', () => {
        if (!selected.size) return;
        const promptText =
          verb + ' ' + selected.size + ' selected player ' + (selected.size === 1 ? 'slot ' : 'slots ') +
          (linked ? 'from ' : 'to ') + user.name + ' (' + user.email + ')? ' +
          (linked
            ? 'This removes the reviewed links only.'
            : 'This grants access to the selected match summaries. Verify each slot first.');
        const confirmBtn = button('Confirm ' + verb.toLowerCase(), () => void runApply());
        const cancelBtn = button('Cancel', () => {
          confirmBox.hidden = true;
          confirmBox.replaceChildren();
          apply.focus?.();
        });
        confirmBox.replaceChildren(
          el('p', { text: promptText }),
          el('div', { className: 'account-search' }, confirmBtn, cancelBtn),
        );
        confirmBox.hidden = false;
        confirmBtn.focus?.();
      });
      apply.disabled = true;
      status.textContent = notice + (linked ? 'Manually linked games' : 'Unlinked slots for “' + query + '”') +
        ' · Page ' + (page + 1) + (rows.length ? '' : ' · No games on this page.');
      for (const row of rows) {
        const check = el('input', { attrs: { type: 'checkbox' } });
        checkboxes.push(check);
        check.onchange = () => {
          if (check.checked) selected.add(row);
          else selected.delete(row);
          syncControls();
        };
        results.append(el('label', {}, check, el('div', {},
          el('strong', { text: row.name + (row.spectator ? ' · Spectator' : ' · Player') }),
          ' · Slot ' + row.slot + ' · ' + row.map + ' · ' + shortModeName(row.mode) + ' · ' + formatDurationShort(row.seconds),
          el('div', { className: 'field-hint', text: new Date(row.started).toLocaleString() +
            ' · ' + row.match + (row.imported ? ' · Archived roster only, attendance unconfirmed' : ' · Joined') }))));
      }
      results.append(
        el('div', { className: 'account-search' },
          page > 0 && button('Previous', () => void load(linked, page - 1, query)),
          rows.length > 0 && selectAll,
          rows.length > 0 && apply,
          more && button('Next', () => void load(linked, page + 1, query))),
        confirmBox,
      );
    } catch (error) {
      if (request === sequence) status.textContent = error instanceof Error ? error.message : 'Could not load games.';
    }
  }
  name.oninput = () => {
    findButton.disabled = !name.value.trim();
  };
  name.onkeydown = event => {
    if (event.key === 'Enter' && name.value.trim()) void load(false);
  };
  panel.append(el('summary', { text: 'Review match history' }),
    el('p', { className: 'field-hint', text: 'Names can repeat. Verify each player and game independently before linking. Other players keep their own slots. Selections apply to this page only.' }),
    el('div', { className: 'account-search' }, name,
      findButton,
      button('Review manual links', () => void load(true))), status, results);
  return panel;
}
