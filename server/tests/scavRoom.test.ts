import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { SCAV_DEFAULT_MOD_OPTIONS } from '@within-reason/shared';
import { generateCustomStartScript } from '../src/orchestrator/scriptGenerator.js';
import { RoomManager, type CreateCustomRoomOptions } from '../src/rooms/roomManager.js';

const siege: CreateCustomRoomOptions = {
  engineVersion: '2026.09.03',
  gameType: 'Beyond All Reason test',
  gameMode: 'scav',
  mapName: 'Red Comet Remake 1.8',
  hostName: 'Alice',
};

const locked = expect.objectContaining({ code: 'SCAV_LOCKED' });

describe('Scavenger Siege rooms', () => {
  let rooms: RoomManager;
  beforeEach(() => { rooms = new RoomManager(); });
  afterEach(() => rooms.dispose());

  it('starts solo against one native Lua opponent without an AI worker', () => {
    const { roomId, memberId, state } = rooms.createCustomRoom(siege);
    expect(state.customLobby).toMatchObject({
      gameMode: 'scav', mapName: siege.mapName, isFfa: false, startPosType: 2,
      allyTeams: [{ allyTeamId: 0, name: 'Defenders' }, { allyTeamId: 1, name: 'Scavengers' }],
      modOptions: SCAV_DEFAULT_MOD_OPTIONS,
    });
    expect(state.slots).toMatchObject([
      { mode: 'human', claimedByMemberId: memberId, allyTeamId: 0 },
      { mode: 'ai', aiShortName: 'ScavengersAI', aiKind: 'lua', allyTeamId: 1 },
    ]);
    rooms.setMemberConnected(roomId, memberId, true);
    expect(rooms.setReady(roomId, memberId, true).members).toMatchObject([{ ready: true }]);
    const plan = rooms.buildCustomLaunchPlan(roomId);
    expect(plan.customWorkers).toEqual([]);
    expect(plan.customScriptInput.ais).toMatchObject([
      { shortName: 'ScavengersAI', hostPlayerNum: 0, teamId: 1 },
    ]);
    expect(plan.customScriptInput.teams).toMatchObject([
      { teamId: 0, allyTeamId: 0 }, { teamId: 1, allyTeamId: 1 },
    ]);
  });

  it('keeps each co-op player on a separate defender team even with a spectating host', () => {
    const { roomId, memberId } = rooms.createCustomRoom(siege);
    rooms.joinRoom(roomId, '', 'Bob');
    rooms.joinRoom(roomId, '', 'Carla');
    expect(rooms.getRoomState(roomId).slots.map(s => s.allyTeamId)).toEqual([0, 0, 0, 1]);
    rooms.claimSpectator(roomId, memberId);
    expect(rooms.listRooms()).toMatchObject([{ gameMode: 'scav', humanPlayerCount: 2 }]);

    rooms.updateCustomConfig(roomId, memberId, { tierStart: { tier: 't2', ecoScale: 1 } });
    rooms.updateSlotSettings(roomId, memberId, { playerNum: 1, faction: 'Cortex', startBranch: 'air' });
    rooms.setModOptions(roomId, memberId, { scav_difficulty: 'hard', siege_hp: '1.5' }, true);
    rooms.setModOptions(roomId, memberId, { siege_wave_air: '0' });
    const { customScriptInput: input, hostPort } = rooms.buildCustomLaunchPlan(roomId);
    expect(input.players).toMatchObject([
      { name: 'Alice', spectator: true },
      { name: 'Bob', spectator: false, teamId: 0 },
      { name: 'Carla', spectator: false, teamId: 1 },
    ]);
    expect(input.teams).toMatchObject([
      { teamId: 0, allyTeamId: 0, side: 'Cortex' },
      { teamId: 1, allyTeamId: 0 },
      { teamId: 2, allyTeamId: 1 },
    ]);
    const script = generateCustomStartScript({ ...input, hostPort });
    expect(script).toMatch(/\[AI0\][^}]*ShortName=ScavengersAI;\s+Host=1;\s+Team=2;/);
    expect(script).toContain('scav_siege=1;');
    expect(script).toContain('scav_difficulty=hard;');
    expect(script).toContain('siege_hp=1.5;');
    expect(script).toContain('siege_wave_air=0;');
    expect(script).toContain('zzz_tier_start_team_branches=0:air,1:auto;');
  });

  it('only lets spectators return as defenders and needs a defender to start', () => {
    const { roomId, memberId } = rooms.createCustomRoom(siege);
    const guest = rooms.joinRoom(roomId, '', 'Bob', { asSpectator: true });
    rooms.claimSpectator(roomId, memberId);
    expect(() => rooms.buildCustomLaunchPlan(roomId)).toThrow(
      expect.objectContaining({ code: 'NO_PARTICIPANTS' }),
    );
    expect(() => rooms.moveToTeam(roomId, guest.memberId, 1)).toThrow(locked);
    expect(() => rooms.moveToTeam(roomId, memberId, 1, 1)).toThrow(locked);
    const state = rooms.moveToTeam(roomId, guest.memberId, 0);
    expect(state.slots[1]).toMatchObject({ mode: 'human', allyTeamId: 0 });
    expect(rooms.buildCustomLaunchPlan(roomId).customScriptInput.ais[0].hostPlayerNum).toBe(1);
  });

  it('protects the enemy slot and team arrangement from host and editor changes', () => {
    const { roomId, memberId } = rooms.createCustomRoom(siege);
    const editor = rooms.joinRoom(roomId, '', 'Bob');
    const before = rooms.grantEditAccess(roomId, memberId, editor.memberId);
    const playerNum = before.slots.find(s => s.mode === 'ai')!.playerNum;
    expect(() => rooms.removeSlot(roomId, memberId, playerNum)).toThrow(locked);
    expect(() => rooms.updateSlotSettings(roomId, editor.memberId, {
      playerNum, aiShortName: 'BARb', aiKind: 'skirmish',
    })).toThrow(locked);
    expect(() => rooms.moveToTeam(roomId, memberId, 0, playerNum)).toThrow(locked);
    expect(() => rooms.moveToTeam(roomId, editor.memberId, 1)).toThrow(locked);
    expect(() => rooms.addAiSlot(roomId, memberId, { allyTeamId: 0, aiShortName: 'BARb' })).toThrow(locked);
    expect(() => rooms.balanceTeams(roomId, memberId)).toThrow(locked);
    expect(() => rooms.setAllyTeamCount(roomId, memberId, 3)).toThrow(locked);
    expect(rooms.getRoomState(roomId).slots).toEqual(before.slots);
  });

  it('rejects invalid settings at creation and during edits without changing the room', () => {
    const { roomId, memberId, state } = rooms.createCustomRoom(siege);
    const allyTeams = state.customLobby!.allyTeams.slice(0, 1);
    for (const patch of [{ isFfa: true }, { startPosType: 0 as const }, { allyTeams }]) {
      expect(() => rooms.createCustomRoom({ ...siege, ...patch })).toThrow(locked);
      expect(() => rooms.updateCustomConfig(roomId, memberId, patch)).toThrow(locked);
    }
    const initialBots = [{ allyTeamId: 1, aiShortName: 'ScavengersAI' }];
    expect(() => rooms.createCustomRoom({ ...siege, initialBots })).toThrow(locked);
    const invalidOptions: Record<string, string>[] = [
      { moba_mode: '1' }, { td_variant: 'versus' }, { siege_hp: '999' }, { scav_siege: '0' },
    ];
    for (const modOptions of invalidOptions) {
      expect(() => rooms.createCustomRoom({ ...siege, modOptions })).toThrow(locked);
      expect(() => rooms.setModOptions(roomId, memberId, modOptions)).toThrow(locked);
    }
    expect(rooms.getRoomState(roomId).customLobby).toEqual(state.customLobby);
    expect(rooms.listRoomIds()).toEqual([roomId]);
  });

  it('uses the chosen map and defender boxes instead of stale map presets', () => {
    const { roomId, memberId, state } = rooms.createCustomRoom(siege);
    const allyTeams = state.customLobby!.allyTeams;
    allyTeams[0].startBox = { left: 0, top: 0, right: 0.32, bottom: 1 };
    rooms.updateCustomConfig(roomId, memberId, {
      mapName: 'Supreme Isthmus v2.1', allyTeams, startBoxesSetEncoded: 'stale',
    });
    const { customScriptInput: input, hostPort } = rooms.buildCustomLaunchPlan(roomId);
    const script = generateCustomStartScript({ ...input, hostPort });
    expect(script).toContain('MapName=Supreme Isthmus v2.1;');
    expect(script).toMatch(/\[ALLYTEAM0\][^}]*StartRectRight=0\.3200;/);
    expect(script).toContain('mapmetadata_startbox_override=');
    expect(script).not.toContain('mapmetadata_startboxes_set=');
  });
});
