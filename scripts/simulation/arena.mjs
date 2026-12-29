import { factions, challengers } from './matchups.mjs';

export const stages = {
  light: ['wheel', 'foot', 'line', 'brawler'],
  mobile: ['husher', 'flame', 'escort', 'armor', 'armor_mix', 'tank_hunter'],
  advanced: ['shock', 'augur', 'platoon'],
  heavy: ['assault', 'lance', 'heavy_mix'],
};
export const compositions = Object.values(stages).flat();

export function readArena(log) {
  const packs = new Set([...log.matchAll(/^Arena pack (\S+)/gm)].map(match => match[1]));
  if (packs.size > 1) throw Error('Mixed arena packs. Run each revision separately.');
  const pairs = new Map();
  const seeds = new Set();
  for (const line of log.split('\n')) {
    if (line.includes('WR_FACTIONS FAIL')) throw Error('Failed engine trial in input');
    if (!line.includes('WR_FACTIONS arena ')) continue;
    const fields = line.split('WR_FACTIONS arena ')[1].trim().split(/\s+/);
    const row = Object.fromEntries(fields.map(field => field.split('=')));
    const { a, b, comp } = row;
    for (const key of ['budget', 'costA', 'costB', 'gap', 'dir', 'leftA', 'leftB', 'seed', 'time']) {
      if (!row[key] || !Number.isFinite(Number(row[key]))) throw Error('Invalid arena field ' + key);
      row[key] = Number(row[key]);
    }
    if ((!factions.includes(a) && !challengers.includes(a)) || !factions.includes(b) || a === b || !compositions.includes(comp) ||
        !Number.isSafeInteger(row.seed) || ![1, -1].includes(row.dir) || row.gap <= 0 ||
        row.time <= 0 || row.costA <= 0 || row.costB <= 0 ||
        row.budget <= 0 || Math.abs(row.budget - (row.costA + row.costB) / 2) > 0.51 ||
        row.leftA < 0 || row.leftA > 1 || row.leftB < 0 || row.leftB > 1) {
      throw Error('Invalid arena measurement for ' + [a, b, comp].join('/'));
    }
    seeds.add(row.seed);
    const key = a + '/' + b;
    if (!pairs.has(key)) pairs.set(key, new Map());
    const pair = pairs.get(key);
    const id = [comp, row.seed, row.gap].join('/');
    if (!pair.has(id)) pair.set(id, {});
    const mirror = pair.get(id);
    if (mirror[row.dir]) throw Error('Duplicate arena measurement for ' + key + '/' + id);
    mirror[row.dir] = row;
  }
  if (!pairs.size) throw Error('Missing arena measurements');
  // Each new faction runs a separate sweep against the five original armies.
  const challenger = challengers.find(side => [...pairs.keys()].some(key => key.startsWith(side + '/')));
  if (challenger) {
    if (pairs.size !== factions.length || factions.some(b => !pairs.has(challenger + '/' + b))) {
      throw Error('Expected exactly one ' + challenger + ' pairing with each opponent');
    }
  } else {
    for (const [i, a] of factions.entries()) {
      for (const b of factions.slice(i + 1)) {
        if (pairs.has(a + '/' + b) === pairs.has(b + '/' + a)) throw Error('Expected one pair for ' + a + '/' + b);
      }
    }
  }
  const sortedSeeds = [...seeds].sort((a, b) => a - b);
  const data = {};
  for (const key of [...pairs.keys()].sort()) {
    const pair = pairs.get(key);
    const pool = Object.fromEntries(compositions.map(comp => [comp, []]));
    for (const mirror of pair.values()) {
      if (!mirror[1] || !mirror[-1]) throw Error('Incomplete mirror for ' + key);
      pool[mirror[1].comp].push(mirror);
    }
    for (const [comp, items] of Object.entries(pool)) {
      items.sort((x, y) => x[1].gap - y[1].gap || x[1].seed - y[1].seed);
      const first = items[0]?.[1];
      for (const item of items) {
        for (const direction of [1, -1]) {
          const row = item[direction];
          if (row.costA !== first.costA || row.costB !== first.costB) {
            throw Error('Changed formation costs for ' + key + '/' + comp);
          }
        }
      }
      for (const seed of sortedSeeds) {
        const ranges = items.filter(item => item[1].seed === seed);
        // Arena short gaps are at most 514, long gaps at least 786.
        if (ranges.length !== 2 || ranges[0][1].gap > 514 || ranges[1][1].gap < 786) {
          throw Error('Missing composition or range for ' + key + '/' + comp + '/' + seed);
        }
        ranges[0].range = 'short';
        ranges[1].range = 'long';
      }
    }
    data[key] = pool;
  }
  return { data, seeds: sortedSeeds, pack: [...packs][0] };
}
