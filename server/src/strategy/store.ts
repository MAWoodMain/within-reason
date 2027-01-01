import { randomUUID } from 'node:crypto';
import { chmodSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import type {
  KnownStrategy, StrategyAnalysis, StrategyGame, StrategyInput, StrategyMap, StrategyPage,
  StrategyQuery, StrategySeat,
} from '@within-reason/shared';
import { densitySchema, indexDensity, readDensity } from './density.js';
import { timeline } from './timeline.js';
import { detectPatterns } from './patterns.js';

// Vitest 2 strips the mandatory node: prefix on SQLite imports.
const { DatabaseSync } = process.getBuiltinModule('node:sqlite');

const schema = `
  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = 3000;
  CREATE TABLE IF NOT EXISTS games (
    id TEXT PRIMARY KEY, map TEXT NOT NULL, summary TEXT NOT NULL,
    search TEXT NOT NULL, analysis TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS games_map ON games(map);
  CREATE TABLE IF NOT EXISTS seats (
    game TEXT REFERENCES games(id), seat INTEGER, PRIMARY KEY(game,seat)
  );
  CREATE TABLE IF NOT EXISTS strategies (
    id TEXT PRIMARY KEY, revision INTEGER NOT NULL, name TEXT NOT NULL,
    body TEXT NOT NULL, search TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS evidence (
    strategy TEXT REFERENCES strategies(id), game TEXT, seat INTEGER,
    FOREIGN KEY(game,seat) REFERENCES seats(game,seat),
    PRIMARY KEY(strategy,game,seat)
  );
  CREATE INDEX IF NOT EXISTS evidence_game ON evidence(game,strategy);
`;

export class StrategyStoreError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

function invalid(message: string): never {
  throw new StrategyStoreError(400, message);
}

function text(value: unknown, field: string, max: number): string {
  if (typeof value !== 'string' || !value.trim() || value.length > max ||
      /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)) {
    invalid(`Expected ${field} to be text of length 1–${max}.`);
  }
  return value.trim();
}

function record(value: unknown, keys: string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).some(k => !keys.includes(k))) invalid('Unexpected strategy fields.');
  return value as Record<string, unknown>;
}

function parseInput(value: unknown) {
  const item = record(value, ['id', 'revision', 'name', 'description', 'tags', 'steps', 'evidence']);
  if (!Array.isArray(item.tags) || item.tags.length > 20) invalid('Expected at most 20 tags.');
  if (!Array.isArray(item.steps) || !item.steps.length || item.steps.length > 40) invalid('Expected 1–40 steps.');
  if (!Array.isArray(item.evidence) || !item.evidence.length || item.evidence.length > 1000) {
    invalid('Expected 1–1000 evidence references.');
  }
  const seen = new Set<string>();
  const evidence = item.evidence.map(value => {
    const ref = record(value, ['gameId', 'seat']);
    const gameId = text(ref.gameId, 'gameId', 100);
    const seat = ref.seat;
    if (typeof seat !== 'number' || !Number.isSafeInteger(seat) || seat < 0) invalid('Invalid evidence seat.');
    const key = gameId + ':' + seat;
    if (seen.has(key)) invalid('Duplicate evidence.');
    seen.add(key);
    return { gameId, seat };
  });
  const body: StrategyInput = {
    name: text(item.name, 'name', 100),
    description: text(item.description, 'description', 3000),
    tags: [...new Set(item.tags.map(t => text(t, 'tag', 48)))],
    steps: item.steps.map(s => text(s, 'step', 400)),
    evidence,
  };
  const id = item.id === undefined ? undefined : text(item.id, 'id', 100);
  if (id?.startsWith('auto-')) invalid('Detected patterns are read-only.');
  if (id ? !Number.isSafeInteger(item.revision) || Number(item.revision) < 1 : item.revision !== undefined) {
    invalid('Updates require an id and current revision.');
  }
  return { id, revision: item.revision, body };
}

function filters(query: StrategyQuery, strategies: boolean) {
  const { limit = 25, offset = 0 } = query;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100 ||
      !Number.isSafeInteger(offset) || offset < 0) invalid('Invalid pagination.');
  const conditions: string[] = [];
  const args: string[] = [];
  if (query.map !== undefined) {
    conditions.push('g.map = ?');
    args.push(text(query.map, 'map', 200));
  }
  if (query.strategy !== undefined) {
    conditions.push(strategies ? 's.id = ?' : 'EXISTS (SELECT 1 FROM evidence WHERE game=g.id AND strategy=?)');
    args.push(text(query.strategy, 'strategy', 100));
  }
  if (query.q !== undefined) {
    conditions.push(strategies ? 'instr(s.search,?) > 0' : 'instr(g.search,?) > 0');
    args.push(text(query.q, 'query', 200).toLowerCase());
  }
  return { where: conditions.length ? conditions.join(' AND ') : '1', args, limit, offset };
}

