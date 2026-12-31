import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { PIER_MAP, type CustomGameMode, type ResumeConfigJson } from '@within-reason/shared';
import { type AIWorkerTeamAssignment, lastTollMap } from '../rooms/roomManager.js';
import { findRepoRoot, matchingMapArchive } from './matchAssets.js';
import { sanitizeScriptPlayerName } from './scriptGenerator.js';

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

export interface PreparedWorker {
  workerIndex: number;
  writeDir: string;
  scriptPath: string;
}

const READONLY_BAR_DIRS = ['maps', 'packages', 'pool', 'rapid', 'games'] as const;
const ENGINE_ASSET_NAMES = [
  'AI',
  'base',
  'fonts',
  'luaui.lua',
  'cmdcolors.txt',
  'ctrlpanel.txt',
] as const;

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
  mapName?: string,
): void {
  fs.mkdirSync(writeDir, { recursive: true });
  const hasDistinctCache =
    Boolean(assetCacheDir) && path.resolve(assetCacheDir!) !== path.resolve(barDataDir);

  for (const subdir of READONLY_BAR_DIRS) {
    const barSub = path.join(barDataDir, subdir);
    const cacheSub = hasDistinctCache ? path.join(assetCacheDir!, subdir) : null;
    const dstSub = path.join(writeDir, subdir);

    if (subdir === 'maps') {
      // Keep large preloaded catalogues out of per-game Recoil scans. Use
      // actual directory entries only, never join a user-supplied path.
      if (assetCacheDir && mapName && fs.existsSync(path.join(assetCacheDir, '.preload-live-maps'))) {
        const archive = matchingMapArchive(assetCacheDir, mapName);
        if (archive) {
          fs.mkdirSync(dstSub, { recursive: true });
          symlinkIfExists(path.join(assetCacheDir, 'maps', archive), path.join(dstSub, archive));
          continue;
        }
      }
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

function writeServerSpringSettings(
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

interface MatchIsolation {
  workDir: string;
  barDataDir: string;
  assetCacheDir: string;
  engineDir: string;
  map?: ManagedMap;
  mapName?: string;
  mutators?: CustomMutatorMountSpec[];
}

function archiveCacheSeeds({ barDataDir, assetCacheDir }: MatchIsolation): string[] {
  const sharedCacheDir = path.join(assetCacheDir, 'cache');

  let seedArchiveCaches = listArchiveCacheFiles(sharedCacheDir);
  if (
    seedArchiveCaches.length === 0 &&
    path.resolve(barDataDir) !== path.resolve(assetCacheDir)
  ) {
    seedArchiveCaches = listArchiveCacheFiles(path.join(barDataDir, 'cache'));
  }
  return seedArchiveCaches;
}

// Dedicated and headless processes must mount the same map and game archives.
function prepareDirectory(
  isolation: MatchIsolation,
  subdir: string,
  seeds: string[],
): string {
  const { workDir, barDataDir, engineDir, assetCacheDir, map, mutators } = isolation;
  const writeDir = path.join(workDir, subdir);
  linkIsolationAssets(writeDir, barDataDir, engineDir, assetCacheDir, isolation.mapName);
  seedArchiveCacheIntoDir(writeDir, seeds);
  if (map) mountManagedMap(writeDir, map);
  if (mutators?.length) mountCustomMutators(writeDir, barDataDir, assetCacheDir, mutators);
  return writeDir;
}

function initializeWorkerBaseDir(
  isolation: MatchIsolation,
  workerIndex: number,
  workerName: string,
  workerPassword: string,
  hostPort: number,
  seeds: string[],
): PreparedWorker {
  assertSafeIniToken(workerName, 'worker.name');
  assertSafeIniToken(workerPassword, 'worker.password');

  const writeDir = prepareDirectory(isolation, `worker-${workerIndex}`, seeds);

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

  return { workerIndex, writeDir, scriptPath };
}

export function prepareCustomWorkerDirectories(
  isolation: MatchIsolation,
  hostPort: number,
  workers: CustomMatchWorkerSpec[],
): PreparedWorker[] {
  if (workers.length === 0) return [];
  const seeds = archiveCacheSeeds(isolation);
  return workers.map((worker) => {
    const sanitizedName = sanitizeScriptPlayerName(worker.name);
    if (!sanitizedName) {
      throw new Error(
        `Custom worker ${worker.workerIndex} has empty name after sanitization`,
      );
    }
    return initializeWorkerBaseDir(
      isolation, worker.workerIndex, sanitizedName, worker.password, hostPort, seeds,
    );
  });
}

export function prepareResumeWorkerDirectories(
  isolation: MatchIsolation,
  hostPort: number,
  widgetSrc: string,
  resumeConfig: ResumeConfigJson,
  targetFrame: number,
  aiWorkerAssignments?: ReadonlyMap<number, AIWorkerTeamAssignment[]>,
): PreparedWorker[] {
  const workers = resumeConfig.aiWorkers ?? [];
  if (workers.length === 0) return [];
  const seeds = archiveCacheSeeds(isolation);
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

  return workers.map(worker => {
    const prepared = initializeWorkerBaseDir(
      isolation, worker.workerIndex, worker.name, worker.password, hostPort, seeds,
    );
    const { writeDir } = prepared;
    const widgetsDir = path.join(writeDir, 'LuaUI', 'Widgets');
    fs.mkdirSync(widgetsDir, { recursive: true });
    const widgetDst = path.join(widgetsDir, 'within_reason_ai_worker.lua');
    if (!fs.existsSync(widgetDst)) {
      fs.symlinkSync(widgetSrc, widgetDst, 'file');
    }

    const providedAssignments = aiWorkerAssignments?.get(worker.workerIndex);
    const assignments = (
      providedAssignments ??
      worker.assignedTeams.map((teamId) => {
        const slotMeta = slotByTeam.get(teamId);
        return {
          teamId,
          aiShortName: slotMeta?.aiShortName ?? 'BARb',
          aiVersion: slotMeta?.aiVersion ?? '',
          name: `BARb_${teamId}`,
        };
      })
    ).map((a) => ({
      teamId: a.teamId,
      aiShortName: a.aiShortName,
      aiVersion: a.aiVersion ?? '',
      name: a.name,
    }));

    // CRITICAL Phase 1 contract: LuaUI/barwidgets.lua restricts VFS.RAW to LuaUI/
    const configDir = path.join(writeDir, 'LuaUI', 'Config');
    fs.mkdirSync(configDir, { recursive: true });
    fs.writeFileSync(
      path.join(configDir, 'within_reason_worker.json'),
      JSON.stringify(
        {
          targetFrame,
          assignments,
        },
        null,
        2,
      ),
      'utf8',
    );

    return prepared;
  });
}

function seedArchiveCacheIntoDir(targetDir: string, caches: string[]): void {
  const targetCacheDir = path.join(targetDir, 'cache');
  fs.mkdirSync(path.join(targetCacheDir, 'paths'), { recursive: true });
  for (const archiveCacheSrc of caches) {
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

export function prepareDedicatedDirectory(
  isolation: MatchIsolation,
  autohostPort?: number,
): string {
  const dedicatedDir = prepareDirectory(isolation, 'server', archiveCacheSeeds(isolation));
  writeServerSpringSettings(
    dedicatedDir,
    autohostPort === undefined ? undefined : { ip: '127.0.0.1', port: autohostPort },
  );
  return dedicatedDir;
}

export function persistArchiveCacheFrom(
  workDir: string,
  sourceSubdir: 'worker-0' | 'server',
  assetCacheDir: string,
): void {
  const sourceCacheDir = path.join(workDir, sourceSubdir, 'cache');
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
