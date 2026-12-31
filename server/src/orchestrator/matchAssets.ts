import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { MatchCancelledError, type MatchProcesses } from './matchProcesses.js';

const BAR_PRD_HTTP_SEARCH_URL = 'https://files-cdn.beyondallreason.dev/find';
const BAR_PRD_RAPID_USE_STREAMER = 'false';
const BAR_PRD_RAPID_REPO_MASTER = 'https://repos-cdn.beyondallreason.dev/repos.gz';

const assetDownloadLocks = new Map<string, Promise<void>>();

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

export function resolveDefaultAssetCacheDir(): string {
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

export function matchingMapArchive(dir: string, mapName: string): string | undefined {
  if (!dir.trim() || !mapName.trim()) {
    return undefined;
  }
  const wantNorm = normalizeAssetName(mapName);
  const catalogueStem = wantNorm.replaceAll("'", '_');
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
        if (stem === mapName || normalizeAssetName(stem) === wantNorm || stem.toLowerCase() === catalogueStem) {
          return entry.name;
        }
      }
    } catch {
      // Ignore unreadable maps dir
    }
  }
  return undefined;
}

function hasMapAsset(dir: string, mapName: string): boolean {
  if (!dir.trim() || !mapName.trim()) return false;
  if (matchingMapArchive(dir, mapName)) return true;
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

interface AssetRequest {
  barDataDir: string;
  assetCacheDir: string;
  engineDir: string;
  prDownloaderBin?: string;
  mapName?: string;
  gameType?: string;
  processes: MatchProcesses;
  isStopping: () => boolean;
  onDownload: (detail: string) => void;
  onLog: (line: string) => void;
}

export async function ensureMatchAssets(request: AssetRequest): Promise<void> {
  const { barDataDir, assetCacheDir, engineDir, isStopping } = request;
  await withAssetCacheLock(assetCacheDir, async () => {
    if (isStopping()) {
      throw new MatchCancelledError('Match stopped during startup');
    }

    const searchDirs =
      path.resolve(assetCacheDir) === path.resolve(barDataDir)
        ? [barDataDir]
        : [barDataDir, assetCacheDir];
    const mapName = request.mapName?.trim() ?? '';
    const gameType = request.gameType?.trim() ?? '';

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
      request.prDownloaderBin,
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
    if (isStopping()) {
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

    request.onDownload(`Downloading missing ${downloadingParts.join(' and ')}...`);
    if (isStopping()) throw new MatchCancelledError();

    const output: string[] = [];
    const child = await request.processes.launch({
      role: 'downloader',
      label: 'pr-downloader',
      binary: prBin,
      args,
      env: buildPrDownloaderEnv(),
      onLine(line) {
        output.push(line);
        if (output.length > 40) output.shift();
        request.onLog(`[pr-downloader] ${line}`);
      },
    });
    const [code, signal] = await once(child, 'close');
    if (isStopping()) throw new MatchCancelledError('Match stopped during asset download');
    if (code !== 0) {
      const detail = output.length > 0 ? `\n${output.join('\n')}` : '';
      throw new Error(`pr-downloader failed (code=${code}, signal=${signal})${detail}`);
    }
  });
}
