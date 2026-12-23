import fs from 'node:fs';
import type http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';

import { createServerApp, type ServerApp } from '../src/index.js';
import { AuthRateLimiter } from '../src/security/authRateLimiter.js';
import { SessionCookieSigner } from '../src/security/sessionCookie.js';

const DEMO_MAGIC = 'spring demofile\0';
const HEADER_SIZE = 352;

function buildMinimalSdfz(): Buffer {
  const script = [
    '[GAME]',
    '{',
    '  Mapname=Test Map v1;',
    '  Gametype=Beyond All Reason test-1;',
    '  NumPlayers=2;',
    '  NumTeams=2;',
    '  NumAllyTeams=2;',
    '  [PLAYER0] { Name=Alpha; Spectator=0; Team=0; }',
    '  [PLAYER1] { Name=Beta; Spectator=0; Team=1; }',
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
  header.writeInt32LE(2, 320);
  return zlib.gzipSync(Buffer.concat([header, scriptBuf, streamBuf]));
}

function extractCookieHeader(res: Response): string {
  const getSetCookie = (res.headers as Headers & { getSetCookie?: () => string[] })
    .getSetCookie;
  const rawList = getSetCookie
    ? getSetCookie.call(res.headers)
    : res.headers.get('set-cookie')
      ? [res.headers.get('set-cookie')!]
      : [];
  return rawList.map((c) => c.split(';')[0]).join('; ');
}

describe('AuthRateLimiter (instance-wide + per-IP)', () => {
  it('enforces instance-wide lockout across rotating IPs and progressive backoff', () => {
    let now = 1_000_000;
    const limiter = new AuthRateLimiter({
      windowMs: 60_000,
      failDelayMs: 0,
      globalLockoutSteps: [
        { threshold: 3, durationMs: 10_000 },
        { threshold: 5, durationMs: 30_000 },
      ],
      perIpLockoutSteps: [{ threshold: 10, durationMs: 60_000 }],
      now: () => now,
    });

    // 3 failures from 3 completely different IPs trip the instance-wide lockout
    expect(limiter.recordFailure('198.51.100.1').allowed).toBe(true);
    expect(limiter.recordFailure('198.51.100.2').allowed).toBe(true);
    const third = limiter.recordFailure('198.51.100.3');
    expect(third.allowed).toBe(false);
    expect(third.scope).toBe('global');
    expect(third.retryAfterSeconds).toBe(10);

    // Even a brand-new 4th IP is blocked globally
    const checkFourth = limiter.check('203.0.113.99');
    expect(checkFourth.allowed).toBe(false);
    expect(checkFourth.scope).toBe('global');

    // After 10s, global lockout lifts
    now += 10_001;
    expect(limiter.check('203.0.113.99').allowed).toBe(true);

    // 2 more failures hit threshold 5 -> 30s global lockout
    limiter.recordFailure('203.0.113.4');
    const fifth = limiter.recordFailure('203.0.113.5');
    expect(fifth.allowed).toBe(false);
    expect(fifth.scope).toBe('global');
    expect(fifth.retryAfterSeconds).toBe(30);

    // Sliding window clears after windowMs
    now += 61_000;
    expect(limiter.check('203.0.113.99').allowed).toBe(true);
    expect(limiter.getGlobalFailureCount()).toBe(0);
  });
});

describe('SessionCookieSigner', () => {
  it('signs and verifies host and room cookies and rejects tampering or wrong secret', () => {
    const signer = new SessionCookieSigner('my-strong-secret');
    const signed = signer.sign({ role: 'host', exp: Date.now() + 60_000 });
    expect(signer.verify(signed)?.role).toBe('host');

    // Tampered payload rejected
    expect(signer.verify(`X${signed}`)).toBeNull();
    // Different secret invalidates all cookies
    const rotated = new SessionCookieSigner('rotated-secret');
    expect(rotated.verify(signed)).toBeNull();
    // Expired cookie rejected
    const expired = signer.sign({ role: 'host', exp: Date.now() - 1 });
    expect(signer.verify(expired)).toBeNull();
  });
});

describe('Public-facing security hardening', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop()!;
      await fn();
    }
  });

  async function startHardenedServer(opts?: {
    globalSteps?: Array<{ threshold: number; durationMs: number }>;
    perIpSteps?: Array<{ threshold: number; durationMs: number }>;
    launcherDistDir?: string;
    maxUploadBytes?: number;
  }): Promise<{ app: ServerApp; baseUrl: string; wsBaseUrl: string }> {
    const sdfz = buildMinimalSdfz();
    const app = createServerApp({
      hostSecret: 'vault-secret-123',
      trustProxy: 1,
      launcherDistDir: opts?.launcherDistDir,
      maxUploadBytes: opts?.maxUploadBytes ?? 64 * 1024,
      authRateLimiterOptions: {
        failDelayMs: 0,
        windowMs: 60_000,
        globalLockoutSteps: opts?.globalSteps ?? [
          { threshold: 4, durationMs: 30_000 },
        ],
        perIpLockoutSteps: opts?.perIpSteps ?? [
          { threshold: 10, durationMs: 60_000 },
        ],
      },
      urlGuardOptions: {
        fetchImpl: async () =>
          new Response(new Uint8Array(sdfz), { status: 200 }),
        lookup: async () => [{ address: '93.184.216.34', family: 4 }],
      },
      matchController: {
        startMatch: async () => {},
        stopMatch: async () => {},
      },
    });
    await new Promise<void>((resolve) => {
      app.server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = app.server.address() as { port: number };
    cleanups.push(() => app.close());
    return {
      app,
      baseUrl: `http://127.0.0.1:${addr.port}`,
      wsBaseUrl: `ws://127.0.0.1:${addr.port}`,
    };
  }

  it('blocks unauthenticated multipart uploads BEFORE multer parses size limits or fields', async () => {
    const { baseUrl } = await startHardenedServer({ maxUploadBytes: 64 });

    // Oversized multipart upload (2048 bytes > 64 byte limit) WITHOUT host auth
    // MUST return 401 UNAUTHORIZED (not 413 LIMIT_FILE_SIZE from multer!), proving
    // multer never parsed the unauthenticated upload.
    const form = new FormData();
    form.append('hostSecret', 'vault-secret-123'); // multipart body secret must NOT bypass pre-upload auth!
    form.append('passcode', 'abc');
    form.append(
      'replay',
      new Blob([Buffer.alloc(2048, 0x41)], { type: 'application/octet-stream' }),
      'probe.sdfz',
    );

    const res = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      body: form,
    });
    expect(res.status).toBe(401);
    const body = (await res.json()) as { error: string };
    expect(body.error).toBe('UNAUTHORIZED');

    // Security headers present
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('x-frame-options')).toBe('DENY');
    expect(res.headers.get('x-powered-by')).toBeNull();
    expect(res.headers.get('content-security-policy')).toContain("default-src 'self'");
  });

  it('supports cookie-based host sign-in, gates /downloads behind auth, and allows room members to download launcher', async () => {
    const tmpDist = fs.mkdtempSync(path.join(os.tmpdir(), 'within-reason-sec-dl-'));
    cleanups.push(async () => {
      fs.rmSync(tmpDist, { recursive: true, force: true });
    });
    const winBytes = Buffer.from('MZ-win-launcher');
    fs.writeFileSync(
      path.join(tmpDist, 'within-reason-launcher-windows-amd64.exe'),
      winBytes,
    );

    const { baseUrl } = await startHardenedServer({ launcherDistDir: tmpDist });

    // Unauthenticated status
    const status0 = await fetch(`${baseUrl}/api/auth/status`);
    expect(status0.status).toBe(200);
    expect(await status0.json()).toEqual({
      authenticated: false,
      role: 'none',
      showLightweightLauncher: false,
      downloadsUnlocked: false,
      roomMemberships: {},
    });

    // Unauthenticated download blocked -> 401
    const dlUnauth = await fetch(
      `${baseUrl}/downloads/within-reason-launcher-windows-amd64.exe`,
    );
    expect(dlUnauth.status).toBe(401);

    // Host signs in via POST /api/auth/host -> sets HttpOnly cookie
    const loginRes = await fetch(`${baseUrl}/api/auth/host`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-forwarded-proto': 'https',
      },
      body: JSON.stringify({ hostSecret: 'vault-secret-123' }),
    });
    expect(loginRes.status).toBe(200);
    const setCookieRaw = loginRes.headers.get('set-cookie') ?? '';
    expect(setCookieRaw).toContain('HttpOnly');
    expect(setCookieRaw).toContain('SameSite=Lax');
    expect(setCookieRaw).toContain('Secure');
    const hostCookie = extractCookieHeader(loginRes);

    // Authenticated status reports host
    const statusHost = await fetch(`${baseUrl}/api/auth/status`, {
      headers: { cookie: hostCookie },
    });
    expect(await statusHost.json()).toEqual({
      authenticated: true,
      role: 'host',
      showLightweightLauncher: false,
      downloadsUnlocked: true,
      roomMemberships: {},
    });

    // Host cookie allows multipart upload WITHOUT X-Host-Secret header
    const form = new FormData();
    form.append('passcode', 'friends-pass');
    form.append(
      'replay',
      new Blob([new Uint8Array(buildMinimalSdfz())], {
        type: 'application/octet-stream',
      }),
      'match.sdfz',
    );
    const createRes = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: { cookie: hostCookie },
      body: form,
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { roomId: string };

    // Host cookie unlocks /downloads
    const dlHost = await fetch(
      `${baseUrl}/downloads/within-reason-launcher-windows-amd64.exe`,
      { headers: { cookie: hostCookie } },
    );
    expect(dlHost.status).toBe(200);
    expect(Buffer.from(await dlHost.arrayBuffer()).equals(winBytes)).toBe(true);

    // Friend joins room with passcode -> receives room session cookie -> unlocks /downloads
    const joinRes = await fetch(`${baseUrl}/api/rooms/${created.roomId}/join`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ passcode: 'friends-pass', displayName: 'Alice' }),
    });
    expect(joinRes.status).toBe(200);
    const memberCookie = extractCookieHeader(joinRes);

    const dlMember = await fetch(
      `${baseUrl}/downloads/within-reason-launcher-windows-amd64.exe`,
      { headers: { cookie: memberCookie } },
    );
    expect(dlMember.status).toBe(200);
    expect(Buffer.from(await dlMember.arrayBuffer()).equals(winBytes)).toBe(true);

    // /api/auth/status restores member roomMemberships from HttpOnly within_reason_browser cookie
    const statusMember = await fetch(`${baseUrl}/api/auth/status`, {
      headers: { cookie: memberCookie },
    });
    const statusMemberJson = (await statusMember.json()) as {
      authenticated: boolean;
      role: string;
      downloadsUnlocked: boolean;
      roomMemberships: Record<
        string,
        {
          roomId: string;
          memberId: string;
          displayName: string;
          isHost: boolean;
          isEditor: boolean;
          expiresAt: string;
        }
      >;
    };
    expect(statusMemberJson.authenticated).toBe(true);
    expect(statusMemberJson.role).toBe('none');
    expect(statusMemberJson.downloadsUnlocked).toBe(true);
    expect(statusMemberJson.roomMemberships[created.roomId]?.roomId).toBe(
      created.roomId,
    );
    expect(statusMemberJson.roomMemberships[created.roomId]?.displayName).toBe(
      'Alice',
    );
    expect(statusMemberJson.roomMemberships[created.roomId]?.isHost).toBe(false);
    expect(statusMemberJson.roomMemberships[created.roomId]?.isEditor).toBe(
      false,
    );

    // POST /api/auth/leave-room clears legacy within_reason_room (preserving host & browser cookies)
    const leaveRoomRes = await fetch(`${baseUrl}/api/auth/leave-room`, {
      method: 'POST',
      headers: { cookie: `${hostCookie}; ${memberCookie}` },
    });
    expect(leaveRoomRes.status).toBe(200);
    const leaveSetCookie = leaveRoomRes.headers.get('set-cookie') ?? '';
    expect(leaveSetCookie).toContain('within_reason_room=');
    expect(leaveSetCookie).toContain('Max-Age=0');
    expect(leaveSetCookie).not.toContain('within_reason_host=');
    expect(leaveSetCookie).not.toContain('within_reason_browser=');

    // Logout clears ONLY within_reason_host (preserving within_reason_browser memberships)
    const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { cookie: `${hostCookie}; ${memberCookie}` },
    });
    expect(logoutRes.status).toBe(200);
    const logoutSetCookie = logoutRes.headers.get('set-cookie') ?? '';
    expect(logoutSetCookie).toContain('within_reason_host=');
    expect(logoutSetCookie).toContain('Max-Age=0');
    expect(logoutSetCookie).not.toContain('within_reason_browser=');
  });

  it('applies instance-wide failed-password rate limit across distinct X-Forwarded-For IPs and endpoints', async () => {
    const { baseUrl, wsBaseUrl } = await startHardenedServer({
      globalSteps: [{ threshold: 4, durationMs: 30_000 }],
      perIpSteps: [{ threshold: 10, durationMs: 60_000 }],
    });

    // 3 failed attempts from 3 different IPs across host login, upload, and room join
    const r1 = await fetch(`${baseUrl}/api/auth/host`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-forwarded-for': '198.51.100.10',
      },
      body: JSON.stringify({ hostSecret: 'guess-1' }),
    });
    expect(r1.status).toBe(401);

    const r2 = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-forwarded-for': '198.51.100.11',
        'x-host-secret': 'guess-2',
      },
      body: JSON.stringify({ replayUrl: 'https://example.com/a.sdfz', passcode: 'x' }),
    });
    expect(r2.status).toBe(401);

    const r3 = await fetch(`${baseUrl}/api/rooms/nonexistent/join`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-forwarded-for': '198.51.100.12',
      },
      body: JSON.stringify({ passcode: 'guess-3', displayName: 'Bot' }),
    });
    expect(r3.status).toBe(404);

    // 4th failed attempt from a 4th IP triggers instance-wide 429 lockout
    const r4 = await fetch(`${baseUrl}/api/auth/host`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-forwarded-for': '198.51.100.13',
      },
      body: JSON.stringify({ hostSecret: 'guess-4' }),
    });
    expect(r4.status).toBe(429);
    expect(Number(r4.headers.get('retry-after'))).toBeGreaterThanOrEqual(1);

    // Even a 5th IP with the CORRECT host secret is locked out until Retry-After expires!
    const r5 = await fetch(`${baseUrl}/api/auth/host`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-forwarded-for': '203.0.113.55',
      },
      body: JSON.stringify({ hostSecret: 'vault-secret-123' }),
    });
    expect(r5.status).toBe(429);

    // WebSocket upgrade from a 6th IP is also rejected with 429 during global lockout
    const wsStatus = await new Promise<number>((resolve, reject) => {
      const ws = new WebSocket(`${wsBaseUrl}/ws?room=foo&token=bar`, {
        headers: { 'x-forwarded-for': '203.0.113.56' },
      });
      ws.once('unexpected-response', (_req, res: http.IncomingMessage) => {
        resolve(res.statusCode ?? 0);
      });
      ws.once('open', () => {
        ws.close();
        resolve(101);
      });
      ws.once('error', (err) => {
        // unexpected-response fires before error on status mismatch
        reject(err);
      });
    });
    expect(wsStatus).toBe(429);
  });

  it('never triggers 429 lockout on 25+ stale 401 requests to passive read/asset/WS endpoints while still rate-limiting credential guessing', async () => {
    const { baseUrl, wsBaseUrl } = await startHardenedServer({
      globalSteps: [{ threshold: 4, durationMs: 30_000 }],
      perIpSteps: [{ threshold: 5, durationMs: 60_000 }],
    });

    const probeWsUnauthorized = (): Promise<number> =>
      new Promise((resolve, reject) => {
        const ws = new WebSocket(`${wsBaseUrl}/ws?room=stale&token=old`, {
          headers: { 'x-forwarded-for': '198.51.100.77' },
        });
        ws.once('unexpected-response', (_req, res: http.IncomingMessage) => {
          resolve(res.statusCode ?? 0);
        });
        ws.once('open', () => {
          ws.close();
          resolve(101);
        });
        ws.once('error', reject);
      });

    // 28 stale 401 requests from the same IP (well above global=4 and perIp=5 thresholds)
    for (let i = 0; i < 7; i++) {
      const rRoom = await fetch(`${baseUrl}/api/rooms/stale`, {
        headers: {
          'x-forwarded-for': '198.51.100.77',
          authorization: 'Bearer stale-token',
        },
      });
      expect(rRoom.status).toBe(401);

      const rCatalog = await fetch(`${baseUrl}/api/catalog/maps`, {
        headers: {
          'x-forwarded-for': '198.51.100.77',
          cookie: 'within_reason_room=stale.cookie',
        },
      });
      expect(rCatalog.status).toBe(401);

      const rDownload = await fetch(
        `${baseUrl}/downloads/within-reason-launcher-windows-amd64.exe`,
        {
          headers: {
            'x-forwarded-for': '198.51.100.77',
            cookie: 'within_reason_host=stale.cookie',
          },
        },
      );
      expect(rDownload.status).toBe(401);

      const wsStatus = await probeWsUnauthorized();
      expect(wsStatus).toBe(401);
    }

    // Valid host sign-in still succeeds (not locked out)
    const okLogin = await fetch(`${baseUrl}/api/auth/host`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-forwarded-for': '198.51.100.77',
      },
      body: JSON.stringify({ hostSecret: 'vault-secret-123' }),
    });
    expect(okLogin.status).toBe(200);

    // Credential guessing on /api/auth/host + /api/rooms/:id/join still triggers 429
    for (let i = 0; i < 2; i++) {
      const badHost = await fetch(`${baseUrl}/api/auth/host`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-forwarded-for': '198.51.100.88',
        },
        body: JSON.stringify({ hostSecret: `wrong-${i}` }),
      });
      expect(badHost.status).toBe(401);
    }
    const badJoin = await fetch(`${baseUrl}/api/rooms/missing/join`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-forwarded-for': '198.51.100.88',
      },
      body: JSON.stringify({ passcode: 'wrong', displayName: 'Tester' }),
    });
    expect(badJoin.status).toBe(404);

    const lockedOut = await fetch(`${baseUrl}/api/auth/host`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-forwarded-for': '198.51.100.88',
      },
      body: JSON.stringify({ hostSecret: 'wrong-final' }),
    });
    expect(lockedOut.status).toBe(429);
  });
});
