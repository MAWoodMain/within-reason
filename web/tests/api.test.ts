import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  ApiError,
  createRoom,
  fetchAuthStatus,
  fetchLaunchPayload,
  fetchReplayPreview,
  fetchRoomState,
  joinRoom,
  leaveRoomSession,
  loginHost,
  logoutAuth,
} from '../src/api.js';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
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
    });
    const status = await fetchAuthStatus();
    expect(status).toEqual({
      authenticated: true,
      role: 'host',
      downloadsUnlocked: true,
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

  it('preserves optional roomSession from fetchAuthStatus', async () => {
    const roomSession = {
      roomId: 'room-123',
      memberId: 'member-1',
      token: 'tok-abc',
      isHost: false,
      displayName: 'Commander',
    };
    mockJsonFetch(200, {
      authenticated: true,
      role: 'member',
      downloadsUnlocked: true,
      roomSession,
    });

    const status = await fetchAuthStatus();
    expect(status).toEqual({
      authenticated: true,
      role: 'member',
      downloadsUnlocked: true,
      roomSession,
    });
  });

  it('forwards asSpectator flag in joinRoom when requested', async () => {
    const spy = mockJsonFetch(200, {
      memberId: 'm1',
      joinToken: 'tok1',
      joinedAsSpectator: true,
      state: { roomId: 'room-1' },
    });

    const res = await joinRoom({
      roomId: 'room-1',
      passcode: 'secret',
      displayName: 'Watcher',
      asSpectator: true,
    });
    expect(res.joinedAsSpectator).toBe(true);
    expect(spy).toHaveBeenCalledWith('/api/rooms/room-1/join', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        passcode: 'secret',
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

  it('omits X-Host-Secret when hostSecret is omitted and sends same-origin credentials on all requests', async () => {
    const createSpy = mockJsonFetch(200, {
      roomId: 'r1',
      hostToken: 'ht',
      memberId: 'm1',
      state: {},
    });
    await createRoom({
      passcode: 'pass',
      replayUrl: 'https://bar-rts.com/replays/demo.sdfz',
    });
    expect(createSpy).toHaveBeenCalledWith('/api/rooms', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        passcode: 'pass',
        replayUrl: 'https://bar-rts.com/replays/demo.sdfz',
      }),
    });

    const createWithSecretSpy = mockJsonFetch(200, {
      roomId: 'r1',
      hostToken: 'ht',
      memberId: 'm1',
      state: {},
    });
    await createRoom({
      hostSecret: 'manual-secret',
      passcode: 'pass',
      replayUrl: 'https://bar-rts.com/replays/demo.sdfz',
    });
    expect(createWithSecretSpy).toHaveBeenCalledWith('/api/rooms', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'X-Host-Secret': 'manual-secret',
      },
      body: JSON.stringify({
        passcode: 'pass',
        replayUrl: 'https://bar-rts.com/replays/demo.sdfz',
      }),
    });

    const joinSpy = mockJsonFetch(200, {
      memberId: 'm2',
      joinToken: 'jt',
      state: {},
    });
    await joinRoom({ roomId: 'r1', passcode: 'pass', displayName: 'Bob' });
    expect(joinSpy.mock.calls[0]?.[1]?.credentials).toBe('same-origin');

    const roomSpy = mockJsonFetch(200, { state: {} });
    await fetchRoomState('r1', 'tok');
    expect(roomSpy.mock.calls[0]?.[1]?.credentials).toBe('same-origin');

    const launchSpy = mockJsonFetch(200, {});
    await fetchLaunchPayload('r1', 'tok');
    expect(launchSpy.mock.calls[0]?.[1]?.credentials).toBe('same-origin');

    const previewSpy = mockJsonFetch(200, {});
    await fetchReplayPreview('r1', 'tok');
    expect(previewSpy.mock.calls[0]?.[1]?.credentials).toBe('same-origin');
  });
});
