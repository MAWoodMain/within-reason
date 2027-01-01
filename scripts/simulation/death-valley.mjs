// Run only after npm run build:server. Every child has its own isolated profile.
import { spawn } from 'node:child_process';
import { closeSync, mkdirSync, mkdtempSync, openSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export function valleyMatrix(seed, reverse, followup = false) {
  const jobs = [];
  for (const [home, away] of [['dust','armada'], ['cortex','armada'], ['cortex','dust']]) {
    const base = ['--normal-campaign', home, away, '--flea', '--death-valley', '--seed=' + seed];
    if (reverse) base.push('--reverse');
    // Separate follow-up after the initial Cortex screen rarely hit the lead Flea.
    if (followup) {
      if (home === 'dust') jobs.push([...base, '--screen', '--adaptive'], [...base, '--peace', '--adaptive']);
      continue;
    }
    jobs.push([...base, '--peace']);
    for (const approach of [[], ['--shared-centre']]) {
      jobs.push([...base, ...approach], [...base, ...approach, '--screen']);
    }
    if (home === 'cortex') {
      jobs.push([...base, '--screen', '--adaptive'], [...base, '--peace', '--adaptive']);
    }
  }
  return jobs;
}

async function run() {
  const followup = process.argv[3] === '--followup';
  if (process.argv.length > (followup ? 4 : 3)) throw Error('Expected worker count and optional --followup');
  const concurrency = Number(process.argv[2] ?? 2);
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 10) throw Error('Expected 1–10 workers');
  mkdirSync('.test-sandbox', { recursive: true });
  const dir = mkdtempSync(followup ? '.test-sandbox/followup-' : '.test-sandbox/death-valley-');
  console.log(dir);
  const jobs = [307,509].flatMap(seed => [false,true].flatMap(reverse => valleyMatrix(seed, reverse, followup)));
  const pending = jobs.entries();
  async function worker() {
    for (const [index, args] of pending) {
      const file = dir + '/' + String(index).padStart(2,'0') + '.log';
      const fd = openSync(file, 'wx', 0o600);
      const child = spawn(process.execPath, ['scripts/verify-factions.mjs', ...args], { stdio: ['ignore',fd,fd] });
      closeSync(fd);
      const code = await new Promise((resolve,reject) => {
        child.on('error', reject);
        child.on('close', resolve);
      });
      if (code !== 0) process.exitCode = 1;
      console.log(index, code === 0 ? 'complete' : 'failed');
    }
  }
  await Promise.all(Array.from({length:concurrency}, worker));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await run();
