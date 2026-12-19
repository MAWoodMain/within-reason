import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { describe, expect, it } from 'vitest';

import {
  extractPreviewData,
  InvalidReplayError,
  MAX_PREVIEW_COMMAND_SAMPLES,
  parseSdfzBuffer,
  PREVIEW_BUCKET_FRAMES,
} from '../src/analyzer/sdfzParser.js';
import { analyzeAtFrame } from '../src/analyzer/timeline.js';

const SOURCE_FIXTURE =
  path.join(os.homedir(), '.var/app/info.beyondallreason.bar/data/demos/2026-12-17_21-32-57-555_Kings Assault v1.3_2026.09.03.sdfz');
const SANDBOX_FIXTURE = path.resolve(
  import.meta.dirname,
  '../../.test-sandbox/fixtures/kings_assault_2026.09.03.sdfz',
);
const HAS_REAL_SDFZ_FIXTURE =
  fs.existsSync(SANDBOX_FIXTURE) || fs.existsSync(SOURCE_FIXTURE);

const HEADER_SIZE = 352;
const DEMO_MAGIC = 'spring demofile\0';

function ensureSandboxFixture(): Buffer {
  if (!fs.existsSync(SANDBOX_FIXTURE)) {
    fs.mkdirSync(path.dirname(SANDBOX_FIXTURE), { recursive: true });
    fs.copyFileSync(SOURCE_FIXTURE, SANDBOX_FIXTURE);
  }
  return fs.readFileSync(SANDBOX_FIXTURE);
}

interface SyntheticPacket {
  modGameTime: number;
  payload: Buffer;
}

function buildSyntheticSdfz(options: {
  versionString?: string;
  version?: number;
  headerSize?: number;
  magic?: string;
  scriptText: string;
  packets: SyntheticPacket[];
}): Buffer {
  const magic = options.magic ?? DEMO_MAGIC;
  const version = options.version ?? 5;
  const headerSize = options.headerSize ?? HEADER_SIZE;
  const versionString = options.versionString ?? '2026.09.03';

  const scriptBuf = Buffer.from(options.scriptText, 'utf8');
  const streamChunks: Buffer[] = [];
  for (const pkt of options.packets) {
    const ch = Buffer.alloc(8);
    ch.writeFloatLE(pkt.modGameTime, 0);
    ch.writeUInt32LE(pkt.payload.length, 4);
    streamChunks.push(ch, pkt.payload);
  }
  const streamBuf = Buffer.concat(streamChunks);

  const header = Buffer.alloc(HEADER_SIZE, 0);
  header.write(magic, 0, 16, 'ascii');
  header.writeInt32LE(version, 16);
  header.writeInt32LE(headerSize, 20);
  header.write(versionString, 24, 255, 'utf8');
  // gameID 280..296
  for (let i = 0; i < 16; i++) {
    header[280 + i] = i + 1;
  }
  header.writeBigUInt64LE(1797543177n, 296);
  header.writeInt32LE(scriptBuf.length, 304);
  header.writeInt32LE(streamBuf.length, 308);
  header.writeInt32LE(120, 312); // gameTime
  header.writeInt32LE(150, 316); // wallclockTime
  header.writeInt32LE(2, 320); // numPlayers

  const full = Buffer.concat([header, scriptBuf, streamBuf]);
  return zlib.gzipSync(full);
}

function makeKeyframe(frame: number): Buffer {
  const buf = Buffer.alloc(5);
  buf[0] = 1; // NETMSG_KEYFRAME
  buf.writeInt32LE(frame, 1);
  return buf;
}

function makeNewframe(): Buffer {
  return Buffer.from([2]); // NETMSG_NEWFRAME
}

function makeCommand(playerNum: number): Buffer {
  const buf = Buffer.alloc(17);
  buf[0] = 11; // NETMSG_COMMAND
  buf.writeUInt16LE(17, 1);
  buf[3] = playerNum;
  buf.writeInt32LE(10, 4); // cmd id
  return buf;
}

function makePlayerLeft(playerNum: number, intended = 1): Buffer {
  return Buffer.from([39, playerNum, intended]);
}

function makePlayerName(playerNum: number, name: string): Buffer {
  const nameBuf = Buffer.from(name + '\0', 'utf8');
  const buf = Buffer.alloc(3 + nameBuf.length);
  buf[0] = 6; // NETMSG_PLAYERNAME
  buf[1] = buf.length;
  buf[2] = playerNum;
  nameBuf.copy(buf, 3);
  return buf;
}

