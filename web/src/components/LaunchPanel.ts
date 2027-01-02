import type {
  LaunchPayload,
  RoomState,
  ServerCapacityInfo,
} from '@within-reason/shared';

import { ApiError, fetchLaunchPayload } from '../api.js';
import { isLastTollRoom, isScavRoom } from '../customLobbyLogic.js';
import {
  clearChildren,
  el,
  makeCopyButton,
} from '../dom.js';
import { captureFocus, restoreFocus } from '../features/lobby/focusGuard.js';
import {
  buildCliFallbackCommand,
  buildLaunchUri,
  formatFramesAsTime,
  formatLaunchButtonLabel,
  formatMatchStatusLabel,
  formatSyncBarrierCaption,
  getInGameSlotStatus,
  getLaunchDisabledReason,
  getMatchStartReadiness,
  isLaunchEnabled,
  isMatchStatusActive,
  isSpectatorSlot,
  shouldInvalidateLaunchPreview,
} from '../rosterLogic.js';

export interface LaunchPanelProps {
  pending?: () => readonly import('@within-reason/shared').ClientWsMessage[];
  showLightweightLauncher?: boolean;
  onSetReady: (ready: boolean) => void;
  onStartMatch: () => void;
  onForceStart: () => void;
  onStopMatch: () => void;
  onLeaveRoom?: () => void;
  onKickMember?: (memberId: string) => void;
  onGrantEditAccess?: (memberId: string) => void;
  onRevokeEditAccess?: (memberId: string) => void;
  onCloseLobby?: () => void;
  fetchCapacity?: () => Promise<ServerCapacityInfo>;
  onCollapsedChange?: (collapsed: boolean) => void;
  onLaunchClicked?: () => void;
}

const SIDEBAR_COLLAPSED_STORAGE_KEY = 'within_reason_sidebar_collapsed';
export const ACTIVE_LAUNCH_STORAGE_KEY = 'within_reason_active_launch';
export const ACTIVE_LAUNCH_CHANNEL_NAME = 'within_reason_active_launch';
export const CAPACITY_POLL_INTERVAL_MS = 10_000;
const ACTIVE_LAUNCH_TTL_MS = 2 * 60 * 60 * 1000;

export interface ActiveLaunchRecord {
  roomId: string;
  launchedAt: number;
}

function readStoredActiveLaunch(): ActiveLaunchRecord | null {
  try {
    const raw = window.localStorage.getItem(ACTIVE_LAUNCH_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ActiveLaunchRecord>;
    if (
      typeof parsed?.roomId !== 'string' ||
      parsed.roomId.length === 0 ||
      typeof parsed?.launchedAt !== 'number' ||
      !Number.isFinite(parsed.launchedAt)
    ) {
      return null;
    }
    if (Date.now() - parsed.launchedAt > ACTIVE_LAUNCH_TTL_MS) {
      window.localStorage.removeItem(ACTIVE_LAUNCH_STORAGE_KEY);
      return null;
    }
    return { roomId: parsed.roomId, launchedAt: parsed.launchedAt };
  } catch {
    return null;
  }
}

function writeStoredActiveLaunch(record: ActiveLaunchRecord): void {
  try {
    window.localStorage.setItem(
      ACTIVE_LAUNCH_STORAGE_KEY,
      JSON.stringify(record),
    );
  } catch {
    // Ignore storage quota / unavailable localStorage
  }
}

export function clearStoredActiveLaunch(roomId?: string): void {
  try {
    if (roomId) {
      const existing = readStoredActiveLaunch();
      if (existing && existing.roomId !== roomId) {
        return;
      }
    }
    window.localStorage.removeItem(ACTIVE_LAUNCH_STORAGE_KEY);
  } catch {
    // Ignore storage failures
  }
  try {
    if (typeof BroadcastChannel === 'function') {
      const ch = new BroadcastChannel(ACTIVE_LAUNCH_CHANNEL_NAME);
      ch.postMessage({ type: 'launch_cleared', roomId: roomId ?? null });
      ch.close();
    }
  } catch {
    // Ignore BroadcastChannel failures
  }
}

function loadSidebarCollapsed(): boolean {
  try {
    const stored = window.localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY);
    if (stored === 'true') return true;
    if (stored === 'false') return false;
    if (typeof window.innerWidth === 'number' && window.innerWidth >= 1200) {
      return false;
    }
    return true;
  } catch {
    return true;
  }
}

function saveSidebarCollapsed(collapsed: boolean): void {
  try {
    window.localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, String(collapsed));
  } catch {
    // Ignore storage quota / private-browsing failures
  }
}

export class LaunchPanel {
  private readonly root: HTMLElement;
  private readonly props: LaunchPanelProps;
  private launchPreview: LaunchPayload | null = null;
  private launchPreviewError = '';
  private blockedLaunch = '';
  private inspectingLaunch = false;
  private lastClaimedPlayerNum: number | null | undefined = undefined;
  private lastReplayKey: string | null = null;
  private previewGeneration = 0;
  private serverLogOpen = false;
  private collapsed = loadSidebarCollapsed();
  private confirmingStopMatch = false;
  private stopConfirmTimer: ReturnType<typeof setTimeout> | null = null;
  private confirmingForceStart = false;
  private forceStartConfirmTimer: ReturnType<typeof setTimeout> | null = null;
  private confirmingCloseLobby = false;
  private closeLobbyConfirmTimer: ReturnType<typeof setTimeout> | null = null;
  private confirmingKickMemberId: string | null = null;
  private kickConfirmTimer: ReturnType<typeof setTimeout> | null = null;
  private secondLaunchDismissTimer: ReturnType<typeof setTimeout> | null = null;
  private capacity: ServerCapacityInfo | null = null;
  private capacityPollTimer: ReturnType<typeof setInterval> | null = null;
  private capacityRequestSeq = 0;
  private visibilityListenerAttached = false;
  private destroyed = false;
  private prevMatchActive: boolean | null = null;
  private launchChannel: BroadcastChannel | null = null;
  private remoteActiveLaunch: ActiveLaunchRecord | null = null;
  private pendingSecondLaunch: {
    existingRoomId: string;
    launchUri: string;
  } | null = null;
  private latestRenderArgs: {
    state: RoomState;
    currentMemberId: string | null;
    joinToken: string;
    isHost: boolean;
  } | null = null;

  private readonly onVisibilityChange = (): void => {
    if (
      typeof document !== 'undefined' &&
      document.visibilityState === 'visible'
    ) {
      void this.refreshCapacity();
    }
  };

  constructor(root: HTMLElement, props: LaunchPanelProps) {
    this.root = root;
    this.props = props;
    this.initLaunchChannel();
  }

