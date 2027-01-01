import type { CustomGameMode, FactionChoice, MobaLaneRole } from '../gameModes.js';
import type { PlayerAccount } from './accounts.js';
import type { LastCompletedMatchSummary } from './archive.js';
import type { CustomAllyTeamConfig } from './maps.js';
import type { PlayerStatusKind, ReplaySummary } from './replay.js';
import type { MutatorArchiveSpec, TdVariant } from './units.js';

export type RoomMode = 'custom' | 'resume';

export type AiKind = 'skirmish' | 'lua';
export type StartPosType = 0 | 1 | 2 | 3;

export type TierStartTier = 't2' | 't3' | 't4';
export type TierStartBranch = 'auto' | 'bots' | 'vehicles' | 'air' | 'sea';

export interface TierStartConfig {
  tier: TierStartTier;
  ecoScale: number;
}

export const TIER_START_ECO_SCALE_MIN = 0.5;
export const TIER_START_ECO_SCALE_MAX = 3.0;
export const TIER_START_ECO_SCALE_STEP = 0.25;
export const TIER_START_ECO_SCALE_DEFAULT = 1.0;

export const TIER_START_REQUIRED_T4_UNITS: readonly string[] = [
  'zzz_eco_t4_singularity_reactor',
  'zzz_eco_t4_matter_synthesizer',
  'zzz_eco_t4_quantum_vault',
  'zzz_eco_t4_nano_array',
];

export const TIER_START_RECOMMENDED_T4_UNITS: readonly string[] = [
  ...TIER_START_REQUIRED_T4_UNITS,
  'zzz_eco_t3_metal_extractor',
  'zzz_eco_t3_constructor',
];

export const TIER_START_CUSTOM_T3_UNITS: readonly string[] = [
  'zzz_eco_t3_metal_extractor',
  'zzz_eco_t3_fusion_reactor',
  'zzz_eco_t3_energy_converter',
  'zzz_eco_t3_resource_vault',
  'zzz_eco_t3_nano_spire',
  'zzz_eco_t3_constructor',
];

export interface CustomLobbyConfig {
  /** Party limit, expressed as the number of playable missions. */
  campaignUnlocked?: number;
  title: string;
  engineVersion: string;
  gameType: string;
  gameMode?: CustomGameMode;
  mapName: string;
  mapFileName?: string;
  startPosType: StartPosType;
  isFfa?: boolean;
  allyTeams: CustomAllyTeamConfig[];
  startBoxPresetIndex: number | null;
  startBoxesSetEncoded?: string;
  modOptions: Record<string, string>;
  mapOptions: Record<string, string>;
  presetName?: string;
  mutators?: MutatorArchiveSpec[];
  /** Granular per-unit enabled IDs across custom mutator packs. */
  enabledCustomUnits?: string[];
  tierStart?: TierStartConfig;
}

export interface LobbyChatMessage {
  id: string;
  memberId: string;
  senderName: string;
  text: string;
  timestamp: string;
  isHost: boolean;
}

export type SlotMode = 'human' | 'ai' | 'unclaimed' | 'spectator';

export interface SlotAssignment {
  playerNum: number;
  originalName: string;
  teamId: number;
  allyTeamId: number | null;
  originalStatus: PlayerStatusKind;
  lastCommandFrame: number | null;
  mode: SlotMode;
  claimedByMemberId: string | null;
  claimedByName: string | null;
  isDynamicSpectator?: boolean;
  aiShortName?: string;
  aiVersion?: string;
  aiOptions?: Record<string, string>;
  /** Custom-lobby fields */
  faction?: FactionChoice;
  rgbColor?: [number, number, number];
  handicap?: number;
  aiKind?: AiKind;
  aiDisplayName?: string;
  lane?: MobaLaneRole;
  startBranch?: TierStartBranch;
}

export interface RoomMember {
  memberId: string;
  displayName: string;
  isHost: boolean;
  isEditor: boolean;
  ready: boolean;
  connected: boolean;
  claimedPlayerNum: number | null;
}

export type MatchStatus =
  | 'IDLE'
  | 'WAITING_FOR_CLIENTS'
  | 'REPLAYING_DEMO'
  | 'SYNC_BARRIER'
  | 'LIVE'
  | 'STOPPED'
  | 'ERROR';

export function isMatchStatusActive(status: MatchStatus): boolean {
  return (
    status === 'WAITING_FOR_CLIENTS' ||
    status === 'REPLAYING_DEMO' ||
    status === 'SYNC_BARRIER' ||
    status === 'LIVE'
  );
}

export interface MatchSyncProgress {
  frame: number;
  synced: number;
  total: number;
}

export type PlayerLoadState =
  | 'waiting'
  | 'loading'
  | 'loaded'
  | 'catching_up'
  | 'synced'
  | 'ingame'
  | 'disconnected';

export interface MatchTelemetry {
  connectedPlayerNums: number[];
  playerStates?: Record<number, PlayerLoadState>;
  syncProgress: MatchSyncProgress | null;
  recentLogs: string[];
}

