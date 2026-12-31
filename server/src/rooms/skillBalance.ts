import type { SlotAssignment } from '@within-reason/shared';

// Pair neighbours by strength, giving the stronger player to the trailing
// team each round. Preserve seat order when there is no skill information.
export function balanceBySkill(slots: SlotAssignment[], score: (id: string) => number) {
  const ranked = slots.map(slot => ({
    slot, value: slot.claimedByMemberId ? score(slot.claimedByMemberId) : 0,
  })).sort((a,b) => b.value - a.value);
  let gap = 0;
  for (let i = 0; i < ranked.length; i += 2) {
    const first = ranked[i];
    const second = ranked[i + 1];
    const side = gap > 0 && second ? 1 : 0;
    first.slot.allyTeamId = side;
    if (second) {
      second.slot.allyTeamId = 1 - side;
      gap += (side ? -1 : 1) * (first.value - second.value);
    }
  }
}
