import crypto from 'node:crypto';

import type {
  LaunchPayload,
  MatchStatus,
  MatchTelemetry,
  ResumeAIWorkerConfigJson,
  ResumeConfigJson,
  ResumeSlotConfigJson,
  RoomMember,
  RoomState,
  SlotAssignment,
} from '@bar-resume/shared';

import { InvalidReplayError, type ParsedReplay } from '../analyzer/sdfzParser.js';
import { analyzeAtFrame } from '../analyzer/timeline.js';

export const DEFAULT_HOST_PORT = 8452;
export const DEFAULT_MAX_AIS_PER_WORKER = 24;
const MAX_VALID_PLAYER_NUM = 254; // 255 is SERVER_PLAYER in RecoilEngine
const TDF_CONTROL_CHARS_RE = /[\r\n\0{};=[\]]/;
const MAX_ROOM_TELEMETRY_LOGS = 30;

function createEmptyTelemetry(): MatchTelemetry {
  return {
    connectedPlayerNums: [],
    playerStates: {},
    syncProgress: null,
    recentLogs: [],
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

export function validateAiSlotInputs(
  aiShortName: unknown,
  aiVersion: unknown,
  aiOptions: unknown,
): {
  aiShortName?: string;
  aiVersion?: string;
  aiOptions?: Record<string, string>;
} {
  if (aiShortName !== undefined) {
    if (typeof aiShortName !== 'string') {
      throw new RoomError(
        'INVALID_MESSAGE',
        'aiShortName must be a string',
        400,
      );
    }
    if (TDF_CONTROL_CHARS_RE.test(aiShortName)) {
      throw new RoomError(
        'INVALID_MESSAGE',
        'aiShortName contains invalid control characters',
        400,
      );
    }
  }

  if (aiVersion !== undefined) {
    if (typeof aiVersion !== 'string') {
      throw new RoomError(
        'INVALID_MESSAGE',
        'aiVersion must be a string',
        400,
      );
    }
    if (TDF_CONTROL_CHARS_RE.test(aiVersion)) {
      throw new RoomError(
        'INVALID_MESSAGE',
        'aiVersion contains invalid control characters',
        400,
      );
    }
  }

  let cleanOptions: Record<string, string> | undefined;
  if (aiOptions !== undefined) {
    if (
      typeof aiOptions !== 'object' ||
      aiOptions === null ||
      Array.isArray(aiOptions) ||
      (Object.getPrototypeOf(aiOptions) !== Object.prototype &&
        Object.getPrototypeOf(aiOptions) !== null)
    ) {
      throw new RoomError(
        'INVALID_MESSAGE',
        'aiOptions must be a plain string-map object',
        400,
      );
    }

    const entries = Object.entries(aiOptions as Record<string, unknown>);
    const normalized: Record<string, string> = {};
    for (const [key, val] of entries) {
      if (
        key === '__proto__' ||
        key === 'constructor' ||
        key === 'prototype'
      ) {
        throw new RoomError(
          'INVALID_MESSAGE',
          'aiOptions contains reserved property name',
          400,
        );
      }
      if (typeof val !== 'string') {
        throw new RoomError(
          'INVALID_MESSAGE',
          'aiOptions values must be strings',
          400,
        );
      }
      if (TDF_CONTROL_CHARS_RE.test(key) || TDF_CONTROL_CHARS_RE.test(val)) {
        throw new RoomError(
          'INVALID_MESSAGE',
          'aiOptions contains invalid control characters',
          400,
        );
      }
      normalized[key] = val;
    }
    cleanOptions = normalized;
  }

  return {
    aiShortName: aiShortName as string | undefined,
    aiVersion: aiVersion as string | undefined,
    aiOptions: cleanOptions,
  };
}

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

export function timingSafeEqualStrings(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a, 'utf8').digest();
  const hashB = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export function sanitizeDisplayName(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new RoomError(
      'INVALID_DISPLAY_NAME',
      'Display name must be a string',
      400,
    );
  }
  const cleaned = raw
    .replace(/[\r\n\0{};=[\]]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 32)
    .trim();

  if (cleaned.length === 0) {
    throw new RoomError(
      'INVALID_DISPLAY_NAME',
      'Display name must be non-empty',
      400,
    );
  }
  return cleaned;
}

export function isMatchStatusActive(status: MatchStatus): boolean {
  return (
    status === 'WAITING_FOR_CLIENTS' ||
    status === 'REPLAYING_DEMO' ||
    status === 'SYNC_BARRIER' ||
    status === 'LIVE'
  );
}

export interface CreateRoomOptions {
  parsedReplay: ParsedReplay;
  demoBuffer: Buffer;
  passcode: string;
  targetFrame?: number;
  hostName?: string;
  hostPort?: number;
  maxAIsPerWorker?: number;
}

export interface AIWorkerTeamAssignment {
  teamId: number;
  aiShortName: string;
  aiVersion?: string;
  name: string;
  options?: Record<string, string>;
}

interface InternalMember {
  memberId: string;
  displayName: string;
  isHost: boolean;
  ready: boolean;
  connected: boolean;
  claimedPlayerNum: number | null;
}

interface InternalRoom {
  roomId: string;
  createdAt: string;
  passcode: string;
  parsedReplay: ParsedReplay;
  demoBuffer: Buffer;
  targetFrame: number;
  hostPort: number;
  maxAIsPerWorker: number;
  slots: SlotAssignment[];
  members: Map<string, InternalMember>;
  tokenToMemberId: Map<string, string>;
  slotPasswords: Map<number, string>;
  matchStatus: MatchStatus;
  matchStatusDetail?: string;
  replayProgressFrame?: number;
  matchError?: string;
  matchTelemetry: MatchTelemetry;
}

export class RoomManager {
  private room: InternalRoom | null = null;

  hasRoom(roomId: string): boolean {
    return this.room !== null && this.room.roomId === roomId;
  }

  getActiveRoomId(): string | null {
    return this.room ? this.room.roomId : null;
  }

  createRoom(options: CreateRoomOptions): {
    roomId: string;
    hostToken: string;
    memberId: string;
    state: RoomState;
  } {
    if (this.room && isMatchStatusActive(this.room.matchStatus)) {
      throw new RoomError(
        'ROOM_ALREADY_ACTIVE',
        'A match is currently active; stop it before creating a new room',
        409,
      );
    }

    if (typeof options.passcode !== 'string' || options.passcode.trim().length === 0) {
      throw new RoomError('INVALID_PASSCODE', 'Room passcode must be non-empty', 400);
    }
    if (options.passcode.length > 128) {
      throw new RoomError('INVALID_PASSCODE', 'Room passcode is too long', 400);
    }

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
    const roomId = crypto.randomBytes(6).toString('hex');
    const hostMemberId = crypto.randomBytes(8).toString('hex');
    const hostToken = crypto.randomBytes(24).toString('hex');

    const members = new Map<string, InternalMember>();
    members.set(hostMemberId, {
      memberId: hostMemberId,
      displayName: hostDisplayName,
      isHost: true,
      ready: false,
      connected: false,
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

    this.room = {
      roomId,
      createdAt: new Date().toISOString(),
      passcode: options.passcode,
      parsedReplay: options.parsedReplay,
      demoBuffer: options.demoBuffer,
      targetFrame: snapshot.targetFrame,
      hostPort,
      maxAIsPerWorker,
      slots,
      members,
      tokenToMemberId,
      slotPasswords: new Map(),
      matchStatus: 'IDLE',
      matchTelemetry: createEmptyTelemetry(),
    };

    return {
      roomId,
      hostToken,
      memberId: hostMemberId,
      state: this.toRoomState(this.room),
    };
  }

  replaceReplay(
    roomId: string,
    options: {
      parsedReplay: ParsedReplay;
      demoBuffer: Buffer;
      targetFrame?: number;
    },
  ): RoomState {
    const room = this.requireRoom(roomId);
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
    room.parsedReplay = options.parsedReplay;
    room.demoBuffer = options.demoBuffer;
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

    return this.toRoomState(room);
  }

  joinRoom(
    roomId: string,
    passcode: unknown,
    displayName: unknown,
  ): { memberId: string; joinToken: string; state: RoomState } {
    const room = this.requireRoom(roomId);
    if (
      typeof passcode !== 'string' ||
      !timingSafeEqualStrings(room.passcode, passcode)
    ) {
      throw new RoomError('INVALID_PASSCODE', 'Invalid room passcode', 401);
    }

    const cleanName = sanitizeDisplayName(displayName);
    const memberId = crypto.randomBytes(8).toString('hex');
    const joinToken = crypto.randomBytes(24).toString('hex');

    room.members.set(memberId, {
      memberId,
      displayName: cleanName,
      isHost: false,
      ready: false,
      connected: false,
      claimedPlayerNum: null,
    });
    room.tokenToMemberId.set(joinToken, memberId);

    return {
      memberId,
      joinToken,
      state: this.toRoomState(room),
    };
  }

  authenticateMember(
    roomId: string,
    token: string,
  ): { memberId: string; isHost: boolean; displayName: string } | null {
    if (!this.room || this.room.roomId !== roomId || !token) {
      return null;
    }
    const memberId = this.room.tokenToMemberId.get(token);
    if (!memberId) {
      return null;
    }
    const member = this.room.members.get(memberId);
    if (!member) {
      return null;
    }
    return {
      memberId: member.memberId,
      isHost: member.isHost,
      displayName: member.displayName,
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
    if (!this.room || this.room.roomId !== roomId) {
      return null;
    }
    const member = this.room.members.get(memberId);
    if (!member) {
      return null;
    }
    member.connected = connected;
    return this.toRoomState(this.room);
  }

  setTimestamp(
    roomId: string,
    memberId: string,
    targetFrame: number,
  ): RoomState {
    const room = this.requireRoom(roomId);
    const member = this.requireMember(room, memberId);
    this.requireHost(member);
    this.requireMutableLobby(room);

    const snapshot = analyzeAtFrame(room.parsedReplay, targetFrame);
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
        room.parsedReplay.summary.maxPlayerNumSeen,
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

    if (slot.claimedByMemberId !== memberId && !member.isHost) {
      throw new RoomError(
        'FORBIDDEN',
        'Only the slot claimant or the host can unclaim this slot',
        403,
      );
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
    const member = this.requireMember(room, memberId);
    this.requireHost(member);
    this.requireMutableLobby(room);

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
      if (
        validatedAi.aiOptions &&
        Object.keys(validatedAi.aiOptions).length > 0
      ) {
        slot.aiOptions = { ...validatedAi.aiOptions };
      } else {
        delete slot.aiOptions;
      }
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
    const member = this.requireMember(room, hostMemberId);
    this.requireHost(member);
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

    return {
      engineVersion: room.parsedReplay.summary.engineVersion,
      gameType: room.parsedReplay.summary.gameType,
      mapName: room.parsedReplay.summary.mapName,
      hostIp,
      hostPort: room.hostPort,
      myPlayerName: member.displayName,
      myPasswd,
    };
  }

  /**
   * Builds the exact ResumeConfigJson consumed by Phase 1 CResumeController::LoadConfig.
   * AI teams are sharded strictly per allyTeam (at most maxAIsPerWorker per worker),
   * and AI worker playerNums are allocated strictly > maxPlayerNumSeen.
   */
  buildResumeConfig(roomId: string): ResumeConfigJson {
    const room = this.requireRoom(roomId);

    // Guard co-op same-teamId: if a team already has a claimed human player,
    // never attach an AI worker to that same teamId.
    const humanTeamIds = new Set<number>();
    for (const slot of room.slots) {
      if (slot.mode === 'human' && slot.claimedByMemberId) {
        humanTeamIds.add(slot.teamId);
      }
    }

    const slots: ResumeSlotConfigJson[] = [];
    const aiSlotsByTeam = new Map<number, SlotAssignment>();

    for (const slot of room.slots) {
      if (slot.mode === 'human' && slot.claimedByMemberId) {
        let password = room.slotPasswords.get(slot.playerNum);
        if (!password) {
          password = crypto.randomBytes(16).toString('hex');
          room.slotPasswords.set(slot.playerNum, password);
        }
        slots.push({
          playerNum: slot.playerNum,
          role: 'human',
          newName: slot.claimedByName ?? slot.originalName,
          password,
          teamId: slot.teamId,
        });
      } else if (slot.mode === 'spectator' && slot.claimedByMemberId) {
        let password = room.slotPasswords.get(slot.playerNum);
        if (!password) {
          password = crypto.randomBytes(16).toString('hex');
          room.slotPasswords.set(slot.playerNum, password);
        }
        slots.push({
          playerNum: slot.playerNum,
          role: 'spectator',
          newName: slot.claimedByName ?? slot.originalName,
          password,
        });
      } else if (slot.mode === 'spectator') {
        slots.push({
          playerNum: slot.playerNum,
          role: 'spectator',
        });
      } else if (slot.mode === 'ai' && !humanTeamIds.has(slot.teamId)) {
        slots.push({
          playerNum: slot.playerNum,
          role: 'ai',
          teamId: slot.teamId,
          aiShortName: slot.aiShortName ?? 'BARb',
          ...(slot.aiVersion ? { aiVersion: slot.aiVersion } : {}),
        });
        if (!aiSlotsByTeam.has(slot.teamId)) {
          aiSlotsByTeam.set(slot.teamId, slot);
        }
      } else {
        slots.push({
          playerNum: slot.playerNum,
          role: 'unclaimed',
          teamId: slot.teamId,
        });
      }
    }

    // Group AI teams by allyTeamId (never mix two different allyTeams in one worker)
    const teamsByAllyTeam = new Map<number, SlotAssignment[]>();
    for (const aiSlot of aiSlotsByTeam.values()) {
      const allyKey = aiSlot.allyTeamId ?? -1;
      let group = teamsByAllyTeam.get(allyKey);
      if (!group) {
        group = [];
        teamsByAllyTeam.set(allyKey, group);
      }
      group.push(aiSlot);
    }

    const sortedAllyTeamKeys = [...teamsByAllyTeam.keys()].sort((a, b) => a - b);
    let nextWorkerPlayerNum =
      Math.max(
        room.parsedReplay.summary.maxPlayerNumSeen,
        ...room.slots.map((s) => s.playerNum),
      ) + 1;

    const aiWorkers: ResumeAIWorkerConfigJson[] = [];
    let workerIndex = 0;

    for (const allyKey of sortedAllyTeamKeys) {
      const group = teamsByAllyTeam.get(allyKey)!;
      group.sort((a, b) => a.teamId - b.teamId);

      for (let i = 0; i < group.length; i += room.maxAIsPerWorker) {
        if (nextWorkerPlayerNum > MAX_VALID_PLAYER_NUM) {
          throw new RoomError(
            'TOO_MANY_AI_WORKERS',
            `Allocated AI worker playerNum ${nextWorkerPlayerNum} exceeds engine max ${MAX_VALID_PLAYER_NUM}`,
            400,
          );
        }
        const shard = group.slice(i, i + room.maxAIsPerWorker);
        aiWorkers.push({
          workerIndex,
          playerNum: nextWorkerPlayerNum,
          name: `BarResumeAI_${workerIndex}`,
          password: crypto.randomBytes(16).toString('hex'),
          assignedTeams: shard.map((s) => s.teamId),
        });
        workerIndex += 1;
        nextWorkerPlayerNum += 1;
      }
    }

    return {
      hostPort: room.hostPort,
      keepDemoChat: false,
      handoffCountdownSec: 3,
      slots,
      aiWorkers,
    };
  }

  getAIWorkerAssignments(
    roomId: string,
    resumeConfig: ResumeConfigJson,
  ): Map<number, AIWorkerTeamAssignment[]> {
    const room = this.requireRoom(roomId);
    const slotByTeam = new Map<number, SlotAssignment>();
    for (const slot of room.slots) {
      if (slot.mode === 'ai' && !slotByTeam.has(slot.teamId)) {
        slotByTeam.set(slot.teamId, slot);
      }
    }

    const result = new Map<number, AIWorkerTeamAssignment[]>();
    for (const worker of resumeConfig.aiWorkers ?? []) {
      const list: AIWorkerTeamAssignment[] = worker.assignedTeams.map(
        (teamId) => {
          const slot = slotByTeam.get(teamId);
          return {
            teamId,
            aiShortName: slot?.aiShortName ?? 'BARb',
            ...(slot?.aiVersion ? { aiVersion: slot.aiVersion } : {}),
            name: `BARb_${teamId}`,
            ...(slot?.aiOptions ? { options: { ...slot.aiOptions } } : {}),
          };
        },
      );
      result.set(worker.workerIndex, list);
    }
    return result;
  }

  getDemoBuffer(roomId: string): Buffer {
    return this.requireRoom(roomId).demoBuffer;
  }

  getParsedReplay(roomId: string): ParsedReplay {
    return this.requireRoom(roomId).parsedReplay;
  }

  updateMatchStatus(
    roomId: string,
    status: MatchStatus,
    detail?: string,
    replayProgressFrame?: number,
    matchError?: string,
    telemetry?: MatchTelemetry,
  ): RoomState | null {
    if (!this.room || this.room.roomId !== roomId) {
      return null;
    }
    this.room.matchStatus = status;
    this.room.matchStatusDetail = detail;
    if (replayProgressFrame !== undefined) {
      this.room.replayProgressFrame = replayProgressFrame;
    } else if (status === 'IDLE' || status === 'STOPPED') {
      this.room.replayProgressFrame = undefined;
    }
    if (matchError !== undefined) {
      this.room.matchError = matchError;
    } else if (status !== 'ERROR') {
      this.room.matchError = undefined;
    }
    if (telemetry !== undefined) {
      this.room.matchTelemetry = cloneTelemetry(telemetry);
    } else if (status === 'IDLE' || status === 'STOPPED') {
      this.room.matchTelemetry = createEmptyTelemetry();
    }
    return this.toRoomState(this.room);
  }

  updateMatchTelemetry(
    roomId: string,
    telemetry: MatchTelemetry,
  ): RoomState | null {
    if (!this.room || this.room.roomId !== roomId) {
      return null;
    }
    this.room.matchTelemetry = cloneTelemetry(telemetry);
    return this.toRoomState(this.room);
  }

  private requireRoom(roomId: string): InternalRoom {
    if (!this.room || this.room.roomId !== roomId) {
      throw new RoomError('ROOM_NOT_FOUND', `Room '${roomId}' not found`, 404);
    }
    return this.room;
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

  private requireMutableLobby(room: InternalRoom): void {
    if (isMatchStatusActive(room.matchStatus)) {
      throw new RoomError(
        'MATCH_ACTIVE',
        'Cannot modify lobby settings while a match is running',
        409,
      );
    }
  }

  private toRoomState(room: InternalRoom): RoomState {
    const members: RoomMember[] = [...room.members.values()].map((m) => ({
      memberId: m.memberId,
      displayName: m.displayName,
      isHost: m.isHost,
      ready: m.ready,
      connected: m.connected,
      claimedPlayerNum: m.claimedPlayerNum,
    }));

    return {
      roomId: room.roomId,
      createdAt: room.createdAt,
      replay: room.parsedReplay.summary,
      targetFrame: room.targetFrame,
      maxAIsPerWorker: room.maxAIsPerWorker,
      slots: room.slots.map((s) => ({
        ...s,
        ...(s.aiOptions ? { aiOptions: { ...s.aiOptions } } : {}),
      })),
      members,
      matchStatus: room.matchStatus,
      ...(room.matchStatusDetail !== undefined
        ? { matchStatusDetail: room.matchStatusDetail }
        : {}),
      ...(room.replayProgressFrame !== undefined
        ? { replayProgressFrame: room.replayProgressFrame }
        : {}),
      ...(room.matchError !== undefined ? { matchError: room.matchError } : {}),
      matchTelemetry: cloneTelemetry(room.matchTelemetry),
    };
  }
}
