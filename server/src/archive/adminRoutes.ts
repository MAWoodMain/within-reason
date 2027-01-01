import { checkForward } from '../orchestrator/portCheck.js';
import { portPoolError } from '@within-reason/shared';
import { cacheHandler, type MapCache } from '../orchestrator/mapCache.js';
import { accessList } from '../monitor/access.js';
import { registerAgentRoutes } from '../routes/agents.js';
import { campaignDiagnostics } from './campaignDiagnostics.js';
import { historyReview } from '../metrics/historyReview.js';
import { diagnosticsRouter } from './diagnostics.js';
import { createVersionCheck } from './deploymentVersion.js';
import type { Accounts } from '../security/accounts.js';
import { MetricsQueries, validQuery, type Query } from '../metrics/queries.js';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import express, {
  type Express,
  type NextFunction,
  type Request,
  type Response,
} from 'express';

import { CUSTOM_GAME_MODES, isCustomGameMode } from '@within-reason/shared';
import type {
  AdminLiveRoomSummary,
  AdminLiveRoomsResponse,
  AdminMatchesQuery,
  CustomGameMode,
  MatchInterviewDifficulty,
  MatchInterviewSubmission,
  MatchPatchRequest,
  RoomState,
  ServerWsMessage,
} from '@within-reason/shared';

import {
  type MatchArchiveFileKind,
  MatchArchiveService,
  sanitizeMatchId,
} from './matchArchiveService.js';
import type { MatchRuntimeInfo } from '../orchestrator/matchRunner.js';
import type { ServerPool } from '../orchestrator/serverPool.js';
import { RoomManager } from '../rooms/roomManager.js';
import { AuthRateLimiter } from '../security/authRateLimiter.js';
import type { BrowserSessionStore } from '../security/browserSessionStore.js';
import {
  isRequestSecure,
  parseCookies,
  SessionCookieSigner,
} from '../security/sessionCookie.js';

export const ADMIN_SESSION_COOKIE = 'within_reason_admin';
const ADMIN_COOKIE_TTL_SECONDS = 12 * 60 * 60; // 12 hours
const INTERVIEW_WINDOW_MS = 15 * 60 * 1000; // 15 minutes

const MAX_PATCH_ADMIN_NOTES_CHARS = 4000;
const MAX_PATCH_TAGS_COUNT = 20;
const MAX_TAG_CHARS = 64;
const MAX_INTERVIEW_PICKS_COUNT = 20;
const MAX_INTERVIEW_PICK_CHARS = 80;
const MAX_INTERVIEW_TAGS_COUNT = 20;
const MAX_INTERVIEW_ANNOTATIONS_COUNT = 50;
const MAX_INTERVIEW_ANNOTATION_KEY_CHARS = 128;
const MAX_INTERVIEW_ANNOTATION_CHARS = 1000;
const MAX_INTERVIEW_FREE_TEXT_CHARS = 4000;
const FORBIDDEN_RECORD_KEYS = new Set([
  '__proto__',
  'constructor',
  'prototype',
]);
const MAX_LIST_LIMIT = 200;
const DEFAULT_LIST_LIMIT = 50;
const DEFAULT_ANALYTICS_DAYS = 14;
const MAX_ANALYTICS_DAYS = 365;

const VALID_DIFFICULTIES = new Set<MatchInterviewDifficulty>([
  'too_easy',
  'just_right',
  'too_hard',
]);

export interface AdminRoutesDeps {
  presetStore?: import('../catalog/index.js').PresetStore;
  replayAnalysis?: express.Router;
  mapCache?: MapCache;
  metrics?: import('../metrics/userMetricsService.js').UserMetricsService;
  workerPool?: Pick<import('../games/controller.js').GameController, 'poolSnapshot' | 'fence' | 'directorGames' | 'direct'>;
  performance?: () => import('@within-reason/shared').InfrastructureStatus['performance'];
  workers?: () => import('@within-reason/shared').InfrastructureStatus['workers'];
  resilience?: import('../orchestrator/resilience.js').Resilience;
  infrastructure: import('../orchestrator/infrastructure.js').Infrastructure;
  maintenance: import('express').RequestHandler;
  adminToken: string;
  diagnosticsToken?: string;
  diagnosticsDetailToken?: string;
  campaignReviewKeySha256?: string;
  accounts?: Accounts;
  closeInvalidSessions?: () => void;
  matchArchiveService: MatchArchiveService;
  roomManager: RoomManager;
  authRateLimiter: AuthRateLimiter;
  sessionSigner: SessionCookieSigner;
  browserSessionStore: BrowserSessionStore;
  serverPool: ServerPool;
  getMatchRuntimeInfo: (roomId: string) => MatchRuntimeInfo | null;
  adminStopRoomMatch: (roomId: string) => Promise<void>;
  adminCloseRoom: (roomId: string) => Promise<boolean>;
  now?: () => number;
  getClientIp: (req: Request) => string;
  broadcastToRoom: (roomId: string, msg: ServerWsMessage) => void;
}

class ValidationError extends Error {
  readonly code: string;
  readonly statusCode: number;

  constructor(code: string, message: string, statusCode = 400) {
    super(message);
    this.code = code;
    this.statusCode = statusCode;
  }
}

interface AdminCookiePayload {
  role: 'admin';
  exp: number;
}

function timingSafeEqualToken(expected: string, candidate: string): boolean {
  const a = crypto.createHash('sha256').update(expected, 'utf8').digest();
  const b = crypto.createHash('sha256').update(candidate, 'utf8').digest();
  return crypto.timingSafeEqual(a, b);
}

