import { isCustomGameMode, type CustomGameMode } from '@within-reason/shared';

export const gameModeNames: Record<CustomGameMode, string> = {
  standard: 'Standard',
  td: 'Tower Defense',
  rtd: 'Reverse Tower Defense',
  moba: 'MOBA',
  siege: 'Hell Raptors',
  scav: 'Scavenger Siege',
  glasswake: 'Glasswake',
  lasttoll: 'Last Toll',
};

// Metrics can also contain replay and historical mode IDs.
export function shortModeName(mode: string): string {
  if (mode === 'td') return 'TD';
  if (mode === 'rtd') return 'Reverse TD';
  if (mode === 'resume') return 'Resume';
  return isCustomGameMode(mode) ? gameModeNames[mode] : mode;
}
