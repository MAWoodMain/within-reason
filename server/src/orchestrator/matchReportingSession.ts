import type { Settings, UserMetricsService } from '../metrics/userMetricsService.js';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  ARMS_RACE_MAX_PLAYERS, GLASSWAKE_WAVES, TD_VERSUS_MAX_PLAYERS,
  isCustomGameMode, campaignForMode, type CampaignDefinition,
} from '@within-reason/shared';

import type {
  CustomGameMode,
  LastCompletedMatchReportRef,
  LastCompletedMatchSummary,
  MatchArchiveMeta,
  MatchArchiveOutcome,
  MatchArchivePlayer,
  MatchBugReport,
  MatchBugReportCamera,
  MatchBugReportContext,
  MatchBugReportSelectedUnit,
  MatchReportCategory,
  MatchStatus,
  MatchTelemetryMobaChampion,
  MatchTelemetrySnapshot,
  MatchTelemetryTdTowerSummary,
  MatchTelemetryTdWave,
  RoomMode,
} from '@within-reason/shared';
import type { MatchArchiveService } from '../archive/matchArchiveService.js';
import { parseCampaignProgress } from './campaignProgress.js';

export const MAX_REPORT_PAYLOAD_BYTES = 4096;
export const MAX_TELEMETRY_PAYLOAD_BYTES = 64 * 1024;
export const MAX_REPORTS_PER_MINUTE = 10;
export const REPORT_RATE_WINDOW_MS = 60_000;
export const INTERVIEW_WINDOW_MS = 15 * 60 * 1000;
const FINALIZE_WRITES_TIMEOUT_MS = 5_000;
const MAX_SELECTED_UNITS = 5;
const MAX_RECENT_ERRORS = 8;
const CHAT_COMMAND_RE = /^!(bug|balance|ui|lag)(?:\s+([\s\S]*))?$/i;
const VALID_REPORT_CATEGORIES = new Set<MatchReportCategory>([
  'bug',
  'balance',
  'ui',
  'pathing',
  'crash',
  'lag',
  'note',
]);
const MAX_GLASSWAKE_WAVE = Math.max(...GLASSWAKE_WAVES.map(Number));

export interface MatchArchiveStartMetadata {
  settings?: Settings;
  spectatorHash?: (name:string)=>string|undefined;
  roomId: string;
  roomMode: RoomMode;
  gameMode: CustomGameMode;
  mapName: string;
  engineVersion: string;
  gameType: string;
  gitSha?: string;
  mutatorArchiveId?: string;
  mutatorSha256?: string;
  players: MatchArchivePlayer[];
  modOptions?: Record<string, string>;
}

export interface ParsedChatReport {
  category: MatchReportCategory;
  note: string;
}

export interface ParsedLuaReport {
  category: MatchReportCategory;
  note: string;
  context?: MatchBugReportContext;
  gameFrame?: number;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function asFiniteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function asNonNegInt(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return undefined;
  }
  return Math.floor(value);
}

function asTrimmedString(value: unknown, maxLen = 2048): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return undefined;
  }
  return trimmed.slice(0, maxLen);
}

const MAX_CLONE_DEPTH = 8;

function cloneSafeRecord(
  obj: Record<string, unknown>,
  depth = 0,
): Record<string, unknown> {
  if (depth >= MAX_CLONE_DEPTH) {
    return {};
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') {
      continue;
    }
    if (
      v === null ||
      typeof v === 'string' ||
      typeof v === 'number' ||
      typeof v === 'boolean'
    ) {
      if (typeof v === 'number' && !Number.isFinite(v)) {
        continue;
      }
      out[k] = v;
    } else if (Array.isArray(v)) {
      out[k] =
        depth + 1 >= MAX_CLONE_DEPTH
          ? []
          : v.slice(0, 64).map((item) => {
              if (isPlainObject(item)) {
                return cloneSafeRecord(item, depth + 1);
              }
              if (
                item === null ||
                typeof item === 'string' ||
                typeof item === 'boolean' ||
                (typeof item === 'number' && Number.isFinite(item))
              ) {
                return item;
              }
              return null;
            });
    } else if (isPlainObject(v)) {
      out[k] = cloneSafeRecord(v, depth + 1);
    }
  }
  return out;
}

function canonicalizeForHash(value: unknown, depth = 0): unknown {
  if (depth >= 16) {
    return null;
  }
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => canonicalizeForHash(item, depth + 1));
  }
  const sorted: Record<string, unknown> = {};
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  for (const [k, v] of entries) {
    sorted[k] = canonicalizeForHash(v, depth + 1);
  }
  return sorted;
}

