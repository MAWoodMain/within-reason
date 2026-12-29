import crypto from 'node:crypto';

import {
  campaignAllows,
  campaignForMode,
  campaignUnlocked,
  type CampaignDefinition,
  CUSTOM_GAME_MODES,
  enabledFactions,
  isFactionCommander,
  GLASSWAKE_DIFFICULTIES,
  GLASSWAKE_MAX_PLAYERS,
  GLASSWAKE_WAVES,
  LAST_TOLL_COMMANDER_ID,
  LAST_TOLL_MAPS,
  LAST_TOLL_MAX_PLAYERS,
  LAST_TOLL_MISSIONS,
  LAST_TOLL_STARTS,
  RTD_DIFFICULTIES,
  RTD_LENGTHS,
  RTD_MAP_NAME,
  RTD_MAX_PLAYERS,
  RTD_STYLES,
  isCustomGameMode,
  type AiKind,
  type CustomAllyTeamConfig,
  type CustomGameMode,
  type CustomLobbyConfig,
  type FactionChoice,
  type LastCompletedMatchSummary,
  type LaunchPayload,
  type LobbyChatMessage,
  type MatchStatus,
  type MatchTelemetry,
  type MobaLaneRole,
  type MutatorArchiveSpec,
  type PublicRoomStatus,
  type PublicRoomSummary,
  type ResumeAIWorkerConfigJson,
  type ResumeConfigJson,
  type ResumeSlotConfigJson,
  type RoomMember,
  type RoomMode,
  type RoomState,
  type SlotAssignment,
  type StartBoxPoint,
  type StartBoxRect,
  type StartPosType,
  normalizeScavOptions,
  normalizeSiegeOptions,
  parseTdCsvList,
  siegeModOptions,
  SIEGE_MODE_PACK_ID,
  TIER_START_ECO_SCALE_MAX,
  TIER_START_ECO_SCALE_MIN,
  TIER_START_REQUIRED_T4_UNITS,
  tdMapForLayout,
  TD_BUILTIN_TOWERS,
  TD_DEFAULT_MOD_OPTIONS,
  tdPrepSecondsDefault,
  TD_MAP_FILE_NAME,
  TD_MAP_NAME,
  TD_MODE_PACK_ID,
  TD_VERSUS_LOCKED_OPTIONS,
  TD_VERSUS_MAX_PLAYERS,
  TD_VERSUS_MAX_UNITS,
  TD_VERSUS_MIN_PLAYERS,
  type TierStartBranch,
  type TierStartConfig,
  type TierStartTier,
} from '@within-reason/shared';

import { InvalidReplayError, type ParsedReplay } from '../analyzer/sdfzParser.js';
import { analyzeAtFrame } from '../analyzer/timeline.js';
import type { CustomMatchWorkerSpec } from '../orchestrator/matchRunner.js';
import {
  type CustomScriptAiSpec,
  type CustomScriptPlayerSpec,
  type CustomScriptTeamSpec,
  type GenerateCustomScriptInput,
  sanitizeScriptPlayerName,
  sanitizeTdfValue,
} from '../orchestrator/scriptGenerator.js';
import { buildTdTweakDefs } from './tdTweakDefs.js';

export const DEFAULT_HOST_PORT = 8452;
export const DEFAULT_MAX_AIS_PER_WORKER = 24;
export const DEFAULT_HOST_DISCONNECT_GRACE_MS = 60_000;
const AFK_TIMEOUT_MS = 30 * 60_000;
const AFK_WARNING_MS = 5 * 60_000;
export const DEFAULT_LOBBY_IDLE_TIMEOUT_MS = 15 * 60_000;
export const DEFAULT_ROOM_ACCESS_MAX_AGE_MS = 24 * 60 * 60_000;
export const GLASSWAKE_MAP_NAME = 'Comet Catcher Remake 1.8';
export const TIER_START_LOCKED_MODES: Partial<Record<CustomGameMode, string>> = {
  moba: 'MOBA',
  td: 'Tower Defense',
  rtd: 'Reverse Tower Defense',
  glasswake: 'Glasswake',
  lasttoll: 'The Forty-First Answer',
  siege: 'Hell Raptors',
};
export const MOBA_MAP_NAME = 'Rifted_V2';
export const MOBA_MAP_FILE_NAME = 'rifted_v2.sd7';
export const MOBA_MODE_PACK_ID = 'moba-rift';
export const MOBA_MAX_PLAYERS_PER_SIDE = 5;
export const MOBA_DEFAULT_MOD_OPTIONS: Readonly<Record<string, string>> = {
  deathmode: 'neverend',
  moba_mode: '1',
  startmetal: '500',
  startenergy: '1500',
  moba_wave_interval: '30',
  moba_respawn_scale: '1.0',
  moba_tower_scale: '1.0',
  moba_buff_duration: '120',
  moba_commander_mode: 'standard',
  moba_inhib_respawn: '300',
  moba_turret_plating: '1',
  moba_passive_metal: '2',
};
const MOBA_BLUE_HOST_COLOR: readonly [number, number, number] = [
  0.18, 0.56, 0.98,
];
const MOBA_LOCKED_ALLY_TEAMS: readonly CustomAllyTeamConfig[] = [
  {
    allyTeamId: 0,
    name: 'Blue Side',
    startBox: { left: 0, top: 0.75, right: 0.25, bottom: 1 },
  },
  {
    allyTeamId: 1,
    name: 'Red Side',
    startBox: { left: 0.75, top: 0, right: 1, bottom: 0.25 },
  },
];
export { SIEGE_MODE_PACK_ID, TD_DEFAULT_MOD_OPTIONS, TD_MAP_FILE_NAME, TD_MAP_NAME, TD_MODE_PACK_ID };
export { SCAV_DEFAULT_MOD_OPTIONS, SCAV_MODE_PACK_ID } from '@within-reason/shared';

const SIEGE_BOT_ERROR = 'Hell Raptors adds the Raptor opponent automatically and does not allow other bots';

function validateSiegeSetup(config: {
  isFfa?: boolean;
  startPosType?: StartPosType;
  allyTeams?: CustomAllyTeamConfig[];
  startBoxPresetIndex?: number | null;
  startBoxesSetEncoded?: string | null;
  tierStart?: TierStartConfig | null;
  enabledCustomUnits?: string[] | null;
}): void {
  if (
    config.isFfa ||
    config.allyTeams !== undefined ||
    config.startBoxPresetIndex != null ||
    config.startBoxesSetEncoded != null ||
    (config.startPosType !== undefined && config.startPosType !== 2)
  ) {
    throw new RoomError('SIEGE_LOCKED', 'All Hell Raptors players start together in the west', 400);
  }
  if (config.tierStart != null || config.enabledCustomUnits?.some(id => !isFactionCommander(id))) {
    throw new RoomError('SIEGE_LOCKED', 'Hell Raptors allows extra factions only, without Tier Start or separate custom units', 400);
  }
}

const SCAV_AI_NAME = 'ScavengersAI';

function validateScavOptions(options: Record<string, string>): Record<string, string> {
  try {
    return normalizeScavOptions(options);
  } catch (err) {
    throw new RoomError('SCAV_LOCKED', err instanceof Error ? err.message : 'Invalid Scavenger Siege settings');
  }
}

function validateScavLayout(layout: {
  isFfa?: boolean;
  startPosType?: StartPosType;
  startBoxPresetIndex?: number | null;
  allyTeams?: CustomAllyTeamConfig[];
}): void {
  if (
    layout.isFfa ||
    (layout.startPosType !== undefined && layout.startPosType !== 2) ||
    (layout.allyTeams !== undefined && (!Array.isArray(layout.allyTeams) || layout.allyTeams.length !== 2))
  ) {
    throw new RoomError('SCAV_LOCKED', 'Scavenger Siege requires two start boxes for Defenders and Scavengers');
  }
  const index = layout.startBoxPresetIndex;
  if (index != null && (!Number.isInteger(index) || index < 0)) {
    throw new RoomError('INVALID_CUSTOM_CONFIG', 'startBoxPresetIndex must be null or a non-negative integer');
  }
}

function requireEditableSlot(custom: CustomLobbyConfig, slot: SlotAssignment): void {
  if (custom.gameMode === 'scav' && slot.mode === 'ai') {
    throw new RoomError('SCAV_LOCKED', 'Scavenger Siege controls the Scavengers AI slot');
  }
}

const TD_LOCKED_ALLY_TEAMS: readonly CustomAllyTeamConfig[] = [
  {
    allyTeamId: 0,
    name: 'Defenders (Co-op)',
    startBox: { left: 0.2, top: 0.2, right: 0.8, bottom: 0.8 },
  },
];

const RTD_LOCKED_OPTIONS = {
  rtd_mode: '1',
  deathmode: 'neverend',
  globallos: '1',
  draft_mode: 'disabled',
  quick_start: 'disabled',
};

function applyRtdRules(options: Record<string, string>): void {
  const choices: Record<string, readonly string[]> = {
    rtd_style: RTD_STYLES,
    rtd_difficulty: RTD_DIFFICULTIES,
    rtd_length: RTD_LENGTHS,
  };
  options.rtd_style ??= 'coop';
  options.rtd_difficulty ??= 'normal';
  options.rtd_length ??= '6';
  for (const [key, value] of Object.entries(options)) {
    if (Object.hasOwn(RTD_LOCKED_OPTIONS, key)) continue;
    if (!Object.hasOwn(choices, key) || !choices[key].includes(value)) {
      throw new RoomError('RTD_LOCKED', `Invalid Reverse Tower Defense setting: ${key}`);
    }
  }
  Object.assign(options, RTD_LOCKED_OPTIONS);
}

function validateRtdConfig(config: {
  isFfa?: boolean;
  tierStart?: TierStartConfig | null;
  enabledCustomUnits?: string[] | null;
  mapName?: string;
  mapFileName?: string;
  mapOptions?: Record<string, string>;
  allyTeams?: CustomAllyTeamConfig[];
  startPosType?: StartPosType;
  startBoxesSetEncoded?: string | null;
  startBoxPresetIndex?: number | null;
}): void {
  if (
    config.isFfa || config.tierStart != null || config.enabledCustomUnits?.length ||
    config.allyTeams !== undefined || config.startBoxesSetEncoded || config.startBoxPresetIndex != null ||
    (config.startPosType !== undefined && config.startPosType !== 0) ||
    (config.mapName !== undefined && config.mapName !== RTD_MAP_NAME) ||
    (config.mapFileName !== undefined && config.mapFileName !== TD_MAP_FILE_NAME) ||
    (config.mapOptions && Object.keys(config.mapOptions).length)
  ) {
    throw new RoomError('RTD_LOCKED', `Reverse Tower Defense uses a fixed roster and arena on ${RTD_MAP_NAME}`);
  }
}

function rtdTitle(options: Record<string, string>): string {
  return `Reverse Tower Defense (${options.rtd_style === 'versus' ? 'Versus' : 'Co-op'})`;
}

const GLASSWAKE_LOCKED_OPTIONS = {
  gw_enabled: '1',
  deathmode: 'neverend', // Only the synced director decides victory or defeat.
  draft_mode: 'disabled',
  quick_start: 'disabled',
};

function applyGlasswakeRules(options: Record<string, string>): void {
  for (const key of Object.keys(options)) {
    if (key !== 'gw_waves' && key !== 'gw_difficulty' && !Object.hasOwn(GLASSWAKE_LOCKED_OPTIONS, key)) {
      throw new RoomError('GLASSWAKE_LOCKED', 'Glasswake only supports wave count and difficulty settings');
    }
  }
  options.gw_waves ??= '10';
  options.gw_difficulty ??= 'surge';
  if (!GLASSWAKE_WAVES.some((count) => count === options.gw_waves)) {
    throw new RoomError('GLASSWAKE_LOCKED', `Choose a Glasswake wave count of ${GLASSWAKE_WAVES.join(', ')}`);
  }
  if (!GLASSWAKE_DIFFICULTIES.some((level) => level === options.gw_difficulty)) {
    throw new RoomError('GLASSWAKE_LOCKED', `Choose a Glasswake difficulty of ${GLASSWAKE_DIFFICULTIES.join(', ')}`);
  }
  Object.assign(options, GLASSWAKE_LOCKED_OPTIONS);
}

function validateGlasswakeConfig(config: {
  isFfa?: boolean;
  tierStart?: TierStartConfig | null;
  enabledCustomUnits?: string[] | null;
  allyTeams?: CustomAllyTeamConfig[];
  startPosType?: StartPosType;
  startBoxesSetEncoded?: string | null;
  startBoxPresetIndex?: number | null;
}): void {
  if (config.tierStart != null || config.enabledCustomUnits?.some(id => !isFactionCommander(id))) {
    throw new RoomError('GLASSWAKE_LOCKED', 'Glasswake allows extra factions only, without Tier Start or separate custom units');
  }
  if (
    config.isFfa ||
    config.allyTeams !== undefined ||
    config.startBoxesSetEncoded ||
    config.startBoxPresetIndex != null ||
    (config.startPosType !== undefined && config.startPosType !== 2)
  ) {
    throw new RoomError('GLASSWAKE_LOCKED', 'Glasswake defenders choose starting positions together in the central zone');
  }
}

const ORDER_SIDE = 'The Order of the Last Toll';
const LAST_TOLL_TITLE = 'The Forty-First Answer';
const LAST_TOLL_LOCKED_OPTIONS = {
  lt_enabled: '1',
  deathmode: 'neverend',
  draft_mode: 'disabled',
  quick_start: 'disabled',
};

export function lastTollMap(mission: unknown = '1') {
  const index = LAST_TOLL_MISSIONS.findIndex(id => id === mission);
  if (index < 0) throw new RoomError('LASTTOLL_LOCKED', 'Choose a campaign mission from 1 to 9');
  return LAST_TOLL_MAPS[index];
}

function applyLastTollRules(options: Record<string, string>): void {
  for (const key of Object.keys(options)) {
    if (key !== 'lt_mission' && !Object.hasOwn(LAST_TOLL_LOCKED_OPTIONS, key)) {
      throw new RoomError('LASTTOLL_LOCKED', 'Campaign rules are set by the selected mission');
    }
  }
  options.lt_mission ??= '1';
  lastTollMap(options.lt_mission);
  Object.assign(options, LAST_TOLL_LOCKED_OPTIONS);
}

