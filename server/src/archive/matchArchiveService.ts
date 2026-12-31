import {
  ArchiveIndex, assertPathInside, compareTimestampAsc, sanitizeMatchId, statFileOrNull, writeFileAtomic,
} from './archiveIndex.js';
export { sanitizeMatchId } from './archiveIndex.js';
import { maskArchive } from './maskArchive.js';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createInterface } from 'node:readline';
import os from 'node:os';
import path from 'node:path';

import type {
  AdminAnalyticsSummary,
  AdminMatchDetailResponse,
  AdminMatchesListResponse,
  AdminMatchesQuery,
  CustomGameMode,
  MatchArchiveMeta,
  MatchArchiveOutcome,
  MatchArchivePlayer,
  MatchArchiveStorageStats,
  MatchBugReport,
  MatchInterviewDifficulty,
  MatchInterviewSubmission,
  MatchPatchRequest,
  MatchTelemetrySnapshot,
  RoomMode,
} from '@within-reason/shared';
import { parseServerDesync, redactEngineSecrets } from '../orchestrator/engineLog.js';
import { buildDeterministicZip, type ZipEntryInput } from '../mutators/zipBuilder.js';

export const DEFAULT_ARCHIVE_MAX_BYTES = 10 * 1024 * 1024 * 1024; // 10 GiB
export const DEFAULT_INFOLOG_MAX_BYTES = 2 * 1024 * 1024; // 2 MiB
const DIAGNOSTIC_FILES = new Set([
  'dedicated-infolog.txt', 'script-sanitized.txt', 'reports.jsonl', 'interviews.jsonl',
]);
const RETENTION_HYSTERESIS_RATIO = 0.95;
const PINNED_WARNING_RATIO = 0.8;
const TRUNCATION_NOTICE = Buffer.from(
  '[... truncated to last 2 MiB ...]\n',
  'utf8',
);

const SCRIPT_SECRET_LINE_RE =
  /([{\s;]|^)(Password|HostPassword|MyPasswd|Passwd|SpectatorPassword|Secret)(\s*=\s*)([^;\r\n}]*)/gi;

const MAX_ADMIN_NOTES_CHARS = 16_000;
const MAX_TAGS_COUNT = 32;
const MAX_TAG_LENGTH = 64;
const MAX_LIST_LIMIT = 200;
const DEFAULT_LIST_LIMIT = 50;
const DEFAULT_ANALYTICS_DAYS = 14;
const MAX_ANALYTICS_DAYS = 365;

const BUNDLE_FILENAMES = [
  'meta.json',
  'match.sdfz',
  'reports.jsonl',
  'telemetry.json',
  'interviews.jsonl',
  'dedicated-infolog.txt',
  'script-sanitized.txt',
] as const;

export interface MatchArchiveConfig {
  archiveDir: string;
  maxBytes: number;
}

export interface ResolveArchiveConfigOptions {
  dataDir?: string;
  archiveDir?: string;
  maxBytes?: number;
  env?: NodeJS.ProcessEnv;
}

export interface StartMatchSessionInput {
  matchId?: string;
  roomId: string;
  startedAt?: string;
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
  rawScript?: string;
}

export interface FinalizeMatchInput {
  /** The early game-over summary can arrive before the replay is closed. */
  keepRecording?: boolean;
  endedAt?: string;
  durationSec?: number;
  outcome: MatchArchiveOutcome;
  demoPath?: string | null;
  infologPath?: string | null;
  serverDesync?: MatchArchiveMeta['serverDesync'];
}

export type MatchArchiveFileKind = 'replay' | 'log' | 'script';

function parsePositiveNumber(raw: string | undefined): number | null {
  if (!raw || !raw.trim()) {
    return null;
  }
  const num = Number(raw.trim());
  if (!Number.isFinite(num) || num <= 0) {
    return null;
  }
  return num;
}

export function resolveArchiveConfig(
  options: ResolveArchiveConfigOptions = {},
): MatchArchiveConfig {
  const env = options.env ?? process.env;
  const fallbackDataDir =
    options.dataDir?.trim() ||
    env.WITHIN_REASON_CACHE_DIR?.trim() ||
    env.BAR_RESUME_CACHE_DIR?.trim() ||
    path.join(os.homedir(), '.within-reason', 'data');

  const archiveDir =
    options.archiveDir?.trim() ||
    env.WITHIN_REASON_ARCHIVE_DIR?.trim() ||
    path.join(fallbackDataDir, 'match-archive');

  let maxBytes = DEFAULT_ARCHIVE_MAX_BYTES;
  if (
    typeof options.maxBytes === 'number' &&
    Number.isFinite(options.maxBytes) &&
    options.maxBytes > 0
  ) {
    maxBytes = Math.floor(options.maxBytes);
  } else {
    const envBytes = parsePositiveNumber(env.WITHIN_REASON_ARCHIVE_MAX_BYTES);
    if (envBytes !== null) {
      maxBytes = Math.floor(envBytes);
    } else {
      const envGb = parsePositiveNumber(env.WITHIN_REASON_ARCHIVE_MAX_GB);
      if (envGb !== null) {
        maxBytes = Math.floor(envGb * 1024 * 1024 * 1024);
      }
    }
  }

  return { archiveDir: path.resolve(archiveDir), maxBytes };
}

export function sanitizeScriptText(rawScript: string): string {
  return rawScript.replace(
    SCRIPT_SECRET_LINE_RE,
    '$1$2$3[REDACTED]',
  );
}

// Scan before truncation. Only accept engine messages, never chat or player reports.
async function detectServerDesync(file: string): Promise<MatchArchiveMeta['serverDesync']> {
  const input = fs.createReadStream(file);
  const lines = createInterface({ input, crlfDelay: Infinity });
  let detected = false;
  try {
    for await (const line of lines) {
      const event = parseServerDesync(line);
      if (event?.firstFrame !== undefined) return event;
      if (event) detected = true;
    }
    return detected ? {} : undefined;
  } finally {
    input.destroy();
  }
}

function hasMatchErrors(meta: MatchArchiveMeta): boolean {
  return meta.clientErrorCount > 0 || !!meta.serverDesync;
}

