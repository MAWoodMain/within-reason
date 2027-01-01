import type { BackupControl } from '../recovery/control.js';
import type { Feedback } from './feedback.js';
import type { Notifications } from './notifications.js';
import { Automation, diagnose } from './automation.js';
import { readFileSync } from 'node:fs';
import express, { type Request } from 'express';
import { monitorKey, type Grant } from './access.js';
import type { MonitorStore } from './store.js';
import { parseCookies } from '../security/sessionCookie.js';

export function cachedGrant(key: string, feed: {at: number; grants: Grant[]}, now: number) {
  if (now < feed.at || now-feed.at > 1800000) return;
  return feed.grants.find(row => row.digest === key && row.expires > now);
}
export async function resolveGrant(req: Request) {
  const key = monitorKey(req);
  if (!key) return;
  const headers: Record<string,string> = req.headers.authorization !== undefined ?
    { authorization:req.headers.authorization } :
    { cookie:'within_reason_account='+encodeURIComponent(parseCookies(req.headers.cookie).get('within_reason_account') ?? '') };
  let result;
  try {
    result = await fetch('http://127.0.0.1:18453/api/monitor-access',{headers,redirect:'manual',signal:AbortSignal.timeout(1800)});
  } catch {
    // Never serve a cached grant following an explicit authentication rejection.
    if (req.method !== 'GET' && !(req.method==='POST' && req.path==='/automation' && req.body?.action==='stop')) return;
    try {
      const row = cachedGrant(key,JSON.parse(readFileSync('/feed/access.json','utf8')),Date.now());
      if (row) return { ...row, offline:true };
    } catch { /* Missing or unreadable cache fails closed. */ }
    return;
  }
  if (!result.ok) return;
  const grant = await result.json() as Omit<Grant,'digest'>;
  return { ...grant, offline:false };
}

