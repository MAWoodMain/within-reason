import type { CustomLobbyConfig, SlotAssignment } from './contracts/lobby.js';
import type { BarMutatorUnitSummary } from './contracts/units.js';
import { SCAV_MODE_PACK_ID } from './scavCatalog.js';
import { SIEGE_MODE_PACK_ID } from './siegeOptions.js';
import { RTD_MODE_PACK_ID, TD_MODE_PACK_ID } from './tdCatalog.js';

export const CUSTOM_GAME_MODES = ['standard', 'moba', 'td', 'scav', 'glasswake', 'siege', 'rtd', 'lasttoll', 'armsrace'] as const;
export type CustomGameMode = (typeof CUSTOM_GAME_MODES)[number];

export function isCustomGameMode(value: unknown): value is CustomGameMode {
  return CUSTOM_GAME_MODES.some(mode => mode === value);
}

// Keep retired modes in the registry for history, diagnostics and development tools.
export const HOSTABLE_GAME_MODES = CUSTOM_GAME_MODES.filter(mode => mode !== 'rtd');

export function isHostableGameMode(value: unknown): value is (typeof HOSTABLE_GAME_MODES)[number] {
  return HOSTABLE_GAME_MODES.some(mode => mode === value);
}

export const ARMS_RACE_MODE_PACK_ID = 'armsrace';
export const ARMS_RACE_MIN_PLAYERS = 2;
export const ARMS_RACE_MAX_PLAYERS = 16;

/** The limit covers both sides and any bots. Spectators never occupy a seat. */
export function armsRaceRoster(slots: readonly Pick<SlotAssignment, 'mode' | 'allyTeamId'>[]) {
  const active = slots.filter(slot => slot.mode === 'human' || slot.mode === 'ai');
  const remaining = Math.max(0, ARMS_RACE_MAX_PLAYERS - active.length);
  if (active.length < ARMS_RACE_MIN_PLAYERS || active.length > ARMS_RACE_MAX_PLAYERS) {
    return { remaining, issue: {
      code: 'ARMSRACE_PLAYER_COUNT' as const,
      message: `Arms Race needs ${ARMS_RACE_MIN_PLAYERS}–${ARMS_RACE_MAX_PLAYERS} players, including bots`,
    } };
  }
  if (new Set(active.map(slot => slot.allyTeamId).filter(id => id !== null)).size < 2) {
    return { remaining, issue: {
      code: 'ARMSRACE_TEAMS' as const,
      message: 'Add a BARb opponent or move a player to an opposing team',
    } };
  }
  return { remaining };
}

export const LAST_TOLL_MODE_PACK_ID = 'lasttoll';
export const LAST_TOLL_COMMANDER_ID = 'zzz_votive_commander';
export const LAST_TOLL_MAX_PLAYERS = 2;
export const LAST_TOLL_MISSIONS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;
export const LAST_TOLL_TITLES = [
  'Present', 'Return fares', 'Below the line', 'Draught marks', 'Twenty seconds of quiet',
  'The school run', 'Please acknowledge receipt', 'The last pour', 'Someone to take nights',
] as const;
export const GLASSWAKE_MODE_PACK_ID = 'glasswake';
export const GLASSWAKE_DIFFICULTIES = ['calm', 'surge', 'tempest'] as const;
export const GLASSWAKE_WAVES = ['6', '10', '14'] as const;
export const GLASSWAKE_MAX_PLAYERS = 8;

export type MobaLaneRole = 'top' | 'jungle' | 'mid' | 'bot' | 'support';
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

interface GameModeDefinition {
  name: string;
  packId: string | null;
  /** Whether the host may add bots in the lobby. */
  allowsAi: boolean;
  /** Name used when explaining a Tier Start restriction, or null if available. */
  tierStartLockedBy: string | null;
  supportsExtraFactions: boolean;
  units: 'manifest' | 'includeStandard' | 'factions' | 'campaignCommander' | 'none';
}

