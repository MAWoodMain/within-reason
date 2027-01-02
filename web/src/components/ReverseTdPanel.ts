import {
  RTD_DEFAULT_MOD_OPTIONS,
  RTD_DIFFICULTIES,
  RTD_LENGTHS,
  RTD_MAP_NAME,
  RTD_MAX_PLAYERS,
  RTD_STYLES,
} from '@within-reason/shared';

import { el } from '../dom.js';
import '../reverse-td.css';

export const rtdDefaults = RTD_DEFAULT_MOD_OPTIONS;

const fields = [
  ['rtd_style', 'Play style', RTD_STYLES],
  ['rtd_difficulty', 'Difficulty', RTD_DIFFICULTIES],
  ['rtd_length', 'Length', RTD_LENGTHS],
] as const;

function choiceLabel(value: string, style: string): string {
  switch (value) {
    case 'coop': return `Co-op · 1–${RTD_MAX_PLAYERS}`;
    case 'versus': return `Versus · 2–${RTD_MAX_PLAYERS}`;
    case '6':
    case '10': return value + (style === 'versus' ? ' cycles' : ' rounds');
    default: return value[0].toUpperCase() + value.slice(1);
  }
}

export function rtdObjective(options: Record<string, string>): string {
  if (options.rtd_style !== 'versus') {
    return 'Go solo or attack together. Destroy the core each round. A failed breach costs one of three lives.';
  }
  const ending = options.rtd_length === 'endless'
    ? 'Play until every fort holds for three straight cycles. Highest score wins.'
    : 'Highest score wins after the final cycle.';
  return 'Defend once per cycle against all rivals. Score a point for each defense or breach. ' + ending;
}

export function rtdBriefing(options: Record<string, string>): HTMLElement {
  return el('article', { className: 'rtd-briefing' },
    el('img', { attrs: { src: '/reverse-td.webp', alt: '' } }),
    el('div', {},
      el('span', { text: RTD_MAP_NAME }),
      el('h3', { text: 'You’re the wave' }),
      el('p', { text: rtdObjective(options), attrs: { 'aria-live': 'polite' }, className: 'rtd-objective' }),
      el('p', { text: 'Buy attackers, pick formations and time your strikes. Destroy towers for credits and upgrade your army between rounds.' }),
    ),
  );
}

export function rtdSettings(
  options: Record<string, string>,
  locked: boolean,
  onChange: (key: keyof typeof rtdDefaults, value: string) => void,
): HTMLElement {
  const settings = el('div', { className: 'rtd-settings' });
  if (locked) {
    settings.append(el('div', { className: 'rtd-locked-row' }, el('span', { className: 'meta-chip', text: 'Read only' })));
  }
  const lengthLabels = new Map<string, HTMLElement>();
  for (const [key, label, values] of fields) {
    const group = el('fieldset', {}, el('legend', { text: label }));
    for (const value of values) {
      const input = el('input', {
        attrs: {
          id: key + '-' + value, name: key, type: 'radio', value,
          ...(locked ? { disabled: '' } : {}),
        },
      });
      input.checked = (options[key] ?? rtdDefaults[key]) === value;
      if (!locked) input.addEventListener('change', () => {
        if (!input.checked) return;
        if (key === 'rtd_style') {
          for (const [length, span] of lengthLabels) span.textContent = choiceLabel(length, value);
        }
        onChange(key, value);
      });
      const span = el('span', { text: choiceLabel(value, options.rtd_style) });
      if (key === 'rtd_length') lengthLabels.set(value, span);
      group.append(el('label', {}, input, span));
    }
    settings.append(group);
  }
  return settings;
}
