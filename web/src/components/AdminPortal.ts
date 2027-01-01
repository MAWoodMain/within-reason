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

export { formatBytes, formatMatchOutcome } from '../features/admin/format.js';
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

export class AdminPortal {
  private readonly expandedSections = new Set<string>();
  private readonly root: HTMLElement;
  private readonly options: AdminPortalOptions;

  private destroyed = false;
  private configured = true;
  private authenticated = false;
  private authLoading = true;
  private authError = '';

  private storageStats: MatchArchiveStorageStats | null = null;
  private analytics: AdminAnalyticsSummary | null = null;

  private readonly live = new LiveLobbies(
    () => this.render(),
    () => !this.destroyed && this.authenticated && !this.metricsView,
    () => this.expireSession(),
  );
  private readonly detail = new MatchDetail(
    () => this.render(),
    meta => this.archive.updateMeta(meta),
  );
  private readonly archive = new ArchiveList(
    () => { this.record('matches', this.detail.matchId ?? ''); return this.refreshDashboard(); },
    id => this.openMatch(id),
    meta => this.togglePin(meta),
    id => this.handleDeleteMatch(id),
  );

  private versionPanel?: HTMLElement;
  private accountsEnabled = false;
  private metricsView?: AdminMetrics | AccountAdmin | PrivacyAdmin | ReplayAnalysis | BackupPanel | MapCachePanel | InfrastructurePanel | ResiliencePanel | Agents | Diagnostics | AutomationPanel | NotificationPanel | FeedbackPanel | DirectorPanel;
  private tab = 'matches';

  private record(tab: string, item = '', replace = false) {
    const url = adminPath(tab, item, tab === 'matches' ? this.archive.search() : replace && ['logs','incidents','feedback'].includes(tab) ? (window.location.search?.slice(1) ?? '') : '');
    const loc = window.location;
    if (!loc || loc.pathname + loc.search + loc.hash === url) return;
    if (replace) window.history.replaceState(null, '', url);
    else window.history.pushState(null, '', url);
  }

  private async openMatch(id: string) {
    if (this.tab !== 'matches') this.switchTab('matches', undefined, false);
    this.record('matches', id);
    await this.detail.selectMatch(id);
    this.root.querySelector('.admin-detail-panel')?.scrollIntoView?.({ block: 'start' });
  }

  async followLocation() {
    if (this.destroyed || !this.authenticated) return;
    const { tab, item, query } = adminLocation(window.location);
    const allowed = this.accountsEnabled || !['accounts', 'privacy', 'agents', 'permissions', 'audit'].includes(tab) ? tab : 'matches';
    if (allowed === 'matches') this.archive.restore(query);
    this.record(allowed, item, true);
    this.switchTab(allowed, item, false);
    if (allowed === 'matches') {
      await Promise.all([this.refreshDashboard(), item && this.detail.selectMatch(item)]);
    }
  }

