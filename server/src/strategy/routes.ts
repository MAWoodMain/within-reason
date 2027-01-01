import type { MapCache } from '../orchestrator/mapCache.js';
import express, { type Request, type RequestHandler, type Response } from 'express';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGunzip } from 'node:zlib';
import type { StrategyAnalysis, StrategyQuery } from '@within-reason/shared';
import { timingSafeEqualStrings } from '../rooms/roomManager.js';
import type { MapMetadataResolver } from '../analyzer/mapMetadata.js';
import { timeline } from './timeline.js';
import { analyzePadl, AnalysisError } from './analyze.js';
import { replayService, type ServiceEnvironment } from './service.js';
import { StrategyStore, StrategyStoreError } from './store.js';

function authorize(secret: string): RequestHandler {
  return (req, res, next) => {
    if (!secret || !timingSafeEqualStrings(req.get('authorization') ?? '', 'Bearer ' + secret)) {
      res.status(401).json({ message: 'A dedicated strategy library credential is required.' });
      return;
    }
    next();
  };
}

function filters(req: Request, paged = true): StrategyQuery {
  const values: StrategyQuery = {};
  for (const [key, value] of Object.entries(req.query)) {
    if (typeof value === 'string') {
      if (key === 'strategy' || key === 'q' || key === 'map') {
        values[key] = value;
        continue;
      }
      if (paged && (key === 'limit' || key === 'offset') && /^\d+$/.test(value)) {
        values[key] = Number(value);
        continue;
      }
    }
    throw new StrategyStoreError(400, 'Invalid strategy filter.');
  }
  return values;
}

// Decode bounded chunks, including concatenated gzip members from the study.
// Never persist the source stream, scripts, command payloads or chat.
async function* lines(req: Request, worker = false): AsyncGenerator<string> {
  const encoding = req.get('content-encoding') ?? 'identity';
  if (worker ? !req.is('application/octet-stream') || encoding !== 'gzip'
    : !req.is('application/x-ndjson') || !['gzip', 'identity'].includes(encoding)) {
    throw new StrategyStoreError(415, 'Expected plain or gzipped PADL JSONL.');
  }
  const maxBytes = (worker ? 17 : 256) * 1024 * 1024;
  async function* bytes() {
    let wire = 0;
    for await (const chunk of req.iterator({ destroyOnReturn: false })) {
      wire += chunk.length;
      if (wire > maxBytes) throw new StrategyStoreError(413, 'Import too large.');
      yield chunk;
    }
  }
  const source = Readable.from(bytes(), { objectMode: false });
  const unzip = encoding === 'gzip' ? createGunzip() : undefined;
  const input = unzip ?? source;
  if (unzip) source.on('error', err => unzip.destroy(err)).pipe(unzip);
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let pending = '';
  let size = 0;
  try {
    for await (const chunk of input) {
      size += chunk.length;
      if (size > maxBytes) throw new StrategyStoreError(413, 'Expanded import too large.');
      const parts = (pending + decoder.decode(chunk, { stream: true })).split('\n');
      pending = parts.pop()!;
      if (pending.length > 512 * 1024) throw new StrategyStoreError(413, 'Record too large.');
      for (const line of parts) {
        if (line.length > 512 * 1024) throw new StrategyStoreError(413, 'Record too large.');
        yield line;
      }
    }
    pending += decoder.decode();
    if (pending) yield pending;
  } catch (err) {
    if (err instanceof StrategyStoreError) throw err;
    throw new StrategyStoreError(400, 'Invalid replay stream.');
  } finally {
    source.destroy();
  }
}

function found(res: Response, value: unknown) {
  if (value == null) res.status(404).json({ message: 'No matching entry.' });
  else res.json(value);
}