export async function readTailCapped(
  filePath: string,
  maxBytes = DEFAULT_INFOLOG_MAX_BYTES,
): Promise<Buffer> {
  const cap = Math.max(1, Math.floor(maxBytes));
  const fh = await fs.promises.open(filePath, 'r');
  try {
    const stat = await fh.stat();
    if (stat.size <= cap) {
      const buf = Buffer.allocUnsafe(stat.size);
      let offset = 0;
      while (offset < stat.size) {
        const { bytesRead } = await fh.read(
          buf,
          offset,
          stat.size - offset,
          offset,
        );
        if (bytesRead === 0) break;
        offset += bytesRead;
      }
      return offset === buf.length ? buf : buf.subarray(0, offset);
    }

    if (cap <= TRUNCATION_NOTICE.length) {
      const buf = Buffer.allocUnsafe(cap);
      const { bytesRead } = await fh.read(buf, 0, cap, stat.size - cap);
      return buf.subarray(0, bytesRead);
    }

    const tailBudget = cap - TRUNCATION_NOTICE.length;
    const rawTail = Buffer.allocUnsafe(tailBudget);
    let offset = 0;
    const startPos = stat.size - tailBudget;
    while (offset < tailBudget) {
      const { bytesRead } = await fh.read(
        rawTail,
        offset,
        tailBudget - offset,
        startPos + offset,
      );
      if (bytesRead === 0) break;
      offset += bytesRead;
    }
    const readBuf = offset === rawTail.length ? rawTail : rawTail.subarray(0, offset);

    // Avoid starting mid-UTF-8 multibyte codepoint
    let utf8Start = 0;
    while (
      utf8Start < readBuf.length &&
      utf8Start < 3 &&
      (readBuf[utf8Start] & 0xc0) === 0x80
    ) {
      utf8Start++;
    }

    return Buffer.concat([TRUNCATION_NOTICE, readBuf.subarray(utf8Start)]);
  } finally {
    await fh.close();
  }
}

async function copyFileAtomic(srcPath: string, destPath: string): Promise<void> {
  const dir = path.dirname(destPath);
  await fs.promises.mkdir(dir, { recursive: true });
  const tmpPath = path.join(
    dir,
    `.${path.basename(destPath)}.tmp.${process.pid}.${crypto.randomBytes(6).toString('hex')}`,
  );
  try {
    await fs.promises.copyFile(srcPath, tmpPath);
    await fs.promises.chmod(tmpPath, 0o600);
    await fs.promises.rename(tmpPath, destPath);
  } catch (err) {
    await fs.promises.rm(tmpPath, { force: true }).catch(() => undefined);
    throw err;
  }
}

async function appendJsonlLine(
  filePath: string,
  record: unknown,
): Promise<void> {
  let prefix = '';
  try {
    const fh = await fs.promises.open(filePath, 'r');
    try {
      const stat = await fh.stat();
      if (stat.size > 0) {
        const lastByte = Buffer.allocUnsafe(1);
        const { bytesRead } = await fh.read(lastByte, 0, 1, stat.size - 1);
        if (bytesRead === 1 && lastByte[0] !== 0x0a) {
          prefix = '\n';
        }
      }
    } finally {
      await fh.close();
    }
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT') {
      throw err;
    }
  }
  await fs.promises.appendFile(
    filePath,
    prefix + JSON.stringify(record) + '\n',
    'utf8',
  );
}

async function readJsonl<T>(filePath: string): Promise<T[]> {
  let raw: string;
  try {
    raw = await fs.promises.readFile(filePath, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
      return [];
    }
    throw err;
  }
  const items: T[] = [];
  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) {
      continue;
    }
    try {
      const parsed = JSON.parse(trimmed) as T;
      if (parsed && typeof parsed === 'object') {
        items.push(parsed);
      }
    } catch {
      // Ignore truncated/corrupt trailing line from an abrupt process crash
    }
  }
  return items;
}

function collapseInterviews(
  records: MatchInterviewSubmission[],
): MatchInterviewSubmission[] {
  const byPlayer = new Map<string, MatchInterviewSubmission>();
  for (const rec of records) {
    if (!rec || typeof rec.playerName !== 'string') {
      continue;
    }
    const key = rec.playerName.trim().toLowerCase();
    if (!key) {
      continue;
    }
    const existing = byPlayer.get(key);
    if (!existing) {
      byPlayer.set(key, { ...rec });
    } else {
      byPlayer.set(key, {
        ...rec,
        submittedAt: existing.submittedAt || rec.submittedAt,
        updatedAt: rec.updatedAt || rec.submittedAt || new Date().toISOString(),
      });
    }
  }
  return Array.from(byPlayer.values());
}

function sanitizePlayers(players: MatchArchivePlayer[]): MatchArchivePlayer[] {
  return players.map((p) => {
    const safe: MatchArchivePlayer = {
      name: String(p.name ?? ''),
      isSpectator: Boolean(p.isSpectator),
    };
    if (typeof p.teamId === 'number' && Number.isFinite(p.teamId)) {
      safe.teamId = p.teamId;
    }
    if (typeof p.allyTeamId === 'number' && Number.isFinite(p.allyTeamId)) {
      safe.allyTeamId = p.allyTeamId;
    }
    if (typeof p.isAi === 'boolean') {
      safe.isAi = p.isAi;
    }
    if (typeof p.aiShortName === 'string' && p.aiShortName.trim()) {
      safe.aiShortName = p.aiShortName.trim();
    }
    if (typeof p.faction === 'string' && p.faction.trim()) {
      safe.faction = p.faction.trim();
    }
    return safe;
  });
}

function sanitizeModOptions(
  modOptions: Record<string, string> | undefined,
): Record<string, string> {
  if (!modOptions || typeof modOptions !== 'object') {
    return {};
  }
  const clean: Record<string, string> = {};
  for (const [k, v] of Object.entries(modOptions)) {
    if (typeof k === 'string' && v !== undefined && v !== null) {
      clean[k] = String(v);
    }
  }
  return clean;
}

function sanitizeTags(rawTags: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of rawTags) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim().slice(0, MAX_TAG_LENGTH);
    if (!trimmed) continue;
    const dedupKey = trimmed.toLowerCase();
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);
    result.push(trimmed);
    if (result.length >= MAX_TAGS_COUNT) break;
  }
  return result;
}

export class MatchArchiveService {
  readonly archiveDir: string;
  readonly maxBytes: number;
  private index: ArchiveIndex | null = null;
  private readonly recording = new Set<string>();
  private readonly pendingMasks = new Set<string>();
  private readonly failedMasks = new Set<string>();
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(config: { archiveDir: string; maxBytes?: number }) {
    this.archiveDir = path.resolve(config.archiveDir);
    this.maxBytes =
      typeof config.maxBytes === 'number' &&
      Number.isFinite(config.maxBytes) &&
      config.maxBytes > 0
        ? Math.floor(config.maxBytes)
        : DEFAULT_ARCHIVE_MAX_BYTES;
  }

  private runSerialized<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.writeQueue.then(fn, fn);
    this.writeQueue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  private getMatchDir(matchId: string): { safeId: string; dir: string } {
    const safeId = sanitizeMatchId(matchId);
    if (!safeId) {
      throw new Error(`Invalid matchId: ${JSON.stringify(matchId)}`);
    }
    const dir = assertPathInside(this.archiveDir, path.join(this.archiveDir, safeId));
    return { safeId, dir };
  }

