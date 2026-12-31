import { Automation } from '../monitor/automation.js';
import { monitorApp } from '../monitor/http.js';
import { sampler } from '../monitor/sample.js';
import { MonitorStore } from '../monitor/store.js';

process.umask(0o077);
const store = new MonitorStore('/data/monitor.sqlite');
const automation=new Automation('/data/control');
const sample = sampler('/data');
async function tick() {
  try { store.record(await sample()); }
  catch { console.warn('[Monitor] Sample failed'); }
  try { automation.reconcile(); } catch { console.warn('[Monitor] Automation journal unavailable'); }
  setTimeout(tick,10000);
}
void tick();
monitorApp(store,undefined,automation).listen(18455,'127.0.0.1');
