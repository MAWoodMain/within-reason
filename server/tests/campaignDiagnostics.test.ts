import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync, gzipSync, gunzipSync, inflateSync } from 'node:zlib';
import { afterEach, expect, it, vi } from 'vitest';
import { createServerApp, type ServerApp } from '../src/index.js';

const review = '0123456789abcdef'.repeat(4);
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const digest = hash(review);
const admin = 'a'.repeat(64);
const summary = 'b'.repeat(64);
const detail = 'c'.repeat(64);
const marker = 'PRIVATE_FIXTURE';
const gameType = 'The Forty-First Answer lasttoll-v2';
const mapName = 'The Switchback 1.0';
const campaign = '/diagnostics/campaign';

let server: ServerApp;
let dir: string;
let base: string;

async function startServer(campaignReviewKeySha256 = digest) {
  dir = mkdtempSync(join(tmpdir(), 'wr-campaign-diagnostics-'));
  server = createServerApp({
    adminToken: admin, hostSecret: 'test', diagnosticsToken: summary, diagnosticsDetailToken: detail,
    campaignReviewKeySha256, archiveDir: join(dir, 'archive'), assetCacheDir: dir, metricsDbPath: ':memory:',
  });
  server.server.listen(0, '127.0.0.1');
  await once(server.server, 'listening');
  base = 'http://127.0.0.1:' + (server.server.address() as AddressInfo).port + '/api';
}

afterEach(async () => {
  vi.useRealTimers();
  await server.close();
  rmSync(dir, { recursive: true, force: true });
});

function get(path: string, key = review, method = 'GET') {
  return fetch(base + path, { method, headers: key ? { authorization: 'Bearer ' + key } : {} });
}

async function projection(path: string) {
  const res = await get(path);
  expect(res.status).toBe(200);
  expect(res.headers.get('cache-control')).toBe('no-store');
  const text = await res.text();
  expect(text.toLowerCase()).not.toContain(marker.toLowerCase());
  return JSON.parse(text);
}

// Synthetic Recoil v5 demo. Both copies of the setup, chat and join packets
// carry private markers. A redacted replay should still contain a game frame.
function recording(version = '2026.09.03', game = gameType) {
  const script = Buffer.from([
    '[game]', '{', `gametype=${game};`, `mapname=${mapName};`, `hostip=${marker};`,
    '[player0]', '{', `name=${marker};`, `accountid=${marker};`, 'team=0;', '}',
    '[modoptions]', '{', 'lt_enabled=1;', 'lt_mission=2;', 'lt_enemy_team=1;',
    ...(game === gameType ? [] : ['td_mode=1;', 'td_variant=coop;', `tweakdefs=${marker};`]),
    '}', '}',
  ].join('\n'));
  const compressed = deflateSync(script);
  const setup = Buffer.concat([Buffer.alloc(5), compressed, Buffer.alloc(132)]);
  setup[0] = 52;
  setup.writeUInt16LE(setup.length, 1);
  setup.writeUInt16LE(compressed.length, 3);
  const name = Buffer.from(marker + '\0');
  const packets = [
    setup, Buffer.from([6, 3 + name.length, 0, ...name]),
    Buffer.from([75, 6 + name.length, 0, 1, 1, 0, ...name]),
    Buffer.from([7, 4 + name.length, 0, 254, ...name]),
    Buffer.from([2]), Buffer.from([30, 4, 0, 0]),
  ];
  const stream = Buffer.concat(packets.flatMap(packet => {
    const chunk = Buffer.alloc(8);
    chunk.writeUInt32LE(packet.length, 4);
    return [chunk, packet];
  }));
  const header = Buffer.alloc(352);
  header.write('spring demofile\0');
  header.write(version, 24);
  header.write(marker, 280);
  for (const [offset, value] of [[16, 5], [20, 352], [304, script.length], [308, stream.length],
    [328, 20], [332, 1], [336, 4], [340, 80], [348, 1]]) header.writeUInt32LE(value, offset);
  return gzipSync(Buffer.concat([header, script, stream, Buffer.alloc(5)]));
}

