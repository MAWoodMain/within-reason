import { deployServices, plan } from './services.mjs';
import { scaler } from './scaling.mjs';

// Persist intent before touching Docker. Reconcile from observed builds on
// restart. Never replay a worker replacement from the journal alone.
export function initial(current) {
  return { current, automatic: false, revision: 1, history: [], message: 'Ready' };
}

export function controller(s, host, save) {
  const pool = scaler(host);
  const guard=host.guard;
  let unhealthySince;
  async function maintenance(request) {
    if (!guard || s.job || request.action) return false;
    const proposal=guard.proposal();
    if (proposal) {
      if (!guard.claim(proposal)) return true;
      const label='Request #'+proposal.id;
      try {
        if (!host.call('authorize',proposal).ok || guard.policy().stopped || Date.now()>=proposal.expires)
          throw Error('Authorisation expired');
        if (proposal.action==='deploy' || proposal.action==='rollback') {
          const target=proposal.action==='deploy'?s.candidate:s.previous;
          if (proposal.revision!==s.revision || !target || target.sha!==proposal.sha) throw Error('Stale target');
          await command(proposal.action);
          guard.log(label,'queued '+target.sha.slice(0,10));
          return true;
        }
        if (proposal.action==='lobby') {
          if (!request.resilience?.persistRooms || !guard.due('lobby',600000,2) ||
              !host.call('lock').locked) throw Error('Lobby busy');
          try {
            if (guard.policy().stopped || Date.now()>=proposal.expires) throw Error('Cancelled');
            guard.start('lobby','Lobby restart');
            host.restartLobby();
            await host.ready((s.lobby??s.current).sha);
          } finally { host.call('unlock'); }
        } else {
          if (!guard.due('backup')) throw Error('Cooldown');
          guard.start('backup','Backup');
          if (!host.call('backup').verified) throw Error('Invalid backup');
        }
        guard.log(label,'verified');
      } catch { guard.log(label,'failed or precondition changed'); }
      return true;
    }
    if (request.backupFailed && request.resilience?.hours && guard.allowed('backup') && guard.due('backup')) {
      guard.start('backup','Backup retry');
      try { guard.log('Backup retry',host.call('backup').verified?'verified':'invalid'); }
      catch { guard.log('Backup retry','failed'); }
      return true;
    }
    // Only an unhealthy component actually running the newly installed revision
    // can trigger a post-release rollback. Never infer failure from a missing feed.
    const bad=s.previous && Date.now()-s.deployedAt<300000 && guard.allowed('rollback') &&
      host.serviceStatus()?.some(row=>row.sha===s.current.sha && row.state==='unhealthy');
    if (!bad) unhealthySince=undefined;
    else if (Date.now()-(unhealthySince??=Date.now())>=60000 && guard.due('rollback',3600000,1)) {
      guard.start('rollback','Rollback '+s.current.sha.slice(0,10));
      s.failed=s.current.sha;
      unhealthySince=undefined;
      begin(s.previous,true);
      return true;
    }
    return false;
  }
  function commit(message, audit = true) {
    if (message === s.message && !audit) return;
    s.message = message;
    if (audit) guard?.log('Release',message);
    if (audit) s.history = [new Date().toISOString() + ' · ' + message, ...s.history].slice(0, 10);
    s.revision++;
    save(s);
  }
  function status() {
    return {
      services: host.serviceStatus?.(), pool: pool.report(), revision: s.revision, automatic: s.automatic, current: s.current.sha,
      candidate: s.candidate?.sha, previous: s.job?.rollback ? undefined :
        (s.job?.swapped ? s.job.from.sha : s.previous?.sha),
      target: s.job?.to.sha, history: s.history, message: s.message, checked: s.checked,
    };
  }
  function begin(to, rollback) {
    const deployment = host.split ? plan(s.current, to) : { full: true };
    s.job = { from: s.current, to, rollback, ...deployment };
    delete s.candidate;
    if (rollback) s.automatic = false;
    commit((rollback ? 'Rollback requested · ' : 'Update requested · ') + to.sha.slice(0, 10));
  }
  async function command(action) {
    if (action === 'enable' || action === 'pause') {
      s.automatic = action === 'enable';
      s.next = 0;
      commit(s.automatic ? 'Automatic updates enabled' : 'Automatic updates paused');
    } else if (action === 'rollback' && status().previous && (!s.job || s.job.swapped)) {
      begin(s.job?.from ?? s.previous, true);
    } else if (action === 'deploy' && s.candidate && !s.job) {
      begin(s.candidate, false);
    } else if (!s.job && (action === 'check' || (!action && Date.now() >= (s.next ?? 0)))) {
      s.next = Date.now() + 600000;
      delete s.candidate;
      let release;
      try { release = await host.discover(); } catch {
        commit('Master, CI or image unavailable · retry in 10 minutes', !!action);
        return;
      }
      if (host.split && !release.parts) return commit('Image missing service fingerprints', !!action);
      s.checked = Date.now();
      if (release.sha !== s.current.sha) s.candidate = release;
      if (s.candidate && s.automatic && !guard?.policy().stopped && release.sha !== s.failed) begin(release, false);
      else commit(!s.candidate ? 'Up to date' : release.sha === s.failed ?
        'Failed release held for manual retry' : 'Update available', !!action || !!s.candidate);
      save(s);
    } else if (action) commit('Action unavailable');
  }

  function consistent(h) {
    return h.capacity.maxPort - h.capacity.basePort + 1 === host.count &&
      h.workers.filter(w => w.phase !== 'idle').length === h.capacity.inUse;
  }
  async function replaceIdle(h, port, job) {
    // The running lobby only admits its own build. An incompatible idle
    // worker cannot acquire a new lease between this probe and Compose.
    const slot = port - h.capacity.basePort + 1;
    const w = h.workers.find(worker => worker.port === port);
    const repair = job.repair === port;
    if (slot < 1 || slot > host.count || !Number.isInteger(slot) || h.build !== job.to.sha ||
        !consistent(h) || (w && w.phase !== 'idle') || w?.build === h.build ||
        (!repair && !w?.online)) throw Error('Unsafe slot');
    if (guard?.policy().stopped && !job.swapping && !job.restore) return;
    job.replacing = port;
    commit('Replacing idle slot ' + slot);
    host.replace('slot' + slot, job.to);
    await host.ready(job.to.sha, port);
    delete job.replacing;
    if (repair) delete job.repair;
    save(s);
  }
  async function step(job) {
    if (job.halted) return;
    await deployServices(job, host, commit);
    if (job.services?.length) return;
    if (job.full === false) {
      if (!job.restore) s.previous = job.from;
      s.deployedAt=job.rollback?0:Date.now();
      s.lobby ??= s.current;
      s.current = job.to;
      delete s.job;
      commit((job.rollback ? 'Rolled back to ' : 'Deployed ') + job.to.sha.slice(0, 10) + ' · lobby unchanged');
      return;
    }
    if (!job.swapping && !job.swapped) {
      const h = host.call('health');
      if (h.build !== (s.lobby ?? job.from).sha || !consistent(h) ||
          (!job.repair && (h.workers.length !== host.count || h.workers.some(w => !w.online))) ||
          (!job.rollback && !h.workers.some(w => w.phase === 'idle'))) {
        return commit('Waiting for healthy workers and a free slot', false);
      }
      host.ensure(job.to);
      host.ensure(job.from);
      if (!job.staged && job.to.standby && host.split && s.policy?.blueGreen !== false && !job.restore) {
        commit('Prewarming lobby');
        try { job.staged = await host.stage(job.to); }
        catch {
          // Previously updated services must also be rolled back.
          job.changing = 'standby';
          throw Error('Preflight failed');
        }
        commit('Standby ready');
      }
      if (guard?.policy().stopped && !job.restore) return;
      if (!host.call('lock').locked) return commit('Waiting for lobby activity to finish', false);
      job.swapping = true;
      commit('Switching lobby to ' + job.to.sha.slice(0, 10));
      if (!job.staged) host.replace('lobby', job.to);
    }
    if (job.swapping) {
      if (job.staged) host.promote(job.staged,job.to);
      let h;
      try { h = await host.ready(job.to.sha); } catch (error) {
        if (!job.restore) throw error;
        host.replace('lobby', job.to);
        h = await host.ready(job.to.sha);
      }
      if (!consistent(h)) throw Error('Reservation mismatch');
      s.current = job.to;
      delete s.lobby;
      if (job.repair && !h.workers.some(w => w.port === job.repair && w.build === h.build)) {
        await replaceIdle(h, job.repair, job);
      } else if (!h.workers.some(w => w.online && w.build === h.build)) {
        const idle = h.workers.find(w => w.online && w.phase === 'idle');
        if (idle) await replaceIdle(h, idle.port, job);
        else if (!job.rollback) throw Error('No canary');
      }
      host.call('unlock');
      job.swapping = false;
      job.swapped = true;
      commit('Lobby ready · draining previous workers');
      return;
    }
    const h = host.call('health');
    if (h.build !== job.to.sha || !consistent(h)) return commit('Waiting for consistent reservations', false);
    const idle = h.workers.find(w => w.online && w.build !== h.build && w.phase === 'idle');
    if (idle) return await replaceIdle(h, idle.port, job);
    if (h.workers.length !== host.count || h.workers.some(w => !w.online || w.build !== h.build)) {
      return commit('Waiting for remaining games or worker heartbeats', false);
    }
    if (!job.restore) s.previous = job.from;
    s.deployedAt=job.rollback?0:Date.now();
    delete s.job;
    commit((job.rollback ? 'Rolled back to ' : 'Deployed ') + h.build.slice(0, 10));
  }
  async function tick() {
    if (!s.job?.swapping) {
      if (!s.job && (!guard || guard.allowed('services'))) host.recover?.(s.policy,guard);
      const request = host.call('report', status());
      if (JSON.stringify(s.policy)!==JSON.stringify(request.resilience)) {
        s.policy = request.resilience;
        save(s);
      }
      if (guard?.policy().stopped && !s.job?.restore) {
        if (request.action) commit('Automation stopped · command declined');
        return;
      }
      if (await maintenance(request)) return;
      const started = Date.now();
      await command(request.revision === s.revision ? request.action : undefined);
      // Never act on a snapshot taken before a potentially slow image pull.
      if (Date.now() - started > 5000) return;
      if (!s.job?.swapped && !s.job?.restore && !s.job?.halted) {
        if (!pool.reconcile(request.pool, !!s.job?.full) && s.job?.full !== false) return;
      }
    }
    const job = s.job;
    if (!job) return;
    if (guard?.policy().stopped && !job.swapping && !job.restore) return;
    try { await step(job); } catch {
      if (!job.swapping && !job.replacing && !job.changing) {
        return commit('Waiting for lobby or pinned images', false);
      }
      s.automatic = false;
      if (job.rollback) {
        job.halted = true;
        job.swapping = false;
        commit('Rollback failed · inspect host before retrying');
        return;
      }
      s.failed = job.to.sha;
      // Before admission opens the original fence protects the restore.
      // A later slot failure must acquire a fresh fence on the new lobby.
      const services = host.split ? plan(job.to, job.from).services : [];
      s.job = { rollback: true, restore: true, from: job.to, to: job.from,
        full: !job.changing, services,
        repair: job.replacing, swapping: job.swapping };
      commit('Health check failed · restoring ' + job.from.sha.slice(0, 10));
      if (job.swapping) host.replace('lobby', job.from);
    }
  }
  return { tick, status };
}
