import { isFactionCommander } from '@within-reason/shared';
import { type CustomConfigPatch, RoomError } from './roomModel.js';

export const SIEGE_BOT_ERROR = 'Hell Raptors adds the Raptor opponent automatically and does not allow other bots';

export function validateSiegeSetup(config: CustomConfigPatch): void {
  if (
    config.isFfa ||
    config.allyTeams !== undefined ||
    config.startBoxPresetIndex != null ||
    config.startBoxesSetEncoded != null ||
    (config.startPosType !== undefined && config.startPosType !== 2)
  ) {
    throw new RoomError('SIEGE_LOCKED', 'All Hell Raptors players start together in the west', 400);
  }
  if (config.tierStart != null || config.enabledCustomUnits?.some(id => !isFactionCommander(id))) {
    throw new RoomError('SIEGE_LOCKED', 'Hell Raptors allows extra factions only, without Tier Start or separate custom units', 400);
  }
}
