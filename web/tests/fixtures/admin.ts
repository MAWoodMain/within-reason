import { afterEach, vi } from 'vitest';
import type { LastCompletedMatchSummary, RoomState } from '@within-reason/shared';

export interface FakeNode {
  tagName: string;
  className: string;
  textContent: string;
  value: string;
  checked: boolean;
  selected: boolean;
  disabled: boolean;
  hidden: boolean;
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
  addEventListener: (type: string, cb: (event?: unknown) => void) => void;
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

export function collectText(node: FakeNode): string {
  const own = node.tagName === '#TEXT' ? node.textContent : node.textContent;
  const childText = node.children.map((c) => collectText(c)).join(' ');
  return [own, childText].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
}

export function createFakeDom(): {
  root: HTMLElement;
  body: FakeNode;
  storageMap: Map<string, string>;
  clipboardMock: ReturnType<typeof vi.fn>;
} {
  function makeNode(tagName: string): FakeNode {
    const node: FakeNode = {
      tagName: tagName.toUpperCase(),
      className: '',
      textContent: '',
      value: '',
      checked: false,
      selected: false,
      disabled: false,
      hidden: false,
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
        if (k === 'checked') this.checked = true;
        if (k === 'value') this.value = v;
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
      remove() {
        if (!this.parentNode) return;
        this.parentNode.children = this.parentNode.children.filter(
          (c) => c !== this,
        );
        this.parentNode = null;
      },
      querySelector(selector: string) {
        return this.querySelectorAll(selector)[0] ?? null;
      },
      querySelectorAll(selector: string) {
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
        return findNodes(
          this,
          (n) => n.tagName.toLowerCase() === selector.toLowerCase(),
        );
      },
      focus() {},
      select() {},
      addEventListener(type: string, cb: (event?: unknown) => void) {
        if (!this.listeners[type]) this.listeners[type] = [];
        this.listeners[type].push(cb);
      },
      click() {
        if (this.disabled || 'disabled' in this.attrs) return;
        for (const cb of this.listeners.click ?? []) {
          cb({
            preventDefault() {},
            stopPropagation() {},
            target: this,
          });
        }
      },
      dispatch(type: string, event?: unknown) {
        if (this.disabled || 'disabled' in this.attrs) return;
        for (const cb of this.listeners[type] ?? []) {
          cb(
            event ?? {
              preventDefault() {},
              stopPropagation() {},
              target: this,
            },
          );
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
  const body = makeNode('body');
  const storageMap = new Map<string, string>();
  const clipboardMock = vi.fn(async () => {});

  globalThis.document = {
    body: body as unknown as HTMLElement,
    activeElement: null,
    createElement: (tag: string) => makeNode(tag) as unknown as HTMLElement,
    createTextNode: (text: string) => makeTextNode(text) as unknown as Text,
    getElementById: () => null,
    execCommand: () => true,
  } as unknown as Document;

  globalThis.window = {
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
    sessionStorage: {
      getItem: (k: string) => storageMap.get(k) ?? null,
      setItem: (k: string, v: string) => {
        storageMap.set(k, v);
      },
      removeItem: (k: string) => {
        storageMap.delete(k);
      },
    },
  } as unknown as Window & typeof globalThis;

  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      clipboard: {
        writeText: clipboardMock,
      },
    },
  });

  return {
    root: rootNode as unknown as HTMLElement,
    body,
    storageMap,
    clipboardMock,
  };
}

const originalFetch = globalThis.fetch;
const originalDocument = globalThis.document;
const originalWindow = globalThis.window;
const originalNavigatorDescriptor = Object.getOwnPropertyDescriptor(
  globalThis,
  'navigator',
);

afterEach(() => {
  globalThis.fetch = originalFetch;
  globalThis.document = originalDocument;
  globalThis.window = originalWindow;
  if (originalNavigatorDescriptor) {
    Object.defineProperty(globalThis, 'navigator', originalNavigatorDescriptor);
  }
  vi.restoreAllMocks();
});

export function makeRoomState(
  lastCompletedMatch: LastCompletedMatchSummary | null = null,
): RoomState {
  return {
    roomId: 'room-1',
    title: 'Test Room',
    mode: 'custom',
    createdAt: '2026-12-20T12:00:00.000Z',
    hasPasscode: true,
    replay: null,
    targetFrame: 0,
    maxAIsPerWorker: 4,
    slots: [],
    members: [
      {
        memberId: 'm1',
        displayName: 'Alice',
        isHost: true,
        isEditor: false,
        ready: false,
        connected: true,
        claimedPlayerNum: 0,
      },
    ],
    matchStatus: 'IDLE',
    lastCompletedMatch,
  };
}

export function makeSummary(
  overrides: Partial<LastCompletedMatchSummary> = {},
): LastCompletedMatchSummary {
  const future = new Date(Date.now() + 10 * 60_000).toISOString();
  return {
    matchId: 'match-td-1',
    roomId: 'room-1',
    gameMode: 'td',
    mapName: 'Full Metal Plate 1.7',
    durationSec: 754,
    endedAt: new Date(Date.now() - 5 * 60_000).toISOString(),
    interviewExpiresAt: future,
    outcomeSummary: 'Wave 19 DEFEAT',
    builtTowers: ['zzz_td_twr_llt', 'zzz_td_twr_hlt'],
    maxWave: 19,
    reports: [
      {
        reportId: 'r-alice-1',
        reportSeq: 1,
        category: 'balance',
        note: 'Wave 19 armored leaked',
        playerName: 'Alice',
        approxGameSec: 420,
        gameFrame: 12600,
      },
      {
        reportId: 'r-bob-2',
        reportSeq: 2,
        category: 'bug',
        note: 'Bob ping',
        playerName: 'Bob',
        approxGameSec: 500,
        gameFrame: 15000,
      },
    ],
    ...overrides,
  };
}

export async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
}
