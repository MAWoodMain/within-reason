import type { RoomState } from '@bar-resume/shared';

import {
  ApiError,
  type AuthStatusResponse,
  fetchAuthStatus,
  fetchRoomState,
  joinRoom,
  leaveRoomSession,
  RoomSocketClient,
  type WsConnectionState,
} from './api.js';
import { type AuthSession, CreateRoomView } from './components/CreateRoom.js';
import { LaunchPanel } from './components/LaunchPanel.js';
import { ReplayPreview } from './components/ReplayPreview.js';
import { RosterBoard } from './components/RosterBoard.js';
import { TimelinePicker } from './components/TimelinePicker.js';
import {
  clearSavedPasscode,
  getSavedPlayerPrefs,
  savePlayerPrefs,
} from './cookies.js';
import { clearChildren, el } from './dom.js';
import { extractInviteRoomId } from './rosterLogic.js';

const SESSION_STORAGE_KEY = 'bar-resume:active-session';

function loadSavedSession(): AuthSession | null {
  try {
    const raw = window.sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AuthSession>;
    if (
      typeof parsed.roomId === 'string' &&
      typeof parsed.memberId === 'string' &&
      typeof parsed.token === 'string' &&
      typeof parsed.isHost === 'boolean'
    ) {
      return {
        roomId: parsed.roomId,
        memberId: parsed.memberId,
        token: parsed.token,
        isHost: parsed.isHost,
        displayName:
          typeof parsed.displayName === 'string' ? parsed.displayName : 'Player',
      };
    }
    return null;
  } catch {
    return null;
  }
}

