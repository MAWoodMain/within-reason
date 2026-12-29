import { GuideWindow } from './guideWindow.js';
import { renderHistory } from './components/MatchHistory.js';
import { publicPrivacy, watchPrivacy } from './components/Privacy.js';
import { hasDesktopDownloads, isDesktopClient, shouldShowLightweightLauncher } from './desktop.js';
import './accounts.css';
import { renderSignIn, accountControls } from './components/Accounts.js';
import './admin-interview.css';

import { campaignForMode } from '@within-reason/shared';
import type {
  BarMapCatalogEntry,
  BarModOptionsCatalog,
  BarMutatorCatalogEntry,
  BarMutatorUnitSummary,
  LobbyPreset,
  RoomMode,
  RoomState,
  StartBoxRect,
  StartPosType,
  TierStartConfig,
} from '@within-reason/shared';

import {
  ApiError,
  type AuthStatusResponse,
  closeRoom,
  fetchAuthStatus,
  fetchCapacity,
  fetchMapCatalog,
  fetchModOptionsCatalog,
  fetchMutatorCatalog,
  fetchPresets,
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
  clampStartBoxRect,
  filterUnitMutatorPacks,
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

const LEGACY_SESSION_STORAGE_KEY = 'within-reason:active-session';
const ROOM_TOKENS_STORAGE_KEY = 'within-reason:room-tokens';

interface StoredRoomToken {
  roomId: string;
  memberId: string;
  token: string;
  displayName: string;
}

function clearLegacyAuthoritySession(): void {
  try {
    window.sessionStorage.removeItem(LEGACY_SESSION_STORAGE_KEY);
  } catch {
    // Ignore storage failures
  }
}

function readStoredRoomTokens(): Record<string, StoredRoomToken> {
  try {
    const raw = window.sessionStorage.getItem(ROOM_TOKENS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, StoredRoomToken> = {};
    for (const [roomId, val] of Object.entries(parsed)) {
      if (!val || typeof val !== 'object') continue;
      const entry = val as Partial<StoredRoomToken>;
      if (
        typeof entry.memberId === 'string' &&
        typeof entry.token === 'string'
      ) {
        out[roomId] = {
          roomId,
          memberId: entry.memberId,
          token: entry.token,
          displayName:
            typeof entry.displayName === 'string'
              ? entry.displayName
              : 'Player',
        };
      }
    }
    return out;
  } catch {
    return {};
  }
}

function loadSavedRoomToken(roomId: string): StoredRoomToken | null {
  const all = readStoredRoomTokens();
  return all[roomId] ?? null;
}

function saveRoomToken(session: AuthSession): void {
  if (!session.token) return;
  try {
    const all = readStoredRoomTokens();
    all[session.roomId] = {
      roomId: session.roomId,
      memberId: session.memberId,
      token: session.token,
      displayName: session.displayName,
    };
    window.sessionStorage.setItem(ROOM_TOKENS_STORAGE_KEY, JSON.stringify(all));
  } catch {
    // Ignore storage quota / private-browsing failures
  }
}

function removeSavedRoomToken(roomId: string): void {
  try {
    const all = readStoredRoomTokens();
    if (roomId in all) {
      delete all[roomId];
      if (Object.keys(all).length === 0) {
        window.sessionStorage.removeItem(ROOM_TOKENS_STORAGE_KEY);
      } else {
        window.sessionStorage.setItem(
          ROOM_TOKENS_STORAGE_KEY,
          JSON.stringify(all),
        );
      }
    }
  } catch {
    // Ignore storage failures
  }
}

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
  private wsState: WsConnectionState = 'closed';
  private toastMessage = '';
  private toastTone: 'error' | 'warning' = 'error';

  private brandAccentEl!: HTMLElement;
  private headerModeEl!: HTMLElement;
  private headerStatusEl!: HTMLElement;
  private headerRoomEl!: HTMLElement;
  private headerCopyLinkBtn!: HTMLButtonElement;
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
  private roomGuideLink!: HTMLAnchorElement;
  private closeGuide?: () => void;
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
  private launcherModalEl: HTMLElement | null = null;
  private launcherModalKeyHandler: ((e: KeyboardEvent) => void) | null = null;
  private launcherModalReturnFocus: HTMLElement | null = null;

  private mapCatalogCache: BarMapCatalogEntry[] | null = null;
  private mapCatalogLoading = false;
  private modOptionsCache: BarModOptionsCatalog | null = null;
  private modOptionsGameType = '';
  private modOptionsLoading = false;
  private presetsCache: LobbyPreset[] | null = null;
  private presetsLoading = false;
  private mutatorCatalog: BarMutatorCatalogEntry[] = [];
  private customUnitsCatalog: BarMutatorUnitSummary[] = [];
  private mutatorCatalogLoaded = false;
  private mutatorCatalogLoading = false;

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

  private async handleRouteChange(): Promise<void> {
    if (this.destroyed) return;
    const seq = ++this.routeSeq;
    this.stopPrivacy?.();
    this.stopPrivacy = undefined;
    if (isAdminRoute(window.location.pathname, window.location.hash)) {
      this.renderAdminView();
      const status = await fetchAuthStatus().catch(() => null);
      if (!this.destroyed && seq === this.routeSeq && status) this.startPrivacy(status);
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
    this.showLightweightLauncher = shouldShowLightweightLauncher(authStatus?.showLightweightLauncher);
    this.headerLauncherGroup.hidden = !this.showLightweightLauncher;
    this.account = authStatus?.account;
    if (!authStatus || (authStatus.accountsEnabled && !this.account)) {
      this.teardownSocket();
      this.teardownPanels();
      this.session = null;
      this.roomState = null;
      this.hostAuthenticated = this.downloadsUnlocked = false;
      this.headerRoomEl.textContent = 'Player account';
      this.headerStatusEl.textContent = 'Signed out';
      this.headerModeEl.hidden = this.headerCopyLinkBtn.hidden = true;
      this.headerLeaveBtn.hidden = this.headerCloseLobbyBtn.hidden = true;
      if (!authStatus) {
        const retry = el('button', { className: 'btn btn-secondary', text: 'Retry sign-in check' });
        retry.onclick = () => void this.handleRouteChange();
        this.mainEl.replaceChildren(retry);
      } else {
        renderSignIn(this.mainEl, !!inviteRoomId, authStatus.privacy);
      }
      return;
    }

    this.hostAuthenticated = authStatus.role === 'host';
    this.downloadsUnlocked = Boolean(authStatus.downloadsUnlocked);

    // Returning visit to / ALWAYS lands in RoomBrowserView (never auto-redirects to a prior room)
    if (!inviteRoomId) {
      if (/^#guide(?:\/|$)/.test(window.location.hash)) {
        this.prepareBrowser(null);
        this.headerRoomEl.textContent = 'Field guide';
        const host = el('section', { className: 'atlas', text: 'Loading field guide…' });
        this.mainEl.append(host);
        try {
          const { openGuide } = await import('./atlas/guide.js');
          if (this.isStaleLobbyRoute(seq)) return;
          this.closeGuide = openGuide(host, window.location.hash.slice('#guide/'.length));
        } catch {
          host.replaceChildren('Field guide unavailable. ', el('a', { text: 'Back to lobbies', attrs: { href: '/' } }));
        }
      } else if (this.account && /^#history(?:[/?]|$)/.test(window.location.hash)) {
        this.prepareBrowser(null);
        this.headerRoomEl.textContent = 'Match history';
        const host = el('section', { className: 'history' });
        this.mainEl.append(host);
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
      text: 'No active room',
    });
    this.roomGuideLink = el('a', {
      className: 'btn btn-secondary btn-xs room-guide-link',
      text: 'Field guide ↗',
      attrs: { href: '/#guide', target: '_blank', rel: 'noopener', title: 'Open the Field guide without leaving this room' },
    });
    this.roomGuideLink.hidden = true;
    this.roomGuideLink.addEventListener('click', this.guideWindow.open);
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
      this.headerCopyLinkBtn,
    );

    this.headerStatusEl = el('span', {
      className: 'header-ws-pill tone-idle',
      text: 'Lobby Ready',
    });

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

    const emblem = el('span', {
      className: 'brand-emblem',
      attrs: { 'aria-hidden': 'true' },
    });
    emblem.append(buildBarInsignia());

    const brandBlock = el(
      'div',
      {
        className: 'brand-block',
        attrs: { title: 'Back to Lobby Browser' },
      },
      emblem,
      el('h1', { className: 'brand-title' }, 'WITHIN ', this.brandAccentEl),
    );
    brandBlock.addEventListener('click', () => {
      if (this.session) {
        window.history.pushState(null, '', '/');
        void this.handleRouteChange();
      }
    });

    const header = el('header', { className: 'top-bar' },
      brandBlock,
      el('div', { className: 'header-pills' },
        this.headerModeEl,
        headerRoomGroup,
        this.roomGuideLink,
        this.headerStatusEl,
        this.privacyHeader,
        this.headerLauncherGroup,
        this.headerCloseLobbyBtn,
        this.headerLeaveBtn,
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
    this.roomGuideLink.hidden = true;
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
    this.headerModeEl.hidden = true;
    this.headerRoomEl.textContent = 'Admin Portal';
    this.headerCopyLinkBtn.hidden = true;
    this.headerCloseLobbyBtn.hidden = true;
    this.headerLeaveBtn.hidden = true;
    this.headerStatusEl.className = 'header-ws-pill tone-idle';
    this.headerStatusEl.textContent = 'Admin';
    this.resetCopyLinkButton();

    clearChildren(this.mainEl);
    this.adminPortal = new AdminPortal(this.mainEl, {
      onNavigateBack: () => {
        this.navigateBackFromAdmin();
      },
    });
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
    this.headerModeEl.hidden = true;
    this.headerRoomEl.textContent = deepLinkRoomId
      ? `Joining: ${deepLinkRoomId}`
      : 'Lobby Browser';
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
    const browserHost = el('div', { className: 'room-browser-container' });
    this.mainEl.append(browserHost);

    this.roomBrowser = new RoomBrowserView(browserHost, {
      onOpenGuide: this.guideWindow.open,
      showLightweightLauncher: this.showLightweightLauncher,
      account: this.account,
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
        this.headerRoomEl.textContent = 'Lobby Browser';
      },
      onEnterRoom: (session, initialState) => {
        this.enterRoom(session, initialState);
      },
    });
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
    this.toastMessage = '';
    saveRoomToken(hydratedSession);

    const targetPath = `/room/${encodeURIComponent(hydratedSession.roomId)}`;
    if (window.location.pathname !== targetPath) {
      window.history.replaceState(null, '', targetPath);
    }

    this.headerRoomEl.textContent =
      initialState.title || `ROOM ${hydratedSession.roomId}`;
    this.headerRoomEl.setAttribute('title', `Room ID: ${hydratedSession.roomId}`);
    this.headerCopyLinkBtn.hidden = false;
    this.headerLeaveBtn.hidden = false;
    this.resetCopyLinkButton();
    this.updateModeBranding(initialState.mode, initialState);
    this.buildLobbyWorkspace(initialState.mode);
    this.renderLobbyState();

    if (initialState.mode === 'custom') {
      void this.ensureCustomCatalogsLoaded(initialState.customLobby?.gameType);
    }

    this.socket = new RoomSocketClient(
      hydratedSession.roomId,
      hydratedSession.token,
      {
      onAfkWarning: (remainingMs) => this.showAfkWarning(remainingMs),
      onState: (nextState) => {
        const modeChanged = this.workspaceMode !== nextState.mode;
        this.roomState = nextState;
        this.headerRoomEl.textContent =
          nextState.title || `ROOM ${hydratedSession.roomId}`;
        this.updateModeBranding(nextState.mode, nextState);
        if (modeChanged) {
          this.buildLobbyWorkspace(nextState.mode);
          if (nextState.mode === 'custom') {
            void this.ensureCustomCatalogsLoaded(nextState.customLobby?.gameType);
          }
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
        if (msg.outdated) {
          this.showToastWarning(
            !this.showLightweightLauncher
              ? 'Update Within Reason Desktop for full custom unit support.'
              : 'Your Within Reason Launcher is outdated — click Update Launcher in the top bar for full custom-unit support.',
          );
        }
      },
      onError: (code, message) => {
        if (['INVALID_MUTATOR', 'MATCH_ACTIVE', 'FORBIDDEN', 'WS_DISCONNECTED', 'RATE_LIMITED'].includes(code)) {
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
        if (connState !== 'connected') this.modOptionsPanel?.rollbackPendingUnits();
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

  private async ensureCustomCatalogsLoaded(gameType?: string): Promise<void> {
    if (isRtdRoom(this.roomState) || isLastTollRoom(this.roomState)) return;

    // 1. Maps
    if (this.mapCatalogCache) {
      this.mapAndBoxesPanel?.setMapCatalog(this.mapCatalogCache);
      this.rosterBoard?.setMapCatalog(this.mapCatalogCache);
    } else if (!this.mapCatalogLoading) {
      this.mapCatalogLoading = true;
      this.mapAndBoxesPanel?.setMapCatalog([], { loading: true });
      fetchMapCatalog()
        .then((res) => {
          this.mapCatalogLoading = false;
          this.mapCatalogCache = Array.isArray(res.maps) ? res.maps : [];
          this.mapAndBoxesPanel?.setMapCatalog(this.mapCatalogCache);
          this.rosterBoard?.setMapCatalog(this.mapCatalogCache);
        })
        .catch((err) => {
          this.mapCatalogLoading = false;
          const msg =
            err instanceof ApiError || err instanceof Error
              ? err.message
              : 'Failed to load maps';
          this.mapAndBoxesPanel?.setMapCatalog([], { error: msg });
        });
    }

    // 2. The unit catalog also supplies the faction switches in PvE.
    if (this.mutatorCatalogLoaded) {
      this.modOptionsPanel?.setMutatorCatalog(
        filterUnitMutatorPacks(this.mutatorCatalog),
      );
      this.modOptionsPanel?.setCustomUnitsCatalog(this.customUnitsCatalog);
    } else if (!this.mutatorCatalogLoading) {
      this.mutatorCatalogLoading = true;
      fetchMutatorCatalog()
        .then((res) => {
          this.mutatorCatalogLoading = false;
          this.mutatorCatalogLoaded = true;
          this.mutatorCatalog = Array.isArray(res.mutators) ? res.mutators : [];
          const unitPacks = filterUnitMutatorPacks(this.mutatorCatalog);
          this.customUnitsCatalog =
            Array.isArray(res.units) && res.units.length > 0
              ? res.units
              : unitPacks.flatMap((pack) => pack.units ?? []);
          this.modOptionsPanel?.setMutatorCatalog(unitPacks);
          this.modOptionsPanel?.setCustomUnitsCatalog(this.customUnitsCatalog);
        })
        .catch(() => {
          this.mutatorCatalogLoading = false;
        });
    }

    // Both modes use built-in settings.
    if (isSiegeRoom(this.roomState) || isGlasswakeRoom(this.roomState)) return;

    // 3. ModOptions
    const gt = gameType ?? '';
    if (this.modOptionsCache && this.modOptionsGameType === gt) {
      this.modOptionsPanel?.setCatalog(this.modOptionsCache);
      this.rosterBoard?.setAiCatalog(
        this.modOptionsCache.luaAIs,
        this.modOptionsCache.skirmishAIs,
      );
    } else if (!this.modOptionsLoading) {
      this.modOptionsLoading = true;
      this.modOptionsGameType = gt;
      this.modOptionsPanel?.setCatalog(null, { loading: true });
      fetchModOptionsCatalog(gt || undefined)
        .then((catalog) => {
          this.modOptionsLoading = false;
          this.modOptionsCache = catalog;
          this.modOptionsPanel?.setCatalog(catalog);
          this.rosterBoard?.setAiCatalog(catalog.luaAIs, catalog.skirmishAIs);
        })
        .catch((err) => {
          this.modOptionsLoading = false;
          const msg =
            err instanceof ApiError || err instanceof Error
              ? err.message
              : 'Failed to load ModOptions';
          this.modOptionsPanel?.setCatalog(null, { error: msg });
        });
    }

    // 4. Presets
    if (this.presetsCache) {
      this.modOptionsPanel?.setPresets(this.presetsCache);
    } else if (!this.presetsLoading) {
      this.presetsLoading = true;
      fetchPresets()
        .then((presets) => {
          this.presetsLoading = false;
          this.presetsCache = presets;
          this.modOptionsPanel?.setPresets(presets);
        })
        .catch(() => {
          this.presetsLoading = false;
          this.modOptionsPanel?.setPresets([]);
        });
    }
  }

  private buildLobbyWorkspace(mode: RoomMode): void {
    this.teardownPanels();
    this.roomGuideLink.hidden = false;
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
        onUpdateCustomConfig: (patch: {
          mapName?: string;
          startPosType?: StartPosType;
          startBoxes?: StartBoxRect[];
          mutatorIds?: string[];
          enabledCustomUnits?: string[];
          tierStart?: TierStartConfig | null;
        }) => {
          const custom = this.roomState?.customLobby;
          let allyTeams = custom?.allyTeams;
          if (patch.startBoxes && custom) {
            allyTeams = custom.allyTeams.map((team, idx) => {
              const { startPoly: _drop, ...rest } = team;
              return {
                ...rest,
                startBox: patch.startBoxes![idx]
                  ? clampStartBoxRect(patch.startBoxes![idx])
                  : team.startBox,
              };
            });
          }
          this.socket?.send({
            type: 'update_custom_config',
            ...(patch.mapName ? { mapName: patch.mapName } : {}),
            ...(patch.startPosType !== undefined
              ? { startPosType: patch.startPosType }
              : {}),
            ...(patch.mutatorIds !== undefined
              ? { mutatorIds: patch.mutatorIds }
              : {}),
            ...(patch.enabledCustomUnits !== undefined
              ? { enabledCustomUnits: patch.enabledCustomUnits }
              : {}),
            ...(patch.tierStart !== undefined
              ? { tierStart: patch.tierStart }
              : {}),
            ...(patch.startBoxes && allyTeams
              ? {
                  allyTeams,
                  startBoxPresetIndex: null,
                  startBoxesSetEncoded: null,
                }
              : patch.mapName
                ? {
                    startBoxPresetIndex: null,
                    startBoxesSetEncoded: null,
                  }
                : {}),
          });
        },
        onApplyPresetBots: (bots) => {
          if (!this.roomState) return;
          // Remove existing AI slots in descending playerNum order so server-side compaction
          // never shifts lower playerNums before subsequent remove_slot messages are processed.
          const aiSlotsDescending = this.roomState.slots
            .filter((slot) => slot.mode === 'ai')
            .sort((a, b) => b.playerNum - a.playerNum);
          for (const slot of aiSlotsDescending) {
            this.socket?.send({ type: 'remove_slot', playerNum: slot.playerNum });
          }
          for (const bot of bots) {
            this.socket?.send({
              type: 'add_ai_slot',
              allyTeamId: bot.allyTeamId,
              aiShortName: bot.aiShortName,
              ...(bot.aiVersion ? { aiVersion: bot.aiVersion } : {}),
              aiKind: bot.aiKind,
              ...(bot.aiOptions ? { aiOptions: bot.aiOptions } : {}),
              ...(bot.faction ? { faction: bot.faction } : {}),
              ...(bot.handicap !== undefined ? { handicap: bot.handicap } : {}),
              ...(bot.startBranch ? { startBranch: bot.startBranch } : {}),
            });
          }
        },
        onPresetsChanged: (presets) => {
          this.presetsCache = presets;
        },
      });
    } else {
      const timelineSlot = el('div', { className: 'slot-region' });
      const previewSlot = el('div', { className: 'slot-region' });
      leftCol.append(interviewSlot, timelineSlot, previewSlot, rosterSlot);

      this.timelinePicker = new TimelinePicker(timelineSlot, {
        onPreviewFrame: (frame) => {
          this.replayPreview?.setPreviewFrame(frame);
        },
        onCommitTimestamp: (targetFrame) => {
          this.socket?.send({ type: 'set_timestamp', targetFrame });
        },
        onReplayChanged: (nextState) => {
          this.roomState = nextState;
          this.renderLobbyState();
        },
      });

      this.replayPreview = new ReplayPreview(previewSlot, {
        onScrubPreview: (frame) => {
          this.timelinePicker?.setPreviewFrame(frame);
        },
        onCommitTimestamp: (targetFrame) => {
          this.socket?.send({ type: 'set_timestamp', targetFrame });
        },
      });
    }

    this.rosterBoard = new RosterBoard(rosterSlot, {
      onClaimSlot: (playerNum) => {
        this.socket?.send({ type: 'claim_slot', playerNum });
      },
      onJoinSpectator: () => {
        this.socket?.send({ type: 'claim_spectator' });
      },
      onUnclaimSlot: (playerNum) => {
        this.socket?.send({ type: 'unclaim_slot', playerNum });
      },
      onSetSlotMode: (playerNum, slotMode) => {
        this.socket?.send({
          type: 'set_slot_mode',
          playerNum,
          mode: slotMode,
          ...(slotMode === 'ai' ? { aiShortName: 'BARb' } : {}),
        });
      },
      onSetAllUnclaimedMode: (slotMode) => {
        this.socket?.send({
          type: 'set_all_unclaimed_mode',
          mode: slotMode,
          ...(slotMode === 'ai' ? { aiShortName: 'BARb' } : {}),
        });
      },
      onSetAllyTeamCount: (count, options) => {
        this.socket?.send({
          type: 'set_ally_team_count',
          count,
          ...(options?.startBoxes ? { startBoxes: options.startBoxes } : {}),
          ...(options?.startBoxPresetIndex !== undefined
            ? { startBoxPresetIndex: options.startBoxPresetIndex }
            : {}),
          ...(options?.startBoxesSetEncoded !== undefined
            ? { startBoxesSetEncoded: options.startBoxesSetEncoded }
            : {}),
        });
      },
      onBalanceTeams: () => {
        this.socket?.send({ type: 'balance_teams' });
      },
      onMoveToTeam: (allyTeamId, playerNum) => {
        this.socket?.send({
          type: 'move_to_team',
          allyTeamId,
          ...(playerNum !== undefined ? { playerNum } : {}),
        });
      },
      onAddAiSlot: (params) => {
        this.socket?.send({
          type: 'add_ai_slot',
          ...params,
        });
      },
      onRemoveSlot: (playerNum) => {
        this.socket?.send({ type: 'remove_slot', playerNum });
      },
      onUpdateSlotSettings: (params) => {
        this.socket?.send({
          type: 'update_slot_settings',
          ...params,
        });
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
      onSetFfa: (isFfa: boolean) => {
        this.socket?.send({ type: 'update_custom_config', isFfa });
      },
    });

    this.launchPanel = new LaunchPanel(launchSlot, {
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
      this.rosterBoard?.render(this.roomState, memberId, isHost, isEditor);
      this.modOptionsPanel?.render(this.roomState, canEdit, isHost);
    } else {
      this.timelinePicker?.render(this.roomState, canEdit, token);
      this.replayPreview?.render(this.roomState, token, canEdit);
      this.rosterBoard?.render(this.roomState, memberId, isHost, isEditor);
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

    const { roomId, token } = this.session;
    this.clearCloseLobbyConfirm();
    this.closingRoomId = roomId;
    this.headerCloseLobbyBtn.disabled = true;
    try {
      await closeRoom(roomId, token);
      this.teardownSocket();
      removeSavedRoomToken(roomId);
      clearStoredActiveLaunch(roomId);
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
      if (this.destroyed) return;
      this.hostAuthenticated = authStatus.role === 'host';
      this.downloadsUnlocked = Boolean(authStatus.downloadsUnlocked);
      this.renderRoomBrowserView(null);
    } catch (err) {
      if (this.destroyed) return;
      this.showToastError(
        err instanceof ApiError || err instanceof Error
          ? err.message
          : 'Failed to close lobby',
      );
    } finally {
      if (this.closingRoomId === roomId) {
        this.closingRoomId = null;
      }
      this.headerCloseLobbyBtn.disabled = false;
    }
  }

  private async handleLeaveRoom(): Promise<void> {
    if (this.leavingRoom) return;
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
      if (this.destroyed) return;
      if (this.account) {
        await this.handleRouteChange();
        return;
      }
      const authStatus = await fetchAuthStatus().catch(() => ({
        authenticated: false,
        role: 'none' as const,
        downloadsUnlocked: false,
      }));
      if (this.destroyed) return;
      this.hostAuthenticated = authStatus.role === 'host';
      this.downloadsUnlocked = Boolean(authStatus.downloadsUnlocked);
      this.renderRoomBrowserView(null);
    } finally {
      this.leavingRoom = false;
      this.headerLeaveBtn.disabled = false;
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

  private updateHeaderLauncherButton(): void {
    if (!this.headerLauncherDlBtn) return;
    const btn = this.headerLauncherDlBtn;
    btn.classList.remove('is-first-visit', 'is-outdated', 'is-verified');

    if (this.launcherState.outdated === true) {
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
        this.launcherState.outdated
          ? {
              notice: {
                tone: 'warning',
                text: 'A newer launcher build is available — download it below for full custom-unit support.',
              },
            }
          : undefined,
      );
      return;
    }
    if (this.launcherState.status === 'unknown' || this.launcherState.outdated) {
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
      this.launcherState.outdated
        ? {
            notice: {
              tone: 'warning',
              text: 'A newer launcher build is available — download it below for full custom-unit support.',
            },
          }
        : undefined,
    );
  }

  private openLauncherHelpModal(options?: {
    notice?: LauncherHelpNotice;
  }): void {
    this.closeLauncherHelpModal();
    this.launcherModalReturnFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const overlay = el('div', {
      className: 'launcher-help-modal-overlay',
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

    const dialog = el(
      'div',
      {
        className: 'panel launcher-help-modal',
        attrs: {
          role: 'dialog',
          'aria-modal': 'true',
          'aria-labelledby': 'launcher-help-modal-title',
        },
      },
      el(
        'div',
        { className: 'launcher-help-modal-header' },
        el('h2', {
          className: 'panel-title',
          text: !this.showLightweightLauncher ? 'Opening a game from your browser'
            : hasDesktopDownloads() ? 'Downloads & setup' : 'Within Reason Launcher',
          attrs: { id: 'launcher-help-modal-title' },
        }),
        closeBtn,
      ),
      buildLauncherHelpModalBody({
        showLightweightLauncher: this.showLightweightLauncher,
        downloadsUnlocked: this.downloadsUnlocked,
        notice: options?.notice,
      }),
    );

    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) {
        this.closeLauncherHelpModal();
      }
    });

    this.launcherModalKeyHandler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        this.closeLauncherHelpModal();
      }
    };
    document.addEventListener('keydown', this.launcherModalKeyHandler);

    overlay.append(dialog);
    document.body.append(overlay);
    this.launcherModalEl = overlay;
    closeBtn.focus();
  }

  private closeLauncherHelpModal(): void {
    if (this.launcherModalKeyHandler) {
      document.removeEventListener('keydown', this.launcherModalKeyHandler);
      this.launcherModalKeyHandler = null;
    }
    if (this.launcherModalEl) {
      this.launcherModalEl.remove();
      this.launcherModalEl = null;
    }
    const returnFocus = this.launcherModalReturnFocus;
    this.launcherModalReturnFocus = null;
    if (returnFocus && returnFocus.isConnected) {
      returnFocus.focus({ preventScroll: true });
    }
  }

  private dismissAfkWarning?: () => void;

  private readonly onLobbyInteraction = (event: Event): void => {
    if (event.isTrusted && this.wsState === 'connected' && !this.dismissAfkWarning) {
      this.socket?.send({ type: 'lobby_activity' });
    }
  };

  private showAfkWarning(remainingMs: number | null): void {
    this.dismissAfkWarning?.();
    if (remainingMs === null) return;

    const deadline = Date.now() + remainingMs;
    const countdown = el('strong', { attrs: { role: 'timer' } });
    const stay = el('button', { className: 'btn btn-primary', text: 'I’m still here' });
    const dialog = el('dialog', {
      className: 'afk-warning',
      attrs: { 'aria-labelledby': 'afk-title', 'aria-describedby': 'afk-detail' },
    },
      el('h2', { text: 'Are you still there?', attrs: { id: 'afk-title' } }),
      el('p', { attrs: { id: 'afk-detail' } },
        'This lobby will close in ', countdown, ' due to inactivity. Anyone can keep it open for another 30 minutes.'),
      stay,
    );
    const confirm = () => this.socket?.send({ type: 'lobby_activity' });
    stay.addEventListener('click', confirm);
    dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      confirm();
    });
    const update = () => {
      const seconds = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      countdown.textContent = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
    };
    update();
    document.body.append(dialog);
    dialog.showModal();
    const timer = window.setInterval(update, 1000);
    this.dismissAfkWarning = () => {
      window.clearInterval(timer);
      dialog.close();
      dialog.remove();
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
    this.liveAnnouncer.textContent = message;
  }

  private showToastWarning(message: string): void {
    this.toastMessage = message;
    this.toastTone = 'warning';
    this.renderToast();
    this.liveAnnouncer.textContent = message;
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
