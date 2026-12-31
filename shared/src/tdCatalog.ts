import type {
  BarMutatorUnitSummary,
  TdDifficultyId,
  TdDomainId,
  TdLayoutId,
  TdPrepMode,
  TdTowerCategory,
  TdWavePresetId,
} from './contracts/units.js';

export const TD_MAP_NAME = 'Full Metal Plate 1.7';
export const TD_MAP_FILE_NAME = 'full_metal_plate_1.7.sd7';
export const TD_MODE_PACK_ID = 'tower-defense';
export const TD_VERSUS_MIN_PLAYERS = 2;
export const TD_VERSUS_MAX_PLAYERS = 16;
// The one hostile team serves all lanes. A late wave can schedule over 200 enemies per lane.
export const TD_VERSUS_MAX_UNITS = '5000';

export const PIER_MAP = {
  name: 'Whaletail Pier 1.0',
  version: '1.0',
  fileName: 'whaletail_pier_1.0.sd7',
  sizeBytes: 7479632,
  sha256: '062cd89c11a1b6196c9d9e7b41ef0b5541e20e9e08eacd67cccf1eaa08a70c9d',
} as const;

export function tdMapForLayout(layout?: string) {
  return layout === 'whaletail_pier'
    ? PIER_MAP
    : { name: TD_MAP_NAME, fileName: TD_MAP_FILE_NAME };
}

export const SKYFAIR_TOWERS = [
  'springneedle', 'spoolspinner', 'confettimortar', 'rivetpress', 'kitereel', 'skylance', 'lanternhouse',
].map(name => 'zzz_skyfair_' + name);
export const SKYFAIR_CREEPS = [
  'pip', 'twinpod', 'concertina', 'carousel', 'button', 'whistler',
  'clamp', 'mistbell', 'skimmer', 'manta', 'drummajor', 'grandwhale',
].map(name => 'zzz_skyfair_' + name);
export const SKYFAIR_UNITS = [...SKYFAIR_TOWERS, ...SKYFAIR_CREEPS];

export interface TdLayoutInfo {
  readonly id: TdLayoutId;
  readonly name: string;
  readonly description: string;
}

export const TD_LAYOUTS: readonly TdLayoutInfo[] = [
  {
    id: 'serpentine',
    name: 'Serpentine',
    description: 'Classic 4-leg switchback winding back and forth across shared central build terraces.',
  },
  {
    id: 'spiral',
    name: 'Spiral',
    description: 'Inward vortex converging toward the central exit core with layered perimeter fire.',
  },
  {
    id: 'dual_merge',
    name: 'Dual Merge',
    description: 'Two outer spawn lanes merging into one high-traffic central kill-zone spine.',
  },
  {
    id: 'u_bend',
    name: 'U-Bend Gauntlet',
    description: 'Long central build island surrounded by a wide perimeter gauntlet track.',
  },
  {
    id: 'whaletail_pier',
    name: 'Whaletail Pier',
    description: `Two outer hooks and a central terrace. ${(PIER_MAP.sizeBytes / 1048576).toFixed(1)} MiB automatic download.`,
  },
];

export const TD_VERSUS_LAYOUT: TdLayoutInfo = {
  id: 'versus',
  name: 'Versus Lanes',
  description: 'The arena creates one lane per defender at launch. Everyone faces identical endless waves. The last player standing wins.',
};

export interface TdDomainInfo {
  readonly id: TdDomainId;
  readonly name: string;
  readonly description: string;
  readonly required?: boolean;
}

