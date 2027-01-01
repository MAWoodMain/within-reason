import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { approvalNoteLimit, automationRules, type Activity, type AutomationState, type Operation, type Rules } from '@within-reason/shared';
import type { Grant } from './access.js';
import type { MonitorStore } from './store.js';

type Identity = Omit<Grant,'digest'> & { offline:boolean };
function read(file:string) {
  try { return JSON.parse(readFileSync(file,'utf8')); }
  catch (e:any) { if (e.code!=='ENOENT') throw e; }
}
export const permission = (action:Operation) => action==='deploy'||action==='rollback' ? 'releases.'+action : 'automation.request';

export class Automation {
  private state:AutomationState;
  constructor(private dir:string, private source='/collector/actions.json', private feed='/feed/access.json') {
    mkdirSync(dir,{recursive:true,mode:0o700});
    this.state=read(dir+'/state.json') ?? {revision:0,stopped:false,history:[],proposals:[],
      rules:Object.fromEntries(Object.keys(automationRules).map(k=>[k,true])) as Rules};
    this.save(this.state);
  }
  private save(next:AutomationState) {
    const file=this.dir+'/state.json';
    writeFileSync(file+'.tmp',JSON.stringify(next),{mode:0o600,flush:true});
    renameSync(file+'.tmp',file);
    this.state=next;
  }
  private log(next:AutomationState,actor:string,action:string,result:string) {
    next.history.unshift({id:++next.revision,at:Date.now(),actor,action,result});
    next.history.length=Math.min(500,next.history.length);
    this.save(next);
  }
  private outcomes():Activity[] { return read(this.source)?.history ?? []; }
  reconcile() {
    const now=Date.now(), outcomes=this.outcomes();
    for (const p of this.state.proposals) {
      if (!['pending','approved'].includes(p.state)) continue;
      const sent=outcomes.some(o=>o.action==='Request #'+p.id);
      if (!sent && p.expires>now) continue;
      const next=structuredClone(this.state);
      const row=next.proposals.find(x=>x.id===p.id)!;
      row.state=sent?'dispatched':'expired';
      this.log(next,'monitor','Request #'+row.id,row.state);
    }
  }
  view() {
    this.reconcile();
    const local=this.state.history.map(e=>({...e,source:'monitor'}));
    const remote=this.outcomes().map(e=>({...e,source:'controller'}));
    return {...this.state,history:[...local,...remote].sort((a,b)=>b.at-a.at)};
  }
  change(body:Record<string,any>,grant:Identity) {
    this.reconcile();
    const {action,id,rule,enabled,operation,sha,revision}=body;
    const {actor,principal,scopes,offline}=grant;
    if (!principal || (offline && action!=='stop')) return 403;
    const next=structuredClone(this.state);
    if (action==='stop'||action==='resume'||action==='rule') {
      if (!scopes.includes('automation.manage')) return 403;
      if (action!=='stop' && revision!==next.revision) return 409;
      if (action==='rule') {
        if (!Object.hasOwn(automationRules,rule) || typeof rule!=='string' || typeof enabled!=='boolean') return 400;
        next.rules[rule as keyof Rules]=enabled;
        this.log(next,actor,rule,enabled?'enabled':'disabled');
      } else {
        next.stopped=action==='stop';
        if (next.stopped) for (const p of next.proposals) if (['approved','pending'].includes(p.state)) p.state='denied';
        this.log(next,actor,action,'saved');
      }
      return 200;
    }
    if (next.stopped) return 409;
    if (action==='request') {
      if (!['lobby','backup','deploy','rollback'].includes(operation)) return 400;
      if (!scopes.includes(permission(operation))) return 403;
      const note=body.note;
      if (note!==undefined && (typeof note!=='string' || !note.trim() || note.length>approvalNoteLimit ||
          /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(note))) return 400;
      const release=operation==='deploy'||operation==='rollback';
      if (release && (typeof sha!=='string'||!/^[a-f0-9]{40}$/.test(sha)||!Number.isSafeInteger(revision))) return 400;
      if (next.proposals.some(p=>['pending','approved'].includes(p.state)&&p.action===operation)) return 409;
      next.proposals.unshift({id:next.revision+1,action:operation,actor,owner:principal,state:'pending',
        expires:Date.now()+900000,...(note?{note:note.trim().replace(/\s+/gu,' ')}:{}),...(release?{sha,revision}:{})});
      next.proposals=next.proposals.slice(0,100);
      this.log(next,actor,'Request #'+(next.revision+1),operation+' pending');
      return 202;
    }
    if (action!=='approve' && action!=='deny') return 400;
    if (!scopes.includes('automation.approve')) return 403;
    const p=next.proposals.find(row=>row.id===id);
    if (!p || p.state!=='pending' || revision!==next.revision) return 409;
    if (action==='approve') {
      if (p.owner===principal || !scopes.includes(permission(p.action))) return 403;
      const feed=read(this.feed);
      if (!feed || Date.now()-feed.at>30000 || !feed.grants.some((g:Grant)=>g.actor===p.actor &&
          g.principal===p.owner && g.expires>Date.now() && g.scopes.includes(permission(p.action)))) return 409;
      p.expires=Math.min(p.expires,Date.now()+60000,grant.expires);
    }
    p.state=action==='approve'?'approved':'denied';
    p.reviewer=actor;
    this.log(next,actor,'Request #'+id,p.state);
    return 200;
  }
}

