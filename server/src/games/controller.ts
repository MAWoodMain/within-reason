import { GameWriter, type Save } from './io.js';
import { setTimeout as delay } from 'node:timers/promises';
import { availableActions, type DirectorGame, type DirectorRequest, campaignForMode, isMatchStatusActive } from '@within-reason/shared';
import type { MatchController, MatchControllerContext, MatchRuntimeInfo } from '../app/contracts.js';
import type { createLobby } from '../app/lobby.js';
import type { Accounts } from '../security/accounts.js';
import type { MatchArchiveService } from '../archive/matchArchiveService.js';
import type { MutatorService } from '../mutators/index.js';
import { attemptCallbacks } from '../orchestrator/startMatch.js';
import { buildId, type Command, type Progress, lockSlot, openGames, serialize, unpack } from './store.js';

type Lobby = ReturnType<typeof createLobby> & {
  mutatorService: MutatorService;
  accounts?: Accounts;
  matchArchiveService: MatchArchiveService;
};
type Active = {
  attempt: string;
  runtime: MatchRuntimeInfo;
  revision: number;
  credit?: MatchControllerContext['campaignCredit'];
  callbacks: ReturnType<typeof attemptCallbacks>;
  checkpoint: Buffer;
};

function checkpoint(lobby: Lobby, id: string) {
  const room = lobby.roomManager.checkpoint(id);
  // Keep the large immutable replay in the launch record. A membership update
  // must not rewrite the entire demo or a constantly changing telemetry buffer.
  return {
    room: { ...room, demoBuffer: null, parsedReplay: null,
      matchTelemetry: { connectedPlayerNums: [], syncProgress: null, recentLogs: [] } },
    owners: lobby.accounts?.roomOwners(id),
    sessions: lobby.browserSessionStore.checkpoint(id),
  };
}

export class GameController implements MatchController {
  private readonly db;
  readonly writer: GameWriter;
  private readonly dirty = new Set<string>();
  private readonly removed = new Set<string>();
  private readonly launching = new Map<string, Promise<void>>();
  private resetWaiting = false;
  private saving?: Promise<void>;
  private wake?: NodeJS.Timeout;
  private readonly lobbyLock;
  private lobby!: Lobby;
  private readonly active = new Map<string, Active>();
  private readonly waiting = new Map<string, { bytes: Buffer; demo: Buffer | null }>();
  private recoverWaiting = true;
  private timer?: NodeJS.Timeout;
  private pending?: Promise<void>;
  private closing = false;

  constructor(directory: string) {
    this.db = openGames(directory);
    // Zero is outside the valid UDP range. Fence a second lobby before it
    // could take ownership of the same rooms or consume completion results.
    this.lobbyLock = lockSlot(directory, 0, 1).lock;
    this.db.exec('PRAGMA busy_timeout=50');
    this.writer = new GameWriter(directory);
  }

