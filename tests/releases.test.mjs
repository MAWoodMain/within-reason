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
