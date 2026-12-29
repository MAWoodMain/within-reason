import type {
  CustomAllyTeamConfig, LavaTideKeyframe, LavaTideStage, LavaTideTimeline, MapTerrainMetadata,
  StartBoxPoint, StartboxFloodSummary, WaterDepthBandId, WaterLavaAreaStats, WaterLavaDraftState,
  WaterLavaWarning, WaterUnitFilterId,
} from './contracts/maps.js';

type Terrain = MapTerrainMetadata | null;
type ModOptions = Record<string, string>;

export const BAR_WATER_DEPTH = {
  NONE: 0, TICK: 5, MIN_SHALLOW: 8, SUBMERGED: 15, MAX_SHALLOW: 20, DEPTH_MOD_START: 4,
} as const;

export const WATER_LAVA_MODOPTION_KEYS = [
  'map_waterlevel', 'map_waterislava', 'map_lavatiderhythm', 'map_lavatidemode',
  'map_lavahighlevel', 'map_lavahighdwell', 'map_lavalowlevel', 'map_lavalowdwell', 'map_tweaklava',
] as const;

export const BAR_WATER_LAVA_DEFAULTS = {
  map_waterlevel: 0, map_waterislava: false, map_lavatiderhythm: 'default',
  map_lavatidemode: 'lavastartlow', map_lavahighlevel: 0, map_lavahighdwell: 60,
  map_lavalowlevel: 0, map_lavalowdwell: 300, map_tweaklava: '', disablemapdamage: false,
  LAVA_RISE_SPEED: 4.5, LAVA_FALL_SPEED: 7.5,
  DEFAULT_STATIC_LAVA_LEVEL: 4, DEFAULT_STATIC_LAVA_SPEED: 1.5, DEFAULT_STATIC_LAVA_DWELL: 30000,
} as const;

const defaults = BAR_WATER_LAVA_DEFAULTS;
const depth = BAR_WATER_DEPTH;
const enabled = (value: string) => value === '1' || value === 'true';
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

export function normalizedHeightToElmos(h: number, min: number, max: number): number {
  if (!Number.isFinite(min)) return Number.isFinite(max) ? max : 0;
  if (!Number.isFinite(max) || !Number.isFinite(h)) return min;
  return min + clamp(h, 0, 1) * (max - min);
}

export function computeWaterDepth(origHeight: number, waterLevel: number): number {
  return waterLevel - origHeight;
}

export function classifyWaterDepthBand(d: number): WaterDepthBandId {
  if (d <= depth.NONE) return 'dry';
  if (d <= depth.TICK) return 'tick_shallow';
  if (d < depth.MIN_SHALLOW) return 'land_fordable';
  if (d <= depth.SUBMERGED) return 'ford_and_ship';
  if (d <= depth.MAX_SHALLOW) return 'ford_and_sub';
  return 'deep';
}

export function isUnitClassPassableAtDepth(filter: WaterUnitFilterId, d: number): boolean {
  switch (filter) {
    case 'bots_tanks': return d <= depth.MAX_SHALLOW;
    case 'ticks': return d <= depth.TICK;
    case 'ships': return d >= depth.MIN_SHALLOW;
    case 'subs': return d >= depth.SUBMERGED;
    default: return true;
  }
}

export function isPointSubmergedInLava(origHeight: number, waterLevel: number, lavaLevel: number): boolean {
  return origHeight < waterLevel + lavaLevel;
}

export function isNativeLavaMap(terrain: Terrain): boolean {
  return !!terrain?.defaultLava && !terrain.voidWater;
}

export function isLavaEffectivelyActive(draft: WaterLavaDraftState, terrain: Terrain): boolean {
  return !terrain?.voidWater && (draft.lava || isNativeLavaMap(terrain));
}

export function parseWaterLavaDraftFromModOptions(opts: ModOptions, terrain: Terrain): WaterLavaDraftState {
  function integer(key: keyof typeof defaults, min = 0, max = 10000) {
    const value = Number(opts[key]);
    return opts[key]?.trim() && Number.isFinite(value)
      ? clamp(Math.round(value), min, max) : Number(defaults[key]);
  }
  const override = enabled(opts.map_waterislava);
  const rhythm = opts.map_lavatiderhythm;
  return {
    waterLevel: integer('map_waterlevel', -10000),
    lava: !terrain?.voidWater && (override || isNativeLavaMap(terrain)),
    // BAR ignores tide settings without the explicit override, even on native maps.
    tides: override && (rhythm === 'enabled' || rhythm === 'disabled') ? rhythm : defaults.map_lavatiderhythm,
    startMode: opts.map_lavatidemode === 'lavastarthigh' ? 'lavastarthigh' : defaults.map_lavatidemode,
    highLevel: integer('map_lavahighlevel'), highDwell: integer('map_lavahighdwell', 1, 30000),
    lowLevel: integer('map_lavalowlevel'), lowDwell: integer('map_lavalowdwell', 1, 30000),
    tweakLava: opts.map_tweaklava ?? '',
  };
}

