import crypto from 'node:crypto';

import {
  LAST_TOLL_COMMANDER_ID,
  type CustomGameMode,
  type CustomLobbyConfig,
  type SlotAssignment,
  type StartPosType,
  type TierStartConfig,
  TIER_START_LOCKED_MODES,
} from '@within-reason/shared';
import {
  createEmptyTelemetry,
  DEFAULT_HOST_PORT,
  DEFAULT_MAX_AIS_PER_WORKER,
  RoomError,
  type CreateCustomRoomOptions,
  type InternalMember,
  type CustomRoom,
} from './roomModel.js';
import { defaultRoomTitle, normalizeModeOptions, roomRules } from './scenarioRules.js';
import { ORDER_SIDE } from './lastTollRules.js';
import { MOBA_BLUE_HOST_COLOR } from './mobaRules.js';
import { requireTdVersusBuiltInUnits } from './tdRules.js';
import {
  TDF_VALUE_FORBIDDEN_RE,
  validateGameMode,
  validateTierStartConfig,
  assertT4UnitsEnabled,
  sanitizeEnabledCustomUnits,
  validateOptionMap,
  validateStartPosType,
  sanitizeDisplayName,
  normalizeRoomPasscode,
} from './lobbyValidation.js';
import { normalizeAllyTeamsInput, syncFfaAllyTeams } from './startBoxes.js';
import { BAR_COLOR_PALETTE, addCustomBots, addScavengerOpponent } from './lobbyRoster.js';

