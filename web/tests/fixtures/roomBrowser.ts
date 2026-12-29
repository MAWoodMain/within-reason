import { afterEach, vi } from 'vitest';
import { type PublicRoomSummary, type RoomState } from '@within-reason/shared';

export interface FakeNode {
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

export function findNodes(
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

export function collectAllText(node: unknown): string {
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

export function createFakeDom(options?: { pathname?: string; hash?: string }) {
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

export function makeRoomSummary(overrides: Partial<PublicRoomSummary> = {}): PublicRoomSummary {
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

export function makeRoomState(overrides: Partial<RoomState> = {}): RoomState {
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

export async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 12; i += 1) {
    await Promise.resolve();
  }
}

export async function flushRealTimers(): Promise<void> {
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