  // Workers own private staging directories until the engine and archive writer
  // have both finished. Only the archive owner mutates the public index and runs eviction.
  publishWorkerArchive(attempt: string) {
    return this.runSerialized(async () => {
      if (!sanitizeMatchId(attempt)) throw new Error('Invalid worker attempt');
      const root = path.join(this.archiveDir, '.workers', attempt);
      if (!fs.existsSync(root)) return;
      const index = await this.ensureLoadedInternal();
      for (const entry of await fs.promises.readdir(root, { withFileTypes: true })) {
        if (!entry.isDirectory() || !sanitizeMatchId(entry.name)) continue;
        const id = entry.name;
        const source = path.join(root, id);
        const meta: MatchArchiveMeta = JSON.parse(await fs.promises.readFile(path.join(source, 'meta.json'), 'utf8'));
        if (meta.matchId !== id) throw new Error('Invalid staged recording');
        await fs.promises.rename(source, this.getMatchDir(id).dir);
        index.matches[id] = meta;
        if (this.pendingMasks.has(id)) await this.applyMask(id);
      }
      await index.checkpoint();
      await this.enforceRetentionBudgetInternal(index);
      await fs.promises.rm(root, { recursive: true, force: true });
    });
  }

  private async ensureLoadedInternal(): Promise<ArchiveIndex> {
    return this.index ??= await ArchiveIndex.load(this.archiveDir);
  }

  private async enforceRetentionBudgetInternal(index: ArchiveIndex): Promise<void> {
    let usedBytes = 0;
    for (const meta of Object.values(index.matches)) {
      usedBytes += meta.totalBytes;
    }
    if (usedBytes <= this.maxBytes) {
      return;
    }

    const targetBytes = Math.floor(this.maxBytes * RETENTION_HYSTERESIS_RATIO);
    let changed = false;
    for (const candidate of index.evictionCandidates(this.recording, this.pendingMasks)) {
      if (usedBytes <= targetBytes) {
        break;
      }
      const matchDir = assertPathInside(
        this.archiveDir,
        path.join(this.archiveDir, candidate.matchId),
      );
      if (this.pendingMasks.has(candidate.matchId)) continue;
      await fs.promises.rm(matchDir, { recursive: true, force: true });
      delete index.matches[candidate.matchId];
      usedBytes -= candidate.totalBytes;
      changed = true;
    }

    if (changed) await index.checkpoint();
    if (usedBytes > this.maxBytes) {
      console.warn('[Archive] Over budget. Remaining matches are pinned, recording or awaiting review.');
    }
  }

  generateMatchId(gameMode: CustomGameMode, now: Date = new Date()): string {
    const yyyy = String(now.getUTCFullYear()).padStart(4, '0');
    const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(now.getUTCDate()).padStart(2, '0');
    const hh = String(now.getUTCHours()).padStart(2, '0');
    const mi = String(now.getUTCMinutes()).padStart(2, '0');
    const ss = String(now.getUTCSeconds()).padStart(2, '0');
    const hex = crypto.randomBytes(3).toString('hex');
    return `${yyyy}${mm}${dd}-${hh}${mi}${ss}-${gameMode}-${hex}`;
  }

  // Pinning protects the recording from the size budget only. Age from match
  // start, so editing a survey or appending another report never renews the bundle.
  async expireDiagnostics(cutoff: number): Promise<void> {
    return this.runSerialized(async () => {
      if (!fs.existsSync(this.archiveDir)) return;
      const index = await this.ensureLoadedInternal();
      let changed = false;
      let failures = 0;
      for (const meta of Object.values(index.matches)) {
        const started = Date.parse(meta.startedAt);
        if (!Number.isFinite(started)) {
          failures++;
          continue;
        }
        if (started > cutoff) continue;
        const { dir } = this.getMatchDir(meta.matchId);
        try {
          // Never traverse a directory symlink, remove the entire match, or
          // touch unknown files such as replay review markers.
          if (!(await fs.promises.lstat(dir)).isDirectory()) {
            failures++;
            continue;
          }
          const files = await fs.promises.readdir(dir);
          let removed = false;
          const before = failures;
          for (const name of files) {
            const temp = /^\.(.+)\.tmp\.\d+\.[a-f0-9]{12}$/.exec(name);
            if (!DIAGNOSTIC_FILES.has(temp?.[1] ?? name) && temp?.[1] !== 'meta.json') continue;
            try {
              await fs.promises.unlink(path.join(dir, name));
              removed = true;
            } catch {
              failures++;
            }
          }
          if (before !== failures) continue;
          if (!removed && !meta.hasInfolog && !meta.hasScript && !meta.reportCount &&
              !meta.clientErrorCount && !meta.interviewCount && meta.avgFunRating == null &&
              !meta.serverDesync && meta.outcome.detail === undefined) continue;

          const updated: MatchArchiveMeta = {
            ...meta, hasInfolog: false, hasScript: false, reportCount: 0, clientErrorCount: 0,
            interviewCount: 0, avgFunRating: null, outcome: { ...meta.outcome },
          };
          delete updated.serverDesync;
          delete updated.outcome.detail;
          await index.saveMeta(dir, updated, false);
          changed = true;
        } catch {
          failures++;
        }
      }
      if (changed) {
        try {
          await index.checkpoint();
        } catch (error) {
          this.index = null; // Rebuild the snapshot on the next read.
          throw error;
        }
      }
      if (failures) throw new Error('Incomplete diagnostic expiry');
    });
  }

  async init(): Promise<void> {
    await this.runSerialized(async () => {
      await this.ensureLoadedInternal();
    });
  }

  async rebuildIndex(): Promise<void> {
    await this.runSerialized(async () => {
      this.index = await ArchiveIndex.load(this.archiveDir);
    });
  }

