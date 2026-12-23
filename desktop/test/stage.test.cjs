'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { generateKeyPairSync, sign, createHash } = require('node:crypto');
const { stage, latest } = require('../scripts/stage-approved.cjs');
const { FORMAT } = require('../lib/update.cjs');

test('server picks the highest numbered Desktop release independently of publication order', () => {
  assert.equal(latest([]), undefined);
  assert.equal(latest(['v2', 'desktop-0.2.0-beta.100', 'desktop-0.2.0-beta.99',
    'desktop-0.2.0-beta.101/bad']), 'desktop-0.2.0-beta.100');
});

test('server only stages the signed pair for the approved version and channel', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-staging-'));
  t.after(() => fs.rmSync(root, { recursive:true, force:true }));
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const key = publicKey.export({type:'spki',format:'der'}).toString('base64');
  const origin = 'https://play.example.com';
  const version = '0.2.0-beta.100';
  const files = {};
  const data = {};
  for (const [platform, suffix] of [['win32-x64','win-x64.exe'], ['linux-x64','linux-x86_64.AppImage']]) {
    const name = 'Within-Reason-' + version + '-' + suffix;
    data[name] = Buffer.from(platform);
    files[platform] = { url: origin + '/desktop/' + name, size:data[name].length,
      sha256:createHash('sha256').update(data[name]).digest('hex') };
  }
  function manifest(expires) {
    const bytes = Buffer.from(JSON.stringify({ format: FORMAT, files, expires, version }));
    data['update.json'] = JSON.stringify({ payload:bytes.toString('base64'),
      signature:sign(null, bytes, privateKey).toString('base64') });
  }
  const run = (name, overrides = {}) => stage({ version, origin, key, dir:path.join(root, name),
    download: (file, dest) => fs.writeFileSync(dest, data[file]), ...overrides });
  manifest(Date.now()+60000);
  await run('good');
  assert.deepEqual(fs.readdirSync(path.join(root,'good')).sort(),Object.keys(data).sort());
  await assert.rejects(run('mismatch', {version:'0.2.0-beta.101'}), /Wrong release/);
  await assert.rejects(run('wrong', {origin:'https://other.example.com'}), /Wrong release/);
  await assert.rejects(run('bootstrap', {version:'0.2.0-beta.96'}), /bootstrap/);
  data['Within-Reason-' + version + '-win-x64.exe'] = Buffer.from('tampered!');
  await assert.rejects(run('bad'), /Installer mismatch/);
  manifest(Date.now()-1);
  await assert.rejects(run('expired'), /expired/);
  data['update.json'] = JSON.stringify({ payload:'YQ==', signature:'YQ==' });
  await assert.rejects(run('tampered'), /Invalid signature/);
});
