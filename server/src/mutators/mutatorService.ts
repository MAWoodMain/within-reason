import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';

import {
  GAME_MODES,
  isUnitEnabledForMode,
  LAST_TOLL_COMMANDER_ID,
  TIER_START_CUSTOM_T3_UNITS,
  TIER_START_REQUIRED_T4_UNITS,
  type BarMutatorCatalogEntry,
  type BarMutatorUnitSummary,
  type CustomGameMode,
  type MutatorDiagnostic,
} from '@within-reason/shared';

import { ModOptionsCatalogService } from '../catalog/modOptionsParser.js';
import { findRepoRoot } from '../orchestrator/matchRunner.js';
import { buildDeterministicZip, type ZipEntryInput } from './zipBuilder.js';

import { modeForPack } from './modePacks.js';
import { ArchiveCache, type BuiltMutatorArchive } from './archiveCache.js';
import { MutatorCatalog } from './mutatorCatalog.js';
import { type ResolvedUnitEntry, PACK_ID_RE, CONTROL_CHAR_RE } from './manifest.js';
import { validateAll, validateIndexedUnits, type MutatorValidationReport } from './catalogValidation.js';
import { collectPackFiles, collectSafeFeatureFiles } from './packFiles.js';
import { renderModInfoLua, renderTdCustomPacksLua } from './luaGeneration.js';
import { appendResolvedUnitEntries } from './unitComposition.js';

export type { BuiltMutatorArchive } from './archiveCache.js';
export type { MutatorValidationReport } from './catalogValidation.js';

export interface MutatorServiceOptions {
  catalog?: Pick<ModOptionsCatalogService, 'readQuickStartConfig'>;
  mutatorsDirs?: string[];
  cacheDir?: string;
  quietDiagnostics?: boolean;
  maxArchiveBytes?: number;
  maxArchiveEntries?: number;
}

interface ComposedMetadata {
  id: string;
  name: string;
  shortName: string;
  version: string;
  mutator: string;
  description: string;
}

export const TIER_START_FEATURE_ID = 'tier-start';
export const TELEMETRY_FEATURE_ID = 'telemetry';

// Validate before cache lookups, including callers rebuilding a mode pack
// by ID without an explicit game mode. Keep each pack tied to its own rules.
function resolvePackMode(gameMode?: CustomGameMode, modePackId?: string): CustomGameMode | undefined {
  const inferred = modeForPack(modePackId);
  if (gameMode && gameMode !== inferred && (inferred || GAME_MODES[gameMode].packId)) {
    const reason = inferred
      ? `requires ${GAME_MODES[inferred].name}`
      : 'cannot supply a game mode';
    throw new Error(
      `Pack "${modePackId ?? 'standard'}" ${reason} and is not enabled for game mode "${gameMode}" (${GAME_MODES[gameMode].name})`,
    );
  }
  return inferred ?? gameMode;
}

function resolveDefaultAssetCacheDir(): string {
  if (process.env.WITHIN_REASON_CACHE_DIR?.trim()) {
    return process.env.WITHIN_REASON_CACHE_DIR.trim();
  }
  if (process.env.BAR_RESUME_CACHE_DIR?.trim()) {
    return process.env.BAR_RESUME_CACHE_DIR.trim();
  }
  return path.join(os.homedir(), '.within-reason', 'data');
}

export class MutatorService {
  private readonly catalog: Pick<ModOptionsCatalogService, 'readQuickStartConfig'>;
  private readonly units: MutatorCatalog;
  private readonly archives: ArchiveCache;

