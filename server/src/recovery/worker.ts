import { appendFileSync, existsSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { backupDefaults, validBackupCommand, validRetention, type BackupCommand, type BackupStatus } from '@within-reason/shared';
import { Vault, atomic, coverage, day, quarter } from './vault.js';

export class RecoveryWorker {
  private state: BackupStatus;
  private journal: string;
  private nextRetry=0;
  constructor(private vault: Vault,private status:string,private request:string) {
    this.journal=join(vault.root,'state.json');
    const saved=existsSync(this.journal)?JSON.parse(readFileSync(this.journal,'utf8')):{};
    this.state={revision:0,policy:backupDefaults,points:[],freeBytes:0,usedBytes:0,...saved,
      heartbeat:0,coverage,running:undefined};
    if (!validRetention(this.state.policy)) throw Error('Invalid retention');
    if (saved.running) this.state.failure='Backup job interrupted';
    this.refresh();
  }
  private refresh() {
    const s=this.state;
    s.points=this.vault.list();
    s.damaged=this.vault.damaged;
    s.usedBytes=s.points.reduce((total,p)=>total+p.bytes,0);
    s.freeBytes=this.vault.free();
  }
  private publish(now:number,save=true) {
    this.state.heartbeat=now;
    if(save)atomic(this.journal,this.state);
    atomic(this.status,this.state);
  }
  private command(now:number):{command:BackupCommand;actor:string}|undefined {
    if (!existsSync(this.request) || statSync(this.request).size>8192) return;
    let request;
    try {request=JSON.parse(readFileSync(this.request,'utf8'));}
    catch {return;}
    const {command,actor,revision,expires}=request??{};
    if (revision===this.state.revision && Number.isSafeInteger(expires) && expires>now &&
        typeof actor==='string' && /^[a-zA-Z0-9 -]{1,90}$/.test(actor) && validBackupCommand(command,this.state)) return {command,actor};
  }
  async tick(now=Date.now()) {
    const s=this.state;
    if(s.running)return;
    if(s.staged && s.stagedUntil && now>=s.stagedUntil){
      rmSync(join(this.vault.root,'restore-'+s.staged),{recursive:true,force:true});
      delete s.staged;
      delete s.stagedUntil;
      this.publish(now);
    }
    const requested=this.command(now);
    const due=!s.points.length || Math.floor(now/quarter)>Math.floor(s.points[0].id/quarter);
    const drill=!s.testAt || now-s.testAt>=day;
    if(!requested && (now<this.nextRetry || (!due&&!drill))) {
      if(now-s.heartbeat>=30000)this.publish(now,false);
      return;
    }
    const {command,actor}=requested??{command:due?{action:'create' as const}:{action:'test' as const,id:s.points[0].id},actor:'scheduler'};
    const {action}=command;
    const id='id' in command?command.id:now;
    s.running=action;
    s.revision++;
    this.publish(now);
    let success=false;
    try {
      if(action==='policy') s.policy=command.policy;
      else if(action==='create') {
        await this.vault.create(id,!!requested);
        s.verified=id;
        this.refresh();
        if(drill) {
          await this.vault.verify(id,'test');
          s.tested=id;
          s.testAt=now;
        }
        this.vault.prune(s.policy,now);
        this.refresh();
        delete s.failure;
      } else {
        if(action==='restore' && s.staged)throw Error('Recovery already staged');
        await this.vault.verify(id,action);
        s.verified=id;
        if(action==='test'){
          s.tested=id;s.testAt=now;
          if(s.failure==='Restore drill failed') delete s.failure;
        }
        if(action==='restore'){s.staged=id;s.stagedUntil=now+day;}
      }
      success=true;
    } catch {
      s.failure=action==='create'?'Database backup failed':action==='test'?'Restore drill failed':'Snapshot operation failed';
      this.nextRetry=now+120000;
    } finally {
      s.last={action,actor,at:now,success,...(action!=='policy'&&{id})};
      delete s.running;
      this.publish(Date.now());
      appendFileSync(join(this.vault.root,'audit.jsonl'),JSON.stringify(s.last)+'\n',{mode:0o600});
    }
  }
}