export function formatMatchClock(seconds: number): string {
  const totalSec = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  if (totalSec >= 3600) {
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function parseChatReportCommand(text: string): ParsedChatReport | null {
  if (typeof text !== 'string') {
    return null;
  }
  const trimmed = text.trim();
  if (!trimmed) {
    return null;
  }
  const match = CHAT_COMMAND_RE.exec(trimmed);
  if (!match) {
    return null;
  }
  const category = match[1].toLowerCase() as MatchReportCategory;
  const note = (match[2] ?? '').trim();
  return { category, note };
}

function normalizeCategory(raw: unknown): MatchReportCategory {
  if (typeof raw === 'string') {
    const normalized = raw.trim().toLowerCase() as MatchReportCategory;
    if (VALID_REPORT_CATEGORIES.has(normalized)) {
      return normalized;
    }
  }
  return 'bug';
}

function sanitizeCamera(raw: unknown): MatchBugReportCamera | undefined {
  if (!isPlainObject(raw)) {
    return undefined;
  }
  const camera: MatchBugReportCamera = {};
  const name = asTrimmedString(raw.name, 64);
  if (name !== undefined) camera.name = name;
  const px = asFiniteNumber(raw.px);
  if (px !== undefined) camera.px = px;
  const py = asFiniteNumber(raw.py);
  if (py !== undefined) camera.py = py;
  const pz = asFiniteNumber(raw.pz);
  if (pz !== undefined) camera.pz = pz;
  const rx = asFiniteNumber(raw.rx);
  if (rx !== undefined) camera.rx = rx;
  const ry = asFiniteNumber(raw.ry);
  if (ry !== undefined) camera.ry = ry;
  const dist = asFiniteNumber(raw.dist);
  if (dist !== undefined) camera.dist = dist;
  const height = asFiniteNumber(raw.height);
  if (height !== undefined) camera.height = height;
  return Object.keys(camera).length > 0 ? camera : undefined;
}

function sanitizeSelectedUnits(
  raw: unknown,
): MatchBugReportSelectedUnit[] | undefined {
  if (!Array.isArray(raw)) {
    return undefined;
  }
  const units: MatchBugReportSelectedUnit[] = [];
  for (const item of raw) {
    if (units.length >= MAX_SELECTED_UNITS) {
      break;
    }
    if (!isPlainObject(item)) {
      continue;
    }
    const defName = asTrimmedString(item.defName, 128);
    if (!defName) {
      continue;
    }
    const unit: MatchBugReportSelectedUnit = { defName };
    const unitID = asNonNegInt(item.unitID);
    if (unitID !== undefined) unit.unitID = unitID;
    const hp = asFiniteNumber(item.hp);
    if (hp !== undefined) unit.hp = hp;
    const maxHp = asFiniteNumber(item.maxHp);
    if (maxHp !== undefined) unit.maxHp = maxHp;
    const xp = asFiniteNumber(item.xp);
    if (xp !== undefined) unit.xp = xp;
    const tdRank = asFiniteNumber(item.tdRank ?? item.td_rank);
    if (tdRank !== undefined) unit.tdRank = tdRank;
    const tdKills = asFiniteNumber(item.tdKills ?? item.td_kills);
    if (tdKills !== undefined) unit.tdKills = tdKills;
    units.push(unit);
  }
  return units.length > 0 ? units : undefined;
}

const BENIGN_BAR_CONSOLE_SUBSTRINGS = [
  '[setconfigint] key "advsky" is deprecated',
  'removed ceg_test_projectile_unit_ceg_test_projectile weapondef, missing model',
  'grass: failed to load image for grass:',
];

export function isBenignBarConsoleLine(line: string): boolean {
  const low = line.toLowerCase();
  if (low.includes('[wr bug]')) {
    return true;
  }
  if (low.includes('failed to load:') && low.includes('(no getinfo() call)')) {
    return true;
  }
  for (const needle of BENIGN_BAR_CONSOLE_SUBSTRINGS) {
    if (low.includes(needle)) {
      return true;
    }
  }
  return false;
}

function sanitizeRecentErrors(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) {
    return undefined;
  }
  const seen = new Set<string>();
  const errors: string[] = [];
  for (const item of raw) {
    const line = asTrimmedString(item, 512);
    if (!line || seen.has(line) || isBenignBarConsoleLine(line)) {
      continue;
    }
    seen.add(line);
    errors.push(line);
    if (errors.length >= MAX_RECENT_ERRORS) {
      break;
    }
  }
  return errors.length > 0 ? errors : undefined;
}

function sanitizeReportContext(raw: unknown): MatchBugReportContext | undefined {
  if (!isPlainObject(raw)) {
    return undefined;
  }
  const ctx: MatchBugReportContext = {};
  const gameFrame = asNonNegInt(raw.gameFrame);
  if (gameFrame !== undefined) ctx.gameFrame = gameFrame;
  const clock = asTrimmedString(raw.clock, 32);
  if (clock !== undefined) ctx.clock = clock;
  const camera = sanitizeCamera(raw.camera);
  if (camera !== undefined) ctx.camera = camera;
  if (isPlainObject(raw.cursorWorld)) {
    const x = asFiniteNumber(raw.cursorWorld.x);
    const z = asFiniteNumber(raw.cursorWorld.z);
    if (x !== undefined && z !== undefined) {
      ctx.cursorWorld = { x, z };
    }
  }
  const selectedUnits = sanitizeSelectedUnits(raw.selectedUnits);
  if (selectedUnits !== undefined) ctx.selectedUnits = selectedUnits;
  if (isPlainObject(raw.modeState)) {
    const modeState = cloneSafeRecord(raw.modeState);
    if (Object.keys(modeState).length > 0) {
      ctx.modeState = modeState;
    }
  }
  const recentErrors = sanitizeRecentErrors(raw.recentErrors);
  if (recentErrors !== undefined) ctx.recentErrors = recentErrors;

  return Object.keys(ctx).length > 0 ? ctx : undefined;
}

export function parseLuaReportMessage(data: string): ParsedLuaReport | null {
  if (typeof data !== 'string' || !data.startsWith('WR_REPORT:')) {
    return null;
  }
  if (Buffer.byteLength(data, 'utf8') > MAX_REPORT_PAYLOAD_BYTES) {
    return null;
  }
  const jsonPart = data.slice('WR_REPORT:'.length).trim();
  if (!jsonPart) {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonPart);
  } catch {
    return null;
  }
  if (!isPlainObject(parsed)) {
    return null;
  }

  const category = normalizeCategory(parsed.category);
  const note = typeof parsed.note === 'string' ? parsed.note.trim() : '';
  const context = sanitizeReportContext(parsed.context);
  const gameFrame = asNonNegInt(parsed.gameFrame) ?? context?.gameFrame;

  return {
    category,
    note,
    ...(context ? { context } : {}),
    ...(gameFrame !== undefined ? { gameFrame } : {}),
  };
}

function sanitizeTdWaves(raw: unknown): MatchTelemetryTdWave[] | undefined {
  if (!Array.isArray(raw)) {
    return undefined;
  }
  const waves: MatchTelemetryTdWave[] = [];
  for (const item of raw) {
    if (!isPlainObject(item)) continue;
    const wave = asNonNegInt(item.wave);
    if (wave === undefined) continue;
    const entry: MatchTelemetryTdWave = { wave };
    if (Array.isArray(item.domains)) {
      entry.domains = item.domains
        .map((d) => asTrimmedString(d, 32))
        .filter((d): d is string => d !== undefined);
    }
    const totalHp = asFiniteNumber(item.totalHp);
    if (totalHp !== undefined) entry.totalHp = totalHp;
    const count = asNonNegInt(item.count);
    if (count !== undefined) entry.count = count;
    const livesBefore = asFiniteNumber(item.livesBefore);
    if (livesBefore !== undefined) entry.livesBefore = livesBefore;
    const livesAfter = asFiniteNumber(item.livesAfter);
    if (livesAfter !== undefined) entry.livesAfter = livesAfter;
    if (isPlainObject(item.leakedByDef)) {
      const leaked: Record<string, number> = {};
      for (const [k, v] of Object.entries(item.leakedByDef)) {
        if (k === '__proto__' || k === 'constructor' || k === 'prototype') {
          continue;
        }
        const n = asNonNegInt(v);
        if (n !== undefined) leaked[k] = n;
      }
      entry.leakedByDef = leaked;
    }
    const durationSec = asFiniteNumber(item.durationSec);
    if (durationSec !== undefined) entry.durationSec = durationSec;
    const metalTotal = asFiniteNumber(item.metalTotal);
    if (metalTotal !== undefined) entry.metalTotal = metalTotal;
    waves.push(entry);
  }
  return waves;
}