  constructor(options?: MutatorServiceOptions) {
    const cacheDir = path.resolve(
      options?.cacheDir?.trim()
        ? options.cacheDir.trim()
        : resolveDefaultAssetCacheDir(),
    );

    this.catalog = options?.catalog ?? new ModOptionsCatalogService({ assetCacheDir: cacheDir });

    const candidateDirs =
      options?.mutatorsDirs ??
      [
        process.env.BAR_MUTATORS_DIR,
        path.join(findRepoRoot(), 'mutators'),
        path.join(cacheDir, 'mutators'),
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
    this.units = new MutatorCatalog(deduped, Boolean(options?.quietDiagnostics));
    this.archives = new ArchiveCache(cacheDir, options?.maxArchiveBytes, options?.maxArchiveEntries);
  }

  getDiscoveryDiagnostics(): MutatorDiagnostic[] { return this.units.getDiscoveryDiagnostics(); }
  listUnits(gameMode?: CustomGameMode): BarMutatorUnitSummary[] { return this.units.listUnits(gameMode); }
  listCatalog(): BarMutatorCatalogEntry[] { return this.units.listCatalog(); }
  listUnitCatalog(): BarMutatorCatalogEntry[] { return this.units.listUnitCatalog(); }
  hasPack(id: string): boolean { return this.units.hasPack(id); }
  hasModePack(id: string): boolean { return this.units.hasModePack(id); }
  hasUnit(id: string): boolean { return this.units.hasUnit(id); }
  hasFeaturePack(id: string): boolean { return this.units.hasFeaturePack(id); }
  resolveUnitIdsForPacks(ids: string[]): string[] { return this.units.resolveUnitIdsForPacks(ids); }
  validateAll(ids?: string[]): MutatorValidationReport { return validateAll(this.units, ids); }

  pinRoomArchives(roomId: string, archives: readonly BuiltMutatorArchive[]): void {
    this.archives.pinRoomArchives(roomId, archives);
  }

  buildAndPinRoomArchives(roomId: string, build: () => BuiltMutatorArchive[]): BuiltMutatorArchive[] {
    return this.archives.buildAndPinRoomArchives(roomId, build);
  }

  restorePins(roomId: string, specs: readonly import('@within-reason/shared').MutatorArchiveSpec[]) {
    this.archives.restorePins(roomId, specs);
  }

  getPinnedArchive(roomId: string, id: string): BuiltMutatorArchive | undefined {
    return this.archives.getPinnedArchive(roomId, id);
  }

  validateUnitIds(unitIds: string[], gameMode?: CustomGameMode): string[] {
    return validateIndexedUnits(unitIds, gameMode, this.units.buildUnitIndex());
  }

  private finalizeAndCacheArchive(
    contents: ReadonlyMap<string, Buffer>,
    meta: ComposedMetadata,
    baseGameType: string,
    roomId: string,
    cacheKey: string,
  ): BuiltMutatorArchive {
    const modinfoLua = renderModInfoLua(meta, baseGameType);
    const allEntries: ZipEntryInput[] = [
      ...Array.from(contents, ([path, data]) => ({ path, data })),
      {
        path: 'modinfo.lua',
        data: Buffer.from(modinfoLua, 'utf8'),
      },
    ];

    // Both the RmlUI preview and synced game require this module in their
    // own Lua contexts. Extend the exact dependency once for both consumers.
    let missingQuickStartConfig = false;
    if (contents.has('luarules/gadgets/zzz_wr_factions.lua')) {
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
    return this.archives.store({
      id: meta.id, name: meta.name, version: meta.version,
      baseGameType, cacheKey, missingQuickStartConfig,
    }, buildDeterministicZip(allEntries), roomId);
  }

  private appendFeatureIfAvailable(
    entriesMap: Map<string, Buffer>,
    featureId: string,
    contextLabel: string,
  ): void {
    const featureDir = this.units.resolveFeatureDir(featureId);
    if (!featureDir) {
      return;
    }
    this.appendFeatures(entriesMap, [{
      id: featureId, files: collectSafeFeatureFiles(featureDir, featureId),
    }], contextLabel);
  }

  private appendFeatures(
    entriesMap: Map<string, Buffer>,
    features: readonly { id: string; files: ZipEntryInput[] }[],
    context: string,
  ): void {
    const lowerPathOwner = new Map<string, string>();
    for (const existingPath of entriesMap.keys()) {
      lowerPathOwner.set(existingPath.toLowerCase(), existingPath);
    }
    for (const feat of features) {
      for (const entry of feat.files) {
        const lower = entry.path.toLowerCase();
        const prevPath = lowerPathOwner.get(lower);
        if (prevPath !== undefined) {
          throw new Error(
            `Conflicting asset path "${entry.path}" (collides with "${prevPath}") while adding feature pack "${feat.id}" to ${context}`,
          );
        }
        lowerPathOwner.set(lower, entry.path);
        entriesMap.set(entry.path, entry.data);
      }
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
    const existing = this.archives.getBuild(cacheKey, roomId);
    if (existing) return existing;

    const entriesMap = new Map<string, Buffer>();
    appendResolvedUnitEntries(this.units, entriesMap, resolvedUnits, 'custom units', unitIndex);
    this.appendFeatureIfAvailable(entriesMap, TELEMETRY_FEATURE_ID, 'custom units');

    return this.finalizeAndCacheArchive(
      entriesMap,
      meta,
      baseGameType,
      roomId,
      cacheKey,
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

    const packs = this.units.discoverPacks();
    const modePack = packs.get(modePackId);
    if (!modePack) {
      throw new Error(`Mode pack not found: ${modePackId}`);
    }
    if (modePack.kind !== 'mode') {
      throw new Error(
        `Mutator pack "${modePackId}" is not a mode pack (kind="${modePack.kind}")`,
      );
    }
    gameMode = resolvePackMode(gameMode, modePackId);

    // A campaign archive always includes the Order, including when rebuilt
    // by pack ID alone for a download. All missions use the same archive.
    if (extraCustomUnitIds !== undefined && !Array.isArray(extraCustomUnitIds)) {
      throw new Error('unitIds must be an array');
    }
    const requested = extraCustomUnitIds ?? [];
    const units = gameMode === 'lasttoll' ? [LAST_TOLL_COMMANDER_ID, ...requested] : requested;
    // Siege economy is part of the base pack. Keep host selections limited to
    // faction commanders and keep the base archive addressable by pack ID.
    const economy = gameMode === 'siege' ? [...TIER_START_CUSTOM_T3_UNITS, ...TIER_START_REQUIRED_T4_UNITS] : [];
    const unitIndex = units.length || economy.length ? this.units.buildUnitIndex(packs) : undefined;
    const sortedExtraUnitIds = unitIndex ? validateIndexedUnits(units, gameMode, unitIndex) : [];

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

    const existing = this.archives.getBuild(cacheKey, roomId);
    if (existing) return existing;

    const entriesMap = new Map<string, Buffer>();
    for (const entry of collectPackFiles(modePack.dir)) {
      entriesMap.set(entry.path, entry.data);
    }

    if (unitIndex) {
      const builtInIds = validateIndexedUnits(economy, 'standard', unitIndex);
      const resolvedExtraUnits = [...builtInIds, ...sortedExtraUnitIds].map(
        (id) => unitIndex.get(id)!,
      );
      appendResolvedUnitEntries(
        this.units,
        entriesMap,
        resolvedExtraUnits,
        `mode pack "${modePack.id}" with custom units`,
        unitIndex,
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
    if (gameMode === 'siege' && customized) {
      // Reuse the faction builder registry for Apex and advanced economy.
      // Don't ship the gadget that places a starting base.
      const dir = this.units.resolveFeatureDir(TIER_START_FEATURE_ID);
      const registry = dir && collectSafeFeatureFiles(dir, TIER_START_FEATURE_ID)
        .find(file => file.path === 'luarules/configs/zzz_tier_start_config.lua');
      if (!registry) throw new Error('Missing faction builder registry for Hell Raptors');
      this.appendFeatures(entriesMap, [{ id: TIER_START_FEATURE_ID, files: [registry] }], context);
    }
    if (gameMode === 'scav') {
      // The gadget only activates when the launch plan sets zzz_tier_start_tier.
      this.appendFeatureIfAvailable(entriesMap, TIER_START_FEATURE_ID, context);
    }
    this.appendFeatureIfAvailable(entriesMap, TELEMETRY_FEATURE_ID, context);

    return this.finalizeAndCacheArchive(
      entriesMap,
      {
        id: archiveId,
        name: archiveName,
        shortName: modePack.shortName,
        version: modePack.version,
        mutator: modePack.mutator,
        description: customized
          ? `${modePack.description} + custom units (${sortedExtraUnitIds.length})`
          : modePack.description,
      },
      baseGameType,
      roomId,
      cacheKey,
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
    const unitIndex = this.units.buildUnitIndex();
    const sortedUnitIds = validateIndexedUnits(unitIds, gameMode, unitIndex);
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
    const unitIds = options.unitIds ?? [];
    const unitIndex = unitIds.length ? this.units.buildUnitIndex() : undefined;
    const sortedUnitIds = unitIndex ? validateIndexedUnits(unitIds, gameMode, unitIndex) : [];

    const seenFeatures = new Set<string>();
    for (const rawId of options.featureIds ?? []) {
      if (typeof rawId !== 'string' || !PACK_ID_RE.test(rawId)) {
        throw new Error(`Invalid feature pack id: ${JSON.stringify(rawId)}`);
      }
      if (!this.units.resolveFeatureDir(rawId)) {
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
      this.units.resolveFeatureDir(TELEMETRY_FEATURE_ID)
    ) {
      seenFeatures.add(TELEMETRY_FEATURE_ID);
      sortedFeatureIds.push(TELEMETRY_FEATURE_ID);
      sortedFeatureIds.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    }

    const collectedFeatures = sortedFeatureIds.map((featureId) => {
      const featureDir = this.units.resolveFeatureDir(featureId);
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

    const existing = this.archives.getBuild(cacheKey, roomId);
    if (existing) return existing;

    const entriesMap = new Map<string, Buffer>();
    if (unitIndex) {
      const resolvedUnits = sortedUnitIds.map((id) => unitIndex.get(id)!);
      appendResolvedUnitEntries(
        this.units,
        entriesMap,
        resolvedUnits,
        'standard mutator units',
        unitIndex,
      );
    }

    this.appendFeatures(entriesMap, collectedFeatures, 'standard mutator');
    return this.finalizeAndCacheArchive(
      entriesMap,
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

    const packs = this.units.discoverPacks();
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

    const cacheKey = `${packId}::${baseGameType}`;
    const existing = this.archives.getBuild(cacheKey, roomId);
    if (existing) return existing;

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
        pack,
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
    return this.finalizeAndCacheArchive(
      entriesMap,
      pack,
      baseGameType,
      roomId,
      cacheKey,
    );
  }

  getCachedArchiveById(
    archiveId: string,
    roomId: string,
    sha256?: string,
  ): BuiltMutatorArchive | null {
    if (!PACK_ID_RE.test(archiveId) || !roomId.trim()) {
      return null;
    }
    return this.archives.getById(archiveId, roomId, { sha256 });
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

    const cached = this.archives.getById(packId, roomId, { baseGameType });
    if (cached) return cached;

    if (!this.hasPack(packId)) {
      return null;
    }

    return this.buildPackForGameType(packId, baseGameType, roomId);
  }
}
