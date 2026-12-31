import { mkdtempSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { afterEach,it,expect } from 'vitest';
import { noticeDefaults,type MonitorSample } from '@within-reason/shared';
import { MonitorStore } from '../src/monitor/store.js';
import { Notifications,openQueue,reportDay } from '../src/monitor/notifications.js';
import { deliver } from '../src/monitor/delivery.js';
import { monitorApp } from '../src/monitor/http.js';
import { once } from 'node:events';

const cleanup:(()=>void)[]=[];
afterEach(()=>{for(const fn of cleanup.splice(0))fn();});
function fixture() {
  const dir=mkdtempSync(tmpdir()+'/wr-notices-');
  const store=new MonitorStore(':memory:');
  store.configure(0,{...store.status().policy,delay:0},'test');
  let now=Date.parse('2026-07-01T06:59:00Z');
  const open=()=>new Notifications(dir,store,()=>now);
  const db=openQueue(dir);
  let n=open();
  const sample=(lobby:boolean):MonitorSample=>({at:now,lobby,release:'abcdef1234',cpu:25,memory:40,disk:55,
    tx:10,rx:10,collector:true,frontend:true,app:{at:now,slots:[],waiting:0,alerts:0,backup:now,hours:24,verified:true,revision:1,heartbeat:now},rows:[]});
  const tick=(seconds:number,lobby=true)=>{now+=seconds*1000;store.record(sample(lobby));n.tick([]);};
  const view=()=>n.view('one',true);
  const change=(fields:object)=>n.change({revision:view().revision,...fields},'one','test');
  const subscribe=()=>change({action:'subscribe',mode:'all'});
  const send=(fail=false,valid=true)=>deliver(db,{at:now,targets:valid?{one:'admin@example.org'}:{}},async msg=>{
    expect(msg.recipient).toBe('admin@example.org');
    if(fail)throw Error('private server response');
  },now);
  cleanup.push(()=>{n.close();db.close();store.close();rmSync(dir,{recursive:true});});
  tick(0);
  return {view,change,subscribe,store,tick,send,restart(){n.close();n=open();},get n(){return n;}};
}
it('delivers once per transition, persists escalations and cancels pending mail on acknowledgement',async()=>{
  const f=fixture();
  f.subscribe();
  f.tick(5,false);
  f.restart();
  f.tick(894,false);
  expect(f.view().items.filter(i=>i.kind==='opened')).toHaveLength(1);
  expect(f.view().items.some(i=>i.kind==='escalated')).toBe(false);
  f.tick(6,false);
  f.tick(1,false);
  expect(f.view().items.filter(i=>i.kind==='escalated')).toHaveLength(1);
  f.store.acknowledge(1,'operator');
  f.tick(1,false);
  expect(f.view().items.find(i=>i.kind==='escalated')?.delivery).toBe('cancelled');
  f.tick(10);
  expect(f.view().items.filter(i=>i.kind==='recovered')).toHaveLength(1);
  expect(f.view().items.filter(i=>i.kind==='report')).toHaveLength(1);
  expect(f.view().gap).toBe(false);
});
it('uses UK local time and runs a Monday schedule only on Mondays',()=>{
  const when=(iso:string,p=noticeDefaults)=>reportDay(Date.parse(iso),p);
  expect(when('2026-07-01T07:00:00Z')).toBe('2026-07-01');
  expect(when('2026-12-01T07:59:00Z')).toBeUndefined();
  expect(when('2026-12-01T08:00:00Z')).toBe('2026-12-01');
  const weekly={...noticeDefaults,schedule:'weekly' as const};
  expect(when('2026-12-01T08:00:00Z',weekly)).toBeUndefined();
  expect(when('2026-11-30T08:00:00Z',weekly)).toBe('2026-11-30');
});
it('bounds retries and removes ineligible destinations before sending',async()=>{
  const f=fixture();
  expect(f.change({action:'test'})).toBe(409);
  expect(f.subscribe()).toBe(200);
  expect(f.change({action:'test'})).toBe(200);
  expect(f.change({action:'test'})).toBe(429);
  await f.send(true);
  await f.send();
  expect(f.view().items.find(i=>i.kind==='test')?.attempts).toBe(1);
  f.tick(60);
  await f.send();
  expect(f.view().items.find(i=>i.kind==='test')?.delivery).toBe('sent');
  f.tick(40);
  await f.send(false,false);
  expect(f.view().subscription).toBe('off');
  expect(JSON.stringify(f.view())).not.toMatch(/example.org|private server/);
});
it('detects journal gaps and consumes both sources independently across restart',()=>{
  const f=fixture();
  const event={source:'monitor',id:2,action:'Request #2',result:'backup pending',actor:'test',at:Date.now()};
  const events=[event,{...event,source:'controller',id:1,result:'failed'}];
  f.n.tick(events);
  f.restart();
  f.n.tick(events);
  const v=f.n.view('one',true,0);
  expect(v.items.map(i=>i.kind)).toEqual(['gap','approval','failure']);
  expect(f.n.view('one',true,v.cursor).items).toHaveLength(0);
  expect(f.change({action:'policy',policy:{...noticeDefaults,hour:24}})).toBe(400);
  expect(f.change({action:'policy',policy:noticeDefaults,revision:99})).toBe(409);
});
it('applies the requesting principal, monitor permissions and live checks to email writes',async()=>{
  const f=fixture();
  const grant={offline:false,actor:'one',principal:'one',scopes:['events.read','history.read','health.read'],expires:Date.now()+60000};
  const server=monitorApp(f.store,async()=>grant,undefined,f.n).listen(0,'127.0.0.1');
  try{
    await once(server,'listening');
    const a=server.address();
    if(!a||typeof a==='string')throw Error();
    const url='http://127.0.0.1:'+a.port+'/api/v1/monitor/notifications';
    const write=()=>fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({revision:0,action:'subscribe',mode:'all',principal:'two'})});
    expect((await write()).status).toBe(403);
    grant.scopes.push('monitor.manage');
    grant.offline=true;
    expect((await write()).status).toBe(403);
    grant.offline=false;
    expect((await write()).status).toBe(200);
    expect(f.view().subscription).toBe('all');
    expect(f.n.view('two',true).subscription).toBe('off');
  } finally {server.close();}
});
