import { SKYFAIR_CREEPS, SKYFAIR_TOWERS } from '@within-reason/shared';
import type { TierStartConfig } from '@within-reason/shared';

import {
  type BuiltMutatorArchive,
  MutatorService,
  TELEMETRY_FEATURE_ID,
  TIER_START_FEATURE_ID,
} from '../mutators/index.js';
import { MODE_PACK_IDS } from '../mutators/modePacks.js';
import { RoomError } from '../rooms/roomManager.js';

import type { CustomLobbyConfig, CustomGameMode, UpdateCustomConfig } from '@within-reason/shared';

// A pack selection must compose its units into the archive as well as set Lua options.
export function withSkyfairUnits(ids: string[], options: Record<string, string | null>) {
  const selected = new Set(ids);
  if (typeof options.td_creep_pack === 'string' && options.td_creep_pack.trim() === 'skyfair') {
    for (const id of SKYFAIR_CREEPS) selected.add(id);
  }
  const towers = new Set(
    typeof options.td_enabled_towers === 'string'
      ? options.td_enabled_towers.split(',').map((id) => id.trim())
      : [],
  );
  for (const id of SKYFAIR_TOWERS) if (towers.has(id)) selected.add(id);
  return [...selected];
}

export function resolveMatchArchives(
  service: MutatorService,
  roomId: string,
  custom: CustomLobbyConfig,
  opts: Record<string, string>,
): BuiltMutatorArchive[] {
  const mode = custom.gameMode ?? 'standard';
  const packId = MODE_PACK_IDS[mode];
  if (packId && service.hasModePack(packId)) {
    return [
      service.buildModeArchiveForGameType(
        packId,
        custom.gameType,
        roomId,
        custom.enabledCustomUnits,
        mode,
      ),
    ];
  }
  const previouslySelected = custom.mutators ?? [];
  if (
    mode === 'standard' &&
    (custom.tierStart ||
      previouslySelected.some(
        (m) => m.id.startsWith('custom-std-') || m.id.startsWith('custom-units-'),
      ) ||
      (!previouslySelected.length &&
        (custom.enabledCustomUnits?.length || service.hasFeaturePack(TELEMETRY_FEATURE_ID))))
  ) {
    const built = resolveStandardCustomMutators(
      service,
      roomId,
      custom.gameType,
      custom.enabledCustomUnits,
      custom.tierStart,
    );
    if (!built) return [];
    const quickStart = opts.quick_start ?? 'default';
    if (
      built.missingQuickStartConfig &&
      (quickStart === 'enabled' ||
        quickStart === 'factory_discount' ||
        (quickStart === 'default' && opts.deathmode === 'dominion'))
    ) {
      throw new RoomError(
        'INVALID_MUTATOR',
        'The selected BAR version is missing its Quick Start configuration. Install that game version or disable Quick Start for this match.',
        400,
      );
    }
    return [built];
  }
  return previouslySelected.map((m) =>
    custom.enabledCustomUnits?.length && m.id.startsWith('custom-units-')
      ? service.buildComposedUnitsForGameType(
          custom.enabledCustomUnits,
          custom.gameType,
          roomId,
          mode,
        )
      : service.buildPackForGameType(m.id, custom.gameType, roomId, mode),
  );
}

export function resolveStandardCustomMutators(
  mutatorService: MutatorService,
  roomId: string,
  baseGameType: string,
  enabledUnits: readonly string[] | undefined,
  tierStart: TierStartConfig | undefined,
): BuiltMutatorArchive | null {
  const unitIds = enabledUnits && enabledUnits.length > 0 ? [...enabledUnits] : [];
  const featureIds: string[] = [];
  if (tierStart) {
    featureIds.push(TIER_START_FEATURE_ID);
  }
  if (
    unitIds.length === 0 &&
    featureIds.length === 0 &&
    mutatorService.hasFeaturePack(TELEMETRY_FEATURE_ID)
  ) {
    featureIds.push(TELEMETRY_FEATURE_ID);
  }
  if (unitIds.length === 0 && featureIds.length === 0) {
    return null;
  }
  try {
    return mutatorService.buildStandardMutatorForGameType({
      unitIds,
      featureIds,
      baseGameType,
      roomId,
      gameMode: 'standard',
    });
  } catch (err) {
    throw new RoomError('INVALID_MUTATOR', err instanceof Error ? err.message : String(err), 400);
  }
}

export function buildForRoom<T>(build: () => T): T {
  try {
    return build();
  } catch (err) {
    if (err instanceof RoomError) throw err;
    throw new RoomError('INVALID_MUTATOR', err instanceof Error ? err.message : String(err), 400);
  }
}

/** Accept older pack lists and current unit lists through the same validation path. */
export function resolveUnitSelection(
  service: MutatorService,
  mode: CustomGameMode,
  modePackId: string | null,
  input: Pick<UpdateCustomConfig, 'enabledCustomUnits' | 'mutatorIds'>,
  code: 'INVALID_MESSAGE' | 'INVALID_CUSTOM_CONFIG',
): { units?: string[]; packs?: string[] } {
  const { enabledCustomUnits, mutatorIds } = input;

  if (enabledCustomUnits === undefined && mutatorIds === undefined) return {};
  const direct = enabledCustomUnits !== undefined;
  const supplied = direct ? enabledCustomUnits : mutatorIds;
  if (!Array.isArray(supplied)) {
    throw new RoomError(
      code,
      direct
        ? 'enabledCustomUnits must be an array of unit IDs'
        : 'mutatorIds must be an array of pack IDs',
      400,
    );
  }
  const ids = [
    ...new Set(
      supplied
        .filter((id) => typeof id === 'string')
        .map((id) => id.trim())
        .filter(Boolean),
    ),
  ];
  return buildForRoom(() => {
    if (direct) return { units: ids.length ? service.validateUnitIds(ids, mode) : [] };
    const packs = ids.filter((id) => id !== modePackId);
    const units = packs.length ? service.resolveUnitIdsForPacks(packs) : [];
    return { packs, units: units.length ? service.validateUnitIds(units, mode) : [] };
  });
}
