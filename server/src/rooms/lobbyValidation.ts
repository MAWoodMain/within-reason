import {
  CUSTOM_GAME_MODES,
  enabledFactions,
  isCustomGameMode,
  type AiKind,
  type CustomGameMode,
  type CustomLobbyConfig,
  type FactionChoice,
  type MobaLaneRole,
  type SlotAssignment,
  type StartPosType,
  TIER_START_ECO_SCALE_MAX,
  TIER_START_ECO_SCALE_MIN,
  TIER_START_REQUIRED_T4_UNITS,
  type TierStartBranch,
  type TierStartConfig,
  type TierStartTier,
} from '@within-reason/shared';
import { RoomError } from './roomModel.js';
import { ORDER_SIDE } from './scenarioRules.js';
import { clampUnit } from './startBoxes.js';

const TDF_CONTROL_CHARS_RE = /[\r\n\0{};=[\]]/;
export const TDF_VALUE_FORBIDDEN_RE = /[\r\n\0{};]/;
const MOD_OPTION_KEY_RE = /^[a-zA-Z0-9_]+$/;
export const MAX_MOD_OPTIONS_COUNT = 300;
const MAX_MOD_OPTION_VALUE_BYTES = 128 * 1024;
const LUA_AI_SHORT_NAMES = new Set([
  'nullai',
  'raptorsai',
  'scavengersai',
  'simpleai',
  'simpledefenderai',
  'simpleconstructorai',
]);

export const VALID_FACTIONS = new Set<FactionChoice>([
  'Armada',
  'Cortex',
  'Legion',
  'Random',
]);

export const VALID_MOBA_LANES = new Set<MobaLaneRole>([
  'top',
  'jungle',
  'mid',
  'bot',
  'support',
]);

const VALID_TIER_START_TIERS = new Set<TierStartTier>(['t2', 't3', 't4']);

export const VALID_TIER_START_BRANCHES = new Set<TierStartBranch>([
  'auto',
  'bots',
  'vehicles',
  'air',
  'sea',
]);

export function validateGameMode(raw: unknown): CustomGameMode {
  if (isCustomGameMode(raw)) {
    return raw;
  }
  throw new RoomError(
    'INVALID_CUSTOM_CONFIG',
    `gameMode must be one of ${CUSTOM_GAME_MODES.join(', ')}`,
    400,
  );
}

export function validateLane(raw: unknown): MobaLaneRole {
  if (typeof raw === 'string' && VALID_MOBA_LANES.has(raw as MobaLaneRole)) {
    return raw as MobaLaneRole;
  }
  throw new RoomError(
    'INVALID_MESSAGE',
    'lane must be one of top, jungle, mid, bot, support',
    400,
  );
}

export function validateStartBranch(raw: unknown): TierStartBranch {
  if (
    typeof raw === 'string' &&
    VALID_TIER_START_BRANCHES.has(raw as TierStartBranch)
  ) {
    return raw as TierStartBranch;
  }
  throw new RoomError(
    'INVALID_MESSAGE',
    'startBranch must be one of auto, bots, vehicles, air, sea',
    400,
  );
}

export function validateTierStartConfig(raw: unknown): TierStartConfig {
  if (!isPlainObject(raw)) {
    throw new RoomError(
      'INVALID_CUSTOM_CONFIG',
      'tierStart must be an object with tier and ecoScale',
      400,
    );
  }
  const tier = typeof raw.tier === 'string' ? raw.tier.trim() : '';
  if (!VALID_TIER_START_TIERS.has(tier as TierStartTier)) {
    throw new RoomError(
      'INVALID_CUSTOM_CONFIG',
      "tierStart.tier must be 't2', 't3', or 't4'",
      400,
    );
  }
  const rawScale = raw.ecoScale;
  if (
    typeof rawScale !== 'number' ||
    !Number.isFinite(rawScale) ||
    rawScale < TIER_START_ECO_SCALE_MIN ||
    rawScale > TIER_START_ECO_SCALE_MAX
  ) {
    throw new RoomError(
      'INVALID_CUSTOM_CONFIG',
      `tierStart.ecoScale must be a number between ${TIER_START_ECO_SCALE_MIN} and ${TIER_START_ECO_SCALE_MAX}`,
      400,
    );
  }
  return {
    tier: tier as TierStartTier,
    ecoScale: Math.round(rawScale * 100) / 100,
  };
}

