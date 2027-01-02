import {
  type AdminLiveRoomSummary,
  type AdminLiveRoomsResponse,
  type MatchStatus,
  isMatchStatusActive,
} from '@within-reason/shared';
import { adminCloseRoom, adminStopRoom, ApiError, fetchAdminLiveRooms } from '../../api.js';
import { el } from '../../dom.js';
import { shortModeName } from '../../gameModes.js';
import { formatDurationShort } from '../../components/PostGameInterview.js';
import { buildStatCard } from './summary.js';
import { formatBytes } from './format.js';
import { buildErrorAlert } from './confirmModal.js';

const LIVE_ROOMS_REFRESH_INTERVAL_MS = 10_000;

export function isLiveRoomMatchActive(
  room: Pick<AdminLiveRoomSummary, 'matchStatus'>,
): boolean {
  return isMatchStatusActive(room.matchStatus);
}

export function formatLiveRoomMode(
  room: Pick<AdminLiveRoomSummary, 'mode' | 'gameMode'>,
): string {
  if (room.mode === 'resume' || room.gameMode === 'resume') return 'Resume';
  return shortModeName(room.gameMode);
}

export function formatLiveRoomStatus(status: MatchStatus): string {
  switch (status) {
    case 'IDLE':
      return 'Waiting';
    case 'WAITING_FOR_CLIENTS':
      return 'Waiting for Clients';
    case 'REPLAYING_DEMO':
      return 'Replaying Demo';
    case 'SYNC_BARRIER':
      return 'Syncing';
    case 'LIVE':
      return 'Live';
    case 'STOPPED':
      return 'Stopped';
    case 'ERROR':
      return 'Error';
    default:
      return status;
  }
}

function isValidLiveRoomsResponse(
  data: unknown,
): data is AdminLiveRoomsResponse {
  if (!data || typeof data !== 'object') return false;
  const obj = data as Partial<AdminLiveRoomsResponse>;
  return (
    Boolean(obj.capacity) &&
    typeof obj.capacity?.total === 'number' &&
    typeof obj.capacity?.inUse === 'number' &&
    Boolean(obj.system) &&
    typeof obj.system?.cpuCount === 'number' &&
    Array.isArray(obj.rooms)
  );
}

export class LiveLobbies {
  constructor(
    private readonly render: () => void,
    private readonly isVisible: () => boolean,
    private readonly onSessionExpired: () => void,
  ) {}

  private liveRoomsData: AdminLiveRoomsResponse | null = null;
  private liveRoomsLoading = false;
  private liveRoomsError = '';
  private liveRoomsRequestSeq = 0;
  private liveRoomsAutoRefresh = true;
  private liveRoomsRefreshTimer: number | null = null;
  private pendingLiveRoomAction: {
    roomId: string;
    action: 'stop' | 'close';
  } | null = null;
  private liveRoomActionBusy: {
    roomId: string;
    action: 'stop' | 'close';
  } | null = null;

  private actionSeq = 0;

  get hasContent(): boolean {
    return Boolean(this.liveRoomsData || this.liveRoomsError || this.liveRoomsLoading);
  }

  get roomCount(): number | null {
    return this.liveRoomsData ? this.liveRoomsData.rooms.length : null;
  }

  reset(): void {
    this.liveRoomsRequestSeq++;
    this.actionSeq++;
    this.clearLiveRoomsTimer();
    this.liveRoomsData = null;
    this.liveRoomsLoading = false;
    this.liveRoomsError = '';
    this.pendingLiveRoomAction = null;
    this.liveRoomActionBusy = null;
  }

