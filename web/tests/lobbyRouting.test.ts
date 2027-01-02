import { describe, expect, it, vi } from 'vitest';
import { savePlayerName } from '../src/cookies.js';
import { LobbyApp } from '../src/main.js';
import {
  findNodes,
  collectAllText,
  createFakeDom,
  makeRoomSummary,
  makeRoomState,
  flushMicrotasks,
  flushRealTimers,
} from './fixtures/roomBrowser.js';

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
      expect(dialog.querySelector('.btn-primary')?.textContent).toBe('Keeping lobby open…');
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

    const guide = findNodes(
      dom.rootNode.querySelector('.primary-nav'),
      (n) => n.tagName === 'A' && n.attrs.href === '/#guide',
    )[0];
    expect(guide).toBeTruthy();
    expect(guide.hidden).toBe(false);
    expect(guide.getAttribute('href')).toBe('/#guide');
    expect(guide.getAttribute('target')).toBe('_blank');

    // Role badge shows Host after migration
    expect(dom.rootNode.querySelector('.header-role-badge')?.textContent).toBe('Host');

    // Click Leave -> calls POST /api/rooms/room-cookie/leave and returns to /
    const leaveBtn = dom.rootNode.querySelector('.header-leave-btn')!;
    leaveBtn.click();
    await flushMicrotasks();

    await vi.waitFor(() => expect(dom.rootNode.querySelector('.room-browser-main-grid')).not.toBeNull());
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

  it('provides persistent global nav, brand link back to /, centralized document.title, focus management, and error panel fallback', async () => {
    const dom = createFakeDom({ hash: '#history' });
    let failAuth = false;
    globalThis.fetch = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url === '/api/auth/status') {
        if (failAuth) throw new Error('offline');
        return Response.json({
          accountsEnabled: true,
          account: { id: 'p1', name: 'Ash', email: 'ash@example.com', can_host: true, admin: true },
          role: 'host',
        });
      }
      if (url.startsWith('/api/history')) {
        return Response.json({ total: 0, pageSize: 20, played: 0, wins: 0, losses: 0, seconds: 0, matches: [] });
      }
      if (url === '/api/rooms') {
        return Response.json({
          capacity: { total: 4, inUse: 0, available: 4, basePort: 8452, maxPort: 8455 },
          rooms: [],
          memberships: {},
        });
      }
      return Response.json({});
    });

    const app = new LobbyApp(dom.root);
    try {
      await app.init();
      await flushMicrotasks();

      const brand = dom.rootNode.querySelector('.brand-block')!;
      expect(brand.tagName).toBe('A');
      expect(brand.getAttribute('href')).toBe('/');
      expect(brand.querySelector('.brand-title')?.tagName).toBe('SPAN');
      expect(document.title).toBe('Match History · Within Reason');

      const nav = dom.rootNode.querySelector('.primary-nav')!;
      expect(nav.tagName).toBe('NAV');
      expect(nav.getAttribute('aria-label')).toBe('Primary');
      const navLinks = findNodes(nav, (n) => n.tagName === 'A');
      const historyLink = navLinks.find((l) => l.attrs.href === '/#history')!;
      const adminLink = navLinks.find((l) => l.attrs.href === '/#admin')!;
      expect(historyLink.attrs['aria-current']).toBe('page');
      expect(adminLink.hidden).toBe(false);

      // Clicking brand navigates back to /, updates document.title & aria-current, and focuses #main-content
      brand.click();
      await flushMicrotasks();
      expect(dom.location.pathname).toBe('/');
      expect(dom.location.hash).toBe('');
      expect(document.title).toBe('Active Lobbies · Within Reason');
      const lobbiesLink = navLinks.find((l) => l.attrs.href === '/')!;
      expect(lobbiesLink.attrs['aria-current']).toBe('page');
      expect(dom.getActiveElement()).toBe(dom.rootNode.querySelector('#main-content'));

      // Auth check failure renders structured .panel with h1 and role="alert"
      failAuth = true;
      brand.click();
      await flushMicrotasks();
      const alert = findNodes(dom.rootNode, (n) => n.attrs.role === 'alert')[0];
      expect(alert).toBeTruthy();
      expect(findNodes(dom.rootNode, (n) => n.tagName === 'H1')).toHaveLength(1);
    } finally {
      app.destroy();
    }
  });
});