function createAdminCookieSigner(adminToken: string) {
  const key = crypto
    .createHmac('sha256', adminToken)
    .update('within-reason:admin-cookie:v1')
    .digest();

  const sign = (ttlSeconds = ADMIN_COOKIE_TTL_SECONDS): string => {
    const payload: AdminCookiePayload = {
      role: 'admin',
      exp: Date.now() + ttlSeconds * 1000,
    };
    const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString(
      'base64url',
    );
    const sig = crypto
      .createHmac('sha256', key)
      .update(encoded)
      .digest('base64url');
    return `${encoded}.${sig}`;
  };

  const verify = (rawValue: string | undefined): AdminCookiePayload | null => {
    if (!rawValue) return null;
    const dotIdx = rawValue.indexOf('.');
    if (dotIdx <= 0 || dotIdx !== rawValue.lastIndexOf('.')) {
      return null;
    }
    const encoded = rawValue.slice(0, dotIdx);
    const providedSig = rawValue.slice(dotIdx + 1);
    const expectedSig = crypto
      .createHmac('sha256', key)
      .update(encoded)
      .digest('base64url');

    const a = Buffer.from(providedSig, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return null;
    }

    try {
      const parsed = JSON.parse(
        Buffer.from(encoded, 'base64url').toString('utf8'),
      ) as Partial<AdminCookiePayload>;
      if (
        parsed.role === 'admin' &&
        typeof parsed.exp === 'number' &&
        parsed.exp > Date.now()
      ) {
        return { role: 'admin', exp: parsed.exp };
      }
      return null;
    } catch {
      return null;
    }
  };

  const appendCookie = (
    req: Request,
    res: Response,
    value: string,
    maxAgeSeconds: number,
  ): void => {
    const parts = [
      `${ADMIN_SESSION_COOKIE}=${encodeURIComponent(value)}`,
      'Path=/api/admin',
      'HttpOnly',
      'SameSite=Strict',
      `Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`,
    ];
    if (isRequestSecure(req)) {
      parts.push('Secure');
    }
    res.append('Set-Cookie', parts.join('; '));
  };

  return {
    setCookie(req: Request, res: Response): void {
      appendCookie(req, res, sign(), ADMIN_COOKIE_TTL_SECONDS);
    },
    clearCookie(req: Request, res: Response): void {
      appendCookie(req, res, '', 0);
    },
    verifyRequestCookie(req: Request): { present: boolean; valid: boolean } {
      const cookies = parseCookies(req.headers.cookie);
      const raw = cookies.get(ADMIN_SESSION_COOKIE);
      if (raw === undefined) {
        return { present: false, valid: false };
      }
      return { present: true, valid: verify(raw) !== null };
    },
  };
}

function paramString(value: string | string[] | undefined): string {
  if (Array.isArray(value)) {
    return value[0] ?? '';
  }
  return typeof value === 'string' ? value : '';
}

function extractBearerHeader(req: Request): {
  present: boolean;
  token: string;
} {
  const authHeader = req.header('authorization');
  if (authHeader === undefined) {
    return { present: false, token: '' };
  }
  const match = /^bearer\s+(.+)$/i.exec(authHeader.trim());
  return { present: true, token: match ? match[1].trim() : '' };
}

function extractRoomToken(req: Request): string {
  const queryToken = req.query.token;
  if (typeof queryToken === 'string' && queryToken.length > 0) {
    return queryToken;
  }
  const bearer = extractBearerHeader(req);
  if (bearer.present && bearer.token.length > 0) {
    return bearer.token;
  }
  return '';
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseOptionalQueryString(
  raw: unknown,
  field: string,
): string | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw !== 'string') {
    throw new ValidationError('INVALID_QUERY', `Invalid query parameter: ${field}`);
  }
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function parseOptionalBoolQuery(
  raw: unknown,
  field: string,
): boolean | undefined {
  const str = parseOptionalQueryString(raw, field);
  if (str === undefined) return undefined;
  const lower = str.toLowerCase();
  if (lower === '1' || lower === 'true') return true;
  if (lower === '0' || lower === 'false') return false;
  throw new ValidationError(
    'INVALID_QUERY',
    `Invalid boolean query parameter '${field}'`,
  );
}

function parseOptionalIntQuery(
  raw: unknown,
  field: string,
  defaultValue: number,
  min: number,
  max: number,
): number {
  const str = parseOptionalQueryString(raw, field);
  if (str === undefined) return defaultValue;
  if (!/^-?\d+$/.test(str)) {
    throw new ValidationError(
      'INVALID_QUERY',
      `Query parameter '${field}' must be an integer`,
    );
  }
  const num = Number(str);
  if (!Number.isFinite(num)) {
    throw new ValidationError(
      'INVALID_QUERY',
      `Query parameter '${field}' must be a finite integer`,
    );
  }
  return Math.min(max, Math.max(min, Math.trunc(num)));
}

function parseMatchesQuery(req: Request): AdminMatchesQuery {
  const modeStr = parseOptionalQueryString(req.query.mode, 'mode');
  let mode: CustomGameMode | undefined;
  if (modeStr !== undefined) {
    if (!isCustomGameMode(modeStr)) {
      throw new ValidationError(
        'INVALID_QUERY',
        `Invalid mode '${modeStr}'; expected one of ${CUSTOM_GAME_MODES.join(', ')}`,
      );
    }
    mode = modeStr;
  }

  const since = parseOptionalQueryString(req.query.since, 'since');
  if (since !== undefined && !Number.isFinite(Date.parse(since))) {
    throw new ValidationError(
      'INVALID_QUERY',
      `Invalid ISO timestamp for 'since'`,
    );
  }

  return {
    mode,
    hasReports: parseOptionalBoolQuery(req.query.hasReports, 'hasReports'),
    hasErrors: parseOptionalBoolQuery(req.query.hasErrors, 'hasErrors'),
    pinned: parseOptionalBoolQuery(req.query.pinned, 'pinned'),
    map: parseOptionalQueryString(req.query.map, 'map'),
    since,
    limit: parseOptionalIntQuery(
      req.query.limit,
      'limit',
      DEFAULT_LIST_LIMIT,
      1,
      MAX_LIST_LIMIT,
    ),
    offset: parseOptionalIntQuery(
      req.query.offset,
      'offset',
      0,
      0,
      Number.MAX_SAFE_INTEGER,
    ),
  };
}

function parseStringArrayField(
  value: unknown,
  field: string,
  maxCount: number,
  maxItemChars: number,
): string[] {
  if (!Array.isArray(value) || value.some((v) => typeof v !== 'string')) {
    throw new ValidationError(
      'INVALID_BODY',
      `Field '${field}' must be an array of strings`,
    );
  }
  const out: string[] = [];
  for (const raw of value) {
    const trimmed = (raw as string).trim().slice(0, maxItemChars);
    if (trimmed.length > 0) {
      out.push(trimmed);
      if (out.length >= maxCount) break;
    }
  }
  return out;
}

