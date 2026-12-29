import { isFactionCommander, LAST_TOLL_COMMANDER_ID } from './types.js';
import type { BarMutatorUnitSummary, CustomGameMode, ModOptionSchema, ModOptionSection } from './types.js';

export const SCAV_MODE_PACK_ID = 'scavenger-siege';

export function isUnitEnabledForMode(
  unit: Pick<BarMutatorUnitSummary, 'modes'> & { id?: string },
  gameMode: CustomGameMode,
): boolean {
  if (gameMode === 'rtd') return false;
  const modes = unit.modes ?? ['standard'];
  if (gameMode === 'lasttoll') return unit.id === LAST_TOLL_COMMANDER_ID && modes.includes(gameMode);
  // These modes allow complete factions only, never standalone unit additions.
  if (gameMode === 'siege' || gameMode === 'glasswake') {
    return !!unit.id && isFactionCommander(unit.id) && modes.includes(gameMode);
  }
  return modes.includes(gameMode) || (gameMode === 'scav' && modes.includes('standard'));
}

export const SCAV_SECTIONS: readonly ModOptionSection[] = [
  { key: 'waves', name: 'Invasion', desc: 'Set the pace and size of regular Scavenger waves.' },
  { key: 'boss', name: 'Boss fight', desc: 'At 100% anger the bosses arrive. Destroying beacons can bring them out early.' },
  { key: 'strikes', name: 'Special strikes', desc: 'Add attacks at specific boss anger levels. Regular waves continue even with all strikes off.' },
  { key: 'economy', name: 'Economy & construction', desc: 'Higher starting resources and income also speed up the Scavenger waves.' },
  { key: 'military', name: 'Weapons & defenses', desc: 'Weapon and shield multipliers apply to both sides.' },
];

export const SCAV_STRIKES = [
  { key: 'siege_wave_raiders', name: 'Raiders', anger: 15, desc: 'Fast hovercraft rush your perimeter.' },
  { key: 'siege_wave_air', name: 'Air strike', anger: 35, desc: 'Gunships fly over your front line.' },
  { key: 'siege_wave_artillery', name: 'Artillery', anger: 55, desc: 'Escorted rocket launchers shell your defenses.' },
  { key: 'siege_wave_titans', name: 'Titans', anger: 80, desc: 'Heavy amphibious walkers lead a late assault.' },
] as const;

// Base timings from BAR's scav_spawn_defs.lua, before in-game anger gains.
const difficulties = [
  { key: 'veryeasy', name: 'Very easy', graceSeconds: 360, bossMinutes: 65 },
  { key: 'easy', name: 'Easy', graceSeconds: 240, bossMinutes: 60 },
  { key: 'normal', name: 'Normal', graceSeconds: 180, bossMinutes: 55 },
  { key: 'hard', name: 'Hard', graceSeconds: 160, bossMinutes: 50 },
  { key: 'veryhard', name: 'Very hard', graceSeconds: 140, bossMinutes: 45 },
  { key: 'epic', name: 'Epic', graceSeconds: 120, bossMinutes: 40 },
];

export function estimateScavTiming(options: Record<string, string>) {
  const difficulty = difficulties.find(d => d.key === options.scav_difficulty) ?? difficulties[2];
  const graceSeconds = Math.round(difficulty.graceSeconds * Number(options.scav_graceperiodmult ?? 1));
  const bossSeconds = graceSeconds + Math.round(difficulty.bossMinutes * 60 * Number(options.scav_bosstimemult ?? 1));
  return { graceSeconds, bossSeconds };
}

function numeric(
  section: string, key: string, name: string, desc: string, min: number, max: number, step: number, def = 1,
) {
  return { section, key, name, desc, type: 'number' as const, def, min, max, step };
}

function toggle(section: string, key: string, name: string, desc: string, def: boolean) {
  return { section, key, name, desc, type: 'bool' as const, def };
}

// BAR reads these two switches as named list choices instead of booleans.
function commanderSupport(key: string, name: string, desc: string) {
  return {
    section: 'economy', key, name, desc, type: 'list' as const, def: 'disabled',
    items: [
      { key: 'disabled', name: 'Disabled', desc: '' },
      { key: 'enabled', name: 'Enabled', desc },
    ],
  };
}

