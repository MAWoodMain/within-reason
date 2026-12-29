import { afterEach, describe, expect, it, vi } from 'vitest';

import type {
  AdminAnalyticsSummary,
  AdminLiveRoomsResponse,
  AdminMatchDetailResponse,
  CampaignMetrics,
  LastCompletedMatchSummary,
  MatchArchiveMeta,
  MatchArchiveStorageStats,
  RoomState,
} from '@within-reason/shared';

import {
  adminLogin,
  adminLogout,
  deleteAdminMatch,
  fetchAdminAnalytics,
  fetchAdminAuthStatus,
  fetchAdminMatches,
  fetchMyMatchInterview,
  getAdminMatchBundleUrl,
  getAdminMatchLogUrl,
  getAdminMatchReplayUrl,
  getAdminMatchScriptUrl,
  patchAdminMatch,
  submitMatchInterview,
} from '../src/api.js';
import {
  AdminPortal,
  buildResumeFrameCommand,
  computeReportTimelinePercent,
  formatBytes,
  formatLiveRoomMode,
  formatMatchOutcome,
  isAdminRoute as isAdminRouteFromPortal,
} from '../src/components/AdminPortal.js';
import {
  filterPlayerReports,
  formatDurationShort,
  getModeFeedbackChips,
  isInterviewWindowOpen,
  PostGameInterview,
} from '../src/components/PostGameInterview.js';
import { buildLobbyUrlFromAdmin, isAdminRoute } from '../src/main.js';
import { AdminMetrics, campaignMissionOrder } from '../src/components/AdminMetrics.js';

