import { archiveClient } from '../services/replayClient.js';
import { GameController } from '../games/controller.js';
import path from 'node:path';
import type { RoomState } from '@within-reason/shared';

import { MapMetadataResolver } from '../analyzer/mapMetadata.js';
import { MatchArchiveService, resolveArchiveConfig } from '../archive/matchArchiveService.js';
import {
  MapCatalogService,
  MapStatsStore,
  ModOptionsCatalogService,
  PresetStore,
} from '../catalog/index.js';
import { UserMetricsService } from '../metrics/userMetricsService.js';
import { MutatorService } from '../mutators/index.js';
import { resolveDefaultBarDataDir } from '../orchestrator/matchAssets.js';
import { createMatchRunnerController } from '../orchestrator/matchRunner.js';
import { Accounts } from '../security/accounts.js';
import type { ServerAppOptions } from './contracts.js';

export function createMatchServices(options: ServerAppOptions, now: () => number) {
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
  const socket = process.env.WR_REPLAY_SOCKET;
  if (socket && !options.gameDirectory) throw Error('Remote archive requires independent workers');
  const archiveConfig = resolveArchiveConfig({
    dataDir: archiveDataDir, archiveDir: options.archiveDir, maxBytes: options.archiveMaxBytes,
  });
  const matchArchiveService =
    options.matchArchiveService ??
    options.matchRunnerOptions?.matchArchiveService ??
    (socket ? archiveClient(socket, archiveConfig) : new MatchArchiveService(archiveConfig));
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
    (options.gameDirectory ? new GameController(options.gameDirectory) : createMatchRunnerController({
      ...options.matchRunnerOptions,
      metrics,
      matchArchiveService,
    }));

  // A test without explicit storage must never sweep the user's default archive.
  const sweepArchive = Boolean(
    !process.env.VITEST ||
    options.matchArchiveService ||
    options.matchRunnerOptions?.matchArchiveService ||
    options.archiveDir ||
    archiveDataDir,
  );
  return { accounts, matchArchiveService, metrics, recordLobby, matchController, sweepArchive };
}

export function createCatalogServices(options: ServerAppOptions) {
  const barDataDir = path.resolve(
    options.barDataDir ?? options.matchRunnerOptions?.barDataDir ?? resolveDefaultBarDataDir(),
  );
  const assetCacheDir = options.assetCacheDir ?? options.matchRunnerOptions?.assetCacheDir;
  const storeDir = options.assetCacheDir || options.matchRunnerOptions?.assetCacheDir;
  const mapMetadata = new MapMetadataResolver(options.mapMetadataOptions);
  const mapCatalogService =
    options.mapCatalogService ??
    new MapCatalogService({
      barDataDir,
      assetCacheDir,
    });
  const modOptionsCatalogService =
    options.modOptionsCatalogService ??
    new ModOptionsCatalogService({
      barDataDir,
      assetCacheDir,
      engineDir: options.engineDir ?? options.matchRunnerOptions?.engineDir,
    });
  const presetStore =
    options.presetStore ?? new PresetStore(storeDir ? path.join(storeDir, 'presets.json') : undefined);
  const mapStatsStore =
    options.mapStatsStore ??
    new MapStatsStore(storeDir ? path.join(storeDir, 'map-stats.json') : undefined);
  const mutatorService =
    options.mutatorService ??
    new MutatorService({
      catalog: modOptionsCatalogService,
      cacheDir: assetCacheDir,
    });

  return {
    mapMetadata,
    mapCatalogService,
    mapStatsStore,
    modOptionsCatalogService,
    presetStore,
    mutatorService,
  };
}
