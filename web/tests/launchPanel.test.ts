import { afterEach, describe, expect, it, vi } from 'vitest';

import type { RoomState } from '@within-reason/shared';

import { shouldShowLightweightLauncher } from '../src/desktop.js';
import { LaunchPanel } from '../src/components/LaunchPanel.js';

interface FakeNode {
  tagName: string;
  className: string;
  textContent: string;
  open: boolean;
  disabled?: boolean;
  scrollTop: number;
  scrollHeight: number;
  parentNode: FakeNode | null;
  attrs: Record<string, string>;
  children: FakeNode[];
  listeners: Record<string, Array<(event?: unknown) => void>>;
  setAttribute: (k: string, v: string) => void;
  getAttribute: (k: string) => string | null;
  removeAttribute: (k: string) => void;
  append: (...nodes: Array<FakeNode | string>) => void;
  appendChild: (child: FakeNode) => FakeNode;
  replaceChildren: (...nodes: FakeNode[]) => void;
  addEventListener: (type: string, cb: (event?: unknown) => void) => void;
  click: () => void;
}

function findNodes(
  root: FakeNode | HTMLElement,
  predicate: (node: FakeNode) => boolean,
): FakeNode[] {
  const out: FakeNode[] = [];
  const visit = (node: FakeNode): void => {
    if (predicate(node)) out.push(node);
    for (const child of node.children ?? []) {
      visit(child);
    }
  };
  visit(root as unknown as FakeNode);
  return out;
}

function collectText(node: FakeNode | HTMLElement): string {
  const n = node as unknown as FakeNode;
  let text = n.textContent ?? '';
  for (const child of n.children ?? []) {
    text += ` ${collectText(child)}`;
  }
  return text.replace(/\s+/g, ' ').trim();
}

function createFakeDom(sidebarCollapsed = false): {
  root: HTMLElement;
} {
  function makeNode(tagName: string): FakeNode {
    const node: FakeNode = {
      tagName: tagName.toUpperCase(),
      className: '',
      textContent: '',
      open: false,
      scrollTop: 0,
      scrollHeight: 0,
      parentNode: null,
      attrs: {},
      children: [],
      listeners: {},
      setAttribute(k: string, v: string) {
        this.attrs[k] = v;
        if (k === 'class') this.className = v;
        if (k === 'open') this.open = true;
        if (k === 'disabled') this.disabled = true;
      },
      getAttribute(k: string) {
        return k in this.attrs ? this.attrs[k] : null;
      },
      removeAttribute(k: string) {
        delete this.attrs[k];
        if (k === 'disabled') this.disabled = false;
      },
      append(...nodes: Array<FakeNode | string>) {
        for (const n of nodes) {
          const child = typeof n === 'string' ? makeTextNode(n) : n;
          child.parentNode = this;
          this.children.push(child);
        }
      },
      appendChild(child: FakeNode) {
        child.parentNode = this;
        this.children.push(child);
        return child;
      },
      replaceChildren(...nodes: FakeNode[]) {
        for (const prev of this.children) {
          prev.parentNode = null;
        }
        this.children = [...nodes];
        for (const child of this.children) {
          child.parentNode = this;
        }
      },
      addEventListener(type: string, cb: (event?: unknown) => void) {
        if (!this.listeners[type]) this.listeners[type] = [];
        this.listeners[type].push(cb);
      },
      click() {
        if ('disabled' in this.attrs) return;
        for (const cb of this.listeners.click ?? []) {
          cb({ preventDefault() {}, target: this });
        }
      },
    };
    return node;
  }

  function makeTextNode(text: string): FakeNode {
    return {
      ...makeNode('#TEXT'),
      textContent: text,
    };
  }

  const rootNode = makeNode('div');
  const storage = new Map<string, string>([
    ['within_reason_sidebar_collapsed', String(sidebarCollapsed)],
  ]);

  globalThis.document = {
    createElement: (tag: string) => makeNode(tag) as unknown as HTMLElement,
    createTextNode: (text: string) => makeTextNode(text) as unknown as Text,
  } as unknown as Document;

  globalThis.window = {
    location: { origin: 'http://localhost:3000' },
    localStorage: {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => {
        storage.set(k, v);
      },
    },
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
  } as unknown as Window & typeof globalThis;

  return {
    root: rootNode as unknown as HTMLElement,
  };
}

