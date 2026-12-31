import { RTD_MAP_NAME, RTD_MAX_PLAYERS, TD_MAP_FILE_NAME } from '@within-reason/shared';
import { applyRtdRules, rtdTitle, validateRtdConfig } from '../rtdRules.js';
import { RoomError } from '../roomModel.js';
import { generateDefaultStartBox } from '../startBoxes.js';
import { addWaveTeam, centralTeam } from './waves.js';
import type { RoomRules } from './types.js';

export const rtdRules: RoomRules = {
  title: rtdTitle,
  normalize: applyRtdRules,
  validate: validateRtdConfig,
  fixedTeams: () => centralTeam('Attackers'),
  fixedMap: () => ({ name: RTD_MAP_NAME, fileName: TD_MAP_FILE_NAME }),
  startPosType: 0,
  teamCountLock: 'Reverse Tower Defense assigns teams automatically',
  seats: { limit: RTD_MAX_PLAYERS, full: 'All Reverse Tower Defense slots are occupied' },
  preservePlayerNumbers: () => true,
  reservedOptions: /^rtd_/i,
  validateRoster({ lobby, humans, bots, disconnected }) {
    const minimum = lobby.modOptions.rtd_style === 'versus' ? 2 : 1;
    if (humans.length < minimum || humans.length > RTD_MAX_PLAYERS || bots.length) {
      throw new RoomError('RTD_LOCKED', `Reverse Tower Defense needs ${minimum}–${RTD_MAX_PLAYERS} players`);
    }
    if (humans.length > 1 && disconnected) {
      throw new RoomError('RTD_DISCONNECTED', 'All Reverse Tower Defense players must be connected to start');
    }
  },
  launch({ script }) {
    const { teams, modOptions } = script;
    const versus = modOptions.rtd_style === 'versus';
    // Each Versus attacker needs a distinct alliance so the director can report the winner.
    if (versus) for (const team of teams) team.allyTeamId = team.teamId;
    modOptions.rtd_enemy_team = String(addWaveTeam(script, 'Fortress', teams[0].teamLeader, 'NullAI', versus ? teams.length : 1));
    const count = versus ? teams.length : 2;
    script.allyTeams = Array.from({ length: count }, (_, allyTeamId) => ({
      allyTeamId, startBox: generateDefaultStartBox(allyTeamId, count),
    }));
  },
};
