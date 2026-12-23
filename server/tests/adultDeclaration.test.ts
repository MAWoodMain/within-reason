import type { PrivacyDocument, PlayerAccount } from '@within-reason/shared';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { expect, it } from 'vitest';
import { createServerApp } from '../src/index.js';
const { DatabaseSync } = process.getBuiltinModule('node:sqlite');

it('keeps operator and self declarations separate from versioned acknowledgements', async () => {
  const root = path.resolve('.test-sandbox');
  mkdirSync(root, { recursive: true });
  const dir = mkdtempSync(path.join(root, 'adult-declaration-'));
  const file = path.join(dir, 'accounts.sqlite');
  let now = Date.now();
  let code = '';
  const app = createServerApp({
    hostSecret: 'test-only', adminToken: 'test-admin', assetCacheDir: dir,
    archiveDir: path.join(dir, 'archive'), metricsDbPath: path.join(dir, 'metrics.sqlite'),
    now: () => now, accounts: { file, send: async mail => { code = mail.text.match(/^\d{6}$/m)![0]; } },
  });
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  const db = new DatabaseSync(file, { readOnly: true });
  const admin = 'admin/privacy';
  const confirm = admin + '/adult-confirmations';
  const declarations = () => db.prepare('SELECT account, source FROM adult_confirmations ORDER BY source').all();
  const api = (url: string, body?: object, cookie = '', method = body ? 'POST' : 'GET') =>
    fetch('http://127.0.0.1:' + (app.server.address() as AddressInfo).port + '/api/' + url, {
      method, headers: { 'Content-Type': 'application/json', cookie,
        ...(cookie === 'admin' ? { Authorization: 'Bearer test-admin' } : {}) },
      body: body && JSON.stringify(body),
    });
  async function register(email: string) {
    const challenge = await (await api('account/code', { email })).json() as { challenge: string };
    const verified = await api('account/verify', { ...challenge, code });
    return { ...await verified.json() as { registration: string }, name: 'Player' };
  }
  try {
    const old = await api('account/register', await register('old@example.com'));
    const first = (await old.json() as { account: PlayerAccount }).account.id;
    const cookie = old.headers.getSetCookie().find(c => c.startsWith('within_reason_account='))!.split(';')[0];
    expect((await api(confirm, { accountIds: [first] }, cookie)).ok).toBe(false);
    expect((await api(confirm, { accountIds: [first, 'missing'] }, 'admin')).status).toBe(409);
    expect(declarations()).toEqual([]);
    expect((await api(confirm, { accountIds: [] }, 'admin')).status).toBe(400);
    expect((await api(confirm, { accountIds: [first] }, 'admin')).status).toBe(200);
    const notice = { summary: 'Age policy', markdown: '# Adults', material: false, adultsOnly: true };
    const { version, digest } = await (await api(admin, { ...notice, latest: 0 }, 'admin')).json() as PrivacyDocument;
    const privacy = { version, digest };
    expect(await (await api('privacy', undefined, cookie)).json()).toMatchObject({ adultConfirmed: true, required: true });
    expect((await api('account/privacy', { accountId: first, ...privacy }, cookie)).status).toBe(200);
    const signup = await register('new@example.com');
    for (const adultConfirmed of [undefined, false, 'true']) {
      expect((await api('account/register', { ...signup, privacy: { ...privacy, adultConfirmed } })).status).toBe(400);
    }
    const created = await api('account/register', { ...signup, privacy: { ...privacy, adultConfirmed: true } });
    const second = (await created.json() as { account: PlayerAccount }).account.id;
    expect((await api(confirm, { accountIds: [first, second] }, 'admin')).ok).toBe(true);
    expect(declarations()).toEqual([{ account: first, source: 'operator' }, { account: second, source: 'self' }]);
    const next = await (await api(admin, { ...notice, latest: 1 }, 'admin')).json() as PrivacyDocument;
    expect(await (await api('privacy', undefined, cookie)).json()).toMatchObject({ adultConfirmed: true, required: true });
    expect((await api('account/privacy', { accountId: first, version: next.version, digest: next.digest }, cookie)).ok).toBe(true);
    now += 61_000;
    const deletion = await (await api('account/delete/code', { accountId: first }, cookie)).json() as { challenge: string };
    expect((await api('account', { ...deletion, accountId: first, code }, cookie, 'DELETE')).ok).toBe(true);
    expect(declarations()).toEqual([{ account: second, source: 'self' }]);
    expect(db.prepare('SELECT account FROM privacy_receipts').all()).toEqual([{ account: second }]);
  } finally {
    db.close();
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