export function diagnose(store:MonitorStore,id?:number) {
  const {latest:v,open}=store.status();
  const incidents=store.incidents();
  const incident=id===undefined?undefined:store.detail(id,Number.MAX_SAFE_INTEGER)?.incident;
  if (id!==undefined && !incident) return;
  const findings:string[]=[];
  if (!v || Date.now()-v.at>60000) findings.push('Stale sample. Check the independent monitor.');
  if (!v?.collector) findings.push('Controller feed missing. Check collector health.');
  if (v?.failed) findings.push('Release failed. Inspect rollout history before rollback.');
  if (v?.app?.waiting) findings.push('Games waiting. Review pool capacity and worker availability.');
  if (v?.app && v.app.slots.every(slot=>slot.busy)) findings.push('All slots are reserved. Wait for a game to finish before maintenance.');
  if (v?.app?.hours && !v.app.verified) findings.push('Settings backup verification failed.');
  for (const row of v?.rows ?? []) {
    if (row.restarts) findings.push(row.role+' has restarted '+row.restarts+' times. Review recent errors.');
  }
  for (const row of incidents.filter(i=>!i.closed)) {
    findings.push(row.service+' · '+row.reason+' · '+incidents.filter(i=>i.reason===row.reason&&i.service===row.service).length+' recent occurrences');
  }
  const comparison=store.compare();
  if (comparison.growth>=10) findings.push('Memory rose by at least ten percentage points in the last hour.');
  if (comparison.releases.length===2 && comparison.releases[0].cpu-comparison.releases[1].cpu>=15)
    findings.push('Average CPU increased after deployment. Compare game load before attributing the change.');
  if (incident) {
    const timeline=store.detail(incident.id,Number.MAX_SAFE_INTEGER)?.events ?? [];
    const related=timeline.filter(e=>Number(e.at)<=incident.opened &&
      /^(Rolling out|Active release|Settings revision|Container restarted)/.test(String(e.message)));
    for (const e of related.slice(0,4)) findings.push('Before onset · '+e.service+' · '+e.message);
  }
  const plan=incident && !incident.closed && v && Date.now()-v.at<60000 ?
    incident.service==='backup'?'backup':incident.service==='lobby'?'lobby':null : null;
  return {at:v?.at,open,incident,findings,comparison,plan,
    advice:plan?'Requires approval from another administrator account.':'Inspect the timeline. No manual action proposed.'};
}
