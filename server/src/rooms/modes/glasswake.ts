import { GLASSWAKE_MAX_PLAYERS } from '@within-reason/shared';
import { GLASSWAKE_MAP_NAME, applyGlasswakeRules, validateGlasswakeConfig } from '../glasswakeRules.js';
import { addWaveTeam, centralTeam, setWaveAlliances } from './waves.js';
import type { RoomRules } from './types.js';

export const glasswakeRules: RoomRules = {
  defaultMap: GLASSWAKE_MAP_NAME,
  title: () => 'Glasswake (Co-op)',
  normalize: applyGlasswakeRules,
  validate: validateGlasswakeConfig,
  fixedTeams: () => centralTeam('Defenders'),
  teamCountLock: 'Glasswake uses one ally team for defenders',
  seats: { limit: GLASSWAKE_MAX_PLAYERS, full: 'All Glasswake defender slots are occupied' },
  reservedOptions: /^gw_/i,
  launch({ script }) {
    script.modOptions.gw_enemy_team = String(addWaveTeam(script, 'Glasswake', script.teams[0].teamLeader));
    setWaveAlliances(script);
  },
};
