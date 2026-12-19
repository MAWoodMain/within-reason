import type {
  BarMapCatalogEntry,
  LocalReplayEntry,
  RoomState,
} from '@within-reason/shared';

import {
  type CreateCustomRoomBotInput,
  ApiError,
  createCustomRoom,
  createRoom,
  fetchMapCatalog,
  getCatalogMinimapUrl,
  joinRoom,
  listLocalReplays,
  loginHost,
  logoutAuth,
} from '../api.js';
import {
  clearSavedPasscode,
  getSavedPlayerPrefs,
  savePlayerPrefs,
} from '../cookies.js';
import {
  filterMapCatalog,
  findBestStartboxSetIndex,
  MOBA_MAP_NAME,
  startboxesSetToAllyTeams,
} from '../customLobbyLogic.js';
import { clearChildren, el } from '../dom.js';
import {
  filterLocalReplays,
  formatReplayDate,
  formatReplayFileSize,
  SIMULATION_FPS,
} from '../rosterLogic.js';
import { buildLauncherDownloadBox } from './LauncherDownloadBox.js';

export interface AuthSession {
  roomId: string;
  memberId: string;
  token: string;
  isHost: boolean;
  displayName: string;
}

export interface CreateRoomProps {
  initialInviteRoomId: string | null;
  initialHostAuthenticated?: boolean;
  initialErrorMessage?: string;
  focusPasscodeOnMount?: boolean;
  onEnterRoom: (session: AuthSession, initialState: RoomState) => void;
}

