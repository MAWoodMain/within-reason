import type { CustomAllyTeamConfig } from '@within-reason/shared';
import type { CustomLaunchPlan } from '../roomModel.js';

type Script = CustomLaunchPlan['customScriptInput'];

function centralBox() {
  return { left: 0.2, top: 0.2, right: 0.8, bottom: 0.8 };
}

export function centralTeam(name: string): CustomAllyTeamConfig[] {
  return [{ allyTeamId: 0, name, startBox: centralBox() }];
}

export function setWaveAlliances(script: Script): void {
  script.allyTeams = [
    { allyTeamId: 0, startBox: script.allyTeams[0]?.startBox ?? centralBox() },
    { allyTeamId: 1, startBox: { left: 0, top: 0, right: 0.1, bottom: 0.1 } },
  ];
}

// The synced director needs a hostile Lua AI in the script, never in the lobby.
export function addWaveTeam(
  script: Script, name: string, hostPlayerNum: number, shortName = 'NullAI', allyTeamId = 1,
): number {
  const teamId = script.teams.length;
  script.teams.push({
    teamId, allyTeamId, teamLeader: hostPlayerNum,
    rgbColor: [0.95, 0.22, 0.24], side: 'Cortex', handicap: 0,
  });
  script.ais.push({ aiIndex: script.ais.length, name, shortName, hostPlayerNum, teamId });
  return teamId;
}
