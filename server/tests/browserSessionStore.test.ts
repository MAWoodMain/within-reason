import type { Request, Response } from 'express';
import { describe, expect, it } from 'vitest';

import {
  BrowserSessionStore,
  ROOM_ACCESS_MAX_AGE_MS,
} from '../src/security/browserSessionStore.js';
import {
  BROWSER_SESSION_COOKIE,
  HOST_SESSION_COOKIE,
  ROOM_SESSION_COOKIE,
  SessionCookieSigner,
  parseCookies,
} from '../src/security/sessionCookie.js';

function createMockRequest(options?: {
  cookieHeader?: string;
  secure?: boolean;
  forwardedProto?: string;
}): Request {
  const headers: Record<string, string | undefined> = {};
  if (options?.cookieHeader !== undefined) {
    headers.cookie = options.cookieHeader;
  }
  if (options?.forwardedProto !== undefined) {
    headers['x-forwarded-proto'] = options.forwardedProto;
  }
  return {
    headers,
    secure: options?.secure ?? false,
    header(name: string): string | undefined {
      return headers[name.toLowerCase()];
    },
  } as unknown as Request;
}

function createMockResponse(): {
  res: Response;
  setCookies: string[];
} {
  const setCookies: string[] = [];
  const res = {
    append(name: string, value: string | string[]) {
      if (name.toLowerCase() === 'set-cookie') {
        if (Array.isArray(value)) {
          setCookies.push(...value);
        } else {
          setCookies.push(value);
        }
      }
      return res;
    },
  } as unknown as Response;
  return { res, setCookies };
}

function extractCookieValue(setCookieHeader: string, cookieName: string): string | null {
  const parsed = parseCookies(setCookieHeader.split(';')[0]);
  return parsed.get(cookieName) ?? null;
}

