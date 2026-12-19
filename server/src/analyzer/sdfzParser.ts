import { Readable } from 'node:stream';
import zlib from 'node:zlib';

import type {
  ReplayActivityBucket,
  ReplayAllyTeamInfo,
  ReplayChatScope,
  ReplayCommandSample,
  ReplayPlayerInfo,
  ReplayPreviewData,
  ReplayStartPos,
  ReplaySummary,
  ReplayTeamInfo,
  ReplayTimelineEvent,
} from '@within-reason/shared';

export const DEFAULT_MAX_DECOMPRESSED_BYTES = 256 * 1024 * 1024;
export const PREVIEW_BUCKET_FRAMES = 450; // 15 seconds at 30 fps
export const MAX_PREVIEW_COMMAND_SAMPLES = 18_000;
export const MAX_PREVIEW_CHAT_EVENTS = 1_500;

const DEMO_HEADER_SIZE = 352;
const DEMO_VERSION = 5;
const DEMO_MAGIC = 'spring demofile\0';
const SIM_FRAMES_PER_SECOND = 30;
const GUNZIP_CHUNK_SIZE = 64 * 1024;
const MAX_WORLD_COORD = 65536;
const MIN_FALLBACK_MAP_ELMOS = 4096;

// Verified against RecoilEngine tag 2026.09.03 (rts/Net/Protocol/NetMessageTypes.h)
const NETMSG_KEYFRAME = 1;
const NETMSG_NEWFRAME = 2;
const NETMSG_PLAYERNAME = 6;
const NETMSG_CHAT = 7;
const NETMSG_COMMAND = 11;
const NETMSG_MAPDRAW = 32;
const NETMSG_STARTPOS = 36;
const NETMSG_PLAYERLEFT = 39;
const NETMSG_TEAM = 51;
const NETMSG_CREATE_NEWPLAYER = 75;

const MAPDRAW_POINT = 0;

const TEAMMSG_GIVEAWAY = 1;
const TEAMMSG_RESIGN = 2;
const TEAMMSG_JOIN_TEAM = 3;
const TEAMMSG_TEAM_DIED = 4;

const CHAT_DEST_ALLIES = 252;
const CHAT_DEST_SPECTATORS = 253;
const CHAT_DEST_ALL = 254;
const SERVER_PLAYER_NUM = 255;

// Positional command kind codes: 0 = move, 1 = combat, 2 = build
const CMD_KIND_MOVE = 0;
const CMD_KIND_COMBAT = 1;
const CMD_KIND_BUILD = 2;

function classifyPositionalCommand(commandId: number): number {
  if (commandId < 0) {
    return CMD_KIND_BUILD;
  }
  switch (commandId) {
    case 16: // FIGHT
    case 20: // ATTACK
    case 21: // AREA_ATTACK
    case 105: // DGUN
      return CMD_KIND_COMBAT;
    case 10: // MOVE
    case 15: // PATROL
    case 40: // REPAIR
    case 90: // RECLAIM
    case 125: // RESTORE
      return CMD_KIND_MOVE;
    default:
      return -1;
  }
}

function mapChatScope(dest: number): ReplayChatScope | undefined {
  if (dest === CHAT_DEST_ALL) return 'all';
  if (dest === CHAT_DEST_ALLIES) return 'allies';
  if (dest === CHAT_DEST_SPECTATORS) return 'spectators';
  return undefined;
}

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

export interface ParsedPreviewRaw {
  startPositions: ReplayStartPos[];
  activityBuckets: ReplayActivityBucket[];
  timelineEvents: ReplayTimelineEvent[];
  commandSamples: ReplayCommandSample[];
  derivedWidthElmos: number;
  derivedHeightElmos: number;
}

export interface ParsedReplay {
  summary: ReplaySummary;
  events: ParsedReplayEvent[];
  commandFramesByPlayer: Map<number, number[]>;
  preview: ParsedPreviewRaw;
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

