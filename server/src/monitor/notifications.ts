import { randomUUID } from 'node:crypto';
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { noticeDefaults, type NoticePolicy, type NoticeKind, type NoticeView, type Subscription } from '@within-reason/shared';
import type { Automation } from './automation.js';
import type { MonitorStore } from './store.js';
const {DatabaseSync}=process.getBuiltinModule('node:sqlite');
const day=86400000;
const local=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',weekday:'short',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'});
export function reportDay(at:number,policy:NoticePolicy) {
  const {year,month,day,hour,weekday}=Object.fromEntries(local.formatToParts(at).map(p=>[p.type,p.value]));
  if (policy.schedule==='off'|| Number(hour)<policy.hour || policy.schedule==='weekly'&&weekday!=='Mon') return;
  return year+'-'+month+'-'+day;
}
function valid(p:NoticePolicy) {
  return !!p && Object.keys(p).length===Object.keys(noticeDefaults).length &&
    [p.incidents,p.recovery,p.failures,p.approvals,p.releases].every(v=>typeof v==='boolean') &&
    ['daily','weekly','off'].includes(p.schedule) && Number.isInteger(p.hour) && p.hour>=0 && p.hour<=23 &&
    Number.isInteger(p.escalateMinutes) && p.escalateMinutes>=1 && p.escalateMinutes<=1440;
}

