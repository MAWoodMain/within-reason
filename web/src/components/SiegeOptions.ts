import {
  normalizeSiegeOptions,
  SIEGE_LIMITS,
  SIEGE_PRESETS,
  SIEGE_WAVES,
} from '@within-reason/shared';
import { el } from '../dom.js';
import '../siege.css';

type Options = Record<string, string>;

function presetFor(options: Options) {
  return SIEGE_PRESETS.find(preset => preset.id === options.siege_preset)!;
}

function summary(options: Options): string {
  const queens = options.siege_queens;
  const restriction = options.siege_conversion_only === '1' ? ' · No extractors' : '';
  return `${queens} ${queens === '1' ? 'queen' : 'queens'} · ${options.siege_grace} min grace${restriction}`;
}

function action(className: string, text: string, run: () => void) {
  const button = el('button', {
    className: `btn btn-secondary btn-sm ${className}`,
    text,
    attrs: { type: 'button' },
  });
  button.addEventListener('click', run);
  return button;
}

function section(title: string, detail: HTMLElement, ...content: HTMLElement[]) {
  return el('details', { className: 'siege-section' },
    el('summary', {}, el('span', { text: title }), detail),
    ...content,
  );
}

function savedSetups(current: () => Options, apply: (options: Options) => void) {
  const select = el('select', {
    className: 'input siege-slot',
    attrs: { 'aria-label': 'Saved Hell Raptors setup' },
  });
  const feedback = el('span', { className: 'siege-note', attrs: { role: 'status' } });
  const key = (slot: string) => `within_reason_siege_v1_${slot}`;
  function read(slot: string): Options | null {
    try {
      const raw = JSON.parse(window.localStorage.getItem(key(slot)) ?? 'null');
      if (!raw || typeof raw.siege_preset !== 'string' ||
          !Object.values(raw).every(value => typeof value === 'string')) return null;
      return normalizeSiegeOptions(raw);
    } catch {
      return null;
    }
  }

  const load = action('siege-load', 'Load', () => {
    const options = read(select.value);
    if (options) apply(options);
    feedback.textContent = options ? 'Setup loaded.' : 'Slot unavailable.';
  });
  const save = action('siege-save', 'Save', () => {
    try {
      window.localStorage.setItem(key(select.value), JSON.stringify(current()));
      refresh(select.value);
      feedback.textContent = `Saved to slot ${select.value} on this device.`;
    } catch {
      feedback.textContent = 'Could not save. Check your browser storage settings.';
    }
  });
  function refresh(selected: string) {
    select.replaceChildren(...['1', '2', '3'].map(slot => {
      const options = read(slot);
      const text = options ? `${presetFor(options).name} · ${summary(options)}` : 'Empty';
      if (selected === slot) {
        save.textContent = options ? 'Overwrite' : 'Save';
        if (options) load.removeAttribute('disabled');
        else load.setAttribute('disabled', '');
      }
      return el('option', { text: `${slot} · ${text}`, attrs: { value: slot } });
    }));
    select.value = selected;
  }
  select.addEventListener('change', () => {
    refresh(select.value);
    feedback.textContent = '';
  });
  refresh('1');
  return section('Saved setups', el('small', { text: 'This device' }),
    el('div', { className: 'siege-storage' }, select, load, save), feedback,
  );
}

