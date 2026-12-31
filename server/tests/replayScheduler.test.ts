import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, expect, afterEach, beforeEach } from 'vitest';
import { StrategyStore } from '../src/strategy/store.js';
import { ReplayScheduler } from '../src/strategy/scheduler.js';

let now = Date.UTC(2026, 0, 1);
let store: StrategyStore;
beforeEach(() => { store = new StrategyStore(':memory:'); });
afterEach(() => {
  store.close();
  now = Date.UTC(2026, 0, 1);
});

const settings = { enabled: true, minRating: 31.8, intervalMinutes: 360, dailyLimit: 12 };
const first = { id: 'a'.repeat(24), playerKey: 'b'.repeat(24), rating: 45, uncertainty: 2,
  build: 'Beyond All Reason test-32018-ad135b9', duration: 920, map: 'Otago 1.43' };
const second = { ...first, id: 'c'.repeat(24), playerKey: 'd'.repeat(24), rating: 42 };
const payload = { candidates: [first, second], reviews: [], quarantine: { unknown_build: 4 } };

function insert(game: typeof first) {
  const summary = JSON.stringify({ ...game, players: [{rating: game.rating}, {rating: 15}] });
  store.db.prepare('INSERT INTO games VALUES(?,?,?, ?, ?)').run(game.id, game.map, summary, '', '{}');
}

function enable() {
  const s = new ReplayScheduler(store.db, () => now);
  s.configure(settings);
  return s;
}

test('lease and settings survive restart, preemption does not spend the retry budget', () => {
  const dir = mkdtempSync(join(tmpdir(), 'replay-scheduler-'));
  const path = join(dir, 'library.sqlite');
  try {
    store.close();
    store = new StrategyStore(path);
    let s = new ReplayScheduler(store.db, () => now);
    expect(s.claim(58)).toBeNull();
    expect(s.status()).toMatchObject({storageBytes: 58, lastSeen: now});
    expect(() => s.scan()).toThrow();
    s.configure(settings);
    const job = s.claim(0)!;
    store.close();
    store = new StrategyStore(path);
    s = new ReplayScheduler(store.db, () => now);
    expect(s.claim(0)).toBeNull();
    expect(s.heartbeat(job.lease)).toBe(true);
    s.discovered(job.lease, payload);
    const task = s.claim(0)!;
    expect(s.candidate(task.lease)).toEqual(first);
    expect(JSON.stringify(s.status())).not.toContain(first.playerKey);
    s.interrupt();
    expect(s.heartbeat(task.lease)).toBe(false);
    expect(() => s.failed(task.lease, 'timeout')).toThrow();
    expect(s.claim(0)).toMatchObject({ id: first.id });
    expect(s.status().failed24h).toBe(0);
    s.configure({...settings, enabled: false});
    expect(s.status().active).toBeNull();
    expect(s.claim(0)).toBeNull();
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('validation is atomic and rejects arbitrary identifiers, override builds and worker messages', () => {
  const s = enable();
  const scan = s.claim(0)!;
  for (const patch of [{ map:'unsupported' }, { playerKey:'raw' }, { account:'raw' },
    { rating: NaN }, { build:'unknown' }]) {
    expect(() => s.discovered(scan.lease, { ...payload, candidates: [first, { ...second, ...patch }] })).toThrow();
  }
  expect(() => s.discovered(scan.lease, { ...payload, quarantine: { raw: 2 } })).toThrow();
  expect(() => s.failed(scan.lease, 'secret')).toThrow();
  expect(() => s.configure({ ...settings, intervalMinutes: 0 })).toThrow();
  expect(s.status()).toMatchObject({ settings, queued: 0, active: {kind:'discover'} });
});

test('deduplicates ordinal study games and imports, rotates players and maps, enforces UTC cap', () => {
  const s = enable();
  s.configure({ ...settings, dailyLimit: 1 });
  const ordinal = createHash('sha256').update('bar-duel:D150').digest('hex').slice(0,24);
  insert({ ...first, id: ordinal, rating: 44.995 });
  insert(second);
  const repeated = { ...first, id:'e'.repeat(24), duration: 775 };
  const rare = { ...first, id:'f'.repeat(24), rating: 41, map: 'Wanderlust 2.1' };
  const fresh = { ...second, id:'1'.repeat(24), duration: 725 };
  const candidates = [first, second, repeated, rare, rare, fresh, { ...rare, id:'2'.repeat(24), rating: 30 }];
  s.discovered(s.claim(0)!.lease, { ...payload, candidates });
  expect(s.status().queued).toBe(3);
  const task = s.claim(0)!;
  expect(task.id).toBe(rare.id);
  expect(() => s.completed(task.lease)).toThrow();
  insert(rare);
  s.completed(task.lease);
  expect(s.claim(0)).toBeNull();
  expect(s.status()).toMatchObject({ importedToday:1, imported24h:1, queued:2 });
  now += 86400_001;
  s.discovered(s.claim(0)!.lease, { ...payload, candidates });
  expect(s.claim(0)?.id).toBe(fresh.id);
  expect(s.status().imported24h).toBe(0);
});

test('expiry backs off and becomes quarantine after three attempts, scan cannot revive a rejected match', () => {
  const s = enable();
  s.discovered(s.claim(0)!.lease, payload);
  const job = s.claim(0)!;
  now += 20_001;
  expect(s.heartbeat(job.lease)).toBe(false);
  expect(s.status()).toMatchObject({ retrying: 1, failed24h: 1 });
  s.failed(s.claim(0)!.lease, 'settings');
  expect(s.claim(0)).toBeNull();
  now += 300_000;
  s.failed(s.claim(0)!.lease, 'unavailable');
  now += 600_000;
  s.failed(s.claim(0)!.lease, 'worker');
  s.scan();
  s.discovered(s.claim(0)!.lease, payload);
  expect(s.status()).toMatchObject({ queued:0, failed24h:4, quarantine:{settings:1, unknown_build:4} });
});

test('overflow keeps high-rated candidates and leases expire even with ongoing heartbeats', () => {
  const s = enable();
  for (const start of [0, 400]) {
    const candidates = Array.from({length: 400}, (_, i) => ({
      ...first, id: (i + start).toString(16).padStart(24,'0'), rating: 32 + (i + start) / 100,
    }));
    s.scan();
    s.discovered(s.claim(0)!.lease, { ...payload, candidates });
  }
  expect(s.status().queued).toBe(500);
  const job = s.claim(0)!;
  expect(s.candidate(job.lease)?.rating).toBe(39.99);
  for (let i = 1; i < 90; i++) {
    now += 10_000;
    expect(s.heartbeat(job.lease)).toBe(true);
  }
  now += 10_000;
  expect(s.heartbeat(job.lease)).toBe(false);
  expect(s.status().failed24h).toBe(1);
});