type EntryMode = 'host' | 'join';
type HostMode = 'custom' | 'moba' | 'resume';
type MobaQuickSetup = '1v1_bot' | '3v3' | '5v5' | 'open';
type MobaCommanderMode = 'standard' | 'hero_only';
type ReplaySourceMode = 'file' | 'url' | 'local';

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
  private localReplays: LocalReplayEntry[] = [];
  private localReplaysLoaded = false;
  private localReplaysLoading = false;
  private localReplaysError = '';
  private localReplayFilter = '';
  private selectedLocalReplay: string | null = null;
  private mapCatalog: BarMapCatalogEntry[] = [];
  private mapCatalogLoaded = false;
  private mapCatalogLoading = false;
  private mapCatalogError = '';
  private mapQuickFilter = '';
  private customTitle = '';
  private customMapName = 'Supreme Isthmus v2.1';
  private selectedCatalogMap: BarMapCatalogEntry | null = null;
  private mobaTitle = '';
  private mobaSetup: MobaQuickSetup = '1v1_bot';
  private mobaCommanderMode: MobaCommanderMode = 'hero_only';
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
    this.entryMode = props.initialInviteRoomId ? 'join' : 'host';
    this.hostAuthenticated = Boolean(props.initialHostAuthenticated);
    this.joinRoomId = props.initialInviteRoomId ?? '';
    const savedPrefs = getSavedPlayerPrefs();
    this.displayName = savedPrefs.displayName;
    this.hostName = savedPrefs.displayName;
    this.joinPasscode = savedPrefs.passcode;
    this.hostPasscode = savedPrefs.passcode;
    this.errorMessage = props.initialErrorMessage ?? '';
    this.shouldFocusPasscodeOnMount = Boolean(props.focusPasscodeOnMount);
    if (this.entryMode === 'host' && this.hostAuthenticated && this.hostMode === 'custom') {
      void this.loadMapCatalog();
    }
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

  private dropHostAuth(message = ''): void {
    this.hostAuthenticated = false;
    this.hostSecret = '';
    this.localReplays = [];
    this.localReplaysLoaded = false;
    this.localReplaysLoading = false;
    this.localReplaysError = '';
    this.selectedLocalReplay = null;
    this.busy = false;
    this.errorMessage = message;
    this.render();
  }

  private async handleLogout(): Promise<void> {
    if (this.busy || this.localReplaysLoading) return;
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

  private async loadLocalReplays(): Promise<void> {
    if (this.localReplaysLoading || this.busy || !this.hostAuthenticated) return;
    this.localReplaysLoading = true;
    this.localReplaysError = '';
    this.render();

    try {
      const replays = await listLocalReplays();
      this.localReplays = replays;
      this.localReplaysLoaded = true;
      this.localReplaysLoading = false;
      if (
        this.selectedLocalReplay &&
        !replays.some((r) => r.fileName === this.selectedLocalReplay)
      ) {
        this.selectedLocalReplay = null;
      }
      this.render();
    } catch (err) {
      this.localReplaysLoading = false;
      if (err instanceof ApiError && err.status === 401) {
        this.dropHostAuth(err.message);
        return;
      }
      this.localReplaysError =
        err instanceof ApiError || err instanceof Error
          ? err.message
          : 'Failed to load local replays';
      this.render();
    }
  }

  private render(): void {
    clearChildren(this.root);

    const card = el('section', {
      className: 'panel entry-panel',
      attrs: { 'aria-labelledby': 'entry-heading' },
    });

    const isHostConsole = this.entryMode === 'host' && this.hostAuthenticated;
    const headingText =
      this.entryMode === 'join'
        ? 'Join Lobby Room'
        : isHostConsole
          ? this.hostMode === 'custom'
            ? 'Create Custom Game'
            : this.hostMode === 'moba'
              ? 'Create MOBA Match'
              : 'Create Resume Room'
          : 'Host Sign-In';

    const header = el('div', {
      className: isHostConsole ? 'entry-header entry-header-row' : 'entry-header',
    },
      el('h2', {
        className: 'panel-title',
        text: headingText,
        attrs: { id: 'entry-heading' },
      }),
    );

    if (isHostConsole) {
      const signOutBtn = el('button', {
        className: 'btn btn-ghost btn-xs',
        text: 'Lock / Sign Out',
        attrs: {
          type: 'button',
          ...(this.busy || this.localReplaysLoading ? { disabled: '' } : {}),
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
        if (this.hostAuthenticated && this.hostMode === 'custom' && !this.mapCatalogLoaded) {
          void this.loadMapCatalog();
        }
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
        { mode: 'custom', label: 'New Custom Game' },
        {
          mode: 'moba',
          label: 'MOBA (Rift)',
          extraClass: 'host-tab-moba',
          badge: '5v5',
        },
        { mode: 'resume', label: 'Resume Replay' },
      ];

      const activateHostMode = (mode: HostMode, focusTab = false) => {
        if (this.busy) return;
        const changed = this.hostMode !== mode;
        this.hostMode = mode;
        if (changed) {
          this.errorMessage = '';
          if (
            mode === 'custom' &&
            !this.mapCatalogLoaded &&
            !this.mapCatalogLoading
          ) {
            void this.loadMapCatalog();
          }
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
            : this.buildHostForm();

      card.append(hostModeTabs, activeHostForm);
      this.root.append(
        card,
        buildLauncherDownloadBox({ variant: 'details', open: false }),
      );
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
      attrs: { 'aria-labelledby': 'entry-heading', novalidate: '' },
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
        if (this.hostMode === 'custom' && !this.mapCatalogLoaded) {
          void this.loadMapCatalog();
        }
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

  private async loadMapCatalog(): Promise<void> {
    if (this.mapCatalogLoading || this.mapCatalogLoaded || !this.hostAuthenticated) {
      return;
    }
    this.mapCatalogLoading = true;
    this.mapCatalogError = '';
    try {
      const res = await fetchMapCatalog();
      this.mapCatalog = Array.isArray(res.maps) ? res.maps : [];
      this.mapCatalogLoaded = true;
      this.mapCatalogLoading = false;

      if (!this.selectedCatalogMap && this.mapCatalog.length > 0) {
        const preferred =
          this.mapCatalog.find(
            (m) =>
              m.springName.toLowerCase() === 'supreme isthmus v2.1' ||
              m.displayName.toLowerCase() === 'supreme isthmus v2.1',
          ) ??
          this.mapCatalog.find((m) =>
            m.springName.toLowerCase().includes('supreme isthmus'),
          ) ??
          this.mapCatalog.find((m) => m.certified) ??
          this.mapCatalog[0];
        if (preferred) {
          this.selectedCatalogMap = preferred;
          this.customMapName = preferred.springName;
        }
      }
    } catch (err) {
      this.mapCatalogLoading = false;
      this.mapCatalogError =
        err instanceof ApiError || err instanceof Error
          ? err.message
          : 'Failed to load map catalog';
    }
    if (this.entryMode === 'host' && this.hostMode === 'custom' && this.hostAuthenticated) {
      this.render();
    }
  }

  private buildCustomHostForm(): HTMLFormElement {
    const form = el('form', {
      className: 'stack-form',
      attrs: { 'aria-labelledby': 'entry-heading', novalidate: '' },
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
        placeholder: 'Friday BAR Night',
      },
    });
    titleInput.value = this.customTitle;
    titleInput.addEventListener('input', () => {
      this.customTitle = titleInput.value;
    });
    titleGroup.append(titleInput);

    // Quick Map Picker Preview
    const mapFieldset = el('fieldset', { className: 'fieldset' },
      el('legend', { className: 'field-label', text: 'Starting Map' }),
    );

    const mapInputRow = el('div', { className: 'custom-map-input-row' });
    const mapNameInput = el('input', {
      className: 'input',
      attrs: {
        id: 'custom-map-name',
        name: 'mapName',
        type: 'text',
        placeholder: 'e.g. Supreme Isthmus v2.1',
        autocorrect: 'off',
        autocapitalize: 'none',
        spellcheck: 'false',
      },
    });
    mapNameInput.value = this.customMapName;

    const selectedPreview = el('div', { className: 'custom-map-quick-preview' });
    const renderQuickPreview = () => {
      clearChildren(selectedPreview);
      const matched =
        this.selectedCatalogMap &&
        this.selectedCatalogMap.springName.toLowerCase() ===
          this.customMapName.trim().toLowerCase()
          ? this.selectedCatalogMap
          : this.mapCatalog.find(
              (m) =>
                m.springName.toLowerCase() ===
                  this.customMapName.trim().toLowerCase() ||
                m.displayName.toLowerCase() ===
                  this.customMapName.trim().toLowerCase(),
            ) ?? null;

      const fallbackThumbUrl = matched
        ? getCatalogMinimapUrl(matched.springName)
        : this.customMapName.trim()
          ? getCatalogMinimapUrl(this.customMapName.trim())
          : '';
      const thumbUrl = matched?.previewUrl || fallbackThumbUrl;

      if (thumbUrl) {
        const img = el('img', {
          className: 'custom-map-quick-thumb',
          attrs: {
            src: thumbUrl,
            alt: matched?.displayName || this.customMapName || 'Map preview',
            loading: 'lazy',
          },
        });
        let triedFallback = thumbUrl === fallbackThumbUrl;
        img.addEventListener('error', () => {
          if (!triedFallback && fallbackThumbUrl) {
            triedFallback = true;
            img.src = fallbackThumbUrl;
            return;
          }
          img.style.display = 'none';
        });
        selectedPreview.append(img);
      }

      const info = el('div', { className: 'custom-map-quick-info' },
        el('strong', {
          className: 'custom-map-quick-title',
          text: matched?.displayName || this.customMapName.trim() || 'Default Map',
        }),
        el('span', {
          className: 'field-hint',
          text: matched
            ? `${matched.width}×${matched.height} · ${matched.playerCountMin}–${matched.playerCountMax}p${matched.certified ? ' · Certified' : ''}`
            : 'Custom map name (full map browser available inside room)',
        }),
      );
      selectedPreview.append(info);
    };

    mapNameInput.addEventListener('input', () => {
      this.customMapName = mapNameInput.value;
      const exact = this.mapCatalog.find(
        (m) =>
          m.springName.toLowerCase() === this.customMapName.trim().toLowerCase(),
      );
      this.selectedCatalogMap = exact ?? null;
      renderQuickPreview();
    });

    mapInputRow.append(mapNameInput);

    if (this.mapCatalog.length > 0) {
      const quickSearch = el('input', {
        className: 'input input-sm',
        attrs: {
          type: 'search',
          placeholder: 'Filter catalog maps…',
          'aria-label': 'Filter catalog maps',
        },
      });
      quickSearch.value = this.mapQuickFilter;

      const mapSelect = el('select', {
        className: 'input',
        attrs: { 'aria-label': 'Quick map selection' },
      });

      const populateSelect = () => {
        clearChildren(mapSelect);
        const filtered = filterMapCatalog(
          this.mapCatalog,
          this.mapQuickFilter,
          'all',
        ).slice(0, 80);

        mapSelect.append(
          el('option', {
            text: `Select from catalog (${filtered.length}${this.mapCatalog.length > 80 && !this.mapQuickFilter ? '+' : ''} maps)…`,
            attrs: { value: '' },
          }),
        );
        for (const entry of filtered) {
          const opt = el('option', {
            text: `${entry.displayName} (${entry.width}×${entry.height}, ${entry.playerCountMin}-${entry.playerCountMax}p)${entry.certified ? ' ★' : ''}`,
            attrs: { value: entry.springName },
          });
          if (this.selectedCatalogMap?.springName === entry.springName) {
            opt.selected = true;
          }
          mapSelect.append(opt);
        }
      };

      quickSearch.addEventListener('input', () => {
        this.mapQuickFilter = quickSearch.value;
        populateSelect();
      });

      mapSelect.addEventListener('change', () => {
        const picked = this.mapCatalog.find(
          (m) => m.springName === mapSelect.value,
        );
        if (picked) {
          this.selectedCatalogMap = picked;
          this.customMapName = picked.springName;
          mapNameInput.value = picked.springName;
          renderQuickPreview();
        }
      });

      populateSelect();
      mapFieldset.append(quickSearch, mapSelect);
    } else if (this.mapCatalogLoading) {
      mapFieldset.append(
        el('p', { className: 'field-hint', text: 'Loading BAR map catalog…' }),
      );
    } else if (this.mapCatalogError) {
      mapFieldset.append(
        el('p', {
          className: 'field-hint',
          text: `Catalog unavailable (${this.mapCatalogError}). You can still enter any map name.`,
        }),
      );
    }

    renderQuickPreview();
    mapFieldset.append(mapInputRow, selectedPreview);

    const row = el('div', { className: 'field-row' });

    const passcodeGroup = el('div', { className: 'field' });
    passcodeGroup.append(
      el('label', {
        className: 'field-label',
        text: 'Room Passcode',
        attrs: { for: 'host-passcode-input' },
      }),
    );
    const passcodeInput = el('input', {
      className: 'input',
      attrs: {
        id: 'host-passcode-input',
        name: 'passcode',
        type: 'text',
        placeholder: 'Passcode',
        autocomplete: 'off',
        autocorrect: 'off',
        autocapitalize: 'none',
        spellcheck: 'false',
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
    hostNameInput.value = this.hostName;
    hostNameInput.addEventListener('input', () => {
      this.hostName = hostNameInput.value;
    });
    nameGroup.append(hostNameInput);
    row.append(passcodeGroup, nameGroup);

    const submitBtn = el('button', {
      className: 'btn btn-primary btn-lg',
      text: this.busy ? 'Creating Lobby…' : 'Create Custom Lobby',
      attrs: { type: 'submit', ...(this.busy ? { disabled: '' } : {}) },
    });

    form.append(titleGroup, mapFieldset, row, submitBtn);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (this.busy) return;

      this.customTitle = titleInput.value;
      this.customMapName = mapNameInput.value;
      this.hostPasscode = passcodeInput.value;
      this.hostName = hostNameInput.value;

      const passcode = passcodeInput.value;
      const hostName = hostNameInput.value.trim();
      const mapName = mapNameInput.value.trim();

      if (!passcode.trim()) {
        this.errorMessage = 'Room passcode must be non-empty.';
        this.render();
        document.getElementById('host-passcode-input')?.focus();
        return;
      }

      const matched =
        this.selectedCatalogMap &&
        this.selectedCatalogMap.springName.toLowerCase() === mapName.toLowerCase()
          ? this.selectedCatalogMap
          : this.mapCatalog.find(
              (m) => m.springName.toLowerCase() === mapName.toLowerCase(),
            ) ?? null;

      const presetIdx = matched ? findBestStartboxSetIndex(matched, 2) : null;
      const allyTeams =
        matched && presetIdx !== null
          ? startboxesSetToAllyTeams(matched, presetIdx, 2)
          : undefined;

      this.busy = true;
      this.errorMessage = '';
      submitBtn.disabled = true;
      submitBtn.textContent = 'Creating Lobby…';

      try {
        const created = await createCustomRoom({
          passcode,
          hostName: hostName || undefined,
          title: this.customTitle.trim() || undefined,
          mapName: matched?.springName || mapName || undefined,
          mapFileName: matched?.fileName || undefined,
          allyTeams,
          startBoxPresetIndex: presetIdx,
          startBoxesSetEncoded: matched?.teiserverStartboxesEncoded,
        });

        savePlayerPrefs({
          displayName: hostName || undefined,
          passcode,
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
        if (err instanceof ApiError && err.status === 401) {
          this.dropHostAuth(err.message);
          return;
        }
        this.errorMessage =
          err instanceof ApiError || err instanceof Error
            ? err.message
            : 'Failed to create custom lobby';
        this.render();
      }
    });

    return form;
  }

  private buildMobaHostForm(): HTMLFormElement {
    const form = el('form', {
      className: 'stack-form moba-host-form',
      attrs: { 'aria-labelledby': 'entry-heading', novalidate: '' },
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
        text: 'Room Passcode',
        attrs: { for: 'host-passcode-input' },
      }),
    );
    const passcodeInput = el('input', {
      className: 'input',
      attrs: {
        id: 'host-passcode-input',
        name: 'passcode',
        type: 'text',
        placeholder: 'Passcode',
        autocomplete: 'off',
        autocorrect: 'off',
        autocapitalize: 'none',
        spellcheck: 'false',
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

      if (!passcode.trim()) {
        this.errorMessage = 'Room passcode must be non-empty.';
        this.render();
        document.getElementById('host-passcode-input')?.focus();
        return;
      }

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

        savePlayerPrefs({
          displayName: hostName || undefined,
          passcode,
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

    const localRadio = el('input', {
      attrs: {
        type: 'radio',
        id: 'source-local',
        name: 'replaySource',
        value: 'local',
        ...(this.sourceMode === 'local' ? { checked: '' } : {}),
      },
    });
    const localLabel = el('label', {
      className: 'radio-pill',
      text: 'Local BAR Replays',
      attrs: { for: 'source-local' },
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
    localRadio.addEventListener('change', () => {
      if (localRadio.checked) {
        this.sourceMode = 'local';
        this.errorMessage = '';
        if (!this.localReplaysLoaded && !this.localReplaysLoading) {
          void this.loadLocalReplays();
        } else {
          this.render();
        }
      }
    });

    radioRow.append(
      fileRadio,
      fileLabel,
      urlRadio,
      urlLabel,
      localRadio,
      localLabel,
    );
    sourceFieldset.append(radioRow);

    let fileInput: HTMLInputElement | null = null;
    let urlInput: HTMLInputElement | null = null;
    let localLoadBtn: HTMLButtonElement | null = null;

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
    } else {
      const localBrowser = el('div', { className: 'local-replay-browser' });

      localLoadBtn = el('button', {
        className: 'btn btn-secondary btn-sm',
        text: this.localReplaysLoading
          ? 'Loading Local Replays…'
          : this.localReplaysLoaded
            ? 'Refresh Local Replays'
            : 'Load Local Replays',
        attrs: {
          type: 'button',
          ...(this.localReplaysLoading || this.busy ? { disabled: '' } : {}),
        },
      });

      const countStatus = el('span', {
        className: 'field-hint',
        attrs: { role: 'status' },
      });

      const toolbar = el(
        'div',
        { className: 'local-replay-toolbar' },
        localLoadBtn,
        countStatus,
      );

      const filterField = el('div', { className: 'field' });
      filterField.append(
        el('label', {
          className: 'field-label',
          text: 'Filter',
          attrs: { for: 'local-replay-filter' },
        }),
      );
      const filterInput = el('input', {
        className: 'input',
        attrs: {
          id: 'local-replay-filter',
          name: 'localReplayFilter',
          type: 'search',
          placeholder: 'Map, date, filename…',
          autocorrect: 'off',
          autocapitalize: 'none',
          spellcheck: 'false',
        },
      });
      filterInput.value = this.localReplayFilter;
      filterField.append(filterInput);

      const selectedBar = el('div', {
        className: 'local-replay-selected-bar',
        text: this.selectedLocalReplay
          ? `Selected: ${this.selectedLocalReplay}`
          : 'No replay selected',
      });

      const listWrap = el('div', { className: 'local-replay-list-wrap' });
      const listEl = el('ul', {
        className: 'local-replay-list',
        attrs: { 'aria-label': 'Local BAR replays' },
      });
      listWrap.append(listEl);

      const syncSelectedUi = () => {
        selectedBar.textContent = this.selectedLocalReplay
          ? `Selected: ${this.selectedLocalReplay}`
          : 'No replay selected';
        for (const btn of listEl.querySelectorAll<HTMLButtonElement>(
          'button[data-replay-file]',
        )) {
          const isSel = btn.dataset.replayFile === this.selectedLocalReplay;
          btn.classList.toggle('is-selected', isSel);
          btn.setAttribute('aria-pressed', String(isSel));
        }
      };

      const renderReplayList = () => {
        clearChildren(listEl);
        if (!this.localReplaysLoaded) {
          countStatus.textContent = this.localReplaysLoading
            ? 'Loading…'
            : 'Not loaded';
          listEl.append(
            el('li', {
              className: 'local-replay-empty',
              text: this.localReplaysLoading
                ? 'Loading local .sdfz replays…'
                : 'Click Load Local Replays to browse local .sdfz files.',
            }),
          );
          return;
        }

        const filtered = filterLocalReplays(
          this.localReplays,
          this.localReplayFilter,
        );
        countStatus.textContent =
          filtered.length === this.localReplays.length
            ? `${this.localReplays.length} replay${this.localReplays.length === 1 ? '' : 's'}`
            : `${filtered.length} / ${this.localReplays.length}`;

        if (this.localReplays.length === 0) {
          listEl.append(
            el('li', {
              className: 'local-replay-empty',
              text: 'No .sdfz replays found.',
            }),
          );
          return;
        }

        if (filtered.length === 0) {
          listEl.append(
            el('li', {
              className: 'local-replay-empty',
              text: 'No matching replays.',
            }),
          );
          return;
        }

        for (const entry of filtered) {
          const isSelected = entry.fileName === this.selectedLocalReplay;
          const btn = el(
            'button',
            {
              className: `local-replay-btn ${isSelected ? 'is-selected' : ''}`,
              attrs: {
                type: 'button',
                'data-replay-file': entry.fileName,
                'aria-pressed': String(isSelected),
              },
            },
            el('span', {
              className: 'local-replay-name',
              text: entry.fileName,
            }),
            el('span', {
              className: 'local-replay-meta',
              text: `${formatReplayFileSize(entry.sizeBytes)} · ${formatReplayDate(entry.mtimeMs)}`,
            }),
          );
          btn.addEventListener('click', () => {
            this.selectedLocalReplay = entry.fileName;
            this.errorMessage = '';
            syncSelectedUi();
          });
          listEl.append(el('li', { className: 'local-replay-item' }, btn));
        }
      };

      filterInput.addEventListener('input', () => {
        this.localReplayFilter = filterInput.value;
        renderReplayList();
      });

      renderReplayList();

      localBrowser.append(toolbar);
      if (this.localReplaysError) {
        localBrowser.append(
          el('p', {
            className: 'field-error',
            text: this.localReplaysError,
            attrs: { role: 'alert' },
          }),
        );
      }
      localBrowser.append(filterField, selectedBar, listWrap);
      sourceFieldset.append(localBrowser);
    }

    if (localLoadBtn) {
      localLoadBtn.addEventListener('click', () => {
        void this.loadLocalReplays();
      });
    }

    // Two-column grid for Passcode & Host Display Name
    const row = el('div', { className: 'field-row' });

    const passcodeGroup = el('div', { className: 'field' });
    passcodeGroup.append(
      el('label', {
        className: 'field-label',
        text: 'Room Passcode',
        attrs: { for: 'host-passcode-input' },
      }),
    );
    const passcodeInput = el('input', {
      className: 'input',
      attrs: {
        id: 'host-passcode-input',
        name: 'passcode',
        type: 'text',
        placeholder: 'Passcode',
        autocomplete: 'off',
        autocorrect: 'off',
        autocapitalize: 'none',
        spellcheck: 'false',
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

    form.append(sourceFieldset, row, startTimeGroup, submitBtn);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (this.busy) return;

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
      if (this.sourceMode === 'local' && !this.selectedLocalReplay) {
        this.errorMessage = 'Please load and select a local .sdfz replay.';
        this.render();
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
      submitBtn.textContent = 'Analyzing…';

      try {
        const created =
          this.sourceMode === 'file'
            ? await createRoom({
                file: this.selectedFile!,
                passcode,
                hostName: hostName || undefined,
                targetFrame,
              })
            : this.sourceMode === 'local'
              ? await createRoom({
                  localReplayFile: this.selectedLocalReplay!,
                  passcode,
                  hostName: hostName || undefined,
                  targetFrame,
                })
              : await createRoom({
                  replayUrl: urlInput!.value.trim(),
                  passcode,
                  hostName: hostName || undefined,
                  targetFrame,
                });

        savePlayerPrefs({
          displayName: hostName || undefined,
          passcode,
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
        savePlayerPrefs({ displayName, passcode });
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
        if (
          err instanceof ApiError &&
          (err.status === 401 || err.code === 'INVALID_PASSCODE')
        ) {
          clearSavedPasscode();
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
