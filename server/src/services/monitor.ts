import { BackupControl } from '../recovery/control.js';
import { Feedback } from '../monitor/feedback.js';
import { Notifications } from '../monitor/notifications.js';
import { Automation } from '../monitor/automation.js';
import { monitorApp } from '../monitor/http.js';
import { sampler } from '../monitor/sample.js';
import { MonitorStore } from '../monitor/store.js';

process.umask(0o077);
const store = new MonitorStore('/data/monitor.sqlite');
const automation=new Automation('/data/control');
const notifications=new Notifications('/data/delivery',store);
const feedback=new Feedback('/data/feedback.sqlite',store,notifications);
const backups=process.env.WR_RECOVERY==='1'?new BackupControl():undefined;
const sample = sampler('/data');
async function tick() {
  try { store.record(await sample(),backups?.issue()); }
  catch { console.warn('[Monitor] Sample failed'); }
  let history;
  try { history=automation.view().history; } catch { console.warn('[Monitor] Automation journal unavailable'); }
  try { notifications.tick(history); } catch { console.warn('[Monitor] Notification cycle unavailable'); }
  try { feedback.tick(); } catch { console.warn('[Monitor] Development feedback unavailable'); }
  setTimeout(tick,10000);
}
void tick();
monitorApp(store,undefined,automation,notifications,feedback,backups).listen(18455,'127.0.0.1');
