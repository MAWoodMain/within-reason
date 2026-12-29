import express, { type NextFunction, type Request, type Response } from 'express';

import type { ReplayPreviewData } from '@within-reason/shared';

import { MapMetadataResolver } from '../analyzer/mapMetadata.js';
import { extractPreviewData } from '../analyzer/sdfzParser.js';
import { RoomManager } from '../rooms/roomManager.js';

export function registerPreviewRoutes({
  app,
  resolveRoomMemberAuth,
  sendUnauthorized,
  roomManager,
  previewCache,
  setPreviewCache,
  mapMetadata,
}: {
  app: express.Express;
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
  previewCache: Map<string, ReplayPreviewData>;
  setPreviewCache: (roomId: string, preview: ReplayPreviewData) => void;
  mapMetadata: MapMetadataResolver;
}) {
  app.get(
    '/api/rooms/:id/preview',
    async (req: Request<{ id: string }>, res: Response, next: NextFunction) => {
      try {
        const roomId = req.params.id;
        if (!resolveRoomMemberAuth(req, roomId)) {
          sendUnauthorized(res, 'Valid join token required');
          return;
        }

        const roomState = roomManager.getRoomState(roomId);
        if (roomState.mode === 'custom') {
          res.status(400).json({
            error: 'NOT_RESUME_ROOM',
            code: 'NOT_RESUME_ROOM',
            message: 'Preview data is only available for replay-resume rooms',
          });
          return;
        }

        const cached = previewCache.get(roomId);
        if (cached) {
          setPreviewCache(roomId, cached);
          res.json(cached);
          return;
        }

        const parsedReplay = roomManager.getParsedReplay(roomId);
        const resolvedMap = await mapMetadata
          .resolveMap(parsedReplay.summary.mapName)
          .catch(() => null);

        const preview = extractPreviewData(parsedReplay, {
          widthElmos: resolvedMap?.widthElmos ?? null,
          heightElmos: resolvedMap?.heightElmos ?? null,
          hasMinimapImage: resolvedMap !== null,
        });

        setPreviewCache(roomId, preview);
        res.json(preview);
      } catch (err) {
        next(err);
      }
    },
  );

  app.get(
    '/api/rooms/:id/minimap',
    async (req: Request<{ id: string }>, res: Response, next: NextFunction) => {
      try {
        const roomId = req.params.id;
        if (!resolveRoomMemberAuth(req, roomId)) {
          sendUnauthorized(res, 'Valid join token required');
          return;
        }

        const roomState = roomManager.getRoomState(roomId);
        const mapName =
          roomState.mode === 'custom'
            ? roomState.customLobby?.mapName
            : roomManager.getParsedReplay(roomId).summary.mapName;
        const img = mapName ? await mapMetadata.getMinimapImage(mapName).catch(() => null) : null;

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
    },
  );
}
