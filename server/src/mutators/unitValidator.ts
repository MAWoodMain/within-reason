import fs from 'node:fs';
import path from 'node:path';

import { CUSTOM_GAME_MODES } from '@within-reason/shared';
import type {
  BarMutatorUnitSummary,
  CustomUnitMode,
  MutatorDiagnostic,
  TdCreepManifestConfig,
  TdDomainId,
  TdTowerCategory,
  TdTowerManifestConfig,
  TdUnitManifestConfig,
  TdUnitSplitConfig,
} from '@within-reason/shared';

export const STANDALONE_UNIT_ID_RE = /^zzz_[a-z0-9_]{1,60}$/;
export const VALID_UNIT_MODES = new Set<CustomUnitMode>([...CUSTOM_GAME_MODES, 'internal']);
export const UNIT_MODE_CHOICES = [...VALID_UNIT_MODES].map(mode => `"${mode}"`).join(', ');
const VALID_TD_TOWER_CATEGORIES = new Set<TdTowerCategory>([
  'basic',
  'splash',
  'heavy',
  'anti_air',
  'support',
]);
const VALID_TD_DOMAINS = new Set<TdDomainId>([
  'standard',
  'swarm',
  'fast',
  'armored',
  'stealth',
  'air',
  'boss',
]);
const TD_UNIT_ID_RE = /^[a-zA-Z0-9_]{1,64}$/;
const TD_CONTROL_CHAR_RE = /[\x00-\x1f\x7f]/;

export type S3oHeaderParseResult =
  | { ok: true; tex1: string; tex2: string; rootOffset: number }
  | { ok: false; error: string };

export interface InspectedUnitDefLua {
  hasMatchingKey: boolean;
  health?: number;
  isBuilder: boolean;
  isNanoTurret: boolean;
  hasEnergyConvCapacity: boolean;
  objectname?: string;
  script?: string;
  buildpic?: string;
  footprintx?: number;
  footprintz?: number;
  yardmap?: string;
  hasCanMoveTrue: boolean;
  hasMovementClass: boolean;
  movementClass?: string;
  topLevelNumericFields: Set<string>;
}

export interface CollectedUnitFilesResult {
  files: string[];
  diagnostics: MutatorDiagnostic[];
}

function readNullTerminatedAscii(buf: Buffer, offset: number): string | null {
  if (offset === 0) {
    return '';
  }
  if (offset < 52 || offset >= buf.length) {
    return null;
  }
  const end = buf.indexOf(0, offset);
  if (end === -1) {
    return null;
  }
  return buf.subarray(offset, end).toString('ascii');
}

export function parseS3oHeader(buf: Buffer): S3oHeaderParseResult {
  if (buf.length < 52) {
    return { ok: false, error: `S3O file too small (${buf.length} bytes < 52)` };
  }
  const magic = buf.subarray(0, 12).toString('ascii');
  if (magic !== 'Spring unit\0') {
    return {
      ok: false,
      error: `Invalid S3O magic header (expected "Spring unit\\0", got ${JSON.stringify(magic)})`,
    };
  }
  const version = buf.readInt32LE(12);
  if (version !== 0) {
    return { ok: false, error: `Unsupported S3O version ${version} (expected 0)` };
  }
  const rootOffset = buf.readInt32LE(36);
  if (rootOffset < 52 || rootOffset >= buf.length) {
    return {
      ok: false,
      error: `Invalid S3O rootPieceOffset ${rootOffset} (file size ${buf.length})`,
    };
  }
  const tex1Offset = buf.readInt32LE(44);
  const tex2Offset = buf.readInt32LE(48);
  const tex1 = readNullTerminatedAscii(buf, tex1Offset);
  if (tex1 === null) {
    return { ok: false, error: `Invalid S3O texture1 offset ${tex1Offset}` };
  }
  const tex2 = readNullTerminatedAscii(buf, tex2Offset);
  if (tex2 === null) {
    return { ok: false, error: `Invalid S3O texture2 offset ${tex2Offset}` };
  }
  return { ok: true, tex1, tex2, rootOffset };
}

