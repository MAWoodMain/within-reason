import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { normalizeSiegeOptions, siegeModOptions } from '@within-reason/shared';
import { generateCustomStartScript } from '../src/orchestrator/scriptGenerator.js';
import { type CreateCustomRoomOptions, RoomError, RoomManager } from '../src/rooms/roomManager.js';

const roomOptions: CreateCustomRoomOptions = {
  engineVersion: '2026.09.03',
  gameType: 'Beyond All Reason test-1',
  gameMode: 'siege',
  mapName: 'Supreme Isthmus v2.1',
  mapFileName: 'supreme_isthmus_v2.1.sd7',
  hostName: 'Alice',
};
const west = { left: 0, top: 0, right: 0.25, bottom: 1 };
const east = { left: 0.75, top: 0, right: 1, bottom: 1 };
const locked = expect.objectContaining({ code: 'SIEGE_LOCKED' });

describe('Hell Raptors rooms', () => {
  let rooms: RoomManager;
  beforeEach(() => { rooms = new RoomManager(); });
  afterEach(() => rooms.dispose());

  function createLobby(options: Partial<CreateCustomRoomOptions> = {}) {
    const room = rooms.createCustomRoom({ ...roomOptions, ...options });
    rooms.setMemberConnected(room.roomId, room.memberId, true);
    return room;
  }

  function joinDefender(roomId: string, name: string) {
    const guest = rooms.joinRoom(roomId, '', name);
    rooms.setMemberConnected(roomId, guest.memberId, true);
    return guest;
  }

  it('keeps the chosen map editable and exposes only one allied side before launch', () => {
    const { roomId, memberId, state } = createLobby();
    const lobby = state.customLobby!;
    expect(lobby).toMatchObject({
      gameMode: 'siege', mapName: roomOptions.mapName, mapFileName: roomOptions.mapFileName,
      startPosType: 2, isFfa: false,
      modOptions: { siege_preset: 'normal', siege_queens: '12' },
    });
    expect(lobby.allyTeams).toEqual([{ allyTeamId: 0, name: 'Defenders', startBox: west }]);
    expect(state.slots).toMatchObject([{ mode: 'human', allyTeamId: 0 }]);

    const map = { mapName: 'Comet Catcher Redux', mapFileName: 'comet_catcher_redux.sd7' };
    const updated = rooms.updateCustomConfig(roomId, memberId, map);
    expect(updated.customLobby).toMatchObject({ ...map, allyTeams: lobby.allyTeams });
    expect(rooms.listRooms()).toMatchObject([{ gameMode: 'siege', mapName: map.mapName }]);
    expect(rooms.buildCustomLaunchPlan(roomId).customScriptInput.mapName).toBe(map.mapName);
    const nameOnly = rooms.updateCustomConfig(roomId, memberId, { mapName: 'Other map' });
    expect(nameOnly.customLobby!.mapFileName).toBeUndefined();
  });

  it('rejects incompatible settings at creation and on lobby edits without partial changes', () => {
    const incompatible: Partial<CreateCustomRoomOptions>[] = [
      { isFfa: true },
      { tierStart: { tier: 't2', ecoScale: 1 } },
      { enabledCustomUnits: ['zzz_column_marshal', 'zzz_dust_rebel'] },
      { startPosType: 0 },
      { allyTeams: [{ allyTeamId: 0, name: 'Other', startBox: east }] },
      { startBoxPresetIndex: 0 },
      { startBoxesSetEncoded: 'override' },
    ];
    const bot = { allyTeamId: 0, aiShortName: 'BARb' };
    for (const patch of [...incompatible, { initialBots: [bot] }]) {
      expect(() => rooms.createCustomRoom({ ...roomOptions, ...patch })).toThrow(locked);
    }
    expect(rooms.listRooms()).toHaveLength(0);

    const { roomId, memberId } = createLobby();
    const before = rooms.getRoomState(roomId);
    for (const patch of incompatible) {
      expect(() => rooms.updateCustomConfig(roomId, memberId, { mapName: 'Changed', ...patch })).toThrow(locked);
    }
    expect(() => rooms.addAiSlot(roomId, memberId, bot)).toThrow(locked);
    expect(() => rooms.setAllyTeamCount(roomId, memberId, 2)).toThrow(locked);
    expect(() => rooms.moveToTeam(roomId, memberId, 1)).toThrow(locked);
    expect(() => rooms.updateSlotSettings(roomId, memberId, { faction: 'Dust Column' })).toThrow(RoomError);
    expect(() => rooms.updateSlotSettings(roomId, memberId, { faction: 'Cortex', handicap: 50 })).toThrow(locked);
    expect(rooms.getRoomState(roomId)).toEqual(before);
  });

  it('blocks launch while a ready defender is offline and ignores disconnected spectators', () => {
    const { roomId, memberId } = createLobby();
    const guest = joinDefender(roomId, 'Bob');
    rooms.joinRoom(roomId, '', 'Watcher', { asSpectator: true });
    rooms.setReady(roomId, memberId, true);
    rooms.setReady(roomId, guest.memberId, true);
    rooms.setMemberConnected(roomId, guest.memberId, false);
    expect(() => rooms.buildCustomLaunchPlan(roomId)).toThrow(expect.objectContaining({ code: 'SIEGE_DISCONNECTED' }));
    rooms.setMemberConnected(roomId, guest.memberId, true);
    expect(rooms.buildCustomLaunchPlan(roomId).customScriptInput.teams.map(t => t.handicap)).toEqual([0, 0, 0]);
  });

  it('normalizes only siege options and resets old overrides when changing presets', () => {
    const { roomId, memberId, state } = createLobby({
      modOptions: { siege_queens: '42', siege_hp: '3', tweakdefs9: 'unsafe', raptor_difficulty: 'easy' },
    });
    expect(state.customLobby!.modOptions).toEqual(normalizeSiegeOptions({ siege_queens: '42', siege_hp: '3' }));
    const guest = joinDefender(roomId, 'Bob');
    const patch = { siege_preset: 'hard', siege_grace: '4' };
    expect(() => rooms.setModOptions(roomId, guest.memberId, patch)).toThrow(expect.objectContaining({ code: 'FORBIDDEN' }));
    const hard = rooms.setModOptions(roomId, memberId, patch);
    expect(hard.customLobby!.modOptions).toEqual(normalizeSiegeOptions(patch));
    expect(hard.customLobby!.modOptions.siege_queens).toBe('20');
    expect(rooms.buildCustomLaunchPlan(roomId).customScriptInput.modOptions)
      .toMatchObject({ raptor_queen_count: '20', siege_grace: '4' });

    const replaced = rooms.setModOptions(roomId, memberId, {
      siege_waves: 'none', siege_support: '0', mapmetadata_startboxes_set: 'override', tweakdefs: 'unsafe',
    }, true);
    expect(replaced.customLobby!.modOptions).toEqual(normalizeSiegeOptions({ siege_waves: 'none', siege_support: '0' }));
    const reset = rooms.setModOptions(roomId, memberId, { siege_support: null });
    expect(reset.customLobby!.modOptions).toMatchObject({ siege_support: '1', siege_waves: 'none' });
    expect(() => rooms.setModOptions(roomId, memberId, { siege_waves: 'air;other=1' }))
      .toThrow(expect.objectContaining({ code: 'INVALID_MOD_OPTION' }));
    rooms.updateMatchStatus(roomId, 'WAITING_FOR_CLIENTS');
    expect(() => rooms.setModOptions(roomId, memberId, patch)).toThrow(RoomError);
  });

  it('starts solo against one native RaptorsAI and serializes only trusted engine settings', () => {
    const options = { siege_queens: '9', siege_grace: '5', siege_waves: 'air,artillery' };
    const { roomId } = createLobby({
      modOptions: {
        ...options, raptor_difficulty: 'easy', raptor_queen_count: '100',
        tweakdefs9: 'unsafe', mapmetadata_startbox_override: 'override',
      },
    });
    const { customWorkers, customScriptInput: input, hostPort } = rooms.buildCustomLaunchPlan(roomId);
    expect(customWorkers).toEqual([]);
    expect(input.players).toMatchObject([{ playerNum: 0, spectator: false, teamId: 0 }]);
    expect(input.ais).toMatchObject([{ aiIndex: 0, shortName: 'RaptorsAI', hostPlayerNum: 0, teamId: 1 }]);
    expect(input.allyTeams).toEqual([
      { allyTeamId: 0, startBox: west },
      { allyTeamId: 1, startBox: east },
    ]);
    expect(input.modOptions).toEqual(siegeModOptions(options));
    const script = generateCustomStartScript({ ...input, hostPort });
    expect(script).toContain('StartPosType=2;');
    expect(script).toContain('NumTeams=2;');
    expect(script).toContain('NumAllyTeams=2;');
    expect(script).toContain('ShortName=RaptorsAI;');
    expect(script).toContain('siege_queens=9;');
    expect(script).toContain('siege_waves=air,artillery;');
    expect(script).toContain('raptor_difficulty=epic;');
    expect(script).toContain('raptor_queen_count=9;');
    expect(script).toContain('raptor_raptorstart=initialbox;');
    expect(script).not.toMatch(/tweakdefs|mapmetadata_startbox_override=override|zzz_wr_draft_players/);
  });

  it('requires a defender and assigns the AI to the first active player even when the host watches', () => {
    const { roomId, memberId } = createLobby();
    rooms.claimSpectator(roomId, memberId);
    expect(() => rooms.buildCustomLaunchPlan(roomId)).toThrow(expect.objectContaining({ code: 'NO_PARTICIPANTS' }));
    const first = joinDefender(roomId, 'Bob');
    rooms.joinRoom(roomId, '', 'Viewer', { asSpectator: true });
    const second = joinDefender(roomId, 'Carol');
    rooms.updateSlotSettings(roomId, first.memberId, { faction: 'Armada' });
    rooms.updateSlotSettings(roomId, second.memberId, { faction: 'Cortex' });

    const { customWorkers, customScriptInput: input, hostPort } = rooms.buildCustomLaunchPlan(roomId);
    expect(customWorkers).toEqual([]);
    expect(input.players).toMatchObject([
      { spectator: true }, { spectator: false, teamId: 0 },
      { spectator: true }, { spectator: false, teamId: 1 },
    ]);
    expect(input.teams).toMatchObject([
      { teamId: 0, teamLeader: 1, allyTeamId: 0, side: 'Armada' },
      { teamId: 1, teamLeader: 3, allyTeamId: 0, side: 'Cortex' },
      { teamId: 2, teamLeader: 1, allyTeamId: 1 },
    ]);
    expect(input.ais).toMatchObject([{ shortName: 'RaptorsAI', hostPlayerNum: 1, teamId: 2 }]);
    const script = generateCustomStartScript({ ...input, hostPort });
    expect(script).toContain('NumPlayers=4;');
    expect(script).toContain('NumTeams=3;');
    expect(script).toMatch(/\[AI0\][^}]*Host=1;\s+Team=2;/);
  });
});
