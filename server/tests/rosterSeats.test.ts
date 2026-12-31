import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ARMS_RACE_MAX_PLAYERS, MOBA_MAX_PLAYERS_PER_SIDE, TD_MAP_NAME, TD_VERSUS_MAX_PLAYERS } from '@within-reason/shared';
import { RoomManager } from '../src/rooms/roomManager.js';

const options = { engineVersion: 'test', gameType: 'Beyond All Reason test', mapName: TD_MAP_NAME };
const teamFull = expect.objectContaining({ code: 'TEAM_FULL' });

describe('custom lobby seat allocation', () => {
  let rooms: RoomManager;
  beforeEach(() => { rooms = new RoomManager(); });
  afterEach(() => rooms.dispose());

  it('applies MOBA side limits to mixed rosters, transfers, promotions and new bots', () => {
    const { roomId, memberId } = rooms.createCustomRoom({ ...options, gameMode: 'moba' });
    const addBot = (allyTeamId: number) => rooms.addAiSlot(roomId, memberId, { allyTeamId, aiShortName: 'BARb' });
    for (let i = 1; i < MOBA_MAX_PLAYERS_PER_SIDE; i++) addBot(0);
    const red = rooms.joinRoom(roomId, '', 'Red');
    expect(red.state.slots.find(slot => slot.claimedByMemberId === red.memberId)?.allyTeamId).toBe(1);
    for (let i = 1; i < MOBA_MAX_PLAYERS_PER_SIDE; i++) addBot(1);
    const viewer = rooms.joinRoom(roomId, '', 'Viewer');
    expect(viewer.joinedAsSpectator).toBe(true);
    expect(() => addBot(0)).toThrow(teamFull);
    expect(() => rooms.moveToTeam(roomId, red.memberId, 0)).toThrow(teamFull);
    expect(() => rooms.moveToTeam(roomId, viewer.memberId, 0)).toThrow(teamFull);
    expect(rooms.getRoomState(roomId)).toEqual(viewer.state);

    rooms.moveToTeam(roomId, memberId, 0);
    rooms.claimSpectator(roomId, memberId);
    const state = rooms.moveToTeam(roomId, viewer.memberId, 0);
    expect(state.slots.find(slot => slot.claimedByMemberId === viewer.memberId))
      .toMatchObject({ mode: 'human', allyTeamId: 0 });
    expect(() => addBot(0)).toThrow(teamFull);
  });

  it.each([
    { gameMode: 'armsrace', capacity: ARMS_RACE_MAX_PLAYERS, modOptions: undefined, destination: 1 },
    { gameMode: 'td', capacity: TD_VERSUS_MAX_PLAYERS, modOptions: { td_variant: 'versus' }, destination: 0 },
  ] as const)('reuses existing seats at capacity in $gameMode', ({ gameMode, capacity, modOptions, destination }) => {
    const { roomId, memberId } = rooms.createCustomRoom({ ...options, gameMode, modOptions });
    for (let i = 1; i < capacity; i++) {
      expect(rooms.joinRoom(roomId, '', `Guest ${i}`).joinedAsSpectator).toBe(false);
    }
    const viewer = rooms.joinRoom(roomId, '', 'Overflow');
    expect(viewer.joinedAsSpectator).toBe(true);
    rooms.moveToTeam(roomId, memberId, destination);
    expect(() => rooms.moveToTeam(roomId, viewer.memberId, 0)).toThrow(teamFull);
    rooms.claimSpectator(roomId, memberId);
    const state = rooms.moveToTeam(roomId, viewer.memberId, 0);
    expect(state.slots.filter(slot => slot.mode === 'human')).toHaveLength(capacity);
  });
});