// Project known fields explicitly. Analysis versions may add machine-only fields.
function publicSeat(p: StrategySeat): StrategySeat {
  const { seat, faction, rating, uncertainty, won, factory, factorySeconds, armedSeconds,
    damageSeconds, extractors180, metal180 } = p;
  return { seat, faction, rating, uncertainty, won, factory, factorySeconds, armedSeconds,
    damageSeconds, extractors180, metal180, opening: p.opening.map(({ unit, seconds }) => ({ unit, seconds })) };
}

export class StrategyStore {
  readonly db;

  constructor(file: string) {
    if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(file);
    this.db.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL');
    try {
      if (file !== ':memory:') chmodSync(file, 0o600);
      this.db.exec(schema + densitySchema);
    } catch (error) {
      this.db.close();
      throw error;
    }
  }

  close() {
    if (this.db.isOpen) this.db.close();
  }

  private transaction<T>(write: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = write();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  // Called only with the deterministic analyzer's output, never raw request JSON.
  importGames(games: StrategyAnalysis[]) {
    return this.transaction(() => {
      let inserted = 0;
      const prior = this.db.prepare('SELECT summary,analysis FROM games WHERE id=?');
      const add = this.db.prepare('INSERT INTO games(id,map,summary,search,analysis) VALUES (?,?,?,?,?)');
      const seat = this.db.prepare('INSERT INTO seats VALUES (?,?)');
      for (const game of games) {
        const { id, map, build, duration, observed, version, split, detail } = game;
        const players = game.players.map(publicSeat);
        const summary = JSON.stringify({ id, map, build, duration, observed, players });
        const analysis = JSON.stringify({ version, split, detail });
        const existing = prior.get(id);
        if (existing) {
          if (existing.summary !== summary || existing.analysis !== analysis) {
            throw new StrategyStoreError(409, 'A game ID already exists with different analysis.');
          }
          continue;
        }
        const search = [id, map, build, ...players.flatMap(p => [
          p.faction, p.factory, ...p.opening.map(unit => unit.unit),
        ])].join('\n').toLowerCase();
        add.run(id, map, summary, search, analysis);
        for (const p of players) seat.run(id, p.seat);
        if (version === 'padl-duel-1' && Array.isArray(detail.players)) {
          indexDensity(this.db, game, timeline(game));
        }
        for (const pattern of detectPatterns(game)) {
          if (!/^auto-[a-z0-9-]{1,95}$/.test(pattern.id) ||
              pattern.evidence.some(ref => ref.gameId !== game.id)) throw new Error('Invalid detected pattern.');
          this.write(pattern.id, pattern, true);
        }
        inserted++;
      }
      return { inserted, skipped: games.length - inserted };
    });
  }

  private write(id: string, input: StrategyInput, automatic: boolean) {
    const { name, description, steps, tags, evidence } = input;
    const body = JSON.stringify({ name, description, steps, tags });
    const search = [name, description, ...steps, ...tags].join('\n').toLowerCase();
    this.db.prepare(`INSERT INTO strategies(id,revision,name,body,search) VALUES (?,1,?,?,?)
      ON CONFLICT(id) DO UPDATE SET revision=revision+1,name=excluded.name,
        body=excluded.body,search=excluded.search`).run(id, name, body, search);
    // A manual revision replaces the full evidence set. Detectors accumulate new games.
    if (!automatic) this.db.prepare('DELETE FROM evidence WHERE strategy=?').run(id);
    const link = this.db.prepare('INSERT INTO evidence VALUES (?,?,?)');
    const exists = this.db.prepare('SELECT 1 FROM seats WHERE game=? AND seat=?');
    for (const ref of evidence) {
      if (!exists.get(ref.gameId, ref.seat)) invalid('Unknown game or seat in evidence.');
      link.run(id, ref.gameId, ref.seat);
    }
  }

  save(value: unknown): KnownStrategy {
    const { id, revision, body } = parseInput(value);
    return this.transaction(() => {
      if (id) {
        const prior = this.db.prepare('SELECT revision FROM strategies WHERE id=?').get(id);
        if (!prior) throw new StrategyStoreError(404, 'Unknown strategy.');
        if (prior.revision !== revision) throw new StrategyStoreError(409, 'Stale strategy revision.');
      }
      const key = id ?? randomUUID();
      this.write(key, body, false);
      return this.strategy(key)!;
    });
  }

  density(map: string, strategy?: string) {
    return readDensity(this.db, text(map, 'map', 200),
      strategy === undefined ? undefined : text(strategy, 'strategy', 100));
  }

  maps(): StrategyMap[] {
    const maps = new Map<string, StrategyMap>();
    for (const row of this.db.prepare('SELECT map,count(*) games FROM games GROUP BY map ORDER BY map').all()) {
      const map = String(row.map);
      maps.set(map, { map, games: Number(row.games), strategies: [] });
    }
    const counts = this.db.prepare(`SELECT g.map,s.id,s.name,count(DISTINCT g.id) games FROM games g
      JOIN evidence e ON g.id=e.game JOIN strategies s ON e.strategy=s.id
      GROUP BY g.map,s.id ORDER BY games DESC,s.name,s.id`);
    for (const row of counts.all()) {
      maps.get(String(row.map))!.strategies.push({
        id: String(row.id), name: String(row.name), games: Number(row.games),
      });
    }
    return [...maps.values()];
  }

  strategy(id: string, evidenceLimit = -1): KnownStrategy | undefined {
    const row = this.db.prepare(`SELECT revision,body,
      (SELECT count(*) FROM evidence WHERE strategy=s.id) evidenceCount
      FROM strategies s WHERE id=?`).get(id);
    if (!row) return;
    const evidence = this.db.prepare(`SELECT game,seat FROM evidence
      WHERE strategy=? ORDER BY game,seat LIMIT ?`).all(id, evidenceLimit).map(e => ({ gameId: String(e.game), seat: Number(e.seat) }));
    const maps = this.db.prepare(`SELECT g.map,count(DISTINCT g.id) games,
      (SELECT count(*) FROM games WHERE map=g.map) total
      FROM games g JOIN evidence e ON e.game=g.id
      WHERE e.strategy=? GROUP BY g.map ORDER BY games DESC,g.map`).all(id)
      .map(m => ({ map: String(m.map), games: Number(m.games), total: Number(m.total) }));
    return { ...JSON.parse(String(row.body)), id, revision: Number(row.revision), evidence, evidenceCount: Number(row.evidenceCount), maps };
  }

  strategies(query: StrategyQuery = {}): StrategyPage<KnownStrategy> {
    const { where, args, limit, offset } = filters(query, true);
    const from = `FROM strategies s JOIN evidence e ON e.strategy=s.id JOIN games g ON g.id=e.game WHERE ${where}`;
    const total = Number(this.db.prepare('SELECT count(DISTINCT s.id) n ' + from).get(...args)!.n);
    const rows = this.db.prepare(`SELECT s.id ${from} GROUP BY s.id
      ORDER BY count(DISTINCT g.id) DESC,s.name,s.id LIMIT ? OFFSET ?`).all(...args, limit, offset);
    return { total, items: rows.map(row => this.strategy(String(row.id), 25)!) };
  }

  private links(id: string): StrategyGame['strategies'] {
    return this.db.prepare(`SELECT s.id,s.name,s.revision,e.seat FROM evidence e
      JOIN strategies s ON e.strategy=s.id WHERE e.game=? ORDER BY e.seat,s.name,s.id`).all(id)
      .map(row => ({ id: String(row.id), name: String(row.name), revision: Number(row.revision), seat: Number(row.seat) }));
  }

  private project(id: string, summary: string): StrategyGame {
    return { ...JSON.parse(summary), strategies: this.links(id) };
  }

  game(id: string): StrategyGame | undefined {
    const row = this.db.prepare('SELECT summary FROM games WHERE id=?').get(id);
    return row && this.project(id, String(row.summary));
  }

  analysis(id: string, links?: StrategyGame['strategies']): StrategyAnalysis | undefined {
    const row = this.db.prepare('SELECT summary,analysis FROM games WHERE id=?').get(id);
    return row && { ...JSON.parse(String(row.summary)), ...JSON.parse(String(row.analysis)), strategies: links ?? this.links(id) };
  }

  games(query: StrategyQuery = {}): StrategyPage<StrategyGame> {
    const { where, args, limit, offset } = filters(query, false);
    const total = Number(this.db.prepare(`SELECT count(*) n FROM games g WHERE ${where}`).get(...args)!.n);
    const rows = this.db.prepare(`SELECT id,summary FROM games g WHERE ${where}
      ORDER BY id LIMIT ? OFFSET ?`).all(...args, limit, offset);
    return { total, items: rows.map(row => this.project(String(row.id), String(row.summary))) };
  }

  export(query: StrategyQuery = {}): Iterable<StrategyAnalysis> {
    const { where, args } = filters(query, false);
    // Freeze mutable labels and membership in one read. Immutable game analyses
    // stream individually without holding a SQLite cursor across HTTP backpressure.
    const snapshot = new Map<string, StrategyGame['strategies']>();
    const rows = this.db.prepare(`SELECT g.id game,s.id,s.name,s.revision,e.seat
      FROM games g LEFT JOIN evidence e ON e.game=g.id LEFT JOIN strategies s ON s.id=e.strategy
      WHERE ${where} ORDER BY g.id,e.seat,s.name,s.id`);
    for (const row of rows.iterate(...args)) {
      const id = String(row.game);
      if (!snapshot.has(id)) snapshot.set(id, []);
      if (row.id !== null) snapshot.get(id)!.push({
        id: String(row.id), name: String(row.name), revision: Number(row.revision), seat: Number(row.seat),
      });
    }
    const store = this;
    return (function* () {
      for (const [id, links] of snapshot) yield store.analysis(id, links)!;
    })();
  }
}
