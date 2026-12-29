import fs from 'node:fs';
import path from 'node:path';
import {
  isUnitEnabledForMode,
  type BarMutatorCatalogEntry,
  type BarMutatorUnitSummary,
  type CustomGameMode,
  type MutatorDiagnostic,
} from '@within-reason/shared';
import {
  collectSafeUnitFiles,
  STANDALONE_UNIT_ID_RE,
  validateBuilderGroupReferences,
} from './unitValidator.js';
import {
  type DiscoveredPack, type ResolvedUnitEntry, cloneUnitSummary, parsePackManifest,
  parseUnitManifestFile, PACK_ID_RE, UNIT_ID_RE,
} from './manifest.js';

/** All paths use the same ordering, precedence and directory symlink handling. */
function childDirectories(root: string): fs.Dirent[] {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries.filter(entry => {
    if (entry.name.startsWith('.')) return false;
    if (!entry.isSymbolicLink()) return entry.isDirectory();
    try {
      return fs.statSync(path.join(root, entry.name)).isDirectory();
    } catch {
      return false;
    }
  }).sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
}

export class MutatorCatalog {
  private readonly warnedDiagnosticKeys = new Set<string>();
  private lastDiscoveryDiagnostics: MutatorDiagnostic[] = [];

  constructor(readonly mutatorsDirs: readonly string[], private readonly quietDiagnostics: boolean) {}

  *standaloneManifests() {
    for (const root of this.mutatorsDirs) {
      const unitsRoot = path.join(root, 'units');
      for (const { name } of childDirectories(unitsRoot)) {
        const unitDir = path.join(unitsRoot, name);
        const manifestPath = path.join(unitDir, 'unit.json');
        yield { name, unitDir, manifestPath, ...parseUnitManifestFile(manifestPath, name) };
      }
    }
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

    for (const { unitDir, name, manifestPath, unit, diagnostics: parseDiags } of this.standaloneManifests()) {
      if (parseDiags.length > 0) {
        diagnostics.push(...parseDiags);
        continue;
      }
      if (!unit) {
        continue;
      }
      if (!STANDALONE_UNIT_ID_RE.test(name) || !STANDALONE_UNIT_ID_RE.test(unit.id)) {
        diagnostics.push({
          sourcePath: manifestPath,
          unitId: unit.id,
          severity: 'error',
          code: 'INVALID_UNIT_ID',
          message: `Standalone unit "${unit.id}" in folder "${name}" must match /^zzz_[a-z0-9_]{1,60}$/`,
        });
        continue;
      }
      if (unit.id !== name) {
        diagnostics.push({
          sourcePath: manifestPath,
          unitId: unit.id,
          severity: 'error',
          code: 'FOLDER_ID_MISMATCH',
          message: `Folder name "${name}" does not match unit.json id "${unit.id}"`,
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

    this.emitDiscoveryDiagnostics(diagnostics);
    return units;
  }

  discoverPacks(): Map<string, DiscoveredPack> {
    const packs = new Map<string, DiscoveredPack>();
    for (const rootDir of this.mutatorsDirs) {
      for (const { name } of childDirectories(rootDir)) {
        if (name === 'units' || name === 'features') continue;
        const packDir = path.join(rootDir, name);
        const pack = parsePackManifest(packDir);
        if (!pack || packs.has(pack.id)) {
          continue;
        }
        packs.set(pack.id, pack);
      }
    }
    return packs;
  }

  buildUnitIndex(
    packs = this.discoverPacks(),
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
    const unitIndex = this.buildUnitIndex();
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
    return this.buildUnitIndex().has(unitId);
  }

  private resolveFeaturesDir(rootDir: string): string {
    return path.join(rootDir, 'features');
  }

  resolveFeatureDir(featureId: string): string | null {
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

}