describe('BrowserSessionStore', () => {
  it('generates 32-byte hex session IDs and isolates memberships per room under one session', () => {
    let now = 1_000_000;
    const store = new BrowserSessionStore({ now: () => now });

    const sessionId = store.createSessionId();
    const otherSessionId = store.createSessionId();
    expect(sessionId).toMatch(/^[0-9a-f]{64}$/);
    expect(otherSessionId).toMatch(/^[0-9a-f]{64}$/);
    expect(sessionId).not.toBe(otherSessionId);

    const memA = store.setMembership(sessionId, 'room-a', 'member-1', 'token-a');
    const memB = store.setMembership(sessionId, 'room-b', 'member-2', 'token-b');

    expect(memA).toEqual({
      roomId: 'room-a',
      memberId: 'member-1',
      token: 'token-a',
      authenticatedAt: 1_000_000,
      expiresAt: 1_000_000 + ROOM_ACCESS_MAX_AGE_MS,
    });
    expect(memB.roomId).toBe('room-b');

    expect(store.getMembership(sessionId, 'room-a')).toEqual(memA);
    expect(store.getMembership(sessionId, 'room-b')).toEqual(memB);
    expect(store.listMemberships(sessionId)).toHaveLength(2);

    // Leaving Room A leaves Room B intact
    store.removeMembership(sessionId, 'room-a');
    expect(store.getMembership(sessionId, 'room-a')).toBeNull();
    expect(store.getMembership(sessionId, 'room-b')).toEqual(memB);
    expect(store.listMemberships(sessionId)).toEqual([memB]);
  });

  it('enforces a strict non-renewing 24-hour deadline and prunes expired memberships', () => {
    let now = 1_700_000_000_000;
    const store = new BrowserSessionStore({ now: () => now });
    const sessionId = store.createSessionId();

    const authAt = now;
    const expectedExpiry = authAt + 24 * 60 * 60 * 1000;
    expect(ROOM_ACCESS_MAX_AGE_MS).toBe(24 * 60 * 60 * 1000);

    const created = store.setMembership(sessionId, 'room-a', 'member-1', 'tok-a');
    expect(created.authenticatedAt).toBe(authAt);
    expect(created.expiresAt).toBe(expectedExpiry);

    // 12 hours later: still valid, expiresAt unchanged
    now = authAt + 12 * 60 * 60 * 1000;
    const at12h = store.getMembership(sessionId, 'room-a');
    expect(at12h).not.toBeNull();
    expect(at12h?.expiresAt).toBe(expectedExpiry);

    // 23h59m later: still valid, expiresAt unchanged (never extended by reads)
    now = authAt + (23 * 60 + 59) * 60 * 1000;
    const at23h59m = store.getMembership(sessionId, 'room-a');
    expect(at23h59m).not.toBeNull();
    expect(at23h59m?.expiresAt).toBe(expectedExpiry);
    expect(store.listMemberships(sessionId)).toHaveLength(1);

    // Add Room B at 23h59m so we verify partial pruning in listMemberships
    const memB = store.setMembership(sessionId, 'room-b', 'member-2', 'tok-b');
    expect(memB.expiresAt).toBe(now + ROOM_ACCESS_MAX_AGE_MS);

    // 24h00m01s after Room A auth: Room A expires & is pruned, Room B survives
    now = authAt + 24 * 60 * 60 * 1000 + 1_000;
    expect(store.getMembership(sessionId, 'room-a')).toBeNull();
    expect(store.listMemberships(sessionId)).toEqual([memB]);

    // Exact boundary (now === expiresAt) also returns null and prunes
    const boundaryStore = new BrowserSessionStore({ now: () => now });
    const s2 = boundaryStore.createSessionId();
    const m2 = boundaryStore.setMembership(s2, 'room-c', 'm-c', 't-c');
    now = m2.expiresAt;
    expect(boundaryStore.getMembership(s2, 'room-c')).toBeNull();
    expect(boundaryStore.listMemberships(s2)).toEqual([]);
  });

  it('revokeMember removes only the kicked member in that room across all sessions without touching other rooms', () => {
    let now = 5_000_000;
    const store = new BrowserSessionStore({ now: () => now });

    const session1 = store.createSessionId();
    const session2 = store.createSessionId();
    const session3 = store.createSessionId();

    // session1 and session2 both hold member-kicked in room-a; session1 also holds room-b
    store.setMembership(session1, 'room-a', 'member-kicked', 'tok-1');
    store.setMembership(session2, 'room-a', 'member-kicked', 'tok-1');
    store.setMembership(session1, 'room-b', 'member-kicked', 'tok-b');

    // session3 holds a different member in room-a
    store.setMembership(session3, 'room-a', 'member-other', 'tok-other');

    store.revokeMember('room-a', 'member-kicked');

    expect(store.getMembership(session1, 'room-a')).toBeNull();
    expect(store.getMembership(session2, 'room-a')).toBeNull();
    expect(store.getMembership(session1, 'room-b')?.memberId).toBe('member-kicked');
    expect(store.getMembership(session3, 'room-a')?.memberId).toBe('member-other');
  });

  it('revokeRoom purges the closed room from all browser sessions without touching other rooms', () => {
    let now = 8_000_000;
    const store = new BrowserSessionStore({ now: () => now });

    const session1 = store.createSessionId();
    const session2 = store.createSessionId();

    store.setMembership(session1, 'room-closed', 'm-1', 't-1');
    store.setMembership(session1, 'room-open', 'm-2', 't-2');
    store.setMembership(session2, 'room-closed', 'm-3', 't-3');

    store.revokeRoom('room-closed');

    expect(store.getMembership(session1, 'room-closed')).toBeNull();
    expect(store.getMembership(session2, 'room-closed')).toBeNull();
    expect(store.getMembership(session1, 'room-open')?.memberId).toBe('m-2');
    expect(store.listMemberships(session2)).toEqual([]);
  });
});

