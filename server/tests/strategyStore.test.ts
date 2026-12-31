import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import type { StrategyAnalysis } from '@within-reason/shared';
import { test, expect } from 'vitest';
import { StrategyStore, StrategyStoreError } from '../src/strategy/store.js';

function game(id: string, map = 'Ravaged', extractors180 = 6): StrategyAnalysis {
  return {
    id, map, observed: 360, duration: 900, build: 'test', version: 'study',
    split: 'development', detail: { marker: 'machine-only' }, strategies: [],
    players: [0, 1].map(seat => ({
      seat, faction: 'arm', won: seat === 1, rating: 23, uncertainty: 4, factory: 'armlab',
      factorySeconds: 61, armedSeconds: 70, damageSeconds: null, extractors180, metal180: null,
      opening: [{ unit: 'armflea', seconds: 70 }],
    })),
  };
}

const strategy = {
  name: 'Early pressure', tags: ['wing'], steps: ['Produce Fleas.'],
  description: 'Observed on both approaches.',
  evidence: [{ gameId: 'a', seat: 0 }, { gameId: 'a', seat: 1 }, { gameId: 'c', seat: 0 }],
};

test('disk persistence, distinct-game counts across seats and reviewed analyses only on the machine interface', () => {
  const dir = mkdtempSync(join(tmpdir(), 'strategy-test-'));
  const file = join(dir, 'strategy.sqlite');
  let store = new StrategyStore(file);
  try {
    const a = game('a');
    Object.assign(a.players[0], { extra: 'machine-only' });
    expect(store.importGames([a, a, game('b', 'Ravaged', 4), game('c', 'Comet')]))
      .toEqual({ inserted: 3, skipped: 1 });
    const saved = store.save(strategy);
    store.close();
    store = new StrategyStore(file);
    expect(store.strategy(saved.id)).toEqual(saved);
    expect(saved.maps).toEqual([
      { map: 'Comet', games: 1, total: 1 },
      { map: 'Ravaged', games: 1, total: 2 },
    ]);
    const ravaged = store.maps().find(m => m.map === 'Ravaged')!;
    expect(ravaged.games).toBe(2);
    expect(ravaged.strategies.map(s => s.games)).toEqual([1, 1]);
    expect(store.games({ map: 'Ravaged', strategy: saved.id }).items.map(g => g.id)).toEqual(['a']);
    expect(store.strategies({ q: 'WING', map: 'Comet' }).items).toEqual([saved]);
    expect(store.strategies({ q: 'Wing', map: 'Onyx' }).total).toBe(0);
    expect(store.games({ q: 'ArmFLEA', limit: 1, offset: 1 }).items[0].id).toBe('b');
    expect(store.games({ q: '%' }).total).toBe(0);
    expect(JSON.stringify(store.games())).not.toMatch(/machine-only|development/);
    expect(store.analysis('a')?.detail).toEqual(a.detail);
    expect([...store.export({ strategy: saved.id, limit: 1 })].map(g => g.id)).toEqual(['a', 'c']);
    expect(store.importGames([a])).toEqual({ inserted: 0, skipped: 1 });
    const auto = store.strategies({ q: 'six extractors' }).items[0];
    expect(auto.evidence).toHaveLength(4);
    expect(() => store.save({ ...strategy, id: auto.id, revision: auto.revision })).toThrow('read-only');
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('rollback on conflicting imports and stale or invalid evidence replacements', () => {
  const store = new StrategyStore(':memory:');
  try {
    store.importGames([game('a'), game('c')]);
    const before = store.maps();
    expect(() => store.importGames([game('b'), game('a', 'Other')])).toThrow('already exists');
    expect(store.maps()).toEqual(before);
    expect(store.game('b')).toBeUndefined();
    const saved = store.save(strategy);
    const edit = { ...strategy, id: saved.id, revision: saved.revision };
    for (const invalid of [
      { name: ' ' }, { tags: [null] }, { steps: [] }, { evidence: [] }, { unexpected: {} },
      { evidence: [{ gameId: 'a', seat: 0 }, { gameId: 'a', seat: 0 }] },
      { evidence: [{ gameId: 'a', seat: 1 }, { gameId: 'c', seat: 9 }] },
      { evidence: [{ gameId: 'missing', seat: 0 }] },
    ]) {
      expect(() => store.save({ ...edit, ...invalid })).toThrow(StrategyStoreError);
      expect(store.strategy(saved.id)).toEqual(saved);
    }
    const next = store.save({ ...edit, evidence: [{ gameId: 'a', seat: 1 }] });
    expect(next.revision).toBe(2);
    expect(store.games({ strategy: saved.id }).total).toBe(1);
    expect(() => store.save(edit)).toThrow('Stale');
    expect(store.strategy(next.id)).toEqual(next);
    for (const query of [{ limit: 0 }, { limit: 101 }, { offset: -1 }]) {
      expect(() => store.games(query)).toThrow(StrategyStoreError);
    }
  } finally {
    store.close();
  }
});

test('paginated results cap references and slow exports see a consistent strategy revision', () => {
  const store = new StrategyStore(':memory:');
  try {
    store.importGames(Array.from({ length: 15 }, (_, i) => game('g' + i)));
    const preview = store.strategies().items[0];
    expect(preview.evidenceCount).toBe(30);
    expect(preview.evidence).toHaveLength(25);
    expect(store.strategy(preview.id)?.evidence).toHaveLength(30);
    const saved = store.save({ ...strategy, evidence: ['g1', 'g2'].map(gameId => ({ gameId, seat: 1 })) });
    const iterator = store.export({ strategy: saved.id })[Symbol.iterator]();
    expect(iterator.next().value.id).toBe('g1');
    store.save({ ...strategy, id: saved.id, revision: saved.revision, name: 'Edited',
      evidence: [{ gameId: 'g3', seat: 0 }] });
    const old = iterator.next().value;
    expect(old.id).toBe('g2');
    expect(old.strategies).toContainEqual({ id: saved.id, name: saved.name, seat: 1, revision: 1 });
    expect(iterator.next().done).toBe(true);
    expect([...store.export({ strategy: saved.id })].map(g => g.id)).toEqual(['g3']);
  } finally {
    store.close();
  }
});

function spatialGame(id: string, observed: number): StrategyAnalysis {
  const hit = { x: 800, z: 400, seconds: 59, amount: 20, target: 'armmex' };
  return {
    ...game(id), observed, version: 'padl-duel-1',
    detail: {
      fps: 30, dimensions: [1600, 800],
      players: [0, 1].map(seat => ({
        seat, spawn: null, losses: [], samples: [], crossings: [],
        builds: [
          { id: 1, seconds: 60, x: 1600, z: 800, role: 'economy.extractor', unit: 'armmex' },
          { id: 2, seconds: 15, x: 0, z: 0, role: 'factory.bot', unit: 'armlab' },
        ],
        pressure: seat === 0 ? [hit, hit] : [hit, { ...hit, x: 150 }, { ...hit, x: -50 }],
      })),
    },
  };
}

test('density counts distinct games per cell and filters by evidence seat with full-window coverage', () => {
  const store = new StrategyStore(':memory:');
  try {
    const games = [spatialGame('a', 360), spatialGame('b', 65), spatialGame('c', 59)];
    store.importGames([...games, { ...games[0], id: 'd', map: 'Ravaged v2' }]);
    const all = store.density('Ravaged')!;
    expect(all.gameId).toBe('a');
    expect(all.windows.map(w => w.games)).toEqual([2, 1, 1, 1, 1, 1]);
    expect(all.windows[0].hits).toEqual([[3, 16, 2], [16, 16, 2]]);
    expect(all.windows[0].buildings).toEqual([[0, 0, 2]]);
    expect(all.windows[0].extractors).toEqual([]);
    expect(all.windows[1].buildings).toEqual([[31, 31, 1]]);
    expect(all.windows[1].extractors).toEqual([[31, 31, 1]]);
    const saved = store.save({ ...strategy, evidence: [{ gameId: 'a', seat: 0 }] });
    expect(store.density('Ravaged', saved.id)?.windows[0].hits).toEqual([[16, 16, 1]]);
    store.save({ ...strategy, id: saved.id, revision: 1, evidence: [{ gameId: 'b', seat: 1 }] });
    const filtered = store.density('Ravaged', saved.id)!;
    expect(filtered.windows[0].hits).toEqual([[3, 16, 1], [16, 16, 1]]);
    expect(filtered.windows[1].games).toBe(0);
    expect(store.density('Ravaged v2', saved.id)).toBeUndefined();
  } finally {
    store.close();
  }
});

test('density stays sparse and capped at six minutes across a full import batch', () => {
  const store = new StrategyStore(':memory:');
  try {
    store.importGames(Array.from({ length: 250 }, (_, i) => spatialGame('g' + i, 1800)));
    const result = store.density('Ravaged')!;
    expect(result.windows).toHaveLength(6);
    expect(result.windows[0].hits).toEqual([[3, 16, 250], [16, 16, 250]]);
    expect(JSON.stringify(result).length).toBeLessThan(1024);
  } finally {
    store.close();
  }
});
