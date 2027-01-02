import { Agents } from './features/admin/Agents.js';
import { openModal } from './modal.js';
import { ClientCompatibility, launcherUpdateMessage } from './clientCompatibility.js';
import { RoomCatalogs } from './features/lobby/roomCatalogs.js';
import { rosterActions } from './features/lobby/roster/rosterActions.js';
import { clearLegacyAuthoritySession, loadSavedRoomToken, removeSavedRoomToken, saveRoomToken } from './features/lobby/roomTokens.js';
import { GuideWindow } from './guideWindow.js';
import { renderHistory } from './components/MatchHistory.js';
import { publicPrivacy, watchPrivacy } from './components/Privacy.js';
import { hasDesktopDownloads, isDesktopClient, shouldShowLightweightLauncher } from './desktop.js';
import './accounts.css';
import { renderSignIn, accountControls } from './components/Accounts.js';
import './admin-interview.css';

import { campaignForMode, missingLauncherFeatures, type ClientWsMessage, type RoomMode, type RoomState } from '@within-reason/shared';
import {
  ApiError,
  type AuthStatusResponse,
  closeRoom,
  fetchAuthStatus,
  fetchCapacity,
  fetchRoomState,
  leaveRoom,
  RoomSocketClient,
  type WsConnectionState,
} from './api.js';
import { AdminPortal, isAdminRoute } from './components/AdminPortal.js';
import type { AuthSession } from './components/CreateRoom.js';
import {
  buildLauncherHelpModalBody,
  detectLauncherPlatform,
  type LauncherHelpNotice,
  type LauncherInstallState,
  loadLauncherState,
  saveLauncherState,
} from './components/LauncherDownloadBox.js';
import { clearStoredActiveLaunch, LaunchPanel } from './components/LaunchPanel.js';
import { LobbyChat } from './components/LobbyChat.js';
import { MapAndBoxesPanel } from './components/MapAndBoxesPanel.js';
import { ModOptionsPanel } from './components/ModOptionsPanel.js';
import { PostGameInterview } from './components/PostGameInterview.js';
import { ReplayPreview } from './components/ReplayPreview.js';
import { RoomBrowserView } from './components/RoomBrowser.js';
import { RosterBoard } from './components/RosterBoard.js';
import { TimelinePicker } from './components/TimelinePicker.js';

export { isAdminRoute };

export function buildLobbyUrlFromAdmin(pathname: string, hash: string): string {
  const normPath = pathname.trim();
  const normHash = hash.trim();
  const hadAdminPath =
    normPath === '/admin' || normPath.startsWith('/admin/');
  const hadAdminHash =
    normHash === '#admin' || normHash.startsWith('#admin/');
  const nextPath = hadAdminPath ? '/' : normPath || '/';
  const nextHash = hadAdminHash ? '' : normHash;
  return `${nextPath}${nextHash}`;
}
import {
  clearLegacyPasscodeCookie,
  getSavedPlayerName,
  savePlayerName,
} from './cookies.js';
import {
  isArmsRaceRoom,
  isGlasswakeRoom,
  isLastTollRoom,
  isRtdRoom,
  isMobaRoom,
  isSiegeRoom,
  isScavRoom,
  isTdRoom,
} from './customLobbyLogic.js';
import { clearChildren, el } from './dom.js';
import {
  buildInviteUrl,
  extractInviteRoomId,
  isMatchStatusActive,
} from './rosterLogic.js';

function buildBarInsignia(): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 28 28');
  svg.setAttribute('width', '22');
  svg.setAttribute('height', '22');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');

  const hex = document.createElementNS(ns, 'polygon');
  hex.setAttribute('points', '14,2 25,8.5 25,19.5 14,26 3,19.5 3,8.5');
  hex.setAttribute('fill', 'none');
  hex.setAttribute('stroke', 'currentColor');
  hex.setAttribute('stroke-width', '2.1');
  hex.setAttribute('stroke-linejoin', 'miter');

  const chevronTop = document.createElementNS(ns, 'polyline');
  chevronTop.setAttribute('points', '8.5,15.5 14,8.5 19.5,15.5');
  chevronTop.setAttribute('fill', 'none');
  chevronTop.setAttribute('stroke', 'currentColor');
  chevronTop.setAttribute('stroke-width', '2.4');
  chevronTop.setAttribute('stroke-linecap', 'square');
  chevronTop.setAttribute('stroke-linejoin', 'miter');

  const chevronBase = document.createElementNS(ns, 'polyline');
  chevronBase.setAttribute('points', '10,20 14,15 18,20');
  chevronBase.setAttribute('fill', 'none');
  chevronBase.setAttribute('stroke', 'currentColor');
  chevronBase.setAttribute('stroke-width', '2');
  chevronBase.setAttribute('stroke-linecap', 'square');
  chevronBase.setAttribute('stroke-linejoin', 'miter');

  svg.append(hex, chevronTop, chevronBase);
  return svg;
}

export class LobbyApp {
  private readonly root: HTMLElement;
  private session: AuthSession | null = null;
  private roomState: RoomState | null = null;
  private liveIsHost = false;
  private liveIsEditor = false;
  private stopPrivacy?: () => void;
  private privacyHeader = el('span', { className: 'privacy-header' });
  private account: AuthStatusResponse['account'];
  private hostAuthenticated = false;
  private workspaceMode: RoomMode | null = null;
  private socket: RoomSocketClient | null = null;
  private clickedButton?: HTMLButtonElement;
  private readonly savingButtons = new Map<ClientWsMessage, HTMLButtonElement>();
  private pendingActions: readonly ClientWsMessage[] = [];
  private wsState: WsConnectionState = 'closed';
  private toastMessage = '';
  private toastTone: 'error' | 'warning' = 'error';

  private brandAccentEl!: HTMLElement;
  private primaryNavEl!: HTMLElement;
  private navLobbiesLink!: HTMLAnchorElement;
  private navGuideLink!: HTMLAnchorElement;
  private navStrategiesLink!: HTMLAnchorElement;
  private navHistoryLink!: HTMLAnchorElement;
  private navAdminLink!: HTMLAnchorElement;
  private headerRoomContextEl!: HTMLDivElement;
  private headerModeEl!: HTMLElement;
  private headerRoleBadgeEl!: HTMLElement;
  private headerStatusEl!: HTMLElement;
  private headerRoomEl!: HTMLElement;
  private headerCopyLinkBtn!: HTMLButtonElement;
  private headerAccountSlot!: HTMLDivElement;
  private headerAccountKey = '';
  private headerRoomExitEl!: HTMLDivElement;
  private showLightweightLauncher = false;
  private headerLauncherGroup!: HTMLDivElement;
  private headerLauncherDlBtn!: HTMLButtonElement;
  private headerCloseLobbyBtn!: HTMLButtonElement;
  private headerLeaveBtn!: HTMLButtonElement;
  private confirmingCloseLobby = false;
  private closeLobbyConfirmTimer: number | null = null;
  private copyLinkTimer: number | null = null;
  private copyAnnounceToggle = false;
  private mainEl!: HTMLElement;
  private alertContainer!: HTMLElement;
  private liveAnnouncer!: HTMLElement;

  private readonly guideWindow = new GuideWindow();
  private closeGuide?: () => void;
  private hasCompletedInitialRoute = false;
  private lastRouteKey = '';
  private roomBrowser: RoomBrowserView | null = null;
  private timelinePicker: TimelinePicker | null = null;
  private replayPreview: ReplayPreview | null = null;
  private mapAndBoxesPanel: MapAndBoxesPanel | null = null;
  private modOptionsPanel: ModOptionsPanel | null = null;
  private rosterBoard: RosterBoard | null = null;
  private launchPanel: LaunchPanel | null = null;
  private lobbyChat: LobbyChat | null = null;
  private postGameInterview: PostGameInterview | null = null;
  private adminPortal: AdminPortal | null = null;
  private routeListenersBound = false;
  private routeSeq = 0;
  private destroyed = false;
  private closingRoomId: string | null = null;
  private leavingRoom = false;
  private readonly boundRouteChangeHandler = (): void => {
    void this.handleRouteChange();
  };
  private chatFloatingEl: HTMLElement | null = null;
  private downloadsUnlocked = false;
  private launcherState: LauncherInstallState = loadLauncherState();
  private launchWatchdogTimer: number | null = null;
  private launchWatchdogCleanup: (() => void) | null = null;
  private disposeLauncherModal?: () => void;
  private catalogs?: RoomCatalogs;
  private readonly compatibility = new ClientCompatibility();

