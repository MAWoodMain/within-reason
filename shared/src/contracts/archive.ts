import type { CustomGameMode } from '../gameModes.js';
import type { RoomMode } from './lobby.js';
import type { TdVariant } from './units.js';

export type MatchReportCategory =
  | 'bug'
  | 'balance'
  | 'ui'
  | 'pathing'
  | 'crash'
  | 'lag'
  | 'note';

export type MatchReportSource = 'chat' | 'ui';

export interface MatchBugReportCamera {
  name?: string;
  px?: number;
  py?: number;
  pz?: number;
  rx?: number;
  ry?: number;
  dist?: number;
  height?: number;
}

export interface MatchBugReportSelectedUnit {
  unitID?: number;
  defName: string;
  hp?: number;
  maxHp?: number;
  xp?: number;
  tdRank?: number;
  tdKills?: number;
}

export interface MatchBugReportContext {
  gameFrame?: number;
  clock?: string;
  camera?: MatchBugReportCamera;
  cursorWorld?: { x: number; z: number };
  selectedUnits?: MatchBugReportSelectedUnit[];
  modeState?: Record<string, unknown>;
  recentErrors?: string[];
}

export interface MatchBugReport {
  reportId: string;
  reportSeq: number;
  source: MatchReportSource;
  category: MatchReportCategory;
  note: string;
  postGameNote?: string;
  playerNum: number;
  playerName: string;
  receivedAt: string; // ISO-8601
  approxGameSec?: number;
  gameFrame?: number;
  context?: MatchBugReportContext;
}

export interface MatchTelemetryTdLane {
  lane: number;
  team: number;
  playerId?: number;
  playerName: string;
  placement: number;
  eliminatedFrame?: number;
  wavesSurvived: number;
  lives: number;
  metal: number;
  kills: number;
  leaks: number;
  sabotageSpent: number;
  sabotageSends: number;
  sabotageLeaks: number;
}

export interface MatchTelemetryTdWave {
  wave: number;
  domains?: string[];
  totalHp?: number;
  count?: number;
  livesBefore?: number;
  livesAfter?: number;
  leakedByDef?: Record<string, number>;
  durationSec?: number;
  metalTotal?: number;
}

export interface MatchTelemetryTdTowerSummary {
  built: number;
  sold: number;
  maxRank: number;
  totalKills: number;
  totalDamage: number;
  totalMetalInvested: number;
  /** Sum of fractions of active waves each tower was present. */
  towerWaves?: number;
  /** Same fractions weighted by metal invested at that time. */
  metalWaves?: number;
}

export interface MatchTelemetryMobaChampion {
  defName: string;
  team: number;
  lane?: string;
  level?: number;
  kills?: number;
  deaths?: number;
  assists?: number;
  gold?: number;
}

export interface GlasswakeSummary {
  swarmKills: number;
  commanders: number;
  supplies: number;
  repairs: number;
  /** Omitted until the Crown arrives. */
  crownHealthPercent?: number;
}

export interface MatchTelemetrySnapshot {
  gameMode: CustomGameMode;
  updatedAt: string;
  gameFrame?: number;
  durationSec?: number;
  winner?: string | number | null;
  outcome?: string;
  armsRaceEra?: number;
  glasswake?: GlasswakeSummary;
  // TD fields
  variant?: TdVariant;
  sabotage?: boolean;
  winnerLane?: number;
  laneResults?: MatchTelemetryTdLane[];
  waves?: MatchTelemetryTdWave[];
  towers?: Record<string, MatchTelemetryTdTowerSummary>;
  abilities?: { empCasts?: number; junoCasts?: number };
  waveReached?: number;
  livesRemaining?: number;
  // MOBA fields
  blueKills?: number;
  redKills?: number;
  turretFallTimes?: Array<{ side?: string; lane?: string; tier?: number; timeSec: number }>;
  champions?: MatchTelemetryMobaChampion[];
  // Standard fields
  teamCount?: number;
  customUnitsEnabled?: string[];
  customUnitsBuiltCount?: number;
  // Extensible bag for any mode-specific extras
  extra?: Record<string, unknown>;
}

export type MatchInterviewDifficulty = 'too_easy' | 'just_right' | 'too_hard';

export interface MatchInterviewSubmission {
  matchId: string;
  playerName: string;
  submittedAt: string;
  updatedAt?: string;
  funRating?: number; // 1-5
  difficulty?: MatchInterviewDifficulty;
  weakPicks?: string[];
  strongPicks?: string[];
  unfairWave?: number | null;
  tags?: string[];
  reportAnnotations?: Record<string, string>; // reportId -> post-game note
  freeText?: string;
}

