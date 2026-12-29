import { CUSTOM_GAME_MODES, GAME_MODES, isHostableGameMode, type CustomGameMode } from '@within-reason/shared';

export const MODE_PACK_IDS = Object.fromEntries(
  CUSTOM_GAME_MODES.map(mode => [mode, GAME_MODES[mode].packId]),
) as Record<CustomGameMode, string | null>;

/** Unregistered packs have no implicit game mode. */
export function modeForPack(packId?: string): CustomGameMode | undefined {
  return CUSTOM_GAME_MODES.find(mode => MODE_PACK_IDS[mode] === packId);
}

export function isPackAvailableForHosting(packId?: string): boolean {
  const mode = modeForPack(packId);
  return mode === undefined || isHostableGameMode(mode);
}
