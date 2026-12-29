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
