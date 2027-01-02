import { BackupPanel } from '../features/admin/BackupPanel.js';
import { MapCachePanel } from '../features/admin/MapCachePanel.js';
import { DirectorPanel } from '../features/admin/DirectorPanel.js';
import { FeedbackPanel } from '../features/admin/FeedbackPanel.js';
import { NotificationPanel, notificationPages } from '../features/admin/Notifications.js';
import { AutomationPanel, automationPages } from '../features/admin/Automation.js';
import { Diagnostics } from '../features/admin/Diagnostics.js';
import { Agents } from '../features/admin/Agents.js';
import { ResiliencePanel } from '../features/admin/ResiliencePanel.js';
import { pages, adminLocation, adminPath } from '../features/admin/navigation.js';
import '../features/admin/navigation.css';
import { PrivacyAdmin } from './Privacy.js';
import { AccountAdmin } from './Accounts.js';
import { AdminMetrics } from './AdminMetrics.js';
import {
  type AdminAnalyticsSummary,
  type MatchArchiveMeta,
  type MatchArchiveStorageStats,
} from '@within-reason/shared';
import {
  adminLogin,
  adminLogout,
  ApiError,
  deleteAdminMatch,
  fetchAdminAnalytics,
  fetchAdminAuthStatus,
  fetchAdminStorage,
  patchAdminMatch,
} from '../api.js';
import { clearChildren, el } from '../dom.js';
import { buildStorageBar, buildAnalyticsStrip, deploymentPanel } from '../features/admin/summary.js';
import { MatchDetail } from '../features/admin/MatchDetail.js';
import { LiveLobbies } from '../features/admin/LiveLobbies.js';
import { InfrastructurePanel } from '../features/admin/InfrastructurePanel.js';
import { ReplayAnalysis } from '../features/admin/ReplayAnalysis.js';
import { ArchiveList } from '../features/admin/ArchiveList.js';

export { formatBytes, formatMatchOutcome, formatTimestamp } from '../features/admin/format.js';
export { buildResumeFrameCommand, computeReportTimelinePercent } from '../features/admin/MatchDetail.js';
export { isLiveRoomMatchActive, formatLiveRoomMode, formatLiveRoomStatus } from '../features/admin/LiveLobbies.js';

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

export interface AdminPortalOptions {
  onNavigateBack?: () => void;
}

const DEFAULT_DESKTOP_SECTIONS = ['Activity', 'Operations', 'Infrastructure'] as const;

export class AdminPortal {
  private readonly expandedSections = new Set<string>();
  private readonly root: HTMLElement;
  private readonly options: AdminPortalOptions;

  private destroyed = false;
  private configured = true;
  private authenticated = false;
  private authLoading = true;
  private authError = '';

  private mobileNavOpen = false;
  private navFilter = '';
  private openIncidentCount: number | null = null;
  private pendingApprovalCount: number | null = null;
  private statusAbort?: AbortController;

  private storageStats: MatchArchiveStorageStats | null = null;
  private analytics: AdminAnalyticsSummary | null = null;

  private readonly liveSlot = el('div', { className: 'admin-live-slot' });
  private statusStripEl: HTMLElement | null = null;
  private railSearchInput: HTMLInputElement | null = null;
  private railBadgeNodes = new Map<string, HTMLElement>();

  private readonly live = new LiveLobbies(
    () => this.renderLiveSlot(),
    () => !this.destroyed && this.authenticated && !this.metricsView,
    () => this.expireSession(),
  );
  private readonly detail = new MatchDetail(
    () => this.render(),
    meta => this.archive.updateMeta(meta),
    () => this.closeMatchDetail(),
  );
  private readonly archive = new ArchiveList(
    () => { this.record('matches', this.detail.matchId ?? ''); return this.refreshDashboard(); },
    id => this.openMatch(id),
    meta => this.togglePin(meta),
    id => this.handleDeleteMatch(id),
    () => this.render(),
  );