  private initLaunchChannel(): void {
    try {
      if (typeof BroadcastChannel !== 'function') return;
      const ch = new BroadcastChannel(ACTIVE_LAUNCH_CHANNEL_NAME);
      ch.addEventListener('message', (event: MessageEvent) => {
        const data = event.data as
          | { type?: unknown; roomId?: unknown; launchedAt?: unknown }
          | null
          | undefined;
        if (!data || typeof data !== 'object') return;
        if (
          data.type === 'launch_started' &&
          typeof data.roomId === 'string' &&
          data.roomId.length > 0 &&
          typeof data.launchedAt === 'number' &&
          Number.isFinite(data.launchedAt)
        ) {
          this.remoteActiveLaunch = {
            roomId: data.roomId,
            launchedAt: data.launchedAt,
          };
        } else if (data.type === 'launch_cleared') {
          if (
            !data.roomId ||
            (typeof data.roomId === 'string' &&
              this.remoteActiveLaunch?.roomId === data.roomId)
          ) {
            this.remoteActiveLaunch = null;
          }
        }
      });
      this.launchChannel = ch;
    } catch {
      this.launchChannel = null;
    }
  }

  private closeLaunchChannel(): void {
    if (this.launchChannel) {
      try {
        this.launchChannel.close();
      } catch {
        // Ignore close errors
      }
      this.launchChannel = null;
    }
  }

  private getActiveLaunch(): ActiveLaunchRecord | null {
    const stored = readStoredActiveLaunch();
    let remote = this.remoteActiveLaunch;
    if (remote && Date.now() - remote.launchedAt > ACTIVE_LAUNCH_TTL_MS) {
      this.remoteActiveLaunch = null;
      remote = null;
    }
    if (stored && remote) {
      return remote.launchedAt >= stored.launchedAt ? remote : stored;
    }
    return stored ?? remote;
  }

  private recordActiveLaunch(roomId: string): void {
    const record: ActiveLaunchRecord = {
      roomId,
      launchedAt: Date.now(),
    };
    writeStoredActiveLaunch(record);
    try {
      this.launchChannel?.postMessage({
        type: 'launch_started',
        roomId: record.roomId,
        launchedAt: record.launchedAt,
      });
    } catch {
      // Ignore broadcast errors
    }
  }

  private clearActiveLaunch(roomId?: string): void {
    if (
      !roomId ||
      (this.remoteActiveLaunch && this.remoteActiveLaunch.roomId === roomId)
    ) {
      this.remoteActiveLaunch = null;
    }
    try {
      if (roomId) {
        const existing = readStoredActiveLaunch();
        if (!existing || existing.roomId === roomId) {
          window.localStorage.removeItem(ACTIVE_LAUNCH_STORAGE_KEY);
        }
      } else {
        window.localStorage.removeItem(ACTIVE_LAUNCH_STORAGE_KEY);
      }
    } catch {
      // Ignore storage failures
    }
    try {
      this.launchChannel?.postMessage({
        type: 'launch_cleared',
        roomId: roomId ?? null,
      });
    } catch {
      // Ignore broadcast errors
    }
  }

  // The native helper was refused before BAR started. Keep the explanation
  // by the launch control and let the next click retry without a conflict.
  showBlockedLaunch(message: string): void {
    if (!this.latestRenderArgs || this.destroyed) return;
    if (message) this.clearActiveLaunch(this.latestRenderArgs.state.roomId);
    if (this.blockedLaunch === message) return;
    this.blockedLaunch = message;
    this.rerenderLatest();
  }

  private startCapacityPolling(): void {
    if (this.destroyed || !this.props.fetchCapacity) return;
    if (this.capacityPollTimer === null) {
      this.capacityPollTimer = setInterval(() => {
        void this.refreshCapacity();
      }, CAPACITY_POLL_INTERVAL_MS);
      void this.refreshCapacity();
    }
    if (
      !this.visibilityListenerAttached &&
      typeof document !== 'undefined' &&
      typeof document.addEventListener === 'function'
    ) {
      document.addEventListener('visibilitychange', this.onVisibilityChange);
      this.visibilityListenerAttached = true;
    }
  }

  private stopCapacityPolling(): void {
    if (this.capacityPollTimer !== null) {
      clearInterval(this.capacityPollTimer);
      this.capacityPollTimer = null;
    }
    if (
      this.visibilityListenerAttached &&
      typeof document !== 'undefined' &&
      typeof document.removeEventListener === 'function'
    ) {
      document.removeEventListener('visibilitychange', this.onVisibilityChange);
      this.visibilityListenerAttached = false;
    }
  }

  private async refreshCapacity(): Promise<void> {
    const fetcher = this.props.fetchCapacity;
    if (!fetcher || this.destroyed) return;
    if (
      this.latestRenderArgs &&
      isMatchStatusActive(this.latestRenderArgs.state.matchStatus)
    ) {
      return;
    }
    const seq = ++this.capacityRequestSeq;
    try {
      const next = await fetcher();
      if (this.destroyed || seq !== this.capacityRequestSeq) return;
      const changed =
        !this.capacity ||
        this.capacity.available !== next.available ||
        this.capacity.inUse !== next.inUse ||
        this.capacity.total !== next.total;
      this.capacity = next;
      if (changed && this.latestRenderArgs) {
        this.rerenderLatest();
      }
    } catch {
      // Ignore transient capacity polling errors
    }
  }

  destroy(): void {
    this.destroyed = true;
    this.stopCapacityPolling();
    this.clearStopConfirm();
    this.clearForceStartConfirm();
    this.clearCloseLobbyConfirm();
    this.clearKickConfirm();
    this.clearSecondLaunchDismissTimer();
    this.pendingSecondLaunch = null;
    this.closeLaunchChannel();
  }

  private handleLaunchClick(
    e: Event,
    roomId: string,
    launchUri: string,
  ): void {
    const existing = this.getActiveLaunch();
    if (existing) {
      e.preventDefault();
      this.pendingSecondLaunch = {
        existingRoomId: existing.roomId,
        launchUri,
      };
      this.rerenderLatest();
      return;
    }
    this.pendingSecondLaunch = null;
    this.recordActiveLaunch(roomId);
    this.props.onLaunchClicked?.();
  }

  private renderSecondLaunchConfirmBox(roomId: string): HTMLElement | null {
    if (!this.pendingSecondLaunch) return null;
    const { existingRoomId, launchUri } = this.pendingSecondLaunch;
    const warningText =
      existingRoomId === roomId
        ? 'BAR was already launched for this room. Launching a second instance may conflict with your running game.'
        : `BAR appears to already be running from another lobby (${existingRoomId}). Launching a second instance may conflict with your running game.`;

    const cancelBtn = el('button', {
      className: 'btn btn-secondary btn-sm',
      text: 'Cancel',
      attrs: { type: 'button' },
    });
    cancelBtn.addEventListener('click', () => {
      this.pendingSecondLaunch = null;
      this.rerenderLatest();
    });

    const launchAnywayLink = el('a', {
      className: 'btn btn-primary btn-sm second-launch-confirm-btn',
      text: 'Launch anyway',
      attrs: { href: launchUri },
    });
    launchAnywayLink.addEventListener('click', () => {
      this.pendingSecondLaunch = null;
      this.recordActiveLaunch(roomId);
      this.props.onLaunchClicked?.();
      this.clearSecondLaunchDismissTimer();
      this.secondLaunchDismissTimer = setTimeout(() => {
        this.secondLaunchDismissTimer = null;
        if (!this.destroyed) {
          this.rerenderLatest();
        }
      }, 0);
    });

    return el(
      'div',
      {
        className: 'second-launch-confirm-box',
        attrs: {
          role: 'alertdialog',
          'aria-label': 'Confirm second BAR launch',
        },
      },
      el('p', {
        className: 'stop-confirm-text',
        text: warningText,
      }),
      el(
        'div',
        { className: 'stop-confirm-actions' },
        cancelBtn,
        launchAnywayLink,
      ),
    );
  }

