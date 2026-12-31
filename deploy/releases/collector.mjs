// Runs inside the existing controller boundary. No incoming requests, Docker
// socket forwarding, raw log persistence or application-controlled arguments.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { persist } from './host.mjs';

export function classify(line) {
  if (/\b(ENOSPC|disk full|no space left)\b/i.test(line)) return 'disk full';
  if (/\b(ENOMEM|out of memory|OOMKilled)\b/i.test(line)) return 'out of memory';
  if (/\b(SQLITE_BUSY|database is locked)\b/i.test(line)) return 'database busy';
  if (/\b(ECONNREFUSED|ECONNRESET|EPIPE)\b/.test(line)) return 'connection failed';
  if (/\b(timeout|timed out|ETIMEDOUT)\b/i.test(line)) return 'timeout';
  if (/Worker control temporarily unavailable|Worker progress write deferred/.test(line)) return 'worker control delayed';
  if (/Release controller waiting for host or lobby/.test(line)) return 'controller waiting';
  if (/\b(fatal|exception|error|failed)\b/i.test(line)) return 'error';
  if (/\b(warn|warning|retrying)\b/i.test(line)) return 'warning';
}

function docker(...args) {
  return execFileSync('docker',args,{encoding:'utf8',timeout:4000,maxBuffer:512*1024,stdio:['ignore','pipe','pipe']}).trim();
}
export function collect(since, until) {
  const {services} = JSON.parse(readFileSync('/state/stack.json','utf8'));
  const keys = Object.keys(services).filter(k => /^(lobby|replay|frontend|gateway|slot[1-9]\d*)$/.test(k));
  const names = keys.map(k => services[k].container_name);
  keys.push('controller');
  names.push('wr-release-controller');
  if (names.some(n=>!n || !/^[a-zA-Z0-9][a-zA-Z0-9_.-]+$/.test(n))) throw Error('Invalid service');
  const metrics = new Map();
  try {
    for (const line of docker('stats','--no-stream','--format','{{json .}}',...names).split('\n')) {
      const row = JSON.parse(line);
      metrics.set(row.Name,{cpu:parseFloat(row.CPUPerc), memory:parseFloat(row.MemPerc)});
    }
  } catch { /* Optional metrics. */ }
  const rows = keys.map((role,i) => {
    const name = names[i];
    try {
      const [state, restarts, started, revision] = docker('inspect','--type','container','-f',
        '{{if and .State.Running .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}} {{.RestartCount}} {{.State.StartedAt}} {{index .Config.Labels "org.opencontainers.image.revision"}}',name).split(' ');
      const counts = {};
      // docker logs splits the container streams. Never include either in errors.
      try {
        const output = execFileSync('sh',['-c','exec docker logs --tail 200 --since "$1" --until "$2" "$3" 2>&1',
          'logs',String(since),String(until),name],{encoding:'utf8',timeout:3500,maxBuffer:512*1024,stdio:['ignore','pipe','pipe']});
        for (const line of output.split('\n')) {
          const kind = classify(line);
          if (kind) counts[kind] = (counts[kind] ?? 0)+1;
        }
      } catch { counts['log sample unavailable'] = 1; }
      return {role,state,restarts:Number(restarts),started:Date.parse(started),
        build:/^[0-9a-f]{40}$/.test(revision)?revision.slice(0,10):undefined, ...metrics.get(name),counts};
    } catch { return {role,state:'missing',counts:{}}; }
  });
  const release = JSON.parse(readFileSync('/state/release.json','utf8'));
  const sha = build => /^[0-9a-f]{40}$/.test(build?.sha) ? build.sha.slice(0,10) : undefined;
  return {at:until*1000, rows, release:sha(release.current), target:sha(release.job?.to),
    failed:!!release.job?.halted || !!release.job?.restore};
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  mkdirSync('/state/telemetry',{recursive:true,mode:0o700});
  let since = Math.floor(Date.now()/1000)-20;
  for (;;) {
    const until = Math.floor(Date.now()/1000);
    try {
      persist('/state/telemetry/services.json',collect(Math.max(since,until-60),until));
      since = until;
    } catch { console.warn('Monitor sample unavailable'); }
    await delay(20000);
  }
}