export const TD_DOMAINS: readonly TdDomainInfo[] = [
  {
    id: 'standard',
    name: 'Standard',
    description: 'Balanced ground infantry and tanks forming the backbone of waves.',
    required: true,
  },
  {
    id: 'swarm',
    name: 'Swarm',
    description: 'High-count low-HP packs that punish single-target defenses.',
  },
  {
    id: 'fast',
    name: 'Fast',
    description: 'High-speed raiders that slip past slow-turning or short-range turrets.',
  },
  {
    id: 'armored',
    name: 'Armored',
    description: 'Heavy-hull tanks requiring sustained or burst high-damage towers.',
  },
  {
    id: 'stealth',
    name: 'Stealth',
    description: 'Cloaked infiltrators revealed by detectors or Juno Pulse.',
  },
  {
    id: 'air',
    name: 'Air',
    description: 'Flying gunships and bombers flying directly over walls along air lanes.',
  },
  {
    id: 'boss',
    name: 'Boss',
    description: 'Massive milestone dreadnoughts costing 5 lives if they leak.',
  },
];

export interface TdTowerCategoryInfo {
  readonly id: TdTowerCategory;
  readonly name: string;
  readonly description: string;
}

export const TD_TOWER_CATEGORIES: readonly TdTowerCategoryInfo[] = [
  {
    id: 'basic',
    name: 'Basic',
    description: 'Affordable early-wave laser and lightning turrets.',
  },
  {
    id: 'splash',
    name: 'Splash',
    description: 'Area-effect plasma batteries for clearing dense swarms.',
  },
  {
    id: 'heavy',
    name: 'Heavy',
    description: 'High-damage tachyon and laser fortresses for armored and boss targets.',
  },
  {
    id: 'anti_air',
    name: 'Anti-Air',
    description: 'Dedicated flak and SAM batteries for intercepting air waves.',
  },
  {
    id: 'support',
    name: 'Support',
    description: 'Detectors reveal stealth infiltrators over a wider area as they rank up.',
  },
];

export interface TdWavePresetInfo {
  readonly id: TdWavePresetId;
  readonly name: string;
  readonly waves: number;
  readonly description: string;
}

export const TD_WAVE_PRESETS: readonly TdWavePresetInfo[] = [
  {
    id: 'quick_15',
    name: 'Quick 15',
    waves: 15,
    description: 'Fast 15-wave sprint with escalating special domains and Wave 10/15 bosses.',
  },
  {
    id: 'standard_30',
    name: 'Standard 30',
    waves: 30,
    description: 'Full 30-wave campaign with multi-domain combos and milestone bosses.',
  },
  {
    id: 'endless',
    name: 'Endless',
    waves: 0,
    description: 'Unlimited escalating waves until your co-op defenses are overwhelmed.',
  },
];

export interface TdDifficultyInfo {
  readonly id: TdDifficultyId;
  readonly name: string;
  readonly hpMult: number;
  readonly bountyMult: number;
  readonly startMetal: number;
  readonly lives: number;
  readonly description: string;
}

export const TD_DIFFICULTIES: readonly TdDifficultyInfo[] = [
  {
    id: 'casual',
    name: 'Casual',
    hpMult: 0.75,
    bountyMult: 1.15,
    startMetal: 750,
    lives: 30,
    description: 'Generous starting metal, 30 lives, and softer creep HP scaling.',
  },
  {
    id: 'normal',
    name: 'Normal',
    hpMult: 1.0,
    bountyMult: 1.0,
    startMetal: 600,
    lives: 20,
    description: 'Balanced co-op baseline with 600 metal and 20 shared lives.',
  },
  {
    id: 'hard',
    name: 'Hard',
    hpMult: 1.35,
    bountyMult: 0.95,
    startMetal: 525,
    lives: 15,
    description: 'Tougher waves, tighter economy, and 15 lives.',
  },
  {
    id: 'insane',
    name: 'Insane',
    hpMult: 1.75,
    bountyMult: 0.9,
    startMetal: 450,
    lives: 10,
    description: 'Brutal creep HP and only 10 lives for veteran defenders.',
  },
];

export interface TdPrepModeInfo {
  readonly id: TdPrepMode;
  readonly name: string;
  readonly description: string;
}