  private clearStopConfirm(): void {
    this.confirmingStopMatch = false;
    if (this.stopConfirmTimer !== null) {
      clearTimeout(this.stopConfirmTimer);
      this.stopConfirmTimer = null;
    }
  }

  private clearForceStartConfirm(): void {
    this.confirmingForceStart = false;
    if (this.forceStartConfirmTimer !== null) {
      clearTimeout(this.forceStartConfirmTimer);
      this.forceStartConfirmTimer = null;
    }
  }

  private clearCloseLobbyConfirm(): void {
    this.confirmingCloseLobby = false;
    if (this.closeLobbyConfirmTimer !== null) {
      clearTimeout(this.closeLobbyConfirmTimer);
      this.closeLobbyConfirmTimer = null;
    }
  }

  private clearKickConfirm(): void {
    this.confirmingKickMemberId = null;
    if (this.kickConfirmTimer !== null) {
      clearTimeout(this.kickConfirmTimer);
      this.kickConfirmTimer = null;
    }
  }

  private buildLaunchControl(
    state: RoomState,
    launchUri: string,
    launchEnabled: boolean,
    launchDisabledReason: string,
    playerName: string,
    isSpectator: boolean,
    extraClass = 'btn-lg',
    focusKey = 'launch-cta',
  ): HTMLElement {
    const label = formatLaunchButtonLabel(
      state.matchStatus,
      playerName,
      isSpectator,
    );
    if (!launchEnabled) {
      return el('button', {
        className: `btn btn-launch launch-cta ${extraClass} is-disabled`.trim(),
        text: label,
        attrs: {
          type: 'button',
          disabled: '',
          title: launchDisabledReason,
          'data-focus-key': focusKey,
        },
      });
    }
    const launchLink = el('a', {
      className: `btn btn-launch launch-cta ${extraClass}`.trim(),
      text: label,
      attrs: {
        href: launchUri,
        'data-focus-key': focusKey,
      },
    });
    launchLink.addEventListener('click', (e) => {
      this.handleLaunchClick(e, state.roomId, launchUri);
    });
    return launchLink;
  }

  private clearSecondLaunchDismissTimer(): void {
    if (this.secondLaunchDismissTimer !== null) {
      clearTimeout(this.secondLaunchDismissTimer);
      this.secondLaunchDismissTimer = null;
    }
  }

  private rerenderLatest(): void {
    if (!this.latestRenderArgs) return;
    const { state, currentMemberId, joinToken, isHost } = this.latestRenderArgs;
    this.render(state, currentMemberId, joinToken, isHost);
  }

  isCollapsed(): boolean {
    return this.collapsed;
  }

  private toggleCollapsed(): void {
    this.collapsed = !this.collapsed;
    saveSidebarCollapsed(this.collapsed);
    this.props.onCollapsedChange?.(this.collapsed);
    this.rerenderLatest();
  }

  resetPreview(): void {
    this.launchPreview = null;
    this.launchPreviewError = '';
    this.inspectingLaunch = false;
    this.previewGeneration += 1;
  }

