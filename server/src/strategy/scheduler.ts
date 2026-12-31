import type { ReplayJob, ReplayCandidate, ReplayDiscovery, ReplaySettings, ReplayQueueStatus } from '@within-reason/shared';
import { randomUUID, createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import duelMaps from './duelMaps.json' with { type: 'json' };
import { StrategyStoreError } from './store.js';

const minute = 60_000;
const day = 1440 * minute;
const maxQueue = 500;

function invalid(message: string): never {
  throw new StrategyStoreError(400, message);
}

function record(value: unknown, keys: string[]) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).some(k => !keys.includes(k))) invalid('Unexpected scheduler fields.');
  return value as Record<string, unknown>;
}

function number(value: unknown, min: number, max: number) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    invalid('Invalid scheduler number.');
  }
  return value;
}

function integer(value: unknown, min: number, max: number) {
  if (!Number.isSafeInteger(value)) invalid('Expected integer scheduler setting.');
  return number(value, min, max);
}

const acceptedBuilds = new Set(['32018-ad135b9', '32071-e1cbffe', '32159-bd98fc0',
  '32235-f9206a9', '32279-1d0dc3b', '32317-cc6cdd6'].map(build => 'Beyond All Reason test-' + build));

function label(value: unknown) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9 _.,+()'-]{1,80}$/.test(value) || !value.trim()) {
    invalid('Invalid review label.');
  }
  return value;
}

function id(value: unknown) {
  if (typeof value !== 'string' || !/^[a-f0-9]{24}$/.test(value)) invalid('Invalid pseudonym.');
  return value;
}

function validateDiscovery(input: unknown): ReplayDiscovery {
  const r = record(input, ['candidates', 'quarantine', 'reviews']);
  if (!Array.isArray(r.candidates) || r.candidates.length > 400 ||
      !Array.isArray(r.reviews) || r.reviews.length > 25) invalid('Invalid discovery batch.');
  const counts = record(r.quarantine, ['unknown_engine', 'unknown_build', 'unknown_map', 'invalid_metadata']);
  const quarantine = Object.fromEntries(Object.entries(counts).map(([k, v]) => [k, integer(v, 0, 1e9)]));
  const reviews = r.reviews.map(item => {
    const row = record(item, ['map', 'build', 'count']);
    return { map: label(row.map), build: label(row.build), count: integer(row.count, 1, 1e9) };
  });
  const candidates = r.candidates.map(item => {
    const row = record(item, ['id', 'map', 'playerKey', 'duration', 'build', 'rating', 'uncertainty']);
    const map = label(row.map), build = label(row.build);
    if (!Object.hasOwn(duelMaps, map) || !acceptedBuilds.has(build)) invalid('Unreviewed map or build.');
    return { map, build, id: id(row.id), playerKey: id(row.playerKey), duration: number(row.duration, 365, 1e6),
      rating: number(row.rating, 0, 500), uncertainty: number(row.uncertainty, 0, 500) };
  });
  return { candidates, quarantine, reviews };
}

type State = Pick<ReplayQueueStatus, 'settings' | 'lastScan' | 'quarantine' | 'reviews' | 'recent'> & {
  nextScan: number; started: number; expires: number; job: ReplayJob | null;
};

function initialState(): State {
  return {
    settings: { enabled: false, minRating: 31.8, intervalMinutes: 360, dailyLimit: 12 },
    lastScan: null, nextScan: 0, started: 0, expires: 0, job: null, quarantine: {}, reviews: [], recent: [],
  };
}

function requireJob(s: State, lease: string, kind?: ReplayJob['kind']) {
  if (!s.job || s.job.lease !== lease || (kind && s.job.kind !== kind)) {
    throw new StrategyStoreError(409, 'No matching active replay lease.');
  }
  return s.job;
}