export function hasAllRequiredT4Units(
  enabledUnits: readonly string[] | undefined,
): boolean {
  const unitSet = new Set(enabledUnits ?? []);
  return TIER_START_REQUIRED_T4_UNITS.every((id) => unitSet.has(id));
}

export function assertT4UnitsEnabled(
  enabledUnits: readonly string[] | undefined,
): void {
  if (!hasAllRequiredT4Units(enabledUnits)) {
    throw new RoomError(
      'TIER_START_MISSING_T4_UNITS',
      'T4 Start requires all 4 T4 economy units to be enabled',
      400,
    );
  }
}

export function assertStartBranchAllowedForTier(
  branch: TierStartBranch | undefined,
  tierStart: TierStartConfig | undefined,
): void {
  if (
    branch === 'sea' &&
    (tierStart?.tier === 't3' || tierStart?.tier === 't4')
  ) {
    throw new RoomError(
      'INVALID_MESSAGE',
      'Sea start branch is only available for T2 Start',
      400,
    );
  }
}

export function resolveNextTierStartConfig(
  prevTierStart: TierStartConfig | undefined,
  patchTierStart: TierStartConfig | null | undefined,
  effectiveEnabledUnits: readonly string[] | undefined,
  enabledUnitsChanged: boolean,
): TierStartConfig | undefined {
  if (patchTierStart === null) {
    return undefined;
  }
  if (patchTierStart !== undefined) {
    const validated = validateTierStartConfig(patchTierStart);
    if (validated.tier === 't4') {
      assertT4UnitsEnabled(effectiveEnabledUnits);
    }
    return validated;
  }
  if (!prevTierStart) {
    return undefined;
  }
  if (
    enabledUnitsChanged &&
    prevTierStart.tier === 't4' &&
    !hasAllRequiredT4Units(effectiveEnabledUnits)
  ) {
    return { ...prevTierStart, tier: 't3' };
  }
  return { ...prevTierStart };
}

export function inferAiKindFromShortName(shortName: string): AiKind {
  return LUA_AI_SHORT_NAMES.has(shortName.trim().toLowerCase())
    ? 'lua'
    : 'skirmish';
}

export function sanitizeEnabledCustomUnits(raw: unknown): string[] {
  if (!Array.isArray(raw)) {
    throw new RoomError(
      'INVALID_CUSTOM_CONFIG',
      'enabledCustomUnits must be an array of unit ID strings',
      400,
    );
  }
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') {
      continue;
    }
    const trimmed = item.trim();
    if (!trimmed || seen.has(trimmed)) {
      continue;
    }
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result;
}

export function isPlainObject(val: unknown): val is Record<string, unknown> {
  return (
    typeof val === 'object' &&
    val !== null &&
    !Array.isArray(val) &&
    (Object.getPrototypeOf(val) === Object.prototype ||
      Object.getPrototypeOf(val) === null)
  );
}

function validateOptionKey(key: string, label: string): void {
  if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
    throw new RoomError(
      'INVALID_MOD_OPTION',
      `${label} contains reserved property name`,
      400,
    );
  }
  if (!MOD_OPTION_KEY_RE.test(key)) {
    throw new RoomError(
      'INVALID_MOD_OPTION',
      `Invalid ${label} key '${key}': must match ^[a-zA-Z0-9_]+$`,
      400,
    );
  }
}