  attach(lobby: Lobby) {
    this.lobby = lobby;
    lobby.serverPool.useWorkers(() => new Set(this.db.prepare(
      `SELECT port FROM workers WHERE seen>? AND build=?
        AND port NOT IN (SELECT port FROM slot_control WHERE fenced=1)`).all(Date.now() - 15000, buildId).map(row => Number(row.port))));
    // Reconcile before HTTP / WebSocket admission. A lower live limit never
    // invalidates a port leased by the previous process.
    for (const row of this.db.prepare('SELECT * FROM games').all()) {
      const attempt = String(row.attempt);
      const id = String(row.room);
      const snapshot = this.db.prepare('SELECT checkpoint,launch FROM snapshots JOIN launches USING(attempt) WHERE attempt=?').get(attempt)!;
      const saved = unpack<ReturnType<typeof checkpoint>>(snapshot.checkpoint);
      const launch = unpack<MatchControllerContext & { parsedReplay: ReturnType<Lobby['roomManager']['getParsedReplay']> | null }>(snapshot.launch);
      if (saved.room.roomId !== id || launch.attemptId !== attempt || launch.hostPort !== row.port) {
        throw new Error('Inconsistent game checkpoint');
      }
      lobby.serverPool.restore(id, Number(row.port), attempt, Number(row.started));
      lobby.latestAttemptByRoom.set(id, attempt);
      if (saved.owners) lobby.accounts?.restoreOwners(id, saved.owners);
      lobby.browserSessionStore.restore(saved.sessions);
      lobby.roomManager.restoreActiveRoom({ ...saved.room, demoBuffer: launch.demoBuffer ?? null, parsedReplay: launch.parsedReplay });
      lobby.mutatorService.restorePins(id, saved.room.customLobby?.mutators ?? []);
      this.track(launch, Number(row.started), Buffer.from(snapshot.checkpoint as Uint8Array));
    }
    if (this.recoverWaiting) {
      for (const { room } of this.db.prepare('SELECT room FROM waiting').all()) {
        const id = String(room);
        const row = this.db.prepare('SELECT checkpoint,media FROM waiting WHERE room=?').get(id)!;
        const saved = unpack<ReturnType<typeof checkpoint>>(row.checkpoint);
        if (saved.room.roomId !== id || this.active.has(id)) throw Error('Inconsistent waiting room');
        if (saved.room.idleUntil && saved.room.idleUntil <= Date.now()) {
          this.forgetRoom(id);
          continue;
        }
        const media = row.media ? unpack<Pick<ReturnType<Lobby['roomManager']['checkpoint']>,
          'demoBuffer' | 'parsedReplay'>>(row.media) : {};
        if (saved.owners) lobby.accounts?.restoreOwners(id, saved.owners);
        lobby.browserSessionStore.restore(saved.sessions);
        lobby.roomManager.restoreActiveRoom({ ...saved.room, ...media });
        this.saveWaiting(id);
      }
    }
    this.poll();
    this.timer = setInterval(() => this.poll(), 300).unref();
  }

  private track(ctx: MatchControllerContext, startedAt: number, saved: Buffer) {
    this.active.set(ctx.roomId, {
      attempt: ctx.attemptId!, revision: -1, credit: ctx.campaignCredit, checkpoint: saved,
      runtime: { assignedPort: ctx.hostPort!, startedAt, processCount: 0 },
      callbacks: attemptCallbacks(this.lobby, ctx.roomId, ctx.attemptId!),
    });
  }

  async startMatch(ctx: MatchControllerContext) {
    if (this.closing || !ctx.attemptId || !ctx.hostPort) throw new Error('Game worker unavailable');
    const { emitStatus, emitTelemetry, onMatchArchived, onCleanupComplete, onCampaignVictory, archiveMetadata, ...data } = ctx;
    const launch = serialize({
      ...data, parsedReplay: this.lobby.roomManager.checkpoint(ctx.roomId).parsedReplay,
      archiveMetadata: archiveMetadata && { ...archiveMetadata, spectatorHash: undefined },
    });
    const saved = serialize(checkpoint(this.lobby, ctx.roomId));
    const started = Date.now();
    const launchTask = this.writer.submit({ op: 'launch', room: ctx.roomId, attempt: ctx.attemptId,
      port: ctx.hostPort, started, launch, saved }).then(() => {
      this.waiting.delete(ctx.roomId);
      this.track(ctx, started, saved);
    });
    this.launching.set(ctx.roomId, launchTask);
    try { await launchTask; }
    finally { this.launching.delete(ctx.roomId); }
  }

  checkpointRoom(id: string) {
    if (this.closing || !this.lobby || !this.lobby.roomManager.hasRoom(id)) return;
    this.dirty.add(id);
    this.schedule();
  }

  private schedule(ms = 35) {
    if (this.closing || this.saving || this.wake) return;
    this.wake = setTimeout(() => {
      this.wake = undefined;
      this.saving = this.persist().finally(() => {
        this.saving = undefined;
        if (this.dirty.size || this.removed.size || this.resetWaiting) this.schedule(150);
      });
    }, ms).unref();
  }