  async startMatchSession(
    input: StartMatchSessionInput,
  ): Promise<MatchArchiveMeta> {
    return this.runSerialized(async () => {
      const index = await this.ensureLoadedInternal();
      const startedAtDate = input.startedAt ? new Date(input.startedAt) : new Date();
      const startedAt = Number.isNaN(startedAtDate.getTime())
        ? new Date().toISOString()
        : startedAtDate.toISOString();

      const rawId =
        input.matchId !== undefined
          ? input.matchId
          : this.generateMatchId(input.gameMode, startedAtDate);
      const { safeId, dir: matchDir } = this.getMatchDir(rawId);

      if (index.matches[safeId]) {
        throw new Error(`Match archive already exists: ${safeId}`);
      }

      // A folder skipped during recovery may contain an incomplete recording.
      // Never adopt it as a new session, even if the requested ID is unique in memory.
      await fs.promises.mkdir(matchDir);

      const hasScript =
        typeof input.rawScript === 'string' && input.rawScript.length > 0;
      if (hasScript) {
        await writeFileAtomic(
          path.join(matchDir, 'script-sanitized.txt'),
          sanitizeScriptText(input.rawScript!),
        );
      }

      const meta: MatchArchiveMeta = {
        matchId: safeId,
        roomId: input.roomId,
        startedAt,
        durationSec: 0,
        roomMode: input.roomMode,
        gameMode: input.gameMode,
        mapName: input.mapName,
        engineVersion: input.engineVersion,
        gameType: input.gameType,
        ...(input.gitSha ? { gitSha: input.gitSha } : {}),
        ...(input.mutatorArchiveId
          ? { mutatorArchiveId: input.mutatorArchiveId }
          : {}),
        ...(input.mutatorSha256 ? { mutatorSha256: input.mutatorSha256 } : {}),
        players: sanitizePlayers(input.players),
        modOptions: sanitizeModOptions(input.modOptions),
        outcome: { status: 'in_progress' },
        pinned: false,
        reportCount: 0,
        clientErrorCount: 0,
        interviewCount: 0,
        avgFunRating: null,
        totalBytes: 0,
        hasReplay: false,
        hasInfolog: false,
        hasScript,
        hasTelemetry: false,
      };

      const saved = await index.saveMeta(matchDir, meta);
      this.recording.add(safeId);
      return saved;
    });
  }

  async appendReport(
    matchId: string,
    report: MatchBugReport,
  ): Promise<MatchBugReport> {
    return this.runSerialized(async () => {
      const index = await this.ensureLoadedInternal();
      const { safeId, dir: matchDir } = this.getMatchDir(matchId);
      const existing = index.matches[safeId];
      if (!existing || existing.identitiesMasked || this.failedMasks.has(safeId)) {
        throw new Error(`Match archive not found: ${safeId}`);
      }

      const reportsPath = path.join(matchDir, 'reports.jsonl');
      await appendJsonlLine(reportsPath, report);

      const errorLineCount = Array.isArray(report.context?.recentErrors)
        ? report.context.recentErrors.length
        : 0;

      const updated: MatchArchiveMeta = {
        ...existing,
        reportCount: existing.reportCount + 1,
        clientErrorCount: existing.clientErrorCount + errorLineCount,
      };

      await index.saveMeta(matchDir, updated);
      return structuredClone(report);
    });
  }

  async saveTelemetry(
    matchId: string,
    telemetry: MatchTelemetrySnapshot,
  ): Promise<void> {
    await this.runSerialized(async () => {
      const index = await this.ensureLoadedInternal();
      const { safeId, dir: matchDir } = this.getMatchDir(matchId);
      const existing = index.matches[safeId];
      if (!existing || existing.identitiesMasked || this.failedMasks.has(safeId)) {
        throw new Error(`Match archive not found: ${safeId}`);
      }

      await writeFileAtomic(
        path.join(matchDir, 'telemetry.json'),
        JSON.stringify(telemetry, null, 2),
      );

      const nextOutcome: MatchArchiveOutcome = { ...existing.outcome };
      if (
        typeof telemetry.waveReached === 'number' &&
        Number.isFinite(telemetry.waveReached)
      ) {
        nextOutcome.waveReached = telemetry.waveReached;
      }
      if (
        typeof telemetry.livesRemaining === 'number' &&
        Number.isFinite(telemetry.livesRemaining)
      ) {
        nextOutcome.livesRemaining = telemetry.livesRemaining;
      }

      const updated: MatchArchiveMeta = {
        ...existing,
        hasTelemetry: true,
        outcome: nextOutcome,
      };

      await index.saveMeta(matchDir, updated, false);
    });
  }

  async upsertInterview(
    matchId: string,
    submission: MatchInterviewSubmission,
  ): Promise<{
    submission: MatchInterviewSubmission;
    updatedReports: MatchBugReport[];
  }> {
    return this.runSerialized(async () => {
      const index = await this.ensureLoadedInternal();
      const { safeId, dir: matchDir } = this.getMatchDir(matchId);
      const existingMeta = index.matches[safeId];
      if (!existingMeta || existingMeta.identitiesMasked || this.failedMasks.has(safeId)) {
        throw new Error(`Match archive not found: ${safeId}`);
      }

      const playerKey = submission.playerName.trim().toLowerCase();
      if (!playerKey) {
        throw new Error('Interview submission requires a non-empty playerName');
      }

      const interviewsPath = path.join(matchDir, 'interviews.jsonl');
      const priorRecords = await readJsonl<MatchInterviewSubmission>(interviewsPath);
      const priorForPlayer = collapseInterviews(priorRecords).find(
        (r) => r.playerName.trim().toLowerCase() === playerKey,
      );

      const nowIso = new Date().toISOString();
      const recordToAppend: MatchInterviewSubmission = {
        ...submission,
        matchId: safeId,
        playerName: submission.playerName.trim(),
        submittedAt: priorForPlayer
          ? priorForPlayer.submittedAt
          : submission.submittedAt || nowIso,
        ...(priorForPlayer
          ? { updatedAt: submission.updatedAt || nowIso }
          : submission.updatedAt
            ? { updatedAt: submission.updatedAt }
            : {}),
      };

      await appendJsonlLine(interviewsPath, recordToAppend);

      const updatedReports: MatchBugReport[] = [];
      if (
        submission.reportAnnotations &&
        typeof submission.reportAnnotations === 'object' &&
        !Array.isArray(submission.reportAnnotations)
      ) {
        const reportsPath = path.join(matchDir, 'reports.jsonl');
        const reports = await readJsonl<MatchBugReport>(reportsPath);
        let reportsModified = false;

        for (const report of reports) {
          if (
            Object.prototype.hasOwnProperty.call(
              submission.reportAnnotations,
              report.reportId,
            ) &&
            report.playerName.trim().toLowerCase() === playerKey
          ) {
            const rawNote = submission.reportAnnotations[report.reportId];
            if (typeof rawNote === 'string') {
              const trimmedNote = rawNote.trim();
              if (trimmedNote) {
                report.postGameNote = trimmedNote;
              } else {
                delete report.postGameNote;
              }
              reportsModified = true;
              updatedReports.push(structuredClone(report));
            }
          }
        }

        if (reportsModified) {
          const serialized =
            reports.map((r) => JSON.stringify(r)).join('\n') +
            (reports.length > 0 ? '\n' : '');
          await writeFileAtomic(reportsPath, serialized);
        }
      }

      const collapsed = collapseInterviews([...priorRecords, recordToAppend]);
      const ratings = collapsed
        .map((r) => r.funRating)
        .filter((r): r is number => typeof r === 'number' && Number.isFinite(r));
      const avgFunRating =
        ratings.length > 0
          ? ratings.reduce((acc, n) => acc + n, 0) / ratings.length
          : null;

      const updatedMeta: MatchArchiveMeta = {
        ...existingMeta,
        interviewCount: collapsed.length,
        avgFunRating,
      };

      await index.saveMeta(matchDir, updatedMeta);

      const finalSubmission =
        collapsed.find((r) => r.playerName.trim().toLowerCase() === playerKey) ??
        recordToAppend;

      return {
        submission: structuredClone(finalSubmission),
        updatedReports,
      };
    });
  }

