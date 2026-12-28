import { type ChildProcess, spawn } from 'node:child_process';
import dgram from 'node:dgram';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

import { afterEach, describe, expect, it } from 'vitest';
import type { MatchTelemetry } from '@within-reason/shared';

import { ModOptionsCatalogService } from '../src/catalog/modOptionsParser.js';
import {
  AUTOHOST_EVENT_OPCODES,
  type AutohostEvent,
  AutohostUdpServer,
  parseAutohostPacket,
} from '../src/orchestrator/autohostUdp.js';
import {
  MatchRunner,
  type MatchStateEvent,
  resolveDefaultBarDataDir,
  resolveEngineDir,
} from '../src/orchestrator/matchRunner.js';
import {
  type GenerateCustomScriptInput,
  encodeStartboxOverride,
  generateCustomStartScript,
  sanitizeScriptPlayerName,
  sanitizeTdfValue,
} from '../src/orchestrator/scriptGenerator.js';
import { RoomManager } from '../src/rooms/roomManager.js';

const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop()!;
    await fn();
  }
});

function pickFreeUdpPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const sock = dgram.createSocket('udp4');
    sock.once('error', reject);
    sock.bind(0, '127.0.0.1', () => {
      const addr = sock.address();
      const port = addr.port;
      sock.close(() => resolve(port));
    });
  });
}

function makeStartPlayingPacket(gameIdHex: string, demoName: string): Buffer {
  const demoBytes = Buffer.from(`${demoName}\0`, 'utf8');
  const msgSize = 1 + 4 + 16 + demoBytes.length;
  const buf = Buffer.alloc(msgSize);
  buf.writeUInt8(AUTOHOST_EVENT_OPCODES.SERVER_STARTPLAYING, 0);
  buf.writeUInt32LE(msgSize, 1);
  Buffer.from(gameIdHex, 'hex').copy(buf, 5, 0, 16);
  demoBytes.copy(buf, 21);
  return buf;
}

function makeGameOverPacket(
  playerNum: number,
  winningAllyTeams: number[],
): Buffer {
  const msgSize = 3 + winningAllyTeams.length;
  const buf = Buffer.alloc(msgSize);
  buf.writeUInt8(AUTOHOST_EVENT_OPCODES.SERVER_GAMEOVER, 0);
  buf.writeUInt8(playerNum, 1);
  buf.writeUInt8(msgSize, 2);
  winningAllyTeams.forEach((team, idx) => {
    buf.writeUInt8(team, 3 + idx);
  });
  return buf;
}

function makePlayerJoinedPacket(playerNum: number, name: string): Buffer {
  const nameBuf = Buffer.from(`${name}\0`, 'utf8');
  const buf = Buffer.alloc(2 + nameBuf.length);
  buf.writeUInt8(AUTOHOST_EVENT_OPCODES.PLAYER_JOINED, 0);
  buf.writeUInt8(playerNum, 1);
  nameBuf.copy(buf, 2);
  return buf;
}

function makePlayerLeftPacket(playerNum: number, reason: number): Buffer {
  return Buffer.from([
    AUTOHOST_EVENT_OPCODES.PLAYER_LEFT,
    playerNum,
    reason,
  ]);
}

function makePlayerReadyPacket(playerNum: number, state: number): Buffer {
  return Buffer.from([
    AUTOHOST_EVENT_OPCODES.PLAYER_READY,
    playerNum,
    state,
  ]);
}

function makePlayerChatPacket(
  playerNum: number,
  dest: number,
  text: string,
): Buffer {
  const textBuf = Buffer.from(`${text}\0`, 'utf8');
  const buf = Buffer.alloc(3 + textBuf.length);
  buf.writeUInt8(AUTOHOST_EVENT_OPCODES.PLAYER_CHAT, 0);
  buf.writeUInt8(playerNum, 1);
  buf.writeUInt8(dest, 2);
  textBuf.copy(buf, 3);
  return buf;
}

