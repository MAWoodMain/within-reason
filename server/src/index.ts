import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import express, {
  type NextFunction,
  type Request,
  type Response,
} from 'express';
import multer, { MulterError } from 'multer';
import WebSocket, { WebSocketServer } from 'ws';

import type {
  ClientWsMessage,
  CustomGameMode,
  LocalReplayEntry,
  MatchStatus,
  MatchTelemetry,
  MutatorArchiveSpec,
  ReplayPreviewData,
  ResumeConfigJson,
  RoomMode,
  RoomState,
  ServerWsMessage,
} from '@within-reason/shared';

import {
  type MapMetadataOptions,
  MapMetadataResolver,
} from './analyzer/mapMetadata.js';
import {
  DEFAULT_MAX_DECOMPRESSED_BYTES,
  extractPreviewData,
  InvalidReplayError,
  parseSdfzBuffer,
} from './analyzer/sdfzParser.js';
import {
  MapCatalogService,
  MapStatsStore,
  ModOptionsCatalogService,
  PresetStore,
} from './catalog/index.js';
import { MutatorService } from './mutators/index.js';
import {
  createMatchRunnerController,
  type CustomMatchWorkerSpec,
  type CustomMutatorMountSpec,
  findRepoRoot,
  MatchCancelledError,
  type MatchRunnerOptions,
  resolveDefaultBarDataDir,
} from './orchestrator/matchRunner.js';
import type { GenerateCustomScriptInput } from './orchestrator/scriptGenerator.js';
import {
  type AIWorkerTeamAssignment,
  DEFAULT_HOST_PORT,
  DEFAULT_MAX_AIS_PER_WORKER,
  isMatchStatusActive,
  MOBA_MAP_NAME,
  MOBA_MODE_PACK_ID,
  RoomError,
  RoomManager,
  timingSafeEqualStrings,
  validateAiSlotInputs,
} from './rooms/roomManager.js';
import {
  AuthRateLimiter,
  type AuthRateLimiterOptions,
} from './security/authRateLimiter.js';
import { SessionCookieSigner } from './security/sessionCookie.js';
import {
  DEFAULT_MAX_REPLAY_BYTES,
  fetchGuardedReplay,
  UrlGuardError,
  type UrlGuardOptions,
} from './security/urlGuard.js';

export interface MatchControllerContext {
  roomId: string;
  mode?: RoomMode;
  hostPort?: number;
  targetFrame?: number;
  demoBuffer?: Buffer;
  resumeConfig?: ResumeConfigJson;
  aiWorkerAssignments?: Map<number, AIWorkerTeamAssignment[]>;
  customScriptInput?: Omit<
    GenerateCustomScriptInput,
    'hostPort' | 'autohostPort' | 'autohostIp'
  >;
  customWorkers?: CustomMatchWorkerSpec[];
  customHumanPlayerNums?: number[];
  customMutatorArchives?: CustomMutatorMountSpec[];
  deferCustomWorkersUntilHumanJoins?: boolean;
  roomState: RoomState;
  emitStatus: (
    status: MatchStatus,
    detail?: string,
    currentFrame?: number,
    targetFrame?: number,
    matchError?: string,
    telemetry?: MatchTelemetry,
  ) => void;
  emitTelemetry?: (telemetry: MatchTelemetry) => void;
}

export interface MatchController {
  startMatch(ctx: MatchControllerContext): Promise<void>;
  stopMatch(roomId: string): Promise<void>;
  forceStartMatch?(roomId: string): Promise<void>;
  addLiveSpectator?(
    roomId: string,
    name: string,
    password: string,
    slotPlayerNum?: number,
  ): Promise<void> | void;
}

export interface ServerAppOptions {
  hostSecret: string;
  hostPort?: number;
  hostIp?: string;
  barDataDir?: string;
  assetCacheDir?: string;
  engineDir?: string;
  launcherDistDir?: string;
  maxUploadBytes?: number;
  maxDecompressedBytes?: number;
  maxAIsPerWorker?: number;
  trustProxy?: boolean | number;
  authRateLimiterOptions?: AuthRateLimiterOptions;
  urlGuardOptions?: UrlGuardOptions;
  mapMetadataOptions?: MapMetadataOptions;
  mapCatalogService?: MapCatalogService;
  mapStatsStore?: MapStatsStore;
  modOptionsCatalogService?: ModOptionsCatalogService;
  presetStore?: PresetStore;
  mutatorService?: MutatorService;
  matchController?: MatchController;
  matchRunnerOptions?: MatchRunnerOptions;
  staticDir?: string;
}

export type CreateServerAppOptions = ServerAppOptions;

const MAX_LOCAL_REPLAY_BYTES = DEFAULT_MAX_REPLAY_BYTES;
const LAUNCHER_DOWNLOAD_ALLOWLIST = new Set([
  'within-reason-launcher-windows-amd64.exe',
  'within-reason-launcher-linux-amd64',
]);

export const MIN_RECOMMENDED_LAUNCHER_VERSION = '0.3.0';

function parseSemverTriplet(
  version: string | null,
): [number, number, number] | null {
  if (!version) {
    return null;
  }
  const match = /^v?(\d+)\.(\d+)\.(\d+)/.exec(version.trim());
  if (!match) {
    return null;
  }
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

export function isLauncherVersionOutdated(
  version: string | null,
  minVersion = MIN_RECOMMENDED_LAUNCHER_VERSION,
): boolean {
  const parsed = parseSemverTriplet(version);
  const minParsed = parseSemverTriplet(minVersion);
  if (!parsed || !minParsed) {
    return true;
  }
  for (let i = 0; i < 3; i += 1) {
    if (parsed[i] !== minParsed[i]) {
      return parsed[i] < minParsed[i];
    }
  }
  return false;
}

function isValidHostSecret(expected: string, provided: unknown): boolean {
  return typeof provided === 'string' && timingSafeEqualStrings(expected, provided);
}

function isPathInsideDir(parentDir: string, childPath: string): boolean {
  const rel = path.relative(parentDir, childPath);
  return rel.length > 0 && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function validateLocalReplayFileName(fileName: unknown): string {
  if (
    typeof fileName !== 'string' ||
    fileName.length === 0 ||
    fileName.includes('/') ||
    fileName.includes('\\') ||
    fileName.includes('\0') ||
    fileName.includes('..') ||
    path.basename(fileName) !== fileName ||
    !fileName.toLowerCase().endsWith('.sdfz')
  ) {
    throw new RoomError(
      'INVALID_REPLAY_FILE',
      'localReplayFile must be a single .sdfz filename without path separators or traversal',
      400,
    );
  }
  return fileName;
}

async function listLocalReplaysReadOnly(
  demosDir: string,
): Promise<LocalReplayEntry[]> {
  let entries: fs.Dirent[];
  try {
    entries = await fs.promises.readdir(demosDir, { withFileTypes: true });
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ENOTDIR') {
      return [];
    }
    throw err;
  }

  const replays: LocalReplayEntry[] = [];
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.sdfz')) {
      continue;
    }
    const fullPath = path.join(demosDir, entry.name);
    let stat: fs.Stats;
    try {
      stat = await fs.promises.lstat(fullPath);
    } catch {
      continue;
    }
    if (!stat.isFile() || stat.size > MAX_LOCAL_REPLAY_BYTES) {
      continue;
    }
    replays.push({
      fileName: entry.name,
      sizeBytes: stat.size,
      mtimeMs: stat.mtimeMs,
    });
  }

  replays.sort(
    (a, b) => b.mtimeMs - a.mtimeMs || a.fileName.localeCompare(b.fileName),
  );
  return replays;
}

async function readLocalReplayReadOnly(
  demosDir: string,
  rawFileName: unknown,
  maxBytes: number,
): Promise<Buffer> {
  const fileName = validateLocalReplayFileName(rawFileName);
  const resolvedDemosDir = path.resolve(demosDir);
  const resolvedFile = path.resolve(resolvedDemosDir, fileName);
  if (!isPathInsideDir(resolvedDemosDir, resolvedFile)) {
    throw new RoomError(
      'INVALID_REPLAY_FILE',
      'localReplayFile must resolve inside the BAR demos directory',
      400,
    );
  }

  let stat: fs.Stats;
  try {
    stat = await fs.promises.lstat(resolvedFile);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ENOTDIR') {
      throw new RoomError(
        'REPLAY_NOT_FOUND',
        `Local replay file not found: ${fileName}`,
        404,
      );
    }
    throw err;
  }

  if (!stat.isFile()) {
    throw new RoomError(
      'INVALID_REPLAY_FILE',
      'localReplayFile must reference a regular .sdfz file',
      400,
    );
  }

  const effectiveMax = Math.min(maxBytes, MAX_LOCAL_REPLAY_BYTES);
  if (stat.size > effectiveMax) {
    throw new RoomError(
      'PAYLOAD_TOO_LARGE',
      `Local replay exceeds maximum allowed size of ${effectiveMax} bytes`,
      413,
    );
  }

  return fs.promises.readFile(resolvedFile);
}

export interface ServerApp {
  app: express.Express;
  server: http.Server;
  wss: WebSocketServer;
  roomManager: RoomManager;
  close: () => Promise<void>;
}

interface ConnectedClient {
  ws: WebSocket;
  roomId: string;
  memberId: string;
  isHost: boolean;
}

function sendWs(ws: WebSocket, msg: ServerWsMessage): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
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

function resolveDefaultStaticDir(): string | null {
  const candidates = [
    path.resolve(import.meta.dirname, '../../web/dist'),
    path.resolve(import.meta.dirname, '../../../web/dist'),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'index.html'))) {
      return dir;
    }
  }
  return null;
}

