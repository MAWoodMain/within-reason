import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { expect, it } from 'vitest';
import { backupDefaults, validRetention } from '@within-reason/shared';
import { Vault, databases, configs, retain, day, quarter } from '../src/recovery/vault.js';
import { BackupControl, alert } from '../src/recovery/control.js';
import { RecoveryWorker } from '../src/recovery/worker.js';
import { monitorApp } from '../src/monitor/http.js';
import { MonitorStore } from '../src/monitor/store.js';

const {DatabaseSync}=process.getBuiltinModule('node:sqlite');
function fixture() {
  const dir=mkdtempSync(join(tmpdir(),'wr-backup-'));
  const source=join(dir,'source');
  for(const [name,tables] of Object.entries(databases)){
    const file=join(source,name);
    mkdirSync(dirname(file),{recursive:true});
    const db=new DatabaseSync(file);
    for(const table of tables)db.exec('CREATE TABLE '+table+'(x INTEGER)');
    db.close();
  }
  for(const name of configs) {
    const file=join(source,name);
    mkdirSync(dirname(file),{recursive:true});
    writeFileSync(file,JSON.stringify({current:{sha:'1'.repeat(40)},services:{lobby:{}}}));
  }
  const vault=new Vault(join(dir,'vault'),source);
  const status=join(dir,'status.json'), request=join(dir,'request.json');
  return {vault,source,worker:new RecoveryWorker(vault,status,request),control:new BackupControl(status,request),
    close:()=>rmSync(dir,{force:true,recursive:true})};
}

it('captures committed WAL data and restores a selected snapshot without affecting later live edits',async()=>{
  const f=fixture();
  const live=new DatabaseSync(join(f.source,'lobby/accounts.sqlite'));
  try {
    live.exec('PRAGMA journal_mode=WAL; INSERT INTO accounts VALUES(1)');
    await f.worker.tick();
    const status=f.control.read(),id=status.points[0].id;
    expect(status.tested).toBe(id);
    const rescue=new Vault(join(f.source,'emergency'),'');
    await rescue.recoverFrom(f.vault.root,id);
    expect(existsSync(join(rescue.root,'restore-'+id,'controller/stack.json'))).toBe(true);
    await expect(rescue.recoverFrom(f.vault.root,id)).rejects.toThrow('Already staged');
    expect(status.alert).toBeUndefined();
    expect(alert(status,status.heartbeat+200000)).toContain('offline');
    live.exec('INSERT INTO accounts VALUES(2)');
    expect(f.control.submit({action:'restore',id,revision:status.revision},'admin test')).toBe(202);
    expect(f.control.submit({action:'create',revision:status.revision},'admin test')).toBe(409);
    await f.worker.tick();
    expect(f.control.read().staged).toBe(id);
    const file=join(f.vault.root,'restore-'+id,'lobby/accounts.sqlite');
    const copy=new DatabaseSync(file,{readOnly:true});
    expect(copy.prepare('SELECT x FROM accounts').all()).toEqual([{x:1}]);
    copy.close();
    expect(live.prepare('SELECT x FROM accounts').all()).toHaveLength(2);
    expect(f.control.submit({action:'verify',id,revision:status.revision},'admin test')).toBe(409);
    await f.worker.tick(Date.now()+day+1);
    expect(existsSync(file)).toBe(false);
  } finally {live.close();f.close();}
});

it('refuses corrupt points and incomplete inputs, preserving the existing snapshot',async()=>{
  const f=fixture();
  try {
    const id=Date.now();
    await f.vault.create(id,true);
    writeFileSync(join(f.vault.root,String(id),'lobby/accounts.sqlite.gz'),'corrupt');
    await expect(f.vault.verify(id,'restore')).rejects.toThrow();
    expect(existsSync(join(f.vault.root,'restore-'+id))).toBe(false);
    rmSync(join(f.source,'mail/mail.json'));
    await expect(f.vault.create(id+quarter,false)).rejects.toThrow();
    expect(f.vault.list()).toHaveLength(1);
    expect(()=>f.control.submit({action:'create',revision:0},'test')).toThrow();
  } finally {f.close();}
});

it('uses distinct UTC calendar buckets and protects recent manual snapshots',()=>{
  const now=Date.UTC(2027,0,1,0,30);
  const points=[0,1,2,3,4,24,31,365].map((days,i)=>({id:now-day*days,bytes:1,build:'test',manual:false}));
  points.push({...points[0],id:now-1,manual:true});
  const policy={quarters:1,hours:1,days:2,weeks:1,months:2};
  expect([...retain(points,policy,now)].sort()).toEqual([now,now-1,now-day].sort());
  expect(validRetention(backupDefaults)).toBe(true);
  expect(validRetention({...policy,quarters:0})).toBe(false);
});

it('enforces monitor read and management rights and validates point selection',async()=>{
  const f=fixture(),store=new MonitorStore(':memory:');
  const grant={actor:'admin test',expires:Date.now()+60000,scopes:['events.read'],offline:false};
  const server=monitorApp(store,async()=>grant,undefined,undefined,undefined,f.control).listen(0,'127.0.0.1');
  try{
    await once(server,'listening');
    const addr=server.address();
    if(!addr || typeof addr==='string')throw Error();
    await f.worker.tick();
    const url='http://127.0.0.1:'+addr.port+'/api/v1/monitor/backups';
    const write=(action:string)=>fetch(url,{method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify({revision:f.control.read().revision,action,id:'../escape'})});
    expect((await fetch(url)).status).toBe(200);
    expect((await write('create')).status).toBe(403);
    grant.scopes.push('monitor.manage');
    grant.offline=true;
    expect((await write('create')).status).toBe(403);
    grant.offline=false;
    expect((await write('restore')).status).toBe(400);
    expect((await write('create')).status).toBe(202);
  }finally{server.close();store.close();f.close();}
});

it('keeps scheduling when a manifest is damaged and pauses pruning',async()=>{
  const f=fixture();
  try {
    const id=Date.now()-day;
    await f.vault.create(id,false);
    writeFileSync(join(f.vault.root,String(id),'manifest.json'),'broken');
    await f.worker.tick();
    const s=f.control.read();
    expect(s.points.length).toBe(1);
    expect(s.damaged).toEqual([id]);
    expect(s.alert).toContain('cleanup paused');
    expect(existsSync(join(f.vault.root,String(id)))).toBe(true);
  }finally{f.close();}
});
