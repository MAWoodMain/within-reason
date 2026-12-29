import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  normalizeSiegeOptions,
  type PublicRoomsListResponse,
  type PublicRoomSummary,
  type RoomState,
} from '@within-reason/shared';

import { parseChangelogMarkdown } from '../src/changelog.js';
import { buildChangelogPanel } from '../src/components/ChangelogPanel.js';
import { CreateRoomView } from '../src/components/CreateRoom.js';
import { RoomBrowserView } from '../src/components/RoomBrowser.js';
import {
  PLAYER_NAME_STORAGE_KEY,
  savePlayerName,
} from '../src/cookies.js';
import { LobbyApp } from '../src/main.js';

interface FakeNode {
  tagName: string;
  className: string;
  textContent: string;
  value: string;
  checked: boolean;
  selected: boolean;
  open: boolean;
  disabled: boolean;
  hidden: boolean;
  isConnected: boolean;
  scrollTop: number;
  selectionStart: number | null;
  parentNode: FakeNode | null;
  style: Record<string, string>;
  attrs: Record<string, string>;
  children: FakeNode[];
  listeners: Record<string, Array<(event?: unknown) => void>>;
  classList: {
    add: (...tokens: string[]) => void;
    remove: (...tokens: string[]) => void;
    toggle: (token: string, force?: boolean) => boolean;
    contains: (token: string) => boolean;
  };
  setAttribute: (k: string, v: string) => void;
  getAttribute: (k: string) => string | null;
  removeAttribute: (k: string) => void;
  append: (...nodes: Array<FakeNode | string>) => void;
  appendChild: (child: FakeNode) => FakeNode;
  replaceChildren: (...nodes: FakeNode[]) => void;
  remove: () => void;
  querySelector: (selector: string) => FakeNode | null;
  querySelectorAll: (selector: string) => FakeNode[];
  focus: () => void;
  select: () => void;
  setSelectionRange: () => void;
  getContext: () => null;
  getBoundingClientRect: () => { width: number; height: number; left: number; top: number };
  addEventListener: (type: string, cb: (event?: unknown) => void) => void;
  removeEventListener: (type: string, cb: (event?: unknown) => void) => void;
  click: () => void;
  dispatch: (type: string, event?: unknown) => void;
}

function findNodes(
  node: unknown,
  predicate: (n: FakeNode) => boolean,
): FakeNode[] {
  const fake = node as FakeNode;
  const out: FakeNode[] = [];
  if (predicate(fake)) out.push(fake);
  for (const child of fake.children ?? []) {
    out.push(...findNodes(child, predicate));
  }
  return out;
}

function collectAllText(node: unknown): string {
  const fake = node as FakeNode;
  const parts: string[] = [];
  if (fake.textContent) parts.push(fake.textContent);
  for (const child of fake.children ?? []) {
    const childText = collectAllText(child);
    if (childText) parts.push(childText);
  }
  return parts.join(' ');
}

function createMockStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    key(i: number) {
      return Array.from(map.keys())[i] ?? null;
    },
    getItem(k: string) {
      return map.has(k) ? map.get(k)! : null;
    },
    setItem(k: string, v: string) {
      map.set(k, String(v));
    },
    removeItem(k: string) {
      map.delete(k);
    },
  };
}

function createFakeDom(options?: { pathname?: string; hash?: string }) {
  const docListeners: Record<string, Array<(event?: unknown) => void>> = {};
  const winListeners: Record<string, Array<(event?: unknown) => void>> = {};
  let activeEl: FakeNode | null = null;

  function setConnected(node: FakeNode, connected: boolean) {
    node.isConnected = connected;
    for (const child of node.children) {
      setConnected(child, connected);
    }
  }

  function makeNode(tagName: string): FakeNode {
    const node: FakeNode = {
      tagName: tagName.toUpperCase(),
      className: '',
      textContent: '',
      value: '',
      checked: false,
      selected: false,
      open: false,
      disabled: false,
      hidden: false,
      isConnected: false,
      scrollTop: 0,
      selectionStart: null,
      parentNode: null,
      style: {},
      attrs: {},
      children: [],
      listeners: {},
      classList: {
        add(...tokens: string[]) {
          const set = new Set(node.className.split(/\s+/).filter(Boolean));
          for (const t of tokens) set.add(t);
          node.className = Array.from(set).join(' ');
        },
        remove(...tokens: string[]) {
          const set = new Set(node.className.split(/\s+/).filter(Boolean));
          for (const t of tokens) set.delete(t);
          node.className = Array.from(set).join(' ');
        },
        toggle(token: string, force?: boolean) {
          const set = new Set(node.className.split(/\s+/).filter(Boolean));
          const shouldAdd = force !== undefined ? force : !set.has(token);
          if (shouldAdd) set.add(token);
          else set.delete(token);
          node.className = Array.from(set).join(' ');
          return shouldAdd;
        },
        contains(token: string) {
          return node.className.split(/\s+/).filter(Boolean).includes(token);
        },
      },
      setAttribute(k: string, v: string) {
        this.attrs[k] = v;
        if (k === 'class') this.className = v;
        if (k === 'open') this.open = true;
        if (k === 'checked') this.checked = true;
        if (k === 'value') this.value = v;
        if (k === 'disabled') this.disabled = true;
      },
      getAttribute(k: string) {
        if (k === 'disabled' && this.disabled) return '';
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
          if (this.isConnected) setConnected(child, true);
        }
      },
      appendChild(child: FakeNode) {
        child.parentNode = this;
        this.children.push(child);
        if (this.isConnected) setConnected(child, true);
        return child;
      },
      replaceChildren(...nodes: FakeNode[]) {
        for (const prev of this.children) {
          prev.parentNode = null;
          setConnected(prev, false);
        }
        this.children = [...nodes];
        for (const child of this.children) {
          child.parentNode = this;
          if (this.isConnected) setConnected(child, true);
        }
      },
      remove() {
        if (!this.parentNode) return;
        this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
        this.parentNode = null;
        setConnected(this, false);
      },
      querySelector(selector: string) {
        return this.querySelectorAll(selector)[0] ?? null;
      },
      querySelectorAll(selector: string) {
        if (selector.startsWith('#')) {
          const id = selector.slice(1);
          return findNodes(this, (n) => n.attrs.id === id);
        }
        if (selector.startsWith('.')) {
          const cls = selector.slice(1);
          return findNodes(this, (n) =>
            n.className.split(/\s+/).includes(cls),
          );
        }
        const attrMatch = /^\[([^=\]]+)="([^"]*)"\]$/.exec(selector);
        if (attrMatch) {
          const [, k, v] = attrMatch;
          return findNodes(this, (n) => n.attrs[k] === v);
        }
        const attrPresentMatch = /^\[([^=\]]+)\]$/.exec(selector);
        if (attrPresentMatch) {
          const [, k] = attrPresentMatch;
          return findNodes(this, (n) => k in n.attrs);
        }
        return [];
      },
      focus() {
        activeEl = this;
      },
      select() {},
      setSelectionRange() {},
      getContext() {
        return null;
      },
      getBoundingClientRect() {
        return { width: 400, height: 300, left: 0, top: 0 };
      },
      addEventListener(type: string, cb: (event?: unknown) => void) {
        if (!this.listeners[type]) this.listeners[type] = [];
        this.listeners[type].push(cb);
      },
      removeEventListener(type: string, cb: (event?: unknown) => void) {
        if (!this.listeners[type]) return;
        this.listeners[type] = this.listeners[type].filter((fn) => fn !== cb);
      },
      click() {
        if (this.disabled || 'disabled' in this.attrs) return;
        for (const cb of [...(this.listeners.click ?? [])]) {
          cb({ preventDefault() {}, target: this });
        }
      },
      dispatch(type: string, event?: unknown) {
        if (this.disabled || 'disabled' in this.attrs) return;
        for (const cb of [...(this.listeners[type] ?? [])]) {
          cb(event ?? { preventDefault() {}, target: this });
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

  const body = makeNode('body');
  body.isConnected = true;
  const root = makeNode('div');
  body.append(root);

  let hidden = false;
  let cookieStr = '';

  const fakeDocument = {
    body: body as unknown as HTMLElement,
    get activeElement() {
      return activeEl as unknown as Element | null;
    },
    set activeElement(el: Element | null) {
      activeEl = el as unknown as FakeNode | null;
    },
    get hidden() {
      return hidden;
    },
    get cookie() {
      return cookieStr;
    },
    set cookie(v: string) {
      cookieStr = v;
    },
    createElement: (tag: string) => makeNode(tag) as unknown as HTMLElement,
    createElementNS: (_ns: string, tag: string) =>
      makeNode(tag) as unknown as SVGElement,
    createTextNode: (text: string) => makeTextNode(text) as unknown as Text,
    getElementById: (id: string) =>
      (findNodes(body, (n) => n.attrs.id === id)[0] ??
        null) as unknown as HTMLElement | null,
    querySelectorAll: (selector: string) =>
      body.querySelectorAll(selector) as unknown as NodeListOf<Element>,
    addEventListener: (type: string, cb: (event?: unknown) => void) => {
      if (!docListeners[type]) docListeners[type] = [];
      docListeners[type].push(cb);
    },
    removeEventListener: (type: string, cb: (event?: unknown) => void) => {
      if (!docListeners[type]) return;
      docListeners[type] = docListeners[type].filter((fn) => fn !== cb);
    },
  };

  const localStorageMock = createMockStorage();
  const sessionStorageMock = createMockStorage();
  const locationState = {
    reload: vi.fn(),
    protocol: 'http:',
    host: 'localhost:3000',
    origin: 'http://localhost:3000',
    pathname: options?.pathname ?? '/',
    hash: options?.hash ?? '',
  };

  const fakeWindow = {
    scrollTo: vi.fn(),
    location: locationState,
    localStorage: localStorageMock,
    sessionStorage: sessionStorageMock,
    history: {
      replaceState: (_data: unknown, _unused: string, url?: string | URL | null) => {
        if (typeof url === 'string') {
          const [p, h] = url.split('#');
          locationState.pathname = p || '/';
          locationState.hash = h ? `#${h}` : '';
        }
      },
      pushState: (_data: unknown, _unused: string, url?: string | URL | null) => {
        if (typeof url === 'string') {
          const [p, h] = url.split('#');
          locationState.pathname = p || '/';
          locationState.hash = h ? `#${h}` : '';
        }
      },
    },
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
    setInterval: globalThis.setInterval.bind(globalThis),
    clearInterval: globalThis.clearInterval.bind(globalThis),
    requestAnimationFrame: (cb: FrameRequestCallback) => {
      cb(0);
      return 0;
    },
    addEventListener: (type: string, cb: (event?: unknown) => void) => {
      if (!winListeners[type]) winListeners[type] = [];
      winListeners[type].push(cb);
    },
    removeEventListener: (type: string, cb: (event?: unknown) => void) => {
      if (!winListeners[type]) return;
      winListeners[type] = winListeners[type].filter((fn) => fn !== cb);
    },
  };

  vi.stubGlobal('document', fakeDocument);
  vi.stubGlobal('window', fakeWindow);
  vi.stubGlobal('localStorage', localStorageMock);
  vi.stubGlobal('sessionStorage', sessionStorageMock);
  vi.stubGlobal('HTMLElement', Object);
  vi.stubGlobal(
    'Image',
    class FakeImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      src = '';
    },
  );
  vi.stubGlobal(
    'ResizeObserver',
    class FakeResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (X11; Linux x86_64)' });

  return {
    root: root as unknown as HTMLElement,
    rootNode: root,
    body,
    localStorage: localStorageMock,
    sessionStorage: sessionStorageMock,
    location: locationState,
    getActiveElement: () => activeEl,
    dispatchInput: (isTrusted: boolean) => {
      for (const cb of docListeners.input ?? []) cb({ isTrusted });
    },
    dispatchDocumentKey: (key: string) => {
      for (const cb of [...(docListeners.keydown ?? [])]) {
        cb({ key, preventDefault() {} });
      }
    },
    setHiddenAndDispatchVisibility: (nextHidden: boolean) => {
      hidden = nextHidden;
      for (const cb of [...(docListeners.visibilitychange ?? [])]) {
        cb({});
      }
    },
    dispatchWindowEvent: (type: string) => {
      for (const cb of [...(winListeners[type] ?? [])]) {
        cb({});
      }
    },
    getWindowListenerCount: (type: string) => (winListeners[type] ?? []).length,
  };
}

function makeRoomSummary(overrides: Partial<PublicRoomSummary> = {}): PublicRoomSummary {
  return {
    roomId: 'room-1',
    title: 'Thursday Isthmus',
    mode: 'custom',
    gameMode: 'standard',
    mapName: 'Supreme Isthmus v2.1',
    hostName: 'HostOne',
    humanPlayerCount: 3,
    hasPasscode: false,
    matchStatus: 'IDLE',
    status: 'waiting',
    canSpectate: true,
    createdAt: '2026-12-20T20:00:00.000Z',
    ...overrides,
  };
}

function makeRoomState(overrides: Partial<RoomState> = {}): RoomState {
  return {
    roomId: 'room-1',
    title: 'Thursday Isthmus',
    mode: 'custom',
    createdAt: '2026-12-20T20:00:00.000Z',
    hasPasscode: false,
    replay: null,
    targetFrame: 0,
    maxAIsPerWorker: 24,
    slots: [],
    members: [
      {
        memberId: 'mem-1',
        displayName: 'Alice',
        isHost: true,
        isEditor: false,
        ready: false,
        connected: true,
        claimedPlayerNum: null,
      },
    ],
    matchStatus: 'IDLE',
    customLobby: {
      title: 'Thursday Isthmus',
      engineVersion: '2026',
      gameType: 'Beyond All Reason',
      gameMode: 'standard',
      mapName: 'Supreme Isthmus v2.1',
      startPosType: 2,
      allyTeams: [],
      startBoxPresetIndex: null,
      modOptions: {},
      mapOptions: {},
      mutators: [],
    },
    ...overrides,
  };
}

async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 12; i += 1) {
    await Promise.resolve();
  }
}