function saveSession(session: AuthSession | null): void {
  try {
    if (session) {
      window.sessionStorage.setItem(
        SESSION_STORAGE_KEY,
        JSON.stringify(session),
      );
    } else {
      window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota / private-browsing failures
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

class LobbyApp {
  private readonly root: HTMLElement;
  private session: AuthSession | null = null;
  private roomState: RoomState | null = null;
  private socket: RoomSocketClient | null = null;
  private wsState: WsConnectionState = 'closed';
  private toastError = '';

  private headerStatusEl!: HTMLElement;
  private headerRoomEl!: HTMLElement;
  private mainEl!: HTMLElement;
  private alertContainer!: HTMLElement;
  private liveAnnouncer!: HTMLElement;

  private timelinePicker: TimelinePicker | null = null;
  private replayPreview: ReplayPreview | null = null;
  private rosterBoard: RosterBoard | null = null;
  private launchPanel: LaunchPanel | null = null;

  constructor(root: HTMLElement) {
    this.root = root;
    this.buildShell();
  }

  async init(): Promise<void> {
    const inviteRoomId = extractInviteRoomId(window.location.pathname);
    const saved = loadSavedSession();

    const authStatus: AuthStatusResponse = await fetchAuthStatus().catch(() => ({
      authenticated: false,
      role: 'none' as const,
      downloadsUnlocked: false,
    }));

    const savedCandidate =
      saved && (!inviteRoomId || inviteRoomId === saved.roomId) ? saved : null;
    const cookieCandidate =
      authStatus.roomSession &&
      (!inviteRoomId || inviteRoomId === authStatus.roomSession.roomId)
        ? authStatus.roomSession
        : null;
    const candidate = savedCandidate ?? cookieCandidate;

    if (candidate) {
      try {
        const { state } = await fetchRoomState(candidate.roomId, candidate.token);
        this.enterRoom(candidate, state);
        return;
      } catch {
        saveSession(null);
      }
    }

    let initialErrorMessage: string | undefined;
    let focusPasscodeOnMount = false;

    if (inviteRoomId) {
      const prefs = getSavedPlayerPrefs();
      if (prefs.displayName.trim().length > 0 && prefs.passcode.trim().length > 0) {
        try {
          const joined = await joinRoom({
            roomId: inviteRoomId,
            passcode: prefs.passcode,
            displayName: prefs.displayName,
          });
          savePlayerPrefs({
            displayName: prefs.displayName,
            passcode: prefs.passcode,
          });
          this.enterRoom(
            {
              roomId: inviteRoomId,
              memberId: joined.memberId,
              token: joined.joinToken,
              isHost: false,
              displayName: prefs.displayName.trim(),
            },
            joined.state,
          );
          return;
        } catch (err) {
          if (
            err instanceof ApiError &&
            (err.status === 401 || err.code === 'INVALID_PASSCODE')
          ) {
            clearSavedPasscode();
            initialErrorMessage =
              'Saved passcode did not match this room. Please enter the room passcode.';
            focusPasscodeOnMount = true;
          } else {
            initialErrorMessage =
              err instanceof ApiError || err instanceof Error
                ? err.message
                : 'Failed to join room';
          }
        }
      }
    }

    this.renderEntryView(inviteRoomId, authStatus.role === 'host', {
      initialErrorMessage,
      focusPasscodeOnMount,
    });
  }

  private buildShell(): void {
    clearChildren(this.root);

    this.headerRoomEl = el('span', {
      className: 'header-room-pill',
      text: 'No active room',
    });
    this.headerStatusEl = el('span', {
      className: 'header-ws-pill tone-idle',
      text: 'Lobby Ready',
    });

    const emblem = el('span', {
      className: 'brand-emblem',
      attrs: { 'aria-hidden': 'true' },
    });
    emblem.append(buildBarInsignia());

    const header = el('header', { className: 'top-bar' },
      el('div', { className: 'brand-block' },
        emblem,
        el('h1', { className: 'brand-title' },
          'BAR ',
          el('span', { className: 'brand-title-accent', text: 'RESUME' }),
        ),
      ),
      el('div', { className: 'header-pills' },
        this.headerRoomEl,
        this.headerStatusEl,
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

  private renderEntryView(
    inviteRoomId: string | null,
    initialHostAuthenticated = false,
    options?: {
      initialErrorMessage?: string;
      focusPasscodeOnMount?: boolean;
    },
  ): void {
    this.teardownSocket();
    this.replayPreview?.destroy();
    this.replayPreview = null;
    this.session = null;
    this.roomState = null;
    this.headerRoomEl.textContent = inviteRoomId
      ? `Invite: ${inviteRoomId}`
      : 'No active room';
    this.updateWsPill('closed');

    clearChildren(this.mainEl);
    const entryHost = el('div', { className: 'entry-container' });
    this.mainEl.append(entryHost);

    new CreateRoomView(entryHost, {
      initialInviteRoomId: inviteRoomId,
      initialHostAuthenticated,
      initialErrorMessage: options?.initialErrorMessage,
      focusPasscodeOnMount: options?.focusPasscodeOnMount,
      onEnterRoom: (session, initialState) => {
        this.enterRoom(session, initialState);
      },
    });
  }

  private enterRoom(session: AuthSession, initialState: RoomState): void {
    this.teardownSocket();
    this.session = session;
    this.roomState = initialState;
    this.toastError = '';
    saveSession(session);

    const targetPath = `/room/${encodeURIComponent(session.roomId)}`;
    if (window.location.pathname !== targetPath) {
      window.history.replaceState(null, '', targetPath);
    }

    this.headerRoomEl.textContent = `Room ${session.roomId}`;
    this.buildLobbyWorkspace();
    this.renderLobbyState();

    this.socket = new RoomSocketClient(session.roomId, session.token, {
      onState: (nextState) => {
        this.roomState = nextState;
        this.renderLobbyState();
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
      onError: (_code, message) => {
        this.showToastError(message);
      },
      onConnectionChange: (connState) => {
        this.updateWsPill(connState);
      },
    });
    this.socket.connect();
  }

  private buildLobbyWorkspace(): void {
    this.replayPreview?.destroy();
    clearChildren(this.mainEl);

    const workspace = el('div', { className: 'lobby-workspace' });
    const leftCol = el('div', { className: 'lobby-primary' });
    const timelineSlot = el('div', { className: 'slot-region' });
    const previewSlot = el('div', { className: 'slot-region' });
    const rosterSlot = el('div', { className: 'slot-region' });
    leftCol.append(timelineSlot, previewSlot, rosterSlot);

    const sidebar = el('div', { className: 'lobby-sidebar' });
    workspace.append(leftCol, sidebar);
    this.mainEl.append(workspace);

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
      onSetSlotMode: (playerNum, mode) => {
        this.socket?.send({
          type: 'set_slot_mode',
          playerNum,
          mode,
          ...(mode === 'ai' ? { aiShortName: 'BARb' } : {}),
        });
      },
      onSetAllUnclaimedMode: (mode) => {
        this.socket?.send({
          type: 'set_all_unclaimed_mode',
          mode,
          ...(mode === 'ai' ? { aiShortName: 'BARb' } : {}),
        });
      },
    });

    this.launchPanel = new LaunchPanel(sidebar, {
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
        void this.leaveRoom();
      },
    });
  }

  private renderLobbyState(): void {
    if (!this.session || !this.roomState) return;
    const { memberId, token, isHost } = this.session;

    this.timelinePicker?.render(this.roomState, isHost, token);
    this.replayPreview?.render(this.roomState, token, isHost);
    this.rosterBoard?.render(this.roomState, memberId, isHost);
    this.launchPanel?.render(this.roomState, memberId, token, isHost);
  }

  private async leaveRoom(): Promise<void> {
    this.teardownSocket();
    saveSession(null);
    this.launchPanel?.resetPreview();
    if (window.location.pathname !== '/') {
      window.history.replaceState(null, '', '/');
    }
    this.toastError = '';
    this.renderToast();
    await leaveRoomSession().catch(() => {});
    const authStatus = await fetchAuthStatus().catch(() => ({
      authenticated: false,
      role: 'none' as const,
      downloadsUnlocked: false,
    }));
    this.renderEntryView(null, authStatus.role === 'host');
  }

  private teardownSocket(): void {
    if (this.socket) {
      this.socket.close();
      this.socket = null;
    }
  }

  private updateWsPill(state: WsConnectionState): void {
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

  private showToastError(message: string): void {
    this.toastError = message;
    this.renderToast();
    this.liveAnnouncer.textContent = message;
  }

  private renderToast(): void {
    clearChildren(this.alertContainer);
    if (!this.toastError) return;

    const dismissBtn = el('button', {
      className: 'btn btn-ghost btn-xs',
      text: 'Dismiss',
      attrs: { type: 'button', 'aria-label': 'Dismiss error message' },
    });
    dismissBtn.addEventListener('click', () => {
      this.toastError = '';
      this.renderToast();
    });

    this.alertContainer.append(
      el(
        'div',
        { className: 'alert-banner is-error toast-banner', attrs: { role: 'alert' } },
        el('span', { text: this.toastError }),
        dismissBtn,
      ),
    );
  }
}

const mount = document.getElementById('app');
if (mount) {
  const app = new LobbyApp(mount);
  void app.init();
}
