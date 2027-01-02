import './room-browser.css';
import { openModal } from '../modal.js';
import {
  DESKTOP_BANNER_DISMISSED_KEY,
  desktopDownloadPanel,
} from '../desktop.js';
import { accountControls } from './Accounts.js';
import { campaignForMode } from '@within-reason/shared';
import { completedMissions, missionLock } from '../campaign.js';
import type {
  BrowserRoomMembershipSummary,
  PublicRoomStatus,
  PublicRoomSummary,
  RoomState,
  ServerCapacityInfo,
} from '@within-reason/shared';

import {
  ApiError,
  fetchPublicRooms,
  fetchRoomState,
  joinRoom,
  loginHost,
  logoutAuth,
} from '../api.js';
import {
  clearLegacyPasscodeCookie,
  getSavedPlayerName,
  sanitizePlayerName,
  savePlayerName,
} from '../cookies.js';
import { clearChildren, el } from '../dom.js';
import { gameModeNames } from '../gameModes.js';
import { buildChangelogPanel } from './ChangelogPanel.js';
import { type AuthSession, CreateRoomView } from './CreateRoom.js';
import {
  buildLauncherDownloadBox,
  loadLauncherState,
} from './LauncherDownloadBox.js';

export const ROOM_BROWSER_POLL_INTERVAL_MS = 10_000;

export interface RoomBrowserProps {
  onOpenGuide?: (event: MouseEvent) => void;
  showLightweightLauncher?: boolean;
  account?: import('@within-reason/shared').PlayerAccount | null;
  accountInHeader?: boolean;
  initialHostAuthenticated?: boolean;
  initialNotice?: string;
  initialDeepLinkRoomId?: string | null;
  onEnterRoom: (session: AuthSession, initialState: RoomState) => void;
  onHostAuthChange?: (authenticated: boolean) => void;
  onPlayerNameChange?: (name: string) => void;
  onDeepLinkCancelled?: () => void;
}

function getRoomModeFilterKey(room: PublicRoomSummary): string {
  if (room.mode === 'resume' || room.gameMode === 'resume') return 'resume';
  if (room.gameMode === 'td' && room.tdVariant === 'versus') return 'td-versus';
  return room.gameMode ?? 'standard';
}

function isNodeInside(container: Node, target: Node | null): boolean {
  let current: Node | null = target;
  while (current) {
    if (current === container) return true;
    current = current.parentNode;
  }
  return false;
}

