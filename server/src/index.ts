import { PrivacyError } from './security/privacy.js';
import { maintenanceGate } from './maintenance.js';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';
import multer, { MulterError } from 'multer';
import WebSocket, { WebSocketServer } from 'ws';

import { CAMPAIGNS, campaignForMode } from '@within-reason/shared';
import type {
  BrowserRoomMembershipSummary,
  CampaignDefinition,
  LastCompletedMatchSummary,
  MatchStatus,
  MatchTelemetry,
  ReplayPreviewData,
  ResumeConfigJson,
  RoomMode,
  RoomState,
  ServerWsMessage,
  TierStartConfig,
} from '@within-reason/shared';

import { type MapMetadataOptions, MapMetadataResolver } from './analyzer/mapMetadata.js';
import { DEFAULT_MAX_DECOMPRESSED_BYTES, InvalidReplayError } from './analyzer/sdfzParser.js';
import { UserMetricsService } from './metrics/userMetricsService.js';
import { Accounts, AccountError, type AccountOptions } from './security/accounts.js';
import { createEmailProvider } from './email/provider.js';
import { registerAdminRoutes } from './archive/adminRoutes.js';
import { MatchArchiveService, resolveArchiveConfig } from './archive/matchArchiveService.js';
import {
  MapCatalogService,
  MapStatsStore,
  ModOptionsCatalogService,
  PresetStore,
} from './catalog/index.js';
import {
  type BuiltMutatorArchive,
  MutatorService,
  TELEMETRY_FEATURE_ID,
  TIER_START_FEATURE_ID,
} from './mutators/index.js';
import {
  createMatchRunnerController,
  type CustomMatchWorkerSpec,
  type CustomMutatorMountSpec,
  findRepoRoot,
  type MatchRunnerOptions,
  type MatchRuntimeInfo,
  resolveDefaultBarDataDir,
} from './orchestrator/matchRunner.js';
import type { MatchArchiveStartMetadata } from './orchestrator/matchReportingSession.js';
import { parseMultiLobbyConfig, ServerPool } from './orchestrator/serverPool.js';
import type { GenerateCustomScriptInput } from './orchestrator/scriptGenerator.js';
import {
  type AIWorkerTeamAssignment,
  DEFAULT_MAX_AIS_PER_WORKER,
  isMatchStatusActive,
  RoomError,
  RoomManager,
  timingSafeEqualStrings,
} from './rooms/roomManager.js';
import { AuthRateLimiter, type AuthRateLimiterOptions } from './security/authRateLimiter.js';
import { BrowserSessionStore, ROOM_ACCESS_MAX_AGE_MS } from './security/browserSessionStore.js';
import {
  BROWSER_SESSION_COOKIE,
  parseCookies,
  ROOM_SESSION_COOKIE,
  SessionCookieSigner,
} from './security/sessionCookie.js';
import {
  DEFAULT_MAX_REPLAY_BYTES,
  UrlGuardError,
  type UrlGuardOptions,
} from './security/urlGuard.js';

import { sendWs, type ConnectedClient } from './websocket/send.js';
import { registerAccountRoutes } from './routes/accounts.js';
import { registerDownloadRoutes } from './routes/downloads.js';
import { registerCatalogRoutes } from './routes/catalog.js';
import { registerPresetRoutes } from './routes/presets.js';
import { registerCustomRoomRoutes } from './routes/customRooms.js';
import { registerReplayRoutes } from './routes/replays.js';
import { registerRoomRoutes } from './routes/rooms.js';
import { registerLaunchRoutes } from './routes/launch.js';
import { registerPreviewRoutes } from './routes/preview.js';
export { MIN_RECOMMENDED_LAUNCHER_VERSION, isLauncherVersionOutdated } from './routes/launch.js';

import { connectWebSockets } from './websocket/connection.js';
export type { MatchRuntimeInfo };