  private async persist() {
    const clear = this.resetWaiting;
    this.resetWaiting = false;
    const ids = [...this.dirty];
    const deleted = [...this.removed];
    this.dirty.clear();
    this.removed.clear();
    const changes: Save[] = deleted.map(remove => ({ remove }));
    const committed: (() => void)[] = [];
    try {
      for (const id of ids) {
        if (!this.lobby.roomManager.hasRoom(id) || this.lobby.closingRooms.has(id)) continue;
        if (this.launching.has(id)) { this.dirty.add(id); continue; }
        const job = this.active.get(id);
        if (job) {
          const bytes = serialize(checkpoint(this.lobby, id));
          if (bytes.equals(job.checkpoint)) continue;
          changes.push({ attempt: job.attempt, bytes });
          committed.push(() => { job.checkpoint = bytes; });
        } else if (this.recoverWaiting) {
          const room = this.lobby.roomManager.checkpoint(id);
          if (room.activeMatchAttemptId || isMatchStatusActive(room.matchStatus)) continue;
          const bytes = serialize(checkpoint(this.lobby, id));
          const previous = this.waiting.get(id);
          const demo = room.demoBuffer;
          if (!previous || demo !== previous.demo) {
            changes.push({ room: id, bytes, media: demo ? serialize({ demoBuffer: demo, parsedReplay: room.parsedReplay }) : null });
          } else if (!bytes.equals(previous.bytes)) changes.push({ room: id, bytes });
          else continue;
          committed.push(() => {
            if (!this.resetWaiting && this.recoverWaiting && !this.removed.has(id)) this.waiting.set(id, { bytes, demo });
          });
        }
      }
      if (changes.length || clear) await this.writer.submit({ op: 'save', changes, clear });
      for (const update of committed) update();
    } catch {
      this.resetWaiting ||= clear;
      for (const id of ids) this.dirty.add(id);
      for (const id of deleted) this.removed.add(id);
      console.warn('[Games] Retrying room checkpoints');
    }
  }

  setPersistence(enabled: boolean) {
    this.recoverWaiting = enabled;
    if (!this.lobby) {
      if (!enabled) this.db.exec('DELETE FROM waiting');
      return;
    }
    if (!enabled) {
      this.resetWaiting = true;
      this.waiting.clear();
      this.schedule();
    } else {
      for (const id of this.lobby.roomManager.listRoomIds()) this.checkpointRoom(id);
    }
  }

  forgetRoom(id: string) {
    if (this.closing) return;
    this.dirty.delete(id);
    this.removed.add(id);
    this.schedule();
    this.waiting.delete(id);
  }

  private saveWaiting(id: string) {
    if (!this.recoverWaiting || this.active.has(id) || this.lobby.closingRooms.has(id)) return;
    const { demoBuffer, parsedReplay, activeMatchAttemptId, matchStatus } = this.lobby.roomManager.checkpoint(id);
    if (activeMatchAttemptId || isMatchStatusActive(matchStatus)) return;
    const bytes = serialize(checkpoint(this.lobby, id));
    const previous = this.waiting.get(id);
    if (!previous || demoBuffer !== previous.demo) {
      this.db.prepare('INSERT OR REPLACE INTO waiting VALUES(?,?,?)')
        .run(id, bytes, demoBuffer ? serialize({ demoBuffer, parsedReplay }) : null);
    } else if (!bytes.equals(previous.bytes)) {
      this.db.prepare('UPDATE waiting SET checkpoint=? WHERE room=?').run(bytes, id);
    }
    this.waiting.set(id, { bytes, demo: demoBuffer });
  }

  private flushWaiting() {
    if (!this.recoverWaiting) return;
    for (const id of this.lobby.roomManager.listRoomIds()) this.saveWaiting(id);
    for (const id of this.waiting.keys()) if (!this.lobby.roomManager.hasRoom(id)) this.forgetRoom(id);
  }

  prepareHandoff() {
    if (this.closing || this.active.size !== this.lobby.serverPool.getCapacity().inUse) return false;
    if (this.saving || this.writer.depth || this.resetWaiting || this.removed.size) return false;
    this.flushWaiting();
    for (const [id, job] of this.active) this.save(id, job);
    return this.lobby.roomManager.listRoomIds().every(id => {
      if (this.active.has(id)) return isMatchStatusActive(this.lobby.roomManager.getRoomState(id).matchStatus);
      return this.waiting.has(id) && !this.lobby.roomManager.checkpoint(id).activeMatchAttemptId;
    });
  }