  // Preview extraction state (populated in the same single pass)
  const livePlayerAllyTeam = new Map<number, number | null>();
  const livePlayerTeam = new Map<number, number>();
  const livePlayerName = new Map<number, string>();
  const livePlayerSpectator = new Map<number, boolean>();
  for (const [pnum, info] of playersByNum) {
    livePlayerAllyTeam.set(pnum, info.allyTeamId);
    livePlayerTeam.set(pnum, info.teamId);
    livePlayerName.set(pnum, info.name);
    livePlayerSpectator.set(pnum, info.spectator);
  }

  const startPosByTeam = new Map<
    number,
    { playerNum: number; teamId: number; x: number; z: number }
  >();
  const rawBuckets = new Map<
    number,
    { byAllyTeam: Record<number, number>; total: number }
  >();
  const rawCommandSamples: ReplayCommandSample[] = [];
  const timelineEvents: ReplayTimelineEvent[] = [];
  const resignedPlayerNums = new Set<number>();
  let chatEventCount = 0;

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

          const allyTeamId = livePlayerAllyTeam.get(playerNum);
          if (allyTeamId !== undefined && allyTeamId !== null) {
            const bucketIdx = Math.floor(cmdFrame / PREVIEW_BUCKET_FRAMES);
            let bucket = rawBuckets.get(bucketIdx);
            if (!bucket) {
              bucket = { byAllyTeam: {}, total: 0 };
              rawBuckets.set(bucketIdx, bucket);
            }
            bucket.byAllyTeam[allyTeamId] =
              (bucket.byAllyTeam[allyTeamId] ?? 0) + 1;
            bucket.total += 1;
          }

