import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  TD_BUILTIN_TOWERS,
  TD_DEFAULT_MOD_OPTIONS,
  TD_DIFFICULTIES,
  TD_DOMAINS,
  TD_LAYOUTS,
  TD_MAP_NAME,
  tdMapForLayout,
  TD_PREP_MODES,
  TD_TOWER_CATEGORIES,
  TD_VERSUS_LOCKED_OPTIONS,
  TD_WAVE_PRESETS,
  type BarMutatorCatalogEntry,
  type BarMutatorUnitSummary,
  type RoomState,
} from '@within-reason/shared';

import { CreateRoomView } from '../src/components/CreateRoom.js';
import { MapAndBoxesPanel } from '../src/components/MapAndBoxesPanel.js';
import { ModOptionsPanel } from '../src/components/ModOptionsPanel.js';
import { RosterBoard } from '../src/components/RosterBoard.js';
import { isTdRoom } from '../src/customLobbyLogic.js';

interface FakeNode {
  tagName: string;
  className: string;
  textContent: string;
  value: string;
  checked: boolean;
  selected: boolean;
  open: boolean;
  disabled?: boolean;
  hidden?: boolean;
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
  setSelectionRange: () => void;
  addEventListener: (type: string, cb: (event?: unknown) => void) => void;
  click: () => void;
  dispatch: (type: string, event?: unknown) => void;
}

