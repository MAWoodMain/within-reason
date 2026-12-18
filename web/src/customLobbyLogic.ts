import type {
  BarMapCatalogEntry,
  CustomAllyTeamConfig,
  ModOptionSchema,
  ModOptionSection,
  StartBoxPoint,
  StartBoxRect,
  StartPosType,
} from '@bar-resume/shared';

export type MapFilterCategory = 'all' | 'certified' | '1v1' | 'team' | 'ffa';
export type MapSortMode = 'popular' | 'recent' | 'name' | 'size';
export type SyntheticBoxPreset = 'n_vs_s' | 'e_vs_w' | 'nw_vs_se' | '4_corners';

export const BAR_TEAM_PALETTE: ReadonlyArray<{
  name: string;
  rgb: [number, number, number];
}> = [
  { name: 'Sky Blue', rgb: [0.22, 0.74, 0.97] },
  { name: 'Crimson', rgb: [0.96, 0.25, 0.37] },
  { name: 'Emerald', rgb: [0.13, 0.77, 0.37] },
  { name: 'Amber', rgb: [0.95, 0.66, 0.0] },
  { name: 'Violet', rgb: [0.66, 0.33, 0.97] },
  { name: 'Orange', rgb: [0.98, 0.45, 0.09] },
  { name: 'Teal', rgb: [0.08, 0.72, 0.65] },
  { name: 'Magenta', rgb: [0.93, 0.28, 0.6] },
  { name: 'Lime', rgb: [0.52, 0.8, 0.09] },
  { name: 'Indigo', rgb: [0.39, 0.4, 0.95] },
  { name: 'Gold', rgb: [0.92, 0.78, 0.15] },
  { name: 'Rose', rgb: [0.88, 0.11, 0.28] },
  { name: 'Cyan', rgb: [0.02, 0.71, 0.83] },
  { name: 'Coral', rgb: [0.98, 0.44, 0.44] },
  { name: 'Mint', rgb: [0.2, 0.83, 0.6] },
  { name: 'Silver', rgb: [0.75, 0.8, 0.88] },
];

export const ALLY_BOX_COLORS = [
  '#38bdf8',
  '#f43f5e',
  '#22c55e',
  '#f2a900',
  '#a855f7',
  '#fb923c',
  '#14b8a6',
  '#ec4899',
];

export function nextTeamColor(
  currentRgb?: [number, number, number],
  seedIndex = 0,
): [number, number, number] {
  if (!currentRgb) {
    return BAR_TEAM_PALETTE[Math.abs(seedIndex) % BAR_TEAM_PALETTE.length].rgb;
  }
  const idx = BAR_TEAM_PALETTE.findIndex(
    (c) =>
      Math.abs(c.rgb[0] - currentRgb[0]) < 0.03 &&
      Math.abs(c.rgb[1] - currentRgb[1]) < 0.03 &&
      Math.abs(c.rgb[2] - currentRgb[2]) < 0.03,
  );
  const nextIdx = idx >= 0 ? (idx + 1) % BAR_TEAM_PALETTE.length : 0;
  return BAR_TEAM_PALETTE[nextIdx].rgb;
}

/**
 * Decodes BAR base64 or base64url encoded tweakdefs/tweakunits Lua text.
 */
export function decodeTweakBase64(encoded: string): string {
  const trimmed = encoded.trim();
  if (!trimmed) return '';

  // Support both standard base64 and URL-safe base64url used by BAR tweakdefs
  let normalized = trimmed.replace(/-/g, '+').replace(/_/g, '/');
  while (normalized.length % 4 !== 0) {
    normalized += '=';
  }

  try {
    const binary = atob(normalized);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder().decode(bytes);
  } catch {
    return '';
  }
}

/**
 * Encodes Lua source into base64url (unpadded, BAR-compatible) or base64.
 * BAR's tweakdefs parser accepts standard & URL-safe base64; base64url without '='
 * avoids `=` or `+`/`/` issues in Spring script.txt key=value lines.
 */