  async getPlayerInterview(
    matchId: string,
    playerName: string,
  ): Promise<MatchInterviewSubmission | null> {
    return this.runSerialized(async () => {
      const safeId = sanitizeMatchId(matchId);
      if (!safeId || this.pendingMasks.has(safeId)) {
        return null;
      }
      const key = playerName.trim().toLowerCase();
      if (!key) {
        return null;
      }
      const index = await this.ensureLoadedInternal();
      if (!index.matches[safeId]) {
        return null;
      }
      const { dir: matchDir } = this.getMatchDir(safeId);
      const records = await readJsonl<MatchInterviewSubmission>(
        path.join(matchDir, 'interviews.jsonl'),
      );
      const collapsed = collapseInterviews(records);
      const found = collapsed.find(
        (r) => r.playerName.trim().toLowerCase() === key,
      );
      return found ? structuredClone(found) : null;
    });
  }

  async finalizeMatch(
    matchId: string,
    input: FinalizeMatchInput,
  ): Promise<MatchArchiveMeta> {
    return this.runSerialized(async () => {
      const index = await this.ensureLoadedInternal();
      const { safeId, dir: matchDir } = this.getMatchDir(matchId);
      const existing = index.matches[safeId];
      if (!existing || existing.identitiesMasked || this.failedMasks.has(safeId)) {
        throw new Error(`Match archive not found: ${safeId}`);
      }

      // Serialisation protects the copy below. Release the session on teardown
      // even if an I/O error interrupts the final write.
      if (!input.keepRecording) this.recording.delete(safeId);
      let hasReplay = existing.hasReplay;
      if (input.demoPath) {
        const st = await statFileOrNull(input.demoPath);
        if (st) {
          await copyFileAtomic(
            input.demoPath,
            path.join(matchDir, 'match.sdfz'),
          );
          hasReplay = true;
        }
      }

      let hasInfolog = existing.hasInfolog;
      let serverDesync = input.serverDesync ?? existing.serverDesync;
      if (input.infologPath) {
        const st = await statFileOrNull(input.infologPath);
        if (st) {
          if (serverDesync?.firstFrame === undefined) {
            serverDesync = (await detectServerDesync(input.infologPath)) ?? serverDesync;
          }
          const tailBuf = await readTailCapped(
            input.infologPath,
            DEFAULT_INFOLOG_MAX_BYTES,
          );
          // A truncated first line can start inside a password or encoded setup.
          const truncated = st.size > DEFAULT_INFOLOG_MAX_BYTES;
          const start = truncated ? tailBuf.indexOf(10, TRUNCATION_NOTICE.length) : -1;
          const log = truncated
            ? TRUNCATION_NOTICE.toString() + (start < 0 ? '' : tailBuf.toString('utf8', start + 1))
            : tailBuf.toString('utf8');
          await writeFileAtomic(
            path.join(matchDir, 'dedicated-infolog.txt'),
            Buffer.from(redactEngineSecrets(log)).subarray(0, DEFAULT_INFOLOG_MAX_BYTES),
          );
          hasInfolog = true;
        }
      }

      const endedAtDate = input.endedAt ? new Date(input.endedAt) : new Date();
      const endedAt = Number.isNaN(endedAtDate.getTime())
        ? new Date().toISOString()
        : endedAtDate.toISOString();

      let durationSec = existing.durationSec;
      if (
        typeof input.durationSec === 'number' &&
        Number.isFinite(input.durationSec) &&
        input.durationSec >= 0
      ) {
        durationSec = input.durationSec;
      } else {
        const startMs = Date.parse(existing.startedAt);
        const endMs = Date.parse(endedAt);
        if (Number.isFinite(startMs) && Number.isFinite(endMs)) {
          durationSec = Math.max(0, (endMs - startMs) / 1000);
        }
      }

      const mergedOutcome: MatchArchiveOutcome = {
        ...existing.outcome,
        ...input.outcome,
        waveReached:
          input.outcome.waveReached ?? existing.outcome.waveReached,
        livesRemaining:
          input.outcome.livesRemaining ?? existing.outcome.livesRemaining,
      };

      const updated: MatchArchiveMeta = {
        ...existing,
        endedAt,
        durationSec,
        outcome: mergedOutcome,
        hasReplay,
        hasInfolog,
        serverDesync,
      };

      const saved = await index.saveMeta(matchDir, updated);
      if (this.pendingMasks.has(safeId)) await this.applyMask(safeId);
      await this.enforceRetentionBudgetInternal(index);
      return saved;
    });
  }

  async getStorageStats(): Promise<MatchArchiveStorageStats> {
    return this.runSerialized(async () => {
      const index = await this.ensureLoadedInternal();
      const all = Object.values(index.matches);
      let usedBytes = 0;
      let pinnedCount = 0;
      let pinnedBytes = 0;
      for (const meta of all) {
        usedBytes += meta.totalBytes;
        if (meta.pinned) {
          pinnedCount += 1;
          pinnedBytes += meta.totalBytes;
        }
      }
      return {
        archiveDir: this.archiveDir,
        usedBytes,
        maxBytes: this.maxBytes,
        usageRatio: this.maxBytes > 0 ? usedBytes / this.maxBytes : 0,
        matchCount: all.length,
        pinnedCount,
        pinnedBytes,
        pinnedWarning: pinnedBytes > this.maxBytes * PINNED_WARNING_RATIO,
      };
    });
  }

