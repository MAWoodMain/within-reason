import type { CustomGameMode } from '@within-reason/shared';

// Numeric scopes retain the original, stricter Last Toll validation.
export type ReplayScope = number | {
  mode: Exclude<CustomGameMode, 'lasttoll'>;
  mapName: string;
  gameType: string;
};

const games = {
  standard: /^(?:Beyond All Reason test-\d{1,8}-[a-f0-9]{7,40}|Within Reason (?:Standard|Custom Units) \([a-f0-9]{12}\) custom-v\d+)$/,
  td: /^Tower Defense(?: \+ Custom \([a-f0-9]{12}\))? td-v\d+$/,
  moba: /^Summoners Rift MOBA(?: \+ Custom \([a-f0-9]{12}\))? moba-v\d+$/,
  scav: /^Scavenger Siege(?: \+ Custom \([a-f0-9]{12}\))? scav-v\d+$/,
  siege: /^Hell Raptors siege-v\d+$/,
  glasswake: /^Glasswake glasswake-v\d+$/,
  armsrace: /^Arms Race armsrace-v\d+$/,
  rtd: /^Reverse Tower Defense rtd-v\d+$/,
};

export function matchesSetup(scope: Exclude<ReplayScope, number>, game?: string, map?: string) {
  return typeof game === 'string' && typeof map === 'string' && game === scope.gameType && map === scope.mapName && games[scope.mode].test(game) &&
    /^[a-zA-Z0-9][a-zA-Z0-9 ._()+-]{0,90}$/.test(map);
}