export interface RoomState {
  /** Private to the receiving member. Never persist in the shared lobby. */
  campaignCompleted?: number;
  roomId: string;
  title: string;
  mode: RoomMode;
  createdAt: string;
  hasPasscode: boolean;
  activeHostPort?: number | null;
  replay: ReplaySummary | null;
  customLobby?: CustomLobbyConfig;
  targetFrame: number;
  maxAIsPerWorker: number;
  slots: SlotAssignment[];
  members: RoomMember[];
  chatMessages?: LobbyChatMessage[];
  matchStatus: MatchStatus;
  matchStatusDetail?: string;
  replayProgressFrame?: number;
  matchError?: string;
  matchTelemetry?: MatchTelemetry;
  lastCompletedMatch?: LastCompletedMatchSummary | null;
}

export interface ServerCapacityInfo {
  total: number;
  inUse: number;
  available: number;
  basePort: number;
  maxPort: number;
}

export type PublicRoomStatus =
  | 'waiting'
  | 'starting'
  | 'in_game'
  | 'waiting_for_server'
  | 'stopped'
  | 'error';

export interface PublicRoomSummary {
  /** One-based mission position in the campaign. */
  campaignMission?: number;
  roomId: string;
  title: string;
  mode: RoomMode;
  gameMode: CustomGameMode | 'resume';
  tdVariant?: TdVariant;
  mapName: string;
  hostName: string;
  humanPlayerCount: number;
  hasPasscode: boolean;
  matchStatus: MatchStatus;
  status: PublicRoomStatus;
  canSpectate: boolean;
  createdAt: string;
}

export interface BrowserRoomMembershipSummary {
  roomId: string;
  memberId: string;
  displayName: string;
  isHost: boolean;
  isEditor: boolean;
  expiresAt: string;
}

export interface PublicRoomsListResponse {
  access?: Pick<PlayerAccount, 'id' | 'can_host' | 'admin' | 'campaignProgress'> | null;
  capacity: ServerCapacityInfo;
  rooms: PublicRoomSummary[];
  memberships: Record<string, BrowserRoomMembershipSummary>;
}

export interface AdminLiveRoomSummary {
  roomId: string;
  title: string;
  mode: RoomMode;
  gameMode: CustomGameMode | 'resume';
  mapName: string;
  hostName: string;
  humanPlayerCount: number;
  connectedCount: number;
  hasPasscode: boolean;
  matchStatus: MatchStatus;
  assignedPort: number | null;
  matchStartedAt: string | null;
  durationSeconds: number | null;
  processCount: number;
  createdAt: string;
  idleSince: string | null;
}

export interface AdminSystemStats {
  cpuCount: number;
  loadAvg1m: number;
  totalMemBytes: number;
  freeMemBytes: number;
  processRssBytes: number;
  replayBufferBytes: number;
}

export interface AdminDeploymentVersion {
  deployed: string | null;
  master: string | null;
  checkedAt: number;
}

export interface AdminLiveRoomsResponse {
  capacity: ServerCapacityInfo;
  system: AdminSystemStats;
  rooms: AdminLiveRoomSummary[];
}

export interface ScalingPolicy {
  automatic: boolean;
  minimum: number;
  spare: number;
  idleMinutes: number;
}

export interface PoolReport {
  target: number;
  message: string;
  slots: Array<{ slot: number; state: string; started: number; cpu?: string; memory?: string; build: string }>;
}

export interface RuntimeSettings {
  forwardedPorts?: import('../forwardedPorts.js').ForwardedPort[];
  scaling?: ScalingPolicy;
  maxGameServers: number;
  lobbyIdleTimeoutMinutes: number;
  hostDisconnectGraceSeconds: number;
}

export interface InfrastructureChange {
  revision: number;
  // null removes all overrides and resumes following host defaults.
  settings: RuntimeSettings | null;
}

export type ReleaseAction = 'enable' | 'pause' | 'check' | 'deploy' | 'rollback';
export interface ReleaseStatus {
  services?: Array<{ role: string; state: string; sha?: string }>;
  pool?: PoolReport;
  revision: number;
  automatic: boolean;
  current: string;
  previous?: string;
  candidate?: string;
  target?: string;
  message: string;
  heartbeat: number;
  checked?: number;
  history: string[];
  pending?: ReleaseAction;
}

interface TimingSummary {
  samples: number;
  p50: number;
  p95: number;
  p99: number;
  max: number;
}

export interface InfrastructureStatus {
  reservedPorts?: number[];
  performance?: {
    apiMs: TimingSummary;
    eventLoopDelayMs: TimingSummary;
    gameWrites?: { pending: number; busyRetries: number; busyErrors: number; failures: number };
  };
  releases?: ReleaseStatus;
  workers?: { port: number; online: boolean; compatible: boolean; build: string; phase: string }[];
  revision: number;
  defaults: RuntimeSettings;
  settings: RuntimeSettings;
  overrides: Partial<RuntimeSettings>;
  capacity: ServerCapacityInfo;
  system: AdminSystemStats;
  history: Array<{
    revision: number;
    at: number;
    actor: string;
    before: RuntimeSettings;
    after: RuntimeSettings;
    reset: boolean;
  }>;
}
