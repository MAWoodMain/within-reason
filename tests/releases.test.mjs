import test from 'node:test';
import assert from 'node:assert/strict';
import { controller, initial } from '../deploy/releases/rollout.mjs';

function fixture() {
  let build = 'old';
  const workers = ['running','idle','idle'].map((phase,i) => ({ phase, online: true, build, port: 10+i }));
  const state = initial({ sha: build });
  const changes = [];
  const host = {
    count: 3, locked: false, action: 'enable',
    discover: async () => ({ sha: 'new' }), ensure() {},
    call(op, report) {
      if (op === 'report') {
        const action = this.action;
        this.action = undefined;
        return { action, revision: report.revision };
      }
      if (op === 'lock') return { locked: this.locked = !this.waiting };
      if (op === 'unlock') this.locked = false;
      return { build, workers, capacity: { basePort: 10, maxPort: 12,
        inUse: workers.filter(w => w.phase !== 'idle').length } };
    },
    replace(service, image) {
      changes.push(service + '-' + image.sha);
      if (service === 'lobby') build = image.sha;
      else {
        const worker = workers[Number(service.slice(4))-1];
        assert.equal(worker.phase, 'idle');
        worker.build = image.sha;
      }
    },
    async ready(sha, port) {
      if (this.failure === (port || 'lobby') && sha === 'new') throw Error();
      return this.call('health');
    },
  };
  const tick = async (count = 1) => {
    for (let i = 0; i < count; i++) await controller(state, host, () => {}).tick();
  };
  return { state, host, changes, workers, tick };
}

test('defers waiting rooms, rolls one slot at a time and drains through controller restarts', async () => {
  const { host, changes, workers, state, tick } = fixture();
  host.waiting = true;
  await tick(3);
  assert.deepEqual(changes, []);
  host.waiting = false;
  await tick();
  assert.deepEqual(changes, ['lobby-new','slot2-new']);
  assert.equal(host.locked,false);
  await tick(3);
  assert.equal(changes.length,3);
  workers[0].phase = 'idle';
  await tick(2);
  assert.equal(state.previous.sha,'old');
  workers[1].phase = 'running';
  host.action = 'rollback';
  await tick(4);
  assert.equal(state.automatic,false);
  assert.equal(workers[1].build,'new');
  workers[1].phase = 'idle';
  await tick(2);
  assert.equal(state.current.sha,'old');
  assert.equal(state.job,undefined);
});

for (const failure of ['lobby',11,12]) test('recovers failed replacement ' + failure, async () => {
  const { host, state, workers, tick } = fixture();
  host.failure = failure;
  await tick(9);
  assert.equal(state.job,undefined);
  assert.equal(state.current.sha,'old');
  assert.equal(state.failed,'new');
  assert.equal(state.automatic,false);
  assert.equal(host.locked,false);
  assert.ok(workers.every(w => w.build === 'old'));
});

test('never replaces a stale or occupied slot', async () => {
  const { workers, changes, tick } = fixture();
  workers[1].online = false;
  await tick(3);
  workers.forEach(w => { w.online = true; w.phase = 'running'; });
  await tick(3);
  assert.deepEqual(changes,[]);
});

import { scaler } from '../deploy/releases/scaling.mjs';

function scalingFixture() {
  let time = 0;
  const slots = [1,2,3].map(() => ({ online: true, compatible: true, lastFinished: 0 }));
  const pool = { slots, maximum: 3, waiting: 0, revision: 1,
    policy: { automatic: true, minimum: 1, spare: 1, idleMinutes: 15 } };
  const changes = [];
  const host = {
    count: 3, inventory: () => slots.map(s => ({ state: s.state ?? 'running', started: 0 })),
    call(op, { slot, fenced }) {
      assert.equal(op,'fence');
      const worker = slots[slot - 1];
      if (worker.busy || this.race) throw Error('Lease changed');
      worker.fenced = fenced;
      return { ok: true };
    },
    change(slot, action) {
      const worker = slots[slot - 1];
      assert.ok(worker.fenced && !worker.busy);
      worker.online = action !== 'Stop';
      worker.state = worker.online ? 'running' : 'exited';
      changes.push([slot, action]);
    },
  };
  const engine = scaler(host, () => time);
  const tick = (elapsed = 0, warming = false) => {
    time += elapsed;
    return engine.reconcile(pool, warming);
  };
  tick();
  return { host, pool, slots, changes, tick };
}

