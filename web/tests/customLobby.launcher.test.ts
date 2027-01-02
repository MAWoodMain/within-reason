import { type FakeNode, createFakeDom, findNodes, collectAllText } from './fakeDom.js';
import { describe, expect, it, vi } from 'vitest';
import { type RoomState } from '@within-reason/shared';
import { fetchLaunchPayload } from '../src/api.js';
import {
  buildLauncherHelpModalBody,
  LAUNCHER_STATE_STORAGE_KEY,
  loadLauncherState,
  saveLauncherState,
} from '../src/components/LauncherDownloadBox.js';
import { LaunchPanel, ACTIVE_LAUNCH_STORAGE_KEY } from '../src/components/LaunchPanel.js';
import {
  mockJsonFetch,
  createStorageMock,
  makeRoleTestState,
} from './fixtures/customLobby.js';

describe('LauncherDownloadBox state persistence & contextual notice', () => {
  function attachFakeStorage(initial: Record<string, string> = {}): Map<string, string> {
    const store = new Map<string, string>(Object.entries(initial));
    const fakeStorage = {
      getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
      clear: () => {
        store.clear();
      },
      key: (idx: number) => Array.from(store.keys())[idx] ?? null,
      get length() {
        return store.size;
      },
    } as Storage;
    globalThis.window = {
      ...(globalThis.window ?? {}),
      localStorage: fakeStorage,
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
    } as unknown as Window & typeof globalThis;
    return store;
  }

  it('defaults to unknown when localStorage is unavailable or invalid and round-trips downloaded/verified/outdated states', () => {
    // Missing localStorage -> safe fallback
    globalThis.window = {} as unknown as Window & typeof globalThis;
    expect(loadLauncherState()).toEqual({ status: 'unknown' });
    expect(() => saveLauncherState({ status: 'downloaded' })).not.toThrow();

    // Empty / malformed JSON -> unknown
    const store = attachFakeStorage({
      [LAUNCHER_STATE_STORAGE_KEY]: '{not-valid-json',
    });
    expect(loadLauncherState()).toEqual({ status: 'unknown' });

    store.set(LAUNCHER_STATE_STORAGE_KEY, JSON.stringify({ status: 'bogus' }));
    expect(loadLauncherState()).toEqual({ status: 'unknown' });

    // Downloaded state
    saveLauncherState({ status: 'downloaded', outdated: false });
    expect(loadLauncherState()).toEqual({ status: 'downloaded', outdated: false });

    // Verified + outdated state
    saveLauncherState({
      status: 'verified',
      version: '0.1.0',
      outdated: true,
    });
    expect(loadLauncherState()).toEqual({
      status: 'verified',
      version: '0.1.0',
      outdated: true,
    });

    // Verified up-to-date state
    saveLauncherState({
      status: 'verified',
      version: '0.2.0',
      outdated: false,
    });
    expect(loadLauncherState()).toEqual({
      status: 'verified',
      version: '0.2.0',
      outdated: false,
    });
  });

  it('renders contextual warning and info notices at the top of buildLauncherHelpModalBody', () => {
    createFakeDom();

    const plainBody = buildLauncherHelpModalBody({ downloadsUnlocked: true });
    const legacyBody = buildLauncherHelpModalBody({ downloadsUnlocked: true, showLightweightLauncher: true });
    expect(findNodes(plainBody, n => n.className.includes('launcher-download-links'))).toHaveLength(0);
    expect(findNodes(legacyBody, n => n.className.includes('launcher-download-links'))).toHaveLength(1);
    expect(findNodes(plainBody, (n) => n.className.includes('launcher-help-notice'))).toHaveLength(0);

    const warnBody = buildLauncherHelpModalBody({
      downloadsUnlocked: true,
      notice: {
        tone: 'warning',
        text: "Didn't see BAR open? Install the launcher once below.",
      },
    });
    const warnNotices = findNodes(warnBody, (n) =>
      n.className.includes('launcher-help-notice'),
    );
    expect(warnNotices).toHaveLength(1);
    expect(warnNotices[0].className).toContain('tone-warning');
    expect(warnNotices[0].getAttribute('role')).toBe('alert');
    expect(warnNotices[0].textContent).toBe(
      "Didn't see BAR open? Install the launcher once below.",
    );
    expect((warnBody as unknown as FakeNode).children[0]).toBe(warnNotices[0]);

    const infoBody = buildLauncherHelpModalBody({
      downloadsUnlocked: false,
      notice: {
        tone: 'info',
        text: 'A newer launcher build is available.',
      },
    });
    const infoNotices = findNodes(infoBody, (n) =>
      n.className.includes('launcher-help-notice'),
    );
    expect(infoNotices).toHaveLength(1);
    expect(infoNotices[0].className).toContain('tone-info');
    expect(infoNotices[0].getAttribute('role')).toBe('status');
    expect((infoBody as unknown as FakeNode).children[0]).toBe(infoNotices[0]);
  });

  it('sends X-Within-Reason-Client: web-preview on fetchLaunchPayload and invokes LaunchPanel onLaunchClicked without preventing default', async () => {
    const fetchSpy = mockJsonFetch(200, {
      engineVersion: '2026',
      gameType: 'Beyond All Reason',
      mapName: 'Supreme Isthmus v2.1',
      hostIp: '127.0.0.1',
      hostPort: 8452,
      myPlayerName: 'Player1',
      myPasswd: 'secret',
    });
    await fetchLaunchPayload('room-1', 'tok-1');
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/rooms/room-1/launch?token=tok-1',
      {
        credentials: 'same-origin',
        headers: {
          'X-Within-Reason-Client': 'web-preview',
        },
      },
    );

    const { root } = createFakeDom();
    (globalThis.window as unknown as { location: { origin: string } }).location = {
      origin: 'http://localhost:3000',
    };
    const onLaunchClicked = vi.fn();
    const panel = new LaunchPanel(root, {
      onSetReady: () => {},
      onStartMatch: () => {},
      onForceStart: () => {},
      onStopMatch: () => {},
      onLaunchClicked,
    });

    const baseState: RoomState = {
      roomId: 'room-1',
      title: 'Launch Test Room',
      mode: 'custom',
      createdAt: '2026-01-01T00:00:00.000Z',
      hasPasscode: true,
      replay: null,
      targetFrame: 0,
      maxAIsPerWorker: 24,
      slots: [
        {
          playerNum: 0,
          originalName: 'Player1',
          teamId: 0,
          allyTeamId: 0,
          originalStatus: 'active',
          lastCommandFrame: null,
          mode: 'human',
          claimedByMemberId: 'm1',
          claimedByName: 'Player1',
        },
      ],
      members: [
        {
          memberId: 'm1',
          displayName: 'Player1',
          isHost: true,
          isEditor: false,
          ready: true,
          connected: true,
          claimedPlayerNum: 0,
        },
      ],
      matchStatus: 'LIVE',
    };

    // Collapsed dock click fires onLaunchClicked without preventDefault
    panel.render(baseState, 'm1', 'tok-1', true);
    const collapsedLink = findNodes(root, (n) =>
      n.className.includes('launch-cta'),
    )[0];
    let prevented = false;
    collapsedLink.dispatch('click', {
      preventDefault: () => {
        prevented = true;
      },
    });
    expect(onLaunchClicked).toHaveBeenCalledTimes(1);
    expect(prevented).toBe(false);

    // Expand panel and test expanded link
    const collapseBtn = findNodes(root, (n) =>
      n.className.includes('launch-collapse-btn'),
    )[0];
    collapseBtn.click();
    const expandedLink = findNodes(root, (n) =>
      n.className.includes('launch-cta'),
    )[0];
    expandedLink.dispatch('click', {
      preventDefault: () => {
        prevented = true;
      },
    });
    expect(onLaunchClicked).toHaveBeenCalledTimes(2);
    expect(prevented).toBe(false);

    // Disabled (IDLE) launch CTA is a disabled button and does NOT call onLaunchClicked
    panel.render({ ...baseState, matchStatus: 'IDLE' }, 'm1', 'tok-1', true);
    const disabledBtn = findNodes(root, (n) =>
      n.className.includes('launch-cta'),
    )[0];
    expect(disabledBtn.tagName).toBe('BUTTON');
    expect('disabled' in disabledBtn.attrs).toBe(true);
    disabledBtn.click();
    expect(onLaunchClicked).toHaveBeenCalledTimes(2);
  });
});

