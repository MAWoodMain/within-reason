import type http from 'node:http';
import type express from 'express';
import type { WebSocketServer } from 'ws';
import type {
  LastCompletedMatchSummary,
  MatchStatus,
  MatchTelemetry,
  ResumeConfigJson,
  RoomMode,
  RoomState,
} from '@within-reason/shared';

import type { MapMetadataOptions } from '../analyzer/mapMetadata.js';
import type { MatchArchiveService } from '../archive/matchArchiveService.js';
import type {
  MapCatalogService,
  MapStatsStore,
  ModOptionsCatalogService,
  PresetStore,
} from '../catalog/index.js';
import type { MutatorService } from '../mutators/index.js';
import type { MatchArchiveStartMetadata } from '../orchestrator/matchReportingSession.js';
import type {
  CustomMatchWorkerSpec,
  CustomMutatorMountSpec,
  MatchRunnerOptions,
  MatchRuntimeInfo,
} from '../orchestrator/matchRunner.js';
import type { GenerateCustomScriptInput } from '../orchestrator/scriptGenerator.js';
import type { ServerPool } from '../orchestrator/serverPool.js';
import type { AIWorkerTeamAssignment, RoomManager } from '../rooms/roomManager.js';
import type { AccountOptions } from '../security/accounts.js';
import type { AuthRateLimiterOptions } from '../security/authRateLimiter.js';
import type { BrowserSessionStore } from '../security/browserSessionStore.js';
import type { UrlGuardOptions } from '../security/urlGuard.js';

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
  campaignCredit?: { mission: string; owners: Map<number, string> };
  onCampaignVictory?: (playerNums: number[]) => void;
  onCleanupComplete?: (attemptId?: string) => void;
}

export interface MatchController {
  startMatch(ctx: MatchControllerContext): Promise<void>;
  stopMatch(roomId: string): Promise<void>;
  readDirector?(room: string): import('@within-reason/shared').DirectorSample | undefined;
  tuneDirector?(room: string, request: import('@within-reason/shared').DirectorRequest): boolean;
  forceStartMatch?(roomId: string): Promise<void>;
  addLiveSpectator?(
    roomId: string,
    name: string,
    password: string,
    slotPlayerNum?: number,
    sessionHash?: string,
  ): Promise<void> | void;
  getRuntimeInfo?(roomId: string): MatchRuntimeInfo | null;
  /** Independent workers retain process ownership when the lobby shuts down. */
  detach?(): Promise<void>;
  checkpointRoom?(roomId: string): void;
  forgetRoom?(roomId: string): void;
  prepareHandoff?(): boolean;
  stopAllMatches?(): Promise<void>;
}

export interface ServerAppOptions {
  gameDirectory?: string;
  hostSecret: string;
  adminToken?: string;
  diagnosticsToken?: string;
  diagnosticsDetailToken?: string;
  campaignReviewKeySha256?: string;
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
  infrastructureDbPath?: string;
  strategyDbPath?: string;
  strategyToken?: string;
  replayImportToken?: string;
  metricsDbPath?: string;
  archiveDir?: string;
  archiveMaxBytes?: number;
  matchArchiveService?: MatchArchiveService;
  staticDir?: string;
}

export type CreateServerAppOptions = ServerAppOptions;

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
