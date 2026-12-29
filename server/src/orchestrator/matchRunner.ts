import { type ChildProcess, spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

import {
  PIER_MAP,
  campaignForMode,
  type CustomGameMode,
  type LastCompletedMatchSummary,
  type MatchArchivePlayer,
  type MatchStatus,
  type MatchSyncProgress,
  type MatchTelemetry,
  type PlayerLoadState,
  type ResumeConfigJson,
  type RoomMode,
  type StartPosType,
} from '@within-reason/shared';

import { parseServerDesync, redactEngineSecrets } from './engineLog.js';
import type { MatchArchiveService } from '../archive/matchArchiveService.js';
import type { MatchController, MatchControllerContext } from '../index.js';
import {
  type AIWorkerTeamAssignment,
  DEFAULT_HOST_PORT,
  lastTollMap,
} from '../rooms/roomManager.js';
import { type AutohostEvent, AutohostUdpServer } from './autohostUdp.js';
import {
  type MatchArchiveStartMetadata,
  MatchReportingSession,
  resolveMatchDemoPath,
} from './matchReportingSession.js';
import {
  type GenerateCustomScriptInput,
  generateCustomStartScript,
  sanitizeScriptPlayerName,
} from './scriptGenerator.js';

export class MatchCancelledError extends Error {
  constructor(message = 'Match stopped during startup') {
    super(message);
    this.name = 'MatchCancelledError';
  }
}

export interface MatchStateEvent {
  status: MatchStatus;
  detail?: string;
  currentFrame?: number;
  targetFrame?: number;
  matchError?: string;
  telemetry?: MatchTelemetry;
}

export interface MatchRunnerOptions {
  metrics?: import('../metrics/userMetricsService.js').UserMetricsService;
  /** Directory containing BAR read-only assets (maps, packages, pool, rapid) and engine/recoil_<version>/ */
  barDataDir?: string;
  /** Persistent writable cache for auto-downloaded maps/games (defaults to WITHIN_REASON_CACHE_DIR, BAR_RESUME_CACHE_DIR, or ~/.within-reason/data) */
  assetCacheDir?: string;
  /** Override directory containing Recoil engine binaries and assets (spring-headless, pr-downloader, AI/, base/) */
  engineDir?: string;
  /** Path to pr-downloader binary (defaults to <engineDir>/pr-downloader) */
  prDownloaderBin?: string;
  /** Path to patched spring-dedicated binary (defaults to repo engine-patch/build/spring-dedicated) */
  dedicatedBin?: string;
  /** Path to spring-headless binary (defaults to <engineDir>/spring-headless) */
  headlessBin?: string;
  /** Path to ai-worker/LuaUI/Widgets/within_reason_ai_worker.lua */
  aiWorkerWidgetPath?: string;
  /** Base directory for per-match temporary isolation directories (defaults to os.tmpdir()) */
  tempBaseDir?: string;
  /** Timeout waiting for spring-dedicated to emit WAITING_FOR_CLIENTS (default 120000ms, or BAR_STARTUP_TIMEOUT_MS) */
  startupTimeoutMs?: number;
  /** Grace period between SIGTERM and SIGKILL on stop() (default 5000ms) */
  stopGraceMs?: number;
  /** Delay in milliseconds between spawning consecutive AI workers (default 1500ms) */
  workerSpawnStaggerMs?: number;
  /** Delay in milliseconds before automatically sending /forcestart for Fixed (StartPosType=0) custom matches once all expected players join (default 500ms) */
  autoForceStartDelayMs?: number;
  /** Optional match archive service for recording demos, reports, logs, and telemetry */
  matchArchiveService?: MatchArchiveService;
  /** Optional callback invoked once after all child processes exit and cleanup finishes */
  onProcessExit?: () => void;
}

export interface MatchRuntimeInfo {
  assignedPort: number;
  startedAt: number;
  processCount: number;
}

export interface MatchRunnerController extends MatchController {
  forceStartMatch(roomId: string): Promise<void>;
  addLiveSpectator(
    roomId: string,
    name: string,
    password: string,
    slotPlayerNum?: number,
  ): void;
  getRuntimeInfo(roomId: string): MatchRuntimeInfo | null;
  stopAllMatches(): Promise<void>;
}

export interface CustomMatchWorkerSpec {
  workerIndex: number;
  playerNum: number;
  name: string;
  password: string;
}

export interface CustomMutatorMountSpec {
  fileName: string;
  archivePath: string;
  gameType: string;
}

export interface MatchStartOptions {
  roomId?: string;
  mode?: RoomMode;
  gameMode?: CustomGameMode;
  engineVersion: string;
  mapName?: string;
  gameType?: string;
  hostPort?: number;
  targetFrame?: number;
  demoBuffer?: Buffer;
  resumeConfig?: ResumeConfigJson;
  aiWorkerAssignments?: Map<number, AIWorkerTeamAssignment[]>;
  customScriptInput?: Omit<
    GenerateCustomScriptInput,
    'hostPort' | 'autohostPort' | 'autohostIp'
  >;
  customWorkers?: CustomMatchWorkerSpec[];
  customHumanPlayerNums?: number[];
  customMutatorArchives?: CustomMutatorMountSpec[];
  /**
   * Optional delay behavior: if true (default when customHumanPlayerNums.length > 0),
   * spawn AI workers once first human joins to avoid Recoil's 30s CheckForGameStart
   * auto-start before humans connect.
   */
  deferCustomWorkersUntilHumanJoins?: boolean;
  matchArchiveService?: MatchArchiveService;
  archiveMetadata?: MatchArchiveStartMetadata;
  onMatchArchived?: (summary: LastCompletedMatchSummary) => void;
  onCampaignVictory?: (playerNums: number[]) => void;
}

export interface CustomMatchControllerContextExtension {
  mode?: RoomMode;
  hostPort?: number;
  attemptId?: string;
  customScriptInput?: Omit<
    GenerateCustomScriptInput,
    'hostPort' | 'autohostPort' | 'autohostIp'
  >;
  customWorkers?: CustomMatchWorkerSpec[];
  customHumanPlayerNums?: number[];
  customMutatorArchives?: CustomMutatorMountSpec[];
  deferCustomWorkersUntilHumanJoins?: boolean;
  archiveMetadata?: MatchArchiveStartMetadata;
  onMatchArchived?: (summary: LastCompletedMatchSummary) => void;
  onCampaignVictory?: MatchStartOptions['onCampaignVictory'];
  onCleanupComplete?: (attemptId?: string) => void;
}

interface TrackedChild {
  label: string;
  isDedicated: boolean;
  workerIndex?: number;
  proc: ChildProcess;
  pid: number;
}

const DEFAULT_STARTUP_TIMEOUT_MS = 120_000;
const DEFAULT_STOP_GRACE_MS = 5_000;
const DEFAULT_WORKER_SPAWN_STAGGER_MS = 1_500;
const DEFAULT_AUTO_FORCE_START_DELAY_MS = 500;
const SIGKILL_WAIT_MS = 2_000;

function resolveDefaultStartupTimeoutMs(): number {
  const raw = process.env.BAR_STARTUP_TIMEOUT_MS?.trim();
  if (raw) {
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= 5_000 && parsed <= 600_000) {
      return Math.round(parsed);
    }
  }
  return DEFAULT_STARTUP_TIMEOUT_MS;
}

function readDedicatedInfologInfo(
  dedicatedDir: string,
  maxTailLines = 20,
): { fullText: string; tail: string } {
  const infologPath = path.join(dedicatedDir, 'infolog.txt');
  try {
    if (!fs.existsSync(infologPath)) {
      return { fullText: '', tail: '' };
    }
    const content = fs.readFileSync(infologPath, 'utf8');
    const lines = content
      .split(/\r?\n/)
      .map((l) => sanitizeTelemetryLogLine(l))
      .filter((l) => l.length > 0);
    if (lines.length === 0) {
      return { fullText: '', tail: '' };
    }
    return {
      fullText: lines.join('\n'),
      tail: `\nspring-dedicated infolog tail:\n${lines.slice(-maxTailLines).join('\n')}`,
    };
  } catch {
    return { fullText: '', tail: '' };
  }
}

const WORKER_TEARDOWN_NOISE_RE =
  /\[(?:VFS|~CPoolArchive|~CBufferedArchive|WatchDog::|SpringApp::Kill|LuaSocket)\]/;

const PORT_BIND_ERROR_RE =
  /\b(?:eaddrinuse|address already in use|only one usage of each socket address)\b|(?:\bbind\b.*(?:already in use|failed|error|cannot|unable|denied))|(?:(?:failed|unable|cannot)\s+(?:to\s+)?bind\b)/i;

function detectOccupiedPortError(
  hostPort: number,
  logs: readonly string[],
  infologText: string,
): string | null {
  const combined = `${logs.join('\n')}\n${infologText}`;
  if (!PORT_BIND_ERROR_RE.test(combined)) {
    return null;
  }
  return `UDP port ${hostPort} is already in use by another process. Free port ${hostPort} or adjust BAR_HOST_PORT / WITHIN_REASON_MAX_GAME_SERVERS.`;
}

function formatWorkerErrorTail(lines: string[]): string {
  if (lines.length === 0) {
    return '';
  }
  const meaningful = lines.filter((line) => !WORKER_TEARDOWN_NOISE_RE.test(line));
  const selected = (meaningful.length > 0 ? meaningful : lines).slice(-8);
  return `\n${selected.join('\n')}`;
}
const MAX_RECENT_LOGS = 80;
const MAX_TELEMETRY_LOGS = 30;
const MAX_TELEMETRY_LINE_LEN = 300;

/**
 * Strips ANSI/control characters and redacts passwords/tokens/secrets before
 * exposing server log lines to room members.
 */
export function sanitizeTelemetryLogLine(raw: string): string {
  let cleaned = redactEngineSecrets(raw)
    .replace(/\x1b\[[0-9;]*[a-zA-Z]/g, '')
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\r\n]+/g, ' ')
    .trim();

  if (!cleaned) {
    return '';
  }

  cleaned = cleaned
    .replace(
      /(password|passwd|mypasswd|token|secret|hostsecret)(\s*[=:]\s*)([^\s&,;'"}\]]+)/gi,
      '$1$2[REDACTED]',
    )
    .replace(
      /("(?:password|passwd|myPasswd|token|secret|hostSecret)"\s*:\s*")([^"]*)(")/gi,
      '$1[REDACTED]$3',
    )
    .replace(
      /([?&](?:token|password|passwd|secret|hostSecret)=)([^&\s'"]+)/gi,
      '$1[REDACTED]',
    )
    .replace(/(Bearer\s+)(\S+)/gi, '$1[REDACTED]');

  if (cleaned.length > MAX_TELEMETRY_LINE_LEN) {
    cleaned = `${cleaned.slice(0, MAX_TELEMETRY_LINE_LEN - 3)}...`;
  }
  return cleaned;
}

const BAR_PRD_HTTP_SEARCH_URL = 'https://files-cdn.beyondallreason.dev/find';
const BAR_PRD_RAPID_USE_STREAMER = 'false';
const BAR_PRD_RAPID_REPO_MASTER = 'https://repos-cdn.beyondallreason.dev/repos.gz';

const READONLY_BAR_DIRS = ['maps', 'packages', 'pool', 'rapid', 'games'] as const;
const ENGINE_ASSET_NAMES = [
  'AI',
  'base',
  'fonts',
  'luaui.lua',
  'cmdcolors.txt',
  'ctrlpanel.txt',
] as const;

const activeRunners = new Set<MatchRunner>();
const assetDownloadLocks = new Map<string, Promise<void>>();
let exitHookRegistered = false;

/**
 * Serializes `pr-downloader` asset downloads targeting the same `assetCacheDir`
 * so concurrent match starts never run parallel `pr-downloader` processes against
 * shared cache files.
 */
async function withAssetCacheLock<T>(
  assetCacheDir: string,
  fn: () => Promise<T>,
): Promise<T> {
  const key = path.resolve(assetCacheDir);
  const previous = assetDownloadLocks.get(key) ?? Promise.resolve();
  let releaseLock!: () => void;
  const current = new Promise<void>((resolve) => {
    releaseLock = resolve;
  });
  const tail = previous.then(() => current);
  assetDownloadLocks.set(key, tail);

  await previous;
  try {
    return await fn();
  } finally {
    releaseLock();
    if (assetDownloadLocks.get(key) === tail) {
      assetDownloadLocks.delete(key);
    }
  }
}

function ensureProcessExitHook(): void {
  if (exitHookRegistered) {
    return;
  }
  exitHookRegistered = true;
  process.once('exit', () => {
    for (const runner of activeRunners) {
      runner.forceKillSync();
    }
  });
}

export function findRepoRoot(): string {
  const candidates = [
    path.resolve(import.meta.dirname, '../../..'),
    path.resolve(import.meta.dirname, '../../../..'),
    path.resolve(import.meta.dirname, '../..'),
    process.cwd(),
  ];
  for (const dir of candidates) {
    if (
      fs.existsSync(
        path.join(dir, 'ai-worker', 'LuaUI', 'Widgets', 'within_reason_ai_worker.lua'),
      ) ||
      fs.existsSync(
        path.join(dir, 'engine-patch', 'build', 'spring-dedicated'),
      )
    ) {
      return dir;
    }
  }
  return path.resolve(import.meta.dirname, '../../..');
}

export function resolveDefaultBarDataDir(): string {
  if (process.env.BAR_DATA_DIR) {
    return process.env.BAR_DATA_DIR;
  }
  const flatpakDir = path.join(
    os.homedir(),
    '.var',
    'app',
    'info.beyondallreason.bar',
    'data',
  );
  if (fs.existsSync(flatpakDir)) {
    return flatpakDir;
  }
  const nativeDir = path.join(os.homedir(), '.local', 'share', 'Beyond All Reason');
  if (fs.existsSync(nativeDir)) {
    return nativeDir;
  }
  return flatpakDir;
}

function resolveDefaultAssetCacheDir(): string {
  if (process.env.WITHIN_REASON_CACHE_DIR?.trim()) {
    return process.env.WITHIN_REASON_CACHE_DIR.trim();
  }
  if (process.env.BAR_RESUME_CACHE_DIR?.trim()) {
    return process.env.BAR_RESUME_CACHE_DIR.trim();
  }
  return path.join(os.homedir(), '.within-reason', 'data');
}

function buildPrDownloaderEnv(
  baseEnv: NodeJS.ProcessEnv = process.env,
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...baseEnv };
  if (!env.PRD_HTTP_SEARCH_URL?.trim()) {
    env.PRD_HTTP_SEARCH_URL = BAR_PRD_HTTP_SEARCH_URL;
  }
  if (!env.PRD_RAPID_USE_STREAMER?.trim()) {
    env.PRD_RAPID_USE_STREAMER = BAR_PRD_RAPID_USE_STREAMER;
  }
  if (!env.PRD_RAPID_REPO_MASTER?.trim()) {
    env.PRD_RAPID_REPO_MASTER = BAR_PRD_RAPID_REPO_MASTER;
  }
  return env;
}

function normalizeAssetName(name: string): string {
  return name.trim().toLowerCase().replace(/ /g, '_');
}

function archiveCacheHasAsset(
  dir: string,
  displayName: string,
  assetSubdir: string,
): boolean {
  const cacheDir = path.join(dir, 'cache');
  if (!fs.existsSync(cacheDir)) {
    return false;
  }
  let entries: string[];
  try {
    entries = fs.readdirSync(cacheDir);
  } catch {
    return false;
  }
  const wantLine = `name = ${JSON.stringify(displayName)},`;
  for (const entry of entries) {
    if (!entry.startsWith('ArchiveCache') || !entry.endsWith('.lua')) {
      continue;
    }
    let content: string;
    try {
      content = fs.readFileSync(path.join(cacheDir, entry), 'utf8');
    } catch {
      continue;
    }
    let currentArchiveFile = '';
    let currentPath = '';
    let archivedataDepth = 0;
    for (const rawLine of content.split(/\r?\n/)) {
      const trimmed = rawLine.trim();
      if (archivedataDepth === 0) {
        if (trimmed === 'archivedata = {') {
          archivedataDepth = 1;
          continue;
        }
        if (trimmed.startsWith('name = "') && trimmed.endsWith('",')) {
          currentArchiveFile = trimmed.slice(8, -2);
        } else if (trimmed.startsWith('path = "') && trimmed.endsWith('",')) {
          currentPath = trimmed.slice(8, -2);
        }
        continue;
      }
      if (trimmed.endsWith('{')) {
        archivedataDepth += 1;
        continue;
      }
      if (trimmed === '},' || trimmed === '}') {
        archivedataDepth -= 1;
        if (archivedataDepth <= 0) {
          archivedataDepth = 0;
          currentArchiveFile = '';
          currentPath = '';
        }
        continue;
      }
      if (archivedataDepth === 1 && trimmed === wantLine && currentArchiveFile) {
        if (
          currentPath &&
          fs.existsSync(path.join(currentPath, currentArchiveFile))
        ) {
          return true;
        }
        if (
          fs.existsSync(path.join(dir, assetSubdir, currentArchiveFile))
        ) {
          return true;
        }
      }
    }
  }
  return false;
}

function hasMapAsset(dir: string, mapName: string): boolean {
  if (!dir.trim() || !mapName.trim()) {
    return false;
  }
  const wantNorm = normalizeAssetName(mapName);
  const mapsDir = path.join(dir, 'maps');
  if (fs.existsSync(mapsDir)) {
    try {
      for (const entry of fs.readdirSync(mapsDir, { withFileTypes: true })) {
        if (entry.isDirectory()) {
          continue;
        }
        const ext = path.extname(entry.name).toLowerCase();
        if (ext !== '.sd7' && ext !== '.sdz') {
          continue;
        }
        const stem = entry.name.slice(0, entry.name.length - ext.length);
        if (stem === mapName || normalizeAssetName(stem) === wantNorm) {
          return true;
        }
      }
    } catch {
      // Ignore unreadable maps dir
    }
  }
  return archiveCacheHasAsset(dir, mapName, 'maps');
}

function findVersionsGzFiles(dir: string): string[] {
  const results: string[] = [];
  const stack = [dir];
  while (stack.length > 0) {
    const current = stack.pop()!;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(fullPath);
      } else if (entry.name === 'versions.gz') {
        results.push(fullPath);
      }
    }
  }
  return results;
}