async function flushRealTimers(): Promise<void> {
  for (let i = 0; i < 5; i += 1) {
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
}

const originalFetch = globalThis.fetch;
const originalWebSocket = globalThis.WebSocket;

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  globalThis.fetch = originalFetch;
  globalThis.WebSocket = originalWebSocket;
});

describe('RoomBrowserView', () => {
  it.each([false, true])('offers only spectating for locked missions and refreshes account progress (invite %s)', async invite => {
    const dom = createFakeDom();
    const account = { id: 'p1', can_host: true, admin: false, name: 'Ash', email: 'ash@example.com',
      campaignProgress: { lasttoll: 8 } };
    const join = vi.fn();
    let completed = 0;
    globalThis.fetch = vi.fn<typeof fetch>(async (input, init) => {
      if (String(input) === '/api/rooms/room-1/join') {
        join(JSON.parse(String(init?.body)));
        return Response.json({ roomId: 'room-1', memberId: 'mem-1', joinToken: 'tok', state: makeRoomState() });
      }
      return Response.json({
        capacity: { total: 4, inUse: 0, available: 4, basePort: 8452, maxPort: 8455 },
        rooms: [makeRoomSummary({ gameMode: 'lasttoll', campaignMission: 3 })],
        memberships: {},
        access: { id: 'p1', can_host: true, admin: false, campaignProgress: { lasttoll: completed } },
      } satisfies PublicRoomsListResponse);
    });
    const view = new RoomBrowserView(dom.root, {
      account, initialHostAuthenticated: true, initialDeepLinkRoomId: invite ? 'room-1' : null, onEnterRoom: vi.fn(),
    });
    await flushMicrotasks();
    expect(collectAllText(dom.rootNode)).toContain('Mission 3 locked. Win mission 2 to play.');
    const action = () => findNodes(dom.rootNode, n => n.attrs['data-room-action-for'] === 'room-1')[0];
    expect(action().attrs['data-room-action']).toBe('spectate');
    if (!invite) action().click();
    await flushMicrotasks();
    expect(join).toHaveBeenCalledWith(expect.objectContaining({ asSpectator: true }));
    dom.rootNode.querySelector('#room-browser-create-lobby-btn')!.click();
    findNodes(dom.body, n => n.attrs['data-host-mode-tab'] === 'lasttoll')[0].click();
    expect(dom.body.querySelector('#lt_mission')?.value).toBe('1');
    completed = 2;
    await view.refresh();
    expect(action().attrs['data-room-action']).toBe('join');
    expect(dom.body.querySelector('#lt_mission')?.value).toBe('3');
    view.destroy();
  });

  it('reloads on account changes before applying the next player’s campaign progress', async () => {
    const dom = createFakeDom();
    const account = { id: 'p1', can_host: true, admin: false, name: 'Ash', email: 'ash@example.com',
      campaignProgress: { lasttoll: 0 } };
    globalThis.fetch = vi.fn<typeof fetch>(async () => Response.json({
      capacity: { total: 4, inUse: 0, available: 4, basePort: 8452, maxPort: 8455 },
      rooms: [], memberships: {},
      access: { id: 'p2', can_host: true, admin: false, campaignProgress: { lasttoll: 8 } },
    } satisfies PublicRoomsListResponse));
    const view = new RoomBrowserView(dom.root, { account, initialHostAuthenticated: true, onEnterRoom: vi.fn() });
    await flushMicrotasks();
    expect(dom.location.reload).toHaveBeenCalledOnce();
    expect(account.campaignProgress.lasttoll).toBe(0);
    view.destroy();
  });

  it('blocks first-visit users with a required player name modal until a valid name is saved', async () => {
    const dom = createFakeDom();
    const listResponse: PublicRoomsListResponse = {
      capacity: { total: 4, inUse: 0, available: 4, basePort: 8452, maxPort: 8455 },
      rooms: [],
      memberships: {},
    };
    globalThis.fetch = vi.fn<typeof fetch>(
      async () =>
        new Response(JSON.stringify(listResponse), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    );

    const view = new RoomBrowserView(dom.root, {
      initialHostAuthenticated: false,
      onEnterRoom: () => {},
    });
    await flushMicrotasks();

    // First-visit name dialog is open and blocks Escape
    const dialog = findNodes(dom.body, (n) => n.attrs.role === 'dialog')[0];
    expect(dialog).toBeTruthy();
    expect(dialog.attrs['aria-modal']).toBe('true');

    dom.dispatchDocumentKey('Escape');
    expect(findNodes(dom.body, (n) => n.attrs.role === 'dialog')).toHaveLength(1);

    // Submitting blank/invalid name keeps modal open and shows error
    const input = findNodes(
      dialog,
      (n) => n.attrs.id === 'player-name-modal-input',
    )[0];
    const form = findNodes(dialog, (n) => n.tagName === 'FORM')[0];
    input.value = '  {};=  ';
    input.dispatch('input');
    form.dispatch('submit');
    expect(findNodes(dom.body, (n) => n.attrs.role === 'dialog')).toHaveLength(1);
    expect(collectAllText(dialog).toLowerCase()).toContain('name');

    // Submitting valid name saves to localStorage and closes the modal
    input.value = '  Commander Nova  ';
    input.dispatch('input');
    form.dispatch('submit');

    expect(dom.localStorage.getItem(PLAYER_NAME_STORAGE_KEY)).toBe('Commander Nova');
    expect(findNodes(dom.body, (n) => n.attrs.role === 'dialog')).toHaveLength(0);
    expect(collectAllText(dom.rootNode)).toContain('Commander Nova');

    view.destroy();
  });

  it('renders separate capacity banner, loading/empty/error+retry states, padlock, Standard mode label, and room action states', async () => {
    const dom = createFakeDom();
    savePlayerName('Commander Nova');

    let resolveFirst!: (res: Response) => void;
    let callCount = 0;
    const populatedResponse: PublicRoomsListResponse = {
      capacity: { total: 2, inUse: 2, available: 0, basePort: 8452, maxPort: 8453 },
      rooms: [
        makeRoomSummary({
          roomId: 'std-open',
          title: 'Open Standard Room',
          gameMode: 'standard',
          hasPasscode: false,
          status: 'waiting_for_server',
          humanPlayerCount: 4,
        }),
        makeRoomSummary({
          roomId: 'td-locked',
          title: 'Protected TD',
          gameMode: 'td',
          hasPasscode: true,
          status: 'waiting',
          humanPlayerCount: 2,
        }),
        makeRoomSummary({
          roomId: 'scav-open',
          title: 'Last Stand',
          gameMode: 'scav',
        }),
        makeRoomSummary({
          roomId: 'moba-live',
          title: 'Live Rift',
          gameMode: 'moba',
          status: 'in_game',
          matchStatus: 'LIVE',
          canSpectate: true,
        }),
        makeRoomSummary({
          roomId: 'siege-open',
          title: 'Defend the coast',
          gameMode: 'siege',
        }),
        makeRoomSummary({
          roomId: 'resume-live-nospec',
          title: 'Resume Replay Match',
          mode: 'resume',
          gameMode: 'resume',
          status: 'in_game',
          matchStatus: 'LIVE',
          canSpectate: false,
        }),
        makeRoomSummary({
          roomId: 'glasswake-open',
          title: 'Hold the line',
          gameMode: 'glasswake',
          status: 'waiting',
        }),
        makeRoomSummary({
          roomId: 'my-room',
          title: 'My Rejoinable Lobby',
          gameMode: 'standard',
          hasPasscode: true,
          status: 'waiting',
        }),
      ],
      memberships: {
        'my-room': {
          roomId: 'my-room',
          memberId: 'mem-me',
          displayName: 'Commander Nova',
          isHost: false,
          isEditor: false,
          expiresAt: '2026-12-21T00:00:00.000Z',
        },
      },
    };

    globalThis.fetch = vi.fn<typeof fetch>(() => {
      callCount += 1;
      if (callCount === 1) {
        return new Promise<Response>((resolve) => {
          resolveFirst = resolve;
        });
      }
      if (callCount === 2) {
        return Promise.reject(new Error('Network down'));
      }
      if (callCount === 3) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              capacity: { total: 4, inUse: 1, available: 3, basePort: 8452, maxPort: 8455 },
              rooms: [],
              memberships: {},
            } satisfies PublicRoomsListResponse),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        );
      }
      return Promise.resolve(
        new Response(JSON.stringify(populatedResponse), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    });

    const view = new RoomBrowserView(dom.root, {
      initialHostAuthenticated: false,
      onEnterRoom: () => {},
    });

    // 1. Loading state before first fetch resolves
    const listRegion = dom.rootNode.querySelector('#room-browser-list-region')!;
    const capRegion = dom.rootNode.querySelector('#room-browser-capacity-region')!;
    expect(listRegion).toBeTruthy();
    expect(capRegion).toBeTruthy();
    expect(collectAllText(listRegion).toLowerCase()).toContain('loading');

    // Resolve first fetch with empty list -> empty state
    resolveFirst(
      new Response(
        JSON.stringify({
          capacity: { total: 4, inUse: 1, available: 3, basePort: 8452, maxPort: 8455 },
          rooms: [],
          memberships: {},
        } satisfies PublicRoomsListResponse),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    await flushMicrotasks();
    expect(collectAllText(capRegion)).toContain('1 of 4 game servers in use');
    expect(collectAllText(listRegion).toLowerCase()).toContain('no active lobbies');

    // 2. Trigger error state and verify Retry recovers
    await view.refresh();
    expect(collectAllText(listRegion)).toContain('Network down');
    const retryBtn = findNodes(
      listRegion,
      (n) => n.tagName === 'BUTTON' && collectAllText(n).includes('Retry'),
    )[0];
    expect(retryBtn).toBeTruthy();
    retryBtn.click();
    await flushMicrotasks();
    expect(collectAllText(listRegion).toLowerCase()).toContain('no active lobbies');

    // 3. Populated rooms list
    await view.refresh();
    expect(collectAllText(capRegion)).toContain('All 2 game servers in use');

    const listText = collectAllText(listRegion);
    expect(listText).toContain('Standard');
    expect(listText).toContain('Tower Defense');
    expect(listText).toContain('Glasswake');
    expect(listRegion.querySelector('.mode-scav')?.textContent).toBe('Scavenger Siege');
    expect(listText).toContain('MOBA');
    expect(listRegion.querySelector('.mode-siege')?.textContent).toBe('Hell Raptors');
    expect(listText).toContain('Resume Replay');
    expect(listText).not.toContain('Custom Game');
    expect(listText).toContain('🔒');
    expect(listText).toContain('Waiting for server');
    expect(listText).toContain('In game');

    const buttons = findNodes(listRegion, (n) => n.tagName === 'BUTTON');
    const labels = buttons.map((b) => collectAllText(b).trim());
    expect(labels).toContain('Join');
    expect(labels).toContain('Spectate');
    expect(labels).toContain('Rejoin');

    // Live room with canSpectate=false has a disabled action with reason
    const disabledBtn = buttons.find((b) => b.disabled || 'disabled' in b.attrs);
    expect(disabledBtn).toBeTruthy();
    expect(
      `${collectAllText(disabledBtn)} ${disabledBtn!.attrs.title ?? ''}`.toLowerCase(),
    ).toContain('spectat');

    view.destroy();
  });

  it('updates room list on 10-second live poll without closing open Passcode or Create Lobby modals, clearing inputs, or stealing focus', async () => {
    vi.useFakeTimers();
    const dom = createFakeDom();
    savePlayerName('Commander Nova');

    let pollCount = 0;
    globalThis.fetch = vi.fn<typeof fetch>(async () => {
      pollCount += 1;
      const rooms: PublicRoomSummary[] = [
        makeRoomSummary({
          roomId: 'locked-1',
          title: 'Secret Scrim',
          hasPasscode: true,
        }),
      ];
      if (pollCount >= 2) {
        rooms.push(
          makeRoomSummary({
            roomId: 'new-room',
            title: 'Freshly Appeared Lobby',
            hasPasscode: false,
          }),
        );
      }
      return new Response(
        JSON.stringify({
          capacity: {
            total: 4,
            inUse: pollCount >= 2 ? 2 : 1,
            available: pollCount >= 2 ? 2 : 3,
            basePort: 8452,
            maxPort: 8455,
          },
          rooms,
          memberships: {},
        } satisfies PublicRoomsListResponse),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const view = new RoomBrowserView(dom.root, {
      initialHostAuthenticated: true,
      onEnterRoom: () => {},
    });
    await flushMicrotasks();

    // Open Passcode modal by clicking Join on locked-1
    const listRegion = dom.rootNode.querySelector('#room-browser-list-region')!;
    const joinBtn = findNodes(
      listRegion,
      (n) => n.tagName === 'BUTTON' && collectAllText(n).trim() === 'Join',
    )[0];
    joinBtn.click();

    const passcodeInput = findNodes(
      dom.body,
      (n) => n.attrs.id === 'passcode-modal-input',
    )[0];
    expect(passcodeInput).toBeTruthy();
    passcodeInput.focus();
    passcodeInput.value = 'my-half-typed-code';
    passcodeInput.dispatch('input');
    expect(dom.getActiveElement()).toBe(passcodeInput);

    // Advance 10s poll
    await vi.advanceTimersByTimeAsync(10_000);
    await flushMicrotasks();

    // Background list updated, modal still open, input value & focus preserved
    expect(collectAllText(listRegion)).toContain('Freshly Appeared Lobby');
    expect(findNodes(dom.body, (n) => n.attrs.role === 'dialog')).toHaveLength(1);
    expect(passcodeInput.value).toBe('my-half-typed-code');
    expect(dom.getActiveElement()).toBe(passcodeInput);

    // Close Passcode modal with Escape -> original Join button was detached by 10s poll,
    // so focus restores to the freshly rendered Join button for locked-1 (still connected)
    dom.dispatchDocumentKey('Escape');
    expect(findNodes(dom.body, (n) => n.attrs.role === 'dialog')).toHaveLength(0);
    expect(joinBtn.isConnected).toBe(false);
    const refreshedJoinBtn = findNodes(
      listRegion,
      (n) => n.attrs['data-room-action-for'] === 'locked-1',
    )[0];
    expect(refreshedJoinBtn).toBeTruthy();
    expect(refreshedJoinBtn.isConnected).toBe(true);
    expect(dom.getActiveElement()).toBe(refreshedJoinBtn);

    // Now test Create Lobby modal: opening moves focus inside the dialog immediately
    const createBtn = dom.rootNode.querySelector('#room-browser-create-lobby-btn')!;
    createBtn.focus();
    createBtn.click();

    const titleInput = findNodes(
      dom.body,
      (n) => n.attrs.id === 'host-room-title',
    )[0];
    expect(titleInput).toBeTruthy();
    expect(dom.getActiveElement()).toBe(titleInput);
    titleInput.value = 'My Friday Night Lobby';
    titleInput.dispatch('input');

    await vi.advanceTimersByTimeAsync(10_000);
    dom.setHiddenAndDispatchVisibility(false);
    await flushMicrotasks();

    expect(findNodes(dom.body, (n) => n.attrs.role === 'dialog')).toHaveLength(1);
    expect(titleInput.value).toBe('My Friday Night Lobby');
    expect(dom.getActiveElement()).toBe(titleInput);

    // Escape closes Create Lobby modal and restores focus to Create lobby trigger
    dom.dispatchDocumentKey('Escape');
    expect(findNodes(dom.body, (n) => n.attrs.role === 'dialog')).toHaveLength(0);
    expect(dom.getActiveElement()).toBe(createBtn);

    view.destroy();
  });

  it('supports host unlock/lock flow and Create Lobby modal with all modes, Standard naming, automatic host identity, and blank-by-default passcode', async () => {
    const dom = createFakeDom();
    savePlayerName('Commander Nova');

    const createdBodies: unknown[] = [];
    globalThis.fetch = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      if (url === '/api/catalog/maps') return Response.json({ maps: [], fetchedAt: 0, source: 'local' });
      if (url === '/api/rooms' && (!init?.method || init.method === 'GET')) {
        return new Response(
          JSON.stringify({
            capacity: { total: 4, inUse: 0, available: 4, basePort: 8452, maxPort: 8455 },
            rooms: [],
            memberships: {},
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === '/api/auth/host') {
        return new Response(
          JSON.stringify({
            ok: true,
            authenticated: true,
            role: 'host',
            downloadsUnlocked: true,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === '/api/auth/logout') {
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === '/api/rooms' && init?.method === 'POST') {
        createdBodies.push(JSON.parse(String(init.body)));
        return new Response(
          JSON.stringify({
            roomId: 'std-open-1',
            hostToken: 'ht-1',
            memberId: 'mem-1',
            state: makeRoomState({ roomId: 'std-open-1', hasPasscode: false }),
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('{}', { status: 404 });
    });

    const entered: string[] = [];
    const view = new RoomBrowserView(dom.root, {
      initialHostAuthenticated: false,
      onEnterRoom: (session) => {
        entered.push(session.roomId);
      },
    });
    await flushMicrotasks();

    // Before unlock: Unlock room creation visible, Create lobby hidden
    const hostAuthBtn = dom.rootNode.querySelector('#room-browser-host-auth-btn')!;
    expect(collectAllText(hostAuthBtn)).toContain('Unlock room creation');
    expect(dom.rootNode.querySelector('#room-browser-create-lobby-btn')).toBeNull();

    // Open Host Unlock modal and verify Escape focus restoration first
    hostAuthBtn.focus();
    hostAuthBtn.click();
    expect(findNodes(dom.body, (n) => n.attrs.role === 'dialog')).toHaveLength(1);
    dom.dispatchDocumentKey('Escape');
    expect(findNodes(dom.body, (n) => n.attrs.role === 'dialog')).toHaveLength(0);
    expect(dom.getActiveElement()).toBe(hostAuthBtn);

    // Re-open and unlock
    hostAuthBtn.click();
    const secretInput = findNodes(
      dom.body,
      (n) => n.attrs.id === 'host-unlock-secret-input',
    )[0];
    const unlockForm = findNodes(
      dom.body,
      (n) => n.attrs.role === 'dialog',
    )[0].querySelectorAll('form')[0] ??
      findNodes(dom.body, (n) => n.tagName === 'FORM')[0];
    secretInput.value = 'top-secret';
    secretInput.dispatch('input');
    unlockForm.dispatch('submit');
    await flushMicrotasks();

    // Unlocked: Lock room creation + Create lobby visible
    expect(
      collectAllText(dom.rootNode.querySelector('#room-browser-host-auth-btn')!),
    ).toContain('Lock room creation');
    const createBtn = dom.rootNode.querySelector('#room-browser-create-lobby-btn')!;
    expect(createBtn).toBeTruthy();

    // Open Create Lobby modal
    createBtn.click();
    const modal = findNodes(dom.body, (n) => n.attrs.role === 'dialog')[0];
    expect(modal).toBeTruthy();

    const modeTabs = findNodes(modal, (n) => !!n.attrs['data-host-mode-tab']);
    expect(modeTabs.map(collectAllText)).toEqual([
      'Standard RTS',
      'MOBA (Rift) 5v5',
      'Tower Defense Co-op / VS',
      'Reverse Tower Defense Co-op / VS',
      'Hell Raptors PvE',
      'Glasswake PvE',
      'Scavenger Siege PvE',
      'Last Toll Campaign',
      'Resume Replay .sdfz',
    ]);
    for (const tab of modeTabs) {
      expect(tab.querySelectorAll('.host-tab-badge')).toHaveLength(1);
    }
    const modalText = collectAllText(modal);
    expect(modalText).not.toContain('New Custom Game');
    expect(modalText).not.toContain('Create Custom Lobby');

    expect(findNodes(modal, (n) => n.attrs.name === 'hostName')).toHaveLength(0);
    const passInput = findNodes(modal, (n) => n.attrs.id === 'host-passcode-input')[0];
    expect(passInput.value).toBe('');

    const title = findNodes(modal, (n) => n.attrs.id === 'host-room-title')[0];
    title.value = 'Friday games';
    title.dispatch('input');
    passInput.value = 'friends';
    passInput.dispatch('input');

    for (const mode of ['moba', 'td', 'rtd', 'siege', 'glasswake', 'scav', 'lasttoll', 'resume', 'custom']) {
      findNodes(modal, (n) => n.attrs['data-host-mode-tab'] === mode)[0].click();
      const controls = findNodes(modal, (n) =>
        n.attrs.id === 'host-room-title' || n.attrs.id === 'host-passcode-input' ||
        n.attrs['aria-label'] === 'Host game type',
      );
      expect(controls.map((n) => n.attrs.id ?? n.attrs['aria-label'])).toEqual([
        'host-room-title', 'host-passcode-input', 'Host game type',
      ]);
      expect(controls[0].value).toBe('Friday games');
      expect(controls[1].value).toBe('friends');
    }
    const stdForm = findNodes(modal, (n) => n.tagName === 'FORM')[0];
    stdForm.dispatch('submit');
    await flushMicrotasks();

    expect(createdBodies).toEqual([
      {
        mode: 'custom',
        title: 'Friday games',
        passcode: 'friends',
        hostName: 'Commander Nova',
      },
    ]);
    expect(entered).toEqual(['std-open-1']);

    // Lock room creation hides Create lobby again
    dom.rootNode.querySelector('#room-browser-host-auth-btn')!.click();
    await flushMicrotasks();
    expect(
      collectAllText(dom.rootNode.querySelector('#room-browser-host-auth-btn')!),
    ).toContain('Unlock room creation');
    expect(dom.rootNode.querySelector('#room-browser-create-lobby-btn')).toBeNull();

    view.destroy();
  });

  it('shows a distinct local cover on every Create Lobby tab and Tower Defense variant', () => {
    const { root, rootNode } = createFakeDom();
    globalThis.fetch = vi.fn(async () => Response.json({ maps: [] }));
    new CreateRoomView(root, {
      initialInviteRoomId: null, initialHostAuthenticated: true, playerName: 'Alice',
      onEnterRoom: vi.fn(),
    });

    const seen = new Set<string>();
    function checkCover(mode: string) {
      const art = rootNode.querySelectorAll('.lobby-cover-art');
      expect(art, mode).toHaveLength(1);
      const { src, alt } = art[0].attrs;
      expect(alt).toBe('');
      expect(src).toMatch(/^\/[a-z0-9-]+\.webp$/);
      expect(seen.has(src), mode).toBe(false);
      seen.add(src);
      const file = readFileSync(new URL(`../public${src}`, import.meta.url));
      expect(file.toString('ascii', 8, 12), src).toBe('WEBP');
    }

    const tabs = findNodes(rootNode, n => !!n.attrs['data-host-mode-tab']);
    for (const tab of tabs) {
      const mode = tab.attrs['data-host-mode-tab'];
      rootNode.querySelector(`[data-host-mode-tab="${mode}"]`)!.click();
      checkCover(mode);
      if (mode === 'td') {
        findNodes(rootNode, n => n.tagName === 'BUTTON' && collectAllText(n).includes('Play Skyfair'))[0].click();
        checkCover('skyfair');
        rootNode.querySelector('[data-td-variant="versus"]')!.click();
        checkCover('versus');
      }
    }
  });

  it('preserves Hell Raptors settings across tabs and submits only the chosen rules', async () => {
    const { root, rootNode } = createFakeDom();
    const modOptions = normalizeSiegeOptions({ siege_preset: 'hard', siege_queens: '17' });
    const state = makeRoomState();
    state.customLobby = { ...state.customLobby!, gameMode: 'siege', modOptions };
    const create = vi.fn<typeof fetch>(async () => new Response(
      JSON.stringify({ roomId: state.roomId, memberId: 'mem-1', hostToken: 'tok', state }),
      { status: 201, headers: { 'Content-Type': 'application/json' } },
    ));
    globalThis.fetch = create;
    const onEnterRoom = vi.fn();
    new CreateRoomView(root, {
      initialInviteRoomId: null,
      initialHostAuthenticated: true,
      playerName: 'Alice',
      onEnterRoom,
    });

    const siegeTab = () => rootNode.querySelector('[data-host-mode-tab="siege"]')!;
    siegeTab().click();
    expect(siegeTab().attrs['aria-selected']).toBe('true');
    expect(rootNode.querySelector('[data-siege-preset="easy"]')!.attrs['aria-pressed']).toBe('true');
    expect(rootNode.querySelector('[data-siege-option="siege_queens"]')!.value).toBe('3');
    rootNode.querySelector('[data-siege-preset="hard"]')!.click();
    const queens = rootNode.querySelector('[data-siege-option="siege_queens"]')!;
    queens.value = '17';
    queens.dispatch('change');
    rootNode.querySelector('[data-host-mode-tab="custom"]')!.click();
    siegeTab().click();
    expect(rootNode.querySelector('[data-siege-option="siege_queens"]')!.value).toBe('17');

    findNodes(root, n => n.tagName === 'FORM')[0].dispatch('submit');
    await flushMicrotasks();
    expect(create).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(create.mock.calls[0][1]?.body))).toEqual({
      mode: 'custom', gameMode: 'siege', hostName: 'Alice', passcode: '', modOptions,
    });
    expect(onEnterRoom).toHaveBeenCalledWith(expect.objectContaining({ roomId: state.roomId }), state);
  });
});

describe('LobbyApp routing, first-visit deep links, and live authority', () => {
  class SilentWebSocket {
    static readonly OPEN = 1;
    readyState = 1;
    addEventListener() {}
    send() {}
    close() {}
  }

  it('opens a signed-in history page with the selected mode and page', async () => {
    const dom = createFakeDom({ hash: '#history?mode=td&page=1' });
    globalThis.fetch = vi.fn<typeof fetch>(async input => {
      if (String(input) === '/api/auth/status') return Response.json({
        accountsEnabled: true, account: { name: 'Ash' }, role: 'none',
      });
      if (String(input) === '/api/history?mode=td&page=1') return Response.json({
        total: 21, pageSize: 20, played: 21, wins: 10, losses: 11, seconds: 1800,
        matches: [{ id: 'mygame', mode: 'td', map: 'Test Field', result: 'win', wave: 19,
          seconds: 72, humans: 1, bots: 0, started: '2026-12-01T00:00:00Z' }],
      });
      throw new Error('Unexpected request');
    });
    const app = new LobbyApp(dom.root);
    try {
      await app.init();
      await flushMicrotasks();
      expect(collectAllText(dom.root)).toContain('Test Field');
      expect(collectAllText(dom.root)).toContain('Page 2 of 2');
      expect(dom.root.querySelector('.history-row')?.getAttribute('href')).toBe('#history/mygame?mode=td&page=1');
    } finally {
      app.destroy();
    }
  });

  it('reports unsaved user input and keeps the warning open until the server confirms activity', async () => {
    const dom = createFakeDom({ pathname: '/room/room-1' });
    const create = document.createElement;
    document.createElement = (tag: string) => {
      const node = create(tag);
      if (tag === 'dialog') Object.assign(node, { showModal() {}, close() {} });
      return node;
    };
    const sent: unknown[] = [];
    const handlers: Record<string, (event: unknown) => void> = {};
    globalThis.WebSocket = class {
      static OPEN = 1;
      readyState = 1;
      addEventListener(type: string, cb: (event: unknown) => void) { handlers[type] = cb; }
      send(data: string) { sent.push(JSON.parse(data)); }
      close() {}
    } as unknown as typeof WebSocket;
    globalThis.fetch = vi.fn<typeof fetch>(async (input) => {
      if (String(input) === '/api/auth/status') return Response.json({
        authenticated: true, role: 'none', downloadsUnlocked: true,
        roomMemberships: { 'room-1': {
          roomId: 'room-1', memberId: 'mem-1', displayName: 'Alice',
          isHost: true, isEditor: false, expiresAt: '2030-01-01T00:00:00Z',
        } },
      });
      if (String(input) === '/api/rooms/room-1') return Response.json({ state: makeRoomState() });
      return Response.json({ maps: [], options: [], sections: [], luaAIs: [], skirmishAIs: [], presets: [], mutators: [], units: [] });
    });
    const app = new LobbyApp(dom.root);
    try {
      await app.init();
      handlers.open({});
      dom.dispatchInput(false);
      expect(sent).toEqual([]);
      dom.dispatchInput(true);
      expect(sent).toEqual([{ type: 'lobby_activity' }]);
      const warning = (remainingMs: number | null) =>
        handlers.message({ data: JSON.stringify({ type: 'afk_warning', remainingMs }) });
      warning(300_000);
      const dialog = dom.body.querySelector('.afk-warning')!;
      expect(collectAllText(dialog)).toContain('5:00');
      dialog.querySelector('.btn-primary')!.click();
      expect(sent).toEqual([{ type: 'lobby_activity' }, { type: 'lobby_activity' }]);
      expect(dom.body.querySelector('.afk-warning')).toBe(dialog);
      warning(null);
      expect(dom.body.querySelector('.afk-warning')).toBeNull();
    } finally {
      app.destroy();
    }
  });

  it.each([undefined, false, true])('shows the lightweight launcher only when enabled (%s)', async enabled => {
    const dom = createFakeDom({ pathname: '/' });
    vi.stubEnv('VITE_DESKTOP_DOWNLOAD_URL', 'https://example.org/desktop');
    globalThis.fetch = vi.fn<typeof fetch>(async input => {
      if (String(input) === '/api/auth/status') return Response.json({
        authenticated: false, role: 'none', downloadsUnlocked: false, showLightweightLauncher: enabled,
      });
      return Response.json({ rooms: [], memberships: {}, capacity: { total: 1, inUse: 0, available: 1 } });
    });
    const app = new LobbyApp(dom.root);
    try {
      await app.init();
      expect(dom.rootNode.querySelector('.header-launcher-group')?.hidden).toBe(!enabled);
      expect(!!dom.rootNode.querySelector('.launcher-download-box')).toBe(!!enabled);
      expect(!!dom.rootNode.querySelector('.launcher-download-links')).toBe(!!enabled);
      expect(collectAllText(dom.rootNode).includes('lightweight launcher')).toBe(!!enabled);
      expect(collectAllText(dom.rootNode)).toContain('launcher for invite links and browser lobbies');
    } finally {
      app.destroy();
      vi.unstubAllEnvs();
    }
  });

  it('always lands in RoomBrowserView on / even when browser has an active room membership', async () => {
    const dom = createFakeDom({ pathname: '/' });
    savePlayerName('Alice');
    globalThis.WebSocket = SilentWebSocket as unknown as typeof WebSocket;

    globalThis.fetch = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url === '/api/auth/status') {
        return new Response(
          JSON.stringify({
            authenticated: true,
            role: 'none',
            downloadsUnlocked: true,
            roomMemberships: {
              'room-old': {
                roomId: 'room-old',
                memberId: 'mem-1',
                displayName: 'Alice',
                isHost: true,
                isEditor: false,
                expiresAt: '2026-12-21T00:00:00.000Z',
              },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === '/api/rooms') {
        return new Response(
          JSON.stringify({
            capacity: { total: 4, inUse: 1, available: 3, basePort: 8452, maxPort: 8455 },
            rooms: [makeRoomSummary({ roomId: 'room-old', title: 'Previous Lobby' })],
            memberships: {
              'room-old': {
                roomId: 'room-old',
                memberId: 'mem-1',
                displayName: 'Alice',
                isHost: true,
                isEditor: false,
                expiresAt: '2026-12-21T00:00:00.000Z',
              },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('{}', { status: 404 });
    });

    const app = new LobbyApp(dom.root);
    await app.init();
    await flushMicrotasks();

    // Still at / in RoomBrowserView, NOT auto-redirected to /room/room-old
    expect(dom.location.pathname).toBe('/');
    expect(dom.rootNode.querySelector('#room-browser-list-region')).toBeTruthy();
    expect(collectAllText(dom.rootNode)).toContain('Rejoin');
    app.destroy();
  });

  it('deep link /room/<id> collects missing name first, enters open room directly, uses STANDARD header badge, and never caches isHost in sessionStorage', async () => {
    const dom = createFakeDom({ pathname: '/room/open-1' });
    globalThis.WebSocket = SilentWebSocket as unknown as typeof WebSocket;

    const joinCalls: unknown[] = [];
    globalThis.fetch = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      if (url === '/api/auth/status') {
        return new Response(
          JSON.stringify({
            authenticated: false,
            role: 'none',
            downloadsUnlocked: false,
            roomMemberships: {},
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === '/api/rooms' && (!init?.method || init.method === 'GET')) {
        return new Response(
          JSON.stringify({
            capacity: { total: 4, inUse: 0, available: 4, basePort: 8452, maxPort: 8455 },
            rooms: [makeRoomSummary({ roomId: 'open-1', hasPasscode: false })],
            memberships: {},
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === '/api/rooms/open-1/join') {
        joinCalls.push(JSON.parse(String(init?.body)));
        return new Response(
          JSON.stringify({
            memberId: 'mem-2',
            joinToken: 'tok-2',
            state: makeRoomState({
              roomId: 'open-1',
              members: [
                {
                  memberId: 'mem-1',
                  displayName: 'HostOne',
                  isHost: true,
                  isEditor: false,
                  ready: false,
                  connected: true,
                  claimedPlayerNum: null,
                },
                {
                  memberId: 'mem-2',
                  displayName: 'Newbie',
                  isHost: false,
                  isEditor: false,
                  ready: false,
                  connected: true,
                  claimedPlayerNum: null,
                },
              ],
            }),
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.startsWith('/api/catalog/') || url === '/api/presets') {
        return new Response(JSON.stringify({ maps: [], options: [], sections: [], luaAIs: [], skirmishAIs: [], presets: [], mutators: [], units: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('{}', { status: 404 });
    });

    const app = new LobbyApp(dom.root);
    await app.init();
    await flushMicrotasks();

    // Must collect player name BEFORE calling join
    expect(joinCalls).toHaveLength(0);
    const nameInput = findNodes(
      dom.body,
      (n) => n.attrs.id === 'player-name-modal-input',
    )[0];
    expect(nameInput).toBeTruthy();
    const form = findNodes(dom.body, (n) => n.tagName === 'FORM')[0];
    nameInput.value = 'Newbie';
    nameInput.dispatch('input');
    form.dispatch('submit');
    await flushMicrotasks();

    expect(joinCalls).toEqual([{ passcode: '', displayName: 'Newbie' }]);
    expect(dom.location.pathname).toBe('/room/open-1');

    // Header shows STANDARD (not CUSTOM LOBBY)
    const modePill = dom.rootNode.querySelector('.header-mode-pill')!;
    expect(modePill.textContent).toBe('STANDARD');

    // No isHost / isEditor authority cached in sessionStorage
    for (let i = 0; i < dom.sessionStorage.length; i += 1) {
      const k = dom.sessionStorage.key(i)!;
      const val = dom.sessionStorage.getItem(k) ?? '';
      expect(val).not.toContain('isHost');
      expect(val).not.toContain('isEditor');
    }

    // Non-host should NOT see Close lobby button
    const closeLobbyBtn = dom.rootNode.querySelector('.header-close-lobby-btn')!;
    expect(closeLobbyBtn.hidden).toBe(true);
    app.destroy();
  });

  it('deep link /room/<id> for passcode-protected room prompts name then Passcode modal, and host Close lobby + Leave work cleanly', async () => {
    const dom = createFakeDom({ pathname: '/room/locked-1' });
    globalThis.WebSocket = SilentWebSocket as unknown as typeof WebSocket;

    const apiLog: string[] = [];
    globalThis.fetch = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      apiLog.push(`${method} ${url}`);
      if (url === '/api/auth/status') {
        return new Response(
          JSON.stringify({
            authenticated: false,
            role: 'none',
            downloadsUnlocked: false,
            roomMemberships: {},
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === '/api/rooms' && method === 'GET') {
        return new Response(
          JSON.stringify({
            capacity: { total: 4, inUse: 0, available: 4, basePort: 8452, maxPort: 8455 },
            rooms: [makeRoomSummary({ roomId: 'locked-1', title: 'Locked Match', hasPasscode: true })],
            memberships: {},
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === '/api/rooms/locked-1/join' && method === 'POST') {
        return new Response(
          JSON.stringify({
            memberId: 'mem-host',
            joinToken: 'tok-host',
            state: makeRoomState({
              roomId: 'locked-1',
              hasPasscode: true,
              matchStatus: 'LIVE',
              members: [
                {
                  memberId: 'mem-host',
                  displayName: 'Captain',
                  isHost: true,
                  isEditor: false,
                  ready: true,
                  connected: true,
                  claimedPlayerNum: null,
                },
              ],
            }),
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === '/api/rooms/locked-1' && method === 'DELETE') {
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.startsWith('/api/catalog/') || url === '/api/presets') {
        return new Response(JSON.stringify({ maps: [], options: [], sections: [], luaAIs: [], skirmishAIs: [], presets: [], mutators: [], units: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('{}', { status: 404 });
    });

    const app = new LobbyApp(dom.root);
    await app.init();
    await flushMicrotasks();

    // 1. Enter player name first
    const nameInput = findNodes(
      dom.body,
      (n) => n.attrs.id === 'player-name-modal-input',
    )[0];
    nameInput.value = 'Captain';
    nameInput.dispatch('input');
    findNodes(dom.body, (n) => n.tagName === 'FORM')[0].dispatch('submit');
    await flushMicrotasks();

    // 2. Passcode modal opens without making a blind 401 join call
    expect(apiLog.filter((l) => l.includes('/join'))).toHaveLength(0);
    const passInput = findNodes(
      dom.body,
      (n) => n.attrs.id === 'passcode-modal-input',
    )[0];
    expect(passInput).toBeTruthy();
    passInput.value = 'secret99';
    passInput.dispatch('input');
    findNodes(dom.body, (n) => n.tagName === 'FORM')[0].dispatch('submit');
    await flushMicrotasks();

    // 3. Host enters room and sees Close lobby button; because match is LIVE, first click asks inline confirmation
    const closeBtn = dom.rootNode.querySelector('.header-close-lobby-btn')!;
    expect(closeBtn.hidden).toBe(false);
    closeBtn.click();
    await flushMicrotasks();
    expect(apiLog).not.toContain('DELETE /api/rooms/locked-1');
    expect(closeBtn.textContent.toLowerCase()).toContain('confirm');

    // Second click confirms and closes lobby, returning to /
    closeBtn.click();
    await flushMicrotasks();
    expect(apiLog).toContain('DELETE /api/rooms/locked-1');
    expect(dom.location.pathname).toBe('/');
    app.destroy();
  });

  it('reloading /room/<id> restores membership via cookie, reflects live host migration, and Leave calls POST /api/rooms/:id/leave', async () => {
    const dom = createFakeDom({ pathname: '/room/room-cookie' });
    savePlayerName('Bob');

    const wsHandlers: Record<string, Array<(ev: unknown) => void>> = {};
    class CapturingWebSocket {
      static readonly OPEN = 1;
      readyState = 1;
      addEventListener(type: string, cb: (ev: unknown) => void) {
        if (!wsHandlers[type]) wsHandlers[type] = [];
        wsHandlers[type].push(cb);
      }
      send() {}
      close() {}
    }
    globalThis.WebSocket = CapturingWebSocket as unknown as typeof WebSocket;

    const apiLog: string[] = [];
    globalThis.fetch = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      apiLog.push(`${method} ${url}`);
      if (url === '/api/auth/status') {
        return new Response(
          JSON.stringify({
            authenticated: true,
            role: 'none',
            downloadsUnlocked: true,
            roomMemberships: {
              'room-cookie': {
                roomId: 'room-cookie',
                memberId: 'mem-bob',
                displayName: 'Bob',
                isHost: false,
                isEditor: false,
                expiresAt: '2026-12-21T00:00:00.000Z',
              },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === '/api/rooms/room-cookie' && method === 'GET') {
        return new Response(
          JSON.stringify({
            state: makeRoomState({
              roomId: 'room-cookie',
              members: [
                {
                  memberId: 'mem-alice',
                  displayName: 'Alice',
                  isHost: true,
                  isEditor: false,
                  ready: false,
                  connected: true,
                  claimedPlayerNum: null,
                },
                {
                  memberId: 'mem-bob',
                  displayName: 'Bob',
                  isHost: false,
                  isEditor: false,
                  ready: false,
                  connected: true,
                  claimedPlayerNum: null,
                },
              ],
            }),
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === '/api/rooms/room-cookie/leave' && method === 'POST') {
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === '/api/rooms' && method === 'GET') {
        return new Response(
          JSON.stringify({
            capacity: { total: 4, inUse: 0, available: 4, basePort: 8452, maxPort: 8455 },
            rooms: [],
            memberships: {},
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.startsWith('/api/catalog/') || url === '/api/presets') {
        return new Response(JSON.stringify({ maps: [], options: [], sections: [], luaAIs: [], skirmishAIs: [], presets: [], mutators: [], units: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('{}', { status: 404 });
    });

    const app = new LobbyApp(dom.root);
    await app.init();
    await flushMicrotasks();

    // Restored directly into room-cookie via cookie without prompting passcode
    expect(apiLog).toContain('GET /api/rooms/room-cookie');
    expect(dom.location.pathname).toBe('/room/room-cookie');

    const closeBtn = dom.rootNode.querySelector('.header-close-lobby-btn')!;
    expect(closeBtn.hidden).toBe(true);

    // Simulate live host migration to mem-bob via WS room_state push
    const migratedState = makeRoomState({
      roomId: 'room-cookie',
      members: [
        {
          memberId: 'mem-bob',
          displayName: 'Bob',
          isHost: true,
          isEditor: false,
          ready: false,
          connected: true,
          claimedPlayerNum: null,
        },
      ],
    });
    for (const cb of wsHandlers.message ?? []) {
      cb({ data: JSON.stringify({ type: 'room_state', state: migratedState }) });
    }
    expect(closeBtn.hidden).toBe(false);

    const guide = dom.rootNode.querySelector('.room-guide-link')!;
    expect(guide.hidden).toBe(false);
    expect(guide.getAttribute('href')).toBe('/#guide');
    expect(guide.getAttribute('target')).toBe('_blank');

    // Click Leave -> calls POST /api/rooms/room-cookie/leave and returns to /
    const leaveBtn = dom.rootNode.querySelector('.header-leave-btn')!;
    leaveBtn.click();
    await flushMicrotasks();

    await vi.waitFor(() => expect(dom.rootNode.querySelector('.room-browser-main-grid')).not.toBeNull());
    expect(guide.hidden).toBe(true);
    expect(apiLog).toContain('POST /api/rooms/room-cookie/leave');
    expect(dom.location.pathname).toBe('/');
    app.destroy();
  });

  it('preserves saved room token across navigating to / and clicking Rejoin so Launch BAR keeps a valid token', async () => {
    const dom = createFakeDom({ pathname: '/room/rejoin-1' });
    savePlayerName('Commander');

    const wsUrls: string[] = [];
    class UrlCapturingWebSocket {
      static readonly OPEN = 1;
      readyState = 1;
      constructor(url: string) {
        wsUrls.push(url);
      }
      addEventListener() {}
      send() {}
      close() {}
    }
    globalThis.WebSocket = UrlCapturingWebSocket as unknown as typeof WebSocket;

    const liveState = makeRoomState({
      roomId: 'rejoin-1',
      title: 'Token Check Lobby',
      matchStatus: 'LIVE',
      slots: [
        {
          playerNum: 0,
          originalName: 'Commander',
          teamId: 0,
          allyTeamId: 0,
          originalStatus: 'active',
          lastCommandFrame: null,
          mode: 'human',
          claimedByMemberId: 'mem-cmdr',
          claimedByName: 'Commander',
        },
      ],
      members: [
        {
          memberId: 'mem-cmdr',
          displayName: 'Commander',
          isHost: true,
          isEditor: false,
          ready: true,
          connected: true,
          claimedPlayerNum: 0,
        },
      ],
    });

    let joinedYet = false;
    globalThis.fetch = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (url === '/api/auth/status') {
        return new Response(
          JSON.stringify({
            authenticated: joinedYet,
            role: 'none',
            downloadsUnlocked: joinedYet,
            roomMemberships: joinedYet
              ? {
                  'rejoin-1': {
                    roomId: 'rejoin-1',
                    memberId: 'mem-cmdr',
                    displayName: 'Commander',
                    isHost: true,
                    isEditor: false,
                    expiresAt: '2026-12-21T00:00:00.000Z',
                  },
                }
              : {},
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === '/api/rooms' && method === 'GET') {
        return new Response(
          JSON.stringify({
            capacity: { total: 4, inUse: 1, available: 3, basePort: 8452, maxPort: 8455 },
            rooms: [makeRoomSummary({ roomId: 'rejoin-1', title: 'Token Check Lobby' })],
            memberships: joinedYet
              ? {
                  'rejoin-1': {
                    roomId: 'rejoin-1',
                    memberId: 'mem-cmdr',
                    displayName: 'Commander',
                    isHost: true,
                    isEditor: false,
                    expiresAt: '2026-12-21T00:00:00.000Z',
                  },
                }
              : {},
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === '/api/rooms/rejoin-1/join' && method === 'POST') {
        joinedYet = true;
        return new Response(
          JSON.stringify({
            memberId: 'mem-cmdr',
            joinToken: 'secret-launch-tok-42',
            state: liveState,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === '/api/rooms/rejoin-1' && method === 'GET') {
        return new Response(JSON.stringify({ state: liveState }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.startsWith('/api/catalog/') || url === '/api/presets') {
        return new Response(
          JSON.stringify({
            maps: [],
            options: [],
            sections: [],
            luaAIs: [],
            skirmishAIs: [],
            presets: [],
            mutators: [],
            units: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('{}', { status: 404 });
    });

    // 1. Initial join via deep link receives joinToken 'secret-launch-tok-42'
    const app = new LobbyApp(dom.root);
    try {
      await app.init();
      await flushRealTimers();

      expect(dom.location.pathname).toBe('/room/rejoin-1');
      expect(wsUrls.at(-1)).toContain('token=secret-launch-tok-42');

      // 2. Navigate back to / via header brand click
      const brandBlock = dom.rootNode.querySelector('.brand-block')!;
      brandBlock.click();
      await flushRealTimers();

      expect(dom.location.pathname).toBe('/');
      const rejoinBtn = findNodes(
        dom.rootNode,
        (n) => n.attrs['data-room-action'] === 'rejoin',
      )[0];
      expect(rejoinBtn).toBeTruthy();

      // 3. Click Rejoin -> hydrates saved token from sessionStorage
      rejoinBtn.click();
      await flushRealTimers();

      expect(dom.location.pathname).toBe('/room/rejoin-1');
      expect(wsUrls.at(-1)).toContain('token=secret-launch-tok-42');

      // Verify LaunchPanel launch link carries the non-empty saved token
      const launchLinks = findNodes(
        dom.rootNode,
        (n) =>
          n.tagName === 'A' &&
          typeof n.attrs.href === 'string' &&
          n.attrs.href.startsWith('within-reason://'),
      );
      expect(launchLinks.length).toBeGreaterThan(0);
      expect(launchLinks[0].attrs.href).toContain('token=secret-launch-tok-42');
    } finally {
      app.destroy();
    }
  });

  it('ignores server WS 1000 ROOM_CLOSED while host Close lobby DELETE is in flight so RoomBrowser mounts once without warning banner', async () => {
    const dom = createFakeDom({ pathname: '/room/host-close-1' });
    savePlayerName('HostCap');

    const wsHandlers: Record<string, Array<(ev: unknown) => void>> = {};
    class RaceWebSocket {
      static readonly OPEN = 1;
      readyState = 1;
      addEventListener(type: string, cb: (ev: unknown) => void) {
        if (!wsHandlers[type]) wsHandlers[type] = [];
        wsHandlers[type].push(cb);
      }
      send() {}
      close() {}
    }
    globalThis.WebSocket = RaceWebSocket as unknown as typeof WebSocket;

    let resolveDelete!: (res: Response) => void;
    let publicRoomsFetchCount = 0;

    globalThis.fetch = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (url === '/api/auth/status') {
        return new Response(
          JSON.stringify({
            authenticated: true,
            role: 'host',
            downloadsUnlocked: true,
            roomMemberships: {
              'host-close-1': {
                roomId: 'host-close-1',
                memberId: 'mem-host',
                displayName: 'HostCap',
                isHost: true,
                isEditor: false,
                expiresAt: '2026-12-21T00:00:00.000Z',
              },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === '/api/rooms/host-close-1' && method === 'GET') {
        return new Response(
          JSON.stringify({
            state: makeRoomState({
              roomId: 'host-close-1',
              matchStatus: 'IDLE',
              members: [
                {
                  memberId: 'mem-host',
                  displayName: 'HostCap',
                  isHost: true,
                  isEditor: false,
                  ready: false,
                  connected: true,
                  claimedPlayerNum: null,
                },
              ],
            }),
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === '/api/rooms/host-close-1' && method === 'DELETE') {
        return new Promise<Response>((resolve) => {
          resolveDelete = resolve;
        });
      }
      if (url === '/api/rooms' && method === 'GET') {
        publicRoomsFetchCount += 1;
        return new Response(
          JSON.stringify({
            capacity: { total: 4, inUse: 0, available: 4, basePort: 8452, maxPort: 8455 },
            rooms: [],
            memberships: {},
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.startsWith('/api/catalog/') || url === '/api/presets') {
        return new Response(
          JSON.stringify({
            maps: [],
            options: [],
            sections: [],
            luaAIs: [],
            skirmishAIs: [],
            presets: [],
            mutators: [],
            units: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('{}', { status: 404 });
    });

    const app = new LobbyApp(dom.root);
    try {
      await app.init();
      await flushRealTimers();

      const closeBtn = dom.rootNode.querySelector('.header-close-lobby-btn')!;
      expect(closeBtn.hidden).toBe(false);

      // Click Close lobby -> DELETE /api/rooms/host-close-1 is in flight
      closeBtn.click();
      await Promise.resolve();

      // Server sends WS close 1000 ('Lobby closed by host') BEFORE DELETE resolves
      for (const cb of wsHandlers.close ?? []) {
        cb({ code: 1000, reason: 'Lobby closed by host' });
      }
      await flushRealTimers();

      // Must NOT have prematurely mounted RoomBrowserView or fetched /api/rooms yet
      expect(publicRoomsFetchCount).toBe(0);

      // Now HTTP DELETE resolves
      resolveDelete(
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
      await flushRealTimers();

      // RoomBrowser mounted exactly once with zero warning notice banner
      expect(dom.location.pathname).toBe('/');
      expect(publicRoomsFetchCount).toBe(1);
      const noticeRegion = dom.rootNode.querySelector('#room-browser-notice-region')!;
      expect(collectAllText(noticeRegion).trim()).toBe('');
    } finally {
      app.destroy();
    }
  });

  it('removes window route listeners on destroy() and prevents duplicate Leave requests on rapid double-click', async () => {
    const dom = createFakeDom({ pathname: '/room/leave-guard-1' });
    savePlayerName('Bob');
    globalThis.WebSocket = SilentWebSocket as unknown as typeof WebSocket;

    let leaveCalls = 0;
    let resolveLeave!: (res: Response) => void;
    let authStatusCallsAfterDestroy = 0;
    let destroyedYet = false;

    globalThis.fetch = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (destroyedYet) {
        authStatusCallsAfterDestroy += 1;
      }
      if (url === '/api/auth/status') {
        return new Response(
          JSON.stringify({
            authenticated: true,
            role: 'none',
            downloadsUnlocked: true,
            roomMemberships: {
              'leave-guard-1': {
                roomId: 'leave-guard-1',
                memberId: 'mem-bob',
                displayName: 'Bob',
                isHost: false,
                isEditor: false,
                expiresAt: '2026-12-21T00:00:00.000Z',
              },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === '/api/rooms/leave-guard-1' && method === 'GET') {
        return new Response(
          JSON.stringify({
            state: makeRoomState({
              roomId: 'leave-guard-1',
              members: [
                {
                  memberId: 'mem-bob',
                  displayName: 'Bob',
                  isHost: false,
                  isEditor: false,
                  ready: false,
                  connected: true,
                  claimedPlayerNum: null,
                },
              ],
            }),
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === '/api/rooms/leave-guard-1/leave' && method === 'POST') {
        leaveCalls += 1;
        return new Promise<Response>((resolve) => {
          resolveLeave = resolve;
        });
      }
      if (url === '/api/rooms' && method === 'GET') {
        return new Response(
          JSON.stringify({
            capacity: { total: 4, inUse: 0, available: 4, basePort: 8452, maxPort: 8455 },
            rooms: [],
            memberships: {},
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.startsWith('/api/catalog/') || url === '/api/presets') {
        return new Response(
          JSON.stringify({
            maps: [],
            options: [],
            sections: [],
            luaAIs: [],
            skirmishAIs: [],
            presets: [],
            mutators: [],
            units: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('{}', { status: 404 });
    });

    const app = new LobbyApp(dom.root);
    try {
      await app.init();
      await flushRealTimers();

      expect(dom.getWindowListenerCount('hashchange')).toBe(1);
      expect(dom.getWindowListenerCount('popstate')).toBe(1);

      const leaveBtn = dom.rootNode.querySelector('.header-leave-btn')!;
      // Rapid double-click Leave while first POST is in flight
      leaveBtn.click();
      expect(leaveBtn.disabled).toBe(true);
      leaveBtn.click();
      await Promise.resolve();
      expect(leaveCalls).toBe(1);

      resolveLeave(
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
      await flushRealTimers();
      expect(dom.location.pathname).toBe('/');
      expect(leaveBtn.disabled).toBe(false);

      // destroy() removes window route listeners so subsequent hashchange/popstate do nothing
      app.destroy();
      destroyedYet = true;
      expect(dom.getWindowListenerCount('hashchange')).toBe(0);
      expect(dom.getWindowListenerCount('popstate')).toBe(0);

      dom.location.hash = '#admin';
      dom.dispatchWindowEvent('hashchange');
      dom.dispatchWindowEvent('popstate');
      await flushRealTimers();
      expect(authStatusCallsAfterDestroy).toBe(0);
    } finally {
      app.destroy();
    }
  });

  it('renders the What’s New changelog panel beside Active Lobbies with minute-precision timestamps', async () => {
    const dom = createFakeDom();
    savePlayerName('CommanderAlex');
    vi.stubGlobal('fetch', async () =>
      new Response(
        JSON.stringify({
          capacity: { total: 2, inUse: 0, available: 2, basePort: 8452, maxPort: 8453 },
          rooms: [],
          memberships: {},
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const view = new RoomBrowserView(dom.root, {
      onEnterRoom: () => {},
    });
    try {
      await flushRealTimers();

      expect(dom.rootNode.querySelector('.guide-link')?.getAttribute('href')).toBe('/#guide');
      const grid = dom.rootNode.querySelector('.room-browser-main-grid');
      expect(grid).not.toBeNull();

      const lobbiesSection = grid?.querySelector('.room-browser-panel');
      expect(lobbiesSection?.getAttribute('aria-labelledby')).toBe('room-browser-heading');

      const changelogAside = grid?.querySelector('.changelog-panel');
      expect(changelogAside?.tagName).toBe('ASIDE');
      expect(changelogAside?.getAttribute('aria-labelledby')).toBe('changelog-heading');

      const heading = changelogAside?.querySelector('#changelog-heading');
      expect(heading?.tagName).toBe('H2');
      expect(heading?.textContent).toBe("What's New");

      const entries = findNodes(
        changelogAside,
        (n) => n.tagName === 'ARTICLE' && n.classList.contains('changelog-entry'),
      );
      expect(entries.length).toBeGreaterThanOrEqual(10);

      const firstEntry = entries[0];
      const entryTitle = findNodes(firstEntry, (n) => n.tagName === 'H3')[0];
      expect(entryTitle?.textContent.trim().length).toBeGreaterThan(0);

      const timeEl = findNodes(firstEntry, (n) => n.tagName === 'TIME')[0];
      expect(timeEl?.getAttribute('datetime')).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}Z$/);
      expect(timeEl?.getAttribute('title')).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC$/);
      expect(timeEl?.textContent).not.toMatch(/:\d{2}:\d{2}/);

      const bullets = findNodes(firstEntry, (n) => n.tagName === 'LI');
      expect(bullets.length).toBeGreaterThan(0);
    } finally {
      view.destroy();
    }
  });

  it('leads with features and keeps every other note in a closed category', () => {
    createFakeDom();
    const categories = ['fix', 'balance', 'feature', 'feature', 'feature', 'feature'];
    const entries = parseChangelogMarkdown(categories.map((category, i) =>
      `## 2026-12-20 12:0${6 - i} UTC — Update ${i}\n<!-- ${category} -->\n- Note`
    ).join('\n'));
    const panel = buildChangelogPanel(entries);
    const highlights = panel.querySelector('.changelog-highlights');
    const titles = findNodes(highlights, n => n.tagName === 'H3');
    expect(titles.map(n => n.textContent)).toEqual(['Update 2', 'Update 3', 'Update 4']);
    const groups = findNodes(panel, n => n.classList.contains('changelog-group'));
    expect(groups.map(group => group.querySelector('.changelog-entry-title')?.textContent))
      .toEqual(['Update 5', 'Update 1', 'Update 0']);
    expect(groups.every(group => group.getAttribute('open') === null)).toBe(true);
    expect(findNodes(panel, n => n.getAttribute('open') === '')).toHaveLength(1);
  });

  it('renders a calm empty state when buildChangelogPanel receives no entries', () => {
    createFakeDom();
    const panel = buildChangelogPanel([]);
    expect(panel.tagName).toBe('ASIDE');
    expect(collectAllText(panel)).toContain('No updates posted yet.');
  });
});

it('filters match history by Hell Raptors and keeps the mode in match links', async () => {
  const dom = createFakeDom();
  const { renderHistory } = await import('../src/components/MatchHistory.js');
  globalThis.fetch = vi.fn<typeof fetch>(async () => Response.json({
    total: 1, played: 1, wins: 1, losses: 0, seconds: 3000, pageSize: 25,
    matches: [{
      id: 'siege-1', map: 'Field', mode: 'siege', game: 'siege', started: '2026-12-01T00:00:00Z',
      result: 'win', seconds: 3000, humans: 1, bots: 1, difficulty: 'evolving',
    }],
  }));
  await renderHistory(dom.root, '#history?mode=siege');
  expect(globalThis.fetch).toHaveBeenCalledWith('/api/history?mode=siege&page=0');
  const tab = findNodes(dom.root, n => n.attrs.href === '#history?mode=siege')[0];
  expect(tab.textContent).toBe('Hell Raptors');
  expect(tab.attrs['aria-current']).toBe('page');
  const row = findNodes(dom.root, n => n.attrs.href === '#history/siege-1?mode=siege&page=0')[0];
  expect(collectAllText(row)).toContain('Hell Raptors · Evolving');
});

it('sorts the tower breakdown by raw efficiency in both directions with missing data last', async () => {
  const dom = createFakeDom();
  document.createDocumentFragment = () => document.createElement('div') as unknown as DocumentFragment;
  const { renderHistory } = await import('../src/components/MatchHistory.js');
  globalThis.fetch = vi.fn<typeof fetch>(async () => Response.json({
    map: 'Field', mode: 'td', game: 'td', started: '2026-12-01T00:00:00Z',
    players: [], lanes: [], units: [], waves: [],
    towers: [
      { type: 'Flak', damagePerMetalWave: null },
      { type: 'Laser', damagePerMetalWave: 2.001 },
      { type: 'Plasma', damagePerMetalWave: 2.004 },
      { type: 'Beam', damagePerMetalWave: 10 },
    ],
  }));
  await renderHistory(dom.root, '#history/game');
  const button = (title: string) => findNodes(dom.root, n => n.tagName === 'BUTTON' && n.textContent === title)[0];
  const order = () => findNodes(dom.root, n => n.tagName === 'TBODY')[0].children.map(row => row.children[0].textContent);
  const rate = button('DMG / Metal / Wave');
  rate.click();
  expect(order()).toEqual(['Beam', 'Plasma', 'Laser', 'Flak']);
  expect(rate.parentNode?.getAttribute('aria-sort')).toBe('descending');
  rate.click();
  expect(order()).toEqual(['Laser', 'Plasma', 'Beam', 'Flak']);
  button('Tower').click();
  expect(order()).toEqual(['Beam', 'Flak', 'Laser', 'Plasma']);
  expect(rate.parentNode?.getAttribute('aria-sort')).toBeNull();
});

it('requires explicit selection and confirmation before linking a historical player slot', async () => {
  createFakeDom();
  const { historyReview } = await import('../src/components/HistoryReview.js');
  const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
  window.confirm = confirm;
  const writes: unknown[] = [];
  globalThis.fetch = vi.fn<typeof fetch>(async (path, init) => {
    expect(path).toBe('/api/admin/accounts/target/history');
    const body = JSON.parse(String(init?.body));
    if (body.selected) {
      writes.push(body.selected);
      return Response.json({ changed: 1 });
    }
    return Response.json({ rows: [1, 2].map(slot => ({
      participant: slot, slot, match: 'past', name: 'Echo', map: 'Field',
      started: '2026-12-20', seconds: 100, mode: 'td', imported: 1,
    })), more: false });
  });
  const panel = historyReview({ name: 'Echo', id: 'target', email: 'test@example.org', can_host: false, admin: false });
  const button = (label: string) => findNodes(panel, n => n.tagName === 'BUTTON' && n.textContent.startsWith(label))[0] as unknown as HTMLButtonElement;
  button('Find past games').onclick!(new Event('click') as PointerEvent);
  await flushMicrotasks();
  const apply = button('Link selected');
  expect(apply.disabled).toBe(true);
  const slot = findNodes(panel, n => n.attrs.type === 'checkbox')[1] as unknown as HTMLInputElement;
  slot.checked = true;
  slot.onchange!(new Event('change'));
  expect(apply.disabled).toBe(false);
  await apply.onclick!(new Event('click') as PointerEvent);
  expect(writes).toEqual([]);
  await apply.onclick!(new Event('click') as PointerEvent);
  expect(writes).toEqual([[{ participant: 2, match: 'past' }]]);
  expect(collectAllText(panel)).toContain('Linked 1');
});