async function seed(demo = recording()) {
  const archive = server.matchArchiveService;
  const matchId = marker + '-finished';
  const session = {
    roomId: marker, gameMode: 'lasttoll', roomMode: 'custom', mapName, gameType, engineVersion: '2026.09.03',
    modOptions: { lt_mission: '2', [marker]: marker }, rawScript: marker,
    players: [
      { name: marker, teamId: 0, allyTeamId: 0, isSpectator: false },
      { name: marker + 'AI', teamId: 1, allyTeamId: 1, isSpectator: false, isAi: true },
      { name: marker + 'Observer', isSpectator: true },
    ],
  } as const;
  await archive.startMatchSession({ ...session, matchId, players: [...session.players] });
  const now = new Date().toISOString();
  await archive.appendReport(matchId, {
    reportId: marker, reportSeq: 1, category: 'balance', source: 'chat', playerNum: 0, playerName: marker,
    approxGameSec: 42.7, receivedAt: now, note: marker, postGameNote: marker, context: { recentErrors: [marker] },
  });
  await archive.upsertInterview(matchId, {
    matchId, submittedAt: now, playerName: marker, funRating: 4, difficulty: 'too_easy',
    tags: ['Enemy tactics', marker], freeText: marker + ' no sound or factory instructions', reportAnnotations: { [marker]: marker },
  });
  await archive.saveTelemetry(matchId, {
    gameMode: 'lasttoll', updatedAt: now, gameFrame: 5400, extra: {
      campaign: { stageSeconds: [34, 52, 8], completedStages: 2, failure: 'commanders', note: marker },
      units: [{ team: 1, finished: 80, lost: 60 }, { team: 0, finished: 15, lost: 7, name: marker }],
    },
  });
  const demoPath = join(dir, 'fixture.sdfz');
  writeFileSync(demoPath, demo);
  const outcome = { status: 'completed', result: 'defeat', detail: marker } as const;
  await archive.finalizeMatch(matchId, { demoPath, durationSec: 180, outcome });
  await archive.startMatchSession({ ...session, players: [], matchId: marker + '-active' });
  const other = marker + '-other';
  await archive.startMatchSession({ ...session, players: [], matchId: other, gameMode: 'td' });
  await archive.finalizeMatch(other, { outcome });
  return matchId;
}

async function reference() {
  const { matches } = await projection(campaign);
  expect(matches).toEqual([{
    mission: 2, ref: expect.stringMatching(/^[0-9a-f]{32}$/), result: 'defeat', durationSeconds: 180,
    crewSize: 1, hasReplay: true,
  }]);
  return campaign + '/' + matches[0].ref;
}

it('disables campaign review even when the other diagnostic credentials are configured', async () => {
  await startServer('');
  for (const invalid of ['not-a-digest', detail, hash(admin), hash(summary), hash(detail), hash('test')]) {
    expect(() => createServerApp({
      hostSecret: 'test', adminToken: admin, diagnosticsToken: summary, diagnosticsDetailToken: detail,
      campaignReviewKeySha256: invalid, metricsDbPath: ':memory:', assetCacheDir: dir, archiveDir: join(dir, 'archive'),
    })).toThrow(/separate/);
  }
  expect((await get(campaign)).status).toBe(503);
  expect((await get(campaign + '/unknown/replay', detail)).status).toBe(503);
});

it('keeps the campaign bearer independent even on mixed-case paths and rejects the stored digest', async () => {
  await startServer();
  for (const key of ['', admin, summary, detail, digest, review.toUpperCase()]) {
    expect((await get(campaign, key)).status).toBe(401);
  }
  for (const path of ['/diagnostics/CaMpAiGn', '/diagnostics/CAMPAIGN/unknown/RePlAy']) {
    expect((await get(path, detail)).status).toBe(401);
  }
  for (const path of ['/diagnostics/matches?mode=lasttoll', '/diagnostics/summary?mode=lasttoll', '/admin/matches']) {
    expect((await get(path)).status).toBe(401);
  }
  expect((await get(campaign, review, 'POST')).status).toBe(405);
  expect((await get(campaign + '?mode=td')).status).toBe(400);
  expect((await get('/diagnostics/CaMpAiGn')).status).toBe(200);
});

