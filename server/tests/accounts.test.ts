import type { PlayerAccount, RoomState } from '@within-reason/shared';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import WebSocket from 'ws';
import { createServerApp, type ServerApp } from '../src/index.js';

let app: ServerApp;
let base: string;
let dir: string;
let clock: number;
let code: string;
let subject: string;
const bootstrap = { authorization: 'Bearer test-bootstrap' };
async function start() {
  app = createServerApp({
    hostSecret: 'old-shared-password', adminToken: 'test-bootstrap',
    assetCacheDir: dir, archiveDir: path.join(dir, 'archive'), metricsDbPath: path.join(dir, 'metrics.sqlite'),
    now: () => clock,
    accounts: {
      file: path.join(dir, 'accounts.sqlite'),
      send: async message => {
        if (message.recipient === 'fail@example.org') throw new Error('private provider error');
        subject = message.subject;
        code = message.text.match(/^\d{6}$/m)![0];
      },
    },
  });
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  base = 'http://127.0.0.1:' + (app.server.address() as AddressInfo).port;
}
beforeEach(async () => {
  clock = Date.now();
  const root = path.resolve('.test-sandbox');
  mkdirSync(root, { recursive: true });
  dir = mkdtempSync(path.join(root, 'accounts-'));
  await start();
});
afterEach(async () => {
  await app.close();
  rmSync(dir, { recursive: true, force: true });
});

function api(route: string, body?: object, cookie = '', headers = {}, method = body ? 'POST' : 'GET') {
  return fetch(base + '/api/' + route, {
    method, headers: { cookie, 'content-type': 'application/json', ...headers },
    body: body && JSON.stringify(body),
  });
}
function session(res: Response) {
  const raw = res.headers.getSetCookie().find(c => c.startsWith('within_reason_account='))!;
  expect(raw).toMatch(/HttpOnly/);
  return raw.split(';')[0]!;
}
async function challenge(email: string) {
  const res = await api('account/code', { email });
  expect(res.status).toBe(200);
  const data = await res.json() as { challenge: string };
  expect(Object.keys(data)).toEqual(['challenge']);
  return { ...data, code };
}
async function signup(email: string) {
  const { registration } = await (await api('account/verify', await challenge(email))).json() as { registration: string };
  expect(registration).toBeTruthy();
  expect((await api('account/register', { registration, name: ' ' })).status).toBe(400);
  const res = await api('account/register', { registration, name: 'Echo', admin: true, can_host: true });
  const { account } = await res.json() as { account: PlayerAccount };
  expect(account).toMatchObject({ name: 'Echo', admin: false, can_host: false });
  expect((await api('account/register', { registration, name: 'Again' })).status).toBe(400);
  return { cookie: session(res), id: account.id };
}

it('saves and clears a self-reported BAR name only for the current account', async () => {
  const a = await signup('bar@example.org');
  const b = await signup('other@example.org');
  expect((await api('account/bar-profile', {accountId: a.id})).status).toBe(401);
  expect((await api('account/bar-profile', {accountId: b.id}, a.cookie)).status).toBe(409);
  expect(await (await api('account/bar-profile', {accountId: a.id}, a.cookie)).json()).toBeNull();
  expect((await api('history?source=invalid', undefined, a.cookie)).status).toBe(400);
  const save = (barUsername: unknown, cookie = a.cookie, accountId = a.id) =>
    api('account/bar-username', { accountId, barUsername }, cookie);
  const read = async (cookie: string) =>
    ((await (await api('auth/status', undefined, cookie)).json()) as {account: PlayerAccount}).account;
  expect((await save('Echo', '')).status).toBe(401);
  expect((await save('Echo', a.cookie, b.id)).status).toBe(409);
  expect((await save(' [Clan]Echo ')).ok).toBe(true);
  for (const invalid of [null, 42, 'two names', 'A'.repeat(33), 'a\u202eb']) {
    expect((await save(invalid)).status).toBe(400);
  }
  expect(await read(a.cookie)).toMatchObject({ barUsername: '[Clan]Echo', name: 'Echo' });
  expect((await read(b.cookie)).barUsername).toBeUndefined();
  expect((await save('[Clan]Echo', b.cookie, b.id)).ok).toBe(true);
  expect((await save('  ')).ok).toBe(true);
  expect((await read(a.cookie)).barUsername).toBeUndefined();
  expect((await read(b.cookie)).barUsername).toBe('[Clan]Echo');
});

