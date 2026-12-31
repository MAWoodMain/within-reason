import type { StrategyTimeline, StrategyDensity } from '@within-reason/shared';
import { once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import type { AddressInfo } from 'node:net';
import { gzipSync } from 'node:zlib';
import { afterEach, expect, it } from 'vitest';
import { createServerApp, type ServerApp } from '../src/index.js';
import { fixture } from './fixtures/strategy.js';
// @ts-expect-error machine client is plain JavaScript
import { strategyLibrary } from '../../scripts/strategy-library.mjs';

const strategyToken = 'w'.repeat(48), replayImportToken = 'i'.repeat(48), adminToken = 'a'.repeat(48);
let app: ServerApp | undefined;
let base: string;
let dir: string;
async function start(disabled = false) {
  dir = mkdtempSync(join(tmpdir(), 'wr-library-'));
  app = createServerApp({
    adminToken, hostSecret: 'test', strategyToken: disabled ? '' : strategyToken,
    replayImportToken: disabled ? '' : replayImportToken, archiveDir: join(dir, 'archive'),
    assetCacheDir: dir, metricsDbPath: ':memory:', strategyDbPath: join(dir, 'library.sqlite'),
  });
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  base = 'http://127.0.0.1:' + (app.server.address() as AddressInfo).port;
}
afterEach(async () => {
  await app?.close();
  app = undefined;
  if (dir) rmSync(dir, { recursive: true, force: true });
});

function request(path: string, token = '', body?: string, headers = {}) {
  return fetch(base + '/api/strategy-library/' + path, {
    method: body === undefined ? 'GET' : 'POST', body,
    headers: { authorization: 'Bearer ' + token, 'content-type': 'application/x-ndjson', ...headers },
  });
}

const data = fixture().map(r => JSON.stringify(r)).join('\n');
it('runs a gzip import, browser search, strategy revision and filtered tuning export through the app', async () => {
  await start();
  const cli = (...args: string[]) => strategyLibrary(args, {
    WITHIN_REASON_URL: base, WITHIN_REASON_STRATEGY_TOKEN: strategyToken, WITHIN_REASON_REPLAY_IMPORT_TOKEN: replayImportToken,
  });
  const file = join(dir, 'study.jsonl.gz');
  writeFileSync(file, gzipSync(data));
  expect(await cli('import', file)).toEqual({ inserted: 1, skipped: 0 });
  expect(await cli('import', file)).toEqual({ inserted: 0, skipped: 1 });
  const [map] = await cli('maps');
  expect(map.games).toBe(1);
  expect(map.strategies[0].id).toBe('auto-economic-contact-v1');
  const [game] = (await cli('games', '--map', map.map)).items;
  expect(JSON.stringify(game)).not.toMatch(/redact-me|P007|playerKey|holdout|orders|samples/);
  expect(await cli('game', game.id)).toEqual(game);
  const analysis = await cli('analysis', game.id);
  expect(analysis.detail.players[0].samples).toHaveLength(37);
  expect(analysis.split).toBe('holdout');
  const timeline = await (await request('games/' + game.id + '/timeline')).json() as StrategyTimeline;
  expect(timeline.players[0].samples).toHaveLength(37);
  expect(JSON.stringify(timeline)).not.toMatch(/playerKey|holdout|orders|sensors|mu"/);
  const heat = await (await request('density?map=' + encodeURIComponent(map.map))).json() as StrategyDensity;
  expect(heat.windows.map((w: { games: number }) => w.games)).toEqual([1, 1, 1, 0, 0, 0]);
  expect((await request('density')).status).toBe(400);
  expect((await request('games/unknown/minimap')).status).toBe(404);
  const strategy = { name: 'Probe expansion', description: 'Possible economic pressure', tags: ['scout'],
    steps: ['Send a scout.'], evidence: [{ gameId: game.id, seat: 0 }] };
  const input = join(dir, 'strategy.json');
  writeFileSync(input, JSON.stringify(strategy));
  const saved = await cli('save', input);
  expect((await cli('strategies', '--q', 'probe')).total).toBe(1);
  writeFileSync(input, JSON.stringify({ ...strategy, id: saved.id, revision: 1, name: 'Expansion probe' }));
  expect((await cli('save', input)).revision).toBe(2);
  await expect(cli('save', input)).rejects.toThrow(/409/);
  const exported = await request('export?strategy=' + saved.id, strategyToken);
  expect(exported.headers.get('content-type')).toMatch(/application\/x-ndjson/);
  const rows = (await exported.text()).trim().split('\n');
  expect(rows).toHaveLength(1);
  expect(JSON.parse(rows[0]).strategies).toContainEqual({ id: saved.id, seat: 0, revision: 2, name: 'Expansion probe' });
});

it('rejects a bad final match atomically and returns safe errors for malformed streams and filters', async () => {
  await start();
  const bad = data.replaceAll('"demo"', '"other"').replace('"ranked":true', '"ranked":false');
  expect((await request('import', replayImportToken, data + '\n' + bad)).status).toBe(400);
  expect((await request('import', replayImportToken, 'x', { 'content-encoding': 'gzip' })).status).toBe(400);
  expect((await request('maps')).status).toBe(200);
  expect(await (await request('maps')).json()).toEqual([]);
  expect((await request('games?q=a&q=b')).status).toBe(400);
  expect((await request('games?limit=101')).status).toBe(400);
  expect((await request('export?limit=1', strategyToken)).status).toBe(400);
  expect((await request('games/missing')).status).toBe(404);
  expect((await request('import', replayImportToken, data)).status).toBe(200);
});

it('isolates import, analysis and submission from each other and administrator access', async () => {
  await start();
  for (const key of ['', adminToken, replayImportToken]) {
    expect((await request('analyses/id', key)).status).toBe(401);
    expect((await request('strategies', key, '{}')).status).toBe(401);
    expect((await request('export', key)).status).toBe(401);
  }
  for (const key of ['', adminToken, strategyToken]) expect((await request('import', key, data)).status).toBe(401);
});
it('fails closed with absent or reused credentials', async () => {
  expect(() => createServerApp({ hostSecret: 'test', strategyToken, replayImportToken: strategyToken })).toThrow(/separate/);
  expect(() => createServerApp({ hostSecret: 'test', strategyToken, diagnosticsToken: strategyToken })).toThrow(/separate/);
  await start(true);
  expect((await request('export', strategyToken)).status).toBe(401);
  expect((await request('import', replayImportToken, data)).status).toBe(401);
});
