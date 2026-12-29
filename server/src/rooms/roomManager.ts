import crypto from 'node:crypto';

import {
  campaignAllows,
  campaignForMode,
  campaignUnlocked,
  type CampaignDefinition,
  GLASSWAKE_MAX_PLAYERS,
  LAST_TOLL_MAX_PLAYERS,
  RTD_MAX_PLAYERS,
  type CustomGameMode,
  type CustomLobbyConfig,
  type LastCompletedMatchSummary,
  type LaunchPayload,
  type LobbyChatMessage,
  type MatchStatus,
  type MatchTelemetry,
  type MutatorArchiveSpec,
  type PublicRoomStatus,
  type PublicRoomSummary,
  type ResumeConfigJson,
  type RoomMember,
  type RoomMode,
  type RoomState,
  type SlotAssignment,
  type StartBoxRect,
  TD_VERSUS_MAX_PLAYERS,
  MOBA_MAX_PLAYERS_PER_SIDE,
  isMatchStatusActive,
} from '@within-reason/shared';
import { InvalidReplayError, type ParsedReplay } from '../analyzer/sdfzParser.js';
import { analyzeAtFrame } from '../analyzer/timeline.js';
import { sanitizeScriptPlayerName } from '../orchestrator/scriptGenerator.js';
import {
  createEmptyTelemetry,
  DEFAULT_HOST_PORT,
  DEFAULT_MAX_AIS_PER_WORKER,
  DEFAULT_HOST_DISCONNECT_GRACE_MS,
  DEFAULT_LOBBY_IDLE_TIMEOUT_MS,
  DEFAULT_ROOM_ACCESS_MAX_AGE_MS,
  MAX_VALID_PLAYER_NUM,
  RoomError,
  type InitialCustomBotSpec,
  type CreateCustomRoomOptions,
  type CustomLaunchPlan,
  type AIWorkerTeamAssignment,
  type InternalMember,
  type InternalRoom,
  type CustomRoom,
  requireHostOrEditor,
} from './roomModel.js';
import {
  requireEditableSlot,
  rtdTitle,
  ORDER_SIDE,
  requireScenarioSeat,
  countNonSpectatorSlotsOnTeam,
} from './scenarioRules.js';
import { isTdVersus, preservesPlayerNumbers } from './tdRules.js';
import {
  reconcileHumanFactions,
  validateAiSlotInputs,
  sanitizeDisplayName,
  normalizeRoomPasscode,
} from './lobbyValidation.js';
import { syncFfaAllyTeams } from './startBoxes.js';
import { buildCustomLaunchPlan } from './customLaunch.js';
import { buildResumeConfig, getAIWorkerAssignments } from './resumeLaunch.js';
import { createCustomRoom } from './customRoom.js';
import {
  pickUnusedPaletteColor,
  ensureUniqueSanitizedName,
  compactCustomSlots,
  addCustomBots,
  type SlotSettingsPatch,
  updateSlotSettings,
} from './lobbyRoster.js';
import {
  type CustomConfigPatch,
  type PresetEdit,
  updateCustomConfig,
  setModOptions,
  setAllyTeamCount,
  applyPreset,
} from './lobbyEdits.js';

// Keep the public room API stable for current callers.
export {
  MOBA_MAP_NAME,
  MOBA_MAP_FILE_NAME,
  MOBA_MODE_PACK_ID,
  MOBA_MAX_PLAYERS_PER_SIDE,
  MOBA_DEFAULT_MOD_OPTIONS,
  TIER_START_LOCKED_MODES,
  isMatchStatusActive,
  SIEGE_MODE_PACK_ID,
  TD_DEFAULT_MOD_OPTIONS,
  TD_MAP_FILE_NAME,
  TD_MAP_NAME,
  TD_MODE_PACK_ID,
  SCAV_DEFAULT_MOD_OPTIONS,
  SCAV_MODE_PACK_ID,
} from '@within-reason/shared';
export {
  DEFAULT_HOST_PORT,
  DEFAULT_MAX_AIS_PER_WORKER,
  DEFAULT_HOST_DISCONNECT_GRACE_MS,
  DEFAULT_LOBBY_IDLE_TIMEOUT_MS,
  DEFAULT_ROOM_ACCESS_MAX_AGE_MS,
  RoomError,
  type InitialCustomBotSpec,
  type CreateCustomRoomOptions,
  type CustomLaunchPlan,
  type AIWorkerTeamAssignment,
} from './roomModel.js';
export { GLASSWAKE_MAP_NAME, lastTollMap } from './scenarioRules.js';
export {
  validateLane,
  validateStartBranch,
  validateTierStartConfig,
  hasAllRequiredT4Units,
  assertT4UnitsEnabled,
  assertStartBranchAllowedForTier,
  resolveNextTierStartConfig,
  validateAiSlotInputs,
  sanitizeDisplayName,
} from './lobbyValidation.js';
export { BAR_COLOR_PALETTE } from './lobbyRoster.js';

const AFK_TIMEOUT_MS = 30 * 60_000;
const AFK_WARNING_MS = 5 * 60_000;
const MAX_CHAT_MESSAGES = 100;
const MAX_CHAT_LENGTH = 500;
const MAX_ROOM_TELEMETRY_LOGS = 30;

function cloneCustomLobby(config: CustomLobbyConfig): CustomLobbyConfig {
  return {
    ...config,
    allyTeams: config.allyTeams.map((at) => ({
      ...at,
      startBox: { ...at.startBox },
      ...(at.startPoly
        ? { startPoly: at.startPoly.map((pt) => ({ ...pt })) }
        : {}),
    })),
    modOptions: { ...config.modOptions },
    mapOptions: { ...config.mapOptions },
    ...(config.mutators
      ? { mutators: config.mutators.map((m) => ({ ...m })) }
      : {}),
    ...(config.enabledCustomUnits
      ? { enabledCustomUnits: [...config.enabledCustomUnits] }
      : {}),
    ...(config.tierStart ? { tierStart: { ...config.tierStart } } : {}),
  };
}

function cloneTelemetry(telemetry: MatchTelemetry): MatchTelemetry {
  return {
    connectedPlayerNums: [...telemetry.connectedPlayerNums],
    ...(telemetry.playerStates
      ? { playerStates: { ...telemetry.playerStates } }
      : {}),
    syncProgress: telemetry.syncProgress ? { ...telemetry.syncProgress } : null,
    recentLogs: telemetry.recentLogs.slice(-MAX_ROOM_TELEMETRY_LOGS),
  };
}

export function timingSafeEqualStrings(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a, 'utf8').digest();
  const hashB = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export interface RoomManagerOptions {
  canHost?: (roomId: string, memberId: string) => boolean;
  /** Omit for account-free rooms. Return -1 for an unbound or deleted account. */
  campaignCompleted?: (roomId: string, memberId: string, campaign: CampaignDefinition) => number;
  now?: () => number;
  hostDisconnectGraceMs?: number;
  lobbyIdleTimeoutMs?: number;
  roomAccessMaxAgeMs?: number;
  onRoomStateChanged?: (roomId: string, state: RoomState) => void;
  onAfkWarning?: (roomId: string, remainingMs: number | null) => void;
  onRoomExpired?: (roomId: string, reason: string) => void;
}

export interface AdminRoomSnapshot {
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
  createdAt: string;
  idleSince: string | null;
}

export interface CreateRoomOptions {
  parsedReplay: ParsedReplay;
  demoBuffer: Buffer;
  passcode?: string;
  title?: string;
  targetFrame?: number;
  hostName?: string;
  hostPort?: number;
  maxAIsPerWorker?: number;
}

function unrefTimer(timer: ReturnType<typeof setTimeout>): void {
  if (
    typeof timer === 'object' &&
    timer !== null &&
    'unref' in timer &&
    typeof timer.unref === 'function'
  ) {
    timer.unref();
  }
}

function matchStatusToPublicStatus(status: MatchStatus): PublicRoomStatus {
  switch (status) {
    case 'IDLE':
      return 'waiting';
    case 'WAITING_FOR_CLIENTS':
    case 'REPLAYING_DEMO':
    case 'SYNC_BARRIER':
      return 'starting';
    case 'LIVE':
      return 'in_game';
    case 'STOPPED':
      return 'stopped';
    case 'ERROR':
      return 'error';
  }
}

export class RoomManager {
  private readonly rooms = new Map<string, InternalRoom>();
  private readonly now: () => number;
  private readonly hostDisconnectGraceMs: number;
  private readonly lobbyIdleTimeoutMs: number;
  private readonly roomAccessMaxAgeMs: number;
  private readonly onRoomStateChanged?: (roomId: string, state: RoomState) => void;
  private readonly onAfkWarning?: RoomManagerOptions['onAfkWarning'];
  private readonly onRoomExpired?: (roomId: string, reason: string) => void;

  private readonly canHost: RoomManagerOptions['canHost'];
  private readonly campaignCompleted: RoomManagerOptions['campaignCompleted'];

  constructor(options: RoomManagerOptions = {}) {
    this.canHost = options.canHost;
    this.campaignCompleted = options.campaignCompleted;
    this.now = options.now ?? (() => Date.now());
    this.hostDisconnectGraceMs =
      options.hostDisconnectGraceMs ?? DEFAULT_HOST_DISCONNECT_GRACE_MS;
    this.lobbyIdleTimeoutMs =
      options.lobbyIdleTimeoutMs ?? DEFAULT_LOBBY_IDLE_TIMEOUT_MS;
    this.roomAccessMaxAgeMs =
      options.roomAccessMaxAgeMs ?? DEFAULT_ROOM_ACCESS_MAX_AGE_MS;
    this.onRoomStateChanged = options.onRoomStateChanged;
    this.onAfkWarning = options.onAfkWarning;
    this.onRoomExpired = options.onRoomExpired;
  }

  hasRoom(roomId: string): boolean {
    return this.rooms.has(roomId);
  }

  /**
   * @deprecated Use listRoomIds() or explicit roomId routing instead.
   */
  getActiveRoomId(): string | null {
    const first = this.rooms.keys().next();
    return first.done ? null : first.value;
  }

  listRoomIds(): string[] {
    return [...this.rooms.keys()];
  }

  listRooms(): PublicRoomSummary[] {
    const summaries: PublicRoomSummary[] = [];
    for (const room of this.rooms.values()) {
      const campaign = campaignForMode(room.customLobby?.gameMode);
      summaries.push({
        roomId: room.roomId,
        title: this.resolveRoomTitle(room),
        mode: room.mode,
        gameMode: this.resolveGameMode(room),
        ...(room.customLobby && isTdVersus(room.customLobby) ? { tdVariant: 'versus' as const } : {}),
        ...(campaign && room.customLobby
          ? { campaignMission: campaign.missions.indexOf(room.customLobby.modOptions[campaign.missionOption]) + 1 }
          : {}),
        mapName: this.resolveMapName(room),
        hostName: this.resolveHostName(room),
        humanPlayerCount: this.countHumanPlayers(room),
        hasPasscode: room.passcode.length > 0,
        matchStatus: room.matchStatus,
        status: matchStatusToPublicStatus(room.matchStatus),
        canSpectate:
          room.mode === 'custom' ? true : !isMatchStatusActive(room.matchStatus),
        createdAt: room.createdAt,
      });
    }
    return summaries;
  }