          if (pktLen >= 29) {
            const commandId = raw.readInt32LE(pktOffset + 4);
            const kindCode = classifyPositionalCommand(commandId);
            if (kindCode >= 0) {
              const numParams = raw.readUInt32LE(pktOffset + 13);
              if (numParams >= 3) {
                const x = raw.readFloatLE(pktOffset + 17);
                const z = raw.readFloatLE(pktOffset + 25);
                if (
                  Number.isFinite(x) &&
                  Number.isFinite(z) &&
                  x >= 0 &&
                  x <= MAX_WORLD_COORD &&
                  z >= 0 &&
                  z <= MAX_WORLD_COORD
                ) {
                  rawCommandSamples.push([
                    cmdFrame,
                    playerNum,
                    kindCode,
                    Math.round(x),
                    Math.round(z),
                  ]);
                }
              }
            }
          }
        }
        break;
      }

      case NETMSG_STARTPOS: {
        if (pktLen >= 16) {
          const playerNum = raw[pktOffset + 1];
          const teamId = raw[pktOffset + 2];
          const x = raw.readFloatLE(pktOffset + 4);
          const z = raw.readFloatLE(pktOffset + 12);
          if (
            Number.isFinite(x) &&
            Number.isFinite(z) &&
            x >= 0 &&
            x <= MAX_WORLD_COORD &&
            z >= 0 &&
            z <= MAX_WORLD_COORD
          ) {
            startPosByTeam.set(teamId, {
              playerNum,
              teamId,
              x: Math.round(x),
              z: Math.round(z),
            });
          }
        }
        break;
      }

      case NETMSG_MAPDRAW: {
        if (pktLen >= 13) {
          const playerNum = raw[pktOffset + 2];
          const drawType = raw[pktOffset + 3];
          if (drawType === MAPDRAW_POINT) {
            const x = raw.readUInt32LE(pktOffset + 4);
            const z = raw.readUInt32LE(pktOffset + 8);
            const fromLua = raw[pktOffset + 12];
            const label = readNullTerminatedUtf8(
              raw,
              pktOffset + 13,
              pktOffset + pktLen,
            ).trim();
            if (
              !(fromLua === 1 && label === '') &&
              x <= MAX_WORLD_COORD &&
              z <= MAX_WORLD_COORD
            ) {
              timelineEvents.push({
                frame: currentFrame < 0 ? 0 : currentFrame,
                type: 'ping',
                playerNum,
                playerName:
                  livePlayerName.get(playerNum) ??
                  (playerNum === SERVER_PLAYER_NUM
                    ? 'Host'
                    : `Player ${playerNum}`),
                allyTeamId: livePlayerAllyTeam.get(playerNum) ?? null,
                text: label || 'Map ping',
                x,
                z,
              });
            }
          }
        }
        break;
      }

      case NETMSG_CHAT: {
        if (pktLen >= 5 && chatEventCount < MAX_PREVIEW_CHAT_EVENTS) {
          const fromPlayer = raw[pktOffset + 2];
          const dest = raw[pktOffset + 3];
          const text = readNullTerminatedUtf8(
            raw,
            pktOffset + 4,
            pktOffset + pktLen,
          ).trim();
          if (text.length > 0 && !/^(?:a:|s:)\s*$/i.test(text)) {
            chatEventCount += 1;
            const scope = mapChatScope(dest);
            timelineEvents.push({
              frame: currentFrame < 0 ? 0 : currentFrame,
              type: 'chat',
              playerNum: fromPlayer,
              playerName:
                livePlayerName.get(fromPlayer) ??
                (fromPlayer === SERVER_PLAYER_NUM
                  ? 'Host'
                  : `Player ${fromPlayer}`),
              allyTeamId: livePlayerAllyTeam.get(fromPlayer) ?? null,
              text,
              ...(scope ? { scope } : {}),
            });
          }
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
          if (name) {
            livePlayerName.set(playerNum, name);
          }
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
          const playerNum = raw[pktOffset + 1];
          const intended = raw[pktOffset + 2];
          events.push({
            type: 'player_left',
            frame: currentFrame,
            playerNum,
            intended,
          });
          if (!livePlayerSpectator.get(playerNum) && !resignedPlayerNums.has(playerNum)) {
            timelineEvents.push({
              frame: currentFrame < 0 ? 0 : currentFrame,
              type: 'disconnect',
              playerNum,
              playerName:
                livePlayerName.get(playerNum) ?? `Player ${playerNum}`,
              allyTeamId: livePlayerAllyTeam.get(playerNum) ?? null,
              text: intended ? 'Left the game' : 'Disconnected',
            });
          }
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
            if (
              !livePlayerSpectator.get(playerNum) &&
              livePlayerTeam.get(playerNum) === param2 &&
              !resignedPlayerNums.has(playerNum)
            ) {
              resignedPlayerNums.add(playerNum);
              livePlayerSpectator.set(playerNum, true);
              timelineEvents.push({
                frame: currentFrame < 0 ? 0 : currentFrame,
                type: 'resign',
                playerNum,
                playerName:
                  livePlayerName.get(playerNum) ?? `Player ${playerNum}`,
                allyTeamId: livePlayerAllyTeam.get(playerNum) ?? null,
                text: 'Resigned (gave away team)',
              });
            }
          } else if (action === TEAMMSG_RESIGN) {
            events.push({
              type: 'team_resign',
              frame: currentFrame,
              playerNum,
            });
            if (
              !livePlayerSpectator.get(playerNum) &&
              !resignedPlayerNums.has(playerNum)
            ) {
              resignedPlayerNums.add(playerNum);
              livePlayerSpectator.set(playerNum, true);
              timelineEvents.push({
                frame: currentFrame < 0 ? 0 : currentFrame,
                type: 'resign',
                playerNum,
                playerName:
                  livePlayerName.get(playerNum) ?? `Player ${playerNum}`,
                allyTeamId: livePlayerAllyTeam.get(playerNum) ?? null,
                text: 'Resigned',
              });
            }
          } else if (action === TEAMMSG_JOIN_TEAM) {
            events.push({
              type: 'team_join',
              frame: currentFrame,
              playerNum,
              teamId: param1,
            });
            livePlayerTeam.set(playerNum, param1);
            livePlayerAllyTeam.set(
              playerNum,
              teamToAllyTeam.get(param1) ?? null,
            );
            livePlayerSpectator.set(playerNum, false);
            resignedPlayerNums.delete(playerNum);
          } else if (action === TEAMMSG_TEAM_DIED) {
            events.push({
              type: 'team_died',
              frame: currentFrame,
              senderPlayerNum: playerNum,
              deadTeam: param1,
            });
            for (const [pnum, teamId] of livePlayerTeam) {
              if (
                teamId === param1 &&
                !livePlayerSpectator.get(pnum) &&
                !resignedPlayerNums.has(pnum)
              ) {
                resignedPlayerNums.add(pnum);
                livePlayerSpectator.set(pnum, true);
                timelineEvents.push({
                  frame: currentFrame < 0 ? 0 : currentFrame,
                  type: 'resign',
                  playerNum: pnum,
                  playerName: livePlayerName.get(pnum) ?? `Player ${pnum}`,
                  allyTeamId: livePlayerAllyTeam.get(pnum) ?? null,
                  text: 'Eliminated / resigned',
                });
              }
            }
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
          const allyTeamId = spectator
            ? null
            : (teamToAllyTeam.get(teamId) ?? null);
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
              allyTeamId,
              spectator,
              isDynamicJoin: true,
              joinedAtFrame: currentFrame < 0 ? 0 : currentFrame,
            });
            livePlayerName.set(playerNum, name || `Player ${playerNum}`);
            livePlayerTeam.set(playerNum, teamId);
            livePlayerAllyTeam.set(playerNum, allyTeamId);
            livePlayerSpectator.set(playerNum, spectator);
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

  // Build final start positions keyed by teamId
  const teamLeaderByTeam = new Map<number, number>();
  for (const t of teams) {
    teamLeaderByTeam.set(t.teamId, t.teamLeader);
  }
  const firstPlayerByTeam = new Map<number, ReplayPlayerInfo>();
  for (const p of players) {
    if (!p.spectator && !firstPlayerByTeam.has(p.teamId)) {
      firstPlayerByTeam.set(p.teamId, p);
    }
  }

  const startPositions: ReplayStartPos[] = [...startPosByTeam.values()]
    .sort((a, b) => a.teamId - b.teamId)
    .map((sp) => {
      let resolvedPlayer = playersByNum.get(sp.playerNum);
      if (!resolvedPlayer || sp.playerNum === SERVER_PLAYER_NUM) {
        const leader = teamLeaderByTeam.get(sp.teamId);
        resolvedPlayer =
          (leader !== undefined ? playersByNum.get(leader) : undefined) ??
          firstPlayerByTeam.get(sp.teamId);
      }
      const pnum = resolvedPlayer ? resolvedPlayer.playerNum : sp.playerNum;
      return {
        playerNum: pnum,
        teamId: sp.teamId,
        allyTeamId:
          teamToAllyTeam.get(sp.teamId) ?? resolvedPlayer?.allyTeamId ?? null,
        playerName: resolvedPlayer?.name ?? `Team ${sp.teamId}`,
        x: sp.x,
        z: sp.z,
      };
    });

  // Build contiguous 15-second activity buckets across 0..totalFrames
  const numBuckets = Math.max(
    1,
    Math.ceil(Math.max(1, totalFrames) / PREVIEW_BUCKET_FRAMES),
  );
  const activityBuckets: ReplayActivityBucket[] = new Array(numBuckets);
  for (let i = 0; i < numBuckets; i++) {
    const startFrame = i * PREVIEW_BUCKET_FRAMES;
    const endFrame = Math.min(
      Math.max(1, totalFrames),
      (i + 1) * PREVIEW_BUCKET_FRAMES,
    );
    const rawBucket = rawBuckets.get(i);
    activityBuckets[i] = {
      startFrame,
      endFrame,
      byAllyTeam: rawBucket ? rawBucket.byAllyTeam : {},
      total: rawBucket ? rawBucket.total : 0,
    };
  }

  // Uniformly downsample positional command samples if exceeding cap
  let commandSamples: ReplayCommandSample[];
  if (rawCommandSamples.length > MAX_PREVIEW_COMMAND_SAMPLES) {
    const step = rawCommandSamples.length / MAX_PREVIEW_COMMAND_SAMPLES;
    commandSamples = new Array<ReplayCommandSample>(MAX_PREVIEW_COMMAND_SAMPLES);
    for (let i = 0; i < MAX_PREVIEW_COMMAND_SAMPLES; i++) {
      commandSamples[i] = rawCommandSamples[Math.floor(i * step)];
    }
  } else {
    commandSamples = rawCommandSamples;
  }

  const { widthElmos: derivedWidthElmos, heightElmos: derivedHeightElmos } =
    deriveFallbackMapDimensions(startPositions, commandSamples, timelineEvents);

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
    preview: {
      startPositions,
      activityBuckets,
      timelineEvents,
      commandSamples,
      derivedWidthElmos,
      derivedHeightElmos,
    },
  };
}