function sanitizeTdTowers(
  raw: unknown,
): Record<string, MatchTelemetryTdTowerSummary> | undefined {
  if (!isPlainObject(raw)) {
    return undefined;
  }
  const towers: Record<string, MatchTelemetryTdTowerSummary> = {};
  for (const [towerId, val] of Object.entries(raw)) {
    if (
      towerId === '__proto__' ||
      towerId === 'constructor' ||
      towerId === 'prototype' ||
      !isPlainObject(val)
    ) {
      continue;
    }
    const towerWaves = asFiniteNumber(val.towerWaves);
    const metalWaves = asFiniteNumber(val.metalWaves);
    towers[towerId] = {
      ...(towerWaves != null && towerWaves >= 0 && metalWaves != null && metalWaves >= 0
        ? { towerWaves, metalWaves }
        : {}),
      built: asNonNegInt(val.built) ?? 0,
      sold: asNonNegInt(val.sold) ?? 0,
      maxRank: asNonNegInt(val.maxRank) ?? 0,
      totalKills: asNonNegInt(val.totalKills) ?? 0,
      totalDamage: asFiniteNumber(val.totalDamage) ?? 0,
      totalMetalInvested: asFiniteNumber(val.totalMetalInvested) ?? 0,
    };
  }
  return towers;
}

function sanitizeMobaChampions(
  raw: unknown,
): MatchTelemetryMobaChampion[] | undefined {
  if (!Array.isArray(raw)) {
    return undefined;
  }
  const champs: MatchTelemetryMobaChampion[] = [];
  for (const item of raw) {
    if (!isPlainObject(item)) continue;
    const defName = asTrimmedString(item.defName, 128);
    const team = asNonNegInt(item.team);
    if (!defName || team === undefined) continue;
    const champ: MatchTelemetryMobaChampion = { defName, team };
    const lane = asTrimmedString(item.lane, 32);
    if (lane !== undefined) champ.lane = lane;
    const level = asNonNegInt(item.level);
    if (level !== undefined) champ.level = level;
    const kills = asNonNegInt(item.kills);
    if (kills !== undefined) champ.kills = kills;
    const deaths = asNonNegInt(item.deaths);
    if (deaths !== undefined) champ.deaths = deaths;
    const assists = asNonNegInt(item.assists);
    if (assists !== undefined) champ.assists = assists;
    const gold = asFiniteNumber(item.gold);
    if (gold !== undefined) champ.gold = gold;
    champs.push(champ);
  }
  return champs;
}

// The payload is sent by a player client. Accept only bounded counters and
// leave the match result to the engine's SERVER_GAMEOVER event.
function parseGlasswakeReport(
  data: Record<string, unknown>,
  updatedAt: string,
): MatchTelemetrySnapshot | null {
  const summary = data.glasswake;
  const waveReached = asNonNegInt(data.waveReached);
  const gameFrame = asNonNegInt(data.gameFrame);
  if (!isPlainObject(summary) || gameFrame === undefined || gameFrame > 0x7fffffff ||
      waveReached === undefined || waveReached > MAX_GLASSWAKE_WAVE ||
      !Array.isArray(data.waves) || data.waves.length !== waveReached) return null;
  const waves: MatchTelemetryTdWave[] = [];
  for (const row of data.waves) {
    if (!isPlainObject(row) || row.wave !== waves.length + 1) return null;
    const count = asNonNegInt(row.count);
    if (count === undefined || count > 65535) return null;
    waves.push({ wave: row.wave, count });
  }
  const swarmKills = asNonNegInt(summary.swarmKills);
  const commanders = asNonNegInt(summary.commanders);
  const supplies = asNonNegInt(summary.supplies);
  const repairs = asNonNegInt(summary.repairs);
  const crownHealthPercent = asNonNegInt(summary.crownHealthPercent);
  if (swarmKills === undefined || swarmKills > 65535 * waveReached ||
      commanders === undefined || commanders > 65535 ||
      supplies === undefined || repairs === undefined ||
      supplies + repairs > Math.max(0, waveReached - 1)) return null;
  return {
    gameMode: 'glasswake',
    updatedAt,
    gameFrame,
    durationSec: Math.floor(gameFrame / 30),
    waveReached,
    waves,
    glasswake: {
      swarmKills, commanders, supplies, repairs,
      ...(crownHealthPercent !== undefined && crownHealthPercent <= 100 ? { crownHealthPercent } : {}),
    },
  };
}

// Campaigns and Arms Race report unit counters but only GAME_OVER decides the winner.
function parseUnitReport(
  definition: CampaignDefinition | 'armsrace', data: Record<string, unknown>, updatedAt: string,
): MatchTelemetrySnapshot | null {
  const counter = (value: unknown): value is number =>
    typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 0x7fffffff;
  const maxTeams = definition === 'armsrace' ? ARMS_RACE_MAX_PLAYERS : definition.maxTeams;
  const { gameFrame, customUnitsBuiltCount } = data;
  if (!isPlainObject(data.extra)) return null;
  const rows = data.extra.units;
  if (!counter(gameFrame) || !Array.isArray(rows) ||
      rows.length < 2 || rows.length > maxTeams) return null;
  const units: { team: number; finished: number; lost: number; kills: number }[] = [];
  for (const row of rows) {
    if (!isPlainObject(row)) return null;
    const { team, finished, lost, kills } = row;
    if (!counter(team) || team >= rows.length || units.some(u => u.team === team) ||
        !counter(finished) || !counter(lost) || !counter(kills)) return null;
    units.push({ team, finished, lost, kills });
  }
  const snapshot: MatchTelemetrySnapshot = {
    gameMode: definition === 'armsrace' ? definition : definition.mode,
    updatedAt, gameFrame, durationSec: Math.floor(gameFrame / 30),
    teamCount: units.length, extra: { units },
  };
  if (definition === 'armsrace') {
    const era = data.armsRaceEra;
    if (counter(era) && era >= 1 && era <= 6) snapshot.armsRaceEra = era;
  } else {
    const campaign = parseCampaignProgress(data.extra.campaign, gameFrame, definition.stagesPerMission);
    if (campaign) snapshot.extra = { units, campaign };
    if (counter(customUnitsBuiltCount)) snapshot.customUnitsBuiltCount = customUnitsBuiltCount;
  }
  return snapshot;
}

