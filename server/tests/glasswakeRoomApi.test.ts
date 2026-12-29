import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import type { LaunchPayload, RoomState } from '@within-reason/shared';
import { createServerApp } from '../src/index.js';
import { generateCustomStartScript } from '../src/orchestrator/scriptGenerator.js';
import { GLASSWAKE_MAP_NAME, RoomError, RoomManager } from '../src/rooms/roomManager.js';

const config = {
  gameMode: 'glasswake',
  engineVersion: '2026.09.03',
  gameType: 'Beyond All Reason test-1',
  mapName: GLASSWAKE_MAP_NAME,
} as const;

const locked = {
  gw_enabled: '1',
  deathmode: 'neverend',
  draft_mode: 'disabled',
  quick_start: 'disabled',
};

describe('Glasswake room rules', () => {
  let rooms: RoomManager;
  beforeEach(() => {
    rooms = new RoomManager();
    return () => rooms.dispose();
  });

  it('starts solo with a central deployment zone and only the server-controlled enemy', () => {
    const { roomId, state } = rooms.createCustomRoom(config);
    expect(rooms.listRooms()[0].gameMode).toBe('glasswake');
    expect(state.customLobby).toMatchObject({
      isFfa: false,
      startPosType: 2,
      allyTeams: [{ allyTeamId: 0, startBox: { left: 0.2, top: 0.2, right: 0.8, bottom: 0.8 } }],
      modOptions: { ...locked, gw_difficulty: 'surge', gw_waves: '10' },
    });
    const { hostPort, customWorkers, customScriptInput: input } = rooms.buildCustomLaunchPlan(roomId);
    expect(customWorkers).toHaveLength(0);
    expect(input.teams).toMatchObject([
      { teamId: 0, allyTeamId: 0, teamLeader: 0 },
      { teamId: 1, allyTeamId: 1, teamLeader: 0 },
    ]);
    expect(input.ais).toMatchObject([
      { name: 'Glasswake', shortName: 'NullAI', teamId: 1, hostPlayerNum: 0 },
    ]);
    expect(input.modOptions).toMatchObject({ ...locked, gw_enemy_team: '1' });
    const script = generateCustomStartScript({ hostPort, ...input });
    expect(script).toContain('NumAllyTeams=2;');
    expect(script).toContain('gw_enemy_team=1;');
    expect(script).toContain('ShortName=NullAI;');
    expect(script).not.toContain('zzz_wr_draft_players');
  });

  it('keeps player numbers separate from team IDs when the host watches', () => {
    const { roomId, memberId } = rooms.createCustomRoom(config);
    rooms.claimSpectator(roomId, memberId);
    expect(() => rooms.buildCustomLaunchPlan(roomId)).toThrow(RoomError);
    const first = rooms.joinRoom(roomId, '', 'Reef');
    rooms.updateSlotSettings(roomId, first.memberId, { faction: 'Cortex' });
    rooms.joinRoom(roomId, '', 'Shoal');
    const { customScriptInput: input } = rooms.buildCustomLaunchPlan(roomId);
    expect(input.players).toMatchObject([
      { playerNum: 0, spectator: true },
      { playerNum: 1, teamId: 0, spectator: false },
      { playerNum: 2, teamId: 1, spectator: false },
    ]);
    expect(input.teams).toMatchObject([
      { teamId: 0, allyTeamId: 0, teamLeader: 1, side: 'Cortex' },
      { teamId: 1, allyTeamId: 0, teamLeader: 2 },
      { teamId: 2, allyTeamId: 1, teamLeader: 1 },
    ]);
    expect(input.ais).toMatchObject([{ hostPlayerNum: 1, teamId: 2 }]);
    expect(input.modOptions.gw_enemy_team).toBe('2');
  });

  it('seats at most eight defenders and lets an observer fill a vacated seat', () => {
    const { roomId, memberId } = rooms.createCustomRoom(config);
    for (let i = 2; i <= 8; i++) {
      expect(rooms.joinRoom(roomId, '', `Defender ${i}`).joinedAsSpectator).toBe(false);
    }
    const observer = rooms.joinRoom(roomId, '', 'Observer');
    expect(observer.joinedAsSpectator).toBe(true);
    expect(() => rooms.moveToTeam(roomId, observer.memberId, 0)).toThrow(RoomError);
    expect(() => rooms.moveToTeam(roomId, memberId, 0, 8)).toThrow(RoomError);
    rooms.claimSpectator(roomId, memberId);
    rooms.moveToTeam(roomId, observer.memberId, 0);
    const input = rooms.buildCustomLaunchPlan(roomId).customScriptInput;
    expect(input.teams).toHaveLength(9);
    expect(input.ais).toMatchObject([{ teamId: 8 }]);
    expect(input.modOptions.gw_enemy_team).toBe('8');
  });

  it('protects the scenario at creation and during lobby edits', () => {
    const bot = { allyTeamId: 0, aiShortName: 'BARb' };
    const tierStart = { tier: 't2', ecoScale: 1 } as const;
    const enabledCustomUnits = ['zzz_test_prism_tank'];
    expect(() => rooms.createCustomRoom({ ...config, initialBots: [bot] })).toThrow(RoomError);
    const { roomId, memberId, state } = rooms.createCustomRoom(config);
    for (const patch of [
      { tierStart }, { enabledCustomUnits }, { isFfa: true }, { startPosType: 0 as const },
      { startBoxesSetEncoded: 'override' }, { allyTeams: [] },
    ]) {
      expect(() => rooms.createCustomRoom({ ...config, ...patch })).toThrow(RoomError);
      expect(() => rooms.updateCustomConfig(roomId, memberId, patch)).toThrow(RoomError);
    }
    expect(() => rooms.addAiSlot(roomId, memberId, bot)).toThrow(RoomError);
    expect(() => rooms.setAllyTeamCount(roomId, memberId, 2)).toThrow(RoomError);
    expect(() => rooms.moveToTeam(roomId, memberId, 1)).toThrow(RoomError);
    expect(rooms.getRoomState(roomId)).toEqual(state);
    const next = rooms.updateCustomConfig(roomId, memberId, { mapName: 'Test Plateau' });
    expect(next.customLobby?.allyTeams).toEqual(state.customLobby?.allyTeams);
    expect(rooms.buildCustomLaunchPlan(roomId).customScriptInput.mapName).toBe('Test Plateau');
  });

  it('validates settings atomically and restores mandatory rules after preset replacement', () => {
    const { roomId, memberId } = rooms.createCustomRoom({
      ...config, modOptions: { gw_waves: '6', gw_difficulty: 'calm' },
    });
    const guest = rooms.joinRoom(roomId, '', 'Guest');
    const change = { gw_difficulty: 'tempest', gw_waves: '14' };
    expect(() => rooms.setModOptions(roomId, guest.memberId, change)).toThrow(RoomError);
    for (const [key, value] of Object.entries({
      gw_waves: '0', gw_difficulty: 'unknown', gw_enemy_team: '0',
      GW_ENABLED: '0', tweakdefs9: 'YWJj', td_mode: '1',
    })) {
      const modOptions = { ...change, [key]: value };
      expect(() => rooms.createCustomRoom({ ...config, modOptions })).toThrow(RoomError);
      expect(() => rooms.setModOptions(roomId, memberId, modOptions)).toThrow(RoomError);
    }
    expect(rooms.getRoomState(roomId).customLobby?.modOptions).toMatchObject({
      gw_difficulty: 'calm', gw_waves: '6',
    });
    rooms.setModOptions(roomId, memberId, { ...change, gw_enabled: '0', deathmode: 'com' }, true);
    expect(rooms.buildCustomLaunchPlan(roomId).customScriptInput.modOptions)
      .toMatchObject({ ...locked, ...change });
  });

  it.each(['standard', 'moba', 'td'] as const)('keeps Glasswake disabled in %s', (gameMode) => {
    const { roomId } = rooms.createCustomRoom({
      ...config, gameMode, modOptions: { gw_enabled: '1', GW_enemy_team: '3' },
    });
    const options = rooms.buildCustomLaunchPlan(roomId).customScriptInput.modOptions;
    expect(Object.keys(options).some(key => /^gw_/i.test(key))).toBe(false);
  });
});

