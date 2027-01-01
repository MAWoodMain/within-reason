import { RecoveryWorker } from '../recovery/worker.js';
import { Vault } from '../recovery/vault.js';
import { setTimeout as wait } from 'node:timers/promises';

process.umask(0o077);
const worker=new RecoveryWorker(new Vault('/vault','/source'),'/status/status.json','/source/monitor/recovery-request.json');
for (;;) {
  await worker.tick();
  await wait(5000);
}
