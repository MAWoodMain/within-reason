import {
  type AiKind,
  type UpdateCustomConfig,
  type CustomAllyTeamConfig,
  type CustomGameMode,
  type CustomLobbyConfig,
  type FactionChoice,
  type LastCompletedMatchSummary,
  type LobbyChatMessage,
  type MatchStatus,
  type MatchTelemetry,
  type MobaLaneRole,
  type MutatorArchiveSpec,
  type RoomMode,
  type SlotAssignment,
  type StartPosType,
  type TierStartBranch,
  type TierStartConfig,
} from '@within-reason/shared';
import { type ParsedReplay } from '../analyzer/sdfzParser.js';
import { type CustomMatchWorkerSpec } from '../orchestrator/matchRunner.js';
import { type GenerateCustomScriptInput } from '../orchestrator/scriptGenerator.js';

export const DEFAULT_HOST_PORT = 8452;
export const DEFAULT_MAX_AIS_PER_WORKER = 24;
export const DEFAULT_HOST_DISCONNECT_GRACE_MS = 60_000;
export const DEFAULT_LOBBY_IDLE_TIMEOUT_MS = 15 * 60_000;
export const DEFAULT_ROOM_ACCESS_MAX_AGE_MS = 24 * 60 * 60_000;
export const MAX_VALID_PLAYER_NUM = 254; // 255 is SERVER_PLAYER in RecoilEngine
export class RoomError extends Error {
  readonly code: string;
  readonly statusCode: number;

  constructor(code: string, message: string, statusCode = 400) {
    super(message);
    this.name = 'RoomError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export interface InitialCustomBotSpec {
  allyTeamId: number;
  aiShortName: string;
  aiVersion?: string;
  aiKind?: AiKind;
  aiOptions?: Record<string, string>;
  faction?: FactionChoice;
  handicap?: number;
  lane?: MobaLaneRole;
  startBranch?: TierStartBranch;
}

export interface CreateCustomRoomOptions {
  passcode?: string;
  hostName?: string;
  hostPort?: number;
  maxAIsPerWorker?: number;
  title?: string;
  engineVersion: string;
  gameType: string;
  gameMode?: CustomGameMode;
  mapName: string;
  mapFileName?: string;
  startPosType?: StartPosType;
  isFfa?: boolean;
  allyTeams?: CustomAllyTeamConfig[];
  startBoxPresetIndex?: number | null;
  startBoxesSetEncoded?: string;
  modOptions?: Record<string, string>;
  mapOptions?: Record<string, string>;
  presetName?: string;
  mutators?: MutatorArchiveSpec[];
  enabledCustomUnits?: string[];
  tierStart?: TierStartConfig | null;
  initialBots?: InitialCustomBotSpec[];
}

export interface CustomLaunchPlan {
  hostPort: number;
  customScriptInput: Omit<
    GenerateCustomScriptInput,
    'hostPort' | 'autohostPort' | 'autohostIp'
  >;
  customWorkers: CustomMatchWorkerSpec[];
  customHumanPlayerNums: number[];
  /** Launch-time engine player numbers and room member IDs, excluding spectators. */
  campaignCommanders?: Map<number, string>;
}

export interface AIWorkerTeamAssignment {
  teamId: number;
  aiShortName: string;
  aiVersion?: string;
  name: string;
}

export interface InternalMember {
  memberId: string;
  displayName: string;
  isHost: boolean;
  isEditor: boolean;
  ready: boolean;
  connected: boolean;
  connectedSince: number | null;
  expiresAt: number;
  claimedPlayerNum: number | null;
}

export interface InternalRoom {
  roomId: string;
  title: string;
  hasCustomTitle: boolean;
  mode: RoomMode;
  createdAt: string;
  passcode: string;
  parsedReplay: ParsedReplay | null;
  demoBuffer: Buffer | null;
  customLobby?: CustomLobbyConfig;
  targetFrame: number;
  hostPort: number;
  activeHostPort: number | null;
  activeMatchAttemptId: string | null;
  nextLiveSpectatorNum?: number;
  maxAIsPerWorker: number;
  slots: SlotAssignment[];
  members: Map<string, InternalMember>;
  tokenToMemberId: Map<string, string>;
  slotPasswords: Map<number, string>;
  chatMessages: LobbyChatMessage[];
  matchStatus: MatchStatus;
  matchStatusDetail?: string;
  replayProgressFrame?: number;
  matchError?: string;
  matchTelemetry: MatchTelemetry;
  lastCompletedMatch?: LastCompletedMatchSummary | null;
  awaitingHost: boolean;
  hostGraceUntil?: number;
  idleUntil?: number;
  hostGraceTimer: ReturnType<typeof setTimeout> | null;
  afkTimer?: ReturnType<typeof setTimeout>;
  afkWarning?: boolean;
  idleTimer: ReturnType<typeof setTimeout> | null;
  idleSince: number | null;
}

export type CustomRoom = InternalRoom & { customLobby: CustomLobbyConfig };

export function requireHostOrEditor(member: InternalMember): void {
  if (!member.isHost && !member.isEditor) {
    throw new RoomError(
      'FORBIDDEN',
      'Only the room host or an editor can perform this action',
      403,
    );
  }
}

export function createEmptyTelemetry(): MatchTelemetry {
  return {
    connectedPlayerNums: [],
    playerStates: {},
    syncProgress: null,
    recentLogs: [],
  };
}

/** Only server-resolved archives can be attached to a room. */
export interface CustomConfigPatch extends Omit<UpdateCustomConfig, 'mutatorIds' | 'enabledCustomUnits'> {
  mutators?: MutatorArchiveSpec[] | null;
  enabledCustomUnits?: string[] | null;
}
