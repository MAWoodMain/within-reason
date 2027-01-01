// Slots are positional. Only the host adapter maps these numbers to services.
// Use local clocks for cooldowns. A new controller observes a full idle window.
export function scaler(host, now = Date.now) {
  const timers = Array.from({ length: host.count }, () => ({}));
  let report;
  function reconcile(pool, warming) {
    if (!pool?.policy) { report = undefined; return true; }
    const { maximum, policy, slots, revision } = pool;
    if (!Array.isArray(slots) || slots.length !== host.count ||
        !Number.isInteger(maximum) || maximum < 0 || (maximum === 0 && slots.some(s => s.enabled !== false)) || maximum > host.count) throw Error('Invalid pool');
    const time = now();
    const guard=host.guard;
    const scaling=warming || !guard || guard.allowed('scale');
    const busy = slots.filter(s => s.busy).length;
    const demand = busy + Math.max(policy.spare, pool.waiting);
    const target = warming ? host.count : Math.max(busy,
      policy.automatic ? Math.min(maximum, Math.max(policy.minimum, demand)) : maximum);
    const containers = host.inventory();
    const observed = containers.map((container, i) => {
      const slot = slots[i];
      const timer = timers[i];
      const running = container.state === 'running';
      if (!running || slot.busy || !slot.online || slot.fenced || timer.started !== container.started ||
          timer.finished !== slot.lastFinished) timer.idle = time;
      timer.started = container.started;
      timer.finished = slot.lastFinished;
      if (slot.online || slot.busy || !running) delete timer.stale;
      else timer.stale ??= time;
      if (timer.check && (slot.online || time>=timer.check)) {
        guard?.log('Slot '+(i+1),slot.online?'heartbeat restored':'heartbeat missing');
        delete timer.check;
      }
      return { ...slot, restarts:container.restarts, running, timer, slot: i + 1, state: container.state };
    });
    report = { slots: containers, target, message: warming ? 'Preparing all slots for release' : 'Monitoring demand' };
    const eligible = observed.filter(s => warming || s.enabled !== false || s.busy);
    const healthy = eligible.filter(s => s.busy || (s.running && s.online && !s.fenced && (warming || s.compatible)));
    const idle = eligible.filter(s => !s.busy);
    function fence(s, fenced) {
      return host.call('fence', { slot: s.slot, revision, fenced, lastFinished: s.lastFinished }).ok;
    }
    function act(s, action) {
      report.message = action + ' · slot ' + s.slot;
      const key='slot'+s.slot;
      const repair=['Restart','Replace'].includes(action);
      const rule=action==='Replace'?'replace':repair?'restart':'scale';
      if (guard && ((!warming || repair) && !guard.allowed(rule) || guard.policy().stopped ||
          !guard.due(key+(repair?'repair':action),repair?120000:30000,repair?3:20))) return false;
      if (!fence(s, true)) return false;
      if (guard?.policy().stopped) return false;
      s.timer.retry = time + 120000;
      guard?.start(key+(repair?'repair':action),report.message);
      try {
        host.change(s.slot, action);
        guard?.log(report.message,action==='Stop'?'stopped':'awaiting heartbeat');
        if (action!=='Stop') s.timer.check=time+60000;
      } catch (e) { guard?.log(report.message,'failed'); throw e; }
      return false;
    }
    // Always finish interrupted fences. Unraid may restart a dormant
    // container on boot. A fresh heartbeat is required before readmission.
    const returning = observed.find(s => !s.busy && s.fenced && s.running && s.online);
    if (returning) {
      fence(returning, false);
      return false;
    }
    const due = s => !(s.timer.retry > time);
    if (scaling && !warming) {
      const disabled = observed.find(s => s.enabled === false && !s.busy && s.running && s.online && !s.fenced && due(s));
      if (disabled) return act(disabled, 'Stop');
    }
    if (guard?.allowed('replace')) {
      const crash=idle.find(s=>s.restarts>=3 && (s.state==='restarting'||s.running&&!s.online) && due(s));
      if (crash) return act(crash,'Replace');
    }
    if (scaling && healthy.length < target) {
      const cold = idle.find(s => ['exited','created','missing'].includes(s.state) && due(s));
      if (cold) return act(cold, 'Start');
    }
    const stale = idle.find(s => s.running && time - s.timer.stale >= 45000 && due(s));
    if (stale && (!guard || guard.allowed('restart'))) {
      const replace=guard?.allowed('replace') && guard.recent('slot'+stale.slot+'repair').length>=2;
      return act(stale,replace?'Replace':'Restart');
    }
    if (healthy.length < target) {
      report.message = 'Waiting for worker heartbeat';
      return false;
    }
    if (scaling && !warming && healthy.length > target) {
      const excess = idle.reverse().find(s => s.running && s.online && !s.fenced && s.compatible &&
        time - s.timer.idle >= policy.idleMinutes * 60000);
      if (excess) {
        // A successful stop is intentional, so new demand may wake it immediately.
        const result = act(excess, 'Stop');
        delete excess.timer.retry;
        return result;
      }
      report.message = 'Waiting for idle timeout';
    }
    return true;
  }
  return { reconcile, report: () => report };
}