function makeTeamMsg(
  playerNum: number,
  action: number,
  param1: number,
  param2 = 0,
): Buffer {
  return Buffer.from([51, playerNum, action, param1, param2]);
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
  buf[0] = 75; // NETMSG_CREATE_NEWPLAYER
  buf.writeUInt16LE(totalLen, 1);
  buf[3] = playerNum;
  buf[4] = spectator ? 1 : 0;
  buf[5] = team;
  nameBuf.copy(buf, 6);
  return buf;
}

function makeStartPos(
  playerNum: number,
  teamNum: number,
  x: number,
  y: number,
  z: number,
  readyState = 1,
): Buffer {
  const buf = Buffer.alloc(16);
  buf[0] = 36; // NETMSG_STARTPOS
  buf[1] = playerNum;
  buf[2] = teamNum;
  buf[3] = readyState;
  buf.writeFloatLE(x, 4);
  buf.writeFloatLE(y, 8);
  buf.writeFloatLE(z, 12);
  return buf;
}

function makePositionalCommand(
  playerNum: number,
  commandId: number,
  x: number,
  y: number,
  z: number,
): Buffer {
  const totalLen = 17 + 12;
  const buf = Buffer.alloc(totalLen);
  buf[0] = 11; // NETMSG_COMMAND
  buf.writeUInt16LE(totalLen, 1);
  buf[3] = playerNum;
  buf.writeInt32LE(commandId, 4);
  buf.writeInt32LE(0, 8); // timeout
  buf[12] = 0; // options
  buf.writeUInt32LE(3, 13); // numParams
  buf.writeFloatLE(x, 17);
  buf.writeFloatLE(y, 21);
  buf.writeFloatLE(z, 25);
  return buf;
}

function makeMapDrawPoint(
  playerNum: number,
  x: number,
  z: number,
  fromLua: number,
  label: string,
): Buffer {
  const labelBuf = Buffer.from(label + '\0', 'utf8');
  const totalLen = 13 + labelBuf.length;
  const buf = Buffer.alloc(totalLen);
  buf[0] = 32; // NETMSG_MAPDRAW
  buf[1] = totalLen;
  buf[2] = playerNum;
  buf[3] = 0; // MAPDRAW_POINT
  buf.writeUInt32LE(x, 4);
  buf.writeUInt32LE(z, 8);
  buf[12] = fromLua;
  labelBuf.copy(buf, 13);
  return buf;
}

function makeChat(fromPlayer: number, dest: number, text: string): Buffer {
  const textBuf = Buffer.from(text + '\0', 'utf8');
  const totalLen = 4 + textBuf.length;
  const buf = Buffer.alloc(totalLen);
  buf[0] = 7; // NETMSG_CHAT
  buf[1] = totalLen;
  buf[2] = fromPlayer;
  buf[3] = dest;
  textBuf.copy(buf, 4);
  return buf;
}

