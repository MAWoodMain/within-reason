import { createHash } from 'node:crypto';
import type http from 'node:http';
import type { NextFunction, Request, Response } from 'express';
import { isMatchStatusActive, type BrowserRoomMembershipSummary } from '@within-reason/shared';

import { timingSafeEqualStrings, type RoomManager } from '../rooms/roomManager.js';
import { AccountError, type Accounts } from '../security/accounts.js';
import { AuthRateLimiter } from '../security/authRateLimiter.js';
import type { BrowserSessionStore } from '../security/browserSessionStore.js';
import {
  BROWSER_SESSION_COOKIE,
  parseCookies,
  ROOM_SESSION_COOKIE,
  SessionCookieSigner,
} from '../security/sessionCookie.js';
import type { ServerAppOptions } from './contracts.js';

export function isValidHostSecret(expected: string, provided: unknown): boolean {
  return typeof provided === 'string' && timingSafeEqualStrings(expected, provided);
}

function extractToken(req: Request): string {
  const queryToken = req.query.token;
  if (typeof queryToken === 'string' && queryToken.length > 0) {
    return queryToken;
  }
  const authHeader = req.header('authorization');
  if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
    return authHeader.slice(7).trim();
  }
  return '';
}

export function resolveAdminCredentials(options: ServerAppOptions) {
  if (!options.hostSecret || options.hostSecret.length === 0) {
    throw new Error('ServerAppOptions.hostSecret must be non-empty');
  }

  const adminToken = (
    options.adminToken !== undefined
      ? options.adminToken
      : (process.env.WITHIN_REASON_ADMIN_TOKEN ?? '')
  ).trim();

  const diagnosticsToken = (
    options.diagnosticsToken ??
    process.env.WITHIN_REASON_DIAGNOSTICS_TOKEN ??
    ''
  ).trim();
  const diagnosticsDetailToken = (
    options.diagnosticsDetailToken ??
    process.env.WITHIN_REASON_DIAGNOSTICS_DETAIL_TOKEN ??
    ''
  ).trim();
  const reserved = new Set([adminToken, options.hostSecret.trim()]);
  for (const key of [diagnosticsToken, diagnosticsDetailToken]) {
    if (!key) continue;
    if (key.length < 32 || /\s/.test(key) || reserved.has(key)) {
      throw new Error(
        'Use a separate random diagnostics token of at least 32 characters for each scope',
      );
    }
    reserved.add(key);
  }
  const strategyToken = (options.strategyToken ?? process.env.WITHIN_REASON_STRATEGY_TOKEN ?? '').trim();
  const replayImportToken = (options.replayImportToken ?? process.env.WITHIN_REASON_REPLAY_IMPORT_TOKEN ?? '').trim();
  for (const key of [strategyToken, replayImportToken]) {
    if (!key) continue;
    if (!/^[!-~]{32,}$/.test(key) || reserved.has(key)) {
      throw new Error('Use separate random strategy and replay import tokens of at least 32 characters');
    }
    reserved.add(key);
  }
  const campaignReviewKeySha256 = (
    options.campaignReviewKeySha256 ?? process.env.WITHIN_REASON_CAMPAIGN_REVIEW_KEY_SHA256 ?? ''
  ).trim();
  if (campaignReviewKeySha256 && (!/^[a-f0-9]{64}$/.test(campaignReviewKeySha256) ||
      [...reserved].some(key => key === campaignReviewKeySha256 ||
        createHash('sha256').update(key).digest('hex') === campaignReviewKeySha256))) {
    throw new Error('Use the SHA-256 digest of a separate random campaign review key');
  }
  return { adminToken, diagnosticsToken, diagnosticsDetailToken, campaignReviewKeySha256, strategyToken, replayImportToken };
}

interface AccessOptions {
  options: Pick<ServerAppOptions, 'hostSecret' | 'authRateLimiterOptions'>;
  now: () => number;
  accounts?: Accounts;
  roomManager: RoomManager;
  browserSessionStore: BrowserSessionStore;
  closingRooms: ReadonlySet<string>;
  trustProxy: boolean | number;
}

