import { governor } from './automation.mjs';
import { fork } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';
import { host, persist } from './host.mjs';
import { controller, initial } from './rollout.mjs';

const adapter = host();
const file = '/state/release.json';
const state = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : initial(adapter.initial());
if (adapter.split && !state.current.parts) {
  if (state.job) throw Error('Finish the pending release before migration');
  const current = adapter.initial();
  if (!current.parts || current.sha !== state.current.sha) throw Error('Incompatible baseline');
  state.current = current;
  // A pre-split image cannot run the new entry points.
  delete state.previous;
  delete state.candidate;
  state.revision++;
  persist(file, state);
}
// Keep sampling while the synchronous host adapter pulls images or the lobby is down.
function startCollector() {
  const child = fork(new URL("./collector.mjs", import.meta.url));
  child.once("exit", () => setTimeout(startCollector, 10000));
}
if (adapter.split) startCollector();
if (adapter.split) adapter.guard=governor();
const agent = controller(state, adapter, value => persist(file, value));
for (;;) {
  try { await agent.tick(); } catch { console.warn('Release controller waiting for host or lobby'); }
  await wait(5000);
}
