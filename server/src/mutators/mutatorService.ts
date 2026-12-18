import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type {
  BarMutatorCatalogEntry,
  BarMutatorUnitSummary,
  MutatorArchiveSpec,
} from '@bar-resume/shared';

import { findRepoRoot } from '../orchestrator/matchRunner.js';
import { buildDeterministicZip, type ZipEntryInput } from './zipBuilder.js';

export interface BuiltMutatorArchive {
  spec: MutatorArchiveSpec;
  archivePath: string;
  buffer: Buffer;
}

export interface MutatorServiceOptions {
  mutatorsDirs?: string[];
  cacheDir?: string;
}

interface DiscoveredPack {
  id: string;
  name: string;
  shortName: string;
  version: string;
  mutator: string;
  description: string;
  units: BarMutatorUnitSummary[];
  dir: string;
}

interface CachedBuildEntry {
  id: string;
  name: string;
  fileName: string;
  sha256: string;
  gameType: string;
  archivePath: string;
  buffer: Buffer;
}

const PACK_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
// Reject ASCII control characters, TDF delimiters, and Lua string quotes/escapes.
const UNSAFE_PACK_FIELD_RE = /[\x00-\x1f\x7f{};"'\\]/;
const CONTROL_CHAR_RE = /[\x00-\x1f\x7f]/;

function resolveDefaultAssetCacheDir(): string {
  if (process.env.BAR_RESUME_CACHE_DIR?.trim()) {
    return process.env.BAR_RESUME_CACHE_DIR.trim();
  }
  return path.join(os.homedir(), '.bar-resume', 'data');
}

function escapeLuaString(value: string): string {
  let out = '';
  for (let i = 0; i < value.length; i++) {
    const ch = value[i];
    const code = value.charCodeAt(i);
    if (ch === '\\') {
      out += '\\\\';
    } else if (ch === '"') {
      out += '\\"';
    } else if (ch === '\n') {
      out += '\\n';
    } else if (ch === '\r') {
      out += '\\r';
    } else if (ch === '\t') {
      out += '\\t';
    } else if (code < 0x20 || code === 0x7f) {
      out += `\\${String(code).padStart(3, '0')}`;
    } else {
      out += ch;
    }
  }
  return out;
}

function isValidSafeTextField(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.trim().length > 0 &&
    !UNSAFE_PACK_FIELD_RE.test(value)
  );
}

function parseUnitSummary(raw: unknown): BarMutatorUnitSummary | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  if (
    typeof obj.id !== 'string' ||
    !obj.id.trim() ||
    typeof obj.name !== 'string' ||
    !obj.name.trim() ||
    (obj.kind !== 'unit' && obj.kind !== 'building') ||
    typeof obj.description !== 'string'
  ) {
    return null;
  }
  return {
    id: obj.id,
    name: obj.name,
    kind: obj.kind,
    description: obj.description,
  };
}

function parsePackManifest(packDir: string): DiscoveredPack | null {
  const manifestPath = path.join(packDir, 'pack.json');
  if (!fs.existsSync(manifestPath)) {
    return null;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  } catch {
    return null;
  }

  if (!parsed || typeof parsed !== 'object') {
    return null;
  }
  const obj = parsed as Record<string, unknown>;

  if (typeof obj.id !== 'string' || !PACK_ID_RE.test(obj.id)) {
    return null;
  }
  if (
    !isValidSafeTextField(obj.name) ||
    !isValidSafeTextField(obj.shortName) ||
    !isValidSafeTextField(obj.version) ||
    !isValidSafeTextField(obj.mutator)
  ) {
    return null;
  }
  if (typeof obj.description !== 'string' || !Array.isArray(obj.units)) {
    return null;
  }

  const units: BarMutatorUnitSummary[] = [];
  for (const rawUnit of obj.units) {
    const unit = parseUnitSummary(rawUnit);
    if (!unit) {
      return null;
    }
    units.push(unit);
  }

  return {
    id: obj.id,
    name: obj.name,
    shortName: obj.shortName,
    version: obj.version,
    mutator: obj.mutator,
    description: obj.description,
    units,
    dir: packDir,
  };
}

