import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';

import type {
  InfrastructureStatus,
  AdminAnalyticsSummary,
  AdminMatchDetailResponse,
  AdminMatchesListResponse,
  MatchArchiveMeta,
  MatchArchiveStorageStats,
  MatchBugReport,
  MatchInterviewSubmission,
  MatchTelemetrySnapshot,
  RoomState,
  ServerWsMessage,
} from '@within-reason/shared';

import { createServerApp, type ServerApp } from '../src/index.js';
import type { MatchArchiveService } from '../src/archive/matchArchiveService.js';

function extractSetCookies(res: Response): string[] {
  const getSetCookie = (
    res.headers as Headers & { getSetCookie?: () => string[] }
  ).getSetCookie;
  if (getSetCookie) {
    return getSetCookie.call(res.headers);
  }
  const single = res.headers.get('set-cookie');
  return single ? [single] : [];
}

function extractCookieHeader(res: Response): string {
  return extractSetCookies(res)
    .map((c) => c.split(';')[0])
    .join('; ');
}

function parseZipEntries(zipBuf: Buffer): Map<string, Buffer> {
  expect(zipBuf.readUInt32LE(0)).toBe(0x04034b50);

  let eocdOffset = -1;
  for (let i = zipBuf.length - 22; i >= 0; i--) {
    if (zipBuf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  expect(eocdOffset).toBeGreaterThan(0);

  const totalEntries = zipBuf.readUInt16LE(eocdOffset + 10);
  const centralDirOffset = zipBuf.readUInt32LE(eocdOffset + 16);

  const files = new Map<string, Buffer>();
  let ptr = centralDirOffset;
  for (let i = 0; i < totalEntries; i++) {
    expect(zipBuf.readUInt32LE(ptr)).toBe(0x02014b50);
    const method = zipBuf.readUInt16LE(ptr + 10);
    const compressedSize = zipBuf.readUInt32LE(ptr + 20);
    const nameLen = zipBuf.readUInt16LE(ptr + 28);
    const extraLen = zipBuf.readUInt16LE(ptr + 30);
    const commentLen = zipBuf.readUInt16LE(ptr + 32);
    const localHeaderOffset = zipBuf.readUInt32LE(ptr + 42);
    const name = zipBuf
      .subarray(ptr + 46, ptr + 46 + nameLen)
      .toString('utf8');

    expect(zipBuf.readUInt32LE(localHeaderOffset)).toBe(0x04034b50);
    const localNameLen = zipBuf.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = zipBuf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const rawPayload = zipBuf.subarray(dataStart, dataStart + compressedSize);
    const content =
      method === 8
        ? zlib.inflateRawSync(rawPayload)
        : method === 0
          ? Buffer.from(rawPayload)
          : (() => {
              throw new Error(`Unexpected ZIP compression method: ${method}`);
            })();
    files.set(name, content);
    ptr += 46 + nameLen + extraLen + commentLen;
  }
  return files;
}

async function seedArchivedMatch(
  archive: MatchArchiveService,
  workDir: string,
  opts: {
    matchId: string;
    roomId: string;
    gameMode: 'standard' | 'moba' | 'td';
    mapName: string;
    startedAt: string;
    endedAt?: string;
    durationSec?: number;
    outcomeStatus?: 'completed' | 'stopped' | 'error';
    outcomeResult?: 'victory' | 'defeat' | 'draw' | 'unknown';
    reports?: MatchBugReport[];
    errors?: string[];
    telemetry?: MatchTelemetrySnapshot;
    demoBytes?: Buffer;
    infologText?: string;
    rawScript?: string;
    pinned?: boolean;
  },
): Promise<MatchArchiveMeta> {
  await archive.startMatchSession({
    matchId: opts.matchId,
    roomId: opts.roomId,
    startedAt: opts.startedAt,
    roomMode: 'custom',
    gameMode: opts.gameMode,
    mapName: opts.mapName,
    engineVersion: '2026.09.03',
    gameType: 'Beyond All Reason test-1',
    players: [
      { name: 'Alice', teamId: 0, allyTeamId: 0, isSpectator: false },
      { name: 'Bob', teamId: 1, allyTeamId: 0, isSpectator: false },
    ],
    modOptions: { td_difficulty: 'normal' },
    rawScript:
      opts.rawScript ??
      '[GAME]\n{\n  Mapname=Test;\n  Password=super-secret-pw;\n  MyPasswd=other-pw;\n}\n',
  });

  if (opts.reports) {
    for (const r of opts.reports) {
      await archive.appendReport(opts.matchId, r);
    }
  }

  if (opts.errors && opts.errors.length > 0) {
    await archive.appendReport(opts.matchId, {
      reportId: `err-${opts.matchId}`,
      reportSeq: 99,
      source: 'ui',
      category: 'crash',
      note: opts.errors[0]!,
      playerNum: 0,
      playerName: 'Alice',
      receivedAt: opts.startedAt,
      context: {
        recentErrors: opts.errors,
      },
    });
  }

  if (opts.telemetry) {
    await archive.saveTelemetry(opts.matchId, opts.telemetry);
  }

  let demoPath: string | null = null;
  if (opts.demoBytes) {
    demoPath = path.join(workDir, `${opts.matchId}.sdfz`);
    await fs.promises.writeFile(demoPath, opts.demoBytes);
  }

  let infologPath: string | null = null;
  if (opts.infologText !== undefined) {
    infologPath = path.join(workDir, `${opts.matchId}-infolog.txt`);
    await fs.promises.writeFile(infologPath, opts.infologText, 'utf8');
  }

  let meta = await archive.finalizeMatch(opts.matchId, {
    endedAt: opts.endedAt,
    durationSec: opts.durationSec ?? 600,
    outcome: {
      status: opts.outcomeStatus ?? 'completed',
      result: opts.outcomeResult ?? 'victory',
    },
    demoPath,
    infologPath,
  });

  if (opts.pinned) {
    const patched = await archive.patchMatch(opts.matchId, { pinned: true });
    if (patched) meta = patched;
  }

  return meta;
}

async function connectRoomWs(wsUrl: string): Promise<{
  ws: WebSocket;
  messages: ServerWsMessage[];
}> {
  const messages: ServerWsMessage[] = [];
  const ws = new WebSocket(wsUrl);
  await new Promise<void>((resolve, reject) => {
    ws.on('open', () => resolve());
    ws.on('error', reject);
  });
  ws.on('message', (data) => {
    try {
      messages.push(JSON.parse(data.toString()) as ServerWsMessage);
    } catch {
      // ignore non-json
    }
  });
  return { ws, messages };
}

describe('Admin API & Player Interview Endpoints', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop()!;
      await fn();
    }
  });

  async function startTestServer(opts?: {
    maxGameServers?: number;
    now?: () => number;
    adminToken?: string;
    authLockoutThreshold?: number;
  }): Promise<{
    serverApp: ServerApp;
    baseUrl: string;
    wsBaseUrl: string;
    workDir: string;
    archiveDir: string;
  }> {
    const tmpRoot = await fs.promises.mkdtemp(
      path.join(os.tmpdir(), 'wr-admin-api-test-'),
    );
    const archiveDir = path.join(tmpRoot, 'archive');
    const assetCacheDir = path.join(tmpRoot, 'cache');
    const workDir = path.join(tmpRoot, 'work');
    await fs.promises.mkdir(workDir, { recursive: true });

    const threshold = opts?.authLockoutThreshold ?? 3;
    const serverApp = createServerApp({
      now: opts?.now,
      maxGameServers: opts?.maxGameServers,
      hostSecret: 'test-host-secret-123',
      adminToken: opts?.adminToken,
      archiveDir,
      assetCacheDir,
      authRateLimiterOptions: {
        failDelayMs: 0,
        windowMs: 60_000,
        globalLockoutSteps: [{ threshold, durationMs: 30_000 }],
        perIpLockoutSteps: [{ threshold, durationMs: 30_000 }],
      },
      matchController: {
        startMatch: async () => {},
        stopMatch: async () => {},
      },
    });

    await new Promise<void>((resolve) => {
      serverApp.server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = serverApp.server.address() as { port: number };

    cleanups.push(async () => {
      await serverApp.close();
      await fs.promises.rm(tmpRoot, { recursive: true, force: true });
    });

    return {
      serverApp,
      baseUrl: `http://127.0.0.1:${addr.port}`,
      wsBaseUrl: `ws://127.0.0.1:${addr.port}`,
      workDir,
      archiveDir,
    };
  }

  it('guards infrastructure writes and drains all occupied slots before admitting more', async () => {
    const { baseUrl, serverApp } = await startTestServer({ adminToken: 'test-admin', maxGameServers: 3 });
    const url = baseUrl + '/api/admin/infrastructure';
    const headers = { Authorization: 'Bearer test-admin', 'Content-Type': 'application/json' };
    const settings = { maxGameServers: 2, lobbyIdleTimeoutMinutes: 5, hostDisconnectGraceSeconds: 30 };
    const write = (patch = {}, revision = 0) => fetch(url, {
      method: 'PUT', headers, body: JSON.stringify({ revision, settings: { ...settings, ...patch } }),
    });
    expect((await fetch(url)).status).toBe(401);
    expect((await fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ revision: 0, settings }) })).status).toBe(401);
    for (const patch of [{ maxGameServers: 4 }, { maxGameServers: 0 }, { maxGameServers: 1.5 },
      { lobbyIdleTimeoutMinutes: 0 }, { hostDisconnectGraceSeconds: 3601 }, { extra: 1 }]) {
      expect((await write(patch)).status).toBe(400);
    }
    const pool = serverApp.serverPool;
    const low = pool.reserve('low')!;
    const mid = pool.reserve('mid')!;
    const high = pool.reserve('high')!;
    const result = await (await write()).json() as InfrastructureStatus;
    expect(result).toMatchObject({ revision: 1, settings, capacity: { inUse: 3, available: 0 } });
    expect(result.history).toHaveLength(1);
    expect(JSON.stringify(result)).not.toContain('test-admin');
    expect((await write()).status).toBe(409);
    low.release();
    expect(pool.reserve('waiting')).toBeNull();
    mid.release();
    expect(pool.reserve('waiting')?.port).toBe(low.port);
    expect(pool.getReservation('high')?.attemptId).toBe(high.attemptId);
    expect((await write({ maxGameServers: 3 }, 1)).status).toBe(200);
    expect(pool.reserve('next')?.port).toBe(mid.port);
    expect((await (await fetch(url, { headers })).json() as InfrastructureStatus).history).toHaveLength(2);
  });

  it('requires an idle interval, serializes admission and expires a lost update lease', async () => {
    let time = Date.now();
    const { baseUrl, wsBaseUrl } = await startTestServer({ adminToken: 'test-maintenance', now: () => time });
    const lock = () => fetch(baseUrl + '/api/admin/maintenance', {
      method: 'POST',
      headers: { Authorization: 'Bearer test-maintenance', 'Content-Type': 'application/json' },
      body: JSON.stringify({ idleSeconds: 300 }),
    });
    expect((await fetch(baseUrl + '/api/admin/maintenance')).status).toBe(401);
    expect((await lock()).status).toBe(409);
    time += 301_000;
    expect((await lock()).status).toBe(200);
    expect((await lock()).status).toBe(409);
    await expect(connectRoomWs(wsBaseUrl + '/ws')).rejects.toThrow('503');
    const create = () => fetch(baseUrl + '/api/rooms/custom', { method: 'POST' });
    expect((await create()).status).toBe(503);
    expect((await fetch(baseUrl + '/api/health')).status).toBe(200);
    time += 91_000;
    expect((await create()).status).not.toBe(503);
    expect((await lock()).status).toBe(409);
  });

  it('locks an empty server immediately but rejects a stale empty probe', async () => {
    let time = Date.now();
    const { baseUrl, wsBaseUrl } = await startTestServer({
      adminToken: 'test-maintenance', now: () => time,
    });
    const lock = () => fetch(baseUrl + '/api/admin/maintenance', {
      method: 'POST',
      headers: { Authorization: 'Bearer test-maintenance', 'Content-Type': 'application/json' },
      body: JSON.stringify({ idleSeconds: 300, onlyIfEmpty: true }),
    });
    expect((await lock()).status).toBe(200);
    expect((await lock()).status).toBe(409);
    await expect(connectRoomWs(wsBaseUrl + '/ws')).rejects.toThrow('503');
    time += 91_000;
    const room = await fetch(baseUrl + '/api/rooms/custom', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-host-secret': 'test-host-secret-123' },
      body: JSON.stringify({ hostName: 'Alice', gameMode: 'td', passcode: 'room-pass-1' }),
    });
    expect(room.status).toBe(201);
    expect((await lock()).status).toBe(409);
  });

  it('protects a connected lobby even after five minutes without requests', async () => {
    let time = Date.now();
    const { baseUrl, wsBaseUrl } = await startTestServer({
      adminToken: 'test-maintenance', now: () => time,
    });
    const room = await fetch(baseUrl + '/api/rooms/custom', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-host-secret': 'test-host-secret-123' },
      body: JSON.stringify({ hostName: 'Alice', gameMode: 'td', passcode: 'room-pass-1' }),
    });
    expect(room.status).toBe(201);
    const { roomId, hostToken } = await room.json() as { roomId: string; hostToken: string };
    const { ws } = await connectRoomWs(
      wsBaseUrl + '/ws?room=' + roomId + '&token=' + encodeURIComponent(hostToken),
    );
    try {
      time += 301_000;
      const attempt = await fetch(baseUrl + '/api/admin/maintenance', {
        method: 'POST',
        headers: { Authorization: 'Bearer test-maintenance', 'Content-Type': 'application/json' },
        body: JSON.stringify({ idleSeconds: 300 }),
      });
      expect(attempt.status).toBe(409);
    } finally {
      ws.close();
    }
  });

  describe('Fail-closed when adminToken is unset', () => {
    it('returns 503 ADMIN_NOT_CONFIGURED on all /api/admin/* endpoints when adminToken is unset', async () => {
      const prevEnv = process.env.WITHIN_REASON_ADMIN_TOKEN;
      delete process.env.WITHIN_REASON_ADMIN_TOKEN;
      cleanups.push(async () => {
        if (prevEnv !== undefined) {
          process.env.WITHIN_REASON_ADMIN_TOKEN = prevEnv;
        }
      });

      const { baseUrl } = await startTestServer({ adminToken: '' });

      for (const [method, url] of [
        ['GET', `${baseUrl}/api/admin/version`],
        ['GET', `${baseUrl}/api/admin/storage`],
        ['GET', `${baseUrl}/api/admin/matches`],
        ['GET', `${baseUrl}/api/admin/auth/status`],
        ['POST', `${baseUrl}/api/admin/auth/login`],
        ['POST', `${baseUrl}/api/admin/auth/logout`],
        ['GET', `${baseUrl}/api/admin/analytics/summary`],
      ] as const) {
        const res = await fetch(url, {
          method,
          headers:
            method === 'POST'
              ? { 'content-type': 'application/json' }
              : undefined,
          body: method === 'POST' ? JSON.stringify({ token: 'anything' }) : undefined,
        });
        expect(res.status).toBe(503);
        const body = (await res.json()) as {
          error: string;
          configured?: boolean;
        };
        expect(body.error).toBe('ADMIN_NOT_CONFIGURED');
        expect(body.configured).toBe(false);
      }
    });
  });

  describe('Admin Auth (Bearer + Cookie + Rate Limiting)', () => {
    it('rejects missing or wrong Bearer token with 401 and triggers 429 rate limit on repeated bad tokens', async () => {
      const { baseUrl } = await startTestServer({
        adminToken: 'super-secret-admin-token-xyz',
        authLockoutThreshold: 3,
      });

      // Missing auth -> 401
      const missingRes = await fetch(`${baseUrl}/api/admin/storage`);
      expect(missingRes.status).toBe(401);
      expect(((await missingRes.json()) as { error: string }).error).toBe(
        'UNAUTHORIZED',
      );

      // 2 wrong Bearer attempts -> 401
      for (let i = 0; i < 2; i++) {
        const badRes = await fetch(`${baseUrl}/api/admin/storage`, {
          headers: { authorization: `Bearer wrong-token-${i}` },
        });
        expect(badRes.status).toBe(401);
      }

      // 3rd wrong Bearer attempt trips threshold=3 -> 429 with Retry-After
      const lockedRes = await fetch(`${baseUrl}/api/admin/storage`, {
        headers: { authorization: 'Bearer wrong-token-final' },
      });
      expect(lockedRes.status).toBe(429);
      expect(Number(lockedRes.headers.get('retry-after'))).toBeGreaterThan(0);
      const lockedBody = (await lockedRes.json()) as { error: string };
      expect(lockedBody.error).toBe('RATE_LIMITED');

      // Even a valid token is blocked while locked out
      const validWhileLocked = await fetch(`${baseUrl}/api/admin/storage`, {
        headers: { authorization: 'Bearer super-secret-admin-token-xyz' },
      });
      expect(validWhileLocked.status).toBe(429);
    });

    it('rate-limits repeated bad Bearer tokens on GET /api/admin/auth/status and repeated bad POST /api/admin/auth/login calls', async () => {
      // 1. Bad Bearer tokens against GET /api/admin/auth/status
      const statusServer = await startTestServer({
        adminToken: 'status-oracle-guard-token',
        authLockoutThreshold: 3,
      });

      for (let i = 0; i < 2; i++) {
        const res = await fetch(`${statusServer.baseUrl}/api/admin/auth/status`, {
          headers: { authorization: `Bearer bad-guess-${i}` },
        });
        expect(res.status).toBe(401);
      }

      const statusLocked = await fetch(
        `${statusServer.baseUrl}/api/admin/auth/status`,
        {
          headers: { authorization: 'Bearer bad-guess-2' },
        },
      );
      expect(statusLocked.status).toBe(429);
      expect(Number(statusLocked.headers.get('retry-after'))).toBeGreaterThan(0);

      const statusValidWhileLocked = await fetch(
        `${statusServer.baseUrl}/api/admin/auth/status`,
        {
          headers: { authorization: 'Bearer status-oracle-guard-token' },
        },
      );
      expect(statusValidWhileLocked.status).toBe(429);

      // 2. Repeated bad POST /api/admin/auth/login calls
      const loginServer = await startTestServer({
        adminToken: 'login-lockout-token',
        authLockoutThreshold: 3,
      });

      for (let i = 0; i < 2; i++) {
        const res = await fetch(`${loginServer.baseUrl}/api/admin/auth/login`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ token: `wrong-${i}` }),
        });
        expect(res.status).toBe(401);
      }

      const loginLocked = await fetch(
        `${loginServer.baseUrl}/api/admin/auth/login`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ token: 'wrong-2' }),
        },
      );
      expect(loginLocked.status).toBe(429);
      expect(Number(loginLocked.headers.get('retry-after'))).toBeGreaterThan(0);
    });

    it('supports login cookie lifecycle (HttpOnly, SameSite=Strict, Path=/api/admin, Secure on HTTPS) and logout', async () => {
      const { baseUrl } = await startTestServer({
        adminToken: 'admin-cookie-secret-999',
        authLockoutThreshold: 3,
      });

      // Status before login
      const statusBefore = await fetch(`${baseUrl}/api/admin/auth/status`);
      expect(statusBefore.status).toBe(200);
      expect(await statusBefore.json()).toEqual({
        configured: true,
        authenticated: false,
      });

      // Bad login -> 401
      const badLogin = await fetch(`${baseUrl}/api/admin/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token: 'nope' }),
      });
      expect(badLogin.status).toBe(401);

      // Good login over proxied HTTPS
      const goodLogin = await fetch(`${baseUrl}/api/admin/auth/login`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-forwarded-proto': 'https',
        },
        body: JSON.stringify({ token: 'admin-cookie-secret-999' }),
      });
      expect(goodLogin.status).toBe(200);
      expect(await goodLogin.json()).toEqual({ ok: true });

      const setCookies = extractSetCookies(goodLogin);
      expect(setCookies.length).toBeGreaterThanOrEqual(1);
      const rawAdminCookie = setCookies.find((c) =>
        c.startsWith('within_reason_admin='),
      );
      expect(rawAdminCookie).toBeDefined();
      expect(rawAdminCookie).toContain('HttpOnly');
      expect(rawAdminCookie).toContain('SameSite=Strict');
      expect(rawAdminCookie).toContain('Path=/api/admin');
      expect(rawAdminCookie).toContain('Max-Age=43200');
      expect(rawAdminCookie).toContain('Secure');

      const cookieHeader = extractCookieHeader(goodLogin);

      // Cookie authenticates /api/admin/auth/status and /api/admin/matches
      const statusAfter = await fetch(`${baseUrl}/api/admin/auth/status`, {
        headers: { cookie: cookieHeader },
      });
      expect(statusAfter.status).toBe(200);
      expect(await statusAfter.json()).toEqual({
        configured: true,
        authenticated: true,
        authMethod: 'cookie',
      });

      const matchesRes = await fetch(`${baseUrl}/api/admin/matches`, {
        headers: { cookie: cookieHeader },
      });
      expect(matchesRes.status).toBe(200);

      // Logout clears cookie
      const logoutRes = await fetch(`${baseUrl}/api/admin/auth/logout`, {
        method: 'POST',
        headers: { cookie: cookieHeader },
      });
      expect(logoutRes.status).toBe(200);
      expect(await logoutRes.json()).toEqual({ ok: true });
      const logoutCookie = extractSetCookies(logoutRes).find((c) =>
        c.startsWith('within_reason_admin='),
      );
      expect(logoutCookie).toContain('Max-Age=0');
      expect(logoutCookie).toContain('Path=/api/admin');
      expect(logoutCookie).toContain('SameSite=Strict');

      // Using cleared cookie value (simulating cookie cleared by browser -> no cookie) -> 401
      const clearedCookieHeader = extractCookieHeader(logoutRes);
      const afterLogoutNoCookie = await fetch(`${baseUrl}/api/admin/matches`);
      expect(afterLogoutNoCookie.status).toBe(401);
      const afterLogoutCleared = await fetch(`${baseUrl}/api/admin/matches`, {
        headers: { cookie: clearedCookieHeader },
      });
      expect(afterLogoutCleared.status).toBe(401);

      // Tampered/invalid cookie returns 401 and clears cookie
      const tamperedRes = await fetch(`${baseUrl}/api/admin/matches`, {
        headers: { cookie: 'within_reason_admin=tampered.payload' },
      });
      expect(tamperedRes.status).toBe(401);
      const tamperedSetCookie = extractSetCookies(tamperedRes).find((c) =>
        c.startsWith('within_reason_admin='),
      );
      expect(tamperedSetCookie).toContain('Max-Age=0');
    });
  });

  describe('Machine API & Admin Endpoints (Bearer auth, zero cookies)', () => {
    it('queries storage, filters matches, inspects detail, patches, downloads files & bundle.zip, deletes, and summarizes analytics', async () => {
      const { serverApp, baseUrl, workDir } = await startTestServer({
        adminToken: 'machine-api-token-abc',
      });
      const authHeaders = {
        authorization: 'Bearer machine-api-token-abc',
      };

      const now = Date.now();
      const twoDaysAgo = new Date(now - 2 * 24 * 60 * 60 * 1000).toISOString();
      const oneHourAgo = new Date(now - 60 * 60 * 1000).toISOString();
      const thirtyDaysAgo = new Date(now - 30 * 24 * 60 * 60 * 1000).toISOString();

      await seedArchivedMatch(serverApp.matchArchiveService, workDir, {
        matchId: 'match-td-1',
        roomId: 'room-1',
        gameMode: 'td',
        mapName: 'Tower Defense Canyon v2',
        startedAt: oneHourAgo,
        endedAt: new Date(now - 50 * 60 * 1000).toISOString(),
        durationSec: 600,
        outcomeStatus: 'completed',
        outcomeResult: 'victory',
        reports: [
          {
            reportId: 'rep-td-1',
            reportSeq: 1,
            source: 'ui',
            category: 'balance',
            note: 'Wave 12 leaks too hard',
            playerNum: 0,
            playerName: 'Alice',
            receivedAt: oneHourAgo,
          },
        ],
        errors: ['Lua error in widget'],
        telemetry: {
          gameMode: 'td',
          updatedAt: oneHourAgo,
          waveReached: 15,
          livesRemaining: 8,
          outcome: 'victory',
          waves: [
            { wave: 12, leakedByDef: { armfast: 4, armflash: 2 } },
          ],
          towers: {
            armhlt: {
              built: 3,
              sold: 0,
              maxRank: 2,
              totalKills: 45,
              totalDamage: 12000,
              totalMetalInvested: 1500,
            },
          },
        },
        demoBytes: Buffer.from('FAKE_SDFZ_PAYLOAD_BYTES'),
        infologText: 'Infolog line 1\nInfolog line 2\n',
        pinned: true,
      });

      await seedArchivedMatch(serverApp.matchArchiveService, workDir, {
        matchId: 'match-moba-1',
        roomId: 'room-2',
        gameMode: 'moba',
        mapName: 'Summoners Rift v1',
        startedAt: twoDaysAgo,
        endedAt: new Date(Date.parse(twoDaysAgo) + 900_000).toISOString(),
        durationSec: 900,
        outcomeStatus: 'completed',
        outcomeResult: 'defeat',
      });

      await seedArchivedMatch(serverApp.matchArchiveService, workDir, {
        matchId: 'match-td-old',
        roomId: 'room-3',
        gameMode: 'td',
        mapName: 'Old TD Map',
        startedAt: thirtyDaysAgo,
        endedAt: new Date(Date.parse(thirtyDaysAgo) + 300_000).toISOString(),
        durationSec: 300,
        outcomeStatus: 'stopped',
        outcomeResult: 'unknown',
      });

      // Auth status via Bearer
      const authStatusRes = await fetch(`${baseUrl}/api/admin/auth/status`, {
        headers: authHeaders,
      });
      expect(authStatusRes.status).toBe(200);
      expect(await authStatusRes.json()).toEqual({
        configured: true,
        authenticated: true,
        authMethod: 'bearer',
      });

      // Storage stats
      const storageRes = await fetch(`${baseUrl}/api/admin/storage`, {
        headers: authHeaders,
      });
      expect(storageRes.status).toBe(200);
      const storage = (await storageRes.json()) as MatchArchiveStorageStats;
      expect(storage.matchCount).toBe(3);
      expect(storage.pinnedCount).toBe(1);
      expect(storage.usedBytes).toBeGreaterThan(0);

      // Filtering ?mode=td&hasReports=1&hasErrors=1&map=Canyon&since=...&limit=10
      const sinceIso = new Date(now - 3 * 60 * 60 * 1000).toISOString();
      const filteredRes = await fetch(
        `${baseUrl}/api/admin/matches?mode=td&hasReports=1&hasErrors=1&map=Canyon&since=${encodeURIComponent(sinceIso)}&limit=10`,
        { headers: authHeaders },
      );
      expect(filteredRes.status).toBe(200);
      const filtered = (await filteredRes.json()) as AdminMatchesListResponse;
      expect(filtered.total).toBe(1);
      expect(filtered.matches.map((m) => m.matchId)).toEqual(['match-td-1']);

      // Invalid query params -> 400
      const badModeRes = await fetch(
        `${baseUrl}/api/admin/matches?mode=invalid_mode`,
        { headers: authHeaders },
      );
      expect(badModeRes.status).toBe(400);

      // Path traversal / invalid matchId -> 400
      for (const badId of ['foo..bar', '..%2Fetc%2Fpasswd', '.hidden', 'bad$id']) {
        const badRes = await fetch(`${baseUrl}/api/admin/matches/${badId}`, {
          headers: authHeaders,
        });
        expect(badRes.status).toBe(400);
        expect(((await badRes.json()) as { error: string }).error).toBe(
          'INVALID_MATCH_ID',
        );
      }

      // Match detail
      const detailRes = await fetch(
        `${baseUrl}/api/admin/matches/match-td-1`,
        { headers: authHeaders },
      );
      expect(detailRes.status).toBe(200);
      const detail = (await detailRes.json()) as AdminMatchDetailResponse;
      expect(detail.meta.matchId).toBe('match-td-1');
      expect(detail.reports).toHaveLength(2);
      expect(detail.meta.clientErrorCount).toBe(1);
      expect(detail.telemetry?.waveReached).toBe(15);
      expect(detail.files.replayBytes).toBeGreaterThan(0);

      // Replay download
      const replayRes = await fetch(
        `${baseUrl}/api/admin/matches/match-td-1/replay`,
        { headers: authHeaders },
      );
      expect(replayRes.status).toBe(200);
      expect(replayRes.headers.get('content-type')).toBe(
        'application/octet-stream',
      );
      expect(replayRes.headers.get('content-disposition')).toBe(
        'attachment; filename="match-td-1.sdfz"',
      );
      expect(Buffer.from(await replayRes.arrayBuffer()).toString('utf8')).toBe(
        'FAKE_SDFZ_PAYLOAD_BYTES',
      );

      // Log download
      const logRes = await fetch(
        `${baseUrl}/api/admin/matches/match-td-1/log`,
        { headers: authHeaders },
      );
      expect(logRes.status).toBe(200);
      expect(logRes.headers.get('content-type')).toContain('text/plain');
      expect(await logRes.text()).toBe('Infolog line 1\nInfolog line 2\n');

      // Script download (sanitized)
      const scriptRes = await fetch(
        `${baseUrl}/api/admin/matches/match-td-1/script`,
        { headers: authHeaders },
      );
      expect(scriptRes.status).toBe(200);
      expect(scriptRes.headers.get('content-type')).toContain('text/plain');
      const scriptText = await scriptRes.text();
      expect(scriptText).toContain('[REDACTED]');
      expect(scriptText).not.toContain('super-secret-pw');

      // Bundle zip download
      const bundleRes = await fetch(
        `${baseUrl}/api/admin/matches/match-td-1/bundle.zip`,
        { headers: authHeaders },
      );
      expect(bundleRes.status).toBe(200);
      expect(bundleRes.headers.get('content-type')).toBe('application/zip');
      expect(bundleRes.headers.get('content-disposition')).toBe(
        'attachment; filename="match-td-1-bundle.zip"',
      );
      const zipBuf = Buffer.from(await bundleRes.arrayBuffer());
      const zipEntries = parseZipEntries(zipBuf);
      expect(zipEntries.has('meta.json')).toBe(true);
      expect(zipEntries.get('match.sdfz')?.toString('utf8')).toBe(
        'FAKE_SDFZ_PAYLOAD_BYTES',
      );
      expect(zipEntries.get('dedicated-infolog.txt')?.toString('utf8')).toBe(
        'Infolog line 1\nInfolog line 2\n',
      );
      expect(zipEntries.get('script-sanitized.txt')?.toString('utf8')).not.toContain(
        'super-secret-pw',
      );

      // PATCH pins/unpins, adminNotes, tags
      const badPatch = await fetch(
        `${baseUrl}/api/admin/matches/match-moba-1`,
        {
          method: 'PATCH',
          headers: { ...authHeaders, 'content-type': 'application/json' },
          body: JSON.stringify({ pinned: 'yes' }),
        },
      );
      expect(badPatch.status).toBe(400);

      const patchRes = await fetch(
        `${baseUrl}/api/admin/matches/match-moba-1`,
        {
          method: 'PATCH',
          headers: { ...authHeaders, 'content-type': 'application/json' },
          body: JSON.stringify({
            pinned: true,
            adminNotes: 'Investigate desync around 14m',
            tags: ['desync', 'moba-test'],
          }),
        },
      );
      expect(patchRes.status).toBe(200);
      const patchedMeta = (await patchRes.json()) as MatchArchiveMeta;
      expect(patchedMeta.pinned).toBe(true);
      expect(patchedMeta.adminNotes).toBe('Investigate desync around 14m');
      expect(patchedMeta.tags).toEqual(['desync', 'moba-test']);

      // Analytics summary
      const analyticsRes = await fetch(
        `${baseUrl}/api/admin/analytics/summary?mode=td&days=14`,
        { headers: authHeaders },
      );
      expect(analyticsRes.status).toBe(200);
      const analytics = (await analyticsRes.json()) as AdminAnalyticsSummary;
      expect(analytics.mode).toBe('td');
      expect(analytics.days).toBe(14);
      expect(analytics.matchCount).toBe(1); // excludes 30-day-old match
      expect(analytics.completedCount).toBe(1);
      expect(analytics.td?.avgWaveReached).toBe(15);
      expect(analytics.td?.victoryRate).toBe(1);
      expect(analytics.td?.topLeakedCreeps[0]).toEqual({
        defName: 'armfast',
        count: 4,
      });

      // DELETE match & verify 404 on re-fetch
      const delRes = await fetch(
        `${baseUrl}/api/admin/matches/match-moba-1`,
        { method: 'DELETE', headers: authHeaders },
      );
      expect(delRes.status).toBe(200);
      expect(await delRes.json()).toEqual({ ok: true, deleted: true });

      const refetchRes = await fetch(
        `${baseUrl}/api/admin/matches/match-moba-1`,
        { headers: authHeaders },
      );
      expect(refetchRes.status).toBe(404);
    });
  });

  describe('Player-Facing Post-Game Interview Endpoints', () => {
    it('authenticates room member, persists interview & reportAnnotations on own reports, broadcasts room_state, supports re-edit, and enforces 15-minute window', async () => {
      const { serverApp, baseUrl, wsBaseUrl, workDir } = await startTestServer({
        adminToken: 'admin-tok',
      });

      // Create custom room as host
      const createRoomRes = await fetch(`${baseUrl}/api/rooms/custom`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-host-secret': 'test-host-secret-123',
        },
        body: JSON.stringify({
          passcode: 'room-pass-1',
          hostName: 'HostAlice',
          gameMode: 'td',
        }),
      });
      expect(createRoomRes.status).toBe(201);
      const created = (await createRoomRes.json()) as {
        roomId: string;
        hostToken: string;
        state: RoomState;
      };
      const roomId = created.roomId;

      // Join player Bob (gets both joinToken and within_reason_room cookie)
      const joinBobRes = await fetch(`${baseUrl}/api/rooms/${roomId}/join`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          passcode: 'room-pass-1',
          displayName: 'Bob',
        }),
      });
      expect(joinBobRes.status).toBe(200);
      const bobCookie = extractCookieHeader(joinBobRes);
      const bobJoin = (await joinBobRes.json()) as { joinToken: string };

      // Connect WS for Bob to observe room_state broadcast
      const { ws: bobWs, messages: wsMessages } = await connectRoomWs(
        `${wsBaseUrl}/ws?room=${roomId}&token=${encodeURIComponent(bobJoin.joinToken)}`,
      );
      cleanups.push(async () => {
        bobWs.close();
      });

      const endedRecent = new Date(Date.now() - 2 * 60 * 1000).toISOString();
      const matchId = 'match-interview-recent';
      const reports: MatchBugReport[] = [
        {
          reportId: 'rep-bob-1',
          reportSeq: 1,
          source: 'ui',
          category: 'bug',
          note: 'Tower stopped firing',
          playerNum: 1,
          playerName: 'Bob',
          receivedAt: endedRecent,
          approxGameSec: 200,
        },
        {
          reportId: 'rep-alice-1',
          reportSeq: 2,
          source: 'ui',
          category: 'balance',
          note: 'Wave 10 fast',
          playerNum: 0,
          playerName: 'HostAlice',
          receivedAt: endedRecent,
          approxGameSec: 300,
        },
      ];

      await seedArchivedMatch(serverApp.matchArchiveService, workDir, {
        matchId,
        roomId,
        gameMode: 'td',
        mapName: 'TD Test Map',
        startedAt: new Date(Date.now() - 12 * 60 * 1000).toISOString(),
        endedAt: endedRecent,
        reports,
      });

      // Set lastCompletedMatch on roomManager so report annotation updates room_state
      serverApp.roomManager.setLastCompletedMatch(roomId, {
        matchId,
        roomId,
        gameMode: 'td',
        mapName: 'TD Test Map',
        durationSec: 600,
        endedAt: endedRecent,
        interviewExpiresAt: new Date(
          Date.parse(endedRecent) + 15 * 60 * 1000,
        ).toISOString(),
        outcomeSummary: 'Victory',
        reports: reports.map((r) => ({
          reportId: r.reportId,
          reportSeq: r.reportSeq,
          category: r.category,
          note: r.note,
          playerName: r.playerName,
          approxGameSec: r.approxGameSec,
        })),
      });

      // 1. Unauthenticated POST & GET .../mine -> 401
      const unauthPost = await fetch(
        `${baseUrl}/api/rooms/${roomId}/matches/${matchId}/interview`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ funRating: 5 }),
        },
      );
      expect(unauthPost.status).toBe(401);

      const unauthMine = await fetch(
        `${baseUrl}/api/rooms/${roomId}/matches/${matchId}/interview/mine`,
      );
      expect(unauthMine.status).toBe(401);

      // Invalid interview body -> 400
      const invalidBodyRes = await fetch(
        `${baseUrl}/api/rooms/${roomId}/matches/${matchId}/interview`,
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            cookie: bobCookie,
          },
          body: JSON.stringify({ funRating: 99 }),
        },
      );
      expect(invalidBodyRes.status).toBe(400);

      // Wrong-room cookie -> 403
      const wrongRoomCookieRes = await fetch(
        `${baseUrl}/api/rooms/different-room-id/matches/${matchId}/interview`,
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            cookie: bobCookie,
          },
          body: JSON.stringify({ funRating: 4 }),
        },
      );
      expect(wrongRoomCookieRes.status).toBe(403);

      // 2. Authenticated Bob via cookie submits interview + reportAnnotations
      // (tries to annotate both his own report AND HostAlice's report; only his own updates!)
      const msgCountBefore = wsMessages.length;
      const submitRes = await fetch(
        `${baseUrl}/api/rooms/${roomId}/matches/${matchId}/interview`,
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            cookie: bobCookie,
          },
          body: JSON.stringify({
            playerName: 'SpoofedName', // must be ignored in favor of authenticated member displayName
            funRating: 4,
            difficulty: 'just_right',
            weakPicks: ['armllt'],
            strongPicks: ['armhlt'],
            unfairWave: 12,
            tags: ['fun', 'co-op'],
            reportAnnotations: {
              'rep-bob-1': 'Happened right after upgrading rank 2',
              'rep-alice-1': 'Attempted overwrite of another player report',
              'rep-nonexistent': 'Should be stripped before persistence',
              ['__proto__']: 'Reserved key must be dropped',
            },
            freeText: 'Great run overall!',
          }),
        },
      );
      expect(submitRes.status).toBe(200);
      const submitBody = (await submitRes.json()) as {
        ok: boolean;
        interview: MatchInterviewSubmission;
        updatedReportCount: number;
      };
      expect(submitBody.ok).toBe(true);
      expect(submitBody.interview.playerName).toBe('Bob');
      expect(submitBody.interview.funRating).toBe(4);
      expect(submitBody.updatedReportCount).toBe(1);
      expect(submitBody.interview.reportAnnotations).toEqual({
        'rep-bob-1': 'Happened right after upgrading rank 2',
      });
      expect(
        Object.prototype.hasOwnProperty.call(
          submitBody.interview.reportAnnotations ?? {},
          'rep-alice-1',
        ),
      ).toBe(false);

      // Verify WS room_state broadcast updated Bob's report note and left Alice's untouched
      await new Promise((r) => setTimeout(r, 50));
      const newRoomStates = wsMessages
        .slice(msgCountBefore)
        .filter((m): m is Extract<ServerWsMessage, { type: 'room_state' }> => m.type === 'room_state');
      expect(newRoomStates.length).toBeGreaterThanOrEqual(1);
      const lastBroadcast = newRoomStates[newRoomStates.length - 1]!.state;
      const bobRef = lastBroadcast.lastCompletedMatch?.reports.find(
        (r) => r.reportId === 'rep-bob-1',
      );
      const aliceRef = lastBroadcast.lastCompletedMatch?.reports.find(
        (r) => r.reportId === 'rep-alice-1',
      );
      expect(bobRef?.postGameNote).toBe('Happened right after upgrading rank 2');
      expect(aliceRef?.postGameNote).toBeUndefined();

      // 3. GET .../mine returns Bob's interview and only Bob's reports
      const mineRes = await fetch(
        `${baseUrl}/api/rooms/${roomId}/matches/${matchId}/interview/mine`,
        { headers: { cookie: bobCookie } },
      );
      expect(mineRes.status).toBe(200);
      const mine = (await mineRes.json()) as {
        interview: MatchInterviewSubmission | null;
        myReports: MatchBugReport[];
        expiresAt: string | null;
        expired: boolean;
      };
      expect(mine.expired).toBe(false);
      expect(mine.expiresAt).not.toBeNull();
      expect(mine.interview?.playerName).toBe('Bob');
      expect(mine.interview?.funRating).toBe(4);
      expect(mine.interview?.reportAnnotations).toEqual({
        'rep-bob-1': 'Happened right after upgrading rank 2',
      });
      expect(mine.myReports.map((r) => r.reportId)).toEqual(['rep-bob-1']);
      expect(mine.myReports[0]?.postGameNote).toBe(
        'Happened right after upgrading rank 2',
      );

      // Verify persisted archive detail also does NOT contain rep-alice-1 in Bob's annotations
      const adminDetailRes = await fetch(
        `${baseUrl}/api/admin/matches/${matchId}`,
        { headers: { authorization: 'Bearer admin-tok' } },
      );
      expect(adminDetailRes.status).toBe(200);
      const adminDetail = (await adminDetailRes.json()) as AdminMatchDetailResponse;
      const bobArchivedIv = adminDetail.interviews.find(
        (iv) => iv.playerName === 'Bob',
      );
      expect(bobArchivedIv?.reportAnnotations).toEqual({
        'rep-bob-1': 'Happened right after upgrading rank 2',
      });

      // 4. Re-edit within 15 minutes via Bearer memberToken
      const reeditRes = await fetch(
        `${baseUrl}/api/rooms/${roomId}/matches/${matchId}/interview`,
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${bobJoin.joinToken}`,
          },
          body: JSON.stringify({
            funRating: 5,
            difficulty: 'too_easy',
            freeText: 'Updated after thinking about it',
          }),
        },
      );
      expect(reeditRes.status).toBe(200);
      const reeditBody = (await reeditRes.json()) as {
        ok: boolean;
        interview: MatchInterviewSubmission;
      };
      expect(reeditBody.interview.funRating).toBe(5);
      expect(reeditBody.interview.updatedAt).toBeDefined();

      // 5. Match ended > 15 minutes ago -> 410 INTERVIEW_WINDOW_EXPIRED
      const expiredEndedAt = new Date(Date.now() - 20 * 60 * 1000).toISOString();
      const expiredMatchId = 'match-interview-expired';
      await seedArchivedMatch(serverApp.matchArchiveService, workDir, {
        matchId: expiredMatchId,
        roomId,
        gameMode: 'td',
        mapName: 'TD Test Map',
        startedAt: new Date(Date.now() - 35 * 60 * 1000).toISOString(),
        endedAt: expiredEndedAt,
      });

      const expiredPost = await fetch(
        `${baseUrl}/api/rooms/${roomId}/matches/${expiredMatchId}/interview`,
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            cookie: bobCookie,
          },
          body: JSON.stringify({ funRating: 3 }),
        },
      );
      expect(expiredPost.status).toBe(410);
      expect(((await expiredPost.json()) as { error: string }).error).toBe(
        'INTERVIEW_WINDOW_EXPIRED',
      );

      const expiredMine = await fetch(
        `${baseUrl}/api/rooms/${roomId}/matches/${expiredMatchId}/interview/mine`,
        { headers: { cookie: bobCookie } },
      );
      expect(expiredMine.status).toBe(200);
      const expiredMineBody = (await expiredMine.json()) as {
        expired: boolean;
        expiresAt: string | null;
      };
      expect(expiredMineBody.expired).toBe(true);
      expect(expiredMineBody.expiresAt).not.toBeNull();

      // 6. Creation secret alone (x-host-secret) has NO interview privilege (401),
      // while the room host's own hostToken authenticates as 'HostAlice' and updates host's own report
      const secretOnlyRes = await fetch(
        `${baseUrl}/api/rooms/${roomId}/matches/${matchId}/interview`,
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-host-secret': 'test-host-secret-123',
          },
          body: JSON.stringify({
            funRating: 5,
            reportAnnotations: {
              'rep-alice-1': 'Should not be accepted without room membership',
            },
          }),
        },
      );
      expect(secretOnlyRes.status).toBe(401);

      const hostSubmitRes = await fetch(
        `${baseUrl}/api/rooms/${roomId}/matches/${matchId}/interview`,
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${created.hostToken}`,
          },
          body: JSON.stringify({
            funRating: 5,
            reportAnnotations: {
              'rep-alice-1': 'Wave 10 speed felt too high',
            },
          }),
        },
      );
      expect(hostSubmitRes.status).toBe(200);
      const hostSubmitBody = (await hostSubmitRes.json()) as {
        interview: MatchInterviewSubmission;
        updatedReportCount: number;
      };
      expect(hostSubmitBody.interview.playerName).toBe('HostAlice');
      expect(hostSubmitBody.updatedReportCount).toBe(1);

      // 7. Match belonging to a different room -> 403 FORBIDDEN
      await seedArchivedMatch(serverApp.matchArchiveService, workDir, {
        matchId: 'match-other-room',
        roomId: 'other-room-id',
        gameMode: 'td',
        mapName: 'TD Test Map',
        startedAt: new Date(Date.now() - 10 * 60 * 1000).toISOString(),
        endedAt: endedRecent,
      });
      const wrongRoomRes = await fetch(
        `${baseUrl}/api/rooms/${roomId}/matches/match-other-room/interview`,
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            cookie: bobCookie,
          },
          body: JSON.stringify({ funRating: 4 }),
        },
      );
      expect(wrongRoomRes.status).toBe(403);
    });
  });
});