export interface MatchControllerContext {
  roomId: string;
  mode?: RoomMode;
  hostPort?: number;
  attemptId?: string;
  targetFrame?: number;
  demoBuffer?: Buffer;
  resumeConfig?: ResumeConfigJson;
  aiWorkerAssignments?: Map<number, AIWorkerTeamAssignment[]>;
  customScriptInput?: Omit<GenerateCustomScriptInput, 'hostPort' | 'autohostPort' | 'autohostIp'>;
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
  archiveMetadata?: MatchArchiveStartMetadata;
  onMatchArchived?: (summary: LastCompletedMatchSummary) => void;
  /** Connected defending player numbers, reported by the engine at victory. */
  onCampaignVictory?: (playerNums: number[]) => void;
  onCleanupComplete?: (attemptId?: string) => void;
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
  getRuntimeInfo?(roomId: string): MatchRuntimeInfo | null;
  stopAllMatches?(): Promise<void>;
}

export interface ServerAppOptions {
  hostSecret: string;
  adminToken?: string;
  diagnosticsToken?: string;
  diagnosticsDetailToken?: string;
  accounts?: AccountOptions;
  hostPort?: number;
  maxGameServers?: number;
  lobbyIdleTimeoutMinutes?: number;
  hostDisconnectGraceSeconds?: number;
  now?: () => number;
  roomAccessMaxAgeMs?: number;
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
  metricsDbPath?: string;
  archiveDir?: string;
  archiveMaxBytes?: number;
  matchArchiveService?: MatchArchiveService;
  staticDir?: string;
}

export type CreateServerAppOptions = ServerAppOptions;

function isValidHostSecret(expected: string, provided: unknown): boolean {
  return typeof provided === 'string' && timingSafeEqualStrings(expected, provided);
}

export interface ServerApp {
  app: express.Express;
  server: http.Server;
  wss: WebSocketServer;
  roomManager: RoomManager;
  matchArchiveService: MatchArchiveService;
  serverPool: ServerPool;
  browserSessionStore: BrowserSessionStore;
  close: () => Promise<void>;
}

