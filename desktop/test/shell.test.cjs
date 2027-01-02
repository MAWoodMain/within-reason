'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const fs = require('node:fs');
const { originOf, isTrustedPage, joinUri, joinTargetHost, joinMismatchMessage, localArgs } = require('../lib/policy.cjs');
const { desktopEntry } = require('../lib/protocol.cjs');
const { binaryPath, run } = require('../lib/launcher.cjs');

const server = 'https://example.org';
const uri = 'within-reason://join?server=https%3A%2F%2Fexample.org&room=1234abcd5678&token=' + 'a'.repeat(48);

test('Every mode has a dedicated settings profile or explicitly shares Regular', () => {
  const profiles = require('../../launcher/internal/launch/settings-profiles.json');
  const root = path.resolve(__dirname, '../../mutators');
  const modes = fs.readdirSync(root)
    .map(dir => path.join(root, dir, 'pack.json')).filter(file => fs.existsSync(file))
    .map(file => JSON.parse(fs.readFileSync(file, 'utf8'))).filter(pack => pack.kind === 'mode');
  // Keep shared profiles in sync with TestSettingsModes and the Desktop guide.
  const regular = profiles.filter(profile => !profile.pack);
  assert.deepEqual(regular.map(profile => profile.id), ['standard']);
  const dedicated = profiles.filter(profile => profile.pack).map(profile => profile.pack);
  assert.deepEqual([...dedicated, 'armsrace'].sort(), modes.map(pack => pack.id).sort());
  assert.equal(new Set(profiles.map(profile => profile.id)).size, profiles.length);
  for (const {id, label} of profiles) {
    assert.match(id, /^[a-z0-9]+$/);
    assert.ok(label.trim());
  }
});

test('a server selection is a canonical HTTPS origin or local development server', () => {
  assert.equal(originOf('https://Example.ORG:443/'), server);
  assert.equal(originOf('http://127.0.0.1:5100'), 'http://127.0.0.1:5100');
  for (const invalid of [null, 'http://example.org', 'file:///tmp', server + '/a/..', server + '?',
    'https://joe@example.org', 'https://example.org\\@other.invalid']) {
    assert.throws(() => originOf(invalid));
  }
  assert.ok(isTrustedPage(server + '/room/1234', server));
  for (const page of ['blob:' + server + '/x', server + '.other', server + ':8080', '', 'file:///']) {
    assert.equal(isTrustedPage(page, server), false);
  }
});

test('deep links require the selected origin and exact room and token fields', () => {
  assert.equal(joinUri(uri, server), uri);
  assert.equal(joinUri(uri, 'https://elsewhere.example'), null);
  assert.equal(joinTargetHost(uri), 'example.org');
  const mismatch = joinMismatchMessage(uri, 'https://elsewhere.example');
  assert.match(mismatch, /example\.org/);
  assert.match(mismatch, /elsewhere\.example/);
  const noServer = joinMismatchMessage(uri, '');
  assert.match(noServer, /example\.org/);
  for (const invalid of [undefined, 'join', uri + '#x', uri + '&token=x', uri + '&engine-bin=x',
    uri.replace('join?', 'other?'), uri.replace('1234', '../'), uri.slice(0, -1)]) {
    assert.equal(joinUri(invalid, server), null);
  }
});

function onlinePreload() {
  const captureListeners = [];
  const bubbleListeners = [];
  const sent = [];
  const exposed = {};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../lib/online.cjs'), 'utf8'), {
    require: () => ({
      ipcRenderer: { send: (...args) => sent.push(args) },
      contextBridge: { exposeInMainWorld: (name, api) => { exposed[name] = api; } },
    }),
    location: { origin: server },
    URL,
    window: { addEventListener: (type, fn, capture) => {
      if (type === 'click') (capture ? captureListeners : bubbleListeners).push(fn);
    } },
  });
  return {
    capture: event => captureListeners.forEach(fn => fn(event)),
    bubble: event => bubbleListeners.forEach(fn => fn(event)),
    sent,
    exposed,
  };
}