export function renderSiegeOptions(
  options: Options,
  onChange: ((options: Options) => void) | null,
): HTMLElement {
  let values = normalizeSiegeOptions(options);
  const panel = el('div', { className: 'siege-options' });
  // Keep focused controls and expanded sections intact as the settings change.
  const bindings: Array<() => void> = [];
  function apply(next: Options) {
    if (!onChange) return;
    values = normalizeSiegeOptions(next);
    refresh();
    onChange({ ...values });
  }
  function set(key: string, value: string) {
    apply({ ...values, [key]: value });
  }

  const title = el('h3', { className: 'siege-title' });
  const reset = action('siege-reset', 'Reset preset', () => apply(presetFor(values).options));
  const description = el('div', { className: 'siege-note', attrs: { role: 'status' } });
  panel.append(el('div', { className: 'siege-heading' },
    title,
    onChange ? reset : el('span', { className: 'meta-chip', text: 'Read only' }),
  ));
  const choices = el('div', { className: 'siege-presets', attrs: { role: 'group', 'aria-label': 'Difficulty' } });
  for (const preset of SIEGE_PRESETS) {
    const button = el('button', {
      className: 'siege-preset',
      attrs: {
        type: 'button',
        'data-siege-preset': preset.id,
        title: preset.description,
        ...(onChange ? {} : { disabled: '' }),
      },
    }, el('strong', { text: preset.name }), el('small', { text: `${preset.options.siege_queens} queens` }));
    if (onChange) {
      button.addEventListener('click', () => {
        if (values.siege_preset !== preset.id) apply(preset.options);
      });
    }
    bindings.push(() => button.setAttribute('aria-pressed', String(values.siege_preset === preset.id)));
    choices.append(button);
  }
  panel.append(choices);
  panel.append(description, el('div', {
    className: 'siege-note',
    text: 'Advanced constructors unlock T3 and T4 economy buildings on every preset.',
  }));

  function bind(input: HTMLInputElement | HTMLSelectElement, update: () => void, sync: () => void) {
    if (onChange) input.addEventListener('change', update);
    else input.setAttribute('disabled', '');
    bindings.push(sync);
  }
  function number(key: keyof typeof SIEGE_LIMITS, label: string, unit = '×') {
    const { min, max, step } = SIEGE_LIMITS[key];
    const input = el('input', { className: 'input', attrs: {
      type: 'number', min: String(min), max: String(max), step: String(step),
      'data-siege-option': key, title: `${min} – ${max}`,
    } });
    bind(input, () => set(key, input.value || values[key]), () => { input.value = values[key]; });
    return el('label', { className: 'siege-number' },
      el('span', { text: label }), input, el('small', { text: unit }));
  }
  function toggle(key: string, label: string, hint: string) {
    const input = el('input', { attrs: { type: 'checkbox', 'data-siege-option': key } });
    bind(input, () => set(key, input.checked ? '1' : '0'), () => { input.checked = values[key] === '1'; });
    return el('label', { className: 'siege-toggle' }, input,
      el('span', {}, el('strong', { text: label }), el('small', { text: hint })));
  }
  const economyHelpId = 'siege-economy-help';
  const economy = el('select', {
    className: 'input', attrs: { 'data-siege-option': 'siege_economy', 'aria-describedby': economyHelpId },
  }, el('option', { text: 'Classic', attrs: { value: 'classic' } }),
  el('option', { text: 'Evolving', attrs: { value: 'evolving' } }));
  bind(economy, () => set('siege_economy', economy.value), () => { economy.value = values.siege_economy; });

  const tuningInfo = el('small');
  panel.append(section('Match settings', tuningInfo,
    el('h3', { className: 'siege-title', text: 'Raptors' }),
    el('div', { className: 'siege-grid' },
      number('siege_queens', 'Queens', ''),
      number('siege_queen_hp', 'Queen health'),
      number('siege_hp', 'Raptor health'),
      number('siege_spawn', 'Wave size'),
    ),
    el('div', { className: 'siege-note', text: 'Large waves and high queen counts can slow the game for everyone.' }),
    el('h3', { className: 'siege-title', text: 'Allied team' }),
    el('div', { className: 'siege-grid' },
      number('siege_grace', 'Grace period', 'min'),
      number('siege_income', 'Income'),
      number('siege_build', 'Build speed'),
      number('siege_range', 'Build range'),
    ),
    el('div', { className: 'siege-economy' },
      el('label', {}, 'Economy', economy),
      el('small', { attrs: { id: economyHelpId }, text: 'Evolving adds 5% income per minute, up to +100%.' }),
    ),
    toggle('siege_conversion_only', 'Conversion only', 'Disable all metal extractors. Build energy converters to turn surplus power into metal.'),
    el('div', { className: 'siege-grid' },
      toggle('siege_support', 'Support powers', 'Every 100 seconds, repair your forces or request supplies.'),
      toggle('siege_nukes', 'Nuclear weapons', 'Allow nukes, anti-nukes and Raptor meteor turrets.'),
    ),
  ));

  const waveInfo = el('small');
  const timeline = el('ol', { className: 'siege-waves' });
  for (const wave of SIEGE_WAVES) {
    const input = el('input', { attrs: { type: 'checkbox', 'data-siege-wave': wave.id } });
    bind(input, () => {
      const selected = new Set(values.siege_waves.split(','));
      if (input.checked) selected.add(wave.id);
      else selected.delete(wave.id);
      set('siege_waves', SIEGE_WAVES.filter(w => selected.has(w.id)).map(w => w.id).join(',') || 'none');
    }, () => { input.checked = values.siege_waves.split(',').includes(wave.id); });
    timeline.append(el('li', {}, el('label', { className: 'siege-wave' },
      el('span', { className: 'siege-anger', text: `${wave.anger}%` }),
      el('span', {}, el('strong', { text: wave.name }), el('small', { text: wave.description })),
      input,
    )));
  }
  panel.append(section('Bonus waves', waveInfo,
    el('div', { className: 'siege-note', text: 'The first bonus wave arrives 45 seconds after grace ends or a wave unlocks. Available waves rotate every 90 seconds as queen anger rises. Regular attacks continue.' }),
    timeline,
  ));
  if (onChange) panel.append(savedSetups(() => values, apply));

  function refresh() {
    const preset = presetFor(values);
    const modified = Object.keys(values).some(key => values[key] !== preset.options[key]);
    title.textContent = (onChange ? 'Difficulty' : preset.name) + (modified ? ' · Custom' : '');
    if (modified) reset.removeAttribute('disabled');
    else reset.setAttribute('disabled', '');
    description.textContent = modified ? `Based on ${preset.name} with custom settings.` : preset.description;
    tuningInfo.textContent = summary(values);
    const count = values.siege_waves === 'none' ? 0 : values.siege_waves.split(',').length;
    waveInfo.textContent = `${count} of ${SIEGE_WAVES.length} enabled`;
    bindings.forEach(sync => sync());
  }
  refresh();
  return panel;
}