const MAX_PREVIEW_CACHE_ENTRIES = 32;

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

  const showLightweightLauncher = process.env.WITHIN_REASON_SHOW_LIGHTWEIGHT_LAUNCHER === 'true';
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
  const maxUploadBytes = options.maxUploadBytes ?? DEFAULT_MAX_REPLAY_BYTES;
  const maxDecompressedBytes = options.maxDecompressedBytes ?? DEFAULT_MAX_DECOMPRESSED_BYTES;
  const poolConfig = parseMultiLobbyConfig(
    {},
    {
      basePort: options.hostPort,
      maxGameServers: options.maxGameServers,
      lobbyIdleTimeoutMinutes: options.lobbyIdleTimeoutMinutes,
      hostDisconnectGraceSeconds: options.hostDisconnectGraceSeconds,
    },
  );
  const hostPort = poolConfig.basePort;
  const now = options.now ?? (() => Date.now());
  const roomAccessMaxAgeMs = options.roomAccessMaxAgeMs ?? ROOM_ACCESS_MAX_AGE_MS;
  const maxAIsPerWorker = options.maxAIsPerWorker ?? DEFAULT_MAX_AIS_PER_WORKER;
  const barDataDir = path.resolve(
    options.barDataDir ?? options.matchRunnerOptions?.barDataDir ?? resolveDefaultBarDataDir(),
  );
  const launcherDistDir = path.resolve(
    options.launcherDistDir ?? path.join(findRepoRoot(), 'launcher', 'dist'),
  );
  const effectiveAssetCacheDir =
    options.assetCacheDir?.trim() ||
    options.matchRunnerOptions?.assetCacheDir?.trim() ||
    process.env.WITHIN_REASON_CACHE_DIR?.trim() ||
    process.env.BAR_RESUME_CACHE_DIR?.trim() ||
    undefined;
  let archiveDataDir: string | undefined;
  if (effectiveAssetCacheDir) {
    const resolvedCacheDir = path.resolve(effectiveAssetCacheDir);
    archiveDataDir =
      path.basename(resolvedCacheDir) === 'cache'
        ? path.dirname(resolvedCacheDir)
        : resolvedCacheDir;
  }
  const matchArchiveService =
    options.matchArchiveService ??
    options.matchRunnerOptions?.matchArchiveService ??
    new MatchArchiveService(
      resolveArchiveConfig({
        dataDir: archiveDataDir,
        archiveDir: options.archiveDir,
        maxBytes: options.archiveMaxBytes,
      }),
    );
  const accounts = options.accounts && new Accounts(options.accounts, now);
  const pendingMasks = matchArchiveService.recoverAccountMasks(
    accounts?.reviews().flatMap((review) => review.matches) ?? [],
  );
  let metrics: UserMetricsService | undefined;
  try {
    const file =
      options.metricsDbPath ??
      process.env.WITHIN_REASON_METRICS_DB_PATH ??
      (process.env.VITEST
        ? ':memory:'
        : path.join(
            archiveDataDir ?? path.dirname(matchArchiveService.archiveDir),
            'metrics.sqlite',
          ));
    metrics = new UserMetricsService(file, matchArchiveService.archiveDir);
    metrics.backfillFromArchive(pendingMasks);
  } catch {
    console.warn('[Metrics] Database initialization or archive import failed');
  }
  function recordLobby(state: RoomState, memberId: string, sessionId: string) {
    const host = state.members.find((member) => member.memberId === memberId);
    if (host)
      metrics?.lobby(
        host.displayName,
        state.roomId,
        state.customLobby ? (state.customLobby.gameMode ?? 'standard') : 'resume',
        state.customLobby?.mapName ?? state.replay?.mapName ?? '',
        sessionId,
      );
  }

  const matchController =
    options.matchController ??
    createMatchRunnerController({
      ...options.matchRunnerOptions,
      metrics,
      matchArchiveService,
    });

  const app = express();
  app.disable('x-powered-by');
  const trustProxy =
    options.trustProxy ??
    (process.env.TRUST_PROXY === '1' || process.env.TRUST_PROXY === 'true' ? 1 : false);
  if (trustProxy !== false) {
    app.set('trust proxy', trustProxy);
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });
  const serverPool = new ServerPool(poolConfig.basePort, poolConfig.maxGameServers);
  const previewCache = new Map<string, ReplayPreviewData>();
  const latestAttemptByRoom = new Map<string, string>();
  const closingRooms = new Set<string>();
  const clients = new Set<ConnectedClient>();
  const authRateLimiter = new AuthRateLimiter(options.authRateLimiterOptions);
  const browserSessionStore = new BrowserSessionStore({
    now,
    maxAgeMs: roomAccessMaxAgeMs,
  });
  const sessionSigner = new SessionCookieSigner(options.hostSecret, { now });

  const setPreviewCache = (roomId: string, preview: ReplayPreviewData): void => {
    if (previewCache.has(roomId)) {
      previewCache.delete(roomId);
    } else if (previewCache.size >= MAX_PREVIEW_CACHE_ENTRIES) {
      const oldestKey = previewCache.keys().next().value;
      if (oldestKey !== undefined) {
        previewCache.delete(oldestKey);
      }
    }
    previewCache.set(roomId, preview);
  };

  function campaignProgress(accountId: string) {
    if (!accounts) return undefined;
    return Object.fromEntries(
      CAMPAIGNS.map((c) => [c.id, accounts.campaignCompleted(accountId, c)]),
    );
  }

  function memberProgress(roomId: string, memberId: string, campaign: CampaignDefinition) {
    const owner = accounts?.owner(roomId, memberId);
    return accounts && owner ? accounts.campaignCompleted(owner.id, campaign) : -1;
  }

  // Personal progress belongs only on the receiving member's copy, never in
  // the common room state, match metadata, or another member's response.
  function stateForMember(state: RoomState, memberId: string): RoomState {
    const campaign = campaignForMode(state.customLobby?.gameMode);
    if (!accounts || !campaign) return state;
    return { ...state, campaignCompleted: memberProgress(state.roomId, memberId, campaign) };
  }

  const broadcastToRoom = (roomId: string, msg: ServerWsMessage, excludeWs?: WebSocket): void => {
    for (const client of clients) {
      if (client.roomId === roomId && client.ws !== excludeWs) {
        sendWs(
          client.ws,
          msg.type === 'room_state'
            ? { ...msg, state: stateForMember(msg.state, client.memberId) }
            : msg,
        );
      }
    }
  };

  const closeRoomSockets = (roomId: string, reason: string): void => {
    for (const client of [...clients]) {
      if (client.roomId === roomId) {
        client.ws.close(1000, reason);
      }
    }
  };

  const roomManager = new RoomManager({
    campaignCompleted: accounts ? memberProgress : undefined,
    canHost: accounts ? (room, member) => !!accounts.owner(room, member)?.can_host : undefined,
    now,
    hostDisconnectGraceMs: poolConfig.hostDisconnectGraceSeconds * 1000,
    lobbyIdleTimeoutMs: poolConfig.lobbyIdleTimeoutMinutes * 60_000,
    roomAccessMaxAgeMs,
    onRoomStateChanged: (roomId, state) => {
      broadcastToRoom(roomId, { type: 'room_state', state });
    },
    onAfkWarning: (roomId, remainingMs) => {
      broadcastToRoom(roomId, { type: 'afk_warning', remainingMs });
    },
    onRoomExpired: (roomId, _reason) => {
      previewCache.delete(roomId);
      latestAttemptByRoom.delete(roomId);
      mutatorService.pinRoomArchives(roomId, []);
      accounts?.unbind(roomId);
      browserSessionStore.revokeRoom(roomId);
      closeRoomSockets(roomId, 'Lobby expired due to inactivity');
    },
  });
  // Run after metrics backfill and queue archive expiry before serving reads.
  // A failed cleanup should be visible and retryable without blocking startup.
  const expireDiagnostics = () => {
    const cutoff = now() - 90 * 86_400_000;
    metrics?.expireFeedback(cutoff);
    roomManager.expireCompletedReports(cutoff);
    // Test servers that did not specify archive storage must not sweep the user's default directory.
    if (
      process.env.VITEST &&
      !options.matchArchiveService &&
      !options.matchRunnerOptions?.matchArchiveService &&
      !options.archiveDir &&
      !archiveDataDir
    )
      return Promise.resolve();
    return matchArchiveService.expireDiagnostics(cutoff).catch(() => {
      console.warn('[MatchArchive] Diagnostic expiry incomplete. Retrying on the next sweep.');
    });
  };
  let expiry = expireDiagnostics();
  const expiryTimer = setInterval(() => {
    expiry = expireDiagnostics();
  }, 60 * 60_000).unref();

  const mapMetadata = new MapMetadataResolver(options.mapMetadataOptions);
  const mapCatalogService =
    options.mapCatalogService ??
    new MapCatalogService({
      barDataDir,
      assetCacheDir: options.assetCacheDir ?? options.matchRunnerOptions?.assetCacheDir,
    });
  const modOptionsCatalogService =
    options.modOptionsCatalogService ??
    new ModOptionsCatalogService({
      barDataDir,
      assetCacheDir: options.assetCacheDir ?? options.matchRunnerOptions?.assetCacheDir,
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
          ? path.join(options.matchRunnerOptions.assetCacheDir, 'map-stats.json')
          : undefined,
    );
  const mutatorService =
    options.mutatorService ??
    new MutatorService({
      catalog: modOptionsCatalogService,
      cacheDir: options.assetCacheDir ?? options.matchRunnerOptions?.assetCacheDir,
    });

  const resolveStandardCustomMutators = (
    roomId: string,
    baseGameType: string,
    enabledUnits: readonly string[] | undefined,
    tierStart: TierStartConfig | undefined,
  ): BuiltMutatorArchive | null => {
    const unitIds = enabledUnits && enabledUnits.length > 0 ? [...enabledUnits] : [];
    const featureIds: string[] = [];
    if (tierStart) {
      featureIds.push(TIER_START_FEATURE_ID);
    }
    if (
      unitIds.length === 0 &&
      featureIds.length === 0 &&
      mutatorService.hasFeaturePack(TELEMETRY_FEATURE_ID)
    ) {
      featureIds.push(TELEMETRY_FEATURE_ID);
    }
    if (unitIds.length === 0 && featureIds.length === 0) {
      return null;
    }
    try {
      return mutatorService.buildStandardMutatorForGameType({
        unitIds,
        featureIds,
        baseGameType,
        roomId,
        gameMode: 'standard',
      });
    } catch (err) {
      throw new RoomError('INVALID_MUTATOR', err instanceof Error ? err.message : String(err), 400);
    }
  };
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

  const stopRoomMatchSafely = async (roomId: string, detail: string): Promise<void> => {
    const reservationBeforeStop = serverPool.getReservation(roomId);
    const attemptBeforeStop = reservationBeforeStop?.attemptId ?? latestAttemptByRoom.get(roomId);
    await matchController.stopMatch(roomId);
    if (reservationBeforeStop) {
      serverPool.release(reservationBeforeStop.attemptId);
      roomManager.clearMatchAttempt(roomId, reservationBeforeStop.attemptId);
    }
    if (latestAttemptByRoom.get(roomId) !== attemptBeforeStop) {
      return;
    }
    mutatorService.pinRoomArchives(roomId, []);
    if (roomManager.hasRoom(roomId) && roomManager.getRoomState(roomId).matchStatus !== 'STOPPED') {
      const stoppedState = roomManager.updateMatchStatus(roomId, 'STOPPED', detail);
      if (stoppedState) {
        broadcastToRoom(roomId, {
          type: 'room_state',
          state: stoppedState,
        });
      }
      broadcastToRoom(roomId, {
        type: 'match_status',
        status: 'STOPPED',
        detail,
      });
    }
  };

  const closeRoomAndCleanup = async (roomId: string, reason: string): Promise<boolean> => {
    if (!roomManager.hasRoom(roomId) || closingRooms.has(roomId)) {
      return false;
    }
    closingRooms.add(roomId);
    try {
      const reservationBeforeClose = serverPool.getReservation(roomId);
      await matchController.stopMatch(roomId).catch(() => {});
      if (reservationBeforeClose) {
        serverPool.release(reservationBeforeClose.attemptId);
        roomManager.clearMatchAttempt(roomId, reservationBeforeClose.attemptId);
      }
      const remainingReservation = serverPool.getReservation(roomId);
      if (remainingReservation) {
        await matchController.stopMatch(roomId).catch(() => {});
        serverPool.release(remainingReservation.attemptId);
        roomManager.clearMatchAttempt(roomId, remainingReservation.attemptId);
      }
      previewCache.delete(roomId);
      latestAttemptByRoom.delete(roomId);
      mutatorService.pinRoomArchives(roomId, []);
      accounts?.unbind(roomId);
      browserSessionStore.revokeRoom(roomId);
      closeRoomSockets(roomId, reason);
      roomManager.deleteRoom(roomId);
      return true;
    } finally {
      closingRooms.delete(roomId);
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
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader(
      'Content-Security-Policy',
      [
        "default-src 'self'",
        "script-src 'self'",
        "style-src 'self'",
        "font-src 'self'",
        "img-src 'self' data: blob: https://maps-metadata.beyondallreason.dev https://api.bar-rts.com",
        "connect-src 'self' ws: wss:",
        "frame-ancestors 'none'",
        "base-uri 'self'",
        "form-action 'self'",
      ].join('; '),
    );
    next();
  });

  const maintenance = maintenanceGate(
    now,
    (since, requireEmpty) =>
      clients.size > 0 ||
      serverPool.getCapacity().inUse > 0 ||
      roomManager
        .getAdminRoomSnapshots()
        .some(
          (room) =>
            requireEmpty ||
            room.connectedCount > 0 ||
            isMatchStatusActive(room.matchStatus) ||
            !!matchController.getRuntimeInfo?.(room.roomId) ||
            !room.idleSince ||
            !(Date.parse(room.idleSince) <= since),
        ),
  );
  if (accounts) {
    app.use('/api', (req, res, next) => {
      const site = req.headers['sec-fetch-site'];
      if (site && site !== 'same-origin' && !['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
        res.status(403).json({ message: 'Use this site to make changes.' });
        return;
      }
      next();
    });
  }
  app.use(maintenance.middleware);

  const defaultJsonParser = express.json({ limit: '1mb' });
  const largePresetJsonParser = express.json({ limit: '10mb' });
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.path === '/api/presets' || req.path === '/api/presets/import-chobby') {
      largePresetJsonParser(req, res, next);
      return;
    }
    defaultJsonParser(req, res, next);
  });

  if (accounts) {
    app.use(['/api/rooms', '/api/presets'], (req, _res, next) => {
      if (
        ['GET', 'HEAD', 'OPTIONS'].includes(req.method) ||
        /^\/api\/rooms\/[^/]+\/leave\/?$/i.test(req.originalUrl.split('?')[0]!)
      )
        return next();
      const user = accounts.current(req);
      if (user && accounts.privacy.required(user.id)) {
        return next(new AccountError(428, 'Please acknowledge the updated privacy policy.'));
      }
      next();
    });
  }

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

  const maybeMulter = (req: Request, res: Response, next: NextFunction): void => {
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

  registerAccountRoutes({
    app,
    serverPool,
    clearLegacyRoomCookieIfPresent,
    accounts,
    sessionSigner,
    roomManager,
    getValidBrowserMemberships,
    campaignProgress,
    metrics,
    matchArchiveService,
    getClientIp,
    closeInvalidSessions,
    browserSessionStore,
    showLightweightLauncher,
    authRateLimiter,
    sendRateLimited,
    isValidHostSecret,
    options,
    failAuth,
  });
  registerDownloadRoutes({
    app,
    hasAnyAuthenticatedDownloadAccess,
    sendUnauthorized,
    accounts,
    launcherDistDir,
  });
  const requireAnyAuthenticatedAccess = (req: Request, res: Response): boolean => {
    if (!hasAnyAuthenticatedDownloadAccess(req)) {
      sendUnauthorized(res, 'Sign in as host or join a room to access catalog data');
      return false;
    }
    return true;
  };

  registerCatalogRoutes({
    modOptionsCatalogService,
    app,
    requireAnyAuthenticatedAccess,
    mapCatalogService,
    mapStatsStore,
    mutatorService,
    resolveRoomMemberAuth,
    sendUnauthorized,
    roomManager,
    resolveStandardCustomMutators,
    mapMetadata,
  });
  registerPresetRoutes({
    app,
    requireAnyAuthenticatedAccess,
    presetStore,
    requireHostAuthPreUpload,
  });
  const handleCreateCustomRoom = registerCustomRoomRoutes({
    accounts,
    mutatorService,
    modOptionsCatalogService,
    mapCatalogService,
    roomManager,
    verifiedHostName,
    hostPort,
    maxAIsPerWorker,
    resolveStandardCustomMutators,
    sessionSigner,
    stateForMember,
    clearLegacyRoomCookieIfPresent,
    browserSessionStore,
    metrics,
    recordLobby,
    app,
    requireHostAuthPreUpload,
  });
  registerReplayRoutes({
    app,
    requireHostAuthPreUpload,
    maybeMulter,
    handleCreateCustomRoom,
    options,
    maxUploadBytes,
    maxDecompressedBytes,
    roomManager,
    verifiedHostName,
    hostPort,
    maxAIsPerWorker,
    accounts,
    sessionSigner,
    clearLegacyRoomCookieIfPresent,
    browserSessionStore,
    metrics,
    recordLobby,
    requireRoomEditorPreUpload,
    resolveRoomMemberAuth,
    previewCache,
    broadcastToRoom,
  });
  registerRoomRoutes({
    app,
    resolveRoomMemberAuth,
    sendUnauthorized,
    stateForMember,
    roomManager,
    accounts,
    browserSessionStore,
    clients,
    broadcastToRoom,
    closeRoomAndCleanup,
    getClientIp,
    authRateLimiter,
    sendRateLimited,
    closingRooms,
    failAuth,
    matchController,
    clearLegacyRoomCookieIfPresent,
    sessionSigner,
    metrics,
  });
  registerLaunchRoutes({
    app,
    resolveRoomMemberAuth,
    sendUnauthorized,
    options,
    roomManager,
    clients,
    showLightweightLauncher,
  });
  registerPreviewRoutes({
    app,
    resolveRoomMemberAuth,
    sendUnauthorized,
    roomManager,
    previewCache,
    setPreviewCache,
    mapMetadata,
  });
  registerAdminRoutes(app, {
    metrics,
    maintenance: maintenance.control,
    adminToken,
    diagnosticsToken,
    diagnosticsDetailToken,
    accounts,
    closeInvalidSessions,
    matchArchiveService,
    roomManager,
    authRateLimiter,
    sessionSigner,
    browserSessionStore,
    serverPool,
    getMatchRuntimeInfo: (roomId) => matchController.getRuntimeInfo?.(roomId) ?? null,
    adminStopRoomMatch: (roomId) => stopRoomMatchSafely(roomId, 'Match stopped by admin'),
    adminCloseRoom: (roomId) => closeRoomAndCleanup(roomId, 'Lobby closed by admin'),
    now,
    getClientIp,
    broadcastToRoom,
  });

  const staticDir = options.staticDir ?? resolveDefaultStaticDir();
  if (staticDir && fs.existsSync(staticDir)) {
    // The signed update feed and full desktop installers are public. The lightweight helper
    // remains on its separate authenticated /downloads route.
    app.use(
      '/desktop',
      express.static(path.join(staticDir, 'desktop'), {
        index: false,
        redirect: false,
        setHeaders(res, file) {
          if (path.basename(file) === 'update.json') {
            res.type('application/json').set('Cache-Control', 'no-store');
            return;
          }
          res.attachment(path.basename(file)).type('application/octet-stream');
        },
      }),
      (_req, res) => {
        res.sendStatus(404);
      },
    );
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
        // Keep hidden parent directories of a worktree outside the URL path.
        res.sendFile('index.html', { root: staticDir });
        return;
      }
      next();
    });
  }

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof AccountError || err instanceof PrivacyError) {
      res.status(err.status).json({ message: err.message });
      return;
    }
    if (err instanceof MulterError) {
      const status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
      res.status(status).json({ error: err.code, message: err.message });
      return;
    }
    if (err instanceof RoomError) {
      res.status(err.statusCode).json({ error: err.code, message: err.message });
      return;
    }
    if (err instanceof UrlGuardError) {
      res.status(err.statusCode).json({ error: err.code, message: err.message });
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
        message: err instanceof Error ? err.message : 'Request payload exceeds size limit',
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
    const message = err instanceof Error ? err.message : 'Internal server error';
    res.status(500).json({ error: 'INTERNAL_ERROR', message });
  });

  connectWebSockets({
    server,
    maintenance,
    accounts,
    getUpgradeClientIp,
    authRateLimiter,
    closingRooms,
    getBrowserSessionIdFromHeader,
    browserSessionStore,
    roomManager,
    wss,
    clients,
    broadcastToRoom,
    mutatorService,
    resolveStandardCustomMutators,
    closeRoomAndCleanup,
    matchController,
    stopRoomMatchSafely,
    serverPool,
    latestAttemptByRoom,
    metrics,
    mapStatsStore,
  });
  const sessionSweep = accounts && setInterval(closeInvalidSessions, 30_000).unref();

  function closeInvalidSessions() {
    if (!accounts) return;
    roomManager.reconcileHosting();
    for (const client of clients) {
      const user = accounts.owner(client.roomId, client.memberId);
      if (
        !user ||
        (!user.can_host && roomManager.getMemberRole(client.roomId, client.memberId)?.isHost)
      ) {
        client.ws.close(4001, 'Sign in again to play.');
      }
    }
  }

  const close = async (): Promise<void> => {
    const reservationsBeforeClose = serverPool.listReservations();
    if (matchController.stopAllMatches) {
      await matchController.stopAllMatches().catch(() => {});
    } else {
      const roomIds = new Set([
        ...roomManager.listRoomIds(),
        ...reservationsBeforeClose.map((r) => r.roomId),
      ]);
      await Promise.all([...roomIds].map((id) => matchController.stopMatch(id).catch(() => {})));
    }
    for (const res of serverPool.listReservations()) {
      serverPool.release(res.attemptId);
      roomManager.clearMatchAttempt(res.roomId, res.attemptId);
    }
    clearInterval(expiryTimer);
    await expiry;
    if (sessionSweep) clearInterval(sessionSweep);
    await matchArchiveService.waitForArchiveWrites();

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
    // Closing a socket recomputes campaign access and can schedule host timers.
    // Drain these callbacks before disposing rooms and their backing stores.
    roomManager.dispose();
    accounts?.close();
    metrics?.close();
  };

  return {
    app,
    server,
    wss,
    roomManager,
    matchArchiveService,
    serverPool,
    browserSessionStore,
    close,
  };
}