export function monitorApp(store: MonitorStore, auth = resolveGrant, automation?:Automation, notifications?:Notifications, feedback?:Feedback, backups?:BackupControl) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({limit:'4kb'}));
  app.get('/ready', (_req,res) => res.sendStatus(store.fresh() ? 200 : 503));
  const api = express.Router();
  api.use(async (req,res,next) => {
    res.set({'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
    const write = req.method === 'POST';
    if (write && (!req.is('application/json') || !req.body ||
        (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin'))) return res.sendStatus(403);
    const grant = await auth(req);
    if (!grant || grant.expires <= Date.now()) return res.sendStatus(401);
    const writable = !grant.offline && grant.scopes.includes('monitor.manage');
    if (automation && req.path==='/automation' && write) {
      const code=automation.change(req.body,grant);
      return res.status(code).json({ok:code<300,queued:code===202});
    }
    if (/^\/feedback(?:\/|$)/i.test(req.path) &&
        !['health.read','history.read','events.read'].every(k=>grant.scopes.includes(k)))return res.sendStatus(403);
    const required = /^\/(automation|diagnose|notifications|reports)\/?$/i.test(req.path) ? ['events.read','health.read','history.read'] : /^\/status\/?$/i.test(req.path) ? ['health.read','history.read'] : ['events.read'];
    if (write ? !writable : !required.every(scope => grant.scopes.includes(scope))) return res.sendStatus(403);
    res.locals.grant=grant;
    res.locals.actor = grant.actor;
    res.locals.writable = writable;
    res.locals.offline = grant.offline;
    next();
  });
  api.get('/backups', (_req,res)=>{
    if (!backups) return res.sendStatus(503);
    try { res.json({...backups.read(), writable:res.locals.writable}); }
    catch { res.sendStatus(503); }
  });
  api.post('/backups',(req,res)=>{
    if (!backups) return res.sendStatus(503);
    if (!res.locals.grant.scopes.includes('events.read')) return res.sendStatus(403);
    try {
      const code=backups.submit(req.body,res.locals.actor);
      res.status(code).json({queued:code===202});
    } catch {res.sendStatus(503);}
  });
  api.get('/feedback',(req,res)=>{
    if(!feedback)return res.sendStatus(503);
    const before=Number(req.query.before??Number.MAX_SAFE_INTEGER);
    if(!Number.isSafeInteger(before)||before<1)return res.sendStatus(400);
    res.json(feedback.view(res.locals.writable,before));
  });
  api.get('/feedback/:id',(req,res)=>{
    if(!feedback)return res.sendStatus(503);
    const id=Number(req.params.id);
    if(!Number.isSafeInteger(id)||id<1)return res.sendStatus(400);
    const result=feedback.detail(id,res.locals.writable);
    if(!result)return res.sendStatus(404);
    res.json(result);
  });
  api.post('/feedback',(req,res)=>{
    if(!feedback)return res.sendStatus(503);
    const code=feedback.change(req.body,res.locals.actor);
    res.status(code).json({ok:code===200});
  });
  api.get('/notifications', (req,res)=>{
    if(!notifications || !res.locals.grant.principal) return res.sendStatus(503);
    const after=req.query.after===undefined?undefined:Number(req.query.after);
    if(after!==undefined && (!Number.isSafeInteger(after)||after<0))return res.sendStatus(400);
    return res.json(notifications.view(res.locals.grant.principal,res.locals.writable,after));
  });
  api.post('/notifications',(req,res)=>{
    const {principal,scopes}=res.locals.grant;
    if(!notifications || !principal)return res.sendStatus(503);
    if(!['health.read','history.read','events.read'].every(k=>scopes.includes(k)))return res.sendStatus(403);
    const code=notifications.change(req.body,principal,res.locals.actor);
    return res.status(code).json({ok:code===200});
  });
  api.get('/reports',(req,res)=>{
    if(!notifications)return res.sendStatus(503);
    if(req.query.period!==undefined && !['daily','weekly'].includes(String(req.query.period)))return res.sendStatus(400);
    return res.json({at:Date.now(),summary:notifications.summary(req.query.period==='weekly')});
  });
  api.get('/automation', (_req,res) => {
    if (!automation) return res.sendStatus(503);
    const {principal,scopes,offline}=res.locals.grant;
    res.json({...automation.view(),principal,scopes,offline});
  });
  api.get('/diagnose',(req,res)=>{
    const id=req.query.id===undefined?undefined:Number(req.query.id);
    const report=diagnose(store,id);
    if (!report) return res.sendStatus(404);
    res.json(report);
  });
  api.get('/session', (_req,res) => res.json({authenticated:true}));
  api.get('/status', (_req,res) => res.json({...store.status(),writable:res.locals.writable,offline:res.locals.offline}));
  api.get('/logs', (req,res) => {
    const {before=Number.MAX_SAFE_INTEGER, service='', level='', q=''} = req.query;
    if (!Number.isSafeInteger(Number(before)) || [service,level,q].some(v=>typeof v !== 'string' || v.length>80)) return res.sendStatus(400);
    res.json({events:store.logs(Number(before),String(service),String(level),String(q))});
  });
  api.get('/incidents', (_req,res) => res.json({incidents:store.incidents(),writable:res.locals.writable}));
  api.get('/incidents/:id', (req,res) => {
    const before = Number(req.query.before ?? Number.MAX_SAFE_INTEGER);
    if (!Number.isSafeInteger(before) || !Number.isSafeInteger(Number(req.params.id))) return res.sendStatus(400);
    const detail = store.detail(Number(req.params.id),before);
    if (!detail) return res.sendStatus(404);
    res.json({...detail,writable:res.locals.writable});
  });
  api.post('/settings',(req,res) => {
    const code = store.configure(req.body.revision,req.body.policy,res.locals.actor);
    res.status(code).json({ok:code===200});
  });
  api.post('/incidents/:id/ack',(req,res) => {
    if (!Number.isSafeInteger(Number(req.params.id))) return res.sendStatus(400);
    const code = store.acknowledge(Number(req.params.id),res.locals.actor);
    if(code===200)notifications?.tick();
    res.status(code).json({ok:code===200});
  });
  app.use('/api/v1/monitor',api);
  app.use(((err, _req, res, _next) => {
    res.status(err.status===400?400:503).json({error:'Monitor request unavailable'});
  }) as express.ErrorRequestHandler);
  return app;
}
