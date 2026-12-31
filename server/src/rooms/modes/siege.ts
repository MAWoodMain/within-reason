import { TD_MAP_NAME, normalizeSiegeOptions, siegeModOptions } from '@within-reason/shared';
import { validateSiegeSetup } from '../siegeRules.js';
import { RoomError } from '../roomModel.js';
import { generateDefaultStartBox } from '../startBoxes.js';
import { addWaveTeam } from './waves.js';
import type { RoomRules } from './types.js';

export const siegeRules: RoomRules = {
  defaultMap: TD_MAP_NAME,
  normalize: (options, _, phase) => phase === 'launch' ? siegeModOptions(options) : normalizeSiegeOptions(options),
  validate: validateSiegeSetup,
  fixedTeams: () => [{ allyTeamId: 0, name: 'Defenders', startBox: generateDefaultStartBox(0, 2) }],
  teamCountLock: 'Hell Raptors uses one allied team for defenders',
  validateRoster({ disconnected }) {
    if (disconnected) {
      throw new RoomError('SIEGE_DISCONNECTED', 'All Hell Raptors defenders must be connected to start', 400);
    }
  },
  launch({ script }) {
    addWaveTeam(script, 'Hell Raptors', script.teams[0].teamLeader, 'RaptorsAI');
    script.allyTeams.push({ allyTeamId: 1, startBox: generateDefaultStartBox(1, 2) });
  },
};
