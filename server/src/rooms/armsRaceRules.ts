import type { SlotAssignment } from '@within-reason/shared';
import { type CustomConfigPatch, RoomError } from './roomModel.js';

const LOCKED_OPTIONS = {
  wr_armsrace: '1',
  experimentallegionfaction: '1',
  deathmode: 'com',
  draft_mode: 'disabled',
  quick_start: 'disabled',
};

export function applyArmsRaceRules(options: Record<string, string>): Record<string, string> {
  // In particular, never accept tweakdefs or presets that skip the opening era.
  if (Object.keys(options).some(key => !Object.hasOwn(LOCKED_OPTIONS, key))) {
    throw new RoomError('ARMSRACE_LOCKED', 'Arms Race uses fixed game settings');
  }
  return { ...LOCKED_OPTIONS };
}

export function validateArmsRaceConfig(config: CustomConfigPatch): void {
  if (config.tierStart != null || config.enabledCustomUnits?.length) {
    throw new RoomError('ARMSRACE_LOCKED', 'Arms Race starts with basic commanders and uses the stock unit roster');
  }
}

export function validateArmsRaceBot(slot: SlotAssignment): void {
  // Scenario AIs such as Raptors spawn armies outside the normal build tree.
  if (slot.aiShortName !== 'BARb' || slot.aiKind !== 'skirmish') {
    throw new RoomError('ARMSRACE_LOCKED', 'Arms Race supports BARb opponents and allies only');
  }
}