  // Called synchronously on the sole admission writer. Check both the
  // in-memory reservation (including pre-launch) and the durable game row.
  fence(slot: number, fenced: boolean, observedFinish: number) {
    const { basePort, maxPort } = this.lobby.serverPool.getCapacity();
    const port = basePort + slot - 1;
    if (!Number.isSafeInteger(slot) || slot < 1 || port > maxPort || typeof fenced !== 'boolean' ||
        this.lobby.serverPool.listReservations().some(r => r.port === port) ||
        this.db.prepare('SELECT 1 FROM games WHERE port=?').get(port)) return false;
    const row = this.db.prepare('SELECT lastFinished FROM slot_control WHERE port=?').get(port);
    if (fenced && observedFinish !== Number(row?.lastFinished ?? 0)) return false;
    this.db.prepare(`INSERT INTO slot_control(port,fenced) VALUES(?,?)
      ON CONFLICT(port) DO UPDATE SET fenced=excluded.fenced`).run(port, Number(fenced));
    return true;
  }

  poolSnapshot() {
    const { serverPool, roomManager } = this.lobby;
    const { basePort, maxPort } = serverPool.getCapacity();
    const reservations = new Set(serverPool.listReservations().map(r => r.port));
    const occupied = new Set(this.db.prepare('SELECT port FROM games').all().map(r => Number(r.port)));
    const control = new Map(this.db.prepare('SELECT * FROM slot_control').all().map(r => [Number(r.port), r]));
    const workers = new Map(this.workers().map(w => [w.port, w]));
    return {
      waiting: roomManager.getAdminRoomSnapshots().filter(r => r.connectedCount && !isMatchStatusActive(r.matchStatus)).length,
      slots: Array.from({ length: maxPort - basePort + 1 }, (_, i) => {
        const port = basePort + i;
        const worker = workers.get(port);
        return { enabled: serverPool.includes(port), busy: reservations.has(port) || occupied.has(port), online: !!worker?.online,
          compatible: !!worker?.compatible, fenced: !!control.get(port)?.fenced,
          lastFinished: Number(control.get(port)?.lastFinished ?? 0) };
      }),
    };
  }

  workers() {
    const { basePort, maxPort } = this.lobby.serverPool.getCapacity();
    return this.db.prepare(`SELECT w.port,w.build,w.seen,g.phase
      FROM workers w LEFT JOIN games g ON w.port=g.port
      WHERE w.port BETWEEN ? AND ? ORDER BY w.port`).all(basePort, maxPort).map(row => ({
        port: Number(row.port), build: String(row.build), compatible: row.build === buildId,
        online: Number(row.seen) > Date.now() - 15000,
        phase: row.phase ? String(row.phase) : 'idle',
      }));
  }

  private save(id: string, job: Active) {
    const saved = serialize(checkpoint(this.lobby, id));
    if (saved.equals(job.checkpoint)) return;
    this.db.prepare('UPDATE snapshots SET checkpoint=? WHERE attempt=?').run(saved, job.attempt);
    job.checkpoint = saved;
  }

  private poll() {
    if (this.pending || this.closing) return;
    this.pending = this.reconcile().catch(() => {
      console.warn('[Games] Reconciliation failed. Retaining reservations for retry.');
    }).finally(() => { this.pending = undefined; });
  }

  private async reconcile() {
    for (const [id, job] of this.active) {
      try {
        await this.reconcileJob(id, job);
      } catch {
        console.warn('[Games] Retaining an unreconciled reservation for retry.');
      }
    }
  }

