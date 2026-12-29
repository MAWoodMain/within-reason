import { LAST_TOLL_MAPS, LAST_TOLL_COMMANDER_ID, LAST_TOLL_CAMPAIGN } from '@within-reason/shared';
import { type CustomConfigPatch, RoomError } from './roomModel.js';

export const ORDER_SIDE = 'The Order of the Last Toll';
export const LAST_TOLL_TITLE = LAST_TOLL_CAMPAIGN.title;
const LAST_TOLL_LOCKED_OPTIONS = {
  lt_enabled: '1',
  deathmode: 'neverend',
  draft_mode: 'disabled',
  quick_start: 'disabled',
};

export function lastTollIndex(mission: unknown = LAST_TOLL_CAMPAIGN.missions[0]) {
  const index = LAST_TOLL_CAMPAIGN.missions.findIndex(id => id === mission);
  if (index < 0) throw new RoomError('LASTTOLL_LOCKED', `Choose a campaign mission from 1 to ${LAST_TOLL_CAMPAIGN.missions.length}`);
  return index;
}

export function lastTollMap(mission?: unknown) {
  return LAST_TOLL_MAPS[lastTollIndex(mission)];
}

export function applyLastTollRules(options: Record<string, string>): Record<string, string> {
  for (const key of Object.keys(options)) {
    if (key !== LAST_TOLL_CAMPAIGN.missionOption && !Object.hasOwn(LAST_TOLL_LOCKED_OPTIONS, key)) {
      throw new RoomError('LASTTOLL_LOCKED', 'Campaign rules are set by the selected mission');
    }
  }
  const mission = options[LAST_TOLL_CAMPAIGN.missionOption] ??= LAST_TOLL_CAMPAIGN.missions[0];
  lastTollIndex(mission);
  return Object.assign(options, LAST_TOLL_LOCKED_OPTIONS);
}

export function validateLastTollConfig(config: CustomConfigPatch, mission: string | undefined): void {
  const map = lastTollMap(mission);
  if (
    config.isFfa || config.tierStart != null || config.allyTeams !== undefined ||
    config.startBoxesSetEncoded || config.startBoxPresetIndex != null ||
    (config.startPosType !== undefined && config.startPosType !== 3) ||
    (config.mapName !== undefined && config.mapName !== map.name) ||
    (config.mapFileName !== undefined && config.mapFileName !== map.fileName) ||
    (config.mapOptions && Object.keys(config.mapOptions).length) ||
    (config.enabledCustomUnits != null && (!Array.isArray(config.enabledCustomUnits) ||
      config.enabledCustomUnits.some(id => id !== LAST_TOLL_COMMANDER_ID)))
  ) {
    throw new RoomError('LASTTOLL_LOCKED', `This mission requires the Order on ${map.name} with fixed starting positions`);
  }
}
