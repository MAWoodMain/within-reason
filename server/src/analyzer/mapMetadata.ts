export const DEFAULT_MAPS_METADATA_URL =
  'https://maps-metadata.beyondallreason.dev/latest/live_maps.validated.json';
export const DEFAULT_BAR_MAPS_API_BASE = 'https://api.bar-rts.com/maps';
export const DEFAULT_MAP_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour
export const DEFAULT_MAX_MINIMAP_BYTES = 5 * 1024 * 1024; // 5 MB
const DEFAULT_FETCH_TIMEOUT_MS = 6_000;
const MAX_CACHED_IMAGES = 32;
const ELMOS_PER_MAP_UNIT = 512;

export interface ResolvedMapMetadata {
  mapName: string;
  fileName: string;
  widthElmos: number | null;
  heightElmos: number | null;
}

export interface MapMetadataOptions {
  fetchImpl?: typeof fetch;
  cacheTtlMs?: number;
  maxImageBytes?: number;
  timeoutMs?: number;
  metadataUrl?: string;
  barMapsApiBase?: string;
  now?: () => number;
}

interface RawMapIndexEntry {
  springName?: unknown;
  scriptName?: unknown;
  name?: unknown;
  fileName?: unknown;
  width?: unknown;
  height?: unknown;
}

interface IndexedMapEntry {
  springName: string;
  fileName: string;
  widthElmos: number | null;
  heightElmos: number | null;
}

interface CachedMapIndex {
  fetchedAt: number;
  byExactName: Map<string, IndexedMapEntry>;
  byLowerName: Map<string, IndexedMapEntry>;
}

interface CachedDims {
  fetchedAt: number;
  widthElmos: number | null;
  heightElmos: number | null;
}

interface CachedImage {
  fetchedAt: number;
  buffer: Buffer;
}

/**
 * Strictly validates a BAR map `fileName` (stripping optional `.sd7`/`.sdz` archive suffix
 * so it matches `https://api.bar-rts.com/maps/<slug>/texture-mq.jpg`).
 * Rejects path separators, traversal sequences, NUL bytes, or whitespace.
 */
export function sanitizeMapFileName(raw: unknown): string | null {
  if (typeof raw !== 'string') {
    return null;
  }
  const trimmed = raw.trim();
  if (
    trimmed.length === 0 ||
    trimmed.length > 200 ||
    trimmed.includes('/') ||
    trimmed.includes('\\') ||
    trimmed.includes('..') ||
    trimmed.includes('\0') ||
    /[\r\n\t\s]/.test(trimmed)
  ) {
    return null;
  }

  const slug = trimmed.replace(/\.(sd7|sdz)$/i, '');
  if (
    slug.length === 0 ||
    slug.includes('/') ||
    slug.includes('\\') ||
    slug.includes('..') ||
    slug.includes('\0')
  ) {
    return null;
  }
  return slug;
}

function parseElmoDimension(raw: unknown): number | null {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) {
    return null;
  }
  // BAR/Spring map units are typically 2..64 (1 unit = 512 elmos).
  // If already in elmos (> 256), accept as-is.
  return raw <= 256 ? Math.round(raw * ELMOS_PER_MAP_UNIT) : Math.round(raw);
}

function extractEntries(payload: unknown): RawMapIndexEntry[] {
  if (Array.isArray(payload)) {
    return payload.filter(
      (item): item is RawMapIndexEntry =>
        typeof item === 'object' && item !== null,
    );
  }
  if (typeof payload === 'object' && payload !== null) {
    const obj = payload as Record<string, unknown>;
    if (Array.isArray(obj.maps)) {
      return extractEntries(obj.maps);
    }
    if (Array.isArray(obj.data)) {
      return extractEntries(obj.data);
    }
    return Object.values(obj).filter(
      (item): item is RawMapIndexEntry =>
        typeof item === 'object' && item !== null,
    );
  }
  return [];
}

async function readResponseBytesWithLimit(
  res: Response,
  maxBytes: number,
): Promise<Buffer | null> {
  const contentLenHeader = res.headers.get('content-length');
  if (contentLenHeader) {
    const declared = Number.parseInt(contentLenHeader, 10);
    if (Number.isFinite(declared) && declared > maxBytes) {
      return null;
    }
  }

  if (res.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          total += value.byteLength;
          if (total > maxBytes) {
            await reader.cancel().catch(() => {});
            return null;
          }
          chunks.push(value);
        }
      }
    } finally {
      reader.releaseLock();
    }
    if (total === 0) return null;
    return Buffer.concat(chunks, total);
  }

  const ab = await res.arrayBuffer();
  if (ab.byteLength === 0 || ab.byteLength > maxBytes) {
    return null;
  }
  return Buffer.from(ab);
}

export class MapMetadataResolver {
  private readonly fetchImpl: typeof fetch;
  private readonly cacheTtlMs: number;
  private readonly maxImageBytes: number;
  private readonly timeoutMs: number;
  private readonly metadataUrl: string;
  private readonly barMapsApiBase: string;
  private readonly now: () => number;

  private indexCache: CachedMapIndex | null = null;
  private dimsCache = new Map<string, CachedDims>();
  private imageCache = new Map<string, CachedImage>();