it('requires a verified account, enforces independent permissions and demotes a live host', async () => {
  const a = await signup('first@example.org');
  const b = await signup('second@example.org');
  expect(a.id).not.toBe(b.id);
  const body = { hostName: 'Spoof', mapName: 'Supreme Isthmus v2.1', hostSecret: 'old-shared-password' };
  expect((await api('auth/host', body)).status).toBe(403);
  expect((await api('rooms/custom', body, '', { 'x-host-secret': body.hostSecret })).status).toBe(401);
  expect((await api('admin/accounts', undefined, a.cookie)).ok).toBe(false);
  const adminPath = 'admin/accounts/' + a.id;
  const adminOnly = { admin: true, can_host: false };
  expect((await api(adminPath, adminOnly, a.cookie, {}, 'PATCH')).ok).toBe(false);
  expect((await api(adminPath, adminOnly, '', bootstrap, 'PATCH')).ok).toBe(true);
  expect((await api('rooms/custom', body, a.cookie)).status).toBe(403);
  expect(await (await api('admin/auth/status', undefined, a.cookie)).json()).toMatchObject({
    accountsEnabled: true, authenticated: true, authMethod: 'account',
  });
  const list = await (await api('admin/accounts', undefined, a.cookie)).json() as { accounts: PlayerAccount[] };
  expect(list.accounts).toHaveLength(2);
  const target = 'admin/accounts/' + b.id;
  expect((await api(target, { admin: true }, a.cookie, {}, 'PATCH')).status).toBe(400);
  expect((await api(target, { admin: false, can_host: true }, a.cookie, {}, 'PATCH')).ok).toBe(true);
  expect((await api('admin/accounts', undefined, b.cookie)).ok).toBe(false);
  const res = await api('rooms/custom', body, b.cookie);
  expect(res.status).toBe(201);
  const { roomId, memberId, hostToken, state } = await res.json() as { roomId: string; memberId: string; hostToken: string; state: RoomState };
  expect(state.members[0].displayName).toBe('Echo');
  expect(JSON.stringify(state)).not.toContain('@example.org');
  const room = 'rooms/' + roomId;
  expect((await api(room + '/join', {})).status).toBe(401);
  const bearer = { authorization: 'Bearer ' + hostToken };
  expect((await api(room, undefined, a.cookie, bearer)).status).toBe(401);
  expect((await api(room + '/join', {}, a.cookie, { 'sec-fetch-site': 'same-site' })).status).toBe(403);
  const joined = await (await api(room + '/join', { displayName: 'Spoof' }, a.cookie)).json() as { state: RoomState; memberId: string; joinToken: string };
  expect(joined.state.members[1].displayName).toBe('Echo_2');
  const ws = new WebSocket(base.replace('http', 'ws') + '/ws?room=' + roomId + '&token=' + joined.joinToken,
    { headers: { cookie: a.cookie } });
  await once(ws, 'open');
  try {
    expect((await api(target, { admin: false, can_host: false }, a.cookie, {}, 'PATCH')).ok).toBe(true);
    expect(app.roomManager.getMemberRole(roomId, memberId)?.isHost).toBe(false);
    expect(app.roomManager.getMemberRole(roomId, joined.memberId)?.isHost).toBe(false);
    expect((await api(room, undefined, b.cookie, bearer, 'DELETE')).status).toBe(403);
    await api(adminPath, { admin: false, can_host: true }, a.cookie, {}, 'PATCH');
    expect(app.roomManager.getMemberRole(roomId, joined.memberId)?.isHost).toBe(true);
    expect((await api('admin/accounts', undefined, a.cookie)).ok).toBe(false);
    const launch = room + '/launch?token=' + joined.joinToken;
    expect((await api(launch)).status).not.toBe(401);
    const closed = once(ws, 'close');
    await api('account/logout', {}, a.cookie);
    expect((await closed)[0]).toBe(4001);
    expect((await api(launch)).status).toBe(401);
  } finally { ws.terminate(); }
});

it('persists identity and sessions, signs back in without naming again and revokes all devices', async () => {
  const a = await signup('user@example.org');
  await app.close();
  await start();
  const status = async (cookie: string) => (await (await api('auth/status', undefined, cookie)).json() as { account: PlayerAccount | null }).account;
  expect((await status(a.cookie))?.id).toBe(a.id);
  expect((await api('account/code', { email: 'USER@example.org' })).status).toBe(429);
  clock += 61_000;
  const proof = await challenge('USER@example.org');
  const login = await api('account/verify', proof);
  expect((await login.json() as { account: PlayerAccount }).account.id).toBe(a.id);
  expect((await api('account/verify', proof)).status).toBe(400);
  const second = session(login);
  await api('account/logout', { everywhere: true }, second);
  expect(await status(a.cookie)).toBeNull();
  expect(await status(second)).toBeNull();
  clock += 61_000;
  const third = session(await api('account/verify', await challenge('user@example.org')));
  clock += 30 * 86400000 - 1;
  expect((await status(third))?.id).toBe(a.id);
  clock += 1;
  expect(await status(third)).toBeNull();
});