export function createCustomRoom(
  options: CreateCustomRoomOptions,
  nowMs: number,
  roomAccessMaxAgeMs: number,
): { room: CustomRoom; hostMemberId: string; hostToken: string } {
  const passcode = normalizeRoomPasscode(options.passcode);

  const gameMode: CustomGameMode =
    options.gameMode !== undefined
      ? validateGameMode(options.gameMode)
      : 'standard';
  const rules = roomRules(gameMode);
  const engineVersion =
    typeof options.engineVersion === 'string'
      ? options.engineVersion.trim()
      : '';
  const gameType =
    typeof options.gameType === 'string' ? options.gameType.trim() : '';
  const rawModOptions = options.modOptions
    ? validateOptionMap(options.modOptions, 'modOptions')
    : {};
  const modOptions = normalizeModeOptions(gameMode, rawModOptions, rawModOptions, 'create');
  rules.validate?.(options, modOptions, 'create');
  const fixedMap = rules.fixedMap?.(modOptions);
  const mapName = fixedMap?.name ?? (typeof options.mapName === 'string' ? options.mapName.trim() : '');
  if (
    !engineVersion ||
    TDF_VALUE_FORBIDDEN_RE.test(engineVersion) ||
    !gameType ||
    TDF_VALUE_FORBIDDEN_RE.test(gameType) ||
    !mapName ||
    TDF_VALUE_FORBIDDEN_RE.test(mapName)
  ) {
    throw new RoomError(
      'INVALID_CUSTOM_CONFIG',
      'engineVersion, gameType, and mapName must be non-empty valid strings',
      400,
    );
  }

  const startPosType: StartPosType = rules.startPosType ??
    (options.startPosType !== undefined ? validateStartPosType(options.startPosType) : 2);

  if (options.isFfa !== undefined && typeof options.isFfa !== 'boolean') {
    throw new RoomError(
      'INVALID_CUSTOM_CONFIG',
      'isFfa must be a boolean',
      400,
    );
  }
  const isFfa = gameMode === 'standard' && Boolean(options.isFfa);
  const allyTeams = rules.fixedTeams?.(modOptions) ?? normalizeAllyTeamsInput(options.allyTeams, gameMode);
  const mapOptions = options.mapOptions
    ? validateOptionMap(options.mapOptions, 'mapOptions')
    : {};
  const enabledCustomUnits = gameMode === 'lasttoll' ? [LAST_TOLL_COMMANDER_ID]
    : options.enabledCustomUnits !== undefined
      ? sanitizeEnabledCustomUnits(options.enabledCustomUnits)
      : undefined;
  if (gameMode === 'td' && modOptions.td_variant === 'versus') requireTdVersusBuiltInUnits(enabledCustomUnits);

  let tierStart: TierStartConfig | undefined;
  if (options.tierStart !== undefined && options.tierStart !== null) {
    const locked = TIER_START_LOCKED_MODES[gameMode];
    if (locked) {
      throw new RoomError(`${gameMode.toUpperCase()}_LOCKED`, `Tier Start is not supported in ${locked} mode`);
    }
    tierStart = validateTierStartConfig(options.tierStart);
    if (tierStart.tier === 't4') {
      assertT4UnitsEnabled(enabledCustomUnits);
    }
  }

  let startBoxesSetEncoded: string | undefined;
  // Siege sends the selected pair of boxes directly. A catalog's encoded
  // collection can also contain layouts for a different number of teams.
  if (gameMode === 'standard' && options.startBoxesSetEncoded !== undefined) {
    if (
      typeof options.startBoxesSetEncoded !== 'string' ||
      TDF_VALUE_FORBIDDEN_RE.test(options.startBoxesSetEncoded)
    ) {
      throw new RoomError(
        'INVALID_CUSTOM_CONFIG',
        'startBoxesSetEncoded must be a valid string',
        400,
      );
    }
    const trimmed = options.startBoxesSetEncoded.trim();
    if (trimmed.length > 0) {
      startBoxesSetEncoded = trimmed;
    }
  }

  const hostPort = options.hostPort ?? DEFAULT_HOST_PORT;
  const maxAIsPerWorker = Math.max(
    1,
    Math.floor(options.maxAIsPerWorker ?? DEFAULT_MAX_AIS_PER_WORKER),
  );

  const hostDisplayName = sanitizeDisplayName(options.hostName ?? 'Host');
  const title =
    typeof options.title === 'string' && options.title.trim().length > 0
      ? options.title.trim().slice(0, 100)
      : defaultRoomTitle(gameMode, modOptions, `${hostDisplayName}'s Custom Lobby`);

  const roomId = crypto.randomBytes(6).toString('hex');
  const hostMemberId = crypto.randomBytes(8).toString('hex');
  const hostToken = crypto.randomBytes(24).toString('hex');

  const members = new Map<string, InternalMember>();
  members.set(hostMemberId, {
    memberId: hostMemberId,
    displayName: hostDisplayName,
    isHost: true,
    isEditor: false,
    ready: false,
    connected: false,
    connectedSince: null,
    expiresAt: nowMs + roomAccessMaxAgeMs,
    claimedPlayerNum: 0,
  });

  const tokenToMemberId = new Map<string, string>();
  tokenToMemberId.set(hostToken, hostMemberId);

  const slotPasswords = new Map<number, string>();
  slotPasswords.set(0, crypto.randomBytes(16).toString('hex'));

  const hostSlot: SlotAssignment = {
    playerNum: 0,
    originalName: hostDisplayName,
    teamId: 0,
    allyTeamId: 0,
    originalStatus: 'active',
    lastCommandFrame: null,
    mode: 'human',
    claimedByMemberId: hostMemberId,
    claimedByName: hostDisplayName,
    faction: gameMode === 'lasttoll' ? ORDER_SIDE : 'Armada',
    rgbColor: gameMode === 'moba'
      ? [...MOBA_BLUE_HOST_COLOR]
      : [...BAR_COLOR_PALETTE[0]],
    handicap: 0,
  };

  const mapFileName = fixedMap?.fileName ??
    (typeof options.mapFileName === 'string' ? options.mapFileName.trim() : undefined);

  const customLobby: CustomLobbyConfig = {
    title,
    engineVersion,
    gameType,
    gameMode,
    mapName,
    ...(mapFileName ? { mapFileName } : {}),
    startPosType,
    isFfa,
    allyTeams,
    startBoxPresetIndex: options.startBoxPresetIndex !== undefined
      ? options.startBoxPresetIndex
      : gameMode === 'standard' || gameMode === 'moba' || gameMode === 'td' ? 0 : null,
    ...(startBoxesSetEncoded ? { startBoxesSetEncoded } : {}),
    modOptions,
    mapOptions,
    ...(typeof options.presetName === 'string' && options.presetName.trim()
      ? { presetName: options.presetName.trim().slice(0, 120) }
      : {}),
    ...(Array.isArray(options.mutators) && options.mutators.length > 0
      ? { mutators: options.mutators.map((m) => ({ ...m })) }
      : {}),
    ...(enabledCustomUnits && enabledCustomUnits.length > 0
      ? { enabledCustomUnits }
      : {}),
    ...(tierStart ? { tierStart } : {}),
  };

  const room: CustomRoom = {
    roomId,
    title,
    hasCustomTitle:
      typeof options.title === 'string' && options.title.trim().length > 0,
    mode: 'custom',
    createdAt: new Date(nowMs).toISOString(),
    passcode,
    parsedReplay: null,
    demoBuffer: null,
    customLobby,
    targetFrame: 0,
    hostPort,
    activeHostPort: null,
    activeMatchAttemptId: null,
    maxAIsPerWorker,
    slots: [hostSlot],
    members,
    tokenToMemberId,
    slotPasswords,
    chatMessages: [],
    matchStatus: 'IDLE',
    matchTelemetry: createEmptyTelemetry(),
    awaitingHost: false,
    hostGraceTimer: null,
    idleTimer: null,
    idleSince: null,
  };

  if (options.initialBots !== undefined) {
    addCustomBots(room, options.initialBots);
  }
  if (gameMode === 'scav') addScavengerOpponent(room);
  if (customLobby.isFfa) syncFfaAllyTeams(room);
  return { room, hostMemberId, hostToken };
}
