import type { RoomState } from '@bar-resume/shared';

import { ApiError, createRoomWithFile, createRoomWithUrl, joinRoom } from '../api.js';
import { clearChildren, el } from '../dom.js';
import { SIMULATION_FPS } from '../rosterLogic.js';

export interface AuthSession {
  roomId: string;
  memberId: string;
  token: string;
  isHost: boolean;
  displayName: string;
}

export interface CreateRoomProps {
  initialInviteRoomId: string | null;
  onEnterRoom: (session: AuthSession, initialState: RoomState) => void;
}

type EntryMode = 'host' | 'join';
type ReplaySourceMode = 'file' | 'url';

export class CreateRoomView {
  private readonly root: HTMLElement;
  private readonly props: CreateRoomProps;
  private entryMode: EntryMode;
  private sourceMode: ReplaySourceMode = 'file';
  private selectedFile: File | null = null;
  private replayUrl = '';
  private hostSecret = '';
  private hostPasscode = '';
  private hostName = '';
  private initialMinute = '';
  private joinRoomId = '';
  private joinPasscode = '';
  private displayName = '';
  private busy = false;
  private errorMessage = '';

  constructor(root: HTMLElement, props: CreateRoomProps) {
    this.root = root;
    this.props = props;
    this.entryMode = props.initialInviteRoomId ? 'join' : 'host';
    this.joinRoomId = props.initialInviteRoomId ?? '';
    this.render();
  }

  setInviteRoomId(roomId: string | null): void {
    if (roomId) {
      this.entryMode = 'join';
      this.joinRoomId = roomId;
      this.errorMessage = '';
      this.render();
    }
  }