describe('scriptGenerator', () => {
  it('sanitizes player names and TDF values while preserving base64', () => {
    expect(sanitizeScriptPlayerName('  Alice   Bob\r\n{};[]  ')).toBe(
      'Alice_Bob',
    );
    expect(sanitizeScriptPlayerName('Player\0One\tTwo')).toBe('PlayerOne_Two');

    const b64 = 'abc+123/XYZ==_-';
    expect(sanitizeTdfValue(b64)).toBe(b64);
    expect(sanitizeTdfValue('hello;\r\n{world}\0!')).toBe('helloworld!');
  });

  it('generates valid TDF script with humans, sharded BARb AIs, RaptorsAI LuaAI, startboxes, and modOptions', () => {
    const input: GenerateCustomScriptInput = {
      hostPort: 8452,
      autohostPort: 45123,
      gameType: 'Beyond All Reason test-28000',
      mapName: 'All That Glitters v2.2',
      startPosType: 2,
      startBoxesSetEncoded: 'e30=',
      modOptions: {
        tweakdefs: 'Zm9vK2Jhci9iYXo9PQ==',
        multiplier_resourceincome: '1.5',
      },
      mapOptions: {
        extra_metal: '1',
      },
      allyTeams: [
        {
          allyTeamId: 0,
          startBox: { left: -0.2, top: 0, right: 0.35, bottom: 1.4 },
        },
        {
          allyTeamId: 1,
          startBox: { left: 0.65, top: 0, right: 1, bottom: 1 },
        },
      ],
      teams: [
        {
          teamId: 0,
          allyTeamId: 0,
          teamLeader: 0,
          rgbColor: [0.2, 0.5, 0.9],
          side: 'Armada',
          handicap: 0,
        },
        {
          teamId: 1,
          allyTeamId: 1,
          teamLeader: 2,
          rgbColor: [0.9, 0.2, 0.2],
          side: 'Cortex',
          handicap: 15,
        },
        {
          teamId: 2,
          allyTeamId: 1,
          teamLeader: 2,
          rgbColor: [0.4, 0.8, 0.3],
          side: 'Legion',
          handicap: 25,
        },
      ],
      players: [
        {
          playerNum: 0,
          name: 'Alice  Smith',
          password: 'pw0',
          spectator: false,
          teamId: 0,
        },
        {
          playerNum: 1,
          name: 'Spec Watcher',
          password: 'pw1',
          spectator: true,
        },
        {
          playerNum: 2,
          name: 'BAR_Worker_0',
          password: 'wpw',
          spectator: false,
          teamId: 1,
        },
      ],
      ais: [
        {
          aiIndex: 0,
          name: 'BARb_1',
          shortName: 'BARb',
          version: 'dev',
          hostPlayerNum: 2,
          teamId: 1,
          options: { profile: 'hard' },
        },
        {
          aiIndex: 1,
          name: 'RaptorsAI_2',
          shortName: 'RaptorsAI',
          hostPlayerNum: 2,
          teamId: 2,
        },
      ],
    };

    const script = generateCustomStartScript(input);

    expect(script).toContain('HostIP=;');
    expect(script).toContain('HostPort=8452;');
    expect(script).toContain('IsHost=1;');
    expect(script).toContain('OnlyLocal=0;');
    expect(script).toContain('AutohostIP=127.0.0.1;');
    expect(script).toContain('AutohostPort=45123;');
    expect(script).toContain('GameType=Beyond All Reason test-28000;');
    expect(script).toContain('MapName=All That Glitters v2.2;');
    expect(script).toContain('StartPosType=2;');
    expect(script).toContain('NumPlayers=3;');
    expect(script).toContain('NumTeams=3;');
    expect(script).toContain('NumAllyTeams=2;');
    expect(script).toContain('NumRestrictions=0;');

    expect(script).toContain('ranked_game=0;');
    expect(script).toContain('mapmetadata_startboxes_set=e30=;');
    expect(script).toContain('tweakdefs=Zm9vK2Jhci9iYXo9PQ==;');
    expect(script).toContain('[MAPOPTIONS]');
    expect(script).toContain('extra_metal=1;');

    // Startbox clamped to 0..1 with 4 decimals
    expect(script).toContain('StartRectLeft=0.0000;');
    expect(script).toContain('StartRectBottom=1.0000;');
    expect(script).toContain('StartRectRight=0.3500;');

    // Space-to-underscore player name sanitization & spectator omits Team=
    expect(script).toContain('Name=Alice_Smith;');
    expect(script).toContain('Name=Spec_Watcher;');
    expect(script).toMatch(
      /\[PLAYER1\]\s*\{\s*Name=Spec_Watcher;\s*Password=pw1;\s*Spectator=1;\s*\}/,
    );

    // Skirmish BARb with Version and Options + LuaAI RaptorsAI without Version
    expect(script).toContain('ShortName=BARb;');
    expect(script).toContain('Version=dev;');
    expect(script).toContain('profile=hard;');
    expect(script).toContain('ShortName=RaptorsAI;');
  });

  it('allows explicit ranked_game and mapmetadata_startboxes_set overrides in modOptions', () => {
    const script = generateCustomStartScript({
      hostPort: 8452,
      gameType: 'BAR',
      mapName: 'Red Comet',
      startPosType: 0,
      startBoxesSetEncoded: 'ignored',
      modOptions: {
        ranked_game: '1',
        mapmetadata_startboxes_set: 'explicit',
      },
      allyTeams: [
        { allyTeamId: 0, startBox: { left: 0, top: 0, right: 1, bottom: 1 } },
      ],
      teams: [
        {
          teamId: 0,
          allyTeamId: 0,
          teamLeader: 0,
          rgbColor: [1, 0, 0],
          side: 'Random',
          handicap: 0,
        },
      ],
      players: [
        {
          playerNum: 0,
          name: 'Host',
          password: 'pw',
          spectator: false,
          teamId: 0,
        },
      ],
      ais: [],
    });

    expect(script).toContain('ranked_game=1;');
    expect(script).toContain('mapmetadata_startboxes_set=explicit;');
    expect(script).not.toContain('ignored');
    expect(script).not.toContain('[MAPOPTIONS]');
  });

  it('rejects invalid script invariants', () => {
    const validBase: GenerateCustomScriptInput = {
      hostPort: 8452,
      gameType: 'BAR',
      mapName: 'Comet Catcher',
      startPosType: 2,
      modOptions: {},
      allyTeams: [
        { allyTeamId: 0, startBox: { left: 0, top: 0, right: 1, bottom: 1 } },
      ],
      teams: [
        {
          teamId: 0,
          allyTeamId: 0,
          teamLeader: 0,
          rgbColor: [1, 0, 0],
          side: 'Armada',
          handicap: 0,
        },
      ],
      players: [
        {
          playerNum: 0,
          name: 'Alice',
          password: 'pw0',
          spectator: false,
          teamId: 0,
        },
      ],
      ais: [],
    };

    expect(() =>
      generateCustomStartScript({ ...validBase, teams: [] }),
    ).toThrow(/at least one team/i);

    expect(() =>
      generateCustomStartScript({
        ...validBase,
        players: [
          ...validBase.players,
          {
            playerNum: 0,
            name: 'Bob',
            password: 'pw1',
            spectator: false,
            teamId: 0,
          },
        ],
      }),
    ).toThrow(/Duplicate playerNum/i);

    expect(() =>
      generateCustomStartScript({
        ...validBase,
        teams: [
          ...validBase.teams,
          {
            teamId: 0,
            allyTeamId: 0,
            teamLeader: 0,
            rgbColor: [0, 1, 0],
            side: 'Cortex',
            handicap: 0,
          },
        ],
      }),
    ).toThrow(/Duplicate teamId/i);

    expect(() =>
      generateCustomStartScript({
        ...validBase,
        teams: [{ ...validBase.teams[0], teamLeader: 99 }],
      }),
    ).toThrow(/teamLeader 99/i);

    expect(() =>
      generateCustomStartScript({
        ...validBase,
        ais: [
          {
            aiIndex: 0,
            name: 'BARb_0',
            shortName: 'BARb',
            hostPlayerNum: 99,
            teamId: 0,
          },
        ],
      }),
    ).toThrow(/hostPlayerNum 99/i);

    expect(() =>
      generateCustomStartScript({
        ...validBase,
        ais: [
          {
            aiIndex: 0,
            name: 'BARb_0',
            shortName: 'BARb',
            hostPlayerNum: 0,
            teamId: 0,
          },
          {
            aiIndex: 1,
            name: 'BARb_dup',
            shortName: 'BARb',
            hostPlayerNum: 0,
            teamId: 0,
          },
        ],
      }),
    ).toThrow(/Multiple AIs assigned to the same teamId 0/i);
  });

  it('emits mapmetadata_startbox_override with 0..200 polygon and rectangular coords when any allyTeam has startPoly', () => {
    const allyTeams = [
      {
        allyTeamId: 1,
        startBox: { left: 0.75, top: 0.1, right: 1.2, bottom: 0.9 },
      },
      {
        allyTeamId: 0,
        startBox: { left: 0, top: 0, right: 0.3, bottom: 0.5 },
        startPoly: [
          { x: -0.1, y: 0 },
          { x: 0.3, y: 0.1 },
          { x: 0.25, y: 0.5 },
        ],
      },
    ];

    const script = generateCustomStartScript({
      hostPort: 8452,
      gameType: 'Beyond All Reason test-28000',
      mapName: 'All That Glitters v2.2',
      startPosType: 2,
      startBoxesSetEncoded: 'should_not_appear',
      modOptions: {
        mapmetadata_startboxes_set: 'also_ignored',
      },
      allyTeams,
      teams: [
        {
          teamId: 0,
          allyTeamId: 0,
          teamLeader: 0,
          rgbColor: [0.2, 0.5, 0.9],
          side: 'Armada',
          handicap: 0,
        },
        {
          teamId: 1,
          allyTeamId: 1,
          teamLeader: 1,
          rgbColor: [0.9, 0.2, 0.2],
          side: 'Cortex',
          handicap: 0,
        },
      ],
      players: [
        {
          playerNum: 0,
          name: 'Alice',
          password: 'pw0',
          spectator: false,
          teamId: 0,
        },
        {
          playerNum: 1,
          name: 'Bob',
          password: 'pw1',
          spectator: false,
          teamId: 1,
        },
      ],
      ais: [],
    });

    expect(script).not.toContain('mapmetadata_startboxes_set');
    expect(script).toContain('[ALLYTEAM0]');
    expect(script).toContain('StartRectRight=0.3000;');
    expect(script).toContain('[ALLYTEAM1]');
    expect(script).toContain('StartRectLeft=0.7500;');

    const match = script.match(/mapmetadata_startbox_override=([^;]+);/);
    expect(match).toBeTruthy();
    const encoded = match![1];
    expect(encoded).toBe(encodeStartboxOverride(allyTeams));
    expect(encoded).not.toContain('=');

    const decoded = JSON.parse(
      zlib.inflateSync(Buffer.from(encoded, 'base64url')).toString('utf8'),
    ) as {
      startboxes: Array<{ poly: Array<{ x: number; y: number }> }>;
    };
    expect(decoded.startboxes).toEqual([
      {
        poly: [
          { x: 0, y: 0 },
          { x: 60, y: 20 },
          { x: 50, y: 100 },
        ],
      },
      {
        poly: [
          { x: 150, y: 20 },
          { x: 200, y: 20 },
          { x: 200, y: 180 },
          { x: 150, y: 180 },
        ],
      },
    ]);
  });

  it('emits mapmetadata_startbox_override with exact 0..200 rectangular coords when startPosType=2 and no startBoxesSetEncoded', () => {
    const allyTeams = [
      {
        allyTeamId: 0,
        startBox: { left: 0.02, top: 0.02, right: 0.98, bottom: 0.32 },
      },
      {
        allyTeamId: 1,
        startBox: { left: 0.02, top: 0.68, right: 0.98, bottom: 0.98 },
      },
    ];
    const baseInput: GenerateCustomScriptInput = {
      hostPort: 8452,
      gameType: 'Beyond All Reason test-28000',
      mapName: 'Supreme Isthmus v2.1',
      startPosType: 2,
      modOptions: {},
      allyTeams,
      teams: [
        {
          teamId: 0,
          allyTeamId: 0,
          teamLeader: 0,
          rgbColor: [0.2, 0.5, 0.9],
          side: 'Armada',
          handicap: 0,
        },
        {
          teamId: 1,
          allyTeamId: 1,
          teamLeader: 1,
          rgbColor: [0.9, 0.2, 0.2],
          side: 'Cortex',
          handicap: 0,
        },
      ],
      players: [
        {
          playerNum: 0,
          name: 'Alice',
          password: 'pw0',
          spectator: false,
          teamId: 0,
        },
        {
          playerNum: 1,
          name: 'Bob',
          password: 'pw1',
          spectator: false,
          teamId: 1,
        },
      ],
      ais: [],
    };

    const script = generateCustomStartScript(baseInput);
    expect(script).not.toContain('mapmetadata_startboxes_set');
    const match = script.match(/mapmetadata_startbox_override=([^;]+);/);
    expect(match).toBeTruthy();
    const encoded = match![1];
    expect(encoded).toBe(encodeStartboxOverride(allyTeams));

    const decoded = JSON.parse(
      zlib.inflateSync(Buffer.from(encoded, 'base64url')).toString('utf8'),
    ) as {
      startboxes: Array<{ poly: Array<{ x: number; y: number }> }>;
    };
    expect(decoded.startboxes).toEqual([
      {
        poly: [
          { x: 4, y: 4 },
          { x: 196, y: 4 },
          { x: 196, y: 64 },
          { x: 4, y: 64 },
        ],
      },
      {
        poly: [
          { x: 4, y: 136 },
          { x: 196, y: 136 },
          { x: 196, y: 196 },
          { x: 4, y: 196 },
        ],
      },
    ]);

    // Fixed startPosType (0) without startPoly should NOT emit mapmetadata_startbox_override
    const fixedScript = generateCustomStartScript({
      ...baseInput,
      startPosType: 0,
    });
    expect(fixedScript).not.toContain('mapmetadata_startbox_override');
    expect(fixedScript).not.toContain('mapmetadata_startboxes_set');
  });

  it('emits mapmetadata_startboxes_set (and not mapmetadata_startbox_override) when official startBoxesSetEncoded is set without startPoly', () => {
    const script = generateCustomStartScript({
      hostPort: 8452,
      gameType: 'Beyond All Reason test-28000',
      mapName: 'Supreme Isthmus v2.1',
      startPosType: 2,
      startBoxesSetEncoded: 'OFFICIAL_TEISERVER_SET_PAYLOAD',
      modOptions: {},
      allyTeams: [
        {
          allyTeamId: 0,
          startBox: { left: 0, top: 0.55, right: 0.45, bottom: 1 },
        },
        {
          allyTeamId: 1,
          startBox: { left: 0.55, top: 0, right: 1, bottom: 0.45 },
        },
      ],
      teams: [
        {
          teamId: 0,
          allyTeamId: 0,
          teamLeader: 0,
          rgbColor: [0.2, 0.5, 0.9],
          side: 'Armada',
          handicap: 0,
        },
        {
          teamId: 1,
          allyTeamId: 1,
          teamLeader: 1,
          rgbColor: [0.9, 0.2, 0.2],
          side: 'Cortex',
          handicap: 0,
        },
      ],
      players: [
        {
          playerNum: 0,
          name: 'Alice',
          password: 'pw0',
          spectator: false,
          teamId: 0,
        },
        {
          playerNum: 1,
          name: 'Bob',
          password: 'pw1',
          spectator: false,
          teamId: 1,
        },
      ],
      ais: [],
    });

    expect(script).toContain(
      'mapmetadata_startboxes_set=OFFICIAL_TEISERVER_SET_PAYLOAD;',
    );
    expect(script).not.toContain('mapmetadata_startbox_override');
  });

  it('emits clean NullAI blocks without empty Version=, deathmode=neverend, lane team ModOptions, and SW/NE StartRects for MOBA scripts', () => {
    const script = generateCustomStartScript({
      hostPort: 8452,
      gameType: 'MOBA Rift 0.1.0',
      mapName: 'Rifted_V2',
      startPosType: 2,
      modOptions: {
        deathmode: 'neverend',
        moba_mode: '1',
        moba_blue_lane_team: '1',
        moba_red_lane_team: '2',
      },
      allyTeams: [
        {
          allyTeamId: 0,
          startBox: { left: 0, top: 0.75, right: 0.25, bottom: 1 },
        },
        {
          allyTeamId: 1,
          startBox: { left: 0.75, top: 0, right: 1, bottom: 0.25 },
        },
      ],
      teams: [
        {
          teamId: 0,
          allyTeamId: 0,
          teamLeader: 0,
          rgbColor: [0.18, 0.56, 0.98],
          side: 'Armada',
          handicap: 0,
        },
        {
          teamId: 1,
          allyTeamId: 0,
          teamLeader: 0,
          rgbColor: [0.16, 0.56, 1.0],
          side: 'Armada',
          handicap: 0,
        },
        {
          teamId: 2,
          allyTeamId: 1,
          teamLeader: 0,
          rgbColor: [0.95, 0.22, 0.24],
          side: 'Cortex',
          handicap: 0,
        },
      ],
      players: [
        {
          playerNum: 0,
          name: 'Host',
          password: 'pw0',
          spectator: false,
          teamId: 0,
        },
      ],
      ais: [
        {
          aiIndex: 0,
          name: 'Blue_Lane',
          shortName: 'NullAI',
          version: '   ',
          hostPlayerNum: 0,
          teamId: 1,
        },
        {
          aiIndex: 1,
          name: 'Red_Lane',
          shortName: 'NullAI',
          hostPlayerNum: 0,
          teamId: 2,
        },
      ],
    });

    expect(script).toContain('MapName=Rifted_V2;');
    expect(script).toContain('deathmode=neverend;');
    expect(script).toContain('moba_blue_lane_team=1;');
    expect(script).toContain('moba_red_lane_team=2;');
    expect(script).toContain('StartRectTop=0.7500;');
    expect(script).toContain('StartRectLeft=0.7500;');
    expect(script).toMatch(
      /\[AI0\]\s*\{\s*Name=Blue_Lane;\s*ShortName=NullAI;\s*Host=0;\s*Team=1;\s*\}/,
    );
    expect(script).toMatch(
      /\[AI1\]\s*\{\s*Name=Red_Lane;\s*ShortName=NullAI;\s*Host=0;\s*Team=2;\s*\}/,
    );
    expect(script).not.toContain('Version=');
  });
});