  private versionPanel?: HTMLElement;
  private accountsEnabled = false;
  private metricsView?: AdminMetrics | AccountAdmin | PrivacyAdmin | ReplayAnalysis | BackupPanel | MapCachePanel | InfrastructurePanel | ResiliencePanel | Agents | Diagnostics | AutomationPanel | NotificationPanel | FeedbackPanel | DirectorPanel;
  private tab = 'matches';

  private dashboardRequestSeq = 0;
  private session = 0;

  private readonly onRootClick = (rawEvent: Event): void => {
    const event = rawEvent as MouseEvent;
    if (
      event.defaultPrevented ||
      (typeof event.button === 'number' && event.button !== 0) ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }
    const target = event.target as HTMLElement | null;
    const anchor =
      typeof target?.closest === 'function'
        ? (target.closest('a[href]') as HTMLAnchorElement | null)
        : target?.tagName === 'A'
          ? (target as HTMLAnchorElement)
          : null;
    if (!anchor) return;
    if (
      anchor.getAttribute('download') !== null ||
      anchor.getAttribute('target') === '_blank'
    ) {
      return;
    }
    const href = anchor.getAttribute('href') ?? '';
    if (!href.startsWith('/admin')) return;
    event.preventDefault();
    this.navigateSpa(href);
  };

  private readonly onGlobalKeydown = (rawEvent: Event): void => {
    const event = rawEvent as KeyboardEvent;
    if (
      this.destroyed ||
      !this.authenticated ||
      event.key !== '/' ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey
    ) {
      return;
    }
    const active = document.activeElement as HTMLElement | null;
    const tag = active?.tagName?.toUpperCase() ?? '';
    if (
      tag === 'INPUT' ||
      tag === 'TEXTAREA' ||
      tag === 'SELECT' ||
      active?.isContentEditable
    ) {
      return;
    }
    if (!this.railSearchInput) return;
    event.preventDefault();
    if (!this.mobileNavOpen) {
      const menuBtn = this.root.querySelector<HTMLButtonElement>('.admin-menu');
      if (menuBtn) {
        this.mobileNavOpen = true;
        menuBtn.setAttribute('aria-expanded', 'true');
      }
    }
    this.railSearchInput.focus();
  };

