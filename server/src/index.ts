import { usablePorts } from '@within-reason/shared';
import { measureLobby } from './app/performance.js';
import { MapCache } from './orchestrator/mapCache.js';
import { admission } from './strategy/service.js';
import { accessList, monitorKey, publisher } from './monitor/access.js';
import { GameController } from './games/controller.js';
import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { WebSocketServer } from 'ws';
import { isMatchStatusActive } from '@within-reason/shared';

import { DEFAULT_MAX_DECOMPRESSED_BYTES } from './analyzer/sdfzParser.js';
import { createRequestAccess, isValidHostSecret, resolveAdminCredentials } from './app/access.js';
import type { ServerApp, ServerAppOptions } from './app/contracts.js';
import { createHttpApp, createReplayUpload, registerHttpFallbacks } from './app/http.js';
import { startServerLifecycle } from './app/lifecycle.js';
import { createLobby } from './app/lobby.js';
import { createCatalogServices, createMatchServices } from './app/services.js';
import { registerAdminRoutes } from './archive/adminRoutes.js';
import { createEmailProvider } from './email/provider.js';
import { findRepoRoot, resolveDefaultAssetCacheDir } from './orchestrator/matchAssets.js';
import { existsSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { Resilience } from './orchestrator/resilience.js';
import { Infrastructure } from './orchestrator/infrastructure.js';
import { parseMultiLobbyConfig } from './orchestrator/serverPool.js';
import { DEFAULT_MAX_AIS_PER_WORKER } from './rooms/roomManager.js';
import { ROOM_ACCESS_MAX_AGE_MS } from './security/browserSessionStore.js';
import { DEFAULT_MAX_REPLAY_BYTES } from './security/urlGuard.js';
import { registerStrategyRoutes } from './strategy/routes.js';
import { StrategyStore } from './strategy/store.js';
import { registerAccountRoutes } from './routes/accounts.js';
import { registerDownloadRoutes } from './routes/downloads.js';
import { registerCatalogRoutes } from './routes/catalog.js';
import { registerPresetRoutes } from './routes/presets.js';
import { registerCustomRoomRoutes } from './routes/customRooms.js';
import { registerReplayRoutes } from './routes/replays.js';
import { registerRoomRoutes } from './routes/rooms.js';
import { registerLaunchRoutes } from './routes/launch.js';
import { registerPreviewRoutes } from './routes/preview.js';
import { connectWebSockets } from './websocket/connection.js';

export type {
  CreateServerAppOptions,
  MatchController,
  MatchControllerContext,
  MatchRuntimeInfo,
  ServerApp,
  ServerAppOptions,
} from './app/contracts.js';
export { MIN_RECOMMENDED_LAUNCHER_VERSION, isLauncherVersionOutdated } from './routes/launch.js';

export function createServerApp(options: ServerAppOptions): ServerApp {
  const credentials = resolveAdminCredentials(options);
  const { adminToken, diagnosticsToken, diagnosticsDetailToken, campaignReviewKeySha256 } = credentials;
  const showLightweightLauncher = process.env.WITHIN_REASON_SHOW_LIGHTWEIGHT_LAUNCHER === 'true';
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
  const launcherDistDir = path.resolve(
    options.launcherDistDir ?? path.join(findRepoRoot(), 'launcher', 'dist'),
  );
  const trustProxy =
    options.trustProxy ??
    (process.env.TRUST_PROXY === '1' || process.env.TRUST_PROXY === 'true' ? 1 : false);

  const { accounts, matchArchiveService, metrics, recordLobby, matchController, sweepArchive } =
    createMatchServices(options, now);
  const {
    mapMetadata,
    mapCatalogService,
    mapStatsStore,
    modOptionsCatalogService,
    presetStore,
    mutatorService,
  } = createCatalogServices(options);
  const lobby = createLobby({ accounts, now, roomAccessMaxAgeMs, poolConfig, matchController, mutatorService });
  const {
    roomManager,
    serverPool,
    browserSessionStore,
    maintenance,
    previewCache,
    setPreviewCache,
    latestAttemptByRoom,
    closingRooms,
    clients,
    broadcastToRoom,
    campaignProgress,
    stateForMember,
    stopRoomMatchSafely,
    closeRoomAndCleanup,
    closeInvalidSessions,
  } = lobby;
  const {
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
  } = createRequestAccess({
    options, now, accounts, roomManager, browserSessionStore, closingRooms, trustProxy,
  });

  const app = createHttpApp(trustProxy, accounts, maintenance.middleware);
  const server = http.createServer(app);
  const timing = measureLobby(app, matchController instanceof GameController ? matchController.writer : undefined);
  server.once('close', timing.close);
  const wss = new WebSocketServer({ noServer: true });
  const maybeMulter = createReplayUpload(maxUploadBytes);
  const strategyPath = options.strategyDbPath ?? process.env.WITHIN_REASON_STRATEGY_DB_PATH ??
    (process.env.VITEST ? ':memory:' : path.join(path.dirname(matchArchiveService.archiveDir), 'strategies.sqlite'));
  const { maxGameServers, lobbyIdleTimeoutMinutes, hostDisconnectGraceSeconds } = poolConfig;
  const infrastructure = new Infrastructure(
    options.infrastructureDbPath ?? (process.env.VITEST ? ':memory:' :
      path.join(path.dirname(matchArchiveService.archiveDir), 'infrastructure.sqlite')),
    { maxGameServers, lobbyIdleTimeoutMinutes, hostDisconnectGraceSeconds,
      ...(matchController instanceof GameController && {
        scaling: { automatic: true, minimum: 1, spare: 1, idleMinutes: 15 },
      }) },
    settings => {
      const ports = settings.forwardedPorts && usablePorts(settings.forwardedPorts,
        settings.scaling ? serverPool.getCapacity() : undefined);
      serverPool.setAdmissionLimit(settings.maxGameServers, ports);
      roomManager.setLobbyTimeouts(settings.lobbyIdleTimeoutMinutes * 60_000, settings.hostDisconnectGraceSeconds * 1000);
    },
    now, serverPool,
  );
  const resilience = matchController instanceof GameController ? new Resilience(
    process.env.VITEST && !process.env.WR_GAME_DIRECTORY ? '' : path.join(path.dirname(matchArchiveService.archiveDir), 'operations'),
    infrastructure, enabled => matchController.setPersistence(enabled), () => serverPool.getCapacity().inUse,
  ) : undefined;
  server.once('close', () => resilience?.close());
  if (matchController instanceof GameController) {
    matchController.attach({ ...lobby, accounts, mutatorService, matchArchiveService });
  }
  const strategies = new StrategyStore(strategyPath);
  const background = {
    now, serverPool, strategyPath, maintenance: maintenance.locked,
    busy: () => roomManager.getAdminRoomSnapshots().some(room =>
      room.connectedCount > 0 || isMatchStatusActive(room.matchStatus) || !!matchController.getRuntimeInfo?.(room.roomId)),
  };
  const cacheGate = admission(background);
  const cacheDir = options.assetCacheDir?.trim() || options.matchRunnerOptions?.assetCacheDir?.trim() || resolveDefaultAssetCacheDir();
  const mapCache = new MapCache(cacheDir, () => !!cacheGate());
  server.once('close', () => mapCache.close());
  const replayAnalysis = registerStrategyRoutes(app, strategies, credentials, mapMetadata, background, mapCache);

  const close = startServerLifecycle({
    infrastructure,
    strategies,
    mutatorService,
    now,
    sweepArchive,
    accounts,
    metrics,
    matchArchiveService,
    roomManager,
    serverPool,
    matchController,
    clients,
    closeInvalidSessions,
    wss,
    server,
  });

  resilience?.sample();
  if (accounts && resilience && matchController instanceof GameController && process.env.WR_GATEWAY === '1') {
    const output = publisher(path.join(path.dirname(matchArchiveService.archiveDir),'monitor-feed'),
      accounts,infrastructure,resilience,matchController);
    server.once('close',output.stop);
    app.use('/api', (req,res,next) => {
      if (!['GET','HEAD','OPTIONS'].includes(req.method) &&
          /^\/(account|admin\/(accounts|agents|privacy|auth)|v1\/agents|cli)(\/|$)/.test(req.path)) {
        res.once('finish',output.access);
      }
      next();
    });
    app.get('/api/monitor-access', (req,res) => {
      res.set('Cache-Control','no-store');
      const key = monitorKey(req);
      const grant = key && accessList(accounts).find(g => g.digest === key);
      if (!grant) return res.sendStatus(401);
      return res.json({actor:grant.actor,principal:grant.principal,scopes:grant.scopes,expires:grant.expires});
    });
  }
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
    presetStore,
    resilience,
    workerPool: matchController instanceof GameController ? matchController : undefined,
    performance: timing.snapshot,
    workers: matchController instanceof GameController ? () => matchController.workers() : undefined,
    infrastructure,
    replayAnalysis, mapCache,
    metrics,
    maintenance: maintenance.control,
    adminToken,
    diagnosticsToken,
    diagnosticsDetailToken,
    campaignReviewKeySha256,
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

  registerHttpFallbacks(app, process.env.WR_GATEWAY === '1' ? '' : options.staticDir);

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
    closeRoomAndCleanup,
    matchController,
    stopRoomMatchSafely,
    serverPool,
    latestAttemptByRoom,
    metrics,
    mapStatsStore,
  });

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
  if (process.env.WR_GAME_DIRECTORY && !configuredHostSecret) {
    throw new Error('Independent games require a persistent host secret');
  }
  // Only the promoted process may open databases, take leases or bind the API.
  if (process.env.WR_STANDBY === '1' && !existsSync('/tmp/wr-promoted')) {
    writeFileSync('/tmp/wr-ready', 'ready');
    while (!existsSync('/tmp/wr-promoted')) await delay(100);
    process.env.WR_UPDATE_UNTIL = String(Date.now() + 240000);
  }
  const serverApp = createServerApp({
    gameDirectory: process.env.WR_GAME_DIRECTORY,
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

  const bind = process.env.WR_GATEWAY === '1' ? '127.0.0.1' : '0.0.0.0';
  serverApp.server.listen(httpPort, bind, () => {
    const maxPort = poolConfig.basePort + poolConfig.maxGameServers - 1;
    console.log(
      `[within-reason] Lobby server listening on http://${bind}:${httpPort} (UDP ports=${poolConfig.basePort}-${maxPort}, maxGameServers=${poolConfig.maxGameServers}, idleTimeoutMin=${poolConfig.lobbyIdleTimeoutMinutes}, hostGraceSec=${poolConfig.hostDisconnectGraceSeconds}, maxAIsPerWorker=${maxAIsPerWorker})`,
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
