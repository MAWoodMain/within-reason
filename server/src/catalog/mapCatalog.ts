import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type {
  BarMapCatalogEntry,
  BarStartboxPolygon,
  BarStartboxSet,
  StartBoxPoint,
  StartBoxRect,
} from '@within-reason/shared';

export const DEFAULT_LOBBY_MAPS_URL =
  'https://maps-metadata.beyondallreason.dev/latest/lobby_maps.validated.json';
export const DEFAULT_TEISERVER_MAPS_URL =
  'https://maps-metadata.beyondallreason.dev/latest/teiserver_maps.validated.json';

const DEFAULT_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour
const DEFAULT_LOCAL_FALLBACK_TTL_MS = 30 * 1000; // 30 seconds
const DEFAULT_TIMEOUT_MS = 8_000;

export interface MapCatalogServiceOptions {
  fetchImpl?: typeof fetch;
  barDataDir?: string;
  assetCacheDir?: string;
  cacheTtlMs?: number;
  timeoutMs?: number;
  lobbyMapsUrl?: string;
  teiserverMapsUrl?: string;
  now?: () => number;
}

export interface MapCatalogResult {
  maps: BarMapCatalogEntry[];
  fetchedAt: number;
  source: 'remote' | 'local';
}

function defaultBarDataDir(): string {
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

function defaultAssetCacheDir(): string {
  if (process.env.WITHIN_REASON_CACHE_DIR?.trim()) {
    return process.env.WITHIN_REASON_CACHE_DIR.trim();
  }
  if (process.env.BAR_RESUME_CACHE_DIR?.trim()) {
    return process.env.BAR_RESUME_CACHE_DIR.trim();
  }
  return path.join(os.homedir(), '.within-reason', 'data');
}

function clamp01(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.max(0, Math.min(1, val));
}

function roundBoxCoord(val: number): number {
  return Math.round(clamp01(val) * 10_000) / 10_000;
}

export function normalizeStartboxPoly(rawPoly: unknown): BarStartboxPolygon | null {
  if (!Array.isArray(rawPoly) || rawPoly.length === 0) {
    return null;
  }
  const poly: StartBoxPoint[] = [];
  for (const pt of rawPoly) {
    if (!pt || typeof pt !== 'object') continue;
    const obj = pt as Record<string, unknown>;
    const x = Number(obj.x);
    const y = Number(obj.y);
    if (Number.isFinite(x) && Number.isFinite(y)) {
      poly.push({ x, y });
    }
  }
  if (poly.length === 0) {
    return null;
  }

  let minX = poly[0].x;
  let maxX = poly[0].x;
  let minY = poly[0].y;
  let maxY = poly[0].y;
  for (let i = 1; i < poly.length; i += 1) {
    if (poly[i].x < minX) minX = poly[i].x;
    if (poly[i].x > maxX) maxX = poly[i].x;
    if (poly[i].y < minY) minY = poly[i].y;
    if (poly[i].y > maxY) maxY = poly[i].y;
  }

  const rect: StartBoxRect = {
    left: roundBoxCoord(minX / 200),
    top: roundBoxCoord(minY / 200),
    right: roundBoxCoord(maxX / 200),
    bottom: roundBoxCoord(maxY / 200),
  };

  return { poly, rect };
}

function normalizeStartboxesSets(rawSets: unknown): BarStartboxSet[] {
  if (!Array.isArray(rawSets)) {
    return [];
  }
  const sets: BarStartboxSet[] = [];
  for (const rawSet of rawSets) {
    if (!rawSet || typeof rawSet !== 'object') continue;
    const setObj = rawSet as Record<string, unknown>;
    const rawBoxes = Array.isArray(setObj.startboxes) ? setObj.startboxes : [];
    const startboxes: BarStartboxPolygon[] = [];
    for (const rawBox of rawBoxes) {
      if (!rawBox || typeof rawBox !== 'object') continue;
      const boxObj = rawBox as Record<string, unknown>;
      const normalized = normalizeStartboxPoly(boxObj.poly);
      if (normalized) {
        startboxes.push(normalized);
      }
    }
    if (startboxes.length === 0) continue;
    const setEntry: BarStartboxSet = { startboxes };
    if (
      typeof setObj.maxPlayersPerStartbox === 'number' &&
      Number.isFinite(setObj.maxPlayersPerStartbox)
    ) {
      setEntry.maxPlayersPerStartbox = setObj.maxPlayersPerStartbox;
    }
    sets.push(setEntry);
  }
  return sets;
}

function rectToPolyBox(left: number, top: number, right: number, bottom: number): BarStartboxPolygon {
  return {
    poly: [
      { x: Math.round(left * 200), y: Math.round(top * 200) },
      { x: Math.round(right * 200), y: Math.round(bottom * 200) },
    ],
    rect: { left, top, right, bottom },
  };
}

function defaultStartboxesSets(): BarStartboxSet[] {
  return [
    {
      maxPlayersPerStartbox: 8,
      startboxes: [
        rectToPolyBox(0, 0, 0.35, 1),
        rectToPolyBox(0.65, 0, 1, 1),
      ],
    },
    {
      maxPlayersPerStartbox: 8,
      startboxes: [
        rectToPolyBox(0, 0, 1, 0.35),
        rectToPolyBox(0, 0.65, 1, 1),
      ],
    },
  ];
}

function buildCuratedFallbackMaps(): BarMapCatalogEntry[] {
  const ewSet: BarStartboxSet = {
    maxPlayersPerStartbox: 8,
    startboxes: [
      rectToPolyBox(0, 0, 0.35, 1),
      rectToPolyBox(0.65, 0, 1, 1),
    ],
  };
  const nsSet: BarStartboxSet = {
    maxPlayersPerStartbox: 8,
    startboxes: [
      rectToPolyBox(0, 0, 1, 0.35),
      rectToPolyBox(0, 0.65, 1, 1),
    ],
  };
  const diagSwNeSet: BarStartboxSet = {
    maxPlayersPerStartbox: 8,
    startboxes: [
      rectToPolyBox(0, 0.6, 0.4, 1),
      rectToPolyBox(0.6, 0, 1, 0.4),
    ],
  };

  return [
    {
      springName: 'Supreme Isthmus v2.1',
      displayName: 'Supreme Isthmus v2.1',
      fileName: 'supreme_isthmus_v2.1.sd7',
      author: 'Beherith',
      description: 'Classic 8v8 land/sea split map with central isthmus.',
      certified: true,
      width: 24,
      height: 24,
      playerCountMin: 2,
      playerCountMax: 16,
      mapLists: ['team', '8v8'],
      previewUrl: null,
      startboxesSets: [diagSwNeSet, ewSet, nsSet],
    },
    {
      springName: 'All That Glitters v2.2.3',
      displayName: 'All That Glitters v2.2.3',
      fileName: 'all_that_glitters_v2.2.3.sd7',
      author: 'Nikuksis',
      description: 'Popular 8v8 symmetrical canyon and ridge map.',
      certified: true,
      width: 20,
      height: 20,
      playerCountMin: 2,
      playerCountMax: 16,
      mapLists: ['team', '8v8'],
      previewUrl: null,
      startboxesSets: [nsSet, ewSet],
    },
    {
      springName: 'Glitters',
      displayName: 'Glitters',
      fileName: 'glitters_1.0.sd7',
      author: 'Nikuksis',
      description: 'Team battle map.',
      certified: true,
      width: 20,
      height: 20,
      playerCountMin: 2,
      playerCountMax: 16,
      mapLists: ['team'],
      previewUrl: null,
      startboxesSets: [nsSet, ewSet],
    },
    {
      springName: 'Red Comet Remake 1.8',
      displayName: 'Red Comet Remake 1.8',
      fileName: 'red_comet_remake_1.8.sd7',
      author: 'Beherith',
      description: 'Fast-paced 1v1 and small team crater map.',
      certified: true,
      width: 12,
      height: 12,
      playerCountMin: 2,
      playerCountMax: 6,
      mapLists: ['duel', 'small_teams'],
      previewUrl: null,
      startboxesSets: [ewSet, nsSet],
    },
    {
      springName: 'Tempest Dry',
      displayName: 'Tempest Dry',
      fileName: 'tempest_dry_v1.sd7',
      author: 'Forboding Angel',
      description: 'Open dryland battleground with flanking valleys.',
      certified: true,
      width: 16,
      height: 16,
      playerCountMin: 2,
      playerCountMax: 12,
      mapLists: ['team'],
      previewUrl: null,
      startboxesSets: [ewSet, nsSet],
    },
    {
      springName: 'Altored Divide Bar Remake 1.55',
      displayName: 'Altored Divide Bar Remake 1.55',
      fileName: 'altored_divide_bar_remake_1.55.sd7',
      author: 'Beherith',
      description: 'High-ground plateau divided by central valleys.',
      certified: true,
      width: 18,
      height: 18,
      playerCountMin: 2,
      playerCountMax: 16,
      mapLists: ['team'],
      previewUrl: null,
      startboxesSets: [nsSet, ewSet],
    },
    {
      springName: 'Koom Valley v3',
      displayName: 'Koom Valley v3',
      fileName: 'koom_valley_v3.sd7',
      author: 'IceXuick',
      description: 'Wide valley with fortified ridges.',
      certified: true,
      width: 20,
      height: 16,
      playerCountMin: 2,
      playerCountMax: 16,
      mapLists: ['team'],
      previewUrl: null,
      startboxesSets: [ewSet, nsSet],
    },
  ];
}

function deriveNameFromMapFileName(fileName: string): string {
  const base = fileName.replace(/\.(sd7|sdz)$/i, '');
  return base
    .replace(/[_]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
}

function normalizeMatchKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/\.(sd7|sdz)$/i, '')
    .replace(/[\s_]+/g, '_');
}