  async listMatches(
    query: AdminMatchesQuery = {},
  ): Promise<AdminMatchesListResponse> {
    return this.runSerialized(async () => {
      const index = await this.ensureLoadedInternal();
      let items = Object.values(index.matches).filter(m => !this.pendingMasks.has(m.matchId));

      if (query.mode) {
        items = items.filter((m) => m.gameMode === query.mode);
      }
      if (query.hasReports !== undefined) {
        items = items.filter((m) =>
          query.hasReports ? m.reportCount > 0 : m.reportCount === 0,
        );
      }
      if (query.hasErrors !== undefined) {
        items = items.filter((m) =>
          hasMatchErrors(m) === query.hasErrors,
        );
      }
      if (query.pinned !== undefined) {
        items = items.filter((m) => m.pinned === query.pinned);
      }
      if (query.map && query.map.trim()) {
        const needle = query.map.trim().toLowerCase();
        items = items.filter((m) => m.mapName.toLowerCase().includes(needle));
      }
      if (query.since && query.since.trim()) {
        const sinceMs = Date.parse(query.since.trim());
        if (Number.isNaN(sinceMs)) {
          items = [];
        } else {
          items = items.filter((m) => Date.parse(m.startedAt) >= sinceMs);
        }
      }

      items.sort((a, b) => {
        const cmp = compareTimestampAsc(b.startedAt, a.startedAt);
        if (cmp !== 0) return cmp;
        return b.matchId < a.matchId ? -1 : b.matchId > a.matchId ? 1 : 0;
      });

      const total = items.length;
      const offset =
        typeof query.offset === 'number' && Number.isFinite(query.offset)
          ? Math.max(0, Math.trunc(query.offset))
          : 0;
      const limit =
        typeof query.limit === 'number' && Number.isFinite(query.limit)
          ? Math.min(MAX_LIST_LIMIT, Math.max(1, Math.trunc(query.limit)))
          : DEFAULT_LIST_LIMIT;

      const page = items
        .slice(offset, offset + limit)
        .map((m) => structuredClone(m));

      return {
        matches: page,
        total,
        limit,
        offset,
      };
    });
  }

  async historyTelemetry(id: string): Promise<MatchTelemetrySnapshot | null> {
    await this.writeQueue;
    if (!id || sanitizeMatchId(id) !== id || this.pendingMasks.has(id)) return null;
    try {
      const raw = await fs.promises.readFile(path.join(this.getMatchDir(id).dir, 'telemetry.json'), 'utf8');
      return this.pendingMasks.has(id) ? null : JSON.parse(raw);
    } catch {
      return null; // Metrics outlive the rolling archive.
    }
  }

  async getMatchDetail(
    matchId: string,
  ): Promise<AdminMatchDetailResponse | null> {
    return this.runSerialized(async () => {
      const safeId = sanitizeMatchId(matchId);
      if (!safeId || this.pendingMasks.has(safeId)) {
        return null;
      }
      const index = await this.ensureLoadedInternal();
      const meta = index.matches[safeId];
      if (!meta) {
        return null;
      }
      const { dir: matchDir } = this.getMatchDir(safeId);

      const reports = await readJsonl<MatchBugReport>(
        path.join(matchDir, 'reports.jsonl'),
      );
      const rawInterviews = await readJsonl<MatchInterviewSubmission>(
        path.join(matchDir, 'interviews.jsonl'),
      );
      const interviews = collapseInterviews(rawInterviews);

      let telemetry: MatchTelemetrySnapshot | null = null;
      try {
        const rawTel = await fs.promises.readFile(
          path.join(matchDir, 'telemetry.json'),
          'utf8',
        );
        telemetry = JSON.parse(rawTel) as MatchTelemetrySnapshot;
      } catch {
        telemetry = null;
      }

      const [
        replaySt,
        infologSt,
        scriptSt,
        telemetrySt,
        reportsSt,
        interviewsSt,
      ] = await Promise.all([
        statFileOrNull(path.join(matchDir, 'match.sdfz')),
        statFileOrNull(path.join(matchDir, 'dedicated-infolog.txt')),
        statFileOrNull(path.join(matchDir, 'script-sanitized.txt')),
        statFileOrNull(path.join(matchDir, 'telemetry.json')),
        statFileOrNull(path.join(matchDir, 'reports.jsonl')),
        statFileOrNull(path.join(matchDir, 'interviews.jsonl')),
      ]);

      if (this.pendingMasks.has(safeId)) return null;
      return {
        meta: structuredClone(meta),
        reports,
        telemetry,
        interviews,
        files: {
          replayBytes: replaySt ? replaySt.size : null,
          infologBytes: infologSt ? infologSt.size : null,
          scriptBytes: scriptSt ? scriptSt.size : null,
          telemetryBytes: telemetrySt ? telemetrySt.size : null,
          reportsBytes: reportsSt ? reportsSt.size : null,
          interviewsBytes: interviewsSt ? interviewsSt.size : null,
        },
      };
    });
  }

  async getMatchFilePath(
    matchId: string,
    kind: MatchArchiveFileKind,
  ): Promise<string | null> {
    await this.writeQueue;
    const safeId = sanitizeMatchId(matchId);
    if (!safeId || this.pendingMasks.has(safeId)) {
      return null;
    }
    const filename =
      kind === 'replay'
        ? 'match.sdfz'
        : kind === 'log'
          ? 'dedicated-infolog.txt'
          : 'script-sanitized.txt';
    const matchDir = assertPathInside(
      this.archiveDir,
      path.join(this.archiveDir, safeId),
    );
    const targetPath = assertPathInside(matchDir, path.join(matchDir, filename));
    const st = await statFileOrNull(targetPath);
    return st && !this.pendingMasks.has(safeId) ? targetPath : null;
  }

  async buildMatchBundleZip(matchId: string): Promise<Buffer | null> {
    const safeId = sanitizeMatchId(matchId);
    if (!safeId || this.pendingMasks.has(safeId)) {
      return null;
    }

    const matchDir = await this.runSerialized(async () => {
      const index = await this.ensureLoadedInternal();
      if (!index.matches[safeId]) {
        return null;
      }
      return this.getMatchDir(safeId).dir;
    });

    if (!matchDir) {
      return null;
    }

    const entries: ZipEntryInput[] = [];
    for (const filename of BUNDLE_FILENAMES) {
      const filePath = assertPathInside(
        matchDir,
        path.join(matchDir, filename),
      );
      try {
        const data = await fs.promises.readFile(filePath);
        entries.push({
          path: filename,
          data,
          compress: filename !== 'match.sdfz',
        });
      } catch (err) {
        const code = (err as NodeJS.ErrnoException)?.code;
        if (code === 'ENOENT' || code === 'ENOTDIR' || code === 'EISDIR') {
          continue;
        }
        throw err;
      }
    }

    if (this.pendingMasks.has(safeId) || entries.length === 0) {
      return null;
    }
    return buildDeterministicZip(entries);
  }

  async patchMatch(
    matchId: string,
    patch: MatchPatchRequest,
  ): Promise<MatchArchiveMeta | null> {
    return this.runSerialized(async () => {
      const safeId = sanitizeMatchId(matchId);
      if (!safeId || this.pendingMasks.has(safeId)) {
        return null;
      }
      const index = await this.ensureLoadedInternal();
      const existing = index.matches[safeId];
      if (!existing) {
        return null;
      }
      const { dir: matchDir } = this.getMatchDir(safeId);
      const wasPinned = existing.pinned;
      const updated: MatchArchiveMeta = { ...existing };

      if (typeof patch.pinned === 'boolean') {
        updated.pinned = patch.pinned;
      }
      if (typeof patch.adminNotes === 'string') {
        const trimmed = patch.adminNotes.trim().slice(0, MAX_ADMIN_NOTES_CHARS);
        if (trimmed) {
          updated.adminNotes = trimmed;
        } else {
          delete updated.adminNotes;
        }
      }
      if (Array.isArray(patch.tags)) {
        updated.tags = sanitizeTags(patch.tags);
      }

      const saved = await index.saveMeta(matchDir, updated);
      if (wasPinned && !updated.pinned) {
        await this.enforceRetentionBudgetInternal(index);
      }
      return saved;
    });
  }

