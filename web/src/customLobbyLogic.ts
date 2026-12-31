import {
  isUnitEnabledForMode,
  MOBA_SETTING_FALLBACKS,
  parseTdCsvList,
  TD_BUILTIN_TOWERS,
  TD_DEFAULT_MOD_OPTIONS,
  tdPrepSecondsDefault,
  TD_DIFFICULTIES,
  TD_DOMAINS,
  TD_LAYOUTS,
  TD_VERSUS_LAYOUT,
  TD_WAVE_PRESETS,
  TIER_START_CUSTOM_T3_UNITS,
  TIER_START_ECO_SCALE_DEFAULT,
  TIER_START_ECO_SCALE_MAX,
  TIER_START_ECO_SCALE_MIN,
  TIER_START_RECOMMENDED_T4_UNITS,
  TIER_START_REQUIRED_T4_UNITS,
  type BarMapCatalogEntry,
  type BarMutatorCatalogEntry,
  type BarMutatorUnitSummary,
  type CustomAllyTeamConfig,
  type CustomGameMode,
  type MobaLaneRole,
  type ModOptionSchema,
  type ModOptionSection,
  type RoomState,
  type StartBoxPoint,
  type StartBoxRect,
  type StartPosType,
  type TdDifficultyInfo,
  type TdDomainId,
  type TdLayoutInfo,
  type TdWavePresetInfo,
  type TierStartBranch,
  type TierStartTier,
} from '@within-reason/shared';

export { MOBA_MAP_NAME, MOBA_MAX_PLAYERS_PER_SIDE } from '@within-reason/shared';

export const MOBA_LANES: readonly {
  key: MobaLaneRole;
  label: string;
  short: string;
}[] = [
  { key: 'top', label: 'Top', short: 'Top' },
  { key: 'jungle', label: 'Jungle', short: 'Jgl' },
  { key: 'mid', label: 'Mid', short: 'Mid' },
  { key: 'bot', label: 'Bot', short: 'Bot' },
  { key: 'support', label: 'Support', short: 'Sup' },
] as const;

export const TIER_START_BRANCHES: readonly {
  key: TierStartBranch;
  label: string;
  short: string;
}[] = [
  { key: 'auto', label: 'Auto', short: 'Auto' },
  { key: 'bots', label: 'Bots', short: 'Bots' },
  { key: 'vehicles', label: 'Vehicles', short: 'Veh' },
  { key: 'air', label: 'Air', short: 'Air' },
  { key: 'sea', label: 'Sea', short: 'Sea' },
] as const;

export function isSeaBranchAllowed(
  tier: TierStartTier | null | undefined,
): boolean {
  return tier === 't2';
}

export interface TierStartReadiness {
  hasAllT4Required: boolean;
  missingT4Units: string[];
  hasAnyCustomT3: boolean;
  hasAllCustomT3: boolean;
}

export function getTierStartReadiness(
  enabledUnits: readonly string[] | undefined,
): TierStartReadiness {
  const set = new Set(enabledUnits ?? []);
  const missingT4Units = TIER_START_REQUIRED_T4_UNITS.filter(
    (id) => !set.has(id),
  );
  const hasAllT4Required = missingT4Units.length === 0;
  const hasAnyCustomT3 = TIER_START_CUSTOM_T3_UNITS.some((id) => set.has(id));
  const hasAllCustomT3 = TIER_START_CUSTOM_T3_UNITS.every((id) => set.has(id));
  return {
    hasAllT4Required,
    missingT4Units,
    hasAnyCustomT3,
    hasAllCustomT3,
  };
}

