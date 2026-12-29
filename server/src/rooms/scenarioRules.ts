import {
  ARMS_RACE_MAX_PLAYERS,
  GAME_MODES,
  GLASSWAKE_MAX_PLAYERS,
  LAST_TOLL_MAX_PLAYERS,
  MOBA_DEFAULT_MOD_OPTIONS,
  MOBA_MAP_FILE_NAME,
  MOBA_MAP_NAME,
  RTD_MAP_NAME,
  RTD_MAX_PLAYERS,
  TD_DEFAULT_MOD_OPTIONS,
  TD_MAP_FILE_NAME,
  TD_MAP_NAME,
  normalizeSiegeOptions,
  siegeModOptions,
  tdMapForLayout,
  type CustomAllyTeamConfig,
  type CustomGameMode,
  type CustomLobbyConfig,
  type SlotAssignment,
  type StartPosType,
} from '@within-reason/shared';
import { RoomError, type CustomConfigPatch } from './roomModel.js';
import { applyArmsRaceRules, validateArmsRaceConfig } from './armsRaceRules.js';
import { GLASSWAKE_MAP_NAME, applyGlasswakeRules, validateGlasswakeConfig } from './glasswakeRules.js';
import { ORDER_SIDE, LAST_TOLL_TITLE, applyLastTollRules, lastTollMap, validateLastTollConfig } from './lastTollRules.js';
import { cloneMobaLockedAllyTeams, validateMobaPatch } from './mobaRules.js';
import { applyRtdRules, rtdTitle, validateRtdConfig } from './rtdRules.js';
import { validateScavLayout, validateScavOptions } from './scavRules.js';
import { validateSiegeSetup } from './siegeRules.js';
import { generateDefaultStartBox } from './startBoxes.js';
import { applyTdRules, cloneTdLockedAllyTeams, isTdVersus, validateTdConfig } from './tdRules.js';

type Options = Record<string, string>;
export type ModePhase = 'create' | 'edit' | 'launch';

// Server-only rules complement the shared game catalog. Each caller supplies a
// fresh options object so launch-only settings never leak back into the lobby.
interface RoomRules {
  title?: (options: Options) => string;
  defaults?: Readonly<Options>;
  defaultMap?: string;
  normalize?: (options: Options, explicit: Record<string, string | null>, phase: ModePhase) => Options;
  validate?: (config: CustomConfigPatch, options: Options, phase: ModePhase) => void;
  fixedTeams?: (options: Options) => CustomAllyTeamConfig[];
  fixedMap?: (options: Options) => { name: string; fileName: string };
  startPosType?: StartPosType;
  teamCountLock?: string;
  standardLayout?: boolean;
  seats?: { limit: number; full: string };
}

function centralTeam(name: string): CustomAllyTeamConfig[] {
  return [{ allyTeamId: 0, name, startBox: { left: 0.2, top: 0.2, right: 0.8, bottom: 0.8 } }];
}

