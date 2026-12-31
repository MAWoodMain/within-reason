import { describe, expect, it } from 'vitest';
import { RTD_MAP_NAME } from '@within-reason/shared';
import { RoomManager, lastTollMap } from '../src/rooms/roomManager.js';

describe('scenario launch isolation', () => {
  it.each([
    ['moba', ['Blue_Lane', 'Red_Lane']],
    ['td', ['TD_Creeps']],
    ['rtd', ['Fortress']],
    ['glasswake', ['Glasswake']],
    ['lasttoll', ['The Assessor']],
    ['siege', ['Hell Raptors']],
  ] as const)('creates fresh %s script teams on each launch', (gameMode, names) => {
    const rooms = new RoomManager();
    try {
      const { roomId, memberId } = rooms.createCustomRoom({
        gameMode, engineVersion: 'test', gameType: 'Beyond All Reason test',
        mapName: gameMode === 'lasttoll' ? lastTollMap('1').name : RTD_MAP_NAME,
      });
      rooms.setMemberConnected(roomId, memberId, true);
      const first = rooms.buildCustomLaunchPlan(roomId).customScriptInput;
      expect(first.ais.map(ai => ai.name)).toEqual(names);
      for (const [i, ai] of first.ais.entries()) {
        expect(ai.aiIndex).toBe(i);
        expect(first.teams[ai.teamId].teamId).toBe(i + 1);
        expect(first.players[ai.hostPlayerNum].spectator).toBe(false);
      }
      const copy = structuredClone(first);
      first.allyTeams[0].startBox.left = -1;
      first.teams.push(first.teams[0]);
      first.ais.length = 0;
      first.modOptions.unrelated = '1';
      expect(rooms.buildCustomLaunchPlan(roomId).customScriptInput).toEqual(copy);
      expect(rooms.getRoomState(roomId).slots).toHaveLength(1);
    } finally {
      rooms.dispose();
    }
  });

  it('strips reserved mode settings case-insensitively without changing saved lobby options', () => {
    const rooms = new RoomManager();
    try {
      const modOptions = { GW_waves: '10', Lt_Mission: '2', RTD_style: 'coop', WR_ArmsRace: '1', wr_armsrace_other: 'keep' };
      const { roomId } = rooms.createCustomRoom({
        gameMode: 'standard', engineVersion: 'test', gameType: 'Beyond All Reason test',
        mapName: RTD_MAP_NAME, modOptions: { ...modOptions },
      });
      const script = rooms.buildCustomLaunchPlan(roomId).customScriptInput;
      expect(script.modOptions).toEqual({ wr_armsrace_other: 'keep' });
      expect(rooms.getRoomState(roomId).customLobby?.modOptions).toEqual(modOptions);
    } finally {
      rooms.dispose();
    }
  });
});
