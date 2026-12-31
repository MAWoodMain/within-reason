import type { SlotAssignment } from '../contracts/lobby.js';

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