  getReplayMemoryBytes(): number {
    let total = 0;
    for (const room of this.rooms.values()) {
      if (room.demoBuffer) {
        total += room.demoBuffer.byteLength;
      }
    }
    return total;
  }

  getAdminRoomSnapshots(): AdminRoomSnapshot[] {
    const snapshots: AdminRoomSnapshot[] = [];
    for (const room of this.rooms.values()) {
      snapshots.push({
        roomId: room.roomId,
        title: this.resolveRoomTitle(room),
        mode: room.mode,
        gameMode: this.resolveGameMode(room),
        mapName: this.resolveMapName(room),
        hostName: this.resolveHostName(room),
        humanPlayerCount: this.countHumanPlayers(room),
        connectedCount: this.countConnectedMembers(room),
        hasPasscode: room.passcode.length > 0,
        matchStatus: room.matchStatus,
        assignedPort: room.activeHostPort,
        createdAt: room.createdAt,
        idleSince:
          room.idleSince !== null ? new Date(room.idleSince).toISOString() : null,
      });
    }
    return snapshots;
  }

  deleteRoom(roomId: string): void {
    const room = this.rooms.get(roomId);
    if (!room) {
      return;
    }
    this.clearHostGraceTimer(room);
    this.clearIdleTimer(room);
    clearTimeout(room.afkTimer);
    this.rooms.delete(roomId);
  }

  dispose(): void {
    for (const room of this.rooms.values()) {
      this.clearHostGraceTimer(room);
      this.clearIdleTimer(room);
      clearTimeout(room.afkTimer);
    }
  }

  getMemberRole(
    roomId: string,
    memberId: string,
  ): { isHost: boolean; isEditor: boolean } | null {
    const room = this.rooms.get(roomId);
    if (!room) {
      return null;
    }
    const member = room.members.get(memberId);
    if (!member) {
      return null;
    }
    return {
      isHost: member.isHost,
      isEditor: member.isEditor,
    };
  }

  grantEditAccess(
    roomId: string,
    actorMemberId: string,
    targetMemberId: string,
  ): RoomState {
    const room = this.requireRoom(roomId);
    const actor = this.requireMember(room, actorMemberId);
    this.requireHost(actor);
    const target = room.members.get(targetMemberId);
    if (!target) {
      throw new RoomError(
        'MEMBER_NOT_FOUND',
        'Target member not found in room',
        404,
      );
    }
    if (!target.isHost) {
      target.isEditor = true;
    }
    return this.toRoomState(room);
  }

  revokeEditAccess(
    roomId: string,
    actorMemberId: string,
    targetMemberId: string,
  ): RoomState {
    const room = this.requireRoom(roomId);
    const actor = this.requireMember(room, actorMemberId);
    this.requireHost(actor);
    const target = room.members.get(targetMemberId);
    if (!target) {
      throw new RoomError(
        'MEMBER_NOT_FOUND',
        'Target member not found in room',
        404,
      );
    }
    target.isEditor = false;
    return this.toRoomState(room);
  }

  leaveRoom(
    roomId: string,
    memberId: string,
  ): {
    state: RoomState;
    hostChanged: boolean;
    newHostMemberId: string | null;
  } {
    const room = this.requireRoom(roomId);
    const member = this.requireMember(room, memberId);
    const wasHost = member.isHost;

    room.members.delete(memberId);
    for (const [token, mId] of room.tokenToMemberId.entries()) {
      if (mId === memberId) {
        room.tokenToMemberId.delete(token);
      }
    }

    if (room.mode === 'custom') {
      for (let i = room.slots.length - 1; i >= 0; i -= 1) {
        const slot = room.slots[i];
        if (slot.claimedByMemberId === memberId) {
          room.slotPasswords.delete(slot.playerNum);
          room.slots.splice(i, 1);
        }
      }
      if (!isMatchStatusActive(room.matchStatus)) {
        compactCustomSlots(room);
        if (room.customLobby?.isFfa) {
          syncFfaAllyTeams(room);
        }
      }
    } else {
      for (let i = room.slots.length - 1; i >= 0; i -= 1) {
        const slot = room.slots[i];
        if (slot.claimedByMemberId === memberId) {
          room.slotPasswords.delete(slot.playerNum);
          if (slot.isDynamicSpectator) {
            room.slots.splice(i, 1);
          } else {
            slot.claimedByMemberId = null;
            slot.claimedByName = null;
            slot.mode =
              slot.originalStatus === 'spectator' ? 'spectator' : 'unclaimed';
          }
        }
      }
    }

    let hostChanged = false;
    let newHostMemberId: string | null = null;
    if (wasHost) {
      this.clearHostGraceTimer(room);
      const nextHost = this.pickNextHostCandidate(room);
      if (nextHost) {
        nextHost.isHost = true;
        nextHost.isEditor = false;
        room.awaitingHost = false;
        newHostMemberId = nextHost.memberId;
      } else {
        room.awaitingHost = true;
      }
      hostChanged = true;
    }

    this.syncIdleTimer(room);
    return {
      state: this.toRoomState(room),
      hostChanged,
      newHostMemberId,
    };
  }

  beginMatchAttempt(
    roomId: string,
    hostPort: number,
    attemptId: string,
  ): RoomState {
    const room = this.requireRoom(roomId);
    if (!Number.isInteger(hostPort) || hostPort <= 0) {
      throw new RoomError(
        'INVALID_MESSAGE',
        'hostPort must be a positive integer',
        400,
      );
    }
    if (typeof attemptId !== 'string' || attemptId.trim().length === 0) {
      throw new RoomError(
        'INVALID_MESSAGE',
        'attemptId must be a non-empty string',
        400,
      );
    }
    room.activeHostPort = hostPort;
    room.activeMatchAttemptId = attemptId;
    this.syncIdleTimer(room);
    return this.toRoomState(room);
  }

  /** Publish exactly the archives pinned for this launch, before announcing readiness. */
  setAttemptMutators(roomId: string, attemptId: string, specs: MutatorArchiveSpec[]): void {
    const room = this.requireRoom(roomId);
    if (!room.activeMatchAttemptId || room.activeMatchAttemptId !== attemptId) {
      throw new RoomError('MATCH_NOT_ACTIVE', 'The match attempt is no longer active', 409);
    }
    const custom = this.requireCustomRoom(room);
    if (specs.length) custom.mutators = specs.map(spec => ({ ...spec }));
    else delete custom.mutators;
  }

  clearMatchAttempt(roomId: string, attemptId: string): void {
    const room = this.rooms.get(roomId);
    if (!room) {
      return;
    }
    if (room.activeMatchAttemptId !== attemptId) {
      return;
    }
    room.activeHostPort = null;
    room.activeMatchAttemptId = null;
    this.syncIdleTimer(room);
  }

  createRoom(options: CreateRoomOptions): {
    roomId: string;
    hostToken: string;
    memberId: string;
    state: RoomState;
  } {
    const passcode = normalizeRoomPasscode(options.passcode);

    const totalFrames = options.parsedReplay.summary.totalFrames;
    if (totalFrames < 2) {
      throw new InvalidReplayError(
        'INVALID_FRAME_RANGE',
        `Replay has ${totalFrames} frames; at least 2 frames are required`,
      );
    }

    const requestedFrame =
      options.targetFrame !== undefined
        ? options.targetFrame
        : Math.max(1, Math.floor(totalFrames / 2));

    const snapshot = analyzeAtFrame(options.parsedReplay, requestedFrame);
    const hostPort = options.hostPort ?? DEFAULT_HOST_PORT;
    const maxAIsPerWorker = Math.max(
      1,
      Math.floor(options.maxAIsPerWorker ?? DEFAULT_MAX_AIS_PER_WORKER),
    );

    const hostDisplayName = sanitizeDisplayName(options.hostName ?? 'Host');
    const explicitTitle =
      typeof options.title === 'string' && options.title.trim().length > 0
        ? options.title.trim().slice(0, 100)
        : '';
    const title =
      explicitTitle ||
      (options.parsedReplay.summary.mapName?.trim()
        ? `Replay: ${options.parsedReplay.summary.mapName.trim()}`
        : `${hostDisplayName}'s Replay Resume`);

    const roomId = crypto.randomBytes(6).toString('hex');
    const hostMemberId = crypto.randomBytes(8).toString('hex');
    const hostToken = crypto.randomBytes(24).toString('hex');
    const nowMs = this.now();

    const members = new Map<string, InternalMember>();
    members.set(hostMemberId, {
      memberId: hostMemberId,
      displayName: hostDisplayName,
      isHost: true,
      isEditor: false,
      ready: false,
      connected: false,
      connectedSince: null,
      expiresAt: nowMs + this.roomAccessMaxAgeMs,
      claimedPlayerNum: null,
    });

    const tokenToMemberId = new Map<string, string>();
    tokenToMemberId.set(hostToken, hostMemberId);

    const slots: SlotAssignment[] = snapshot.players.map((p) => ({
      playerNum: p.playerNum,
      originalName: p.name,
      teamId: p.teamId,
      allyTeamId: p.allyTeamId,
      originalStatus: p.status,
      lastCommandFrame: p.lastCommandFrame,
      mode: p.status === 'spectator' ? 'spectator' : 'unclaimed',
      claimedByMemberId: null,
      claimedByName: null,
    }));

    const room: InternalRoom = {
      roomId,
      title,
      hasCustomTitle: explicitTitle.length > 0,
      mode: 'resume',
      createdAt: new Date(nowMs).toISOString(),
      passcode,
      parsedReplay: options.parsedReplay,
      demoBuffer: options.demoBuffer,
      targetFrame: snapshot.targetFrame,
      hostPort,
      activeHostPort: null,
      activeMatchAttemptId: null,
      maxAIsPerWorker,
      slots,
      members,
      tokenToMemberId,
      slotPasswords: new Map(),
      chatMessages: [],
      matchStatus: 'IDLE',
      matchTelemetry: createEmptyTelemetry(),
      awaitingHost: false,
      hostGraceTimer: null,
      idleTimer: null,
      idleSince: null,
    };

    this.rooms.set(roomId, room);
    this.syncIdleTimer(room);

    return {
      roomId,
      hostToken,
      memberId: hostMemberId,
      state: this.toRoomState(room),
    };
  }

