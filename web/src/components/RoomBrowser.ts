import { desktopDownloadPanel } from '../desktop.js';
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
import { buildLauncherDownloadBox } from './LauncherDownloadBox.js';

export const ROOM_BROWSER_POLL_INTERVAL_MS = 10_000;

export interface RoomBrowserProps {
  onOpenGuide?: (event: MouseEvent) => void;
  showLightweightLauncher?: boolean;
  account?: import('@within-reason/shared').PlayerAccount | null;
  initialHostAuthenticated?: boolean;
  initialNotice?: string;
  initialDeepLinkRoomId?: string | null;
  onEnterRoom: (session: AuthSession, initialState: RoomState) => void;
  onHostAuthChange?: (authenticated: boolean) => void;
  onPlayerNameChange?: (name: string) => void;
  onDeepLinkCancelled?: () => void;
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

  private playerNameDisplayEl!: HTMLElement;
  private changeNameBtn!: HTMLButtonElement;
  private hostAuthBtn!: HTMLButtonElement;
  private listActionsEl!: HTMLElement;
  private noticeRegionEl!: HTMLElement;
  private capacityRegionEl!: HTMLElement;
  private listRegionEl!: HTMLElement;

  private campaignProgress?: Record<string, number>;
  private activeCreate?: CreateRoomView;
  private activeModalOverlay: HTMLElement | null = null;
  private activeModalKeyHandler: ((e: KeyboardEvent) => void) | null = null;
  private activeModalReturnFocus: HTMLElement | null = null;
  private activeModalFallbackReturnFocus: (() => HTMLElement | null) | null =
    null;
  private activeModalBlocking = false;
  private activeModalOnCancel: (() => void) | null = null;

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

  async refresh(): Promise<void> {
    if (this.destroyed) return;
    const seq = ++this.fetchSeq;
    this.loading = true;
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
      this.renderCapacityRegion();
      this.renderListRegion();

      if (this.pendingDeepLinkRoomId && this.playerName) {
        void this.resolvePendingDeepLink();
      }
    } catch (err) {
      if (this.destroyed || seq !== this.fetchSeq) return;
      this.loading = false;
      this.loadError =
        err instanceof ApiError || err instanceof Error
          ? err.message
          : 'Failed to load active lobbies';
      this.renderCapacityRegion();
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

    const guideLink = el('a', {
      className: 'guide-link',
      attrs: { href: '/#guide', target: '_blank', rel: 'noopener', title: 'Open Field guide in a separate window' },
    }, el('strong', { text: 'Field guide' }), el('span', { text: 'Factions, units & buildings' }));
    if (this.props.onOpenGuide) guideLink.addEventListener('click', this.props.onOpenGuide);
    const topControls = el(
      'div',
      { className: 'room-browser-topbar' },
      identityGroup,
      guideLink,
      el('div', { className: 'room-browser-host-controls' },
        this.props.account && el('a', { className: 'btn btn-secondary btn-xs', text: 'Match history', attrs: { href: '/#history' } }),
        this.props.account?.admin && el('a', { className: 'btn btn-secondary btn-xs', text: 'Admin portal', attrs: { href: '/#admin' } }),
        this.props.account ? accountControls(this.props.account) : this.hostAuthBtn,
      ),
    );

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
    this.listActionsEl = el('div', { className: 'room-browser-list-actions' });
    this.renderListHeaderActions();

    const listPanelHeader = el(
      'div',
      { className: 'room-browser-list-header' },
      el('h2', {
        className: 'panel-title',
        text: 'Active Lobbies',
        attrs: { id: 'room-browser-heading' },
      }),
      this.listActionsEl,
    );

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
      this.listRegionEl,
    );

    const mainGrid = el(
      'div',
      { className: 'room-browser-main-grid' },
      listPanel,
      buildChangelogPanel(undefined, this.props.showLightweightLauncher),
    );

    const desktop = desktopDownloadPanel('compact');
    if (desktop) container.append(desktop);
    container.append(
      topControls,
      this.noticeRegionEl,
      this.capacityRegionEl,
      mainGrid,
    );
    if (this.props.showLightweightLauncher) container.append(
      buildLauncherDownloadBox({ variant: 'details', open: false }),
    );
    this.root.append(container);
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

