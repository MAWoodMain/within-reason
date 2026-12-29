// Sequential Standard matches. Keep stdout JSONL so each finished game can
// be saved and inspected even when a later launch fails.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const { values: { home, away, seed, comet, flank, late } } = parseArgs({
  options: {
    home: { type: 'string' },
    away: { type: 'string' },
    seed: { type: 'string', default: '101' },
    comet: { type: 'boolean', default: false },
    flank: { type: 'boolean', default: false },
    late: { type: 'boolean', default: false },
  },
});
const stock = ['armada', 'cortex', 'legion'];
// Retain the original stock comparison matrix by default. Request --home=union
// for a mirrored series against all five previous factions.
const original = ['dust', 'order', ...stock];
const matrix = home === 'union' ? original.map(right => ['union', right])
  : original.flatMap(left => stock.slice(stock.indexOf(left) + 1).map(right => [left, right]));
const pairs = matrix.filter(([left, right]) => (!home || home === left) && (!away || away === right));
if (!pairs.length || !/^[1-9]\d{0,8}$/.test(seed)) {
  throw new Error('Choose union against any original faction, or dust, order, armada or cortex against a later stock faction. Use a positive seed of up to nine digits.');
}

const harness = fileURLToPath(new URL('verify-factions.mjs', import.meta.url));
for (const [left, right] of pairs) {
  for (const reverse of [false, true]) {
    console.error('Playing', left, right, reverse ? 'east' : 'west', 'seed', seed);
    const output = execFileSync(process.execPath, [
      harness, '--normal-campaign', left, right, '--seed=' + seed,
      ...(comet ? ['--comet'] : []), ...(reverse ? ['--reverse'] : []), ...(late ? ['--late'] : []), ...(flank ? ['--flank'] : []),
    ], { encoding: 'utf8' });
    const pack = /^Campaign pack (\S+)/m.exec(output)?.[1];
    const tanks = [...output.matchAll(/WR_FACTIONS ground tank team=(\d) n=(\d) t=([\d.]+)/g)];
    const teams = [...output.matchAll(/WR_FACTIONS ground team=(\d) side=(\w+) x=(\d+) factory=([\d.]+) built=(\d+) metal=(\d+) losses=(\d+)/g)]
      .map(([, team, side, x, factory, built, metal, losses]) =>
        ({ team: +team, side, x: +x, factory: +factory, built: +built, metal: +metal, losses: +losses,
          firstFiveTanks: tanks.filter(t => t[1] === team).map(t => +t[3]) }));
    const [, time, contact, result] = /WR_FACTIONS ground t=([\d.]+) contact=([\d.]+) result=(\w+)/.exec(output) ?? [];
    if (!pack || teams.length !== 2 || teams[0].side !== left || teams[1].side !== right ||
        (teams[0].x > teams[1].x) !== reverse || ![left, right, 'draw', 'timeout'].includes(result)) {
      throw new Error('Invalid ground campaign result\n' + output);
    }
    console.log(JSON.stringify({ pack, seed: +seed, reverse, comet, late, flank, teams, time: +time, contact: +contact, result }));
  }
}
