import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import type { ApplyPresetMessage, LaunchPayload, RoomState } from '@within-reason/shared';
import type { MatchControllerContext } from '../src/index.js';
import { MutatorService } from '../src/mutators/index.js';
import {
  HOST_SECRET, cleanups, connectWs, startCustomTestApp, type WsHelper,
} from './fixtures/customRoom.js';

type TestApp = Awaited<ReturnType<typeof startCustomTestApp>>;

function createRoom(app: TestApp, options: Record<string, unknown>) {
  return fetch(app.baseUrl + '/api/rooms', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-host-secret': HOST_SECRET },
    body: JSON.stringify({ mode: 'custom', hostName: 'Alice', gameType: 'Beyond All Reason test-1', ...options }),
  });
}

async function openSocket(app: TestApp, roomId: string, token: string) {
  const client = await connectWs(app.wsBaseUrl + '/ws?' + new URLSearchParams({ room: roomId, token }));
  cleanups.push(() => client.ws.close());
  await client.waitForMessage(m => m.type === 'room_state');
  return client;
}

async function hostRoom(app: TestApp, options: Record<string, unknown>) {
  const response = await createRoom(app, options);
  expect(response.status).toBe(201);
  const created = await response.json() as { roomId: string; hostToken: string; state: RoomState };
  const host = await openSocket(app, created.roomId, created.hostToken);
  return { ...created, host };
}

// A pong follows any broadcasts queued before the acknowledgement on each socket.
async function flush(client: WsHelper) {
  const pong = once(client.ws, 'pong');
  client.ws.ping();
  await pong;
}

it('rejects the entire preset on a late bot failure and publishes one complete state on success', async () => {
  const app = await startCustomTestApp();
  const { roomId, host } = await hostRoom(app, {
    bots: [{ allyTeamId: 1, aiShortName: 'BARb' }],
    modOptions: { startenergy: '1500' },
  });
  const joinResponse = await fetch(app.baseUrl + '/api/rooms/' + roomId + '/join', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ displayName: 'Bob' }),
  });
  expect(joinResponse.status).toBe(200);
  const { joinToken } = await joinResponse.json() as { joinToken: string };
  const guest = await openSocket(app, roomId, joinToken);
  await host.waitForMessage(m => m.type === 'room_state' && m.state.members.filter(p => p.connected).length === 2);
  const before = app.roomManager.getRoomState(roomId);
  const preset: ApplyPresetMessage = {
    type: 'apply_preset',
    requestId: 'preset-1',
    presetName: 'Skirmish',
    updates: { startmetal: '2500' },
    config: {
      mapName: 'All That Glitters v2.2',
      enabledCustomUnits: ['zzz_test_prism_tank'],
      tierStart: { tier: 't2', ecoScale: 1 },
    },
    bots: [{ allyTeamId: 0, aiShortName: 'SimpleAI', aiKind: 'lua' }],
  };

  async function submit(client: WsHelper, message: ApplyPresetMessage) {
    host.messages.length = guest.messages.length = 0;
    client.ws.send(JSON.stringify(message));
    const reply = await client.waitForMessage(m => m.type === 'error' || m.type === 'preset_applied');
    await Promise.all([flush(host), flush(guest)]);
    return reply;
  }

  const invalid: ApplyPresetMessage = {
    ...preset,
    bots: [...preset.bots!, { allyTeamId: 3, aiShortName: 'BARb', aiKind: 'skirmish' }],
  };
  expect(await submit(host, invalid)).toMatchObject({
    type: 'error', requestId: invalid.requestId, code: 'INVALID_ALLY_TEAM',
  });
  expect(host.messages).toHaveLength(1);
  expect(guest.messages).toEqual([]);
  expect(app.roomManager.getRoomState(roomId)).toEqual(before);

  const teams = before.customLobby!.allyTeams;
  const fourTeams = [...teams, ...teams].map((team, allyTeamId) => ({ ...team, allyTeamId }));
  expect(await submit(host, {
    ...preset, requestId: 'four-teams', config: { ...preset.config, allyTeams: fourTeams },
  })).toMatchObject({
    type: 'error', requestId: 'four-teams', code: 'INVALID_ALLY_TEAM_COUNT',
  });
  expect(guest.messages).toEqual([]);
  expect(app.roomManager.getRoomState(roomId)).toEqual(before);

  expect(await submit(guest, { ...preset, requestId: 'preset-2' })).toMatchObject({
    type: 'error', requestId: 'preset-2', code: 'FORBIDDEN',
  });
  expect(host.messages).toEqual([]);
  expect(app.roomManager.getRoomState(roomId)).toEqual(before);

  expect(await submit(host, { ...preset, requestId: 'preset-3' })).toEqual({
    type: 'preset_applied', requestId: 'preset-3',
  });
  const after = app.roomManager.getRoomState(roomId);
  expect(after.customLobby).toMatchObject({ ...preset.config, presetName: preset.presetName });
  expect(after.customLobby?.modOptions).toEqual(preset.updates);
  expect(after.customLobby?.mutators).toHaveLength(1);
  expect(after.customLobby?.mutators?.[0].sha256).not.toBe(before.customLobby?.mutators?.[0].sha256);
  expect(after.slots.filter(s => s.mode === 'ai')).toMatchObject(preset.bots!);
  const broadcast = { type: 'room_state', state: after };
  expect(guest.messages).toEqual([broadcast]);
  expect(host.messages.filter(m => m.type === 'room_state')).toEqual([broadcast]);
});