export function encodeTweakBase64(luaSource: string): string {
  const bytes = new TextEncoder().encode(luaSource);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

export interface TweakSlotEntry {
  key: string;
  index: number;
  encoded: string;
  decoded: string;
}

export function getTweakSlots(
  modOptions: Record<string, string>,
  kind: 'tweakdefs' | 'tweakunits',
): TweakSlotEntry[] {
  const out: TweakSlotEntry[] = [];
  for (let idx = 0; idx <= 29; idx += 1) {
    const key = idx === 0 ? kind : `${kind}${idx}`;
    const raw = modOptions[key];
    if (typeof raw === 'string' && raw.trim().length > 0) {
      out.push({
        key,
        index: idx,
        encoded: raw,
        decoded: decodeTweakBase64(raw),
      });
    }
  }
  return out;
}

export function getNextAvailableTweakKey(
  modOptions: Record<string, string>,
  kind: 'tweakdefs' | 'tweakunits',
): string | null {
  for (let idx = 0; idx <= 29; idx += 1) {
    const key = idx === 0 ? kind : `${kind}${idx}`;
    const existing = modOptions[key];
    if (!existing || existing.trim().length === 0) {
      return key;
    }
  }
  return null;
}

export function normalizeModOptionDefault(opt: ModOptionSchema): string {
  if (opt.def === undefined || opt.def === null) {
    if (opt.type === 'bool') return '0';
    if (opt.type === 'number') return String(opt.min ?? 0);
    if (opt.type === 'list' && opt.items && opt.items.length > 0) {
      return opt.items[0].key;
    }
    return '';
  }
  if (typeof opt.def === 'boolean') {
    return opt.def ? '1' : '0';
  }
  return String(opt.def);
}

export function isModOptionBoolTrue(val: string | undefined): boolean {
  if (!val) return false;
  const low = val.trim().toLowerCase();
  return low === '1' || low === 'true' || low === 'yes';
}

export function getEffectiveModOptionValues(
  options: ModOptionSchema[],
  overrides: Record<string, string>,
): Record<string, string> {
  const values: Record<string, string> = {};
  for (const opt of options) {
    if (
      opt.type === 'subheader' ||
      opt.type === 'separator' ||
      opt.type === 'link'
    ) {
      continue;
    }
    const override = overrides[opt.key];
    values[opt.key] =
      override !== undefined ? override : normalizeModOptionDefault(opt);
  }
  for (const [k, v] of Object.entries(overrides)) {
    if (!(k in values)) {
      values[k] = v;
    }
  }
  return values;
}

/**
 * Evaluates ModOptions.lua `lock` / `unlock` conditional rules.
 * - For a `bool` option: when true, its `lock` locks targets and `unlock` unlocks targets;
 *   when false, if it declares `unlock` targets without an explicit opposing rule, those targets
 *   start locked unless unlocked by another rule.
 * - For a `list` option: the currently selected list item's `lock` / `unlock` apply.
 */
export function computeLockedModOptionKeys(
  options: ModOptionSchema[],
  effectiveValues: Record<string, string>,
): Set<string> {
  const locked = new Set<string>();
  const unlocked = new Set<string>();

  // Any target key referenced in an `unlock` list starts conditionally locked
  // unless an active option/item unlocks it.
  for (const opt of options) {
    if (opt.unlock) {
      for (const target of opt.unlock) {
        locked.add(target);
      }
    }
    if (opt.items) {
      for (const item of opt.items) {
        if (item.unlock) {
          for (const target of item.unlock) {
            locked.add(target);
          }
        }
      }
    }
  }

  for (const opt of options) {
    const val = effectiveValues[opt.key];
    if (opt.type === 'bool') {
      if (isModOptionBoolTrue(val)) {
        for (const t of opt.lock ?? []) locked.add(t);
        for (const t of opt.unlock ?? []) unlocked.add(t);
      }
    } else if (opt.type === 'list' && opt.items) {
      const activeItem = opt.items.find((item) => item.key === val);
      if (activeItem) {
        for (const t of activeItem.lock ?? []) locked.add(t);
        for (const t of activeItem.unlock ?? []) unlocked.add(t);
      }
    }
  }

  for (const t of unlocked) {
    locked.delete(t);
  }
  return locked;
}

export function isModOptionModified(
  opt: ModOptionSchema,
  overrides: Record<string, string>,
): boolean {
  if (!(opt.key in overrides)) return false;
  const def = normalizeModOptionDefault(opt);
  return overrides[opt.key] !== def;
}

export function countModifiedModOptions(
  options: ModOptionSchema[],
  overrides: Record<string, string>,
): number {
  const schemaByKey = new Map(options.map((o) => [o.key, o]));
  let count = 0;
  for (const [key, val] of Object.entries(overrides)) {
    const opt = schemaByKey.get(key);
    if (!opt) {
      if (val !== '') count += 1;
    } else if (val !== normalizeModOptionDefault(opt)) {
      count += 1;
    }
  }
  return count;
}

export function filterModOptions(
  options: ModOptionSchema[],
  query: string,
  modifiedOnly: boolean,
  overrides: Record<string, string>,
  showHidden: boolean,
): ModOptionSchema[] {
  const terms = query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length > 0);

  return options.filter((opt) => {
    if (!showHidden && opt.hidden) {
      return false;
    }
    if (modifiedOnly) {
      if (
        opt.type === 'subheader' ||
        opt.type === 'separator' ||
        opt.type === 'link'
      ) {
        return false;
      }
      if (!isModOptionModified(opt, overrides)) {
        return false;
      }
    }
    if (terms.length > 0) {
      if (opt.type === 'separator' || opt.type === 'subheader') {
        return false;
      }
      const haystack =
        `${opt.name} ${opt.key} ${opt.desc} ${opt.section}`.toLowerCase();
      if (!terms.every((term) => haystack.includes(term))) {
        return false;
      }
    }
    return true;
  });
}

