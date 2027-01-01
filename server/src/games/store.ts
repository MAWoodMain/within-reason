import fs from 'node:fs';
import path from 'node:path';
import { deserialize, serialize } from 'node:v8';
import type { LastCompletedMatchSummary, MatchTelemetry } from '@within-reason/shared';
import type { MatchControllerContext } from '../app/contracts.js';

const { DatabaseSync } = process.getBuiltinModule('node:sqlite');

export type Command = { op: 'director'; change: import('@within-reason/shared').DirectorRequest; expires: number } | { op: 'stop' } | { op: 'force' } |
  { op: 'spectator'; name: string; password: string; slot?: number; hash?: string };
export interface Progress {
  director?: import('@within-reason/shared').DirectorSample[];

  status?: Parameters<MatchControllerContext['emitStatus']>;
  telemetry?: MatchTelemetry;
  victory?: number[];
  summary?: LastCompletedMatchSummary;
  processes?: number;
}

// Trusted, private, local volume only. The schema and V8 wire format must be
// compatible across both images. No web endpoint accepts serialized objects.
export function unpack<T>(blob: unknown): T {
  if (!(blob instanceof Uint8Array)) throw new Error('Missing game checkpoint');
  return deserialize(Buffer.from(blob));
}
export { serialize };

export function openGames(directory: string) {
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  if ((fs.statSync(directory).mode & 0o077) !== 0) throw new Error('Game directory must be private (0700)');
  const db = new DatabaseSync(path.join(directory, 'games.sqlite'));
  db.exec(`
    PRAGMA busy_timeout=5000;
    PRAGMA journal_mode=WAL;
    PRAGMA synchronous=FULL;
    PRAGMA foreign_keys=ON;
    PRAGMA secure_delete=ON;
    CREATE TABLE IF NOT EXISTS waiting(room TEXT PRIMARY KEY, checkpoint BLOB NOT NULL, media BLOB);
    CREATE TABLE IF NOT EXISTS workers(port INTEGER PRIMARY KEY, seen INTEGER NOT NULL, build TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS games(
      attempt TEXT PRIMARY KEY, room TEXT UNIQUE NOT NULL, port INTEGER UNIQUE NOT NULL,
      started INTEGER NOT NULL, phase TEXT NOT NULL, build TEXT NOT NULL,
      progress BLOB NOT NULL, revision INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS slot_control(
      port INTEGER PRIMARY KEY, fenced INTEGER NOT NULL DEFAULT 0, lastFinished INTEGER NOT NULL DEFAULT 0);
    CREATE TRIGGER IF NOT EXISTS slot_idle AFTER DELETE ON games BEGIN
      INSERT INTO slot_control(port,lastFinished) VALUES(OLD.port,unixepoch('subsec')*1000)
        ON CONFLICT(port) DO UPDATE SET lastFinished=excluded.lastFinished;
    END;
    CREATE TABLE IF NOT EXISTS snapshots(
      attempt TEXT PRIMARY KEY REFERENCES games ON DELETE CASCADE,
      checkpoint BLOB NOT NULL);
    CREATE TABLE IF NOT EXISTS launches(
      attempt TEXT PRIMARY KEY REFERENCES games ON DELETE CASCADE,
      launch BLOB NOT NULL);
    CREATE TABLE IF NOT EXISTS commands(
      id INTEGER PRIMARY KEY AUTOINCREMENT, attempt TEXT REFERENCES games ON DELETE CASCADE,
      request BLOB NOT NULL, result TEXT);
  `);
  return db;
}

// A kernel-backed SQLite write lock per port. Never infer death from a slow
// heartbeat. Only a replacement in the same slot can retire an interrupted job.
export function lockSlot(directory: string, first: number, count: number) {
  for (let port = first; port < first + count; port++) {
    const lock = new DatabaseSync(path.join(directory, port + '.lock'));
    try {
      lock.exec('BEGIN IMMEDIATE');
      return { port, lock };
    } catch (error) {
      lock.close();
      if ((error as { errcode?: number }).errcode !== 5) throw error;
    }
  }
  throw new Error('No free game worker slots');
}

export const buildId = process.env.GIT_SHA || 'development';