export const TD_PREP_MODES: readonly TdPrepModeInfo[] = [
  {
    id: 'timed',
    name: 'Timed',
    description: 'Counts down the prep timer between waves (or Send Now for an early bonus).',
  },
  {
    id: 'manual',
    name: 'Manual',
    description: 'Pauses between waves until a defender clicks Send Next Wave.',
  },
  {
    id: 'auto',
    name: 'Auto',
    description: 'Launches the next wave automatically after a short 3s breather.',
  },
];

export interface TdBuiltinTowerDef {
  readonly id: string;
  readonly sourceUnitDef: string;
  readonly name: string;
  readonly category: TdTowerCategory;
  readonly cost: number;
  readonly footprint: readonly [number, number];
  readonly counters: readonly TdDomainId[];
  readonly rangeOverride?: number;
  readonly levelCostMult: number;
  readonly description: string;
}

export const TD_BUILTIN_TOWERS: readonly TdBuiltinTowerDef[] = [
  {
    id: 'zzz_td_twr_llt',
    sourceUnitDef: 'armllt',
    name: 'Light Laser',
    category: 'basic',
    cost: 85,
    footprint: [2, 2],
    counters: ['standard', 'fast'],
    levelCostMult: 0.6,
    description: 'Fast-tracking light laser turret for early waves and fast raiders.',
  },
  {
    id: 'zzz_td_twr_twin',
    sourceUnitDef: 'corhllt',
    name: 'Twin Guard',
    category: 'basic',
    cost: 145,
    footprint: [2, 2],
    counters: ['standard', 'swarm', 'fast'],
    levelCostMult: 0.6,
    description: 'Dual-barrel laser turret excelling against mixed early waves.',
  },
  {
    id: 'zzz_td_twr_hlt',
    sourceUnitDef: 'armhlt',
    name: 'Heavy Laser',
    category: 'basic',
    cost: 260,
    footprint: [2, 2],
    counters: ['standard', 'armored'],
    levelCostMult: 0.65,
    description: 'Twin heavy laser tower with strong mid-range DPS.',
  },
  {
    id: 'zzz_td_twr_claw',
    sourceUnitDef: 'armclaw',
    name: "Dragon's Claw",
    category: 'basic',
    cost: 220,
    footprint: [2, 2],
    counters: ['standard', 'swarm'],
    levelCostMult: 0.65,
    description: 'Close-range lightning turret that arcs through clusters.',
  },
  {
    id: 'zzz_td_twr_guard',
    sourceUnitDef: 'armguard',
    name: 'Gauntlet Plasma',
    category: 'splash',
    cost: 480,
    footprint: [3, 3],
    counters: ['standard', 'swarm'],
    levelCostMult: 0.65,
    description: 'Twin plasma battery shelling wide AoE salvos over walls.',
  },
  {
    id: 'zzz_td_twr_pun',
    sourceUnitDef: 'corpun',
    name: 'Agitator Plasma',
    category: 'splash',
    cost: 620,
    footprint: [3, 3],
    counters: ['standard', 'swarm', 'armored'],
    levelCostMult: 0.65,
    description: 'Heavy plasma artillery pounding dense armored packs.',
  },
  {
    id: 'zzz_td_twr_pb',
    sourceUnitDef: 'armpb',
    name: 'Pit Bull',
    category: 'heavy',
    cost: 420,
    footprint: [2, 2],
    counters: ['standard', 'armored'],
    levelCostMult: 0.65,
    description: 'Compact gauss cannon firing high-velocity armor-piercing rounds.',
  },
  {
    id: 'zzz_td_twr_vipe',
    sourceUnitDef: 'corvipe',
    name: 'Scorpion',
    category: 'heavy',
    cost: 680,
    footprint: [3, 3],
    counters: ['armored', 'boss'],
    levelCostMult: 0.7,
    description: 'Precision heavy laser battery built to crack armored tanks.',
  },
  {
    id: 'zzz_td_twr_anni',
    sourceUnitDef: 'armanni',
    name: 'Pulsar',
    category: 'heavy',
    cost: 1550,
    footprint: [4, 4],
    counters: ['armored', 'boss'],
    levelCostMult: 0.75,
    description: 'Long-range tachyon accelerator delivering devastating single-target bursts.',
  },
  {
    id: 'zzz_td_twr_doom',
    sourceUnitDef: 'cordoom',
    name: 'Bulwark',
    category: 'heavy',
    cost: 2200,
    footprint: [4, 4],
    counters: ['standard', 'armored', 'boss'],
    levelCostMult: 0.75,
    description: 'Tri-beam doomsday fortress shredding bosses and heavy columns.',
  },
  {
    id: 'zzz_td_twr_flak',
    sourceUnitDef: 'armflak',
    name: 'Arbalest Flak',
    category: 'anti_air',
    cost: 480,
    footprint: [3, 3],
    counters: ['air'],
    levelCostMult: 0.65,
    description: 'Rapid-fire AoE flak cannon shredding clustered air squadrons.',
  },
  {
    id: 'zzz_td_twr_cir',
    sourceUnitDef: 'armcir',
    name: 'Chainsaw',
    category: 'anti_air',
    cost: 340,
    footprint: [3, 3],
    counters: ['air'],
    levelCostMult: 0.65,
    description: 'High-rate-of-fire AA missile battery for fast air intercept.',
  },
  {
    id: 'zzz_td_twr_mercury',
    sourceUnitDef: 'armmercury',
    name: 'Mercury AA',
    category: 'anti_air',
    cost: 950,
    footprint: [4, 4],
    counters: ['air', 'boss'],
    rangeOverride: 1600,
    levelCostMult: 0.7,
    description: 'Long-range heavy SAM launcher tuned to 1600 elmo arena coverage.',
  },
  {
    id: 'zzz_td_twr_sensor',
    sourceUnitDef: 'armrad',
    name: 'Sensor Beacon',
    category: 'support',
    cost: 150,
    footprint: [2, 2],
    counters: ['stealth'],
    levelCostMult: 0.5,
    description: 'Reveals cloaked creeps within 650 elmos. Ranks extend range.',
  },
];