export function filterMapCatalog(
  maps: BarMapCatalogEntry[],
  query: string,
  category: MapFilterCategory,
): BarMapCatalogEntry[] {
  const terms = query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length > 0);

  return maps.filter((entry) => {
    const listsLower = entry.mapLists.map((m) => m.toLowerCase());
    if (category === 'certified' && !entry.certified) {
      return false;
    }
    if (category === '1v1') {
      const is1v1 =
        listsLower.some((l) => l.includes('1v1') || l.includes('duel')) ||
        (entry.playerCountMin <= 2 && entry.playerCountMax <= 2);
      if (!is1v1) return false;
    }
    if (category === 'team') {
      const isTeam =
        listsLower.some(
          (l) =>
            l.includes('team') ||
            l.includes('8v8') ||
            l.includes('small') ||
            l.includes('large'),
        ) || entry.playerCountMax >= 4;
      if (!isTeam) return false;
    }
    if (category === 'ffa') {
      const isFfa =
        listsLower.some((l) => l.includes('ffa')) ||
        entry.startboxesSets.some((s) => s.startboxes.length >= 3);
      if (!isFfa) return false;
    }

    if (terms.length > 0) {
      const haystack = [
        entry.displayName,
        entry.springName,
        entry.author,
        ...entry.mapLists,
      ]
        .join(' ')
        .toLowerCase();
      if (!terms.every((t) => haystack.includes(t))) {
        return false;
      }
    }
    return true;
  });
}

