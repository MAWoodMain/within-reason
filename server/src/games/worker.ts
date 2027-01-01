import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { normalizePlayerKey } from '@within-reason/shared';
import type { MatchController, MatchControllerContext } from '../app/contracts.js';
import { MatchArchiveService, resolveArchiveConfig } from '../archive/matchArchiveService.js';
import { UserMetricsService } from '../metrics/userMetricsService.js';
import { createMatchRunnerController } from '../orchestrator/matchRunner.js';
import { parseMultiLobbyConfig } from '../orchestrator/serverPool.js';
import { buildId, type Command, lockSlot, openGames, type Progress, serialize, unpack } from './store.js';

export function runWorker(directory: string, first: number, count: number,
  create: (attempt: string) => MatchController) {
  const db = openGames(directory);
  const { port, lock } = lockSlot(directory, first, count);
  const interrupted = db.prepare("SELECT attempt, progress FROM games WHERE port=? AND phase IN ('starting','running')").get(port);
  if (interrupted) {
    const progress = unpack<Progress>(interrupted.progress);
    progress.status = ['ERROR', 'Game worker exited unexpectedly'];
    db.prepare("UPDATE games SET phase='finished',progress=?,revision=revision+1 WHERE port=?")
      .run(serialize(progress), port);
  }
  let current: { attempt: string; room: string; controller: MatchController; progress: Progress;
    phase: string; hashes: Map<string, string> } | undefined;
  let busy = false;
  let dirty = false;
  let lastSeen = 0;
  let lastSample = 0;
  let draining = false;
  const publish = () => {
    if (!current) return;
    const { phase, progress, controller, room, attempt } = current;
    progress.processes = controller.getRuntimeInfo?.(room)?.processCount ?? 0;
    try {
      db.prepare('UPDATE games SET progress=?,phase=?,revision=revision+1 WHERE attempt=?')
        .run(serialize(progress), phase, attempt);
      dirty = false;
      if (phase === 'finished') current = undefined;
    } catch {
      // A delayed control write must not take the engine down. Keep even a
      // terminal result in memory until its durable update succeeds.
      dirty = true;
      console.warn('[Games] Worker progress write deferred');
    }
  };

  function launch(attempt: string, room: string) {
    const ctx = unpack<MatchControllerContext>(db.prepare('SELECT launch FROM launches WHERE attempt=?').get(attempt)?.launch);
    const controller = create(attempt);
    const progress: Progress = {};
    const hashes = new Map<string, string>();
    const job = current = { attempt, room, controller, progress, hashes, phase: 'starting' };
    if (ctx.archiveMetadata) ctx.archiveMetadata.spectatorHash = name => hashes.get(normalizePlayerKey(name));
    const finish = () => {
      if (current !== job) return;
      job.phase = 'finished';
      publish();
    };
    void controller.startMatch({
      ...ctx,
      emitStatus: (...args) => {
        if (current !== job) return;
        progress.status = args;
        if (args[5]) progress.telemetry = args[5];
        publish();
      },
      emitTelemetry: telemetry => { if (current === job) { progress.telemetry = telemetry; dirty = true; } },
      onMatchArchived: summary => { if (current === job) { progress.summary = summary; publish(); } },
      onCampaignVictory: players => { if (current === job) { progress.victory = players; publish(); } },
      onCleanupComplete: finish,
    }).then(() => {
      if (current === job && job.phase === 'starting') { job.phase = 'running'; publish(); }
    }).catch(() => {
      if (current === job) {
        progress.status = ['ERROR', 'Game worker could not start the match'];
        finish();
      }
    });
  }

  async function tick() {
    if (Date.now() - lastSeen >= 5000) {
      const seen = Date.now();
      db.prepare('INSERT OR REPLACE INTO workers VALUES(?,?,?)').run(port, draining ? 0 : seen, buildId);
      lastSeen = seen;
    }
    if (Date.now() - lastSample >= 2000) {
      lastSample = Date.now();
      const sample = current?.controller.readDirector?.(current.room);
      if (sample && current && sample !== current.progress.director?.at(-1)) {
        const history = current.progress.director ??= [];
        if (history.length >= 30) history.shift();
        history.push(sample);
        dirty = true;
      }
      if (current && (dirty || current.controller.getRuntimeInfo?.(current.room)?.processCount !== current.progress.processes)) {
        publish();
      }
    }
    if (busy || current?.phase === 'finished') return;
    if (!current) {
      if (draining) {
        clearInterval(timer);
        db.prepare('DELETE FROM workers WHERE port=?').run(port);
        db.close();
        lock.close();
        return;
      }
      if (!db.prepare("SELECT 1 FROM games WHERE port=? AND phase='queued'").get(port)) return;
      // Only one pr-downloader may populate the shared asset cache at a time.
      const job = db.prepare(`UPDATE games SET phase='starting' WHERE port=? AND phase='queued' AND build=?
        AND NOT EXISTS(SELECT 1 FROM games WHERE phase='starting') RETURNING attempt,room`).get(port, buildId);
      if (job) launch(String(job.attempt), String(job.room));
      return;
    }
    const { attempt, room, controller, hashes } = current;
    if (!db.prepare('SELECT 1 FROM commands WHERE attempt=? AND result IS NULL').get(attempt)) return;
    const command = db.prepare(`UPDATE commands SET result='accepted'
      WHERE id=(SELECT id FROM commands WHERE attempt=? AND result IS NULL ORDER BY id LIMIT 1)
      RETURNING id,request`).get(attempt);
    if (!command) return;
    const request = unpack<Command>(command.request);
    busy = true;
    let result = 'ok';
    try {
      if (request.op === 'stop') await controller.stopMatch(room);
      else if (request.op === 'director') {
        if (request.change.attempt !== attempt || request.expires < Date.now() ||
          !controller.tuneDirector?.(room, request.change)) result = 'failed';
      }
      else if (request.op === 'force') await controller.forceStartMatch!(room);
      else {
        if (request.hash) hashes.set(normalizePlayerKey(request.name), request.hash);
        await controller.addLiveSpectator!(room, request.name, request.password, request.slot);
      }
    } catch { result = 'failed'; }
    finally {
      busy = false;
      db.prepare('UPDATE commands SET result=? WHERE id=?').run(result, Number(command.id));
    }
  }
  const poll = () => void tick().catch(error => {
    if (!current && (error as { errcode?: number }).errcode !== 5) {
      // Let Docker replace an idle worker that cannot initialize its job.
      throw error;
    }
    console.warn('[Games] Worker control temporarily unavailable');
  });
  const timer = setInterval(poll, 200);
  poll();
  return () => {
    draining = true;
    lastSeen = 0;
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const directory = process.env.WR_GAME_DIRECTORY;
  if (!directory) throw new Error('Game directory required');
  const { basePort, maxGameServers } = parseMultiLobbyConfig(process.env);
  const archive = resolveArchiveConfig({ dataDir: '/data' }).archiveDir;
  const metrics = new UserMetricsService(process.env.WITHIN_REASON_METRICS_DB_PATH ??
    path.join(path.dirname(archive), 'metrics.sqlite'), archive);
  const slot = Number(process.env.WR_GAME_SLOT ?? 0);
  if (!Number.isInteger(slot) || slot < 0 || slot > maxGameServers) throw new Error('Invalid game slot');
  const drain = runWorker(directory, slot ? basePort + slot - 1 : basePort, slot ? 1 : maxGameServers, attempt =>
    createMatchRunnerController({ metrics, matchArchiveService: new MatchArchiveService({
      archiveDir: path.join(archive, '.workers', attempt), maxBytes: Number.MAX_SAFE_INTEGER,
    }) }));
  process.on('SIGTERM', drain);
  process.on('SIGINT', drain);
}