  private render(): void {
    clearChildren(this.root);

    const card = el('section', {
      className: 'panel entry-panel',
      attrs: { 'aria-labelledby': 'entry-heading' },
    });

    const header = el('div', { className: 'entry-header' },
      el('h2', {
        className: 'panel-title',
        text: this.entryMode === 'host' ? 'Create Resume Room' : 'Join Resume Room',
        attrs: { id: 'entry-heading' },
      }),
      el('p', {
        className: 'panel-subtitle',
        text:
          this.entryMode === 'host'
            ? 'Upload a .sdfz replay or paste a replay URL, choose a room passcode, and invite your squad.'
            : 'Enter the room ID, passcode, and your in-game player name to claim a slot.',
      }),
    );

    const modeTabs = el('div', {
      className: 'segmented-tabs',
      attrs: { role: 'tablist', 'aria-label': 'Lobby entry mode' },
    });

    const hostTab = el('button', {
      className: `segmented-tab ${this.entryMode === 'host' ? 'is-active' : ''}`,
      text: 'Host a Replay',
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
    card.append(header, modeTabs);

    if (this.errorMessage) {
      card.append(
        el(
          'div',
          { className: 'alert-banner is-error', attrs: { role: 'alert' } },
          el('span', { text: this.errorMessage }),
        ),
      );
    }

    if (this.entryMode === 'host') {
      card.append(this.buildHostForm());
    } else {
      card.append(this.buildJoinForm());
    }

    this.root.append(card);
  }

  private buildHostForm(): HTMLFormElement {
    const form = el('form', {
      className: 'stack-form',
      attrs: { 'aria-labelledby': 'entry-heading', novalidate: '' },
    });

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
        this.render();
      }
    });
    urlRadio.addEventListener('change', () => {
      if (urlRadio.checked) {
        this.sourceMode = 'url';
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
          : 'Choose a .sdfz replay file or drag and drop it here',
      });
      label.append(
        el('strong', { text: this.selectedFile ? 'Selected replay:' : 'Select .sdfz replay' }),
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
    } else {
      const urlGroup = el('div', { className: 'field' });
      urlGroup.append(
        el('label', {
          className: 'field-label',
          text: 'Replay URL (https://)',
          attrs: { for: 'replay-url-input' },
        }),
        el('span', {
          className: 'field-hint',
          text: 'Paste a https://bar-rts.com/replays/<id> page link directly, or a direct HTTPS link to a .sdfz file.',
          attrs: { id: 'replay-url-hint' },
        }),
      );
      urlInput = el('input', {
        className: 'input',
        attrs: {
          id: 'replay-url-input',
          name: 'replayUrl',
          type: 'url',
          placeholder: 'https://bar-rts.com/replays/...',
          'aria-describedby': 'replay-url-hint',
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

    // Host Secret
    const secretGroup = el('div', { className: 'field' });
    secretGroup.append(
      el('label', {
        className: 'field-label',
        text: 'Host Secret',
        attrs: { for: 'host-secret-input' },
      }),
      el('span', {
        className: 'field-hint',
        text: 'Printed in the server startup log (or set via BAR_RESUME_HOST_SECRET).',
        attrs: { id: 'host-secret-hint' },
      }),
    );
    const secretInput = el('input', {
      className: 'input',
      attrs: {
        id: 'host-secret-input',
        name: 'hostSecret',
        type: 'password',
        autocomplete: 'current-password',
        'aria-describedby': 'host-secret-hint',
        required: '',
      },
    });
    secretInput.value = this.hostSecret;
    secretInput.addEventListener('input', () => {
      this.hostSecret = secretInput.value;
    });
    secretGroup.append(secretInput);

    // Two-column grid for Passcode & Host Display Name
    const row = el('div', { className: 'field-row' });

    const passcodeGroup = el('div', { className: 'field' });
    passcodeGroup.append(
      el('label', {
        className: 'field-label',
        text: 'Room Passcode',
        attrs: { for: 'host-passcode-input' },
      }),
      el('span', {
        className: 'field-hint',
        text: 'Shared with players joining your room.',
        attrs: { id: 'host-passcode-hint' },
      }),
    );
    const passcodeInput = el('input', {
      className: 'input',
      attrs: {
        id: 'host-passcode-input',
        name: 'passcode',
        type: 'text',
        autocomplete: 'off',
        autocorrect: 'off',
        autocapitalize: 'none',
        spellcheck: 'false',
        'aria-describedby': 'host-passcode-hint',
        required: '',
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
        text: 'Your In-Game Name',
        attrs: { for: 'host-name-input' },
      }),
      el('span', {
        className: 'field-hint',
        text: 'Used when you claim a slot (optional, defaults to Host).',
        attrs: { id: 'host-name-hint' },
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
        'aria-describedby': 'host-name-hint',
      },
    });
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
        text: 'Initial Resume Minute (optional)',
        attrs: { for: 'initial-minute-input' },
      }),
      el('span', {
        className: 'field-hint',
        text: 'Leave blank to start at the midpoint of the replay; you can adjust anytime in the lobby.',
        attrs: { id: 'initial-minute-hint' },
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
        'aria-describedby': 'initial-minute-hint',
      },
    });
    initialMinInput.value = this.initialMinute;
    initialMinInput.addEventListener('input', () => {
      this.initialMinute = initialMinInput.value;
    });
    startTimeGroup.append(initialMinInput);

    const submitBtn = el('button', {
      className: 'btn btn-primary btn-lg',
      text: this.busy ? 'Analyzing Replay…' : 'Create Room & Analyze Replay',
      attrs: { type: 'submit', ...(this.busy ? { disabled: '' } : {}) },
    });

    form.append(sourceFieldset, secretGroup, row, startTimeGroup, submitBtn);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (this.busy) return;

      this.hostSecret = secretInput.value;
      this.hostPasscode = passcodeInput.value;
      this.hostName = hostNameInput.value;
      this.initialMinute = initialMinInput.value;
      if (urlInput) {
        this.replayUrl = urlInput.value;
      }

      const hostSecret = secretInput.value.trim();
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
      if (!hostSecret) {
        this.errorMessage = 'Host secret is required.';
        this.render();
        document.getElementById('host-secret-input')?.focus();
        return;
      }
      if (!passcode.trim()) {
        this.errorMessage = 'Room passcode must be non-empty.';
        this.render();
        document.getElementById('host-passcode-input')?.focus();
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
      submitBtn.textContent = 'Analyzing Replay…';

      try {
        const created =
          this.sourceMode === 'file'
            ? await createRoomWithFile({
                hostSecret,
                file: this.selectedFile!,
                passcode,
                hostName: hostName || undefined,
                targetFrame,
              })
            : await createRoomWithUrl({
                hostSecret,
                replayUrl: urlInput!.value.trim(),
                passcode,
                hostName: hostName || undefined,
                targetFrame,
              });

        this.busy = false;
        this.props.onEnterRoom(
          {
            roomId: created.roomId,
            memberId: created.memberId,
            token: created.hostToken,
            isHost: true,
            displayName: hostName || 'Host',
          },
          created.state,
        );
      } catch (err) {
        this.busy = false;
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
      attrs: { 'aria-labelledby': 'entry-heading', novalidate: '' },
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
        text: 'Your In-Game Name',
        attrs: { for: 'join-display-name' },
      }),
      el('span', {
        className: 'field-hint',
        text: 'Shown in the lobby and used in-game (max 32 chars).',
        attrs: { id: 'join-name-hint' },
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
        'aria-describedby': 'join-name-hint',
        required: '',
      },
    });
    nameInput.value = this.displayName;
    nameInput.addEventListener('input', () => {
      this.displayName = nameInput.value;
    });
    nameGroup.append(nameInput);

    const submitBtn = el('button', {
      className: 'btn btn-primary btn-lg',
      text: this.busy ? 'Joining Room…' : 'Join Lobby',
      attrs: { type: 'submit', ...(this.busy ? { disabled: '' } : {}) },
    });

    form.append(roomGroup, passcodeGroup, nameGroup, submitBtn);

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
      if (!passcode.trim()) {
        this.errorMessage = 'Please enter the room passcode.';
        this.render();
        document.getElementById('join-passcode')?.focus();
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
      submitBtn.textContent = 'Joining Room…';

      try {
        const joined = await joinRoom({ roomId, passcode, displayName });
        this.busy = false;
        this.props.onEnterRoom(
          {
            roomId,
            memberId: joined.memberId,
            token: joined.joinToken,
            isHost: false,
            displayName,
          },
          joined.state,
        );
      } catch (err) {
        this.busy = false;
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
