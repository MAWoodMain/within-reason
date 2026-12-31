import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import type { Request } from 'express';
import { parseCookies } from '../security/sessionCookie.js';
import type { Accounts } from '../security/accounts.js';
import type { Infrastructure } from '../orchestrator/infrastructure.js';
import type { Resilience } from '../orchestrator/resilience.js';
import type { GameController } from '../games/controller.js';

export function monitorKey(req: Request) {
  const authorization = req.get('authorization');
  const credential = authorization === undefined ? parseCookies(req.headers.cookie).get('within_reason_account')
    : /^Bearer (wr1_[\w-]{43})$/i.exec(authorization)?.[1];
  return credential && createHash('sha256').update(credential).digest('hex');
}

export const monitorScopes:string[]=['health.read','history.read','events.read','monitor.manage',
  'automation.request','automation.manage','automation.approve','releases.deploy','releases.rollback'];
export type Grant = { digest: string; expires: number; actor: string; principal?: string; scopes: string[] };
export const principalId=(owner:string)=>createHash('sha256').update(owner).digest('hex').slice(0,12);
export function accessList(accounts: Accounts) {
  return accounts.agents.monitorGrants().filter(row => !accounts.privacy.required(row.owner)).map(row => ({
    digest: row.digest, expires: row.expires, actor: row.actor, principal:principalId(row.owner),
    scopes: row.scopes.filter(scope => monitorScopes.includes(scope)),
  }));
}

// Separate private subdirectory. Never mount the account database or application
// data into the monitor. Refresh atomically, including on logout and demotion.
export function publisher(dir: string, accounts: Accounts, infra: Infrastructure, resilience: Resilience, games: GameController) {
  mkdirSync(dir, { recursive:true, mode:0o700 });
  function write(name: string, data: unknown) {
    writeFileSync(dir+'/'+name+'.tmp',JSON.stringify(data),{mode:0o600});
    renameSync(dir+'/'+name+'.tmp',dir+'/'+name);
  }
  // The mail worker alone receives delivery addresses. The monitor supplies
  // pseudonymous opt-ins, never an arbitrary destination.
  function publishTargets() {
    const mail=dir+'-mail';
    mkdirSync(mail,{recursive:true,mode:0o700});
    let selected:string[]=[];
    try {
      const list=JSON.parse(readFileSync(join(dir,'../monitor/delivery/selected.json'),'utf8'));
      if (Array.isArray(list)) selected=list;
    } catch { /* No subscriptions yet. */ }
    const targets=selected.length ? Object.fromEntries(accounts.list()
      .filter(a=>a.admin && selected.includes(principalId(a.id)) && !accounts.privacy.required(a.id))
      .map(a=>[principalId(a.id),a.email])) : {};
    writeFileSync(mail+'/targets.tmp',JSON.stringify({at:Date.now(),targets}),{mode:0o600});
    renameSync(mail+'/targets.tmp',mail+'/targets.json');
  }
  function access() {
    try { publishTargets(); } catch { console.warn('[Monitor] Mail target refresh failed'); }
    try { write('access.json',{at:Date.now(), grants:accessList(accounts)}); }
    catch { console.warn('[Monitor] Grant export failed'); }
  }
  function sample() {
    access();
    try {
      const { waiting, slots } = games.poolSnapshot();
      const { backups, alerts, policy } = resilience.snapshot();
      write('app.json',{at:Date.now(), revision:infra.snapshot().revision, waiting,
        slots:slots.map(({busy,online,fenced}) => ({busy,online,fenced})),
        backup:backups.length ? parseInt(backups[0].file) : null, verified:backups[0]?.verified ?? false,
        hours:policy.hours, alerts:alerts.length, heartbeat:infra.releaseStatus()?.heartbeat ?? 0});
    } catch { console.warn('[Monitor] Operations export failed'); }
  }
  sample();
  const timer = setInterval(sample,15000);
  timer.unref();
  return { access, stop: () => clearInterval(timer) };
}
