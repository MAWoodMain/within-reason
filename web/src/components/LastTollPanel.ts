import {
  LAST_TOLL_CAMPAIGN,
  LAST_TOLL_MAPS,
  LAST_TOLL_MISSIONS,
  LAST_TOLL_TITLES,
} from '@within-reason/shared';
import { missionLimit } from '../campaign.js';
import { el } from '../dom.js';
import '../last-toll.css';

const previews = import.meta.glob('../../../maps/last-toll/lt_*.webp', {
  eager: true, import: 'default', query: '?url',
}) as Record<string, string>;

const acts = [
  'Act I · The names on the night sheet',
  'Act II · Who takes nights?',
  'Act III · The relief',
];

const orders = [
  {
    story: 'Forty workers report for duty. A forty-first suit answers the bell and walks out of the bay.',
    order: 'Build a Chapel, repair the empty suit and light a path to the freight lift.',
  },
  {
    story: 'An old tram ticket points the crew toward a closed depot across the gorge.',
    order: 'Raise an Arsenal and choose a bridge. Escort Turnspit past the Cortex guns.',
  },
  {
    story: 'The mill is drawing power that used to keep a town dry. Mara wants the current back.',
    order: 'Replace the lost power with Solar Shrines and bring both transformers online.',
  },
  {
    story: 'A rangefinder on the island guides every shell that falls on the beach.',
    order: 'Build a Dock, cross the strait and establish a Harbor behind the coastal batteries.',
  },
  {
    story: 'Sister Nel can hear someone tapping on a pipe between hammer strokes.',
    order: 'Break the ridge jammers and guard the Listening Well through twenty seconds of silence.',
  },
  {
    story: 'Two classrooms are stranded on a cliff. The pilot can only bring back one at a time.',
    order: 'Build a Spire and clear a flight path. Keep the school landing pad safe for Kite.',
  },
  {
    story: 'Mara needs an old handover form. The payroll archive lies beyond two gun terraces.',
    order: 'Expand the eastern works, breach the vault and get the Clerk to the rail exit.',
  },
  {
    story: 'The Assessor has reached the levee. The mill still has one ladle of molten iron.',
    order: 'Build a Basilica and draw the dredger into a spill channel before the last pour.',
  },
  {
    story: 'Three pump houses are waiting for relief. The last tram connects to the orbital shuttle.',
    order: 'Repair and defend each yard. Bring the outgoing watch home on the Night Car.',
  },
];

function missionIndex(id: string): number {
  return Math.max(0, LAST_TOLL_MISSIONS.findIndex(value => value === id));
}

function progress(completed?: number, partyLimit?: number): HTMLElement | null {
  if (completed === undefined) return null;
  const total = LAST_TOLL_MISSIONS.length;
  const limit = missionLimit(LAST_TOLL_CAMPAIGN, completed, partyLimit);
  if (limit <= 0) return el('div', { className: 'lt-progress', text: 'Campaign progress unavailable. Try again shortly.' });
  const next = completed === total ? 'Campaign complete. Replay any mission.'
    : completed === total - 1 ? 'The final mission is unlocked.'
    : 'Win mission ' + (completed + 1) + ' to unlock mission ' + (completed + 2) + '.';
  const guidance = limit < missionLimit(LAST_TOLL_CAMPAIGN, completed)
    ? 'This group can play through mission ' + limit + '. Every commander and the host must unlock the next mission.'
    : next;
  return el('div', { className: 'lt-progress', attrs: { role: 'status' } },
    el('strong', { text: 'Your progress · ' + completed + ' of ' + total + ' complete' }),
    el('span', { text: guidance }),
  );
}

