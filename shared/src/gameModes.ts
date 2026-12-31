import type { CustomLobbyConfig } from './contracts/lobby.js';
import type { BarMutatorUnitSummary } from './contracts/units.js';
import { SCAV_MODE_PACK_ID } from './scavCatalog.js';
import { SIEGE_MODE_PACK_ID } from './siegeOptions.js';
import { RTD_MODE_PACK_ID, TD_MODE_PACK_ID } from './tdCatalog.js';
import { ARMS_RACE_MODE_PACK_ID } from './modes/armsrace.js';
import { LAST_TOLL_MODE_PACK_ID, LAST_TOLL_COMMANDER_ID } from './modes/lasttoll.js';
import { GLASSWAKE_MODE_PACK_ID } from './modes/glasswake.js';
import { MOBA_MODE_PACK_ID } from './modes/moba.js';

export * from './modes/armsrace.js';
export * from './modes/lasttoll.js';
export * from './modes/glasswake.js';
export * from './modes/moba.js';

export const CUSTOM_GAME_MODES = ['standard', 'moba', 'td', 'scav', 'glasswake', 'siege', 'rtd', 'lasttoll', 'armsrace'] as const;
export type CustomGameMode = (typeof CUSTOM_GAME_MODES)[number];

export function isCustomGameMode(value: unknown): value is CustomGameMode {
  return CUSTOM_GAME_MODES.some(mode => mode === value);
}

interface GameModeDefinition {
  name: string;
  packId: string | null;
  /** Retired modes remain available for history and diagnostics. */
  hostable: boolean;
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
    name: 'Standard', packId: null, hostable: true, allowsAi: true, tierStartLockedBy: null,
    supportsExtraFactions: true, units: 'manifest',
  },
  armsrace: {
    name: 'Arms Race', packId: ARMS_RACE_MODE_PACK_ID, hostable: true, allowsAi: true, tierStartLockedBy: 'Arms Race',
    supportsExtraFactions: false, units: 'none',
  },
  td: {
    name: 'Tower Defense', packId: TD_MODE_PACK_ID, hostable: true, allowsAi: false, tierStartLockedBy: 'Tower Defense',
    supportsExtraFactions: false, units: 'manifest',
  },
  rtd: {
    name: 'Reverse Tower Defense', packId: RTD_MODE_PACK_ID, hostable: false, allowsAi: false, tierStartLockedBy: 'Reverse Tower Defense',
    supportsExtraFactions: false, units: 'none',
  },
  moba: {
    name: 'MOBA', packId: MOBA_MODE_PACK_ID, hostable: true, allowsAi: true, tierStartLockedBy: 'MOBA',
    supportsExtraFactions: false, units: 'manifest',
  },
  siege: {
    name: 'Hell Raptors', packId: SIEGE_MODE_PACK_ID, hostable: true, allowsAi: false, tierStartLockedBy: 'Hell Raptors',
    supportsExtraFactions: true, units: 'factions',
  },
  scav: {
    name: 'Scavenger Siege', packId: SCAV_MODE_PACK_ID, hostable: true, allowsAi: false, tierStartLockedBy: null,
    supportsExtraFactions: true, units: 'includeStandard',
  },
  glasswake: {
    name: 'Glasswake', packId: GLASSWAKE_MODE_PACK_ID, hostable: true, allowsAi: false, tierStartLockedBy: 'Glasswake',
    supportsExtraFactions: true, units: 'factions',
  },
  lasttoll: {
    name: 'Last Toll', packId: LAST_TOLL_MODE_PACK_ID, hostable: true, allowsAi: false, tierStartLockedBy: 'The Forty-First Answer',
    supportsExtraFactions: true, units: 'campaignCommander',
  },
} as const satisfies Record<CustomGameMode, GameModeDefinition>;

type HostableGameMode = {
  [M in CustomGameMode]: typeof GAME_MODES[M]['hostable'] extends true ? M : never
}[CustomGameMode];

export const HOSTABLE_GAME_MODES = CUSTOM_GAME_MODES.filter(
  (mode): mode is HostableGameMode => GAME_MODES[mode].hostable,
);

export function isHostableGameMode(value: unknown): value is HostableGameMode {
  return isCustomGameMode(value) && GAME_MODES[value].hostable;
}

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