  createCustomRoom(options: CreateCustomRoomOptions): {
    roomId: string;
    hostToken: string;
    memberId: string;
    state: RoomState;
  } {
    const { room, hostToken, hostMemberId } = createCustomRoom(options, this.now(), this.roomAccessMaxAgeMs);
    const { roomId } = room;
    this.rooms.set(roomId, room);
    this.syncIdleTimer(room);

    return {
      roomId,
      hostToken,
      memberId: hostMemberId,
      state: this.toRoomState(room),
    };
  }

  replaceReplay(
    roomId: string,
    options: {
      parsedReplay: ParsedReplay;
      demoBuffer: Buffer;
      targetFrame?: number;
      actorMemberId?: string;
    },
  ): RoomState {
    const room = this.requireRoom(roomId);
    this.requireResumeRoom(room);
    if (options.actorMemberId !== undefined) {
      const actor = this.requireMember(room, options.actorMemberId);
      requireHostOrEditor(actor);
    }
    this.requireMutableLobby(room);

    const totalFrames = options.parsedReplay.summary.totalFrames;
    const requestedFrame =
      options.targetFrame !== undefined
        ? options.targetFrame
        : Math.max(1, Math.floor(totalFrames / 2));

    const snapshot = analyzeAtFrame(options.parsedReplay, requestedFrame);

    for (const member of room.members.values()) {
      member.claimedPlayerNum = null;
      member.ready = false;
    }

    room.slotPasswords.clear();
    room.mode = 'resume';
    room.parsedReplay = options.parsedReplay;
    room.demoBuffer = options.demoBuffer;
    if (!room.hasCustomTitle && options.parsedReplay.summary.mapName?.trim()) {
      room.title = `Replay: ${options.parsedReplay.summary.mapName.trim()}`;
    }
    room.targetFrame = snapshot.targetFrame;
    room.matchStatus = 'IDLE';
    room.matchStatusDetail = undefined;
    room.matchError = undefined;
    room.replayProgressFrame = undefined;
    room.matchTelemetry = createEmptyTelemetry();
    room.slots = snapshot.players.map((p) => ({
      playerNum: p.playerNum,
      originalName: p.name,
      teamId: p.teamId,
      allyTeamId: p.allyTeamId,
      originalStatus: p.status,
      lastCommandFrame: p.lastCommandFrame,
      mode: p.status === 'spectator' ? 'spectator' : 'unclaimed',
      claimedByMemberId: null,
      claimedByName: null,
    }));

    this.recordLobbyActivity(roomId);
    return this.toRoomState(room);
  }

  joinRoom(
    roomId: string,
    passcode: unknown,
    displayName: unknown,
    options?: {
      asSpectator?: boolean;
      /** Trusted account progress, before this new member is bound to the account. */
      campaignCompleted?: number;
    },
  ): {
    memberId: string;
    joinToken: string;
    state: RoomState;
    joinedAsSpectator: boolean;
    liveSpectatorAuth?: {
      playerNum: number;
      name: string;
      password: string;
    };
  } {
    const room = this.requireRoom(roomId);
    if (room.passcode.length > 0) {
      if (
        typeof passcode !== 'string' ||
        passcode.length === 0 ||
        !timingSafeEqualStrings(room.passcode, passcode)
      ) {
        throw new RoomError('INVALID_PASSCODE', 'Invalid room passcode', 401);
      }
    } else if (
      passcode !== undefined &&
      passcode !== null &&
      typeof passcode !== 'string'
    ) {
      throw new RoomError('INVALID_PASSCODE', 'Invalid room passcode', 401);
    }

    const cleanName = sanitizeDisplayName(displayName);
    const memberId = crypto.randomBytes(8).toString('hex');
    const joinToken = crypto.randomBytes(24).toString('hex');
    const requestedSpectator = options?.asSpectator === true;
    const expiresAt = this.now() + this.roomAccessMaxAgeMs;

    if (room.mode === 'custom') {
      const custom = this.requireCustomRoom(room);
      const uniqueName = ensureUniqueSanitizedName(room, cleanName);
      const matchActive = isMatchStatusActive(room.matchStatus);

      // Find AllyTeam with the fewest non-spectator slots
      const counts = new Map<number, number>();
      for (const at of custom.allyTeams) {
        counts.set(at.allyTeamId, 0);
      }
      for (const slot of room.slots) {
        if (slot.mode !== 'spectator' && slot.allyTeamId !== null) {
          counts.set(slot.allyTeamId, (counts.get(slot.allyTeamId) ?? 0) + 1);
        }
      }
      let bestAllyTeamId = custom.allyTeams[0].allyTeamId;
      let bestCount = counts.get(bestAllyTeamId) ?? 0;
      for (const at of custom.allyTeams) {
        const c = counts.get(at.allyTeamId) ?? 0;
        if (c < bestCount) {
          bestCount = c;
          bestAllyTeamId = at.allyTeamId;
        }
      }

      const allMobaTeamsFull =
        custom.gameMode === 'moba' && bestCount >= MOBA_MAX_PLAYERS_PER_SIDE;
      const allVersusLanesFull = isTdVersus(custom) && bestCount >= TD_VERSUS_MAX_PLAYERS;
      const allGlasswakeSeatsFull = custom.gameMode === 'glasswake' && bestCount >= GLASSWAKE_MAX_PLAYERS;
      const allCampaignSeatsFull = custom.gameMode === 'lasttoll' && bestCount >= LAST_TOLL_MAX_PLAYERS;
      const campaign = campaignForMode(custom.gameMode);
      const chapterLocked = campaign && this.campaignCompleted &&
        !campaignAllows(campaign, options?.campaignCompleted ?? -1, custom.modOptions[campaign.missionOption]);
      const allRtdSeatsFull = custom.gameMode === 'rtd' && bestCount >= RTD_MAX_PLAYERS;
      const seatAsSpectator =
        requestedSpectator || matchActive || allMobaTeamsFull || allVersusLanesFull ||
        allGlasswakeSeatsFull || allRtdSeatsFull || allCampaignSeatsFull || chapterLocked;

      if (seatAsSpectator) {
        const nextPlayerNum = matchActive
          ? Math.max((room.nextLiveSpectatorNum ?? 0) - 1, ...room.slots.map((s) => s.playerNum)) + 1
          : room.slots.length;
        if (nextPlayerNum > MAX_VALID_PLAYER_NUM) {
          throw new RoomError(
            'TOO_MANY_SPECTATORS',
            `Allocated spectator playerNum ${nextPlayerNum} exceeds engine max ${MAX_VALID_PLAYER_NUM}`,
            400,
          );
        }

        const specPassword = crypto.randomBytes(16).toString('hex');
        const specSlot: SlotAssignment = {
          playerNum: nextPlayerNum,
          originalName: uniqueName,
          teamId: 0,
          allyTeamId: null,
          originalStatus: 'spectator',
          lastCommandFrame: null,
          mode: 'spectator',
          claimedByMemberId: memberId,
          claimedByName: uniqueName,
          ...(matchActive ? { isDynamicSpectator: true } : {}),
        };

        room.slots.push(specSlot);
        room.slotPasswords.set(nextPlayerNum, specPassword);
        room.members.set(memberId, {
          memberId,
          displayName: uniqueName,
          isHost: false,
          isEditor: false,
          ready: false,
          connected: false,
          connectedSince: null,
          expiresAt,
          claimedPlayerNum: nextPlayerNum,
        });
        room.tokenToMemberId.set(joinToken, memberId);

        if (matchActive && preservesPlayerNumbers(custom)) room.nextLiveSpectatorNum = nextPlayerNum + 1;

        if (!matchActive) {
          compactCustomSlots(room);
          if (custom.isFfa) {
            syncFfaAllyTeams(room);
          }
        }

        return {
          memberId,
          joinToken,
          state: this.toRoomState(room),
          joinedAsSpectator: true,
          ...(matchActive
            ? {
                liveSpectatorAuth: {
                  playerNum: nextPlayerNum,
                  name: sanitizeScriptPlayerName(uniqueName),
                  password: specPassword,
                },
              }
            : {}),
        };
      }

      const tempPlayerNum = room.slots.length;
      const newSlot: SlotAssignment = {
        playerNum: tempPlayerNum,
        originalName: uniqueName,
        teamId: tempPlayerNum,
        allyTeamId: custom.gameMode === 'scav' ? 0 : bestAllyTeamId,
        originalStatus: 'active',
        lastCommandFrame: null,
        mode: 'human',
        claimedByMemberId: memberId,
        claimedByName: uniqueName,
        faction: custom.gameMode === 'lasttoll' ? ORDER_SIDE : 'Armada',
        rgbColor: pickUnusedPaletteColor(room.slots),
        handicap: 0,
      };

      room.slots.push(newSlot);
      room.slotPasswords.set(
        tempPlayerNum,
        crypto.randomBytes(16).toString('hex'),
      );
      room.members.set(memberId, {
        memberId,
        displayName: uniqueName,
        isHost: false,
        isEditor: false,
        ready: false,
        connected: false,
        connectedSince: null,
        expiresAt,
        claimedPlayerNum: tempPlayerNum,
      });
      room.tokenToMemberId.set(joinToken, memberId);
      compactCustomSlots(room);
      if (custom.isFfa) {
        syncFfaAllyTeams(room);
      }

      return {
        memberId,
        joinToken,
        state: this.toRoomState(room),
        joinedAsSpectator: false,
      };
    }

    room.members.set(memberId, {
      memberId,
      displayName: ensureUniqueSanitizedName(room, cleanName),
      isHost: false,
      isEditor: false,
      ready: false,
      connected: false,
      connectedSince: null,
      expiresAt,
      claimedPlayerNum: null,
    });
    room.tokenToMemberId.set(joinToken, memberId);

    if (requestedSpectator && !isMatchStatusActive(room.matchStatus)) {
      const nextState = this.claimSpectator(roomId, memberId);
      return {
        memberId,
        joinToken,
        state: nextState,
        joinedAsSpectator: true,
      };
    }

    return {
      memberId,
      joinToken,
      state: this.toRoomState(room),
      joinedAsSpectator: false,
    };
  }

  authenticateMember(
    roomId: string,
    token: string,
  ): {
    memberId: string;
    isHost: boolean;
    isEditor: boolean;
    displayName: string;
    expiresAt: number;
  } | null {
    const room = this.rooms.get(roomId);
    if (!room || !token) {
      return null;
    }
    const memberId = room.tokenToMemberId.get(token);
    if (!memberId) {
      return null;
    }
    const member = room.members.get(memberId);
    if (!member) {
      return null;
    }
    if (this.now() >= member.expiresAt) {
      return null;
    }
    return {
      memberId: member.memberId,
      isHost: member.isHost,
      isEditor: member.isEditor,
      displayName: member.displayName,
      expiresAt: member.expiresAt,
    };
  }

