import { beforeEach, describe, expect, it } from 'vitest';
import { RTD_MAP_NAME, TD_MODE_PACK_ID } from '@within-reason/shared';
import { cleanups, connectWs, HOST_SECRET, startCustomTestApp } from './fixtures/customRoom.js';
import { generateCustomStartScript } from '../src/orchestrator/scriptGenerator.js';
import { RoomError, RoomManager } from '../src/rooms/roomManager.js';

const config = {
  gameMode: 'rtd',
  engineVersion: '2026.09.03',
  gameType: 'Beyond All Reason test-1',
  mapName: RTD_MAP_NAME,
} as const;

describe('Reverse Tower Defense rooms', () => {
  let rooms: RoomManager;
  beforeEach(() => {
    rooms = new RoomManager();
    return () => rooms.dispose();
  });

  it('launches solo by default with the server-controlled fortress', () => {
    const { roomId, state } = rooms.createCustomRoom(config);
    expect(rooms.listRooms()[0]).toMatchObject({ gameMode: 'rtd', title: 'Reverse Tower Defense (Co-op)' });
    expect(state.customLobby).toMatchObject({
      startPosType: 0, isFfa: false, mapName: 'Full Metal Plate 1.7',
      allyTeams: [{ allyTeamId: 0 }],
      modOptions: { rtd_style: 'coop', rtd_length: '6', rtd_difficulty: 'normal' },
    });
    const { hostPort, customWorkers, customScriptInput: input } = rooms.buildCustomLaunchPlan(roomId);
    expect(customWorkers).toHaveLength(0);
    expect(input.teams).toMatchObject([
      { teamId: 0, allyTeamId: 0, teamLeader: 0 },
      { teamId: 1, allyTeamId: 1, teamLeader: 0 },
    ]);
    expect(input.ais).toMatchObject([{ name: 'Fortress', shortName: 'NullAI', teamId: 1 }]);
    const script = generateCustomStartScript({ hostPort, ...input });
    expect(script).toContain('rtd_mode=1;');
    expect(script).toContain('rtd_enemy_team=1;');
    expect(script).toContain('deathmode=neverend;');
    expect(script).toContain('globallos=1;');
    expect(script).toContain('ShortName=NullAI;');
  });

  it('requires two connected competitors and keeps team IDs independent of spectators', () => {
    const { roomId, memberId } = rooms.createCustomRoom(config);
    rooms.setModOptions(roomId, memberId, {
      rtd_style: 'versus', rtd_length: 'endless', rtd_difficulty: 'hard',
    });
    expect(rooms.listRooms()[0].title).toBe('Reverse Tower Defense (Versus)');
    expect(() => rooms.buildCustomLaunchPlan(roomId)).toThrow(RoomError);
    rooms.claimSpectator(roomId, memberId);
    const first = rooms.joinRoom(roomId, '', 'Alice');
    const second = rooms.joinRoom(roomId, '', 'Bob');
    rooms.setMemberConnected(roomId, first.memberId, true);
    expect(() => rooms.buildCustomLaunchPlan(roomId)).toThrow(/connected/);
    rooms.setMemberConnected(roomId, second.memberId, true);
    const { hostPort, customScriptInput: input } = rooms.buildCustomLaunchPlan(roomId);
    expect(input.players).toMatchObject([
      { playerNum: 0, spectator: true },
      { playerNum: 1, teamId: 0, spectator: false },
      { playerNum: 2, teamId: 1, spectator: false },
    ]);
    expect(input.teams).toMatchObject([
      { teamId: 0, allyTeamId: 0, teamLeader: 1 },
      { teamId: 1, allyTeamId: 1, teamLeader: 2 },
      { teamId: 2, allyTeamId: 2, teamLeader: 1 },
    ]);
    expect(input.modOptions).toMatchObject({
      rtd_style: 'versus', rtd_length: 'endless', rtd_difficulty: 'hard', rtd_enemy_team: '2',
    });
    expect(generateCustomStartScript({ hostPort, ...input })).toContain('NumAllyTeams=3;');
  });

  it.each(['coop', 'versus'])('protects the four %s seats and live spectator IDs', rtd_style => {
    const { roomId, memberId } = rooms.createCustomRoom({ ...config, modOptions: { rtd_style } });
    for (let i = 2; i <= 4; i++) {
      const guest = rooms.joinRoom(roomId, '', 'Guest' + i);
      rooms.setMemberConnected(roomId, guest.memberId, true);
    }
    const observer = rooms.joinRoom(roomId, '', 'Observer');
    expect(observer.joinedAsSpectator).toBe(true);
    expect(() => rooms.moveToTeam(roomId, observer.memberId, 0)).toThrow(RoomError);
    expect(() => rooms.moveToTeam(roomId, memberId, 0, 4)).toThrow(RoomError);
    rooms.claimSpectator(roomId, memberId);
    rooms.moveToTeam(roomId, observer.memberId, 0);
    rooms.setMemberConnected(roomId, observer.memberId, true);
    const { customScriptInput: input } = rooms.buildCustomLaunchPlan(roomId);
    expect(input.teams.map(team => team.allyTeamId))
      .toEqual(rtd_style === 'versus' ? [0, 1, 2, 3, 4] : [0, 0, 0, 0, 1]);
    expect(input.allyTeams).toHaveLength(rtd_style === 'versus' ? 5 : 2);
    expect(input.modOptions.rtd_enemy_team).toBe('4');
    rooms.updateMatchStatus(roomId, 'WAITING_FOR_CLIENTS');
    rooms.leaveRoom(roomId, observer.memberId);
    expect(rooms.joinRoom(roomId, '', 'Watcher').liveSpectatorAuth?.playerNum).toBe(5);
  });

  it('keeps the arena, roster, and start rules fixed at creation and during edits', () => {
    const bot = { allyTeamId: 0, aiShortName: 'BARb' };
    const { roomId, memberId, state } = rooms.createCustomRoom(config);
    for (const patch of [
      { tierStart: { tier: 't2', ecoScale: 1 } as const }, { enabledCustomUnits: ['zzz_test_prism_tank'] },
      { isFfa: true }, { startPosType: 2 as const }, { allyTeams: [] }, { startBoxPresetIndex: 0 },
      { mapName: 'Different Map' }, { mapFileName: 'different.sd7' }, { mapOptions: { waterlevel: '10' } },
    ]) {
      expect(() => rooms.createCustomRoom({ ...config, ...patch })).toThrow(RoomError);
      expect(() => rooms.updateCustomConfig(roomId, memberId, patch)).toThrow(RoomError);
    }
    expect(() => rooms.createCustomRoom({ ...config, initialBots: [bot] })).toThrow(RoomError);
    expect(() => rooms.addAiSlot(roomId, memberId, bot)).toThrow(RoomError);
    expect(() => rooms.setAllyTeamCount(roomId, memberId, 2)).toThrow(RoomError);
    expect(() => rooms.moveToTeam(roomId, memberId, 1)).toThrow(RoomError);
    expect(() => rooms.updateSlotSettings(roomId, memberId, { handicap: 10 })).toThrow(RoomError);
    expect(rooms.getRoomState(roomId)).toEqual(state);
  });

  it('validates options atomically and strips the mode flags from other scripts', () => {
    const { roomId, memberId } = rooms.createCustomRoom({ ...config, title: 'Breakthrough' });
    for (const [key, value] of Object.entries({
      rtd_length: '0', rtd_difficulty: 'unknown', rtd_style: 'ffa', rtd_enemy_team: '0',
      RTD_MODE: '1', tweakdefs9: 'abc', td_mode: '1',
    })) {
      const modOptions = { rtd_length: '10', [key]: value };
      expect(() => rooms.createCustomRoom({ ...config, modOptions })).toThrow(RoomError);
      expect(() => rooms.setModOptions(roomId, memberId, modOptions)).toThrow(RoomError);
    }
    expect(rooms.getRoomState(roomId).customLobby?.modOptions.rtd_length).toBe('6');
    const next = rooms.setModOptions(roomId, memberId, {
      rtd_length: '10', rtd_difficulty: 'easy', deathmode: 'com', rtd_mode: '0',
    }, true);
    expect(next.customLobby).toMatchObject({
      title: 'Breakthrough',
      modOptions: { rtd_mode: '1', deathmode: 'neverend', rtd_difficulty: 'easy', rtd_style: 'coop', rtd_length: '10' },
    });
    const standard = rooms.createCustomRoom({
      ...config, gameMode: 'standard', modOptions: { rtd_mode: '1', RTD_enemy_team: '3' },
    });
    const options = rooms.buildCustomLaunchPlan(standard.roomId).customScriptInput.modOptions;
    expect(Object.keys(options).some(key => /^rtd_/i.test(key))).toBe(false);
  });
});

