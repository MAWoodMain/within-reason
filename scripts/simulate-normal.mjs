// node scripts/simulate-normal.mjs --games=1000000 --seed=42 .test-sandbox/arena*.log > report.json
// Bootstrap model of repeated ground pushes. Only the individual engagements are
// measured in Recoil. Model outcomes are conditional stress tests, not player odds.
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';

const factions = ['order', 'dust', 'armada', 'cortex', 'legion'];
const challengers = ['pelagic', 'union'];
const stages = {
  light: ['wheel', 'foot', 'line', 'brawler'],
  mobile: ['husher', 'flame', 'escort', 'armor', 'armor_mix', 'tank_hunter'],
  advanced: ['shock', 'augur', 'platoon'],
  heavy: ['assault', 'lance', 'heavy_mix'],
};
const compositions = Object.values(stages).flat();
const scenarios = {
  rush: ['light'],
  mobile: ['mobile'],
  tech: ['light', 'mobile', 'advanced'],
  late: ['advanced', 'heavy'],
};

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

function randomStream(seed) {
  // Mulberry32. Start each pairing from the same stream for matched comparisons.
  return () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    x ^= x + Math.imul(x ^ (x >>> 7), 61 | x);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

function observed(items) {
  const rows = items.flatMap(item => [item[1], item[-1]]);
  const mean = key => rows.reduce((sum, row) => sum + row[key], 0) / rows.length;
  const margin = sample => 100 * sample.reduce((sum, row) => sum + row.leftA - row.leftB, 0) / sample.length;
  const atRange = range => items.filter(item => item.range === range).flatMap(item => [item[1], item[-1]]);
  return {
    lanes: rows.length, costA: mean('costA'), costB: mean('costB'),
    marginPct: margin(rows),
    shortPct: margin(atRange('short')), longPct: margin(atRange('long')),
    westPct: margin(items.map(item => item[1])), eastPct: margin(items.map(item => item[-1])),
  };
}

const limit = 1200;
const plans = Object.keys(scenarios);

// Run paired games using identical wave schedules, swapping the income shocks
// and physical sides. Every lane uses the observed orientation for this side.
function play(pool, random, plan, income, retention, travel, tally) {
  const phases = scenarios[plan];
  const games = [1, -1].map(dir => ({
    dir, bankA: 0, bankB: 0, reserveA: 0, reserveB: 0, baseA: 1.5, baseB: 1.5, elapsed: 0, waves: 0,
  }));
  for (let wave = 0; ; wave++) {
    const phase = phases[Math.min(phases.length - 1, Math.floor(wave / 3))];
    const menu = stages[phase];
    const items = pool[menu[Math.floor(random() * menu.length)]];
    const mirror = items[Math.floor(random() * items.length)];
    const build = 50 + 30 * random();
    const west = income * (0.7 + 0.6 * random());
    const east = income * (0.7 + 0.6 * random());
    let active = false;
    for (const g of games) {
      if (g.baseA <= 0 || g.baseB <= 0 || g.elapsed >= limit) continue;
      const row = mirror[g.dir];
      g.elapsed += build + travel + row.time;
      if (g.elapsed > limit) continue;
      active = true;
      g.waves++;
      // Normalize production to one reference formation per 65s. Banks persist
      // in metal through tech transitions. Both factories have the same cap.
      const output = build / 65 * row.budget;
      g.bankA += output * (g.dir === 1 ? west : east);
      g.bankB += output * (g.dir === 1 ? east : west);
      const spentA = Math.min(g.bankA, 1.2 * row.budget);
      const spentB = Math.min(g.bankB, 1.2 * row.budget);
      g.bankA -= spentA;
      g.bankB -= spentB;
      const a = spentA + g.reserveA;
      const b = spentB + g.reserveB;
      // Match as many fractional copies of the measured duel as both sides
      // can afford. Excess metal stays unopposed. Only the surplus after
      // combat can hit the base. One intact reference wave deals one damage.
      const scale = Math.min(a / row.costA, b / row.costB);
      const leftA = a - scale * row.costA * (1 - row.leftA);
      const leftB = b - scale * row.costB * (1 - row.leftB);
      const pressure = (leftA - leftB) / row.budget;
      g.baseA -= Math.max(0, -pressure);
      g.baseB -= Math.max(0, pressure);
      g.reserveA = leftA * retention;
      g.reserveB = leftB * retention;
    }
    if (!active) break;
  }
  for (const game of games) tally(game);
}

function counter() {
  return { winsA: 0, winsB: 0, timeouts: 0, waves: 0 };
}

function count(total, game) {
  if (game.baseB <= 0) total.winsA++;
  else if (game.baseA <= 0) total.winsB++;
  else total.timeouts++;
  total.waves += game.waves;
}

function summarize(total) {
  const { winsA, winsB, timeouts, waves } = total;
  const games = winsA + winsB + timeouts;
  return { games, winsA, winsB, timeouts, scorePctA: 100 * (winsA + timeouts / 2) / games, meanWaves: waves / games };
}

export function simulate({ data, seeds, pack }, games, seed) {
  const pairs = Object.entries(data);
  if (!Number.isSafeInteger(games) || games <= 0 || games % (2 * pairs.length) ||
      !Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
    throw Error('Use a positive game count divisible by ' + 2 * pairs.length + ' and a uint32 seed');
  }
  const report = {
    model: 'Resampled ground pushes only. Timeouts count half. Model scores are not player win rates.',
    games, seed, pack, arenaSeeds: seeds, engineLanes: 0, pairs: {},
  };
  for (const [key, pool] of pairs) {
    const raw = Object.fromEntries(compositions.map(comp => [comp, observed(pool[comp])]));
    report.engineLanes += Object.values(raw).reduce((sum, r) => sum + r.lanes, 0);
    const total = counter();
    const splits = {};
    const random = randomStream(seed);
    for (let i = 0; i < games / (2 * pairs.length); i++) {
      const plan = plans[i % plans.length];
      const income = random() < 0.5 ? 0.8 : 1.2;
      const retention = random() < 0.5 ? 0.25 : 0.65;
      const travel = random() < 0.5 ? 15 : 45;
      const cells = [plan, 'income' + income, 'retention' + retention, 'travel' + travel]
        .map(label => splits[label] ??= counter());
      // Draw one seed per schedule so early victories don't shift later games.
      const schedule = randomStream(Math.floor(random() * 4294967296));
      play(pool, schedule, plan, income, retention, travel, game => {
        count(total, game);
        for (const cell of cells) count(cell, game);
      });
    }
    report.pairs[key] = {
      ...summarize(total),
      splits: Object.fromEntries(Object.entries(splits).map(([name, c]) => [name, summarize(c)])),
      raw,
    };
  }
  return report;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values, positionals } = parseArgs({
    options: { games: { type: 'string', default: '1000000' }, seed: { type: 'string', default: '42' } },
    allowPositionals: true,
  });
  const arena = readArena(positionals.map(path => readFileSync(path, 'utf8')).join('\n'));
  console.log(JSON.stringify(simulate(arena, Number(values.games), Number(values.seed)), null, 2));
}
