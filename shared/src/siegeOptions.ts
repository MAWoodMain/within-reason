export const SIEGE_MODE_PACK_ID = 'raptor-siege';

export const SIEGE_WAVES = [
  { id: 'swarm', name: 'Swarm', description: 'Packs of fast swarmers cross rough terrain.', anger: 0 },
  { id: 'air', name: 'Air Raid', description: 'Gunships fly over ground defenses.', anger: 15 },
  { id: 'assault', name: 'Assault', description: 'Armored Raptors scale steep slopes.', anger: 30 },
  { id: 'artillery', name: 'Artillery', description: 'Long-range artillery shells defensive lines.', anger: 45 },
  { id: 'matriarch', name: 'Matriarch', description: 'A giant matriarch leads a swarmer escort.', anger: 60 },
  { id: 'bombers', name: 'Bombers', description: 'Acid bombers strike clustered targets.', anger: 75 },
];

export const SIEGE_LIMITS = {
  siege_queens: { min: 1, max: 100, step: 1 },
  siege_queen_hp: { min: 0.1, max: 10, step: 0.1 },
  siege_hp: { min: 0.1, max: 10, step: 0.1 },
  siege_grace: { min: 1, max: 12, step: 1 },
  siege_income: { min: 0.1, max: 10, step: 0.1 },
  siege_build: { min: 0.1, max: 10, step: 0.1 },
  siege_range: { min: 0.5, max: 10, step: 0.1 },
  siege_spawn: { min: 1, max: 5, step: 1 },
};

type Options = Record<string, string>;

function preset(id: string, name: string, description: string, overrides: Options = {}) {
  const options: Options = {
    siege_preset: id,
    siege_queens: '12',
    siege_queen_hp: '1.3',
    siege_hp: '1.3',
    siege_grace: '8',
    siege_income: '1',
    siege_build: '1',
    siege_range: '1.5',
    siege_economy: 'classic',
    siege_conversion_only: '0',
    siege_waves: SIEGE_WAVES.map(wave => wave.id).join(','),
    siege_support: '1',
    siege_spawn: '3',
    siege_nukes: '0',
    ...overrides,
  };
  return { id, name, description, options };
}

const normal = preset('normal', 'Normal', 'Face triple waves and 12 Epic queens. All Raptors have 30% more health.');
export const SIEGE_PRESETS = [
  preset('easy', 'Easy', 'Face 8 queens on Normal difficulty with 50% more income and build power.', {
    siege_queens: '8', siege_queen_hp: '1', siege_hp: '1', siege_grace: '10', siege_spawn: '1',
    siege_income: '1.5', siege_build: '1.5',
  }),
  normal,
  preset('hard', 'Hard', 'Hold off 4× waves and 20 Epic queens. All Raptors have double health.', {
    siege_queens: '20', siege_spawn: '4', siege_grace: '6', siege_queen_hp: '2', siege_hp: '2',
  }),
  preset('insane', 'Insane', 'Survive 5× waves and defeat 100 Epic queens. All Raptors have double health.', {
    siege_queens: '100', siege_spawn: '5', siege_grace: '4', siege_queen_hp: '2', siege_hp: '2',
  }),
  preset('evolving', 'Evolving', 'Face triple waves and 12 Epic queens. Income rises 5% each minute until it doubles.', {
    siege_economy: 'evolving',
  }),
];

/** Only return lobby controls. Engine settings are derived server-side at launch. */
export function normalizeSiegeOptions(input: Options): Options {
  const selected = SIEGE_PRESETS.find(p => p.id === input.siege_preset) ?? normal;
  const options = { ...selected.options };
  for (const [key, { min, max, step }] of Object.entries(SIEGE_LIMITS)) {
    const value = input[key];
    if (typeof value !== 'string' || !value.trim()) continue;
    const number = Number(value);
    if (!Number.isFinite(number)) continue;
    const scale = 1 / step;
    options[key] = String(Math.round(Math.max(min, Math.min(number, max)) * scale) / scale);
  }
  for (const key of ['siege_support', 'siege_nukes', 'siege_conversion_only']) {
    if (input[key] === '0' || input[key] === '1') options[key] = input[key];
  }
  if (input.siege_economy === 'classic' || input.siege_economy === 'evolving') {
    options.siege_economy = input.siege_economy;
  }
  if (input.siege_waves === 'none') {
    options.siege_waves = 'none';
  } else if (typeof input.siege_waves === 'string') {
    const requested = new Set(input.siege_waves.split(',').map(id => id.trim()));
    const enabled = SIEGE_WAVES.filter(wave => requested.has(wave.id));
    if (enabled.length) options.siege_waves = enabled.map(wave => wave.id).join(',');
  }
  return options;
}

export function siegeModOptions(input: Options): Options {
  const options = normalizeSiegeOptions(input);
  const easy = options.siege_preset === 'easy';
  // Stock Normal grants seven minutes of grace, Epic grants four.
  const graceMinutes = easy ? 7 : 4;
  return {
    ...options,
    raptor_difficulty: easy ? 'normal' : 'epic',
    raptor_raptorstart: 'initialbox',
    // BAR's T2 gunship currently has default armor, reducing flak hits to 1 damage.
    // The server always supplies this exact table, independent of lobby input.
    tweakunits: btoa('{raptor_air_gunship_basic_t2_v1={customparams={armordef="vtol"}}}').replace(/=/g, '_'),
    draft_mode: 'disabled',
    raptor_endless: '0',
    raptor_queen_count: options.siege_queens,
    raptor_queentimemult: '1.3',
    raptor_graceperiodmult: String(Number(options.siege_grace) / graceMinutes),
    raptor_spawncountmult: options.siege_spawn,
    startmetal: '10000',
    startenergy: '10000',
    startmetalstorage: '10000',
    startenergystorage: '10000',
    commanderbuildersenabled: 'enabled',
    multiplier_resourceincome: options.siege_income,
    multiplier_buildpower: options.siege_build,
    multiplier_builddistance: options.siege_range,
    unit_restrictions_noextractors: options.siege_conversion_only,
    unit_restrictions_nonukes: options.siege_nukes === '1' ? '0' : '1',
  };
}