export interface TdBuiltinCreepDef {
  readonly id: string;
  readonly sourceUnitDef: string;
  readonly name: string;
  readonly domains: readonly TdDomainId[];
  readonly tier: number;
  readonly baseHp: number;
  readonly baseSpeed: number;
  readonly baseBounty: number;
  readonly livesCost: number;
}

export const TD_BUILTIN_CREEPS: readonly TdBuiltinCreepDef[] = [
  {
    id: 'zzz_td_crp_pawn',
    sourceUnitDef: 'armpw',
    name: 'Pawn',
    domains: ['standard'],
    tier: 1,
    baseHp: 120,
    baseSpeed: 75,
    baseBounty: 8,
    livesCost: 1,
  },
  {
    id: 'zzz_td_crp_mace',
    sourceUnitDef: 'armham',
    name: 'Mace',
    domains: ['standard'],
    tier: 2,
    baseHp: 320,
    baseSpeed: 62,
    baseBounty: 16,
    livesCost: 1,
  },
  {
    id: 'zzz_td_crp_stout',
    sourceUnitDef: 'armstump',
    name: 'Stout',
    domains: ['standard'],
    tier: 3,
    baseHp: 620,
    baseSpeed: 68,
    baseBounty: 26,
    livesCost: 1,
  },
  {
    id: 'zzz_td_crp_bull',
    sourceUnitDef: 'armbull',
    name: 'Bull',
    domains: ['standard', 'armored'],
    tier: 4,
    baseHp: 1250,
    baseSpeed: 58,
    baseBounty: 44,
    livesCost: 2,
  },
  {
    id: 'zzz_td_crp_tick',
    sourceUnitDef: 'armflea',
    name: 'Tick',
    domains: ['swarm'],
    tier: 1,
    baseHp: 55,
    baseSpeed: 96,
    baseBounty: 4,
    livesCost: 1,
  },
  {
    id: 'zzz_td_crp_blitz',
    sourceUnitDef: 'armflash',
    name: 'Blitz',
    domains: ['fast'],
    tier: 2,
    baseHp: 165,
    baseSpeed: 125,
    baseBounty: 12,
    livesCost: 1,
  },
  {
    id: 'zzz_td_crp_mammoth',
    sourceUnitDef: 'corsumo',
    name: 'Mammoth',
    domains: ['armored'],
    tier: 3,
    baseHp: 2400,
    baseSpeed: 40,
    baseBounty: 65,
    livesCost: 2,
  },
  {
    id: 'zzz_td_crp_tzar',
    sourceUnitDef: 'corgol',
    name: 'Tzar',
    domains: ['armored'],
    tier: 4,
    baseHp: 4200,
    baseSpeed: 36,
    baseBounty: 95,
    livesCost: 3,
  },
  {
    id: 'zzz_td_crp_gremlin',
    sourceUnitDef: 'armgremlin',
    name: 'Gremlin',
    domains: ['stealth'],
    tier: 2,
    baseHp: 260,
    baseSpeed: 78,
    baseBounty: 20,
    livesCost: 1,
  },
  {
    id: 'zzz_td_crp_ghost',
    sourceUnitDef: 'armspy',
    name: 'Ghost',
    domains: ['stealth', 'fast'],
    tier: 3,
    baseHp: 380,
    baseSpeed: 92,
    baseBounty: 28,
    livesCost: 1,
  },
  {
    id: 'zzz_td_crp_falcon',
    sourceUnitDef: 'armfig',
    name: 'Falcon',
    domains: ['air', 'fast'],
    tier: 1,
    baseHp: 210,
    baseSpeed: 115,
    baseBounty: 16,
    livesCost: 1,
  },
  {
    id: 'zzz_td_crp_banshee',
    sourceUnitDef: 'armkam',
    name: 'Banshee',
    domains: ['air'],
    tier: 2,
    baseHp: 340,
    baseSpeed: 95,
    baseBounty: 22,
    livesCost: 1,
  },
  {
    id: 'zzz_td_crp_roughneck',
    sourceUnitDef: 'armbrawl',
    name: 'Roughneck',
    domains: ['air', 'armored'],
    tier: 3,
    baseHp: 780,
    baseSpeed: 78,
    baseBounty: 40,
    livesCost: 2,
  },
  {
    id: 'zzz_td_crp_dragon',
    sourceUnitDef: 'corcrwh',
    name: 'Dragon',
    domains: ['air', 'boss'],
    tier: 4,
    baseHp: 2800,
    baseSpeed: 62,
    baseBounty: 120,
    livesCost: 3,
  },
  {
    id: 'zzz_td_crp_titan',
    sourceUnitDef: 'armbanth',
    name: 'Titan',
    domains: ['boss', 'armored'],
    tier: 4,
    baseHp: 9000,
    baseSpeed: 44,
    baseBounty: 280,
    livesCost: 5,
  },
  {
    id: 'zzz_td_crp_juggernaut',
    sourceUnitDef: 'corkorg',
    name: 'Juggernaut',
    domains: ['boss', 'armored'],
    tier: 5,
    baseHp: 16500,
    baseSpeed: 38,
    baseBounty: 450,
    livesCost: 5,
  },
];

