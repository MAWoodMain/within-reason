import { el } from '../dom.js';
import '../arms-race.css';

const eras = [
  ['00:00', 'Infantry, scouts and basic vehicles'],
  ['05:00', 'Heavy armour and aircraft'],
  ['10:00', 'Advanced technology'],
  ['15:00', 'Experimental warfare'],
  ['20:00', 'Superweapons'],
  ['25:00', 'Unrestricted devastation'],
];

export function armsRaceBriefing(): HTMLElement {
  return el('section', {
    className: 'panel modoptions-panel arms-race-briefing',
    attrs: { 'aria-labelledby': 'modoptions-heading' },
  },
    el('h2', { className: 'panel-title', text: 'Arms Race', attrs: { id: 'modoptions-heading' } }),
    el('p', {
      text: 'Destroy all enemy commanders. For co-op, join the same team and add BARb bots to the opposing team.',
    }),
    el('ol', { attrs: { 'aria-label': 'Technology unlocks by match time' } },
      ...eras.map(([time, name]) => el('li', {},
        el('strong', { text: time }), el('span', { text: name }),
      )),
    ),
    el('p', {
      text: 'Everyone starts at Tier 1 and advances together. At each new era, choose one bonus to keep for the rest of the match.',
    }),
  );
}
