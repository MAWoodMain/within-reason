'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { embeddedHelper, checkHelper, clientInfo } = require('../scripts/check-helper.cjs');

const current = { version: '0.5.0', capabilities: ['pier-map', 'lasttoll-maps', 'mode-profiles-v2'] };
const record = data => Buffer.from('binary\0WR_CLIENT_INFO_V1=' + JSON.stringify(data) + '=END_WR_CLIENT_INFO\0');
const bytes = record(current);

test('native packages must contain the exact tested helper with matching CLI and static metadata', () => {
  const native = { unpacked: bytes, run: () => current };
  assert.deepEqual(checkHelper(bytes, {native}).missing, []);
  assert.throws(() => checkHelper(bytes, {native: {...native, unpacked: Buffer.concat([bytes, bytes])}}), /tested launcher/);
  assert.throws(() => checkHelper(bytes, {native: {...native, run: () => ({...current, version: '0.4.0'})}}), /disagrees/);
  assert.throws(() => clientInfo(Buffer.concat([bytes, bytes])), /ambiguous/);
  assert.throws(() => clientInfo(record({version: '0.5.0', capabilities: ['bad\nid']})), /Invalid/);
});

test('check each map minimum numerically and require both map and independent profile capabilities', () => {
  const old = record({...current, version: '0.4.9'});
  assert.throws(() => checkHelper(old), /lasttoll-maps/);
  const next = record({...current, version: '0.10.0'});
  assert.deepEqual(checkHelper(next, {reuse:true}).missing, []);
  for (const id of current.capabilities) {
    const partial = record({...current, capabilities: current.capabilities.filter(other => other !== id)});
    assert.throws(() => checkHelper(partial), new RegExp(id));
    const {missing} = checkHelper(partial, {reuse:true});
    assert.equal(missing.length, 1);
    assert.ok(missing[0].startsWith(id));
  }
});

test('legacy signed helpers stay available on reuse but cannot pass a new release check', () => {
  const old = Buffer.from('binary\0within-reason-launcher/0.4.0\0');
  const result = checkHelper(old, {reuse:true});
  assert.equal(result.info.version, '0.4.0');
  assert.ok(result.info.legacy);
  assert.ok(result.missing.some(item => item.includes('lasttoll-maps')));
  assert.throws(() => checkHelper(old), /outdated/);
});

test('read only the target helper in AppImage or nested NSIS and clean up temporary data', () => {
  const calls = [];
  function extract(file, type, member) {
    calls.push([type, member]);
    if (type === 'Nsis') return Buffer.from('nested');
    if (type === '7z') assert.equal(fs.readFileSync(file, 'utf8'), 'nested');
    return bytes;
  }
  assert.equal(embeddedHelper('app', 'linux', extract), bytes);
  assert.equal(embeddedHelper('exe', 'win32', extract), bytes);
  assert.deepEqual(calls, [
    ['SquashFS', path.join('resources', 'launcher', 'within-reason-launcher')],
    ['Nsis', path.join('$PLUGINSDIR', 'app-64.7z')],
    ['7z', path.join('resources', 'launcher', 'within-reason-launcher.exe')],
  ]);
  let temp;
  assert.throws(() => embeddedHelper('exe', 'win32', (file, type) => {
    if (type === 'Nsis') return Buffer.from('nested');
    temp = path.dirname(file);
    throw Error('Extraction failed');
  }), /Extraction failed/);
  assert.equal(fs.existsSync(temp), false);
});
