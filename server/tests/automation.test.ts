import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {expect,it,afterEach} from 'vitest';
import {Automation,diagnose} from '../src/monitor/automation.js';
import {MonitorStore} from '../src/monitor/store.js';
const dirs:string[]=[];
afterEach(()=>{for(const d of dirs.splice(0)) rmSync(d,{recursive:true});});
function fixture() {
  const dir=mkdtempSync(tmpdir()+'/wr-auto-');
  dirs.push(dir);
  const actor={actor:'agent test',principal:'one',expires:Date.now()+900000,offline:false,
    scopes:['automation.request','automation.approve','automation.manage','releases.deploy']};
  const reviewer={...actor,actor:'admin two',principal:'two'};
  const grant=()=>writeFileSync(dir+'/access',JSON.stringify({at:Date.now(),grants:[actor]}));
  grant();
  const start=()=>new Automation(dir,dir+'/output',dir+'/access');
  return {start,actor,reviewer,grant,auto:start(),dir};
}
it('persists a supervised request, checks both accounts and consumes a controller claim',()=>{
  const {start,actor,reviewer,auto,dir}=fixture();
  expect(auto.change({action:'request',operation:'lobby'},actor)).toBe(202);
  const approve={action:'approve',id:1,revision:1};
  expect(auto.change(approve,{...actor,actor:'other installation'})).toBe(403);
  expect(auto.change({...approve,revision:0},reviewer)).toBe(409);
  expect(auto.change(approve,reviewer)).toBe(200);
  expect(start().view().proposals[0].state).toBe('approved');
  writeFileSync(dir+'/output',JSON.stringify({history:[{action:'Request #1'}]}));
  expect(auto.view().proposals[0].state).toBe('dispatched');
  expect(auto.change(approve,reviewer)).toBe(409);
});
it('requires the exact release grant at request and review',()=>{
  const {auto,actor,reviewer,grant}=fixture();
  const request={action:'request',operation:'deploy',sha:'a'.repeat(40),revision:8};
  expect(auto.change({...request,sha:'latest'},actor)).toBe(400);
  expect(auto.change({...request,operation:'delete'},actor)).toBe(400);
  expect(auto.change(request,{...actor,scopes:[]})).toBe(403);
  expect(auto.change(request,actor)).toBe(202);
  actor.scopes=[];
  grant();
  expect(auto.change({action:'approve',id:1,revision:1},reviewer)).toBe(409);
});
it('allows emergency stop offline but requires a live current revision to resume',()=>{
  const {start,auto,actor}=fixture();
  expect(auto.change({action:'request',operation:'backup'},actor)).toBe(202);
  expect(auto.change({action:'stop'},{...actor,offline:true})).toBe(200);
  expect(start().view().stopped).toBe(true);
  expect(auto.view().proposals[0].state).toBe('denied');
  const resume={action:'resume',revision:2};
  expect(auto.change(resume,{...actor,offline:true})).toBe(403);
  expect(auto.change({...resume,revision:1},actor)).toBe(409);
  expect(auto.change(resume,actor)).toBe(200);
  expect(auto.change({action:'rule',rule:'shell',enabled:true,revision:3},actor)).toBe(400);
});
it('compares builds and never proposes work against a missing incident',()=>{
  const db=new MonitorStore(':memory:');
  try {
    const s={at:Date.now()-30000,memory:20,cpu:20,disk:44,rx:0,tx:0,rows:[],release:'aaaaaaaaaa',frontend:true,lobby:true,collector:true};
    db.record(s);
    db.record({...s,at:s.at+10000,memory:40,cpu:65,release:'bbbbbbbbbb'});
    expect(diagnose(db)?.comparison.growth).toBe(20);
    expect(diagnose(db)?.findings.some(f=>f.includes('CPU'))).toBe(true);
    expect(diagnose(db,999)).toBeUndefined();
  }finally{db.close();}
});

it('stores the original requester note with the exact target through restart and approval',()=>{
  const {auto,actor,reviewer,start}=fixture();
  const request={action:'request',operation:'deploy',sha:'b'.repeat(40),revision:42};
  for(const note of [null,42,{},'  ','a'.repeat(501),'bad\u0000text','bad\u202etext'])
    expect(auto.change({...request,note},actor)).toBe(400);
  expect(auto.view().revision).toBe(0);
  expect(auto.change({...request,note:'  Fix reconnects.\n  Games continue.  '},actor)).toBe(202);
  const restarted=start();
  expect(restarted.change({action:'approve',id:1,revision:1,note:'replacement'},reviewer)).toBe(200);
  expect(start().view().proposals[0]).toMatchObject({note:'Fix reconnects. Games continue.',
    revision:42,sha:request.sha,state:'approved'});
});
