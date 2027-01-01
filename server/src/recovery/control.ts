import { existsSync, readFileSync } from 'node:fs';
import { validBackupCommand, type BackupCommand, type BackupStatus } from '@within-reason/shared';
import { atomic } from './vault.js';

export function alert(status:BackupStatus,now=Date.now()) {
  if (now-status.heartbeat>180000) return 'Backup worker offline';
  if (status.damaged?.length) return 'Damaged backup manifest · cleanup paused';
  if (status.failure) return status.failure;
  if (!status.points.length || now-status.points[0].id>1200000) return 'Scheduled backup overdue';
  if (!status.testAt || now-status.testAt>26*3600000) return 'Restore drill overdue';
}
export class BackupControl {
  constructor(private file='/recovery/status.json',private request='/data/recovery-request.json') {}
  read():BackupStatus {
    const status:BackupStatus=JSON.parse(readFileSync(this.file,'utf8'));
    status.alert=alert(status);
    if(existsSync(this.request)){
      const request=JSON.parse(readFileSync(this.request,'utf8'));
      status.pending=request.revision===status.revision && request.expires>Date.now();
    }
    return status;
  }
  issue() {
    try {return this.read().alert;}
    catch {return 'Backup worker unavailable';}
  }
  submit(body:BackupCommand & {revision:number},actor:string) {
    const s=this.read();
    if (!validBackupCommand(body,s)) return 400;
    if (body.action==='restore' && s.staged) return 409;
    if (s.pending || s.running || s.revision!==body.revision || Date.now()-s.heartbeat>180000) return 409;
    atomic(this.request,{command:body,actor,revision:s.revision,expires:Date.now()+120000});
    return 202;
  }
}