describe('AutohostUdpServer', () => {
  it('keeps the winning ally team when player 3 sends a Recoil game-over packet', () => {
    // Size 4, player 3. Reading the fields in reverse would truncate the result to a draw.
    const gameOver = { type: 'SERVER_GAMEOVER', playerNum: 3, winningAllyTeams: [1] };
    expect(parseAutohostPacket(Buffer.from([AUTOHOST_EVENT_OPCODES.SERVER_GAMEOVER, 4, 3, 1])))
      .toEqual(gameOver);
    expect(parseAutohostPacket(makeGameOverPacket(3, [1]))).toEqual(gameOver);
  });

  it('parses all Recoil AutohostInterface binary events and round-trips commands', async () => {
    const server = new AutohostUdpServer();
    const port = await server.start();
    cleanups.push(() => server.close());

    const received: AutohostEvent[] = [];
    server.on('event', (ev: AutohostEvent) => {
      received.push(ev);
    });

    const client = dgram.createSocket('udp4');
    cleanups.push(
      () =>
        new Promise<void>((resolve) => {
          try {
            client.close(() => resolve());
          } catch {
            resolve();
          }
        }),
    );
    await new Promise<void>((resolve) => {
      client.bind(0, '127.0.0.1', () => resolve());
    });

    const send = (buf: Buffer) =>
      new Promise<void>((resolve, reject) => {
        client.send(buf, port, '127.0.0.1', (err) =>
          err ? reject(err) : resolve(),
        );
      });

    const gameIdHex = '00112233445566778899aabbccddeeff';
    await send(Buffer.from([AUTOHOST_EVENT_OPCODES.SERVER_STARTED]));
    await send(makePlayerJoinedPacket(0, 'Alice_1'));
    await send(makePlayerReadyPacket(0, 1));
    await send(makeStartPlayingPacket(gameIdHex, '20261218_match.sdfz'));
    await send(makePlayerChatPacket(0, 255, 'gl hf'));
    await send(Buffer.from([AUTOHOST_EVENT_OPCODES.PLAYER_DEFEATED, 1]));
    await send(Buffer.from([AUTOHOST_EVENT_OPCODES.SERVER_MESSAGE, ...Buffer.from('hello\0')]));
    await send(Buffer.from([AUTOHOST_EVENT_OPCODES.SERVER_WARNING, ...Buffer.from('warn\0')]));
    await send(makePlayerLeftPacket(0, 1));
    await send(makeGameOverPacket(0, [0, 2]));
    await send(Buffer.from([AUTOHOST_EVENT_OPCODES.SERVER_QUIT]));

    await new Promise<void>((resolve, reject) => {
      const deadline = setTimeout(
        () => reject(new Error('Timed out waiting for UDP events')),
        2000,
      );
      const check = () => {
        if (received.length >= 11) {
          clearTimeout(deadline);
          resolve();
        } else {
          setTimeout(check, 10);
        }
      };
      check();
    });

    expect(received).toEqual([
      { type: 'SERVER_STARTED' },
      { type: 'PLAYER_JOINED', playerNum: 0, name: 'Alice_1' },
      { type: 'PLAYER_READY', playerNum: 0, state: 1 },
      {
        type: 'SERVER_STARTPLAYING',
        gameId: gameIdHex,
        demoName: '20261218_match.sdfz',
      },
      { type: 'PLAYER_CHAT', playerNum: 0, dest: 255, text: 'gl hf' },
      { type: 'PLAYER_DEFEATED', playerNum: 1 },
      { type: 'SERVER_MESSAGE', text: 'hello' },
      { type: 'SERVER_WARNING', text: 'warn' },
      { type: 'PLAYER_LEFT', playerNum: 0, reason: 1 },
      { type: 'SERVER_GAMEOVER', playerNum: 0, winningAllyTeams: [0, 2] },
      { type: 'SERVER_QUIT' },
    ]);

    // Verify sendCommand('/forcestart') round-trip back to client socket
    const cmdReceived = new Promise<string>((resolve) => {
      client.once('message', (msg) => resolve(msg.toString('utf8')));
    });
    expect(server.sendCommand('/forcestart')).toBe(true);
    expect(await cmdReceived).toBe('/forcestart');
    expect(parseAutohostPacket(Buffer.alloc(0))).toBeNull();
  });
});