export const TD_DEFAULT_MOD_OPTIONS: Readonly<Record<string, string>> = {
  td_mode: '1',
  td_variant: 'coop',
  td_sabotage: '0',
  td_tower_evolutions: '1',
  td_layout: 'serpentine',
  td_difficulty: 'normal',
  td_wave_preset: 'standard_30',
  td_domains: TD_DOMAINS.map((d) => d.id).join(','),
  td_enabled_towers: TD_BUILTIN_TOWERS.map((t) => t.id).join(','),
  td_creep_pack: 'builtin',
  td_start_metal: '600',
  td_lives: '20',
  td_director: 'off',
  td_prep_seconds: '20',
  td_prep_mode: 'timed',
  deathmode: 'neverend',
  globallos: '1',
};

export function tdPrepSecondsDefault(variant?: string): string {
  return variant === 'versus' ? '8' : TD_DEFAULT_MOD_OPTIONS.td_prep_seconds;
}

export const TD_VERSUS_LOCKED_OPTIONS = {
  td_layout: 'versus',
  td_wave_preset: 'endless',
  td_prep_mode: 'timed',
  td_creep_pack: 'builtin',
} as const;

export const SKYFAIR_OPTIONS = {
  ...TD_DEFAULT_MOD_OPTIONS,
  td_layout: 'whaletail_pier',
  td_creep_pack: 'skyfair',
  td_enabled_towers: SKYFAIR_TOWERS.join(','),
  td_wave_preset: 'quick_15',
} as const;