/**
 * Derive fallback map dimensions in elmos from observed world coordinates,
 * rounded up to the nearest 1024 elmos with a minimum of 4096.
 */
export function deriveFallbackMapDimensions(
  startPositions: ReadonlyArray<{ x: number; z: number }>,
  commandSamples: ReadonlyArray<ReplayCommandSample>,
  events?: ReadonlyArray<ReplayTimelineEvent>,
): { widthElmos: number; heightElmos: number } {
  let maxX = 0;
  let maxZ = 0;

  for (const sp of startPositions) {
    if (Number.isFinite(sp.x) && sp.x > maxX) maxX = sp.x;
    if (Number.isFinite(sp.z) && sp.z > maxZ) maxZ = sp.z;
  }
  for (const sample of commandSamples) {
    const x = sample[3];
    const z = sample[4];
    if (Number.isFinite(x) && x > maxX) maxX = x;
    if (Number.isFinite(z) && z > maxZ) maxZ = z;
  }
  if (events) {
    for (const ev of events) {
      if (typeof ev.x === 'number' && Number.isFinite(ev.x) && ev.x > maxX) {
        maxX = ev.x;
      }
      if (typeof ev.z === 'number' && Number.isFinite(ev.z) && ev.z > maxZ) {
        maxZ = ev.z;
      }
    }
  }

  const widthElmos = Math.max(
    MIN_FALLBACK_MAP_ELMOS,
    Math.ceil(maxX / 1024) * 1024,
  );
  const heightElmos = Math.max(
    MIN_FALLBACK_MAP_ELMOS,
    Math.ceil(maxZ / 1024) * 1024,
  );

  return { widthElmos, heightElmos };
}

