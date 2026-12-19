import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type {
  BarMutatorCatalogEntry,
  BarMutatorUnitOption,
  BarMutatorUnitOptionEffect,
  BarMutatorUnitOptionListItem,
  BarMutatorUnitSummary,
  CustomUnitCategory,
  MutatorArchiveSpec,
  MutatorPackKind,
} from '@within-reason/shared';

import { findRepoRoot } from '../orchestrator/matchRunner.js';
import { buildDeterministicZip, type ZipEntryInput } from './zipBuilder.js';

export interface BuiltMutatorArchive {
  spec: MutatorArchiveSpec;
  archivePath: string;
  buffer: Buffer;
}

export interface MutatorServiceOptions {
  mutatorsDirs?: string[];
  cacheDir?: string;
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
  pack: DiscoveredPack;
  unit: DiscoveredUnit;
}

interface CachedBuildEntry {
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

function parseUnitSummary(raw: unknown): DiscoveredUnit | null {
  if (!isPlainObject(raw)) {
    return null;
  }
  if (
    typeof raw.id !== 'string' ||
    !UNIT_ID_RE.test(raw.id) ||
    typeof raw.name !== 'string' ||
    !raw.name.trim() ||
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

  return {
    id: raw.id,
    name: raw.name,
    kind: raw.kind,
    ...(category !== undefined ? { category } : {}),
    description: raw.description,
    ...(files !== undefined ? { files } : {}),
    ...(builders !== undefined ? { builders } : {}),
    ...(options !== undefined ? { options } : {}),
  };
}

function cloneUnitSummary(unit: DiscoveredUnit): BarMutatorUnitSummary {
  const out: BarMutatorUnitSummary = {
    id: unit.id,
    name: unit.name,
    kind: unit.kind,
    ...(unit.category !== undefined ? { category: unit.category } : {}),
    description: unit.description,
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

  const units: DiscoveredUnit[] = [];
  const seenUnitIds = new Set<string>();
  for (const rawUnit of parsed.units) {
    const unit = parseUnitSummary(rawUnit);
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
    archivePath: cached.archivePath,
    buffer: cached.buffer,
  };
}

export class MutatorService {
  private readonly mutatorsDirs: string[];
  private readonly cacheDir: string;
  private readonly builtCache = new Map<string, CachedBuildEntry>();
  private readonly composedByIdAndGame = new Map<string, CachedBuildEntry>();
  private readonly cachedByArchiveId = new Map<string, CachedBuildEntry>();

  constructor(options?: MutatorServiceOptions) {
    this.cacheDir = path.resolve(
      options?.cacheDir?.trim()
        ? options.cacheDir.trim()
        : resolveDefaultAssetCacheDir(),
    );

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
        if (entry.name.startsWith('.')) {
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
    const index = new Map<string, ResolvedUnitEntry>();
    for (const pack of packs.values()) {
      if (pack.kind === 'mode') {
        continue;
      }
      for (const unit of pack.units) {
        if (!index.has(unit.id)) {
          index.set(unit.id, { pack, unit });
        }
      }
    }
    return index;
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
      for (const unit of pack.units) {
        if (!seen.has(unit.id)) {
          seen.add(unit.id);
          unitIds.push(unit.id);
        }
      }
    }
    return unitIds;
  }

  validateUnitIds(unitIds: string[]): string[] {
    if (!Array.isArray(unitIds)) {
      throw new Error('unitIds must be an array');
    }
    const unitIndex = this.buildUnitIndex(this.discoverPacks());
    const seen = new Set<string>();
    for (const rawId of unitIds) {
      if (typeof rawId !== 'string' || !UNIT_ID_RE.test(rawId)) {
        throw new Error(`Invalid custom unit id: ${JSON.stringify(rawId)}`);
      }
      if (!unitIndex.has(rawId)) {
        throw new Error(`Unknown custom unit id: ${rawId}`);
      }
      seen.add(rawId);
    }
    return [...seen].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  }

  private appendResolvedUnitEntries(
    entriesMap: Map<string, Buffer>,
    resolvedUnits: ResolvedUnitEntry[],
    contextLabel: string,
  ): void {
    const packTranslationCache = new Map<
      string,
      { names: Record<string, string>; descriptions: Record<string, string> }
    >();
    const langNames: Record<string, string> = {};
    const langDescriptions: Record<string, string> = {};

    const sortedResolved = [...resolvedUnits].sort((a, b) =>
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

    for (const { pack, unit } of sortedResolved) {
      const unitFiles = unit.files ?? [];
      const unitDefPath = `units/${unit.id}.lua`;
      for (const relPath of unitFiles) {
        const fullPath = path.resolve(pack.dir, relPath);
        const packRootPrefix = pack.dir.endsWith(path.sep)
          ? pack.dir
          : `${pack.dir}${path.sep}`;
        if (!fullPath.startsWith(packRootPrefix) || !fs.existsSync(fullPath)) {
          throw new Error(
            `Missing mutator asset "${relPath}" for unit "${unit.id}" in pack "${pack.id}"`,
          );
        }

        let fileData = fs.readFileSync(fullPath);
        if (relPath === unitDefPath && unit.options && unit.options.length > 0) {
          const wrapped = renderUnitDefWithModOptions(
            unit,
            fileData.toString('utf8'),
          );
          fileData = Buffer.from(wrapped, 'utf8');
        }

        setEntryChecked(relPath, fileData);
      }

      let translations = packTranslationCache.get(pack.dir);
      if (!translations) {
        translations = readPackEnglishTranslations(pack.dir);
        packTranslationCache.set(pack.dir, translations);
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
      id: meta.id,
      name: meta.name,
      fileName: `${meta.filePrefix}_${shortHash}.sdz`,
      sha256,
      gameType: `${meta.name} ${meta.version}`,
      archivePath,
      buffer,
    };
    this.builtCache.set(cacheKey, cached);
    if (registerComposedById) {
      this.composedByIdAndGame.set(`${meta.id}::${baseGameType}`, cached);
    }
    this.cachedByArchiveId.set(meta.id, cached);

    return buildArchiveResult(cached, roomId);
  }

  private buildComposedFromResolved(
    resolvedUnits: ResolvedUnitEntry[],
    meta: ComposedMetadata,
    baseGameType: string,
    roomId: string,
    cacheKey: string,
  ): BuiltMutatorArchive {
    const existing = this.builtCache.get(cacheKey);
    if (existing && fs.existsSync(existing.archivePath)) {
      return buildArchiveResult(existing, roomId);
    }

    const entriesMap = new Map<string, Buffer>();
    this.appendResolvedUnitEntries(entriesMap, resolvedUnits, 'custom units');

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

    const sortedExtraUnitIds =
      extraCustomUnitIds !== undefined &&
      (!Array.isArray(extraCustomUnitIds) || extraCustomUnitIds.length > 0)
        ? this.validateUnitIds(extraCustomUnitIds)
        : [];

    let archiveId: string;
    let archiveName: string;
    let cacheKey: string;
    if (sortedExtraUnitIds.length > 0) {
      const unitSetHash = crypto
        .createHash('sha256')
        .update(sortedExtraUnitIds.join('\n'), 'utf8')
        .digest('hex')
        .slice(0, 12);
      archiveId = `${modePack.id}-plus-${unitSetHash}`;
      archiveName = `${modePack.name} + Custom (${unitSetHash})`;
      cacheKey = `mode::${archiveId}::${baseGameType}`;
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
    }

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
        description:
          sortedExtraUnitIds.length > 0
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
  ): BuiltMutatorArchive {
    if (!baseGameType.trim() || CONTROL_CHAR_RE.test(baseGameType)) {
      throw new Error(
        `Invalid baseGameType for mutator pack: ${JSON.stringify(baseGameType)}`,
      );
    }
    if (!roomId.trim()) {
      throw new Error('roomId is required to build mutator archive spec');
    }

    const sortedUnitIds = this.validateUnitIds(unitIds);
    if (sortedUnitIds.length === 0) {
      throw new Error('At least one custom unit id is required');
    }

    const packs = this.discoverPacks();
    const unitIndex = this.buildUnitIndex(packs);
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
        shortName: 'BRCU',
        version: 'custom-v1',
        mutator: 'CustomUnits',
        description: `Composed custom units (${sortedUnitIds.length})`,
        filePrefix: archiveId,
      },
      baseGameType,
      roomId,
      cacheKey,
    );
  }

  buildPackForGameType(
    packId: string,
    baseGameType: string,
    roomId: string,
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

    const composedCached = this.composedByIdAndGame.get(
      `${packId}::${baseGameType}`,
    );
    if (composedCached && fs.existsSync(composedCached.archivePath)) {
      return buildArchiveResult(composedCached, roomId);
    }

    const packs = this.discoverPacks();
    const pack = packs.get(packId);
    if (!pack) {
      throw new Error(`Mutator pack not found: ${packId}`);
    }

    if (pack.kind === 'mode') {
      return this.buildModeArchiveForGameType(packId, baseGameType, roomId);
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
        pack.units.map((unit) => ({ pack, unit })),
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

    const entries = collectPackFiles(pack.dir);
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