function isMainEntrypoint(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  return import.meta.url === pathToFileURL(path.resolve(entry)).href;
}

if (isMainEntrypoint()) {
  const httpPort = Number(process.env.PORT ?? 3000);
  const poolConfig = parseMultiLobbyConfig(process.env);
  const hostIp = process.env.BAR_HOST_IP;
  const parsedMaxAIs = Number(
    process.env.WITHIN_REASON_MAX_AIS_PER_WORKER ?? process.env.BAR_RESUME_MAX_AIS_PER_WORKER,
  );
  const maxAIsPerWorker =
    Number.isInteger(parsedMaxAIs) && parsedMaxAIs >= 1 ? parsedMaxAIs : DEFAULT_MAX_AIS_PER_WORKER;
  const configuredHostSecret =
    process.env.WITHIN_REASON_HOST_SECRET || process.env.BAR_RESUME_HOST_SECRET;
  const hostSecret = configuredHostSecret || crypto.randomBytes(16).toString('hex');

  if (!process.env.WITHIN_REASON_ADMIN_TOKEN?.trim()) {
    throw new Error('Set WITHIN_REASON_ADMIN_TOKEN to bootstrap account permissions');
  }
  const serverApp = createServerApp({
    accounts: {
      file:
        process.env.WITHIN_REASON_ACCOUNTS_DB ||
        path.join(
          process.env.WITHIN_REASON_CACHE_DIR
            ? path.dirname(process.env.WITHIN_REASON_CACHE_DIR)
            : '.test-sandbox',
          'accounts.sqlite',
        ),
      send: createEmailProvider().send,
    },
    hostSecret,
    hostPort: poolConfig.basePort,
    maxGameServers: poolConfig.maxGameServers,
    lobbyIdleTimeoutMinutes: poolConfig.lobbyIdleTimeoutMinutes,
    hostDisconnectGraceSeconds: poolConfig.hostDisconnectGraceSeconds,
    hostIp,
    maxAIsPerWorker,
  });

  serverApp.server.listen(httpPort, '0.0.0.0', () => {
    const maxPort = poolConfig.basePort + poolConfig.maxGameServers - 1;
    console.log(
      `[within-reason] Lobby server listening on http://0.0.0.0:${httpPort} (UDP ports=${poolConfig.basePort}-${maxPort}, maxGameServers=${poolConfig.maxGameServers}, idleTimeoutMin=${poolConfig.lobbyIdleTimeoutMinutes}, hostGraceSec=${poolConfig.hostDisconnectGraceSeconds}, maxAIsPerWorker=${maxAIsPerWorker})`,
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
