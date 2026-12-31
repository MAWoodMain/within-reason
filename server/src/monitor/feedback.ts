import { feedbackDefaults, findingNames, type IssueDetail, type DevelopmentIssue, type FeedbackView,
  type Finding, type FeedbackPolicy, type Notice } from '@within-reason/shared';
import type { Notifications } from './notifications.js';
import type { MonitorStore } from './store.js';
import { compareReadings,signals } from './regressions.js';

const {DatabaseSync}=process.getBuiltinModule('node:sqlite');
const day=86400000;
type Signal={key:string;kind:Finding;build:string|null;baseline?:string;incident?:number;at:number;evidence:string};
const buildId=(value:string|null)=>value&&/^[a-f0-9]{10}$/.test(value)?value:null;

// Generate public text solely from the fixed finding type and verified build IDs.
// Never interpolate internal evidence, raw events, accounts or player data.
export function publicDraft(issue:DevelopmentIssue) {
  const title=findingNames[issue.kind];
  const current=buildId(issue.build), previous=buildId(issue.baseline);
  const check:Record<Finding,string>={
    cpu:'Measure mean host CPU with the same number of occupied and running workers.',
    memory:'Measure host memory after warm-up. Compare stable worker counts and check for growth across sessions.',
    failures:'Count failed frontend and lobby probes separately. Exclude planned maintenance.',
    escalation:'Check service readiness and the acknowledgement workflow using a simulated outage.',
    recurrence:'Reproduce the repeated service interruption and verify recovery between occurrences.',
    repair:'Exercise the recovery path in staging and check that retries and health checks terminate safely.',
    gap:'Check event retention, cursor persistence and reconciliation across a restart.',
  };
  return {title,body:[title+'.',current?'Observed on revision '+current+'.':'',
    previous?'Compare with revision '+previous+' under equivalent worker occupancy.':'',
    check[issue.kind],
    'This is a diagnostic signal. Reproduce under controlled conditions before attributing a cause.',
    'Check the affected path and add a regression test if confirmed.',
    '<!-- within-reason-feedback-'+issue.id+' -->'].filter(Boolean).join('\n\n')};
}