// Use BAR's modoption keys and ranges directly. Only siege_* options need the mode pack.
export const SCAV_OPTIONS = [
  {
    section: 'waves', key: 'scav_difficulty', name: 'Difficulty', type: 'list', def: 'normal',
    desc: 'Sets the base wave strength, grace period and time to the boss.',
    items: difficulties.map(({ key, name }) => ({ key, name, desc: name })),
  },
  {
    section: 'waves', key: 'scav_scavstart', name: 'Spawn beacons', type: 'list', def: 'initialbox',
    desc: 'Choose where Scavengers can establish new bases.',
    items: [
      { key: 'initialbox', name: 'Growing zone', desc: 'The enemy spawn zone expands over time.' },
      { key: 'avoid', name: 'Anywhere', desc: 'Beacons can appear anywhere away from player units.' },
    ],
  },
  numeric('waves', 'scav_graceperiodmult', 'Grace period', 'Time to build before the first wave.', 0.1, 3, 0.1),
  numeric('waves', 'scav_spawncountmult', 'Wave size', 'Number of Scavengers per wave.', 1, 5, 1),
  numeric('waves', 'scav_spawntimemult', 'Wave frequency', 'Higher values bring waves closer together.', 1, 5, 0.1),
  numeric('waves', 'siege_hp', 'Scavenger health', 'Health of regular Scavengers. Bosses have a separate setting.', 0.5, 5, 0.25),

  numeric('boss', 'scav_bosstimemult', 'Boss timer', 'Time for anger to build after the grace period. Higher values delay the boss.', 0.1, 2, 0.1),
  numeric('boss', 'scav_boss_count', 'Boss count', 'Number of bosses to defeat per cycle.', 1, 20, 1),
  numeric('boss', 'siege_boss_hp', 'Boss health', 'Health of each boss.', 0.5, 10, 0.25),
  toggle('boss', 'scav_endless', 'Endless mode', 'Defeating the bosses starts another, harder invasion.', false),

  ...SCAV_STRIKES.map(({ key, name, desc }) => toggle('strikes', key, name, desc, true)),
  toggle('strikes', 'siege_salvage', 'Salvage votes', 'Defeat Scavengers to vote for supplies or repairs for all surviving defenders.', true),

  numeric('economy', 'startmetal', 'Starting metal', 'Metal per player at the start.', 0, 10000, 1, 1000),
  numeric('economy', 'startenergy', 'Starting energy', 'Energy per player at the start.', 0, 10000, 1, 1000),
  numeric('economy', 'multiplier_resourceincome', 'Resource income', 'Applies on top of individual production multipliers.', 0.1, 10, 0.1),
  numeric('economy', 'multiplier_metalextraction', 'Metal extraction', 'Metal collected by extractors.', 0.1, 10, 0.1),
  numeric('economy', 'multiplier_energyproduction', 'Energy production', 'Energy generated by power plants.', 0.1, 10, 0.1),
  numeric('economy', 'multiplier_energyconversion', 'Energy conversion', 'Metal produced per unit of energy converted.', 0.1, 2, 0.1),
  numeric('economy', 'multiplier_buildpower', 'Build power', 'Construction speed when resources are available.', 0.1, 10, 0.1),
  numeric('economy', 'multiplier_builddistance', 'Build reach', 'Distance at which builders can work.', 0.5, 10, 0.1),
  commanderSupport('commanderbuildersenabled', 'Base builder turret', 'Start with a construction turret near your commander.'),
  commanderSupport('assistdronesenabled', 'Assist drones', 'Give your commander drones to help with construction.'),

  numeric('military', 'multiplier_weaponrange', 'Weapon range', 'How far weapons can fire.', 0.5, 10, 0.1),
  numeric('military', 'multiplier_weapondamage', 'Weapon damage', 'Also affects explosions when units die.', 0.1, 10, 0.1),
  numeric('military', 'multiplier_shieldpower', 'Shield power', 'Shield capacity, regeneration and recharge cost.', 0.1, 10, 0.1),
  numeric('military', 'multiplier_radarrange', 'Radar & sonar', 'Detection range of radar and sonar.', 0.5, 10, 0.1),
  {
    section: 'military', key: 'experimentalshields', name: 'Shield behavior', type: 'list', def: 'unchanged',
    desc: 'Deflecting shields have lower capacity and slower regeneration.',
    items: [
      { key: 'unchanged', name: 'Standard', desc: 'Use normal BAR shield behavior.' },
      { key: 'absorbeverything', name: 'Absorb all', desc: 'Absorb incoming fire.' },
      { key: 'bounceplasma', name: 'Deflect plasma', desc: 'Deflect plasma shots only.' },
      { key: 'bounceeverything', name: 'Deflect all', desc: 'Deflect incoming fire.' },
    ],
  },
  toggle('military', 'unit_restrictions_nonukes', 'Disable nukes', 'Disable nuclear missile silos and anti-nuke defenses.', false),
  toggle('military', 'experimentalextraunits', 'Extra units', 'Add BAR’s expanded roster to the build menu.', true),
  toggle('military', 'scavunitsforplayers', 'Scavenger units', 'Let players build units from BAR’s Scavenger pack.', false),
] satisfies readonly ModOptionSchema[];

