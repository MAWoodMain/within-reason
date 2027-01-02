import { GLASSWAKE_DEFAULT_MOD_OPTIONS, GLASSWAKE_DIFFICULTIES, GLASSWAKE_WAVES } from '@within-reason/shared';

import { units } from '../../../mutators/glasswake/language/en/zzz_gw_units.json';
import bell from '../../../mutators/glasswake/unitpics/zzz_gw_bell.png';
import bulwark from '../../../mutators/glasswake/unitpics/zzz_gw_bulwark.png';
import crown from '../../../mutators/glasswake/unitpics/zzz_gw_crown.png';
import kite from '../../../mutators/glasswake/unitpics/zzz_gw_kite.png';
import skip from '../../../mutators/glasswake/unitpics/zzz_gw_skip.png';
import { el } from '../dom.js';
import '../glasswake-panel.css';

const threats = [
  ['zzz_gw_skip', skip],
  ['zzz_gw_bulwark', bulwark],
  ['zzz_gw_bell', bell],
  ['zzz_gw_kite', kite],
  ['zzz_gw_crown', crown],
] as const;

export function glasswakeBriefing(): HTMLElement {
  const step = (title: string, text: string) =>
    el('div', {}, el('h3', { className: 'block-title', text: title }), el('p', { text }));

  return el('div', { className: 'gw-mission' },
    step('Deploy together',
      'Choose a land map with an open center. Pick a start inside the marked zone in game. You have three minutes to build.'),
    step('Watch the forecast',
      'Waves arrive every 90 seconds. Check the incoming creatures and move defenses to the marked approach.'),
    step('Vote between waves',
      'Supplies give each defender 300 metal and 3,000 energy. Repair restores 35% of max health to completed units and buildings. Ties give supplies.'),
    step('Kill the Crown',
      'Destroy the final wave’s leader while at least one allied commander survives.'),
  );
}

export function glasswakeSettings(
  options: Record<string, string>,
  locked: boolean,
  onChange: (key: string, value: string) => void,
): HTMLElement {
  function setting(key: keyof typeof GLASSWAKE_DEFAULT_MOD_OPTIONS, label: string, choices: readonly string[]) {
    const select = el('select', {
      className: 'input input-sm',
      attrs: { id: key, ...(locked ? { disabled: '' } : {}) },
    });
    for (const value of choices) {
      const option = el('option', {
        attrs: { value },
        text: value[0].toUpperCase() + value.slice(1),
      });
      select.append(option);
    }
    select.value = options[key] ?? GLASSWAKE_DEFAULT_MOD_OPTIONS[key];
    if (!locked) select.addEventListener('change', () => onChange(key, select.value));
    return el('label', { className: 'startpos-field', attrs: { for: key } },
      el('span', { className: 'field-label-inline', text: label }), select);
  }

  return el('section', {
    className: 'panel modoptions-panel gw-settings-panel',
    attrs: { 'aria-labelledby': 'modoptions-heading' },
  },
    el('div', { className: 'gw-settings-header' },
      el('h2', { className: 'panel-title', text: 'Glasswake', attrs: { id: 'modoptions-heading' } }),
      locked && el('span', { className: 'meta-chip', text: 'Read only' }),
      setting('gw_difficulty', 'Difficulty', GLASSWAKE_DIFFICULTIES),
      setting('gw_waves', 'Waves', GLASSWAKE_WAVES),
    ),
    el('h3', { className: 'block-title', text: 'Swarm field guide' }),
    el('ul', { className: 'gw-threats' },
      ...threats.map(([key, src]) => el('li', {},
        el('img', { attrs: { src, alt: '', width: '64', height: '64' } }),
        el('div', {},
          el('strong', { text: units.names[key] }),
          el('p', { text: units.descriptions[key] }),
        ),
      )),
    ),
  );
}