it('limits guesses and resends, expires proofs, and hides provider errors', async () => {
  const email = 'player@example.org';
  expect((await api('account/code', { email }, '', { 'sec-fetch-site': 'cross-site' })).status).toBe(403);
  expect((await api('account/code', { email: 'bad' })).status).toBe(400);
  const failure = await api('account/code', { email: 'fail@example.org' });
  expect(failure.status).toBe(503);
  expect(await failure.text()).not.toContain('private');
  const proof = await challenge(email);
  for (let i = 0; i < 5; i++) {
    expect((await api('account/verify', { ...proof, code: code === '000000' ? '111111' : '000000' })).status).toBe(400);
  }
  expect((await api('account/verify', proof)).status).toBe(400);
  clock += 61_000;
  const old = await challenge(email);
  clock += 61_000;
  const latest = await challenge(email);
  expect((await api('account/verify', old)).status).toBe(400);
  clock += 600_001;
  expect((await api('account/verify', latest)).status).toBe(400);
  const { registration } = await (await api('account/verify', await challenge(email))).json() as { registration: string };
  clock += 600_001;
  expect((await api('account/register', { registration, name: 'Echo' })).status).toBe(400);
});

async function deletion(user: { cookie: string; id: string }) {
  clock += 61_000;
  const res = await api('account/delete/code', { accountId: user.id }, user.cookie);
  expect(res.status).toBe(200);
  expect(subject).toContain('permanent deletion');
  return { ...await res.json() as { challenge: string }, code };
}

it('requires a fresh deletion code for the same account and session, invalidates pending logins and revokes every device', async () => {
  const email = 'delete@example.org';
  const a = await signup(email);
  const b = await signup('another@example.org');
  expect((await api('account/delete/code', {})).status).toBe(401);
  expect((await api('account/delete/code', { accountId: b.id }, a.cookie)).status).toBe(409);
  clock += 61_000;
  const login = await challenge(email);
  const remove = (proof: object, cookie = a.cookie) => api('account', proof, cookie, {}, 'DELETE');
  expect((await remove(login)).status).toBe(400);
  const second = session(await api('account/verify', login));
  const proof = await deletion(a);
  expect((await api('account/verify', proof)).status).toBe(400);
  expect((await remove(proof, second)).status).toBe(400);
  expect((await remove(proof, b.cookie)).status).toBe(400);
  expect((await remove(proof, '')).status).toBe(401);
  expect((await api('account', proof, a.cookie, { 'sec-fetch-site': 'cross-site' }, 'DELETE')).status).toBe(403);
  clock += 61_000;
  const pending = await challenge(email);
  expect((await remove(proof)).status).toBe(200);
  expect((await remove(proof)).status).toBe(401);
  expect((await api('account/verify', pending)).status).toBe(400);
  await app.close();
  await start();
  for (const cookie of [a.cookie, second]) {
    expect(await (await api('auth/status', undefined, cookie)).json()).toMatchObject({ account: null });
  }
  const list = await (await api('admin/accounts', undefined, '', bootstrap)).json();
  expect(list).toMatchObject({ accounts: [{ id: b.id }] });
  clock += 61_000;
  expect((await signup(email)).id).not.toBe(a.id);
});

it('limits, replaces and expires deletion codes without deleting the account', async () => {
  const a = await signup('expiry@example.org');
  const first = await deletion(a);
  expect((await api('account/delete/code', { accountId: a.id }, a.cookie)).status).toBe(429);
  const second = await deletion(a);
  const remove = (proof: object) => api('account', proof, a.cookie, {}, 'DELETE');
  expect((await remove(first)).status).toBe(400);
  for (let i = 0; i < 5; i++) expect((await remove({ ...second, code: 'bad' })).status).toBe(400);
  expect((await remove(second)).status).toBe(400);
  const last = await deletion(a);
  clock += 600_001;
  expect((await remove(last)).status).toBe(400);
  expect(await (await api('auth/status', undefined, a.cookie)).json()).toMatchObject({ account: { id: a.id } });
});

