import { readFileSync, statfsSync } from 'node:fs';
import { cpus, freemem, totalmem } from 'node:os';
import { logKinds, type MonitorSample, type ServiceReading } from '@within-reason/shared';

function load(file: string) {
  try { return JSON.parse(readFileSync(file,'utf8')); } catch { return null; }
}
function counters() {
  let busy = 0, total = 0, rx = 0, tx = 0;
  for (const { times } of cpus()) {
    const work = times.user + times.nice + times.sys + times.irq;
    busy += work;
    total += work + times.idle;
  }
  for (const line of readFileSync('/proc/net/dev','utf8').split('\n')) {
    if (!line.includes(':') || line.trim().startsWith('lo:')) continue;
    const values = line.split(':')[1].trim().split(/\s+/);
    rx += Number(values[0]);
    tx += Number(values[8]);
  }
  return {busy,total,rx,tx,at:Date.now()};
}
async function probe(url: string) {
  try {
    const result = await fetch(url,{signal:AbortSignal.timeout(2500),redirect:'error'});
    await result.body?.cancel();
    return result.ok;
  } catch { return false; }
}
const states = ['healthy','unhealthy','starting','running','created','exited','missing','dead','restarting','paused'];
export function cleanRows(rows: ServiceReading[], fresh: boolean): ServiceReading[] {
  return rows.filter(row => /^(controller|gateway|frontend|lobby|replay|slot\d+)$/.test(row.role)).map(row => ({
    role:row.role, state:states.includes(row.state) ? row.state : 'unknown',
    build:row.build && /^[0-9a-f]{10}$/.test(row.build) ? row.build : undefined,
    started:Number(row.started),restarts:Number(row.restarts),
    cpu:Number.isFinite(row.cpu) ? row.cpu : undefined, memory:Number.isFinite(row.memory) ? row.memory : undefined,
    counts:Object.fromEntries(logKinds.flatMap(kind => fresh && Number.isSafeInteger(row.counts?.[kind]) &&
      Number(row.counts[kind]) > 0 ? [[kind,row.counts[kind]]] : [])),
  }));
}
export function sampler(dir: string) {
  let old: ReturnType<typeof counters> | undefined;
  let seen = 0;
  return async (): Promise<MonitorSample> => {
    const [lobby,frontend] = await Promise.all([probe('http://127.0.0.1:18453/api/health'),probe('http://127.0.0.1:18454/index.html')]);
    const now = counters();
    const disk = statfsSync(dir);
    const host = load('/collector/services.json');
    const app = load('/feed/app.json');
    const collector = !!host && now.at-host.at < 75000 && Array.isArray(host.rows);
    const speed = (key: 'rx'|'tx') => old && now[key] >= old[key] ? Math.round((now[key]-old[key])*1000/(now.at-old.at)) : null;
    const sample: MonitorSample = {
      at:now.at,lobby,frontend,collector,rx:speed('rx'),tx:speed('tx'),
      cpu:old && now.total > old.total ? Math.round(100*(now.busy-old.busy)/(now.total-old.total)) : null,
      memory:Math.round(100*(1-freemem()/totalmem())),disk:Math.round(100*(1-disk.bavail/disk.blocks)),
      rows:collector ? cleanRows(host.rows,host.at>seen) : [],
      release:collector && /^[a-f0-9]{10}$/.test(host.release) ? host.release : undefined,
      target:collector && /^[a-f0-9]{10}$/.test(host.target) ? host.target : undefined,
      failed:collector && host.failed===true,
      app:app && now.at-app.at<45000 && Array.isArray(app.slots) ? {
        at:Number(app.at), revision:Number(app.revision), waiting:Number(app.waiting),
        slots:app.slots.map((slot: NonNullable<MonitorSample['app']>['slots'][number]) =>
          ({busy:!!slot.busy,online:!!slot.online,fenced:!!slot.fenced})),
        backup:app.backup ? Number(app.backup) : null, verified:app.verified===true,
        hours:Number(app.hours), alerts:Number(app.alerts), heartbeat:Number(app.heartbeat),
      } : undefined,
    };
    if (collector) seen = host.at;
    old = now;
    return sample;
  };
}
