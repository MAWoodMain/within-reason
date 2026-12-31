import { TD_DEFAULT_MOD_OPTIONS, TD_VERSUS_MAX_PLAYERS, TD_VERSUS_MAX_UNITS, tdMapForLayout } from '@within-reason/shared';
import { RoomError } from '../roomModel.js';
import {
  applyTdRules, cloneTdLockedAllyTeams, isTdVersus, requireTdVersusBuiltInUnits, validateTdConfig, validateTdVersusSeats,
} from '../tdRules.js';
import { buildTdTweakDefs } from '../tdTweakDefs.js';
import { addWaveTeam, setWaveAlliances } from './waves.js';
import type { RoomRules } from './types.js';

export const tdRules: RoomRules = {
  title: options => `Tower Defense (${options.td_variant === 'versus' ? 'Versus' : 'Co-op'})`,
  defaults: TD_DEFAULT_MOD_OPTIONS,
  normalize: applyTdRules,
  validate: validateTdConfig,
  fixedTeams: options => cloneTdLockedAllyTeams(options.td_variant === 'versus'),
  fixedMap: options => tdMapForLayout(options.td_layout),
  startPosType: 0,
  teamCountLock: 'Tower Defense mode uses one ally team for defenders',
  startBoxPresetIndex: 0,
  teamSeats: lobby => isTdVersus(lobby) ? {
    limit: TD_VERSUS_MAX_PLAYERS,
    full: `All ${TD_VERSUS_MAX_PLAYERS} Versus lanes are occupied`,
  } : undefined,
  preservePlayerNumbers: isTdVersus,
  initialMap(requested, options) {
    if (options.td_variant !== 'versus') return tdMapForLayout(options.td_layout).name;
    if (requested == null) return tdMapForLayout('versus').name;
    if (typeof requested !== 'string') throw new RoomError('TD_LOCKED', 'Invalid Versus map', 400);
    return requested;
  },
  validateRoster({ lobby, slots, disconnected }) {
    if (!isTdVersus(lobby)) return;
    validateTdVersusSeats(slots, true);
    if (disconnected) {
      throw new RoomError('TD_VERSUS_DISCONNECTED', 'All Versus defenders must be connected to start', 400);
    }
    requireTdVersusBuiltInUnits(lobby.enabledCustomUnits);
  },
  launch({ script, allocateWorker, defenderColor }) {
    const { modOptions, teams, players, ais } = script;
    if (modOptions.td_variant === 'versus') {
      modOptions.maxunits = TD_VERSUS_MAX_UNITS;
      modOptions.td_team_lanes = teams.map(({ teamId }) => `${teamId}:${teamId + 1}`).join(',');
    }
    if (!modOptions.tweakdefs9) {
      modOptions.tweakdefs9 = Buffer.from(buildTdTweakDefs(), 'utf8').toString('base64');
    }
    let hostPlayerNum = players.find(p => !p.spectator)?.playerNum;
    if (hostPlayerNum === undefined) {
      hostPlayerNum = allocateWorker();
      teams.push({
        teamId: 0, allyTeamId: 0, teamLeader: hostPlayerNum,
        rgbColor: defenderColor, side: 'Armada', handicap: 0,
      });
      ais.push({ aiIndex: ais.length, name: 'TD_Defenders', shortName: 'NullAI', hostPlayerNum, teamId: 0 });
    }
    modOptions.td_player_team = '0';
    modOptions.td_creep_team = String(addWaveTeam(script, 'TD_Creeps', hostPlayerNum));
    setWaveAlliances(script);
  },
};
