import { GAME_MODES, isCustomGameMode, type CustomGameMode } from '@within-reason/shared';

export const gameModeNames = Object.fromEntries(
  Object.entries(GAME_MODES).map(([mode, definition]) => [mode, definition.name]),
) as Record<CustomGameMode, string>;

// Metrics can also contain replay and historical mode IDs.
export function shortModeName(mode: string): string {
  if (mode === 'td') return 'TD';
  if (mode === 'rtd') return 'Reverse TD';
  if (mode === 'resume') return 'Resume';
  return isCustomGameMode(mode) ? gameModeNames[mode] : mode;
}
