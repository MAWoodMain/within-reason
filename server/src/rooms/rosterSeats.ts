import {
  MOBA_MAX_PLAYERS_PER_SIDE,
  TD_VERSUS_MAX_PLAYERS,
  type CustomLobbyConfig,
  type SlotAssignment,
} from '@within-reason/shared';
import { RoomError } from './roomModel.js';
import { countNonSpectatorSlotsOnTeam, scenarioSeatLimitMessage } from './scenarioRules.js';
import { isTdVersus } from './tdRules.js';

// Transfers reuse a roster seat. Promotions and bots consume a new one.
function seatLimitMessage(
  custom: CustomLobbyConfig,
  slots: SlotAssignment[],
  allyTeamId: number,
  moving?: SlotAssignment,
): string | undefined {
  if (!moving || moving.mode === 'spectator') {
    const full = scenarioSeatLimitMessage(custom, slots);
    if (full) return full;
  }
  const occupied = countNonSpectatorSlotsOnTeam(slots, allyTeamId, moving);
  if (custom.gameMode === 'moba' && occupied >= MOBA_MAX_PLAYERS_PER_SIDE) {
    return `MOBA teams are limited to ${MOBA_MAX_PLAYERS_PER_SIDE} players per side`;
  }
  if (isTdVersus(custom) && occupied >= TD_VERSUS_MAX_PLAYERS) {
    return `All ${TD_VERSUS_MAX_PLAYERS} Versus lanes are occupied`;
  }
}

export function requireTeamSeat(
  custom: CustomLobbyConfig,
  slots: SlotAssignment[],
  allyTeamId: number,
  moving?: SlotAssignment,
): void {
  const full = seatLimitMessage(custom, slots, allyTeamId, moving);
  if (full) throw new RoomError('TEAM_FULL', full);
}

// Automatic joins prefer the first least-populated team, falling back to spectator.
export function teamForJoin(custom: CustomLobbyConfig, slots: SlotAssignment[]): number | null {
  let team = 0;
  if (custom.gameMode !== 'scav') {
    const counts = new Map<number, number>();
    for (const slot of slots) {
      if (slot.mode !== 'spectator' && slot.allyTeamId !== null) {
        counts.set(slot.allyTeamId, (counts.get(slot.allyTeamId) ?? 0) + 1);
      }
    }
    team = custom.allyTeams[0].allyTeamId;
    for (const { allyTeamId } of custom.allyTeams) {
      if ((counts.get(allyTeamId) ?? 0) < (counts.get(team) ?? 0)) team = allyTeamId;
    }
  }
  return seatLimitMessage(custom, slots, team) ? null : team;
}
