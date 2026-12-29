import { describe, expect, it } from 'vitest';
import { CUSTOM_GAME_MODES, GAME_MODES, RTD_MAP_NAME } from '@within-reason/shared';
import { lastTollMap, RoomManager } from '../src/rooms/roomManager.js';

describe('room mode rules across creation, edits and launch', () => {
  it.each(CUSTOM_GAME_MODES)('keeps %s settings and unlocked actions consistent', gameMode => {
    const rooms = new RoomManager();
    try {
      const { roomId, memberId, state } = rooms.createCustomRoom({
        gameMode, engineVersion: 'test', gameType: 'Beyond All Reason test',
        mapName: gameMode === 'lasttoll' ? lastTollMap('1').name : RTD_MAP_NAME,
      });
      const lobby = state.customLobby!;
      rooms.setMemberConnected(roomId, memberId, true);

      // Passing existing values through the edit path must preserve mode defaults.
      const updated = rooms.setModOptions(roomId, memberId, lobby.modOptions, true);
      expect(updated.customLobby).toEqual(lobby);
      if (gameMode === 'armsrace') {
        rooms.addAiSlot(roomId, memberId, { allyTeamId: 1, aiShortName: 'BARb' });
      }
      const plan = rooms.buildCustomLaunchPlan(roomId);
      expect(plan.customScriptInput.mapName).toBe(lobby.mapName);
      expect(rooms.getRoomState(roomId).customLobby).toEqual(lobby);

      const addBot = () => rooms.addAiSlot(roomId, memberId, { allyTeamId: 0, aiShortName: 'BARb' });
      if (GAME_MODES[gameMode].allowsAi) {
        expect(addBot().slots.at(-1)?.mode).toBe('ai');
      } else {
        expect(addBot).toThrow(expect.objectContaining({ code: gameMode.toUpperCase() + '_LOCKED' }));
      }

      const resize = () => rooms.setAllyTeamCount(roomId, memberId, 3);
      if (gameMode === 'standard' || gameMode === 'armsrace') expect(resize().customLobby?.allyTeams).toHaveLength(3);
      else expect(resize).toThrow(expect.objectContaining({ code: gameMode.toUpperCase() + '_LOCKED' }));
    } finally {
      rooms.dispose();
    }
  });
});