  getRoomState(roomId: string): RoomState {
    return this.toRoomState(this.requireRoom(roomId));
  }

  setMemberConnected(
    roomId: string,
    memberId: string,
    connected: boolean,
  ): RoomState | null {
    const room = this.rooms.get(roomId);
    if (!room) {
      return null;
    }
    const member = room.members.get(memberId);
    if (!member) {
      return null;
    }
    const wasConnected = member.connected;
    member.connected = connected;

    if (connected) {
      if (!wasConnected) {
        member.connectedSince = this.now();
      }
      if (member.isHost) {
        this.clearHostGraceTimer(room);
      } else if (room.awaitingHost && this.now() < member.expiresAt &&
          this.canHost?.(roomId, memberId) !== false) {
        member.isHost = true;
        member.isEditor = false;
        room.awaitingHost = false;
        this.clearHostGraceTimer(room);
      }
    } else {
      member.connectedSince = null;
      if (member.isHost) {
        this.startHostGraceTimer(room, member.memberId);
      }
    }

    this.syncIdleTimer(room, connected);
    return this.toRoomState(room);
  }

  setTimestamp(
    roomId: string,
    memberId: string,
    targetFrame: number,
  ): RoomState {
    const room = this.requireRoom(roomId);
    const parsedReplay = this.requireResumeRoom(room);
    const member = this.requireMember(room, memberId);
    requireHostOrEditor(member);
    this.requireMutableLobby(room);

    const snapshot = analyzeAtFrame(parsedReplay, targetFrame);
    const oldByPlayerNum = new Map<number, SlotAssignment>();
    const preservedDynamicSpectators: SlotAssignment[] = [];
    for (const s of room.slots) {
      oldByPlayerNum.set(s.playerNum, s);
      if (s.isDynamicSpectator && s.claimedByMemberId !== null) {
        preservedDynamicSpectators.push(s);
      }
    }

    const newPlayerNums = new Set(snapshot.players.map((p) => p.playerNum));
    for (const dynSpec of preservedDynamicSpectators) {
      newPlayerNums.add(dynSpec.playerNum);
    }
    // Clear claims for any dynamic replay players that don't exist at the new frame
    for (const m of room.members.values()) {
      if (m.claimedPlayerNum !== null && !newPlayerNums.has(m.claimedPlayerNum)) {
        m.claimedPlayerNum = null;
        m.ready = false;
      }
    }
    for (const playerNum of [...room.slotPasswords.keys()]) {
      if (!newPlayerNums.has(playerNum)) {
        room.slotPasswords.delete(playerNum);
      }
    }

    room.targetFrame = snapshot.targetFrame;
    const mappedSlots: SlotAssignment[] = snapshot.players.map((p): SlotAssignment => {
      const old = oldByPlayerNum.get(p.playerNum);
      let nextSlot: SlotAssignment;

      if (p.status === 'resigned') {
        nextSlot = {
          playerNum: p.playerNum,
          originalName: p.name,
          teamId: p.teamId,
          allyTeamId: p.allyTeamId,
          originalStatus: p.status,
          lastCommandFrame: p.lastCommandFrame,
          mode: 'unclaimed',
          claimedByMemberId: null,
          claimedByName: null,
        };
      } else if (p.status === 'spectator') {
        if (old && old.originalStatus === 'spectator' && old.claimedByMemberId) {
          nextSlot = {
            playerNum: p.playerNum,
            originalName: p.name,
            teamId: p.teamId,
            allyTeamId: p.allyTeamId,
            originalStatus: p.status,
            lastCommandFrame: p.lastCommandFrame,
            mode: 'spectator',
            claimedByMemberId: old.claimedByMemberId,
            claimedByName: old.claimedByName,
          };
        } else {
          nextSlot = {
            playerNum: p.playerNum,
            originalName: p.name,
            teamId: p.teamId,
            allyTeamId: p.allyTeamId,
            originalStatus: p.status,
            lastCommandFrame: p.lastCommandFrame,
            mode: 'spectator',
            claimedByMemberId: null,
            claimedByName: null,
          };
        }
      } else if (old && old.originalStatus !== 'spectator' && old.mode === 'human' && old.claimedByMemberId) {
        nextSlot = {
          playerNum: p.playerNum,
          originalName: p.name,
          teamId: p.teamId,
          allyTeamId: p.allyTeamId,
          originalStatus: p.status,
          lastCommandFrame: p.lastCommandFrame,
          mode: 'human',
          claimedByMemberId: old.claimedByMemberId,
          claimedByName: old.claimedByName,
        };
      } else if (old && old.originalStatus !== 'spectator' && old.mode === 'ai') {
        nextSlot = {
          playerNum: p.playerNum,
          originalName: p.name,
          teamId: p.teamId,
          allyTeamId: p.allyTeamId,
          originalStatus: p.status,
          lastCommandFrame: p.lastCommandFrame,
          mode: 'ai',
          claimedByMemberId: null,
          claimedByName: null,
          ...(old.aiShortName ? { aiShortName: old.aiShortName } : {}),
          ...(old.aiVersion ? { aiVersion: old.aiVersion } : {}),
          ...(old.aiOptions ? { aiOptions: old.aiOptions } : {}),
        };
      } else {
        nextSlot = {
          playerNum: p.playerNum,
          originalName: p.name,
          teamId: p.teamId,
          allyTeamId: p.allyTeamId,
          originalStatus: p.status,
          lastCommandFrame: p.lastCommandFrame,
          mode: 'unclaimed',
          claimedByMemberId: null,
          claimedByName: null,
        };
      }

      if (old?.claimedByMemberId && nextSlot.claimedByMemberId !== old.claimedByMemberId) {
        const claimant = room.members.get(old.claimedByMemberId);
        if (claimant && claimant.claimedPlayerNum === p.playerNum) {
          claimant.claimedPlayerNum = null;
          claimant.ready = false;
        }
        room.slotPasswords.delete(p.playerNum);
      }

      return nextSlot;
    });

    room.slots = [...mappedSlots, ...preservedDynamicSpectators];

    return this.toRoomState(room);
  }

  claimSlot(roomId: string, memberId: string, playerNum: number): RoomState {
    const room = this.requireRoom(roomId);
    this.requireResumeRoom(room);
    const member = this.requireMember(room, memberId);
    this.requireMutableLobby(room);

    const slot = room.slots.find((s) => s.playerNum === playerNum);
    if (!slot) {
      throw new RoomError('SLOT_NOT_FOUND', `Slot ${playerNum} does not exist`, 404);
    }

    if (slot.originalStatus === 'resigned') {
      throw new RoomError(
        'SLOT_RESIGNED',
        `Slot ${playerNum} (${slot.originalName}) has already resigned at frame ${room.targetFrame}`,
        409,
      );
    }

    if (slot.claimedByMemberId !== null && slot.claimedByMemberId !== memberId) {
      throw new RoomError(
        'SLOT_ALREADY_CLAIMED',
        `Slot ${playerNum} is already claimed by ${slot.claimedByName ?? 'another player'}`,
        409,
      );
    }

    if (slot.claimedByMemberId === memberId) {
      return this.toRoomState(room);
    }

    // Release any previous slot claimed by this member atomically after checking target availability
    if (member.claimedPlayerNum !== null) {
      const prevIdx = room.slots.findIndex(
        (s) => s.playerNum === member.claimedPlayerNum,
      );
      if (prevIdx !== -1) {
        const prevSlot = room.slots[prevIdx];
        room.slotPasswords.delete(prevSlot.playerNum);
        if (prevSlot.isDynamicSpectator) {
          room.slots.splice(prevIdx, 1);
        } else {
          prevSlot.claimedByMemberId = null;
          prevSlot.claimedByName = null;
          prevSlot.mode =
            prevSlot.originalStatus === 'spectator' ? 'spectator' : 'unclaimed';
        }
      }
      member.claimedPlayerNum = null;
      member.ready = false;
    }

    slot.claimedByMemberId = member.memberId;
    slot.claimedByName = member.displayName;
    slot.mode = slot.originalStatus === 'spectator' ? 'spectator' : 'human';
    delete slot.aiShortName;
    delete slot.aiVersion;
    delete slot.aiOptions;

    member.claimedPlayerNum = slot.playerNum;
    if (!room.slotPasswords.has(slot.playerNum)) {
      room.slotPasswords.set(
        slot.playerNum,
        crypto.randomBytes(16).toString('hex'),
      );
    }

    return this.toRoomState(room);
  }