  constructor(root: HTMLElement) {
    this.root = root;
    clearLegacyAuthoritySession();
    clearLegacyPasscodeCookie();
    this.buildShell();
  }

  async init(): Promise<void> {
    if (!this.routeListenersBound) {
      this.routeListenersBound = true;
      window.addEventListener('hashchange', this.boundRouteChangeHandler);
      window.addEventListener('popstate', this.boundRouteChangeHandler);
    }

    await this.handleRouteChange();
  }

  destroy(): void {
    this.stopPrivacy?.();
    this.destroyed = true;
    if (this.routeListenersBound) {
      window.removeEventListener('hashchange', this.boundRouteChangeHandler);
      window.removeEventListener('popstate', this.boundRouteChangeHandler);
      this.routeListenersBound = false;
    }
    this.teardownSocket();
    this.teardownPanels();
    this.closeLauncherHelpModal();
    if (this.copyLinkTimer !== null) {
      window.clearTimeout(this.copyLinkTimer);
      this.copyLinkTimer = null;
    }
  }

  private setDocumentTitle(pageTitle: string): void {
    document.title = `${pageTitle} · Within Reason`;
  }

  private focusMainOnRouteTransition(routeKey: string): void {
    const changed = this.hasCompletedInitialRoute && this.lastRouteKey !== routeKey;
    this.hasCompletedInitialRoute = true;
    this.lastRouteKey = routeKey;
    if (changed) {
      this.mainEl.focus({ preventScroll: true });
    }
  }

  private syncAccountHeader(): void {
    const user = this.account;
    const key = user ? `${user.id}:${user.name}:${user.admin ? '1' : '0'}:${user.can_host ? '1' : '0'}` : '';
    if (key === this.headerAccountKey) return;
    this.headerAccountKey = key;
    if (user) {
      this.headerAccountSlot.replaceChildren(accountControls(user));
    } else {
      clearChildren(this.headerAccountSlot);
    }
  }