it('redacts linked statistics, preserves same-name players and queues only match IDs for admin review', async () => {
  const a = await signup('host@example.org');
  const b = await signup('other@example.org');
  for (const user of [a, b]) {
    await api('admin/accounts/' + user.id, { admin: false, can_host: true }, '', bootstrap, 'PATCH');
    const room = await api('rooms/custom', { hostName: 'Echo', mapName: 'Supreme Isthmus v2.1' }, user.cookie);
    expect(room.status).toBe(201);
  }
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
  const db = new DatabaseSync(path.join(dir, 'metrics.sqlite'));
  try {
    db.exec(`INSERT INTO matches(match_id,room_id,started_at,backfilled,room_mode,game_mode,map_name)
      VALUES ('m1','r','today',0,'custom','standard','map');
      INSERT INTO match_participants(match_id,slot_index,player_key,display_name,is_ai,is_spectator,browser_session_hash)
      SELECT 'm1',id,player_key,display_name,0,0,browser_session_hash FROM player_events ORDER BY id;`);
    db.exec(`CREATE TRIGGER fail_scrub BEFORE UPDATE ON match_participants
      BEGIN SELECT RAISE(ABORT, 'simulated failure'); END;`);
    expect((await api('account', await deletion(a), a.cookie, {}, 'DELETE')).status).toBe(503);
    expect(await (await api('auth/status', undefined, a.cookie)).json()).toMatchObject({ account: { id: a.id } });
    expect(db.prepare('SELECT * FROM player_events').all()).toHaveLength(2);
    db.exec('DROP TRIGGER fail_scrub');
    expect((await api('account', await deletion(a), a.cookie, {}, 'DELETE')).status).toBe(200);
    expect(db.prepare('SELECT display_name,browser_session_hash FROM match_participants ORDER BY slot_index').all())
      .toEqual([{ display_name: 'Deleted player', browser_session_hash: null }, { display_name: 'Echo', browser_session_hash: expect.any(String) }]);
    expect(db.prepare('SELECT * FROM player_events').all()).toHaveLength(1);
    const route = 'admin/account-deletions';
    expect((await api(route, undefined, b.cookie)).ok).toBe(false);
    const reviews = async () => (await (await api(route, undefined, '', bootstrap)).json() as { reviews: {id: string}[] }).reviews;
    await app.matchArchiveService.waitForArchiveWrites();
    const rows = await reviews();
    expect(rows).toEqual([{ id: expect.any(String), deletedAt: clock, matches: ['m1'] }]);
    expect((await api(route + '/' + rows[0].id, {}, '', bootstrap, 'DELETE')).ok).toBe(true);
    expect(await reviews()).toEqual([]);
  } finally { db.close(); }
});

const firstNotice = { markdown: '# Example\nPublic text', summary: 'First notice', latest: 0, material: false };
const policies = 'admin/privacy';

it('gates registration atomically, keeps earlier versions and re-prompts on the effective date', async () => {
  expect(await (await api('privacy')).json()).toEqual({ current: null, upcoming: null, required: false });
  const existing = await signup('legacy@example.org');
  expect((await api(policies, firstNotice, existing.cookie)).ok).toBe(false);
  expect((await api(policies, firstNotice, '', { ...bootstrap, 'sec-fetch-site': 'cross-site' })).status).toBe(403);
  for (const bad of [{ markdown: '' }, { markdown: '🍕'.repeat(33000) }, { material: 'no' }, { summary: '' }, { effectiveAt: -1 }]) {
    expect((await api(policies, { ...firstNotice, ...bad }, '', bootstrap)).status).toBe(400);
  }
  const first = await api(policies, firstNotice, '', bootstrap);
  expect(first.status).toBe(201);
  const v1 = await first.json() as {version: number; digest: string};
  expect(v1.version).toBe(1);
  expect(v1.digest).toMatch(/^[0-9a-f]{64}$/);
  expect((await api(policies, firstNotice, '', bootstrap)).status).toBe(409);
  expect(await (await api('privacy/1')).json()).toEqual(v1);
  expect((await api('privacy/2')).status).toBe(404);
  const proof = await (await api('account/verify', await challenge('new@example.org'))).json() as object;
  const reg = { ...proof, name: 'Player' };
  expect((await api('account/register', reg)).status).toBe(409);
  expect((await api('account/register', { ...reg, privacy: {version: 1, digest: 'wrong'} })).status).toBe(409);
  const registered = session(await api('account/register', { ...reg, privacy: v1 }));
  const status = async (cookie: string) => (await api('privacy', undefined, cookie)).json();
  expect(await status(registered)).toMatchObject({ required: false });
  expect(await status(existing.cookie)).toMatchObject({ required: true });
  expect((await api('rooms/custom', {}, existing.cookie)).status).toBe(428);
  const acknowledge = (cookie: string, accountId: string) => api('account/privacy', { ...v1, accountId }, cookie);
  expect((await acknowledge('', existing.id)).status).toBe(401);
  expect((await acknowledge(existing.cookie, 'wrong')).status).toBe(409);
  expect((await acknowledge(existing.cookie, existing.id)).ok).toBe(true);
  expect((await acknowledge(existing.cookie, existing.id)).ok).toBe(true);
  clock += 61_000;
  const secondDevice = session(await api('account/verify', await challenge('legacy@example.org')));
  expect(await status(secondDevice)).toMatchObject({ required: false });
  const scheduled = { ...firstNotice, latest: 1, material: true, effectiveAt: clock + 61000 };
  expect((await api(policies, scheduled, '', bootstrap)).status).toBe(201);
  expect(await status(secondDevice)).toMatchObject({ current: { version: 1 }, upcoming: { version: 2 }, required: false });
  await app.close();
  await start();
  clock = scheduled.effectiveAt;
  expect(await status(secondDevice)).toMatchObject({ current: { version: 2 }, upcoming: null, required: true });
  expect((await acknowledge(existing.cookie, existing.id)).status).toBe(409);
  const history = async () => (await api(policies, undefined, '', bootstrap)).json();
  expect(await history()).toMatchObject({ accounts: 2, versions: [{ receipts: 0 }, { receipts: 2 }] });
  expect((await api('account', await deletion(existing), existing.cookie, {}, 'DELETE')).status).toBe(200);
  expect(await history()).toMatchObject({ accounts: 1, versions: [{ receipts: 0 }, { receipts: 1 }] });
  expect((await api('account/logout', {}, registered)).ok).toBe(true);
});

