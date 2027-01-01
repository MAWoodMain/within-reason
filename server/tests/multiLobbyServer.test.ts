import fs from 'node:fs';
import type http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';

import type {
  AdminLiveRoomsResponse,
  BrowserRoomMembershipSummary,
  LaunchPayload,
  MatchTelemetry,
  PublicRoomsListResponse,
  RoomState,
  ServerCapacityInfo,
  ServerWsMessage,
} from '@within-reason/shared';

import {
  createServerApp,
  type MatchController,
  type MatchControllerContext,
  type MatchRuntimeInfo,
  type ServerApp,
} from '../src/index.js';
import { MatchCancelledError } from '../src/orchestrator/matchRunner.js';

const HOST_SECRET = 'multi-lobby-host-secret';
const ADMIN_TOKEN = 'multi-lobby-admin-token';
const DEMO_MAGIC = 'spring demofile\0';
const HEADER_SIZE = 352;

function buildMinimalSdfz(mapName = 'Kings Assault v1.3'): Buffer {
  const script = [
    '[GAME]',
    '{',
    `  Mapname=${mapName};`,
    '  Gametype=Beyond All Reason test-32279-1d0dc3b;',
    '  StartPosType=2;',
    '  NumPlayers=3;',
    '  NumTeams=2;',
    '  NumAllyTeams=2;',
    '  [PLAYER0] { Name=Alpha; Spectator=0; Team=0; }',
    '  [PLAYER1] { Name=Beta; Spectator=0; Team=1; }',
    '  [PLAYER2] { Name=OrigSpec; Spectator=1; Team=0; }',
    '  [TEAM0] { TeamLeader=0; AllyTeam=0; }',
    '  [TEAM1] { TeamLeader=1; AllyTeam=1; }',
    '  [ALLYTEAM0] { NumAllies=0; }',
    '  [ALLYTEAM1] { NumAllies=0; }',
    '}',
  ].join('\n');
  const scriptBuf = Buffer.from(script, 'utf8');
  const keyframe = Buffer.alloc(5);
  keyframe[0] = 1;
  keyframe.writeInt32LE(0, 1);
  const newframe = Buffer.from([2]);
  const chunks: Buffer[] = [];
  const pushChunk = (t: number, payload: Buffer) => {
    const ch = Buffer.alloc(8);
    ch.writeFloatLE(t, 0);
    ch.writeUInt32LE(payload.length, 4);
    chunks.push(ch, payload);
  };
  pushChunk(1, keyframe);
  for (let i = 1; i <= 120; i++) {
    pushChunk(1 + i / 30, newframe);
  }
  const streamBuf = Buffer.concat(chunks);
  const header = Buffer.alloc(HEADER_SIZE, 0);
  header.write(DEMO_MAGIC, 0, 16, 'ascii');
  header.writeInt32LE(5, 16);
  header.writeInt32LE(HEADER_SIZE, 20);
  header.write('2026.09.03', 24, 255, 'utf8');
  header.writeInt32LE(scriptBuf.length, 304);
  header.writeInt32LE(streamBuf.length, 308);
  header.writeInt32LE(4, 312);
  header.writeInt32LE(5, 316);
  header.writeInt32LE(3, 320);
  return zlib.gzipSync(Buffer.concat([header, scriptBuf, streamBuf]));
}

class CookieJar {
  private readonly cookies = new Map<string, string>();

  absorb(res: Response): string[] {
    const getSetCookie = (
      res.headers as Headers & { getSetCookie?: () => string[] }
    ).getSetCookie;
    const rawList = getSetCookie
      ? getSetCookie.call(res.headers)
      : res.headers.get('set-cookie')
        ? [res.headers.get('set-cookie')!]
        : [];
    for (const raw of rawList) {
      const firstPart = raw.split(';')[0] ?? '';
      const eqIdx = firstPart.indexOf('=');
      if (eqIdx <= 0) continue;
      const name = firstPart.slice(0, eqIdx).trim();
      const value = firstPart.slice(eqIdx + 1).trim();
      if (/Max-Age=0\b/i.test(raw) || value === '') {
        this.cookies.delete(name);
      } else {
        this.cookies.set(name, value);
      }
    }
    return rawList;
  }

  header(): string {
    return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
  }

  get(name: string): string | undefined {
    return this.cookies.get(name);
  }

  set(name: string, value: string): void {
    this.cookies.set(name, value);
  }
}

interface ControlledMatchEntry {
  ctx: MatchControllerContext;
  startedAt: number;
  stopped: boolean;
}

function createControlledMatchController(opts?: {
  onStart?: (ctx: MatchControllerContext) => Promise<void> | void;
  delayStopMs?: number;
}) {
  const active = new Map<string, ControlledMatchEntry>();
  const allContexts: MatchControllerContext[] = [];
  const stoppedRoomIds: string[] = [];
  let stopAllCalled = 0;

  const controller: MatchController = {
    async startMatch(ctx) {
      allContexts.push(ctx);
      active.set(ctx.roomId, { ctx, startedAt: Date.now(), stopped: false });
      if (opts?.onStart) {
        await opts.onStart(ctx);
      }
    },
    async stopMatch(roomId) {
      stoppedRoomIds.push(roomId);
      const entry = active.get(roomId);
      if (!entry) return;
      if (opts?.delayStopMs) {
        await new Promise((r) => setTimeout(r, opts.delayStopMs));
      }
      entry.stopped = true;
      active.delete(roomId);
      entry.ctx.emitStatus('STOPPED', 'Match stopped');
      entry.ctx.onCleanupComplete?.(entry.ctx.attemptId);
    },
    getRuntimeInfo(roomId): MatchRuntimeInfo | null {
      const entry = active.get(roomId);
      if (!entry) return null;
      return {
        assignedPort: entry.ctx.hostPort ?? 8452,
        startedAt: entry.startedAt,
        processCount: 1 + (entry.ctx.customWorkers?.length ?? 0),
      };
    },
    async stopAllMatches() {
      stopAllCalled += 1;
      const roomIds = [...active.keys()];
      for (const roomId of roomIds) {
        await controller.stopMatch(roomId);
      }
    },
  };

  return {
    controller,
    active,
    allContexts,
    stoppedRoomIds,
    getStopAllCalled: () => stopAllCalled,
  };
}

function connectWs(
  url: string,
  headers?: Record<string, string>,
): Promise<{
  ws: WebSocket;
  messages: ServerWsMessage[];
  waitForMessage: (
    pred: (msg: ServerWsMessage) => boolean,
  ) => Promise<ServerWsMessage>;
  waitForClose: () => Promise<{ code: number; reason: string }>;
}> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, headers ? { headers } : undefined);
    const messages: ServerWsMessage[] = [];
    const waiters: Array<{
      pred: (msg: ServerWsMessage) => boolean;
      resolve: (msg: ServerWsMessage) => void;
    }> = [];
    let closedInfo: { code: number; reason: string } | null = null;
    const closeWaiters: Array<(info: { code: number; reason: string }) => void> =
      [];

    ws.on('message', (data) => {
      const parsed = JSON.parse(data.toString('utf8')) as ServerWsMessage;
      messages.push(parsed);
      for (let i = waiters.length - 1; i >= 0; i--) {
        if (waiters[i].pred(parsed)) {
          const w = waiters.splice(i, 1)[0];
          w.resolve(parsed);
        }
      }
    });

    ws.once('close', (code, reasonBuf) => {
      closedInfo = { code, reason: reasonBuf.toString('utf8') };
      while (closeWaiters.length > 0) {
        closeWaiters.shift()!(closedInfo);
      }
    });

    const waitForMessage = (pred: (msg: ServerWsMessage) => boolean) => {
      const existing = messages.find(pred);
      if (existing) {
        return Promise.resolve(existing);
      }
      return new Promise<ServerWsMessage>((res) => {
        waiters.push({ pred, resolve: res });
      });
    };

    const waitForClose = () => {
      if (closedInfo) {
        return Promise.resolve(closedInfo);
      }
      return new Promise<{ code: number; reason: string }>((res) => {
        closeWaiters.push(res);
      });
    };

    ws.once('open', () =>
      resolve({ ws, messages, waitForMessage, waitForClose }),
    );
    ws.once('error', (err) => reject(err));
  });
}

function waitNextMessage(
  ws: WebSocket,
  pred: (msg: ServerWsMessage) => boolean,
): Promise<ServerWsMessage> {
  return new Promise((resolve) => {
    const onMsg = (data: WebSocket.RawData) => {
      const parsed = JSON.parse(data.toString('utf8')) as ServerWsMessage;
      if (pred(parsed)) {
        ws.off('message', onMsg);
        resolve(parsed);
      }
    };
    ws.on('message', onMsg);
  });
}

function probeWsStatus(
  url: string,
  headers?: Record<string, string>,
): Promise<number> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, headers ? { headers } : undefined);
    ws.once('unexpected-response', (_req, res: http.IncomingMessage) => {
      resolve(res.statusCode ?? 0);
    });
    ws.once('open', () => {
      ws.close();
      resolve(101);
    });
    ws.once('error', reject);
  });
}