function makeCustomRoomState(overrides: Partial<RoomState> = {}): RoomState {
  return {
    roomId: 'room-spec-test',
    title: 'Test Lobby',
    mode: 'custom',
    createdAt: new Date().toISOString(),
    hasPasscode: false,
    replay: null,
    customLobby: {
      title: 'Test Lobby',
      gameMode: 'standard',
      mapName: 'Supreme Isthmus v2.1',
      gameType: 'Beyond All Reason test',
      engineVersion: '2025.06.0',
      startPosType: 2,
      startBoxPresetIndex: 0,
      allyTeams: [
        {
          allyTeamId: 0,
          name: 'Team 1',
          startBox: { left: 0, top: 0, right: 0.3, bottom: 1 },
        },
        {
          allyTeamId: 1,
          name: 'Team 2',
          startBox: { left: 0.7, top: 0, right: 1, bottom: 1 },
        },
      ],
      modOptions: {},
      mapOptions: {},
    },
    targetFrame: 0,
    maxAIsPerWorker: 24,
    slots: [
      {
        playerNum: 0,
        originalName: 'Host',
        teamId: 0,
        allyTeamId: 0,
        originalStatus: 'active',
        lastCommandFrame: null,
        mode: 'human',
        claimedByMemberId: 'm-host',
        claimedByName: 'Host',
      },
      {
        playerNum: 1,
        originalName: 'Player2',
        teamId: 1,
        allyTeamId: 1,
        originalStatus: 'active',
        lastCommandFrame: null,
        mode: 'human',
        claimedByMemberId: 'm-p2',
        claimedByName: 'Player2',
      },
    ],
    members: [
      {
        memberId: 'm-host',
        displayName: 'Host',
        isHost: true,
        isEditor: false,
        ready: true,
        connected: true,
        claimedPlayerNum: 0,
      },
      {
        memberId: 'm-p2',
        displayName: 'Player2',
        isHost: false,
        isEditor: false,
        ready: true,
        connected: true,
        claimedPlayerNum: 1,
      },
    ],
    chatMessages: [],
    matchStatus: 'STOPPED',
    matchTelemetry: {
      connectedPlayerNums: [],
      syncProgress: null,
      recentLogs: [],
    },
    ...overrides,
  };
}

