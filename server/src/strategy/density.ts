import type { DatabaseSync } from 'node:sqlite';
import type { StrategyAnalysis, StrategyDensity, StrategyTimeline } from '@within-reason/shared';

const grid = 32;
const minutes = 6;
type Layer = 'hits' | 'buildings' | 'extractors';

export const densitySchema = `
  CREATE TABLE IF NOT EXISTS coverage (
    game TEXT PRIMARY KEY REFERENCES games(id), width INTEGER NOT NULL, height INTEGER NOT NULL,
    minutes INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS cells (
    game TEXT, seat INTEGER, minute INTEGER, layer TEXT, cell INTEGER,
    PRIMARY KEY(game, seat, minute, layer, cell),
    FOREIGN KEY(game, seat) REFERENCES seats(game, seat)
  ) WITHOUT ROWID;
`;

// Occupancy, never damage volume. Repeated events collapse before touching disk.
// Retain the seat so a later strategy edit needs no reprocessing.
export function indexDensity(db: DatabaseSync, game: StrategyAnalysis, timeline: StrategyTimeline) {
  const { width, height } = timeline;
  const count = Math.min(minutes, Math.floor((game.observed + 1 / Number(game.detail.fps)) / 60));
  db.prepare('INSERT INTO coverage VALUES (?,?,?,?)').run(game.id, width, height, count);
  const insert = db.prepare('INSERT INTO cells VALUES (?,?,?,?,?)');
  for (const player of timeline.players) {
    const seen = new Set<string>();
    function mark(layer: Layer, { seconds, x, z }: { seconds: number; x: number; z: number }) {
      const minute = Math.floor(seconds / 60);
      if (minute < 0 || minute >= count || x < 0 || z < 0 || x > width || z > height) return;
      const column = Math.min(grid - 1, Math.floor(x / width * grid));
      const row = Math.min(grid - 1, Math.floor(z / height * grid));
      const cell = row * grid + column;
      const key = layer + ':' + minute + ':' + cell;
      if (seen.has(key)) return;
      seen.add(key);
      insert.run(game.id, player.seat, minute, layer, cell);
    }
    for (const point of player.hits) mark('hits', point);
    for (const point of player.buildings) {
      mark('buildings', point);
      if (point.role === 'economy.extractor') mark('extractors', point);
    }
  }
}

export function readDensity(db: DatabaseSync, map: string, strategy?: string): StrategyDensity | undefined {
  const args = strategy === undefined ? [map] : [map, strategy];
  // The analyzer allowlists each map revision and its exact dimensions.
  const coverage = db.prepare(`SELECT c.width,c.height,c.minutes,min(c.game) id,count(*) n
    FROM games g JOIN coverage c ON c.game=g.id WHERE g.map=?
    ${strategy === undefined ? '' : 'AND EXISTS (SELECT 1 FROM evidence WHERE strategy=? AND game=g.id)'}
    GROUP BY c.width,c.height,c.minutes ORDER BY c.minutes DESC`).all(...args);
  const first = coverage[0];
  if (!first || coverage.some(c => c.width !== first.width || c.height !== first.height)) return;
  const windows: StrategyDensity['windows'] = Array.from({ length: minutes }, (_, minute) => ({
    start: minute * 60, end: (minute + 1) * 60,
    games: coverage.reduce((n, c) => n + (Number(c.minutes) > minute ? Number(c.n) : 0), 0),
    hits: [], buildings: [], extractors: [],
  }));
  const cells = db.prepare(`SELECT c.minute,c.layer,c.cell,count(DISTINCT c.game) n
    FROM games g JOIN cells c ON g.id=c.game
    ${strategy === undefined ? '' : 'JOIN evidence e ON e.game=c.game AND e.seat=c.seat'}
    WHERE g.map=? ${strategy === undefined ? '' : 'AND e.strategy=?'}
    GROUP BY c.minute,c.layer,c.cell ORDER BY c.minute,c.layer,c.cell`);
  for (const row of cells.iterate(...args)) {
    const cell = Number(row.cell);
    windows[Number(row.minute)][row.layer as Layer].push([cell % grid, Math.floor(cell / grid), Number(row.n)]);
  }
  return { map, gameId: String(first.id), width: Number(first.width), height: Number(first.height), grid, windows };
}
