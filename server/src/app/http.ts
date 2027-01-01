import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type RequestHandler, type Response } from 'express';
import multer, { MulterError } from 'multer';

import { InvalidReplayError } from '../analyzer/sdfzParser.js';
import { RoomError } from '../rooms/roomManager.js';
import { AccountError, type Accounts } from '../security/accounts.js';
import { PrivacyError } from '../security/privacy.js';
import { UrlGuardError } from '../security/urlGuard.js';

export function createHttpApp(
  trustProxy: boolean | number,
  accounts: Accounts | undefined,
  maintenance: RequestHandler,
) {
  const app = express();
  app.disable('x-powered-by');
  if (trustProxy !== false) {
    app.set('trust proxy', trustProxy);
  }

  // Security headers on all responses
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader(
      'Content-Security-Policy',
      [
        "default-src 'self'",
        "script-src 'self'",
        "style-src 'self'",
        "font-src 'self'",
        "img-src 'self' data: blob: https://maps-metadata.beyondallreason.dev https://api.bar-rts.com",
        "connect-src 'self' ws: wss:",
        "frame-ancestors 'none'",
        "base-uri 'self'",
        "form-action 'self'",
      ].join('; '),
    );
    next();
  });

  if (accounts) {
    app.use('/api', (req, res, next) => {
      const site = req.headers['sec-fetch-site'];
      if (site && site !== 'same-origin' && !['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
        res.status(403).json({ message: 'Use this site to make changes.' });
        return;
      }
      next();
    });
  }
  app.use(maintenance);

  const defaultJsonParser = express.json({ limit: '1mb' });
  const largePresetJsonParser = express.json({ limit: '10mb' });
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.path === '/api/presets' || req.path === '/api/presets/import-chobby') {
      largePresetJsonParser(req, res, next);
      return;
    }
    defaultJsonParser(req, res, next);
  });

  if (accounts) {
    app.use(['/api/rooms', '/api/presets'], (req, _res, next) => {
      if (
        ['GET', 'HEAD', 'OPTIONS'].includes(req.method) ||
        /^\/api\/rooms\/[^/]+\/leave\/?$/i.test(req.originalUrl.split('?')[0]!)
      )
        return next();
      const user = accounts.current(req);
      if (user && accounts.privacy.required(user.id)) {
        return next(new AccountError(428, 'Please acknowledge the updated privacy policy.'));
      }
      next();
    });
  }

  return app;
}

export function createReplayUpload(maxUploadBytes: number) {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: maxUploadBytes,
      files: 1,
    },
  });

  const maybeMulter = (req: Request, res: Response, next: NextFunction): void => {
    if (req.is('multipart/form-data')) {
      upload.fields([
        { name: 'replay', maxCount: 1 },
        { name: 'file', maxCount: 1 },
      ])(req, res, (err) => {
        if (err) {
          next(err);
          return;
        }
        next();
      });
      return;
    }
    next();
  };

  return maybeMulter;
}

function resolveDefaultStaticDir(): string | null {
  const candidates = [
    path.resolve(import.meta.dirname, '../../../web/dist'),
    path.resolve(import.meta.dirname, '../../../../web/dist'),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'index.html'))) {
      return dir;
    }
  }
  return null;
}

// Register only after API handlers so the SPA fallback and error middleware run last.
export function registerHttpFallbacks(app: express.Express, configuredDir?: string): void {
  const staticDir = configuredDir ?? resolveDefaultStaticDir();
  if (staticDir && fs.existsSync(staticDir)) {
    // The signed update feed and full desktop installers are public. The lightweight helper
    // remains on its separate authenticated /downloads route.
    app.use(
      '/desktop',
      express.static(path.join(staticDir, 'desktop'), {
        index: false,
        redirect: false,
        setHeaders(res, file) {
          if (path.basename(file) === 'update.json') {
            res.type('application/json').set('Cache-Control', 'no-store');
            return;
          }
          res.attachment(path.basename(file)).type('application/octet-stream');
        },
      }),
      (_req, res) => {
        res.sendStatus(404);
      },
    );
    app.use(express.static(staticDir));
    app.get('/{*splat}', (req: Request, res: Response, next: NextFunction) => {
      if (
        req.path.startsWith('/api/') ||
        req.path.startsWith('/ws') ||
        req.path === '/downloads' ||
        req.path.startsWith('/downloads/')
      ) {
        next();
        return;
      }
      const indexFile = path.join(staticDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        // Keep hidden parent directories of a worktree outside the URL path.
        res.sendFile('index.html', { root: staticDir });
        return;
      }
      next();
    });
  }

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if ((err as { errcode?: number } | null)?.errcode === 5) {
      res.status(503).json({ error: 'STORAGE_BUSY', message: 'Server busy. Refresh before trying again.' });
      return;
    }
    if (err instanceof AccountError || err instanceof PrivacyError) {
      res.status(err.status).json({ message: err.message });
      return;
    }
    if (err instanceof MulterError) {
      const status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
      res.status(status).json({ error: err.code, message: err.message });
      return;
    }
    if (err instanceof RoomError) {
      res.status(err.statusCode).json({ error: err.code, message: err.message });
      return;
    }
    if (err instanceof UrlGuardError) {
      res.status(err.statusCode).json({ error: err.code, message: err.message });
      return;
    }
    if (err instanceof InvalidReplayError) {
      res.status(400).json({ error: err.code, message: err.message });
      return;
    }
    if (
      typeof err === 'object' &&
      err !== null &&
      ((err as { status?: unknown }).status === 413 ||
        (err as { type?: unknown }).type === 'entity.too.large')
    ) {
      res.status(413).json({
        error: 'PAYLOAD_TOO_LARGE',
        message: err instanceof Error ? err.message : 'Request payload exceeds size limit',
      });
      return;
    }
    if (
      err instanceof SyntaxError &&
      'status' in err &&
      (err as { status?: number }).status === 400
    ) {
      res.status(400).json({
        error: 'INVALID_JSON',
        message: 'Malformed JSON request body',
      });
      return;
    }
    const message = err instanceof Error ? err.message : 'Internal server error';
    res.status(500).json({ error: 'INTERNAL_ERROR', message });
  });
}
