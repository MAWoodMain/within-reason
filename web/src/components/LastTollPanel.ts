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
    story: 'Mara Venn’s forty workers came to restart the armor mill. An empty suit walks toward the freight lift on its own. Cortex shells the yard and brings it down.',
    order: 'Build a Tithe, a Solar Shrine and a Chapel. Repair the suit, power both yards and hold the lift to find out where it’s going.',
  },
  {
    story: 'A freshly punched ticket turns up on the closed tram line to Mercy Basin. The town was supposed to be empty. Check the passenger records at the Fare House.',
    order: 'Build the Arsenal vehicle factory with your High Cantor or Tinker. Repair Turnspit, build a Scribe at either bridge and escort the train to the Fare House.',
  },
  {
    story: 'The Fare House recorded 8,000 tickets this morning. If anyone is still in Mercy Basin, they need the power Mara diverted from the pumps to the mill.',
    order: 'Build a Solar Shrine at each transformer and a Vault by the switch. Connect both cables, reverse the feed and defend the pump starter.',
  },
  {
    story: 'Coastal guns block the route to Mercy. An island tower called the Needle Eye tells the gunners where to aim.',
    order: 'Build a Dock in the west and disable the Needle Eye. Cross the strait, build a Harbor in the eastern bay and destroy both guns.',
  },
  {
    story: 'Senn needs a crew to take over the pumps. The radio cuts out, but Sister Nel can hear voices through the pipes between hammer blows.',
    order: 'Build a Forge and destroy both jammers. Build a Vigil on either ridge, stop both hammer lines and guard the recording rig at the Listening Well.',
  },
  {
    story: 'Two classes at Windlass School face a night shift on the pumps. Mara wants the children out. Kite can fly one class to safety at a time.',
    order: 'Build a Spire and destroy either flak platform. Repair the school, build a Belfry there and escort Kite on both trips.',
  },
  {
    story: 'Thirty-nine workers have signed up to take the night shift. The form has no clock-off time. Mara needs the original orders from the Carbon Vault.',
    order: 'Build a Deep Tithe and a Votive Reactor. Destroy both guns, repair and secure the vault, then escort the Clerk north to transmit the orders.',
  },
  {
    story: 'The Assessor’s dredger is cutting through the levee that protects Mercy. You can trap its tracks in molten iron.',
    order: 'Build a Basilica and a Scribe. Secure a spillway, lure the dredger in and pour. Destroy both winches, then fire on the hull.',
  },
  {
    story: 'Water is pouring through the levee. Take over the pumps so Senn’s crew can catch the last shuttle at the school gate.',
    order: 'Build a Scribe and a Watchtower or Belfry at each pump. Escort the Night Car west and east, hold the north pump and bring the last crew home.',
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
      else if (unavailable) label = `${label} (Locked for this group)`;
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