function validateLastTollConfig(config: {
  isFfa?: boolean;
  tierStart?: TierStartConfig | null;
  enabledCustomUnits?: string[] | null;
  mapName?: string;
  mapFileName?: string;
  mapOptions?: Record<string, string>;
  allyTeams?: CustomAllyTeamConfig[];
  startPosType?: StartPosType;
  startBoxesSetEncoded?: string | null;
  startBoxPresetIndex?: number | null;
}, mission: string): void {
  const map = lastTollMap(mission);
  if (
    config.isFfa || config.tierStart != null || config.allyTeams !== undefined ||
    config.startBoxesSetEncoded || config.startBoxPresetIndex != null ||
    (config.startPosType !== undefined && config.startPosType !== 3) ||
    (config.mapName !== undefined && config.mapName !== map.name) ||
    (config.mapFileName !== undefined && config.mapFileName !== map.fileName) ||
    (config.mapOptions && Object.keys(config.mapOptions).length) ||
    (config.enabledCustomUnits != null && (!Array.isArray(config.enabledCustomUnits) ||
      config.enabledCustomUnits.some(id => id !== LAST_TOLL_COMMANDER_ID)))
  ) {
    throw new RoomError('LASTTOLL_LOCKED', `This mission requires the Order on ${map.name} with fixed starting positions`);
  }
}

function requireScenarioSeat(custom: CustomLobbyConfig, slots: SlotAssignment[]): void {
  if (custom.gameMode === 'lasttoll' && countNonSpectatorSlotsOnTeam(slots, 0) >= LAST_TOLL_MAX_PLAYERS) {
    throw new RoomError('TEAM_FULL', 'Both campaign commander slots are occupied');
  }
  if (custom.gameMode === 'rtd' && countNonSpectatorSlotsOnTeam(slots, 0) >= RTD_MAX_PLAYERS) {
    throw new RoomError('TEAM_FULL', 'All Reverse Tower Defense slots are occupied');
  }
  if (custom.gameMode === 'glasswake' && countNonSpectatorSlotsOnTeam(slots, 0) >= GLASSWAKE_MAX_PLAYERS) {
    throw new RoomError('TEAM_FULL', 'All Glasswake defender slots are occupied');
  }
}

function isTdVersus(lobby: CustomLobbyConfig): boolean {
  return lobby.gameMode === 'td' && lobby.modOptions.td_variant === 'versus';
}

function preservesPlayerNumbers(lobby: CustomLobbyConfig): boolean {
  return isTdVersus(lobby) || lobby.gameMode === 'rtd' || lobby.gameMode === 'lasttoll';
}

function applyTdRules(
  options: Record<string, string>,
  explicit: Readonly<Record<string, string | null>>,
): void {
  for (const key of Object.keys(options)) {
    if (key !== key.toLowerCase() && /^(td_|deathmode$|globallos$)/i.test(key)) {
      throw new RoomError('TD_LOCKED', `Use lowercase for ${key}`, 400);
    }
  }
  if (options.td_variant !== undefined && options.td_variant !== 'coop' && options.td_variant !== 'versus') {
    throw new RoomError('TD_LOCKED', 'Tower Defense variant must be Co-op or Versus', 400);
  }
  options.td_variant ??= 'coop';
  if (options.td_tower_evolutions !== undefined && !['0', '1'].includes(options.td_tower_evolutions)) {
    throw new RoomError('INVALID_MOD_OPTION', 'Tower evolutions must be on (1) or off (0)', 400);
  }
  options.td_sabotage = options.td_variant === 'versus' && options.td_sabotage === '1' ? '1' : '0';
  options.deathmode = 'neverend';
  options.td_mode = '1';
  options.globallos = '1';
  delete options.td_team_lanes;

  if (options.td_variant === 'versus') {
    for (const [key, value] of Object.entries(TD_VERSUS_LOCKED_OPTIONS)) {
      if (explicit[key] != null && explicit[key] !== value) {
        throw new RoomError('TD_LOCKED', `Tower Defense Versus requires ${value} for ${key}`, 400);
      }
      options[key] = value;
    }
    const builtinTowerIds = TD_BUILTIN_TOWERS.map((tower) => tower.id);
    if (parseTdCsvList(options.td_enabled_towers, builtinTowerIds).some((id) => !builtinTowerIds.includes(id)) ||
        Object.keys(options).some((key) => /^tweak(?:defs|units)/i.test(key))) {
      throw new RoomError('TD_LOCKED', 'Tower Defense Versus uses built-in units and unit settings', 400);
    }
  } else if (options.td_layout === 'versus') {
    if (explicit.td_layout === 'versus') {
      throw new RoomError('TD_LOCKED', 'Versus Lanes requires the Versus variant', 400);
    }
    options.td_layout = TD_DEFAULT_MOD_OPTIONS.td_layout;
  }
}

function requireTdVersusBuiltInUnits(unitIds: readonly string[] | undefined): void {
  if (unitIds?.length) {
    throw new RoomError('TD_LOCKED', 'Disable custom units to play Tower Defense Versus', 400);
  }
}

function validateTdVersusSeats(slots: readonly SlotAssignment[], launching = false): void {
  const humans = slots.filter((slot) => slot.mode === 'human' && slot.claimedByMemberId !== null);
  if (humans.length > TD_VERSUS_MAX_PLAYERS || (launching && humans.length < TD_VERSUS_MIN_PLAYERS)) {
    throw new RoomError('TD_VERSUS_PLAYER_COUNT', `Tower Defense Versus requires ${TD_VERSUS_MIN_PLAYERS}–${TD_VERSUS_MAX_PLAYERS} active players`, 400);
  }
  if (slots.some((slot) => slot.mode === 'ai' || (slot.mode === 'human' && (slot.handicap ?? 0) !== 0))) {
    throw new RoomError('TD_LOCKED', 'Tower Defense Versus requires human defenders with zero resource bonus', 400);
  }
}
const MAX_VALID_PLAYER_NUM = 254; // 255 is SERVER_PLAYER in RecoilEngine
const TDF_CONTROL_CHARS_RE = /[\r\n\0{};=[\]]/;
const TDF_VALUE_FORBIDDEN_RE = /[\r\n\0{};]/;
const MOD_OPTION_KEY_RE = /^[a-zA-Z0-9_]+$/;
const MAX_MOD_OPTIONS_COUNT = 300;
const MAX_MOD_OPTION_VALUE_BYTES = 128 * 1024;
const MAX_CHAT_MESSAGES = 100;
const MAX_CHAT_LENGTH = 500;
const MAX_ROOM_TELEMETRY_LOGS = 30;

export const BAR_COLOR_PALETTE: readonly [number, number, number][] = [
  [0.12, 0.45, 0.95], // Blue
  [0.92, 0.18, 0.18], // Red
  [0.15, 0.78, 0.30], // Green
  [0.96, 0.80, 0.14], // Yellow
  [0.64, 0.28, 0.90], // Purple
  [0.12, 0.82, 0.86], // Cyan
  [0.96, 0.50, 0.12], // Orange
  [0.92, 0.32, 0.68], // Pink
  [0.52, 0.84, 0.18], // Lime
  [0.10, 0.56, 0.52], // Teal
  [0.72, 0.50, 0.28], // Brown
  [0.95, 0.95, 0.95], // White
  [0.95, 0.48, 0.48], // Coral
  [0.45, 0.64, 0.98], // Sky
  [0.78, 0.78, 0.20], // Olive
  [0.58, 0.20, 0.44], // Plum
];

const LUA_AI_SHORT_NAMES = new Set([
  'nullai',
  'raptorsai',
  'scavengersai',
  'simpleai',
  'simpledefenderai',
  'simpleconstructorai',
]);

const VALID_FACTIONS = new Set<FactionChoice>([
  'Armada',
  'Cortex',
  'Legion',
  'Random',
]);

const VALID_MOBA_LANES = new Set<MobaLaneRole>([
  'top',
  'jungle',
  'mid',
  'bot',
  'support',
]);

const VALID_TIER_START_TIERS = new Set<TierStartTier>(['t2', 't3', 't4']);

const VALID_TIER_START_BRANCHES = new Set<TierStartBranch>([
  'auto',
  'bots',
  'vehicles',
  'air',
  'sea',
]);

function cloneMobaLockedAllyTeams(): CustomAllyTeamConfig[] {
  return MOBA_LOCKED_ALLY_TEAMS.map((at) => ({
    allyTeamId: at.allyTeamId,
    name: at.name,
    startBox: { ...at.startBox },
  }));
}

function cloneTdLockedAllyTeams(versus = false): CustomAllyTeamConfig[] {
  return TD_LOCKED_ALLY_TEAMS.map((at) => ({
    allyTeamId: at.allyTeamId,
    name: versus ? 'Versus Defenders' : at.name,
    startBox: { ...at.startBox },
  }));
}

function buildMobaCommanderTweakDefs(isHeroOnly: boolean): string {
  const buildOptionsLines = isHeroOnly
    ? [
        '    ud.buildoptions = { "zzz_moba_ward" }',
        '    ud.canreclaim = false',
        '    ud.canrestore = false',
      ]
    : [
        '    if ud.customparams.moba_class_commander and type(UnitDefs.armcom) == "table" and type(UnitDefs.armcom.buildoptions) == "table" then',
        '      ud.buildoptions = {}',
        '      for i = 1, #UnitDefs.armcom.buildoptions do',
        '        ud.buildoptions[i] = UnitDefs.armcom.buildoptions[i]',
        '      end',
        '    end',
        '    ud.buildoptions = ud.buildoptions or {}',
        '    local hasWard = false',
        '    for i = 1, #ud.buildoptions do',
        '      if ud.buildoptions[i] == "zzz_moba_ward" then hasWard = true; break end',
        '    end',
        '    if not hasWard then',
        '      ud.buildoptions[#ud.buildoptions + 1] = "zzz_moba_ward"',
        '    end',
      ];

  const heroOnlyUnitSweepLines = isHeroOnly
    ? ['    ud.corpse = ""', '    ud.reclaimable = false']
    : [];

  return [
    'for udName, ud in pairs(UnitDefs) do',
    '  if type(ud) == "table" then',
    '    if type(ud.featuredefs) == "table" then',
    '      for _, fd in pairs(ud.featuredefs) do',
    '        if type(fd) == "table" then',
    '          fd.metal = 0',
    '          fd.energy = 0',
    '          fd.reclaimable = false',
    '        end',
    '      end',
    '    end',
    ...heroOnlyUnitSweepLines,
    '  end',
    '  if type(ud) == "table" and type(ud.customparams) == "table" and ud.customparams.iscommander then',
    '    local uname = tostring(udName):lower()',
    '    local lvl = tonumber(uname:match("lvl(%d+)$")) or 1',
    '    if lvl < 1 then lvl = 1 elseif lvl > 10 then lvl = 10 end',
    '    local hpMult = 1.00',
    '    if uname:sub(1, 3) == "cor" then',
    '      hpMult = 1.08',
    '    elseif uname:sub(1, 3) == "leg" then',
    '      hpMult = 1.04',
    '    end',
    '    ud.health = math.floor((2200 + (lvl - 1) * 380 + (lvl - 1) * (lvl - 1) * 5) * hpMult)',
    '    ud.maxdamage = nil',
    '    ud.autoheal = 8 + (lvl - 1) * 2',
    '    ud.builddistance = math.max(tonumber(ud.builddistance) or 128, 380)',
    '    ud.corpse = ""',
    '    ud.explodeas = ""',
    '    ud.selfdestructas = ""',
    '    ud.featuredefs = nil',
    '    ud.reclaimable = false',
    '    ud.canresurrect = false',
    '    ud.cancapture = false',
    '    ud.cloakcost = 0',
    '    ud.cloakcostmoving = 0',
    '    ud.metalmake = 0',
    '    ud.metalstorage = 0',
    '    ud.energystorage = math.max(tonumber(ud.energystorage) or 0, 1000)',
    '    ud.energyupkeep = nil',
    '    ud.energymake = math.max(tonumber(ud.energymake) or 15, 20)',
    '    ud.customparams.evolution_target = nil',
    '    ud.customparams.evolution_condition = nil',
    '    ud.customparams.evolution_timer = nil',
    '    ud.customparams.evolution_power_threshold = nil',
    '    ud.customparams.effigy = nil',
    ...buildOptionsLines,
    '    if type(ud.weapondefs) == "table" then',
    '      local isClassCom = ud.customparams.moba_class_commander ~= nil',
    '      local targetDps = 155 + (lvl - 1) * 35',
    '      local maxAutoRange = 310 + (lvl - 1) * 5',
    '      local totalPrimaryDps = 0',
    '      local primaryWeapons = {}',
    '      for wname, wdef in pairs(ud.weapondefs) do',
    '        if type(wdef) == "table" then',
    '          local wn = tostring(wname):lower()',
    '          local wt = tostring(wdef.weapontype or ""):lower()',
    '          if type(wdef.customparams) == "table" then',
    '            wdef.customparams.overrange_distance = nil',
    '          end',
    '          wdef.craterareaofeffect = 0',
    '          wdef.craterboost = 0',
    '          wdef.cratermult = 0',
    '          if wdef.commandfire == true or wt == "dgun" or wn:find("disintegrator", 1, true) or wn:find("dgun", 1, true) then',
    '            wdef.noexplode = false',
    '            wdef.areaofeffect = 72',
    '            wdef.edgeeffectiveness = 0.55',
    '            wdef.range = 350',
    '            wdef.reloadtime = 22.0',
    '            wdef.energypershot = 400',
    '            wdef.weaponvelocity = 540',
    '            wdef.craterboost = 0',
    '            wdef.cratermult = 0',
    '            if type(wdef.damage) == "table" then',
    '              for dk in pairs(wdef.damage) do',
    '                wdef.damage[dk] = 650',
    '              end',
    '            else',
    '              wdef.damage = { default = 650 }',
    '            end',
    '            wdef.damage.default = 650',
    '            wdef.damage.commanders = 650',
    '          elseif wn:find("empflashbang", 1, true) or wn:find("botcannon", 1, true) or wn:find("longgun", 1, true) or wn:find("repulsor", 1, true) or wn:find("backlauncher", 1, true) or wn:find("rocket", 1, true) or wn:find("missile", 1, true) or (not isClassCom and (wn:find("eyelaser", 1, true) or wn:find("heavycannon", 1, true) or wn:find("railgun", 1, true))) or wt == "starburstlauncher" or wt == "missilelauncher" or wdef.paralyzer == true or wt == "shield" then',
    '            wdef.range = 10',
    '            wdef.reloadtime = 999',
    '            wdef.stockpile = false',
    '            wdef.canattackground = false',
    '            if wt == "shield" or wn:find("repulsor", 1, true) then',
    '              wdef.shieldpower = 0',
    '              wdef.shieldstartingpower = 0',
    '              wdef.shieldpowerregen = 0',
    '            end',
    '            if type(wdef.damage) == "table" then',
    '              for dk in pairs(wdef.damage) do',
    '                wdef.damage[dk] = 0',
    '              end',
    '            else',
    '              wdef.damage = { default = 0 }',
    '            end',
    '            wdef.damage.default = 0',
    '          elseif not wn:find("sea", 1, true) and not wn:find("torpedo", 1, true) and wt ~= "torpedolauncher" then',
    '            local dmg = type(wdef.damage) == "table" and (tonumber(wdef.damage.default) or 0) or 0',
    '            if dmg > 0 then',
    '              wdef.range = math.max(285, math.min(tonumber(wdef.range) or 300, maxAutoRange))',
    '              local burst = math.max(1, tonumber(wdef.burst) or 1)',
    '              local proj = math.max(1, tonumber(wdef.projectiles) or 1)',
    '              local reload = math.max(0.05, tonumber(wdef.reloadtime) or 1.0)',
    '              totalPrimaryDps = totalPrimaryDps + (dmg * burst * proj / reload)',
    '              primaryWeapons[#primaryWeapons + 1] = wdef',
    '            end',
    '          end',
    '        end',
    '      end',
    '      if totalPrimaryDps > 0 then',
    '        local scale = targetDps / totalPrimaryDps',
    '        for i = 1, #primaryWeapons do',
    '          local pw = primaryWeapons[i]',
    '          for dk, dv in pairs(pw.damage) do',
    '            local num = tonumber(dv)',
    '            if num and num > 0 then',
    '              pw.damage[dk] = math.max(1, math.floor(num * scale + 0.5))',
    '            end',
    '          end',
    '        end',
    '      end',
    '    end',
    '  end',
    'end',
  ].join('\n');
}