export function createServerApp(options: ServerAppOptions): ServerApp {
  if (!options.hostSecret || options.hostSecret.length === 0) {
    throw new Error('ServerAppOptions.hostSecret must be non-empty');
  }

  const maxUploadBytes = options.maxUploadBytes ?? DEFAULT_MAX_REPLAY_BYTES;
  const maxDecompressedBytes =
    options.maxDecompressedBytes ?? DEFAULT_MAX_DECOMPRESSED_BYTES;
  const hostPort = options.hostPort ?? DEFAULT_HOST_PORT;
  const maxAIsPerWorker = options.maxAIsPerWorker ?? DEFAULT_MAX_AIS_PER_WORKER;
  const barDataDir = path.resolve(
    options.barDataDir ??
      options.matchRunnerOptions?.barDataDir ??
      resolveDefaultBarDataDir(),
  );
  const localDemosDir = path.join(barDataDir, 'demos');
  const launcherDistDir = path.resolve(
    options.launcherDistDir ?? path.join(findRepoRoot(), 'launcher', 'dist'),
  );
  const matchController =
    options.matchController ??
    createMatchRunnerController(options.matchRunnerOptions);

  const app = express();
  app.disable('x-powered-by');
  const trustProxy =
    options.trustProxy ??
    (process.env.TRUST_PROXY === '1' || process.env.TRUST_PROXY === 'true'
      ? 1
      : false);
  if (trustProxy !== false) {
    app.set('trust proxy', trustProxy);
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });
  const roomManager = new RoomManager();
  const mapMetadata = new MapMetadataResolver(options.mapMetadataOptions);
  const mapCatalogService =
    options.mapCatalogService ??
    new MapCatalogService({
      barDataDir,
      assetCacheDir:
        options.assetCacheDir ?? options.matchRunnerOptions?.assetCacheDir,
    });
  const modOptionsCatalogService =
    options.modOptionsCatalogService ??
    new ModOptionsCatalogService({
      barDataDir,
      assetCacheDir:
        options.assetCacheDir ?? options.matchRunnerOptions?.assetCacheDir,
      engineDir: options.engineDir ?? options.matchRunnerOptions?.engineDir,
    });
  const presetStore =
    options.presetStore ??
    new PresetStore(
      options.assetCacheDir
        ? path.join(options.assetCacheDir, 'presets.json')
        : options.matchRunnerOptions?.assetCacheDir
          ? path.join(options.matchRunnerOptions.assetCacheDir, 'presets.json')
          : undefined,
    );
  const mapStatsStore =
    options.mapStatsStore ??
    new MapStatsStore(
      options.assetCacheDir
        ? path.join(options.assetCacheDir, 'map-stats.json')
        : options.matchRunnerOptions?.assetCacheDir
          ? path.join(
              options.matchRunnerOptions.assetCacheDir,
              'map-stats.json',
            )
          : undefined,
    );
  const mutatorService =
    options.mutatorService ??
    new MutatorService({
      cacheDir:
        options.assetCacheDir ?? options.matchRunnerOptions?.assetCacheDir,
    });
  const previewCache = new Map<string, ReplayPreviewData>();
  const clients = new Set<ConnectedClient>();
  const authRateLimiter = new AuthRateLimiter(options.authRateLimiterOptions);
  const sessionSigner = new SessionCookieSigner(options.hostSecret);

  const getClientIp = (req: Request): string =>
    req.ip || req.socket.remoteAddress || 'unknown';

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

  const hasHostAuthHeaderOrCookie = (req: Request): boolean => {
    const headerSecret = req.header('x-host-secret');
    if (headerSecret !== undefined) {
      return isValidHostSecret(options.hostSecret, headerSecret);
    }
    return sessionSigner.hasValidHostCookie(req);
  };

  const hasValidMemberSessionCookie = (req: Request): boolean => {
    const roomCookie = sessionSigner.getRoomCookie(req);
    if (!roomCookie) {
      return false;
    }
    return Boolean(
      roomManager.authenticateMember(roomCookie.roomId, roomCookie.token),
    );
  };

  const hasAnyAuthenticatedDownloadAccess = (req: Request): boolean => {
    if (hasHostAuthHeaderOrCookie(req)) {
      return true;
    }
    if (hasValidMemberSessionCookie(req)) {
      return true;
    }
    const token = extractToken(req);
    if (token) {
      const explicitRoom =
        typeof req.query.room === 'string' && req.query.room.length > 0
          ? req.query.room
          : roomManager.getActiveRoomId();
      if (explicitRoom && roomManager.authenticateMember(explicitRoom, token)) {
        return true;
      }
    }
    return false;
  };

  const broadcastToRoom = (
    roomId: string,
    msg: ServerWsMessage,
    excludeWs?: WebSocket,
  ): void => {
    for (const client of clients) {
      if (client.roomId === roomId && client.ws !== excludeWs) {
        sendWs(client.ws, msg);
      }
    }
  };

  const closeRoomSockets = (roomId: string, reason: string): void => {
    for (const client of clients) {
      if (client.roomId === roomId) {
        client.ws.close(1000, reason);
      }
    }
  };

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: maxUploadBytes,
      files: 1,
    },
  });

  // Security headers on all responses
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.setHeader(
      'Permissions-Policy',
      'camera=(), microphone=(), geolocation=()',
    );
    res.setHeader(
      'Content-Security-Policy',
      [
        "default-src 'self'",
        "script-src 'self'",
        "style-src 'self' https://fonts.googleapis.com",
        "font-src 'self' https://fonts.gstatic.com",
        "img-src 'self' data: blob: https://maps-metadata.beyondallreason.dev https://api.bar-rts.com",
        "connect-src 'self' ws: wss:",
        "frame-ancestors 'none'",
        "base-uri 'self'",
        "form-action 'self'",
      ].join('; '),
    );
    next();
  });

  const defaultJsonParser = express.json({ limit: '1mb' });
  const largePresetJsonParser = express.json({ limit: '10mb' });
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (
      req.path === '/api/presets' ||
      req.path === '/api/presets/import-chobby'
    ) {
      largePresetJsonParser(req, res, next);
      return;
    }
    defaultJsonParser(req, res, next);
  });

  const requireHostAuthPreUpload = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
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
      await failAuth(
        req,
        res,
        401,
        'UNAUTHORIZED',
        'Invalid or missing host secret',
        isMultipart,
      );
      return;
    }

    authRateLimiter.recordHostSuccess(ip);
    next();
  };

  const maybeMulter = (
    req: Request,
    res: Response,
    next: NextFunction,
  ): void => {
    if (req.is('multipart/form-data')) {
      upload.fields([
        { name: 'replay', maxCount: 1 },
        { name: 'file', maxCount: 1 },
      ])(req, res, (err) => {
        if (err) {
          next(err);
          return;
        }
        next();
      });
      return;
    }
    next();
  };

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/auth/status', (req: Request, res: Response) => {
    const isHost = sessionSigner.hasValidHostCookie(req);
    const roomCookie = sessionSigner.getRoomCookie(req);
    let roomSession:
      | {
          roomId: string;
          memberId: string;
          token: string;
          isHost: boolean;
          displayName: string;
        }
      | undefined;

    if (roomCookie) {
      const auth = roomManager.authenticateMember(
        roomCookie.roomId,
        roomCookie.token,
      );
      if (auth) {
        roomSession = {
          roomId: roomCookie.roomId,
          memberId: auth.memberId,
          token: roomCookie.token,
          isHost: auth.isHost,
          displayName: auth.displayName,
        };
      } else {
        sessionSigner.clearRoomCookie(req, res);
      }
    }

    const isMember = Boolean(roomSession);
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      authenticated: isHost || isMember,
      role: isHost ? 'host' : isMember ? 'member' : 'none',
      downloadsUnlocked: isHost || isMember,
      ...(roomSession ? { roomSession } : {}),
    });
  });

  app.post('/api/auth/leave-room', (req: Request, res: Response) => {
    sessionSigner.clearRoomCookie(req, res);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true });
  });

  app.post(
    '/api/auth/host',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const ip = getClientIp(req);
        const rateCheck = authRateLimiter.check(ip);
        if (!rateCheck.allowed) {
          sendRateLimited(res, rateCheck.retryAfterSeconds);
          return;
        }

        const provided =
          req.header('x-host-secret') ??
          (typeof req.body?.hostSecret === 'string'
            ? req.body.hostSecret
            : undefined);

        if (!isValidHostSecret(options.hostSecret, provided)) {
          await failAuth(
            req,
            res,
            401,
            'UNAUTHORIZED',
            'Invalid host secret',
          );
          return;
        }

        authRateLimiter.recordHostSuccess(ip);
        sessionSigner.setHostCookie(req, res);
        res.setHeader('Cache-Control', 'no-store');
        res.json({
          ok: true,
          authenticated: true,
          role: 'host',
          downloadsUnlocked: true,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  app.post('/api/auth/logout', (req: Request, res: Response) => {
    sessionSigner.clearCookies(req, res);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true });
  });

  app.get(
    '/api/local-replays',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const ip = getClientIp(req);
        const rateCheck = authRateLimiter.check(ip);
        if (!rateCheck.allowed) {
          sendRateLimited(res, rateCheck.retryAfterSeconds);
          return;
        }

        if (!hasHostAuthHeaderOrCookie(req)) {
          await failAuth(
            req,
            res,
            401,
            'UNAUTHORIZED',
            'Invalid or missing host secret',
          );
          return;
        }

        authRateLimiter.recordHostSuccess(ip);
        const replays = await listLocalReplaysReadOnly(localDemosDir);
        res.json({ replays });
      } catch (err) {
        next(err);
      }
    },
  );

  app.get(
    '/downloads/:filename',
    async (
      req: Request<{ filename: string }>,
      res: Response,
      next: NextFunction,
    ) => {
      try {
        if (!hasAnyAuthenticatedDownloadAccess(req)) {
          sendUnauthorized(
            res,
            'Sign in as host or join a room to download the launcher',
          );
          return;
        }

        const { filename } = req.params;
        if (!LAUNCHER_DOWNLOAD_ALLOWLIST.has(filename)) {
          res.status(404).json({
            error: 'NOT_FOUND',
            message: 'Requested download is not available',
          });
          return;
        }

        const filePath = path.resolve(launcherDistDir, filename);
        let stat: fs.Stats;
        try {
          stat = await fs.promises.stat(filePath);
        } catch {
          res.status(404).json({
            error: 'NOT_FOUND',
            message: 'Launcher binary has not been built yet',
          });
          return;
        }

        if (!stat.isFile()) {
          res.status(404).json({
            error: 'NOT_FOUND',
            message: 'Launcher binary not found',
          });
          return;
        }

        res.setHeader('Cache-Control', 'private, no-store');
        res.setHeader('Content-Type', 'application/octet-stream');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="${filename}"`,
        );
        res.sendFile(filePath, (err) => {
          if (err && !res.headersSent) {
            next(err);
          }
        });
      } catch (err) {
        next(err);
      }
    },
  );

  app.use('/downloads', (_req, res) => {
    res.status(404).json({
      error: 'NOT_FOUND',
      message: 'Requested download is not available',
    });
  });

  const requireAnyAuthenticatedAccess = (
    req: Request,
    res: Response,
  ): boolean => {
    if (!hasAnyAuthenticatedDownloadAccess(req)) {
      sendUnauthorized(
        res,
        'Sign in as host or join a room to access catalog data',
      );
      return false;
    }
    return true;
  };

  app.get(
    '/api/catalog/maps',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        if (!requireAnyAuthenticatedAccess(req, res)) {
          return;
        }
        const catalogResult = await mapCatalogService.getMaps();
        const maps = catalogResult.maps.map((entry) => {
          const stat = mapStatsStore.getStat(entry.springName);
          return {
            ...entry,
            playCount: stat?.playCount ?? 0,
            lastPlayedAt: stat?.lastPlayedAt ?? null,
          };
        });
        res.json({
          ...catalogResult,
          maps,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  app.get(
    '/api/catalog/mutators',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        if (!requireAnyAuthenticatedAccess(req, res)) {
          return;
        }
        res.json({ mutators: mutatorService.listCatalog() });
      } catch (err) {
        next(err);
      }
    },
  );

  app.get(
    '/api/rooms/:id/mutators/:mutatorFile',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const roomId = String(req.params.id ?? '');
        const rawFile = String(req.params.mutatorFile ?? '');
        const token = extractToken(req);
        const cookieSession = sessionSigner.getRoomCookie(req);
        const authToken =
          token ??
          (cookieSession && cookieSession.roomId === roomId
            ? cookieSession.token
            : null);

        if (!authToken || !roomManager.authenticateMember(roomId, authToken)) {
          sendUnauthorized(
            res,
            'Valid room token required to download mutator archive',
          );
          return;
        }

        if (
          !rawFile.endsWith('.sdz') ||
          rawFile.includes('/') ||
          rawFile.includes('\\') ||
          rawFile.includes('..') ||
          rawFile.includes('\0')
        ) {
          res.status(400).json({
            error: 'INVALID_MUTATOR',
            message: 'Invalid mutator archive name',
          });
          return;
        }

        const mutatorId = rawFile.slice(0, -4);
        const state = roomManager.getRoomState(roomId);
        const custom = state.customLobby;
        const active = custom?.mutators?.find((m) => m.id === mutatorId);
        if (!custom || !active) {
          res.status(404).json({
            error: 'MUTATOR_NOT_FOUND',
            message: 'Requested mutator is not active on this room',
          });
          return;
        }

        const built =
          custom.gameMode === 'moba' &&
          mutatorService.hasModePack(MOBA_MODE_PACK_ID) &&
          (active.id === MOBA_MODE_PACK_ID ||
            active.id.startsWith(`${MOBA_MODE_PACK_ID}-plus-`))
            ? mutatorService.buildModeArchiveForGameType(
                MOBA_MODE_PACK_ID,
                custom.gameType,
                roomId,
                custom.enabledCustomUnits,
              )
            : custom.enabledCustomUnits &&
                custom.enabledCustomUnits.length > 0 &&
                active.id.startsWith('custom-units-')
              ? mutatorService.buildComposedUnitsForGameType(
                  custom.enabledCustomUnits,
                  custom.gameType,
                  roomId,
                )
              : mutatorService.buildPackForGameType(
                  active.id,
                  custom.gameType,
                  roomId,
                );
        res.setHeader('Cache-Control', 'private, no-store');
        res.setHeader('Content-Type', 'application/octet-stream');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="${built.spec.fileName}"`,
        );
        res.setHeader('Content-Length', String(built.buffer.length));
        res.status(200).send(built.buffer);
      } catch (err) {
        next(err);
      }
    },
  );

  app.get(
    '/api/catalog/minimap',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        if (!requireAnyAuthenticatedAccess(req, res)) {
          return;
        }
        const mapName =
          typeof req.query.map === 'string' ? req.query.map.trim() : '';
        if (!mapName) {
          res.status(400).json({
            error: 'INVALID_MAP',
            message: 'Missing map query parameter',
          });
          return;
        }
        const img = await mapMetadata.getMinimapImage(mapName).catch(() => null);
        if (!img) {
          res.status(404).json({
            error: 'MINIMAP_UNAVAILABLE',
            message: 'Minimap image is not available for this map',
          });
          return;
        }
        res.setHeader('Content-Type', 'image/jpeg');
        res.setHeader('Cache-Control', 'private, max-age=3600');
        res.send(img);
      } catch (err) {
        next(err);
      }
    },
  );

  app.get(
    '/api/catalog/modoptions',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        if (!requireAnyAuthenticatedAccess(req, res)) {
          return;
        }
        const gameType =
          typeof req.query.gameType === 'string'
            ? req.query.gameType
            : undefined;
        res.json(modOptionsCatalogService.getCatalog(gameType));
      } catch (err) {
        next(err);
      }
    },
  );

  app.get(
    '/api/presets',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        if (!requireAnyAuthenticatedAccess(req, res)) {
          return;
        }
        res.json({ presets: presetStore.list() });
      } catch (err) {
        next(err);
      }
    },
  );

  app.post(
    '/api/presets',
    requireHostAuthPreUpload,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const name = req.body?.name;
        const modOptions = req.body?.modOptions;
        if (typeof name !== 'string' || name.trim().length === 0) {
          throw new RoomError(
            'INVALID_PRESET',
            'Preset name must be a non-empty string',
            400,
          );
        }
        if (
          !modOptions ||
          typeof modOptions !== 'object' ||
          Array.isArray(modOptions)
        ) {
          throw new RoomError(
            'INVALID_PRESET',
            'Preset modOptions must be an object',
            400,
          );
        }
        const preset = presetStore.save({
          ...(typeof req.body.id === 'string' ? { id: req.body.id } : {}),
          name,
          ...(typeof req.body.description === 'string'
            ? { description: req.body.description }
            : {}),
          ...(typeof req.body.mapName === 'string'
            ? { mapName: req.body.mapName }
            : {}),
          ...(req.body.startPosType !== undefined
            ? { startPosType: req.body.startPosType }
            : {}),
          modOptions: modOptions as Record<string, string>,
          ...(Array.isArray(req.body.startBoxes)
            ? { startBoxes: req.body.startBoxes }
            : {}),
          ...(Array.isArray(req.body.bots) ? { bots: req.body.bots } : {}),
          ...(Array.isArray(req.body.enabledCustomUnits)
            ? { enabledCustomUnits: req.body.enabledCustomUnits }
            : {}),
        });
        res.status(201).json({ preset });
      } catch (err) {
        next(err);
      }
    },
  );

  app.delete(
    '/api/presets/:id',
    requireHostAuthPreUpload,
    async (
      req: Request<{ id: string }>,
      res: Response,
      next: NextFunction,
    ) => {
      try {
        const deleted = presetStore.delete(req.params.id);
        if (!deleted) {
          res.status(404).json({
            error: 'NOT_FOUND',
            message: 'Preset not found or built-in preset cannot be deleted',
          });
          return;
        }
        res.status(200).json({ ok: true });
      } catch (err) {
        next(err);
      }
    },
  );

  app.post(
    '/api/presets/import-chobby',
    requireHostAuthPreUpload,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        let rawObj: unknown;
        if (req.body?.rawJson !== undefined) {
          if (typeof req.body.rawJson === 'string') {
            try {
              rawObj = JSON.parse(req.body.rawJson);
            } catch {
              throw new RoomError(
                'INVALID_JSON',
                'rawJson must be valid JSON',
                400,
              );
            }
          } else {
            rawObj = req.body.rawJson;
          }
        } else if (
          req.body &&
          typeof req.body === 'object' &&
          !Array.isArray(req.body)
        ) {
          const copy = { ...(req.body as Record<string, unknown>) };
          delete copy.hostSecret;
          rawObj = copy;
        }

        if (!rawObj || typeof rawObj !== 'object' || Array.isArray(rawObj)) {
          throw new RoomError(
            'INVALID_PRESET',
            'Expected Chobby presets JSON object',
            400,
          );
        }

        const imported = presetStore.importChobbyPresets(
          rawObj as Record<string, unknown>,
        );
        res.status(200).json({ imported, count: imported.length });
      } catch (err) {
        next(err);
      }
    },
  );

  const handleCreateCustomRoom = async (
    req: Request,
    res: Response,
  ): Promise<void> => {
    const previousRoomId = roomManager.getActiveRoomId();
    if (previousRoomId) {
      const prevState = roomManager.getRoomState(previousRoomId);
      if (isMatchStatusActive(prevState.matchStatus)) {
        throw new RoomError(
          'ROOM_ALREADY_ACTIVE',
          'A match is currently active; stop it before creating a new room',
          409,
        );
      }
    }

    const passcode = req.body?.passcode;
    if (typeof passcode !== 'string' || passcode.trim().length === 0) {
      throw new RoomError(
        'INVALID_PASSCODE',
        'Room passcode must be non-empty',
        400,
      );
    }

    const hostName =
      typeof req.body?.hostName === 'string' ? req.body.hostName : undefined;

    let gameMode: CustomGameMode = 'standard';
    if (req.body?.gameMode !== undefined) {
      if (req.body.gameMode !== 'standard' && req.body.gameMode !== 'moba') {
        throw new RoomError(
          'INVALID_CUSTOM_CONFIG',
          "gameMode must be 'standard' or 'moba'",
          400,
        );
      }
      gameMode = req.body.gameMode;
    }
    const isMoba = gameMode === 'moba';
    const hasMobaModePack =
      isMoba && mutatorService.hasModePack(MOBA_MODE_PACK_ID);

    const defaults = modOptionsCatalogService.resolveDefaultGameAndEngine();
    const engineVersion =
      typeof req.body?.engineVersion === 'string' &&
      req.body.engineVersion.trim()
        ? req.body.engineVersion.trim()
        : defaults.engineVersion;
    const gameType =
      typeof req.body?.gameType === 'string' && req.body.gameType.trim()
        ? req.body.gameType.trim()
        : defaults.gameType;
    const mapName = isMoba
      ? MOBA_MAP_NAME
      : typeof req.body?.mapName === 'string' && req.body.mapName.trim()
        ? req.body.mapName.trim()
        : 'Supreme Isthmus v2.1';

    let pendingEnabledUnits: string[] | undefined;
    let pendingPackIds: string[] | undefined;
    if (req.body?.enabledCustomUnits !== undefined) {
      if (!Array.isArray(req.body.enabledCustomUnits)) {
        throw new RoomError(
          'INVALID_CUSTOM_CONFIG',
          'enabledCustomUnits must be an array of unit IDs',
          400,
        );
      }
      pendingEnabledUnits = Array.from(
        new Set(
          req.body.enabledCustomUnits
            .filter((id: unknown): id is string => typeof id === 'string')
            .map((id: string) => id.trim())
            .filter((id: string) => id.length > 0),
        ),
      );
      if (hasMobaModePack) {
        try {
          mutatorService.buildModeArchiveForGameType(
            MOBA_MODE_PACK_ID,
            gameType,
            'pending',
            pendingEnabledUnits,
          );
        } catch (err) {
          throw new RoomError(
            'INVALID_MUTATOR',
            err instanceof Error ? err.message : String(err),
            400,
          );
        }
      } else if (pendingEnabledUnits.length > 0) {
        try {
          mutatorService.buildComposedUnitsForGameType(
            pendingEnabledUnits,
            gameType,
            'pending',
          );
        } catch (err) {
          throw new RoomError(
            'INVALID_MUTATOR',
            err instanceof Error ? err.message : String(err),
            400,
          );
        }
      }
    } else if (req.body?.mutatorIds !== undefined) {
      if (!Array.isArray(req.body.mutatorIds)) {
        throw new RoomError(
          'INVALID_CUSTOM_CONFIG',
          'mutatorIds must be an array of pack IDs',
          400,
        );
      }
      pendingPackIds = Array.from(
        new Set(
          req.body.mutatorIds
            .filter((id: unknown): id is string => typeof id === 'string')
            .map((id: string) => id.trim())
            .filter((id: string) => id.length > 0),
        ),
      );
      if (hasMobaModePack) {
        try {
          const unitPackIds = pendingPackIds.filter(
            (id) => id !== MOBA_MODE_PACK_ID,
          );
          pendingEnabledUnits =
            unitPackIds.length > 0
              ? mutatorService.resolveUnitIdsForPacks(unitPackIds)
              : [];
          mutatorService.buildModeArchiveForGameType(
            MOBA_MODE_PACK_ID,
            gameType,
            'pending',
            pendingEnabledUnits,
          );
        } catch (err) {
          throw new RoomError(
            'INVALID_MUTATOR',
            err instanceof Error ? err.message : String(err),
            400,
          );
        }
      } else if (pendingPackIds.length > 0) {
        try {
          for (const packId of pendingPackIds) {
            mutatorService.buildPackForGameType(packId, gameType, 'pending');
          }
          pendingEnabledUnits =
            mutatorService.resolveUnitIdsForPacks(pendingPackIds);
        } catch (err) {
          throw new RoomError(
            'INVALID_MUTATOR',
            err instanceof Error ? err.message : String(err),
            400,
          );
        }
      }
    } else if (hasMobaModePack) {
      try {
        mutatorService.buildModeArchiveForGameType(
          MOBA_MODE_PACK_ID,
          gameType,
          'pending',
        );
      } catch (err) {
        throw new RoomError(
          'INVALID_MUTATOR',
          err instanceof Error ? err.message : String(err),
          400,
        );
      }
    }

    const created = roomManager.createCustomRoom({
      passcode,
      hostName,
      hostPort,
      maxAIsPerWorker,
      title: typeof req.body?.title === 'string' ? req.body.title : undefined,
      engineVersion,
      gameType,
      gameMode,
      mapName,
      mapFileName:
        typeof req.body?.mapFileName === 'string'
          ? req.body.mapFileName
          : undefined,
      startPosType: req.body?.startPosType,
      isFfa: req.body?.isFfa,
      allyTeams: req.body?.allyTeams,
      startBoxPresetIndex: req.body?.startBoxPresetIndex,
      startBoxesSetEncoded:
        typeof req.body?.startBoxesSetEncoded === 'string'
          ? req.body.startBoxesSetEncoded
          : undefined,
      modOptions: req.body?.modOptions,
      mapOptions: req.body?.mapOptions,
      presetName:
        typeof req.body?.presetName === 'string'
          ? req.body.presetName
          : undefined,
      mutators: Array.isArray(req.body?.mutators)
        ? req.body.mutators
        : undefined,
      ...(pendingEnabledUnits !== undefined
        ? { enabledCustomUnits: pendingEnabledUnits }
        : {}),
      ...(req.body?.bots !== undefined ? { initialBots: req.body.bots } : {}),
    });

    if (hasMobaModePack) {
      const built = mutatorService.buildModeArchiveForGameType(
        MOBA_MODE_PACK_ID,
        gameType,
        created.roomId,
        pendingEnabledUnits,
      );
      created.state = roomManager.updateCustomConfig(
        created.roomId,
        created.memberId,
        {
          mutators: [built.spec],
          ...(pendingEnabledUnits !== undefined &&
          pendingEnabledUnits.length > 0
            ? { enabledCustomUnits: pendingEnabledUnits }
            : {}),
        },
      );
    } else if (pendingPackIds && pendingPackIds.length > 0) {
      const stampedMutators = pendingPackIds.map(
        (packId) =>
          mutatorService.buildPackForGameType(packId, gameType, created.roomId)
            .spec,
      );
      created.state = roomManager.updateCustomConfig(
        created.roomId,
        created.memberId,
        {
          mutators: stampedMutators,
          ...(pendingEnabledUnits !== undefined
            ? { enabledCustomUnits: pendingEnabledUnits }
            : {}),
        },
      );
    } else if (pendingEnabledUnits && pendingEnabledUnits.length > 0) {
      const built = mutatorService.buildComposedUnitsForGameType(
        pendingEnabledUnits,
        gameType,
        created.roomId,
      );
      created.state = roomManager.updateCustomConfig(
        created.roomId,
        created.memberId,
        {
          mutators: [built.spec],
          enabledCustomUnits: pendingEnabledUnits,
        },
      );
    }

    if (previousRoomId && previousRoomId !== created.roomId) {
      previewCache.delete(previousRoomId);
      closeRoomSockets(previousRoomId, 'Room replaced by host');
    }

    sessionSigner.setHostCookie(req, res);
    sessionSigner.setRoomCookie(req, res, created.roomId, created.hostToken);
    res.status(201).json(created);
  };

  app.post(
    '/api/rooms/custom',
    requireHostAuthPreUpload,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        await handleCreateCustomRoom(req, res);
      } catch (err) {
        next(err);
      }
    },
  );

  app.post(
    '/api/rooms',
    requireHostAuthPreUpload,
    maybeMulter,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        if (!req.is('multipart/form-data') && req.body?.mode === 'custom') {
          await handleCreateCustomRoom(req, res);
          return;
        }

        const previousRoomId = roomManager.getActiveRoomId();
        if (previousRoomId) {
          const prevState = roomManager.getRoomState(previousRoomId);
          if (isMatchStatusActive(prevState.matchStatus)) {
            throw new RoomError(
              'ROOM_ALREADY_ACTIVE',
              'A match is currently active; stop it before creating a new room',
              409,
            );
          }
        }

        const passcode = req.body?.passcode;
        if (typeof passcode !== 'string' || passcode.trim().length === 0) {
          throw new RoomError(
            'INVALID_PASSCODE',
            'Room passcode must be non-empty',
            400,
          );
        }

        let targetFrame: number | undefined;
        if (
          req.body?.targetFrame !== undefined &&
          req.body?.targetFrame !== ''
        ) {
          const parsedFrame = Number(req.body.targetFrame);
          if (!Number.isFinite(parsedFrame)) {
            throw new RoomError(
              'INVALID_FRAME_RANGE',
              'targetFrame must be a finite number',
              400,
            );
          }
          targetFrame = parsedFrame;
        }

        const hostName =
          typeof req.body?.hostName === 'string'
            ? req.body.hostName
            : undefined;

        let demoBuffer: Buffer;
        if (req.is('multipart/form-data')) {
          const files = req.files as
            | Record<string, Express.Multer.File[]>
            | undefined;
          const file = files?.replay?.[0] ?? files?.file?.[0];
          if (!file || !file.buffer || file.buffer.length === 0) {
            throw new RoomError(
              'MISSING_REPLAY',
              'Multipart upload must include a non-empty .sdfz replay file',
              400,
            );
          }
          demoBuffer = file.buffer;
        } else if (req.body?.localReplayFile !== undefined) {
          demoBuffer = await readLocalReplayReadOnly(
            localDemosDir,
            req.body.localReplayFile,
            maxUploadBytes,
          );
        } else {
          const replayUrl = req.body?.replayUrl;
          if (typeof replayUrl !== 'string' || replayUrl.trim().length === 0) {
            throw new RoomError(
              'MISSING_REPLAY_URL',
              'Request must include a replayUrl, localReplayFile, or multipart .sdfz file',
              400,
            );
          }
          const fetched = await fetchGuardedReplay(replayUrl.trim(), {
            ...options.urlGuardOptions,
            maxBytes: maxUploadBytes,
          });
          demoBuffer = fetched.buffer;
        }

        const parsedReplay = await parseSdfzBuffer(
          demoBuffer,
          maxDecompressedBytes,
        );

        const created = roomManager.createRoom({
          parsedReplay,
          demoBuffer,
          passcode,
          targetFrame,
          hostName,
          hostPort,
          maxAIsPerWorker,
        });

        if (previousRoomId && previousRoomId !== created.roomId) {
          previewCache.delete(previousRoomId);
          closeRoomSockets(previousRoomId, 'Room replaced by host');
        }

        sessionSigner.setHostCookie(req, res);
        sessionSigner.setRoomCookie(req, res, created.roomId, created.hostToken);
        res.status(201).json(created);
      } catch (err) {
        next(err);
      }
    },
  );

  app.post(
    '/api/rooms/:id/replay',
    requireHostAuthPreUpload,
    maybeMulter,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const roomId = String(req.params.id);
        const currentState = roomManager.getRoomState(roomId);
        if (isMatchStatusActive(currentState.matchStatus)) {
          throw new RoomError(
            'MATCH_ACTIVE',
            'Stop the active match before loading a new replay',
            409,
          );
        }

        const bearer = extractToken(req);
        if (bearer) {
          const authMember = roomManager.authenticateMember(roomId, bearer);
          if (!authMember || !authMember.isHost) {
            throw new RoomError(
              'FORBIDDEN',
              'Only the host can change the room replay',
              403,
            );
          }
        }

        let targetFrame: number | undefined;
        if (
          req.body?.targetFrame !== undefined &&
          req.body?.targetFrame !== ''
        ) {
          const parsedFrame = Number(req.body.targetFrame);
          if (!Number.isFinite(parsedFrame)) {
            throw new RoomError(
              'INVALID_FRAME_RANGE',
              'targetFrame must be a finite number',
              400,
            );
          }
          targetFrame = parsedFrame;
        }

        let demoBuffer: Buffer;
        if (req.is('multipart/form-data')) {
          const files = req.files as
            | Record<string, Express.Multer.File[]>
            | undefined;
          const file = files?.replay?.[0] ?? files?.file?.[0];
          if (!file || !file.buffer || file.buffer.length === 0) {
            throw new RoomError(
              'MISSING_REPLAY',
              'Multipart upload must include a non-empty .sdfz replay file',
              400,
            );
          }
          demoBuffer = file.buffer;
        } else if (req.body?.localReplayFile !== undefined) {
          demoBuffer = await readLocalReplayReadOnly(
            localDemosDir,
            req.body.localReplayFile,
            maxUploadBytes,
          );
        } else {
          const replayUrl = req.body?.replayUrl;
          if (typeof replayUrl !== 'string' || replayUrl.trim().length === 0) {
            throw new RoomError(
              'MISSING_REPLAY_URL',
              'Request must include a replayUrl, localReplayFile, or multipart .sdfz file',
              400,
            );
          }
          const fetched = await fetchGuardedReplay(replayUrl.trim(), {
            ...options.urlGuardOptions,
            maxBytes: maxUploadBytes,
          });
          demoBuffer = fetched.buffer;
        }

        const parsedReplay = await parseSdfzBuffer(
          demoBuffer,
          maxDecompressedBytes,
        );

        const state = roomManager.replaceReplay(roomId, {
          parsedReplay,
          demoBuffer,
          targetFrame,
        });

        previewCache.delete(roomId);
        broadcastToRoom(roomId, { type: 'room_state', state });
        res.status(200).json({ state });
      } catch (err) {
        next(err);
      }
    },
  );

  app.get(
    '/api/rooms/:id',
    async (req: Request<{ id: string }>, res: Response, next: NextFunction) => {
      try {
        const roomId = req.params.id;
        const token = extractToken(req);
        if (!roomManager.authenticateMember(roomId, token)) {
          sendUnauthorized(res, 'Valid join token required');
          return;
        }
        res.json({ state: roomManager.getRoomState(roomId) });
      } catch (err) {
        next(err);
      }
    },
  );

  app.post(
    '/api/rooms/:id/join',
    async (req: Request<{ id: string }>, res: Response, next: NextFunction) => {
      try {
        const ip = getClientIp(req);
        const rateCheck = authRateLimiter.check(ip);
        if (!rateCheck.allowed) {
          sendRateLimited(res, rateCheck.retryAfterSeconds);
          return;
        }

        let result;
        try {
          result = roomManager.joinRoom(
            req.params.id,
            req.body?.passcode,
            req.body?.displayName,
            {
              asSpectator: req.body?.asSpectator === true,
            },
          );
        } catch (err) {
          if (
            err instanceof RoomError &&
            (err.code === 'INVALID_PASSCODE' || err.code === 'ROOM_NOT_FOUND')
          ) {
            await failAuth(req, res, err.statusCode, err.code, err.message);
            return;
          }
          throw err;
        }

        if (result.liveSpectatorAuth && matchController.addLiveSpectator) {
          await matchController.addLiveSpectator(
            req.params.id,
            result.liveSpectatorAuth.name,
            result.liveSpectatorAuth.password,
            result.liveSpectatorAuth.playerNum,
          );
        }

        authRateLimiter.recordMemberSuccess(ip);
        sessionSigner.setRoomCookie(
          req,
          res,
          req.params.id,
          result.joinToken,
        );
        broadcastToRoom(req.params.id, {
          type: 'room_state',
          state: result.state,
        });
        res.json({
          memberId: result.memberId,
          joinToken: result.joinToken,
          state: result.state,
          joinedAsSpectator: result.joinedAsSpectator,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  app.get(
    '/api/rooms/:id/launch',
    async (req: Request<{ id: string }>, res: Response, next: NextFunction) => {
      try {
        const roomId = req.params.id;
        const token = extractToken(req);
        const hostIp = options.hostIp ?? (req.hostname || '127.0.0.1');
        let payload;
        try {
          payload = roomManager.getLaunchPayload(roomId, token, hostIp);
        } catch (err) {
          if (
            err instanceof RoomError &&
            (err.code === 'UNAUTHORIZED' || err.code === 'ROOM_NOT_FOUND')
          ) {
            sendUnauthorized(res, err.message, err.statusCode, err.code);
            return;
          }
          throw err;
        }
        const roomStateForLaunch = roomManager.getRoomState(roomId);
        if (
          roomStateForLaunch.mode === 'custom' &&
          roomStateForLaunch.customLobby?.gameMode === 'moba' &&
          mutatorService.hasModePack(MOBA_MODE_PACK_ID)
        ) {
          const built = mutatorService.buildModeArchiveForGameType(
            MOBA_MODE_PACK_ID,
            roomStateForLaunch.customLobby.gameType,
            roomId,
            roomStateForLaunch.customLobby.enabledCustomUnits,
          );
          payload = { ...payload, mutators: [built.spec] };
        }
        const auth = roomManager.authenticateMember(roomId, token);
        const clientHint =
          (
            req.header('x-within-reason-client') ??
            req.header('x-bar-resume-client')
          )
            ?.trim()
            .toLowerCase() ?? '';
        if (auth && clientHint !== 'web-preview') {
          const newVer =
            req.header('x-within-reason-launcher-version')?.trim() ?? '';
          const legacyVer =
            req.header('x-bar-resume-launcher-version')?.trim() ?? '';
          const rawVer = newVer || legacyVer;
          const ua = req.header('user-agent')?.trim() ?? '';
          const isLegacyClient =
            (!newVer && legacyVer.length > 0) ||
            /^bar-resume-launcher\//i.test(ua);
          const isNativeLauncher =
            rawVer.length > 0 ||
            /^(within-reason-launcher\/|bar-resume-launcher\/|Go-http-client\/)/i.test(
              ua,
            );
          if (isNativeLauncher) {
            const uaMatch =
              /^(?:within-reason-launcher|bar-resume-launcher)\/([^\s]+)/i.exec(
                ua,
              );
            const launcherVersion =
              rawVer.length > 0 ? rawVer : uaMatch ? uaMatch[1] : null;
            const outdated =
              isLegacyClient ||
              isLauncherVersionOutdated(
                launcherVersion,
                MIN_RECOMMENDED_LAUNCHER_VERSION,
              );
            const handshakeMsg: ServerWsMessage = {
              type: 'launcher_handshake',
              launcherVersion,
              minRecommendedVersion: MIN_RECOMMENDED_LAUNCHER_VERSION,
              outdated,
            };
            for (const c of clients) {
              if (c.roomId === roomId && c.memberId === auth.memberId) {
                sendWs(c.ws, handshakeMsg);
              }
            }
          }
        }
        res.json(payload);
      } catch (err) {
        next(err);
      }
    },
  );

  app.get(
    '/api/rooms/:id/preview',
    async (req: Request<{ id: string }>, res: Response, next: NextFunction) => {
      try {
        const roomId = req.params.id;
        const token = extractToken(req);
        if (!roomManager.authenticateMember(roomId, token)) {
          sendUnauthorized(res, 'Valid join token required');
          return;
        }

        const roomState = roomManager.getRoomState(roomId);
        if (roomState.mode === 'custom') {
          res.status(400).json({
            error: 'NOT_RESUME_ROOM',
            code: 'NOT_RESUME_ROOM',
            message: 'Preview data is only available for replay-resume rooms',
          });
          return;
        }

        const cached = previewCache.get(roomId);
        if (cached) {
          res.json(cached);
          return;
        }

        const parsedReplay = roomManager.getParsedReplay(roomId);
        const resolvedMap = await mapMetadata
          .resolveMap(parsedReplay.summary.mapName)
          .catch(() => null);

        const preview = extractPreviewData(parsedReplay, {
          widthElmos: resolvedMap?.widthElmos ?? null,
          heightElmos: resolvedMap?.heightElmos ?? null,
          hasMinimapImage: resolvedMap !== null,
        });

        previewCache.set(roomId, preview);
        res.json(preview);
      } catch (err) {
        next(err);
      }
    },
  );

  app.get(
    '/api/rooms/:id/minimap',
    async (req: Request<{ id: string }>, res: Response, next: NextFunction) => {
      try {
        const roomId = req.params.id;
        const token = extractToken(req);
        if (!roomManager.authenticateMember(roomId, token)) {
          sendUnauthorized(res, 'Valid join token required');
          return;
        }

        const roomState = roomManager.getRoomState(roomId);
        const mapName =
          roomState.mode === 'custom'
            ? roomState.customLobby?.mapName
            : roomManager.getParsedReplay(roomId).summary.mapName;
        const img = mapName
          ? await mapMetadata.getMinimapImage(mapName).catch(() => null)
          : null;

        if (!img) {
          res.status(404).json({
            error: 'MINIMAP_UNAVAILABLE',
            message: 'Minimap image is not available for this map',
          });
          return;
        }

        res.setHeader('Content-Type', 'image/jpeg');
        res.setHeader('Cache-Control', 'private, max-age=3600');
        res.send(img);
      } catch (err) {
        next(err);
      }
    },
  );

  const staticDir = options.staticDir ?? resolveDefaultStaticDir();
  if (staticDir && fs.existsSync(staticDir)) {
    app.use(express.static(staticDir));
    app.get('/{*splat}', (req: Request, res: Response, next: NextFunction) => {
      if (
        req.path.startsWith('/api/') ||
        req.path.startsWith('/ws') ||
        req.path === '/downloads' ||
        req.path.startsWith('/downloads/')
      ) {
        next();
        return;
      }
      const indexFile = path.join(staticDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
        return;
      }
      next();
    });
  }

  app.use(
    (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
      if (err instanceof MulterError) {
        const status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
        res.status(status).json({ error: err.code, message: err.message });
        return;
      }
      if (err instanceof RoomError) {
        res
          .status(err.statusCode)
          .json({ error: err.code, message: err.message });
        return;
      }
      if (err instanceof UrlGuardError) {
        res
          .status(err.statusCode)
          .json({ error: err.code, message: err.message });
        return;
      }
      if (err instanceof InvalidReplayError) {
        res.status(400).json({ error: err.code, message: err.message });
        return;
      }
      if (
        typeof err === 'object' &&
        err !== null &&
        ((err as { status?: unknown }).status === 413 ||
          (err as { type?: unknown }).type === 'entity.too.large')
      ) {
        res.status(413).json({
          error: 'PAYLOAD_TOO_LARGE',
          message:
            err instanceof Error
              ? err.message
              : 'Request payload exceeds size limit',
        });
        return;
      }
      if (
        err instanceof SyntaxError &&
        'status' in err &&
        (err as { status?: number }).status === 400
      ) {
        res.status(400).json({
          error: 'INVALID_JSON',
          message: 'Malformed JSON request body',
        });
        return;
      }
      const message =
        err instanceof Error ? err.message : 'Internal server error';
      res.status(500).json({ error: 'INTERNAL_ERROR', message });
    },
  );

  server.on('upgrade', (req, socket, head) => {
    let url: URL;
    try {
      url = new URL(req.url ?? '/', 'http://localhost');
    } catch {
      socket.destroy();
      return;
    }

    if (url.pathname !== '/ws') {
      socket.destroy();
      return;
    }

    const ip = getUpgradeClientIp(req);
    const rateCheck = authRateLimiter.check(ip);
    if (!rateCheck.allowed) {
      socket.write(
        `HTTP/1.1 429 Too Many Requests\r\nRetry-After: ${rateCheck.retryAfterSeconds}\r\nConnection: close\r\n\r\n`,
      );
      socket.destroy();
      return;
    }

    const roomId = url.searchParams.get('room') ?? '';
    const token = url.searchParams.get('token') ?? '';
    const auth = roomManager.authenticateMember(roomId, token);

    if (!auth) {
      socket.write(
        'HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n',
      );
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req, roomId, auth);
    });
  });

  wss.on(
    'connection',
    (
      ws: WebSocket,
      _req: http.IncomingMessage,
      roomId: string,
      auth: { memberId: string; isHost: boolean },
    ) => {
      const client: ConnectedClient = {
        ws,
        roomId,
        memberId: auth.memberId,
        isHost: auth.isHost,
      };
      clients.add(client);

      const connectedState = roomManager.setMemberConnected(
        roomId,
        auth.memberId,
        true,
      );
      if (connectedState) {
        sendWs(ws, { type: 'room_state', state: connectedState });
        broadcastToRoom(
          roomId,
          { type: 'room_state', state: connectedState },
          ws,
        );
      }

      ws.on('message', async (raw) => {
        try {
          let parsed: unknown;
          try {
            parsed = JSON.parse(raw.toString('utf8'));
          } catch {
            throw new RoomError(
              'INVALID_JSON',
              'WebSocket message must be valid JSON',
              400,
            );
          }

          if (
            typeof parsed !== 'object' ||
            parsed === null ||
            typeof (parsed as { type?: unknown }).type !== 'string'
          ) {
            throw new RoomError(
              'INVALID_MESSAGE',
              'WebSocket message must have a string type',
              400,
            );
          }

          const msg = parsed as ClientWsMessage;

          switch (msg.type) {
            case 'set_timestamp': {
              if (!Number.isFinite(msg.targetFrame)) {
                throw new RoomError(
                  'INVALID_MESSAGE',
                  'targetFrame must be a finite number',
                  400,
                );
              }
              const nextState = roomManager.setTimestamp(
                roomId,
                auth.memberId,
                msg.targetFrame,
              );
              broadcastToRoom(roomId, {
                type: 'room_state',
                state: nextState,
              });
              break;
            }

            case 'claim_slot': {
              if (!Number.isInteger(msg.playerNum)) {
                throw new RoomError(
                  'INVALID_MESSAGE',
                  'playerNum must be an integer',
                  400,
                );
              }
              const nextState = roomManager.claimSlot(
                roomId,
                auth.memberId,
                msg.playerNum,
              );
              broadcastToRoom(roomId, {
                type: 'room_state',
                state: nextState,
              });
              break;
            }

            case 'claim_spectator': {
              const nextState = roomManager.claimSpectator(
                roomId,
                auth.memberId,
              );
              broadcastToRoom(roomId, {
                type: 'room_state',
                state: nextState,
              });
              break;
            }

            case 'unclaim_slot': {
              if (
                msg.playerNum !== undefined &&
                !Number.isInteger(msg.playerNum)
              ) {
                throw new RoomError(
                  'INVALID_MESSAGE',
                  'playerNum must be an integer when provided',
                  400,
                );
              }
              const nextState = roomManager.unclaimSlot(
                roomId,
                auth.memberId,
                msg.playerNum,
              );
              broadcastToRoom(roomId, {
                type: 'room_state',
                state: nextState,
              });
              break;
            }

            case 'set_slot_mode': {
              if (
                !Number.isInteger(msg.playerNum) ||
                (msg.mode !== 'ai' && msg.mode !== 'unclaimed')
              ) {
                throw new RoomError(
                  'INVALID_MESSAGE',
                  'set_slot_mode requires integer playerNum and mode ai|unclaimed',
                  400,
                );
              }
              const validatedAi = validateAiSlotInputs(
                msg.aiShortName,
                msg.aiVersion,
                msg.aiOptions,
              );
              const nextState = roomManager.setSlotMode(
                roomId,
                auth.memberId,
                msg.playerNum,
                msg.mode,
                validatedAi.aiShortName,
                validatedAi.aiVersion,
                validatedAi.aiOptions,
              );
              broadcastToRoom(roomId, {
                type: 'room_state',
                state: nextState,
              });
              break;
            }

            case 'set_all_unclaimed_mode': {
              if (msg.mode !== 'ai' && msg.mode !== 'unclaimed') {
                throw new RoomError(
                  'INVALID_MESSAGE',
                  'set_all_unclaimed_mode requires mode ai|unclaimed',
                  400,
                );
              }
              const validatedAi = validateAiSlotInputs(
                msg.aiShortName,
                msg.aiVersion,
                undefined,
              );
              const nextState = roomManager.setAllUnclaimedMode(
                roomId,
                auth.memberId,
                msg.mode,
                validatedAi.aiShortName,
                validatedAi.aiVersion,
              );
              broadcastToRoom(roomId, {
                type: 'room_state',
                state: nextState,
              });
              break;
            }

            case 'set_ready': {
              if (typeof msg.ready !== 'boolean') {
                throw new RoomError(
                  'INVALID_MESSAGE',
                  'set_ready requires boolean ready',
                  400,
                );
              }
              const nextState = roomManager.setReady(
                roomId,
                auth.memberId,
                msg.ready,
              );
              broadcastToRoom(roomId, {
                type: 'room_state',
                state: nextState,
              });
              break;
            }

            case 'update_custom_config': {
              let resolvedMutators: MutatorArchiveSpec[] | null | undefined;
              let resolvedEnabledUnits: string[] | null | undefined;
              const prevState = roomManager.getRoomState(roomId);
              const isMoba = prevState.customLobby?.gameMode === 'moba';
              const hasMobaModePack =
                isMoba && mutatorService.hasModePack(MOBA_MODE_PACK_ID);
              const effectiveGameType =
                typeof msg.gameType === 'string' && msg.gameType.trim()
                  ? msg.gameType.trim()
                  : prevState.customLobby?.gameType ?? '';

              if (hasMobaModePack) {
                let nextEnabledUnits: string[];
                if (msg.enabledCustomUnits !== undefined) {
                  if (!Array.isArray(msg.enabledCustomUnits)) {
                    throw new RoomError(
                      'INVALID_MESSAGE',
                      'enabledCustomUnits must be an array of unit IDs',
                      400,
                    );
                  }
                  nextEnabledUnits = Array.from(
                    new Set(
                      msg.enabledCustomUnits
                        .filter((id): id is string => typeof id === 'string')
                        .map((id) => id.trim())
                        .filter((id) => id.length > 0),
                    ),
                  );
                  resolvedEnabledUnits = nextEnabledUnits;
                } else if (msg.mutatorIds !== undefined) {
                  if (!Array.isArray(msg.mutatorIds)) {
                    throw new RoomError(
                      'INVALID_MESSAGE',
                      'mutatorIds must be an array of pack IDs',
                      400,
                    );
                  }
                  const uniqueIds = Array.from(
                    new Set(
                      msg.mutatorIds
                        .filter((id): id is string => typeof id === 'string')
                        .map((id) => id.trim())
                        .filter((id) => id.length > 0),
                    ),
                  );
                  const unitPackIds = uniqueIds.filter(
                    (id) => id !== MOBA_MODE_PACK_ID,
                  );
                  try {
                    nextEnabledUnits =
                      unitPackIds.length > 0
                        ? mutatorService.resolveUnitIdsForPacks(unitPackIds)
                        : [];
                  } catch (err) {
                    throw new RoomError(
                      'INVALID_MUTATOR',
                      err instanceof Error ? err.message : String(err),
                      400,
                    );
                  }
                  resolvedEnabledUnits = nextEnabledUnits;
                } else {
                  nextEnabledUnits =
                    prevState.customLobby?.enabledCustomUnits ?? [];
                }

                try {
                  const built = mutatorService.buildModeArchiveForGameType(
                    MOBA_MODE_PACK_ID,
                    effectiveGameType,
                    roomId,
                    nextEnabledUnits,
                  );
                  resolvedMutators = [built.spec];
                } catch (err) {
                  throw new RoomError(
                    'INVALID_MUTATOR',
                    err instanceof Error ? err.message : String(err),
                    400,
                  );
                }
              } else if (msg.enabledCustomUnits !== undefined) {
                if (!Array.isArray(msg.enabledCustomUnits)) {
                  throw new RoomError(
                    'INVALID_MESSAGE',
                    'enabledCustomUnits must be an array of unit IDs',
                    400,
                  );
                }
                const uniqueUnits = Array.from(
                  new Set(
                    msg.enabledCustomUnits
                      .filter((id): id is string => typeof id === 'string')
                      .map((id) => id.trim())
                      .filter((id) => id.length > 0),
                  ),
                );
                if (uniqueUnits.length === 0) {
                  resolvedMutators = [];
                  resolvedEnabledUnits = [];
                } else {
                  try {
                    const built = mutatorService.buildComposedUnitsForGameType(
                      uniqueUnits,
                      effectiveGameType,
                      roomId,
                    );
                    resolvedMutators = [built.spec];
                    resolvedEnabledUnits = uniqueUnits;
                  } catch (err) {
                    throw new RoomError(
                      'INVALID_MUTATOR',
                      err instanceof Error ? err.message : String(err),
                      400,
                    );
                  }
                }
              } else if (msg.mutatorIds !== undefined) {
                if (!Array.isArray(msg.mutatorIds)) {
                  throw new RoomError(
                    'INVALID_MESSAGE',
                    'mutatorIds must be an array of pack IDs',
                    400,
                  );
                }
                const uniqueIds = Array.from(
                  new Set(
                    msg.mutatorIds
                      .filter((id): id is string => typeof id === 'string')
                      .map((id) => id.trim())
                      .filter((id) => id.length > 0),
                  ),
                );
                if (uniqueIds.length === 0) {
                  resolvedMutators = null;
                  resolvedEnabledUnits = [];
                } else {
                  resolvedMutators = uniqueIds.map((packId) => {
                    try {
                      return mutatorService.buildPackForGameType(
                        packId,
                        effectiveGameType,
                        roomId,
                      ).spec;
                    } catch (err) {
                      throw new RoomError(
                        'INVALID_MUTATOR',
                        err instanceof Error ? err.message : String(err),
                        400,
                      );
                    }
                  });
                  resolvedEnabledUnits =
                    mutatorService.resolveUnitIdsForPacks(uniqueIds);
                }
              } else if (msg.gameType !== undefined) {
                const prevMutators = prevState.customLobby?.mutators ?? [];
                const prevEnabledUnits =
                  prevState.customLobby?.enabledCustomUnits ?? [];
                if (
                  prevEnabledUnits.length > 0 &&
                  (prevMutators.length === 0 ||
                    prevMutators.some((m) => m.id.startsWith('custom-units-')))
                ) {
                  try {
                    const built = mutatorService.buildComposedUnitsForGameType(
                      prevEnabledUnits,
                      effectiveGameType,
                      roomId,
                    );
                    resolvedMutators = [built.spec];
                  } catch (err) {
                    throw new RoomError(
                      'INVALID_MUTATOR',
                      err instanceof Error ? err.message : String(err),
                      400,
                    );
                  }
                } else if (prevMutators.length > 0) {
                  // Re-stamp active mutators whenever base gameType changes
                  resolvedMutators = prevMutators.map(
                    (m) =>
                      mutatorService.buildPackForGameType(
                        m.id,
                        effectiveGameType,
                        roomId,
                      ).spec,
                  );
                }
              }

              const nextState = roomManager.updateCustomConfig(
                roomId,
                auth.memberId,
                {
                  title: msg.title,
                  mapName: msg.mapName,
                  mapFileName: msg.mapFileName,
                  gameType: msg.gameType,
                  startPosType: msg.startPosType,
                  isFfa: msg.isFfa,
                  startBoxPresetIndex: msg.startBoxPresetIndex,
                  startBoxesSetEncoded: msg.startBoxesSetEncoded,
                  allyTeams: msg.allyTeams,
                  mapOptions: msg.mapOptions,
                  presetName: msg.presetName,
                  ...(resolvedMutators !== undefined
                    ? { mutators: resolvedMutators }
                    : {}),
                  ...(resolvedEnabledUnits !== undefined
                    ? { enabledCustomUnits: resolvedEnabledUnits }
                    : {}),
                },
              );
              broadcastToRoom(roomId, {
                type: 'room_state',
                state: nextState,
              });
              break;
            }

            case 'set_mod_options': {
              const nextState = roomManager.setModOptions(
                roomId,
                auth.memberId,
                msg.updates,
                msg.replaceAll,
                msg.presetName,
              );
              broadcastToRoom(roomId, {
                type: 'room_state',
                state: nextState,
              });
              break;
            }

            case 'add_ai_slot': {
              if (!Number.isInteger(msg.allyTeamId)) {
                throw new RoomError(
                  'INVALID_MESSAGE',
                  'add_ai_slot requires integer allyTeamId',
                  400,
                );
              }
              const nextState = roomManager.addAiSlot(roomId, auth.memberId, {
                allyTeamId: msg.allyTeamId,
                aiShortName: msg.aiShortName,
                aiVersion: msg.aiVersion,
                aiKind: msg.aiKind,
                aiOptions: msg.aiOptions,
                faction: msg.faction,
                handicap: msg.handicap,
                lane: msg.lane,
              });
              broadcastToRoom(roomId, {
                type: 'room_state',
                state: nextState,
              });
              break;
            }

            case 'remove_slot': {
              if (!Number.isInteger(msg.playerNum)) {
                throw new RoomError(
                  'INVALID_MESSAGE',
                  'remove_slot requires integer playerNum',
                  400,
                );
              }
              const nextState = roomManager.removeSlot(
                roomId,
                auth.memberId,
                msg.playerNum,
              );
              broadcastToRoom(roomId, {
                type: 'room_state',
                state: nextState,
              });
              break;
            }

            case 'set_ally_team_count': {
              if (!Number.isInteger(msg.count)) {
                throw new RoomError(
                  'INVALID_MESSAGE',
                  'set_ally_team_count requires integer count',
                  400,
                );
              }
              const nextState = roomManager.setAllyTeamCount(
                roomId,
                auth.memberId,
                msg.count,
                msg.startBoxes,
                msg.startBoxPresetIndex,
                msg.startBoxesSetEncoded,
              );
              broadcastToRoom(roomId, {
                type: 'room_state',
                state: nextState,
              });
              break;
            }

            case 'move_to_team': {
              if (
                !Number.isInteger(msg.allyTeamId) ||
                (msg.playerNum !== undefined && !Number.isInteger(msg.playerNum))
              ) {
                throw new RoomError(
                  'INVALID_MESSAGE',
                  'move_to_team requires integer allyTeamId and optional integer playerNum',
                  400,
                );
              }
              const nextState = roomManager.moveToTeam(
                roomId,
                auth.memberId,
                msg.allyTeamId,
                msg.playerNum,
              );
              broadcastToRoom(roomId, {
                type: 'room_state',
                state: nextState,
              });
              break;
            }

            case 'update_slot_settings': {
              if (
                msg.playerNum !== undefined &&
                !Number.isInteger(msg.playerNum)
              ) {
                throw new RoomError(
                  'INVALID_MESSAGE',
                  'playerNum must be an integer when provided',
                  400,
                );
              }
              const nextState = roomManager.updateSlotSettings(
                roomId,
                auth.memberId,
                {
                  playerNum: msg.playerNum,
                  faction: msg.faction,
                  rgbColor: msg.rgbColor,
                  handicap: msg.handicap,
                  aiShortName: msg.aiShortName,
                  aiVersion: msg.aiVersion,
                  aiKind: msg.aiKind,
                  aiOptions: msg.aiOptions,
                  lane: msg.lane,
                },
              );
              broadcastToRoom(roomId, {
                type: 'room_state',
                state: nextState,
              });
              break;
            }

            case 'balance_teams': {
              const nextState = roomManager.balanceTeams(roomId, auth.memberId);
              broadcastToRoom(roomId, {
                type: 'room_state',
                state: nextState,
              });
              break;
            }

            case 'send_chat': {
              const message = roomManager.addChatMessage(
                roomId,
                auth.memberId,
                msg.text,
              );
              broadcastToRoom(roomId, {
                type: 'chat_message',
                message,
              });
              break;
            }

            case 'kick_member': {
              if (
                typeof msg.memberId !== 'string' ||
                msg.memberId.length === 0
              ) {
                throw new RoomError(
                  'INVALID_MESSAGE',
                  'kick_member requires non-empty memberId',
                  400,
                );
              }
              const { state: nextState } = roomManager.kickMember(
                roomId,
                auth.memberId,
                msg.memberId,
              );
              for (const c of [...clients]) {
                if (c.roomId === roomId && c.memberId === msg.memberId) {
                  c.ws.close(4003, 'Kicked by host');
                }
              }
              broadcastToRoom(roomId, {
                type: 'room_state',
                state: nextState,
              });
              break;
            }

            case 'start_match': {
              if (!auth.isHost) {
                throw new RoomError(
                  'FORBIDDEN',
                  'Only the host can start the match',
                  403,
                );
              }
              const currentState = roomManager.getRoomState(roomId);
              if (isMatchStatusActive(currentState.matchStatus)) {
                throw new RoomError(
                  'MATCH_ACTIVE',
                  'Match is already running',
                  409,
                );
              }

              const emitStatus: MatchControllerContext['emitStatus'] = (
                status,
                detail,
                currentFrame,
                targetFrame,
                matchError,
                telemetry,
              ) => {
                const updated = roomManager.updateMatchStatus(
                  roomId,
                  status,
                  detail,
                  currentFrame,
                  matchError,
                  telemetry,
                );
                if (!updated) {
                  return;
                }
                broadcastToRoom(roomId, {
                  type: 'room_state',
                  state: updated,
                });
                broadcastToRoom(roomId, {
                  type: 'match_status',
                  status,
                  detail,
                  currentFrame,
                  targetFrame,
                  ...(telemetry ? { telemetry } : {}),
                });
              };

              const emitTelemetry: MatchControllerContext['emitTelemetry'] = (
                telemetry,
              ) => {
                const updated = roomManager.updateMatchTelemetry(
                  roomId,
                  telemetry,
                );
                if (!updated) {
                  return;
                }
                broadcastToRoom(roomId, {
                  type: 'room_state',
                  state: updated,
                });
              };

              const emptyTelemetry: MatchTelemetry = {
                connectedPlayerNums: [],
                syncProgress: null,
                recentLogs: [],
              };

              if (currentState.mode === 'custom') {
                const plan = roomManager.buildCustomLaunchPlan(roomId);
                const waitingState = roomManager.updateMatchStatus(
                  roomId,
                  'WAITING_FOR_CLIENTS',
                  'Starting server and waiting for clients',
                  undefined,
                  undefined,
                  emptyTelemetry,
                );
                if (waitingState) {
                  broadcastToRoom(roomId, {
                    type: 'room_state',
                    state: waitingState,
                  });
                }
                broadcastToRoom(roomId, {
                  type: 'match_status',
                  status: 'WAITING_FOR_CLIENTS',
                  detail: 'Starting server and waiting for clients',
                  targetFrame: 0,
                  telemetry: emptyTelemetry,
                });

                let customMutatorArchives: CustomMutatorMountSpec[] | undefined;
                if (
                  currentState.customLobby?.gameMode === 'moba' &&
                  mutatorService.hasModePack(MOBA_MODE_PACK_ID)
                ) {
                  const custom = currentState.customLobby;
                  const built = mutatorService.buildModeArchiveForGameType(
                    MOBA_MODE_PACK_ID,
                    custom.gameType,
                    roomId,
                    custom.enabledCustomUnits,
                  );
                  customMutatorArchives = [
                    {
                      fileName: built.spec.fileName,
                      archivePath: built.archivePath,
                      gameType: built.spec.gameType,
                    },
                  ];
                } else if (
                  currentState.customLobby?.mutators &&
                  currentState.customLobby.mutators.length > 0
                ) {
                  const custom = currentState.customLobby;
                  customMutatorArchives = custom.mutators!.map((m) => {
                    const built =
                      custom.enabledCustomUnits &&
                      custom.enabledCustomUnits.length > 0 &&
                      m.id.startsWith('custom-units-')
                        ? mutatorService.buildComposedUnitsForGameType(
                            custom.enabledCustomUnits,
                            custom.gameType,
                            roomId,
                          )
                        : mutatorService.buildPackForGameType(
                            m.id,
                            custom.gameType,
                            roomId,
                          );
                    return {
                      fileName: built.spec.fileName,
                      archivePath: built.archivePath,
                      gameType: built.spec.gameType,
                    };
                  });
                }

                try {
                  await matchController.startMatch({
                    roomId,
                    mode: 'custom',
                    hostPort: plan.hostPort,
                    customScriptInput: plan.customScriptInput,
                    customWorkers: plan.customWorkers,
                    customHumanPlayerNums: plan.customHumanPlayerNums,
                    ...(customMutatorArchives ? { customMutatorArchives } : {}),
                    deferCustomWorkersUntilHumanJoins:
                      plan.customHumanPlayerNums.length > 0,
                    roomState: waitingState ?? currentState,
                    emitStatus,
                    emitTelemetry,
                  });
                  try {
                    const playedMap =
                      plan.customScriptInput.mapName ||
                      currentState.customLobby?.mapName;
                    if (playedMap) {
                      mapStatsStore.recordPlay(playedMap);
                    }
                  } catch {
                    // Non-fatal: map popularity tracking must not fail match start
                  }
                } catch (err) {
                  const currentStatus = roomManager.hasRoom(roomId)
                    ? roomManager.getRoomState(roomId).matchStatus
                    : 'STOPPED';
                  if (
                    err instanceof MatchCancelledError ||
                    currentStatus === 'STOPPED'
                  ) {
                    break;
                  }
                  const errMsg =
                    err instanceof Error ? err.message : String(err);
                  if (currentStatus !== 'ERROR') {
                    emitStatus('ERROR', errMsg, undefined, 0, errMsg);
                  }
                  broadcastToRoom(roomId, {
                    type: 'error',
                    code: 'MATCH_START_FAILED',
                    message: errMsg,
                  });
                }
                break;
              }

              const resumeConfig = roomManager.buildResumeConfig(roomId);
              const expectedClients =
                resumeConfig.slots.filter(
                  (s) =>
                    (s.role === 'human' || s.role === 'spectator') &&
                    Boolean(s.password),
                ).length + (resumeConfig.aiWorkers?.length ?? 0);

              if (expectedClients < 1) {
                throw new RoomError(
                  'NO_PARTICIPANTS',
                  'At least one claimed slot or AI slot is required to start',
                  400,
                );
              }

              const waitingState = roomManager.updateMatchStatus(
                roomId,
                'WAITING_FOR_CLIENTS',
                'Starting server and waiting for clients',
                undefined,
                undefined,
                emptyTelemetry,
              );
              if (waitingState) {
                broadcastToRoom(roomId, {
                  type: 'room_state',
                  state: waitingState,
                });
              }
              broadcastToRoom(roomId, {
                type: 'match_status',
                status: 'WAITING_FOR_CLIENTS',
                detail: 'Starting server and waiting for clients',
                targetFrame: currentState.targetFrame,
                telemetry: emptyTelemetry,
              });

              const aiWorkerAssignments = roomManager.getAIWorkerAssignments(
                roomId,
                resumeConfig,
              );
              const demoBuffer = roomManager.getDemoBuffer(roomId);

              try {
                await matchController.startMatch({
                  roomId,
                  mode: 'resume',
                  hostPort: resumeConfig.hostPort,
                  targetFrame: currentState.targetFrame,
                  demoBuffer,
                  resumeConfig,
                  aiWorkerAssignments,
                  roomState: waitingState ?? currentState,
                  emitStatus,
                  emitTelemetry,
                });
                try {
                  const playedMap = currentState.replay?.mapName;
                  if (playedMap) {
                    mapStatsStore.recordPlay(playedMap);
                  }
                } catch {
                  // Non-fatal: map popularity tracking must not fail match start
                }
              } catch (err) {
                const currentStatus = roomManager.hasRoom(roomId)
                  ? roomManager.getRoomState(roomId).matchStatus
                  : 'STOPPED';
                if (
                  err instanceof MatchCancelledError ||
                  currentStatus === 'STOPPED'
                ) {
                  break;
                }
                const errMsg =
                  err instanceof Error ? err.message : String(err);
                if (currentStatus !== 'ERROR') {
                  emitStatus(
                    'ERROR',
                    errMsg,
                    undefined,
                    currentState.targetFrame,
                    errMsg,
                  );
                }
                broadcastToRoom(roomId, {
                  type: 'error',
                  code: 'MATCH_START_FAILED',
                  message: errMsg,
                });
              }
              break;
            }

            case 'force_start': {
              if (!auth.isHost) {
                throw new RoomError(
                  'FORBIDDEN',
                  'Only the host can force start the match',
                  403,
                );
              }
              const currentState = roomManager.getRoomState(roomId);
              if (currentState.matchStatus !== 'WAITING_FOR_CLIENTS') {
                throw new RoomError(
                  'INVALID_STATE',
                  'Force start is only available while waiting for players to connect',
                  409,
                );
              }
              if (!matchController.forceStartMatch) {
                throw new RoomError(
                  'UNSUPPORTED',
                  'Force start is not supported by this match controller',
                  501,
                );
              }
              await matchController.forceStartMatch(roomId);
              break;
            }

            case 'stop_match': {
              if (!auth.isHost) {
                throw new RoomError(
                  'FORBIDDEN',
                  'Only the host can stop the match',
                  403,
                );
              }
              await matchController.stopMatch(roomId);
              if (roomManager.getRoomState(roomId).matchStatus !== 'STOPPED') {
                const stoppedState = roomManager.updateMatchStatus(
                  roomId,
                  'STOPPED',
                  'Match stopped by host',
                );
                if (stoppedState) {
                  broadcastToRoom(roomId, {
                    type: 'room_state',
                    state: stoppedState,
                  });
                }
                broadcastToRoom(roomId, {
                  type: 'match_status',
                  status: 'STOPPED',
                  detail: 'Match stopped by host',
                });
              }
              break;
            }

            default: {
              throw new RoomError(
                'INVALID_MESSAGE',
                'Unknown WebSocket message type',
                400,
              );
            }
          }
        } catch (err) {
          if (err instanceof RoomError || err instanceof InvalidReplayError) {
            sendWs(ws, {
              type: 'error',
              code: err.code,
              message: err.message,
            });
            return;
          }
          const message =
            err instanceof Error ? err.message : 'Unexpected server error';
          sendWs(ws, {
            type: 'error',
            code: 'INTERNAL_ERROR',
            message,
          });
        }
      });

      ws.on('close', () => {
        clients.delete(client);
        const stillConnected = [...clients].some(
          (c) => c.roomId === roomId && c.memberId === auth.memberId,
        );
        if (!stillConnected) {
          const disconnectedState = roomManager.setMemberConnected(
            roomId,
            auth.memberId,
            false,
          );
          if (disconnectedState) {
            broadcastToRoom(roomId, {
              type: 'room_state',
              state: disconnectedState,
            });
          }
        }
      });
    },
  );

  const close = async (): Promise<void> => {
    const activeRoomId = roomManager.getActiveRoomId();
    if (activeRoomId) {
      await matchController.stopMatch(activeRoomId).catch(() => {});
    }

    for (const client of clients) {
      client.ws.close(1001, 'Server shutting down');
    }
    clients.clear();

    await new Promise<void>((resolve) => {
      wss.close(() => resolve());
    });

    if (server.listening) {
      server.closeAllConnections?.();
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
    }
  };

  return { app, server, wss, roomManager, close };
}

function isMainEntrypoint(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  return import.meta.url === pathToFileURL(path.resolve(entry)).href;
}

if (isMainEntrypoint()) {
  const httpPort = Number(process.env.PORT ?? 3000);
  const hostPort = Number(process.env.BAR_HOST_PORT ?? DEFAULT_HOST_PORT);
  const hostIp = process.env.BAR_HOST_IP;
  const parsedMaxAIs = Number(
    process.env.WITHIN_REASON_MAX_AIS_PER_WORKER ??
      process.env.BAR_RESUME_MAX_AIS_PER_WORKER,
  );
  const maxAIsPerWorker =
    Number.isInteger(parsedMaxAIs) && parsedMaxAIs >= 1
      ? parsedMaxAIs
      : DEFAULT_MAX_AIS_PER_WORKER;
  const configuredHostSecret =
    process.env.WITHIN_REASON_HOST_SECRET ||
    process.env.BAR_RESUME_HOST_SECRET;
  const hostSecret =
    configuredHostSecret ||
    crypto.randomBytes(16).toString('hex');

  if (!configuredHostSecret) {
    console.log(`[within-reason] Generated host secret: ${hostSecret}`);
  }

  const serverApp = createServerApp({
    hostSecret,
    hostPort,
    hostIp,
    maxAIsPerWorker,
  });

  serverApp.server.listen(httpPort, '0.0.0.0', () => {
    console.log(
      `[within-reason] Lobby server listening on http://0.0.0.0:${httpPort} (UDP hostPort=${hostPort}, maxAIsPerWorker=${maxAIsPerWorker})`,
    );
  });

  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    await serverApp.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