describe('MatchRunner custom mode', () => {
  function createStubEnvironment(options: {
    hasMapInitially?: boolean;
    hasGameInitially?: boolean;
  }) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bar-custom-runner-'));
    const barDir = path.join(root, 'bar');
    const cacheDir = path.join(root, 'cache');
    const tempBaseDir = path.join(root, 'matches');
    const engineDir = path.join(barDir, 'engine', 'recoil_2026.09.03');

    fs.mkdirSync(path.join(barDir, 'maps'), { recursive: true });
    fs.mkdirSync(path.join(barDir, 'games'), { recursive: true });
    fs.mkdirSync(path.join(cacheDir, 'games'), { recursive: true });
    fs.mkdirSync(engineDir, { recursive: true });
    fs.mkdirSync(tempBaseDir, { recursive: true });

    // Mutator/game archive in games/ to verify READONLY_BAR_DIRS includes 'games'
    fs.writeFileSync(
      path.join(barDir, 'games', 'bar_base_mutator.sdz'),
      'mutator-bar',
    );
    fs.writeFileSync(
      path.join(cacheDir, 'games', 'cached_mutator.sdz'),
      'mutator-cache',
    );

    if (options.hasMapInitially !== false) {
      fs.writeFileSync(
        path.join(barDir, 'maps', 'All_That_Glitters_v2.2.sd7'),
        'map',
      );
    }
    if (options.hasGameInitially !== false) {
      fs.writeFileSync(
        path.join(barDir, 'games', 'Beyond_All_Reason_test-28000.sdz'),
        'game',
      );
    }

    const prLogPath = path.join(root, 'pr-downloader.log');
    const stubPrDownloader = path.join(root, 'stub-pr-downloader.sh');
    fs.writeFileSync(
      stubPrDownloader,
      [
        '#!/usr/bin/env sh',
        `echo "$*" >> ${JSON.stringify(prLogPath)}`,
        'exit 0',
        '',
      ].join('\n'),
      { mode: 0o755 },
    );

    const stubHeadless = path.join(root, 'stub-headless.sh');
    fs.writeFileSync(
      stubHeadless,
      [
        '#!/usr/bin/env sh',
        'trap "exit 0" TERM INT',
        'while true; do sleep 0.05; done',
        '',
      ].join('\n'),
      { mode: 0o755 },
    );

    return {
      root,
      barDir,
      cacheDir,
      tempBaseDir,
      engineDir,
      prLogPath,
      stubPrDownloader,
      stubHeadless,
    };
  }

  it('runs ensureAssets unconditionally, links games/, defers worker spawn until human joins, handles forceStart(), and shuts down cleanly on SERVER_GAMEOVER + PLAYER_LEFT', async () => {
    const env = createStubEnvironment({
      hasMapInitially: false,
      hasGameInitially: true,
    });
    cleanups.push(() => {
      fs.rmSync(env.root, { recursive: true, force: true });
    });

    const udpCommandsPath = path.join(env.root, 'udp-commands.log');
    const workerStartCheckPath = path.join(env.root, 'worker-spawned.txt');

    // Node stub for spring-dedicated that speaks AutohostInterface UDP protocol
    const stubDedicated = path.join(env.root, 'stub-dedicated.mjs');
    fs.writeFileSync(
      stubDedicated,
      [
        '#!/usr/bin/env node',
        "import dgram from 'node:dgram';",
        "import fs from 'node:fs';",
        "import path from 'node:path';",
        '',
        'const args = process.argv.slice(2);',
        "const isoIdx = args.indexOf('--isolation-dir');",
        'const isoDir = args[isoIdx + 1];',
        "const cfg = fs.readFileSync(path.join(isoDir, 'springsettings.cfg'), 'utf8');",
        'const portMatch = cfg.match(/AutohostPort\\s*=\\s*(\\d+)/);',
        'const autohostPort = Number(portMatch[1]);',
        '',
        "const sock = dgram.createSocket('udp4');",
        "sock.on('message', (msg) => {",
        `  fs.appendFileSync(${JSON.stringify(udpCommandsPath)}, msg.toString('utf8') + '\\n');`,
        "  if (msg.toString('utf8') === '/forcestart') {",
        '    // Emit SERVER_STARTPLAYING',
        '    const buf = Buffer.alloc(25);',
        '    buf.writeUInt8(2, 0);',
        '    buf.writeUInt32LE(25, 1);',
        "    buf.write('demo', 21);",
        "    sock.send(buf, autohostPort, '127.0.0.1');",
        '    setTimeout(() => {',
        '      // Emit SERVER_GAMEOVER (player=0, winningAllyTeams=[0])',
        "      sock.send(Buffer.from([3, 0, 4, 0]), autohostPort, '127.0.0.1');",
        '    }, 80);',
        '    setTimeout(() => {',
        '      // Human player 0 disconnects (reason=1 left)',
        "      sock.send(Buffer.from([11, 0, 1]), autohostPort, '127.0.0.1');",
        '    }, 140);',
        '    setTimeout(() => {',
        '      // Emit SERVER_QUIT and exit cleanly',
        "      sock.send(Buffer.from([1]), autohostPort, '127.0.0.1');",
        '      setTimeout(() => process.exit(0), 30);',
        '    }, 240);',
        '  }',
        '});',
        '',
        "sock.bind(0, '127.0.0.1', () => {",
        '  // 1. Send SERVER_STARTED',
        "  sock.send(Buffer.from([0]), autohostPort, '127.0.0.1');",
        '  // 2. Wait briefly so test verifies workers are NOT yet spawned before human joins',
        '  setTimeout(() => {',
        '    const nameBuf = Buffer.from("Alice_1\\0");',
        '    const joinBuf = Buffer.alloc(2 + nameBuf.length);',
        '    joinBuf.writeUInt8(10, 0);',
        '    joinBuf.writeUInt8(0, 1);',
        '    nameBuf.copy(joinBuf, 2);',
        "    sock.send(joinBuf, autohostPort, '127.0.0.1');",
        '  }, 150);',
        '  setTimeout(() => {',
        '    // PLAYER_READY(0, 1)',
        "    sock.send(Buffer.from([12, 0, 1]), autohostPort, '127.0.0.1');",
        "    console.log('Player Alice_1 finished loading and is now ingame');",
        '  }, 210);',
        '});',
        "process.on('SIGTERM', () => process.exit(0));",
        '',
      ].join('\n'),
      { mode: 0o755 },
    );

    const runner = new MatchRunner({
      barDataDir: env.barDir,
      assetCacheDir: env.cacheDir,
      dedicatedBin: stubDedicated,
      headlessBin: env.stubHeadless,
      prDownloaderBin: env.stubPrDownloader,
      tempBaseDir: env.tempBaseDir,
      startupTimeoutMs: 5_000,
      stopGraceMs: 300,
      workerSpawnStaggerMs: 0,
    });
    cleanups.push(() => runner.stop());

    const states: MatchStateEvent[] = [];
    runner.on('state', (ev: MatchStateEvent) => {
      states.push(ev);
    });

    const hostPort = await pickFreeUdpPort();
    await runner.start({
      roomId: 'custom-room-1',
      mode: 'custom',
      engineVersion: '2026.09.03',
      gameType: 'Beyond All Reason test-28000',
      mapName: 'All That Glitters v2.2',
      hostPort,
      customHumanPlayerNums: [0],
      customWorkers: [
        {
          workerIndex: 0,
          playerNum: 1,
          name: 'BAR_Worker_0',
          password: 'wpw',
        },
      ],
      customScriptInput: {
        gameType: 'Beyond All Reason test-28000',
        mapName: 'All That Glitters v2.2',
        startPosType: 2,
        modOptions: { multiplier_resourceincome: '1' },
        allyTeams: [
          {
            allyTeamId: 0,
            startBox: { left: 0, top: 0, right: 0.4, bottom: 1 },
          },
          {
            allyTeamId: 1,
            startBox: { left: 0.6, top: 0, right: 1, bottom: 1 },
          },
        ],
        teams: [
          {
            teamId: 0,
            allyTeamId: 0,
            teamLeader: 0,
            rgbColor: [0.2, 0.5, 0.9],
            side: 'Armada',
            handicap: 0,
          },
          {
            teamId: 1,
            allyTeamId: 1,
            teamLeader: 1,
            rgbColor: [0.9, 0.2, 0.2],
            side: 'Cortex',
            handicap: 0,
          },
        ],
        players: [
          {
            playerNum: 0,
            name: 'Alice 1',
            password: 'pw0',
            spectator: false,
            teamId: 0,
          },
          {
            playerNum: 1,
            name: 'BAR_Worker_0',
            password: 'wpw',
            spectator: false,
            teamId: 1,
          },
        ],
        ais: [
          {
            aiIndex: 0,
            name: 'BARb_1',
            shortName: 'BARb',
            hostPlayerNum: 1,
            teamId: 1,
          },
        ],
      },
    });

    const workDir = runner.getWorkDir()!;
    expect(workDir).toBeTruthy();

    // Verify ensureAssets ran pr-downloader even before workers spawned
    expect(fs.existsSync(env.prLogPath)).toBe(true);
    expect(fs.readFileSync(env.prLogPath, 'utf8')).toContain(
      '--download-map All That Glitters v2.2',
    );

    // Verify games/ mutator symlinks exist in server isolation dir & worker dir
    expect(
      fs.existsSync(path.join(workDir, 'server', 'games', 'bar_base_mutator.sdz')),
    ).toBe(true);
    expect(
      fs.existsSync(path.join(workDir, 'server', 'games', 'cached_mutator.sdz')),
    ).toBe(true);
    expect(
      fs.existsSync(path.join(workDir, 'worker-0', 'games', 'bar_base_mutator.sdz')),
    ).toBe(true);

    // Verify custom worker dir does NOT use within_reason_ai_worker.lua
    expect(
      fs.existsSync(
        path.join(workDir, 'worker-0', 'LuaUI', 'Widgets', 'within_reason_ai_worker.lua'),
      ),
    ).toBe(false);
    const workerScript = fs.readFileSync(
      path.join(workDir, 'worker-0', 'script.txt'),
      'utf8',
    );
    expect(workerScript).toContain('MyPlayerName=BAR_Worker_0;');

    // Verify deferred worker spawn: right after WAITING_FOR_CLIENTS, workerCount is still 0!
    expect(runner.getStatus()).toBe('WAITING_FOR_CLIENTS');
    expect(runner.getWorkerCount()).toBe(0);
    fs.writeFileSync(workerStartCheckPath, String(runner.getWorkerCount()));

    // Wait for human PLAYER_JOINED -> deferred worker spawns & PLAYER_READY
    await new Promise<void>((resolve, reject) => {
      const deadline = setTimeout(
        () => reject(new Error('Timed out waiting for deferred worker & player loaded')),
        4000,
      );
      const poll = () => {
        const t = runner.getTelemetry();
        if (runner.getWorkerCount() === 1 && t.playerStates?.[0] === 'loaded') {
          clearTimeout(deadline);
          resolve();
        } else {
          setTimeout(poll, 20);
        }
      };
      poll();
    });

    expect(runner.getTelemetry().connectedPlayerNums).toContain(0);

    // Call forceStart() -> sends /forcestart over UDP -> SERVER_STARTPLAYING -> LIVE
    await runner.forceStart();

    await new Promise<void>((resolve, reject) => {
      const deadline = setTimeout(
        () => reject(new Error('Timed out waiting for STOPPED after gameOver')),
        5000,
      );
      const poll = () => {
        if (runner.getStatus() === 'STOPPED') {
          clearTimeout(deadline);
          resolve();
        } else {
          setTimeout(poll, 20);
        }
      };
      poll();
    });

    // Verify /forcestart was received by stub spring-dedicated over UDP
    expect(fs.readFileSync(udpCommandsPath, 'utf8')).toContain('/forcestart');

    // Verify state transitions included WAITING_FOR_CLIENTS -> LIVE -> STOPPED
    const statuses = states.map((s) => s.status);
    expect(statuses).toContain('WAITING_FOR_CLIENTS');
    expect(statuses).toContain('LIVE');
    expect(statuses[statuses.length - 1]).toBe('STOPPED');

    // Verify temp workDir cleaned up completely
    expect(fs.existsSync(workDir)).toBe(false);
    expect(runner.getChildPids()).toEqual([]);
  });

  it('spawns AI workers immediately when there are 0 humans (AI-only match) and transitions cleanly on SERVER_GAMEOVER + SERVER_QUIT', async () => {
    const env = createStubEnvironment({
      hasMapInitially: true,
      hasGameInitially: true,
    });
    cleanups.push(() => {
      fs.rmSync(env.root, { recursive: true, force: true });
    });

    const stubDedicated = path.join(env.root, 'stub-dedicated-ai-only.mjs');
    fs.writeFileSync(
      stubDedicated,
      [
        '#!/usr/bin/env node',
        "import dgram from 'node:dgram';",
        "import fs from 'node:fs';",
        "import path from 'node:path';",
        '',
        'const args = process.argv.slice(2);',
        "const isoDir = args[args.indexOf('--isolation-dir') + 1];",
        "const cfg = fs.readFileSync(path.join(isoDir, 'springsettings.cfg'), 'utf8');",
        'const autohostPort = Number(cfg.match(/AutohostPort\\s*=\\s*(\\d+)/)[1]);',
        "const sock = dgram.createSocket('udp4');",
        "sock.bind(0, '127.0.0.1', () => {",
        "  console.log('[DedicatedServer] Server started on port 8452');",
        "  sock.send(Buffer.from([0]), autohostPort, '127.0.0.1');",
        '  setTimeout(() => {',
        '    const buf = Buffer.alloc(25);',
        '    buf.writeUInt8(2, 0);',
        '    buf.writeUInt32LE(25, 1);',
        "    sock.send(buf, autohostPort, '127.0.0.1');",
        '  }, 80);',
        '  setTimeout(() => {',
        "    sock.send(Buffer.from([3, 0, 4, 0]), autohostPort, '127.0.0.1');",
        '  }, 150);',
        '  setTimeout(() => {',
        "    sock.send(Buffer.from([1]), autohostPort, '127.0.0.1');",
        '    setTimeout(() => process.exit(0), 30);',
        '  }, 220);',
        '});',
        "process.on('SIGTERM', () => process.exit(0));",
        '',
      ].join('\n'),
      { mode: 0o755 },
    );

    const runner = new MatchRunner({
      barDataDir: env.barDir,
      assetCacheDir: env.cacheDir,
      dedicatedBin: stubDedicated,
      headlessBin: env.stubHeadless,
      tempBaseDir: env.tempBaseDir,
      startupTimeoutMs: 5_000,
      stopGraceMs: 300,
      workerSpawnStaggerMs: 0,
    });
    cleanups.push(() => runner.stop());

    await runner.start({
      roomId: 'custom-ai-only',
      mode: 'custom',
      engineVersion: '2026.09.03',
      gameType: 'Beyond All Reason test-28000',
      mapName: 'All That Glitters v2.2',
      hostPort: await pickFreeUdpPort(),
      customHumanPlayerNums: [],
      customWorkers: [
        {
          workerIndex: 0,
          playerNum: 0,
          name: 'BAR_Worker_0',
          password: 'wpw',
        },
      ],
      customScriptInput: {
        gameType: 'Beyond All Reason test-28000',
        mapName: 'All That Glitters v2.2',
        startPosType: 2,
        modOptions: {},
        allyTeams: [
          { allyTeamId: 0, startBox: { left: 0, top: 0, right: 0.5, bottom: 1 } },
          { allyTeamId: 1, startBox: { left: 0.5, top: 0, right: 1, bottom: 1 } },
        ],
        teams: [
          {
            teamId: 0,
            allyTeamId: 0,
            teamLeader: 0,
            rgbColor: [0.2, 0.5, 0.9],
            side: 'Armada',
            handicap: 0,
          },
          {
            teamId: 1,
            allyTeamId: 1,
            teamLeader: 0,
            rgbColor: [0.9, 0.2, 0.2],
            side: 'Cortex',
            handicap: 0,
          },
        ],
        players: [
          {
            playerNum: 0,
            name: 'BAR_Worker_0',
            password: 'wpw',
            spectator: false,
            teamId: 0,
          },
        ],
        ais: [
          {
            aiIndex: 0,
            name: 'BARb_0',
            shortName: 'BARb',
            hostPlayerNum: 0,
            teamId: 0,
          },
          {
            aiIndex: 1,
            name: 'BARb_1',
            shortName: 'BARb',
            hostPlayerNum: 0,
            teamId: 1,
          },
        ],
      },
    });

    // Workers should have spawned immediately during start() since customHumanPlayerNums is empty
    expect(runner.getWorkerCount()).toBe(1);

    await new Promise<void>((resolve, reject) => {
      const deadline = setTimeout(
        () => reject(new Error('Timed out waiting for AI-only match STOPPED')),
        4000,
      );
      const poll = () => {
        if (runner.getStatus() === 'STOPPED') {
          clearTimeout(deadline);
          resolve();
        } else {
          setTimeout(poll, 20);
        }
      };
      poll();
    });

    expect(runner.getStatus()).toBe('STOPPED');
  });

  it('pre-seeds ArchiveCache into dedicated server dir, persists updated cache on SERVER_STARTED, and includes infolog tail on timeout', async () => {
    const env = createStubEnvironment({
      hasMapInitially: true,
      hasGameInitially: true,
    });
    cleanups.push(() => fs.rmSync(env.root, { recursive: true, force: true }));

    // Seed an existing ArchiveCache22.lua in assetCacheDir/cache
    const sharedCacheDir = path.join(env.cacheDir, 'cache');
    fs.mkdirSync(sharedCacheDir, { recursive: true });
    fs.writeFileSync(
      path.join(sharedCacheDir, 'ArchiveCache22.lua'),
      '-- initial seeded cache\n',
      'utf8',
    );

    const observedCachePath = path.join(env.root, 'observed_seed.txt');
    const stubDedicated = path.join(env.root, 'stub-dedicated-cache.mjs');
    fs.writeFileSync(
      stubDedicated,
      [
        '#!/usr/bin/env node',
        "import dgram from 'node:dgram';",
        "import fs from 'node:fs';",
        "import path from 'node:path';",
        "const isoIdx = process.argv.indexOf('--isolation-dir');",
        'const isoDir = process.argv[isoIdx + 1];',
        'const cacheFile = path.join(isoDir, "cache", "ArchiveCache22.lua");',
        `fs.writeFileSync(${JSON.stringify(observedCachePath)}, fs.existsSync(cacheFile) ? fs.readFileSync(cacheFile, "utf8") : "MISSING", "utf8");`,
        'fs.mkdirSync(path.dirname(cacheFile), { recursive: true });',
        'fs.writeFileSync(cacheFile, "-- updated by dedicated server\\n", "utf8");',
        'const scriptPath = process.argv[process.argv.length - 1];',
        'const scriptText = fs.readFileSync(scriptPath, "utf8");',
        'const m = scriptText.match(/AutohostPort=(\\d+);/);',
        'const autohostPort = Number(m[1]);',
        "const sock = dgram.createSocket('udp4');",
        'sock.bind(0, "127.0.0.1", () => {',
        "  sock.send(Buffer.from([0]), autohostPort, '127.0.0.1');",
        '});',
        "process.on('SIGTERM', () => process.exit(0));",
        '',
      ].join('\n'),
      { mode: 0o755 },
    );

    const runner = new MatchRunner({
      barDataDir: env.barDir,
      assetCacheDir: env.cacheDir,
      dedicatedBin: stubDedicated,
      headlessBin: env.stubHeadless,
      tempBaseDir: env.tempBaseDir,
      startupTimeoutMs: 5_000,
      stopGraceMs: 300,
    });
    cleanups.push(() => runner.stop());

    const baseScriptInput = {
      gameType: 'Beyond All Reason test-28000',
      mapName: 'All That Glitters v2.2',
      startPosType: 2 as const,
      modOptions: {},
      allyTeams: [
        { allyTeamId: 0, startBox: { left: 0, top: 0, right: 0.5, bottom: 1 } },
        { allyTeamId: 1, startBox: { left: 0.5, top: 0, right: 1, bottom: 1 } },
      ],
      teams: [
        {
          teamId: 0,
          allyTeamId: 0,
          teamLeader: 0,
          rgbColor: [0.2, 0.5, 0.9] as [number, number, number],
          side: 'Armada' as const,
          handicap: 0,
        },
      ],
      players: [
        {
          playerNum: 0,
          name: 'HostPlayer',
          password: 'pw',
          spectator: false,
          teamId: 0,
        },
      ],
      ais: [],
    };

    await runner.start({
      roomId: 'custom-cache-seed',
      mode: 'custom',
      engineVersion: '2026.09.03',
      gameType: baseScriptInput.gameType,
      mapName: baseScriptInput.mapName,
      hostPort: await pickFreeUdpPort(),
      customHumanPlayerNums: [0],
      customWorkers: [],
      customScriptInput: baseScriptInput,
    });

    expect(fs.readFileSync(observedCachePath, 'utf8')).toBe(
      '-- initial seeded cache\n',
    );
    expect(
      fs.readFileSync(path.join(sharedCacheDir, 'ArchiveCache22.lua'), 'utf8'),
    ).toBe('-- updated by dedicated server\n');

    await runner.stop();

    // Also verify timeout error appends dedicated infolog.txt tail
    const stubTimeout = path.join(env.root, 'stub-dedicated-timeout.mjs');
    fs.writeFileSync(
      stubTimeout,
      [
        '#!/usr/bin/env node',
        "import fs from 'node:fs';",
        "import path from 'node:path';",
        "const isoIdx = process.argv.indexOf('--isolation-dir');",
        'const isoDir = process.argv[isoIdx + 1];',
        'fs.writeFileSync(path.join(isoDir, "infolog.txt"), "[DedicatedServer] scanning maps/rifted_v2.sd7...\\n", "utf8");',
        'setInterval(() => {}, 1000);',
        '',
      ].join('\n'),
      { mode: 0o755 },
    );

    const slowRunner = new MatchRunner({
      barDataDir: env.barDir,
      assetCacheDir: env.cacheDir,
      dedicatedBin: stubTimeout,
      headlessBin: env.stubHeadless,
      tempBaseDir: env.tempBaseDir,
      startupTimeoutMs: 400,
      stopGraceMs: 200,
    });
    cleanups.push(() => slowRunner.stop());

    await expect(
      slowRunner.start({
        roomId: 'custom-timeout-infolog',
        mode: 'custom',
        engineVersion: '2026.09.03',
        gameType: baseScriptInput.gameType,
        mapName: baseScriptInput.mapName,
        hostPort: await pickFreeUdpPort(),
        customHumanPlayerNums: [0],
        customWorkers: [],
        customScriptInput: baseScriptInput,
      }),
    ).rejects.toThrow(/scanning maps\/rifted_v2\.sd7/);
  });

  it('authorizes live spectators via /adduser over Autohost UDP and remaps telemetry playerNum to room slotPlayerNum', async () => {
    const env = createStubEnvironment({
      hasMapInitially: true,
      hasGameInitially: true,
    });
    cleanups.push(() => fs.rmSync(env.root, { recursive: true, force: true }));
    const receivedCmdPath = path.join(env.root, 'autohost-cmds.log');
    const stubDedicated = path.join(env.root, 'stub-dedicated-live-spec.mjs');
    fs.writeFileSync(
      stubDedicated,
      [
        '#!/usr/bin/env node',
        "import dgram from 'node:dgram';",
        "import fs from 'node:fs';",
        "const scriptPath = process.argv[process.argv.length - 1];",
        "const text = fs.readFileSync(scriptPath, 'utf8');",
        "const portMatch = /AutohostPort=(\\d+);/.exec(text);",
        'const port = Number(portMatch[1]);',
        "const sock = dgram.createSocket('udp4');",
        'sock.bind(0, "127.0.0.1", () => {',
        '  // Emit SERVER_STARTED (0) then valid SERVER_STARTPLAYING (2)',
        '  sock.send(Buffer.from([0]), port, "127.0.0.1");',
        '  setTimeout(() => {',
        '    const demo = Buffer.from("live.sdfz\\0", "utf8");',
        '    const pkt = Buffer.alloc(21 + demo.length);',
        '    pkt.writeUInt8(2, 0);',
        '    pkt.writeUInt32LE(pkt.length, 1);',
        '    demo.copy(pkt, 21);',
        '    sock.send(pkt, port, "127.0.0.1");',
        '  }, 40);',
        '});',
        "sock.on('message', (msg) => {",
        "  const cmd = msg.toString('utf8').replace(/\\0+$/, '').trim();",
        `  fs.appendFileSync(${JSON.stringify(receivedCmdPath)}, cmd + '\\n', 'utf8');`,
        "  if (cmd.startsWith('/adduser ')) {",
        "    const parts = cmd.split(/\\s+/);",
        '    const name = parts[1];',
        '    // Simulate spring-dedicated assigning engine playerNum=2 for the mid-game spectator',
        '    const joinPkt = Buffer.concat([Buffer.from([10, 2]), Buffer.from(name, "utf8")]);',
        '    sock.send(joinPkt, port, "127.0.0.1");',
        '    setTimeout(() => {',
        '      // PLAYER_READY (12), playerNum=2, state=1',
        '      sock.send(Buffer.from([12, 2, 1]), port, "127.0.0.1");',
        '    }, 30);',
        '    setTimeout(() => {',
        '      // PLAYER_LEFT (11), playerNum=2, reason=1',
        '      sock.send(Buffer.from([11, 2, 1]), port, "127.0.0.1");',
        '    }, 80);',
        '  }',
        '});',
        'setInterval(() => {}, 1000);',
        '',
      ].join('\n'),
      { mode: 0o755 },
    );

    const runner = new MatchRunner({
      barDataDir: env.barDir,
      assetCacheDir: env.cacheDir,
      dedicatedBin: stubDedicated,
      headlessBin: env.stubHeadless,
      tempBaseDir: env.tempBaseDir,
      startupTimeoutMs: 5000,
      stopGraceMs: 200,
    });
    cleanups.push(() => runner.stop());

    const states: MatchStateEvent[] = [];
    const telemetryEvents: MatchTelemetry[] = [];
    runner.on('state', (ev) => states.push(ev));
    runner.on('telemetry', (t) => telemetryEvents.push(t));

    const waitUntil = (pred: () => boolean, timeoutMs = 2000) =>
      new Promise<void>((resolve, reject) => {
        const deadline = Date.now() + timeoutMs;
        const poll = () => {
          if (pred()) {
            resolve();
          } else if (Date.now() > deadline) {
            reject(new Error('Timed out waiting for condition'));
          } else {
            setTimeout(poll, 15);
          }
        };
        poll();
      });

    await runner.start({
      roomId: 'custom-live-spec',
      mode: 'custom',
      engineVersion: '2026.09.03',
      gameType: 'Beyond All Reason test-28000',
      mapName: 'All That Glitters v2.2',
      hostPort: await pickFreeUdpPort(),
      customHumanPlayerNums: [0],
      customWorkers: [],
      customScriptInput: {
        mapName: 'All That Glitters v2.2',
        gameType: 'Beyond All Reason test-28000',
        startPosType: 2,
        modOptions: {},
        allyTeams: [
          { allyTeamId: 0, startBox: { left: 0, top: 0, right: 0.3, bottom: 1 } },
        ],
        teams: [
          {
            teamId: 0,
            allyTeamId: 0,
            teamLeader: 0,
            rgbColor: [0.2, 0.5, 0.9],
            side: 'Armada',
            handicap: 0,
          },
        ],
        players: [
          {
            playerNum: 0,
            name: 'HostPlayer',
            password: 'pw',
            spectator: false,
            teamId: 0,
          },
        ],
        ais: [],
      },
    });

    await waitUntil(() => states.some((s) => s.status === 'LIVE'), 2000);

    expect(runner.addLiveSpectator('Late Spec', 'deadbeef1234', 10)).toBe(true);

    await waitUntil(
      () =>
        telemetryEvents.some(
          (t) =>
            t.connectedPlayerNums.includes(10) &&
            t.playerStates?.[10] === 'ingame',
        ),
      2000,
    );
    await waitUntil(
      () =>
        telemetryEvents.some(
          (t) =>
            !t.connectedPlayerNums.includes(10) &&
            t.playerStates?.[10] === 'disconnected',
        ),
      2000,
    );

    expect(fs.readFileSync(receivedCmdPath, 'utf8')).toContain(
      '/adduser Late_Spec deadbeef1234 1',
    );
    await runner.stop();
  });

  async function setupControlledAutoStartTest(options: {
    startPosType: 0 | 2;
    autoForceStartDelayMs?: number;
    withAiWorker?: boolean;
  }) {
    const env = createStubEnvironment({
      hasMapInitially: true,
      hasGameInitially: true,
    });
    cleanups.push(() => fs.rmSync(env.root, { recursive: true, force: true }));

    const udpCommandsPath = path.join(env.root, 'autohost-cmds.log');
    const ctrlPortPath = path.join(env.root, 'ctrl-port.txt');
    const stubDedicated = path.join(env.root, 'stub-dedicated-ctrl.mjs');
    fs.writeFileSync(
      stubDedicated,
      [
        '#!/usr/bin/env node',
        "import dgram from 'node:dgram';",
        "import fs from 'node:fs';",
        "import path from 'node:path';",
        'const args = process.argv.slice(2);',
        "const isoDir = args[args.indexOf('--isolation-dir') + 1];",
        "const cfg = fs.readFileSync(path.join(isoDir, 'springsettings.cfg'), 'utf8');",
        'const autohostPort = Number(cfg.match(/AutohostPort\\s*=\\s*(\\d+)/)[1]);',
        "const sock = dgram.createSocket('udp4');",
        "const ctrl = dgram.createSocket('udp4');",
        "sock.on('message', (msg) => {",
        `  fs.appendFileSync(${JSON.stringify(udpCommandsPath)}, msg.toString('utf8') + '\\n');`,
        '});',
        "ctrl.on('message', (msg) => {",
        "  sock.send(msg, autohostPort, '127.0.0.1');",
        '});',
        "sock.bind(0, '127.0.0.1', () => {",
        "  ctrl.bind(0, '127.0.0.1', () => {",
        `    fs.writeFileSync(${JSON.stringify(ctrlPortPath)}, String(ctrl.address().port), 'utf8');`,
        "    sock.send(Buffer.from([0]), autohostPort, '127.0.0.1');",
        '  });',
        '});',
        "process.on('SIGTERM', () => process.exit(0));",
        '',
      ].join('\n'),
      { mode: 0o755 },
    );

    const runner = new MatchRunner({
      barDataDir: env.barDir,
      assetCacheDir: env.cacheDir,
      dedicatedBin: stubDedicated,
      headlessBin: env.stubHeadless,
      prDownloaderBin: env.stubPrDownloader,
      tempBaseDir: env.tempBaseDir,
      startupTimeoutMs: 5_000,
      stopGraceMs: 200,
      workerSpawnStaggerMs: 0,
      autoForceStartDelayMs: options.autoForceStartDelayMs ?? 60,
    });
    cleanups.push(() => runner.stop());

    const players = [
      {
        playerNum: 0,
        name: 'Alex',
        password: 'pw0',
        spectator: false,
        teamId: 0,
      },
      options.withAiWorker
        ? {
            playerNum: 1,
            name: 'BAR_Worker_0',
            password: 'wpw',
            spectator: false,
            teamId: 1,
          }
        : {
            playerNum: 1,
            name: 'Oxy',
            password: 'pw1',
            spectator: false,
            teamId: 0,
          },
    ];

    const teams = options.withAiWorker
      ? [
          {
            teamId: 0,
            allyTeamId: 0,
            teamLeader: 0,
            rgbColor: [0.2, 0.5, 0.9] as [number, number, number],
            side: 'Armada' as const,
            handicap: 0,
          },
          {
            teamId: 1,
            allyTeamId: 1,
            teamLeader: 1,
            rgbColor: [0.9, 0.2, 0.2] as [number, number, number],
            side: 'Cortex' as const,
            handicap: 0,
          },
        ]
      : [
          {
            teamId: 0,
            allyTeamId: 0,
            teamLeader: 0,
            rgbColor: [0.2, 0.5, 0.9] as [number, number, number],
            side: 'Armada' as const,
            handicap: 0,
          },
        ];

    await runner.start({
      roomId: `custom-autostart-${options.startPosType}`,
      mode: 'custom',
      engineVersion: '2026.09.03',
      gameType: 'Beyond All Reason test-28000',
      mapName: 'All That Glitters v2.2',
      hostPort: await pickFreeUdpPort(),
      customHumanPlayerNums: options.withAiWorker ? [0] : [0, 1],
      customWorkers: options.withAiWorker
        ? [
            {
              workerIndex: 0,
              playerNum: 1,
              name: 'BAR_Worker_0',
              password: 'wpw',
            },
          ]
        : [],
      customScriptInput: {
        mapName: 'All That Glitters v2.2',
        gameType: 'Beyond All Reason test-28000',
        startPosType: options.startPosType,
        modOptions: {},
        allyTeams: options.withAiWorker
          ? [
              { allyTeamId: 0, startBox: { left: 0, top: 0, right: 0.4, bottom: 1 } },
              { allyTeamId: 1, startBox: { left: 0.6, top: 0, right: 1, bottom: 1 } },
            ]
          : [
              { allyTeamId: 0, startBox: { left: 0, top: 0, right: 1, bottom: 1 } },
            ],
        teams,
        players,
        ais: options.withAiWorker
          ? [
              {
                aiIndex: 0,
                name: 'BARb_1',
                shortName: 'BARb',
                hostPlayerNum: 1,
                teamId: 1,
              },
            ]
          : [],
      },
    });

    const ctrlPort = Number(fs.readFileSync(ctrlPortPath, 'utf8').trim());
    const sender = dgram.createSocket('udp4');
    cleanups.push(
      () =>
        new Promise<void>((resolve) => {
          try {
            sender.close(() => resolve());
          } catch {
            resolve();
          }
        }),
    );

    const sendPacket = (pkt: Buffer) =>
      new Promise<void>((resolve, reject) => {
        sender.send(pkt, ctrlPort, '127.0.0.1', (err) =>
          err ? reject(err) : resolve(),
        );
      });

    const readCommands = () =>
      fs.existsSync(udpCommandsPath)
        ? fs
            .readFileSync(udpCommandsPath, 'utf8')
            .split(/\r?\n/)
            .filter(Boolean)
        : [];

    const waitUntil = (pred: () => boolean, timeoutMs = 2000) =>
      new Promise<void>((resolve, reject) => {
        const deadline = Date.now() + timeoutMs;
        const poll = () => {
          if (pred()) {
            resolve();
          } else if (Date.now() > deadline) {
            reject(new Error('Timed out waiting for condition'));
          } else {
            setTimeout(poll, 15);
          }
        };
        poll();
      });

    return { runner, sendPacket, readCommands, waitUntil };
  }

  it('auto-sends /forcestart for StartPosType=0 only after all 2 human players emit PLAYER_JOINED', async () => {
    const { runner, sendPacket, readCommands, waitUntil } =
      await setupControlledAutoStartTest({
        startPosType: 0,
        autoForceStartDelayMs: 60,
      });

    await sendPacket(makePlayerJoinedPacket(0, 'Alex'));
    await new Promise((r) => setTimeout(r, 140));
    expect(readCommands()).not.toContain('/forcestart');

    await sendPacket(makePlayerJoinedPacket(1, 'Oxy'));
    await waitUntil(() => readCommands().includes('/forcestart'));
    expect(runner.getTelemetry().recentLogs).toContain(
      '[Match] All expected players loaded (Fixed start) — sending /forcestart',
    );
    await runner.stop();
  });

  it('cancels pending auto-/forcestart if a player emits PLAYER_LEFT during the settle delay', async () => {
    const { runner, sendPacket } = await setupControlledAutoStartTest({
      startPosType: 0,
      autoForceStartDelayMs: 180,
    });

    await sendPacket(makePlayerJoinedPacket(0, 'Alex'));
    await sendPacket(makePlayerJoinedPacket(1, 'Oxy'));
    await new Promise((r) => setTimeout(r, 40));
    await sendPacket(makePlayerLeftPacket(1, 1));
    await new Promise((r) => setTimeout(r, 250));

    expect(
      runner
        .getTelemetry()
        .recentLogs.some((l) => l.includes('sending /forcestart')),
    ).toBe(false);
    await runner.stop();
  });

  it('waits for both human and AI worker PLAYER_JOINED before auto-sending /forcestart for StartPosType=0', async () => {
    const { runner, sendPacket, readCommands, waitUntil } =
      await setupControlledAutoStartTest({
        startPosType: 0,
        autoForceStartDelayMs: 60,
        withAiWorker: true,
      });

    await sendPacket(makePlayerJoinedPacket(0, 'Alex'));
    await waitUntil(() => runner.getWorkerCount() === 1);
    await new Promise((r) => setTimeout(r, 140));
    expect(readCommands()).not.toContain('/forcestart');

    await sendPacket(makePlayerJoinedPacket(1, 'BAR_Worker_0'));
    await waitUntil(() => readCommands().includes('/forcestart'));
    await runner.stop();
  });

  it('does NOT auto-send /forcestart for StartPosType=2 (ChooseInGame) even after all players join', async () => {
    const { runner, sendPacket, readCommands } =
      await setupControlledAutoStartTest({
        startPosType: 2,
        autoForceStartDelayMs: 50,
      });

    await sendPacket(makePlayerJoinedPacket(0, 'Alex'));
    await sendPacket(makePlayerJoinedPacket(1, 'Oxy'));
    await new Promise((r) => setTimeout(r, 180));

    expect(readCommands()).not.toContain('/forcestart');
    await runner.stop();
  });

  it('cancels pending auto-/forcestart timer cleanly when SERVER_STARTPLAYING arrives first', async () => {
    const { runner, sendPacket, readCommands, waitUntil } =
      await setupControlledAutoStartTest({
        startPosType: 0,
        autoForceStartDelayMs: 180,
      });

    await sendPacket(makePlayerJoinedPacket(0, 'Alex'));
    await sendPacket(makePlayerJoinedPacket(1, 'Oxy'));
    await new Promise((r) => setTimeout(r, 40));
    await sendPacket(
      makeStartPlayingPacket('00112233445566778899aabbccddeeff', 'auto.sdfz'),
    );
    await waitUntil(() => runner.getStatus() === 'LIVE');
    await new Promise((r) => setTimeout(r, 250));

    expect(readCommands()).not.toContain('/forcestart');
    await runner.stop();
  });

  it('launches a real live headless Custom Lobby (spring-dedicated + human client + sharded BARb AI worker) through LIVE via AutohostInterface', async () => {
    const dedicatedBin =
      process.env.BAR_DEDICATED_BIN ??
      path.resolve(process.cwd(), 'engine-patch/build/spring-dedicated');
    const barDataDir = resolveDefaultBarDataDir();
    const catalogSvc = new ModOptionsCatalogService({ barDataDir });
    const { engineVersion, gameType } = catalogSvc.resolveDefaultGameAndEngine();
    const engineDir = resolveEngineDir(barDataDir, engineVersion);
    const headlessBin = path.join(engineDir, 'spring-headless');
    const mapFile = path.join(barDataDir, 'maps', 'acidicquarry_5.17.sd7');

    if (
      !fs.existsSync(dedicatedBin) ||
      !fs.existsSync(headlessBin) ||
      !fs.existsSync(mapFile) ||
      gameType === 'byar:test'
    ) {
      // Skip gracefully when running in a minimal CI environment without Recoil/BAR assets
      return;
    }

    const hostPort = await pickFreeUdpPort();
    const tmpBase = fs.mkdtempSync(
      path.join(os.tmpdir(), 'bar-custom-live-e2e-'),
    );
    cleanups.push(() => {
      fs.rmSync(tmpBase, { recursive: true, force: true });
    });

    const rm = new RoomManager();
    const created = rm.createCustomRoom({
      passcode: 'live-e2e-pass',
      hostName: 'Test Commander',
      hostPort,
      engineVersion,
      gameType,
      mapName: 'AcidicQuarry 5.17',
      mapFileName: 'acidicquarry_5.17',
      startPosType: 0, // Fixed positions so headless client starts immediately
      modOptions: {
        startmetal: '2500',
        multiplier_resourceincome: '2',
      },
    });
    rm.addAiSlot(created.roomId, created.memberId, {
      allyTeamId: 1,
      aiShortName: 'BARb',
      aiVersion: 'stable',
      aiOptions: { profile: 'hard_aggressive' },
    });

    rm.beginMatchAttempt(created.roomId, hostPort, 'custom-e2e');
    rm.updateMatchStatus(created.roomId, 'WAITING_FOR_CLIENTS');
    const launchPayload = rm.getLaunchPayload(
      created.roomId,
      created.hostToken,
      '127.0.0.1',
    );
    expect(launchPayload.myPlayerName).toBe('Test_Commander');
    const plan = rm.buildCustomLaunchPlan(created.roomId);
    expect(plan.customWorkers).toHaveLength(1);
    expect(plan.customHumanPlayerNums).toEqual([0]);

    const runner = new MatchRunner({
      barDataDir,
      assetCacheDir: path.join(tmpBase, 'cache'),
      engineDir,
      dedicatedBin,
      headlessBin,
      tempBaseDir: tmpBase,
      startupTimeoutMs: 30_000,
    });
    cleanups.push(async () => {
      await runner.stop();
    });

    const states: MatchStateEvent[] = [];
    runner.on('state', (ev: MatchStateEvent) => {
      states.push(ev);
    });

    await runner.start({
      roomId: created.roomId,
      mode: 'custom',
      engineVersion,
      gameType,
      mapName: 'AcidicQuarry 5.17',
      hostPort,
      customScriptInput: plan.customScriptInput,
      customWorkers: plan.customWorkers,
      customHumanPlayerNums: plan.customHumanPlayerNums,
    });

    expect(runner.getStatus()).toBe('WAITING_FOR_CLIENTS');
    // Worker should stay deferred until human joins
    expect(runner.getWorkerCount()).toBe(0);

    // Spawn an isolated stock spring-headless client simulating the human player
    const humanDir = path.join(tmpBase, 'human-client');
    fs.mkdirSync(humanDir, { recursive: true });
    for (const dirName of ['maps', 'packages', 'pool', 'rapid']) {
      const src = path.join(barDataDir, dirName);
      if (fs.existsSync(src)) {
        fs.symlinkSync(src, path.join(humanDir, dirName), 'dir');
      }
    }
    for (const name of ['AI', 'base', 'fonts', 'luaui.lua', 'cmdcolors.txt', 'ctrlpanel.txt']) {
      const src = path.join(engineDir, name);
      if (fs.existsSync(src)) {
        const stat = fs.statSync(src);
        fs.symlinkSync(src, path.join(humanDir, name), stat.isDirectory() ? 'dir' : 'file');
      }
    }
    // Pre-seed ArchiveCache so spring-headless doesn't re-hash 200+ maps on startup
    const barCacheDir = path.join(barDataDir, 'cache');
    if (fs.existsSync(barCacheDir)) {
      const humanCacheDir = path.join(humanDir, 'cache');
      fs.mkdirSync(humanCacheDir, { recursive: true });
      for (const entry of fs.readdirSync(barCacheDir)) {
        if (/^ArchiveCache.*\.lua$/i.test(entry)) {
          fs.copyFileSync(
            path.join(barCacheDir, entry),
            path.join(humanCacheDir, entry),
          );
        }
      }
    }
    fs.writeFileSync(
      path.join(humanDir, 'springsettings.cfg'),
      'LogFlush = 1\nVSync = 0\nRecordDemo = 0\nInitialNetworkTimeout = 120\nNetworkTimeout = 120\n',
      'utf8',
    );
    const humanScript = path.join(humanDir, 'script.txt');
    fs.writeFileSync(
      humanScript,
      [
        '[GAME]',
        '{',
        `  HostIP=${launchPayload.hostIp};`,
        `  HostPort=${launchPayload.hostPort};`,
        '  IsHost=0;',
        `  MyPlayerName=${launchPayload.myPlayerName};`,
        `  MyPasswd=${launchPayload.myPasswd};`,
        '}',
        '',
      ].join('\n'),
      'utf8',
    );

    const humanLogs: string[] = [];
    const humanProc: ChildProcess = spawn(
      headlessBin,
      ['--isolation-dir', humanDir, '--nocolor', humanScript],
      { cwd: humanDir, stdio: ['ignore', 'pipe', 'pipe'] },
    );
    const collectHumanLog = (chunk: Buffer) => {
      for (const line of chunk.toString('utf8').split(/\r?\n/)) {
        const t = line.trim();
        if (t) {
          humanLogs.push(t);
          if (humanLogs.length > 25) humanLogs.shift();
        }
      }
    };
    humanProc.stdout?.on('data', collectHumanLog);
    humanProc.stderr?.on('data', collectHumanLog);
    cleanups.push(() => {
      if (humanProc.exitCode === null && humanProc.signalCode === null) {
        humanProc.kill('SIGKILL');
      }
    });

    // Wait for LIVE via AutohostInterface SERVER_STARTPLAYING
    await new Promise<void>((resolve, reject) => {
      const deadline = setTimeout(() => {
        reject(
          new Error(
            `Timed out waiting for custom LIVE. Status=${runner.getStatus()} Workers=${runner.getWorkerCount()} ServerLogs=${JSON.stringify(runner.getTelemetry().recentLogs.slice(-10))} HumanExit=${String(humanProc.exitCode)} HumanLogs=${JSON.stringify(humanLogs.slice(-12))}`,
          ),
        );
      }, 45_000);
      const check = () => {
        if (runner.getStatus() === 'LIVE') {
          clearTimeout(deadline);
          resolve();
        } else if (runner.getStatus() === 'ERROR') {
          clearTimeout(deadline);
          reject(
            new Error(
              `Custom match errored: ${runner.getTelemetry().recentLogs.slice(-10).join(' | ')}`,
            ),
          );
        } else {
          setTimeout(check, 100);
        }
      };
      check();
    });

    expect(runner.getStatus()).toBe('LIVE');
    expect(runner.getWorkerCount()).toBe(1);
    expect(runner.getTelemetry().connectedPlayerNums).toContain(0);
    // Ensure BARb did NOT crash/get removed on init (regression test for profile=hard_aggressive)
    expect(
      humanLogs.some((l) => l.includes('being removed from team')),
    ).toBe(false);

    await runner.stop();
    expect(runner.getStatus()).toBe('STOPPED');
  }, 60_000);
});
