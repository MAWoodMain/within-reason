import { describe, expect, it } from 'vitest';
import {
  buildWaterLavaModOptionUpdates as diff, classifyWaterDepthBand, computeAreaStatsFromHistogram,
  computeStartboxFloodSummaries, computeWaterLevelForFloodFraction, detectWaterLavaWarnings,
  evaluateLavaLevelAtTime as sample, formatWaterLavaBadgeLabel, isLavaEffectivelyActive,
  isPointSubmergedInLava, isUnitClassPassableAtDepth, normalizedHeightToElmos,
  parseTweakLavaString, parseWaterLavaDraftFromModOptions as parse,
  resolveLavaTideSchedule as resolve, simulateLavaTideTimeline as simulate,
  type MapTerrainMetadata,
} from '@within-reason/shared';

const native: MapTerrainMetadata = {
  mapName: 'Hotstepper 5', slug: null, widthElmos: null, heightElmos: null,
  minHeight: null, maxHeight: null, hasHeightmap: false, tidalStrength: null,
  notDeformable: false, voidWater: false, voidGround: false,
  defaultLava: {
    source: 'sdp', initialLevel: 100, initialGrow: 7.5, damagePerSecond: 100,
    tideRhythm: [
      { targetLevel: 90, speed: 7.5, dwellSeconds: 300 },
      { targetLevel: 215, speed: 3, dwellSeconds: 5 },
    ],
  },
};
const settings = {
  map_waterislava: '1', map_lavatiderhythm: 'enabled',
  map_lavalowlevel: '20', map_lavahighlevel: '140',
};
const draft = () => parse(settings, null);

describe('water depth', () => {
  it('distinguishes overlap bands and inclusive unit thresholds', () => {
    expect([0, 0.1, 5, 5.1, 7.9, 8, 15, 15.1, 20, 20.1].map(classifyWaterDepthBand))
      .toEqual(['dry', 'tick_shallow', 'tick_shallow', 'land_fordable', 'land_fordable',
        'ford_and_ship', 'ford_and_ship', 'ford_and_sub', 'ford_and_sub', 'deep']);
    for (const [unit, limit, blocked] of [
      ['bots_tanks', 20, 20.1], ['ticks', 5, 5.1], ['ships', 8, 7.9], ['subs', 15, 14.9],
    ] as const) {
      expect(isUnitClassPassableAtDepth(unit, limit)).toBe(true);
      expect(isUnitClassPassableAtDepth(unit, blocked)).toBe(false);
    }
    for (const d of [-100, 500]) expect(isUnitClassPassableAtDepth('amphib_hover', d)).toBe(true);
  });

  it('shifts terrain before comparing lava elevation, excluding the shoreline', () => {
    expect([110, 120, 125].map(h => isPointSubmergedInLava(h, 20, 100))).toEqual([true, false, false]);
    expect([75, 85].map(h => isPointSubmergedInLava(h, -20, 100))).toEqual([true, false]);
  });
});

describe('lava schedules', () => {
  it('rejects malformed or partial custom schedules', () => {
    for (const raw of ['', 'bad', '{-1,6,60}', '{10,0,60}', '{1,2,3},bad', '{1,2,}', '{1,2,1e999}']) {
      expect(parseTweakLavaString(raw).valid).toBe(false);
    }
    const custom = resolve({ ...draft(), tweakLava: '{0, 6, 60}, {100, 3, 20}' }, null);
    expect(custom).toMatchObject({ source: 'tweaklava', initialLevel: 1, initialGrow: 6 });
    expect(sample(simulate(custom), 61).level).toBe(4);
    expect(resolve({ ...draft(), tweakLava: 'bad' }, native))
      .toMatchObject({ source: 'default_map', invalidTweakLava: true });
  });

  it('holds the initial offset and uses the destination speed in both directions', () => {
    const timeline = simulate(resolve(draft(), null));
    const peak = 300 + 119 / 4.5;
    expect(sample(timeline, 299)).toMatchObject({ level: 21, phase: 'hold' });
    expect(sample(timeline, 301)).toMatchObject({ level: 25.5, rate: 4.5 });
    expect(sample(timeline, peak + 59).level).toBe(140);
    expect(sample(timeline, peak + 61)).toMatchObject({ level: 132.5, rate: -7.5 });
    expect(sample(timeline, peak + 76).level).toBeCloseTo(20);
    const high = simulate(resolve({ ...draft(), startMode: 'lavastarthigh' }, null));
    expect(sample(high, 59).level).toBe(141);
    expect(sample(high, 61).level).toBe(133.5);
    expect(sample(simulate(resolve(draft(), null), { maxDurationSec: 302 }), 400).level).toBe(30);
  });

  it('uses native defaults until explicitly overridden', () => {
    const schedule = resolve(parse({ map_lavatiderhythm: 'disabled' }, native), native);
    expect(sample(simulate(schedule), 301).level).toBe(103);
    expect(sample(simulate({ ...schedule, initialGrow: 0 }), 1).level).toBe(103);
    const fixed = resolve({ ...draft(), tides: 'disabled' }, native);
    expect(fixed).toMatchObject({ isStatic: true, initialLevel: 90 });
    const basic = resolve({ ...draft(), tides: 'default' }, null);
    expect(basic.isStatic).toBe(true);
    expect(sample(simulate({ ...basic, initialGrow: 0 }), 99).level).toBe(4);
  });

  it('bounds identical targets and zero-duration cycles', () => {
    for (const tweakLava of ['', '{100,5,0},{100,5,0}']) {
      const timeline = simulate(resolve({ ...draft(), lowLevel: 100, highLevel: 100, tweakLava }, null));
      expect(Number.isFinite(timeline.durationSec)).toBe(true);
      expect(sample(timeline, 350).level).toBe(100);
    }
  });
});