it('blocks live lobby edits on publication without disconnecting the player', async () => {
  const host = await signup('host@example.org');
  await api('admin/accounts/' + host.id, { admin: true, can_host: true }, '', bootstrap, 'PATCH');
  const created = await api('rooms/custom', { mapName: 'Supreme Isthmus v2.1' }, host.cookie);
  const { roomId, hostToken } = await created.json() as { roomId: string; hostToken: string };
  const socket = new WebSocket(base.replace('http', 'ws') + '/ws?room=' + roomId + '&token=' + hostToken,
    { headers: { cookie: host.cookie } });
  await once(socket, 'open');
  try {
    const result = await api(policies, firstNotice, host.cookie);
    expect(result.status).toBe(201);
    const blocked = once(socket, 'message');
    socket.send(JSON.stringify({ type: 'send_chat', message: 'blocked' }));
    expect(JSON.parse(String((await blocked)[0]))).toMatchObject({ code: 'PRIVACY_REQUIRED' });
    const policy = await result.json() as object;
    expect((await api('account/privacy', { accountId: host.id, ...policy }, host.cookie)).ok).toBe(true);
    expect((await api('rooms/' + roomId + '/leave', {}, host.cookie)).status).not.toBe(428);
  } finally { socket.terminate(); }
});

it('reopens existing deletion reviews before serving archived files and prevents dismissing failed redactions', async () => {
  const matchId = 'test-replay';
  await app.matchArchiveService.startMatchSession({
    matchId, roomId: 'r', roomMode: 'custom', gameMode: 'td', mapName: 'SpeedMetal',
    engineVersion: '2026.09.03', gameType: 'Tower Defense td-v1',
    players: [{ name: 'Echo', isSpectator: false }],
  });
  const demoPath = path.join(dir,'unknown.sdfz');
  const { writeFileSync } = await import('node:fs');
  writeFileSync(demoPath, 'unsupported');
  await app.matchArchiveService.finalizeMatch(matchId, { outcome: { status: 'completed' }, demoPath });
  await app.close();
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
  const db = new DatabaseSync(path.join(dir, 'accounts.sqlite'));
  db.prepare('INSERT INTO deletion_reviews VALUES (?,?,?)').run('queued', clock, JSON.stringify([matchId]));
  db.close();
  await start();
  await app.matchArchiveService.waitForArchiveWrites();
  const route = 'admin/account-deletions';
  expect(await (await api(route, undefined, '', bootstrap)).json()).toMatchObject({
    reviews: [{ id: 'queued', blocked: [matchId] }],
  });
  expect((await api(route + '/queued', {}, '', bootstrap, 'DELETE')).status).toBe(409);
  expect((await api('admin/matches/' + matchId + '/replay', undefined, '', bootstrap)).status).toBe(404);
});