function selector(
  id: string,
  locked: boolean,
  onSelect: (id: string) => void,
  completed?: number,
  partyLimit?: number,
): HTMLElement {
  const limit = missionLimit(LAST_TOLL_CAMPAIGN, completed, partyLimit);
  const personal = missionLimit(LAST_TOLL_CAMPAIGN, completed);
  const picker = el('select', {
    className: 'input',
    attrs: { id: 'lt_mission', name: 'lt_mission', ...(locked || limit <= 0 ? { disabled: '' } : {}) },
  });
  acts.forEach((label, act) => {
    const group = el('optgroup', { attrs: { label } });
    LAST_TOLL_MISSIONS.slice(3 * act, 3 * act + 3).forEach((value, offset) => {
      const chapter = 3 * act + offset + 1;
      const unavailable = chapter > limit;
      let label = LAST_TOLL_TITLES[chapter - 1] + (chapter <= (completed ?? 0) ? ' ✓' : '');
      if (chapter > personal) label = chapter === 1 ? 'Unavailable' : 'Locked · Win mission ' + (chapter - 1);
      else if (unavailable) label = 'Locked for this group';
      group.append(el('option', {
        text: value.padStart(2, '0') + ' · ' + label,
        attrs: { value, ...(unavailable ? { disabled: '' } : {}) },
      }));
    });
    picker.append(group);
  });
  let selected: string = LAST_TOLL_MISSIONS[missionIndex(id)];
  picker.value = selected;
  picker.addEventListener('change', () => {
    if (locked || !LAST_TOLL_MISSIONS.slice(0, limit).some(value => value === picker.value)) {
      picker.value = selected;
      return;
    }
    selected = picker.value;
    onSelect(selected);
  });
  return el('div', { className: 'lt-selector' },
    el('label', { text: 'Mission', attrs: { for: 'lt_mission' } }), picker);
}

export function lastTollBriefing(id: string): HTMLElement {
  const index = missionIndex(id);
  const map = LAST_TOLL_MAPS[index];
  const image = previews['../../../maps/last-toll/' + map.fileName.replace('_' + map.version + '.sd7', '.webp')];
  const location = map.name.replace(' ' + map.version, '');
  const details = ['Mission ' + (index + 1) + ' of ' + LAST_TOLL_MISSIONS.length];
  if (map.sizeBytes) details.push((map.sizeBytes / 1048576).toFixed(1) + ' MiB map download');
  return el('article', { className: 'lt-briefing' },
    image && el('figure', {},
      el('img', { attrs: { src: image, alt: location + ' terrain, north up' } }),
      el('figcaption', { text: location })),
    el('div', { className: 'lt-orders' },
      el('span', { className: 'lt-kicker', text: acts[Math.floor(index / 3)] }),
      el('h3', { text: LAST_TOLL_TITLES[index] }),
      el('p', { text: orders[index].story }),
      el('p', { className: 'lt-task', text: orders[index].order }),
      el('small', { text: details.join(' · ') }),
    ),
  );
}

export function lastTollSetup(id: string, onSelect: (id: string) => void, completed?: number): HTMLElement {
  const preview = el('div', { attrs: { 'aria-live': 'polite' } }, lastTollBriefing(id));
  return el('section', { className: 'lt-setup' },
    progress(completed),
    selector(id, false, selected => {
      preview.replaceChildren(lastTollBriefing(selected));
      onSelect(selected);
    }, completed),
    preview,
  );
}

export function lastTollSettings(
  id: string,
  locked: boolean,
  onSelect: (id: string) => void,
  lastMap?: string,
  completed?: number,
  partyLimit?: number,
): HTMLElement {
  const limit = missionLimit(LAST_TOLL_CAMPAIGN, completed, partyLimit);
  const selection = selector(id, locked, onSelect, completed, partyLimit);
  const index = missionIndex(id);
  const next = LAST_TOLL_MISSIONS[index + 1];
  if (!locked && next && index + 1 < limit && lastMap === LAST_TOLL_MAPS[index].name) {
    const advance = el('button', {
      className: 'btn btn-secondary btn-sm', text: 'Next mission →',
      attrs: { type: 'button', title: LAST_TOLL_TITLES[index + 1] },
    });
    advance.addEventListener('click', () => onSelect(next));
    selection.append(advance);
  }

  return el('section', {
    className: 'panel modoptions-panel lt-settings',
    attrs: { 'aria-labelledby': 'modoptions-heading' },
  },
    el('h2', { className: 'panel-title', text: 'The Forty-First Answer', attrs: { id: 'modoptions-heading' } }),
    progress(completed, partyLimit),
    selection,
    el('p', { text: 'Keep at least one High Cantor alive. Changing missions resets Ready status.' +
      (completed === undefined ? '' : ' Spectators can watch but earn no progress.') }),
  );
}