  constructor(root: HTMLElement, options: AdminPortalOptions = {}) {
    this.root = root;
    this.options = options;
    this.initDefaultExpandedSections();
    this.root.addEventListener('click', this.onRootClick);
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('keydown', this.onGlobalKeydown);
    }
  }

  private initDefaultExpandedSections(): void {
    const isDesktop =
      typeof window === 'undefined' ||
      typeof window.innerWidth !== 'number' ||
      window.innerWidth > 960;
    if (isDesktop) {
      for (const section of DEFAULT_DESKTOP_SECTIONS) {
        this.expandedSections.add(section);
      }
    }
    this.ensureActiveSectionExpanded(this.tab);
  }

  private ensureActiveSectionExpanded(tab: string): void {
    const page = pages.find(([id]) => id === tab);
    if (page) {
      this.expandedSections.add(page[2]);
    }
  }

  private navigateSpa(href: string): void {
    const parsed = new URL(href, 'http://localhost');
    const pathWithSearch = parsed.pathname + parsed.search + parsed.hash;
    if (window.history?.pushState) {
      window.history.pushState(null, '', pathWithSearch);
      // Update minimal test location mocks that only capture pathname
      if (window.location && window.location.pathname + (window.location.search ?? '') !== parsed.pathname + parsed.search) {
        try {
          window.location.pathname = parsed.pathname;
          window.location.search = parsed.search;
        } catch {
          // Real browser Location is already updated by pushState.
        }
      }
    } else if (window.location) {
      try {
        window.location.pathname = parsed.pathname;
        window.location.search = parsed.search;
      } catch {
        // Ignore read-only location errors.
      }
    }
    void this.followLocation();
  }

  private destroyMetricsView(): void {
    const view = this.metricsView as { destroy?: () => void } | undefined;
    if (view && typeof view.destroy === 'function') {
      view.destroy();
    }
    this.metricsView = undefined;
  }

  private record(tab: string, item = '', replace = false) {
    const url = adminPath(
      tab,
      item,
      tab === 'matches'
        ? this.archive.search()
        : replace && ['logs', 'incidents', 'feedback'].includes(tab)
          ? (window.location?.search?.slice(1) ?? '')
          : '',
    );
    const loc = window.location;
    if (!loc || loc.pathname + (loc.search ?? '') + (loc.hash ?? '') === url) return;
    if (replace) window.history?.replaceState?.(null, '', url);
    else window.history?.pushState?.(null, '', url);
  }

  private async openMatch(id: string) {
    if (this.tab !== 'matches') this.switchTab('matches', undefined, false);
    this.record('matches', id);
    await this.detail.selectMatch(id);
    const detailPanel = this.root.querySelector('.admin-detail-panel');
    detailPanel?.scrollIntoView?.({ block: 'start' });
    this.root
      .querySelector<HTMLElement>('.admin-detail-heading')
      ?.focus?.({ preventScroll: true });
  }

  private closeMatchDetail(): void {
    const closedId = this.detail.matchId;
    this.detail.reset();
    this.record('matches', '', true);
    this.render();
    if (closedId) {
      this.root
        .querySelector<HTMLElement>(`[data-match-select-id="${closedId}"]`)
        ?.focus?.({ preventScroll: true });
    }
  }

  async followLocation() {
    if (this.destroyed || !this.authenticated) return;
    const { tab, item, query } = adminLocation(window.location);
    const allowed =
      this.accountsEnabled ||
      !['accounts', 'privacy', 'agents', 'permissions', 'audit'].includes(tab)
        ? tab
        : 'matches';
    this.ensureActiveSectionExpanded(allowed);
    if (allowed === 'matches') this.archive.restore(query);
    this.record(allowed, item, true);
    this.switchTab(allowed, item, false);
    if (allowed === 'matches') {
      await Promise.all([
        this.refreshDashboard(),
        item && this.detail.selectMatch(item),
      ]);
      if (item && !this.destroyed) {
        this.root
          .querySelector<HTMLElement>('.admin-detail-heading')
          ?.focus?.({ preventScroll: true });
      }
    }
  }

  private switchTab(tab: string, player?: string, push = true): void {
    if (push) this.record(tab, player);
    this.detail.reset();
    this.archive.pendingDeleteMatchId = null;
    this.tab = tab;
    this.ensureActiveSectionExpanded(tab);
    this.destroyMetricsView();
    if (tab === 'infrastructure' || tab === 'ports' || tab === 'releases') {
      this.live.clearLiveRoomsTimer();
      this.metricsView = new InfrastructurePanel(() => this.expireSession(), tab);
    } else if (tab === 'recovery') {
      this.live.clearLiveRoomsTimer();
      this.metricsView = new BackupPanel();
    } else if (tab === 'map-cache') {
      this.live.clearLiveRoomsTimer();
      this.metricsView = new MapCachePanel(() => this.expireSession());
    } else if (tab === 'director') {
      this.live.clearLiveRoomsTimer();
      this.metricsView = new DirectorPanel();
    } else if (tab === 'feedback' || tab === 'regressions') {
      this.live.clearLiveRoomsTimer();
      this.metricsView = new FeedbackPanel(tab, player);
    } else if (notificationPages.includes(tab)) {
      this.live.clearLiveRoomsTimer();
      this.metricsView = new NotificationPanel(tab);
    } else if (automationPages.includes(tab)) {
      this.live.clearLiveRoomsTimer();
      this.metricsView = new AutomationPanel(tab);
    } else if (['diagnostics', 'logs', 'incidents'].includes(tab)) {
      this.live.clearLiveRoomsTimer();
      this.metricsView = new Diagnostics(tab, player);
    } else if (tab === 'monitoring' || tab === 'backups') {
      this.live.clearLiveRoomsTimer();
      this.metricsView = new ResiliencePanel(() => this.expireSession(), tab);
    } else if (['agents', 'permissions', 'audit'].includes(tab)) {
      this.live.clearLiveRoomsTimer();
      this.metricsView = new Agents(tab);
    } else if (tab === 'replays') {
      this.live.clearLiveRoomsTimer();
      this.metricsView = new ReplayAnalysis(() => this.expireSession());
    } else if (tab === 'accounts' || tab === 'privacy') {
      this.live.clearLiveRoomsTimer();
      this.metricsView = tab === 'accounts' ? new AccountAdmin() : new PrivacyAdmin();
    } else if (tab !== 'matches') {
      this.live.clearLiveRoomsTimer();
      this.metricsView = new AdminMetrics(
        tab === 'td' || tab === 'campaigns' ? tab : 'players',
        id => void this.openMatch(id),
        name => this.switchTab('players', name),
        player,
      );
    } else {
      this.live.scheduleLiveRoomsRefresh();
      if (push) void this.refreshDashboard();
    }
    this.render();
    if (push) {
      this.root
        .querySelector<HTMLElement>('.admin-page-heading')
        ?.focus?.({ preventScroll: true });
    }
  }

  destroy(): void {
    this.destroyed = true;
    this.statusAbort?.abort();
    this.root.removeEventListener?.('click', this.onRootClick);
    if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
      document.removeEventListener('keydown', this.onGlobalKeydown);
    }
    this.resetDashboard();
    clearChildren(this.root);
  }

  async init(): Promise<void> {
    this.authLoading = true;
    this.authError = '';
    this.render();

    try {
      const independent = ['feedback', 'regressions', ...notificationPages, ...automationPages, 'diagnostics', 'logs', 'incidents'].includes(adminLocation(window.location).tab);
      const status =
        independent &&
        (await fetch('/api/v1/monitor/session', { cache: 'no-store' })
          .then(async res => res.ok && (await res.json()).authenticated === true)
          .catch(() => false))
          ? { configured: true, authenticated: true, accountsEnabled: true }
          : await fetchAdminAuthStatus();
      if (this.destroyed) return;
      this.accountsEnabled = !!status.accountsEnabled;
      this.configured = status.configured;
      this.authenticated = status.authenticated;
      this.authLoading = false;
      this.render();
      if (this.configured && this.authenticated) {
        void this.refreshStatusSummary();
        await this.followLocation();
      }
    } catch (err) {
      if (this.destroyed) return;
      this.authLoading = false;
      this.authError =
        err instanceof Error ? err.message : 'Failed to verify admin status.';
      this.render();
    }
  }

  private async refreshStatusSummary(): Promise<void> {
    if (this.destroyed || !this.authenticated) return;
    this.statusAbort?.abort();
    const abort = new AbortController();
    this.statusAbort = abort;
    const opts = { cache: 'no-store' as const, signal: abort.signal };
    const [monRes, autoRes] = await Promise.all([
      fetch('/api/v1/monitor/status', opts)
        .then(async r => (r.ok ? ((await r.json()) as { open?: unknown }) : null))
        .catch(() => null),
      fetch('/api/v1/monitor/automation', opts)
        .then(async r =>
          r.ok
            ? ((await r.json()) as { proposals?: Array<{ state?: string }> })
            : null,
        )
        .catch(() => null),
    ]);
    if (this.destroyed || abort.signal.aborted) return;
    let changed = false;
    if (monRes && typeof monRes.open === 'number') {
      this.openIncidentCount = monRes.open;
      changed = true;
    }
    if (autoRes && Array.isArray(autoRes.proposals)) {
      this.pendingApprovalCount = autoRes.proposals.filter(
        p => p.state === 'pending',
      ).length;
      changed = true;
    }
    if (changed) {
      this.updateLiveStatusIndicators();
    }
  }

  private renderLiveSlot(): void {
    if (this.destroyed) return;
    if (this.live.hasContent) {
      this.liveSlot.hidden = false;
      this.liveSlot.replaceChildren(this.live.buildLiveLobbiesSection());
    } else {
      this.liveSlot.hidden = true;
      this.liveSlot.replaceChildren();
    }
    this.updateLiveStatusIndicators();
  }

  private updateLiveStatusIndicators(): void {
    const lobbyCount = this.live.roomCount;

    const setBadge = (tabId: string, count: number | null, toneClass: string) => {
      const badge = this.railBadgeNodes.get(tabId);
      if (!badge) return;
      if (count !== null && count > 0) {
        badge.textContent = String(count);
        badge.className = `admin-rail-badge ${toneClass}`.trim();
        badge.hidden = false;
      } else {
        badge.textContent = '';
        badge.hidden = true;
      }
    };

    setBadge('matches', lobbyCount, 'is-live');
    setBadge('incidents', this.openIncidentCount, 'is-danger');
    setBadge('approvals', this.pendingApprovalCount, 'is-warn');

    if (!this.statusStripEl) return;
    const pills: HTMLElement[] = [];
    if (lobbyCount !== null) {
      pills.push(
        el('a', {
          className: `admin-status-pill${lobbyCount > 0 ? ' is-live' : ''}`,
          text: `${lobbyCount} active ${lobbyCount === 1 ? 'lobby' : 'lobbies'}`,
          attrs: { href: adminPath('matches') },
        }),
      );
    }
    if (this.openIncidentCount !== null) {
      pills.push(
        el('a', {
          className: `admin-status-pill${this.openIncidentCount > 0 ? ' is-danger' : ' is-ok'}`,
          text: `${this.openIncidentCount} open ${this.openIncidentCount === 1 ? 'incident' : 'incidents'}`,
          attrs: { href: adminPath('incidents') },
        }),
      );
    }
    if (this.pendingApprovalCount !== null) {
      pills.push(
        el('a', {
          className: `admin-status-pill${this.pendingApprovalCount > 0 ? ' is-warn' : ''}`,
          text: `${this.pendingApprovalCount} pending ${this.pendingApprovalCount === 1 ? 'approval' : 'approvals'}`,
          attrs: { href: adminPath('approvals') },
        }),
      );
    }
    this.statusStripEl.hidden = pills.length === 0;
    this.statusStripEl.replaceChildren(...pills);
  }

  refreshLiveRooms(options?: { deferRender?: boolean }): Promise<boolean> {
    return this.live.refreshLiveRooms(options);
  }

  async refreshDashboard(): Promise<void> {
    const seq = ++this.dashboardRequestSeq;
    this.archive.listLoading = true;
    this.archive.listError = '';
    this.render();

    const liveRoomsPromise = this.refreshLiveRooms({ deferRender: true });

    try {
      const [storage, page, analytics] = await Promise.all([
        fetchAdminStorage(),
        this.archive.fetchPage(),
        fetchAdminAnalytics({
          mode: this.archive.filterMode || 'all',
          days: 14,
        }),
      ]);
      await liveRoomsPromise;
      if (this.destroyed || seq !== this.dashboardRequestSeq) return;

      this.storageStats = storage;
      this.archive.showPage(page);
      this.analytics = analytics;
      this.render();
    } catch (err) {
      await liveRoomsPromise;
      if (this.destroyed || seq !== this.dashboardRequestSeq) return;
      this.archive.listLoading = false;
      if (err instanceof ApiError && err.status === 401) {
        this.expireSession();
        return;
      } else {
        this.archive.listError =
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
      void this.refreshStatusSummary();
      await this.followLocation();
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

  private resetDashboard(): void {
    this.session++;
    this.dashboardRequestSeq++;
    this.statusAbort?.abort();
    this.live.reset();
    this.detail.reset();
    this.archive.reset();
    this.destroyMetricsView();
    this.tab = 'matches';
    this.storageStats = null;
    this.analytics = null;
    this.openIncidentCount = null;
    this.pendingApprovalCount = null;
    this.navFilter = '';
    this.mobileNavOpen = false;
    this.authenticated = false;
  }

  private expireSession(): void {
    this.resetDashboard();
    this.authError = 'Admin session expired. Please sign in again.';
    this.render();
  }

  private async handleLogout(): Promise<void> {
    this.resetDashboard();
    await adminLogout().catch(() => {});
    if (!this.destroyed) this.render();
  }

  private async togglePin(meta: MatchArchiveMeta): Promise<void> {
    const session = this.session;
    try {
      const updated = await patchAdminMatch(meta.matchId, {
        pinned: !meta.pinned,
      });
      if (session !== this.session) return;
      this.archive.updateMeta(updated);
      this.detail.updateMeta(updated);
      const storage = await fetchAdminStorage().catch(
        () => this.storageStats,
      );
      if (session !== this.session) return;
      this.storageStats = storage;
      this.render();
    } catch (err) {
      if (session !== this.session) return;
      this.archive.listError =
        err instanceof Error ? err.message : 'Failed to update pin status.';
      this.render();
    }
  }

  private async handleDeleteMatch(matchId: string): Promise<void> {
    if (this.archive.pendingDeleteMatchId !== matchId) {
      this.archive.pendingDeleteMatchId = matchId;
      this.render();
      return;
    }

    this.archive.pendingDeleteMatchId = null;
    const session = this.session;
    try {
      await deleteAdminMatch(matchId);
      if (session !== this.session) return;
      if (this.detail.matchId === matchId) {
        this.detail.reset();
        this.record('matches', '', true);
      }
      await this.refreshDashboard();
    } catch (err) {
      if (session !== this.session) return;
      this.archive.listError =
        err instanceof Error ? err.message : 'Failed to delete match.';
      this.render();
    }
  }

  render(): void {
    clearChildren(this.root);
    this.railBadgeNodes.clear();
    this.railSearchInput = null;
    this.statusStripEl = null;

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

    const page = pages.find(([id]) => this.tab === id) ?? pages[0];
    const heading = this.authenticated ? page[1] : 'Administration';
    if (window.location) document.title = heading + ' · Within Reason';
    const header = el(
      'div',
      { className: 'panel admin-top-header' },
      el(
        'div',
        { className: 'admin-title-group' },
        el('span', { className: 'admin-eyebrow', text: 'Administration / ' + page[2] }),
        el('h2', {
          className: 'panel-title admin-page-heading',
          text: heading,
          attrs: { tabindex: '-1' },
        }),
        el('div', {
          className: 'field-hint',
          text: this.authenticated ? page[3] : 'Within Reason',
        }),
      ),
      headerActions,
    );
    if (this.configured && this.authenticated) {
      this.versionPanel ??= deploymentPanel();
      this.statusStripEl = el('div', {
        className: 'admin-status-strip',
        attrs: { 'aria-label': 'Live operational status' },
      });
      header.append(this.versionPanel, this.statusStripEl);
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
      className: 'admin-rail',
      attrs: { 'aria-label': 'Admin views' },
    });
    const menu = el('button', {
      className: 'admin-menu btn btn-secondary',
      text: 'Browse admin pages ▾',
      attrs: {
        type: 'button',
        'aria-expanded': String(this.mobileNavOpen),
        'aria-controls': 'admin-sections',
      },
    });
    tabs.id = 'admin-sections';
    menu.addEventListener('click', () => {
      this.mobileNavOpen = !this.mobileNavOpen;
      menu.setAttribute('aria-expanded', String(this.mobileNavOpen));
    });

    const railSearch = el('input', {
      className: 'input input-sm admin-rail-search',
      attrs: {
        type: 'search',
        placeholder: 'Jump to page… (/)',
        'aria-label': 'Filter admin pages',
      },
    });
    railSearch.value = this.navFilter;
    this.railSearchInput = railSearch;
    const noMatchHint = el('p', {
      className: 'field-hint admin-rail-empty',
      text: 'No matching pages.',
    });
    noMatchHint.hidden = true;
    tabs.append(railSearch, noMatchHint);

    const groups = new Map<string, HTMLDetailsElement>();
    const navItems: Array<{
      id: string;
      section: string;
      haystack: string;
      link: HTMLAnchorElement;
    }> = [];

    for (const [id, label, section, desc] of pages) {
      if (!this.accountsEnabled && section === 'Access') continue;
      if (!groups.has(section)) {
        const group = el('details', {}, el('summary', { text: section }));
        group.open = this.expandedSections.has(section);
        group.addEventListener('toggle', () => {
          if (this.navFilter.trim()) return;
          if (group.open) this.expandedSections.add(section);
          else this.expandedSections.delete(section);
        });
        groups.set(section, group);
        tabs.append(group);
      }
      const tab = el('a', {
        className: 'admin-tab-' + id,
        text: label,
        attrs: {
          href: adminPath(id),
          ...(id === this.tab && { 'aria-current': 'page' }),
        },
      });
      if (id === 'matches' || id === 'incidents' || id === 'approvals') {
        const badge = el('span', { className: 'admin-rail-badge' });
        badge.hidden = true;
        this.railBadgeNodes.set(id, badge);
        tab.append(badge);
      }
      tab.addEventListener('click', (event) => {
        if (event?.ctrlKey || event?.metaKey || event?.shiftKey || event?.altKey) return;
        event?.preventDefault?.();
        this.mobileNavOpen = false;
        this.switchTab(id);
      });
      groups.get(section)!.append(tab);
      navItems.push({
        id,
        section,
        haystack: `${label} ${section} ${desc} ${id}`.toLowerCase(),
        link: tab,
      });
    }

    const applyNavFilter = () => {
      const q = railSearch.value.trim().toLowerCase();
      this.navFilter = railSearch.value;
      const visibleBySection = new Map<string, number>();
      let totalVisible = 0;
      for (const item of navItems) {
        const match = !q || item.haystack.includes(q);
        item.link.hidden = !match;
        if (match) {
          totalVisible++;
          visibleBySection.set(
            item.section,
            (visibleBySection.get(item.section) ?? 0) + 1,
          );
        }
      }
      for (const [section, group] of groups.entries()) {
        const count = visibleBySection.get(section) ?? 0;
        group.hidden = Boolean(q) && count === 0;
        group.open = q ? count > 0 : this.expandedSections.has(section);
      }
      noMatchHint.hidden = !q || totalVisible > 0;
    };

    railSearch.addEventListener('input', applyNavFilter);
    railSearch.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        railSearch.value = '';
        applyNavFilter();
      } else if (event.key === 'Enter') {
        const firstVisible = navItems.find((item) => !item.link.hidden);
        if (firstVisible) {
          event.preventDefault();
          this.navFilter = '';
          this.mobileNavOpen = false;
          this.switchTab(firstVisible.id);
        }
      }
    });
    if (this.navFilter) applyNavFilter();

    const content = el('div', { className: 'admin-page' });
    container.append(el('div', { className: 'admin-workspace' }, menu, tabs, content));
    if (this.metricsView) {
      content.append(this.metricsView.root);
      this.root.append(container);
      this.updateLiveStatusIndicators();
      return;
    }

    // Authenticated dashboard: mount persistent liveSlot so 10s polls never wipe the page
    this.renderLiveSlot();
    content.append(this.liveSlot);
    if (this.storageStats) {
      content.append(buildStorageBar(this.storageStats));
    }
    if (this.analytics) {
      content.append(buildAnalyticsStrip(this.analytics));
    }
    content.append(this.archive.buildMatchesSection(this.detail.matchId));
    if (this.detail.matchId) {
      content.append(this.detail.buildMatchDetailSection());
    }

    this.root.append(container);
  }
}
