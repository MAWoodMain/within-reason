import { ARMS_RACE_MAX_PLAYERS, armsRaceRoster } from '@within-reason/shared';
import { applyArmsRaceRules, validateArmsRaceConfig } from '../armsRaceRules.js';
import { RoomError } from '../roomModel.js';
import type { RoomRules } from './types.js';

export const armsraceRules: RoomRules = {
  standardLayout: true,
  normalize: applyArmsRaceRules,
  validate: validateArmsRaceConfig,
  seats: { limit: ARMS_RACE_MAX_PLAYERS, full: 'All Arms Race player slots are occupied' },
  reservedOptions: /^wr_armsrace$/i,
  validateRoster({ slots }) {
    const { issue } = armsRaceRoster(slots);
    if (issue) throw new RoomError(issue.code, issue.message);
  },
};
