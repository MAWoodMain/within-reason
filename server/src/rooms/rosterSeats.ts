import type { CustomLobbyConfig, SlotAssignment } from '@within-reason/shared';
import { RoomError } from './roomModel.js';
import { roomRules } from './scenarioRules.js';

// Transfers reuse a roster seat. Promotions and bots consume a new one.
function seatLimitMessage(
  custom: CustomLobbyConfig,
  slots: SlotAssignment[],
  allyTeamId: number,
  moving?: SlotAssignment,
): string | undefined {
  const rules = roomRules(custom.gameMode);
  if (rules.seats && (!moving || moving.mode === 'spectator')) {
    const occupied = slots.filter(slot => slot.mode !== 'spectator').length;
    if (occupied >= rules.seats.limit) return rules.seats.full;
  }
  const team = rules.teamSeats?.(custom);
  if (team) {
    const occupied = slots.filter(slot =>
      slot !== moving && slot.mode !== 'spectator' && slot.allyTeamId === allyTeamId,
    ).length;
    if (occupied >= team.limit) return team.full;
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