export function formatRelativePlayedTime(
  iso: string | null | undefined,
  nowMs = Date.now(),
): string {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  const diffMs = Math.max(0, nowMs - ts);
  const minuteMs = 60_000;
  const hourMs = 60 * minuteMs;
  const dayMs = 24 * hourMs;

  if (diffMs < minuteMs) return 'just now';
  if (diffMs < hourMs) return `${Math.floor(diffMs / minuteMs)}m ago`;
  if (diffMs < dayMs) return `${Math.floor(diffMs / hourMs)}h ago`;
  if (diffMs < 30 * dayMs) return `${Math.floor(diffMs / dayMs)}d ago`;

  return new Date(ts).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function parseIsoTimeMs(iso: string | null | undefined): number {
  if (!iso) return 0;
  const ts = Date.parse(iso);
  return Number.isFinite(ts) ? ts : 0;
}

export function sortMapCatalog(
  maps: BarMapCatalogEntry[],
  sort: MapSortMode,
): BarMapCatalogEntry[] {
  const copy = [...maps];
  copy.sort((a, b) => {
    if (sort === 'popular') {
      const playDiff = (b.playCount ?? 0) - (a.playCount ?? 0);
      if (playDiff !== 0) return playDiff;
      const timeDiff =
        parseIsoTimeMs(b.lastPlayedAt) - parseIsoTimeMs(a.lastPlayedAt);
      if (timeDiff !== 0) return timeDiff;
      const certDiff = (b.certified ? 1 : 0) - (a.certified ? 1 : 0);
      if (certDiff !== 0) return certDiff;
      return a.displayName.localeCompare(b.displayName, undefined, {
        sensitivity: 'base',
      });
    }

    if (sort === 'recent') {
      const timeDiff =
        parseIsoTimeMs(b.lastPlayedAt) - parseIsoTimeMs(a.lastPlayedAt);
      if (timeDiff !== 0) return timeDiff;
      const playDiff = (b.playCount ?? 0) - (a.playCount ?? 0);
      if (playDiff !== 0) return playDiff;
      return a.displayName.localeCompare(b.displayName, undefined, {
        sensitivity: 'base',
      });
    }

    if (sort === 'size') {
      const areaDiff = b.width * b.height - a.width * a.height;
      if (areaDiff !== 0) return areaDiff;
      return a.displayName.localeCompare(b.displayName, undefined, {
        sensitivity: 'base',
      });
    }

    return a.displayName.localeCompare(b.displayName, undefined, {
      sensitivity: 'base',
    });
  });
  return copy;
}

const MOD_OPTION_SECTION_ORDER: Readonly<Record<string, number>> = {
  options_main: 0,
  main: 0,
  modes: 1,
  gamemodes: 1,
  options_extra: 2,
  extras: 2,
  options_experimental: 3,
  experimental: 3,
  raptor_defense_options: 4,
  options_raptors: 4,
  raptors: 4,
  scav_defense_options: 5,
  options_scavengers: 5,
  scavengers: 5,
  options: 6,
  other: 6,
  options_cheats: 7,
  cheats: 7,
};

function getModOptionSectionRank(sec: ModOptionSection): number {
  const keyLow = sec.key.trim().toLowerCase();
  if (sec.hidden || keyLow === '_dev' || keyLow === 'mapmetadata') {
    if (keyLow === '_dev') return 100;
    if (keyLow === 'mapmetadata') return 101;
    return 99;
  }
  if (keyLow in MOD_OPTION_SECTION_ORDER) {
    return MOD_OPTION_SECTION_ORDER[keyLow];
  }
  const nameLow = (sec.name ?? '').trim().toLowerCase().replace(/\s+/g, '');
  if (nameLow in MOD_OPTION_SECTION_ORDER) {
    return MOD_OPTION_SECTION_ORDER[nameLow];
  }
  return 5.5;
}

export function sortModOptionSections(
  sections: ModOptionSection[],
): ModOptionSection[] {
  return [...sections].sort((a, b) => {
    const rankDiff = getModOptionSectionRank(a) - getModOptionSectionRank(b);
    if (rankDiff !== 0) return rankDiff;
    const weightDiff = (a.weight ?? 999) - (b.weight ?? 999);
    if (weightDiff !== 0) return weightDiff;
    return (a.name || a.key).localeCompare(b.name || b.key, undefined, {
      sensitivity: 'base',
    });
  });
}

export function clampStartBoxRect(
  rect: StartBoxRect,
  minSize = 0.05,
): StartBoxRect {
  const clampedMin = Math.max(0.01, Math.min(0.5, minSize));
  let left = Math.min(1, Math.max(0, Number.isFinite(rect.left) ? rect.left : 0));
  let top = Math.min(1, Math.max(0, Number.isFinite(rect.top) ? rect.top : 0));
  let right = Math.min(1, Math.max(0, Number.isFinite(rect.right) ? rect.right : 1));
  let bottom = Math.min(1, Math.max(0, Number.isFinite(rect.bottom) ? rect.bottom : 1));

  if (right < left) [left, right] = [right, left];
  if (bottom < top) [top, bottom] = [bottom, top];

  if (right - left < clampedMin) {
    if (left + clampedMin <= 1) {
      right = left + clampedMin;
    } else {
      right = 1;
      left = Math.max(0, 1 - clampedMin);
    }
  }

  if (bottom - top < clampedMin) {
    if (top + clampedMin <= 1) {
      bottom = top + clampedMin;
    } else {
      bottom = 1;
      top = Math.max(0, 1 - clampedMin);
    }
  }

  const round = (n: number) => Math.round(n * 1000) / 1000;
  return {
    left: round(left),
    top: round(top),
    right: round(right),
    bottom: round(bottom),
  };
}

export function normalizeStartBoxFromDrag(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  minSize = 0.05,
): StartBoxRect {
  return clampStartBoxRect(
    {
      left: Math.min(x1, x2),
      top: Math.min(y1, y2),
      right: Math.max(x1, x2),
      bottom: Math.max(y1, y2),
    },
    minSize,
  );
}

export function buildSyntheticStartBoxes(
  preset: SyntheticBoxPreset,
  count: number,
): StartBoxRect[] {
  const safeCount = Math.max(2, Math.min(16, count));
  const boxes: StartBoxRect[] = [];

  if (preset === 'n_vs_s') {
    if (safeCount === 2) {
      return [
        { left: 0.02, top: 0.02, right: 0.98, bottom: 0.32 },
        { left: 0.02, top: 0.68, right: 0.98, bottom: 0.98 },
      ];
    }
    const band = 1 / safeCount;
    for (let i = 0; i < safeCount; i += 1) {
      boxes.push(
        clampStartBoxRect({
          left: 0.02,
          top: i * band + 0.02,
          right: 0.98,
          bottom: (i + 1) * band - 0.02,
        }),
      );
    }
    return boxes;
  }

  if (preset === 'e_vs_w') {
    if (safeCount === 2) {
      return [
        { left: 0.02, top: 0.02, right: 0.32, bottom: 0.98 },
        { left: 0.68, top: 0.02, right: 0.98, bottom: 0.98 },
      ];
    }
    const band = 1 / safeCount;
    for (let i = 0; i < safeCount; i += 1) {
      boxes.push(
        clampStartBoxRect({
          left: i * band + 0.02,
          top: 0.02,
          right: (i + 1) * band - 0.02,
          bottom: 0.98,
        }),
      );
    }
    return boxes;
  }

  if (preset === 'nw_vs_se') {
    const corners: StartBoxRect[] = [
      { left: 0.02, top: 0.02, right: 0.36, bottom: 0.36 },
      { left: 0.64, top: 0.64, right: 0.98, bottom: 0.98 },
      { left: 0.64, top: 0.02, right: 0.98, bottom: 0.36 },
      { left: 0.02, top: 0.64, right: 0.36, bottom: 0.98 },
    ];
    for (let i = 0; i < safeCount; i += 1) {
      boxes.push(corners[i % corners.length]);
    }
    return boxes;
  }

  // 4_corners / ring around map perimeter
  const corners: StartBoxRect[] = [
    { left: 0.02, top: 0.02, right: 0.3, bottom: 0.3 },
    { left: 0.7, top: 0.7, right: 0.98, bottom: 0.98 },
    { left: 0.7, top: 0.02, right: 0.98, bottom: 0.3 },
    { left: 0.02, top: 0.7, right: 0.3, bottom: 0.98 },
    { left: 0.35, top: 0.02, right: 0.65, bottom: 0.22 },
    { left: 0.35, top: 0.78, right: 0.65, bottom: 0.98 },
    { left: 0.02, top: 0.35, right: 0.22, bottom: 0.65 },
    { left: 0.78, top: 0.35, right: 0.98, bottom: 0.65 },
  ];
  for (let i = 0; i < safeCount; i += 1) {
    boxes.push(corners[i % corners.length]);
  }
  return boxes;
}

export function findBestStartboxSetIndex(
  entry: BarMapCatalogEntry | undefined | null,
  allyTeamCount: number,
): number | null {
  if (!entry || !entry.startboxesSets || entry.startboxesSets.length === 0) {
    return null;
  }
  const exact = entry.startboxesSets.findIndex(
    (s) => s.startboxes.length === allyTeamCount,
  );
  if (exact >= 0) return exact;
  const gte = entry.startboxesSets.findIndex(
    (s) => s.startboxes.length >= allyTeamCount,
  );
  if (gte >= 0) return gte;
  return 0;
}

export function startboxesSetToAllyTeams(
  entry: BarMapCatalogEntry,
  presetIdx: number,
  fallbackCount: number,
): CustomAllyTeamConfig[] {
  const set = entry.startboxesSets[presetIdx];
  if (!set || set.startboxes.length === 0) {
    const rects = buildSyntheticStartBoxes('e_vs_w', fallbackCount);
    return rects.map((startBox, idx) => ({
      allyTeamId: idx,
      name: `Team ${idx + 1}`,
      startBox,
    }));
  }
  return set.startboxes.map((box, idx) => ({
    allyTeamId: idx,
    name: `Team ${idx + 1}`,
    startBox: clampStartBoxRect(box.rect),
  }));
}

export function formatStartPosTypeLabel(startPosType: StartPosType): string {
  switch (startPosType) {
    case 0:
      return 'Fixed';
    case 1:
      return 'Random';
    case 2:
      return 'Choose in game';
    case 3:
      return 'Choose before game';
  }
}

export function polygonCentroid(poly: StartBoxPoint[]): StartBoxPoint {
  if (poly.length === 0) return { x: 0.5, y: 0.5 };
  let sx = 0;
  let sy = 0;
  for (const pt of poly) {
    sx += pt.x;
    sy += pt.y;
  }
  return { x: sx / poly.length, y: sy / poly.length };
}
