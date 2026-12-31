import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { MutatorArchiveSpec } from '@within-reason/shared';

export interface BuiltMutatorArchive {
  missingQuickStartConfig?: boolean;
  version?: string;
  spec: MutatorArchiveSpec;
  archivePath: string;
  /** For tools that need bytes. Downloads and engine mounts use archivePath directly. */
  readonly buffer: Buffer;
}

interface BuildIdentity {
  id: string;
  name: string;
  version: string;
  baseGameType: string;
  cacheKey: string;
  missingQuickStartConfig: boolean;
}

interface CachedBuild extends BuildIdentity {
  sha256: string;
  archivePath: string;
}

interface CacheFile {
  bytes: number;
  // On restart we can budget old files but must recompose to verify the inputs.
  build?: CachedBuild;
}

const DEFAULT_CACHE_BYTES = 512 * 1024 * 1024;
const DEFAULT_CACHE_ENTRIES = 256;
const MANAGED_ARCHIVE = /^[a-zA-Z0-9_-]+-[a-f0-9]{64}\.sdz$/;

function archiveForRoom(build: CachedBuild, roomId: string): BuiltMutatorArchive {
  const { id, name, version, sha256, missingQuickStartConfig, archivePath } = build;
  return {
    spec: {
      id, name, sha256,
      fileName: `${id}_${sha256.slice(0, 12)}.sdz`,
      downloadUrl: `/api/rooms/${encodeURIComponent(roomId)}/mutators/${encodeURIComponent(id)}.sdz`,
      gameType: `${name} ${version}`,
    },
    missingQuickStartConfig,
    version,
    archivePath,
    get buffer() { return fs.readFileSync(archivePath); },
  };
}

/** A single least-recently-used index for every lookup path. No archive bytes
 * live in the index or in the room pins. A running server owns its cache dir. */
export class ArchiveCache {
  private readonly directory: string;
  private readonly files = new Map<string, CacheFile>();
  private readonly pinned = new Map<string, Map<string, CachedBuild>>();
  private totalBytes = 0;
  private inventoried = false;
  private batches = 0;
  private pruneWarning = false;

  constructor(
    cacheDir: string,
    private readonly maxBytes = DEFAULT_CACHE_BYTES,
    private readonly maxEntries = DEFAULT_CACHE_ENTRIES,
  ) {
    this.directory = path.join(cacheDir, 'mutators-built');
    if (![maxBytes, maxEntries].every(n => Number.isSafeInteger(n) && n > 0)) {
      throw new Error('Archive cache limits must be positive integers');
    }
  }

  private inventory(): void {
    fs.mkdirSync(this.directory, { recursive: true });
    const owned = fs.readdirSync(this.directory, { withFileTypes: true })
      .filter(entry => entry.isFile() && MANAGED_ARCHIVE.test(entry.name))
      .map(entry => {
        const file = path.join(this.directory, entry.name);
        return { file, stat: fs.statSync(file) };
      });
    for (const { file, stat } of owned.sort((a, b) => a.stat.mtimeMs - b.stat.mtimeMs)) {
      this.files.set(file, { bytes: stat.size });
      this.totalBytes += stat.size;
    }
    this.inventoried = true;
  }

  store(identity: BuildIdentity, buffer: Buffer, roomId: string): BuiltMutatorArchive {
    if (!this.inventoried) this.inventory();
    const sha256 = createHash('sha256').update(buffer).digest('hex');
    const archivePath = path.join(this.directory, `${identity.id}-${sha256}.sdz`);
    const tmpPath = path.join(this.directory, `.${randomUUID()}.tmp`);
    try {
      fs.writeFileSync(tmpPath, buffer);
      fs.renameSync(tmpPath, archivePath);
    } finally {
      fs.rmSync(tmpPath, { force: true });
    }
    const build = { ...identity, archivePath, sha256 };
    this.forget(archivePath);
    this.files.set(archivePath, { bytes: buffer.length, build });
    this.totalBytes += buffer.length;
    // Even an oversized result must remain available to its immediate caller.
    this.trim(archivePath);
    return archiveForRoom(build, roomId);
  }

  private forget(file: string): void {
    this.totalBytes -= this.files.get(file)?.bytes ?? 0;
    this.files.delete(file);
  }

