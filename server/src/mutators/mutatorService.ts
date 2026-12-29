import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  CUSTOM_FACTIONS,
  GLASSWAKE_MODE_PACK_ID,
  isUnitEnabledForMode,
  LAST_TOLL_COMMANDER_ID,
  LAST_TOLL_MODE_PACK_ID,
  RTD_MODE_PACK_ID,
  SCAV_MODE_PACK_ID,
  SIEGE_MODE_PACK_ID,
  TD_BUILTIN_CREEPS,
  type BarMutatorCatalogEntry,
  type BarMutatorUnitOption,
  type BarMutatorUnitOptionEffect,
  type BarMutatorUnitOptionListItem,
  type BarMutatorUnitSummary,
  type CustomGameMode,
  type CustomUnitCategory,
  type CustomUnitMode,
  type MutatorArchiveSpec,
  type MutatorDiagnostic,
  type MutatorPackKind,
  type TdUnitManifestConfig,
} from '@within-reason/shared';

import { ModOptionsCatalogService } from '../catalog/modOptionsParser.js';
import { findRepoRoot } from '../orchestrator/matchRunner.js';
import {
  collectSafeUnitFiles,
  parseTdManifestConfig,
  STANDALONE_UNIT_ID_RE,
  UNIT_MODE_CHOICES,
  VALID_UNIT_MODES,
  validateBuilderGroupReferences,
  validateStandaloneUnitDir,
} from './unitValidator.js';
import { buildDeterministicZip, type ZipEntryInput } from './zipBuilder.js';

export interface BuiltMutatorArchive {
  missingQuickStartConfig?: boolean;
  version?: string;
  spec: MutatorArchiveSpec;
  archivePath: string;
  buffer: Buffer;
}

export interface MutatorServiceOptions {
  catalog?: Pick<ModOptionsCatalogService, 'readQuickStartConfig'>;
  mutatorsDirs?: string[];
  cacheDir?: string;
  quietDiagnostics?: boolean;
}

export interface MutatorValidationReport {
  ok: boolean;
  checkedUnits: string[];
  diagnostics: MutatorDiagnostic[];
}

interface DiscoveredUnit extends BarMutatorUnitSummary {
  files?: string[];
}

interface DiscoveredPack {
  id: string;
  name: string;
  shortName: string;
  version: string;
  mutator: string;
  description: string;
  kind: MutatorPackKind;
  units: DiscoveredUnit[];
  dir: string;
}

interface ResolvedUnitEntry {
  sourceDir: string;
  sourceLabel: string;
  unit: DiscoveredUnit;
}

interface CachedBuildEntry {
  missingQuickStartConfig?: boolean;
  version?: string;
  id: string;
  name: string;
  fileName: string;
  sha256: string;
  gameType: string;
  archivePath: string;
  buffer: Buffer;
}

interface ComposedMetadata {
  id: string;
  name: string;
  shortName: string;
  version: string;
  mutator: string;
  description: string;
  filePrefix: string;
}

const PACK_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
export const TIER_START_FEATURE_ID = 'tier-start';
export const TELEMETRY_FEATURE_ID = 'telemetry';
const UNIT_ID_RE = /^[a-zA-Z0-9_]{1,64}$/;
const SAFE_KEY_RE = /^[a-zA-Z0-9_]{1,64}$/;
// Reject ASCII control characters, TDF delimiters, and Lua string quotes/escapes.
const UNSAFE_PACK_FIELD_RE = /[\x00-\x1f\x7f{};"'\\]/;
const CONTROL_CHAR_RE = /[\x00-\x1f\x7f]/;

const VALID_UNIT_CATEGORIES = new Set<CustomUnitCategory>([
  'economy',
  'defense',
  'ground',
  'air',
  'naval',
  'experimental',
  'utility',
]);
const TD_BUILTIN_CREEP_IDS = new Set<string>(
  TD_BUILTIN_CREEPS.map((c) => c.id),
);
const MAX_TD_SPLIT_DEPTH = 8;

// Validate before cache lookups, including callers rebuilding a mode pack
// by ID without an explicit game mode. Keep each pack tied to its own rules.
function resolvePackMode(gameMode?: CustomGameMode, modePackId?: string): CustomGameMode | undefined {
  if (modePackId === RTD_MODE_PACK_ID) {
    if (gameMode !== undefined && gameMode !== 'rtd') {
      throw new Error('The Reverse Tower Defense pack requires Reverse Tower Defense mode');
    }
    return 'rtd';
  }
  if (gameMode === 'rtd') throw new Error('Reverse Tower Defense requires the Reverse Tower Defense mode pack');
  if (modePackId === GLASSWAKE_MODE_PACK_ID) {
    if (gameMode !== undefined && gameMode !== 'glasswake') {
      throw new Error('The Glasswake pack requires Glasswake game mode');
    }
    return 'glasswake';
  }
  if (gameMode === 'glasswake') throw new Error('Glasswake requires the Glasswake mode pack');
  if (modePackId === LAST_TOLL_MODE_PACK_ID) {
    if (gameMode !== undefined && gameMode !== 'lasttoll') {
      throw new Error('The Last Toll pack requires Last Toll campaign mode');
    }
    return 'lasttoll';
  }
  if (gameMode === 'lasttoll') throw new Error('Last Toll requires the Last Toll mode pack');
  if (modePackId === SIEGE_MODE_PACK_ID) {
    if (gameMode !== undefined && gameMode !== 'siege') {
      throw new Error('The Hell Raptors pack requires Hell Raptors mode');
    }
    return 'siege';
  }
  if (gameMode === 'siege') throw new Error('Hell Raptors requires the Hell Raptors mode pack');
  return gameMode;
}

interface TdSplitValidationIssue {
  code:
    | 'TD_SPLIT_CYCLE'
    | 'TD_SPLIT_MISSING_TARGET'
    | 'TD_SPLIT_INVALID_TARGET'
    | 'TD_SPLIT_MAX_DEPTH';
  message: string;
}

function inspectTdSplitChain(
  rootId: string,
  unitById: Map<string, DiscoveredUnit>,
): { descendants: string[]; issue?: TdSplitValidationIssue } {
  const descendants: string[] = [];
  const chain: string[] = [rootId];
  const inChain = new Set<string>([rootId]);

  let curId = rootId;
  let depth = 0;
  while (true) {
    const curUnit = unitById.get(curId);
    if (!curUnit || curUnit.td?.role !== 'creep' || !curUnit.td.splitInto) {
      return { descendants };
    }
    const targetId = curUnit.td.splitInto.unitId;
    if (inChain.has(targetId)) {
      const cycleStart = chain.indexOf(targetId);
      const cyclePath = [...chain.slice(cycleStart), targetId].join(' -> ');
      return {
        descendants,
        issue: {
          code: 'TD_SPLIT_CYCLE',
          message: `Cyclic TD splitInto dependency detected: ${cyclePath}`,
        },
      };
    }
    depth += 1;
    if (depth > MAX_TD_SPLIT_DEPTH) {
      return {
        descendants,
        issue: {
          code: 'TD_SPLIT_MAX_DEPTH',
          message: `TD splitInto chain from "${rootId}" exceeds maximum depth of ${MAX_TD_SPLIT_DEPTH} splits`,
        },
      };
    }
    if (TD_BUILTIN_CREEP_IDS.has(targetId)) {
      return { descendants };
    }
    const targetUnit = unitById.get(targetId);
    if (!targetUnit) {
      return {
        descendants,
        issue: {
          code: 'TD_SPLIT_MISSING_TARGET',
          message: `TD creep "${curId}" references missing splitInto unit "${targetId}"`,
        },
      };
    }
    if (targetUnit.td?.role !== 'creep') {
      return {
        descendants,
        issue: {
          code: 'TD_SPLIT_INVALID_TARGET',
          message: `TD creep "${curId}" splitInto target "${targetId}" is not a TD creep`,
        },
      };
    }
    const targetModes = targetUnit.modes ?? ['standard'];
    if (!targetModes.includes('td')) {
      return {
        descendants,
        issue: {
          code: 'TD_SPLIT_INVALID_TARGET',
          message: `TD creep "${curId}" splitInto target "${targetId}" is not enabled for game mode "td"`,
        },
      };
    }
    descendants.push(targetId);
    chain.push(targetId);
    inChain.add(targetId);
    curId = targetId;
  }
}

let cachedLuacAvailable: boolean | null = null;
function isLuacAvailable(): boolean {
  if (cachedLuacAvailable !== null) {
    return cachedLuacAvailable;
  }
  try {
    execFileSync('luac', ['-v'], { stdio: 'ignore' });
    cachedLuacAvailable = true;
  } catch {
    cachedLuacAvailable = false;
  }
  return cachedLuacAvailable;
}

function checkLuaSyntaxWithLuac(luaSource: string): string | null {
  if (!isLuacAvailable()) {
    return null;
  }
  try {
    execFileSync('luac', ['-p', '-'], {
      input: luaSource,
      stdio: ['pipe', 'ignore', 'pipe'],
      encoding: 'utf8',
    });
    return null;
  } catch (err) {
    const stderr =
      err && typeof err === 'object' && 'stderr' in err
        ? String((err as { stderr?: unknown }).stderr ?? '').trim()
        : '';
    return stderr || (err instanceof Error ? err.message : String(err));
  }
}

const INTEGER_UNITDEF_FIELDS = new Set([
  'metalcost',
  'energycost',
  'buildtime',
  'health',
  'maxdamage',
  'buildcostmetal',
  'buildcostenergy',
]);

function resolveDefaultAssetCacheDir(): string {
  if (process.env.WITHIN_REASON_CACHE_DIR?.trim()) {
    return process.env.WITHIN_REASON_CACHE_DIR.trim();
  }
  if (process.env.BAR_RESUME_CACHE_DIR?.trim()) {
    return process.env.BAR_RESUME_CACHE_DIR.trim();
  }
  return path.join(os.homedir(), '.within-reason', 'data');
}

function escapeLuaString(value: string): string {
  let out = '';
  for (let i = 0; i < value.length; i++) {
    const ch = value[i];
    const code = value.charCodeAt(i);
    if (ch === '\\') {
      out += '\\\\';
    } else if (ch === '"') {
      out += '\\"';
    } else if (ch === '\n') {
      out += '\\n';
    } else if (ch === '\r') {
      out += '\\r';
    } else if (ch === '\t') {
      out += '\\t';
    } else if (code < 0x20 || code === 0x7f) {
      out += `\\${String(code).padStart(3, '0')}`;
    } else {
      out += ch;
    }
  }
  return out;
}

function isValidSafeTextField(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.trim().length > 0 &&
    !UNSAFE_PACK_FIELD_RE.test(value)
  );
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function validateRelativeAssetPath(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length === 0 || CONTROL_CHAR_RE.test(raw)) {
    return null;
  }
  if (raw.includes('\\') || raw.startsWith('/') || raw.endsWith('/')) {
    return null;
  }
  const segments = raw.split('/');
  for (const seg of segments) {
    if (!seg || seg === '.' || seg === '..' || seg.startsWith('.')) {
      return null;
    }
  }
  if (raw === 'pack.json' || raw === 'modinfo.lua') {
    return null;
  }
  return raw;
}

function parseUnitBuilders(
  raw: unknown,
): Record<string, string[]> | null | undefined {
  if (raw === undefined) {
    return undefined;
  }
  if (!isPlainObject(raw)) {
    return null;
  }
  const out: Record<string, string[]> = {};
  for (const [group, list] of Object.entries(raw)) {
    if (!SAFE_KEY_RE.test(group) || !Array.isArray(list)) {
      return null;
    }
    const seen = new Set<string>();
    const builders: string[] = [];
    for (const item of list) {
      if (typeof item !== 'string' || !UNIT_ID_RE.test(item)) {
        return null;
      }
      if (!seen.has(item)) {
        seen.add(item);
        builders.push(item);
      }
    }
    out[group] = builders;
  }
  return out;
}

