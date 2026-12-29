import { PrivacyAdmin } from './Privacy.js';
import { AccountAdmin } from './Accounts.js';
import { AdminMetrics } from './AdminMetrics.js';
import {
  type AdminAnalyticsSummary,
  type AdminLiveRoomSummary,
  type AdminLiveRoomsResponse,
  type AdminMatchDetailResponse,
  type AdminMatchesQuery,
  type CustomGameMode,
  type MatchArchiveMeta,
  type MatchArchiveStorageStats,
  type MatchBugReport,
  type MatchInterviewDifficulty,
  type MatchInterviewSubmission,
  type MatchStatus,
  type MatchTelemetrySnapshot,
  CUSTOM_GAME_MODES,
  isCustomGameMode,
  TD_BUILTIN_TOWERS,
} from '@within-reason/shared';

import {
  adminCloseRoom,
  adminLogin,
  adminLogout,
  adminStopRoom,
  ApiError,
  deleteAdminMatch,
  fetchAdminAnalytics,
  fetchAdminAuthStatus,
  fetchAdminLiveRooms,
  fetchAdminMatchDetail,
  fetchAdminMatches,
  fetchAdminStorage,
  fetchAdminVersion,
  getAdminMatchBundleUrl,
  getAdminMatchLogUrl,
  getAdminMatchReplayUrl,
  getAdminMatchScriptUrl,
  patchAdminMatch,
} from '../api.js';
import { clearChildren, el } from '../dom.js';
import { shortModeName } from '../gameModes.js';
import { formatDurationShort } from './PostGameInterview.js';

function deploymentPanel(): HTMLElement {
  const status = el('strong', { attrs: { role: 'status' } });
  const details = el('span', { className: 'field-hint' });
  const button = el('button', {
    className: 'btn btn-secondary btn-sm admin-version-check',
    text: 'Check version',
    attrs: { type: 'button', title: 'Results are cached for 65 seconds' },
  });
  async function check(): Promise<void> {
    button.disabled = true;
    status.className = '';
    status.textContent = 'Checking deployment…';
    details.textContent = '';
    try {
      const { deployed, master, checkedAt } = await fetchAdminVersion();
      if (!deployed || !master) {
        status.textContent = 'Version unknown';
      } else {
        const current = deployed === master;
        status.textContent = current ? 'Up to date' : 'Differs from master';
        status.className = current ? 'version-current' : 'version-different';
      }
      details.textContent = [
        'Deployed ' + (deployed?.slice(0, 10) ?? 'unknown'),
        'master ' + (master?.slice(0, 10) ?? 'unavailable'),
        'Checked ' + new Date(checkedAt).toLocaleString(),
      ].join(' · ');
    } catch {
      status.textContent = 'Version check unavailable';
    } finally {
      button.disabled = false;
    }
  }
  button.addEventListener('click', () => void check());
  void check();
  return el('div', { className: 'admin-version' }, status, details, button);
}

const TD_TOWER_NAME_BY_ID = new Map<string, string>(
  TD_BUILTIN_TOWERS.map((t) => [t.id, t.name]),
);

export function isAdminRoute(pathname: string, hash: string): boolean {
  const normPath = pathname.trim();
  const normHash = hash.trim();
  return (
    normPath === '/admin' ||
    normPath.startsWith('/admin/') ||
    normHash === '#admin' ||
    normHash.startsWith('#admin/')
  );
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
}

export function formatMatchOutcome(
  meta: Pick<MatchArchiveMeta, 'gameMode' | 'outcome'>,
): string {
  const { outcome, gameMode } = meta;
  if ((gameMode === 'td' || gameMode === 'glasswake') && outcome.waveReached !== undefined) {
    if (outcome.result === 'victory') {
      return `Wave ${outcome.waveReached} VICTORY`;
    }
    if (outcome.result === 'defeat') {
      return `Wave ${outcome.waveReached} DEFEAT`;
    }
    return `Wave ${outcome.waveReached}`;
  }

  if (outcome.result && outcome.result !== 'unknown') {
    const label =
      outcome.result.charAt(0).toUpperCase() + outcome.result.slice(1);
    return label;
  }

  if (outcome.winningAllyTeams && outcome.winningAllyTeams.length > 0) {
    return `Team ${outcome.winningAllyTeams.map((t) => t + 1).join(', ')} Win`;
  }

  switch (outcome.status) {
    case 'completed':
      return 'Completed';
    case 'stopped':
      return 'Stopped';
    case 'error':
      return 'Error';
    case 'in_progress':
      return 'In Progress';
    default:
      return 'Unknown';
  }
}

export function computeReportTimelinePercent(
  report: Pick<MatchBugReport, 'approxGameSec' | 'gameFrame'>,
  durationSec: number,
): number {
  if (!Number.isFinite(durationSec) || durationSec <= 0) return 0;
  let sec = 0;
  if (
    typeof report.approxGameSec === 'number' &&
    Number.isFinite(report.approxGameSec)
  ) {
    sec = report.approxGameSec;
  } else if (
    typeof report.gameFrame === 'number' &&
    Number.isFinite(report.gameFrame)
  ) {
    sec = report.gameFrame / 30;
  }
  return Math.min(100, Math.max(0, (sec / durationSec) * 100));
}

export function buildResumeFrameCommand(
  meta: Pick<MatchArchiveMeta, 'matchId'>,
  report: Pick<MatchBugReport, 'gameFrame' | 'approxGameSec' | 'reportSeq'>,
): string {
  const frame =
    typeof report.gameFrame === 'number' && Number.isFinite(report.gameFrame)
      ? Math.max(0, Math.round(report.gameFrame))
      : typeof report.approxGameSec === 'number' &&
          Number.isFinite(report.approxGameSec)
        ? Math.max(0, Math.round(report.approxGameSec * 30))
        : 0;
  return `matchId: ${meta.matchId} | frame: ${frame} (resume targetFrame=${frame})`;
}

function formatModeBadge(mode: CustomGameMode): string {
  return mode === 'standard' ? 'STD' : shortModeName(mode);
}

const LIVE_ROOMS_REFRESH_INTERVAL_MS = 10_000;

const ACTIVE_MATCH_STATUSES = new Set<MatchStatus>([
  'WAITING_FOR_CLIENTS',
  'REPLAYING_DEMO',
  'SYNC_BARRIER',
  'LIVE',
]);

