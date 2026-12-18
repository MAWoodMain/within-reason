import { Readable } from 'node:stream';
import zlib from 'node:zlib';

import type {
  ReplayAllyTeamInfo,
  ReplayPlayerInfo,
  ReplaySummary,
  ReplayTeamInfo,
} from '@bar-resume/shared';

export const DEFAULT_MAX_DECOMPRESSED_BYTES = 256 * 1024 * 1024;

const DEMO_HEADER_SIZE = 352;
const DEMO_VERSION = 5;
const DEMO_MAGIC = 'spring demofile\0';
const SIM_FRAMES_PER_SECOND = 30;
const GUNZIP_CHUNK_SIZE = 64 * 1024;

// Verified against RecoilEngine tag 2026.09.03 (rts/Net/Protocol/NetMessageTypes.h)
const NETMSG_KEYFRAME = 1;
const NETMSG_NEWFRAME = 2;
const NETMSG_PLAYERNAME = 6;
const NETMSG_COMMAND = 11;
const NETMSG_PLAYERLEFT = 39;
const NETMSG_TEAM = 51;
const NETMSG_CREATE_NEWPLAYER = 75;

const TEAMMSG_GIVEAWAY = 1;
const TEAMMSG_RESIGN = 2;
const TEAMMSG_JOIN_TEAM = 3;
const TEAMMSG_TEAM_DIED = 4;

export type InvalidReplayErrorCode =
  | 'CORRUPT_GZIP'
  | 'DECOMPRESSED_LIMIT_EXCEEDED'
  | 'INVALID_HEADER'
  | 'INVALID_MAGIC'
  | 'UNSUPPORTED_VERSION'
  | 'INVALID_SCRIPT'
  | 'TRUNCATED_STREAM'
  | 'INVALID_FRAME_RANGE';

export class InvalidReplayError extends Error {
  readonly code: InvalidReplayErrorCode;

  constructor(code: InvalidReplayErrorCode, message: string) {
    super(message);
    this.name = 'InvalidReplayError';
    this.code = code;
  }
}

export type ParsedReplayEvent =
  | { type: 'player_left'; frame: number; playerNum: number; intended: number }
  | { type: 'player_name'; frame: number; playerNum: number; name: string }
  | { type: 'team_resign'; frame: number; playerNum: number }
  | {
      type: 'team_giveaway';
      frame: number;
      playerNum: number;
      toTeam: number;
      giverTeam: number;
    }
  | { type: 'team_join'; frame: number; playerNum: number; teamId: number }
  | {
      type: 'team_died';
      frame: number;
      senderPlayerNum: number;
      deadTeam: number;
    }
  | {
      type: 'create_newplayer';
      frame: number;
      playerNum: number;
      spectator: boolean;
      teamId: number;
      name: string;
    };

export interface ParsedReplay {
  summary: ReplaySummary;
  events: ParsedReplayEvent[];
  commandFramesByPlayer: Map<number, number[]>;
}

interface ParsedTdfSections {
  game: Record<string, string>;
  players: Map<number, Record<string, string>>;
  teams: Map<number, Record<string, string>>;
  allyTeams: Map<number, Record<string, string>>;
}

function createSliceReadable(buffer: Buffer, sliceSize: number): Readable {
  let offset = 0;
  return new Readable({
    read() {
      if (offset >= buffer.length) {
        this.push(null);
        return;
      }
      const end = Math.min(offset + sliceSize, buffer.length);
      const slice = buffer.subarray(offset, end);
      offset = end;
      this.push(slice);
    },
  });
}