export function parseLuaTelemetryMessage(
  data: string,
  defaultGameMode: CustomGameMode,
  nowIso?: string,
): MatchTelemetrySnapshot | null {
  if (typeof data !== 'string' || !data.startsWith('WR_TELEMETRY:')) {
    return null;
  }
  if (Buffer.byteLength(data, 'utf8') > MAX_TELEMETRY_PAYLOAD_BYTES) {
    return null;
  }
  const jsonPart = data.slice('WR_TELEMETRY:'.length).trim();
  if (!jsonPart) {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonPart);
  } catch {
    return null;
  }
  if (!isPlainObject(parsed)) {
    return null;
  }

  const rawGameMode =
    typeof parsed.gameMode === 'string'
      ? parsed.gameMode.trim().toLowerCase()
      : undefined;
  const gameMode = isCustomGameMode(rawGameMode) ? rawGameMode : defaultGameMode;
  // Reverse TD has no client snapshot. Only the engine decides the winner.
  if (gameMode === 'rtd' || defaultGameMode === 'rtd') return null;
  const campaign = campaignForMode(defaultGameMode);
  if (campaign || campaignForMode(gameMode) || defaultGameMode === 'armsrace' || gameMode === 'armsrace') {
    return rawGameMode === defaultGameMode
      ? parseUnitReport(campaign ?? 'armsrace', parsed, nowIso ?? new Date().toISOString())
      : null;
  }
  if (gameMode === 'glasswake' || defaultGameMode === 'glasswake') {
    return gameMode === defaultGameMode
      ? parseGlasswakeReport(parsed, nowIso ?? new Date().toISOString())
      : null;
  }

  const updatedAt =
    typeof parsed.updatedAt === 'string' &&
    !Number.isNaN(Date.parse(parsed.updatedAt))
      ? parsed.updatedAt
      : (nowIso ?? new Date().toISOString());

  const snapshot: MatchTelemetrySnapshot = {
    gameMode,
    updatedAt,
  };

  const gameFrame = asNonNegInt(parsed.gameFrame);
  if (gameFrame !== undefined) snapshot.gameFrame = gameFrame;
  const durationSec = asFiniteNumber(parsed.durationSec);
  if (durationSec !== undefined && durationSec >= 0) {
    snapshot.durationSec = durationSec;
  }
  if (
    parsed.winner === null ||
    typeof parsed.winner === 'string' ||
    (typeof parsed.winner === 'number' && Number.isFinite(parsed.winner))
  ) {
    snapshot.winner = parsed.winner;
  }
  const outcome = asTrimmedString(parsed.outcome, 64);
  if (outcome !== undefined) snapshot.outcome = outcome;

  if (gameMode === 'td' && parsed.variant === 'versus') {
    snapshot.variant = 'versus';
    snapshot.sabotage = parsed.sabotage === true;
    const winnerLane = asNonNegInt(parsed.winnerLane);
    if (winnerLane !== undefined && winnerLane <= TD_VERSUS_MAX_PLAYERS) snapshot.winnerLane = winnerLane;
    if (Array.isArray(parsed.laneResults)) {
      snapshot.laneResults = [];
      for (const row of parsed.laneResults.slice(0, TD_VERSUS_MAX_PLAYERS)) {
        if (!isPlainObject(row)) continue;
        const lane = asNonNegInt(row.lane);
        const team = asNonNegInt(row.team);
        if (!lane || lane > TD_VERSUS_MAX_PLAYERS || team === undefined ||
            snapshot.laneResults.some((result) => result.lane === lane)) continue;
        snapshot.laneResults.push({
          lane,
          team,
          playerId: asNonNegInt(row.playerId),
          playerName: asTrimmedString(row.playerName, 128) ?? `Lane ${lane}`,
          placement: asNonNegInt(row.placement) ?? 0,
          eliminatedFrame: asNonNegInt(row.eliminatedFrame),
          wavesSurvived: asNonNegInt(row.wavesSurvived) ?? 0,
          lives: asNonNegInt(row.lives) ?? 0,
          metal: asNonNegInt(row.metal) ?? 0,
          kills: asNonNegInt(row.kills) ?? 0,
          leaks: asNonNegInt(row.leaks) ?? 0,
          sabotageSpent: asNonNegInt(row.sabotageSpent) ?? 0,
          sabotageSends: asNonNegInt(row.sabotageSends) ?? 0,
          sabotageLeaks: asNonNegInt(row.sabotageLeaks) ?? 0,
        });
      }
    }
  }
  const waves = sanitizeTdWaves(parsed.waves);
  if (waves !== undefined) snapshot.waves = waves;
  const towers = sanitizeTdTowers(parsed.towers);
  if (towers !== undefined) snapshot.towers = towers;
  if (isPlainObject(parsed.abilities)) {
    const abilities: { empCasts?: number; junoCasts?: number } = {};
    const empCasts = asNonNegInt(parsed.abilities.empCasts);
    if (empCasts !== undefined) abilities.empCasts = empCasts;
    const junoCasts = asNonNegInt(parsed.abilities.junoCasts);
    if (junoCasts !== undefined) abilities.junoCasts = junoCasts;
    if (Object.keys(abilities).length > 0) {
      snapshot.abilities = abilities;
    }
  }
  const waveReached = asNonNegInt(parsed.waveReached);
  if (waveReached !== undefined) snapshot.waveReached = waveReached;
  const livesRemaining = asNonNegInt(parsed.livesRemaining);
  if (livesRemaining !== undefined) snapshot.livesRemaining = livesRemaining;

  const blueKills = asNonNegInt(parsed.blueKills);
  if (blueKills !== undefined) snapshot.blueKills = blueKills;
  const redKills = asNonNegInt(parsed.redKills);
  if (redKills !== undefined) snapshot.redKills = redKills;
  if (Array.isArray(parsed.turretFallTimes)) {
    const fallTimes: Array<{
      side?: string;
      lane?: string;
      tier?: number;
      timeSec: number;
    }> = [];
    for (const item of parsed.turretFallTimes) {
      if (!isPlainObject(item)) continue;
      const timeSec = asFiniteNumber(item.timeSec);
      if (timeSec === undefined) continue;
      const entry: { side?: string; lane?: string; tier?: number; timeSec: number } =
        { timeSec };
      const side = asTrimmedString(item.side, 16);
      if (side !== undefined) entry.side = side;
      const lane = asTrimmedString(item.lane, 16);
      if (lane !== undefined) entry.lane = lane;
      const tier = asNonNegInt(item.tier);
      if (tier !== undefined) entry.tier = tier;
      fallTimes.push(entry);
    }
    snapshot.turretFallTimes = fallTimes;
  }
  const champions = sanitizeMobaChampions(parsed.champions);
  if (champions !== undefined) snapshot.champions = champions;

  const teamCount = asNonNegInt(parsed.teamCount);
  if (teamCount !== undefined) snapshot.teamCount = teamCount;
  if (Array.isArray(parsed.customUnitsEnabled)) {
    snapshot.customUnitsEnabled = parsed.customUnitsEnabled
      .map((u) => asTrimmedString(u, 128))
      .filter((u): u is string => u !== undefined);
  }
  const customUnitsBuiltCount = asNonNegInt(parsed.customUnitsBuiltCount);
  if (customUnitsBuiltCount !== undefined) {
    snapshot.customUnitsBuiltCount = customUnitsBuiltCount;
  }

  if (isPlainObject(parsed.extra)) {
    const extra = cloneSafeRecord(parsed.extra);
    if (Object.keys(extra).length > 0) {
      snapshot.extra = extra;
    }
  }

  return snapshot;
}

export class PlayerReportRateLimiter {
  private readonly maxReports: number;
  private readonly windowMs: number;
  private readonly nowMs: () => number;
  private readonly timestampsByPlayer = new Map<number, number[]>();

  constructor(options?: {
    maxReports?: number;
    windowMs?: number;
    nowMs?: () => number;
  }) {
    this.maxReports = options?.maxReports ?? MAX_REPORTS_PER_MINUTE;
    this.windowMs = options?.windowMs ?? REPORT_RATE_WINDOW_MS;
    this.nowMs = options?.nowMs ?? Date.now;
  }