function extractTeiserverStartboxes(payload: unknown): {
  byExact: Map<string, string>;
  byLower: Map<string, string>;
} {
  const byExact = new Map<string, string>();
  const byLower = new Map<string, string>();

  let rows: unknown[] = [];
  if (Array.isArray(payload)) {
    rows = payload;
  } else if (payload && typeof payload === 'object') {
    const obj = payload as Record<string, unknown>;
    if (Array.isArray(obj.maps)) {
      rows = obj.maps;
    } else {
      for (const val of Object.values(obj)) {
        if (Array.isArray(val)) {
          rows = val;
          break;
        }
      }
    }
  }

  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const item = row as Record<string, unknown>;
    const springName =
      typeof item.springName === 'string' ? item.springName.trim() : '';
    const modoptions =
      item.modoptions && typeof item.modoptions === 'object'
        ? (item.modoptions as Record<string, unknown>)
        : null;
    const encoded =
      modoptions && typeof modoptions.mapmetadata_startboxes_set === 'string'
        ? modoptions.mapmetadata_startboxes_set.trim()
        : '';
    if (springName && encoded) {
      byExact.set(springName, encoded);
      byLower.set(springName.toLowerCase(), encoded);
    }
  }

  return { byExact, byLower };
}

export class MapCatalogService {
  private readonly fetchImpl: typeof fetch;
  private readonly barDataDir: string;
  private readonly assetCacheDir: string;
  private readonly cacheTtlMs: number;
  private readonly timeoutMs: number;
  private readonly lobbyMapsUrl: string;
  private readonly teiserverMapsUrl: string;
  private readonly now: () => number;

