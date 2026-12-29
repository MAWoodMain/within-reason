import type { CustomGameMode, MutatorArchiveSpec, TierStartConfig } from '@within-reason/shared';

import { type BuiltMutatorArchive, MutatorService } from '../mutators/index.js';
import { MODE_PACK_IDS } from '../mutators/modePacks.js';
import {
  TIER_START_LOCKED_MODES,
  resolveNextTierStartConfig,
  RoomError,
  RoomManager,
} from '../rooms/roomManager.js';

import type { UpdateCustomConfig } from '@within-reason/shared';
import { withSkyfairUnits } from '../mutators/roomArchives.js';

export function prepareConfig(
  {
    roomManager,
    mutatorService,
    resolveStandardCustomMutators,
  }: {
    roomManager: RoomManager;
    mutatorService: MutatorService;
    resolveStandardCustomMutators: (
      roomId: string,
      baseGameType: string,
      enabledUnits: readonly string[] | undefined,
      tierStart: TierStartConfig | undefined,
    ) => BuiltMutatorArchive | null;
  },
  roomId: string,
  msg: UpdateCustomConfig,
  presetOptions?: Record<string, string>,
) {
  let resolvedMutators: MutatorArchiveSpec[] | null | undefined;
  let resolvedEnabledUnits: string[] | null | undefined;
  const prevState = roomManager.getRoomState(roomId);
  if (prevState.mode !== 'custom' || !prevState.customLobby) {
    throw new RoomError(
      'NOT_CUSTOM_ROOM',
      'This operation is only supported in custom lobby rooms',
      400,
    );
  }
  const roomMode: CustomGameMode = prevState.customLobby.gameMode ?? 'standard';
  const lockedModeName = TIER_START_LOCKED_MODES[roomMode];
  const isLockedMode = lockedModeName !== undefined;
  const modePackId = MODE_PACK_IDS[roomMode];
  const hasModePack = modePackId !== null && mutatorService.hasModePack(modePackId);
  const effectiveGameType =
    typeof msg.gameType === 'string' && msg.gameType.trim()
      ? msg.gameType.trim()
      : (prevState.customLobby?.gameType ?? '');

  if (isLockedMode && msg.tierStart !== undefined && msg.tierStart !== null) {
    throw new RoomError(
      `${roomMode.toUpperCase()}_LOCKED`,
      `Tier Start is not supported in ${lockedModeName} mode`,
      400,
    );
  }

  if (hasModePack && modePackId) {
    let nextEnabledUnits: string[];
    if (msg.enabledCustomUnits !== undefined) {
      if (!Array.isArray(msg.enabledCustomUnits)) {
        throw new RoomError(
          'INVALID_MESSAGE',
          'enabledCustomUnits must be an array of unit IDs',
          400,
        );
      }
      nextEnabledUnits = Array.from(
        new Set(
          msg.enabledCustomUnits
            .filter((id): id is string => typeof id === 'string')
            .map((id) => id.trim())
            .filter((id) => id.length > 0),
        ),
      );
      resolvedEnabledUnits = nextEnabledUnits;
    } else if (msg.mutatorIds !== undefined) {
      if (!Array.isArray(msg.mutatorIds)) {
        throw new RoomError('INVALID_MESSAGE', 'mutatorIds must be an array of pack IDs', 400);
      }
      const uniqueIds = Array.from(
        new Set(
          msg.mutatorIds
            .filter((id): id is string => typeof id === 'string')
            .map((id) => id.trim())
            .filter((id) => id.length > 0),
        ),
      );
      const unitPackIds = uniqueIds.filter((id) => id !== modePackId);
      try {
        nextEnabledUnits =
          unitPackIds.length > 0 ? mutatorService.resolveUnitIdsForPacks(unitPackIds) : [];
      } catch (err) {
        throw new RoomError(
          'INVALID_MUTATOR',
          err instanceof Error ? err.message : String(err),
          400,
        );
      }
      resolvedEnabledUnits = nextEnabledUnits;
    } else {
      nextEnabledUnits = prevState.customLobby?.enabledCustomUnits ?? [];
    }

    if (roomMode === 'td' && presetOptions) {
      const ids = withSkyfairUnits(nextEnabledUnits, presetOptions);
      if (ids.length > nextEnabledUnits.length) resolvedEnabledUnits = nextEnabledUnits = ids;
    } else if (roomMode === 'td' && resolvedEnabledUnits !== undefined) {
      const currentOptions = prevState.customLobby.modOptions;
      const required = withSkyfairUnits(nextEnabledUnits, currentOptions);
      if (required.length > nextEnabledUnits.length) {
        throw new RoomError(
          'INVALID_MUTATOR',
          'Switch creep packs or disable the selected Skyfair towers before removing their units.',
          400,
        );
      }
    }
    try {
      if (nextEnabledUnits.length > 0) {
        nextEnabledUnits = mutatorService.validateUnitIds(nextEnabledUnits, roomMode);
        if (resolvedEnabledUnits !== undefined) {
          resolvedEnabledUnits = nextEnabledUnits;
        }
      }
      const built = mutatorService.buildModeArchiveForGameType(
        modePackId,
        effectiveGameType,
        roomId,
        nextEnabledUnits,
        roomMode,
      );
      resolvedMutators = [built.spec];
    } catch (err) {
      throw new RoomError('INVALID_MUTATOR', err instanceof Error ? err.message : String(err), 400);
    }
  } else {
    let nextEnabledUnits: string[];
    let enabledUnitsChanged = false;
    let legacyPackIds: string[] | undefined;

    if (msg.enabledCustomUnits !== undefined) {
      if (!Array.isArray(msg.enabledCustomUnits)) {
        throw new RoomError(
          'INVALID_MESSAGE',
          'enabledCustomUnits must be an array of unit IDs',
          400,
        );
      }
      const uniqueUnits = Array.from(
        new Set(
          msg.enabledCustomUnits
            .filter((id): id is string => typeof id === 'string')
            .map((id) => id.trim())
            .filter((id) => id.length > 0),
        ),
      );
      if (uniqueUnits.length > 0) {
        try {
          mutatorService.validateUnitIds(uniqueUnits, roomMode);
        } catch (err) {
          throw new RoomError(
            'INVALID_MUTATOR',
            err instanceof Error ? err.message : String(err),
            400,
          );
        }
      }
      nextEnabledUnits = uniqueUnits;
      resolvedEnabledUnits = uniqueUnits;
      enabledUnitsChanged = true;
    } else if (msg.mutatorIds !== undefined) {
      if (!Array.isArray(msg.mutatorIds)) {
        throw new RoomError('INVALID_MESSAGE', 'mutatorIds must be an array of pack IDs', 400);
      }
      const uniqueIds = Array.from(
        new Set(
          msg.mutatorIds
            .filter((id): id is string => typeof id === 'string')
            .map((id) => id.trim())
            .filter((id) => id.length > 0),
        ),
      );
      legacyPackIds = uniqueIds;
      if (uniqueIds.length === 0) {
        nextEnabledUnits = [];
        resolvedEnabledUnits = [];
      } else {
        try {
          nextEnabledUnits = mutatorService.resolveUnitIdsForPacks(uniqueIds);
        } catch (err) {
          throw new RoomError(
            'INVALID_MUTATOR',
            err instanceof Error ? err.message : String(err),
            400,
          );
        }
        resolvedEnabledUnits = nextEnabledUnits;
      }
      enabledUnitsChanged = true;
    } else {
      nextEnabledUnits = prevState.customLobby?.enabledCustomUnits ?? [];
    }

    const effectiveTierStart = isLockedMode
      ? undefined
      : resolveNextTierStartConfig(
          prevState.customLobby?.tierStart,
          msg.tierStart,
          nextEnabledUnits.length > 0 ? nextEnabledUnits : undefined,
          enabledUnitsChanged,
        );

    const prevMutators = prevState.customLobby.mutators ?? [];
    const hasComposedPrevSpec = prevMutators.some(
      (m) => m.id.startsWith('custom-std-') || m.id.startsWith('custom-units-'),
    );

    if (legacyPackIds !== undefined && effectiveTierStart === undefined) {
      if (legacyPackIds.length === 0) {
        const built = !isLockedMode
          ? resolveStandardCustomMutators(
              roomId,
              effectiveGameType,
              nextEnabledUnits,
              effectiveTierStart,
            )
          : null;
        resolvedMutators = built ? [built.spec] : null;
      } else {
        resolvedMutators = legacyPackIds.map((packId) => {
          try {
            return mutatorService.buildPackForGameType(packId, effectiveGameType, roomId, roomMode)
              .spec;
          } catch (err) {
            throw new RoomError(
              'INVALID_MUTATOR',
              err instanceof Error ? err.message : String(err),
              400,
            );
          }
        });
      }
    } else if (
      !isLockedMode &&
      (msg.enabledCustomUnits !== undefined ||
        msg.tierStart !== undefined ||
        msg.mutatorIds !== undefined ||
        (msg.gameType !== undefined &&
          (effectiveTierStart !== undefined ||
            hasComposedPrevSpec ||
            (prevMutators.length === 0 && nextEnabledUnits.length > 0))))
    ) {
      const built = resolveStandardCustomMutators(
        roomId,
        effectiveGameType,
        nextEnabledUnits,
        effectiveTierStart,
      );
      resolvedMutators = built ? [built.spec] : null;
    } else if (isLockedMode && msg.enabledCustomUnits !== undefined) {
      if (nextEnabledUnits.length === 0) {
        resolvedMutators = [];
      } else {
        try {
          const built = mutatorService.buildComposedUnitsForGameType(
            nextEnabledUnits,
            effectiveGameType,
            roomId,
            roomMode,
          );
          resolvedMutators = [built.spec];
        } catch (err) {
          throw new RoomError(
            'INVALID_MUTATOR',
            err instanceof Error ? err.message : String(err),
            400,
          );
        }
      }
    } else if (msg.gameType !== undefined) {
      if (prevMutators.length > 0) {
        resolvedMutators = prevMutators.map(
          (m) =>
            mutatorService.buildPackForGameType(m.id, effectiveGameType, roomId, roomMode).spec,
        );
      }
    }
  }

  return {
    title: msg.title,
    mapName: msg.mapName,
    mapFileName: msg.mapFileName,
    gameType: msg.gameType,
    startPosType: msg.startPosType,
    isFfa: msg.isFfa,
    startBoxPresetIndex: msg.startBoxPresetIndex,
    startBoxesSetEncoded: msg.startBoxesSetEncoded,
    allyTeams: msg.allyTeams,
    mapOptions: msg.mapOptions,
    presetName: msg.presetName,
    ...(resolvedMutators !== undefined ? { mutators: resolvedMutators } : {}),
    ...(resolvedEnabledUnits !== undefined ? { enabledCustomUnits: resolvedEnabledUnits } : {}),
    ...(msg.tierStart !== undefined ? { tierStart: msg.tierStart } : {}),
  };
}
