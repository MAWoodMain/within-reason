import { normalizeScavOptions, type CustomLobbyConfig, type SlotAssignment } from '@within-reason/shared';
import { type CustomConfigPatch, RoomError } from './roomModel.js';

export const SCAV_AI_NAME = 'ScavengersAI';

export function validateScavOptions(options: Record<string, string>): Record<string, string> {
  try {
    return normalizeScavOptions(options);
  } catch (err) {
    throw new RoomError('SCAV_LOCKED', err instanceof Error ? err.message : 'Invalid Scavenger Siege settings');
  }
}

export function validateScavLayout(layout: CustomConfigPatch): void {
  if (
    layout.isFfa ||
    (layout.startPosType !== undefined && layout.startPosType !== 2) ||
    (layout.allyTeams !== undefined && (!Array.isArray(layout.allyTeams) || layout.allyTeams.length !== 2))
  ) {
    throw new RoomError('SCAV_LOCKED', 'Scavenger Siege requires two start boxes for Defenders and Scavengers');
  }
  const index = layout.startBoxPresetIndex;
  if (index != null && (!Number.isInteger(index) || index < 0)) {
    throw new RoomError('INVALID_CUSTOM_CONFIG', 'startBoxPresetIndex must be null or a non-negative integer');
  }
}

export function requireEditableSlot(custom: CustomLobbyConfig, slot: SlotAssignment): void {
  if (custom.gameMode === 'scav' && slot.mode === 'ai') {
    throw new RoomError('SCAV_LOCKED', 'Scavenger Siege controls the Scavengers AI slot');
  }
}