  async deleteMatch(matchId: string): Promise<boolean> {
    return this.runSerialized(async () => {
      const safeId = sanitizeMatchId(matchId);
      if (!safeId || this.pendingMasks.has(safeId)) {
        return false;
      }
      const index = await this.ensureLoadedInternal();
      const { dir: matchDir } = this.getMatchDir(safeId);
      const existsInIndex = Boolean(index.matches[safeId]);
      let existsOnDisk = false;
      try {
        await fs.promises.stat(matchDir);
        existsOnDisk = true;
      } catch {
        existsOnDisk = false;
      }

      if (!existsInIndex && !existsOnDisk) {
        return false;
      }

      if (existsOnDisk) {
        await fs.promises.rm(matchDir, { recursive: true, force: true });
      }
      this.recording.delete(safeId);
      if (existsInIndex) {
        delete index.matches[safeId];
        await index.checkpoint();
      }
      return true;
    });
  }

  // A second marker outside the archive payload protects blocked files if
  // the accounts DB is disabled or restored from an earlier backup.
  recoverAccountMasks(queued: string[]) {
    const ids = new Set(queued);
    if (fs.existsSync(this.archiveDir)) {
      for (const file of fs.readdirSync(this.archiveDir)) {
        if (!file.startsWith('.mask-pending-')) continue;
        const id = sanitizeMatchId(file.slice('.mask-pending-'.length));
        if (id) ids.add(id);
      }
    }
    if (ids.size) void this.queueAccountMasks([...ids]);
    return ids;
  }

  // The accounts database is the durable queue. Reserve every match before
  // yielding so reads and eviction cannot race a pending deletion.
  queueAccountMasks(ids: string[]) {
    const fresh = [...new Set(ids)].filter(id => !this.pendingMasks.has(id));
    for (const id of fresh) this.pendingMasks.add(id);
    return this.runSerialized(async () => {
      for (const id of fresh) await this.applyMask(id);
    });
  }

  waitForArchiveWrites() {
    return this.writeQueue;
  }

  maskSnapshot(): [string, 'pending' | 'blocked'][] {
    return Array.from(this.pendingMasks, id => [id, this.maskStatus(id)!]);
  }

  maskStatus(matchId: string) {
    if (!this.pendingMasks.has(matchId)) return undefined;
    return this.failedMasks.has(matchId) ? 'blocked' : 'pending';
  }

  private async applyMask(id: string) {
    try {
      const index = await this.ensureLoadedInternal();
      const { dir } = this.getMatchDir(id);
      const marker = path.join(this.archiveDir, '.mask-pending-' + id);
      await writeFileAtomic(marker, '');
      const meta = index.matches[id];
      if (!meta) {
        const workers = path.join(this.archiveDir, '.workers');
        if (fs.existsSync(workers) && fs.readdirSync(workers).some(attempt =>
          fs.existsSync(path.join(workers, attempt, id)))) return;
        // Already evicted archives need no rewriting. An unindexed directory
        // can still contain private files and must be reviewed instead.
        const stat = await fs.promises.lstat(dir).catch(error => {
          if (error.code !== 'ENOENT') throw error;
          return null;
        });
        if (stat) throw new Error('Archive missing from index');
      } else {
        // A previous process can leave in_progress metadata behind forever.
        // Only a live writer can finish later. maskArchive blocks partial copies.
        if (this.recording.has(id)) return;
        const masked = await maskArchive(dir, meta, writeFileAtomic);
        await index.saveMeta(dir, masked);
      }
      await fs.promises.rm(marker, { force: true });
      this.pendingMasks.delete(id);
      this.failedMasks.delete(id);
    } catch {
      this.failedMasks.add(id);
      console.warn('[Archive] An account deletion needs manual replay review.');
    }
  }