describe('Match capacity, closure and active launches', () => {
  it('polls fetchCapacity every 10s while idle and on visibilitychange, disabling Start Match when available === 0 while keeping Ready usable', async () => {
    vi.useFakeTimers();
    try {
      const { root } = createFakeDom();
      const storage = createStorageMock();
      storage.setItem('within_reason_sidebar_collapsed', 'false');
      (globalThis.window as unknown as { localStorage: Storage; location: { origin: string } }).localStorage = storage;
      (globalThis.window as unknown as { location: { origin: string } }).location = {
        origin: 'http://localhost:3000',
      };

      const visListeners: Array<() => void> = [];
      let visibilityState: DocumentVisibilityState = 'visible';
      const baseDoc = globalThis.document as unknown as Record<string, unknown>;
      Object.defineProperty(baseDoc, 'visibilityState', {
        get: () => visibilityState,
        configurable: true,
      });
      const origAdd = baseDoc.addEventListener as (
        t: string,
        cb: (e?: unknown) => void,
      ) => void;
      const origRem = baseDoc.removeEventListener as (
        t: string,
        cb: (e?: unknown) => void,
      ) => void;
      baseDoc.addEventListener = (t: string, cb: () => void) => {
        if (t === 'visibilitychange') visListeners.push(cb);
        origAdd(t, cb);
      };
      baseDoc.removeEventListener = (t: string, cb: () => void) => {
        if (t === 'visibilitychange') {
          const idx = visListeners.indexOf(cb);
          if (idx >= 0) visListeners.splice(idx, 1);
        }
        origRem(t, cb);
      };

      let capacityResponse = {
        total: 2,
        inUse: 2,
        available: 0,
        basePort: 8452,
        maxPort: 8453,
      };
      const fetchCapacitySpy = vi.fn(async () => ({ ...capacityResponse }));
      const onSetReady = vi.fn();

      const panel = new LaunchPanel(root, {
        onSetReady,
        onStartMatch: () => {},
        onForceStart: () => {},
        onStopMatch: () => {},
        fetchCapacity: fetchCapacitySpy,
      });

      const idleState = makeRoleTestState({
        members: [
          {
            memberId: 'm-host',
            displayName: 'HostPlayer',
            isHost: true,
            isEditor: false,
            ready: true,
            connected: true,
            claimedPlayerNum: 0,
          },
        ],
        slots: [makeRoleTestState().slots[0]],
      });

      panel.render(idleState, 'm-host', 'tok-host', true);
      await vi.advanceTimersByTimeAsync(0);

      expect(fetchCapacitySpy).toHaveBeenCalledTimes(1);
      const startBtnExhausted = findNodes(
        root,
        (n) => n.tagName === 'BUTTON' && n.textContent === 'Start Match',
      )[0];
      expect('disabled' in startBtnExhausted.attrs).toBe(true);
      expect(startBtnExhausted.attrs.title).toBe(
        'Waiting for available game server',
      );
      expect(collectAllText(root)).toContain(
        'Waiting for available game server',
      );

      // Ready button stays usable while capacity === 0
      const readyBtn = findNodes(
        root,
        (n) => n.tagName === 'BUTTON' && n.textContent === 'Ready ✓',
      )[0];
      expect('disabled' in readyBtn.attrs).toBe(false);
      readyBtn.click();
      expect(onSetReady).toHaveBeenCalledWith(false);

      // Next 10s poll frees up a slot -> Start Match automatically re-enables
      capacityResponse = { ...capacityResponse, inUse: 1, available: 1 };
      await vi.advanceTimersByTimeAsync(10_000);
      expect(fetchCapacitySpy).toHaveBeenCalledTimes(2);
      const startBtnAvailable = findNodes(
        root,
        (n) => n.tagName === 'BUTTON' && n.textContent === 'Start Match',
      )[0];
      expect('disabled' in startBtnAvailable.attrs).toBe(false);

      // Exhaust again via 10s poll, then restore via visibilitychange
      capacityResponse = { ...capacityResponse, inUse: 2, available: 0 };
      await vi.advanceTimersByTimeAsync(10_000);
      expect(fetchCapacitySpy).toHaveBeenCalledTimes(3);
      expect(
        'disabled' in
          findNodes(
            root,
            (n) => n.tagName === 'BUTTON' && n.textContent === 'Start Match',
          )[0].attrs,
      ).toBe(true);

      capacityResponse = { ...capacityResponse, inUse: 1, available: 1 };
      visibilityState = 'visible';
      for (const cb of [...visListeners]) cb();
      await vi.advanceTimersByTimeAsync(0);
      expect(fetchCapacitySpy).toHaveBeenCalledTimes(4);
      expect(
        'disabled' in
          findNodes(
            root,
            (n) => n.tagName === 'BUTTON' && n.textContent === 'Start Match',
          )[0].attrs,
      ).toBe(false);

      // Destroy cleans up interval & visibilitychange listener
      panel.destroy();
      expect(visListeners).toHaveLength(0);
      await vi.advanceTimersByTimeAsync(30_000);
      expect(fetchCapacitySpy).toHaveBeenCalledTimes(4);
    } finally {
      vi.useRealTimers();
    }
  });

  it('warns before triggering a second within-reason://join launch when an active launch exists, keeps Launch anyway attached synchronously during click, and clears when match stops', async () => {
    const { root } = createFakeDom();
    const storage = createStorageMock();
    storage.setItem('within_reason_sidebar_collapsed', 'false');
    (globalThis.window as unknown as { localStorage: Storage; location: { origin: string } }).localStorage = storage;
    (globalThis.window as unknown as { location: { origin: string } }).location = {
      origin: 'http://localhost:3000',
    };

    const onLaunchClicked = vi.fn();
    const panel = new LaunchPanel(root, {
      onSetReady: () => {},
      onStartMatch: () => {},
      onForceStart: () => {},
      onStopMatch: () => {},
      onLaunchClicked,
    });

    const liveStateA = makeRoleTestState({
      roomId: 'room-A',
      matchStatus: 'LIVE',
    });

    // 1. First launch in Room A succeeds immediately and stores active launch record
    panel.render(liveStateA, 'm-host', 'tok-A', true);
    const launchA = findNodes(root, (n) =>
      n.className.includes('launch-cta'),
    )[0];
    let prevented = false;
    launchA.dispatch('click', {
      preventDefault: () => {
        prevented = true;
      },
    });
    expect(prevented).toBe(false);
    expect(onLaunchClicked).toHaveBeenCalledTimes(1);
    const storedRaw = storage.getItem(ACTIVE_LAUNCH_STORAGE_KEY);
    expect(storedRaw).toBeTruthy();
    expect(JSON.parse(storedRaw!).roomId).toBe('room-A');

    // 2. Switching to Room B and clicking Launch BAR intercepts with inline warning
    const liveStateB = makeRoleTestState({
      roomId: 'room-B',
      matchStatus: 'LIVE',
    });
    panel.render(liveStateB, 'm-host', 'tok-B', true);
    const launchB = findNodes(root, (n) =>
      n.className.includes('launch-cta'),
    )[0];
    let preventedB = false;
    launchB.dispatch('click', {
      preventDefault: () => {
        preventedB = true;
      },
    });
    expect(preventedB).toBe(true);
    expect(onLaunchClicked).toHaveBeenCalledTimes(1);

    const confirmBox = findNodes(root, (n) =>
      n.className.includes('second-launch-confirm-box'),
    )[0];
    expect(confirmBox).toBeTruthy();
    expect(collectAllText(confirmBox)).toContain('room-A');

    // Cancel dismisses warning without launching
    const cancelBtn = findNodes(
      confirmBox,
      (n) => n.tagName === 'BUTTON' && n.textContent === 'Cancel',
    )[0];
    cancelBtn.click();
    expect(
      findNodes(root, (n) => n.className.includes('second-launch-confirm-box')),
    ).toHaveLength(0);
    expect(onLaunchClicked).toHaveBeenCalledTimes(1);

    // Clicking Launch BAR again shows warning; clicking Launch anyway proceeds
    findNodes(root, (n) => n.className.includes('launch-cta'))[0].dispatch(
      'click',
      { preventDefault: () => {} },
    );
    const launchAnywayLink = findNodes(
      root,
      (n) => n.className.includes('second-launch-confirm-btn'),
    )[0];
    expect(launchAnywayLink).toBeTruthy();
    expect(launchAnywayLink.attrs.href).toContain('within-reason://join');
    expect(launchAnywayLink.attrs.href).toContain('room=room-B');
    launchAnywayLink.dispatch('click', { preventDefault: () => {} });
    expect(onLaunchClicked).toHaveBeenCalledTimes(2);
    expect(JSON.parse(storage.getItem(ACTIVE_LAUNCH_STORAGE_KEY)!).roomId).toBe(
      'room-B',
    );
    // Anchor must remain connected synchronously during click so Firefox activates the href
    expect(launchAnywayLink.parentNode).not.toBeNull();
    expect(
      findNodes(root, (n) => n.className.includes('second-launch-confirm-box')),
    ).toHaveLength(1);
    // Macrotask defers re-render and dismisses the confirmation box cleanly
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(
      findNodes(root, (n) => n.className.includes('second-launch-confirm-box')),
    ).toHaveLength(0);

    // Stopping match in Room B clears its active launch record
    panel.render({ ...liveStateB, matchStatus: 'STOPPED' }, 'm-host', 'tok-B', true);
    expect(storage.getItem(ACTIVE_LAUNCH_STORAGE_KEY)).toBeNull();

    panel.destroy();
  });

  it('requires inline confirmation in LaunchPanel before calling onCloseLobby during an active match', () => {
    const { root } = createFakeDom();
    const storage = createStorageMock();
    storage.setItem('within_reason_sidebar_collapsed', 'false');
    (globalThis.window as unknown as { localStorage: Storage; location: { origin: string } }).localStorage = storage;
    (globalThis.window as unknown as { location: { origin: string } }).location = {
      origin: 'http://localhost:3000',
    };

    const onCloseLobby = vi.fn();
    const panel = new LaunchPanel(root, {
      onSetReady: () => {},
      onStartMatch: () => {},
      onForceStart: () => {},
      onStopMatch: () => {},
      onCloseLobby,
    });

    const liveState = makeRoleTestState({ matchStatus: 'LIVE' });
    panel.render(liveState, 'm-host', 'tok-host', true);

    // First click during LIVE match shows inline confirmation box instead of closing immediately
    const closeBtn = findNodes(root, (n) =>
      n.className.includes('launch-close-lobby-btn'),
    )[0];
    expect(closeBtn).toBeTruthy();
    closeBtn.click();
    expect(onCloseLobby).not.toHaveBeenCalled();

    const confirmBox = findNodes(root, (n) =>
      n.className.includes('close-lobby-confirm-box'),
    )[0];
    expect(confirmBox).toBeTruthy();
    expect(confirmBox.attrs.role).toBe('alertdialog');
    expect(
      'disabled' in
        findNodes(root, (n) => n.className.includes('launch-close-lobby-btn'))[0]
          .attrs,
    ).toBe(true);

    // Cancel dismisses inline confirmation without calling onCloseLobby
    const cancelBtn = findNodes(
      confirmBox,
      (n) => n.tagName === 'BUTTON' && n.textContent === 'Cancel',
    )[0];
    cancelBtn.click();
    expect(onCloseLobby).not.toHaveBeenCalled();
    expect(
      findNodes(root, (n) => n.className.includes('close-lobby-confirm-box')),
    ).toHaveLength(0);

    // Clicking Close lobby -> Yes, Close Lobby invokes onCloseLobby
    findNodes(root, (n) => n.className.includes('launch-close-lobby-btn'))[0].click();
    const yesBtn = findNodes(root, (n) =>
      n.className.includes('launch-close-lobby-confirm-btn'),
    )[0];
    expect(yesBtn).toBeTruthy();
    expect(yesBtn.textContent).toBe('Yes, Close Lobby');
    yesBtn.click();
    expect(onCloseLobby).toHaveBeenCalledTimes(1);

    // While IDLE with only the host in the room, Close lobby invokes onCloseLobby immediately without confirmation box
    const soloIdleState = makeRoleTestState({ matchStatus: 'IDLE' });
    soloIdleState.members = soloIdleState.members.filter((m) => m.memberId === 'm-host');
    panel.render(soloIdleState, 'm-host', 'tok-host', true);
    findNodes(root, (n) => n.className.includes('launch-close-lobby-btn'))[0].click();
    expect(onCloseLobby).toHaveBeenCalledTimes(2);
    expect(
      findNodes(root, (n) => n.className.includes('close-lobby-confirm-box')),
    ).toHaveLength(0);

    panel.destroy();
  });

  it('detects active launches across tabs via BroadcastChannel and stops capacity polling during active match', async () => {
    vi.useFakeTimers();
    const originalBC = globalThis.BroadcastChannel;
    const channels = new Set<{
      name: string;
      listeners: Array<(e: { data: unknown }) => void>;
      closed: boolean;
    }>();

    class MockBroadcastChannel {
      name: string;
      listeners: Array<(e: { data: unknown }) => void> = [];
      closed = false;
      constructor(name: string) {
        this.name = name;
        channels.add(this);
      }
      addEventListener(type: string, cb: (e: { data: unknown }) => void) {
        if (type === 'message') this.listeners.push(cb);
      }
      postMessage(data: unknown) {
        for (const ch of channels) {
          if (ch !== this && ch.name === this.name && !ch.closed) {
            for (const cb of ch.listeners) cb({ data });
          }
        }
      }
      close() {
        this.closed = true;
        channels.delete(this);
      }
    }

    try {
      globalThis.BroadcastChannel =
        MockBroadcastChannel as unknown as typeof BroadcastChannel;
      const dom1 = createFakeDom();
      (globalThis.window as unknown as { location: { origin: string } }).location = {
        origin: 'http://localhost:3000',
      };
      const root2 = globalThis.document.createElement('div');

      const fetchCapacitySpy = vi.fn(async () => ({
        total: 2,
        inUse: 0,
        available: 2,
        basePort: 8452,
        maxPort: 8453,
      }));
      const launch1 = vi.fn();
      const launch2 = vi.fn();

      const panel1 = new LaunchPanel(dom1.root, {
        onSetReady: () => {},
        onStartMatch: () => {},
        onForceStart: () => {},
        onStopMatch: () => {},
        onLaunchClicked: launch1,
        fetchCapacity: fetchCapacitySpy,
      });
      const panel2 = new LaunchPanel(root2, {
        onSetReady: () => {},
        onStartMatch: () => {},
        onForceStart: () => {},
        onStopMatch: () => {},
        onLaunchClicked: launch2,
      });

      // Idle polls capacity; switching to LIVE pauses capacity polling
      panel1.render(makeRoleTestState({ roomId: 'tab-1', matchStatus: 'IDLE' }), 'm-host', 'tok-1', true);
      await vi.advanceTimersByTimeAsync(0);
      expect(fetchCapacitySpy).toHaveBeenCalledTimes(1);

      panel1.render(makeRoleTestState({ roomId: 'tab-1', matchStatus: 'LIVE' }), 'm-host', 'tok-1', true);
      await vi.advanceTimersByTimeAsync(30_000);
      expect(fetchCapacitySpy).toHaveBeenCalledTimes(1);

      // Tab 1 launches BAR -> broadcasts to Tab 2
      const link1 = findNodes(dom1.root, (n) => n.className.includes('launch-cta'))[0];
      link1.dispatch('click', { preventDefault: () => {} });
      expect(launch1).toHaveBeenCalledTimes(1);

      // Tab 2 clicking Launch BAR warns because Tab 1 broadcast an active launch
      panel2.render(makeRoleTestState({ roomId: 'tab-2', matchStatus: 'LIVE' }), 'm-host', 'tok-2', true);
      const link2 = findNodes(root2, (n) => n.className.includes('launch-cta'))[0];
      let prevented2 = false;
      link2.dispatch('click', {
        preventDefault: () => {
          prevented2 = true;
        },
      });
      expect(prevented2).toBe(true);
      expect(launch2).toHaveBeenCalledTimes(0);
      expect(
        findNodes(root2, (n) => n.className.includes('second-launch-confirm-box')),
      ).toHaveLength(1);

      panel1.destroy();
      panel2.destroy();
      expect(channels.size).toBe(0);
    } finally {
      globalThis.BroadcastChannel = originalBC;
      vi.useRealTimers();
    }
  });
});
