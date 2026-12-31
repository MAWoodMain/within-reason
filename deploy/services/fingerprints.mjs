// Run after staging the approved Desktop. Unknown runtime inputs conservatively
// invalidate the entire stack. Only exclusive inputs permit a partial release.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';

const groups = { core: [], replay: [], frontend: [] };
for (const file of execFileSync('git', ['ls-files','-z'], { encoding: 'utf8' }).split('\0').filter(Boolean)) {
  if (/^(docs\/|server\/tests\/|web\/tests\/|deploy\/releases\/|\.github\/|README.md$|HANDOFF.md$)/.test(file)) continue;
  if (file === 'server/src/services/replay.ts') groups.replay.push(file);
  else if (/^(web\/|CHANGELOG.md$|server\/src\/services\/frontend.ts$)/.test(file)) groups.frontend.push(file);
  else groups.core.push(file);
}
const desktop = 'web/public/desktop/';
groups.frontend.push(...readdirSync(desktop).map(name => desktop + name));
for (const [key, files] of Object.entries(groups)) {
  const hash = createHash('sha256');
  for (const file of [...new Set(files)].sort()) {
    hash.update(file + '\0').update(createHash('sha256').update(readFileSync(file)).digest());
  }
  console.log(key + '=' + hash.digest('hex'));
}
