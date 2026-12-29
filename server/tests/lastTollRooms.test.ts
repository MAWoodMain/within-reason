import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { LAST_TOLL_CAMPAIGN, LAST_TOLL_MAPS, LAST_TOLL_MISSIONS, LAST_TOLL_STARTS, type RoomState } from '@within-reason/shared';
import { createServerApp } from '../src/index.js';
import { generateCustomStartScript } from '../src/orchestrator/scriptGenerator.js';
import { RoomError, RoomManager } from '../src/rooms/roomManager.js';

const config = {
  gameMode: 'lasttoll',
  engineVersion: '2026.09.03',
  gameType: 'Beyond All Reason test-1',
  mapName: 'Muster Yard 1.0',
} as const;
const order = 'The Order of the Last Toll';
const locked = {
  lt_enabled: '1',
  deathmode: 'neverend',
  draft_mode: 'disabled',
  quick_start: 'disabled',
};

describe('The Forty-First Answer campaign rooms', () => {
  let rooms: RoomManager;
  beforeEach(() => {
    rooms = new RoomManager();
    return () => rooms.dispose();
  });

  it('defaults to Muster Yard with one High Cantor, a hostile NullAI and fixed positions', () => {
    const { roomId, memberId, state } = rooms.createCustomRoom(config);
    rooms.setMemberConnected(roomId, memberId, true);
    expect(rooms.listRooms()[0]).toMatchObject({ gameMode: 'lasttoll', title: 'The Forty-First Answer' });
    expect(state.customLobby).toMatchObject({
      mapFileName: 'lt_01_1.0.sd7',
      enabledCustomUnits: ['zzz_votive_commander'],
      isFfa: false, startPosType: 3, startBoxPresetIndex: null,
      allyTeams: [{ allyTeamId: 0, name: order }],
      modOptions: { ...locked, lt_mission: '1' },
    });
    expect(state.slots[0].faction).toBe(order);
    expect(state.customLobby).not.toHaveProperty('campaignUnlocked');
    const { hostPort, customWorkers, customScriptInput: input } = rooms.buildCustomLaunchPlan(roomId);
    expect(customWorkers).toHaveLength(0);
    expect(input.teams).toMatchObject([
      { teamId: 0, allyTeamId: 0, teamLeader: 0, side: order, startPos: LAST_TOLL_STARTS[0][0] },
      { teamId: 1, allyTeamId: 1, teamLeader: 0, side: 'Cortex', startPos: LAST_TOLL_STARTS[0][2] },
    ]);
    expect(input.ais).toMatchObject([{ teamId: 1, shortName: 'NullAI', name: 'The Assessor' }]);
    const script = generateCustomStartScript({ hostPort, ...input });
    for (const line of ['NumAllyTeams=2', 'lt_enabled=1', 'lt_mission=1', 'lt_enemy_team=1', 'StartPosType=3',
      'Side=' + order, 'StartPosX=1580', 'StartPosZ=3412', 'StartPosX=1300', 'StartPosZ=192']) {
      expect(script).toContain(line + ';');
    }
    expect(script).not.toContain('zzz_wr_draft_players');
  });

  it('requires each seated commander to be connected and allows a reconnected crew to start', () => {
    const { roomId, memberId } = rooms.createCustomRoom(config);
    const launch = () => rooms.buildCustomLaunchPlan(roomId);
    expect(launch).toThrow(/All Last Toll players must be connected/);
    rooms.setMemberConnected(roomId, memberId, true);
    const guest = rooms.joinRoom(roomId, '', 'Pip');
    rooms.setMemberConnected(roomId, guest.memberId, true);
    rooms.setReady(roomId, guest.memberId, true);
    rooms.setMemberConnected(roomId, guest.memberId, false);
    expect(launch).toThrow(/All Last Toll players must be connected/);
    rooms.setMemberConnected(roomId, guest.memberId, true);
    expect(launch().customScriptInput.players).toHaveLength(2);
  });

  it('keeps a maximum of two separate allied teams when a spectator swaps in', () => {
    const { roomId, memberId } = rooms.createCustomRoom(config);
    const guest = rooms.joinRoom(roomId, '', 'Mara');
    expect(guest.joinedAsSpectator).toBe(false);
    rooms.setMemberConnected(roomId, guest.memberId, true);
    const observer = rooms.joinRoom(roomId, '', 'Nel');
    expect(observer.joinedAsSpectator).toBe(true);
    expect(() => rooms.moveToTeam(roomId, observer.memberId, 0)).toThrow(RoomError);
    expect(() => rooms.moveToTeam(roomId, memberId, 0, 2)).toThrow(RoomError);
    rooms.claimSpectator(roomId, memberId);
    rooms.moveToTeam(roomId, observer.memberId, 0);
    rooms.setMemberConnected(roomId, observer.memberId, true);
    const { customScriptInput: input, campaignCommanders } = rooms.buildCustomLaunchPlan(roomId);
    expect(campaignCommanders).toEqual(new Map([[1, guest.memberId], [2, observer.memberId]]));
    expect(input.players).toMatchObject([
      { playerNum: 0, spectator: true },
      { playerNum: 1, teamId: 0, spectator: false },
      { playerNum: 2, teamId: 1, spectator: false },
    ]);
    expect(input.teams).toMatchObject([
      { teamId: 0, allyTeamId: 0, teamLeader: 1, side: order },
      { teamId: 1, allyTeamId: 0, teamLeader: 2, side: order },
      { teamId: 2, allyTeamId: 1, teamLeader: 1, side: 'Cortex' },
    ]);
    expect(input.teams.map(t => t.startPos)).toEqual(LAST_TOLL_STARTS[0]);
    expect(input.ais).toMatchObject([{ hostPlayerNum: 1, teamId: 2 }]);
    expect(input.modOptions.lt_enemy_team).toBe('2');
    rooms.updateMatchStatus(roomId, 'WAITING_FOR_CLIENTS');
    rooms.leaveRoom(roomId, observer.memberId);
    const next = rooms.joinRoom(roomId, '', 'Spectator');
    expect(next.liveSpectatorAuth?.playerNum).toBe(3);
    expect(next.joinedAsSpectator).toBe(true);
  });

  it('rejects an empty crew and preserves scenario locks across team and config edits', () => {
    const bot = { allyTeamId: 0, aiShortName: 'BARb' };
    const { roomId, memberId, state } = rooms.createCustomRoom(config);
    for (const patch of [
      { tierStart: { tier: 't2', ecoScale: 1 } as const }, { enabledCustomUnits: ['zzz_column_marshal'] },
      { isFfa: true }, { startPosType: 2 as const }, { allyTeams: [] }, { startBoxPresetIndex: 0 },
      { startBoxesSetEncoded: 'override' }, { mapOptions: { waterlevel: '10' } },
      { mapName: 'Mercy Basin 1.0' }, { mapFileName: 'different.sd7' },
    ]) {
      expect(() => rooms.createCustomRoom({ ...config, ...patch })).toThrow(RoomError);
      expect(() => rooms.updateCustomConfig(roomId, memberId, patch)).toThrow(RoomError);
    }
    expect(() => rooms.createCustomRoom({ ...config, initialBots: [bot] })).toThrow(RoomError);
    expect(() => rooms.addAiSlot(roomId, memberId, bot)).toThrow(RoomError);
    expect(() => rooms.setAllyTeamCount(roomId, memberId, 2)).toThrow(RoomError);
    expect(() => rooms.moveToTeam(roomId, memberId, 1)).toThrow(RoomError);
    expect(() => rooms.updateSlotSettings(roomId, memberId, { handicap: 10 })).toThrow(RoomError);
    expect(() => rooms.updateSlotSettings(roomId, memberId, { faction: 'Cortex' })).toThrow(RoomError);
    expect(rooms.updateCustomConfig(roomId, memberId, { enabledCustomUnits: [] })).toEqual(state);
    rooms.claimSpectator(roomId, memberId);
    expect(() => rooms.buildCustomLaunchPlan(roomId)).toThrow(RoomError);
  });

  it('binds all nine mission selections to the right launch map and deployment', () => {
    const { roomId, memberId } = rooms.createCustomRoom(config);
    const guest = rooms.joinRoom(roomId, '', 'Pip');
    rooms.setMemberConnected(roomId, memberId, true);
    rooms.setMemberConnected(roomId, guest.memberId, true);
    expect(() => rooms.setModOptions(roomId, guest.memberId, { lt_mission: '3' })).toThrow(RoomError);
    expect(LAST_TOLL_MISSIONS).toHaveLength(9);
    LAST_TOLL_MISSIONS.forEach((mission, index) => {
      rooms.setReady(roomId, guest.memberId, true);
      const state = rooms.setModOptions(roomId, memberId, {
        lt_mission: mission, lt_enabled: '0', quick_start: 'enabled', deathmode: 'com',
      }, true);
      const { name, fileName } = LAST_TOLL_MAPS[index];
      expect(state.customLobby).toMatchObject({
        mapName: name, mapFileName: fileName, modOptions: { ...locked, lt_mission: mission },
      });
      expect(state.members.find(m => m.memberId === guest.memberId)?.ready).toBe(index === 0);
      const input = rooms.buildCustomLaunchPlan(roomId).customScriptInput;
      expect(input.mapName).toBe(name);
      expect(input.teams.map(t => t.startPos)).toEqual(LAST_TOLL_STARTS[index]);
      expect(input.modOptions).toMatchObject({ ...locked, lt_mission: mission, lt_enemy_team: '2' });
    });
  });

  it('rejects invalid options atomically and strips campaign options from unrelated matches', () => {
    const { roomId, memberId, state } = rooms.createCustomRoom(config);
    for (const modOptions of [
      { lt_mission: '0' }, { lt_mission: '01' }, { lt_mission: '10' }, { lt_mission: '2', lt_enemy_team: '0' },
      { lt_mission: '1', LT_ENABLED: '0' }, { lt_mission: '1', tweakdefs9: 'abcd' },
    ] as Record<string, string>[]) {
      expect(() => rooms.createCustomRoom({ ...config, modOptions })).toThrow(RoomError);
      expect(() => rooms.setModOptions(roomId, memberId, modOptions)).toThrow(RoomError);
    }
    expect(rooms.getRoomState(roomId)).toEqual(state);
    const standard = rooms.createCustomRoom({
      ...config, gameMode: 'standard', modOptions: { lt_enabled: '1', LT_enemy_team: '3' },
    });
    const plan = rooms.buildCustomLaunchPlan(standard.roomId);
    expect(plan).not.toHaveProperty('campaignCommanders');
    const options = plan.customScriptInput.modOptions;
    expect(Object.keys(options).some(key => /^lt_/i.test(key))).toBe(false);
  });
});

