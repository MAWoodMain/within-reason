import { MOBA_DEFAULT_MOD_OPTIONS, MOBA_MAX_PLAYERS_PER_SIDE, MOBA_MAP_FILE_NAME, MOBA_MAP_NAME } from '@within-reason/shared';
import { sanitizeTdfValue } from '../../orchestrator/scriptGenerator.js';
import { MOBA_BLUE_HOST_COLOR, cloneMobaLockedAllyTeams, validateMobaPatch } from '../mobaRules.js';
import { buildMobaCommanderTweakDefs } from '../mobaTweakDefs.js';
import type { RoomRules } from './types.js';

export const mobaRules: RoomRules = {
  title: () => "Summoner's Rift MOBA",
  defaults: MOBA_DEFAULT_MOD_OPTIONS,
  normalize: options => ({ ...options, deathmode: 'neverend', moba_mode: '1' }),
  validate: (patch, _, phase) => { if (phase === 'edit') validateMobaPatch(patch); },
  fixedTeams: cloneMobaLockedAllyTeams,
  fixedMap: () => ({ name: MOBA_MAP_NAME, fileName: MOBA_MAP_FILE_NAME }),
  startPosType: 0,
  teamCountLock: 'MOBA mode is locked to 2 teams (Blue vs Red)',
  teamSeats: () => ({
    limit: MOBA_MAX_PLAYERS_PER_SIDE,
    full: `MOBA teams are limited to ${MOBA_MAX_PLAYERS_PER_SIDE} players per side`,
  }),
  hostColor: MOBA_BLUE_HOST_COLOR,
  initialMap: () => MOBA_MAP_NAME,
  startBoxPresetIndex: 0,
  launch({ script, firstWorker, allocateWorker, lanes }) {
    const { modOptions, players, teams, ais } = script;
    if (!modOptions.tweakdefs9) {
      const isHeroOnly = modOptions.moba_commander_mode === 'hero_only';
      modOptions.tweakdefs9 = Buffer.from(buildMobaCommanderTweakDefs(isHeroOnly), 'utf8').toString('base64');
    }

    const hostPlayerNum = players.find(p => !p.spectator)?.playerNum ?? firstWorker ?? allocateWorker();
    for (const color of ['Blue', 'Red']) {
      const teamId = teams.length;
      const blue = color === 'Blue';
      teams.push({
        teamId, allyTeamId: blue ? 0 : 1, teamLeader: hostPlayerNum,
        rgbColor: blue ? [0.16, 0.56, 1.0] : [0.95, 0.22, 0.24],
        side: blue ? 'Armada' : 'Cortex', handicap: 0,
      });
      ais.push({
        aiIndex: ais.length, name: `${color}_Lane`, shortName: 'NullAI', hostPlayerNum, teamId,
      });
      modOptions[`moba_${color.toLowerCase()}_lane_team`] = String(teamId);
    }
    if (lanes.length > 0) {
      lanes.sort((a, b) => a.teamId - b.teamId);
      modOptions.moba_team_lanes = sanitizeTdfValue(lanes.map(entry => `${entry.teamId}:${entry.lane}`).join(','));
    }
  },
};