function parseUnitOptionEffect(
  raw: unknown,
): BarMutatorUnitOptionEffect | null | undefined {
  if (raw === undefined) {
    return undefined;
  }
  if (!isPlainObject(raw) || typeof raw.kind !== 'string') {
    return null;
  }
  switch (raw.kind) {
    case 'builder_group': {
      if (typeof raw.group !== 'string' || !SAFE_KEY_RE.test(raw.group)) {
        return null;
      }
      return { kind: 'builder_group', group: raw.group };
    }
    case 'unitdef_scale': {
      if (!Array.isArray(raw.fields) || raw.fields.length === 0) {
        return null;
      }
      const fields: string[] = [];
      for (const f of raw.fields) {
        if (typeof f !== 'string' || !SAFE_KEY_RE.test(f)) {
          return null;
        }
        fields.push(f);
      }
      return { kind: 'unitdef_scale', fields };
    }
    case 'unitdef_set': {
      if (typeof raw.field !== 'string' || !SAFE_KEY_RE.test(raw.field)) {
        return null;
      }
      return { kind: 'unitdef_set', field: raw.field };
    }
    case 'weapon_damage_scale':
      return { kind: 'weapon_damage_scale' };
    case 'customparam': {
      if (typeof raw.param !== 'string' || !SAFE_KEY_RE.test(raw.param)) {
        return null;
      }
      return { kind: 'customparam', param: raw.param };
    }
    default:
      return null;
  }
}

function parseUnitOptions(
  raw: unknown,
): BarMutatorUnitOption[] | null | undefined {
  if (raw === undefined) {
    return undefined;
  }
  if (!Array.isArray(raw)) {
    return null;
  }
  const seenKeys = new Set<string>();
  const options: BarMutatorUnitOption[] = [];

  for (const item of raw) {
    if (!isPlainObject(item)) {
      return null;
    }
    if (
      typeof item.key !== 'string' ||
      !SAFE_KEY_RE.test(item.key) ||
      seenKeys.has(item.key)
    ) {
      return null;
    }
    seenKeys.add(item.key);

    if (
      typeof item.label !== 'string' ||
      item.label.trim().length === 0 ||
      CONTROL_CHAR_RE.test(item.label)
    ) {
      return null;
    }
    let desc: string | undefined;
    if (item.desc !== undefined) {
      if (typeof item.desc !== 'string' || CONTROL_CHAR_RE.test(item.desc)) {
        return null;
      }
      desc = item.desc;
    }

    const effect = parseUnitOptionEffect(item.effect);
    if (effect === null) {
      return null;
    }

    if (item.type === 'bool') {
      if (typeof item.default !== 'boolean') {
        return null;
      }
      options.push({
        key: item.key,
        type: 'bool',
        label: item.label,
        ...(desc !== undefined ? { desc } : {}),
        default: item.default,
        ...(effect !== undefined ? { effect } : {}),
      });
    } else if (item.type === 'number') {
      if (
        typeof item.min !== 'number' ||
        !Number.isFinite(item.min) ||
        typeof item.max !== 'number' ||
        !Number.isFinite(item.max) ||
        typeof item.step !== 'number' ||
        !Number.isFinite(item.step) ||
        typeof item.default !== 'number' ||
        !Number.isFinite(item.default) ||
        item.step <= 0 ||
        item.min > item.max ||
        item.default < item.min ||
        item.default > item.max
      ) {
        return null;
      }
      options.push({
        key: item.key,
        type: 'number',
        label: item.label,
        ...(desc !== undefined ? { desc } : {}),
        min: item.min,
        max: item.max,
        step: item.step,
        default: item.default,
        ...(effect !== undefined ? { effect } : {}),
      });
    } else if (item.type === 'list') {
      if (
        typeof item.default !== 'string' ||
        !Array.isArray(item.items) ||
        item.items.length === 0
      ) {
        return null;
      }
      const parsedItems: BarMutatorUnitOptionListItem[] = [];
      const itemKeys = new Set<string>();
      for (const rawChoice of item.items) {
        if (!isPlainObject(rawChoice)) {
          return null;
        }
        if (
          typeof rawChoice.key !== 'string' ||
          !SAFE_KEY_RE.test(rawChoice.key) ||
          itemKeys.has(rawChoice.key)
        ) {
          return null;
        }
        itemKeys.add(rawChoice.key);
        if (
          typeof rawChoice.name !== 'string' ||
          rawChoice.name.trim().length === 0 ||
          CONTROL_CHAR_RE.test(rawChoice.name)
        ) {
          return null;
        }
        let choiceDesc: string | undefined;
        if (rawChoice.desc !== undefined) {
          if (
            typeof rawChoice.desc !== 'string' ||
            CONTROL_CHAR_RE.test(rawChoice.desc)
          ) {
            return null;
          }
          choiceDesc = rawChoice.desc;
        }
        let builderGroups: string[] | undefined;
        if (rawChoice.builderGroups !== undefined) {
          if (!Array.isArray(rawChoice.builderGroups)) {
            return null;
          }
          builderGroups = [];
          for (const g of rawChoice.builderGroups) {
            if (typeof g !== 'string' || !SAFE_KEY_RE.test(g)) {
              return null;
            }
            builderGroups.push(g);
          }
        }
        parsedItems.push({
          key: rawChoice.key,
          name: rawChoice.name,
          ...(choiceDesc !== undefined ? { desc: choiceDesc } : {}),
          ...(builderGroups !== undefined ? { builderGroups } : {}),
        });
      }
      if (!itemKeys.has(item.default)) {
        return null;
      }
      options.push({
        key: item.key,
        type: 'list',
        label: item.label,
        ...(desc !== undefined ? { desc } : {}),
        default: item.default,
        items: parsedItems,
        ...(effect !== undefined ? { effect } : {}),
      });
    } else {
      return null;
    }
  }

  return options;
}

function parseUnitSummary(
  raw: unknown,
  defaultModes?: CustomUnitMode[],
): DiscoveredUnit | null {
  if (!isPlainObject(raw)) {
    return null;
  }
  if (
    typeof raw.id !== 'string' ||
    !UNIT_ID_RE.test(raw.id) ||
    typeof raw.name !== 'string' ||
    !raw.name.trim() ||
    CONTROL_CHAR_RE.test(raw.name) ||
    (raw.kind !== 'unit' && raw.kind !== 'building') ||
    typeof raw.description !== 'string'
  ) {
    return null;
  }

  let category: CustomUnitCategory | undefined;
  if (raw.category !== undefined) {
    if (
      typeof raw.category !== 'string' ||
      !VALID_UNIT_CATEGORIES.has(raw.category as CustomUnitCategory)
    ) {
      return null;
    }
    category = raw.category as CustomUnitCategory;
  }

  let author: string | undefined;
  if (raw.author !== undefined) {
    if (
      typeof raw.author !== 'string' ||
      raw.author.trim().length === 0 ||
      raw.author.trim().length > 64 ||
      CONTROL_CHAR_RE.test(raw.author)
    ) {
      return null;
    }
    author = raw.author.trim();
  }

  let group: string | undefined;
  if (raw.group !== undefined) {
    if (
      typeof raw.group !== 'string' ||
      raw.group.trim().length === 0 ||
      raw.group.trim().length > 64 ||
      CONTROL_CHAR_RE.test(raw.group)
    ) {
      return null;
    }
    group = raw.group.trim();
  }

  let modes: CustomUnitMode[] | undefined;
  if (raw.modes !== undefined) {
    if (!Array.isArray(raw.modes)) {
      return null;
    }
    const seenModes = new Set<CustomUnitMode>();
    modes = [];
    for (const m of raw.modes) {
      if (typeof m !== 'string' || !VALID_UNIT_MODES.has(m as CustomUnitMode)) {
        return null;
      }
      const modeVal = m as CustomUnitMode;
      if (!seenModes.has(modeVal)) {
        seenModes.add(modeVal);
        modes.push(modeVal);
      }
    }
  } else if (defaultModes !== undefined) {
    modes = [...defaultModes];
  }

  let tags: string[] | undefined;
  if (raw.tags !== undefined) {
    if (!Array.isArray(raw.tags)) {
      return null;
    }
    const seenTags = new Set<string>();
    tags = [];
    for (const t of raw.tags) {
      if (
        typeof t !== 'string' ||
        t.trim().length === 0 ||
        t.trim().length > 32 ||
        CONTROL_CHAR_RE.test(t)
      ) {
        return null;
      }
      const cleanTag = t.trim();
      if (!seenTags.has(cleanTag)) {
        seenTags.add(cleanTag);
        tags.push(cleanTag);
      }
    }
  }

  let files: string[] | undefined;
  if (raw.files !== undefined) {
    if (!Array.isArray(raw.files)) {
      return null;
    }
    const seen = new Set<string>();
    files = [];
    for (const f of raw.files) {
      const safe = validateRelativeAssetPath(f);
      if (!safe) {
        return null;
      }
      if (!seen.has(safe)) {
        seen.add(safe);
        files.push(safe);
      }
    }
  }

  const builders = parseUnitBuilders(raw.builders);
  if (builders === null) {
    return null;
  }

  const options = parseUnitOptions(raw.options);
  if (options === null) {
    return null;
  }

  let td: TdUnitManifestConfig | undefined;
  if (raw.td !== undefined) {
    const tdResult = parseTdManifestConfig(raw.td, 'unit.json', raw.id);
    if (tdResult.diagnostics.length > 0) {
      return null;
    }
    td = tdResult.td;
  }

  return {
    id: raw.id,
    name: raw.name,
    kind: raw.kind,
    ...(category !== undefined ? { category } : {}),
    description: raw.description,
    ...(author !== undefined ? { author } : {}),
    ...(group !== undefined ? { group } : {}),
    ...(modes !== undefined ? { modes } : {}),
    ...(tags !== undefined ? { tags } : {}),
    ...(files !== undefined ? { files } : {}),
    ...(builders !== undefined ? { builders } : {}),
    ...(options !== undefined ? { options } : {}),
    ...(td !== undefined ? { td } : {}),
  };
}

function parseUnitManifestFile(
  manifestPath: string,
  dirName: string,
): { unit: DiscoveredUnit | null; diagnostics: MutatorDiagnostic[] } {
  const diagnostics: MutatorDiagnostic[] = [];
  if (!fs.existsSync(manifestPath)) {
    diagnostics.push({
      sourcePath: manifestPath,
      unitId: dirName,
      severity: 'error',
      code: 'MISSING_UNIT_MANIFEST',
      message: `Missing required unit.json in "${dirName}"`,
    });
    return { unit: null, diagnostics };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  } catch (err) {
    diagnostics.push({
      sourcePath: manifestPath,
      unitId: dirName,
      severity: 'error',
      code: 'INVALID_JSON',
      message: `Failed to parse unit.json: ${err instanceof Error ? err.message : String(err)}`,
    });
    return { unit: null, diagnostics };
  }

  if (!isPlainObject(parsed)) {
    diagnostics.push({
      sourcePath: manifestPath,
      unitId: dirName,
      severity: 'error',
      code: 'INVALID_UNIT_MANIFEST',
      message: 'unit.json must be a JSON object',
    });
    return { unit: null, diagnostics };
  }

  const unit = parseUnitSummary(parsed, ['standard']);
  if (!unit) {
    const rawId =
      typeof parsed.id === 'string' && UNIT_ID_RE.test(parsed.id)
        ? parsed.id
        : dirName;
    const problems: string[] = [];
    if (typeof parsed.id !== 'string' || !UNIT_ID_RE.test(parsed.id)) {
      problems.push('invalid "id"');
    }
    if (typeof parsed.name !== 'string' || !parsed.name.trim() || CONTROL_CHAR_RE.test(parsed.name)) {
      problems.push('invalid "name"');
    }
    if (parsed.kind !== 'unit' && parsed.kind !== 'building') {
      problems.push('"kind" must be "unit" or "building"');
    }
    if (typeof parsed.description !== 'string') {
      problems.push('"description" must be a string');
    }
    if (
      parsed.category !== undefined &&
      (typeof parsed.category !== 'string' ||
        !VALID_UNIT_CATEGORIES.has(parsed.category as CustomUnitCategory))
    ) {
      problems.push('invalid "category"');
    }
    if (
      parsed.author !== undefined &&
      (typeof parsed.author !== 'string' ||
        !parsed.author.trim() ||
        parsed.author.trim().length > 64 ||
        CONTROL_CHAR_RE.test(parsed.author))
    ) {
      problems.push('invalid "author"');
    }
    if (
      parsed.group !== undefined &&
      (typeof parsed.group !== 'string' ||
        !parsed.group.trim() ||
        parsed.group.trim().length > 64 ||
        CONTROL_CHAR_RE.test(parsed.group))
    ) {
      problems.push('invalid "group"');
    }
    if (parsed.modes !== undefined) {
      if (
        !Array.isArray(parsed.modes) ||
        parsed.modes.some(
          (m) => typeof m !== 'string' || !VALID_UNIT_MODES.has(m as CustomUnitMode),
        )
      ) {
        problems.push(`"modes" must be an array of values from ${UNIT_MODE_CHOICES}`);
      }
    }
    if (parsed.tags !== undefined) {
      if (
        !Array.isArray(parsed.tags) ||
        parsed.tags.some(
          (t) =>
            typeof t !== 'string' ||
            !t.trim() ||
            t.trim().length > 32 ||
            CONTROL_CHAR_RE.test(t),
        )
      ) {
        problems.push('invalid "tags" array');
      }
    }
    if (parseUnitBuilders(parsed.builders) === null) {
      problems.push('invalid "builders" map');
    }
    if (parseUnitOptions(parsed.options) === null) {
      problems.push('invalid "options" array');
    }
    if (parsed.td !== undefined) {
      const tdResult = parseTdManifestConfig(parsed.td, manifestPath, rawId);
      for (const diag of tdResult.diagnostics) {
        problems.push(diag.message);
      }
    }
    diagnostics.push({
      sourcePath: manifestPath,
      unitId: rawId,
      severity: 'error',
      code: 'INVALID_UNIT_MANIFEST',
      message: `Invalid unit.json schema: ${problems.length > 0 ? problems.join('; ') : 'failed field validation'}`,
    });
    return { unit: null, diagnostics };
  }

  return { unit, diagnostics };
}

