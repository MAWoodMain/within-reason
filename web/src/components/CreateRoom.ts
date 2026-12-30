import './create-room.css';
import {
  ARMS_RACE_MAX_PLAYERS,
  ARMS_RACE_MIN_PLAYERS,
  isHostableGameMode,
  LAST_TOLL_CAMPAIGN,
  normalizeSiegeOptions,
  GLASSWAKE_DIFFICULTIES,
  GLASSWAKE_MAX_PLAYERS,
  GLASSWAKE_WAVES,
  RTD_MAP_NAME,
  SCAV_DEFAULT_MOD_OPTIONS,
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
  type BarMapCatalogEntry,
  type RoomState,
  type TdDifficultyId,
  type TdVariant,
  type TdWavePresetId,
} from '@within-reason/shared';

import {
  type CreateCustomRoomBotInput,
  ApiError,
  createCustomRoom,
  createRoom,
  fetchMapCatalog,
  getCatalogMinimapUrl,
  joinRoom,
  loginHost,
  logoutAuth,
} from '../api.js';
import {
  getSavedPlayerName,
  savePlayerName,
} from '../cookies.js';
import { getTdDifficultyInfo, MOBA_MAP_NAME, scavStartLayout } from '../customLobbyLogic.js';
import { clearChildren, el } from '../dom.js';
import { gameModeNames } from '../gameModes.js';
import { SIMULATION_FPS } from '../rosterLogic.js';
import { buildLauncherDownloadBox } from './LauncherDownloadBox.js';
import { lobbyCover } from './LobbyCover.js';
import { renderSiegeOptions } from './SiegeOptions.js';
import { rtdDefaults, rtdObjective, rtdSettings } from './ReverseTdPanel.js';
import '../glasswake-create.css';
import { completedMissions, missionLimit, missionLock } from '../campaign.js';
import { lastTollSetup } from './LastTollPanel.js';
import { renderScavPresets } from './ScavConfigurator.js';
import '../scav-creation.css';

export interface AuthSession {
  roomId: string;
  memberId: string;
  token?: string;
  displayName: string;
}

export interface CreateRoomProps {
  showLightweightLauncher?: boolean;
  initialInviteRoomId: string | null;
  initialHostAuthenticated?: boolean;
  initialErrorMessage?: string;
  focusPasscodeOnMount?: boolean;
  modalMode?: boolean;
  playerName?: string;
  campaignProgress?: Record<string, number>;
  onClose?: () => void;
  onHostAuthChanged?: (authenticated: boolean) => void;
  onEnterRoom: (session: AuthSession, initialState: RoomState) => void;
}

type EntryMode = 'host' | 'join';
type HostMode = keyof typeof HOST_HEADINGS;
type MobaQuickSetup = '1v1_bot' | '3v3' | '5v5' | 'open';
type MobaCommanderMode = 'standard' | 'hero_only';
type ReplaySourceMode = 'file' | 'url';

const HOST_HEADINGS = {
  custom: `Create ${gameModeNames.standard} Lobby`,
  armsrace: `Create ${gameModeNames.armsrace} Lobby`,
  moba: `Create ${gameModeNames.moba} Match`,
  td: `Create ${gameModeNames.td} Match`,
  rtd: `Create ${gameModeNames.rtd} Lobby`,
  siege: `Create ${gameModeNames.siege} Lobby`,
  glasswake: `Create ${gameModeNames.glasswake} Lobby`,
  scav: `Create ${gameModeNames.scav} Lobby`,
  lasttoll: `Create ${gameModeNames.lasttoll} Lobby`,
  resume: 'Create Resume Room',
};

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

export class CreateRoomView {
  private readonly root: HTMLElement;
  private readonly props: CreateRoomProps;
  private entryMode: EntryMode;
  private hostMode: HostMode = 'custom';
  private hostAuthenticated: boolean;
  private sourceMode: ReplaySourceMode = 'file';
  private selectedFile: File | null = null;
  private replayUrl = '';
  private hostTitle = '';
  private mobaSetup: MobaQuickSetup = '1v1_bot';
  private mobaCommanderMode: MobaCommanderMode = 'hero_only';
  private tdSkyfair = false;
  private tdVariant: TdVariant = 'coop';
  private tdSabotage = false;
  private tdTowerEvolutions = TD_DEFAULT_MOD_OPTIONS.td_tower_evolutions === '1';
  private tdDifficulty: TdDifficultyId = 'normal';
  private tdWavePreset: TdWavePresetId = 'standard_30';
  private siegeOptions = normalizeSiegeOptions({});
  private readonly rtd = { ...rtdDefaults };
  private readonly glasswake = { gw_difficulty: 'surge', gw_waves: '10' };
  private mission: string;
  private campaignProgress?: Record<string, number>;

  private scavOptions = { ...SCAV_DEFAULT_MOD_OPTIONS };
  private scavMaps?: Promise<BarMapCatalogEntry[]>;
  private scavMap?: BarMapCatalogEntry;
  private hostSecret = '';
  private hostPasscode = '';
  private readonly hostName: string;
  private initialMinute = '';
  private joinRoomId = '';
  private joinPasscode = '';
  private joinAsSpectator = false;
  private displayName = '';
  private busy = false;
  private errorMessage = '';
  private shouldFocusPasscodeOnMount = false;

  constructor(root: HTMLElement, props: CreateRoomProps) {
    this.root = root;
    this.props = props;
    this.campaignProgress = props.campaignProgress;
    this.mission = this.suggestedMission;
    this.entryMode = props.modalMode
      ? 'host'
      : props.initialInviteRoomId
        ? 'join'
        : 'host';
    this.hostAuthenticated = Boolean(props.initialHostAuthenticated);
    this.joinRoomId = props.initialInviteRoomId ?? '';
    const savedName = props.playerName ?? getSavedPlayerName();
    this.displayName = savedName;
    this.hostName = savedName.trim();
    this.joinPasscode = '';
    this.hostPasscode = '';
    this.errorMessage = props.initialErrorMessage ?? '';
    this.shouldFocusPasscodeOnMount = Boolean(props.focusPasscodeOnMount);
    this.render();
  }

