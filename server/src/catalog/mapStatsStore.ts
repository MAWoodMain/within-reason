import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface MapPlayStat {
  mapName: string;
  playCount: number;
  lastPlayedAt: string;
}

function defaultMapStatsFilePath(): string {
  const cacheDir =
    process.env.WITHIN_REASON_CACHE_DIR?.trim() ||
    process.env.BAR_RESUME_CACHE_DIR?.trim() ||
    path.join(os.homedir(), '.within-reason', 'data');
  return path.join(cacheDir, 'map-stats.json');
}

function normalizeMapKey(mapName: string): string {
  return mapName.trim().toLowerCase();
}

export class MapStatsStore {
  private readonly filePath: string;
  private stats: Record<string, MapPlayStat>;

  constructor(filePath?: string) {
    this.filePath = filePath ?? defaultMapStatsFilePath();
    this.stats = this.loadFromDisk();
  }

  private loadFromDisk(): Record<string, MapPlayStat> {
    if (!fs.existsSync(this.filePath)) {
      return {};
    }
    try {
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed: unknown = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return {};
      }
      const loaded: Record<string, MapPlayStat> = {};
      for (const [rawKey, rawVal] of Object.entries(
        parsed as Record<string, unknown>,
      )) {
        if (!rawVal || typeof rawVal !== 'object' || Array.isArray(rawVal)) {
          continue;
        }
        const obj = rawVal as Record<string, unknown>;
        const mapName =
          typeof obj.mapName === 'string' && obj.mapName.trim()
            ? obj.mapName.trim()
            : rawKey.trim();
        const key = normalizeMapKey(mapName || rawKey);
        if (!key) {
          continue;
        }
        const playCount =
          typeof obj.playCount === 'number' &&
          Number.isFinite(obj.playCount) &&
          obj.playCount >= 0
            ? Math.trunc(obj.playCount)
            : 0;
        const lastPlayedAt =
          typeof obj.lastPlayedAt === 'string' ? obj.lastPlayedAt : '';
        if (playCount <= 0 || !lastPlayedAt) {
          continue;
        }
        loaded[key] = {
          mapName,
          playCount,
          lastPlayedAt,
        };
      }
      return loaded;
    } catch {
      return {};
    }
  }

  private persistAtomic(): void {
    const dir = path.dirname(this.filePath);
    fs.mkdirSync(dir, { recursive: true });
    const tmpPath = path.join(
      dir,
      `.${path.basename(this.filePath)}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`,
    );
    fs.writeFileSync(tmpPath, JSON.stringify(this.stats, null, 2), 'utf8');
    fs.renameSync(tmpPath, this.filePath);
  }

  recordPlay(mapName: string, now?: Date): MapPlayStat {
    const trimmed = mapName.trim();
    const key = normalizeMapKey(trimmed);
    if (!key) {
      throw new Error('mapName must be non-empty');
    }

    const existing = this.stats[key];
    const next: MapPlayStat = {
      mapName: trimmed,
      playCount: (existing?.playCount ?? 0) + 1,
      lastPlayedAt: (now ?? new Date()).toISOString(),
    };
    this.stats[key] = next;
    this.persistAtomic();
    return { ...next };
  }

  getStat(mapName: string): MapPlayStat | null {
    const key = normalizeMapKey(mapName);
    if (!key) {
      return null;
    }
    const stat = this.stats[key];
    return stat ? { ...stat } : null;
  }

  getAll(): Record<string, MapPlayStat> {
    const copy: Record<string, MapPlayStat> = {};
    for (const [key, val] of Object.entries(this.stats)) {
      copy[key] = { ...val };
    }
    return copy;
  }
}