export function isLiveRoomMatchActive(
  room: Pick<AdminLiveRoomSummary, 'matchStatus'>,
): boolean {
  return ACTIVE_MATCH_STATUSES.has(room.matchStatus);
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

function formatDateCompact(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${d.getFullYear()}-${month}-${day} ${hh}:${mm}`;
}

function formatDifficultyLabel(diff?: MatchInterviewDifficulty): string {
  if (diff === 'too_easy') return 'Too Easy';
  if (diff === 'just_right') return 'Just Right';
  if (diff === 'too_hard') return 'Too Hard';
  return '—';
}

function formatTowerName(towerId: string): string {
  return TD_TOWER_NAME_BY_ID.get(towerId) ?? towerId;
}

async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall back below
  }
  try {
    const field = document.createElement('textarea');
    field.value = text;
    field.setAttribute('readonly', '');
    field.setAttribute('aria-hidden', 'true');
    field.className = 'visually-hidden';
    document.body.append(field);
    field.select();
    const ok = document.execCommand('copy');
    field.remove();
    return ok;
  } catch {
    return false;
  }
}

export interface AdminPortalOptions {
  onNavigateBack?: () => void;
}

export class AdminPortal {
  private readonly root: HTMLElement;
  private readonly options: AdminPortalOptions;

  private destroyed = false;
  private configured = true;
  private authenticated = false;
  private authLoading = true;
  private authError = '';

  private storageStats: MatchArchiveStorageStats | null = null;
  private analytics: AdminAnalyticsSummary | null = null;
  private matches: MatchArchiveMeta[] = [];
  private matchesTotal = 0;
  private listLoading = false;
  private listError = '';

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
  private liveRoomActionBusyId: string | null = null;

  private filterMode: '' | CustomGameMode = '';
  private filterHasReports = false;
  private filterHasErrors = false;
  private filterPinned = false;
  private filterMap = '';
  private offset = 0;
  private readonly limit = 50;

  private pendingDeleteMatchId: string | null = null;
  private selectedMatchId: string | null = null;
  private selectedDetail: AdminMatchDetailResponse | null = null;
  private detailLoading = false;
  private detailError = '';
  private selectedReportId: string | null = null;
  private copyStatusTimer: number | null = null;

  private versionPanel?: HTMLElement;
  private accountsEnabled = false;
  private metricsView?: AdminMetrics | AccountAdmin | PrivacyAdmin;
  private tab = 'matches';

  private switchTab(tab: string, player?: string): void {
    this.tab = tab;
    this.metricsView = undefined;
    if (tab === 'accounts' || tab === 'privacy') {
      this.clearLiveRoomsTimer();
      this.metricsView = tab === 'accounts' ? new AccountAdmin() : new PrivacyAdmin();
    } else if (tab !== 'matches') {
      this.clearLiveRoomsTimer();
      this.metricsView = new AdminMetrics(
        tab === 'td' || tab === 'campaigns' ? tab : 'players',
        async id => {
          this.switchTab('matches');
          await this.selectMatch(id);
          this.root.querySelector('.admin-detail-panel')?.scrollIntoView?.();
        },
        name => this.switchTab('players', name),
        player,
      );
    } else {
      this.scheduleLiveRoomsRefresh();
    }
    this.render();
  }

  private dashboardRequestSeq = 0;
  private detailRequestSeq = 0;

  private draftMatchId: string | null = null;
  private draftNotes = '';
  private draftTags = '';
  private draftNotesDirty = false;
  private draftNotesStatus = '';
  private draftRevision = 0;

  constructor(root: HTMLElement, options: AdminPortalOptions = {}) {
    this.root = root;
    this.options = options;
  }

  destroy(): void {
    this.destroyed = true;
    this.clearLiveRoomsTimer();
    if (this.copyStatusTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.copyStatusTimer);
      this.copyStatusTimer = null;
    }
    clearChildren(this.root);
  }

  private clearLiveRoomsTimer(): void {
    if (this.liveRoomsRefreshTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.liveRoomsRefreshTimer);
      this.liveRoomsRefreshTimer = null;
    }
  }

  private scheduleLiveRoomsRefresh(): void {
    this.clearLiveRoomsTimer();
    if (
      this.destroyed ||
      !this.authenticated ||
      this.metricsView ||
      !this.liveRoomsAutoRefresh ||
      typeof window === 'undefined'
    ) {
      return;
    }
    const timer = window.setTimeout(() => {
      this.liveRoomsRefreshTimer = null;
      if (this.destroyed || !this.authenticated || !this.liveRoomsAutoRefresh) {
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

  async init(): Promise<void> {
    this.authLoading = true;
    this.authError = '';
    this.render();

    try {
      const status = await fetchAdminAuthStatus();
      if (this.destroyed) return;
      this.accountsEnabled = !!status.accountsEnabled;
      this.configured = status.configured;
      this.authenticated = status.authenticated;
      this.authLoading = false;
      this.render();
      if (this.configured && this.authenticated) {
        await this.refreshDashboard();
      }
    } catch (err) {
      if (this.destroyed) return;
      this.authLoading = false;
      this.authError =
        err instanceof Error ? err.message : 'Failed to verify admin status.';
      this.render();
    }
  }

  private buildQuery(): AdminMatchesQuery {
    return {
      ...(this.filterMode ? { mode: this.filterMode } : {}),
      ...(this.filterHasReports ? { hasReports: true } : {}),
      ...(this.filterHasErrors ? { hasErrors: true } : {}),
      ...(this.filterPinned ? { pinned: true } : {}),
      ...(this.filterMap.trim() ? { map: this.filterMap.trim() } : {}),
      limit: this.limit,
      offset: this.offset,
    };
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
      if (
        this.destroyed ||
        !this.authenticated ||
        seq !== this.liveRoomsRequestSeq
      ) {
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
      if (this.destroyed || seq !== this.liveRoomsRequestSeq) {
        return false;
      }
      this.liveRoomsLoading = false;
      if (err instanceof ApiError && err.status === 401) {
        this.authenticated = false;
        this.clearLiveRoomsTimer();
        this.liveRoomsData = null;
        this.authError = 'Admin session expired. Please sign in again.';
        if (!options?.deferRender) {
          this.render();
        }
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

  async refreshDashboard(): Promise<void> {
    const seq = ++this.dashboardRequestSeq;
    this.listLoading = true;
    this.listError = '';
    this.render();

    const liveRoomsPromise = this.refreshLiveRooms({ deferRender: true });

    try {
      const [storage, initialMatchesRes, analytics] = await Promise.all([
        fetchAdminStorage(),
        fetchAdminMatches(this.buildQuery()),
        fetchAdminAnalytics({
          mode: this.filterMode || 'all',
          days: 14,
        }),
      ]);
      await liveRoomsPromise;
      if (this.destroyed || seq !== this.dashboardRequestSeq) return;

      let matchesRes = initialMatchesRes;
      if (
        matchesRes.matches.length === 0 &&
        this.offset > 0 &&
        matchesRes.total > 0
      ) {
        const lastPageOffset = Math.max(
          0,
          Math.floor((matchesRes.total - 1) / this.limit) * this.limit,
        );
        const nextOffset = Math.min(
          lastPageOffset,
          Math.max(0, this.offset - this.limit),
        );
        if (nextOffset !== this.offset) {
          this.offset = nextOffset;
          matchesRes = await fetchAdminMatches(this.buildQuery());
          if (this.destroyed || seq !== this.dashboardRequestSeq) return;
        }
      }

      this.storageStats = storage;
      this.matches = matchesRes.matches;
      this.matchesTotal = matchesRes.total;
      this.analytics = analytics;
      this.listLoading = false;
      this.render();
    } catch (err) {
      await liveRoomsPromise;
      if (this.destroyed || seq !== this.dashboardRequestSeq) return;
      this.listLoading = false;
      if (err instanceof ApiError && err.status === 401) {
        this.authenticated = false;
        this.clearLiveRoomsTimer();
        this.liveRoomsData = null;
        this.authError = 'Admin session expired. Please sign in again.';
      } else {
        this.listError =
          err instanceof Error ? err.message : 'Failed to load admin dashboard.';
      }
      this.render();
    }
  }

  private async handleLogin(token: string): Promise<void> {
    const trimmed = token.trim();
    if (!trimmed) {
      this.authError = 'Please enter your admin token.';
      this.render();
      return;
    }
    this.authError = '';
    try {
      await adminLogin(trimmed);
      if (this.destroyed) return;
      this.authenticated = true;
      this.render();
      await this.refreshDashboard();
    } catch (err) {
      if (this.destroyed) return;
      if (err instanceof ApiError && err.status === 429 && err.retryAfterSeconds) {
        this.authError = `${err.message}`;
      } else {
        this.authError =
          err instanceof Error ? err.message : 'Invalid admin token.';
      }
      this.render();
    }
  }

  private async handleLogout(): Promise<void> {
    this.metricsView = undefined;
    this.tab = 'matches';
    this.dashboardRequestSeq += 1;
    this.detailRequestSeq += 1;
    this.liveRoomsRequestSeq += 1;
    this.clearLiveRoomsTimer();
    await adminLogout().catch(() => {});
    if (this.destroyed) return;
    this.authenticated = false;
    this.selectedMatchId = null;
    this.selectedDetail = null;
    this.draftMatchId = null;
    this.draftNotes = '';
    this.draftTags = '';
    this.draftNotesDirty = false;
    this.draftNotesStatus = '';
    this.draftRevision += 1;
    this.matches = [];
    this.storageStats = null;
    this.analytics = null;
    this.liveRoomsData = null;
    this.liveRoomsError = '';
    this.pendingLiveRoomAction = null;
    this.liveRoomActionBusyId = null;
    this.render();
  }

  private async confirmLiveRoomAction(
    roomId: string,
    action: 'stop' | 'close',
  ): Promise<void> {
    this.pendingLiveRoomAction = null;
    this.liveRoomActionBusyId = roomId;
    this.liveRoomsError = '';
    this.render();

    try {
      if (action === 'stop') {
        await adminStopRoom(roomId);
      } else {
        await adminCloseRoom(roomId);
      }
      if (this.destroyed) return;
      this.liveRoomActionBusyId = null;
      await this.refreshLiveRooms();
    } catch (err) {
      if (this.destroyed) return;
      this.liveRoomActionBusyId = null;
      if (err instanceof ApiError && err.status === 401) {
        this.authenticated = false;
        this.clearLiveRoomsTimer();
        this.liveRoomsData = null;
        this.authError = 'Admin session expired. Please sign in again.';
      } else {
        this.liveRoomsError =
          err instanceof Error
            ? err.message
            : action === 'stop'
              ? 'Failed to stop match.'
              : 'Failed to close lobby.';
      }
      this.render();
    }
  }

  private async selectMatch(matchId: string): Promise<void> {
    const seq = ++this.detailRequestSeq;
    const isNewMatch = this.draftMatchId !== matchId;
    if (isNewMatch) {
      this.draftMatchId = matchId;
      this.draftNotes = '';
      this.draftTags = '';
      this.draftNotesDirty = false;
      this.draftNotesStatus = '';
      this.draftRevision += 1;
    }
    this.selectedMatchId = matchId;
    this.detailLoading = true;
    this.detailError = '';
    this.selectedDetail = null;
    this.selectedReportId = null;
    this.render();

    try {
      const detail = await fetchAdminMatchDetail(matchId);
      if (
        this.destroyed ||
        seq !== this.detailRequestSeq ||
        this.selectedMatchId !== matchId
      ) {
        return;
      }
      this.selectedDetail = detail;
      this.selectedReportId = detail.reports[0]?.reportId ?? null;
      if (this.draftMatchId !== matchId || !this.draftNotesDirty) {
        this.draftMatchId = matchId;
        this.draftNotes = detail.meta.adminNotes ?? '';
        this.draftTags = (detail.meta.tags ?? []).join(', ');
        this.draftNotesDirty = false;
      }
      this.detailLoading = false;
      this.render();
    } catch (err) {
      if (
        this.destroyed ||
        seq !== this.detailRequestSeq ||
        this.selectedMatchId !== matchId
      ) {
        return;
      }
      this.detailLoading = false;
      this.detailError =
        err instanceof Error ? err.message : 'Failed to load match details.';
      this.render();
    }
  }

  private async togglePin(meta: MatchArchiveMeta): Promise<void> {
    try {
      const updated = await patchAdminMatch(meta.matchId, {
        pinned: !meta.pinned,
      });
      if (this.destroyed) return;
      this.matches = this.matches.map((m) =>
        m.matchId === updated.matchId ? updated : m,
      );
      if (this.selectedDetail?.meta.matchId === updated.matchId) {
        this.selectedDetail = { ...this.selectedDetail, meta: updated };
      }
      this.storageStats = await fetchAdminStorage().catch(
        () => this.storageStats,
      );
      if (!this.destroyed) this.render();
    } catch (err) {
      if (this.destroyed) return;
      this.listError =
        err instanceof Error ? err.message : 'Failed to update pin status.';
      this.render();
    }
  }

  private async handleDeleteMatch(matchId: string): Promise<void> {
    if (this.pendingDeleteMatchId !== matchId) {
      this.pendingDeleteMatchId = matchId;
      this.render();
      return;
    }

    this.pendingDeleteMatchId = null;
    try {
      await deleteAdminMatch(matchId);
      if (this.destroyed) return;
      if (this.selectedMatchId === matchId) {
        this.selectedMatchId = null;
        this.selectedDetail = null;
        this.selectedReportId = null;
      }
      await this.refreshDashboard();
    } catch (err) {
      if (this.destroyed) return;
      this.listError =
        err instanceof Error ? err.message : 'Failed to delete match.';
      this.render();
    }
  }

  render(): void {
    clearChildren(this.root);

    const container = el('div', { className: 'admin-portal' });

    const backBtn = el('button', {
      className: 'btn btn-secondary btn-sm admin-back-btn',
      text: '← Back to Lobby',
      attrs: { type: 'button' },
    });
    backBtn.addEventListener('click', () => {
      this.options.onNavigateBack?.();
    });

    const headerActions = el('div', { className: 'admin-header-actions' }, backBtn);
    if (this.configured && this.authenticated) {
      const signOutBtn = el('button', {
        className: 'btn btn-ghost btn-sm admin-signout-btn',
        text: 'Sign Out',
        attrs: { type: 'button' },
      });
      signOutBtn.addEventListener('click', () => {
        void this.handleLogout();
      });
      headerActions.append(signOutBtn);
    }

    const header = el(
      'div',
      { className: 'panel admin-top-header' },
      el(
        'div',
        { className: 'admin-title-group' },
        el('h2', {
          className: 'panel-title',
          text: 'Admin Portal · Match Archive & Telemetry',
        }),
        el('div', {
          className: 'field-hint',
          text: 'Inspect archived matches, mid-game bug reports, client errors, and player interviews.',
        }),
      ),
      headerActions,
    );
    if (this.configured && this.authenticated) {
      this.versionPanel ??= deploymentPanel();
      header.append(this.versionPanel);
    } else {
      this.versionPanel = undefined;
    }
    container.append(header);

    if (this.authLoading) {
      container.append(
        el(
          'div',
          { className: 'panel admin-auth-panel' },
          el('p', {
            className: 'field-hint',
            text: 'Checking admin authentication status…',
          }),
        ),
      );
      this.root.append(container);
      return;
    }

    if (!this.configured) {
      container.append(
        el(
          'div',
          {
            className: 'panel admin-unconfigured-banner',
            attrs: { role: 'status' },
          },
          el('h3', {
            className: 'admin-section-heading',
            text: 'Admin API Not Configured',
          }),
          el('p', {
            text: 'Set WITHIN_REASON_ADMIN_TOKEN on the server to enable match archive administration and telemetry inspection.',
          }),
        ),
      );
      this.root.append(container);
      return;
    }

    if (!this.authenticated) {
      const tokenInput = el('input', {
        className: 'input admin-token-input',
        attrs: {
          type: 'password',
          placeholder: 'Enter admin token…',
          'aria-label': 'Admin token',
          autocomplete: 'current-password',
        },
      });
      const signInBtn = el('button', {
        className: 'btn btn-primary btn-sm admin-signin-btn',
        text: 'Sign In',
        attrs: { type: 'submit' },
      });
      const form = el(
        'form',
        { className: 'admin-login-form' },
        tokenInput,
        signInBtn,
      );
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        void this.handleLogin(tokenInput.value);
      });

      const authPanel = el(
        'section',
        { className: 'panel admin-auth-panel' },
        el('h3', { className: 'admin-section-heading', text: 'Admin Sign In' }),
        el('p', {
          className: 'field-hint',
          text: this.accountsEnabled
            ? 'Sign in from the lobby with an admin account. For initial setup or recovery, enter the server admin token here.'
            : 'Authenticate with WITHIN_REASON_ADMIN_TOKEN to view archived matches and bug reports.',
        }),
        form,
      );
      if (this.authError) {
        authPanel.append(
          el('div', {
            className: 'alert-banner admin-auth-error',
            text: this.authError,
            attrs: { role: 'alert' },
          }),
        );
      }
      container.append(authPanel);
      this.root.append(container);
      return;
    }

    const tabs = el('nav', {
      className: 'admin-filter-bar',
      attrs: { 'aria-label': 'Admin views' },
    });
    for (const [id, text] of [
      ['matches', 'Matches & Telemetry'],
      ['players', 'Players'],
      ['campaigns', 'Campaign balance'],
      ['td', 'TD Leaderboard'],
      ...(this.accountsEnabled ? [['accounts', 'Accounts'], ['privacy', 'Privacy & Data Policy']] : []),
    ]) {
      const tab = el('button', {
        className: `btn btn-sm btn-${this.tab === id ? 'primary' : 'secondary'} admin-tab-${id}`,
        text,
        attrs: { type: 'button', 'aria-pressed': String(this.tab === id) },
      });
      tab.addEventListener('click', () => this.switchTab(id));
      tabs.append(tab);
    }
    container.append(tabs);
    if (this.metricsView) {
      container.append(this.metricsView.root);
      this.root.append(container);
      return;
    }

    // Authenticated dashboard
    if (this.liveRoomsData || this.liveRoomsError || this.liveRoomsLoading) {
      container.append(this.buildLiveLobbiesSection());
    }
    if (this.storageStats) {
      container.append(this.buildStorageBar(this.storageStats));
    }
    if (this.analytics) {
      container.append(this.buildAnalyticsStrip(this.analytics));
    }
    container.append(this.buildMatchesSection());
    if (this.selectedMatchId) {
      container.append(this.buildMatchDetailSection());
    }

    this.root.append(container);
  }

  private buildLiveLobbiesSection(): HTMLElement {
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
        el('div', {
          className: 'alert-banner admin-live-error',
          text: this.liveRoomsError,
          attrs: { role: 'alert' },
        }),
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
        ? capacity.total === 1
          ? `UDP ${capacity.basePort}`
          : `UDP ${capacity.basePort}–${capacity.maxPort}`
        : '—';

    const statsStrip = el(
      'div',
      { className: 'admin-live-stats-grid' },
      this.buildStatCard(
        'Server Pool',
        `${capacity.inUse} / ${capacity.total} in use (${portRangeText})`,
        capacity.total > 0 && capacity.inUse >= capacity.total ? 'is-danger' : '',
      ),
      this.buildStatCard('Waiting Lobbies', String(waitingCount)),
      this.buildStatCard(
        'CPU / 1m Load',
        `${system.cpuCount} cores · ${system.loadAvg1m.toFixed(2)}`,
      ),
      this.buildStatCard(
        'Host RAM',
        `${formatBytes(usedMemBytes)} / ${formatBytes(system.totalMemBytes)}`,
      ),
      this.buildStatCard('Node RSS', formatBytes(system.processRssBytes)),
      this.buildStatCard('Replay Buffer', formatBytes(system.replayBufferBytes)),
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
      const isBusy = this.liveRoomActionBusyId === room.roomId;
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

      const actionsCell = el('td', { className: 'admin-actions-cell' });

      if (isConfirmStop || isConfirmClose) {
        const actionKind = isConfirmStop ? 'stop' : 'close';
        const confirmBtn = el('button', {
          className: `btn btn-danger btn-xs ${
            isConfirmStop
              ? 'admin-live-confirm-stop-btn'
              : 'admin-live-confirm-close-btn'
          }`,
          text: isConfirmStop ? 'Confirm Stop?' : 'Confirm Close?',
          attrs: { type: 'button' },
        });
        confirmBtn.disabled = isBusy;
        confirmBtn.addEventListener('click', () => {
          void this.confirmLiveRoomAction(room.roomId, actionKind);
        });

        const cancelBtn = el('button', {
          className: 'btn btn-ghost btn-xs admin-live-cancel-action-btn',
          text: 'Cancel',
          attrs: { type: 'button' },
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
            className: 'btn btn-secondary btn-xs admin-live-stop-btn',
            text: 'Stop Match',
            attrs: { type: 'button' },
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
          className: 'btn btn-ghost btn-xs admin-live-close-btn',
          text: 'Close Lobby',
          attrs: { type: 'button' },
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
      el(
        'thead',
        undefined,
        el(
          'tr',
          undefined,
          el('th', { text: 'Lobby' }),
          el('th', { text: 'Mode' }),
          el('th', { text: 'Map' }),
          el('th', { text: 'Host' }),
          el('th', { text: 'Players' }),
          el('th', { text: 'Status' }),
          el('th', { text: 'Port' }),
          el('th', { text: 'Duration' }),
          el('th', { text: 'Procs' }),
          el('th', { text: 'Actions' }),
        ),
      ),
      tbody,
    );

    panel.append(el('div', { className: 'admin-table-wrap' }, table));
    return panel;
  }

  private buildStorageBar(stats: MatchArchiveStorageStats): HTMLElement {
    const pct = Math.min(100, Math.max(0, stats.usageRatio * 100));
    const fill = el('div', {
      className: `admin-storage-fill${stats.pinnedWarning ? ' is-warning' : ''}`,
    });
    fill.style.width = `${pct.toFixed(1)}%`;

    const summaryText = `${formatBytes(stats.usedBytes)} / ${formatBytes(stats.maxBytes)} used (${stats.matchCount} matches, ${stats.pinnedCount} pinned)`;

    const panel = el(
      'section',
      { className: 'panel admin-storage-panel' },
      el(
        'div',
        { className: 'admin-storage-header' },
        el('span', { className: 'field-label', text: 'Archive Storage Budget' }),
        el('span', { className: 'admin-storage-summary', text: summaryText }),
      ),
      el(
        'div',
        {
          className: 'admin-storage-track',
          attrs: {
            role: 'progressbar',
            'aria-valuenow': String(Math.round(pct)),
            'aria-valuemin': '0',
            'aria-valuemax': '100',
          },
        },
        fill,
      ),
    );

    if (stats.pinnedWarning) {
      panel.append(
        el('div', {
          className: 'alert-banner is-warning admin-pinned-warning',
          text: 'Warning: Pinned matches exceed 80% of the archive budget. Unpin older matches so FIFO eviction can reclaim space.',
          attrs: { role: 'alert' },
        }),
      );
    }

    return panel;
  }

  private buildAnalyticsStrip(analytics: AdminAnalyticsSummary): HTMLElement {
    const totalReports = Object.values(
      analytics.reportCategoryCounts ?? {},
    ).reduce((sum, count) => sum + (Number.isFinite(count) ? count : 0), 0);

    const cards: HTMLElement[] = [
      this.buildStatCard(
        `Matches (${analytics.days}d)`,
        String(analytics.matchCount),
      ),
      this.buildStatCard(
        'Avg Fun Rating',
        analytics.avgFunRating !== null
          ? `★ ${analytics.avgFunRating.toFixed(1)} (${analytics.interviewCount})`
          : `— (${analytics.interviewCount})`,
      ),
      this.buildStatCard('Reports', String(totalReports)),
      this.buildStatCard(
        'Error Matches',
        String(analytics.matchesWithErrors),
        analytics.matchesWithErrors > 0 ? 'is-danger' : '',
      ),
    ];

    if (analytics.glasswake) {
      const { avgWaveReached, victoryRate } = analytics.glasswake;
      cards.push(
        this.buildStatCard('Glasswake Avg Wave', avgWaveReached?.toFixed(1) ?? '—'),
        this.buildStatCard('Glasswake Win Rate', Math.round(victoryRate * 100) + '%'),
      );
    }

    if (analytics.td) {
      cards.push(
        this.buildStatCard(
          'TD Avg Wave',
          analytics.td.avgWaveReached !== null
            ? analytics.td.avgWaveReached.toFixed(1)
            : '—',
        ),
      );
      if (analytics.td.victoryRate !== null) {
        cards.push(
          this.buildStatCard(
            'TD Win Rate',
            `${Math.round(analytics.td.victoryRate * 100)}%`,
          ),
        );
      }
      if (analytics.td.topLeakedCreeps.length > 0) {
        const topLeaks = analytics.td.topLeakedCreeps
          .slice(0, 3)
          .map((c) => `${c.defName} (${c.count})`)
          .join(', ');
        cards.push(this.buildStatCard('Top Leaked Creeps', topLeaks));
      }
    }

    return el(
      'section',
      {
        className: 'panel admin-analytics-strip',
        attrs: { 'aria-label': 'Balance & Telemetry Summary' },
      },
      ...cards,
    );
  }

  private buildStatCard(
    label: string,
    value: string,
    toneClass = '',
  ): HTMLElement {
    return el(
      'div',
      { className: `admin-stat-card ${toneClass}`.trim() },
      el('div', { className: 'admin-stat-label', text: label }),
      el('div', { className: 'admin-stat-value', text: value }),
    );
  }

  private buildMatchesSection(): HTMLElement {
    const modeSelect = el(
      'select',
      {
        className: 'input admin-filter-mode',
        attrs: { 'aria-label': 'Filter by mode' },
      },
      el('option', { text: 'All Modes', attrs: { value: '' } }),
      ...CUSTOM_GAME_MODES.map((value) =>
        el('option', { text: shortModeName(value), attrs: { value } }),
      ),
    );
    modeSelect.value = this.filterMode;
    modeSelect.addEventListener('change', () => {
      this.filterMode = isCustomGameMode(modeSelect.value) ? modeSelect.value : '';
      this.offset = 0;
      void this.refreshDashboard();
    });

    const makeFilterCheck = (
      label: string,
      checked: boolean,
      className: string,
      onChange: (next: boolean) => void,
    ): HTMLElement => {
      const input = el('input', {
        className,
        attrs: { type: 'checkbox' },
      });
      input.checked = checked;
      input.addEventListener('change', () => {
        onChange(input.checked);
        this.offset = 0;
        void this.refreshDashboard();
      });
      return el('label', { className: 'admin-filter-toggle' }, input, label);
    };

    const hasReportsToggle = makeFilterCheck(
      'Has Reports',
      this.filterHasReports,
      'admin-filter-reports',
      (next) => {
        this.filterHasReports = next;
      },
    );
    const hasErrorsToggle = makeFilterCheck(
      'Has Errors',
      this.filterHasErrors,
      'admin-filter-errors',
      (next) => {
        this.filterHasErrors = next;
      },
    );
    const pinnedToggle = makeFilterCheck(
      'Pinned',
      this.filterPinned,
      'admin-filter-pinned',
      (next) => {
        this.filterPinned = next;
      },
    );

    const mapInput = el('input', {
      className: 'input admin-filter-map',
      attrs: {
        type: 'text',
        placeholder: 'Filter map…',
        'aria-label': 'Filter by map name',
      },
    });
    mapInput.value = this.filterMap;
    mapInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        this.filterMap = mapInput.value;
        this.offset = 0;
        void this.refreshDashboard();
      }
    });
    mapInput.addEventListener('input', () => {
      this.filterMap = mapInput.value;
    });

    const refreshBtn = el('button', {
      className: 'btn btn-secondary btn-sm admin-refresh-btn',
      text: this.listLoading ? 'Loading…' : 'Refresh',
      attrs: { type: 'button' },
    });
    refreshBtn.disabled = this.listLoading;
    refreshBtn.addEventListener('click', () => {
      this.filterMap = mapInput.value;
      void this.refreshDashboard();
    });

    const toolbar = el(
      'div',
      { className: 'admin-filter-bar' },
      modeSelect,
      hasReportsToggle,
      hasErrorsToggle,
      pinnedToggle,
      mapInput,
      refreshBtn,
    );

    const panel = el(
      'section',
      { className: 'panel admin-matches-panel' },
      el(
        'div',
        { className: 'admin-matches-header' },
        el('h3', {
          className: 'admin-section-heading',
          text: `Archived Matches (${this.matchesTotal})`,
        }),
      ),
      toolbar,
    );

    if (this.listError) {
      panel.append(
        el('div', {
          className: 'alert-banner admin-list-error',
          text: this.listError,
          attrs: { role: 'alert' },
        }),
      );
    }

    if (this.matches.length === 0) {
      panel.append(
        el('p', {
          className: 'field-hint admin-empty-matches',
          text: this.listLoading
            ? 'Loading archived matches…'
            : 'No matches match the current filters.',
        }),
      );
      if (this.matchesTotal > this.limit || this.offset > 0) {
        panel.append(this.buildPaginationBar());
      }
      return panel;
    }

    const tbody = el('tbody');
    for (const meta of this.matches) {
      const isSelected = this.selectedMatchId === meta.matchId;
      const tr = el('tr', {
        className: `admin-match-row${isSelected ? ' is-selected' : ''}`,
        attrs: { 'data-match-id': meta.matchId },
      });
      tr.addEventListener('click', () => {
        void this.selectMatch(meta.matchId);
      });

      const modeCell = el(
        'td',
        undefined,
        el('span', {
          className: `admin-mode-badge mode-${meta.gameMode}`,
          text: formatModeBadge(meta.gameMode),
        }),
      );

      const mapCell = el(
        'td',
        undefined,
        el('div', { className: 'admin-cell-main', text: meta.mapName }),
        meta.tags && meta.tags.length > 0
          ? el('div', {
              className: 'admin-cell-sub',
              text: meta.tags.join(', '),
            })
          : null,
      );

      const dateCell = el(
        'td',
        undefined,
        el('div', {
          className: 'admin-cell-main admin-mono',
          text: formatDateCompact(meta.startedAt),
        }),
        el('div', {
          className: 'admin-cell-sub admin-mono',
          text: formatDurationShort(meta.durationSec),
        }),
      );

      const outcomeCell = el(
        'td',
        undefined,
        el('span', {
          className: `admin-outcome-text result-${meta.outcome.result ?? 'unknown'}`,
          text: formatMatchOutcome(meta),
        }),
      );

      const reportsCell = el(
        'td',
        undefined,
        el('span', {
          className: `admin-pill${meta.reportCount > 0 ? ' has-items' : ''}`,
          text: `${meta.reportCount}`,
        }),
        meta.serverDesync
          ? el('span', {
              className: 'admin-error-badge',
              text: meta.serverDesync.firstFrame === undefined
                ? 'Desync'
                : `Desync at frame ${meta.serverDesync.firstFrame}`,
            })
          : null,
        meta.clientErrorCount > 0
          ? el('span', {
              className: 'admin-error-badge',
              text: `${meta.clientErrorCount} err`,
            })
          : null,
      );

      const ratingCell = el(
        'td',
        undefined,
        el('span', {
          className: 'admin-mono',
          text:
            meta.avgFunRating !== null && meta.avgFunRating !== undefined
              ? `★ ${meta.avgFunRating.toFixed(1)} (${meta.interviewCount})`
              : `— (${meta.interviewCount})`,
        }),
      );

      const pinBtn = el('button', {
        className: `btn btn-xs ${meta.pinned ? 'btn-primary' : 'btn-ghost'} admin-pin-btn`,
        text: meta.pinned ? 'Pinned' : 'Pin',
        attrs: {
          type: 'button',
          'aria-pressed': meta.pinned ? 'true' : 'false',
        },
      });
      pinBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        void this.togglePin(meta);
      });

      const zipLink = el('a', {
        className: 'btn btn-secondary btn-xs admin-dl-zip',
        text: '.zip',
        attrs: {
          href: getAdminMatchBundleUrl(meta.matchId),
          download: `${meta.matchId}-bundle.zip`,
        },
      });
      zipLink.addEventListener('click', (e) => e.stopPropagation());

      let replayLink: HTMLAnchorElement | null = null;
      if (meta.hasReplay) {
        replayLink = el('a', {
          className: 'btn btn-secondary btn-xs admin-dl-replay',
          text: '.sdfz',
          attrs: {
            href: getAdminMatchReplayUrl(meta.matchId),
            download: `${meta.matchId}.sdfz`,
          },
        });
        replayLink.addEventListener('click', (e) => e.stopPropagation());
      }

      const isConfirmDelete = this.pendingDeleteMatchId === meta.matchId;
      const deleteBtn = el('button', {
        className: `btn btn-xs ${isConfirmDelete ? 'btn-danger' : 'btn-ghost'} admin-delete-btn`,
        text: isConfirmDelete ? 'Confirm Delete?' : 'Delete',
        attrs: { type: 'button' },
      });
      deleteBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        void this.handleDeleteMatch(meta.matchId);
      });

      const actionsCell = el(
        'td',
        { className: 'admin-actions-cell' },
        pinBtn,
        replayLink,
        zipLink,
        deleteBtn,
      );

      tr.append(
        modeCell,
        mapCell,
        dateCell,
        outcomeCell,
        reportsCell,
        ratingCell,
        actionsCell,
      );
      tbody.append(tr);
    }

    const table = el(
      'table',
      { className: 'admin-matches-table' },
      el(
        'thead',
        undefined,
        el(
          'tr',
          undefined,
          el('th', { text: 'Mode' }),
          el('th', { text: 'Map' }),
          el('th', { text: 'Date / Dur' }),
          el('th', { text: 'Outcome' }),
          el('th', { text: 'Reports / Errors' }),
          el('th', { text: 'Feedback' }),
          el('th', { text: 'Actions' }),
        ),
      ),
      tbody,
    );

    panel.append(el('div', { className: 'admin-table-wrap' }, table));

    if (this.matchesTotal > this.limit || this.offset > 0) {
      panel.append(this.buildPaginationBar());
    }

    return panel;
  }

  private buildPaginationBar(): HTMLElement {
    const prevBtn = el('button', {
      className: 'btn btn-ghost btn-xs admin-prev-page-btn',
      text: '← Prev',
      attrs: { type: 'button' },
    });
    prevBtn.disabled = this.offset === 0;
    prevBtn.addEventListener('click', () => {
      this.offset = Math.max(0, this.offset - this.limit);
      void this.refreshDashboard();
    });

    const nextBtn = el('button', {
      className: 'btn btn-ghost btn-xs admin-next-page-btn',
      text: 'Next →',
      attrs: { type: 'button' },
    });
    nextBtn.disabled = this.offset + this.limit >= this.matchesTotal;
    nextBtn.addEventListener('click', () => {
      this.offset += this.limit;
      void this.refreshDashboard();
    });

    const labelText =
      this.matches.length > 0
        ? `Showing ${this.offset + 1}–${Math.min(this.offset + this.matches.length, this.matchesTotal)} of ${this.matchesTotal}`
        : `Page empty (offset ${this.offset}) · ${this.matchesTotal} total`;

    return el(
      'div',
      { className: 'admin-pagination' },
      prevBtn,
      el('span', {
        className: 'field-hint admin-mono',
        text: labelText,
      }),
      nextBtn,
    );
  }

  private buildMatchDetailSection(): HTMLElement {
    const section = el('section', {
      className: 'panel admin-detail-panel',
      attrs: { 'aria-label': 'Match Detail Inspector' },
    });

    if (this.detailLoading) {
      section.append(
        el('p', {
          className: 'field-hint',
          text: `Loading match ${this.selectedMatchId}…`,
        }),
      );
      return section;
    }

    if (this.detailError || !this.selectedDetail) {
      section.append(
        el('div', {
          className: 'alert-banner',
          text: this.detailError || 'Match detail unavailable.',
          attrs: { role: 'alert' },
        }),
      );
      return section;
    }

    const detail = this.selectedDetail;
    const { meta } = detail;

    const downloadLinks = el(
      'div',
      { className: 'admin-detail-downloads' },
      meta.hasReplay
        ? el('a', {
            className: 'btn btn-secondary btn-xs',
            text: 'Download .sdfz',
            attrs: {
              href: getAdminMatchReplayUrl(meta.matchId),
              download: `${meta.matchId}.sdfz`,
            },
          })
        : null,
      el('a', {
        className: 'btn btn-secondary btn-xs',
        text: 'Download .zip Bundle',
        attrs: {
          href: getAdminMatchBundleUrl(meta.matchId),
          download: `${meta.matchId}-bundle.zip`,
        },
      }),
      meta.hasInfolog
        ? el('a', {
            className: 'btn btn-ghost btn-xs',
            text: 'infolog.txt',
            attrs: {
              href: getAdminMatchLogUrl(meta.matchId),
              target: '_blank',
              rel: 'noopener',
            },
          })
        : null,
      meta.hasScript
        ? el('a', {
            className: 'btn btn-ghost btn-xs',
            text: 'script.txt',
            attrs: {
              href: getAdminMatchScriptUrl(meta.matchId),
              target: '_blank',
              rel: 'noopener',
            },
          })
        : null,
    );

    const detailHeader = el(
      'div',
      { className: 'admin-detail-header' },
      el(
        'div',
        undefined,
        el('h3', {
          className: 'panel-title',
          text: `${meta.mapName} · ${formatMatchOutcome(meta)}`,
        }),
        el('div', {
          className: 'field-hint admin-mono',
          text: `${meta.matchId} · ${formatModeBadge(meta.gameMode)} · ${formatDurationShort(meta.durationSec)} · ${formatDateCompact(meta.startedAt)}`,
        }),
      ),
      downloadLinks,
    );
    section.append(detailHeader);

    // Timeline Strip + Selected Report Inspector
    section.append(this.buildReportTimelineAndInspector(detail));

    // Balance Telemetry Tables
    section.append(this.buildTelemetrySection(detail.telemetry));

    // Player Interview Cards
    section.append(this.buildInterviewsSection(detail.interviews));

    // Admin Notes & Tags Editor
    section.append(this.buildAdminNotesEditor(meta));

    return section;
  }

  private buildReportTimelineAndInspector(
    detail: AdminMatchDetailResponse,
  ): HTMLElement {
    const wrap = el('div', { className: 'admin-detail-block' });
    wrap.append(
      el('h4', {
        className: 'admin-sub-heading',
        text: `Report Timeline (${detail.reports.length})`,
      }),
    );

    if (detail.reports.length === 0) {
      wrap.append(
        el('p', {
          className: 'field-hint',
          text: 'No mid-game bug reports recorded for this match.',
        }),
      );
      return wrap;
    }

    const track = el('div', { className: 'admin-timeline-track' });
    for (const report of detail.reports) {
      const pct = computeReportTimelinePercent(report, detail.meta.durationSec);
      const isActive = report.reportId === this.selectedReportId;
      const pill = el('button', {
        className: `admin-timeline-pill cat-${report.category}${isActive ? ' is-active' : ''}`,
        text: `#${report.reportSeq} ${report.category}`,
        attrs: {
          type: 'button',
          title: `#${report.reportSeq} (${report.playerName}): ${report.note}`,
          'data-report-id': report.reportId,
        },
      });
      pill.style.left = `${pct.toFixed(2)}%`;
      pill.addEventListener('click', () => {
        this.selectedReportId = report.reportId;
        this.render();
      });
      track.append(pill);
    }

    const timelineLabels = el(
      'div',
      { className: 'admin-timeline-labels admin-mono' },
      el('span', { text: '0:00' }),
      el('span', { text: formatDurationShort(detail.meta.durationSec) }),
    );

    wrap.append(track, timelineLabels);

    const activeReport =
      detail.reports.find((r) => r.reportId === this.selectedReportId) ??
      detail.reports[0];

    if (activeReport) {
      wrap.append(this.buildSelectedReportPanel(detail.meta, activeReport));
    }

    return wrap;
  }

  private buildSelectedReportPanel(
    meta: MatchArchiveMeta,
    report: MatchBugReport,
  ): HTMLElement {
    const ctx = report.context;
    const cmd = buildResumeFrameCommand(meta, report);

    const copyBtn = el('button', {
      className: 'btn btn-secondary btn-xs admin-copy-resume-btn',
      text: 'Copy Resume Frame Command',
      attrs: { type: 'button' },
    });
    const copyStatus = el('span', {
      className: 'admin-copy-status',
      attrs: { role: 'status' },
    });
    copyBtn.addEventListener('click', () => {
      void copyToClipboard(cmd).then((ok) => {
        copyStatus.textContent = ok ? 'Copied!' : 'Copy failed';
        if (this.copyStatusTimer !== null && typeof window !== 'undefined') {
          window.clearTimeout(this.copyStatusTimer);
        }
        if (typeof window !== 'undefined') {
          this.copyStatusTimer = window.setTimeout(() => {
            copyStatus.textContent = '';
          }, 2000);
        }
      });
    });

    const clockText =
      ctx?.clock ??
      (report.approxGameSec !== undefined
        ? formatDurationShort(report.approxGameSec)
        : report.gameFrame !== undefined
          ? formatDurationShort(report.gameFrame / 30)
          : '—');

    const panel = el(
      'div',
      { className: 'admin-report-inspector' },
      el(
        'div',
        { className: 'admin-report-inspector-top' },
        el(
          'div',
          { className: 'admin-report-badges' },
          el('span', {
            className: 'admin-mono admin-report-seq',
            text: `#${report.reportSeq}`,
          }),
          el('span', {
            className: `interview-cat-badge cat-${report.category}`,
            text: report.category,
          }),
          el('span', {
            className: 'admin-pill',
            text: report.source,
          }),
          el('span', {
            className: 'admin-report-player',
            text: report.playerName,
          }),
          el('span', {
            className: 'admin-mono admin-report-clock',
            text: `Clock ${clockText} · Frame ${report.gameFrame ?? '—'}`,
          }),
        ),
        el(
          'div',
          { className: 'admin-copy-wrap' },
          copyBtn,
          copyStatus,
        ),
      ),
      el(
        'div',
        { className: 'admin-report-note-block' },
        el('strong', { text: 'Note: ' }),
        el('span', { text: report.note || '(empty)' }),
      ),
    );

    if (report.postGameNote) {
      panel.append(
        el(
          'div',
          { className: 'admin-report-postnote-block' },
          el('strong', { text: 'Post-game annotation: ' }),
          el('span', { text: report.postGameNote }),
        ),
      );
    }

    const metaGrid = el('div', { className: 'admin-report-context-grid' });
    if (ctx?.camera) {
      metaGrid.append(
        el(
          'div',
          { className: 'admin-context-kv' },
          el('span', { className: 'field-label', text: 'Camera Pose' }),
          el('code', {
            className: 'admin-mono',
            text: JSON.stringify(ctx.camera),
          }),
        ),
      );
    }
    if (ctx?.cursorWorld) {
      metaGrid.append(
        el(
          'div',
          { className: 'admin-context-kv' },
          el('span', { className: 'field-label', text: 'Cursor World' }),
          el('code', {
            className: 'admin-mono',
            text: `x=${ctx.cursorWorld.x}, z=${ctx.cursorWorld.z}`,
          }),
        ),
      );
    }
    if (ctx?.selectedUnits && ctx.selectedUnits.length > 0) {
      const unitsSummary = ctx.selectedUnits
        .map(
          (u) =>
            `${u.defName}${u.hp !== undefined ? ` (${u.hp}/${u.maxHp ?? '?'})` : ''}${u.tdRank !== undefined ? ` R${u.tdRank}` : ''}`,
        )
        .join(', ');
      metaGrid.append(
        el(
          'div',
          { className: 'admin-context-kv' },
          el('span', { className: 'field-label', text: 'Selected Units' }),
          el('code', { className: 'admin-mono', text: unitsSummary }),
        ),
      );
    }
    if (ctx?.modeState && Object.keys(ctx.modeState).length > 0) {
      metaGrid.append(
        el(
          'div',
          { className: 'admin-context-kv' },
          el('span', { className: 'field-label', text: 'Mode State' }),
          el('code', {
            className: 'admin-mono',
            text: JSON.stringify(ctx.modeState),
          }),
        ),
      );
    }
    if (metaGrid.children.length > 0) {
      panel.append(metaGrid);
    }

    if (ctx?.recentErrors && ctx.recentErrors.length > 0) {
      panel.append(
        el(
          'div',
          { className: 'admin-console-errors' },
          el('div', {
            className: 'field-label admin-errors-title',
            text: `Client Console Errors (${ctx.recentErrors.length})`,
          }),
          el('pre', {
            className: 'admin-errors-pre admin-mono',
            text: ctx.recentErrors.join('\n'),
          }),
        ),
      );
    }

    return panel;
  }

  private buildTelemetrySection(
    telemetry: MatchTelemetrySnapshot | null,
  ): HTMLElement {
    const wrap = el('div', { className: 'admin-detail-block' });
    wrap.append(
      el('h4', { className: 'admin-sub-heading', text: 'Balance Telemetry' }),
    );

    if (!telemetry) {
      wrap.append(
        el('p', {
          className: 'field-hint',
          text: 'No structured telemetry recorded for this match.',
        }),
      );
      return wrap;
    }

    if (telemetry.gameMode === 'glasswake') {
      const stats = telemetry.glasswake;
      wrap.append(
        el('p', { text: [
          'Wave ' + (telemetry.waveReached ?? '—'),
          'Swarm kills ' + (stats?.swarmKills ?? '—'),
          'Commanders left ' + (stats?.commanders ?? '—'),
          'Supplies ' + (stats?.supplies ?? '—'),
          'Repairs ' + (stats?.repairs ?? '—'),
          stats?.crownHealthPercent != null && 'Crown health ' + stats.crownHealthPercent + '%',
        ].filter(Boolean).join(' · ') }),
      );
      if (telemetry.waves?.length) {
        wrap.append(el('table', { className: 'admin-telemetry-table' },
          el('thead', {}, el('tr', {}, el('th', { text: 'Wave' }), el('th', { text: 'Enemies' }))),
          el('tbody', {}, ...telemetry.waves.map(w => el('tr', {},
            el('td', { text: String(w.wave) }), el('td', { text: String(w.count ?? '—') }))))));
      }
      return wrap;
    }

    if (telemetry.gameMode === 'td') {
      if (telemetry.waves && telemetry.waves.length > 0) {
        const tbody = el('tbody');
        for (const w of telemetry.waves) {
          const leaksText = w.leakedByDef
            ? Object.entries(w.leakedByDef)
                .map(([def, count]) => `${def}:${count}`)
                .join(', ') || '0'
            : '0';
          tbody.append(
            el(
              'tr',
              undefined,
              el('td', { className: 'admin-mono', text: String(w.wave) }),
              el('td', { text: (w.domains ?? []).join(', ') || '—' }),
              el('td', { className: 'admin-mono', text: String(w.count ?? '—') }),
              el('td', {
                className: 'admin-mono',
                text: String(w.totalHp ?? '—'),
              }),
              el('td', {
                className: 'admin-mono',
                text: `${w.livesBefore ?? '—'} → ${w.livesAfter ?? '—'}`,
              }),
              el('td', { className: 'admin-mono', text: leaksText }),
              el('td', {
                className: 'admin-mono',
                text:
                  w.durationSec !== undefined
                    ? `${w.durationSec.toFixed(1)}s`
                    : '—',
              }),
              el('td', {
                className: 'admin-mono',
                text: String(w.metalTotal ?? '—'),
              }),
            ),
          );
        }
        wrap.append(
          el('h5', { className: 'admin-table-caption', text: 'TD Waves' }),
          el(
            'div',
            { className: 'admin-table-wrap' },
            el(
              'table',
              { className: 'admin-telemetry-table admin-td-waves-table' },
              el(
                'thead',
                undefined,
                el(
                  'tr',
                  undefined,
                  el('th', { text: 'Wave' }),
                  el('th', { text: 'Domains' }),
                  el('th', { text: 'Count' }),
                  el('th', { text: 'Total HP' }),
                  el('th', { text: 'Lives' }),
                  el('th', { text: 'Leaks' }),
                  el('th', { text: 'Duration' }),
                  el('th', { text: 'Metal' }),
                ),
              ),
              tbody,
            ),
          ),
        );
      }

      const towerEntries = Object.entries(telemetry.towers ?? {}).sort(
        ([, a], [, b]) => b.totalDamage - a.totalDamage,
      );
      const totalDamage = towerEntries.reduce((sum, [, t]) => sum + t.totalDamage, 0);
      if (towerEntries.length > 0) {
        const tbody = el('tbody');
        for (const [towerId, stats] of towerEntries) {
          const damageShare =
            totalDamage > 0
              ? `${((100 * stats.totalDamage) / totalDamage).toFixed(1)}%`
              : '—';
          tbody.append(
            el(
              'tr',
              undefined,
              el('td', { text: formatTowerName(towerId) }),
              el('td', { className: 'admin-mono', text: String(stats.built) }),
              el('td', { className: 'admin-mono', text: String(stats.sold) }),
              el('td', { className: 'admin-mono', text: String(stats.maxRank) }),
              el('td', {
                className: 'admin-mono',
                text: String(stats.totalKills),
              }),
              el('td', {
                className: 'admin-mono',
                text: String(Math.round(stats.totalDamage)),
              }),
              el('td', {
                className: 'admin-mono',
                text: String(stats.totalMetalInvested),
              }),
              el('td', { className: 'admin-mono', text: damageShare }),
              el('td', {
                className: 'admin-mono',
                text: stats.towerWaves ? (stats.totalDamage / stats.towerWaves).toFixed(0) : '—',
              }),
              el('td', {
                className: 'admin-mono',
                text: stats.metalWaves ? (stats.totalDamage / stats.metalWaves).toFixed(2) : '—',
              }),
            ),
          );
        }
        wrap.append(
          el('h5', {
            className: 'admin-table-caption',
            text: telemetry.variant === 'versus' ? 'TD Towers (all lanes combined)' : 'TD Towers',
          }),
          el('p', {
            text: 'Wave averages count the fraction of each wave a tower was in play. Metal includes upgrades from purchase onward. Older matches lack timing data.',
          }),
          el(
            'div',
            { className: 'admin-table-wrap' },
            el(
              'table',
              { className: 'admin-telemetry-table admin-td-towers-table' },
              el(
                'thead',
                undefined,
                el(
                  'tr',
                  undefined,
                  el('th', { text: 'Tower' }),
                  el('th', { text: 'Built' }),
                  el('th', { text: 'Sold' }),
                  el('th', { text: 'Max Rank' }),
                  el('th', { text: 'Kills' }),
                  el('th', { text: 'Damage' }),
                  el('th', { text: 'Metal' }),
                  el('th', { text: 'Damage share' }),
                  el('th', { text: 'Dmg / tower / wave' }),
                  el('th', { text: 'Dmg / metal / wave' }),
                ),
              ),
              tbody,
            ),
          ),
        );
      }
      return wrap;
    }

    if (telemetry.gameMode === 'moba') {
      wrap.append(
        el(
          'div',
          { className: 'admin-moba-summary admin-mono' },
          `Blue Kills: ${telemetry.blueKills ?? 0} · Red Kills: ${telemetry.redKills ?? 0}`,
        ),
      );

      if (telemetry.turretFallTimes && telemetry.turretFallTimes.length > 0) {
        const list = el('ul', { className: 'admin-turret-falls admin-mono' });
        for (const fall of telemetry.turretFallTimes) {
          list.append(
            el('li', {
              text: `${fall.side ?? 'Side ?'} · ${fall.lane ?? 'Lane ?'} T${fall.tier ?? '?'} @ ${formatDurationShort(fall.timeSec)}`,
            }),
          );
        }
        wrap.append(
          el('h5', {
            className: 'admin-table-caption',
            text: 'Turret Fall Times',
          }),
          list,
        );
      }

      if (telemetry.champions && telemetry.champions.length > 0) {
        const tbody = el('tbody');
        for (const champ of telemetry.champions) {
          tbody.append(
            el(
              'tr',
              undefined,
              el('td', { text: champ.defName }),
              el('td', { className: 'admin-mono', text: String(champ.team) }),
              el('td', { text: champ.lane ?? '—' }),
              el('td', {
                className: 'admin-mono',
                text: String(champ.level ?? '—'),
              }),
              el('td', {
                className: 'admin-mono',
                text: `${champ.kills ?? 0}/${champ.deaths ?? 0}/${champ.assists ?? 0}`,
              }),
              el('td', {
                className: 'admin-mono',
                text: String(champ.gold ?? '—'),
              }),
            ),
          );
        }
        wrap.append(
          el('h5', { className: 'admin-table-caption', text: 'Champions' }),
          el(
            'div',
            { className: 'admin-table-wrap' },
            el(
              'table',
              { className: 'admin-telemetry-table admin-moba-champions-table' },
              el(
                'thead',
                undefined,
                el(
                  'tr',
                  undefined,
                  el('th', { text: 'Champion' }),
                  el('th', { text: 'Team' }),
                  el('th', { text: 'Lane' }),
                  el('th', { text: 'Level' }),
                  el('th', { text: 'K/D/A' }),
                  el('th', { text: 'Gold' }),
                ),
              ),
              tbody,
            ),
          ),
        );
      }
      return wrap;
    }

    if (telemetry.gameMode === 'siege') {
      const siege = telemetry.extra?.siege;
      const stat = (key: string, suffix = '') => {
        const n = siege && typeof siege === 'object' ? (siege as Record<string, unknown>)[key] : null;
        return typeof n === 'number' && Number.isFinite(n) ? n + suffix : '—';
      };
      wrap.append(
        el('div', { className: 'admin-siege-summary admin-mono' },
          el('div', { text: `Raptor anger: ${stat('anger', '%')}` }),
          el('div', { text: `Bonus waves: ${stat('waves')}` }),
          el('div', { text: `Queens killed: ${stat('queensKilled')}` }),
          el('div', { text: `Income bonus: ${stat('bonus', '%')}` }),
        ),
      );
      return wrap;
    }

    // Standard and Scavenger Siege share unit telemetry.
    const enabledList = (telemetry.customUnitsEnabled ?? []).join(', ') || 'None';
    wrap.append(
      el(
        'div',
        { className: 'admin-standard-summary' },
        el('div', {
          text: `Team Count: ${telemetry.teamCount ?? '—'}`,
        }),
        el('div', {
          text: `Custom Units Enabled: ${enabledList}`,
        }),
        el('div', {
          text: `Custom Units Built: ${telemetry.customUnitsBuiltCount ?? 0}`,
        }),
      ),
    );
    return wrap;
  }

  private buildInterviewsSection(
    interviews: MatchInterviewSubmission[],
  ): HTMLElement {
    const wrap = el('div', { className: 'admin-detail-block' });
    wrap.append(
      el('h4', {
        className: 'admin-sub-heading',
        text: `Player Interviews (${interviews.length})`,
      }),
    );

    if (interviews.length === 0) {
      wrap.append(
        el('p', {
          className: 'field-hint',
          text: 'No post-game interviews submitted for this match.',
        }),
      );
      return wrap;
    }

    const grid = el('div', { className: 'admin-interview-cards' });
    for (const iv of interviews) {
      const card = el(
        'div',
        { className: 'admin-interview-card' },
        el(
          'div',
          { className: 'admin-interview-card-header' },
          el('strong', { text: iv.playerName }),
          el('span', {
            className: 'admin-mono',
            text:
              iv.funRating !== undefined
                ? `★ ${iv.funRating}/5 · ${formatDifficultyLabel(iv.difficulty)}`
                : formatDifficultyLabel(iv.difficulty),
          }),
        ),
      );
      if (iv.weakPicks && iv.weakPicks.length > 0) {
        card.append(
          el('div', {
            className: 'admin-interview-line',
            text: `Too weak: ${iv.weakPicks.map(formatTowerName).join(', ')}`,
          }),
        );
      }
      if (iv.strongPicks && iv.strongPicks.length > 0) {
        card.append(
          el('div', {
            className: 'admin-interview-line',
            text: `Too strong: ${iv.strongPicks.map(formatTowerName).join(', ')}`,
          }),
        );
      }
      if (typeof iv.unfairWave === 'number') {
        card.append(
          el('div', {
            className: 'admin-interview-line',
            text: `Unfair wave: #${iv.unfairWave}`,
          }),
        );
      }
      if (iv.tags && iv.tags.length > 0) {
        card.append(
          el('div', {
            className: 'admin-interview-line',
            text: `Tags: ${iv.tags.join(', ')}`,
          }),
        );
      }
      if (iv.freeText) {
        card.append(
          el('p', { className: 'admin-interview-notes', text: iv.freeText }),
        );
      }
      grid.append(card);
    }

    wrap.append(grid);
    return wrap;
  }

  private buildAdminNotesEditor(meta: MatchArchiveMeta): HTMLElement {
    if (this.draftMatchId !== meta.matchId) {
      this.draftMatchId = meta.matchId;
      this.draftNotes = meta.adminNotes ?? '';
      this.draftTags = (meta.tags ?? []).join(', ');
      this.draftNotesDirty = false;
      this.draftNotesStatus = '';
      this.draftRevision += 1;
    }

    const notesTextarea = el('textarea', {
      className: 'input admin-notes-textarea',
      attrs: {
        rows: '3',
        placeholder: 'Admin triage notes…',
        'aria-label': 'Admin notes',
      },
    });
    notesTextarea.value = this.draftNotesDirty
      ? this.draftNotes
      : (meta.adminNotes ?? '');

    const tagsInput = el('input', {
      className: 'input admin-tags-input',
      attrs: {
        type: 'text',
        placeholder: 'Comma-separated tags (e.g. balance, regression, td)',
        'aria-label': 'Admin tags',
      },
    });
    tagsInput.value = this.draftNotesDirty
      ? this.draftTags
      : (meta.tags ?? []).join(', ');

    const saveBtn = el('button', {
      className: 'btn btn-primary btn-sm admin-save-notes-btn',
      text: 'Save Notes',
      attrs: { type: 'button' },
    });
    const statusEl = el('span', {
      className: 'admin-save-status',
      text: this.draftNotesStatus,
      attrs: { role: 'status' },
    });

    notesTextarea.addEventListener('input', () => {
      this.draftMatchId = meta.matchId;
      this.draftNotes = notesTextarea.value;
      this.draftNotesDirty = true;
      this.draftNotesStatus = '';
      this.draftRevision += 1;
      statusEl.textContent = '';
    });

    tagsInput.addEventListener('input', () => {
      this.draftMatchId = meta.matchId;
      this.draftTags = tagsInput.value;
      this.draftNotesDirty = true;
      this.draftNotesStatus = '';
      this.draftRevision += 1;
      statusEl.textContent = '';
    });

    saveBtn.addEventListener('click', () => {
      const saveMatchId = meta.matchId;
      const saveRevision = this.draftRevision;
      const tags = tagsInput.value
        .split(',')
        .map((t) => t.trim())
        .filter((t) => t.length > 0);
      saveBtn.disabled = true;
      this.draftNotesStatus = 'Saving…';
      statusEl.textContent = 'Saving…';
      void patchAdminMatch(saveMatchId, {
        adminNotes: notesTextarea.value,
        tags,
      })
        .then((updated) => {
          if (this.destroyed) return;
          saveBtn.disabled = false;
          this.matches = this.matches.map((m) =>
            m.matchId === updated.matchId ? updated : m,
          );
          if (this.selectedDetail?.meta.matchId === updated.matchId) {
            this.selectedDetail = { ...this.selectedDetail, meta: updated };
          }
          if (
            this.draftMatchId === saveMatchId &&
            this.draftRevision === saveRevision
          ) {
            this.draftNotes = updated.adminNotes ?? '';
            this.draftTags = (updated.tags ?? []).join(', ');
            this.draftNotesDirty = false;
            this.draftNotesStatus = 'Saved!';
            statusEl.textContent = 'Saved!';
          }
        })
        .catch((err) => {
          if (this.destroyed) return;
          saveBtn.disabled = false;
          if (
            this.draftMatchId === saveMatchId &&
            this.draftRevision === saveRevision
          ) {
            const msg = err instanceof Error ? err.message : 'Save failed';
            this.draftNotesStatus = msg;
            statusEl.textContent = msg;
          }
        });
    });

    return el(
      'div',
      { className: 'admin-detail-block admin-notes-editor' },
      el('h4', { className: 'admin-sub-heading', text: 'Admin Notes & Tags' }),
      el(
        'div',
        { className: 'field' },
        el('label', { className: 'field-label', text: 'Notes' }),
        notesTextarea,
      ),
      el(
        'div',
        { className: 'field' },
        el('label', { className: 'field-label', text: 'Tags (comma-separated)' }),
        tagsInput,
      ),
      el('div', { className: 'admin-notes-actions' }, saveBtn, statusEl),
    );
  }
}
