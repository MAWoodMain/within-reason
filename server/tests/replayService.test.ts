import type { ReplayJob, ReplayServiceStatus } from '@within-reason/shared';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterEach, expect, it, vi } from 'vitest';
import { createServerApp, type ServerApp } from '../src/index.js';
import { fixture } from './fixtures/strategy.js';

const adminToken = 'admin'.repeat(10), replayImportToken = 'import'.repeat(8);
const settings = { enabled: true, intervalMinutes: 120, minRating: 31.8, dailyLimit: 1 };
const digest = (value: string) => createHash('sha256').update(value).digest('hex').slice(0,24);
const candidate = { id: digest('bar-duel:demo'), playerKey: digest('bar-observer:P0123456789abcdef'),
  map: 'Ravaged Remake v1.2', build: 'Beyond All Reason test-32018-ad135b9', duration: 800, rating: 33, uncertainty: 5 };
let base: string, now: number, dir: string, app: ServerApp;
async function start(token = replayImportToken) {
  now = Date.UTC(2026, 0, 1);
  dir = mkdtempSync(join(tmpdir(), 'wr-automatic-'));
  app = createServerApp({ now: () => now, adminToken, replayImportToken: token, hostSecret: 'test',
    archiveDir: join(dir,'archive'), assetCacheDir: dir, strategyDbPath: ':memory:', metricsDbPath: ':memory:' });
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  base = 'http://127.0.0.1:' + (app.server.address() as AddressInfo).port + '/api/';
}
afterEach(async () => {
  await app?.close();
  if (dir) rmSync(dir, {recursive:true,force:true});
});

const admin = (body?: unknown, token = adminToken) => fetch(base + 'admin/replay-analysis', {
  method: body ? 'PUT' : 'GET', headers: { authorization:'Bearer ' + token, 'content-type':'application/json' },
  body: JSON.stringify(body),
});
const worker = (action: string, body: unknown, token = replayImportToken) =>
  fetch(base + 'strategy-library/worker/' + action, { method:'POST',
    headers: { authorization:'Bearer ' + token, 'content-type':'application/json' }, body:JSON.stringify(body) });
const claim = async () => (await (await worker('claim',{storageBytes:123})).json() as {job:ReplayJob}).job;
async function queue() {
  expect((await admin(settings)).status).toBe(200);
  const scan = await claim();
  expect(scan.kind).toBe('discover');
  expect((await worker('discovered',{lease:scan.lease, candidates:[candidate], quarantine:{}, reviews:[]})).status).toBe(200);
  return claim();
}
function upload(lease: string, key = 'demo') {
  const rows = fixture();
  rows[0].observed_until = 10801;
  rows[0].split = null;
  rows[1].player_key = 'P0123456789abcdef';
  Object.assign(rows[2], {source:'BAR match_players pregame',mu:30,sigma:2,rating:28});
  for (let frame=5550; frame<=10800; frame+=150) {
    for (const seat of [0,1]) rows.push({...rows[rows.length-2],seat,seq:rows.length,frame});
  }
  const data = rows.map(row=>JSON.stringify({...row, match_key:key})).join('\n');
  return fetch(base+'strategy-library/worker/import',{method:'POST',
    headers:{authorization:'Bearer '+replayImportToken,'content-encoding':'gzip',
      'content-type':'application/octet-stream','x-replay-lease':lease},body:gzipSync(data)});
}

it('isolates operator settings and worker access and requires opt-in',async()=>{
  await start();
  expect((await worker('claim',{storageBytes:1},adminToken)).status).toBe(401);
  expect((await admin(settings,replayImportToken)).status).toBe(401);
  expect(await claim()).toBeNull();
  expect((await admin({...settings,dailyLimit:0})).status).toBe(400);
  expect((await admin({ ...settings, customUrl:'https://example.org' })).status).toBe(400);
  expect(await claim()).toBeNull();
});

it('never enables without the dedicated credential',async()=>{
  await start('');
  expect((await admin(settings)).status).toBe(409);
  expect(await (await admin()).json()).toMatchObject({blocked:'unconfigured'});
});

