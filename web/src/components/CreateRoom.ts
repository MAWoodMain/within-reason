import { isDesktopClient } from '../desktop.js';
import {
  TD_DIFFICULTIES,
  TD_LAYOUTS,
  SKYFAIR_OPTIONS,
  SKYFAIR_UNITS,
  TD_VERSUS_LOCKED_OPTIONS,
  tdMapForLayout,
  TD_WAVE_PRESETS,
  type RoomState,
  type TdDifficultyId,
  type TdLayoutId,
  type TdVariant,
  type TdWavePresetId,
} from '@within-reason/shared';

import {
  type CreateCustomRoomBotInput,
  ApiError,
  createCustomRoom,
  createRoom,
  joinRoom,
  loginHost,
  logoutAuth,
} from '../api.js';
import {
  getSavedPlayerName,
  savePlayerName,
} from '../cookies.js';
import { getTdDifficultyInfo, MOBA_MAP_NAME } from '../customLobbyLogic.js';
import { clearChildren, el } from '../dom.js';
import { SIMULATION_FPS } from '../rosterLogic.js';
import { buildLauncherDownloadBox } from './LauncherDownloadBox.js';

export interface AuthSession {
  roomId: string;
  memberId: string;
  token?: string;
  displayName: string;
}

export interface CreateRoomProps {
  initialInviteRoomId: string | null;
  initialHostAuthenticated?: boolean;
  initialErrorMessage?: string;
  focusPasscodeOnMount?: boolean;
  modalMode?: boolean;
  playerName?: string;
  fixedName?: boolean;
  onClose?: () => void;
  onHostAuthChanged?: (authenticated: boolean) => void;
  onEnterRoom: (session: AuthSession, initialState: RoomState) => void;
}