/** Public-safe archived player metadata (strictly no passwords, tokens, or IPs). */
export interface MatchArchivePlayer {
  name: string;
  teamId?: number;
  allyTeamId?: number;
  isSpectator: boolean;
  isAi?: boolean;
  aiShortName?: string;
  faction?: string;
}

export interface MatchArchiveOutcome {
  status: 'completed' | 'stopped' | 'error' | 'in_progress';
  winner?: string | number | null;
  winningAllyTeams?: number[];
  waveReached?: number;
  livesRemaining?: number;
  result?: 'victory' | 'defeat' | 'draw' | 'unknown';
  detail?: string;
}

export interface MatchArchiveMeta {
  matchId: string;
  roomId: string;
  startedAt: string;
  endedAt?: string;
  durationSec: number;
  roomMode: RoomMode;
  gameMode: CustomGameMode;
  mapName: string;
  engineVersion: string;
  gameType: string;
  gitSha?: string;
  mutatorArchiveId?: string;
  mutatorSha256?: string;
  players: MatchArchivePlayer[];
  modOptions: Record<string, string>;
  outcome: MatchArchiveOutcome;
  pinned: boolean;
  adminNotes?: string;
  tags?: string[];
  reportCount: number;
  clientErrorCount: number;
  /** First sync mismatch in the dedicated log. The engine may omit the frame. */
  serverDesync?: { firstFrame?: number };
  interviewCount: number;
  avgFunRating?: number | null;
  totalBytes: number;
  hasReplay: boolean;
  hasInfolog: boolean;
  hasScript: boolean;
  hasTelemetry: boolean;
  identitiesMasked?: boolean;
}

export interface MatchArchiveStorageStats {
  archiveDir: string;
  usedBytes: number;
  maxBytes: number;
  usageRatio: number;
  matchCount: number;
  pinnedCount: number;
  pinnedBytes: number;
  pinnedWarning: boolean; // true when pinnedBytes > 0.8 * maxBytes
}

export interface AdminMatchesQuery {
  mode?: CustomGameMode;
  hasReports?: boolean;
  hasErrors?: boolean;
  pinned?: boolean;
  map?: string;
  since?: string;
  limit?: number;
  offset?: number;
}

export interface AdminMatchesListResponse {
  matches: MatchArchiveMeta[];
  total: number;
  limit: number;
  offset: number;
}

export interface AdminMatchDetailResponse {
  meta: MatchArchiveMeta;
  reports: MatchBugReport[];
  telemetry: MatchTelemetrySnapshot | null;
  interviews: MatchInterviewSubmission[];
  files: {
    replayBytes: number | null;
    infologBytes: number | null;
    scriptBytes: number | null;
    telemetryBytes: number | null;
    reportsBytes: number | null;
    interviewsBytes: number | null;
  };
}

export interface MatchPatchRequest {
  pinned?: boolean;
  adminNotes?: string;
  tags?: string[];
}

export interface AdminAnalyticsSummary {
  mode: CustomGameMode | 'all';
  days: number;
  matchCount: number;
  completedCount: number;
  avgDurationSec: number;
  reportCategoryCounts: Record<string, number>;
  matchesWithErrors: number;
  interviewCount: number;
  avgFunRating: number | null;
  difficultyCounts: Record<MatchInterviewDifficulty, number>;
  glasswake?: {
    decidedMatches: number;
    matchesWithWave: number;
    avgWaveReached: number | null;
    victoryRate: number;
  };
  td?: {
    avgWaveReached: number | null;
    victoryRate: number | null;
    topLeakedCreeps: Array<{ defName: string; count: number }>;
    towerStats: Array<{
      towerId: string;
      matchesBuilt: number;
      totalBuilt: number;
      totalKills: number;
      totalDamage: number;
      totalMetalInvested: number;
      /** Legacy cumulative ratio, retained for existing API clients. */
      damagePerMetal: number;
      damagePerTowerWave?: number;
      damagePerMetalWave?: number;
    }>;
  };
}

export interface LastCompletedMatchReportRef {
  reportId: string;
  reportSeq: number;
  category: MatchReportCategory;
  note: string;
  postGameNote?: string;
  playerName: string;
  approxGameSec?: number;
  gameFrame?: number;
}

export interface LastCompletedMatchSummary {
  glasswake?: GlasswakeSummary;
  matchId: string;
  roomId: string;
  gameMode: CustomGameMode;
  mapName: string;
  durationSec: number;
  endedAt: string;
  interviewExpiresAt: string; // endedAt + 15 minutes
  outcomeSummary: string;
  builtTowers?: string[];
  maxWave?: number;
  reports: LastCompletedMatchReportRef[];
}