it('removes the provisional room if its required Tier Start archive cannot be built', async () => {
  const app = await startCustomTestApp({ mutatorService: new MutatorService({ mutatorsDirs: [] }) });
  const response = await createRoom(app, { tierStart: { tier: 't2', ecoScale: 1 } });
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({ error: 'INVALID_MUTATOR' });
  expect(app.roomManager.listRoomIds()).toEqual([]);
  expect(app.roomManager.listRooms()).toEqual([]);
});

it('pins the completed Quick Start archive for the server, launch payload and download', async () => {
  const cacheDir = mkdtempSync(join(tmpdir(), 'wr-lobby-archives-'));
  cleanups.push(() => rmSync(cacheDir, { recursive: true, force: true }));
  let quickStart: string | null = null;
  const mutatorService = new MutatorService({
    cacheDir, maxArchiveEntries: 1,
    mutatorsDirs: [fileURLToPath(new URL('../../mutators/', import.meta.url))],
    catalog: { readQuickStartConfig: () => quickStart },
  });
  const starts: MatchControllerContext[] = [];
  const app = await startCustomTestApp({
    mutatorService,
    matchController: {
      async startMatch(ctx) { starts.push(ctx); },
      async stopMatch() {},
    },
  });
  const options = { enabledCustomUnits: ['zzz_votive_commander'], modOptions: { quick_start: 'enabled' } };
  const { host, hostToken, roomId, state } = await hostRoom(app, options);
  const pending = state.customLobby!.mutators![0];
  quickStart = 'return { commanderNonLabOptions = {} }';
  host.ws.send(JSON.stringify({ type: 'start_match' }));
  const result = await host.waitForMessage(m => m.type === 'error' || m.type === 'match_status', 10_000);
  expect(result).toMatchObject({ type: 'match_status', status: 'WAITING_FOR_CLIENTS' });
  expect(starts).toHaveLength(1);
  const [ctx] = starts;
  const [mounted] = ctx.customMutatorArchives!;
  const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
  const digest = sha256(readFileSync(mounted.archivePath));
  expect(digest).not.toBe(pending.sha256);
  const active = ctx.roomState.customLobby!.mutators![0];
  expect(active).toMatchObject({ sha256: digest, fileName: mounted.fileName, gameType: mounted.gameType });
  expect(ctx.archiveMetadata).toMatchObject({ mutatorArchiveId: active.id, mutatorSha256: digest });
  expect(app.roomManager.getRoomState(roomId).customLobby?.mutators).toEqual([active]);
  expect(host.messages).toContainEqual(expect.objectContaining({
    type: 'room_state',
    state: expect.objectContaining({
      matchStatus: 'WAITING_FOR_CLIENTS',
      customLobby: expect.objectContaining({ mutators: [active] }),
    }),
  }));

  // A second build for the same roster on another game version puts pressure on the one-entry cache.
  quickStart = 'return { commanderNonLabOptions = {}, stockBudget = 999 }';
  const second = await createRoom(app, { ...options, gameType: 'Beyond All Reason test-2' });
  expect(second.status).toBe(201);
  const other = await second.json() as { state: RoomState };
  expect(other.state.customLobby!.mutators![0].sha256).not.toBe(digest);
  expect(sha256(readFileSync(mounted.archivePath))).toBe(digest);

  const headers = { authorization: 'Bearer ' + hostToken };
  const launch = await fetch(app.baseUrl + '/api/rooms/' + roomId + '/launch', { headers });
  expect(launch.status).toBe(200);
  expect((await launch.json() as LaunchPayload).mutators).toEqual([active]);
  const download = await fetch(app.baseUrl + active.downloadUrl, { headers });
  expect(download.status).toBe(200);
  expect(sha256(new Uint8Array(await download.arrayBuffer()))).toBe(digest);
}, 20_000);
