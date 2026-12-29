import { describe, expect, it } from 'vitest';
import {
  type ClientWsMessage,
  type LaunchPayload,
  type RoomState,
  SCAV_MODE_PACK_ID,
} from '@within-reason/shared';
import { type MatchControllerContext } from '../src/index.js';
import { MutatorService } from '../src/mutators/index.js';
import {
  HOST_SECRET,
  type WsHelper,
  connectWs,
  cleanups,
  startCustomTestApp,
} from './fixtures/customRoom.js';

describe('Hell Raptors and Scavenger Siege lobbies', () => {
  async function startSiegeLobby() {
    const starts: MatchControllerContext[] = [];
    const { baseUrl, wsBaseUrl } = await startCustomTestApp({
      matchController: {
        async startMatch(ctx) {
          starts.push(ctx);
          ctx.emitStatus('WAITING_FOR_CLIENTS', 'Ready');
        },
        async stopMatch() {},
      },
    });
    const response = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-host-secret': HOST_SECRET },
      body: JSON.stringify({ mode: 'custom', gameMode: 'siege', passcode: 'siege', hostName: 'Alpha' }),
    });
    expect(response.status).toBe(201);
    const { roomId, hostToken, state } = await response.json() as {
      roomId: string; hostToken: string; state: RoomState;
    };
    expect(state.customLobby?.mapName).toBe('Full Metal Plate 1.7');
    async function connect(token: string) {
      const client = await connectWs(`${wsBaseUrl}/ws?room=${roomId}&token=${encodeURIComponent(token)}`);
      cleanups.push(() => client.ws.close());
      await client.waitForMessage(m => m.type === 'room_state');
      return client;
    }
    const host = await connect(hostToken);
    return { roomUrl: `${baseUrl}/api/rooms/${roomId}`, connect, host, state, starts };
  }

  it('launches a solo Hell Raptors match with the last lobby changes and the advertised pack', async () => {
    const { host, state, starts } = await startSiegeLobby();
    const changed = host.waitNextMessage(m =>
      m.type === 'room_state' && m.state.customLobby?.modOptions.siege_queens === '7');
    host.ws.send(JSON.stringify({
      type: 'set_mod_options',
      updates: { siege_preset: 'easy', siege_queens: '7', siege_waves: 'air', tweakdefs: 'ignored' },
    }));
    await changed;
    const waiting = host.waitNextMessage(m => m.type === 'match_status' && m.status === 'WAITING_FOR_CLIENTS');
    host.ws.send(JSON.stringify({ type: 'start_match' }));
    await waiting;
    expect(starts).toHaveLength(1);
    const { customMutatorArchives, customScriptInput } = starts[0];
    expect(customMutatorArchives).toHaveLength(1);
    expect(customMutatorArchives![0].gameType).toBe(state.customLobby!.mutators![0].gameType);
    expect(customScriptInput!.ais).toMatchObject([{ shortName: 'RaptorsAI' }]);
    expect(customScriptInput!.modOptions).toMatchObject({
      raptor_difficulty: 'normal', raptor_queen_count: '7', siege_waves: 'air',
    });
    expect(customScriptInput!.modOptions).not.toHaveProperty('tweakdefs');
  });

  it('keeps two Hell Raptors defenders and a spectator in sync through ready-up and launch', async () => {
    const { roomUrl, connect, host, state, starts } = await startSiegeLobby();
    async function join(displayName: string, asSpectator: boolean) {
      const response = await fetch(`${roomUrl}/join`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ passcode: 'siege', displayName, asSpectator }),
      });
      expect(response.status).toBe(200);
      const { joinToken, joinedAsSpectator } = await response.json() as {
        joinToken: string; joinedAsSpectator: boolean;
      };
      expect(joinedAsSpectator).toBe(asSpectator);
      return { client: await connect(joinToken), joinToken, displayName };
    }
    // Interleave the watcher so player numbers differ from commander team IDs.
    const watcher = await join('Watcher', true);
    const beta = await join('Beta', false);
    const clients = [host, watcher.client, beta.client];
    async function expectRejected(client: WsHelper, action: ClientWsMessage, code: string) {
      const error = client.waitNextMessage(m => m.type === 'error');
      client.ws.send(JSON.stringify(action));
      expect(await error).toMatchObject({ code });
    }
    await expectRejected(watcher.client, { type: 'start_match' }, 'FORBIDDEN');
    await expectRejected(beta.client, { type: 'set_mod_options', updates: { siege_queens: '1' } }, 'FORBIDDEN');
    await expectRejected(beta.client, { type: 'move_to_team', allyTeamId: 1 }, 'SIEGE_LOCKED');
    await expectRejected(host, { type: 'add_ai_slot', allyTeamId: 0, aiShortName: 'BARb' }, 'SIEGE_LOCKED');

    const ready = clients.map(client => client.waitNextMessage(m =>
      m.type === 'room_state' && m.state.members.filter(member => member.ready).length === 2));
    host.ws.send(JSON.stringify({ type: 'set_ready', ready: true }));
    beta.client.ws.send(JSON.stringify({ type: 'set_ready', ready: true }));
    for (const message of await Promise.all(ready)) {
      if (message.type !== 'room_state') throw new Error('expected room_state');
      const readyNames = message.state.members.filter(member => member.ready).map(member => member.displayName);
      expect(readyNames.sort()).toEqual(['Alpha', 'Beta']);
      expect(message.state.slots).toMatchObject([
        { mode: 'human', allyTeamId: 0 },
        { mode: 'spectator', allyTeamId: null },
        { mode: 'human', allyTeamId: 0 },
      ]);
    }

    const changed = clients.map(client => client.waitNextMessage(m =>
      m.type === 'room_state' && m.state.customLobby?.modOptions.siege_preset === 'hard'));
    host.ws.send(JSON.stringify({
      type: 'set_mod_options', updates: { siege_preset: 'hard', siege_waves: 'air,swarm', siege_conversion_only: '1' },
    }));
    for (const message of await Promise.all(changed)) {
      if (message.type !== 'room_state') throw new Error('expected room_state');
      expect(message.state.customLobby?.modOptions).toMatchObject({
        siege_queens: '20', siege_spawn: '4', siege_waves: 'swarm,air', siege_conversion_only: '1',
      });
    }

    const waiting = clients.map(client => client.waitNextMessage(m =>
      m.type === 'match_status' && m.status === 'WAITING_FOR_CLIENTS'));
    host.ws.send(JSON.stringify({ type: 'start_match' }));
    await Promise.all(waiting);
    expect(starts).toHaveLength(1);
    expect(starts[0].customWorkers).toEqual([]);
    const input = starts[0].customScriptInput!;
    expect(input.players).toMatchObject([
      { playerNum: 0, name: 'Alpha', spectator: false, teamId: 0 },
      { playerNum: 1, name: 'Watcher', spectator: true },
      { playerNum: 2, name: 'Beta', spectator: false, teamId: 1 },
    ]);
    expect(input.players[1]).not.toHaveProperty('teamId');
    expect(input.teams).toMatchObject([
      { teamId: 0, allyTeamId: 0, teamLeader: 0 },
      { teamId: 1, allyTeamId: 0, teamLeader: 2 },
      { teamId: 2, allyTeamId: 1, teamLeader: 0 },
    ]);
    expect(input.ais).toMatchObject([{ shortName: 'RaptorsAI', hostPlayerNum: 0, teamId: 2 }]);
    expect(input.modOptions).toMatchObject({
      raptor_queen_count: '20', raptor_spawncountmult: '4', siege_waves: 'swarm,air',
      siege_conversion_only: '1', unit_restrictions_noextractors: '1',
    });
    for (const { joinToken, displayName } of [watcher, beta]) {
      const response = await fetch(`${roomUrl}/launch?token=${encodeURIComponent(joinToken)}`);
      expect(response.status).toBe(200);
      const launch = await response.json() as LaunchPayload;
      expect(launch.myPlayerName).toBe(displayName);
      expect(launch.mutators).toEqual(state.customLobby!.mutators);
    }
  });

  it('rejects a Siege room when the server lacks the mode pack', async () => {
    const { baseUrl } = await startCustomTestApp({
      mutatorService: new MutatorService({ mutatorsDirs: [] }),
    });
    const response = await fetch(`${baseUrl}/api/rooms/custom`, {
      method: 'POST',
      headers: { 'x-host-secret': HOST_SECRET, 'content-type': 'application/json' },
      body: JSON.stringify({ gameMode: 'scav', passcode: 'siege-pass' }),
    });
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ error: 'INVALID_MUTATOR' });
  });

  it('launches solo Scavenger Siege with the same custom archive for the host and server', async () => {
    const started: MatchControllerContext[] = [];
    const { baseUrl, wsBaseUrl } = await startCustomTestApp({
      matchController: {
        async startMatch(ctx) { started.push(ctx); },
        async stopMatch() {},
      },
    });
    const headers = { 'x-host-secret': HOST_SECRET, 'content-type': 'application/json' };
    const unit = 'zzz_test_prism_tank';
    for (const endpoint of ['mutators', 'custom-units']) {
      const catalog = await fetch(`${baseUrl}/api/catalog/${endpoint}?mode=scav`, { headers });
      expect(catalog.status).toBe(200);
      const { units } = await catalog.json() as { units: Array<{ id: string }> };
      expect(units).toContainEqual(expect.objectContaining({ id: unit }));
    }

    const res = await fetch(`${baseUrl}/api/rooms/custom`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        gameMode: 'scav',
        hostName: 'Defender',
        passcode: 'siege-pass',
        mapName: 'Supreme Isthmus v2.1',
        modOptions: { scav_difficulty: 'hard' },
      }),
    });
    expect(res.status, res.ok ? undefined : await res.text()).toBe(201);
    const created = await res.json() as {
      roomId: string;
      hostToken: string;
      state: RoomState;
    };
    expect(created.state.customLobby).toMatchObject({
      gameMode: 'scav',
      mutators: [{ id: SCAV_MODE_PACK_ID }],
    });
    const token = encodeURIComponent(created.hostToken);
    const host = await connectWs(`${wsBaseUrl}/ws?room=${created.roomId}&token=${token}`);
    cleanups.push(() => host.ws.close());
    await host.waitForMessage(m => m.type === 'room_state');
    const mapName = 'All That Glitters v2.2';
    // Both the update and launch resolve the full Dust Column archive before replying.
    const archiveReplyTimeoutMs = 10_000;
    const updated = host.waitNextMessage(
      m => m.type === 'error' || (m.type === 'room_state' && m.state.customLobby?.mapName === mapName),
      archiveReplyTimeoutMs,
    );
    host.ws.send(JSON.stringify({
      type: 'update_custom_config',
      mapName,
      mapFileName: 'all_that_glitters_v2.2.sd7',
      tierStart: { tier: 't2', ecoScale: 1 },
      enabledCustomUnits: [unit, 'zzz_column_marshal'],
    }));
    const update = await updated;
    if (update.type !== 'room_state') throw new Error(JSON.stringify(update));
    expect(update.state.customLobby?.enabledCustomUnits).toEqual(['zzz_column_marshal', unit]);
    const spec = update.state.customLobby!.mutators![0];
    expect(spec.id.startsWith(`${SCAV_MODE_PACK_ID}-plus-`)).toBe(true);
    const archive = await fetch(`${baseUrl}${spec.downloadUrl}?token=${token}`);
    expect(archive.status).toBe(200);
    const { createHash } = await import('node:crypto');
    expect(createHash('sha256').update(new Uint8Array(await archive.arrayBuffer())).digest('hex')).toBe(spec.sha256);

    const waiting = host.waitNextMessage(
      m => m.type === 'error' || (m.type === 'match_status' && m.status === 'WAITING_FOR_CLIENTS'),
      archiveReplyTimeoutMs,
    );
    host.ws.send(JSON.stringify({ type: 'start_match' }));
    expect(await waiting).toMatchObject({ type: 'match_status', status: 'WAITING_FOR_CLIENTS' });
    expect(started).toHaveLength(1);
    expect(started[0]).toMatchObject({
      customMutatorArchives: [{ gameType: spec.gameType, fileName: spec.fileName }],
      archiveMetadata: { gameMode: 'scav', mutatorSha256: spec.sha256, settings: { modePackId: SCAV_MODE_PACK_ID } },
      customWorkers: [],
      customScriptInput: {
        mapName,
        ais: [{ shortName: 'ScavengersAI', hostPlayerNum: 0 }],
        modOptions: { scav_difficulty: 'hard', zzz_tier_start_tier: 't2' },
      },
    });
    const launch = await fetch(`${baseUrl}/api/rooms/${created.roomId}/launch?token=${token}`);
    expect(launch.status).toBe(200);
    expect(await launch.json()).toMatchObject({ mapName, mutators: [spec] });
  }, 15_000);
});