  private switchTab(tab: string, player?: string, push = true): void {
    if (push) this.record(tab, player);
    this.detail.reset();
    this.archive.pendingDeleteMatchId = null;
    this.tab = tab;
    if (this.metricsView instanceof BackupPanel || this.metricsView instanceof MapCachePanel || this.metricsView instanceof ReplayAnalysis || this.metricsView instanceof InfrastructurePanel || this.metricsView instanceof ResiliencePanel || this.metricsView instanceof Diagnostics || this.metricsView instanceof AutomationPanel || this.metricsView instanceof NotificationPanel || this.metricsView instanceof FeedbackPanel || this.metricsView instanceof DirectorPanel) this.metricsView.destroy();
    this.metricsView = undefined;
    if (tab === 'infrastructure' || tab === 'ports' || tab === 'releases') {
      this.live.clearLiveRoomsTimer();
      this.metricsView = new InfrastructurePanel(() => this.expireSession(), tab);
    } else if (tab==='recovery') {
      this.live.clearLiveRoomsTimer();
      this.metricsView=new BackupPanel();
    } else if (tab==='map-cache') {
      this.live.clearLiveRoomsTimer();
      this.metricsView=new MapCachePanel(() => this.expireSession());
    } else if (tab==='director') {
      this.live.clearLiveRoomsTimer();
      this.metricsView=new DirectorPanel();
    } else if (tab==='feedback'||tab==='regressions') {
      this.live.clearLiveRoomsTimer();
      this.metricsView=new FeedbackPanel(tab,player);
    } else if (notificationPages.includes(tab)) {
      this.live.clearLiveRoomsTimer();
      this.metricsView = new NotificationPanel(tab);
    } else if (automationPages.includes(tab)) {
      this.live.clearLiveRoomsTimer();
      this.metricsView = new AutomationPanel(tab);
    } else if (['diagnostics','logs','incidents'].includes(tab)) {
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
  }

  private dashboardRequestSeq = 0;
  private session = 0;

  constructor(root: HTMLElement, options: AdminPortalOptions = {}) {
    this.root = root;
    this.options = options;
  }

  destroy(): void {
    this.destroyed = true;
    this.resetDashboard();
    clearChildren(this.root);
  }

  async init(): Promise<void> {
    this.authLoading = true;
    this.authError = '';
    this.render();

    try {
      const independent = ['feedback','regressions',...notificationPages,...automationPages,'diagnostics','logs','incidents'].includes(adminLocation(window.location).tab);
      const status = independent && await fetch('/api/v1/monitor/session', { cache:'no-store' })
        .then(async res => res.ok && (await res.json()).authenticated === true).catch(() => false)
        ? { configured:true, authenticated:true, accountsEnabled:true } : await fetchAdminAuthStatus();
      if (this.destroyed) return;
      this.accountsEnabled = !!status.accountsEnabled;
      this.configured = status.configured;
      this.authenticated = status.authenticated;
      this.authLoading = false;
      this.render();
      if (this.configured && this.authenticated) {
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
    this.live.reset();
    this.detail.reset();
    this.archive.reset();
    if (this.metricsView instanceof BackupPanel || this.metricsView instanceof MapCachePanel || this.metricsView instanceof ReplayAnalysis || this.metricsView instanceof InfrastructurePanel || this.metricsView instanceof ResiliencePanel || this.metricsView instanceof Diagnostics || this.metricsView instanceof AutomationPanel || this.metricsView instanceof NotificationPanel || this.metricsView instanceof FeedbackPanel || this.metricsView instanceof DirectorPanel) this.metricsView.destroy();
    this.metricsView = undefined;
    this.tab = 'matches';
    this.storageStats = null;
    this.analytics = null;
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
          className: 'panel-title',
          text: heading,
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

    const tabs = el('nav', { className: 'admin-rail', attrs: { 'aria-label': 'Admin views' } });
    const menu = el('button', { className:'admin-menu btn btn-secondary', text:'Browse admin pages ▾',
      attrs:{ type:'button', 'aria-expanded':'false', 'aria-controls':'admin-sections' } });
    tabs.id = 'admin-sections';
    menu.onclick = () => menu.setAttribute('aria-expanded', String(menu.getAttribute('aria-expanded') !== 'true'));
    const groups = new Map<string, HTMLDetailsElement>();
    for (const [id, label, section] of pages) {
      if (!this.accountsEnabled && section === 'Access') continue;
      if (!groups.has(section)) {
        const group = el('details', {}, el('summary', { text: section }));
        group.open = this.expandedSections.has(section);
        group.addEventListener('toggle', () => {
          if (group.open) this.expandedSections.add(section);
          else this.expandedSections.delete(section);
        });
        groups.set(section, group);
        tabs.append(group);
      }
      const tab = el('a', { className: 'admin-tab-' + id, text: label,
        attrs: { href: adminPath(id), ...(id === this.tab && { 'aria-current': 'page' }) } });
      tab.addEventListener('click', event => {
        if (event?.ctrlKey || event?.metaKey || event?.shiftKey || event?.altKey) return;
        event?.preventDefault?.();
        this.switchTab(id);
      });
      groups.get(section)!.append(tab);
    }
    const content = el('div', { className: 'admin-page' });
    container.append(el('div', { className: 'admin-workspace' }, menu, tabs, content));
    if (this.metricsView) {
      content.append(this.metricsView.root);
      this.root.append(container);
      return;
    }

    // Authenticated dashboard
    if (this.live.hasContent) {
      content.append(this.live.buildLiveLobbiesSection());
    }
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