it('rejects both Reverse TD styles on both room creation routes and blocks pack selection', async () => {
  const { baseUrl, roomManager } = await startCustomTestApp();
  const create = (path: string, options: object) => fetch(baseUrl + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-host-secret': HOST_SECRET },
    body: JSON.stringify({ mode: 'custom', ...config, ...options }),
  });
  for (const path of ['/api/rooms', '/api/rooms/custom']) {
    for (const modOptions of [{}, { rtd_style: 'coop' }, { rtd_style: 'versus' }]) {
      const res = await create(path, { modOptions });
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ error: 'INVALID_CUSTOM_CONFIG' });
    }
  }
  for (const selection of [{ mutatorIds: ['reverse-td'] }, { mutators: [{ id: 'reverse-td' }] }]) {
    const pack = await create('/api/rooms', { gameMode: 'standard', ...selection });
    expect(pack.status).toBe(400);
    expect(await pack.json()).toMatchObject({ error: 'INVALID_MUTATOR' });
  }
  expect(roomManager.listRooms()).toEqual([]);
});

it('omits Reverse TD from lobby catalogs while keeping Tower Defense', async () => {
  const { baseUrl } = await startCustomTestApp();
  const headers = { 'x-host-secret': HOST_SECRET };
  const response = await fetch(baseUrl + '/api/catalog/mutators', { headers });
  expect(response.status).toBe(200);
  const { mutators } = await response.json() as { mutators: { id: string }[] };
  const ids = mutators.map(pack => pack.id);
  expect(ids).toContain(TD_MODE_PACK_ID);
  expect(ids).not.toContain('reverse-td');
  for (const catalog of ['mutators', 'custom-units']) {
    const res = await fetch(baseUrl + '/api/catalog/' + catalog + '?mode=rtd', { headers });
    expect(res.status).toBe(400);
    expect((await res.json() as { message: string }).message).not.toContain('rtd');
  }
});

it('refuses to start an existing Reverse TD room', async () => {
  const { roomManager, wsBaseUrl } = await startCustomTestApp();
  const { roomId, hostToken } = roomManager.createCustomRoom(config);
  const host = await connectWs(wsBaseUrl + '/ws?room=' + roomId + '&token=' + encodeURIComponent(hostToken));
  cleanups.push(() => host.ws.close());
  await host.waitForMessage(m => m.type === 'room_state');
  host.ws.send(JSON.stringify({ type: 'start_match' }));
  const error = await host.waitForMessage(m => m.type === 'error');
  expect(error).toMatchObject({ code: 'INVALID_CUSTOM_CONFIG', message: 'This game mode is no longer available.' });
  expect(roomManager.getRoomState(roomId).matchStatus).toBe('IDLE');
});
