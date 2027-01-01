import { cacheHandler } from '../orchestrator/mapCache.js';
import express, { type RequestHandler, type Response } from 'express';
import { directorActions, type Scope } from '@within-reason/shared';
import type { AdminRoutesDeps } from '../archive/adminRoutes.js';
import { diagnosticsRouter } from '../archive/diagnostics.js';
import type { AgentAccess } from '../security/agents.js';

function reply(res: Response, result: number | object) {
  if (typeof result !== 'number') return res.json(result);
  if (result === 202) return res.status(202).json({ pending: true });
  if (result === 200) return res.json({ ok: true });
  return res.status(result).json({ message: ({
    400: 'Invalid request or permission.', 401: 'Sign in again.', 403: 'Permission denied.',
    404: 'Unknown or expired request.', 409: 'State changed or device limit reached. Refresh and retry.',
    410: 'Login expired. Start again.', 428: 'Review account notices in the browser first.',
    429: 'Too many requests. Try again later.', 503: 'Service unavailable.',
  } as Record<number, string>)[result] });
}

// Bound unauthenticated challenges and polling independently of account login.
function limit(max: number, key: AdminRoutesDeps['getClientIp']): RequestHandler {
  const counts = new Map<string, number>();
  let end = 0;
  return (req, res, next) => {
    if (Date.now() >= end) { counts.clear(); end = Date.now() + 60000; }
    const ip = key(req);
    const n = counts.get(ip) ?? 0;
    if (n >= max || (!n && counts.size >= 4096)) return reply(res, 429);
    counts.set(ip, n + 1);
    next();
  };
}

