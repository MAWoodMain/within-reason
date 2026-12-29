import type { CustomGameMode } from '../gameModes.js';

export type CustomUnitMode = CustomGameMode | 'internal';

export type TdLayoutId = 'serpentine' | 'spiral' | 'dual_merge' | 'u_bend' | 'whaletail_pier' | 'versus';
export type TdVariant = 'coop' | 'versus';
export type TdDomainId =
  | 'standard'
  | 'swarm'
  | 'fast'
  | 'armored'
  | 'stealth'
  | 'air'
  | 'boss';
export type TdTowerCategory =
  | 'basic'
  | 'splash'
  | 'heavy'
  | 'anti_air'
  | 'support';
export type TdWavePresetId = 'quick_15' | 'standard_30' | 'endless';
export type TdDifficultyId = 'casual' | 'normal' | 'hard' | 'insane';
export type TdPrepMode = 'timed' | 'manual' | 'auto';

export interface TdUnitSplitConfig {
  unitId: string;
  count: number;
}

export interface TdTowerManifestConfig {
  role: 'tower';
  category: TdTowerCategory;
  cost: number;
  footprint?: [number, number];
  counters?: TdDomainId[];
  levelCostMult?: number;
  sellRefundRatio?: number;
  packTag?: string;
}

export interface TdCreepManifestConfig {
  role: 'creep';
  domains: TdDomainId[];
  tier: number;
  hp: number;
  speed: number;
  bounty: number;
  livesCost?: number;
  splitInto?: TdUnitSplitConfig;
  packTag?: string;
}

export type TdUnitManifestConfig = TdTowerManifestConfig | TdCreepManifestConfig;
export type MutatorPackKind = 'units' | 'mode';

/**
 * Extensible archive descriptor for future custom `.sdz` unit packs
 * (see docs/CUSTOM_UNITS_NOTES.md).
 */
export interface MutatorArchiveSpec {
  id: string;
  name: string;
  fileName: string;
  sha256: string;
  downloadUrl: string;
  gameType: string;
}

export type BarMutatorUnitOptionEffect =
  | { kind: 'builder_group'; group: string }
  | { kind: 'unitdef_scale'; fields: string[] }
  | { kind: 'unitdef_set'; field: string }
  | { kind: 'weapon_damage_scale' }
  | { kind: 'customparam'; param: string };

export interface BarMutatorUnitOptionListItem {
  key: string;
  name: string;
  desc?: string;
  builderGroups?: string[];
}

export interface BarMutatorUnitBoolOption {
  key: string;
  type: 'bool';
  label: string;
  desc?: string;
  default: boolean;
  effect?: BarMutatorUnitOptionEffect;
}

export interface BarMutatorUnitNumberOption {
  key: string;
  type: 'number';
  label: string;
  desc?: string;
  min: number;
  max: number;
  step: number;
  default: number;
  effect?: BarMutatorUnitOptionEffect;
}

export interface BarMutatorUnitListOption {
  key: string;
  type: 'list';
  label: string;
  desc?: string;
  default: string;
  items: BarMutatorUnitOptionListItem[];
  effect?: BarMutatorUnitOptionEffect;
}

export type BarMutatorUnitOption =
  | BarMutatorUnitBoolOption
  | BarMutatorUnitNumberOption
  | BarMutatorUnitListOption;

export type CustomUnitCategory =
  | 'economy'
  | 'defense'
  | 'ground'
  | 'air'
  | 'naval'
  | 'experimental'
  | 'utility';

export interface BarMutatorUnitSummary {
  id: string;
  name: string;
  kind: 'unit' | 'building';
  category?: CustomUnitCategory;
  description: string;
  author?: string;
  group?: string;
  modes?: CustomUnitMode[];
  tags?: string[];
  builders?: Record<string, string[]>;
  options?: BarMutatorUnitOption[];
  td?: TdUnitManifestConfig;
}

export interface BarMutatorCatalogEntry {
  id: string;
  name: string;
  version: string;
  description: string;
  kind?: MutatorPackKind;
  units: BarMutatorUnitSummary[];
}

export interface MutatorDiagnostic {
  sourcePath: string;
  unitId?: string;
  severity: 'error' | 'warning';
  code: string;
  message: string;
}

export interface MutatorCatalogResponse {
  units: BarMutatorUnitSummary[];
  mutators: BarMutatorCatalogEntry[];
}
