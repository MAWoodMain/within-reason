// node scripts/simulate-normal.mjs --games=1000000 --seed=42 .test-sandbox/arena*.log > report.json
// Bootstrap model of repeated ground pushes. Only the individual engagements are
// measured in Recoil. Model outcomes are conditional stress tests, not player odds.
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { readArena } from './simulation/arena.mjs';
import { simulate } from './simulation/ground-pushes.mjs';

export { readArena, simulate };

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values, positionals } = parseArgs({
    options: { games: { type: 'string', default: '1000000' }, seed: { type: 'string', default: '42' } },
    allowPositionals: true,
  });
  const arena = readArena(positionals.map(path => readFileSync(path, 'utf8')).join('\n'));
  console.log(JSON.stringify(simulate(arena, Number(values.games), Number(values.seed)), null, 2));
}