export function registerAgentRoutes(app: express.Express, admin: express.Router, deps: AdminRoutesDeps) {
  const accounts = deps.accounts;
  if (!accounts) return;
  const store = accounts.agents;
  const api = express.Router();
  const noCache: RequestHandler = (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (req.method === 'POST' && (!req.is('application/json') || !req.body || Array.isArray(req.body))) {
      return reply(res, 400);
    }
    next();
  };
  // Pairing requires a real account session, even for bootstrap administrators.
  app.all('/api/cli', noCache, limit(30, deps.getClientIp), (req, res) => {
    const user = accounts.current(req);
    if (!user || req.headers.authorization) return reply(res, 401);
    if (req.method === 'GET') return res.json({ agents: store.list(user.id) });
    if (req.method !== 'POST') return res.sendStatus(405);
    if (req.body.action === 'revoke') return reply(res, store.change(req.body, user.id, true));
    if (accounts.privacy.required(user.id)) return reply(res, 428);
    return reply(res, store.review(req.body, user));
  });
  admin.get('/agents', (_req, res) => res.json({ agents: store.list() }));
  admin.post('/agents', noCache, (req, res) =>
    reply(res, store.change(req.body, accounts.current(req)?.id ?? 'admin session')));
  admin.get('/audit', (req, res) => {
    const before = Number(req.query.before ?? Number.MAX_SAFE_INTEGER);
    if (!Number.isSafeInteger(before)) return reply(res, 400);
    res.json({ events: store.events(before) });
  });

  api.use(noCache);
  api.post('/device', limit(6, deps.getClientIp), (req, res) => reply(res, store.start(req.body.name)));
  api.post('/token', limit(120, deps.getClientIp), (req, res) => reply(res, store.poll(req.body.device)));
  api.use(limit(240, deps.getClientIp));
  type Identity = NonNullable<ReturnType<AgentAccess['authenticate']>>;
  function allow(action: string, scope?: Scope): RequestHandler {
    return (req, res, next) => {
      const bearer = /^Bearer (wr1_[\w-]+)$/i.exec(req.get('authorization') ?? '');
      const identity = bearer && store.authenticate(bearer[1]);
      if (!identity) return reply(res, 401);
      const { agent } = identity;
      res.locals.identity = identity;
      res.once('finish', () => {
        try { store.audit(agent.id, agent.owner, action, res.statusCode, res.locals.detail ?? ''); }
        catch { console.warn('[Agents] Could not record command outcome'); }
      });
      if (scope && !agent.scopes.includes(scope)) return reply(res, 403);
      if (scope && accounts?.privacy.required(agent.owner)) return reply(res, 428);
      next();
    };
  }
  const identity = (res: Response): Identity => res.locals.identity;
  api.get('/me', allow('identity'), (_req, res) => res.json(identity(res)));
  api.post('/logout', allow('logout'), (_req, res) => {
    const agent = identity(res).agent;
    reply(res, store.change({ action: 'revoke', ...agent }, agent.owner, true));
  });
  const observe: RequestHandler = (_req,res) => {
    if (!deps.workerPool) return reply(res,503);
    res.json({games: deps.workerPool.directorGames()});
  };
  const direct: RequestHandler = async (req,res) => {
    const {attempt,wave,revision,action} = req.body;
    if (typeof attempt !== 'string' || !/^[a-f0-9-]{36}$/.test(attempt) ||
        !Number.isSafeInteger(wave) || !Number.isSafeInteger(revision) ||
        !directorActions.includes(action) || Object.keys(req.body).length !== 4) return reply(res,400);
    const detail = [attempt,wave,revision,action].join(' ');
    res.locals.detail = detail;
    if (!deps.workerPool) return reply(res,503);
    if (!res.locals.identity) store.audit('', accounts.current(req)?.id ?? 'admin session','director request',202,detail);
    try {
      if (!await deps.workerPool.direct({attempt,wave,revision,action})) return reply(res,409);
      res.json({sent:true,attempt,wave,revision,action});
    } catch { reply(res,503); }
  };
  admin.get('/director',noCache,observe);
  admin.post('/director',noCache,limit(30,deps.getClientIp),direct);
  api.get('/director',allow('watch director','director.read'),observe);
  api.post('/director',allow('direct','director.manage'),limit(30,deps.getClientIp),direct);
  api.get('/rooms', allow('rooms', 'rooms.read'), (_req, res) => {
    const { available, inUse } = deps.serverPool.getCapacity();
    res.json({ available, inUse, rooms: deps.roomManager.listRooms().map(
      ({ gameMode, status, humanPlayerCount }) => ({ gameMode, status, humanPlayerCount })) });
  });
  api.get('/presets', allow('presets', 'presets.read'), (_req, res) => {
    res.json({ presets: deps.presetStore?.list().map(({ id, name, builtIn }) => ({ id, name, builtIn })) });
  });
  api.post('/presets', allow('create preset', 'presets.create'), (req, res) => {
    const { name, modOptions } = req.body;
    if (!deps.presetStore || typeof name !== 'string' || !name.trim() || !modOptions ||
        typeof modOptions !== 'object' || Array.isArray(modOptions) || Object.keys(req.body).length !== 2) {
      return reply(res, 400);
    }
    const { id } = deps.presetStore.save({ name, modOptions });
    res.status(201).json({ id });
  });
  const { infrastructure: infra } = deps;
  api.get('/status', allow('health', 'health.read'), (_req, res) => {
    const { revision, settings } = infra.snapshot();
    const report = infra.releaseStatus();
    res.json({ revision, maximum: settings.maxGameServers, scaling: settings.scaling,
      performance: deps.performance?.(),
      capacity: deps.serverPool.getCapacity(), workers: deps.workers?.(),
      services: report?.services, heartbeat: report?.heartbeat, target: report?.pool?.target });
  });
  api.get('/history', allow('history', 'history.read'), (_req, res) => {
    if (!deps.resilience) return reply(res, 503);
    const { latest, samples, alerts } = deps.resilience.snapshot();
    res.json({ latest, samples, alerts });
  });
  api.get('/releases', allow('events', 'events.read'), (_req, res) => {
    const report = infra.releaseStatus();
    if (!report) return reply(res, 503);
    const { revision, current, target, candidate, previous, automatic, heartbeat, history } = report;
    res.json({ revision, current, target, candidate, previous, automatic, heartbeat, history });
  });
  // Reuse the fixed window and small-group suppression. No detail or replay routes.
  api.use('/matches', allow('match summary', 'matches.summary'), diagnosticsRouter(deps.matchArchiveService, false));
  if (deps.mapCache) {
    const maps = cacheHandler(deps.mapCache);
    api.get('/map-cache', allow('map cache', 'health.read'), maps);
    api.post('/map-cache', allow('map cache change', 'maps.manage'), maps);
  }
  api.post('/scale', allow('scale', 'workers.scale'), (req, res) => {
    const { revision, spare } = req.body;
    const { settings } = infra.snapshot();
    if (Object.keys(req.body).length !== 2 || !Number.isSafeInteger(spare) ||
        spare < 0 || spare > settings.maxGameServers) return reply(res, 400);
    if (!settings.scaling?.automatic || infra.releaseStatus()?.target) return reply(res, 409);
    res.locals.detail = 'spare ' + settings.scaling.spare + ' → ' + spare;
    reply(res, infra.update({ revision, settings: { ...settings, scaling: { ...settings.scaling, spare } } },
      'Agent ' + identity(res).agent.id));
  });
  // Agent deployments now require a revision-bound proposal and independent approval.
  api.post(['/deploy','/rollback'], (_req,res)=>res.sendStatus(410));
  api.use((_req, res) => reply(res, 404));
  app.use('/api/v1/agents', api);
}
