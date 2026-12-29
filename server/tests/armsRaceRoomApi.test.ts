import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import type { RoomState } from '@within-reason/shared';
import type { MatchControllerContext } from '../src/index.js';
import { RoomError, RoomManager } from '../src/rooms/roomManager.js';
import { HOST_SECRET, cleanups, connectWs, startCustomTestApp } from './fixtures/customRoom.js';

const config = {
  gameMode: 'armsrace',
  engineVersion: 'test',
  gameType: 'Beyond All Reason test',
  mapName: 'Supreme Isthmus v2.1',
} as const;
const bot = { allyTeamId: 1, aiShortName: 'BARb', aiKind: 'skirmish' } as const;

describe('Arms Race roster and launch', () => {
  let rooms: RoomManager;
  beforeEach(() => {
    rooms = new RoomManager();
    return () => rooms.dispose();
  });

  it('requires two occupied sides, gives allies independent teams and supports BARb co-op', () => {
    const { roomId, memberId } = rooms.createCustomRoom({ ...config, startBoxesSetEncoded: 'boxes' });
    const launch = () => rooms.buildCustomLaunchPlan(roomId).customScriptInput;
    rooms.joinRoom(roomId, '', 'Viewer', { asSpectator: true });
    expect(launch).toThrow(expect.objectContaining({ code: 'ARMSRACE_PLAYER_COUNT' }));
    const guest = rooms.joinRoom(roomId, '', 'Friend');
    expect(launch().teams).toMatchObject([{ teamId: 0, allyTeamId: 0 }, { teamId: 1, allyTeamId: 1 }]);
    rooms.moveToTeam(roomId, guest.memberId, 0);
    expect(launch).toThrow(expect.objectContaining({ code: 'ARMSRACE_TEAMS' }));
    rooms.addAiSlot(roomId, memberId, { ...bot, aiOptions: { profile: 'hard' } });
    expect(launch()).toMatchObject({
      teams: [{ teamId: 0, allyTeamId: 0 }, { teamId: 1, allyTeamId: 0 }, { teamId: 2, allyTeamId: 1 }],
      ais: [{ teamId: 2, shortName: 'BARb', options: { profile: 'hard' } }],
      startBoxesSetEncoded: 'boxes',
    });
  });

  it('counts humans and bots across alliances and offers excess players spectator seats', () => {
    const initialBots = Array(15).fill(bot);
    expect(() => rooms.createCustomRoom({ ...config, initialBots: [...initialBots, bot] }))
      .toThrow(expect.objectContaining({ code: 'TEAM_FULL' }));
    const { roomId, memberId } = rooms.createCustomRoom({ ...config, initialBots });
    const observer = rooms.joinRoom(roomId, '', 'Observer');
    expect(observer.joinedAsSpectator).toBe(true);
    expect(() => rooms.moveToTeam(roomId, observer.memberId, 0)).toThrow(RoomError);
    expect(() => rooms.addAiSlot(roomId, memberId, bot)).toThrow(RoomError);
    rooms.claimSpectator(roomId, memberId);
    rooms.moveToTeam(roomId, observer.memberId, 0);
    expect(rooms.buildCustomLaunchPlan(roomId).customScriptInput.teams).toHaveLength(16);
  });

  it('allows FFA and rejects attempts to bypass the opening era', () => {
    const { roomId, memberId, state } = rooms.createCustomRoom({ ...config, isFfa: true, initialBots: [bot, bot] });
    const scenario = { ...bot, aiShortName: 'RaptorsAI', aiKind: 'lua' } as const;
    for (const patch of [
      { tierStart: { tier: 't2', ecoScale: 1 } as const },
      { enabledCustomUnits: ['zzz_test_prism_tank'] },
    ]) {
      expect(() => rooms.createCustomRoom({ ...config, ...patch })).toThrow(RoomError);
      expect(() => rooms.updateCustomConfig(roomId, memberId, patch)).toThrow(RoomError);
    }
    expect(() => rooms.setModOptions(roomId, memberId, { tweakdefs9: 'abc' })).toThrow(RoomError);
    expect(() => rooms.addAiSlot(roomId, memberId, scenario)).toThrow(RoomError);
    expect(() => rooms.updateSlotSettings(roomId, memberId, { playerNum: 1, ...scenario })).toThrow(RoomError);
    expect(() => rooms.applyPreset(roomId, memberId, { presetName: 'Test', updates: {}, bots: [scenario] }))
      .toThrow(RoomError);
    expect(rooms.getRoomState(roomId)).toEqual(state);
    rooms.setModOptions(roomId, memberId, { wr_armsrace: '0', quick_start: 'enabled' }, true);
    const input = rooms.buildCustomLaunchPlan(roomId).customScriptInput;
    expect(input.teams.map(team => team.allyTeamId)).toEqual([0, 1, 2]);
    expect(input.modOptions).toMatchObject({ wr_armsrace: '1', experimentallegionfaction: '1', quick_start: 'disabled', deathmode: 'com' });
  });

  it('keeps Arms Race telemetry out of standard matches', () => {
    const { roomId } = rooms.createCustomRoom({ ...config, gameMode: 'standard', modOptions: { WR_ARMSRACE: '1' } });
    expect(rooms.buildCustomLaunchPlan(roomId).customScriptInput.modOptions).not.toHaveProperty('WR_ARMSRACE');
  });
});

it('advertises and launches the Arms Race pack through the room API', async () => {
  const starts: MatchControllerContext[] = [];
  const { baseUrl, wsBaseUrl } = await startCustomTestApp({
    matchController: { async startMatch(ctx) { starts.push(ctx); }, async stopMatch() {} },
  });
  const create = (options: object) => fetch(`${baseUrl}/api/rooms/custom`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-host-secret': HOST_SECRET },
    body: JSON.stringify({ ...config, ...options }),
  });
  expect((await create({ mutators: [{ id: 'other' }] })).status).toBe(400);
  expect((await create({ enabledCustomUnits: ['zzz_test_prism_tank'] })).status).toBe(400);
  const res = await create({ bots: [bot] });
  expect(res.status).toBe(201);
  const { roomId, hostToken, state } = await res.json() as { roomId: string; hostToken: string; state: RoomState };
  expect(state.customLobby).toMatchObject({ gameMode: 'armsrace', mutators: [{ id: 'armsrace' }] });
  const [pack] = state.customLobby!.mutators!;
  const host = await connectWs(`${wsBaseUrl}/ws?room=${roomId}&token=${encodeURIComponent(hostToken)}`);
  cleanups.push(() => host.ws.close());
  await host.waitForMessage(m => m.type === 'room_state');
  host.ws.send(JSON.stringify({ type: 'start_match' }));
  await host.waitForMessage(m => m.type === 'match_status' && m.status === 'WAITING_FOR_CLIENTS');
  expect(starts).toMatchObject([{
    customMutatorArchives: [{ fileName: pack.fileName, gameType: pack.gameType }],
    archiveMetadata: { gameMode: 'armsrace', mutatorSha256: pack.sha256 },
    customScriptInput: { modOptions: { wr_armsrace: '1' } },
  }]);
  const archive = await fetch(baseUrl + pack.downloadUrl, { headers: { authorization: `Bearer ${hostToken}` } });
  expect(archive.status).toBe(200);
  expect(createHash('sha256').update(Buffer.from(await archive.arrayBuffer())).digest('hex')).toBe(pack.sha256);
});