type EntryMode = 'host' | 'join';
type HostMode = 'custom' | 'moba' | 'td' | 'resume';
type MobaQuickSetup = '1v1_bot' | '3v3' | '5v5' | 'open';
type MobaCommanderMode = 'standard' | 'hero_only';
type ReplaySourceMode = 'file' | 'url';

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
  private customTitle = '';
  private mobaTitle = '';
  private mobaSetup: MobaQuickSetup = '1v1_bot';
  private mobaCommanderMode: MobaCommanderMode = 'hero_only';
  private tdTitle = '';
  private resumeTitle = '';
  private tdSkyfair = false;
  private tdVariant: TdVariant = 'coop';
  private tdSabotage = false;
  private tdLayout: TdLayoutId = 'serpentine';
  private tdDifficulty: TdDifficultyId = 'normal';
  private tdWavePreset: TdWavePresetId = 'standard_30';
  private hostSecret = '';
  private hostPasscode = '';
  private hostName = '';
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
    this.entryMode = props.modalMode
      ? 'host'
      : props.initialInviteRoomId
        ? 'join'
        : 'host';
    this.hostAuthenticated = Boolean(props.initialHostAuthenticated);
    this.joinRoomId = props.initialInviteRoomId ?? '';
    const savedName = props.playerName ?? getSavedPlayerName();
    this.displayName = savedName;
    this.hostName = savedName;
    this.joinPasscode = '';
    this.hostPasscode = '';
    this.errorMessage = props.initialErrorMessage ?? '';
    this.shouldFocusPasscodeOnMount = Boolean(props.focusPasscodeOnMount);
    this.render();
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
          ? this.hostMode === 'custom'
            ? 'Create Standard Lobby'
            : this.hostMode === 'moba'
              ? 'Create MOBA Match'
              : this.hostMode === 'td'
                ? 'Create Tower Defense Match'
                : 'Create Resume Room'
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
        className: 'segmented-tabs host-mode-tabs',
        attrs: { role: 'tablist', 'aria-label': 'Host game type' },
      });

      const tabSpecs: Array<{
        mode: HostMode;
        label: string;
        extraClass?: string;
        badge?: string;
      }> = [
        { mode: 'custom', label: 'Standard' },
        {
          mode: 'moba',
          label: 'MOBA (Rift)',
          extraClass: 'host-tab-moba',
          badge: '5v5',
        },
        {
          mode: 'td',
          label: 'Tower Defense',
          extraClass: 'host-tab-td',
          badge: 'CO-OP / VERSUS',
        },
        { mode: 'resume', label: 'Resume Replay' },
      ];

      const activateHostMode = (mode: HostMode, focusTab = false) => {
        if (this.busy) return;
        const changed = this.hostMode !== mode;
        this.hostMode = mode;
        if (changed) {
          this.errorMessage = '';
          this.render();
        }
        if (focusTab) {
          this.root
            .querySelector<HTMLButtonElement>(`[data-host-mode-tab="${mode}"]`)
            ?.focus();
        }
      };

      tabSpecs.forEach((spec, idx) => {
        const isSelected = this.hostMode === spec.mode;
        const btn = el(
          'button',
          {
            className: `segmented-tab ${spec.extraClass ?? ''} ${isSelected ? 'is-active' : ''}`.trim(),
            attrs: {
              type: 'button',
              role: 'tab',
              'aria-selected': String(isSelected),
              tabindex: isSelected ? '0' : '-1',
              'data-host-mode-tab': spec.mode,
            },
          },
          el('span', { className: 'host-tab-label', text: spec.label }),
          spec.badge
            ? el('span', { className: 'host-tab-badge', text: spec.badge })
            : null,
        );
        btn.addEventListener('click', () => {
          activateHostMode(spec.mode, false);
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
            activateHostMode(tabSpecs[nextIdx].mode, true);
          }
        });
        hostModeTabs.append(btn);
      });

      const activeHostForm =
        this.hostMode === 'custom'
          ? this.buildCustomHostForm()
          : this.hostMode === 'moba'
            ? this.buildMobaHostForm()
            : this.hostMode === 'td'
              ? this.buildTdHostForm()
              : this.buildHostForm();

      card.append(hostModeTabs, activeHostForm);
      if (isModal || isDesktopClient()) {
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

  private buildCustomHostForm(): HTMLFormElement {
    const form = el('form', {
      className: 'stack-form',
      attrs: { 'aria-labelledby': this.headingId, novalidate: '' },
    });

    const titleGroup = el('div', { className: 'field' });
    titleGroup.append(
      el('label', {
        className: 'field-label',
        text: 'Room Title (optional)',
        attrs: { for: 'custom-room-title' },
      }),
    );
    const titleInput = el('input', {
      className: 'input',
      attrs: {
        id: 'custom-room-title',
        name: 'title',
        type: 'text',
        maxlength: '64',
        placeholder: 'Thursday Night BAR',
        enterkeyhint: 'next',
      },
    });
    titleInput.value = this.customTitle;
    titleInput.addEventListener('input', () => {
      this.customTitle = titleInput.value;
    });
    titleGroup.append(titleInput);

    const row = el('div', { className: 'field-row' });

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
        enterkeyhint: 'next',
      },
    });
    passcodeInput.value = this.hostPasscode;
    passcodeInput.addEventListener('input', () => {
      this.hostPasscode = passcodeInput.value;
      passcodeInput.removeAttribute('aria-invalid');
    });
    passcodeGroup.append(passcodeInput);

    const nameGroup = el('div', { className: 'field' });
    nameGroup.append(
      el('label', {
        className: 'field-label',
        text: 'Player Name',
        attrs: { for: 'host-name-input' },
      }),
    );
    const hostNameInput = el('input', {
      className: 'input',
      attrs: {
        id: 'host-name-input',
        name: 'hostName',
        type: 'text',
        maxlength: '32',
        placeholder: 'Host',
        autocomplete: 'nickname',
        enterkeyhint: 'done',
      },
    });
    hostNameInput.readOnly = !!this.props.fixedName;
    hostNameInput.value = this.hostName;
    hostNameInput.addEventListener('input', () => {
      this.hostName = hostNameInput.value;
    });
    nameGroup.append(hostNameInput);
    row.append(passcodeGroup, nameGroup);

    const defaultMapHint = el('p', {
      className: 'field-hint',
      text: 'Starts on Supreme Isthmus v2.1 — browse and change maps inside the lobby.',
    });

    const submitBtn = el('button', {
      className: 'btn btn-primary btn-lg',
      text: this.busy ? 'Creating Lobby…' : 'Create Standard Lobby',
      attrs: { type: 'submit', ...(this.busy ? { disabled: '' } : {}) },
    });

    form.append(titleGroup, row, defaultMapHint, submitBtn);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (this.busy) return;

      this.customTitle = titleInput.value;
      this.hostPasscode = passcodeInput.value;
      this.hostName = hostNameInput.value;

      const passcode = passcodeInput.value;
      const hostName = hostNameInput.value.trim();

      this.busy = true;
      this.errorMessage = '';
      submitBtn.disabled = true;
      submitBtn.textContent = 'Creating Lobby…';

      try {
        const created = await createCustomRoom({
          passcode,
          hostName: hostName || undefined,
          title: this.customTitle.trim() || undefined,
        });

        if (hostName) {
          savePlayerName(hostName);
        }
        this.busy = false;
        this.props.onEnterRoom(
          {
            roomId: created.roomId,
            memberId: created.memberId,
            token: created.hostToken,
            displayName: hostName || 'Host',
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
            : 'Failed to create standard lobby';
        this.render();
      }
    });

    return form;
  }

  private buildMobaHostForm(): HTMLFormElement {
    const form = el('form', {
      className: 'stack-form moba-host-form',
      attrs: { 'aria-labelledby': this.headingId, novalidate: '' },
    });

    const heroCard = el(
      'article',
      { className: 'moba-hero-card' },
      el(
        'header',
        { className: 'moba-hero-header' },
        el(
          'div',
          { className: 'moba-hero-title-wrap' },
          el('h3', {
            className: 'moba-hero-title',
            text: "Summoner's Rift MOBA Mode",
          }),
          el('span', {
            className: 'moba-hero-badge',
            text: `${MOBA_MAP_NAME} • Up to 5v5`,
          }),
        ),
      ),
      el('p', {
        className: 'moba-hero-desc',
        text: '3 Lanes • 22 Turrets • 6 Inhibitors • Neutral Jungle • Dragon & Baron • Fountain Respawn',
      }),
      el(
        'div',
        { className: 'moba-spec-strip', attrs: { 'aria-label': 'Match highlights' } },
        el('span', { className: 'moba-spec-chip is-blue', text: 'Blue Side (SW)' }),
        el('span', { className: 'moba-spec-chip is-red', text: 'Red Side (NE)' }),
        el('span', { className: 'moba-spec-chip', text: 'Hidden Minion Factions' }),
        el('span', { className: 'moba-spec-chip', text: 'Destroy Enemy Nexus' }),
      ),
    );

    const titleGroup = el('div', { className: 'field' });
    titleGroup.append(
      el('label', {
        className: 'field-label',
        text: 'Match Title (optional)',
        attrs: { for: 'moba-room-title' },
      }),
    );
    const titleInput = el('input', {
      className: 'input',
      attrs: {
        id: 'moba-room-title',
        name: 'title',
        type: 'text',
        maxlength: '64',
        placeholder: "Summoner's Rift MOBA",
      },
    });
    titleInput.value = this.mobaTitle;
    titleInput.addEventListener('input', () => {
      this.mobaTitle = titleInput.value;
    });
    titleGroup.append(titleInput);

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

    const row = el('div', { className: 'field-row' });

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

    const nameGroup = el('div', { className: 'field' });
    nameGroup.append(
      el('label', {
        className: 'field-label',
        text: 'Host Display Name',
        attrs: { for: 'host-name-input' },
      }),
    );
    const hostNameInput = el('input', {
      className: 'input',
      attrs: {
        id: 'host-name-input',
        name: 'hostName',
        type: 'text',
        maxlength: '32',
        placeholder: 'Host',
        autocomplete: 'nickname',
      },
    });
    hostNameInput.readOnly = !!this.props.fixedName;
    hostNameInput.value = this.hostName;
    hostNameInput.addEventListener('input', () => {
      this.hostName = hostNameInput.value;
    });
    nameGroup.append(hostNameInput);
    row.append(passcodeGroup, nameGroup);

    const submitBtn = el('button', {
      className: 'btn btn-primary btn-lg moba-submit-btn',
      text: this.busy ? 'Creating MOBA Lobby…' : 'Create MOBA Lobby',
      attrs: { type: 'submit', ...(this.busy ? { disabled: '' } : {}) },
    });

    form.append(heroCard, titleGroup, setupFieldset, cmdFieldset, row, submitBtn);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (this.busy) return;

      this.mobaTitle = titleInput.value;
      this.hostPasscode = passcodeInput.value;
      this.hostName = hostNameInput.value;

      const passcode = passcodeInput.value;
      const hostName = hostNameInput.value.trim();

      const bots = buildMobaQuickBots(this.mobaSetup);

      this.busy = true;
      this.errorMessage = '';
      submitBtn.disabled = true;
      submitBtn.textContent = 'Creating MOBA Lobby…';

      try {
        const created = await createCustomRoom({
          passcode,
          hostName: hostName || undefined,
          title: this.mobaTitle.trim() || "Summoner's Rift MOBA",
          mapName: MOBA_MAP_NAME,
          gameMode: 'moba',
          modOptions: {
            moba_commander_mode: this.mobaCommanderMode,
          },
          ...(bots.length > 0 ? { bots } : {}),
        });

        if (hostName) {
          savePlayerName(hostName);
        }
        this.busy = false;
        this.props.onEnterRoom(
          {
            roomId: created.roomId,
            memberId: created.memberId,
            token: created.hostToken,
            displayName: hostName || 'Host',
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

    return form;
  }

  private buildTdHostForm(): HTMLFormElement {
    const form = el('form', {
      className: 'stack-form td-host-form',
      attrs: { 'aria-labelledby': this.headingId, novalidate: '' },
    });

    const versus = this.tdVariant === 'versus';
    const layoutId = versus ? TD_VERSUS_LOCKED_OPTIONS.td_layout : this.tdLayout;
    const modeName = versus ? 'Versus' : 'Co-op';
    const variantPicker = el('select', {
      className: 'input',
      attrs: { id: 'td-variant', name: 'tdVariant' },
    }, el('option', { attrs: { value: 'coop' }, text: 'Co-op' }),
    el('option', { attrs: { value: 'versus' }, text: 'Versus' }));
    variantPicker.value = this.tdVariant;
    variantPicker.addEventListener('change', () => {
      this.tdVariant = variantPicker.value === 'versus' ? 'versus' : 'coop';
      this.render();
    });
    const variantGroup = el('div', { className: 'field' },
      el('label', { className: 'field-label', attrs: { for: 'td-variant' }, text: 'Tower Defense Variant' }),
      variantPicker,
    );
    if (versus) {
      const sabotage = el('input', { attrs: { type: 'checkbox', name: 'tdSabotage' } });
      sabotage.checked = this.tdSabotage;
      sabotage.addEventListener('change', () => { this.tdSabotage = sabotage.checked; });
      variantGroup.append(
        el('label', {}, sabotage, ' Allow sabotage'),
        el('p', { className: 'field-hint', text: 'Spend tower metal during prep to send extra creeps to another lane.' }),
      );
    }
    const mapBadge = el('span', {
      className: 'td-hero-badge',
      text: `${tdMapForLayout(layoutId).name} • ${modeName}`,
    });
    const heroCard = el(
      'article',
      { className: 'td-hero-card' },
      el(
        'header',
        { className: 'td-hero-header' },
        el(
          'div',
          { className: 'td-hero-title-wrap' },
          el('h3', {
            className: 'td-hero-title',
            text: `${modeName} Tower Defense`,
          }),
          mapBadge,
        ),
      ),
      el('p', {
        className: 'td-hero-desc',
        text: versus
          ? '2–4 players defend their own lanes with separate metal and lives. Survive endless waves to be the last player standing.'
          : 'Five layouts • Shared defenses • Tower ranks and abilities',
      }),
      el(
        'div',
        { className: 'td-spec-strip', attrs: { 'aria-label': 'Match highlights' } },
        el('span', { className: 'td-spec-chip is-accent', text: versus ? 'Endless • Timed Prep' : 'Shared Co-op Metal' }),
        el('span', { className: 'td-spec-chip', text: '14 Built-in Towers' }),
        el('span', { className: 'td-spec-chip', text: 'EMP & Juno Pulse' }),
        versus ? null : el('span', { className: 'td-spec-chip', text: 'Custom TD Packs' }),
      ),
    );

    const titleGroup = el('div', { className: 'field' });
    titleGroup.append(
      el('label', {
        className: 'field-label',
        text: 'Match Title (optional)',
        attrs: { for: 'td-room-title' },
      }),
    );
    const titleInput = el('input', {
      className: 'input',
      attrs: {
        id: 'td-room-title',
        name: 'title',
        type: 'text',
        maxlength: '64',
        placeholder: `${modeName} Tower Defense`,
      },
    });
    titleInput.value = this.tdTitle;
    titleInput.addEventListener('input', () => {
      this.tdTitle = titleInput.value;
    });
    titleGroup.append(titleInput);

    // Arena Layout selector
    const layoutFieldset = el(
      'fieldset',
      { className: 'fieldset td-fieldset' },
      el('legend', { className: 'field-label', text: 'Arena Track Layout' }),
    );
    const layoutGrid = el('div', { className: 'td-choice-grid' });
    for (const layout of TD_LAYOUTS) {
      const radio = el('input', {
        className: 'td-choice-radio',
        attrs: {
          type: 'radio',
          name: 'tdLayout',
          value: layout.id,
          ...(this.tdLayout === layout.id ? { checked: '' } : {}),
        },
      });
      radio.checked = this.tdLayout === layout.id;
      radio.addEventListener('change', () => {
        if (radio.checked) {
          this.tdLayout = layout.id;
          mapBadge.textContent = `${tdMapForLayout(layout.id).name} • Co-op`;
        }
      });
      layoutGrid.append(
        el(
          'label',
          { className: 'td-choice-card' },
          radio,
          el(
            'span',
            { className: 'td-choice-content' },
            el('strong', { className: 'td-choice-title', text: layout.name }),
            el('span', { className: 'td-choice-desc', text: layout.description }),
          ),
        ),
      );
    }
    layoutFieldset.append(layoutGrid);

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

    const row = el('div', { className: 'field-row' });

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

    const nameGroup = el('div', { className: 'field' });
    nameGroup.append(
      el('label', {
        className: 'field-label',
        text: 'Host Display Name',
        attrs: { for: 'host-name-input' },
      }),
    );
    const hostNameInput = el('input', {
      className: 'input',
      attrs: {
        id: 'host-name-input',
        name: 'hostName',
        type: 'text',
        maxlength: '32',
        placeholder: 'Host',
        autocomplete: 'nickname',
      },
    });
    hostNameInput.readOnly = !!this.props.fixedName;
    hostNameInput.value = this.hostName;
    hostNameInput.addEventListener('input', () => {
      this.hostName = hostNameInput.value;
    });
    nameGroup.append(hostNameInput);
    row.append(passcodeGroup, nameGroup);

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
            ? 'Pop splitting parade floats with six fairground defenses. Quick 15 on Whaletail Pier.'
            : 'Defend Serpentine with 14 BAR towers across 30 waves.' }),
        ),
      );
      button.addEventListener('click', () => {
        this.tdSkyfair = skyfair;
        this.tdLayout = skyfair ? 'whaletail_pier' : 'serpentine';
        this.tdWavePreset = skyfair ? 'quick_15' : 'standard_30';
        this.tdDifficulty = 'normal';
        this.render();
      });
      packs.append(button);
    }
    form.append(
      heroCard,
      variantGroup,
    );
    if (!versus) form.append(packs);
    form.append(titleGroup);
    if (!versus) form.append(layoutFieldset, waveFieldset);
    form.append(
      diffFieldset,
      row,
      submitBtn,
    );

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (this.busy) return;

      this.tdTitle = titleInput.value;
      this.hostPasscode = passcodeInput.value;
      this.hostName = hostNameInput.value;

      const passcode = passcodeInput.value;
      const hostName = hostNameInput.value.trim();

      const diffInfo = getTdDifficultyInfo(this.tdDifficulty);
      const skyfair = !versus && this.tdSkyfair;

      this.busy = true;
      this.errorMessage = '';
      submitBtn.disabled = true;
      submitBtn.textContent = 'Creating TD Lobby…';

      try {
        const created = await createCustomRoom({
          passcode,
          hostName: hostName || undefined,
          title: this.tdTitle.trim() || (skyfair ? 'Skyfair' : undefined),
          mapName: tdMapForLayout(layoutId).name,
          gameMode: 'td',
          ...(skyfair ? { enabledCustomUnits: SKYFAIR_UNITS } : {}),
          modOptions: {
            ...(skyfair ? SKYFAIR_OPTIONS : {}),
            td_layout: this.tdLayout,
            td_difficulty: this.tdDifficulty,
            td_wave_preset: this.tdWavePreset,
            td_start_metal: String(diffInfo.startMetal),
            td_lives: String(diffInfo.lives),
            ...(versus ? {
              ...TD_VERSUS_LOCKED_OPTIONS,
              td_variant: 'versus',
              td_sabotage: this.tdSabotage ? '1' : '0',
            } : {}),
          },
        });

        if (hostName) {
          savePlayerName(hostName);
        }
        this.busy = false;
        this.props.onEnterRoom(
          {
            roomId: created.roomId,
            memberId: created.memberId,
            token: created.hostToken,
            displayName: hostName || 'Host',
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

    return form;
  }

  private buildHostForm(): HTMLFormElement {
    const form = el('form', {
      className: 'stack-form',
      attrs: { 'aria-labelledby': this.headingId, novalidate: '' },
    });

    const titleGroup = el('div', { className: 'field' });
    titleGroup.append(
      el('label', {
        className: 'field-label',
        text: 'Room Title (optional)',
        attrs: { for: 'resume-room-title' },
      }),
    );
    const titleInput = el('input', {
      className: 'input',
      attrs: {
        id: 'resume-room-title',
        name: 'title',
        type: 'text',
        maxlength: '64',
        placeholder: 'Replay Resume Match',
      },
    });
    titleInput.value = this.resumeTitle;
    titleInput.addEventListener('input', () => {
      this.resumeTitle = titleInput.value;
    });
    titleGroup.append(titleInput);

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
    const row = el('div', { className: 'field-row' });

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

    const nameGroup = el('div', { className: 'field' });
    nameGroup.append(
      el('label', {
        className: 'field-label',
        text: 'Player Name',
        attrs: { for: 'host-name-input' },
      }),
    );
    const hostNameInput = el('input', {
      className: 'input',
      attrs: {
        id: 'host-name-input',
        name: 'hostName',
        type: 'text',
        maxlength: '32',
        placeholder: 'Host',
        autocomplete: 'nickname',
      },
    });
    hostNameInput.readOnly = !!this.props.fixedName;
    hostNameInput.value = this.hostName;
    hostNameInput.addEventListener('input', () => {
      this.hostName = hostNameInput.value;
    });
    nameGroup.append(hostNameInput);
    row.append(passcodeGroup, nameGroup);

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

    form.append(titleGroup, sourceFieldset, row, startTimeGroup, submitBtn);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (this.busy) return;

      this.resumeTitle = titleInput.value;
      this.hostPasscode = passcodeInput.value;
      this.hostName = hostNameInput.value;
      this.initialMinute = initialMinInput.value;
      if (urlInput) {
        this.replayUrl = urlInput.value;
      }

      const passcode = passcodeInput.value;
      const hostName = hostNameInput.value.trim();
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
                passcode,
                title: this.resumeTitle.trim() || undefined,
                hostName: hostName || undefined,
                targetFrame,
              })
            : await createRoom({
                replayUrl: urlInput!.value.trim(),
                passcode,
                title: this.resumeTitle.trim() || undefined,
                hostName: hostName || undefined,
                targetFrame,
              });

        if (hostName) {
          savePlayerName(hostName);
        }
        this.busy = false;
        this.props.onEnterRoom(
          {
            roomId: created.roomId,
            memberId: created.memberId,
            token: created.hostToken,
            displayName: hostName || 'Host',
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

    return form;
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