  private syncPrimaryNav(
    activeRoute: 'lobbies' | 'guide' | 'strategies' | 'history' | 'admin' | 'room' | 'cli' | 'signed-out',
  ): void {
    const visible = activeRoute !== 'signed-out';
    this.primaryNavEl.hidden = !visible;
    this.navHistoryLink.hidden = !this.account;
    this.navAdminLink.hidden = !this.account?.admin;

    const pairs: Array<[HTMLAnchorElement, boolean]> = [
      [this.navLobbiesLink, activeRoute === 'lobbies'],
      [this.navGuideLink, activeRoute === 'guide'],
      [this.navStrategiesLink, activeRoute === 'strategies'],
      [this.navHistoryLink, activeRoute === 'history'],
      [this.navAdminLink, activeRoute === 'admin'],
    ];
    for (const [link, current] of pairs) {
      if (current) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
  }

  private navigateToPath(target: string): void {
    if (`${window.location.pathname}${window.location.hash}` !== target) {
      window.history.pushState(null, '', target);
    }
    void this.handleRouteChange();
  }

  private async handleRouteChange(): Promise<void> {
    if (this.destroyed) return;
    const seq = ++this.routeSeq;
    this.stopPrivacy?.();
    this.stopPrivacy = undefined;
    if (isAdminRoute(window.location.pathname, window.location.hash)) {
      if (this.adminPortal) void this.adminPortal.followLocation();
      else this.renderAdminView();
      const status = await fetchAuthStatus().catch(() => null);
      if (!this.destroyed && seq === this.routeSeq && status) {
        this.account = status.account;
        this.syncAccountHeader();
        this.syncPrimaryNav('admin');
        this.compatibility.update(status.missingDesktopFeatures);
        this.startPrivacy(status);
      }
      return;
    }

    if (this.adminPortal) {
      this.adminPortal.destroy();
      this.adminPortal = null;
    }

    await this.initLobbyRoute(seq);
  }

  private isStaleLobbyRoute(seq: number): boolean {
    return (
      this.destroyed ||
      seq !== this.routeSeq ||
      isAdminRoute(window.location.pathname, window.location.hash)
    );
  }

  private startPrivacy(status: AuthStatusResponse) {
    const user = status.account;
    if (status.privacy && user) {
      this.stopPrivacy = watchPrivacy(status.privacy, () => accountControls(user, true),
        () => !!this.roomState && isMatchStatusActive(this.roomState.matchStatus), this.privacyHeader);
    }
  }

  private async initLobbyRoute(seq: number): Promise<void> {
    const inviteRoomId = extractInviteRoomId(window.location.pathname);

    const authStatus = await fetchAuthStatus().catch(() => null);
    if (this.isStaleLobbyRoute(seq)) return;
    if (isDesktopClient()) this.compatibility.update(authStatus?.missingDesktopFeatures);
    this.showLightweightLauncher = shouldShowLightweightLauncher(authStatus?.showLightweightLauncher);
    this.updateHeaderLauncherButton();
    this.headerLauncherGroup.hidden = !this.showLightweightLauncher;
    this.account = authStatus?.account;
    this.syncAccountHeader();
    if (!authStatus || (authStatus.accountsEnabled && !this.account)) {
      this.teardownSocket();
      this.teardownPanels();
      this.session = null;
      this.roomState = null;
      this.hostAuthenticated = this.downloadsUnlocked = false;
      this.syncPrimaryNav('signed-out');
      this.headerRoomContextEl.hidden = true;
      this.headerRoomExitEl.hidden = true;
      this.headerModeEl.hidden = this.headerCopyLinkBtn.hidden = true;
      this.headerRoleBadgeEl.hidden = true;
      this.headerStatusEl.hidden = true;
      this.headerLeaveBtn.hidden = this.headerCloseLobbyBtn.hidden = true;
      if (!authStatus) {
        this.setDocumentTitle('Connection Error');
        const retry = el('button', {
          className: 'btn btn-primary',
          text: 'Retry sign-in check',
          attrs: { type: 'button' },
        });
        retry.onclick = () => void this.handleRouteChange();
        this.mainEl.replaceChildren(
          el('div', { className: 'account-page' },
            el('section', { className: 'panel account-panel' },
              el('span', { className: 'account-eyebrow', text: 'Connection error' }),
              el('h1', { text: 'Unable to check sign-in status' }),
              el('div', {
                className: 'alert-banner is-error',
                text: 'Could not reach the Within Reason server. Check your connection and try again.',
                attrs: { role: 'alert' },
              }),
              retry,
            ),
          ),
        );
        this.focusMainOnRouteTransition('auth-error');
      } else {
        this.setDocumentTitle('Sign In');
        this.focusMainOnRouteTransition('sign-in');
        renderSignIn(this.mainEl, !!inviteRoomId, authStatus.privacy);
      }
      return;
    }

    this.hostAuthenticated = authStatus.role === 'host';
    this.downloadsUnlocked = Boolean(authStatus.downloadsUnlocked);

    // Returning visit to / ALWAYS lands in RoomBrowserView (never auto-redirects to a prior room)
    if (!inviteRoomId) {
      if (this.account && window.location.pathname === '/cli') {
        this.prepareBrowser(null);
        this.syncPrimaryNav('cli');
        this.setDocumentTitle('CLI Access');
        this.mainEl.append(new Agents('cli', this.account).root);
        this.focusMainOnRouteTransition('cli');
      } else if (/^#guide(?:\/|$)/.test(window.location.hash)) {
        this.prepareBrowser(null);
        this.syncPrimaryNav('guide');
        this.setDocumentTitle('Field Guide');
        const host = el('section', { className: 'atlas', text: 'Loading field guide…' });
        this.mainEl.append(host);
        this.focusMainOnRouteTransition('guide');
        try {
          const { openGuide } = await import('./atlas/guide.js');
          if (this.isStaleLobbyRoute(seq)) return;
          this.closeGuide = openGuide(host, window.location.hash.slice('#guide/'.length));
        } catch {
          host.replaceChildren('Field guide unavailable. ', el('a', { text: 'Back to lobbies', attrs: { href: '/' } }));
        }
      } else if (/^#strategies(?:[?]|$)/.test(window.location.hash)) {
        this.prepareBrowser(null);
        this.syncPrimaryNav('strategies');
        this.setDocumentTitle('Strategy Library');
        const host = el('section', { className: 'strategy-library', text: 'Loading strategy library…' });
        this.mainEl.append(host);
        this.focusMainOnRouteTransition('strategies');
        try {
          const { renderStrategyLibrary } = await import('./components/StrategyLibrary.js');
          if (this.isStaleLobbyRoute(seq)) return;
          void renderStrategyLibrary(host, window.location.hash);
        } catch {
          host.replaceChildren('Strategy library unavailable. ', el('a', { text: 'Back to lobbies', attrs: { href: '/' } }));
        }
      } else if (this.account && /^#history(?:[/?]|$)/.test(window.location.hash)) {
        this.prepareBrowser(null);
        this.syncPrimaryNav('history');
        this.setDocumentTitle('Match History');
        const host = el('section', { className: 'history' });
        this.mainEl.append(host);
        this.focusMainOnRouteTransition('history');
        void renderHistory(host, window.location.hash);
      } else {
        this.renderRoomBrowserView(null);
      }
      this.startPrivacy(authStatus);
      return;
    }

    // Visiting /room/<id>: restore existing browser session membership or stored room token first
    const membership = authStatus.roomMemberships?.[inviteRoomId];
    const storedToken = loadSavedRoomToken(inviteRoomId);
    if (membership || storedToken) {
      let restoredState: RoomState | null = null;
      try {
        const res = await fetchRoomState(inviteRoomId, storedToken?.token);
        restoredState = res.state;
      } catch {
        if (this.isStaleLobbyRoute(seq)) return;
        removeSavedRoomToken(inviteRoomId);
      }
      if (this.isStaleLobbyRoute(seq)) return;
      if (restoredState) {
        const memberId = membership?.memberId ?? storedToken?.memberId ?? '';
        const matchedMember = restoredState.members.find(
          (m) => m.memberId === memberId,
        );
        const displayName =
          matchedMember?.displayName ??
          membership?.displayName ??
          storedToken?.displayName ??
          (getSavedPlayerName() || 'Player');
        if (!getSavedPlayerName() && displayName && displayName !== 'Player') {
          savePlayerName(displayName);
        }
        this.enterRoom(
          {
            roomId: inviteRoomId,
            memberId,
            token: storedToken?.token,
            displayName,
          },
          restoredState,
        );
        this.startPrivacy(authStatus);
        return;
      }
    }

    // Deep link to /room/<id> without existing membership:
    // RoomBrowserView collects missing player name first, then enters open room or prompts passcode
    this.renderRoomBrowserView(inviteRoomId);
    this.startPrivacy(authStatus);
  }

  private buildShell(): void {
    clearChildren(this.root);

    this.brandAccentEl = el('span', {
      className: 'brand-title-accent',
      text: 'REASON',
    });
    this.headerModeEl = el('span', {
      className: 'header-mode-pill',
      text: '',
    });
    this.headerModeEl.hidden = true;

    this.headerRoomEl = el('span', {
      className: 'header-room-pill',
      text: '',
    });

    this.headerRoleBadgeEl = el('span', {
      className: 'role-tag header-role-badge',
      text: '',
    });
    this.headerRoleBadgeEl.hidden = true;

    this.headerStatusEl = el('span', {
      className: 'header-ws-pill tone-idle',
      text: 'Lobby Ready',
      attrs: { role: 'status', 'aria-live': 'polite' },
    });
    this.headerStatusEl.hidden = true;

    this.headerCopyLinkBtn = el('button', {
      className: 'btn btn-secondary btn-xs header-copy-link-btn',
      text: 'Copy Link',
      attrs: {
        type: 'button',
        'aria-label': 'Copy room invite link',
      },
    });
    this.headerCopyLinkBtn.hidden = true;
    this.headerCopyLinkBtn.addEventListener('click', () => {
      void this.copyRoomInviteLink();
    });

    const headerRoomGroup = el('div', { className: 'header-room-group' },
      this.headerRoomEl,
      this.headerRoleBadgeEl,
    );

    this.headerRoomContextEl = el('div', { className: 'header-room-context' },
      this.headerModeEl,
      headerRoomGroup,
      this.headerStatusEl,
      this.headerCopyLinkBtn,
    );
    this.headerRoomContextEl.hidden = true;

    const platform = detectLauncherPlatform();
    this.headerLauncherDlBtn = el('button', {
      className: 'btn btn-secondary btn-xs header-launcher-dl-btn',
      text: '⬇ Launcher',
      attrs: {
        type: 'button',
        title: `Download Within Reason Launcher (${platform.fileName})`,
        'aria-label': `Download Within Reason Launcher (${platform.fileName})`,
      },
    });
    this.headerLauncherDlBtn.addEventListener('click', () => {
      void this.handleHeaderLauncherDownload();
    });
    this.updateHeaderLauncherButton();

    const headerLauncherHelpBtn = el('button', {
      className: 'btn btn-secondary btn-xs header-launcher-help-btn',
      text: '?',
      attrs: {
        type: 'button',
        'aria-label': 'Launcher download instructions and help',
        title: 'Launcher instructions & setup guide',
      },
    });
    headerLauncherHelpBtn.addEventListener('click', () => {
      void this.handleHeaderLauncherHelp();
    });

    this.headerLauncherGroup = el(
      'div',
      { className: 'header-launcher-group' },
      this.headerLauncherDlBtn,
      headerLauncherHelpBtn,
    );

    this.headerLauncherGroup.hidden = true;
    this.headerCloseLobbyBtn = el('button', {
      className: 'btn btn-danger btn-xs header-close-lobby-btn',
      text: 'Close lobby',
      attrs: {
        type: 'button',
        'aria-label': 'Close lobby',
        title: 'Close lobby for all players',
      },
    });
    this.headerCloseLobbyBtn.hidden = true;
    this.headerCloseLobbyBtn.addEventListener('click', () => {
      void this.handleCloseLobby();
    });

    this.headerLeaveBtn = el('button', {
      className: 'btn btn-xs header-leave-btn',
      text: 'Leave',
      attrs: {
        type: 'button',
        'aria-label': 'Leave room',
        title: 'Leave room',
      },
    });
    this.headerLeaveBtn.hidden = true;
    this.headerLeaveBtn.addEventListener('click', () => {
      void this.handleLeaveRoom();
    });

    this.headerRoomExitEl = el('div', { className: 'header-room-exit' },
      this.headerLeaveBtn,
      this.headerCloseLobbyBtn,
    );
    this.headerRoomExitEl.hidden = true;

    this.headerAccountSlot = el('div', { className: 'header-account-slot' });

    const emblem = el('span', {
      className: 'brand-emblem',
      attrs: { 'aria-hidden': 'true' },
    });
    emblem.append(buildBarInsignia());

    const bindClientNav = (link: HTMLAnchorElement, target: string) => {
      link.addEventListener('click', (event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button === 1) return;
        event.preventDefault();
        this.navigateToPath(target);
      });
    };

    const brandBlock = el(
      'a',
      {
        className: 'brand-block',
        attrs: { href: '/', title: 'Back to Active Lobbies' },
      },
      emblem,
      el('span', { className: 'brand-title' }, 'WITHIN ', this.brandAccentEl),
    );
    bindClientNav(brandBlock, '/');

    this.navLobbiesLink = el('a', {
      className: 'primary-nav-link',
      text: 'Lobbies',
      attrs: { href: '/' },
    });
    bindClientNav(this.navLobbiesLink, '/');

    this.navGuideLink = el('a', {
      className: 'primary-nav-link',
      text: 'Field Guide ↗',
      attrs: {
        href: '/#guide',
        target: '_blank',
        rel: 'noopener',
        title: 'Open the Field Guide in a separate window',
      },
    });
    this.navGuideLink.addEventListener('click', this.guideWindow.open);

    this.navStrategiesLink = el('a', {
      className: 'primary-nav-link',
      text: 'Strategy Library',
      attrs: { href: '/#strategies' },
    });
    bindClientNav(this.navStrategiesLink, '/#strategies');

    this.navHistoryLink = el('a', {
      className: 'primary-nav-link',
      text: 'Match History',
      attrs: { href: '/#history' },
    });
    this.navHistoryLink.hidden = true;
    bindClientNav(this.navHistoryLink, '/#history');

    this.navAdminLink = el('a', {
      className: 'primary-nav-link',
      text: 'Admin',
      attrs: { href: '/#admin' },
    });
    this.navAdminLink.hidden = true;
    bindClientNav(this.navAdminLink, '/#admin');

    this.primaryNavEl = el(
      'nav',
      { className: 'primary-nav', attrs: { 'aria-label': 'Primary' } },
      this.navLobbiesLink,
      this.navGuideLink,
      this.navStrategiesLink,
      this.navHistoryLink,
      this.navAdminLink,
    );

    const header = el('header', { className: 'top-bar' },
      el('div', { className: 'top-bar-leading' },
        brandBlock,
        this.primaryNavEl,
      ),
      el('div', { className: 'header-pills' },
        this.headerRoomContextEl,
        this.privacyHeader,
        this.headerLauncherGroup,
        this.headerAccountSlot,
        this.headerRoomExitEl,
      ),
    );

    this.alertContainer = el('div', { className: 'toast-slot' });
    this.liveAnnouncer = el('div', {
      className: 'visually-hidden',
      attrs: { 'aria-live': 'polite' },
    });

    this.mainEl = el('main', {
      className: 'main-content',
      attrs: { id: 'main-content', tabindex: '-1' },
    });

    this.root.append(
      header,
      this.compatibility.element,
      this.alertContainer,
      this.liveAnnouncer,
      this.mainEl,
    );
  }

