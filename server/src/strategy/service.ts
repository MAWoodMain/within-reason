import { MapCache } from './mapCache.js';
import { open } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { constants, statfsSync } from 'node:fs';
import { dirname } from 'node:path';
import { setImmediate } from 'node:timers/promises';
import express from 'express';
import type { ReplayCandidate, ReplayServiceStatus, StrategyAnalysis } from '@within-reason/shared';
import type { ServerPool } from '../orchestrator/serverPool.js';
import { AnalysisError, analyzePadl } from './analyze.js';
import { ReplayScheduler } from './scheduler.js';
import { StrategyStoreError, type StrategyStore } from './store.js';

export interface ServiceEnvironment {
  now: () => number;
  serverPool: ServerPool;
  strategyPath: string;
  cacheDir: string;
  onClose: (handler:()=>void)=>void;
  maintenance: () => boolean;
  busy: () => boolean;
}

type Block = ReplayServiceStatus['blocked'];

// No timers, downloads, engine processes or writes on the match start path.
// A reservation that starts and ends between two polls still cancels the job.
function admission(env: ServiceEnvironment) {
  let generation = env.serverPool.reservationGeneration;
  let resumeAt = 0;
  return (): Block => {
    const now = env.now();
    const live = env.serverPool.getCapacity().inUse > 0 || env.busy();
    if (live || generation !== env.serverPool.reservationGeneration) {
      generation = env.serverPool.reservationGeneration;
      resumeAt = now + 60_000;
    }
    if (live) return 'live';
    if (env.maintenance()) return 'maintenance';
    if (now < resumeAt) return 'cooldown';
    if (env.strategyPath !== ':memory:') {
      try {
        const disk = statfsSync(dirname(env.strategyPath));
        if (disk.bavail * disk.bsize < 1024 ** 3) return 'capacity';
      } catch {
        return 'capacity';
      }
    }
    return null;
  };
}

// Keep the administrator's aggregate query off the polling path. Never scan
// raw analysis blobs. Games are immutable, only additions change coverage.
function librarySummary(store: StrategyStore) {
  const { db } = store;
  const counts = db.prepare('SELECT map, count(*) AS games FROM games GROUP BY map ORDER BY games DESC, map');
  const distribution = db.prepare(`WITH ranked AS (
    SELECT max(json_extract(summary,'$.players[0].rating'),
               json_extract(summary,'$.players[1].rating')) AS rating FROM games
  ) SELECT CASE WHEN rating IS NULL THEN 0 WHEN rating<20 THEN 1
      WHEN rating<31.8 THEN 2 WHEN rating<40 THEN 3 ELSE 4 END AS band,
    count(*) AS n FROM ranked GROUP BY band`);
  const bytes = db.prepare('SELECT page_size * page_count AS n FROM pragma_page_size, pragma_page_count');
  let cached: ReplayServiceStatus['library'] | undefined;
  return () => {
    const maps = counts.all().map(r => ({ map: String(r.map), games: Number(r.games) }));
    const games = maps.reduce((n, m) => n + m.games, 0);
    if (!cached || games !== cached.games) {
      const ratings = ['Unknown', 'Under 20', '20 to <31.8', '31.8 to <40', '40+'].map(label => ({ label, games: 0 }));
      for (const row of distribution.all()) ratings[Number(row.band)].games = Number(row.n);
      cached = { games, ratings, maps, bytes: 0 };
    }
    return { ...cached, bytes: Number(bytes.get()!.n) };
  };
}

function verify(game: StrategyAnalysis, c: ReplayCandidate) {
  const details = game.detail.players as {playerKey: string | null}[];
  const higher = Math.max(...game.players.map(p => p.rating ?? -1));
  if (game.id !== c.id || game.map !== c.map || game.build !== c.build ||
      game.duration !== c.duration || game.split !== null || game.observed < 360 ||
      game.detail.engine !== '2026.09.03' || game.players.some(p => p.rating === null) ||
      !game.players.some(p => p.rating === higher && Math.abs(higher - c.rating) < 0.001 &&
        p.uncertainty !== null && Math.abs(p.uncertainty - c.uncertainty) < 0.001 &&
        details[p.seat].playerKey === c.playerKey)) {
    throw new StrategyStoreError(400, 'Observation does not match the selected public duel.');
  }
}