  claimSpectator(roomId: string, memberId: string): RoomState {
    const room = this.requireRoom(roomId);
    const member = this.requireMember(room, memberId);
    this.requireMutableLobby(room);

    if (room.mode === 'custom') {
      if (member.claimedPlayerNum !== null) {
        const currentSlot = room.slots.find(
          (s) => s.playerNum === member.claimedPlayerNum,
        );
        if (currentSlot) {
          if (currentSlot.mode === 'spectator') {
            return this.toRoomState(room);
          }
          currentSlot.mode = 'spectator';
          currentSlot.allyTeamId = null;
          currentSlot.originalStatus = 'spectator';
          if (!room.slotPasswords.has(currentSlot.playerNum)) {
            room.slotPasswords.set(
              currentSlot.playerNum,
              crypto.randomBytes(16).toString('hex'),
            );
          }
          compactCustomSlots(room);
          if (room.customLobby?.isFfa) {
            syncFfaAllyTeams(room);
          }
          return this.toRoomState(room);
        }
      }

      const tempPlayerNum = room.slots.length;
      room.slots.push({
        playerNum: tempPlayerNum,
        originalName: member.displayName,
        teamId: 0,
        allyTeamId: null,
        originalStatus: 'spectator',
        lastCommandFrame: null,
        mode: 'spectator',
        claimedByMemberId: member.memberId,
        claimedByName: member.displayName,
      });
      member.claimedPlayerNum = tempPlayerNum;
      room.slotPasswords.set(
        tempPlayerNum,
        crypto.randomBytes(16).toString('hex'),
      );
      compactCustomSlots(room);
      if (room.customLobby?.isFfa) {
        syncFfaAllyTeams(room);
      }
      return this.toRoomState(room);
    }

    const parsedReplay = this.requireResumeRoom(room);

    // Already holding a spectator slot -> idempotent no-op
    if (member.claimedPlayerNum !== null) {
      const currentSlot = room.slots.find(
        (s) => s.playerNum === member.claimedPlayerNum,
      );
      if (currentSlot && currentSlot.mode === 'spectator') {
        return this.toRoomState(room);
      }
    }

    // Prefer an unclaimed original replay spectator slot when one exists
    const freeOrigSpec = room.slots.find(
      (s) => s.originalStatus === 'spectator' && s.claimedByMemberId === null,
    );
    if (freeOrigSpec) {
      return this.claimSlot(roomId, memberId, freeOrigSpec.playerNum);
    }

    // Otherwise allocate a brand-new dynamic spectator slot strictly above maxPlayerNumSeen
    const nextSpecPlayerNum =
      Math.max(
        parsedReplay.summary.maxPlayerNumSeen,
        ...room.slots.map((s) => s.playerNum),
      ) + 1;
    if (nextSpecPlayerNum > MAX_VALID_PLAYER_NUM) {
      throw new RoomError(
        'TOO_MANY_SPECTATORS',
        `Allocated spectator playerNum ${nextSpecPlayerNum} exceeds engine max ${MAX_VALID_PLAYER_NUM}`,
        400,
      );
    }

    // Release any previously claimed player slot cleanly
    if (member.claimedPlayerNum !== null) {
      const prevIdx = room.slots.findIndex(
        (s) => s.playerNum === member.claimedPlayerNum,
      );
      if (prevIdx !== -1) {
        const prevSlot = room.slots[prevIdx];
        room.slotPasswords.delete(prevSlot.playerNum);
        if (prevSlot.isDynamicSpectator) {
          room.slots.splice(prevIdx, 1);
        } else {
          prevSlot.claimedByMemberId = null;
          prevSlot.claimedByName = null;
          prevSlot.mode =
            prevSlot.originalStatus === 'spectator' ? 'spectator' : 'unclaimed';
        }
      }
      member.claimedPlayerNum = null;
      member.ready = false;
    }

    const dynSlot: SlotAssignment = {
      playerNum: nextSpecPlayerNum,
      originalName: 'Extra Spectator',
      teamId: 0,
      allyTeamId: null,
      originalStatus: 'spectator',
      lastCommandFrame: null,
      mode: 'spectator',
      claimedByMemberId: member.memberId,
      claimedByName: member.displayName,
      isDynamicSpectator: true,
    };
    room.slots.push(dynSlot);
    member.claimedPlayerNum = nextSpecPlayerNum;
    room.slotPasswords.set(
      nextSpecPlayerNum,
      crypto.randomBytes(16).toString('hex'),
    );

    return this.toRoomState(room);
  }

  unclaimSlot(
    roomId: string,
    memberId: string,
    playerNum?: number,
  ): RoomState {
    const room = this.requireRoom(roomId);
    this.requireResumeRoom(room);
    const member = this.requireMember(room, memberId);
    this.requireMutableLobby(room);

    const targetPlayerNum = playerNum ?? member.claimedPlayerNum;
    if (targetPlayerNum === null || targetPlayerNum === undefined) {
      return this.toRoomState(room);
    }

    const slot = room.slots.find((s) => s.playerNum === targetPlayerNum);
    if (!slot) {
      throw new RoomError(
        'SLOT_NOT_FOUND',
        `Slot ${targetPlayerNum} does not exist`,
        404,
      );
    }

    if (slot.claimedByMemberId === null) {
      return this.toRoomState(room);
    }

    if (slot.claimedByMemberId !== memberId) {
      requireHostOrEditor(member);
    }

    const claimant = room.members.get(slot.claimedByMemberId);
    if (claimant && claimant.claimedPlayerNum === slot.playerNum) {
      claimant.claimedPlayerNum = null;
      claimant.ready = false;
    }

    room.slotPasswords.delete(slot.playerNum);
    if (slot.isDynamicSpectator) {
      const idx = room.slots.indexOf(slot);
      if (idx !== -1) {
        room.slots.splice(idx, 1);
      }
    } else {
      slot.claimedByMemberId = null;
      slot.claimedByName = null;
      slot.mode = slot.originalStatus === 'spectator' ? 'spectator' : 'unclaimed';
    }

    return this.toRoomState(room);
  }

  setSlotMode(
    roomId: string,
    memberId: string,
    playerNum: number,
    mode: 'ai' | 'unclaimed',
    aiShortName?: string,
    aiVersion?: string,
    aiOptions?: Record<string, string>,
  ): RoomState {
    const validatedAi = validateAiSlotInputs(aiShortName, aiVersion, aiOptions);
    const room = this.requireRoom(roomId);
    this.requireResumeRoom(room);
    const member = this.requireMember(room, memberId);
    requireHostOrEditor(member);
    this.requireMutableLobby(room);

    if (mode === 'ai' && Object.keys(validatedAi.aiOptions ?? {}).length) {
      throw new RoomError('INVALID_MESSAGE', 'Replay takeover uses the default AI options');
    }

    const slot = room.slots.find((s) => s.playerNum === playerNum);
    if (!slot) {
      throw new RoomError('SLOT_NOT_FOUND', `Slot ${playerNum} does not exist`, 404);
    }

    if (slot.originalStatus === 'spectator') {
      throw new RoomError(
        'INVALID_SLOT_MODE',
        'Cannot change mode of a spectator slot',
        400,
      );
    }
    if (slot.originalStatus === 'resigned') {
      throw new RoomError(
        'SLOT_RESIGNED',
        'Cannot assign AI or change mode of a resigned slot',
        409,
      );
    }

    if (slot.claimedByMemberId !== null) {
      const claimant = room.members.get(slot.claimedByMemberId);
      if (claimant && claimant.claimedPlayerNum === slot.playerNum) {
        claimant.claimedPlayerNum = null;
        claimant.ready = false;
      }
      room.slotPasswords.delete(slot.playerNum);
      slot.claimedByMemberId = null;
      slot.claimedByName = null;
    }

    if (mode === 'ai') {
      slot.mode = 'ai';
      slot.aiShortName =
        validatedAi.aiShortName && validatedAi.aiShortName.trim().length > 0
          ? validatedAi.aiShortName.trim()
          : 'BARb';
      if (validatedAi.aiVersion && validatedAi.aiVersion.trim().length > 0) {
        slot.aiVersion = validatedAi.aiVersion.trim();
      } else {
        delete slot.aiVersion;
      }
      delete slot.aiOptions;
    } else {
      slot.mode = 'unclaimed';
      delete slot.aiShortName;
      delete slot.aiVersion;
      delete slot.aiOptions;
    }

    return this.toRoomState(room);
  }

  setAllUnclaimedMode(
    roomId: string,
    hostMemberId: string,
    mode: 'ai' | 'unclaimed',
    aiShortName?: string,
    aiVersion?: string,
  ): RoomState {
    const validatedAi = validateAiSlotInputs(aiShortName, aiVersion, undefined);
    const room = this.requireRoom(roomId);
    this.requireResumeRoom(room);
    const member = this.requireMember(room, hostMemberId);
    requireHostOrEditor(member);
    this.requireMutableLobby(room);

    if (mode === 'ai') {
      const humanTeamIds = new Set<number>();
      for (const slot of room.slots) {
        if (slot.mode === 'human' && slot.claimedByMemberId !== null) {
          humanTeamIds.add(slot.teamId);
        }
      }

      const resolvedShortName =
        validatedAi.aiShortName && validatedAi.aiShortName.trim().length > 0
          ? validatedAi.aiShortName.trim()
          : 'BARb';
      const resolvedVersion =
        validatedAi.aiVersion && validatedAi.aiVersion.trim().length > 0
          ? validatedAi.aiVersion.trim()
          : undefined;

      for (const slot of room.slots) {
        if (
          slot.originalStatus === 'resigned' ||
          slot.originalStatus === 'spectator' ||
          slot.mode !== 'unclaimed' ||
          slot.claimedByMemberId !== null ||
          humanTeamIds.has(slot.teamId)
        ) {
          continue;
        }
        slot.mode = 'ai';
        slot.aiShortName = resolvedShortName;
        if (resolvedVersion) {
          slot.aiVersion = resolvedVersion;
        } else {
          delete slot.aiVersion;
        }
        delete slot.aiOptions;
      }
    } else {
      for (const slot of room.slots) {
        if (slot.mode === 'ai') {
          slot.mode = 'unclaimed';
          delete slot.aiShortName;
          delete slot.aiVersion;
          delete slot.aiOptions;
        }
      }
    }

    return this.toRoomState(room);
  }

  setReady(roomId: string, memberId: string, ready: boolean): RoomState {
    const room = this.requireRoom(roomId);
    const member = this.requireMember(room, memberId);
    member.ready = ready;
    return this.toRoomState(room);
  }

  getLaunchPayload(
    roomId: string,
    token: string,
    hostIp: string,
  ): LaunchPayload {
    const room = this.requireRoom(roomId);
    const auth = this.authenticateMember(roomId, token);
    if (!auth) {
      throw new RoomError('UNAUTHORIZED', 'Invalid join token', 401);
    }

    if (!isMatchStatusActive(room.matchStatus) || room.activeHostPort == null) {
      throw new RoomError(
        'MATCH_NOT_ACTIVE',
        'Match is not currently active; wait for the host to start the match',
        409,
      );
    }

    const member = this.requireMember(room, auth.memberId);
    if (member.claimedPlayerNum === null) {
      throw new RoomError(
        'NO_SLOT_CLAIMED',
        'Claim a player or spectator slot before launching',
        409,
      );
    }

    const myPasswd = room.slotPasswords.get(member.claimedPlayerNum);
    if (!myPasswd) {
      throw new RoomError(
        'NO_SLOT_CLAIMED',
        'Claimed slot has no assigned password',
        409,
      );
    }

    if (room.mode === 'custom') {
      const custom = this.requireCustomRoom(room);
      const slot = room.slots.find(
        (s) => s.playerNum === member.claimedPlayerNum,
      );
      return {
        engineVersion: custom.engineVersion,
        gameType: custom.gameType,
        mapName: custom.mapName,
        hostIp,
        hostPort: room.activeHostPort,
        myPlayerName: sanitizeScriptPlayerName(
          slot?.claimedByName ?? member.displayName,
        ),
        myPasswd,
        ...(custom.mutators ? { mutators: custom.mutators.map((m) => ({ ...m })) } : {}),
      };
    }

    const parsedReplay = this.requireResumeRoom(room);
    return {
      engineVersion: parsedReplay.summary.engineVersion,
      gameType: parsedReplay.summary.gameType,
      mapName: parsedReplay.summary.mapName,
      hostIp,
      hostPort: room.activeHostPort,
      myPlayerName: member.displayName,
      myPasswd,
    };
  }

