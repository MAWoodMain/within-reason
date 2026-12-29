import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type LobbyPresetBot, type MutatorArchiveSpec } from '@within-reason/shared';
import { lastTollMap, RoomError, RoomManager } from '../src/rooms/roomManager.js';

const options = {
  engineVersion: 'test',
  gameType: 'Beyond All Reason test',
  mapName: 'Red Comet',
};
const bot: LobbyPresetBot = { allyTeamId: 1, aiShortName: 'BARb', aiKind: 'skirmish' };
const preset = {
  presetName: 'Fast start',
  updates: { startmetal: '2000' },
  config: { mapName: 'Blue Comet' },
};
const archive: MutatorArchiveSpec = {
  id: 'test', name: 'Test', fileName: 'test.sdz', sha256: 'b'.repeat(64),
  downloadUrl: '/test.sdz', gameType: 'Test',
};

describe('atomic lobby edits', () => {
  let rooms: RoomManager;
  beforeEach(() => { rooms = new RoomManager(); });
  afterEach(() => rooms.dispose());

  it('discards earlier field edits when a later field fails validation', () => {
    const { roomId, memberId, state } = rooms.createCustomRoom(options);
    expect(() => rooms.updateCustomConfig(roomId, memberId, {
      title: 'Changed', mapName: '',
    })).toThrow(RoomError);
    expect(() => rooms.updateSlotSettings(roomId, memberId, {
      faction: 'Cortex', rgbColor: [0, NaN, 0],
    })).toThrow(RoomError);
    expect(() => rooms.setAllyTeamCount(roomId, memberId, 4, undefined, -1)).toThrow(RoomError);
    expect(() => rooms.setModOptions(roomId, memberId, preset.updates, true, preset.presetName, {
      mapName: 'Changed', startBoxPresetIndex: -1,
    })).toThrow(RoomError);
    expect(rooms.getRoomState(roomId)).toEqual(state);
    expect(rooms.listRooms()[0].title).toBe(state.title);
  });

  it('rejects incompatible start boxes and a later invalid bot without changing the room', () => {
    const { roomId, memberId } = rooms.createCustomRoom({
      ...options, initialBots: [bot], modOptions: { startenergy: '500' },
    });
    rooms.joinRoom(roomId, '', 'Guest');
    const state = rooms.setReady(roomId, memberId, true);
    const players = rooms.buildCustomLaunchPlan(roomId).customScriptInput.players.filter(p => !p.spectator);
    const teams = state.customLobby!.allyTeams;
    expect(() => rooms.applyPreset(roomId, memberId, {
      ...preset, config: { allyTeams: [...teams, ...teams] },
    })).toThrow(expect.objectContaining({ code: 'INVALID_ALLY_TEAM_COUNT' }));
    expect(() => rooms.applyPreset(roomId, memberId, {
      ...preset,
      config: { ...preset.config, title: 'Changed', mutators: [archive] },
      bots: [bot, { ...bot, allyTeamId: 2 }],
    })).toThrow(expect.objectContaining({ code: 'INVALID_ALLY_TEAM' }));
    expect(rooms.getRoomState(roomId)).toEqual(state);
    expect(rooms.buildCustomLaunchPlan(roomId).customScriptInput.players.filter(p => !p.spectator))
      .toEqual(players);
  });

  it('checks preset permissions and validates new bots against the proposed tier', () => {
    const { roomId, memberId } = rooms.createCustomRoom(options);
    const guest = rooms.joinRoom(roomId, '', 'Guest');
    expect(() => rooms.applyPreset(roomId, guest.memberId, preset))
      .toThrow(expect.objectContaining({ code: 'FORBIDDEN' }));
    const before = rooms.grantEditAccess(roomId, memberId, guest.memberId);
    expect(() => rooms.applyPreset(roomId, guest.memberId, {
      ...preset, config: { tierStart: { tier: 't3', ecoScale: 1 } },
      bots: [{ ...bot, startBranch: 'sea' }],
    })).toThrow(RoomError);
    expect(rooms.getRoomState(roomId)).toEqual(before);
    rooms.updateMatchStatus(roomId, 'LIVE');
    expect(() => rooms.applyPreset(roomId, memberId, preset))
      .toThrow(expect.objectContaining({ code: 'MATCH_ACTIVE' }));
  });

  it('preserves the current FFA layout when replacing bots would discard preset boxes', () => {
    const { roomId, memberId, state } = rooms.createCustomRoom({
      ...options, isFfa: true, initialBots: [bot],
    });
    expect(() => rooms.applyPreset(roomId, memberId, {
      ...preset,
      config: { allyTeams: state.customLobby!.allyTeams },
      bots: [bot, bot],
    })).toThrow(expect.objectContaining({ code: 'INVALID_ALLY_TEAM_COUNT' }));
    expect(rooms.getRoomState(roomId)).toEqual(state);
  });

  it('rolls back readiness and mission changes when a campaign preset includes bots', () => {
    const { roomId, memberId } = rooms.createCustomRoom({
      ...options, gameMode: 'lasttoll', mapName: lastTollMap('1').name,
    });
    const state = rooms.setReady(roomId, memberId, true);
    expect(() => rooms.applyPreset(roomId, memberId, {
      presetName: 'Next', updates: { lt_mission: '2' }, bots: [bot],
    })).toThrow(expect.objectContaining({ code: 'LASTTOLL_LOCKED' }));
    expect(rooms.getRoomState(roomId)).toEqual(state);
  });

  it('replaces options and bots together, preserving bots when omitted and clearing with []', () => {
    const { roomId, memberId } = rooms.createCustomRoom({
      ...options, mapFileName: 'old.sd7', initialBots: [bot, bot], modOptions: { startenergy: '500' },
    });
    const state = rooms.applyPreset(roomId, memberId, {
      ...preset, bots: [{ ...bot, aiOptions: { profile: 'easy' } }],
    });
    expect(state.customLobby).toMatchObject({ presetName: preset.presetName, ...preset.config });
    expect(state.customLobby?.mapFileName).toBeUndefined();
    expect(state.customLobby?.modOptions).toEqual(preset.updates);
    expect(state.slots).toMatchObject([{ mode: 'human' }, { mode: 'ai', aiOptions: { profile: 'easy' } }]);
    expect(rooms.buildCustomLaunchPlan(roomId).customScriptInput.ais[0].options).toEqual({ profile: 'easy' });
    expect(rooms.applyPreset(roomId, memberId, preset).slots).toEqual(state.slots);
    expect(rooms.applyPreset(roomId, memberId, { ...preset, bots: [] }).slots).toHaveLength(1);
  });

  it('retains the mandatory Scavengers opponent even with an empty bot list', () => {
    const { roomId, memberId, state } = rooms.createCustomRoom({ ...options, gameMode: 'scav' });
    const next = rooms.applyPreset(roomId, memberId, { presetName: 'Default', updates: {}, bots: [] });
    expect(next.slots).toEqual(state.slots);
    expect(next.slots[1].aiShortName).toBe('ScavengersAI');
  });

  it('publishes only the active attempt archives and preserves player readiness', () => {
    const { roomId, memberId } = rooms.createCustomRoom(options);
    rooms.setReady(roomId, memberId, true);
    rooms.beginMatchAttempt(roomId, 8452, 'new');
    rooms.setAttemptMutators(roomId, 'new', [archive]);
    expect(() => rooms.setAttemptMutators(roomId, 'old', [])).toThrow(RoomError);
    const state = rooms.getRoomState(roomId);
    expect(state.customLobby?.mutators).toEqual([archive]);
    expect(state.members[0].ready).toBe(true);
    rooms.clearMatchAttempt(roomId, 'new');
    expect(() => rooms.setAttemptMutators(roomId, 'new', [])).toThrow(RoomError);
  });

  it('normalizes unknown TD options before broadcasting and launching', () => {
    const unknown = { td_difficulty: 'unknown', td_wave_preset: 'retired' };
    const defaults = { td_difficulty: 'normal', td_wave_preset: 'standard_30' };
    const valid = { td_difficulty: 'casual', td_wave_preset: 'quick_15' };
    const { roomId, memberId, state } = rooms.createCustomRoom({
      ...options, gameMode: 'td', modOptions: unknown,
    });
    expect(state.customLobby?.modOptions).toMatchObject(defaults);
    expect(rooms.setModOptions(roomId, memberId, valid).customLobby?.modOptions).toMatchObject(valid);
    expect(rooms.setModOptions(roomId, memberId, unknown).customLobby?.modOptions).toMatchObject(defaults);
    expect(rooms.buildCustomLaunchPlan(roomId).customScriptInput.modOptions).toMatchObject(defaults);
  });
});