export function hasValidImageMagic(filePath: string, buf: Buffer): boolean {
  const ext = path.extname(filePath).toLowerCase();
  if (buf.length === 0) {
    return false;
  }
  if (ext === '.png') {
    return (
      buf.length >= 8 &&
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a
    );
  }
  if (ext === '.dds') {
    return buf.length >= 4 && buf.subarray(0, 4).toString('ascii') === 'DDS ';
  }
  if (ext === '.jpg' || ext === '.jpeg') {
    return buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (ext === '.tga') {
    return buf.length >= 18;
  }
  return true;
}

function stripLuaComments(luaText: string): string {
  let out = '';
  let i = 0;
  const n = luaText.length;

  while (i < n) {
    const ch = luaText[i];
    // Quoted string literal
    if (ch === '"' || ch === "'") {
      const quote = ch;
      out += ch;
      i += 1;
      while (i < n) {
        const c = luaText[i];
        out += c;
        i += 1;
        if (c === '\\' && i < n) {
          out += luaText[i];
          i += 1;
        } else if (c === quote) {
          break;
        }
      }
      continue;
    }

    // Long string literal [=[ ... ]=]
    if (ch === '[') {
      let eqCount = 0;
      let j = i + 1;
      while (j < n && luaText[j] === '=') {
        eqCount += 1;
        j += 1;
      }
      if (j < n && luaText[j] === '[') {
        const closeMarker = `]${'='.repeat(eqCount)}]`;
        const closeIdx = luaText.indexOf(closeMarker, j + 1);
        if (closeIdx !== -1) {
          out += luaText.slice(i, closeIdx + closeMarker.length);
          i = closeIdx + closeMarker.length;
          continue;
        }
      }
    }

    // Comment (-- or --[=[ ... ]=])
    if (ch === '-' && luaText[i + 1] === '-') {
      i += 2;
      if (i < n && luaText[i] === '[') {
        let eqCount = 0;
        let j = i + 1;
        while (j < n && luaText[j] === '=') {
          eqCount += 1;
          j += 1;
        }
        if (j < n && luaText[j] === '[') {
          const closeMarker = `]${'='.repeat(eqCount)}]`;
          const closeIdx = luaText.indexOf(closeMarker, j + 1);
          if (closeIdx !== -1) {
            i = closeIdx + closeMarker.length;
            out += ' ';
            continue;
          }
          break;
        }
      }
      while (i < n && luaText[i] !== '\n') {
        i += 1;
      }
      continue;
    }

    out += ch;
    i += 1;
  }

  return out;
}

/**
 * Extracts only the top-level fields of the unit's table body (stripping nested
 * sub-tables such as featuredefs, weapondefs, sounds, customparams) so nested
 * fields like featuredefs.dead.footprintx never shadow unit-level properties.
 */
function extractTopLevelUnitBody(cleanLua: string, unitId: string): string {
  const escapedId = unitId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const startRe = new RegExp(
    `(?:\\b${escapedId}\\s*=\\s*\\{|\\[\\s*["']${escapedId}["']\\s*\\]\\s*=\\s*\\{)`,
  );
  const match = startRe.exec(cleanLua);
  if (!match) {
    return cleanLua;
  }

  const openBraceIdx = match.index + match[0].length - 1;
  let depth = 0;
  let i = openBraceIdx;
  const n = cleanLua.length;
  let topLevelOut = '';

  while (i < n) {
    const ch = cleanLua[i];
    if (ch === '"' || ch === "'") {
      const quote = ch;
      const start = i;
      i += 1;
      while (i < n) {
        if (cleanLua[i] === '\\') {
          i += 2;
          continue;
        }
        if (cleanLua[i] === quote) {
          i += 1;
          break;
        }
        i += 1;
      }
      if (depth === 1) {
        topLevelOut += cleanLua.slice(start, i);
      }
      continue;
    }
    if (ch === '[') {
      let eqCount = 0;
      let j = i + 1;
      while (j < n && cleanLua[j] === '=') {
        eqCount += 1;
        j += 1;
      }
      if (j < n && cleanLua[j] === '[') {
        const closeMarker = `]${'='.repeat(eqCount)}]`;
        const closeIdx = cleanLua.indexOf(closeMarker, j + 1);
        const end = closeIdx !== -1 ? closeIdx + closeMarker.length : n;
        if (depth === 1) {
          topLevelOut += cleanLua.slice(i, end);
        }
        i = end;
        continue;
      }
    }

    if (ch === '{') {
      depth += 1;
      if (depth === 2) {
        topLevelOut += '{}';
      }
    } else if (ch === '}') {
      depth -= 1;
      if (depth <= 0) {
        break;
      }
    } else if (depth === 1) {
      topLevelOut += ch;
    }
    i += 1;
  }

  return topLevelOut;
}

function parseLuaStringExpr(text: string, startIdx: number): string | undefined {
  let i = startIdx;
  const n = text.length;
  let result = '';
  let sawPart = false;

  while (i < n) {
    while (i < n && /\s/.test(text[i])) i += 1;
    if (i >= n) break;

    if (text[i] === '"' || text[i] === "'") {
      const quote = text[i];
      i += 1;
      let part = '';
      while (i < n) {
        const c = text[i];
        i += 1;
        if (c === '\\' && i < n) {
          const esc = text[i];
          i += 1;
          if (esc === 'n') part += '\n';
          else if (esc === 't') part += '\t';
          else if (esc === 'r') part += '\r';
          else part += esc;
        } else if (c === quote) {
          break;
        } else {
          part += c;
        }
      }
      result += part;
      sawPart = true;
    } else if (text[i] === '[') {
      let eqCount = 0;
      let j = i + 1;
      while (j < n && text[j] === '=') {
        eqCount += 1;
        j += 1;
      }
      if (j < n && text[j] === '[') {
        const closeMarker = `]${'='.repeat(eqCount)}]`;
        const closeIdx = text.indexOf(closeMarker, j + 1);
        if (closeIdx === -1) break;
        let part = text.slice(j + 1, closeIdx);
        if (part.startsWith('\n')) part = part.slice(1);
        else if (part.startsWith('\r\n')) part = part.slice(2);
        result += part;
        sawPart = true;
        i = closeIdx + closeMarker.length;
      } else {
        break;
      }
    } else {
      break;
    }

    while (i < n && /\s/.test(text[i])) i += 1;
    if (text[i] === '.' && text[i + 1] === '.') {
      i += 2;
      continue;
    }
    break;
  }

  return sawPart ? result : undefined;
}

function matchLuaStringField(topLua: string, fieldName: string): string | undefined {
  const re = new RegExp(`\\b${fieldName}\\s*=\\s*`, 'i');
  const match = re.exec(topLua);
  if (!match) {
    return undefined;
  }
  return parseLuaStringExpr(topLua, match.index + match[0].length);
}

function matchLuaNumberField(topLua: string, fieldName: string): number | undefined {
  const re = new RegExp(`\\b${fieldName}\\s*=\\s*(-?\\d+(?:\\.\\d+)?)\\b`, 'i');
  const match = topLua.match(re);
  if (!match) {
    return undefined;
  }
  const parsed = Number(match[1]);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function collectTopLevelNumericFields(topLua: string): Set<string> {
  const fields = new Set<string>();
  const assignRe =
    /(?:\b([A-Za-z_][A-Za-z0-9_]*)|\[\s*["']([A-Za-z_][A-Za-z0-9_]*)["']\s*\])\s*=\s*(?:-?\d+(?:\.\d+)?(?:\s*[+\-*/]\s*-?\d+(?:\.\d+)?)*)/g;
  let match: RegExpExecArray | null;
  while ((match = assignRe.exec(topLua)) !== null) {
    const name = match[1] ?? match[2];
    if (name) {
      fields.add(name);
    }
  }
  return fields;
}

export function inspectUnitDefLua(
  unitId: string,
  _kind: 'unit' | 'building',
  luaText: string,
): InspectedUnitDefLua {
  const clean = stripLuaComments(luaText);
  const escapedId = unitId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const keyRe = new RegExp(
    `(?:\\b${escapedId}\\s*=\\s*\\{|\\[\\s*["']${escapedId}["']\\s*\\]\\s*=\\s*\\{)`,
  );
  const hasMatchingKey = keyRe.test(clean);
  const topLua = hasMatchingKey ? extractTopLevelUnitBody(clean, unitId) : clean;

  const health = matchLuaNumberField(topLua, 'health') ?? matchLuaNumberField(topLua, 'maxdamage');
  const isBuilder = /\bbuilder\s*=\s*true\b/i.test(topLua);
  const isNanoTurret = /\bisnanoturret\s*=\s*(?:true|1)\b/i.test(clean);
  const hasEnergyConvCapacity = /\benergyconv_capacity\s*=\s*-?\d/i.test(clean);
  const objectname = matchLuaStringField(topLua, 'objectname');
  const script = matchLuaStringField(topLua, 'script');
  const buildpic = matchLuaStringField(topLua, 'buildpic');
  const footprintx = matchLuaNumberField(topLua, 'footprintx');
  const footprintz = matchLuaNumberField(topLua, 'footprintz');
  const yardmap = matchLuaStringField(topLua, 'yardmap');
  const hasCanMoveTrue = /\bcanmove\s*=\s*true\b/i.test(topLua);
  const movementClass = matchLuaStringField(topLua, 'movementclass');
  const hasMovementClass = Boolean(movementClass && movementClass.trim().length > 0);
  const topLevelNumericFields = collectTopLevelNumericFields(topLua);

  return {
    hasMatchingKey,
    ...(health !== undefined ? { health } : {}),
    isBuilder,
    isNanoTurret,
    hasEnergyConvCapacity,
    ...(objectname !== undefined ? { objectname } : {}),
    ...(script !== undefined ? { script } : {}),
    ...(buildpic !== undefined ? { buildpic } : {}),
    ...(footprintx !== undefined ? { footprintx } : {}),
    ...(footprintz !== undefined ? { footprintz } : {}),
    ...(yardmap !== undefined ? { yardmap } : {}),
    hasCanMoveTrue,
    hasMovementClass,
    ...(movementClass !== undefined ? { movementClass } : {}),
    topLevelNumericFields,
  };
}

export function isIgnoredStandaloneUnitPath(relPath: string): boolean {
  if (
    relPath === 'unit.json' ||
    relPath === 'pack.json' ||
    relPath === 'modinfo.lua'
  ) {
    return true;
  }
  if (!relPath.includes('/') && relPath.toLowerCase().endsWith('.md')) {
    return true;
  }
  if (relPath === 'source' || relPath.startsWith('source/')) {
    return true;
  }
  if (relPath.startsWith('language/en/') && relPath.toLowerCase().endsWith('.json')) {
    return true;
  }
  return false;
}

export function collectSafeUnitFiles(
  unitDir: string,
  unitIdForDiag?: string,
): CollectedUnitFilesResult {
  const files: string[] = [];
  const diagnostics: MutatorDiagnostic[] = [];

  let realUnitDir: string;
  try {
    realUnitDir = fs.realpathSync(unitDir);
  } catch (err) {
    diagnostics.push({
      sourcePath: unitDir,
      ...(unitIdForDiag ? { unitId: unitIdForDiag } : {}),
      severity: 'error',
      code: 'UNIT_DIR_UNREADABLE',
      message: `Cannot resolve unit directory: ${err instanceof Error ? err.message : String(err)}`,
    });
    return { files, diagnostics };
  }
  const realRootPrefix = realUnitDir.endsWith(path.sep)
    ? realUnitDir
    : `${realUnitDir}${path.sep}`;

  const walk = (currentDir: string, relPrefix: string): void => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(currentDir, { withFileTypes: true });
    } catch (err) {
      diagnostics.push({
        sourcePath: currentDir,
        ...(unitIdForDiag ? { unitId: unitIdForDiag } : {}),
        severity: 'error',
        code: 'UNIT_DIR_UNREADABLE',
        message: `Cannot read directory: ${err instanceof Error ? err.message : String(err)}`,
      });
      return;
    }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

    for (const entry of entries) {
      if (entry.name.startsWith('.')) {
        continue;
      }
      const relPath = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
      if (relPath === 'source' && entry.isDirectory()) {
        continue;
      }
      const fullPath = path.join(currentDir, entry.name);

      let resolvedReal: string;
      let stat: fs.Stats;
      try {
        resolvedReal = fs.realpathSync(fullPath);
        stat = fs.statSync(resolvedReal);
      } catch (err) {
        diagnostics.push({
          sourcePath: fullPath,
          ...(unitIdForDiag ? { unitId: unitIdForDiag } : {}),
          severity: 'error',
          code: 'BROKEN_SYMLINK',
          message: `Broken or unreadable file "${relPath}": ${err instanceof Error ? err.message : String(err)}`,
        });
        continue;
      }

      if (
        resolvedReal !== realUnitDir &&
        !resolvedReal.startsWith(realRootPrefix)
      ) {
        diagnostics.push({
          sourcePath: fullPath,
          ...(unitIdForDiag ? { unitId: unitIdForDiag } : {}),
          severity: 'error',
          code: 'SYMLINK_ESCAPE',
          message: `Symlink "${relPath}" resolves outside unit directory ("${resolvedReal}")`,
        });
        continue;
      }

      if (stat.isDirectory()) {
        walk(fullPath, relPath);
      } else if (stat.isFile()) {
        if (!isIgnoredStandaloneUnitPath(relPath)) {
          files.push(relPath);
        }
      }
    }
  };

  walk(unitDir, '');
  return { files, diagnostics };
}

export function validateBuilderGroupReferences(
  unit: BarMutatorUnitSummary,
  sourcePath: string,
): MutatorDiagnostic[] {
  const diagnostics: MutatorDiagnostic[] = [];
  const definedGroups = new Set(Object.keys(unit.builders ?? {}));

  for (const opt of unit.options ?? []) {
    if (opt.effect?.kind === 'builder_group') {
      if (!definedGroups.has(opt.effect.group)) {
        diagnostics.push({
          sourcePath,
          unitId: unit.id,
          severity: 'error',
          code: 'UNKNOWN_BUILDER_GROUP',
          message: `Option "${opt.key}" references builder group "${opt.effect.group}" which is not defined in "builders"`,
        });
      }
    }
    if (opt.type === 'list') {
      for (const item of opt.items) {
        for (const group of item.builderGroups ?? []) {
          if (!definedGroups.has(group)) {
            diagnostics.push({
              sourcePath,
              unitId: unit.id,
              severity: 'error',
              code: 'UNKNOWN_BUILDER_GROUP',
              message: `List option "${opt.key}" item "${item.key}" references builder group "${group}" which is not defined in "builders"`,
            });
          }
        }
      }
    }
  }
  return diagnostics;
}

export function parseTdManifestConfig(
  rawTd: unknown,
  sourcePath: string,
  unitId?: string,
): { td?: TdUnitManifestConfig; diagnostics: MutatorDiagnostic[] } {
  const diagnostics: MutatorDiagnostic[] = [];
  if (rawTd === undefined) {
    return { diagnostics };
  }
  const pushErr = (message: string) => {
    diagnostics.push({
      sourcePath,
      ...(unitId ? { unitId } : {}),
      severity: 'error',
      code: 'INVALID_TD_MANIFEST',
      message,
    });
  };

  if (!rawTd || typeof rawTd !== 'object' || Array.isArray(rawTd)) {
    pushErr('"td" must be a JSON object');
    return { diagnostics };
  }
  const obj = rawTd as Record<string, unknown>;

  let packTag: string | undefined;
  if (obj.packTag !== undefined) {
    if (
      typeof obj.packTag !== 'string' ||
      !obj.packTag.trim() ||
      obj.packTag.trim().length > 64 ||
      TD_CONTROL_CHAR_RE.test(obj.packTag)
    ) {
      pushErr('"td.packTag" must be a non-empty string up to 64 characters');
    } else {
      packTag = obj.packTag.trim();
    }
  }

  const parseDomainsList = (
    rawList: unknown,
    fieldPath: string,
    requireNonEmpty: boolean,
  ): TdDomainId[] | undefined => {
    if (rawList === undefined) {
      if (requireNonEmpty) {
        pushErr(`"${fieldPath}" must be a non-empty array of valid TD domains`);
      }
      return undefined;
    }
    if (!Array.isArray(rawList)) {
      pushErr(`"${fieldPath}" must be an array of valid TD domains`);
      return undefined;
    }
    const seen = new Set<TdDomainId>();
    const out: TdDomainId[] = [];
    for (const item of rawList) {
      if (typeof item !== 'string' || !VALID_TD_DOMAINS.has(item as TdDomainId)) {
        pushErr(
          `"${fieldPath}" contains unknown TD domain ${JSON.stringify(item)}`,
        );
        continue;
      }
      const dom = item as TdDomainId;
      if (!seen.has(dom)) {
        seen.add(dom);
        out.push(dom);
      }
    }
    if (requireNonEmpty && out.length === 0) {
      pushErr(`"${fieldPath}" must contain at least one valid TD domain`);
    }
    return out;
  };

  if (obj.role === 'tower') {
    if (
      typeof obj.category !== 'string' ||
      !VALID_TD_TOWER_CATEGORIES.has(obj.category as TdTowerCategory)
    ) {
      pushErr(
        `"td.category" must be one of basic, splash, heavy, anti_air, support (got ${JSON.stringify(obj.category)})`,
      );
    }
    if (typeof obj.cost !== 'number' || !Number.isFinite(obj.cost) || obj.cost <= 0) {
      pushErr('"td.cost" must be a positive finite number');
    }

    let footprint: [number, number] | undefined;
    if (obj.footprint !== undefined) {
      if (
        !Array.isArray(obj.footprint) ||
        obj.footprint.length !== 2 ||
        !Number.isInteger(obj.footprint[0]) ||
        !Number.isInteger(obj.footprint[1]) ||
        obj.footprint[0] < 1 ||
        obj.footprint[0] > 16 ||
        obj.footprint[1] < 1 ||
        obj.footprint[1] > 16
      ) {
        pushErr('"td.footprint" must be a [width, height] tuple of integers between 1 and 16');
      } else {
        footprint = [obj.footprint[0], obj.footprint[1]];
      }
    }

    const counters = parseDomainsList(obj.counters, 'td.counters', false);

    if (
      obj.levelCostMult !== undefined &&
      (typeof obj.levelCostMult !== 'number' ||
        !Number.isFinite(obj.levelCostMult) ||
        obj.levelCostMult <= 0)
    ) {
      pushErr('"td.levelCostMult" must be a positive finite number');
    }

    if (
      obj.sellRefundRatio !== undefined &&
      (typeof obj.sellRefundRatio !== 'number' ||
        !Number.isFinite(obj.sellRefundRatio) ||
        obj.sellRefundRatio < 0 ||
        obj.sellRefundRatio > 1)
    ) {
      pushErr('"td.sellRefundRatio" must be a finite number between 0 and 1');
    }

    if (diagnostics.length > 0) {
      return { diagnostics };
    }

    const tower: TdTowerManifestConfig = {
      role: 'tower',
      category: obj.category as TdTowerCategory,
      cost: obj.cost as number,
      ...(footprint !== undefined ? { footprint } : {}),
      ...(counters !== undefined ? { counters } : {}),
      ...(obj.levelCostMult !== undefined
        ? { levelCostMult: obj.levelCostMult as number }
        : {}),
      ...(obj.sellRefundRatio !== undefined
        ? { sellRefundRatio: obj.sellRefundRatio as number }
        : {}),
      ...(packTag !== undefined ? { packTag } : {}),
    };
    return { td: tower, diagnostics };
  }

  if (obj.role === 'creep') {
    const domains = parseDomainsList(obj.domains, 'td.domains', true);
    if (typeof obj.tier !== 'number' || !Number.isFinite(obj.tier) || obj.tier < 1) {
      pushErr('"td.tier" must be a finite number >= 1');
    }
    if (typeof obj.hp !== 'number' || !Number.isFinite(obj.hp) || obj.hp <= 0) {
      pushErr('"td.hp" must be a positive finite number');
    }
    if (typeof obj.speed !== 'number' || !Number.isFinite(obj.speed) || obj.speed <= 0) {
      pushErr('"td.speed" must be a positive finite number');
    }
    if (typeof obj.bounty !== 'number' || !Number.isFinite(obj.bounty) || obj.bounty < 0) {
      pushErr('"td.bounty" must be a non-negative finite number');
    }
    if (
      obj.livesCost !== undefined &&
      (typeof obj.livesCost !== 'number' ||
        !Number.isInteger(obj.livesCost) ||
        obj.livesCost < 0)
    ) {
      pushErr('"td.livesCost" must be a non-negative integer');
    }

    let splitInto: TdUnitSplitConfig | undefined;
    if (obj.splitInto !== undefined) {
      if (
        !obj.splitInto ||
        typeof obj.splitInto !== 'object' ||
        Array.isArray(obj.splitInto)
      ) {
        pushErr('"td.splitInto" must be an object with unitId and count');
      } else {
        const splitObj = obj.splitInto as Record<string, unknown>;
        if (
          typeof splitObj.unitId !== 'string' ||
          !TD_UNIT_ID_RE.test(splitObj.unitId)
        ) {
          pushErr('"td.splitInto.unitId" must be a valid unit id');
        }
        if (
          typeof splitObj.count !== 'number' ||
          !Number.isInteger(splitObj.count) ||
          splitObj.count <= 0
        ) {
          pushErr('"td.splitInto.count" must be an integer >= 1');
        }
        if (diagnostics.length === 0) {
          splitInto = {
            unitId: splitObj.unitId as string,
            count: splitObj.count as number,
          };
        }
      }
    }

    if (diagnostics.length > 0 || !domains) {
      return { diagnostics };
    }

    const creep: TdCreepManifestConfig = {
      role: 'creep',
      domains,
      tier: obj.tier as number,
      hp: obj.hp as number,
      speed: obj.speed as number,
      bounty: obj.bounty as number,
      ...(obj.livesCost !== undefined ? { livesCost: obj.livesCost as number } : {}),
      ...(splitInto !== undefined ? { splitInto } : {}),
      ...(packTag !== undefined ? { packTag } : {}),
    };
    return { td: creep, diagnostics };
  }

  pushErr(`"td.role" must be "tower" or "creep" (got ${JSON.stringify(obj.role)})`);
  return { diagnostics };
}

function normalizeVfsLookup(subDir: string, assetRef: string): string {
  const cleaned = assetRef.replace(/\\/g, '/').replace(/^\/+/, '');
  if (cleaned.toLowerCase().startsWith(`${subDir.toLowerCase()}/`)) {
    return cleaned;
  }
  return `${subDir}/${cleaned}`;
}

export function validateStandaloneUnitDir(
  unitDir: string,
  dirName: string,
  parsedUnit: BarMutatorUnitSummary | null,
  parseErrors: MutatorDiagnostic[],
): { files: string[]; diagnostics: MutatorDiagnostic[] } {
  const manifestPath = path.join(unitDir, 'unit.json');
  const diagnostics: MutatorDiagnostic[] = [...parseErrors];
  const unitId = parsedUnit?.id ?? dirName;

  if (!STANDALONE_UNIT_ID_RE.test(dirName)) {
    diagnostics.push({
      sourcePath: unitDir,
      unitId,
      severity: 'error',
      code: 'INVALID_UNIT_ID',
      message: `Standalone unit folder "${dirName}" must match /^zzz_[a-z0-9_]{1,60}$/ (required for 0..T replay UnitDefID stability)`,
    });
  }

  if (parsedUnit) {
    if (!STANDALONE_UNIT_ID_RE.test(parsedUnit.id)) {
      diagnostics.push({
        sourcePath: manifestPath,
        unitId: parsedUnit.id,
        severity: 'error',
        code: 'INVALID_UNIT_ID',
        message: `unit.json id "${parsedUnit.id}" must match /^zzz_[a-z0-9_]{1,60}$/`,
      });
    }
    if (parsedUnit.id !== dirName) {
      diagnostics.push({
        sourcePath: manifestPath,
        unitId: parsedUnit.id,
        severity: 'error',
        code: 'FOLDER_ID_MISMATCH',
        message: `Folder name "${dirName}" does not match unit.json id "${parsedUnit.id}"`,
      });
    }
    diagnostics.push(...validateBuilderGroupReferences(parsedUnit, manifestPath));
    if (parsedUnit.modes !== undefined) {
      if (!Array.isArray(parsedUnit.modes)) {
        diagnostics.push({
          sourcePath: manifestPath,
          unitId: parsedUnit.id,
          severity: 'error',
          code: 'INVALID_UNIT_MODE',
          message: `"modes" must be an array of values from ${UNIT_MODE_CHOICES}`,
        });
      } else {
        for (const m of parsedUnit.modes) {
          if (typeof m !== 'string' || !VALID_UNIT_MODES.has(m as CustomUnitMode)) {
            diagnostics.push({
              sourcePath: manifestPath,
              unitId: parsedUnit.id,
              severity: 'error',
              code: 'INVALID_UNIT_MODE',
              message: `Unknown mode ${JSON.stringify(m)} in "modes" (expected one of ${UNIT_MODE_CHOICES})`,
            });
          }
        }
      }
    }
    if (parsedUnit.td !== undefined) {
      diagnostics.push(
        ...parseTdManifestConfig(parsedUnit.td, manifestPath, parsedUnit.id)
          .diagnostics,
      );
    }
  }

  const collected = collectSafeUnitFiles(unitDir, unitId);
  diagnostics.push(...collected.diagnostics);

  const fileSet = new Set(collected.files);
  const fileSetLower = new Map<string, string>();
  for (const rel of collected.files) {
    fileSetLower.set(rel.toLowerCase(), rel);
  }

  if (!parsedUnit) {
    return { files: collected.files, diagnostics };
  }

  // Required units/<id>.lua
  const unitDefRel = `units/${parsedUnit.id}.lua`;
  if (!fileSet.has(unitDefRel)) {
    diagnostics.push({
      sourcePath: path.join(unitDir, unitDefRel),
      unitId: parsedUnit.id,
      severity: 'error',
      code: 'MISSING_UNITDEF_LUA',
      message: `Required UnitDef file "${unitDefRel}" not found`,
    });
    return { files: collected.files, diagnostics };
  }

  const unitDefFull = path.join(unitDir, unitDefRel);
  const unitDefLua = fs.readFileSync(unitDefFull, 'utf8');
  const inspected = inspectUnitDefLua(parsedUnit.id, parsedUnit.kind, unitDefLua);

  if (!inspected.hasMatchingKey) {
    diagnostics.push({
      sourcePath: unitDefFull,
      unitId: parsedUnit.id,
      severity: 'error',
      code: 'UNITDEF_KEY_MISMATCH',
      message: `"${unitDefRel}" does not define top-level key "${parsedUnit.id}"`,
    });
  }

  // Building vs. unit checks
  if (parsedUnit.kind === 'building') {
    if (
      inspected.yardmap !== undefined &&
      inspected.footprintx !== undefined &&
      inspected.footprintz !== undefined
    ) {
      const trimmedYardmap = inspected.yardmap.trim();
      const isHighRes = /^h(?:\s|$)/i.test(trimmedYardmap);
      const cells = (isHighRes ? trimmedYardmap.slice(1) : trimmedYardmap).replace(/\s+/g, '');
      const expectedCells = isHighRes
        ? inspected.footprintx * 2 * (inspected.footprintz * 2)
        : inspected.footprintx * inspected.footprintz;
      if (cells.length !== expectedCells) {
        const expectedLabel = isHighRes
          ? `(footprintx (${inspected.footprintx}) * 2) * (footprintz (${inspected.footprintz}) * 2) = ${expectedCells} (high-res "h" yardmap)`
          : `footprintx (${inspected.footprintx}) * footprintz (${inspected.footprintz}) = ${expectedCells}`;
        diagnostics.push({
          sourcePath: unitDefFull,
          unitId: parsedUnit.id,
          severity: 'error',
          code: 'INVALID_YARDMAP',
          message: `Building "${parsedUnit.id}" has yardmap length ${cells.length}, expected ${expectedLabel}`,
        });
      }
    }
    const isNanoBuildTurret =
      inspected.movementClass?.trim().toUpperCase() === 'NANO' &&
      (inspected.isBuilder || inspected.isNanoTurret);
    if (
      (inspected.hasMovementClass && !isNanoBuildTurret) ||
      (inspected.hasCanMoveTrue && !inspected.isBuilder)
    ) {
      diagnostics.push({
        sourcePath: unitDefFull,
        unitId: parsedUnit.id,
        severity: 'warning',
        code: 'BUILDING_HAS_MOVEMENT',
        message: `Building "${parsedUnit.id}" sets canmove = true or movementclass; static buildings should omit movement fields (stationary nano turrets may set movementclass = "NANO")`,
      });
    }
  } else if (inspected.yardmap !== undefined) {
    diagnostics.push({
      sourcePath: unitDefFull,
      unitId: parsedUnit.id,
      severity: 'warning',
      code: 'UNIT_HAS_YARDMAP',
      message: `Mobile unit "${parsedUnit.id}" sets yardmap; did you mean kind: "building"?`,
    });
  }

  // BAR game_energy_conversion.lua calls Spring.CallCOBScript(uID, "MMStatus", ...),
  // which throws LUA_ERRRUN on LUS (.lua) unit scripts.
  if (
    inspected.hasEnergyConvCapacity &&
    inspected.script?.trim().toLowerCase().endsWith('.lua')
  ) {
    diagnostics.push({
      sourcePath: unitDefFull,
      unitId: parsedUnit.id,
      severity: 'warning',
      code: 'ENERGY_CONVERTER_REQUIRES_COB',
      message: `Unit "${parsedUnit.id}" defines customparams.energyconv_capacity with LUS script "${inspected.script}"; BAR's game_energy_conversion.lua requires a binary .cob script with an MMStatus() function`,
    });
  }

  // Warn when a unitdef_scale option references a top-level numeric field not defined in units/<id>.lua
  for (const opt of parsedUnit.options ?? []) {
    if (opt.effect?.kind !== 'unitdef_scale') {
      continue;
    }
    for (const field of opt.effect.fields) {
      if (!inspected.topLevelNumericFields.has(field)) {
        diagnostics.push({
          sourcePath: manifestPath,
          unitId: parsedUnit.id,
          severity: 'warning',
          code: 'MISSING_SCALED_UNITDEF_FIELD',
          message: `Option "${opt.key}" scales UnitDef field "${field}", but "${unitDefRel}" does not define a top-level numeric "${field}" field (this slider will be a no-op)`,
        });
      }
    }
  }

  // Asset cross-checks for custom (zzz_*) references or local overrides
  const checkAssetRef = (
    subDir: string,
    refValue: string | undefined,
    label: string,
    checkImage = false,
  ): string | null => {
    if (!refValue || !refValue.trim()) {
      return null;
    }
    const vfsPath = normalizeVfsLookup(subDir, refValue.trim());
    const baseName = path.basename(vfsPath).toLowerCase();
    const matchedRel = fileSetLower.get(vfsPath.toLowerCase());
    if (!matchedRel) {
      if (baseName.startsWith('zzz_')) {
        diagnostics.push({
          sourcePath: path.join(unitDir, vfsPath),
          unitId: parsedUnit.id,
          severity: 'error',
          code: 'MISSING_UNIT_ASSET',
          message: `UnitDef ${label} "${refValue}" expects file "${vfsPath}" inside unit folder`,
        });
      }
      return null;
    }
    if (checkImage) {
      const fullAsset = path.join(unitDir, matchedRel);
      const buf = fs.readFileSync(fullAsset);
      if (!hasValidImageMagic(matchedRel, buf)) {
        diagnostics.push({
          sourcePath: fullAsset,
          unitId: parsedUnit.id,
          severity: 'error',
          code: 'INVALID_IMAGE_FILE',
          message: `Image asset "${matchedRel}" failed magic-byte header validation`,
        });
      }
    }
    return matchedRel;
  };

  const modelRel = checkAssetRef('objects3d', inspected.objectname, 'objectname');
  checkAssetRef('scripts', inspected.script, 'script');
  checkAssetRef('unitpics', inspected.buildpic, 'buildpic', true);

  // Inspect S3O model headers and referenced textures
  if (modelRel && modelRel.toLowerCase().endsWith('.s3o')) {
    const modelFull = path.join(unitDir, modelRel);
    const s3oResult = parseS3oHeader(fs.readFileSync(modelFull));
    if (!s3oResult.ok) {
      diagnostics.push({
        sourcePath: modelFull,
        unitId: parsedUnit.id,
        severity: 'error',
        code: 'INVALID_S3O_HEADER',
        message: `Model "${modelRel}" is invalid: ${s3oResult.error}`,
      });
    } else {
      for (const [slot, texName] of [
        ['texture1', s3oResult.tex1],
        ['texture2', s3oResult.tex2],
      ] as const) {
        if (!texName) {
          continue;
        }
        const texVfs = normalizeVfsLookup('unittextures', texName);
        const matchedTex = fileSetLower.get(texVfs.toLowerCase());
        if (!matchedTex) {
          diagnostics.push({
            sourcePath: path.join(unitDir, texVfs),
            unitId: parsedUnit.id,
            severity: 'error',
            code: 'MISSING_S3O_TEXTURE',
            message: `S3O "${modelRel}" references ${slot} "${texName}", but "${texVfs}" is missing`,
          });
        } else {
          const fullTex = path.join(unitDir, matchedTex);
          if (!hasValidImageMagic(matchedTex, fs.readFileSync(fullTex))) {
            diagnostics.push({
              sourcePath: fullTex,
              unitId: parsedUnit.id,
              severity: 'error',
              code: 'INVALID_IMAGE_FILE',
              message: `Texture "${matchedTex}" failed magic-byte header validation`,
            });
          }
        }
      }
    }
  }

  // Gadget naming safety checks
  for (const rel of collected.files) {
    if (rel.startsWith('luarules/gadgets/') && rel.endsWith('.lua')) {
      const base = path.basename(rel);
      if (base === 'zzz_mutator_buildoptions.lua') {
        diagnostics.push({
          sourcePath: path.join(unitDir, rel),
          unitId: parsedUnit.id,
          severity: 'error',
          code: 'RESERVED_GADGET_NAME',
          message: `"${rel}" collides with the server-generated build options gadget; declare builders in unit.json instead`,
        });
      } else if (!base.startsWith('zzz_')) {
        diagnostics.push({
          sourcePath: path.join(unitDir, rel),
          unitId: parsedUnit.id,
          severity: 'warning',
          code: 'GADGET_PREFIX_WARNING',
          message: `Custom gadget "${rel}" should be prefixed with "zzz_" to avoid overriding stock BAR gadgets`,
        });
      }
    }
  }

  return { files: collected.files, diagnostics };
}