it('limits match summaries to verified participants across sessions, even with identical names', async () => {
  const a = await signup('player@example.org');
  const b = await signup('other@example.org');
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
  const db = new DatabaseSync(path.join(dir, 'accounts.sqlite'));
  db.prepare('INSERT INTO account_browsers VALUES (?,?)').run(a.id, 'old-session');
  db.prepare('INSERT INTO account_browsers VALUES (?,?)').run(a.id, 'new-session');
  db.close();
  const { UserMetricsService } = await import('../src/metrics/userMetricsService.js');
  const service = new UserMetricsService(path.join(dir, 'metrics.sqlite'), '');
  const at = new Date(clock).toISOString();
  for (const [id, hash] of [['game','old-session'],['watched','new-session'],['missed','new-session'],['unlinked','']]) {
    const players = [{ name: 'Echo', isSpectator: id === 'watched', allyTeamId: 0, browserSessionHash: hash }];
    service.start({ matchId: id, startedAt: at, roomId: 'private-room', roomMode: 'custom',
      gameMode: 'td', engineVersion: 'e', gameType: 'g', mapName: 'Field', players,
      settings: { players }, modOptions: { password: 'hidden' } });
    if (id !== 'missed') service.join(id, 0, 'Echo', at);
    service.finish(id, at, 80, { status: 'completed', result: 'victory', waveReached: 30 });
  }
  expect((await api('history')).status).toBe(401);
  expect((await api('history/game', undefined, b.cookie)).status).toBe(404);
  expect(await (await api('history', undefined, b.cookie)).json()).toMatchObject({ total: 0 });
  const list = await api('history?mode=td', undefined, a.cookie);
  expect(list.headers.get('cache-control')).toContain('no-store');
  expect(await list.json()).toMatchObject({ total: 2, played: 1, wins: 1, seconds: 80 });
  expect(await (await api('history?mode=moba', undefined, a.cookie)).json()).toMatchObject({ total: 0 });
  expect((await api('history?page=-1', undefined, a.cookie)).status).toBe(400);
  expect((await api('history/missed', undefined, a.cookie)).status).toBe(404);
  const detail = await (await api('history/game', undefined, a.cookie)).json();
  expect(detail).toMatchObject({ wave: 30, players: [{ mine: 1, result: 'win' }], waves: [] });
  expect(JSON.stringify(detail)).not.toMatch(/old-session|private-room|hidden/);
  service.removeAccountSessions(['old-session']);
  expect((await api('history/game', undefined, a.cookie)).status).toBe(404);
  service.close();
});

it('keeps a recorded game across a fresh login using the browser linked when hosting', async () => {
  const host = await signup('history@example.org');
  await api('admin/accounts/' + host.id, { admin: false, can_host: true }, '', bootstrap, 'PATCH');
  const response = await api('rooms/custom', { mapName: 'Supreme Isthmus v2.1' }, host.cookie);
  expect(response.status).toBe(201);
  const { roomId, memberId } = await response.json() as { roomId: string; memberId: string };
  const { UserMetricsService } = await import('../src/metrics/userMetricsService.js');
  const { MatchReportingSession } = await import('../src/orchestrator/matchReportingSession.js');
  const metrics = new UserMetricsService(path.join(dir, 'metrics.sqlite'), '');
  try {
    const player = { name: 'Echo', isSpectator: false, allyTeamId: 0 };
    const browserSessionHash = metrics.hash(app.browserSessionStore.findSession(roomId, memberId));
    const report = new MatchReportingSession({
      archiveService: app.matchArchiveService, metrics, nowMs: () => clock,
      metadata: { roomId, roomMode: 'custom', gameMode: 'standard', mapName: 'Supreme Isthmus v2.1',
        engineVersion: 'e', gameType: 'g', modOptions: {}, players: [player],
        settings: { players: [{ ...player, browserSessionHash }] } },
    });
    await report.start();
    report.joined(0, player.name);
    report.markLive();
    clock += 90_000;
    report.recordGameOver([0]);
    await report.publishGameOverSummary();
    const cookie = session(await api('account/verify', await challenge('history@example.org')));
    expect(await (await api('history', undefined, cookie)).json()).toMatchObject({
      total: 1, wins: 1, matches: [{ id: report.getMatchId(), seconds: 90 }],
    });
  } finally {
    metrics.close();
  }
});