test('retires excess slots after fifteen minutes and wakes a spare on demand', () => {
  const { tick, changes, slots } = scalingFixture();
  tick(899999);
  assert.deepEqual(changes, []);
  tick(1);
  tick();
  assert.deepEqual(changes, [[3,'Stop'],[2,'Stop']]);
  slots[0].busy = true;
  tick();
  assert.deepEqual(changes.at(-1), [2,'Start']);
  tick();
  assert.equal(slots[1].fenced, false);
  assert.equal(tick(0, true), false);
  assert.deepEqual(changes.at(-1), [3,'Start']);
  tick(0, true);
  assert.equal(tick(0, true), true);
});

test('rejects a racing lease and restarts only stale idle containers', () => {
  const { tick, changes, slots, host } = scalingFixture();
  host.race = true;
  assert.throws(() => tick(900000));
  assert.deepEqual(changes, []);
  host.race = false;
  slots[0].busy = true;
  slots[0].online = slots[1].online = false;
  tick();
  tick(45000);
  assert.deepEqual(changes, [[2,'Restart']]);
});

test('respects recent completions, fixed count, lowered limits and connected waiting rooms', () => {
  const { tick, changes, slots, pool } = scalingFixture();
  slots[2].lastFinished = 899999;
  tick(900000);
  assert.deepEqual(changes, [[2,'Stop']]);
  pool.waiting = 3;
  tick();
  assert.deepEqual(changes.at(-1), [2,'Start']);
  tick();
  pool.waiting = 0;
  pool.policy.automatic = false;
  tick(900000);
  assert.equal(changes.length,2);
  slots[0].busy = slots[2].busy = true;
  pool.maximum = 1;
  tick();
  assert.deepEqual(changes.at(-1), [2,'Stop']);
});

function splitFixture() {
  const f = fixture();
  const { host, state, changes } = f;
  host.split = true;
  state.current.parts = { core: 'a', frontend: 'b', replay: 'c' };
  host.next = { sha: 'site', parts: { ...state.current.parts, frontend: 'd' } };
  host.discover = async () => host.next;
  const replace = host.replace.bind(host);
  host.replace = (role, image) => {
    if (['frontend','replay'].includes(role)) changes.push(role + '-' + image.sha);
    else replace(role, image);
  };
  host.healthy = () => false;
  host.waitService = async (role, image) => {
    if (host.fail === role && image.sha === 'site') throw Error('Readiness failed');
  };
  return f;
}

test('frontend and replay releases and rollback leave the lobby and game slots alone', async () => {
  const { host, changes, state, tick } = splitFixture();
  host.waiting = true;
  await tick(2);
  assert.deepEqual(changes, ['frontend-site']);
  host.next = { sha: 'parser', parts: { ...host.next.parts, replay: 'e' } };
  host.action = 'check';
  await tick();
  assert.equal(state.current.sha, 'parser');
  host.action = 'rollback';
  await tick();
  assert.equal(state.current.sha, 'site');
  assert.deepEqual(changes, ['frontend-site','replay-parser','replay-site']);
  assert.equal(host.locked, false);
});

test('a failed independent service rolls back without taking the lobby lock', async () => {
  const { host, state, changes, tick } = splitFixture();
  host.fail = 'frontend';
  await tick(4);
  assert.equal(state.current.sha,'old');
  assert.equal(state.automatic,false);
  assert.deepEqual(changes,['frontend-site','frontend-old']);
});

test('after a frontend-only release use the physical lobby build for the next full release', async () => {
  const { host, state, changes, tick } = splitFixture();
  await tick(2);
  host.next = { sha: 'all', parts: { ...host.next.parts, core: 'z' } };
  host.action = 'check';
  await tick(2);
  assert.ok(changes.includes('lobby-all'));
  assert.equal(state.current.sha, 'all');
  assert.ok(!changes.includes('slot1-all'));
});

