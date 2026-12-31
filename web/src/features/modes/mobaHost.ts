import type { CreateCustomRoomBotInput, CreateCustomRoomParams } from '../../api.js';
import { MOBA_MAP_NAME } from '../../customLobbyLogic.js';
import { el } from '../../dom.js';
import { lobbyCover } from '../../components/LobbyCover.js';

type MobaQuickSetup = '1v1_bot' | '3v3' | '5v5' | 'open';
type MobaCommanderMode = 'standard' | 'hero_only';

const MOBA_QUICK_SETUPS: ReadonlyArray<{
  key: MobaQuickSetup;
  label: string;
  desc: string;
}> = [
  { key: '1v1_bot', label: '1v1 + Bot', desc: '1 MOBA Bot on Red' },
  { key: '3v3', label: '3v3 Skirmish', desc: '2 bots Blue · 3 bots Red' },
  { key: '5v5', label: '5v5 Full Rift', desc: '4 bots Blue · 5 bots Red' },
  { key: 'open', label: 'Open Lobby', desc: 'No bots initially' },
];

function buildMobaQuickBots(setup: MobaQuickSetup): CreateCustomRoomBotInput[] {
  const mobaBot = (
    allyTeamId: number,
    lane: CreateCustomRoomBotInput['lane'],
  ): CreateCustomRoomBotInput => ({
    allyTeamId,
    aiShortName: 'NullAI',
    aiKind: 'lua',
    ...(lane ? { lane } : {}),
  });

  switch (setup) {
    case '1v1_bot':
      return [mobaBot(1, 'mid')];
    case '3v3':
      return [
        mobaBot(0, 'top'),
        mobaBot(0, 'bot'),
        mobaBot(1, 'top'),
        mobaBot(1, 'mid'),
        mobaBot(1, 'bot'),
      ];
    case '5v5':
      return [
        mobaBot(0, 'top'),
        mobaBot(0, 'jungle'),
        mobaBot(0, 'bot'),
        mobaBot(0, 'support'),
        mobaBot(1, 'top'),
        mobaBot(1, 'jungle'),
        mobaBot(1, 'mid'),
        mobaBot(1, 'bot'),
        mobaBot(1, 'support'),
      ];
    case 'open':
      return [];
  }
}

export class MobaHost {
  readonly button = {
    label: 'Create MOBA Lobby',
    pending: 'Creating MOBA Lobby…',
    failure: 'Failed to create MOBA lobby',
    className: 'moba-submit-btn',
  };

  private mobaSetup: MobaQuickSetup = '1v1_bot';
  private mobaCommanderMode: MobaCommanderMode = 'hero_only';

  params(): CreateCustomRoomParams {
    const bots = buildMobaQuickBots(this.mobaSetup);
    return {
      title: "Summoner's Rift MOBA",
      mapName: MOBA_MAP_NAME,
      gameMode: 'moba',
      modOptions: { moba_commander_mode: this.mobaCommanderMode },
      ...(bots.length > 0 ? { bots } : {}),
    };
  }

  append(form: HTMLFormElement): void {
    const heroCard = lobbyCover({
      art: 'moba',
      kicker: `${MOBA_MAP_NAME}  /  Up to 5v5`,
      title: 'Summoner’s Rift',
      description: 'Fight across three lanes, hunt Dragon and Baron in the jungle and destroy the enemy Nexus.',
      highlights: ['Blue (SW) vs Red (NE)', '22 turrets', '6 inhibitors', 'Hidden minion factions', 'Fountain respawn'],
    });

    // Quick Match Setup choice cards
    const setupFieldset = el(
      'fieldset',
      { className: 'fieldset moba-fieldset' },
      el('legend', { className: 'field-label', text: 'Quick Match Setup' }),
    );
    const setupGrid = el('div', { className: 'moba-choice-grid' });
    for (const preset of MOBA_QUICK_SETUPS) {
      const radio = el('input', {
        className: 'moba-choice-radio',
        attrs: {
          type: 'radio',
          name: 'mobaQuickSetup',
          value: preset.key,
          ...(this.mobaSetup === preset.key ? { checked: '' } : {}),
        },
      });
      radio.checked = this.mobaSetup === preset.key;
      radio.addEventListener('change', () => {
        if (radio.checked) {
          this.mobaSetup = preset.key;
        }
      });
      const label = el(
        'label',
        { className: 'moba-choice-card' },
        radio,
        el(
          'span',
          { className: 'moba-choice-content' },
          el('strong', { className: 'moba-choice-title', text: preset.label }),
          el('span', { className: 'moba-choice-desc', text: preset.desc }),
        ),
      );
      setupGrid.append(label);
    }
    setupFieldset.append(setupGrid);

    // Commander Mode quick toggle
    const cmdFieldset = el(
      'fieldset',
      { className: 'fieldset moba-fieldset' },
      el('legend', { className: 'field-label', text: 'Commander Mode' }),
    );
    const cmdGrid = el('div', { className: 'moba-choice-grid is-two-col' });
    const cmdOptions: ReadonlyArray<{
      key: MobaCommanderMode;
      label: string;
      desc: string;
    }> = [
      {
        key: 'standard',
        label: 'Standard RTS + Com',
        desc: 'Commanders & factories enabled',
      },
      {
        key: 'hero_only',
        label: 'Hero-Only No Factories',
        desc: 'Pure lane & commander combat',
      },
    ];
    for (const opt of cmdOptions) {
      const radio = el('input', {
        className: 'moba-choice-radio',
        attrs: {
          type: 'radio',
          name: 'mobaCommanderMode',
          value: opt.key,
          ...(this.mobaCommanderMode === opt.key ? { checked: '' } : {}),
        },
      });
      radio.checked = this.mobaCommanderMode === opt.key;
      radio.addEventListener('change', () => {
        if (radio.checked) {
          this.mobaCommanderMode = opt.key;
        }
      });
      cmdGrid.append(
        el(
          'label',
          { className: 'moba-choice-card' },
          radio,
          el(
            'span',
            { className: 'moba-choice-content' },
            el('strong', { className: 'moba-choice-title', text: opt.label }),
            el('span', { className: 'moba-choice-desc', text: opt.desc }),
          ),
        ),
      );
    }
    cmdFieldset.append(cmdGrid);

    form.append(heroCard, setupFieldset, cmdFieldset);
  }
}
