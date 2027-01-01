import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { createSocket } from 'node:dgram';
import fs from 'node:fs';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import { openGames } from '../src/games/store.js';

it.each(['host stop', 'offline finish'])('keeps the same UDP game alive across lobby loss and archives it on %s', async ending => {
  const sandbox = path.resolve('.test-sandbox');
  fs.mkdirSync(sandbox, { recursive: true });
  const root = fs.mkdtempSync(path.join(sandbox, 'worker-'));
  const games = path.join(root, 'games');
  const cache = path.join(root, 'cache');
  const archive = path.join(root, 'archive');
  const engine = path.join(root, 'engine.cjs');
  for (const dir of ['maps', 'games', 'empty', 'engine']) fs.mkdirSync(path.join(cache, dir), { recursive: true });
  fs.writeFileSync(path.join(cache, 'maps/Test Map v1.sd7'), 'map');
  fs.writeFileSync(path.join(cache, 'games/Beyond All Reason test-28000.sd7'), 'game');
  const ai = path.join(root, 'ai.cjs');
  const aiPid = path.join(root, 'ai.pid');
  fs.writeFileSync(ai, `#!/usr/bin/env node
require('fs').writeFileSync(process.env.AI_PID, String(process.pid));
const owner = process.ppid;
setInterval(() => { if (owner !== process.ppid) process.exit(); }, 250);
`, { mode: 0o700 });
  fs.writeFileSync(engine, `#!/usr/bin/env node
const script = require('fs').readFileSync(process.argv.at(-1),'utf8');
const owner = process.ppid;
setInterval(() => { if (owner !== process.ppid) process.exit(); }, 250);
const socket = require('dgram').createSocket('udp4');
const host = Number(/AutohostPort=(\\d+)/i.exec(script)[1]);
socket.on('message', (data, peer) => socket.send(String(process.pid), peer.port, peer.address, () => {
  if (data.toString() === 'finish') {
    socket.send(Buffer.from([3,4,0,0]), host, '127.0.0.1');
    setTimeout(() => process.exit(0), 200);
  }
}));
socket.bind(Number(/HostPort=(\\d+)/.exec(script)[1]),'127.0.0.1', () => {
  console.log('Server started on port');
  console.log('Connection established');
  setTimeout(() => socket.send(Buffer.from([2]), host, '127.0.0.1'), 100);
});`, { mode: 0o700 });
  const client = createSocket('udp4');
  client.bind(0, '127.0.0.1');
  await once(client, 'listening');
  const port = client.address().port;
  client.close();
  await once(client, 'close');
  const ping = async (message = 'ping') => {
    const udp = createSocket('udp4');
    try {
      const reply = once(udp, 'message', { signal: AbortSignal.timeout(1500) });
      udp.send(message, port, '127.0.0.1');
      return String((await reply)[0]);
    } finally { udp.close(); }
  };
  const env = { PATH: process.env.PATH, TMPDIR: root, BAR_ENGINE_DIR: path.join(cache, 'engine'),
    BAR_HOST_PORT: String(port), BAR_DEDICATED_BIN: engine, BAR_HEADLESS_BIN: ai, AI_PID: aiPid, BAR_DATA_DIR: cache, WR_GAME_DIRECTORY: games,
    WITHIN_REASON_CACHE_DIR: cache, WITHIN_REASON_ARCHIVE_DIR: archive, GIT_SHA: process.env.GIT_SHA };
  const db = openGames(games);
  const worker = spawn(process.execPath, ['server/dist/src/games/worker.js'], { env, stdio: 'inherit' });
  let lobby: ChildProcess | undefined;
  const launch = async (create: boolean) => {
    lobby = spawn(process.execPath, ['--input-type=module', '-e', `
      import {createServerApp} from './server/dist/src/index.js';
      import {MutatorService} from './server/dist/src/mutators/index.js';
      const app = createServerApp({adminToken:'test-only',hostSecret:'test', hostPort:Number(process.env.BAR_HOST_PORT),
        gameDirectory: process.env.WR_GAME_DIRECTORY, assetCacheDir:process.env.WITHIN_REASON_CACHE_DIR,
        mutatorService: new MutatorService({mutatorsDirs:[process.env.WITHIN_REASON_CACHE_DIR+'/empty']})});
      const room = ${create} ? app.roomManager.createCustomRoom({hostName:'Alice',mapName:'Test Map v1',
        gameType:'Beyond All Reason test-28000', initialBots:[{allyTeamId:1,aiShortName:'BARb'}],engineVersion:'2026.09.03'}) : {};
      app.server.listen(0,'127.0.0.1',()=>process.send({...room,port:app.server.address().port,
        capacity:app.serverPool.getCapacity()}));
      process.on('SIGTERM',async()=>{await app.close(); process.exit(0)});
    `], { env, stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
    return (await once(lobby, 'message', { signal: AbortSignal.timeout(5000) }))[0];
  };
  const connect = async (address: number, id: string, token: string) => {
    const ws = new WebSocket('ws://127.0.0.1:' + address + '/ws?room=' + id + '&token=' + token);
    const messages: string[] = [];
    ws.on('message', data => messages.push(String(data)));
    await once(ws, 'open');
    await vi.waitFor(() => expect(messages.some(m => m.includes('room_state'))).toBe(true));
    return { ws, messages };
  };
  try {
    await vi.waitFor(() => expect(db.prepare('SELECT port FROM workers').get()?.port).toBe(port), { timeout: 4000 });
    const first = await launch(true);
    const fence = (fenced: boolean, revision = 0) => fetch('http://127.0.0.1:' + first.port + '/api/admin/workers/fence', {
      method: 'PUT', headers: { Authorization: 'Bearer test-only', 'Content-Type': 'application/json' },
      body: JSON.stringify({ revision, slot: 1, fenced, lastFinished: 0 }),
    });
    const available = async () => (await (await fetch('http://127.0.0.1:' + first.port + '/api/capacity')).json() as { available: number }).available;
    expect((await fence(true, 99)).status).toBe(409);
    expect((await fence(true)).status).toBe(200);
    expect(await available()).toBe(0);
    expect((await fence(false)).status).toBe(200);
    expect(await available()).toBe(1);
    const guard = () => fetch('http://127.0.0.1:' + first.port + '/api/admin/maintenance', {
      method: 'POST', headers: { Authorization: 'Bearer test-only', 'Content-Type': 'application/json' },
      body: JSON.stringify({ rolling: true, idleSeconds: 300 }),
    });
    // The async writer can be committing a checkpoint when the first probe
    // arrives. As in the rollout controller, only a busy gate is retryable.
    const acquireHandoff = async () => {
      for (let n=0;n<20;n++) {
        const {status}=await guard();
        if (status!==409) { expect(status).toBe(200); return; }
        await new Promise(resolve=>setTimeout(resolve,50));
      }
      throw Error('Handoff stayed busy');
    };
    await acquireHandoff();
    expect(db.prepare('SELECT room FROM waiting').get()?.room).toBe(first.roomId);
    lobby!.kill('SIGKILL');
    await once(lobby!, 'exit');
    first.port = (await launch(false)).port;
    const policyUrl = 'http://127.0.0.1:' + first.port + '/api/admin/infrastructure';
    const headers = { Authorization: 'Bearer test-only', 'Content-Type': 'application/json' };
    const { revision, settings } = await (await fetch(policyUrl, { headers })).json() as import('@within-reason/shared').InfrastructureStatus;
    const publicPort = port === 30001 ? 30002 : 30001;
    const forwardedPorts = [{ publicPort, containerPort: port }, { publicPort: 30003, containerPort: port === 8452 ? 8453 : 8452 }];
    const save = (maxGameServers: number) => fetch(policyUrl, { method: 'PUT', headers,
      body: JSON.stringify({ revision, settings: { ...settings, maxGameServers, forwardedPorts } }) });
    expect((await save(2)).status).toBe(400);
    expect((await save(1)).status).toBe(200);
    const original = await connect(first.port, first.roomId, first.hostToken);
    original.ws.send(JSON.stringify({ type: 'start_match' }));
    await vi.waitFor(() => {
      expect(original.messages.map(m => JSON.parse(m)).filter(m => m.type === 'error')).toEqual([]);
      const failure = original.messages.map(m => JSON.parse(m)).find(m => m.status === 'ERROR');
      if (failure) throw new Error(failure.detail);
      expect(original.messages.some(m => m.includes('"LIVE"'))).toBe(true);
    }, { timeout: 5000 });
    expect((await fence(true, 1)).status).toBe(409);
    expect(db.prepare('SELECT room FROM waiting').get()).toBeUndefined();
    const pid = await ping();
    await vi.waitFor(() => expect(fs.existsSync(aiPid)).toBe(true));
    const aiProcessId = Number(fs.readFileSync(aiPid, 'utf8'));
    await acquireHandoff();
    lobby!.kill('SIGKILL');
    await once(lobby!, 'exit');
    expect(await ping()).toBe(pid);
    const second = await launch(false);
    expect(second.capacity).toMatchObject({ inUse: 1, available: 0 });
    const payload = await fetch('http://127.0.0.1:' + second.port + '/api/rooms/' + first.roomId + '/launch?token=' + first.hostToken);
    expect(await payload.json()).toMatchObject({ hostPort: publicPort });
    const restored = await connect(second.port, first.roomId, first.hostToken);
    expect(restored.messages.some(m => m.includes('"LIVE"'))).toBe(true);
    expect(await ping()).toBe(pid);
    lobby!.kill('SIGTERM');
    expect((await once(lobby!, 'exit'))[0]).toBe(0);
    expect(await ping()).toBe(pid);
    if (ending === 'offline finish') {
      expect(await ping('finish')).toBe(pid);
      await vi.waitFor(() => expect(db.prepare('SELECT phase FROM games').get()?.phase).toBe('finished'),
        { timeout: 6000 });
    }
    if (ending === 'host stop') expect(process.kill(aiProcessId, 0)).toBe(true);
    const third = await launch(false);
    const host = await connect(third.port, first.roomId, first.hostToken);
    if (ending === 'host stop') host.ws.send(JSON.stringify({ type: 'stop_match' }));
    await vi.waitFor(() => expect(db.prepare('SELECT room FROM games').get()).toBeUndefined(), { timeout: 8000 });
    expect(fs.readdirSync(archive).some(id => fs.existsSync(path.join(archive, id, 'meta.json')))).toBe(true);
    expect(db.prepare('SELECT * FROM snapshots').get()).toBeUndefined();
    if (ending === 'offline finish') {
      await vi.waitFor(() => expect(host.messages.some(m => JSON.parse(m).state?.lastCompletedMatch)).toBe(true));
    }
    expect(await (await fetch('http://127.0.0.1:' + third.port + '/api/capacity')).json())
      .toMatchObject({ inUse: 0, available: 1 });
    expect(() => process.kill(aiProcessId, 0)).toThrow();
    host.ws.close();
  } finally {
    if (lobby && lobby.exitCode === null && !lobby.signalCode) {
      lobby.kill('SIGKILL');
      await once(lobby, 'exit');
    }
    db.close();
    if (worker.exitCode === null && !worker.signalCode) {
      worker.kill('SIGTERM');
      await once(worker, 'exit', { signal: AbortSignal.timeout(1500) }).catch(() => worker.kill('SIGKILL'));
    }
    fs.rmSync(root, { recursive: true, force: true });
  }
}, 30000);

it('admits only compatible online workers and preserves outstanding leases', async () => {
  const { ServerPool } = await import('../src/orchestrator/serverPool.js');
  const pool = new ServerPool(8452, 3);
  const online = new Set([8453]);
  pool.useWorkers(() => online);
  expect(pool.reserve('a')?.port).toBe(8453);
  online.clear();
  expect(pool.reserve('b')).toBeNull();
  expect(pool.getReservation('a')?.port).toBe(8453);
  pool.setAdmissionLimit(1);
  pool.restore('c', 8454, 'old-attempt', Date.now());
  expect(() => pool.restore('d', 8454, 'conflict', Date.now())).toThrow();
  online.add(8452);
  expect(pool.getCapacity()).toMatchObject({ inUse: 2, available: 0 });
  pool.release('old-attempt');
  expect(pool.reserve('b')).toBeNull();
  pool.getReservation('a')!.release();
  expect(pool.reserve('b')?.port).toBe(8452);
});