export function parseTdCsvList(
  raw: string | undefined,
  fallback: readonly string[],
): string[] {
  if (typeof raw !== 'string') {
    return [...fallback];
  }
  if (!raw.trim()) {
    return [];
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(',')) {
    const trimmed = part.trim();
    if (!trimmed || seen.has(trimmed)) {
      continue;
    }
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

export function detectTdDomainCoverageWarnings(
  enabledTowerIds: readonly string[],
  enabledDomains: readonly TdDomainId[],
  customUnits?: readonly BarMutatorUnitSummary[],
): string[] {
  const enabledSet = new Set(enabledTowerIds);
  const warnings: string[] = [];

  if (enabledSet.size === 0) {
    warnings.push('No towers are enabled; defenders will not be able to build any defenses.');
    return warnings;
  }

  const activeTowers: Array<{
    id: string;
    category: TdTowerCategory;
    counters: readonly TdDomainId[];
  }> = [];

  for (const tower of TD_BUILTIN_TOWERS) {
    if (enabledSet.has(tower.id)) {
      activeTowers.push({
        id: tower.id,
        category: tower.category,
        counters: tower.counters,
      });
    }
  }

  for (const unit of customUnits ?? []) {
    if (unit.td?.role === 'tower' && enabledSet.has(unit.id)) {
      activeTowers.push({
        id: unit.id,
        category: unit.td.category,
        counters: unit.td.counters ?? [],
      });
    }
  }

  if (enabledDomains.includes('air')) {
    const hasAntiAir = activeTowers.some(
      (t) => t.category === 'anti_air' || t.counters.includes('air'),
    );
    if (!hasAntiAir) {
      warnings.push(
        'Air waves are enabled, but no Anti-Air tower is enabled in the roster.',
      );
    }
  }

  if (enabledDomains.includes('stealth')) {
    const hasStealthReveal = activeTowers.some((t) =>
      t.counters.includes('stealth'),
    );
    if (!hasStealthReveal) {
      warnings.push(
        'Stealth waves are enabled, but no Stealth-detecting tower (e.g., Sensor Beacon) is enabled.',
      );
    }
  }

  return warnings;
}

export const RTD_MODE_PACK_ID = 'reverse-td';
export const RTD_MAP_NAME = TD_MAP_NAME;
export const RTD_MAX_PLAYERS = 4;
export const RTD_STYLES = ['coop', 'versus'] as const;
export const RTD_DIFFICULTIES = ['easy', 'normal', 'hard'] as const;
export const RTD_LENGTHS = ['6', '10', 'endless'] as const;
export const RTD_DEFAULT_MOD_OPTIONS = Object.freeze({
  rtd_style: 'coop',
  rtd_difficulty: 'normal',
  rtd_length: '6',
} satisfies Record<string, string>);