export function registerStrategyRoutes(app: express.Express, store: StrategyStore,
  credentials: { strategyToken: string; replayImportToken: string }, mapMetadata: MapMetadataResolver, env: ServiceEnvironment, mapCache: MapCache) {
  const router = express.Router();
  const agent = authorize(credentials.strategyToken);
  let importing = false;
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  router.get('/maps', (_req, res) => res.json(store.maps()));
  router.get('/games', (req, res) => res.json(store.games(filters(req))));
  router.get('/games/:id', (req, res) => found(res, store.game(req.params.id)));
  router.get('/games/:id/timeline', (req, res) => {
    const game = store.analysis(req.params.id);
    found(res, game && timeline(game));
  });
  // Only resolve reviewed map names from stored evidence. Never accept a URL
  // or expose the authenticated catalogue to anonymous browser sessions.
  const pending = new Map<string, Promise<Buffer | null>>();
  router.get('/games/:id/minimap', async (req, res) => {
    const game = store.game(req.params.id);
    if (!game) return found(res, undefined);
    const name = game.map;
    let image = pending.get(name);
    if (!image) {
      image = mapMetadata.getMinimapImage(name, { fallbackFileName: name.toLowerCase().replaceAll(' ', '_') })
        .finally(() => pending.delete(name));
      pending.set(name, image);
    }
    const buffer = await image;
    if (!buffer) return found(res, undefined);
    res.set('Cache-Control', 'public, max-age=3600').type('image/jpeg').send(buffer);
  });
  router.get('/density', (req, res) => {
    const { map, strategy, q } = filters(req, false);
    if (!map || q !== undefined || map.length > 200 || (strategy !== undefined && (!strategy || strategy.length > 100))) {
      throw new StrategyStoreError(400, 'Supply a map and an optional strategy.');
    }
    found(res, store.density(map, strategy));
  });
  router.get('/strategies', (req, res) => res.json(store.strategies(filters(req))));
  router.get('/strategies/:id', (req, res) => found(res, store.strategy(req.params.id)));
  router.get('/analyses/:id', agent, (req, res) => found(res, store.analysis(String(req.params.id))));
  router.post('/strategies', agent, (req, res) => res.json(store.save(req.body)));
  router.get('/export', agent, async (req, res) => {
    const games = store.export(filters(req, false));
    // Validate the query before committing the response headers.
    const iterator = games[Symbol.iterator]();
    const first = iterator.next();
    async function* records() {
      try {
        for (let item = first; !item.done; item = iterator.next()) {
          yield JSON.stringify(item.value) + '\n';
        }
      } finally {
        iterator.return?.();
      }
    }
    res.type('application/x-ndjson');
    await pipeline(Readable.from(records()), res);
  });
  const service = replayService(store, env, !!credentials.replayImportToken, mapCache);
  const importer = authorize(credentials.replayImportToken);
  router.use('/worker', importer, service.worker);
  router.post('/worker/import', async (req, res) => {
    if (importing) throw new StrategyStoreError(409, 'Another replay import is active.');
    importing = true;
    try {
      res.json(await service.importOne(req.get('X-Replay-Lease') ?? '', lines(req, true), req));
    } finally {
      importing = false;
    }
  });
  router.post('/import', importer, async (req, res) => {
    if (importing) throw new StrategyStoreError(409, 'Another replay import is active.');
    importing = true;
    try {
      const batch: StrategyAnalysis[] = [];
      for await (const game of analyzePadl(lines(req))) {
        if (batch.length >= 250) throw new StrategyStoreError(413, 'Maximum 250 games per upload.');
        batch.push(game);
      }
      if (!batch.length || !req.complete) throw new StrategyStoreError(400, 'Incomplete import.');
      res.json(store.importGames(batch));
    } finally {
      importing = false;
    }
  });
  router.use(((err, _req, res, _next) => {
    if (res.headersSent) { res.destroy(); return; }
    if (err instanceof StrategyStoreError) res.status(err.status).json({ message: err.message });
    else if (err instanceof AnalysisError) res.status(400).json({ message: err.message });
    else res.status(500).json({ message: 'Strategy library operation failed.' });
  }) satisfies express.ErrorRequestHandler);
  app.use('/api/strategy-library', router);
  return service.admin;
}
