import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { MatchArchiveMeta } from '@within-reason/shared';

const MATCH_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{1,127}$/;

export function sanitizeMatchId(matchId: string): string | null {
  if (typeof matchId !== 'string') {
    return null;
  }
  if (
    matchId.includes('\0') ||
    matchId.includes('/') ||
    matchId.includes('\\') ||
    matchId.includes('..')
  ) {
    return null;
  }
  if (!MATCH_ID_RE.test(matchId)) {
    return null;
  }
  return matchId;
}

export function assertPathInside(parentDir: string, targetPath: string): string {
  const resolvedParent = path.resolve(parentDir);
  const resolvedTarget = path.resolve(targetPath);
  if (!resolvedTarget.startsWith(resolvedParent + path.sep)) {
    throw new Error(`Path escapes archive directory: ${resolvedTarget}`);
  }
  return resolvedTarget;
}

export async function writeFileAtomic(
  filePath: string,
  content: string | Buffer,
): Promise<void> {
  const dir = path.dirname(filePath);
  await fs.promises.mkdir(dir, { recursive: true });
  const tmpPath = path.join(
    dir,
    `.${path.basename(filePath)}.tmp.${process.pid}.${crypto.randomBytes(6).toString('hex')}`,
  );
  try {
    await fs.promises.writeFile(tmpPath, content, { mode: 0o600, flag: 'wx' });
    await fs.promises.rename(tmpPath, filePath);
  } catch (err) {
    await fs.promises.rm(tmpPath, { force: true }).catch(() => undefined);
    throw err;
  }
}

export async function statFileOrNull(filePath: string): Promise<fs.Stats | null> {
  try {
    const stat = await fs.promises.stat(filePath);
    return stat.isFile() ? stat : null;
  } catch {
    return null;
  }
}

async function payloadSize(dirPath: string): Promise<number> {
  let entries: fs.Dirent[];
  try {
    entries = await fs.promises.readdir(dirPath, { withFileTypes: true });
  } catch {
    return 0;
  }
  let total = 0;
  for (const entry of entries) {
    if (entry.name === 'meta.json') continue;
    if (!entry.isFile() || entry.name.includes('.tmp.')) {
      continue;
    }
    const st = await statFileOrNull(path.join(dirPath, entry.name));
    if (st) {
      total += st.size;
    }
  }
  return total;
}

export function compareTimestampAsc(aIso: string, bIso: string): number {
  const aMs = Date.parse(aIso);
  const bMs = Date.parse(bIso);
  if (Number.isFinite(aMs) && Number.isFinite(bMs) && aMs !== bMs) {
    return aMs - bMs;
  }
  return aIso < bIso ? -1 : aIso > bIso ? 1 : 0;
}

function isValidMetaShape(obj: unknown, expectedMatchId: string): obj is MatchArchiveMeta {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    return false;
  }
  const m = obj as Record<string, unknown>;
  return (
    m.matchId === expectedMatchId &&
    typeof m.roomId === 'string' &&
    typeof m.startedAt === 'string' &&
    typeof m.gameMode === 'string' &&
    typeof m.mapName === 'string' &&
    typeof m.pinned === 'boolean' &&
    typeof m.outcome === 'object' &&
    m.outcome !== null
  );
}

// Keep startup reads bounded even when thousands of matches are retained.
const REBUILD_BATCH_SIZE = 8;

async function readMatch(root: string, matchId: string): Promise<MatchArchiveMeta | undefined> {
  const dir = path.join(root, matchId);
  const file = path.join(dir, 'meta.json');
  try {
    const stat = await fs.promises.lstat(file);
    if (!stat.isFile()) return;
    const meta: unknown = JSON.parse(await fs.promises.readFile(file, 'utf8'));
    if (!isValidMetaShape(meta, matchId)) return;
    meta.totalBytes = stat.size + await payloadSize(dir);
    return meta;
  } catch (error) {
    // A missing or corrupt metadata file doesn't invalidate its neighbours.
    if (!(error instanceof SyntaxError) && (error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}

// All calls run under MatchArchiveService's write queue. Each match owns its
// durable metadata. index.json is a compatibility snapshot and may lag live
// telemetry or an interrupted write, so always rebuild from the match folders.
export class ArchiveIndex {
  readonly matches: Record<string, MatchArchiveMeta> = Object.create(null);

  private constructor(private readonly root: string) {}

  static async load(root: string): Promise<ArchiveIndex> {
    await fs.promises.mkdir(root, { recursive: true });
    const index = new ArchiveIndex(root);
    const entries = (await fs.promises.readdir(root, { withFileTypes: true }))
      .filter(entry => entry.isDirectory() && sanitizeMatchId(entry.name));
    for (let i = 0; i < entries.length; i += REBUILD_BATCH_SIZE) {
      const batch = entries.slice(i, i + REBUILD_BATCH_SIZE);
      const matches = await Promise.all(batch.map(entry => readMatch(root, entry.name)));
      for (const meta of matches) {
        if (meta) index.matches[meta.matchId] = meta;
      }
    }
    await index.checkpoint();
    return index;
  }

  checkpoint() {
    const snapshot = { version: 1, matches: this.matches };
    return writeFileAtomic(path.join(this.root, 'index.json'), JSON.stringify(snapshot, null, 2));
  }

  async saveMeta(dir: string, meta: MatchArchiveMeta, checkpoint = true) {
    // Include the metadata's own size. Only its byte-count digits can change
    // between iterations, so resolve them in memory before one atomic write.
    const payloadBytes = await payloadSize(dir);
    let json = JSON.stringify(meta, null, 2);
    while (meta.totalBytes !== payloadBytes + Buffer.byteLength(json)) {
      meta.totalBytes = payloadBytes + Buffer.byteLength(json);
      json = JSON.stringify(meta, null, 2);
    }
    await writeFileAtomic(path.join(dir, 'meta.json'), json);
    this.matches[meta.matchId] = meta;
    if (checkpoint) await this.checkpoint();
    return structuredClone(meta);
  }

  evictionCandidates(recording: ReadonlySet<string>, pendingMasks: ReadonlySet<string>) {
    return Object.values(this.matches)
      .filter(m => !m.pinned && !recording.has(m.matchId) && !pendingMasks.has(m.matchId))
      .sort((a, b) => {
        // Interrupted games left by a previous process come last.
        const interrupted = Number(a.outcome.status === 'in_progress') - Number(b.outcome.status === 'in_progress');
        return interrupted || compareTimestampAsc(a.startedAt, b.startedAt) ||
          (a.matchId < b.matchId ? -1 : a.matchId > b.matchId ? 1 : 0);
      });
  }
}