function hasGameAsset(searchDirs: string[], gameType: string): boolean {
  if (!gameType.trim()) {
    return false;
  }
  const targetTag = gameType.replace(/^rapid:\/\//, '');

  for (const dir of searchDirs) {
    const rapidRoot = path.join(dir, 'rapid');
    if (!fs.existsSync(rapidRoot)) {
      continue;
    }
    const matchedHashes: string[] = [];
    for (const gzPath of findVersionsGzFiles(rapidRoot)) {
      try {
        const text = zlib.gunzipSync(fs.readFileSync(gzPath)).toString('utf8');
        for (const rawLine of text.split(/\r?\n/)) {
          const line = rawLine.trim();
          if (!line) continue;
          const firstComma = line.indexOf(',');
          if (firstComma === -1) continue;
          const secondComma = line.indexOf(',', firstComma + 1);
          if (secondComma === -1) continue;
          const thirdComma = line.indexOf(',', secondComma + 1);
          if (thirdComma === -1) continue;
          const tag = line.slice(0, firstComma);
          const md5Hash = line.slice(firstComma + 1, secondComma);
          const displayName = line.slice(thirdComma + 1);
          if (!md5Hash) continue;
          if (displayName === gameType || tag === targetTag) {
            matchedHashes.push(md5Hash);
          }
        }
      } catch {
        // Ignore corrupt/unreadable versions.gz
      }
    }
    for (const hash of matchedHashes) {
      for (const candidateDir of searchDirs) {
        const pkgPath = path.join(candidateDir, 'packages', `${hash}.sdp`);
        if (fs.existsSync(pkgPath)) {
          return true;
        }
      }
    }
  }

  const wantNorm = normalizeAssetName(gameType);
  for (const dir of searchDirs) {
    const gamesDir = path.join(dir, 'games');
    if (fs.existsSync(gamesDir)) {
      try {
        for (const entry of fs.readdirSync(gamesDir, { withFileTypes: true })) {
          const ext = path.extname(entry.name).toLowerCase();
          if (ext !== '.sd7' && ext !== '.sdz' && ext !== '.sdd') {
            continue;
          }
          const stem = entry.name.slice(0, entry.name.length - ext.length);
          if (stem === gameType || normalizeAssetName(stem) === wantNorm) {
            return true;
          }
        }
      } catch {
        // Ignore
      }
    }
    if (
      archiveCacheHasAsset(dir, gameType, 'packages') ||
      archiveCacheHasAsset(dir, gameType, 'games')
    ) {
      return true;
    }
  }

  return false;
}

function resolvePrDownloaderBin(
  barDataDir: string,
  engineDir: string,
  overrideBin?: string,
): string | null {
  if (overrideBin) {
    return path.resolve(overrideBin);
  }
  if (process.env.BAR_PR_DOWNLOADER_BIN) {
    return path.resolve(process.env.BAR_PR_DOWNLOADER_BIN);
  }
  const candidates = [
    path.join(engineDir, 'pr-downloader'),
    path.join(barDataDir, 'bin', 'pr-downloader'),
    path.join(barDataDir, 'pr-downloader'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return candidates[0];
}

function formatEngineDirName(engineVersion: string): string {
  return engineVersion.startsWith('recoil_')
    ? engineVersion
    : `recoil_${engineVersion}`;
}

export function resolveEngineDir(
  barDataDir: string,
  engineVersion: string,
  overrideDir?: string,
): string {
  if (overrideDir?.trim()) {
    return path.resolve(overrideDir);
  }
  const envEngineDir = process.env.BAR_ENGINE_DIR?.trim();
  if (envEngineDir) {
    return path.resolve(envEngineDir);
  }
  const envEnginesRoot = process.env.BAR_ENGINES_ROOT?.trim();
  if (envEnginesRoot) {
    return path.join(
      path.resolve(envEnginesRoot),
      formatEngineDirName(engineVersion),
    );
  }
  return path.join(barDataDir, 'engine', formatEngineDirName(engineVersion));
}

function assertSafeIniToken(value: string, fieldName: string): void {
  if (/[\r\n{};]/.test(value)) {
    throw new Error(`Unsafe characters in ${fieldName}`);
  }
}

function pathExistsNoFollow(targetPath: string): boolean {
  try {
    fs.lstatSync(targetPath);
    return true;
  } catch {
    return false;
  }
}

function symlinkIfExists(src: string, dst: string): void {
  if (!fs.existsSync(src)) {
    return;
  }
  const stat = fs.statSync(src);
  if (pathExistsNoFollow(dst)) {
    return;
  }
  fs.symlinkSync(src, dst, stat.isDirectory() ? 'dir' : 'file');
}

function mergeFlatAssetDir(dstDir: string, srcDirs: string[]): void {
  fs.mkdirSync(dstDir, { recursive: true });
  for (const srcDir of srcDirs) {
    if (!fs.existsSync(srcDir)) {
      continue;
    }
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(srcDir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const srcPath = path.join(srcDir, entry.name);
      const dstPath = path.join(dstDir, entry.name);
      if (pathExistsNoFollow(dstPath)) {
        continue;
      }
      const stat = fs.statSync(srcPath);
      fs.symlinkSync(srcPath, dstPath, stat.isDirectory() ? 'dir' : 'file');
    }
  }
}

function mergeRecursiveAssetDir(dstDir: string, srcDirs: string[]): void {
  const existingSrcs = srcDirs.filter((d) => fs.existsSync(d));
  if (existingSrcs.length === 0) {
    return;
  }
  fs.mkdirSync(dstDir, { recursive: true });

  const entriesByName = new Map<string, string[]>();
  for (const srcDir of existingSrcs) {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(srcDir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const fullPath = path.join(srcDir, entry.name);
      let list = entriesByName.get(entry.name);
      if (!list) {
        list = [];
        entriesByName.set(entry.name, list);
      }
      list.push(fullPath);
    }
  }

  for (const [name, paths] of entriesByName) {
    const dstPath = path.join(dstDir, name);
    if (pathExistsNoFollow(dstPath)) {
      continue;
    }
    const dirPaths = paths.filter((p) => {
      try {
        return fs.statSync(p).isDirectory();
      } catch {
        return false;
      }
    });
    if (dirPaths.length > 1) {
      mergeRecursiveAssetDir(dstPath, dirPaths);
    } else {
      symlinkIfExists(paths[0], dstPath);
    }
  }
}

function linkIsolationAssets(
  writeDir: string,
  barDataDir: string,
  engineDir: string,
  assetCacheDir?: string,
): void {
  fs.mkdirSync(writeDir, { recursive: true });
  const hasDistinctCache =
    Boolean(assetCacheDir) && path.resolve(assetCacheDir!) !== path.resolve(barDataDir);

  for (const subdir of READONLY_BAR_DIRS) {
    const barSub = path.join(barDataDir, subdir);
    const cacheSub = hasDistinctCache ? path.join(assetCacheDir!, subdir) : null;
    const dstSub = path.join(writeDir, subdir);

    if (subdir === 'maps') {
      const sources = cacheSub ? [barSub, cacheSub] : [barSub];
      mergeFlatAssetDir(dstSub, sources);
    } else if (subdir === 'packages') {
      if (cacheSub && fs.existsSync(cacheSub)) {
        mergeFlatAssetDir(dstSub, [barSub, cacheSub]);
      } else {
        symlinkIfExists(barSub, dstSub);
      }
    } else if (cacheSub && fs.existsSync(cacheSub)) {
      mergeRecursiveAssetDir(dstSub, [barSub, cacheSub]);
    } else {
      symlinkIfExists(barSub, dstSub);
    }
  }
  for (const asset of ENGINE_ASSET_NAMES) {
    symlinkIfExists(path.join(engineDir, asset), path.join(writeDir, asset));
  }
}

type ManagedMap = typeof PIER_MAP | ReturnType<typeof lastTollMap>;

// Client downloads and the dedicated process must select the same immutable
// archive. Never accept an archive name or filesystem path from room settings.
export function managedMapForMatch(
  mode: CustomGameMode | undefined,
  mapName: string,
  mission?: string,
): ManagedMap | undefined {
  if (mode === 'td' && mapName === PIER_MAP.name) return PIER_MAP;
  if (mode === 'lasttoll' && mission) {
    const selected = lastTollMap(mission);
    if (selected.name === mapName) return selected;
  }
}

export function readManagedMap(map: ManagedMap): Buffer {
  const directory = map.fileName === PIER_MAP.fileName ? 'whaletail-pier' : 'last-toll';
  const data = fs.readFileSync(path.join(findRepoRoot(), 'maps', directory, map.fileName));
  if (data.length !== map.sizeBytes || createHash('sha256').update(data).digest('hex') !== map.sha256) {
    throw new Error(`${map.name} archive is corrupt. Restore the packaged map before starting.`);
  }
  return data;
}

// Only ever replace a link in the per-process isolation directory, never its target.
export function mountManagedMap(writeDir: string, map: ManagedMap): void {
  const maps = path.join(writeDir, 'maps');
  fs.mkdirSync(maps, { recursive: true });
  if (fs.lstatSync(maps).isSymbolicLink()) throw new Error('Expected isolated maps directory');
  const target = path.join(maps, map.fileName);
  if (pathExistsNoFollow(target)) fs.unlinkSync(target);
  fs.writeFileSync(target, readManagedMap(map), { flag: 'wx' });
}

export function mountCustomMutators(
  writeDir: string,
  barDataDir: string,
  assetCacheDir: string,
  mutators: CustomMutatorMountSpec[],
): void {
  if (mutators.length === 0) {
    return;
  }

  const gamesDir = path.join(writeDir, 'games');
  let gamesStat: fs.Stats | null = null;
  try {
    gamesStat = fs.lstatSync(gamesDir);
  } catch {
    gamesStat = null;
  }

  // Never write into barDataDir/games: replace any symlinked games/ dir with
  // a real per-match directory populated with read-only symlinks first.
  if (gamesStat?.isSymbolicLink()) {
    fs.unlinkSync(gamesDir);
  }
  fs.mkdirSync(gamesDir, { recursive: true });

  const gameSourceDirs: string[] = [];
  const barGamesDir = path.join(barDataDir, 'games');
  const cacheGamesDir = path.join(assetCacheDir, 'games');
  if (fs.existsSync(barGamesDir)) {
    gameSourceDirs.push(barGamesDir);
  }
  if (
    path.resolve(cacheGamesDir) !== path.resolve(barGamesDir) &&
    fs.existsSync(cacheGamesDir)
  ) {
    gameSourceDirs.push(cacheGamesDir);
  }
  if (gameSourceDirs.length > 0) {
    mergeRecursiveAssetDir(gamesDir, gameSourceDirs);
  }

  for (const mutator of mutators) {
    if (
      !mutator.fileName ||
      mutator.fileName.includes('/') ||
      mutator.fileName.includes('\\') ||
      mutator.fileName.includes('..') ||
      mutator.fileName.includes('\0') ||
      !mutator.fileName.endsWith('.sdz')
    ) {
      throw new Error(`Invalid custom mutator fileName: ${mutator.fileName}`);
    }
    if (!fs.existsSync(mutator.archivePath)) {
      throw new Error(
        `Custom mutator archive not found: ${mutator.archivePath}`,
      );
    }
    const dstPath = path.join(gamesDir, mutator.fileName);
    if (pathExistsNoFollow(dstPath)) {
      fs.unlinkSync(dstPath);
    }
    fs.copyFileSync(mutator.archivePath, dstPath);
  }
}

function listArchiveCacheFiles(cacheDir: string): string[] {
  if (!fs.existsSync(cacheDir)) {
    return [];
  }
  try {
    const files: string[] = [];
    for (const name of fs.readdirSync(cacheDir)) {
      if (!name.startsWith('ArchiveCache') || !name.endsWith('.lua')) {
        continue;
      }
      const fullPath = path.join(cacheDir, name);
      try {
        if (fs.statSync(fullPath).isFile()) {
          files.push(fullPath);
        }
      } catch {
        // Ignore unreadable or broken archive cache file
      }
    }
    return files;
  } catch {
    return [];
  }
}

function attachLineReader(
  stream: NodeJS.ReadableStream | null,
  onLine: (line: string) => void,
): void {
  if (!stream) {
    return;
  }
  let buffer = '';
  stream.setEncoding('utf8');
  stream.on('data', (chunk: string) => {
    buffer += chunk;
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      if (line.length > 0) {
        onLine(line);
      }
    }
  });
  stream.on('end', () => {
    if (buffer.length > 0) {
      onLine(buffer);
      buffer = '';
    }
  });
}

function isStatusActive(status: MatchStatus): boolean {
  return (
    status === 'WAITING_FOR_CLIENTS' ||
    status === 'REPLAYING_DEMO' ||
    status === 'SYNC_BARRIER' ||
    status === 'LIVE'
  );
}

/**
 * Orchestrates one patched `spring-dedicated` server and its sharded
 * `spring-headless` AI worker pool inside an isolated temporary directory.
 */
export class MatchRunner extends EventEmitter {
  private readonly options: MatchRunnerOptions;
  private status: MatchStatus = 'IDLE';
  private workDir: string | null = null;
  private currentAssetCacheDir: string | null = null;
  private children: TrackedChild[] = [];
  private workerCount = 0;
  private targetFrame = 0;
  private stopping = false;
  private stopPromise: Promise<void> | null = null;
  private cleanupPromise: Promise<void> | null = null;
  private cleanupCompleteEmitted = false;
  private currentHostPort: number = DEFAULT_HOST_PORT;
  private recentLogs: string[] = [];
  private connectedPlayerNums = new Set<number>();
  private playerStates = new Map<number, PlayerLoadState>();
  private syncProgress: MatchSyncProgress | null = null;
  private telemetryLogs: string[] = [];

  private startupResolve: (() => void) | null = null;
  private startupReject: ((err: Error) => void) | null = null;
  private startupSettled = false;

  private mode: RoomMode = 'resume';
  private autohostUdp: AutohostUdpServer | null = null;
  private customGameOver = false;
  private customServerQuit = false;
  private customQuitFallbackTimer: NodeJS.Timeout | null = null;
  private customWaitingEmitted = false;
  private customWorkersSpawned = false;
  private customWorkersSpawning = false;
  private customWorkersTerminatedForGameOver = false;
  private customDeferWorkersUntilHumanJoins = false;
  private pendingCustomForceStart = false;
  private customStartPosType: StartPosType | null = null;
  private customAutoStartRequiredPlayerNums = new Set<number>();
  private customJoinedPlayerNums = new Set<number>();
  private customAutoForceStartTimer: NodeJS.Timeout | null = null;
  private customAutoForceStartSent = false;
  private customExpectedClients = 0;
  private customHeadlessBin: string | null = null;
  private customPreparedWorkers: Array<{
    workerIndex: number;
    writeDir: string;
    scriptPath: string;
  }> = [];
  private customHumanPlayerNums = new Set<number>();
  private customPlayerNameToNum = new Map<string, number>();
  private pendingCustomAutohostCommands: string[] = [];
  private liveSpectatorSlotByName = new Map<string, number>();
  private enginePlayerNumToSlotNum = new Map<number, number>();
  private dedicatedDir: string | null = null;
  private reportingSession: MatchReportingSession | null = null;
  private creditCampaignVictory: (() => void) | null = null;
  private onMatchArchived: ((summary: LastCompletedMatchSummary) => void) | null =
    null;

  constructor(options: MatchRunnerOptions = {}) {
    super();
    this.options = options;
  }

  getStatus(): MatchStatus {
    return this.status;
  }

  getWorkDir(): string | null {
    return this.workDir;
  }

  getWorkerCount(): number {
    return this.workerCount;
  }

  getChildPids(): number[] {
    return this.children.map((c) => c.pid);
  }

  getActiveProcessCount(): number {
    return this.children.filter(
      (c) => c.proc.exitCode === null && c.proc.signalCode === null,
    ).length;
  }

  getRecentLogs(): string[] {
    return [...this.recentLogs];
  }

  getTelemetry(): MatchTelemetry {
    const playerStatesObj: Record<number, PlayerLoadState> = {};
    for (const [playerNum, state] of this.playerStates.entries()) {
      playerStatesObj[playerNum] = state;
    }
    return {
      connectedPlayerNums: [...this.connectedPlayerNums].sort((a, b) => a - b),
      playerStates: playerStatesObj,
      syncProgress: this.syncProgress ? { ...this.syncProgress } : null,
      recentLogs: [...this.telemetryLogs],
    };
  }

  /**
   * Synchronous emergency cleanup for process `exit` handler.
   */
  forceKillSync(): void {
    if (this.customAutoForceStartTimer) {
      clearTimeout(this.customAutoForceStartTimer);
      this.customAutoForceStartTimer = null;
    }
    if (this.customQuitFallbackTimer) {
      clearTimeout(this.customQuitFallbackTimer);
      this.customQuitFallbackTimer = null;
    }
    if (this.autohostUdp) {
      void this.autohostUdp.close();
      this.autohostUdp = null;
    }
    for (const child of this.children) {
      if (child.proc.exitCode === null && child.proc.signalCode === null) {
        try {
          process.kill(child.pid, 'SIGKILL');
        } catch {
          // Process already exited
        }
      }
    }
    if (this.workDir) {
      try {
        fs.rmSync(this.workDir, { recursive: true, force: true });
      } catch {
        // Best-effort temp cleanup
      }
    }
    this.resetCustomState();
  }

  async start(config: MatchStartOptions): Promise<void> {
    if (isStatusActive(this.status) || this.children.length > 0) {
      throw new Error(`MatchRunner cannot start from status '${this.status}'`);
    }

    const mode: RoomMode = config.mode ?? 'resume';
    this.mode = mode;
    this.resetCustomState();
    this.onMatchArchived = config.onMatchArchived ?? null;

    this.status = 'IDLE';
    this.stopping = false;
    this.stopPromise = null;
    this.cleanupPromise = null;
    this.cleanupCompleteEmitted = false;
    this.currentHostPort =
      config.hostPort ?? config.resumeConfig?.hostPort ?? DEFAULT_HOST_PORT;
    this.recentLogs = [];
    this.resetTelemetry();
    this.emitTelemetry();
    this.children = [];
    this.workerCount = 0;
    this.targetFrame = config.targetFrame ?? 0;
    this.startupSettled = false;

    try {
      const repoRoot = findRepoRoot();
      const barDataDir = path.resolve(
        this.options.barDataDir ?? resolveDefaultBarDataDir(),
      );
      const assetCacheDir = path.resolve(
        this.options.assetCacheDir ?? resolveDefaultAssetCacheDir(),
      );
      this.currentAssetCacheDir = assetCacheDir;
      const engineDir = resolveEngineDir(
        barDataDir,
        config.engineVersion,
        this.options.engineDir,
      );
      const dedicatedBin = path.resolve(
        this.options.dedicatedBin ??
          process.env.BAR_DEDICATED_BIN ??
          path.join(repoRoot, 'engine-patch', 'build', 'spring-dedicated'),
      );
      const headlessBin = path.resolve(
        this.options.headlessBin ??
          process.env.BAR_HEADLESS_BIN ??
          path.join(engineDir, 'spring-headless'),
      );
      const widgetSrc = path.resolve(
        this.options.aiWorkerWidgetPath ??
          path.join(
            repoRoot,
            'ai-worker',
            'LuaUI',
            'Widgets',
            'within_reason_ai_worker.lua',
          ),
      );

      if (!fs.existsSync(dedicatedBin)) {
        throw new Error(`Patched spring-dedicated binary not found: ${dedicatedBin}`);
      }
      if (!fs.existsSync(barDataDir)) {
        if (path.resolve(barDataDir) === path.resolve(assetCacheDir)) {
          await fs.promises.mkdir(barDataDir, { recursive: true });
          if (this.stopping) {
            throw new MatchCancelledError('Match stopped during startup');
          }
        } else {
          throw new Error(`BAR data directory not found: ${barDataDir}`);
        }
      }

      if (mode === 'custom') {
        if (!config.customScriptInput) {
          throw new Error('Custom match mode requires customScriptInput');
        }
        const customWorkers = config.customWorkers ?? [];
        if (customWorkers.length > 0 && !fs.existsSync(headlessBin)) {
          throw new Error(`spring-headless binary not found: ${headlessBin}`);
        }
      } else {
        if (
          config.targetFrame === undefined ||
          !config.demoBuffer ||
          !config.resumeConfig
        ) {
          throw new Error(
            'Resume match mode requires targetFrame, demoBuffer, and resumeConfig',
          );
        }
        const workers = config.resumeConfig.aiWorkers ?? [];
        if (workers.length > 0) {
          if (!fs.existsSync(headlessBin)) {
            throw new Error(`spring-headless binary not found: ${headlessBin}`);
          }
          if (!fs.existsSync(widgetSrc)) {
            throw new Error(`AI worker LuaUI widget not found: ${widgetSrc}`);
          }
        }
      }

      const tempBaseDir = path.resolve(this.options.tempBaseDir ?? os.tmpdir());
      await fs.promises.mkdir(tempBaseDir, { recursive: true });
      if (this.stopping) {
        throw new MatchCancelledError('Match stopped during startup');
      }
      const createdWorkDir = await fs.promises.mkdtemp(
        path.join(tempBaseDir, 'within-reason-match-'),
      );
      if (this.stopping) {
        await fs.promises
          .rm(createdWorkDir, { recursive: true, force: true })
          .catch(() => {});
        throw new MatchCancelledError('Match stopped during startup');
      }
      this.workDir = createdWorkDir;

      ensureProcessExitHook();
      activeRunners.add(this);

      if (mode === 'custom') {
        await this.startCustomMatch(
          barDataDir,
          assetCacheDir,
          engineDir,
          dedicatedBin,
          headlessBin,
          config,
        );
      } else {
        await this.startResumeMatch(
          barDataDir,
          assetCacheDir,
          engineDir,
          dedicatedBin,
          headlessBin,
          widgetSrc,
          config,
        );
      }
    } catch (err) {
      if (this.stopping) {
        if (this.stopPromise) {
          await this.stopPromise;
        } else {
          await this.finishWithCleanup('STOPPED', 'Match stopped during startup');
        }
      } else {
        await this.finishWithCleanup(
          'ERROR',
          err instanceof Error ? err.message : String(err),
        );
      }
      throw err;
    }
  }

  private async startResumeMatch(
    barDataDir: string,
    assetCacheDir: string,
    engineDir: string,
    dedicatedBin: string,
    headlessBin: string,
    widgetSrc: string,
    config: MatchStartOptions,
  ): Promise<void> {
    const resumeConfig = config.resumeConfig!;
    const demoBuffer = config.demoBuffer!;
    const targetFrame = config.targetFrame!;
    const workers = resumeConfig.aiWorkers ?? [];

    if (workers.length > 0 && (config.mapName || config.gameType)) {
      await this.ensureAssets(barDataDir, assetCacheDir, engineDir, config);
      if (this.stopping) {
        throw new MatchCancelledError('Match stopped during startup');
      }
    }

    const dedicatedDir = path.join(this.workDir!, 'server');
    this.dedicatedDir = dedicatedDir;
    linkIsolationAssets(dedicatedDir, barDataDir, engineDir, assetCacheDir);
    this.seedArchiveCacheIntoDir(dedicatedDir, barDataDir, assetCacheDir);
    this.writeServerSpringSettings(dedicatedDir);

    const archiveService =
      config.matchArchiveService ?? this.options.matchArchiveService;
    if (archiveService) {
      const players: MatchArchivePlayer[] = (resumeConfig.slots ?? [])
        .filter((s) => s.role !== 'unclaimed')
        .map((s) => ({
          name: s.newName ?? `Slot#${s.playerNum}`,
          ...(s.teamId !== undefined ? { teamId: s.teamId } : {}),
          isSpectator: s.role === 'spectator',
          isAi: s.role === 'ai',
          ...(s.aiShortName ? { aiShortName: s.aiShortName } : {}),
        }));
      const metadata: MatchArchiveStartMetadata = config.archiveMetadata ?? {
        roomId: config.roomId ?? 'unknown',
        roomMode: 'resume',
        gameMode: 'standard',
        mapName: config.mapName ?? '',
        engineVersion: config.engineVersion,
        gameType: config.gameType ?? '',
        players,
      };
      this.reportingSession = new MatchReportingSession({
        archiveService,
        metrics: this.options.metrics,
        metadata,
      });
      await this.reportingSession.start();
      if (this.stopping) {
        throw new MatchCancelledError('Match stopped during startup');
      }
    }

    const demoPath = path.join(this.workDir!, 'match.sdfz');
    await fs.promises.writeFile(demoPath, demoBuffer);
    if (this.stopping) {
      throw new MatchCancelledError('Match stopped during startup');
    }

    const resumeJsonPath = path.join(this.workDir!, 'resume.json');
    await fs.promises.writeFile(
      resumeJsonPath,
      JSON.stringify(resumeConfig, null, 2),
      'utf8',
    );
    if (this.stopping) {
      throw new MatchCancelledError('Match stopped during startup');
    }

    const hostPort = config.hostPort ?? resumeConfig.hostPort ?? DEFAULT_HOST_PORT;
    this.currentHostPort = hostPort;
    const preparedWorkers = this.prepareWorkerDirectories(
      this.workDir!,
      barDataDir,
      assetCacheDir,
      engineDir,
      widgetSrc,
      hostPort,
      config,
    );

    const startupTimeoutMs =
      this.options.startupTimeoutMs ?? resolveDefaultStartupTimeoutMs();

    await this.spawnDedicatedAndWaitReady(
      dedicatedBin,
      [
        '--isolation-dir',
        dedicatedDir,
        '--nocolor',
        '--resume-demo',
        demoPath,
        '--resume-frame',
        String(targetFrame),
        '--resume-config',
        resumeJsonPath,
      ],
      dedicatedDir,
      startupTimeoutMs,
      (line) => this.handleDedicatedLine(line),
    );

    if (this.stopping) {
      throw new MatchCancelledError('Match stopped during startup');
    }

    await this.spawnPreparedWorkers(headlessBin, preparedWorkers);
  }

  private async startCustomMatch(
    barDataDir: string,
    assetCacheDir: string,
    engineDir: string,
    dedicatedBin: string,
    headlessBin: string,
    config: MatchStartOptions,
  ): Promise<void> {
    const scriptInput = config.customScriptInput!;
    const customWorkers = config.customWorkers ?? [];
    const hostPort = config.hostPort ?? DEFAULT_HOST_PORT;
    this.currentHostPort = hostPort;
    const mapName = config.mapName ?? scriptInput.mapName;
    const gameType = config.gameType ?? scriptInput.gameType;
    const options = scriptInput.modOptions;
    const gameMode = config.gameMode ??
      (options?.lt_enabled === '1' ? 'lasttoll' : options?.td_mode === '1' ? 'td' : undefined);
    const map = managedMapForMatch(gameMode, mapName, options?.lt_mission);
    if (gameMode === 'lasttoll' && (!map || options.lt_enabled !== '1' || scriptInput.mapName !== map.name)) {
      throw new Error('Last Toll requires the selected mission’s map.');
    }
    const notifyVictory = config.onCampaignVictory;
    if (notifyVictory && campaignForMode(gameMode)) {
      // The lobby's human list also includes spectators. Only the initial
      // script identifies defenders, and player numbers can differ from teams.
      const defenders = scriptInput.players
        .filter(p => !p.spectator && scriptInput.teams.some(
          t => t.teamId === p.teamId && t.allyTeamId === 0,
        ))
        .map(p => p.playerNum);
      this.creditCampaignVictory = () => {
        const present = defenders.filter(num =>
          this.customJoinedPlayerNums.has(num) && !this.enginePlayerNumToSlotNum.has(num),
        );
        if (present.length) notifyVictory(present);
      };
    }

    this.customHeadlessBin = headlessBin;
    this.customExpectedClients = scriptInput.players.length;
    this.customStartPosType = scriptInput.startPosType;
    for (const player of scriptInput.players) {
      if (!player.spectator) {
        this.customAutoStartRequiredPlayerNums.add(player.playerNum);
      }
    }
    for (const worker of customWorkers) {
      this.customAutoStartRequiredPlayerNums.add(worker.playerNum);
    }
    for (const playerNum of config.customHumanPlayerNums ?? []) {
      this.customHumanPlayerNums.add(playerNum);
    }
    for (const player of scriptInput.players) {
      this.customPlayerNameToNum.set(player.name, player.playerNum);
      this.customPlayerNameToNum.set(
        sanitizeScriptPlayerName(player.name),
        player.playerNum,
      );
    }
    this.customDeferWorkersUntilHumanJoins =
      config.deferCustomWorkersUntilHumanJoins ??
      this.customHumanPlayerNums.size > 0;

    if (mapName || gameType) {
      await this.ensureAssets(barDataDir, assetCacheDir, engineDir, {
        ...config,
        mapName: map ? undefined : mapName,
        gameType,
      });
      if (this.stopping) {
        throw new MatchCancelledError('Match stopped during startup');
      }
    }

    const autohostUdp = new AutohostUdpServer();
    this.autohostUdp = autohostUdp;
    autohostUdp.on('error', (err) => {
      if (!this.stopping) {
        this.pushTelemetryLog(`[Autohost UDP error] ${err.message}`);
        this.emitTelemetry();
      }
    });
    autohostUdp.on('event', (ev) => {
      this.handleAutohostEvent(ev);
    });

    const autohostPort = await autohostUdp.start();
    if (this.stopping) {
      await autohostUdp.close().catch(() => {});
      throw new MatchCancelledError('Match stopped during startup');
    }

    const dedicatedDir = path.join(this.workDir!, 'server');
    this.dedicatedDir = dedicatedDir;
    linkIsolationAssets(dedicatedDir, barDataDir, engineDir, assetCacheDir);
    this.seedArchiveCacheIntoDir(dedicatedDir, barDataDir, assetCacheDir);
    if (map) mountManagedMap(dedicatedDir, map);
    const customMutators = config.customMutatorArchives ?? [];
    if (customMutators.length > 0) {
      mountCustomMutators(
        dedicatedDir,
        barDataDir,
        assetCacheDir,
        customMutators,
      );
    }
    this.writeServerSpringSettings(dedicatedDir, {
      ip: '127.0.0.1',
      port: autohostPort,
    });

    const scriptGameType =
      customMutators.length > 0
        ? customMutators[customMutators.length - 1].gameType
        : scriptInput.gameType;

    const scriptContent = generateCustomStartScript({
      ...scriptInput,
      allyTeams: scriptInput.allyTeams.map((ally) => ({
        allyTeamId: ally.allyTeamId,
        startBox: { ...ally.startBox },
        ...(ally.startPoly
          ? { startPoly: ally.startPoly.map((pt) => ({ ...pt })) }
          : {}),
      })),
      gameType: scriptGameType,
      hostPort,
      autohostIp: '127.0.0.1',
      autohostPort,
    });
    const scriptPath = path.join(dedicatedDir, 'script.txt');
    await fs.promises.writeFile(scriptPath, scriptContent, 'utf8');
    if (this.stopping) {
      throw new MatchCancelledError('Match stopped during startup');
    }

    const archiveService =
      config.matchArchiveService ?? this.options.matchArchiveService;
    if (archiveService) {
      const teamById = new Map(scriptInput.teams.map((t) => [t.teamId, t]));
      const fallbackPlayers: MatchArchivePlayer[] = [
        ...scriptInput.players
          .filter((p) => !p.name.startsWith('BAR_AI_Worker_'))
          .map((p) => {
            const team =
              p.teamId !== undefined ? teamById.get(p.teamId) : undefined;
            return {
              name: p.name,
              ...(p.teamId !== undefined ? { teamId: p.teamId } : {}),
              ...(team ? { allyTeamId: team.allyTeamId, faction: team.side } : {}),
              isSpectator: p.spectator,
              isAi: false,
            };
          }),
        ...scriptInput.ais.map((ai) => {
          const team = teamById.get(ai.teamId);
          return {
            name: ai.name,
            teamId: ai.teamId,
            ...(team ? { allyTeamId: team.allyTeamId, faction: team.side } : {}),
            isSpectator: false,
            isAi: true,
            aiShortName: ai.shortName,
          };
        }),
      ];
      const metadata: MatchArchiveStartMetadata = config.archiveMetadata ?? {
        roomId: config.roomId ?? 'unknown',
        roomMode: 'custom',
        gameMode: gameMode ?? 'standard',
        mapName: mapName ?? '',
        engineVersion: config.engineVersion,
        gameType: scriptGameType,
        players: fallbackPlayers,
        modOptions: scriptInput.modOptions,
      };
      this.reportingSession = new MatchReportingSession({
        archiveService,
        metrics: this.options.metrics,
        metadata,
      });
      await this.reportingSession.start(scriptContent);
      if (this.stopping) {
        throw new MatchCancelledError('Match stopped during startup');
      }
    }

    this.customPreparedWorkers = this.prepareCustomWorkerDirectories(
      this.workDir!,
      barDataDir,
      assetCacheDir,
      engineDir,
      hostPort,
      customWorkers,
      customMutators,
      map,
    );

    const startupTimeoutMs =
      this.options.startupTimeoutMs ?? resolveDefaultStartupTimeoutMs();

    this.pushTelemetryLog(
      'Starting dedicated server and indexing game/map archives...',
    );
    this.emitTelemetry();

    await this.spawnDedicatedAndWaitReady(
      dedicatedBin,
      ['--isolation-dir', dedicatedDir, '--nocolor', scriptPath],
      dedicatedDir,
      startupTimeoutMs,
      (line) => this.handleCustomDedicatedLine(line),
    );

    if (this.stopping) {
      throw new MatchCancelledError('Match stopped during startup');
    }

    if (
      this.customPreparedWorkers.length > 0 &&
      !this.customDeferWorkersUntilHumanJoins
    ) {
      await this.spawnCustomWorkersIfNeeded();
    }
  }

  private writeServerSpringSettings(
    dedicatedDir: string,
    autohost?: { ip: string; port: number },
  ): void {
    fs.mkdirSync(path.join(dedicatedDir, 'demos'), { recursive: true });
    const lines = [
      'LogFlush = 1',
      'ServerRecordDemos = 1',
      ...(autohost
        ? [`AutohostIP = ${autohost.ip}`, `AutohostPort = ${autohost.port}`]
        : []),
      'InitialNetworkTimeout = 300',
      'NetworkTimeout = 300',
      'ReconnectTimeout = 300',
      'LinkOutgoingBandwidth = 2097152',
      'LinkIncomingMaxPacketRate = 4096',
      'LinkIncomingPeakBandwidth = 2097152',
      'LinkIncomingSustainedBandwidth = 2097152',
      'MaximumTransmissionUnit = 0',
      'ServerSleepTime = 1',
      '',
    ];
    fs.writeFileSync(
      path.join(dedicatedDir, 'springsettings.cfg'),
      lines.join('\n'),
      'utf8',
    );
  }

  private async spawnDedicatedAndWaitReady(
    dedicatedBin: string,
    args: string[],
    dedicatedDir: string,
    startupTimeoutMs: number,
    onLine: (line: string) => void,
  ): Promise<void> {
    if (this.stopping) {
      throw new MatchCancelledError('Match stopped during startup');
    }
    const dedicatedProc = spawn(dedicatedBin, args, {
      cwd: dedicatedDir,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    if (dedicatedProc.pid === undefined) {
      throw new Error('Failed to spawn spring-dedicated (no PID assigned)');
    }

    const dedicatedChild: TrackedChild = {
      label: 'spring-dedicated',
      isDedicated: true,
      proc: dedicatedProc,
      pid: dedicatedProc.pid,
    };
    this.children.push(dedicatedChild);

    await new Promise<void>((resolve, reject) => {
      this.startupResolve = resolve;
      this.startupReject = reject;

      const startupTimer = setTimeout(() => {
        const infolog = readDedicatedInfologInfo(dedicatedDir);
        const occupiedPortMsg = detectOccupiedPortError(
          this.currentHostPort,
          this.recentLogs,
          infolog.fullText,
        );
        this.failStartup(
          new Error(
            occupiedPortMsg
              ? `${occupiedPortMsg}\nRecent logs:\n${this.recentLogs.join('\n')}${infolog.tail}`
              : `Timed out after ${startupTimeoutMs}ms waiting for spring-dedicated WAITING_FOR_CLIENTS.\nRecent logs:\n${this.recentLogs.join('\n')}${infolog.tail}`,
          ),
        );
      }, startupTimeoutMs);

      const settleAndClear = () => {
        clearTimeout(startupTimer);
      };

      const origResolve = resolve;
      const origReject = reject;
      this.startupResolve = () => {
        settleAndClear();
        origResolve();
      };
      this.startupReject = (err: Error) => {
        settleAndClear();
        origReject(err);
      };

      const onOutputLine = (line: string) => {
        this.pushLog(line);
        onLine(line);
      };

      attachLineReader(dedicatedProc.stdout, onOutputLine);
      attachLineReader(dedicatedProc.stderr, onOutputLine);

      dedicatedProc.once('error', (err) => {
        if (!this.startupSettled) {
          this.failStartup(
            new Error(`Failed to start spring-dedicated: ${err.message}`),
          );
        } else if (!this.stopping) {
          void this.handleUnexpectedError(
            `spring-dedicated process error: ${err.message}`,
          );
        }
      });

      // Use 'close' so stdout/stderr pipes have flushed all final lines into
      // this.recentLogs before inspecting bind errors or failure output.
      dedicatedProc.once('close', (code, signal) => {
        if (!this.startupSettled) {
          const infolog = readDedicatedInfologInfo(dedicatedDir);
          const occupiedPortMsg = detectOccupiedPortError(
            this.currentHostPort,
            this.recentLogs,
            infolog.fullText,
          );
          this.failStartup(
            new Error(
              occupiedPortMsg
                ? `${occupiedPortMsg}\nRecent logs:\n${this.recentLogs.join('\n')}${infolog.tail}`
                : `spring-dedicated exited before WAITING_FOR_CLIENTS (code=${String(code)}, signal=${String(signal)}).\nRecent logs:\n${this.recentLogs.join('\n')}${infolog.tail}`,
            ),
          );
          return;
        }
        if (this.stopping || this.status === 'ERROR' || this.status === 'STOPPED') {
          return;
        }
        if (
          code === 0 &&
          (this.status === 'LIVE' || this.customGameOver || this.customServerQuit)
        ) {
          this.stopping = true;
          void this.finishWithCleanup('STOPPED', 'Match ended cleanly');
        } else {
          const infolog = readDedicatedInfologInfo(dedicatedDir);
          const occupiedPortMsg = detectOccupiedPortError(
            this.currentHostPort,
            this.recentLogs,
            infolog.fullText,
          );
          void this.handleUnexpectedError(
            occupiedPortMsg ??
              `spring-dedicated exited unexpectedly (code=${String(code)}, signal=${String(signal)})`,
          );
        }
      });
    });
  }

  private async spawnPreparedWorkers(
    headlessBin: string,
    preparedWorkers: Array<{
      workerIndex: number;
      writeDir: string;
      scriptPath: string;
    }>,
  ): Promise<void> {
    const workerSpawnStaggerMs =
      preparedWorkers.length > 1
        ? (this.options.workerSpawnStaggerMs ?? DEFAULT_WORKER_SPAWN_STAGGER_MS)
        : 0;
    for (let i = 0; i < preparedWorkers.length; i++) {
      if (this.stopping) {
        throw new MatchCancelledError('Match stopped during startup');
      }
      if (i > 0 && workerSpawnStaggerMs > 0) {
        await new Promise<void>((resolve) =>
          setTimeout(resolve, workerSpawnStaggerMs),
        );
        if (this.stopping) {
          throw new MatchCancelledError('Match stopped during startup');
        }
      }
      const pw = preparedWorkers[i];
      const workerProc = spawn(
        headlessBin,
        ['--isolation-dir', pw.writeDir, '--nocolor', pw.scriptPath],
        {
          cwd: pw.writeDir,
          stdio: ['ignore', 'pipe', 'pipe'],
        },
      );
      if (workerProc.pid === undefined) {
        throw new Error(`Failed to spawn AI worker ${pw.workerIndex}`);
      }
      const workerChild: TrackedChild = {
        label: `ai-worker-${pw.workerIndex}`,
        isDedicated: false,
        workerIndex: pw.workerIndex,
        proc: workerProc,
        pid: workerProc.pid,
      };
      this.children.push(workerChild);
      this.workerCount += 1;

      const workerLogs: string[] = [];
      const pushWorkerLog = (line: string) => {
        workerLogs.push(line);
        if (workerLogs.length > 40) {
          workerLogs.shift();
        }
      };
      attachLineReader(workerProc.stdout, pushWorkerLog);
      attachLineReader(workerProc.stderr, pushWorkerLog);

      workerProc.once('error', (err) => {
        if (!this.stopping && isStatusActive(this.status)) {
          void this.handleUnexpectedError(
            `AI worker ${pw.workerIndex} error: ${err.message}`,
          );
        }
      });

      workerProc.once('exit', (code, signal) => {
        if (
          this.stopping ||
          !isStatusActive(this.status) ||
          this.customWorkersTerminatedForGameOver
        ) {
          return;
        }

        // When a LIVE match ends (GameOver), spring-headless AI workers exit
        // cleanly with code=0 while humans may still be viewing the end-of-game
        // stats screen for 30-60+ seconds. Do not kill spring-dedicated or mark
        // the match ERROR; let spring-dedicated exit cleanly as STOPPED once all
        // human players leave BAR.
        if (
          code === 0 &&
          signal === null &&
          (this.status === 'LIVE' || this.customGameOver)
        ) {
          this.pushTelemetryLog(
            `AI worker ${pw.workerIndex} exited cleanly (code=0) during LIVE`,
          );
          this.emitTelemetry();
          return;
        }

        const tail = formatWorkerErrorTail(workerLogs);
        void this.handleUnexpectedError(
          `AI worker ${pw.workerIndex} exited unexpectedly (code=${String(code)}, signal=${String(signal)})${tail}`,
        );
      });
    }
  }

  private async spawnCustomWorkersIfNeeded(): Promise<void> {
    if (
      this.customWorkersSpawned ||
      this.customWorkersSpawning ||
      this.stopping ||
      !isStatusActive(this.status) ||
      this.customPreparedWorkers.length === 0 ||
      !this.customHeadlessBin
    ) {
      return;
    }
    this.customWorkersSpawning = true;
    try {
      await this.spawnPreparedWorkers(
        this.customHeadlessBin,
        this.customPreparedWorkers,
      );
      this.customWorkersSpawned = true;
      this.maybeScheduleFixedStartAutoForceStart();
    } finally {
      this.customWorkersSpawning = false;
    }
  }

  async forceStart(): Promise<void> {
    if (this.status !== 'WAITING_FOR_CLIENTS' || !this.workDir) {
      throw new Error('Force start is only available while waiting for clients');
    }
    if (this.mode === 'custom') {
      if (this.customAutoForceStartTimer) {
        clearTimeout(this.customAutoForceStartTimer);
        this.customAutoForceStartTimer = null;
      }
      this.customAutoForceStartSent = true;
      if (this.customPreparedWorkers.length > 0 && !this.customWorkersSpawned) {
        await this.spawnCustomWorkersIfNeeded();
      }
      const sent = this.autohostUdp?.sendCommand('/forcestart') ?? false;
      if (!sent) {
        this.pendingCustomForceStart = true;
      }
      this.pushTelemetryLog(
        sent
          ? 'Host requested Force Start — sent /forcestart to server'
          : 'Host requested Force Start — queued /forcestart for server',
      );
      this.emitTelemetry();
      return;
    }
    const triggerPath = path.join(this.workDir, 'resume.json.forcestart');
    await fs.promises.writeFile(triggerPath, '1\n', 'utf8');
    this.pushTelemetryLog(
      'Host requested Force Start — launching with connected players',
    );
    this.emitTelemetry();
  }

  /**
   * Authorizes a mid-game spectator on a running custom/MOBA dedicated server
   * via AutohostInterface `/adduser <name> <password> 1`.
   */
  addLiveSpectator(
    name: string,
    password: string,
    slotPlayerNum?: number,
  ): boolean {
    if (
      this.mode !== 'custom' ||
      this.stopping ||
      this.status === 'STOPPED' ||
      this.status === 'ERROR' ||
      this.status === 'IDLE'
    ) {
      return false;
    }
    const cleanName = sanitizeScriptPlayerName(name);
    const cleanPasswd = password.replace(/[\s\r\n\0]+/g, '');
    if (!cleanName || !cleanPasswd) {
      return false;
    }
    if (typeof slotPlayerNum === 'number' && Number.isInteger(slotPlayerNum)) {
      this.liveSpectatorSlotByName.set(cleanName, slotPlayerNum);
      this.customPlayerNameToNum.set(cleanName, slotPlayerNum);
    }

    const cmd = `/adduser ${cleanName} ${cleanPasswd} 1`;
    const sent = this.autohostUdp?.sendCommand(cmd) ?? false;
    if (!sent) {
      this.pendingCustomAutohostCommands.push(cmd);
    }
    this.pushTelemetryLog(
      sent
        ? `[Autohost] Authorized live spectator ${cleanName}`
        : `[Autohost] Queued live spectator ${cleanName}`,
    );
    this.emitTelemetry();
    return true;
  }

  async stop(): Promise<void> {
    if (this.stopPromise) {
      return this.stopPromise;
    }
    this.stopPromise = this.performStop();
    try {
      await this.stopPromise;
    } finally {
      this.stopPromise = null;
    }
  }

  private async performStop(): Promise<void> {
    this.stopping = true;
    if (!this.startupSettled && this.startupReject) {
      this.failStartup(new MatchCancelledError('Match stopped during startup'));
    }

    const nextStatus: MatchStatus =
      this.status === 'ERROR' ? 'ERROR' : 'STOPPED';
    await this.finishWithCleanup(
      nextStatus,
      nextStatus === 'STOPPED' ? 'Match stopped' : undefined,
    );
  }

  private async ensureAssets(
    barDataDir: string,
    assetCacheDir: string,
    engineDir: string,
    config: MatchStartOptions,
  ): Promise<void> {
    await withAssetCacheLock(assetCacheDir, async () => {
      if (this.stopping) {
        throw new MatchCancelledError('Match stopped during startup');
      }

      const searchDirs =
        path.resolve(assetCacheDir) === path.resolve(barDataDir)
          ? [barDataDir]
          : [barDataDir, assetCacheDir];
      const mapName = config.mapName?.trim() ?? '';
      const gameType = config.gameType?.trim() ?? '';

      const hasMap =
        !mapName ||
        searchDirs.some((dir) => hasMapAsset(dir, mapName));
      const hasGame = !gameType || hasGameAsset(searchDirs, gameType);
      if (hasMap && hasGame) {
        return;
      }

      const prBin = resolvePrDownloaderBin(
        barDataDir,
        engineDir,
        this.options.prDownloaderBin,
      );
      if (!prBin || !fs.existsSync(prBin)) {
        const missing: string[] = [];
        if (!hasGame) missing.push(`game "${gameType}"`);
        if (!hasMap) missing.push(`map "${mapName}"`);
        throw new Error(
          `Missing required assets (${missing.join(', ')}) and pr-downloader binary was not found at ${prBin ?? '<unknown>'}`,
        );
      }

      await fs.promises.mkdir(assetCacheDir, { recursive: true });
      if (this.stopping) {
        throw new MatchCancelledError('Match stopped during startup');
      }
      const args = ['--filesystem-writepath', assetCacheDir];
      const downloadingParts: string[] = [];
      if (!hasGame) {
        args.push('--download-game', gameType);
        downloadingParts.push(`game ${gameType}`);
      }
      if (!hasMap) {
        args.push('--download-map', mapName);
        downloadingParts.push(`map ${mapName}`);
      }

      if (downloadingParts.length > 0) {
        const detail = `Downloading missing ${downloadingParts.join(' and ')}...`;
        this.pushTelemetryLog(detail);
        this.emitState({
          status: 'WAITING_FOR_CLIENTS',
          detail,
          targetFrame: this.targetFrame,
          telemetry: this.getTelemetry(),
        });
        this.emitTelemetry();
      }

      await new Promise<void>((resolve, reject) => {
        if (this.stopping) {
          reject(new MatchCancelledError('Match stopped during startup'));
          return;
        }
        const proc = spawn(prBin, args, {
          env: buildPrDownloaderEnv(),
          stdio: ['ignore', 'pipe', 'pipe'],
        });
        if (proc.pid === undefined) {
          reject(new Error(`Failed to spawn pr-downloader: ${prBin}`));
          return;
        }

        const tracked: TrackedChild = {
          label: 'pr-downloader',
          isDedicated: false,
          proc,
          pid: proc.pid,
        };
        this.children.push(tracked);

        const output: string[] = [];
        const pushOut = (line: string) => {
          output.push(line);
          if (output.length > 40) {
            output.shift();
          }
          this.pushLog(`[pr-downloader] ${line}`);
        };
        attachLineReader(proc.stdout, pushOut);
        attachLineReader(proc.stderr, pushOut);

        const removeTracked = () => {
          const idx = this.children.indexOf(tracked);
          if (idx !== -1) {
            this.children.splice(idx, 1);
          }
        };

        proc.once('error', (err) => {
          removeTracked();
          reject(new Error(`pr-downloader failed to start: ${err.message}`));
        });

        proc.once('exit', (code, signal) => {
          removeTracked();
          if (this.stopping) {
            reject(new MatchCancelledError('Match stopped during asset download'));
            return;
          }
          if (code === 0) {
            resolve();
            return;
          }
          const detail = output.length > 0 ? `\n${output.join('\n')}` : '';
          reject(
            new Error(
              `pr-downloader failed (code=${String(code)}, signal=${String(signal)})${detail}`,
            ),
          );
        });
      });
    });
  }

  private createWorkerCacheSeedContext(
    barDataDir: string,
    assetCacheDir: string,
  ): { seedArchiveCaches: string[] } {
    const sharedCacheDir = path.join(assetCacheDir, 'cache');

    let seedArchiveCaches = listArchiveCacheFiles(sharedCacheDir);
    if (
      seedArchiveCaches.length === 0 &&
      path.resolve(barDataDir) !== path.resolve(assetCacheDir)
    ) {
      seedArchiveCaches = listArchiveCacheFiles(path.join(barDataDir, 'cache'));
    }
    return { seedArchiveCaches };
  }

  private initializeWorkerBaseDir(
    workDir: string,
    workerIndex: number,
    workerName: string,
    workerPassword: string,
    hostPort: number,
    barDataDir: string,
    assetCacheDir: string,
    engineDir: string,
    seedCtx: { seedArchiveCaches: string[] },
  ): { writeDir: string; scriptPath: string } {
    assertSafeIniToken(workerName, 'worker.name');
    assertSafeIniToken(workerPassword, 'worker.password');

    const writeDir = path.join(workDir, `worker-${workerIndex}`);
    linkIsolationAssets(writeDir, barDataDir, engineDir, assetCacheDir);

    const workerCacheDir = path.join(writeDir, 'cache');
    fs.mkdirSync(path.join(workerCacheDir, 'paths'), { recursive: true });
    for (const archiveCacheSrc of seedCtx.seedArchiveCaches) {
      try {
        fs.copyFileSync(
          archiveCacheSrc,
          path.join(workerCacheDir, path.basename(archiveCacheSrc)),
        );
      } catch {
        // Best-effort pre-seeding; worker can regenerate ArchiveCache if needed
      }
    }

    fs.writeFileSync(
      path.join(writeDir, 'springsettings.cfg'),
      [
        'LuaUI = 1',
        'LogFlush = 1',
        'ShowClock = 0',
        'RecordDemo = 0',
        'HangTimeout = 300',
        'InitialNetworkTimeout = 300',
        'NetworkTimeout = 300',
        'ReconnectTimeout = 300',
        'UseNetMessageSmoothingBuffer = 0',
        'LinkIncomingMaxPacketRate = 4096',
        'LinkIncomingPeakBandwidth = 2097152',
        'LinkIncomingSustainedBandwidth = 2097152',
        'LinkOutgoingBandwidth = 524288',
        'MaximumTransmissionUnit = 0',
        'VSync = 0',
        'MaxParticles = 0',
        'MaxNanoParticles = 0',
        'Shadows = 0',
        'GrassDetail = 0',
        'GroundDecals = 0',
        'Water = 0',
        '',
      ].join('\n'),
      'utf8',
    );

    const scriptPath = path.join(writeDir, 'script.txt');
    fs.writeFileSync(
      scriptPath,
      [
        '[GAME]',
        '{',
        '    HostIP=127.0.0.1;',
        `    HostPort=${hostPort};`,
        '    IsHost=0;',
        `    MyPlayerName=${workerName};`,
        `    MyPasswd=${workerPassword};`,
        '}',
        '',
      ].join('\n'),
      'utf8',
    );

    return { writeDir, scriptPath };
  }

  private prepareCustomWorkerDirectories(
    workDir: string,
    barDataDir: string,
    assetCacheDir: string,
    engineDir: string,
    hostPort: number,
    workers: CustomMatchWorkerSpec[],
    customMutators: CustomMutatorMountSpec[] = [],
    map?: ManagedMap,
  ): Array<{ workerIndex: number; writeDir: string; scriptPath: string }> {
    if (workers.length === 0) {
      return [];
    }
    const seedCtx = this.createWorkerCacheSeedContext(barDataDir, assetCacheDir);
    return workers.map((worker) => {
      const sanitizedName = sanitizeScriptPlayerName(worker.name);
      if (!sanitizedName) {
        throw new Error(
          `Custom worker ${worker.workerIndex} has empty name after sanitization`,
        );
      }
      const { writeDir, scriptPath } = this.initializeWorkerBaseDir(
        workDir,
        worker.workerIndex,
        sanitizedName,
        worker.password,
        hostPort,
        barDataDir,
        assetCacheDir,
        engineDir,
        seedCtx,
      );
      if (map) mountManagedMap(writeDir, map);
      if (customMutators.length > 0) {
        mountCustomMutators(writeDir, barDataDir, assetCacheDir, customMutators);
      }
      return {
        workerIndex: worker.workerIndex,
        writeDir,
        scriptPath,
      };
    });
  }

  private prepareWorkerDirectories(
    workDir: string,
    barDataDir: string,
    assetCacheDir: string,
    engineDir: string,
    widgetSrc: string,
    hostPort: number,
    config: MatchStartOptions,
  ): Array<{ workerIndex: number; writeDir: string; scriptPath: string }> {
    const resumeConfig = config.resumeConfig!;
    const workers = resumeConfig.aiWorkers ?? [];
    if (workers.length === 0) {
      return [];
    }

    const seedCtx = this.createWorkerCacheSeedContext(barDataDir, assetCacheDir);

    const slotByTeam = new Map<
      number,
      { aiShortName?: string; aiVersion?: string }
    >();
    for (const slot of resumeConfig.slots) {
      if (slot.role === 'ai' && slot.teamId !== undefined && !slotByTeam.has(slot.teamId)) {
        slotByTeam.set(slot.teamId, {
          aiShortName: slot.aiShortName,
          aiVersion: slot.aiVersion,
        });
      }
    }

    const prepared: Array<{
      workerIndex: number;
      writeDir: string;
      scriptPath: string;
    }> = [];

    for (const worker of workers) {
      const { writeDir, scriptPath } = this.initializeWorkerBaseDir(
        workDir,
        worker.workerIndex,
        worker.name,
        worker.password,
        hostPort,
        barDataDir,
        assetCacheDir,
        engineDir,
        seedCtx,
      );

      const widgetsDir = path.join(writeDir, 'LuaUI', 'Widgets');
      fs.mkdirSync(widgetsDir, { recursive: true });
      const widgetDst = path.join(widgetsDir, 'within_reason_ai_worker.lua');
      if (!fs.existsSync(widgetDst)) {
        fs.symlinkSync(widgetSrc, widgetDst, 'file');
      }

      const providedAssignments = config.aiWorkerAssignments?.get(
        worker.workerIndex,
      );
      const assignments = (
        providedAssignments ??
        worker.assignedTeams.map((teamId) => {
          const slotMeta = slotByTeam.get(teamId);
          return {
            teamId,
            aiShortName: slotMeta?.aiShortName ?? 'BARb',
            aiVersion: slotMeta?.aiVersion ?? '',
            name: `BARb_${teamId}`,
            options: {},
          };
        })
      ).map((a) => ({
        teamId: a.teamId,
        aiShortName: a.aiShortName,
        aiVersion: a.aiVersion ?? '',
        name: a.name,
        options: a.options ?? {},
      }));

      // CRITICAL Phase 1 contract: LuaUI/barwidgets.lua restricts VFS.RAW to LuaUI/
      const configDir = path.join(writeDir, 'LuaUI', 'Config');
      fs.mkdirSync(configDir, { recursive: true });
      fs.writeFileSync(
        path.join(configDir, 'within_reason_worker.json'),
        JSON.stringify(
          {
            targetFrame: config.targetFrame ?? 0,
            assignments,
          },
          null,
          2,
        ),
        'utf8',
      );

      prepared.push({
        workerIndex: worker.workerIndex,
        writeDir,
        scriptPath,
      });
    }

    return prepared;
  }

  private seedArchiveCacheIntoDir(
    targetDir: string,
    barDataDir: string,
    assetCacheDir: string,
  ): void {
    const seedCtx = this.createWorkerCacheSeedContext(barDataDir, assetCacheDir);
    const targetCacheDir = path.join(targetDir, 'cache');
    fs.mkdirSync(path.join(targetCacheDir, 'paths'), { recursive: true });
    for (const archiveCacheSrc of seedCtx.seedArchiveCaches) {
      try {
        fs.copyFileSync(
          archiveCacheSrc,
          path.join(targetCacheDir, path.basename(archiveCacheSrc)),
        );
      } catch {
        // Best-effort pre-seeding; engine can regenerate ArchiveCache if needed
      }
    }
  }

  private persistArchiveCacheFrom(
    sourceSubdir: string,
    assetCacheDir: string,
  ): void {
    if (!this.workDir || !assetCacheDir) {
      return;
    }
    const sourceCacheDir = path.join(this.workDir, sourceSubdir, 'cache');
    const archiveCacheFiles = listArchiveCacheFiles(sourceCacheDir);
    if (archiveCacheFiles.length === 0) {
      return;
    }
    const sharedCacheDir = path.join(assetCacheDir, 'cache');
    try {
      fs.mkdirSync(sharedCacheDir, { recursive: true });
    } catch {
      return;
    }
    for (const srcPath of archiveCacheFiles) {
      const baseName = path.basename(srcPath);
      const dstPath = path.join(sharedCacheDir, baseName);
      const tmpPath = path.join(
        sharedCacheDir,
        `.${baseName}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      );
      try {
        fs.copyFileSync(srcPath, tmpPath);
        fs.renameSync(tmpPath, dstPath);
      } catch {
        try {
          fs.rmSync(tmpPath, { force: true });
        } catch {
          // Ignore temp file cleanup failure
        }
      }
    }
  }

  private persistWorkerArchiveCache(assetCacheDir: string): void {
    this.persistArchiveCacheFrom('worker-0', assetCacheDir);
  }

  private persistDedicatedArchiveCache(assetCacheDir: string): void {
    this.persistArchiveCacheFrom('server', assetCacheDir);
  }

  private pushLog(line: string): void {
    this.recentLogs.push(redactEngineSecrets(line));
    if (this.recentLogs.length > MAX_RECENT_LOGS) {
      this.recentLogs.shift();
    }
  }

  private resetTelemetry(): void {
    this.connectedPlayerNums.clear();
    this.playerStates.clear();
    this.syncProgress = null;
    this.telemetryLogs = [];
  }

  private pushTelemetryLog(line: string): void {
    const sanitized = sanitizeTelemetryLogLine(line);
    if (!sanitized) {
      return;
    }
    this.telemetryLogs.push(sanitized);
    if (this.telemetryLogs.length > MAX_TELEMETRY_LOGS) {
      this.telemetryLogs.shift();
    }
  }

  private emitTelemetry(): void {
    this.emit('telemetry', this.getTelemetry());
  }

  private resolveStartup(): void {
    if (this.startupSettled) {
      return;
    }
    this.startupSettled = true;
    this.startupResolve?.();
    this.startupResolve = null;
    this.startupReject = null;
  }

  private failStartup(err: Error): void {
    if (this.startupSettled) {
      return;
    }
    this.startupSettled = true;
    this.startupReject?.(err);
    this.startupResolve = null;
    this.startupReject = null;
  }

  private emitState(event: MatchStateEvent): void {
    this.status = event.status;
    this.emit('state', event);
  }

  private handleDedicatedLine(line: string): void {
    const isBarResume = line.includes('[BarResume]');
    const isDownloadLine = line.includes('Downloading missing ');
    if (!isBarResume && !isDownloadLine) {
      return;
    }

    if (isDownloadLine && !isBarResume) {
      this.pushTelemetryLog(line);
      this.emitTelemetry();
      return;
    }

    console.log(line);

    const waitingMatch = line.match(
      /\[BarResume\]\s+STATE=WAITING_FOR_CLIENTS(?:\s+expected=(\d+))?/,
    );
    if (waitingMatch) {
      const expected = waitingMatch[1];
      this.syncProgress = null;
      this.pushTelemetryLog(line);
      const telemetry = this.getTelemetry();
      this.emitState({
        status: 'WAITING_FOR_CLIENTS',
        detail: expected
          ? `Waiting for ${expected} client(s) (expected=${expected})`
          : 'Waiting for clients',
        targetFrame: this.targetFrame,
        telemetry,
      });
      this.emitTelemetry();
      this.resolveStartup();
      return;
    }

    const clientConnectedMatch = line.match(
      /\[BarResume\]\s+CLIENT_CONNECTED\s+player=(\d+)/,
    );
    if (clientConnectedMatch) {
      const playerNum = Number(clientConnectedMatch[1]);
      if (Number.isInteger(playerNum) && playerNum >= 0) {
        this.connectedPlayerNums.add(playerNum);
        this.playerStates.set(playerNum, 'loading');
      }
      this.pushTelemetryLog(line);
      this.emitTelemetry();
      return;
    }

    const clientLoadedMatch = line.match(
      /\[BarResume\]\s+CLIENT_LOADED\s+player=(\d+)/,
    );
    if (clientLoadedMatch) {
      const playerNum = Number(clientLoadedMatch[1]);
      if (Number.isInteger(playerNum) && playerNum >= 0) {
        this.connectedPlayerNums.add(playerNum);
        this.playerStates.set(
          playerNum,
          this.status === 'LIVE' ? 'ingame' : 'loaded',
        );
      }
      this.pushTelemetryLog(line);
      this.emitTelemetry();
      return;
    }

    const clientSyncedMatch = line.match(
      /\[BarResume\]\s+(?:CLIENT_SYNCED\s+player=(\d+)|SYNC_CHECKSUM\s+frame=\d+\s+player=(\d+))/,
    );
    if (clientSyncedMatch) {
      const playerNum = Number(clientSyncedMatch[1] ?? clientSyncedMatch[2]);
      if (Number.isInteger(playerNum) && playerNum >= 0) {
        this.connectedPlayerNums.add(playerNum);
        this.playerStates.set(playerNum, 'synced');
      }
      this.emitTelemetry();
      return;
    }

    const clientDisconnectedMatch = line.match(
      /\[BarResume\]\s+CLIENT_DISCONNECTED\s+player=(\d+)/,
    );
    if (clientDisconnectedMatch) {
      const playerNum = Number(clientDisconnectedMatch[1]);
      if (Number.isInteger(playerNum) && playerNum >= 0) {
        this.connectedPlayerNums.delete(playerNum);
        this.playerStates.set(playerNum, 'disconnected');
      }
      this.pushTelemetryLog(line);
      this.emitTelemetry();
      return;
    }

    const replayingMatch = line.match(
      /\[BarResume\]\s+STATE=REPLAYING_DEMO(?:\s+targetFrame=(\d+))?/,
    );
    if (replayingMatch) {
      if (this.currentAssetCacheDir) {
        this.persistWorkerArchiveCache(this.currentAssetCacheDir);
      }
      const tf = replayingMatch[1] ? Number(replayingMatch[1]) : this.targetFrame;
      this.syncProgress = null;
      for (const playerNum of this.connectedPlayerNums) {
        this.playerStates.set(playerNum, 'catching_up');
      }
      this.pushTelemetryLog(line);
      const telemetry = this.getTelemetry();
      this.emitState({
        status: 'REPLAYING_DEMO',
        detail: `Replaying demo to frame ${tf}`,
        currentFrame: 0,
        targetFrame: tf,
        telemetry,
      });
      this.emitTelemetry();
      return;
    }

    const syncBarrierMatch = line.match(
      /\[BarResume\]\s+STATE=SYNC_BARRIER\s+frame=(\d+)\s+synced=(\d+)\/(\d+)/,
    );
    if (syncBarrierMatch) {
      const frame = Number(syncBarrierMatch[1]);
      const syncedNum = Number(syncBarrierMatch[2]);
      const totalNum = Number(syncBarrierMatch[3]);
      this.syncProgress = {
        frame,
        synced: syncedNum,
        total: totalNum,
      };
      this.pushTelemetryLog(line);
      const telemetry = this.getTelemetry();
      this.emitState({
        status: 'SYNC_BARRIER',
        detail: `Sync barrier at frame ${frame} (${syncedNum}/${totalNum})`,
        currentFrame: frame,
        targetFrame: this.targetFrame,
        telemetry,
      });
      this.emitTelemetry();
      return;
    }

    const aiAttachedOrAlive =
      /\[BarResume\]\s+(?:AI_ATTACHED|AI_ALIVE|AI_SKIPPED_DEAD|FORCE_START|WARNING)\b/.test(line);
    if (aiAttachedOrAlive) {
      this.pushTelemetryLog(line);
      this.emitTelemetry();
      return;
    }

    const liveMatch = line.match(/\[BarResume\]\s+STATE=LIVE(?:\s+frame=(\d+))?/);
    if (liveMatch) {
      if (this.currentAssetCacheDir) {
        this.persistWorkerArchiveCache(this.currentAssetCacheDir);
      }
      this.reportingSession?.markLive();
      const frame = liveMatch[1] ? Number(liveMatch[1]) : this.targetFrame;
      this.syncProgress = null;
      for (const playerNum of this.connectedPlayerNums) {
        this.playerStates.set(playerNum, 'ingame');
      }
      this.pushTelemetryLog(line);
      const telemetry = this.getTelemetry();
      this.emitState({
        status: 'LIVE',
        detail: `Match live at frame ${frame}`,
        currentFrame: frame,
        targetFrame: this.targetFrame,
        telemetry,
      });
      this.emitTelemetry();
      return;
    }

    const liveSyncMatch = line.match(
      /\[BarResume\]\s+LIVE_SYNC\s+frame=(\d+)\s+checksum=(0x[0-9a-fA-F]+)/,
    );
    if (liveSyncMatch && this.status === 'LIVE') {
      const frame = Number(liveSyncMatch[1]);
      this.emitState({
        status: 'LIVE',
        detail: `Match live at frame ${frame}`,
        currentFrame: frame,
        targetFrame: this.targetFrame,
      });
      return;
    }

    const desyncMatch = line.match(/\[BarResume\]\s+DESYNC(?:\s+frame=(\d+))?/);
    if (desyncMatch) {
      const frameStr = desyncMatch[1] ?? 'unknown';
      this.pushTelemetryLog(line);
      this.emitTelemetry();
      void this.handleUnexpectedError(`Desync detected at frame ${frameStr}`);
    }
  }

  private resetCustomState(): void {
    if (this.customAutoForceStartTimer) {
      clearTimeout(this.customAutoForceStartTimer);
      this.customAutoForceStartTimer = null;
    }
    if (this.customQuitFallbackTimer) {
      clearTimeout(this.customQuitFallbackTimer);
      this.customQuitFallbackTimer = null;
    }
    this.customGameOver = false;
    this.creditCampaignVictory = null;
    this.customServerQuit = false;
    this.customWaitingEmitted = false;
    this.customWorkersSpawned = false;
    this.customWorkersSpawning = false;
    this.customWorkersTerminatedForGameOver = false;
    this.customDeferWorkersUntilHumanJoins = false;
    this.pendingCustomForceStart = false;
    this.customStartPosType = null;
    this.customAutoStartRequiredPlayerNums.clear();
    this.customJoinedPlayerNums.clear();
    this.customAutoForceStartSent = false;
    this.customExpectedClients = 0;
    this.customHeadlessBin = null;
    this.customPreparedWorkers = [];
    this.customHumanPlayerNums.clear();
    this.customPlayerNameToNum.clear();
    this.pendingCustomAutohostCommands = [];
    this.liveSpectatorSlotByName.clear();
    this.enginePlayerNumToSlotNum.clear();
    this.dedicatedDir = null;
    this.reportingSession = null;
    this.onMatchArchived = null;
  }

  private markCustomWaitingForClients(logLine: string): void {
    if (this.customWaitingEmitted) {
      return;
    }
    this.customWaitingEmitted = true;
    if (this.currentAssetCacheDir) {
      this.persistDedicatedArchiveCache(this.currentAssetCacheDir);
    }
    this.syncProgress = null;
    this.pushTelemetryLog(logLine);
    const telemetry = this.getTelemetry();
    this.emitState({
      status: 'WAITING_FOR_CLIENTS',
      detail: `Waiting for ${this.customExpectedClients} client(s)`,
      targetFrame: 0,
      telemetry,
    });
    this.emitTelemetry();
    this.resolveStartup();
    this.maybeScheduleFixedStartAutoForceStart();
  }

  private hasAllRequiredPlayersJoined(): boolean {
    if (this.customAutoStartRequiredPlayerNums.size === 0) {
      return false;
    }
    for (const num of this.customAutoStartRequiredPlayerNums) {
      if (!this.customJoinedPlayerNums.has(num)) {
        return false;
      }
    }
    return true;
  }

  private maybeScheduleFixedStartAutoForceStart(): void {
    if (
      this.mode !== 'custom' ||
      this.customStartPosType !== 0 ||
      this.status !== 'WAITING_FOR_CLIENTS' ||
      this.stopping ||
      this.customAutoForceStartSent ||
      this.customAutoForceStartTimer !== null ||
      this.customAutoStartRequiredPlayerNums.size === 0
    ) {
      return;
    }
    if (this.customPreparedWorkers.length > 0 && !this.customWorkersSpawned) {
      return;
    }
    if (!this.hasAllRequiredPlayersJoined()) {
      return;
    }

    const delayMs = Math.max(
      0,
      this.options.autoForceStartDelayMs ?? DEFAULT_AUTO_FORCE_START_DELAY_MS,
    );
    this.customAutoForceStartTimer = setTimeout(() => {
      this.customAutoForceStartTimer = null;
      if (
        this.stopping ||
        this.status !== 'WAITING_FOR_CLIENTS' ||
        this.customAutoForceStartSent ||
        !this.hasAllRequiredPlayersJoined()
      ) {
        return;
      }
      this.customAutoForceStartSent = true;
      const sent = this.autohostUdp?.sendCommand('/forcestart') ?? false;
      if (!sent) {
        this.pendingCustomForceStart = true;
      }
      this.pushTelemetryLog(
        '[Match] All expected players loaded (Fixed start) — sending /forcestart',
      );
      this.emitTelemetry();
    }, delayMs);
  }

  private hasConnectedCustomHumans(): boolean {
    for (const playerNum of this.customHumanPlayerNums) {
      if (this.connectedPlayerNums.has(playerNum)) {
        return true;
      }
    }
    return false;
  }

  private async terminateCustomWorkersForGameOver(): Promise<void> {
    if (this.customWorkersTerminatedForGameOver || this.stopping) {
      return;
    }
    this.customWorkersTerminatedForGameOver = true;
    const graceMs = this.options.stopGraceMs ?? DEFAULT_STOP_GRACE_MS;
    const workers = this.children.filter((c) => !c.isDedicated);
    if (workers.length === 0) {
      return;
    }
    await Promise.all(workers.map((w) => terminateChild(w.proc, graceMs)));
    this.children = this.children.filter((c) => c.isDedicated);
    this.workerCount = 0;
  }

  private handleAutohostEvent(ev: AutohostEvent): void {
    if (this.stopping || this.status === 'ERROR' || this.status === 'STOPPED') {
      return;
    }

    if (this.pendingCustomForceStart && this.autohostUdp?.hasRemoteEndpoint()) {
      this.pendingCustomForceStart = false;
      this.autohostUdp.sendCommand('/forcestart');
    }
    if (
      this.pendingCustomAutohostCommands.length > 0 &&
      this.autohostUdp?.hasRemoteEndpoint()
    ) {
      const queued = this.pendingCustomAutohostCommands;
      this.pendingCustomAutohostCommands = [];
      for (const cmd of queued) {
        this.autohostUdp.sendCommand(cmd);
      }
    }

    switch (ev.type) {
      case 'SERVER_STARTED': {
        this.markCustomWaitingForClients(
          '[Autohost] Server started — waiting for clients',
        );
        return;
      }

      case 'PLAYER_JOINED': {
        const sanitizedJoinName = sanitizeScriptPlayerName(ev.name);
        const mappedLiveSlot =
          this.liveSpectatorSlotByName.get(ev.name) ??
          this.liveSpectatorSlotByName.get(sanitizedJoinName);
        const trackedPlayerNum =
          mappedLiveSlot !== undefined ? mappedLiveSlot : ev.playerNum;
        if (mappedLiveSlot !== undefined) {
          this.enginePlayerNumToSlotNum.set(ev.playerNum, mappedLiveSlot);
        }
        this.connectedPlayerNums.add(trackedPlayerNum);
        this.customJoinedPlayerNums.add(ev.playerNum);
        this.customPlayerNameToNum.set(ev.name, trackedPlayerNum);
        this.customPlayerNameToNum.set(sanitizedJoinName, trackedPlayerNum);
        this.reportingSession?.joined(ev.playerNum, ev.name);
        this.reportingSession?.setPlayerName(ev.playerNum, ev.name);
        if (trackedPlayerNum !== ev.playerNum) {
          this.reportingSession?.setPlayerName(trackedPlayerNum, ev.name);
        }
        if (this.status !== 'LIVE') {
          this.playerStates.set(trackedPlayerNum, 'loading');
        } else {
          this.playerStates.set(trackedPlayerNum, 'ingame');
        }
        this.pushTelemetryLog(
          `[Autohost] Player ${ev.name} (#${trackedPlayerNum}) joined`,
        );
        this.emitTelemetry();

        if (
          this.customDeferWorkersUntilHumanJoins &&
          !this.customWorkersSpawned &&
          (this.customHumanPlayerNums.has(trackedPlayerNum) ||
            this.customHumanPlayerNums.size === 0)
        ) {
          void this.spawnCustomWorkersIfNeeded().catch((err) => {
            void this.handleUnexpectedError(
              err instanceof Error ? err.message : String(err),
            );
          });
        }
        this.maybeScheduleFixedStartAutoForceStart();
        return;
      }

      case 'PLAYER_READY': {
        const trackedPlayerNum =
          this.enginePlayerNumToSlotNum.get(ev.playerNum) ?? ev.playerNum;
        if (ev.state === 1 || ev.state === 2) {
          this.connectedPlayerNums.add(trackedPlayerNum);
          this.playerStates.set(
            trackedPlayerNum,
            this.status === 'LIVE' ? 'ingame' : 'loaded',
          );
          this.pushTelemetryLog(
            `[Autohost] Player #${trackedPlayerNum} ready (state=${ev.state})`,
          );
          this.emitTelemetry();
        } else if (ev.state === 3) {
          if (this.creditCampaignVictory) this.customJoinedPlayerNums.delete(ev.playerNum);
          this.pushTelemetryLog(
            `[Autohost] Player #${trackedPlayerNum} failed to load`,
          );
          this.emitTelemetry();
        }
        return;
      }

      case 'SERVER_STARTPLAYING': {
        if (this.customAutoForceStartTimer) {
          clearTimeout(this.customAutoForceStartTimer);
          this.customAutoForceStartTimer = null;
        }
        this.customAutoForceStartSent = true;
        if (this.currentAssetCacheDir) {
          this.persistWorkerArchiveCache(this.currentAssetCacheDir);
        }
        this.reportingSession?.markLive(ev.demoName);
        this.syncProgress = null;
        for (const playerNum of this.connectedPlayerNums) {
          this.playerStates.set(playerNum, 'ingame');
        }
        this.pushTelemetryLog('[Match] Game started (SERVER_STARTPLAYING)');
        const telemetry = this.getTelemetry();
        this.emitState({
          status: 'LIVE',
          detail: 'Match is live',
          currentFrame: 0,
          targetFrame: 0,
          telemetry,
        });
        this.emitTelemetry();
        return;
      }

      case 'PLAYER_LEFT': {
        this.reportingSession?.departed(ev.playerNum, ev.reason);
        const trackedPlayerNum =
          this.enginePlayerNumToSlotNum.get(ev.playerNum) ?? ev.playerNum;
        this.connectedPlayerNums.delete(trackedPlayerNum);
        this.customJoinedPlayerNums.delete(ev.playerNum);
        if (this.customAutoForceStartTimer) {
          clearTimeout(this.customAutoForceStartTimer);
          this.customAutoForceStartTimer = null;
        }
        this.playerStates.set(trackedPlayerNum, 'disconnected');
        const reasonLabel =
          ev.reason === 0
            ? 'lost'
            : ev.reason === 1
              ? 'left'
              : ev.reason === 2
                ? 'kicked'
                : `reason=${ev.reason}`;
        this.pushTelemetryLog(
          `[Autohost] Player #${trackedPlayerNum} left (${reasonLabel})`,
        );
        this.emitTelemetry();
        if (this.customGameOver && !this.hasConnectedCustomHumans()) {
          void this.terminateCustomWorkersForGameOver();
        }
        return;
      }

      case 'SERVER_GAMEOVER': {
        const firstResult = !this.customGameOver;
        this.customGameOver = true;
        this.reportingSession?.recordGameOver(ev.winningAllyTeams);
        // Record progress before any room refresh. A late archive update or
        // client telemetry packet must never decide who completed a mission.
        if (firstResult && this.status === 'LIVE' && ev.winningAllyTeams.length === 1 &&
            ev.winningAllyTeams[0] === 0 && this.creditCampaignVictory) {
          try {
            this.creditCampaignVictory();
          } catch (err) {
            console.warn('[Campaign] Failed to record victory', err);
          }
        }
        this.pushTelemetryLog('[Match] Game Over');
        this.emitTelemetry();
        this.publishEarlyGameOverSummary();
        if (!this.hasConnectedCustomHumans()) {
          void this.terminateCustomWorkersForGameOver();
        }
        return;
      }

      case 'SERVER_QUIT': {
        this.customServerQuit = true;
        this.pushTelemetryLog('[Autohost] Server quit');
        this.emitTelemetry();
        if (this.startupSettled && !this.stopping && isStatusActive(this.status)) {
          const hasLiveDedicated = this.children.some(
            (c) =>
              c.isDedicated &&
              c.proc.exitCode === null &&
              c.proc.signalCode === null,
          );
          if (!hasLiveDedicated) {
            this.stopping = true;
            void this.finishWithCleanup('STOPPED', 'Match ended cleanly');
          } else if (!this.customQuitFallbackTimer) {
            // Allow spring-dedicated a brief window to finish flushing CDemoRecorder (.sdfz)
            // and exit cleanly on its own before sending SIGTERM.
            this.customQuitFallbackTimer = setTimeout(() => {
              this.customQuitFallbackTimer = null;
              if (!this.stopping && isStatusActive(this.status)) {
                this.stopping = true;
                void this.finishWithCleanup('STOPPED', 'Match ended cleanly');
              }
            }, 2_500);
          }
        }
        return;
      }

      case 'SERVER_MESSAGE': {
        this.pushTelemetryLog(`[Autohost] ${ev.text}`);
        this.emitTelemetry();
        return;
      }

      case 'SERVER_WARNING': {
        this.pushTelemetryLog(`[Autohost Warning] ${ev.text}`);
        this.emitTelemetry();
        return;
      }

      case 'PLAYER_CHAT': {
        this.pushTelemetryLog(`[Chat #${ev.playerNum}] ${ev.text}`);
        this.emitTelemetry();
        const chatResult = this.reportingSession?.handlePlayerChat(
          ev.playerNum,
          ev.text,
        );
        if (chatResult?.accepted && chatResult.confirmation) {
          this.autohostUdp?.sendCommand(chatResult.confirmation);
        }
        return;
      }

      case 'GAME_LUAMSG': {
        const luaResult = this.reportingSession?.handleLuaMsg(
          ev.playerNum,
          ev.data,
        );
        if (
          luaResult?.kind === 'report' &&
          luaResult.accepted &&
          luaResult.confirmation
        ) {
          this.autohostUdp?.sendCommand(luaResult.confirmation);
        } else if (
          luaResult?.kind === 'telemetry' &&
          luaResult.accepted &&
          (luaResult.isTerminalOutcome || this.customGameOver)
        ) {
          this.publishEarlyGameOverSummary();
        }
        return;
      }

      case 'PLAYER_DEFEATED': {
        this.reportingSession?.departed(ev.playerNum);
        this.pushTelemetryLog(`[Autohost] Player #${ev.playerNum} defeated`);
        this.emitTelemetry();
        return;
      }
    }
  }

  private publishEarlyGameOverSummary(): void {
    const session = this.reportingSession;
    const archivedCallback = this.onMatchArchived;
    if (!session || !archivedCallback) {
      return;
    }
    void session
      .publishGameOverSummary()
      .then((summary) => {
        if (!summary || this.reportingSession !== session) {
          return;
        }
        try {
          archivedCallback(summary);
        } catch (cbErr) {
          console.warn(
            `[MatchArchive] Early onMatchArchived callback failed: ${
              cbErr instanceof Error ? cbErr.message : String(cbErr)
            }`,
          );
        }
      })
      .catch((err) => {
        console.warn(
          `[MatchArchive] Early game-over publish failed: ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
      });
  }

  private handleCustomDedicatedLine(line: string): void {
    // The dedicated process can exit with the last infolog block still buffered.
    const desync = parseServerDesync(line);
    if (desync) {
      this.reportingSession?.recordServerDesync(desync);
      return;
    }
    if (line.includes('Downloading missing ')) {
      this.pushTelemetryLog(line);
      this.emitTelemetry();
      return;
    }

    if (/Server started on port\b/i.test(line)) {
      this.markCustomWaitingForClients(line);
      return;
    }

    if (/Connection established\b/i.test(line)) {
      this.pushTelemetryLog(line);
      this.emitTelemetry();
      if (
        this.customDeferWorkersUntilHumanJoins &&
        !this.customWorkersSpawned
      ) {
        void this.spawnCustomWorkersIfNeeded().catch((err) => {
          void this.handleUnexpectedError(
            err instanceof Error ? err.message : String(err),
          );
        });
      }
      return;
    }

    const ingameMatch = line.match(
      /(?:^|\]\s*)([A-Za-z]+)\s+(.+?)\s+finished loading and is now ingame\b/,
    );
    if (ingameMatch) {
      const rawName = ingameMatch[2].trim();
      const playerNum =
        this.customPlayerNameToNum.get(rawName) ??
        this.customPlayerNameToNum.get(sanitizeScriptPlayerName(rawName));
      if (playerNum !== undefined) {
        this.connectedPlayerNums.add(playerNum);
        this.playerStates.set(
          playerNum,
          this.status === 'LIVE' ? 'ingame' : 'loaded',
        );
      }
      this.pushTelemetryLog(line);
      this.emitTelemetry();
    }
  }

  private async handleUnexpectedError(message: string): Promise<void> {
    if (this.stopping || this.status === 'ERROR' || this.status === 'STOPPED') {
      if (this.cleanupPromise) {
        await this.cleanupPromise;
      }
      return;
    }
    this.stopping = true;
    await this.finishWithCleanup('ERROR', message);
  }

  private async finishWithCleanup(
    finalStatus: MatchStatus,
    detailOrError?: string,
  ): Promise<void> {
    if (!this.cleanupPromise) {
      this.cleanupPromise = this.terminateAndCleanup(
        finalStatus,
        detailOrError,
      );
    }
    await this.cleanupPromise;
  }

  private async terminateAndCleanup(
    finalStatus: MatchStatus,
    detailOrError?: string,
  ): Promise<void> {
    if (this.customAutoForceStartTimer) {
      clearTimeout(this.customAutoForceStartTimer);
      this.customAutoForceStartTimer = null;
    }
    if (this.customQuitFallbackTimer) {
      clearTimeout(this.customQuitFallbackTimer);
      this.customQuitFallbackTimer = null;
    }
    if (this.autohostUdp) {
      await this.autohostUdp.close();
      this.autohostUdp = null;
    }

    const graceMs = this.options.stopGraceMs ?? DEFAULT_STOP_GRACE_MS;
    while (this.children.length > 0) {
      const toTerminate = [...this.children];
      this.children = [];
      await Promise.all(
        toTerminate.map((child) => terminateChild(child.proc, graceMs)),
      );
    }
    this.workerCount = 0;

    if (this.workDir && this.currentAssetCacheDir) {
      this.persistWorkerArchiveCache(this.currentAssetCacheDir);
    }
    this.currentAssetCacheDir = null;

    const sessionToFinalize = this.reportingSession;
    const archivedCallback = this.onMatchArchived;
    const dedicatedDirForArchive =
      this.dedicatedDir ?? (this.workDir ? path.join(this.workDir, 'server') : null);
    this.reportingSession = null;
    this.onMatchArchived = null;
    this.dedicatedDir = null;

    if (sessionToFinalize) {
      try {
        let demoPath: string | null = null;
        let infologPath: string | null = null;
        if (dedicatedDirForArchive) {
          demoPath = await resolveMatchDemoPath(
            dedicatedDirForArchive,
            sessionToFinalize.getDemoName(),
          );
          const candidateInfolog = path.join(dedicatedDirForArchive, 'infolog.txt');
          if (fs.existsSync(candidateInfolog)) {
            infologPath = candidateInfolog;
          }
        }
        const summary = await sessionToFinalize.finalize({
          finalStatus,
          detailOrError,
          demoPath,
          infologPath,
        });
        if (summary && archivedCallback) {
          try {
            archivedCallback(summary);
          } catch (cbErr) {
            console.warn(
              `[MatchArchive] onMatchArchived callback failed: ${
                cbErr instanceof Error ? cbErr.message : String(cbErr)
              }`,
            );
          }
        }
      } catch (archiveErr) {
        console.warn(
          `[MatchArchive] Archive finalization failed during cleanup: ${
            archiveErr instanceof Error ? archiveErr.message : String(archiveErr)
          }`,
        );
      }
    }

    if (this.workDir) {
      const dirToRemove = this.workDir;
      this.workDir = null;
      await fs.promises.rm(dirToRemove, { recursive: true, force: true });
    }

    activeRunners.delete(this);
    this.resetCustomState();

    if (finalStatus === 'ERROR' && this.status !== 'ERROR') {
      this.connectedPlayerNums.clear();
      this.syncProgress = null;
      this.pushTelemetryLog(`ERROR: ${detailOrError ?? 'Match failed'}`);
      const telemetry = this.getTelemetry();
      this.emitState({
        status: 'ERROR',
        detail: detailOrError ?? 'Match failed',
        targetFrame: this.targetFrame,
        matchError: detailOrError ?? 'Match failed',
        telemetry,
      });
      this.emitTelemetry();
    } else if (finalStatus === 'STOPPED' && this.status !== 'STOPPED') {
      this.resetTelemetry();
      const telemetry = this.getTelemetry();
      this.emitState({
        status: 'STOPPED',
        detail: detailOrError ?? 'Match stopped',
        targetFrame: this.targetFrame,
        telemetry,
      });
      this.emitTelemetry();
    }

    if (!this.cleanupCompleteEmitted) {
      this.cleanupCompleteEmitted = true;
      this.emit('cleanup_complete');
      this.options.onProcessExit?.();
    }
  }
}

async function terminateChild(
  proc: ChildProcess,
  graceMs: number,
): Promise<void> {
  if (
    proc.pid === undefined ||
    proc.exitCode !== null ||
    proc.signalCode !== null
  ) {
    return;
  }
  const pid = proc.pid;

  await new Promise<void>((resolve) => {
    let settled = false;
    let killTimer: NodeJS.Timeout | null = null;
    let hardTimer: NodeJS.Timeout | null = null;

    const done = () => {
      if (settled) {
        return;
      }
      settled = true;
      if (killTimer) clearTimeout(killTimer);
      if (hardTimer) clearTimeout(hardTimer);
      resolve();
    };

    proc.once('exit', done);

    killTimer = setTimeout(() => {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {
        done();
        return;
      }
      hardTimer = setTimeout(done, SIGKILL_WAIT_MS);
    }, graceMs);

    try {
      process.kill(pid, 'SIGTERM');
    } catch {
      done();
    }
  });
}

interface ActiveRunnerEntry {
  runner: MatchRunner;
  attemptId: string;
  hostPort: number;
  startedAt: number;
  cleanupNotified: boolean;
}

/**
 * Default MatchController implementation backed by MatchRunner.
 */
export function createMatchRunnerController(
  runnerOptions?: MatchRunnerOptions,
): MatchRunnerController {
  const runners = new Map<string, ActiveRunnerEntry>();

  return {
    async startMatch(
      ctx: MatchControllerContext & CustomMatchControllerContextExtension,
    ): Promise<void> {
      const existing = runners.get(ctx.roomId);
      if (existing) {
        await existing.runner.stop();
        if (runners.get(ctx.roomId)?.attemptId === existing.attemptId) {
          runners.delete(ctx.roomId);
        }
      }

      const attemptId = ctx.attemptId ?? randomUUID();
      const hostPort =
        ctx.hostPort ?? ctx.resumeConfig?.hostPort ?? DEFAULT_HOST_PORT;
      const runner = new MatchRunner(runnerOptions);
      const entry: ActiveRunnerEntry = {
        runner,
        attemptId,
        hostPort,
        startedAt: Date.now(),
        cleanupNotified: false,
      };
      runners.set(ctx.roomId, entry);

      const isCurrentAttempt = (): boolean =>
        runners.get(ctx.roomId)?.attemptId === attemptId;

      let suppressNextTelemetry = false;
      const onState = (ev: MatchStateEvent) => {
        if (!isCurrentAttempt()) {
          return;
        }
        if (ev.telemetry !== undefined) {
          suppressNextTelemetry = true;
        }
        ctx.emitStatus(
          ev.status,
          ev.detail,
          ev.currentFrame,
          ev.targetFrame,
          ev.matchError,
          ev.telemetry,
        );
      };
      const onTelemetry = (telemetry: MatchTelemetry) => {
        if (!isCurrentAttempt()) {
          return;
        }
        if (suppressNextTelemetry) {
          suppressNextTelemetry = false;
          return;
        }
        ctx.emitTelemetry?.(telemetry);
      };

      const finalizeEntry = () => {
        runner.off('state', onState);
        runner.off('telemetry', onTelemetry);
        runner.off('cleanup_complete', finalizeEntry);
        if (runners.get(ctx.roomId)?.attemptId === attemptId) {
          runners.delete(ctx.roomId);
        }
        if (!entry.cleanupNotified) {
          entry.cleanupNotified = true;
          ctx.onCleanupComplete?.(ctx.attemptId);
        }
      };

      runner.on('state', onState);
      runner.on('telemetry', onTelemetry);
      runner.once('cleanup_complete', finalizeEntry);

      const guardedOnMatchArchived = ctx.onMatchArchived
        ? (summary: LastCompletedMatchSummary) => {
            if (isCurrentAttempt()) {
              ctx.onMatchArchived?.(summary);
            }
          }
        : undefined;

      try {
        const mode: RoomMode = ctx.mode ?? ctx.roomState.mode ?? 'resume';
        if (mode === 'custom') {
          const customLobby = ctx.roomState.customLobby;
          const engineVersion =
            customLobby?.engineVersion ??
            ctx.roomState.replay?.engineVersion ??
            '';
          const mapName =
            ctx.customScriptInput?.mapName ??
            customLobby?.mapName ??
            ctx.roomState.replay?.mapName;
          const gameType =
            ctx.customScriptInput?.gameType ??
            customLobby?.gameType ??
            ctx.roomState.replay?.gameType;
          await runner.start({
            roomId: ctx.roomId,
            mode: 'custom',
            gameMode: customLobby?.gameMode ?? 'standard',
            engineVersion,
            mapName,
            gameType,
            hostPort,
            customScriptInput: ctx.customScriptInput,
            customWorkers: ctx.customWorkers,
            customHumanPlayerNums: ctx.customHumanPlayerNums,
            customMutatorArchives: ctx.customMutatorArchives,
            deferCustomWorkersUntilHumanJoins:
              ctx.deferCustomWorkersUntilHumanJoins,
            matchArchiveService: runnerOptions?.matchArchiveService,
            archiveMetadata: ctx.archiveMetadata,
            onMatchArchived: guardedOnMatchArchived,
            onCampaignVictory: ctx.onCampaignVictory && (playerNums => {
              if (isCurrentAttempt()) ctx.onCampaignVictory?.(playerNums);
            }),
          });
        } else {
          if (!ctx.roomState.replay) {
            throw new Error('Resume mode requires replay metadata in roomState');
          }
          await runner.start({
            roomId: ctx.roomId,
            mode: 'resume',
            engineVersion: ctx.roomState.replay.engineVersion,
            mapName: ctx.roomState.replay.mapName,
            gameType: ctx.roomState.replay.gameType,
            targetFrame: ctx.targetFrame,
            demoBuffer: ctx.demoBuffer,
            resumeConfig: ctx.resumeConfig,
            aiWorkerAssignments: ctx.aiWorkerAssignments,
            hostPort,
            matchArchiveService: runnerOptions?.matchArchiveService,
            archiveMetadata: ctx.archiveMetadata,
            onMatchArchived: guardedOnMatchArchived,
          });
        }
      } catch (err) {
        if (!(err instanceof MatchCancelledError)) {
          finalizeEntry();
        }
        throw err;
      }
    },

    async stopMatch(roomId: string): Promise<void> {
      const entry = runners.get(roomId);
      if (!entry) {
        return;
      }
      await entry.runner.stop();
      if (runners.get(roomId)?.attemptId === entry.attemptId) {
        runners.delete(roomId);
      }
    },

    async forceStartMatch(roomId: string): Promise<void> {
      const entry = runners.get(roomId);
      if (!entry) {
        throw new Error('No active match runner found for this room');
      }
      await entry.runner.forceStart();
    },

    addLiveSpectator(
      roomId: string,
      name: string,
      password: string,
      slotPlayerNum?: number,
    ): void {
      const entry = runners.get(roomId);
      if (!entry) {
        return;
      }
      entry.runner.addLiveSpectator(name, password, slotPlayerNum);
    },

    getRuntimeInfo(roomId: string): MatchRuntimeInfo | null {
      const entry = runners.get(roomId);
      if (!entry) {
        return null;
      }
      return {
        assignedPort: entry.hostPort,
        startedAt: entry.startedAt,
        processCount: entry.runner.getActiveProcessCount(),
      };
    },

    async stopAllMatches(): Promise<void> {
      const entries = [...runners.entries()];
      await Promise.all(
        entries.map(async ([roomId, entry]) => {
          await entry.runner.stop();
          if (runners.get(roomId)?.attemptId === entry.attemptId) {
            runners.delete(roomId);
          }
        }),
      );
    },
  };
}
