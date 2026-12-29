import zlib from 'node:zlib';

import type {
  FactionChoice,
  StartBoxPoint,
  StartBoxRect,
  StartPosType,
} from '@within-reason/shared';

export interface CustomScriptPlayerSpec {
  playerNum: number;
  name: string;
  password: string;
  spectator: boolean;
  teamId?: number; // required when spectator === false
}

export interface CustomScriptTeamSpec {
  teamId: number;
  allyTeamId: number;
  teamLeader: number; // playerNum of human owner or AI worker
  rgbColor: [number, number, number];
  side: FactionChoice;
  handicap: number; // 0..100
  startPos?: { x: number; z: number }; // Fixed campaign coordinates in elmos.
}

export interface CustomScriptAiSpec {
  aiIndex: number;
  name: string;
  shortName: string;
  version?: string;
  hostPlayerNum: number;
  teamId: number;
  options?: Record<string, string>;
}

export interface CustomScriptAllyTeamSpec {
  allyTeamId: number;
  startBox: StartBoxRect; // 0..1
  startPoly?: StartBoxPoint[];
}

export interface GenerateCustomScriptInput {
  hostPort: number;
  autohostPort?: number;
  autohostIp?: string;
  gameType: string;
  mapName: string;
  startPosType: StartPosType;
  players: CustomScriptPlayerSpec[];
  teams: CustomScriptTeamSpec[];
  allyTeams: CustomScriptAllyTeamSpec[];
  ais: CustomScriptAiSpec[];
  modOptions: Record<string, string>;
  mapOptions?: Record<string, string>;
  startBoxesSetEncoded?: string;
}

/**
 * Sanitizes a player name for Recoil's `script.txt` `[PLAYERx]` and `MyPlayerName`.
 * Trims surrounding whitespace, strips TDF control characters (`\r\n\0{};[]`),
 * and replaces internal whitespace runs with `_` so `ClientSetup::SanityCheck`
 * and `GameServer::BindConnection` match verbatim.
 */
export function sanitizeScriptPlayerName(name: string): string {
  return name
    .replace(/[\r\n\0{};[\]]/g, '')
    .trim()
    .replace(/\s+/g, '_');
}

/**
 * Strips TDF control delimiters (`\r`, `\n`, `\0`, `;`, `{`, `}`) from values
 * while preserving base64 characters (`A-Za-z0-9+/=-_`) used by `tweakdefs`
 * and `mapmetadata_startboxes_set`.
 */
export function sanitizeTdfValue(value: string): string {
  return value.replace(/[\r\n\0{};]/g, '');
}

function sanitizeTdfKey(key: string): string {
  const clean = key.replace(/[\r\n\0{};=[\]\s]/g, '');
  if (!clean) {
    throw new Error(`Invalid empty TDF key (from ${JSON.stringify(key)})`);
  }
  return clean;
}

function clampUnit(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, Math.min(1, value));
}

function formatBoxCoord(value: number): string {
  return clampUnit(value).toFixed(4);
}

function formatRgbColor(rgb: [number, number, number]): string {
  return rgb.map((c) => clampUnit(c).toFixed(4)).join(' ');
}

function formatHandicap(handicap: number): number {
  if (!Number.isFinite(handicap)) {
    return 0;
  }
  return Math.max(0, Math.min(100, Math.round(handicap)));
}

