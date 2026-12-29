import express, { type NextFunction, type Request, type Response } from 'express';

import {
  campaignAllows,
  campaignForMode,
  CUSTOM_GAME_MODES,
  isCustomGameMode,
  RTD_MAP_NAME,
  tdMapForLayout,
} from '@within-reason/shared';
import type { CustomGameMode, RoomState, TierStartConfig } from '@within-reason/shared';

import { UserMetricsService } from '../metrics/userMetricsService.js';
import { Accounts, AccountError } from '../security/accounts.js';
import { MapCatalogService, ModOptionsCatalogService } from '../catalog/index.js';
import { type BuiltMutatorArchive, MutatorService } from '../mutators/index.js';
import { MODE_PACK_IDS } from '../mutators/modePacks.js';
import {
  GLASSWAKE_MAP_NAME,
  lastTollMap,
  MOBA_MAP_NAME,
  RoomError,
  RoomManager,
} from '../rooms/roomManager.js';
import { BrowserSessionStore } from '../security/browserSessionStore.js';
import { SessionCookieSigner } from '../security/sessionCookie.js';

import { withSkyfairUnits } from '../mutators/roomArchives.js';

export function registerCustomRoomRoutes({
  accounts,
  mutatorService,
  modOptionsCatalogService,
  mapCatalogService,
  roomManager,
  verifiedHostName,
  hostPort,
  maxAIsPerWorker,
  resolveStandardCustomMutators,
  sessionSigner,
  stateForMember,
  clearLegacyRoomCookieIfPresent,
  browserSessionStore,
  metrics,
  recordLobby,
  app,
  requireHostAuthPreUpload,
}: {
  accounts: Accounts | undefined;
  mutatorService: MutatorService;
  modOptionsCatalogService: ModOptionsCatalogService;
  mapCatalogService: MapCatalogService;
  roomManager: RoomManager;
  verifiedHostName: (req: Request, legacyName?: string) => string | undefined;
  hostPort: number;
  maxAIsPerWorker: number;
  resolveStandardCustomMutators: (
    roomId: string,
    baseGameType: string,
    enabledUnits: readonly string[] | undefined,
    tierStart: TierStartConfig | undefined,
  ) => BuiltMutatorArchive | null;
  sessionSigner: SessionCookieSigner;
  stateForMember: (state: RoomState, memberId: string) => RoomState;
  clearLegacyRoomCookieIfPresent: (req: Request, res: Response) => void;
  browserSessionStore: BrowserSessionStore;
  metrics: UserMetricsService | undefined;
  recordLobby: (state: RoomState, memberId: string, sessionId: string) => void;
  app: express.Express;
  requireHostAuthPreUpload: (req: Request, res: Response, next: NextFunction) => Promise<void>;
}) {
  const handleCreateCustomRoom = async (req: Request, res: Response): Promise<void> => {
    const rawPasscode = req.body?.passcode;
    if (rawPasscode !== undefined && typeof rawPasscode !== 'string') {
      throw new RoomError('INVALID_PASSCODE', 'Room passcode must be a string', 400);
    }
    const passcode = rawPasscode ?? '';

    const hostName = typeof req.body?.hostName === 'string' ? req.body.hostName : undefined;

    let gameMode: CustomGameMode = 'standard';
    if (req.body?.gameMode !== undefined) {
      if (!isCustomGameMode(req.body.gameMode)) {
        throw new RoomError(
          'INVALID_CUSTOM_CONFIG',
          `gameMode must be one of ${CUSTOM_GAME_MODES.join(', ')}`,
          400,
        );
      }
      gameMode = req.body.gameMode;
    }
    const campaign = campaignForMode(gameMode);
    if (accounts && campaign) {
      const owner = accounts.current(req);
      if (!owner) throw new AccountError(401, 'Sign in to host a campaign.');
      const mission = req.body?.modOptions?.[campaign.missionOption] ?? campaign.missions[0];
      if (!campaignAllows(campaign, accounts.campaignCompleted(owner.id, campaign), mission)) {
        throw new RoomError(
          'CAMPAIGN_MISSION_LOCKED',
          'Complete the previous mission to unlock this one.',
          403,
        );
      }
    }
    const isStandardMode = gameMode === 'standard';
    const modePackId = MODE_PACK_IDS[gameMode];
    const hasModePack = modePackId !== null && mutatorService.hasModePack(modePackId);
    if (gameMode === 'siege' && !hasModePack) {
      throw new RoomError('INVALID_MUTATOR', 'Hell Raptors mode pack is unavailable', 400);
    }
    if (gameMode === 'scav' && !hasModePack) {
      throw new RoomError('INVALID_MUTATOR', 'Scavenger Siege is unavailable on this server', 503);
    }

    if (gameMode === 'rtd' || gameMode === 'glasswake' || gameMode === 'lasttoll') {
      const label =
        gameMode === 'lasttoll'
          ? 'Last Toll'
          : gameMode === 'rtd'
            ? 'Reverse Tower Defense'
            : 'Glasswake';
      if (!hasModePack) {
        throw new RoomError('INVALID_MUTATOR', `The ${label} pack is unavailable`, 400);
      }
      if (
        req.body.mutators !== undefined &&
        !(Array.isArray(req.body.mutators) && !req.body.mutators.length)
      ) {
        throw new RoomError('INVALID_MUTATOR', `${label} uses a fixed roster`, 400);
      }
    }

    const defaults = modOptionsCatalogService.resolveDefaultGameAndEngine();
    const engineVersion =
      typeof req.body?.engineVersion === 'string' && req.body.engineVersion.trim()
        ? req.body.engineVersion.trim()
        : defaults.engineVersion;
    const gameType =
      typeof req.body?.gameType === 'string' && req.body.gameType.trim()
        ? req.body.gameType.trim()
        : defaults.gameType;
    const mapName =
      gameMode === 'moba'
        ? MOBA_MAP_NAME
        : gameMode === 'td'
          ? req.body?.modOptions?.td_variant === 'versus'
            ? (req.body?.mapName ?? tdMapForLayout('versus').name)
            : tdMapForLayout(req.body?.modOptions?.td_layout).name
          : typeof req.body?.mapName === 'string' && req.body.mapName.trim()
            ? req.body.mapName.trim()
            : gameMode === 'rtd'
              ? RTD_MAP_NAME
              : gameMode === 'lasttoll'
                ? lastTollMap(req.body?.modOptions?.lt_mission).name
                : gameMode === 'siege'
                  ? 'Full Metal Plate 1.7'
                  : gameMode === 'glasswake'
                    ? GLASSWAKE_MAP_NAME
                    : 'Supreme Isthmus v2.1';

    let pendingEnabledUnits: string[] | undefined;
    let pendingPackIds: string[] | undefined;
    if (req.body?.enabledCustomUnits !== undefined) {
      if (!Array.isArray(req.body.enabledCustomUnits)) {
        throw new RoomError(
          'INVALID_CUSTOM_CONFIG',
          'enabledCustomUnits must be an array of unit IDs',
          400,
        );
      }
      pendingEnabledUnits = Array.from(
        new Set(
          req.body.enabledCustomUnits
            .filter((id: unknown): id is string => typeof id === 'string')
            .map((id: string) => id.trim())
            .filter((id: string) => id.length > 0),
        ),
      );
      if (hasModePack && modePackId) {
        try {
          if (pendingEnabledUnits.length > 0) {
            pendingEnabledUnits = mutatorService.validateUnitIds(pendingEnabledUnits, gameMode);
          }
          mutatorService.buildModeArchiveForGameType(
            modePackId,
            gameType,
            'pending',
            pendingEnabledUnits,
            gameMode,
          );
        } catch (err) {
          throw new RoomError(
            'INVALID_MUTATOR',
            err instanceof Error ? err.message : String(err),
            400,
          );
        }
      } else if (pendingEnabledUnits.length > 0) {
        try {
          pendingEnabledUnits = mutatorService.validateUnitIds(pendingEnabledUnits, gameMode);
        } catch (err) {
          throw new RoomError(
            'INVALID_MUTATOR',
            err instanceof Error ? err.message : String(err),
            400,
          );
        }
      }
    } else if (req.body?.mutatorIds !== undefined) {
      if (!Array.isArray(req.body.mutatorIds)) {
        throw new RoomError(
          'INVALID_CUSTOM_CONFIG',
          'mutatorIds must be an array of pack IDs',
          400,
        );
      }
      pendingPackIds = Array.from(
        new Set(
          req.body.mutatorIds
            .filter((id: unknown): id is string => typeof id === 'string')
            .map((id: string) => id.trim())
            .filter((id: string) => id.length > 0),
        ),
      );
      if (hasModePack && modePackId) {
        try {
          const unitPackIds = pendingPackIds.filter((id) => id !== modePackId);
          pendingEnabledUnits =
            unitPackIds.length > 0 ? mutatorService.resolveUnitIdsForPacks(unitPackIds) : [];
          mutatorService.buildModeArchiveForGameType(
            modePackId,
            gameType,
            'pending',
            pendingEnabledUnits,
            gameMode,
          );
        } catch (err) {
          throw new RoomError(
            'INVALID_MUTATOR',
            err instanceof Error ? err.message : String(err),
            400,
          );
        }
      } else if (pendingPackIds.length > 0) {
        try {
          for (const packId of pendingPackIds) {
            mutatorService.buildPackForGameType(packId, gameType, 'pending', gameMode);
          }
          pendingEnabledUnits = mutatorService.resolveUnitIdsForPacks(pendingPackIds);
        } catch (err) {
          throw new RoomError(
            'INVALID_MUTATOR',
            err instanceof Error ? err.message : String(err),
            400,
          );
        }
      }
    } else if (hasModePack && modePackId) {
      try {
        mutatorService.buildModeArchiveForGameType(
          modePackId,
          gameType,
          'pending',
          undefined,
          gameMode,
        );
      } catch (err) {
        throw new RoomError(
          'INVALID_MUTATOR',
          err instanceof Error ? err.message : String(err),
          400,
        );
      }
    }

    let initialAllyTeams = req.body?.allyTeams;
    let initialStartBoxPresetIndex = req.body?.startBoxPresetIndex;
    let initialStartBoxesSetEncoded: string | undefined =
      typeof req.body?.startBoxesSetEncoded === 'string'
        ? req.body.startBoxesSetEncoded
        : undefined;

    if (
      isStandardMode &&
      initialAllyTeams === undefined &&
      initialStartBoxesSetEncoded === undefined
    ) {
      let seededFromCatalog = false;
      try {
        const mapEntry = await mapCatalogService.findMap(mapName);
        if (mapEntry && mapEntry.startboxesSets.length > 0) {
          const exactIdx = mapEntry.startboxesSets.findIndex((s) => s.startboxes.length === 2);
          const gteIdx = mapEntry.startboxesSets.findIndex((s) => s.startboxes.length >= 2);
          const bestIdx = exactIdx >= 0 ? exactIdx : gteIdx >= 0 ? gteIdx : 0;
          const bestSet = mapEntry.startboxesSets[bestIdx];
          if (bestSet && bestSet.startboxes.length > 0) {
            initialAllyTeams = bestSet.startboxes.map((box, idx) => ({
              allyTeamId: idx,
              name: `Team ${idx + 1}`,
              startBox: { ...box.rect },
            }));
            if (initialStartBoxPresetIndex === undefined) {
              initialStartBoxPresetIndex = bestIdx;
            }
            if (mapEntry.teiserverStartboxesEncoded) {
              initialStartBoxesSetEncoded = mapEntry.teiserverStartboxesEncoded;
            }
            seededFromCatalog = true;
          }
        }
      } catch {
        // Offline / catalog lookup failure falls back gracefully to default boxes
      }
      if (!seededFromCatalog && initialStartBoxPresetIndex === undefined) {
        initialStartBoxPresetIndex = null;
      }
    }

    if (gameMode === 'td') {
      const ids = withSkyfairUnits(pendingEnabledUnits ?? [], req.body?.modOptions ?? {});
      if (ids.length > (pendingEnabledUnits?.length ?? 0)) {
        try {
          pendingEnabledUnits = mutatorService.validateUnitIds(ids, 'td');
        } catch (err) {
          throw new RoomError('INVALID_MUTATOR', String(err), 400);
        }
      }
    }
    const created = roomManager.createCustomRoom({
      passcode,
      hostName: verifiedHostName(req, hostName),
      hostPort,
      maxAIsPerWorker,
      title: typeof req.body?.title === 'string' ? req.body.title : undefined,
      engineVersion,
      gameType,
      gameMode,
      mapName,
      mapFileName: typeof req.body?.mapFileName === 'string' ? req.body.mapFileName : undefined,
      startPosType: req.body?.startPosType,
      isFfa: req.body?.isFfa,
      allyTeams: initialAllyTeams,
      startBoxPresetIndex: initialStartBoxPresetIndex,
      startBoxesSetEncoded: initialStartBoxesSetEncoded,
      modOptions: req.body?.modOptions,
      mapOptions: req.body?.mapOptions,
      presetName: typeof req.body?.presetName === 'string' ? req.body.presetName : undefined,
      mutators:
        gameMode !== 'siege' && Array.isArray(req.body?.mutators) ? req.body.mutators : undefined,
      ...(pendingEnabledUnits !== undefined ? { enabledCustomUnits: pendingEnabledUnits } : {}),
      ...(req.body?.tierStart !== undefined ? { tierStart: req.body.tierStart } : {}),
      ...(req.body?.bots !== undefined ? { initialBots: req.body.bots } : {}),
    });

    // Finalize the room synchronously. On failure, remove every binding before
    // another request can observe the failed lobby.
    try {
      if (hasModePack && modePackId) {
        const built = mutatorService.buildModeArchiveForGameType(
          modePackId,
          gameType,
          created.roomId,
          pendingEnabledUnits,
          gameMode,
        );
        created.state = roomManager.updateCustomConfig(created.roomId, created.memberId, {
          mutators: [built.spec],
          ...(pendingEnabledUnits !== undefined && pendingEnabledUnits.length > 0
            ? { enabledCustomUnits: pendingEnabledUnits }
            : {}),
        });
      } else if (
        pendingPackIds &&
        pendingPackIds.length > 0 &&
        !created.state.customLobby?.tierStart
      ) {
        const stampedMutators = pendingPackIds.map(
          (packId) =>
            mutatorService.buildPackForGameType(packId, gameType, created.roomId, gameMode).spec,
        );
        created.state = roomManager.updateCustomConfig(created.roomId, created.memberId, {
          mutators: stampedMutators,
          ...(pendingEnabledUnits !== undefined ? { enabledCustomUnits: pendingEnabledUnits } : {}),
        });
      } else if (isStandardMode) {
        const built = resolveStandardCustomMutators(
          created.roomId,
          gameType,
          created.state.customLobby?.enabledCustomUnits,
          created.state.customLobby?.tierStart,
        );
        if (built) {
          created.state = roomManager.updateCustomConfig(created.roomId, created.memberId, {
            mutators: [built.spec],
            ...(created.state.customLobby?.enabledCustomUnits
              ? {
                  enabledCustomUnits: created.state.customLobby.enabledCustomUnits,
                }
              : {}),
          });
        }
      } else if (pendingEnabledUnits && pendingEnabledUnits.length > 0) {
        const built = mutatorService.buildComposedUnitsForGameType(
          pendingEnabledUnits,
          gameType,
          created.roomId,
          gameMode,
        );
        created.state = roomManager.updateCustomConfig(created.roomId, created.memberId, {
          mutators: [built.spec],
          enabledCustomUnits: pendingEnabledUnits,
        });
      }

      if (!accounts) sessionSigner.setHostCookie(req, res);
      accounts?.bind(req, created.roomId, created.memberId);
      if (accounts && campaign) {
        created.state = stateForMember(roomManager.getRoomState(created.roomId), created.memberId);
      }
      clearLegacyRoomCookieIfPresent(req, res);
      const sessionId = sessionSigner.ensureBrowserSessionId(req, res, browserSessionStore);
      accounts?.trackBrowser(req, metrics?.hash(sessionId));
      const hostAuth = roomManager.authenticateMember(created.roomId, created.hostToken);
      browserSessionStore.setMembership(
        sessionId,
        created.roomId,
        created.memberId,
        created.hostToken,
        hostAuth?.expiresAt,
      );
      recordLobby(created.state, created.memberId, sessionId);
    } catch (error) {
      roomManager.deleteRoom(created.roomId);
      browserSessionStore.revokeRoom(created.roomId);
      accounts?.unbind(created.roomId);
      throw error;
    }
    res.status(201).json(created);
  };

  app.post(
    '/api/rooms/custom',
    requireHostAuthPreUpload,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        await handleCreateCustomRoom(req, res);
      } catch (err) {
        next(err);
      }
    },
  );

  return handleCreateCustomRoom;
}