function validateGameMode(raw: unknown): CustomGameMode {
  if (isCustomGameMode(raw)) {
    return raw;
  }
  throw new RoomError(
    'INVALID_CUSTOM_CONFIG',
    `gameMode must be one of ${CUSTOM_GAME_MODES.join(', ')}`,
    400,
  );
}

export function validateLane(raw: unknown): MobaLaneRole {
  if (typeof raw === 'string' && VALID_MOBA_LANES.has(raw as MobaLaneRole)) {
    return raw as MobaLaneRole;
  }
  throw new RoomError(
    'INVALID_MESSAGE',
    'lane must be one of top, jungle, mid, bot, support',
    400,
  );
}

export function validateStartBranch(raw: unknown): TierStartBranch {
  if (
    typeof raw === 'string' &&
    VALID_TIER_START_BRANCHES.has(raw as TierStartBranch)
  ) {
    return raw as TierStartBranch;
  }
  throw new RoomError(
    'INVALID_MESSAGE',
    'startBranch must be one of auto, bots, vehicles, air, sea',
    400,
  );
}

export function validateTierStartConfig(raw: unknown): TierStartConfig {
  if (!isPlainObject(raw)) {
    throw new RoomError(
      'INVALID_CUSTOM_CONFIG',
      'tierStart must be an object with tier and ecoScale',
      400,
    );
  }
  const tier = typeof raw.tier === 'string' ? raw.tier.trim() : '';
  if (!VALID_TIER_START_TIERS.has(tier as TierStartTier)) {
    throw new RoomError(
      'INVALID_CUSTOM_CONFIG',
      "tierStart.tier must be 't2', 't3', or 't4'",
      400,
    );
  }
  const rawScale = raw.ecoScale;
  if (
    typeof rawScale !== 'number' ||
    !Number.isFinite(rawScale) ||
    rawScale < TIER_START_ECO_SCALE_MIN ||
    rawScale > TIER_START_ECO_SCALE_MAX
  ) {
    throw new RoomError(
      'INVALID_CUSTOM_CONFIG',
      `tierStart.ecoScale must be a number between ${TIER_START_ECO_SCALE_MIN} and ${TIER_START_ECO_SCALE_MAX}`,
      400,
    );
  }
  return {
    tier: tier as TierStartTier,
    ecoScale: Math.round(rawScale * 100) / 100,
  };
}

export function hasAllRequiredT4Units(
  enabledUnits: readonly string[] | undefined,
): boolean {
  const unitSet = new Set(enabledUnits ?? []);
  return TIER_START_REQUIRED_T4_UNITS.every((id) => unitSet.has(id));
}

export function assertT4UnitsEnabled(
  enabledUnits: readonly string[] | undefined,
): void {
  if (!hasAllRequiredT4Units(enabledUnits)) {
    throw new RoomError(
      'TIER_START_MISSING_T4_UNITS',
      'T4 Start requires all 4 T4 economy units to be enabled',
      400,
    );
  }
}

export function assertStartBranchAllowedForTier(
  branch: TierStartBranch | undefined,
  tierStart: TierStartConfig | undefined,
): void {
  if (
    branch === 'sea' &&
    (tierStart?.tier === 't3' || tierStart?.tier === 't4')
  ) {
    throw new RoomError(
      'INVALID_MESSAGE',
      'Sea start branch is only available for T2 Start',
      400,
    );
  }
}

export function resolveNextTierStartConfig(
  prevTierStart: TierStartConfig | undefined,
  patchTierStart: TierStartConfig | null | undefined,
  effectiveEnabledUnits: readonly string[] | undefined,
  enabledUnitsChanged: boolean,
): TierStartConfig | undefined {
  if (patchTierStart === null) {
    return undefined;
  }
  if (patchTierStart !== undefined) {
    const validated = validateTierStartConfig(patchTierStart);
    if (validated.tier === 't4') {
      assertT4UnitsEnabled(effectiveEnabledUnits);
    }
    return validated;
  }
  if (!prevTierStart) {
    return undefined;
  }
  if (
    enabledUnitsChanged &&
    prevTierStart.tier === 't4' &&
    !hasAllRequiredT4Units(effectiveEnabledUnits)
  ) {
    return { ...prevTierStart, tier: 't3' };
  }
  return { ...prevTierStart };
}

function countNonSpectatorSlotsOnTeam(
  slots: SlotAssignment[],
  allyTeamId: number,
  excludeSlot?: SlotAssignment,
): number {
  let count = 0;
  for (const s of slots) {
    if (s === excludeSlot) {
      continue;
    }
    if (s.mode !== 'spectator' && s.allyTeamId === allyTeamId) {
      count += 1;
    }
  }
  return count;
}

function inferAiKindFromShortName(shortName: string): AiKind {
  return LUA_AI_SHORT_NAMES.has(shortName.trim().toLowerCase())
    ? 'lua'
    : 'skirmish';
}

function clampUnit(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, Math.min(1, value));
}

function roundBoxCoord(value: number): number {
  return Math.round(clampUnit(value) * 10_000) / 10_000;
}

const MAX_START_POLY_VERTICES = 64;

function sanitizeStartPoly(raw: unknown): StartBoxPoint[] | undefined {
  if (!Array.isArray(raw)) {
    return undefined;
  }
  const points: StartBoxPoint[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      continue;
    }
    const obj = item as Record<string, unknown>;
    if (
      typeof obj.x !== 'number' ||
      !Number.isFinite(obj.x) ||
      typeof obj.y !== 'number' ||
      !Number.isFinite(obj.y)
    ) {
      continue;
    }
    points.push({
      x: roundBoxCoord(obj.x),
      y: roundBoxCoord(obj.y),
    });
    if (points.length >= MAX_START_POLY_VERTICES) {
      break;
    }
  }
  return points.length >= 3 ? points : undefined;
}

function sanitizeEnabledCustomUnits(raw: unknown): string[] {
  if (!Array.isArray(raw)) {
    throw new RoomError(
      'INVALID_CUSTOM_CONFIG',
      'enabledCustomUnits must be an array of unit ID strings',
      400,
    );
  }
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') {
      continue;
    }
    const trimmed = item.trim();
    if (!trimmed || seen.has(trimmed)) {
      continue;
    }
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result;
}

function normalizeStartBoxRect(raw: unknown): StartBoxRect {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new RoomError(
      'INVALID_START_BOX',
      'Start box must be an object with left, top, right, bottom',
      400,
    );
  }
  const obj = raw as Record<string, unknown>;
  const l = Number(obj.left);
  const t = Number(obj.top);
  const r = Number(obj.right);
  const b = Number(obj.bottom);
  if (
    !Number.isFinite(l) ||
    !Number.isFinite(t) ||
    !Number.isFinite(r) ||
    !Number.isFinite(b)
  ) {
    throw new RoomError(
      'INVALID_START_BOX',
      'Start box coordinates must be finite numbers',
      400,
    );
  }
  let left = roundBoxCoord(Math.min(l, r));
  let right = roundBoxCoord(Math.max(l, r));
  let top = roundBoxCoord(Math.min(t, b));
  let bottom = roundBoxCoord(Math.max(t, b));

  if (right <= left) {
    if (left <= 0.95) {
      right = roundBoxCoord(left + 0.05);
    } else {
      left = roundBoxCoord(right - 0.05);
    }
  }
  if (bottom <= top) {
    if (top <= 0.95) {
      bottom = roundBoxCoord(top + 0.05);
    } else {
      top = roundBoxCoord(bottom - 0.05);
    }
  }
  return { left, top, right, bottom };
}

function generateDefaultStartBox(index: number, count: number): StartBoxRect {
  if (count <= 2) {
    return index === 0
      ? { left: 0, top: 0, right: 0.25, bottom: 1 }
      : { left: 0.75, top: 0, right: 1, bottom: 1 };
  }
  const cols = Math.ceil(Math.sqrt(count));
  const rows = Math.ceil(count / cols);
  const col = index % cols;
  const row = Math.floor(index / cols);
  const cellW = 1 / cols;
  const cellH = 1 / rows;
  const padX = cellW * 0.08;
  const padY = cellH * 0.08;
  return {
    left: roundBoxCoord(col * cellW + padX),
    top: roundBoxCoord(row * cellH + padY),
    right: roundBoxCoord((col + 1) * cellW - padX),
    bottom: roundBoxCoord((row + 1) * cellH - padY),
  };
}

function generateDefaultAllyTeams(count: number): CustomAllyTeamConfig[] {
  const result: CustomAllyTeamConfig[] = [];
  for (let i = 0; i < count; i += 1) {
    result.push({
      allyTeamId: i,
      name: `Team ${i + 1}`,
      startBox: generateDefaultStartBox(i, count),
    });
  }
  return result;
}

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return (
    typeof val === 'object' &&
    val !== null &&
    !Array.isArray(val) &&
    (Object.getPrototypeOf(val) === Object.prototype ||
      Object.getPrototypeOf(val) === null)
  );
}

function validateOptionMap(
  raw: unknown,
  label: string,
): Record<string, string> {
  if (!isPlainObject(raw)) {
    throw new RoomError(
      'INVALID_MESSAGE',
      `${label} must be a plain key-value object`,
      400,
    );
  }
  const entries = Object.entries(raw);
  if (entries.length > MAX_MOD_OPTIONS_COUNT) {
    throw new RoomError(
      'TOO_MANY_MOD_OPTIONS',
      `${label} exceeds maximum of ${MAX_MOD_OPTIONS_COUNT} entries`,
      400,
    );
  }
  const result: Record<string, string> = {};
  for (const [key, val] of entries) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
      throw new RoomError(
        'INVALID_MOD_OPTION',
        `${label} contains reserved property name`,
        400,
      );
    }
    if (!MOD_OPTION_KEY_RE.test(key)) {
      throw new RoomError(
        'INVALID_MOD_OPTION',
        `Invalid ${label} key '${key}': must match ^[a-zA-Z0-9_]+$`,
        400,
      );
    }
    if (typeof val !== 'string') {
      throw new RoomError(
        'INVALID_MOD_OPTION',
        `${label} value for '${key}' must be a string`,
        400,
      );
    }
    if (Buffer.byteLength(val, 'utf8') > MAX_MOD_OPTION_VALUE_BYTES) {
      throw new RoomError(
        'INVALID_MOD_OPTION',
        `${label} value for '${key}' exceeds ${MAX_MOD_OPTION_VALUE_BYTES} bytes`,
        400,
      );
    }
    if (TDF_VALUE_FORBIDDEN_RE.test(val)) {
      throw new RoomError(
        'INVALID_MOD_OPTION',
        `${label} value for '${key}' contains invalid TDF control characters`,
        400,
      );
    }
    result[key] = val;
  }
  return result;
}

function validateStartPosType(raw: unknown): StartPosType {
  if (raw === 0 || raw === 1 || raw === 2 || raw === 3) {
    return raw;
  }
  throw new RoomError(
    'INVALID_MESSAGE',
    'startPosType must be 0, 1, 2, or 3',
    400,
  );
}

function humanFactions(custom: CustomLobbyConfig): ReadonlySet<FactionChoice> {
  if (custom.gameMode === 'lasttoll') return new Set([ORDER_SIDE]);
  // Extra factions are selected in-game. The lobby still accepts stock sides
  // and keeps Legion in sync with the expanded in-game picker.
  if (!enabledFactions(custom).length ||
      ['1', 'true'].includes(custom.modOptions.experimentallegionfaction)) {
    return VALID_FACTIONS;
  }
  const choices = new Set(VALID_FACTIONS);
  choices.delete('Legion');
  return choices;
}

function reconcileHumanFactions(custom: CustomLobbyConfig, slots: readonly SlotAssignment[]): void {
  const choices = humanFactions(custom);
  for (const slot of slots) {
    if (slot.mode === 'human' && slot.faction && !choices.has(slot.faction)) {
      slot.faction = custom.gameMode === 'lasttoll' ? ORDER_SIDE : 'Armada';
    }
  }
}

function validateFaction(
  raw: unknown,
  choices: ReadonlySet<FactionChoice> = VALID_FACTIONS,
): FactionChoice {
  if (typeof raw === 'string' && choices.has(raw as FactionChoice)) {
    return raw as FactionChoice;
  }
  throw new RoomError(
    'INVALID_MESSAGE',
    `faction must be one of ${[...choices].join(', ')}`,
    400,
  );
}

function validateRgbColor(raw: unknown): [number, number, number] {
  if (!Array.isArray(raw) || raw.length !== 3) {
    throw new RoomError(
      'INVALID_MESSAGE',
      'rgbColor must be a [r, g, b] 3-tuple',
      400,
    );
  }
  const r = Number(raw[0]);
  const g = Number(raw[1]);
  const b = Number(raw[2]);
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) {
    throw new RoomError(
      'INVALID_MESSAGE',
      'rgbColor channels must be finite numbers',
      400,
    );
  }
  return [clampUnit(r), clampUnit(g), clampUnit(b)];
}

function pickUnusedPaletteColor(
  slots: SlotAssignment[],
): [number, number, number] {
  for (const paletteColor of BAR_COLOR_PALETTE) {
    const used = slots.some((s) => {
      if (!s.rgbColor) return false;
      return (
        Math.abs(s.rgbColor[0] - paletteColor[0]) < 0.02 &&
        Math.abs(s.rgbColor[1] - paletteColor[1]) < 0.02 &&
        Math.abs(s.rgbColor[2] - paletteColor[2]) < 0.02
      );
    });
    if (!used) {
      return [...paletteColor];
    }
  }
  return [...BAR_COLOR_PALETTE[slots.length % BAR_COLOR_PALETTE.length]];
}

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
    if (
      (aiShortName === undefined ||
        (typeof aiShortName === 'string' &&
          aiShortName.trim().toLowerCase() === 'barb')) &&
      typeof normalized.profile === 'string'
    ) {
      const p = normalized.profile.trim().toLowerCase();
      if (p === 'aggressive') {
        normalized.profile = 'hard_aggressive';
      }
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
  options?: Record<string, string>;
}