// The 120 original study games used non-contiguous D000–D150 keys. Check indexed rows
// against a conservative signature rather than scanning every stored analysis.
const ordinalIds = Array.from({ length: 151 }, (_, i) =>
  createHash('sha256').update('bar-duel:D' + String(i).padStart(3, '0')).digest('hex').slice(0, 24));

const schema = `
  CREATE TABLE IF NOT EXISTS replay_scheduler (
    id INTEGER PRIMARY KEY CHECK(id=1), state TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS replay_queue (
    id TEXT PRIMARY KEY, metadata TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
    ready INTEGER NOT NULL, quarantined INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS replay_history (
    id INTEGER PRIMARY KEY, at INTEGER NOT NULL, player TEXT, reason TEXT
  );
  CREATE INDEX IF NOT EXISTS replay_history_at ON replay_history(at);
`;

const leaseMs = 20_000;
const jobMs = 15 * minute;

// Every transition reloads the singleton lease under a SQLite writer lock.
// Network requests and the (separate, idempotent) import never hold this lock.
export class ReplayScheduler {
  constructor(private readonly db: DatabaseSync, private readonly now: () => number = Date.now) {
    db.exec(schema);
    db.prepare('INSERT OR IGNORE INTO replay_scheduler VALUES(1,?)').run(JSON.stringify(initialState()));
  }

