import type { Reading } from './regressions.js';
import { monitorLimits, type Incident, type MonitorPolicy, type MonitorSample } from '@within-reason/shared';
const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
const day = 86400000;

export class MonitorStore {
  private db;
  private policy: MonitorPolicy = { cpu: 90, disk: 90, memory: 90, delay: 60, days: 7 };
  private revision = 0;
  private last?: MonitorSample;
  constructor(file: string) {
    this.db = new DatabaseSync(file);
    this.db.exec(`CREATE TABLE IF NOT EXISTS samples(at INTEGER PRIMARY KEY, data TEXT);
      CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER, service TEXT, level TEXT, message TEXT, count INTEGER);
      CREATE INDEX IF NOT EXISTS events_time ON events(at);
      CREATE TABLE IF NOT EXISTS policy(id INTEGER PRIMARY KEY, data TEXT);
      CREATE TABLE IF NOT EXISTS pending(service TEXT, reason TEXT, since INTEGER, PRIMARY KEY(service,reason));
      CREATE TABLE IF NOT EXISTS incidents(id INTEGER PRIMARY KEY AUTOINCREMENT, service TEXT, reason TEXT, opened INTEGER, closed INTEGER, acknowledged INTEGER);
      CREATE UNIQUE INDEX IF NOT EXISTS active_incident ON incidents(service,reason) WHERE closed IS NULL;`);
    const current = this.db.prepare('SELECT * FROM policy').get();
    if (current) { this.policy = JSON.parse(String(current.data)); this.revision = Number(current.id); }
    const latest = this.db.prepare('SELECT data FROM samples ORDER BY at DESC LIMIT 1').get();
    if (latest) this.last = JSON.parse(String(latest.data));
  }
  fresh() { return !!this.last && Date.now()-this.last.at < 60000; }
  close() { this.db.close(); }
  private event(at: number, service: string, level: string, message: string, count = 1) {
    this.db.prepare('INSERT INTO events(at,service,level,message,count) VALUES(?,?,?,?,?)').run(at,service,level,message,count);
  }
  private transaction<T>(fn: () => T) {
    this.db.exec('BEGIN IMMEDIATE');
    try { const result = fn(); this.db.exec('COMMIT'); return result; }
    catch (e) { this.db.exec('ROLLBACK'); throw e; }
  }
  configure(revision: number, policy: MonitorPolicy, actor: string) {
    if (revision !== this.revision) return 409;
    const keys = Object.keys(monitorLimits) as (keyof MonitorPolicy)[];
    if (!policy || Object.keys(policy).length !== keys.length || keys.some(key => !Number.isInteger(policy[key]) ||
        policy[key] < monitorLimits[key][0] || policy[key] > monitorLimits[key][1])) return 400;
    this.transaction(() => {
      this.db.exec('DELETE FROM policy');
      this.db.prepare('INSERT INTO policy VALUES(?,?)').run(revision+1,JSON.stringify(policy));
      this.event(Date.now(),'monitor','audit','Policy revision '+(revision+1)+' by '+actor);
    });
    this.policy = policy;
    this.revision++;
    return 200;
  }
  acknowledge(id: number, actor: string) {
    return this.transaction(() => {
      const now = Date.now();
      const row = this.db.prepare('UPDATE incidents SET acknowledged=? WHERE id=? AND closed IS NULL AND acknowledged IS NULL RETURNING service')
        .get(now,id);
      if (!row) return 409;
      this.event(now,String(row.service),'audit','Acknowledged #'+id+' by '+actor);
      return 200;
    });
  }
  record(s: MonitorSample, backupIssue?: string) {
    if (this.last && s.at <= this.last.at) return;
    this.transaction(() => {
      const { at, app } = s;
      const prev = this.last;
      const conditions = new Map<string, [string,string]>();
      const issue = (service: string, reason: string) => conditions.set(service+'/'+reason,[service,reason]);
      if (backupIssue) issue('recovery',backupIssue);
      for (const key of ['disk','cpu','memory'] as const) if ((s[key] ?? 0) >= this.policy[key]) issue('host',key+' above threshold');
      for (const key of ['lobby','frontend','collector'] as const) {
        if (!s[key]) issue(key,'Probe unavailable');
        if (s[key] !== prev?.[key]) this.event(at,key,s[key]?'info':'warning',s[key]?'Probe ready':'Probe failed');
      }
      if (s.failed) issue('controller','Release failed');
      if (s.release && s.release !== prev?.release) this.event(at,'controller','info','Active release '+s.release);
      if (s.target && s.target !== prev?.target) this.event(at,'controller','info','Rolling out '+s.target);
      if (app) {
        if (app.revision !== prev?.app?.revision) this.event(at,'lobby','info','Settings revision '+app.revision);
        if (app.hours && (!app.verified || !app.backup || at-app.backup > app.hours*3600000+120000)) issue('backup','Backup overdue or invalid');
        if (app.heartbeat && at-app.heartbeat > 120000) issue('controller','Heartbeat overdue');
        app.slots.forEach((slot,i) => {
          if (slot.busy && !slot.online) issue('slot'+(i+1),'Occupied worker offline');
        });
      } else if (s.lobby) issue('lobby','Operations sample stale');
      for (const row of s.rows) {
        const old = prev?.rows.find(r => r.role === row.role);
        const slot = row.role.startsWith('slot');
        if (!slot && !['running','healthy'].includes(row.state)) issue(row.role,'Service unavailable');
        if (old?.state !== row.state || old?.build !== row.build || old?.started !== row.started) {
          this.event(at,row.role,'info',row.state+(row.build?' · '+row.build:'')+(old && old.started !== row.started?' · instance changed':''));
        }
        if ((row.restarts ?? 0) > (old?.restarts ?? 0)) this.event(at,row.role,'warning','Container restarted');
        for (const [kind,count] of Object.entries(row.counts)) {
          this.event(at,row.role,['warning','controller waiting','log sample unavailable'].includes(kind)?'warning':'error',kind,count);
        }
      }
      // Losing the collector must not mark existing service failures recovered.
      const observable = (service: string, reason: string) => {
        if (reason === 'Service unavailable') return s.collector && s.rows.some(row => row.role === service);
        if (reason === 'Release failed') return s.collector;
        if (reason === 'Operations sample stale') return !!app;
        if (service === 'host') return s[reason.split(' ')[0] as 'cpu'|'memory'|'disk'] != null;
        if (['Occupied worker offline','Heartbeat overdue','Backup overdue or invalid'].includes(reason)) return !!app;
        return true;
      };
      for (const row of this.db.prepare('SELECT * FROM pending').all()) {
        if (conditions.has(row.service+'/'+row.reason) || !observable(String(row.service),String(row.reason))) continue;
        this.db.prepare('DELETE FROM pending WHERE service=? AND reason=?').run(row.service,row.reason);
        const closed = this.db.prepare('UPDATE incidents SET closed=? WHERE service=? AND reason=? AND closed IS NULL RETURNING id')
          .get(at,row.service,row.reason);
        if (closed) this.event(at,String(row.service),'info','Recovered #'+closed.id+' · '+row.reason);
      }
      for (const [service,reason] of conditions.values()) {
        this.db.prepare('INSERT OR IGNORE INTO pending VALUES(?,?,?)').run(service,reason,at);
        const since = Number(this.db.prepare('SELECT since FROM pending WHERE service=? AND reason=?').get(service,reason)?.since);
        if (at-since < this.policy.delay*1000) continue;
        const opened = this.db.prepare('INSERT OR IGNORE INTO incidents(service,reason,opened) VALUES(?,?,?) RETURNING id').get(service,reason,since);
        if (opened) this.event(at,service,'error','Opened #'+opened.id+' · '+reason);
      }
      this.db.prepare('INSERT INTO samples VALUES(?,?)').run(at,JSON.stringify(s));
      const cutoff = at-this.policy.days*day;
      this.db.prepare('DELETE FROM samples WHERE at<?').run(cutoff);
      this.db.prepare('DELETE FROM events WHERE at<? OR id<=(SELECT max(id)-50000 FROM events)').run(cutoff);
      this.db.prepare('DELETE FROM incidents WHERE closed<?').run(cutoff);
    });
    this.last = s;
  }
  performance(now:number) {
    return this.db.prepare(`SELECT at,data->>'release' build,data->>'cpu' cpu,data->>'memory' memory,
      (SELECT count(*) FROM json_each(data,'$.app.slots') WHERE value->>'busy'=1) busy,
      (SELECT count(*) FROM json_each(data,'$.rows') WHERE value->>'role' GLOB 'slot[0-9]*'
        AND value->>'state' IN ('healthy','running')) running,
      CASE WHEN data->>'lobby'=1 AND data->>'frontend'=1 THEN 0 ELSE 1 END failed
      FROM samples WHERE at>=? AND data->>'release' IS NOT NULL AND data->>'target' IS NULL
      AND data->>'collector'=1 AND data->>'app' IS NOT NULL
      ORDER BY at DESC LIMIT 8640`).all(now-86400000) as unknown as Reading[];
  }
  compare() {
    const releases=this.db.prepare(`SELECT data->>'release' AS build, count(*) samples,
      round(avg(data->>'cpu'),1) cpu, round(avg(data->>'memory'),1) memory,
      round(avg(data->>'disk'),1) disk FROM samples WHERE data->>'release' IS NOT NULL
      GROUP BY build ORDER BY max(at) DESC LIMIT 2`).all() as unknown as {build:string;cpu:number;memory:number}[];
    const first=this.db.prepare("SELECT data->>'memory' AS memory FROM samples WHERE at>=? ORDER BY at LIMIT 1").get(Date.now()-3600000);
    return {releases,growth:(this.last?.memory ?? 0)-Number(first?.memory ?? 0)};
  }
  status() {
    const first = Number(this.db.prepare('SELECT min(at) AS first FROM samples').get()?.first);
    const span = (this.last?.at ?? first) - first;
    const samples = this.db.prepare(`SELECT max(at) at, max(data->>'cpu') cpu, max(data->>'memory') memory,
      max(data->>'disk') disk, max(data->>'rx') rx, max(data->>'tx') tx FROM samples GROUP BY samples.at / ? ORDER BY at`)
      .all(Math.max(1, Math.ceil(span / 1440000)) * 10000);
    return { latest: this.last ?? null, samples, revision: this.revision, policy: this.policy,
      open: this.db.prepare('SELECT count(*) n FROM incidents WHERE closed IS NULL').get()?.n };
  }
  logs(before: number, service = '', level = '', search = '', start = 0, end = Number.MAX_SAFE_INTEGER) {
    return this.db.prepare(`SELECT * FROM events WHERE id<? AND at BETWEEN ? AND ? AND (?='' OR service=?)
      AND (?='' OR level=?) AND instr(lower(message),lower(?))>0 ORDER BY id DESC LIMIT 100`)
      .all(before,start,end,service,service,level,level,search);
  }
  changedIncidents(since:number) {
    return this.db.prepare('SELECT * FROM incidents WHERE closed IS NULL OR closed>=? ORDER BY id')
      .all(since) as unknown as Incident[];
  }
  latestSample() { return this.last; }
  healthSummary(since:number) {
    const stats=this.db.prepare(`SELECT count(*) samples, min(at) first, max(data->>'cpu') cpu,
      max(data->>'memory') memory, max(data->>'disk') disk, sum(data->>'lobby'=0) missed
      FROM samples WHERE at>=?`).get(since)!;
    const events=this.db.prepare(`SELECT count(*) total, sum(closed IS NULL) active,
      sum(opened>=?) opened, sum(closed>=?) recovered FROM incidents WHERE closed IS NULL OR closed>=?`)
      .get(since,since,since)!;
    return {stats,events};
  }
  incidents() {
    return this.db.prepare('SELECT * FROM incidents ORDER BY closed IS NULL DESC,id DESC LIMIT 100').all();
  }
  detail(id: number, before: number) {
    const incident = this.db.prepare('SELECT * FROM incidents WHERE id=?').get(id) as unknown as Incident | undefined;
    if (!incident) return;
    return { incident, events: this.logs(before,'','','',incident.opened-300000,(incident.closed ?? Date.now())+300000) };
  }
}