  constructor(options?: MapMetadataOptions) {
    this.fetchImpl = options?.fetchImpl ?? globalThis.fetch.bind(globalThis);
    this.cacheTtlMs = options?.cacheTtlMs ?? DEFAULT_MAP_CACHE_TTL_MS;
    this.maxImageBytes = options?.maxImageBytes ?? DEFAULT_MAX_MINIMAP_BYTES;
    this.timeoutMs = options?.timeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS;
    this.metadataUrl = options?.metadataUrl ?? DEFAULT_MAPS_METADATA_URL;
    this.barMapsApiBase = (
      options?.barMapsApiBase ?? DEFAULT_BAR_MAPS_API_BASE
    ).replace(/\/+$/, '');
    this.now = options?.now ?? (() => Date.now());
  }

  clearCache(): void {
    this.indexCache = null;
    this.dimsCache.clear();
    this.imageCache.clear();
  }

  async resolveMap(mapName: string): Promise<ResolvedMapMetadata | null> {
    const cleanName = mapName.trim();
    if (!cleanName) {
      return null;
    }

    const index = await this.getMapIndex();
    if (!index) {
      return null;
    }

    const entry =
      index.byExactName.get(cleanName) ??
      index.byLowerName.get(cleanName.toLowerCase());
    if (!entry) {
      return null;
    }

    let widthElmos = entry.widthElmos;
    let heightElmos = entry.heightElmos;

    if (widthElmos === null || heightElmos === null) {
      const dims = await this.getMapDimensionsBySlug(entry.fileName);
      if (dims) {
        widthElmos = widthElmos ?? dims.widthElmos;
        heightElmos = heightElmos ?? dims.heightElmos;
      }
    }

    return {
      mapName: entry.springName,
      fileName: entry.fileName,
      widthElmos,
      heightElmos,
    };
  }

  async getMinimapImage(mapName: string): Promise<Buffer | null> {
    const resolved = await this.resolveMap(mapName);
    if (!resolved) {
      return null;
    }

    const slug = sanitizeMapFileName(resolved.fileName);
    if (!slug) {
      return null;
    }

    const cached = this.imageCache.get(slug);
    if (cached && this.now() - cached.fetchedAt < this.cacheTtlMs) {
      return cached.buffer;
    }

    const url = `${this.barMapsApiBase}/${encodeURIComponent(slug)}/texture-mq.jpg`;
    try {
      const res = await this.fetchWithTimeout(url);
      if (!res.ok) {
        return null;
      }

      const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
      if (
        contentType &&
        !contentType.startsWith('image/') &&
        !contentType.includes('octet-stream')
      ) {
        return null;
      }

      const buf = await readResponseBytesWithLimit(res, this.maxImageBytes);
      if (!buf) {
        return null;
      }

      if (this.imageCache.size >= MAX_CACHED_IMAGES) {
        const oldestKey = this.imageCache.keys().next().value;
        if (oldestKey !== undefined) {
          this.imageCache.delete(oldestKey);
        }
      }
      this.imageCache.set(slug, { fetchedAt: this.now(), buffer: buf });
      return buf;
    } catch {
      return null;
    }
  }

  private async getMapIndex(): Promise<CachedMapIndex | null> {
    if (
      this.indexCache &&
      this.now() - this.indexCache.fetchedAt < this.cacheTtlMs
    ) {
      return this.indexCache;
    }

    try {
      const res = await this.fetchWithTimeout(this.metadataUrl);
      if (!res.ok) {
        return null;
      }
      const json: unknown = await res.json();
      const entries = extractEntries(json);

      const byExactName = new Map<string, IndexedMapEntry>();
      const byLowerName = new Map<string, IndexedMapEntry>();

      for (const raw of entries) {
        const fileName = sanitizeMapFileName(raw.fileName);
        if (!fileName) continue;

        const names = [raw.springName, raw.scriptName, raw.name].filter(
          (n): n is string => typeof n === 'string' && n.trim().length > 0,
        );
        if (names.length === 0) continue;

        const entry: IndexedMapEntry = {
          springName: names[0].trim(),
          fileName,
          widthElmos: parseElmoDimension(raw.width),
          heightElmos: parseElmoDimension(raw.height),
        };

        for (const n of names) {
          const trimmed = n.trim();
          if (!byExactName.has(trimmed)) {
            byExactName.set(trimmed, entry);
          }
          const lower = trimmed.toLowerCase();
          if (!byLowerName.has(lower)) {
            byLowerName.set(lower, entry);
          }
        }
      }

      this.indexCache = {
        fetchedAt: this.now(),
        byExactName,
        byLowerName,
      };
      return this.indexCache;
    } catch {
      return null;
    }
  }

  private async getMapDimensionsBySlug(
    slug: string,
  ): Promise<{ widthElmos: number | null; heightElmos: number | null } | null> {
    const cached = this.dimsCache.get(slug);
    if (cached && this.now() - cached.fetchedAt < this.cacheTtlMs) {
      return {
        widthElmos: cached.widthElmos,
        heightElmos: cached.heightElmos,
      };
    }

    const url = `${this.barMapsApiBase}/${encodeURIComponent(slug)}`;
    try {
      const res = await this.fetchWithTimeout(url);
      if (!res.ok) {
        return null;
      }
      const json = (await res.json()) as { width?: unknown; height?: unknown };
      const widthElmos = parseElmoDimension(json?.width);
      const heightElmos = parseElmoDimension(json?.height);
      const entry: CachedDims = {
        fetchedAt: this.now(),
        widthElmos,
        heightElmos,
      };
      this.dimsCache.set(slug, entry);
      return { widthElmos, heightElmos };
    } catch {
      return null;
    }
  }

  private async fetchWithTimeout(url: string): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      return await this.fetchImpl(url, { signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  }
}
