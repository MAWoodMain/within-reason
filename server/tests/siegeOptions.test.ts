import { describe, expect, it } from 'vitest';
import {
  SIEGE_PRESETS,
  SIEGE_WAVES,
  normalizeSiegeOptions,
  siegeModOptions,
} from '@within-reason/shared';

describe('Hell Raptors settings', () => {
  it('defaults to Normal and ignores foreign or invalid lobby settings', () => {
    const defaults = normalizeSiegeOptions({});
    expect(defaults).toMatchObject({
      siege_preset: 'normal', siege_queens: '12', siege_queen_hp: '1.3', siege_hp: '1.3',
      siege_grace: '8', siege_waves: SIEGE_WAVES.map(wave => wave.id).join(','),
      siege_conversion_only: '0',
      siege_support: '1', siege_nukes: '0', siege_economy: 'classic',
    });
    expect(normalizeSiegeOptions({
      siege_preset: 'unknown', siege_support: 'false', siege_nukes: 'yes', siege_conversion_only: 'true',
      siege_queen_hp: 'Infinity', siege_hp: ' ', siege_queens: '2;foo=3',
      siege_waves: 'missing', siege_economy: '__proto__', tweakdefs: 'no',
    })).toEqual(defaults);
  });

  it.each([
    ['easy', '10', '1', '8', '1'],
    ['normal', '8', '3', '12', '1.3'],
    ['hard', '6', '4', '20', '2'],
    ['insane', '4', '5', '100', '2'],
    ['evolving', '8', '3', '12', '1.3'],
  ])('sets the grace period and pressure for %s', (preset, grace, spawn, queens, hp) => {
    expect(siegeModOptions({ siege_preset: preset })).toMatchObject({
      siege_grace: grace, raptor_spawncountmult: spawn,
      raptor_queentimemult: '1.3', raptor_queen_count: queens,
      siege_hp: hp, siege_queen_hp: hp,
    });
  });

  it.each(['classic', 'evolving'])('derives the extractor ban independently of %s income', economy => {
    for (const value of ['0', '1']) {
      expect(siegeModOptions({
        siege_economy: economy, siege_conversion_only: value,
        unit_restrictions_noextractors: value === '1' ? '0' : '1',
      })).toMatchObject({
        siege_economy: economy, siege_conversion_only: value, unit_restrictions_noextractors: value,
      });
    }
  });

  it.each(SIEGE_PRESETS)('round-trips the $name preset without losing overrides', preset => {
    const defaults = normalizeSiegeOptions({ siege_preset: preset.id });
    expect(defaults).toEqual(preset.options);
    const edited = normalizeSiegeOptions({ ...defaults, siege_grace: '5', siege_waves: 'none' });
    expect(edited).toEqual({ ...defaults, siege_grace: '5', siege_waves: 'none' });
    expect(normalizeSiegeOptions(edited)).toEqual(edited);
    const engine = siegeModOptions(edited);
    const baseMinutes = engine.raptor_difficulty === 'normal' ? 7 : 4;
    expect(Number(engine.raptor_graceperiodmult) * baseMinutes).toBeCloseTo(5);
  });

  it('bounds values, rounds to the control step and orders waves by anger', () => {
    expect(normalizeSiegeOptions({
      siege_queens: '101', siege_hp: '-1', siege_queen_hp: '1.26',
      siege_income: '11', siege_build: '0.26', siege_range: '0.1',
      siege_grace: '0', siege_spawn: '5.8', siege_waves: 'bombers,air,unknown,air',
    })).toMatchObject({
      siege_queens: '100', siege_hp: '0.1', siege_queen_hp: '1.3',
      siege_income: '10', siege_build: '0.3', siege_range: '0.5',
      siege_grace: '1', siege_spawn: '5', siege_waves: 'air,bombers',
    });
  });

  it('derives BAR settings at launch and discards direct engine overrides', () => {
    const engine = siegeModOptions({
      siege_preset: 'hard', siege_income: '1.8', siege_build: '2.5', siege_range: '3',
      raptor_difficulty: 'easy', raptor_queen_count: '1', unit_restrictions_nonukes: '0',
      startmetal: '0', tweakdefs: 'untrusted', tweakunits: 'untrusted',
    });
    expect(engine).toMatchObject({
      draft_mode: 'disabled', raptor_difficulty: 'epic', raptor_queen_count: '20', raptor_graceperiodmult: '1.5',
      raptor_queentimemult: '1.3', raptor_spawncountmult: '4', raptor_endless: '0',
      startmetal: '10000', startenergy: '10000', commanderbuildersenabled: 'enabled',
      multiplier_resourceincome: '1.8', multiplier_buildpower: '2.5', multiplier_builddistance: '3',
      unit_restrictions_nonukes: '1',
    });
    expect(engine).not.toHaveProperty('tweakdefs');
    expect(atob(engine.tweakunits.replace(/_/g, '='))).toBe(
      '{raptor_air_gunship_basic_t2_v1={customparams={armordef="vtol"}}}',
    );
    expect(siegeModOptions({ siege_preset: 'easy', siege_nukes: '1' })).toMatchObject({
      raptor_difficulty: 'normal', raptor_queen_count: '8', unit_restrictions_nonukes: '0',
    });
  });
});
