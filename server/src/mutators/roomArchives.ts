import { SKYFAIR_CREEPS, SKYFAIR_TOWERS } from '@within-reason/shared';
import type { TierStartConfig } from '@within-reason/shared';

import {
  type BuiltMutatorArchive,
  MutatorService,
  TELEMETRY_FEATURE_ID,
} from '../mutators/index.js';
import { MODE_PACK_IDS } from '../mutators/modePacks.js';
import { RoomError } from '../rooms/roomManager.js';

import type { CustomLobbyConfig } from '@within-reason/shared';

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
  standard: (
    roomId: string,
    baseGameType: string,
    enabledUnits: readonly string[] | undefined,
    tierStart: TierStartConfig | undefined,
  ) => BuiltMutatorArchive | null,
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
    const built = standard(roomId, custom.gameType, custom.enabledCustomUnits, custom.tierStart);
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
