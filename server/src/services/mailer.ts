import { readFileSync,writeFileSync } from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';
import { createEmailProvider } from '../email/provider.js';
import { openQueue } from '../monitor/notifications.js';
import { deliver } from '../monitor/delivery.js';

process.umask(0o077);
const db=openQueue('/queue');
const {send}=createEmailProvider(JSON.parse(readFileSync('/config/mail.json','utf8')));
for(;;) {
  try {
    const targets=JSON.parse(readFileSync('/targets/targets.json','utf8'));
    if (!Number.isFinite(targets.at) || !targets.targets || Date.now()-targets.at>86400000) throw Error();
    await deliver(db,targets,send);
    writeFileSync('/queue/heartbeat',String(Date.now()),{mode:0o600});
  } catch { console.warn('[Mail] Delivery cycle unavailable'); }
  await wait(5000);
}
