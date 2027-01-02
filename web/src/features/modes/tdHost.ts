import {
  TD_DIFFICULTIES,
  TD_DEFAULT_MOD_OPTIONS,
  SKYFAIR_OPTIONS,
  SKYFAIR_TOWERS,
  SKYFAIR_UNITS,
  TD_BUILTIN_TOWERS,
  TD_VERSUS_LOCKED_OPTIONS,
  TD_VERSUS_MIN_PLAYERS,
  TD_VERSUS_MAX_PLAYERS,
  tdMapForLayout,
  TD_WAVE_PRESETS,
  type TdDifficultyId,
  type TdVariant,
  type TdWavePresetId,
} from '@within-reason/shared';
import type { CreateCustomRoomParams } from '../../api.js';
import { getTdDifficultyInfo } from '../../customLobbyLogic.js';
import { el } from '../../dom.js';
import { lobbyCover } from '../../components/LobbyCover.js';
import { gameModeNames } from '../../gameModes.js';
import type { HostContext } from './hostForms.js';

export class TdHost {
  readonly button = {
    label: 'Create Tower Defense Lobby',
    pending: 'Creating TD Lobby…',
    failure: 'Failed to create Tower Defense lobby',
    className: 'td-submit-btn',
  };

  private tdSkyfair = false;
  private tdVariant: TdVariant = 'coop';
  private tdSabotage = false;
  private tdTowerEvolutions = TD_DEFAULT_MOD_OPTIONS.td_tower_evolutions === '1';
  private tdDifficulty: TdDifficultyId = 'normal';
  private tdWavePreset: TdWavePresetId = 'standard_30';

  private selection() {
    const versus = this.tdVariant === 'versus';
    const skyfair = !versus && this.tdSkyfair;
    const layoutId = versus
      ? TD_VERSUS_LOCKED_OPTIONS.td_layout
      : skyfair ? SKYFAIR_OPTIONS.td_layout : TD_DEFAULT_MOD_OPTIONS.td_layout;
    return { versus, skyfair, layoutId };
  }

  params(): CreateCustomRoomParams {
    const { versus, skyfair, layoutId } = this.selection();
    const diffInfo = getTdDifficultyInfo(this.tdDifficulty);
    return {
      title: skyfair ? 'Skyfair' : undefined,
      mapName: tdMapForLayout(layoutId).name,
      gameMode: 'td',
      ...(skyfair ? { enabledCustomUnits: SKYFAIR_UNITS } : {}),
      modOptions: {
        ...(skyfair ? SKYFAIR_OPTIONS : {}),
        td_layout: layoutId,
        td_difficulty: this.tdDifficulty,
        td_wave_preset: this.tdWavePreset,
        td_start_metal: String(diffInfo.startMetal),
        td_lives: String(diffInfo.lives),
        td_tower_evolutions: this.tdTowerEvolutions ? '1' : '0',
        ...(versus ? {
          ...TD_VERSUS_LOCKED_OPTIONS,
          td_variant: 'versus',
          td_sabotage: this.tdSabotage ? '1' : '0',
        } : {}),
      },
    };
  }

