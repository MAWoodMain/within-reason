import {
  estimateScavTiming,
  getScavPreset,
  SCAV_DEFAULT_MOD_OPTIONS,
  SCAV_OPTIONS,
} from '@within-reason/shared';

import { el } from '../dom.js';
import '../scav-briefing.css';

export function formatScavDuration(seconds: number): string {
  const whole = Math.round(seconds);
  const min = Math.floor(whole / 60);
  const sec = whole % 60;
  if (!min) return `${sec}s`;
  return sec ? `${min}m ${sec}s` : `${min} min`;
}

export function scavBriefing(options: Record<string, string>, locked: boolean): HTMLElement {
  const settings = { ...SCAV_DEFAULT_MOD_OPTIONS, ...options };
  const preset = getScavPreset(settings);
  const difficulty = SCAV_OPTIONS.find(option => option.key === 'scav_difficulty');
  const difficultyName = difficulty?.type === 'list'
    ? difficulty.items.find(item => item.key === settings.scav_difficulty)?.name
    : undefined;
  const { graceSeconds, bossSeconds } = estimateScavTiming(settings);
  const bosses = Number(settings.scav_boss_count);
  const bossLabel = bosses === 1 ? '1 boss' : `${bosses} bosses`;
  const endless = settings.scav_endless === '1';
  const settingsButton = el('button', {
    className: 'btn btn-secondary btn-sm',
    text: locked ? 'View settings' : 'Edit settings',
    attrs: { type: 'button' },
  });
  settingsButton.addEventListener('click', () => {
    const heading = document.getElementById('modoptions-heading');
    if (!heading) return;
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
    heading.scrollIntoView({ block: 'start' });
  });
  const stat = (label: string, value: string) => el('div', {},
    el('dt', { text: label }),
    el('dd', { text: value }),
  );

  return el('section', {
    className: 'scav-briefing',
    attrs: { 'aria-labelledby': 'scav-title' },
  },
    el('div', { className: 'scav-briefing-content' },
      el('p', { className: 'scav-briefing-kicker', text: 'Solo & co-op survival' }),
      el('h2', { attrs: { id: 'scav-title' }, text: 'Scavenger Siege' }),
      el('p', {
        className: 'scav-briefing-goal',
        text: endless
          ? 'Survive the waves. Each boss victory starts a harder invasion.'
          : `Hold back the waves and destroy ${bosses === 1 ? 'the boss' : 'all ' + bosses + ' bosses'} to win.`,
      }),
      el('div', { className: 'scav-briefing-row' },
        el('dl', {},
          stat('Preset', preset?.name ?? 'Custom'),
          stat('Difficulty', difficultyName ?? settings.scav_difficulty),
          stat('Build time', formatScavDuration(graceSeconds)),
          stat(bossLabel, `~${formatScavDuration(bossSeconds)}`),
        ),
        settingsButton,
      ),
    ),
  );
}
