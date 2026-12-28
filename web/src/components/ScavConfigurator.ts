import {
  estimateScavTiming,
  getScavPreset,
  SCAV_DEFAULT_MOD_OPTIONS,
  SCAV_OPTIONS,
  SCAV_PRESETS,
  SCAV_SECTIONS,
  SCAV_STRIKES,
  normalizeScavOptions,
  type ModOptionSchema,
} from '@within-reason/shared';

import { el } from '../dom.js';
import './scav-configurator.css';

type Rules = Record<string, string>;
type OnChange = (updates: Rules) => void;

export function renderScavPresets(values: Rules, locked: boolean, onChange: OnChange): HTMLElement {
  const active = getScavPreset(values);
  const group = el('div', {
    className: 'scav-presets',
    attrs: { role: 'group', 'aria-label': 'Scavenger Siege presets' },
  });
  const buttons = SCAV_PRESETS.map(preset => {
    const button = el('button', {
      className: 'scav-preset',
      attrs: {
        id: `scav-preset-${preset.id}`,
        type: 'button',
        'data-scav-preset': preset.id,
        'aria-pressed': String(active?.id === preset.id),
        ...(locked ? { disabled: '' } : {}),
      },
    },
    el('strong', { text: preset.name }),
    el('span', { text: preset.description }));
    button.addEventListener('click', () => {
      if (locked) return;
      for (const other of buttons) other.setAttribute('aria-pressed', String(other === button));
      onChange({ ...preset.modOptions });
    });
    return button;
  });
  group.append(...buttons);
  return group;
}