export function replayService(store: StrategyStore, env: ServiceEnvironment, configured: boolean) {
  const admin = express.Router();
  const worker = express.Router();
  const queue = new ReplayScheduler(store.db, env.now);
  const check = admission(env);
  const summary = librarySummary(store);
  const maps = new MapCache(env.cacheDir, () => !!check());
  env.onClose(() => maps.close());
  function gate() {
    const reason = configured ? check() : 'unconfigured';
    if (reason) queue.interrupt();
    return reason;
  }
  function status(): ReplayServiceStatus {
    const reason = gate();
    const state = queue.status();
    const blocked = configured && !state.settings.enabled ? 'disabled' : reason;
    return { ...state, blocked, now: env.now(), library: summary(), mapCache: maps.status };
  }
  admin.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (req.method !== 'GET' && (!req.is('application/json') ||
        (req.get('Sec-Fetch-Site') && req.get('Sec-Fetch-Site') !== 'same-origin'))) {
      res.status(403).json({ message: 'Use the administrator dashboard.' });
      return;
    }
    next();
  });
  admin.get('/', (_req, res) => res.json(status()));
  admin.put('/', (req, res) => {
    if (!configured && req.body?.enabled) throw new StrategyStoreError(409, 'Configure a replay import credential first.');
    queue.configure(req.body);
    res.json(status());
  });
  admin.put('/map-cache', (req,res) => {
    if (typeof req.body?.enabled !== 'boolean' || Object.keys(req.body).length !== 1) {
      throw new StrategyStoreError(400, 'Expected only the map cache switch.');
    }
    maps.configure(req.body.enabled);
    res.json(status());
  });
  admin.post('/scan', (_req, res) => {
    queue.scan();
    res.json(status());
  });
  admin.use(((error, _req, res, _next) => {
    if (error instanceof StrategyStoreError) res.status(error.status).json({ message: error.message });
    else res.status(500).json({ message: 'Replay scheduler operation failed.' });
  }) satisfies express.ErrorRequestHandler);

  worker.post('/claim', (req, res) => {
    const reason = gate();
    const bytes = req.body?.storageBytes;
    if (reason) queue.seen(bytes);
    const job = reason ? null : queue.claim(bytes);
    const map = maps.status.enabled && job?.kind === 'observe' && queue.candidate(job.lease)?.map;
    res.json({ job, ...(map && maps.file(map) ? {cachedMap:map} : {}), reason: reason ?? (job ? 'assigned' : 'idle'), pollSeconds: 15 });
  });
  // Only the current lease can retrieve its own verified archive.
  worker.post('/map', async (req,res) => {
    const candidate = !gate() && queue.candidate(req.body?.lease);
    const file = candidate && maps.file(candidate.map);
    if (!file) return res.sendStatus(404);
    const archive = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const stat = await archive.stat();
      if (!stat.isFile() || stat.size > 256 * 1024 ** 2) return res.sendStatus(404);
      res.type('application/octet-stream').set('Content-Length',String(stat.size));
      await pipeline(archive.createReadStream(),res);
    } finally {
      await archive.close();
    }
  });
  worker.post('/heartbeat', (req, res) => {
    res.json({ active: !gate() && queue.heartbeat(req.body?.lease) });
  });
  function requireIdle() {
    if (gate()) throw new StrategyStoreError(409, 'Replay work is paused.');
  }
  worker.post('/discovered', (req, res) => {
    requireIdle();
    const { lease, ...payload } = req.body ?? {};
    queue.discovered(lease, payload);
    res.json({ ok: true });
  });
  worker.post('/failed', (req, res) => {
    requireIdle();
    queue.failed(req.body?.lease, req.body?.reason);
    res.json({ ok: true });
  });

  async function importOne(lease: string, lines: AsyncIterable<string>, req: express.Request) {
    requireIdle();
    const candidate = queue.candidate(lease);
    if (!candidate) throw new StrategyStoreError(409, 'No current observation lease.');
    // Give incoming match starts priority even during decompression and parsing.
    async function* monitored() {
      let n = 0;
      for await (const line of lines) {
        if (++n % 256 === 0) {
          await setImmediate();
          requireIdle();
          if (!queue.current(lease)) throw new StrategyStoreError(409, 'Observation lease expired.');
        }
        yield line;
      }
    }
    let game: StrategyAnalysis | undefined;
    try {
      for await (const result of analyzePadl(monitored())) {
        if (game) throw new StrategyStoreError(400, 'Only one game per lease.');
        verify(result, candidate);
        game = result;
      }
      if (!game || !req.complete) throw new StrategyStoreError(400, 'Incomplete observation.');
    } catch (error) {
      if ((error instanceof AnalysisError || (error instanceof StrategyStoreError && error.status !== 409)) &&
          queue.current(lease)) queue.failed(lease, 'observer');
      throw error;
    }
    await setImmediate();
    requireIdle();
    if (!queue.current(lease)) throw new StrategyStoreError(409, 'Observation lease expired.');
    const result = store.importGames([game]);
    queue.completed(lease);
    return result;
  }
  return { worker, admin, importOne };
}