function getButtonByText(root: HTMLElement, text: string): FakeNode | undefined {
  return findNodes(
    root,
    (n) => n.tagName === 'BUTTON' && n.textContent.trim() === text,
  )[0];
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('LaunchPanel spectator start-match behavior', () => {
  it('enables Start Match after returning to lobby when all players are ready even with unready spectators', () => {
    const { root } = createFakeDom(false);
    const onStartMatch = vi.fn();
    const panel = new LaunchPanel(root, {
      onSetReady: vi.fn(),
      onStartMatch,
      onForceStart: vi.fn(),
      onStopMatch: vi.fn(),
    });

    const state = makeCustomRoomState({
      matchStatus: 'STOPPED',
      slots: [
        {
          playerNum: 0,
          originalName: 'Host',
          teamId: 0,
          allyTeamId: 0,
          originalStatus: 'active',
          lastCommandFrame: null,
          mode: 'human',
          claimedByMemberId: 'm-host',
          claimedByName: 'Host',
        },
        {
          playerNum: 1,
          originalName: 'Player2',
          teamId: 1,
          allyTeamId: 1,
          originalStatus: 'active',
          lastCommandFrame: null,
          mode: 'human',
          claimedByMemberId: 'm-p2',
          claimedByName: 'Player2',
        },
        {
          playerNum: 2,
          originalName: 'LateSpectator',
          teamId: 0,
          allyTeamId: null,
          originalStatus: 'spectator',
          lastCommandFrame: null,
          mode: 'spectator',
          claimedByMemberId: 'm-spec',
          claimedByName: 'LateSpectator',
          isDynamicSpectator: true,
        },
      ],
      members: [
        {
          memberId: 'm-host',
          displayName: 'Host',
          isHost: true,
          isEditor: false,
          ready: true,
          connected: true,
          claimedPlayerNum: 0,
        },
        {
          memberId: 'm-p2',
          displayName: 'Player2',
          isHost: false,
          isEditor: false,
          ready: true,
          connected: true,
          claimedPlayerNum: 1,
        },
        {
          memberId: 'm-spec',
          displayName: 'LateSpectator',
          isHost: false,
          isEditor: false,
          ready: false,
          connected: false,
          claimedPlayerNum: 2,
        },
      ],
    });

    panel.render(state, 'm-host', 'tok-host', true);

    const startBtn = getButtonByText(root, 'Start Match');
    expect(startBtn).toBeDefined();
    expect('disabled' in startBtn!.attrs).toBe(false);

    startBtn!.click();
    expect(onStartMatch).toHaveBeenCalledTimes(1);

    // Ready counter reflects seated players (2/2), not spectators (2/3)
    const counters = findNodes(root, (n) =>
      n.className.includes('ready-counter'),
    );
    expect(counters.some((c) => c.textContent.includes('2/2'))).toBe(true);

    // Spectator row in member list shows Spectator badge instead of Not Ready
    const specRow = findNodes(
      root,
      (n) => n.className.includes('member-row') && collectText(n).includes('LateSpectator'),
    )[0];
    expect(specRow).toBeDefined();
    expect(collectText(specRow!)).not.toContain('Not Ready');
  });

  it('excludes spectators from waiting-for-ready count when a player is not ready', () => {
    const { root } = createFakeDom(true);
    const panel = new LaunchPanel(root, {
      onSetReady: vi.fn(),
      onStartMatch: vi.fn(),
      onForceStart: vi.fn(),
      onStopMatch: vi.fn(),
    });

    const state = makeCustomRoomState({
      matchStatus: 'STOPPED',
      slots: [
        {
          playerNum: 0,
          originalName: 'Host',
          teamId: 0,
          allyTeamId: 0,
          originalStatus: 'active',
          lastCommandFrame: null,
          mode: 'human',
          claimedByMemberId: 'm-host',
          claimedByName: 'Host',
        },
        {
          playerNum: 1,
          originalName: 'Player2',
          teamId: 1,
          allyTeamId: 1,
          originalStatus: 'active',
          lastCommandFrame: null,
          mode: 'human',
          claimedByMemberId: 'm-p2',
          claimedByName: 'Player2',
        },
        {
          playerNum: 2,
          originalName: 'Watcher',
          teamId: 0,
          allyTeamId: null,
          originalStatus: 'spectator',
          lastCommandFrame: null,
          mode: 'spectator',
          claimedByMemberId: 'm-spec',
          claimedByName: 'Watcher',
        },
      ],
      members: [
        {
          memberId: 'm-host',
          displayName: 'Host',
          isHost: true,
          isEditor: false,
          ready: true,
          connected: true,
          claimedPlayerNum: 0,
        },
        {
          memberId: 'm-p2',
          displayName: 'Player2',
          isHost: false,
          isEditor: false,
          ready: false,
          connected: true,
          claimedPlayerNum: 1,
        },
        {
          memberId: 'm-spec',
          displayName: 'Watcher',
          isHost: false,
          isEditor: false,
          ready: false,
          connected: true,
          claimedPlayerNum: 2,
        },
      ],
    });

    panel.render(state, 'm-host', 'tok-host', true);

    const startBtn = getButtonByText(root, 'Start Match');
    expect(startBtn).toBeDefined();
    expect('disabled' in startBtn!.attrs).toBe(true);
    expect(startBtn!.attrs.title).toBe('Waiting for ready (1/2)');

    const compactCounter = findNodes(root, (n) =>
      n.className.includes('launch-compact-counter'),
    )[0];
    expect(compactCounter?.textContent).toBe('1/2 ready');
  });

  it('allows a spectating host to start an AI-vs-AI match without marking ready, and does not show Click Ready first when waiting on players', () => {
    const { root } = createFakeDom(false);
    const panel = new LaunchPanel(root, {
      onSetReady: vi.fn(),
      onStartMatch: vi.fn(),
      onForceStart: vi.fn(),
      onStopMatch: vi.fn(),
    });

    // AI vs AI with spectating host
    const aiMatchState = makeCustomRoomState({
      matchStatus: 'STOPPED',
      slots: [
        {
          playerNum: 0,
          originalName: 'Host',
          teamId: 0,
          allyTeamId: null,
          originalStatus: 'spectator',
          lastCommandFrame: null,
          mode: 'spectator',
          claimedByMemberId: 'm-host',
          claimedByName: 'Host',
        },
        {
          playerNum: 1,
          originalName: 'BARb_1',
          teamId: 0,
          allyTeamId: 0,
          originalStatus: 'active',
          lastCommandFrame: null,
          mode: 'ai',
          claimedByMemberId: null,
          claimedByName: null,
          aiShortName: 'BARb',
        },
        {
          playerNum: 2,
          originalName: 'BARb_2',
          teamId: 1,
          allyTeamId: 1,
          originalStatus: 'active',
          lastCommandFrame: null,
          mode: 'ai',
          claimedByMemberId: null,
          claimedByName: null,
          aiShortName: 'BARb',
        },
      ],
      members: [
        {
          memberId: 'm-host',
          displayName: 'Host',
          isHost: true,
          isEditor: false,
          ready: false,
          connected: true,
          claimedPlayerNum: 0,
        },
      ],
    });

    panel.render(aiMatchState, 'm-host', 'tok-host', true);
    const startBtnAi = getButtonByText(root, 'Start Match');
    expect(startBtnAi).toBeDefined();
    expect('disabled' in startBtnAi!.attrs).toBe(false);
    // Spectating host should not need a Mark Ready button
    expect(getButtonByText(root, 'Mark Ready')).toBeUndefined();

    // Spectating host with 1 unready player
    const waitingState = makeCustomRoomState({
      matchStatus: 'STOPPED',
      slots: [
        {
          playerNum: 0,
          originalName: 'Host',
          teamId: 0,
          allyTeamId: null,
          originalStatus: 'spectator',
          lastCommandFrame: null,
          mode: 'spectator',
          claimedByMemberId: 'm-host',
          claimedByName: 'Host',
        },
        {
          playerNum: 1,
          originalName: 'Player2',
          teamId: 0,
          allyTeamId: 0,
          originalStatus: 'active',
          lastCommandFrame: null,
          mode: 'human',
          claimedByMemberId: 'm-p2',
          claimedByName: 'Player2',
        },
      ],
      members: [
        {
          memberId: 'm-host',
          displayName: 'Host',
          isHost: true,
          isEditor: false,
          ready: false,
          connected: true,
          claimedPlayerNum: 0,
        },
        {
          memberId: 'm-p2',
          displayName: 'Player2',
          isHost: false,
          isEditor: false,
          ready: false,
          connected: true,
          claimedPlayerNum: 1,
        },
      ],
    });

    panel.render(waitingState, 'm-host', 'tok-host', true);
    const startBtnWait = getButtonByText(root, 'Start Match');
    expect(startBtnWait).toBeDefined();
    expect('disabled' in startBtnWait!.attrs).toBe(true);
    expect(startBtnWait!.attrs.title).toBe('Waiting for ready (0/1)');
  });

  it('keeps Start Match disabled for spectator-only custom standard lobbies (matching server NO_PARTICIPANTS) while allowing spectator-only replay resume', () => {
    const { root } = createFakeDom(false);
    const panel = new LaunchPanel(root, {
      onSetReady: vi.fn(),
      onStartMatch: vi.fn(),
      onForceStart: vi.fn(),
      onStopMatch: vi.fn(),
    });

    const specOnlyCustom = makeCustomRoomState({
      matchStatus: 'IDLE',
      slots: [
        {
          playerNum: 0,
          originalName: 'Host',
          teamId: 0,
          allyTeamId: null,
          originalStatus: 'spectator',
          lastCommandFrame: null,
          mode: 'spectator',
          claimedByMemberId: 'm-host',
          claimedByName: 'Host',
        },
      ],
      members: [
        {
          memberId: 'm-host',
          displayName: 'Host',
          isHost: true,
          isEditor: false,
          ready: false,
          connected: true,
          claimedPlayerNum: 0,
        },
      ],
    });

    panel.render(specOnlyCustom, 'm-host', 'tok-host', true);
    const customStartBtn = getButtonByText(root, 'Start Match');
    expect(customStartBtn).toBeDefined();
    expect('disabled' in customStartBtn!.attrs).toBe(true);
    expect(customStartBtn!.attrs.title).toBe('Claim a slot or assign AI first');

    const specOnlyResume = makeCustomRoomState({
      mode: 'resume',
      customLobby: undefined,
      matchStatus: 'STOPPED',
      slots: [
        {
          playerNum: 0,
          originalName: 'OrigPlayer',
          teamId: 0,
          allyTeamId: 0,
          originalStatus: 'active',
          lastCommandFrame: 100,
          mode: 'unclaimed',
          claimedByMemberId: null,
          claimedByName: null,
        },
        {
          playerNum: 1,
          originalName: 'OrigSpec',
          teamId: 0,
          allyTeamId: null,
          originalStatus: 'spectator',
          lastCommandFrame: null,
          mode: 'spectator',
          claimedByMemberId: 'm-host',
          claimedByName: 'Host',
        },
      ],
      members: [
        {
          memberId: 'm-host',
          displayName: 'Host',
          isHost: true,
          isEditor: false,
          ready: false,
          connected: true,
          claimedPlayerNum: 1,
        },
      ],
    });

    panel.render(specOnlyResume, 'm-host', 'tok-host', true);
    const resumeStartBtn = getButtonByText(root, 'Start Match');
    expect(resumeStartBtn).toBeDefined();
    expect('disabled' in resumeStartBtn!.attrs).toBe(false);
  });

  it('enables Start Match in TD lobbies with unready spectators and in spectator-only TD lobbies', () => {
    const { root } = createFakeDom(false);
    const panel = new LaunchPanel(root, {
      onSetReady: vi.fn(),
      onStartMatch: vi.fn(),
      onForceStart: vi.fn(),
      onStopMatch: vi.fn(),
    });

    const tdWithSpec = makeCustomRoomState({
      matchStatus: 'STOPPED',
      customLobby: {
        ...makeCustomRoomState().customLobby!,
        gameMode: 'td',
      },
      slots: [
        {
          playerNum: 0,
          originalName: 'Host',
          teamId: 0,
          allyTeamId: 0,
          originalStatus: 'active',
          lastCommandFrame: null,
          mode: 'human',
          claimedByMemberId: 'm-host',
          claimedByName: 'Host',
        },
        {
          playerNum: 1,
          originalName: 'Spec',
          teamId: 0,
          allyTeamId: null,
          originalStatus: 'spectator',
          lastCommandFrame: null,
          mode: 'spectator',
          claimedByMemberId: 'm-spec',
          claimedByName: 'Spec',
        },
      ],
      members: [
        {
          memberId: 'm-host',
          displayName: 'Host',
          isHost: true,
          isEditor: false,
          ready: true,
          connected: true,
          claimedPlayerNum: 0,
        },
        {
          memberId: 'm-spec',
          displayName: 'Spec',
          isHost: false,
          isEditor: false,
          ready: false,
          connected: true,
          claimedPlayerNum: 1,
        },
      ],
    });

    panel.render(tdWithSpec, 'm-host', 'tok-host', true);
    const tdStartBtn = getButtonByText(root, 'Start Match');
    expect(tdStartBtn).toBeDefined();
    expect('disabled' in tdStartBtn!.attrs).toBe(false);

    const specOnlyTd = makeCustomRoomState({
      matchStatus: 'STOPPED',
      customLobby: {
        ...makeCustomRoomState().customLobby!,
        gameMode: 'td',
      },
      slots: [
        {
          playerNum: 0,
          originalName: 'Host',
          teamId: 0,
          allyTeamId: null,
          originalStatus: 'spectator',
          lastCommandFrame: null,
          mode: 'spectator',
          claimedByMemberId: 'm-host',
          claimedByName: 'Host',
        },
      ],
      members: [
        {
          memberId: 'm-host',
          displayName: 'Host',
          isHost: true,
          isEditor: false,
          ready: false,
          connected: true,
          claimedPlayerNum: 0,
        },
      ],
    });

    panel.render(specOnlyTd, 'm-host', 'tok-host', true);
    const specOnlyTdStartBtn = getButtonByText(root, 'Start Match');
    expect(specOnlyTdStartBtn).toBeDefined();
    expect('disabled' in specOnlyTdStartBtn!.attrs).toBe(false);
  });
});

describe('browser and desktop launches', () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    ['Mozilla/5.0 Chrome/134', false, false],
    ['Mozilla/5.0 Chrome/134', true, true],
    ['Mozilla/5.0 Electron/37 WithinReasonDesktop/1', true, false],
  ] as const)('retains the room launch link in %s with launcher visibility %s', (userAgent, enabled, hasCli) => {
    vi.stubGlobal('navigator', { userAgent });
    const { root } = createFakeDom();
    const panel = new LaunchPanel(root, {
      showLightweightLauncher: shouldShowLightweightLauncher(enabled),
      onSetReady: vi.fn(),
      onStartMatch: vi.fn(),
      onForceStart: vi.fn(),
      onStopMatch: vi.fn(),
    });
    panel.render(makeCustomRoomState({ matchStatus: 'LIVE' }), 'm-host', 'tok-host', true);
    const launches = findNodes(root, node => node.attrs?.href?.startsWith('within-reason://'));
    expect(launches.length).toBeGreaterThan(0);
    expect(launches[0].attrs.href).toBe(
      'within-reason://join?server=http%3A%2F%2Flocalhost%3A3000&room=room-spec-test&token=tok-host',
    );
    expect(collectText(root).includes('CLI fallback')).toBe(hasCli);
  });
});

it('previews ready without mutating server state and restores controls when rejected', () => {
  const { root } = createFakeDom();
  const state = makeCustomRoomState();
  const actions: import('@within-reason/shared').ClientWsMessage[] = [{ type: 'set_ready', ready: false }];
  const panel = new LaunchPanel(root, {
    pending: () => actions,
    onSetReady: vi.fn(), onStartMatch: vi.fn(), onForceStart: vi.fn(), onStopMatch: vi.fn(),
  });
  panel.render(state, 'm-host', 'token', true);
  expect(getButtonByText(root, 'Not ready · Saving…')?.attrs)
    .toMatchObject({ 'aria-pressed': 'false', 'aria-busy': 'true', disabled: '' });
  expect(state.members[0].ready).toBe(true);
  actions.length = 0;
  panel.render(state, 'm-host', 'token', true);
  expect(getButtonByText(root, 'Ready ✓')?.attrs).not.toHaveProperty('disabled');
  actions.push({ type: 'start_match' });
  panel.render(state, 'm-host', 'token', true);
  expect(getButtonByText(root, 'Starting…')?.attrs).toMatchObject({ disabled: '' });
  panel.destroy();
});