function validateOptionValue(key: string, val: unknown, label: string): string {
  if (typeof val !== 'string') {
    throw new RoomError(
      'INVALID_MOD_OPTION',
      `${label} value for '${key}' must be a string`,
      400,
    );
  }
  if (Buffer.byteLength(val, 'utf8') > MAX_MOD_OPTION_VALUE_BYTES) {
    throw new RoomError(
      'INVALID_MOD_OPTION',
      `${label} value for '${key}' exceeds ${MAX_MOD_OPTION_VALUE_BYTES} bytes`,
      400,
    );
  }
  if (TDF_VALUE_FORBIDDEN_RE.test(val)) {
    throw new RoomError(
      'INVALID_MOD_OPTION',
      `${label} value for '${key}' contains invalid TDF control characters`,
      400,
    );
  }
  return val;
}

export function applyOptionUpdates(
  options: Record<string, string>,
  updates: Record<string, string | null>,
): void {
  for (const [key, val] of Object.entries(updates)) {
    validateOptionKey(key, 'modOptions');
    if (val === null) delete options[key];
    else options[key] = validateOptionValue(key, val, 'modOptions');
  }
}

export function validateOptionMap(
  raw: unknown,
  label: string,
): Record<string, string> {
  if (!isPlainObject(raw)) {
    throw new RoomError(
      'INVALID_MESSAGE',
      `${label} must be a plain key-value object`,
      400,
    );
  }
  const entries = Object.entries(raw);
  if (entries.length > MAX_MOD_OPTIONS_COUNT) {
    throw new RoomError(
      'TOO_MANY_MOD_OPTIONS',
      `${label} exceeds maximum of ${MAX_MOD_OPTIONS_COUNT} entries`,
      400,
    );
  }
  const result: Record<string, string> = {};
  for (const [key, val] of entries) {
    validateOptionKey(key, label);
    result[key] = validateOptionValue(key, val, label);
  }
  return result;
}

export function validateStartPosType(raw: unknown): StartPosType {
  if (raw === 0 || raw === 1 || raw === 2 || raw === 3) {
    return raw;
  }
  throw new RoomError(
    'INVALID_MESSAGE',
    'startPosType must be 0, 1, 2, or 3',
    400,
  );
}

export function humanFactions(custom: CustomLobbyConfig): ReadonlySet<FactionChoice> {
  if (custom.gameMode === 'lasttoll') return new Set([ORDER_SIDE]);
  // Extra factions are selected in-game. The lobby still accepts stock sides
  // and keeps Legion in sync with the expanded in-game picker.
  if (!enabledFactions(custom).length ||
      ['1', 'true'].includes(custom.modOptions.experimentallegionfaction)) {
    return VALID_FACTIONS;
  }
  const choices = new Set(VALID_FACTIONS);
  choices.delete('Legion');
  return choices;
}

export function reconcileHumanFactions(custom: CustomLobbyConfig, slots: readonly SlotAssignment[]): void {
  const choices = humanFactions(custom);
  for (const slot of slots) {
    if (slot.mode === 'human' && slot.faction && !choices.has(slot.faction)) {
      slot.faction = custom.gameMode === 'lasttoll' ? ORDER_SIDE : 'Armada';
    }
  }
}

export function validateFaction(
  raw: unknown,
  choices: ReadonlySet<FactionChoice> = VALID_FACTIONS,
): FactionChoice {
  if (typeof raw === 'string' && choices.has(raw as FactionChoice)) {
    return raw as FactionChoice;
  }
  throw new RoomError(
    'INVALID_MESSAGE',
    `faction must be one of ${[...choices].join(', ')}`,
    400,
  );
}

export function validateRgbColor(raw: unknown): [number, number, number] {
  if (!Array.isArray(raw) || raw.length !== 3) {
    throw new RoomError(
      'INVALID_MESSAGE',
      'rgbColor must be a [r, g, b] 3-tuple',
      400,
    );
  }
  const r = Number(raw[0]);
  const g = Number(raw[1]);
  const b = Number(raw[2]);
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) {
    throw new RoomError(
      'INVALID_MESSAGE',
      'rgbColor channels must be finite numbers',
      400,
    );
  }
  return [clampUnit(r), clampUnit(g), clampUnit(b)];
}