// Packaging and downloading the full Order roster can exceed 5s on CI.
it('serves the same Glasswake archive advertised at creation and launch to room members', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'glasswake-room-'));
  const hostSecret = 'glasswake-test-host';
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
    const base = `http://127.0.0.1:${port}`;
    const create = (options: object) => fetch(`${base}/api/rooms`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-host-secret': hostSecret },
      body: JSON.stringify({ mode: 'custom', gameMode: 'glasswake', ...options }),
    });
    expect((await create({ enabledCustomUnits: ['zzz_test_prism_tank'] })).status).toBe(400);
    expect((await create({ mutators: [{ id: 'other' }] })).status).toBe(400);
    expect((await create({ gameMode: 'standard', mutatorIds: ['glasswake'] })).status).toBe(400);
    const res = await create({ enabledCustomUnits: ['zzz_votive_commander'] });
    expect(res.status).toBe(201);
    const { roomId, hostToken, state } = await res.json() as {
      roomId: string; hostToken: string; state: RoomState;
    };
    expect(state.customLobby).toMatchObject({
      gameMode: 'glasswake', mapName: config.mapName, enabledCustomUnits: ['zzz_votive_commander'],
      mutators: [{ id: expect.stringMatching(/^glasswake-plus-/) }],
    });
    app.roomManager.beginMatchAttempt(roomId, 8452, 'test-glasswake');
    app.roomManager.updateMatchStatus(roomId, 'WAITING_FOR_CLIENTS');
    const headers = { authorization: `Bearer ${hostToken}` };
    const launch = await fetch(`${base}/api/rooms/${roomId}/launch`, { headers });
    expect(launch.status).toBe(200);
    const payload = await launch.json() as LaunchPayload;
    expect(payload.mutators).toEqual(state.customLobby!.mutators);
    const [pack] = payload.mutators!;
    const url = base + pack.downloadUrl;
    expect((await fetch(url)).status).toBe(401);
    const download = await fetch(url, { headers });
    expect(download.status).toBe(200);
    expect(createHash('sha256').update(Buffer.from(await download.arrayBuffer())).digest('hex'))
      .toBe(pack.sha256);
  } finally {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  }
}, 15_000);
