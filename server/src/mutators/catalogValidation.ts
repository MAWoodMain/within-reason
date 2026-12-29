import path from 'node:path';
import {
  CUSTOM_FACTIONS,
  isUnitEnabledForMode,
  TD_BUILTIN_CREEPS,
  type CustomGameMode,
  type MutatorDiagnostic,
} from '@within-reason/shared';
import { validateStandaloneUnitDir } from './unitValidator.js';
import { buildDeterministicZip, type ZipEntryInput } from './zipBuilder.js';
import { type ResolvedUnitEntry, type DiscoveredUnit, UNIT_ID_RE } from './manifest.js';
import { renderModInfoLua } from './luaGeneration.js';
import { checkLuaSyntaxWithLuac } from './packFiles.js';
import { appendResolvedUnitEntries } from './unitComposition.js';
import type { MutatorCatalog } from './mutatorCatalog.js';

export interface MutatorValidationReport {
  ok: boolean;
  checkedUnits: string[];
  diagnostics: MutatorDiagnostic[];
}

const TD_BUILTIN_CREEP_IDS = new Set<string>(
  TD_BUILTIN_CREEPS.map((c) => c.id),
);
const MAX_TD_SPLIT_DEPTH = 8;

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

export function validateIndexedUnits(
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

export function validateAll(catalog: MutatorCatalog, filterUnitIds?: string[]): MutatorValidationReport {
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

  for (const { unitDir, name, unit: parsedUnit, diagnostics: parseDiags } of catalog.standaloneManifests()) {
    const effectiveId = parsedUnit?.id ?? name;
    const isMatchedByFilter =
      !filterSet ||
      filterSet.has(name) ||
      filterSet.has(effectiveId);

    if (filterSet && isMatchedByFilter) {
      if (filterSet.has(name)) foundFilterIds.add(name);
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
      name,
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
          appendResolvedUnitEntries(
            catalog,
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

  if (filterSet) {
    for (const requestedId of filterSet) {
      if (!foundFilterIds.has(requestedId)) {
        diagnostics.push({
          sourcePath: catalog.mutatorsDirs[0] ?? 'mutators',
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
        appendResolvedUnitEntries(
          catalog,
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
        appendResolvedUnitEntries(
          catalog,
          combinedMap,
          allValidEntries,
          'all standalone custom units',
        );
      } catch (err) {
        diagnostics.push({
          sourcePath: catalog.mutatorsDirs[0] ?? 'mutators',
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