export function createRequestAccess({
  options,
  now,
  accounts,
  roomManager,
  browserSessionStore,
  closingRooms,
  trustProxy,
}: AccessOptions) {
  const authRateLimiter = new AuthRateLimiter(options.authRateLimiterOptions);
  const sessionSigner = new SessionCookieSigner(options.hostSecret, { now });

  const getClientIp = (req: Request): string => req.ip || req.socket.remoteAddress || 'unknown';

  const getUpgradeClientIp = (req: http.IncomingMessage): string => {
    if (trustProxy !== false) {
      const xff = req.headers['x-forwarded-for'];
      if (typeof xff === 'string' && xff.trim().length > 0) {
        const parts = xff
          .split(',')
          .map((p) => p.trim())
          .filter(Boolean);
        if (parts.length > 0) {
          return parts[0];
        }
      }
    }
    return req.socket.remoteAddress || 'unknown';
  };

  const sendRateLimited = (
    res: Response,
    retryAfterSeconds: number,
    closeConnection = false,
  ): void => {
    res.setHeader('Retry-After', String(retryAfterSeconds));
    if (closeConnection) {
      res.setHeader('Connection', 'close');
    }
    res.status(429).json({
      error: 'RATE_LIMITED',
      message: `Too many failed authentication attempts. Try again in ${retryAfterSeconds}s.`,
      retryAfterSeconds,
    });
  };

  const sendUnauthorized = (
    res: Response,
    message: string,
    statusCode = 401,
    errorCode = 'UNAUTHORIZED',
  ): void => {
    res.status(statusCode).json({
      error: errorCode,
      message,
    });
  };

  const failAuth = async (
    req: Request,
    res: Response,
    statusCode: number,
    errorCode: string,
    message: string,
    closeConnection = false,
  ): Promise<void> => {
    const ip = getClientIp(req);
    const postCheck = authRateLimiter.recordFailure(ip);
    await authRateLimiter.delayFailure();
    if (!postCheck.allowed) {
      sendRateLimited(res, postCheck.retryAfterSeconds, closeConnection);
      return;
    }
    if (closeConnection) {
      res.setHeader('Connection', 'close');
    }
    res.status(statusCode).json({
      error: errorCode,
      message,
    });
  };

  const clearLegacyRoomCookieIfPresent = (req: Request, res: Response): void => {
    const cookies = parseCookies(req.headers.cookie);
    if (cookies.has(ROOM_SESSION_COOKIE)) {
      sessionSigner.clearLegacyRoomCookie(req, res);
    }
  };

  const getBrowserSessionIdFromHeader = (cookieHeader: string | undefined): string | null => {
    const cookies = parseCookies(cookieHeader);
    const payload = sessionSigner.verify(cookies.get(BROWSER_SESSION_COOKIE));
    return payload?.role === 'browser' ? payload.sessionId : null;
  };

  const getValidBrowserMemberships = (
    req: Request,
  ): Record<string, BrowserRoomMembershipSummary> => {
    const sessionId = sessionSigner.getBrowserSessionId(req);
    if (!sessionId) {
      return {};
    }
    const stored = browserSessionStore.listMemberships(sessionId);
    const result: Record<string, BrowserRoomMembershipSummary> = {};
    for (const entry of stored) {
      if (accounts && !accounts.owner(entry.roomId, entry.memberId, req)) continue;
      const auth = roomManager.authenticateMember(entry.roomId, entry.token);
      if (!auth) {
        browserSessionStore.removeMembership(sessionId, entry.roomId);
        continue;
      }
      result[entry.roomId] = {
        roomId: entry.roomId,
        memberId: auth.memberId,
        displayName: auth.displayName,
        isHost: auth.isHost,
        isEditor: auth.isEditor,
        expiresAt: new Date(auth.expiresAt).toISOString(),
      };
    }
    return result;
  };

  const resolveRoomMemberAuth = (
    req: Request,
    roomId: string,
  ): {
    token: string;
    memberId: string;
    isHost: boolean;
    isEditor: boolean;
    displayName: string;
    expiresAt: number;
    sessionId: string | null;
  } | null => {
    const explicitToken = extractToken(req);
    if (explicitToken.length > 0) {
      const auth = roomManager.authenticateMember(roomId, explicitToken);
      const launcher =
        req.method === 'GET' &&
        /^\/api\/rooms\/[^/]+\/(?:launch$|maps\/|mutators\/)/.test(req.path);
      if (
        !auth ||
        (accounts && !accounts.owner(roomId, auth.memberId, launcher ? undefined : req))
      ) {
        return null;
      }
      return {
        token: explicitToken,
        ...auth,
        sessionId: sessionSigner.getBrowserSessionId(req),
      };
    }
    const sessionId = sessionSigner.getBrowserSessionId(req);
    if (!sessionId) {
      return null;
    }
    const membership = browserSessionStore.getMembership(sessionId, roomId);
    if (!membership || (accounts && !accounts.owner(roomId, membership.memberId, req))) {
      return null;
    }
    const auth = roomManager.authenticateMember(roomId, membership.token);
    if (!auth) {
      browserSessionStore.removeMembership(sessionId, roomId);
      return null;
    }
    return {
      token: membership.token,
      ...auth,
      sessionId,
    };
  };

  const hasHostAuthHeaderOrCookie = (req: Request): boolean => {
    const headerSecret = req.header('x-host-secret');
    if (headerSecret !== undefined) {
      return isValidHostSecret(options.hostSecret, headerSecret);
    }
    return sessionSigner.hasValidHostCookie(req);
  };

  const hasAnyAuthenticatedDownloadAccess = (req: Request): boolean => {
    if (accounts) return !!accounts.current(req);
    if (hasHostAuthHeaderOrCookie(req)) {
      return true;
    }
    const sessionId = sessionSigner.getBrowserSessionId(req);
    if (sessionId) {
      const memberships = browserSessionStore.listMemberships(sessionId);
      for (const entry of memberships) {
        if (roomManager.authenticateMember(entry.roomId, entry.token)) {
          return true;
        }
        browserSessionStore.removeMembership(sessionId, entry.roomId);
      }
    }
    const token = extractToken(req);
    if (token.length > 0) {
      const explicitRoom =
        typeof req.query.room === 'string' && req.query.room.length > 0 ? req.query.room : '';
      if (explicitRoom && roomManager.authenticateMember(explicitRoom, token)) {
        return true;
      }
    }
    return false;
  };

  const requireAnyAuthenticatedAccess = (req: Request, res: Response): boolean => {
    if (!hasAnyAuthenticatedDownloadAccess(req)) {
      sendUnauthorized(res, 'Sign in as host or join a room to access catalog data');
      return false;
    }
    return true;
  };

  // Recheck after asynchronous map lookups, replay downloads or parsing.
  function verifiedHostName(req: Request, legacyName?: string) {
    if (!accounts) return legacyName;
    const user = accounts.current(req);
    if (!user?.can_host) throw new AccountError(user ? 403 : 401, 'Hosting permission required.');
    if (accounts.privacy.required(user.id))
      throw new AccountError(428, 'Please acknowledge the updated privacy policy.');
    return user.name;
  }

  const requireHostAuthPreUpload = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    if (accounts) {
      verifiedHostName(req);
      next();
      return;
    }
    const ip = getClientIp(req);
    const isMultipart = Boolean(req.is('multipart/form-data'));
    const rateCheck = authRateLimiter.check(ip);
    if (!rateCheck.allowed) {
      sendRateLimited(res, rateCheck.retryAfterSeconds, isMultipart);
      return;
    }

    const headerSecret = req.header('x-host-secret');
    let authorized = false;
    if (headerSecret !== undefined) {
      authorized = isValidHostSecret(options.hostSecret, headerSecret);
    } else if (sessionSigner.hasValidHostCookie(req)) {
      authorized = true;
    } else if (!isMultipart && typeof req.body?.hostSecret === 'string') {
      // Allow JSON body hostSecret for programmatic clients; multipart uploads
      // MUST authenticate via cookie or X-Host-Secret BEFORE multer parses bytes.
      authorized = isValidHostSecret(options.hostSecret, req.body.hostSecret);
    }

    if (!authorized) {
      await failAuth(req, res, 401, 'UNAUTHORIZED', 'Invalid or missing host secret', isMultipart);
      return;
    }

    authRateLimiter.recordHostSuccess(ip);
    next();
  };

  const requireRoomEditorPreUpload = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    const roomId = String(req.params.id ?? '');
    // Let small requests drain without parsing them. An immediate close can
    // race the trailing multipart boundary and hide the response on Node 26.
    const closeUpload =
      req.is('multipart/form-data') && !(Number(req.headers['content-length']) <= 1024 * 1024);

    const memberAuth = resolveRoomMemberAuth(req, roomId);
    if (!memberAuth) {
      const sessionId = sessionSigner.getBrowserSessionId(req);
      const hasOtherMembership =
        extractToken(req).length === 0 &&
        sessionId !== null &&
        browserSessionStore.listMemberships(sessionId).length > 0;
      if (closeUpload) {
        res.setHeader('Connection', 'close');
      }
      if (hasOtherMembership) {
        res.status(403).json({
          error: 'FORBIDDEN',
          message: 'You do not have edit access to this room',
        });
      } else {
        res.status(401).json({
          error: 'UNAUTHORIZED',
          message: 'Valid room host or editor session required',
        });
      }
      return;
    }

    const role = roomManager.getMemberRole(roomId, memberAuth.memberId);
    if (!role || (!role.isHost && !role.isEditor)) {
      if (closeUpload) {
        res.setHeader('Connection', 'close');
      }
      res.status(403).json({
        error: 'FORBIDDEN',
        message: 'Only the room host or an editor can change the room replay',
      });
      return;
    }

    if (closingRooms.has(roomId)) {
      if (closeUpload) {
        res.setHeader('Connection', 'close');
      }
      res.status(409).json({
        error: 'ROOM_CLOSING',
        message: 'Lobby is currently closing',
      });
      return;
    }

    try {
      const currentState = roomManager.getRoomState(roomId);
      if (isMatchStatusActive(currentState.matchStatus)) {
        if (closeUpload) {
          res.setHeader('Connection', 'close');
        }
        res.status(409).json({
          error: 'MATCH_ACTIVE',
          message: 'Stop the active match before loading a new replay',
        });
        return;
      }
    } catch (err) {
      next(err);
      return;
    }

    res.locals.replayActorMemberId = memberAuth.memberId;
    next();
  };

  return {
    authRateLimiter,
    sessionSigner,
    getClientIp,
    getUpgradeClientIp,
    sendRateLimited,
    sendUnauthorized,
    failAuth,
    clearLegacyRoomCookieIfPresent,
    getBrowserSessionIdFromHeader,
    getValidBrowserMemberships,
    resolveRoomMemberAuth,
    hasAnyAuthenticatedDownloadAccess,
    requireAnyAuthenticatedAccess,
    verifiedHostName,
    requireHostAuthPreUpload,
    requireRoomEditorPreUpload,
  };
}
