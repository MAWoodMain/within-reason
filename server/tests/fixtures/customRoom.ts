import fs from 'node:fs';
import type http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { afterEach } from 'vitest';
import WebSocket from 'ws';
import { type BarMapCatalogEntry, type ServerWsMessage } from '@within-reason/shared';
import {
  MapCatalogService,
  ModOptionsCatalogService,
  PresetStore,
} from '../../src/catalog/index.js';
import { createServerApp, type MatchController, type ServerApp } from '../../src/index.js';
import { MutatorService } from '../../src/mutators/index.js';

export const HOST_SECRET = 'custom-test-host-secret';

export function createStubCatalogServices(tmpDir: string) {
  const sampleMaps: BarMapCatalogEntry[] = [
    {
      springName: 'Supreme Isthmus v2.1',
      displayName: 'Supreme Isthmus',
      fileName: 'supreme_isthmus_v2.1.sd7',
      author: 'BAR',
      description: 'Classic 8v8',
      certified: true,
      width: 24,
      height: 20,
      playerCountMin: 2,
      playerCountMax: 16,
      mapLists: ['8v8'],
      previewUrl: 'https://api.bar-rts.com/maps/supreme_isthmus_v2.1/texture-mq.jpg',
      startboxesSets: [],
    },
  ];

  const mapCatalogService = new MapCatalogService({
    barDataDir: tmpDir,
    assetCacheDir: tmpDir,
    fetchImpl: async () =>
      new Response(JSON.stringify(sampleMaps), { status: 200 }),
  });

  const modOptionsCatalogService = new ModOptionsCatalogService({
    barDataDir: tmpDir,
    assetCacheDir: tmpDir,
  });

  const presetStore = new PresetStore(path.join(tmpDir, 'presets.json'));

  return { mapCatalogService, modOptionsCatalogService, presetStore };
}

export interface WsHelper {
  ws: WebSocket;
  messages: ServerWsMessage[];
  waitForMessage: (
    predicate: (m: ServerWsMessage) => boolean,
    timeoutMs?: number,
  ) => Promise<ServerWsMessage>;
  waitNextMessage: (
    predicate: (m: ServerWsMessage) => boolean,
    timeoutMs?: number,
  ) => Promise<ServerWsMessage>;
  waitClose: (timeoutMs?: number) => Promise<{ code: number; reason: string }>;
}

export async function connectWs(url: string): Promise<WsHelper> {
  const ws = new WebSocket(url);
  const messages: ServerWsMessage[] = [];
  const listeners: Array<(m: ServerWsMessage) => void> = [];
  let closedInfo: { code: number; reason: string } | null = null;
  const closeListeners: Array<
    (info: { code: number; reason: string }) => void
  > = [];

  ws.on('message', (raw) => {
    const parsed = JSON.parse(raw.toString('utf8')) as ServerWsMessage;
    messages.push(parsed);
    for (const fn of [...listeners]) {
      fn(parsed);
    }
  });

  ws.on('close', (code, reasonBuf) => {
    closedInfo = { code, reason: reasonBuf.toString('utf8') };
    for (const fn of [...closeListeners]) {
      fn(closedInfo);
    }
  });

  await new Promise<void>((resolve, reject) => {
    ws.once('open', () => resolve());
    ws.once('error', (err) => reject(err));
  });

  const waitForMessage = (
    predicate: (m: ServerWsMessage) => boolean,
    timeoutMs = 3000,
  ): Promise<ServerWsMessage> => {
    const existing = messages.find(predicate);
    if (existing) {
      return Promise.resolve(existing);
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = listeners.indexOf(onMsg);
        if (idx !== -1) listeners.splice(idx, 1);
        reject(new Error('Timed out waiting for WS message'));
      }, timeoutMs);
      const onMsg = (m: ServerWsMessage) => {
        if (predicate(m)) {
          clearTimeout(timer);
          const idx = listeners.indexOf(onMsg);
          if (idx !== -1) listeners.splice(idx, 1);
          resolve(m);
        }
      };
      listeners.push(onMsg);
    });
  };

  const waitNextMessage = (
    predicate: (m: ServerWsMessage) => boolean,
    timeoutMs = 3000,
  ): Promise<ServerWsMessage> => {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = listeners.indexOf(onMsg);
        if (idx !== -1) listeners.splice(idx, 1);
        reject(new Error('Timed out waiting for next WS message'));
      }, timeoutMs);
      const onMsg = (m: ServerWsMessage) => {
        if (predicate(m)) {
          clearTimeout(timer);
          const idx = listeners.indexOf(onMsg);
          if (idx !== -1) listeners.splice(idx, 1);
          resolve(m);
        }
      };
      listeners.push(onMsg);
    });
  };

  const waitClose = (
    timeoutMs = 3000,
  ): Promise<{ code: number; reason: string }> => {
    if (closedInfo) {
      return Promise.resolve(closedInfo);
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error('Timed out waiting for WS close'));
      }, timeoutMs);
      closeListeners.push((info) => {
        clearTimeout(timer);
        resolve(info);
      });
    });
  };

  return { ws, messages, waitForMessage, waitNextMessage, waitClose };
}

