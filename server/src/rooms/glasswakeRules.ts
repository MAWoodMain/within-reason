import { GLASSWAKE_DEFAULT_MOD_OPTIONS, isFactionCommander, GLASSWAKE_DIFFICULTIES, GLASSWAKE_WAVES } from '@within-reason/shared';
import { type CustomConfigPatch, RoomError } from './roomModel.js';

export const GLASSWAKE_MAP_NAME = 'Comet Catcher Remake 1.8';

const GLASSWAKE_LOCKED_OPTIONS = {
  gw_enabled: '1',
  deathmode: 'neverend', // Only the synced director decides victory or defeat.
  draft_mode: 'disabled',
  quick_start: 'disabled',
};

export function applyGlasswakeRules(options: Record<string, string>): Record<string, string> {
  for (const key of Object.keys(options)) {
    if (key !== 'gw_waves' && key !== 'gw_difficulty' && !Object.hasOwn(GLASSWAKE_LOCKED_OPTIONS, key)) {
      throw new RoomError('GLASSWAKE_LOCKED', 'Glasswake only supports wave count and difficulty settings');
    }
  }
  options.gw_waves ??= GLASSWAKE_DEFAULT_MOD_OPTIONS.gw_waves;
  options.gw_difficulty ??= GLASSWAKE_DEFAULT_MOD_OPTIONS.gw_difficulty;
  if (!GLASSWAKE_WAVES.some((count) => count === options.gw_waves)) {
    throw new RoomError('GLASSWAKE_LOCKED', `Choose a Glasswake wave count of ${GLASSWAKE_WAVES.join(', ')}`);
  }
  if (!GLASSWAKE_DIFFICULTIES.some((level) => level === options.gw_difficulty)) {
    throw new RoomError('GLASSWAKE_LOCKED', `Choose a Glasswake difficulty of ${GLASSWAKE_DIFFICULTIES.join(', ')}`);
  }
  return Object.assign(options, GLASSWAKE_LOCKED_OPTIONS);
}

export function validateGlasswakeConfig(config: CustomConfigPatch): void {
  if (config.tierStart != null || config.enabledCustomUnits?.some(id => !isFactionCommander(id))) {
    throw new RoomError('GLASSWAKE_LOCKED', 'Glasswake allows extra factions only, without Tier Start or separate custom units');
  }
  if (
    config.isFfa ||
    config.allyTeams !== undefined ||
    config.startBoxesSetEncoded ||
    config.startBoxPresetIndex != null ||
    (config.startPosType !== undefined && config.startPosType !== 2)
  ) {
    throw new RoomError('GLASSWAKE_LOCKED', 'Glasswake defenders choose starting positions together in the central zone');
  }
}