export function buildWaterLavaModOptionUpdates(
  draft: WaterLavaDraftState, current: ModOptions, terrain: Terrain,
  options: { clearTweakLava?: boolean; enableMapDeform?: boolean } = {},
): Record<string, string | null> {
  const updates: Record<string, string | null> = {};
  const override = isLavaEffectivelyActive(draft, terrain)
    && (!isNativeLavaMap(terrain) || draft.tides !== 'default');
  const desired = {
    map_waterlevel: draft.waterLevel, map_waterislava: override,
    map_lavatiderhythm: draft.tides, map_lavatidemode: draft.startMode,
    map_lavahighlevel: draft.highLevel, map_lavahighdwell: draft.highDwell,
    map_lavalowlevel: draft.lowLevel, map_lavalowdwell: draft.lowDwell,
  };
  for (const key of WATER_LAVA_MODOPTION_KEYS) {
    if (key === 'map_tweaklava') continue;
    const value = desired[key];
    if ((!override && key !== 'map_waterlevel') || value === defaults[key]) {
      if (key in current) updates[key] = null;
    } else if (typeof value === 'boolean' ? !enabled(current[key]) : String(value) !== current[key]) {
      updates[key] = typeof value === 'boolean' ? '1' : String(value);
    }
  }
  if (options.clearTweakLava && 'map_tweaklava' in current) updates.map_tweaklava = null;
  if (options.enableMapDeform && enabled(current.disablemapdamage)) updates.disablemapdamage = null;
  return updates;
}

