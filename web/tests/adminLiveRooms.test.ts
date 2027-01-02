import { describe, expect, it, vi } from 'vitest';
import type { AdminLiveRoomsResponse, MatchArchiveMeta } from '@within-reason/shared';
import { AdminPortal } from '../src/components/AdminPortal.js';
import {
  type FakeNode,
  collectText,
  createFakeDom,
  flushMicrotasks,
} from './fixtures/admin.js';

describe('Live lobbies', () => {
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
    expect(liveText).toContain('12.0 GiB / 32.0 GiB');
    expect(liveText).toContain('256.0 MiB');
    expect(liveText).toContain('64.0 MiB');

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

  it('updates only the live lobbies slot on 10s polls without wiping archive inputs or closing mobile nav', async () => {
    vi.useFakeTimers();
    try {
      const { root } = createFakeDom();
      let roomCount = 1;
      globalThis.fetch = vi.fn<typeof fetch>(async (url) => {
        const u = String(url);
        if (u === '/api/admin/auth/status') {
          return Response.json({ configured: true, authenticated: true });
        }
        if (u === '/api/admin/rooms') {
          const rooms = Array.from({ length: roomCount }, (_, idx) => ({
            roomId: `room-${idx + 1}`,
            title: `Lobby ${idx + 1}`,
            mode: 'custom' as const,
            gameMode: 'td' as const,
            mapName: 'Full Metal Plate 1.7',
            hostName: 'Alice',
            humanPlayerCount: 2,
            connectedCount: 2,
            hasPasscode: false,
            matchStatus: 'LIVE' as const,
            assignedPort: 8452 + idx,
            matchStartedAt: '2026-12-20T12:00:00.000Z',
            durationSeconds: 120,
            processCount: 1,
            createdAt: '2026-12-20T11:55:00.000Z',
            idleSince: null,
          }));
          return Response.json({
            capacity: { total: 5, inUse: rooms.length, available: 5 - rooms.length, basePort: 8452, maxPort: 8456 },
            system: { cpuCount: 8, loadAvg1m: 0.5, totalMemBytes: 16 * 1024 ** 3, freeMemBytes: 8 * 1024 ** 3, processRssBytes: 128 * 1024 ** 2, replayBufferBytes: 0 },
            rooms,
          });
        }
        if (u === '/api/admin/storage') {
          return Response.json({ archiveDir: '/tmp/a', usedBytes: 100, maxBytes: 1024, usageRatio: 0.1, matchCount: 0, pinnedCount: 0, pinnedBytes: 0, pinnedWarning: false });
        }
        if (u.startsWith('/api/admin/matches?')) {
          return Response.json({ matches: [], total: 0, limit: 50, offset: 0 });
        }
        if (u.startsWith('/api/admin/analytics/summary')) {
          return Response.json({ mode: 'all', days: 14, matchCount: 0, completedCount: 0, avgDurationSec: 0, reportCategoryCounts: {}, matchesWithErrors: 0, interviewCount: 0, avgFunRating: null, difficultyCounts: { too_easy: 0, just_right: 0, too_hard: 0 } });
        }
        return Response.json({}, { status: 503 });
      });

      const portal = new AdminPortal(root);
      await portal.init();
      const rootNode = root as unknown as FakeNode;

      // Open mobile nav drawer and capture the archive filter input DOM node reference
      const menuBtn = rootNode.querySelector('.admin-menu')!;
      menuBtn.click();
      expect(menuBtn.attrs['aria-expanded']).toBe('true');
      const mapInputBefore = rootNode.querySelector('.admin-filter-map')!;
      mapInputBefore.value = 'Comet';

      // Trigger 10s background poll with updated lobby count
      roomCount = 2;
      await vi.advanceTimersByTimeAsync(10_000);

      // The archive input node is the EXACT same DOM node (not remounted!) and mobile nav stayed open
      expect(rootNode.querySelector('.admin-filter-map')).toBe(mapInputBefore);
      expect(rootNode.querySelector('.admin-filter-map')?.value).toBe('Comet');
      expect(rootNode.querySelector('.admin-menu')?.attrs['aria-expanded']).toBe('true');
      expect(collectText(rootNode.querySelector('.admin-live-lobbies-panel')!)).toContain('Live Lobbies (2)');

      portal.destroy();
    } finally {
      vi.useRealTimers();
    }
  });
});
