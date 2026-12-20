import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  adminCloseRoom,
  adminStopRoom,
  ApiError,
  buildMinimapImageUrl,
  closeRoom,
  createCustomRoom,
  createRoom,
  fetchAdminLiveRooms,
  fetchAuthStatus,
  fetchCapacity,
  fetchLaunchPayload,
  fetchPublicRooms,
  fetchReplayPreview,
  fetchRoomState,
  joinRoom,
  leaveRoom,
  leaveRoomSession,
  loginHost,
  logoutAuth,
  RoomSocketClient,
} from '../src/api.js';

const originalFetch = globalThis.fetch;
const originalWindow = globalThis.window;
const originalWebSocket = globalThis.WebSocket;

afterEach(() => {
  globalThis.fetch = originalFetch;
  globalThis.window = originalWindow;
  globalThis.WebSocket = originalWebSocket;
  vi.restoreAllMocks();
});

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

describe('web api auth and credentials', () => {
  it('calls auth endpoints with credentials: same-origin', async () => {
    const statusSpy = mockJsonFetch(200, {
      authenticated: true,
      role: 'host',
      downloadsUnlocked: true,
      roomMemberships: {},
    });
    const status = await fetchAuthStatus();
    expect(status).toEqual({
      authenticated: true,
      role: 'host',
      downloadsUnlocked: true,
      roomMemberships: {},
    });
    expect(statusSpy).toHaveBeenCalledWith('/api/auth/status', {
      credentials: 'same-origin',
    });

    const loginSpy = mockJsonFetch(200, {
      ok: true,
      authenticated: true,
      role: 'host',
      downloadsUnlocked: true,
    });
    const login = await loginHost('secret-123');
    expect(login.role).toBe('host');
    expect(loginSpy).toHaveBeenCalledWith('/api/auth/host', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hostSecret: 'secret-123' }),
    });

    const logoutSpy = mockJsonFetch(200, { ok: true });
    await logoutAuth();
    expect(logoutSpy).toHaveBeenCalledWith('/api/auth/logout', {
      method: 'POST',
      credentials: 'same-origin',
    });

    const leaveRoomSpy = mockJsonFetch(200, { ok: true });
    await leaveRoomSession();
    expect(leaveRoomSpy).toHaveBeenCalledWith('/api/auth/leave-room', {
      method: 'POST',
      credentials: 'same-origin',
    });
  });

  it('preserves roomMemberships from fetchAuthStatus', async () => {
    const roomMemberships = {
      'room-123': {
        roomId: 'room-123',
        memberId: 'member-1',
        displayName: 'Commander',
        isHost: false,
        isEditor: true,
        expiresAt: '2026-12-21T00:00:00.000Z',
      },
    };
    mockJsonFetch(200, {
      authenticated: true,
      role: 'none',
      downloadsUnlocked: true,
      roomMemberships,
    });

    const status = await fetchAuthStatus();
    expect(status).toEqual({
      authenticated: true,
      role: 'none',
      downloadsUnlocked: true,
      roomMemberships,
    });
  });

  it('forwards asSpectator flag and supports blank/optional passcode in joinRoom', async () => {
    const spy = mockJsonFetch(200, {
      memberId: 'm1',
      joinToken: 'tok1',
      joinedAsSpectator: true,
      state: { roomId: 'room-1' },
    });

    const res = await joinRoom({
      roomId: 'room-1',
      displayName: 'Watcher',
      asSpectator: true,
    });
    expect(res.joinedAsSpectator).toBe(true);
    expect(spy).toHaveBeenCalledWith('/api/rooms/room-1/join', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        passcode: '',
        displayName: 'Watcher',
        asSpectator: true,
      }),
    });
  });

  it('parses retryAfterSeconds into ApiError on 429 responses', async () => {
    mockJsonFetch(429, {
      error: 'RATE_LIMITED',
      message: 'Too many failed authentication attempts. Try again in 42s.',
      retryAfterSeconds: 42,
    });

    await expect(loginHost('wrong')).rejects.toMatchObject({
      name: 'ApiError',
      code: 'RATE_LIMITED',
      status: 429,
      retryAfterSeconds: 42,
    } satisfies Partial<ApiError>);
  });

  it('supports optional blank passcode and title on createRoom & createCustomRoom', async () => {
    const createSpy = mockJsonFetch(201, {
      roomId: 'r1',
      hostToken: 'ht',
      memberId: 'm1',
      state: {},
    });
    await createRoom({
      title: 'Friday Resume',
      replayUrl: 'https://bar-rts.com/replays/demo.sdfz',
    });
    expect(createSpy).toHaveBeenCalledWith('/api/rooms', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        passcode: '',
        title: 'Friday Resume',
        replayUrl: 'https://bar-rts.com/replays/demo.sdfz',
      }),
    });

    const createCustomSpy = mockJsonFetch(201, {
      roomId: 'r2',
      hostToken: 'ht2',
      memberId: 'm2',
      state: {},
    });
    await createCustomRoom({
      title: 'Open Standard',
      hostName: 'Alice',
    });
    expect(createCustomSpy).toHaveBeenCalledWith('/api/rooms', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'custom',
        passcode: '',
        hostName: 'Alice',
        title: 'Open Standard',
      }),
    });
  });

  it('calls public rooms, capacity, leaveRoom, closeRoom, and cookie-authenticated room endpoints', async () => {
    const roomsSpy = mockJsonFetch(200, {
      capacity: { total: 4, inUse: 1, available: 3, basePort: 8452, maxPort: 8455 },
      rooms: [],
      memberships: {},
    });
    const list = await fetchPublicRooms();
    expect(list.capacity.total).toBe(4);
    expect(roomsSpy).toHaveBeenCalledWith('/api/rooms', {
      credentials: 'same-origin',
    });

    const capSpy = mockJsonFetch(200, {
      total: 4,
      inUse: 2,
      available: 2,
      basePort: 8452,
      maxPort: 8455,
    });
    const cap = await fetchCapacity();
    expect(cap.inUse).toBe(2);
    expect(capSpy).toHaveBeenCalledWith('/api/capacity', {
      credentials: 'same-origin',
    });

    const leaveSpy = mockJsonFetch(200, { ok: true });
    await leaveRoom('room-9');
    expect(leaveSpy).toHaveBeenCalledWith('/api/rooms/room-9/leave', {
      method: 'POST',
      credentials: 'same-origin',
    });

    const leaveTokSpy = mockJsonFetch(200, { ok: true });
    await leaveRoom('room-9', 'tok-9');
    expect(leaveTokSpy).toHaveBeenCalledWith('/api/rooms/room-9/leave', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { Authorization: 'Bearer tok-9' },
    });

    const closeSpy = mockJsonFetch(200, { ok: true });
    await closeRoom('room-9', 'host-tok');
    expect(closeSpy).toHaveBeenCalledWith('/api/rooms/room-9', {
      method: 'DELETE',
      credentials: 'same-origin',
      headers: { Authorization: 'Bearer host-tok' },
    });

    // Cookie-authenticated room fetches omit token query/header when token is omitted
    const stateSpy = mockJsonFetch(200, { state: {} });
    await fetchRoomState('room-9');
    expect(stateSpy).toHaveBeenCalledWith('/api/rooms/room-9', {
      credentials: 'same-origin',
    });

    const launchSpy = mockJsonFetch(200, {});
    await fetchLaunchPayload('room-9');
    expect(launchSpy).toHaveBeenCalledWith('/api/rooms/room-9/launch', {
      credentials: 'same-origin',
      headers: { 'X-Within-Reason-Client': 'web-preview' },
    });

    const previewSpy = mockJsonFetch(200, {});
    await fetchReplayPreview('room-9');
    expect(previewSpy).toHaveBeenCalledWith('/api/rooms/room-9/preview', {
      credentials: 'same-origin',
    });

    expect(buildMinimapImageUrl('room-9')).toBe('/api/rooms/room-9/minimap');
    expect(buildMinimapImageUrl('room-9', 't1')).toBe('/api/rooms/room-9/minimap?token=t1');
  });

  it('calls admin live rooms endpoints with credentials: same-origin', async () => {
    const liveSpy = mockJsonFetch(200, {
      capacity: { total: 4, inUse: 0, available: 4, basePort: 8452, maxPort: 8455 },
      system: {
        cpuCount: 4,
        loadAvg1m: 0.5,
        totalMemBytes: 1000,
        freeMemBytes: 500,
        processRssBytes: 100,
        replayBufferBytes: 0,
      },
      rooms: [],
    });
    await fetchAdminLiveRooms();
    expect(liveSpy).toHaveBeenCalledWith('/api/admin/rooms', {
      credentials: 'same-origin',
    });

    const stopSpy = mockJsonFetch(200, { ok: true, state: null });
    await adminStopRoom('room-4');
    expect(stopSpy).toHaveBeenCalledWith('/api/admin/rooms/room-4/stop', {
      method: 'POST',
      credentials: 'same-origin',
    });

    const delSpy = mockJsonFetch(200, { ok: true, deleted: true });
    await adminCloseRoom('room-4');
    expect(delSpy).toHaveBeenCalledWith('/api/admin/rooms/room-4', {
      method: 'DELETE',
      credentials: 'same-origin',
    });
  });

  it('RoomSocketClient supports optional token and editor/leave/close helpers', () => {
    const sent: string[] = [];
    const openedUrls: string[] = [];
    class FakeWebSocket {
      static readonly OPEN = 1;
      readyState = 1;
      constructor(url: string) {
        openedUrls.push(url);
      }
      addEventListener() {}
      send(payload: string) {
        sent.push(payload);
      }
      close() {}
    }

    globalThis.window = {
      location: { protocol: 'https:', host: 'bar.example.com' },
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
    } as unknown as Window & typeof globalThis;
    globalThis.WebSocket = FakeWebSocket as unknown as typeof WebSocket;

    const client = new RoomSocketClient('room-abc', undefined, {
      onState: () => {},
      onMatchStatus: () => {},
      onError: () => {},
      onConnectionChange: () => {},
    });
    client.connect();

    expect(openedUrls).toEqual(['wss://bar.example.com/ws?room=room-abc']);

    expect(client.grantEditAccess('mem-2')).toBe(true);
    expect(client.revokeEditAccess('mem-2')).toBe(true);
    expect(client.leaveRoom()).toBe(true);
    expect(client.closeRoom()).toBe(true);

    expect(sent.map((s) => JSON.parse(s))).toEqual([
      { type: 'grant_edit_access', targetMemberId: 'mem-2' },
      { type: 'revoke_edit_access', targetMemberId: 'mem-2' },
      { type: 'leave_room' },
      { type: 'close_room' },
    ]);
  });
});