function parseMatchPatchBody(body: unknown): MatchPatchRequest {
  if (!isPlainObject(body)) {
    throw new ValidationError('INVALID_BODY', 'Request body must be a JSON object');
  }
  const patch: MatchPatchRequest = {};
  if (body.pinned !== undefined) {
    if (typeof body.pinned !== 'boolean') {
      throw new ValidationError('INVALID_BODY', "Field 'pinned' must be a boolean");
    }
    patch.pinned = body.pinned;
  }
  if (body.adminNotes !== undefined) {
    if (typeof body.adminNotes !== 'string') {
      throw new ValidationError(
        'INVALID_BODY',
        "Field 'adminNotes' must be a string",
      );
    }
    patch.adminNotes = body.adminNotes.slice(0, MAX_PATCH_ADMIN_NOTES_CHARS);
  }
  if (body.tags !== undefined) {
    patch.tags = parseStringArrayField(
      body.tags,
      'tags',
      MAX_PATCH_TAGS_COUNT,
      MAX_TAG_CHARS,
    );
  }
  return patch;
}

function parseInterviewBody(
  body: unknown,
  matchId: string,
  playerName: string,
): MatchInterviewSubmission {
  if (!isPlainObject(body)) {
    throw new ValidationError('INVALID_BODY', 'Request body must be a JSON object');
  }

  const submission: MatchInterviewSubmission = {
    matchId,
    playerName,
    submittedAt: new Date().toISOString(),
  };

  if (body.funRating !== undefined) {
    if (
      typeof body.funRating !== 'number' ||
      !Number.isInteger(body.funRating) ||
      body.funRating < 1 ||
      body.funRating > 5
    ) {
      throw new ValidationError(
        'INVALID_BODY',
        "Field 'funRating' must be an integer between 1 and 5",
      );
    }
    submission.funRating = body.funRating;
  }

  if (body.difficulty !== undefined) {
    if (
      typeof body.difficulty !== 'string' ||
      !VALID_DIFFICULTIES.has(body.difficulty as MatchInterviewDifficulty)
    ) {
      throw new ValidationError(
        'INVALID_BODY',
        "Field 'difficulty' must be 'too_easy', 'just_right', or 'too_hard'",
      );
    }
    submission.difficulty = body.difficulty as MatchInterviewDifficulty;
  }

  if (body.weakPicks !== undefined) {
    submission.weakPicks = parseStringArrayField(
      body.weakPicks,
      'weakPicks',
      MAX_INTERVIEW_PICKS_COUNT,
      MAX_INTERVIEW_PICK_CHARS,
    );
  }

  if (body.strongPicks !== undefined) {
    submission.strongPicks = parseStringArrayField(
      body.strongPicks,
      'strongPicks',
      MAX_INTERVIEW_PICKS_COUNT,
      MAX_INTERVIEW_PICK_CHARS,
    );
  }

  if (body.unfairWave !== undefined) {
    if (body.unfairWave === null) {
      submission.unfairWave = null;
    } else if (
      typeof body.unfairWave === 'number' &&
      Number.isInteger(body.unfairWave) &&
      body.unfairWave >= 1 &&
      body.unfairWave <= 999
    ) {
      submission.unfairWave = body.unfairWave;
    } else {
      throw new ValidationError(
        'INVALID_BODY',
        "Field 'unfairWave' must be an integer between 1 and 999 or null",
      );
    }
  }

  if (body.tags !== undefined) {
    submission.tags = parseStringArrayField(
      body.tags,
      'tags',
      MAX_INTERVIEW_TAGS_COUNT,
      MAX_TAG_CHARS,
    );
  }

  if (body.reportAnnotations !== undefined) {
    if (!isPlainObject(body.reportAnnotations)) {
      throw new ValidationError(
        'INVALID_BODY',
        "Field 'reportAnnotations' must be an object mapping reportId to note string",
      );
    }
    const annotations: Record<string, string> = {};
    let count = 0;
    for (const [key, val] of Object.entries(body.reportAnnotations)) {
      if (typeof val !== 'string') {
        throw new ValidationError(
          'INVALID_BODY',
          `Annotation for report '${key}' must be a string`,
        );
      }
      const trimmedKey = key.trim().slice(0, MAX_INTERVIEW_ANNOTATION_KEY_CHARS);
      if (trimmedKey && !FORBIDDEN_RECORD_KEYS.has(trimmedKey)) {
        annotations[trimmedKey] = val.trim().slice(0, MAX_INTERVIEW_ANNOTATION_CHARS);
        count += 1;
        if (count >= MAX_INTERVIEW_ANNOTATIONS_COUNT) {
          break;
        }
      }
    }
    submission.reportAnnotations = annotations;
  }

  if (body.freeText !== undefined) {
    if (typeof body.freeText !== 'string') {
      throw new ValidationError(
        'INVALID_BODY',
        "Field 'freeText' must be a string",
      );
    }
    const trimmed = body.freeText.trim().slice(0, MAX_INTERVIEW_FREE_TEXT_CHARS);
    if (trimmed.length > 0) {
      submission.freeText = trimmed;
    }
  }

  return submission;
}

function getSafeMatchIdOrRespond(req: Request, res: Response): string | null {
  const safeId = sanitizeMatchId(paramString(req.params.matchId));
  if (!safeId) {
    res.status(400).json({
      error: 'INVALID_MATCH_ID',
      message: 'Invalid match ID',
    });
    return null;
  }
  return safeId;
}

function computeInterviewWindow(endedAt: string | undefined): {
  expiresAt: string | null;
  expired: boolean;
} {
  if (!endedAt) {
    return { expiresAt: null, expired: true };
  }
  const endedMs = Date.parse(endedAt);
  if (!Number.isFinite(endedMs)) {
    return { expiresAt: null, expired: true };
  }
  const expiresAtMs = endedMs + INTERVIEW_WINDOW_MS;
  return {
    expiresAt: new Date(expiresAtMs).toISOString(),
    expired: Date.now() > expiresAtMs,
  };
}