it('reviews legacy slots independently for multiple players, including undo and account deletion', async () => {
  const a = await signup('first@example.org');
  const b = await signup('second@example.org');
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
  const accounts = new DatabaseSync(path.join(dir, 'accounts.sqlite'));
  const third = await signup('third@example.org');
  accounts.prepare('INSERT INTO account_browsers VALUES (?,?)').run(third.id, 'protected');
  accounts.close();
  const db = new DatabaseSync(path.join(dir, 'metrics.sqlite'));
  try {
    db.exec(`INSERT INTO matches(match_id,room_id,started_at,ended_at,backfilled,room_mode,game_mode,map_name,outcome_status)
      VALUES ('past','r','2026-12-20','2026-12-20',1,'custom','standard','map','completed');
      INSERT INTO players(player_key,display_name,first_seen_at,last_seen_at)
      VALUES ('echo','Echo','x','x'),('other','Other','x','x');
      INSERT INTO match_participants(match_id,slot_index,player_key,display_name,is_ai,is_spectator,browser_session_hash,actually_joined)
      VALUES ('past',0,'echo','Echo',0,0,NULL,NULL),('past',1,'other','Other',0,0,'orphan',1),
        ('past',2,'echo','Echo',0,0,'protected',1),('past',3,'echo','Echo',0,0,NULL,0);`);
    const route = (id: string) => 'admin/accounts/' + id + '/history';
    const search = { name: 'Echo', linked: false, page: 0 };
    expect((await api(route(a.id), search, a.cookie)).ok).toBe(false);
    const read = (cookie: string) => api('history/past', undefined, cookie);
    expect((await read(a.cookie)).status).toBe(404);
    await api('admin/accounts/' + a.id, { admin: true, can_host: false }, '', bootstrap, 'PATCH');
    const review = (id: string, options: object) => api(route(id), { ...search, ...options }, a.cookie);
    const candidates = await (await review(a.id, {})).json() as { rows: { participant: number; match: string }[] };
    expect(candidates.rows).toEqual([expect.objectContaining({ name: 'Echo', imported: 1, match: 'past' })]);
    const selected = candidates.rows;
    const protectedSlot = { match: 'past', participant: selected[0].participant + 2 };
    expect((await review(a.id, { selected: [...selected, protectedSlot] })).status).toBe(409);
    expect((await read(a.cookie)).status).toBe(404);
    expect((await review(a.id, { selected })).ok).toBe(true);
    expect((await review(b.id, { selected })).status).toBe(409);
    expect((await read(b.cookie)).status).toBe(404);
    expect(await (await api('history', undefined, a.cookie)).json()).toMatchObject({ total: 1, matches: [{ id: 'past' }] });
    const other = await (await review(b.id, { name: 'Other' })).json() as typeof candidates;
    expect((await review(b.id, { name: 'Other', selected: other.rows })).ok).toBe(true);
    expect(await (await read(a.cookie)).json()).toMatchObject({ players: [{ mine: 1 }, { mine: 0 }, { mine: 0 }] });
    expect(await (await read(b.cookie)).json()).toMatchObject({ players: [{ mine: 0 }, { mine: 1 }, { mine: 0 }] });
    expect((await review(a.id, { linked: true, selected })).ok).toBe(true);
    expect((await read(a.cookie)).status).toBe(404);
    expect((await read(b.cookie)).status).toBe(200);
    expect((await review(a.id, { selected })).ok).toBe(true);
    expect((await api('account', await deletion(a), a.cookie, {}, 'DELETE')).status).toBe(200);
    expect(await (await read(b.cookie)).json()).toMatchObject({ players: [
      { name: 'Deleted player' }, { name: 'Other', mine: 1 }, { name: 'Echo', mine: 0 },
    ] });
    expect(await (await read(third.cookie)).json()).toMatchObject({ players: [{ mine: 0 }, { mine: 0 }, { mine: 1 }] });
    expect(db.prepare('SELECT count(*) n FROM history_links').get()?.n).toBe(1);
  } finally {
    db.close();
  }
});

const agents = 'v1/agents/';
async function device() {
  const r = await api(agents + 'device', { name: 'Test agent' });
  expect(r.status).toBe(200);
  return await r.json() as { code: string; device: string };
}
async function grant(user: { id: string; cookie: string }, scopes: string[]) {
  const { code, device: key } = await device();
  const review = { action: 'approve', code, owner: user.id, scopes, days: 7 };
  expect((await api('cli', review, user.cookie)).status).toBe(200);
  expect((await api('cli', review, user.cookie)).status).toBe(404);
  const claim = await api(agents + 'token', { device: key });
  const { token, id } = await claim.json() as { token: string; id: string };
  expect((await api(agents + 'token', { device: key })).status).toBe(410);
  return { id, auth: { authorization: 'Bearer ' + token } };
}

it('binds CLI approval to the current account, with separate hosting and admin ceilings', async () => {
  const a = await signup('cli@example.org');
  const b = await signup('other@example.org');
  const { code, device: key } = await device();
  const body = { code, action: 'approve', owner: a.id, days: 7, scopes: ['health.read'] };
  expect((await api('cli', body, '', bootstrap)).status).toBe(401);
  expect((await api('cli', body, b.cookie)).status).toBe(409);
  expect((await api('cli', body, a.cookie)).status).toBe(400);
  expect((await api(agents + 'token', { device: key })).status).toBe(202);
  expect((await api('cli', { ...body, action: 'deny' }, a.cookie)).status).toBe(200);
  expect((await api(agents + 'token', { device: key })).status).toBe(403);
  const change = (admin: boolean, can_host: boolean) =>
    api('admin/accounts/' + a.id, { admin, can_host }, '', bootstrap, 'PATCH');
  await change(true, false);
  const { id, auth } = await grant(a, ['rooms.read', 'health.read', 'matches.summary']);
  const read = (path: string) => api(agents + path, undefined, '', auth);
  expect((await read('status')).status).toBe(200);
  expect((await read('map-cache')).status).toBe(200);
  expect((await api(agents+'map-cache',{action:'unused'},'',auth)).status).toBe(403);
  const manager=await grant(a,['maps.manage']);
  expect((await api(agents+'map-cache',{action:'unused'},'',manager.auth)).status).toBe(409);
  expect((await api(agents + 'presets', {}, '', auth)).status).toBe(403);
  expect((await read('matches/summary?mode=td')).status).toBe(200);
  expect((await read('matches/matches?mode=td')).status).toBe(404);
  expect((await api(agents + 'status', undefined, a.cookie)).status).toBe(401);
  expect((await api('admin/accounts', undefined, '', auth)).status).toBe(401);
  expect((await api('admin/agents', { id, revision: 1, action: 'permissions', scopes: ['releases.deploy'] }, '', bootstrap)).status).toBe(400);
  expect((await api('cli', { id, revision: 1, action: 'revoke' }, b.cookie)).status).toBe(404);
  await change(false, true);
  expect((await read('status')).status).toBe(403);
  await change(true, true);
  expect((await read('status')).status).toBe(403);
  expect((await read('rooms')).status).toBe(200);
  const audit = await (await api('admin/audit', undefined, '', bootstrap)).text();
  expect(audit).toContain(id);
  expect(audit).not.toMatch(/wr1_|@example|digest/);
  await api('account/logout', { everywhere: true }, a.cookie);
  expect((await read('me')).status).toBe(401);
});