  private clearCloseLobbyConfirm(): void {
    this.confirmingCloseLobby = false;
    if (this.closeLobbyConfirmTimer !== null) {
      window.clearTimeout(this.closeLobbyConfirmTimer);
      this.closeLobbyConfirmTimer = null;
    }
    if (this.headerCloseLobbyBtn) {
      this.headerCloseLobbyBtn.textContent = 'Close lobby';
      this.headerCloseLobbyBtn.classList.remove('is-confirming');
    }
  }

  private teardownPanels(): void {
    this.catalogs?.destroy();
    this.catalogs = undefined;
    this.closingRoomId = null;
    this.leavingRoom = false;
    this.headerCloseLobbyBtn.disabled = false;
    this.headerLeaveBtn.disabled = false;
    this.toastMessage = '';
    this.renderToast();
    this.guideWindow.destroyPanel();
    this.closeGuide?.();
    this.closeGuide = undefined;
    this.clearLaunchWatchdog();
    this.clearCloseLobbyConfirm();
    this.roomBrowser?.destroy();
    this.roomBrowser = null;
    this.adminPortal?.destroy();
    this.adminPortal = null;
    this.postGameInterview?.destroy();
    this.postGameInterview = null;
    this.replayPreview?.destroy();
    this.replayPreview = null;
    this.timelinePicker = null;
    this.mapAndBoxesPanel?.destroy();
    this.mapAndBoxesPanel = null;
    this.modOptionsPanel?.destroy();
    this.modOptionsPanel = null;
    this.rosterBoard?.destroy();
    this.rosterBoard = null;
    this.launchPanel?.destroy();
    this.launchPanel = null;
    this.lobbyChat?.destroy();
    this.lobbyChat = null;
    this.chatFloatingEl?.remove();
    this.chatFloatingEl = null;
    this.workspaceMode = null;
  }

  private renderAdminView(): void {
    this.teardownSocket();
    this.teardownPanels();
    this.session = null;
    this.roomState = null;
    this.liveIsHost = false;
    this.liveIsEditor = false;
    this.brandAccentEl.textContent = 'REASON';
    this.syncPrimaryNav('admin');
    this.setDocumentTitle('Admin Portal');
    this.headerRoomContextEl.hidden = true;
    this.headerRoomExitEl.hidden = true;
    this.headerModeEl.hidden = true;
    this.headerRoleBadgeEl.hidden = true;
    this.headerStatusEl.hidden = true;
    this.headerCopyLinkBtn.hidden = true;
    this.headerCloseLobbyBtn.hidden = true;
    this.headerLeaveBtn.hidden = true;
    this.resetCopyLinkButton();

    clearChildren(this.mainEl);
    this.adminPortal = new AdminPortal(this.mainEl, {
      onNavigateBack: () => {
        this.navigateBackFromAdmin();
      },
    });
    this.focusMainOnRouteTransition('admin');
    void this.adminPortal.init();
  }

  private navigateBackFromAdmin(): void {
    const target = buildLobbyUrlFromAdmin(
      window.location.pathname,
      window.location.hash,
    );
    if (`${window.location.pathname}${window.location.hash}` !== target) {
      window.history.pushState(null, '', target);
    }
    void this.handleRouteChange();
  }

  private prepareBrowser(deepLinkRoomId: string | null) {
    this.teardownSocket();
    this.teardownPanels();
    this.session = null;
    this.roomState = null;
    this.liveIsHost = false;
    this.liveIsEditor = false;
    this.brandAccentEl.textContent = 'REASON';
    this.headerRoomContextEl.hidden = true;
    this.headerRoomExitEl.hidden = true;
    this.headerModeEl.hidden = true;
    this.headerRoleBadgeEl.hidden = true;
    this.headerStatusEl.hidden = true;
    this.headerRoomEl.textContent = deepLinkRoomId
      ? `Joining: ${deepLinkRoomId}`
      : '';
    this.headerCopyLinkBtn.hidden = true;
    this.headerCloseLobbyBtn.hidden = true;
    this.headerLeaveBtn.hidden = true;
    this.resetCopyLinkButton();
    this.updateWsPill('closed');

    clearChildren(this.mainEl);
  }

  private renderRoomBrowserView(
    deepLinkRoomId: string | null,
    options?: {
      initialNotice?: string;
    },
  ): void {
    this.prepareBrowser(deepLinkRoomId);
    this.syncPrimaryNav('lobbies');
    this.setDocumentTitle('Active Lobbies');
    this.focusMainOnRouteTransition('lobbies');
    const browserHost = el('div', { className: 'room-browser-container' });
    this.mainEl.append(browserHost);

    const route = this.routeSeq;
    const browser = new RoomBrowserView(browserHost, {
      onOpenGuide: this.guideWindow.open,
      showLightweightLauncher: this.showLightweightLauncher,
      account: this.account,
      accountInHeader: Boolean(this.account),
      initialHostAuthenticated: this.hostAuthenticated,
      initialNotice: options?.initialNotice,
      initialDeepLinkRoomId: deepLinkRoomId,
      onHostAuthChange: (authenticated) => {
        this.hostAuthenticated = authenticated;
        if (authenticated) {
          this.downloadsUnlocked = true;
        }
      },
      onDeepLinkCancelled: () => {
        if (window.location.pathname !== '/') {
          window.history.replaceState(null, '', '/');
        }
      },
      onEnterRoom: (session, initialState) => {
        if (this.roomBrowser !== browser || this.isStaleLobbyRoute(route)) return;
        this.enterRoom(session, initialState);
      },
    });
    this.roomBrowser = browser;
  }