  private trim(current?: string): void {
    if (this.batches) return;
    if (this.files.size <= this.maxEntries && this.totalBytes <= this.maxBytes) return;
    const protectedPaths = new Set<string>();
    for (const archives of this.pinned.values()) {
      for (const build of archives.values()) protectedPaths.add(build.archivePath);
    }
    let pruneFailed = false;
    for (const file of this.files.keys()) {
      if (this.files.size <= this.maxEntries && this.totalBytes <= this.maxBytes) break;
      if (file === current || protectedPaths.has(file)) continue;
      try {
        fs.rmSync(file, { force: true });
        this.forget(file);
      } catch {
        // An open download can temporarily prevent deletion on Windows.
        // Keep counting the file and retry on the next trim. A failed
        // eviction must never abort a launch or interrupt room cleanup.
        pruneFailed = true;
      }
    }
    if (pruneFailed && !this.pruneWarning) {
      console.warn('[MutatorService] Could not evict a cached archive. Will retry on the next cleanup.');
    }
    this.pruneWarning = pruneFailed;
  }

  private lookup(roomId: string, matches: (build: CachedBuild) => boolean): BuiltMutatorArchive | null {
    // Prefer the most recent version when an ID has more than one base game.
    for (const [file, entry] of [...this.files].reverse()) {
      if (!entry.build || !matches(entry.build)) continue;
      if (!fs.existsSync(file)) {
        this.forget(file);
        continue;
      }
      this.files.delete(file);
      this.files.set(file, entry);
      return archiveForRoom(entry.build, roomId);
    }
    return null;
  }

  getBuild(cacheKey: string, roomId: string): BuiltMutatorArchive | null {
    // The game package may finish downloading while the room is open.
    return this.lookup(roomId, b => b.cacheKey === cacheKey && !b.missingQuickStartConfig);
  }

  getById(
    id: string,
    roomId: string,
    match: { baseGameType?: string; sha256?: string } = {},
  ): BuiltMutatorArchive | null {
    return this.lookup(roomId, b =>
      b.id === id &&
      (match.baseGameType === undefined || b.baseGameType === match.baseGameType) &&
      (match.sha256 === undefined || b.sha256 === match.sha256),
    );
  }

  /** Composition is synchronous. Keep all candidates until the complete
   * selection is pinned, even when their combined size exceeds the budget. */
  buildAndPinRoomArchives(roomId: string, build: () => BuiltMutatorArchive[]): BuiltMutatorArchive[] {
    this.batches++;
    try {
      const archives = build();
      this.pinRoomArchives(roomId, archives);
      return archives;
    } finally {
      this.batches--;
      this.trim();
    }
  }

  pinRoomArchives(roomId: string, archives: readonly BuiltMutatorArchive[]): void {
    // Validate the entire replacement before releasing any old pins.
    const next = new Map<string, CachedBuild>();
    for (const archive of archives) {
      const build = this.files.get(archive.archivePath)?.build;
      if (!build || build.sha256 !== archive.spec.sha256 || build.id !== archive.spec.id ||
          !fs.existsSync(build.archivePath)) {
        throw new Error(`Mutator archive unavailable: ${archive.spec.id}`);
      }
      if (next.has(build.id) && next.get(build.id)?.sha256 !== build.sha256) {
        throw new Error(`Conflicting mutator archive versions: ${build.id}`);
      }
      next.set(build.id, build);
    }
    if (next.size) this.pinned.set(roomId, next);
    else this.pinned.delete(roomId);
    this.trim();
  }

  restorePins(roomId: string, specs: readonly MutatorArchiveSpec[]) {
    if (!this.inventoried) this.inventory();
    const pins = new Map<string, CachedBuild>();
    for (const spec of specs) {
      const archivePath = path.join(this.directory, spec.id + '-' + spec.sha256 + '.sdz');
      if (!this.files.has(archivePath) ||
          createHash('sha256').update(fs.readFileSync(archivePath)).digest('hex') !== spec.sha256) {
        throw new Error('Pinned game content missing or changed');
      }
      pins.set(spec.id, { id: spec.id, name: spec.name, version: spec.gameType.slice(spec.name.length + 1),
        baseGameType: '', cacheKey: '', missingQuickStartConfig: false, sha256: spec.sha256, archivePath });
    }
    this.pinned.set(roomId, pins);
  }

  getPinnedArchive(roomId: string, id: string): BuiltMutatorArchive | undefined {
    const build = this.pinned.get(roomId)?.get(id);
    return build && fs.existsSync(build.archivePath) ? archiveForRoom(build, roomId) : undefined;
  }
}