export const SCAV_DEFAULT_MOD_OPTIONS: Record<string, string> = {
  scav_siege: '1',
  ...Object.fromEntries(SCAV_OPTIONS.map(option => [
    option.key, option.type === 'bool' ? (option.def ? '1' : '0') : String(option.def),
  ])),
};

const optionsByKey = new Map(SCAV_OPTIONS.map(option => [option.key, option]));

export function normalizeScavOptions(raw: Record<string, string>): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Expected Scavenger Siege settings.');
  }
  const result = { ...SCAV_DEFAULT_MOD_OPTIONS };
  for (const [key, value] of Object.entries(raw)) {
    if (key === 'scav_siege' && value === '1') continue;
    const option = optionsByKey.get(key);
    if (!option) throw new Error(`Scavenger Siege does not support the setting "${key}".`);
    if (typeof value !== 'string') throw new Error(`Invalid value for ${option.name}.`);
    switch (option.type) {
      case 'bool':
        if (value !== '0' && value !== '1') throw new Error(`${option.name} must be 0 or 1.`);
        result[key] = value;
        break;
      case 'list':
        if (!option.items.some(item => item.key === value)) throw new Error(`Invalid choice for ${option.name}.`);
        result[key] = value;
        break;
      case 'number': {
        const number = Number(value);
        // All steps are whole units, tenths or quarters. Check in whole ticks to avoid decimal drift.
        const ticks = number * (1 / option.step);
        if (!/^\d+(?:\.\d{1,2}0*)?$/.test(value) || number < option.min || number > option.max || !Number.isInteger(ticks)) {
          throw new Error(`${option.name} must be between ${option.min} and ${option.max} in steps of ${option.step}.`);
        }
        result[key] = String(number);
        break;
      }
    }
  }
  return result;
}

export interface ScavPreset {
  id: string;
  name: string;
  description: string;
  modOptions: Record<string, string>;
}

export const SCAV_PRESETS: readonly ScavPreset[] = [
  {
    id: 'siege', name: 'Siege', description: 'Face all four special strikes and a single boss on Normal.',
    modOptions: SCAV_DEFAULT_MOD_OPTIONS,
  },
  {
    id: 'outpost', name: 'Outpost', description: 'Learn the ropes with six minutes to build, extra income and lighter attacks.',
    modOptions: normalizeScavOptions({
      scav_difficulty: 'easy', scav_graceperiodmult: '1.5', siege_hp: '0.75', siege_wave_titans: '0',
      multiplier_resourceincome: '1.5', multiplier_buildpower: '1.5', multiplier_builddistance: '1.5',
    }),
  },
  {
    id: 'onslaught', name: 'Onslaught', description: 'Build fast against double waves and two armored bosses on Hard.',
    modOptions: normalizeScavOptions({
      scav_difficulty: 'hard', scav_spawncountmult: '2', scav_boss_count: '2', siege_boss_hp: '1.5',
      multiplier_resourceincome: '2', multiplier_buildpower: '2', multiplier_builddistance: '2', multiplier_shieldpower: '1.5',
    }),
  },
  {
    id: 'foundry', name: 'Foundry', description: 'Start with 10,000 metal and energy, drones and a builder turret. Face three bosses without nukes.',
    modOptions: normalizeScavOptions({
      scav_difficulty: 'veryhard', scav_boss_count: '3', siege_hp: '1.5', siege_boss_hp: '2',
      startmetal: '10000', startenergy: '10000', multiplier_resourceincome: '1.3',
      multiplier_buildpower: '3', multiplier_builddistance: '3',
      commanderbuildersenabled: 'enabled', assistdronesenabled: 'enabled', scavunitsforplayers: '1',
      experimentalshields: 'bounceeverything', unit_restrictions_nonukes: '1',
    }),
  },
  {
    id: 'endless', name: 'Endless', description: 'Start on Hard with faster waves and fight through increasingly tough boss cycles.',
    modOptions: normalizeScavOptions({
      scav_difficulty: 'hard', scav_spawntimemult: '1.2', scav_bosstimemult: '0.6', scav_endless: '1',
      multiplier_resourceincome: '1.5', multiplier_buildpower: '2', multiplier_builddistance: '1.5',
    }),
  },
];

export function getScavPreset(options: Record<string, string>): ScavPreset | undefined {
  return SCAV_PRESETS.find(preset => SCAV_OPTIONS.every(({ key }) =>
    (options[key] ?? SCAV_DEFAULT_MOD_OPTIONS[key]) === preset.modOptions[key],
  ));
}