  // Only the editable subgraph is copied. Keep the original room identity for
  // timer callbacks, and leave replay buffers, token maps and reports untouched.
  private editLobby(
    roomId: string,
    memberId: string,
    edit: (draft: CustomRoom, member: InternalMember) => void,
    requireEditor = true,
  ): RoomState {
    const room = this.requireRoom(roomId);
    const customLobby = this.requireCustomRoom(room);
    const member = this.requireMember(room, memberId);
    if (requireEditor) requireHostOrEditor(member);
    this.requireMutableLobby(room);
    const draft: CustomRoom = {
      ...room,
      customLobby: cloneCustomLobby(customLobby),
      slots: structuredClone(room.slots),
      members: structuredClone(room.members),
      slotPasswords: new Map(room.slotPasswords),
    };
    edit(draft, this.requireMember(draft, memberId));
    const state = this.toRoomState(draft);
    room.title = draft.title;
    room.hasCustomTitle = draft.hasCustomTitle;
    room.customLobby = draft.customLobby;
    room.slots = draft.slots;
    room.members = draft.members;
    room.slotPasswords = draft.slotPasswords;
    return state;
  }

  updateCustomConfig(roomId: string, memberId: string, patch: CustomConfigPatch): RoomState {
    return this.editLobby(roomId, memberId, draft => updateCustomConfig(draft, patch));
  }

  setModOptions(
    roomId: string,
    memberId: string,
    updates: Record<string, string | null>,
    replaceAll?: boolean,
    presetName?: string | null,
    config?: CustomConfigPatch,
  ): RoomState {
    return this.editLobby(roomId, memberId, (draft, member) => {
      setModOptions(draft, member, updates, replaceAll, presetName, config);
      this.requireCampaignMission(draft, draft.customLobby.modOptions, memberId);
    });
  }

  applyPreset(roomId: string, memberId: string, preset: PresetEdit): RoomState {
    return this.editLobby(roomId, memberId, (draft, member) => {
      applyPreset(draft, member, preset);
      this.requireCampaignMission(draft, draft.customLobby.modOptions, memberId);
    });
  }

  setAllyTeamCount(
    roomId: string,
    memberId: string,
    count: number,
    startBoxes?: StartBoxRect[],
    startBoxPresetIndex?: number | null,
    startBoxesSetEncoded?: string | null,
  ): RoomState {
    return this.editLobby(roomId, memberId, draft => {
      setAllyTeamCount(draft, count, startBoxes, startBoxPresetIndex, startBoxesSetEncoded);
    });
  }

  addAiSlot(roomId: string, memberId: string, spec: InitialCustomBotSpec): RoomState {
    return this.editLobby(roomId, memberId, draft => addCustomBots(draft, [spec]));
  }

  removeSlot(roomId: string, memberId: string, playerNum: number): RoomState {
    const room = this.requireRoom(roomId);
    const custom = this.requireCustomRoom(room);
    const member = this.requireMember(room, memberId);
    requireHostOrEditor(member);
    this.requireMutableLobby(room);

    const idx = room.slots.findIndex((s) => s.playerNum === playerNum);
    if (idx === -1) {
      throw new RoomError(
        'SLOT_NOT_FOUND',
        `Slot ${playerNum} does not exist`,
        404,
      );
    }

    const slot = room.slots[idx];
    requireEditableSlot(custom, slot);
    if (slot.claimedByMemberId !== null || slot.mode === 'human') {
      throw new RoomError(
        'CANNOT_REMOVE_CLAIMED_SLOT',
        'Cannot remove a slot claimed by a member; kick the member instead',
        409,
      );
    }

    room.slots.splice(idx, 1);
    room.slotPasswords.delete(playerNum);
    compactCustomSlots(room);
    if (room.customLobby?.isFfa) {
      syncFfaAllyTeams(room);
    }
    return this.toRoomState(room);
  }

  moveToTeam(
    roomId: string,
    memberId: string,
    allyTeamId: number,
    targetPlayerNum?: number,
  ): RoomState {
    const room = this.requireRoom(roomId);
    const custom = this.requireCustomRoom(room);
    const member = this.requireMember(room, memberId);
    this.requireMutableLobby(room);

    if (custom.gameMode === 'moba') {
      if (allyTeamId !== 0 && allyTeamId !== 1) {
        throw new RoomError(
          'INVALID_ALLY_TEAM',
          'MOBA mode only allows Blue Side (0) and Red Side (1)',
          400,
        );
      }
    } else if (custom.gameMode === 'siege' && allyTeamId !== 0) {
      throw new RoomError('SIEGE_LOCKED', 'Hell Raptors only allows players on the defender team', 400);
    } else if (custom.gameMode === 'td') {
      if (allyTeamId !== 0) {
        throw new RoomError(
          'TD_LOCKED',
          'Tower Defense only allows Defenders (allyTeamId 0)',
          400,
        );
      }
    } else if (custom.gameMode === 'scav') {
      if (allyTeamId !== 0) {
        throw new RoomError('SCAV_LOCKED', 'Players can only join the Defenders in Scavenger Siege');
      }
    } else if (
      !Number.isInteger(allyTeamId) ||
      allyTeamId < 0 ||
      (!custom.isFfa && allyTeamId >= custom.allyTeams.length)
    ) {
      throw new RoomError(
        'INVALID_ALLY_TEAM',
        `allyTeamId must be between 0 and ${custom.allyTeams.length - 1}`,
        400,
      );
    }

    let targetSlot: SlotAssignment | undefined;
    if (targetPlayerNum !== undefined) {
      targetSlot = room.slots.find((s) => s.playerNum === targetPlayerNum);
      if (!targetSlot) {
        throw new RoomError(
          'SLOT_NOT_FOUND',
          `Slot ${targetPlayerNum} does not exist`,
          404,
        );
      }
      if (targetSlot.claimedByMemberId !== memberId) {
        requireHostOrEditor(member);
      }
    } else {
      targetSlot =
        member.claimedPlayerNum !== null
          ? room.slots.find((s) => s.playerNum === member.claimedPlayerNum)
          : room.slots.find((s) => s.claimedByMemberId === memberId);

      if (!targetSlot) {
        requireScenarioSeat(custom, room.slots);
        this.requireCampaignMission(room, custom.modOptions, memberId);
        if (isTdVersus(custom) && countNonSpectatorSlotsOnTeam(room.slots, allyTeamId) >= TD_VERSUS_MAX_PLAYERS) {
          throw new RoomError('TEAM_FULL', `All ${TD_VERSUS_MAX_PLAYERS} Versus lanes are occupied`, 400);
        }
        if (
          custom.gameMode === 'moba' &&
          countNonSpectatorSlotsOnTeam(room.slots, allyTeamId) >=
            MOBA_MAX_PLAYERS_PER_SIDE
        ) {
          throw new RoomError(
            'TEAM_FULL',
            'MOBA teams are limited to 5 players per side',
            400,
          );
        }
        const tempPlayerNum = room.slots.length;
        targetSlot = {
          playerNum: tempPlayerNum,
          originalName: member.displayName,
          teamId: tempPlayerNum,
          allyTeamId,
          originalStatus: 'active',
          lastCommandFrame: null,
          mode: 'human',
          claimedByMemberId: member.memberId,
          claimedByName: member.displayName,
          faction: custom.gameMode === 'lasttoll' ? ORDER_SIDE : 'Armada',
          rgbColor: pickUnusedPaletteColor(room.slots),
          handicap: 0,
        };
        room.slots.push(targetSlot);
        member.claimedPlayerNum = tempPlayerNum;
        room.slotPasswords.set(
          tempPlayerNum,
          crypto.randomBytes(16).toString('hex'),
        );
        compactCustomSlots(room);
        if (custom.isFfa) {
          syncFfaAllyTeams(room);
        }
        return this.toRoomState(room);
      }
    }

    requireEditableSlot(custom, targetSlot);
    this.requireCampaignMission(room, custom.modOptions, targetSlot.claimedByMemberId ?? '');
    if (
      custom.gameMode === 'moba' &&
      countNonSpectatorSlotsOnTeam(room.slots, allyTeamId, targetSlot) >=
        MOBA_MAX_PLAYERS_PER_SIDE
    ) {
      throw new RoomError(
        'TEAM_FULL',
        'MOBA teams are limited to 5 players per side',
        400,
      );
    }

    if (targetSlot.mode === 'spectator') {
      requireScenarioSeat(custom, room.slots);
      if (isTdVersus(custom)) {
        if (countNonSpectatorSlotsOnTeam(room.slots, allyTeamId) >= TD_VERSUS_MAX_PLAYERS) {
          throw new RoomError('TEAM_FULL', `All ${TD_VERSUS_MAX_PLAYERS} Versus lanes are occupied`, 400);
        }
        if ((targetSlot.handicap ?? 0) !== 0) {
          throw new RoomError('TD_LOCKED', 'Set resource bonus to zero before joining a Versus lane', 400);
        }
      }
      targetSlot.mode = 'human';
      targetSlot.originalStatus = 'active';
      targetSlot.faction = targetSlot.faction ?? 'Armada';
      reconcileHumanFactions(custom, [targetSlot]);
      targetSlot.rgbColor =
        targetSlot.rgbColor ?? pickUnusedPaletteColor(room.slots);
      targetSlot.handicap = targetSlot.handicap ?? 0;
      if (!room.slotPasswords.has(targetSlot.playerNum)) {
        room.slotPasswords.set(
          targetSlot.playerNum,
          crypto.randomBytes(16).toString('hex'),
        );
      }
    }

    targetSlot.allyTeamId = allyTeamId;
    compactCustomSlots(room);
    if (custom.isFfa) {
      syncFfaAllyTeams(room);
    }
    return this.toRoomState(room);
  }

  updateSlotSettings(roomId: string, memberId: string, patch: SlotSettingsPatch): RoomState {
    return this.editLobby(roomId, memberId, (draft, member) => {
      updateSlotSettings(draft, member, patch);
    }, false);
  }

  balanceTeams(roomId: string, memberId: string): RoomState {
    const room = this.requireRoom(roomId);
    const custom = this.requireCustomRoom(room);
    const member = this.requireMember(room, memberId);
    requireHostOrEditor(member);
    this.requireMutableLobby(room);

    if (custom.gameMode === 'scav') {
      throw new RoomError('SCAV_LOCKED', 'All players defend together in Scavenger Siege');
    }
    if (custom.isFfa) {
      syncFfaAllyTeams(room);
      return this.toRoomState(room);
    }

    const numTeams = custom.allyTeams.length;
    const humanSlots = room.slots.filter((s) => s.mode === 'human');
    const aiSlots = room.slots.filter((s) => s.mode === 'ai');

    humanSlots.forEach((slot, idx) => {
      slot.allyTeamId = idx % numTeams;
    });
    const offset = humanSlots.length;
    aiSlots.forEach((slot, idx) => {
      slot.allyTeamId = (offset + idx) % numTeams;
    });

    return this.toRoomState(room);
  }