test('prewarms before locking, then promotes once without replacing busy slots', async () => {
  const {host,changes,workers,state,tick} = fixture();
  host.split = true;
  state.current.parts = {core:'a'};
  host.discover = async () => ({sha:'new',parts:{core:'b'},standby:true});
  const call = host.call.bind(host);
  host.call = (op,report) => ({...call(op,report),resilience:{blueGreen:true}});
  host.stage = async () => { assert.equal(host.locked,false); changes.push('warm'); return 'id'; };
  host.promote = (id,to) => { assert.equal(id,'id'); assert.ok(host.locked); host.replace('lobby',to); };
  host.healthy = () => true;
  host.waitService = async () => {};
  host.waiting = true;
  await tick(3);
  assert.deepEqual(changes,['warm']);
  host.waiting = false;
  await tick();
  assert.deepEqual(changes,['warm','lobby-new','slot2-new']);
  assert.equal(workers[0].build,'old');
});

test('Docker log classification discards arbitrary content and unknown lines',async()=>{
  const { classify } = await import('../deploy/releases/collector.mjs');
  assert.equal(classify('Error private input ECONNREFUSED 123'),'connection failed');
  assert.equal(classify('login code for someone'),undefined);
  assert.equal(classify('Worker progress write deferred'),'worker control delayed');
});

import { governor } from '../deploy/releases/automation.mjs';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
function guardFixture(t) {
  const dir=mkdtempSync(tmpdir()+'/guard-');
  t.after(()=>rmSync(dir,{recursive:true}));
  const init=()=>governor(dir,dir+'/journal');
  const policy=(proposals=[],stopped=false)=>writeFileSync(dir+'/state.json',JSON.stringify({stopped,
    rules:{scale:true,restart:true,replace:true,backup:true},proposals}));
  return {init,policy};
}
test('stop and missing rules block changes, claims and cooldowns survive restart',async t=>{
  const {init,policy}=guardFixture(t);
  const {host,tick,changes}=fixture();
  host.guard=init();
  await tick();
  assert.equal(host.guard.policy().stopped,true);
  const p={id:12,state:'approved',action:'backup',expires:Date.now()+30000};
  policy([p]);
  assert.ok(host.guard.claim(p));
  host.guard.start('backup','Retry');
  assert.equal(init().due('backup'),false);
  assert.equal(init().proposal(),undefined);
  policy([],true);
  await tick();
  assert.deepEqual(changes,[]);
});
test('crash replacement must fence an idle slot and cannot affect occupied games',t=>{
  const {init,policy}=guardFixture(t);
  const {host,slots,changes,tick}=scalingFixture();
  policy();
  host.guard=init();
  host.inventory=()=>slots.map((s,i)=>({state:i?'running':'restarting',restarts:i?0:5}));
  slots[0].busy=true;
  tick();
  assert.deepEqual(changes,[]);
  slots[0].busy=false;
  host.race=true;
  assert.throws(()=>tick(),/Lease changed/);
  assert.deepEqual(changes,[]);
  host.race=false;
  tick();
  assert.deepEqual(changes,[[1,'Replace']]);
});
test('stale release requests cannot start a deployment',async t=>{
  const {init,policy}=guardFixture(t);
  const {host,state,tick,changes}=fixture();
  host.action=undefined;
  host.guard=init();
  const call=host.call.bind(host);
  host.call=(op,arg)=>op==='authorize'?{ok:true}:call(op,arg);
  state.candidate={sha:'new'};
  policy([{id:1,action:'deploy',sha:'other',revision:1,state:'approved',expires:Date.now()+30000}]);
  await tick();
  assert.equal(state.job,undefined);
  assert.deepEqual(changes,[]);
});

test('scaling skips unforwarded slots except during release warmup', () => {
  const { slots, changes, tick } = scalingFixture();
  slots[0].enabled = false;
  slots[1].enabled = false;
  slots[2].state = 'exited';
  slots[2].online = false;
  tick(); tick(); tick();
  assert.deepEqual(changes, [[1, 'Stop'], [2, 'Stop'], [3, 'Start']]);
  tick(121000, true);
  tick(1, true);
  assert.deepEqual(changes.at(-1), [1, 'Start']);
});