export class Feedback {
  private db;
  private check=0;
  private result:Pick<FeedbackView,'comparison'|'reason'>={comparison:null,reason:'Waiting for first check.'};
  constructor(file:string,private store:MonitorStore,private notices:Notifications,private now=Date.now) {
    this.db=new DatabaseSync(file);
    this.db.exec(`CREATE TABLE IF NOT EXISTS settings(id INTEGER PRIMARY KEY,policy TEXT,revision INTEGER,cursor INTEGER);
      CREATE TABLE IF NOT EXISTS issues(id INTEGER PRIMARY KEY AUTOINCREMENT, fingerprint TEXT UNIQUE, kind TEXT,title TEXT,
        build TEXT,baseline TEXT,evidence TEXT,firstSeen INTEGER,lastSeen INTEGER,occurrences INTEGER,state TEXT,
        revision INTEGER,incident INTEGER,github INTEGER UNIQUE,reserved INTEGER,announced INTEGER DEFAULT 0);
      CREATE TABLE IF NOT EXISTS observations(id INTEGER PRIMARY KEY,at INTEGER,category TEXT,incident INTEGER);
      CREATE INDEX IF NOT EXISTS recent ON observations(category,at);
      CREATE TABLE IF NOT EXISTS activity(id INTEGER PRIMARY KEY AUTOINCREMENT,issue INTEGER,at INTEGER,action TEXT,actor TEXT);`);
    this.db.prepare('INSERT OR IGNORE INTO settings VALUES(1,?,0,0)').run(JSON.stringify(feedbackDefaults));
  }
  close(){this.db.close();}
  private options() {
    const row=this.db.prepare('SELECT * FROM settings').get()!;
    return {policy:JSON.parse(String(row.policy)) as FeedbackPolicy,revision:Number(row.revision),cursor:Number(row.cursor)};
  }
  private transaction(fn:()=>void) {
    this.db.exec('BEGIN IMMEDIATE');
    try {fn();this.db.exec('COMMIT');}catch(e){this.db.exec('ROLLBACK');throw e;}
  }
  private audit(id:number,action:string,actor='monitor') {
    this.db.prepare('INSERT INTO activity(issue,at,action,actor) VALUES(?,?,?,?)').run(id,this.now(),action,actor);
  }
  private raise(s:Signal) {
    const row=this.db.prepare(`INSERT INTO issues(fingerprint,kind,title,build,baseline,evidence,firstSeen,lastSeen,occurrences,state,revision,incident)
      VALUES(?,?,?,?,?,?,?,?,1,'open',1,?) ON CONFLICT(fingerprint) DO UPDATE SET lastSeen=excluded.lastSeen,
      occurrences=occurrences+1,evidence=excluded.evidence,incident=excluded.incident,
      revision=revision+1 WHERE issues.lastSeen<excluded.lastSeen RETURNING id,occurrences`)
      .get(s.key,s.kind,findingNames[s.kind],s.build,s.baseline??null,s.evidence,s.at,s.at,s.incident??null);
    if(row?.occurrences===1)this.audit(Number(row.id),'Created');
  }
  private consume(n:Notice,p:FeedbackPolicy) {
    const build=buildId(n.build);
    const at=n.at;
    if(n.kind==='failure'||n.kind==='gap') {
      const kind=n.kind==='gap'?'gap':'repair';
      const category=n.body.split(' · ')[0].replace(/\d+/g,'#').slice(0,65);
      this.raise({kind,key:[kind,build,category].join('/'),at,build,evidence:n.body.slice(0,220)});
    }
    if(!n.incident || !['opened','escalated'].includes(n.kind))return;
    const incident=n.incident;
    const category=n.body.split('\n')[0].slice(0,140);
    const key=[build,category].join('/');
    if(n.kind==='escalated') {
      this.raise({kind:'escalation',key:'escalation/'+key,at,build,incident,evidence:category});
      return;
    }
    this.db.prepare('INSERT OR IGNORE INTO observations VALUES(?,?,?,?)').run(n.id,at,key,incident);
    const count=Number(this.db.prepare('SELECT count(DISTINCT incident) n FROM observations WHERE category=? AND at>=?').get(key,at-day)?.n);
    if(count>=p.repeat)this.raise({kind:'recurrence',key:'repeat/'+key,at,build,incident,
      evidence:category+' · '+count+' occurrences in 24 hours'});
  }
  tick(force=false) {
    const now=this.now();
    const {policy,cursor}=this.options();
    if(!force && now-this.check<60000)return;
    const page=this.notices.view('',false,cursor);
    const result=!policy.enabled?{comparison:null,reason:'Detection paused.'}:
      this.store.latestSample()?.target?{comparison:null,reason:'Waiting for rollout to complete.'}:
      compareReadings(this.store.performance(now),now);
    this.transaction(()=>{
      if(policy.enabled) {
        if(page.gap) {
          this.raise({kind:'gap',key:'gap/'+cursor,at:now,build:null,evidence:'History expired after cursor '+cursor+'. Review current incidents.'});
          for(const i of this.store.changedIncidents(now))if(!i.closed&&!i.acknowledged)
            this.raise({kind:'escalation',key:'reconcile/'+i.id,at:now,build:null,incident:i.id,evidence:i.service+' · '+i.reason});
        }
        for(const n of page.items)this.consume(n,policy);
        const c=result.comparison;
        if(c)for(const kind of signals(c,policy)) {
          const key=[kind,c.current,c.previous].join('/');
          if(this.db.prepare('SELECT 1 FROM issues WHERE fingerprint=?').get(key))continue;
          this.raise({kind,key,at:now,build:c.current,baseline:c.previous,
            evidence:'Baseline and two five-minute windows · '+c.metrics[kind].join('% → ')+'% · '+c.counts.join('/')+
              ' samples · '+c.busy+' occupied · '+c.running+' running · threshold +'+policy[kind]+' percentage points'});
        }
      }
      this.db.prepare('UPDATE settings SET cursor=?').run(page.cursor);
      this.db.prepare('DELETE FROM observations WHERE at<?').run(now-day);
      this.db.prepare("DELETE FROM issues WHERE lastSeen<? AND state IN ('resolved','dismissed') AND reserved IS NULL").run(now-90*day);
      this.db.prepare('DELETE FROM activity WHERE id<=(SELECT max(id)-10000 FROM activity)').run();
    });
    this.result=result;
    this.check=page.more?0:now;
    for(const row of this.db.prepare('SELECT id,title FROM issues WHERE announced=0 LIMIT 10').all()) {
      this.notices.feedback(Number(row.id),String(row.title));
      this.db.prepare('UPDATE issues SET announced=1 WHERE id=?').run(row.id);
    }
  }
  view(writable:boolean,before=Number.MAX_SAFE_INTEGER):FeedbackView {
    return {...this.options(),...this.result,checked:this.check,writable,
      total:Number(this.db.prepare('SELECT count(*) n FROM issues').get()?.n),
      issues:this.db.prepare('SELECT * FROM issues WHERE id<? ORDER BY id DESC LIMIT 100').all(before) as unknown as DevelopmentIssue[]};
  }
  detail(id:number,writable:boolean):IssueDetail|undefined {
    const issue=this.db.prepare('SELECT * FROM issues WHERE id=?').get(id) as unknown as DevelopmentIssue;
    if(!issue)return;
    const history=this.db.prepare('SELECT at,action,actor FROM activity WHERE issue=? ORDER BY id DESC LIMIT 50').all(id) as unknown as IssueDetail['history'];
    return {issue,draft:publicDraft(issue),writable,history};
  }
  change(b:Record<string,any>,actor:string) {
    const {revision,id,action,policy,number}=b;
    if(action==='policy') {
      if(this.options().revision!==revision)return 409;
      if(!policy || Object.keys(policy).length!==5 || typeof policy.enabled!=='boolean' ||
          !['cpu','memory','failures','repeat'].every(k=>Number.isInteger(policy[k]) &&
            policy[k]>=(k==='repeat'?2:1) && policy[k]<=(k==='repeat'?20:100)))return 400;
      this.transaction(()=>{
        this.db.prepare('UPDATE settings SET policy=?,revision=revision+1').run(JSON.stringify(policy));
        this.audit(0,'Policy revision '+(revision+1),actor);
      });
      this.check=0;
      return 200;
    }
    if(!Number.isSafeInteger(id))return 400;
    const issue=this.detail(id,true)?.issue;
    if(!issue || revision!==issue.revision)return 409;
    let {state,reserved,github}=issue;
    if(action==='reserve') {
      if(github || reserved || !['open','tracking'].includes(state))return 409;
      reserved=this.now();
    } else if(action==='release') {
      if(!reserved)return 409;
      reserved=null;
    } else if(action==='link') {
      if(!Number.isSafeInteger(number)||number<=0)return 400;
      if(github||this.db.prepare('SELECT id FROM issues WHERE github=?').get(number))return 409;
      github=number;reserved=null;state='tracking';
    } else if(['open','tracking','resolved','dismissed'].includes(action)) {
      if(reserved)return 409;
      state=action;
    } else return 400;
    this.transaction(()=>{
      this.db.prepare('UPDATE issues SET revision=revision+1,state=?,reserved=?,github=? WHERE id=?').run(state,reserved,github,id);
      this.audit(id,action==='link'?'Linked #'+number:action,actor);
    });
    return 200;
  }
}