  private get campaignCompleted(): number | undefined {
    return completedMissions(LAST_TOLL_CAMPAIGN, this.campaignProgress);
  }

  private get suggestedMission(): string {
    const completed = this.campaignCompleted;
    const limit = completed === undefined ? 1 : missionLimit(LAST_TOLL_CAMPAIGN, completed);
    return LAST_TOLL_CAMPAIGN.missions[Math.max(0, limit - 1)];
  }

  updateCampaignProgress(progress: Record<string, number>): void {
    const previous = this.campaignCompleted;
    const followLatest = this.mission === this.suggestedMission;
    this.campaignProgress = progress;
    if (previous === this.campaignCompleted) return;
    if (followLatest || missionLock(LAST_TOLL_CAMPAIGN, this.mission, this.campaignCompleted)) {
      this.mission = this.suggestedMission;
    }
    const panel = this.root.querySelector('.lt-setup');
    if (!panel) return;
    const focused = document.activeElement?.id === 'lt_mission';
    const setup = lastTollSetup(this.mission, id => { this.mission = id; }, this.campaignCompleted);
    panel.replaceChildren(...Array.from(setup.children));
    const submit = this.root.querySelector<HTMLButtonElement>('button[type="submit"]');
    if (submit) submit.disabled = this.busy || missionLimit(LAST_TOLL_CAMPAIGN, this.campaignCompleted) <= 0;
    if (focused) this.root.querySelector<HTMLSelectElement>('#lt_mission')?.focus({ preventScroll: true });
  }

  private get headingId(): string {
    return this.props.modalMode ? 'create-lobby-modal-title' : 'entry-heading';
  }

  setInviteRoomId(roomId: string | null): void {
    if (roomId) {
      this.entryMode = 'join';
      this.joinRoomId = roomId;
      this.errorMessage = '';
      this.render();
    }
  }

  private dropHostAuth(message = ''): void {
    this.hostAuthenticated = false;
    this.hostSecret = '';
    this.busy = false;
    this.errorMessage = message;
    this.props.onHostAuthChanged?.(false);
    this.render();
  }

  private async handleLogout(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.render();
    try {
      await logoutAuth();
    } catch {
      // Clear local host session state even if network logout fails
    } finally {
      this.dropHostAuth('');
    }
  }