function cloneUnitSummary(unit: DiscoveredUnit): BarMutatorUnitSummary {
  const out: BarMutatorUnitSummary = {
    id: unit.id,
    name: unit.name,
    kind: unit.kind,
    ...(unit.category !== undefined ? { category: unit.category } : {}),
    description: unit.description,
    ...(unit.author !== undefined ? { author: unit.author } : {}),
    ...(unit.group !== undefined ? { group: unit.group } : {}),
    ...(unit.modes !== undefined ? { modes: [...unit.modes] } : {}),
    ...(unit.tags !== undefined ? { tags: [...unit.tags] } : {}),
  };
  if (unit.builders !== undefined) {
    const buildersCopy: Record<string, string[]> = {};
    for (const [k, v] of Object.entries(unit.builders)) {
      buildersCopy[k] = [...v];
    }
    out.builders = buildersCopy;
  }
  if (unit.options !== undefined) {
    out.options = unit.options.map((opt) => {
      if (opt.type === 'list') {
        return {
          ...opt,
          items: opt.items.map((it) => ({
            ...it,
            ...(it.builderGroups
              ? { builderGroups: [...it.builderGroups] }
              : {}),
          })),
          ...(opt.effect ? { effect: { ...opt.effect } } : {}),
        };
      }
      if (opt.effect?.kind === 'unitdef_scale') {
        return {
          ...opt,
          effect: { kind: 'unitdef_scale', fields: [...opt.effect.fields] },
        };
      }
      return {
        ...opt,
        ...(opt.effect ? { effect: { ...opt.effect } } : {}),
      };
    });
  }
  if (unit.td !== undefined) {
    if (unit.td.role === 'tower') {
      out.td = {
        ...unit.td,
        ...(unit.td.footprint
          ? { footprint: [unit.td.footprint[0], unit.td.footprint[1]] as [number, number] }
          : {}),
        ...(unit.td.counters ? { counters: [...unit.td.counters] } : {}),
      };
    } else {
      out.td = {
        ...unit.td,
        domains: [...unit.td.domains],
        ...(unit.td.splitInto ? { splitInto: { ...unit.td.splitInto } } : {}),
      };
    }
  }
  return out;
}

function parsePackManifest(packDir: string): DiscoveredPack | null {
  const manifestPath = path.join(packDir, 'pack.json');
  if (!fs.existsSync(manifestPath)) {
    return null;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  } catch {
    return null;
  }

  if (!isPlainObject(parsed)) {
    return null;
  }

  if (typeof parsed.id !== 'string' || !PACK_ID_RE.test(parsed.id)) {
    return null;
  }
  if (
    !isValidSafeTextField(parsed.name) ||
    !isValidSafeTextField(parsed.shortName) ||
    !isValidSafeTextField(parsed.version) ||
    !isValidSafeTextField(parsed.mutator)
  ) {
    return null;
  }
  if (typeof parsed.description !== 'string' || !Array.isArray(parsed.units)) {
    return null;
  }

  let kind: MutatorPackKind = 'units';
  if (parsed.kind !== undefined) {
    if (parsed.kind !== 'units' && parsed.kind !== 'mode') {
      return null;
    }
    kind = parsed.kind;
  }

  const defaultModes: CustomUnitMode[] =
    kind === 'mode' ? ['internal'] : ['standard'];
  const units: DiscoveredUnit[] = [];
  const seenUnitIds = new Set<string>();
  for (const rawUnit of parsed.units) {
    const unit = parseUnitSummary(rawUnit, defaultModes);
    if (!unit || seenUnitIds.has(unit.id)) {
      return null;
    }
    seenUnitIds.add(unit.id);
    units.push(unit);
  }

  return {
    id: parsed.id,
    name: parsed.name,
    shortName: parsed.shortName,
    version: parsed.version,
    mutator: parsed.mutator,
    description: parsed.description,
    kind,
    units,
    dir: packDir,
  };
}

function collectPackFiles(packDir: string): ZipEntryInput[] {
  const entries: ZipEntryInput[] = [];

  const walk = (currentDir: string, relPrefix: string): void => {
    const dirEntries = fs.readdirSync(currentDir, { withFileTypes: true });
    for (const entry of dirEntries) {
      if (entry.name.startsWith('.')) {
        continue;
      }
      const relPath = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
      if (relPath === 'pack.json' || relPath === 'modinfo.lua') {
        continue;
      }
      const fullPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath, relPath);
      } else if (entry.isFile()) {
        entries.push({
          path: relPath,
          data: fs.readFileSync(fullPath),
        });
      }
    }
  };

  walk(packDir, '');
  return entries;
}

