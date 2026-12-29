import { el } from '../dom.js';
import { factionOf, matches, number, roster, stats, statNote, suggestions } from './catalog.js';
import { box, button, icon } from './controls.js';
import { picture } from './pictures.js';
import type { AtlasUnit } from './types.js';

export function comparison(visit: (unit: AtlasUnit) => void) {
  const dialog = el('dialog', {
    className: 'fg-dialog',
    attrs: { 'aria-label': 'Compare units and buildings' },
  });
  const selected = new Set<AtlasUnit>();
  let pending: AtlasUnit | undefined;
  const search = el('input', {
    attrs: {
      type: 'search',
      placeholder: 'Find a unit or building in any faction',
      'aria-label': 'Find a comparison',
    },
  });
  const choices = box('fg-options');
  const picker = box('fg-picker', box('fg-search', icon('search'), search), choices);
  const body = box('fg-table');
  const hint = el('p', { attrs: { role: 'status' } });
  dialog.append(
    box(
      'fg-bar',
      el('h2', { text: 'Compare' }),
      button('Close comparison', () => dialog.close(), icon('close')),
    ),
    hint,
    picker,
    body,
    el('p', { text: statNote + ' A dash means the value is unavailable or does not apply.' }),
  );
  function suggest() {
    const first = selected.values().next().value;
    const options =
      first && !search.value.trim()
        ? suggestions(first, selected)
        : roster.filter((u) => !selected.has(u) && matches(u, search.value));
    choices.replaceChildren(
      ...options.map((u) =>
        button(
          'Add ' + u.name,
          () => {
            selected.add(u);
            search.value = '';
            render();
          },
          picture(u),
          box(
            'fg-copy',
            el('strong', { text: u.name }),
            el('small', { text: factionOf(u).label + ' · ' + u.kind }),
          ),
        ),
      ),
    );
    if (!options.length) choices.textContent = 'No matches. Try a shorter name.';
    choices.scrollTop = 0;
    choices.scrollLeft = 0;
  }
  search.oninput = suggest;
  function render() {
    const units = [...selected];
    const full = units.length >= 4;
    hint.textContent = pending
      ? 'Remove an entry to add ' + pending.name + '.'
      : full
        ? 'Remove an entry to choose another.'
        : 'Choose up to four entries across factions.';
    picker.hidden = full;
    if (!full) suggest();
    else choices.replaceChildren();
    const table = el('table');
    const heading = el('tr', {}, el('th', { text: 'Base stats' }));
    for (const u of units) {
      heading.append(
        el(
          'th',
          { attrs: { scope: 'col' } },
          button(
            'Inspect ' + u.name,
            () => {
              dialog.close();
              visit(u);
            },
            picture(u),
            el('strong', { text: u.name }),
            el('small', { text: factionOf(u).label }),
          ),
          button(
            'Remove ' + u.name,
            () => {
              selected.delete(u);
              if (pending) {
                selected.add(pending);
                pending = undefined;
              }
              render();
            },
            icon('close'),
          ),
        ),
      );
    }
    table.append(el('thead', {}, heading));
    const rows = el('tbody');
    for (const [key, label] of [['tier', 'Tier'] as const, ...stats]) {
      const values = units.flatMap((u) => u[key] ?? []);
      if (!values.length) continue;
      const max = Math.max(...values);
      const row = el('tr', {}, el('th', { text: label, attrs: { scope: 'row' } }));
      for (const u of units) {
        const value = u[key];
        const cell = el('td', { text: value === undefined ? '—' : number.format(value) });
        if (value !== undefined && max > 0 && key !== 'tier') {
          const bar = el('i');
          bar.style.width = (value / max) * 100 + '%';
          bar.style.backgroundColor = factionOf(u).color;
          cell.append(bar);
        }
        row.append(cell);
      }
      rows.append(row);
    }
    table.append(rows);
    body.replaceChildren(...(units.length ? [table] : []));
    if (dialog.open) (full ? heading.querySelector('button') : search)?.focus({ preventScroll: true });
  }
  function open(unit: AtlasUnit) {
    pending = !selected.has(unit) && selected.size >= 4 ? unit : undefined;
    if (!pending) selected.add(unit);
    search.value = '';
    render();
    dialog.showModal();
    if (!pending && selected.size < 4) search.focus();
  }
  return { dialog, open };
}
