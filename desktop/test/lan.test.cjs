const test = require('node:test');
const assert = require('node:assert/strict');
const {addresses, invite, parseInvite} = require('../lib/lan.cjs');
const {localArgs,replayArgs} = require('../lib/policy.cjs');
const catalog = {maps:['Map'],engine:'2026',game:'Game'};
const opts = {address:'192.168.1.12', map:'Map', side:'Cortex'};

test('LAN addresses return interface names with deduplicated private IPv4s', () => {
  const found = addresses({
    lo: [{ address: '127.0.0.1', internal: true }],
    'Wi-Fi': [
      { address: '192.168.1.42', internal: false },
      { address: '8.8.8.8', internal: false },
      { address: 'fe80::1', internal: false },
    ],
    eth0: [
      { address: '192.168.1.42', internal: false },
      { address: '10.0.0.5', internal: false },
    ],
  });
  assert.deepEqual(found, [
    { interfaceName: 'Wi-Fi', address: '192.168.1.42' },
    { interfaceName: 'eth0', address: '10.0.0.5' },
  ]);
  const code = invite({ ...opts, address: '192.168.1.42' }, catalog, found);
  assert.equal(parseInvite(code, catalog).address, '192.168.1.42');
});

test('LAN codes select private addresses and report exact content mismatch reasons', () => {
  const create = () => invite(opts,catalog,[opts.address]);
  const code = create();
  assert.notEqual(code,create());
  assert.equal(parseInvite(code,catalog).address, opts.address);
  for(const address of ['127.0.0.1', '8.8.8.8', '172.32.0.1', '10.2.3.999','localhost']) {
    assert.throws(()=>invite({...opts,address},catalog,[address]));
  }
  assert.throws(()=>parseInvite('WR1-abc',catalog));
  assert.throws(() => parseInvite(code, { ...catalog, maps: [] }), /missing map "Map"/);
  assert.throws(() => parseInvite(code, { ...catalog, engine: 'old' }), /engine mismatch.*2026.*old/);
  assert.throws(() => parseInvite(code, { ...catalog, game: 'Other' }), /game version mismatch.*Game.*Other/);
  assert.throws(
    () => parseInvite(code, { maps: [], engine: 'old', game: 'Other' }),
    err => err.message.includes('engine mismatch') && err.message.includes('game version mismatch') && err.message.includes('missing map'),
  );
});

test('replay and skirmish options never accept filesystem paths or extra flags', () => {
  assert.throws(()=>replayArgs('../test.sdfz'));
  assert.equal(replayArgs('a'.repeat(64))[0],'local-replay');
  for(const bad of [{mode:'--test'},{allies:-1},{enemies:5},{allies:1.5}]) {
    assert.throws(()=>localArgs({...opts,...bad}));
  }
  assert.deepEqual(localArgs({...opts,allies:2,enemies:3,mode:'standard'}).slice(-4),
    ['--allies','2','--enemies','3']);
});