// Insertion order is the player-facing order used by match history.
export const GAME_MODES = {
  standard: {
    name: 'Standard', packId: null, allowsAi: true, tierStartLockedBy: null,
    supportsExtraFactions: true, units: 'manifest',
  },
  armsrace: {
    name: 'Arms Race', packId: ARMS_RACE_MODE_PACK_ID, allowsAi: true, tierStartLockedBy: 'Arms Race',
    supportsExtraFactions: false, units: 'none',
  },
  td: {
    name: 'Tower Defense', packId: TD_MODE_PACK_ID, allowsAi: false, tierStartLockedBy: 'Tower Defense',
    supportsExtraFactions: false, units: 'manifest',
  },
  rtd: {
    name: 'Reverse Tower Defense', packId: RTD_MODE_PACK_ID, allowsAi: false, tierStartLockedBy: 'Reverse Tower Defense',
    supportsExtraFactions: false, units: 'none',
  },
  moba: {
    name: 'MOBA', packId: MOBA_MODE_PACK_ID, allowsAi: true, tierStartLockedBy: 'MOBA',
    supportsExtraFactions: false, units: 'manifest',
  },
  siege: {
    name: 'Hell Raptors', packId: SIEGE_MODE_PACK_ID, allowsAi: false, tierStartLockedBy: 'Hell Raptors',
    supportsExtraFactions: true, units: 'factions',
  },
  scav: {
    name: 'Scavenger Siege', packId: SCAV_MODE_PACK_ID, allowsAi: false, tierStartLockedBy: null,
    supportsExtraFactions: true, units: 'includeStandard',
  },
  glasswake: {
    name: 'Glasswake', packId: GLASSWAKE_MODE_PACK_ID, allowsAi: false, tierStartLockedBy: 'Glasswake',
    supportsExtraFactions: true, units: 'factions',
  },
  lasttoll: {
    name: 'Last Toll', packId: LAST_TOLL_MODE_PACK_ID, allowsAi: false, tierStartLockedBy: 'The Forty-First Answer',
    supportsExtraFactions: true, units: 'campaignCommander',
  },
} as const satisfies Record<CustomGameMode, GameModeDefinition>;

export const TIER_START_LOCKED_MODES: Partial<Record<CustomGameMode, string>> = {};
for (const mode of CUSTOM_GAME_MODES) {
  const label = GAME_MODES[mode].tierStartLockedBy;
  if (label) TIER_START_LOCKED_MODES[mode] = label;
}

// A commander doubles as an opt-in for the mutator composer.
// Set group to null for self-contained factions. Otherwise the named group
// stays private unless those units are explicitly enabled for stock builders.
export const CUSTOM_FACTIONS = [
  { name: 'Dust Column', commander: 'zzz_column_marshal', group: 'Dust Column' },
  { name: 'The Order of the Last Toll', commander: LAST_TOLL_COMMANDER_ID, group: null },
  { name: 'The Pelagic Assembly', commander: 'zzz_pelagic_commander', group: null },
  { name: 'The Union of Independent Appliances', commander: 'zzz_union_foreman', group: null },
] as const;

export type FactionChoice = 'Armada' | 'Cortex' | 'Legion' | 'Random'
  | (typeof CUSTOM_FACTIONS)[number]['name'];

export function isFactionCommander(id: string): boolean {
  return CUSTOM_FACTIONS.some(f => f.commander === id);
}

export function supportsExtraFactions(mode: CustomGameMode = 'standard'): boolean {
  return GAME_MODES[mode].supportsExtraFactions;
}

export function enabledFactions(lobby: CustomLobbyConfig) {
  return supportsExtraFactions(lobby.gameMode)
    ? CUSTOM_FACTIONS.filter(f => lobby.enabledCustomUnits?.includes(f.commander))
    : [];
}

export function isUnitEnabledForMode(
  unit: Pick<BarMutatorUnitSummary, 'modes'> & { id?: string },
  gameMode: CustomGameMode,
): boolean {
  const modes = unit.modes ?? ['standard'];
  switch (GAME_MODES[gameMode].units) {
    case 'none':
      return false;
    case 'campaignCommander':
      return unit.id === LAST_TOLL_COMMANDER_ID && modes.includes(gameMode);
    case 'factions':
      return !!unit.id && isFactionCommander(unit.id) && modes.includes(gameMode);
    case 'includeStandard':
      return modes.includes('standard') || modes.includes(gameMode);
    case 'manifest':
      return modes.includes(gameMode);
  }
}
