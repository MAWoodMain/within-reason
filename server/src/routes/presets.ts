import express, { type NextFunction, type Request, type Response } from 'express';

import { PresetStore } from '../catalog/index.js';
import { RoomError } from '../rooms/roomManager.js';

export function registerPresetRoutes({
  app,
  requireAnyAuthenticatedAccess,
  presetStore,
  requireHostAuthPreUpload,
}: {
  app: express.Express;
  requireAnyAuthenticatedAccess: (req: Request, res: Response) => boolean;
  presetStore: PresetStore;
  requireHostAuthPreUpload: (req: Request, res: Response, next: NextFunction) => Promise<void>;
}) {
  app.get('/api/presets', async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!requireAnyAuthenticatedAccess(req, res)) {
        return;
      }
      res.json({ presets: presetStore.list() });
    } catch (err) {
      next(err);
    }
  });

  app.post(
    '/api/presets',
    requireHostAuthPreUpload,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const name = req.body?.name;
        const modOptions = req.body?.modOptions;
        if (typeof name !== 'string' || name.trim().length === 0) {
          throw new RoomError('INVALID_PRESET', 'Preset name must be a non-empty string', 400);
        }
        if (!modOptions || typeof modOptions !== 'object' || Array.isArray(modOptions)) {
          throw new RoomError('INVALID_PRESET', 'Preset modOptions must be an object', 400);
        }
        const preset = presetStore.save({
          ...(typeof req.body.id === 'string' ? { id: req.body.id } : {}),
          name,
          ...(typeof req.body.description === 'string'
            ? { description: req.body.description }
            : {}),
          ...(typeof req.body.mapName === 'string' ? { mapName: req.body.mapName } : {}),
          ...(req.body.startPosType !== undefined ? { startPosType: req.body.startPosType } : {}),
          modOptions: modOptions as Record<string, string>,
          ...(Array.isArray(req.body.startBoxes) ? { startBoxes: req.body.startBoxes } : {}),
          ...(Array.isArray(req.body.bots) ? { bots: req.body.bots } : {}),
          ...(Array.isArray(req.body.enabledCustomUnits)
            ? { enabledCustomUnits: req.body.enabledCustomUnits }
            : {}),
          ...(req.body.tierStart !== undefined ? { tierStart: req.body.tierStart } : {}),
        });
        res.status(201).json({ preset });
      } catch (err) {
        next(err);
      }
    },
  );

  app.delete(
    '/api/presets/:id',
    requireHostAuthPreUpload,
    async (req: Request<{ id: string }>, res: Response, next: NextFunction) => {
      try {
        const deleted = presetStore.delete(req.params.id);
        if (!deleted) {
          res.status(404).json({
            error: 'NOT_FOUND',
            message: 'Preset not found or built-in preset cannot be deleted',
          });
          return;
        }
        res.status(200).json({ ok: true });
      } catch (err) {
        next(err);
      }
    },
  );

  app.post(
    '/api/presets/import-chobby',
    requireHostAuthPreUpload,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        let rawObj: unknown;
        if (req.body?.rawJson !== undefined) {
          if (typeof req.body.rawJson === 'string') {
            try {
              rawObj = JSON.parse(req.body.rawJson);
            } catch {
              throw new RoomError('INVALID_JSON', 'rawJson must be valid JSON', 400);
            }
          } else {
            rawObj = req.body.rawJson;
          }
        } else if (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) {
          const copy = { ...(req.body as Record<string, unknown>) };
          delete copy.hostSecret;
          rawObj = copy;
        }

        if (!rawObj || typeof rawObj !== 'object' || Array.isArray(rawObj)) {
          throw new RoomError('INVALID_PRESET', 'Expected Chobby presets JSON object', 400);
        }

        const imported = presetStore.importChobbyPresets(rawObj as Record<string, unknown>);
        res.status(200).json({ imported, count: imported.length });
      } catch (err) {
        next(err);
      }
    },
  );
}
