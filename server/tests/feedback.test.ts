import {it,expect,afterEach} from 'vitest';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {once} from 'node:events';
import {feedbackDefaults,type MonitorSample} from '@within-reason/shared';
import {MonitorStore} from '../src/monitor/store.js';
import {Feedback,publicDraft} from '../src/monitor/feedback.js';
import {Notifications} from '../src/monitor/notifications.js';
import {compareReadings,signals} from '../src/monitor/regressions.js';
import {monitorApp} from '../src/monitor/http.js';

const clean:(()=>void)[]=[];
afterEach(()=>{for(const fn of clean.splice(0))fn();});
function fixture(){
  let now=Date.now()-2000000;
  const dir=mkdtempSync(tmpdir()+'/wr-feedback-');
  const store=new MonitorStore(':memory:');
  const notices=new Notifications(':memory:',store,()=>now);
  const start=()=>new Feedback(dir+'/issues.sqlite',store,notices,()=>now);
  let feedback=start();
  store.configure(0,{...store.status().policy,delay:0},'test');
  const record=(options:Partial<MonitorSample>={})=>{
    now+=10000;
    store.record({at:now,release:'aaaaaaaaaa',cpu:10,memory:25,disk:30,rx:0,tx:0,
      lobby:true,frontend:true,collector:true,rows:[{role:'slot1',state:'running',counts:{}}],
      app:{at:now,revision:1,slots:[{busy:true,online:true,fenced:false}],waiting:0,backup:now,verified:true,hours:24,alerts:0,heartbeat:now},...options});
  };
  clean.push(()=>{feedback.close();notices.close();store.close();rmSync(dir,{recursive:true});});
  return {get feedback(){return feedback;},store,notices,record,now:()=>now,restart(){feedback.close();feedback=start();}};
}
it('requires two sustained matched windows and excludes unstable or missing data',()=>{
  const f=fixture();
  for(let i=0;i<80;i++)f.record();
  for(let i=0;i<80;i++)f.record({cpu:31,memory:39,release:'bbbbbbbbbb',frontend:i%5!==0});
  f.record({target:'cccccccccc',cpu:99});
  const rows=f.store.performance(f.now());
  expect(rows).toHaveLength(160);
  const result=compareReadings(rows,f.now()).comparison!;
  expect([result.busy,result.running]).toEqual([1,1]);
  expect(signals(result,feedbackDefaults)).toEqual(['cpu','memory','failures']);
  expect(signals({...result,metrics:{...result.metrics,cpu:[10,10,100]}},feedbackDefaults)).not.toContain('cpu');
  expect(compareReadings(rows.map(r=>r.build==='aaaaaaaaaa'?{...r,busy:0}:r),f.now()).comparison).toBeNull();
  expect(compareReadings(rows,f.now()+90000).comparison).toBeNull();
  f.feedback.tick();
  expect(f.feedback.view(true).total).toBe(0);
  f.record({cpu:31,memory:39,release:'bbbbbbbbbb'});
  f.feedback.tick(true);
  f.restart(); f.feedback.tick();
  expect(f.feedback.view(true).issues).toHaveLength(3);
  expect(f.notices.view('',false).items.filter(n=>n.kind==='feedback')).toHaveLength(3);
});
it('groups incidents, preserves the cursor and redacts external drafts',()=>{
  const f=fixture();
  for(let i=0;i<4;i++){
    f.record({frontend:false});f.notices.tick([]);
    f.record();f.notices.tick([]);
  }
  f.feedback.tick();
  const issue=f.feedback.view(true).issues[0];
  expect(issue.kind).toBe('recurrence');
  expect(issue.occurrences).toBe(2);
  f.restart();f.feedback.tick();
  expect(f.feedback.view(true).total).toBe(1);
  expect(f.feedback.view(true).cursor).toBeGreaterThan(0);
  const draft=publicDraft({...issue,build:'private-value',title:'private-value',evidence:'private-value'});
  expect(JSON.stringify(draft)).not.toContain('private-value');
  expect(draft.body).toContain('within-reason-feedback-');
});
it('reserves publication once, persists links and rejects stale policy changes',()=>{
  const f=fixture();
  f.notices.tick([]);
  f.notices.tick([{at:f.now(),source:'controller',id:1,action:'Backup',actor:'test',result:'failed'}]);
  f.feedback.tick();
  const change=(action:string,revision:number)=>f.feedback.change({id:1,action,number:22,revision},'operator');
  expect(change('reserve',1)).toBe(200);
  expect(change('reserve',1)).toBe(409);
  expect(change('reserve',2)).toBe(409);
  expect(change('link',2)).toBe(200);
  expect(change('reserve',3)).toBe(409);
  expect(change('resolved',3)).toBe(200);
  expect(f.feedback.detail(1,true)?.issue.github).toBe(22);
  const policy={action:'policy',policy:feedbackDefaults,revision:0};
  expect(f.feedback.change({...policy,policy:{...feedbackDefaults,cpu:-1}},'op')).toBe(400);
  expect(f.feedback.change(policy,'op')).toBe(200);
  expect(f.feedback.change(policy,'op')).toBe(409);
});
it('requires all read grants and live management permission to change feedback',async()=>{
  const f=fixture();
  const grant={actor:'test',expires:Date.now()+120000,offline:false,scopes:['events.read','monitor.manage']};
  const server=monitorApp(f.store,async()=>grant,undefined,undefined,f.feedback).listen(0,'127.0.0.1');
  try{
    await once(server,'listening');
    const a=server.address();if(!a||typeof a==='string')throw Error();
    const url='http://127.0.0.1:'+a.port+'/api/v1/monitor/feedback';
    const write=()=>fetch(url,{method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify({action:'policy',policy:feedbackDefaults,revision:0})});
    expect((await fetch(url+'/1')).status).toBe(403);
    expect((await write()).status).toBe(403);
    grant.scopes.push('health.read','history.read');
    grant.offline=true;
    expect((await fetch(url)).status).toBe(200);
    expect((await write()).status).toBe(403);
    grant.offline=false;
    expect((await write()).status).toBe(200);
  }finally{server.close();}
});