  append(form: HTMLElement, context: HostContext): void {
    const { versus, skyfair, layoutId } = this.selection();
    const modeName = versus ? 'Versus' : 'Co-op';
    const variantGroup = el('div', {
      className: 'segmented-tabs',
      attrs: { role: 'group', 'aria-label': 'Tower Defense mode' },
    });
    for (const variant of ['coop', 'versus'] as const) {
      const selected = this.tdVariant === variant;
      const button = el('button', {
        className: `segmented-tab${selected ? ' is-active' : ''}`,
        text: variant === 'coop' ? 'Co-op' : 'Versus',
        attrs: { type: 'button', 'data-td-variant': variant, 'aria-pressed': String(selected) },
      });
      button.addEventListener('click', () => {
        if (context.isBusy() || selected) return;
        this.tdVariant = variant;
        context.refresh(`[data-td-variant="${variant}"]`);
      });
      variantGroup.append(button);
    }
    const heroCard = lobbyCover({
      art: versus ? 'tower-defense-versus' : skyfair ? 'skyfair' : 'tower-defense',
      kicker: `${tdMapForLayout(layoutId).name}  /  ${modeName}`,
      title: skyfair ? 'Skyfair' : gameModeNames.td,
      description: versus
        ? `${TD_VERSUS_MIN_PLAYERS}–${TD_VERSUS_MAX_PLAYERS} players defend their own lanes with separate metal and lives. Survive endless waves to be the last player standing.`
        : skyfair
          ? 'Stop the clockwork parade. Watch for smaller floats when the Grand Whale bursts.'
          : 'Share metal and lives to build defenses together. You can change the map in the lobby.',
      highlights: [
        versus ? 'Endless • Timed Prep' : 'Shared Co-op Metal',
        skyfair ? `${SKYFAIR_TOWERS.length} Skyfair Towers` : `${TD_BUILTIN_TOWERS.length} Built-in Towers`,
        'EMP & Juno Pulse',
        ...(versus ? [] : ['Custom TD Packs']),
      ],
    });

    // Wave Preset selector
    const waveFieldset = el(
      'fieldset',
      { className: 'fieldset td-fieldset' },
      el('legend', { className: 'field-label', text: 'Wave Preset' }),
    );
    const waveGrid = el('div', { className: 'td-choice-grid is-three-col' });
    for (const preset of TD_WAVE_PRESETS) {
      const radio = el('input', {
        className: 'td-choice-radio',
        attrs: {
          type: 'radio',
          name: 'tdWavePreset',
          value: preset.id,
          ...(this.tdWavePreset === preset.id ? { checked: '' } : {}),
        },
      });
      radio.checked = this.tdWavePreset === preset.id;
      radio.addEventListener('change', () => {
        if (radio.checked) {
          this.tdWavePreset = preset.id;
        }
      });
      waveGrid.append(
        el(
          'label',
          { className: 'td-choice-card' },
          radio,
          el(
            'span',
            { className: 'td-choice-content' },
            el('strong', { className: 'td-choice-title', text: preset.name }),
            el('span', { className: 'td-choice-desc', text: preset.description }),
          ),
        ),
      );
    }
    waveFieldset.append(waveGrid);

    // Difficulty selector
    const diffFieldset = el(
      'fieldset',
      { className: 'fieldset td-fieldset' },
      el('legend', { className: 'field-label', text: 'Difficulty' }),
    );
    const diffGrid = el('div', { className: 'td-choice-grid' });
    for (const diff of TD_DIFFICULTIES) {
      const radio = el('input', {
        className: 'td-choice-radio',
        attrs: {
          type: 'radio',
          name: 'tdDifficulty',
          value: diff.id,
          ...(this.tdDifficulty === diff.id ? { checked: '' } : {}),
        },
      });
      radio.checked = this.tdDifficulty === diff.id;
      radio.addEventListener('change', () => {
        if (radio.checked) {
          this.tdDifficulty = diff.id;
        }
      });
      diffGrid.append(
        el(
          'label',
          { className: 'td-choice-card' },
          radio,
          el(
            'span',
            { className: 'td-choice-content' },
            el('strong', { className: 'td-choice-title', text: diff.name }),
            el('span', {
              className: 'td-choice-desc',
              text: `${diff.startMetal}M • ${diff.lives} Lives • ${Math.round(diff.hpMult * 100)}% Creep HP`,
            }),
          ),
        ),
      );
    }
    diffFieldset.append(diffGrid);

    const packs = el('div', { className: 'td-choice-grid' });
    for (const skyfair of [false, true]) {
      const selected = this.tdSkyfair === skyfair;
      const button = el('button', {
        className: `td-choice-card td-pack-choice${selected ? ' is-active' : ''}`,
        attrs: { type: 'button', 'aria-pressed': String(selected) },
      },
        el('span', { className: 'td-choice-content' },
          el('strong', { className: 'td-choice-title', text: skyfair ? 'Play Skyfair' : 'Classic BAR' }),
          el('span', { className: 'td-choice-desc', text: skyfair
            ? `Pop splitting parade floats with ${SKYFAIR_TOWERS.length} fairground defenses. Quick 15 on Whaletail Pier.`
            : `Defend Serpentine with ${TD_BUILTIN_TOWERS.length} BAR towers across 30 waves.` }),
        ),
      );
      button.addEventListener('click', () => {
        this.tdSkyfair = skyfair;
        this.tdWavePreset = skyfair ? 'quick_15' : 'standard_30';
        context.refresh('.td-pack-choice.is-active');
      });
      packs.append(button);
    }
    const packFieldset = el(
      'fieldset',
      { className: 'fieldset td-fieldset' },
      el('legend', { className: 'field-label', text: 'TD Pack' }),
      packs,
    );
    form.append(variantGroup, heroCard);
    if (versus) {
      const sabotage = el('input', { attrs: { type: 'checkbox', name: 'tdSabotage' } });
      sabotage.checked = this.tdSabotage;
      sabotage.addEventListener('change', () => { this.tdSabotage = sabotage.checked; });
      form.append(el('div', { className: 'field' },
        el('label', {}, sabotage, ' Allow sabotage'),
        el('p', { className: 'field-hint', text: 'Spend tower metal during prep to send extra creeps to another lane.' }),
      ));
    } else {
      form.append(packFieldset);
    }
    if (!versus) form.append(waveFieldset);
    const evolutions = el('input', { attrs: { type: 'checkbox', name: 'tdTowerEvolutions' } });
    evolutions.checked = this.tdTowerEvolutions;
    evolutions.addEventListener('change', () => { this.tdTowerEvolutions = evolutions.checked; });
    form.append(diffFieldset, el('div', { className: 'field' },
      el('label', {}, evolutions, ' Allow tower evolutions'),
      el('p', { className: 'field-hint', text: 'Spend metal at max rank to unlock a special upgrade for each tower.' }),
    ));
  }
}