describe('Last Toll account progression', () => {
  let rooms: RoomManager;
  let roomId: string;
  let host: string;
  const completed = new Map<string, number>();
  const choose = (mission: string, actor = host) => rooms.setModOptions(roomId, actor, { lt_mission: mission });
  const limit = () => rooms.getRoomState(roomId).customLobby?.campaignUnlocked;
  const lockedChapter = expect.objectContaining({ code: 'CAMPAIGN_MISSION_LOCKED', statusCode: 403 });

  beforeEach(() => {
    completed.clear();
    rooms = new RoomManager({
      campaignCompleted: (id, memberId, campaign) =>
        id === roomId && campaign.id === LAST_TOLL_CAMPAIGN.id ? completed.get(memberId) ?? -1 : -1,
    });
    ({ roomId, memberId: host } = rooms.createCustomRoom(config));
    completed.set(host, 9);
    rooms.setMemberConnected(roomId, host, true);
    return () => rooms.dispose();
  });

  it('auto-spectates locked accounts and blocks self-promotion and host promotion until unlocked', () => {
    choose('3');
    const guest = rooms.joinRoom(roomId, '', 'Nel', { campaignCompleted: 1 });
    completed.set(guest.memberId, 1);
    expect(guest.joinedAsSpectator).toBe(true);
    expect(limit()).toBe(9);
    expect(rooms.listRooms()[0]).toMatchObject({ campaignMission: 3 });
    expect(rooms.listRooms()[0]).not.toHaveProperty('campaignUnlocked');
    const before = rooms.getRoomState(roomId);
    expect(() => rooms.moveToTeam(roomId, guest.memberId, 0)).toThrow(lockedChapter);
    expect(() => rooms.moveToTeam(roomId, host, 0, 1)).toThrow(lockedChapter);
    expect(rooms.getRoomState(roomId)).toEqual(before);
    completed.set(guest.memberId, 2);
    rooms.moveToTeam(roomId, host, 0, 1);
    expect(limit()).toBe(3);
    rooms.claimSpectator(roomId, guest.memberId);
    expect(limit()).toBe(9);
  });

  it('enforces the party minimum, including a spectating host and any editor making a change', () => {
    const guest = rooms.joinRoom(roomId, '', 'Nel', { campaignCompleted: 2 });
    completed.set(guest.memberId, 2);
    expect(guest.joinedAsSpectator).toBe(false);
    expect(limit()).toBe(3);
    const editor = rooms.joinRoom(roomId, '', 'Pip', { campaignCompleted: 0 });
    completed.set(editor.memberId, 0);
    rooms.grantEditAccess(roomId, host, editor.memberId);
    rooms.setMemberConnected(roomId, guest.memberId, true);
    rooms.setReady(roomId, guest.memberId, true);
    const before = rooms.getRoomState(roomId);
    expect(() => choose('4')).toThrow(lockedChapter);
    expect(() => choose('2', editor.memberId)).toThrow(lockedChapter);
    expect(rooms.getRoomState(roomId)).toEqual(before);
    expect(JSON.stringify(before)).not.toContain('campaignCompleted');
    choose('3');
    rooms.claimSpectator(roomId, host);
    const launch = () => rooms.buildCustomLaunchPlan(roomId);
    expect(launch().campaignCommanders).toEqual(new Map([[1, guest.memberId]]));
    completed.set(host, 0);
    expect(limit()).toBe(1);
    expect(() => choose('2')).toThrow(lockedChapter);
    expect(launch).toThrow(lockedChapter);
    completed.set(host, 9);
    completed.delete(guest.memberId);
    expect(limit()).toBe(0);
    expect(launch).toThrow(lockedChapter);
    completed.set(guest.memberId, 3);
    expect(limit()).toBe(4);
    expect(choose('4').customLobby?.modOptions.lt_mission).toBe('4');
  });

  it('fails closed on missing progress and leaves other game modes unaffected', () => {
    const guest = rooms.joinRoom(roomId, '', 'Nel');
    expect(guest.joinedAsSpectator).toBe(true);
    expect(() => rooms.moveToTeam(roomId, guest.memberId, 0)).toThrow(lockedChapter);
    completed.delete(host);
    expect(() => rooms.buildCustomLaunchPlan(roomId)).toThrow(lockedChapter);
    const standard = rooms.createCustomRoom({ ...config, gameMode: 'standard' });
    expect(standard.state.customLobby).not.toHaveProperty('campaignUnlocked');
    expect(rooms.joinRoom(standard.roomId, '', 'Nel').joinedAsSpectator).toBe(false);
    expect(rooms.listRooms()[1]).not.toHaveProperty('campaignMission');
  });

  it('rechecks the party after a locked spectator inherits a more advanced lobby', () => {
    choose('2');
    const guest = rooms.joinRoom(roomId, '', 'Nel', { campaignCompleted: 2 });
    completed.set(guest.memberId, 2);
    rooms.setMemberConnected(roomId, guest.memberId, true);
    const editor = rooms.joinRoom(roomId, '', 'Pip', { campaignCompleted: 0 });
    completed.set(editor.memberId, 0);
    rooms.grantEditAccess(roomId, host, editor.memberId);
    rooms.setMemberConnected(roomId, editor.memberId, true);
    const { newHostMemberId, state } = rooms.leaveRoom(roomId, host);
    expect(newHostMemberId).toBe(editor.memberId);
    expect(state.customLobby?.campaignUnlocked).toBe(1);
    expect(() => rooms.buildCustomLaunchPlan(roomId)).toThrow(lockedChapter);
    choose('1', editor.memberId);
    expect(rooms.buildCustomLaunchPlan(roomId).campaignCommanders).toEqual(new Map([[0, guest.memberId]]));
  });
});