function assertNonNegInt(value: number, label: string): void {
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${label} must be a non-negative integer, got ${value}`);
  }
}

/**
 * Encodes allyTeam startboxes/polygons into BAR's official
 * `mapmetadata_startbox_override` format (`luarules/gadgets/include/startbox_utilities.lua`):
 * JSON `{ startboxes: [{ poly: [{ x, y }, ...] }, ...] }` in 0..200 integer coordinates,
 * zlib-deflated and unpadded base64url-encoded.
 */
export function encodeStartboxOverride(
  allyTeams: CustomScriptAllyTeamSpec[],
): string {
  const sorted = [...allyTeams].sort((a, b) => a.allyTeamId - b.allyTeamId);
  const startboxes = sorted.map((ally) => {
    if (ally.startPoly && ally.startPoly.length >= 3) {
      return {
        poly: ally.startPoly.map((pt) => ({
          x: Math.round(clampUnit(pt.x) * 200),
          y: Math.round(clampUnit(pt.y) * 200),
        })),
      };
    }
    const box = ally.startBox;
    return {
      poly: [
        {
          x: Math.round(clampUnit(box.left) * 200),
          y: Math.round(clampUnit(box.top) * 200),
        },
        {
          x: Math.round(clampUnit(box.right) * 200),
          y: Math.round(clampUnit(box.top) * 200),
        },
        {
          x: Math.round(clampUnit(box.right) * 200),
          y: Math.round(clampUnit(box.bottom) * 200),
        },
        {
          x: Math.round(clampUnit(box.left) * 200),
          y: Math.round(clampUnit(box.bottom) * 200),
        },
      ],
    };
  });
  const json = JSON.stringify({ startboxes });
  const compressed = zlib.deflateSync(Buffer.from(json, 'utf8'));
  return compressed.toString('base64url');
}

/**
 * Generates a strict Recoil `[GAME] { ... }` TDF `script.txt` for a fresh custom match.
 */
export function generateCustomStartScript(
  input: GenerateCustomScriptInput,
): string {
  if (
    !Number.isInteger(input.hostPort) ||
    input.hostPort < 1 ||
    input.hostPort > 65535
  ) {
    throw new Error(`Invalid hostPort: ${input.hostPort}`);
  }
  if (input.autohostPort !== undefined) {
    if (
      !Number.isInteger(input.autohostPort) ||
      input.autohostPort < 1 ||
      input.autohostPort > 65535
    ) {
      throw new Error(`Invalid autohostPort: ${input.autohostPort}`);
    }
  }

  const gameType = sanitizeTdfValue(input.gameType).trim();
  const mapName = sanitizeTdfValue(input.mapName).trim();
  if (!gameType) {
    throw new Error('gameType must be non-empty');
  }
  if (!mapName) {
    throw new Error('mapName must be non-empty');
  }
  if (input.teams.length === 0) {
    throw new Error('Custom start script requires at least one team');
  }
  if (input.allyTeams.length === 0) {
    throw new Error('Custom start script requires at least one allyTeam');
  }

  const allyTeamIds = new Set<number>();
  for (const allyTeam of input.allyTeams) {
    assertNonNegInt(allyTeam.allyTeamId, 'allyTeamId');
    if (allyTeamIds.has(allyTeam.allyTeamId)) {
      throw new Error(`Duplicate allyTeamId: ${allyTeam.allyTeamId}`);
    }
    allyTeamIds.add(allyTeam.allyTeamId);
  }

  const playerNums = new Set<number>();
  const sanitizedPlayers = input.players.map((p) => {
    assertNonNegInt(p.playerNum, 'playerNum');
    if (playerNums.has(p.playerNum)) {
      throw new Error(`Duplicate playerNum: ${p.playerNum}`);
    }
    playerNums.add(p.playerNum);
    const cleanName = sanitizeScriptPlayerName(p.name);
    if (!cleanName) {
      throw new Error(
        `Player ${p.playerNum} has an empty name after sanitization`,
      );
    }
    return {
      ...p,
      name: cleanName,
      password: sanitizeTdfValue(p.password),
    };
  });

  const teamIds = new Set<number>();
  for (const team of input.teams) {
    assertNonNegInt(team.teamId, 'teamId');
    if (team.startPos) {
      assertNonNegInt(team.startPos.x, 'StartPosX');
      assertNonNegInt(team.startPos.z, 'StartPosZ');
    }
    if (teamIds.has(team.teamId)) {
      throw new Error(`Duplicate teamId: ${team.teamId}`);
    }
    if (!allyTeamIds.has(team.allyTeamId)) {
      throw new Error(
        `Team ${team.teamId} references unknown allyTeamId ${team.allyTeamId}`,
      );
    }
    if (!playerNums.has(team.teamLeader)) {
      throw new Error(
        `Team ${team.teamId} teamLeader ${team.teamLeader} does not reference a valid playerNum`,
      );
    }
    teamIds.add(team.teamId);
  }

  for (const player of sanitizedPlayers) {
    if (!player.spectator) {
      if (player.teamId === undefined || !teamIds.has(player.teamId)) {
        throw new Error(
          `Non-spectator player ${player.playerNum} (${player.name}) must reference a valid teamId`,
        );
      }
    }
  }

  const aiIndices = new Set<number>();
  const aiTeamIds = new Set<number>();
  for (const ai of input.ais) {
    assertNonNegInt(ai.aiIndex, 'aiIndex');
    if (aiIndices.has(ai.aiIndex)) {
      throw new Error(`Duplicate aiIndex: ${ai.aiIndex}`);
    }
    aiIndices.add(ai.aiIndex);

    if (!playerNums.has(ai.hostPlayerNum)) {
      throw new Error(
        `AI ${ai.aiIndex} hostPlayerNum ${ai.hostPlayerNum} does not reference a valid playerNum`,
      );
    }
    if (!teamIds.has(ai.teamId)) {
      throw new Error(
        `AI ${ai.aiIndex} references unknown teamId ${ai.teamId}`,
      );
    }
    if (aiTeamIds.has(ai.teamId)) {
      throw new Error(`Multiple AIs assigned to the same teamId ${ai.teamId}`);
    }
    aiTeamIds.add(ai.teamId);

    if (!sanitizeTdfValue(ai.name).trim()) {
      throw new Error(`AI ${ai.aiIndex} name must be non-empty`);
    }
    if (!sanitizeTdfValue(ai.shortName).trim()) {
      throw new Error(`AI ${ai.aiIndex} shortName must be non-empty`);
    }
  }

  const lines: string[] = ['[GAME]', '{'];
  lines.push('    HostIP=;');
  lines.push(`    HostPort=${input.hostPort};`);
  lines.push('    IsHost=1;');
  lines.push('    OnlyLocal=0;');

  if (input.autohostPort !== undefined) {
    const autohostIp = sanitizeTdfValue(input.autohostIp ?? '127.0.0.1').trim() || '127.0.0.1';
    lines.push(`    AutohostIP=${autohostIp};`);
    lines.push(`    AutohostPort=${input.autohostPort};`);
  }

  lines.push(`    GameType=${gameType};`);
  lines.push(`    MapName=${mapName};`);
  lines.push(`    StartPosType=${input.startPosType};`);
  lines.push(`    NumPlayers=${sanitizedPlayers.length};`);
  lines.push(`    NumTeams=${input.teams.length};`);
  lines.push(`    NumAllyTeams=${input.allyTeams.length};`);
  lines.push('    NumRestrictions=0;');

  const hasCustomPoly = input.allyTeams.some(
    (ally) => Array.isArray(ally.startPoly) && ally.startPoly.length >= 3,
  );
  const hasModStartboxesSet = Object.prototype.hasOwnProperty.call(
    input.modOptions,
    'mapmetadata_startboxes_set',
  );
  const hasModStartboxOverride = Object.prototype.hasOwnProperty.call(
    input.modOptions,
    'mapmetadata_startbox_override',
  );
  const mergedModOptions: Record<string, string> = {};
  if (!Object.prototype.hasOwnProperty.call(input.modOptions, 'ranked_game')) {
    mergedModOptions.ranked_game = '0';
  }
  if (hasCustomPoly) {
    if (!hasModStartboxOverride) {
      mergedModOptions.mapmetadata_startbox_override = encodeStartboxOverride(
        input.allyTeams,
      );
    }
  } else if (input.startBoxesSetEncoded) {
    if (!hasModStartboxesSet) {
      mergedModOptions.mapmetadata_startboxes_set = input.startBoxesSetEncoded;
    }
  } else if (
    input.startPosType === 2 &&
    input.allyTeams.length >= 2 &&
    !hasModStartboxesSet &&
    !hasModStartboxOverride
  ) {
    mergedModOptions.mapmetadata_startbox_override = encodeStartboxOverride(
      input.allyTeams,
    );
  }
  for (const [k, v] of Object.entries(input.modOptions)) {
    if (hasCustomPoly && k === 'mapmetadata_startboxes_set') {
      continue;
    }
    mergedModOptions[k] = v;
  }

  lines.push('');
  lines.push('    [MODOPTIONS]');
  lines.push('    {');
  for (const [rawKey, rawVal] of Object.entries(mergedModOptions)) {
    const k = sanitizeTdfKey(rawKey);
    const v = sanitizeTdfValue(String(rawVal));
    lines.push(`        ${k}=${v};`);
  }
  lines.push('    }');

  const mapOptionEntries = input.mapOptions
    ? Object.entries(input.mapOptions)
    : [];
  if (mapOptionEntries.length > 0) {
    lines.push('');
    lines.push('    [MAPOPTIONS]');
    lines.push('    {');
    for (const [rawKey, rawVal] of mapOptionEntries) {
      const k = sanitizeTdfKey(rawKey);
      const v = sanitizeTdfValue(String(rawVal));
      lines.push(`        ${k}=${v};`);
    }
    lines.push('    }');
  }

  const sortedAllyTeams = [...input.allyTeams].sort(
    (a, b) => a.allyTeamId - b.allyTeamId,
  );
  for (const ally of sortedAllyTeams) {
    lines.push('');
    lines.push(`    [ALLYTEAM${ally.allyTeamId}]`);
    lines.push('    {');
    lines.push('        NumAllies=0;');
    lines.push(`        StartRectLeft=${formatBoxCoord(ally.startBox.left)};`);
    lines.push(`        StartRectTop=${formatBoxCoord(ally.startBox.top)};`);
    lines.push(`        StartRectRight=${formatBoxCoord(ally.startBox.right)};`);
    lines.push(`        StartRectBottom=${formatBoxCoord(ally.startBox.bottom)};`);
    lines.push('    }');
  }

  const sortedTeams = [...input.teams].sort((a, b) => a.teamId - b.teamId);
  for (const team of sortedTeams) {
    lines.push('');
    lines.push(`    [TEAM${team.teamId}]`);
    lines.push('    {');
    lines.push(`        AllyTeam=${team.allyTeamId};`);
    lines.push(`        TeamLeader=${team.teamLeader};`);
    lines.push(`        RGBColor=${formatRgbColor(team.rgbColor)};`);
    lines.push(`        Side=${sanitizeTdfValue(team.side)};`);
    lines.push(`        Handicap=${formatHandicap(team.handicap)};`);
    if (team.startPos) {
      lines.push(`        StartPosX=${team.startPos.x};`);
      lines.push(`        StartPosZ=${team.startPos.z};`);
    }
    lines.push('    }');
  }

  const sortedPlayers = [...sanitizedPlayers].sort(
    (a, b) => a.playerNum - b.playerNum,
  );
  for (const player of sortedPlayers) {
    lines.push('');
    lines.push(`    [PLAYER${player.playerNum}]`);
    lines.push('    {');
    lines.push(`        Name=${player.name};`);
    lines.push(`        Password=${player.password};`);
    lines.push(`        Spectator=${player.spectator ? 1 : 0};`);
    if (!player.spectator) {
      lines.push(`        Team=${player.teamId};`);
    }
    lines.push('    }');
  }

  const sortedAis = [...input.ais].sort((a, b) => a.aiIndex - b.aiIndex);
  for (const ai of sortedAis) {
    lines.push('');
    lines.push(`    [AI${ai.aiIndex}]`);
    lines.push('    {');
    lines.push(`        Name=${sanitizeTdfValue(ai.name).trim()};`);
    lines.push(`        ShortName=${sanitizeTdfValue(ai.shortName).trim()};`);
    if (ai.version !== undefined && ai.version.trim() !== '') {
      lines.push(`        Version=${sanitizeTdfValue(ai.version).trim()};`);
    }
    lines.push(`        Host=${ai.hostPlayerNum};`);
    lines.push(`        Team=${ai.teamId};`);
    const optionEntries = ai.options ? Object.entries(ai.options) : [];
    if (optionEntries.length > 0) {
      lines.push('        [Options]');
      lines.push('        {');
      for (const [rawKey, rawVal] of optionEntries) {
        const k = sanitizeTdfKey(rawKey);
        let v = sanitizeTdfValue(String(rawVal));
        if (
          ai.shortName.trim().toLowerCase() === 'barb' &&
          k.toLowerCase() === 'profile' &&
          v.trim().toLowerCase() === 'aggressive'
        ) {
          v = 'hard_aggressive';
        }
        lines.push(`            ${k}=${v};`);
      }
      lines.push('        }');
    }
    lines.push('    }');
  }

  lines.push('}');
  lines.push('');
  return lines.join('\n');
}
