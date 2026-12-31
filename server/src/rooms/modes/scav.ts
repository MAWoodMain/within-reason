import { SCAV_AI_NAME, validateScavLayout, validateScavOptions } from '../scavRules.js';
import { RoomError } from '../roomModel.js';
import type { RoomRules } from './types.js';

export const scavRules: RoomRules = {
  normalize: validateScavOptions,
  validate: validateScavLayout,
  teamCountLock: 'Scavenger Siege requires Defenders and Scavengers',
  validateRoster({ humans, bots }) {
    if (humans.length === 0) {
      throw new RoomError('NO_PARTICIPANTS', 'Scavenger Siege needs at least one defender');
    }
    if (
      humans.some(slot => slot.allyTeamId !== 0) ||
      bots.length !== 1 || bots[0].allyTeamId !== 1 ||
      bots[0].aiShortName !== SCAV_AI_NAME || bots[0].aiKind !== 'lua'
    ) {
      throw new RoomError('SCAV_LOCKED', 'Scavenger Siege requires defenders against one Scavengers AI');
    }
  },
};
