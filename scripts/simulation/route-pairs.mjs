// Within each seed and orientation compare queues, then change approach
// while holding the queue fixed. Only observed pairs enter each estimate.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { calibrationRows } from './calibration.mjs';

const comparisons = [
  ['one-hold', 'two-hold'],
  ['one-standard', 'two-standard'],
  ['one-outer', 'two-outer'],
  ['one-outer', 'one-standard'],
  ['two-outer', 'two-standard'],
];

export function routePairs(rows) {
  const pairs = new Map();
  for (const row of rows) {
    if (row.team !== 1) continue;
    const id = row.seed + '/' + row.reverse;
    const key = row.opening + '-' + row.approach;
    if (!pairs.has(id)) pairs.set(id, new Map());
    const group = pairs.get(id);
    if (row.faction !== 'dust' || group.has(key)) throw new Error('Expected unique Dust trials');
    group.set(key, row);
  }
  if (!pairs.size) throw new Error('Supply routed Dust trials');
  for (const [id, group] of pairs) {
    if (!pairs.has(id.split('/')[0] + '/0') || !pairs.has(id.split('/')[0] + '/1') ||
        comparisons.flat().some(key => !group.has(key))) throw new Error('Incomplete matrix at ' + id);
  }
  const result = [];
  for (const [left, right] of comparisons) {
    for (const metric of ['worker', 'firstScorpion', 'mex4', 'mex5', 'hit', 'economicHit',
      'live180', 'income180', 'live300', 'income300', 'repeatClaims300', 'armyLost180', 'wind90']) {
      const values = [];
      for (const group of pairs.values()) {
        const a = group.get(left)[metric];
        const b = group.get(right)[metric];
        if (Number.isFinite(a) && Number.isFinite(b)) values.push(+(a - b).toFixed(3));
      }
      values.sort((a, b) => a - b);
      const n = values.length;
      const median = n ? +((values[Math.floor((n - 1) / 2)] + values[Math.floor(n / 2)]) / 2).toFixed(3) : null;
      result.push({
        left, right, metric, paired: n, missing: pairs.size - n, median,
        lower: values.filter(x => x < 0).length, tied: values.filter(x => !x).length,
        higher: values.filter(x => x > 0).length,
      });
    }
  }
  return result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const data = routePairs(calibrationRows(process.argv.slice(2).map(file => readFileSync(file, 'utf8'))));
  console.log(Object.keys(data[0]).join(','));
  for (const row of data) console.log(Object.values(row).join(','));
}
