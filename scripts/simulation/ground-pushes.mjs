import { stages, compositions } from './arena.mjs';

const scenarios = {
  rush: ['light'],
  mobile: ['mobile'],
  tech: ['light', 'mobile', 'advanced'],
  late: ['advanced', 'heavy'],
};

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