async function streamArchiveFile(
  matchArchiveService: MatchArchiveService,
  matchId: string,
  kind: MatchArchiveFileKind,
  contentType: string,
  dispositionFilename: string | null,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const filePath = await matchArchiveService.getMatchFilePath(matchId, kind);
  if (!filePath) {
    res.status(404).json({
      error: 'FILE_NOT_FOUND',
      message: 'Requested match artifact was not found',
    });
    return;
  }

  let stat: fs.Stats;
  try {
    stat = await fs.promises.stat(filePath);
  } catch {
    res.status(404).json({
      error: 'FILE_NOT_FOUND',
      message: 'Requested match artifact was not found',
    });
    return;
  }
  try {
    await new Promise<void>((resolve, reject) => {
      const stream = fs.createReadStream(filePath);
      let settled = false;
      const finish = (err?: unknown) => {
        if (settled) return;
        settled = true;
        if (err !== undefined) {
          reject(err);
        } else {
          resolve();
        }
      };

      const onResClose = () => {
        if (!stream.destroyed) {
          stream.destroy();
        }
        finish();
      };
      res.once('close', onResClose);

      stream.once('open', () => {
        if (res.destroyed || res.writableEnded) {
          if (!stream.destroyed) {
            stream.destroy();
          }
          finish();
          return;
        }
        res.setHeader('Content-Type', contentType);
        res.setHeader('Content-Length', String(stat.size));
        res.setHeader('Cache-Control', 'no-store');
        if (dispositionFilename) {
          res.setHeader(
            'Content-Disposition',
            `attachment; filename="${dispositionFilename}"`,
          );
        }
        stream.pipe(res);
      });

      stream.once('error', (err) => {
        res.off('close', onResClose);
        if (!res.headersSent) {
          const code = (err as NodeJS.ErrnoException)?.code;
          if (code === 'ENOENT' || code === 'ENOTDIR' || code === 'EISDIR') {
            res.status(404).json({
              error: 'FILE_NOT_FOUND',
              message: 'Requested match artifact was not found',
            });
            finish();
            return;
          }
          finish(err);
        } else {
          res.destroy(err);
          finish();
        }
      });

      stream.once('end', () => {
        res.off('close', onResClose);
        finish();
      });

      stream.once('close', () => {
        res.off('close', onResClose);
        finish();
      });
    });
  } catch (err) {
    next(err);
  }
}