  render(
    state: RoomState,
    currentMemberId: string | null,
    joinToken: string,
    isHost: boolean,
  ): void {
    const focusSnap = captureFocus(this.root);
    this.latestRenderArgs = { state, currentMemberId, joinToken, isHost };
    clearChildren(this.root);

    const me = state.members.find((m) => m.memberId === currentMemberId) ?? null;
    const currentClaimedPlayerNum = me ? me.claimedPlayerNum : null;
    const mutatorKey = (state.customLobby?.mutators ?? [])
      .map((m) => m.id)
      .join(',');
    const replayKey = state.replay
      ? `${state.roomId}:${state.replay.gameId}:${state.replay.unixTime}:${state.replay.totalFrames}`
      : `${state.roomId}:custom:${state.customLobby?.mapName ?? ''}:${state.customLobby?.gameType ?? ''}:${mutatorKey}`;
    if (
      (this.lastReplayKey !== null && this.lastReplayKey !== replayKey) ||
      shouldInvalidateLaunchPreview(
        this.lastClaimedPlayerNum,
        currentClaimedPlayerNum,
      )
    ) {
      this.resetPreview();
    }
    this.lastReplayKey = replayKey;
    this.lastClaimedPlayerNum = currentClaimedPlayerNum;

    const myClaimedSlot =
      me && me.claimedPlayerNum !== null
        ? state.slots.find((s) => s.playerNum === me.claimedPlayerNum) ?? null
        : null;

    const statusInfo = formatMatchStatusLabel(state.matchStatus);
    const activeMatch = isMatchStatusActive(state.matchStatus);
    if (this.prevMatchActive === true && !activeMatch) {
      this.clearActiveLaunch(state.roomId);
      this.blockedLaunch = '';
      this.pendingSecondLaunch = null;
    }
    this.prevMatchActive = activeMatch;

    if (!activeMatch && !this.destroyed && this.props.fetchCapacity) {
      this.startCapacityPolling();
    } else {
      this.stopCapacityPolling();
    }

    if (!isLaunchEnabled(state.matchStatus, state.matchStatusDetail)) {
      this.pendingSecondLaunch = null;
    }
    const otherMembersCount = state.members.filter(
      (m) => m.memberId !== currentMemberId,
    ).length;
    const closeRequiresConfirm = activeMatch || otherMembersCount > 0;

    if (!activeMatch || !isHost) {
      this.clearStopConfirm();
    }
    if (!isHost || !closeRequiresConfirm) {
      this.clearCloseLobbyConfirm();
    }
    if (
      !isHost ||
      activeMatch ||
      (this.confirmingKickMemberId !== null &&
        !state.members.some((m) => m.memberId === this.confirmingKickMemberId))
    ) {
      this.clearKickConfirm();
    }
    if (state.matchStatus !== 'WAITING_FOR_CLIENTS' || !isHost) {
      this.clearForceStartConfirm();
    }

    const readiness = getMatchStartReadiness(state, currentMemberId, isHost);
    const {
      claimedMembers,
      seatedPlayerMembers,
      readyPlayerCount,
      aiSlotCount,
    } = readiness;
    const capacityExhausted =
      !activeMatch && this.capacity !== null && this.capacity.available === 0;
    const canStart = readiness.canStart && !capacityExhausted;
    const startDisabledReason =
      isHost && !activeMatch && !canStart
        ? capacityExhausted
          ? 'Waiting for available game server'
          : readiness.startDisabledReason
        : '';

    const connectedPlayerNums = state.matchTelemetry?.connectedPlayerNums;
    const playerStates = state.matchTelemetry?.playerStates;
    const connectedSeatedCount = activeMatch
      ? claimedMembers.filter(
          (m) =>
            m.claimedPlayerNum !== null &&
            connectedPlayerNums?.includes(m.claimedPlayerNum),
        ).length
      : 0;


    const panel = el('aside', {
      className: `panel launch-panel${this.collapsed ? ' is-collapsed' : ''}`,
      attrs: { 'aria-labelledby': 'launch-heading' },
    });

    const collapseBtn = el('button', {
      className: 'btn btn-ghost btn-xs launch-collapse-btn',
      attrs: {
        type: 'button',
        title: this.collapsed ? 'Expand panel' : 'Collapse panel',
        'aria-expanded': String(!this.collapsed),
        'aria-label': this.collapsed
          ? 'Expand Match Control panel'
          : 'Collapse Match Control panel',
        'data-focus-key': 'launch-collapse',
      },
    },
      el('span', {
        className: 'launch-collapse-desktop',
        text: this.collapsed ? '◂ Expand' : 'Collapse ▸',
        attrs: { 'aria-hidden': 'true' },
      }),
      el('span', {
        className: 'launch-collapse-mobile',
        text: this.collapsed ? '▾ Expand' : 'Collapse ▴',
        attrs: { 'aria-hidden': 'true' },
      }),
    );
    collapseBtn.addEventListener('click', () => {
      this.toggleCollapsed();
    });

    // 1. Live Match Status Header
    const statusBox = this.collapsed
      ? el('div', {
          className: `match-status-box is-compact tone-${statusInfo.tone}`,
          attrs: { 'aria-live': 'polite' },
        },
          el('div', { className: 'status-title-row is-compact' },
            el('h2', {
              className: 'panel-title visually-hidden',
              text: 'Match Control',
              attrs: { id: 'launch-heading' },
            }),
            el('span', {
              className: `status-pill tone-${statusInfo.tone}`,
              text: statusInfo.label,
            }),
            collapseBtn,
          ),
          el('span', {
            className: 'ready-counter launch-compact-counter',
            text: activeMatch
              ? `${connectedSeatedCount}/${claimedMembers.length} in BAR`
              : `${readyPlayerCount}/${seatedPlayerMembers.length} ready`,
          }),
          state.matchError
            ? el('p', {
                className: 'status-error',
                text: state.matchError,
                attrs: { role: 'alert' },
              })
            : null,
        )
      : el('div', {
          className: `match-status-box tone-${statusInfo.tone}`,
          attrs: { 'aria-live': 'polite' },
        },
          el('div', { className: 'status-title-row' },
            el('h2', {
              className: 'panel-title',
              text: 'Match Control',
              attrs: { id: 'launch-heading' },
            }),
            el('div', { className: 'status-title-controls' },
              el('span', {
                className: `status-pill tone-${statusInfo.tone}`,
                text: statusInfo.label,
              }),
              collapseBtn,
            ),
          ),
          state.matchStatusDetail
            ? el('p', { className: 'status-detail', text: state.matchStatusDetail })
            : null,
          state.matchError
            ? el('p', {
                className: 'status-error',
                text: state.matchError,
                attrs: { role: 'alert' },
              })
            : null,
        );

    if (this.blockedLaunch) {
      statusBox.append(el('p', {
        className: 'status-error launch-version-error',
        text: this.blockedLaunch,
        attrs: { role: 'alert' },
      }));
    }

    if (
      state.mode !== 'custom' &&
      state.matchStatus === 'REPLAYING_DEMO' &&
      state.replayProgressFrame !== undefined &&
      state.targetFrame > 0
    ) {
      const progressEl = el('progress', {
        className: 'catchup-progress',
        attrs: {
          max: String(state.targetFrame),
          value: String(Math.min(state.replayProgressFrame, state.targetFrame)),
        },
      });
      const pct = Math.min(
        100,
        Math.round((state.replayProgressFrame / state.targetFrame) * 100),
      );
      statusBox.append(
        progressEl,
        el('span', {
          className: 'progress-caption',
          text: `Replaying demo: ${formatFramesAsTime(state.replayProgressFrame)} / ${formatFramesAsTime(state.targetFrame)} (${pct}%)`,
        }),
      );
    }

    if (
      state.matchStatus === 'SYNC_BARRIER' &&
      state.matchTelemetry?.syncProgress
    ) {
      const sp = state.matchTelemetry.syncProgress;
      if (sp.total > 0) {
        statusBox.append(
          el('progress', {
            className: 'catchup-progress',
            attrs: {
              max: String(sp.total),
              value: String(Math.min(sp.synced, sp.total)),
            },
          }),
        );
      }
      statusBox.append(
        el('span', {
          className: 'progress-caption sync-barrier-caption',
          text: formatSyncBarrierCaption(sp),
        }),
      );
    }

    panel.append(statusBox);

    if (!this.collapsed && state.mode === 'custom' && state.customLobby) {
      const mutators = state.customLobby.mutators ?? [];
      const enabledUnits = state.customLobby.enabledCustomUnits ?? [];
      const packNames = isLastTollRoom(state) ? 'The Order of the Last Toll'
        : enabledUnits.length > 0
          ? `${enabledUnits.length} custom unit${enabledUnits.length === 1 ? '' : 's'} enabled`
          : mutators.map((m) => m.name).join(', ');
      panel.append(
        el('div', { className: 'launch-custom-summary' },
          state.customLobby.title
            ? el('strong', {
                className: 'launch-custom-title',
                text: state.customLobby.title,
              })
            : null,
          el('p', {
            className: 'launch-custom-meta',
            text: state.customLobby.mapName,
            attrs: { title: state.customLobby.gameType },
          }),
          mutators.length > 0
            ? el(
                'div',
                { className: 'launch-mutator-notice' },
                el('span', {
                  className: 'launch-mutator-badge',
                  text: `Custom Pack: ${packNames} (downloaded automatically)`,
                }),
                this.props.showLightweightLauncher && el('span', {
                  className: 'launch-mutator-hint',
                  text: "Update your Within Reason launcher if you haven't grabbed the latest build with mutator support.",
                }),
              )
            : null,
        ),
      );
    }

    // 2. Ready & Host Controls
    const actionRow = el('div', {
      className: `launch-actions${this.collapsed ? ' is-collapsed' : ''}`,
    });

    const pending = this.props.pending?.() ?? [];
    const ready = pending.find(a => a.type === 'set_ready');
    const starting = pending.some(a => a.type === 'start_match');
    const stopping = pending.some(a => a.type === 'stop_match');
    const forcing = pending.some(a => a.type === 'force_start');
    const busy = { disabled: '', 'aria-busy': 'true' };
    const myIsSpectator = isSpectatorSlot(myClaimedSlot);
    if (me && !myIsSpectator) {
      const pressed = ready?.ready ?? me.ready;
      const readyBtn = el('button', {
        className: `btn ${pressed ? 'btn-success' : 'btn-primary'}`,
        text: ready ? (pressed ? 'Ready ✓ · Saving…' : 'Not ready · Saving…') : me.ready ? 'Ready ✓' : 'Mark Ready',
        attrs: {
          type: 'button',
          'aria-pressed': String(pressed),
          'data-focus-key': 'launch-ready',
          ...(ready ? busy : {}),
        },
      });
      readyBtn.addEventListener('click', () => {
        this.props.onSetReady(!me.ready);
      });
      actionRow.append(readyBtn);
    }

    if (isHost) {
      if (!activeMatch) {
        const startBtn = el('button', {
          className: 'btn btn-primary',
          text: starting ? 'Starting…' : 'Start Match',
          attrs: {
            type: 'button',
            'data-focus-key': 'launch-start',
            ...(starting || ready ? busy : canStart
              ? {}
              : { disabled: '', title: startDisabledReason }),
          },
        });
        startBtn.addEventListener('click', () => {
          this.props.onStartMatch();
        });
        actionRow.append(startBtn);
      } else {
        if (state.matchStatus === 'WAITING_FOR_CLIENTS') {
          const connectedCount =
            state.matchTelemetry?.connectedPlayerNums.length ?? 0;
          const canForceStart =
            connectedCount > 0 && !this.confirmingForceStart;
          const forceStartBtn = el('button', {
            className: 'btn btn-secondary',
            text: forcing ? 'Starting…' : 'Force Start',
            attrs: {
              type: 'button',
              ...(forcing || stopping ? busy : canForceStart
                ? {
                    title:
                      'Start now without waiting for missing players (their units will be /take-able)',
                  }
                : {
                    disabled: '',
                    title:
                      connectedCount === 0
                        ? 'Wait for at least 1 player to connect first'
                        : 'Confirm below to force start',
                  }),
            },
          });
          forceStartBtn.addEventListener('click', () => {
            this.clearStopConfirm();
            this.clearCloseLobbyConfirm();
            this.clearForceStartConfirm();
            this.confirmingForceStart = true;
            this.forceStartConfirmTimer = setTimeout(() => {
              this.clearForceStartConfirm();
              if (!this.destroyed) {
                this.rerenderLatest();
              }
            }, 10_000);
            this.rerenderLatest();
          });
          actionRow.append(forceStartBtn);
        }

        const stopBtn = el('button', {
          className: 'btn btn-danger',
          text: stopping ? 'Stopping…' : 'Stop Match',
          attrs: {
            type: 'button',
            ...(stopping ? busy : this.confirmingStopMatch ? { disabled: '' } : {}),
          },
        });
        stopBtn.addEventListener('click', () => {
          this.clearForceStartConfirm();
          this.clearCloseLobbyConfirm();
          this.clearStopConfirm();
          this.confirmingStopMatch = true;
          this.stopConfirmTimer = setTimeout(() => {
            this.clearStopConfirm();
            if (!this.destroyed) {
              this.rerenderLatest();
            }
          }, 10_000);
          this.rerenderLatest();
        });
        actionRow.append(stopBtn);
      }
    }

    panel.append(actionRow);

    if (
      isHost &&
      state.matchStatus === 'WAITING_FOR_CLIENTS' &&
      this.confirmingForceStart
    ) {
      const cancelForceBtn = el('button', {
        className: 'btn btn-secondary btn-sm',
        text: 'Cancel',
        attrs: { type: 'button' },
      });
      cancelForceBtn.addEventListener('click', () => {
        this.clearForceStartConfirm();
        this.rerenderLatest();
      });

      const confirmForceBtn = el('button', {
        className: 'btn btn-primary btn-sm',
        text: 'Yes, Force Start',
        attrs: { type: 'button' },
      });
      confirmForceBtn.addEventListener('click', () => {
        this.clearForceStartConfirm();
        this.props.onForceStart();
      });

      panel.append(
        el(
          'div',
          {
            className: 'force-start-confirm-box',
            attrs: {
              role: 'alertdialog',
              'aria-label': 'Confirm force starting match',
            },
          },
          el('p', {
            className: 'stop-confirm-text',
            text: 'Start now without the missing player(s)? Their units will be takeable by teammates (/take), and they can still reconnect later.',
          }),
          el(
            'div',
            { className: 'stop-confirm-actions' },
            cancelForceBtn,
            confirmForceBtn,
          ),
        ),
      );
    }

    if (isHost && activeMatch && this.confirmingStopMatch) {
      const cancelStopBtn = el('button', {
        className: 'btn btn-secondary btn-sm',
        text: 'Cancel',
        attrs: { type: 'button' },
      });
      cancelStopBtn.addEventListener('click', () => {
        this.clearStopConfirm();
        this.rerenderLatest();
      });

      const confirmStopBtn = el('button', {
        className: 'btn btn-danger btn-sm',
        text: 'Yes, Stop Match',
        attrs: { type: 'button' },
      });
      confirmStopBtn.addEventListener('click', () => {
        this.clearStopConfirm();
        this.props.onStopMatch();
      });

      panel.append(
        el(
          'div',
          {
            className: 'stop-confirm-box',
            attrs: {
              role: 'alertdialog',
              'aria-label': 'Confirm stopping match',
            },
          },
          el('p', {
            className: 'stop-confirm-text',
            text: 'Are you sure? Stopping the match will disconnect all players currently in BAR.',
          }),
          el(
            'div',
            { className: 'stop-confirm-actions' },
            cancelStopBtn,
            confirmStopBtn,
          ),
        ),
      );
    }

    const buildMobileStickyBar = (): HTMLElement => {
      const summaryText = activeMatch
        ? `${connectedSeatedCount}/${claimedMembers.length} in BAR`
        : `${readyPlayerCount}/${seatedPlayerMembers.length} ready`;
      const bar = el('div', {
        className: 'launch-mobile-sticky-bar',
        attrs: { role: 'region', 'aria-label': 'Quick match actions' },
      });
      bar.append(
        el('div', { className: 'launch-mobile-summary' },
          el('span', {
            className: `status-pill tone-${statusInfo.tone}`,
            text: statusInfo.label,
          }),
          el('span', {
            className: 'launch-mobile-counter',
            text: summaryText,
          }),
        ),
      );
      const mobileActions = el('div', { className: 'launch-mobile-actions' });
      if (me && !myIsSpectator && !activeMatch) {
        const pressed = ready?.ready ?? me.ready;
        const mReadyBtn = el('button', {
          className: `btn ${pressed ? 'btn-success' : 'btn-primary'} launch-mobile-btn`,
          text: ready ? (pressed ? 'Ready ✓ · Saving…' : 'Not ready · Saving…') : me.ready ? 'Ready ✓' : 'Mark Ready',
          attrs: {
            type: 'button',
            'aria-pressed': String(pressed),
            'data-focus-key': 'mobile-launch-ready',
            ...(ready ? busy : {}),
          },
        });
        mReadyBtn.addEventListener('click', () => {
          this.props.onSetReady(!me.ready);
        });
        mobileActions.append(mReadyBtn);
      }
      if (isHost && !activeMatch) {
        const mStartBtn = el('button', {
          className: 'btn btn-primary launch-mobile-btn',
          text: starting ? 'Starting…' : 'Start Match',
          attrs: {
            type: 'button',
            'data-focus-key': 'mobile-launch-start',
            ...(starting || ready ? busy : canStart
              ? {}
              : { disabled: '', title: startDisabledReason }),
          },
        });
        mStartBtn.addEventListener('click', () => {
          this.props.onStartMatch();
        });
        mobileActions.append(mStartBtn);
      }
      if (myClaimedSlot && activeMatch) {
        const launchUri = buildLaunchUri(
          window.location.origin,
          state.roomId,
          joinToken,
        );
        const launchEnabled = isLaunchEnabled(
          state.matchStatus,
          state.matchStatusDetail,
        );
        const launchDisabledReason =
          getLaunchDisabledReason(state.matchStatus, state.matchStatusDetail) ??
          'Start the match first';
        const playerName =
          myClaimedSlot.claimedByName ?? me?.displayName ?? 'Player';
        const isSpectator = isSpectatorSlot(myClaimedSlot);
        mobileActions.append(
          this.buildLaunchControl(
            state,
            launchUri,
            launchEnabled,
            launchDisabledReason,
            playerName,
            isSpectator,
            'launch-mobile-btn',
            'mobile-launch-cta',
          ),
        );
      }
      bar.append(mobileActions);
      return bar;
    };

    if (this.collapsed) {
      const compactLaunchBlock = el('div', { className: 'launch-uri-block is-compact' });
      if (isHost && !activeMatch && !canStart && startDisabledReason) {
        compactLaunchBlock.append(
          el('p', {
            className: 'hint-note launch-compact-hint launch-disabled-reason',
            text: startDisabledReason,
            attrs: { role: 'status' },
          }),
        );
      }
      if (!myClaimedSlot) {
        compactLaunchBlock.append(
          el('p', {
            className: 'hint-note launch-compact-hint',
            text: 'Claim a slot first.',
          }),
        );
      } else {
        const launchUri = buildLaunchUri(
          window.location.origin,
          state.roomId,
          joinToken,
        );
        const launchEnabled = isLaunchEnabled(
          state.matchStatus,
          state.matchStatusDetail,
        );
        const launchDisabledReason =
          getLaunchDisabledReason(state.matchStatus, state.matchStatusDetail) ??
          'Start the match first';
        const playerName =
          myClaimedSlot.claimedByName ?? me?.displayName ?? 'Player';
        const isSpectator = isSpectatorSlot(myClaimedSlot);

        const launchControl = this.buildLaunchControl(
          state,
          launchUri,
          launchEnabled,
          launchDisabledReason,
          playerName,
          isSpectator,
          'btn-lg',
          'launch-cta-compact',
        );
        compactLaunchBlock.append(launchControl);
        if (!launchEnabled) {
          compactLaunchBlock.append(
            el('p', {
              className: 'hint-note launch-compact-hint launch-disabled-reason',
              text: launchDisabledReason,
              attrs: { role: 'status' },
            }),
          );
        }
        const secondLaunchBox = this.renderSecondLaunchConfirmBox(state.roomId);
        if (secondLaunchBox) {
          compactLaunchBlock.append(secondLaunchBox);
        }
      }
      panel.append(compactLaunchBlock);
      this.root.append(panel, buildMobileStickyBar());
      restoreFocus(this.root, focusSnap);
      return;
    }

    if (isHost && !canStart && !activeMatch && startDisabledReason) {
      panel.append(
        el('p', {
          className: 'hint-note',
          text: startDisabledReason,
        }),
      );
    }

    if (aiSlotCount > 0 && !isScavRoom(state)) {
      const skirmishTeamsByAlly = new Map<number, Set<number>>();
      let luaAiCount = 0;
      for (const s of state.slots) {
        if (s.mode === 'ai') {
          if (s.aiKind === 'lua') {
            luaAiCount += 1;
            continue;
          }
          const ally = s.allyTeamId ?? -1;
          let teams = skirmishTeamsByAlly.get(ally);
          if (!teams) {
            teams = new Set<number>();
            skirmishTeamsByAlly.set(ally, teams);
          }
          teams.add(s.teamId);
        }
      }
      const perWorker = Math.max(1, state.maxAIsPerWorker || 24);
      let estimatedWorkers = 0;
      let totalSkirmishAis = 0;
      for (const teams of skirmishTeamsByAlly.values()) {
        totalSkirmishAis += teams.size;
        estimatedWorkers += Math.ceil(teams.size / perWorker);
      }
      const parts: string[] = [];
      if (totalSkirmishAis > 0) {
        const estRamGb = (estimatedWorkers * 2.2 + totalSkirmishAis * 0.08).toFixed(1);
        parts.push(
          `${totalSkirmishAis} Skirmish AI${totalSkirmishAis === 1 ? '' : 's'} · ${estimatedWorkers} worker${estimatedWorkers === 1 ? '' : 's'} (~${estRamGb} GB server RAM)`,
        );
      }
      if (luaAiCount > 0) {
        parts.push(`${luaAiCount} Lua AI${luaAiCount === 1 ? '' : 's'}`);
      }
      if (parts.length > 0) {
        panel.append(
          el('p', {
            className: 'hint-note',
            text: parts.join(' · '),
          }),
        );
      }
    }

    // 3. Connected Players List
    const membersBlock = el('div', { className: 'members-block' },
      el('div', { className: 'block-header' },
        el('h3', {
          className: 'block-title',
          text: `Lobby Members (${state.members.length})`,
        }),
        el('span', {
          className: 'ready-counter',
          text: activeMatch
            ? `${connectedSeatedCount}/${claimedMembers.length} in BAR`
            : `${readyPlayerCount}/${seatedPlayerMembers.length} seated ready`,
        }),
      ),
    );

    const memberList = el('ul', { className: 'member-list' });
    for (const member of state.members) {
      const slot =
        member.claimedPlayerNum !== null
          ? state.slots.find((s) => s.playerNum === member.claimedPlayerNum)
          : null;

      const isMemberSpectator = isSpectatorSlot(slot);
      const seatText = slot
        ? isMemberSpectator
          ? state.mode === 'custom'
            ? 'Spectating'
            : `Spectating (${slot.originalName})`
          : state.mode === 'custom'
            ? isLastTollRoom(state) ? 'High Cantor' : isScavRoom(state)
              ? 'Defender'
              : state.customLobby?.isFfa
                ? `FFA P${(slot.allyTeamId ?? 0) + 1}`
                : `Team ${(slot.allyTeamId ?? 0) + 1}`
            : `Seat: ${slot.originalName} (T${slot.teamId})`
        : 'Unseated';

      const liveBadge =
        activeMatch && slot
          ? getInGameSlotStatus(
              slot,
              state.matchStatus,
              connectedPlayerNums,
              playerStates,
            )
          : null;

      const canToggleEditor =
        isHost && !member.isHost && member.memberId !== currentMemberId;
      const canKick =
        isHost &&
        !activeMatch &&
        !member.isHost &&
        member.memberId !== currentMemberId &&
        Boolean(this.props.onKickMember);

      let memberActionsEl: HTMLElement | null = null;
      if (canToggleEditor || canKick) {
        memberActionsEl = el('div', { className: 'member-actions' });
        if (canToggleEditor) {
          const isEditor = Boolean(member.isEditor);
          const editorBtn = el('button', {
            className: `btn btn-xs member-editor-btn ${isEditor ? 'is-revoke' : 'is-grant'}`,
            text: isEditor ? 'Revoke edit access' : 'Grant edit access',
            attrs: {
              type: 'button',
              'aria-label': isEditor
                ? `Revoke edit access from ${member.displayName}`
                : `Grant edit access to ${member.displayName}`,
              'data-member-id': member.memberId,
              'data-editor-action': isEditor ? 'revoke' : 'grant',
            },
          });
          editorBtn.addEventListener('click', () => {
            if (isEditor) {
              this.props.onRevokeEditAccess?.(member.memberId);
            } else {
              this.props.onGrantEditAccess?.(member.memberId);
            }
          });
          memberActionsEl.append(editorBtn);
        }
        if (canKick) {
          if (this.confirmingKickMemberId === member.memberId) {
            const confirmKickBtn = el('button', {
              className: 'btn btn-danger btn-xs member-kick-confirm-btn',
              text: 'Confirm kick?',
              attrs: {
                type: 'button',
                'aria-label': `Confirm kick ${member.displayName}`,
                'data-focus-key': `member-kick-confirm-${member.memberId}`,
              },
            });
            confirmKickBtn.addEventListener('click', () => {
              this.clearKickConfirm();
              this.props.onKickMember?.(member.memberId);
            });
            const cancelKickBtn = el('button', {
              className: 'btn btn-ghost btn-xs member-kick-cancel-btn',
              text: 'Cancel',
              attrs: {
                type: 'button',
                'aria-label': `Cancel kick ${member.displayName}`,
                'data-focus-key': `member-kick-cancel-${member.memberId}`,
              },
            });
            cancelKickBtn.addEventListener('click', () => {
              this.clearKickConfirm();
              this.rerenderLatest();
            });
            memberActionsEl.append(confirmKickBtn, cancelKickBtn);
          } else {
            const kickBtn = el('button', {
              className: 'btn btn-xs member-kick-btn',
              text: 'Kick',
              attrs: {
                type: 'button',
                'aria-label': `Kick ${member.displayName}`,
                title: `Remove ${member.displayName} from room`,
                'data-focus-key': `member-kick-${member.memberId}`,
              },
            });
            kickBtn.addEventListener('click', () => {
              this.clearKickConfirm();
              this.confirmingKickMemberId = member.memberId;
              this.kickConfirmTimer = setTimeout(() => {
                this.clearKickConfirm();
                if (!this.destroyed) {
                  this.rerenderLatest();
                }
              }, 10_000);
              this.rerenderLatest();
            });
            memberActionsEl.append(kickBtn);
          }
        }
      }

      memberList.append(
        el('li', { className: `member-row ${member.connected ? 'is-online' : 'is-offline'}` },
          el('div', { className: 'member-main' },
            el('span', {
              className: `conn-dot ${member.connected ? 'online' : 'offline'}`,
              text: member.connected ? '●' : '○',
              attrs: {
                'aria-label': member.connected ? 'Connected' : 'Offline',
                title: member.connected ? 'Connected' : 'Offline',
              },
            }),
            el('span', { className: 'member-name', text: member.displayName }),
            member.isHost
              ? el('span', { className: 'role-tag', text: 'HOST' })
              : null,
            !member.isHost && member.isEditor
              ? el('span', { className: 'role-tag is-editor', text: 'EDITOR' })
              : null,
            member.memberId === currentMemberId
              ? el('span', { className: 'role-tag is-you', text: 'YOU' })
              : null,
            !member.connected
              ? el('span', { className: 'role-tag is-offline', text: 'OFFLINE' })
              : null,
            memberActionsEl,
          ),
          el('div', { className: 'member-sub' },
            el('span', { className: 'member-seat', text: seatText }),
            liveBadge
              ? el('span', {
                  className: `ingame-badge tone-${liveBadge.tone}`,
                  text: liveBadge.label,
                })
              : isMemberSpectator
                ? el('span', {
                    className: 'ready-badge is-spectator',
                    text: 'Spectator',
                  })
                : el('span', {
                    className: `ready-badge ${member.ready ? 'is-ready' : ''}`,
                    text: member.ready ? 'Ready' : 'Not Ready',
                  }),
          ),
        ),
      );
    }
    membersBlock.append(memberList);
    panel.append(membersBlock);

    // 4. Launch BAR URI & CLI Fallback
    const launchBlock = el('div', { className: 'launch-uri-block' },
      el('h3', {
        className: 'block-title',
        text: state.matchStatus === 'LIVE' ? 'Launch / Rejoin BAR' : 'Launch Into BAR',
      }),
    );

    if (!myClaimedSlot) {
      launchBlock.append(
        el('p', {
          className: 'hint-note',
          text: 'Claim a slot first.',
        }),
      );
    } else {
      const launchUri = buildLaunchUri(
        window.location.origin,
        state.roomId,
        joinToken,
      );
      const cliCommand = buildCliFallbackCommand(launchUri);
      const launchEnabled = isLaunchEnabled(
        state.matchStatus,
        state.matchStatusDetail,
      );
      const launchDisabledReason =
        getLaunchDisabledReason(state.matchStatus, state.matchStatusDetail) ??
        'Start the match first';
      const playerName =
        myClaimedSlot.claimedByName ?? me?.displayName ?? 'Player';
      const isSpectator = isSpectatorSlot(myClaimedSlot);

      const launchControl = this.buildLaunchControl(
        state,
        launchUri,
        launchEnabled,
        launchDisabledReason,
        playerName,
        isSpectator,
        'btn-lg',
        'launch-cta',
      );

      if (!launchEnabled) {
        launchBlock.append(
          el('p', {
            className: 'hint-note launch-guard-note',
            text: launchDisabledReason,
            attrs: { role: 'status' },
          }),
        );
      }

      const cliLabel = el('span', {
        className: 'cli-label',
        text: 'CLI fallback:',
      });

      const cliPre = el('pre', { className: 'cli-pre' },
        el('code', {
          text: cliCommand,
          attrs: { id: 'cli-fallback-command' },
        }),
      );

      const cliRow = el('div', { className: 'cli-row' },
        cliPre,
        makeCopyButton(cliCommand, 'Copy CLI launch command'),
      );

      const inspectBtn = el('button', {
        className: 'btn btn-ghost btn-xs',
        text: this.inspectingLaunch ? 'Checking…' : 'Verify Launch',
        attrs: {
          type: 'button',
          ...(this.inspectingLaunch ? { disabled: '' } : {}),
        },
      });
      inspectBtn.addEventListener('click', async () => {
        const gen = this.previewGeneration;
        this.inspectingLaunch = true;
        this.launchPreviewError = '';
        this.render(state, currentMemberId, joinToken, isHost);
        try {
          const payload = await fetchLaunchPayload(state.roomId, joinToken);
          if (gen !== this.previewGeneration) return;
          this.launchPreview = payload;
        } catch (err) {
          if (gen !== this.previewGeneration) return;
          this.launchPreview = null;
          this.launchPreviewError =
            err instanceof ApiError || err instanceof Error
              ? err.message
              : 'Failed to fetch launch payload';
        } finally {
          if (gen === this.previewGeneration) {
            this.inspectingLaunch = false;
            const latest = this.latestRenderArgs ?? {
              state,
              currentMemberId,
              joinToken,
              isHost,
            };
            this.render(
              latest.state,
              latest.currentMemberId,
              latest.joinToken,
              latest.isHost,
            );
          }
        }
      });

      const secondLaunchBox = this.renderSecondLaunchConfirmBox(state.roomId);
      launchBlock.append(launchControl);
      if (secondLaunchBox) {
        launchBlock.append(secondLaunchBox);
      }
      if (this.props.showLightweightLauncher) launchBlock.append(cliLabel, cliRow);
      launchBlock.append(inspectBtn);

      if (this.launchPreviewError) {
        launchBlock.append(
          el('p', {
            className: 'field-error',
            text: this.launchPreviewError,
            attrs: { role: 'alert' },
          }),
        );
      } else if (this.launchPreview) {
        launchBlock.append(
          el('dl', { className: 'launch-preview-dl' },
            el('dt', { text: 'Direct Connect' }),
            el('dd', {
              text: `${this.launchPreview.hostIp}:${this.launchPreview.hostPort}`,
            }),
            el('dt', { text: 'Player Name' }),
            el('dd', { text: this.launchPreview.myPlayerName }),
            el('dt', { text: 'Engine' }),
            el('dd', { text: this.launchPreview.engineVersion }),
            el('dt', { text: 'Map' }),
            el('dd', { text: this.launchPreview.mapName }),
          ),
        );
      }
    }

    panel.append(launchBlock);

    // 6. Live Server Log Drawer (preserves open state across WS updates)
    const recentLogs = state.matchTelemetry?.recentLogs ?? [];
    const logDetails = el('details', {
      className: 'server-log-box',
      attrs: this.serverLogOpen ? { open: '' } : undefined,
    });
    logDetails.addEventListener('toggle', () => {
      this.serverLogOpen = logDetails.open;
    });

    const logSummary = el('summary', { className: 'server-log-summary' },
      el('span', { text: 'Live Server Log' }),
      el('span', {
        className: 'server-log-count',
        text: `${recentLogs.length}`,
      }),
    );

    const logBody = el('div', { className: 'server-log-body' });
    let logPreEl: HTMLElement | null = null;
    if (recentLogs.length === 0) {
      logBody.append(
        el('p', {
          className: 'hint-note server-log-empty',
          text: 'No log events yet.',
        }),
      );
    } else {
      logPreEl = el('div', {
        className: 'server-log-pre',
        attrs: { role: 'log', 'aria-label': 'Live server log output' },
      });
      for (const line of recentLogs) {
        logPreEl.append(
          el('div', {
            className: 'server-log-line',
            text: line,
          }),
        );
      }
      logBody.append(logPreEl);
    }
    logDetails.append(logSummary, logBody);
    panel.append(logDetails);

    if (isHost && this.props.onCloseLobby) {
      const closeLobbyBtn = el('button', {
        className: 'btn btn-danger btn-xs launch-close-lobby-btn',
        text: 'Close lobby',
        attrs: {
          type: 'button',
          'aria-label': 'Close lobby',
          title: 'Close lobby for all players',
          'data-focus-key': 'launch-close-lobby',
          ...(closeRequiresConfirm && this.confirmingCloseLobby
            ? { disabled: '' }
            : {}),
        },
      });
      closeLobbyBtn.addEventListener('click', () => {
        if (!closeRequiresConfirm) {
          this.clearCloseLobbyConfirm();
          this.props.onCloseLobby?.();
          return;
        }
        this.clearStopConfirm();
        this.clearForceStartConfirm();
        this.clearCloseLobbyConfirm();
        this.confirmingCloseLobby = true;
        this.closeLobbyConfirmTimer = setTimeout(() => {
          this.clearCloseLobbyConfirm();
          if (!this.destroyed) {
            this.rerenderLatest();
          }
        }, 10_000);
        this.rerenderLatest();
      });
      panel.append(
        el('div', { className: 'launch-close-lobby-row' }, closeLobbyBtn),
      );

      if (closeRequiresConfirm && this.confirmingCloseLobby) {
        const cancelCloseBtn = el('button', {
          className: 'btn btn-secondary btn-sm',
          text: 'Cancel',
          attrs: { type: 'button', 'data-focus-key': 'launch-close-cancel' },
        });
        cancelCloseBtn.addEventListener('click', () => {
          this.clearCloseLobbyConfirm();
          this.rerenderLatest();
        });

        const confirmCloseBtn = el('button', {
          className: 'btn btn-danger btn-sm launch-close-lobby-confirm-btn',
          text: activeMatch ? 'Yes, Close Lobby' : 'Confirm close?',
          attrs: { type: 'button', 'data-focus-key': 'launch-close-confirm' },
        });
        confirmCloseBtn.addEventListener('click', () => {
          this.clearCloseLobbyConfirm();
          this.props.onCloseLobby?.();
        });

        panel.append(
          el(
            'div',
            {
              className: 'close-lobby-confirm-box stop-confirm-box',
              attrs: {
                role: 'alertdialog',
                'aria-label': 'Confirm closing lobby',
              },
            },
            el('p', {
              className: 'stop-confirm-text',
              text: activeMatch
                ? 'Are you sure? Closing the lobby will stop the active match and remove all players.'
                : `Close this lobby and remove ${otherMembersCount} other player${otherMembersCount === 1 ? '' : 's'}?`,
            }),
            el(
              'div',
              { className: 'stop-confirm-actions' },
              cancelCloseBtn,
              confirmCloseBtn,
            ),
          ),
        );
      }
    }

    this.root.append(panel, buildMobileStickyBar());
    if (this.serverLogOpen && logPreEl) {
      logPreEl.scrollTop = logPreEl.scrollHeight;
    }
    restoreFocus(this.root, focusSnap);
  }
}