describe('Multi-Lobby HTTP/WS Server Integration', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop()!;
      await fn();
    }
  });

  async function startMultiLobbyApp(opts?: {
    maxGameServers?: number;
    hostPort?: number;
    lobbyIdleTimeoutMinutes?: number;
    hostDisconnectGraceSeconds?: number;
    roomAccessMaxAgeMs?: number;
    now?: () => number;
    matchController?: MatchController;
    maxUploadBytes?: number;
    adminToken?: string;
    launcherDistDir?: string;
    demoForUrl?: Buffer;
  }): Promise<{
    app: ServerApp;
    baseUrl: string;
    wsBaseUrl: string;
    workDir: string;
  }> {
    const workDir = fs.mkdtempSync(
      path.join(os.tmpdir(), 'within-reason-ml-server-'),
    );
    cleanups.push(async () => {
      fs.rmSync(workDir, { recursive: true, force: true });
    });

    const demoBuffer = opts?.demoForUrl ?? buildMinimalSdfz();
    const app = createServerApp({
      hostSecret: HOST_SECRET,
      adminToken: opts?.adminToken !== undefined ? opts.adminToken : ADMIN_TOKEN,
      hostPort: opts?.hostPort ?? 8452,
      maxGameServers: opts?.maxGameServers ?? 2,
      lobbyIdleTimeoutMinutes: opts?.lobbyIdleTimeoutMinutes ?? 15,
      hostDisconnectGraceSeconds: opts?.hostDisconnectGraceSeconds ?? 60,
      roomAccessMaxAgeMs: opts?.roomAccessMaxAgeMs,
      now: opts?.now,
      hostIp: '203.0.113.20',
      assetCacheDir: workDir,
      archiveDir: path.join(workDir, 'archive'),
      launcherDistDir: opts?.launcherDistDir,
      maxUploadBytes: opts?.maxUploadBytes ?? 2 * 1024 * 1024,
      matchController: opts?.matchController,
      authRateLimiterOptions: {
        failDelayMs: 0,
        globalLockoutSteps: [],
        perIpLockoutSteps: [],
      },
      urlGuardOptions: {
        lookup: async () => [{ address: '51.89.123.45', family: 4 }],
        fetchImpl: async () => new Response(demoBuffer, { status: 200 }),
      },
    });

    await new Promise<void>((resolve) => {
      app.server.listen(0, '127.0.0.1', () => resolve());
    });
    cleanups.push(() => app.close());

    const addr = app.server.address() as AddressInfo;
    return {
      app,
      baseUrl: `http://127.0.0.1:${addr.port}`,
      wsBaseUrl: `ws://127.0.0.1:${addr.port}`,
      workDir,
    };
  }

  it('warns the whole lobby, accepts a guest response and option edits, then closes AFK sockets', async () => {
    const { app, wsBaseUrl } = await startMultiLobbyApp();
    const minute = 60_000;
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    try {
      const { roomId, hostToken } = app.roomManager.createCustomRoom({
        hostName: 'Alice', mapName: 'Red Comet Remake 1.8',
        engineVersion: '2026.09.03', gameType: 'Beyond All Reason test',
      });
      const { joinToken } = app.roomManager.joinRoom(roomId, '', 'Bob');
      const sockets = await Promise.all([hostToken, joinToken].map(async token => {
        const client = await connectWs(wsBaseUrl + '/ws?room=' + roomId + '&token=' + token);
        cleanups.push(async () => client.ws.close());
        await client.waitForMessage(m => m.type === 'room_state');
        return client;
      }));
      for (const [actor, action] of [
        [sockets[1], { type: 'lobby_activity' }],
        [sockets[0], { type: 'update_custom_config', isFfa: true }],
      ] as const) {
        vi.advanceTimersByTime(25 * minute - 1);
        const warnings = sockets.map(c => waitNextMessage(c.ws, m => m.type === 'afk_warning'));
        vi.advanceTimersByTime(1);
        for (const warning of await Promise.all(warnings)) {
          expect(warning).toEqual({ type: 'afk_warning', remainingMs: 5 * minute });
        }
        vi.advanceTimersByTime(5 * minute - 1);
        const cleared = sockets.map(c => waitNextMessage(c.ws, m => m.type === 'afk_warning'));
        actor.ws.send(JSON.stringify(action));
        for (const notice of await Promise.all(cleared)) {
          expect(notice).toEqual({ type: 'afk_warning', remainingMs: null });
        }
      }
      vi.advanceTimersByTime(30 * minute - 1);
      expect(app.roomManager.hasRoom(roomId)).toBe(true);
      vi.advanceTimersByTime(1);
      expect(app.roomManager.hasRoom(roomId)).toBe(false);
      for (const client of sockets) {
        expect(await client.waitForClose()).toMatchObject({ code: 1000, reason: 'Lobby expired due to inactivity' });
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it('1. hosts concurrent Room A and Room B without affecting A sockets, downloads, active match, or reports when B is created, updated, or closed', async () => {
    const tmpDist = fs.mkdtempSync(path.join(os.tmpdir(), 'within-reason-dl-'));
    cleanups.push(async () => {
      fs.rmSync(tmpDist, { recursive: true, force: true });
    });
    fs.writeFileSync(
      path.join(tmpDist, 'within-reason-launcher-linux-amd64'),
      Buffer.from('ELF-launcher'),
    );

    const controlled = createControlledMatchController();
    const { app, baseUrl, wsBaseUrl } = await startMultiLobbyApp({
      maxGameServers: 2,
      matchController: controlled.controller,
      launcherDistDir: tmpDist,
    });

    // Create Room A (no passcode, custom title)
    const hostAJar = new CookieJar();
    const createARes = await fetch(`${baseUrl}/api/rooms/custom`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': HOST_SECRET,
      },
      body: JSON.stringify({
        title: 'Alpha Lobby',
        hostName: 'HostA',
        mapName: 'Supreme Isthmus v2.1',
      }),
    });
    expect(createARes.status).toBe(201);
    hostAJar.absorb(createARes);
    const roomA = (await createARes.json()) as {
      roomId: string;
      hostToken: string;
      memberId: string;
      state: RoomState;
    };
    expect(roomA.state.title).toBe('Alpha Lobby');
    expect(roomA.state.hasPasscode).toBe(false);

    // Connect Host A over WS and start Room A's match
    const hostAWs = await connectWs(
      `${wsBaseUrl}/ws?room=${roomA.roomId}&token=${roomA.hostToken}`,
    );
    cleanups.push(async () => hostAWs.ws.close());
    await hostAWs.waitForMessage((m) => m.type === 'room_state');

    const startAWait = waitNextMessage(
      hostAWs.ws,
      (m) => m.type === 'match_status' && m.status === 'WAITING_FOR_CLIENTS',
    );
    hostAWs.ws.send(JSON.stringify({ type: 'start_match' }));
    await startAWait;

    // Seed a completed match summary on Room A to verify it stays intact
    app.roomManager.setLastCompletedMatch(roomA.roomId, {
      matchId: 'match-room-a-1',
      roomId: roomA.roomId,
      gameMode: 'standard',
      mapName: 'Supreme Isthmus v2.1',
      durationSec: 300,
      endedAt: new Date().toISOString(),
      interviewExpiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
      outcomeSummary: 'Completed',
      reports: [],
    });

    // Create Room B concurrently while Room A has an active match -> 201 (never 409 or replaces A!)
    const hostBJar = new CookieJar();
    const createBRes = await fetch(`${baseUrl}/api/rooms/custom`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': HOST_SECRET,
      },
      body: JSON.stringify({
        title: 'Beta Lobby',
        passcode: 'beta-secret',
        hostName: 'HostB',
        mapName: 'Red Comet Remake 1.8',
      }),
    });
    expect(createBRes.status).toBe(201);
    hostBJar.absorb(createBRes);
    const roomB = (await createBRes.json()) as {
      roomId: string;
      hostToken: string;
      state: RoomState;
    };
    expect(roomB.roomId).not.toBe(roomA.roomId);
    expect(roomB.state.hasPasscode).toBe(true);

    // Connect Host B, update Room B config, then close Room B
    const hostBWs = await connectWs(`${wsBaseUrl}/ws?room=${roomB.roomId}`, {
      cookie: hostBJar.header(),
    });
    cleanups.push(async () => hostBWs.ws.close());
    await hostBWs.waitForMessage((m) => m.type === 'room_state');

    const bUpdate = waitNextMessage(
      hostBWs.ws,
      (m) =>
        m.type === 'room_state' && m.state.customLobby?.title === 'Beta Renamed',
    );
    hostBWs.ws.send(
      JSON.stringify({ type: 'update_custom_config', title: 'Beta Renamed' }),
    );
    await bUpdate;

    // Close Room B via DELETE /api/rooms/:id
    const bCloseWait = hostBWs.waitForClose();
    const deleteBRes = await fetch(`${baseUrl}/api/rooms/${roomB.roomId}`, {
      method: 'DELETE',
      headers: { cookie: hostBJar.header() },
    });
    expect(deleteBRes.status).toBe(200);
    const bCloseInfo = await bCloseWait;
    expect(bCloseInfo.code).toBe(1000);
    expect(bCloseInfo.reason).toBe('Lobby closed by host');

    // Room A socket, active match, launch endpoint, reports, and downloads remain completely intact!
    expect(hostAWs.ws.readyState).toBe(WebSocket.OPEN);
    expect(controlled.active.has(roomA.roomId)).toBe(true);

    const roomAGet = await fetch(`${baseUrl}/api/rooms/${roomA.roomId}`, {
      headers: { cookie: hostAJar.header() },
    });
    expect(roomAGet.status).toBe(200);
    const roomAState = ((await roomAGet.json()) as { state: RoomState }).state;
    expect(roomAState.matchStatus).toBe('WAITING_FOR_CLIENTS');
    expect(roomAState.lastCompletedMatch?.matchId).toBe('match-room-a-1');

    const dlRes = await fetch(
      `${baseUrl}/downloads/within-reason-launcher-linux-amd64`,
      { headers: { cookie: hostAJar.header() } },
    );
    expect(dlRes.status).toBe(200);
  });

  it('2. enforces GET /api/rooms public allowlist, excludes AI & spectators from humanPlayerCount, clears legacy cookie, renews host cookie, and reports live GET /api/capacity', async () => {
    const controlled = createControlledMatchController();
    const { baseUrl, wsBaseUrl } = await startMultiLobbyApp({
      maxGameServers: 2,
      hostPort: 8452,
      matchController: controlled.controller,
    });

    // Create a protected room with 1 host human + 1 AI bot + 1 spectator + 1 chat message
    const hostRes = await fetch(`${baseUrl}/api/rooms/custom`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': HOST_SECRET,
      },
      body: JSON.stringify({
        title: 'Allowlist Test Room',
        passcode: 'top-secret-passcode',
        hostName: 'HostCaptain',
        mapName: 'Supreme Isthmus v2.1',
        bots: [{ allyTeamId: 1, aiShortName: 'BARb', aiKind: 'skirmish' }],
      }),
    });
    expect(hostRes.status).toBe(201);
    const created = (await hostRes.json()) as {
      roomId: string;
      hostToken: string;
      memberId: string;
    };

    // Join a spectator (must pass valid passcode!)
    const badSpecJoin = await fetch(
      `${baseUrl}/api/rooms/${created.roomId}/join`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          passcode: '',
          displayName: 'SneakySpec',
          asSpectator: true,
        }),
      },
    );
    expect(badSpecJoin.status).toBe(401);

    const specJoin = await fetch(
      `${baseUrl}/api/rooms/${created.roomId}/join`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          passcode: 'top-secret-passcode',
          displayName: 'WatcherSpec',
          asSpectator: true,
        }),
      },
    );
    expect(specJoin.status).toBe(200);
    const specJar = new CookieJar();
    specJar.absorb(specJoin);

    // Send secret chat message in lobby
    const hostWs = await connectWs(
      `${wsBaseUrl}/ws?room=${created.roomId}&token=${created.hostToken}`,
    );
    cleanups.push(async () => hostWs.ws.close());
    await hostWs.waitForMessage((m) => m.type === 'room_state');
    const chatWait = waitNextMessage(hostWs.ws, (m) => m.type === 'chat_message');
    hostWs.ws.send(
      JSON.stringify({ type: 'send_chat', text: 'super-private-lobby-chat' }),
    );
    await chatWait;

    // Login host cookie to verify sliding renewal + legacy cookie clearing on GET /api/rooms
    const loginRes = await fetch(`${baseUrl}/api/auth/host`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ hostSecret: HOST_SECRET }),
    });
    const jar = new CookieJar();
    jar.absorb(loginRes);
    jar.set('within_reason_room', 'legacy-cookie-value');

    const roomsRes = await fetch(`${baseUrl}/api/rooms`, {
      headers: { cookie: jar.header() },
    });
    expect(roomsRes.status).toBe(200);
    const setCookies = jar.absorb(roomsRes);
    expect(
      setCookies.some(
        (c) => c.includes('within_reason_room=') && c.includes('Max-Age=0'),
      ),
    ).toBe(true);
    expect(setCookies.some((c) => c.includes('within_reason_host='))).toBe(true);

    const rawText = JSON.stringify(await roomsRes.json());
    // Must never leak passcode, tokens, chat, AI, or spectator names!
    expect(rawText).not.toContain('top-secret-passcode');
    expect(rawText).not.toContain(created.hostToken);
    expect(rawText).not.toContain('super-private-lobby-chat');
    expect(rawText).not.toContain('WatcherSpec');
    expect(rawText).not.toContain('BARb');

    const parsed = JSON.parse(rawText) as PublicRoomsListResponse;
    expect(parsed.capacity).toEqual({
      total: 2,
      inUse: 0,
      available: 2,
      basePort: 8452,
      maxPort: 8453,
    });
    expect(parsed.rooms).toHaveLength(1);
    expect(parsed.rooms[0]).toMatchObject({
      roomId: created.roomId,
      title: 'Allowlist Test Room',
      mode: 'custom',
      gameMode: 'standard',
      mapName: 'Supreme Isthmus v2.1',
      hostName: 'HostCaptain',
      humanPlayerCount: 1, // Host human only — excludes BARb AI and WatcherSpec!
      hasPasscode: true,
      matchStatus: 'IDLE',
      status: 'waiting',
      canSpectate: true,
    });
    // Strict key allowlist check
    expect(Object.keys(parsed.rooms[0]).sort()).toEqual([
      'canSpectate',
      'createdAt',
      'gameMode',
      'hasPasscode',
      'hostName',
      'humanPlayerCount',
      'mapName',
      'matchStatus',
      'mode',
      'roomId',
      'status',
      'title',
    ]);

    // Spectator browser session sees its own membership summary
    const specRoomsRes = await fetch(`${baseUrl}/api/rooms`, {
      headers: { cookie: specJar.header() },
    });
    const specRooms = (await specRoomsRes.json()) as PublicRoomsListResponse;
    expect(specRooms.memberships[created.roomId]?.displayName).toBe(
      'WatcherSpec',
    );
    expect(specRooms.memberships[created.roomId]?.isHost).toBe(false);

    // Capacity endpoint reflects live reservations when match starts
    const capBefore = (await (
      await fetch(`${baseUrl}/api/capacity`)
    ).json()) as ServerCapacityInfo;
    expect(capBefore).toEqual({
      total: 2,
      inUse: 0,
      available: 2,
      basePort: 8452,
      maxPort: 8453,
    });

    const waitStart = waitNextMessage(
      hostWs.ws,
      (m) => m.type === 'match_status' && m.status === 'WAITING_FOR_CLIENTS',
    );
    hostWs.ws.send(JSON.stringify({ type: 'start_match' }));
    await waitStart;

    const capDuring = (await (
      await fetch(`${baseUrl}/api/capacity`)
    ).json()) as ServerCapacityInfo;
    expect(capDuring.inUse).toBe(1);
    expect(capDuring.available).toBe(1);
  });

  it('3. handles simultaneous start_match with maxGameServers=1, rejects double-click without leaking port, releases port on stop, and ignores stale attempt #1 callbacks during rematch #2', async () => {
    const controlled = createControlledMatchController();
    const { baseUrl, wsBaseUrl } = await startMultiLobbyApp({
      maxGameServers: 1,
      hostPort: 8452,
      matchController: controlled.controller,
    });

    // Create Room 1 & Room 2
    const createRoom = async (title: string, mapName: string) => {
      const res = await fetch(`${baseUrl}/api/rooms/custom`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-host-secret': HOST_SECRET,
        },
        body: JSON.stringify({ title, mapName }),
      });
      expect(res.status).toBe(201);
      return (await res.json()) as { roomId: string; hostToken: string };
    };

    const r1 = await createRoom('Room One', 'Supreme Isthmus v2.1');
    const r2 = await createRoom('Room Two', 'Red Comet Remake 1.8');

    const ws1 = await connectWs(
      `${wsBaseUrl}/ws?room=${r1.roomId}&token=${r1.hostToken}`,
    );
    const ws2 = await connectWs(
      `${wsBaseUrl}/ws?room=${r2.roomId}&token=${r2.hostToken}`,
    );
    cleanups.push(async () => {
      ws1.ws.close();
      ws2.ws.close();
    });
    await ws1.waitForMessage((m) => m.type === 'room_state');
    await ws2.waitForMessage((m) => m.type === 'room_state');

    // Fire start_match simultaneously on both rooms
    const r1Outcome = waitNextMessage(
      ws1.ws,
      (m) =>
        (m.type === 'match_status' && m.status === 'WAITING_FOR_CLIENTS') ||
        m.type === 'error',
    );
    const r2Outcome = waitNextMessage(
      ws2.ws,
      (m) =>
        (m.type === 'match_status' && m.status === 'WAITING_FOR_CLIENTS') ||
        m.type === 'error',
    );
    ws1.ws.send(JSON.stringify({ type: 'start_match' }));
    ws2.ws.send(JSON.stringify({ type: 'start_match' }));

    const [m1, m2] = await Promise.all([r1Outcome, r2Outcome]);
    const outcomes = [
      { id: r1.roomId, token: r1.hostToken, ws: ws1.ws, msg: m1 },
      { id: r2.roomId, token: r2.hostToken, ws: ws2.ws, msg: m2 },
    ];
    const winner = outcomes.find((o) => o.msg.type === 'match_status')!;
    const loser = outcomes.find((o) => o.msg.type === 'error')!;
    expect(winner).toBeDefined();
    expect(loser).toBeDefined();
    expect(loser.msg.type === 'error' && loser.msg.code).toBe(
      'SERVER_POOL_FULL',
    );
    expect(loser.msg.type === 'error' && loser.msg.message).toContain(
      'Waiting for available game server',
    );

    // Winner reserved port 8452; loser's settings & status are completely intact
    const attempt1Ctx = controlled.allContexts[0]!;
    expect(attempt1Ctx.roomId).toBe(winner.id);
    expect(attempt1Ctx.hostPort).toBe(8452);

    const loserStateRes = await fetch(
      `${baseUrl}/api/rooms/${loser.id}?token=${loser.token}`,
    );
    const loserState = ((await loserStateRes.json()) as { state: RoomState })
      .state;
    expect(loserState.matchStatus).toBe('IDLE');
    expect(loserState.activeHostPort).toBeNull();

    // Public room browser shows waiting_for_server for the waiting room when pool is full
    const publicList = (await (
      await fetch(`${baseUrl}/api/rooms`)
    ).json()) as PublicRoomsListResponse;
    const loserSummary = publicList.rooms.find((r) => r.roomId === loser.id);
    expect(loserSummary?.status).toBe('waiting_for_server');

    // Double-clicking start_match on the winning room is rejected cleanly without leaking a port
    const doubleClickErr = waitNextMessage(
      winner.ws,
      (m) => m.type === 'error',
    );
    winner.ws.send(JSON.stringify({ type: 'start_match' }));
    const dupMsg = await doubleClickErr;
    expect(dupMsg.type === 'error' && dupMsg.code).toBe('MATCH_ACTIVE');
    expect(controlled.allContexts).toHaveLength(1);

    // Stop winning room -> releases port 8452 once
    const stopWait = waitNextMessage(
      winner.ws,
      (m) => m.type === 'match_status' && m.status === 'STOPPED',
    );
    winner.ws.send(JSON.stringify({ type: 'stop_match' }));
    await stopWait;

    const capAfterStop = (await (
      await fetch(`${baseUrl}/api/capacity`)
    ).json()) as ServerCapacityInfo;
    expect(capAfterStop.inUse).toBe(0);
    expect(capAfterStop.available).toBe(1);

    // Rematch on winner (attempt #2) grabs port 8452 again
    const rematchWait = waitNextMessage(
      winner.ws,
      (m) => m.type === 'match_status' && m.status === 'WAITING_FOR_CLIENTS',
    );
    winner.ws.send(JSON.stringify({ type: 'start_match' }));
    await rematchWait;

    const attempt2Ctx = controlled.allContexts[1]!;
    expect(attempt2Ctx.attemptId).not.toBe(attempt1Ctx.attemptId);
    expect(attempt2Ctx.hostPort).toBe(8452);

    // Fire STALE callbacks from attempt #1 during rematch #2 -> ALL must be ignored!
    const staleTelemetry: MatchTelemetry = {
      connectedPlayerNums: [99],
      syncProgress: null,
      recentLogs: ['stale-log-from-attempt-1'],
    };
    attempt1Ctx.emitStatus('ERROR', 'Stale crash from attempt 1', undefined, 0, 'Stale error');
    attempt1Ctx.emitTelemetry?.(staleTelemetry);
    attempt1Ctx.onMatchArchived?.({
      matchId: 'stale-archive-1',
      roomId: winner.id,
      gameMode: 'standard',
      mapName: 'Stale Map',
      durationSec: 1,
      endedAt: new Date().toISOString(),
      interviewExpiresAt: new Date(Date.now() + 60_000).toISOString(),
      outcomeSummary: 'Stale',
      reports: [],
    });
    attempt1Ctx.onCleanupComplete?.(attempt1Ctx.attemptId);

    // Verify rematch #2 is untouched AND port 8452 is STILL reserved!
    const capStillReserved = (await (
      await fetch(`${baseUrl}/api/capacity`)
    ).json()) as ServerCapacityInfo;
    expect(capStillReserved.inUse).toBe(1);

    const winnerState = (
      (await (
        await fetch(`${baseUrl}/api/rooms/${winner.id}?token=${winner.token}`)
      ).json()) as { state: RoomState }
    ).state;
    expect(winnerState.matchStatus).toBe('WAITING_FOR_CLIENTS');
    expect(winnerState.activeHostPort).toBe(8452);
    expect(winnerState.matchError).toBeUndefined();
    expect(winnerState.lastCompletedMatch?.matchId).not.toBe('stale-archive-1');
    expect(winnerState.matchTelemetry?.recentLogs).not.toContain(
      'stale-log-from-attempt-1',
    );

    // Now stop rematch #2 -> port 8452 freed -> loser room can start!
    const stop2Wait = waitNextMessage(
      winner.ws,
      (m) => m.type === 'match_status' && m.status === 'STOPPED',
    );
    winner.ws.send(JSON.stringify({ type: 'stop_match' }));
    await stop2Wait;

    const loserStartWait = waitNextMessage(
      loser.ws,
      (m) => m.type === 'match_status' && m.status === 'WAITING_FOR_CLIENTS',
    );
    loser.ws.send(JSON.stringify({ type: 'start_match' }));
    await loserStartWait;
    expect(controlled.allContexts[2]?.roomId).toBe(loser.id);
    expect(controlled.allContexts[2]?.hostPort).toBe(8452);
  });

  it('4. rejects premature GET /api/rooms/:id/launch with 409 MATCH_NOT_ACTIVE and returns mapped public ports for concurrent matches', async () => {
    const controlled = createControlledMatchController();
    const { baseUrl, wsBaseUrl } = await startMultiLobbyApp({
      maxGameServers: 2,
      hostPort: 8452,
      matchController: controlled.controller,
    });

    const configured = await fetch(baseUrl + '/api/admin/infrastructure', {
      method: 'PUT', headers: { Authorization: 'Bearer ' + ADMIN_TOKEN, 'Content-Type': 'application/json' },
      body: JSON.stringify({ revision: 0, settings: {
        maxGameServers: 2, lobbyIdleTimeoutMinutes: 15, hostDisconnectGraceSeconds: 60,
        forwardedPorts: [{ publicPort: 30001, containerPort: 8452 }, { publicPort: 30007, containerPort: 8550 }],
      } }),
    });
    expect(configured.status).toBe(200);

    const r1Res = await fetch(`${baseUrl}/api/rooms/custom`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': HOST_SECRET,
      },
      body: JSON.stringify({ title: 'Port 8452 Room', hostName: 'Host1' }),
    });
    const r1Jar = new CookieJar();
    r1Jar.absorb(r1Res);
    const r1 = (await r1Res.json()) as { roomId: string; hostToken: string };

    const r2Res = await fetch(`${baseUrl}/api/rooms/custom`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': HOST_SECRET,
      },
      body: JSON.stringify({ title: 'Port 8453 Room', hostName: 'Host2' }),
    });
    const r2 = (await r2Res.json()) as { roomId: string; hostToken: string };

    // Premature /launch while IDLE -> 409 MATCH_NOT_ACTIVE
    const prematureRes = await fetch(
      `${baseUrl}/api/rooms/${r1.roomId}/launch?token=${r1.hostToken}`,
    );
    expect(prematureRes.status).toBe(409);
    expect(((await prematureRes.json()) as { error: string }).error).toBe(
      'MATCH_NOT_ACTIVE',
    );

    const ws1 = await connectWs(
      `${wsBaseUrl}/ws?room=${r1.roomId}&token=${r1.hostToken}`,
    );
    const ws2 = await connectWs(
      `${wsBaseUrl}/ws?room=${r2.roomId}&token=${r2.hostToken}`,
    );
    cleanups.push(async () => {
      ws1.ws.close();
      ws2.ws.close();
    });
    await ws1.waitForMessage((m) => m.type === 'room_state');
    await ws2.waitForMessage((m) => m.type === 'room_state');

    const start1 = waitNextMessage(
      ws1.ws,
      (m) => m.type === 'match_status' && m.status === 'WAITING_FOR_CLIENTS',
    );
    ws1.ws.send(JSON.stringify({ type: 'start_match' }));
    await start1;

    const start2 = waitNextMessage(
      ws2.ws,
      (m) => m.type === 'match_status' && m.status === 'WAITING_FOR_CLIENTS',
    );
    ws2.ws.send(JSON.stringify({ type: 'start_match' }));
    await start2;

    // Room 1 launch works via browser session cookie (no ?token=) and returns the first public port
    const launch1Res = await fetch(
      `${baseUrl}/api/rooms/${r1.roomId}/launch`,
      { headers: { cookie: r1Jar.header() } },
    );
    expect(launch1Res.status).toBe(200);
    const launch1 = (await launch1Res.json()) as LaunchPayload;
    expect(launch1.hostPort).toBe(30001);

    // Room 2 launch via query token returns the second public port
    const launch2Res = await fetch(
      `${baseUrl}/api/rooms/${r2.roomId}/launch?token=${r2.hostToken}`,
    );
    expect(launch2Res.status).toBe(200);
    const launch2 = (await launch2Res.json()) as LaunchPayload;
    expect(launch2.hostPort).toBe(30007);
    expect(controlled.allContexts.map(ctx => ctx.hostPort)).toEqual([8452, 8550]);
  });

  it('5. enforces live host/editor/player permissions on WS, replay upload, and interviews without creation-secret privilege bleed', async () => {
    const controlled = createControlledMatchController();
    const { app, baseUrl, wsBaseUrl, workDir } = await startMultiLobbyApp({
      maxGameServers: 2,
      maxUploadBytes: 128 * 1024,
      matchController: controlled.controller,
    });

    const sdfz1 = buildMinimalSdfz('Map One v1');
    const sdfz2 = buildMinimalSdfz('Map Two v2');
    const sdfz3 = buildMinimalSdfz('Map Three v3');

    // Create a replay-resume room (Host A)
    const createForm = new FormData();
    createForm.set(
      'replay',
      new Blob([new Uint8Array(sdfz1)], { type: 'application/gzip' }),
      'first.sdfz',
    );
    createForm.set('hostName', 'OrigHost');
    const createRes = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: { 'x-host-secret': HOST_SECRET },
      body: createForm,
    });
    expect(createRes.status).toBe(201);
    const room = (await createRes.json()) as {
      roomId: string;
      hostToken: string;
      memberId: string;
    };

    // Join Alice and Bob (NO creation secret!)
    const joinMember = async (name: string) => {
      const res = await fetch(`${baseUrl}/api/rooms/${room.roomId}/join`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ displayName: name }),
      });
      expect(res.status).toBe(200);
      const jar = new CookieJar();
      jar.absorb(res);
      const data = (await res.json()) as {
        memberId: string;
        joinToken: string;
      };
      return { ...data, jar };
    };

    const alice = await joinMember('Alice');
    const bob = await joinMember('Bob');

    // Outsider holds valid creation secret (within_reason_host cookie + X-Host-Secret)
    const outsiderJar = new CookieJar();
    const outsiderLogin = await fetch(`${baseUrl}/api/auth/host`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ hostSecret: HOST_SECRET }),
    });
    outsiderJar.absorb(outsiderLogin);

    // Connect Host, Alice, Bob over WS
    const hostWs = await connectWs(
      `${wsBaseUrl}/ws?room=${room.roomId}&token=${room.hostToken}`,
    );
    const aliceWs = await connectWs(`${wsBaseUrl}/ws?room=${room.roomId}`, {
      cookie: alice.jar.header(),
    });
    const bobWs = await connectWs(`${wsBaseUrl}/ws?room=${room.roomId}`, {
      cookie: bob.jar.header(),
    });
    cleanups.push(async () => {
      hostWs.ws.close();
      aliceWs.ws.close();
      bobWs.ws.close();
    });
    await hostWs.waitForMessage((m) => m.type === 'room_state');
    await aliceWs.waitForMessage((m) => m.type === 'room_state');
    await bobWs.waitForMessage((m) => m.type === 'room_state');

    // Outsider with ONLY creation secret has ZERO control: cannot replace replay, close room, or submit interview!
    const outsiderReplayForm = new FormData();
    outsiderReplayForm.set(
      'replay',
      new Blob([new Uint8Array(sdfz2)], { type: 'application/gzip' }),
      'outsider.sdfz',
    );
    const outsiderReplayRes = await fetch(
      `${baseUrl}/api/rooms/${room.roomId}/replay`,
      {
        method: 'POST',
        headers: {
          cookie: outsiderJar.header(),
          'x-host-secret': HOST_SECRET,
        },
        body: outsiderReplayForm,
      },
    );
    expect(outsiderReplayRes.status).toBe(401);

    const outsiderDeleteRes = await fetch(`${baseUrl}/api/rooms/${room.roomId}`, {
      method: 'DELETE',
      headers: {
        cookie: outsiderJar.header(),
        'x-host-secret': HOST_SECRET,
      },
    });
    expect(outsiderDeleteRes.status).toBe(401);

    // Seed archived match for room and verify outsider with host cookie OR x-host-secret CANNOT access/submit interview!
    await app.matchArchiveService.startMatchSession({
      matchId: 'match-bleed-check',
      roomId: room.roomId,
      startedAt: new Date(Date.now() - 120_000).toISOString(),
      roomMode: 'resume',
      gameMode: 'standard',
      mapName: 'Map One v1',
      engineVersion: '2026.09.03',
      gameType: 'BAR',
      players: [{ name: 'OrigHost', isSpectator: false }],
      modOptions: {},
    });
    await app.matchArchiveService.finalizeMatch('match-bleed-check', {
      endedAt: new Date(Date.now() - 30_000).toISOString(),
      durationSec: 90,
      outcome: { status: 'completed' },
      demoPath: null,
      infologPath: null,
    });

    const outsiderInterviewCookie = await fetch(
      `${baseUrl}/api/rooms/${room.roomId}/matches/match-bleed-check/interview`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          cookie: outsiderJar.header(),
        },
        body: JSON.stringify({ funRating: 1 }),
      },
    );
    expect(outsiderInterviewCookie.status).toBe(401);

    const outsiderInterviewHeader = await fetch(
      `${baseUrl}/api/rooms/${room.roomId}/matches/match-bleed-check/interview`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-host-secret': HOST_SECRET,
        },
        body: JSON.stringify({ funRating: 1 }),
      },
    );
    expect(outsiderInterviewHeader.status).toBe(401);

    // Grant edit access to Alice
    const grantWait = waitNextMessage(
      aliceWs.ws,
      (m) =>
        m.type === 'room_state' &&
        m.state.members.some(
          (mb) => mb.memberId === alice.memberId && mb.isEditor === true,
        ),
    );
    hostWs.ws.send(
      JSON.stringify({
        type: 'grant_edit_access',
        targetMemberId: alice.memberId,
      }),
    );
    await grantWait;

    // Editor Alice can scrub targetFrame AND replace replay WITHOUT creation secret!
    const tsWait = waitNextMessage(
      hostWs.ws,
      (m) => m.type === 'room_state' && m.state.targetFrame === 42,
    );
    aliceWs.ws.send(JSON.stringify({ type: 'set_timestamp', targetFrame: 42 }));
    await tsWait;

    const aliceReplayForm = new FormData();
    aliceReplayForm.set(
      'replay',
      new Blob([new Uint8Array(sdfz2)], { type: 'application/gzip' }),
      'second.sdfz',
    );
    const aliceReplayRes = await fetch(
      `${baseUrl}/api/rooms/${room.roomId}/replay`,
      {
        method: 'POST',
        headers: { cookie: alice.jar.header() },
        body: aliceReplayForm,
      },
    );
    expect(aliceReplayRes.status).toBe(200);
    const afterAliceReplace = (await aliceReplayRes.json()) as {
      state: RoomState;
    };
    expect(afterAliceReplace.state.replay?.mapName).toBe('Map Two v2');

    // Editor Alice CANNOT start_match, kick_member, or close_room even by direct WS message!
    for (const forbiddenMsg of [
      { type: 'start_match' },
      { type: 'kick_member', memberId: bob.memberId },
      { type: 'close_room' },
    ]) {
      const errWait = waitNextMessage(aliceWs.ws, (m) => m.type === 'error');
      aliceWs.ws.send(JSON.stringify(forbiddenMsg));
      const err = await errWait;
      expect(err.type === 'error' && err.code).toBe('FORBIDDEN');
    }

    // Revoke Alice's edit access -> takes effect IMMEDIATELY on already-open WS AND pre-upload replay!
    const revokeWait = waitNextMessage(
      aliceWs.ws,
      (m) =>
        m.type === 'room_state' &&
        m.state.members.some(
          (mb) => mb.memberId === alice.memberId && mb.isEditor === false,
        ),
    );
    hostWs.ws.send(
      JSON.stringify({
        type: 'revoke_edit_access',
        targetMemberId: alice.memberId,
      }),
    );
    await revokeWait;

    const revokedWsErr = waitNextMessage(aliceWs.ws, (m) => m.type === 'error');
    aliceWs.ws.send(JSON.stringify({ type: 'set_timestamp', targetFrame: 15 }));
    const revErr = await revokedWsErr;
    expect(revErr.type === 'error' && revErr.code).toBe('FORBIDDEN');

    // Pre-upload check rejects oversized upload from non-editor with 403 (NOT 413 from multer!)
    const oversizedForm = new FormData();
    oversizedForm.set(
      'replay',
      new Blob([Buffer.alloc(256 * 1024, 0x41)], {
        type: 'application/octet-stream',
      }),
      'huge.sdfz',
    );
    const aliceRevokedReplay = await fetch(
      `${baseUrl}/api/rooms/${room.roomId}/replay`,
      {
        method: 'POST',
        headers: { cookie: alice.jar.header() },
        body: oversizedForm,
      },
    );
    expect(aliceRevokedReplay.status).toBe(403);

    // Promote Alice by having original host leave deliberately (Alice has NO creation secret!)
    // Make Alice editor again so she deterministically wins promotion over Bob
    const regrantWait = waitNextMessage(
      aliceWs.ws,
      (m) =>
        m.type === 'room_state' &&
        m.state.members.some(
          (mb) => mb.memberId === alice.memberId && mb.isEditor,
        ),
    );
    hostWs.ws.send(
      JSON.stringify({
        type: 'grant_edit_access',
        targetMemberId: alice.memberId,
      }),
    );
    await regrantWait;

    const alicePromotedWait = waitNextMessage(
      aliceWs.ws,
      (m) =>
        m.type === 'room_state' &&
        m.state.members.some(
          (mb) => mb.memberId === alice.memberId && mb.isHost === true,
        ),
    );
    hostWs.ws.send(JSON.stringify({ type: 'leave_room' }));
    await alicePromotedWait;

    // Promoted host Alice (NO creation secret!) can replace replay AND start_match!
    const promotedReplayForm = new FormData();
    promotedReplayForm.set(
      'replay',
      new Blob([new Uint8Array(sdfz3)], { type: 'application/gzip' }),
      'third.sdfz',
    );
    const promotedReplayRes = await fetch(
      `${baseUrl}/api/rooms/${room.roomId}/replay`,
      {
        method: 'POST',
        headers: { cookie: alice.jar.header() },
        body: promotedReplayForm,
      },
    );
    expect(promotedReplayRes.status).toBe(200);
    expect(
      ((await promotedReplayRes.json()) as { state: RoomState }).state.replay
        ?.mapName,
    ).toBe('Map Three v3');

    const claimWait = waitNextMessage(
      aliceWs.ws,
      (m) =>
        m.type === 'room_state' &&
        m.state.slots.some((s) => s.claimedByMemberId === alice.memberId),
    );
    aliceWs.ws.send(JSON.stringify({ type: 'claim_slot', playerNum: 0 }));
    await claimWait;

    const aliceStartWait = waitNextMessage(
      aliceWs.ws,
      (m) => m.type === 'match_status' && m.status === 'WAITING_FOR_CLIENTS',
    );
    aliceWs.ws.send(JSON.stringify({ type: 'start_match' }));
    await aliceStartWait;
    expect(controlled.active.has(room.roomId)).toBe(true);
  });

  it('6. tracks multi-room browser sessions, preserves other rooms on leave & logout, and enforces 24h non-renewing expiry without killing active matches', async () => {
    let nowMs = 1_700_000_000_000;
    const controlled = createControlledMatchController();
    const { baseUrl, wsBaseUrl } = await startMultiLobbyApp({
      maxGameServers: 2,
      now: () => nowMs,
      roomAccessMaxAgeMs: 24 * 60 * 60 * 1000,
      matchController: controlled.controller,
    });

    // Create Room A & Room B
    const rA = (await (
      await fetch(`${baseUrl}/api/rooms/custom`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-host-secret': HOST_SECRET,
        },
        body: JSON.stringify({ title: 'Room A', hostName: 'HostA' }),
      })
    ).json()) as { roomId: string; hostToken: string };

    const rB = (await (
      await fetch(`${baseUrl}/api/rooms/custom`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-host-secret': HOST_SECRET,
        },
        body: JSON.stringify({ title: 'Room B', hostName: 'HostB' }),
      })
    ).json()) as { roomId: string; hostToken: string };

    // Player signs in as host (to unlock creation) AND joins both Room A and Room B with one CookieJar
    const playerJar = new CookieJar();
    const hostLogin = await fetch(`${baseUrl}/api/auth/host`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ hostSecret: HOST_SECRET }),
    });
    playerJar.absorb(hostLogin);

    const joinARes = await fetch(`${baseUrl}/api/rooms/${rA.roomId}/join`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        cookie: playerJar.header(),
      },
      body: JSON.stringify({ displayName: 'MultiPlayer' }),
    });
    expect(joinARes.status).toBe(200);
    playerJar.absorb(joinARes);
    const joinA = (await joinARes.json()) as { joinToken: string };

    const joinBRes = await fetch(`${baseUrl}/api/rooms/${rB.roomId}/join`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        cookie: playerJar.header(),
      },
      body: JSON.stringify({ displayName: 'MultiPlayer' }),
    });
    expect(joinBRes.status).toBe(200);
    playerJar.absorb(joinBRes);
    const joinB = (await joinBRes.json()) as { joinToken: string };

    // /api/auth/status lists BOTH memberships
    const status1 = (await (
      await fetch(`${baseUrl}/api/auth/status`, {
        headers: { cookie: playerJar.header() },
      })
    ).json()) as {
      authenticated: boolean;
      role: 'host' | 'none';
      downloadsUnlocked: boolean;
      roomMemberships: Record<string, BrowserRoomMembershipSummary>;
    };
    expect(status1.authenticated).toBe(true);
    expect(status1.role).toBe('host');
    expect(Object.keys(status1.roomMemberships).sort()).toEqual(
      [rA.roomId, rB.roomId].sort(),
    );

    // POST /api/auth/logout clears ONLY within_reason_host, preserving BOTH room memberships!
    const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { cookie: playerJar.header() },
    });
    expect(logoutRes.status).toBe(200);
    playerJar.absorb(logoutRes);
    expect(playerJar.get('within_reason_host')).toBeUndefined();
    expect(playerJar.get('within_reason_browser')).toBeTruthy();

    const statusAfterLogout = (await (
      await fetch(`${baseUrl}/api/auth/status`, {
        headers: { cookie: playerJar.header() },
      })
    ).json()) as {
      authenticated: boolean;
      role: 'host' | 'none';
      downloadsUnlocked: boolean;
      roomMemberships: Record<string, BrowserRoomMembershipSummary>;
    };
    expect(statusAfterLogout.role).toBe('none');
    expect(statusAfterLogout.downloadsUnlocked).toBe(true);
    expect(Object.keys(statusAfterLogout.roomMemberships).sort()).toEqual(
      [rA.roomId, rB.roomId].sort(),
    );

    // Leave Room A -> removes Room A membership while preserving Room B!
    const leaveARes = await fetch(`${baseUrl}/api/rooms/${rA.roomId}/leave`, {
      method: 'POST',
      headers: { cookie: playerJar.header() },
    });
    expect(leaveARes.status).toBe(200);

    expect(
      (
        await fetch(`${baseUrl}/api/rooms/${rA.roomId}`, {
          headers: { cookie: playerJar.header() },
        })
      ).status,
    ).toBe(401);
    expect(
      (
        await fetch(`${baseUrl}/api/rooms/${rB.roomId}`, {
          headers: { cookie: playerJar.header() },
        })
      ).status,
    ).toBe(200);

    // Start match in Room B so we can verify 24h expiry does NOT kill the active match
    const hostBWs = await connectWs(
      `${wsBaseUrl}/ws?room=${rB.roomId}&token=${rB.hostToken}`,
    );
    cleanups.push(async () => hostBWs.ws.close());
    await hostBWs.waitForMessage((m) => m.type === 'room_state');
    const startBWait = waitNextMessage(
      hostBWs.ws,
      (m) => m.type === 'match_status' && m.status === 'WAITING_FOR_CLIENTS',
    );
    hostBWs.ws.send(JSON.stringify({ type: 'start_match' }));
    await startBWait;

    // At 23h59m: REST, /launch, and WS still work (without extending deadline!)
    nowMs += 23 * 60 * 60 * 1000 + 59 * 60 * 1000;
    expect(
      (
        await fetch(`${baseUrl}/api/rooms/${rB.roomId}`, {
          headers: { cookie: playerJar.header() },
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await fetch(`${baseUrl}/api/rooms/${rB.roomId}/launch`, {
          headers: { cookie: playerJar.header() },
        })
      ).status,
    ).toBe(200);

    // At 24h00m01s: REST, /launch (cookie & token), and WS upgrade ALL reject with 401
    nowMs += 61 * 1000;
    expect(
      (
        await fetch(`${baseUrl}/api/rooms/${rB.roomId}`, {
          headers: { cookie: playerJar.header() },
        })
      ).status,
    ).toBe(401);
    expect(
      (
        await fetch(
          `${baseUrl}/api/rooms/${rB.roomId}/launch?token=${joinB.joinToken}`,
        )
      ).status,
    ).toBe(401);
    expect(
      (
        await fetch(`${baseUrl}/api/rooms/${rB.roomId}/launch`, {
          headers: { cookie: playerJar.header() },
        })
      ).status,
    ).toBe(401);
    expect(
      await probeWsStatus(
        `${wsBaseUrl}/ws?room=${rB.roomId}&token=${joinB.joinToken}`,
      ),
    ).toBe(401);
    expect(
      await probeWsStatus(`${wsBaseUrl}/ws?room=${rB.roomId}`, {
        cookie: playerJar.header(),
      }),
    ).toBe(401);
    // Avoid unused variable warning on joinA
    expect(joinA.joinToken).toBeTruthy();

    // Active match in Room B was NOT killed by membership expiry!
    expect(controlled.active.has(rB.roomId)).toBe(true);
  });

  it('7. exposes admin live rooms API and stops/closes only the targeted room under admin auth', async () => {
    const controlled = createControlledMatchController();
    const { baseUrl, wsBaseUrl } = await startMultiLobbyApp({
      maxGameServers: 2,
      hostPort: 8452,
      matchController: controlled.controller,
    });

    // Requires admin auth
    expect((await fetch(`${baseUrl}/api/admin/rooms`)).status).toBe(401);

    // Create Room 1 (custom, running match) and Room 2 (replay-resume, idle)
    const r1 = (await (
      await fetch(`${baseUrl}/api/rooms/custom`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-host-secret': HOST_SECRET,
        },
        body: JSON.stringify({ title: 'Live Match Room', hostName: 'Host1' }),
      })
    ).json()) as { roomId: string; hostToken: string };

    const sdfz = buildMinimalSdfz('Replay Buffer Map');
    const r2Form = new FormData();
    r2Form.set(
      'replay',
      new Blob([new Uint8Array(sdfz)], { type: 'application/gzip' }),
      'buf.sdfz',
    );
    r2Form.set('title', 'Replay Room');
    r2Form.set('hostName', 'Host2');
    const r2 = (await (
      await fetch(`${baseUrl}/api/rooms`, {
        method: 'POST',
        headers: { 'x-host-secret': HOST_SECRET },
        body: r2Form,
      })
    ).json()) as { roomId: string; hostToken: string };

    const ws1 = await connectWs(
      `${wsBaseUrl}/ws?room=${r1.roomId}&token=${r1.hostToken}`,
    );
    const ws2 = await connectWs(
      `${wsBaseUrl}/ws?room=${r2.roomId}&token=${r2.hostToken}`,
    );
    cleanups.push(async () => {
      ws1.ws.close();
      ws2.ws.close();
    });
    await ws1.waitForMessage((m) => m.type === 'room_state');
    await ws2.waitForMessage((m) => m.type === 'room_state');

    const start1 = waitNextMessage(
      ws1.ws,
      (m) => m.type === 'match_status' && m.status === 'WAITING_FOR_CLIENTS',
    );
    ws1.ws.send(JSON.stringify({ type: 'start_match' }));
    await start1;

    // GET /api/admin/rooms returns capacity, system stats, replayBufferBytes, and live rooms
    const adminRes = await fetch(`${baseUrl}/api/admin/rooms`, {
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(adminRes.status).toBe(200);
    const adminData = (await adminRes.json()) as AdminLiveRoomsResponse;
    expect(adminData.capacity).toEqual({
      total: 2,
      inUse: 1,
      available: 1,
      basePort: 8452,
      maxPort: 8453,
    });
    expect(adminData.system.cpuCount).toBeGreaterThanOrEqual(1);
    expect(adminData.system.totalMemBytes).toBeGreaterThan(0);
    expect(adminData.system.processRssBytes).toBeGreaterThan(0);
    expect(adminData.system.replayBufferBytes).toBe(sdfz.byteLength);
    expect(adminData.rooms).toHaveLength(2);

    const liveRoom1 = adminData.rooms.find((r) => r.roomId === r1.roomId)!;
    expect(liveRoom1.assignedPort).toBe(8452);
    expect(liveRoom1.processCount).toBeGreaterThanOrEqual(1);
    expect(liveRoom1.matchStartedAt).not.toBeNull();
    expect(liveRoom1.durationSeconds).not.toBeNull();

    // POST /api/admin/rooms/:id/stop requires admin auth
    expect(
      (
        await fetch(`${baseUrl}/api/admin/rooms/${r1.roomId}/stop`, {
          method: 'POST',
        })
      ).status,
    ).toBe(401);

    // Stop ONLY room 1 via admin endpoint
    const stop1Wait = waitNextMessage(
      ws1.ws,
      (m) => m.type === 'match_status' && m.status === 'STOPPED',
    );
    const adminStopRes = await fetch(
      `${baseUrl}/api/admin/rooms/${r1.roomId}/stop`,
      {
        method: 'POST',
        headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      },
    );
    expect(adminStopRes.status).toBe(200);
    await stop1Wait;
    expect(controlled.active.has(r1.roomId)).toBe(false);

    // DELETE /api/admin/rooms/:id closes ONLY room 2, leaving room 1 intact
    const ws2Closed = ws2.waitForClose();
    const adminDelRes = await fetch(`${baseUrl}/api/admin/rooms/${r2.roomId}`, {
      method: 'DELETE',
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(adminDelRes.status).toBe(200);
    const ws2CloseInfo = await ws2Closed;
    expect(ws2CloseInfo.code).toBe(1000);

    // Room 1 still exists and its socket is still open; Room 2 is gone
    expect(ws1.ws.readyState).toBe(WebSocket.OPEN);
    expect(
      (
        await fetch(`${baseUrl}/api/rooms/${r1.roomId}?token=${r1.hostToken}`)
      ).status,
    ).toBe(200);
    expect(
      (
        await fetch(`${baseUrl}/api/rooms/${r2.roomId}?token=${r2.hostToken}`)
      ).status,
    ).toBe(401);
  });

  it('8. app.close() stops all running matches across multiple rooms and releases all reservations', async () => {
    const controlled = createControlledMatchController();
    const { app, baseUrl, wsBaseUrl } = await startMultiLobbyApp({
      maxGameServers: 2,
      hostPort: 8452,
      matchController: controlled.controller,
    });

    const createAndStart = async (title: string) => {
      const created = (await (
        await fetch(`${baseUrl}/api/rooms/custom`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-host-secret': HOST_SECRET,
          },
          body: JSON.stringify({ title }),
        })
      ).json()) as { roomId: string; hostToken: string };
      const ws = await connectWs(
        `${wsBaseUrl}/ws?room=${created.roomId}&token=${created.hostToken}`,
      );
      await ws.waitForMessage((m) => m.type === 'room_state');
      const startWait = waitNextMessage(
        ws.ws,
        (m) => m.type === 'match_status' && m.status === 'WAITING_FOR_CLIENTS',
      );
      ws.ws.send(JSON.stringify({ type: 'start_match' }));
      await startWait;
      return { created, ws };
    };

    const a = await createAndStart('Close Test A');
    const b = await createAndStart('Close Test B');

    expect(controlled.active.size).toBe(2);
    expect(
      ((await (await fetch(`${baseUrl}/api/capacity`)).json()) as ServerCapacityInfo)
        .inUse,
    ).toBe(2);

    await app.close();

    expect(controlled.getStopAllCalled()).toBeGreaterThanOrEqual(1);
    expect(controlled.active.size).toBe(0);
    expect(controlled.stoppedRoomIds).toContain(a.created.roomId);
    expect(controlled.stoppedRoomIds).toContain(b.created.roomId);
    expect(app.serverPool.getCapacity().inUse).toBe(0);
    expect(app.serverPool.listReservations()).toHaveLength(0);
  });

  it('9. allows custom-room editors to edit map & modOptions, revokes kicked members from BrowserSessionStore, and cleans up sockets/sessions on close_room', async () => {
    const controlled = createControlledMatchController();
    const { baseUrl, wsBaseUrl } = await startMultiLobbyApp({
      maxGameServers: 2,
      matchController: controlled.controller,
    });

    const hostRes = await fetch(`${baseUrl}/api/rooms/custom`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': HOST_SECRET,
      },
      body: JSON.stringify({
        title: 'Custom Editor Room',
        hostName: 'CustomHost',
        mapName: 'Supreme Isthmus v2.1',
      }),
    });
    expect(hostRes.status).toBe(201);
    const created = (await hostRes.json()) as {
      roomId: string;
      hostToken: string;
    };

    const joinRes = await fetch(`${baseUrl}/api/rooms/${created.roomId}/join`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ displayName: 'EditorBuddy' }),
    });
    expect(joinRes.status).toBe(200);
    const buddyJar = new CookieJar();
    buddyJar.absorb(joinRes);
    const buddy = (await joinRes.json()) as {
      memberId: string;
      joinToken: string;
    };

    const hostWs = await connectWs(
      `${wsBaseUrl}/ws?room=${created.roomId}&token=${created.hostToken}`,
    );
    const buddyWs = await connectWs(`${wsBaseUrl}/ws?room=${created.roomId}`, {
      cookie: buddyJar.header(),
    });
    cleanups.push(async () => {
      hostWs.ws.close();
      buddyWs.ws.close();
    });
    await hostWs.waitForMessage((m) => m.type === 'room_state');
    await buddyWs.waitForMessage((m) => m.type === 'room_state');

    // Grant edit access to buddy
    const grantWait = waitNextMessage(
      buddyWs.ws,
      (m) =>
        m.type === 'room_state' &&
        m.state.members.some(
          (mb) => mb.memberId === buddy.memberId && mb.isEditor,
        ),
    );
    hostWs.ws.send(
      JSON.stringify({
        type: 'grant_edit_access',
        targetMemberId: buddy.memberId,
      }),
    );
    await grantWait;

    // Editor can update custom config (mapName) and set_mod_options
    const mapWait = waitNextMessage(
      hostWs.ws,
      (m) =>
        m.type === 'room_state' &&
        m.state.customLobby?.mapName === 'Red Comet Remake 1.8',
    );
    buddyWs.ws.send(
      JSON.stringify({
        type: 'update_custom_config',
        mapName: 'Red Comet Remake 1.8',
      }),
    );
    await mapWait;

    const modOptWait = waitNextMessage(
      hostWs.ws,
      (m) =>
        m.type === 'room_state' &&
        m.state.customLobby?.modOptions.startmetal === '2000',
    );
    buddyWs.ws.send(
      JSON.stringify({
        type: 'set_mod_options',
        updates: { startmetal: '2000' },
      }),
    );
    await modOptWait;

    // Kick buddy -> closes WS with 4003 AND revokes membership in BrowserSessionStore!
    const kickedCloseWait = buddyWs.waitForClose();
    hostWs.ws.send(
      JSON.stringify({ type: 'kick_member', memberId: buddy.memberId }),
    );
    const closeInfo = await kickedCloseWait;
    expect(closeInfo.code).toBe(4003);

    expect(
      (
        await fetch(`${baseUrl}/api/rooms/${created.roomId}`, {
          headers: { cookie: buddyJar.header() },
        })
      ).status,
    ).toBe(401);

    // Host closes room over WS -> socket closes with 1000 and room is deleted
    const hostCloseWait = hostWs.waitForClose();
    hostWs.ws.send(JSON.stringify({ type: 'close_room' }));
    const hostCloseInfo = await hostCloseWait;
    expect(hostCloseInfo.code).toBe(1000);
    expect(hostCloseInfo.reason).toBe('Lobby closed by host');
  });

  it('10. prevents stale stopRoomMatchSafely from overwriting a concurrent rematch matchStatus', async () => {
    let releaseStopFinish!: () => void;
    let stopPausedResolve!: () => void;
    const stopPaused = new Promise<void>((res) => {
      stopPausedResolve = res;
    });
    const activeCtxs = new Map<string, MatchControllerContext>();
    let startCount = 0;
    let stopCount = 0;

    const controller: MatchController = {
      async startMatch(ctx) {
        startCount += 1;
        activeCtxs.set(ctx.roomId, ctx);
      },
      async stopMatch(roomId) {
        const ctx = activeCtxs.get(roomId);
        if (!ctx) return;
        activeCtxs.delete(roomId);
        stopCount += 1;
        ctx.emitStatus('STOPPED', `Attempt ${stopCount} stopped`);
        ctx.onCleanupComplete?.(ctx.attemptId);
        if (stopCount === 1) {
          // Pause after releasing attempt #1's port but before stopMatch resolves,
          // allowing a rematch (attempt #2) to start concurrently.
          stopPausedResolve();
          await new Promise<void>((res) => {
            releaseStopFinish = res;
          });
        }
      },
    };

    const { app, baseUrl, wsBaseUrl } = await startMultiLobbyApp({
      maxGameServers: 1,
      hostPort: 8452,
      matchController: controller,
    });

    const created = (await (
      await fetch(`${baseUrl}/api/rooms/custom`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-host-secret': HOST_SECRET,
        },
        body: JSON.stringify({ title: 'Rematch Race Room', hostName: 'Host' }),
      })
    ).json()) as { roomId: string; hostToken: string };

    const hostWs = await connectWs(
      `${wsBaseUrl}/ws?room=${created.roomId}&token=${created.hostToken}`,
    );
    cleanups.push(async () => hostWs.ws.close());
    await hostWs.waitForMessage((m) => m.type === 'room_state');

    // Start attempt #1
    const start1Wait = waitNextMessage(
      hostWs.ws,
      (m) => m.type === 'match_status' && m.status === 'WAITING_FOR_CLIENTS',
    );
    hostWs.ws.send(JSON.stringify({ type: 'start_match' }));
    await start1Wait;
    expect(startCount).toBe(1);

    // Trigger stop_match; wait until onCleanupComplete has freed port 8452 while stopMatch is still awaiting
    const stop1StatusWait = waitNextMessage(
      hostWs.ws,
      (m) => m.type === 'match_status' && m.status === 'STOPPED',
    );
    hostWs.ws.send(JSON.stringify({ type: 'stop_match' }));
    await Promise.all([stop1StatusWait, stopPaused]);

    // Immediately start rematch (attempt #2) BEFORE stopRoomMatchSafely resumes
    const start2Wait = waitNextMessage(
      hostWs.ws,
      (m) => m.type === 'match_status' && m.status === 'WAITING_FOR_CLIENTS',
    );
    hostWs.ws.send(JSON.stringify({ type: 'start_match' }));
    await start2Wait;
    expect(startCount).toBe(2);
    const msgsAfterRematchIdx = hostWs.messages.length;

    // Now let attempt #1's stopMatch resolve so stopRoomMatchSafely resumes
    releaseStopFinish();
    await new Promise((r) => setTimeout(r, 40));

    // Attempt #2 must remain WAITING_FOR_CLIENTS with port 8452 reserved and NO bogus STOPPED broadcast
    const state = app.roomManager.getRoomState(created.roomId);
    expect(state.matchStatus).toBe('WAITING_FOR_CLIENTS');
    expect(state.activeHostPort).toBe(8452);
    expect(app.serverPool.getCapacity().inUse).toBe(1);
    const trailingStopped = hostWs.messages
      .slice(msgsAfterRematchIdx)
      .filter((m) => m.type === 'match_status' && m.status === 'STOPPED');
    expect(trailingStopped).toHaveLength(0);
  });

  it('11. rejects concurrent start_match and join while closeRoomAndCleanup is awaiting stopMatch without leaking ports', async () => {
    let releaseCloseStop!: () => void;
    let stopEnteredResolve!: () => void;
    const stopEntered = new Promise<void>((res) => {
      stopEnteredResolve = res;
    });
    const activeCtxs = new Map<string, MatchControllerContext>();
    let startCalls = 0;

    const controller: MatchController = {
      async startMatch(ctx) {
        startCalls += 1;
        activeCtxs.set(ctx.roomId, ctx);
      },
      async stopMatch(roomId) {
        const ctx = activeCtxs.get(roomId);
        if (ctx) {
          activeCtxs.delete(roomId);
          ctx.emitStatus('STOPPED', 'Stopping for close');
          ctx.onCleanupComplete?.(ctx.attemptId);
        }
        stopEnteredResolve();
        await new Promise<void>((res) => {
          releaseCloseStop = res;
        });
      },
    };

    const { app, baseUrl, wsBaseUrl } = await startMultiLobbyApp({
      maxGameServers: 1,
      hostPort: 8452,
      matchController: controller,
    });

    const created = (await (
      await fetch(`${baseUrl}/api/rooms/custom`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-host-secret': HOST_SECRET,
        },
        body: JSON.stringify({ title: 'Close Race Room', hostName: 'Host' }),
      })
    ).json()) as { roomId: string; hostToken: string };

    const hostWs = await connectWs(
      `${wsBaseUrl}/ws?room=${created.roomId}&token=${created.hostToken}`,
    );
    cleanups.push(async () => hostWs.ws.close());
    await hostWs.waitForMessage((m) => m.type === 'room_state');

    const startWait = waitNextMessage(
      hostWs.ws,
      (m) => m.type === 'match_status' && m.status === 'WAITING_FOR_CLIENTS',
    );
    hostWs.ws.send(JSON.stringify({ type: 'start_match' }));
    await startWait;
    expect(startCalls).toBe(1);

    // Initiate DELETE /api/rooms/:id and wait until closeRoomAndCleanup is inside stopMatch
    const deletePromise = fetch(`${baseUrl}/api/rooms/${created.roomId}`, {
      method: 'DELETE',
      headers: { authorization: `Bearer ${created.hostToken}` },
    });
    await stopEntered;

    // Concurrent start_match over open WS MUST be rejected with ROOM_CLOSING (no port reserved, no startMatch call!)
    const startErrWait = waitNextMessage(hostWs.ws, (m) => m.type === 'error');
    hostWs.ws.send(JSON.stringify({ type: 'start_match' }));
    const startErr = await startErrWait;
    expect(startErr.type === 'error' && startErr.code).toBe('ROOM_CLOSING');
    expect(startCalls).toBe(1);

    // Concurrent join REST call MUST be rejected with 409 ROOM_CLOSING
    const joinDuringClose = await fetch(
      `${baseUrl}/api/rooms/${created.roomId}/join`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ displayName: 'LateJoiner' }),
      },
    );
    expect(joinDuringClose.status).toBe(409);

    // Let stopMatch finish -> DELETE completes cleanly with 0 leaked ports and room removed
    const wsClosedWait = hostWs.waitForClose();
    releaseCloseStop();
    const deleteRes = await deletePromise;
    expect(deleteRes.status).toBe(200);
    await wsClosedWait;

    expect(app.roomManager.hasRoom(created.roomId)).toBe(false);
    expect(app.serverPool.getCapacity().inUse).toBe(0);
    expect(app.serverPool.listReservations()).toHaveLength(0);
  });

  it('12. holds port reservation on MatchCancelledError until child process cleanup completes (custom & resume modes)', async () => {
    for (const mode of ['custom', 'resume'] as const) {
      let rejectStart!: (err: Error) => void;
      let finishProcessExit!: () => void;
      let startEnteredResolve!: () => void;
      const startEntered = new Promise<void>((res) => {
        startEnteredResolve = res;
      });
      const activeCtxs = new Map<string, MatchControllerContext>();
      let stopCount = 0;

      const controller: MatchController = {
        async startMatch(ctx) {
          activeCtxs.set(ctx.roomId, ctx);
          if (activeCtxs.size === 1) {
            startEnteredResolve();
            await new Promise<void>((_res, rej) => {
              rejectStart = rej;
            });
          }
        },
        async stopMatch(roomId) {
          const ctx = activeCtxs.get(roomId);
          if (!ctx) return;
          stopCount += 1;
          if (stopCount === 1) {
            // Simulate MatchRunner.performStop(): reject start() with MatchCancelledError FIRST,
            // then wait for child processes to finish exiting before calling onCleanupComplete!
            rejectStart(new MatchCancelledError('Match stopped during startup'));
            await new Promise<void>((res) => {
              finishProcessExit = res;
            });
          }
          activeCtxs.delete(roomId);
          ctx.emitStatus('STOPPED', 'Match stopped');
          ctx.onCleanupComplete?.(ctx.attemptId);
        },
      };

      const { app, baseUrl, wsBaseUrl } = await startMultiLobbyApp({
        maxGameServers: 1,
        hostPort: 8452,
        matchController: controller,
      });

      let r1: { roomId: string; hostToken: string };
      if (mode === 'custom') {
        r1 = (await (
          await fetch(`${baseUrl}/api/rooms/custom`, {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              'x-host-secret': HOST_SECRET,
            },
            body: JSON.stringify({ title: 'Cancel Custom Room', hostName: 'H1' }),
          })
        ).json()) as { roomId: string; hostToken: string };
      } else {
        const form = new FormData();
        form.set(
          'replay',
          new Blob([new Uint8Array(buildMinimalSdfz('Cancel Map'))], {
            type: 'application/gzip',
          }),
          'cancel.sdfz',
        );
        form.set('hostName', 'H1');
        r1 = (await (
          await fetch(`${baseUrl}/api/rooms`, {
            method: 'POST',
            headers: { 'x-host-secret': HOST_SECRET },
            body: form,
          })
        ).json()) as { roomId: string; hostToken: string };
      }

      const r2 = (await (
        await fetch(`${baseUrl}/api/rooms/custom`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-host-secret': HOST_SECRET,
          },
          body: JSON.stringify({ title: 'Waiting Room 2', hostName: 'H2' }),
        })
      ).json()) as { roomId: string; hostToken: string };

      const ws1 = await connectWs(
        `${wsBaseUrl}/ws?room=${r1.roomId}&token=${r1.hostToken}`,
      );
      const ws2 = await connectWs(
        `${wsBaseUrl}/ws?room=${r2.roomId}&token=${r2.hostToken}`,
      );
      cleanups.push(async () => {
        ws1.ws.close();
        ws2.ws.close();
      });
      await ws1.waitForMessage((m) => m.type === 'room_state');
      await ws2.waitForMessage((m) => m.type === 'room_state');

      if (mode === 'resume') {
        const claimWait = waitNextMessage(
          ws1.ws,
          (m) =>
            m.type === 'room_state' &&
            m.state.slots.some(
              (s) => s.playerNum === 0 && s.claimedByMemberId !== null,
            ),
        );
        ws1.ws.send(JSON.stringify({ type: 'claim_slot', playerNum: 0 }));
        await claimWait;
      }

      // Start Room 1 (hangs in startMatch startup)
      ws1.ws.send(JSON.stringify({ type: 'start_match' }));
      await startEntered;

      // Send stop_match -> rejects startMatch with MatchCancelledError while processes are STILL exiting
      ws1.ws.send(JSON.stringify({ type: 'stop_match' }));
      await new Promise((r) => setTimeout(r, 40));

      // Port MUST still be reserved until process exit / onCleanupComplete runs!
      expect(app.serverPool.getCapacity().inUse).toBe(1);
      const poolFullErr = waitNextMessage(ws2.ws, (m) => m.type === 'error');
      ws2.ws.send(JSON.stringify({ type: 'start_match' }));
      const fullMsg = await poolFullErr;
      expect(fullMsg.type === 'error' && fullMsg.code).toBe('SERVER_POOL_FULL');

      // Now finish child process exit -> onCleanupComplete releases port -> Room 2 can start!
      const stop1Done = waitNextMessage(
        ws1.ws,
        (m) => m.type === 'match_status' && m.status === 'STOPPED',
      );
      finishProcessExit();
      await stop1Done;

      expect(app.serverPool.getCapacity().inUse).toBe(0);
      const r2Start = waitNextMessage(
        ws2.ws,
        (m) => m.type === 'match_status' && m.status === 'WAITING_FOR_CLIENTS',
      );
      ws2.ws.send(JSON.stringify({ type: 'start_match' }));
      await r2Start;
      expect(app.serverPool.getCapacity().inUse).toBe(1);
    }
  });
});
