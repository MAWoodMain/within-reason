import {
  resolveStandardCustomMutators,
  resolveUnitSelection,
  buildForRoom,
} from '../mutators/roomArchives.js';
import type { CustomGameMode, MutatorArchiveSpec } from '@within-reason/shared';

import { MutatorService } from '../mutators/index.js';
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
  }: {
    roomManager: RoomManager;
    mutatorService: MutatorService;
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

  const selection = resolveUnitSelection(
    mutatorService,
    roomMode,
    hasModePack ? modePackId : null,
    msg,
    'INVALID_MESSAGE',
  );
  resolvedEnabledUnits = selection.units;
  let nextEnabledUnits = selection.units ?? prevState.customLobby.enabledCustomUnits ?? [];
  if (hasModePack && modePackId) {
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

    resolvedMutators = [
      buildForRoom(() =>
        mutatorService.buildModeArchiveForGameType(
          modePackId,
          effectiveGameType,
          roomId,
          nextEnabledUnits,
          roomMode,
        ),
      ).spec,
    ];
  } else {
    const enabledUnitsChanged = selection.units !== undefined;
    const legacyPackIds = selection.packs;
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
              mutatorService,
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
        mutatorService,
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