it('revokes work for live reservations, observes cooldown and imports exactly one approved game',async()=>{
  await start();
  const first = await queue();
  const game = app.serverPool.reserve('live')!;
  expect(await (await worker('heartbeat',{lease:first.lease})).json()).toEqual({active:false});
  expect(await claim()).toBeNull();
  expect((await upload(first.lease)).status).toBe(409);
  expect(await (await admin()).json()).toMatchObject({blocked:'live',queued:1,library:{games:0}});
  game.release();
  expect(await claim()).toBeNull();
  now += 60_001;
  const second = await claim();
  expect(second.lease).not.toBe(first.lease);
  expect((await upload(first.lease)).status).toBe(409);
  expect(await (await upload(second.lease)).json()).toEqual({inserted:1,skipped:0});
  expect((await upload(second.lease)).status).toBe(409);
  const status = await (await admin()).json() as ReplayServiceStatus;
  expect(status).toMatchObject({importedToday:1,failed24h:0,queued:0,library:{games:1}});
  expect(status.library.ratings.find(r=>r.games===1)?.label).toBe('31.8 to <40');
  expect(JSON.stringify(status)).not.toContain(candidate.playerKey);
  expect(JSON.stringify(status)).not.toContain(second.lease);
});

it('rejects unrelated evidence and notices reservations even between heartbeats',async()=>{
  await start();
  const job = await queue();
  app.serverPool.reserve('brief')!.release();
  expect((await upload(job.lease)).status).toBe(409);
  now += 61_000;
  const next = await claim();
  expect((await upload(next.lease,'unrelated')).status).toBe(400);
  expect(await (await admin()).json()).toMatchObject({failed24h:1,library:{games:0}});
});

it('idle polling cannot prevent maintenance or continue work through a deployment lock',async()=>{
  await start();
  await admin(settings);
  now += 301_000;
  const job = await claim();
  const lock = await fetch(base+'admin/maintenance',{method:'POST',
    headers:{authorization:'Bearer '+adminToken,'content-type':'application/json'},body:JSON.stringify({idleSeconds:300})});
  expect(lock.status).toBe(200);
  expect((await worker('heartbeat',{lease:job.lease})).status).toBe(503);
  expect(await (await admin()).json()).toMatchObject({blocked:'maintenance',active:null});
});

it('requires administrator access and a current worker lease for cached maps',async()=>{
  await start();
  const job = await queue();
  const toggle = (token:string,body:unknown) => fetch(base+'admin/infrastructure/map-cache',{
    method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify(body),
  });
  expect((await toggle(replayImportToken,{action:'enable'})).ok).toBe(false);
  expect((await toggle(adminToken,{enabled:true,url:'https://example.org'})).status).toBe(400);
  expect((await toggle(adminToken,{action:'disable'})).status).toBe(200);
  expect((await worker('map',{lease:job.lease},adminToken)).status).toBe(401);
  expect((await worker('map',{lease:'invalid'})).status).toBe(404);
  expect((await worker('map',{lease:job.lease})).status).toBe(404);
  expect((await worker('heartbeat',{lease:job.lease})).status).toBe(200);
});

it('serves the assigned verified archive and rejects stale leases',async()=>{
  await start();
  const job = await queue();
  const network = globalThis.fetch;
  const entry = {fileName:'ravaged.sd7',springName:candidate.map,md5:createHash('md5').update('archive').digest('hex')};
  vi.stubGlobal('fetch',async (url:string,init:RequestInit)=>{
    if (url.startsWith('https://maps-metadata.')) return Response.json([entry]);
    if (url.startsWith('https://files-cdn.')) return new Response('archive');
    return network(url,init);
  });
  try {
    const res = await fetch(base+'admin/infrastructure/map-cache',{
      method:'POST',headers:{authorization:'Bearer '+adminToken,'content-type':'application/json'},
      body:JSON.stringify({action:'enable'}),
    });
    expect(res.ok).toBe(true);
    await vi.waitFor(async()=>expect((await (await admin()).json() as ReplayServiceStatus).mapCache?.ready).toBe(1));
    expect((await worker('map',{lease:'other'})).status).toBe(404);
    const reply = await worker('map',{lease:job.lease});
    expect(await reply.text()).toBe('archive');
    now += 60000;
    expect((await worker('map',{lease:job.lease})).status).toBe(404);
  } finally { vi.unstubAllGlobals(); }
});
