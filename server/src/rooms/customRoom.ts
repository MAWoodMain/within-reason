import crypto from 'node:crypto';

import {
  LAST_TOLL_COMMANDER_ID,
  type CustomGameMode,
  type CustomLobbyConfig,
  type SlotAssignment,
  type StartPosType,
  normalizeSiegeOptions,
  tdMapForLayout,
  TD_DEFAULT_MOD_OPTIONS,
  tdPrepSecondsDefault,
  TD_MAP_FILE_NAME,
  type TierStartConfig,
  MOBA_MAP_NAME,
  MOBA_MAP_FILE_NAME,
  MOBA_DEFAULT_MOD_OPTIONS,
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
import {
  validateSiegeSetup,
  validateScavOptions,
  validateScavLayout,
  applyRtdRules,
  validateRtdConfig,
  rtdTitle,
  applyGlasswakeRules,
  validateGlasswakeConfig,
  ORDER_SIDE,
  LAST_TOLL_TITLE,
  lastTollMap,
  applyLastTollRules,
  validateLastTollConfig,
} from './scenarioRules.js';
import { MOBA_BLUE_HOST_COLOR, cloneMobaLockedAllyTeams } from './mobaRules.js';
import { applyTdRules, requireTdVersusBuiltInUnits, cloneTdLockedAllyTeams } from './tdRules.js';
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
import { generateDefaultStartBox, normalizeAllyTeamsInput, syncFfaAllyTeams } from './startBoxes.js';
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
  const isMoba = gameMode === 'moba';
  const isTd = gameMode === 'td';
  const isRtd = gameMode === 'rtd';
  const isSiege = gameMode === 'siege';
  const isGlasswake = gameMode === 'glasswake';
  const isLastToll = gameMode === 'lasttoll';
  const isScav = gameMode === 'scav';
  if (isScav) validateScavLayout(options);
  if (isSiege) validateSiegeSetup(options);

  const engineVersion =
    typeof options.engineVersion === 'string'
      ? options.engineVersion.trim()
      : '';
  const gameType =
    typeof options.gameType === 'string' ? options.gameType.trim() : '';
  const rawModOptions = options.modOptions
    ? validateOptionMap(options.modOptions, 'modOptions')
    : {};
  const modOptions = isMoba
    ? {
        ...MOBA_DEFAULT_MOD_OPTIONS,
        ...rawModOptions,
        deathmode: 'neverend',
        moba_mode: '1',
      }
    : isTd
      ? { ...TD_DEFAULT_MOD_OPTIONS, ...rawModOptions }
      : isScav
        ? validateScavOptions(rawModOptions)
        : isSiege
          ? normalizeSiegeOptions(rawModOptions)
          : rawModOptions;
  if (isRtd) {
    validateRtdConfig(options);
    applyRtdRules(modOptions);
  } else if (isLastToll) {
    applyLastTollRules(modOptions);
    validateLastTollConfig(options, modOptions.lt_mission);
  } else if (isGlasswake) {
    validateGlasswakeConfig(options);
    applyGlasswakeRules(modOptions);
  } else if (isTd) {
    modOptions.td_prep_seconds = rawModOptions.td_prep_seconds ?? tdPrepSecondsDefault(modOptions.td_variant);
    applyTdRules(modOptions, rawModOptions);
  }
  const tdMap = tdMapForLayout(modOptions.td_layout);
  if (isTd && modOptions.td_variant === 'versus' && (
    options.mapName !== tdMap.name ||
    (options.mapFileName !== undefined && options.mapFileName !== tdMap.fileName) ||
    options.isFfa === true
  )) {
    throw new RoomError('TD_LOCKED', `Tower Defense Versus requires ${tdMap.name} with allied defenders`, 400);
  }
  const mapName = isMoba
    ? MOBA_MAP_NAME
    : isTd
      ? tdMap.name
      : typeof options.mapName === 'string'
        ? options.mapName.trim()
        : '';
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

  const startPosType: StartPosType =
    isLastToll ? 3 : isMoba || isTd || isRtd
      ? 0
      : options.startPosType !== undefined
        ? validateStartPosType(options.startPosType)
        : 2;

  if (options.isFfa !== undefined && typeof options.isFfa !== 'boolean') {
    throw new RoomError(
      'INVALID_CUSTOM_CONFIG',
      'isFfa must be a boolean',
      400,
    );
  }
  const isFfa = isMoba || isTd ? false : Boolean(options.isFfa);

  const allyTeams = isMoba
    ? cloneMobaLockedAllyTeams()
    : isTd
      ? cloneTdLockedAllyTeams(modOptions.td_variant === 'versus')
      : isLastToll
        ? [{ allyTeamId: 0, name: ORDER_SIDE, startBox: { left: 0, top: 0, right: 1, bottom: 1 } }]
      : isGlasswake || isRtd
        ? [{ allyTeamId: 0, name: isRtd ? 'Attackers' : 'Defenders', startBox: { left: 0.2, top: 0.2, right: 0.8, bottom: 0.8 } }]
        : isSiege
          ? [{ allyTeamId: 0, name: 'Defenders', startBox: generateDefaultStartBox(0, 2) }]
          : normalizeAllyTeamsInput(options.allyTeams, gameMode);
  const mapOptions = options.mapOptions
    ? validateOptionMap(options.mapOptions, 'mapOptions')
    : {};
  const enabledCustomUnits = isLastToll ? [LAST_TOLL_COMMANDER_ID]
    : options.enabledCustomUnits !== undefined
      ? sanitizeEnabledCustomUnits(options.enabledCustomUnits)
      : undefined;
  if (isTd && modOptions.td_variant === 'versus') requireTdVersusBuiltInUnits(enabledCustomUnits);

  let tierStart: TierStartConfig | undefined;
  if (options.tierStart !== undefined && options.tierStart !== null) {
    if (isMoba) {
      throw new RoomError(
        'MOBA_LOCKED',
        'Tier Start is not supported in MOBA mode',
        400,
      );
    }
    if (isTd) {
      throw new RoomError(
        'TD_LOCKED',
        'Tier Start is not supported in Tower Defense mode',
        400,
      );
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
      : isMoba
        ? "Summoner's Rift MOBA"
        : isTd
          ? `Tower Defense (${modOptions.td_variant === 'versus' ? 'Versus' : 'Co-op'})`
          : isScav
            ? 'Scavenger Siege'
            : isSiege
              ? 'Hell Raptors'
              : isLastToll ? LAST_TOLL_TITLE
              : isRtd ? rtdTitle(modOptions)
              : isGlasswake ? 'Glasswake (Co-op)' : `${hostDisplayName}'s Custom Lobby`;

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
    faction: isLastToll ? ORDER_SIDE : 'Armada',
    rgbColor: isMoba
      ? [...MOBA_BLUE_HOST_COLOR]
      : [...BAR_COLOR_PALETTE[0]],
    handicap: 0,
  };

  const mapFileName = isMoba
    ? MOBA_MAP_FILE_NAME
    : isRtd ? TD_MAP_FILE_NAME
    : isLastToll ? lastTollMap(modOptions.lt_mission).fileName
    : isTd
      ? tdMap.fileName
      : typeof options.mapFileName === 'string' && options.mapFileName.trim()
        ? options.mapFileName.trim()
        : undefined;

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
      : isGlasswake || isScav || isSiege || isRtd || isLastToll ? null : 0,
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
  if (isScav) addScavengerOpponent(room);
  if (customLobby.isFfa) syncFfaAllyTeams(room);
  return { room, hostMemberId, hostToken };
}
