export type PlayerStatusKind = 'active' | 'resigned' | 'disconnected' | 'spectator';

export interface ReplayPlayerInfo {
  playerNum: number;
  name: string;
  teamId: number;
  allyTeamId: number | null;
  spectator: boolean;
  countryCode?: string;
  rank?: number;
  skill?: string;
  accountId?: string;
  isDynamicJoin?: boolean;
  joinedAtFrame?: number;
}

export interface ReplayTeamInfo {
  teamId: number;
  allyTeamId: number;
  teamLeader: number;
  rgbColor: [number, number, number] | null;
  side?: string;
  handicap?: number;
}

export interface ReplayAllyTeamInfo {
  allyTeamId: number;
  numAllies?: number;
  startRectLeft?: number;
  startRectTop?: number;
  startRectRight?: number;
  startRectBottom?: number;
}

export interface ReplaySummary {
  engineVersion: string;
  gameType: string;
  mapName: string;
  gameId: string;
  unixTime: number;
  startPosType: number;
  totalFrames: number;
  durationSeconds: number;
  headerGameTimeSec: number;
  wallclockTimeSec: number;
  maxPlayerNumSeen: number;
  players: ReplayPlayerInfo[];
  teams: ReplayTeamInfo[];
  allyTeams: ReplayAllyTeamInfo[];
}

export interface ReplayPlayerStatus {
  playerNum: number;
  name: string;
  teamId: number;
  allyTeamId: number | null;
  status: PlayerStatusKind;
  lastCommandFrame: number | null;
}

export interface ReplaySnapshotAtFrame {
  targetFrame: number;
  totalFrames: number;
  maxPlayerNumSeen: number;
  players: ReplayPlayerStatus[];
}

export interface ReplayActivityBucket {
  startFrame: number;
  endFrame: number;
  byAllyTeam: Record<number, number>;
  total: number;
}

export type ReplayTimelineEventType = 'resign' | 'disconnect' | 'ping' | 'chat';
export type ReplayChatScope = 'all' | 'allies' | 'spectators';

export interface ReplayTimelineEvent {
  frame: number;
  type: ReplayTimelineEventType;
  playerNum: number;
  playerName: string;
  allyTeamId: number | null;
  text: string;
  x?: number;
  z?: number;
  scope?: ReplayChatScope;
}

export interface ReplayStartPos {
  playerNum: number;
  teamId: number;
  allyTeamId: number | null;
  playerName: string;
  x: number;
  z: number;
}

/**
 * Compact positional order tuple: [frame, playerNum, kindCode, x, z]
 * kindCode: 0 = move, 1 = combat, 2 = build
 */
export type ReplayCommandSample = [number, number, number, number, number];

export interface ReplayPreviewData {
  mapName: string;
  mapWidthElmos: number;
  mapHeightElmos: number;
  hasMinimapImage: boolean;
  totalFrames: number;
  bucketSizeFrames: number;
  activityBuckets: ReplayActivityBucket[];
  startPositions: ReplayStartPos[];
  events: ReplayTimelineEvent[];
  commandSamples: ReplayCommandSample[];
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
}

export interface RoomMember {
  memberId: string;
  displayName: string;
  isHost: boolean;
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
  roomId: string;
  createdAt: string;
  replay: ReplaySummary;
  targetFrame: number;
  maxAIsPerWorker: number;
  slots: SlotAssignment[];
  members: RoomMember[];
  matchStatus: MatchStatus;
  matchStatusDetail?: string;
  replayProgressFrame?: number;
  matchError?: string;
  matchTelemetry?: MatchTelemetry;
}

/**
 * Matches Phase 1 CResumeController::LoadConfig JSON schema verbatim
 * (engine-patch/RecoilEngine/rts/Net/ResumeController.cpp).
 */
export interface ResumeSlotConfigJson {
  playerNum: number;
  role: SlotMode;
  newName?: string;
  password?: string;
  teamId?: number;
  aiShortName?: string;
  aiVersion?: string;
}

/**
 * Matches Phase 1 CResumeController::LoadConfig aiWorkers[] schema verbatim.
 */
export interface ResumeAIWorkerConfigJson {
  workerIndex: number;
  playerNum: number;
  name: string;
  password: string;
  assignedTeams: number[];
}

/**
 * Matches Phase 1 CResumeController::LoadConfig root JSON schema verbatim.
 */
export interface ResumeConfigJson {
  hostPort?: number;
  keepDemoChat?: boolean;
  handoffCountdownSec?: number;
  slots: ResumeSlotConfigJson[];
  aiWorkers?: ResumeAIWorkerConfigJson[];
}

export interface LocalReplayEntry {
  fileName: string;
  sizeBytes: number;
  mtimeMs: number;
}

export interface LaunchPayload {
  engineVersion: string;
  gameType: string;
  mapName: string;
  hostIp: string;
  hostPort: number;
  myPlayerName: string;
  myPasswd: string;
}

export type ClientWsMessage =
  | { type: 'set_timestamp'; targetFrame: number }
  | { type: 'claim_slot'; playerNum: number }
  | { type: 'claim_spectator' }
  | { type: 'unclaim_slot'; playerNum?: number }
  | {
      type: 'set_slot_mode';
      playerNum: number;
      mode: 'ai' | 'unclaimed';
      aiShortName?: string;
      aiVersion?: string;
      aiOptions?: Record<string, string>;
    }
  | {
      type: 'set_all_unclaimed_mode';
      mode: 'ai' | 'unclaimed';
      aiShortName?: string;
      aiVersion?: string;
    }
  | { type: 'set_ready'; ready: boolean }
  | { type: 'start_match' }
  | { type: 'force_start' }
  | { type: 'stop_match' };

export type ServerWsMessage =
  | { type: 'room_state'; state: RoomState }
  | {
      type: 'match_status';
      status: MatchStatus;
      detail?: string;
      currentFrame?: number;
      targetFrame?: number;
      telemetry?: MatchTelemetry;
    }
  | { type: 'error'; code: string; message: string };
