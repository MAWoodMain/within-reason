import fs from 'node:fs';
import path from 'node:path';
import {
  type BarMutatorUnitOption,
  type BarMutatorUnitOptionEffect,
  type BarMutatorUnitOptionListItem,
  type BarMutatorUnitSummary,
  type CustomUnitCategory,
  type CustomUnitMode,
  type MutatorDiagnostic,
  type MutatorPackKind,
  type TdUnitManifestConfig,
} from '@within-reason/shared';

import {
  parseTdManifestConfig,
  UNIT_MODE_CHOICES,
  VALID_UNIT_MODES,
} from './unitValidator.js';

export interface DiscoveredUnit extends BarMutatorUnitSummary {
  files?: string[];
}

export interface DiscoveredPack {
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

export interface ResolvedUnitEntry {
  sourceDir: string;
  sourceLabel: string;
  unit: DiscoveredUnit;
}

export const PACK_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
export const UNIT_ID_RE = /^[a-zA-Z0-9_]{1,64}$/;
const SAFE_KEY_RE = /^[a-zA-Z0-9_]{1,64}$/;
// Reject ASCII control characters, TDF delimiters, and Lua string quotes/escapes.
const UNSAFE_PACK_FIELD_RE = /[\x00-\x1f\x7f{};"'\\]/;
export const CONTROL_CHAR_RE = /[\x00-\x1f\x7f]/;

const VALID_UNIT_CATEGORIES = new Set<CustomUnitCategory>([
  'economy',
  'defense',
  'ground',
  'air',
  'naval',
  'experimental',
  'utility',
]);

function isValidSafeTextField(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.trim().length > 0 &&
    !UNSAFE_PACK_FIELD_RE.test(value)
  );
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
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

export function parseUnitManifestFile(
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

export function cloneUnitSummary(unit: DiscoveredUnit): BarMutatorUnitSummary {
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

export function parsePackManifest(packDir: string): DiscoveredPack | null {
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
