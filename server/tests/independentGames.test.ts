import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { createSocket } from 'node:dgram';
import fs from 'node:fs';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import { openGames } from '../src/games/store.js';

it('keeps the same UDP game alive across lobby loss, reconnects and archives it', async () => {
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
  fs.writeFileSync(engine, `#!/usr/bin/env node
const script = require('fs').readFileSync(process.argv.at(-1),'utf8');
const socket = require('dgram').createSocket('udp4');
const host = Number(/AutohostPort=(\\d+)/i.exec(script)[1]);
socket.on('message', (_, peer) => socket.send(String(process.pid), peer.port, peer.address));
socket.bind(Number(/HostPort=(\\d+)/.exec(script)[1]),'127.0.0.1', () => {
  console.log('Server started on port');
  setTimeout(() => socket.send(Buffer.from([2]), host, '127.0.0.1'), 100);
});`, { mode: 0o700 });
  const client = createSocket('udp4');
  client.bind(0, '127.0.0.1');
  await once(client, 'listening');
  const port = client.address().port;
  client.close();
  await once(client, 'close');
  const ping = async () => {
    const udp = createSocket('udp4');
    try {
      const reply = once(udp, 'message', { signal: AbortSignal.timeout(1500) });
      udp.send('ping', port, '127.0.0.1');
      return String((await reply)[0]);
    } finally { udp.close(); }
  };
  const env = { PATH: process.env.PATH, TMPDIR: root, BAR_ENGINE_DIR: path.join(cache, 'engine'),
    BAR_HOST_PORT: String(port), BAR_DEDICATED_BIN: engine, BAR_DATA_DIR: cache, WR_GAME_DIRECTORY: games,
    WITHIN_REASON_CACHE_DIR: cache, WITHIN_REASON_ARCHIVE_DIR: archive, GIT_SHA: process.env.GIT_SHA };
  const db = openGames(games);
  const worker = spawn(process.execPath, ['server/dist/src/games/worker.js'], { env, stdio: 'inherit' });
  let lobby: ChildProcess | undefined;
  const launch = async (create: boolean) => {
    lobby = spawn(process.execPath, ['--input-type=module', '-e', `
      import {createServerApp} from './server/dist/src/index.js';
      import {MutatorService} from './server/dist/src/mutators/index.js';
      const app = createServerApp({hostSecret:'test', hostPort:Number(process.env.BAR_HOST_PORT),
        gameDirectory: process.env.WR_GAME_DIRECTORY, assetCacheDir:process.env.WITHIN_REASON_CACHE_DIR,
        mutatorService: new MutatorService({mutatorsDirs:[process.env.WITHIN_REASON_CACHE_DIR+'/empty']})});
      const room = ${create} ? app.roomManager.createCustomRoom({hostName:'Alice',mapName:'Test Map v1',
        gameType:'Beyond All Reason test-28000',engineVersion:'2026.09.03'}) : {};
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
    const original = await connect(first.port, first.roomId, first.hostToken);
    original.ws.send(JSON.stringify({ type: 'start_match' }));
    await vi.waitFor(() => {
      expect(original.messages.map(m => JSON.parse(m)).filter(m => m.type === 'error')).toEqual([]);
      const failure = original.messages.map(m => JSON.parse(m)).find(m => m.status === "ERROR");
      if (failure) throw new Error(failure.detail);
      expect(original.messages.some(m => m.includes('"LIVE"'))).toBe(true);
    }, { timeout: 5000 });
    const pid = await ping();
    lobby!.kill('SIGKILL');
    await once(lobby!, 'exit');
    expect(await ping()).toBe(pid);
    const second = await launch(false);
    expect(second.capacity).toMatchObject({ inUse: 1, available: 0 });
    const restored = await connect(second.port, first.roomId, first.hostToken);
    expect(restored.messages.some(m => m.includes('"LIVE"'))).toBe(true);
    expect(await ping()).toBe(pid);
    lobby!.kill('SIGTERM');
    expect((await once(lobby!, 'exit'))[0]).toBe(0);
    expect(await ping()).toBe(pid);
    const third = await launch(false);
    const host = await connect(third.port, first.roomId, first.hostToken);
    host.ws.send(JSON.stringify({ type: 'stop_match' }));
    await vi.waitFor(() => expect(db.prepare('SELECT room FROM games').get()).toBeUndefined(), { timeout: 8000 });
    expect(fs.readdirSync(archive).some(id => fs.existsSync(path.join(archive, id, 'meta.json')))).toBe(true);
    expect(db.prepare('SELECT * FROM snapshots').get()).toBeUndefined();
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
