import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';

import type {
  LaunchPayload,
  LocalReplayEntry,
  ReplayPreviewData,
  RoomState,
  ServerWsMessage,
} from '@within-reason/shared';

import {
  type MapMetadataOptions,
  MapMetadataResolver,
  sanitizeMapFileName,
} from '../src/analyzer/mapMetadata.js';
import { parseSdfzBuffer } from '../src/analyzer/sdfzParser.js';
import {
  createServerApp,
  type MatchController,
  type ServerApp,
} from '../src/index.js';
import { RoomManager } from '../src/rooms/roomManager.js';

const HEADER_SIZE = 352;
const DEMO_MAGIC = 'spring demofile\0';

function makeKeyframe(frame: number): Buffer {
  const buf = Buffer.alloc(5);
  buf[0] = 1;
  buf.writeInt32LE(frame, 1);
  return buf;
}

function makeNewframe(): Buffer {
  return Buffer.from([2]);
}

function makeCommand(playerNum: number): Buffer {
  const buf = Buffer.alloc(17);
  buf[0] = 11;
  buf.writeUInt16LE(17, 1);
  buf[3] = playerNum;
  buf.writeInt32LE(10, 4);
  return buf;
}

function makeTeamResign(playerNum: number): Buffer {
  return Buffer.from([51, playerNum, 2, 0, 0]);
}

function makeTeamJoin(playerNum: number, teamId: number): Buffer {
  return Buffer.from([51, playerNum, 3, teamId, 0]);
}

function makeCreateNewPlayer(
  playerNum: number,
  spectator: boolean,
  team: number,
  name: string,
): Buffer {
  const nameBuf = Buffer.from(name + '\0', 'utf8');
  const totalLen = 6 + nameBuf.length;
  const buf = Buffer.alloc(totalLen);
  buf[0] = 75;
  buf.writeUInt16LE(totalLen, 1);
  buf[3] = playerNum;
  buf[4] = spectator ? 1 : 0;
  buf[5] = team;
  nameBuf.copy(buf, 6);
  return buf;
}

function buildMultiPlayerSdfz(options?: {
  mapName?: string;
  playersPerAllyTeam?: number;
  withMidgameSpec?: boolean;
  resignPlayerNum?: number;
  resignAtFrame?: number;
  specJoinTeamAtFrame?: number;
}): Buffer {
  const perSide = options?.playersPerAllyTeam ?? 2;
  const totalPlayers = perSide * 2;
  const mapName = options?.mapName ?? 'Kings Assault v1.3';
  const lines: string[] = [
    '[GAME]',
    '{',
    `  Mapname=${mapName};`,
    '  Gametype=Beyond All Reason test-32279-1d0dc3b;',
    '  StartPosType=2;',
    `  NumPlayers=${totalPlayers + 1};`,
    `  NumTeams=${totalPlayers};`,
    '  NumAllyTeams=2;',
  ];

  for (let i = 0; i < totalPlayers; i++) {
    const ally = i < perSide ? 0 : 1;
    lines.push(`  [PLAYER${i}]`);
    lines.push('  {');
    lines.push(`    Name=OrigPlayer${i};`);
    lines.push('    Spectator=0;');
    lines.push(`    Team=${i};`);
    lines.push('  }');
    lines.push(`  [TEAM${i}]`);
    lines.push('  {');
    lines.push(`    TeamLeader=${i};`);
    lines.push(`    AllyTeam=${ally};`);
    lines.push('  }');
  }

  // Original spectator slot
  lines.push(`  [PLAYER${totalPlayers}]`);
  lines.push('  {');
  lines.push('    Name=OrigSpec;');
  lines.push('    Spectator=1;');
  lines.push('    Team=0;');
  lines.push('  }');

  lines.push('  [ALLYTEAM0] { NumAllies=0; }');
  lines.push('  [ALLYTEAM1] { NumAllies=0; }');
  lines.push('}');

  const scriptText = lines.join('\n');
  const scriptBuf = Buffer.from(scriptText, 'utf8');

  const packets: Array<{ modGameTime: number; payload: Buffer }> = [
    { modGameTime: 10, payload: makeKeyframe(0) },
  ];

  for (let f = 1; f <= 300; f++) {
    packets.push({ modGameTime: 10 + f / 30, payload: makeNewframe() });
    if (f === 50) {
      packets.push({ modGameTime: 12, payload: makeCommand(0) });
    }
    if (
      options?.withMidgameSpec &&
      f === 80
    ) {
      packets.push({
        modGameTime: 13,
        payload: makeCreateNewPlayer(totalPlayers + 3, true, 0, 'LateSpec'),
      });
    }
    if (
      options?.resignPlayerNum !== undefined &&
      f === (options.resignAtFrame ?? 150)
    ) {
      packets.push({
        modGameTime: 15,
        payload: makeTeamResign(options.resignPlayerNum),
      });
    }
    if (
      options?.specJoinTeamAtFrame !== undefined &&
      f === options.specJoinTeamAtFrame
    ) {
      packets.push({
        modGameTime: 14,
        payload: makeTeamJoin(totalPlayers, 1),
      });
    }
  }

  const streamChunks: Buffer[] = [];
  for (const pkt of packets) {
    const ch = Buffer.alloc(8);
    ch.writeFloatLE(pkt.modGameTime, 0);
    ch.writeUInt32LE(pkt.payload.length, 4);
    streamChunks.push(ch, pkt.payload);
  }
  const streamBuf = Buffer.concat(streamChunks);

  const header = Buffer.alloc(HEADER_SIZE, 0);
  header.write(DEMO_MAGIC, 0, 16, 'ascii');
  header.writeInt32LE(5, 16);
  header.writeInt32LE(HEADER_SIZE, 20);
  header.write('2026.09.03', 24, 255, 'utf8');
  for (let i = 0; i < 16; i++) {
    header[280 + i] = i + 1;
  }
  header.writeBigUInt64LE(1797543177n, 296);
  header.writeInt32LE(scriptBuf.length, 304);
  header.writeInt32LE(streamBuf.length, 308);
  header.writeInt32LE(10, 312);
  header.writeInt32LE(12, 316);
  header.writeInt32LE(totalPlayers + 1, 320);

  return zlib.gzipSync(Buffer.concat([header, scriptBuf, streamBuf]));
}

async function startTestApp(opts?: {
  maxUploadBytes?: number;
  matchController?: MatchController;
  demoForUrl?: Buffer;
  staticDir?: string;
  barDataDir?: string;
  launcherDistDir?: string;
  mapMetadataOptions?: MapMetadataOptions;
}): Promise<{ app: ServerApp; baseUrl: string; wsBaseUrl: string }> {
  const demoBuffer = opts?.demoForUrl ?? buildMultiPlayerSdfz();
  const app = createServerApp({
    hostSecret: 'super-host-secret',
    hostPort: 8452,
    hostIp: '203.0.113.10',
    barDataDir: opts?.barDataDir,
    launcherDistDir: opts?.launcherDistDir,
    maxUploadBytes: opts?.maxUploadBytes ?? 50 * 1024 * 1024,
    matchController: opts?.matchController,
    staticDir: opts?.staticDir,
    mapMetadataOptions: opts?.mapMetadataOptions,
    authRateLimiterOptions: {
      failDelayMs: 0,
      globalLockoutSteps: [],
      perIpLockoutSteps: [],
    },
    urlGuardOptions: {
      lookup: async () => [{ address: '51.89.123.45', family: 4 }],
      fetchImpl: async () => new Response(demoBuffer, { status: 200 }),
    },
  });

  await new Promise<void>((resolve) => {
    app.server.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = app.server.address() as AddressInfo;
  return {
    app,
    baseUrl: `http://127.0.0.1:${addr.port}`,
    wsBaseUrl: `ws://127.0.0.1:${addr.port}`,
  };
}

function connectWs(
  url: string,
): Promise<{
  ws: WebSocket;
  messages: ServerWsMessage[];
  waitForMessage: (
    pred: (msg: ServerWsMessage) => boolean,
  ) => Promise<ServerWsMessage>;
}> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const messages: ServerWsMessage[] = [];
    const waiters: Array<{
      pred: (msg: ServerWsMessage) => boolean;
      resolve: (msg: ServerWsMessage) => void;
    }> = [];

    ws.on('message', (data) => {
      const parsed = JSON.parse(data.toString('utf8')) as ServerWsMessage;
      messages.push(parsed);
      for (let i = waiters.length - 1; i >= 0; i--) {
        if (waiters[i].pred(parsed)) {
          const w = waiters.splice(i, 1)[0];
          w.resolve(parsed);
        }
      }
    });

    const waitForMessage = (pred: (msg: ServerWsMessage) => boolean) => {
      const existing = messages.find(pred);
      if (existing) {
        return Promise.resolve(existing);
      }
      return new Promise<ServerWsMessage>((res) => {
        waiters.push({ pred, resolve: res });
      });
    };

    ws.once('open', () => resolve({ ws, messages, waitForMessage }));
    ws.once('error', (err) => reject(err));
  });
}

