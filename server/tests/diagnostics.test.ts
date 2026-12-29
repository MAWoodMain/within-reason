import { once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import type { AddressInfo } from 'node:net';
import { gzipSync } from 'node:zlib';
import { afterEach, expect, it, vi } from 'vitest';
import { createServerApp, type ServerApp } from '../src/index.js';
// @ts-expect-error CLI is plain JavaScript
import { fetchDiagnostics } from '../../scripts/fetch-match-report.mjs';

const token = 'd'.repeat(48);
const detailKey = 'e'.repeat(48);
const admin = 'a'.repeat(48);
const marker = 'PRIVATE_EXAMPLE';
let app: ServerApp | undefined;
let base: string;
let dir: string;
async function start(detail = false, key = token) {
  dir = mkdtempSync(join(tmpdir(), 'wr-diag-'));
  app = createServerApp({
    adminToken: admin, hostSecret: 'test', diagnosticsToken: key, diagnosticsDetailToken: detail ? detailKey : '',
    archiveDir: join(dir, 'archive'), assetCacheDir: dir, metricsDbPath: ':memory:',
  });
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  base = 'http://127.0.0.1:' + (app.server.address() as AddressInfo).port;
  return app.matchArchiveService;
}
afterEach(async () => {
  await app?.close();
  app = undefined;
  if (dir) rmSync(dir, { recursive: true, force: true });
  vi.useRealTimers();
});

function get(path: string, key = token, method = 'GET') {
  return fetch(base + '/api/' + path, { method, headers: key ? { authorization: 'Bearer ' + key } : {} });
}

function recording() {
  const script = Buffer.from('[GAME]{Mapname=' + marker + ';Gametype=Test;[PLAYER0]{Name=' + marker +
    ';Team=0;}[TEAM0]{TeamLeader=0;AllyTeam=0;}[ALLYTEAM0]{NumAllies=0;}}');
  const header = Buffer.alloc(352);
  header.write('spring demofile');
  header.writeInt32LE(5, 16);
  header.writeInt32LE(352, 20);
  header.writeInt32LE(script.length, 304);
  const cmd = Buffer.alloc(29);
  cmd[0] = 11;
  cmd.writeInt32LE(-1, 4);
  cmd.writeUInt32LE(3, 13);
  cmd.writeFloatLE(128, 17);
  cmd.writeFloatLE(256, 25);
  const stream = Buffer.concat([Buffer.from([2]), Buffer.from([7, 20, 0, 254, ...Buffer.from(marker), 0]), cmd]
    .flatMap(packet => {
      const chunk = Buffer.alloc(8);
      chunk.writeUInt32LE(packet.length, 4);
      return [chunk, packet];
    }));
  header.writeInt32LE(stream.length, 308);
  return gzipSync(Buffer.concat([header, script, stream]));
}

async function seed(n: number) {
  const archive = app!.matchArchiveService;
  const id = marker + n;
  await archive.startMatchSession({
    matchId: id, roomId: marker, gameMode: 'td', roomMode: 'custom', mapName: marker,
    engineVersion: marker, gameType: marker, players: [{ name: marker, isSpectator: false }],
    modOptions: { [marker]: marker }, rawScript: marker,
  });
  await archive.appendReport(id, {
    reportId: marker, reportSeq: 1, category: 'bug', source: 'chat', playerNum: 0, playerName: marker,
    note: marker, postGameNote: marker, receivedAt: new Date().toISOString(), context: { recentErrors: [marker] },
  });
  const stats = { built: 2, sold: 0, totalKills: 8, totalDamage: 20, totalMetalInvested: 5, maxRank: 2 };
  await archive.saveTelemetry(id, {
    updatedAt: new Date().toISOString(), gameMode: 'td', extra: { [marker]: marker },
    towers: { [marker]: stats, zzz_td_twr_llt: stats }, waveReached: 18,
    waves: [{ wave: 1, domains: [marker], leakedByDef: { [marker]: 2 } }],
  });
  const demoPath = join(dir, 'test.sdfz');
  writeFileSync(demoPath, recording());
  await archive.finalizeMatch(id, { demoPath, durationSec: 600, outcome: { status: 'completed', detail: marker } });
  return id;
}

const summary = 'diagnostics/summary?mode=td';
it('filters Glasswake decisions and projects only numerical swarm data', async () => {
  const archive = await start(true);
  const env = { WITHIN_REASON_URL: base, WITHIN_REASON_DIAGNOSTICS_TOKEN: token,
    WITHIN_REASON_DIAGNOSTICS_DETAIL_TOKEN: detailKey };
  const stats = { swarmKills: 16, commanders: 0, supplies: 1, repairs: 0, crownHealthPercent: 45 };
  for (let i = 0; i < 6; i++) {
    const id = 'glasswake-' + i;
    await archive.startMatchSession({
      matchId: id, roomId: marker, gameMode: 'glasswake', roomMode: 'custom', mapName: marker,
      engineVersion: marker, gameType: marker, players: [{ name: marker, isSpectator: false }],
      modOptions: {}, rawScript: marker,
    });
    const glasswake = { ...stats, private: marker };
    await archive.saveTelemetry(id, {
      gameMode: 'glasswake', updatedAt: new Date().toISOString(), glasswake, waveReached: 2,
    });
    await archive.finalizeMatch(id, { durationSec: 600,
      outcome: i === 0 ? { status: 'stopped' } : { status: 'completed', result: i > 2 ? 'victory' : 'defeat' } });
    if (i === 4) {
      const aggregate = await archive.getAnalyticsSummary({ mode: 'glasswake' });
      expect(aggregate.glasswake).toMatchObject({ decidedMatches: 4, victoryRate: 0.5 });
    }
  }
  expect(await fetchDiagnostics(['--summary', '--mode', 'glasswake'], env)).toMatchObject({
    matches: 6, completed: 5, glasswake: { averageWave: 2, victoryRate: 0.6 },
  });
  const { matches } = await fetchDiagnostics(['--list', '--mode', 'glasswake'], env);
  const detail = await fetchDiagnostics(['--inspect', matches[0].ref], env);
  expect(detail.glasswake).toEqual(stats);
  expect(JSON.stringify(detail)).not.toContain(marker);
  expect((await get('admin/matches?mode=glasswake', admin)).status).toBe(200);
  expect((await get('admin/analytics/summary?mode=glasswake', admin)).status).toBe(200);
});

it('fails closed without a token and rejects reused or weak secrets', async () => {
  for (const key of ['weak', admin, token]) {
    expect(() => createServerApp({ adminToken: admin, hostSecret: token, diagnosticsToken: key })).toThrow(/separate/);
  }
  expect(() => createServerApp({ adminToken: admin, hostSecret: 'test',
    diagnosticsToken: token, diagnosticsDetailToken: token })).toThrow(/separate/);
  await start(false, '');
  expect((await get(summary)).status).toBe(503);
});

it('isolates diagnostics from admin credentials, writes, filters and raw files', async () => {
  await start();
  await seed(1);
  for (const key of ['', admin, 'wrong']) expect((await get(summary, key)).status).toBe(401);
  expect((await get(summary, token, 'POST')).status).toBe(405);
  expect((await get(summary, token, 'DELETE')).status).toBe(405);
  expect((await get('diagnostics/summary?mode=td&mode=standard')).status).toBe(400);
  expect((await get(summary + '&map=foo')).status).toBe(400);
  expect((await get('diagnostics/matches?mode=td')).status).toBe(503);
  const result = await get(summary);
  expect(result.headers.get('cache-control')).toBe('no-store');
  expect(await result.json()).toEqual({ mode: 'td', days: 30, suppressed: true });
  for (const path of ['matches', 'accounts', 'metrics/players', 'rooms', 'storage', 'matches/x/replay',
    'matches/x/log', 'matches/x/bundle.zip', 'matches/x/script']) {
    expect((await get('admin/' + path)).status).toBe(401);
  }
  expect((await get('admin/matches', admin)).status).toBe(200);
});

it.each([
  { mode: 'armsrace', gameType: 'Arms Race armsrace-v1' },
  { mode: 'siege', gameType: 'Hell Raptors siege-v1' },
  { mode: 'rtd', gameType: 'Reverse Tower Defense rtd-v1' },
  { mode: 'lasttoll', gameType: 'The Forty-First Answer lasttoll-v1' },
] as const)('filters $gameType archives and diagnostics separately from other modes', async ({ mode, gameType }) => {
  const archive = await start(true);
  await seed(1);
  const id = archive.generateMatchId(mode);
  await archive.startMatchSession({
    matchId: id, roomId: marker, gameMode: mode, roomMode: 'custom', mapName: marker,
    engineVersion: marker, gameType, players: [],
  });
  await archive.finalizeMatch(id, { durationSec: 120, outcome: { status: 'completed' } });
  const env = { WITHIN_REASON_URL: base, WITHIN_REASON_DIAGNOSTICS_TOKEN: token,
    WITHIN_REASON_DIAGNOSTICS_DETAIL_TOKEN: detailKey };
  expect(await fetchDiagnostics(['--summary', '--mode', mode], env)).toMatchObject({
    mode, suppressed: true,
  });
  const { matches } = await fetchDiagnostics(['--list', '--mode', mode], env);
  expect(matches).toMatchObject([{ mode, minutes: 2 }]);
  expect(JSON.stringify(matches)).not.toContain(marker);
  expect(await (await get(`admin/matches?mode=${mode}`, admin)).json()).toMatchObject({
    matches: [{ matchId: id }],
  });
  expect(await (await get(`admin/analytics/summary?mode=${mode}`, admin)).json()).toMatchObject({
    mode, matchCount: 1,
  });
});

it('projects only selected fields, including the tactical replay, without changing the archive', async () => {
  const archive = await start(true);
  for (let i = 0; i < 5; i++) await seed(i);
  expect((await get('diagnostics/matches?mode=td')).status).toBe(401);
  expect((await get('admin/matches', detailKey)).status).toBe(401);
  const env = { WITHIN_REASON_URL: base, WITHIN_REASON_DIAGNOSTICS_TOKEN: token,
    WITHIN_REASON_DIAGNOSTICS_DETAIL_TOKEN: detailKey };
  const query = async (...args: string[]) => {
    const data = await fetchDiagnostics(args, env);
    expect(JSON.stringify(data)).not.toContain(marker);
    return data;
  };
  expect(await query('--summary', '--mode', 'td')).toMatchObject({
    matches: 5, reports: [{ category: 'bug', count: 5 }], td: { towers: [{ id: 'zzz_td_twr_llt' }] },
  });
  expect(await query('--summary', '--mode', 'scav')).toEqual({ mode: 'scav', days: 30, suppressed: true });
  expect(await query('--list', '--mode', 'scav')).toEqual({ matches: [] });
  const { matches } = await query('--list', '--mode', 'td');
  const ref = matches[0].ref;
  expect(ref).toMatch(/^[0-9a-f]{32}$/);
  expect(await query('--inspect', ref)).toMatchObject({ waveReached: 18, issues: [{ category: 'bug', errors: 1 }] });
  expect(await query('--tactics', ref)).toMatchObject({ orders: [[0, 1, 2, 2, 4]] });
  expect((await get('diagnostics/matches/' + marker + '0', detailKey)).status).toBe(404);
  for (const suffix of ['log', 'bundle.zip', 'script', 'replay']) {
    expect((await get('diagnostics/matches/' + ref + '/' + suffix, detailKey)).status).toBe(404);
  }
  expect((await archive.getMatchDetail(marker + '0'))?.reports[0].note).toBe(marker);
  const lookup = vi.spyOn(archive, 'getMatchFilePath').mockRejectedValueOnce(new Error(marker));
  const unavailable = await get('diagnostics/matches/' + ref + '/tactics', detailKey);
  expect(unavailable.status).toBe(422);
  expect(await unavailable.text()).not.toContain(marker);
  lookup.mockRestore();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(Date.now() + 901000);
  expect((await get('diagnostics/matches/' + ref, detailKey)).status).toBe(404);
});

it('CLI never falls back to admin, follows redirects, exposes error bodies or sends secrets over public HTTP', async () => {
  const request = vi.fn(async () => new Response(marker, { status: 403 }));
  const args = ['--summary', '--mode', 'td'];
  await expect(fetchDiagnostics(args, { WITHIN_REASON_ADMIN_TOKEN: admin }, request)).rejects.toThrow(/DIAGNOSTICS_TOKEN/);
  const env = { WITHIN_REASON_URL: 'http://example.com', WITHIN_REASON_DIAGNOSTICS_TOKEN: token };
  await expect(fetchDiagnostics(args, env, request)).rejects.toThrow(/HTTPS/);
  await expect(fetchDiagnostics(['--download', marker], env, request)).rejects.toThrow(/Use/);
  expect(request).not.toHaveBeenCalled();
  env.WITHIN_REASON_URL = 'https://example.com';
  await expect(fetchDiagnostics(args, env, request)).rejects.toThrow(/^Diagnostics unavailable/);
  expect(request).toHaveBeenCalledWith(new URL('/api/diagnostics/summary?mode=td', env.WITHIN_REASON_URL),
    expect.objectContaining({ redirect: 'error', credentials: 'omit' }));
});