  private cache: MapCatalogResult | null = null;

  constructor(options?: MapCatalogServiceOptions) {
    this.fetchImpl = options?.fetchImpl ?? globalThis.fetch.bind(globalThis);
    this.barDataDir = options?.barDataDir ?? defaultBarDataDir();
    this.assetCacheDir = options?.assetCacheDir ?? defaultAssetCacheDir();
    this.cacheTtlMs = options?.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS;
    this.timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.lobbyMapsUrl = options?.lobbyMapsUrl ?? DEFAULT_LOBBY_MAPS_URL;
    this.teiserverMapsUrl = options?.teiserverMapsUrl ?? DEFAULT_TEISERVER_MAPS_URL;
    this.now = options?.now ?? (() => Date.now());
  }

  clearCache(): void {
    this.cache = null;
  }

  private async fetchJsonWithTimeout(url: string): Promise<unknown> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await this.fetchImpl(url, { signal: controller.signal });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} fetching ${url}`);
      }
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  }

  private scanLocalMapFiles(): string[] {
    const seen = new Set<string>();
    const files: string[] = [];
    for (const baseDir of [this.barDataDir, this.assetCacheDir]) {
      if (!baseDir) continue;
      const mapsDir = path.join(baseDir, 'maps');
      if (!fs.existsSync(mapsDir)) continue;
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(mapsDir, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const entry of entries) {
        if (!entry.isFile()) continue;
        if (!/\.(sd7|sdz)$/i.test(entry.name)) continue;
        const lower = entry.name.toLowerCase();
        if (!seen.has(lower)) {
          seen.add(lower);
          files.push(entry.name);
        }
      }
    }
    return files;
  }

  private appendLocalOnlyMaps(existing: BarMapCatalogEntry[]): BarMapCatalogEntry[] {
    const knownKeys = new Set<string>();
    for (const entry of existing) {
      if (entry.fileName) knownKeys.add(normalizeMatchKey(entry.fileName));
      if (entry.springName) knownKeys.add(normalizeMatchKey(entry.springName));
    }

    const result = [...existing];
    for (const fileName of this.scanLocalMapFiles()) {
      const key = normalizeMatchKey(fileName);
      if (knownKeys.has(key)) continue;
      knownKeys.add(key);

      const display = deriveNameFromMapFileName(fileName);
      result.push({
        springName: display,
        displayName: display,
        fileName,
        author: 'Local',
        description: 'Local map archive',
        certified: false,
        width: 16,
        height: 16,
        playerCountMin: 2,
        playerCountMax: 16,
        mapLists: [],
        previewUrl: null,
        startboxesSets: defaultStartboxesSets(),
        isLocalOnly: true,
      });
    }
    return result;
  }

  async getMaps(): Promise<MapCatalogResult> {
    if (this.cache) {
      const ttl =
        this.cache.source === 'remote'
          ? this.cacheTtlMs
          : Math.min(this.cacheTtlMs, DEFAULT_LOCAL_FALLBACK_TTL_MS);
      if (this.now() - this.cache.fetchedAt < ttl) {
        return this.cache;
      }
    }

    const [lobbyRes, teiserverRes] = await Promise.allSettled([
      this.fetchJsonWithTimeout(this.lobbyMapsUrl),
      this.fetchJsonWithTimeout(this.teiserverMapsUrl),
    ]);

    const fetchedAt = this.now();

    if (lobbyRes.status === 'fulfilled' && Array.isArray(lobbyRes.value)) {
      const teiserverMap =
        teiserverRes.status === 'fulfilled'
          ? extractTeiserverStartboxes(teiserverRes.value)
          : { byExact: new Map<string, string>(), byLower: new Map<string, string>() };

      const remoteMaps: BarMapCatalogEntry[] = [];
      for (const raw of lobbyRes.value) {
        if (!raw || typeof raw !== 'object') continue;
        const obj = raw as Record<string, unknown>;
        const springName =
          typeof obj.springName === 'string' ? obj.springName.trim() : '';
        if (!springName) continue;

        const displayName =
          typeof obj.displayName === 'string' && obj.displayName.trim()
            ? obj.displayName.trim()
            : springName;
        const fileName =
          typeof obj.filename === 'string'
            ? obj.filename.trim()
            : typeof obj.fileName === 'string'
              ? obj.fileName.trim()
              : '';
        const author = typeof obj.author === 'string' ? obj.author : '';
        const description = typeof obj.description === 'string' ? obj.description : '';
        const certified = Boolean(obj.certified);
        const width =
          typeof obj.mapWidth === 'number' && Number.isFinite(obj.mapWidth)
            ? obj.mapWidth
            : 16;
        const height =
          typeof obj.mapHeight === 'number' && Number.isFinite(obj.mapHeight)
            ? obj.mapHeight
            : 16;
        const playerCountMin =
          typeof obj.playerCountMin === 'number' && Number.isFinite(obj.playerCountMin)
            ? obj.playerCountMin
            : 2;
        const playerCountMax =
          typeof obj.playerCountMax === 'number' && Number.isFinite(obj.playerCountMax)
            ? obj.playerCountMax
            : 16;
        const mapLists = Array.isArray(obj.mapLists)
          ? obj.mapLists.filter((s): s is string => typeof s === 'string')
          : [];
        const images =
          obj.images && typeof obj.images === 'object'
            ? (obj.images as Record<string, unknown>)
            : null;
        const previewUrl =
          images && typeof images.preview === 'string' && images.preview.trim()
            ? images.preview.trim()
            : null;

        const startboxesSets = normalizeStartboxesSets(obj.startboxesSet);
        const encoded =
          teiserverMap.byExact.get(springName) ??
          teiserverMap.byLower.get(springName.toLowerCase());

        const entry: BarMapCatalogEntry = {
          springName,
          displayName,
          fileName,
          author,
          description,
          certified,
          width,
          height,
          playerCountMin,
          playerCountMax,
          mapLists,
          previewUrl,
          startboxesSets,
          ...(encoded ? { teiserverStartboxesEncoded: encoded } : {}),
        };
        remoteMaps.push(entry);
      }

      const combined = this.appendLocalOnlyMaps(remoteMaps);
      this.cache = { maps: combined, fetchedAt, source: 'remote' };
      return this.cache;
    }

    const fallbackMaps = this.appendLocalOnlyMaps(buildCuratedFallbackMaps());
    this.cache = { maps: fallbackMaps, fetchedAt, source: 'local' };
    return this.cache;
  }

  async findMap(mapName: string): Promise<BarMapCatalogEntry | null> {
    const query = mapName.trim();
    if (!query) {
      return null;
    }
    const { maps } = await this.getMaps();

    // Exact match pass
    for (const m of maps) {
      if (
        m.springName === query ||
        m.displayName === query ||
        (m.fileName && m.fileName === query)
      ) {
        return m;
      }
    }

    // Case-insensitive match pass (including fileName without extension)
    const lower = query.toLowerCase();
    const lowerNoExt = lower.replace(/\.(sd7|sdz)$/i, '');
    for (const m of maps) {
      const fnLower = m.fileName.toLowerCase();
      const fnNoExt = fnLower.replace(/\.(sd7|sdz)$/i, '');
      if (
        m.springName.toLowerCase() === lower ||
        m.displayName.toLowerCase() === lower ||
        (fnLower && (fnLower === lower || fnNoExt === lowerNoExt))
      ) {
        return m;
      }
    }

    return null;
  }
}