async function gunzipWithLimit(
  gzBuffer: Buffer,
  maxDecompressedBytes: number,
): Promise<Buffer> {
  if (!Buffer.isBuffer(gzBuffer) || gzBuffer.length === 0) {
    throw new InvalidReplayError('CORRUPT_GZIP', 'Replay buffer is empty');
  }
  if (!Number.isFinite(maxDecompressedBytes) || maxDecompressedBytes <= 0) {
    throw new InvalidReplayError(
      'DECOMPRESSED_LIMIT_EXCEEDED',
      `Invalid maxDecompressedBytes limit: ${maxDecompressedBytes}`,
    );
  }

  return new Promise<Buffer>((resolve, reject) => {
    const source = createSliceReadable(gzBuffer, GUNZIP_CHUNK_SIZE);
    const gunzip = zlib.createGunzip({ chunkSize: GUNZIP_CHUNK_SIZE });
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let settled = false;

    const fail = (err: InvalidReplayError) => {
      if (settled) return;
      settled = true;
      source.unpipe(gunzip);
      source.destroy();
      gunzip.destroy();
      reject(err);
    };

    gunzip.on('data', (chunk: Buffer) => {
      if (settled) return;
      totalBytes += chunk.length;
      if (totalBytes > maxDecompressedBytes) {
        fail(
          new InvalidReplayError(
            'DECOMPRESSED_LIMIT_EXCEEDED',
            `Decompressed replay exceeds limit of ${maxDecompressedBytes} bytes`,
          ),
        );
        return;
      }
      chunks.push(chunk);
    });

    gunzip.on('end', () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks, totalBytes));
    });

    gunzip.on('error', (err: Error) => {
      fail(
        new InvalidReplayError(
          'CORRUPT_GZIP',
          `Failed to decompress gzip replay: ${err.message}`,
        ),
      );
    });

    source.on('error', (err: Error) => {
      fail(
        new InvalidReplayError(
          'CORRUPT_GZIP',
          `Failed reading gzip stream: ${err.message}`,
        ),
      );
    });

    source.pipe(gunzip);
  });
}

function readNullTerminatedUtf8(
  buf: Buffer,
  start: number,
  end: number,
): string {
  const limit = Math.min(end, buf.length);
  const zeroIdx = buf.indexOf(0, start);
  const sliceEnd = zeroIdx !== -1 && zeroIdx < limit ? zeroIdx : limit;
  return buf.subarray(start, sliceEnd).toString('utf8');
}

function parseOptionalInt(value: string | undefined): number | undefined {
  if (value === undefined || value === '') return undefined;
  const parsed = Number.parseInt(value, 10);
  return Number.isNaN(parsed) ? undefined : parsed;
}

function parseOptionalFloat(value: string | undefined): number | undefined {
  if (value === undefined || value === '') return undefined;
  const parsed = Number.parseFloat(value);
  return Number.isNaN(parsed) ? undefined : parsed;
}

function parseRgbColor(
  value: string | undefined,
): [number, number, number] | null {
  if (!value) return null;
  const parts = value.trim().split(/\s+/).map(Number);
  if (parts.length < 3 || parts.slice(0, 3).some((n) => !Number.isFinite(n))) {
    return null;
  }
  return [parts[0], parts[1], parts[2]];
}