function isDesktopBannerDismissed(): boolean {
  try {
    return window.localStorage?.getItem(DESKTOP_BANNER_DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

function dismissDesktopBanner(): void {
  try {
    window.localStorage?.setItem(DESKTOP_BANNER_DISMISSED_KEY, '1');
  } catch {
    // Ignore storage quota / private browsing failures
  }
}

function formatUpdatedClock(now = new Date()): string {
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `Updated ${hh}:${mm}`;
}

export function formatPublicGameMode(room: PublicRoomSummary): string {
  if (room.mode === 'resume' || room.gameMode === 'resume') {
    return 'Resume Replay';
  }
  if (room.gameMode === 'td' && room.tdVariant === 'versus') {
    return 'Tower Defense Versus';
  }
  return gameModeNames[room.gameMode] ?? gameModeNames.standard;
}

export function formatPublicRoomStatus(status: PublicRoomStatus): string {
  switch (status) {
    case 'waiting':
      return 'Waiting';
    case 'starting':
      return 'Starting';
    case 'in_game':
      return 'In game';
    case 'waiting_for_server':
      return 'Waiting for server';
    case 'stopped':
      return 'Stopped';
    case 'error':
      return 'Error';
  }
}

export function formatCapacitySummary(capacity: ServerCapacityInfo): string {
  if (capacity.total <= 0) {
    return 'No game servers configured';
  }
  if (capacity.available <= 0) {
    return `All ${capacity.total} game servers in use`;
  }
  return `${capacity.inUse} of ${capacity.total} game servers in use`;
}

export class RoomBrowserView {
  private readonly root: HTMLElement;
  private readonly props: RoomBrowserProps;

  private playerName = '';
  private hostAuthenticated: boolean;
  private capacity: ServerCapacityInfo | null = null;
  private rooms: PublicRoomSummary[] = [];
  private memberships: Record<string, BrowserRoomMembershipSummary> = {};
  private hasLoadedOnce = false;
  private loading = true;
  private loadError = '';
  private noticeMessage = '';
  private pendingDeepLinkRoomId: string | null = null;
  private destroyed = false;
  private fetchSeq = 0;
  private joiningRoomId: string | null = null;
  private searchQuery = '';
  private selectedModeFilter = 'all';
  private openOnlyFilter = false;
  private lastCapacityKey: string | null = null;
  private lastListKey: string | null = null;
  private lastModesKey = '';
  private manualRefreshing = false;

  private playerNameDisplayEl!: HTMLElement;
  private changeNameBtn!: HTMLButtonElement;
  private hostAuthBtn!: HTMLButtonElement;
  private listHeadingEl!: HTMLElement;
  private listActionsEl!: HTMLElement;
  private refreshBtn!: HTMLButtonElement;
  private updatedAtEl!: HTMLElement;
  private filterBarEl!: HTMLElement;
  private searchInputEl!: HTMLInputElement;
  private modeChipsEl!: HTMLElement;
  private openOnlyCheckboxEl!: HTMLInputElement;
  private noticeRegionEl!: HTMLElement;
  private capacityRegionEl!: HTMLElement;
  private listRegionEl!: HTMLElement;
  private tableEl: HTMLTableElement | null = null;
  private tbodyEl: HTMLTableSectionElement | null = null;
  private readonly rowCache = new Map<string, { key: string; tr: HTMLTableRowElement }>();

  private campaignProgress?: Record<string, number>;
  private activeCreate?: CreateRoomView;
  private disposeModal?: ReturnType<typeof openModal>;

  private pollTimer: number | null = null;
  private visibilityHandler: (() => void) | null = null;

  constructor(root: HTMLElement, props: RoomBrowserProps) {
    this.root = root;
    this.props = props;
    this.campaignProgress = props.account?.campaignProgress;
    clearLegacyPasscodeCookie();
    this.playerName = props.account?.name ?? getSavedPlayerName();
    this.hostAuthenticated = Boolean(props.initialHostAuthenticated);
    this.noticeMessage = props.initialNotice ?? '';
    this.pendingDeepLinkRoomId = props.initialDeepLinkRoomId ?? null;

    this.buildShell();
    this.renderNoticeRegion();
    this.renderCapacityRegion();
    this.renderListRegion();

    if (!this.playerName) {
      this.openNameModal({ blocking: true });
    }

    this.startLiveRefresh();
    void this.refresh();
  }

  destroy(): void {
    this.destroyed = true;
    if (this.pollTimer !== null) {
      window.clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.visibilityHandler) {
      document.removeEventListener('visibilitychange', this.visibilityHandler);
      this.visibilityHandler = null;
    }
    this.closeActiveModal(false);
  }

  async refresh(options?: { manual?: boolean }): Promise<void> {
    if (this.destroyed) return;
    const seq = ++this.fetchSeq;
    const isManual = Boolean(options?.manual);
    this.loading = true;
    if (isManual) {
      this.manualRefreshing = true;
      this.syncRefreshButton();
    }
    if (!this.hasLoadedOnce) {
      this.renderListRegion();
    }

    try {
      const data = await fetchPublicRooms();
      if (this.destroyed || seq !== this.fetchSeq) return;
      const user = this.props.account;
      if (user && (data.access?.id !== user.id || data.access.can_host !== user.can_host || data.access.admin !== user.admin)) {
        window.location.reload();
        return;
      }
      if (user && data.access?.campaignProgress) {
        this.campaignProgress = data.access.campaignProgress;
        this.activeCreate?.updateCampaignProgress(this.campaignProgress);
      }
      this.capacity = data.capacity;
      this.rooms = Array.isArray(data.rooms) ? data.rooms : [];
      this.memberships = data.memberships ?? {};
      this.hasLoadedOnce = true;
      this.loading = false;
      this.loadError = '';
      if (this.manualRefreshing) {
        this.manualRefreshing = false;
        this.syncRefreshButton();
      }
      this.updatedAtEl.textContent = formatUpdatedClock();
      this.renderCapacityRegion();
      this.renderFilterBar();
      this.renderListRegion();

      if (this.pendingDeepLinkRoomId && this.playerName) {
        void this.resolvePendingDeepLink();
      }
    } catch (err) {
      if (this.destroyed || seq !== this.fetchSeq) return;
      this.loading = false;
      if (this.manualRefreshing) {
        this.manualRefreshing = false;
        this.syncRefreshButton();
      }
      this.loadError =
        err instanceof ApiError || err instanceof Error
          ? err.message
          : 'Failed to load active lobbies';
      this.renderCapacityRegion();
      this.renderFilterBar();
      this.renderListRegion();
    }
  }

  private startLiveRefresh(): void {
    this.pollTimer = window.setInterval(() => {
      if (this.destroyed) return;
      if (typeof document !== 'undefined' && document.hidden) return;
      void this.refresh();
    }, ROOM_BROWSER_POLL_INTERVAL_MS);

    this.visibilityHandler = () => {
      if (this.destroyed) return;
      if (!document.hidden) {
        void this.refresh();
      }
    };
    document.addEventListener('visibilitychange', this.visibilityHandler);
  }

  private buildShell(): void {
    clearChildren(this.root);

    const container = el('div', { className: 'room-browser-shell' });

    // Top bar controls (Change name + Unlock/Lock room creation)
    this.playerNameDisplayEl = el('strong', {
      className: 'room-browser-player-name',
      text: this.playerName || 'Not set',
      attrs: { id: 'room-browser-player-name' },
    });

    this.changeNameBtn = el('button', {
      className: 'btn btn-secondary btn-xs',
      text: 'Change name',
      attrs: {
        type: 'button',
        id: 'room-browser-change-name-btn',
      },
    });
    this.changeNameBtn.addEventListener('click', () => {
      this.openNameModal({
        blocking: false,
        triggerEl: this.changeNameBtn,
      });
    });

    const identityGroup = el(
      'div',
      { className: 'room-browser-identity' },
      el('span', { className: 'room-browser-identity-label', text: 'Playing as' }),
      this.playerNameDisplayEl,
      this.props.account ? null : this.changeNameBtn,
    );

    this.hostAuthBtn = el('button', {
      className: 'btn btn-secondary btn-xs',
      text: this.hostAuthenticated
        ? 'Lock room creation'
        : 'Unlock room creation',
      attrs: {
        type: 'button',
        id: 'room-browser-host-auth-btn',
      },
    });
    this.hostAuthBtn.addEventListener('click', () => {
      if (this.hostAuthenticated) {
        void this.handleLockRoomCreation();
      } else {
        this.openHostUnlockModal(this.hostAuthBtn);
      }
    });

    const showTopControls = !this.props.account || !this.props.accountInHeader;
    const topControls = showTopControls
      ? el(
          'div',
          { className: 'room-browser-topbar' },
          identityGroup,
          el(
            'div',
            { className: 'room-browser-host-controls' },
            this.props.account ? accountControls(this.props.account) : this.hostAuthBtn,
          ),
        )
      : null;

    this.noticeRegionEl = el('div', {
      className: 'room-browser-notice-region',
      attrs: { id: 'room-browser-notice-region' },
    });

    // Separate capacity banner region (updated independently on poll)
    this.capacityRegionEl = el('section', {
      className: 'room-browser-capacity-region',
      attrs: {
        id: 'room-browser-capacity-region',
        'aria-label': 'Game server capacity',
        'aria-live': 'polite',
      },
    });

    // Lobby browser panel
    this.updatedAtEl = el('span', {
      className: 'room-browser-updated',
      attrs: { id: 'room-browser-updated' },
    });
    this.listActionsEl = el('div', { className: 'room-browser-list-actions' });
    this.renderListHeaderActions();

    this.listHeadingEl = el('h1', {
      className: 'panel-title',
      text: 'Active Lobbies',
      attrs: { id: 'room-browser-heading' },
    });

    const listPanelHeader = el(
      'div',
      { className: 'room-browser-list-header' },
      this.listHeadingEl,
      this.listActionsEl,
    );

    // Compact filter bar (kept persistent outside listRegionEl so search keeps focus across polls)
    this.searchInputEl = el('input', {
      className: 'input input-sm room-browser-search',
      attrs: {
        id: 'room-browser-search',
        type: 'search',
        placeholder: 'Search title, map, or host…',
        'aria-label': 'Filter lobbies by title, map, or host',
      },
    });
    this.searchInputEl.addEventListener('input', () => {
      this.searchQuery = this.searchInputEl.value;
      this.renderListRegion();
    });

    this.modeChipsEl = el('div', {
      className: 'room-browser-mode-chips',
      attrs: { role: 'group', 'aria-label': 'Filter by game mode' },
    });

    this.openOnlyCheckboxEl = el('input', {
      attrs: {
        id: 'room-browser-open-only',
        type: 'checkbox',
      },
    });
    this.openOnlyCheckboxEl.addEventListener('change', () => {
      this.openOnlyFilter = this.openOnlyCheckboxEl.checked;
      this.renderListRegion();
    });

    const openOnlyLabel = el(
      'label',
      { className: 'room-browser-open-only' },
      this.openOnlyCheckboxEl,
      'Open only',
    );

    this.filterBarEl = el(
      'div',
      { className: 'room-browser-filters' },
      this.searchInputEl,
      this.modeChipsEl,
      openOnlyLabel,
    );
    this.filterBarEl.hidden = true;

    this.listRegionEl = el('div', {
      className: 'room-browser-list-region',
      attrs: { id: 'room-browser-list-region' },
    });

    const listPanel = el(
      'section',
      {
        className: 'panel room-browser-panel',
        attrs: { 'aria-labelledby': 'room-browser-heading' },
      },
      listPanelHeader,
      this.filterBarEl,
      this.listRegionEl,
    );

    const mainGrid = el(
      'div',
      { className: 'room-browser-main-grid' },
      listPanel,
      buildChangelogPanel(undefined, this.props.showLightweightLauncher),
    );

    const launcherVerified = loadLauncherState().status === 'verified';
    const desktop =
      !launcherVerified && !isDesktopBannerDismissed()
        ? desktopDownloadPanel('compact', {
            dismissible: true,
            onDismiss: () => dismissDesktopBanner(),
          })
        : null;
    if (desktop) container.append(desktop);
    if (topControls) container.append(topControls);
    container.append(
      this.noticeRegionEl,
      this.capacityRegionEl,
      mainGrid,
    );
    if (this.props.showLightweightLauncher) container.append(
      buildLauncherDownloadBox({
        variant: 'details',
        open: false,
        omitDesktopOffer: Boolean(desktop),
      }),
    );
    this.root.append(container);
  }

  private syncRefreshButton(): void {
    if (!this.refreshBtn) return;
    this.refreshBtn.disabled = this.manualRefreshing;
    if (this.manualRefreshing) {
      this.refreshBtn.setAttribute('aria-busy', 'true');
      this.refreshBtn.textContent = 'Refreshing…';
    } else {
      this.refreshBtn.removeAttribute('aria-busy');
      this.refreshBtn.textContent = 'Refresh';
    }
  }

  private renderListHeaderActions(): void {
    clearChildren(this.listActionsEl);

    if (this.hostAuthenticated) {
      const createBtn = el('button', {
        className: 'btn btn-primary btn-sm',
        text: 'Create lobby',
        attrs: {
          type: 'button',
          id: 'room-browser-create-lobby-btn',
        },
      });
      createBtn.addEventListener('click', () => {
        this.openCreateLobbyModal(createBtn);
      });
      this.listActionsEl.append(createBtn);
    }

    this.refreshBtn = el('button', {
      className: 'btn btn-secondary btn-xs',
      text: 'Refresh',
      attrs: {
        type: 'button',
        id: 'room-browser-refresh-btn',
      },
    });
    this.refreshBtn.addEventListener('click', () => {
      void this.refresh({ manual: true });
    });
    this.syncRefreshButton();
    this.listActionsEl.append(this.refreshBtn, this.updatedAtEl);
  }

  private syncHostAuthUi(): void {
    this.hostAuthBtn.textContent = this.hostAuthenticated
      ? 'Lock room creation'
      : 'Unlock room creation';
    this.renderListHeaderActions();
    this.renderListRegion();
  }

  private renderFilterBar(): void {
    const hasRooms = this.rooms.length > 0 && !this.loadError;
    this.filterBarEl.hidden = !hasRooms;
    if (!hasRooms) return;

    const modeMap = new Map<string, string>();
    for (const room of this.rooms) {
      const key = getRoomModeFilterKey(room);
      if (!modeMap.has(key)) modeMap.set(key, formatPublicGameMode(room));
    }
    if (this.selectedModeFilter !== 'all' && !modeMap.has(this.selectedModeFilter)) {
      this.selectedModeFilter = 'all';
    }
    const modeEntries = Array.from(modeMap.entries());
    const modesKey =
      this.selectedModeFilter +
      '|' +
      modeEntries.map(([k, v]) => `${k}:${v}`).join(',');
    if (modesKey === this.lastModesKey) return;
    this.lastModesKey = modesKey;

    clearChildren(this.modeChipsEl);
    const addChip = (key: string, label: string) => {
      const active = this.selectedModeFilter === key;
      const chip = el('button', {
        className: `btn btn-xs filter-chip${active ? ' is-active' : ''}`,
        text: label,
        attrs: {
          type: 'button',
          'aria-pressed': active ? 'true' : 'false',
          'data-mode-filter': key,
        },
      });
      chip.addEventListener('click', () => {
        if (this.selectedModeFilter === key) return;
        this.selectedModeFilter = key;
        this.renderFilterBar();
        this.renderListRegion();
      });
      this.modeChipsEl.append(chip);
    };

    addChip('all', 'All');
    for (const [key, label] of modeEntries) {
      addChip(key, label);
    }
  }

  private getFilteredRooms(): PublicRoomSummary[] {
    const q = this.searchQuery.trim().toLowerCase();
    return this.rooms.filter((room) => {
      if (this.selectedModeFilter !== 'all' && getRoomModeFilterKey(room) !== this.selectedModeFilter) {
        return false;
      }
      if (this.openOnlyFilter && (room.hasPasscode || room.status !== 'waiting')) {
        return false;
      }
      if (q) {
        const hay = `${room.title} ${room.mapName} ${room.hostName} ${formatPublicGameMode(room)}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  private clearFilters(): void {
    this.searchQuery = '';
    this.selectedModeFilter = 'all';
    this.openOnlyFilter = false;
    this.searchInputEl.value = '';
    this.openOnlyCheckboxEl.checked = false;
    this.renderFilterBar();
    this.renderListRegion();
  }

  private renderNoticeRegion(): void {
    clearChildren(this.noticeRegionEl);
    if (!this.noticeMessage) return;

    const dismissBtn = el('button', {
      className: 'btn btn-ghost btn-xs',
      text: 'Dismiss',
      attrs: { type: 'button', 'aria-label': 'Dismiss notice' },
    });
    dismissBtn.addEventListener('click', () => {
      this.noticeMessage = '';
      this.renderNoticeRegion();
    });

    this.noticeRegionEl.append(
      el(
        'div',
        { className: 'alert-banner is-warning', attrs: { role: 'status' } },
        el('span', { text: this.noticeMessage }),
        dismissBtn,
      ),
    );
  }

  private renderCapacityRegion(): void {
    const capacityKey = this.capacity
      ? `${this.capacity.total}:${this.capacity.inUse}:${this.capacity.available}`
      : `none:${this.loadError ? 'err' : 'idle'}`;
    if (capacityKey === this.lastCapacityKey) return;
    this.lastCapacityKey = capacityKey;

    clearChildren(this.capacityRegionEl);
    if (!this.capacity) {
      this.capacityRegionEl.append(
        el(
          'div',
          { className: 'capacity-banner tone-idle' },
          el('span', {
            className: 'capacity-banner-text',
            text: this.loadError
              ? 'Server capacity unavailable'
              : 'Checking game server capacity…',
          }),
        ),
      );
      return;
    }

    const isFull = this.capacity.total > 0 && this.capacity.available <= 0;
    const summaryText = formatCapacitySummary(this.capacity);
    const detailText = isFull
      ? 'New lobbies can still be created and wait for the next free server.'
      : `${this.capacity.available} server ${this.capacity.available === 1 ? 'slot' : 'slots'} available for new matches.`;

    this.capacityRegionEl.append(
      el(
        'div',
        {
          className: `capacity-banner ${isFull ? 'tone-full' : 'tone-open'}`,
        },
        el('span', {
          className: 'capacity-banner-dot',
          attrs: { 'aria-hidden': 'true' },
        }),
        el('strong', { className: 'capacity-banner-text', text: summaryText }),
        el('span', { className: 'capacity-banner-detail', text: detailText }),
      ),
    );
  }

  private computeRoomRowKey(room: PublicRoomSummary): string {
    const lock = this.campaignLock(room);
    const membership = this.memberships[room.roomId];
    return JSON.stringify([
      room.roomId,
      room.title,
      room.mode,
      room.gameMode,
      room.tdVariant ?? '',
      room.mapName,
      room.hostName,
      room.humanPlayerCount,
      room.hasPasscode,
      room.status,
      room.canSpectate,
      lock,
      membership?.memberId ?? '',
      this.joiningRoomId === room.roomId,
    ]);
  }

  private renderListRegion(): void {
    const filteredRooms = this.rooms.length > 0 ? this.getFilteredRooms() : [];

    if (!this.hasLoadedOnce) {
      this.listHeadingEl.textContent = 'Active Lobbies';
    } else if (filteredRooms.length !== this.rooms.length) {
      this.listHeadingEl.textContent = `Active Lobbies (${filteredRooms.length} of ${this.rooms.length})`;
    } else {
      this.listHeadingEl.textContent = `Active Lobbies (${this.rooms.length})`;
    }

    const rowKeys = filteredRooms.map((room) => this.computeRoomRowKey(room));
    const listKey = this.loadError
      ? `err:${this.loadError}`
      : !this.hasLoadedOnce && this.loading
        ? 'loading'
        : this.rooms.length === 0
          ? `empty:${this.hostAuthenticated ? '1' : '0'}:${this.props.account ? '1' : '0'}`
          : filteredRooms.length === 0
            ? 'filtered-empty'
            : `rows:${rowKeys.join('|')}`;

    if (listKey === this.lastListKey) return;
    this.lastListKey = listKey;

    if (this.loadError) {
      this.tableEl = null;
      this.tbodyEl = null;
      this.rowCache.clear();
      clearChildren(this.listRegionEl);
      const retryBtn = el('button', {
        className: 'btn btn-secondary btn-sm',
        text: 'Retry',
        attrs: { type: 'button' },
      });
      retryBtn.addEventListener('click', () => {
        void this.refresh({ manual: true });
      });

      this.listRegionEl.append(
        el(
          'div',
          { className: 'room-browser-state is-error', attrs: { role: 'alert' } },
          el('p', {
            className: 'room-browser-state-msg',
            text: this.loadError,
          }),
          retryBtn,
        ),
      );
      return;
    }

    if (!this.hasLoadedOnce && this.loading) {
      this.tableEl = null;
      this.tbodyEl = null;
      this.rowCache.clear();
      clearChildren(this.listRegionEl);
      this.listRegionEl.append(
        el(
          'div',
          { className: 'room-browser-state is-loading' },
          el('p', {
            className: 'room-browser-state-msg',
            text: 'Loading lobbies…',
          }),
        ),
      );
      return;
    }

    if (this.rooms.length === 0) {
      this.tableEl = null;
      this.tbodyEl = null;
      this.rowCache.clear();
      clearChildren(this.listRegionEl);
      const hint = this.hostAuthenticated
        ? 'Start a new match and invite players to join.'
        : this.props.account ? 'A player with hosting access can create a lobby.'
          : 'Unlock room creation in the top bar to host a new lobby.';
      const emptyCreateBtn = this.hostAuthenticated
        ? el('button', {
            className: 'btn btn-primary btn-sm',
            text: 'Create lobby',
            attrs: {
              type: 'button',
              id: 'room-browser-empty-create-btn',
            },
          })
        : null;
      emptyCreateBtn?.addEventListener('click', () => {
        this.openCreateLobbyModal(emptyCreateBtn);
      });
      this.listRegionEl.append(
        el(
          'div',
          { className: 'room-browser-state is-empty' },
          el('p', {
            className: 'room-browser-state-title',
            text: 'No active lobbies right now.',
          }),
          el('p', {
            className: 'room-browser-state-msg',
            text: hint,
          }),
          emptyCreateBtn,
        ),
      );
      return;
    }

    if (filteredRooms.length === 0) {
      this.tableEl = null;
      this.tbodyEl = null;
      this.rowCache.clear();
      clearChildren(this.listRegionEl);
      const clearBtn = el('button', {
        className: 'btn btn-secondary btn-sm',
        text: 'Clear filters',
        attrs: { type: 'button' },
      });
      clearBtn.addEventListener('click', () => {
        this.clearFilters();
      });
      this.listRegionEl.append(
        el(
          'div',
          { className: 'room-browser-state is-empty' },
          el('p', {
            className: 'room-browser-state-title',
            text: 'No lobbies match your filters.',
          }),
          clearBtn,
        ),
      );
      return;
    }

    const activeEl = document.activeElement as HTMLElement | null;
    const focusWasInList = Boolean(activeEl && isNodeInside(this.listRegionEl, activeEl));
    const focusedRoomId = focusWasInList
      ? activeEl?.getAttribute('data-room-action-for') ?? null
      : null;

    if (!this.tableEl || !this.tbodyEl) {
      clearChildren(this.listRegionEl);
      this.tbodyEl = el('tbody');
      this.tableEl = el(
        'table',
        { className: 'room-browser-table' },
        el(
          'thead',
          undefined,
          el(
            'tr',
            undefined,
            el('th', { text: 'Lobby', attrs: { scope: 'col' } }),
            el('th', { text: 'Mode', attrs: { scope: 'col' } }),
            el('th', { text: 'Map', attrs: { scope: 'col' } }),
            el('th', { text: 'Host', attrs: { scope: 'col' } }),
            el('th', { text: 'Players', attrs: { scope: 'col' } }),
            el('th', { text: 'Status', attrs: { scope: 'col' } }),
            el('th', { text: 'Action', attrs: { scope: 'col' } }),
          ),
        ),
        this.tbodyEl,
      );
      this.listRegionEl.append(
        el('div', { className: 'room-browser-table-wrap' }, this.tableEl),
      );
    }

    const seenIds = new Set<string>();
    const nextRows: HTMLTableRowElement[] = [];
    for (let i = 0; i < filteredRooms.length; i += 1) {
      const room = filteredRooms[i];
      const key = rowKeys[i];
      seenIds.add(room.roomId);
      const cached = this.rowCache.get(room.roomId);
      if (cached && cached.key === key) {
        nextRows.push(cached.tr);
      } else {
        const tr = this.buildRoomRow(room);
        this.rowCache.set(room.roomId, { key, tr });
        nextRows.push(tr);
      }
    }
    for (const cachedId of Array.from(this.rowCache.keys())) {
      if (!seenIds.has(cachedId)) this.rowCache.delete(cachedId);
    }

    this.tbodyEl.replaceChildren(...nextRows);

    if (focusWasInList && focusedRoomId) {
      const currentActive = document.activeElement as HTMLElement | null;
      if (!currentActive || currentActive.isConnected === false || !isNodeInside(this.listRegionEl, currentActive)) {
        const replacement = this.listRegionEl.querySelector<HTMLElement>(
          `[data-room-action-for="${focusedRoomId}"]`,
        );
        if (replacement && replacement.tagName === 'BUTTON') {
          replacement.focus({ preventScroll: true });
        }
      }
    }
  }

  private campaignLock(room: PublicRoomSummary): string {
    const campaign = campaignForMode(room.gameMode);
    if (!campaign || room.campaignMission === undefined) return '';
    const id = campaign.missions[room.campaignMission - 1];
    return missionLock(campaign, id, completedMissions(campaign, this.campaignProgress));
  }

  private buildRoomRow(room: PublicRoomSummary): HTMLTableRowElement {
    const lock = this.campaignLock(room);
    const membership = this.memberships[room.roomId];
    const modeLabel = formatPublicGameMode(room);
    const statusLabel = formatPublicRoomStatus(room.status);
    const isJoiningThis = this.joiningRoomId === room.roomId;

    const lobbyCell = el(
      'td',
      {
        className: 'room-cell-lobby',
        attrs: { 'data-label': 'Lobby' },
      },
      el(
        'div',
        { className: 'room-title-wrap' },
        room.hasPasscode
          ? el('span', {
              className: 'room-lock-icon',
              text: '🔒',
              attrs: {
                role: 'img',
                title: 'Passcode protected',
                'aria-label': 'Passcode protected',
              },
            })
          : null,
        el('span', {
          className: 'room-title-text',
          text: room.title || room.roomId,
        }),
      ),
    );

    if (lock) lobbyCell.append(el('small', { className: 'campaign-lock-note', text: lock }));

    const mode = room.mode === 'resume' ? 'resume' : room.gameMode ?? 'standard';

    const modeCell = el(
      'td',
      { className: 'room-cell-mode', attrs: { 'data-label': 'Mode' } },
      el('span', { className: `room-mode-badge mode-${mode}`, text: modeLabel }),
    );

    const mapCell = el('td', {
      className: 'room-cell-map',
      text: room.mapName || '—',
      attrs: { 'data-label': 'Map' },
    });

    const hostCell = el('td', {
      className: 'room-cell-host',
      text: room.hostName || 'Host',
      attrs: { 'data-label': 'Host' },
    });

    const playersCell = el('td', {
      className: 'room-cell-players',
      text: String(room.humanPlayerCount),
      attrs: { 'data-label': 'Players' },
    });

    const statusToneClass =
      room.status === 'in_game'
        ? 'room-status-pill is-live'
        : room.status === 'starting' || room.status === 'waiting_for_server'
          ? 'room-status-pill is-warn'
          : room.status === 'error'
            ? 'room-status-pill is-error'
            : 'room-status-pill is-waiting';

    const statusCell = el(
      'td',
      { className: 'room-cell-status', attrs: { 'data-label': 'Status' } },
      el('span', { className: statusToneClass, text: statusLabel }),
    );

    const actionCell = el('td', {
      className: 'room-cell-action',
      attrs: { 'data-label': 'Action' },
    });

    if (membership) {
      const rejoinBtn = el('button', {
        className: 'btn btn-primary btn-xs',
        text: isJoiningThis ? 'Rejoining…' : 'Rejoin',
        attrs: {
          type: 'button',
          'data-room-action': 'rejoin',
          'data-room-action-for': room.roomId,
          'data-room-id': room.roomId,
          ...(isJoiningThis ? { disabled: '' } : {}),
        },
      });
      rejoinBtn.addEventListener('click', () => {
        void this.handleRejoin(room);
      });
      actionCell.append(rejoinBtn);
    } else if (lock || room.status === 'in_game' || room.status === 'starting') {
      if (room.status === 'waiting' || room.canSpectate) {
        const specBtn = el('button', {
          className: 'btn btn-secondary btn-xs',
          text: isJoiningThis ? 'Joining…' : 'Spectate',
          attrs: {
            type: 'button',
            'data-room-action': 'spectate',
            'data-room-action-for': room.roomId,
            'data-room-id': room.roomId,
            ...(isJoiningThis ? { disabled: '' } : {}),
          },
        });
        specBtn.addEventListener('click', () => {
          this.handleJoinAction(room, { asSpectator: true, triggerEl: specBtn });
        });
        actionCell.append(specBtn);
      } else {
        const reason = 'Match in progress — spectating unavailable';
        actionCell.append(
          el('span', {
            className: 'room-action-unavailable',
            text: 'Spectating unavailable',
            attrs: {
              title: reason,
              'aria-label': reason,
              'data-room-action': 'unavailable',
              'data-room-action-for': room.roomId,
              'data-room-id': room.roomId,
            },
          }),
        );
      }
    } else {
      const joinBtn = el('button', {
        className: 'btn btn-primary btn-xs',
        text: isJoiningThis ? 'Joining…' : 'Join',
        attrs: {
          type: 'button',
          'data-room-action': 'join',
          'data-room-action-for': room.roomId,
          'data-room-id': room.roomId,
          ...(isJoiningThis ? { disabled: '' } : {}),
        },
      });
      joinBtn.addEventListener('click', () => {
        this.handleJoinAction(room, { asSpectator: false, triggerEl: joinBtn });
      });
      actionCell.append(joinBtn);
    }

    return el(
      'tr',
      {
        className: 'room-browser-row',
        attrs: { 'data-room-id': room.roomId },
      },
      lobbyCell,
      modeCell,
      mapCell,
      hostCell,
      playersCell,
      statusCell,
      actionCell,
    );
  }

  private async resolvePendingDeepLink(): Promise<void> {
    const targetRoomId = this.pendingDeepLinkRoomId;
    if (!targetRoomId || !this.playerName) return;
    this.pendingDeepLinkRoomId = null;

    const target = this.rooms.find((r) => r.roomId === targetRoomId);
    if (!target) {
      this.noticeMessage = 'Lobby not found or already closed.';
      this.renderNoticeRegion();
      this.props.onDeepLinkCancelled?.();
      return;
    }

    if (this.memberships[target.roomId]) {
      await this.handleRejoin(target);
      return;
    }

    const asSpectator = !!this.campaignLock(target) ||
      ((target.status === 'in_game' || target.status === 'starting') && target.canSpectate);

    if (
      (target.status === 'in_game' || target.status === 'starting') &&
      !target.canSpectate
    ) {
      this.noticeMessage =
        'This match is already in progress and spectating is unavailable.';
      this.renderNoticeRegion();
      this.props.onDeepLinkCancelled?.();
      return;
    }

    if (target.hasPasscode) {
      this.openPasscodeModal(target, {
        asSpectator,
        isDeepLink: true,
      });
      return;
    }

    await this.handleDirectJoin(target, asSpectator);
  }

  private handleJoinAction(
    room: PublicRoomSummary,
    options: { asSpectator: boolean; triggerEl?: HTMLElement },
  ): void {
    if (!this.playerName) {
      this.openNameModal({ blocking: true });
      return;
    }
    if (room.hasPasscode) {
      this.openPasscodeModal(room, {
        asSpectator: options.asSpectator,
        triggerEl: options.triggerEl,
      });
      return;
    }
    void this.handleDirectJoin(room, options.asSpectator);
  }

  private async handleRejoin(room: PublicRoomSummary): Promise<void> {
    if (this.joiningRoomId) return;
    this.joiningRoomId = room.roomId;
    this.renderListRegion();
    try {
      const { state } = await fetchRoomState(room.roomId);
      if (this.destroyed) return;
      const membership = this.memberships[room.roomId];
      const memberId = membership?.memberId ?? '';
      const displayName =
        membership?.displayName || this.playerName || 'Player';
      this.joiningRoomId = null;
      this.props.onEnterRoom(
        {
          roomId: room.roomId,
          memberId,
          displayName,
        },
        state,
      );
    } catch (err) {
      if (this.destroyed) return;
      this.joiningRoomId = null;
      this.noticeMessage =
        err instanceof ApiError || err instanceof Error
          ? err.message
          : 'Could not rejoin lobby.';
      this.renderNoticeRegion();
      void this.refresh();
    }
  }

  private async handleDirectJoin(
    room: PublicRoomSummary,
    asSpectator: boolean,
  ): Promise<void> {
    if (this.joiningRoomId) return;
    this.joiningRoomId = room.roomId;
    this.renderListRegion();
    try {
      const joined = await joinRoom({
        roomId: room.roomId,
        passcode: '',
        displayName: this.playerName,
        asSpectator,
      });
      if (this.destroyed) return;
      this.joiningRoomId = null;
      this.props.onEnterRoom(
        {
          roomId: room.roomId,
          memberId: joined.memberId,
          token: joined.joinToken,
          displayName: this.playerName,
        },
        joined.state,
      );
    } catch (err) {
      if (this.destroyed) return;
      this.joiningRoomId = null;
      this.renderListRegion();
      if (
        err instanceof ApiError &&
        (err.status === 401 || err.code === 'INVALID_PASSCODE')
      ) {
        this.openPasscodeModal(room, {
          asSpectator,
          initialError: err.message,
        });
        return;
      }
      this.noticeMessage =
        err instanceof ApiError || err instanceof Error
          ? err.message
          : 'Failed to join lobby.';
      this.renderNoticeRegion();
    }
  }

  private async handleLockRoomCreation(): Promise<void> {
    this.hostAuthBtn.disabled = true;
    try {
      await logoutAuth();
    } catch {
      // Clear local host-unlocked state even if request fails
    } finally {
      if (!this.destroyed) {
        this.hostAuthBtn.disabled = false;
        this.hostAuthenticated = false;
        this.syncHostAuthUi();
        this.props.onHostAuthChange?.(false);
      }
    }
  }

  private openModalShell(options: {
    titleId: string;
    dialogClassName?: string;
    blocking?: boolean;
    triggerEl?: HTMLElement | null;
    fallbackReturnFocus?: () => HTMLElement | null;
    onCancel?: () => void;
    content: HTMLElement;
  }): HTMLElement {
    this.closeActiveModal(false);

    const overlay = el('dialog', {
      className: 'modal-overlay room-browser-modal-overlay',
      attrs: {
        role: 'dialog',
        'aria-modal': 'true',
        'aria-labelledby': options.titleId,
      },
    });
    const panel = el('div', {
      className: `panel modal-dialog ${options.dialogClassName ?? ''}`.trim(),
    }, options.content);
    overlay.append(panel);
    this.disposeModal = openModal(overlay, {
      trigger: options.triggerEl,
      fallbackFocus: options.fallbackReturnFocus,
      blocking: () => Boolean(options.blocking),
      onCancel: () => {
        this.closeActiveModal(true);
        options.onCancel?.();
      },
    });
    return panel;
  }

  private closeActiveModal(restoreFocus: boolean): void {
    this.activeCreate = undefined;
    this.disposeModal?.(restoreFocus);
    this.disposeModal = undefined;
  }

  private openNameModal(options: {
    blocking: boolean;
    triggerEl?: HTMLElement | null;
  }): void {
    const titleId = 'player-name-modal-title';
    const body = el('div', { className: 'modal-body' });

    const header = el(
      'div',
      { className: 'modal-header' },
      el('h2', {
        className: 'panel-title',
        text: options.blocking ? 'Choose Your Player Name' : 'Change Player Name',
        attrs: { id: titleId },
      }),
    );

    if (!options.blocking) {
      const closeBtn = el('button', {
        className: 'btn btn-ghost btn-xs modal-close-btn',
        text: '×',
        attrs: {
          type: 'button',
          'aria-label': 'Close player name dialog',
          title: 'Close',
        },
      });
      closeBtn.addEventListener('click', () => {
        this.closeActiveModal(true);
      });
      header.append(closeBtn);
    }

    const errorId = 'player-name-modal-error';
    const errorEl = el('div', {
      className: 'alert-banner is-error',
      attrs: { id: errorId, role: 'alert' },
    });
    errorEl.hidden = true;

    const input = el('input', {
      className: 'input',
      attrs: {
        id: 'player-name-modal-input',
        name: 'playerName',
        type: 'text',
        maxlength: '32',
        placeholder: 'Commander',
        autocomplete: 'nickname',
        required: '',
      },
    });
    input.value = this.playerName;

    const setNameError = (msg: string) => {
      errorEl.textContent = msg;
      errorEl.hidden = !msg;
      if (msg) {
        input.setAttribute('aria-invalid', 'true');
        input.setAttribute('aria-describedby', errorId);
      } else {
        input.removeAttribute('aria-invalid');
        input.removeAttribute('aria-describedby');
      }
    };
    input.addEventListener('input', () => {
      if (!errorEl.hidden || input.getAttribute('aria-invalid') === 'true') {
        setNameError('');
      }
    });

    const form = el(
      'form',
      { className: 'stack-form', attrs: { novalidate: '' } },
      el('p', {
        className: 'field-hint',
        text: options.blocking
          ? 'Enter the display name you want to use in lobbies and in-game.'
          : 'Updates your saved display name for future lobbies.',
      }),
      errorEl,
      el(
        'div',
        { className: 'field' },
        el('label', {
          className: 'field-label',
          text: 'Player Name',
          attrs: { for: 'player-name-modal-input' },
        }),
        input,
      ),
    );

    const actions = el('div', { className: 'modal-actions' });
    if (!options.blocking) {
      const cancelBtn = el('button', {
        className: 'btn btn-ghost btn-sm',
        text: 'Cancel',
        attrs: { type: 'button' },
      });
      cancelBtn.addEventListener('click', () => {
        this.closeActiveModal(true);
      });
      actions.append(cancelBtn);
    }
    const saveBtn = el('button', {
      className: 'btn btn-primary btn-sm',
      text: options.blocking ? 'Continue' : 'Save Name',
      attrs: { type: 'submit' },
    });
    actions.append(saveBtn);
    form.append(actions);

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const cleaned = sanitizePlayerName(input.value);
      if (!cleaned) {
        setNameError('Please enter a valid player name (1–32 characters).');
        input.focus();
        return;
      }
      setNameError('');
      const saved = savePlayerName(cleaned);
      this.playerName = saved;
      this.playerNameDisplayEl.textContent = saved;
      this.props.onPlayerNameChange?.(saved);
      this.closeActiveModal(!options.blocking);

      if (this.pendingDeepLinkRoomId && this.hasLoadedOnce) {
        void this.resolvePendingDeepLink();
      }
    });

    body.append(header, form);
    this.openModalShell({
      titleId,
      dialogClassName: 'room-browser-modal-sm',
      blocking: options.blocking,
      triggerEl: options.triggerEl,
      content: body,
    });
    input.focus();
  }

  private openHostUnlockModal(triggerEl?: HTMLElement | null): void {
    const titleId = 'host-unlock-modal-title';
    const body = el('div', { className: 'modal-body' });

    const closeBtn = el('button', {
      className: 'btn btn-ghost btn-xs modal-close-btn',
      text: '×',
      attrs: {
        type: 'button',
        'aria-label': 'Close unlock room creation dialog',
        title: 'Close',
      },
    });
    closeBtn.addEventListener('click', () => {
      this.closeActiveModal(true);
    });

    const header = el(
      'div',
      { className: 'modal-header' },
      el('h2', {
        className: 'panel-title',
        text: 'Unlock Room Creation',
        attrs: { id: titleId },
      }),
      closeBtn,
    );

    const errorId = 'host-unlock-modal-error';
    const errorEl = el('div', {
      className: 'alert-banner is-error',
      attrs: { id: errorId, role: 'alert' },
    });
    errorEl.hidden = true;

    const secretInput = el('input', {
      className: 'input',
      attrs: {
        id: 'host-unlock-secret-input',
        name: 'hostSecret',
        type: 'password',
        placeholder: 'Host secret',
        autocomplete: 'current-password',
        required: '',
      },
    });

    const setSecretError = (msg: string) => {
      errorEl.textContent = msg;
      errorEl.hidden = !msg;
      if (msg) {
        secretInput.setAttribute('aria-invalid', 'true');
        secretInput.setAttribute('aria-describedby', errorId);
      } else {
        secretInput.removeAttribute('aria-invalid');
        secretInput.removeAttribute('aria-describedby');
      }
    };
    secretInput.addEventListener('input', () => {
      if (!errorEl.hidden || secretInput.getAttribute('aria-invalid') === 'true') {
        setSecretError('');
      }
    });

    const cancelBtn = el('button', {
      className: 'btn btn-ghost btn-sm',
      text: 'Cancel',
      attrs: { type: 'button' },
    });
    cancelBtn.addEventListener('click', () => {
      this.closeActiveModal(true);
    });

    const submitBtn = el('button', {
      className: 'btn btn-primary btn-sm',
      text: 'Unlock',
      attrs: { type: 'submit' },
    });

    const form = el(
      'form',
      { className: 'stack-form', attrs: { novalidate: '' } },
      errorEl,
      el(
        'div',
        { className: 'field' },
        el('label', {
          className: 'field-label',
          text: 'Host Secret',
          attrs: { for: 'host-unlock-secret-input' },
        }),
        secretInput,
      ),
      el('div', { className: 'modal-actions' }, cancelBtn, submitBtn),
    );

    let busy = false;
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (busy) return;
      const secret = secretInput.value.trim();
      if (!secret) {
        setSecretError('Host secret is required.');
        secretInput.focus();
        return;
      }

      busy = true;
      setSecretError('');
      submitBtn.disabled = true;
      submitBtn.setAttribute('aria-busy', 'true');
      submitBtn.textContent = 'Unlocking…';

      try {
        await loginHost(secret);
        if (this.destroyed) return;
        this.hostAuthenticated = true;
        this.syncHostAuthUi();
        this.props.onHostAuthChange?.(true);
        this.closeActiveModal(true);
      } catch (err) {
        if (this.destroyed) return;
        busy = false;
        submitBtn.disabled = false;
        submitBtn.removeAttribute('aria-busy');
        submitBtn.textContent = 'Unlock';
        setSecretError(
          err instanceof ApiError || err instanceof Error
            ? err.message
            : 'Invalid host secret.',
        );
        secretInput.focus();
      }
    });

    body.append(header, form);
    this.openModalShell({
      titleId,
      dialogClassName: 'room-browser-modal-sm',
      blocking: false,
      triggerEl,
      content: body,
    });
    secretInput.focus();
  }

  private openPasscodeModal(
    room: PublicRoomSummary,
    options: {
      asSpectator: boolean;
      triggerEl?: HTMLElement | null;
      initialError?: string;
      isDeepLink?: boolean;
    },
  ): void {
    const titleId = 'passcode-modal-title';
    const body = el('div', { className: 'modal-body' });

    const cancelDeepLink = () => {
      if (options.isDeepLink) {
        this.props.onDeepLinkCancelled?.();
      }
    };

    const closeBtn = el('button', {
      className: 'btn btn-ghost btn-xs modal-close-btn',
      text: '×',
      attrs: {
        type: 'button',
        'aria-label': 'Close passcode dialog',
        title: 'Close',
      },
    });
    closeBtn.addEventListener('click', () => {
      this.closeActiveModal(true);
      cancelDeepLink();
    });

    const header = el(
      'div',
      { className: 'modal-header' },
      el('h2', {
        className: 'panel-title',
        text: options.asSpectator
          ? `Spectate ${room.title || room.roomId}`
          : `Join ${room.title || room.roomId}`,
        attrs: { id: titleId },
      }),
      closeBtn,
    );

    const errorId = 'passcode-modal-error';
    const errorEl = el('div', {
      className: 'alert-banner is-error',
      attrs: { id: errorId, role: 'alert' },
    });

    const passcodeInput = el('input', {
      className: 'input',
      attrs: {
        id: 'passcode-modal-input',
        name: 'passcode',
        type: 'password',
        placeholder: 'Enter room passcode',
        autocomplete: 'off',
        required: '',
      },
    });

    const setPasscodeError = (msg: string) => {
      errorEl.textContent = msg;
      errorEl.hidden = !msg;
      if (msg) {
        passcodeInput.setAttribute('aria-invalid', 'true');
        passcodeInput.setAttribute('aria-describedby', errorId);
      } else {
        passcodeInput.removeAttribute('aria-invalid');
        passcodeInput.removeAttribute('aria-describedby');
      }
    };
    setPasscodeError(options.initialError ?? '');
    passcodeInput.addEventListener('input', () => {
      if (!errorEl.hidden || passcodeInput.getAttribute('aria-invalid') === 'true') {
        setPasscodeError('');
      }
    });

    const cancelBtn = el('button', {
      className: 'btn btn-ghost btn-sm',
      text: 'Cancel',
      attrs: { type: 'button' },
    });
    cancelBtn.addEventListener('click', () => {
      this.closeActiveModal(true);
      cancelDeepLink();
    });

    const submitBtn = el('button', {
      className: 'btn btn-primary btn-sm',
      text: options.asSpectator ? 'Spectate' : 'Join Lobby',
      attrs: { type: 'submit' },
    });

    const form = el(
      'form',
      { className: 'stack-form', attrs: { novalidate: '' } },
      el('p', {
        className: 'field-hint',
        text: 'This lobby is protected with a passcode.',
      }),
      errorEl,
      el(
        'div',
        { className: 'field' },
        el('label', {
          className: 'field-label',
          text: 'Room Passcode',
          attrs: { for: 'passcode-modal-input' },
        }),
        passcodeInput,
      ),
      el('div', { className: 'modal-actions' }, cancelBtn, submitBtn),
    );

    let busy = false;
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (busy) return;
      const passcode = passcodeInput.value;
      if (!passcode.trim()) {
        setPasscodeError('Please enter the room passcode.');
        passcodeInput.focus();
        return;
      }

      busy = true;
      setPasscodeError('');
      submitBtn.disabled = true;
      submitBtn.setAttribute('aria-busy', 'true');
      submitBtn.textContent = options.asSpectator ? 'Spectating…' : 'Joining…';

      try {
        const joined = await joinRoom({
          roomId: room.roomId,
          passcode,
          displayName: this.playerName,
          asSpectator: options.asSpectator,
        });
        if (this.destroyed) return;
        this.closeActiveModal(false);
        this.props.onEnterRoom(
          {
            roomId: room.roomId,
            memberId: joined.memberId,
            token: joined.joinToken,
            displayName: this.playerName,
          },
          joined.state,
        );
      } catch (err) {
        if (this.destroyed) return;
        busy = false;
        submitBtn.disabled = false;
        submitBtn.removeAttribute('aria-busy');
        submitBtn.textContent = options.asSpectator ? 'Spectate' : 'Join Lobby';
        setPasscodeError(
          err instanceof ApiError || err instanceof Error
            ? err.message
            : 'Invalid passcode.',
        );
        passcodeInput.focus();
      }
    });

    body.append(header, form);
    this.openModalShell({
      titleId,
      dialogClassName: 'room-browser-modal-sm',
      blocking: false,
      triggerEl: options.triggerEl,
      fallbackReturnFocus: () => {
        const rowBtns = Array.from(
          this.listRegionEl.querySelectorAll<HTMLElement>('[data-room-action-for]'),
        );
        const matchingBtn =
          rowBtns.find(
            (btn) => btn.getAttribute('data-room-action-for') === room.roomId,
          ) ?? null;
        if (matchingBtn && matchingBtn.isConnected !== false) {
          return matchingBtn;
        }
        return this.listActionsEl.querySelector<HTMLElement>(
          '#room-browser-refresh-btn',
        );
      },
      onCancel: cancelDeepLink,
      content: body,
    });
    passcodeInput.focus();
  }

  private openCreateLobbyModal(triggerEl?: HTMLElement | null): void {
    const titleId = 'create-lobby-modal-title';
    const hostEl = el('div', { className: 'create-lobby-modal-host' });

    const view = new CreateRoomView(hostEl, {
      campaignProgress: this.campaignProgress,
      showLightweightLauncher: this.props.showLightweightLauncher,
      modalMode: true,
      initialInviteRoomId: null,
      initialHostAuthenticated: this.hostAuthenticated,
      playerName: this.playerName,
      onClose: () => {
        this.closeActiveModal(true);
      },
      onHostAuthChanged: (authenticated) => {
        this.hostAuthenticated = authenticated;
        this.syncHostAuthUi();
        this.props.onHostAuthChange?.(authenticated);
        if (!authenticated) {
          this.closeActiveModal(true);
        }
      },
      onEnterRoom: (session, initialState) => {
        this.closeActiveModal(false);
        this.props.onEnterRoom(session, initialState);
      },
    });

    const dialog = this.openModalShell({
      titleId,
      dialogClassName: 'room-browser-modal-lg',
      blocking: false,
      triggerEl,
      content: hostEl,
    });
    this.activeCreate = view;

    const initialFocus =
      dialog.querySelector<HTMLElement>('#host-room-title') ??
      dialog.querySelector<HTMLElement>('[data-host-mode-tab="custom"]') ??
      dialog.querySelector<HTMLElement>('.modal-close-btn');
    initialFocus?.focus();
  }
}