function collectPackFiles(packDir: string): ZipEntryInput[] {
  const entries: ZipEntryInput[] = [];

  const walk = (currentDir: string, relPrefix: string): void => {
    const dirEntries = fs.readdirSync(currentDir, { withFileTypes: true });
    for (const entry of dirEntries) {
      if (entry.name.startsWith('.')) {
        continue;
      }
      const relPath = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
      if (relPath === 'pack.json' || relPath === 'modinfo.lua') {
        continue;
      }
      const fullPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath, relPath);
      } else if (entry.isFile()) {
        entries.push({
          path: relPath,
          data: fs.readFileSync(fullPath),
        });
      }
    }
  };

  walk(packDir, '');
  return entries;
}

function renderModInfoLua(pack: DiscoveredPack, baseGameType: string): string {
  return [
    'return {',
    `    name = "${escapeLuaString(pack.name)}",`,
    `    description = "${escapeLuaString(pack.description)}",`,
    `    shortName = "${escapeLuaString(pack.shortName)}",`,
    `    version = "${escapeLuaString(pack.version)}",`,
    `    mutator = "${escapeLuaString(pack.mutator)}",`,
    '    game = "Beyond All Reason",',
    '    shortGame = "BYAR",',
    '    modtype = 1,',
    '    depend = {',
    `        "${escapeLuaString(baseGameType)}",`,
    '    },',
    '}',
    '',
  ].join('\n');
}