  tryAcquire(playerNum: number): boolean {
    const now = this.nowMs();
    const cutoff = now - this.windowMs;
    const prev = this.timestampsByPlayer.get(playerNum) ?? [];
    const active = prev.filter((ts) => ts > cutoff);
    if (active.length >= this.maxReports) {
      this.timestampsByPlayer.set(playerNum, active);
      return false;
    }
    active.push(now);
    this.timestampsByPlayer.set(playerNum, active);
    return true;
  }
}

export async function resolveMatchDemoPath(
  dedicatedDir: string,
  demoName?: string | null,
): Promise<string | null> {
  const demoDirs = [
    path.resolve(dedicatedDir, 'demos-server'),
    path.resolve(dedicatedDir, 'demos'),
  ];

  const isRegularDemoFile = async (candidate: string): Promise<boolean> => {
    if (!candidate.toLowerCase().endsWith('.sdfz')) {
      return false;
    }
    try {
      const lst = await fs.promises.lstat(candidate);
      return lst.isFile() && !lst.isSymbolicLink();
    } catch {
      return false;
    }
  };

  if (demoName && demoName.trim()) {
    const trimmed = demoName.trim().replace(/\\/g, '/');
    if (
      !trimmed.includes('\0') &&
      !trimmed.startsWith('/') &&
      !trimmed.split('/').includes('..')
    ) {
      const resolvedDed = path.resolve(dedicatedDir);
      const relCandidate = path.resolve(resolvedDed, trimmed);
      const insideDemoDir = demoDirs.some((dir) =>
        relCandidate.startsWith(dir + path.sep),
      );
      if (insideDemoDir && (await isRegularDemoFile(relCandidate))) {
        return relCandidate;
      }
    }

    const safeBase = path.basename(trimmed);
    if (
      safeBase &&
      safeBase !== '.' &&
      safeBase !== '..' &&
      safeBase.toLowerCase().endsWith('.sdfz')
    ) {
      for (const dir of demoDirs) {
        const candidate = path.join(dir, safeBase);
        if (await isRegularDemoFile(candidate)) {
          return candidate;
        }
      }
    }
  }

  let newestPath: string | null = null;
  let newestMtimeMs = -1;
  for (const dir of demoDirs) {
    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.sdfz')) {
        continue;
      }
      const candidate = path.join(dir, entry.name);
      try {
        const lst = await fs.promises.lstat(candidate);
        if (lst.isFile() && !lst.isSymbolicLink() && lst.mtimeMs >= newestMtimeMs) {
          newestMtimeMs = lst.mtimeMs;
          newestPath = candidate;
        }
      } catch {
        // Ignore vanished file
      }
    }
  }
  return newestPath;
}

export interface MatchReportingSessionOptions {
  metrics?: UserMetricsService;
  archiveService: MatchArchiveService;
  metadata: MatchArchiveStartMetadata;
  nowMs?: () => number;
}

export class MatchReportingSession {
  private readonly archiveService: MatchArchiveService;
  private readonly metadata: MatchArchiveStartMetadata;
  private readonly nowMs: () => number;
  private readonly rateLimiter: PlayerReportRateLimiter;
  private readonly playerNamesByNum = new Map<number, string>();
  private readonly reports: MatchBugReport[] = [];
  private readonly inFlightWrites = new Set<Promise<unknown>>();

  private metrics?: UserMetricsService;
  private metricsId = '';
  private matchId: string | null = null;
  private startPromise: Promise<string | null> | null = null;
  private demoName: string | null = null;
  private liveStartedAtMs: number | null = null;
  private serverDesync?: MatchArchiveMeta['serverDesync'];
  private gameOver = false;
  private gameOverAtMs: number | null = null;
  private winningAllyTeams: number[] = [];
  private reportSeqCounter = 0;
  private lastTelemetryDedupKey: string | null = null;
  private latestTelemetry: MatchTelemetrySnapshot | null = null;
  private finalized = false;

  constructor(options: MatchReportingSessionOptions) {
    this.archiveService = options.archiveService;
    this.metadata = options.metadata;
    this.metrics = options.metrics;
    this.nowMs = options.nowMs ?? Date.now;
    this.rateLimiter = new PlayerReportRateLimiter({ nowMs: this.nowMs });

    options.metadata.players.forEach((p, idx) => {
      if (p.name) {
        this.playerNamesByNum.set(idx, p.name);
      }
    });
  }

  getMatchId(): string | null {
    return this.matchId;
  }

  getDemoName(): string | null {
    return this.demoName;
  }

  setPlayerName(playerNum: number, name: string): void {
    const clean = name.trim();
    if (clean) {
      this.playerNamesByNum.set(playerNum, clean);
    }
  }

  joined(num: number, name: string): void {
    this.metrics?.join(
      this.metricsId,
      num,
      name,
      new Date(this.nowMs()).toISOString(),
      this.metadata.spectatorHash?.(name),
    );
  }

  departed(num: number, reason?: number): void {
    this.metrics?.leave(
      this.metricsId,
      num,
      new Date(this.nowMs()).toISOString(),
      reason,
    );
  }

  recordServerDesync(event: NonNullable<MatchArchiveMeta['serverDesync']>): void {
    if (this.serverDesync?.firstFrame === undefined) this.serverDesync = event;
  }

  markLive(demoName?: string): void {
    if (this.liveStartedAtMs === null) {
      this.liveStartedAtMs = this.nowMs();
      this.metrics?.live(this.metricsId);
    }
    if (demoName && demoName.trim()) {
      this.demoName = demoName.trim();
    }
  }

  recordGameOver(winningAllyTeams: number[]): void {
    this.gameOver = true;
    if (this.gameOverAtMs === null) {
      this.gameOverAtMs = this.nowMs();
    }
    this.winningAllyTeams = [...winningAllyTeams];
  }

