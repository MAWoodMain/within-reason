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