it('creates a Last Toll mission by number without a supplied map or custom roster', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lasttoll-room-'));
  const hostSecret = 'lasttoll-test-host';
  const app = createServerApp({
    hostSecret, barDataDir: dir, assetCacheDir: dir,
    matchController: { async startMatch() {}, async stopMatch() {} },
  });
  try {
    await new Promise<void>((resolve, reject) => {
      app.server.once('error', reject);
      app.server.listen(0, '127.0.0.1', resolve);
    });
    const { port } = app.server.address() as { port: number };
    const create = (options: object) => fetch(`http://127.0.0.1:${port}/api/rooms`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-host-secret': hostSecret },
      body: JSON.stringify({ mode: 'custom', gameMode: 'lasttoll', ...options }),
    });
    expect((await create({ modOptions: { lt_mission: '10' } })).status).toBe(400);
    expect((await create({ mutators: [{ id: 'other' }] })).status).toBe(400);
    const response = await create({ modOptions: { lt_mission: '4' } });
    expect(response.status).toBe(201);
    const { state } = await response.json() as { state: RoomState };
    expect(state.customLobby).toMatchObject({
      gameMode: 'lasttoll', mapName: 'Needle Strait 1.0', enabledCustomUnits: ['zzz_votive_commander'],
      modOptions: { ...locked, lt_mission: '4' }, mutators: [{ id: expect.stringContaining('lasttoll') }],
    });
  } finally {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  }
}, 20_000);