function parseTdfScript(scriptText: string): ParsedTdfSections {
  const stack: string[] = [];
  const game: Record<string, string> = {};
  const players = new Map<number, Record<string, string>>();
  const teams = new Map<number, Record<string, string>>();
  const allyTeams = new Map<number, Record<string, string>>();

  let foundGameSection = false;
  let pendingSection: string | null = null;
  const len = scriptText.length;
  let i = 0;

  while (i < len) {
    const ch = scriptText[i];

    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
      i += 1;
      continue;
    }

    if (ch === '/' && scriptText[i + 1] === '/') {
      const nl = scriptText.indexOf('\n', i + 2);
      i = nl === -1 ? len : nl + 1;
      continue;
    }

    if (ch === '/' && scriptText[i + 1] === '*') {
      const endComment = scriptText.indexOf('*/', i + 2);
      i = endComment === -1 ? len : endComment + 2;
      continue;
    }

    if (ch === '{') {
      const lower = (pendingSection ?? '').toLowerCase();
      if (lower === 'game' && stack.length === 0) {
        foundGameSection = true;
      }
      stack.push(lower);
      pendingSection = null;
      i += 1;
      continue;
    }

    if (ch === '}') {
      if (stack.length > 0) {
        stack.pop();
      }
      pendingSection = null;
      i += 1;
      continue;
    }

    if (ch === '[') {
      const closeIdx = scriptText.indexOf(']', i + 1);
      if (closeIdx === -1) {
        break;
      }
      pendingSection = scriptText.slice(i + 1, closeIdx).trim();
      i = closeIdx + 1;
      continue;
    }

    // Read key=value; statement
    const semiIdx = scriptText.indexOf(';', i);
    if (semiIdx === -1) {
      break;
    }
    const stmt = scriptText.slice(i, semiIdx);
    i = semiIdx + 1;

    const eqIdx = stmt.indexOf('=');
    if (eqIdx > 0 && stack.length > 0) {
      const key = stmt.slice(0, eqIdx).trim().toLowerCase();
      const val = stmt.slice(eqIdx + 1).trim();

      if (stack.length === 1 && stack[0] === 'game') {
        game[key] = val;
      } else if (stack.length === 2 && stack[0] === 'game') {
        const sec = stack[1];
        if (sec.startsWith('player') && /^\d+$/.test(sec.slice(6))) {
          const idx = Number.parseInt(sec.slice(6), 10);
          let target = players.get(idx);
          if (!target) {
            target = {};
            players.set(idx, target);
          }
          target[key] = val;
        } else if (sec.startsWith('team') && /^\d+$/.test(sec.slice(4))) {
          const idx = Number.parseInt(sec.slice(4), 10);
          let target = teams.get(idx);
          if (!target) {
            target = {};
            teams.set(idx, target);
          }
          target[key] = val;
        } else if (sec.startsWith('allyteam') && /^\d+$/.test(sec.slice(8))) {
          const idx = Number.parseInt(sec.slice(8), 10);
          let target = allyTeams.get(idx);
          if (!target) {
            target = {};
            allyTeams.set(idx, target);
          }
          target[key] = val;
        }
      }
    }
  }

  if (!foundGameSection) {
    throw new InvalidReplayError(
      'INVALID_SCRIPT',
      'Replay start script is missing [game] section',
    );
  }

  return { game, players, teams, allyTeams };
}

/**
 * Parse a gzipped Recoil `.sdfz` v5 replay buffer safely in a single pass.
 * Enforces `maxDecompressedBytes` during streaming gunzip to reject gzip bombs.
 */