export function mergeUnitsForTierEnable(
  enabledUnits: readonly string[] | undefined,
  target: 't3' | 't4',
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const id of enabledUnits ?? []) {
    if (!seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  const toAdd =
    target === 't4'
      ? TIER_START_RECOMMENDED_T4_UNITS
      : TIER_START_CUSTOM_T3_UNITS;
  for (const id of toAdd) {
    if (!seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

export function formatTierStartEcoScaleLabel(ecoScale: number): string {
  const clamped = Number.isFinite(ecoScale)
    ? Math.max(
        TIER_START_ECO_SCALE_MIN,
        Math.min(TIER_START_ECO_SCALE_MAX, ecoScale),
      )
    : TIER_START_ECO_SCALE_DEFAULT;
  const rounded = Math.round(clamped * 100) / 100;
  const numStr = Number.isInteger(rounded * 2)
    ? rounded.toFixed(1)
    : rounded.toFixed(2);
  if (Math.abs(rounded - 1.0) < 1e-6) return `${numStr}× Standard`;
  if (rounded < 1.0) return `${numStr}× Lean`;
  if (rounded >= 2.0) return `${numStr}× Boom`;
  return `${numStr}× Fast`;
}

export function formatTierStartPreview(
  tier: TierStartTier,
  ecoScale: number,
  enabledUnits: readonly string[] | undefined,
): string {
  const scale = Number.isFinite(ecoScale)
    ? Math.max(
        TIER_START_ECO_SCALE_MIN,
        Math.min(TIER_START_ECO_SCALE_MAX, ecoScale),
      )
    : TIER_START_ECO_SCALE_DEFAULT;
  const scaleCount = (base: number, min = 1) =>
    Math.max(min, Math.round(base * scale));

  const set = new Set(enabledUnits ?? []);
  const readiness = getTierStartReadiness(enabledUnits);

  if (tier === 't2') {
    const mex = scaleCount(3);
    const fus = scaleCount(1);
    const conv = scaleCount(1, 0);
    const nano = set.has('zzz_eco_t2_nano_turret')
      ? `${scaleCount(1)}× T2 Nano`
      : `${scaleCount(2)}× Nano`;
    const m = Math.round(2500 * scale);
    const e = Math.round(6000 * scale);
    return `T1+T2 Factories, T2 Con · ${mex}× Moho, ${fus}× Fusion, ${conv}× MMKR, ${nano} · ${m}M / ${e}E`;
  }

  if (tier === 't3') {
    const m = Math.round(8000 * scale);
    const e = Math.round(25000 * scale);
    const conPart = set.has('zzz_eco_t3_constructor') ? 'T2+T3 Con' : 'T2 Con';
    if (!readiness.hasAnyCustomT3) {
      const mex = scaleCount(4);
      const afus = scaleCount(2);
      const conv = scaleCount(6, 0);
      const nano = scaleCount(6);
      return `T1–T3 Factories, ${conPart} · Stock T3 Eco (${mex}× Moho, ${afus}× AFUS, ${conv}× MMKR, ${nano}× Nano) · ${m}M / ${e}E`;
    }
    const mexPart = set.has('zzz_eco_t3_metal_extractor')
      ? `${scaleCount(4)}× T3 Mex`
      : `${scaleCount(4)}× Moho`;
    const fusPart = set.has('zzz_eco_t3_fusion_reactor')
      ? `${scaleCount(1)}× T3 Fusion`
      : `${scaleCount(2)}× AFUS`;
    const convPart = set.has('zzz_eco_t3_energy_converter')
      ? `${scaleCount(3, 0)}× T3 Conv`
      : `${scaleCount(6, 0)}× MMKR`;
    const nanoPart = set.has('zzz_eco_t3_nano_spire')
      ? `${scaleCount(2)}× T3 Nano`
      : `${scaleCount(6)}× Nano`;
    const vaultPart = set.has('zzz_eco_t3_resource_vault')
      ? `, ${scaleCount(1)}× Vault`
      : '';
    return `T1–T3 Factories, ${conPart} · Custom T3 Eco (${mexPart}, ${fusPart}, ${convPart}, ${nanoPart}${vaultPart}) · ${m}M / ${e}E`;
  }

  // t4
  const m = Math.round(25000 * scale);
  const e = Math.round(100000 * scale);
  const conPart = set.has('zzz_eco_t3_constructor') ? 'T2+T3 Con' : 'T2 Con';
  const mexPart = set.has('zzz_eco_t3_metal_extractor')
    ? `${scaleCount(4)}× T3 Mex`
    : `${scaleCount(4)}× Moho`;
  const sing = scaleCount(1);
  const synth = scaleCount(3, 0);
  const nano = scaleCount(2);
  const vault = scaleCount(1);
  return `T1–T3 Factories, ${conPart} · Custom T4 Eco (${mexPart}, ${sing}× Singularity, ${synth}× Matter Synth, ${nano}× Nano Array, ${vault}× Quantum Vault) · ${m}M / ${e}E`;
}

export interface MobaMatchSettingItem {
  key: string;
  label: string;
  desc?: string;
}

export interface MobaMatchSettingSchema {
  key: string;
  label: string;
  desc: string;
  type: 'number' | 'list' | 'bool';
  default: string;
  min?: number;
  max?: number;
  step?: number;
  items?: readonly MobaMatchSettingItem[];
}

export const MOBA_MATCH_SETTINGS_SCHEMA: readonly MobaMatchSettingSchema[] = [
  {
    key: 'startmetal',
    label: 'Starting Metal / Gold',
    desc: 'Initial economy granted to each player at match start.',
    type: 'number',
    min: 500,
    max: 3000,
    step: 100,
    default: MOBA_SETTING_FALLBACKS.startmetal,
  },
  {
    key: 'moba_passive_metal',
    label: 'Passive Metal / s',
    desc: 'Steady passive metal income per second for every lane player.',
    type: 'number',
    min: 0,
    max: 15,
    step: 1,
    default: MOBA_SETTING_FALLBACKS.moba_passive_metal,
  },
  {
    key: 'moba_wave_interval',
    label: 'Minion Wave Interval',
    desc: 'Time between lane minion wave spawns across Top, Mid, and Bot.',
    type: 'list',
    default: MOBA_SETTING_FALLBACKS.moba_wave_interval,
    items: [
      { key: '20', label: '20s (Fast)' },
      { key: '30', label: '30s (Classic)' },
      { key: '45', label: '45s (Slow)' },
    ],
  },
  {
    key: 'moba_respawn_scale',
    label: 'Respawn Timer Scale',
    desc: 'Multiplier applied to commander fountain respawn timers.',
    type: 'number',
    min: 0.5,
    max: 2.0,
    step: 0.1,
    default: MOBA_SETTING_FALLBACKS.moba_respawn_scale,
  },
  {
    key: 'moba_tower_scale',
    label: 'Tower HP & Damage Scale',
    desc: 'Scales health and weapon damage for all lane turrets.',
    type: 'number',
    min: 0.5,
    max: 2.0,
    step: 0.1,
    default: MOBA_SETTING_FALLBACKS.moba_tower_scale,
  },
  {
    key: 'moba_buff_duration',
    label: 'Jungle Buff Duration',
    desc: 'Duration of neutral jungle camp, Dragon, and Baron buffs.',
    type: 'list',
    default: MOBA_SETTING_FALLBACKS.moba_buff_duration,
    items: [
      { key: '60', label: '1:00' },
      { key: '120', label: '2:00 (Classic)' },
      { key: '180', label: '3:00' },
      { key: '240', label: '4:00' },
    ],
  },
  {
    key: 'moba_commander_mode',
    label: 'Commander Mode',
    desc: 'Allow standard RTS factories alongside commanders, or restrict players to Hero-Only.',
    type: 'list',
    default: MOBA_SETTING_FALLBACKS.moba_commander_mode,
    items: [
      { key: 'standard', label: 'Standard RTS + Commander' },
      { key: 'hero_only', label: 'Hero-Only (No Factories)' },
    ],
  },
  {
    key: 'moba_turret_plating',
    label: 'Early Turret Plating',
    desc: 'Fortifies outer turrets with bonus early-game armor plating.',
    type: 'bool',
    default: MOBA_SETTING_FALLBACKS.moba_turret_plating,
  },
] as const;

export function isMobaRoom(state: RoomState | null | undefined): boolean {
  return state?.mode === 'custom' && state.customLobby?.gameMode === 'moba';
}

export function isSiegeRoom(state: RoomState | null | undefined): boolean {
  return state?.mode === 'custom' && state.customLobby?.gameMode === 'siege';
}

export function isTdRoom(state: RoomState | null | undefined): boolean {
  return state?.mode === 'custom' && state.customLobby?.gameMode === 'td';
}

export function isArmsRaceRoom(state: Pick<RoomState, 'mode' | 'customLobby'> | null | undefined): boolean {
  return state?.mode === 'custom' && state.customLobby?.gameMode === 'armsrace';
}

export function isRtdRoom(state: Pick<RoomState, 'mode' | 'customLobby'> | null | undefined): boolean {
  return state?.mode === 'custom' && state.customLobby?.gameMode === 'rtd';
}

export function isLastTollRoom(state: Pick<RoomState, 'mode' | 'customLobby'> | null | undefined): boolean {
  return state?.mode === 'custom' && state.customLobby?.gameMode === 'lasttoll';
}

export function isGlasswakeRoom(state: Pick<RoomState, 'mode' | 'customLobby'> | null | undefined): boolean {
  return state?.mode === 'custom' && state.customLobby?.gameMode === 'glasswake';
}

export function isScavRoom(state: RoomState | null | undefined): boolean {
  return state?.mode === 'custom' && state.customLobby?.gameMode === 'scav';
}

export const TD_BUILTIN_TOWER_IDS: readonly string[] = TD_BUILTIN_TOWERS.map(
  (t) => t.id,
);

export const TD_PANEL_SETTING_KEYS: readonly string[] = [
  'td_variant',
  'td_sabotage',
  'td_tower_evolutions',
  'td_layout',
  'td_wave_preset',
  'td_difficulty',
  'td_start_metal',
  'td_lives',
  'td_director',
  'td_prep_seconds',
  'td_prep_mode',
  'td_creep_pack',
  'td_domains',
  'td_enabled_towers',
];

const VALID_TD_DOMAINS = new Set<TdDomainId>(TD_DOMAINS.map((d) => d.id));

export function getTdEnabledTowerIds(
  modOptions: Record<string, string>,
): string[] {
  return parseTdCsvList(modOptions.td_enabled_towers, TD_BUILTIN_TOWER_IDS);
}

export function getTdEnabledDomainIds(
  modOptions: Record<string, string>,
): TdDomainId[] {
  const parsed = parseTdCsvList(
    modOptions.td_domains,
    TD_DOMAINS.map((d) => d.id),
  ).filter((id): id is TdDomainId => VALID_TD_DOMAINS.has(id as TdDomainId));
  if (!parsed.includes('standard')) {
    return ['standard', ...parsed];
  }
  return parsed;
}

export function getTdLayoutInfo(layoutId: string | undefined): TdLayoutInfo {
  if (layoutId === TD_VERSUS_LAYOUT.id) return TD_VERSUS_LAYOUT;
  return TD_LAYOUTS.find((l) => l.id === layoutId) ?? TD_LAYOUTS[0];
}

export function getTdDifficultyInfo(
  difficultyId: string | undefined,
): TdDifficultyInfo {
  return (
    TD_DIFFICULTIES.find((d) => d.id === difficultyId) ??
    TD_DIFFICULTIES.find((d) => d.id === 'normal') ??
    TD_DIFFICULTIES[0]
  );
}

export function getTdWavePresetInfo(
  presetId: string | undefined,
): TdWavePresetInfo {
  return (
    TD_WAVE_PRESETS.find((w) => w.id === presetId) ??
    TD_WAVE_PRESETS.find((w) => w.id === 'standard_30') ??
    TD_WAVE_PRESETS[0]
  );
}

export interface TdCreepPackOption {
  id: string;
  label: string;
}

export function getTdCreepPackOptions(
  customUnits: readonly BarMutatorUnitSummary[],
  currentValue?: string,
): TdCreepPackOption[] {
  const options: TdCreepPackOption[] = [
    { id: 'builtin', label: 'Built-in BAR Creeps' },
  ];
  const seen = new Set<string>(['builtin']);
  let hasCustomCreeps = false;

  for (const unit of customUnits) {
    if (unit.td?.role !== 'creep') continue;
    hasCustomCreeps = true;
    const tag = unit.td.packTag?.trim();
    if (tag && !seen.has(tag)) {
      seen.add(tag);
      options.push({ id: tag, label: `Custom Pack: ${tag}` });
    }
  }

  if (hasCustomCreeps && !seen.has('all')) {
    seen.add('all');
    options.push({ id: 'all', label: 'All Enabled (Built-in + Custom)' });
  }

  const trimmedCurrent = currentValue?.trim();
  if (trimmedCurrent && !seen.has(trimmedCurrent)) {
    options.push({ id: trimmedCurrent, label: trimmedCurrent });
  }

  return options;
}

export function countModifiedTdOptions(
  modOptions: Record<string, string>,
): number {
  let count = 0;
  for (const key of TD_PANEL_SETTING_KEYS) {
    const raw = modOptions[key];
    const def = key === 'td_prep_seconds' ? tdPrepSecondsDefault(modOptions.td_variant) : TD_DEFAULT_MOD_OPTIONS[key];
    if (raw === undefined || def === undefined) continue;
    if (key === 'td_domains') {
      const a = getTdEnabledDomainIds(modOptions).join(',');
      const b = parseTdCsvList(def, []).join(',');
      if (a !== b) count += 1;
      continue;
    }
    if (key === 'td_enabled_towers') {
      const a = getTdEnabledTowerIds(modOptions).join(',');
      const b = parseTdCsvList(def, []).join(',');
      if (a !== b) count += 1;
      continue;
    }
    if (raw.trim() !== def) {
      count += 1;
    }
  }
  return count;
}

export function filterUnitMutatorPacks(
  catalog: BarMutatorCatalogEntry[],
): BarMutatorCatalogEntry[] {
  return catalog.filter((pack) => pack.kind !== 'mode');
}

export function filterCustomUnitsForMode(
  units: BarMutatorUnitSummary[],
  gameMode: CustomGameMode = 'standard',
): BarMutatorUnitSummary[] {
  return units.filter((unit) => isUnitEnabledForMode(unit, gameMode));
}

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
    if (isCustomUnitModOptionKey(key)) continue;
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
    if (isCustomUnitModOptionKey(opt.key)) {
      return false;
    }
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

// The siege always needs exactly two sides. Carry the chosen polygons explicitly
// so a map's encoded collection of other layouts cannot change the team count.
export function scavStartLayout(entry?: BarMapCatalogEntry, presetIdx?: number) {
  const index = presetIdx ?? entry?.startboxesSets.findIndex(set => set.startboxes.length === 2) ?? -1;
  const boxes = entry?.startboxesSets[index]?.startboxes;
  const useMapLayout = boxes?.length === 2;
  const defaults = buildSyntheticStartBoxes('e_vs_w', 2);
  const allyTeams: CustomAllyTeamConfig[] = ['Defenders', 'Scavengers'].map((name, allyTeamId) => {
    const box = useMapLayout ? boxes[allyTeamId] : undefined;
    const poly = box?.poly?.length ? simplifyStartPolygon(normalizePolyPoints(box.poly)) : [];
    return {
      name,
      allyTeamId,
      startBox: box ? clampStartBoxRect(box.rect) : defaults[allyTeamId],
      ...(poly.length >= 3 ? { startPoly: poly } : {}),
    };
  });
  return { startBoxPresetIndex: useMapLayout ? index : null, startBoxesSetEncoded: null, allyTeams };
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

export const CUSTOM_UNIT_OPT_PREFIX = 'barcu_';

export function customUnitModOptionKey(unitId: string, optKey: string): string {
  return `${CUSTOM_UNIT_OPT_PREFIX}${unitId}_${optKey}`;
}

export function isCustomUnitModOptionKey(key: string): boolean {
  return key.startsWith(CUSTOM_UNIT_OPT_PREFIX);
}

export function clampPointToMap(x: number, y: number): StartBoxPoint {
  const cx = Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0;
  const cy = Number.isFinite(y) ? Math.min(1, Math.max(0, y)) : 0;
  return {
    x: Math.round(cx * 10000) / 10000,
    y: Math.round(cy * 10000) / 10000,
  };
}

export function normalizePolyPoints(poly: StartBoxPoint[]): StartBoxPoint[] {
  if (poly.length === 0) return [];
  const needs200Scale = poly.some((p) => p.x > 1.001 || p.y > 1.001);
  return poly.map((p) =>
    needs200Scale
      ? clampPointToMap(p.x / 200, p.y / 200)
      : clampPointToMap(p.x, p.y),
  );
}

export function polygonBoundingRect(
  poly: StartBoxPoint[],
  minSize = 0.05,
): StartBoxRect {
  if (poly.length === 0) {
    return clampStartBoxRect(
      { left: 0, top: 0, right: minSize, bottom: minSize },
      minSize,
    );
  }
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const pt of poly) {
    const clamped = clampPointToMap(pt.x, pt.y);
    if (clamped.x < left) left = clamped.x;
    if (clamped.y < top) top = clamped.y;
    if (clamped.x > right) right = clamped.x;
    if (clamped.y > bottom) bottom = clamped.y;
  }
  return clampStartBoxRect({ left, top, right, bottom }, minSize);
}

function perpendicularDistance(
  pt: StartBoxPoint,
  a: StartBoxPoint,
  b: StartBoxPoint,
): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-12) {
    return Math.hypot(pt.x - a.x, pt.y - a.y);
  }
  const num = Math.abs(dy * pt.x - dx * pt.y + b.x * a.y - b.y * a.x);
  return num / Math.sqrt(lenSq);
}

function rdpOpenChain(
  points: StartBoxPoint[],
  epsilon: number,
): StartBoxPoint[] {
  if (points.length <= 2) return points;
  const first = points[0];
  const last = points[points.length - 1];
  let maxDist = -1;
  let maxIdx = -1;
  for (let i = 1; i < points.length - 1; i += 1) {
    const d = perpendicularDistance(points[i], first, last);
    if (d > maxDist) {
      maxDist = d;
      maxIdx = i;
    }
  }
  if (maxDist > epsilon && maxIdx > 0) {
    const left = rdpOpenChain(points.slice(0, maxIdx + 1), epsilon);
    const right = rdpOpenChain(points.slice(maxIdx), epsilon);
    return [...left.slice(0, -1), ...right];
  }
  return [first, last];
}

function isMapCorner(p: StartBoxPoint): boolean {
  return (p.x === 0 || p.x === 1) && (p.y === 0 || p.y === 1);
}

function isMapEdgePoint(p: StartBoxPoint): boolean {
  return p.x === 0 || p.x === 1 || p.y === 0 || p.y === 1;
}

function edgeMask(p: StartBoxPoint): number {
  let mask = 0;
  if (p.x === 0) mask |= 1;
  if (p.x === 1) mask |= 2;
  if (p.y === 0) mask |= 4;
  if (p.y === 1) mask |= 8;
  return mask;
}

function polygonSignedArea(poly: StartBoxPoint[]): number {
  let area = 0;
  for (let i = 0; i < poly.length; i += 1) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    area += a.x * b.y - b.x * a.y;
  }
  return Math.abs(area) * 0.5;
}

function simplifyClosedRing(
  pts: StartBoxPoint[],
  epsilon: number,
  preserveEdgeCorners: boolean,
): StartBoxPoint[] {
  const n = pts.length;
  if (n <= 3) return pts;

  const pinnedIndices: number[] = [];
  if (preserveEdgeCorners) {
    for (let i = 0; i < n; i += 1) {
      const p = pts[i];
      if (isMapCorner(p)) {
        pinnedIndices.push(i);
        continue;
      }
      if (isMapEdgePoint(p)) {
        const prev = pts[(i - 1 + n) % n];
        const next = pts[(i + 1) % n];
        const m = edgeMask(p);
        if ((edgeMask(prev) & m) === 0 || (edgeMask(next) & m) === 0) {
          pinnedIndices.push(i);
        }
      }
    }
  }

  let anchors = pinnedIndices;
  if (anchors.length < 2) {
    const a = anchors.length === 1 ? anchors[0] : 0;
    let b = a;
    let bestDist = -1;
    for (let i = 0; i < n; i += 1) {
      if (i === a) continue;
      const d = Math.hypot(pts[i].x - pts[a].x, pts[i].y - pts[a].y);
      if (d > bestDist) {
        bestDist = d;
        b = i;
      }
    }
    anchors = a < b ? [a, b] : [b, a];
  }

  const out: StartBoxPoint[] = [];
  for (let s = 0; s < anchors.length; s += 1) {
    const startIdx = anchors[s];
    const endIdx = anchors[(s + 1) % anchors.length];
    const chain: StartBoxPoint[] = [];
    let idx = startIdx;
    while (true) {
      chain.push(pts[idx]);
      if (idx === endIdx) break;
      idx = (idx + 1) % n;
    }
    const reduced = rdpOpenChain(chain, epsilon);
    for (let j = 0; j < reduced.length - 1; j += 1) {
      out.push(reduced[j]);
    }
  }

  return out;
}

export function simplifyStartPolygon(
  rawPoints: StartBoxPoint[],
  epsilon = 0.012,
  maxVertices = 32,
): StartBoxPoint[] {
  if (rawPoints.length === 0) return [];

  const deduped: StartBoxPoint[] = [];
  for (const raw of rawPoints) {
    const pt = clampPointToMap(raw.x, raw.y);
    if (deduped.length === 0) {
      deduped.push(pt);
    } else {
      const prev = deduped[deduped.length - 1];
      if (Math.hypot(pt.x - prev.x, pt.y - prev.y) >= 0.004) {
        deduped.push(pt);
      }
    }
  }
  if (deduped.length > 1) {
    const first = deduped[0];
    const last = deduped[deduped.length - 1];
    if (Math.hypot(last.x - first.x, last.y - first.y) < 0.004) {
      deduped.pop();
    }
  }

  if (deduped.length < 3) return deduped;

  const inputHasArea = polygonSignedArea(deduped) > 1e-6;
  const safeMax = Math.max(3, maxVertices);
  let eps = Math.max(0.0005, epsilon);
  let result = simplifyClosedRing(deduped, eps, true);

  for (let iter = 0; iter < 40 && result.length > safeMax; iter += 1) {
    eps *= 1.25;
    const next = simplifyClosedRing(deduped, eps, true);
    if (inputHasArea && next.length < 3) break;
    result = next;
  }

  // If pinned border transitions alone exceeded maxVertices, relax non-corner pins
  if (result.length > safeMax) {
    let relaxEps = Math.max(0.0005, epsilon);
    let relaxed = simplifyClosedRing(deduped, relaxEps, false);
    for (let iter = 0; iter < 40 && relaxed.length > safeMax; iter += 1) {
      relaxEps *= 1.25;
      const next = simplifyClosedRing(deduped, relaxEps, false);
      if (inputHasArea && next.length < 3) break;
      relaxed = next;
    }
    if (relaxed.length <= result.length) {
      result = relaxed;
    }
  }

  if (inputHasArea && result.length < 3) {
    // Preserve at least 3 extreme vertices from deduped
    let minXIdx = 0;
    let maxXIdx = 0;
    let minYIdx = 0;
    let maxYIdx = 0;
    for (let i = 1; i < deduped.length; i += 1) {
      if (deduped[i].x < deduped[minXIdx].x) minXIdx = i;
      if (deduped[i].x > deduped[maxXIdx].x) maxXIdx = i;
      if (deduped[i].y < deduped[minYIdx].y) minYIdx = i;
      if (deduped[i].y > deduped[maxYIdx].y) maxYIdx = i;
    }
    const chosen = Array.from(new Set([minXIdx, maxXIdx, minYIdx, maxYIdx])).sort(
      (a, b) => a - b,
    );
    if (chosen.length >= 3) {
      return chosen.slice(0, safeMax).map((i) => deduped[i]);
    }
  }

  return result;
}

export interface CustomUnitGroupSummary {
  name: string;
  unitIds: string[];
  enabledCount: number;
  totalCount: number;
  state: 'off' | 'partial' | 'on';
}

const PREFERRED_CUSTOM_UNIT_GROUP_ORDER = new Map<string, number>([
  ['t3 eco', 10],
  ['t4 eco', 20],
  ['dust column', 30],
  ['within reason classics', 990],
]);

/**
 * Groups discovered custom units by their declared `unit.group` metadata.
 * Only groups with at least `minUnits` (default 2) visible units in the active
 * mode are returned so single-unit modes (e.g. MOBA) stay uncluttered.
 */
export function deriveCustomUnitGroups(
  units: readonly BarMutatorUnitSummary[],
  enabledSet: ReadonlySet<string>,
  minUnits = 2,
): CustomUnitGroupSummary[] {
  const byKey = new Map<string, { name: string; unitIds: string[] }>();

  for (const unit of units) {
    const rawGroup = typeof unit.group === 'string' ? unit.group.trim() : '';
    if (!rawGroup) continue;
    const key = rawGroup.toLowerCase();
    let bucket = byKey.get(key);
    if (!bucket) {
      bucket = { name: rawGroup, unitIds: [] };
      byKey.set(key, bucket);
    }
    if (!bucket.unitIds.includes(unit.id)) {
      bucket.unitIds.push(unit.id);
    }
  }

  const summaries: CustomUnitGroupSummary[] = [];
  for (const bucket of byKey.values()) {
    if (bucket.unitIds.length < minUnits) continue;
    let enabledCount = 0;
    for (const id of bucket.unitIds) {
      if (enabledSet.has(id)) {
        enabledCount += 1;
      }
    }
    const totalCount = bucket.unitIds.length;
    const state: CustomUnitGroupSummary['state'] =
      enabledCount === 0 ? 'off' : enabledCount === totalCount ? 'on' : 'partial';
    summaries.push({
      name: bucket.name,
      unitIds: bucket.unitIds,
      enabledCount,
      totalCount,
      state,
    });
  }

  summaries.sort((a, b) => {
    const pa = PREFERRED_CUSTOM_UNIT_GROUP_ORDER.get(a.name.toLowerCase()) ?? 500;
    const pb = PREFERRED_CUSTOM_UNIT_GROUP_ORDER.get(b.name.toLowerCase()) ?? 500;
    if (pa !== pb) return pa - pb;
    return a.name.localeCompare(b.name);
  });

  return summaries;
}

/**
 * Toggles a custom unit group inside the flat `enabledCustomUnits` list without
 * affecting any units outside the group.
 * - When all units in the group are currently enabled (`state === 'on'`), disables
 *   only the group's units.
 * - When none or only some units in the group are enabled (`'off'` or `'partial'`),
 *   enables all remaining units in the group.
 */
export function toggleCustomUnitGroup(
  currentEnabled: Iterable<string>,
  groupUnitIds: readonly string[],
  mode: 'toggle' | 'enable' | 'disable' = 'toggle',
): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  for (const id of currentEnabled) {
    if (!seen.has(id)) {
      seen.add(id);
      result.push(id);
    }
  }

  if (groupUnitIds.length === 0) {
    return result;
  }

  const groupSet = new Set(groupUnitIds);
  const allEnabled = groupUnitIds.every((id) => seen.has(id));
  const shouldDisable =
    mode === 'disable' || (mode === 'toggle' && allEnabled);

  if (shouldDisable) {
    return result.filter((id) => !groupSet.has(id));
  }

  for (const id of groupUnitIds) {
    if (!seen.has(id)) {
      seen.add(id);
      result.push(id);
    }
  }
  return result;
}
