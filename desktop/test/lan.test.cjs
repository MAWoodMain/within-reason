const test = require('node:test');
const assert = require('node:assert/strict');
const {invite, parseInvite} = require('../lib/lan.cjs');
const {localArgs,replayArgs} = require('../lib/policy.cjs');
const catalog = {maps:['Map'],engine:'2026',game:'Game'};
const opts = {address:'192.168.1.12', map:'Map', side:'Cortex'};

test('LAN codes select private addresses and require matching installed content', () => {
  const create = () => invite(opts,catalog,[opts.address]);
  const code = create();
  assert.notEqual(code,create());
  assert.equal(parseInvite(code,catalog).address, opts.address);
  for(const address of ['127.0.0.1', '8.8.8.8', '172.32.0.1', '10.2.3.999','localhost']) {
    assert.throws(()=>invite({...opts,address},catalog,[address]));
  }
  assert.throws(()=>parseInvite('WR1-abc',catalog));
  for (const mismatch of [{maps:[]},{engine:'old'},{game:'Other'}]) {
    assert.throws(()=>parseInvite(code,{...catalog,...mismatch}));
  }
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