function writeFileAtomic(targetPath: string, data: Buffer): void {
  const dir = path.dirname(targetPath);
  fs.mkdirSync(dir, { recursive: true });
  const baseName = path.basename(targetPath);
  const tmpPath = path.join(
    dir,
    `.${baseName}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  );
  try {
    fs.writeFileSync(tmpPath, data);
    fs.renameSync(tmpPath, targetPath);
  } catch (err) {
    try {
      fs.rmSync(tmpPath, { force: true });
    } catch {
      // Ignore temp cleanup failure
    }
    throw err;
  }
}

function buildArchiveResult(
  cached: CachedBuildEntry,
  roomId: string,
): BuiltMutatorArchive {
  return {
    spec: {
      id: cached.id,
      name: cached.name,
      fileName: cached.fileName,
      sha256: cached.sha256,
      downloadUrl: `/api/rooms/${encodeURIComponent(roomId)}/mutators/${encodeURIComponent(cached.id)}.sdz`,
      gameType: cached.gameType,
    },
    archivePath: cached.archivePath,
    buffer: cached.buffer,
  };
}

export class MutatorService {
  private readonly mutatorsDirs: string[];
  private readonly cacheDir: string;
  private readonly builtCache = new Map<string, CachedBuildEntry>();

  constructor(options?: MutatorServiceOptions) {
    this.cacheDir = path.resolve(
      options?.cacheDir?.trim()
        ? options.cacheDir.trim()
        : resolveDefaultAssetCacheDir(),
    );

    const candidateDirs =
      options?.mutatorsDirs ??
      [
        process.env.BAR_MUTATORS_DIR,
        path.join(findRepoRoot(), 'mutators'),
        path.join(this.cacheDir, 'mutators'),
      ].filter((d): d is string => Boolean(d && d.trim()));

    const seen = new Set<string>();
    const deduped: string[] = [];
    for (const dir of candidateDirs) {
      if (!dir || !dir.trim()) {
        continue;
      }
      const resolved = path.resolve(dir.trim());
      if (!seen.has(resolved)) {
        seen.add(resolved);
        deduped.push(resolved);
      }
    }
    this.mutatorsDirs = deduped;
  }

  private discoverPacks(): Map<string, DiscoveredPack> {
    const packs = new Map<string, DiscoveredPack>();
    for (const rootDir of this.mutatorsDirs) {
      if (!fs.existsSync(rootDir)) {
        continue;
      }
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(rootDir, { withFileTypes: true });
      } catch {
        continue;
      }
      entries.sort((a, b) =>
        a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
      );
      for (const entry of entries) {
        if (entry.name.startsWith('.')) {
          continue;
        }
        const packDir = path.join(rootDir, entry.name);
        let isDir = entry.isDirectory();
        if (!isDir && entry.isSymbolicLink()) {
          try {
            isDir = fs.statSync(packDir).isDirectory();
          } catch {
            isDir = false;
          }
        }
        if (!isDir) {
          continue;
        }
        const pack = parsePackManifest(packDir);
        if (!pack || packs.has(pack.id)) {
          continue;
        }
        packs.set(pack.id, pack);
      }
    }
    return packs;
  }

  listCatalog(): BarMutatorCatalogEntry[] {
    const packs = this.discoverPacks();
    return [...packs.values()].map((pack) => ({
      id: pack.id,
      name: pack.name,
      version: pack.version,
      description: pack.description,
      units: pack.units.map((u) => ({ ...u })),
    }));
  }

  hasPack(packId: string): boolean {
    if (!PACK_ID_RE.test(packId)) {
      return false;
    }
    return this.discoverPacks().has(packId);
  }

  buildPackForGameType(
    packId: string,
    baseGameType: string,
    roomId: string,
  ): BuiltMutatorArchive {
    if (!PACK_ID_RE.test(packId)) {
      throw new Error(`Invalid mutator pack id: ${JSON.stringify(packId)}`);
    }
    if (!baseGameType.trim() || CONTROL_CHAR_RE.test(baseGameType)) {
      throw new Error(
        `Invalid baseGameType for mutator pack: ${JSON.stringify(baseGameType)}`,
      );
    }
    if (!roomId.trim()) {
      throw new Error('roomId is required to build mutator archive spec');
    }

    const packs = this.discoverPacks();
    const pack = packs.get(packId);
    if (!pack) {
      throw new Error(`Mutator pack not found: ${packId}`);
    }

    const cacheKey = `${packId}::${baseGameType}`;
    const existing = this.builtCache.get(cacheKey);
    if (existing && fs.existsSync(existing.archivePath)) {
      return buildArchiveResult(existing, roomId);
    }

    const entries = collectPackFiles(pack.dir);
    const modinfoLua = renderModInfoLua(pack, baseGameType);
    entries.push({
      path: 'modinfo.lua',
      data: Buffer.from(modinfoLua, 'utf8'),
    });

    const buffer = buildDeterministicZip(entries);
    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
    const shortHash = sha256.slice(0, 12);

    const archivePath = path.join(
      this.cacheDir,
      'mutators-built',
      `${pack.id}-${shortHash}.sdz`,
    );
    writeFileAtomic(archivePath, buffer);

    const cached: CachedBuildEntry = {
      id: pack.id,
      name: pack.name,
      fileName: `${pack.id}_${shortHash}.sdz`,
      sha256,
      gameType: `${pack.name} ${pack.version}`,
      archivePath,
      buffer,
    };
    this.builtCache.set(cacheKey, cached);

    return buildArchiveResult(cached, roomId);
  }

  getBuiltArchive(
    packId: string,
    baseGameType: string,
    roomId: string,
  ): BuiltMutatorArchive | null {
    if (
      !PACK_ID_RE.test(packId) ||
      !baseGameType.trim() ||
      CONTROL_CHAR_RE.test(baseGameType) ||
      !roomId.trim()
    ) {
      return null;
    }

    const cacheKey = `${packId}::${baseGameType}`;
    const existing = this.builtCache.get(cacheKey);
    if (existing && fs.existsSync(existing.archivePath)) {
      return buildArchiveResult(existing, roomId);
    }

    if (!this.hasPack(packId)) {
      return null;
    }

    return this.buildPackForGameType(packId, baseGameType, roomId);
  }
}