  private render(): void {
    clearChildren(this.root);

    const isModal = Boolean(this.props.modalMode);
    const card = el('section', {
      className: isModal ? 'create-lobby-modal-body' : 'panel entry-panel',
      attrs: { 'aria-labelledby': this.headingId },
    });

    const isHostConsole = this.entryMode === 'host' && this.hostAuthenticated;
    const headingText =
      this.entryMode === 'join'
        ? 'Join Lobby Room'
        : isHostConsole
          ? HOST_HEADINGS[this.hostMode]
          : 'Unlock Room Creation';

    const header = el('div', {
      className:
        isHostConsole || isModal ? 'entry-header entry-header-row' : 'entry-header',
    },
      el('h2', {
        className: 'panel-title',
        text: headingText,
        attrs: { id: this.headingId },
      }),
    );

    if (isModal && this.props.onClose) {
      const closeBtn = el('button', {
        className: 'btn btn-ghost btn-xs modal-close-btn',
        text: '×',
        attrs: {
          type: 'button',
          'aria-label': 'Close create lobby modal',
          title: 'Close',
        },
      });
      closeBtn.addEventListener('click', () => {
        this.props.onClose?.();
      });
      header.append(closeBtn);
    } else if (isHostConsole) {
      const signOutBtn = el('button', {
        className: 'btn btn-ghost btn-xs',
        text: 'Lock room creation',
        attrs: {
          type: 'button',
          ...(this.busy ? { disabled: '' } : {}),
        },
      });
      signOutBtn.addEventListener('click', () => {
        void this.handleLogout();
      });

      header.append(
        el(
          'div',
          { className: 'entry-header-actions' },
          el('span', { className: 'host-unlocked-badge', text: 'Unlocked' }),
          signOutBtn,
        ),
      );
    }

    card.append(header);

    if (!isModal) {
      const modeTabs = el('div', {
        className: 'segmented-tabs',
        attrs: { role: 'tablist', 'aria-label': 'Lobby entry mode' },
      });

      const hostTab = el('button', {
        className: `segmented-tab ${this.entryMode === 'host' ? 'is-active' : ''}`,
        text: 'Host Game',
        attrs: {
          type: 'button',
          role: 'tab',
          'aria-selected': String(this.entryMode === 'host'),
        },
      });
      hostTab.addEventListener('click', () => {
        if (this.entryMode !== 'host' && !this.busy) {
          this.entryMode = 'host';
          this.errorMessage = '';
          this.render();
        }
      });

      const joinTab = el('button', {
        className: `segmented-tab ${this.entryMode === 'join' ? 'is-active' : ''}`,
        text: 'Join Room',
        attrs: {
          type: 'button',
          role: 'tab',
          'aria-selected': String(this.entryMode === 'join'),
        },
      });
      joinTab.addEventListener('click', () => {
        if (this.entryMode !== 'join' && !this.busy) {
          this.entryMode = 'join';
          this.errorMessage = '';
          this.render();
        }
      });

      modeTabs.append(hostTab, joinTab);
      card.append(modeTabs);
    }

    if (this.errorMessage) {
      card.append(
        el(
          'div',
          { className: 'alert-banner is-error', attrs: { role: 'alert' } },
          el('span', { text: this.errorMessage }),
        ),
      );
    }

    const shouldFocusPasscode = this.shouldFocusPasscodeOnMount;
    this.shouldFocusPasscodeOnMount = false;

    if (this.entryMode === 'host') {
      if (!this.hostAuthenticated) {
        card.append(this.buildHostSignInForm());
        this.root.append(card);
        return;
      }

      const hostModeTabs = el('div', {
        className: 'host-mode-tabs',
        attrs: { role: 'tablist', 'aria-label': 'Host game type' },
      });

      const allTabs: Array<{ mode: Exclude<HostMode, 'resume'>; label: string; badge: string }> = [
        { mode: 'custom', label: gameModeNames.standard, badge: 'RTS' },
        { mode: 'armsrace', label: gameModeNames.armsrace, badge: 'PvP / Co-op' },
        { mode: 'moba', label: `${gameModeNames.moba} (Rift)`, badge: '5v5' },
        { mode: 'td', label: gameModeNames.td, badge: 'Co-op / VS' },
        { mode: 'rtd', label: gameModeNames.rtd, badge: 'Co-op / VS' },
        { mode: 'siege', label: gameModeNames.siege, badge: 'PvE' },
        { mode: 'glasswake', label: gameModeNames.glasswake, badge: 'PvE' },
        { mode: 'scav', label: gameModeNames.scav, badge: 'PvE' },
        { mode: 'lasttoll', label: gameModeNames.lasttoll, badge: 'Campaign' },
      ];

      const tabSpecs = allTabs.filter(({ mode }) =>
        isHostableGameMode(mode === 'custom' ? 'standard' : mode),
      );

      const activateHostMode = (mode: HostMode) => {
        if (this.busy) return;
        const changed = this.hostMode !== mode;
        this.hostMode = mode;
        if (changed) {
          this.errorMessage = '';
          this.render();
        }
        // Rendering replaces the tab that received the click or keystroke.
        this.root
          .querySelector<HTMLButtonElement>(`[data-host-mode-tab="${mode}"]`)
          ?.focus();
      };

      const experimental = el('div', {
        className: 'segmented-tabs host-experimental',
        attrs: { role: 'presentation' },
      }, el('span', { className: 'host-section-label', text: 'Experimental modes' }));

      tabSpecs.forEach((spec, idx) => {
        const standard = spec.mode === 'custom';
        const isSelected = this.hostMode === spec.mode;
        const btn = el(
          'button',
          {
            className: `segmented-tab host-tab-${spec.mode} ${isSelected ? 'is-active' : ''}`.trim(),
            attrs: {
              type: 'button',
              role: 'tab',
              'aria-selected': String(isSelected),
              tabindex: isSelected || (standard && this.hostMode === 'resume') ? '0' : '-1',
              ...(standard ? {} : { 'aria-label': `${spec.label} ${spec.badge}, experimental` }),
              'data-host-mode-tab': spec.mode,
            },
          },
          el('span', { className: 'host-tab-label', text: spec.label }),
          el('span', { className: 'host-tab-badge', text: spec.badge }),
        );
        btn.addEventListener('click', () => {
          activateHostMode(spec.mode);
        });
        btn.addEventListener('keydown', (e) => {
          let nextIdx: number | null = null;
          if (e.key === 'ArrowRight') nextIdx = (idx + 1) % tabSpecs.length;
          else if (e.key === 'ArrowLeft') {
            nextIdx = (idx - 1 + tabSpecs.length) % tabSpecs.length;
          } else if (e.key === 'Home') nextIdx = 0;
          else if (e.key === 'End') nextIdx = tabSpecs.length - 1;
          if (nextIdx !== null) {
            e.preventDefault();
            activateHostMode(tabSpecs[nextIdx].mode);
          }
        });
        (standard ? hostModeTabs : experimental).append(btn);
      });
      hostModeTabs.append(experimental);

      const resuming = this.hostMode === 'resume';
      const resume = el(
        'button',
        {
          className: `segmented-tab host-tab-resume${resuming ? ' is-active' : ''}`,
          attrs: { type: 'button', 'data-host-mode-tab': 'resume', 'aria-pressed': String(resuming) },
        },
        el('span', { className: 'host-tab-label', text: 'Resume Replay' }),
        el('span', { className: 'host-tab-badge', text: '.sdfz' }),
      );
      resume.addEventListener('click', () => activateHostMode('resume'));
      const replaySection = el('section', {
        className: 'host-replay',
        attrs: { 'aria-label': 'Continue a game' },
      }, el('span', { className: 'host-section-label', text: 'Continue a game' }), resume);

      const form = el('form', {
        className: 'stack-form',
        attrs: { 'aria-labelledby': this.headingId, novalidate: '' },
      });
      form.append(this.buildLobbyDetails(), hostModeTabs, replaySection);
      switch (this.hostMode) {
        case 'custom':
        case 'armsrace':
        case 'siege':
        case 'rtd':
        case 'lasttoll':
        case 'glasswake':
        case 'scav': this.appendCustomFields(form); break;
        case 'moba': this.appendMobaFields(form); break;
        case 'td': this.appendTdFields(form); break;
        case 'resume': this.appendReplayFields(form); break;
      }
      card.append(form);
      if (isModal || !this.props.showLightweightLauncher) {
        this.root.append(card);
      } else {
        this.root.append(
          card,
          buildLauncherDownloadBox({ variant: 'details', open: false }),
        );
      }
      return;
    }

    card.append(this.buildJoinForm());
    this.root.append(card);
    if (shouldFocusPasscode) {
      document.getElementById('join-passcode')?.focus();
    }
  }

