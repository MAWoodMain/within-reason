import type { ClientWsMessage } from '@within-reason/shared';
import type { RosterBoardProps } from './rosterView.js';

export function rosterActions(send: (message: ClientWsMessage) => void): RosterBoardProps {
  return {
    onClaimSlot: playerNum => send({ type: 'claim_slot', playerNum }),
    onJoinSpectator: () => send({ type: 'claim_spectator' }),
    onUnclaimSlot: playerNum => send({ type: 'unclaim_slot', playerNum }),
    onSetSlotMode: (playerNum, mode) => send({
      type: 'set_slot_mode', playerNum, mode, ...(mode === 'ai' ? { aiShortName: 'BARb' } : {}),
    }),
    onSetAllUnclaimedMode: mode => send({
      type: 'set_all_unclaimed_mode', mode, ...(mode === 'ai' ? { aiShortName: 'BARb' } : {}),
    }),
    onSetAllyTeamCount: (count, options) => send({ type: 'set_ally_team_count', count, ...options }),
    onBalanceTeams: skill => send({ type: 'balance_teams', ...(skill && { skill }) }),
    onMoveToTeam: (allyTeamId, playerNum) => send({ type: 'move_to_team', allyTeamId, playerNum }),
    onAddAiSlot: params => send({ type: 'add_ai_slot', ...params }),
    onRemoveSlot: playerNum => send({ type: 'remove_slot', playerNum }),
    onUpdateSlotSettings: params => send({ type: 'update_slot_settings', ...params }),
    onKickMember: memberId => send({ type: 'kick_member', memberId }),
    onGrantEditAccess: targetMemberId => send({ type: 'grant_edit_access', targetMemberId }),
    onRevokeEditAccess: targetMemberId => send({ type: 'revoke_edit_access', targetMemberId }),
    onSetFfa: isFfa => send({ type: 'update_custom_config', isFfa }),
  };
}