export function parseTweakLavaString(raw?: string): { valid: boolean; stages: LavaTideStage[] } {
  const invalid = { valid: false, stages: [] };
  const stages: LavaTideStage[] = [];
  const input = raw?.replace(/\s/g, '') ?? '';
  const tuple = /\{([^,{}]+),([^,{}]+),([^,{}]+)\}(?:,(?=\{)|$)/y;
  while (tuple.lastIndex < input.length) {
    const match = tuple.exec(input);
    if (!match) return invalid;
    const [targetLevel, speed, dwellSeconds] = match.slice(1).map(Number);
    if (![targetLevel, speed, dwellSeconds].every(Number.isFinite)
      || targetLevel < 0 || speed <= 0 || dwellSeconds < 0) return invalid;
    stages.push({ targetLevel, speed, dwellSeconds });
  }
  return { valid: stages.length > 0, stages };
}

interface TideSchedule {
  stages: LavaTideStage[];
  initialLevel: number;
  initialGrow: number;
  isStatic: boolean;
  source: 'default_map' | 'default_static' | 'standard' | 'tweaklava' | 'disabled';
  invalidTweakLava: boolean;
}

export function resolveLavaTideSchedule(draft: WaterLavaDraftState, terrain: Terrain): TideSchedule {
  const native = terrain?.defaultLava;
  const active = isLavaEffectivelyActive(draft, terrain);
  const first = native?.tideRhythm[0] ?? {
    targetLevel: defaults.DEFAULT_STATIC_LAVA_LEVEL, speed: defaults.DEFAULT_STATIC_LAVA_SPEED,
    dwellSeconds: defaults.DEFAULT_STATIC_LAVA_DWELL,
  };
  let stages = native?.tideRhythm.length ? native.tideRhythm : [first];
  let initialLevel = native?.initialLevel ?? first.targetLevel;
  let initialGrow = native?.initialGrow ?? first.speed;
  let source: TideSchedule['source'] = native ? 'default_map' : 'default_static';
  let invalidTweakLava = false;
  if (!active || draft.tides === 'disabled') {
    source = 'disabled';
    stages = [{ ...first, dwellSeconds: defaults.DEFAULT_STATIC_LAVA_DWELL }];
    initialLevel = first.targetLevel;
    initialGrow = first.speed;
  } else if (draft.tides === 'enabled') {
    const raw = draft.tweakLava.trim();
    if (raw && raw !== '0') {
      const parsed = parseTweakLavaString(raw);
      invalidTweakLava = !parsed.valid;
      if (parsed.valid) {
        source = 'tweaklava';
        stages = parsed.stages;
      }
    } else {
      source = 'standard';
      const low = { targetLevel: draft.lowLevel, speed: defaults.LAVA_FALL_SPEED, dwellSeconds: draft.lowDwell };
      const high = { targetLevel: draft.highLevel, speed: defaults.LAVA_RISE_SPEED, dwellSeconds: draft.highDwell };
      stages = draft.startMode === 'lavastartlow' ? [low, high] : [high, low];
    }
    if (!invalidTweakLava) {
      initialLevel = stages[0].targetLevel + 1;
      initialGrow = stages[0].speed;
    }
  }
  const isStatic = stages.length === 1 && stages[0].dwellSeconds >= 10000;
  return { stages, initialLevel, initialGrow, isStatic, source, invalidTweakLava };
}

export function simulateLavaTideTimeline(
  schedule: TideSchedule, options: { maxDurationSec?: number; cycles?: number } = {},
): LavaTideTimeline {
  const { stages, initialGrow, isStatic } = schedule;
  const limit = Math.max(0, options.maxDurationSec ?? 3600);
  const cycles = options.cycles ?? (stages.length === 2 ? 2 : 1);
  const keyframes: LavaTideKeyframe[] = [];
  let timeSec = 0;
  let level = schedule.initialLevel;
  let stageIndex = 0;

  function segment(seconds: number, rate: number) {
    if (seconds <= 0 || timeSec >= limit) return;
    keyframes.push({ timeSec, level, rate, stageIndex });
    const dt = Math.min(seconds, limit - timeSec);
    level += dt * rate;
    timeSec += dt;
  }

  // At frame zero BAR checks for an overshoot before advancing the stage.
  // A non-crossed initial target skips its dwell, including when grow is zero.
  const initialDelta = level - stages[0].targetLevel;
  if (!isStatic && Math.sign(initialGrow) * initialDelta > 0) segment(stages[0].dwellSeconds, 0);
  // Bound transitions independently of elapsed time for equal targets with zero dwell.
  const transitions = isStatic ? 0 : Math.min(200, stages.length * cycles);
  for (let i = 0; i < transitions && timeSec < limit; i++) {
    stageIndex = (stageIndex + 1) % stages.length;
    const { targetLevel, speed, dwellSeconds } = stages[stageIndex];
    const distance = targetLevel - level;
    segment(Math.abs(distance) / speed, Math.sign(distance) * speed);
    if (timeSec >= limit) break;
    level = targetLevel;
    if (i + 1 < transitions) segment(dwellSeconds, 0);
  }
  keyframes.push({ timeSec, level, rate: 0, stageIndex });
  return { keyframes, durationSec: timeSec, isStatic: isStatic || timeSec === 0 };
}

export function evaluateLavaLevelAtTime(timeline: LavaTideTimeline, timeSec: number) {
  const t = clamp(timeSec, 0, timeline.durationSec);
  const frames = timeline.keyframes;
  let i = frames.length - 1;
  while (i > 0 && frames[i].timeSec > t) i--;
  const frame = frames[i];
  const { rate, stageIndex } = frame;
  const phase: 'hold' | 'rising' | 'falling' = rate === 0 ? 'hold' : rate > 0 ? 'rising' : 'falling';
  return { level: frame.level + (t - frame.timeSec) * rate, phase, rate, stageIndex };
}

export function computeWaterLevelForFloodFraction(
  histogram: Uint32Array, min: number, max: number, fraction: number,
): number {
  const total = histogram.reduce((sum, n) => sum + n, 0);
  const base = normalizedHeightToElmos(0, min, max);
  if (!total || min === max || !Number.isFinite(min) || !Number.isFinite(max)) return base;
  const target = total * clamp(fraction, 0, 1);
  let count = 0;
  let bestLevel = Math.floor(base);
  let error = target;
  for (let i = 0; i < histogram.length; i++) {
    count += histogram[i];
    // Water must strictly exceed a sample. Group bins crossed by the same integer step.
    const level = Math.floor(normalizedHeightToElmos(i / (histogram.length - 1), min, max)) + 1;
    if (i + 1 < histogram.length && normalizedHeightToElmos((i + 1) / (histogram.length - 1), min, max) < level) continue;
    if (Math.abs(count - target) < error) {
      error = Math.abs(count - target);
      bestLevel = level;
    }
  }
  return clamp(bestLevel, -10000, 10000);
}

export function computeAreaStatsFromHistogram(
  histogram: Uint32Array, min: number, max: number, waterLevel: number, lavaLevel: number | null,
): WaterLavaAreaStats {
  let total = 0, dry = 0, fordable = 0, ships = 0, submerged = 0;
  for (let i = 0; i < histogram.length; i++) {
    const count = histogram[i];
    if (!count) continue;
    const h = normalizedHeightToElmos(i / (histogram.length - 1), min, max);
    const d = computeWaterDepth(h, waterLevel);
    total += count;
    if (d <= 0) dry += count;
    else if (d <= depth.MAX_SHALLOW) fordable += count;
    if (d >= depth.MIN_SHALLOW) ships += count;
    if (h < waterLevel + (lavaLevel ?? 0)) submerged += count;
  }
  const pct = (n: number) => total ? n * 100 / total : 0;
  return {
    dryPct: pct(dry), fordablePct: pct(fordable), deepPct: pct(total - dry - fordable),
    shipNavigablePct: pct(ships), safePct: pct(total - submerged), submergedPct: pct(submerged),
  };
}

function insidePolygon(x: number, y: number, points: StartBoxPoint[]): boolean {
  let inside = false;
  let a = points[points.length - 1];
  for (const b of points) {
    if ((a.y > y) !== (b.y > y) && x < a.x + (y - a.y) * (b.x - a.x) / (b.y - a.y)) {
      inside = !inside;
    }
    a = b;
  }
  return inside;
}

export function computeStartboxFloodSummaries(
  grid: Uint8Array, width: number, height: number, min: number, max: number,
  teams: CustomAllyTeamConfig[], waterLevel: number, lavaLevel: number | null, isFfa = false,
): StartboxFloodSummary[] {
  return prepareStartboxFloodSummaries(grid, width, height, min, max, teams, isFfa)(waterLevel, lavaLevel);
}

/** Rasterize each start area once. Slider changes then only scan 256 bins per team. */
export function prepareStartboxFloodSummaries(
  grid: Uint8Array, width: number, height: number, min: number, max: number,
  teams: CustomAllyTeamConfig[], isFfa = false,
) {
  const areas = teams.map(({ allyTeamId, name, startBox, startPoly }, index) => {
    const { left, right, top, bottom } = startBox;
    const poly = startPoly && startPoly.length >= 3 ? startPoly : null;
    const histogram = new Uint32Array(256);
    for (let row = 0; row < height; row++) {
      const y = (row + 0.5) / height;
      if (!poly && (y < top || y > bottom)) continue;
      for (let col = 0; col < width; col++) {
        const x = (col + 0.5) / width;
        if (poly ? !insidePolygon(x, y, poly) : x < left || x > right) continue;
        histogram[grid[row * width + col]]++;
      }
    }
    const label = isFfa ? 'P' + (index + 1) : name || 'Team ' + (index + 1);
    return { allyTeamId, label, histogram };
  });
  return (water: number, lava: number | null): StartboxFloodSummary[] =>
    areas.map(({ allyTeamId, label, histogram }) => ({
      allyTeamId, label, submergedPct: computeAreaStatsFromHistogram(histogram, min, max, water, lava).submergedPct,
    }));
}

export function detectWaterLavaWarnings(
  draft: WaterLavaDraftState, opts: ModOptions, terrain: Terrain, boxes: StartboxFloodSummary[],
): WaterLavaWarning[] {
  const warnings: WaterLavaWarning[] = [];
  if (draft.waterLevel !== 0 && (terrain?.notDeformable || enabled(opts.disablemapdamage))) {
    warnings.push({ code: 'deformation', severity: 'warning',
      message: 'Map deformation is disabled. Water level changes will have no effect.' });
  }
  if (terrain?.voidWater) {
    warnings.push({ code: 'void_water', severity: 'warning',
      message: 'This map uses void water. Water and lava are disabled.' });
    return warnings;
  }
  if (resolveLavaTideSchedule(draft, terrain).invalidTweakLava) {
    warnings.push({ code: 'invalid_tweak', severity: 'warning',
      message: 'The custom tide schedule is invalid. BAR will use the default lava settings.' });
  }
  for (const { submergedPct, label, allyTeamId } of boxes) {
    if (submergedPct > 50) warnings.push({
      code: 'flood', severity: submergedPct > 90 ? 'critical' : 'warning', allyTeamId,
      message: Math.round(submergedPct) + '% of the start area for ' + label + ' is submerged.',
    });
  }
  return warnings;
}

export function formatWaterLavaBadgeLabel(opts: ModOptions, terrain: Terrain): string | null {
  if (terrain?.voidWater) return null;
  const draft = parseWaterLavaDraftFromModOptions(opts, terrain);
  if (draft.lava) return resolveLavaTideSchedule(draft, terrain).isStatic ? 'Lava' : 'Lava Tides';
  const level = draft.waterLevel;
  return level ? 'Water ' + (level > 0 ? '+' : '') + level : null;
}

export function hasActiveWaterLavaOverlay(opts: ModOptions, terrain: Terrain): boolean {
  return formatWaterLavaBadgeLabel(opts, terrain) !== null;
}
