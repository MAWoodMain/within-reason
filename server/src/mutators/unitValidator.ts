import fs from 'node:fs';
import path from 'node:path';

import type {
  BarMutatorUnitSummary,
  MutatorDiagnostic,
} from '@within-reason/shared';

export const STANDALONE_UNIT_ID_RE = /^zzz_[a-z0-9_]{1,60}$/;

export type S3oHeaderParseResult =
  | { ok: true; tex1: string; tex2: string; rootOffset: number }
  | { ok: false; error: string };

export interface InspectedUnitDefLua {
  hasMatchingKey: boolean;
  objectname?: string;
  script?: string;
  buildpic?: string;
  footprintx?: number;
  footprintz?: number;
  yardmap?: string;
  hasCanMoveTrue: boolean;
  hasMovementClass: boolean;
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

function stripLuaLineComments(luaText: string): string {
  // Remove --[[ ... ]] block comments and -- line comments outside quoted strings
  const noBlock = luaText.replace(/--\[\[[\s\S]*?\]\]/g, '');
  return noBlock
    .split(/\r?\n/)
    .map((line) => {
      let inSingle = false;
      let inDouble = false;
      let escaped = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (escaped) {
          escaped = false;
          continue;
        }
        if ((inSingle || inDouble) && ch === '\\') {
          escaped = true;
          continue;
        }
        if (!inDouble && ch === "'") {
          inSingle = !inSingle;
          continue;
        }
        if (!inSingle && ch === '"') {
          inDouble = !inDouble;
          continue;
        }
        if (!inSingle && !inDouble && ch === '-' && line[i + 1] === '-') {
          return line.slice(0, i);
        }
      }
      return line;
    })
    .join('\n');
}

function matchLuaStringField(cleanLua: string, fieldName: string): string | undefined {
  const re = new RegExp(
    `\\b${fieldName}\\s*=\\s*(?:"([^"\\r\\n]*)"|'([^'\\r\\n]*)')`,
    'i',
  );
  const match = cleanLua.match(re);
  if (!match) {
    return undefined;
  }
  return match[1] ?? match[2] ?? '';
}

function matchLuaNumberField(cleanLua: string, fieldName: string): number | undefined {
  const re = new RegExp(`\\b${fieldName}\\s*=\\s*(-?\\d+(?:\\.\\d+)?)\\b`, 'i');
  const match = cleanLua.match(re);
  if (!match) {
    return undefined;
  }
  const parsed = Number(match[1]);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export function inspectUnitDefLua(
  unitId: string,
  _kind: 'unit' | 'building',
  luaText: string,
): InspectedUnitDefLua {
  const clean = stripLuaLineComments(luaText);
  const escapedId = unitId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const keyRe = new RegExp(
    `(?:\\b${escapedId}\\s*=\\s*\\{|\\[\\s*["']${escapedId}["']\\s*\\]\\s*=\\s*\\{)`,
  );
  const hasMatchingKey = keyRe.test(clean);

  const objectname = matchLuaStringField(clean, 'objectname');
  const script = matchLuaStringField(clean, 'script');
  const buildpic = matchLuaStringField(clean, 'buildpic');
  const footprintx = matchLuaNumberField(clean, 'footprintx');
  const footprintz = matchLuaNumberField(clean, 'footprintz');
  const yardmap = matchLuaStringField(clean, 'yardmap');
  const hasCanMoveTrue = /\bcanmove\s*=\s*true\b/i.test(clean);
  const hasMovementClass = /\bmovementclass\s*=\s*["'][^"']+["']/i.test(clean);

  return {
    hasMatchingKey,
    ...(objectname !== undefined ? { objectname } : {}),
    ...(script !== undefined ? { script } : {}),
    ...(buildpic !== undefined ? { buildpic } : {}),
    ...(footprintx !== undefined ? { footprintx } : {}),
    ...(footprintz !== undefined ? { footprintz } : {}),
    ...(yardmap !== undefined ? { yardmap } : {}),
    hasCanMoveTrue,
    hasMovementClass,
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
      const cells = inspected.yardmap.replace(/\s+/g, '');
      const expectedCells = inspected.footprintx * inspected.footprintz;
      if (cells.length !== expectedCells) {
        diagnostics.push({
          sourcePath: unitDefFull,
          unitId: parsedUnit.id,
          severity: 'error',
          code: 'INVALID_YARDMAP',
          message: `Building "${parsedUnit.id}" has yardmap length ${cells.length}, expected footprintx (${inspected.footprintx}) * footprintz (${inspected.footprintz}) = ${expectedCells}`,
        });
      }
    }
    if (inspected.hasCanMoveTrue || inspected.hasMovementClass) {
      diagnostics.push({
        sourcePath: unitDefFull,
        unitId: parsedUnit.id,
        severity: 'warning',
        code: 'BUILDING_HAS_MOVEMENT',
        message: `Building "${parsedUnit.id}" sets canmove = true or movementclass; static buildings should omit movement fields`,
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
