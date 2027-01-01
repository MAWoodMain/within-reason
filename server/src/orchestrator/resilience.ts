import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { freemem, loadavg, availableParallelism, totalmem } from 'node:os';
import type { Infrastructure } from './infrastructure.js';

const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
const defaults = { persistRooms:true, blueGreen:true, autoRecover:true, memory:90, load:90, days:7, hours:24, keep:7 };
const limits = { memory:[1,100], load:[1,500], days:[1,30], hours:[0,168], keep:[1,30] };
function valid(p: typeof defaults) {
  return p && Object.keys(p).length === Object.keys(defaults).length &&
    [p.persistRooms,p.blueGreen,p.autoRecover].every(v => typeof v === 'boolean') &&
    Object.entries(limits).every(([key,[min,max]]) => {
      const n = p[key as keyof typeof limits];
      return Number.isInteger(n) && n >= min && n <= max;
    });
}
const hash = (data:string) => createHash('sha256').update(data).digest('hex');

export class Resilience {
  private db;
  private started = Date.now();
  private timer;
  private failed = false;
  get backupFailed() { return this.failed; }
  private revision = 0;
  policy = defaults;

  constructor(private dir:string, private infra:Infrastructure, private apply:(enabled:boolean)=>void,
    private busy:()=>number) {
    if (dir) mkdirSync(dir,{recursive:true,mode:0o700});
    this.db = new DatabaseSync(dir ? dir+'/history.sqlite' : ':memory:');
    this.db.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL');
    this.db.exec(`CREATE TABLE IF NOT EXISTS policy(id INTEGER PRIMARY KEY, data TEXT);
      CREATE TABLE IF NOT EXISTS samples(t INTEGER PRIMARY KEY, load INTEGER, memory INTEGER, rss INTEGER, games INTEGER);
      CREATE TABLE IF NOT EXISTS alerts(name TEXT PRIMARY KEY, since INTEGER, ack INTEGER)`);
    const row = this.db.prepare('SELECT * FROM policy ORDER BY id DESC LIMIT 1').get();
    if (row) {
      this.policy = JSON.parse(String(row.data));
      this.revision = Number(row.id);
    }
    this.apply(this.policy.persistRooms);
    this.timer = setInterval(()=>this.sample(),60000);
    this.timer.unref();
  }
  close() { clearInterval(this.timer); if (this.db.isOpen) this.db.close(); }

  private files() {
    return this.dir ? readdirSync(this.dir).filter(f=>/^\d{13}\.json$/.test(f)).sort().reverse() : [];
  }
  private read(file:string) {
    const {data,checksum} = JSON.parse(readFileSync(this.dir+'/'+file,'utf8'));
    if (hash(data)!==checksum) throw Error('Checksum mismatch');
    const record = JSON.parse(data);
    if (!valid(record.policy) || !record.settings || record.at+'.json'!==file) throw Error('Invalid snapshot');
    return record;
  }
  private backup() {
    if (!this.dir) throw Error('Storage unavailable');
    const at = Date.now();
    const data = JSON.stringify({at,policy:this.policy,settings:this.infra.snapshot().settings});
    const file = this.dir+'/'+at+'.json';
    writeFileSync(file+'.tmp',JSON.stringify({data,checksum:hash(data)}),{mode:0o600,flush:true});
    renameSync(file+'.tmp',file);
    this.read(at+'.json');
    for (const old of this.files().slice(this.policy.keep)) unlinkSync(this.dir+'/'+old);
    this.failed = false;
  }
  sample() {
    const now = Date.now(), p = this.policy;
    const memory = Math.round(100*(1-freemem()/totalmem()));
    const load = Math.round(100*loadavg()[0]/availableParallelism());
    try {
      if (this.dir && p.hours && this.files()[0]) this.read(this.files()[0]);
      if (this.dir && p.hours && (!this.failed || process.env.WR_GATEWAY!=='1') &&
          now-parseInt(this.files()[0] ?? '0') >= p.hours*3600000) this.backup();
    } catch { this.failed = true; }
    try {
      this.db.prepare('INSERT OR REPLACE INTO samples VALUES(?,?,?,?,?)')
        .run(now,load,memory,Math.round(process.memoryUsage().rss/1048576),this.busy());
      this.db.prepare('DELETE FROM samples WHERE t<?').run(now-p.days*86400000);
      const report = this.infra.releaseStatus();
      const alerts = new Set<string>();
      if (memory>=p.memory) alerts.add('Memory above threshold');
      if (load>=p.load) alerts.add('Load above threshold');
      if (this.failed) alerts.add('Backup failed');
      if (now-(report?.heartbeat ?? this.started)>120000) alerts.add('Controller heartbeat overdue');
      if (/failed/i.test(report?.message ?? '')) alerts.add('Release needs attention');
      for (const service of report?.services ?? []) {
        if (['unhealthy','unavailable','exited','dead'].includes(service.state)) alerts.add(service.role+' needs attention');
      }
      for (const row of this.db.prepare('SELECT name FROM alerts').all()) {
        if (!alerts.has(String(row.name))) this.db.prepare('DELETE FROM alerts WHERE name=?').run(row.name);
      }
      for (const name of alerts) this.db.prepare('INSERT OR IGNORE INTO alerts VALUES(?,?,0)').run(name,now);
    } catch { console.warn('[Operations] Sample unavailable'); }
  }
  snapshot() {
    const backups = this.files().map(file=>{
      try { return {file,verified:true,maximum:this.read(file).settings.maxGameServers}; }
      catch { return {file,verified:false}; }
    });
    const start = Number(this.db.prepare('SELECT min(t) AS first FROM samples').get()?.first ?? Date.now());
    const interval = Math.max(1, Math.ceil((Date.now()-start)/(144*60000))) * 60000;
    return {policy:this.policy,revision:this.revision,capacityRevision:this.infra.snapshot().revision,backups,
      alerts:this.db.prepare('SELECT * FROM alerts ORDER BY since DESC').all(),
      latest:this.db.prepare('SELECT * FROM samples ORDER BY t DESC LIMIT 1').get(),
      samples:this.db.prepare(`SELECT max(t) t, max(load) load, max(memory) memory, max(rss) rss, max(games) games
        FROM samples GROUP BY samples.t / ? ORDER BY t`).all(interval)};
  }
  change(body:Record<string,any>,actor:string) {
    if (!body || body.revision!==this.revision) return 409;
    if (body.action==='ack') {
      if (typeof body.name!=='string' || !Number.isSafeInteger(body.since)) return 400;
      return this.db.prepare('UPDATE alerts SET ack=1 WHERE name=? AND since=?').run(body.name,body.since).changes ? 200 : 409;
    }
    if (body.action==='backup') {
      try { this.backup(); return 200; } catch { this.failed=true; return 503; }
    }
    let policy = body.policy;
    if (body.action==='restore') {
      if (!this.files().includes(body.file)) return 400;
      const record = this.read(body.file);
      const result = this.infra.update({revision:body.capacityRevision,settings:record.settings},actor);
      if (result!==200) return result;
      policy = record.policy;
    } else if (body.action!=='save' || !valid(policy)) return 400;
    this.db.prepare('INSERT INTO policy VALUES(?,?)').run(this.revision+1,JSON.stringify(policy));
    this.revision++;
    this.policy = policy;
    this.apply(policy.persistRooms);
    return 200;
  }
}