/**
 * Build the compact ReplayPreviewData payload from an already-parsed replay
 * plus optional map metadata dimensions & minimap availability.
 */
export function extractPreviewData(
  parsed: ParsedReplay,
  mapDimensions?: {
    widthElmos?: number | null;
    heightElmos?: number | null;
    hasMinimapImage?: boolean;
  },
): ReplayPreviewData {
  const widthElmos =
    typeof mapDimensions?.widthElmos === 'number' &&
    Number.isFinite(mapDimensions.widthElmos) &&
    mapDimensions.widthElmos > 0
      ? Math.round(mapDimensions.widthElmos)
      : parsed.preview.derivedWidthElmos;

  const heightElmos =
    typeof mapDimensions?.heightElmos === 'number' &&
    Number.isFinite(mapDimensions.heightElmos) &&
    mapDimensions.heightElmos > 0
      ? Math.round(mapDimensions.heightElmos)
      : parsed.preview.derivedHeightElmos;

  return {
    mapName: parsed.summary.mapName,
    mapWidthElmos: widthElmos,
    mapHeightElmos: heightElmos,
    hasMinimapImage: Boolean(mapDimensions?.hasMinimapImage),
    totalFrames: parsed.summary.totalFrames,
    bucketSizeFrames: PREVIEW_BUCKET_FRAMES,
    activityBuckets: parsed.preview.activityBuckets,
    startPositions: parsed.preview.startPositions,
    events: parsed.preview.timelineEvents,
    commandSamples: parsed.preview.commandSamples,
  };
}