const rules: Record<CustomGameMode, RoomRules> = {
  standard: { standardLayout: true },
  armsrace: {
    standardLayout: true,
    normalize: applyArmsRaceRules,
    validate: validateArmsRaceConfig,
    seats: { limit: ARMS_RACE_MAX_PLAYERS, full: 'All Arms Race player slots are occupied' },
  },
  moba: {
    title: () => "Summoner's Rift MOBA",
    defaults: MOBA_DEFAULT_MOD_OPTIONS,
    normalize: options => ({ ...options, deathmode: 'neverend', moba_mode: '1' }),
    validate: (patch, _, phase) => { if (phase === 'edit') validateMobaPatch(patch); },
    fixedTeams: cloneMobaLockedAllyTeams,
    fixedMap: () => ({ name: MOBA_MAP_NAME, fileName: MOBA_MAP_FILE_NAME }),
    startPosType: 0,
    teamCountLock: 'MOBA mode is locked to 2 teams (Blue vs Red)',
  },
  td: {
    title: options => `Tower Defense (${options.td_variant === 'versus' ? 'Versus' : 'Co-op'})`,
    defaults: TD_DEFAULT_MOD_OPTIONS,
    normalize: applyTdRules,
    validate: validateTdConfig,
    fixedTeams: options => cloneTdLockedAllyTeams(options.td_variant === 'versus'),
    fixedMap: options => tdMapForLayout(options.td_layout),
    startPosType: 0,
    teamCountLock: 'Tower Defense mode uses one ally team for defenders',
  },
  siege: {
    defaultMap: TD_MAP_NAME,
    normalize: (options, _, phase) => phase === 'launch' ? siegeModOptions(options) : normalizeSiegeOptions(options),
    validate: validateSiegeSetup,
    fixedTeams: () => [{ allyTeamId: 0, name: 'Defenders', startBox: generateDefaultStartBox(0, 2) }],
    teamCountLock: 'Hell Raptors uses one allied team for defenders',
  },
  scav: {
    normalize: validateScavOptions,
    validate: validateScavLayout,
    teamCountLock: 'Scavenger Siege requires Defenders and Scavengers',
  },
  glasswake: {
    defaultMap: GLASSWAKE_MAP_NAME,
    title: () => 'Glasswake (Co-op)',
    normalize: applyGlasswakeRules,
    validate: validateGlasswakeConfig,
    fixedTeams: () => centralTeam('Defenders'),
    teamCountLock: 'Glasswake uses one ally team for defenders',
    seats: { limit: GLASSWAKE_MAX_PLAYERS, full: 'All Glasswake defender slots are occupied' },
  },
  rtd: {
    title: rtdTitle,
    normalize: applyRtdRules,
    validate: validateRtdConfig,
    fixedTeams: () => centralTeam('Attackers'),
    fixedMap: () => ({ name: RTD_MAP_NAME, fileName: TD_MAP_FILE_NAME }),
    startPosType: 0,
    teamCountLock: 'Reverse Tower Defense assigns teams automatically',
    seats: { limit: RTD_MAX_PLAYERS, full: 'All Reverse Tower Defense slots are occupied' },
  },
  lasttoll: {
    title: () => LAST_TOLL_TITLE,
    normalize: applyLastTollRules,
    validate: (patch, options) => validateLastTollConfig(patch, options.lt_mission),
    fixedTeams: () => [{ allyTeamId: 0, name: ORDER_SIDE, startBox: { left: 0, top: 0, right: 1, bottom: 1 } }],
    fixedMap: options => lastTollMap(options.lt_mission),
    startPosType: 3,
    teamCountLock: 'Campaign commanders fight on the same side',
    seats: { limit: LAST_TOLL_MAX_PLAYERS, full: 'Both campaign commander slots are occupied' },
  },
};

export function roomRules(mode: CustomGameMode = 'standard'): RoomRules {
  return rules[mode];
}

// Keep explicit requests for locked maps visible to validation. The MOBA
// and co-op TD tabs historically override the browser's previous selection.
export function initialRoomMap(mode: CustomGameMode, requested: unknown, options: Options = {}): string {
  const rule = roomRules(mode);
  if (mode === 'moba') return MOBA_MAP_NAME;
  if (mode === 'td') {
    if (options.td_variant !== 'versus') return tdMapForLayout(options.td_layout).name;
    if (requested == null) return tdMapForLayout('versus').name;
    if (typeof requested !== 'string') throw new RoomError('TD_LOCKED', 'Invalid Versus map', 400);
    return requested;
  }
  if (typeof requested === 'string' && requested.trim()) return requested.trim();
  return rule.fixedMap?.(options)?.name ?? rule.defaultMap ?? 'Supreme Isthmus v2.1';
}

export function defaultRoomTitle(mode: CustomGameMode, options: Options, standard: string): string {
  return mode === 'standard' ? standard : rules[mode].title?.(options) ?? GAME_MODES[mode].name;
}

export function normalizeModeOptions(
  mode: CustomGameMode | undefined,
  options: Options,
  explicit: Record<string, string | null>,
  phase: ModePhase,
): Options {
  const rule = roomRules(mode);
  const next = phase === 'create' ? { ...rule.defaults, ...options } : options;
  return rule.normalize?.(next, explicit, phase) ?? next;
}

export function preservesPlayerNumbers(lobby: CustomLobbyConfig): boolean {
  return isTdVersus(lobby) || lobby.gameMode === 'rtd' || lobby.gameMode === 'lasttoll';
}

// Scenario caps apply to the whole roster, across all alliances and including bots.
export function scenarioSeatLimitMessage(custom: CustomLobbyConfig, slots: SlotAssignment[]): string | undefined {
  const seats = roomRules(custom.gameMode).seats;
  if (seats && slots.filter(slot => slot.mode !== 'spectator').length >= seats.limit) {
    return seats.full;
  }
}

export function requireScenarioSeat(custom: CustomLobbyConfig, slots: SlotAssignment[]): void {
  const full = scenarioSeatLimitMessage(custom, slots);
  if (full) throw new RoomError('TEAM_FULL', full);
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