  private buildHostSignInForm(): HTMLFormElement {
    const form = el('form', {
      className: 'stack-form',
      attrs: { 'aria-labelledby': this.headingId, novalidate: '' },
    });

    const secretGroup = el('div', { className: 'field' });
    secretGroup.append(
      el('label', {
        className: 'field-label',
        text: 'Host Secret',
        attrs: { for: 'host-secret-input' },
      }),
    );
    const secretInput = el('input', {
      className: 'input',
      attrs: {
        id: 'host-secret-input',
        name: 'hostSecret',
        type: 'password',
        placeholder: 'Host secret',
        autocomplete: 'current-password',
        required: '',
      },
    });
    secretInput.value = this.hostSecret;
    secretInput.addEventListener('input', () => {
      this.hostSecret = secretInput.value;
    });
    secretGroup.append(secretInput);

    const submitBtn = el('button', {
      className: 'btn btn-primary btn-lg',
      text: this.busy ? 'Unlocking…' : 'Unlock',
      attrs: { type: 'submit', ...(this.busy ? { disabled: '' } : {}) },
    });

    form.append(secretGroup, submitBtn);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (this.busy) return;

      this.hostSecret = secretInput.value;
      const hostSecret = secretInput.value.trim();
      if (!hostSecret) {
        this.errorMessage = 'Host secret is required.';
        this.render();
        document.getElementById('host-secret-input')?.focus();
        return;
      }

      this.busy = true;
      this.errorMessage = '';
      submitBtn.disabled = true;
      submitBtn.textContent = 'Unlocking…';

      try {
        await loginHost(hostSecret);
        this.busy = false;
        this.hostAuthenticated = true;
        this.hostSecret = '';
        this.errorMessage = '';
        this.props.onHostAuthChanged?.(true);
        this.render();
      } catch (err) {
        this.busy = false;
        this.errorMessage =
          err instanceof ApiError || err instanceof Error
            ? err.message
            : 'Failed to unlock host console';
        this.render();
        document.getElementById('host-secret-input')?.focus();
      }
    });

    return form;
  }

  private buildLobbyDetails(): HTMLElement {
    const row = el('div', { className: 'field-row' });

    const titleGroup = el('div', { className: 'field' });
    titleGroup.append(
      el('label', {
        className: 'field-label',
        text: 'Lobby Name (optional)',
        attrs: { for: 'host-room-title' },
      }),
    );
    const titleInput = el('input', {
      className: 'input',
      attrs: {
        id: 'host-room-title',
        name: 'title',
        type: 'text',
        maxlength: '64',
        placeholder: 'Thursday Night BAR',
        enterkeyhint: 'next',
      },
    });
    titleInput.value = this.hostTitle;
    titleInput.addEventListener('input', () => {
      this.hostTitle = titleInput.value;
    });
    titleGroup.append(titleInput);

    const passcodeGroup = el('div', { className: 'field' });
    passcodeGroup.append(
      el('label', {
        className: 'field-label',
        text: 'Room Passcode (optional)',
        attrs: { for: 'host-passcode-input' },
      }),
    );
    const passcodeInput = el('input', {
      className: 'input',
      attrs: {
        id: 'host-passcode-input',
        name: 'passcode',
        type: 'text',
        placeholder: 'Leave blank for open lobby',
        autocomplete: 'off',
        autocorrect: 'off',
        autocapitalize: 'none',
        spellcheck: 'false',
      },
    });
    passcodeInput.value = this.hostPasscode;
    passcodeInput.addEventListener('input', () => {
      this.hostPasscode = passcodeInput.value;
    });
    passcodeGroup.append(passcodeInput);

    row.append(titleGroup, passcodeGroup);
    return row;
  }

  private appendGlasswakeFields(form: HTMLFormElement): void {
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

  private appendScavFields(form: HTMLFormElement, submit: HTMLButtonElement): void {
    const banner = lobbyCover({
      art: 'scavenger-siege',
      kicker: 'Survival  /  Solo or co-op',
      title: gameModeNames.scav,
      description: 'Hold off waves of Scavengers and destroy their bosses. Start alone or invite friends to defend together.',
    });
    const mapSelect = el('select', {
      className: 'input',
      attrs: { id: 'scav-map', name: 'mapName', 'aria-describedby': 'scav-map-hint' },
    });
    const minimap = el('img', { attrs: { alt: '', width: '72', height: '72' } });
    minimap.hidden = true;
    minimap.addEventListener('load', () => { minimap.hidden = false; });
    minimap.addEventListener('error', () => { minimap.hidden = true; });
    const hint = el('span', {
      className: 'field-hint',
      attrs: { id: 'scav-map-hint', role: 'status' },
    });
    const retry = el('button', {
      className: 'btn btn-secondary btn-sm',
      text: 'Retry',
      attrs: { type: 'button' },
    });
    const mapField = el('div', { className: 'scav-map-field' },
      minimap,
      el('div', { className: 'field' },
        el('label', { className: 'field-label', text: 'Map', attrs: { for: 'scav-map' } }),
        mapSelect,
        hint,
      ),
      retry,
    );
    const presets = renderScavPresets(this.scavOptions, this.busy, (updates) => {
      this.scavOptions = { ...this.scavOptions, ...updates };
    });
    form.append(banner, mapField, el('div', { className: 'field' },
      el('span', { className: 'field-label', text: 'Siege preset' }), presets,
    ));

    const loadMaps = async () => {
      submit.disabled = mapSelect.disabled = retry.hidden = true;
      mapSelect.replaceChildren(el('option', { text: 'Loading maps…' }));
      hint.textContent = '';
      try {
        this.scavMaps ??= fetchMapCatalog().then(({ maps }) => {
          const names = new Intl.Collator(undefined, { numeric: true });
          return maps.sort((a, b) => names.compare(a.springName, b.springName));
        });
        const maps = await this.scavMaps;
        if (!maps.length) throw new Error('No maps are available.');
        if (form.isConnected === false) return;
        mapSelect.replaceChildren(...maps.map((map) =>
          el('option', { text: map.springName, attrs: { value: map.springName } }),
        ));
        const choose = (map: BarMapCatalogEntry) => {
          this.scavMap = map;
          mapSelect.value = map.springName;
          minimap.src = getCatalogMinimapUrl(map.springName);
          const size = map.width && map.height ? `${map.width} × ${map.height} · ` : '';
          hint.textContent = `${size}You can adjust the map and siege settings in the lobby.`;
        };
        mapSelect.addEventListener('change', () => {
          const map = maps.find((entry) => entry.springName === mapSelect.value);
          if (map) choose(map);
        });
        const preferred = maps.filter((entry) => /^All That Glitters\b/i.test(entry.springName));
        choose(this.scavMap ?? preferred.at(-1) ?? maps[0]);
        submit.disabled = mapSelect.disabled = false;
      } catch (err) {
        this.scavMaps = undefined;
        if (form.isConnected === false) return;
        if (err instanceof ApiError && err.status === 401) {
          this.dropHostAuth(err.message);
          return;
        }
        mapSelect.replaceChildren(el('option', { text: 'Maps unavailable' }));
        hint.textContent = err instanceof Error ? err.message : 'Could not load the map catalog.';
        retry.hidden = false;
      }
    };
    retry.addEventListener('click', loadMaps);
    void loadMaps();
  }

  private appendCustomFields(form: HTMLFormElement): void {
    const armsRace = this.hostMode === 'armsrace';
    const scav = this.hostMode === 'scav';
    const siege = this.hostMode === 'siege';
    const rtd = this.hostMode === 'rtd';
    const lastToll = this.hostMode === 'lasttoll';
    const glasswake = this.hostMode === 'glasswake';
    const submitBtn = el('button', {
      className: 'btn btn-primary btn-lg',
      text: this.busy ? 'Creating Lobby…' : HOST_HEADINGS[this.hostMode],
      attrs: { type: 'submit', ...(this.busy ? { disabled: '' } : {}) },
    });

    if (this.hostMode === 'custom') {
      form.append(lobbyCover({
        art: 'standard',
        kicker: 'Real-time strategy',
        title: gameModeNames.standard,
        description: 'Choose a map, set up teams and fill open slots with bots. Build a base and lead your army into battle.',
      }));
    }

    if (armsRace) {
      form.append(lobbyCover({
        art: 'arms-race',
        kicker: `PvP or co-op · ${ARMS_RACE_MIN_PLAYERS}–${ARMS_RACE_MAX_PLAYERS} players`,
        title: gameModeNames.armsrace,
        description: 'Every five minutes, everyone unlocks new technology and picks a permanent bonus. Take out the enemy commanders before the superweapons arrive, or hold out for an all-out war.',
      }));
    }

    if (siege) {
      form.append(
        lobbyCover({
          art: 'hell-raptors',
          kicker: 'Survival  /  Solo or co-op',
          title: gameModeNames.siege,
          description: 'Fortify the west with 10,000 metal and 10,000 energy. Defeat every queen before the last commander falls. Change maps in the lobby.',
        }),
        renderSiegeOptions(this.siegeOptions, (options) => {
          this.siegeOptions = options;
        }),
      );
    }

    if (rtd) {
      const objective = el('p', {
        className: 'field-hint',
        attrs: { 'aria-live': 'polite' },
        text: rtdObjective(this.rtd),
      });
      form.append(
        lobbyCover({
          art: 'reverse-td-assault',
          kicker: RTD_MAP_NAME,
          title: 'You’re the wave',
          description: 'Buy attackers, pick formations and time your strikes. Destroy towers for credits and upgrade your army between rounds.',
        }),
        objective,
        rtdSettings(this.rtd, false, (key, value) => {
          this.rtd[key] = value;
          objective.textContent = rtdObjective(this.rtd);
        }),
      );
    }
    if (scav) this.appendScavFields(form, submitBtn);
    if (glasswake) this.appendGlasswakeFields(form);
    if (lastToll) {
      if (missionLimit(LAST_TOLL_CAMPAIGN, this.campaignCompleted) <= 0) submitBtn.disabled = true;
      form.append(
        lobbyCover({
          art: 'last-toll',
          kicker: 'The Order of the Last Toll · 1–2 players',
          title: 'The Forty-First Answer',
          description: 'Lead a foundry crew into Mercy Basin. Build a base and fight through nine story missions solo or with a second commander.',
        }),
        lastTollSetup(this.mission, id => { this.mission = id; }, this.campaignCompleted),
      );
    }
    form.append(submitBtn);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (this.busy || submitBtn.disabled) return;
      const map = scav ? this.scavMap : undefined;
      if (scav && !map) return;
      const layout = map && scavStartLayout(map);

      this.busy = true;
      this.errorMessage = '';
      submitBtn.disabled = true;
      submitBtn.textContent = 'Creating Lobby…';

      try {
        const created = await createCustomRoom({
          passcode: this.hostPasscode,
          hostName: this.hostName || undefined,
          title: this.hostTitle.trim() || (
            armsRace ? gameModeNames.armsrace : scav ? gameModeNames.scav :
            glasswake ? gameModeNames.glasswake : lastToll ? 'The Forty-First Answer' : undefined
          ),
          ...(armsRace && { gameMode: 'armsrace' }),
          ...(rtd && { gameMode: 'rtd', modOptions: { ...this.rtd } }),
          ...(siege && { gameMode: 'siege', modOptions: this.siegeOptions }),
          ...(lastToll && { gameMode: LAST_TOLL_CAMPAIGN.mode, modOptions: { [LAST_TOLL_CAMPAIGN.missionOption]: this.mission } }),
          ...(glasswake && { gameMode: 'glasswake', modOptions: { ...this.glasswake } }),
          ...(map && layout && {
            gameMode: 'scav',
            mapName: map.springName,
            mapFileName: map.fileName,
            startPosType: 2,
            modOptions: this.scavOptions,
            startBoxPresetIndex: layout.startBoxPresetIndex,
            allyTeams: layout.allyTeams,
          }),
        });

        this.busy = false;
        this.props.onEnterRoom(
          {
            roomId: created.roomId,
            memberId: created.memberId,
            token: created.hostToken,
            displayName: this.hostName || 'Host',
          },
          created.state,
        );
      } catch (err) {
        this.busy = false;
        if (err instanceof ApiError && err.status === 401) {
          this.dropHostAuth(err.message);
          return;
        }
        this.errorMessage =
          err instanceof ApiError || err instanceof Error
            ? err.message
            : 'Failed to create lobby';
        this.render();
      }
    });
  }

  private appendMobaFields(form: HTMLFormElement): void {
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

    const submitBtn = el('button', {
      className: 'btn btn-primary btn-lg moba-submit-btn',
      text: this.busy ? 'Creating MOBA Lobby…' : 'Create MOBA Lobby',
      attrs: { type: 'submit', ...(this.busy ? { disabled: '' } : {}) },
    });

    form.append(heroCard, setupFieldset, cmdFieldset, submitBtn);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (this.busy) return;

      const bots = buildMobaQuickBots(this.mobaSetup);

      this.busy = true;
      this.errorMessage = '';
      submitBtn.disabled = true;
      submitBtn.textContent = 'Creating MOBA Lobby…';

      try {
        const created = await createCustomRoom({
          passcode: this.hostPasscode,
          hostName: this.hostName || undefined,
          title: this.hostTitle.trim() || "Summoner's Rift MOBA",
          mapName: MOBA_MAP_NAME,
          gameMode: 'moba',
          modOptions: {
            moba_commander_mode: this.mobaCommanderMode,
          },
          ...(bots.length > 0 ? { bots } : {}),
        });

        this.busy = false;
        this.props.onEnterRoom(
          {
            roomId: created.roomId,
            memberId: created.memberId,
            token: created.hostToken,
            displayName: this.hostName || 'Host',
          },
          created.state,
        );
      } catch (err) {
        this.busy = false;
        if (err instanceof ApiError && err.status === 401) {
          this.dropHostAuth(err.message);
          return;
        }
        this.errorMessage =
          err instanceof ApiError || err instanceof Error
            ? err.message
            : 'Failed to create MOBA lobby';
        this.render();
      }
    });
  }

  private appendTdFields(form: HTMLFormElement): void {
    const versus = this.tdVariant === 'versus';
    const skyfair = !versus && this.tdSkyfair;
    const layoutId = versus
      ? TD_VERSUS_LOCKED_OPTIONS.td_layout
      : skyfair ? SKYFAIR_OPTIONS.td_layout : TD_DEFAULT_MOD_OPTIONS.td_layout;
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
        if (this.busy || selected) return;
        this.tdVariant = variant;
        this.errorMessage = '';
        this.render();
        this.root.querySelector<HTMLButtonElement>(`[data-td-variant="${variant}"]`)?.focus();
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

    const submitBtn = el('button', {
      className: 'btn btn-primary btn-lg td-submit-btn',
      text: this.busy ? 'Creating TD Lobby…' : 'Create Tower Defense Lobby',
      attrs: { type: 'submit', ...(this.busy ? { disabled: '' } : {}) },
    });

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
        this.tdDifficulty = 'normal';
        this.render();
        this.root.querySelector<HTMLButtonElement>('.td-pack-choice.is-active')?.focus();
      });
      packs.append(button);
    }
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
      form.append(packs);
    }
    if (!versus) form.append(waveFieldset);
    const evolutions = el('input', { attrs: { type: 'checkbox', name: 'tdTowerEvolutions' } });
    evolutions.checked = this.tdTowerEvolutions;
    evolutions.addEventListener('change', () => { this.tdTowerEvolutions = evolutions.checked; });
    form.append(diffFieldset, el('div', { className: 'field' },
      el('label', {}, evolutions, ' Allow tower evolutions'),
      el('p', { className: 'field-hint', text: 'Spend metal at max rank to unlock a special upgrade for each tower.' }),
    ), submitBtn);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (this.busy) return;

      const diffInfo = getTdDifficultyInfo(this.tdDifficulty);

      this.busy = true;
      this.errorMessage = '';
      submitBtn.disabled = true;
      submitBtn.textContent = 'Creating TD Lobby…';

      try {
        const created = await createCustomRoom({
          passcode: this.hostPasscode,
          hostName: this.hostName || undefined,
          title: this.hostTitle.trim() || (skyfair ? 'Skyfair' : undefined),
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
        });

        this.busy = false;
        this.props.onEnterRoom(
          {
            roomId: created.roomId,
            memberId: created.memberId,
            token: created.hostToken,
            displayName: this.hostName || 'Host',
          },
          created.state,
        );
      } catch (err) {
        this.busy = false;
        if (err instanceof ApiError && err.status === 401) {
          this.dropHostAuth(err.message);
          return;
        }
        this.errorMessage =
          err instanceof ApiError || err instanceof Error
            ? err.message
            : 'Failed to create Tower Defense lobby';
        this.render();
      }
    });
  }

  private appendReplayFields(form: HTMLFormElement): void {
    // Source toggle fieldset
    const sourceFieldset = el('fieldset', { className: 'fieldset' },
      el('legend', { className: 'field-label', text: 'Replay Source' }),
    );

    const radioRow = el('div', { className: 'radio-row' });
    const fileRadio = el('input', {
      attrs: {
        type: 'radio',
        id: 'source-file',
        name: 'replaySource',
        value: 'file',
        ...(this.sourceMode === 'file' ? { checked: '' } : {}),
      },
    });
    const fileLabel = el('label', {
      className: 'radio-pill',
      text: 'Upload .sdfz File',
      attrs: { for: 'source-file' },
    });

    const urlRadio = el('input', {
      attrs: {
        type: 'radio',
        id: 'source-url',
        name: 'replaySource',
        value: 'url',
        ...(this.sourceMode === 'url' ? { checked: '' } : {}),
      },
    });
    const urlLabel = el('label', {
      className: 'radio-pill',
      text: 'Paste Replay URL',
      attrs: { for: 'source-url' },
    });

    fileRadio.addEventListener('change', () => {
      if (fileRadio.checked) {
        this.sourceMode = 'file';
        this.errorMessage = '';
        this.render();
      }
    });
    urlRadio.addEventListener('change', () => {
      if (urlRadio.checked) {
        this.sourceMode = 'url';
        this.errorMessage = '';
        this.render();
      }
    });

    radioRow.append(fileRadio, fileLabel, urlRadio, urlLabel);
    sourceFieldset.append(radioRow);

    let fileInput: HTMLInputElement | null = null;
    let urlInput: HTMLInputElement | null = null;

    if (this.sourceMode === 'file') {
      const dropZone = el('div', { className: 'file-drop' });
      const fileId = 'replay-file-input';
      const label = el('label', {
        className: 'file-drop-label',
        attrs: { for: fileId },
      });
      const fileNameEl = el('span', {
        className: 'file-name',
        text: this.selectedFile
          ? `${this.selectedFile.name} (${(this.selectedFile.size / (1024 * 1024)).toFixed(2)} MB)`
          : 'Drop .sdfz file or click to browse',
      });
      label.append(
        el('strong', { text: this.selectedFile ? 'Selected:' : 'Select .sdfz replay' }),
        fileNameEl,
      );
      fileInput = el('input', {
        className: 'file-input',
        attrs: {
          id: fileId,
          name: 'replay',
          type: 'file',
          accept: '.sdfz',
        },
      });
      fileInput.addEventListener('change', () => {
        this.selectedFile = fileInput?.files?.[0] ?? null;
        if (this.selectedFile) {
          fileNameEl.textContent = `${this.selectedFile.name} (${(this.selectedFile.size / (1024 * 1024)).toFixed(2)} MB)`;
        }
      });

      dropZone.addEventListener('dragover', (e) => {
        e.preventDefault();
        dropZone.classList.add('is-dragover');
      });
      dropZone.addEventListener('dragleave', () => {
        dropZone.classList.remove('is-dragover');
      });
      dropZone.addEventListener('drop', (e) => {
        e.preventDefault();
        dropZone.classList.remove('is-dragover');
        const dropped = e.dataTransfer?.files?.[0];
        if (dropped) {
          this.selectedFile = dropped;
          fileNameEl.textContent = `${dropped.name} (${(dropped.size / (1024 * 1024)).toFixed(2)} MB)`;
        }
      });

      dropZone.append(fileInput, label);
      sourceFieldset.append(dropZone);
    } else if (this.sourceMode === 'url') {
      const urlGroup = el('div', { className: 'field' });
      urlGroup.append(
        el('label', {
          className: 'field-label',
          text: 'Replay URL',
          attrs: { for: 'replay-url-input' },
        }),
      );
      urlInput = el('input', {
        className: 'input',
        attrs: {
          id: 'replay-url-input',
          name: 'replayUrl',
          type: 'url',
          placeholder: 'https://bar-rts.com/replays/...',
          autocorrect: 'off',
          autocapitalize: 'none',
          spellcheck: 'false',
          required: '',
        },
      });
      urlInput.value = this.replayUrl;
      urlInput.addEventListener('input', () => {
        this.replayUrl = urlInput!.value;
      });
      urlGroup.append(urlInput);
      sourceFieldset.append(urlGroup);
    }

    // Two-column grid for Passcode & Host Display Name
    // Optional initial target minutes
    const startTimeGroup = el('div', { className: 'field' });
    startTimeGroup.append(
      el('label', {
        className: 'field-label',
        text: 'Start Minute (optional)',
        attrs: { for: 'initial-minute-input' },
      }),
    );
    const initialMinInput = el('input', {
      className: 'input input-compact',
      attrs: {
        id: 'initial-minute-input',
        name: 'initialMinute',
        type: 'number',
        min: '0',
        step: '1',
        placeholder: 'Auto (50%)',
      },
    });
    initialMinInput.value = this.initialMinute;
    initialMinInput.addEventListener('input', () => {
      this.initialMinute = initialMinInput.value;
    });
    startTimeGroup.append(initialMinInput);

    const submitBtn = el('button', {
      className: 'btn btn-primary btn-lg',
      text: this.busy ? 'Analyzing…' : 'Create Room',
      attrs: { type: 'submit', ...(this.busy ? { disabled: '' } : {}) },
    });

    form.append(
      lobbyCover({
        art: 'resume-replay',
        kicker: 'Replay file or BAR link',
        title: 'Resume Replay',
        description: 'Pick a moment in a recorded battle. Give friends or bots command of the armies and play out a different ending.',
      }),
      sourceFieldset, startTimeGroup, submitBtn,
    );

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (this.busy) return;

      this.initialMinute = initialMinInput.value;
      if (urlInput) {
        this.replayUrl = urlInput.value;
      }

      const rawMin = initialMinInput.value.trim();
      let targetFrame: number | undefined;

      if (this.sourceMode === 'file' && !this.selectedFile) {
        this.errorMessage = 'Please select a .sdfz replay file to upload.';
        this.render();
        return;
      }
      if (this.sourceMode === 'url' && (!urlInput || !urlInput.value.trim())) {
        this.errorMessage = 'Please enter a valid HTTPS replay URL.';
        this.render();
        return;
      }
      if (rawMin.length > 0) {
        const mins = Number(rawMin);
        if (!Number.isFinite(mins) || mins < 0) {
          this.errorMessage = 'Initial resume minute must be 0 or greater.';
          this.render();
          return;
        }
        targetFrame = Math.max(1, Math.round(mins * 60 * SIMULATION_FPS));
      }

      this.busy = true;
      this.errorMessage = '';
      submitBtn.disabled = true;
      submitBtn.textContent = 'Analyzing…';

      try {
        const created =
          this.sourceMode === 'file'
            ? await createRoom({
                file: this.selectedFile!,
                passcode: this.hostPasscode,
                title: this.hostTitle.trim() || undefined,
                hostName: this.hostName || undefined,
                targetFrame,
              })
            : await createRoom({
                replayUrl: urlInput!.value.trim(),
                passcode: this.hostPasscode,
                title: this.hostTitle.trim() || undefined,
                hostName: this.hostName || undefined,
                targetFrame,
              });

        this.busy = false;
        this.props.onEnterRoom(
          {
            roomId: created.roomId,
            memberId: created.memberId,
            token: created.hostToken,
            displayName: this.hostName || 'Host',
          },
          created.state,
        );
      } catch (err) {
        this.busy = false;
        if (err instanceof ApiError && err.status === 401) {
          this.dropHostAuth(err.message);
          return;
        }
        this.errorMessage =
          err instanceof ApiError || err instanceof Error
            ? err.message
            : 'Failed to create room';
        this.render();
      }
    });
  }

  private buildJoinForm(): HTMLFormElement {
    const form = el('form', {
      className: 'stack-form',
      attrs: { 'aria-labelledby': this.headingId, novalidate: '' },
    });

    const roomGroup = el('div', { className: 'field' });
    roomGroup.append(
      el('label', {
        className: 'field-label',
        text: 'Room ID',
        attrs: { for: 'join-room-id' },
      }),
    );
    const roomInput = el('input', {
      className: 'input',
      attrs: {
        id: 'join-room-id',
        name: 'roomId',
        type: 'text',
        placeholder: 'e.g. 9f3a12c8d041',
        autocorrect: 'off',
        autocapitalize: 'none',
        spellcheck: 'false',
        required: '',
      },
    });
    roomInput.value = this.joinRoomId;
    roomInput.addEventListener('input', () => {
      this.joinRoomId = roomInput.value;
    });
    roomGroup.append(roomInput);

    const passcodeGroup = el('div', { className: 'field' });
    passcodeGroup.append(
      el('label', {
        className: 'field-label',
        text: 'Room Passcode',
        attrs: { for: 'join-passcode' },
      }),
    );
    const passcodeInput = el('input', {
      className: 'input',
      attrs: {
        id: 'join-passcode',
        name: 'passcode',
        type: 'password',
        placeholder: 'Passcode',
        autocomplete: 'off',
        required: '',
      },
    });
    passcodeInput.value = this.joinPasscode;
    passcodeInput.addEventListener('input', () => {
      this.joinPasscode = passcodeInput.value;
    });
    passcodeGroup.append(passcodeInput);

    const nameGroup = el('div', { className: 'field' });
    nameGroup.append(
      el('label', {
        className: 'field-label',
        text: 'Player Name',
        attrs: { for: 'join-display-name' },
      }),
    );
    const nameInput = el('input', {
      className: 'input',
      attrs: {
        id: 'join-display-name',
        name: 'displayName',
        type: 'text',
        maxlength: '32',
        placeholder: 'Commander',
        autocomplete: 'nickname',
        required: '',
      },
    });
    nameInput.value = this.displayName;
    nameInput.addEventListener('input', () => {
      this.displayName = nameInput.value;
    });
    nameGroup.append(nameInput);

    const spectatorGroup = el('div', { className: 'field join-spectator-field' });
    const spectatorInput = el('input', {
      className: 'join-spectator-checkbox',
      attrs: {
        id: 'join-as-spectator',
        name: 'asSpectator',
        type: 'checkbox',
      },
    });
    spectatorInput.checked = this.joinAsSpectator;
    const spectatorLabel = el(
      'label',
      {
        className: 'join-spectator-label',
        attrs: { for: 'join-as-spectator' },
      },
      spectatorInput,
      el('span', { text: 'Join as Spectator' }),
    );
    const spectatorHint = el('p', {
      className: 'field-hint join-spectator-hint',
      text: 'Watch without taking a player slot. If all player slots are full or the match is already live, you will automatically join as a spectator.',
    });
    spectatorGroup.append(spectatorLabel, spectatorHint);

    const submitBtn = el('button', {
      className: 'btn btn-primary btn-lg',
      text: this.busy
        ? this.joinAsSpectator
          ? 'Joining as Spectator…'
          : 'Joining Room…'
        : this.joinAsSpectator
          ? 'Join as Spectator'
          : 'Join Room',
      attrs: { type: 'submit', ...(this.busy ? { disabled: '' } : {}) },
    });

    spectatorInput.addEventListener('change', () => {
      this.joinAsSpectator = spectatorInput.checked;
      if (!this.busy) {
        submitBtn.textContent = this.joinAsSpectator
          ? 'Join as Spectator'
          : 'Join Room';
      }
    });

    form.append(roomGroup, passcodeGroup, nameGroup, spectatorGroup, submitBtn);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (this.busy) return;

      this.joinRoomId = roomInput.value;
      this.joinPasscode = passcodeInput.value;
      this.displayName = nameInput.value;

      const roomId = roomInput.value.trim();
      const passcode = passcodeInput.value;
      const displayName = nameInput.value.trim();

      if (!roomId) {
        this.errorMessage = 'Please enter a Room ID.';
        this.render();
        document.getElementById('join-room-id')?.focus();
        return;
      }
      if (!displayName) {
        this.errorMessage = 'Please enter your in-game name.';
        this.render();
        document.getElementById('join-display-name')?.focus();
        return;
      }

      this.busy = true;
      this.errorMessage = '';
      submitBtn.disabled = true;
      submitBtn.textContent = this.joinAsSpectator
        ? 'Joining as Spectator…'
        : 'Joining Room…';

      try {
        const joined = await joinRoom({
          roomId,
          passcode,
          displayName,
          asSpectator: this.joinAsSpectator,
        });
        savePlayerName(displayName);
        this.busy = false;
        this.props.onEnterRoom(
          {
            roomId,
            memberId: joined.memberId,
            token: joined.joinToken,
            displayName,
          },
          joined.state,
        );
      } catch (err) {
        this.busy = false;
        if (
          err instanceof ApiError &&
          (err.status === 401 || err.code === 'INVALID_PASSCODE')
        ) {
          this.joinPasscode = '';
          this.errorMessage = err.message;
          this.render();
          document.getElementById('join-passcode')?.focus();
          return;
        }
        this.errorMessage =
          err instanceof ApiError || err instanceof Error
            ? err.message
            : 'Failed to join room';
        this.render();
      }
    });

    return form;
  }
}
