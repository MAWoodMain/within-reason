import {
  GAME_MODES, type CustomGameMode, type CustomLobbyConfig, type SlotAssignment,
} from '@within-reason/shared';
import type { ModePhase, Options, RoomRules } from './modes/types.js';
import { armsraceRules } from './modes/armsrace.js';
import { mobaRules } from './modes/moba.js';
import { tdRules } from './modes/td.js';
import { siegeRules } from './modes/siege.js';
import { scavRules } from './modes/scav.js';
import { glasswakeRules } from './modes/glasswake.js';
import { rtdRules } from './modes/rtd.js';
import { lasttollRules } from './modes/lasttoll.js';

export type { ModePhase } from './modes/types.js';

const rules: Record<CustomGameMode, RoomRules> = {
  standard: { standardLayout: true },
  armsrace: armsraceRules,
  moba: mobaRules,
  td: tdRules,
  siege: siegeRules,
  scav: scavRules,
  glasswake: glasswakeRules,
  rtd: rtdRules,
  lasttoll: lasttollRules,
};

const reserved = Object.entries(rules).filter(([, rule]) => rule.reservedOptions);

export function launchModeOptions(lobby: CustomLobbyConfig): Options {
  const options = normalizeModeOptions(lobby.gameMode, { ...lobby.modOptions }, lobby.modOptions, 'launch');
  for (const key of Object.keys(options)) {
    if (reserved.some(([mode, rule]) => mode !== lobby.gameMode && rule.reservedOptions?.test(key))) {
      delete options[key];
    }
  }
  return options;
}

export function roomRules(mode: CustomGameMode = 'standard'): RoomRules {
  return rules[mode];
}

// Keep explicit requests for locked maps visible to validation. The MOBA
// and co-op TD tabs historically override the browser's previous selection.
export function initialRoomMap(mode: CustomGameMode, requested: unknown, options: Options = {}): string {
  const rule = roomRules(mode);
  if (rule.initialMap) return rule.initialMap(requested, options);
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
  return roomRules(lobby.gameMode).preservePlayerNumbers?.(lobby) ?? false;
}

// Scenario caps apply to the whole roster, across all alliances and including bots.
export function scenarioSeatLimitMessage(custom: CustomLobbyConfig, slots: SlotAssignment[]): string | undefined {
  const seats = roomRules(custom.gameMode).seats;
  if (seats && slots.filter(slot => slot.mode !== 'spectator').length >= seats.limit) {
    return seats.full;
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