it('expires outstanding codes, persists approved devices and enforces revocation and expiry', async () => {
  const a = await signup('devices@example.org');
  const pending = await device();
  clock += 600001;
  expect((await api(agents + 'token', { device: pending.device })).status).toBe(410);
  const first = await grant(a, ['rooms.read']);
  const second = await grant(a, ['rooms.read']);
  await app.close();
  await start();
  const me = (headers: object) => api(agents + 'me', undefined, '', headers);
  expect((await me(first.auth)).status).toBe(200);
  const edit = { id: first.id, revision: 1, action: 'permissions', scopes: [] };
  expect((await api('admin/agents', edit, '', bootstrap)).status).toBe(200);
  expect((await api('admin/agents', edit, '', bootstrap)).status).toBe(409);
  expect((await api(agents + 'rooms', undefined, '', first.auth)).status).toBe(403);
  expect((await api('cli', { id: first.id, revision: 2, action: 'revoke' }, a.cookie)).status).toBe(200);
  expect((await me(first.auth)).status).toBe(401);
  clock += 7 * 86400000;
  expect((await me(second.auth)).status).toBe(401);
});

it('limits hosts to creating new presets and prevents their credentials from accessing operations', async () => {
  const user = await signup('host-cli@example.org');
  await api('admin/accounts/' + user.id, { admin: false, can_host: true }, '', bootstrap, 'PATCH');
  const { auth } = await grant(user, ['presets.create']);
  const preset = { name: 'Host test', modOptions: { test: '1' } };
  expect((await api(agents + 'presets', preset, '', auth)).status).toBe(201);
  expect((await api(agents + 'presets', { ...preset, id: 'overwrite' }, '', auth)).status).toBe(400);
  expect((await api(agents + 'scale', { revision: 0, spare: 0 }, '', auth)).status).toBe(403);
  expect((await api(agents + 'status', undefined, '', auth)).status).toBe(403);
  await api('admin/accounts/' + user.id, { admin: true, can_host: false }, '', bootstrap, 'PATCH');
  expect((await api(agents + 'presets', preset, '', auth)).status).toBe(403);
  expect((await api(agents + 'status', undefined, '', auth)).status).toBe(403);
  expect((await api(agents + 'logout', {}, '', auth)).status).toBe(200);
  expect((await api(agents + 'me', undefined, '', auth)).status).toBe(401);
});

it('projects only permitted automation grants and checks the live approval pair again before dispatch',async()=>{
  const a=await signup('requester@example.org');
  const b=await signup('reviewer@example.org');
  const admin=(id:string,admin:boolean)=>api('admin/accounts/'+id,{admin,can_host:false},'',bootstrap,'PATCH');
  await admin(a.id,true);
  await admin(b.id,true);
  const scopes=['automation.manage','automation.request','automation.approve','releases.deploy','releases.rollback'];
  const first=await grant(a,[...scopes,'rooms.read']);
  const other=await grant(b,['automation.request','automation.approve']);
  const {Accounts}=await import('../src/security/accounts.js');
  const {accessList}=await import('../src/monitor/access.js');
  const db=new Accounts({file:path.join(dir,'accounts.sqlite'),send:async()=>{}},()=>clock);
  try {
    const projection=()=>accessList(db).find(g=>g.actor==='agent '+first.id);
    expect(projection()?.scopes.sort()).toEqual(scopes.sort());
    const allowed=async(action:string)=>await (await api('admin/automation/authorize',
      {actor:'agent '+first.id,reviewer:'agent '+other.id,action},'',bootstrap)).json();
    expect(await allowed('backup')).toEqual({ok:true});
    expect(await allowed('deploy')).toEqual({ok:false});
    await admin(a.id,false);
    expect(projection()).toBeUndefined();
    expect(await allowed('backup')).toEqual({ok:false});
  } finally {db.close();}
});
