// Build one versioned counter dataset from successful --normal-arena --counters logs.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

function fields(line) {
  return Object.fromEntries(line.split(' ').map(pair => {
    const [key, raw] = pair.split('=');
    if (!key || raw === undefined) throw new Error('Invalid counter field');
    const value = raw === 'nil' ? null : raw === 'true' ? true : raw === 'false' ? false :
      raw && Number.isFinite(+raw) ? +raw : raw;
    return [key, value];
  }));
}

export function counterDatabase(logs) {
  const db = { version: 1, map: 'Full Metal Plate 1.7', support: 'none', formation: 'rows of seven', trials: [] };
  const keys = new Set();
  if (!logs.length) throw new Error('Supply at least one counter log');
  for (const log of logs) {
    const build = /^([\d.]+) (Beyond All Reason test-[\w-]+) /m.exec(log);
    const pack = /^Arena pack (\S+)/m.exec(log)?.[1];
    if (!build || !pack || !log.includes('WR_FACTIONS PASS counters') || /WR_FACTIONS FAIL|Sync error for/i.test(log)) {
      throw new Error('Incomplete counter log');
    }
    const definitions = {};
    const trials = [];
    for (const [, kind, line] of log.matchAll(/WR_FACTIONS counter (def|weapon|trial) ([^\r\n]+)/g)) {
      const row = fields(line);
      if (kind === 'def') definitions[row.id] = { ...row, weapons: [] };
      else if (kind === 'weapon') definitions[row.id].weapons.push(row);
      else trials.push(row);
    }
    if (Object.keys(definitions).length !== 8 || trials.length !== 144) throw new Error('Missing definitions or trials');
    const revision = createHash('sha256').update(JSON.stringify([db.version, build[1], build[2], pack, definitions])).digest('hex');
    if (db.revision && db.revision !== revision) throw new Error('Incompatible balance revisions');
    Object.assign(db, { revision, engine: build[1], build: build[2], pack, definitions });
    for (const trial of trials) {
      const { seed, basis, gap, dir, flank, left, right, aliveA, aliveB, lostA, lostB, frames } = trial;
      const key = JSON.stringify([seed, basis, gap, dir, flank, left, right]);
      if (keys.has(key)) throw new Error('Duplicate trial');
      keys.add(key);
      if (![seed, gap, aliveA, aliveB, lostA, lostB, frames].every(n => Number.isFinite(n) && n >= 0) ||
          ![1, -1].includes(dir) || ![0, 1].includes(flank) || !['metalCost', 'buildTime'].includes(basis)) {
        throw new Error('Invalid trial');
      }
      for (const [side, list] of [['A', left], ['B', right]]) {
        const units = list.split(',').map(id => definitions[id]);
        if (units.some(d => !d) || trial['alive' + side] > units.length ||
            trial['lost' + side] > trial['metal' + side] ||
            ['metal', 'work'].some(k => Math.round(units.reduce((sum, d) => sum + d[k], 0)) !== trial[k + side])) {
          throw new Error('Invalid force budget');
        }
      }
      db.trials.push({ ...trial, result: aliveB ? (aliveA ? 'timeout' : 'right') : (aliveA ? 'left' : 'mutual') });
    }
  }
  return db;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(counterDatabase(process.argv.slice(2).map(path => readFileSync(path, 'utf8'))), null, 2));
}
