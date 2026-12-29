import { atlasMedia } from './catalog/atlasMedia.js';
import { PrivacyError } from './security/privacy.js';
import { maintenanceGate } from './maintenance.js';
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

import {
  CAMPAIGNS,
  campaignAllows,
  campaignForMode,
  CUSTOM_GAME_MODES,
  isCustomGameMode,
  RTD_MAP_NAME,
  SKYFAIR_CREEPS,
  SKYFAIR_TOWERS,
  tdMapForLayout,
} from '@within-reason/shared';
import type {
  BrowserRoomMembershipSummary,
  CampaignDefinition,
  ClientWsMessage,
  CustomGameMode,
  LastCompletedMatchSummary,
  MatchArchivePlayer,
  MatchStatus,
  MatchTelemetry,
  MutatorArchiveSpec,
  PublicRoomsListResponse,
  ReplayPreviewData,
  ResumeConfigJson,
  RoomMode,
  RoomState,
  ServerWsMessage,
  TierStartConfig,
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
import { UserMetricsService } from './metrics/userMetricsService.js';
import { historyHandler } from './metrics/history.js';
import { normalizePlayerKey } from '@within-reason/shared';
import { Accounts, AccountError, type AccountOptions } from './security/accounts.js';
import { createEmailProvider } from './email/provider.js';
import { ADMIN_SESSION_COOKIE, registerAdminRoutes } from './archive/adminRoutes.js';
import {
  MatchArchiveService,
  resolveArchiveConfig,
} from './archive/matchArchiveService.js';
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
import { MODE_PACK_IDS } from './mutators/modePacks.js';
import {
  createMatchRunnerController,
  type CustomMatchWorkerSpec,
  type CustomMutatorMountSpec,
  findRepoRoot,
  managedMapForMatch,
  readManagedMap,
  MatchCancelledError,
  type MatchRunnerOptions,
  type MatchRuntimeInfo,
  resolveDefaultBarDataDir,
} from './orchestrator/matchRunner.js';
import type { MatchArchiveStartMetadata } from './orchestrator/matchReportingSession.js';
import {
  parseMultiLobbyConfig,
  ServerPool,
} from './orchestrator/serverPool.js';
import type { GenerateCustomScriptInput } from './orchestrator/scriptGenerator.js';
import {
  type AIWorkerTeamAssignment,
  DEFAULT_MAX_AIS_PER_WORKER,
  isMatchStatusActive,
  GLASSWAKE_MAP_NAME,
  lastTollMap,
  TIER_START_LOCKED_MODES,
  MOBA_MAP_NAME,
  resolveNextTierStartConfig,
  RoomError,
  RoomManager,
  TD_MODE_PACK_ID,
  timingSafeEqualStrings,
  validateAiSlotInputs,
} from './rooms/roomManager.js';
import {
  AuthRateLimiter,
  type AuthRateLimiterOptions,
} from './security/authRateLimiter.js';
import {
  BrowserSessionStore,
  ROOM_ACCESS_MAX_AGE_MS,
} from './security/browserSessionStore.js';
import {
  BROWSER_SESSION_COOKIE,
  parseCookies,
  ROOM_SESSION_COOKIE,
  SessionCookieSigner,
} from './security/sessionCookie.js';
import {
  DEFAULT_MAX_REPLAY_BYTES,
  fetchGuardedReplay,
  UrlGuardError,
  type UrlGuardOptions,
} from './security/urlGuard.js';

// A pack selection must compose its units into the archive as well as set Lua options.
function withSkyfairUnits(ids: string[], options: Record<string, string | null>) {
  const selected = new Set(ids);
  if (typeof options.td_creep_pack === 'string' && options.td_creep_pack.trim() === 'skyfair') {
    for (const id of SKYFAIR_CREEPS) selected.add(id);
  }
  const towers = new Set(typeof options.td_enabled_towers === 'string'
    ? options.td_enabled_towers.split(',').map(id => id.trim()) : []);
  for (const id of SKYFAIR_TOWERS) if (towers.has(id)) selected.add(id);
  return [...selected];
}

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

interface ConnectedClient {
  ws: WebSocket;
  roomId: string;
  memberId: string;
}

const MAX_PREVIEW_CACHE_ENTRIES = 32;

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

  const showLightweightLauncher = process.env.WITHIN_REASON_SHOW_LIGHTWEIGHT_LAUNCHER === 'true';
  const adminToken = (
    options.adminToken !== undefined
      ? options.adminToken
      : (process.env.WITHIN_REASON_ADMIN_TOKEN ?? '')
  ).trim();

  const diagnosticsToken = (options.diagnosticsToken ?? process.env.WITHIN_REASON_DIAGNOSTICS_TOKEN ?? '').trim();
  const diagnosticsDetailToken = (options.diagnosticsDetailToken ??
    process.env.WITHIN_REASON_DIAGNOSTICS_DETAIL_TOKEN ?? '').trim();
  const reserved = new Set([adminToken, options.hostSecret.trim()]);
  for (const key of [diagnosticsToken, diagnosticsDetailToken]) {
    if (!key) continue;
    if (key.length < 32 || /\s/.test(key) || reserved.has(key)) {
      throw new Error('Use a separate random diagnostics token of at least 32 characters for each scope');
    }
    reserved.add(key);
  }
  const maxUploadBytes = options.maxUploadBytes ?? DEFAULT_MAX_REPLAY_BYTES;
  const maxDecompressedBytes =
    options.maxDecompressedBytes ?? DEFAULT_MAX_DECOMPRESSED_BYTES;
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
  const roomAccessMaxAgeMs =
    options.roomAccessMaxAgeMs ?? ROOM_ACCESS_MAX_AGE_MS;
  const maxAIsPerWorker = options.maxAIsPerWorker ?? DEFAULT_MAX_AIS_PER_WORKER;
  const barDataDir = path.resolve(
    options.barDataDir ??
      options.matchRunnerOptions?.barDataDir ??
      resolveDefaultBarDataDir(),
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
    accounts?.reviews().flatMap(review => review.matches) ?? [],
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
        state.customLobby
          ? (state.customLobby.gameMode ?? 'standard')
          : 'resume',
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
    (process.env.TRUST_PROXY === '1' || process.env.TRUST_PROXY === 'true'
      ? 1
      : false);
  if (trustProxy !== false) {
    app.set('trust proxy', trustProxy);
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });
  const serverPool = new ServerPool(
    poolConfig.basePort,
    poolConfig.maxGameServers,
  );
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
    return Object.fromEntries(CAMPAIGNS.map(c => [c.id, accounts.campaignCompleted(accountId, c)]));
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

  const broadcastToRoom = (
    roomId: string,
    msg: ServerWsMessage,
    excludeWs?: WebSocket,
  ): void => {
    for (const client of clients) {
      if (client.roomId === roomId && client.ws !== excludeWs) {
        sendWs(client.ws, msg.type === 'room_state'
          ? { ...msg, state: stateForMember(msg.state, client.memberId) }
          : msg);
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
    if (process.env.VITEST && !options.matchArchiveService && !options.matchRunnerOptions?.matchArchiveService &&
        !options.archiveDir && !archiveDataDir) return Promise.resolve();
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
      catalog: modOptionsCatalogService,
      cacheDir:
        options.assetCacheDir ?? options.matchRunnerOptions?.assetCacheDir,
    });

  const resolveStandardCustomMutators = (
    roomId: string,
    baseGameType: string,
    enabledUnits: readonly string[] | undefined,
    tierStart: TierStartConfig | undefined,
  ): BuiltMutatorArchive | null => {
    const unitIds =
      enabledUnits && enabledUnits.length > 0 ? [...enabledUnits] : [];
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
      throw new RoomError(
        'INVALID_MUTATOR',
        err instanceof Error ? err.message : String(err),
        400,
      );
    }
  };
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

  const clearLegacyRoomCookieIfPresent = (req: Request, res: Response): void => {
    const cookies = parseCookies(req.headers.cookie);
    if (cookies.has(ROOM_SESSION_COOKIE)) {
      sessionSigner.clearLegacyRoomCookie(req, res);
    }
  };

  const getBrowserSessionIdFromHeader = (
    cookieHeader: string | undefined,
  ): string | null => {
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
      const launcher = req.method === 'GET' &&
        /^\/api\/rooms\/[^/]+\/(?:launch$|maps\/|mutators\/)/.test(req.path);
      if (!auth || (accounts && !accounts.owner(roomId, auth.memberId, launcher ? undefined : req))) {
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
        typeof req.query.room === 'string' && req.query.room.length > 0
          ? req.query.room
          : '';
      if (explicitRoom && roomManager.authenticateMember(explicitRoom, token)) {
        return true;
      }
    }
    return false;
  };

  const stopRoomMatchSafely = async (
    roomId: string,
    detail: string,
  ): Promise<void> => {
    const reservationBeforeStop = serverPool.getReservation(roomId);
    const attemptBeforeStop =
      reservationBeforeStop?.attemptId ?? latestAttemptByRoom.get(roomId);
    await matchController.stopMatch(roomId);
    if (reservationBeforeStop) {
      serverPool.release(reservationBeforeStop.attemptId);
      roomManager.clearMatchAttempt(roomId, reservationBeforeStop.attemptId);
    }
    if (latestAttemptByRoom.get(roomId) !== attemptBeforeStop) {
      return;
    }
    if (
      roomManager.hasRoom(roomId) &&
      roomManager.getRoomState(roomId).matchStatus !== 'STOPPED'
    ) {
      const stoppedState = roomManager.updateMatchStatus(
        roomId,
        'STOPPED',
        detail,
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
        detail,
      });
    }
  };

  const closeRoomAndCleanup = async (
    roomId: string,
    reason: string,
  ): Promise<boolean> => {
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
    res.setHeader(
      'Permissions-Policy',
      'camera=(), microphone=(), geolocation=()',
    );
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

  const maintenance = maintenanceGate(now, (since, requireEmpty) =>
    clients.size > 0 || serverPool.getCapacity().inUse > 0 ||
    roomManager.getAdminRoomSnapshots().some((room) =>
      requireEmpty || room.connectedCount > 0 || isMatchStatusActive(room.matchStatus) ||
      !!matchController.getRuntimeInfo?.(room.roomId) ||
      !room.idleSince || !(Date.parse(room.idleSince) <= since),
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
    if (
      req.path === '/api/presets' ||
      req.path === '/api/presets/import-chobby'
    ) {
      largePresetJsonParser(req, res, next);
      return;
    }
    defaultJsonParser(req, res, next);
  });

  if (accounts) {
    app.use(['/api/rooms', '/api/presets'], (req, _res, next) => {
      if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) ||
          /^\/api\/rooms\/[^/]+\/leave\/?$/i.test(req.originalUrl.split('?')[0]!)) return next();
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
    if (accounts.privacy.required(user.id)) throw new AccountError(428, 'Please acknowledge the updated privacy policy.');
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

  const requireRoomEditorPreUpload = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    const roomId = String(req.params.id ?? '');
    // Let small requests drain without parsing them. An immediate close can
    // race the trailing multipart boundary and hide the response on Node 26.
    const closeUpload = req.is('multipart/form-data') &&
      !(Number(req.headers['content-length']) <= 1024 * 1024);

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

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/capacity', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(serverPool.getCapacity());
  });

  app.get('/api/rooms', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    clearLegacyRoomCookieIfPresent(req, res);
    if (!accounts) sessionSigner.renewHostCookieIfValid(req, res);
    const capacity = serverPool.getCapacity();
    const user = accounts?.current(req);
    const rooms = accounts && !user ? [] : roomManager.listRooms().map((summary) => ({
      ...summary,
      status:
        summary.status === 'waiting' && capacity.available === 0
          ? ('waiting_for_server' as const)
          : summary.status,
    }));
    const memberships = getValidBrowserMemberships(req);
    const payload: PublicRoomsListResponse = {
      ...(accounts ? { access: user ? {
        id: user.id, can_host: user.can_host, admin: user.admin, campaignProgress: campaignProgress(user.id),
      } : null } : {}),
      capacity,
      rooms,
      memberships,
    };
    res.json(payload);
  });

  if (accounts) {
    app.get(['/api/history', '/api/history/:id'], historyHandler(accounts, metrics, matchArchiveService));
    app.use('/api/account', (req, res, next) => {
      res.set('Cache-Control', 'no-store');
      if (!req.is('application/json')) {
        res.status(403).json({ message: 'Use this site to sign in.' });
        return;
      }
      next();
    });
    app.get('/api/privacy', (req, res) => {
      res.set('Cache-Control', 'no-store').json(accounts.privacy.status(accounts.current(req)?.id));
    });
    app.get('/api/privacy/:version', (req, res) => {
      res.json(accounts.privacy.document(Number(req.params.version)));
    });
    app.post('/api/account/privacy', (req, res) => {
      const user = accounts.current(req);
      if (!user) throw new AccountError(401, 'Please sign in again.');
      if (req.body?.accountId !== user.id) throw new AccountError(409, 'Account changed. Reload first.');
      accounts.privacy.acknowledge(user.id, req.body);
      res.json({ ok: true });
    });
    app.post('/api/account/code', async (req, res) => {
      res.json({ challenge: await accounts.requestCode(req.body?.email, getClientIp(req)) });
    });
    function resetBrowserAccess(req: Request, res: Response) {
      sessionSigner.clearHostCookie(req, res);
      res.clearCookie(ADMIN_SESSION_COOKIE, { path: '/api/admin' });
      res.clearCookie(BROWSER_SESSION_COOKIE);
      closeInvalidSessions();
    }
    app.post('/api/account/verify', (req, res) => {
      const result = accounts.verify(req, res);
      if ('account' in result) {
        resetBrowserAccess(req, res);
        result.account.campaignProgress = campaignProgress(result.account.id);
      }
      res.json(result);
    });
    app.post('/api/account/register', (req, res) => {
      const result = accounts.register(req, res);
      result.account.campaignProgress = campaignProgress(result.account.id);
      resetBrowserAccess(req, res);
      res.json(result);
    });
    app.post('/api/account/delete/code', async (req, res) => {
      res.json({ challenge: await accounts.requestDeletion(req, getClientIp(req)) });
    });
    app.delete('/api/account', (req, res) => {
      const matches = accounts.deleteAccount(req, res, (hashes, id) => {
        if (!metrics) throw new Error('Statistics unavailable');
        return metrics.removeAccountSessions(hashes, id);
      }, (room, member) => browserSessionStore.revokeMember(room, member));
      if (matches.length) void matchArchiveService.queueAccountMasks(matches);
      resetBrowserAccess(req, res);
      res.json({ ok: true });
    });
    app.post('/api/account/logout', (req, res) => {
      accounts.logout(req, res, req.body?.everywhere === true);
      resetBrowserAccess(req, res);
      res.json({ ok: true });
    });
  }

  app.get('/api/auth/status', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    clearLegacyRoomCookieIfPresent(req, res);
    const user = accounts?.current(req);
    const isHost = accounts ? !!user?.can_host : sessionSigner.renewHostCookieIfValid(req, res);
    const roomMemberships = getValidBrowserMemberships(req);
    const hasMemberships = Object.keys(roomMemberships).length > 0;

    res.json({
      ...(accounts ? { accountsEnabled: true,
        account: user && { ...user, campaignProgress: campaignProgress(user.id) },
        privacy: accounts.privacy.status(user?.id) } : {}),
      authenticated: !!user || isHost || hasMemberships,
      role: isHost ? 'host' : 'none',
      showLightweightLauncher,
      downloadsUnlocked: !!user || isHost || hasMemberships,
      roomMemberships,
    });
  });

  app.post('/api/auth/leave-room', (req: Request, res: Response) => {
    sessionSigner.clearLegacyRoomCookie(req, res);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true });
  });

  app.post(
    '/api/auth/host',
    async (req: Request, res: Response, next: NextFunction) => {
      if (accounts) {
        res.status(403).json({ message: 'Ask an administrator for hosting permission.' });
        return;
      }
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
    sessionSigner.clearHostCookie(req, res);
    clearLegacyRoomCookieIfPresent(req, res);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true });
  });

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
            accounts ? 'Sign in to download the launcher' : 'Sign in as host or join a room to download the launcher',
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

  const serveAtlasMedia = atlasMedia(modOptionsCatalogService);
  app.get('/api/atlas/*asset', async (req, res) => {
    if (!requireAnyAuthenticatedAccess(req, res)) return;
    await serveAtlasMedia(req, res, req.params.asset.join('/'));
  });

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

  const parseOptionalGameModeQuery = (
    raw: unknown,
  ): CustomGameMode | undefined | 'invalid' => {
    if (raw === undefined || raw === null || raw === '') {
      return undefined;
    }
    if (typeof raw !== 'string') {
      return 'invalid';
    }
    const normalized = raw.trim().toLowerCase();
    if (!normalized) {
      return undefined;
    }
    if (isCustomGameMode(normalized)) {
      return normalized;
    }
    return 'invalid';
  };

  app.get(
    '/api/catalog/mutators',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        if (!requireAnyAuthenticatedAccess(req, res)) {
          return;
        }
        const mode = parseOptionalGameModeQuery(req.query.mode);
        if (mode === 'invalid') {
          res.status(400).json({
            error: 'INVALID_GAME_MODE',
            message: `mode query parameter must be one of ${CUSTOM_GAME_MODES.join(', ')}`,
          });
          return;
        }
        res.json({
          units: mutatorService.listUnits(mode),
          mutators: mutatorService.listCatalog(),
        });
      } catch (err) {
        next(err);
      }
    },
  );

  app.get(
    '/api/catalog/custom-units',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        if (!requireAnyAuthenticatedAccess(req, res)) {
          return;
        }
        const mode = parseOptionalGameModeQuery(req.query.mode);
        if (mode === 'invalid') {
          res.status(400).json({
            error: 'INVALID_GAME_MODE',
            message: `mode query parameter must be one of ${CUSTOM_GAME_MODES.join(', ')}`,
          });
          return;
        }
        res.json({
          units: mutatorService.listUnits(mode),
        });
      } catch (err) {
        next(err);
      }
    },
  );

  app.get('/api/rooms/:id/maps/:file', (req, res) => {
    const { id, file } = req.params;
    if (!resolveRoomMemberAuth(req, id)) {
      sendUnauthorized(res, 'Valid room token required to download map');
      return;
    }
    const lobby = roomManager.getRoomState(id).customLobby;
    const map = lobby && managedMapForMatch(
      lobby.gameMode, lobby.mapName, lobby.modOptions.lt_mission,
    );
    if (!map || file !== map.fileName) {
      res.status(404).json({ error: 'MAP_NOT_FOUND', message: 'Map is not active in this room' });
      return;
    }
    res.set('Cache-Control', 'private, no-store');
    res.type('application/octet-stream').send(readManagedMap(map));
  });

  app.get(
    '/api/rooms/:id/mutators/:mutatorFile',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const roomId = String(req.params.id ?? '');
        const rawFile = String(req.params.mutatorFile ?? '');
        if (!resolveRoomMemberAuth(req, roomId)) {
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

        const roomGameMode: CustomGameMode = custom.gameMode ?? 'standard';
        const modePackId = MODE_PACK_IDS[roomGameMode];
        const built =
          modePackId &&
          mutatorService.hasModePack(modePackId) &&
          (active.id === modePackId ||
            active.id.startsWith(`${modePackId}-plus-`))
            ? mutatorService.buildModeArchiveForGameType(
                modePackId,
                custom.gameType,
                roomId,
                custom.enabledCustomUnits,
                roomGameMode,
              )
            : roomGameMode === 'standard' &&
                (active.id.startsWith('custom-std-') ||
                  active.id.startsWith('custom-units-'))
              ? resolveStandardCustomMutators(
                  roomId,
                  custom.gameType,
                  custom.enabledCustomUnits,
                  custom.tierStart,
                )
              : custom.enabledCustomUnits &&
                  custom.enabledCustomUnits.length > 0 &&
                  active.id.startsWith('custom-units-')
                ? mutatorService.buildComposedUnitsForGameType(
                    custom.enabledCustomUnits,
                    custom.gameType,
                    roomId,
                    roomGameMode,
                  )
                : mutatorService.buildPackForGameType(
                    active.id,
                    custom.gameType,
                    roomId,
                    roomGameMode,
                  );
        if (!built) {
          res.status(404).json({
            error: 'MUTATOR_NOT_FOUND',
            message: 'Requested mutator is not active on this room',
          });
          return;
        }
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

  const terrainLookup = {
    findFileName: async (name: string) => (await mapCatalogService.findMap(name))?.fileName,
  };
  app.get(['/api/catalog/map-terrain', '/api/catalog/heightmap'], async (req, res) => {
    if (!requireAnyAuthenticatedAccess(req, res)) return;
    const name = typeof req.query.map === 'string' ? req.query.map.trim() : '';
    if (!name) {
      res.status(400).json({ error: 'INVALID_MAP', message: 'Missing map query parameter' });
      return;
    }
    if (/\/heightmap\/?$/i.test(req.path)) {
      const image = await mapMetadata.getHeightmapImage(name, terrainLookup);
      if (!image) {
        res.status(404).json({ error: 'HEIGHTMAP_UNAVAILABLE', message: 'Heightmap unavailable for this map' });
        return;
      }
      res.type('image/png').set('Cache-Control', 'private, max-age=3600').send(image);
      return;
    }
    const gameType = typeof req.query.gameType === 'string' ? req.query.gameType.trim() : undefined;
    const details = await mapMetadata.getMapTerrainDetails(name, terrainLookup);
    res.json({ ...details, defaultLava: modOptionsCatalogService.getMapDefaultLavaConfig(name, gameType) });
  });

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
        const img = await mapMetadata.getMinimapImage(mapName, terrainLookup).catch(() => null);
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
          ...(req.body.tierStart !== undefined
            ? { tierStart: req.body.tierStart }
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
    const rawPasscode = req.body?.passcode;
    if (rawPasscode !== undefined && typeof rawPasscode !== 'string') {
      throw new RoomError(
        'INVALID_PASSCODE',
        'Room passcode must be a string',
        400,
      );
    }
    const passcode = rawPasscode ?? '';

    const hostName =
      typeof req.body?.hostName === 'string' ? req.body.hostName : undefined;

    let gameMode: CustomGameMode = 'standard';
    if (req.body?.gameMode !== undefined) {
      if (!isCustomGameMode(req.body.gameMode)) {
        throw new RoomError(
          'INVALID_CUSTOM_CONFIG',
          `gameMode must be one of ${CUSTOM_GAME_MODES.join(', ')}`,
          400,
        );
      }
      gameMode = req.body.gameMode;
    }
    const campaign = campaignForMode(gameMode);
    if (accounts && campaign) {
      const owner = accounts.current(req);
      if (!owner) throw new AccountError(401, 'Sign in to host a campaign.');
      const mission = req.body?.modOptions?.[campaign.missionOption] ?? campaign.missions[0];
      if (!campaignAllows(campaign, accounts.campaignCompleted(owner.id, campaign), mission)) {
        throw new RoomError('CAMPAIGN_MISSION_LOCKED', 'Complete the previous mission to unlock this one.', 403);
      }
    }
    const isStandardMode = gameMode === 'standard';
    const modePackId = MODE_PACK_IDS[gameMode];
    const hasModePack =
      modePackId !== null && mutatorService.hasModePack(modePackId);
    if (gameMode === 'siege' && !hasModePack) {
      throw new RoomError('INVALID_MUTATOR', 'Hell Raptors mode pack is unavailable', 400);
    }
    if (gameMode === 'scav' && !hasModePack) {
      throw new RoomError(
        'INVALID_MUTATOR',
        'Scavenger Siege is unavailable on this server',
        503,
      );
    }

    if (gameMode === 'rtd' || gameMode === 'glasswake' || gameMode === 'lasttoll') {
      const label = gameMode === 'lasttoll' ? 'Last Toll'
        : gameMode === 'rtd' ? 'Reverse Tower Defense' : 'Glasswake';
      if (!hasModePack) {
        throw new RoomError('INVALID_MUTATOR', `The ${label} pack is unavailable`, 400);
      }
      if (req.body.mutators !== undefined && !(Array.isArray(req.body.mutators) && !req.body.mutators.length)) {
        throw new RoomError('INVALID_MUTATOR', `${label} uses a fixed roster`, 400);
      }
    }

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
    const mapName =
      gameMode === 'moba'
        ? MOBA_MAP_NAME
        : gameMode === 'td'
          ? req.body?.modOptions?.td_variant === 'versus'
            ? req.body?.mapName ?? tdMapForLayout('versus').name
            : tdMapForLayout(req.body?.modOptions?.td_layout).name
          : typeof req.body?.mapName === 'string' && req.body.mapName.trim()
            ? req.body.mapName.trim()
            : gameMode === 'rtd' ? RTD_MAP_NAME
            : gameMode === 'lasttoll' ? lastTollMap(req.body?.modOptions?.lt_mission).name
            : gameMode === 'siege' ? 'Full Metal Plate 1.7'
            : gameMode === 'glasswake' ? GLASSWAKE_MAP_NAME : 'Supreme Isthmus v2.1';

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
      if (hasModePack && modePackId) {
        try {
          if (pendingEnabledUnits.length > 0) {
            pendingEnabledUnits = mutatorService.validateUnitIds(
              pendingEnabledUnits,
              gameMode,
            );
          }
          mutatorService.buildModeArchiveForGameType(
            modePackId,
            gameType,
            'pending',
            pendingEnabledUnits,
            gameMode,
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
          pendingEnabledUnits = mutatorService.validateUnitIds(
            pendingEnabledUnits,
            gameMode,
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
      if (hasModePack && modePackId) {
        try {
          const unitPackIds = pendingPackIds.filter((id) => id !== modePackId);
          pendingEnabledUnits =
            unitPackIds.length > 0
              ? mutatorService.resolveUnitIdsForPacks(unitPackIds)
              : [];
          mutatorService.buildModeArchiveForGameType(
            modePackId,
            gameType,
            'pending',
            pendingEnabledUnits,
            gameMode,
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
            mutatorService.buildPackForGameType(
              packId,
              gameType,
              'pending',
              gameMode,
            );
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
    } else if (hasModePack && modePackId) {
      try {
        mutatorService.buildModeArchiveForGameType(
          modePackId,
          gameType,
          'pending',
          undefined,
          gameMode,
        );
      } catch (err) {
        throw new RoomError(
          'INVALID_MUTATOR',
          err instanceof Error ? err.message : String(err),
          400,
        );
      }
    }

    let initialAllyTeams = req.body?.allyTeams;
    let initialStartBoxPresetIndex = req.body?.startBoxPresetIndex;
    let initialStartBoxesSetEncoded: string | undefined =
      typeof req.body?.startBoxesSetEncoded === 'string'
        ? req.body.startBoxesSetEncoded
        : undefined;

    if (
      isStandardMode &&
      initialAllyTeams === undefined &&
      initialStartBoxesSetEncoded === undefined
    ) {
      let seededFromCatalog = false;
      try {
        const mapEntry = await mapCatalogService.findMap(mapName);
        if (mapEntry && mapEntry.startboxesSets.length > 0) {
          const exactIdx = mapEntry.startboxesSets.findIndex(
            (s) => s.startboxes.length === 2,
          );
          const gteIdx = mapEntry.startboxesSets.findIndex(
            (s) => s.startboxes.length >= 2,
          );
          const bestIdx = exactIdx >= 0 ? exactIdx : gteIdx >= 0 ? gteIdx : 0;
          const bestSet = mapEntry.startboxesSets[bestIdx];
          if (bestSet && bestSet.startboxes.length > 0) {
            initialAllyTeams = bestSet.startboxes.map((box, idx) => ({
              allyTeamId: idx,
              name: `Team ${idx + 1}`,
              startBox: { ...box.rect },
            }));
            if (initialStartBoxPresetIndex === undefined) {
              initialStartBoxPresetIndex = bestIdx;
            }
            if (mapEntry.teiserverStartboxesEncoded) {
              initialStartBoxesSetEncoded = mapEntry.teiserverStartboxesEncoded;
            }
            seededFromCatalog = true;
          }
        }
      } catch {
        // Offline / catalog lookup failure falls back gracefully to default boxes
      }
      if (!seededFromCatalog && initialStartBoxPresetIndex === undefined) {
        initialStartBoxPresetIndex = null;
      }
    }

    if (gameMode === 'td') {
      const ids = withSkyfairUnits(pendingEnabledUnits ?? [], req.body?.modOptions ?? {});
      if (ids.length > (pendingEnabledUnits?.length ?? 0)) {
        try {
          pendingEnabledUnits = mutatorService.validateUnitIds(ids, 'td');
        } catch (err) {
          throw new RoomError('INVALID_MUTATOR', String(err), 400);
        }
      }
    }
    const created = roomManager.createCustomRoom({
      passcode,
      hostName: verifiedHostName(req, hostName),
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
      allyTeams: initialAllyTeams,
      startBoxPresetIndex: initialStartBoxPresetIndex,
      startBoxesSetEncoded: initialStartBoxesSetEncoded,
      modOptions: req.body?.modOptions,
      mapOptions: req.body?.mapOptions,
      presetName:
        typeof req.body?.presetName === 'string'
          ? req.body.presetName
          : undefined,
      mutators: gameMode !== 'siege' && Array.isArray(req.body?.mutators)
        ? req.body.mutators
        : undefined,
      ...(pendingEnabledUnits !== undefined
        ? { enabledCustomUnits: pendingEnabledUnits }
        : {}),
      ...(req.body?.tierStart !== undefined
        ? { tierStart: req.body.tierStart }
        : {}),
      ...(req.body?.bots !== undefined ? { initialBots: req.body.bots } : {}),
    });

    if (hasModePack && modePackId) {
      const built = mutatorService.buildModeArchiveForGameType(
        modePackId,
        gameType,
        created.roomId,
        pendingEnabledUnits,
        gameMode,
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
    } else if (
      pendingPackIds &&
      pendingPackIds.length > 0 &&
      !created.state.customLobby?.tierStart
    ) {
      const stampedMutators = pendingPackIds.map(
        (packId) =>
          mutatorService.buildPackForGameType(
            packId,
            gameType,
            created.roomId,
            gameMode,
          ).spec,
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
    } else if (isStandardMode) {
      const built = resolveStandardCustomMutators(
        created.roomId,
        gameType,
        created.state.customLobby?.enabledCustomUnits,
        created.state.customLobby?.tierStart,
      );
      if (built) {
        created.state = roomManager.updateCustomConfig(
          created.roomId,
          created.memberId,
          {
            mutators: [built.spec],
            ...(created.state.customLobby?.enabledCustomUnits
              ? {
                  enabledCustomUnits:
                    created.state.customLobby.enabledCustomUnits,
                }
              : {}),
          },
        );
      }
    } else if (pendingEnabledUnits && pendingEnabledUnits.length > 0) {
      const built = mutatorService.buildComposedUnitsForGameType(
        pendingEnabledUnits,
        gameType,
        created.roomId,
        gameMode,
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

    if (!accounts) sessionSigner.setHostCookie(req, res);
    accounts?.bind(req, created.roomId, created.memberId);
    if (accounts && campaign) {
      created.state = stateForMember(roomManager.getRoomState(created.roomId), created.memberId);
    }
    clearLegacyRoomCookieIfPresent(req, res);
    const sessionId = sessionSigner.ensureBrowserSessionId(
      req,
      res,
      browserSessionStore,
    );
    accounts?.trackBrowser(req, metrics?.hash(sessionId));
    const hostAuth = roomManager.authenticateMember(
      created.roomId,
      created.hostToken,
    );
    browserSessionStore.setMembership(
      sessionId,
      created.roomId,
      created.memberId,
      created.hostToken,
      hostAuth?.expiresAt,
    );
    recordLobby(created.state, created.memberId, sessionId);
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

        const rawPasscode = req.body?.passcode;
        if (rawPasscode !== undefined && typeof rawPasscode !== 'string') {
          throw new RoomError(
            'INVALID_PASSCODE',
            'Room passcode must be a string',
            400,
          );
        }
        const passcode = rawPasscode ?? '';
        const title =
          typeof req.body?.title === 'string' ? req.body.title : undefined;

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
        } else {
          const replayUrl = req.body?.replayUrl;
          if (typeof replayUrl !== 'string' || replayUrl.trim().length === 0) {
            throw new RoomError(
              'MISSING_REPLAY_URL',
              'Request must include a replayUrl or multipart .sdfz file',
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
          title,
          targetFrame,
          hostName: verifiedHostName(req, hostName),
          hostPort,
          maxAIsPerWorker,
        });

        if (!accounts) sessionSigner.setHostCookie(req, res);
        accounts?.bind(req, created.roomId, created.memberId);
        clearLegacyRoomCookieIfPresent(req, res);
        const sessionId = sessionSigner.ensureBrowserSessionId(
          req,
          res,
          browserSessionStore,
        );
        accounts?.trackBrowser(req, metrics?.hash(sessionId));
        const hostAuth = roomManager.authenticateMember(
          created.roomId,
          created.hostToken,
        );
        browserSessionStore.setMembership(
          sessionId,
          created.roomId,
          created.memberId,
          created.hostToken,
          hostAuth?.expiresAt,
        );
        recordLobby(created.state, created.memberId, sessionId);
        res.status(201).json(created);
      } catch (err) {
        next(err);
      }
    },
  );

  app.post(
    '/api/rooms/:id/replay',
    requireRoomEditorPreUpload,
    maybeMulter,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const roomId = String(req.params.id);
        const actorMemberId = res.locals.replayActorMemberId as
          | string
          | undefined;
        const currentState = roomManager.getRoomState(roomId);
        if (isMatchStatusActive(currentState.matchStatus)) {
          throw new RoomError(
            'MATCH_ACTIVE',
            'Stop the active match before loading a new replay',
            409,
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
        } else {
          const replayUrl = req.body?.replayUrl;
          if (typeof replayUrl !== 'string' || replayUrl.trim().length === 0) {
            throw new RoomError(
              'MISSING_REPLAY_URL',
              'Request must include a replayUrl or multipart .sdfz file',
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

        if (accounts && !resolveRoomMemberAuth(req, roomId)) {
          throw new AccountError(401, 'Sign in to edit the lobby.');
        }
        const state = roomManager.replaceReplay(roomId, {
          parsedReplay,
          demoBuffer,
          targetFrame,
          actorMemberId,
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
        const member = resolveRoomMemberAuth(req, roomId);
        if (!member) {
          sendUnauthorized(res, 'Valid join token required');
          return;
        }
        res.set('Cache-Control', 'no-store').json({
          state: stateForMember(roomManager.getRoomState(roomId), member.memberId),
        });
      } catch (err) {
        next(err);
      }
    },
  );

  app.post(
    '/api/rooms/:id/leave',
    async (req: Request<{ id: string }>, res: Response, next: NextFunction) => {
      try {
        const roomId = req.params.id;
        const memberAuth = resolveRoomMemberAuth(req, roomId);
        if (!memberAuth) {
          sendUnauthorized(res, 'Valid room session or token required');
          return;
        }
        const left = roomManager.leaveRoom(roomId, memberAuth.memberId);
        accounts?.unbind(roomId, memberAuth.memberId);
        browserSessionStore.revokeMember(roomId, memberAuth.memberId);
        for (const c of [...clients]) {
          if (c.roomId === roomId && c.memberId === memberAuth.memberId) {
            c.ws.close(1000, 'Left room');
          }
        }
        broadcastToRoom(roomId, {
          type: 'room_state',
          state: left.state,
        });
        res.setHeader('Cache-Control', 'no-store');
        res.json({
          ok: true,
          state: left.state,
          hostChanged: left.hostChanged,
          newHostMemberId: left.newHostMemberId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  app.delete(
    '/api/rooms/:id',
    async (req: Request<{ id: string }>, res: Response, next: NextFunction) => {
      try {
        const roomId = req.params.id;
        const memberAuth = resolveRoomMemberAuth(req, roomId);
        if (!memberAuth) {
          sendUnauthorized(res, 'Valid room host session required');
          return;
        }
        const role = roomManager.getMemberRole(roomId, memberAuth.memberId);
        if (!role || !role.isHost) {
          res.status(403).json({
            error: 'FORBIDDEN',
            message: 'Only the room host can close the lobby',
          });
          return;
        }
        await closeRoomAndCleanup(roomId, 'Lobby closed by host');
        res.setHeader('Cache-Control', 'no-store');
        res.json({ ok: true });
      } catch (err) {
        next(err);
      }
    },
  );

  app.post(
    '/api/rooms/:id/join',
    async (req: Request<{ id: string }>, res: Response, next: NextFunction) => {
      try {
        const user = accounts?.current(req);
        if (accounts && !user) {
          sendUnauthorized(res, 'Sign in to join a lobby.');
          return;
        }
        const ip = getClientIp(req);
        const rateCheck = authRateLimiter.check(ip);
        if (!rateCheck.allowed) {
          sendRateLimited(res, rateCheck.retryAfterSeconds);
          return;
        }

        if (closingRooms.has(req.params.id)) {
          throw new RoomError(
            'ROOM_CLOSING',
            'Lobby is currently closing',
            409,
          );
        }

        let result;
        try {
          const campaign = accounts && roomManager.hasRoom(req.params.id)
            ? campaignForMode(roomManager.getRoomState(req.params.id).customLobby?.gameMode)
            : undefined;
          result = roomManager.joinRoom(
            req.params.id,
            req.body?.passcode,
            user?.name ?? req.body?.displayName,
            {
              asSpectator: req.body?.asSpectator === true,
              campaignCompleted: campaign && user ? accounts?.campaignCompleted(user.id, campaign) : undefined,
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

        accounts?.bind(req, req.params.id, result.memberId);
        if (accounts && campaignForMode(result.state.customLobby?.gameMode)) {
          result.state = roomManager.getRoomState(req.params.id);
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
        clearLegacyRoomCookieIfPresent(req, res);
        const sessionId = sessionSigner.ensureBrowserSessionId(
          req,
          res,
          browserSessionStore,
        );
        accounts?.trackBrowser(req, metrics?.hash(sessionId));
        const memberAuth = roomManager.authenticateMember(
          req.params.id,
          result.joinToken,
        );
        browserSessionStore.setMembership(
          sessionId,
          req.params.id,
          result.memberId,
          result.joinToken,
          memberAuth?.expiresAt,
        );
        broadcastToRoom(req.params.id, {
          type: 'room_state',
          state: result.state,
        });
        res.json({
          memberId: result.memberId,
          joinToken: result.joinToken,
          state: stateForMember(result.state, result.memberId),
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
        const memberAuth = resolveRoomMemberAuth(req, roomId);
        if (!memberAuth) {
          sendUnauthorized(res, 'Valid join token required');
          return;
        }
        const hostIp = options.hostIp ?? (req.hostname || '127.0.0.1');
        let payload;
        try {
          payload = roomManager.getLaunchPayload(
            roomId,
            memberAuth.token,
            hostIp,
          );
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
        const launchGameMode: CustomGameMode =
          roomStateForLaunch.customLobby?.gameMode ?? 'standard';
        const launchModePackId = MODE_PACK_IDS[launchGameMode];
        if (
          roomStateForLaunch.mode === 'custom' &&
          launchModePackId &&
          mutatorService.hasModePack(launchModePackId)
        ) {
          const built = mutatorService.buildModeArchiveForGameType(
            launchModePackId,
            roomStateForLaunch.customLobby!.gameType,
            roomId,
            roomStateForLaunch.customLobby!.enabledCustomUnits,
            launchGameMode,
          );
          payload = { ...payload, mutators: [built.spec] };
        }
        const map = managedMapForMatch(
          launchGameMode,
          payload.mapName,
          roomStateForLaunch.customLobby?.modOptions.lt_mission,
        );
        if (map) {
          payload = {
            ...payload,
            managedMap: {
              ...map,
              downloadUrl: `/api/rooms/${encodeURIComponent(roomId)}/maps/${map.fileName}`,
            },
          };
        }
        const auth = memberAuth;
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
            const minimum = map
              ? launchGameMode === 'lasttoll' ? '0.5.0' : '0.4.0'
              : MIN_RECOMMENDED_LAUNCHER_VERSION;
            const outdated =
              isLegacyClient ||
              isLauncherVersionOutdated(
                launcherVersion,
                minimum,
              );
            const handshakeMsg: ServerWsMessage = {
              type: 'launcher_handshake',
              launcherVersion,
              minRecommendedVersion: minimum,
              outdated,
            };
            for (const c of clients) {
              if (c.roomId === roomId && c.memberId === auth.memberId) {
                sendWs(c.ws, handshakeMsg);
              }
            }
            if (map && outdated) {
              res.status(426).json({
                error: 'LAUNCHER_UPDATE_REQUIRED',
                message: showLightweightLauncher
                  ? `Install Within Reason launcher ${minimum} or newer for ${map.name}.`
                  : `Update Within Reason Desktop to play ${map.name}.`,
              });
              return;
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
        if (!resolveRoomMemberAuth(req, roomId)) {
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
          setPreviewCache(roomId, cached);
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

        setPreviewCache(roomId, preview);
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
        if (!resolveRoomMemberAuth(req, roomId)) {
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
    getMatchRuntimeInfo: (roomId) =>
      matchController.getRuntimeInfo?.(roomId) ?? null,
    adminStopRoomMatch: (roomId) =>
      stopRoomMatchSafely(roomId, 'Match stopped by admin'),
    adminCloseRoom: (roomId) =>
      closeRoomAndCleanup(roomId, 'Lobby closed by admin'),
    now,
    getClientIp,
    broadcastToRoom,
  });

  const staticDir = options.staticDir ?? resolveDefaultStaticDir();
  if (staticDir && fs.existsSync(staticDir)) {
    // The signed update feed and full desktop installers are public. The lightweight helper
    // remains on its separate authenticated /downloads route.
    app.use('/desktop', express.static(path.join(staticDir, 'desktop'), {
      index: false, redirect: false,
      setHeaders(res, file) {
        if (path.basename(file) === 'update.json') {
          res.type('application/json').set('Cache-Control', 'no-store');
          return;
        }
        res.attachment(path.basename(file)).type('application/octet-stream');
      },
    }), (_req, res) => { res.sendStatus(404); });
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

  app.use(
    (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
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
    if (maintenance.locked()) {
      socket.end('HTTP/1.1 503 Service Unavailable\r\nRetry-After: 10\r\nConnection: close\r\n\r\n');
      return;
    }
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

    if (accounts && req.headers.origin) {
      let allowed = false;
      try { allowed = new URL(req.headers.origin).host === req.headers.host; } catch { /* invalid origin */ }
      if (!allowed) {
        socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
        return;
      }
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
    if (closingRooms.has(roomId)) {
      socket.write('HTTP/1.1 409 Conflict\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }
    const queryToken = url.searchParams.get('token') ?? '';
    let resolvedToken = queryToken;
    let cookieSessionId: string | null = null;
    if (!resolvedToken && roomId) {
      cookieSessionId = getBrowserSessionIdFromHeader(req.headers.cookie);
      if (cookieSessionId) {
        const membership = browserSessionStore.getMembership(
          cookieSessionId,
          roomId,
        );
        if (membership) {
          resolvedToken = membership.token;
        }
      }
    }
    const auth = roomManager.authenticateMember(roomId, resolvedToken);

    if (!auth || (accounts && !accounts.owner(roomId, auth.memberId, req))) {
      if (cookieSessionId && roomId) {
        browserSessionStore.removeMembership(cookieSessionId, roomId);
      }
      socket.write(
        'HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n',
      );
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req, roomId, { memberId: auth.memberId });
    });
  });

  const sessionSweep = accounts && setInterval(closeInvalidSessions, 30_000).unref();

  function closeInvalidSessions() {
    if (!accounts) return;
    roomManager.reconcileHosting();
    for (const client of clients) {
      const user = accounts.owner(client.roomId, client.memberId);
      if (!user || (!user.can_host && roomManager.getMemberRole(client.roomId, client.memberId)?.isHost)) {
        client.ws.close(4001, 'Sign in again to play.');
      }
    }
  }

  wss.on(
    'connection',
    (
      ws: WebSocket,
      _req: http.IncomingMessage,
      roomId: string,
      auth: { memberId: string },
    ) => {
      const client: ConnectedClient = {
        ws,
        roomId,
        memberId: auth.memberId,
      };
      maintenance.touch();
      clients.add(client);

      const connectedState = roomManager.setMemberConnected(
        roomId,
        auth.memberId,
        true,
      );
      if (connectedState) {
        broadcastToRoom(roomId, { type: 'room_state', state: connectedState });
      }

      ws.on('message', async (raw) => {
        try {
          if (accounts) {
            const user = accounts.owner(roomId, auth.memberId, _req);
            if (!user || (!user.can_host && roomManager.getMemberRole(roomId, auth.memberId)?.isHost)) {
              ws.close(4001, 'Sign in again to play.');
              return;
            }
          }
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
          if (accounts && !['leave_room', 'lobby_activity'].includes(msg.type)) {
            const owner = accounts.owner(roomId, auth.memberId, _req);
            if (owner && accounts.privacy.required(owner.id) &&
                !isMatchStatusActive(roomManager.getRoomState(roomId).matchStatus)) {
              throw new RoomError('PRIVACY_REQUIRED', 'Please acknowledge the updated privacy policy.', 428);
            }
          }
          const liveRole = roomManager.getMemberRole(roomId, auth.memberId);
          if (!liveRole) {
            throw new RoomError(
              'UNAUTHORIZED',
              'You are no longer a member of this room',
              401,
            );
          }

          switch (msg.type) {
            case 'lobby_activity':
              break;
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
              if (!liveRole.isHost && !liveRole.isEditor) {
                throw new RoomError(
                  'FORBIDDEN',
                  'Only the room host or an editor can perform this action',
                  403,
                );
              }
              let resolvedMutators: MutatorArchiveSpec[] | null | undefined;
              let resolvedEnabledUnits: string[] | null | undefined;
              const prevState = roomManager.getRoomState(roomId);
              if (prevState.mode !== 'custom' || !prevState.customLobby) {
                throw new RoomError(
                  'NOT_CUSTOM_ROOM',
                  'This operation is only supported in custom lobby rooms',
                  400,
                );
              }
              const roomMode: CustomGameMode =
                prevState.customLobby.gameMode ?? 'standard';
              const lockedModeName = TIER_START_LOCKED_MODES[roomMode];
              const isLockedMode = lockedModeName !== undefined;
              const modePackId = MODE_PACK_IDS[roomMode];
              const hasModePack =
                modePackId !== null && mutatorService.hasModePack(modePackId);
              const effectiveGameType =
                typeof msg.gameType === 'string' && msg.gameType.trim()
                  ? msg.gameType.trim()
                  : prevState.customLobby?.gameType ?? '';

              if (
                isLockedMode &&
                msg.tierStart !== undefined &&
                msg.tierStart !== null
              ) {
                throw new RoomError(
                  `${roomMode.toUpperCase()}_LOCKED`,
                  `Tier Start is not supported in ${lockedModeName} mode`,
                  400,
                );
              }

              if (hasModePack && modePackId) {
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
                    (id) => id !== modePackId,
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

                if (roomMode === 'td' && resolvedEnabledUnits !== undefined) {
                  const currentOptions = prevState.customLobby.modOptions;
                  const required = withSkyfairUnits(nextEnabledUnits, currentOptions);
                  if (required.length > nextEnabledUnits.length) {
                    throw new RoomError('INVALID_MUTATOR', 'Switch creep packs or disable the selected Skyfair towers before removing their units.', 400);
                  }
                }
                try {
                  if (nextEnabledUnits.length > 0) {
                    nextEnabledUnits = mutatorService.validateUnitIds(
                      nextEnabledUnits,
                      roomMode,
                    );
                    if (resolvedEnabledUnits !== undefined) {
                      resolvedEnabledUnits = nextEnabledUnits;
                    }
                  }
                  const built = mutatorService.buildModeArchiveForGameType(
                    modePackId,
                    effectiveGameType,
                    roomId,
                    nextEnabledUnits,
                    roomMode,
                  );
                  resolvedMutators = [built.spec];
                } catch (err) {
                  throw new RoomError(
                    'INVALID_MUTATOR',
                    err instanceof Error ? err.message : String(err),
                    400,
                  );
                }
              } else {
                let nextEnabledUnits: string[];
                let enabledUnitsChanged = false;
                let legacyPackIds: string[] | undefined;

                if (msg.enabledCustomUnits !== undefined) {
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
                  if (uniqueUnits.length > 0) {
                    try {
                      mutatorService.validateUnitIds(uniqueUnits, roomMode);
                    } catch (err) {
                      throw new RoomError(
                        'INVALID_MUTATOR',
                        err instanceof Error ? err.message : String(err),
                        400,
                      );
                    }
                  }
                  nextEnabledUnits = uniqueUnits;
                  resolvedEnabledUnits = uniqueUnits;
                  enabledUnitsChanged = true;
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
                  legacyPackIds = uniqueIds;
                  if (uniqueIds.length === 0) {
                    nextEnabledUnits = [];
                    resolvedEnabledUnits = [];
                  } else {
                    try {
                      nextEnabledUnits =
                        mutatorService.resolveUnitIdsForPacks(uniqueIds);
                    } catch (err) {
                      throw new RoomError(
                        'INVALID_MUTATOR',
                        err instanceof Error ? err.message : String(err),
                        400,
                      );
                    }
                    resolvedEnabledUnits = nextEnabledUnits;
                  }
                  enabledUnitsChanged = true;
                } else {
                  nextEnabledUnits =
                    prevState.customLobby?.enabledCustomUnits ?? [];
                }

                const effectiveTierStart = isLockedMode
                  ? undefined
                  : resolveNextTierStartConfig(
                      prevState.customLobby?.tierStart,
                      msg.tierStart,
                      nextEnabledUnits.length > 0 ? nextEnabledUnits : undefined,
                      enabledUnitsChanged,
                    );

                const prevMutators = prevState.customLobby.mutators ?? [];
                const hasComposedPrevSpec = prevMutators.some(
                  (m) =>
                    m.id.startsWith('custom-std-') ||
                    m.id.startsWith('custom-units-'),
                );

                if (
                  legacyPackIds !== undefined &&
                  effectiveTierStart === undefined
                ) {
                  if (legacyPackIds.length === 0) {
                    const built = !isLockedMode
                      ? resolveStandardCustomMutators(
                          roomId,
                          effectiveGameType,
                          nextEnabledUnits,
                          effectiveTierStart,
                        )
                      : null;
                    resolvedMutators = built ? [built.spec] : null;
                  } else {
                    resolvedMutators = legacyPackIds.map((packId) => {
                      try {
                        return mutatorService.buildPackForGameType(
                          packId,
                          effectiveGameType,
                          roomId,
                          roomMode,
                        ).spec;
                      } catch (err) {
                        throw new RoomError(
                          'INVALID_MUTATOR',
                          err instanceof Error ? err.message : String(err),
                          400,
                        );
                      }
                    });
                  }
                } else if (
                  !isLockedMode &&
                  (msg.enabledCustomUnits !== undefined ||
                    msg.tierStart !== undefined ||
                    msg.mutatorIds !== undefined ||
                    (msg.gameType !== undefined &&
                      (effectiveTierStart !== undefined ||
                        hasComposedPrevSpec ||
                        (prevMutators.length === 0 &&
                          nextEnabledUnits.length > 0))))
                ) {
                  const built = resolveStandardCustomMutators(
                    roomId,
                    effectiveGameType,
                    nextEnabledUnits,
                    effectiveTierStart,
                  );
                  resolvedMutators = built ? [built.spec] : null;
                } else if (isLockedMode && msg.enabledCustomUnits !== undefined) {
                  if (nextEnabledUnits.length === 0) {
                    resolvedMutators = [];
                  } else {
                    try {
                      const built =
                        mutatorService.buildComposedUnitsForGameType(
                          nextEnabledUnits,
                          effectiveGameType,
                          roomId,
                          roomMode,
                        );
                      resolvedMutators = [built.spec];
                    } catch (err) {
                      throw new RoomError(
                        'INVALID_MUTATOR',
                        err instanceof Error ? err.message : String(err),
                        400,
                      );
                    }
                  }
                } else if (msg.gameType !== undefined) {
                  if (prevMutators.length > 0) {
                    resolvedMutators = prevMutators.map(
                      (m) =>
                        mutatorService.buildPackForGameType(
                          m.id,
                          effectiveGameType,
                          roomId,
                          roomMode,
                        ).spec,
                    );
                  }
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
                  ...(msg.tierStart !== undefined
                    ? { tierStart: msg.tierStart }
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
              const lobby = roomManager.getRoomState(roomId).customLobby;
              let roster: { enabledCustomUnits: string[]; mutators: MutatorArchiveSpec[] } | undefined;
              if ((liveRole.isHost || liveRole.isEditor) && lobby?.gameMode === 'td' && msg.updates) {
                const current = lobby.enabledCustomUnits ?? [];
                const ids = withSkyfairUnits(current, msg.updates);
                if (ids.length > current.length) {
                  try {
                    const validatedIds = mutatorService.validateUnitIds(ids, 'td');
                    const built = mutatorService.buildModeArchiveForGameType(
                      TD_MODE_PACK_ID, lobby.gameType, roomId, validatedIds, 'td',
                    );
                    roster = { enabledCustomUnits: validatedIds, mutators: [built.spec] };
                  } catch (err) {
                    throw new RoomError('INVALID_MUTATOR', String(err), 400);
                  }
                }
              }
              let nextState = roomManager.setModOptions(
                roomId,
                auth.memberId,
                msg.updates,
                msg.replaceAll,
                msg.presetName,
              );
              if (roster) nextState = roomManager.updateCustomConfig(roomId, auth.memberId, roster);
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
                startBranch: msg.startBranch,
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
                  startBranch: msg.startBranch,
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
              if (!liveRole.isHost) {
                throw new RoomError(
                  'FORBIDDEN',
                  'Only the room host can kick members',
                  403,
                );
              }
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
              accounts?.unbind(roomId, msg.memberId);
              browserSessionStore.revokeMember(roomId, msg.memberId);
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

            case 'grant_edit_access': {
              if (!liveRole.isHost) {
                throw new RoomError(
                  'FORBIDDEN',
                  'Only the room host can grant edit access',
                  403,
                );
              }
              if (
                typeof msg.targetMemberId !== 'string' ||
                msg.targetMemberId.length === 0
              ) {
                throw new RoomError(
                  'INVALID_MESSAGE',
                  'grant_edit_access requires non-empty targetMemberId',
                  400,
                );
              }
              const nextState = roomManager.grantEditAccess(
                roomId,
                auth.memberId,
                msg.targetMemberId,
              );
              broadcastToRoom(roomId, {
                type: 'room_state',
                state: nextState,
              });
              break;
            }

            case 'revoke_edit_access': {
              if (!liveRole.isHost) {
                throw new RoomError(
                  'FORBIDDEN',
                  'Only the room host can revoke edit access',
                  403,
                );
              }
              if (
                typeof msg.targetMemberId !== 'string' ||
                msg.targetMemberId.length === 0
              ) {
                throw new RoomError(
                  'INVALID_MESSAGE',
                  'revoke_edit_access requires non-empty targetMemberId',
                  400,
                );
              }
              const nextState = roomManager.revokeEditAccess(
                roomId,
                auth.memberId,
                msg.targetMemberId,
              );
              broadcastToRoom(roomId, {
                type: 'room_state',
                state: nextState,
              });
              break;
            }

            case 'leave_room': {
              const left = roomManager.leaveRoom(roomId, auth.memberId);
              accounts?.unbind(roomId, auth.memberId);
              browserSessionStore.revokeMember(roomId, auth.memberId);
              for (const c of [...clients]) {
                if (c.roomId === roomId && c.memberId === auth.memberId) {
                  c.ws.close(1000, 'Left room');
                }
              }
              broadcastToRoom(roomId, {
                type: 'room_state',
                state: left.state,
              });
              break;
            }

            case 'close_room': {
              if (!liveRole.isHost) {
                throw new RoomError(
                  'FORBIDDEN',
                  'Only the room host can close the lobby',
                  403,
                );
              }
              await closeRoomAndCleanup(roomId, 'Lobby closed by host');
              break;
            }

            case 'start_match': {
              if (!liveRole.isHost) {
                throw new RoomError(
                  'FORBIDDEN',
                  'Only the host can start the match',
                  403,
                );
              }
              if (closingRooms.has(roomId)) {
                throw new RoomError(
                  'ROOM_CLOSING',
                  'Lobby is currently closing',
                  409,
                );
              }
              const currentState = roomManager.getRoomState(roomId);
              if (
                isMatchStatusActive(currentState.matchStatus) ||
                serverPool.getReservation(roomId) !== null
              ) {
                throw new RoomError(
                  'MATCH_ACTIVE',
                  'Match is already running',
                  409,
                );
              }

              // Synchronously reserve a server port before any async work.
              let reservation;
              try {
                reservation = serverPool.reserve(roomId);
              } catch (err) {
                if (
                  err instanceof Error &&
                  err.message === 'ROOM_ALREADY_RESERVED'
                ) {
                  throw new RoomError(
                    'MATCH_ACTIVE',
                    'Match is already running',
                    409,
                  );
                }
                throw err;
              }
              if (!reservation) {
                throw new RoomError(
                  'SERVER_POOL_FULL',
                  'All game servers are currently in use. Waiting for available game server.',
                  503,
                );
              }

              const attemptId = reservation.attemptId;
              const assignedPort = reservation.port;
              const isCurrentAttempt = (): boolean =>
                latestAttemptByRoom.get(roomId) === attemptId;

              const emitStatus: MatchControllerContext['emitStatus'] = (
                status,
                detail,
                currentFrame,
                targetFrame,
                matchError,
                telemetry,
              ) => {
                if (!isCurrentAttempt()) {
                  return;
                }
                if (!isMatchStatusActive(status)) {
                  roomManager.clearMatchAttempt(roomId, attemptId);
                }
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
                if (!isCurrentAttempt()) {
                  return;
                }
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

              const sessionHash = (memberId?: string | null) =>
                memberId
                  ? metrics?.hash(
                      browserSessionStore.findSession(roomId, memberId),
                    )
                  : undefined;
              const spectatorHash = (name: string) => {
                try {
                  const member = roomManager
                    .getRoomState(roomId)
                    .members.find(
                      (m) =>
                        normalizePlayerKey(m.displayName) ===
                        normalizePlayerKey(name),
                    );
                  return sessionHash(member?.memberId);
                } catch {
                  return undefined;
                }
              };
              const onMatchArchived = (summary: LastCompletedMatchSummary) => {
                if (!isCurrentAttempt()) {
                  return;
                }
                const updated = roomManager.setLastCompletedMatch(roomId, summary);
                if (updated) {
                  broadcastToRoom(roomId, {
                    type: 'room_state',
                    state: updated,
                  });
                }
              };

              const onCleanupComplete = (cbAttemptId?: string) => {
                const targetAttemptId = cbAttemptId ?? attemptId;
                serverPool.release(targetAttemptId);
                roomManager.clearMatchAttempt(roomId, targetAttemptId);
              };

              const gitSha =
                process.env.GIT_SHA?.trim() ||
                process.env.WITHIN_REASON_GIT_SHA?.trim() ||
                process.env.VITE_GIT_SHA?.trim() ||
                undefined;

              if (currentState.mode === 'custom') {
                let plan;
                let waitingState: RoomState | null = null;
                let customMutatorArchives: CustomMutatorMountSpec[] | undefined;
                let customArchiveMetadata: MatchArchiveStartMetadata;
                let onCampaignVictory: MatchControllerContext['onCampaignVictory'];

                try {
                  roomManager.beginMatchAttempt(roomId, assignedPort, attemptId);
                  latestAttemptByRoom.set(roomId, attemptId);
                  plan = roomManager.buildCustomLaunchPlan(roomId);

                  let mutatorArchiveId: string | undefined;
                  let modePackVersion: string | undefined;
                  let mutatorSha256: string | undefined;
                  const startGameMode: CustomGameMode =
                    currentState.customLobby?.gameMode ?? 'standard';
                  const campaign = campaignForMode(startGameMode);
                  if (accounts && campaign && plan.campaignCommanders) {
                    // Freeze identities and mission at launch. Room membership and
                    // display names may change before the dedicated server finishes.
                    const mission = plan.customScriptInput.modOptions[campaign.missionOption];
                    const owners = new Map<number, string>();
                    for (const [num, member] of plan.campaignCommanders) {
                      const owner = accounts.owner(roomId, member);
                      if (owner) owners.set(num, owner.id);
                    }
                    onCampaignVictory = playerNums => {
                      if (!isCurrentAttempt() || serverPool.getReservation(roomId)?.attemptId !== attemptId) return;
                      const ids = playerNums.flatMap(num => owners.get(num) ?? []);
                      accounts.completeCampaignMission(ids, campaign, mission);
                      broadcastToRoom(roomId, { type: 'room_state', state: roomManager.getRoomState(roomId) });
                    };
                  }
                  const startModePackId = MODE_PACK_IDS[startGameMode];
                  if (
                    currentState.customLobby &&
                    startModePackId &&
                    mutatorService.hasModePack(startModePackId)
                  ) {
                    const custom = currentState.customLobby;
                    const built = mutatorService.buildModeArchiveForGameType(
                      startModePackId,
                      custom.gameType,
                      roomId,
                      custom.enabledCustomUnits,
                      startGameMode,
                    );
                    modePackVersion = built.version;
                    mutatorArchiveId = built.spec.id;
                    mutatorSha256 = built.spec.sha256;
                    customMutatorArchives = [
                      {
                        fileName: built.spec.fileName,
                        archivePath: built.archivePath,
                        gameType: built.spec.gameType,
                      },
                    ];
                  } else if (currentState.customLobby) {
                    const custom = currentState.customLobby;
                    const isStandardRoom = startGameMode === 'standard';
                    const usesStandardComposer =
                      isStandardRoom &&
                      (Boolean(custom.tierStart) ||
                        Boolean(
                          custom.mutators?.some(
                            (m) =>
                              m.id.startsWith('custom-std-') ||
                              m.id.startsWith('custom-units-'),
                          ),
                        ) ||
                        ((custom.mutators?.length ?? 0) === 0 &&
                          ((custom.enabledCustomUnits?.length ?? 0) > 0 ||
                            mutatorService.hasFeaturePack(TELEMETRY_FEATURE_ID))));
                    if (usesStandardComposer) {
                      const built = resolveStandardCustomMutators(
                        roomId,
                        custom.gameType,
                        custom.enabledCustomUnits,
                        custom.tierStart,
                      );
                      if (built) {
                        const opts = plan.customScriptInput.modOptions;
                        const quickStart = opts.quick_start ?? 'default';
                        if (built.missingQuickStartConfig && (quickStart === 'enabled' ||
                            quickStart === 'factory_discount' ||
                            (quickStart === 'default' && opts.deathmode === 'dominion'))) {
                          throw new RoomError('INVALID_MUTATOR',
                            'The selected BAR version is missing its Quick Start configuration. Install that game version or disable Quick Start for this match.', 400);
                        }
                        mutatorArchiveId = built.spec.id;
                        mutatorSha256 = built.spec.sha256;
                        customMutatorArchives = [
                          {
                            fileName: built.spec.fileName,
                            archivePath: built.archivePath,
                            gameType: built.spec.gameType,
                          },
                        ];
                      }
                    } else if (custom.mutators && custom.mutators.length > 0) {
                      customMutatorArchives = custom.mutators.map((m) => {
                        const built =
                          custom.enabledCustomUnits &&
                          custom.enabledCustomUnits.length > 0 &&
                          m.id.startsWith('custom-units-')
                            ? mutatorService.buildComposedUnitsForGameType(
                                custom.enabledCustomUnits,
                                custom.gameType,
                                roomId,
                                startGameMode,
                              )
                            : mutatorService.buildPackForGameType(
                                m.id,
                                custom.gameType,
                                roomId,
                                startGameMode,
                              );
                        mutatorArchiveId = built.spec.id;
                        mutatorSha256 = built.spec.sha256;
                        return {
                          fileName: built.spec.fileName,
                          archivePath: built.archivePath,
                          gameType: built.spec.gameType,
                        };
                      });
                    }
                  }

                  const teamById = new Map(
                    plan.customScriptInput.teams.map((t) => [t.teamId, t]),
                  );
                  const archivePlayers: MatchArchivePlayer[] = [
                    ...plan.customScriptInput.players
                      .filter((p) => !p.name.startsWith('BAR_AI_Worker_'))
                      .map((p) => {
                        const team =
                          p.teamId !== undefined
                            ? teamById.get(p.teamId)
                            : undefined;
                        return {
                          name: p.name,
                          ...(p.teamId !== undefined ? { teamId: p.teamId } : {}),
                          ...(team
                            ? { allyTeamId: team.allyTeamId, faction: team.side }
                            : {}),
                          isSpectator: p.spectator,
                          isAi: false,
                        };
                      }),
                    ...plan.customScriptInput.ais.map((ai) => {
                      const team = teamById.get(ai.teamId);
                      return {
                        name: ai.name,
                        teamId: ai.teamId,
                        ...(team
                          ? { allyTeamId: team.allyTeamId, faction: team.side }
                          : {}),
                        isSpectator: false,
                        isAi: true,
                        aiShortName: ai.shortName,
                      };
                    }),
                  ];
                  const lobby = currentState.customLobby;
                  const humanSlots = currentState.slots.filter(
                    (s) => s.mode === 'human' || s.mode === 'spectator',
                  );
                  const aiPlayers = plan.customScriptInput.ais;
                  const humanPlayers = plan.customScriptInput.players.filter(
                    (p) => !p.name.startsWith('BAR_AI_Worker_'),
                  );
                  customArchiveMetadata = {
                    spectatorHash,
                    settings: {
                      modePackId: startModePackId ?? undefined,
                      modePackVersion,
                      baseGameType: lobby?.gameType,
                      presetName: lobby?.presetName,
                      isFfa: lobby?.isFfa,
                      tierStart: lobby?.tierStart,
                      enabledCustomUnits: lobby?.enabledCustomUnits,
                      startPosType: plan.customScriptInput.startPosType,
                      mapOptions: plan.customScriptInput.mapOptions,
                      players: archivePlayers.map((p, i) => {
                        const slot = humanSlots[i];
                        const ai = aiPlayers[i - humanPlayers.length];
                        return {
                          ...p,
                          playerNum: humanPlayers[i]?.playerNum,
                          lobbyName: slot?.claimedByName ?? undefined,
                          browserSessionHash: sessionHash(
                            slot?.claimedByMemberId,
                          ),
                          aiVersion: ai?.version,
                          aiOptions: ai?.options,
                          lane: slot?.lane,
                          startBranch: slot?.startBranch,
                          handicap:
                            slot?.handicap ??
                            (p.teamId !== undefined
                              ? teamById.get(p.teamId)?.handicap
                              : undefined),
                        };
                      }),
                    },
                    roomId,
                    roomMode: 'custom',
                    gameMode: startGameMode,
                    mapName:
                      plan.customScriptInput.mapName ||
                      currentState.customLobby?.mapName ||
                      '',
                    engineVersion:
                      currentState.customLobby?.engineVersion ?? '',
                    gameType:
                      customMutatorArchives && customMutatorArchives.length > 0
                        ? customMutatorArchives[
                            customMutatorArchives.length - 1
                          ].gameType
                        : plan.customScriptInput.gameType,
                    ...(gitSha ? { gitSha } : {}),
                    ...(mutatorArchiveId ? { mutatorArchiveId } : {}),
                    ...(mutatorSha256 ? { mutatorSha256 } : {}),
                    players: archivePlayers,
                    modOptions: plan.customScriptInput.modOptions,
                  };

                  // Mark WAITING_FOR_CLIENTS synchronously before any await
                  waitingState = roomManager.updateMatchStatus(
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
                } catch (syncErr) {
                  serverPool.release(attemptId);
                  roomManager.clearMatchAttempt(roomId, attemptId);
                  throw syncErr;
                }

                try {
                  await matchController.startMatch({
                    roomId,
                    mode: 'custom',
                    hostPort: assignedPort,
                    attemptId,
                    customScriptInput: plan.customScriptInput,
                    customWorkers: plan.customWorkers,
                    customHumanPlayerNums: plan.customHumanPlayerNums,
                    ...(customMutatorArchives ? { customMutatorArchives } : {}),
                    deferCustomWorkersUntilHumanJoins:
                      plan.customHumanPlayerNums.length > 0,
                    roomState: waitingState ?? currentState,
                    emitStatus,
                    emitTelemetry,
                    archiveMetadata: customArchiveMetadata,
                    onCampaignVictory,
                    onMatchArchived,
                    onCleanupComplete,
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
                  if (err instanceof MatchCancelledError) {
                    break;
                  }
                  serverPool.release(attemptId);
                  roomManager.clearMatchAttempt(roomId, attemptId);
                  if (!isCurrentAttempt()) {
                    break;
                  }
                  const currentStatus = roomManager.hasRoom(roomId)
                    ? roomManager.getRoomState(roomId).matchStatus
                    : 'STOPPED';
                  if (currentStatus === 'STOPPED') {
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

              let resumeConfig: ResumeConfigJson;
              let aiWorkerAssignments: Map<number, AIWorkerTeamAssignment[]>;
              let demoBuffer: Buffer;
              let waitingState: RoomState | null = null;
              let resumeArchiveMetadata: MatchArchiveStartMetadata;

              try {
                roomManager.beginMatchAttempt(roomId, assignedPort, attemptId);
                latestAttemptByRoom.set(roomId, attemptId);

                resumeConfig = roomManager.buildResumeConfig(roomId);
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

                aiWorkerAssignments = roomManager.getAIWorkerAssignments(
                  roomId,
                  resumeConfig,
                );
                demoBuffer = roomManager.getDemoBuffer(roomId);

                const resumeArchivePlayers: MatchArchivePlayer[] =
                  currentState.slots
                    .filter((s) => s.mode !== 'unclaimed')
                    .map((s) => ({
                      name: s.claimedByName ?? s.originalName,
                      teamId: s.teamId,
                      ...(s.allyTeamId !== null && s.allyTeamId !== undefined
                        ? { allyTeamId: s.allyTeamId }
                        : {}),
                      isSpectator: s.mode === 'spectator',
                      isAi: s.mode === 'ai',
                      ...(s.aiShortName ? { aiShortName: s.aiShortName } : {}),
                      ...(s.faction ? { faction: s.faction } : {}),
                    }));
                const resumeSlots = currentState.slots.filter(
                  (s) => s.mode !== 'unclaimed',
                );
                resumeArchiveMetadata = {
                  spectatorHash,
                  settings: {
                    players: resumeArchivePlayers.map((p, i) => {
                      const s = resumeSlots[i];
                      return {
                        ...p,
                        playerNum: s.playerNum,
                        browserSessionHash: sessionHash(s.claimedByMemberId),
                        aiVersion: s.aiVersion,
                        aiOptions: s.aiOptions,
                        handicap: s.handicap,
                      };
                    }),
                  },
                  roomId,
                  roomMode: 'resume',
                  gameMode: 'standard',
                  mapName: currentState.replay?.mapName ?? '',
                  engineVersion: currentState.replay?.engineVersion ?? '',
                  gameType: currentState.replay?.gameType ?? '',
                  ...(gitSha ? { gitSha } : {}),
                  players: resumeArchivePlayers,
                };

                // Mark WAITING_FOR_CLIENTS synchronously before any await
                waitingState = roomManager.updateMatchStatus(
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
              } catch (syncErr) {
                serverPool.release(attemptId);
                roomManager.clearMatchAttempt(roomId, attemptId);
                throw syncErr;
              }

              try {
                await matchController.startMatch({
                  roomId,
                  mode: 'resume',
                  hostPort: assignedPort,
                  attemptId,
                  targetFrame: currentState.targetFrame,
                  demoBuffer,
                  resumeConfig,
                  aiWorkerAssignments,
                  roomState: waitingState ?? currentState,
                  emitStatus,
                  emitTelemetry,
                  archiveMetadata: resumeArchiveMetadata,
                  onMatchArchived,
                  onCleanupComplete,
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
                if (err instanceof MatchCancelledError) {
                  break;
                }
                serverPool.release(attemptId);
                roomManager.clearMatchAttempt(roomId, attemptId);
                if (!isCurrentAttempt()) {
                  break;
                }
                const currentStatus = roomManager.hasRoom(roomId)
                  ? roomManager.getRoomState(roomId).matchStatus
                  : 'STOPPED';
                if (currentStatus === 'STOPPED') {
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
              if (!liveRole.isHost) {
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
              if (!liveRole.isHost) {
                throw new RoomError(
                  'FORBIDDEN',
                  'Only the host can stop the match',
                  403,
                );
              }
              await stopRoomMatchSafely(roomId, 'Match stopped by host');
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
          // Only accepted member actions count, never polling or socket pings.
          roomManager.recordLobbyActivity(roomId);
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
        maintenance.touch();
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
    const reservationsBeforeClose = serverPool.listReservations();
    if (matchController.stopAllMatches) {
      await matchController.stopAllMatches().catch(() => {});
    } else {
      const roomIds = new Set([
        ...roomManager.listRoomIds(),
        ...reservationsBeforeClose.map((r) => r.roomId),
      ]);
      await Promise.all(
        [...roomIds].map((id) => matchController.stopMatch(id).catch(() => {})),
      );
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

  if (!process.env.WITHIN_REASON_ADMIN_TOKEN?.trim()) {
    throw new Error('Set WITHIN_REASON_ADMIN_TOKEN to bootstrap account permissions');
  }
  const serverApp = createServerApp({
    accounts: {
      file: process.env.WITHIN_REASON_ACCOUNTS_DB || path.join(
        process.env.WITHIN_REASON_CACHE_DIR ? path.dirname(process.env.WITHIN_REASON_CACHE_DIR) : '.test-sandbox',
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
