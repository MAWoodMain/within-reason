import { Worker, parentPort, workerData } from 'node:worker_threads';
import { buildId, openGames, serialize } from './store.js';

export type Save =
  | { room: string; bytes: Uint8Array; media?: Uint8Array | null }
  | { attempt: string; bytes: Uint8Array }
  | { remove: string };

type Operation =
  | { op: 'save'; changes: Save[]; clear?: boolean }
  | { op: 'launch'; room: string; attempt: string; port: number; started: number; launch: Uint8Array; saved: Uint8Array }
  | { op: 'command'; attempt: string; stop: boolean; request: Uint8Array }
  | { op: 'ack'; id: number }
  | { op: 'finish'; attempt: string }
  | { op: 'expire'; attempt: string }
  | { op: 'close' };

function execute(db: ReturnType<typeof openGames>, task: Operation) {
  switch (task.op) {
    case 'save':
      if (task.clear) db.exec('DELETE FROM waiting');
      for (const item of task.changes) {
        if ('remove' in item) db.prepare('DELETE FROM waiting WHERE room=?').run(item.remove);
        else if ('attempt' in item) db.prepare('UPDATE snapshots SET checkpoint=? WHERE attempt=?').run(item.bytes, item.attempt);
        else if (item.media === undefined) db.prepare('UPDATE waiting SET checkpoint=? WHERE room=?').run(item.bytes, item.room);
        else db.prepare('INSERT OR REPLACE INTO waiting VALUES(?,?,?)').run(item.room, item.bytes, item.media);
      }
      break;
    case 'launch':
      db.prepare('DELETE FROM waiting WHERE room=?').run(task.room);
      db.prepare(`INSERT INTO games(attempt,room,port,started,phase,progress,build)
        VALUES(?,?,?,?,'queued',?,?)`).run(task.attempt, task.room, task.port, task.started, serialize({}), buildId);
      db.prepare('INSERT INTO launches VALUES(?,?)').run(task.attempt, task.launch);
      db.prepare('INSERT INTO snapshots VALUES(?,?)').run(task.attempt, task.saved);
      break;
    case 'command':
      if (task.stop) db.prepare(`UPDATE games SET phase='finished',revision=revision+1,progress=?
        WHERE attempt=? AND phase='queued'`).run(serialize({ status: ['STOPPED', 'Start cancelled'] }), task.attempt);
      return Number(db.prepare('INSERT INTO commands(attempt,request) VALUES(?,?)').run(task.attempt, task.request).lastInsertRowid);
    case 'ack':
      db.prepare('DELETE FROM commands WHERE id=?').run(task.id);
      break;
    case 'finish':
      db.prepare('DELETE FROM games WHERE attempt=?').run(task.attempt);
      break;
    case 'expire':
      db.prepare(`UPDATE games SET phase='finished',revision=revision+1,progress=?
        WHERE attempt=? AND phase='queued' AND NOT EXISTS (
          SELECT 1 FROM workers WHERE workers.port=games.port AND workers.build=games.build AND seen>?
        )`).run(serialize({ status: ['ERROR', 'Game worker unavailable'] }), task.attempt, Date.now() - 15000);
  }
  return 0;
}

// Only retry acquisition. Once a transaction starts, never replay a command.
if (parentPort && workerData?.gameWriter) {
  const port = parentPort;
  const db = openGames(workerData.gameWriter);
  db.exec('PRAGMA busy_timeout=100');
  port.on('message', (task: Operation) => {
    let retries = 0;
    try {
      if (task.op === 'close') {
        db.close();
        port.postMessage({ result: 0, retries });
        port.close();
        return;
      }
      for (;;) {
        try { db.exec('BEGIN IMMEDIATE'); break; }
        catch (error) {
          if ((error as {errcode?: number}).errcode !== 5 || retries >= 19) throw error;
          retries++;
        }
      }
      const result = execute(db, task);
      db.exec('COMMIT');
      port.postMessage({ result, retries });
    } catch (error) {
      if (db.isTransaction) db.exec('ROLLBACK');
      port.postMessage({ failed: true, retries, busy: (error as {errcode?: number}).errcode === 5 });
    }
  });
}

type Request = { task: Operation; resolve: (n: number) => void; reject: (e: Error) => void };
export class GameWriter {
  private worker: Worker;
  private current?: Request;
  private queue: Request[] = [];
  private ended = false;
  retries = 0;
  busyErrors = 0;
  failures = 0;
  get depth() { return this.queue.length + Number(!!this.current); }

  constructor(directory: string) {
    this.worker = new Worker(new URL('./io.js', import.meta.url), {
      workerData: { gameWriter: directory }, execArgv: [],
    });
    this.worker.on('message', ({ result, retries, failed, busy }) => {
      const request = this.current!;
      this.current = undefined;
      this.retries += retries;
      if (busy) this.busyErrors++;
      if (failed) {
        this.failures++;
        request.reject(Error('Game storage temporarily unavailable'));
      } else request.resolve(result);
      this.pump();
    });
    const stop = () => {
      if (!this.ended && this.current?.task.op !== 'close' && this.depth) this.failures += this.depth;
      this.ended = true;
      const error = Error('Game storage worker stopped');
      this.current?.reject(error);
      this.current = undefined;
      for (const request of this.queue.splice(0)) request.reject(error);
    };
    this.worker.on('error', stop);
    this.worker.on('exit', stop);
  }

  // Keep lifecycle transitions ordered. Interactive commands may pass queued
  // background checkpoints, never the launch that created their attempt.
  submit(task: Operation) {
    return new Promise<number>((resolve, reject) => {
      if (this.ended) return reject(Error('Game storage worker stopped'));
      const index = task.op === 'command' ? this.queue.findIndex(r => r.task.op === 'save') : -1;
      this.queue.splice(index < 0 ? this.queue.length : index, 0, { task, resolve, reject });
      this.pump();
    });
  }
  private pump() {
    if (this.current || !this.queue.length) return;
    this.current = this.queue.shift()!;
    this.worker.postMessage(this.current.task);
  }
}