  start(rawScript?: string): Promise<string | null> {
    if (this.startPromise) {
      return this.startPromise;
    }
    const startedAt = new Date(this.nowMs()).toISOString();
    const generatedId = this.archiveService.generateMatchId(
      this.metadata.gameMode,
      new Date(this.nowMs()),
    );

    this.metricsId = generatedId;
    this.metrics?.start({ ...this.metadata, matchId: generatedId, startedAt });
    this.startPromise = this.archiveService
      .startMatchSession({
        matchId: generatedId,
        roomId: this.metadata.roomId,
        startedAt,
        roomMode: this.metadata.roomMode,
        gameMode: this.metadata.gameMode,
        mapName: this.metadata.mapName,
        engineVersion: this.metadata.engineVersion,
        gameType: this.metadata.gameType,
        gitSha: this.metadata.gitSha,
        mutatorArchiveId: this.metadata.mutatorArchiveId,
        mutatorSha256: this.metadata.mutatorSha256,
        players: this.metadata.players,
        modOptions: this.metadata.modOptions,
        rawScript,
      })
      .then((meta) => {
        this.matchId = meta.matchId;
        return meta.matchId;
      })
      .catch((err) => {
        console.warn(
          `[MatchArchive] Failed to start match archive session: ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
        return null;
      });

    return this.startPromise;
  }

  private trackWrite(op: Promise<unknown>): void {
    this.inFlightWrites.add(op);
    void op.finally(() => {
      this.inFlightWrites.delete(op);
    });
  }

  private resolvePlayerName(playerNum: number): string {
    return this.playerNamesByNum.get(playerNum) ?? `Player#${playerNum}`;
  }

  private recordReport(params: {
    source: 'chat' | 'ui';
    category: MatchReportCategory;
    note: string;
    playerNum: number;
    gameFrame?: number;
    context?: MatchBugReportContext;
  }): { accepted: boolean; confirmation?: string } {
    if (this.finalized) {
      return { accepted: false };
    }
    if (!this.rateLimiter.tryAcquire(params.playerNum)) {
      return { accepted: false };
    }

    const now = this.nowMs();
    this.reportSeqCounter += 1;
    const reportSeq = this.reportSeqCounter;
    const reportId = `r-${reportSeq}-${crypto.randomBytes(3).toString('hex')}`;
    const approxGameSec =
      params.gameFrame !== undefined
        ? Math.floor(params.gameFrame / 30)
        : this.liveStartedAtMs !== null
          ? Math.max(0, Math.floor((now - this.liveStartedAtMs) / 1000))
          : 0;

    const report: MatchBugReport = {
      reportId,
      reportSeq,
      source: params.source,
      category: params.category,
      note: params.note,
      playerNum: params.playerNum,
      playerName: this.resolvePlayerName(params.playerNum),
      receivedAt: new Date(now).toISOString(),
      approxGameSec,
      ...(params.gameFrame !== undefined ? { gameFrame: params.gameFrame } : {}),
      ...(params.context ? { context: params.context } : {}),
    };

    this.reports.push(report);

    this.metrics?.report(this.metricsId, report);
    const writeOp = (this.startPromise ?? Promise.resolve(this.matchId))
      .then((id) => {
        if (!id) return;
        return this.archiveService.appendReport(id, report);
      })
      .catch((err) => {
        console.warn(
          `[MatchArchive] Failed to append report #${reportSeq}: ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
      });
    this.trackWrite(writeOp);

    const confirmation = `Logged #${reportSeq} [${params.category}] at ${formatMatchClock(approxGameSec)} — replay & context saved`;
    return { accepted: true, confirmation };
  }

  handlePlayerChat(
    playerNum: number,
    text: string,
  ): { accepted: boolean; confirmation?: string } {
    const parsed = parseChatReportCommand(text);
    if (!parsed) {
      return { accepted: false };
    }
    if (Buffer.byteLength(text, 'utf8') > MAX_REPORT_PAYLOAD_BYTES) {
      return { accepted: false };
    }
    return this.recordReport({
      source: 'chat',
      category: parsed.category,
      note: parsed.note,
      playerNum,
    });
  }

  handleLuaMsg(
    playerNum: number,
    data: string,
  ): {
    kind: 'report' | 'telemetry' | 'ignored';
    accepted?: boolean;
    confirmation?: string;
    isTerminalOutcome?: boolean;
  } {
    if (typeof data !== 'string') {
      return { kind: 'ignored' };
    }

    if (data.startsWith('WR_REPORT:')) {
      const parsed = parseLuaReportMessage(data);
      if (!parsed) {
        return { kind: 'report', accepted: false };
      }
      const res = this.recordReport({
        source: 'ui',
        category: parsed.category,
        note: parsed.note,
        playerNum,
        gameFrame: parsed.gameFrame,
        context: parsed.context,
      });
      return { kind: 'report', ...res };
    }

    if (data.startsWith('WR_TELEMETRY:')) {
      if (this.finalized) {
        return { kind: 'telemetry', accepted: false };
      }
      const nowIso = new Date(this.nowMs()).toISOString();
      const snapshot = parseLuaTelemetryMessage(
        data,
        this.metadata.gameMode,
        nowIso,
      );
      if (!snapshot) {
        return { kind: 'telemetry', accepted: false };
      }
      if (
        snapshot.gameFrame !== undefined &&
        this.latestTelemetry?.gameFrame !== undefined &&
        snapshot.gameFrame < this.latestTelemetry.gameFrame
      ) {
        return { kind: 'telemetry', accepted: false };
      }

      // A late unit-only GameOver packet must not erase stage timing data.
      // Merge before deduplication so an equivalent retransmit is ignored.
      if (campaignForMode(snapshot.gameMode) && snapshot.extra && !snapshot.extra.campaign &&
          this.latestTelemetry?.extra?.campaign) {
        snapshot.extra.campaign = this.latestTelemetry.extra.campaign;
      }
      const { updatedAt: _omitUpdatedAt, ...dedupBody } = snapshot;
      const payloadHash = crypto
        .createHash('sha256')
        .update(JSON.stringify(canonicalizeForHash(dedupBody)))
        .digest('hex');
      const dedupKey = `${snapshot.gameFrame ?? 'none'}:${payloadHash}`;
      if (dedupKey === this.lastTelemetryDedupKey) {
        return { kind: 'telemetry', accepted: false };
      }

      this.lastTelemetryDedupKey = dedupKey;
      this.latestTelemetry = snapshot;

      const rawOutcome = snapshot.outcome?.toLowerCase();
      const isTerminalOutcome =
        rawOutcome === 'victory' ||
        rawOutcome === 'defeat' ||
        rawOutcome === 'draw';
      if (isTerminalOutcome) {
        this.gameOver = true;
        if (this.gameOverAtMs === null) {
          this.gameOverAtMs = this.nowMs();
        }
      }

      const writeOp = (this.startPromise ?? Promise.resolve(this.matchId))
        .then((id) => {
          if (!id) return;
          return this.archiveService.saveTelemetry(id, snapshot);
        })
        .catch((err) => {
          console.warn(
            `[MatchArchive] Failed to save telemetry snapshot: ${
              err instanceof Error ? err.message : String(err)
            }`,
          );
        });
      this.trackWrite(writeOp);
      return {
        kind: 'telemetry',
        accepted: true,
        ...(isTerminalOutcome ? { isTerminalOutcome: true } : {}),
      };
    }

    return { kind: 'ignored' };
  }

  private deriveOutcome(
    finalStatus: MatchStatus,
    detailOrError?: string,
  ): MatchArchiveOutcome {
    const status: MatchArchiveOutcome['status'] =
      finalStatus === 'ERROR'
        ? 'error'
        : this.gameOver
          ? 'completed'
          : 'stopped';

    const telemetryWinner = this.latestTelemetry?.winner;
    const hasTelemetryWinner =
      telemetryWinner !== undefined &&
      telemetryWinner !== null &&
      !(typeof telemetryWinner === 'string' && telemetryWinner.trim() === '');

    const effectiveWinningAllyTeams: number[] =
      this.winningAllyTeams.length > 0
        ? [...this.winningAllyTeams]
        : typeof telemetryWinner === 'number' &&
            Number.isInteger(telemetryWinner) &&
            telemetryWinner >= 0
          ? [telemetryWinner]
          : [];

    let result: MatchArchiveOutcome['result'];
    const rawTelemetryOutcome = this.latestTelemetry?.outcome?.toLowerCase();
    if (this.metadata.gameMode === 'rtd' && this.gameOver) {
      const versus = this.metadata.modOptions?.rtd_style === 'versus';
      result = !effectiveWinningAllyTeams.length ? 'draw'
        : versus || effectiveWinningAllyTeams.includes(0) ? 'victory' : 'defeat';
    } else if (campaignForMode(this.metadata.gameMode) && this.gameOver) {
      result = effectiveWinningAllyTeams.length !== 1 ? 'draw'
        : effectiveWinningAllyTeams[0] === 0 ? 'victory' : 'defeat';
    } else if (
      (this.metadata.gameMode === 'siege' || this.metadata.gameMode === 'scav' ||
        this.metadata.gameMode === 'glasswake') &&
      this.gameOver && effectiveWinningAllyTeams.length
    ) {
      // Co-op players are always on alliance zero.
      result = effectiveWinningAllyTeams.includes(0) ? 'victory' : 'defeat';
    } else if (
      rawTelemetryOutcome === 'victory' ||
      rawTelemetryOutcome === 'defeat' ||
      rawTelemetryOutcome === 'draw'
    ) {
      result = rawTelemetryOutcome;
    } else if (
      this.metadata.gameMode === 'td' &&
      !this.isTdVersus() &&
      this.latestTelemetry?.livesRemaining !== undefined &&
      this.latestTelemetry.livesRemaining <= 0
    ) {
      result = 'defeat';
    } else if (this.gameOver) {
      if (effectiveWinningAllyTeams.length === 0 && !hasTelemetryWinner) {
        result = 'draw';
      } else if (
        this.metadata.gameMode === 'td' &&
        !this.isTdVersus() &&
        effectiveWinningAllyTeams.includes(0)
      ) {
        result = 'victory';
      } else {
        result = 'unknown';
      }
    }

    // Keep the archived winner and metrics consistent with the engine result.
    const winner = (this.metadata.gameMode === 'siege' || this.metadata.gameMode === 'rtd' ||
        this.metadata.gameMode === 'armsrace' ||
        campaignForMode(this.metadata.gameMode)) &&
        effectiveWinningAllyTeams.length === 1
      ? effectiveWinningAllyTeams[0]
      : telemetryWinner;
    return {
      status,
      ...(winner !== undefined ? { winner } : {}),
      ...(effectiveWinningAllyTeams.length > 0
        ? { winningAllyTeams: effectiveWinningAllyTeams }
        : {}),
      ...(this.latestTelemetry?.waveReached !== undefined
        ? { waveReached: this.latestTelemetry.waveReached }
        : {}),
      ...(this.latestTelemetry?.livesRemaining !== undefined
        ? { livesRemaining: this.latestTelemetry.livesRemaining }
        : {}),
      ...(result ? { result } : {}),
      ...(detailOrError ? { detail: detailOrError } : {}),
    };
  }

  private isTdVersus(): boolean {
    return this.metadata.modOptions?.td_variant === 'versus' || this.latestTelemetry?.variant === 'versus';
  }

  private formatOutcomeSummary(
    outcome: MatchArchiveOutcome,
    durationSec: number,
  ): string {
    const campaign = campaignForMode(this.metadata.gameMode);
    if (campaign) {
      const index = campaign.missions.findIndex(id => id === this.metadata.modOptions?.[campaign.missionOption]);
      const mission = index < 0 ? campaign.title
        : `Mission ${index + 1} · ${campaign.missionTitles[index]}`;
      const label = outcome.result === 'victory' ? 'Victory'
        : outcome.result === 'defeat' ? 'Defeat' : outcome.result === 'draw' ? 'Draw' : 'Ended';
      return `${mission} · ${label} · ${formatMatchClock(durationSec)}`;
    }
    if (this.metadata.gameMode === 'rtd') {
      const versus = this.metadata.modOptions?.rtd_style === 'versus';
      const label = outcome.result === 'victory'
        ? versus && typeof outcome.winner === 'number' ? `Team ${outcome.winner + 1} wins` : 'Victory'
        : outcome.result === 'defeat' ? 'Defeat' : outcome.result === 'draw' ? 'Draw' : 'Ended';
      return `Reverse TD ${versus ? 'Versus' : 'Co-op'} · ${label} · ${formatMatchClock(durationSec)}`;
    }
    if (this.metadata.gameMode === 'armsrace') {
      const era = this.latestTelemetry?.armsRaceEra;
      const winners = outcome.winningAllyTeams;
      const result = winners?.length ? `Team ${winners.map(t => t + 1).join(', ')} wins`
        : outcome.result === 'draw' ? 'Draw' : 'Ended';
      return ['Arms Race', result, era && `Era ${era}`, formatMatchClock(durationSec)].filter(Boolean).join(' · ');
    }
    if (this.metadata.gameMode === 'glasswake') {
      const label = outcome.result === 'victory' ? 'Victory' :
        outcome.result === 'defeat' ? 'Defeat' : outcome.result === 'draw' ? 'Draw' : 'Ended';
      const total = this.metadata.modOptions?.gw_waves;
      const wave = outcome.waveReached === undefined ? '' : outcome.waveReached === 0
        ? ' · Preparation' : ` · Wave ${outcome.waveReached}${total ? '/' + total : ''}`;
      return `Glasswake · ${label}${wave}`;
    }
    if (this.metadata.gameMode === 'scav') {
      const label = outcome.result === 'victory' ? 'Victory'
        : outcome.result === 'defeat' ? 'Defeat'
        : outcome.result === 'draw' ? 'Draw' : 'Ended';
      const { strikes, supplies, repairs } = this.latestTelemetry?.extra ?? {};
      const details = [
        [asNonNegInt(strikes), 'strike'],
        [asNonNegInt(supplies), 'supply drop'],
        [asNonNegInt(repairs), 'repair'],
      ] as const;
      return ['Scavenger Siege', label, formatMatchClock(durationSec),
        ...details.flatMap(([count, name]) => count ? [`${count} ${name}${count === 1 ? '' : 's'}`] : []),
      ].join(' · ');
    }
    if (this.metadata.gameMode === 'td') {
      if (this.isTdVersus()) {
        const label = outcome.result === 'draw' ? 'Draw'
          : outcome.result === 'victory' && typeof outcome.winner === 'string'
            ? `${outcome.winner} wins` : 'Ended';
        return `TD Versus · ${label} · ${outcome.waveReached !== undefined
          ? `Wave ${outcome.waveReached}` : formatMatchClock(durationSec)}`;
      }
      const label =
        outcome.result === 'victory'
          ? 'Victory'
          : outcome.result === 'defeat'
            ? 'Defeat'
            : this.gameOver
              ? 'Completed'
              : 'Ended';
      if (outcome.waveReached !== undefined) {
        return `Wave ${outcome.waveReached} — ${label}`;
      }
      return `${label} (${formatMatchClock(durationSec)})`;
    }

    if (this.gameOver) {
      if (this.metadata.gameMode === 'siege' && (outcome.result === 'victory' || outcome.result === 'defeat')) {
        return `${outcome.result === 'victory' ? 'Victory' : 'Defeat'} (${formatMatchClock(durationSec)})`;
      }
      if (outcome.result === 'draw') {
        return `Draw (${formatMatchClock(durationSec)})`;
      }
      const winningTeams =
        outcome.winningAllyTeams && outcome.winningAllyTeams.length > 0
          ? outcome.winningAllyTeams
          : this.winningAllyTeams;
      if (winningTeams.length > 0) {
        return `Team ${winningTeams.map((t) => t + 1).join(', ')} Victory (${formatMatchClock(durationSec)})`;
      }
      if (typeof outcome.winner === 'number' && Number.isFinite(outcome.winner)) {
        return `Team ${outcome.winner + 1} Victory (${formatMatchClock(durationSec)})`;
      }
      if (typeof outcome.winner === 'string' && outcome.winner.trim().length > 0) {
        const trimmed = outcome.winner.trim();
        const label = trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
        return `${label} Victory (${formatMatchClock(durationSec)})`;
      }
      return `Match completed (${formatMatchClock(durationSec)})`;
    }

    return `Match ended (${formatMatchClock(durationSec)})`;
  }

  async flushPendingWrites(
    timeoutMs: number = FINALIZE_WRITES_TIMEOUT_MS,
  ): Promise<void> {
    if (this.inFlightWrites.size === 0) {
      return;
    }
    let timer: NodeJS.Timeout | null = null;
    await Promise.race([
      Promise.allSettled([...this.inFlightWrites]),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, timeoutMs);
      }),
    ]);
    if (timer) {
      clearTimeout(timer);
    }
  }

  private buildCompletedMatchSummary(
    startId: string,
    endMs: number,
    outcome: MatchArchiveOutcome,
    durationSec: number,
  ): LastCompletedMatchSummary {
    const endedAt = new Date(endMs).toISOString();
    const builtTowers = this.latestTelemetry?.towers
      ? Object.entries(this.latestTelemetry.towers)
          .filter(([, stats]) => (stats?.built ?? 0) > 0)
          .map(([towerId]) => towerId)
      : undefined;

    const reports: LastCompletedMatchReportRef[] = this.reports.map((r) => ({
      reportId: r.reportId,
      reportSeq: r.reportSeq,
      category: r.category,
      note: r.note,
      ...(r.postGameNote ? { postGameNote: r.postGameNote } : {}),
      playerName: r.playerName,
      ...(r.approxGameSec !== undefined ? { approxGameSec: r.approxGameSec } : {}),
      ...(r.gameFrame !== undefined ? { gameFrame: r.gameFrame } : {}),
    }));

    return {
      matchId: startId,
      roomId: this.metadata.roomId,
      gameMode: this.metadata.gameMode,
      mapName: this.metadata.mapName,
      durationSec,
      endedAt,
      interviewExpiresAt: new Date(endMs + INTERVIEW_WINDOW_MS).toISOString(),
      outcomeSummary: this.formatOutcomeSummary(outcome, durationSec),
      ...(this.latestTelemetry?.glasswake ? { glasswake: this.latestTelemetry.glasswake } : {}),
      ...(builtTowers && builtTowers.length > 0 ? { builtTowers } : {}),
      ...(this.latestTelemetry?.waveReached !== undefined
        ? { maxWave: this.latestTelemetry.waveReached }
        : {}),
      reports,
    };
  }

  /**
   * Publishes post-game archive metadata and lobby summary immediately when
   * GAME_OVER or terminal telemetry fires so players who return to the lobby
   * can submit feedback without waiting for AFK players to disconnect.
   */
  async publishGameOverSummary(): Promise<LastCompletedMatchSummary | null> {
    if (this.finalized || !this.gameOver) {
      return null;
    }

    const startId = this.startPromise
      ? await this.startPromise.catch(() => null)
      : this.matchId;

    await this.flushPendingWrites(FINALIZE_WRITES_TIMEOUT_MS);

    if (this.finalized) {
      return null;
    }

    const endMs = this.gameOverAtMs ?? this.nowMs();
    const endedAt = new Date(endMs).toISOString();
    const durationSec =
      this.liveStartedAtMs !== null
        ? Math.max(0, (endMs - this.liveStartedAtMs) / 1000)
        : (this.latestTelemetry?.durationSec ?? 0);
    const outcome = this.deriveOutcome('LIVE', 'Match ended cleanly');
    this.metrics?.finish(
      this.metricsId,
      endedAt,
      durationSec,
      outcome,
      this.latestTelemetry,
    );
    if (!startId) return null;

    try {
      await this.archiveService.finalizeMatch(startId, {
        keepRecording: true,
        serverDesync: this.serverDesync,
        endedAt,
        durationSec,
        outcome,
      });
    } catch (err) {
      console.warn(
        `[MatchArchive] Failed to publish early game-over metadata for ${startId}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
      return null;
    }

    if (this.finalized) {
      return null;
    }

    return this.buildCompletedMatchSummary(
      startId,
      endMs,
      outcome,
      durationSec,
    );
  }

  async finalize(params: {
    finalStatus: MatchStatus;
    detailOrError?: string;
    demoPath?: string | null;
    infologPath?: string | null;
  }): Promise<LastCompletedMatchSummary | null> {
    if (this.finalized) {
      return null;
    }
    this.finalized = true;

    const startId = this.startPromise
      ? await this.startPromise.catch(() => null)
      : this.matchId;

    await this.flushPendingWrites(FINALIZE_WRITES_TIMEOUT_MS);

    const now = this.nowMs();
    const endedAt = new Date(now).toISOString();
    const durationEndMs = this.gameOverAtMs ?? now;
    const durationSec =
      this.liveStartedAtMs !== null
        ? Math.max(0, (durationEndMs - this.liveStartedAtMs) / 1000)
        : (this.latestTelemetry?.durationSec ?? 0);

    const outcome = this.deriveOutcome(
      params.finalStatus,
      params.detailOrError,
    );
    this.metrics?.finish(
      this.metricsId,
      new Date(durationEndMs).toISOString(),
      durationSec,
      outcome,
      this.latestTelemetry,
    );

    if (startId) {
      try {
        await this.archiveService.finalizeMatch(startId, {
          endedAt,
          durationSec,
          outcome,
          demoPath: params.demoPath,
          infologPath: params.infologPath,
          serverDesync: this.serverDesync,
        });
      } catch (err) {
        console.warn(
          `[MatchArchive] Failed to finalize match ${startId}: ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
      }
    }

    if (!startId || (!this.gameOver && durationSec < 60)) {
      return null;
    }

    return this.buildCompletedMatchSummary(startId, now, outcome, durationSec);
  }
}