  private async reconcileJob(id: string, job: Active) {
    // A stale heartbeat prevents admission but never releases an active slot.
    // Only unclaimed starts can expire without a worker confirming cleanup.
    if (job.runtime.startedAt < Date.now() - 15000) {
      const queued = this.db.prepare("SELECT 1 FROM games WHERE attempt=? AND phase='queued'").get(job.attempt);
      if (queued) await this.writer.submit({ op: 'expire', attempt: job.attempt });
    }
    const row = this.db.prepare('SELECT phase,progress,revision FROM games WHERE attempt=? AND revision<>?')
      .get(job.attempt, job.revision);
    if (!row) return;
    const progress = unpack<Progress>(row.progress);
    const { callbacks, credit } = job;
    job.runtime.processCount = progress.processes ?? 0;
    if (progress.victory && credit) {
      const campaign = campaignForMode(this.lobby.roomManager.getRoomState(id).customLobby?.gameMode);
      if (campaign) this.lobby.accounts?.completeCampaignMission(
        progress.victory.flatMap(num => credit.owners.get(num) ?? []), campaign, credit.mission);
      job.credit = undefined;
    }
    if (row.phase === 'finished') {
      await this.lobby.matchArchiveService.publishWorkerArchive(job.attempt);
      if (progress.summary) callbacks.onMatchArchived(progress.summary);
      if (!progress.status || isMatchStatusActive(progress.status[0])) progress.status = ['ERROR', 'Game worker stopped'];
    }
    if (progress.status) {
      const args = progress.status;
      args[5] = progress.telemetry;
      callbacks.emitStatus(...args);
    } else if (progress.telemetry) callbacks.emitTelemetry(progress.telemetry);
    if (row.phase === 'finished') {
      await this.writer.submit({ op: 'finish', attempt: job.attempt });
      this.active.delete(id);
      callbacks.onCleanupComplete(job.attempt);
      this.checkpointRoom(id);
    }
    job.revision = Number(row.revision);
  }

  private async command(id: string, request: Command) {
    if (this.launching.has(id)) await this.launching.get(id);
    const job = this.active.get(id);
    if (!job) {
      if (request.op === 'stop') return;
      throw new Error('No game worker assigned');
    }
    if (this.closing) throw new Error('Lobby shutting down');
    const lastInsertRowid = await this.writer.submit({ op: 'command', attempt: job.attempt,
      stop: request.op === 'stop', request: serialize(request) });
    const deadline = Date.now() + 30000;
    while (!this.closing && Date.now() < deadline) {
      await delay(100);
      if (this.closing) break;
      if (this.active.get(id) !== job) {
        if (request.op === 'stop') return;
        break;
      }
      const row = this.db.prepare('SELECT result FROM commands WHERE id=?').get(lastInsertRowid);
      if (row?.result === 'failed') break;
      if (row?.result === 'ok' && request.op !== 'stop') {
        await this.writer.submit({ op: 'ack', id: lastInsertRowid });
        return;
      }
    }
    if (!this.closing) await this.writer.submit({ op: 'ack', id: lastInsertRowid });
    throw new Error('Game worker did not confirm the command');
  }

  directorGames(): DirectorGame[] {
    return this.db.prepare("SELECT attempt,progress FROM games WHERE phase='running'").all().flatMap(row => {
      const history = unpack<Progress>(row.progress).director ?? [];
      const latest = history.at(-1);
      return latest ? [{ ...latest, attempt:String(row.attempt), history, available:availableActions(latest,Date.now()) }] : [];
    });
  }

  async direct(change: DirectorRequest) {
    const entry = [...this.active].find(([,job]) => job.attempt === change.attempt);
    const game = this.directorGames().find(g => g.attempt === change.attempt);
    if (!entry || !game || game.wave !== change.wave || game.revision !== change.revision ||
        !game.available.includes(change.action)) return false;
    await this.command(entry[0], { op:'director', change, expires:Date.now()+5000 });
    return true;
  }

  stopMatch(id: string) { return this.command(id, { op: 'stop' }); }
  forceStartMatch(id: string) { return this.command(id, { op: 'force' }); }
  addLiveSpectator(id: string, name: string, password: string, slot?: number, hash?: string) {
    return this.command(id, { op: 'spectator', name, password, slot, hash });
  }
  getRuntimeInfo(id: string) { return this.active.get(id)?.runtime ?? null; }

  async detach() {
    if (this.closing) return;
    this.closing = true;
    clearTimeout(this.wake);
    clearInterval(this.timer);
    await Promise.allSettled([this.pending, this.saving, ...this.launching.values()]);
    await this.writer.submit({ op: 'close' });
    this.db.exec('PRAGMA busy_timeout=5000');
    for (const id of this.removed) this.db.prepare('DELETE FROM waiting WHERE room=?').run(id);
    if (this.resetWaiting) this.db.exec('DELETE FROM waiting');
    this.flushWaiting();
    for (const [id, job] of this.active) this.save(id, job);
    this.lobby.serverPool.useWorkers(() => new Set());
    this.db.close();
    this.lobbyLock.close();
  }
}