function createFakeDom(): {
  root: HTMLElement;
  body: FakeNode;
  dispatchDocumentKey: (key: string) => void;
} {
  function makeNode(tagName: string): FakeNode {
    const node: FakeNode = {
      tagName: tagName.toUpperCase(),
      className: '',
      textContent: '',
      value: '',
      checked: false,
      selected: false,
      open: false,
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
        return [];
      },
      focus() {},
      setSelectionRange() {},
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
      dispatch(type: string, event?: unknown) {
        if ('disabled' in this.attrs) return;
        for (const cb of this.listeners[type] ?? []) {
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

  const rootNode = makeNode('div');
  const body = makeNode('body');
  const docListeners: Record<string, Array<(event?: unknown) => void>> = {};

  globalThis.document = {
    body: body as unknown as HTMLElement,
    activeElement: null,
    createElement: (tag: string) => makeNode(tag) as unknown as HTMLElement,
    createElementNS: (_ns: string, tag: string) =>
      makeNode(tag) as unknown as SVGElement,
    createTextNode: (text: string) => makeTextNode(text) as unknown as Text,
    getElementById: (id: string) =>
      (findNodes(rootNode, (n) => n.attrs.id === id)[0] ??
        findNodes(body, (n) => n.attrs.id === id)[0] ??
        null) as unknown as HTMLElement | null,
    addEventListener: (type: string, cb: (event?: unknown) => void) => {
      if (!docListeners[type]) docListeners[type] = [];
      docListeners[type].push(cb);
    },
    removeEventListener: (type: string, cb: (event?: unknown) => void) => {
      if (!docListeners[type]) return;
      docListeners[type] = docListeners[type].filter((fn) => fn !== cb);
    },
  } as unknown as Document;

  globalThis.window = {
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
    requestAnimationFrame: (cb: FrameRequestCallback) => {
      cb(0);
      return 0;
    },
  } as unknown as Window & typeof globalThis;

  return {
    root: rootNode as unknown as HTMLElement,
    body,
    dispatchDocumentKey: (key: string) => {
      for (const cb of [...(docListeners.keydown ?? [])]) {
        cb({ key, preventDefault() {} });
      }
    },
  };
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

function mockJsonFetch(status: number, body: unknown) {
  const spy = vi.fn<typeof fetch>(async () => {
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });
  });
  globalThis.fetch = spy;
  return spy;
}

function makeTdState(
  overrides: Partial<RoomState> = {},
  modOptions: Record<string, string> = {},
  customOverrides: Partial<NonNullable<RoomState['customLobby']>> = {},
): RoomState {
  return {
    roomId: 'td-room-1',
    title: 'Co-op Tower Defense',
    mode: 'custom',
    createdAt: '2026-12-20T00:00:00.000Z',
    hasPasscode: true,
    replay: null,
    targetFrame: 0,
    maxAIsPerWorker: 24,
    slots: [],
    members: [],
    matchStatus: 'IDLE',
    customLobby: {
      title: 'Co-op Tower Defense',
      engineVersion: '2026',
      gameType: 'Beyond All Reason',
      gameMode: 'td',
      mapName: TD_MAP_NAME,
      startPosType: 0,
      isFfa: false,
      allyTeams: [
        {
          allyTeamId: 0,
          name: 'Defenders (Co-op)',
          startBox: { left: 0.2, top: 0.2, right: 0.8, bottom: 0.8 },
        },
      ],
      startBoxPresetIndex: null,
      modOptions: {
        ...TD_DEFAULT_MOD_OPTIONS,
        ...modOptions,
      },
      mapOptions: {},
      ...customOverrides,
    },
    ...overrides,
  };
}

const originalFetch = globalThis.fetch;
const originalDocument = globalThis.document;
const originalWindow = globalThis.window;

afterEach(() => {
  globalThis.fetch = originalFetch;
  globalThis.document = originalDocument;
  globalThis.window = originalWindow;
  vi.restoreAllMocks();
});

describe('Tower Defense Web Lobby UI', () => {
  it.each([false, true])('creates Versus with fixed rules and sabotage set to %s', async (allowSabotage) => {
    const { root } = createFakeDom();
    const fetchSpy = mockJsonFetch(201, {
      roomId: 'td-versus', hostToken: 'tok', memberId: 'mem', state: makeTdState(),
    });
    new CreateRoomView(root, {
      initialInviteRoomId: null,
      initialHostAuthenticated: true,
      onEnterRoom: () => {},
    });
    findNodes(root, (node) => node.attrs['data-host-mode-tab'] === 'td')[0].click();
    const variant = (mode: string) =>
      findNodes(root, (node) => node.attrs['data-td-variant'] === mode)[0];
    expect(variant('coop').attrs['aria-pressed']).toBe('true');
    expect(variant('versus').attrs.type).toBe('button');
    variant('versus').click();
    expect(variant('versus').attrs['aria-pressed']).toBe('true');
    expect(variant('coop').attrs['aria-pressed']).toBe('false');
    const sabotage = findNodes(root, (node) => node.attrs.name === 'tdSabotage')[0];
    expect(sabotage.checked).toBe(false);
    if (allowSabotage) {
      sabotage.checked = true;
      sabotage.dispatch('change');
    }
    expect(collectAllText(root)).toContain('2–16 players');
    expect(collectAllText(root)).toContain('last player standing');
    expect(findNodes(root, (node) => node.attrs.name === 'tdLayout')).toHaveLength(0);
    findNodes(root, (node) => node.tagName === 'FORM')[0].dispatch('submit');
    await new Promise((resolve) => setTimeout(resolve, 0));
    const [, init] = fetchSpy.mock.calls[0];
    expect(JSON.parse(String(init?.body))).toMatchObject({
      mapName: TD_MAP_NAME,
      modOptions: {
        ...TD_VERSUS_LOCKED_OPTIONS,
        td_variant: 'versus',
        td_sabotage: allowSabotage ? '1' : '0',
        td_tower_evolutions: '1',
      },
    });
  });

  it('defaults tower evolutions on and lets lobby editors disable and reset them before play', () => {
    const { root } = createFakeDom();
    const changes: Array<Record<string, string | null>> = [];
    const panel = new ModOptionsPanel(root, {
      onSetModOptions: ({ updates }) => changes.push(updates),
      onUpdateCustomConfig: () => {},
    });
    const control = () => findNodes(root, (node) => node.attrs.id === 'td-opt-td_tower_evolutions')[0];
    const state = makeTdState();
    delete state.customLobby!.modOptions.td_tower_evolutions;
    panel.render(state, true, false);
    expect(control().value).toBe('1');
    control().value = '0';
    control().dispatch('change');
    expect(changes).toEqual([{ td_tower_evolutions: '0' }]);

    const off = { td_tower_evolutions: '0' };
    panel.render(makeTdState({}, off), true, false);
    expect(control().value).toBe('0');
    expect(collectAllText(root)).toContain('1 Modified');
    findNodes(root, (node) => node.classList.contains('td-reset-defaults-btn'))[0].click();
    findNodes(root, (node) => node.classList.contains('td-reset-confirm-btn'))[0].click();
    expect(changes.at(-1)?.td_tower_evolutions).toBe('1');
    panel.render(makeTdState({ matchStatus: 'LIVE' }, off), true, true);
    expect(control().attrs.disabled).toBe('');
    panel.destroy();
  });

  it('displays Versus rules and locks sabotage for editors and in-game hosts', () => {
    const { root } = createFakeDom();
    const changes: Array<Record<string, string | null>> = [];
    const panel = new ModOptionsPanel(root, {
      onSetModOptions: ({ updates }) => changes.push(updates),
      onUpdateCustomConfig: () => {},
    });
    const options = { ...TD_VERSUS_LOCKED_OPTIONS, td_variant: 'versus', td_sabotage: '1' };
    const state = makeTdState({}, options);
    const findSabotage = () => findNodes(root, (node) => node.attrs.id === 'td-opt-td_sabotage')[0];
    panel.render(state, true, false);
    expect(findSabotage().checked).toBe(true);
    expect(findSabotage().attrs.disabled).toBe('');

    panel.render(state, true, true);
    const sabotage = findSabotage();
    expect(sabotage.attrs.disabled).toBeUndefined();
    sabotage.checked = false;
    sabotage.dispatch('change');
    expect(changes).toEqual([{ td_sabotage: '0' }]);
    expect(findNodes(root, (node) => node.attrs.id === 'td-opt-td_wave_preset')[0].attrs.disabled).toBe('');

    panel.render(makeTdState({ matchStatus: 'LIVE' }, options), true, true);
    expect(findSabotage().attrs.disabled).toBe('');
    panel.destroy();
  });

  it('detects TD rooms accurately via isTdRoom', () => {
    expect(isTdRoom(null)).toBe(false);
    expect(isTdRoom(undefined)).toBe(false);
    expect(isTdRoom(makeTdState({ mode: 'resume' }))).toBe(false);

    const standardRoom = makeTdState({}, {}, { gameMode: 'standard' });
    expect(isTdRoom(standardRoom)).toBe(false);

    const mobaRoom = makeTdState({}, {}, { gameMode: 'moba' });
    expect(isTdRoom(mobaRoom)).toBe(false);

    const unspecifiedRoom = makeTdState();
    delete unspecifiedRoom.customLobby!.gameMode;
    expect(isTdRoom(unspecifiedRoom)).toBe(false);

    expect(isTdRoom(makeTdState())).toBe(true);
  });

  it('starts Skyfair on Whaletail Pier without a map picker', async () => {
    const { root } = createFakeDom();
    const fetchSpy = mockJsonFetch(201, {
      roomId: 'skyfair', hostToken: 'tok', memberId: 'mem', state: makeTdState(),
    });
    new CreateRoomView(root, {
      initialInviteRoomId: null,
      initialHostAuthenticated: true,
      onEnterRoom: () => {},
    });
    findNodes(root, (n) => n.attrs['data-host-mode-tab'] === 'td')[0].click();
    findNodes(root, (n) => n.tagName === 'BUTTON' && collectAllText(n).includes('Play Skyfair'))[0].click();
    expect(findNodes(root, (n) => n.attrs.name === 'tdLayout')).toHaveLength(0);
    findNodes(root, (n) => n.tagName === 'FORM')[0].dispatch('submit');
    await new Promise((resolve) => setTimeout(resolve, 0));
    const [, init] = fetchSpy.mock.calls[0];
    expect(JSON.parse(String(init?.body))).toMatchObject({
      mapName: tdMapForLayout('whaletail_pier').name,
      modOptions: { td_layout: 'whaletail_pier', td_creep_pack: 'skyfair', td_tower_evolutions: '1' },
    });
  });

  it('renders Tower Defense host tab in CreateRoomView and submits TD room config', async () => {
    const { root } = createFakeDom();
    const fetchSpy = mockJsonFetch(201, {
      roomId: 'td-123',
      hostToken: 'tok-td',
      memberId: 'mem-td',
      state: makeTdState(),
    });

    const entered: Array<{ roomId: string; gameMode?: string }> = [];
    new CreateRoomView(root, {
      initialInviteRoomId: null,
      initialHostAuthenticated: true,
      playerName: 'BuilderOne',
      onEnterRoom: (session, state) => {
        entered.push({
          roomId: session.roomId,
          gameMode: state.customLobby?.gameMode,
        });
      },
    });

    const tdTab = findNodes(
      root,
      (n) => n.attrs['data-host-mode-tab'] === 'td',
    )[0];
    expect(tdTab).toBeTruthy();
    expect(collectAllText(tdTab)).toContain('Tower Defense');

    tdTab.click();

    const text = collectAllText(root);
    expect(text).toContain(TD_MAP_NAME);
    expect(findNodes(root, (n) => n.attrs.name === 'tdLayout')).toHaveLength(0);
    for (const preset of TD_WAVE_PRESETS) {
      expect(text).toContain(preset.name);
    }
    for (const diff of TD_DIFFICULTIES) {
      expect(text).toContain(diff.name);
    }

    const hardRadio = findNodes(
      root,
      (n) => n.attrs.name === 'tdDifficulty' && n.attrs.value === 'hard',
    )[0];
    expect(hardRadio).toBeTruthy();
    hardRadio.checked = true;
    hardRadio.dispatch('change');

    const quickRadio = findNodes(
      root,
      (n) => n.attrs.name === 'tdWavePreset' && n.attrs.value === 'quick_15',
    )[0];
    expect(quickRadio).toBeTruthy();
    quickRadio.checked = true;
    quickRadio.dispatch('change');
    const evolutions = findNodes(root, (n) => n.attrs.name === 'tdTowerEvolutions')[0];
    expect(evolutions.checked).toBe(true);
    evolutions.checked = false;
    evolutions.dispatch('change');

    const titleInput = findNodes(
      root,
      (n) => n.attrs.id === 'host-room-title',
    )[0];
    const passcodeInput = findNodes(
      root,
      (n) => n.attrs.id === 'host-passcode-input',
    )[0];
    expect(findNodes(root, (n) => n.attrs.name === 'hostName')).toHaveLength(0);
    titleInput.value = 'Thursday Co-op TD';
    titleInput.dispatch('input');
    passcodeInput.value = 'friends';
    passcodeInput.dispatch('input');

    // Switching back should retain the room details and the Co-op wave and difficulty settings.
    findNodes(root, (n) => n.attrs['data-td-variant'] === 'versus')[0].click();
    findNodes(root, (n) => n.attrs['data-td-variant'] === 'coop')[0].click();
    expect(findNodes(root, (n) => n.attrs.name === 'tdSabotage')).toHaveLength(0);
    const form = findNodes(root, (n) => n.tagName === 'FORM')[0];

    form.dispatch('submit');
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [, init] = fetchSpy.mock.calls[0];
    const body = JSON.parse(String(init?.body));
    expect(body).toEqual({
      mode: 'custom',
      passcode: 'friends',
      hostName: 'BuilderOne',
      title: 'Thursday Co-op TD',
      mapName: TD_MAP_NAME,
      gameMode: 'td',
      modOptions: {
        td_layout: 'serpentine',
        td_difficulty: 'hard',
        td_wave_preset: 'quick_15',
        td_start_metal: '525',
        td_lives: '15',
        td_tower_evolutions: '0',
      },
    });
    expect(entered).toEqual([{ roomId: 'td-123', gameMode: 'td' }]);
  });

  it('renders TD Arena Card with 4 layout buttons & SVG preview and hides standard/MOBA controls in MapAndBoxesPanel', () => {
    const { root } = createFakeDom();
    const modOptionCalls: Array<Record<string, string | null>> = [];

    const panel = new MapAndBoxesPanel(root, {
      onUpdateCustomConfig: () => {},
      onSetModOptions: (params) => {
        modOptionCalls.push(params.updates);
      },
    });

    panel.render(makeTdState({}, { td_layout: 'serpentine' }), 'tok', true);

    const arenaCard = findNodes(root, (n) =>
      n.className.includes('td-arena-card'),
    );
    expect(arenaCard).toHaveLength(1);

    // Must NOT leak standard or MOBA UI
    expect(
      findNodes(root, (n) => n.tagName === 'CANVAS'),
    ).toHaveLength(0);
    expect(
      findNodes(root, (n) => n.className.includes('startpos-select')),
    ).toHaveLength(0);
    expect(
      findNodes(root, (n) => n.className.includes('moba-rift-card')),
    ).toHaveLength(0);
    expect(collectAllText(root)).not.toContain('Browse Maps');

    // Layout preset buttons + inline SVG preview
    const layoutBtns = findNodes(root, (n) =>
      n.className.includes('td-layout-btn'),
    );
    expect(layoutBtns).toHaveLength(TD_LAYOUTS.length);
    const btnLabels = layoutBtns.map((b) => collectAllText(b));
    expect(btnLabels.some((t) => t.includes('Serpentine'))).toBe(true);
    expect(btnLabels.some((t) => t.includes('Spiral'))).toBe(true);
    expect(btnLabels.some((t) => t.includes('Dual Merge'))).toBe(true);
    expect(btnLabels.some((t) => t.includes('U-Bend'))).toBe(true);

    const svgs = findNodes(root, (n) => n.tagName === 'SVG');
    expect(svgs).toHaveLength(1);
    expect(svgs[0].attrs['data-td-layout']).toBe('serpentine');
    expect(svgs[0].children.length).toBeGreaterThan(2);

    // Clicking Spiral emits td_layout: 'spiral'
    const spiralBtn = layoutBtns.find(
      (b) => b.attrs['data-td-layout'] === 'spiral',
    )!;
    spiralBtn.click();
    expect(modOptionCalls).toEqual([{ td_layout: 'spiral' }]);

    // Non-host sees disabled layout buttons
    panel.render(makeTdState({}, { td_layout: 'u_bend' }), 'tok', false);
    const nonHostBtns = findNodes(root, (n) =>
      n.className.includes('td-layout-btn'),
    );
    expect(nonHostBtns.every((b) => b.getAttribute('disabled') === '')).toBe(
      true,
    );
    const updatedSvg = findNodes(root, (n) => n.tagName === 'SVG')[0];
    expect(updatedSvg.attrs['data-td-layout']).toBe('u_bend');

    panel.destroy();
  });

  it('renders single Co-op Defenders team + Spectators and hides FFA/team-count/Add Bot/MOBA-lanes/TierStart-branches in RosterBoard', () => {
    const { root } = createFakeDom();
    const moves: number[] = [];
    const board = new RosterBoard(root, {
      onClaimSlot: () => {},
      onJoinSpectator: () => {},
      onUnclaimSlot: () => {},
      onSetSlotMode: () => {},
      onSetAllUnclaimedMode: () => {},
      onMoveToTeam: (allyTeamId) => {
        moves.push(allyTeamId);
      },
    });

    const state = makeTdState({
      slots: [
        {
          playerNum: 0,
          originalName: 'Host',
          teamId: 0,
          allyTeamId: 0,
          originalStatus: 'active',
          lastCommandFrame: null,
          mode: 'human',
          claimedByMemberId: 'm1',
          claimedByName: 'Host',
        },
        {
          playerNum: 1,
          originalName: 'Ally',
          teamId: 0,
          allyTeamId: 0,
          originalStatus: 'active',
          lastCommandFrame: null,
          mode: 'human',
          claimedByMemberId: 'm2',
          claimedByName: 'Ally',
        },
        {
          playerNum: 2,
          originalName: 'Watcher',
          teamId: 0,
          allyTeamId: null,
          originalStatus: 'spectator',
          lastCommandFrame: null,
          mode: 'spectator',
          claimedByMemberId: 'm3',
          claimedByName: 'Watcher',
        },
      ],
      members: [
        {
          memberId: 'm1',
          displayName: 'Host',
          isHost: true,
          isEditor: false,
          ready: true,
          connected: true,
          claimedPlayerNum: 0,
        },
        {
          memberId: 'm2',
          displayName: 'Ally',
          isHost: false,
          isEditor: false,
          ready: false,
          connected: true,
          claimedPlayerNum: 1,
        },
        {
          memberId: 'm3',
          displayName: 'Watcher',
          isHost: false,
          isEditor: false,
          ready: false,
          connected: true,
          claimedPlayerNum: null,
        },
      ],
    });

    board.render(state, 'm1', true);

    const text = collectAllText(root);
    expect(text).toContain('Defenders (Co-op • Shared Metal)');
    expect(text).toContain('Spectators (1)');
    expect(text).toContain('Host');
    expect(text).toContain('Ally');
    expect(text).toContain('Watcher');

    // No stray standard/MOBA controls
    expect(text).not.toContain('FFA');
    expect(text).not.toContain('Balance Teams');
    expect(text).not.toContain('+ Add Bot');
    expect(
      findNodes(root, (n) => n.className.includes('team-count-select')),
    ).toHaveLength(0);
    expect(
      findNodes(root, (n) => n.className.includes('add-bot-trigger')),
    ).toHaveLength(0);
    expect(
      findNodes(root, (n) => n.className.includes('moba-lane-select')),
    ).toHaveLength(0);
    expect(
      findNodes(root, (n) => n.className.includes('tier-start-branch-select')),
    ).toHaveLength(0);
    expect(
      findNodes(root, (n) => n.classList.contains('ally-column')),
    ).toHaveLength(1);

    // Spectator m3 sees Join Defenders button
    board.render(state, 'm3', false);
    const joinBtn = findNodes(
      root,
      (n) => n.tagName === 'BUTTON' && collectAllText(n).includes('Join Defenders'),
    )[0];
    expect(joinBtn).toBeTruthy();
    joinBtn.click();
    expect(moves).toEqual([0]);
  });

  it('supports TD Editor role permissions and host Grant/Revoke edit access on defenders, spectators, and unseated members', () => {
    const { root } = createFakeDom();
    const granted: string[] = [];
    const revoked: string[] = [];
    const board = new RosterBoard(root, {
      onClaimSlot: () => {},
      onJoinSpectator: () => {},
      onUnclaimSlot: () => {},
      onSetSlotMode: () => {},
      onSetAllUnclaimedMode: () => {},
      onKickMember: () => {},
      onGrantEditAccess: (id) => granted.push(id),
      onRevokeEditAccess: (id) => revoked.push(id),
    });

    const tdState = makeTdState({
      slots: [
        {
          playerNum: 0,
          originalName: 'Host',
          teamId: 0,
          allyTeamId: 0,
          originalStatus: 'active',
          lastCommandFrame: null,
          mode: 'human',
          claimedByMemberId: 'm1',
          claimedByName: 'Host',
        },
        {
          playerNum: 1,
          originalName: 'TdEditor',
          teamId: 0,
          allyTeamId: 0,
          originalStatus: 'active',
          lastCommandFrame: null,
          mode: 'human',
          claimedByMemberId: 'm2',
          claimedByName: 'TdEditor',
        },
        {
          playerNum: 2,
          originalName: 'Watcher',
          teamId: 0,
          allyTeamId: null,
          originalStatus: 'spectator',
          lastCommandFrame: null,
          mode: 'spectator',
          claimedByMemberId: 'm3',
          claimedByName: 'Watcher',
        },
      ],
      members: [
        {
          memberId: 'm1',
          displayName: 'Host',
          isHost: true,
          isEditor: false,
          ready: true,
          connected: true,
          claimedPlayerNum: 0,
        },
        {
          memberId: 'm2',
          displayName: 'TdEditor',
          isHost: false,
          isEditor: true,
          ready: true,
          connected: true,
          claimedPlayerNum: 1,
        },
        {
          memberId: 'm3',
          displayName: 'Watcher',
          isHost: false,
          isEditor: false,
          ready: false,
          connected: true,
          claimedPlayerNum: 2,
        },
        {
          memberId: 'm4',
          displayName: 'UnseatedTd',
          isHost: false,
          isEditor: false,
          ready: false,
          connected: true,
          claimedPlayerNum: null,
        },
      ],
    });

    // Host sees EDITOR badge on TdEditor, Revoke on TdEditor, Grant on Watcher & UnseatedTd
    board.render(tdState, 'm1', true, false);
    expect(
      findNodes(
        root,
        (n) => n.className.includes('role-tag') && n.textContent === 'EDITOR',
      ),
    ).toHaveLength(1);
    const grantBtns = findNodes(
      root,
      (n) => n.tagName === 'BUTTON' && n.textContent === 'Grant edit access',
    );
    const revokeBtns = findNodes(
      root,
      (n) => n.tagName === 'BUTTON' && n.textContent === 'Revoke edit access',
    );
    expect(grantBtns).toHaveLength(2);
    expect(revokeBtns).toHaveLength(1);
    grantBtns.forEach((b) => b.click());
    revokeBtns.forEach((b) => b.click());
    expect(granted).toEqual(['m3', 'm4']);
    expect(revoked).toEqual(['m2']);

    // Editor cannot see Kick or Grant/Revoke in TD RosterBoard
    board.render(tdState, 'm2', false, true);
    expect(
      findNodes(root, (n) => n.className.includes('slot-kick-btn')),
    ).toHaveLength(0);
    expect(
      findNodes(
        root,
        (n) =>
          n.tagName === 'BUTTON' &&
          (n.textContent === 'Grant edit access' ||
            n.textContent === 'Revoke edit access'),
      ),
    ).toHaveLength(0);
  });

  it('renders TD ModOptionsPanel with wave/difficulty settings, domain pills, tower roster toggles, coverage warnings, and TD custom packs', () => {
    const { root, body } = createFakeDom();
    const modOptionCalls: Array<Record<string, string | null>> = [];
    const customConfigCalls: Array<{ enabledCustomUnits?: string[] }> = [];

    const panel = new ModOptionsPanel(root, {
      onSetModOptions: (params) => {
        modOptionCalls.push(params.updates);
      },
      onUpdateCustomConfig: (patch) => {
        customConfigCalls.push({
          enabledCustomUnits: patch.enabledCustomUnits,
        });
      },
    });

    const customUnits: BarMutatorUnitSummary[] = [
      {
        id: 'zzz_std_only',
        name: 'Standard Only Tank',
        kind: 'unit',
        description: 'Should not appear in TD mode',
        modes: ['standard'],
      },
      {
        id: 'zzz_btd_dart_tower',
        name: 'Dart Monkey Tower',
        kind: 'building',
        description: 'TD custom dart tower',
        group: 'Bloons TD Pack',
        modes: ['td'],
        td: {
          role: 'tower',
          category: 'basic',
          cost: 120,
          counters: ['standard', 'fast'],
          packTag: 'btd',
        },
      },
      {
        id: 'zzz_btd_red_bloon',
        name: 'Red Bloon',
        kind: 'unit',
        description: 'TD custom creep',
        group: 'Bloons TD Pack',
        modes: ['td'],
        td: {
          role: 'creep',
          domains: ['swarm'],
          tier: 1,
          hp: 60,
          speed: 85,
          bounty: 5,
          packTag: 'btd',
        },
      },
    ];
    const mutatorCatalog: BarMutatorCatalogEntry[] = [
      {
        id: 'tower-defense',
        name: 'Tower Defense Mode',
        version: '1.0.0',
        description: 'Mode pack',
        kind: 'mode',
        units: [
          {
            id: 'zzz_td_wall',
            name: 'TD Wall',
            kind: 'building',
            description: 'Mode internal wall',
            modes: ['internal'],
          },
        ],
      },
    ];
    panel.setMutatorCatalog(mutatorCatalog);
    panel.setCustomUnitsCatalog(customUnits);

    panel.render(makeTdState(), true);

    const text = collectAllText(root);

    // No stray standard/MOBA/tier-start UI
    expect(
      findNodes(root, (n) => n.className.includes('tier-start-bar')),
    ).toHaveLength(0);
    expect(
      findNodes(root, (n) => n.className.includes('modoptions-tabs')),
    ).toHaveLength(0);
    expect(
      findNodes(root, (n) => n.className.includes('presets-toolbar-wrap')),
    ).toHaveLength(0);
    expect(
      findNodes(root, (n) => n.className.includes('moba-settings-panel')),
    ).toHaveLength(0);

    // Present TD panel
    expect(
      findNodes(root, (n) => n.className.includes('td-settings-panel')),
    ).toHaveLength(1);

    // Core settings controls
    for (const key of [
      'td_wave_preset',
      'td_difficulty',
      'td_start_metal',
      'td_lives',
      'td_prep_seconds',
      'td_prep_mode',
      'td_creep_pack',
    ]) {
      expect(
        findNodes(root, (n) => n.attrs.id === `td-opt-${key}`),
      ).toHaveLength(1);
    }
    for (const opt of TD_PREP_MODES) {
      expect(text).toContain(opt.name);
    }
    // Custom creep packTag appears in td_creep_pack select
    const creepPackSelect = findNodes(
      root,
      (n) => n.attrs.id === 'td-opt-td_creep_pack',
    )[0];
    expect(collectAllText(creepPackSelect)).toContain('btd');

    // Special Wave Domains pills
    for (const dom of TD_DOMAINS) {
      expect(
        findNodes(root, (n) => n.attrs['data-td-domain'] === dom.id),
      ).toHaveLength(1);
    }

    // Tower Roster grouped by TD_TOWER_CATEGORIES with all 14 builtin towers
    for (const cat of TD_TOWER_CATEGORIES) {
      expect(
        findNodes(root, (n) => n.attrs['data-td-category-toggle'] === cat.id),
      ).toHaveLength(1);
    }
    for (const twr of TD_BUILTIN_TOWERS) {
      expect(
        findNodes(root, (n) => n.attrs['data-td-tower-id'] === twr.id),
      ).toHaveLength(1);
    }

    // Default state has no coverage warnings
    expect(
      findNodes(root, (n) => n.classList.contains('td-coverage-warning')),
    ).toHaveLength(0);

    // Toggle 'air' domain off -> updates td_domains without 'air'
    const airBtn = findNodes(
      root,
      (n) => n.attrs['data-td-domain'] === 'air',
    )[0];
    airBtn.click();
    expect(modOptionCalls.at(-1)?.td_domains).toBe(
      TD_DOMAINS.filter((d) => d.id !== 'air')
        .map((d) => d.id)
        .join(','),
    );

    // Toggle single tower off -> updates td_enabled_towers
    const lltCheckbox = findNodes(
      root,
      (n) => n.attrs['data-td-tower-id'] === 'zzz_td_twr_llt',
    )[0];
    lltCheckbox.checked = false;
    lltCheckbox.dispatch('change');
    expect(modOptionCalls.at(-1)?.td_enabled_towers).toBe(
      TD_BUILTIN_TOWERS.filter((t) => t.id !== 'zzz_td_twr_llt')
        .map((t) => t.id)
        .join(','),
    );

    // Uncheck all Anti-Air towers while 'air' is enabled -> coverage warning banner appears!
    const noAaIds = TD_BUILTIN_TOWERS.filter((t) => t.category !== 'anti_air')
      .map((t) => t.id)
      .join(',');
    panel.render(makeTdState({}, { td_enabled_towers: noAaIds }), true);
    const aaWarn = findNodes(root, (n) =>
      n.classList.contains('td-coverage-warning'),
    );
    expect(aaWarn).toHaveLength(1);
    expect(collectAllText(aaWarn[0])).toContain('Anti-Air');

    // Category toggle re-enables all Anti-Air towers
    const aaCatBtn = findNodes(
      root,
      (n) => n.attrs['data-td-category-toggle'] === 'anti_air',
    )[0];
    aaCatBtn.click();
    expect(modOptionCalls.at(-1)?.td_enabled_towers).toContain('zzz_td_twr_flak');
    expect(modOptionCalls.at(-1)?.td_enabled_towers).toContain('zzz_td_twr_mercury');

    // Select All re-enables all towers
    const selectAllBtn = findNodes(root, (n) =>
      n.classList.contains('td-towers-select-all-btn'),
    )[0];
    selectAllBtn.click();
    expect(modOptionCalls.at(-1)?.td_enabled_towers).toBe(
      TD_BUILTIN_TOWERS.map((t) => t.id).join(','),
    );

    // Uncheck Sensor Beacon while 'stealth' is enabled -> coverage warning banner mentions Sensor Beacon
    const noSensorIds = TD_BUILTIN_TOWERS.filter(
      (t) => t.id !== 'zzz_td_twr_sensor',
    )
      .map((t) => t.id)
      .join(',');
    panel.render(makeTdState({}, { td_enabled_towers: noSensorIds }), true);
    const stealthWarn = findNodes(root, (n) =>
      n.classList.contains('td-coverage-warning'),
    );
    expect(stealthWarn).toHaveLength(1);
    expect(collectAllText(stealthWarn[0])).toContain('Sensor Beacon');

    // Custom TD Packs section lists modes: ['td'] pack ('Bloons TD Pack') & excludes standard/internal
    expect(text).toContain('Custom TD Packs');
    expect(text).toContain('Bloons TD Pack');

    const groupBtn = findNodes(
      root,
      (n) =>
        n.className.includes('cu-bar-group-btn') &&
        n.attrs['data-unit-group'] === 'Bloons TD Pack',
    )[0];
    expect(groupBtn).toBeTruthy();
    groupBtn.click();
    expect(customConfigCalls.at(-1)?.enabledCustomUnits).toEqual([
      'zzz_btd_dart_tower',
      'zzz_btd_red_bloon',
    ]);

    // Opening modal only shows TD-scoped custom units, not standard-only or mode-internal
    findNodes(root, (n) => n.className.includes('cu-manage-btn'))[0].click();
    const modalText = collectAllText(body);
    expect(modalText).toContain('Dart Monkey Tower');
    expect(modalText).toContain('Red Bloon');
    expect(modalText).not.toContain('Standard Only Tank');
    expect(modalText).not.toContain('TD Wall');

    panel.destroy();
  });
});