interface FakeNode {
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

function collectText(node: FakeNode): string {
  const own = node.tagName === '#TEXT' ? node.textContent : node.textContent;
  const childText = node.children.map((c) => collectText(c)).join(' ');
  return [own, childText].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
}

function createFakeDom(): {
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

function makeRoomState(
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

function makeSummary(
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

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('admin campaign balance', () => {
  const solo: CampaignMetrics = {
    campaignId: 'lasttoll', mode: 'lasttoll', mission: '3', players: 1,
    plays: 8, victories: 3, defeats: 2, unfinished: 3, winRate: 0.6,
    medianDurationSec: 1125, commandersLost: 1, resigned: 1,
    builds: 250, losses: 107, unitSamples: 6, stageSamples: 4,
    stages: [
      { stage: 1, reached: 4, completed: 3, medianSeconds: 142 },
      { stage: 2, reached: 3, completed: 0, medianSeconds: null },
    ],
  };

  it('separates solo and co-op, unfinished runs, stage timing and reported unit coverage', async () => {
    createFakeDom();
    globalThis.fetch = vi.fn<typeof fetch>(async url => {
      if (String(url) === '/api/admin/metrics/overview?days=30') {
        return Response.json({ campaigns: [{
          ...solo, players: 2, plays: 1, victories: 0, defeats: 0, unfinished: 1,
          winRate: null, medianDurationSec: null, unitSamples: 0, stageSamples: 0,
          commandersLost: 0, resigned: 0, builds: 0, losses: 0,
        }, solo] });
      }
      if (String(url) === '/api/admin/metrics/overview?days=7') {
        return Response.json({ campaigns: [] });
      }
      throw Error('Unexpected request');
    });
    const view = new AdminMetrics('campaigns', vi.fn(), vi.fn());
    await flushMicrotasks();
    const root = view.root as unknown as FakeNode;
    const text = collectText(root);
    expect(text).toContain('The Forty-First Answer');
    expect(text).toContain('3 · Below the line Solo 8 3 2 3 60% 18:45');
    expect(text).toContain('3 · Below the line Co-op · 2 1 0 0 1 — —');
    expect(text).toContain('Solo 1 4 3 75% 2:22');
    expect(text).toContain('Solo 2 3 0 0% —');
    expect(text).toContain('Solo 1 1 250 107 6 / 8 4 / 8');
    expect(text).toContain('Co-op · 2 0 0 — — 0 / 1 0 / 1');

    const period = root.querySelector('[aria-label="Period"]')!;
    period.value = '7';
    period.dispatch('change');
    await flushMicrotasks();
    expect(collectText(root)).toContain('No campaign runs for this period.');
    expect(root.querySelector('table')).toBeNull();
  });

  it('preserves other stories and labels missing stage data', async () => {
    createFakeDom();
    globalThis.fetch = vi.fn(async () => Response.json({
      campaigns: [{ ...solo, campaignId: 'another-story', mode: 'another-story',
        mission: 'arrival', stages: [], stageSamples: 0 }],
    }));
    const view = new AdminMetrics('campaigns', vi.fn(), vi.fn());
    await flushMicrotasks();
    const text = collectText(view.root as unknown as FakeNode);
    expect(text).toContain('another-story');
    expect(text).toContain('arrival Solo');
    expect(text).toContain('No stage telemetry for this period.');
    expect(text).not.toContain('Last Toll');
  });

  it('keeps declared chapter order, with older unknown chapters last', () => {
    const rows = [
      { ...solo, mission: 'arrival' },
      { ...solo, mission: 'retired' },
      { ...solo, mission: 'zeta', players: 2 },
      { ...solo, mission: 'zeta' },
    ];
    rows.sort(campaignMissionOrder(['zeta', 'arrival']));
    expect(rows.map(r => [r.mission, r.players])).toEqual([
      ['zeta', 1], ['zeta', 2], ['arrival', 1], ['retired', 1],
    ]);
  });

  it('requests campaign versions without including unrelated mode packs', async () => {
    createFakeDom();
    const versions = [
      { mode: 'lasttoll', version: 'lasttoll-v2' },
      { mode: 'td', version: 'td-v1' },
    ];
    globalThis.fetch = vi.fn(async () => Response.json({ versions, campaigns: [] }));
    const view = new AdminMetrics('campaigns', vi.fn(), vi.fn());
    await flushMicrotasks();
    const root = view.root as unknown as FakeNode;
    const pack = () => root.querySelector('[aria-label="Pack version"]')!;
    expect(collectText(pack())).toBe('All versions lasttoll-v2');
    pack().value = 'lasttoll-v2';
    pack().dispatch('change');
    await flushMicrotasks();
    expect(pack().value).toBe('lasttoll-v2');
    expect(globalThis.fetch).toHaveBeenLastCalledWith(
      '/api/admin/metrics/overview?days=30&packVersion=lasttoll-v2',
      { credentials: 'same-origin' },
    );
    pack().value = '';
    pack().dispatch('change');
    await flushMicrotasks();
    expect(globalThis.fetch).toHaveBeenLastCalledWith(
      '/api/admin/metrics/overview?days=30', { credentials: 'same-origin' },
    );
  });
});

describe('admin and interview API client helpers', () => {
  it('handles 503 ADMIN_NOT_CONFIGURED cleanly in fetchAdminAuthStatus', async () => {
    globalThis.fetch = vi.fn<typeof fetch>(async () => {
      return new Response(
        JSON.stringify({
          error: 'ADMIN_NOT_CONFIGURED',
          message: 'Admin API not configured',
          configured: false,
          authenticated: false,
        }),
        { status: 503, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const status = await fetchAdminAuthStatus();
    expect(status).toEqual({ configured: false, authenticated: false });
  });

  it('serializes query params in fetchAdminMatches and handles admin auth/mutations/analytics/urls', async () => {
    const spy = vi.fn<typeof fetch>(async (url) => {
      const u = String(url);
      if (u.startsWith('/api/admin/matches?')) {
        return new Response(
          JSON.stringify({ matches: [], total: 0, limit: 25, offset: 50 }),
          { status: 200 },
        );
      }
      if (u === '/api/admin/auth/login') {
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      if (u === '/api/admin/auth/logout') {
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      if (u.startsWith('/api/admin/analytics/summary')) {
        return new Response(
          JSON.stringify({
            mode: 'td',
            days: 7,
            matchCount: 5,
            completedCount: 5,
            avgDurationSec: 600,
            reportCategoryCounts: {},
            matchesWithErrors: 1,
            interviewCount: 3,
            avgFunRating: 4.5,
            difficultyCounts: { too_easy: 0, just_right: 2, too_hard: 1 },
          }),
          { status: 200 },
        );
      }
      if (u === '/api/admin/matches/m%2F1' || u === '/api/admin/matches/m1') {
        return new Response(
          JSON.stringify({ ok: true, deleted: true, matchId: 'm1', pinned: true }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });
    globalThis.fetch = spy;

    await fetchAdminMatches({
      mode: 'td',
      hasReports: true,
      hasErrors: false,
      pinned: true,
      map: 'Full Metal',
      since: '2026-12-01T00:00:00Z',
      limit: 25,
      offset: 50,
    });
    expect(spy).toHaveBeenCalledWith(
      '/api/admin/matches?mode=td&hasReports=true&hasErrors=false&pinned=true&map=Full+Metal&since=2026-12-01T00%3A00%3A00Z&limit=25&offset=50',
      { credentials: 'same-origin' },
    );

    await adminLogin('secret-tok');
    expect(spy).toHaveBeenCalledWith('/api/admin/auth/login', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: 'secret-tok' }),
    });

    await adminLogout();
    expect(spy).toHaveBeenCalledWith('/api/admin/auth/logout', {
      method: 'POST',
      credentials: 'same-origin',
    });

    await patchAdminMatch('m1', { pinned: true, adminNotes: 'note', tags: ['td'] });
    expect(spy).toHaveBeenCalledWith('/api/admin/matches/m1', {
      method: 'PATCH',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pinned: true, adminNotes: 'note', tags: ['td'] }),
    });

    await deleteAdminMatch('m1');
    expect(spy).toHaveBeenCalledWith('/api/admin/matches/m1', {
      method: 'DELETE',
      credentials: 'same-origin',
    });

    const analytics = await fetchAdminAnalytics({ mode: 'td', days: 7 });
    expect(analytics.mode).toBe('td');
    expect(spy).toHaveBeenCalledWith('/api/admin/analytics/summary?mode=td&days=7', {
      credentials: 'same-origin',
    });

    expect(getAdminMatchReplayUrl('m 1')).toBe('/api/admin/matches/m%201/replay');
    expect(getAdminMatchBundleUrl('m 1')).toBe('/api/admin/matches/m%201/bundle.zip');
    expect(getAdminMatchLogUrl('m 1')).toBe('/api/admin/matches/m%201/log');
    expect(getAdminMatchScriptUrl('m 1')).toBe('/api/admin/matches/m%201/script');
  });

  it('sends Bearer memberToken and payload on interview endpoints', async () => {
    const spy = vi.fn<typeof fetch>(async () => {
      return new Response(
        JSON.stringify({
          ok: true,
          interview: { matchId: 'm1', playerName: 'Alice', submittedAt: '2026-12-20T00:00:00Z' },
          updatedReportCount: 1,
          myReports: [],
          expiresAt: null,
          expired: false,
        }),
        { status: 200 },
      );
    });
    globalThis.fetch = spy;

    await fetchMyMatchInterview('room-1', 'm1', 'member-tok');
    expect(spy).toHaveBeenCalledWith(
      '/api/rooms/room-1/matches/m1/interview/mine',
      {
        credentials: 'same-origin',
        headers: { Authorization: 'Bearer member-tok' },
      },
    );

    await submitMatchInterview(
      'room-1',
      'm1',
      { funRating: 5, difficulty: 'just_right', freeText: 'Great game!' },
      'member-tok',
    );
    expect(spy).toHaveBeenCalledWith(
      '/api/rooms/room-1/matches/m1/interview',
      {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer member-tok',
        },
        body: JSON.stringify({
          funRating: 5,
          difficulty: 'just_right',
          freeText: 'Great game!',
        }),
      },
    );
  });
});

describe('PostGameInterview helpers and component', () => {
  it('adds the Glasswake debrief when telemetry arrives, preserving feedback drafts', () => {
    const { root } = createFakeDom();
    globalThis.fetch = vi.fn(async () => Response.json({ interview: null, myReports: [] }));
    const component = new PostGameInterview(root);
    const node = root as unknown as FakeNode;
    const summary = makeSummary({
      gameMode: 'glasswake', matchId: 'gw', maxWave: 6,
      outcomeSummary: 'Glasswake · Defeat · Wave 6/6',
    });
    component.render(makeRoomState(summary), 'Alice', 'tok');
    const wave = node.querySelector('.interview-wave-input')!;
    wave.value = '4';
    wave.dispatch('input');
    summary.glasswake = { swarmKills: 145, commanders: 0, supplies: 2, repairs: 3, crownHealthPercent: 8 };
    component.render(makeRoomState(summary), 'Alice', 'tok');
    const stats = collectText(node.querySelector('.interview-glasswake')!);
    expect(stats).toContain('145');
    expect(stats).toContain('8%');
    expect(collectText(node)).toContain('Relief votes');
    expect(node.querySelector('.interview-wave-input')?.value).toBe('4');
    component.destroy();
  });

  it('filters player reports case-insensitively and checks interview window', () => {
    const reports = makeSummary().reports;
    expect(filterPlayerReports(reports, '  alice ')).toHaveLength(1);
    expect(filterPlayerReports(reports, 'alice')[0]?.reportId).toBe('r-alice-1');
    expect(filterPlayerReports(reports, '')).toHaveLength(0);

    const openSummary = makeSummary({
      interviewExpiresAt: new Date(10_000).toISOString(),
    });
    expect(isInterviewWindowOpen(openSummary, 9_999)).toBe(true);
    expect(isInterviewWindowOpen(openSummary, 10_001)).toBe(false);
    expect(isInterviewWindowOpen(null, 0)).toBe(false);
    expect(formatDurationShort(754)).toBe('12:34');
    expect(formatDurationShort(3661)).toBe('1:01:01');
  });

  it('builds mode-specific feedback chips, including TD built towers and fallback', () => {
    const tdBuilt = getModeFeedbackChips({
      gameMode: 'td',
      builtTowers: ['zzz_td_twr_llt', 'custom_td_x'],
    });
    expect(tdBuilt.weakStrongFromBuilt).toBe(true);
    expect(tdBuilt.weakStrongChoices).toEqual([
      { id: 'zzz_td_twr_llt', label: 'Light Laser' },
      { id: 'custom_td_x', label: 'custom_td_x' },
    ]);

    const tdFallback = getModeFeedbackChips({
      gameMode: 'td',
      builtTowers: [],
    });
    expect(tdFallback.weakStrongFromBuilt).toBe(false);
    expect(tdFallback.weakStrongChoices.length).toBeGreaterThan(0);

    const moba = getModeFeedbackChips({ gameMode: 'moba' });
    expect(moba.tags).toEqual(['Lane/Champion balance', 'Bot AI', 'Pacing']);

    const siege = getModeFeedbackChips({ gameMode: 'siege' });
    expect(siege.tags).toEqual(['Raptor waves', 'Queen difficulty', 'Economy', 'Team support']);

    const scav = getModeFeedbackChips({ gameMode: 'scav' });
    expect(scav.tags).toContain('Boss difficulty');
    expect(scav.weakStrongChoices).toEqual([]);

    const standard = getModeFeedbackChips({ gameMode: 'standard' });
    expect(standard.tags).toEqual([
      'Custom unit balance',
      'Map/Startboxes',
      'Performance',
    ]);
  });

  it('dismisses per matchId, reappears for new matchId, hides when expired, and preserves draft across room_state updates', async () => {
    const { root } = createFakeDom();
    const fetchSpy = vi.fn<typeof fetch>(async (url) => {
      if (String(url).endsWith('/interview/mine')) {
        return new Response(
          JSON.stringify({
            interview: null,
            myReports: [],
            expiresAt: null,
            expired: false,
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          ok: true,
          interview: {
            matchId: 'match-td-2',
            playerName: 'Alice',
            submittedAt: '2026-12-20T12:00:00Z',
          },
          updatedReportCount: 1,
        }),
        { status: 200 },
      );
    });
    globalThis.fetch = fetchSpy;

    const component = new PostGameInterview(root);

    // 1. Expired match stays hidden
    const expiredSummary = makeSummary({
      matchId: 'match-expired',
      interviewExpiresAt: new Date(Date.now() - 1000).toISOString(),
    });
    component.render(makeRoomState(expiredSummary), 'Alice', 'tok');
    expect((root as unknown as FakeNode).hidden).toBe(true);
    expect((root as unknown as FakeNode).children).toHaveLength(0);

    // 2. Active match renders and filters only Alice's mid-game pings
    const summary1 = makeSummary({ matchId: 'match-td-1' });
    component.render(makeRoomState(summary1), 'Alice', 'tok');
    expect((root as unknown as FakeNode).hidden).toBe(false);
    const rootNode = root as unknown as FakeNode;
    const reportInputs = rootNode.querySelectorAll('.interview-report-annotation-input');
    expect(reportInputs).toHaveLength(1);
    expect(reportInputs[0]?.getAttribute('data-report-id')).toBe('r-alice-1');

    // Dismiss hides for match-td-1 even across subsequent room_state updates
    const dismissBtn = rootNode.querySelector('.interview-dismiss-btn');
    expect(dismissBtn).not.toBeNull();
    dismissBtn?.click();
    expect(rootNode.hidden).toBe(true);
    component.render(makeRoomState(summary1), 'Alice', 'tok');
    expect(rootNode.hidden).toBe(true);

    // 3. New matchId reappears automatically
    const summary2 = makeSummary({ matchId: 'match-td-2' });
    component.render(makeRoomState(summary2), 'Alice', 'tok');
    expect(rootNode.hidden).toBe(false);

    // Fill out form and verify room_state update preserves draft
    const star4 = rootNode.querySelector('[data-fun-rating="4"]');
    star4?.click();
    const justRight = rootNode.querySelector('[data-difficulty="just_right"]');
    justRight?.click();
    const freeText = rootNode.querySelector('.interview-free-text');
    expect(freeText).not.toBeNull();
    if (freeText) {
      freeText.value = 'Draft note in progress';
      freeText.dispatch('input');
    }

    // Simulate unrelated room_state broadcast for same matchId
    const stateWithAnotherMember = makeRoomState(summary2);
    stateWithAnotherMember.members.push({
      memberId: 'm2',
      displayName: 'Bob',
      isHost: false,
      isEditor: false,
      ready: true,
      connected: true,
      claimedPlayerNum: 1,
    });
    component.render(stateWithAnotherMember, 'Alice', 'tok');
    expect(rootNode.querySelector('.interview-free-text')?.value).toBe(
      'Draft note in progress',
    );
    expect(
      rootNode.querySelector('[data-fun-rating="4"]')?.getAttribute('aria-pressed'),
    ).toBe('true');

    // Submit feedback
    const submitBtn = rootNode.querySelector('.interview-submit-btn');
    submitBtn?.click();
    await flushMicrotasks();

    const postCall = fetchSpy.mock.calls.find(
      ([url, init]) =>
        String(url).endsWith('/interview') && init?.method === 'POST',
    );
    expect(postCall).toBeDefined();
    const sentBody = JSON.parse(String(postCall?.[1]?.body));
    expect(sentBody).toMatchObject({
      funRating: 4,
      difficulty: 'just_right',
      freeText: 'Draft note in progress',
    });
    expect(collectText(rootNode)).toContain(
      'Feedback saved! You can edit for up to 15 min.',
    );
  });

  it('submits TD weak/strong/unfairWave picks, report annotations, handles Collapse/Expand and 410 expiration', async () => {
    const { root } = createFakeDom();
    let expireNextPost = false;
    const fetchSpy = vi.fn<typeof fetch>(async (url, init) => {
      if (String(url).endsWith('/interview/mine')) {
        return new Response(
          JSON.stringify({
            interview: null,
            myReports: [],
            expiresAt: null,
            expired: false,
          }),
          { status: 200 },
        );
      }
      if (expireNextPost) {
        return new Response(
          JSON.stringify({
            error: 'INTERVIEW_WINDOW_EXPIRED',
            message: 'Post-game interview window (15 minutes) has closed',
          }),
          { status: 410 },
        );
      }
      return new Response(
        JSON.stringify({
          ok: true,
          interview: {
            matchId: 'match-td-3',
            playerName: 'Alice',
            submittedAt: '2026-12-20T12:00:00Z',
          },
          updatedReportCount: 1,
        }),
        { status: 200 },
      );
    });
    globalThis.fetch = fetchSpy;

    const component = new PostGameInterview(root);
    const summary = makeSummary({ matchId: 'match-td-3' });
    component.render(makeRoomState(summary), 'Alice', 'tok');
    const rootNode = root as unknown as FakeNode;

    // Collapse & Expand
    const collapseBtn = rootNode.querySelector('.interview-collapse-btn');
    const bodyEl = rootNode.querySelector('.interview-body');
    expect(bodyEl?.hidden).toBe(false);
    collapseBtn?.click();
    expect(bodyEl?.hidden).toBe(true);
    expect(collapseBtn?.textContent).toBe('Expand');
    collapseBtn?.click();
    expect(bodyEl?.hidden).toBe(false);
    expect(collapseBtn?.textContent).toBe('Collapse');

    // Select TD weak/strong chips + unfair wave + report annotation
    rootNode.querySelector('[data-weak-pick="zzz_td_twr_llt"]')?.click();
    rootNode.querySelector('[data-strong-pick="zzz_td_twr_hlt"]')?.click();
    const waveInput = rootNode.querySelector('.interview-wave-input');
    if (waveInput) {
      waveInput.value = '19';
      waveInput.dispatch('input');
    }
    const annInput = rootNode.querySelector('[data-report-id="r-alice-1"]');
    if (annInput) {
      annInput.value = 'Leaked right on turn 3';
      annInput.dispatch('input');
    }

    rootNode.querySelector('.interview-submit-btn')?.click();
    await flushMicrotasks();

    const postCall = fetchSpy.mock.calls.find(
      ([url, init]) =>
        String(url).endsWith('/interview') && init?.method === 'POST',
    );
    expect(JSON.parse(String(postCall?.[1]?.body))).toMatchObject({
      weakPicks: ['zzz_td_twr_llt'],
      strongPicks: ['zzz_td_twr_hlt'],
      unfairWave: 19,
      reportAnnotations: { 'r-alice-1': 'Leaked right on turn 3' },
    });
    expect(rootNode.querySelector('.interview-submit-btn')?.textContent).toBe(
      'Update Feedback',
    );

    // 410 expiration handling on subsequent update
    expireNextPost = true;
    rootNode.querySelector('.interview-submit-btn')?.click();
    await flushMicrotasks();
    expect(collectText(rootNode)).toContain('15-minute feedback window has closed');
  });
});

describe('AdminPortal helpers and component', () => {
  it('validates route matching and pure formatting/timeline helpers', () => {
    expect(isAdminRoute('/admin', '')).toBe(true);
    expect(isAdminRoute('/admin/matches', '')).toBe(true);
    expect(isAdminRoute('/', '#admin')).toBe(true);
    expect(isAdminRoute('/room/abc', '')).toBe(false);
    expect(isAdminRouteFromPortal('/admin', '')).toBe(true);

    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(3.4 * 1024 ** 3)).toBe('3.4 GB');
    expect(formatBytes(10 * 1024 ** 3)).toBe('10.0 GB');

    expect(
      formatMatchOutcome({
        gameMode: 'td',
        outcome: { status: 'completed', waveReached: 19, result: 'defeat' },
      }),
    ).toBe('Wave 19 DEFEAT');
    expect(formatLiveRoomMode({ mode: 'custom', gameMode: 'glasswake' })).toBe('Glasswake');
    expect(formatMatchOutcome({
      gameMode: 'glasswake',
      outcome: { status: 'completed', waveReached: 10, result: 'victory' },
    })).toBe('Wave 10 VICTORY');
    expect(
      formatMatchOutcome({
        gameMode: 'moba',
        outcome: { status: 'completed', result: 'victory' },
      }),
    ).toBe('Victory');

    expect(
      computeReportTimelinePercent({ approxGameSec: 300 }, 600),
    ).toBeCloseTo(50);
    expect(
      computeReportTimelinePercent({ gameFrame: 9000 }, 600),
    ).toBeCloseTo(50);

    expect(
      buildResumeFrameCommand(
        { matchId: 'match-42' },
        { reportSeq: 1, gameFrame: 12345 },
      ),
    ).toBe('matchId: match-42 | frame: 12345 (resume targetFrame=12345)');
  });

  it('renders 503 unconfigured state cleanly', async () => {
    const { root } = createFakeDom();
    globalThis.fetch = vi.fn<typeof fetch>(async () => {
      return new Response(
        JSON.stringify({
          error: 'ADMIN_NOT_CONFIGURED',
          configured: false,
          authenticated: false,
        }),
        { status: 503 },
      );
    });

    const portal = new AdminPortal(root);
    await portal.init();
    const text = collectText(root as unknown as FakeNode);
    expect(text).toContain('WITHIN_REASON_ADMIN_TOKEN');
  });

  it('supports login, storage warning, match filtering, pinning, two-click delete, and detail inspector', async () => {
    const { root, clipboardMock } = createFakeDom();
    let authed = false;
    const sampleMeta: MatchArchiveMeta = {
      matchId: 'match-td-99',
      roomId: 'room-9',
      startedAt: '2026-12-20T10:00:00.000Z',
      endedAt: '2026-12-20T10:15:00.000Z',
      durationSec: 900,
      roomMode: 'custom',
      gameMode: 'td',
      mapName: 'Full Metal Plate 1.7',
      engineVersion: '2025.04',
      gameType: 'BAR',
      players: [{ name: 'Alice', isSpectator: false }],
      modOptions: {},
      outcome: { status: 'completed', waveReached: 19, result: 'defeat' },
      pinned: false,
      adminNotes: 'Initial note',
      tags: ['td', 'wave19'],
      reportCount: 1,
      clientErrorCount: 2,
      interviewCount: 1,
      avgFunRating: 4,
      totalBytes: 2048,
      hasReplay: true,
      hasInfolog: true,
      hasScript: true,
      hasTelemetry: true,
    };

    const sampleStorage: MatchArchiveStorageStats = {
      archiveDir: '/tmp/archive',
      usedBytes: 8.5 * 1024 ** 3,
      maxBytes: 10 * 1024 ** 3,
      usageRatio: 0.85,
      matchCount: 42,
      pinnedCount: 4,
      pinnedBytes: 8.2 * 1024 ** 3,
      pinnedWarning: true,
    };

    const sampleAnalytics: AdminAnalyticsSummary = {
      mode: 'all',
      days: 14,
      matchCount: 42,
      completedCount: 40,
      avgDurationSec: 800,
      reportCategoryCounts: { balance: 5 },
      matchesWithErrors: 3,
      interviewCount: 12,
      avgFunRating: 4.3,
      difficultyCounts: { too_easy: 1, just_right: 8, too_hard: 3 },
      td: {
        avgWaveReached: 18.5,
        victoryRate: 0.25,
        topLeakedCreeps: [{ defName: 'armflea', count: 14 }],
        towerStats: [],
      },
    };

    const sampleDetail: AdminMatchDetailResponse = {
      meta: sampleMeta,
      reports: [
        {
          reportId: 'rep-1',
          reportSeq: 1,
          source: 'ui',
          category: 'bug',
          note: 'Error on wave 19',
          postGameNote: 'Happened right as boss spawned',
          playerNum: 0,
          playerName: 'Alice',
          receivedAt: '2026-12-20T10:10:00.000Z',
          approxGameSec: 450,
          gameFrame: 13500,
          context: {
            gameFrame: 13500,
            clock: '07:30',
            camera: { px: 100, pz: 200 },
            cursorWorld: { x: 512, z: 768 },
            selectedUnits: [{ defName: 'zzz_td_twr_llt', hp: 500, maxHp: 500 }],
            modeState: { wave: 19 },
            recentErrors: ['[LuaUI::Error] nil index in td_hud.lua:42'],
          },
        },
      ],
      telemetry: {
        gameMode: 'td',
        updatedAt: '2026-12-20T10:15:00.000Z',
        waves: [
          {
            wave: 19,
            domains: ['armored'],
            count: 20,
            totalHp: 12000,
            livesBefore: 10,
            livesAfter: 4,
            leakedByDef: { armbull: 6 },
            durationSec: 45,
            metalTotal: 420,
          },
        ],
        variant: 'versus',
        towers: {
          zzz_td_twr_doom: {
            built: 1,
            sold: 0,
            maxRank: 2,
            totalKills: 12,
            totalDamage: 6000,
            totalMetalInvested: 200,
          },
          zzz_td_twr_llt: {
            built: 8,
            sold: 1,
            maxRank: 3,
            totalKills: 45,
            totalDamage: 18000,
            towerWaves: 4.5,
            metalWaves: 800,
            totalMetalInvested: 1000,
          },
        },
      },
      interviews: [
        {
          matchId: 'match-td-99',
          playerName: 'Alice',
          submittedAt: '2026-12-20T10:16:00.000Z',
          funRating: 4,
          difficulty: 'too_hard',
          weakPicks: ['zzz_td_twr_llt'],
          unfairWave: 19,
          freeText: 'Wave 19 armored spike was rough',
        },
      ],
      files: {
        replayBytes: 1000,
        infologBytes: 500,
        scriptBytes: 300,
        telemetryBytes: 248,
        reportsBytes: 120,
        interviewsBytes: 90,
      },
    };

    const fetchSpy = vi.fn<typeof fetch>(async (url, init) => {
      const u = String(url);
      if (u === '/api/admin/auth/status') {
        return new Response(
          JSON.stringify({ configured: true, authenticated: authed }),
          { status: 200 },
        );
      }
      if (u === '/api/admin/auth/login') {
        const body = JSON.parse(String(init?.body));
        if (body.token === 'wrong') {
          return new Response(
            JSON.stringify({ error: 'UNAUTHORIZED', message: 'Invalid admin token' }),
            { status: 401 },
          );
        }
        authed = true;
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      if (u === '/api/admin/version') {
        return Response.json({ deployed: 'a'.repeat(40), master: 'b'.repeat(40), checkedAt: Date.now() });
      }
      if (u === '/api/admin/storage') {
        return new Response(JSON.stringify(sampleStorage), { status: 200 });
      }
      if (u.startsWith('/api/admin/matches?')) {
        return new Response(
          JSON.stringify({
            matches: [sampleMeta],
            total: 1,
            limit: 50,
            offset: 0,
          }),
          { status: 200 },
        );
      }
      if (u.startsWith('/api/admin/analytics/summary')) {
        return new Response(JSON.stringify(sampleAnalytics), { status: 200 });
      }
      if (u === '/api/admin/matches/match-td-99' && (!init?.method || init.method === 'GET')) {
        return new Response(JSON.stringify(sampleDetail), { status: 200 });
      }
      if (u === '/api/admin/matches/match-td-99' && init?.method === 'PATCH') {
        const patch = JSON.parse(String(init.body));
        Object.assign(sampleMeta, patch);
        return new Response(JSON.stringify(sampleMeta), { status: 200 });
      }
      if (u === '/api/admin/matches/match-td-99' && init?.method === 'DELETE') {
        return new Response(JSON.stringify({ ok: true, deleted: true }), {
          status: 200,
        });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });
    globalThis.fetch = fetchSpy;

    const portal = new AdminPortal(root);
    await portal.init();
    const rootNode = root as unknown as FakeNode;

    // 1. Login form shown, handles invalid token, then valid login
    const tokenInput = rootNode.querySelector('.admin-token-input');
    const loginForm = rootNode.querySelector('.admin-login-form');
    expect(tokenInput).not.toBeNull();
    if (tokenInput) tokenInput.value = 'wrong';
    loginForm?.dispatch('submit');
    await flushMicrotasks();
    expect(collectText(rootNode)).toContain('Invalid admin token');

    const tokenInput2 = rootNode.querySelector('.admin-token-input');
    const loginForm2 = rootNode.querySelector('.admin-login-form');
    if (tokenInput2) tokenInput2.value = 'good-token';
    loginForm2?.dispatch('submit');
    await flushMicrotasks();

    // 2. Storage bar + pinnedWarning + analytics + row rendered
    const dashboardText = collectText(rootNode);
    expect(dashboardText).toContain('8.5 GB / 10.0 GB used (42 matches, 4 pinned)');
    expect(dashboardText).toContain('Pinned matches exceed 80% of the archive budget');
    expect(dashboardText).toContain('TD Avg Wave');
    expect(rootNode.querySelector('.admin-tab-campaigns')?.textContent).toBe('Campaign balance');
    expect(dashboardText).toContain('Scavenger Siege');
    expect(formatLiveRoomMode({ mode: 'custom', gameMode: 'scav' })).toBe('Scavenger Siege');
    expect(dashboardText).toContain('Differs from master');
    expect(dashboardText).toContain('Deployed aaaaaaaaaa');
    expect(dashboardText).toContain('master bbbbbbbbbb');
    expect(dashboardText).toContain('Wave 19 DEFEAT');
    expect(dashboardText).toContain('2 err');

    // 3. Pin toggle calls PATCH
    const pinBtn = rootNode.querySelector('.admin-pin-btn');
    pinBtn?.click();
    await flushMicrotasks();
    expect(sampleMeta.pinned).toBe(true);

    // 4. Filter by mode triggers query
    const modeSelect = rootNode.querySelector('.admin-filter-mode');
    if (modeSelect) {
      modeSelect.value = 'td';
      modeSelect.dispatch('change');
    }
    await flushMicrotasks();
    expect(
      fetchSpy.mock.calls.some(([u]) => String(u).includes('/api/admin/matches?mode=td')),
    ).toBe(true);

    // 5. Clicking match row opens Detail Inspector with timeline, console errors, copy command, telemetry, interviews
    const row = rootNode.querySelector('.admin-match-row');
    row?.click();
    await flushMicrotasks();

    const detailText = collectText(rootNode);
    expect(detailText).toContain('[LuaUI::Error] nil index in td_hud.lua:42');
    expect(detailText).toContain('Light Laser');
    expect(detailText).toContain('all lanes combined');
    expect(detailText).toContain('Damage share');
    expect(detailText).toContain('75.0%');
    expect(detailText).toContain('4000');
    expect(detailText).toContain('22.50');
    expect(detailText).toContain('25.0%');
    expect(detailText).toContain('Wave 19 armored spike was rough');

    const copyBtn = rootNode.querySelector('.admin-copy-resume-btn');
    copyBtn?.click();
    await flushMicrotasks();
    expect(clipboardMock).toHaveBeenCalledWith(
      'matchId: match-td-99 | frame: 13500 (resume targetFrame=13500)',
    );
    expect(collectText(rootNode)).toContain('Copied!');

    // 6. Save Admin Notes & Tags
    const notesArea = rootNode.querySelector('.admin-notes-textarea');
    const tagsInput = rootNode.querySelector('.admin-tags-input');
    if (notesArea) notesArea.value = 'Confirmed armor scaling bug';
    if (tagsInput) tagsInput.value = 'td, verified, wave19';
    rootNode.querySelector('.admin-save-notes-btn')?.click();
    await flushMicrotasks();
    expect(sampleMeta.adminNotes).toBe('Confirmed armor scaling bug');
    expect(sampleMeta.tags).toEqual(['td', 'verified', 'wave19']);
    expect(collectText(rootNode)).toContain('Saved!');

    // 7. Two-click delete confirm (first click arms, second click deletes)
    const delBtn1 = rootNode.querySelector('.admin-delete-btn');
    expect(delBtn1?.textContent).toBe('Delete');
    delBtn1?.click();
    const delBtn2 = rootNode.querySelector('.admin-delete-btn');
    expect(delBtn2?.textContent).toBe('Confirm Delete?');
    delBtn2?.click();
    await flushMicrotasks();
    expect(
      fetchSpy.mock.calls.some(
        ([u, init]) =>
          String(u) === '/api/admin/matches/match-td-99' &&
          init?.method === 'DELETE',
      ),
    ).toBe(true);
  });

  it('renders MOBA, Standard and Hell Raptors telemetry in the detail inspector', async () => {
    const { root } = createFakeDom();
    const mobaMeta: MatchArchiveMeta = {
      matchId: 'match-moba-1',
      roomId: 'room-2',
      startedAt: '2026-12-20T11:00:00.000Z',
      durationSec: 1200,
      roomMode: 'custom',
      gameMode: 'moba',
      mapName: 'Summoners Rift',
      engineVersion: '2025.04',
      gameType: 'BAR',
      players: [],
      modOptions: {},
      outcome: { status: 'completed', result: 'victory' },
      pinned: false,
      reportCount: 0,
      clientErrorCount: 0,
      interviewCount: 0,
      totalBytes: 1024,
      hasReplay: false,
      hasInfolog: false,
      hasScript: false,
      hasTelemetry: true,
    };

    const stdMeta: MatchArchiveMeta = {
      ...mobaMeta,
      matchId: 'match-std-1',
      gameMode: 'standard',
      mapName: 'Red Comet',
    };
    const siegeMeta: MatchArchiveMeta = {
      ...stdMeta,
      matchId: 'match-siege-1',
      gameMode: 'siege',
    };

    let currentDetail: AdminMatchDetailResponse = {
      meta: mobaMeta,
      reports: [],
      telemetry: {
        gameMode: 'moba',
        updatedAt: '2026-12-20T11:20:00.000Z',
        blueKills: 14,
        redKills: 9,
        turretFallTimes: [{ side: 'red', lane: 'mid', tier: 1, timeSec: 420 }],
        champions: [
          {
            defName: 'zzz_moba_champ_vanguard',
            team: 0,
            lane: 'mid',
            level: 11,
            kills: 6,
            deaths: 2,
            assists: 4,
            gold: 5200,
          },
        ],
      },
      interviews: [],
      files: {
        replayBytes: null,
        infologBytes: null,
        scriptBytes: null,
        telemetryBytes: 512,
        reportsBytes: null,
        interviewsBytes: null,
      },
    };

    globalThis.fetch = vi.fn<typeof fetch>(async (url) => {
      const u = String(url);
      if (u === '/api/admin/auth/status') {
        return new Response(
          JSON.stringify({ configured: true, authenticated: true }),
          { status: 200 },
        );
      }
      if (u === '/api/admin/storage') {
        return new Response(
          JSON.stringify({
            archiveDir: '/tmp/a',
            usedBytes: 1024,
            maxBytes: 1024 ** 3,
            usageRatio: 0.001,
            matchCount: 2,
            pinnedCount: 0,
            pinnedBytes: 0,
            pinnedWarning: false,
          }),
          { status: 200 },
        );
      }
      if (u.startsWith('/api/admin/matches?')) {
        return new Response(
          JSON.stringify({
            matches: [mobaMeta, stdMeta, siegeMeta],
            total: 3,
            limit: 50,
            offset: 0,
          }),
          { status: 200 },
        );
      }
      if (u.startsWith('/api/admin/analytics/summary')) {
        return new Response(
          JSON.stringify({
            mode: 'all',
            days: 14,
            matchCount: 2,
            completedCount: 2,
            avgDurationSec: 1200,
            reportCategoryCounts: {},
            matchesWithErrors: 0,
            interviewCount: 0,
            avgFunRating: null,
            difficultyCounts: { too_easy: 0, just_right: 0, too_hard: 0 },
          }),
          { status: 200 },
        );
      }
      if (u === '/api/admin/matches/match-moba-1') {
        return new Response(JSON.stringify(currentDetail), { status: 200 });
      }
      if (u === '/api/admin/matches/match-siege-1') {
        return Response.json({
          ...currentDetail,
          meta: siegeMeta,
          telemetry: {
            gameMode: 'siege', updatedAt: '2026-12-20T11:20:00.000Z',
            extra: { siege: { anger: 100, waves: 6, queensKilled: 3, bonus: 0 } },
          },
        });
      }
      if (u === '/api/admin/matches/match-std-1') {
        return new Response(
          JSON.stringify({
            meta: stdMeta,
            reports: [],
            telemetry: {
              gameMode: 'standard',
              updatedAt: '2026-12-20T11:20:00.000Z',
              teamCount: 2,
              customUnitsEnabled: ['zzz_siege_walker'],
              customUnitsBuiltCount: 7,
            },
            interviews: [],
            files: {
              replayBytes: null,
              infologBytes: null,
              scriptBytes: null,
              telemetryBytes: 256,
              reportsBytes: null,
              interviewsBytes: null,
            },
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });

    const portal = new AdminPortal(root);
    await portal.init();
    const rootNode = root as unknown as FakeNode;
    const rows = rootNode.querySelectorAll('.admin-match-row');
    expect(rows).toHaveLength(3);
    expect(formatLiveRoomMode({ mode: 'custom', gameMode: 'siege' })).toBe('Hell Raptors');
    expect(collectText(rows[2])).toContain('Hell Raptors');
    expect(collectText(rootNode.querySelector('.admin-filter-mode')!)).toContain('Hell Raptors');

    rows[0]?.click();
    await flushMicrotasks();
    const mobaText = collectText(rootNode);
    expect(mobaText).toContain('Blue Kills: 14');
    expect(mobaText).toContain('zzz_moba_champ_vanguard');
    expect(mobaText).toContain('6/2/4');

    const rows2 = rootNode.querySelectorAll('.admin-match-row');
    rows2[1]?.click();
    await flushMicrotasks();
    const stdText = collectText(rootNode);
    expect(stdText).toContain('Team Count: 2');
    expect(stdText).toContain('zzz_siege_walker');
    expect(stdText).toContain('Custom Units Built: 7');

    rootNode.querySelectorAll('.admin-match-row')[2].click();
    await flushMicrotasks();
    const siegeText = collectText(rootNode);
    expect(siegeText).toContain('Raptor anger: 100%');
    expect(siegeText).toContain('Bonus waves: 6');
    expect(siegeText).toContain('Queens killed: 3');
    expect(siegeText).toContain('Income bonus: 0%');
    expect(siegeText).not.toContain('Custom Units Built');
  });

  it('discards stale refreshDashboard responses so slow earlier filters never overwrite newer results', async () => {
    const { root } = createFakeDom();
    let resolveSlowAll!: (res: Response) => void;
    let matchesCallCount = 0;

    const makeMeta = (matchId: string, mapName: string): MatchArchiveMeta => ({
      matchId,
      roomId: 'r1',
      startedAt: '2026-12-20T10:00:00.000Z',
      durationSec: 600,
      roomMode: 'custom',
      gameMode: 'td',
      mapName,
      engineVersion: '2025.04',
      gameType: 'BAR',
      players: [],
      modOptions: {},
      outcome: { status: 'completed', result: 'victory' },
      pinned: false,
      reportCount: 0,
      clientErrorCount: 0,
      interviewCount: 0,
      totalBytes: 100,
      hasReplay: false,
      hasInfolog: false,
      hasScript: false,
      hasTelemetry: false,
    });

    globalThis.fetch = vi.fn<typeof fetch>((url) => {
      const u = String(url);
      if (u === '/api/admin/auth/status') {
        return Promise.resolve(
          new Response(
            JSON.stringify({ configured: true, authenticated: true }),
            { status: 200 },
          ),
        );
      }
      if (u === '/api/admin/storage') {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              archiveDir: '/tmp/a',
              usedBytes: 100,
              maxBytes: 1024,
              usageRatio: 0.1,
              matchCount: 1,
              pinnedCount: 0,
              pinnedBytes: 0,
              pinnedWarning: false,
            }),
            { status: 200 },
          ),
        );
      }
      if (u.startsWith('/api/admin/analytics/summary')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              mode: 'all',
              days: 14,
              matchCount: 1,
              completedCount: 1,
              avgDurationSec: 600,
              reportCategoryCounts: {},
              matchesWithErrors: 0,
              interviewCount: 0,
              avgFunRating: null,
              difficultyCounts: { too_easy: 0, just_right: 0, too_hard: 0 },
            }),
            { status: 200 },
          ),
        );
      }
      if (u.startsWith('/api/admin/matches?')) {
        matchesCallCount += 1;
        if (matchesCallCount === 1) {
          return new Promise<Response>((resolve) => {
            resolveSlowAll = resolve;
          });
        }
        return Promise.resolve(
          new Response(
            JSON.stringify({
              matches: [makeMeta('fast-match', 'Newer Filter Map')],
              total: 1,
              limit: 50,
              offset: 0,
            }),
            { status: 200 },
          ),
        );
      }
      return Promise.resolve(new Response(JSON.stringify({}), { status: 200 }));
    });

    const portal = new AdminPortal(root);
    const initPromise = portal.init();
    await flushMicrotasks();

    // Trigger a newer filter while initial refreshDashboard() is still in flight
    const modeSelect = (root as unknown as FakeNode).querySelector(
      '.admin-filter-mode',
    );
    expect(modeSelect).not.toBeNull();
    if (modeSelect) {
      modeSelect.value = 'td';
      modeSelect.dispatch('change');
    }
    await flushMicrotasks();

    expect(collectText(root as unknown as FakeNode)).toContain(
      'Newer Filter Map',
    );

    // Resolve the slow earlier response after the newer filter already rendered
    resolveSlowAll(
      new Response(
        JSON.stringify({
          matches: [makeMeta('stale-match', 'Stale Earlier Map')],
          total: 1,
          limit: 50,
          offset: 0,
        }),
        { status: 200 },
      ),
    );
    await initPromise;
    await flushMicrotasks();

    const finalText = collectText(root as unknown as FakeNode);
    expect(finalText).toContain('Newer Filter Map');
    expect(finalText).not.toContain('Stale Earlier Map');
  });

  it('preserves unsaved admin notes and tags across selecting another timeline report pill', async () => {
    const { root } = createFakeDom();
    const meta: MatchArchiveMeta = {
      matchId: 'match-notes-1',
      roomId: 'room-1',
      startedAt: '2026-12-20T10:00:00.000Z',
      durationSec: 600,
      roomMode: 'custom',
      gameMode: 'td',
      mapName: 'Full Metal Plate 1.7',
      engineVersion: '2025.04',
      gameType: 'BAR',
      players: [],
      modOptions: {},
      outcome: { status: 'completed', result: 'victory' },
      pinned: false,
      adminNotes: 'Saved server note',
      tags: ['saved-tag'],
      reportCount: 2,
      clientErrorCount: 0,
      interviewCount: 0,
      totalBytes: 512,
      hasReplay: false,
      hasInfolog: false,
      hasScript: false,
      hasTelemetry: false,
    };

    const detail: AdminMatchDetailResponse = {
      meta,
      reports: [
        {
          reportId: 'rep-1',
          reportSeq: 1,
          source: 'ui',
          category: 'bug',
          note: 'First report',
          playerNum: 0,
          playerName: 'Alice',
          receivedAt: '2026-12-20T10:02:00.000Z',
          approxGameSec: 120,
          gameFrame: 3600,
        },
        {
          reportId: 'rep-2',
          reportSeq: 2,
          source: 'chat',
          category: 'balance',
          note: 'Second report',
          playerNum: 1,
          playerName: 'Bob',
          receivedAt: '2026-12-20T10:05:00.000Z',
          approxGameSec: 300,
          gameFrame: 9000,
        },
      ],
      telemetry: null,
      interviews: [],
      files: {
        replayBytes: null,
        infologBytes: null,
        scriptBytes: null,
        telemetryBytes: null,
        reportsBytes: 128,
        interviewsBytes: null,
      },
    };

    globalThis.fetch = vi.fn<typeof fetch>(async (url) => {
      const u = String(url);
      if (u === '/api/admin/auth/status') {
        return new Response(
          JSON.stringify({ configured: true, authenticated: true }),
          { status: 200 },
        );
      }
      if (u === '/api/admin/storage') {
        return new Response(
          JSON.stringify({
            archiveDir: '/tmp/a',
            usedBytes: 512,
            maxBytes: 1024,
            usageRatio: 0.5,
            matchCount: 1,
            pinnedCount: 0,
            pinnedBytes: 0,
            pinnedWarning: false,
          }),
          { status: 200 },
        );
      }
      if (u.startsWith('/api/admin/matches?')) {
        return new Response(
          JSON.stringify({ matches: [meta], total: 1, limit: 50, offset: 0 }),
          { status: 200 },
        );
      }
      if (u.startsWith('/api/admin/analytics/summary')) {
        return new Response(
          JSON.stringify({
            mode: 'all',
            days: 14,
            matchCount: 1,
            completedCount: 1,
            avgDurationSec: 600,
            reportCategoryCounts: { bug: 1, balance: 1 },
            matchesWithErrors: 0,
            interviewCount: 0,
            avgFunRating: null,
            difficultyCounts: { too_easy: 0, just_right: 0, too_hard: 0 },
          }),
          { status: 200 },
        );
      }
      if (u === '/api/admin/matches/match-notes-1') {
        return new Response(JSON.stringify(detail), { status: 200 });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });

    const portal = new AdminPortal(root);
    await portal.init();
    const rootNode = root as unknown as FakeNode;
    rootNode.querySelector('.admin-match-row')?.click();
    await flushMicrotasks();

    const notesArea = rootNode.querySelector('.admin-notes-textarea');
    const tagsInput = rootNode.querySelector('.admin-tags-input');
    expect(notesArea).not.toBeNull();
    expect(tagsInput).not.toBeNull();
    if (notesArea) {
      notesArea.value = 'Unsaved admin triage notes';
      notesArea.dispatch('input');
    }
    if (tagsInput) {
      tagsInput.value = 'unsaved-tag, priority';
      tagsInput.dispatch('input');
    }

    // Click second timeline report pill -> triggers full re-render
    const secondPill = rootNode.querySelector('[data-report-id="rep-2"]');
    expect(secondPill).not.toBeNull();
    secondPill?.click();

    expect(collectText(rootNode)).toContain('Second report');
    expect(rootNode.querySelector('.admin-notes-textarea')?.value).toBe(
      'Unsaved admin triage notes',
    );
    expect(rootNode.querySelector('.admin-tags-input')?.value).toBe(
      'unsaved-tag, priority',
    );
  });

  it('recovers cleanly from an empty paginated page and strips both /admin and #admin on back navigation', async () => {
    expect(buildLobbyUrlFromAdmin('/admin', '#admin')).toBe('/');
    expect(buildLobbyUrlFromAdmin('/admin/matches', '#admin')).toBe('/');
    expect(buildLobbyUrlFromAdmin('/room/abc', '#admin')).toBe('/room/abc');
    expect(buildLobbyUrlFromAdmin('/admin', '')).toBe('/');

    const { root } = createFakeDom();
    const page1Meta: MatchArchiveMeta = {
      matchId: 'match-p1',
      roomId: 'room-1',
      startedAt: '2026-12-20T10:00:00.000Z',
      durationSec: 300,
      roomMode: 'custom',
      gameMode: 'standard',
      mapName: 'Page 1 Recovered Map',
      engineVersion: '2025.04',
      gameType: 'BAR',
      players: [],
      modOptions: {},
      outcome: { status: 'completed', result: 'victory' },
      pinned: false,
      reportCount: 0,
      clientErrorCount: 0,
      interviewCount: 0,
      totalBytes: 100,
      hasReplay: false,
      hasInfolog: false,
      hasScript: false,
      hasTelemetry: false,
    };

    const matchQueries: string[] = [];
    globalThis.fetch = vi.fn<typeof fetch>(async (url) => {
      const u = String(url);
      if (u === '/api/admin/auth/status') {
        return new Response(
          JSON.stringify({ configured: true, authenticated: true }),
          { status: 200 },
        );
      }
      if (u === '/api/admin/storage') {
        return new Response(
          JSON.stringify({
            archiveDir: '/tmp/a',
            usedBytes: 100,
            maxBytes: 1024,
            usageRatio: 0.1,
            matchCount: 50,
            pinnedCount: 0,
            pinnedBytes: 0,
            pinnedWarning: false,
          }),
          { status: 200 },
        );
      }
      if (u.startsWith('/api/admin/analytics/summary')) {
        return new Response(
          JSON.stringify({
            mode: 'all',
            days: 14,
            matchCount: 50,
            completedCount: 50,
            avgDurationSec: 300,
            reportCategoryCounts: {},
            matchesWithErrors: 0,
            interviewCount: 0,
            avgFunRating: null,
            difficultyCounts: { too_easy: 0, just_right: 0, too_hard: 0 },
          }),
          { status: 200 },
        );
      }
      if (u.startsWith('/api/admin/matches?')) {
        matchQueries.push(u);
        if (u.includes('offset=50')) {
          return new Response(
            JSON.stringify({ matches: [], total: 50, limit: 50, offset: 50 }),
            { status: 200 },
          );
        }
        return new Response(
          JSON.stringify({
            matches: [page1Meta],
            total: 50,
            limit: 50,
            offset: 0,
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });

    const portal = new AdminPortal(root);
    // Simulate being on page 2 (offset=50) right as the last item on page 2 was removed
    (portal as unknown as { offset: number }).offset = 50;
    await portal.init();
    await flushMicrotasks();

    expect(matchQueries.some((q) => q.includes('offset=50'))).toBe(true);
    expect(matchQueries.some((q) => q.includes('offset=0'))).toBe(true);
    expect(collectText(root as unknown as FakeNode)).toContain(
      'Page 1 Recovered Map',
    );
  });

  it('does not clobber active draft notes/tags when an earlier Save Notes PATCH resolves after editing or switching matches', async () => {
    const { root } = createFakeDom();
    const metaA: MatchArchiveMeta = {
      matchId: 'match-a',
      roomId: 'r1',
      startedAt: '2026-12-20T10:00:00.000Z',
      durationSec: 300,
      roomMode: 'custom',
      gameMode: 'td',
      mapName: 'Map A',
      engineVersion: '2025.04',
      gameType: 'BAR',
      players: [],
      modOptions: {},
      outcome: { status: 'completed', result: 'victory' },
      pinned: false,
      adminNotes: 'Initial A',
      tags: ['a'],
      reportCount: 0,
      clientErrorCount: 0,
      interviewCount: 0,
      totalBytes: 100,
      hasReplay: false,
      hasInfolog: false,
      hasScript: false,
      hasTelemetry: false,
    };
    const metaB: MatchArchiveMeta = {
      ...metaA,
      matchId: 'match-b',
      mapName: 'Map B',
      adminNotes: 'Initial B',
      tags: ['b'],
    };

    const patchResolvers: Array<(res: Response) => void> = [];
    globalThis.fetch = vi.fn<typeof fetch>((url, init) => {
      const u = String(url);
      if (u === '/api/admin/auth/status') {
        return Promise.resolve(
          new Response(
            JSON.stringify({ configured: true, authenticated: true }),
            { status: 200 },
          ),
        );
      }
      if (u === '/api/admin/storage') {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              archiveDir: '/tmp/a',
              usedBytes: 200,
              maxBytes: 1024,
              usageRatio: 0.2,
              matchCount: 2,
              pinnedCount: 0,
              pinnedBytes: 0,
              pinnedWarning: false,
            }),
            { status: 200 },
          ),
        );
      }
      if (u.startsWith('/api/admin/analytics/summary')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              mode: 'all',
              days: 14,
              matchCount: 2,
              completedCount: 2,
              avgDurationSec: 300,
              reportCategoryCounts: {},
              matchesWithErrors: 0,
              interviewCount: 0,
              avgFunRating: null,
              difficultyCounts: { too_easy: 0, just_right: 0, too_hard: 0 },
            }),
            { status: 200 },
          ),
        );
      }
      if (u.startsWith('/api/admin/matches?')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              matches: [metaA, metaB],
              total: 2,
              limit: 50,
              offset: 0,
            }),
            { status: 200 },
          ),
        );
      }
      if (u === '/api/admin/matches/match-a' && (!init?.method || init.method === 'GET')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              meta: metaA,
              reports: [],
              telemetry: null,
              interviews: [],
              files: {
                replayBytes: null,
                infologBytes: null,
                scriptBytes: null,
                telemetryBytes: null,
                reportsBytes: null,
                interviewsBytes: null,
              },
            }),
            { status: 200 },
          ),
        );
      }
      if (u === '/api/admin/matches/match-b' && (!init?.method || init.method === 'GET')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              meta: metaB,
              reports: [],
              telemetry: null,
              interviews: [],
              files: {
                replayBytes: null,
                infologBytes: null,
                scriptBytes: null,
                telemetryBytes: null,
                reportsBytes: null,
                interviewsBytes: null,
              },
            }),
            { status: 200 },
          ),
        );
      }
      if (u === '/api/admin/matches/match-a' && init?.method === 'PATCH') {
        return new Promise<Response>((resolve) => {
          patchResolvers.push(resolve);
        });
      }
      return Promise.resolve(new Response(JSON.stringify({}), { status: 200 }));
    });

    const portal = new AdminPortal(root);
    await portal.init();
    const rootNode = root as unknown as FakeNode;

    // 1. Open Match A, type and click Save Notes while PATCH stays in flight
    rootNode.querySelectorAll('.admin-match-row')[0]?.click();
    await flushMicrotasks();

    const notesA = rootNode.querySelector('.admin-notes-textarea');
    if (notesA) {
      notesA.value = 'First saved A';
      notesA.dispatch('input');
    }
    rootNode.querySelector('.admin-save-notes-btn')?.click();

    // Case B: Keep typing newer edits in Match A while PATCH #1 is still in flight
    if (notesA) {
      notesA.value = 'Newer unsaved edit in A';
      notesA.dispatch('input');
    }
    expect(rootNode.querySelector('.admin-save-status')?.textContent).toBe('');

    patchResolvers[0]?.(
      new Response(
        JSON.stringify({ ...metaA, adminNotes: 'First saved A', tags: ['a'] }),
        { status: 200 },
      ),
    );
    await flushMicrotasks();

    // Newer unsaved edit in A must NOT be overwritten by resolving PATCH #1
    expect(rootNode.querySelector('.admin-notes-textarea')?.value).toBe(
      'Newer unsaved edit in A',
    );
    expect(rootNode.querySelector('.admin-save-status')?.textContent).toBe('');

    // 2. Click Save Notes again on Match A, then immediately switch to Match B before PATCH #2 resolves
    rootNode.querySelector('.admin-save-notes-btn')?.click();
    rootNode.querySelectorAll('.admin-match-row')[1]?.click();
    await flushMicrotasks();

    expect(rootNode.querySelector('.admin-notes-textarea')?.value).toBe(
      'Initial B',
    );

    patchResolvers[1]?.(
      new Response(
        JSON.stringify({
          ...metaA,
          adminNotes: 'Newer unsaved edit in A',
          tags: ['a'],
        }),
        { status: 200 },
      ),
    );
    await flushMicrotasks();

    // Match B's draft and status must remain completely intact
    expect(rootNode.querySelector('.admin-notes-textarea')?.value).toBe(
      'Initial B',
    );
    expect(rootNode.querySelector('.admin-tags-input')?.value).toBe('b');
    expect(rootNode.querySelector('.admin-save-status')?.textContent).toBe('');
  });

  it('fetches and renders Live Lobbies capacity, system stats, and active/waiting rooms', async () => {
    const { root } = createFakeDom();
    const liveResponse: AdminLiveRoomsResponse = {
      capacity: {
        total: 5,
        inUse: 2,
        available: 3,
        basePort: 8452,
        maxPort: 8456,
      },
      system: {
        cpuCount: 16,
        loadAvg1m: 1.42,
        totalMemBytes: 32 * 1024 ** 3,
        freeMemBytes: 20 * 1024 ** 3,
        processRssBytes: 256 * 1024 ** 2,
        replayBufferBytes: 64 * 1024 ** 2,
      },
      rooms: [
        {
          roomId: 'room-live-1',
          title: 'Friday Night 4v4',
          mode: 'custom',
          gameMode: 'standard',
          mapName: 'Supreme Isthmus v2',
          hostName: 'Alice',
          humanPlayerCount: 6,
          connectedCount: 5,
          hasPasscode: true,
          matchStatus: 'LIVE',
          assignedPort: 8452,
          matchStartedAt: '2026-12-20T12:00:00.000Z',
          durationSeconds: 750,
          processCount: 3,
          createdAt: '2026-12-20T11:50:00.000Z',
          idleSince: null,
        },
        {
          roomId: 'room-live-2',
          title: 'Rift Scrim',
          mode: 'custom',
          gameMode: 'moba',
          mapName: 'Rifted_V2',
          hostName: 'Carol',
          humanPlayerCount: 4,
          connectedCount: 4,
          hasPasscode: false,
          matchStatus: 'SYNC_BARRIER',
          assignedPort: 8453,
          matchStartedAt: '2026-12-20T12:10:00.000Z',
          durationSeconds: 95,
          processCount: 2,
          createdAt: '2026-12-20T12:05:00.000Z',
          idleSince: null,
        },
        {
          roomId: 'room-wait-1',
          title: 'TD Chill Lobby',
          mode: 'custom',
          gameMode: 'td',
          mapName: 'Full Metal Plate 1.7',
          hostName: 'Bob',
          humanPlayerCount: 2,
          connectedCount: 2,
          hasPasscode: false,
          matchStatus: 'IDLE',
          assignedPort: null,
          matchStartedAt: null,
          durationSeconds: null,
          processCount: 0,
          createdAt: '2026-12-20T12:12:00.000Z',
          idleSince: null,
        },
        {
          roomId: 'room-wait-2',
          title: 'Alt Timeline',
          mode: 'resume',
          gameMode: 'resume',
          mapName: 'Red Comet Remake 1.8',
          hostName: 'Dave',
          humanPlayerCount: 3,
          connectedCount: 2,
          hasPasscode: false,
          matchStatus: 'STOPPED',
          assignedPort: null,
          matchStartedAt: null,
          durationSeconds: null,
          processCount: 0,
          createdAt: '2026-12-20T12:14:00.000Z',
          idleSince: null,
        },
      ],
    };

    globalThis.fetch = vi.fn<typeof fetch>(async (url) => {
      const u = String(url);
      if (u === '/api/admin/auth/status') {
        return new Response(
          JSON.stringify({ configured: true, authenticated: true }),
          { status: 200 },
        );
      }
      if (u === '/api/admin/rooms') {
        return new Response(JSON.stringify(liveResponse), { status: 200 });
      }
      if (u === '/api/admin/storage') {
        return new Response(
          JSON.stringify({
            archiveDir: '/tmp/a',
            usedBytes: 1024,
            maxBytes: 1024 ** 3,
            usageRatio: 0.001,
            matchCount: 0,
            pinnedCount: 0,
            pinnedBytes: 0,
            pinnedWarning: false,
          }),
          { status: 200 },
        );
      }
      if (u.startsWith('/api/admin/matches?')) {
        return new Response(
          JSON.stringify({ matches: [], total: 0, limit: 50, offset: 0 }),
          { status: 200 },
        );
      }
      if (u.startsWith('/api/admin/analytics/summary')) {
        return new Response(
          JSON.stringify({
            mode: 'all',
            days: 14,
            matchCount: 0,
            completedCount: 0,
            avgDurationSec: 0,
            reportCategoryCounts: {},
            matchesWithErrors: 0,
            interviewCount: 0,
            avgFunRating: null,
            difficultyCounts: { too_easy: 0, just_right: 0, too_hard: 0 },
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });

    const portal = new AdminPortal(root);
    await portal.init();

    const rootNode = root as unknown as FakeNode;
    const liveSection = rootNode.querySelector('.admin-live-lobbies-panel');
    expect(liveSection).not.toBeNull();

    const liveText = collectText(liveSection!);
    expect(liveText).toContain('Live Lobbies');
    expect(liveText).toContain('2 / 5');
    expect(liveText).toContain('2'); // waiting room count
    expect(liveText).toContain('16');
    expect(liveText).toContain('1.42');
    expect(liveText).toContain('12.0 GB / 32.0 GB');
    expect(liveText).toContain('256.0 MB');
    expect(liveText).toContain('64.0 MB');

    const rows = liveSection!.querySelectorAll('.admin-live-room-row');
    expect(rows).toHaveLength(4);

    expect(liveText).toContain('Friday Night 4v4');
    expect(liveText).toContain('Standard');
    expect(liveText).not.toContain('Custom Game');
    expect(liveText).toContain('Supreme Isthmus v2');
    expect(liveText).toContain('Alice');
    expect(liveText).toContain('8452');
    expect(liveText).toContain('12:30');
    expect(liveText).toContain('3');

    expect(liveText).toContain('Rift Scrim');
    expect(liveText).toContain('MOBA');
    expect(liveText).toContain('8453');
    expect(liveText).toContain('1:35');

    expect(liveText).toContain('TD Chill Lobby');
    expect(liveText).toContain('TD');
    expect(liveText).toContain('Bob');

    expect(liveText).toContain('Alt Timeline');
    expect(liveText).toContain('Resume');
    expect(liveText).toContain('Dave');

    // Only active matches show Stop Match; all rooms show Close Lobby
    const stopButtons = liveSection!.querySelectorAll('.admin-live-stop-btn');
    const closeButtons = liveSection!.querySelectorAll('.admin-live-close-btn');
    expect(stopButtons).toHaveLength(2);
    expect(closeButtons).toHaveLength(4);

    portal.destroy();
  });

  it('requires inline confirmation for Stop Match and Close Lobby and refreshes live lobbies', async () => {
    const { root } = createFakeDom();
    let roomsState: AdminLiveRoomsResponse = {
      capacity: {
        total: 5,
        inUse: 1,
        available: 4,
        basePort: 8452,
        maxPort: 8456,
      },
      system: {
        cpuCount: 8,
        loadAvg1m: 0.75,
        totalMemBytes: 16 * 1024 ** 3,
        freeMemBytes: 10 * 1024 ** 3,
        processRssBytes: 128 * 1024 ** 2,
        replayBufferBytes: 0,
      },
      rooms: [
        {
          roomId: 'room-active',
          title: 'Active Match Room',
          mode: 'custom',
          gameMode: 'standard',
          mapName: 'Comet Catcher',
          hostName: 'Alice',
          humanPlayerCount: 2,
          connectedCount: 2,
          hasPasscode: false,
          matchStatus: 'LIVE',
          assignedPort: 8452,
          matchStartedAt: '2026-12-20T12:00:00.000Z',
          durationSeconds: 120,
          processCount: 1,
          createdAt: '2026-12-20T11:55:00.000Z',
          idleSince: null,
        },
        {
          roomId: 'room-waiting',
          title: 'Waiting Room',
          mode: 'custom',
          gameMode: 'td',
          mapName: 'Full Metal Plate 1.7',
          hostName: 'Bob',
          humanPlayerCount: 1,
          connectedCount: 1,
          hasPasscode: false,
          matchStatus: 'IDLE',
          assignedPort: null,
          matchStartedAt: null,
          durationSeconds: null,
          processCount: 0,
          createdAt: '2026-12-20T11:58:00.000Z',
          idleSince: null,
        },
      ],
    };

    const fetchSpy = vi.fn<typeof fetch>(async (url, init) => {
      const u = String(url);
      if (u === '/api/admin/auth/status') {
        return new Response(
          JSON.stringify({ configured: true, authenticated: true }),
          { status: 200 },
        );
      }
      if (u === '/api/admin/rooms' && (!init?.method || init.method === 'GET')) {
        return new Response(JSON.stringify(roomsState), { status: 200 });
      }
      if (u === '/api/admin/rooms/room-active/stop' && init?.method === 'POST') {
        roomsState = {
          ...roomsState,
          capacity: { ...roomsState.capacity, inUse: 0, available: 5 },
          rooms: [
            {
              ...roomsState.rooms[0]!,
              matchStatus: 'STOPPED',
              assignedPort: null,
              matchStartedAt: null,
              durationSeconds: null,
              processCount: 0,
            },
            roomsState.rooms[1]!,
          ],
        };
        return new Response(JSON.stringify({ ok: true, state: null }), {
          status: 200,
        });
      }
      if (u === '/api/admin/rooms/room-waiting' && init?.method === 'DELETE') {
        roomsState = {
          ...roomsState,
          rooms: roomsState.rooms.filter((r) => r.roomId !== 'room-waiting'),
        };
        return new Response(JSON.stringify({ ok: true, deleted: true }), {
          status: 200,
        });
      }
      if (u === '/api/admin/storage') {
        return new Response(
          JSON.stringify({
            archiveDir: '/tmp/a',
            usedBytes: 100,
            maxBytes: 1024,
            usageRatio: 0.1,
            matchCount: 0,
            pinnedCount: 0,
            pinnedBytes: 0,
            pinnedWarning: false,
          }),
          { status: 200 },
        );
      }
      if (u.startsWith('/api/admin/matches?')) {
        return new Response(
          JSON.stringify({ matches: [], total: 0, limit: 50, offset: 0 }),
          { status: 200 },
        );
      }
      if (u.startsWith('/api/admin/analytics/summary')) {
        return new Response(
          JSON.stringify({
            mode: 'all',
            days: 14,
            matchCount: 0,
            completedCount: 0,
            avgDurationSec: 0,
            reportCategoryCounts: {},
            matchesWithErrors: 0,
            interviewCount: 0,
            avgFunRating: null,
            difficultyCounts: { too_easy: 0, just_right: 0, too_hard: 0 },
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });
    globalThis.fetch = fetchSpy;

    const portal = new AdminPortal(root);
    await portal.init();
    const rootNode = root as unknown as FakeNode;

    // 1. First click on Stop Match arms inline confirmation without calling POST
    const stopBtn1 = rootNode.querySelector('.admin-live-stop-btn');
    expect(stopBtn1?.textContent).toBe('Stop Match');
    stopBtn1?.click();

    expect(
      fetchSpy.mock.calls.some(([u]) => String(u).includes('/stop')),
    ).toBe(false);
    expect(rootNode.querySelector('.admin-live-confirm-stop-btn')).not.toBeNull();
    expect(rootNode.querySelector('.admin-live-cancel-action-btn')).not.toBeNull();

    // Cancel clears confirmation without calling POST
    rootNode.querySelector('.admin-live-cancel-action-btn')?.click();
    expect(rootNode.querySelector('.admin-live-confirm-stop-btn')).toBeNull();
    expect(
      fetchSpy.mock.calls.some(([u]) => String(u).includes('/stop')),
    ).toBe(false);

    // 2. Re-arm and confirm Stop Match -> invokes POST /api/admin/rooms/room-active/stop & refreshes
    rootNode.querySelector('.admin-live-stop-btn')?.click();
    rootNode.querySelector('.admin-live-confirm-stop-btn')?.click();
    await flushMicrotasks();

    expect(
      fetchSpy.mock.calls.some(
        ([u, init]) =>
          String(u) === '/api/admin/rooms/room-active/stop' &&
          init?.method === 'POST',
      ),
    ).toBe(true);
    const afterStopText = collectText(
      rootNode.querySelector('.admin-live-lobbies-panel')!,
    );
    expect(afterStopText).toContain('0 / 5');
    expect(afterStopText).toContain('Waiting Room');

    // 3. First click on Close Lobby for Waiting Room arms inline confirmation without calling DELETE
    const waitingRow = rootNode.querySelector('[data-room-id="room-waiting"]');
    const closeWaitingBtn = waitingRow?.querySelector('.admin-live-close-btn');
    expect(closeWaitingBtn).not.toBeNull();
    closeWaitingBtn?.click();
    expect(
      fetchSpy.mock.calls.some(
        ([u, init]) =>
          String(u) === '/api/admin/rooms/room-waiting' &&
          init?.method === 'DELETE',
      ),
    ).toBe(false);

    const confirmCloseBtn = rootNode.querySelector(
      '.admin-live-confirm-close-btn',
    );
    expect(confirmCloseBtn).not.toBeNull();
    confirmCloseBtn?.click();
    await flushMicrotasks();

    expect(
      fetchSpy.mock.calls.some(
        ([u, init]) =>
          String(u) === '/api/admin/rooms/room-waiting' &&
          init?.method === 'DELETE',
      ),
    ).toBe(true);

    const afterCloseText = collectText(
      rootNode.querySelector('.admin-live-lobbies-panel')!,
    );
    expect(afterCloseText).not.toContain('Waiting Room');
    expect(afterCloseText).toContain('Active Match Room');

    // 4. Manual refresh button triggers GET /api/admin/rooms
    const roomsGetCountBefore = fetchSpy.mock.calls.filter(
      ([u, init]) =>
        String(u) === '/api/admin/rooms' && (!init?.method || init.method === 'GET'),
    ).length;
    rootNode.querySelector('.admin-live-refresh-btn')?.click();
    await flushMicrotasks();
    const roomsGetCountAfter = fetchSpy.mock.calls.filter(
      ([u, init]) =>
        String(u) === '/api/admin/rooms' && (!init?.method || init.method === 'GET'),
    ).length;
    expect(roomsGetCountAfter).toBe(roomsGetCountBefore + 1);

    portal.destroy();
  });

  it('shows live lobbies error without breaking Match Archive and clears refresh timer on destroy', async () => {
    vi.useFakeTimers();
    try {
      const { root } = createFakeDom();
      const archivedMeta: MatchArchiveMeta = {
        matchId: 'match-archive-ok',
        roomId: 'r-ok',
        startedAt: '2026-12-20T10:00:00.000Z',
        durationSec: 300,
        roomMode: 'custom',
        gameMode: 'standard',
        mapName: 'Red Comet',
        engineVersion: '2025.04',
        gameType: 'BAR',
        players: [],
        modOptions: {},
        outcome: { status: 'completed', result: 'victory' },
        pinned: false,
        reportCount: 0,
        clientErrorCount: 0,
        interviewCount: 0,
        totalBytes: 100,
        hasReplay: false,
        hasInfolog: false,
        hasScript: false,
        hasTelemetry: false,
      };

      let roomsFetchCount = 0;
      globalThis.fetch = vi.fn<typeof fetch>(async (url) => {
        const u = String(url);
        if (u === '/api/admin/auth/status') {
          return new Response(
            JSON.stringify({ configured: true, authenticated: true }),
            { status: 200 },
          );
        }
        if (u === '/api/admin/rooms') {
          roomsFetchCount += 1;
          return new Response(
            JSON.stringify({ error: 'INTERNAL', message: 'Pool probe failed' }),
            { status: 500 },
          );
        }
        if (u === '/api/admin/storage') {
          return new Response(
            JSON.stringify({
              archiveDir: '/tmp/a',
              usedBytes: 100,
              maxBytes: 1024,
              usageRatio: 0.1,
              matchCount: 1,
              pinnedCount: 0,
              pinnedBytes: 0,
              pinnedWarning: false,
            }),
            { status: 200 },
          );
        }
        if (u.startsWith('/api/admin/matches?')) {
          return new Response(
            JSON.stringify({
              matches: [archivedMeta],
              total: 1,
              limit: 50,
              offset: 0,
            }),
            { status: 200 },
          );
        }
        if (u.startsWith('/api/admin/analytics/summary')) {
          return new Response(
            JSON.stringify({
              mode: 'all',
              days: 14,
              matchCount: 1,
              completedCount: 1,
              avgDurationSec: 300,
              reportCategoryCounts: {},
              matchesWithErrors: 0,
              interviewCount: 0,
              avgFunRating: null,
              difficultyCounts: { too_easy: 0, just_right: 0, too_hard: 0 },
            }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({}), { status: 200 });
      });

      const portal = new AdminPortal(root);
      await portal.init();
      const rootNode = root as unknown as FakeNode;
      const text = collectText(rootNode);
      expect(text).toContain('Pool probe failed');
      expect(text).toContain('Red Comet');
      expect(roomsFetchCount).toBe(1);

      // Auto-refresh fires after 10s
      await vi.advanceTimersByTimeAsync(10_000);
      expect(roomsFetchCount).toBe(2);

      // destroy() cancels any further scheduled refreshes
      portal.destroy();
      await vi.advanceTimersByTimeAsync(30_000);
      expect(roomsFetchCount).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('PostGameInterview server expiration guard', () => {
  it('stays hidden across subsequent room_state broadcasts when server reports expired=true', async () => {
    const { root } = createFakeDom();
    globalThis.fetch = vi.fn<typeof fetch>(async () => {
      return new Response(
        JSON.stringify({
          interview: null,
          myReports: [],
          expiresAt: new Date(Date.now() - 1000).toISOString(),
          expired: true,
        }),
        { status: 200 },
      );
    });

    const component = new PostGameInterview(root);
    // Simulate client clock skew where client thinks window is still open
    const skewedSummary = makeSummary({ matchId: 'match-server-expired' });
    component.render(makeRoomState(skewedSummary), 'Alice', 'tok');
    await flushMicrotasks();

    const rootNode = root as unknown as FakeNode;
    expect(rootNode.hidden).toBe(true);
    expect(rootNode.children).toHaveLength(0);

    // Subsequent room_state broadcast for the same matchId must NOT unhide it
    component.render(makeRoomState(skewedSummary), 'Alice', 'tok');
    expect(rootNode.hidden).toBe(true);
    expect(rootNode.children).toHaveLength(0);
  });
});

it('opens player history from a versioned TD squad and follows the archive link', async () => {
  const { root } = createFakeDom();
  const view = root as unknown as FakeNode;
  const player = {
    displayName: 'Cool Player',
    playerKey: 'cool_player',
    matchesPlayed: 1,
    modeBreakdown: { td: 1 },
  };
  const match = {
    matchId: 'game',
    startedAt: new Date().toISOString(),
    hasArchive: true,
    teammates: [],
    opponents: [],
    players: ['Cool Player'],
    tdStandardRules: true,
  };
  const calls: string[] = [];
  globalThis.fetch = vi.fn<typeof fetch>(async (url) => {
    const path = String(url);
    calls.push(path);
    if (path.endsWith('/auth/status'))
      return Response.json({ configured: true, authenticated: true });
    if (path.includes('/leaderboards/td'))
      return Response.json({ packVersions: ['td-v2', 'td-v1'], runs: [match] });
    if (path.includes('/metrics/overview'))
      return Response.json({ modes: [], totalPlayers: 1 });
    if (path.includes('/metrics/players/'))
      return Response.json({
        player,
        matches: [match],
        modes: [],
        events: [],
        maps: [],
        teammates: [],
        opponents: [],
      });
    if (path.includes('/metrics/players?'))
      return Response.json({ players: [player], total: 1 });
    if (path.includes('/matches?'))
      return Response.json({ matches: [], total: 0 });
    if (path.endsWith('/storage'))
      return Response.json({ usedBytes: 0, maxBytes: 100 });
    if (path.includes('/analytics/'))
      return Response.json({
        avgFunRating: null,
        reportCategoryCounts: {},
        difficultyCounts: {},
      });
    return Response.json({ message: 'Expired' }, { status: 404 });
  });
  const portal = new AdminPortal(root);
  try {
    await portal.init();
    view.querySelector('.admin-tab-players')?.click();
    await flushMicrotasks();
    expect(collectText(view)).toContain('Cool Player');
    view.querySelector('.admin-tab-td')?.click();
    await flushMicrotasks();
    expect(
      calls.some(
        (u) =>
          u.includes('packVersion=td-v2') &&
          u.includes('standardRulesOnly=true'),
      ),
    ).toBe(true);
    view.querySelector('.metric-player')?.click();
    await flushMicrotasks();
    expect(collectText(view)).toContain('Recent matches');
    findNodes(view, (n) => n.textContent === 'Open match')[0].click();
    await flushMicrotasks();
    expect(calls).toContain('/api/admin/matches/game');
  } finally {
    portal.destroy();
  }
});
