import {
  GLASSWAKE_DEFAULT_MOD_OPTIONS,
  GLASSWAKE_DIFFICULTIES,
  GLASSWAKE_MAX_PLAYERS,
  GLASSWAKE_WAVES,
} from '@within-reason/shared';
import { el } from '../../dom.js';
import { lobbyCover } from '../../components/LobbyCover.js';
import { gameModeNames } from '../../gameModes.js';
import '../../glasswake-create.css';

export class GlasswakeHost {
  private readonly glasswake = { ...GLASSWAKE_DEFAULT_MOD_OPTIONS };

  params() {
    return { gameMode: 'glasswake' as const, title: gameModeNames.glasswake, modOptions: { ...this.glasswake } };
  }

  append(form: HTMLFormElement): void {
    form.append(
      lobbyCover({
        art: 'glasswake',
        kicker: `Co-op survival  /  1–${GLASSWAKE_MAX_PLAYERS} players`,
        title: gameModeNames.glasswake,
        description: 'Keep at least one commander alive and kill the Crown in the final wave.',
      }),
      el('p', {
        className: 'gw-setup-hint',
        text: 'Build together on open land before the swarm arrives in three minutes. Vote for supplies or repairs between waves.',
      }),
    );

    const choices = (
      key: keyof typeof this.glasswake,
      legend: string,
      values: readonly string[],
    ) => {
      const field = el('fieldset', { className: 'gw-choices' },
        el('legend', { className: 'field-label', text: legend }),
      );
      for (const value of values) {
        const radio = el('input', {
          attrs: { type: 'radio', name: key, value },
        });
        radio.checked = this.glasswake[key] === value;
        radio.addEventListener('change', () => {
          if (radio.checked) this.glasswake[key] = value;
        });
        field.append(el('label', {}, radio, value[0].toUpperCase() + value.slice(1)));
      }
      return field;
    };
    form.append(el('div', { className: 'gw-setup-options' },
      choices('gw_difficulty', 'Difficulty', GLASSWAKE_DIFFICULTIES),
      choices('gw_waves', 'Waves', GLASSWAKE_WAVES),
    ));
  }
}
