import { LobbyApp } from '../src/main.js';
import { ModOptionsPanel } from '../src/components/ModOptionsPanel.js';
import { expect, it, vi } from 'vitest';
import { RoomCatalogs } from '../src/features/lobby/roomCatalogs.js';
import { createFakeDom, findNodes, flushMicrotasks, flushRealTimers, makeRoomState } from './fixtures/roomBrowser.js';

function setup() {
  const settings = {
    setCatalog: vi.fn(), setMutatorCatalog: vi.fn(), setCustomUnitsCatalog: vi.fn(), setPresets: vi.fn(),
  };
  const roster = { setMapCatalog: vi.fn(), setAiCatalog: vi.fn() };
  const catalogs = new RoomCatalogs({ setMapCatalog: vi.fn() }, settings, roster);
  const requests = new Map<string, (response: Response) => void>();
  const fetch = vi.fn(async (input: string) => {
    if (input.startsWith('/api/catalog/modoptions')) {
      const game = new URL(input, 'https://play.example.com').searchParams.get('gameType')!;
      return new Promise<Response>(resolve => requests.set(game, resolve));
    }
    return Response.json({ maps: [], mutators: [], units: [], presets: [] });
  });
  vi.stubGlobal('fetch', fetch);
  const load = (gameType: string) => {
    const state = makeRoomState();
    state.customLobby!.gameType = gameType;
    catalogs.update(state);
  };
  const respond = async (gameType: string, status = 200) => {
    requests.get(gameType)!(Response.json({
      gameType, luaAIs: [{ name: gameType }], skirmishAIs: [],
    }, { status }));
    await flushMicrotasks();
  };
  return { load, respond, catalogs, settings, roster, fetch };
}

it('applies options and AI lists only to the active game in the current workspace', async () => {
  const { load, respond, settings, roster, catalogs } = setup();
  load('A');
  load('B');
  await respond('B');
  await respond('A');
  expect(settings.setCatalog).toHaveBeenLastCalledWith(expect.objectContaining({ gameType: 'B' }));
  expect(roster.setAiCatalog).toHaveBeenLastCalledWith([{ name: 'B' }], []);
  load('C');
  catalogs.destroy();
  await respond('C');
  expect(settings.setCatalog).toHaveBeenLastCalledWith(null, { loading: true });
  expect(roster.setAiCatalog).toHaveBeenLastCalledWith([], []);
});

it('retains the original game catalog after a failed change and retries the failed game on return', async () => {
  const { load, respond, settings, fetch } = setup();
  load('A');
  await respond('A');
  load('B');
  await respond('B', 500);
  expect(settings.setCatalog).toHaveBeenLastCalledWith(null, { error: expect.any(String) });
  load('A');
  await flushMicrotasks();
  expect(settings.setCatalog).toHaveBeenLastCalledWith(expect.objectContaining({ gameType: 'A' }));
  load('B');
  await respond('B');
  expect(settings.setCatalog).toHaveBeenLastCalledWith(expect.objectContaining({ gameType: 'B' }));
  expect(fetch.mock.calls.filter(([url]) => url.endsWith('gameType=A'))).toHaveLength(1);
  expect(fetch.mock.calls.filter(([url]) => url.endsWith('gameType=B'))).toHaveLength(2);
});

it('reuses a pending request when returning to the same game and renders the result once', async () => {
  const { load, respond, settings, fetch } = setup();
  load('A');
  load('B');
  load('A');
  await respond('A');
  await respond('B');
  expect(fetch.mock.calls.filter(([url]) => url.endsWith('gameType=A'))).toHaveLength(1);
  expect(settings.setCatalog.mock.calls.filter(([catalog]) => catalog?.gameType === 'A')).toHaveLength(1);
});