  private enterRoom(session: AuthSession, initialState: RoomState): void {
    this.teardownSocket();
    this.roomBrowser?.destroy();
    this.roomBrowser = null;

    const stored = !session.token ? loadSavedRoomToken(session.roomId) : null;
    const hydratedSession: AuthSession =
      !session.token && stored && stored.memberId === session.memberId
        ? { ...session, token: stored.token }
        : session;

    this.session = hydratedSession;
    this.roomState = initialState;
    this.downloadsUnlocked = true;
    saveRoomToken(hydratedSession);

    const targetPath = `/room/${encodeURIComponent(hydratedSession.roomId)}`;
    if (window.location.pathname !== targetPath) {
      window.history.replaceState(null, '', targetPath);
    }

    const roomTitle = initialState.title || `ROOM ${hydratedSession.roomId}`;
    this.syncPrimaryNav('room');
    this.setDocumentTitle(roomTitle);
    this.headerRoomContextEl.hidden = false;
    this.headerRoomExitEl.hidden = false;
    this.headerStatusEl.hidden = false;
    this.headerRoomEl.textContent = roomTitle;
    this.headerRoomEl.setAttribute('title', `Room ID: ${hydratedSession.roomId}`);
    this.headerCopyLinkBtn.hidden = false;
    this.headerLeaveBtn.hidden = false;
    this.resetCopyLinkButton();
    this.updateModeBranding(initialState.mode, initialState);
    this.buildLobbyWorkspace(initialState.mode);
    this.renderLobbyState();
    this.focusMainOnRouteTransition(`room:${hydratedSession.roomId}`);

    this.socket = new RoomSocketClient(hydratedSession.roomId, hydratedSession.token, {
      onPending: actions => {
        const previous = this.pendingActions;
        this.pendingActions = actions;
        this.updateWsPill(this.wsState);
        const current = new Set(actions);
        const changed = new Set(previous);
        for (const action of current) {
          if (!changed.delete(action)) {
            changed.add(action);
            if (this.clickedButton) {
              this.savingButtons.set(action, this.clickedButton);
              this.clickedButton.setAttribute('data-lobby-pending', '');
            }
          }
        }
        for (const [action, button] of this.savingButtons) {
          if (current.has(action)) continue;
          this.savingButtons.delete(action);
          if (![...this.savingButtons.values()].includes(button)) button.removeAttribute('data-lobby-pending');
        }
        const types = new Set([...changed].map(a => a.type));
        if (!this.roomState || !this.session) return;
        const { memberId, token } = this.session;
        if (types.has('set_ready')) this.renderRoster();
        if (types.has('set_ready') || types.has('start_match') || types.has('stop_match') || types.has('force_start')) {
          this.launchPanel?.render(this.roomState, memberId, token ?? '', this.liveIsHost);
        }
      },
      onAfkWarning: (remainingMs) => this.showAfkWarning(remainingMs),
      onState: (nextState, changed) => {
        // Readiness and connectivity do not invalidate settings editors or map previews.
        if (changed?.length === 1 && changed[0] === 'members' && this.roomState) {
          const me = nextState.members.find(member => member.memberId === hydratedSession.memberId);
          if (me && me.isHost === this.liveIsHost && me.isEditor === this.liveIsEditor) {
            this.roomState = nextState;
            this.renderRoster();
            this.launchPanel?.render(nextState, me.memberId, hydratedSession.token ?? '', me.isHost);
            return;
          }
        }
        const modeChanged = this.workspaceMode !== nextState.mode ||
          this.roomState?.customLobby?.gameMode !== nextState.customLobby?.gameMode;
        this.roomState = nextState;
        const nextRoomTitle = nextState.title || `ROOM ${hydratedSession.roomId}`;
        this.headerRoomEl.textContent = nextRoomTitle;
        this.setDocumentTitle(nextRoomTitle);
        this.updateModeBranding(nextState.mode, nextState);
        if (modeChanged) {
          this.buildLobbyWorkspace(nextState.mode);
        }
        this.renderLobbyState();
      },
      onChatMessage: (message) => {
        if (!this.roomState) return;
        const existing = this.roomState.chatMessages ?? [];
        if (!existing.some((m) => m.id === message.id)) {
          this.roomState = {
            ...this.roomState,
            chatMessages: [...existing, message],
          };
        }
        this.lobbyChat?.appendMessage(message);
      },
      onMatchStatus: (msg) => {
        if (this.roomState) {
          this.roomState = {
            ...this.roomState,
            matchStatus: msg.status,
            matchStatusDetail: msg.detail,
            ...(msg.currentFrame !== undefined
              ? { replayProgressFrame: msg.currentFrame }
              : {}),
            ...(msg.telemetry !== undefined
              ? { matchTelemetry: msg.telemetry }
              : {}),
          };
          this.renderLobbyState();
        }
      },
      onLauncherHandshake: (msg) => {
        this.clearLaunchWatchdog();
        this.launcherState = {
          status: 'verified',
          version: msg.launcherVersion,
          outdated: msg.outdated,
        };
        saveLauncherState(this.launcherState);
        this.updateHeaderLauncherButton();
        const warning = msg.outdated
          ? launcherUpdateMessage(this.showLightweightLauncher, msg.minRecommendedVersion, msg.blockedMap)
          : '';
        if (msg.blockedMap) {
          this.launchPanel?.showBlockedLaunch(warning);
        } else if (warning) {
          this.showToastWarning(warning);
        } else {
          this.launchPanel?.showBlockedLaunch('');
        }
      },
      onError: (code, message) => {
        if (['INVALID_MUTATOR', 'MATCH_ACTIVE', 'FORBIDDEN', 'WS_DISCONNECTED', 'RATE_LIMITED', 'ACTION_TIMEOUT', 'STORAGE_BUSY', 'INTERNAL_ERROR'].includes(code)) {
          this.modOptionsPanel?.rollbackPendingUnits();
        }
        if (code === 'SESSION_EXPIRED') {
          if (this.session) removeSavedRoomToken(this.session.roomId);
          window.location.reload();
          return;
        }
        if (code === 'ROOM_CLOSED' || code === 'KICKED') {
          const closedRoomId = this.session?.roomId;
          if (
            code === 'ROOM_CLOSED' &&
            closedRoomId &&
            this.closingRoomId === closedRoomId
          ) {
            return;
          }
          if (closedRoomId) {
            removeSavedRoomToken(closedRoomId);
            clearStoredActiveLaunch(closedRoomId);
          }
          if (window.location.pathname !== '/') {
            window.history.replaceState(null, '', '/');
          }
          this.renderRoomBrowserView(null, { initialNotice: message });
          return;
        }
        this.showToastError(message);
      },
      onConnectionChange: (connState) => {
        if (connState !== 'connected') this.modOptionsPanel?.cancelPendingEdits();
        if (connState === 'connected' && this.wsState === 'reconnecting') void this.compatibility.refresh();
        this.updateWsPill(connState);
      },
    });
    // Capture local edits too, including controls in dialogs mounted on body.
    for (const type of ['click', 'input', 'change']) {
      document.addEventListener(type, this.onLobbyInteraction, true);
    }
    this.socket.connect();
  }

  private updateModeBranding(mode: RoomMode, state?: RoomState | null): void {
    this.brandAccentEl.textContent = 'REASON';
    this.headerModeEl.hidden = false;
    if (isRtdRoom(state)) {
      const versus = state?.customLobby?.modOptions.rtd_style === 'versus';
      this.headerModeEl.textContent = versus ? 'REVERSE TD • VERSUS' : 'REVERSE TD • CO-OP';
      this.headerModeEl.className = 'header-mode-pill mode-rtd';
      return;
    }
    if (isLastTollRoom(state)) {
      this.headerModeEl.textContent = 'LAST TOLL • CAMPAIGN';
      this.headerModeEl.className = 'header-mode-pill mode-lasttoll';
      return;
    }
    if (isArmsRaceRoom(state)) {
      this.headerModeEl.textContent = 'ARMS RACE';
      this.headerModeEl.className = 'header-mode-pill mode-armsrace';
      return;
    }
    if (isGlasswakeRoom(state)) {
      this.headerModeEl.textContent = 'GLASSWAKE • CO-OP';
      this.headerModeEl.className = 'header-mode-pill mode-glasswake';
      return;
    }
    if (isScavRoom(state)) {
      this.headerModeEl.textContent = 'Scavenger Siege';
      this.headerModeEl.className = 'header-mode-pill mode-scav';
      return;
    }
    if (isMobaRoom(state)) {
      this.headerModeEl.textContent = 'MOBA • RIFTED';
      this.headerModeEl.className = 'header-mode-pill mode-moba';
      return;
    }
    if (isSiegeRoom(state)) {
      this.headerModeEl.textContent = 'HELL RAPTORS • CO-OP';
      this.headerModeEl.className = 'header-mode-pill mode-siege';
      return;
    }
    if (isTdRoom(state)) {
      this.headerModeEl.textContent = 'TOWER DEFENSE • CO-OP';
      this.headerModeEl.className = 'header-mode-pill mode-td';
      return;
    }
    this.headerModeEl.textContent =
      mode === 'custom' ? 'STANDARD' : 'REPLAY RESUME';
    this.headerModeEl.className = `header-mode-pill mode-${mode}`;
  }

