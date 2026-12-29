import {
  isFactionCommander,
  GLASSWAKE_DIFFICULTIES,
  GLASSWAKE_MAX_PLAYERS,
  GLASSWAKE_WAVES,
  LAST_TOLL_COMMANDER_ID,
  LAST_TOLL_MAPS,
  LAST_TOLL_MAX_PLAYERS,
  LAST_TOLL_MISSIONS,
  RTD_DIFFICULTIES,
  RTD_LENGTHS,
  RTD_MAP_NAME,
  RTD_MAX_PLAYERS,
  RTD_STYLES,
  type CustomAllyTeamConfig,
  type CustomLobbyConfig,
  type SlotAssignment,
  type StartPosType,
  normalizeScavOptions,
  TD_MAP_FILE_NAME,
  type TierStartConfig,
} from '@within-reason/shared';
import { RoomError } from './roomModel.js';

export const GLASSWAKE_MAP_NAME = 'Comet Catcher Remake 1.8';
export const SIEGE_BOT_ERROR = 'Hell Raptors adds the Raptor opponent automatically and does not allow other bots';

export function validateSiegeSetup(config: {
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

export const SCAV_AI_NAME = 'ScavengersAI';

export function validateScavOptions(options: Record<string, string>): Record<string, string> {
  try {
    return normalizeScavOptions(options);
  } catch (err) {
    throw new RoomError('SCAV_LOCKED', err instanceof Error ? err.message : 'Invalid Scavenger Siege settings');
  }
}

export function validateScavLayout(layout: {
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

export function requireEditableSlot(custom: CustomLobbyConfig, slot: SlotAssignment): void {
  if (custom.gameMode === 'scav' && slot.mode === 'ai') {
    throw new RoomError('SCAV_LOCKED', 'Scavenger Siege controls the Scavengers AI slot');
  }
}

const RTD_LOCKED_OPTIONS = {
  rtd_mode: '1',
  deathmode: 'neverend',
  globallos: '1',
  draft_mode: 'disabled',
  quick_start: 'disabled',
};

export function applyRtdRules(options: Record<string, string>): void {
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

export function validateRtdConfig(config: {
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

export function rtdTitle(options: Record<string, string>): string {
  return `Reverse Tower Defense (${options.rtd_style === 'versus' ? 'Versus' : 'Co-op'})`;
}

const GLASSWAKE_LOCKED_OPTIONS = {
  gw_enabled: '1',
  deathmode: 'neverend', // Only the synced director decides victory or defeat.
  draft_mode: 'disabled',
  quick_start: 'disabled',
};

export function applyGlasswakeRules(options: Record<string, string>): void {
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

export function validateGlasswakeConfig(config: {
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

export const ORDER_SIDE = 'The Order of the Last Toll';
export const LAST_TOLL_TITLE = 'The Forty-First Answer';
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

export function applyLastTollRules(options: Record<string, string>): void {
  for (const key of Object.keys(options)) {
    if (key !== 'lt_mission' && !Object.hasOwn(LAST_TOLL_LOCKED_OPTIONS, key)) {
      throw new RoomError('LASTTOLL_LOCKED', 'Campaign rules are set by the selected mission');
    }
  }
  options.lt_mission ??= '1';
  lastTollMap(options.lt_mission);
  Object.assign(options, LAST_TOLL_LOCKED_OPTIONS);
}

export function validateLastTollConfig(config: {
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

export function requireScenarioSeat(custom: CustomLobbyConfig, slots: SlotAssignment[]): void {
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

export function countNonSpectatorSlotsOnTeam(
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
