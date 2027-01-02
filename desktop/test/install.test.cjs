'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { install, managedPath, checkListing, verify } = require('../lib/install.cjs');

function fixture(t) {
  const folder = path.resolve(__dirname, '../../.test-sandbox');
  fs.mkdirSync(folder, {recursive:true});
  const root = fs.mkdtempSync(path.join(folder, 'managed-'));
  t.after(() => fs.rmSync(root, {recursive:true, force:true}));
  return root;
}

test('extract only relative paths from regular, link-free archives', () => {
  checkListing('Path = AI/Skirmish/BARb/stable/AIInfo.lua\nAttributes = A -rw-r--r--\n');
  checkListing('Path = AI\\Skirmish\\BARb\\stable\\AIInfo.lua\r\nAttributes = A\r\n');
  for (const entry of ['/tmp/foo', '..', 'x/../spring', 'x\\..\\spring.exe', 'C:foo', 'a:b', '\\\\server\\file',
    'link\nAttributes = A lrwxrwxrwx', 'foo\nHard Link = bar']) {
    assert.throws(() => checkListing('Path = ' + entry + '\n'));
  }
  assert.throws(() => checkListing(''));
});

test('pinned file checks reject changed content', async t => {
  const file = path.join(fixture(t), 'archive');
  fs.writeFileSync(file, 'abc');
  const hash = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
  await verify(file, hash);
  fs.appendFileSync(file, '!');
  await assert.rejects(verify(file, hash), /verification failed/);
});

test('missing or tampered activation markers cannot select outside data', t => {
  const root = fixture(t);
  assert.equal(managedPath(root), null);
  fs.writeFileSync(path.join(root, 'within-reason-library.json'), '{}');
  for (const name of ['.', '../', 'build-b', root]) {
    fs.writeFileSync(path.join(root, 'active'), name);
    assert.equal(managedPath(root), null);
  }
});

test('cancelled or interrupted repair leaves previous installation selected', async t => {
  const root = fixture(t);
  const slot = path.join(root, 'build-b');
  fs.mkdirSync(slot);
  fs.writeFileSync(path.join(slot, 'within-reason-library.json'), '{}');
  fs.writeFileSync(path.join(root, 'active'), 'build-b');
  const options = {root, sevenZip: process.execPath};
  await assert.rejects(install({...options, signal:AbortSignal.abort()}), {name:'AbortError'});
  assert.equal(managedPath(root), slot);
  t.mock.method(globalThis, 'fetch', async () => { throw Error('Disconnected'); });
  t.mock.method(fs.promises, 'statfs', async () => ({bavail: 8 * 1024 ** 3, bsize:1}));
  const events = [];
  await assert.rejects(install({...options, progress: event => events.push(event)}), /Disconnected/);
  assert.ok(events.length >= 1);
  assert.equal(events[0].phase, 'downloading-engine');
  assert.equal(events[0].step, 1);
  assert.equal(events[0].totalSteps, 5);
  assert.equal(events[0].percent, 0);
  assert.match(events[0].message, /Downloading Recoil/);
  assert.equal(managedPath(root), slot);
  assert.equal(fs.existsSync(path.join(root, 'build-a')), false);
});