    const refreshBtn = el('button', {
      className: 'btn btn-secondary btn-xs',
      text: 'Refresh',
      attrs: {
        type: 'button',
        id: 'room-browser-refresh-btn',
      },
    });
    refreshBtn.addEventListener('click', () => {
      void this.refresh();
    });
    this.listActionsEl.append(refreshBtn);
  }

  private syncHostAuthUi(): void {
    this.hostAuthBtn.textContent = this.hostAuthenticated
      ? 'Lock room creation'
      : 'Unlock room creation';
    this.renderListHeaderActions();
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

  private renderListRegion(): void {
    clearChildren(this.listRegionEl);

    if (this.loadError) {
      const retryBtn = el('button', {
        className: 'btn btn-secondary btn-sm',
        text: 'Retry',
        attrs: { type: 'button' },
      });
      retryBtn.addEventListener('click', () => {
        void this.refresh();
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
      const hint = this.hostAuthenticated
        ? 'Click Create lobby above to start a new game.'
        : this.props.account ? 'A player with hosting access can create a lobby.'
          : 'Unlock room creation in the top bar to host a new lobby.';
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
        ),
      );
      return;
    }

    const tbody = el('tbody');
    for (const room of this.rooms) {
      tbody.append(this.buildRoomRow(room));
    }

    const table = el(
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
      tbody,
    );

    this.listRegionEl.append(
      el('div', { className: 'room-browser-table-wrap' }, table),
    );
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
          el('button', {
            className: 'btn btn-secondary btn-xs is-unavailable',
            text: 'Spectating unavailable',
            attrs: {
              type: 'button',
              disabled: '',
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

    this.activeModalBlocking = Boolean(options.blocking);
    this.activeModalOnCancel = options.onCancel ?? null;
    this.activeModalReturnFocus =
      options.triggerEl ??
      (document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null);
    this.activeModalFallbackReturnFocus = options.fallbackReturnFocus ?? null;

    const overlay = el('div', {
      className: 'modal-overlay room-browser-modal-overlay',
    });

    const dialog = el(
      'div',
      {
        className: `panel modal-dialog ${options.dialogClassName ?? ''}`.trim(),
        attrs: {
          role: 'dialog',
          'aria-modal': 'true',
          'aria-labelledby': options.titleId,
        },
      },
      options.content,
    );

    overlay.addEventListener('click', (e) => {
      if (e.target === overlay && !this.activeModalBlocking) {
        const cancelCb = this.activeModalOnCancel;
        this.closeActiveModal(true);
        cancelCb?.();
      }
    });

    this.activeModalKeyHandler = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !this.activeModalBlocking) {
        e.preventDefault();
        const cancelCb = this.activeModalOnCancel;
        this.closeActiveModal(true);
        cancelCb?.();
      }
    };
    document.addEventListener('keydown', this.activeModalKeyHandler);

    overlay.append(dialog);
    document.body.append(overlay);
    this.activeModalOverlay = overlay;
    return dialog;
  }

  private closeActiveModal(restoreFocus: boolean): void {
    this.activeCreate = undefined;
    if (this.activeModalKeyHandler) {
      document.removeEventListener('keydown', this.activeModalKeyHandler);
      this.activeModalKeyHandler = null;
    }
    if (this.activeModalOverlay) {
      this.activeModalOverlay.remove();
      this.activeModalOverlay = null;
    }
    const returnFocus = this.activeModalReturnFocus;
    const fallbackFocusFn = this.activeModalFallbackReturnFocus;
    this.activeModalReturnFocus = null;
    this.activeModalFallbackReturnFocus = null;
    this.activeModalBlocking = false;
    this.activeModalOnCancel = null;

    if (restoreFocus) {
      let target: HTMLElement | null =
        returnFocus && returnFocus.isConnected !== false ? returnFocus : null;
      if (!target && fallbackFocusFn) {
        const candidate = fallbackFocusFn();
        if (candidate && candidate.isConnected !== false) {
          target = candidate;
        }
      }
      target?.focus({ preventScroll: true });
    }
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

    const errorEl = el('div', {
      className: 'alert-banner is-error',
      attrs: { role: 'alert' },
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
        errorEl.textContent =
          'Please enter a valid player name (1–32 characters).';
        errorEl.hidden = false;
        input.setAttribute('aria-invalid', 'true');
        input.focus();
        return;
      }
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

    const errorEl = el('div', {
      className: 'alert-banner is-error',
      attrs: { role: 'alert' },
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
        errorEl.textContent = 'Host secret is required.';
        errorEl.hidden = false;
        secretInput.focus();
        return;
      }

      busy = true;
      errorEl.hidden = true;
      submitBtn.disabled = true;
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
        submitBtn.textContent = 'Unlock';
        errorEl.textContent =
          err instanceof ApiError || err instanceof Error
            ? err.message
            : 'Invalid host secret.';
        errorEl.hidden = false;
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

    const errorEl = el('div', {
      className: 'alert-banner is-error',
      text: options.initialError ?? '',
      attrs: { role: 'alert' },
    });
    errorEl.hidden = !options.initialError;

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
        errorEl.textContent = 'Please enter the room passcode.';
        errorEl.hidden = false;
        passcodeInput.focus();
        return;
      }

      busy = true;
      errorEl.hidden = true;
      submitBtn.disabled = true;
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
        submitBtn.textContent = options.asSpectator ? 'Spectate' : 'Join Lobby';
        errorEl.textContent =
          err instanceof ApiError || err instanceof Error
            ? err.message
            : 'Invalid passcode.';
        errorEl.hidden = false;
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
