import { RTD_DEFAULT_MOD_OPTIONS, RTD_STYLES, RTD_DIFFICULTIES, RTD_LENGTHS, RTD_MAP_NAME, TD_MAP_FILE_NAME } from '@within-reason/shared';
import { type CustomConfigPatch, RoomError } from './roomModel.js';

const RTD_LOCKED_OPTIONS = {
  rtd_mode: '1',
  deathmode: 'neverend',
  globallos: '1',
  draft_mode: 'disabled',
  quick_start: 'disabled',
};

export function applyRtdRules(options: Record<string, string>): Record<string, string> {
  const choices: Record<string, readonly string[]> = {
    rtd_style: RTD_STYLES,
    rtd_difficulty: RTD_DIFFICULTIES,
    rtd_length: RTD_LENGTHS,
  };
  options.rtd_style ??= RTD_DEFAULT_MOD_OPTIONS.rtd_style;
  options.rtd_difficulty ??= RTD_DEFAULT_MOD_OPTIONS.rtd_difficulty;
  options.rtd_length ??= RTD_DEFAULT_MOD_OPTIONS.rtd_length;
  for (const [key, value] of Object.entries(options)) {
    if (Object.hasOwn(RTD_LOCKED_OPTIONS, key)) continue;
    if (!Object.hasOwn(choices, key) || !choices[key].includes(value)) {
      throw new RoomError('RTD_LOCKED', `Invalid Reverse Tower Defense setting: ${key}`);
    }
  }
  return Object.assign(options, RTD_LOCKED_OPTIONS);
}

export function validateRtdConfig(config: CustomConfigPatch): void {
  if (
    config.isFfa || config.tierStart != null || config.enabledCustomUnits?.length ||
    config.allyTeams !== undefined || config.startBoxesSetEncoded || config.startBoxPresetIndex != null ||
    (config.startPosType !== undefined && config.startPosType !== 0) ||
    (config.mapName !== undefined && config.mapName !== RTD_MAP_NAME) ||
    (config.mapFileName !== undefined && config.mapFileName !== TD_MAP_FILE_NAME) ||
    (config.mapOptions && Object.keys(config.mapOptions).length)
  ) {
    throw new RoomError('RTD_LOCKED', `Reverse Tower Defense uses a fixed roster and arena on ${RTD_MAP_NAME}`);
  }
}

export function rtdTitle(options: Record<string, string>): string {
  return `Reverse Tower Defense (${options.rtd_style === 'versus' ? 'Versus' : 'Co-op'})`;
}
