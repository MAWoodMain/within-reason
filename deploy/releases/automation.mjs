import { readFileSync } from 'node:fs';
import { persist } from './host.mjs';

// Fixed paths and action vocabulary. No arguments from a proposal reach Docker.
export function governor(dir='/control', journal='/state/telemetry/actions.json', now=Date.now) {
  let data;
  try { data=JSON.parse(readFileSync(journal,'utf8')); }
  catch (e) {
    if (e.code!=='ENOENT') throw e;
    data={sequence:0,history:[],consumed:{},attempts:{}};
  }
  function policy() {
    try {
      const p=JSON.parse(readFileSync(dir+'/state.json','utf8'));
      if (p.stopped===false && p.rules && Array.isArray(p.proposals)) return p;
    } catch { /* Missing policy fails closed. */ }
    return {stopped:true,rules:{},proposals:[]};
  }
  const allowed=rule=>policy().rules[rule]===true;
  function log(action,result,actor='controller') {
    data.history.unshift({id:++data.sequence,action,result,actor,at:now()});
    data.history=data.history.slice(0,500);
    persist(journal,data);
  }
  function recent(key) { return (data.attempts[key]??[]).filter(t=>now()-t<3600000); }
  function due(key,delay=120000,limit=3) {
    const times=recent(key);
    return times.length<limit && (!times.length || now()-times.at(-1)>=delay);
  }
  function start(key,action) {
    data.attempts[key]=[...recent(key),now()];
    log(action,'started');
  }
  function proposal() {
    return policy().proposals.find(p=>p.state==='approved' && Number.isSafeInteger(p.id) &&
      p.expires>now() && p.expires<=now()+60000 && !data.consumed[p.id] &&
      ['lobby','backup','deploy','rollback'].includes(p.action));
  }
  function claim(p) {
    if (proposal()?.id!==p.id) return false;
    for (const [id,expiry] of Object.entries(data.consumed)) if (expiry<now()-3600000) delete data.consumed[id];
    data.consumed[p.id]=p.expires;
    log('Request #'+p.id,p.action+' claimed');
    return true;
  }
  return {policy,allowed,log,start,due,recent,proposal,claim};
}