  private buildLobbyWorkspace(mode: RoomMode): void {
    this.teardownPanels();
    this.workspaceMode = mode;
    clearChildren(this.mainEl);

    const workspace = el('div', { className: 'lobby-workspace' });
    const leftCol = el('div', { className: 'lobby-primary' });
    const sidebar = el('div', { className: 'lobby-sidebar' });

    const launchSlot = el('div', { className: 'slot-region' });
    sidebar.append(launchSlot);

    const interviewSlot = el('div', {
      className: 'slot-region post-game-interview-slot',
    });
    this.postGameInterview = new PostGameInterview(interviewSlot);

    const rosterSlot = el('div', { className: 'slot-region' });

    if (mode === 'custom') {
      const mapSlot = el('div', { className: 'slot-region' });
      const modOptSlot = el('div', { className: 'slot-region' });
      if (isLastTollRoom(this.roomState)) {
        leftCol.append(interviewSlot, mapSlot, modOptSlot, rosterSlot);
      } else {
        leftCol.append(interviewSlot, mapSlot, rosterSlot, modOptSlot);
      }

      this.mapAndBoxesPanel = new MapAndBoxesPanel(mapSlot, {
        onUpdateCustomConfig: (patch) => {
          this.socket?.send({
            type: 'update_custom_config',
            ...patch,
          });
        },
        onSetModOptions: (params) => {
          this.socket?.send({
            type: 'set_mod_options',
            ...params,
          });
        },
      });

      this.modOptionsPanel = new ModOptionsPanel(modOptSlot, {
        onSetModOptions: (params) => {
          this.socket?.send({
            type: 'set_mod_options',
            ...params,
          });
        },
        onUpdateCustomConfig: patch => {
          this.socket?.send({ type: 'update_custom_config', ...patch });
        },
        onApplyPreset: async request => {
          if (!this.socket) throw new Error('Please reconnect to the lobby before applying a preset.');
          await this.socket.applyPreset(request);
        },
      });
    } else {
      const timelineSlot = el('div', { className: 'slot-region' });
      const previewSlot = el('div', { className: 'slot-region' });
      leftCol.append(interviewSlot, timelineSlot, previewSlot, rosterSlot);

      const timeline = new TimelinePicker(timelineSlot, {
        onPreviewFrame: (frame) => {
          this.replayPreview?.setPreviewFrame(frame);
        },
        onCommitTimestamp: (targetFrame) => {
          this.socket?.send({ type: 'set_timestamp', targetFrame });
        },
        onReplayChanged: (nextState) => {
          if (this.timelinePicker !== timeline) return;
          this.roomState = nextState;
          this.renderLobbyState();
        },
      });
      this.timelinePicker = timeline;

      this.replayPreview = new ReplayPreview(previewSlot, {
        onScrubPreview: (frame) => {
          this.timelinePicker?.setPreviewFrame(frame);
        },
        onCommitTimestamp: (targetFrame) => {
          this.socket?.send({ type: 'set_timestamp', targetFrame });
        },
      });
    }

    this.rosterBoard = new RosterBoard(rosterSlot, rosterActions(message => this.socket?.send(message)));
    if (this.mapAndBoxesPanel && this.modOptionsPanel) {
      this.catalogs = new RoomCatalogs(this.mapAndBoxesPanel, this.modOptionsPanel, this.rosterBoard);
    }

    this.launchPanel = new LaunchPanel(launchSlot, {
      pending: () => this.pendingActions,
      showLightweightLauncher: this.showLightweightLauncher,
      onSetReady: (ready) => {
        this.socket?.send({ type: 'set_ready', ready });
      },
      onStartMatch: () => {
        this.socket?.send({ type: 'start_match' });
      },
      onForceStart: () => {
        this.socket?.send({ type: 'force_start' });
      },
      onStopMatch: () => {
        this.socket?.send({ type: 'stop_match' });
      },
      onLeaveRoom: () => {
        void this.handleLeaveRoom();
      },
      onKickMember: (memberId) => {
        this.socket?.send({ type: 'kick_member', memberId });
      },
      onGrantEditAccess: (targetMemberId) => {
        this.socket?.grantEditAccess(targetMemberId);
      },
      onRevokeEditAccess: (targetMemberId) => {
        this.socket?.revokeEditAccess(targetMemberId);
      },
      onCloseLobby: () => {
        void this.handleCloseLobby({ skipConfirm: true });
      },
      fetchCapacity: () => fetchCapacity(),
      onCollapsedChange: (collapsed) => {
        workspace.classList.toggle('is-sidebar-collapsed', collapsed);
      },
      onLaunchClicked: () => {
        this.startLaunchWatchdog();
      },
    });
    workspace.classList.toggle(
      'is-sidebar-collapsed',
      this.launchPanel.isCollapsed(),
    );

    this.chatFloatingEl = el('div', { className: 'chat-floating-root' });
    this.root.append(this.chatFloatingEl);
    this.lobbyChat = new LobbyChat(this.chatFloatingEl, {
      onSendChat: (text) => {
        this.socket?.send({ type: 'send_chat', text });
      },
    });

    workspace.append(leftCol, sidebar);
    this.mainEl.append(workspace);
  }

  private renderRoster(): void {
    if (!this.session || !this.roomState) return;
    const { memberId } = this.session;
    const ready = this.pendingActions.find(a => a.type === 'set_ready');
    const view = ready ? { ...this.roomState, members: this.roomState.members.map(member =>
      member.memberId === memberId ? { ...member, ready: ready.ready } : member) } : this.roomState;
    this.rosterBoard?.render(view, memberId, this.liveIsHost, this.liveIsEditor);
  }

  private renderLobbyState(): void {
    if (!this.session || !this.roomState) return;
    const { memberId } = this.session;
    const token = this.session.token ?? '';

    // Derive live authority from roomState.members on every state push (never cached)
    const me =
      this.roomState.members.find((m) => m.memberId === memberId) ?? null;
    const isHost = Boolean(me?.isHost);
    const isEditor = Boolean(me?.isEditor);
    const canEdit = isHost || isEditor;
    this.liveIsHost = isHost;
    this.liveIsEditor = isEditor;

    this.headerRoomContextEl.hidden = false;
    this.headerRoomExitEl.hidden = false;
    this.headerRoleBadgeEl.hidden = false;
    this.headerRoleBadgeEl.textContent = isHost ? 'Host' : isEditor ? 'Editor' : 'Player';
    this.headerRoleBadgeEl.className = isHost
      ? 'role-tag is-editor header-role-badge'
      : isEditor
        ? 'role-tag is-you header-role-badge'
        : 'role-tag header-role-badge';
    this.headerLeaveBtn.hidden = false;
    this.headerCloseLobbyBtn.hidden = !isHost;
    if (!isHost || !isMatchStatusActive(this.roomState.matchStatus)) {
      this.clearCloseLobbyConfirm();
    }

    if (this.roomState.mode === 'custom') {
      // Keep the next create dialog current even before the browser's first /rooms poll.
      const campaign = campaignForMode(this.roomState.customLobby?.gameMode);
      const completed = this.roomState.campaignCompleted;
      if (campaign && this.account && completed !== undefined && completed >= 0) {
        this.account.campaignProgress = { ...this.account.campaignProgress, [campaign.id]: completed };
      }
      this.mapAndBoxesPanel?.render(this.roomState, token, canEdit);
      this.renderRoster();
      this.modOptionsPanel?.render(this.roomState, canEdit, isHost);
      this.catalogs?.update(this.roomState);
    } else {
      this.timelinePicker?.render(this.roomState, canEdit, token);
      this.replayPreview?.render(this.roomState, token, canEdit);
      this.renderRoster();
    }

    this.launchPanel?.render(this.roomState, memberId, token, isHost);
    this.lobbyChat?.render(this.roomState.chatMessages ?? []);
    const memberName = me?.displayName ?? this.session.displayName;
    this.postGameInterview?.render(this.roomState, memberName, token);
  }

  private async handleCloseLobby(options?: {
    skipConfirm?: boolean;
  }): Promise<void> {
    if (
      !this.session ||
      !this.roomState ||
      !this.liveIsHost ||
      this.closingRoomId !== null
    ) {
      return;
    }
    const activeMatch = isMatchStatusActive(this.roomState.matchStatus);
    if (activeMatch && !options?.skipConfirm && !this.confirmingCloseLobby) {
      this.confirmingCloseLobby = true;
      this.headerCloseLobbyBtn.textContent = 'Confirm close?';
      this.headerCloseLobbyBtn.classList.add('is-confirming');
      this.closeLobbyConfirmTimer = window.setTimeout(() => {
        this.clearCloseLobbyConfirm();
      }, 5000);
      return;
    }

    const session = this.session;
    const { roomId, token } = session;
    const route = this.routeSeq;
    this.clearCloseLobbyConfirm();
    this.closingRoomId = roomId;
    this.headerCloseLobbyBtn.disabled = true;
    try {
      await closeRoom(roomId, token);
      removeSavedRoomToken(roomId);
      clearStoredActiveLaunch(roomId);
      if (this.session !== session || this.isStaleLobbyRoute(route)) return;
      this.teardownSocket();
      this.launchPanel?.resetPreview();
      if (window.location.pathname !== '/') {
        window.history.replaceState(null, '', '/');
      }
      this.toastMessage = '';
      this.renderToast();
      if (this.account) {
        await this.handleRouteChange();
        return;
      }
      const authStatus = await fetchAuthStatus().catch(() => ({
        authenticated: false,
        role: 'none' as const,
        downloadsUnlocked: false,
      }));
      if (this.session !== session || this.isStaleLobbyRoute(route)) return;
      this.hostAuthenticated = authStatus.role === 'host';
      this.downloadsUnlocked = Boolean(authStatus.downloadsUnlocked);
      this.renderRoomBrowserView(null);
    } catch (err) {
      if (this.session !== session || this.isStaleLobbyRoute(route)) return;
      this.showToastError(
        err instanceof ApiError || err instanceof Error
          ? err.message
          : 'Failed to close lobby',
      );
    } finally {
      if (this.session === session && this.closingRoomId === roomId) {
        this.closingRoomId = null;
        this.headerCloseLobbyBtn.disabled = false;
      }
    }
  }

