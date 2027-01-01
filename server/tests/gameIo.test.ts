import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as wait } from 'node:timers/promises';
import { expect, it } from 'vitest';
import { openGames } from '../src/games/store.js';

it('keeps the event loop responsive under writer contention and rolls back failed batches', async () => {
  // Use the same compiled Node worker entry point as the deployed lobby.
  const entry = join(process.cwd(), 'server/dist/src/games/io.js');
  const { GameWriter } = await import(/* @vite-ignore */ entry) as typeof import('../src/games/io.js');
  const dir = mkdtempSync(join(tmpdir(), 'wr-game-'));
  const db = openGames(dir);
  const writer = new GameWriter(dir);
  const bytes = Buffer.from('test');
  try {
    expect(db.prepare('PRAGMA journal_mode').get()?.journal_mode).toBe('wal');
    await writer.submit({ op: 'save', changes: [], clear: true });
    db.exec('BEGIN IMMEDIATE');
    let done = false;
    const submitted = writer.submit({ op: 'save', changes: [{ room: 'r', bytes, media: bytes }] })
      .then(() => { done = true; });
    await wait(280);
    expect(done).toBe(false);
    expect(db.prepare('SELECT room FROM waiting').get()).toBeUndefined();
    db.exec('COMMIT');
    await submitted;
    expect(writer.retries).toBeGreaterThan(0);
    const launch = { op: 'launch' as const, room: 'a', attempt: 'a', port: 1, started: 1, launch: bytes, saved: bytes };
    await writer.submit(launch);
    await expect(writer.submit({ ...launch, attempt: 'b', room: 'r' })).rejects.toThrow();
    expect(db.prepare('SELECT room FROM waiting').get()?.room).toBe('r');
    expect(writer.failures).toBe(1);
    expect(writer.depth).toBe(0);
  } finally {
    if (db.isTransaction) db.exec('ROLLBACK');
    await writer.submit({ op: 'close' });
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
