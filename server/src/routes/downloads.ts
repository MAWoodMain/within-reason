import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';

import { Accounts } from '../security/accounts.js';

const LAUNCHER_DOWNLOAD_ALLOWLIST = new Set([
  'within-reason-launcher-windows-amd64.exe',
  'within-reason-launcher-linux-amd64',
]);

export function registerDownloadRoutes({
  app,
  hasAnyAuthenticatedDownloadAccess,
  sendUnauthorized,
  accounts,
  launcherDistDir,
}: {
  app: express.Express;
  hasAnyAuthenticatedDownloadAccess: (req: Request) => boolean;
  sendUnauthorized: (
    res: Response,
    message: string,
    statusCode?: number,
    errorCode?: string,
  ) => void;
  accounts: Accounts | undefined;
  launcherDistDir: string;
}) {
  app.get(
    '/downloads/:filename',
    async (req: Request<{ filename: string }>, res: Response, next: NextFunction) => {
      try {
        if (!hasAnyAuthenticatedDownloadAccess(req)) {
          sendUnauthorized(
            res,
            accounts
              ? 'Sign in to download the launcher'
              : 'Sign in as host or join a room to download the launcher',
          );
          return;
        }

        const { filename } = req.params;
        if (!LAUNCHER_DOWNLOAD_ALLOWLIST.has(filename)) {
          res.status(404).json({
            error: 'NOT_FOUND',
            message: 'Requested download is not available',
          });
          return;
        }

        const filePath = path.resolve(launcherDistDir, filename);
        let stat: fs.Stats;
        try {
          stat = await fs.promises.stat(filePath);
        } catch {
          res.status(404).json({
            error: 'NOT_FOUND',
            message: 'Launcher binary has not been built yet',
          });
          return;
        }

        if (!stat.isFile()) {
          res.status(404).json({
            error: 'NOT_FOUND',
            message: 'Launcher binary not found',
          });
          return;
        }

        res.setHeader('Cache-Control', 'private, no-store');
        res.setHeader('Content-Type', 'application/octet-stream');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        res.sendFile(filePath, (err) => {
          if (err && !res.headersSent) {
            next(err);
          }
        });
      } catch (err) {
        next(err);
      }
    },
  );

  app.use('/downloads', (_req, res) => {
    res.status(404).json({
      error: 'NOT_FOUND',
      message: 'Requested download is not available',
    });
  });
}
