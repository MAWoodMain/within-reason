import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { describe, expect, it } from 'vitest';

import {
  InvalidReplayError,
  parseSdfzBuffer,
} from '../src/analyzer/sdfzParser.js';
import { analyzeAtFrame } from '../src/analyzer/timeline.js';

const SOURCE_FIXTURE =
  path.join(os.homedir(), '.var/app/info.beyondallreason.bar/data/demos/2026-12-17_21-32-57-555_Kings Assault v1.3_2026.09.03.sdfz');
const SANDBOX_FIXTURE = path.resolve(
  import.meta.dirname,
  '../../.test-sandbox/fixtures/kings_assault_2026.09.03.sdfz',
);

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

describe('sdfzParser & timeline analyzer', () => {
  it('parses the real 2026.09.03 .sdfz fixture in < 250ms and analyzes frames in < 20ms', async () => {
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
});