function clock(seconds: number): string {
  const whole = Math.round(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

function renderSummary(values: Rules): HTMLElement {
  const timing = estimateScavTiming(values);
  const strikes = SCAV_STRIKES.filter(s => values[s.key] === '1');
  const metrics = [
    ['Setup', getScavPreset(values)?.name ?? 'Custom'],
    ['Grace period', clock(timing.graceSeconds)],
    ['Special strikes', `${strikes.length} / ${SCAV_STRIKES.length}`],
    ['Boss ETA', `~${clock(timing.bossSeconds)}`],
    [values.scav_endless === '1' ? 'Bosses per round' : 'Bosses', values.scav_boss_count],
  ];
  return el('dl', { className: 'scav-summary', attrs: { 'aria-label': 'Siege forecast', 'aria-live': 'polite' } },
    ...metrics.map(([label, text]) => el('div', {},
      el('dt', { text: label }), el('dd', { text }))));
}

function checkbox(option: ModOptionSchema, value: string, locked: boolean, onChange: OnChange): HTMLInputElement {
  const input = el('input', {
    className: 'modopt-checkbox',
    attrs: {
      id: `scav-${option.key}`, type: 'checkbox', 'aria-label': option.name,
      'aria-describedby': `scav-desc-${option.key}`,
      ...(value === '1' ? { checked: '' } : {}),
      ...(locked ? { disabled: '' } : {}),
    },
  });
  input.addEventListener('change', () => {
    if (!locked) onChange({ [option.key]: input.checked ? '1' : '0' });
  });
  return input;
}

function description(option: ModOptionSchema): HTMLElement {
  return el('span', {
    className: 'modopt-desc', text: option.desc, attrs: { id: `scav-desc-${option.key}` },
  });
}

function renderStrikes(values: Rules, locked: boolean, onChange: OnChange): HTMLElement {
  const section = SCAV_SECTIONS.find(s => s.key === 'strikes')!;
  const actions = el('div', { className: 'scav-actions' });
  for (const [label, value] of [['All', '1'], ['None', '0']]) {
    const button = el('button', {
      className: `btn btn-secondary btn-xs scav-strikes-${label.toLowerCase()}`,
      text: label,
      attrs: {
        id: `scav-strikes-${label.toLowerCase()}`,
        type: 'button', 'aria-label': `${value === '1' ? 'Enable' : 'Disable'} all special strikes`,
        ...(locked ? { disabled: '' } : {}),
      },
    });
    button.addEventListener('click', () => {
      if (!locked) onChange(Object.fromEntries(SCAV_STRIKES.map(s => [s.key, value])));
    });
    actions.append(button);
  }

  const timeline = el('ol', { className: 'scav-timeline' });
  for (const strike of SCAV_STRIKES) {
    const option = SCAV_OPTIONS.find(o => o.key === strike.key)!;
    const toggle = checkbox(option, values[strike.key], locked, onChange);
    toggle.setAttribute('aria-label', `${strike.name} at ${strike.anger}% boss anger`);
    timeline.append(el('li', {}, el('label', { className: 'scav-strike' },
      el('span', { className: 'scav-strike-at', text: `${strike.anger}% anger` }),
      el('span', { className: 'scav-strike-title' }, toggle, el('strong', { text: strike.name })),
      description(option))));
  }

  const otherOptions = SCAV_OPTIONS.filter(o =>
    o.section === section.key && !SCAV_STRIKES.some(s => s.key === o.key));
  return el('section', { className: 'scav-strikes' },
    el('div', { className: 'scav-row' }, el('h3', { className: 'block-title', text: section.name }), actions),
    el('p', { className: 'modopt-desc', text: section.desc }),
    timeline,
    ...otherOptions.map(o => renderOption(o, values[o.key], locked, onChange)));
}

function renderOption(option: ModOptionSchema, value: string, locked: boolean, onChange: OnChange): HTMLElement {
  const id = `scav-${option.key}`;
  const label = el('label', { className: 'modopt-name', text: option.name, attrs: { for: id } });
  const title = el('div', { className: 'scav-row' }, label);
  const card = el('div', { className: 'scav-option' }, title);
  const attrs = {
    id,
    'aria-describedby': `scav-desc-${option.key}`,
    ...(locked ? { disabled: '' } : {}),
  };
  const hint = description(option);
  if (option.type === 'bool') {
    title.append(checkbox(option, value, locked, onChange));
  } else if (option.type === 'list') {
    const select = el('select', { className: 'input input-sm', attrs });
    for (const item of option.items ?? []) {
      const choice = el('option', { text: item.name, attrs: { value: item.key } });
      choice.selected = item.key === value;
      select.append(choice);
    }
    select.addEventListener('change', () => {
      if (!locked) onChange({ [option.key]: select.value });
    });
    const choiceDesc = option.items?.find(item => item.key === value)?.desc;
    if (option.key === 'scav_scavstart' && choiceDesc) hint.textContent = choiceDesc;
    card.append(select);
  } else if (option.type === 'number') {
    const limits = {
      min: String(option.min), max: String(option.max), step: String(option.step),
    };
    const range = el('input', {
      className: 'scav-slider',
      attrs: { ...attrs, ...limits, type: 'range', value },
    });
    if (option.key === 'startmetal' || option.key === 'startenergy') {
      const amount = el('input', {
        className: 'input input-sm modopt-number-input',
        attrs: {
          ...attrs, ...limits, type: 'number', value, required: '',
          id: `${id}-amount`, 'aria-label': `Exact ${option.name.toLowerCase()}`,
        },
      });
      range.addEventListener('input', () => { amount.value = range.value; });
      amount.addEventListener('change', () => {
        if (locked) return;
        if (!amount.reportValidity()) {
          amount.value = range.value;
          return;
        }
        range.value = amount.value;
        onChange({ [option.key]: range.value });
      });
      title.append(amount);
    } else {
      const suffix = option.key === 'scav_boss_count' ? '' : '×';
      const output = el('output', { attrs: { for: id } });
      const preview = () => {
        output.textContent = range.value + suffix;
        range.setAttribute('aria-valuetext', output.textContent);
      };
      preview();
      range.addEventListener('input', preview);
      title.append(output);
    }
    range.addEventListener('change', () => {
      if (!locked) onChange({ [option.key]: range.value });
    });
    card.append(range);
  }
  card.append(hint);
  return card;
}

// Share only the rules owned by this mode. Team assignments, maps and custom
// unit options belong to the receiving lobby and must never enter this patch.
export function parseScavRules(text: string): { name: string; modOptions: Rules } {
  const data = JSON.parse(text);
  if (typeof data?.name !== 'string' || !data.name.trim() || data.name.length > 48 ||
      data.modOptions?.scav_siege !== '1') {
    throw new Error('Choose a Scavenger Siege rules file.');
  }
  return { name: data.name.trim(), modOptions: normalizeScavOptions(data.modOptions) };
}

export class ScavConfigurator {
  private selected = 'waves';
  private rulesName = '';
  private sharing = false;

  render(options: Rules, locked: boolean, onChange: OnChange): HTMLElement {
    const values = Object.fromEntries(Object.entries(SCAV_DEFAULT_MOD_OPTIONS)
      .map(([key, def]) => [key, options[key] ?? def]));
    const panel = el('section', {
      className: 'panel modoptions-panel scav-settings-panel',
      attrs: { 'aria-labelledby': 'modoptions-heading' },
    },
    el('div', { className: 'scav-row' },
      el('h2', { className: 'panel-title', text: 'Scavenger Siege', attrs: { id: 'modoptions-heading' } }),
      locked && el('span', { className: 'meta-chip', text: 'Read only' })),
    renderScavPresets(values, locked, onChange),
    renderSummary(values),
    renderStrikes(values, locked, onChange));

    const nav = el('div', {
      className: 'modoptions-tabs',
      attrs: { role: 'group', 'aria-label': 'Siege settings' },
    });
    panel.append(nav);
    const sections = SCAV_SECTIONS.filter(s => s.key !== 'strikes').map(section => {
      const button = el('button', {
        className: 'modoptions-tab',
        text: section.name,
        attrs: { id: `scav-nav-${section.key}`, type: 'button', 'aria-controls': `scav-section-${section.key}` },
      });
      const body = el('section', { attrs: { id: `scav-section-${section.key}`, 'aria-label': section.name } },
        el('p', { className: 'modopt-desc', text: section.desc }),
        el('div', { className: 'scav-settings-grid' },
          ...SCAV_OPTIONS.filter(o => o.section === section.key)
            .map(o => renderOption(o, values[o.key], locked, onChange))));
      button.addEventListener('click', () => select(section.key));
      nav.append(button);
      panel.append(body);
      return { key: section.key, button, body };
    });
    const select = (key: string) => {
      this.selected = key;
      for (const section of sections) {
        const active = key === section.key;
        section.button.setAttribute('aria-pressed', String(active));
        section.button.classList.toggle('is-active', active);
        section.body.hidden = !active;
      }
    };
    select(this.selected);
    panel.append(this.shareRules(values, locked, onChange));
    return panel;
  }

  private shareRules(values: Rules, locked: boolean, onChange: OnChange): HTMLElement {
    const details = el('details', { className: 'scav-sharing' },
      el('summary', { text: 'Share Siege rules', attrs: { id: 'scav-share' } }),
      el('p', { className: 'modopt-desc', text: 'Save or load these rules as JSON. The map, teams, custom units and Tier Start stay as they are.' }));
    details.open = this.sharing;
    details.addEventListener('toggle', () => { this.sharing = details.open; });

    const fallbackName = getScavPreset(values)?.name ?? 'Custom Siege';
    const name = el('input', {
      className: 'input input-sm',
      attrs: {
        id: 'scav-rules-name', type: 'text', maxlength: '48', 'aria-label': 'Rules name',
        placeholder: fallbackName, value: this.rulesName,
      },
    });
    const save = el('a', { className: 'btn btn-secondary btn-sm', text: 'Save JSON', attrs: { id: 'scav-save' } });
    const refresh = () => {
      this.rulesName = name.value;
      const title = this.rulesName.trim() || fallbackName;
      save.download = `${title.replace(/[^a-z0-9_-]/gi, '_')}.json`;
      save.href = `data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify({ name: title, modOptions: values }, null, 2))}`;
    };
    refresh();
    name.addEventListener('input', refresh);
    const row = el('div', { className: 'scav-actions' }, name, save);
    details.append(row);
    if (!locked) {
      const load = el('button', {
        className: 'btn btn-secondary btn-sm', text: 'Load JSON', attrs: { id: 'scav-load', type: 'button' },
      });
      const file = el('input', { attrs: { type: 'file', hidden: '', accept: '.json,application/json' } });
      const error = el('span', { className: 'field-error', attrs: { role: 'alert' } });
      load.addEventListener('click', () => file.click());
      file.addEventListener('change', async () => {
        const chosen = file.files?.[0];
        if (!chosen) return;
        file.value = '';
        try {
          if (chosen.size > 64 * 1024) throw new Error('Rules files must be under 64 KB.');
          const parsed = parseScavRules(await chosen.text());
          if (!details.isConnected) return;
          this.rulesName = parsed.name;
          onChange(parsed.modOptions);
        } catch (err) {
          error.textContent = err instanceof Error ? err.message : 'Could not load Siege rules.';
        }
      });
      row.append(load, file);
      details.append(error);
    }
    return details;
  }
}