describe('sdfzParser & timeline analyzer', () => {
  it.skipIf(!HAS_REAL_SDFZ_FIXTURE)(
    'parses the real 2026.09.03 .sdfz fixture in < 250ms and analyzes frames in < 20ms',
    async () => {
    const gzBuffer = ensureSandboxFixture();

    const t0 = performance.now();
    const replay = await parseSdfzBuffer(gzBuffer);
    const parseMs = performance.now() - t0;

    expect(parseMs).toBeLessThan(250);
    expect(replay.summary.engineVersion).toBe('2026.09.03');
    expect(replay.summary.mapName).toBe('Kings Assault v1.3');
    expect(replay.summary.gameType).toBe('Beyond All Reason test-32279-1d0dc3b');
    expect(replay.summary.totalFrames).toBe(66129);
    expect(replay.summary.maxPlayerNumSeen).toBe(11);
    expect(replay.summary.players).toHaveLength(12);
    expect(replay.summary.teams).toHaveLength(12);
    expect(replay.summary.allyTeams).toHaveLength(2);

    // Mid-game snapshot: all 12 players active with commands
    const a0 = performance.now();
    const mid = analyzeAtFrame(replay, 30000);
    const analyzeMs = performance.now() - a0;

    expect(analyzeMs).toBeLessThan(20);
    expect(mid.totalFrames).toBe(66129);
    expect(mid.maxPlayerNumSeen).toBe(11);
    expect(mid.players).toHaveLength(12);
    for (const p of mid.players) {
      expect(p.status).toBe('active');
      expect(p.lastCommandFrame).not.toBeNull();
      expect(p.lastCommandFrame!).toBeLessThan(30000);
    }

    // Just before player 2 leaves (serverFrame=64909 -> active at 64909, disconnected at 64910)
    const beforeDrop = analyzeAtFrame(replay, 64909);
    expect(beforeDrop.players.find((p) => p.playerNum === 2)?.status).toBe('active');

    const afterDrop = analyzeAtFrame(replay, 64910);
    expect(afterDrop.players.find((p) => p.playerNum === 2)?.status).toBe('disconnected');

    // Player 1 resigns at 65390
    const at65400 = analyzeAtFrame(replay, 65400);
    expect(at65400.players.find((p) => p.playerNum === 1)?.status).toBe('resigned');
    expect(at65400.players.find((p) => p.playerNum === 2)?.status).toBe('disconnected');

    // Players 0, 1, 3, 4, 5 resigned by 65600
    const at65600 = analyzeAtFrame(replay, 65600);
    for (const pnum of [0, 1, 3, 4, 5]) {
      expect(at65600.players.find((p) => p.playerNum === pnum)?.status).toBe('resigned');
    }
    for (const pnum of [6, 7, 8, 9, 10, 11]) {
      expect(at65600.players.find((p) => p.playerNum === pnum)?.status).toBe('active');
    }

    // Team 2 dies at 65788; player 4 PLAYERLEFT at 66095 stays resigned
    const at66128 = analyzeAtFrame(replay, 66128);
    expect(at66128.players.find((p) => p.playerNum === 2)?.status).toBe('resigned');
    expect(at66128.players.find((p) => p.playerNum === 4)?.status).toBe('resigned');
  });

  it('tracks spectator, giveaway, team_died, reconnect, create_newplayer, and lastCommandFrame accurately', async () => {
    const scriptText = `[game]
{
  gametype=BAR test;
  mapname=Test Map;
  startpostype=2;
  [player0] { name=Alice; team=0; spectator=0; }
  [player1] { name=Bob; team=1; spectator=0; }
  [player2] { name=Carol; team=2; spectator=0; }
  [player3] { name=SpecDan; team=0; spectator=1; }
  [team0] { allyteam=0; teamleader=0; rgbcolor=1 0 0; }
  [team1] { allyteam=0; teamleader=1; rgbcolor=0 1 0; }
  [team2] { allyteam=1; teamleader=2; rgbcolor=0 0 1; }
  [allyteam0] { numallies=0; }
  [allyteam1] { numallies=0; }
}`;

    const packets: SyntheticPacket[] = [
      // Pre-game modGameTime=120s must NOT affect totalFrames
      { modGameTime: 120, payload: makePlayerName(0, 'Alice') },
      { modGameTime: 120, payload: makeKeyframe(0) }, // frame 0
      { modGameTime: 120.03, payload: makeCommand(0) },
      { modGameTime: 120.03, payload: makeNewframe() }, // frame 1
      { modGameTime: 120.06, payload: makeNewframe() }, // frame 2
      // Player 1 disconnects at frame 2
      { modGameTime: 120.06, payload: makePlayerLeft(1, 0) },
      { modGameTime: 120.1, payload: makeNewframe() }, // frame 3
      // Player 0 gives away own team (team 0 -> team 1) at frame 3 -> resigned
      { modGameTime: 120.1, payload: makeTeamMsg(0, 1, 1, 0) },
      { modGameTime: 120.13, payload: makeNewframe() }, // frame 4
      // Player 1 reconnects at frame 4
      { modGameTime: 120.13, payload: makePlayerName(1, 'Bob') },
      { modGameTime: 120.13, payload: makeCommand(1) },
      { modGameTime: 120.16, payload: makeNewframe() }, // frame 5
      // Mid-game spectator joins as playerNum 6
      { modGameTime: 120.16, payload: makeCreateNewPlayer(6, true, 0, 'LateSpec') },
      // Player 1 reports team 2 died (TEAMMSG_TEAM_DIED=4, deadTeam=2) -> Carol resigned, Bob stays active!
      { modGameTime: 120.16, payload: makeTeamMsg(1, 4, 2, 0) },
      { modGameTime: 120.2, payload: makeNewframe() }, // frame 6
    ];

    const gz = buildSyntheticSdfz({ scriptText, packets });
    const replay = await parseSdfzBuffer(gz);

    expect(replay.summary.totalFrames).toBe(7); // frames 0..6
    expect(replay.summary.maxPlayerNumSeen).toBe(6);

    const f3 = analyzeAtFrame(replay, 3);
    expect(f3.players.find((p) => p.playerNum === 0)?.status).toBe('active');
    expect(f3.players.find((p) => p.playerNum === 0)?.lastCommandFrame).toBe(0);
    expect(f3.players.find((p) => p.playerNum === 1)?.status).toBe('disconnected');
    expect(f3.players.find((p) => p.playerNum === 1)?.lastCommandFrame).toBeNull();
    expect(f3.players.find((p) => p.playerNum === 3)?.status).toBe('spectator');

    const f6 = analyzeAtFrame(replay, 6);
    expect(f6.players.find((p) => p.playerNum === 0)?.status).toBe('resigned');
    expect(f6.players.find((p) => p.playerNum === 1)?.status).toBe('active');
    expect(f6.players.find((p) => p.playerNum === 1)?.lastCommandFrame).toBe(4);
    expect(f6.players.find((p) => p.playerNum === 2)?.status).toBe('resigned');
    expect(f6.players.find((p) => p.playerNum === 3)?.status).toBe('spectator');
    expect(f6.players.find((p) => p.playerNum === 6)?.status).toBe('spectator');
  });

  it('clamps out-of-range targetFrame cleanly and rejects invalid bounds', async () => {
    const scriptText = `[game]
{
  gametype=BAR test;
  mapname=Test Map;
  [player0] { name=Alice; team=0; spectator=0; }
  [team0] { allyteam=0; teamleader=0; }
  [allyteam0] { numallies=0; }
}`;
    const gz = buildSyntheticSdfz({
      scriptText,
      packets: [
        { modGameTime: 10, payload: makeKeyframe(0) },
        { modGameTime: 10.03, payload: makeNewframe() },
        { modGameTime: 10.06, payload: makeNewframe() },
        { modGameTime: 10.1, payload: makeNewframe() },
      ],
    });
    const replay = await parseSdfzBuffer(gz);
    expect(replay.summary.totalFrames).toBe(4);

    expect(analyzeAtFrame(replay, 0).targetFrame).toBe(1);
    expect(analyzeAtFrame(replay, -50).targetFrame).toBe(1);
    expect(analyzeAtFrame(replay, 4).targetFrame).toBe(3);
    expect(analyzeAtFrame(replay, 9999).targetFrame).toBe(3);

    expect(() => analyzeAtFrame(replay, Number.NaN)).toThrow(InvalidReplayError);
    expect(() => analyzeAtFrame(replay, Number.POSITIVE_INFINITY)).toThrow(
      InvalidReplayError,
    );

    const tooShort = await parseSdfzBuffer(
      buildSyntheticSdfz({
        scriptText,
        packets: [{ modGameTime: 10, payload: makeKeyframe(0) }],
      }),
    );
    expect(() => analyzeAtFrame(tooShort, 1)).toThrow(InvalidReplayError);
  });

  it('rejects corrupt gzip, truncated gzip, invalid magic, unsupported version, truncated stream, and oversized decompression payloads with InvalidReplayError', async () => {
    await expect(
      parseSdfzBuffer(Buffer.from('not a gzip payload')),
    ).rejects.toThrow(InvalidReplayError);

    await expect(parseSdfzBuffer(Buffer.alloc(0))).rejects.toThrow(
      InvalidReplayError,
    );

    const validSmall = buildSyntheticSdfz({
      scriptText: `[game]\n{\n  gametype=BAR;\n  mapname=M;\n  [player0] { name=A; team=0; }\n}`,
      packets: [{ modGameTime: 1, payload: makeKeyframe(0) }],
    });
    await expect(
      parseSdfzBuffer(validSmall.subarray(0, validSmall.length - 10)),
    ).rejects.toThrow(InvalidReplayError);

    const badMagicGz = zlib.gzipSync(Buffer.alloc(512, 0x41));
    await expect(parseSdfzBuffer(badMagicGz)).rejects.toThrow(InvalidReplayError);

    const badVersionGz = buildSyntheticSdfz({
      version: 4,
      scriptText: `[game]\n{\n  gametype=BAR;\n  mapname=M;\n}`,
      packets: [],
    });
    await expect(parseSdfzBuffer(badVersionGz)).rejects.toThrow(
      InvalidReplayError,
    );

    // Gzip bomb: 2 MB of zeros compressed to ~2 KB, cap at 64 KB
    const bombGz = zlib.gzipSync(Buffer.alloc(2 * 1024 * 1024, 0));
    await expect(parseSdfzBuffer(bombGz, 64 * 1024)).rejects.toThrow(
      InvalidReplayError,
    );
  });

  it.skipIf(!HAS_REAL_SDFZ_FIXTURE)(
    'extractPreviewData on the real Kings Assault v1.3 fixture extracts startPositions, activityBuckets, commandSamples, and events fast (< 250ms)',
    async () => {
    const gzBuffer = ensureSandboxFixture();

    const t0 = performance.now();
    const replay = await parseSdfzBuffer(gzBuffer);
    const preview = extractPreviewData(replay);
    const totalMs = performance.now() - t0;

    expect(totalMs).toBeLessThan(250);
    expect(preview.mapName).toBe('Kings Assault v1.3');
    expect(preview.totalFrames).toBe(66129);
    expect(preview.bucketSizeFrames).toBe(PREVIEW_BUCKET_FRAMES);
    expect(preview.mapWidthElmos).toBe(10240);
    expect(preview.mapHeightElmos).toBe(8192);
    expect(preview.hasMinimapImage).toBe(false);

    // 12 players with real map start positions
    expect(preview.startPositions).toHaveLength(12);
    for (const sp of preview.startPositions) {
      expect(sp.x).toBeGreaterThan(0);
      expect(sp.z).toBeGreaterThan(0);
      expect(sp.x).toBeLessThanOrEqual(preview.mapWidthElmos);
      expect(sp.z).toBeLessThanOrEqual(preview.mapHeightElmos);
      expect(sp.playerName.length).toBeGreaterThan(0);
      expect(sp.allyTeamId).not.toBeNull();
    }

    // Activity buckets across 0..66129 (450 frames / 15s each)
    expect(preview.activityBuckets.length).toBe(
      Math.ceil(66129 / PREVIEW_BUCKET_FRAMES),
    );
    const totalBucketCmds = preview.activityBuckets.reduce(
      (sum, b) => sum + b.total,
      0,
    );
    expect(totalBucketCmds).toBeGreaterThan(5000);
    const hasAlly0 = preview.activityBuckets.some(
      (b) => (b.byAllyTeam[0] ?? 0) > 0,
    );
    const hasAlly1 = preview.activityBuckets.some(
      (b) => (b.byAllyTeam[1] ?? 0) > 0,
    );
    expect(hasAlly0).toBe(true);
    expect(hasAlly1).toBe(true);

    // Positional command samples sorted chronologically with move (0), combat (1), build (2)
    expect(preview.commandSamples.length).toBeGreaterThan(5000);
    expect(preview.commandSamples.length).toBeLessThanOrEqual(
      MAX_PREVIEW_COMMAND_SAMPLES,
    );
    const seenKinds = new Set<number>();
    for (let i = 0; i < preview.commandSamples.length; i++) {
      const sample = preview.commandSamples[i];
      seenKinds.add(sample[2]);
      if (i > 0) {
        expect(sample[0]).toBeGreaterThanOrEqual(preview.commandSamples[i - 1][0]);
      }
    }
    expect(seenKinds.has(0)).toBe(true);
    expect(seenKinds.has(1)).toBe(true);
    expect(seenKinds.has(2)).toBe(true);

    // Events include resignations, disconnects, and chat
    const resigns = preview.events.filter((e) => e.type === 'resign');
    const disconnects = preview.events.filter((e) => e.type === 'disconnect');
    const chats = preview.events.filter((e) => e.type === 'chat');
    expect(resigns.length).toBeGreaterThanOrEqual(6);
    expect(disconnects.length).toBeGreaterThanOrEqual(1);
    expect(chats.length).toBeGreaterThan(0);
  });

  it('extracts map pings, chat scopes, start positions, positional commands, and downsamples huge command streams cleanly', async () => {
    const scriptText = `[game]
{
  gametype=BAR test;
  mapname=Synthetic Map;
  startpostype=2;
  [player0] { name=Alice; team=0; spectator=0; }
  [player1] { name=Bob; team=1; spectator=0; }
  [team0] { allyteam=0; teamleader=0; }
  [team1] { allyteam=1; teamleader=1; }
  [allyteam0] { numallies=0; }
  [allyteam1] { numallies=0; }
}`;

    const packets: SyntheticPacket[] = [
      // Final startpos overrides earlier draft click
      { modGameTime: 1, payload: makeStartPos(0, 0, 500, 100, 600, 0) },
      { modGameTime: 2, payload: makeStartPos(0, 0, 1200, 100, 1400, 1) },
      { modGameTime: 2, payload: makeStartPos(1, 1, 6800, 100, 5400, 1) },
      { modGameTime: 3, payload: makeKeyframe(0) },
      // Human-placed empty ping (fromLua=0) -> kept
      { modGameTime: 3.1, payload: makeMapDrawPoint(0, 2200, 3100, 0, '') },
      // Auto-Lua empty ping (fromLua=1, label='') -> skipped
      { modGameTime: 3.2, payload: makeMapDrawPoint(0, 2300, 3200, 1, '') },
      // Labeled Lua ping (fromLua=1, label='Watch flank!') -> kept
      {
        modGameTime: 3.3,
        payload: makeMapDrawPoint(1, 4500, 2900, 1, 'Watch flank!'),
      },
      // Chat messages with scopes
      { modGameTime: 3.4, payload: makeChat(0, 254, 'gl hf') },
      { modGameTime: 3.5, payload: makeChat(1, 252, 'push north') },
      { modGameTime: 3.6, payload: makeChat(0, 253, 'spec hi') },
      // Positional orders: build (-42), move (10), combat (20)
      { modGameTime: 4, payload: makePositionalCommand(0, -42, 1300, 100, 1500) },
      { modGameTime: 4.1, payload: makePositionalCommand(0, 10, 3000, 100, 3000) },
      { modGameTime: 4.2, payload: makePositionalCommand(1, 20, 4000, 100, 2500) },
      // Out-of-bounds coord ignored
      { modGameTime: 4.3, payload: makePositionalCommand(1, 20, 99999, 100, 100) },
      { modGameTime: 4.4, payload: makeNewframe() },
      { modGameTime: 4.5, payload: makeNewframe() },
    ];

    const gz = buildSyntheticSdfz({ scriptText, packets });
    const parsed = await parseSdfzBuffer(gz);
    const preview = extractPreviewData(parsed, {
      widthElmos: 8192,
      heightElmos: 6144,
      hasMinimapImage: true,
    });

    expect(preview.mapWidthElmos).toBe(8192);
    expect(preview.mapHeightElmos).toBe(6144);
    expect(preview.hasMinimapImage).toBe(true);
    expect(preview.startPositions).toEqual([
      { playerNum: 0, teamId: 0, allyTeamId: 0, playerName: 'Alice', x: 1200, z: 1400 },
      { playerNum: 1, teamId: 1, allyTeamId: 1, playerName: 'Bob', x: 6800, z: 5400 },
    ]);

    const pings = preview.events.filter((e) => e.type === 'ping');
    expect(pings).toHaveLength(2);
    expect(pings[0]).toMatchObject({ playerNum: 0, x: 2200, z: 3100, text: 'Map ping' });
    expect(pings[1]).toMatchObject({ playerNum: 1, x: 4500, z: 2900, text: 'Watch flank!' });

    const chats = preview.events.filter((e) => e.type === 'chat');
    expect(chats).toHaveLength(3);
    expect(chats.map((c) => [c.scope, c.text])).toEqual([
      ['all', 'gl hf'],
      ['allies', 'push north'],
      ['spectators', 'spec hi'],
    ]);

    expect(preview.commandSamples).toEqual([
      [0, 0, 2, 1300, 1500],
      [0, 0, 0, 3000, 3000],
      [0, 1, 1, 4000, 2500],
    ]);

    // Verify uniform downsampling preserves chronological order and caps at MAX_PREVIEW_COMMAND_SAMPLES
    const bigPackets: SyntheticPacket[] = [
      { modGameTime: 1, payload: makeKeyframe(0) },
    ];
    for (let i = 0; i < MAX_PREVIEW_COMMAND_SAMPLES + 1500; i++) {
      if (i % 20 === 0) {
        bigPackets.push({ modGameTime: 1 + i * 0.001, payload: makeNewframe() });
      }
      bigPackets.push({
        modGameTime: 1 + i * 0.001,
        payload: makePositionalCommand(i % 2, 10, (i * 13) % 8000, 0, (i * 7) % 6000),
      });
    }
    const bigParsed = await parseSdfzBuffer(
      buildSyntheticSdfz({ scriptText, packets: bigPackets }),
    );
    const bigPreview = extractPreviewData(bigParsed);
    expect(bigPreview.commandSamples).toHaveLength(MAX_PREVIEW_COMMAND_SAMPLES);
    for (let i = 1; i < bigPreview.commandSamples.length; i++) {
      expect(bigPreview.commandSamples[i][0]).toBeGreaterThanOrEqual(
        bigPreview.commandSamples[i - 1][0],
      );
    }
  });
});