it('exposes only selected campaign fields and a separately censored recording, leaving originals intact', async () => {
  await startServer();
  const source = recording('2026.09.03-12-gac51d0f HEAD');
  const id = await seed(source);
  const path = await reference();
  expect(await projection(path)).toEqual({
    mission: 2, result: 'defeat', durationSeconds: 180, stageSeconds: [34, 52, 8],
    completedStages: 2, failure: 'commanders', crewSize: 1, crewBuilt: 15, crewLost: 7,
    feedbackTopics: ['factory', 'audio', 'objectives'],
    reports: [{ category: 'balance', second: 42 }],
    interviews: [{ funRating: 4, difficulty: 'too_easy', tags: ['Enemy tactics'] }],
  });
  for (const suffix of ['/script', '/log', '/bundle.zip']) expect((await get(path + suffix)).status).toBe(404);
  expect(await projection(path + '/orders')).toMatchObject({frames: 1, orders: []});
  const res = await get(path + '/replay');
  expect(res.status).toBe(200);
  expect(res.headers.get('cache-control')).toBe('no-store');
  expect(res.headers.get('content-type')).toBe('application/octet-stream');
  expect(res.headers.get('x-wr-replay')).toBe('censored-campaign-v1');
  expect(res.headers.get('x-content-type-options')).toBe('nosniff');
  expect(JSON.stringify([...res.headers])).not.toContain(marker);
  const bytes = gunzipSync(Buffer.from(await res.arrayBuffer()));
  expect(bytes.includes(marker)).toBe(false);
  expect(bytes.includes('ac51d0f')).toBe(false);
  expect(bytes.toString('latin1', 24, 35)).toEqual('2026.09.03\0');
  expect(bytes.includes('Pilot_1')).toBe(true);
  const start = 352 + bytes.readUInt32LE(304);
  const script = bytes.subarray(352, start);
  expect(script.toString()).toContain('name=Pilot_0;');
  expect(script.toString()).toContain('lt_mission=2;');
  const setup = start + 8;
  expect(inflateSync(bytes.subarray(setup + 5, setup + 5 + bytes.readUInt16LE(setup + 3)))).toEqual(script);
  const codes: number[] = [];
  for (let pos = start; pos < start + bytes.readUInt32LE(308); pos += 8 + bytes.readUInt32LE(pos + 4)) {
    codes.push(bytes[pos + 8]);
  }
  expect(codes).toContain(2);
  expect(codes).not.toContain(7);
  expect(readFileSync(join(dir, 'archive', id, 'match.sdfz'))).toEqual(source);
  expect((await server.matchArchiveService.getMatchDetail(id))?.reports[0].note).toBe(marker);
});

it('rejects real IDs, other-scope references and expired references for both endpoints', async () => {
  await startServer();
  const id = await seed();
  const path = await reference();
  const list = await (await get('/diagnostics/matches?mode=td', detail)).json() as { matches: { ref: string }[] };
  const other = campaign + '/' + list.matches[0].ref;
  for (const suffix of ['', '/replay', '/orders']) {
    expect((await get(campaign + '/' + id + suffix)).status).toBe(404);
    expect((await get(other + suffix)).status).toBe(404);
  }
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(Date.now() + 901000);
  for (const suffix of ['', '/replay', '/orders']) expect((await get(path + suffix)).status).toBe(404);
});

