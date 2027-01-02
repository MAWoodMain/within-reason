import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import {
  normalizeSiegeOptions,
  type PublicRoomsListResponse,
  type PublicRoomSummary,
} from '@within-reason/shared';
import { CreateRoomView } from '../src/components/CreateRoom.js';
import { RoomBrowserView } from '../src/components/RoomBrowser.js';
import { PLAYER_NAME_STORAGE_KEY, savePlayerName } from '../src/cookies.js';
import {
  findNodes,
  collectAllText,
  createFakeDom,
  makeRoomSummary,
  makeRoomState,
  flushMicrotasks,
} from './fixtures/roomBrowser.js';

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

    // Live room with canSpectate=false renders a status <span> instead of a disabled <button>
    const unavailable = findNodes(
      listRegion,
      (n) => n.attrs['data-room-action'] === 'unavailable',
    )[0];
    expect(unavailable).toBeTruthy();
    expect(unavailable.tagName).toBe('SPAN');
    expect(
      `${collectAllText(unavailable)} ${unavailable.attrs.title ?? ''}`.toLowerCase(),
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

    // Close Passcode modal with Escape -> unchanged row DOM node was preserved across 10s poll,
    // so focus restores cleanly to the connected Join button for locked-1
    dom.dispatchDocumentKey('Escape');
    expect(findNodes(dom.body, (n) => n.attrs.role === 'dialog')).toHaveLength(0);
    expect(joinBtn.isConnected).toBe(true);
    const refreshedJoinBtn = findNodes(
      listRegion,
      (n) => n.attrs['data-room-action-for'] === 'locked-1',
    )[0];
    expect(refreshedJoinBtn).toBe(joinBtn);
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
      'Arms Race PvP / Co-op',
      'MOBA (Rift) 5v5',
      'Tower Defense Co-op / VS',
      'Hell Raptors PvE',
      'Glasswake PvE',
      'Scavenger Siege PvE',
      'Last Toll Campaign',
      'Resume Replay .sdfz',
    ]);
    const experimental = modal.querySelectorAll('.host-experimental')[0];
    expect(collectAllText(experimental)).toContain('Experimental modes');
    expect(findNodes(experimental, n => n.attrs.role === 'tab')).toEqual(modeTabs.slice(1, -1));
    expect(modeTabs[0].attrs['aria-selected']).toBe('true');
    expect(modeTabs.at(-1)?.attrs.role).toBeUndefined();
    expect(collectAllText(modal.querySelectorAll('.host-replay')[0])).toContain('Resume Replay');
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

    for (const mode of ['armsrace', 'moba', 'td', 'siege', 'glasswake', 'scav', 'lasttoll', 'resume', 'custom']) {
      findNodes(modal, (n) => n.attrs['data-host-mode-tab'] === mode)[0].click();
      expect(dom.getActiveElement()).toBe(
        findNodes(modal, (n) => n.attrs['data-host-mode-tab'] === mode)[0],
      );
      if (mode === 'resume') {
        expect(dom.getActiveElement()?.attrs['aria-pressed']).toBe('true');
        expect(findNodes(modal, n => n.attrs['data-host-mode-tab'] === 'custom')[0].attrs.tabindex).toBe('0');
      }
      const controls = findNodes(modal, (n) =>
        n.attrs.id === 'host-room-title' || n.attrs.id === 'host-passcode-input' ||
        n.attrs['aria-label'] === 'Host game type',
      );
      expect(controls.map((n) => n.attrs.id ?? n.attrs['aria-label'])).toEqual([
        'Host game type', 'host-room-title', 'host-passcode-input',
      ]);
      expect(controls[1].value).toBe('Friday games');
      expect(controls[2].value).toBe('friends');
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
    expect(rootNode.querySelector('[data-siege-preset="normal"]')!.attrs['aria-pressed']).toBe('true');
    expect(rootNode.querySelector('[data-siege-option="siege_queens"]')!.value).toBe('12');
    expect(rootNode.querySelector('[data-siege-option="siege_grace"]')!.value).toBe('8');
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

  it('supports search, mode chips, open-only filtering, live count heading, manual refresh busy state, and empty-state Create lobby CTA', async () => {
    const dom = createFakeDom();
    savePlayerName('Commander Nova');

    let rooms: PublicRoomSummary[] = [];
    let resolveRefresh: ((res: Response) => void) | null = null;
    globalThis.fetch = vi.fn<typeof fetch>(() => {
      if (resolveRefresh) {
        return new Promise<Response>((resolve) => {
          resolveRefresh = resolve;
        });
      }
      return Promise.resolve(
        Response.json({
          capacity: { total: 4, inUse: 1, available: 3, basePort: 8452, maxPort: 8455 },
          rooms,
          memberships: {},
        } satisfies PublicRoomsListResponse),
      );
    });

    const view = new RoomBrowserView(dom.root, {
      initialHostAuthenticated: true,
      onEnterRoom: vi.fn(),
    });
    await flushMicrotasks();

    const heading = dom.rootNode.querySelector('#room-browser-heading')!;
    expect(heading.tagName).toBe('H1');
    expect(heading.textContent).toBe('Active Lobbies (0)');
    expect(dom.rootNode.querySelector('#room-browser-empty-create-btn')).toBeTruthy();

    // Populate rooms and verify manual refresh busy state + Updated HH:MM
    rooms = [
      makeRoomSummary({ roomId: 'r1', title: 'Alpha Skirmish', gameMode: 'standard', mapName: 'Red Comet', hostName: 'Alice', hasPasscode: false, status: 'waiting' }),
      makeRoomSummary({ roomId: 'r2', title: 'Locked TD', gameMode: 'td', mapName: 'Canyon', hostName: 'Bob', hasPasscode: true, status: 'waiting' }),
      makeRoomSummary({ roomId: 'r3', title: 'Live MOBA', gameMode: 'moba', mapName: 'Rift', hostName: 'Carol', hasPasscode: false, status: 'in_game' }),
    ];
    let pendingResolve!: (res: Response) => void;
    globalThis.fetch = vi.fn<typeof fetch>(() => new Promise<Response>((resolve) => {
      pendingResolve = resolve;
    }));
    const refreshBtn = dom.rootNode.querySelector('#room-browser-refresh-btn')!;
    refreshBtn.click();
    expect(refreshBtn.disabled).toBe(true);
    expect(refreshBtn.getAttribute('aria-busy')).toBe('true');
    expect(refreshBtn.textContent).toBe('Refreshing…');

    pendingResolve(Response.json({
      capacity: { total: 4, inUse: 1, available: 3, basePort: 8452, maxPort: 8455 },
      rooms,
      memberships: {},
    } satisfies PublicRoomsListResponse));
    await flushMicrotasks();
    expect(refreshBtn.disabled).toBe(false);
    expect(refreshBtn.textContent).toBe('Refresh');
    expect(dom.rootNode.querySelector('#room-browser-updated')?.textContent).toMatch(/^Updated \d{2}:\d{2}$/);
    expect(heading.textContent).toBe('Active Lobbies (3)');

    // Filter by search
    const search = dom.rootNode.querySelector('#room-browser-search')!;
    search.value = 'canyon';
    search.dispatch('input');
    expect(heading.textContent).toBe('Active Lobbies (1 of 3)');
    expect(collectAllText(dom.rootNode.querySelector('#room-browser-list-region')!)).toContain('Locked TD');

    // Clear search and test mode chip + Open only
    search.value = '';
    search.dispatch('input');
    const tdChip = dom.rootNode.querySelector('[data-mode-filter="td"]')!;
    tdChip.click();
    expect(heading.textContent).toBe('Active Lobbies (1 of 3)');

    const allChip = dom.rootNode.querySelector('[data-mode-filter="all"]')!;
    allChip.click();
    const openOnly = dom.rootNode.querySelector('#room-browser-open-only')!;
    openOnly.checked = true;
    openOnly.dispatch('change');
    expect(heading.textContent).toBe('Active Lobbies (1 of 3)');
    expect(collectAllText(dom.rootNode.querySelector('#room-browser-list-region')!)).toContain('Alpha Skirmish');

    view.destroy();
  });
});