export function openQueue(dir:string) {
  if (dir!==':memory:') mkdirSync(dir,{recursive:true,mode:0o700});
  const db=new DatabaseSync(dir===':memory:'?dir:dir+'/notifications.sqlite');
  db.exec(`PRAGMA busy_timeout=2000;
    PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS config (key TEXT PRIMARY KEY,value TEXT);
    CREATE TABLE IF NOT EXISTS recipients (principal TEXT PRIMARY KEY, mode TEXT);
    CREATE TABLE IF NOT EXISTS notices (id INTEGER PRIMARY KEY AUTOINCREMENT,sourceKey TEXT UNIQUE,at INTEGER,
      kind TEXT,title TEXT,body TEXT,incident INTEGER,build TEXT);
    CREATE TABLE IF NOT EXISTS deliveries (notice INTEGER,principal TEXT,status TEXT,attempts INTEGER,
      due INTEGER,requestId TEXT, PRIMARY KEY(notice,principal), FOREIGN KEY(notice) REFERENCES notices(id) ON DELETE CASCADE);
    CREATE INDEX IF NOT EXISTS pending_mail ON deliveries(status,due);
    PRAGMA foreign_keys=ON;`);
  return db;
}
type Journal=ReturnType<Automation['view']>['history'];
export class Notifications {
  private db;
  private at=0;
  constructor(private dir:string,private store:MonitorStore,private now=Date.now) {
    this.db=openQueue(dir);
    this.publish();
  }
  close(){this.db.close();}
  private get(key:string) {return this.db.prepare('SELECT value FROM config WHERE key=?').get(key)?.value;}
  private set(key:string,value:number|string) {this.db.prepare('INSERT OR REPLACE INTO config VALUES(?,?)').run(key,String(value));}
  private get policy():NoticePolicy {return JSON.parse(String(this.get('policy')??JSON.stringify(noticeDefaults)));}
  private get revision(){return Number(this.get('revision')??0);}
  private publish(){
    if(this.dir===':memory:')return;
    const file=this.dir+'/selected.json';
    const ids=this.db.prepare('SELECT principal FROM recipients').all().map(r=>r.principal);
    writeFileSync(file+'.tmp',JSON.stringify(ids),{mode:0o600});
    renameSync(file+'.tmp',file);
  }
  private transaction<T>(fn:()=>T) {
    this.db.exec('BEGIN IMMEDIATE');
    try{const result=fn();this.db.exec('COMMIT');return result;}
    catch(e){this.db.exec('ROLLBACK');throw e;}
  }
  private add(key:string,kind:NoticeKind,title:string,body:string,incident:number|null=null,only?:string) {
    if(this.db.prepare('SELECT 1 FROM notices WHERE sourceKey=?').get(key))return;
    const row=this.db.prepare('INSERT INTO notices(sourceKey,at,kind,title,body,incident,build) VALUES(?,?,?,?,?,?,?) RETURNING id')
      .get(key,this.at,kind,title,body,incident,this.store.latestSample()?.release??null);
    if(!row || kind==='settings')return;
    for(const r of this.db.prepare('SELECT principal,mode FROM recipients').all()) {
      if(only ? r.principal!==only : r.mode!=='all' && r.mode!==(kind==='report'?'reports':'alerts'))continue;
      this.db.prepare("INSERT INTO deliveries VALUES(?,?,'queued',0,?,?)").run(row.id,r.principal,this.at,randomUUID());
    }
  }
  private incidentEvents(p:NoticePolicy) {
    const since=Number(this.get('last')??this.at);
    for(const i of this.store.changedIncidents(since)) {
      const key='incident/'+i.id+'/';
      const detail=i.service+' · '+i.reason+'\nOpened '+new Date(i.opened).toISOString()+'\n/admin/incidents/'+i.id;
      if(i.closed || i.acknowledged || !p.incidents) this.db.prepare(`UPDATE deliveries SET status='cancelled' WHERE status='queued'
        AND notice IN (SELECT id FROM notices WHERE incident=? AND kind IN ('opened','escalated'))`).run(i.id);
      if(i.closed) {
        if(p.recovery)this.add(key+'closed','recovered','Recovered #'+i.id+' · '+i.service,detail+'\nRecovered '+new Date(i.closed).toISOString(),i.id);
      } else if(p.incidents && !i.acknowledged) {
        this.add(key+'opened','opened','Incident #'+i.id+' · '+i.service,detail,i.id);
        if(this.at-i.opened>=p.escalateMinutes*60000) {
          this.db.prepare(`UPDATE deliveries SET status='cancelled' WHERE status='queued'
            AND notice IN (SELECT id FROM notices WHERE incident=? AND kind='opened')`).run(i.id);
          this.add(key+'escalated','escalated','Unacknowledged #'+i.id+' · '+i.service,detail+'\nReview and acknowledge this incident.',i.id);
        }
      }
    }
    this.set('last',this.at);
  }
  private actions(rows:Journal,p:NoticePolicy) {
    for(const source of ['monitor','controller']) {
      const events=rows.filter(e=>e.source===source).sort((a,b)=>a.id-b.id);
      const previous=this.get(source);
      const cursor=Number(previous??events.at(-1)?.id??0);
      if(!events.length && previous!==undefined) continue;
      const fresh=events.filter(e=>e.id>cursor);
      if(fresh.length && fresh[0].id>cursor+1) this.add(source+'/gap/'+cursor,'gap','Action history gap',source+' · Some events expired before collection.');
      for(const e of fresh) {
        const key=source+'/'+e.id;
        if(p.approvals && e.result.endsWith(' pending'))
          this.add(key,'approval','Approval requested',e.action+' · '+e.result+'\n/admin/approvals');
        else if(p.failures && /failed|invalid|heartbeat missing|restoring|rolled back/i.test(e.result))
          this.add(key,'failure','Recovery needs attention',e.action+' · '+e.result+'\n/admin/automation/history');
        else if(p.releases && e.action==='Release' && /^Deployed /.test(e.result))
          this.add(key,'release','Deployment complete',e.result+'\n/admin/releases');
      }
      this.set(source,fresh.at(-1)?.id??cursor);
    }
  }
  feedback(id:number,title:string) {
    this.at=this.now();
    this.transaction(()=>this.add('feedback/'+id,'feedback','Development review · '+title,
      'Review issue #'+id+' in the admin portal.\n/admin/feedback/'+id));
  }
  summary(weekly:boolean,at=this.now()) {
    const {stats,events}=this.store.healthSummary(at-(weekly?7:1)*day);
    const v=this.store.latestSample();
    return [weekly?'Last seven days':'Last 24 hours',
      'Available samples · '+stats.samples+(stats.first?' since '+new Date(Number(stats.first)).toISOString():''),
      'Release · '+(v?.release??'unknown')+' · '+(v&&at-v.at<60000?'fresh reading':'stale reading'),
      'Peak CPU / memory / data disk · '+[stats.cpu,stats.memory,stats.disk].map(n=>n==null?'—':n+'%').join(' / '),
      'Lobby probe failures · '+Number(stats.missed),
      'Incidents · '+Number(events.opened)+' opened · '+Number(events.recovered)+' recovered · '+Number(events.active)+' still open',
      'Backup · '+(v?.app?.verified && v.app.backup?'verified '+new Date(v.app.backup).toISOString():'unknown or unverified'),
      'Worker reservations · '+(v?.app?v.app.slots.filter(s=>s.busy).length+' of '+v.app.slots.length:'unknown'),
      '/admin/diagnostics'].join('\n');
  }
  tick(journal?:Journal) {
    this.at=this.now();
    this.transaction(()=>{
      const p=this.policy;
      this.incidentEvents(p);
      if(journal)this.actions(journal,p);
      const today=reportDay(this.at,p);
      if(this.get('installed')===undefined) {
        this.set('installed',this.at);
        if(today)this.set('report',today);
      }
      if(today && this.get('report')!==today) {
        this.add('report/'+today,'report','Health report · '+today,this.summary(p.schedule==='weekly',this.at));
        this.set('report',today);
      }
      const active=this.store.changedIncidents(this.at).filter(i=>!i.closed).map(i=>i.id);
      this.db.prepare('DELETE FROM notices WHERE at<? AND (incident IS NULL OR incident NOT IN (SELECT value FROM json_each(?)))')
        .run(this.at-30*day,JSON.stringify(active));
    });
  }
  view(principal:string,writable:boolean,after?:number):NoticeView {
    const items=this.db.prepare(`SELECT n.*,d.status delivery,d.attempts FROM notices n
      LEFT JOIN deliveries d ON n.id=d.notice AND d.principal=? WHERE n.id>?
      ORDER BY n.id ${after===undefined?'DESC':'ASC'} LIMIT 101`).all(principal,after??0) as unknown as NoticeView['items'];
    const counts=this.db.prepare("SELECT sum(status IN ('queued','sending')) queued,sum(status='failed') failed FROM deliveries WHERE principal=?").get(principal)!;
    return {revision:this.revision,policy:this.policy,writable,mailer:this.now()-Number(this.get('heartbeat')??0)<90000,
      subscription:(this.db.prepare('SELECT mode FROM recipients WHERE principal=?').get(principal)?.mode??'off') as Subscription,
      subscribers:Number(this.db.prepare('SELECT count(*) n FROM recipients').get()?.n),
      queued:Number(counts.queued),failed:Number(counts.failed),items:items.slice(0,100),more:items.length>100,
      cursor:(after===undefined?items[0]:items[Math.min(99,items.length-1)])?.id??after??0,
      gap:after!==undefined && !!items.length && items[0].id>after+1};
  }
  change(body:Record<string,unknown>,principal:string,actor:string) {
    this.at=this.now();
    const result=this.transaction(()=>{
      const {action,revision,policy,mode}=body;
      if(revision!==this.revision)return 409;
      if(action==='policy') {
        if(!valid(policy as NoticePolicy))return 400;
        const next=policy as NoticePolicy;
        const categories={incidents:['opened','escalated'],recovery:['recovered'],failures:['failure'],
          approvals:['approval'],releases:['release'],schedule:['report']} as const;
        for(const [key,kinds] of Object.entries(categories)) {
          const enabled=next[key as keyof NoticePolicy];
          if(enabled===false || enabled==='off') this.db.prepare(`UPDATE deliveries SET status='cancelled' WHERE status='queued'
            AND notice IN (SELECT id FROM notices WHERE kind IN (SELECT value FROM json_each(?)))`).run(JSON.stringify(kinds));
        }
        this.set('policy',JSON.stringify(next));
      } else if(action==='subscribe') {
        if(!['off','all','alerts','reports'].includes(String(mode))||typeof mode!=='string')return 400;
        this.db.prepare("UPDATE deliveries SET status='cancelled' WHERE principal=? AND status='queued'").run(principal);
        this.db.prepare('DELETE FROM recipients WHERE principal=?').run(principal);
        if(mode!=='off')this.db.prepare('INSERT INTO recipients VALUES(?,?)').run(principal,mode);
      } else if(action==='test') {
        if(!this.db.prepare('SELECT 1 FROM recipients WHERE principal=?').get(principal))return 409;
        if(this.at-Number(this.get('test/'+principal)??0)<60000)return 429;
        this.set('test/'+principal,this.at);
        this.add('test/'+randomUUID(),'test','Notification delivery test','The independent mail worker can deliver operational alerts.',null,principal);
      } else return 400;
      this.set('revision',this.revision+1);
      this.add('settings/'+this.revision,'settings','Notification settings · '+action,actor+' · revision '+this.revision);
      return 200;
    });
    if(result===200 && body.action==='subscribe')this.publish();
    return result;
  }
}