export function registerAdminRoutes(app: Express, deps: AdminRoutesDeps): void {
  const {
    adminToken,
    matchArchiveService,
    roomManager,
    authRateLimiter,
    sessionSigner,
    browserSessionStore,
    serverPool,
    getMatchRuntimeInfo,
    adminStopRoomMatch,
    adminCloseRoom,
    getClientIp,
    broadcastToRoom,
  } = deps;
  const now = deps.now ?? (() => Date.now());

  const sendRateLimited = (res: Response, retryAfterSeconds: number): void => {
    res.setHeader('Retry-After', String(retryAfterSeconds));
    res.status(429).json({
      error: 'RATE_LIMITED',
      message: `Too many failed authentication attempts. Try again in ${retryAfterSeconds}s.`,
      retryAfterSeconds,
    });
  };

  const failAuth = async (
    req: Request,
    res: Response,
    statusCode: number,
    errorCode: string,
    message: string,
  ): Promise<void> => {
    const ip = getClientIp(req);
    const postCheck = authRateLimiter.recordFailure(ip);
    await authRateLimiter.delayFailure();
    if (!postCheck.allowed) {
      sendRateLimited(res, postCheck.retryAfterSeconds);
      return;
    }
    res.status(statusCode).json({ error: errorCode, message });
  };

  // No cookie/admin fallback. A valid diagnostics request must never reset
  // failed admin login attempts, so keep its limiter separate.
  const limiter = new AuthRateLimiter();
  function authorizeDiagnostics(campaign: boolean): express.RequestHandler {
    return async (req, res, next) => {
      res.setHeader('Cache-Control', 'no-store');
      const expected = campaign ? deps.campaignReviewKeySha256 :
        /^\/summary\/?$/i.test(req.path) ? deps.diagnosticsToken : deps.diagnosticsDetailToken;
      if (!expected) return res.sendStatus(503);
      const ip = getClientIp(req);
      const check = limiter.check(ip);
      if (!check.allowed) return sendRateLimited(res, check.retryAfterSeconds);
      const token = extractBearerHeader(req).token;
      const candidate = campaign && /^[a-f0-9]{64}$/.test(token)
        ? crypto.createHash('sha256').update(token).digest('hex') : campaign ? '' : token;
      if (!timingSafeEqualToken(expected, candidate)) {
        limiter.recordFailure(ip);
        await limiter.delayFailure();
        return res.sendStatus(401);
      }
      if (req.method !== 'GET') return res.sendStatus(405);
      next();
    };
  }
  // Separate mount with a terminal 404. Never fall through into detail routes.
  app.use('/api/diagnostics/campaign', authorizeDiagnostics(true), campaignDiagnostics(matchArchiveService));
  app.use('/api/diagnostics', authorizeDiagnostics(false),
    diagnosticsRouter(matchArchiveService, !!deps.diagnosticsDetailToken));

  const adminRouter = express.Router();
  const adminCookieSigner = adminToken
    ? createAdminCookieSigner(adminToken)
    : null;

  // Fail closed on ALL /api/admin/* endpoints when adminToken is unset
  adminRouter.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!adminToken || !adminCookieSigner) {
      res.status(503).json({
        error: 'ADMIN_NOT_CONFIGURED',
        message: 'Admin API not configured',
        configured: false,
        authenticated: false,
      });
      return;
    }
    next();
  });

  adminRouter.get(
    '/auth/status',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        res.setHeader('Cache-Control', 'no-store');
        const config = deps.accounts ? { configured: true, accountsEnabled: true } : { configured: true };
        const bearer = extractBearerHeader(req);
        if (bearer.present) {
          const ip = getClientIp(req);
          const rateCheck = authRateLimiter.check(ip);
          if (!rateCheck.allowed) {
            sendRateLimited(res, rateCheck.retryAfterSeconds);
            return;
          }
          if (
            bearer.token.length > 0 &&
            timingSafeEqualToken(adminToken, bearer.token)
          ) {
            authRateLimiter.recordHostSuccess(ip);
            res.json({
              ...config,
              authenticated: true,
              authMethod: 'bearer',
            });
            return;
          }
          await failAuth(
            req,
            res,
            401,
            'UNAUTHORIZED',
            'Invalid admin token',
          );
          return;
        }

        if (deps.accounts?.current(req)?.admin) {
          res.json({ ...config, authenticated: true, authMethod: 'account' });
          return;
        }
        const cookieCheck = adminCookieSigner!.verifyRequestCookie(req);
        if (cookieCheck.valid) {
          res.json({
            ...config,
            authenticated: true,
            authMethod: 'cookie',
          });
          return;
        }

        if (cookieCheck.present) {
          adminCookieSigner!.clearCookie(req, res);
        }

        res.json({
          ...config,
          authenticated: false,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  adminRouter.post(
    '/auth/login',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const ip = getClientIp(req);
        const rateCheck = authRateLimiter.check(ip);
        if (!rateCheck.allowed) {
          sendRateLimited(res, rateCheck.retryAfterSeconds);
          return;
        }

        const candidate =
          typeof req.body?.token === 'string' ? req.body.token : '';
        if (
          candidate.length === 0 ||
          !timingSafeEqualToken(adminToken, candidate)
        ) {
          await failAuth(
            req,
            res,
            401,
            'UNAUTHORIZED',
            'Invalid admin token',
          );
          return;
        }

        authRateLimiter.recordHostSuccess(ip);
        adminCookieSigner!.setCookie(req, res);
        res.setHeader('Cache-Control', 'no-store');
        res.json({ ok: true });
      } catch (err) {
        next(err);
      }
    },
  );

  adminRouter.post('/auth/logout', (req: Request, res: Response) => {
    adminCookieSigner!.clearCookie(req, res);
    if (deps.accounts?.current(req)?.admin) {
      deps.accounts.logout(req, res);
      deps.closeInvalidSessions?.();
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true });
  });

  const requireAdminAuth = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const ip = getClientIp(req);
      const rateCheck = authRateLimiter.check(ip);
      if (!rateCheck.allowed) {
        sendRateLimited(res, rateCheck.retryAfterSeconds);
        return;
      }

      const bearer = extractBearerHeader(req);
      if (bearer.present) {
        if (
          bearer.token.length > 0 &&
          timingSafeEqualToken(adminToken, bearer.token)
        ) {
          authRateLimiter.recordHostSuccess(ip);
          next();
          return;
        }
        await failAuth(
          req,
          res,
          401,
          'UNAUTHORIZED',
          'Invalid admin token',
        );
        return;
      }

      if (deps.accounts?.current(req)?.admin) {
        next();
        return;
      }
      const cookieCheck = adminCookieSigner!.verifyRequestCookie(req);
      if (cookieCheck.present) {
        if (cookieCheck.valid) {
          next();
          return;
        }
        adminCookieSigner!.clearCookie(req, res);
        await failAuth(
          req,
          res,
          401,
          'UNAUTHORIZED',
          'Admin session expired or invalid',
        );
        return;
      }

      res.status(401).json({
        error: 'UNAUTHORIZED',
        message: 'Admin authentication required',
      });
    } catch (err) {
      next(err);
    }
  };

  adminRouter.use(requireAdminAuth);
  registerAgentRoutes(app, adminRouter, deps);
  const systemStats = () => ({
    cpuCount: os.cpus().length,
    loadAvg1m: os.loadavg()[0] ?? 0,
    totalMemBytes: os.totalmem(),
    freeMemBytes: os.freemem(),
    processRssBytes: process.memoryUsage().rss,
    replayBufferBytes: roomManager.getReplayMemoryBytes(),
  });
  const infrastructureStatus = () => ({
    reservedPorts: serverPool.listReservations().map(r => r.port),
    performance: deps.performance?.(),
    workers: deps.workers?.(),
    releases: deps.infrastructure.releaseStatus(),
    ...deps.infrastructure.snapshot(), system: systemStats(), capacity: serverPool.getCapacity(),
  });
  adminRouter.post('/releases', (req, res) => {
    if (!req.is('application/json')) return res.sendStatus(415);
    return res.sendStatus(deps.infrastructure.requestRelease(req.body));
  });
  adminRouter.post('/automation/authorize',(req,res)=>{
    if (!deps.accounts || !extractBearerHeader(req).present) return res.sendStatus(403);
    const {actor,reviewer,action}=req.body;
    const scope=['deploy','rollback'].includes(action)?'releases.'+action:'automation.request';
    const grants=accessList(deps.accounts);
    const from=grants.find(g=>g.actor===actor&&g.scopes.includes(scope));
    const to=grants.find(g=>g.actor===reviewer&&g.scopes.includes(scope)&&g.scopes.includes('automation.approve'));
    res.json({ok:!!from && !!to && from.principal!==to.principal});
  });
  adminRouter.put('/workers/fence', (req, res) => {
    if (!deps.workerPool || !extractBearerHeader(req).present) return res.sendStatus(403);
    const { revision, slot, fenced, lastFinished } = req.body ?? {};
    if (revision !== deps.infrastructure.snapshot().revision ||
        !deps.workerPool.fence(slot, fenced, lastFinished)) return res.sendStatus(409);
    return res.json({ ok: true });
  });
  adminRouter.put('/releases/status', (req, res) => {
    if (!deps.workers || !extractBearerHeader(req).present) return res.sendStatus(403);
    const request = deps.infrastructure.reportRelease(req.body);
    if (!request) return res.sendStatus(400);
    const { revision, settings } = deps.infrastructure.snapshot();
    return res.json({ ...request, backupFailed:deps.resilience?.backupFailed, resilience: deps.resilience?.policy, pool: { ...deps.workerPool?.poolSnapshot(), revision,
      maximum: settings.maxGameServers, policy: settings.scaling } });
  });
  adminRouter.all('/resilience', (req,res) => {
    if (!deps.resilience) return res.sendStatus(404);
    try {
      if (req.method === 'POST') {
        if (!req.is('application/json')) return res.sendStatus(415);
        const status = deps.resilience.change(req.body, deps.accounts?.current(req)?.id ?? 'Admin token');
        if (status !== 200) return res.sendStatus(status);
      } else if (req.method !== 'GET') return res.sendStatus(405);
      return res.json(deps.resilience.snapshot());
    } catch { return res.sendStatus(503); }
  });
  let checking = false;
  adminRouter.post('/infrastructure/check-port', async (req, res) => {
    if (!req.is('application/json')) return res.sendStatus(415);
    if (portPoolError([req.body])) return res.sendStatus(400);
    if (serverPool.listReservations().some(r => serverPool.publicPort(r.port) === req.body.publicPort))
      return res.json({ result: 'busy' });
    if (checking) return res.sendStatus(429);
    checking = true;
    try {
      const result = await serverPool.checkPort(req.body.containerPort, () => checkForward(req.body));
      return res.json({ result });
    } finally { checking = false; }
  });
  adminRouter.get('/infrastructure', (_req, res) => {
    res.json(infrastructureStatus());
  });
  adminRouter.put('/infrastructure', (req, res) => {
    if (!req.is('application/json')) {
      res.sendStatus(415);
      return;
    }
    const actor = extractBearerHeader(req).present ? 'Admin token' : deps.accounts?.current(req);
    const status = deps.infrastructure.update(req.body,
      typeof actor === 'string' ? actor : actor?.admin ? actor.id : 'Admin session');
    if (status === 409) {
      res.status(status).json({ message: 'Settings changed. Reload before saving.' });
    } else if (status === 423) {
      res.status(status).json({ message: 'Keep the same public and container ports for active games.' });
    } else if (status === 400) {
      res.status(status).json({ message: 'Check the UDP mappings, capacity and timeout ranges.' });
    } else {
      res.json(infrastructureStatus());
    }
  });
  if (deps.mapCache) {
    const maps = cacheHandler(deps.mapCache);
    adminRouter.route('/infrastructure/map-cache').get(maps).post(maps);
  }
  if (deps.replayAnalysis) adminRouter.use('/replay-analysis', deps.replayAnalysis);
  const checkVersion = createVersionCheck();
  adminRouter.get('/version', async (_req, res) => {
    const version = await checkVersion();
    const report = deps.infrastructure.releaseStatus();
    res.set('Cache-Control', 'no-store').json(report?.services
      ? { ...version, deployed: report.current } : version);
  });
  const accounts = deps.accounts;
  if (accounts) {
    adminRouter.get('/privacy', (_req, res) => {
      res.set('Cache-Control', 'no-store').json(accounts.privacy.history());
    });
    adminRouter.post('/privacy', (req, res) => {
      if (!req.is('application/json')) return res.sendStatus(403);
      res.status(201).json(accounts.privacy.publish(req.body));
    });
    adminRouter.post('/privacy/adult-confirmations', (req, res) => {
      if (!req.is('application/json')) return res.sendStatus(403);
      res.json(accounts.privacy.confirmAdults(req.body?.accountIds));
    });
    adminRouter.post('/accounts/:id/history', historyReview(accounts, deps.metrics, matchArchiveService));
    adminRouter.get('/accounts', (_req, res) => {
      res.json({ accounts: accounts.list() });
    });
    adminRouter.get('/account-deletions', (_req, res) => {
      const reviews = accounts.reviews().map(review => {
        const blocked = review.matches.filter(id => matchArchiveService.maskStatus(id) === 'blocked');
        const pending = review.matches.filter(id => matchArchiveService.maskStatus(id) === 'pending');
        return { ...review, ...(blocked.length && { blocked }), ...(pending.length && { pending }) };
      });
      res.json({ reviews });
    });
    adminRouter.delete('/account-deletions/:id', (req, res) => {
      if (!req.is('application/json')) return res.sendStatus(403);
      const review = accounts.reviews().find(item => item.id === req.params.id);
      if (review?.matches.some(id => matchArchiveService.maskStatus(id))) {
        res.status(409).json({ message: 'Wait for masking or repair blocked recordings before closing this review.' });
        return;
      }
      accounts.resolveReview(req.params.id);
      res.json({ ok: true });
    });
    adminRouter.patch('/accounts/:id', (req, res) => {
      if (!req.is('application/json')) {
        res.status(403).json({ message: 'Use the admin portal to edit permissions.' });
        return;
      }
      const updated = accounts.setPermissions(req.params.id, req.body);
      deps.closeInvalidSessions?.();
      res.json({ account: updated });
    });
  }
  const metrics = deps.metrics && new MetricsQueries(deps.metrics);
  adminRouter.get(
    [
      '/metrics/overview',
      '/metrics/players',
      '/metrics/players/:key',
      '/metrics/leaderboards/td',
    ],
    (req: Request, res: Response) => {
      if (!metrics)
        return res.status(503).json({ message: 'Metrics unavailable' });
      const query = req.query as Query;
      if (!validQuery(query))
        return res
          .status(400)
          .json({ error: 'INVALID_QUERY', message: 'Invalid metrics filter' });
      const key = req.params.key;
      if (typeof key === 'string') {
        const detail = metrics.detail(query, key);
        if (!detail)
          return res
            .status(404)
            .json({ error: 'PLAYER_NOT_FOUND', message: 'Unknown player' });
        return res.json(detail);
      }
      if (req.path.endsWith('/overview'))
        return res.json(metrics.overview(query));
      if (req.path.endsWith('/td')) return res.json(metrics.leaderboard(query));
      return res.json(metrics.players(query));
    },
  );
  adminRouter.route('/maintenance').all((req, res, next) => {
    if (!extractBearerHeader(req).present) {
      res.sendStatus(403);
      return;
    }
    next();
  }).get(deps.maintenance).post(deps.maintenance).delete(deps.maintenance);

  adminRouter.get(
    '/storage',
    async (_req: Request, res: Response, next: NextFunction) => {
      try {
        const stats = await matchArchiveService.getStorageStats();
        res.json(stats);
      } catch (err) {
        next(err);
      }
    },
  );

  adminRouter.get(
    '/matches',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const query = parseMatchesQuery(req);
        const result = await matchArchiveService.listMatches(query);
        res.json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  adminRouter.get(
    '/matches/:matchId',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const safeId = getSafeMatchIdOrRespond(req, res);
        if (!safeId) return;

        const detail = await matchArchiveService.getMatchDetail(safeId);
        if (!detail) {
          res.status(404).json({
            error: 'MATCH_NOT_FOUND',
            message: 'Match archive not found',
          });
          return;
        }
        res.json(detail);
      } catch (err) {
        next(err);
      }
    },
  );

  adminRouter.get(
    '/matches/:matchId/replay',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const safeId = getSafeMatchIdOrRespond(req, res);
        if (!safeId) return;

        await streamArchiveFile(
          matchArchiveService,
          safeId,
          'replay',
          'application/octet-stream',
          `${safeId}.sdfz`,
          res,
          next,
        );
      } catch (err) {
        next(err);
      }
    },
  );

  adminRouter.get(
    '/matches/:matchId/log',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const safeId = getSafeMatchIdOrRespond(req, res);
        if (!safeId) return;

        await streamArchiveFile(
          matchArchiveService,
          safeId,
          'log',
          'text/plain; charset=utf-8',
          null,
          res,
          next,
        );
      } catch (err) {
        next(err);
      }
    },
  );

  adminRouter.get(
    '/matches/:matchId/script',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const safeId = getSafeMatchIdOrRespond(req, res);
        if (!safeId) return;

        await streamArchiveFile(
          matchArchiveService,
          safeId,
          'script',
          'text/plain; charset=utf-8',
          null,
          res,
          next,
        );
      } catch (err) {
        next(err);
      }
    },
  );

  adminRouter.get(
    '/matches/:matchId/bundle.zip',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const safeId = getSafeMatchIdOrRespond(req, res);
        if (!safeId) return;

        const zipBuf = await matchArchiveService.buildMatchBundleZip(safeId);
        if (!zipBuf) {
          res.status(404).json({
            error: 'MATCH_NOT_FOUND',
            message: 'Match archive not found',
          });
          return;
        }
        res.setHeader('Content-Type', 'application/zip');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="${safeId}-bundle.zip"`,
        );
        res.setHeader('Cache-Control', 'no-store');
        res.send(zipBuf);
      } catch (err) {
        next(err);
      }
    },
  );

  adminRouter.patch(
    '/matches/:matchId',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const safeId = getSafeMatchIdOrRespond(req, res);
        if (!safeId) return;

        const patch = parseMatchPatchBody(req.body);
        const updated = await matchArchiveService.patchMatch(safeId, patch);
        if (!updated) {
          res.status(404).json({
            error: 'MATCH_NOT_FOUND',
            message: 'Match archive not found',
          });
          return;
        }
        res.json(updated);
      } catch (err) {
        next(err);
      }
    },
  );

  adminRouter.delete(
    '/matches/:matchId',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const safeId = getSafeMatchIdOrRespond(req, res);
        if (!safeId) return;

        const deleted = await matchArchiveService.deleteMatch(safeId);
        if (!deleted) {
          res.status(404).json({
            error: 'MATCH_NOT_FOUND',
            message: 'Match archive not found',
          });
          return;
        }
        res.json({ ok: true, deleted: true });
      } catch (err) {
        next(err);
      }
    },
  );

  adminRouter.get(
    '/analytics/summary',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const modeStr = parseOptionalQueryString(req.query.mode, 'mode');
        let mode: CustomGameMode | 'all' = 'all';
        if (modeStr !== undefined) {
          if (
            modeStr !== 'all' &&
            !isCustomGameMode(modeStr)
          ) {
            throw new ValidationError(
              'INVALID_QUERY',
              `Invalid mode '${modeStr}'; expected all or one of ${CUSTOM_GAME_MODES.join(', ')}`,
            );
          }
          mode = modeStr;
        }
        const days = parseOptionalIntQuery(
          req.query.days,
          'days',
          DEFAULT_ANALYTICS_DAYS,
          1,
          MAX_ANALYTICS_DAYS,
        );
        const summary = await matchArchiveService.getAnalyticsSummary({
          mode,
          days,
        });
        res.json(summary);
      } catch (err) {
        next(err);
      }
    },
  );

  adminRouter.get(
    '/rooms',
    (_req: Request, res: Response, next: NextFunction) => {
      try {
        const nowMs = now();
        const snapshots = roomManager.getAdminRoomSnapshots();
        const rooms: AdminLiveRoomSummary[] = snapshots.map((snapshot) => {
          const runtime = getMatchRuntimeInfo(snapshot.roomId);
          const reservation = serverPool.getReservation(snapshot.roomId);
          const assignedPort =
            runtime?.assignedPort ??
            reservation?.port ??
            snapshot.assignedPort ??
            null;
          const startedAtMs =
            runtime?.startedAt ?? reservation?.reservedAt ?? null;
          return {
            roomId: snapshot.roomId,
            title: snapshot.title,
            mode: snapshot.mode,
            gameMode: snapshot.gameMode,
            mapName: snapshot.mapName,
            hostName: snapshot.hostName,
            humanPlayerCount: snapshot.humanPlayerCount,
            connectedCount: snapshot.connectedCount,
            hasPasscode: snapshot.hasPasscode,
            matchStatus: snapshot.matchStatus,
            assignedPort,
            matchStartedAt:
              startedAtMs !== null ? new Date(startedAtMs).toISOString() : null,
            durationSeconds:
              startedAtMs !== null
                ? Math.max(0, Math.floor((nowMs - startedAtMs) / 1000))
                : null,
            processCount: runtime?.processCount ?? 0,
            createdAt: snapshot.createdAt,
            idleSince: snapshot.idleSince,
          };
        });

        const payload: AdminLiveRoomsResponse = {
          capacity: serverPool.getCapacity(),
          system: systemStats(),
          rooms,
        };
        res.json(payload);
      } catch (err) {
        next(err);
      }
    },
  );

  adminRouter.post(
    '/rooms/:id/stop',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const roomId = paramString(req.params.id);
        if (!roomId || !roomManager.hasRoom(roomId)) {
          res.status(404).json({
            error: 'ROOM_NOT_FOUND',
            message: 'Room not found',
          });
          return;
        }
        await adminStopRoomMatch(roomId);
        res.json({
          ok: true,
          state: roomManager.hasRoom(roomId)
            ? roomManager.getRoomState(roomId)
            : null,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  adminRouter.delete(
    '/rooms/:id',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const roomId = paramString(req.params.id);
        if (!roomId || !roomManager.hasRoom(roomId)) {
          res.status(404).json({
            error: 'ROOM_NOT_FOUND',
            message: 'Room not found',
          });
          return;
        }
        await adminCloseRoom(roomId);
        res.json({ ok: true, deleted: true });
      } catch (err) {
        next(err);
      }
    },
  );

  adminRouter.use((_req: Request, res: Response) => {
    res.status(404).json({
      error: 'NOT_FOUND',
      message: 'Admin endpoint not found',
    });
  });

  adminRouter.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (err instanceof ValidationError) {
      res.status(err.statusCode).json({ error: err.code, message: err.message });
      return;
    }
    next(err);
  });

  app.use('/api/admin', adminRouter);

  // Player-facing post-game interview endpoints
  const authenticateRoomMemberOrHost = async (
    req: Request,
    res: Response,
    roomId: string,
  ): Promise<{ playerName: string } | null> => {
    const token = extractRoomToken(req);
    if (token) {
      const auth = roomManager.authenticateMember(roomId, token);
      if (!auth || (accounts && !accounts.owner(roomId, auth.memberId, req))) {
        res.status(401).json({
          error: 'UNAUTHORIZED',
          message: 'Valid room join token required',
        });
        return null;
      }
      return { playerName: auth.displayName };
    }

    const sessionId = sessionSigner.getBrowserSessionId(req);
    if (sessionId) {
      const membership = browserSessionStore.getMembership(sessionId, roomId);
      if (membership) {
        const auth = roomManager.authenticateMember(roomId, membership.token);
        if (auth && (!accounts || accounts.owner(roomId, auth.memberId, req))) {
          return { playerName: auth.displayName };
        }
        browserSessionStore.removeMembership(sessionId, roomId);
      } else if (browserSessionStore.listMemberships(sessionId).length > 0) {
        res.status(403).json({
          error: 'FORBIDDEN',
          message: 'Room session belongs to a different room',
        });
        return null;
      }
    }

    res.status(401).json({
      error: 'UNAUTHORIZED',
      message: 'Room authentication required',
    });
    return null;
  };

  app.post(
    '/api/rooms/:roomId/matches/:matchId/interview',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const roomId = paramString(req.params.roomId);
        const actor = await authenticateRoomMemberOrHost(req, res, roomId);
        if (!actor) return;

        const safeId = getSafeMatchIdOrRespond(req, res);
        if (!safeId) return;

        const detail = await matchArchiveService.getMatchDetail(safeId);
        if (!detail) {
          res.status(404).json({
            error: 'MATCH_NOT_FOUND',
            message: 'Match archive not found',
          });
          return;
        }

        if (detail.meta.roomId !== roomId) {
          res.status(403).json({
            error: 'FORBIDDEN',
            message: 'Match does not belong to this room',
          });
          return;
        }

        const windowState = computeInterviewWindow(detail.meta.endedAt);
        if (windowState.expired) {
          res.status(410).json({
            error: 'INTERVIEW_WINDOW_EXPIRED',
            message: 'Post-game interview window (15 minutes) has closed',
          });
          return;
        }

        const submission = parseInterviewBody(
          req.body,
          safeId,
          actor.playerName,
        );
        if (submission.reportAnnotations) {
          const playerKey = actor.playerName.trim().toLowerCase();
          const ownedReportIds = new Set(
            detail.reports
              .filter((r) => r.playerName.trim().toLowerCase() === playerKey)
              .map((r) => r.reportId),
          );
          const filteredAnnotations: Record<string, string> = {};
          for (const [reportId, note] of Object.entries(
            submission.reportAnnotations,
          )) {
            if (
              ownedReportIds.has(reportId) &&
              !FORBIDDEN_RECORD_KEYS.has(reportId)
            ) {
              filteredAnnotations[reportId] = note;
            }
          }
          if (Object.keys(filteredAnnotations).length > 0) {
            submission.reportAnnotations = filteredAnnotations;
          } else {
            delete submission.reportAnnotations;
          }
        }
        const result = await matchArchiveService.upsertInterview(
          safeId,
          submission,
        );

        let latestRoomState: RoomState | null = null;
        for (const updatedReport of result.updatedReports) {
          const state = roomManager.updateCompletedMatchReportNote(
            roomId,
            safeId,
            updatedReport.reportId,
            updatedReport.postGameNote ?? '',
          );
          if (state) {
            latestRoomState = state;
          }
        }
        if (latestRoomState) {
          broadcastToRoom(roomId, {
            type: 'room_state',
            state: latestRoomState,
          });
        }

        deps.metrics?.interview(result.submission, sessionSigner.getBrowserSessionId(req));
        res.json({
          ok: true,
          interview: result.submission,
          updatedReportCount: result.updatedReports.length,
        });
      } catch (err) {
        if (err instanceof ValidationError) {
          res.status(err.statusCode).json({ error: err.code, message: err.message });
          return;
        }
        next(err);
      }
    },
  );

  app.get(
    '/api/rooms/:roomId/matches/:matchId/interview/mine',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const roomId = paramString(req.params.roomId);
        const actor = await authenticateRoomMemberOrHost(req, res, roomId);
        if (!actor) return;

        const safeId = getSafeMatchIdOrRespond(req, res);
        if (!safeId) return;

        const detail = await matchArchiveService.getMatchDetail(safeId);
        if (!detail) {
          res.status(404).json({
            error: 'MATCH_NOT_FOUND',
            message: 'Match archive not found',
          });
          return;
        }

        if (detail.meta.roomId !== roomId) {
          res.status(403).json({
            error: 'FORBIDDEN',
            message: 'Match does not belong to this room',
          });
          return;
        }

        const playerKey = actor.playerName.trim().toLowerCase();
        const interview =
          detail.interviews.find(
            (iv) => iv.playerName.trim().toLowerCase() === playerKey,
          ) ?? null;
        const myReports = detail.reports.filter(
          (r) => r.playerName.trim().toLowerCase() === playerKey,
        );
        const windowState = computeInterviewWindow(detail.meta.endedAt);

        res.json({
          interview,
          myReports,
          expiresAt: windowState.expiresAt,
          expired: windowState.expired,
        });
      } catch (err) {
        next(err);
      }
    },
  );
}