export function buildMinimalSdfz(): Buffer {
  const script = [
    '[GAME]',
    '{',
    '  Mapname=Test Map v1;',
    '  Gametype=Beyond All Reason test-1;',
    '  NumPlayers=2;',
    '  NumTeams=2;',
    '  NumAllyTeams=2;',
    '  [PLAYER0] { Name=Alpha; Spectator=0; Team=0; }',
    '  [PLAYER1] { Name=Beta; Spectator=0; Team=1; }',
    '  [TEAM0] { TeamLeader=0; AllyTeam=0; }',
    '  [TEAM1] { TeamLeader=1; AllyTeam=1; }',
    '  [ALLYTEAM0] { NumAllies=0; }',
    '  [ALLYTEAM1] { NumAllies=0; }',
    '}',
  ].join('\n');
  const scriptBuf = Buffer.from(script, 'utf8');
  const keyframe = Buffer.alloc(5);
  keyframe[0] = 1;
  keyframe.writeInt32LE(0, 1);
  const newframe = Buffer.from([2]);
  const chunks: Buffer[] = [];
  const pushChunk = (t: number, payload: Buffer) => {
    const ch = Buffer.alloc(8);
    ch.writeFloatLE(t, 0);
    ch.writeUInt32LE(payload.length, 4);
    chunks.push(ch, payload);
  };
  pushChunk(1, keyframe);
  for (let i = 1; i <= 100; i++) {
    pushChunk(1 + i / 30, newframe);
  }
  const streamBuf = Buffer.concat(chunks);
  const header = Buffer.alloc(352, 0);
  header.write('spring demofile\0', 0, 16, 'ascii');
  header.writeInt32LE(5, 16);
  header.writeInt32LE(352, 20);
  header.write('2026.09.03', 24, 255, 'utf8');
  header.writeInt32LE(scriptBuf.length, 304);
  header.writeInt32LE(streamBuf.length, 308);
  header.writeInt32LE(4, 312);
  header.writeInt32LE(5, 316);
  header.writeInt32LE(2, 320);
  return zlib.gzipSync(Buffer.concat([header, scriptBuf, streamBuf]));
}

export const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop()!;
    await fn();
  }
});

export async function startCustomTestApp(opts?: {
  matchController?: MatchController;
  maxAIsPerWorker?: number;
  minimapBytes?: Buffer;
  mutatorService?: MutatorService;
  mapCatalogService?: MapCatalogService;
}) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bar-custom-test-'));
  cleanups.push(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const {
    mapCatalogService: defaultMapCatalogService,
    modOptionsCatalogService,
    presetStore,
  } = createStubCatalogServices(tmpDir);
  const mapCatalogService =
    opts?.mapCatalogService ?? defaultMapCatalogService;

  const fakeJpeg = opts?.minimapBytes ?? Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
  const liveMaps = [
    {
      springName: 'Supreme Isthmus v2.1',
      fileName: 'supreme_isthmus_v2.1.sd7',
      width: 24,
      height: 20,
    },
    {
      springName: 'All That Glitters v2.2',
      fileName: 'all_that_glitters_v2.2.sd7',
      width: 20,
      height: 20,
    },
  ];

  const appObj: ServerApp = createServerApp({
    hostSecret: HOST_SECRET,
    barDataDir: tmpDir,
    assetCacheDir: tmpDir,
    maxAIsPerWorker: opts?.maxAIsPerWorker,
    mapCatalogService,
    modOptionsCatalogService,
    presetStore,
    ...(opts?.mutatorService ? { mutatorService: opts.mutatorService } : {}),
    authRateLimiterOptions: { failDelayMs: 0 },
    mapMetadataOptions: {
      fetchImpl: async (input) => {
        const url = String(input);
        if (url.includes('live_maps.validated.json')) {
          return new Response(JSON.stringify(liveMaps), { status: 200 });
        }
        if (url.includes('texture-mq.jpg')) {
          return new Response(new Uint8Array(fakeJpeg), {
            status: 200,
            headers: { 'content-type': 'image/jpeg' },
          });
        }
        return new Response('not found', { status: 404 });
      },
    },
    matchController: opts?.matchController ?? {
      async startMatch() {},
      async stopMatch() {},
    },
  });
  cleanups.push(() => appObj.close());

  await new Promise<void>((resolve) => {
    appObj.server.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = appObj.server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  const wsBaseUrl = `ws://127.0.0.1:${addr.port}`;
  return { ...appObj, baseUrl, wsBaseUrl, tmpDir };
}
