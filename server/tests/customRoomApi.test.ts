import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import type http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';

import {
  type BarMapCatalogEntry,
  type BarModOptionsCatalog,
  type ClientWsMessage,
  type LaunchPayload,
  type LobbyChatMessage,
  type LobbyPreset,
  type RoomState,
  type ServerWsMessage,
  CUSTOM_FACTIONS,
  SCAV_MODE_PACK_ID,
  TIER_START_RECOMMENDED_T4_UNITS,
  TIER_START_REQUIRED_T4_UNITS,
} from '@within-reason/shared';

import {
  MapCatalogService,
  ModOptionsCatalogService,
  PresetStore,
} from '../src/catalog/index.js';
import {
  createServerApp,
  isLauncherVersionOutdated,
  MIN_RECOMMENDED_LAUNCHER_VERSION,
  type MatchController,
  type MatchControllerContext,
  type ServerApp,
} from '../src/index.js';
import { MutatorService } from '../src/mutators/index.js';
import { generateCustomStartScript } from '../src/orchestrator/scriptGenerator.js';
import {
  MOBA_DEFAULT_MOD_OPTIONS,
  MOBA_MAP_FILE_NAME,
  MOBA_MAP_NAME,
  MOBA_MODE_PACK_ID,
  RoomError,
  RoomManager,
} from '../src/rooms/roomManager.js';

const HOST_SECRET = 'custom-test-host-secret';

function createStubCatalogServices(tmpDir: string) {
  const sampleMaps: BarMapCatalogEntry[] = [
    {
      springName: 'Supreme Isthmus v2.1',
      displayName: 'Supreme Isthmus',
      fileName: 'supreme_isthmus_v2.1.sd7',
      author: 'BAR',
      description: 'Classic 8v8',
      certified: true,
      width: 24,
      height: 20,
      playerCountMin: 2,
      playerCountMax: 16,
      mapLists: ['8v8'],
      previewUrl: 'https://api.bar-rts.com/maps/supreme_isthmus_v2.1/texture-mq.jpg',
      startboxesSets: [],
    },
  ];

  const mapCatalogService = new MapCatalogService({
    barDataDir: tmpDir,
    assetCacheDir: tmpDir,
    fetchImpl: async () =>
      new Response(JSON.stringify(sampleMaps), { status: 200 }),
  });

  const modOptionsCatalogService = new ModOptionsCatalogService({
    barDataDir: tmpDir,
    assetCacheDir: tmpDir,
  });

  const presetStore = new PresetStore(path.join(tmpDir, 'presets.json'));

  return { mapCatalogService, modOptionsCatalogService, presetStore };
}

interface WsHelper {
  ws: WebSocket;
  messages: ServerWsMessage[];
  waitForMessage: (
    predicate: (m: ServerWsMessage) => boolean,
    timeoutMs?: number,
  ) => Promise<ServerWsMessage>;
  waitNextMessage: (
    predicate: (m: ServerWsMessage) => boolean,
    timeoutMs?: number,
  ) => Promise<ServerWsMessage>;
  waitClose: (timeoutMs?: number) => Promise<{ code: number; reason: string }>;
}

async function connectWs(url: string): Promise<WsHelper> {
  const ws = new WebSocket(url);
  const messages: ServerWsMessage[] = [];
  const listeners: Array<(m: ServerWsMessage) => void> = [];
  let closedInfo: { code: number; reason: string } | null = null;
  const closeListeners: Array<
    (info: { code: number; reason: string }) => void
  > = [];

  ws.on('message', (raw) => {
    const parsed = JSON.parse(raw.toString('utf8')) as ServerWsMessage;
    messages.push(parsed);
    for (const fn of [...listeners]) {
      fn(parsed);
    }
  });

  ws.on('close', (code, reasonBuf) => {
    closedInfo = { code, reason: reasonBuf.toString('utf8') };
    for (const fn of [...closeListeners]) {
      fn(closedInfo);
    }
  });

  await new Promise<void>((resolve, reject) => {
    ws.once('open', () => resolve());
    ws.once('error', (err) => reject(err));
  });

  const waitForMessage = (
    predicate: (m: ServerWsMessage) => boolean,
    timeoutMs = 3000,
  ): Promise<ServerWsMessage> => {
    const existing = messages.find(predicate);
    if (existing) {
      return Promise.resolve(existing);
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = listeners.indexOf(onMsg);
        if (idx !== -1) listeners.splice(idx, 1);
        reject(new Error('Timed out waiting for WS message'));
      }, timeoutMs);
      const onMsg = (m: ServerWsMessage) => {
        if (predicate(m)) {
          clearTimeout(timer);
          const idx = listeners.indexOf(onMsg);
          if (idx !== -1) listeners.splice(idx, 1);
          resolve(m);
        }
      };
      listeners.push(onMsg);
    });
  };

  const waitNextMessage = (
    predicate: (m: ServerWsMessage) => boolean,
    timeoutMs = 3000,
  ): Promise<ServerWsMessage> => {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = listeners.indexOf(onMsg);
        if (idx !== -1) listeners.splice(idx, 1);
        reject(new Error('Timed out waiting for next WS message'));
      }, timeoutMs);
      const onMsg = (m: ServerWsMessage) => {
        if (predicate(m)) {
          clearTimeout(timer);
          const idx = listeners.indexOf(onMsg);
          if (idx !== -1) listeners.splice(idx, 1);
          resolve(m);
        }
      };
      listeners.push(onMsg);
    });
  };

  const waitClose = (
    timeoutMs = 3000,
  ): Promise<{ code: number; reason: string }> => {
    if (closedInfo) {
      return Promise.resolve(closedInfo);
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error('Timed out waiting for WS close'));
      }, timeoutMs);
      closeListeners.push((info) => {
        clearTimeout(timer);
        resolve(info);
      });
    });
  };

  return { ws, messages, waitForMessage, waitNextMessage, waitClose };
}

function buildMinimalSdfz(): Buffer {
  const script = [
    '[GAME]',
    '{',
    '  Mapname=Test Map v1;',
    '  Gametype=Beyond All Reason test-1;',
    '  NumPlayers=2;',
    '  NumTeams=2;',
    '  NumAllyTeams=2;',
    '  [PLAYER0] { Name=Alpha; Spectator=0; Team=0; }',
    '  [PLAYER1] { Name=Beta; Spectator=0; Team=1; }',
    '  [TEAM0] { TeamLeader=0; AllyTeam=0; }',
    '  [TEAM1] { TeamLeader=1; AllyTeam=1; }',
    '  [ALLYTEAM0] { NumAllies=0; }',
    '  [ALLYTEAM1] { NumAllies=0; }',
    '}',
  ].join('\n');
  const scriptBuf = Buffer.from(script, 'utf8');
  const keyframe = Buffer.alloc(5);
  keyframe[0] = 1;
  keyframe.writeInt32LE(0, 1);
  const newframe = Buffer.from([2]);
  const chunks: Buffer[] = [];
  const pushChunk = (t: number, payload: Buffer) => {
    const ch = Buffer.alloc(8);
    ch.writeFloatLE(t, 0);
    ch.writeUInt32LE(payload.length, 4);
    chunks.push(ch, payload);
  };
  pushChunk(1, keyframe);
  for (let i = 1; i <= 100; i++) {
    pushChunk(1 + i / 30, newframe);
  }
  const streamBuf = Buffer.concat(chunks);
  const header = Buffer.alloc(352, 0);
  header.write('spring demofile\0', 0, 16, 'ascii');
  header.writeInt32LE(5, 16);
  header.writeInt32LE(352, 20);
  header.write('2026.09.03', 24, 255, 'utf8');
  header.writeInt32LE(scriptBuf.length, 304);
  header.writeInt32LE(streamBuf.length, 308);
  header.writeInt32LE(4, 312);
  header.writeInt32LE(5, 316);
  header.writeInt32LE(2, 320);
  return zlib.gzipSync(Buffer.concat([header, scriptBuf, streamBuf]));
}

