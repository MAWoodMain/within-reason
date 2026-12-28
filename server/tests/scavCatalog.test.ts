import { describe, expect, it } from 'vitest';
import {
  SCAV_DEFAULT_MOD_OPTIONS,
  SCAV_OPTIONS,
  SCAV_PRESETS,
  SCAV_SECTIONS,
  SCAV_STRIKES,
  estimateScavTiming,
  getScavPreset,
  isUnitEnabledForMode,
  normalizeScavOptions,
} from '@within-reason/shared';

describe('Scavenger Siege catalog', () => {
  it('offers complete, distinct presets that survive validation and round-trip to the lobby', () => {
    const keys = SCAV_OPTIONS.map(option => option.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(new Set(SCAV_OPTIONS.map(option => option.section))).toEqual(new Set(SCAV_SECTIONS.map(section => section.key)));
    for (const preset of SCAV_PRESETS) {
      expect(Object.keys(preset.modOptions).sort()).toEqual([...keys, 'scav_siege'].sort());
      expect(normalizeScavOptions(preset.modOptions)).toEqual(preset.modOptions);
      expect(getScavPreset(preset.modOptions)?.id).toBe(preset.id);
    }
    expect(getScavPreset({})?.id).toBe('siege');
    expect(getScavPreset({ scav_boss_count: '19' })).toBeUndefined();
  });

  it.each([
    ['endless', { scav_endless: '1' }],
    ['outpost', { scav_difficulty: 'easy', scav_graceperiodmult: '1.5', siege_wave_titans: '0' }],
    ['onslaught', { scav_difficulty: 'hard', scav_spawncountmult: '2', scav_boss_count: '2' }],
    ['foundry', {
      startmetal: '10000', startenergy: '10000', multiplier_resourceincome: '1.3', scav_boss_count: '3',
      commanderbuildersenabled: 'enabled', assistdronesenabled: 'enabled', unit_restrictions_nonukes: '1',
    }],
  ] as const)('applies the advertised settings for %s', (id, expected) => {
    expect(SCAV_PRESETS.find(preset => preset.id === id)?.modOptions).toMatchObject(expected);
  });

  it('fills defaults, canonicalizes decimal inputs and keeps changes local to one room', () => {
    const options = normalizeScavOptions({ scav_boss_count: '2.0', siege_hp: '0.750', scav_endless: '1' });
    expect(options).toEqual({ ...SCAV_DEFAULT_MOD_OPTIONS, scav_boss_count: '2', siege_hp: '0.75', scav_endless: '1' });
    options.scav_difficulty = 'epic';
    expect(normalizeScavOptions({})).toMatchObject({
      scav_siege: '1', scav_difficulty: 'normal', scav_boss_count: '1', scav_endless: '0', siege_hp: '1',
    });
  });

  it('lets hosts turn off each strike independently of regular waves', () => {
    expect(SCAV_STRIKES.map(strike => strike.anger)).toEqual([15, 35, 55, 80]);
    for (const { key } of SCAV_STRIKES) {
      expect(SCAV_DEFAULT_MOD_OPTIONS[key]).toBe('1');
      expect(normalizeScavOptions({ [key]: '0' })).toEqual({ ...SCAV_DEFAULT_MOD_OPTIONS, [key]: '0' });
    }
  });

  // Native ranges and choices from BAR modoptions.lua, including the two exposed beacon placements.
  it('accepts the native endpoints and both beacon placements', () => {
    const min = {
      scav_scavstart: 'initialbox', scav_boss_count: '1', scav_bosstimemult: '0.1',
      scav_spawncountmult: '1', scav_spawntimemult: '1', scav_graceperiodmult: '0.1',
    };
    const max = {
      scav_scavstart: 'avoid', scav_boss_count: '20', scav_bosstimemult: '2',
      scav_spawncountmult: '5', scav_spawntimemult: '5', scav_graceperiodmult: '3',
    };
    expect(normalizeScavOptions(min)).toMatchObject(min);
    expect(normalizeScavOptions(max)).toMatchObject(max);
  });

  it('preserves zero starting resources and independent economy, weapon and roster choices', () => {
    const overrides = {
      startmetal: '0', startenergy: '10000', multiplier_resourceincome: '1.3', multiplier_energyconversion: '2',
      multiplier_builddistance: '0.5', multiplier_weaponrange: '1.7', multiplier_shieldpower: '10',
      experimentalextraunits: '0', scavunitsforplayers: '1',
      commanderbuildersenabled: 'enabled', assistdronesenabled: 'disabled', unit_restrictions_nonukes: '1',
    };
    expect(normalizeScavOptions(overrides)).toMatchObject(overrides);
  });

  it.each(['unchanged', 'absorbeverything', 'bounceplasma', 'bounceeverything'])('accepts the BAR shield choice %s', choice => {
    expect(normalizeScavOptions({ experimentalshields: choice }).experimentalshields).toBe(choice);
  });

  it.each([
    ['scav_siege', '0'], ['scav_endless', 'true'], ['siege_salvage', '2'],
    ['scav_difficulty', 'survival'], ['scav_scavstart', 'alwaysbox'],
    ['scav_boss_count', '21'], ['scav_boss_count', '1.5'], ['scav_spawncountmult', '0'],
    ['scav_graceperiodmult', '0.15'], ['scav_spawntimemult', '5.1'], ['scav_bosstimemult', '0'],
    ['startenergy', '-1'], ['startmetal', '10001'], ['multiplier_energyconversion', '2.1'], ['multiplier_weaponrange', '0.4'],
    ['commanderbuildersenabled', '1'], ['assistdronesenabled', '0'], ['experimentalshields', 'absorbplasma'],
    ['siege_hp', '0.6'], ['siege_boss_hp', '10.25'], ['siege_hp', 'NaN'], ['siege_hp', '1e0'],
    ['siege_hp', ''], ['siege_hp', '1;'], ['unknown', '1'], ['constructor', '1'], ['__proto__', '1'],
  ])('rejects invalid %s=%s', (key, value) => {
    expect(() => normalizeScavOptions({ [key]: value })).toThrow();
  });

  it('rejects malformed options instead of coercing non-string values', () => {
    for (const raw of [null, [], { scav_endless: true }, { scav_boss_count: 1 }, { scav_difficulty: ['normal'] }]) {
      expect(() => normalizeScavOptions(raw as unknown as Record<string, string>)).toThrow();
    }
  });

  // BAR scav_spawn_defs.lua defines the clock by difficulty. scav_spawner_defense.lua adds grace.
  it.each([
    ['veryeasy', 360, 65], ['easy', 240, 60], ['normal', 180, 55],
    ['hard', 160, 50], ['veryhard', 140, 45], ['epic', 120, 40],
  ] as const)('includes grace once in the %s boss estimate and scales each phase separately', (difficulty, grace, minutes) => {
    const options = normalizeScavOptions({
      scav_difficulty: difficulty, scav_graceperiodmult: '1.5', scav_bosstimemult: '0.5', scav_spawntimemult: '3',
    });
    expect(estimateScavTiming(options)).toEqual({ graceSeconds: grace * 1.5, bossSeconds: grace * 1.5 + minutes * 30 });
  });

  it('allows standard and legacy units in Siege while keeping other mode rosters isolated', () => {
    expect(isUnitEnabledForMode({}, 'scav')).toBe(true);
    expect(isUnitEnabledForMode({ modes: ['standard'] }, 'scav')).toBe(true);
    expect(isUnitEnabledForMode({ modes: ['scav'] }, 'scav')).toBe(true);
    expect(isUnitEnabledForMode({ modes: ['td', 'moba', 'internal'] }, 'scav')).toBe(false);
    expect(isUnitEnabledForMode({ modes: ['scav'] }, 'standard')).toBe(false);
    expect(isUnitEnabledForMode({ modes: ['standard'] }, 'td')).toBe(false);
  });
});