it.each(['leave', 'close-lobby'])('ignores a late %s response and stale catalogs after entering a new room', async action => {
  const dom = createFakeDom({ pathname: '/room/first' });
  const oldResponses = new Map<string, (response: Response) => void>();
  const defer = (key: string) => new Promise<Response>(resolve => oldResponses.set(key, resolve));
  const sockets: EventTarget[] = [];
  vi.stubGlobal('WebSocket', class extends EventTarget {
    static OPEN = 1;
    readyState = 1;
    close() {}
    send() {}
    constructor() { super(); sockets.push(this); }
  });
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/auth/status') return Response.json({
      authenticated: true, role: 'host', downloadsUnlocked: true,
      roomMemberships: { first: { memberId: 'mem-1' }, second: { memberId: 'mem-1' } },
    });
    if (url === '/api/rooms/first/leave' || init?.method === 'DELETE') return defer('exit');
    if (url === '/api/rooms/first' || url === '/api/rooms/second') {
      const roomId = url.split('/').pop()!;
      return Response.json({ state: makeRoomState({ roomId, title: roomId }) });
    }
    if (url === '/api/presets') {
      if (dom.location.pathname === '/room/first') return defer('presets');
      return Response.json({ presets: [{ name: 'New room preset', id: 'new', modOptions: {} }] });
    }
    return Response.json({ maps: [], options: [], sections: [], luaAIs: [], skirmishAIs: [], mutators: [], units: [] });
  }));
  const app = new LobbyApp(dom.root);
  try {
    await app.init();
    dom.rootNode.querySelector('.header-' + action + '-btn')!.click();
    dom.location.pathname = '/room/second';
    dom.dispatchWindowEvent('popstate');
    await flushRealTimers();
    expect(sockets).toHaveLength(2);
    oldResponses.get('exit')!(Response.json({ ok: true }));
    oldResponses.get('presets')!(Response.json({ presets: [] }));
    sockets[0].dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({ type: 'room_state', state: makeRoomState({ title: 'first' }) }),
    }));
    await flushRealTimers();
    expect(dom.location.pathname).toBe('/room/second');
    expect(dom.rootNode.querySelector('.header-room-pill')?.textContent).toBe('second');
    expect(dom.rootNode.querySelector('.preset-select')?.children[0].textContent).toBe('New room preset');
    expect(dom.rootNode.querySelector('.header-' + action + '-btn')?.disabled).toBe(false);
  } finally {
    app.destroy();
  }
});

it('drops delayed settings edits superseded by a preset', async () => {
  vi.useFakeTimers();
  const { root, rootNode } = createFakeDom();
  const edit = vi.fn();
  const apply = vi.fn().mockResolvedValue(undefined);
  const panel = new ModOptionsPanel(root, { onSetModOptions: edit, onApplyPreset: apply });
  panel.setPresets([{ id: 'p', name: 'Start', updatedAt: '', modOptions: { startmetal: '1500' } }]);
  panel.setCatalog({
    gameType: 'Beyond All Reason', engineVersion: '2026', source: 'fallback',
    sections: [{ key: 'main', name: 'Main', desc: '' }],
    options: [{ key: 'startmetal', section: 'main', name: 'Start metal', desc: '', type: 'number', def: '1000' }],
    luaAIs: [], skirmishAIs: [],
  });
  panel.render(makeRoomState(), true);
  const input = rootNode.querySelector('#modopt-startmetal')!;
  input.value = '3000';
  input.dispatch('input');
  findNodes(rootNode, n => n.textContent === 'Apply Preset')[0].click();
  await vi.advanceTimersByTimeAsync(500);
  expect(apply).toHaveBeenCalledOnce();
  expect(edit).not.toHaveBeenCalled();
  panel.destroy();
});

it('retains a locally saved preset when the initial list arrives later', async () => {
  const { root, rootNode } = createFakeDom();
  const panel = new ModOptionsPanel(root, { onSetModOptions: vi.fn() });
  const saved = { id: 'mine', name: 'Saved today', updatedAt: '', modOptions: {} };
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ preset: saved })));
  panel.render(makeRoomState(), true);
  findNodes(rootNode, n => n.textContent === 'Save Preset')[0].click();
  const form = rootNode.querySelector('.preset-save-form')!;
  findNodes(form, n => n.tagName === 'INPUT')[0].value = saved.name;
  form.dispatch('submit');
  await flushMicrotasks();
  panel.setPresets([{ ...saved, name: 'Old name' }, { ...saved, id: 'other', name: 'Other' }]);
  const options = rootNode.querySelector('.preset-select')!.children;
  expect(options.map(option => option.textContent)).toEqual(['Saved today', 'Other']);
  expect(options[0].selected).toBe(true);
  panel.destroy();
});