export function validateAiSlotInputs(
  aiShortName: unknown,
  aiVersion: unknown,
  aiOptions: unknown,
): {
  aiShortName?: string;
  aiVersion?: string;
  aiOptions?: Record<string, string>;
} {
  if (aiShortName !== undefined) {
    if (typeof aiShortName !== 'string') {
      throw new RoomError(
        'INVALID_MESSAGE',
        'aiShortName must be a string',
        400,
      );
    }
    if (TDF_CONTROL_CHARS_RE.test(aiShortName)) {
      throw new RoomError(
        'INVALID_MESSAGE',
        'aiShortName contains invalid control characters',
        400,
      );
    }
  }

  if (aiVersion !== undefined) {
    if (typeof aiVersion !== 'string') {
      throw new RoomError(
        'INVALID_MESSAGE',
        'aiVersion must be a string',
        400,
      );
    }
    if (TDF_CONTROL_CHARS_RE.test(aiVersion)) {
      throw new RoomError(
        'INVALID_MESSAGE',
        'aiVersion contains invalid control characters',
        400,
      );
    }
  }

  let cleanOptions: Record<string, string> | undefined;
  if (aiOptions !== undefined) {
    if (
      typeof aiOptions !== 'object' ||
      aiOptions === null ||
      Array.isArray(aiOptions) ||
      (Object.getPrototypeOf(aiOptions) !== Object.prototype &&
        Object.getPrototypeOf(aiOptions) !== null)
    ) {
      throw new RoomError(
        'INVALID_MESSAGE',
        'aiOptions must be a plain string-map object',
        400,
      );
    }

    const entries = Object.entries(aiOptions as Record<string, unknown>);
    const normalized: Record<string, string> = {};
    for (const [key, val] of entries) {
      if (
        key === '__proto__' ||
        key === 'constructor' ||
        key === 'prototype'
      ) {
        throw new RoomError(
          'INVALID_MESSAGE',
          'aiOptions contains reserved property name',
          400,
        );
      }
      if (typeof val !== 'string') {
        throw new RoomError(
          'INVALID_MESSAGE',
          'aiOptions values must be strings',
          400,
        );
      }
      if (TDF_CONTROL_CHARS_RE.test(key) || TDF_CONTROL_CHARS_RE.test(val)) {
        throw new RoomError(
          'INVALID_MESSAGE',
          'aiOptions contains invalid control characters',
          400,
        );
      }
      normalized[key] = val;
    }
    if (
      (aiShortName === undefined ||
        (typeof aiShortName === 'string' &&
          aiShortName.trim().toLowerCase() === 'barb')) &&
      typeof normalized.profile === 'string'
    ) {
      const p = normalized.profile.trim().toLowerCase();
      if (p === 'aggressive') {
        normalized.profile = 'hard_aggressive';
      }
    }
    cleanOptions = normalized;
  }

  return {
    aiShortName: aiShortName as string | undefined,
    aiVersion: aiVersion as string | undefined,
    aiOptions: cleanOptions,
  };
}

export function sanitizeDisplayName(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new RoomError(
      'INVALID_DISPLAY_NAME',
      'Display name must be a string',
      400,
    );
  }
  const cleaned = raw
    .replace(/[\r\n\0{};=[\]]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 32)
    .trim();

  if (cleaned.length === 0) {
    throw new RoomError(
      'INVALID_DISPLAY_NAME',
      'Display name must be non-empty',
      400,
    );
  }
  return cleaned;
}

export function normalizeRoomPasscode(raw: unknown): string {
  if (raw === undefined) {
    return '';
  }
  if (typeof raw !== 'string') {
    throw new RoomError('INVALID_PASSCODE', 'Room passcode must be a string', 400);
  }
  if (raw.length > 128) {
    throw new RoomError('INVALID_PASSCODE', 'Room passcode is too long', 400);
  }
  return raw.trim().length === 0 ? '' : raw;
}
