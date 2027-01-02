import './create-room.css';
import type { RoomState } from '@within-reason/shared';
import { createHostForms, HOST_HEADINGS, hostTabs, type HostMode, type HostForm } from '../features/modes/hostForms.js';
import {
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
import { clearChildren, el } from '../dom.js';
import { wireTablistKeyboard } from '../features/lobby/tablist.js';
import { SIMULATION_FPS } from '../rosterLogic.js';
import { buildLauncherDownloadBox } from './LauncherDownloadBox.js';
import { lobbyCover } from './LobbyCover.js';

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
type ReplaySourceMode = 'file' | 'url';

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
  private readonly forms: ReturnType<typeof createHostForms>;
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
    this.forms = createHostForms(props.campaignProgress);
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

  updateCampaignProgress(progress: Record<string, number>): void {
    this.forms.lasttoll.updateCampaignProgress(this.root, this.busy, progress);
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
      wireTablistKeyboard(modeTabs);
      card.append(modeTabs);
    }

    if (this.errorMessage) {
      card.append(
        el(
          'div',
          { className: 'alert-banner is-error', attrs: { role: 'alert', tabindex: '-1' } },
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

      hostTabs.forEach((spec) => {
        const standard = spec.mode === 'custom';
        const isSelected = this.hostMode === spec.mode;
        const btn = el(
          'button',
          {
            className: `segmented-tab host-tab-${spec.mode} ${isSelected ? 'is-active' : ''}`.trim(),
            attrs: {
              id: `host-mode-tab-${spec.mode}`,
              type: 'button',
              role: 'tab',
              'aria-selected': String(isSelected),
              'aria-controls': 'host-mode-tabpanel',
              tabindex: isSelected || (standard && this.hostMode === 'resume') ? '0' : '-1',
              'data-host-mode-tab': spec.mode,
            },
          },
          el('span', { className: 'host-tab-label', text: spec.label }),
          el('span', {
            className: 'host-tab-badge',
            text: spec.badge,
            attrs: { 'aria-hidden': 'true' },
          }),
        );
        btn.addEventListener('click', () => {
          activateHostMode(spec.mode);
        });
        (standard ? hostModeTabs : experimental).append(btn);
      });
      hostModeTabs.append(experimental);
      wireTablistKeyboard(hostModeTabs, {
        fallbackActiveIndex: 0,
        onActivate: (_tab, idx) => {
          const spec = hostTabs[idx];
          if (spec) activateHostMode(spec.mode);
        },
      });

      const modeStep = el(
        'div',
        { className: 'host-step-group host-step-mode' },
        el('div', { className: 'host-step-heading', text: '1. Choose Game Mode' }),
        hostModeTabs,
      );

      const resuming = this.hostMode === 'resume';
      const resume = el(
        'button',
        {
          className: `segmented-tab host-tab-resume${resuming ? ' is-active' : ''}`,
          attrs: {
            id: 'host-mode-tab-resume',
            type: 'button',
            'data-host-mode-tab': 'resume',
            'aria-pressed': String(resuming),
          },
        },
        el('span', { className: 'host-tab-label', text: 'Resume Replay' }),
        el('span', {
          className: 'host-tab-badge',
          text: '.sdfz',
          attrs: { 'aria-hidden': 'true' },
        }),
      );
      resume.addEventListener('click', () => activateHostMode('resume'));
      const replaySection = el('section', {
        className: 'host-replay',
        attrs: { 'aria-label': 'Continue a saved match' },
      }, el('span', { className: 'host-section-label', text: 'Continue a saved match?' }), resume);

      const tabPanel = el('div', {
        className: 'host-mode-tabpanel',
        attrs: {
          id: 'host-mode-tabpanel',
          role: 'tabpanel',
          'aria-labelledby': resuming
            ? 'host-mode-tab-resume'
            : `host-mode-tab-${this.hostMode}`,
        },
      });

      const form = el('form', {
        className: 'stack-form',
        attrs: { 'aria-labelledby': this.headingId, novalidate: '' },
      });
      form.append(modeStep, tabPanel);
      if (this.hostMode === 'resume') {
        this.appendReplayFields(form, tabPanel, replaySection);
      } else {
        this.appendCustomFields(form, tabPanel, this.forms[this.hostMode], replaySection);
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
        text: 'Lobby Name',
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
        placeholder: 'Optional custom lobby name',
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
        text: 'Lobby Passcode',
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
    return el(
      'div',
      { className: 'host-step-group host-step-details' },
      el('div', { className: 'host-step-heading', text: '2. Lobby Details (Optional)' }),
      row,
    );
  }

  private appendCustomFields(
    form: HTMLFormElement,
    tabPanel: HTMLElement,
    fields: HostForm,
    replaySection: HTMLElement,
  ): void {
    const { label, pending, failure, className } = fields.button ?? {
      label: HOST_HEADINGS[this.hostMode],
      pending: 'Creating Lobby…',
      failure: 'Failed to create lobby',
      className: '',
    };
    const submitBtn = el('button', {
      className: `btn btn-primary btn-lg ${className}`.trim(),
      text: this.busy ? pending : label,
      attrs: { type: 'submit', ...(this.busy ? { disabled: '' } : {}) },
    });
    fields.append(tabPanel, {
      submit: submitBtn,
      isBusy: () => this.busy,
      refresh: selector => {
        this.errorMessage = '';
        this.render();
        this.root.querySelector<HTMLButtonElement>(selector)?.focus();
      },
      dropHostAuth: message => this.dropHostAuth(message),
    });
    form.append(this.buildLobbyDetails(), submitBtn, replaySection);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (this.busy || submitBtn.disabled) return;
      const params = fields.params();
      if (!params) return;
      this.busy = true;
      this.errorMessage = '';
      submitBtn.disabled = true;
      submitBtn.textContent = pending;

      try {
        const created = await createCustomRoom({
          ...params,
          passcode: this.hostPasscode,
          hostName: this.hostName || undefined,
          title: this.hostTitle.trim() || params.title,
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
            : failure;
        this.render();
      }
    });
  }

  private appendReplayFields(
    form: HTMLFormElement,
    tabPanel: HTMLElement,
    replaySection: HTMLElement,
  ): void {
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
      const headingEl = el('strong', {
        text: this.selectedFile ? 'Selected:' : 'Select .sdfz replay',
      });
      const fileNameEl = el('span', {
        className: 'file-name',
        text: this.selectedFile
          ? `${this.selectedFile.name} (${(this.selectedFile.size / (1024 * 1024)).toFixed(2)} MB)`
          : 'Drop .sdfz file or click to browse',
      });
      const clearFileBtn = el('button', {
        className: 'btn btn-ghost btn-xs file-drop-clear-btn',
        text: 'Clear',
        attrs: {
          type: 'button',
          'aria-label': 'Clear selected replay file',
        },
      });
      clearFileBtn.hidden = !this.selectedFile;

      const syncSelectedFileUi = () => {
        if (this.selectedFile) {
          headingEl.textContent = 'Selected:';
          fileNameEl.textContent = `${this.selectedFile.name} (${(this.selectedFile.size / (1024 * 1024)).toFixed(2)} MB)`;
          clearFileBtn.hidden = false;
        } else {
          headingEl.textContent = 'Select .sdfz replay';
          fileNameEl.textContent = 'Drop .sdfz file or click to browse';
          clearFileBtn.hidden = true;
        }
      };

      label.append(headingEl, fileNameEl);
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
        syncSelectedFileUi();
      });
      clearFileBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.selectedFile = null;
        if (fileInput) fileInput.value = '';
        syncSelectedFileUi();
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
          syncSelectedFileUi();
        }
      });

      dropZone.append(fileInput, label, clearFileBtn);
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
      text: this.busy ? 'Analyzing…' : HOST_HEADINGS.resume,
      attrs: { type: 'submit', ...(this.busy ? { disabled: '' } : {}) },
    });

    tabPanel.append(
      lobbyCover({
        art: 'resume-replay',
        kicker: 'Replay file or BAR link',
        title: 'Resume Replay',
        description: 'Pick a moment in a recorded battle. Give friends or bots command of the armies and play out a different ending.',
      }),
      sourceFieldset,
      startTimeGroup,
    );
    form.append(this.buildLobbyDetails(), submitBtn, replaySection);

    const focusReplayError = (targetId?: string) => {
      const target = targetId ? document.getElementById(targetId) : null;
      if (target) {
        target.focus?.();
        return;
      }
      this.root.querySelector<HTMLElement>('.alert-banner')?.focus?.();
    };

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
        focusReplayError('replay-file-input');
        return;
      }
      if (this.sourceMode === 'url' && (!urlInput || !urlInput.value.trim())) {
        this.errorMessage = 'Please enter a valid HTTPS replay URL.';
        this.render();
        focusReplayError('replay-url-input');
        return;
      }
      if (rawMin.length > 0) {
        const mins = Number(rawMin);
        if (!Number.isFinite(mins) || mins < 0) {
          this.errorMessage = 'Initial resume minute must be 0 or greater.';
          this.render();
          focusReplayError('initial-minute-input');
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
        focusReplayError();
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
        text: 'Lobby Passcode (if required)',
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