function collectSafeFeatureFiles(
  featureDir: string,
  featureId: string,
): ZipEntryInput[] {
  let realFeatureDir: string;
  try {
    realFeatureDir = fs.realpathSync(featureDir);
  } catch (err) {
    throw new Error(
      `Cannot resolve feature pack "${featureId}" directory: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  const realRootPrefix = realFeatureDir.endsWith(path.sep)
    ? realFeatureDir
    : `${realFeatureDir}${path.sep}`;

  const entries: ZipEntryInput[] = [];

  const walk = (currentDir: string, relPrefix: string): void => {
    const dirEntries = fs.readdirSync(currentDir, { withFileTypes: true });
    dirEntries.sort((a, b) =>
      a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
    );

    for (const entry of dirEntries) {
      const relPath = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
      if (entry.name.startsWith('.')) {
        throw new Error(
          `Hidden file or directory "${relPath}" is not allowed in feature pack "${featureId}"`,
        );
      }
      if (
        entry.name === '..' ||
        entry.name.includes('/') ||
        entry.name.includes('\\') ||
        CONTROL_CHAR_RE.test(entry.name)
      ) {
        throw new Error(
          `Unsafe path "${relPath}" in feature pack "${featureId}"`,
        );
      }
      const lowerRel = relPath.toLowerCase();
      if (lowerRel === 'modinfo.lua' || lowerRel === 'pack.json') {
        throw new Error(
          `Forbidden manifest file "${relPath}" in feature pack "${featureId}"`,
        );
      }

      const fullPath = path.join(currentDir, entry.name);
      let resolvedReal: string;
      let stat: fs.Stats;
      try {
        resolvedReal = fs.realpathSync(fullPath);
        stat = fs.statSync(resolvedReal);
      } catch (err) {
        throw new Error(
          `Broken or unreadable symlink/file "${relPath}" in feature pack "${featureId}": ${err instanceof Error ? err.message : String(err)}`,
        );
      }

      if (
        resolvedReal !== realFeatureDir &&
        !resolvedReal.startsWith(realRootPrefix)
      ) {
        throw new Error(
          `Symlink "${relPath}" escapes feature pack "${featureId}" directory`,
        );
      }

      if (stat.isDirectory()) {
        walk(fullPath, relPath);
      } else if (stat.isFile()) {
        const data = fs.readFileSync(resolvedReal);
        if (lowerRel.endsWith('.lua')) {
          const luaErr = checkLuaSyntaxWithLuac(data.toString('utf8'));
          if (luaErr) {
            throw new Error(
              `Lua syntax check failed for feature "${featureId}" file "${relPath}": ${luaErr}`,
            );
          }
        }
        entries.push({ path: relPath, data });
      }
    }
  };

  walk(featureDir, '');
  entries.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  if (entries.length === 0) {
    throw new Error(`Feature pack "${featureId}" contains no files`);
  }
  return entries;
}

function renderModInfoLua(
  meta: {
    name: string;
    description: string;
    shortName: string;
    version: string;
    mutator: string;
  },
  baseGameType: string,
): string {
  return [
    'return {',
    `    name = "${escapeLuaString(meta.name)}",`,
    `    description = "${escapeLuaString(meta.description)}",`,
    `    shortName = "${escapeLuaString(meta.shortName)}",`,
    `    version = "${escapeLuaString(meta.version)}",`,
    `    mutator = "${escapeLuaString(meta.mutator)}",`,
    '    game = "Beyond All Reason",',
    '    shortGame = "BYAR",',
    '    modtype = 1,',
    '    depend = {',
    `        "${escapeLuaString(baseGameType)}",`,
    '    },',
    '}',
    '',
  ].join('\n');
}

function renderUnitDefWithModOptions(
  unit: DiscoveredUnit,
  origLua: string,
): string {
  const unitDefOptions = (unit.options ?? []).filter(
    (opt) =>
      opt.effect &&
      (opt.effect.kind === 'unitdef_scale' ||
        opt.effect.kind === 'unitdef_set' ||
        opt.effect.kind === 'weapon_damage_scale' ||
        opt.effect.kind === 'customparam'),
  );
  if (unitDefOptions.length === 0) {
    return origLua;
  }

  const lines: string[] = [
    'local _origDefs = (function(...)',
    origLua.endsWith('\n') ? origLua.slice(0, -1) : origLua,
    'end)(...)',
    `local _ud = _origDefs and _origDefs["${unit.id}"]`,
    'if type(_ud) == "table" then',
    '    local _modOpts = (Spring and Spring.GetModOptions and Spring.GetModOptions()) or {}',
  ];

  for (const opt of unitDefOptions) {
    const modKey = `barcu_${unit.id}_${opt.key}`;
    const effect = opt.effect!;
    lines.push('    do');
    lines.push(`        local _raw = _modOpts["${modKey}"]`);

    if (opt.type === 'number') {
      lines.push('        local _val = tonumber(_raw)');
      lines.push(`        if _val == nil then _val = ${opt.default} end`);
      lines.push(
        `        if _val < ${opt.min} then _val = ${opt.min} elseif _val > ${opt.max} then _val = ${opt.max} end`,
      );
    } else if (opt.type === 'bool') {
      lines.push('        local _val');
      lines.push('        if _raw == nil then');
      lines.push(`            _val = ${opt.default ? 'true' : 'false'}`);
      lines.push('        else');
      lines.push(
        '            _val = (_raw == true or _raw == "1" or _raw == "true" or _raw == 1)',
      );
      lines.push('        end');
    } else {
      lines.push(
        `        local _val = (_raw ~= nil and tostring(_raw)) or "${escapeLuaString(opt.default)}"`,
      );
    }

    if (effect.kind === 'unitdef_scale') {
      for (const field of effect.fields) {
        lines.push(`        if type(_ud["${field}"]) == "number" then`);
        if (INTEGER_UNITDEF_FIELDS.has(field)) {
          lines.push(
            `            _ud["${field}"] = math.max(1, math.floor(_ud["${field}"] * _val + 0.5))`,
          );
        } else {
          lines.push(`            _ud["${field}"] = _ud["${field}"] * _val`);
        }
        lines.push('        end');
      }
    } else if (effect.kind === 'unitdef_set') {
      lines.push(`        _ud["${effect.field}"] = _val`);
    } else if (effect.kind === 'weapon_damage_scale') {
      lines.push('        if type(_ud.weapondefs) == "table" then');
      lines.push('            for _, _wdef in pairs(_ud.weapondefs) do');
      lines.push(
        '                if type(_wdef) == "table" and type(_wdef.damage) == "table" then',
      );
      lines.push(
        '                    for _armorType, _dmg in pairs(_wdef.damage) do',
      );
      lines.push('                        if type(_dmg) == "number" then');
      lines.push(
        '                            _wdef.damage[_armorType] = math.max(1, math.floor(_dmg * _val + 0.5))',
      );
      lines.push('                        end');
      lines.push('                    end');
      lines.push('                end');
      lines.push('            end');
      lines.push('        end');
    } else if (effect.kind === 'customparam') {
      lines.push('        if type(_ud.customparams) ~= "table" then');
      lines.push('            _ud.customparams = {}');
      lines.push('        end');
      lines.push(
        `        _ud.customparams["${effect.param}"] = tostring(_val)`,
      );
    }

    lines.push('    end');
  }

  lines.push('end');
  lines.push('return _origDefs');
  lines.push('');

  return lines.join('\n');
}

function unitHasBuilderOptions(unit: DiscoveredUnit): boolean {
  for (const opt of unit.options ?? []) {
    if (opt.type === 'bool' && opt.effect?.kind === 'builder_group') {
      return true;
    }
    if (
      opt.type === 'list' &&
      opt.items.some((item) => item.builderGroups !== undefined)
    ) {
      return true;
    }
  }
  return false;
}

function renderBuildOptionsGadgetLua(units: DiscoveredUnit[]): string {
  const unitsWithBuilders = units.filter(
    (u) => u.builders && Object.keys(u.builders).length > 0,
  );

  const lines: string[] = [
    'local gadget = gadget',
    '',
    'function gadget:GetInfo()',
    '    return {',
    '        name = "Within Reason Custom Mutator Build Options",',
    '        desc = "Registers custom mutator units and buildings via GG.DynamicBuildOptions",',
    '        author = "Within Reason Custom Pack",',
    '        date = "2026.12.18",',
    '        license = "GNU GPL, v2 or later",',
    '        layer = 1,',
    '        enabled = true,',
    '    }',
    'end',
    '',
    'if not gadgetHandler:IsSyncedCode() then',
    '    return',
    'end',
    '',
    'function gadget:Initialize()',
    '    if not GG or not GG.DynamicBuildOptions or not GG.DynamicBuildOptions.Add then',
    '        Spring.Log("zzz_mutator_buildoptions", LOG.WARNING, "GG.DynamicBuildOptions.Add unavailable")',
    '        return',
    '    end',
    '    local modOpts = (Spring and Spring.GetModOptions and Spring.GetModOptions()) or {}',
  ];

  for (const unit of unitsWithBuilders) {
    const buildersMap = unit.builders!;
    const groupNames = Object.keys(buildersMap).sort();

    lines.push('    do');
    lines.push(`        local builtDef = UnitDefNames["${unit.id}"]`);
    lines.push('        if builtDef then');
    lines.push('            local groups = {');
    for (const grp of groupNames) {
      const listLiteral = buildersMap[grp]
        .map((b) => `"${b}"`)
        .join(', ');
      lines.push(`                ["${grp}"] = { ${listLiteral} },`);
    }
    lines.push('            }');
    lines.push('            local activeGroups = {}');

    if (!unitHasBuilderOptions(unit)) {
      for (const grp of groupNames) {
        lines.push(`            activeGroups["${grp}"] = true`);
      }
    } else {
      for (const opt of unit.options ?? []) {
        const modKey = `barcu_${unit.id}_${opt.key}`;
        if (opt.type === 'bool' && opt.effect?.kind === 'builder_group') {
          lines.push('            do');
          lines.push(`                local _raw = modOpts["${modKey}"]`);
          lines.push('                local _on');
          lines.push('                if _raw == nil then');
          lines.push(`                    _on = ${opt.default ? 'true' : 'false'}`);
          lines.push('                else');
          lines.push(
            '                    _on = (_raw == true or _raw == "1" or _raw == "true" or _raw == 1)',
          );
          lines.push('                end');
          lines.push('                if _on then');
          lines.push(
            `                    activeGroups["${opt.effect.group}"] = true`,
          );
          lines.push('                end');
          lines.push('            end');
        } else if (
          opt.type === 'list' &&
          opt.items.some((it) => it.builderGroups !== undefined)
        ) {
          lines.push('            do');
          lines.push('                local _listMap = {');
          for (const item of opt.items) {
            const groupsLit = (item.builderGroups ?? [])
              .map((g) => `"${g}"`)
              .join(', ');
            lines.push(`                    ["${item.key}"] = { ${groupsLit} },`);
          }
          lines.push('                }');
          lines.push(`                local _raw = modOpts["${modKey}"]`);
          lines.push(
            `                local _sel = (_raw ~= nil and tostring(_raw)) or "${opt.default}"`,
          );
          lines.push(
            `                local _chosen = _listMap[_sel] or _listMap["${opt.default}"]`,
          );
          lines.push('                if _chosen then');
          lines.push('                    for _, _grp in ipairs(_chosen) do');
          lines.push('                        activeGroups[_grp] = true');
          lines.push('                    end');
          lines.push('                end');
          lines.push('            end');
        }
      }
    }

    const groupOrderLiteral = groupNames.map((g) => `"${g}"`).join(', ');
    lines.push('            local seenBuilders = {}');
    lines.push(
      `            for _, groupName in ipairs({ ${groupOrderLiteral} }) do`,
    );
    lines.push(
      '                if activeGroups[groupName] and groups[groupName] then',
    );
    lines.push(
      '                    for _, builderName in ipairs(groups[groupName]) do',
    );
    lines.push('                        if not seenBuilders[builderName] then');
    lines.push('                            seenBuilders[builderName] = true');
    lines.push(
      '                            local builderDef = UnitDefNames[builderName]',
    );
    lines.push('                            if builderDef then');
    lines.push(
      '                                GG.DynamicBuildOptions.Add(builtDef.id, builderDef.id)',
    );
    lines.push('                            end');
    lines.push('                        end');
    lines.push('                    end');
    lines.push('                end');
    lines.push('            end');
    lines.push('        end');
    lines.push('    end');
  }

  lines.push('end');
  lines.push('');

  return lines.join('\n');
}

function renderLuaStringArray(items: readonly string[]): string {
  return `{ ${items.map((item) => `"${escapeLuaString(item)}"`).join(', ')} }`;
}

function renderTdCustomPacksLua(units: DiscoveredUnit[]): string {
  const sorted = [...units].sort((a, b) =>
    a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
  );
  const towers = sorted.filter((u) => u.td?.role === 'tower');
  const creeps = sorted.filter((u) => u.td?.role === 'creep');

  const lines: string[] = [
    '-- Generated by Within Reason MutatorService for Tower Defense custom packs',
    'return {',
    '    towers = {',
  ];

  for (const unit of towers) {
    if (unit.td?.role !== 'tower') continue;
    const td = unit.td;
    lines.push('        {');
    lines.push(`            id = "${escapeLuaString(unit.id)}",`);
    lines.push(`            name = "${escapeLuaString(unit.name)}",`);
    lines.push(`            description = "${escapeLuaString(unit.description)}",`);
    if (unit.group) {
      lines.push(`            group = "${escapeLuaString(unit.group)}",`);
    }
    lines.push(`            category = "${escapeLuaString(td.category)}",`);
    lines.push(`            cost = ${td.cost},`);
    if (td.footprint) {
      lines.push(
        `            footprint = { ${td.footprint[0]}, ${td.footprint[1]} },`,
      );
    }
    if (td.counters && td.counters.length > 0) {
      lines.push(`            counters = ${renderLuaStringArray(td.counters)},`);
    }
    if (td.levelCostMult !== undefined) {
      lines.push(`            levelCostMult = ${td.levelCostMult},`);
    }
    if (td.sellRefundRatio !== undefined) {
      lines.push(`            sellRefundRatio = ${td.sellRefundRatio},`);
    }
    if (td.packTag) {
      lines.push(`            packTag = "${escapeLuaString(td.packTag)}",`);
    }
    lines.push('        },');
  }

  lines.push('    },');
  lines.push('    creeps = {');

  for (const unit of creeps) {
    if (unit.td?.role !== 'creep') continue;
    const td = unit.td;
    lines.push('        {');
    lines.push(`            id = "${escapeLuaString(unit.id)}",`);
    lines.push(`            name = "${escapeLuaString(unit.name)}",`);
    lines.push(`            description = "${escapeLuaString(unit.description)}",`);
    if (unit.group) {
      lines.push(`            group = "${escapeLuaString(unit.group)}",`);
    }
    lines.push(`            domains = ${renderLuaStringArray(td.domains)},`);
    lines.push(`            tier = ${td.tier},`);
    lines.push(`            hp = ${td.hp},`);
    lines.push(`            speed = ${td.speed},`);
    lines.push(`            bounty = ${td.bounty},`);
    if (td.livesCost !== undefined) {
      lines.push(`            livesCost = ${td.livesCost},`);
    }
    if (td.splitInto) {
      lines.push(
        `            splitInto = { unitId = "${escapeLuaString(td.splitInto.unitId)}", count = ${td.splitInto.count} },`,
      );
    }
    if (td.packTag) {
      lines.push(`            packTag = "${escapeLuaString(td.packTag)}",`);
    }
    lines.push('        },');
  }

  lines.push('    },');
  lines.push('}');
  lines.push('');
  return lines.join('\n');
}

function readPackEnglishTranslations(packDir: string): {
  names: Record<string, string>;
  descriptions: Record<string, string>;
} {
  const names: Record<string, string> = {};
  const descriptions: Record<string, string> = {};
  const langDir = path.join(packDir, 'language', 'en');
  if (!fs.existsSync(langDir)) {
    return { names, descriptions };
  }
  let entries: string[];
  try {
    entries = fs
      .readdirSync(langDir)
      .filter((f) => f.endsWith('.json') && !f.startsWith('.'))
      .sort();
  } catch {
    return { names, descriptions };
  }

  for (const fileName of entries) {
    try {
      const parsed = JSON.parse(
        fs.readFileSync(path.join(langDir, fileName), 'utf8'),
      ) as unknown;
      if (!isPlainObject(parsed) || !isPlainObject(parsed.units)) {
        continue;
      }
      if (isPlainObject(parsed.units.names)) {
        for (const [k, v] of Object.entries(parsed.units.names)) {
          if (typeof v === 'string') {
            names[k] = v;
          }
        }
      }
      if (isPlainObject(parsed.units.descriptions)) {
        for (const [k, v] of Object.entries(parsed.units.descriptions)) {
          if (typeof v === 'string') {
            descriptions[k] = v;
          }
        }
      }
    } catch {
      // Ignore malformed translation files
    }
  }
  return { names, descriptions };
}

function writeFileAtomic(targetPath: string, data: Buffer): void {
  const dir = path.dirname(targetPath);
  fs.mkdirSync(dir, { recursive: true });
  const baseName = path.basename(targetPath);
  const tmpPath = path.join(
    dir,
    `.${baseName}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  );
  try {
    fs.writeFileSync(tmpPath, data);
    fs.renameSync(tmpPath, targetPath);
  } catch (err) {
    try {
      fs.rmSync(tmpPath, { force: true });
    } catch {
      // Ignore temp cleanup failure
    }
    throw err;
  }
}

function buildArchiveResult(
  cached: CachedBuildEntry,
  roomId: string,
): BuiltMutatorArchive {
  return {
    spec: {
      id: cached.id,
      name: cached.name,
      fileName: cached.fileName,
      sha256: cached.sha256,
      downloadUrl: `/api/rooms/${encodeURIComponent(roomId)}/mutators/${encodeURIComponent(cached.id)}.sdz`,
      gameType: cached.gameType,
    },
    missingQuickStartConfig: cached.missingQuickStartConfig,
    version: cached.version,
    archivePath: cached.archivePath,
    buffer: cached.buffer,
  };
}

export class MutatorService {
  private readonly mutatorsDirs: string[];
  private readonly cacheDir: string;
  private readonly catalog: Pick<ModOptionsCatalogService, 'readQuickStartConfig'>;
  private readonly quietDiagnostics: boolean;
  private readonly warnedDiagnosticKeys = new Set<string>();
  private lastDiscoveryDiagnostics: MutatorDiagnostic[] = [];
  private readonly builtCache = new Map<string, CachedBuildEntry>();
  private readonly composedByIdAndGame = new Map<string, CachedBuildEntry>();
  private readonly cachedByArchiveId = new Map<string, CachedBuildEntry>();

  constructor(options?: MutatorServiceOptions) {
    this.quietDiagnostics = Boolean(options?.quietDiagnostics);
    this.cacheDir = path.resolve(
      options?.cacheDir?.trim()
        ? options.cacheDir.trim()
        : resolveDefaultAssetCacheDir(),
    );

    this.catalog = options?.catalog ?? new ModOptionsCatalogService({ assetCacheDir: this.cacheDir });

    const candidateDirs =
      options?.mutatorsDirs ??
      [
        process.env.BAR_MUTATORS_DIR,
        path.join(findRepoRoot(), 'mutators'),
        path.join(this.cacheDir, 'mutators'),
      ].filter((d): d is string => Boolean(d && d.trim()));

    const seen = new Set<string>();
    const deduped: string[] = [];
    for (const dir of candidateDirs) {
      if (!dir || !dir.trim()) {
        continue;
      }
      const resolved = path.resolve(dir.trim());
      if (!seen.has(resolved)) {
        seen.add(resolved);
        deduped.push(resolved);
      }
    }
    this.mutatorsDirs = deduped;
  }

  private emitDiscoveryDiagnostics(diagnostics: MutatorDiagnostic[]): void {
    this.lastDiscoveryDiagnostics = diagnostics;
    if (this.quietDiagnostics) {
      return;
    }
    for (const diag of diagnostics) {
      if (diag.severity !== 'error') {
        continue;
      }
      const key = `${diag.sourcePath}::${diag.code}::${diag.message}`;
      if (this.warnedDiagnosticKeys.has(key)) {
        continue;
      }
      this.warnedDiagnosticKeys.add(key);
      console.warn(
        `[MutatorService] ${diag.code} (${diag.sourcePath}): ${diag.message}`,
      );
    }
  }

  getDiscoveryDiagnostics(): MutatorDiagnostic[] {
    this.discoverStandaloneUnits();
    return this.lastDiscoveryDiagnostics.map((d) => ({ ...d }));
  }

  private discoverStandaloneUnits(): Map<string, ResolvedUnitEntry> {
    const units = new Map<string, ResolvedUnitEntry>();
    const diagnostics: MutatorDiagnostic[] = [];

    for (const rootDir of this.mutatorsDirs) {
      const unitsRoot = path.join(rootDir, 'units');
      if (!fs.existsSync(unitsRoot)) {
        continue;
      }
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(unitsRoot, { withFileTypes: true });
      } catch {
        continue;
      }
      entries.sort((a, b) =>
        a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
      );
      for (const entry of entries) {
        if (entry.name.startsWith('.')) {
          continue;
        }
        const unitDir = path.join(unitsRoot, entry.name);
        let isDir = entry.isDirectory();
        if (!isDir && entry.isSymbolicLink()) {
          try {
            isDir = fs.statSync(unitDir).isDirectory();
          } catch {
            isDir = false;
          }
        }
        if (!isDir) {
          continue;
        }

        const manifestPath = path.join(unitDir, 'unit.json');
        const { unit, diagnostics: parseDiags } = parseUnitManifestFile(
          manifestPath,
          entry.name,
        );
        if (parseDiags.length > 0) {
          diagnostics.push(...parseDiags);
          continue;
        }
        if (!unit) {
          continue;
        }
        if (!STANDALONE_UNIT_ID_RE.test(entry.name) || !STANDALONE_UNIT_ID_RE.test(unit.id)) {
          diagnostics.push({
            sourcePath: manifestPath,
            unitId: unit.id,
            severity: 'error',
            code: 'INVALID_UNIT_ID',
            message: `Standalone unit "${unit.id}" in folder "${entry.name}" must match /^zzz_[a-z0-9_]{1,60}$/`,
          });
          continue;
        }
        if (unit.id !== entry.name) {
          diagnostics.push({
            sourcePath: manifestPath,
            unitId: unit.id,
            severity: 'error',
            code: 'FOLDER_ID_MISMATCH',
            message: `Folder name "${entry.name}" does not match unit.json id "${unit.id}"`,
          });
          continue;
        }

        const builderDiags = validateBuilderGroupReferences(unit, manifestPath);
        if (builderDiags.length > 0) {
          diagnostics.push(...builderDiags);
          continue;
        }

        const collected = collectSafeUnitFiles(unitDir, unit.id);
        if (collected.diagnostics.some((d) => d.severity === 'error')) {
          diagnostics.push(...collected.diagnostics);
          continue;
        }
        if (!collected.files.includes(`units/${unit.id}.lua`)) {
          diagnostics.push({
            sourcePath: path.join(unitDir, 'units', `${unit.id}.lua`),
            unitId: unit.id,
            severity: 'error',
            code: 'MISSING_UNITDEF_LUA',
            message: `Required UnitDef file "units/${unit.id}.lua" not found`,
          });
          continue;
        }

        if (units.has(unit.id)) {
          continue;
        }
        const resolvedFiles =
          unit.files && unit.files.length > 0 ? unit.files : collected.files;
        units.set(unit.id, {
          sourceDir: unitDir,
          sourceLabel: `unit "${unit.id}"`,
          unit: {
            ...unit,
            files: resolvedFiles,
          },
        });
      }
    }

    this.emitDiscoveryDiagnostics(diagnostics);
    return units;
  }

  private discoverPacks(): Map<string, DiscoveredPack> {
    const packs = new Map<string, DiscoveredPack>();
    for (const rootDir of this.mutatorsDirs) {
      if (!fs.existsSync(rootDir)) {
        continue;
      }
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(rootDir, { withFileTypes: true });
      } catch {
        continue;
      }
      entries.sort((a, b) =>
        a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
      );
      for (const entry of entries) {
        if (
          entry.name.startsWith('.') ||
          entry.name === 'units' ||
          entry.name === 'features'
        ) {
          continue;
        }
        const packDir = path.join(rootDir, entry.name);
        let isDir = entry.isDirectory();
        if (!isDir && entry.isSymbolicLink()) {
          try {
            isDir = fs.statSync(packDir).isDirectory();
          } catch {
            isDir = false;
          }
        }
        if (!isDir) {
          continue;
        }
        const pack = parsePackManifest(packDir);
        if (!pack || packs.has(pack.id)) {
          continue;
        }
        packs.set(pack.id, pack);
      }
    }
    return packs;
  }

  private buildUnitIndex(
    packs: Map<string, DiscoveredPack>,
  ): Map<string, ResolvedUnitEntry> {
    const index = this.discoverStandaloneUnits();
    for (const pack of packs.values()) {
      if (pack.kind === 'mode') {
        continue;
      }
      for (const unit of pack.units) {
        if (!index.has(unit.id)) {
          index.set(unit.id, {
            sourceDir: pack.dir,
            sourceLabel: `pack "${pack.id}"`,
            unit,
          });
        }
      }
    }
    return index;
  }

  listUnits(gameMode?: CustomGameMode): BarMutatorUnitSummary[] {
    const unitIndex = this.buildUnitIndex(this.discoverPacks());
    const out: BarMutatorUnitSummary[] = [];
    for (const entry of unitIndex.values()) {
      if (gameMode !== undefined && !isUnitEnabledForMode(entry.unit, gameMode)) {
        continue;
      }
      out.push(cloneUnitSummary(entry.unit));
    }
    out.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    return out;
  }

  listCatalog(): BarMutatorCatalogEntry[] {
    const packs = this.discoverPacks();
    return [...packs.values()].map((pack) => ({
      id: pack.id,
      name: pack.name,
      version: pack.version,
      description: pack.description,
      kind: pack.kind,
      units: pack.units.map(cloneUnitSummary),
    }));
  }

  validateAll(filterUnitIds?: string[]): MutatorValidationReport {
    const filterSet =
      filterUnitIds && filterUnitIds.length > 0
        ? new Set(filterUnitIds.map((id) => id.trim()).filter(Boolean))
        : null;

    const diagnostics: MutatorDiagnostic[] = [];
    const checkedUnits: string[] = [];
    const seenIds = new Map<string, string>();
    const allValidEntries: ResolvedUnitEntry[] = [];
    const checkedValidIds = new Set<string>();
    const foundFilterIds = new Set<string>();

    for (const rootDir of this.mutatorsDirs) {
      const unitsRoot = path.join(rootDir, 'units');
      if (!fs.existsSync(unitsRoot)) {
        continue;
      }
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(unitsRoot, { withFileTypes: true });
      } catch {
        continue;
      }
      entries.sort((a, b) =>
        a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
      );

      for (const entry of entries) {
        if (entry.name.startsWith('.')) {
          continue;
        }
        const unitDir = path.join(unitsRoot, entry.name);
        let isDir = entry.isDirectory();
        if (!isDir && entry.isSymbolicLink()) {
          try {
            isDir = fs.statSync(unitDir).isDirectory();
          } catch {
            isDir = false;
          }
        }
        if (!isDir) {
          continue;
        }

        const manifestPath = path.join(unitDir, 'unit.json');
        const { unit: parsedUnit, diagnostics: parseDiags } =
          parseUnitManifestFile(manifestPath, entry.name);
        const effectiveId = parsedUnit?.id ?? entry.name;
        const isMatchedByFilter =
          !filterSet ||
          filterSet.has(entry.name) ||
          filterSet.has(effectiveId);

        if (filterSet && isMatchedByFilter) {
          if (filterSet.has(entry.name)) foundFilterIds.add(entry.name);
          if (filterSet.has(effectiveId)) foundFilterIds.add(effectiveId);
        }

        const prevDir = seenIds.get(effectiveId);
        if (prevDir) {
          if (isMatchedByFilter) {
            checkedUnits.push(effectiveId);
            diagnostics.push({
              sourcePath: unitDir,
              unitId: effectiveId,
              severity: 'error',
              code: 'DUPLICATE_UNIT_ID',
              message: `Duplicate unit id "${effectiveId}" (already defined in "${prevDir}")`,
            });
          }
          continue;
        }
        seenIds.set(effectiveId, unitDir);

        const validated = validateStandaloneUnitDir(
          unitDir,
          entry.name,
          parsedUnit,
          parseDiags,
        );
        if (isMatchedByFilter) {
          checkedUnits.push(effectiveId);
          diagnostics.push(...validated.diagnostics);
        }

        const hasDirError = validated.diagnostics.some(
          (d) => d.severity === 'error',
        );
        if (!hasDirError && parsedUnit) {
          const resolvedFiles =
            parsedUnit.files && parsedUnit.files.length > 0
              ? parsedUnit.files
              : validated.files;
          const resolvedEntry: ResolvedUnitEntry = {
            sourceDir: unitDir,
            sourceLabel: `unit "${parsedUnit.id}"`,
            unit: {
              ...parsedUnit,
              files: resolvedFiles,
            },
          };

          if (isMatchedByFilter) {
            // Verify individual archive composition and Lua syntax in memory
            try {
              const entriesMap = new Map<string, Buffer>();
              this.appendResolvedUnitEntries(
                entriesMap,
                [resolvedEntry],
                `unit "${parsedUnit.id}"`,
              );
              for (const [relPath, buf] of entriesMap.entries()) {
                if (relPath.endsWith('.lua')) {
                  const luaErr = checkLuaSyntaxWithLuac(buf.toString('utf8'));
                  if (luaErr) {
                    diagnostics.push({
                      sourcePath: path.join(unitDir, relPath),
                      unitId: parsedUnit.id,
                      severity: 'error',
                      code: 'LUA_SYNTAX_ERROR',
                      message: `Lua syntax check failed for "${relPath}": ${luaErr}`,
                    });
                  }
                }
              }
              const zipInputs: ZipEntryInput[] = [];
              for (const [relPath, data] of entriesMap.entries()) {
                zipInputs.push({ path: relPath, data });
              }
              zipInputs.push({
                path: 'modinfo.lua',
                data: Buffer.from(
                  renderModInfoLua(
                    {
                      name: `Validate ${parsedUnit.id}`,
                      description: parsedUnit.description,
                      shortName: 'VAL',
                      version: 'validate-v1',
                      mutator: 'Validate',
                    },
                    'Beyond All Reason test-validation',
                  ),
                  'utf8',
                ),
              });
              buildDeterministicZip(zipInputs);
              allValidEntries.push(resolvedEntry);
              checkedValidIds.add(parsedUnit.id);
            } catch (err) {
              diagnostics.push({
                sourcePath: unitDir,
                unitId: parsedUnit.id,
                severity: 'error',
                code: 'ARCHIVE_COMPOSITION_ERROR',
                message: `Failed to compose .sdz for "${parsedUnit.id}": ${err instanceof Error ? err.message : String(err)}`,
              });
            }
          } else {
            allValidEntries.push(resolvedEntry);
          }
        }
      }
    }

    if (filterSet) {
      for (const requestedId of filterSet) {
        if (!foundFilterIds.has(requestedId)) {
          diagnostics.push({
            sourcePath: this.mutatorsDirs[0] ?? 'mutators',
            unitId: requestedId,
            severity: 'error',
            code: 'UNIT_NOT_FOUND',
            message: `Requested custom unit "${requestedId}" was not found under mutators/units/`,
          });
        }
      }
    }

    // Cross-unit case-insensitive VFS collision check using actual composed unit outputs
    if (allValidEntries.length > 1 && checkedValidIds.size > 0) {
      const pathOwners = new Map<
        string,
        { unitId: string; origPath: string; data: Buffer }
      >();
      for (const entry of allValidEntries) {
        const unitEntriesMap = new Map<string, Buffer>();
        try {
          this.appendResolvedUnitEntries(
            unitEntriesMap,
            [entry],
            `unit "${entry.unit.id}"`,
          );
        } catch {
          continue;
        }
        for (const [relPath, data] of unitEntriesMap.entries()) {
          if (
            // The composer generates side lists and picker labels from the enabled commanders.
            (['gamedata/sidedata.lua', 'language/en/zzz_faction_picker.json'].includes(relPath) &&
              CUSTOM_FACTIONS.some(f => f.commander === entry.unit.id)) ||
            relPath === 'language/en/zzz_within_reason_custom_units.json' ||
            relPath === 'luarules/gadgets/zzz_mutator_buildoptions.lua'
          ) {
            continue;
          }
          const lowerKey = relPath.toLowerCase();
          const existing = pathOwners.get(lowerKey);
          if (existing) {
            if (!existing.data.equals(data) || existing.origPath !== relPath) {
              if (
                checkedValidIds.has(entry.unit.id) ||
                checkedValidIds.has(existing.unitId)
              ) {
                const ownerId = checkedValidIds.has(entry.unit.id)
                  ? entry.unit.id
                  : existing.unitId;
                const otherId =
                  ownerId === entry.unit.id ? existing.unitId : entry.unit.id;
                diagnostics.push({
                  sourcePath: path.resolve(entry.sourceDir, relPath),
                  unitId: ownerId,
                  severity: 'error',
                  code: 'VFS_ASSET_COLLISION',
                  message: `Asset path "${relPath}" in "${ownerId}" conflicts with "${existing.origPath}" in "${otherId}"`,
                });
              }
            }
          } else {
            pathOwners.set(lowerKey, {
              unitId: entry.unit.id,
              origPath: relPath,
              data,
            });
          }
        }
      }

      // Also verify full multi-unit composition succeeds when validating all units
      if (!filterSet && !diagnostics.some((d) => d.severity === 'error')) {
        try {
          const combinedMap = new Map<string, Buffer>();
          this.appendResolvedUnitEntries(
            combinedMap,
            allValidEntries,
            'all standalone custom units',
          );
        } catch (err) {
          diagnostics.push({
            sourcePath: this.mutatorsDirs[0] ?? 'mutators',
            severity: 'error',
            code: 'VFS_ASSET_COLLISION',
            message: err instanceof Error ? err.message : String(err),
          });
        }
      }
    }

    // Validate TD splitInto dependency graph (missing targets, non-creep targets, and cycles)
    if (checkedValidIds.size > 0) {
      const discoveredById = new Map<string, DiscoveredUnit>();
      for (const entry of allValidEntries) {
        discoveredById.set(entry.unit.id, entry.unit);
      }
      for (const entry of allValidEntries) {
        if (!checkedValidIds.has(entry.unit.id)) {
          continue;
        }
        if (entry.unit.td?.role !== 'creep' || !entry.unit.td.splitInto) {
          continue;
        }
        const { issue } = inspectTdSplitChain(entry.unit.id, discoveredById);
        if (issue) {
          diagnostics.push({
            sourcePath: path.join(entry.sourceDir, 'unit.json'),
            unitId: entry.unit.id,
            severity: 'error',
            code: issue.code,
            message: issue.message,
          });
        }
      }
    }

    const ok = !diagnostics.some((d) => d.severity === 'error');
    return { ok, checkedUnits, diagnostics };
  }

  listUnitCatalog(): BarMutatorCatalogEntry[] {
    return this.listCatalog().filter((entry) => entry.kind !== 'mode');
  }

  hasPack(packId: string): boolean {
    if (!PACK_ID_RE.test(packId)) {
      return false;
    }
    return this.discoverPacks().has(packId);
  }

  hasModePack(packId: string): boolean {
    if (!PACK_ID_RE.test(packId)) {
      return false;
    }
    const pack = this.discoverPacks().get(packId);
    return Boolean(pack && pack.kind === 'mode');
  }

  hasUnit(unitId: string): boolean {
    if (!UNIT_ID_RE.test(unitId)) {
      return false;
    }
    return this.buildUnitIndex(this.discoverPacks()).has(unitId);
  }

  private resolveFeaturesDir(rootDir: string): string {
    return path.join(rootDir, 'features');
  }

  private resolveFeatureDir(featureId: string): string | null {
    if (typeof featureId !== 'string' || !PACK_ID_RE.test(featureId)) {
      return null;
    }
    for (const rootDir of this.mutatorsDirs) {
      const featuresRoot = this.resolveFeaturesDir(rootDir);
      if (!fs.existsSync(featuresRoot)) {
        continue;
      }
      let realFeaturesRoot: string;
      try {
        realFeaturesRoot = fs.realpathSync(featuresRoot);
      } catch {
        continue;
      }
      const realRootPrefix = realFeaturesRoot.endsWith(path.sep)
        ? realFeaturesRoot
        : `${realFeaturesRoot}${path.sep}`;
      const candidateDir = path.join(featuresRoot, featureId);
      if (!fs.existsSync(candidateDir)) {
        continue;
      }
      try {
        const realCandidate = fs.realpathSync(candidateDir);
        if (
          realCandidate !== realFeaturesRoot &&
          !realCandidate.startsWith(realRootPrefix)
        ) {
          continue;
        }
        if (fs.statSync(realCandidate).isDirectory()) {
          return candidateDir;
        }
      } catch {
        continue;
      }
    }
    return null;
  }

  hasFeaturePack(featureId: string): boolean {
    return this.resolveFeatureDir(featureId) !== null;
  }

  resolveUnitIdsForPacks(packIds: string[]): string[] {
    if (!Array.isArray(packIds)) {
      throw new Error('packIds must be an array');
    }
    const packs = this.discoverPacks();
    const seen = new Set<string>();
    const unitIds: string[] = [];
    for (const packId of packIds) {
      if (typeof packId !== 'string' || !PACK_ID_RE.test(packId)) {
        throw new Error(`Invalid mutator pack id: ${JSON.stringify(packId)}`);
      }
      const pack = packs.get(packId);
      if (!pack) {
        throw new Error(`Mutator pack not found: ${packId}`);
      }
      if (pack.kind === 'mode') {
        throw new Error(`Mode pack "${packId}" cannot be added as a unit pack`);
      }
      for (const unit of pack.units) {
        if (!seen.has(unit.id)) {
          seen.add(unit.id);
          unitIds.push(unit.id);
        }
      }
    }
    return unitIds;
  }

  validateUnitIds(unitIds: string[], gameMode?: CustomGameMode): string[] {
    return this.validateIndexedUnits(unitIds, gameMode, this.buildUnitIndex(this.discoverPacks()));
  }

  private validateIndexedUnits(
    unitIds: string[],
    gameMode: CustomGameMode | undefined,
    unitIndex: ReadonlyMap<string, ResolvedUnitEntry>,
  ): string[] {
    if (!Array.isArray(unitIds)) {
      throw new Error('unitIds must be an array');
    }
    const seen = new Set<string>();
    for (const rawId of unitIds) {
      if (typeof rawId !== 'string' || !UNIT_ID_RE.test(rawId)) {
        throw new Error(`Invalid custom unit id: ${JSON.stringify(rawId)}`);
      }
      const entry = unitIndex.get(rawId);
      if (!entry) {
        throw new Error(`Unknown custom unit id: ${rawId}`);
      }
      if (gameMode !== undefined && !isUnitEnabledForMode(entry.unit, gameMode)) {
        throw new Error(
          `Custom unit "${rawId}" is not enabled for game mode "${gameMode}"`,
        );
      }
      seen.add(rawId);
    }

    if (gameMode === 'td' && seen.size > 0) {
      const unitById = new Map<string, DiscoveredUnit>();
      for (const [id, entry] of unitIndex.entries()) {
        unitById.set(id, entry.unit);
      }
      for (const id of [...seen]) {
        const { descendants, issue } = inspectTdSplitChain(id, unitById);
        if (issue) {
          throw new Error(issue.message);
        }
        for (const descId of descendants) {
          seen.add(descId);
        }
      }
    }

    return [...seen].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  }

  private appendResolvedUnitEntries(
    entriesMap: Map<string, Buffer>,
    resolvedUnits: ResolvedUnitEntry[],
    contextLabel: string,
    unitIndex?: ReadonlyMap<string, ResolvedUnitEntry>,
  ): void {
    const packTranslationCache = new Map<
      string,
      { names: Record<string, string>; descriptions: Record<string, string> }
    >();
    const langNames: Record<string, string> = {};
    const langDescriptions: Record<string, string> = {};

    const selected = new Set(resolvedUnits.map(({ unit }) => unit.id));
    const factions = CUSTOM_FACTIONS.filter(f => selected.has(f.commander));
    const roster = [...resolvedUnits];
    if (factions.length) {
      const index = unitIndex ?? this.buildUnitIndex(this.discoverPacks());
      for (const faction of factions) {
        // A self-contained commander pack has no standalone units to import.
        if (faction.group === null) continue;
        const units = [...index.values()].filter(({ unit }) =>
          unit.group === faction.group && (unit.modes ?? ['standard']).includes('standard'));
        if (!units.length) throw new Error(`Missing roster for ${faction.name}`);
        for (const entry of units) {
          if (selected.has(entry.unit.id)) continue;
          selected.add(entry.unit.id);
          // An implicit dependency must not add build commands to stock units.
          roster.push({ ...entry, unit: { ...entry.unit, builders: undefined } });
        }
      }
    }
    const sortedResolved = roster.sort((a, b) =>
      a.unit.id < b.unit.id ? -1 : a.unit.id > b.unit.id ? 1 : 0,
    );

    const setEntryChecked = (relPath: string, fileData: Buffer): void => {
      const prev = entriesMap.get(relPath);
      if (prev) {
        if (!prev.equals(fileData)) {
          throw new Error(
            `Conflicting asset path "${relPath}" while composing ${contextLabel}`,
          );
        }
      } else {
        entriesMap.set(relPath, fileData);
      }
    };

    if (factions.length) {
      const dir = this.resolveFeatureDir('factions');
      if (!dir) throw new Error('Missing factions feature pack');
      for (const file of collectSafeFeatureFiles(dir, 'factions')) {
        // BAR keys labels on the first three letters of a commander ID.
        // Keep its native picker unless several sides would share a label.
        if (factions.length === 1 && file.path === 'luaui/widgets/gui_factionpicker.lua') continue;
        setEntryChecked(file.path, file.data);
      }
      if (factions.length === 1) {
        const faction = factions[0];
        const commander = resolvedUnits.find(({ unit }) => unit.id === faction.commander)!;
        setEntryChecked('language/en/zzz_faction_picker.json', Buffer.from(JSON.stringify({
          units: { factions: { zzz: faction.name.replace(/^The +/i, '').split(' ')[0] } },
          ui: { factionPicker: { factions: { zzz: commander.unit.description } } },
        })));
      }
      // BARb and the engine rely on the original four side indices.
      const sides = [
        { name: 'Armada', startunit: 'armcom' },
        { name: 'Cortex', startunit: 'corcom' },
        { name: 'Random', startunit: 'dummycom' },
        { name: 'Legion', startunit: 'legcom' },
        ...factions.map(f => ({ name: f.name, startunit: f.commander })),
      ];
      const rows = sides.map(s =>
        `  { name = "${escapeLuaString(s.name)}", startunit = "${escapeLuaString(s.startunit)}" },`);
      setEntryChecked('gamedata/sidedata.lua', Buffer.from(['return {', ...rows, '}', ''].join('\n')));
    }

    for (const { sourceDir, sourceLabel, unit } of sortedResolved) {
      const unitFiles = unit.files ?? [];
      const unitDefPath = `units/${unit.id}.lua`;
      let realSourceDir: string;
      try {
        realSourceDir = fs.realpathSync(sourceDir);
      } catch {
        throw new Error(`Missing mutator source directory for unit "${unit.id}" in ${sourceLabel}`);
      }
      const sourceRootPrefix = realSourceDir.endsWith(path.sep)
        ? realSourceDir
        : `${realSourceDir}${path.sep}`;

      for (const relPath of unitFiles) {
        const fullPath = path.resolve(sourceDir, relPath);
        let realFilePath: string;
        try {
          realFilePath = fs.realpathSync(fullPath);
        } catch {
          throw new Error(
            `Missing mutator asset "${relPath}" for unit "${unit.id}" in ${sourceLabel}`,
          );
        }
        if (!realFilePath.startsWith(sourceRootPrefix)) {
          throw new Error(
            `Unsafe mutator asset path "${relPath}" for unit "${unit.id}" in ${sourceLabel}`,
          );
        }

        let fileData = fs.readFileSync(realFilePath);
        if (relPath === unitDefPath && unit.options && unit.options.length > 0) {
          const wrapped = renderUnitDefWithModOptions(
            unit,
            fileData.toString('utf8'),
          );
          fileData = Buffer.from(wrapped, 'utf8');
        }

        setEntryChecked(relPath, fileData);
      }

      let translations = packTranslationCache.get(sourceDir);
      if (!translations) {
        translations = readPackEnglishTranslations(sourceDir);
        packTranslationCache.set(sourceDir, translations);
      }
      langNames[unit.id] = translations.names[unit.id] ?? unit.name;
      langDescriptions[unit.id] =
        translations.descriptions[unit.id] ?? unit.description;
    }

    const sortedLangNames: Record<string, string> = {};
    const sortedLangDescriptions: Record<string, string> = {};
    for (const { unit } of sortedResolved) {
      sortedLangNames[unit.id] = langNames[unit.id];
      sortedLangDescriptions[unit.id] = langDescriptions[unit.id];
    }
    setEntryChecked(
      'language/en/zzz_within_reason_custom_units.json',
      Buffer.from(
        JSON.stringify(
          {
            units: {
              names: sortedLangNames,
              descriptions: sortedLangDescriptions,
            },
          },
          null,
          2,
        ) + '\n',
        'utf8',
      ),
    );

    const unitsWithBuilders = sortedResolved
      .map((r) => r.unit)
      .filter((u) => u.builders && Object.keys(u.builders).length > 0);
    if (unitsWithBuilders.length > 0) {
      const gadgetLua = renderBuildOptionsGadgetLua(unitsWithBuilders);
      setEntryChecked(
        'luarules/gadgets/zzz_mutator_buildoptions.lua',
        Buffer.from(gadgetLua, 'utf8'),
      );
    }
  }

  private finalizeAndCacheArchive(
    entries: ZipEntryInput[],
    meta: ComposedMetadata,
    baseGameType: string,
    roomId: string,
    cacheKey: string,
    registerComposedById: boolean,
  ): BuiltMutatorArchive {
    const modinfoLua = renderModInfoLua(meta, baseGameType);
    const allEntries: ZipEntryInput[] = [
      ...entries,
      {
        path: 'modinfo.lua',
        data: Buffer.from(modinfoLua, 'utf8'),
      },
    ];

    // Both the RmlUI preview and synced game require this module in their
    // own Lua contexts. Extend the exact dependency once for both consumers.
    let missingQuickStartConfig = false;
    if (entries.some(entry => entry.path === 'luarules/gadgets/zzz_wr_factions.lua')) {
      const source = this.catalog.readQuickStartConfig(baseGameType);
      if (source?.includes('commanderNonLabOptions')) {
        allEntries.push({
          path: 'luarules/configs/quick_start_build_defs.lua',
          data: Buffer.from(`local config = (function()
${source}
end)()
for _, file in ipairs(VFS.DirList("gamedata/", "zzz_*_quick_start.lua", VFS.ZIP)) do
    for name, options in pairs(VFS.Include(file, nil, VFS.ZIP)) do
        if name:sub(1, 4) == "zzz_" then config.commanderNonLabOptions[name] = options end
    end
end
return config
`),
        });
      } else {
        missingQuickStartConfig = true;
      }
    }
    const buffer = buildDeterministicZip(allEntries);
    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
    const shortHash = sha256.slice(0, 12);

    const archivePath = path.join(
      this.cacheDir,
      'mutators-built',
      `${meta.filePrefix}-${shortHash}.sdz`,
    );
    writeFileAtomic(archivePath, buffer);

    const cached: CachedBuildEntry = {
      missingQuickStartConfig,
      id: meta.id,
      name: meta.name,
      fileName: `${meta.filePrefix}_${shortHash}.sdz`,
      sha256,
      version: meta.version,
      gameType: `${meta.name} ${meta.version}`,
      archivePath,
      buffer,
    };
    // The game package may finish downloading while the room is open.
    if (!missingQuickStartConfig) this.builtCache.set(cacheKey, cached);
    if (registerComposedById) {
      this.composedByIdAndGame.set(`${meta.id}::${baseGameType}`, cached);
    }
    this.cachedByArchiveId.set(meta.id, cached);

    return buildArchiveResult(cached, roomId);
  }

  private appendFeatureIfAvailable(
    entriesMap: Map<string, Buffer>,
    featureId: string,
    contextLabel: string,
  ): void {
    const featureDir = this.resolveFeatureDir(featureId);
    if (!featureDir) {
      return;
    }
    const files = collectSafeFeatureFiles(featureDir, featureId);
    const lowerPathOwner = new Map<string, string>();
    for (const existingPath of entriesMap.keys()) {
      lowerPathOwner.set(existingPath.toLowerCase(), existingPath);
    }
    for (const entry of files) {
      const lower = entry.path.toLowerCase();
      const prevPath = lowerPathOwner.get(lower);
      if (prevPath !== undefined) {
        throw new Error(
          `Conflicting asset path "${entry.path}" (collides with "${prevPath}") while adding feature pack "${featureId}" to ${contextLabel}`,
        );
      }
      lowerPathOwner.set(lower, entry.path);
      entriesMap.set(entry.path, entry.data);
    }
  }

  private buildComposedFromResolved(
    resolvedUnits: ResolvedUnitEntry[],
    meta: ComposedMetadata,
    baseGameType: string,
    roomId: string,
    cacheKey: string,
    unitIndex?: ReadonlyMap<string, ResolvedUnitEntry>,
  ): BuiltMutatorArchive {
    const existing = this.builtCache.get(cacheKey);
    if (existing && fs.existsSync(existing.archivePath)) {
      return buildArchiveResult(existing, roomId);
    }

    const entriesMap = new Map<string, Buffer>();
    this.appendResolvedUnitEntries(entriesMap, resolvedUnits, 'custom units', unitIndex);
    this.appendFeatureIfAvailable(entriesMap, TELEMETRY_FEATURE_ID, 'custom units');

    const entries: ZipEntryInput[] = [];
    for (const [relPath, data] of entriesMap.entries()) {
      entries.push({ path: relPath, data });
    }

    return this.finalizeAndCacheArchive(
      entries,
      meta,
      baseGameType,
      roomId,
      cacheKey,
      true,
    );
  }

  buildModeArchiveForGameType(
    modePackId: string,
    baseGameType: string,
    roomId: string,
    extraCustomUnitIds?: string[],
    gameMode?: CustomGameMode,
  ): BuiltMutatorArchive {
    if (!PACK_ID_RE.test(modePackId)) {
      throw new Error(`Invalid mode pack id: ${JSON.stringify(modePackId)}`);
    }
    if (!baseGameType.trim() || CONTROL_CHAR_RE.test(baseGameType)) {
      throw new Error(
        `Invalid baseGameType for mode pack: ${JSON.stringify(baseGameType)}`,
      );
    }
    if (!roomId.trim()) {
      throw new Error('roomId is required to build mode archive spec');
    }

    const packs = this.discoverPacks();
    const modePack = packs.get(modePackId);
    if (!modePack) {
      throw new Error(`Mode pack not found: ${modePackId}`);
    }
    if (modePack.kind !== 'mode') {
      throw new Error(
        `Mutator pack "${modePackId}" is not a mode pack (kind="${modePack.kind}")`,
      );
    }
    const isScav = modePackId === SCAV_MODE_PACK_ID;
    if (gameMode !== undefined && isScav !== (gameMode === 'scav')) {
      throw new Error(`Mode pack "${modePackId}" is not enabled for game mode "${gameMode}"`);
    }
    if (isScav) gameMode = 'scav';

    gameMode = resolvePackMode(gameMode, modePackId);

    // A campaign archive always includes the Order, including when rebuilt
    // by pack ID alone for a download. All missions use the same archive.
    if (extraCustomUnitIds !== undefined && !Array.isArray(extraCustomUnitIds)) {
      throw new Error('unitIds must be an array');
    }
    const requested = extraCustomUnitIds ?? [];
    const units = gameMode === 'lasttoll' ? [LAST_TOLL_COMMANDER_ID, ...requested] : requested;
    const sortedExtraUnitIds = units.length ? this.validateUnitIds(units, gameMode) : [];

    let archiveId: string;
    let archiveName: string;
    let cacheKey: string;
    const customized = sortedExtraUnitIds.length > 0 && gameMode !== 'lasttoll';
    if (customized) {
      const unitSetHash = crypto
        .createHash('sha256')
        .update(sortedExtraUnitIds.join('\n'), 'utf8')
        .digest('hex')
        .slice(0, 12);
      archiveId = `${modePack.id}-plus-${unitSetHash}`;
      archiveName = `${modePack.name} + Custom (${unitSetHash})`;
      cacheKey = `mode::${archiveId}::${gameMode ?? 'default'}::${baseGameType}`;
    } else {
      archiveId = modePack.id;
      archiveName = modePack.name;
      cacheKey = `mode::${modePack.id}::${baseGameType}`;
    }

    const existing = this.builtCache.get(cacheKey);
    if (existing && fs.existsSync(existing.archivePath)) {
      return buildArchiveResult(existing, roomId);
    }

    const entriesMap = new Map<string, Buffer>();
    for (const entry of collectPackFiles(modePack.dir)) {
      entriesMap.set(entry.path, entry.data);
    }

    if (sortedExtraUnitIds.length > 0) {
      const unitIndex = this.buildUnitIndex(packs);
      const resolvedExtraUnits = sortedExtraUnitIds.map(
        (id) => unitIndex.get(id)!,
      );
      this.appendResolvedUnitEntries(
        entriesMap,
        resolvedExtraUnits,
        `mode pack "${modePack.id}" with custom units`,
      );
      if (gameMode === 'td') {
        const tdPacksPath = 'luarules/configs/zzz_td_custom_packs.lua';
        if (entriesMap.has(tdPacksPath)) {
          throw new Error(
            `Conflicting asset path "${tdPacksPath}" while composing mode pack "${modePack.id}" with custom units`,
          );
        }
        const tdPacksLua = renderTdCustomPacksLua(
          resolvedExtraUnits.map((r) => r.unit),
        );
        entriesMap.set(tdPacksPath, Buffer.from(tdPacksLua, 'utf8'));
      }
    }

    const context = `mode pack "${modePack.id}"`;
    if (isScav) {
      // The gadget only activates when the launch plan sets zzz_tier_start_tier.
      this.appendFeatureIfAvailable(entriesMap, TIER_START_FEATURE_ID, context);
    }
    this.appendFeatureIfAvailable(entriesMap, TELEMETRY_FEATURE_ID, context);

    const entries: ZipEntryInput[] = [];
    for (const [relPath, data] of entriesMap.entries()) {
      entries.push({ path: relPath, data });
    }

    return this.finalizeAndCacheArchive(
      entries,
      {
        id: archiveId,
        name: archiveName,
        shortName: modePack.shortName,
        version: modePack.version,
        mutator: modePack.mutator,
        description: customized
          ? `${modePack.description} + custom units (${sortedExtraUnitIds.length})`
          : modePack.description,
        filePrefix: archiveId,
      },
      baseGameType,
      roomId,
      cacheKey,
      true,
    );
  }

  buildComposedUnitsForGameType(
    unitIds: string[],
    baseGameType: string,
    roomId: string,
    gameMode?: CustomGameMode,
  ): BuiltMutatorArchive {
    resolvePackMode(gameMode);
    if (!baseGameType.trim() || CONTROL_CHAR_RE.test(baseGameType)) {
      throw new Error(
        `Invalid baseGameType for mutator pack: ${JSON.stringify(baseGameType)}`,
      );
    }
    if (!roomId.trim()) {
      throw new Error('roomId is required to build mutator archive spec');
    }

    // Validate, resolve and expand private rosters against the same snapshot.
    const unitIndex = this.buildUnitIndex(this.discoverPacks());
    const sortedUnitIds = this.validateIndexedUnits(unitIds, gameMode, unitIndex);
    if (sortedUnitIds.length === 0) {
      throw new Error('At least one custom unit id is required');
    }

    const resolvedUnits = sortedUnitIds.map((id) => unitIndex.get(id)!);

    const unitSetHash = crypto
      .createHash('sha256')
      .update(sortedUnitIds.join('\n'), 'utf8')
      .digest('hex')
      .slice(0, 12);
    const archiveId = `custom-units-${unitSetHash}`;
    const cacheKey = `composed::${archiveId}::${baseGameType}`;

    return this.buildComposedFromResolved(
      resolvedUnits,
      {
        id: archiveId,
        name: `Within Reason Custom Units (${unitSetHash})`,
        // Keep shortName = 'BYAR' so BAR's luaui/barwidgets.lua loads LuaUI/Config/BYAR.lua
        // instead of falling back to factory defaults (Grid menu), and stock gadgets checking
        // Game.gameShortName == "BYAR" keep working.
        shortName: 'BYAR',
        version: 'custom-v1',
        mutator: 'CustomUnits',
        description: `Composed custom units (${sortedUnitIds.length})`,
        filePrefix: archiveId,
      },
      baseGameType,
      roomId,
      cacheKey,
      unitIndex,
    );
  }

  buildStandardMutatorForGameType(options: {
    unitIds?: string[];
    featureIds?: string[];
    baseGameType: string;
    roomId: string;
    gameMode?: CustomGameMode;
  }): BuiltMutatorArchive {
    const { baseGameType, roomId, gameMode } = options;
    resolvePackMode(gameMode);
    if (!baseGameType.trim() || CONTROL_CHAR_RE.test(baseGameType)) {
      throw new Error(
        `Invalid baseGameType for mutator pack: ${JSON.stringify(baseGameType)}`,
      );
    }
    if (!roomId.trim()) {
      throw new Error('roomId is required to build mutator archive spec');
    }
    if (options.unitIds !== undefined && !Array.isArray(options.unitIds)) {
      throw new Error('unitIds must be an array');
    }
    if (options.featureIds !== undefined && !Array.isArray(options.featureIds)) {
      throw new Error('featureIds must be an array');
    }

    if (!options.featureIds?.length && options.unitIds?.length) {
      return this.buildComposedUnitsForGameType(options.unitIds, baseGameType, roomId, gameMode);
    }
    const sortedUnitIds =
      options.unitIds && options.unitIds.length > 0
        ? this.validateUnitIds(options.unitIds, gameMode)
        : [];

    const seenFeatures = new Set<string>();
    for (const rawId of options.featureIds ?? []) {
      if (typeof rawId !== 'string' || !PACK_ID_RE.test(rawId)) {
        throw new Error(`Invalid feature pack id: ${JSON.stringify(rawId)}`);
      }
      if (!this.resolveFeatureDir(rawId)) {
        throw new Error(`Unknown feature pack id: ${rawId}`);
      }
      seenFeatures.add(rawId);
    }
    const sortedFeatureIds = [...seenFeatures].sort((a, b) =>
      a < b ? -1 : a > b ? 1 : 0,
    );

    if (sortedUnitIds.length === 0 && sortedFeatureIds.length === 0) {
      throw new Error(
        'At least one custom unit id or feature pack id is required',
      );
    }

    if (
      !seenFeatures.has(TELEMETRY_FEATURE_ID) &&
      this.resolveFeatureDir(TELEMETRY_FEATURE_ID)
    ) {
      seenFeatures.add(TELEMETRY_FEATURE_ID);
      sortedFeatureIds.push(TELEMETRY_FEATURE_ID);
      sortedFeatureIds.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    }

    const collectedFeatures = sortedFeatureIds.map((featureId) => {
      const featureDir = this.resolveFeatureDir(featureId);
      if (!featureDir) {
        throw new Error(`Unknown feature pack id: ${featureId}`);
      }
      return {
        id: featureId,
        files: collectSafeFeatureFiles(featureDir, featureId),
      };
    });

    const hasher = crypto.createHash('sha256');
    hasher.update(`units:${sortedUnitIds.join(',')}\n`, 'utf8');
    hasher.update(`features:${sortedFeatureIds.join(',')}\n`, 'utf8');
    for (const feat of collectedFeatures) {
      hasher.update(`feature:${feat.id}\n`, 'utf8');
      for (const file of feat.files) {
        const fileSha = crypto
          .createHash('sha256')
          .update(file.data)
          .digest('hex');
        hasher.update(`file:${file.path}:${fileSha}\n`, 'utf8');
      }
    }
    const stdHash = hasher.digest('hex').slice(0, 12);
    const archiveId = `custom-std-${stdHash}`;
    const cacheKey = `std::${archiveId}::${baseGameType}`;

    const existing = this.builtCache.get(cacheKey);
    if (existing && fs.existsSync(existing.archivePath)) {
      return buildArchiveResult(existing, roomId);
    }

    const entriesMap = new Map<string, Buffer>();
    if (sortedUnitIds.length > 0) {
      const packs = this.discoverPacks();
      const unitIndex = this.buildUnitIndex(packs);
      const resolvedUnits = sortedUnitIds.map((id) => unitIndex.get(id)!);
      this.appendResolvedUnitEntries(
        entriesMap,
        resolvedUnits,
        'standard mutator units',
      );
    }

    const lowerPathOwner = new Map<string, string>();
    for (const existingPath of entriesMap.keys()) {
      lowerPathOwner.set(existingPath.toLowerCase(), existingPath);
    }

    for (const feat of collectedFeatures) {
      for (const entry of feat.files) {
        const lower = entry.path.toLowerCase();
        const prevPath = lowerPathOwner.get(lower);
        if (prevPath !== undefined) {
          throw new Error(
            `Conflicting asset path "${entry.path}" (collides with "${prevPath}") while adding feature pack "${feat.id}"`,
          );
        }
        lowerPathOwner.set(lower, entry.path);
        entriesMap.set(entry.path, entry.data);
      }
    }

    const entries: ZipEntryInput[] = [];
    for (const [relPath, data] of entriesMap.entries()) {
      entries.push({ path: relPath, data });
    }

    return this.finalizeAndCacheArchive(
      entries,
      {
        id: archiveId,
        name: `Within Reason Standard (${stdHash})`,
        // Keep shortName = 'BYAR' so BAR's luaui/barwidgets.lua loads LuaUI/Config/BYAR.lua
        // instead of falling back to factory defaults (Grid menu), and stock gadgets checking
        // Game.gameShortName == "BYAR" keep working.
        shortName: 'BYAR',
        version: 'custom-v1',
        mutator: 'WithinReasonStandard',
        description: `Composed standard mutator (${sortedUnitIds.length} units, ${sortedFeatureIds.length} features)`,
        filePrefix: archiveId,
      },
      baseGameType,
      roomId,
      cacheKey,
      true,
    );
  }

  buildPackForGameType(
    packId: string,
    baseGameType: string,
    roomId: string,
    gameMode?: CustomGameMode,
  ): BuiltMutatorArchive {
    if (!PACK_ID_RE.test(packId)) {
      throw new Error(`Invalid mutator pack id: ${JSON.stringify(packId)}`);
    }
    if (!baseGameType.trim() || CONTROL_CHAR_RE.test(baseGameType)) {
      throw new Error(
        `Invalid baseGameType for mutator pack: ${JSON.stringify(baseGameType)}`,
      );
    }
    if (!roomId.trim()) {
      throw new Error('roomId is required to build mutator archive spec');
    }

    const packs = this.discoverPacks();
    const pack = packs.get(packId);
    if (!pack) {
      throw new Error(`Mutator pack not found: ${packId}`);
    }

    if (pack.kind === 'mode') {
      return this.buildModeArchiveForGameType(
        packId,
        baseGameType,
        roomId,
        undefined,
        gameMode,
      );
    }

    resolvePackMode(gameMode);

    if (gameMode !== undefined) {
      for (const unit of pack.units) {
        if (!isUnitEnabledForMode(unit, gameMode)) {
          throw new Error(
            `Custom unit "${unit.id}" in pack "${pack.id}" is not enabled for game mode "${gameMode}"`,
          );
        }
      }
    }

    const composedCached = this.composedByIdAndGame.get(
      `${packId}::${baseGameType}`,
    );
    if (composedCached && fs.existsSync(composedCached.archivePath)) {
      return buildArchiveResult(composedCached, roomId);
    }

    const cacheKey = `${packId}::${baseGameType}`;
    const existing = this.builtCache.get(cacheKey);
    if (existing && fs.existsSync(existing.archivePath)) {
      return buildArchiveResult(existing, roomId);
    }

    const usesGranularAssets =
      pack.units.length > 0 &&
      pack.units.every((u) => Array.isArray(u.files) && u.files.length > 0);
    if (usesGranularAssets) {
      return this.buildComposedFromResolved(
        pack.units.map((unit) => ({
          sourceDir: pack.dir,
          sourceLabel: `pack "${pack.id}"`,
          unit,
        })),
        {
          id: pack.id,
          name: pack.name,
          shortName: pack.shortName,
          version: pack.version,
          mutator: pack.mutator,
          description: pack.description,
          filePrefix: pack.id,
        },
        baseGameType,
        roomId,
        cacheKey,
      );
    }

    const packFiles = collectPackFiles(pack.dir);
    const entriesMap = new Map<string, Buffer>();
    for (const entry of packFiles) {
      entriesMap.set(entry.path, entry.data);
    }
    this.appendFeatureIfAvailable(entriesMap, TELEMETRY_FEATURE_ID, `pack "${pack.id}"`);
    const entries: ZipEntryInput[] = [];
    for (const [relPath, data] of entriesMap.entries()) {
      entries.push({ path: relPath, data });
    }
    return this.finalizeAndCacheArchive(
      entries,
      {
        id: pack.id,
        name: pack.name,
        shortName: pack.shortName,
        version: pack.version,
        mutator: pack.mutator,
        description: pack.description,
        filePrefix: pack.id,
      },
      baseGameType,
      roomId,
      cacheKey,
      false,
    );
  }

  getCachedArchiveById(
    archiveId: string,
    roomId: string,
  ): BuiltMutatorArchive | null {
    if (!PACK_ID_RE.test(archiveId) || !roomId.trim()) {
      return null;
    }
    const cached = this.cachedByArchiveId.get(archiveId);
    if (cached && fs.existsSync(cached.archivePath)) {
      return buildArchiveResult(cached, roomId);
    }
    return null;
  }

  getBuiltArchive(
    packId: string,
    baseGameType: string,
    roomId: string,
  ): BuiltMutatorArchive | null {
    if (
      !PACK_ID_RE.test(packId) ||
      !baseGameType.trim() ||
      CONTROL_CHAR_RE.test(baseGameType) ||
      !roomId.trim()
    ) {
      return null;
    }

    const composedCached = this.composedByIdAndGame.get(
      `${packId}::${baseGameType}`,
    );
    if (composedCached && fs.existsSync(composedCached.archivePath)) {
      return buildArchiveResult(composedCached, roomId);
    }

    const cacheKey = `${packId}::${baseGameType}`;
    const existing = this.builtCache.get(cacheKey);
    if (existing && fs.existsSync(existing.archivePath)) {
      return buildArchiveResult(existing, roomId);
    }

    if (!this.hasPack(packId)) {
      return null;
    }

    return this.buildPackForGameType(packId, baseGameType, roomId);
  }
}