function waitNextMessage(
  ws: WebSocket,
  pred: (msg: ServerWsMessage) => boolean,
): Promise<ServerWsMessage> {
  return new Promise((resolve) => {
    const onMsg = (data: WebSocket.RawData) => {
      const parsed = JSON.parse(data.toString('utf8')) as ServerWsMessage;
      if (pred(parsed)) {
        ws.off('message', onMsg);
        resolve(parsed);
      }
    };
    ws.on('message', onMsg);
  });
}

describe('RoomManager & HTTP/WS API', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop()!;
      await fn();
    }
  });

  it('enforces host secret on POST /api/rooms, supports multipart & URL upload, and enforces single active room', async () => {
    let activeMatchState = false;
    const { app, baseUrl } = await startTestApp({
      maxUploadBytes: 1024 * 1024,
      matchController: {
        async startMatch(ctx) {
          activeMatchState = true;
          ctx.emitStatus('WAITING_FOR_CLIENTS', 'Waiting');
        },
        async stopMatch() {
          activeMatchState = false;
        },
      },
    });
    cleanups.push(() => app.close());

    const sdfz = buildMultiPlayerSdfz();

    // Missing / wrong host secret -> 401
    const unauthRes = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': 'wrong-secret',
      },
      body: JSON.stringify({
        replayUrl: 'https://api.bar-rts.com/replays/1.sdfz',
        passcode: 'roompass',
      }),
    });
    expect(unauthRes.status).toBe(401);

    // SSRF URL rejected -> 400
    const ssrfRes = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': 'super-host-secret',
      },
      body: JSON.stringify({
        replayUrl: 'http://127.0.0.1:8080/secret.sdfz',
        passcode: 'roompass',
      }),
    });
    expect(ssrfRes.status).toBe(400);

    // Multipart upload works -> 201
    const form = new FormData();
    form.append(
      'replay',
      new Blob([new Uint8Array(sdfz)], { type: 'application/gzip' }),
      'match.sdfz',
    );
    form.append('passcode', 'secret123');
    form.append('targetFrame', '120');

    const createRes = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: { 'x-host-secret': 'super-host-secret' },
      body: form,
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      roomId: string;
      hostToken: string;
      state: RoomState;
    };
    expect(created.roomId).toBeTruthy();
    expect(created.hostToken).toBeTruthy();
    expect(created.state.targetFrame).toBe(120);

    // While IDLE, host can replace room cleanly via replayUrl JSON
    const replaceIdleRes = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': 'super-host-secret',
      },
      body: JSON.stringify({
        replayUrl: 'https://api.bar-rts.com/replays/2.sdfz',
        passcode: 'secret456',
        targetFrame: 90,
      }),
    });
    expect(replaceIdleRes.status).toBe(201);
    const replaced = (await replaceIdleRes.json()) as {
      roomId: string;
      hostToken: string;
    };

    // Start match via WS so room becomes active (WAITING_FOR_CLIENTS)
    const { ws, waitForMessage } = await connectWs(
      `${baseUrl.replace('http', 'ws')}/ws?room=${replaced.roomId}&token=${replaced.hostToken}`,
    );
    cleanups.push(async () => ws.close());
    await waitForMessage((m) => m.type === 'room_state');

    ws.send(JSON.stringify({ type: 'claim_slot', playerNum: 0 }));
    await waitNextMessage(
      ws,
      (m) =>
        m.type === 'room_state' &&
        m.state.slots.some((s) => s.playerNum === 0 && s.claimedByMemberId !== null),
    );
    ws.send(JSON.stringify({ type: 'start_match' }));
    await waitNextMessage(
      ws,
      (m) => m.type === 'match_status' && m.status === 'WAITING_FOR_CLIENTS',
    );
    expect(activeMatchState).toBe(true);

    // Creating a room while match is active -> 409 Conflict
    const conflictRes = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': 'super-host-secret',
      },
      body: JSON.stringify({
        replayUrl: 'https://api.bar-rts.com/replays/3.sdfz',
        passcode: 'secret789',
      }),
    });
    expect(conflictRes.status).toBe(409);

    // Host stops match -> status becomes STOPPED, and room can then be replaced
    const stoppedPromise = waitNextMessage(
      ws,
      (m) => m.type === 'match_status' && m.status === 'STOPPED',
    );
    ws.send(JSON.stringify({ type: 'stop_match' }));
    await stoppedPromise;
    expect(activeMatchState).toBe(false);

    // Host secret in JSON body is also accepted, and replaces STOPPED room
    const replaceStoppedRes = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        hostSecret: 'super-host-secret',
        replayUrl: 'https://api.bar-rts.com/replays/4.sdfz',
        passcode: 'secret000',
      }),
    });
    expect(replaceStoppedRes.status).toBe(201);

    // Corrupt .sdfz upload -> 400
    const badForm = new FormData();
    badForm.append(
      'replay',
      new Blob([Buffer.from('not-a-gzip-replay')]),
      'corrupt.sdfz',
    );
    badForm.append('passcode', 'secret123');
    const badUploadRes = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: { 'x-host-secret': 'super-host-secret' },
      body: badForm,
    });
    expect(badUploadRes.status).toBe(400);

    // Oversized multipart upload (> maxUploadBytes = 1 MB) -> 413
    const bigForm = new FormData();
    bigForm.append(
      'replay',
      new Blob([Buffer.alloc(1024 * 1024 + 64, 0)]),
      'too-big.sdfz',
    );
    bigForm.append('passcode', 'secret123');
    const bigUploadRes = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: { 'x-host-secret': 'super-host-secret' },
      body: bigForm,
    });
    expect(bigUploadRes.status).toBe(413);
  });

  it('enforces room passcode on join, sanitizes displayName, protects launch passwords, and handles concurrent claim_slot atomically', async () => {
    const sdfz = buildMultiPlayerSdfz({
      playersPerAllyTeam: 2,
      resignPlayerNum: 3,
      resignAtFrame: 100,
    });
    const { app, baseUrl, wsBaseUrl } = await startTestApp({ demoForUrl: sdfz });
    cleanups.push(() => app.close());

    const createRes = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': 'super-host-secret',
      },
      body: JSON.stringify({
        replayUrl: 'https://api.bar-rts.com/replays/game.sdfz',
        passcode: 'bar-friends',
        targetFrame: 200,
      }),
    });
    expect(createRes.status).toBe(201);
    const { roomId, hostToken } = (await createRes.json()) as {
      roomId: string;
      hostToken: string;
    };

    // Wrong passcode -> 401
    const badJoin = await fetch(`${baseUrl}/api/rooms/${roomId}/join`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ passcode: 'nope', displayName: 'Alice' }),
    });
    expect(badJoin.status).toBe(401);

    // Empty / punctuation-only displayName -> 400
    const badName = await fetch(`${baseUrl}/api/rooms/${roomId}/join`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ passcode: 'bar-friends', displayName: ';\n{}\r' }),
    });
    expect(badName.status).toBe(400);

    // Two friends join
    const aliceRes = await fetch(`${baseUrl}/api/rooms/${roomId}/join`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        passcode: 'bar-friends',
        displayName: 'Alice\n{HostIP=evil};',
      }),
    });
    expect(aliceRes.status).toBe(200);
    const alice = (await aliceRes.json()) as {
      memberId: string;
      joinToken: string;
      state: RoomState;
    };
    // Sanitized name must contain no newlines, braces, or semicolons
    const aliceMember = alice.state.members.find(
      (m) => m.memberId === alice.memberId,
    )!;
    expect(aliceMember.displayName).not.toMatch(/[\r\n{};]/);
    expect(aliceMember.displayName.length).toBeGreaterThan(0);

    const bobRes = await fetch(`${baseUrl}/api/rooms/${roomId}/join`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ passcode: 'bar-friends', displayName: 'Bob' }),
    });
    expect(bobRes.status).toBe(200);
    const bob = (await bobRes.json()) as {
      memberId: string;
      joinToken: string;
    };

    // GET /launch with invalid token -> 401
    const badLaunch = await fetch(
      `${baseUrl}/api/rooms/${roomId}/launch?token=invalid-token`,
    );
    expect(badLaunch.status).toBe(401);

    // GET /launch before claiming a slot -> 409
    const unclaimedLaunch = await fetch(
      `${baseUrl}/api/rooms/${roomId}/launch?token=${alice.joinToken}`,
    );
    expect(unclaimedLaunch.status).toBe(409);

    // Invalid WS token rejected on upgrade
    await expect(
      connectWs(`${wsBaseUrl}/ws?room=${roomId}&token=bad-token`),
    ).rejects.toBeTruthy();

    // Connect Alice, Bob, and Host via WS
    const aliceWs = await connectWs(
      `${wsBaseUrl}/ws?room=${roomId}&token=${alice.joinToken}`,
    );
    const bobWs = await connectWs(
      `${wsBaseUrl}/ws?room=${roomId}&token=${bob.joinToken}`,
    );
    const hostWs = await connectWs(
      `${wsBaseUrl}/ws?room=${roomId}&token=${hostToken}`,
    );
    cleanups.push(async () => {
      aliceWs.ws.close();
      bobWs.ws.close();
      hostWs.ws.close();
    });

    const initialAliceState = await aliceWs.waitForMessage(
      (m) => m.type === 'room_state',
    );
    expect(initialAliceState.type).toBe('room_state');
    // RoomState never leaks passwords
    expect(JSON.stringify(initialAliceState)).not.toContain('myPasswd');
    expect(JSON.stringify(initialAliceState)).not.toContain('password');

    // Concurrent claim_slot race on playerNum 0: exactly 1 wins, 1 receives error
    const aliceOutcome = waitNextMessage(
      aliceWs.ws,
      (m) =>
        m.type === 'error' ||
        (m.type === 'room_state' &&
          m.state.slots.some(
            (s) => s.playerNum === 0 && s.claimedByMemberId === alice.memberId,
          )),
    );
    const bobOutcome = waitNextMessage(
      bobWs.ws,
      (m) =>
        m.type === 'error' ||
        (m.type === 'room_state' &&
          m.state.slots.some(
            (s) => s.playerNum === 0 && s.claimedByMemberId === bob.memberId,
          )),
    );

    aliceWs.ws.send(JSON.stringify({ type: 'claim_slot', playerNum: 0 }));
    bobWs.ws.send(JSON.stringify({ type: 'claim_slot', playerNum: 0 }));

    const [resA, resB] = await Promise.all([aliceOutcome, bobOutcome]);
    const winner = resA.type === 'room_state' ? alice : bob;
    const loserMsg = resA.type === 'error' ? resA : resB;
    const winnerMsg = resA.type === 'room_state' ? resA : resB;
    expect(winnerMsg.type).toBe('room_state');
    expect(loserMsg.type).toBe('error');
    if (loserMsg.type === 'error') {
      expect(loserMsg.code).toBe('SLOT_ALREADY_CLAIMED');
    }

    // Cannot claim resigned slot (playerNum 3 resigned at frame 100 < targetFrame 200)
    const resignErrPromise = waitNextMessage(
      bobWs.ws,
      (m) => m.type === 'error',
    );
    bobWs.ws.send(JSON.stringify({ type: 'claim_slot', playerNum: 3 }));
    const resignErr = await resignErrPromise;
    expect(resignErr.type).toBe('error');

    // Can claim spectator slot (playerNum 4)
    const specStatePromise = waitNextMessage(
      bobWs.ws,
      (m) =>
        m.type === 'room_state' &&
        m.state.slots.some(
          (s) =>
            s.playerNum === 4 &&
            s.mode === 'spectator' &&
            s.claimedByMemberId === bob.memberId,
        ),
    );
    bobWs.ws.send(JSON.stringify({ type: 'claim_slot', playerNum: 4 }));
    await specStatePromise;

    // Non-host cannot set_timestamp or set_slot_mode
    const nonHostErrPromise = waitNextMessage(
      aliceWs.ws,
      (m) => m.type === 'error',
    );
    aliceWs.ws.send(
      JSON.stringify({ type: 'set_timestamp', targetFrame: 50 }),
    );
    const nonHostErr = await nonHostErrPromise;
    expect(nonHostErr.type === 'error' && nonHostErr.code).toBe('FORBIDDEN');

    // Launch payload works for winner with exact contract and non-empty unique password
    const launchRes = await fetch(
      `${baseUrl}/api/rooms/${roomId}/launch?token=${winner.joinToken}`,
    );
    expect(launchRes.status).toBe(200);
    const payload = (await launchRes.json()) as LaunchPayload;
    expect(payload).toMatchObject({
      engineVersion: '2026.09.03',
      gameType: 'Beyond All Reason test-32279-1d0dc3b',
      mapName: 'Kings Assault v1.3',
      hostIp: '203.0.113.10',
      hostPort: 8452,
    });
    expect(payload.myPlayerName.length).toBeGreaterThan(0);
    expect(payload.myPasswd.length).toBeGreaterThanOrEqual(16);

    // Host moves timestamp before resign (frame 50) -> slot 3 becomes active
    const tsPromise = waitNextMessage(
      hostWs.ws,
      (m) =>
        m.type === 'room_state' &&
        m.state.targetFrame === 50 &&
        m.state.slots.find((s) => s.playerNum === 3)?.originalStatus ===
          'active',
    );
    hostWs.ws.send(JSON.stringify({ type: 'set_timestamp', targetFrame: 50 }));
    await tsPromise;

    // GET /api/rooms/:id requires valid token
    const unauthRoomGet = await fetch(`${baseUrl}/api/rooms/${roomId}`);
    expect(unauthRoomGet.status).toBe(401);
    const authRoomGet = await fetch(
      `${baseUrl}/api/rooms/${roomId}?token=${bob.joinToken}`,
    );
    expect(authRoomGet.status).toBe(200);

    // Bob switches claim to slot 3 (now active at frame 50) and marks ready
    const bobClaim3 = waitNextMessage(
      bobWs.ws,
      (m) =>
        m.type === 'room_state' &&
        m.state.slots.some(
          (s) => s.playerNum === 3 && s.claimedByMemberId === bob.memberId,
        ),
    );
    bobWs.ws.send(JSON.stringify({ type: 'claim_slot', playerNum: 3 }));
    await bobClaim3;

    const bobReady = waitNextMessage(
      bobWs.ws,
      (m) =>
        m.type === 'room_state' &&
        m.state.members.some(
          (mem) => mem.memberId === bob.memberId && mem.ready === true,
        ),
    );
    bobWs.ws.send(JSON.stringify({ type: 'set_ready', ready: true }));
    await bobReady;

    // Host moves timestamp past resign (frame 200) -> slot 3 becomes resigned and Bob's claim is cleared
    const tsResignPromise = waitNextMessage(
      bobWs.ws,
      (m) =>
        m.type === 'room_state' &&
        m.state.targetFrame === 200 &&
        m.state.slots.find((s) => s.playerNum === 3)?.originalStatus ===
          'resigned' &&
        m.state.slots.find((s) => s.playerNum === 3)?.claimedByMemberId ===
          null &&
        m.state.members.find((mem) => mem.memberId === bob.memberId)
          ?.claimedPlayerNum === null,
    );
    hostWs.ws.send(JSON.stringify({ type: 'set_timestamp', targetFrame: 200 }));
    await tsResignPromise;

    // Host sets slot 1 to AI mode, then back to unclaimed; winner unclaims slot 0
    const aiModePromise = waitNextMessage(
      hostWs.ws,
      (m) =>
        m.type === 'room_state' &&
        m.state.slots.some(
          (s) =>
            s.playerNum === 1 &&
            s.mode === 'ai' &&
            s.aiShortName === 'BARb',
        ),
    );
    hostWs.ws.send(
      JSON.stringify({
        type: 'set_slot_mode',
        playerNum: 1,
        mode: 'ai',
        aiShortName: 'BARb',
      }),
    );
    await aiModePromise;

    const winnerWs = winner.memberId === alice.memberId ? aliceWs.ws : bobWs.ws;
    const unclaimPromise = waitNextMessage(
      winnerWs,
      (m) =>
        m.type === 'room_state' &&
        m.state.slots.some(
          (s) =>
            s.playerNum === 0 &&
            s.mode === 'unclaimed' &&
            s.claimedByMemberId === null,
        ),
    );
    winnerWs.send(JSON.stringify({ type: 'unclaim_slot' }));
    await unclaimPromise;
  });

  it('builds ResumeConfigJson with non-colliding aiWorkers playerNums (> maxPlayerNumSeen) sharded per allyTeam at maxAIsPerWorker=4', async () => {
    // 6 players per allyTeam (12 total: 0..5 allyTeam 0, 6..11 allyTeam 1)
    // plus orig spec playerNum 12 + mid-game dynamic spec playerNum 15 => maxPlayerNumSeen = 15
    const sdfz = buildMultiPlayerSdfz({
      playersPerAllyTeam: 6,
      withMidgameSpec: true,
    });
    const parsed = await parseSdfzBuffer(sdfz);
    expect(parsed.summary.maxPlayerNumSeen).toBe(15);

    const mgr = new RoomManager();
    const { roomId, hostToken } = mgr.createRoom({
      parsedReplay: parsed,
      demoBuffer: sdfz,
      passcode: 'testpass',
      targetFrame: 200,
      hostPort: 9001,
      maxAIsPerWorker: 4,
    });

    const hostAuth = mgr.authenticateMember(roomId, hostToken)!;
    // Host claims playerNum 0 (allyTeam 0)
    mgr.claimSlot(roomId, hostAuth.memberId, 0);

    // Set remaining 5 teams on allyTeam 0 (1..5) and all 6 teams on allyTeam 1 (6..11) to AI
    for (let p = 1; p <= 11; p++) {
      mgr.setSlotMode(roomId, hostAuth.memberId, p, 'ai', 'BARb', 'stable');
    }

    const cfg = mgr.buildResumeConfig(roomId);
    expect(cfg.hostPort).toBe(9001);
    expect(cfg.slots.find((s) => s.playerNum === 0)?.role).toBe('human');
    expect(cfg.slots.find((s) => s.playerNum === 0)?.password).toBeTruthy();

    // Unclaimed original spectator (playerNum 12) has no password
    const origSpecSlot = cfg.slots.find((s) => s.playerNum === 12);
    expect(origSpecSlot?.role).toBe('spectator');
    expect(origSpecSlot?.password).toBeUndefined();

    // 5 AI teams on allyTeam 0 -> 2 workers (4 + 1)
    // 6 AI teams on allyTeam 1 -> 2 workers (4 + 2)
    // Total = 4 workers, never mixing allyTeams!
    expect(cfg.aiWorkers).toHaveLength(4);

    const workers = cfg.aiWorkers!;
    const seenWorkerPlayerNums = new Set<number>();
    const seenPasswords = new Set<string>(
      cfg.slots.map((s) => s.password).filter((p): p is string => Boolean(p)),
    );

    const slotAllyByTeam = new Map<number, number | null>(
      parsed.summary.teams.map((t) => [t.teamId, t.allyTeamId]),
    );

    for (let i = 0; i < workers.length; i++) {
      const w = workers[i];
      expect(w.workerIndex).toBe(i);
      expect(w.playerNum).toBeGreaterThan(parsed.summary.maxPlayerNumSeen);
      expect(seenWorkerPlayerNums.has(w.playerNum)).toBe(false);
      seenWorkerPlayerNums.add(w.playerNum);

      expect(w.password.length).toBeGreaterThanOrEqual(16);
      expect(seenPasswords.has(w.password)).toBe(false);
      seenPasswords.add(w.password);

      expect(w.assignedTeams.length).toBeGreaterThanOrEqual(1);
      expect(w.assignedTeams.length).toBeLessThanOrEqual(4);

      const allyTeamsInWorker = new Set(
        w.assignedTeams.map((t) => slotAllyByTeam.get(t)),
      );
      expect(allyTeamsInWorker.size).toBe(1);
    }

    const allAssignedTeams = workers
      .flatMap((w) => w.assignedTeams)
      .sort((a, b) => a - b);
    expect(allAssignedTeams).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  });

  it('serves static files and SPA fallback when staticDir exists without crashing Express 5', async () => {
    const tmpStatic = fs.mkdtempSync(path.join(os.tmpdir(), 'within-reason-static-'));
    cleanups.push(async () => {
      fs.rmSync(tmpStatic, { recursive: true, force: true });
    });

    fs.mkdirSync(path.join(tmpStatic, 'assets'), { recursive: true });
    fs.writeFileSync(
      path.join(tmpStatic, 'index.html'),
      '<!doctype html><html><body>Within Reason UI</body></html>',
      'utf8',
    );
    fs.writeFileSync(
      path.join(tmpStatic, 'assets', 'app.js'),
      'console.log("within-reason");',
      'utf8',
    );

    const { app, baseUrl } = await startTestApp({ staticDir: tmpStatic });
    cleanups.push(() => app.close());

    const rootRes = await fetch(`${baseUrl}/`);
    expect(rootRes.status).toBe(200);
    expect(await rootRes.text()).toContain('Within Reason UI');

    const assetRes = await fetch(`${baseUrl}/assets/app.js`);
    expect(assetRes.status).toBe(200);
    expect(await assetRes.text()).toContain('console.log("within-reason")');

    const spaRes = await fetch(`${baseUrl}/rooms/some-room-id`);
    expect(spaRes.status).toBe(200);
    expect(await spaRes.text()).toContain('Within Reason UI');

    const apiMissingRes = await fetch(`${baseUrl}/api/nonexistent`);
    expect(apiMissingRes.status).toBe(404);
  });

  it('clears member claim, ready state, and slot password when a claimed spectator transitions to active on setTimestamp', async () => {
    const sdfz = buildMultiPlayerSdfz({
      playersPerAllyTeam: 2,
      specJoinTeamAtFrame: 120,
    });
    const { app, baseUrl } = await startTestApp({ demoForUrl: sdfz });
    cleanups.push(() => app.close());

    const createRes = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': 'super-host-secret',
      },
      body: JSON.stringify({
        replayUrl: 'https://api.bar-rts.com/replays/spec-join.sdfz',
        passcode: 'pass',
        targetFrame: 50,
      }),
    });
    expect(createRes.status).toBe(201);
    const { roomId, hostToken } = (await createRes.json()) as {
      roomId: string;
      hostToken: string;
    };

    const joinRes = await fetch(`${baseUrl}/api/rooms/${roomId}/join`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ passcode: 'pass', displayName: 'SpecPlayer' }),
    });
    expect(joinRes.status).toBe(200);
    const joiner = (await joinRes.json()) as {
      memberId: string;
      joinToken: string;
    };

    const hostAuth = app.roomManager.authenticateMember(roomId, hostToken)!;

    // At frame 50, playerNum 4 is a spectator -> joiner claims it and marks ready
    const claimedState = app.roomManager.claimSlot(roomId, joiner.memberId, 4);
    expect(claimedState.slots.find((s) => s.playerNum === 4)?.mode).toBe(
      'spectator',
    );
    app.roomManager.setReady(roomId, joiner.memberId, true);

    const launchBefore = await fetch(
      `${baseUrl}/api/rooms/${roomId}/launch?token=${joiner.joinToken}`,
    );
    expect(launchBefore.status).toBe(200);

    // Move timestamp to frame 200 -> playerNum 4 joined team 1 at frame 120, becoming active
    const updatedState = app.roomManager.setTimestamp(
      roomId,
      hostAuth.memberId,
      200,
    );
    const slot4 = updatedState.slots.find((s) => s.playerNum === 4)!;
    expect(slot4.originalStatus).toBe('active');
    expect(slot4.mode).toBe('unclaimed');
    expect(slot4.claimedByMemberId).toBeNull();
    expect(slot4.claimedByName).toBeNull();

    const member = updatedState.members.find(
      (m) => m.memberId === joiner.memberId,
    )!;
    expect(member.claimedPlayerNum).toBeNull();
    expect(member.ready).toBe(false);

    // Old slot password was cleared too -> launch returns 409 NO_SLOT_CLAIMED
    const launchAfter = await fetch(
      `${baseUrl}/api/rooms/${roomId}/launch?token=${joiner.joinToken}`,
    );
    expect(launchAfter.status).toBe(409);
  });

  it('returns HTTP 413 PAYLOAD_TOO_LARGE for oversized JSON bodies and 400 INVALID_MESSAGE for malformed WS set_slot_mode payloads', async () => {
    const { app, baseUrl, wsBaseUrl } = await startTestApp();
    cleanups.push(() => app.close());

    // Oversized JSON (> 1mb express.json limit) -> 413 PAYLOAD_TOO_LARGE
    const hugeBody = JSON.stringify({
      hostSecret: 'super-host-secret',
      replayUrl: 'https://api.bar-rts.com/replays/big.sdfz',
      passcode: 'x'.repeat(1024 * 1024 + 1024),
    });
    const tooLargeRes = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': 'super-host-secret',
      },
      body: hugeBody,
    });
    expect(tooLargeRes.status).toBe(413);
    const tooLargeJson = (await tooLargeRes.json()) as { error: string };
    expect(tooLargeJson.error).toBe('PAYLOAD_TOO_LARGE');

    // Create a valid room and connect host WS to test set_slot_mode runtime validation
    const createRes = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': 'super-host-secret',
      },
      body: JSON.stringify({
        replayUrl: 'https://api.bar-rts.com/replays/ws-val.sdfz',
        passcode: 'roompass',
      }),
    });
    expect(createRes.status).toBe(201);
    const { roomId, hostToken } = (await createRes.json()) as {
      roomId: string;
      hostToken: string;
    };

    const { ws, waitForMessage } = await connectWs(
      `${wsBaseUrl}/ws?room=${roomId}&token=${hostToken}`,
    );
    cleanups.push(async () => ws.close());
    await waitForMessage((m) => m.type === 'room_state');

    const badPayloads = [
      { type: 'set_slot_mode', playerNum: 0, mode: 'ai', aiShortName: 123 },
      { type: 'set_slot_mode', playerNum: 0, mode: 'ai', aiVersion: ['v1'] },
      { type: 'set_slot_mode', playerNum: 0, mode: 'ai', aiOptions: 'not-obj' },
      { type: 'set_slot_mode', playerNum: 0, mode: 'ai', aiOptions: ['bad'] },
      {
        type: 'set_slot_mode',
        playerNum: 0,
        mode: 'ai',
        aiOptions: { difficulty: 5 },
      },
      {
        type: 'set_slot_mode',
        playerNum: 0,
        mode: 'ai',
        aiShortName: 'BARb\nHostIP=1.2.3.4;',
      },
      {
        type: 'set_slot_mode',
        playerNum: 0,
        mode: 'ai',
        aiVersion: '1.0{bad}',
      },
      {
        type: 'set_slot_mode',
        playerNum: 0,
        mode: 'ai',
        aiOptions: { 'key=bad': 'ok' },
      },
      {
        type: 'set_slot_mode',
        playerNum: 0,
        mode: 'ai',
        aiOptions: { difficulty: 'hard[1]' },
      },
    ];

    for (const payload of badPayloads) {
      const errPromise = waitNextMessage(ws, (m) => m.type === 'error');
      ws.send(JSON.stringify(payload));
      const errMsg = await errPromise;
      expect(errMsg.type).toBe('error');
      if (errMsg.type === 'error') {
        expect(errMsg.code).toBe('INVALID_MESSAGE');
      }
    }
  });

  it('guards co-op same-teamId in buildResumeConfig so an AI worker is never attached to a human-claimed teamId', async () => {
    // Build a 3-player replay where player 0 and player 1 share teamId=0 (co-op),
    // and player 2 has teamId=1 (enemy).
    const scriptText = [
      '[GAME]',
      '{',
      '  Mapname=Kings Assault v1.3;',
      '  Gametype=Beyond All Reason test-32279-1d0dc3b;',
      '  StartPosType=2;',
      '  NumPlayers=3;',
      '  NumTeams=2;',
      '  NumAllyTeams=2;',
      '  [PLAYER0] { Name=CoopHuman; Spectator=0; Team=0; }',
      '  [PLAYER1] { Name=CoopMate; Spectator=0; Team=0; }',
      '  [PLAYER2] { Name=Enemy; Spectator=0; Team=1; }',
      '  [TEAM0] { TeamLeader=0; AllyTeam=0; }',
      '  [TEAM1] { TeamLeader=2; AllyTeam=1; }',
      '  [ALLYTEAM0] { NumAllies=0; }',
      '  [ALLYTEAM1] { NumAllies=0; }',
      '}',
    ].join('\n');
    const scriptBuf = Buffer.from(scriptText, 'utf8');
    const packets: Array<{ modGameTime: number; payload: Buffer }> = [
      { modGameTime: 10, payload: makeKeyframe(0) },
    ];
    for (let f = 1; f <= 20; f++) {
      packets.push({ modGameTime: 10 + f / 30, payload: makeNewframe() });
    }
    const streamChunks: Buffer[] = [];
    for (const pkt of packets) {
      const ch = Buffer.alloc(8);
      ch.writeFloatLE(pkt.modGameTime, 0);
      ch.writeUInt32LE(pkt.payload.length, 4);
      streamChunks.push(ch, pkt.payload);
    }
    const streamBuf = Buffer.concat(streamChunks);
    const header = Buffer.alloc(HEADER_SIZE, 0);
    header.write(DEMO_MAGIC, 0, 16, 'ascii');
    header.writeInt32LE(5, 16);
    header.writeInt32LE(HEADER_SIZE, 20);
    header.write('2026.09.03', 24, 255, 'utf8');
    header.writeInt32LE(scriptBuf.length, 304);
    header.writeInt32LE(streamBuf.length, 308);
    header.writeInt32LE(10, 312);
    header.writeInt32LE(12, 316);
    header.writeInt32LE(3, 320);

    const coopSdfz = zlib.gzipSync(Buffer.concat([header, scriptBuf, streamBuf]));
    const parsed = await parseSdfzBuffer(coopSdfz);

    const mgr = new RoomManager();
    const { roomId, hostToken } = mgr.createRoom({
      parsedReplay: parsed,
      demoBuffer: coopSdfz,
      passcode: 'coop-pass',
      targetFrame: 10,
    });
    const hostAuth = mgr.authenticateMember(roomId, hostToken)!;

    // Host claims playerNum 0 (teamId=0). Co-op mate playerNum 1 (teamId=0) is set to AI,
    // and enemy playerNum 2 (teamId=1) is also set to AI.
    mgr.claimSlot(roomId, hostAuth.memberId, 0);
    mgr.setSlotMode(roomId, hostAuth.memberId, 1, 'ai', 'BARb');
    mgr.setSlotMode(roomId, hostAuth.memberId, 2, 'ai', 'BARb');

    const cfg = mgr.buildResumeConfig(roomId);
    const assignedTeams = (cfg.aiWorkers ?? []).flatMap((w) => w.assignedTeams);
    expect(assignedTeams).toEqual([1]);
    expect(assignedTeams).not.toContain(0);
    expect(cfg.slots.find((s) => s.playerNum === 0)?.role).toBe('human');
    expect(cfg.slots.find((s) => s.playerNum === 1)?.role).toBe('unclaimed');
    expect(cfg.slots.find((s) => s.playerNum === 2)?.role).toBe('ai');
  });

  it('lists local BAR replays with host secret, creates rooms read-only from localReplayFile, and rejects path traversal', async () => {
    const tmpBarDir = fs.mkdtempSync(path.join(os.tmpdir(), 'within-reason-bar-'));
    cleanups.push(async () => {
      fs.rmSync(tmpBarDir, { recursive: true, force: true });
    });

    const { app, baseUrl } = await startTestApp({ barDataDir: tmpBarDir });
    cleanups.push(() => app.close());

    // Missing / invalid host secret -> 401
    const unauthMissing = await fetch(`${baseUrl}/api/local-replays`);
    expect(unauthMissing.status).toBe(401);
    const unauthWrong = await fetch(`${baseUrl}/api/local-replays`, {
      headers: { 'x-host-secret': 'wrong-secret' },
    });
    expect(unauthWrong.status).toBe(401);

    // Gracefully returns [] when demos/ doesn't exist
    const missingDemosRes = await fetch(`${baseUrl}/api/local-replays`, {
      headers: { 'x-host-secret': 'super-host-secret' },
    });
    expect(missingDemosRes.status).toBe(200);
    expect(await missingDemosRes.json()).toEqual({ replays: [] });

    // Populate demos/ with two .sdfz files, a non-sdfz file, and a subdirectory
    const demosDir = path.join(tmpBarDir, 'demos');
    fs.mkdirSync(path.join(demosDir, 'subdir'), { recursive: true });
    const olderSdfz = buildMultiPlayerSdfz({ playersPerAllyTeam: 2 });
    const newerSdfz = buildMultiPlayerSdfz({ playersPerAllyTeam: 3 });

    const olderPath = path.join(demosDir, '2026-12-01_old_game.sdfz');
    const newerPath = path.join(demosDir, '2026-12-17_new_game.sdfz');
    fs.writeFileSync(olderPath, olderSdfz);
    fs.writeFileSync(newerPath, newerSdfz);
    fs.writeFileSync(path.join(demosDir, 'notes.txt'), 'not a replay');
    fs.writeFileSync(
      path.join(demosDir, 'subdir', 'nested.sdfz'),
      olderSdfz,
    );
    fs.writeFileSync(path.join(tmpBarDir, 'secret.sdfz'), olderSdfz);

    // Explicit mtime ordering: newerPath > olderPath
    fs.utimesSync(olderPath, new Date(1_700_000_000_000), new Date(1_700_000_000_000));
    fs.utimesSync(newerPath, new Date(1_700_000_500_000), new Date(1_700_000_500_000));

    const listRes = await fetch(`${baseUrl}/api/local-replays`, {
      headers: { 'x-host-secret': 'super-host-secret' },
    });
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as { replays: LocalReplayEntry[] };
    expect(listBody.replays).toHaveLength(2);
    expect(listBody.replays[0].fileName).toBe('2026-12-17_new_game.sdfz');
    expect(listBody.replays[0].sizeBytes).toBe(newerSdfz.length);
    expect(listBody.replays[1].fileName).toBe('2026-12-01_old_game.sdfz');
    expect(listBody.replays[1].sizeBytes).toBe(olderSdfz.length);

    // Path traversal & invalid filenames rejected with 400 INVALID_REPLAY_FILE
    for (const badName of [
      '../secret.sdfz',
      'subdir/nested.sdfz',
      'subdir\\nested.sdfz',
      'notdemo.txt',
      'bad\0.sdfz',
      '..sdfz',
      '',
    ]) {
      const badRes = await fetch(`${baseUrl}/api/rooms`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-host-secret': 'super-host-secret',
        },
        body: JSON.stringify({
          localReplayFile: badName,
          passcode: 'roompass',
        }),
      });
      expect(badRes.status).toBe(400);
      const errJson = (await badRes.json()) as { error: string };
      expect(errJson.error).toBe('INVALID_REPLAY_FILE');
    }

    // Valid localReplayFile creates room and keeps demos/ untouched
    const createRes = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': 'super-host-secret',
      },
      body: JSON.stringify({
        localReplayFile: '2026-12-17_new_game.sdfz',
        passcode: 'localpass',
        targetFrame: 100,
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      roomId: string;
      state: RoomState;
    };
    expect(created.roomId).toBeTruthy();
    expect(created.state.targetFrame).toBe(100);
    expect(created.state.replay).not.toBeNull();
    expect(created.state.replay!.players.length).toBe(7); // 3v3 + 1 spec
    expect(fs.readFileSync(newerPath).equals(newerSdfz)).toBe(true);
  });

  it('serves only the 2 allowlisted launcher binaries via GET /downloads/:filename and returns 404 otherwise', async () => {
    const tmpStatic = fs.mkdtempSync(path.join(os.tmpdir(), 'within-reason-dl-static-'));
    const tmpDist = fs.mkdtempSync(path.join(os.tmpdir(), 'within-reason-dl-dist-'));
    cleanups.push(async () => {
      fs.rmSync(tmpStatic, { recursive: true, force: true });
      fs.rmSync(tmpDist, { recursive: true, force: true });
    });

    fs.writeFileSync(
      path.join(tmpStatic, 'index.html'),
      '<!doctype html><html><body>SPA</body></html>',
      'utf8',
    );

    const { app, baseUrl } = await startTestApp({
      staticDir: tmpStatic,
      launcherDistDir: tmpDist,
    });
    cleanups.push(() => app.close());

    const hostHeaders = { 'x-host-secret': 'super-host-secret' };

    // Unauthenticated download request is blocked with 401
    const unauthDl = await fetch(
      `${baseUrl}/downloads/within-reason-launcher-windows-amd64.exe`,
    );
    expect(unauthDl.status).toBe(401);

    // When binaries haven't been built yet (authenticated) -> clean 404
    const unbuiltWin = await fetch(
      `${baseUrl}/downloads/within-reason-launcher-windows-amd64.exe`,
      { headers: hostHeaders },
    );
    expect(unbuiltWin.status).toBe(404);

    // Write the 2 allowlisted binaries + an unallowed file
    const winBytes = Buffer.from('MZ-fake-windows-launcher');
    const linuxBytes = Buffer.from('\x7fELF-fake-linux-launcher');
    fs.writeFileSync(
      path.join(tmpDist, 'within-reason-launcher-windows-amd64.exe'),
      winBytes,
    );
    fs.writeFileSync(
      path.join(tmpDist, 'within-reason-launcher-linux-amd64'),
      linuxBytes,
    );
    fs.writeFileSync(path.join(tmpDist, 'other.exe'), 'nope');

    const winRes = await fetch(
      `${baseUrl}/downloads/within-reason-launcher-windows-amd64.exe`,
      { headers: hostHeaders },
    );
    expect(winRes.status).toBe(200);
    expect(winRes.headers.get('content-disposition')).toBe(
      'attachment; filename="within-reason-launcher-windows-amd64.exe"',
    );
    expect(winRes.headers.get('content-type')).toContain(
      'application/octet-stream',
    );
    expect(Buffer.from(await winRes.arrayBuffer()).equals(winBytes)).toBe(true);

    const linuxRes = await fetch(
      `${baseUrl}/downloads/within-reason-launcher-linux-amd64`,
      { headers: hostHeaders },
    );
    expect(linuxRes.status).toBe(200);
    expect(linuxRes.headers.get('content-disposition')).toBe(
      'attachment; filename="within-reason-launcher-linux-amd64"',
    );
    expect(linuxRes.headers.get('content-type')).toContain(
      'application/octet-stream',
    );
    expect(Buffer.from(await linuxRes.arrayBuffer()).equals(linuxBytes)).toBe(
      true,
    );

    // Non-allowlisted / traversal paths return 404 (not 200 SPA fallback)
    for (const badUrl of [
      `${baseUrl}/downloads/other.exe`,
      `${baseUrl}/downloads/..%2Fpackage.json`,
      `${baseUrl}/downloads/sub/within-reason-launcher-linux-amd64`,
      `${baseUrl}/downloads/within-reason-launcher-darwin-amd64`,
    ]) {
      const badRes = await fetch(badUrl, { headers: hostHeaders });
      expect(badRes.status).toBe(404);
    }

    // Raw unnormalized /downloads/../package.json also returns 404
    const rawTraversalStatus = await new Promise<number>((resolve, reject) => {
      const parsed = new URL(baseUrl);
      const req = http.request(
        {
          hostname: parsed.hostname,
          port: Number(parsed.port),
          path: '/downloads/../package.json',
          method: 'GET',
        },
        (res) => {
          res.resume();
          resolve(res.statusCode ?? 0);
        },
      );
      req.on('error', reject);
      req.end();
    });
    expect(rawTraversalStatus).toBe(404);
  });

  it('serves GET /api/rooms/:id/preview and /minimap with auth, caches responses, and handles offline fallback & security checks cleanly', async () => {
    const fakeJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
    let metadataFetchCount = 0;
    let minimapFetchCount = 0;

    const mockFetch: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('live_maps.validated.json')) {
        metadataFetchCount += 1;
        return new Response(
          JSON.stringify([
            {
              springName: 'Kings Assault v1.3',
              fileName: 'kings_assault_v1.3.sd7',
              width: 20,
              height: 16,
            },
            {
              springName: 'Evil Traversal Map',
              fileName: '../etc/passwd',
            },
          ]),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.endsWith('/kings_assault_v1.3/texture-mq.jpg')) {
        minimapFetchCount += 1;
        return new Response(fakeJpeg, {
          status: 200,
          headers: { 'content-type': 'image/jpeg' },
        });
      }
      return new Response('not found', { status: 404 });
    };

    const { app, baseUrl } = await startTestApp({
      mapMetadataOptions: { fetchImpl: mockFetch },
    });
    cleanups.push(() => app.close());

    const createRes = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': 'super-host-secret',
      },
      body: JSON.stringify({
        replayUrl: 'https://api.bar-rts.com/replays/preview-test.sdfz',
        passcode: 'preview-pass',
      }),
    });
    expect(createRes.status).toBe(201);
    const { roomId, hostToken } = (await createRes.json()) as {
      roomId: string;
      hostToken: string;
    };

    // Without auth -> 401 on both endpoints
    const unauthPreview = await fetch(`${baseUrl}/api/rooms/${roomId}/preview`);
    expect(unauthPreview.status).toBe(401);
    const unauthMinimap = await fetch(`${baseUrl}/api/rooms/${roomId}/minimap`);
    expect(unauthMinimap.status).toBe(401);

    // With Bearer auth -> 200 preview with resolved BAR map dimensions (20*512 x 16*512)
    const previewRes = await fetch(`${baseUrl}/api/rooms/${roomId}/preview`, {
      headers: { Authorization: `Bearer ${hostToken}` },
    });
    expect(previewRes.status).toBe(200);
    const preview = (await previewRes.json()) as ReplayPreviewData;
    expect(preview.mapName).toBe('Kings Assault v1.3');
    expect(preview.mapWidthElmos).toBe(10240);
    expect(preview.mapHeightElmos).toBe(8192);
    expect(preview.hasMinimapImage).toBe(true);
    expect(preview.totalFrames).toBe(301);
    expect(preview.activityBuckets.length).toBeGreaterThanOrEqual(1);

    // Second call hits per-room cache
    const previewRes2 = await fetch(
      `${baseUrl}/api/rooms/${roomId}/preview?token=${hostToken}`,
    );
    expect(previewRes2.status).toBe(200);
    expect(metadataFetchCount).toBe(1);

    // Minimap JPEG served with ?token= auth and cached
    const minimapRes = await fetch(
      `${baseUrl}/api/rooms/${roomId}/minimap?token=${hostToken}`,
    );
    expect(minimapRes.status).toBe(200);
    expect(minimapRes.headers.get('content-type')).toContain('image/jpeg');
    expect(Buffer.from(await minimapRes.arrayBuffer()).equals(fakeJpeg)).toBe(
      true,
    );
    const minimapRes2 = await fetch(`${baseUrl}/api/rooms/${roomId}/minimap`, {
      headers: { Authorization: `Bearer ${hostToken}` },
    });
    expect(minimapRes2.status).toBe(200);
    expect(minimapFetchCount).toBe(1);

    // Offline / unavailable metadata -> preview falls back gracefully and minimap returns 404
    const offline = await startTestApp({
      mapMetadataOptions: {
        fetchImpl: async () => {
          throw new Error('offline');
        },
      },
    });
    cleanups.push(() => offline.app.close());

    const offCreate = await fetch(`${offline.baseUrl}/api/rooms`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': 'super-host-secret',
      },
      body: JSON.stringify({
        replayUrl: 'https://api.bar-rts.com/replays/offline.sdfz',
        passcode: 'offline-pass',
      }),
    });
    expect(offCreate.status).toBe(201);
    const offCreated = (await offCreate.json()) as {
      roomId: string;
      hostToken: string;
    };

    const offPreviewRes = await fetch(
      `${offline.baseUrl}/api/rooms/${offCreated.roomId}/preview?token=${offCreated.hostToken}`,
    );
    expect(offPreviewRes.status).toBe(200);
    const offPreview = (await offPreviewRes.json()) as ReplayPreviewData;
    expect(offPreview.hasMinimapImage).toBe(false);
    expect(offPreview.mapWidthElmos).toBeGreaterThanOrEqual(4096);
    expect(offPreview.mapHeightElmos).toBeGreaterThanOrEqual(4096);

    const offMinimapRes = await fetch(
      `${offline.baseUrl}/api/rooms/${offCreated.roomId}/minimap?token=${offCreated.hostToken}`,
    );
    expect(offMinimapRes.status).toBe(404);

    // Sanitizer rejects path traversal / separators, and resolver rejects oversized >5MB images
    expect(sanitizeMapFileName('../evil')).toBeNull();
    expect(sanitizeMapFileName('a/b')).toBeNull();
    expect(sanitizeMapFileName('a\\b')).toBeNull();
    expect(sanitizeMapFileName('kings_assault_v1.3.sd7')).toBe(
      'kings_assault_v1.3',
    );

    const oversizedResolver = new MapMetadataResolver({
      maxImageBytes: 16,
      fetchImpl: async (input) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.includes('live_maps.validated.json')) {
          return new Response(
            JSON.stringify([
              { springName: 'Big Map', fileName: 'big_map.sd7', width: 16, height: 16 },
            ]),
            { status: 200 },
          );
        }
        return new Response(Buffer.alloc(64, 0xff), {
          status: 200,
          headers: { 'content-type': 'image/jpeg' },
        });
      },
    });
    expect(await oversizedResolver.getMinimapImage('Big Map')).toBeNull();
  });

  it('handles set_all_unclaimed_mode: host bulk-fills unclaimed active slots (skipping resigned/spectator/human/co-op-human teams) and bulk-resets to /take; non-host is rejected', async () => {
    // Build a custom replay with:
    // - playerNum 0 (team 0, ally 0) - active, claimed by host
    // - playerNum 1 (team 0, ally 0) - active, co-op teammate sharing team 0 with human host!
    // - playerNum 2 (team 1, ally 1) - active, unclaimed -> should become AI
    // - playerNum 3 (team 2, ally 1) - resigned at frame 150 -> should stay unclaimed
    // - playerNum 4 (spectator) -> should stay spectator
    const scriptLines = [
      '[GAME]',
      '{',
      '  Mapname=Kings Assault v1.3;',
      '  Gametype=Beyond All Reason test-32279-1d0dc3b;',
      '  StartPosType=2;',
      '  NumPlayers=5;',
      '  NumTeams=3;',
      '  NumAllyTeams=2;',
      '  [PLAYER0] { Name=HostOrig; Spectator=0; Team=0; }',
      '  [PLAYER1] { Name=CoopMate; Spectator=0; Team=0; }',
      '  [PLAYER2] { Name=EnemyA; Spectator=0; Team=1; }',
      '  [PLAYER3] { Name=EnemyResigned; Spectator=0; Team=2; }',
      '  [PLAYER4] { Name=SpecOrig; Spectator=1; Team=0; }',
      '  [TEAM0] { TeamLeader=0; AllyTeam=0; }',
      '  [TEAM1] { TeamLeader=2; AllyTeam=1; }',
      '  [TEAM2] { TeamLeader=3; AllyTeam=1; }',
      '  [ALLYTEAM0] { NumAllies=0; }',
      '  [ALLYTEAM1] { NumAllies=0; }',
      '}',
    ];
    const scriptBuf = Buffer.from(scriptLines.join('\n'), 'utf8');
    const packets: Array<{ modGameTime: number; payload: Buffer }> = [
      { modGameTime: 10, payload: makeKeyframe(0) },
    ];
    for (let f = 1; f <= 300; f++) {
      packets.push({ modGameTime: 10 + f / 30, payload: makeNewframe() });
      if (f === 100) {
        packets.push({ modGameTime: 13, payload: makeTeamResign(3) });
      }
    }
    const chunks: Buffer[] = [];
    for (const pkt of packets) {
      const ch = Buffer.alloc(8);
      ch.writeFloatLE(pkt.modGameTime, 0);
      ch.writeUInt32LE(pkt.payload.length, 4);
      chunks.push(ch, pkt.payload);
    }
    const streamBuf = Buffer.concat(chunks);
    const header = Buffer.alloc(HEADER_SIZE, 0);
    header.write(DEMO_MAGIC, 0, 16, 'ascii');
    header.writeInt32LE(5, 16);
    header.writeInt32LE(HEADER_SIZE, 20);
    header.write('2026.09.03', 24, 255, 'utf8');
    header.writeInt32LE(scriptBuf.length, 304);
    header.writeInt32LE(streamBuf.length, 308);
    header.writeInt32LE(10, 312);
    header.writeInt32LE(12, 316);
    header.writeInt32LE(5, 320);
    const coopSdfz = zlib.gzipSync(Buffer.concat([header, scriptBuf, streamBuf]));

    const { app, baseUrl, wsBaseUrl } = await startTestApp({
      demoForUrl: coopSdfz,
    });
    cleanups.push(() => app.close());

    const createRes = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': 'super-host-secret',
      },
      body: JSON.stringify({
        replayUrl: 'https://api.bar-rts.com/replays/coop-bulk.sdfz',
        passcode: 'bulk-pass',
        targetFrame: 200,
        hostName: 'HostPlayer',
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      roomId: string;
      hostToken: string;
    };

    const joinRes = await fetch(`${baseUrl}/api/rooms/${created.roomId}/join`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        passcode: 'bulk-pass',
        displayName: 'GuestPlayer',
      }),
    });
    expect(joinRes.status).toBe(200);
    const joined = (await joinRes.json()) as { joinToken: string };

    const hostWs = await connectWs(
      `${wsBaseUrl}/ws?room=${created.roomId}&token=${created.hostToken}`,
    );
    const guestWs = await connectWs(
      `${wsBaseUrl}/ws?room=${created.roomId}&token=${joined.joinToken}`,
    );
    cleanups.push(async () => {
      hostWs.ws.close();
      guestWs.ws.close();
    });

    await hostWs.waitForMessage((m) => m.type === 'room_state');
    await guestWs.waitForMessage((m) => m.type === 'room_state');

    // Host claims playerNum 0 (team 0)
    const claimPromise = waitNextMessage(
      hostWs.ws,
      (m) =>
        m.type === 'room_state' &&
        m.state.slots.some((s) => s.playerNum === 0 && s.mode === 'human'),
    );
    hostWs.ws.send(JSON.stringify({ type: 'claim_slot', playerNum: 0 }));
    await claimPromise;

    // Non-host guest cannot use set_all_unclaimed_mode -> FORBIDDEN
    const forbiddenPromise = waitNextMessage(
      guestWs.ws,
      (m) => m.type === 'error' && m.code === 'FORBIDDEN',
    );
    guestWs.ws.send(
      JSON.stringify({
        type: 'set_all_unclaimed_mode',
        mode: 'ai',
        aiShortName: 'BARb',
      }),
    );
    await forbiddenPromise;

    // Invalid aiShortName -> INVALID_MESSAGE
    const invalidAiPromise = waitNextMessage(
      hostWs.ws,
      (m) => m.type === 'error' && m.code === 'INVALID_MESSAGE',
    );
    hostWs.ws.send(
      JSON.stringify({
        type: 'set_all_unclaimed_mode',
        mode: 'ai',
        aiShortName: 'BARb\nEvil=1',
      }),
    );
    await invalidAiPromise;

    // Host bulk-fills all unclaimed eligible slots with BARb AI
    const filledPromise = waitNextMessage(
      hostWs.ws,
      (m) =>
        m.type === 'room_state' &&
        m.state.slots.some((s) => s.playerNum === 2 && s.mode === 'ai'),
    );
    hostWs.ws.send(
      JSON.stringify({
        type: 'set_all_unclaimed_mode',
        mode: 'ai',
        aiShortName: 'BARb',
      }),
    );
    const filledMsg = await filledPromise;
    expect(filledMsg.type).toBe('room_state');
    if (filledMsg.type !== 'room_state') throw new Error('unexpected');

    const slotByNum = new Map(
      filledMsg.state.slots.map((s) => [s.playerNum, s]),
    );
    expect(slotByNum.get(0)?.mode).toBe('human');
    expect(slotByNum.get(1)?.mode).toBe('unclaimed'); // shares team 0 with human host
    expect(slotByNum.get(2)?.mode).toBe('ai');
    expect(slotByNum.get(2)?.aiShortName).toBe('BARb');
    expect(slotByNum.get(3)?.originalStatus).toBe('resigned');
    expect(slotByNum.get(3)?.mode).toBe('unclaimed');
    expect(slotByNum.get(4)?.mode).toBe('spectator');

    // Host resets all AI slots back to /take (unclaimed)
    const clearedPromise = waitNextMessage(
      hostWs.ws,
      (m) =>
        m.type === 'room_state' &&
        m.state.slots.every((s) => s.mode !== 'ai'),
    );
    hostWs.ws.send(
      JSON.stringify({
        type: 'set_all_unclaimed_mode',
        mode: 'unclaimed',
      }),
    );
    const clearedMsg = await clearedPromise;
    if (clearedMsg.type !== 'room_state') throw new Error('unexpected');
    const clearedByNum = new Map(
      clearedMsg.state.slots.map((s) => [s.playerNum, s]),
    );
    expect(clearedByNum.get(0)?.mode).toBe('human');
    expect(clearedByNum.get(2)?.mode).toBe('unclaimed');
    expect(clearedByNum.get(2)?.aiShortName).toBeUndefined();
    expect(clearedByNum.get(4)?.mode).toBe('spectator');
  });

  it('POST /api/rooms/:id/replay replaces the replay in place without disconnecting members', async () => {
    const firstSdfz = buildMultiPlayerSdfz({
      mapName: 'Kings Assault v1.3',
      playersPerAllyTeam: 2,
    });
    const secondSdfz = buildMultiPlayerSdfz({
      mapName: 'Full Metal Plate 1.7',
      playersPerAllyTeam: 1,
    });

    const { app, baseUrl, wsBaseUrl } = await startTestApp({
      demoForUrl: firstSdfz,
    });
    cleanups.push(() => app.close());

    const createForm = new FormData();
    createForm.set(
      'replay',
      new Blob([new Uint8Array(firstSdfz)], { type: 'application/gzip' }),
      'first.sdfz',
    );
    createForm.set('passcode', 'squad42');
    createForm.set('hostName', 'Alex');

    const createRes = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: { 'X-Host-Secret': 'super-host-secret' },
      body: createForm,
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      roomId: string;
      hostToken: string;
      memberId: string;
      state: RoomState;
    };

    const joinRes = await fetch(`${baseUrl}/api/rooms/${created.roomId}/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: 'squad42', displayName: 'PlayerTwo' }),
    });
    expect(joinRes.status).toBe(200);
    const friend = (await joinRes.json()) as {
      memberId: string;
      joinToken: string;
      state: RoomState;
    };

    const hostWs = await connectWs(
      `${wsBaseUrl}/ws?room=${created.roomId}&token=${created.hostToken}`,
    );
    const friendWs = await connectWs(
      `${wsBaseUrl}/ws?room=${created.roomId}&token=${friend.joinToken}`,
    );
    cleanups.push(async () => {
      hostWs.ws.close();
      friendWs.ws.close();
    });
    await hostWs.waitForMessage((m) => m.type === 'room_state');
    await friendWs.waitForMessage((m) => m.type === 'room_state');

    // Friend claims slot 1 and marks ready on the first replay
    const friendClaimed = waitNextMessage(
      friendWs.ws,
      (m) =>
        m.type === 'room_state' &&
        m.state.members.some(
          (mb) => mb.memberId === friend.memberId && mb.claimedPlayerNum === 1,
        ),
    );
    friendWs.ws.send(JSON.stringify({ type: 'claim_slot', playerNum: 1 }));
    await friendClaimed;

    const friendReady = waitNextMessage(
      friendWs.ws,
      (m) =>
        m.type === 'room_state' &&
        m.state.members.some(
          (mb) => mb.memberId === friend.memberId && mb.ready,
        ),
    );
    friendWs.ws.send(JSON.stringify({ type: 'set_ready', ready: true }));
    await friendReady;

    // Non-host without host secret cannot replace replay
    const unauthForm = new FormData();
    unauthForm.set(
      'replay',
      new Blob([new Uint8Array(secondSdfz)], { type: 'application/gzip' }),
      'second.sdfz',
    );
    const unauthRes = await fetch(
      `${baseUrl}/api/rooms/${created.roomId}/replay`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${friend.joinToken}` },
        body: unauthForm,
      },
    );
    expect(unauthRes.status).toBe(401);

    // Host replaces replay -> friend stays connected over WS and receives new map/slots
    const friendReceivedNewReplay = waitNextMessage(
      friendWs.ws,
      (m) =>
        m.type === 'room_state' &&
        m.state.replay?.mapName === 'Full Metal Plate 1.7',
    );
    const replaceForm = new FormData();
    replaceForm.set(
      'replay',
      new Blob([new Uint8Array(secondSdfz)], { type: 'application/gzip' }),
      'second.sdfz',
    );
    const replaceRes = await fetch(
      `${baseUrl}/api/rooms/${created.roomId}/replay`,
      {
        method: 'POST',
        headers: {
          'X-Host-Secret': 'super-host-secret',
          Authorization: `Bearer ${created.hostToken}`,
        },
        body: replaceForm,
      },
    );
    expect(replaceRes.status).toBe(200);
    const replacedBody = (await replaceRes.json()) as { state: RoomState };
    expect(replacedBody.state.roomId).toBe(created.roomId);
    expect(replacedBody.state.replay).not.toBeNull();
    expect(replacedBody.state.replay!.mapName).toBe('Full Metal Plate 1.7');
    expect(replacedBody.state.members).toHaveLength(2);
    expect(
      replacedBody.state.members.every(
        (m) => m.claimedPlayerNum === null && !m.ready,
      ),
    ).toBe(true);

    const wsUpdate = await friendReceivedNewReplay;
    expect(wsUpdate.type).toBe('room_state');
    if (wsUpdate.type !== 'room_state') throw new Error('unexpected');
    expect(wsUpdate.state.replay).not.toBeNull();
    expect(wsUpdate.state.replay!.mapName).toBe('Full Metal Plate 1.7');
    expect(wsUpdate.state.slots.filter((s) => s.mode !== 'spectator')).toHaveLength(2);

    // Friend can immediately claim slot 0 on the new replay using the SAME WS & token
    const reclaimedPromise = waitNextMessage(
      hostWs.ws,
      (m) =>
        m.type === 'room_state' &&
        m.state.slots.some(
          (s) => s.playerNum === 0 && s.claimedByMemberId === friend.memberId,
        ),
    );
    friendWs.ws.send(JSON.stringify({ type: 'claim_slot', playerNum: 0 }));
    await reclaimedPromise;
  });

  it('claim_spectator allocates dynamic spectator slots, preserves them across timestamp scrubs, and prunes them on unclaim', async () => {
    const sdfz = buildMultiPlayerSdfz({ playersPerAllyTeam: 1 });
    const { app, baseUrl, wsBaseUrl } = await startTestApp({
      demoForUrl: sdfz,
    });
    cleanups.push(() => app.close());

    const createRes = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': 'super-host-secret',
      },
      body: JSON.stringify({
        replayUrl: 'https://api.bar-rts.com/replays/game.sdfz',
        passcode: 'spec-pass',
        hostName: 'HostOne',
        targetFrame: 120,
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      roomId: string;
      hostToken: string;
      memberId: string;
      state: RoomState;
    };

    const joinSpec1 = await fetch(`${baseUrl}/api/rooms/${created.roomId}/join`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ passcode: 'spec-pass', displayName: 'Watcher1' }),
    });
    expect(joinSpec1.status).toBe(200);
    const w1 = (await joinSpec1.json()) as { memberId: string; joinToken: string };

    const joinSpec2 = await fetch(`${baseUrl}/api/rooms/${created.roomId}/join`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ passcode: 'spec-pass', displayName: 'Watcher2' }),
    });
    expect(joinSpec2.status).toBe(200);
    const w2 = (await joinSpec2.json()) as { memberId: string; joinToken: string };

    const hostWs = await connectWs(
      `${wsBaseUrl}/ws?room=${created.roomId}&token=${created.hostToken}`,
    );
    const w1Ws = await connectWs(
      `${wsBaseUrl}/ws?room=${created.roomId}&token=${w1.joinToken}`,
    );
    const w2Ws = await connectWs(
      `${wsBaseUrl}/ws?room=${created.roomId}&token=${w2.joinToken}`,
    );
    cleanups.push(async () => {
      hostWs.ws.close();
      w1Ws.ws.close();
      w2Ws.ws.close();
    });
    await hostWs.waitForMessage((m) => m.type === 'room_state');
    await w1Ws.waitForMessage((m) => m.type === 'room_state');
    await w2Ws.waitForMessage((m) => m.type === 'room_state');

    // Watcher1 takes the single original spectator slot (playerNum 2 in 1v1 fixture)
    const w1Claimed = waitNextMessage(
      w1Ws.ws,
      (m) =>
        m.type === 'room_state' &&
        m.state.slots.some(
          (s) => s.mode === 'spectator' && s.claimedByMemberId === w1.memberId,
        ),
    );
    w1Ws.ws.send(JSON.stringify({ type: 'claim_spectator' }));
    const w1State = await w1Claimed;
    expect(w1State.type).toBe('room_state');

    // Watcher2 clicks Join as Spectator when 0 original spectator slots remain -> spawns dynamic spectator!
    const w2Claimed = waitNextMessage(
      w2Ws.ws,
      (m) =>
        m.type === 'room_state' &&
        m.state.slots.some(
          (s) =>
            s.mode === 'spectator' &&
            s.isDynamicSpectator === true &&
            s.claimedByMemberId === w2.memberId,
        ),
    );
    w2Ws.ws.send(JSON.stringify({ type: 'claim_spectator' }));
    const w2Msg = await w2Claimed;
    if (w2Msg.type !== 'room_state') throw new Error('unexpected');
    const dynSlot = w2Msg.state.slots.find(
      (s) => s.claimedByMemberId === w2.memberId,
    )!;
    expect(dynSlot.isDynamicSpectator).toBe(true);
    expect(w2Msg.state.replay).not.toBeNull();
    expect(dynSlot.playerNum).toBeGreaterThan(
      w2Msg.state.replay!.maxPlayerNumSeen,
    );

    // Dynamic spectator can fetch a valid /launch payload
    const launchRes = await fetch(
      `${baseUrl}/api/rooms/${created.roomId}/launch?token=${w2.joinToken}`,
    );
    expect(launchRes.status).toBe(200);
    const launchPayload = (await launchRes.json()) as LaunchPayload;
    expect(launchPayload.myPlayerName).toBe('Watcher2');
    expect(launchPayload.myPasswd.length).toBeGreaterThanOrEqual(16);

    // Host scrubs timestamp -> dynamic spectator slot is preserved!
    const afterScrub = waitNextMessage(
      w2Ws.ws,
      (m) => m.type === 'room_state' && m.state.targetFrame === 60,
    );
    hostWs.ws.send(JSON.stringify({ type: 'set_timestamp', targetFrame: 60 }));
    const scrubbedMsg = await afterScrub;
    if (scrubbedMsg.type !== 'room_state') throw new Error('unexpected');
    expect(
      scrubbedMsg.state.slots.some(
        (s) =>
          s.playerNum === dynSlot.playerNum &&
          s.isDynamicSpectator === true &&
          s.claimedByMemberId === w2.memberId,
      ),
    ).toBe(true);

    // Watcher2 unclaims -> dynamic spectator slot is automatically pruned
    const afterUnclaim = waitNextMessage(
      w2Ws.ws,
      (m) =>
        m.type === 'room_state' &&
        !m.state.slots.some((s) => s.playerNum === dynSlot.playerNum),
    );
    w2Ws.ws.send(JSON.stringify({ type: 'unclaim_slot' }));
    await afterUnclaim;
  });
});