  private change<T>(apply: (state: State, now: number) => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const saved = String(this.db.prepare('SELECT state FROM replay_scheduler WHERE id=1').get()!.state);
      const state = JSON.parse(saved) as State;
      const now = this.now();
      if (state.job && state.expires <= now) this.failure(state, now, 'timeout');
      const result = apply(state, now);
      const updated = JSON.stringify(state);
      if (saved !== updated) this.db.prepare('UPDATE replay_scheduler SET state=? WHERE id=1').run(updated);
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  private lastSeen: number | null = null;
  private storageBytes: number | null = null;

  seen(storageBytes: number) {
    this.storageBytes = integer(storageBytes, 0, Number.MAX_SAFE_INTEGER);
    this.lastSeen = this.now();
  }

  interrupt() {
    if (this.db.prepare("SELECT 1 FROM replay_scheduler WHERE json_extract(state,'$.job') IS NOT NULL").get()) {
      this.change(s => { s.job = null; });
    }
  }

  current(lease: string): ReplayJob | null {
    return this.change(s => s.job?.lease === lease ? s.job : null);
  }

  heartbeat(lease: string): boolean {
    return this.change((s, now) => {
      if (!s.job || s.job.lease !== lease) return false;
      this.lastSeen = now;
      s.expires = Math.min(now + leaseMs, s.started + jobMs);
      return true;
    });
  }

  private metadata(id: string): ReplayCandidate | null {
    const row = this.db.prepare('SELECT metadata FROM replay_queue WHERE id=?').get(id);
    return row ? JSON.parse(String(row.metadata)) as ReplayCandidate : null;
  }

  candidate(lease: string): ReplayCandidate | null {
    const job = this.current(lease);
    return job?.kind === 'observe' ? this.metadata(job.id) : null;
  }

  configure(input: ReplaySettings) {
    const r = record(input, ['enabled', 'minRating', 'intervalMinutes', 'dailyLimit']);
    if (typeof r.enabled !== 'boolean') invalid('Expected enabled flag.');
    const settings = {
      enabled: r.enabled, minRating: number(r.minRating, 0, 100),
      intervalMinutes: integer(r.intervalMinutes, 30, 10080), dailyLimit: integer(r.dailyLimit, 1, 100),
    };
    this.change((s, now) => {
      if (s.settings.minRating !== settings.minRating) {
        this.db.prepare("DELETE FROM replay_queue WHERE quarantined=0 AND json_extract(metadata,'$.rating') < ?")
          .run(settings.minRating);
        s.nextScan = now;
      } else if (s.lastScan !== null && s.settings.intervalMinutes !== settings.intervalMinutes) {
        s.nextScan = s.lastScan + settings.intervalMinutes * minute;
      }
      s.settings = settings;
      s.job = null;
    });
  }

  scan() {
    this.change((s, now) => {
      if (!s.settings.enabled) throw new StrategyStoreError(409, 'Enable the scheduler first.');
      s.nextScan = now;
    });
  }

  private totals(now: number) {
    const row = this.db.prepare(`SELECT
      COUNT(*) FILTER(WHERE reason IS NULL AND at>=?) AS today,
      COUNT(*) FILTER(WHERE reason IS NULL) AS imported,
      COUNT(reason) AS failed FROM replay_history WHERE at>=?`).get(now - now % day, now - day)!;
    return { importedToday: Number(row.today), imported24h: Number(row.imported), failed24h: Number(row.failed) };
  }

  // Pick scarce maps, prefer high conservative ratings and avoid repeatedly
  // representing a single player. Recompute after every import so priorities
  // reflect manual additions and concurrently completed observations.
  private rank(now: number) {
    const coverage = new Map(this.db.prepare('SELECT map, COUNT(*) AS n FROM games GROUP BY map')
      .all().map(r => [String(r.map), Number(r.n)]));
    const repeats = new Map(this.db.prepare(`SELECT player, COUNT(*) AS n FROM replay_history
      WHERE player IS NOT NULL AND at>=? GROUP BY player`).all(now-day*7).map(r => [String(r.player), Number(r.n)]));
    const rows = this.db.prepare(`SELECT metadata, ready, attempts FROM replay_queue q
      WHERE quarantined=0 AND NOT EXISTS(SELECT 1 FROM games g WHERE g.id=q.id)`).all();
    return rows.map(r => {
      const c = JSON.parse(String(r.metadata)) as ReplayCandidate;
      const score = c.rating - Math.min(c.uncertainty, 10) * 0.5
        - Math.log2(1 + (coverage.get(c.map) ?? 0)) * 6
        - (repeats.get(c.playerKey) ?? 0) * 15 - Number(r.attempts) * 5;
      return { c, score, ready: Number(r.ready) };
    }).sort((a, b) => b.score - a.score || a.c.id.localeCompare(b.c.id));
  }

  claim(storageBytes: number): ReplayJob | null {
    this.seen(storageBytes);
    return this.change((s, now) => {
      if (!s.settings.enabled || s.job || this.totals(now).importedToday >= s.settings.dailyLimit) return null;
      const discover = now >= s.nextScan;
      const id = discover ? 'discover' : this.rank(now).find(r => r.ready <= now)?.c.id;
      if (!id) return null;
      s.started = now;
      s.expires = now + leaseMs;
      s.job = { id, lease: randomUUID(), minRating: s.settings.minRating, kind: discover ? 'discover' : 'observe' };
      return s.job;
    });
  }

  private recordEvent(s: State, now: number, reason: string, c?: ReplayCandidate | null) {
    s.recent.unshift({ time: now, kind: s.job!.kind, reason, map: c?.map ?? null });
    s.recent.length = Math.min(s.recent.length, 20);
    s.job = null;
    this.db.prepare('DELETE FROM replay_history WHERE at<?').run(now - 7 * day);
  }

  discovered(lease: string, payload: ReplayDiscovery) {
    const batch = validateDiscovery(payload);
    this.change((s, now) => {
      requireJob(s, lease, 'discover');
      const legacy = this.db.prepare(`SELECT summary FROM games WHERE id IN (${ordinalIds.map(() => '?')})`)
        .all(...ordinalIds).map(row => {
          const g = JSON.parse(String(row.summary));
          return { map: g.map, build: g.build, duration: g.duration,
            rating: Math.max(...g.players.map((p: {rating: number | null}) => p.rating ?? -1)) };
        });
      this.db.prepare(`DELETE FROM replay_queue WHERE (quarantined=1 AND ready<=?)
        OR EXISTS(SELECT 1 FROM games WHERE games.id=replay_queue.id)`).run(now);
      const add = this.db.prepare(`INSERT OR IGNORE INTO replay_queue(id,metadata,ready)
        SELECT ?,?,? WHERE NOT EXISTS(SELECT 1 FROM games WHERE id=?)`);
      for (const c of batch.candidates) {
        if (c.rating < s.settings.minRating || legacy.some(g => g.map === c.map && g.build === c.build &&
            g.duration === c.duration && Math.abs(g.rating - c.rating) < 0.011)) continue;
        add.run(c.id, JSON.stringify(c), now, c.id);
      }
      const remove = this.db.prepare('DELETE FROM replay_queue WHERE id=?');
      for (const item of this.rank(now).slice(maxQueue)) remove.run(item.c.id);
      s.lastScan = now;
      s.nextScan = now + s.settings.intervalMinutes * minute;
      s.quarantine = batch.quarantine;
      s.reviews = batch.reviews;
      this.recordEvent(s, now, 'discovered');
    });
  }

  private failure(s: State, now: number, reason: string) {
    const job = s.job!;
    const c = this.metadata(job.id);
    if (job.kind === 'discover') {
      s.nextScan = now + 15 * minute;
    } else {
      const attempts = Number(this.db.prepare('SELECT attempts FROM replay_queue WHERE id=?').get(job.id)!.attempts) + 1;
      const stop = attempts >= 3 || ['settings', 'stale', 'desync', 'lua_error', 'fatal'].includes(reason);
      this.db.prepare('UPDATE replay_queue SET attempts=?, ready=?, quarantined=? WHERE id=?')
        .run(attempts, now + (stop ? 30 * day : attempts * 5 * minute), Number(stop), job.id);
    }
    this.db.prepare('INSERT INTO replay_history(at, reason) VALUES(?,?)').run(now, reason);
    this.recordEvent(s, now, reason, c);
  }

  failed(lease: string, reason: string) {
    if (!['unavailable', 'settings', 'assets', 'stale', 'observer', 'desync', 'lua_error',
        'fatal', 'timeout', 'storage', 'worker'].includes(reason)) invalid('Unknown worker failure category.');
    this.change((s, now) => {
      requireJob(s, lease);
      this.failure(s, now, reason);
    });
  }

  completed(lease: string) {
    this.change((s, now) => {
      const job = requireJob(s, lease, 'observe');
      const c = this.metadata(job.id)!;
      if (!this.db.prepare('SELECT 1 FROM games WHERE id=?').get(job.id)) {
        throw new StrategyStoreError(409, 'Observation has not been imported.');
      }
      this.db.prepare('INSERT INTO replay_history(at,player) VALUES(?,?)').run(now, c.playerKey);
      this.db.prepare('DELETE FROM replay_queue WHERE id=?').run(job.id);
      this.recordEvent(s, now, 'imported', c);
    });
  }

  status(): ReplayQueueStatus {
    return this.change((s, now) => {
      const ranked = this.rank(now).filter(r => r.c.id !== s.job?.id);
      const quarantine = { ...s.quarantine };
      for (const r of this.db.prepare(`SELECT reason, COUNT(*) AS n FROM replay_history
        WHERE reason IS NOT NULL AND at>=? GROUP BY reason`).all(now-day)) {
        quarantine[String(r.reason)] = Number(r.n);
      }
      return {
        settings: s.settings, lastSeen: this.lastSeen, storageBytes: this.storageBytes,
        nextScan: s.settings.enabled ? s.nextScan || now : null, lastScan: s.lastScan,
        active: s.job ? { kind: s.job.kind, map: this.metadata(s.job.id)?.map ?? null, started: s.started } : null,
        queued: ranked.length, retrying: ranked.filter(r => r.ready > now).length,
        ...this.totals(now), quarantine, reviews: s.reviews, recent: s.recent,
        upcoming: ranked.filter(r => r.ready <= now).slice(0, 10)
          .map(({ c: { map, rating, uncertainty } }) => ({ map, rating, uncertainty })),
      };
    });
  }
}