interface InternalMember {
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

interface InternalRoom {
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
  hostGraceTimer: ReturnType<typeof setTimeout> | null;
  afkTimer?: ReturnType<typeof setTimeout>;
  afkWarning?: boolean;
  idleTimer: ReturnType<typeof setTimeout> | null;
  idleSince: number | null;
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

function normalizeRoomPasscode(raw: unknown): string {
  if (raw === undefined) {
    return '';
  }
  if (typeof raw !== 'string') {
    throw new RoomError('INVALID_PASSCODE', 'Room passcode must be a string', 400);
  }
  if (raw.length > 128) {
    throw new RoomError('INVALID_PASSCODE', 'Room passcode is too long', 400);
  }
  return raw.trim().length === 0 ? '' : raw;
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
        this.compactCustomSlots(room);
        if (room.customLobby?.isFfa) {
          this.syncFfaAllyTeams(room);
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
            : this.normalizeAllyTeamsInput(options.allyTeams, gameMode);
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

    const validatedInitialBots: Array<{
      allyTeamId: number;
      aiShortName: string;
      aiVersion?: string;
      aiKind: AiKind;
      aiOptions?: Record<string, string>;
      faction: FactionChoice;
      handicap: number;
      lane?: MobaLaneRole;
      startBranch?: TierStartBranch;
    }> = [];
    if (options.initialBots !== undefined) {
      if (!Array.isArray(options.initialBots)) {
        throw new RoomError(
          'INVALID_CUSTOM_CONFIG',
          'bots must be an array of bot slot specs',
          400,
        );
      }
      if (isRtd && options.initialBots.length > 0) {
        throw new RoomError('RTD_LOCKED', 'Reverse Tower Defense does not support player-side AI bots');
      }
      if (isGlasswake && options.initialBots.length > 0) {
        throw new RoomError('GLASSWAKE_LOCKED', 'Glasswake does not support player-side AI bots');
      }
      if (isLastToll && options.initialBots.length > 0) {
        throw new RoomError('LASTTOLL_LOCKED', 'Campaign missions supply their own enemies');
      }
      if (isTd && options.initialBots.length > 0) {
        throw new RoomError(
          'TD_LOCKED',
          'Tower Defense does not support player-side AI bots',
          400,
        );
      }
      if (isSiege && options.initialBots.length > 0) {
        throw new RoomError('SIEGE_LOCKED', SIEGE_BOT_ERROR, 400);
      }
      if (isScav && options.initialBots.length > 0) {
        throw new RoomError('SCAV_LOCKED', 'Scavenger Siege provides its own AI opponent');
      }
      if (1 + options.initialBots.length > MAX_VALID_PLAYER_NUM) {
        throw new RoomError(
          'TOO_MANY_SLOTS',
          `Cannot exceed ${MAX_VALID_PLAYER_NUM} lobby slots`,
          400,
        );
      }
      const mobaTeamCounts = [1, 0]; // Host starts on Blue Side (0)
      for (const rawBot of options.initialBots) {
        if (!isPlainObject(rawBot)) {
          throw new RoomError(
            'INVALID_MESSAGE',
            'Each bot spec must be an object',
            400,
          );
        }
        const allyTeamId = rawBot.allyTeamId;
        if (typeof allyTeamId !== 'number' || !Number.isInteger(allyTeamId)) {
          throw new RoomError(
            'INVALID_ALLY_TEAM',
            'Bot allyTeamId must be an integer',
            400,
          );
        }
        if (isMoba) {
          if (allyTeamId !== 0 && allyTeamId !== 1) {
            throw new RoomError(
              'INVALID_ALLY_TEAM',
              'MOBA mode only allows Blue Side (0) and Red Side (1)',
              400,
            );
          }
          if (mobaTeamCounts[allyTeamId] >= MOBA_MAX_PLAYERS_PER_SIDE) {
            throw new RoomError(
              'TEAM_FULL',
              'MOBA teams are limited to 5 players per side',
              400,
            );
          }
          mobaTeamCounts[allyTeamId] += 1;
        } else if (
          allyTeamId < 0 ||
          (!isFfa && allyTeamId >= allyTeams.length)
        ) {
          throw new RoomError(
            'INVALID_ALLY_TEAM',
            `allyTeamId must be between 0 and ${allyTeams.length - 1}`,
            400,
          );
        }
        const validatedAi = validateAiSlotInputs(
          rawBot.aiShortName,
          rawBot.aiVersion,
          rawBot.aiOptions,
        );
        const aiShortName = validatedAi.aiShortName?.trim() ?? '';
        if (!aiShortName) {
          throw new RoomError(
            'INVALID_MESSAGE',
            'aiShortName must be non-empty',
            400,
          );
        }
        let aiKind: AiKind;
        if (rawBot.aiKind !== undefined) {
          if (rawBot.aiKind !== 'skirmish' && rawBot.aiKind !== 'lua') {
            throw new RoomError(
              'INVALID_MESSAGE',
              'aiKind must be skirmish or lua',
              400,
            );
          }
          aiKind = rawBot.aiKind;
        } else {
          aiKind = inferAiKindFromShortName(aiShortName);
        }
        let aiVersion = validatedAi.aiVersion?.trim();
        if (!aiVersion && aiShortName === 'BARb') {
          aiVersion = 'stable';
        }
        const faction: FactionChoice =
          rawBot.faction !== undefined
            ? validateFaction(rawBot.faction)
            : 'Armada';
        let handicap = 0;
        if (rawBot.handicap !== undefined) {
          if (
            typeof rawBot.handicap !== 'number' ||
            !Number.isFinite(rawBot.handicap)
          ) {
            throw new RoomError(
              'INVALID_MESSAGE',
              'handicap must be a finite number',
              400,
            );
          }
          handicap = Math.max(0, Math.min(100, Math.round(rawBot.handicap)));
        }
        const lane: MobaLaneRole | undefined =
          rawBot.lane !== undefined ? validateLane(rawBot.lane) : undefined;
        const startBranch: TierStartBranch | undefined =
          rawBot.startBranch !== undefined
            ? validateStartBranch(rawBot.startBranch)
            : undefined;
        assertStartBranchAllowedForTier(startBranch, tierStart);
        validatedInitialBots.push({
          allyTeamId,
          aiShortName,
          ...(aiVersion ? { aiVersion } : {}),
          aiKind,
          ...(validatedAi.aiOptions &&
          Object.keys(validatedAi.aiOptions).length > 0
            ? { aiOptions: { ...validatedAi.aiOptions } }
            : {}),
          faction,
          handicap,
          ...(lane !== undefined ? { lane } : {}),
          ...(startBranch !== undefined ? { startBranch } : {}),
        });
      }
    }

    if (isScav) {
      validatedInitialBots.push({
        allyTeamId: 1,
        aiShortName: SCAV_AI_NAME,
        aiKind: 'lua',
        faction: 'Armada',
        handicap: 0,
      });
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

    const room: InternalRoom = {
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

    if (validatedInitialBots.length > 0) {
      for (const bot of validatedInitialBots) {
        const existingSameAiCount = room.slots.filter(
          (s) => s.mode === 'ai' && s.aiShortName === bot.aiShortName,
        ).length;
        const aiDisplayName = `${bot.aiShortName}_${existingSameAiCount + 1}`;
        const tempPlayerNum = room.slots.length;
        room.slots.push({
          playerNum: tempPlayerNum,
          originalName: aiDisplayName,
          teamId: tempPlayerNum,
          allyTeamId: bot.allyTeamId,
          originalStatus: 'active',
          lastCommandFrame: null,
          mode: 'ai',
          claimedByMemberId: null,
          claimedByName: null,
          aiShortName: bot.aiShortName,
          ...(bot.aiVersion ? { aiVersion: bot.aiVersion } : {}),
          ...(bot.aiOptions ? { aiOptions: { ...bot.aiOptions } } : {}),
          aiKind: bot.aiKind,
          aiDisplayName,
          faction: bot.faction,
          rgbColor: pickUnusedPaletteColor(room.slots),
          handicap: bot.handicap,
          ...(bot.lane !== undefined ? { lane: bot.lane } : {}),
          ...(bot.startBranch !== undefined
            ? { startBranch: bot.startBranch }
            : {}),
        });
      }
      this.compactCustomSlots(room);
    }

    if (customLobby.isFfa) {
      this.syncFfaAllyTeams(room);
    }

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
      this.requireHostOrEditor(actor);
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
      const uniqueName = this.ensureUniqueSanitizedName(room, cleanName);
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
          this.compactCustomSlots(room);
          if (custom.isFfa) {
            this.syncFfaAllyTeams(room);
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
      this.compactCustomSlots(room);
      if (custom.isFfa) {
        this.syncFfaAllyTeams(room);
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
      displayName: this.ensureUniqueSanitizedName(room, cleanName),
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
    this.requireHostOrEditor(member);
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
          this.compactCustomSlots(room);
          if (room.customLobby?.isFfa) {
            this.syncFfaAllyTeams(room);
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
      this.compactCustomSlots(room);
      if (room.customLobby?.isFfa) {
        this.syncFfaAllyTeams(room);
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
      this.requireHostOrEditor(member);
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
    this.requireHostOrEditor(member);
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
    this.requireResumeRoom(room);
    const member = this.requireMember(room, hostMemberId);
    this.requireHostOrEditor(member);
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

  updateCustomConfig(
    roomId: string,
    memberId: string,
    patch: {
      title?: string;
      mapName?: string;
      mapFileName?: string;
      gameType?: string;
      startPosType?: StartPosType;
      isFfa?: boolean;
      startBoxPresetIndex?: number | null;
      startBoxesSetEncoded?: string | null;
      allyTeams?: CustomAllyTeamConfig[];
      mapOptions?: Record<string, string>;
      presetName?: string | null;
      mutators?: MutatorArchiveSpec[] | null;
      enabledCustomUnits?: string[] | null;
      tierStart?: TierStartConfig | null;
    },
  ): RoomState {
    const room = this.requireRoom(roomId);
    const custom = this.requireCustomRoom(room);
    const member = this.requireMember(room, memberId);
    this.requireHostOrEditor(member);
    this.requireMutableLobby(room);

    if (custom.gameMode === 'siege') validateSiegeSetup(patch);
    if (custom.gameMode === 'rtd') validateRtdConfig(patch);
    if (custom.gameMode === 'lasttoll') validateLastTollConfig(patch, custom.modOptions.lt_mission);
    if (custom.gameMode === 'glasswake') {
      validateGlasswakeConfig(patch);
    }
    if (custom.gameMode === 'scav') validateScavLayout(patch);

    if (custom.gameMode === 'moba') {
      if (patch.tierStart !== undefined && patch.tierStart !== null) {
        throw new RoomError(
          'MOBA_LOCKED',
          'Tier Start is not supported in MOBA mode',
          400,
        );
      }
      if (
        patch.mapName !== undefined &&
        (typeof patch.mapName !== 'string' ||
          patch.mapName.trim() !== MOBA_MAP_NAME)
      ) {
        throw new RoomError(
          'MOBA_LOCKED',
          `MOBA mode is locked to map ${MOBA_MAP_NAME}`,
          400,
        );
      }
      if (
        patch.mapFileName !== undefined &&
        typeof patch.mapFileName === 'string' &&
        patch.mapFileName.trim() !== '' &&
        patch.mapFileName.trim() !== MOBA_MAP_FILE_NAME
      ) {
        throw new RoomError(
          'MOBA_LOCKED',
          `MOBA mode is locked to map file ${MOBA_MAP_FILE_NAME}`,
          400,
        );
      }
      if (patch.isFfa === true) {
        throw new RoomError(
          'MOBA_LOCKED',
          'MOBA mode cannot be switched to FFA',
          400,
        );
      }
      if (
        patch.allyTeams !== undefined &&
        (!Array.isArray(patch.allyTeams) || patch.allyTeams.length !== 2)
      ) {
        throw new RoomError(
          'MOBA_LOCKED',
          'MOBA mode is locked to 2 teams (Blue vs Red)',
          400,
        );
      }
    }

    if (custom.gameMode === 'td') {
      const tdMap = tdMapForLayout(custom.modOptions.td_layout);
      if (patch.tierStart !== undefined && patch.tierStart !== null) {
        throw new RoomError(
          'TD_LOCKED',
          'Tier Start is not supported in Tower Defense mode',
          400,
        );
      }
      if (
        patch.mapName !== undefined &&
        (typeof patch.mapName !== 'string' ||
          patch.mapName.trim() !== tdMap.name)
      ) {
        throw new RoomError(
          'TD_LOCKED',
          `Tower Defense mode is locked to map ${tdMap.name}`,
          400,
        );
      }
      if (
        patch.mapFileName !== undefined &&
        (typeof patch.mapFileName !== 'string' || patch.mapFileName.trim() !== tdMap.fileName)
      ) {
        throw new RoomError(
          'TD_LOCKED',
          `Tower Defense mode is locked to map file ${tdMap.fileName}`,
          400,
        );
      }
      if (patch.isFfa === true) {
        throw new RoomError(
          'TD_LOCKED',
          'Tower Defense mode cannot be switched to FFA',
          400,
        );
      }
      if (
        patch.allyTeams !== undefined &&
        (!Array.isArray(patch.allyTeams) || patch.allyTeams.length !== 1)
      ) {
        throw new RoomError(
          'TD_LOCKED',
          'Tower Defense mode uses one ally team for defenders',
          400,
        );
      }
    }

    const nextAllyTeams = patch.allyTeams === undefined
      ? undefined
      : custom.gameMode === 'moba'
        ? cloneMobaLockedAllyTeams()
        : custom.gameMode === 'td'
          ? cloneTdLockedAllyTeams(isTdVersus(custom))
          : this.normalizeAllyTeamsInput(patch.allyTeams, custom.gameMode);

    const nextEnabledUnits: string[] | undefined = custom.gameMode === 'lasttoll' ? [LAST_TOLL_COMMANDER_ID]
      : patch.enabledCustomUnits !== undefined
        ? patch.enabledCustomUnits === null
          ? undefined
          : (() => {
              const sanitized = sanitizeEnabledCustomUnits(
                patch.enabledCustomUnits,
              );
              return sanitized.length > 0 ? sanitized : undefined;
            })()
        : custom.enabledCustomUnits;
    if (isTdVersus(custom)) requireTdVersusBuiltInUnits(nextEnabledUnits);

    const nextTierStart =
      TIER_START_LOCKED_MODES[custom.gameMode ?? 'standard']
        ? undefined
        : resolveNextTierStartConfig(
            custom.tierStart,
            patch.tierStart,
            nextEnabledUnits,
            patch.enabledCustomUnits !== undefined,
          );

    if (patch.title !== undefined) {
      if (typeof patch.title !== 'string' || patch.title.trim().length === 0) {
        throw new RoomError(
          'INVALID_CUSTOM_CONFIG',
          'title must be a non-empty string',
          400,
        );
      }
      custom.title = patch.title.trim().slice(0, 100);
      room.title = custom.title;
      room.hasCustomTitle = true;
    }

    if (patch.mapName !== undefined) {
      if (
        typeof patch.mapName !== 'string' ||
        patch.mapName.trim().length === 0 ||
        TDF_VALUE_FORBIDDEN_RE.test(patch.mapName)
      ) {
        throw new RoomError(
          'INVALID_CUSTOM_CONFIG',
          'mapName must be a non-empty valid string',
          400,
        );
      }
      const nextMapName = patch.mapName.trim();
      const mapChanged = nextMapName !== custom.mapName;
      custom.mapName = nextMapName;
      if (mapChanged) {
        if (custom.gameMode === 'scav' && !nextAllyTeams) {
          custom.allyTeams = this.normalizeAllyTeamsInput(undefined, 'scav');
        }
        if ((custom.gameMode === 'siege' || custom.gameMode === 'scav') && patch.mapFileName === undefined) {
          delete custom.mapFileName;
        }
        if (patch.startBoxPresetIndex === undefined) {
          custom.startBoxPresetIndex = null;
        }
        if (patch.startBoxesSetEncoded === undefined) {
          delete custom.startBoxesSetEncoded;
        }
      }
    }

    if (patch.mapFileName !== undefined) {
      if (typeof patch.mapFileName === 'string' && patch.mapFileName.trim()) {
        custom.mapFileName = patch.mapFileName.trim();
      } else {
        delete custom.mapFileName;
      }
    }

    if (patch.gameType !== undefined) {
      if (
        typeof patch.gameType !== 'string' ||
        patch.gameType.trim().length === 0 ||
        TDF_VALUE_FORBIDDEN_RE.test(patch.gameType)
      ) {
        throw new RoomError(
          'INVALID_CUSTOM_CONFIG',
          'gameType must be a non-empty valid string',
          400,
        );
      }
      custom.gameType = patch.gameType.trim();
    }

    if (patch.startPosType !== undefined) {
      custom.startPosType =
        custom.gameMode === 'moba' || custom.gameMode === 'td'
          ? 0
          : validateStartPosType(patch.startPosType);
    }

    if (patch.startBoxPresetIndex !== undefined) {
      if (patch.startBoxPresetIndex === null) {
        custom.startBoxPresetIndex = null;
      } else if (
        typeof patch.startBoxPresetIndex === 'number' &&
        Number.isInteger(patch.startBoxPresetIndex) &&
        patch.startBoxPresetIndex >= 0
      ) {
        custom.startBoxPresetIndex = patch.startBoxPresetIndex;
      } else {
        throw new RoomError(
          'INVALID_CUSTOM_CONFIG',
          'startBoxPresetIndex must be null or a non-negative integer',
          400,
        );
      }
    }

    if (custom.gameMode !== 'scav' && patch.startBoxesSetEncoded !== undefined) {
      if (
        patch.startBoxesSetEncoded === null ||
        patch.startBoxesSetEncoded.trim() === ''
      ) {
        delete custom.startBoxesSetEncoded;
      } else if (
        typeof patch.startBoxesSetEncoded === 'string' &&
        !TDF_VALUE_FORBIDDEN_RE.test(patch.startBoxesSetEncoded)
      ) {
        custom.startBoxesSetEncoded = patch.startBoxesSetEncoded.trim();
      } else {
        throw new RoomError(
          'INVALID_CUSTOM_CONFIG',
          'startBoxesSetEncoded must be null or a valid string',
          400,
        );
      }
    }

    if (nextAllyTeams) {
      custom.allyTeams = nextAllyTeams;
      for (const slot of room.slots) {
        if (
          slot.mode !== 'spectator' &&
          slot.allyTeamId !== null &&
          slot.allyTeamId >= custom.allyTeams.length
        ) {
          slot.allyTeamId = slot.allyTeamId % custom.allyTeams.length;
        }
      }
    }

    if (patch.isFfa !== undefined) {
      if (typeof patch.isFfa !== 'boolean') {
        throw new RoomError(
          'INVALID_CUSTOM_CONFIG',
          'isFfa must be a boolean',
          400,
        );
      }
      const wasFfa = Boolean(custom.isFfa);
      if (patch.isFfa) {
        custom.isFfa = true;
        this.syncFfaAllyTeams(room);
      } else {
        custom.isFfa = false;
        if (wasFfa && patch.allyTeams === undefined) {
          custom.allyTeams = generateDefaultAllyTeams(2);
          delete custom.startBoxesSetEncoded;
          const humanSlots = room.slots.filter((s) => s.mode === 'human');
          const aiSlots = room.slots.filter((s) => s.mode === 'ai');
          humanSlots.forEach((slot, idx) => {
            slot.allyTeamId = idx % 2;
          });
          const offset = humanSlots.length;
          aiSlots.forEach((slot, idx) => {
            slot.allyTeamId = (offset + idx) % 2;
          });
        }
      }
    } else if (custom.isFfa && patch.allyTeams !== undefined) {
      this.syncFfaAllyTeams(room);
    }

    if (patch.mapOptions !== undefined) {
      custom.mapOptions = validateOptionMap(patch.mapOptions, 'mapOptions');
    }

    if (patch.presetName !== undefined) {
      if (patch.presetName === null || patch.presetName.trim() === '') {
        delete custom.presetName;
      } else if (typeof patch.presetName === 'string') {
        custom.presetName = patch.presetName.trim().slice(0, 120);
      }
    }

    if (patch.mutators !== undefined) {
      if (patch.mutators === null || patch.mutators.length === 0) {
        delete custom.mutators;
      } else {
        custom.mutators = patch.mutators.map((m) => ({ ...m }));
      }
    }

    if (patch.enabledCustomUnits !== undefined) {
      if (nextEnabledUnits && nextEnabledUnits.length > 0) {
        custom.enabledCustomUnits = nextEnabledUnits;
      } else {
        delete custom.enabledCustomUnits;
      }
    }

    if (patch.tierStart !== undefined || patch.enabledCustomUnits !== undefined) {
      if (nextTierStart) {
        custom.tierStart = nextTierStart;
      } else {
        delete custom.tierStart;
      }
    }

    reconcileHumanFactions(custom, room.slots);

    if (
      custom.tierStart &&
      (custom.tierStart.tier === 't3' || custom.tierStart.tier === 't4')
    ) {
      for (const slot of room.slots) {
        if (slot.startBranch === 'sea') {
          slot.startBranch = 'auto';
        }
      }
    }

    return this.toRoomState(room);
  }

  setModOptions(
    roomId: string,
    memberId: string,
    updates: Record<string, string | null>,
    replaceAll?: boolean,
    presetName?: string | null,
  ): RoomState {
    const room = this.requireRoom(roomId);
    const custom = this.requireCustomRoom(room);
    const member = this.requireMember(room, memberId);
    this.requireHostOrEditor(member);
    this.requireMutableLobby(room);

    if (!isPlainObject(updates)) {
      throw new RoomError(
        'INVALID_MOD_OPTION',
        'updates must be a plain object',
        400,
      );
    }

    const changedSiegePreset = custom.gameMode === 'siege' &&
      updates.siege_preset !== undefined && updates.siege_preset !== custom.modOptions.siege_preset;
    let next: Record<string, string> = replaceAll || changedSiegePreset
      ? {}
      : { ...custom.modOptions };

    for (const [key, val] of Object.entries(updates)) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
        throw new RoomError(
          'INVALID_MOD_OPTION',
          'modOptions contains reserved property name',
          400,
        );
      }
      if (!MOD_OPTION_KEY_RE.test(key)) {
        throw new RoomError(
          'INVALID_MOD_OPTION',
          `Invalid modOption key '${key}': must match ^[a-zA-Z0-9_]+$`,
          400,
        );
      }
      if (val === null) {
        delete next[key];
      } else if (typeof val === 'string') {
        if (Buffer.byteLength(val, 'utf8') > MAX_MOD_OPTION_VALUE_BYTES) {
          throw new RoomError(
            'INVALID_MOD_OPTION',
            `modOption value for '${key}' exceeds ${MAX_MOD_OPTION_VALUE_BYTES} bytes`,
            400,
          );
        }
        if (TDF_VALUE_FORBIDDEN_RE.test(val)) {
          throw new RoomError(
            'INVALID_MOD_OPTION',
            `modOption value for '${key}' contains invalid TDF control characters`,
            400,
          );
        }
        next[key] = val;
      } else {
        throw new RoomError(
          'INVALID_MOD_OPTION',
          `modOption value for '${key}' must be a string or null`,
          400,
        );
      }
    }

    if (custom.gameMode === 'rtd') {
      applyRtdRules(next);
      if (!room.hasCustomTitle) custom.title = rtdTitle(next);
    } else if (custom.gameMode === 'glasswake') {
      applyGlasswakeRules(next);
    } else if (custom.gameMode === 'lasttoll') {
      applyLastTollRules(next);
    } else if (custom.gameMode === 'moba') {
      next.deathmode = 'neverend';
      next.moba_mode = '1';
    } else if (custom.gameMode === 'td') {
      if (replaceAll && !Object.hasOwn(updates, 'td_variant')) {
        next.td_variant = custom.modOptions.td_variant ?? 'coop';
      }
      if (!Object.hasOwn(updates, 'td_sabotage')) {
        next.td_sabotage = custom.modOptions.td_sabotage ?? '0';
      }
      if (updates.td_prep_seconds == null && next.td_variant !== custom.modOptions.td_variant) {
        next.td_prep_seconds = tdPrepSecondsDefault(next.td_variant);
      }
      applyTdRules(next, updates);
      if (!member.isHost && next.td_sabotage !== (custom.modOptions.td_sabotage ?? '0')) {
        throw new RoomError('FORBIDDEN', 'Only the host can change sabotage', 403);
      }
      if (next.td_variant === 'versus') {
        requireTdVersusBuiltInUnits(custom.enabledCustomUnits);
        validateTdVersusSeats(room.slots);
      }
    } else if (custom.gameMode === 'scav') {
      next = validateScavOptions(next);
    }

    if (Object.keys(next).length > MAX_MOD_OPTIONS_COUNT) {
      throw new RoomError(
        'TOO_MANY_MOD_OPTIONS',
        `Total modOptions exceed maximum of ${MAX_MOD_OPTIONS_COUNT}`,
        400,
      );
    }

    this.requireCampaignMission(room, next, memberId);
    if (custom.gameMode === 'lasttoll') {
      const map = lastTollMap(next.lt_mission);
      if (custom.mapName !== map.name) {
        for (const player of room.members.values()) player.ready = false;
        custom.mapName = map.name;
        custom.mapFileName = map.fileName;
      }
    } else if (custom.gameMode === 'td') {
      const map = tdMapForLayout(next.td_layout);
      custom.mapName = map.name;
      custom.mapFileName = map.fileName;
      if (next.td_variant !== (custom.modOptions.td_variant ?? 'coop')) {
        custom.allyTeams = cloneTdLockedAllyTeams(next.td_variant === 'versus');
        if (!room.hasCustomTitle) {
          custom.title = next.td_variant === 'versus' ? 'Tower Defense (Versus)' : 'Tower Defense (Co-op)';
        }
      }
    }
    custom.modOptions = custom.gameMode === 'siege' ? normalizeSiegeOptions(next) : next;
    reconcileHumanFactions(custom, room.slots);

    if (presetName !== undefined) {
      if (presetName === null || presetName.trim() === '') {
        delete custom.presetName;
      } else if (typeof presetName === 'string') {
        custom.presetName = presetName.trim().slice(0, 120);
      }
    }

    return this.toRoomState(room);
  }

  setAllyTeamCount(
    roomId: string,
    memberId: string,
    count: number,
    startBoxes?: StartBoxRect[],
    startBoxPresetIndex?: number | null,
    startBoxesSetEncoded?: string | null,
  ): RoomState {
    const room = this.requireRoom(roomId);
    const custom = this.requireCustomRoom(room);
    const member = this.requireMember(room, memberId);
    this.requireHostOrEditor(member);
    this.requireMutableLobby(room);

    if (custom.gameMode === 'siege') {
      throw new RoomError('SIEGE_LOCKED', 'Hell Raptors uses one allied team for defenders', 400);
    }
    if (custom.gameMode === 'rtd') {
      throw new RoomError('RTD_LOCKED', 'Reverse Tower Defense assigns teams automatically');
    }
    if (custom.gameMode === 'glasswake') {
      throw new RoomError('GLASSWAKE_LOCKED', 'Glasswake uses one ally team for defenders');
    }
    if (custom.gameMode === 'lasttoll') {
      throw new RoomError('LASTTOLL_LOCKED', 'Campaign commanders fight on the same side');
    }
    if (custom.gameMode === 'moba') {
      throw new RoomError(
        'MOBA_LOCKED',
        'MOBA mode is locked to 2 teams (Blue vs Red)',
        400,
      );
    }
    if (custom.gameMode === 'td') {
      throw new RoomError(
        'TD_LOCKED',
        'Tower Defense mode uses one ally team for defenders',
        400,
      );
    }

    if (custom.gameMode === 'scav') {
      throw new RoomError('SCAV_LOCKED', 'Scavenger Siege requires Defenders and Scavengers');
    }

    if (!Number.isInteger(count) || count < 2 || count > 16) {
      throw new RoomError(
        'INVALID_ALLY_TEAM_COUNT',
        'AllyTeam count must be an integer between 2 and 16',
        400,
      );
    }

    if (startBoxes !== undefined && !Array.isArray(startBoxes)) {
      throw new RoomError(
        'INVALID_START_BOX',
        'startBoxes must be an array of StartBoxRect objects',
        400,
      );
    }

    const nextAllyTeams: CustomAllyTeamConfig[] = [];
    for (let i = 0; i < count; i += 1) {
      const box =
        startBoxes && startBoxes[i] !== undefined
          ? normalizeStartBoxRect(startBoxes[i])
          : generateDefaultStartBox(i, count);
      nextAllyTeams.push({
        allyTeamId: i,
        name: custom.allyTeams[i]?.name ?? `Team ${i + 1}`,
        startBox: box,
      });
    }

    custom.allyTeams = nextAllyTeams;
    for (const slot of room.slots) {
      if (slot.mode !== 'spectator') {
        if (slot.allyTeamId === null || slot.allyTeamId < 0) {
          slot.allyTeamId = 0;
        } else if (slot.allyTeamId >= count) {
          slot.allyTeamId = slot.allyTeamId % count;
        }
      }
    }

    if (startBoxPresetIndex !== undefined) {
      if (startBoxPresetIndex === null) {
        custom.startBoxPresetIndex = null;
      } else if (
        typeof startBoxPresetIndex === 'number' &&
        Number.isInteger(startBoxPresetIndex) &&
        startBoxPresetIndex >= 0
      ) {
        custom.startBoxPresetIndex = startBoxPresetIndex;
      } else {
        throw new RoomError(
          'INVALID_CUSTOM_CONFIG',
          'startBoxPresetIndex must be null or a non-negative integer',
          400,
        );
      }
    }

    if (startBoxesSetEncoded !== undefined) {
      if (
        startBoxesSetEncoded === null ||
        startBoxesSetEncoded.trim() === ''
      ) {
        delete custom.startBoxesSetEncoded;
      } else if (
        typeof startBoxesSetEncoded === 'string' &&
        !TDF_VALUE_FORBIDDEN_RE.test(startBoxesSetEncoded)
      ) {
        custom.startBoxesSetEncoded = startBoxesSetEncoded.trim();
      } else {
        throw new RoomError(
          'INVALID_CUSTOM_CONFIG',
          'startBoxesSetEncoded must be null or a valid string',
          400,
        );
      }
    }

    return this.toRoomState(room);
  }

  addAiSlot(
    roomId: string,
    memberId: string,
    spec: {
      allyTeamId: number;
      aiShortName: string;
      aiVersion?: string;
      aiKind?: AiKind;
      aiOptions?: Record<string, string>;
      faction?: FactionChoice;
      handicap?: number;
      lane?: MobaLaneRole;
      startBranch?: TierStartBranch;
    },
  ): RoomState {
    const room = this.requireRoom(roomId);
    const custom = this.requireCustomRoom(room);
    const member = this.requireMember(room, memberId);
    this.requireHostOrEditor(member);
    this.requireMutableLobby(room);

    if (custom.gameMode === 'siege') {
      throw new RoomError('SIEGE_LOCKED', SIEGE_BOT_ERROR, 400);
    }
    if (custom.gameMode === 'rtd') {
      throw new RoomError('RTD_LOCKED', 'Reverse Tower Defense does not support player-side AI bots');
    }
    if (custom.gameMode === 'glasswake') {
      throw new RoomError('GLASSWAKE_LOCKED', 'Glasswake does not support player-side AI bots');
    }
    if (custom.gameMode === 'lasttoll') {
      throw new RoomError('LASTTOLL_LOCKED', 'Campaign missions supply their own enemies');
    }
    if (custom.gameMode === 'scav') {
      throw new RoomError('SCAV_LOCKED', 'Scavenger Siege provides its own AI opponent');
    }
    if (custom.gameMode === 'td') {
      throw new RoomError(
        'TD_LOCKED',
        'Tower Defense does not support player-side AI bots',
        400,
      );
    }

    if (custom.gameMode === 'moba') {
      if (spec.allyTeamId !== 0 && spec.allyTeamId !== 1) {
        throw new RoomError(
          'INVALID_ALLY_TEAM',
          'MOBA mode only allows Blue Side (0) and Red Side (1)',
          400,
        );
      }
      if (
        countNonSpectatorSlotsOnTeam(room.slots, spec.allyTeamId) >=
        MOBA_MAX_PLAYERS_PER_SIDE
      ) {
        throw new RoomError(
          'TEAM_FULL',
          'MOBA teams are limited to 5 players per side',
          400,
        );
      }
    } else if (
      !Number.isInteger(spec.allyTeamId) ||
      spec.allyTeamId < 0 ||
      (!custom.isFfa && spec.allyTeamId >= custom.allyTeams.length)
    ) {
      throw new RoomError(
        'INVALID_ALLY_TEAM',
        `allyTeamId must be between 0 and ${custom.allyTeams.length - 1}`,
        400,
      );
    }

    const lane: MobaLaneRole | undefined =
      spec.lane !== undefined ? validateLane(spec.lane) : undefined;
    const startBranch: TierStartBranch | undefined =
      spec.startBranch !== undefined
        ? validateStartBranch(spec.startBranch)
        : undefined;
    assertStartBranchAllowedForTier(startBranch, custom.tierStart);

    const validatedAi = validateAiSlotInputs(
      spec.aiShortName,
      spec.aiVersion,
      spec.aiOptions,
    );
    const aiShortName = validatedAi.aiShortName?.trim() ?? '';
    if (!aiShortName) {
      throw new RoomError(
        'INVALID_MESSAGE',
        'aiShortName must be non-empty',
        400,
      );
    }

    let aiKind: AiKind;
    if (spec.aiKind !== undefined) {
      if (spec.aiKind !== 'skirmish' && spec.aiKind !== 'lua') {
        throw new RoomError(
          'INVALID_MESSAGE',
          'aiKind must be skirmish or lua',
          400,
        );
      }
      aiKind = spec.aiKind;
    } else {
      aiKind = inferAiKindFromShortName(aiShortName);
    }

    let aiVersion = validatedAi.aiVersion?.trim();
    if (!aiVersion && aiShortName === 'BARb') {
      aiVersion = 'stable';
    }

    const faction: FactionChoice =
      spec.faction !== undefined ? validateFaction(spec.faction) : 'Armada';
    let handicap = 0;
    if (spec.handicap !== undefined) {
      if (typeof spec.handicap !== 'number' || !Number.isFinite(spec.handicap)) {
        throw new RoomError(
          'INVALID_MESSAGE',
          'handicap must be a finite number',
          400,
        );
      }
      handicap = Math.max(0, Math.min(100, Math.round(spec.handicap)));
    }

    if (room.slots.length >= MAX_VALID_PLAYER_NUM) {
      throw new RoomError(
        'TOO_MANY_SLOTS',
        `Cannot exceed ${MAX_VALID_PLAYER_NUM} lobby slots`,
        400,
      );
    }

    const existingSameAiCount = room.slots.filter(
      (s) => s.mode === 'ai' && s.aiShortName === aiShortName,
    ).length;
    const aiDisplayName = `${aiShortName}_${existingSameAiCount + 1}`;
    const tempPlayerNum = room.slots.length;

    const aiSlot: SlotAssignment = {
      playerNum: tempPlayerNum,
      originalName: aiDisplayName,
      teamId: tempPlayerNum,
      allyTeamId: spec.allyTeamId,
      originalStatus: 'active',
      lastCommandFrame: null,
      mode: 'ai',
      claimedByMemberId: null,
      claimedByName: null,
      aiShortName,
      ...(aiVersion ? { aiVersion } : {}),
      ...(validatedAi.aiOptions && Object.keys(validatedAi.aiOptions).length > 0
        ? { aiOptions: { ...validatedAi.aiOptions } }
        : {}),
      aiKind,
      aiDisplayName,
      faction,
      rgbColor: pickUnusedPaletteColor(room.slots),
      handicap,
      ...(lane !== undefined ? { lane } : {}),
      ...(startBranch !== undefined ? { startBranch } : {}),
    };

    room.slots.push(aiSlot);
    this.compactCustomSlots(room);
    if (custom.isFfa) {
      this.syncFfaAllyTeams(room);
    }
    return this.toRoomState(room);
  }

  removeSlot(roomId: string, memberId: string, playerNum: number): RoomState {
    const room = this.requireRoom(roomId);
    const custom = this.requireCustomRoom(room);
    const member = this.requireMember(room, memberId);
    this.requireHostOrEditor(member);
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
    this.compactCustomSlots(room);
    if (room.customLobby?.isFfa) {
      this.syncFfaAllyTeams(room);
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
        this.requireHostOrEditor(member);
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
        this.compactCustomSlots(room);
        if (custom.isFfa) {
          this.syncFfaAllyTeams(room);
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
    this.compactCustomSlots(room);
    if (custom.isFfa) {
      this.syncFfaAllyTeams(room);
    }
    return this.toRoomState(room);
  }

  updateSlotSettings(
    roomId: string,
    memberId: string,
    patch: {
      playerNum?: number;
      faction?: FactionChoice;
      rgbColor?: [number, number, number];
      handicap?: number;
      aiShortName?: string;
      aiVersion?: string;
      aiKind?: AiKind;
      aiOptions?: Record<string, string>;
      lane?: MobaLaneRole | null;
      startBranch?: TierStartBranch | null;
    },
  ): RoomState {
    const room = this.requireRoom(roomId);
    const custom = this.requireCustomRoom(room);
    const member = this.requireMember(room, memberId);
    this.requireMutableLobby(room);

    let slot: SlotAssignment | undefined;
    if (patch.playerNum !== undefined) {
      slot = room.slots.find((s) => s.playerNum === patch.playerNum);
      if (!slot) {
        throw new RoomError(
          'SLOT_NOT_FOUND',
          `Slot ${patch.playerNum} does not exist`,
          404,
        );
      }
    } else if (member.claimedPlayerNum !== null) {
      slot = room.slots.find((s) => s.playerNum === member.claimedPlayerNum);
    }

    if (!slot) {
      throw new RoomError('SLOT_NOT_FOUND', 'Target slot does not exist', 404);
    }

    const isOwnSlot = slot.claimedByMemberId === memberId;
    if (!isOwnSlot) {
      this.requireHostOrEditor(member);
    }
    requireEditableSlot(custom, slot);

    if (custom.gameMode === 'rtd') {
      throw new RoomError('RTD_LOCKED', 'Reverse Tower Defense assigns player settings automatically');
    }
    if (custom.gameMode === 'lasttoll' && (
      (patch.handicap ?? 0) !== 0 || patch.startBranch != null || patch.lane != null
    )) {
      throw new RoomError('LASTTOLL_LOCKED', 'Campaign missions set starting resources and roles');
    }

    const hasHostOnlyFields =
      patch.handicap !== undefined ||
      patch.aiShortName !== undefined ||
      patch.aiVersion !== undefined ||
      patch.aiKind !== undefined ||
      patch.aiOptions !== undefined;

    if (!member.isHost && !member.isEditor && hasHostOnlyFields) {
      throw new RoomError(
        'FORBIDDEN',
        'Only the host or an editor can modify handicap or AI settings',
        403,
      );
    }

    if (patch.handicap !== undefined && patch.handicap !== 0) {
      if (custom.gameMode === 'siege') {
        throw new RoomError('SIEGE_LOCKED', 'Hell Raptors uses the same income settings for all defenders', 400);
      }
      if (isTdVersus(custom)) {
        throw new RoomError('TD_LOCKED', 'Tower Defense Versus requires zero resource bonus', 400);
      }
    }

    if (patch.faction !== undefined) {
      slot.faction = validateFaction(
        patch.faction,
        slot.mode === 'human' ? humanFactions(custom) : VALID_FACTIONS,
      );
    }

    if (patch.rgbColor !== undefined) {
      slot.rgbColor = validateRgbColor(patch.rgbColor);
    }

    if (patch.handicap !== undefined) {
      if (typeof patch.handicap !== 'number' || !Number.isFinite(patch.handicap)) {
        throw new RoomError(
          'INVALID_MESSAGE',
          'handicap must be a finite number',
          400,
        );
      }
      slot.handicap = Math.max(0, Math.min(100, Math.round(patch.handicap)));
    }

    if (patch.lane !== undefined) {
      if (patch.lane === null) {
        delete slot.lane;
      } else {
        slot.lane = validateLane(patch.lane);
      }
    }

    if (patch.startBranch !== undefined) {
      if (patch.startBranch === null) {
        delete slot.startBranch;
      } else {
        const startBranch = validateStartBranch(patch.startBranch);
        assertStartBranchAllowedForTier(startBranch, custom.tierStart);
        slot.startBranch = startBranch;
      }
    }

    const hasAiPatch =
      patch.aiShortName !== undefined ||
      patch.aiVersion !== undefined ||
      patch.aiKind !== undefined ||
      patch.aiOptions !== undefined;

    if (hasAiPatch) {
      if (slot.mode !== 'ai') {
        throw new RoomError(
          'INVALID_SLOT_MODE',
          'AI settings can only be updated on AI slots',
          400,
        );
      }
      const validatedAi = validateAiSlotInputs(
        patch.aiShortName,
        patch.aiVersion,
        patch.aiOptions,
      );
      if (validatedAi.aiShortName !== undefined) {
        const cleanShort = validatedAi.aiShortName.trim();
        if (!cleanShort) {
          throw new RoomError(
            'INVALID_MESSAGE',
            'aiShortName must be non-empty',
            400,
          );
        }
        slot.aiShortName = cleanShort;
        if (patch.aiKind === undefined) {
          slot.aiKind = inferAiKindFromShortName(cleanShort);
        }
      }
      if (validatedAi.aiVersion !== undefined) {
        const cleanVer = validatedAi.aiVersion.trim();
        if (cleanVer) {
          slot.aiVersion = cleanVer;
        } else {
          delete slot.aiVersion;
        }
      }
      if (patch.aiKind !== undefined) {
        if (patch.aiKind !== 'skirmish' && patch.aiKind !== 'lua') {
          throw new RoomError(
            'INVALID_MESSAGE',
            'aiKind must be skirmish or lua',
            400,
          );
        }
        slot.aiKind = patch.aiKind;
      }
      if (validatedAi.aiOptions !== undefined) {
        if (Object.keys(validatedAi.aiOptions).length > 0) {
          slot.aiOptions = { ...validatedAi.aiOptions };
        } else {
          delete slot.aiOptions;
        }
      }
    }

    return this.toRoomState(room);
  }

  balanceTeams(roomId: string, memberId: string): RoomState {
    const room = this.requireRoom(roomId);
    const custom = this.requireCustomRoom(room);
    const member = this.requireMember(room, memberId);
    this.requireHostOrEditor(member);
    this.requireMutableLobby(room);

    if (custom.gameMode === 'scav') {
      throw new RoomError('SCAV_LOCKED', 'All players defend together in Scavenger Siege');
    }
    if (custom.isFfa) {
      this.syncFfaAllyTeams(room);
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
        this.compactCustomSlots(room);
        if (room.customLobby?.isFfa) this.syncFfaAllyTeams(room);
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
    const custom = this.requireCustomRoom(room);

    this.compactCustomSlots(room);
    reconcileHumanFactions(custom, room.slots);

    const humanAndSpecSlots = room.slots.filter(
      (s) => s.mode === 'human' || s.mode === 'spectator',
    );
    const aiSlots = room.slots.filter((s) => s.mode === 'ai');

    const nonSpecHumanSlots = humanAndSpecSlots.filter(
      (s) => s.mode === 'human',
    );
    const tdVersus = isTdVersus(custom);
    const rtdVersus = custom.gameMode === 'rtd' && custom.modOptions.rtd_style === 'versus';
    if (custom.gameMode === 'lasttoll' && (
      nonSpecHumanSlots.length > LAST_TOLL_MAX_PLAYERS || aiSlots.length ||
      nonSpecHumanSlots.some(slot => slot.allyTeamId !== 0)
    )) {
      throw new RoomError('LASTTOLL_LOCKED', 'Campaign missions require one or two allied commanders');
    }
    this.requireCampaignMission(room, custom.modOptions);
    if (custom.gameMode === 'rtd') {
      const minimum = rtdVersus ? 2 : 1;
      if (nonSpecHumanSlots.length < minimum || nonSpecHumanSlots.length > RTD_MAX_PLAYERS || aiSlots.length) {
        throw new RoomError('RTD_LOCKED', `Reverse Tower Defense needs ${minimum}–${RTD_MAX_PLAYERS} players`);
      }
      if (nonSpecHumanSlots.length > 1 &&
          nonSpecHumanSlots.some(slot => !room.members.get(slot.claimedByMemberId ?? '')?.connected)) {
        throw new RoomError('RTD_DISCONNECTED', 'All Reverse Tower Defense players must be connected to start');
      }
    }
    if (custom.gameMode === 'scav') {
      if (nonSpecHumanSlots.length === 0) {
        throw new RoomError('NO_PARTICIPANTS', 'Scavenger Siege needs at least one defender');
      }
      if (
        nonSpecHumanSlots.some((slot) => slot.allyTeamId !== 0) ||
        aiSlots.length !== 1 || aiSlots[0].allyTeamId !== 1 ||
        aiSlots[0].aiShortName !== SCAV_AI_NAME || aiSlots[0].aiKind !== 'lua'
      ) {
        throw new RoomError('SCAV_LOCKED', 'Scavenger Siege requires defenders against one Scavengers AI');
      }
    }
    if (tdVersus) validateTdVersusSeats(room.slots, true);
    if (
      (tdVersus || custom.gameMode === 'siege' || custom.gameMode === 'lasttoll') &&
      nonSpecHumanSlots.some((slot) => !room.members.get(slot.claimedByMemberId ?? '')?.connected)
    ) {
      if (custom.gameMode === 'lasttoll') {
        throw new RoomError('LASTTOLL_DISCONNECTED', 'All Last Toll players must be connected to start', 400);
      }
      if (custom.gameMode === 'siege') {
        throw new RoomError('SIEGE_DISCONNECTED', 'All Hell Raptors defenders must be connected to start', 400);
      }
      throw new RoomError('TD_VERSUS_DISCONNECTED', 'All Versus defenders must be connected to start', 400);
    }
    if (tdVersus) requireTdVersusBuiltInUnits(custom.enabledCustomUnits);
    if (
      custom.gameMode !== 'td' &&
      nonSpecHumanSlots.length === 0 &&
      aiSlots.length === 0
    ) {
      throw new RoomError(
        'NO_PARTICIPANTS',
        'At least one human player or AI team is required to start',
        400,
      );
    }

    const players: CustomScriptPlayerSpec[] = [];
    const teams: CustomScriptTeamSpec[] = [];
    const customHumanPlayerNums: number[] = [];
    const campaignCommanders = campaignForMode(custom.gameMode) ? new Map<number, string>() : undefined;
    const mobaTeamLanes: Array<{ teamId: number; lane: MobaLaneRole }> = [];
    const standardTeamBranches: Array<{
      teamId: number;
      branch: TierStartBranch;
    }> = [];

    const recordMobaTeamLane = (teamId: number, lane?: MobaLaneRole): void => {
      if (
        custom.gameMode === 'moba' &&
        lane !== undefined &&
        VALID_MOBA_LANES.has(lane)
      ) {
        mobaTeamLanes.push({ teamId, lane });
      }
    };

    const recordStandardTeamBranch = (
      teamId: number,
      startBranch?: TierStartBranch,
    ): void => {
      if (custom.gameMode !== 'moba' && custom.tierStart) {
        let branch: TierStartBranch =
          startBranch !== undefined &&
          VALID_TIER_START_BRANCHES.has(startBranch)
            ? startBranch
            : 'auto';
        if (branch === 'sea' && custom.tierStart.tier !== 't2') {
          branch = 'auto';
        }
        standardTeamBranches.push({ teamId, branch });
      }
    };

    let nextPlayerNum = 0;
    let nextTeamId = 0;
    let tdDefenderTeamCreated = false;

    for (const slot of humanAndSpecSlots) {
      const playerNum = nextPlayerNum;
      nextPlayerNum += 1;

      let password = room.slotPasswords.get(slot.playerNum);
      if (!password) {
        password = crypto.randomBytes(16).toString('hex');
        room.slotPasswords.set(slot.playerNum, password);
      }

      const rawName = slot.claimedByName ?? slot.originalName;
      const name = sanitizeScriptPlayerName(rawName);
      customHumanPlayerNums.push(playerNum);
      if (slot.mode === 'human' && slot.claimedByMemberId) {
        campaignCommanders?.set(playerNum, slot.claimedByMemberId);
      }

      if (slot.mode === 'spectator') {
        players.push({
          playerNum,
          name,
          password,
          spectator: true,
        });
      } else if (custom.gameMode === 'td' && !tdVersus) {
        players.push({
          playerNum,
          name,
          password,
          spectator: false,
          teamId: 0,
        });
        if (!tdDefenderTeamCreated) {
          tdDefenderTeamCreated = true;
          nextTeamId = 1;
          teams.push({
            teamId: 0,
            allyTeamId: 0,
            teamLeader: playerNum,
            rgbColor: slot.rgbColor
              ? ([...slot.rgbColor] as [number, number, number])
              : [...BAR_COLOR_PALETTE[0]],
            side: slot.faction ?? 'Armada',
            handicap: slot.handicap ?? 0,
          });
        }
      } else {
        const teamId = nextTeamId;
        nextTeamId += 1;
        players.push({
          playerNum,
          name,
          password,
          spectator: false,
          teamId,
        });
        teams.push({
          teamId,
          allyTeamId: rtdVersus ? teamId : slot.allyTeamId ?? 0,
          teamLeader: playerNum,
          rgbColor: slot.rgbColor
            ? ([...slot.rgbColor] as [number, number, number])
            : [...BAR_COLOR_PALETTE[teamId % BAR_COLOR_PALETTE.length]],
          side: slot.faction ?? 'Armada',
          handicap: slot.handicap ?? 0,
        });
        recordMobaTeamLane(teamId, slot.lane);
        recordStandardTeamBranch(teamId, slot.startBranch);
      }
    }

    const skirmishAis = aiSlots.filter(
      (s) => (s.aiKind ?? inferAiKindFromShortName(s.aiShortName ?? '')) !== 'lua',
    );
    const luaAis = aiSlots.filter(
      (s) => (s.aiKind ?? inferAiKindFromShortName(s.aiShortName ?? '')) === 'lua',
    );

    const customWorkers: CustomMatchWorkerSpec[] = [];
    const numWorkers =
      skirmishAis.length > 0
        ? Math.ceil(skirmishAis.length / room.maxAIsPerWorker)
        : 0;

    for (let i = 0; i < numWorkers; i += 1) {
      if (nextPlayerNum > MAX_VALID_PLAYER_NUM) {
        throw new RoomError(
          'TOO_MANY_AI_WORKERS',
          `Allocated AI worker playerNum ${nextPlayerNum} exceeds engine max ${MAX_VALID_PLAYER_NUM}`,
          400,
        );
      }
      const workerSpec: CustomMatchWorkerSpec = {
        workerIndex: i,
        playerNum: nextPlayerNum,
        name: `BAR_AI_Worker_${i}`,
        password: crypto.randomBytes(16).toString('hex'),
      };
      nextPlayerNum += 1;
      customWorkers.push(workerSpec);
      players.push({
        playerNum: workerSpec.playerNum,
        name: workerSpec.name,
        password: workerSpec.password,
        spectator: true,
      });
    }

    const ais: CustomScriptAiSpec[] = [];
    let aiIndex = 0;

    skirmishAis.forEach((slot, idx) => {
      const worker = customWorkers[Math.floor(idx / room.maxAIsPerWorker)];
      const teamId = nextTeamId;
      nextTeamId += 1;

      teams.push({
        teamId,
        allyTeamId: slot.allyTeamId ?? 0,
        teamLeader: worker.playerNum,
        rgbColor: slot.rgbColor
          ? ([...slot.rgbColor] as [number, number, number])
          : [...BAR_COLOR_PALETTE[teamId % BAR_COLOR_PALETTE.length]],
        side: slot.faction ?? 'Armada',
        handicap: slot.handicap ?? 0,
      });
      recordMobaTeamLane(teamId, slot.lane);
      recordStandardTeamBranch(teamId, slot.startBranch);

      const shortName = slot.aiShortName ?? 'BARb';
      const aiName = sanitizeTdfValue(
        slot.aiDisplayName ?? `${shortName}_${aiIndex + 1}`,
      ).trim();

      ais.push({
        aiIndex,
        name: aiName || `${shortName}_${aiIndex + 1}`,
        shortName,
        ...(slot.aiVersion ? { version: slot.aiVersion } : {}),
        hostPlayerNum: worker.playerNum,
        teamId,
        ...(slot.aiOptions && Object.keys(slot.aiOptions).length > 0
          ? { options: { ...slot.aiOptions } }
          : {}),
      });
      aiIndex += 1;
    });

    if (luaAis.length > 0) {
      let luaHostPlayerNum: number | undefined =
        players.find((p) => !p.spectator)?.playerNum ??
        customWorkers[0]?.playerNum ??
        players[0]?.playerNum;

      if (luaHostPlayerNum === undefined) {
        if (nextPlayerNum > MAX_VALID_PLAYER_NUM) {
          throw new RoomError(
            'TOO_MANY_AI_WORKERS',
            `Allocated AI worker playerNum ${nextPlayerNum} exceeds engine max ${MAX_VALID_PLAYER_NUM}`,
            400,
          );
        }
        const fallbackWorker: CustomMatchWorkerSpec = {
          workerIndex: 0,
          playerNum: nextPlayerNum,
          name: 'BAR_AI_Worker_0',
          password: crypto.randomBytes(16).toString('hex'),
        };
        nextPlayerNum += 1;
        customWorkers.push(fallbackWorker);
        players.push({
          playerNum: fallbackWorker.playerNum,
          name: fallbackWorker.name,
          password: fallbackWorker.password,
          spectator: true,
        });
        luaHostPlayerNum = fallbackWorker.playerNum;
      }

      for (const slot of luaAis) {
        const teamId = nextTeamId;
        nextTeamId += 1;

        teams.push({
          teamId,
          allyTeamId: slot.allyTeamId ?? 0,
          teamLeader: luaHostPlayerNum,
          rgbColor: slot.rgbColor
            ? ([...slot.rgbColor] as [number, number, number])
            : [...BAR_COLOR_PALETTE[teamId % BAR_COLOR_PALETTE.length]],
          side: slot.faction ?? 'Armada',
          handicap: slot.handicap ?? 0,
        });
        recordMobaTeamLane(teamId, slot.lane);
        if (custom.gameMode !== 'scav') recordStandardTeamBranch(teamId, slot.startBranch);

        const shortName = slot.aiShortName ?? 'RaptorsAI';
        const aiName = sanitizeTdfValue(
          slot.aiDisplayName ?? `${shortName}_${aiIndex + 1}`,
        ).trim();

        ais.push({
          aiIndex,
          name: aiName || `${shortName}_${aiIndex + 1}`,
          shortName,
          ...(slot.aiVersion ? { version: slot.aiVersion } : {}),
          hostPlayerNum: luaHostPlayerNum,
          teamId,
          ...(slot.aiOptions && Object.keys(slot.aiOptions).length > 0
            ? { options: { ...slot.aiOptions } }
            : {}),
        });
        aiIndex += 1;
      }
    }

    // A Lua AI gives the synced wave director a hostile team without an AI
    // worker. Only include it in the script, never in the playable roster.
    const addWaveTeam = (name: string, hostPlayerNum: number, shortName = 'NullAI'): number => {
      const teamId = nextTeamId++;
      teams.push({
        teamId,
        allyTeamId: rtdVersus ? teamId : 1,
        teamLeader: hostPlayerNum,
        rgbColor: [0.95, 0.22, 0.24],
        side: 'Cortex',
        handicap: 0,
      });
      ais.push({
        aiIndex: aiIndex++,
        name,
        shortName,
        hostPlayerNum,
        teamId,
      });
      return teamId;
    };

    const modOptions: Record<string, string> = custom.gameMode === 'scav'
      ? validateScavOptions(custom.modOptions)
      : custom.gameMode === 'siege'
        ? siegeModOptions(custom.modOptions)
        : { ...custom.modOptions };
    for (const key of Object.keys(modOptions)) {
      if (custom.gameMode !== 'glasswake' && /^gw_/i.test(key)) delete modOptions[key];
      if (custom.gameMode !== 'lasttoll' && /^lt_/i.test(key)) delete modOptions[key];
      if (custom.gameMode !== 'rtd' && /^rtd_/i.test(key)) delete modOptions[key];
    }

    if (custom.gameMode === 'rtd') {
      applyRtdRules(modOptions);
      modOptions.rtd_enemy_team = String(addWaveTeam('Fortress', teams[0].teamLeader));
    } else if (custom.gameMode === 'glasswake') {
      applyGlasswakeRules(modOptions);
      modOptions.gw_enemy_team = String(addWaveTeam('Glasswake', teams[0].teamLeader));
    } else if (custom.gameMode === 'lasttoll') {
      applyLastTollRules(modOptions);
      modOptions.lt_enemy_team = String(addWaveTeam('The Assessor', teams[0].teamLeader));
      // Fixed chapter positions are indexed by human team, not player number.
      // The last coordinate is always Cortex, including in a solo game.
      const starts = LAST_TOLL_STARTS[Number(modOptions.lt_mission) - 1];
      for (const team of teams) {
        team.startPos = { ...starts[team.allyTeamId === 1 ? LAST_TOLL_MAX_PLAYERS : team.teamId] };
      }
    } else if (custom.gameMode === 'moba') {
      modOptions.deathmode = 'neverend';
      modOptions.moba_mode = '1';
      if (!modOptions.tweakdefs9) {
        const isHeroOnly = modOptions.moba_commander_mode === 'hero_only';
        modOptions.tweakdefs9 = Buffer.from(
          buildMobaCommanderTweakDefs(isHeroOnly),
          'utf8',
        ).toString('base64');
      }

      let laneHostPlayerNum: number | undefined =
        players.find((p) => !p.spectator)?.playerNum ??
        customWorkers[0]?.playerNum;

      if (laneHostPlayerNum === undefined) {
        if (nextPlayerNum > MAX_VALID_PLAYER_NUM) {
          throw new RoomError(
            'TOO_MANY_AI_WORKERS',
            `Allocated AI worker playerNum ${nextPlayerNum} exceeds engine max ${MAX_VALID_PLAYER_NUM}`,
            400,
          );
        }
        const fallbackWorker: CustomMatchWorkerSpec = {
          workerIndex: customWorkers.length,
          playerNum: nextPlayerNum,
          name: `BAR_AI_Worker_${customWorkers.length}`,
          password: crypto.randomBytes(16).toString('hex'),
        };
        nextPlayerNum += 1;
        customWorkers.push(fallbackWorker);
        players.push({
          playerNum: fallbackWorker.playerNum,
          name: fallbackWorker.name,
          password: fallbackWorker.password,
          spectator: true,
        });
        laneHostPlayerNum = fallbackWorker.playerNum;
      }

      const blueLaneTeamId = nextTeamId;
      nextTeamId += 1;
      const redLaneTeamId = nextTeamId;
      nextTeamId += 1;

      teams.push(
        {
          teamId: blueLaneTeamId,
          allyTeamId: 0,
          teamLeader: laneHostPlayerNum,
          rgbColor: [0.16, 0.56, 1.0],
          side: 'Armada',
          handicap: 0,
        },
        {
          teamId: redLaneTeamId,
          allyTeamId: 1,
          teamLeader: laneHostPlayerNum,
          rgbColor: [0.95, 0.22, 0.24],
          side: 'Cortex',
          handicap: 0,
        },
      );

      ais.push(
        {
          aiIndex,
          name: 'Blue_Lane',
          shortName: 'NullAI',
          hostPlayerNum: laneHostPlayerNum,
          teamId: blueLaneTeamId,
        },
        {
          aiIndex: aiIndex + 1,
          name: 'Red_Lane',
          shortName: 'NullAI',
          hostPlayerNum: laneHostPlayerNum,
          teamId: redLaneTeamId,
        },
      );
      aiIndex += 2;

      modOptions.moba_blue_lane_team = String(blueLaneTeamId);
      modOptions.moba_red_lane_team = String(redLaneTeamId);
      if (mobaTeamLanes.length > 0) {
        mobaTeamLanes.sort((a, b) => a.teamId - b.teamId);
        modOptions.moba_team_lanes = sanitizeTdfValue(
          mobaTeamLanes
            .map((entry) => `${entry.teamId}:${entry.lane}`)
            .join(','),
        );
      }
    } else if (custom.gameMode === 'td') {
      applyTdRules(modOptions, custom.modOptions);
      if (tdVersus) {
        modOptions.maxunits = TD_VERSUS_MAX_UNITS;
        modOptions.td_team_lanes = teams.map(({ teamId }) => `${teamId}:${teamId + 1}`).join(',');
      }
      if (!modOptions.tweakdefs9) {
        modOptions.tweakdefs9 = Buffer.from(
          buildTdTweakDefs(),
          'utf8',
        ).toString('base64');
      }

      let tdHostPlayerNum: number | undefined = players.find(
        (p) => !p.spectator,
      )?.playerNum;

      if (tdHostPlayerNum === undefined) {
        if (nextPlayerNum > MAX_VALID_PLAYER_NUM) {
          throw new RoomError(
            'TOO_MANY_AI_WORKERS',
            `Allocated AI worker playerNum ${nextPlayerNum} exceeds engine max ${MAX_VALID_PLAYER_NUM}`,
            400,
          );
        }
        const fallbackWorker: CustomMatchWorkerSpec = {
          workerIndex: customWorkers.length,
          playerNum: nextPlayerNum,
          name: `BAR_AI_Worker_${customWorkers.length}`,
          password: crypto.randomBytes(16).toString('hex'),
        };
        nextPlayerNum += 1;
        customWorkers.push(fallbackWorker);
        players.push({
          playerNum: fallbackWorker.playerNum,
          name: fallbackWorker.name,
          password: fallbackWorker.password,
          spectator: true,
        });
        tdHostPlayerNum = fallbackWorker.playerNum;

        teams.push({
          teamId: 0,
          allyTeamId: 0,
          teamLeader: tdHostPlayerNum,
          rgbColor: [...BAR_COLOR_PALETTE[0]],
          side: 'Armada',
          handicap: 0,
        });
        ais.push({
          aiIndex,
          name: 'TD_Defenders',
          shortName: 'NullAI',
          hostPlayerNum: tdHostPlayerNum,
          teamId: 0,
        });
        aiIndex += 1;
        nextTeamId = 1;
      }

      modOptions.td_player_team = '0';
      modOptions.td_creep_team = String(addWaveTeam('TD_Creeps', tdHostPlayerNum));
    } else if (custom.gameMode === 'siege') {
      addWaveTeam('Hell Raptors', teams[0].teamLeader, 'RaptorsAI');
    } else if (custom.tierStart) {
      modOptions.zzz_tier_start_tier = custom.tierStart.tier;
      modOptions.zzz_tier_start_eco_scale = String(custom.tierStart.ecoScale);
      standardTeamBranches.sort((a, b) => a.teamId - b.teamId);
      modOptions.zzz_tier_start_team_branches = sanitizeTdfValue(
        standardTeamBranches
          .map((entry) => `${entry.teamId}:${entry.branch}`)
          .join(','),
      );
      modOptions.quick_start = 'disabled';
    }

    if (preservesPlayerNumbers(custom)) room.nextLiveSpectatorNum = nextPlayerNum;

    // BAR normally starts each alliance's draft independently. Send the full
    // playing roster, including players who have not connected to Recoil yet.
    delete modOptions.zzz_wr_draft_players;
    if (custom.gameMode === 'standard' && custom.startPosType === 2 &&
        modOptions.draft_mode !== 'disabled') {
      const playing = players.filter((player) => !player.spectator);
      if (playing.length > 1) {
        modOptions.zzz_wr_draft_players = playing.map((player) => player.playerNum).join(',');
      }
    }

    const customScriptInput: CustomLaunchPlan['customScriptInput'] = {
      gameType: custom.gameType,
      mapName: custom.mapName,
      startPosType: custom.startPosType,
      players,
      teams,
      allyTeams:
        custom.gameMode === 'td' || custom.gameMode === 'glasswake'
          ? [
              {
                allyTeamId: 0,
                startBox: custom.allyTeams[0]
                  ? { ...custom.allyTeams[0].startBox }
                  : { left: 0.2, top: 0.2, right: 0.8, bottom: 0.8 },
              },
              {
                allyTeamId: 1,
                startBox: { left: 0, top: 0, right: 0.1, bottom: 0.1 },
              },
            ]
          : custom.allyTeams.map((at) => ({
              allyTeamId: at.allyTeamId,
              startBox: { ...at.startBox },
              ...(at.startPoly
                ? { startPoly: at.startPoly.map((pt) => ({ ...pt })) }
                : {}),
            })),
      ais,
      modOptions,
      ...(Object.keys(custom.mapOptions).length > 0
        ? { mapOptions: { ...custom.mapOptions } }
        : {}),
      ...(custom.startBoxesSetEncoded
        ? { startBoxesSetEncoded: custom.startBoxesSetEncoded }
        : {}),
    };
    if (custom.gameMode === 'rtd') {
      // The lobby has one roster. In Versus each attacker needs a distinct
      // alliance so the director can report the winner to the engine.
      const count = rtdVersus ? teams.length : 2;
      customScriptInput.allyTeams = Array.from({ length: count }, (_, allyTeamId) => ({
        allyTeamId,
        startBox: generateDefaultStartBox(allyTeamId, count),
      }));
    }
    if (custom.gameMode === 'siege') {
      customScriptInput.allyTeams.push({ allyTeamId: 1, startBox: generateDefaultStartBox(1, 2) });
    }
    if (custom.gameMode === 'lasttoll') {
      customScriptInput.allyTeams.push({ allyTeamId: 1, startBox: { left: 0, top: 0, right: 1, bottom: 1 } });
    }

    return {
      hostPort: room.activeHostPort ?? room.hostPort,
      customScriptInput,
      customWorkers,
      customHumanPlayerNums,
      ...(campaignCommanders ? { campaignCommanders } : {}),
    };
  }

  /**
   * Builds the exact ResumeConfigJson consumed by Phase 1 CResumeController::LoadConfig.
   * AI teams are sharded strictly per allyTeam (at most maxAIsPerWorker per worker),
   * and AI worker playerNums are allocated strictly > maxPlayerNumSeen.
   */
  buildResumeConfig(roomId: string): ResumeConfigJson {
    const room = this.requireRoom(roomId);
    const parsedReplay = this.requireResumeRoom(room);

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
        parsedReplay.summary.maxPlayerNumSeen,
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
          name: `WithinReasonAI_${workerIndex}`,
          password: crypto.randomBytes(16).toString('hex'),
          assignedTeams: shard.map((s) => s.teamId),
        });
        workerIndex += 1;
        nextWorkerPlayerNum += 1;
      }
    }

    return {
      hostPort: room.activeHostPort ?? room.hostPort,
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
    this.requireResumeRoom(room);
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
      if (wasActive && room.customLobby && preservesPlayerNumbers(room.customLobby)) this.compactCustomSlots(room);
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

  private requireHostOrEditor(member: InternalMember): void {
    if (!member.isHost && !member.isEditor) {
      throw new RoomError(
        'FORBIDDEN',
        'Only the room host or an editor can perform this action',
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

  private normalizeAllyTeamsInput(
    raw: CustomAllyTeamConfig[] | undefined,
    gameMode: CustomGameMode = 'standard',
  ): CustomAllyTeamConfig[] {
    if (raw === undefined) raw = generateDefaultAllyTeams(2);
    if (!Array.isArray(raw) || raw.length < 2 || raw.length > 16) {
      throw new RoomError(
        'INVALID_ALLY_TEAM_COUNT',
        'allyTeams must contain between 2 and 16 teams',
        400,
      );
    }
    return raw.map((entry, idx) => {
      if (!entry || typeof entry !== 'object') {
        throw new RoomError(
          'INVALID_CUSTOM_CONFIG',
          `Invalid allyTeam entry at index ${idx}`,
          400,
        );
      }
      const name =
        typeof entry.name === 'string' && entry.name.trim().length > 0
          ? entry.name.trim().slice(0, 40)
          : `Team ${idx + 1}`;
      const startPoly = sanitizeStartPoly(entry.startPoly);
      let startBox: StartBoxRect;
      if (entry.startBox !== undefined) {
        startBox = normalizeStartBoxRect(entry.startBox);
      } else if (startPoly) {
        const xs = startPoly.map((pt) => pt.x);
        const ys = startPoly.map((pt) => pt.y);
        startBox = normalizeStartBoxRect({
          left: Math.min(...xs),
          top: Math.min(...ys),
          right: Math.max(...xs),
          bottom: Math.max(...ys),
        });
      } else {
        startBox = normalizeStartBoxRect(entry.startBox);
      }
      return {
        allyTeamId: idx,
        name: gameMode === 'scav' ? (idx === 0 ? 'Defenders' : 'Scavengers') : name,
        startBox,
        ...(startPoly ? { startPoly } : {}),
      };
    });
  }

  private ensureUniqueSanitizedName(
    room: InternalRoom,
    baseName: string,
  ): string {
    const usedSanitized = new Set<string>();
    const usedRaw = new Set<string>();
    for (const m of room.members.values()) {
      usedRaw.add(m.displayName);
      usedSanitized.add(sanitizeScriptPlayerName(m.displayName));
    }

    const isTaken = (candidate: string): boolean => {
      const sanitized = sanitizeScriptPlayerName(candidate);
      return (
        !sanitized ||
        usedRaw.has(candidate) ||
        usedSanitized.has(sanitized) ||
        sanitized.startsWith('BAR_AI_Worker_')
      );
    };

    if (!isTaken(baseName)) {
      return baseName;
    }

    let suffixNum = 2;
    while (suffixNum < 10_000) {
      const suffix = `_${suffixNum}`;
      const truncatedBase = baseName.slice(0, Math.max(1, 32 - suffix.length));
      const candidate = `${truncatedBase}${suffix}`;
      if (!isTaken(candidate)) {
        return candidate;
      }
      suffixNum += 1;
    }
    return `Player_${crypto.randomBytes(3).toString('hex')}`;
  }

  private compactCustomSlots(room: InternalRoom): void {
    if (room.mode !== 'custom') {
      return;
    }
    const humanAndSpec = room.slots.filter(
      (s) => s.mode === 'human' || s.mode === 'spectator',
    );
    const aiAndOther = room.slots.filter(
      (s) => s.mode !== 'human' && s.mode !== 'spectator',
    );
    const ordered = [...humanAndSpec, ...aiAndOther];

    const oldPasswords = new Map(room.slotPasswords);
    const nextPasswords = new Map<number, string>();
    let nextTeamId = 0;

    ordered.forEach((slot, idx) => {
      const oldPlayerNum = slot.playerNum;
      slot.playerNum = idx;

      if (slot.mode === 'spectator') {
        slot.teamId = 0;
      } else {
        slot.teamId = nextTeamId;
        nextTeamId += 1;
      }

      if (slot.claimedByMemberId !== null) {
        const member = room.members.get(slot.claimedByMemberId);
        if (member) {
          member.claimedPlayerNum = idx;
        }
        const pw = oldPasswords.get(oldPlayerNum);
        if (pw) {
          nextPasswords.set(idx, pw);
        }
      }
    });

    room.slots = ordered;
    room.slotPasswords = nextPasswords;
  }

  private syncFfaAllyTeams(room: InternalRoom): void {
    if (
      room.mode !== 'custom' ||
      !room.customLobby ||
      !room.customLobby.isFfa
    ) {
      return;
    }
    const custom = room.customLobby;
    const activeSlots = room.slots.filter(
      (s) => s.mode === 'human' || s.mode === 'ai',
    );
    activeSlots.forEach((slot, idx) => {
      slot.allyTeamId = idx;
    });

    const prevCount = custom.allyTeams.length;
    const targetCount = Math.max(2, activeSlots.length);
    const countChanged = prevCount !== targetCount;

    const nextAllyTeams: CustomAllyTeamConfig[] = [];
    for (let i = 0; i < targetCount; i += 1) {
      const existingTeam = !countChanged ? custom.allyTeams[i] : undefined;
      const startBox = existingTeam?.startBox
        ? { ...existingTeam.startBox }
        : generateDefaultStartBox(i, targetCount);
      const startPoly = existingTeam?.startPoly
        ? sanitizeStartPoly(existingTeam.startPoly)
        : undefined;
      nextAllyTeams.push({
        allyTeamId: i,
        name: `Team ${i + 1}`,
        startBox,
        ...(startPoly ? { startPoly } : {}),
      });
    }
    custom.allyTeams = nextAllyTeams;
    if (countChanged) {
      delete custom.startBoxesSetEncoded;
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