test('the guide intercepts trusted local and deep guide links before the panel opens', () => {
  const { capture, sent } = onlinePreload();
  const makeEvent = href => ({
    target: { closest: sel => sel === 'a[href]' ? { href } : null },
    isTrusted: true,
    preventDefault() { this.defaultPrevented = true; },
    stopImmediatePropagation() { this.stopped = true; },
  });
  capture({ ...makeEvent(server + '/#guide'), defaultPrevented: true });
  capture({ ...makeEvent(server + '/#guide'), isTrusted: false });
  for (const href of [uri, server + '/#history', server + '.example/#guide', server + '/room/abc#guide', server + '/#guide/../secret']) {
    capture(makeEvent(href));
  }
  assert.deepEqual(sent, []);
  const rootEvent = makeEvent(server + '/#guide');
  capture(rootEvent);
  assert.equal(rootEvent.defaultPrevented, true);
  assert.equal(rootEvent.stopped, true);
  const deepEvent = makeEvent(server + '/#guide/armadvsol');
  capture(deepEvent);
  assert.equal(deepEvent.defaultPrevented, true);
  assert.equal(deepEvent.stopped, true);
  assert.deepEqual(sent, [['desktop:guide', '#guide'], ['desktop:guide', '#guide/armadvsol']]);
});

test('isolated online preload exposes narrow open-updates action and click hook', () => {
  const { capture, sent, exposed } = onlinePreload();
  const makeTriggerEvent = (trusted = true) => ({
    target: { closest: sel => sel.includes('data-desktop-action') ? {} : null },
    isTrusted: trusted,
    preventDefault() { this.defaultPrevented = true; },
    stopImmediatePropagation() { this.stopped = true; },
  });
  capture(makeTriggerEvent(false));
  assert.deepEqual(sent, []);
  const ok = makeTriggerEvent(true);
  capture(ok);
  assert.equal(ok.defaultPrevented, true);
  assert.equal(ok.stopped, true);
  assert.equal(typeof exposed.withinReasonDesktop?.openUpdates, 'function');
  exposed.withinReasonDesktop.openUpdates();
  assert.deepEqual(sent, [['desktop:open-updates'], ['desktop:open-updates']]);
});

test('isolated online preload forwards only trusted, uncancelled lobby launch clicks', () => {
  const { bubble: listener, sent } = onlinePreload();
  const event = {
    target: { closest: () => ({ protocol: 'within-reason:', href: uri }) },
    isTrusted: true,
    preventDefault() { this.defaultPrevented = true; },
  };
  listener({ ...event, defaultPrevented: true });
  listener({ ...event, isTrusted: false });
  listener(event);
  assert.equal(event.defaultPrevented, true);
  assert.deepEqual(sent, [['desktop:join', uri]]);
});

test('native launches preserve argument boundaries and support both packaged platforms', () => {
  const map = 'Supreme Isthmus v1.0';
  assert.deepEqual(localArgs({ map, side: 'Armada' }), ['local-play','--map',map,'--side','Armada']);
  for (const input of [{ map, side: 'invalid' }, { map: '--help', side: 'Cortex' }, { map: '../x', side: 'Cortex' }]) {
    assert.throws(() => localArgs(input));
  }
  const name = path.join('resources', 'launcher', 'within-reason-launcher');
  assert.equal(binaryPath(true, 'resources', 'win32'), name + '.exe');
  assert.equal(binaryPath(true, 'resources', 'linux'), name);
});

test('Linux protocol entry quotes spaces and cannot inject desktop fields', () => {
  const target = '/opt/Within Reason.AppImage';
  assert.ok(desktopEntry(target).includes('Exec=/usr/bin/env "' + target + '" %u\n'));
  assert.ok(desktopEntry(target, true).includes('" --appimage-extract-and-run %u\n'));
  for (const suffix of ['=', '%U', '"', '\nExec=test']) assert.throws(() => desktopEntry(target + suffix));
});

test('launch protocol uses stdin, drains output and reports startup once', async () => {
  let count = 0;
  await run(process.execPath, ['-e', `
    if (process.argv.length > 1 || require('node:fs').readFileSync(0, 'utf8') !== 'private') process.exit(1);
    process.stdout.write('WR_STA');
    setTimeout(() => console.log('RTED\\nWR_STARTED'), 10);
  `], 'private', () => count++);
  assert.equal(count, 1);
  await assert.rejects(run(process.execPath, ['-e', 'console.error("private"); process.exit(1)']),
    err => !err.message.includes('private'));
});