  private async handleLeaveRoom(): Promise<void> {
    if (this.leavingRoom) return;
    const session = this.session;
    const route = this.routeSeq;
    this.leavingRoom = true;
    this.headerLeaveBtn.disabled = true;
    try {
      const leavingRoomId = this.session?.roomId;
      const leavingToken = this.session?.token;
      this.teardownSocket();
      if (leavingRoomId) {
        removeSavedRoomToken(leavingRoomId);
        clearStoredActiveLaunch(leavingRoomId);
      }
      this.launchPanel?.resetPreview();
      if (window.location.pathname !== '/') {
        window.history.replaceState(null, '', '/');
      }
      this.toastMessage = '';
      this.renderToast();
      if (leavingRoomId) {
        await leaveRoom(leavingRoomId, leavingToken).catch(() => {});
      }
      if (this.session !== session || this.isStaleLobbyRoute(route)) return;
      if (this.account) {
        await this.handleRouteChange();
        return;
      }
      const authStatus = await fetchAuthStatus().catch(() => ({
        authenticated: false,
        role: 'none' as const,
        downloadsUnlocked: false,
      }));
      if (this.session !== session || this.isStaleLobbyRoute(route)) return;
      this.hostAuthenticated = authStatus.role === 'host';
      this.downloadsUnlocked = Boolean(authStatus.downloadsUnlocked);
      this.renderRoomBrowserView(null);
    } finally {
      if (this.session === session) {
        this.leavingRoom = false;
        this.headerLeaveBtn.disabled = false;
      }
    }
  }

  private async refreshEntryDownloadStatus(): Promise<void> {
    if (this.session) {
      this.downloadsUnlocked = true;
      return;
    }
    const authStatus = await fetchAuthStatus().catch(() => null);
    if (authStatus) {
      this.downloadsUnlocked = Boolean(authStatus.downloadsUnlocked);
    }
  }

  private launcherNeedsUpdate(): boolean {
    const { status, outdated, version } = this.launcherState;
    return !!outdated || (status === 'verified' && missingLauncherFeatures(version).length > 0);
  }

  private updateHeaderLauncherButton(): void {
    const verified = this.launcherState.status === 'verified';
    this.compatibility.updateBrowser(verified ? this.launcherState.version : null, this.showLightweightLauncher);
    if (!this.headerLauncherDlBtn) return;
    const btn = this.headerLauncherDlBtn;
    btn.classList.remove('is-first-visit', 'is-outdated', 'is-verified');

    if (this.launcherNeedsUpdate()) {
      const tip = 'Launcher update available — download latest build';
      btn.textContent = '⬇ Update Launcher';
      btn.classList.add('is-outdated');
      btn.setAttribute('title', tip);
      btn.setAttribute('aria-label', tip);
    } else if (this.launcherState.status === 'unknown') {
      const tip = hasDesktopDownloads() ? 'Download Desktop or the lightweight launcher' : 'Download the lightweight launcher for browser play';
      btn.textContent = hasDesktopDownloads() ? '⬇ Downloads' : '⬇ Launcher';
      btn.classList.add('is-first-visit');
      btn.setAttribute('title', tip);
      btn.setAttribute('aria-label', tip);
    } else if (this.launcherState.status === 'verified') {
      const tip = `Within Reason Launcher verified${this.launcherState.version ? ` (v${this.launcherState.version})` : ''}`;
      btn.textContent = '⬇ Launcher';
      btn.classList.add('is-verified');
      btn.setAttribute('title', tip);
      btn.setAttribute('aria-label', tip);
    } else {
      const platform = detectLauncherPlatform();
      const tip = `Download Within Reason Launcher (${platform.fileName})`;
      btn.textContent = '⬇ Launcher';
      btn.setAttribute('title', tip);
      btn.setAttribute('aria-label', tip);
    }
  }

  private clearLaunchWatchdog(): void {
    if (this.launchWatchdogTimer !== null) {
      window.clearTimeout(this.launchWatchdogTimer);
      this.launchWatchdogTimer = null;
    }
    if (this.launchWatchdogCleanup) {
      this.launchWatchdogCleanup();
      this.launchWatchdogCleanup = null;
    }
  }

  private startLaunchWatchdog(): void {
    this.clearLaunchWatchdog();
    // Desktop handles launches directly, without a browser focus change.
    if (isDesktopClient()) return;
    let sawFocusLoss = false;

    const onBlur = () => {
      sawFocusLoss = true;
      this.clearLaunchWatchdog();
    };
    const onVisibilityChange = () => {
      if (document.hidden) {
        sawFocusLoss = true;
        this.clearLaunchWatchdog();
      }
    };

    window.addEventListener('blur', onBlur);
    document.addEventListener('visibilitychange', onVisibilityChange);
    this.launchWatchdogCleanup = () => {
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };

    this.launchWatchdogTimer = window.setTimeout(() => {
      this.clearLaunchWatchdog();
      if (!sawFocusLoss && this.session) {
        this.openLauncherHelpModal({
          notice: {
            tone: 'warning',
            text: !this.showLightweightLauncher
              ? "Didn't see BAR open? Install Within Reason Desktop, open it once, then try again and allow your browser to open the link."
              : "Didn't see BAR open? Check that your browser allows launch links. If you haven't installed a launcher yet, choose one below and try again.",
          },
        });
      }
    }, 3200);
  }

  private async handleHeaderLauncherDownload(): Promise<void> {
    if (!this.session) {
      await this.refreshEntryDownloadStatus();
    }
    if (!this.downloadsUnlocked || (hasDesktopDownloads() && this.launcherState.status === 'unknown')) {
      this.openLauncherHelpModal(
        this.launcherNeedsUpdate()
          ? {
              notice: {
                tone: 'warning',
                text: 'Download the updated launcher below to use all supported maps and custom units.',
              },
            }
          : undefined,
      );
      return;
    }
    if (this.launcherState.status === 'unknown' || this.launcherNeedsUpdate()) {
      this.launcherState = { status: 'downloaded', outdated: false };
      saveLauncherState(this.launcherState);
      this.updateHeaderLauncherButton();
    }
    const platform = detectLauncherPlatform();
    const link = el('a', {
      attrs: {
        href: platform.href,
        download: platform.fileName,
      },
    });
    link.style.display = 'none';
    document.body.append(link);
    link.click();
    link.remove();
  }

  private async handleHeaderLauncherHelp(): Promise<void> {
    if (!this.session) {
      await this.refreshEntryDownloadStatus();
    }
    this.openLauncherHelpModal(
      this.launcherNeedsUpdate()
        ? {
            notice: {
              tone: 'warning',
              text: 'Download the updated launcher below to use all supported maps and custom units.',
            },
          }
        : undefined,
    );
  }

  private openLauncherHelpModal(options?: {
    notice?: LauncherHelpNotice;
  }): void {
    this.closeLauncherHelpModal();
    const overlay = el('dialog', {
      className: 'launcher-help-modal-overlay',
      attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'launcher-help-modal-title' },
    });

    const closeBtn = el('button', {
      className: 'btn btn-ghost btn-xs launcher-help-modal-close',
      text: '×',
      attrs: {
        type: 'button',
        'aria-label': 'Close setup instructions',
        title: 'Close',
      },
    });
    closeBtn.addEventListener('click', () => {
      this.closeLauncherHelpModal();
    });