describe('lobby updates', () => {
  it('couples native overrides and removes stale keys on reset', () => {
    const defaults = parse({}, native);
    expect(diff(defaults, {}, native)).toEqual({});
    for (const tides of ['enabled', 'disabled'] as const) {
      expect(diff({ ...defaults, tides }, {}, native)).toEqual({
        map_waterislava: '1', map_lavatiderhythm: tides,
      });
    }
    const cleared = Object.fromEntries(Object.keys(settings).map(key => [key, null]));
    expect(diff(defaults, settings, native)).toEqual(cleared);
    expect(diff({ ...draft(), lava: false }, settings, null)).toEqual(cleared);
    expect(diff(draft(), settings, null)).toEqual({});
  });

  it('only clears custom schedules and deformation settings on request', () => {
    const current = { ...settings, map_tweaklava: 'bad', disablemapdamage: '1' };
    expect(diff(draft(), current, null)).toEqual({});
    expect(diff(draft(), current, null, { enableMapDeform: true, clearTweakLava: true }))
      .toEqual({ disablemapdamage: null, map_tweaklava: null });
    expect(formatWaterLavaBadgeLabel({ map_waterlevel: '45' }, null)).toBe('Water +45');
    expect(formatWaterLavaBadgeLabel({}, native)).toBe('Lava Tides');
  });
});

describe('flood estimates', () => {
  it('handles flat and missing elevation ranges and strict water boundaries', () => {
    const hist = Uint32Array.of(1, 1, 2);
    expect(normalizedHeightToElmos(0.5, 100, 100)).toBe(100);
    expect(computeWaterLevelForFloodFraction(hist, 100, 100, 0.5)).toBe(100);
    const level = computeWaterLevelForFloodFraction(hist, 0, 30, 0.5);
    expect(computeAreaStatsFromHistogram(hist, 0, 30, level, null).dryPct).toBe(50);
    for (const min of [100, NaN, -Infinity]) {
      const stats = computeAreaStatsFromHistogram(hist, min, 100, 101, null);
      expect(stats.dryPct + stats.fordablePct + stats.deepPct).toBe(100);
    }
  });

  it('keeps overlapping ship coverage separate from the land breakdown', () => {
    const hist = Uint32Array.of(1, 1, 1, 1);
    expect(computeAreaStatsFromHistogram(hist, 0, 30, 30, null)).toMatchObject({
      dryPct: 25, fordablePct: 50, deepPct: 25, shipNavigablePct: 75,
    });
    expect(computeAreaStatsFromHistogram(hist, 0, 30, -10, 30)).toMatchObject({
      safePct: 50, submergedPct: 50,
    });
  });

  it('uses strict warning thresholds', () => {
    const boxes = [50, 90, 91].map((submergedPct, allyTeamId) => ({
      allyTeamId, label: 'P' + allyTeamId, submergedPct,
    }));
    expect(detectWaterLavaWarnings(draft(), {}, null, boxes)).toMatchObject([
      { allyTeamId: 1, severity: 'warning' }, { allyTeamId: 2, severity: 'critical' },
    ]);
  });

  it('samples rectangles and polygons at peak tide and flags risky starts', () => {
    const startBox = { left: 0, top: 0, right: 1, bottom: 1 };
    const boxes = computeStartboxFloodSummaries(Uint8Array.of(0, 255, 0, 0), 2, 2, 0, 100, [
      { allyTeamId: 0, startBox },
      { allyTeamId: 1, startBox, startPoly: [{ x: 0, y: 0 }, { x: 0.5, y: 0 }, { x: 0, y: 1 }] },
    ], -10, 20);
    expect(boxes.map(b => b.submergedPct)).toEqual([75, 100]);
    expect(detectWaterLavaWarnings(draft(), {}, null, boxes).map(w => w.severity))
      .toEqual(['warning', 'critical']);
  });

  it('warns when the map disables deformation or water', () => {
    const state = { ...draft(), waterLevel: -40 };
    const terrain = { ...native, voidWater: true, notDeformable: true };
    expect(isLavaEffectivelyActive(state, terrain)).toBe(false);
    expect(detectWaterLavaWarnings(state, {}, terrain, []).map(w => w.code))
      .toEqual(['deformation', 'void_water']);
    expect(detectWaterLavaWarnings(state, { disablemapdamage: '1' }, null, [])[0].code).toBe('deformation');
  });
});