  async getAnalyticsSummary(
    options: { mode?: CustomGameMode | 'all'; days?: number } = {},
  ): Promise<AdminAnalyticsSummary> {
    const mode: CustomGameMode | 'all' = options.mode ?? 'all';
    const days =
      typeof options.days === 'number' && Number.isFinite(options.days)
        ? Math.min(MAX_ANALYTICS_DAYS, Math.max(1, Math.trunc(options.days)))
        : DEFAULT_ANALYTICS_DAYS;

    const cutoffMs = Date.now() - days * 24 * 60 * 60 * 1000;
    const matches = await this.runSerialized(async () => {
      const index = await this.ensureLoadedInternal();
      return Object.values(index.matches)
        .filter((m) => {
          if (this.pendingMasks.has(m.matchId)) return false;
          if (mode !== 'all' && m.gameMode !== mode) {
            return false;
          }
          const startedMs = Date.parse(m.startedAt);
          return Number.isFinite(startedMs) && startedMs >= cutoffMs;
        })
        .map((m) => structuredClone(m));
    });

    const matchCount = matches.length;
    let completedCount = 0;
    let durationSum = 0;
    let matchesWithErrors = 0;
    const reportCategoryCounts: Record<string, number> = {};
    let interviewCount = 0;
    let funRatingSum = 0;
    let funRatingCount = 0;
    const difficultyCounts: Record<MatchInterviewDifficulty, number> = {
      too_easy: 0,
      just_right: 0,
      too_hard: 0,
    };

    const tdMatches: MatchArchiveMeta[] = [];
    let decided = 0, won = 0, wavesRecorded = 0, waveTotal = 0;

    for (const m of matches) {
      if (m.outcome.status === 'completed') {
        completedCount += 1;
      }
      durationSum += m.durationSec;
      if (hasMatchErrors(m)) {
        matchesWithErrors += 1;
      }
      if (m.gameMode === 'td') {
        tdMatches.push(m);
      } else if (m.gameMode === 'glasswake' && m.outcome.status === 'completed') {
        const { result, waveReached } = m.outcome;
        if (result === 'victory' || result === 'defeat') {
          decided++;
          if (result === 'victory') won++;
          if (waveReached != null && Number.isSafeInteger(waveReached) && waveReached >= 0) {
            wavesRecorded++;
            waveTotal += waveReached;
          }
        }
      }

      const { dir: matchDir } = this.getMatchDir(m.matchId);
      const reports = await readJsonl<MatchBugReport>(
        path.join(matchDir, 'reports.jsonl'),
      );
      for (const r of reports) {
        if (r.category) {
          reportCategoryCounts[r.category] =
            (reportCategoryCounts[r.category] ?? 0) + 1;
        }
      }

      const interviews = collapseInterviews(
        await readJsonl<MatchInterviewSubmission>(
          path.join(matchDir, 'interviews.jsonl'),
        ),
      );
      interviewCount += interviews.length;
      for (const iv of interviews) {
        if (
          typeof iv.funRating === 'number' &&
          Number.isFinite(iv.funRating)
        ) {
          funRatingSum += iv.funRating;
          funRatingCount += 1;
        }
        if (
          iv.difficulty === 'too_easy' ||
          iv.difficulty === 'just_right' ||
          iv.difficulty === 'too_hard'
        ) {
          difficultyCounts[iv.difficulty] += 1;
        }
      }
    }

    const summary: AdminAnalyticsSummary = {
      mode,
      days,
      matchCount,
      completedCount,
      avgDurationSec: matchCount > 0 ? durationSum / matchCount : 0,
      reportCategoryCounts,
      matchesWithErrors,
      interviewCount,
      avgFunRating: funRatingCount > 0 ? funRatingSum / funRatingCount : null,
      difficultyCounts,
    };

    if (decided) {
      summary.glasswake = {
        decidedMatches: decided,
        matchesWithWave: wavesRecorded,
        avgWaveReached: wavesRecorded ? waveTotal / wavesRecorded : null,
        victoryRate: won / decided,
      };
    }

    if (mode === 'td' || (mode === 'all' && tdMatches.length > 0)) {
      let waveSum = 0;
      let waveCount = 0;
      let completedTdCount = 0;
      let victoryTdCount = 0;
      const leakedCounts = new Map<string, number>();
      const towerAgg = new Map<
        string,
        {
          matchesBuilt: number;
          totalBuilt: number;
          totalKills: number;
          totalDamage: number;
          totalMetalInvested: number;
          measuredDamage: number;
          towerWaves: number;
          metalWaves: number;
        }
      >();

      for (const tm of tdMatches) {
        const { dir: matchDir } = this.getMatchDir(tm.matchId);
        let telemetry: MatchTelemetrySnapshot | null = null;
        try {
          const raw = await fs.promises.readFile(
            path.join(matchDir, 'telemetry.json'),
            'utf8',
          );
          telemetry = JSON.parse(raw) as MatchTelemetrySnapshot;
        } catch {
          telemetry = null;
        }

        // Competitive matches always produce a winner or tie, and duplicate
        // each wave per defender. Exclude them from co-op balance metrics.
        if (tm.modOptions?.td_variant === 'versus' || telemetry?.variant === 'versus') continue;

        const waveReached =
          typeof telemetry?.waveReached === 'number' &&
          Number.isFinite(telemetry.waveReached)
            ? telemetry.waveReached
            : typeof tm.outcome.waveReached === 'number' &&
                Number.isFinite(tm.outcome.waveReached)
              ? tm.outcome.waveReached
              : null;
        if (waveReached !== null) {
          waveSum += waveReached;
          waveCount += 1;
        }

        if (tm.outcome.status === 'completed') {
          completedTdCount += 1;
          if (
            tm.outcome.result === 'victory' ||
            telemetry?.outcome === 'victory'
          ) {
            victoryTdCount += 1;
          }
        }

        if (Array.isArray(telemetry?.waves)) {
          for (const w of telemetry.waves) {
            if (!w.leakedByDef || typeof w.leakedByDef !== 'object') {
              continue;
            }
            for (const [defName, count] of Object.entries(w.leakedByDef)) {
              if (typeof count === 'number' && Number.isFinite(count) && count > 0) {
                leakedCounts.set(
                  defName,
                  (leakedCounts.get(defName) ?? 0) + count,
                );
              }
            }
          }
        }

        if (telemetry?.towers && typeof telemetry.towers === 'object') {
          for (const [towerId, stats] of Object.entries(telemetry.towers)) {
            if (!stats || typeof stats !== 'object') continue;
            const entry = towerAgg.get(towerId) ?? {
              matchesBuilt: 0,
              totalBuilt: 0,
              totalKills: 0,
              totalDamage: 0,
              totalMetalInvested: 0,
              measuredDamage: 0,
              towerWaves: 0,
              metalWaves: 0,
            };
            const built = Number.isFinite(stats.built) ? stats.built : 0;
            if (built > 0) {
              entry.matchesBuilt += 1;
            }
            entry.totalBuilt += built;
            entry.totalKills += Number.isFinite(stats.totalKills)
              ? stats.totalKills
              : 0;
            entry.totalDamage += Number.isFinite(stats.totalDamage)
              ? stats.totalDamage
              : 0;
            entry.totalMetalInvested += Number.isFinite(stats.totalMetalInvested)
              ? stats.totalMetalInvested
              : 0;
            // Older archives have no timing. Exclude their damage from both rates.
            if (stats.towerWaves && stats.towerWaves > 0 && stats.metalWaves && stats.metalWaves > 0) {
              entry.measuredDamage += stats.totalDamage;
              entry.towerWaves += stats.towerWaves;
              entry.metalWaves += stats.metalWaves;
            }
            towerAgg.set(towerId, entry);
          }
        }
      }

      const topLeakedCreeps = Array.from(leakedCounts.entries())
        .map(([defName, count]) => ({ defName, count }))
        .sort((a, b) =>
          b.count !== a.count
            ? b.count - a.count
            : a.defName.localeCompare(b.defName),
        );

      const towerStats = Array.from(towerAgg.entries())
        .map(([towerId, agg]) => ({
          towerId,
          matchesBuilt: agg.matchesBuilt,
          totalBuilt: agg.totalBuilt,
          totalKills: agg.totalKills,
          totalDamage: agg.totalDamage,
          totalMetalInvested: agg.totalMetalInvested,
          ...(agg.towerWaves > 0 && agg.metalWaves > 0 ? {
            damagePerTowerWave: agg.measuredDamage / agg.towerWaves,
            damagePerMetalWave: agg.measuredDamage / agg.metalWaves,
          } : {}),
          damagePerMetal:
            agg.totalMetalInvested > 0
              ? agg.totalDamage / agg.totalMetalInvested
              : 0,
        }))
        .sort((a, b) =>
          b.totalDamage !== a.totalDamage
            ? b.totalDamage - a.totalDamage
            : b.totalBuilt !== a.totalBuilt
              ? b.totalBuilt - a.totalBuilt
              : a.towerId.localeCompare(b.towerId),
        );

      summary.td = {
        avgWaveReached: waveCount > 0 ? waveSum / waveCount : null,
        victoryRate:
          completedTdCount > 0 ? victoryTdCount / completedTdCount : null,
        topLeakedCreeps,
        towerStats,
      };
    }

    return summary;
  }
}