  addChatMessage(
    roomId: string,
    memberId: string,
    text: unknown,
  ): LobbyChatMessage {
    const room = this.requireRoom(roomId);
    const member = this.requireMember(room, memberId);

    if (typeof text !== 'string') {
      throw new RoomError(
        'INVALID_CHAT_MESSAGE',
        'Chat message text must be a string',
        400,
      );
    }
    const trimmed = text.trim();
    if (trimmed.length === 0 || trimmed.length > MAX_CHAT_LENGTH) {
      throw new RoomError(
        'INVALID_CHAT_MESSAGE',
        `Chat message must be between 1 and ${MAX_CHAT_LENGTH} characters`,
        400,
      );
    }

    const message: LobbyChatMessage = {
      id: crypto.randomBytes(8).toString('hex'),
      memberId: member.memberId,
      senderName: member.displayName,
      text: trimmed,
      timestamp: new Date(this.now()).toISOString(),
      isHost: member.isHost,
    };

    room.chatMessages.push(message);
    if (room.chatMessages.length > MAX_CHAT_MESSAGES) {
      room.chatMessages.splice(0, room.chatMessages.length - MAX_CHAT_MESSAGES);
    }
    return { ...message };
  }

  kickMember(
    roomId: string,
    hostMemberId: string,
    targetMemberId: string,
  ): { state: RoomState } {
    const room = this.requireRoom(roomId);
    const host = this.requireMember(room, hostMemberId);
    this.requireHost(host);

    if (targetMemberId === hostMemberId) {
      throw new RoomError(
        'CANNOT_KICK_SELF',
        'Host cannot kick themselves from the room',
        400,
      );
    }

    const target = room.members.get(targetMemberId);
    if (!target) {
      throw new RoomError(
        'MEMBER_NOT_FOUND',
        'Target member not found in room',
        404,
      );
    }

    room.members.delete(targetMemberId);
    for (const [token, mId] of room.tokenToMemberId.entries()) {
      if (mId === targetMemberId) {
        room.tokenToMemberId.delete(token);
      }
    }

    if (room.mode === 'custom') {
      for (let i = room.slots.length - 1; i >= 0; i -= 1) {
        const slot = room.slots[i];
        if (slot.claimedByMemberId === targetMemberId) {
          room.slotPasswords.delete(slot.playerNum);
          room.slots.splice(i, 1);
        }
      }
      if (!room.customLobby || !preservesPlayerNumbers(room.customLobby) || !isMatchStatusActive(room.matchStatus)) {
        compactCustomSlots(room);
        if (room.customLobby?.isFfa) syncFfaAllyTeams(room);
      }
    } else {
      for (let i = room.slots.length - 1; i >= 0; i -= 1) {
        const slot = room.slots[i];
        if (slot.claimedByMemberId === targetMemberId) {
          room.slotPasswords.delete(slot.playerNum);
          if (slot.isDynamicSpectator) {
            room.slots.splice(i, 1);
          } else {
            slot.claimedByMemberId = null;
            slot.claimedByName = null;
            slot.mode =
              slot.originalStatus === 'spectator' ? 'spectator' : 'unclaimed';
          }
        }
      }
    }

    this.syncIdleTimer(room);
    return { state: this.toRoomState(room) };
  }

  buildCustomLaunchPlan(roomId: string): CustomLaunchPlan {
    const room = this.requireRoom(roomId);
    const customLobby = this.requireCustomRoom(room);
    this.requireCampaignMission(room, customLobby.modOptions);
    return buildCustomLaunchPlan(room, customLobby);
  }

  buildResumeConfig(roomId: string): ResumeConfigJson {
    const room = this.requireRoom(roomId);
    return buildResumeConfig(room, this.requireResumeRoom(room));
  }

  getAIWorkerAssignments(
    roomId: string,
    resumeConfig: ResumeConfigJson,
  ): Map<number, AIWorkerTeamAssignment[]> {
    const room = this.requireRoom(roomId);
    this.requireResumeRoom(room);
    return getAIWorkerAssignments(room, resumeConfig);
  }

  getDemoBuffer(roomId: string): Buffer {
    const room = this.requireRoom(roomId);
    this.requireResumeRoom(room);
    if (!room.demoBuffer) {
      throw new RoomError(
        'NOT_RESUME_ROOM',
        'Demo buffer is only available for replay-resume rooms',
        400,
      );
    }
    return room.demoBuffer;
  }

  getParsedReplay(roomId: string): ParsedReplay {
    const room = this.requireRoom(roomId);
    return this.requireResumeRoom(room);
  }

  updateMatchStatus(
    roomId: string,
    status: MatchStatus,
    detail?: string,
    replayProgressFrame?: number,
    matchError?: string,
    telemetry?: MatchTelemetry,
  ): RoomState | null {
    const room = this.rooms.get(roomId);
    if (!room) {
      return null;
    }
    const wasActive = isMatchStatusActive(room.matchStatus);
    room.matchStatus = status;
    if (!isMatchStatusActive(status)) {
      delete room.nextLiveSpectatorNum;
      if (wasActive && room.customLobby && preservesPlayerNumbers(room.customLobby)) compactCustomSlots(room);
    }
    room.matchStatusDetail = detail;
    if (replayProgressFrame !== undefined) {
      room.replayProgressFrame = replayProgressFrame;
    } else if (status === 'IDLE' || status === 'STOPPED') {
      room.replayProgressFrame = undefined;
    }
    if (matchError !== undefined) {
      room.matchError = matchError;
    } else if (status !== 'ERROR') {
      room.matchError = undefined;
    }
    if (telemetry !== undefined) {
      room.matchTelemetry = cloneTelemetry(telemetry);
    } else if (status === 'IDLE' || status === 'STOPPED') {
      room.matchTelemetry = createEmptyTelemetry();
    }
    this.syncIdleTimer(room);
    return this.toRoomState(room);
  }

  updateMatchTelemetry(
    roomId: string,
    telemetry: MatchTelemetry,
  ): RoomState | null {
    const room = this.rooms.get(roomId);
    if (!room) {
      return null;
    }
    room.matchTelemetry = cloneTelemetry(telemetry);
    return this.toRoomState(room);
  }

  setLastCompletedMatch(
    roomId: string,
    summary: LastCompletedMatchSummary | null,
  ): RoomState | null {
    const room = this.rooms.get(roomId);
    if (!room) {
      return null;
    }
    if (summary !== null && summary.roomId && summary.roomId !== room.roomId) {
      return null;
    }
    if (summary === null) {
      room.lastCompletedMatch = null;
      return this.toRoomState(room);
    }
    const nextSummary = structuredClone(summary);
    const existing = room.lastCompletedMatch;
    if (existing && existing.matchId === nextSummary.matchId) {
      const existingNotes = new Map<string, string>();
      for (const r of existing.reports) {
        if (r.postGameNote) {
          existingNotes.set(r.reportId, r.postGameNote);
        }
      }
      if (existingNotes.size > 0) {
        for (const r of nextSummary.reports) {
          if (!r.postGameNote) {
            const preserved = existingNotes.get(r.reportId);
            if (preserved) {
              r.postGameNote = preserved;
            }
          }
        }
      }
    }
    room.lastCompletedMatch = nextSummary;
    return this.toRoomState(room);
  }

  expireCompletedReports(cutoff: number) {
    for (const room of this.rooms.values()) {
      const last = room.lastCompletedMatch;
      if (last?.reports.length && Date.parse(last.endedAt) - last.durationSec * 1000 <= cutoff) {
        last.reports = [];
        this.onRoomStateChanged?.(room.roomId, this.toRoomState(room));
      }
    }
  }

  updateCompletedMatchReportNote(
    roomId: string,
    matchId: string,
    reportId: string,
    postGameNote: string,
  ): RoomState | null {
    const room = this.rooms.get(roomId);
    if (!room || !room.lastCompletedMatch) {
      return null;
    }
    if (room.lastCompletedMatch.matchId !== matchId) {
      return null;
    }
    const target = room.lastCompletedMatch.reports.find(
      (r) => r.reportId === reportId,
    );
    if (!target) {
      return null;
    }
    const trimmed = postGameNote.trim();
    if (trimmed) {
      target.postGameNote = trimmed;
    } else {
      delete target.postGameNote;
    }
    return this.toRoomState(room);
  }

  private requireRoom(roomId: string): InternalRoom {
    const room = this.rooms.get(roomId);
    if (!room) {
      throw new RoomError('ROOM_NOT_FOUND', `Room '${roomId}' not found`, 404);
    }
    return room;
  }

  private requireMember(room: InternalRoom, memberId: string): InternalMember {
    const member = room.members.get(memberId);
    if (!member) {
      throw new RoomError('UNAUTHORIZED', 'Member not found in room', 401);
    }
    return member;
  }

  private requireHost(member: InternalMember): void {
    if (!member.isHost) {
      throw new RoomError(
        'FORBIDDEN',
        'Only the room host can perform this action',
        403,
      );
    }
  }

  private countConnectedMembers(room: InternalRoom): number {
    let count = 0;
    for (const m of room.members.values()) {
      if (m.connected) {
        count += 1;
      }
    }
    return count;
  }

  private countHumanPlayers(room: InternalRoom): number {
    let count = 0;
    for (const s of room.slots) {
      if (s.mode === 'human' && s.claimedByMemberId !== null) {
        count += 1;
      }
    }
    return count;
  }

  private resolveGameMode(room: InternalRoom): CustomGameMode | 'resume' {
    return room.mode === 'custom'
      ? (room.customLobby?.gameMode ?? 'standard')
      : 'resume';
  }

  private resolveMapName(room: InternalRoom): string {
    return room.mode === 'custom'
      ? (room.customLobby?.mapName ?? '')
      : (room.parsedReplay?.summary.mapName ?? '');
  }

  private resolveHostName(room: InternalRoom): string {
    for (const m of room.members.values()) {
      if (m.isHost) {
        return m.displayName;
      }
    }
    return '';
  }

  private resolveRoomTitle(room: InternalRoom): string {
    const candidate =
      room.mode === 'custom'
        ? (room.customLobby?.title ?? room.title)
        : room.title;
    const trimmed = typeof candidate === 'string' ? candidate.trim() : '';
    if (trimmed.length > 0) {
      return trimmed;
    }
    if (room.mode === 'custom' && room.customLobby) {
      if (room.customLobby.gameMode === 'moba') {
        return "Summoner's Rift MOBA";
      }
      if (room.customLobby.gameMode === 'td') {
        return `Tower Defense (${isTdVersus(room.customLobby) ? 'Versus' : 'Co-op'})`;
      }
      if (room.customLobby.gameMode === 'siege') return 'Hell Raptors';
      if (room.customLobby.gameMode === 'rtd') return rtdTitle(room.customLobby.modOptions);
      if (room.customLobby.gameMode === 'glasswake') {
        return 'Glasswake (Co-op)';
      }
      if (room.customLobby.gameMode === 'scav') return 'Scavenger Siege';
      if (room.customLobby.mapName.trim().length > 0) {
        return room.customLobby.mapName.trim();
      }
      return 'Custom Lobby';
    }
    if (room.parsedReplay?.summary.mapName?.trim()) {
      return `Replay: ${room.parsedReplay.summary.mapName.trim()}`;
    }
    const hostName = this.resolveHostName(room);
    return hostName ? `${hostName}'s Replay Resume` : 'Replay Resume';
  }