export async function parseSdfzBuffer(
  gzBuffer: Buffer,
  maxDecompressedBytes: number = DEFAULT_MAX_DECOMPRESSED_BYTES,
): Promise<ParsedReplay> {
  const raw = await gunzipWithLimit(gzBuffer, maxDecompressedBytes);

  if (raw.length < DEMO_HEADER_SIZE) {
    throw new InvalidReplayError(
      'INVALID_HEADER',
      `Replay too small for header: ${raw.length} < ${DEMO_HEADER_SIZE} bytes`,
    );
  }

  const magic = raw.subarray(0, 16).toString('ascii');
  if (magic !== DEMO_MAGIC) {
    throw new InvalidReplayError(
      'INVALID_MAGIC',
      `Invalid demo file magic: ${JSON.stringify(magic)}`,
    );
  }

  const version = raw.readInt32LE(16);
  if (version !== DEMO_VERSION) {
    throw new InvalidReplayError(
      'UNSUPPORTED_VERSION',
      `Unsupported demo version ${version}; expected ${DEMO_VERSION}`,
    );
  }

  const headerSize = raw.readInt32LE(20);
  if (headerSize !== DEMO_HEADER_SIZE) {
    throw new InvalidReplayError(
      'INVALID_HEADER',
      `Unexpected demo headerSize ${headerSize}; expected ${DEMO_HEADER_SIZE}`,
    );
  }

  const engineVersion = readNullTerminatedUtf8(raw, 24, 280);
  const gameId = raw.subarray(280, 296).toString('hex');
  const unixTime = Number(raw.readBigUInt64LE(296));
  const scriptSize = raw.readInt32LE(304);
  const demoStreamSize = raw.readInt32LE(308);
  const headerGameTimeSec = raw.readInt32LE(312);
  const wallclockTimeSec = raw.readInt32LE(316);

  if (scriptSize <= 0 || headerSize + scriptSize > raw.length) {
    throw new InvalidReplayError(
      'INVALID_SCRIPT',
      `Invalid scriptSize ${scriptSize} for decompressed length ${raw.length}`,
    );
  }
  if (demoStreamSize < 0) {
    throw new InvalidReplayError(
      'INVALID_HEADER',
      `Negative demoStreamSize ${demoStreamSize}`,
    );
  }

  const streamStart = headerSize + scriptSize;
  if (demoStreamSize > 0 && streamStart + demoStreamSize > raw.length) {
    throw new InvalidReplayError(
      'TRUNCATED_STREAM',
      `Truncated demo stream: expected ${demoStreamSize} bytes, got ${raw.length - streamStart}`,
    );
  }
  const streamEnd =
    demoStreamSize > 0 ? streamStart + demoStreamSize : raw.length;

  const scriptText = raw.subarray(headerSize, streamStart).toString('utf8');
  const parsedTdf = parseTdfScript(scriptText);

  const teams: ReplayTeamInfo[] = [];
  const teamToAllyTeam = new Map<number, number>();
  for (const [teamId, tdata] of [...parsedTdf.teams.entries()].sort(
    (a, b) => a[0] - b[0],
  )) {
    const allyTeamId = parseOptionalInt(tdata.allyteam) ?? 0;
    teamToAllyTeam.set(teamId, allyTeamId);
    teams.push({
      teamId,
      allyTeamId,
      teamLeader: parseOptionalInt(tdata.teamleader) ?? 0,
      rgbColor: parseRgbColor(tdata.rgbcolor),
      side: tdata.side,
      handicap: parseOptionalInt(tdata.handicap),
    });
  }

  const allyTeams: ReplayAllyTeamInfo[] = [];
  for (const [allyTeamId, adata] of [...parsedTdf.allyTeams.entries()].sort(
    (a, b) => a[0] - b[0],
  )) {
    allyTeams.push({
      allyTeamId,
      numAllies: parseOptionalInt(adata.numallies),
      startRectLeft: parseOptionalFloat(adata.startrectleft),
      startRectTop: parseOptionalFloat(adata.startrecttop),
      startRectRight: parseOptionalFloat(adata.startrectright),
      startRectBottom: parseOptionalFloat(adata.startrectbottom),
    });
  }

  const playersByNum = new Map<number, ReplayPlayerInfo>();
  let maxPlayerNumSeen = -1;
  for (const [playerNum, pdata] of [...parsedTdf.players.entries()].sort(
    (a, b) => a[0] - b[0],
  )) {
    maxPlayerNumSeen = Math.max(maxPlayerNumSeen, playerNum);
    const spectator = pdata.spectator === '1';
    const teamId = parseOptionalInt(pdata.team) ?? 0;
    playersByNum.set(playerNum, {
      playerNum,
      name: pdata.name ?? `Player ${playerNum}`,
      teamId,
      allyTeamId: spectator ? null : (teamToAllyTeam.get(teamId) ?? null),
      spectator,
      countryCode: pdata.countrycode,
      rank: parseOptionalInt(pdata.rank),
      skill: pdata.skill,
      accountId: pdata.accountid,
    });
  }

  const events: ParsedReplayEvent[] = [];
  const commandFramesByPlayer = new Map<number, number[]>();

  let offset = streamStart;
  let currentFrame = -1;
  let totalFrames = 0;

  while (offset + 8 <= streamEnd) {
    const pktLen = raw.readUInt32LE(offset + 4);
    const pktOffset = offset + 8;
    const nextOffset = pktOffset + pktLen;

    if (nextOffset > streamEnd) {
      throw new InvalidReplayError(
        'TRUNCATED_STREAM',
        `Truncated packet at offset ${offset}: need ${pktLen} bytes, ${streamEnd - pktOffset} available`,
      );
    }

    offset = nextOffset;
    if (pktLen === 0) {
      continue;
    }

    const opcode = raw[pktOffset];
    switch (opcode) {
      case NETMSG_KEYFRAME: {
        totalFrames += 1;
        if (pktLen >= 5) {
          const kfNum = raw.readInt32LE(pktOffset + 1);
          currentFrame = kfNum >= 0 ? kfNum : currentFrame + 1;
        } else {
          currentFrame += 1;
        }
        break;
      }

      case NETMSG_NEWFRAME: {
        totalFrames += 1;
        currentFrame += 1;
        break;
      }

      case NETMSG_COMMAND: {
        if (pktLen >= 4) {
          const playerNum = raw[pktOffset + 3];
          const cmdFrame = currentFrame < 0 ? 0 : currentFrame;
          let arr = commandFramesByPlayer.get(playerNum);
          if (!arr) {
            arr = [];
            commandFramesByPlayer.set(playerNum, arr);
          }
          arr.push(cmdFrame);
        }
        break;
      }

      case NETMSG_PLAYERNAME: {
        if (pktLen >= 4) {
          const playerNum = raw[pktOffset + 2];
          const name = readNullTerminatedUtf8(
            raw,
            pktOffset + 3,
            pktOffset + pktLen,
          );
          events.push({
            type: 'player_name',
            frame: currentFrame,
            playerNum,
            name,
          });
        }
        break;
      }

      case NETMSG_PLAYERLEFT: {
        if (pktLen >= 3) {
          events.push({
            type: 'player_left',
            frame: currentFrame,
            playerNum: raw[pktOffset + 1],
            intended: raw[pktOffset + 2],
          });
        }
        break;
      }

      case NETMSG_TEAM: {
        if (pktLen >= 4) {
          const playerNum = raw[pktOffset + 1];
          const action = raw[pktOffset + 2];
          const param1 = raw[pktOffset + 3];
          const param2 = pktLen >= 5 ? raw[pktOffset + 4] : 0;

          if (action === TEAMMSG_GIVEAWAY && pktLen >= 5) {
            events.push({
              type: 'team_giveaway',
              frame: currentFrame,
              playerNum,
              toTeam: param1,
              giverTeam: param2,
            });
          } else if (action === TEAMMSG_RESIGN) {
            events.push({
              type: 'team_resign',
              frame: currentFrame,
              playerNum,
            });
          } else if (action === TEAMMSG_JOIN_TEAM) {
            events.push({
              type: 'team_join',
              frame: currentFrame,
              playerNum,
              teamId: param1,
            });
          } else if (action === TEAMMSG_TEAM_DIED) {
            events.push({
              type: 'team_died',
              frame: currentFrame,
              senderPlayerNum: playerNum,
              deadTeam: param1,
            });
          }
        }
        break;
      }

      case NETMSG_CREATE_NEWPLAYER: {
        if (pktLen >= 6) {
          const playerNum = raw[pktOffset + 3];
          const spectator = raw[pktOffset + 4] !== 0;
          const teamId = raw[pktOffset + 5];
          const name = readNullTerminatedUtf8(
            raw,
            pktOffset + 6,
            pktOffset + pktLen,
          );
          maxPlayerNumSeen = Math.max(maxPlayerNumSeen, playerNum);
          events.push({
            type: 'create_newplayer',
            frame: currentFrame,
            playerNum,
            spectator,
            teamId,
            name,
          });
          if (!playersByNum.has(playerNum)) {
            playersByNum.set(playerNum, {
              playerNum,
              name: name || `Player ${playerNum}`,
              teamId,
              allyTeamId: spectator
                ? null
                : (teamToAllyTeam.get(teamId) ?? null),
              spectator,
              isDynamicJoin: true,
              joinedAtFrame: currentFrame < 0 ? 0 : currentFrame,
            });
          }
        }
        break;
      }

      default:
        break;
    }
  }

  if (offset < streamEnd && demoStreamSize > 0) {
    throw new InvalidReplayError(
      'TRUNCATED_STREAM',
      `Trailing incomplete chunk header at offset ${offset} (${streamEnd - offset} bytes left)`,
    );
  }

  const players = [...playersByNum.values()].sort(
    (a, b) => a.playerNum - b.playerNum,
  );

  const summary: ReplaySummary = {
    engineVersion,
    gameType: parsedTdf.game.gametype ?? '',
    mapName: parsedTdf.game.mapname ?? '',
    gameId,
    unixTime,
    startPosType: parseOptionalInt(parsedTdf.game.startpostype) ?? 0,
    totalFrames,
    durationSeconds: Math.floor(totalFrames / SIM_FRAMES_PER_SECOND),
    headerGameTimeSec,
    wallclockTimeSec,
    maxPlayerNumSeen,
    players,
    teams,
    allyTeams,
  };

  return {
    summary,
    events,
    commandFramesByPlayer,
  };
}