  clearLiveRoomsTimer(): void {
    if (this.liveRoomsRefreshTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.liveRoomsRefreshTimer);
      this.liveRoomsRefreshTimer = null;
    }
  }

  scheduleLiveRoomsRefresh(): void {
    this.clearLiveRoomsTimer();
    if (
      !this.isVisible() ||
      !this.liveRoomsAutoRefresh ||
      typeof window === 'undefined'
    ) {
      return;
    }
    const timer = window.setTimeout(() => {
      this.liveRoomsRefreshTimer = null;
      if (!this.isVisible() || !this.liveRoomsAutoRefresh) {
        return;
      }
      if (typeof document !== 'undefined' && document.hidden) {
        this.scheduleLiveRoomsRefresh();
        return;
      }
      void this.refreshLiveRooms();
    }, LIVE_ROOMS_REFRESH_INTERVAL_MS);
    (timer as unknown as { unref?: () => void })?.unref?.();
    this.liveRoomsRefreshTimer = timer;
  }

  async refreshLiveRooms(options?: { deferRender?: boolean }): Promise<boolean> {
    const seq = ++this.liveRoomsRequestSeq;
    this.liveRoomsLoading = true;
    this.liveRoomsError = '';
    if (!options?.deferRender) {
      this.render();
    }

    try {
      const data = await fetchAdminLiveRooms();
      if (seq !== this.liveRoomsRequestSeq) {
        return false;
      }
      this.liveRoomsData = isValidLiveRoomsResponse(data) ? data : null;
      if (this.pendingLiveRoomAction && this.liveRoomsData) {
        const target = this.liveRoomsData.rooms.find(
          (r) => r.roomId === this.pendingLiveRoomAction?.roomId,
        );
        if (
          !target ||
          (this.pendingLiveRoomAction.action === 'stop' &&
            !isLiveRoomMatchActive(target))
        ) {
          this.pendingLiveRoomAction = null;
        }
      }
      this.liveRoomsLoading = false;
      this.scheduleLiveRoomsRefresh();
      if (!options?.deferRender) {
        this.render();
      }
      return true;
    } catch (err) {
      if (seq !== this.liveRoomsRequestSeq) {
        return false;
      }
      this.liveRoomsLoading = false;
      if (err instanceof ApiError && err.status === 401) {
        this.onSessionExpired();
        return false;
      }
      this.liveRoomsError =
        err instanceof Error ? err.message : 'Failed to load live lobbies.';
      this.scheduleLiveRoomsRefresh();
      if (!options?.deferRender) {
        this.render();
      }
      return false;
    }
  }

  private async confirmLiveRoomAction(
    roomId: string,
    action: 'stop' | 'close',
  ): Promise<void> {
    const seq = ++this.actionSeq;
    this.pendingLiveRoomAction = null;
    this.liveRoomActionBusy = { roomId, action };
    this.liveRoomsError = '';
    this.render();

    try {
      if (action === 'stop') {
        await adminStopRoom(roomId);
      } else {
        await adminCloseRoom(roomId);
      }
      if (seq !== this.actionSeq) return;
      await this.refreshLiveRooms();
    } catch (err) {
      if (seq !== this.actionSeq) return;
      if (err instanceof ApiError && err.status === 401) {
        this.onSessionExpired();
        return;
      }
      this.liveRoomsError =
        err instanceof Error
          ? err.message
          : action === 'stop'
            ? 'Failed to stop match.'
            : 'Failed to close lobby.';
      this.render();
    } finally {
      if (seq === this.actionSeq && this.liveRoomActionBusy) {
        this.liveRoomActionBusy = null;
        this.render();
      }
    }
  }

  buildLiveLobbiesSection(): HTMLElement {
    const autoRefreshInput = el('input', {
      className: 'admin-live-autorefresh-toggle',
      attrs: { type: 'checkbox' },
    });
    autoRefreshInput.checked = this.liveRoomsAutoRefresh;
    autoRefreshInput.addEventListener('change', () => {
      this.liveRoomsAutoRefresh = autoRefreshInput.checked;
      if (this.liveRoomsAutoRefresh) {
        this.scheduleLiveRoomsRefresh();
      } else {
        this.clearLiveRoomsTimer();
      }
    });

    const autoRefreshLabel = el(
      'label',
      { className: 'admin-filter-toggle' },
      autoRefreshInput,
      'Auto-refresh (10s)',
    );

    const refreshBtn = el('button', {
      className: 'btn btn-secondary btn-sm admin-live-refresh-btn',
      text: this.liveRoomsLoading ? 'Refreshing…' : 'Refresh',
      attrs: { type: 'button' },
    });
    refreshBtn.disabled = this.liveRoomsLoading;
    refreshBtn.addEventListener('click', () => {
      void this.refreshLiveRooms();
    });

    const roomCount = this.liveRoomsData?.rooms.length ?? 0;
    const header = el(
      'div',
      { className: 'admin-live-header' },
      el('h3', {
        className: 'admin-section-heading',
        text: `Live Lobbies (${roomCount})`,
      }),
      el(
        'div',
        { className: 'admin-live-controls' },
        autoRefreshLabel,
        refreshBtn,
      ),
    );

    const panel = el(
      'section',
      {
        className: 'panel admin-live-lobbies-panel',
        attrs: { 'aria-label': 'Live Lobbies' },
      },
      header,
    );

    if (this.liveRoomsError) {
      panel.append(
        buildErrorAlert(
          this.liveRoomsError,
          () => void this.refreshLiveRooms(),
          'admin-live-error',
        ),
      );
    }

    const data = this.liveRoomsData;
    if (!data) {
      if (!this.liveRoomsError) {
        panel.append(
          el('p', {
            className: 'field-hint',
            text: this.liveRoomsLoading
              ? 'Loading live lobbies…'
              : 'Live lobby status unavailable.',
          }),
        );
      }
      return panel;
    }

    const { capacity, system, rooms } = data;
    const waitingCount = rooms.filter((r) => !isLiveRoomMatchActive(r)).length;
    const usedMemBytes = Math.max(0, system.totalMemBytes - system.freeMemBytes);
    const portRangeText =
      capacity.total > 0
        ? capacity.basePort === capacity.maxPort
          ? `UDP ${capacity.basePort}`
          : `UDP ${capacity.basePort}–${capacity.maxPort}`
        : '—';

    const statsStrip = el(
      'div',
      { className: 'admin-live-stats-grid admin-live-stats-grid--six' },
      buildStatCard(
        'Server Pool',
        `${capacity.inUse} / ${capacity.total} in use (${portRangeText})`,
        capacity.total > 0 && capacity.inUse >= capacity.total ? 'is-danger' : '',
      ),
      buildStatCard('Waiting Lobbies', String(waitingCount)),
      buildStatCard(
        'CPU / 1m Load',
        `${system.cpuCount} cores · ${system.loadAvg1m.toFixed(2)}`,
      ),
      buildStatCard(
        'Host RAM',
        `${formatBytes(usedMemBytes)} / ${formatBytes(system.totalMemBytes)}`,
      ),
      buildStatCard('Node RSS', formatBytes(system.processRssBytes)),
      buildStatCard('Replay Buffer', formatBytes(system.replayBufferBytes)),
    );
    panel.append(statsStrip);

    if (rooms.length === 0) {
      panel.append(
        el('p', {
          className: 'field-hint admin-live-empty',
          text: 'No active or waiting lobbies.',
        }),
      );
      return panel;
    }

    const tbody = el('tbody');
    for (const room of rooms) {
      const busyAction =
        this.liveRoomActionBusy?.roomId === room.roomId
          ? this.liveRoomActionBusy.action
          : null;
      const isBusy = busyAction !== null;
      const isConfirmStop =
        this.pendingLiveRoomAction?.roomId === room.roomId &&
        this.pendingLiveRoomAction.action === 'stop';
      const isConfirmClose =
        this.pendingLiveRoomAction?.roomId === room.roomId &&
        this.pendingLiveRoomAction.action === 'close';

      const lobbyCell = el(
        'td',
        undefined,
        el('div', { className: 'admin-cell-main', text: room.title }),
        el('div', {
          className: 'admin-cell-sub admin-mono',
          text: `${room.roomId}${room.hasPasscode ? ' · passcode' : ''}`,
        }),
      );

      const modeCell = el(
        'td',
        undefined,
        el('span', {
          className: `admin-mode-badge mode-${room.gameMode}`,
          text: formatLiveRoomMode(room),
        }),
      );

      const mapCell = el('td', undefined, room.mapName);
      const hostCell = el('td', undefined, room.hostName);

      const playersCell = el(
        'td',
        { className: 'admin-mono' },
        `${room.humanPlayerCount} (${room.connectedCount} online)`,
      );

      const statusCell = el(
        'td',
        undefined,
        el('span', {
          className: `admin-live-status-badge status-${room.matchStatus.toLowerCase()}`,
          text: formatLiveRoomStatus(room.matchStatus),
        }),
      );

      const portCell = el(
        'td',
        { className: 'admin-mono' },
        room.assignedPort !== null ? String(room.assignedPort) : '—',
      );

      const durationCell = el(
        'td',
        { className: 'admin-mono' },
        room.durationSeconds !== null
          ? formatDurationShort(room.durationSeconds)
          : '—',
      );

      const processCell = el(
        'td',
        { className: 'admin-mono' },
        String(room.processCount),
      );

      const actionsCell = el('td', {
        className: 'admin-actions-cell admin-live-actions-cell',
      });

      if (isConfirmStop || isConfirmClose) {
        const actionKind = isConfirmStop ? 'stop' : 'close';
        const confirmBtn = el('button', {
          className: `btn btn-danger btn-xs ${
            isConfirmStop
              ? 'admin-live-confirm-stop-btn'
              : 'admin-live-confirm-close-btn'
          }`,
          text: isConfirmStop ? 'Confirm Stop?' : 'Confirm Close?',
          attrs: {
            type: 'button',
            'aria-label': isConfirmStop
              ? `Confirm stopping match in ${room.title}`
              : `Confirm closing lobby ${room.title}`,
          },
        });
        confirmBtn.disabled = isBusy;
        confirmBtn.addEventListener('click', () => {
          void this.confirmLiveRoomAction(room.roomId, actionKind);
        });

        const cancelBtn = el('button', {
          className: 'btn btn-ghost btn-xs admin-live-cancel-action-btn',
          text: 'Cancel',
          attrs: {
            type: 'button',
            'aria-label': `Cancel action for ${room.title}`,
          },
        });
        cancelBtn.disabled = isBusy;
        cancelBtn.addEventListener('click', () => {
          this.pendingLiveRoomAction = null;
          this.render();
        });

        actionsCell.append(confirmBtn, cancelBtn);
      } else {
        if (isLiveRoomMatchActive(room)) {
          const stopBtn = el('button', {
            className: 'btn btn-danger btn-xs admin-live-stop-btn',
            text: busyAction === 'stop' ? 'Stopping…' : 'Stop Match',
            attrs: {
              type: 'button',
              'aria-label': `Stop match in ${room.title}`,
            },
          });
          stopBtn.disabled = isBusy;
          stopBtn.addEventListener('click', () => {
            this.pendingLiveRoomAction = {
              roomId: room.roomId,
              action: 'stop',
            };
            this.render();
          });
          actionsCell.append(stopBtn);
        }

        const closeBtn = el('button', {
          className: 'btn btn-danger btn-xs admin-live-close-btn',
          text: busyAction === 'close' ? 'Closing…' : 'Close Lobby',
          attrs: {
            type: 'button',
            'aria-label': `Close lobby ${room.title}`,
          },
        });
        closeBtn.disabled = isBusy;
        closeBtn.addEventListener('click', () => {
          this.pendingLiveRoomAction = {
            roomId: room.roomId,
            action: 'close',
          };
          this.render();
        });
        actionsCell.append(closeBtn);
      }

      const row = el(
        'tr',
        {
          className: 'admin-live-room-row',
          attrs: { 'data-room-id': room.roomId },
        },
        lobbyCell,
        modeCell,
        mapCell,
        hostCell,
        playersCell,
        statusCell,
        portCell,
        durationCell,
        processCell,
        actionsCell,
      );
      tbody.append(row);
    }

    const table = el(
      'table',
      { className: 'admin-live-table' },
      el('caption', { className: 'visually-hidden', text: 'Live lobbies' }),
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
          el('th', { text: 'Port', attrs: { scope: 'col' } }),
          el('th', { text: 'Duration', attrs: { scope: 'col' } }),
          el('th', { text: 'Procs', attrs: { scope: 'col' } }),
          el('th', { text: 'Actions', attrs: { scope: 'col' } }),
        ),
      ),
      tbody,
    );

    panel.append(el('div', { className: 'admin-table-wrap' }, table));
    return panel;
  }
}
