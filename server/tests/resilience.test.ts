import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { Infrastructure } from '../src/orchestrator/infrastructure.js';
import { Resilience } from '../src/orchestrator/resilience.js';

test('settings backup survives restart, rejects stale writes and corrupt restores',()=>{
  const dir = mkdtempSync(join(tmpdir(),'operations-'));
  const infra = new Infrastructure(':memory:',{maxGameServers:3,lobbyIdleTimeoutMinutes:15,hostDisconnectGraceSeconds:60},()=>{},Date.now);
  const open = ()=>new Resilience(dir,infra,()=>{},()=>2);
  let ops = open();
  try {
    ops.sample();
    const {backups,samples} = ops.snapshot();
    expect(samples[0].games).toBe(2);
    const file = backups[0].file;
    expect(backups[0].verified).toBe(true);
    const save = {action:'save',revision:0,policy:{...ops.policy,hours:0}};
    expect(ops.change({...save,policy:{...save.policy,keep:0}},'admin')).toBe(400);
    expect(ops.change(save,'admin')).toBe(200);
    ops.close();
    ops = open();
    expect(ops.policy.hours).toBe(0);
    expect(ops.change(save,'admin')).toBe(409);
    const restore = {action:'restore',revision:1,file,capacityRevision:0};
    expect(ops.change({...restore,file:'../file'},'admin')).toBe(400);
    expect(ops.change(restore,'admin')).toBe(200);
    expect(ops.policy.hours).toBe(24);
    writeFileSync(join(dir,file),'{}');
    expect(ops.snapshot().backups[0].verified).toBe(false);
    expect(()=>ops.change({...restore,revision:2},'admin')).toThrow();
  } finally {
    ops.close();
    infra.close();
    rmSync(dir,{recursive:true});
  }
});
