import { LAST_TOLL_MAX_PLAYERS, LAST_TOLL_STARTS } from '@within-reason/shared';
import {
  ORDER_SIDE, LAST_TOLL_TITLE, applyLastTollRules, lastTollMap, validateLastTollConfig, lastTollIndex,
} from '../lastTollRules.js';
import { RoomError } from '../roomModel.js';
import { addWaveTeam } from './waves.js';
import type { RoomRules } from './types.js';

export const lasttollRules: RoomRules = {
  title: () => LAST_TOLL_TITLE,
  normalize: applyLastTollRules,
  validate: (patch, options) => validateLastTollConfig(patch, options.lt_mission),
  fixedTeams: () => [{ allyTeamId: 0, name: ORDER_SIDE, startBox: { left: 0, top: 0, right: 1, bottom: 1 } }],
  fixedMap: options => lastTollMap(options.lt_mission),
  startPosType: 3,
  teamCountLock: 'Campaign commanders fight on the same side',
  seats: { limit: LAST_TOLL_MAX_PLAYERS, full: 'Both campaign commander slots are occupied' },
  defaultFaction: ORDER_SIDE,
  preservePlayerNumbers: () => true,
  reservedOptions: /^lt_/i,
  validateRoster({ humans, bots, disconnected }) {
    if (humans.length > LAST_TOLL_MAX_PLAYERS || bots.length || humans.some(slot => slot.allyTeamId !== 0)) {
      throw new RoomError('LASTTOLL_LOCKED', 'Campaign missions require one or two allied commanders');
    }
    if (disconnected) {
      throw new RoomError('LASTTOLL_DISCONNECTED', 'All Last Toll players must be connected to start', 400);
    }
  },
  launch({ script }) {
    const { teams, modOptions } = script;
    modOptions.lt_enemy_team = String(addWaveTeam(script, 'The Assessor', teams[0].teamLeader));
    // Chapter positions are indexed by human team. The last coordinate is always Cortex.
    const starts = LAST_TOLL_STARTS[lastTollIndex(modOptions.lt_mission)];
    for (const team of teams) {
      team.startPos = { ...starts[team.allyTeamId === 1 ? LAST_TOLL_MAX_PLAYERS : team.teamId] };
    }
    script.allyTeams.push({ allyTeamId: 1, startBox: { left: 0, top: 0, right: 1, bottom: 1 } });
  },
};
