import { atlasMedia } from '../catalog/atlasMedia.js';
import fs from 'node:fs';
import express, { type NextFunction, type Request, type Response } from 'express';

import { CUSTOM_GAME_MODES, isCustomGameMode } from '@within-reason/shared';
import type { CustomGameMode, TierStartConfig } from '@within-reason/shared';

import { MapMetadataResolver } from '../analyzer/mapMetadata.js';
import { MapCatalogService, MapStatsStore, ModOptionsCatalogService } from '../catalog/index.js';
import { type BuiltMutatorArchive, MutatorService } from '../mutators/index.js';
import { MODE_PACK_IDS } from '../mutators/modePacks.js';
import { managedMapForMatch, readManagedMap } from '../orchestrator/matchRunner.js';
import { RoomManager } from '../rooms/roomManager.js';

export function registerCatalogRoutes({
  modOptionsCatalogService,
  app,
  requireAnyAuthenticatedAccess,
  mapCatalogService,
  mapStatsStore,
  mutatorService,
  resolveRoomMemberAuth,
  sendUnauthorized,
  roomManager,
  resolveStandardCustomMutators,
  mapMetadata,
}: {
  modOptionsCatalogService: ModOptionsCatalogService;
  app: express.Express;
  requireAnyAuthenticatedAccess: (req: Request, res: Response) => boolean;
  mapCatalogService: MapCatalogService;
  mapStatsStore: MapStatsStore;
  mutatorService: MutatorService;
  resolveRoomMemberAuth: (
    req: Request,
    roomId: string,
  ) => {
    token: string;
    memberId: string;
    isHost: boolean;
    isEditor: boolean;
    displayName: string;
    expiresAt: number;
    sessionId: string | null;
  } | null;
  sendUnauthorized: (
    res: Response,
    message: string,
    statusCode?: number,
    errorCode?: string,
  ) => void;
  roomManager: RoomManager;
  resolveStandardCustomMutators: (
    roomId: string,
    baseGameType: string,
    enabledUnits: readonly string[] | undefined,
    tierStart: TierStartConfig | undefined,
  ) => BuiltMutatorArchive | null;
  mapMetadata: MapMetadataResolver;
}) {
  const serveAtlasMedia = atlasMedia(modOptionsCatalogService);
  app.get('/api/atlas/*asset', async (req, res) => {
    if (!requireAnyAuthenticatedAccess(req, res)) return;
    await serveAtlasMedia(req, res, req.params.asset.join('/'));
  });

  app.get('/api/catalog/maps', async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!requireAnyAuthenticatedAccess(req, res)) {
        return;
      }
      const catalogResult = await mapCatalogService.getMaps();
      const maps = catalogResult.maps.map((entry) => {
        const stat = mapStatsStore.getStat(entry.springName);
        return {
          ...entry,
          playCount: stat?.playCount ?? 0,
          lastPlayedAt: stat?.lastPlayedAt ?? null,
        };
      });
      res.json({
        ...catalogResult,
        maps,
      });
    } catch (err) {
      next(err);
    }
  });

  const parseOptionalGameModeQuery = (raw: unknown): CustomGameMode | undefined | 'invalid' => {
    if (raw === undefined || raw === null || raw === '') {
      return undefined;
    }
    if (typeof raw !== 'string') {
      return 'invalid';
    }
    const normalized = raw.trim().toLowerCase();
    if (!normalized) {
      return undefined;
    }
    if (isCustomGameMode(normalized)) {
      return normalized;
    }
    return 'invalid';
  };

  app.get('/api/catalog/mutators', async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!requireAnyAuthenticatedAccess(req, res)) {
        return;
      }
      const mode = parseOptionalGameModeQuery(req.query.mode);
      if (mode === 'invalid') {
        res.status(400).json({
          error: 'INVALID_GAME_MODE',
          message: `mode query parameter must be one of ${CUSTOM_GAME_MODES.join(', ')}`,
        });
        return;
      }
      res.json({
        units: mutatorService.listUnits(mode),
        mutators: mutatorService.listCatalog(),
      });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/catalog/custom-units', async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!requireAnyAuthenticatedAccess(req, res)) {
        return;
      }
      const mode = parseOptionalGameModeQuery(req.query.mode);
      if (mode === 'invalid') {
        res.status(400).json({
          error: 'INVALID_GAME_MODE',
          message: `mode query parameter must be one of ${CUSTOM_GAME_MODES.join(', ')}`,
        });
        return;
      }
      res.json({
        units: mutatorService.listUnits(mode),
      });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/rooms/:id/maps/:file', (req, res) => {
    const { id, file } = req.params;
    if (!resolveRoomMemberAuth(req, id)) {
      sendUnauthorized(res, 'Valid room token required to download map');
      return;
    }
    const lobby = roomManager.getRoomState(id).customLobby;
    const map =
      lobby && managedMapForMatch(lobby.gameMode, lobby.mapName, lobby.modOptions.lt_mission);
    if (!map || file !== map.fileName) {
      res.status(404).json({ error: 'MAP_NOT_FOUND', message: 'Map is not active in this room' });
      return;
    }
    res.set('Cache-Control', 'private, no-store');
    res.type('application/octet-stream').send(readManagedMap(map));
  });

  app.get(
    '/api/rooms/:id/mutators/:mutatorFile',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const roomId = String(req.params.id ?? '');
        const rawFile = String(req.params.mutatorFile ?? '');
        if (!resolveRoomMemberAuth(req, roomId)) {
          sendUnauthorized(res, 'Valid room token required to download mutator archive');
          return;
        }

        if (
          !rawFile.endsWith('.sdz') ||
          rawFile.includes('/') ||
          rawFile.includes('\\') ||
          rawFile.includes('..') ||
          rawFile.includes('\0')
        ) {
          res.status(400).json({
            error: 'INVALID_MUTATOR',
            message: 'Invalid mutator archive name',
          });
          return;
        }

        const mutatorId = rawFile.slice(0, -4);
        const state = roomManager.getRoomState(roomId);
        const custom = state.customLobby;
        const active = custom?.mutators?.find((m) => m.id === mutatorId);
        if (!custom || !active) {
          res.status(404).json({
            error: 'MUTATOR_NOT_FOUND',
            message: 'Requested mutator is not active on this room',
          });
          return;
        }

        const roomGameMode: CustomGameMode = custom.gameMode ?? 'standard';
        const modePackId = MODE_PACK_IDS[roomGameMode];

        // Active games always serve the exact artifact mounted by the dedicated server.
        const pinned = mutatorService.getPinnedArchive(roomId, active.id);
        const cached = pinned ?? mutatorService.getCachedArchiveById(active.id, roomId);
        const built =
          cached?.spec.sha256 === active.sha256
            ? cached
            : modePackId &&
                mutatorService.hasModePack(modePackId) &&
                (active.id === modePackId || active.id.startsWith(`${modePackId}-plus-`))
              ? mutatorService.buildModeArchiveForGameType(
                  modePackId,
                  custom.gameType,
                  roomId,
                  custom.enabledCustomUnits,
                  roomGameMode,
                )
              : roomGameMode === 'standard' &&
                  (active.id.startsWith('custom-std-') || active.id.startsWith('custom-units-'))
                ? resolveStandardCustomMutators(
                    roomId,
                    custom.gameType,
                    custom.enabledCustomUnits,
                    custom.tierStart,
                  )
                : custom.enabledCustomUnits &&
                    custom.enabledCustomUnits.length > 0 &&
                    active.id.startsWith('custom-units-')
                  ? mutatorService.buildComposedUnitsForGameType(
                      custom.enabledCustomUnits,
                      custom.gameType,
                      roomId,
                      roomGameMode,
                    )
                  : mutatorService.buildPackForGameType(
                      active.id,
                      custom.gameType,
                      roomId,
                      roomGameMode,
                    );
        if (!built) {
          res.status(404).json({
            error: 'MUTATOR_NOT_FOUND',
            message: 'Requested mutator is not active on this room',
          });
          return;
        }

        if (built.spec.sha256 !== active.sha256) {
          res.status(409).json({
            error: 'MUTATOR_CHANGED',
            message: 'The lobby assets changed. Start the match to refresh the download.',
          });
          return;
        }
        res.setHeader('Cache-Control', 'private, no-store');
        res.setHeader('Content-Type', 'application/octet-stream');
        res.setHeader('Content-Disposition', `attachment; filename="${built.spec.fileName}"`);

        // Open the file synchronously so another archive build can't evict it before it is opened.
        const fd = fs.openSync(built.archivePath, 'r');
        const source = fs.createReadStream(built.archivePath, { fd });
        res.on('close', () => source.destroy());
        source.on('error', (err) => (res.headersSent ? res.destroy(err) : next(err)));
        res.setHeader('Content-Length', String(fs.fstatSync(fd).size));
        source.pipe(res);
      } catch (err) {
        next(err);
      }
    },
  );

  const terrainLookup = {
    findFileName: async (name: string) => (await mapCatalogService.findMap(name))?.fileName,
  };
  app.get(['/api/catalog/map-terrain', '/api/catalog/heightmap'], async (req, res) => {
    if (!requireAnyAuthenticatedAccess(req, res)) return;
    const name = typeof req.query.map === 'string' ? req.query.map.trim() : '';
    if (!name) {
      res.status(400).json({ error: 'INVALID_MAP', message: 'Missing map query parameter' });
      return;
    }
    if (/\/heightmap\/?$/i.test(req.path)) {
      const image = await mapMetadata.getHeightmapImage(name, terrainLookup);
      if (!image) {
        res
          .status(404)
          .json({ error: 'HEIGHTMAP_UNAVAILABLE', message: 'Heightmap unavailable for this map' });
        return;
      }
      res.type('image/png').set('Cache-Control', 'private, max-age=3600').send(image);
      return;
    }
    const gameType = typeof req.query.gameType === 'string' ? req.query.gameType.trim() : undefined;
    const details = await mapMetadata.getMapTerrainDetails(name, terrainLookup);
    res.json({
      ...details,
      defaultLava: modOptionsCatalogService.getMapDefaultLavaConfig(name, gameType),
    });
  });

  app.get('/api/catalog/minimap', async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!requireAnyAuthenticatedAccess(req, res)) {
        return;
      }
      const mapName = typeof req.query.map === 'string' ? req.query.map.trim() : '';
      if (!mapName) {
        res.status(400).json({
          error: 'INVALID_MAP',
          message: 'Missing map query parameter',
        });
        return;
      }
      const img = await mapMetadata.getMinimapImage(mapName, terrainLookup).catch(() => null);
      if (!img) {
        res.status(404).json({
          error: 'MINIMAP_UNAVAILABLE',
          message: 'Minimap image is not available for this map',
        });
        return;
      }
      res.setHeader('Content-Type', 'image/jpeg');
      res.setHeader('Cache-Control', 'private, max-age=3600');
      res.send(img);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/catalog/modoptions', async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!requireAnyAuthenticatedAccess(req, res)) {
        return;
      }
      const gameType = typeof req.query.gameType === 'string' ? req.query.gameType : undefined;
      res.json(modOptionsCatalogService.getCatalog(gameType));
    } catch (err) {
      next(err);
    }
  });
}