    const titleEl = el('h2', {
      className: 'panel-title',
      text: !this.showLightweightLauncher ? 'Opening a game from your browser'
        : hasDesktopDownloads() ? 'Downloads & setup' : 'Within Reason Launcher',
      attrs: { id: 'launcher-help-modal-title', tabindex: '-1' },
    });

    const dialog = el(
      'div',
      {
        className: 'panel launcher-help-modal',
      },
      el(
        'div',
        { className: 'launcher-help-modal-header' },
        titleEl,
        closeBtn,
      ),
      buildLauncherHelpModalBody({
        showLightweightLauncher: this.showLightweightLauncher,
        downloadsUnlocked: this.downloadsUnlocked,
        notice: options?.notice,
      }),
    );

    overlay.append(dialog);
    this.disposeLauncherModal = openModal(overlay, { onCancel: () => this.closeLauncherHelpModal() });
    titleEl.focus({ preventScroll: true });
  }

  private closeLauncherHelpModal(): void {
    this.disposeLauncherModal?.();
    this.disposeLauncherModal = undefined;
  }

  private dismissAfkWarning?: () => void;

  private readonly onLobbyInteraction = (event: Event): void => {
    if (event.type === 'click') {
      // Capture before the command handler runs, including dialogs outside the workspace.
      this.clickedButton = (event.target as Element | null)?.closest?.('button') ?? undefined;
      const button = this.clickedButton;
      if (button) window.setTimeout(() => {
        if (this.clickedButton === button) this.clickedButton = undefined;
      }, 0);
    }
    if (event.isTrusted && this.wsState === 'connected' && !this.dismissAfkWarning) {
      this.socket?.send({ type: 'lobby_activity' });
    }
  };

  private showAfkWarning(remainingMs: number | null): void {
    this.dismissAfkWarning?.();
    if (remainingMs === null) return;

    const deadline = Date.now() + remainingMs;
    const countdown = el('strong', { attrs: { role: 'timer' } });
    const stay = el('button', {
      className: 'btn btn-primary',
      text: 'I’m still here',
      attrs: { type: 'button' },
    });
    const dialog = el('dialog', {
      className: 'afk-warning',
      attrs: { 'aria-labelledby': 'afk-title', 'aria-describedby': 'afk-detail' },
    },
      el('h2', { text: 'Are you still there?', attrs: { id: 'afk-title' } }),
      el('p', { attrs: { id: 'afk-detail' } },
        'This lobby will close in ', countdown, ' due to inactivity. Anyone can keep it open for another 30 minutes.'),
      stay,
    );
    const confirm = () => {
      if (stay.disabled) return;
      stay.disabled = true;
      stay.setAttribute('aria-busy', 'true');
      stay.textContent = 'Keeping lobby open…';
      this.socket?.send({ type: 'lobby_activity' });
    };
    stay.addEventListener('click', confirm);
    const update = () => {
      const seconds = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      countdown.textContent = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
    };
    update();
    const dispose = openModal(dialog, {
      panelOnly: true,
      onCancel: () => confirm(),
    });
    const timer = window.setInterval(update, 1000);
    this.dismissAfkWarning = () => {
      window.clearInterval(timer);
      dispose(true);
      this.dismissAfkWarning = undefined;
    };
  }

  private teardownSocket(): void {
    for (const type of ['click', 'input', 'change']) {
      document.removeEventListener(type, this.onLobbyInteraction, true);
    }
    this.dismissAfkWarning?.();
    if (this.socket) {
      this.socket.close();
      this.socket = null;
    }
  }

  private updateWsPill(state: WsConnectionState): void {
    if (state !== 'connected') this.dismissAfkWarning?.();
    this.wsState = state;
    if (!this.session) {
      this.headerStatusEl.className = 'header-ws-pill tone-idle';
      this.headerStatusEl.textContent = 'Lobby Ready';
      return;
    }

    switch (this.wsState) {
      case 'connected':
        if (this.pendingActions.length) {
          const labels: Partial<Record<ClientWsMessage['type'], string>> = {
            start_match: 'Starting match…', stop_match: 'Stopping match…', force_start: 'Force starting…',
            balance_teams: 'Balancing teams…', move_to_team: 'Moving player…', add_ai_slot: 'Adding bot…',
            claim_slot: 'Taking slot…', claim_spectator: 'Joining spectators…', set_ready: 'Updating ready status…',
          };
          this.headerStatusEl.className = 'header-ws-pill tone-warn';
          this.headerStatusEl.textContent = this.pendingActions.length === 1
            ? labels[this.pendingActions[0].type] ?? 'Saving change…'
            : 'Saving ' + this.pendingActions.length + ' changes…';
          break;
        }
        this.headerStatusEl.className = 'header-ws-pill tone-live';
        this.headerStatusEl.textContent = 'Live Sync';
        break;
      case 'connecting':
      case 'reconnecting':
        this.headerStatusEl.className = 'header-ws-pill tone-warn';
        this.headerStatusEl.textContent =
          this.wsState === 'reconnecting' ? 'Reconnecting…' : 'Connecting…';
        break;
      case 'closed':
        this.headerStatusEl.className = 'header-ws-pill tone-muted';
        this.headerStatusEl.textContent = 'Disconnected';
        break;
    }
  }

  private resetCopyLinkButton(): void {
    if (this.copyLinkTimer !== null) {
      window.clearTimeout(this.copyLinkTimer);
      this.copyLinkTimer = null;
    }
    this.headerCopyLinkBtn.textContent = 'Copy Link';
    this.headerCopyLinkBtn.classList.remove('is-copied', 'is-failed');
  }

  private async copyRoomInviteLink(): Promise<void> {
    if (!this.session) return;
    const inviteUrl = buildInviteUrl(window.location.origin, this.session.roomId);
    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(inviteUrl);
        ok = true;
      }
    } catch {
      ok = false;
    }

    if (!ok) {
      const prevFocus = document.activeElement as HTMLElement | null;
      const field = document.createElement('textarea');
      field.value = inviteUrl;
      field.setAttribute('readonly', '');
      field.style.cssText = 'position:fixed;inset-block-start:0;opacity:0';
      document.body.append(field);
      field.select();
      try {
        ok = document.execCommand('copy');
      } catch {
        ok = false;
      } finally {
        field.remove();
        prevFocus?.focus?.({ preventScroll: true });
      }
    }

    this.resetCopyLinkButton();
    this.copyAnnounceToggle = !this.copyAnnounceToggle;
    const suffix = this.copyAnnounceToggle ? '' : '\u00A0';

    if (ok) {
      this.headerCopyLinkBtn.textContent = 'Copied!';
      this.headerCopyLinkBtn.classList.add('is-copied');
      this.liveAnnouncer.textContent = `Invite link copied to clipboard${suffix}`;
    } else {
      this.headerCopyLinkBtn.textContent = 'Copy Failed';
      this.headerCopyLinkBtn.classList.add('is-failed');
      this.liveAnnouncer.textContent = `Failed to copy invite link${suffix}`;
    }

    this.copyLinkTimer = window.setTimeout(() => {
      this.resetCopyLinkButton();
    }, 1800);
  }

  private showToastError(message: string): void {
    this.toastMessage = message;
    this.toastTone = 'error';
    this.renderToast();
  }

  private showToastWarning(message: string): void {
    this.toastMessage = message;
    this.toastTone = 'warning';
    this.renderToast();
  }

  private renderToast(): void {
    clearChildren(this.alertContainer);
    if (!this.toastMessage) return;

    const isWarning = this.toastTone === 'warning';
    const dismissBtn = el('button', {
      className: 'btn btn-ghost btn-xs',
      text: 'Dismiss',
      attrs: {
        type: 'button',
        'aria-label': isWarning
          ? 'Dismiss warning message'
          : 'Dismiss error message',
      },
    });
    dismissBtn.addEventListener('click', () => {
      this.toastMessage = '';
      this.renderToast();
    });

    this.alertContainer.append(
      el(
        'div',
        {
          className: `alert-banner ${isWarning ? 'is-warning' : 'is-error'} toast-banner`,
          attrs: { role: isWarning ? 'status' : 'alert' },
        },
        el('span', { text: this.toastMessage }),
        dismissBtn,
      ),
    );
  }
}

if (typeof document !== 'undefined') {
  const mount = document.getElementById('app');
  if (mount && /^\/privacy\/?$/.test(location.pathname)) {
    void publicPrivacy(mount);
  } else if (mount) {
    const app = new LobbyApp(mount);
    void app.init();
  }
}