describe('Custom Lobby RoomManager, REST & WS API', () => {
  const cleanups: Array<() => Promise<void> | void> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop()!;
      await fn();
    }
  });

  async function startCustomTestApp(opts?: {
    matchController?: MatchController;
    maxAIsPerWorker?: number;
    minimapBytes?: Buffer;
    mutatorService?: MutatorService;
    mapCatalogService?: MapCatalogService;
  }) {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bar-custom-test-'));
    cleanups.push(() => {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    const {
      mapCatalogService: defaultMapCatalogService,
      modOptionsCatalogService,
      presetStore,
    } = createStubCatalogServices(tmpDir);
    const mapCatalogService =
      opts?.mapCatalogService ?? defaultMapCatalogService;

    const fakeJpeg = opts?.minimapBytes ?? Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
    const liveMaps = [
      {
        springName: 'Supreme Isthmus v2.1',
        fileName: 'supreme_isthmus_v2.1.sd7',
        width: 24,
        height: 20,
      },
      {
        springName: 'All That Glitters v2.2',
        fileName: 'all_that_glitters_v2.2.sd7',
        width: 20,
        height: 20,
      },
    ];

    const appObj: ServerApp = createServerApp({
      hostSecret: HOST_SECRET,
      barDataDir: tmpDir,
      assetCacheDir: tmpDir,
      maxAIsPerWorker: opts?.maxAIsPerWorker,
      mapCatalogService,
      modOptionsCatalogService,
      presetStore,
      ...(opts?.mutatorService ? { mutatorService: opts.mutatorService } : {}),
      authRateLimiterOptions: { failDelayMs: 0 },
      mapMetadataOptions: {
        fetchImpl: async (input) => {
          const url = String(input);
          if (url.includes('live_maps.validated.json')) {
            return new Response(JSON.stringify(liveMaps), { status: 200 });
          }
          if (url.includes('texture-mq.jpg')) {
            return new Response(new Uint8Array(fakeJpeg), {
              status: 200,
              headers: { 'content-type': 'image/jpeg' },
            });
          }
          return new Response('not found', { status: 404 });
        },
      },
      matchController: opts?.matchController ?? {
        async startMatch() {},
        async stopMatch() {},
      },
    });
    cleanups.push(() => appObj.close());

    await new Promise<void>((resolve) => {
      appObj.server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = appObj.server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${addr.port}`;
    const wsBaseUrl = `ws://127.0.0.1:${addr.port}`;
    return { ...appObj, baseUrl, wsBaseUrl, tmpDir };
  }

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
      type: 'set_mod_options', updates: { siege_preset: 'hard', siege_waves: 'air,swarm' },
    }));
    for (const message of await Promise.all(changed)) {
      if (message.type !== 'room_state') throw new Error('expected room_state');
      expect(message.state.customLobby?.modOptions).toMatchObject({
        siege_queens: '20', siege_spawn: '2', siege_waves: 'swarm,air',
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
      raptor_queen_count: '20', raptor_spawncountmult: '2', siege_waves: 'swarm,air',
    });
    for (const { joinToken, displayName } of [watcher, beta]) {
      const response = await fetch(`${roomUrl}/launch?token=${encodeURIComponent(joinToken)}`);
      expect(response.status).toBe(200);
      const launch = await response.json() as LaunchPayload;
      expect(launch.myPlayerName).toBe(displayName);
      expect(launch.mutators).toEqual(state.customLobby!.mutators);
    }
  });

  it('creates custom room, auto-seats joining player on Team 2, enforces unique sanitized names, and serves launch/minimap/guards', async () => {
    const { baseUrl, roomManager } = await startCustomTestApp();

    // Create custom room
    const createRes = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': HOST_SECRET,
      },
      body: JSON.stringify({
        mode: 'custom',
        passcode: 'custom123',
        hostName: 'Host One',
        mapName: 'Supreme Isthmus v2.1',
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      roomId: string;
      hostToken: string;
      memberId: string;
      state: RoomState;
    };
    expect(created.state.mode).toBe('custom');
    expect(created.state.replay).toBeNull();
    expect(created.state.customLobby?.mapName).toBe('Supreme Isthmus v2.1');
    expect(created.state.customLobby?.allyTeams).toHaveLength(2);
    expect(created.state.slots).toHaveLength(1);
    expect(created.state.slots[0].mode).toBe('human');
    expect(created.state.slots[0].allyTeamId).toBe(0);
    expect(created.state.slots[0].faction).toBe('Armada');
    expect(created.state.slots[0].rgbColor).toHaveLength(3);
    expect(created.state.chatMessages).toEqual([]);

    // Player 2 joins -> auto-seated on Team 2 (allyTeamId: 1)
    const join2Res = await fetch(`${baseUrl}/api/rooms/${created.roomId}/join`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        passcode: 'custom123',
        displayName: 'Bob Ross',
      }),
    });
    expect(join2Res.status).toBe(200);
    const p2 = (await join2Res.json()) as {
      memberId: string;
      joinToken: string;
      state: RoomState;
    };
    expect(p2.state.slots).toHaveLength(2);
    const p2Slot = p2.state.slots.find((s) => s.claimedByMemberId === p2.memberId)!;
    expect(p2Slot.allyTeamId).toBe(1);
    expect(p2Slot.playerNum).toBe(1);

    // Player 3 joins with colliding sanitized name ("Bob   Ross" -> "Bob_Ross" collision)
    const join3Res = await fetch(`${baseUrl}/api/rooms/${created.roomId}/join`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        passcode: 'custom123',
        displayName: 'Bob   Ross',
      }),
    });
    expect(join3Res.status).toBe(200);
    const p3 = (await join3Res.json()) as {
      memberId: string;
      joinToken: string;
      state: RoomState;
    };
    const p3Member = p3.state.members.find((m) => m.memberId === p3.memberId)!;
    expect(p3Member.displayName).toBe('Bob Ross_2');

    // Launch payload sanitizes spaces to underscores (while match is active)
    roomManager.beginMatchAttempt(created.roomId, 8452, 'test-launch-custom-1');
    roomManager.updateMatchStatus(created.roomId, 'WAITING_FOR_CLIENTS');
    const launchRes = await fetch(
      `${baseUrl}/api/rooms/${created.roomId}/launch?token=${p2.joinToken}`,
    );
    expect(launchRes.status).toBe(200);
    const launch = (await launchRes.json()) as LaunchPayload;
    expect(launch.myPlayerName).toBe('Bob_Ross');
    expect(launch.mapName).toBe('Supreme Isthmus v2.1');
    expect(launch.myPasswd.length).toBeGreaterThanOrEqual(16);
    roomManager.updateMatchStatus(created.roomId, 'IDLE');
    roomManager.clearMatchAttempt(created.roomId, 'test-launch-custom-1');

    // Preview returns 400 NOT_RESUME_ROOM
    const previewRes = await fetch(
      `${baseUrl}/api/rooms/${created.roomId}/preview?token=${created.hostToken}`,
    );
    expect(previewRes.status).toBe(400);
    const previewErr = (await previewRes.json()) as { code: string };
    expect(previewErr.code).toBe('NOT_RESUME_ROOM');

    // Minimap serves custom room's map minimap
    const minimapRes = await fetch(
      `${baseUrl}/api/rooms/${created.roomId}/minimap?token=${created.hostToken}`,
    );
    expect(minimapRes.status).toBe(200);
    expect(minimapRes.headers.get('content-type')).toContain('image/jpeg');
  });

  it('guards resume-only RoomManager methods on custom rooms with NOT_RESUME_ROOM', () => {
    const rm = new RoomManager();
    const created = rm.createCustomRoom({
      passcode: 'pass',
      engineVersion: '2026.09.03',
      gameType: 'Beyond All Reason test-1',
      mapName: 'Supreme Isthmus v2.1',
    });

    expect(() => rm.setTimestamp(created.roomId, created.memberId, 10)).toThrow(
      RoomError,
    );
    try {
      rm.buildResumeConfig(created.roomId);
      expect.fail('Expected NOT_RESUME_ROOM');
    } catch (err) {
      expect(err).toBeInstanceOf(RoomError);
      expect((err as RoomError).code).toBe('NOT_RESUME_ROOM');
      expect((err as RoomError).statusCode).toBe(400);
    }
    expect(() => rm.getDemoBuffer(created.roomId)).toThrow(/replay-resume/);
    expect(() => rm.getParsedReplay(created.roomId)).toThrow(/replay-resume/);
  });

  it('handles all custom WS actions, permissions, compact playerNums, chat, kick, and start_match CustomLaunchPlan', async () => {
    const capturedStarts: MatchControllerContext[] = [];
    const { baseUrl, wsBaseUrl } = await startCustomTestApp({
      maxAIsPerWorker: 2,
      matchController: {
        async startMatch(ctx) {
          capturedStarts.push(ctx);
          ctx.emitStatus('WAITING_FOR_CLIENTS', 'Ready');
        },
        async stopMatch() {},
      },
    });

    const createRes = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': HOST_SECRET,
      },
      body: JSON.stringify({
        mode: 'custom',
        passcode: 'ws-pass',
        hostName: 'Host Alpha',
      }),
    });
    const created = (await createRes.json()) as {
      roomId: string;
      hostToken: string;
      memberId: string;
      state: RoomState;
    };

    const joinRes = await fetch(`${baseUrl}/api/rooms/${created.roomId}/join`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ passcode: 'ws-pass', displayName: 'Player Beta' }),
    });
    const p2 = (await joinRes.json()) as {
      memberId: string;
      joinToken: string;
      state: RoomState;
    };

    const join3Res = await fetch(`${baseUrl}/api/rooms/${created.roomId}/join`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ passcode: 'ws-pass', displayName: 'KickMe' }),
    });
    const p3 = (await join3Res.json()) as {
      memberId: string;
      joinToken: string;
      state: RoomState;
    };

    const hostWs = await connectWs(
      `${wsBaseUrl}/ws?room=${created.roomId}&token=${created.hostToken}`,
    );
    const p2Ws = await connectWs(
      `${wsBaseUrl}/ws?room=${created.roomId}&token=${p2.joinToken}`,
    );
    const p3Ws = await connectWs(
      `${wsBaseUrl}/ws?room=${created.roomId}&token=${p3.joinToken}`,
    );
    cleanups.push(() => {
      hostWs.ws.close();
      p2Ws.ws.close();
      p3Ws.ws.close();
    });

    await hostWs.waitForMessage((m) => m.type === 'room_state');
    await p2Ws.waitForMessage((m) => m.type === 'room_state');
    await p3Ws.waitForMessage((m) => m.type === 'room_state');

    // 1. update_custom_config (non-host rejected, host succeeds + clamps boxes)
    const nonHostConfigErr = p2Ws.waitNextMessage(
      (m) => m.type === 'error' && m.code === 'FORBIDDEN',
    );
    p2Ws.ws.send(
      JSON.stringify({ type: 'update_custom_config', title: 'Hijack' }),
    );
    await nonHostConfigErr;

    const configUpdated = hostWs.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.customLobby?.mapName === 'All That Glitters v2.2',
    );
    hostWs.ws.send(
      JSON.stringify({
        type: 'update_custom_config',
        title: 'Pro 2v2',
        mapName: 'All That Glitters v2.2',
        startPosType: 2,
        allyTeams: [
          {
            allyTeamId: 0,
            name: 'North',
            startBox: { left: -0.5, top: 0, right: 0.3, bottom: 1.5 },
          },
          {
            allyTeamId: 1,
            name: 'South',
            startBox: { left: 0.7, top: 0, right: 1.2, bottom: 1 },
          },
        ],
        mapOptions: { waterlevel: '10' },
        presetName: 'MyPreset',
        startBoxesSetEncoded: null,
      }),
    );
    const configMsg = await configUpdated;
    if (configMsg.type !== 'room_state') throw new Error('expected room_state');
    expect(configMsg.state.customLobby?.allyTeams[0].startBox).toEqual({
      left: 0,
      top: 0,
      right: 0.3,
      bottom: 1,
    });
    expect(configMsg.state.customLobby?.startBoxesSetEncoded).toBeUndefined();
    expect(configMsg.state.customLobby?.presetName).toBe('MyPreset');

    // 2. set_mod_options (merge + null delete + validation)
    const modOptsUpdated = hostWs.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.customLobby?.modOptions.startmetal === '2000',
    );
    hostWs.ws.send(
      JSON.stringify({
        type: 'set_mod_options',
        updates: { startmetal: '2000', multiplier_resourceincome: '2' },
        presetName: null,
      }),
    );
    const modOptsMsg = await modOptsUpdated;
    if (modOptsMsg.type !== 'room_state') throw new Error('expected room_state');
    expect(modOptsMsg.state.customLobby?.presetName).toBeUndefined();

    const modOptsDeleted = hostWs.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.customLobby?.modOptions.multiplier_resourceincome === undefined,
    );
    hostWs.ws.send(
      JSON.stringify({
        type: 'set_mod_options',
        updates: { multiplier_resourceincome: null },
      }),
    );
    await modOptsDeleted;

    const badModOpt = hostWs.waitNextMessage(
      (m) => m.type === 'error' && m.code === 'INVALID_MOD_OPTION',
    );
    hostWs.ws.send(
      JSON.stringify({
        type: 'set_mod_options',
        updates: { 'bad-key!': '1' },
      }),
    );
    await badModOpt;

    // 3. set_ally_team_count (3 teams, then back to 2 reassigns slots)
    const threeTeams = hostWs.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.customLobby?.allyTeams.length === 3,
    );
    hostWs.ws.send(
      JSON.stringify({ type: 'set_ally_team_count', count: 3 }),
    );
    await threeTeams;

    const movedToTeam2 = p2Ws.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.slots.find((s) => s.claimedByMemberId === p2.memberId)
          ?.allyTeamId === 2,
    );
    p2Ws.ws.send(JSON.stringify({ type: 'move_to_team', allyTeamId: 2 }));
    await movedToTeam2;

    const backToTwo = hostWs.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.customLobby?.allyTeams.length === 2,
    );
    hostWs.ws.send(
      JSON.stringify({ type: 'set_ally_team_count', count: 2 }),
    );
    const backToTwoMsg = await backToTwo;
    if (backToTwoMsg.type !== 'room_state') throw new Error('expected');
    const p2AfterShrink = backToTwoMsg.state.slots.find(
      (s) => s.claimedByMemberId === p2.memberId,
    )!;
    expect(p2AfterShrink.allyTeamId).toBe(0); // 2 % 2 === 0

    // 4. add_ai_slot: BARb (defaults aiVersion='stable', skirmish) + RaptorsAI (lua) + extra BARb to remove
    const barbAdded = hostWs.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.slots.some((s) => s.mode === 'ai' && s.aiShortName === 'BARb'),
    );
    hostWs.ws.send(
      JSON.stringify({
        type: 'add_ai_slot',
        allyTeamId: 1,
        aiShortName: 'BARb',
        aiOptions: { difficulty: 'hard' },
      }),
    );
    const barbState = await barbAdded;
    if (barbState.type !== 'room_state') throw new Error('expected');
    const barbSlot = barbState.state.slots.find((s) => s.aiShortName === 'BARb')!;
    expect(barbSlot.aiVersion).toBe('stable');
    expect(barbSlot.aiKind).toBe('skirmish');

    const raptorAdded = hostWs.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.slots.some((s) => s.aiShortName === 'RaptorsAI'),
    );
    hostWs.ws.send(
      JSON.stringify({
        type: 'add_ai_slot',
        allyTeamId: 1,
        aiShortName: 'RaptorsAI',
      }),
    );
    const raptorState = await raptorAdded;
    if (raptorState.type !== 'room_state') throw new Error('expected');
    const raptorSlot = raptorState.state.slots.find(
      (s) => s.aiShortName === 'RaptorsAI',
    )!;
    expect(raptorSlot.aiKind).toBe('lua');

    // Add a 2nd BARb then remove the 1st BARb -> playerNum & teamId stay compact 0..N-1
    const barb2Added = hostWs.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.slots.filter((s) => s.aiShortName === 'BARb').length === 2,
    );
    hostWs.ws.send(
      JSON.stringify({
        type: 'add_ai_slot',
        allyTeamId: 0,
        aiShortName: 'BARb',
      }),
    );
    await barb2Added;

    const removedAi = hostWs.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.slots.filter((s) => s.aiShortName === 'BARb').length === 1,
    );
    hostWs.ws.send(
      JSON.stringify({ type: 'remove_slot', playerNum: barbSlot.playerNum }),
    );
    const afterRemove = await removedAi;
    if (afterRemove.type !== 'room_state') throw new Error('expected');
    expect(afterRemove.state.slots.map((s) => s.playerNum)).toEqual(
      afterRemove.state.slots.map((_, i) => i),
    );

    // 5. claim_spectator + move_to_team back
    const p2Spec = p2Ws.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.slots.find((s) => s.claimedByMemberId === p2.memberId)?.mode ===
          'spectator',
    );
    p2Ws.ws.send(JSON.stringify({ type: 'claim_spectator' }));
    const p2SpecMsg = await p2Spec;
    if (p2SpecMsg.type !== 'room_state') throw new Error('expected');
    expect(
      p2SpecMsg.state.slots.find((s) => s.claimedByMemberId === p2.memberId)
        ?.allyTeamId,
    ).toBeNull();

    const p2Back = p2Ws.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.slots.find((s) => s.claimedByMemberId === p2.memberId)?.mode ===
          'human',
    );
    p2Ws.ws.send(JSON.stringify({ type: 'move_to_team', allyTeamId: 1 }));
    await p2Back;

    // 6. update_slot_settings permission checks
    const p2FactionOk = p2Ws.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.slots.find((s) => s.claimedByMemberId === p2.memberId)
          ?.faction === 'Cortex',
    );
    p2Ws.ws.send(
      JSON.stringify({
        type: 'update_slot_settings',
        faction: 'Cortex',
        rgbColor: [0.2, 0.8, 0.4],
      }),
    );
    await p2FactionOk;

    // Player 2 cannot set handicap on self
    const p2HandicapErr = p2Ws.waitNextMessage(
      (m) => m.type === 'error' && m.code === 'FORBIDDEN',
    );
    p2Ws.ws.send(
      JSON.stringify({ type: 'update_slot_settings', handicap: 25 }),
    );
    await p2HandicapErr;

    // Player 2 cannot update another player's slot
    const p2OtherErr = p2Ws.waitNextMessage(
      (m) => m.type === 'error' && m.code === 'FORBIDDEN',
    );
    p2Ws.ws.send(
      JSON.stringify({
        type: 'update_slot_settings',
        playerNum: 0,
        faction: 'Legion',
      }),
    );
    await p2OtherErr;

    // Host updates AI handicap (clamped) and options
    const aiSlotNow = afterRemove.state.slots.find(
      (s) => s.aiShortName === 'BARb',
    )!;
    const hostAiEdit = hostWs.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.slots.find((s) => s.playerNum === aiSlotNow.playerNum)
          ?.handicap === 100,
    );
    hostWs.ws.send(
      JSON.stringify({
        type: 'update_slot_settings',
        playerNum: aiSlotNow.playerNum,
        handicap: 150,
        aiVersion: 'dev',
      }),
    );
    const aiEditedMsg = await hostAiEdit;
    if (aiEditedMsg.type !== 'room_state') throw new Error('expected');
    expect(
      aiEditedMsg.state.slots.find((s) => s.playerNum === aiSlotNow.playerNum)
        ?.aiVersion,
    ).toBe('dev');

    // 7. kick_member -> closes WS 4003, removes slot, compacts playerNums
    const p3Closed = p3Ws.waitClose();
    const afterKick = hostWs.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        !m.state.members.some((mem) => mem.memberId === p3.memberId),
    );
    hostWs.ws.send(
      JSON.stringify({ type: 'kick_member', memberId: p3.memberId }),
    );
    const closeInfo = await p3Closed;
    expect(closeInfo.code).toBe(4003);
    const kickedState = await afterKick;
    if (kickedState.type !== 'room_state') throw new Error('expected');
    expect(kickedState.state.slots.map((s) => s.playerNum)).toEqual(
      kickedState.state.slots.map((_, i) => i),
    );

    // 8. balance_teams
    const balanced = hostWs.waitNextMessage((m) => m.type === 'room_state');
    hostWs.ws.send(JSON.stringify({ type: 'balance_teams' }));
    const balancedMsg = await balanced;
    if (balancedMsg.type !== 'room_state') throw new Error('expected');
    const humans = balancedMsg.state.slots.filter((s) => s.mode === 'human');
    expect(humans.map((h) => h.allyTeamId).sort()).toEqual([0, 1]);

    // 9. send_chat -> broadcasts chat_message to all room members
    const p2Chat = p2Ws.waitNextMessage((m) => m.type === 'chat_message');
    hostWs.ws.send(
      JSON.stringify({ type: 'send_chat', text: '  gl hf everyone!  ' }),
    );
    const chatEv = await p2Chat;
    expect(chatEv.type).toBe('chat_message');
    if (chatEv.type !== 'chat_message') throw new Error('expected');
    const chatMsg: LobbyChatMessage = chatEv.message;
    expect(chatMsg.text).toBe('gl hf everyone!');
    expect(chatMsg.senderName).toBe('Host Alpha');
    expect(chatMsg.isHost).toBe(true);

    // 10. start_match -> builds CustomLaunchPlan accurately & generates valid script.txt
    const matchWaiting = hostWs.waitNextMessage(
      (m) => m.type === 'match_status' && m.status === 'WAITING_FOR_CLIENTS',
    );
    hostWs.ws.send(JSON.stringify({ type: 'start_match' }));
    await matchWaiting;

    expect(capturedStarts).toHaveLength(1);
    const ctx = capturedStarts[0];
    expect(ctx.mode).toBe('custom');
    expect(ctx.customHumanPlayerNums).toEqual([0, 1]);
    expect(ctx.deferCustomWorkersUntilHumanJoins).toBe(true);
    // 1 skirmish AI (BARb) + 1 LuaAI (RaptorsAI) -> exactly 1 headless worker!
    expect(ctx.customWorkers).toHaveLength(1);
    expect(ctx.customWorkers![0].playerNum).toBe(2);
    expect(ctx.customWorkers![0].name).toBe('BAR_AI_Worker_0');

    const scriptInput = ctx.customScriptInput!;
    expect(scriptInput.players.map((p) => p.name)).toEqual([
      'Host_Alpha',
      'Player_Beta',
      'BAR_AI_Worker_0',
    ]);
    expect(scriptInput.ais).toHaveLength(2);
    const barbAiSpec = scriptInput.ais.find((a) => a.shortName === 'BARb')!;
    const raptorAiSpec = scriptInput.ais.find(
      (a) => a.shortName === 'RaptorsAI',
    )!;
    expect(barbAiSpec.hostPlayerNum).toBe(2); // worker
    expect(raptorAiSpec.hostPlayerNum).toBe(0); // first human, zero workers!

    // Launch payload matches script.txt player name verbatim
    const p2LaunchRes = await fetch(
      `${baseUrl}/api/rooms/${created.roomId}/launch?token=${p2.joinToken}`,
    );
    const p2Launch = (await p2LaunchRes.json()) as LaunchPayload;
    expect(p2Launch.myPlayerName).toBe('Player_Beta');

    // Script generates without throwing
    const scriptText = generateCustomStartScript({
      ...scriptInput,
      hostPort: ctx.hostPort!,
      autohostIp: '127.0.0.1',
      autohostPort: 9999,
    });
    expect(scriptText).toContain('Name=Player_Beta;');
    expect(scriptText).toContain('ShortName=RaptorsAI;');
  });

  it('supports send_chat and kick_member in resume rooms as well', async () => {
    const { baseUrl, wsBaseUrl } = await startCustomTestApp();
    const sdfz = buildMinimalSdfz();
    const form = new FormData();
    form.set(
      'replay',
      new Blob([new Uint8Array(sdfz)], { type: 'application/gzip' }),
      'test.sdfz',
    );
    form.set('passcode', 'respass');
    form.set('hostName', 'ResumeHost');

    const createRes = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: { 'x-host-secret': HOST_SECRET },
      body: form,
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      roomId: string;
      hostToken: string;
      state: RoomState;
    };
    expect(created.state.mode).toBe('resume');

    const joinRes = await fetch(`${baseUrl}/api/rooms/${created.roomId}/join`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ passcode: 'respass', displayName: 'Joiner' }),
    });
    const joiner = (await joinRes.json()) as {
      memberId: string;
      joinToken: string;
    };

    const hostWs = await connectWs(
      `${wsBaseUrl}/ws?room=${created.roomId}&token=${created.hostToken}`,
    );
    const joinerWs = await connectWs(
      `${wsBaseUrl}/ws?room=${created.roomId}&token=${joiner.joinToken}`,
    );
    cleanups.push(() => {
      hostWs.ws.close();
      joinerWs.ws.close();
    });
    await hostWs.waitForMessage((m) => m.type === 'room_state');
    await joinerWs.waitForMessage((m) => m.type === 'room_state');

    const chatPromise = joinerWs.waitNextMessage((m) => m.type === 'chat_message');
    hostWs.ws.send(JSON.stringify({ type: 'send_chat', text: 'hello resume' }));
    const chat = await chatPromise;
    expect(chat.type === 'chat_message' && chat.message.text).toBe(
      'hello resume',
    );

    const closedPromise = joinerWs.waitClose();
    hostWs.ws.send(
      JSON.stringify({ type: 'kick_member', memberId: joiner.memberId }),
    );
    const closed = await closedPromise;
    expect(closed.code).toBe(4003);
  });

  it('serves catalog and preset REST endpoints with proper auth checks', async () => {
    const { baseUrl } = await startCustomTestApp();

    // Unauthenticated requests -> 401
    expect((await fetch(`${baseUrl}/api/catalog/maps`)).status).toBe(401);
    expect(
      (await fetch(`${baseUrl}/api/catalog/minimap?map=Supreme%20Isthmus%20v2.1`))
        .status,
    ).toBe(401);
    expect((await fetch(`${baseUrl}/api/catalog/modoptions`)).status).toBe(401);
    expect((await fetch(`${baseUrl}/api/presets`)).status).toBe(401);

    // Create room so we also have a member token
    const createRes = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': HOST_SECRET,
      },
      body: JSON.stringify({
        mode: 'custom',
        passcode: 'catpass',
      }),
    });
    const created = (await createRes.json()) as {
      roomId: string;
      hostToken: string;
    };

    const joinRes = await fetch(`${baseUrl}/api/rooms/${created.roomId}/join`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ passcode: 'catpass', displayName: 'Viewer' }),
    });
    const member = (await joinRes.json()) as { joinToken: string };

    // Member token (with explicit room=) can read catalog & presets
    const mapsRes = await fetch(
      `${baseUrl}/api/catalog/maps?room=${created.roomId}&token=${member.joinToken}`,
    );
    expect(mapsRes.status).toBe(200);
    const mapsBody = (await mapsRes.json()) as { maps: BarMapCatalogEntry[] };
    expect(mapsBody.maps.some((m) => m.springName === 'Supreme Isthmus v2.1')).toBe(
      true,
    );

    const catMinimapRes = await fetch(
      `${baseUrl}/api/catalog/minimap?map=${encodeURIComponent('Supreme Isthmus v2.1')}&room=${created.roomId}&token=${member.joinToken}`,
    );
    expect(catMinimapRes.status).toBe(200);
    expect(catMinimapRes.headers.get('content-type')).toContain('image/jpeg');

    const modOptsRes = await fetch(
      `${baseUrl}/api/catalog/modoptions?room=${created.roomId}&token=${member.joinToken}`,
    );
    expect(modOptsRes.status).toBe(200);
    const modOptsBody = (await modOptsRes.json()) as BarModOptionsCatalog;
    expect(modOptsBody.options.length).toBeGreaterThan(0);

    const presetsRes = await fetch(
      `${baseUrl}/api/presets?room=${created.roomId}&token=${member.joinToken}`,
    );
    expect(presetsRes.status).toBe(200);
    const presetsBody = (await presetsRes.json()) as { presets: LobbyPreset[] };
    expect(presetsBody.presets.some((p) => p.builtIn)).toBe(true);

    // Non-host member cannot mutate presets (401)
    const memberPostPreset = await fetch(`${baseUrl}/api/presets`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${member.joinToken}`,
      },
      body: JSON.stringify({ name: 'Test', modOptions: { startmetal: '1500' } }),
    });
    expect(memberPostPreset.status).toBe(401);

    // Host can save, delete, and import Chobby presets
    const saveRes = await fetch(`${baseUrl}/api/presets`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': HOST_SECRET,
      },
      body: JSON.stringify({
        name: 'Custom Eco',
        modOptions: { startmetal: '5000', startenergy: '5000' },
      }),
    });
    expect(saveRes.status).toBe(201);
    const savedBody = (await saveRes.json()) as { preset: LobbyPreset };
    expect(savedBody.preset.name).toBe('Custom Eco');
    expect(savedBody.preset.modOptions.startmetal).toBe('5000');

    const delRes = await fetch(
      `${baseUrl}/api/presets/${savedBody.preset.id}`,
      {
        method: 'DELETE',
        headers: { 'x-host-secret': HOST_SECRET },
      },
    );
    expect(delRes.status).toBe(200);

    // Deleting missing or built-in preset returns 404
    const delMissing = await fetch(`${baseUrl}/api/presets/builtin-standard`, {
      method: 'DELETE',
      headers: { 'x-host-secret': HOST_SECRET },
    });
    expect(delMissing.status).toBe(404);

    // Import Chobby presets
    const importRes = await fetch(`${baseUrl}/api/presets/import-chobby`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': HOST_SECRET,
      },
      body: JSON.stringify({
        rawJson: {
          'Chobby 2v2': {
            Map: 'Supreme Isthmus v2.1',
            Modoptions: { startmetal: 3000 },
            'Start Boxes': [
              { left: 0, top: 0, right: 50, bottom: 200 },
              { left: 150, top: 0, right: 200, bottom: 200 },
            ],
            Bots: {
              bot1: { aiLib: 'BARb', allyNumber: 1, side: 0, handicap: 10 },
            },
          },
        },
      }),
    });
    expect(importRes.status).toBe(200);
    const importBody = (await importRes.json()) as {
      imported: LobbyPreset[];
      count: number;
    };
    expect(importBody.count).toBe(1);
    expect(importBody.imported[0].startBoxes?.[0]).toEqual({
      left: 0,
      top: 0,
      right: 0.25,
      bottom: 1,
    });
    expect(importBody.imported[0].bots?.[0].aiShortName).toBe('BARb');
  });

  it('lists mutators catalog, enables mutator via WS, serves authenticated .sdz with matching SHA-256, and forwards customMutatorArchives on start_match', async () => {
    const startedContexts: MatchControllerContext[] = [];
    const { baseUrl, wsBaseUrl } = await startCustomTestApp({
      matchController: {
        async startMatch(ctx) {
          startedContexts.push(ctx);
        },
        async stopMatch() {},
      },
    });

    // Unauthenticated catalog checks fail 401
    const unauthMut = await fetch(`${baseUrl}/api/catalog/mutators`);
    expect(unauthMut.status).toBe(401);
    const unauthCustomUnits = await fetch(`${baseUrl}/api/catalog/custom-units`);
    expect(unauthCustomUnits.status).toBe(401);

    // Authenticated catalog exposes standalone custom units (and mode filtering)
    const catRes = await fetch(`${baseUrl}/api/catalog/mutators`, {
      headers: { 'x-host-secret': HOST_SECRET },
    });
    expect(catRes.status).toBe(200);
    const catBody = (await catRes.json()) as {
      units: Array<{ id: string; modes?: string[] }>;
      mutators: Array<{ id: string; kind?: string; units: Array<{ id: string }> }>;
    };
    expect(catBody.units.length).toBeGreaterThanOrEqual(4);
    expect(catBody.units.map((u) => u.id)).toContain('zzz_test_arc_spire');
    expect(catBody.units.map((u) => u.id)).toContain('zzz_test_prism_tank');

    const stdUnitsRes = await fetch(
      `${baseUrl}/api/catalog/custom-units?mode=standard`,
      { headers: { 'x-host-secret': HOST_SECRET } },
    );
    expect(stdUnitsRes.status).toBe(200);
    const stdUnitsBody = (await stdUnitsRes.json()) as {
      units: Array<{ id: string }>;
    };
    expect(stdUnitsBody.units.map((u) => u.id)).toContain('zzz_test_prism_tank');
    expect(stdUnitsBody.units.map((u) => u.id)).toContain('zzz_test_arc_spire');

    const mobaUnitsRes = await fetch(
      `${baseUrl}/api/catalog/custom-units?mode=moba`,
      { headers: { 'x-host-secret': HOST_SECRET } },
    );
    expect(mobaUnitsRes.status).toBe(200);
    const mobaUnitsBody = (await mobaUnitsRes.json()) as {
      units: Array<{ id: string }>;
    };
    expect(mobaUnitsBody.units.map((u) => u.id)).toContain('zzz_test_arc_spire');
    expect(mobaUnitsBody.units.map((u) => u.id)).not.toContain('zzz_test_prism_tank');

    const badModeRes = await fetch(
      `${baseUrl}/api/catalog/custom-units?mode=bogus`,
      { headers: { 'x-host-secret': HOST_SECRET } },
    );
    expect(badModeRes.status).toBe(400);

    // Create custom room
    const createRes = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': HOST_SECRET,
      },
      body: JSON.stringify({
        mode: 'custom',
        passcode: 'mut-pass',
        hostName: 'HostOne',
        mapName: 'AcidicQuarry 5.17',
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      roomId: string;
      hostToken: string;
    };

    const helper = await connectWs(
      `${wsBaseUrl}/ws?room=${encodeURIComponent(created.roomId)}&token=${encodeURIComponent(created.hostToken)}`,
    );
    await helper.waitForMessage((m) => m.type === 'room_state');

    // Enable standalone custom units via update_custom_config.enabledCustomUnits
    const updatedPromise = helper.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        (m.state.customLobby?.mutators?.length ?? 0) === 1,
    );
    helper.ws.send(
      JSON.stringify({
        type: 'update_custom_config',
        enabledCustomUnits: ['zzz_test_arc_spire', 'zzz_test_prism_tank'],
      }),
    );
    const updatedMsg = await updatedPromise;
    if (updatedMsg.type !== 'room_state') throw new Error('expected room_state');
    const mutSpec = updatedMsg.state.customLobby!.mutators![0];
    expect(mutSpec.id).toMatch(/^custom-units-[0-9a-f]{12}$/);
    expect(mutSpec.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(mutSpec.downloadUrl).toBe(
      `/api/rooms/${created.roomId}/mutators/${mutSpec.id}.sdz`,
    );

    // Unauthenticated download returns 401
    const unauthDl = await fetch(`${baseUrl}${mutSpec.downloadUrl}`);
    expect(unauthDl.status).toBe(401);

    // Authenticated download returns exact bytes matching sha256
    const dlRes = await fetch(
      `${baseUrl}${mutSpec.downloadUrl}?token=${encodeURIComponent(created.hostToken)}`,
    );
    expect(dlRes.status).toBe(200);
    const sdzBuf = Buffer.from(await dlRes.arrayBuffer());
    expect(sdzBuf.subarray(0, 2).toString('ascii')).toBe('PK');
    const crypto = await import('node:crypto');
    const gotSha = crypto.createHash('sha256').update(sdzBuf).digest('hex');
    expect(gotSha).toBe(mutSpec.sha256);

    // start_match forwards customMutatorArchives to matchController
    const statusPromise = helper.waitNextMessage(
      (m) => m.type === 'match_status' && m.status === 'WAITING_FOR_CLIENTS',
    );
    helper.ws.send(JSON.stringify({ type: 'start_match' }));
    await statusPromise;
    expect(startedContexts.length).toBe(1);
    expect(startedContexts[0].customMutatorArchives).toHaveLength(1);
    expect(startedContexts[0].customMutatorArchives![0].fileName).toBe(
      mutSpec.fileName,
    );
    expect(startedContexts[0].customMutatorArchives![0].gameType).toBe(
      mutSpec.gameType,
    );

    // LaunchPayload includes mutators[] while match is active
    const launchRes = await fetch(
      `${baseUrl}/api/rooms/${created.roomId}/launch?token=${encodeURIComponent(created.hostToken)}`,
    );
    expect(launchRes.status).toBe(200);
    const launchBody = (await launchRes.json()) as {
      mutators?: Array<{ id: string; sha256: string }>;
    };
    expect(launchBody.mutators?.[0]?.id).toBe(mutSpec.id);
    expect(launchBody.mutators?.[0]?.sha256).toBe(mutSpec.sha256);

    const stoppedPromise = helper.waitNextMessage(
      (m) => m.type === 'match_status' && m.status === 'STOPPED',
    );
    helper.ws.send(JSON.stringify({ type: 'stop_match' }));
    await stoppedPromise;
    helper.ws.close();

    // MOBA room rejects standard-only custom unit on create and WS update, allows moba-tagged unit
    const badMobaCreate = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': HOST_SECRET,
      },
      body: JSON.stringify({
        mode: 'custom',
        gameMode: 'moba',
        passcode: 'moba-pass',
        hostName: 'MobaHost',
        enabledCustomUnits: ['zzz_test_prism_tank'],
      }),
    });
    expect(badMobaCreate.status).toBe(400);

    const okMobaCreate = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': HOST_SECRET,
      },
      body: JSON.stringify({
        mode: 'custom',
        gameMode: 'moba',
        passcode: 'moba-pass',
        hostName: 'MobaHost',
        enabledCustomUnits: ['zzz_test_arc_spire'],
      }),
    });
    expect(okMobaCreate.status).toBe(201);
    const mobaCreated = (await okMobaCreate.json()) as {
      roomId: string;
      hostToken: string;
    };
    const mobaWs = await connectWs(
      `${wsBaseUrl}/ws?room=${encodeURIComponent(mobaCreated.roomId)}&token=${encodeURIComponent(mobaCreated.hostToken)}`,
    );
    await mobaWs.waitForMessage((m) => m.type === 'room_state');
    const wsErrPromise = mobaWs.waitNextMessage((m) => m.type === 'error');
    mobaWs.ws.send(
      JSON.stringify({
        type: 'update_custom_config',
        enabledCustomUnits: ['zzz_test_prism_tank'],
      }),
    );
    const wsErr = await wsErrPromise;
    expect(wsErr.type).toBe('error');
    if (wsErr.type === 'error') {
      expect(wsErr.code).toBe('INVALID_MUTATOR');
      expect(wsErr.message).toMatch(/not enabled for game mode "moba"/i);
    }
    mobaWs.ws.close();
  });

  it('tracks map playCount & lastPlayedAt in GET /api/catalog/maps after start_match in custom and resume modes', async () => {
    const { baseUrl, wsBaseUrl } = await startCustomTestApp({
      matchController: {
        async startMatch(ctx) {
          ctx.emitStatus('WAITING_FOR_CLIENTS', 'Ready');
        },
        async stopMatch() {},
      },
    });

    // Initial map catalog has playCount 0 and lastPlayedAt null
    const initialMapsRes = await fetch(`${baseUrl}/api/catalog/maps`, {
      headers: { 'x-host-secret': HOST_SECRET },
    });
    expect(initialMapsRes.status).toBe(200);
    const initialMaps = (await initialMapsRes.json()) as {
      maps: BarMapCatalogEntry[];
    };
    const isthmusInit = initialMaps.maps.find(
      (m) => m.springName === 'Supreme Isthmus v2.1',
    );
    expect(isthmusInit?.playCount).toBe(0);
    expect(isthmusInit?.lastPlayedAt).toBeNull();

    // Start a custom match on Supreme Isthmus v2.1
    const createRes = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': HOST_SECRET,
      },
      body: JSON.stringify({
        mode: 'custom',
        passcode: 'stats-pass',
        hostName: 'StatsHost',
        mapName: 'Supreme Isthmus v2.1',
      }),
    });
    const created = (await createRes.json()) as {
      roomId: string;
      hostToken: string;
    };

    const hostWs = await connectWs(
      `${wsBaseUrl}/ws?room=${created.roomId}&token=${created.hostToken}`,
    );
    cleanups.push(() => hostWs.ws.close());
    await hostWs.waitForMessage((m) => m.type === 'room_state');

    const waitStarted = hostWs.waitNextMessage(
      (m) => m.type === 'match_status' && m.status === 'WAITING_FOR_CLIENTS',
    );
    hostWs.ws.send(JSON.stringify({ type: 'start_match' }));
    await waitStarted;

    // Wait briefly for post-startMatch stats recording
    await new Promise((r) => setTimeout(r, 20));

    const afterCustomMapsRes = await fetch(`${baseUrl}/api/catalog/maps`, {
      headers: { 'x-host-secret': HOST_SECRET },
    });
    const afterCustomMaps = (await afterCustomMapsRes.json()) as {
      maps: BarMapCatalogEntry[];
    };
    const isthmusAfter = afterCustomMaps.maps.find(
      (m) => m.springName === 'Supreme Isthmus v2.1',
    );
    expect(isthmusAfter?.playCount).toBe(1);
    expect(typeof isthmusAfter?.lastPlayedAt).toBe('string');
  });

  it('supports FFA mode (unique allyTeamIds for humans + bots, spectator toggle, and restore 2 teams) and prevents stateless members', async () => {
    const { baseUrl, wsBaseUrl } = await startCustomTestApp();

    const createRes = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': HOST_SECRET,
      },
      body: JSON.stringify({
        mode: 'custom',
        passcode: 'ffa-pass',
        hostName: 'HostOne',
        mapName: 'Supreme Isthmus v2.1',
        startBoxesSetEncoded: 'encoded-2-teams',
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      roomId: string;
      hostToken: string;
      memberId: string;
      state: RoomState;
    };

    const p2JoinRes = await fetch(`${baseUrl}/api/rooms/${created.roomId}/join`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ passcode: 'ffa-pass', displayName: 'PlayerTwo' }),
    });
    const p2 = (await p2JoinRes.json()) as {
      memberId: string;
      joinToken: string;
      state: RoomState;
    };
    // Joining a custom room ALWAYS seats member on a team (never stateless)
    expect(
      p2.state.members.find((m) => m.memberId === p2.memberId)
        ?.claimedPlayerNum,
    ).not.toBeNull();

    const hostWs = await connectWs(
      `${wsBaseUrl}/ws?room=${created.roomId}&token=${created.hostToken}`,
    );
    const p2Ws = await connectWs(
      `${wsBaseUrl}/ws?room=${created.roomId}&token=${p2.joinToken}`,
    );
    cleanups.push(() => {
      hostWs.ws.close();
      p2Ws.ws.close();
    });
    await hostWs.waitForMessage((m) => m.type === 'room_state');
    await p2Ws.waitForMessage((m) => m.type === 'room_state');

    // Add 1 AI bot
    const botAdded = hostWs.waitNextMessage(
      (m) => m.type === 'room_state' && m.state.slots.some((s) => s.mode === 'ai'),
    );
    hostWs.ws.send(
      JSON.stringify({
        type: 'add_ai_slot',
        allyTeamId: 0,
        aiShortName: 'BARb',
      }),
    );
    await botAdded;

    // Stateless prevention: unclaim_slot rejected in custom mode; remove_slot rejected for human
    const unclaimErr = p2Ws.waitNextMessage(
      (m) => m.type === 'error' && m.code === 'NOT_RESUME_ROOM',
    );
    p2Ws.ws.send(JSON.stringify({ type: 'unclaim_slot' }));
    await unclaimErr;

    const p2SlotNum = p2.state.slots.find(
      (s) => s.claimedByMemberId === p2.memberId,
    )!.playerNum;
    const removeHumanErr = hostWs.waitNextMessage(
      (m) => m.type === 'error' && m.code === 'CANNOT_REMOVE_CLAIMED_SLOT',
    );
    hostWs.ws.send(
      JSON.stringify({ type: 'remove_slot', playerNum: p2SlotNum }),
    );
    await removeHumanErr;

    // Toggle FFA ON -> 2 humans + 1 bot = 3 unique allyTeamIds (0, 1, 2) and clears startBoxesSetEncoded
    const ffaOnPromise = hostWs.waitNextMessage(
      (m) =>
        m.type === 'room_state' && m.state.customLobby?.isFfa === true,
    );
    hostWs.ws.send(
      JSON.stringify({ type: 'update_custom_config', isFfa: true }),
    );
    const ffaOnMsg = await ffaOnPromise;
    if (ffaOnMsg.type !== 'room_state') throw new Error('expected room_state');
    expect(ffaOnMsg.state.customLobby?.allyTeams).toHaveLength(3);
    expect(ffaOnMsg.state.customLobby?.startBoxesSetEncoded).toBeUndefined();
    expect(
      ffaOnMsg.state.slots
        .filter((s) => s.mode !== 'spectator')
        .map((s) => s.allyTeamId),
    ).toEqual([0, 1, 2]);

    // Player 3 joins while FFA is ON -> immediately gets unique allyTeamId and expands allyTeams to 4
    const p3JoinRes = await fetch(`${baseUrl}/api/rooms/${created.roomId}/join`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ passcode: 'ffa-pass', displayName: 'PlayerThree' }),
    });
    const p3 = (await p3JoinRes.json()) as {
      memberId: string;
      joinToken: string;
      state: RoomState;
    };
    const p3Slot = p3.state.slots.find(
      (s) => s.claimedByMemberId === p3.memberId,
    )!;
    expect(p3Slot.allyTeamId).toBe(2);
    expect(
      p3.state.slots
        .filter((s) => s.mode !== 'spectator')
        .map((s) => s.allyTeamId),
    ).toEqual([0, 1, 2, 3]);
    expect(p3.state.customLobby?.allyTeams).toHaveLength(4);

    // Player 2 becomes spectator -> active FFA allyTeamIds stay contiguous [0, 1, 2]
    const p2SpecPromise = p2Ws.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.slots.find((s) => s.claimedByMemberId === p2.memberId)?.mode ===
          'spectator',
    );
    p2Ws.ws.send(JSON.stringify({ type: 'claim_spectator' }));
    const p2SpecMsg = await p2SpecPromise;
    if (p2SpecMsg.type !== 'room_state') throw new Error('expected room_state');
    expect(
      p2SpecMsg.state.slots
        .filter((s) => s.mode !== 'spectator')
        .map((s) => s.allyTeamId),
    ).toEqual([0, 1, 2]);
    expect(p2SpecMsg.state.customLobby?.allyTeams).toHaveLength(3);

    // Spectator Player 2 joins FFA via move_to_team -> becomes active human with unique allyTeamId
    const p2RejoinFfa = p2Ws.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.slots.find((s) => s.claimedByMemberId === p2.memberId)?.mode ===
          'human',
    );
    p2Ws.ws.send(JSON.stringify({ type: 'move_to_team', allyTeamId: 0 }));
    const p2RejoinMsg = await p2RejoinFfa;
    if (p2RejoinMsg.type !== 'room_state') throw new Error('expected room_state');
    expect(
      p2RejoinMsg.state.slots
        .filter((s) => s.mode !== 'spectator')
        .map((s) => s.allyTeamId),
    ).toEqual([0, 1, 2, 3]);

    // Player 2 goes back to spectator and is kicked cleanly
    const p2SpecAgain = p2Ws.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.slots.find((s) => s.claimedByMemberId === p2.memberId)?.mode ===
          'spectator',
    );
    p2Ws.ws.send(JSON.stringify({ type: 'claim_spectator' }));
    await p2SpecAgain;

    // Kicking spectator Player 2 works cleanly
    const p2Closed = p2Ws.waitClose();
    const p2Kicked = hostWs.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        !m.state.members.some((mem) => mem.memberId === p2.memberId),
    );
    hostWs.ws.send(
      JSON.stringify({ type: 'kick_member', memberId: p2.memberId }),
    );
    expect((await p2Closed).code).toBe(4003);
    await p2Kicked;

    // Toggle FFA OFF -> restores 2 teams (Team 1 & Team 2) with balanced slots
    const ffaOffPromise = hostWs.waitNextMessage(
      (m) =>
        m.type === 'room_state' && m.state.customLobby?.isFfa === false,
    );
    hostWs.ws.send(
      JSON.stringify({ type: 'update_custom_config', isFfa: false }),
    );
    const ffaOffMsg = await ffaOffPromise;
    if (ffaOffMsg.type !== 'room_state') throw new Error('expected room_state');
    expect(ffaOffMsg.state.customLobby?.allyTeams).toHaveLength(2);
    expect(
      ffaOffMsg.state.slots.every(
        (s) => s.allyTeamId === 0 || s.allyTeamId === 1,
      ),
    ).toBe(true);
  });

  it('persists and clamps startPoly via WS update_custom_config, forwards to launch, and clears when omitted', async () => {
    const startedContexts: MatchControllerContext[] = [];
    const { baseUrl, wsBaseUrl } = await startCustomTestApp({
      matchController: {
        async startMatch(ctx) {
          startedContexts.push(ctx);
        },
        async stopMatch() {},
      },
    });

    const createRes = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': HOST_SECRET,
      },
      body: JSON.stringify({
        mode: 'custom',
        passcode: 'poly-pass',
        hostName: 'PolyHost',
        mapName: 'Supreme Isthmus v2.1',
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      roomId: string;
      hostToken: string;
    };

    const helper = await connectWs(
      `${wsBaseUrl}/ws?room=${encodeURIComponent(created.roomId)}&token=${encodeURIComponent(created.hostToken)}`,
    );
    await helper.waitForMessage((m) => m.type === 'room_state');

    const polySetPromise = helper.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        (m.state.customLobby?.allyTeams[0].startPoly?.length ?? 0) === 3,
    );
    helper.ws.send(
      JSON.stringify({
        type: 'update_custom_config',
        allyTeams: [
          {
            allyTeamId: 0,
            startBox: { left: 0, top: 0, right: 0.4, bottom: 0.6 },
            startPoly: [
              { x: -0.2, y: 0.12345 },
              { x: 0.4, y: 0.1 },
              { x: 0.35, y: 1.4 },
            ],
          },
          {
            allyTeamId: 1,
            startBox: { left: 0.6, top: 0, right: 1, bottom: 1 },
          },
        ],
      }),
    );
    const polySetMsg = await polySetPromise;
    if (polySetMsg.type !== 'room_state') throw new Error('expected room_state');
    expect(polySetMsg.state.customLobby?.allyTeams[0].startPoly).toEqual([
      { x: 0, y: 0.1235 },
      { x: 0.4, y: 0.1 },
      { x: 0.35, y: 1 },
    ]);
    expect(
      polySetMsg.state.customLobby?.allyTeams[1].startPoly,
    ).toBeUndefined();

    // Clearing startPoly by omitting it on subsequent update_custom_config
    const polyClearedPromise = helper.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.customLobby?.allyTeams[0].startPoly === undefined,
    );
    helper.ws.send(
      JSON.stringify({
        type: 'update_custom_config',
        allyTeams: [
          {
            allyTeamId: 0,
            startBox: { left: 0, top: 0, right: 0.25, bottom: 1 },
          },
          {
            allyTeamId: 1,
            startBox: { left: 0.75, top: 0, right: 1, bottom: 1 },
          },
        ],
      }),
    );
    await polyClearedPromise;

    // Re-apply polygon and verify start_match forwards startPoly in customScriptInput
    const polyReapplyPromise = helper.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        (m.state.customLobby?.allyTeams[0].startPoly?.length ?? 0) === 3,
    );
    helper.ws.send(
      JSON.stringify({
        type: 'update_custom_config',
        allyTeams: [
          {
            allyTeamId: 0,
            startBox: { left: 0.05, top: 0.05, right: 0.35, bottom: 0.45 },
            startPoly: [
              { x: 0.05, y: 0.05 },
              { x: 0.35, y: 0.1 },
              { x: 0.25, y: 0.45 },
            ],
          },
          {
            allyTeamId: 1,
            startBox: { left: 0.65, top: 0.5, right: 0.95, bottom: 0.95 },
          },
        ],
      }),
    );
    await polyReapplyPromise;

    const statusPromise = helper.waitNextMessage(
      (m) => m.type === 'match_status' && m.status === 'WAITING_FOR_CLIENTS',
    );
    helper.ws.send(JSON.stringify({ type: 'start_match' }));
    await statusPromise;
    expect(startedContexts).toHaveLength(1);
    expect(
      startedContexts[0].customScriptInput?.allyTeams[0].startPoly,
    ).toEqual([
      { x: 0.05, y: 0.05 },
      { x: 0.35, y: 0.1 },
      { x: 0.25, y: 0.45 },
    ]);
    expect(
      startedContexts[0].customScriptInput?.allyTeams[1].startPoly,
    ).toBeUndefined();

    helper.ws.close();
  });

  it('supports granular enabledCustomUnits via WS update_custom_config, serves composed .sdz, and persists in POST /api/presets', async () => {
    const startedContexts: MatchControllerContext[] = [];
    const { baseUrl, wsBaseUrl } = await startCustomTestApp({
      matchController: {
        async startMatch(ctx) {
          startedContexts.push(ctx);
        },
        async stopMatch() {},
      },
    });

    const createRes = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': HOST_SECRET,
      },
      body: JSON.stringify({
        mode: 'custom',
        passcode: 'units-pass',
        hostName: 'UnitsHost',
        mapName: 'Supreme Isthmus v2.1',
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      roomId: string;
      hostToken: string;
    };

    const helper = await connectWs(
      `${wsBaseUrl}/ws?room=${encodeURIComponent(created.roomId)}&token=${encodeURIComponent(created.hostToken)}`,
    );
    await helper.waitForMessage((m) => m.type === 'room_state');

    const updatedPromise = helper.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        (m.state.customLobby?.enabledCustomUnits?.length ?? 0) === 2,
    );
    helper.ws.send(
      JSON.stringify({
        type: 'update_custom_config',
        enabledCustomUnits: [
          ' zzz_test_arc_spire ',
          'zzz_test_prism_tank',
          'zzz_test_arc_spire',
        ],
      }),
    );
    const updatedMsg = await updatedPromise;
    if (updatedMsg.type !== 'room_state') throw new Error('expected room_state');
    expect(updatedMsg.state.customLobby?.enabledCustomUnits).toEqual([
      'zzz_test_arc_spire',
      'zzz_test_prism_tank',
    ]);
    expect(updatedMsg.state.customLobby?.mutators).toHaveLength(1);
    const mutSpec = updatedMsg.state.customLobby!.mutators![0];
    expect(mutSpec.id.startsWith('custom-units-')).toBe(true);
    expect(mutSpec.downloadUrl).toBe(
      `/api/rooms/${created.roomId}/mutators/${mutSpec.id}.sdz`,
    );

    const dlRes = await fetch(
      `${baseUrl}${mutSpec.downloadUrl}?token=${encodeURIComponent(created.hostToken)}`,
    );
    expect(dlRes.status).toBe(200);
    const sdzBuf = Buffer.from(await dlRes.arrayBuffer());
    expect(sdzBuf.subarray(0, 2).toString('ascii')).toBe('PK');
    const crypto = await import('node:crypto');
    const gotSha = crypto.createHash('sha256').update(sdzBuf).digest('hex');
    expect(gotSha).toBe(mutSpec.sha256);

    const saveRes = await fetch(`${baseUrl}/api/presets`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': HOST_SECRET,
      },
      body: JSON.stringify({
        name: 'Granular Units Preset',
        modOptions: { startmetal: '1500' },
        enabledCustomUnits: ['zzz_test_arc_spire', 'zzz_test_prism_tank'],
      }),
    });
    expect(saveRes.status).toBe(201);
    const savedBody = (await saveRes.json()) as { preset: LobbyPreset };
    expect(savedBody.preset.enabledCustomUnits).toEqual([
      'zzz_test_arc_spire',
      'zzz_test_prism_tank',
    ]);

    const statusPromise = helper.waitNextMessage(
      (m) => m.type === 'match_status' && m.status === 'WAITING_FOR_CLIENTS',
    );
    helper.ws.send(JSON.stringify({ type: 'start_match' }));
    await statusPromise;
    expect(startedContexts).toHaveLength(1);
    expect(startedContexts[0].customMutatorArchives).toHaveLength(1);
    expect(startedContexts[0].customMutatorArchives![0].fileName).toBe(
      mutSpec.fileName,
    );
    expect(startedContexts[0].customMutatorArchives![0].gameType).toBe(
      mutSpec.gameType,
    );

    const stoppedPromise = helper.waitNextMessage(
      (m) => m.type === 'match_status' && m.status === 'STOPPED',
    );
    helper.ws.send(JSON.stringify({ type: 'stop_match' }));
    await stoppedPromise;
    helper.ws.close();
  });

  it('evaluates isLauncherVersionOutdated against MIN_RECOMMENDED_LAUNCHER_VERSION', () => {
    expect(MIN_RECOMMENDED_LAUNCHER_VERSION).toBe('0.3.0');
    expect(isLauncherVersionOutdated(null)).toBe(true);
    expect(isLauncherVersionOutdated('')).toBe(true);
    expect(isLauncherVersionOutdated('not-a-version')).toBe(true);
    expect(isLauncherVersionOutdated('0.1.0')).toBe(true);
    expect(isLauncherVersionOutdated('0.2.0')).toBe(true);
    expect(isLauncherVersionOutdated('0.2.9')).toBe(true);
    expect(isLauncherVersionOutdated('0.3.0')).toBe(false);
    expect(isLauncherVersionOutdated('v0.3.0')).toBe(false);
    expect(isLauncherVersionOutdated('0.3.1')).toBe(false);
    expect(isLauncherVersionOutdated('1.0.0')).toBe(false);
  });

  it('emits launcher_handshake WS events on native launcher /launch requests and ignores web-preview', async () => {
    const { baseUrl, wsBaseUrl, roomManager } = await startCustomTestApp();

    const createRes = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': HOST_SECRET,
      },
      body: JSON.stringify({
        mode: 'custom',
        passcode: 'handshake-pass',
        hostName: 'HandshakeHost',
        mapName: 'Supreme Isthmus v2.1',
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      roomId: string;
      hostToken: string;
    };

    // Join a second member to verify launcher_handshake is scoped to the launching memberId
    const joinRes = await fetch(`${baseUrl}/api/rooms/${created.roomId}/join`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        passcode: 'handshake-pass',
        displayName: 'OtherPlayer',
      }),
    });
    expect(joinRes.status).toBe(200);
    const joined = (await joinRes.json()) as { joinToken: string };

    const hostWs = await connectWs(
      `${wsBaseUrl}/ws?room=${encodeURIComponent(created.roomId)}&token=${encodeURIComponent(created.hostToken)}`,
    );
    const otherWs = await connectWs(
      `${wsBaseUrl}/ws?room=${encodeURIComponent(created.roomId)}&token=${encodeURIComponent(joined.joinToken)}`,
    );
    await hostWs.waitForMessage((m) => m.type === 'room_state');
    await otherWs.waitForMessage((m) => m.type === 'room_state');

    roomManager.beginMatchAttempt(created.roomId, 8452, 'test-handshake');
    roomManager.updateMatchStatus(created.roomId, 'WAITING_FOR_CLIENTS');
    const launchUrl = `${baseUrl}/api/rooms/${created.roomId}/launch?token=${encodeURIComponent(created.hostToken)}`;

    // 1. Web UI Verify Launch preview must NOT emit launcher_handshake
    const previewRes = await fetch(launchUrl, {
      headers: {
        'x-within-reason-client': 'web-preview',
        'user-agent': 'Go-http-client/1.1',
      },
    });
    expect(previewRes.status).toBe(200);
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(
      hostWs.messages.filter((m) => m.type === 'launcher_handshake'),
    ).toHaveLength(0);

    // 2. Native 0.3.0 launcher with X-Within-Reason-Launcher-Version emits outdated: false
    const modernHandshakePromise = hostWs.waitNextMessage(
      (m) => m.type === 'launcher_handshake',
    );
    const modernRes = await fetch(launchUrl, {
      headers: {
        'x-within-reason-launcher-version': '0.3.0',
        'user-agent': 'within-reason-launcher/0.3.0',
      },
    });
    expect(modernRes.status).toBe(200);
    const modernMsg = await modernHandshakePromise;
    expect(modernMsg).toEqual({
      type: 'launcher_handshake',
      launcherVersion: '0.3.0',
      minRecommendedVersion: '0.3.0',
      outdated: false,
    });

    // 2b. Legacy bar-resume-launcher 0.2.0 still emits launcher_handshake with outdated: true
    const legacyBarHandshakePromise = hostWs.waitNextMessage(
      (m) => m.type === 'launcher_handshake',
    );
    const legacyBarRes = await fetch(launchUrl, {
      headers: {
        'x-bar-resume-launcher-version': '0.2.0',
        'user-agent': 'bar-resume-launcher/0.2.0',
      },
    });
    expect(legacyBarRes.status).toBe(200);
    const legacyBarMsg = await legacyBarHandshakePromise;
    expect(legacyBarMsg).toEqual({
      type: 'launcher_handshake',
      launcherVersion: '0.2.0',
      minRecommendedVersion: '0.3.0',
      outdated: true,
    });

    // 3. Legacy 0.1.0 Go launcher (Go-http-client/1.1, no version header) emits launcherVersion: null, outdated: true
    const legacyHandshakePromise = hostWs.waitNextMessage(
      (m) => m.type === 'launcher_handshake',
    );
    const legacyRes = await fetch(launchUrl, {
      headers: {
        'user-agent': 'Go-http-client/1.1',
      },
    });
    expect(legacyRes.status).toBe(200);
    const legacyMsg = await legacyHandshakePromise;
    expect(legacyMsg).toEqual({
      type: 'launcher_handshake',
      launcherVersion: null,
      minRecommendedVersion: '0.3.0',
      outdated: true,
    });

    // Confirm no launcher_handshake leaked to the other member
    expect(
      otherWs.messages.filter((m) => m.type === 'launcher_handshake'),
    ).toHaveLength(0);

    hostWs.ws.close();
    otherWs.ws.close();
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

  it('creates MOBA room via POST /api/rooms/custom with locked map/teams/options, mounts moba-rift mode pack, enforces 5v5/lane rules, and injects NullAI lane teams', async () => {
    const tmpMutRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'bar-moba-mut-'));
    cleanups.push(() => {
      fs.rmSync(tmpMutRoot, { recursive: true, force: true });
    });
    const modeDir = path.join(tmpMutRoot, MOBA_MODE_PACK_ID);
    const modeGadgetDir = path.join(modeDir, 'luarules', 'gadgets');
    fs.mkdirSync(modeGadgetDir, { recursive: true });
    fs.writeFileSync(
      path.join(modeDir, 'pack.json'),
      JSON.stringify({
        id: MOBA_MODE_PACK_ID,
        name: 'Summoners Rift MOBA',
        shortName: 'MOBA',
        version: '0.1.0',
        mutator: 'MobaRift',
        description: 'MOBA mode pack for testing',
        kind: 'mode',
        units: [],
      }),
      'utf8',
    );
    fs.writeFileSync(
      path.join(modeGadgetDir, 'moba_test.lua'),
      '-- moba gadget stub\n',
      'utf8',
    );

    const extraDir = path.join(tmpMutRoot, 'extra-pack');
    fs.mkdirSync(path.join(extraDir, 'units'), { recursive: true });
    fs.writeFileSync(
      path.join(extraDir, 'pack.json'),
      JSON.stringify({
        id: 'extra-pack',
        name: 'Extra Units',
        shortName: 'EXT',
        version: '0.1.0',
        mutator: 'Extra',
        description: 'Extra unit pack',
        kind: 'units',
        units: [
          {
            id: 'zzz_moba_extra_unit',
            name: 'MOBA Extra Unit',
            kind: 'unit',
            description: 'Test extra unit',
            modes: ['standard', 'moba'],
            files: ['units/zzz_moba_extra_unit.lua'],
          },
        ],
      }),
      'utf8',
    );
    fs.writeFileSync(
      path.join(extraDir, 'units', 'zzz_moba_extra_unit.lua'),
      'return { zzz_moba_extra_unit = { name = "MOBA Extra Unit" } }\n',
      'utf8',
    );

    const mutatorService = new MutatorService({
      mutatorsDirs: [tmpMutRoot],
      cacheDir: path.join(tmpMutRoot, 'cache'),
    });

    const startedContexts: MatchControllerContext[] = [];
    const { baseUrl, wsBaseUrl, roomManager } = await startCustomTestApp({
      mutatorService,
      matchController: {
        async startMatch(ctx) {
          startedContexts.push(ctx);
          ctx.emitStatus('WAITING_FOR_CLIENTS', 'Ready');
        },
        async stopMatch() {},
      },
    });

    // Reject invalid gameMode
    const badModeRes = await fetch(`${baseUrl}/api/rooms/custom`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': HOST_SECRET,
      },
      body: JSON.stringify({
        passcode: 'moba-pass',
        gameMode: 'invalid-mode',
      }),
    });
    expect(badModeRes.status).toBe(400);

    // Reject POST /api/rooms with MOBA bots exceeding 5 per side (host + 5 blue bots = 6)
    const tooManyBotsRes = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': HOST_SECRET,
      },
      body: JSON.stringify({
        mode: 'custom',
        gameMode: 'moba',
        passcode: 'moba-pass',
        bots: [
          { allyTeamId: 0, aiShortName: 'BARb', lane: 'top' },
          { allyTeamId: 0, aiShortName: 'BARb', lane: 'jungle' },
          { allyTeamId: 0, aiShortName: 'BARb', lane: 'mid' },
          { allyTeamId: 0, aiShortName: 'BARb', lane: 'bot' },
          { allyTeamId: 0, aiShortName: 'BARb', lane: 'support' },
        ],
      }),
    });
    expect(tooManyBotsRes.status).toBe(400);
    expect(((await tooManyBotsRes.json()) as { error: string }).error).toBe(
      'TEAM_FULL',
    );

    // Create MOBA room via POST /api/rooms with initial bots (4 blue + 5 red -> 5v5 with host)
    const seededRes = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': HOST_SECRET,
      },
      body: JSON.stringify({
        mode: 'custom',
        gameMode: 'moba',
        passcode: 'moba-pass',
        hostName: 'SeedHost',
        bots: [
          { allyTeamId: 0, aiShortName: 'BARb', lane: 'top' },
          { allyTeamId: 0, aiShortName: 'BARb', lane: 'jungle' },
          { allyTeamId: 0, aiShortName: 'BARb', lane: 'bot' },
          { allyTeamId: 0, aiShortName: 'BARb', lane: 'support' },
          { allyTeamId: 1, aiShortName: 'BARb', lane: 'top' },
          { allyTeamId: 1, aiShortName: 'BARb', lane: 'jungle' },
          { allyTeamId: 1, aiShortName: 'BARb', lane: 'mid' },
          { allyTeamId: 1, aiShortName: 'BARb', lane: 'bot' },
          { allyTeamId: 1, aiShortName: 'BARb', lane: 'support' },
        ],
      }),
    });
    expect(seededRes.status).toBe(201);
    const seeded = (await seededRes.json()) as { state: RoomState };
    expect(seeded.state.customLobby?.gameMode).toBe('moba');
    expect(seeded.state.slots).toHaveLength(10);
    expect(seeded.state.slots.filter((s) => s.allyTeamId === 0)).toHaveLength(5);
    expect(seeded.state.slots.filter((s) => s.allyTeamId === 1)).toHaveLength(5);
    expect(
      seeded.state.slots
        .filter((s) => s.mode === 'ai' && s.allyTeamId === 0)
        .map((s) => s.lane),
    ).toEqual(['top', 'jungle', 'bot', 'support']);

    // Create MOBA room via POST /api/rooms/custom
    const createRes = await fetch(`${baseUrl}/api/rooms/custom`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': HOST_SECRET,
      },
      body: JSON.stringify({
        passcode: 'moba-pass',
        hostName: 'MidHost',
        gameMode: 'moba',
        mapName: 'Wrong Map Ignored',
        isFfa: true,
        modOptions: { startmetal: '1200', deathmode: 'com' },
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      roomId: string;
      hostToken: string;
      memberId: string;
      state: RoomState;
    };
    const lobby = created.state.customLobby!;
    expect(lobby.gameMode).toBe('moba');
    expect(lobby.title).toBe("Summoner's Rift MOBA");
    expect(lobby.mapName).toBe(MOBA_MAP_NAME);
    expect(lobby.mapFileName).toBe(MOBA_MAP_FILE_NAME);
    expect(lobby.isFfa).toBe(false);
    expect(lobby.startPosType).toBe(0);
    expect(lobby.allyTeams).toEqual([
      {
        allyTeamId: 0,
        name: 'Blue Side',
        startBox: { left: 0, top: 0.75, right: 0.25, bottom: 1 },
      },
      {
        allyTeamId: 1,
        name: 'Red Side',
        startBox: { left: 0.75, top: 0, right: 1, bottom: 0.25 },
      },
    ]);
    expect(lobby.modOptions).toEqual({
      ...MOBA_DEFAULT_MOD_OPTIONS,
      startmetal: '1200',
      deathmode: 'neverend',
      moba_mode: '1',
    });
    expect(created.state.slots[0].rgbColor).toEqual([0.18, 0.56, 0.98]);
    expect(lobby.mutators).toHaveLength(1);
    expect(lobby.mutators![0].id).toBe(MOBA_MODE_PACK_ID);

    // Download mode .sdz and verify SHA-256
    const dlRes = await fetch(
      `${baseUrl}${lobby.mutators![0].downloadUrl}?token=${encodeURIComponent(created.hostToken)}`,
    );
    expect(dlRes.status).toBe(200);
    const sdzBuf = Buffer.from(await dlRes.arrayBuffer());
    const crypto = await import('node:crypto');
    expect(crypto.createHash('sha256').update(sdzBuf).digest('hex')).toBe(
      lobby.mutators![0].sha256,
    );

    // /launch payload includes moba-rift mutator while match is active
    roomManager.beginMatchAttempt(created.roomId, 8452, 'test-moba-launch');
    roomManager.updateMatchStatus(created.roomId, 'WAITING_FOR_CLIENTS');
    const launchRes = await fetch(
      `${baseUrl}/api/rooms/${created.roomId}/launch?token=${encodeURIComponent(created.hostToken)}`,
    );
    expect(launchRes.status).toBe(200);
    const launchBody = (await launchRes.json()) as LaunchPayload;
    expect(launchBody.mutators?.[0]?.id).toBe(MOBA_MODE_PACK_ID);
    expect(launchBody.mapName).toBe(MOBA_MAP_NAME);
    roomManager.updateMatchStatus(created.roomId, 'IDLE');
    roomManager.clearMatchAttempt(created.roomId, 'test-moba-launch');

    const hostWs = await connectWs(
      `${wsBaseUrl}/ws?room=${encodeURIComponent(created.roomId)}&token=${encodeURIComponent(created.hostToken)}`,
    );
    cleanups.push(() => hostWs.ws.close());
    await hostWs.waitForMessage((m) => m.type === 'room_state');

    // Locked checks: mapName, isFfa, allyTeams length !== 2, set_ally_team_count
    const errMap = hostWs.waitNextMessage(
      (m) => m.type === 'error' && m.code === 'MOBA_LOCKED',
    );
    hostWs.ws.send(
      JSON.stringify({
        type: 'update_custom_config',
        mapName: 'Supreme Isthmus v2.1',
      }),
    );
    await errMap;

    const errFfa = hostWs.waitNextMessage(
      (m) => m.type === 'error' && m.code === 'MOBA_LOCKED',
    );
    hostWs.ws.send(
      JSON.stringify({ type: 'update_custom_config', isFfa: true }),
    );
    await errFfa;

    const errTeams = hostWs.waitNextMessage(
      (m) => m.type === 'error' && m.code === 'MOBA_LOCKED',
    );
    hostWs.ws.send(
      JSON.stringify({
        type: 'update_custom_config',
        allyTeams: [
          { allyTeamId: 0, startBox: { left: 0, top: 0, right: 0.3, bottom: 1 } },
          { allyTeamId: 1, startBox: { left: 0.35, top: 0, right: 0.65, bottom: 1 } },
          { allyTeamId: 2, startBox: { left: 0.7, top: 0, right: 1, bottom: 1 } },
        ],
      }),
    );
    await errTeams;

    const errTeamCount = hostWs.waitNextMessage(
      (m) => m.type === 'error' && m.code === 'MOBA_LOCKED',
    );
    hostWs.ws.send(
      JSON.stringify({ type: 'set_ally_team_count', count: 3 }),
    );
    await errTeamCount;

    // set_mod_options with replaceAll keeps deathmode=neverend and moba_mode=1
    const modOptsRes = hostWs.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.customLobby?.modOptions.moba_wave_interval === '45',
    );
    hostWs.ws.send(
      JSON.stringify({
        type: 'set_mod_options',
        replaceAll: true,
        updates: {
          moba_wave_interval: '45',
          deathmode: null,
          moba_mode: '0',
        },
      }),
    );
    const modOptsMsg = await modOptsRes;
    if (modOptsMsg.type !== 'room_state') throw new Error('expected room_state');
    expect(modOptsMsg.state.customLobby?.modOptions).toEqual({
      moba_wave_interval: '45',
      deathmode: 'neverend',
      moba_mode: '1',
    });

    // Enable extra custom unit -> composes moba-rift-plus-<hash>, then clear -> stays moba-rift
    const plusUpdated = hostWs.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        Boolean(
          m.state.customLobby?.mutators?.[0]?.id.startsWith(
            `${MOBA_MODE_PACK_ID}-plus-`,
          ),
        ),
    );
    hostWs.ws.send(
      JSON.stringify({
        type: 'update_custom_config',
        title: 'Custom Rift Night',
        enabledCustomUnits: ['zzz_moba_extra_unit'],
        mapOptions: { wind: '10' },
        presetName: 'RiftNight',
      }),
    );
    const plusMsg = await plusUpdated;
    if (plusMsg.type !== 'room_state') throw new Error('expected room_state');
    expect(plusMsg.state.customLobby?.title).toBe('Custom Rift Night');
    expect(plusMsg.state.customLobby?.presetName).toBe('RiftNight');
    expect(plusMsg.state.customLobby?.mapOptions).toEqual({ wind: '10' });
    const plusSpec = plusMsg.state.customLobby!.mutators![0];
    const plusDl = await fetch(
      `${baseUrl}${plusSpec.downloadUrl}?token=${encodeURIComponent(created.hostToken)}`,
    );
    expect(plusDl.status).toBe(200);
    const plusBuf = Buffer.from(await plusDl.arrayBuffer());
    expect(crypto.createHash('sha256').update(plusBuf).digest('hex')).toBe(
      plusSpec.sha256,
    );

    // Clearing enabledCustomUnits keeps moba-rift mounted!
    const clearUnits = hostWs.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.customLobby?.mutators?.[0]?.id === MOBA_MODE_PACK_ID,
    );
    hostWs.ws.send(
      JSON.stringify({
        type: 'update_custom_config',
        enabledCustomUnits: [],
      }),
    );
    await clearUnits;

    // Set and clear lane role on host slot, reject invalid lane
    const laneSet = hostWs.waitNextMessage(
      (m) => m.type === 'room_state' && m.state.slots[0].lane === 'mid',
    );
    hostWs.ws.send(
      JSON.stringify({ type: 'update_slot_settings', lane: 'mid' }),
    );
    await laneSet;

    const laneCleared = hostWs.waitNextMessage(
      (m) => m.type === 'room_state' && m.state.slots[0].lane === undefined,
    );
    hostWs.ws.send(
      JSON.stringify({ type: 'update_slot_settings', lane: null }),
    );
    await laneCleared;

    const badLane = hostWs.waitNextMessage(
      (m) => m.type === 'error' && m.code === 'INVALID_MESSAGE',
    );
    hostWs.ws.send(
      JSON.stringify({ type: 'update_slot_settings', lane: 'roam' }),
    );
    await badLane;

    // Fill Blue side to 5 (host + 4 BARb bots with lanes), 5th bot rejected with TEAM_FULL
    for (const lane of ['top', 'jungle', 'bot', 'support'] as const) {
      const waitBot = hostWs.waitNextMessage(
        (m) =>
          m.type === 'room_state' &&
          m.state.slots.some((s) => s.mode === 'ai' && s.lane === lane),
      );
      hostWs.ws.send(
        JSON.stringify({
          type: 'add_ai_slot',
          allyTeamId: 0,
          aiShortName: 'BARb',
          lane,
        }),
      );
      await waitBot;
    }

    const blueFullErr = hostWs.waitNextMessage(
      (m) => m.type === 'error' && m.code === 'TEAM_FULL',
    );
    hostWs.ws.send(
      JSON.stringify({
        type: 'add_ai_slot',
        allyTeamId: 0,
        aiShortName: 'BARb',
      }),
    );
    await blueFullErr;

    // Fill Red side to 5 BARb bots
    for (let i = 0; i < 5; i += 1) {
      const expectedCount = i + 1;
      const waitRed = hostWs.waitNextMessage(
        (m) =>
          m.type === 'room_state' &&
          m.state.slots.filter((s) => s.allyTeamId === 1).length ===
            expectedCount,
      );
      hostWs.ws.send(
        JSON.stringify({
          type: 'add_ai_slot',
          allyTeamId: 1,
          aiShortName: 'BARb',
        }),
      );
      await waitRed;
    }

    // 11th player attempting to join when both sides are 5/5 is automatically seated as a Spectator!
    const fullJoinRes = await fetch(
      `${baseUrl}/api/rooms/${created.roomId}/join`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ passcode: 'moba-pass', displayName: 'Extra' }),
      },
    );
    expect(fullJoinRes.status).toBe(200);
    const fullJoinBody = (await fullJoinRes.json()) as {
      memberId: string;
      joinToken: string;
      joinedAsSpectator: boolean;
      state: RoomState;
    };
    expect(fullJoinBody.joinedAsSpectator).toBe(true);
    const extraSlot = fullJoinBody.state.slots.find(
      (s) => s.claimedByMemberId === fullJoinBody.memberId,
    )!;
    expect(extraSlot.mode).toBe('spectator');
    expect(extraSlot.allyTeamId).toBeNull();
    // Moving that spectator onto a full team is still rejected with TEAM_FULL
    const extraWs = await connectWs(
      `${wsBaseUrl}/ws?room=${created.roomId}&token=${fullJoinBody.joinToken}`,
    );
    cleanups.push(() => extraWs.ws.close());
    const moveFullErr = extraWs.waitNextMessage(
      (m) => m.type === 'error' && m.code === 'TEAM_FULL',
    );
    extraWs.ws.send(JSON.stringify({ type: 'move_to_team', allyTeamId: 0 }));
    await moveFullErr;
    // Mark Extra ready (or kick/leave) — let's mark Extra ready so start_match includes them as Spectator=1
    const extraReady = hostWs.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.members.some((mb) => mb.memberId === fullJoinBody.memberId && mb.ready),
    );
    extraWs.ws.send(JSON.stringify({ type: 'set_ready', ready: true }));
    await extraReady;

    // start_match mounts moba-rift archive and injects hidden Blue_Lane & Red_Lane NullAI teams
    const waitingPromise = hostWs.waitNextMessage(
      (m) => m.type === 'match_status' && m.status === 'WAITING_FOR_CLIENTS',
    );
    hostWs.ws.send(JSON.stringify({ type: 'start_match' }));
    await waitingPromise;

    expect(startedContexts).toHaveLength(1);
    const ctx = startedContexts[0];
    expect(ctx.customMutatorArchives).toHaveLength(1);
    expect(ctx.customMutatorArchives![0].gameType).toBe(
      lobby.mutators![0].gameType,
    );
    expect(ctx.roomState.slots).toHaveLength(11); // 10 combat + 1 auto-seated spectator
    expect(
      ctx.roomState.slots.some(
        (s) => s.originalName === 'Blue_Lane' || s.originalName === 'Red_Lane',
      ),
    ).toBe(false);

    // 9 BARb bots fit on 1 worker (maxAIsPerWorker=24); NO extra worker for NullAI!
    expect(ctx.customWorkers).toHaveLength(1);
    const si = ctx.customScriptInput!;
    expect(si.players.some((p) => p.name === 'Extra' && p.spectator === true)).toBe(true);
    expect(si.modOptions.deathmode).toBe('neverend');
    expect(si.modOptions.moba_mode).toBe('1');
    const blueLaneAi = si.ais.find((a) => a.name === 'Blue_Lane')!;
    const redLaneAi = si.ais.find((a) => a.name === 'Red_Lane')!;
    expect(blueLaneAi.shortName).toBe('NullAI');
    expect(redLaneAi.shortName).toBe('NullAI');
    expect(blueLaneAi.hostPlayerNum).toBe(0); // first non-spectator human
    expect(redLaneAi.hostPlayerNum).toBe(0);
    expect(si.modOptions.moba_blue_lane_team).toBe(String(blueLaneAi.teamId));
    expect(si.modOptions.moba_red_lane_team).toBe(String(redLaneAi.teamId));
    const blueLaneTeam = si.teams.find((t) => t.teamId === blueLaneAi.teamId)!;
    const redLaneTeam = si.teams.find((t) => t.teamId === redLaneAi.teamId)!;
    expect(blueLaneTeam.allyTeamId).toBe(0);
    expect(redLaneTeam.allyTeamId).toBe(1);

    const scriptText = generateCustomStartScript({
      ...si,
      hostPort: ctx.hostPort!,
    });
    expect(scriptText).toContain('deathmode=neverend;');
    expect(scriptText).toContain(`moba_blue_lane_team=${blueLaneAi.teamId};`);
    expect(scriptText).toContain(`moba_red_lane_team=${redLaneAi.teamId};`);
    expect(scriptText).toContain('ShortName=NullAI;');
    expect(scriptText).toContain('Spectator=1;');
  });

  it('hosts MOBA NullAI lane teams on human when solo, on AI worker when AI-only, and spawns fallback worker when only LuaAI exists', () => {
    // 1. Solo human MOBA: 0 AI workers, human hosts NullAI
    const rmSolo = new RoomManager();
    const solo = rmSolo.createCustomRoom({
      passcode: 'solo',
      engineVersion: '2026.09.03',
      gameType: 'Beyond All Reason test-1',
      mapName: 'ignored',
      gameMode: 'moba',
    });
    const soloPlan = rmSolo.buildCustomLaunchPlan(solo.roomId);
    expect(soloPlan.customWorkers).toHaveLength(0);
    expect(soloPlan.customScriptInput.teams).toHaveLength(3); // host + 2 lane teams
    expect(soloPlan.customScriptInput.ais).toHaveLength(2);
    expect(soloPlan.customScriptInput.ais[0].hostPlayerNum).toBe(0);
    expect(soloPlan.customScriptInput.ais[1].hostPlayerNum).toBe(0);
    expect(soloPlan.customScriptInput.modOptions.moba_blue_lane_team).toBe('1');
    expect(soloPlan.customScriptInput.modOptions.moba_red_lane_team).toBe('2');

    // 2. AI-only MOBA (2 BARb bots, host spectating): worker hosts NullAI with no extra worker
    const rmAiOnly = new RoomManager();
    const aiOnly = rmAiOnly.createCustomRoom({
      passcode: 'aionly',
      engineVersion: '2026.09.03',
      gameType: 'Beyond All Reason test-1',
      mapName: 'ignored',
      gameMode: 'moba',
    });
    rmAiOnly.claimSpectator(aiOnly.roomId, aiOnly.memberId);
    rmAiOnly.addAiSlot(aiOnly.roomId, aiOnly.memberId, {
      allyTeamId: 0,
      aiShortName: 'BARb',
    });
    rmAiOnly.addAiSlot(aiOnly.roomId, aiOnly.memberId, {
      allyTeamId: 1,
      aiShortName: 'BARb',
    });
    const aiOnlyPlan = rmAiOnly.buildCustomLaunchPlan(aiOnly.roomId);
    expect(aiOnlyPlan.customWorkers).toHaveLength(1);
    const workerPnum = aiOnlyPlan.customWorkers[0].playerNum;
    expect(
      aiOnlyPlan.customScriptInput.ais.find((a) => a.name === 'Blue_Lane')
        ?.hostPlayerNum,
    ).toBe(workerPnum);
    expect(
      aiOnlyPlan.customScriptInput.ais.find((a) => a.name === 'Red_Lane')
        ?.hostPlayerNum,
    ).toBe(workerPnum);

    // 3. LuaAI-only + spectator: creates fallback worker for NullAI lane teams
    const rmFallback = new RoomManager();
    const fb = rmFallback.createCustomRoom({
      passcode: 'fb',
      engineVersion: '2026.09.03',
      gameType: 'Beyond All Reason test-1',
      mapName: 'ignored',
      gameMode: 'moba',
    });
    rmFallback.claimSpectator(fb.roomId, fb.memberId);
    rmFallback.addAiSlot(fb.roomId, fb.memberId, {
      allyTeamId: 1,
      aiShortName: 'RaptorsAI',
    });
    const fbPlan = rmFallback.buildCustomLaunchPlan(fb.roomId);
    expect(fbPlan.customWorkers).toHaveLength(1);
    expect(
      fbPlan.customScriptInput.ais.find((a) => a.name === 'Blue_Lane')
        ?.hostPlayerNum,
    ).toBe(fbPlan.customWorkers[0].playerNum);

    // moveToTeam enforces 5-per-side cap in MOBA mode
    const rmCap = new RoomManager();
    const capRoom = rmCap.createCustomRoom({
      passcode: 'cap',
      engineVersion: '2026.09.03',
      gameType: 'Beyond All Reason test-1',
      mapName: MOBA_MAP_NAME,
      gameMode: 'moba',
    });
    for (let i = 0; i < 4; i += 1) {
      rmCap.addAiSlot(capRoom.roomId, capRoom.memberId, {
        allyTeamId: 0,
        aiShortName: 'BARb',
      });
    }
    const redBotState = rmCap.addAiSlot(capRoom.roomId, capRoom.memberId, {
      allyTeamId: 1,
      aiShortName: 'BARb',
    });
    const redBot = redBotState.slots.find((s) => s.allyTeamId === 1)!;
    expect(() =>
      rmCap.moveToTeam(capRoom.roomId, capRoom.memberId, 0, redBot.playerNum),
    ).toThrow(/5 players per side/);
    // Moving a player to the same side they're already on succeeds (no-op)
    expect(() =>
      rmCap.moveToTeam(capRoom.roomId, capRoom.memberId, 0, 0),
    ).not.toThrow();
  });

  it('waits for both sides of a Standard draft but excludes spectators and AI workers', () => {
    for (const [startPosType, draft, expected] of [
      [2, 'random', '0,2'], [2, 'fair', '0,2'], [2, 'disabled', undefined], [0, 'random', undefined],
    ] as const) {
      const rm = new RoomManager();
      const room = rm.createCustomRoom({
        passcode: 'draft', gameMode: 'standard', startPosType,
        engineVersion: '2026.09.03', gameType: 'BAR', mapName: 'Comet Catcher',
        modOptions: { draft_mode: draft },
      });
      rm.joinRoom(room.roomId, 'draft', 'Watcher', { asSpectator: true });
      rm.joinRoom(room.roomId, 'draft', 'Opponent');
      rm.addAiSlot(room.roomId, room.memberId, {
        allyTeamId: 0, aiShortName: 'BARb', aiVersion: 'stable',
      });
      const plan = rm.buildCustomLaunchPlan(room.roomId);
      expect(plan.customScriptInput.modOptions.zzz_wr_draft_players).toBe(expected);
    }
  });

  it('injects MOBA tweakdefs9 for Commander builddistance (380) and zzz_moba_ward without overriding custom tweakdefs9', () => {
    // 1. Standard MOBA mode appends zzz_moba_ward and raises builddistance to 380
    const rmStd = new RoomManager();
    const stdRoom = rmStd.createCustomRoom({
      passcode: 'std',
      engineVersion: '2026.09.03',
      gameType: 'Beyond All Reason test-1',
      mapName: MOBA_MAP_NAME,
      gameMode: 'moba',
    });
    const stdPlan = rmStd.buildCustomLaunchPlan(stdRoom.roomId);
    const stdEncoded = stdPlan.customScriptInput.modOptions.tweakdefs9;
    expect(stdEncoded).toBeTruthy();
    const stdLua = Buffer.from(stdEncoded, 'base64').toString('utf8');
    expect(stdLua).toContain('builddistance');
    expect(stdLua).toContain('380');
    expect(stdLua).toContain('zzz_moba_ward');
    expect(stdLua).toContain('ud.metalmake = 0');
    expect(stdLua).toContain('ud.metalstorage = 0');
    expect(stdLua).toContain('ud.health = math.floor((2200 + (lvl - 1) * 380 + (lvl - 1) * (lvl - 1) * 5) * hpMult)');
    expect(stdLua).toContain('ud.maxdamage = nil');
    expect(stdLua).toContain('ud.autoheal = 8 + (lvl - 1) * 2');
    expect(stdLua).toContain('local targetDps = 155 + (lvl - 1) * 35');
    expect(stdLua).toContain('local maxAutoRange = 310 + (lvl - 1) * 5');
    expect(stdLua).toContain('ud.customparams.evolution_target = nil');
    expect(stdLua).toContain('ud.customparams.evolution_condition = nil');
    expect(stdLua).toContain('ud.customparams.evolution_timer = nil');
    expect(stdLua).toContain('ud.customparams.evolution_power_threshold = nil');
    expect(stdLua).toContain('ud.customparams.effigy = nil');
    expect(stdLua).toContain('ud.energystorage = math.max(tonumber(ud.energystorage) or 0, 1000)');
    expect(stdLua).toContain('ud.energyupkeep = nil');
    expect(stdLua).toContain('ud.energymake = math.max(tonumber(ud.energymake) or 15, 20)');
    expect(stdLua).toContain('wdef.noexplode = false');
    expect(stdLua).toContain('wdef.areaofeffect = 72');
    expect(stdLua).toContain('wdef.edgeeffectiveness = 0.55');
    expect(stdLua).toContain('wdef.range = 350');
    expect(stdLua).toContain('wdef.reloadtime = 22.0');
    expect(stdLua).toContain('wdef.energypershot = 400');
    expect(stdLua).toContain('wdef.weaponvelocity = 540');
    expect(stdLua).toContain('wdef.craterboost = 0');
    expect(stdLua).toContain('wdef.cratermult = 0');
    expect(stdLua).toContain('wdef.damage[dk] = 650');
    expect(stdLua).toContain('wdef.damage.default = 650');
    expect(stdLua).toContain('wdef.damage.commanders = 650');
    expect(stdLua).toContain('empflashbang');
    expect(stdLua).toContain('botcannon');
    expect(stdLua).toContain('longgun');
    expect(stdLua).toContain('repulsor');
    expect(stdLua).toContain('wdef.paralyzer == true');
    expect(stdLua).toContain('wt == "shield"');
    expect(stdLua).toContain('wdef.range = 10');
    expect(stdLua).toContain('wdef.reloadtime = 999');
    expect(stdLua).toContain('wdef.damage[dk] = 0');
    expect(stdLua).not.toContain('ud.buildoptions = { "zzz_moba_ward" }');

    // 2. Hero-only MOBA mode replaces ud.buildoptions with only zzz_moba_ward
    const rmHero = new RoomManager();
    const heroRoom = rmHero.createCustomRoom({
      passcode: 'hero',
      engineVersion: '2026.09.03',
      gameType: 'Beyond All Reason test-1',
      mapName: MOBA_MAP_NAME,
      gameMode: 'moba',
      modOptions: {
        moba_commander_mode: 'hero_only',
      },
    });
    const heroPlan = rmHero.buildCustomLaunchPlan(heroRoom.roomId);
    const heroEncoded = heroPlan.customScriptInput.modOptions.tweakdefs9;
    expect(heroEncoded).toBeTruthy();
    const heroLua = Buffer.from(heroEncoded, 'base64').toString('utf8');
    expect(heroLua).toContain('builddistance');
    expect(heroLua).toContain('380');
    expect(heroLua).toContain('ud.metalmake = 0');
    expect(heroLua).toContain('ud.metalstorage = 0');
    expect(heroLua).toContain('ud.buildoptions = { "zzz_moba_ward" }');
    expect(heroLua).toContain('ud.customparams.evolution_target = nil');
    expect(heroLua).toContain('ud.customparams.effigy = nil');
    expect(heroLua).toContain('wdef.noexplode = false');
    expect(heroLua).toContain('wdef.areaofeffect = 72');
    expect(heroLua).toContain('wdef.reloadtime = 22.0');
    expect(heroLua).toContain('wdef.energypershot = 400');
    expect(heroLua).toContain('wdef.damage.default = 650');
    expect(heroLua).toContain('empflashbang');
    expect(heroLua).toContain('botcannon');
    expect(heroLua).toContain('longgun');
    expect(heroLua).toContain('ud.energystorage');
    expect(heroLua).toContain('ud.energymake');

    // 3. Explicit user tweakdefs9 is preserved untouched
    const rmOverride = new RoomManager();
    const overrideRoom = rmOverride.createCustomRoom({
      passcode: 'ovr',
      engineVersion: '2026.09.03',
      gameType: 'Beyond All Reason test-1',
      mapName: MOBA_MAP_NAME,
      gameMode: 'moba',
      modOptions: {
        tweakdefs9: 'LS0gY3VzdG9t',
      },
    });
    const overridePlan = rmOverride.buildCustomLaunchPlan(overrideRoom.roomId);
    expect(overridePlan.customScriptInput.modOptions.tweakdefs9).toBe(
      'LS0gY3VzdG9t',
    );
  });

  it('treats NullAI MOBA bots as zero-worker Lua-hosted teams and exports sorted modOptions.moba_team_lanes', () => {
    // 1. 3v3 MOBA with NullAI bots (inferred aiKind='lua' & explicit aiKind='lua'): 0 workers, instant start!
    const rm = new RoomManager();
    const created = rm.createCustomRoom({
      passcode: 'instant-moba',
      hostName: 'MidHost',
      engineVersion: '2026.09.03',
      gameType: 'Beyond All Reason test-1',
      mapName: MOBA_MAP_NAME,
      gameMode: 'moba',
      initialBots: [
        { allyTeamId: 0, aiShortName: 'NullAI', lane: 'top' }, // aiKind omitted -> inferred 'lua'
        { allyTeamId: 0, aiShortName: 'NullAI', aiKind: 'lua', lane: 'bot' },
        { allyTeamId: 1, aiShortName: 'NullAI', aiKind: 'lua', lane: 'top' },
        { allyTeamId: 1, aiShortName: 'NullAI', aiKind: 'lua', lane: 'mid' },
        { allyTeamId: 1, aiShortName: 'NullAI', aiKind: 'lua', lane: 'bot' },
      ],
    });

    // Verify inferred aiKind='lua' on first bot
    const inferredBot = created.state.slots.find((s) => s.mode === 'ai')!;
    expect(inferredBot.aiShortName).toBe('NullAI');
    expect(inferredBot.aiKind).toBe('lua');

    // Assign host lane to 'mid'
    rm.updateSlotSettings(created.roomId, created.memberId, { lane: 'mid' });

    const plan = rm.buildCustomLaunchPlan(created.roomId);
    expect(plan.customWorkers).toHaveLength(0);
    expect(plan.customHumanPlayerNums).toEqual([0]);

    // 1 human + 5 NullAI champion bots + 2 hidden lane teams = 8 teams
    expect(plan.customScriptInput.teams).toHaveLength(8);
    // 5 NullAI champion bots + 2 hidden lane AIs = 7 AIs, all hosted on human player 0
    expect(plan.customScriptInput.ais).toHaveLength(7);
    for (const ai of plan.customScriptInput.ais) {
      expect(ai.shortName).toBe('NullAI');
      expect(ai.hostPlayerNum).toBe(0);
    }

    // modOptions.moba_team_lanes maps every visible team's teamId:lane in sorted teamId order
    expect(plan.customScriptInput.modOptions.moba_team_lanes).toBe(
      '0:mid,1:top,2:bot,3:top,4:mid,5:bot',
    );
    expect(plan.customScriptInput.modOptions.moba_blue_lane_team).toBe('6');
    expect(plan.customScriptInput.modOptions.moba_red_lane_team).toBe('7');

    const scriptText = generateCustomStartScript({
      ...plan.customScriptInput,
      hostPort: plan.hostPort,
    });
    expect(scriptText).toContain(
      'moba_team_lanes=0:mid,1:top,2:bot,3:top,4:mid,5:bot;',
    );

    // 2. Mixed human + BARb skirmish + NullAI lua bots with some unassigned lanes
    const rmMixed = new RoomManager();
    const mixed = rmMixed.createCustomRoom({
      passcode: 'mixed-moba',
      hostName: 'CarryHost',
      engineVersion: '2026.09.03',
      gameType: 'Beyond All Reason test-1',
      mapName: MOBA_MAP_NAME,
      gameMode: 'moba',
    });
    rmMixed.updateSlotSettings(mixed.roomId, mixed.memberId, { lane: 'bot' });
    // Add NullAI (lua) first, then BARb (skirmish) second:
    // buildCustomLaunchPlan assigns teamIds: human=0, skirmish BARb=1, lua NullAI=2, unassigned NullAI=3
    rmMixed.addAiSlot(mixed.roomId, mixed.memberId, {
      allyTeamId: 0,
      aiShortName: 'NullAI',
      lane: 'support',
    });
    rmMixed.addAiSlot(mixed.roomId, mixed.memberId, {
      allyTeamId: 1,
      aiShortName: 'BARb',
      lane: 'jungle',
    });
    rmMixed.addAiSlot(mixed.roomId, mixed.memberId, {
      allyTeamId: 1,
      aiShortName: 'NullAI', // flex (no lane)
    });

    const mixedPlan = rmMixed.buildCustomLaunchPlan(mixed.roomId);
    // BARb still requires 1 skirmish worker; NullAI bots do not add extra workers
    expect(mixedPlan.customWorkers).toHaveLength(1);
    const barbAi = mixedPlan.customScriptInput.ais.find(
      (a) => a.shortName === 'BARb',
    )!;
    expect(barbAi.teamId).toBe(1);
    expect(barbAi.hostPlayerNum).toBe(mixedPlan.customWorkers[0].playerNum);
    expect(mixedPlan.customScriptInput.modOptions.moba_team_lanes).toBe(
      '0:bot,1:jungle,2:support',
    );

    // 3. When no teams have lanes assigned, moba_team_lanes is omitted
    const rmNoLane = new RoomManager();
    const noLane = rmNoLane.createCustomRoom({
      passcode: 'nolane',
      engineVersion: '2026.09.03',
      gameType: 'Beyond All Reason test-1',
      mapName: MOBA_MAP_NAME,
      gameMode: 'moba',
      initialBots: [{ allyTeamId: 1, aiShortName: 'NullAI' }],
    });
    const noLanePlan = rmNoLane.buildCustomLaunchPlan(noLane.roomId);
    expect(noLanePlan.customWorkers).toHaveLength(0);
    expect(noLanePlan.customScriptInput.modOptions.moba_team_lanes).toBeUndefined();
  });

  it('supports explicit asSpectator join in lobby and mid-game live spectator join via addLiveSpectator', async () => {
    const liveSpectators: Array<{
      roomId: string;
      name: string;
      password: string;
      slotPlayerNum?: number;
    }> = [];

    const { baseUrl, wsBaseUrl } = await startCustomTestApp({
      matchController: {
        async startMatch(ctx) {
          ctx.emitStatus('LIVE', 'Match is live', 100, 0);
        },
        async stopMatch() {},
        addLiveSpectator(roomId, name, password, slotPlayerNum) {
          liveSpectators.push({ roomId, name, password, slotPlayerNum });
        },
      },
    });

    const createRes = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': HOST_SECRET,
      },
      body: JSON.stringify({
        mode: 'custom',
        passcode: 'spec-pass',
        hostName: 'HostPlayer',
        mapName: 'Supreme Isthmus v2.1',
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      roomId: string;
      hostToken: string;
      memberId: string;
      state: RoomState;
    };

    // 1. Explicit asSpectator: true when player slots are still open
    const lobbySpecRes = await fetch(
      `${baseUrl}/api/rooms/${created.roomId}/join`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          passcode: 'spec-pass',
          displayName: 'Lobby Watcher',
          asSpectator: true,
        }),
      },
    );
    expect(lobbySpecRes.status).toBe(200);
    const lobbySpec = (await lobbySpecRes.json()) as {
      memberId: string;
      joinToken: string;
      joinedAsSpectator: boolean;
      state: RoomState;
    };
    expect(lobbySpec.joinedAsSpectator).toBe(true);
    const lobbySpecSlot = lobbySpec.state.slots.find(
      (s) => s.claimedByMemberId === lobbySpec.memberId,
    )!;
    expect(lobbySpecSlot.mode).toBe('spectator');
    expect(lobbySpecSlot.allyTeamId).toBeNull();
    expect(liveSpectators).toHaveLength(0);

    // Mark both host and lobby spectator ready and start match -> LIVE
    const hostWs = await connectWs(
      `${wsBaseUrl}/ws?room=${created.roomId}&token=${created.hostToken}`,
    );
    const specWs = await connectWs(
      `${wsBaseUrl}/ws?room=${created.roomId}&token=${lobbySpec.joinToken}`,
    );
    cleanups.push(() => hostWs.ws.close());
    cleanups.push(() => specWs.ws.close());
    const bothReady = hostWs.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.members.every((mb) => mb.ready),
    );
    hostWs.ws.send(JSON.stringify({ type: 'set_ready', ready: true }));
    specWs.ws.send(JSON.stringify({ type: 'set_ready', ready: true }));
    await bothReady;

    const livePromise = hostWs.waitNextMessage(
      (m) => m.type === 'match_status' && m.status === 'LIVE',
    );
    hostWs.ws.send(JSON.stringify({ type: 'start_match' }));
    await livePromise;

    // 2. Late joiner arrives while match is LIVE -> automatically seated as mid-game spectator + authorized via addLiveSpectator
    const lateSpecRes = await fetch(
      `${baseUrl}/api/rooms/${created.roomId}/join`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          passcode: 'spec-pass',
          displayName: 'Late Caster',
        }),
      },
    );
    expect(lateSpecRes.status).toBe(200);
    const lateSpec = (await lateSpecRes.json()) as {
      memberId: string;
      joinToken: string;
      joinedAsSpectator: boolean;
      state: RoomState;
    };
    expect(lateSpec.joinedAsSpectator).toBe(true);
    const lateSlot = lateSpec.state.slots.find(
      (s) => s.claimedByMemberId === lateSpec.memberId,
    )!;
    expect(lateSlot.mode).toBe('spectator');
    expect(lateSlot.allyTeamId).toBeNull();
    expect(lateSlot.playerNum).toBe(2); // did NOT compact existing 0 and 1!
    expect(lateSpec.state.slots.find((s) => s.claimedByMemberId === created.memberId)?.playerNum).toBe(0);
    expect(lateSpec.state.slots.find((s) => s.claimedByMemberId === lobbySpec.memberId)?.playerNum).toBe(1);

    expect(liveSpectators).toHaveLength(1);
    expect(liveSpectators[0].roomId).toBe(created.roomId);
    expect(liveSpectators[0].name).toBe('Late_Caster');
    expect(liveSpectators[0].slotPlayerNum).toBe(2);

    // Late spectator can immediately fetch a valid launch payload matching the authorized password!
    const launchRes = await fetch(
      `${baseUrl}/api/rooms/${created.roomId}/launch?token=${lateSpec.joinToken}`,
    );
    expect(launchRes.status).toBe(200);
    const launch = (await launchRes.json()) as LaunchPayload;
    expect(launch.myPlayerName).toBe('Late_Caster');
    expect(launch.myPasswd).toBe(liveSpectators[0].password);
  });

  it('supports standalone Tier Start mutator composition, clear, T4 unit gating, and selective T4->T3 auto-downgrade', async () => {
    const startedContexts: MatchControllerContext[] = [];
    const { baseUrl, wsBaseUrl } = await startCustomTestApp({
      matchController: {
        async startMatch(ctx) {
          startedContexts.push(ctx);
          ctx.emitStatus('WAITING_FOR_CLIENTS', 'Waiting for clients', 0, 0);
        },
        async stopMatch() {},
      },
    });

    const createRes = await fetch(`${baseUrl}/api/rooms/custom`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': HOST_SECRET,
      },
      body: JSON.stringify({
        passcode: 'tier-pass',
        hostName: 'TierHost',
        mapName: 'Supreme Isthmus v2.1',
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      roomId: string;
      hostToken: string;
    };

    const helper = await connectWs(
      `${wsBaseUrl}/ws?room=${encodeURIComponent(created.roomId)}&token=${encodeURIComponent(created.hostToken)}`,
    );
    cleanups.push(() => helper.ws.close());
    await helper.waitForMessage((m) => m.type === 'room_state');

    // 1. Standalone Tier Start (zero custom units) builds custom-std-* archive & serves it
    const t2Promise = helper.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.customLobby?.tierStart?.tier === 't2',
    );
    helper.ws.send(
      JSON.stringify({
        type: 'update_custom_config',
        tierStart: { tier: 't2', ecoScale: 1.5 },
      }),
    );
    const t2Msg = await t2Promise;
    if (t2Msg.type !== 'room_state') throw new Error('expected room_state');
    expect(t2Msg.state.customLobby?.tierStart).toEqual({
      tier: 't2',
      ecoScale: 1.5,
    });
    expect(t2Msg.state.customLobby?.mutators).toHaveLength(1);
    const t2Spec = t2Msg.state.customLobby!.mutators![0];
    expect(t2Spec.id).toMatch(/^custom-std-[0-9a-f]{12}$/);

    const dlRes = await fetch(
      `${baseUrl}${t2Spec.downloadUrl}?token=${encodeURIComponent(created.hostToken)}`,
    );
    expect(dlRes.status).toBe(200);
    const sdzBuf = Buffer.from(await dlRes.arrayBuffer());
    const crypto = await import('node:crypto');
    expect(crypto.createHash('sha256').update(sdzBuf).digest('hex')).toBe(
      t2Spec.sha256,
    );
    const t2Entries = JSON.parse(
      execFileSync(
        'python3',
        [
          '-c',
          'import io, json, sys, zipfile; zf=zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())); print(json.dumps(sorted(zf.namelist())))',
        ],
        { input: sdzBuf, encoding: 'utf8' },
      ),
    ) as string[];
    expect(t2Entries).toContain('luarules/gadgets/zzz_tier_start.lua');

    // start_match mounts the standalone custom-std-* archive
    const waitMatch = helper.waitNextMessage(
      (m) => m.type === 'match_status' && m.status === 'WAITING_FOR_CLIENTS',
    );
    helper.ws.send(JSON.stringify({ type: 'start_match' }));
    await waitMatch;
    expect(startedContexts).toHaveLength(1);
    expect(startedContexts[0].customMutatorArchives).toHaveLength(1);
    expect(startedContexts[0].customMutatorArchives![0].fileName).toBe(
      t2Spec.fileName,
    );

    const stopPromise = helper.waitNextMessage(
      (m) => m.type === 'match_status' && m.status === 'STOPPED',
    );
    helper.ws.send(JSON.stringify({ type: 'stop_match' }));
    await stopPromise;

    // 2. Clearing tierStart: null falls back cleanly to the lightweight default telemetry mutator (without tier-start or custom units)
    const clearPromise = helper.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.customLobby?.tierStart === undefined,
    );
    helper.ws.send(
      JSON.stringify({
        type: 'update_custom_config',
        tierStart: null,
      }),
    );
    const clearMsg = await clearPromise;
    if (clearMsg.type !== 'room_state') throw new Error('expected room_state');
    expect(clearMsg.state.customLobby?.enabledCustomUnits).toBeUndefined();
    expect(clearMsg.state.customLobby?.mutators).toHaveLength(1);
    const vanillaSpec = clearMsg.state.customLobby!.mutators![0];
    expect(vanillaSpec.id).toMatch(/^custom-std-[0-9a-f]{12}$/);
    expect(vanillaSpec.id).not.toBe(t2Spec.id);
    const vanillaDl = await fetch(
      `${baseUrl}${vanillaSpec.downloadUrl}?token=${encodeURIComponent(created.hostToken)}`,
    );
    expect(vanillaDl.status).toBe(200);
    const vanillaBuf = Buffer.from(await vanillaDl.arrayBuffer());
    expect(vanillaBuf.byteLength).toBeLessThan(32 * 1024);
    const vanillaEntries = JSON.parse(
      execFileSync(
        'python3',
        [
          '-c',
          'import io, json, sys, zipfile; zf=zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())); print(json.dumps(sorted(zf.namelist())))',
        ],
        { input: vanillaBuf, encoding: 'utf8' },
      ),
    ) as string[];
    expect(vanillaEntries).toEqual([
      'luarules/gadgets/zzz_wr_draft.lua',
      'luarules/gadgets/zzz_wr_telemetry.lua',
      'luaui/widgets/gui_wr_bug_report.lua',
      'luaui/widgets/gui_wr_custom_unit_shape_fallback.lua',
      'modinfo.lua',
    ]);

    // 3. Setting T4 without the 4 required T4 units fails with TIER_START_MISSING_T4_UNITS
    const missingT4Err = helper.waitNextMessage(
      (m) => m.type === 'error' && m.code === 'TIER_START_MISSING_T4_UNITS',
    );
    helper.ws.send(
      JSON.stringify({
        type: 'update_custom_config',
        tierStart: { tier: 't4', ecoScale: 1 },
      }),
    );
    await missingT4Err;

    // 4. Simultaneous enabledCustomUnits + T4 tierStart succeeds and merges both into .sdz
    const t4Promise = helper.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.customLobby?.tierStart?.tier === 't4',
    );
    helper.ws.send(
      JSON.stringify({
        type: 'update_custom_config',
        enabledCustomUnits: [...TIER_START_RECOMMENDED_T4_UNITS],
        tierStart: { tier: 't4', ecoScale: 1.25 },
      }),
    );
    const t4Msg = await t4Promise;
    if (t4Msg.type !== 'room_state') throw new Error('expected room_state');
    const t4Spec = t4Msg.state.customLobby!.mutators![0];
    expect(t4Spec.id).toMatch(/^custom-std-[0-9a-f]{12}$/);
    const t4Dl = await fetch(
      `${baseUrl}${t4Spec.downloadUrl}?token=${encodeURIComponent(created.hostToken)}`,
    );
    expect(t4Dl.status).toBe(200);
    const t4Entries = JSON.parse(
      execFileSync(
        'python3',
        [
          '-c',
          'import io, json, sys, zipfile; zf=zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())); print(json.dumps(sorted(zf.namelist())))',
        ],
        { input: Buffer.from(await t4Dl.arrayBuffer()), encoding: 'utf8' },
      ),
    ) as string[];
    expect(t4Entries).toContain('luarules/gadgets/zzz_tier_start.lua');
    expect(t4Entries).toContain('units/zzz_eco_t4_singularity_reactor.lua');
    expect(t4Entries).toContain('units/zzz_eco_t3_metal_extractor.lua');

    // 5. Dropping zzz_eco_t3_metal_extractor alone keeps tier === 't4'
    const dropT3MexPromise = helper.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.customLobby?.enabledCustomUnits?.length === 4,
    );
    helper.ws.send(
      JSON.stringify({
        type: 'update_custom_config',
        enabledCustomUnits: [...TIER_START_REQUIRED_T4_UNITS],
      }),
    );
    const dropT3MexMsg = await dropT3MexPromise;
    if (dropT3MexMsg.type !== 'room_state') {
      throw new Error('expected room_state');
    }
    expect(dropT3MexMsg.state.customLobby?.tierStart).toEqual({
      tier: 't4',
      ecoScale: 1.25,
    });

    // 6. Dropping zzz_eco_t4_quantum_vault auto-downgrades T4 -> T3
    const dropT4UnitPromise = helper.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.customLobby?.tierStart?.tier === 't3',
    );
    helper.ws.send(
      JSON.stringify({
        type: 'update_custom_config',
        enabledCustomUnits: TIER_START_REQUIRED_T4_UNITS.filter(
          (id) => id !== 'zzz_eco_t4_quantum_vault',
        ),
      }),
    );
    const dropT4UnitMsg = await dropT4UnitPromise;
    if (dropT4UnitMsg.type !== 'room_state') {
      throw new Error('expected room_state');
    }
    expect(dropT4UnitMsg.state.customLobby?.tierStart).toEqual({
      tier: 't3',
      ecoScale: 1.25,
    });
    expect(dropT4UnitMsg.state.customLobby?.mutators).toHaveLength(1);
    expect(dropT4UnitMsg.state.customLobby!.mutators![0].id).toMatch(
      /^custom-std-[0-9a-f]{12}$/,
    );

    // 7. Re-enable T4, then send enabledCustomUnits: [] -> auto-downgrades T4 -> T3 AND keeps custom-std-* mounted
    const reEnableT4 = helper.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.customLobby?.tierStart?.tier === 't4',
    );
    helper.ws.send(
      JSON.stringify({
        type: 'update_custom_config',
        enabledCustomUnits: [...TIER_START_REQUIRED_T4_UNITS],
        tierStart: { tier: 't4', ecoScale: 1.5 },
      }),
    );
    await reEnableT4;

    const clearUnitsOnT4 = helper.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.customLobby?.tierStart?.tier === 't3',
    );
    helper.ws.send(
      JSON.stringify({
        type: 'update_custom_config',
        enabledCustomUnits: [],
      }),
    );
    const clearedOnT4Msg = await clearUnitsOnT4;
    if (clearedOnT4Msg.type !== 'room_state') {
      throw new Error('expected room_state');
    }
    expect(clearedOnT4Msg.state.customLobby?.enabledCustomUnits).toBeUndefined();
    expect(clearedOnT4Msg.state.customLobby?.mutators).toHaveLength(1);
    expect(clearedOnT4Msg.state.customLobby!.mutators![0].id).toMatch(
      /^custom-std-[0-9a-f]{12}$/,
    );

    // 8. Clearing tierStart: null while custom units remain enabled transitions custom-std-* -> custom-units-*
    const withUnitAndTier = helper.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.customLobby?.tierStart?.tier === 't2' &&
        m.state.customLobby?.enabledCustomUnits?.includes('zzz_test_arc_spire') ===
          true,
    );
    helper.ws.send(
      JSON.stringify({
        type: 'update_custom_config',
        enabledCustomUnits: ['zzz_test_arc_spire'],
        tierStart: { tier: 't2', ecoScale: 1.0 },
      }),
    );
    const withUnitMsg = await withUnitAndTier;
    if (withUnitMsg.type !== 'room_state') throw new Error('expected room_state');
    expect(withUnitMsg.state.customLobby!.mutators![0].id).toMatch(
      /^custom-std-[0-9a-f]{12}$/,
    );

    const clearTierKeepUnits = helper.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.customLobby?.tierStart === undefined &&
        m.state.customLobby?.mutators?.[0]?.id.startsWith('custom-units-') ===
          true,
    );
    helper.ws.send(
      JSON.stringify({
        type: 'update_custom_config',
        tierStart: null,
      }),
    );
    const unitsOnlyMsg = await clearTierKeepUnits;
    if (unitsOnlyMsg.type !== 'room_state') throw new Error('expected room_state');
    expect(unitsOnlyMsg.state.customLobby?.enabledCustomUnits).toEqual([
      'zzz_test_arc_spire',
    ]);
    const unitsOnlySpec = unitsOnlyMsg.state.customLobby!.mutators![0];
    expect(unitsOnlySpec.id).toMatch(/^custom-units-[0-9a-f]{12}$/);
    const unitsOnlyDl = await fetch(
      `${baseUrl}${unitsOnlySpec.downloadUrl}?token=${encodeURIComponent(created.hostToken)}`,
    );
    expect(unitsOnlyDl.status).toBe(200);
    const unitsOnlyEntries = JSON.parse(
      execFileSync(
        'python3',
        [
          '-c',
          'import io, json, sys, zipfile; zf=zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())); print(json.dumps(sorted(zf.namelist())))',
        ],
        { input: Buffer.from(await unitsOnlyDl.arrayBuffer()), encoding: 'utf8' },
      ),
    ) as string[];
    expect(unitsOnlyEntries).toContain('units/zzz_test_arc_spire.lua');
    expect(unitsOnlyEntries).not.toContain('luarules/gadgets/zzz_tier_start.lua');
  });

  it('keeps legacy mutatorIds pack archives intact across gameType re-stamps and start_match', async () => {
    const tmpMutDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bar-legacy-pack-'));
    cleanups.push(() => {
      fs.rmSync(tmpMutDir, { recursive: true, force: true });
    });
    const packDir = path.join(tmpMutDir, 'legacy_pack');
    fs.mkdirSync(path.join(packDir, 'units'), { recursive: true });
    fs.writeFileSync(
      path.join(packDir, 'pack.json'),
      JSON.stringify({
        id: 'legacy_pack',
        name: 'Legacy Pack',
        shortName: 'LGP',
        version: 'v1',
        mutator: 'LegacyPack',
        description: 'Legacy test pack',
        units: [
          {
            id: 'zzz_legacy_bot',
            name: 'Legacy Bot',
            kind: 'unit',
            description: 'Test bot',
          },
        ],
      }),
      'utf8',
    );
    fs.writeFileSync(
      path.join(packDir, 'units', 'zzz_legacy_bot.lua'),
      'return { zzz_legacy_bot = { name = "Legacy Bot", health = 100 } }\n',
      'utf8',
    );

    const legacySvc = new MutatorService({
      mutatorsDirs: [tmpMutDir],
      cacheDir: tmpMutDir,
      quietDiagnostics: true,
    });
    const startedContexts: MatchControllerContext[] = [];
    const { baseUrl, wsBaseUrl } = await startCustomTestApp({
      mutatorService: legacySvc,
      matchController: {
        async startMatch(ctx) {
          startedContexts.push(ctx);
          ctx.emitStatus('WAITING_FOR_CLIENTS', 'Waiting for clients', 0, 0);
        },
        async stopMatch() {},
      },
    });

    const createRes = await fetch(`${baseUrl}/api/rooms/custom`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': HOST_SECRET,
      },
      body: JSON.stringify({
        passcode: 'legacy-pass',
        hostName: 'LegacyHost',
        mapName: 'Supreme Isthmus v2.1',
        mutatorIds: ['legacy_pack'],
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      roomId: string;
      hostToken: string;
      state: RoomState;
    };
    const initialSpec = created.state.customLobby!.mutators![0];
    expect(initialSpec.id).toBe('legacy_pack');

    const helper = await connectWs(
      `${wsBaseUrl}/ws?room=${created.roomId}&token=${created.hostToken}`,
    );
    cleanups.push(() => helper.ws.close());
    await helper.waitForMessage((m) => m.type === 'room_state');

    const restampedPromise = helper.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.customLobby?.gameType === 'Beyond All Reason test-999',
    );
    helper.ws.send(
      JSON.stringify({
        type: 'update_custom_config',
        gameType: 'Beyond All Reason test-999',
      }),
    );
    const restampedMsg = await restampedPromise;
    if (restampedMsg.type !== 'room_state') throw new Error('expected room_state');
    const restampedSpec = restampedMsg.state.customLobby!.mutators![0];
    expect(restampedSpec.id).toBe('legacy_pack');
    expect(restampedSpec.sha256).not.toBe(initialSpec.sha256);

    const waitMatch = helper.waitNextMessage(
      (m) => m.type === 'match_status' && m.status === 'WAITING_FOR_CLIENTS',
    );
    helper.ws.send(JSON.stringify({ type: 'start_match' }));
    await waitMatch;
    expect(startedContexts).toHaveLength(1);
    expect(startedContexts[0].customMutatorArchives).toHaveLength(1);
    expect(startedContexts[0].customMutatorArchives![0].fileName).toBe(
      restampedSpec.fileName,
    );
    expect(startedContexts[0].customMutatorArchives![0].gameType).toBe(
      restampedSpec.gameType,
    );
  });

  it('enforces startBranch permissions, T3/T4 sea guard, auto-coercion, and POST /api/presets tierStart persistence', async () => {
    const { baseUrl, wsBaseUrl } = await startCustomTestApp();

    const createRes = await fetch(`${baseUrl}/api/rooms/custom`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': HOST_SECRET,
      },
      body: JSON.stringify({
        passcode: 'branch-pass',
        hostName: 'BranchHost',
        mapName: 'Supreme Isthmus v2.1',
        tierStart: { tier: 't2', ecoScale: 1.0 },
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      roomId: string;
      hostToken: string;
      memberId: string;
      state: RoomState;
    };
    expect(created.state.customLobby?.tierStart).toEqual({
      tier: 't2',
      ecoScale: 1.0,
    });
    expect(created.state.customLobby?.mutators?.[0]?.id).toMatch(
      /^custom-std-[0-9a-f]{12}$/,
    );

    const joinRes = await fetch(`${baseUrl}/api/rooms/${created.roomId}/join`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        passcode: 'branch-pass',
        displayName: 'GuestPlayer',
      }),
    });
    expect(joinRes.status).toBe(200);
    const joined = (await joinRes.json()) as {
      memberId: string;
      joinToken: string;
      state: RoomState;
    };
    const guestSlotNum = joined.state.slots.find(
      (s) => s.claimedByMemberId === joined.memberId,
    )!.playerNum;

    const hostWs = await connectWs(
      `${wsBaseUrl}/ws?room=${created.roomId}&token=${created.hostToken}`,
    );
    const guestWs = await connectWs(
      `${wsBaseUrl}/ws?room=${created.roomId}&token=${joined.joinToken}`,
    );
    cleanups.push(() => hostWs.ws.close());
    cleanups.push(() => guestWs.ws.close());
    await hostWs.waitForMessage((m) => m.type === 'room_state');
    await guestWs.waitForMessage((m) => m.type === 'room_state');

    // Host adds a bot with startBranch: 'sea' at T2
    const botAdded = hostWs.waitNextMessage(
      (m) => m.type === 'room_state' && m.state.slots.length === 3,
    );
    hostWs.ws.send(
      JSON.stringify({
        type: 'add_ai_slot',
        allyTeamId: 1,
        aiShortName: 'BARb',
        startBranch: 'sea',
      }),
    );
    const botAddedMsg = await botAdded;
    if (botAddedMsg.type !== 'room_state') throw new Error('expected room_state');
    const botSlot = botAddedMsg.state.slots.find((s) => s.mode === 'ai')!;
    expect(botSlot.startBranch).toBe('sea');

    // Guest sets their own slot's startBranch to 'sea' at T2
    const guestUpdated = guestWs.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.slots.find((s) => s.playerNum === guestSlotNum)?.startBranch ===
          'sea',
    );
    guestWs.ws.send(
      JSON.stringify({
        type: 'update_slot_settings',
        playerNum: guestSlotNum,
        startBranch: 'sea',
      }),
    );
    await guestUpdated;

    // Non-host guest cannot edit host's slot or bot's slot startBranch
    const errHostSlot = guestWs.waitNextMessage(
      (m) => m.type === 'error' && m.code === 'FORBIDDEN',
    );
    guestWs.ws.send(
      JSON.stringify({
        type: 'update_slot_settings',
        playerNum: 0,
        startBranch: 'bots',
      }),
    );
    await errHostSlot;

    const errBotSlot = guestWs.waitNextMessage(
      (m) => m.type === 'error' && m.code === 'FORBIDDEN',
    );
    guestWs.ws.send(
      JSON.stringify({
        type: 'update_slot_settings',
        playerNum: botSlot.playerNum,
        startBranch: 'air',
      }),
    );
    await errBotSlot;

    // Host switches T2 -> T3: 'sea' slots auto-coerce to 'auto'
    const coerced = hostWs.waitNextMessage(
      (m) =>
        m.type === 'room_state' &&
        m.state.customLobby?.tierStart?.tier === 't3',
    );
    hostWs.ws.send(
      JSON.stringify({
        type: 'update_custom_config',
        tierStart: { tier: 't3', ecoScale: 1.5 },
      }),
    );
    const coercedMsg = await coerced;
    if (coercedMsg.type !== 'room_state') throw new Error('expected room_state');
    expect(
      coercedMsg.state.slots.find((s) => s.playerNum === guestSlotNum)
        ?.startBranch,
    ).toBe('auto');
    expect(
      coercedMsg.state.slots.find((s) => s.mode === 'ai')?.startBranch,
    ).toBe('auto');

    // Setting 'sea' at T3 fails for both update_slot_settings and add_ai_slot
    const seaReject1 = guestWs.waitNextMessage((m) => m.type === 'error');
    guestWs.ws.send(
      JSON.stringify({
        type: 'update_slot_settings',
        playerNum: guestSlotNum,
        startBranch: 'sea',
      }),
    );
    await seaReject1;

    const seaReject2 = hostWs.waitNextMessage((m) => m.type === 'error');
    hostWs.ws.send(
      JSON.stringify({
        type: 'add_ai_slot',
        allyTeamId: 1,
        aiShortName: 'BARb',
        startBranch: 'sea',
      }),
    );
    await seaReject2;

    // POST /api/presets forwards tierStart (including null vs object) and bots[].startBranch
    const saveRes = await fetch(`${baseUrl}/api/presets`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': HOST_SECRET,
      },
      body: JSON.stringify({
        name: 'Tier Start Preset',
        modOptions: { startmetal: '1000' },
        tierStart: { tier: 't3', ecoScale: 1.5 },
        bots: [{ allyTeamId: 1, aiShortName: 'BARb', startBranch: 'air' }],
      }),
    });
    expect(saveRes.status).toBe(201);
    const savedBody = (await saveRes.json()) as { preset: LobbyPreset };
    expect(savedBody.preset.tierStart).toEqual({ tier: 't3', ecoScale: 1.5 });
    expect(savedBody.preset.bots?.[0]?.startBranch).toBe('air');

    const saveNullRes = await fetch(`${baseUrl}/api/presets`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': HOST_SECRET,
      },
      body: JSON.stringify({
        name: 'Tier Start Null Preset',
        modOptions: { startmetal: '1000' },
        tierStart: null,
      }),
    });
    expect(saveNullRes.status).toBe(201);
    const savedNullBody = (await saveNullRes.json()) as { preset: LobbyPreset };
    expect(savedNullBody.preset.tierStart).toBeNull();
  });

  it('keeps Legion in sync with the extra faction picker only for human players', () => {
    const rm = new RoomManager();
    const { roomId, memberId } = rm.createCustomRoom({
      passcode: 'legion-toggle',
      hostName: 'Host',
      engineVersion: '2026.09.03',
      gameType: 'Beyond All Reason test-1',
      mapName: 'Full Metal Plate 1.7',
      initialBots: [{ allyTeamId: 1, aiShortName: 'BARb', faction: 'Legion' }],
    });
    const chooseLegion = () => rm.updateSlotSettings(roomId, memberId, { faction: 'Legion' });
    // Existing stock-only rooms still accept Legion, even before the option is enabled.
    expect(chooseLegion().slots[0].faction).toBe('Legion');
    const enabled = rm.updateCustomConfig(roomId, memberId, { enabledCustomUnits: ['zzz_column_marshal'] });
    expect(enabled.slots[0].faction).toBe('Armada');
    expect(() => chooseLegion()).toThrow(RoomError);

    rm.setModOptions(roomId, memberId, { experimentallegionfaction: 'true' });
    expect(chooseLegion().slots[0].faction).toBe('Legion');
    const disabled = rm.setModOptions(roomId, memberId, { experimentallegionfaction: '0' });
    expect(disabled.slots.map(s => s.faction)).toEqual(['Armada', 'Legion']);
    expect(() => chooseLegion()).toThrow(RoomError);
    expect(rm.buildCustomLaunchPlan(roomId).customScriptInput.teams[0].side).toBe('Armada');

    rm.setModOptions(roomId, memberId, { experimentallegionfaction: '1' });
    chooseLegion();
    expect(rm.setModOptions(roomId, memberId, {}, true).slots[0].faction).toBe('Armada');
  });

  function createFactionRoom() {
    const rm = new RoomManager();
    const { roomId, memberId } = rm.createCustomRoom({
      passcode: 'factions',
      hostName: 'Host',
      engineVersion: '2026.09.03',
      gameType: 'Beyond All Reason test-1',
      mapName: 'Full Metal Plate 1.7',
      modOptions: { experimentallegionfaction: '1', quick_start: 'enabled' },
      initialBots: [
        { allyTeamId: 1, aiShortName: 'BARb', faction: 'Armada' },
        { allyTeamId: 1, aiShortName: 'BARb', faction: 'Cortex' },
        { allyTeamId: 1, aiShortName: 'BARb', faction: 'Legion' },
      ],
    });
    return { rm, roomId, memberId };
  }

  it.each([
    { faction: 'Dust Column', commander: 'zzz_column_marshal' },
    { faction: 'The Order of the Last Toll', commander: 'zzz_votive_commander' },
    { faction: 'The Pelagic Assembly', commander: 'zzz_pelagic_commander' },
  ] as const)('reserves $faction for in-game selection and keeps stock lobby sides', ({ faction, commander }) => {
    const { rm, roomId, memberId } = createFactionRoom();
    const choose = (playerNum = 0) =>
      rm.updateSlotSettings(roomId, memberId, { playerNum, faction });
    expect(() => choose()).toThrow(RoomError);
    rm.updateSlotSettings(roomId, memberId, { faction: 'Cortex' });
    rm.updateCustomConfig(roomId, memberId, { enabledCustomUnits: [commander] });
    expect(() => choose()).toThrow(RoomError);
    expect(() => choose(1)).toThrow(RoomError);

    const plan = rm.buildCustomLaunchPlan(roomId);
    expect(plan.customScriptInput.modOptions.quick_start).toBe('enabled');
    expect(plan.customScriptInput.teams.map(team => team.side)).toEqual([
      'Cortex', 'Armada', 'Cortex', 'Legion',
    ]);
    const script = generateCustomStartScript({ ...plan.customScriptInput, hostPort: plan.hostPort });
    expect(script).not.toContain(`Side=${faction};`);
    const off = rm.updateCustomConfig(roomId, memberId, { enabledCustomUnits: [] });
    expect(off.slots[0].faction).toBe('Cortex');
    expect(off.slots[3].faction).toBe('Legion');
    rm.updateCustomConfig(roomId, memberId, {
      enabledCustomUnits: [commander], tierStart: { tier: 't2', ecoScale: 1 },
    });
    expect(() => choose()).toThrow(RoomError);
    expect(rm.buildCustomLaunchPlan(roomId).customScriptInput.modOptions.quick_start).toBe('disabled');
    expect(rm.getRoomState(roomId).customLobby?.modOptions.quick_start).toBe('enabled');
  });

  it.each([
    { quick_start: 'enabled', quick_start_amount: 'small' },
    { quick_start: 'enabled', quick_start_amount: 'normal' },
    { quick_start: 'factory_discount', quick_start_amount: 'large' },
    { quick_start: 'factory_discount_only', quick_start_amount: 'default' },
    { quick_start: 'default', quick_start_amount: 'default' },
    { quick_start: 'disabled', quick_start_amount: 'default' },
  ])('preserves Quick Start $quick_start and budget $quick_start_amount with all extra factions', options => {
    const { rm, roomId, memberId } = createFactionRoom();
    rm.updateCustomConfig(roomId, memberId, {
      enabledCustomUnits: CUSTOM_FACTIONS.map(f => f.commander),
    });
    rm.setModOptions(roomId, memberId, options);
    const plan = rm.buildCustomLaunchPlan(roomId);
    expect(plan.customScriptInput.modOptions).toMatchObject(options);
    const script = generateCustomStartScript({ ...plan.customScriptInput, hostPort: plan.hostPort });
    expect(script).toContain(`quick_start=${options.quick_start};`);
    expect(script).toContain(`quick_start_amount=${options.quick_start_amount};`);
  });

  it('clears legacy extra faction selections before launching and leaves stock sides intact', () => {
    const { rm, roomId, memberId } = createFactionRoom();
    const guest = rm.joinRoom(roomId, 'factions', 'Guest');
    rm.updateCustomConfig(roomId, memberId, {
      enabledCustomUnits: CUSTOM_FACTIONS.map(f => f.commander),
    });
    rm.updateSlotSettings(roomId, guest.memberId, { faction: 'Random' });
    // Simulate a slot saved by the former lobby picker, now rejected by updateSlotSettings.
    rm['requireRoom'](roomId).slots[0].faction = 'Dust Column';
    const plan = rm.buildCustomLaunchPlan(roomId);
    expect(plan.customScriptInput.teams.map(team => team.side)).toEqual([
      'Armada', 'Random', 'Armada', 'Cortex', 'Legion',
    ]);
    expect(rm.getRoomState(roomId).slots[0].faction).toBe('Armada');
  });

  it('serializes Tier Start modOptions, disables quick_start non-destructively, and rejects Tier Start in MOBA mode', async () => {
    const rm = new RoomManager();
    const created = rm.createCustomRoom({
      passcode: 'ts-script',
      hostName: 'Host',
      engineVersion: '2026.09.03',
      gameType: 'Beyond All Reason test-1',
      mapName: 'Supreme Isthmus v2.1',
      modOptions: { quick_start: 'enabled', startmetal: '1000' },
      tierStart: { tier: 't3', ecoScale: 1.75 },
      initialBots: [
        { allyTeamId: 1, aiShortName: 'BARb', startBranch: 'vehicles' },
        { allyTeamId: 1, aiShortName: 'BARb' },
      ],
    });
    rm.updateSlotSettings(created.roomId, created.memberId, {
      startBranch: 'air',
    });

    const plan = rm.buildCustomLaunchPlan(created.roomId);
    expect(plan.customScriptInput.modOptions.zzz_tier_start_tier).toBe('t3');
    expect(plan.customScriptInput.modOptions.zzz_tier_start_eco_scale).toBe(
      '1.75',
    );
    expect(plan.customScriptInput.modOptions.zzz_tier_start_team_branches).toBe(
      '0:air,1:vehicles,2:auto',
    );
    expect(plan.customScriptInput.modOptions.quick_start).toBe('disabled');

    // Stored customLobby.modOptions.quick_start was NOT mutated
    expect(rm.getRoomState(created.roomId).customLobby?.modOptions.quick_start).toBe(
      'enabled',
    );

    // Clearing tierStart restores quick_start: 'enabled' and removes zzz_tier_start_*
    rm.updateCustomConfig(created.roomId, created.memberId, {
      tierStart: null,
    });
    const planAfterClear = rm.buildCustomLaunchPlan(created.roomId);
    expect(planAfterClear.customScriptInput.modOptions.quick_start).toBe(
      'enabled',
    );
    expect(
      planAfterClear.customScriptInput.modOptions.zzz_tier_start_tier,
    ).toBeUndefined();
    expect(
      planAfterClear.customScriptInput.modOptions.zzz_tier_start_eco_scale,
    ).toBeUndefined();
    expect(
      planAfterClear.customScriptInput.modOptions.zzz_tier_start_team_branches,
    ).toBeUndefined();

    // MOBA mode rejects tierStart on createCustomRoom and updateCustomConfig
    expect(() =>
      rm.createCustomRoom({
        passcode: 'moba-ts',
        engineVersion: '2026.09.03',
        gameType: 'Beyond All Reason test-1',
        mapName: MOBA_MAP_NAME,
        gameMode: 'moba',
        tierStart: { tier: 't2', ecoScale: 1 },
      }),
    ).toThrowError(RoomError);

    const moba = rm.createCustomRoom({
      passcode: 'moba-ts-2',
      engineVersion: '2026.09.03',
      gameType: 'Beyond All Reason test-1',
      mapName: MOBA_MAP_NAME,
      gameMode: 'moba',
    });
    expect(() =>
      rm.updateCustomConfig(moba.roomId, moba.memberId, {
        tierStart: { tier: 't2', ecoScale: 1 },
      }),
    ).toThrowError(RoomError);
  });

  it('POST /api/rooms/custom seeds Supreme Isthmus official startboxes + encoded set, and sets startBoxPresetIndex: null for uncatalogued maps', async () => {
    const catalogTmpDir = fs.mkdtempSync(
      path.join(os.tmpdir(), 'bar-catalog-seed-test-'),
    );
    cleanups.push(() => {
      fs.rmSync(catalogTmpDir, { recursive: true, force: true });
    });

    const lobbyMapsPayload = [
      {
        springName: 'Supreme Isthmus v2.1',
        displayName: 'Supreme Isthmus',
        filename: 'supreme_isthmus_v2.1.sd7',
        author: 'BAR',
        description: 'Classic 8v8',
        certified: true,
        mapWidth: 24,
        mapHeight: 20,
        playerCountMin: 2,
        playerCountMax: 16,
        mapLists: ['8v8'],
        startboxesSet: [
          {
            maxPlayersPerStartbox: 8,
            startboxes: [
              {
                poly: [
                  { x: 0, y: 110 },
                  { x: 90, y: 110 },
                  { x: 90, y: 200 },
                  { x: 0, y: 200 },
                ],
              },
              {
                poly: [
                  { x: 110, y: 0 },
                  { x: 200, y: 0 },
                  { x: 200, y: 90 },
                  { x: 110, y: 90 },
                ],
              },
            ],
          },
        ],
      },
    ];
    const teiserverMapsPayload = [
      {
        springName: 'Supreme Isthmus v2.1',
        modoptions: {
          mapmetadata_startboxes_set: 'SUPREME_ISTHMUS_OFFICIAL_SET_B64',
        },
      },
    ];

    const mapCatalogService = new MapCatalogService({
      barDataDir: catalogTmpDir,
      assetCacheDir: catalogTmpDir,
      fetchImpl: async (input) => {
        const url = String(input);
        if (url.includes('teiserver_maps')) {
          return new Response(JSON.stringify(teiserverMapsPayload), {
            status: 200,
          });
        }
        return new Response(JSON.stringify(lobbyMapsPayload), { status: 200 });
      },
    });

    const { baseUrl } = await startCustomTestApp({ mapCatalogService });

    // Default room creation (no mapName / allyTeams / startBoxesSetEncoded) -> Supreme Isthmus v2.1
    const resDefault = await fetch(`${baseUrl}/api/rooms/custom`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': HOST_SECRET,
      },
      body: JSON.stringify({
        passcode: 'seed123',
        hostName: 'Host',
      }),
    });
    expect(resDefault.status).toBe(201);
    const bodyDefault = (await resDefault.json()) as { state: RoomState };
    expect(bodyDefault.state.customLobby?.mapName).toBe('Supreme Isthmus v2.1');
    expect(bodyDefault.state.customLobby?.startBoxPresetIndex).toBe(0);
    expect(bodyDefault.state.customLobby?.startBoxesSetEncoded).toBe(
      'SUPREME_ISTHMUS_OFFICIAL_SET_B64',
    );
    expect(bodyDefault.state.customLobby?.allyTeams).toEqual([
      {
        allyTeamId: 0,
        name: 'Team 1',
        startBox: { left: 0, top: 0.55, right: 0.45, bottom: 1 },
      },
      {
        allyTeamId: 1,
        name: 'Team 2',
        startBox: { left: 0.55, top: 0, right: 1, bottom: 0.45 },
      },
    ]);

    // Uncatalogued map -> falls back to default allyTeams and sets startBoxPresetIndex: null
    const resUncatalogued = await fetch(`${baseUrl}/api/rooms/custom`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': HOST_SECRET,
      },
      body: JSON.stringify({
        passcode: 'seed456',
        hostName: 'Host',
        mapName: 'Mystery Uncatalogued Map v9.9',
      }),
    });
    expect(resUncatalogued.status).toBe(201);
    const bodyUncatalogued = (await resUncatalogued.json()) as {
      state: RoomState;
    };
    expect(bodyUncatalogued.state.customLobby?.mapName).toBe(
      'Mystery Uncatalogued Map v9.9',
    );
    expect(bodyUncatalogued.state.customLobby?.startBoxPresetIndex).toBeNull();
    expect(
      bodyUncatalogued.state.customLobby?.startBoxesSetEncoded,
    ).toBeUndefined();
    expect(bodyUncatalogued.state.customLobby?.allyTeams).toHaveLength(2);
  });
});
