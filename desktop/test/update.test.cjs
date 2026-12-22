'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { execFileSync } = require('node:child_process');
const { generateKeyPairSync } = require('node:crypto');
const { createUpdater, readManifest, publicKey } = require('../lib/update.cjs');

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-check-'));
  const app = Object.assign(new EventEmitter(), {
    getPath: () => root, getVersion: () => '1.0.1-beta.2', isPackaged: true,
    quit() { this.exited = true; },
  });
  t.after(() => {
    app.emit('before-quit');
    fs.rmSync(root, { recursive: true, force: true });
  });
  const key = generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' });
  const signer = (...args) => execFileSync(process.execPath,
    [path.join(__dirname, '../scripts/update-sign.cjs'), ...args],
    { input: key, encoding: 'utf8' }).trim();
  const config = { updateKey: signer('--public-key'), updateUrl: 'https://example.org/manifest' };
  const image = path.join(root, 'app.AppImage');
  const exe = path.join(root, 'app.exe');
  fs.writeFileSync(image, 'new');
  fs.writeFileSync(exe, 'windows');
  const signed = signer('1.0.1', exe, 'https://example.org/win', image, 'https://example.org/linux');
  fs.writeFileSync(image, 'old');
  let busy = false;
  const calls = [];
  const make = (options = {}) => createUpdater({
    app, platform: 'linux', image, config, busy: () => busy,
    fetcher: async url => {
      calls.push(url);
      return new Response(url === config.updateUrl ? signed : 'new');
    },
    ...options,
  });
  return { root, make, app, signed, config, image, calls, busy: value => { busy = value; } };
}

test('signed manifest selects the correct platform and refuses rollback or untrusted bytes', t => {
  const { signed, config } = fixture(t);
  const key = publicKey(config.updateKey);
  assert.equal(readManifest(signed, key, 'win32', '1.0.1-beta.12').url, 'https://example.org/win');
  assert.equal(readManifest(signed, key, 'linux', '1.0.1'), null);
  assert.equal(readManifest(signed, key, 'linux', '1.0.2-beta.1'), null);
  const forged = JSON.parse(signed);
  forged.payload = Buffer.from('{}').toString('base64');
  assert.throws(() => readManifest(JSON.stringify(forged), key, 'win32', '1.0.0'));
  assert.throws(() => readManifest(signed, generateKeyPairSync('ed25519').publicKey, 'win32', '1.0.0'));
});

test('disabled until opt-in, defers during games, then installs atomically and preserves old image', async t => {
  const f = fixture(t);
  const updater = f.make();
  updater.start();
  assert.equal(f.calls.length, 0);
  f.busy(true);
  assert.equal((await updater.enable(true)).phase, 'deferred');
  assert.equal(f.calls.length, 0);
  assert.equal(f.make().status().enabled, true);
  f.busy(false);
  assert.equal((await updater.check()).phase, 'ready');
  f.busy(true);
  assert.equal((await updater.install()).phase, 'ready');
  assert.equal(f.app.exited, undefined);
  f.busy(false);
  assert.equal((await updater.install()).phase, 'installing');
  assert.equal(f.app.exited, true);
  assert.equal(fs.readFileSync(f.image, 'utf8'), 'new');
  const backup = fs.readdirSync(f.root).find(name => name.includes('.previous-'));
  assert.equal(fs.readFileSync(path.join(f.root, backup), 'utf8'), 'old');
});

test('blocks invalid feeds, changed downloads and tampered cache files without touching the app', async t => {
  const f = fixture(t);
  assert.equal(f.make({ config: {} }).status().available, false);
  assert.equal(f.make({ config: { ...f.config, updateUrl: 'http://example.org' } }).status().available, false);
  for (const body of ['bad', 'truncated or oversized']) {
    const updater = f.make({ fetcher: async url => new Response(url === f.config.updateUrl ? f.signed : body) });
    assert.equal((await updater.check()).phase, 'error');
  }
  const clean = f.make();
  assert.equal((await clean.check()).phase, 'ready');
  const folder = path.join(f.root, 'desktop-updates');
  fs.writeFileSync(path.join(folder, fs.readdirSync(folder)[0]), 'bad');
  assert.equal((await clean.install()).phase, 'error');
  assert.equal(fs.readFileSync(f.image, 'utf8'), 'old');
  assert.equal(f.app.exited, undefined);
});

test('rejects a download redirect to HTTP and avoids duplicate automatic checks', async t => {
  const f = fixture(t);
  const updater = f.make({ fetcher: async () => Response.redirect('http://example.org/download') });
  assert.equal((await updater.check()).phase, 'error');
  const other = f.make();
  await other.enable(true);
  await other.enable(false);
  const resumed = f.make();
  resumed.start();
  assert.equal(resumed.status().enabled, false);
  assert.equal(f.calls.length, 2);
});