it('revokes previously issued references on account masking and omits the match on relist', async () => {
  await startServer();
  const id = await seed();
  const path = await reference();
  await server.matchArchiveService.queueAccountMasks([id]);
  expect((await server.matchArchiveService.getMatchDetail(id))?.meta.identitiesMasked).toBe(true);
  const lookup = vi.spyOn(server.matchArchiveService, 'getMatchFilePath');
  expect((await get(path + '/replay')).status).toBe(404);
  expect(lookup).not.toHaveBeenCalled();
  lookup.mockRestore();
  expect((await get(path)).status).toBe(404);
  expect(await projection(campaign)).toEqual({ matches: [] });
});

it('keeps the review usable without leaking an unsupported replay or expired feedback', async () => {
  await startServer();
  await seed(Buffer.from(marker));
  const path = await reference();
  const res = await get(path + '/replay');
  expect(res.status).toBe(422);
  expect(res.headers.get('x-wr-replay-check')).toBe('compression');
  expect(res.headers.has('x-wr-replay')).toBe(false);
  expect(await res.text()).not.toContain(marker);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(Date.now() + 91 * 86400000);
  expect(await projection(await reference())).toMatchObject({ mission: 2, reports: [], interviews: [] });
});

const otherModes = {
  td: 'Tower Defense td-v1', standard: 'Beyond All Reason test-12345-abcdef0',
  rtd: 'Reverse Tower Defense rtd-v1', moba: 'Summoners Rift MOBA moba-v1',
  scav: 'Scavenger Siege scav-v1', siege: 'Hell Raptors siege-v2',
  armsrace: 'Arms Race armsrace-v1', glasswake: 'Glasswake glasswake-v1',
} as const;

it('checks per-mode grants on every projection, including previously issued references', async () => {
  await startServer();
  const archive = server.matchArchiveService;
  const policy = join(archive.archiveDir, '.review-grants.json');
  for (const mode of Object.keys(otherModes) as (keyof typeof otherModes)[]) {
    const grant = (level: string) => writeFileSync(policy, JSON.stringify({[mode]: level}));
    const game = otherModes[mode];
    const demoPath = join(dir, mode + '.sdfz');
    writeFileSync(demoPath, recording(undefined, game));
    await archive.startMatchSession({roomId: marker, matchId: mode, gameMode: mode, roomMode: 'custom',
      mapName, gameType: game, engineVersion: '2026.09.03', players: [], rawScript: marker,
      modOptions: {td_variant: 'coop', td_difficulty: 'normal', td_wave_preset: 'standard_30'}});
    await archive.finalizeMatch(mode, {demoPath, durationSec: 300, outcome: {status: 'completed', result: 'defeat'}});
    const list = campaign + '?mode=' + mode;
    expect((await get(list)).status).toBe(400);
    grant('review');
    expect((await get(campaign)).status).toBe(400);
    expect((await get(list, summary)).ok).toBe(false);
    const { matches } = await projection(list);
    expect(matches).toHaveLength(1);
    const path = campaign + '/' + matches[0].ref;
    expect(await projection(path)).toMatchObject({mode, result: 'defeat', durationSeconds: 300});
    expect((await get(path + '/orders')).status).toBe(404);
    grant('orders');
    expect((await get(path + '/replay')).status).toBe(404);
    await projection(path + '/orders');
    grant('replay');
    const res = await get(path + '/replay');
    expect(res.status).toBe(200);
    const raw = gunzipSync(Buffer.from(await res.arrayBuffer()));
    expect(raw.includes(marker)).toBe(false);
    expect(raw.includes(game)).toBe(true);
    expect(raw.includes('lt_mission')).toBe(false);
    if (mode === 'td') expect(raw.includes('td_variant=coop')).toBe(true);
    writeFileSync(join(archive.archiveDir, mode, 'match.sdfz'), recording());
    expect((await get(path + '/replay')).status).toBe(422);
    expect((await get(path + '/orders')).status).toBe(422);
    grant('unknown');
    expect((await get(path)).status).toBe(404);
    writeFileSync(policy, '{}');
    expect((await get(path + '/orders')).status).toBe(404);
    expect((await get(path + '/replay')).status).toBe(404);
  }
});