  private getPromotionTier(room: InternalRoom, member: InternalMember): number {
    if (member.isEditor) {
      return 0;
    }
    if (member.claimedPlayerNum !== null) {
      const slot = room.slots.find(
        (s) => s.playerNum === member.claimedPlayerNum,
      );
      if (slot && slot.mode === 'human') {
        return 1;
      }
    }
    return 2;
  }

  reconcileHosting(): void {
    if (!this.canHost) return;
    for (const room of this.rooms.values()) {
      const host = Array.from(room.members.values()).find(member => member.isHost);
      if (host && this.canHost(room.roomId, host.memberId)) continue;
      if (!host && !room.awaitingHost) continue;
      const next = this.pickNextHostCandidate(room);
      if (!host && !next) continue;
      this.clearHostGraceTimer(room);
      if (host) host.isHost = host.isEditor = false;
      if (next) {
        next.isHost = true;
        next.isEditor = false;
      }
      room.awaitingHost = !next;
      this.onRoomStateChanged?.(room.roomId, this.toRoomState(room));
    }
  }

  private pickNextHostCandidate(
    room: InternalRoom,
    excludeMemberId?: string,
  ): InternalMember | null {
    const nowMs = this.now();
    const candidates: InternalMember[] = [];
    for (const m of room.members.values()) {
      if (m.memberId === excludeMemberId) {
        continue;
      }
      if (!m.connected || nowMs >= m.expiresAt) {
        continue;
      }
      if (this.canHost?.(room.roomId, m.memberId) === false) continue;
      candidates.push(m);
    }
    if (candidates.length === 0) {
      return null;
    }
    candidates.sort((a, b) => {
      const tierDiff =
        this.getPromotionTier(room, a) - this.getPromotionTier(room, b);
      if (tierDiff !== 0) {
        return tierDiff;
      }
      const aSince = a.connectedSince ?? Number.POSITIVE_INFINITY;
      const bSince = b.connectedSince ?? Number.POSITIVE_INFINITY;
      if (aSince !== bSince) {
        return aSince - bSince;
      }
      if (a.memberId < b.memberId) return -1;
      if (a.memberId > b.memberId) return 1;
      return 0;
    });
    return candidates[0];
  }

  private clearHostGraceTimer(room: InternalRoom): void {
    if (room.hostGraceTimer !== null) {
      clearTimeout(room.hostGraceTimer);
      room.hostGraceTimer = null;
    }
  }

  private startHostGraceTimer(room: InternalRoom, hostMemberId: string): void {
    if (room.hostGraceTimer !== null) {
      return;
    }
    const timer = setTimeout(() => {
      room.hostGraceTimer = null;
      if (!this.rooms.has(room.roomId)) {
        return;
      }
      const host = room.members.get(hostMemberId);
      if (!host || !host.isHost || host.connected) {
        return;
      }
      host.isHost = false;
      host.isEditor = false;
      const nextHost = this.pickNextHostCandidate(room, hostMemberId);
      if (nextHost) {
        nextHost.isHost = true;
        nextHost.isEditor = false;
        room.awaitingHost = false;
      } else {
        room.awaitingHost = true;
      }
      this.onRoomStateChanged?.(room.roomId, this.toRoomState(room));
    }, this.hostDisconnectGraceMs);
    unrefTimer(timer);
    room.hostGraceTimer = timer;
  }

  private clearIdleTimer(room: InternalRoom): void {
    if (room.idleTimer !== null) {
      clearTimeout(room.idleTimer);
      room.idleTimer = null;
    }
  }

  recordLobbyActivity(roomId: string): void {
    const room = this.rooms.get(roomId);
    if (room) this.syncIdleTimer(room, true);
  }

  private syncIdleTimer(room: InternalRoom, activity = false): void {
    const playing = isMatchStatusActive(room.matchStatus) || room.activeMatchAttemptId !== null;
    const occupied = this.countConnectedMembers(room) > 0;

    // Empty rooms use the deployment's idle timeout. Only occupied waiting
    // rooms get a presence check, and status broadcasts never renew it.
    if (playing || !occupied || activity) {
      clearTimeout(room.afkTimer);
      room.afkTimer = undefined;
      if (room.afkWarning) {
        room.afkWarning = false;
        this.onAfkWarning?.(room.roomId, null);
      }
    }
    if (!playing && occupied && !room.afkTimer) {
      const deadline = this.now() + AFK_TIMEOUT_MS;
      room.afkTimer = setTimeout(() => {
        const remaining = Math.max(0, deadline - this.now());
        room.afkWarning = true;
        room.afkTimer = setTimeout(() => {
          this.deleteRoom(room.roomId);
          this.onRoomExpired?.(room.roomId, 'afk_timeout');
        }, remaining);
        unrefTimer(room.afkTimer);
        this.onAfkWarning?.(room.roomId, remaining);
      }, AFK_TIMEOUT_MS - AFK_WARNING_MS);
      unrefTimer(room.afkTimer);
    }

    if (playing || occupied) {
      this.clearIdleTimer(room);
      room.idleSince = null;
      return;
    }

    if (room.idleTimer !== null) {
      return;
    }

    room.idleSince = this.now();
    const timer = setTimeout(() => {
      room.idleTimer = null;
      if (!this.rooms.has(room.roomId)) {
        return;
      }
      if (
        this.countConnectedMembers(room) > 0 ||
        isMatchStatusActive(room.matchStatus)
      ) {
        room.idleSince = null;
        return;
      }
      this.deleteRoom(room.roomId);
      this.onRoomExpired?.(room.roomId, 'idle_timeout');
    }, this.lobbyIdleTimeoutMs);
    unrefTimer(timer);
    room.idleTimer = timer;
  }

  private requireResumeRoom(room: InternalRoom): ParsedReplay {
    if (room.mode !== 'resume' || !room.parsedReplay) {
      throw new RoomError(
        'NOT_RESUME_ROOM',
        'This operation is only supported in replay-resume rooms',
        400,
      );
    }
    return room.parsedReplay;
  }

  private requireCustomRoom(room: InternalRoom): CustomLobbyConfig {
    if (room.mode !== 'custom' || !room.customLobby) {
      throw new RoomError(
        'NOT_CUSTOM_ROOM',
        'This operation is only supported in custom lobby rooms',
        400,
      );
    }
    return room.customLobby;
  }

  private requireMutableLobby(room: InternalRoom): void {
    if (isMatchStatusActive(room.matchStatus)) {
      throw new RoomError(
        'MATCH_ACTIVE',
        'Cannot modify lobby settings while a match is running',
        409,
      );
    }
  }

  /** Report only the party limit. Recheck current accounts on every privileged operation. */
  private campaignPartyLimit(room: InternalRoom, campaign: CampaignDefinition, extraMemberId?: string): number {
    let limit = campaign.missions.length;
    if (!this.campaignCompleted) return limit;
    const required = new Set<string>();
    for (const member of room.members.values()) {
      if (member.isHost) required.add(member.memberId);
    }
    for (const slot of room.slots) {
      if (slot.mode === 'human') required.add(slot.claimedByMemberId ?? '');
    }
    if (extraMemberId !== undefined) required.add(extraMemberId);
    for (const id of required) {
      if (!id) return 0;
      limit = Math.min(limit, campaignUnlocked(campaign, this.campaignCompleted(room.roomId, id, campaign)));
    }
    return limit;
  }

  private requireCampaignMission(room: InternalRoom, options: Record<string, string>, extraMemberId?: string): void {
    const campaign = campaignForMode(room.customLobby?.gameMode);
    if (!campaign || !this.campaignCompleted) return;
    const index = campaign.missions.indexOf(options[campaign.missionOption]);
    if (index < 0 || index >= this.campaignPartyLimit(room, campaign, extraMemberId)) {
      throw new RoomError(
        'CAMPAIGN_MISSION_LOCKED',
        'Everyone playing, hosting or selecting this mission must have unlocked it.',
        403,
      );
    }
  }

  private toRoomState(room: InternalRoom): RoomState {
    const members: RoomMember[] = [...room.members.values()].map((m) => ({
      memberId: m.memberId,
      displayName: m.displayName,
      isHost: m.isHost,
      isEditor: m.isEditor,
      ready: m.ready,
      connected: m.connected,
      claimedPlayerNum: m.claimedPlayerNum,
    }));

    const title = this.resolveRoomTitle(room);
    const hasPasscode = room.passcode.length > 0;
    const customLobby = room.customLobby && cloneCustomLobby(room.customLobby);
    const campaign = campaignForMode(customLobby?.gameMode);
    if (campaign && customLobby && this.campaignCompleted) {
      customLobby.campaignUnlocked = this.campaignPartyLimit(room, campaign);
    }

    return {
      roomId: room.roomId,
      title,
      mode: room.mode,
      createdAt: room.createdAt,
      hasPasscode,
      activeHostPort: room.activeHostPort,
      replay: room.parsedReplay ? room.parsedReplay.summary : null,
      ...(customLobby ? { customLobby } : {}),
      targetFrame: room.targetFrame,
      maxAIsPerWorker: room.maxAIsPerWorker,
      slots: room.slots.map((s) => ({
        ...s,
        ...(s.rgbColor
          ? { rgbColor: [...s.rgbColor] as [number, number, number] }
          : {}),
        ...(s.aiOptions ? { aiOptions: { ...s.aiOptions } } : {}),
      })),
      members,
      chatMessages: room.chatMessages.map((m) => ({ ...m })),
      matchStatus: room.matchStatus,
      ...(room.matchStatusDetail !== undefined
        ? { matchStatusDetail: room.matchStatusDetail }
        : {}),
      ...(room.replayProgressFrame !== undefined
        ? { replayProgressFrame: room.replayProgressFrame }
        : {}),
      ...(room.matchError !== undefined ? { matchError: room.matchError } : {}),
      matchTelemetry: cloneTelemetry(room.matchTelemetry),
      ...(room.lastCompletedMatch !== undefined
        ? {
            lastCompletedMatch: room.lastCompletedMatch
              ? structuredClone(room.lastCompletedMatch)
              : null,
          }
        : {}),
    };
  }
}