describe('SessionCookieSigner multi-room & sliding host cookies', () => {
  it('sets, reads, and ensures signed HttpOnly browser session cookies and rejects tampering', () => {
    let now = 1_700_000_000_000;
    const signer = new SessionCookieSigner('super-secret-key', { now: () => now });
    const store = new BrowserSessionStore({ now: () => now });

    // Missing cookie -> getBrowserSessionId returns null
    const emptyReq = createMockRequest();
    expect(signer.getBrowserSessionId(emptyReq)).toBeNull();

    // ensureBrowserSessionId creates a session ID and sets HttpOnly/SameSite=Lax/Path=/ cookie
    const { res: resHttp, setCookies: httpCookies } = createMockResponse();
    const ensuredId = signer.ensureBrowserSessionId(emptyReq, resHttp, store);
    expect(ensuredId).toMatch(/^[0-9a-f]{64}$/);
    expect(httpCookies).toHaveLength(1);
    expect(httpCookies[0]).toContain(`${BROWSER_SESSION_COOKIE}=`);
    expect(httpCookies[0]).toContain('HttpOnly');
    expect(httpCookies[0]).toContain('SameSite=Lax');
    expect(httpCookies[0]).toContain('Path=/');
    expect(httpCookies[0]).not.toContain('Secure');

    // HTTPS sets Secure flag
    const httpsReq = createMockRequest({ forwardedProto: 'https' });
    const { res: resHttps, setCookies: httpsCookies } = createMockResponse();
    signer.setBrowserSessionCookie(httpsReq, resHttps, ensuredId);
    expect(httpsCookies).toHaveLength(1);
    expect(httpsCookies[0]).toContain('Secure');

    // Valid cookie is read back and ensureBrowserSessionId reuses it without re-setting Set-Cookie
    const cookieVal = extractCookieValue(httpCookies[0], BROWSER_SESSION_COOKIE)!;
    const authedReq = createMockRequest({
      cookieHeader: `${BROWSER_SESSION_COOKIE}=${encodeURIComponent(cookieVal)}`,
    });
    expect(signer.getBrowserSessionId(authedReq)).toBe(ensuredId);

    const { res: resReuse, setCookies: reuseCookies } = createMockResponse();
    expect(signer.ensureBrowserSessionId(authedReq, resReuse, store)).toBe(ensuredId);
    expect(reuseCookies).toHaveLength(0);

    // Tampered cookie is rejected
    const tamperedReq = createMockRequest({
      cookieHeader: `${BROWSER_SESSION_COOKIE}=${encodeURIComponent(`X${cookieVal}`)}`,
    });
    expect(signer.getBrowserSessionId(tamperedReq)).toBeNull();

    // Cookie signed by another secret is rejected
    const otherSigner = new SessionCookieSigner('different-secret', { now: () => now });
    expect(otherSigner.getBrowserSessionId(authedReq)).toBeNull();

    // A host cookie placed into within_reason_browser is rejected
    const hostToken = signer.sign({ role: 'host', exp: now + 60_000 });
    const wrongRoleReq = createMockRequest({
      cookieHeader: `${BROWSER_SESSION_COOKIE}=${encodeURIComponent(hostToken)}`,
    });
    expect(signer.getBrowserSessionId(wrongRoleReq)).toBeNull();
  });

  it('renewHostCookieIfValid renews valid host cookies with sliding TTL and ignores invalid ones', () => {
    let now = 1_700_000_000_000;
    const signer = new SessionCookieSigner('host-secret', { now: () => now });

    // Issue initial host cookie
    const { res: loginRes, setCookies: loginCookies } = createMockResponse();
    signer.setHostCookie(createMockRequest(), loginRes);
    const initialRaw = extractCookieValue(loginCookies[0], HOST_SESSION_COOKIE)!;
    const initialPayload = signer.verify(initialRaw);
    expect(initialPayload?.role).toBe('host');

    // Return visit 10 days later -> renewHostCookieIfValid returns true and extends exp
    now += 10 * 24 * 60 * 60 * 1000;
    const returnReq = createMockRequest({
      cookieHeader: `${HOST_SESSION_COOKIE}=${encodeURIComponent(initialRaw)}`,
    });
    const { res: returnRes, setCookies: returnCookies } = createMockResponse();
    expect(signer.renewHostCookieIfValid(returnReq, returnRes)).toBe(true);
    expect(returnCookies).toHaveLength(1);
    expect(returnCookies[0]).toContain(`${HOST_SESSION_COOKIE}=`);
    const renewedRaw = extractCookieValue(returnCookies[0], HOST_SESSION_COOKIE)!;
    const renewedPayload = signer.verify(renewedRaw);
    expect(renewedPayload?.role).toBe('host');
    expect(renewedPayload!.exp).toBeGreaterThan(initialPayload!.exp);

    // Invalid / missing host cookie -> returns false and writes no Set-Cookie
    const { res: invalidRes, setCookies: invalidCookies } = createMockResponse();
    expect(
      signer.renewHostCookieIfValid(
        createMockRequest({ cookieHeader: `${HOST_SESSION_COOKIE}=tampered` }),
        invalidRes,
      ),
    ).toBe(false);
    expect(invalidCookies).toHaveLength(0);
  });

  it('clearHostCookie clears only within_reason_host without clearing within_reason_browser, and clearLegacyRoomCookie expires within_reason_room', () => {
    const signer = new SessionCookieSigner('host-secret');

    const { res: hostClearRes, setCookies: hostClearCookies } = createMockResponse();
    signer.clearHostCookie(createMockRequest(), hostClearRes);
    expect(hostClearCookies).toHaveLength(1);
    expect(hostClearCookies[0]).toContain(`${HOST_SESSION_COOKIE}=`);
    expect(hostClearCookies[0]).toContain('Max-Age=0');
    expect(hostClearCookies[0]).not.toContain(BROWSER_SESSION_COOKIE);

    const { res: legacyClearRes, setCookies: legacyClearCookies } = createMockResponse();
    signer.clearLegacyRoomCookie(createMockRequest(), legacyClearRes);
    expect(legacyClearCookies).toHaveLength(1);
    expect(legacyClearCookies[0]).toContain(`${ROOM_SESSION_COOKIE}=`);
    expect(legacyClearCookies[0]).toContain('Max-Age=0');
  });
});
