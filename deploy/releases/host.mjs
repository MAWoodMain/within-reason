import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, renameSync, unlinkSync } from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';

const repo = 'ghcr.io/mawoodmain/within-reason';
const probe = readFileSync(new URL('./probe.mjs', import.meta.url), 'utf8');
const stackFile = '/state/stack.json';
export function persist(file, value) {
  writeFileSync(file + '.tmp', JSON.stringify(value), { mode: 0o600, flush: true });
  renameSync(file + '.tmp', file);
}
function docker(args, input, timeout = 15000) {
  return execFileSync('docker', args, { encoding: 'utf8', timeout, input, stdio: ['pipe','pipe','pipe'] }).trim();
}
async function github(path) {
  const res = await fetch('https://api.github.com/repos/MAWoodMain/within-reason/' + path, {
    headers: { 'User-Agent': 'within-reason-releases' }, signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw Error('Registry check unavailable');
  return res.json();
}

export function identify(ref) {
  const [image] = JSON.parse(docker(['image','inspect',ref]));
  const sha = image.Config.Env.find(v => v.startsWith('GIT_SHA='))?.slice(8);
  const digest = image.RepoDigests.find(v => v.startsWith(repo + '@sha256:'));
  if (!/^[a-f0-9]{40}$/.test(sha) || !digest || image.Config.Labels?.['wr.rollout'] !== '1') {
    throw Error('Unsupported release');
  }
  const labels = image.Config.Labels;
  const parts = Object.fromEntries(['core','replay','frontend'].map(k => [k, labels['wr.' + k]]));
  if (labels['wr.services'] === '1' && Object.values(parts).every(v => /^[a-f0-9]{64}$/.test(v))) {
    return { sha, digest, parts, standby: labels['wr.standby'] === '1' };
  }
  return { sha, digest };
}

export async function discover() {
  const { object: { sha } } = await github('git/ref/heads/master');
  if (!/^[a-f0-9]{40}$/.test(sha)) throw Error('Invalid master');
  const runs = await github('actions/workflows/ci.yml/runs?branch=master&event=push&head_sha=' + sha);
  if (runs.workflow_runs[0]?.conclusion !== 'success' || runs.workflow_runs[0].head_sha !== sha) {
    throw Error('CI not green');
  }
  const ref = repo + ':sha-' + sha.slice(0, 7);
  docker(['pull',ref], undefined, 300000);
  const release = identify(ref);
  if (release.sha !== sha) throw Error('Image mismatch');
  return release;
}

export function host() {
  const stack = JSON.parse(readFileSync(stackFile, 'utf8'));
  const lobby = stack.services.lobby.container_name;
  const count = Object.keys(stack.services).filter(k => /^slot\d+$/.test(k)).length;
  if (!count || !lobby || !stack.name) throw Error('Invalid stack');
  for (let i = 1; i <= count; i++) {
    if (Number(stack.services['slot' + i].environment.WR_GAME_SLOT) !== i) throw Error('Invalid slot');
  }
  const split = !!stack.services.gateway;
  const roles = ['gateway', 'frontend', 'replay', 'lobby'];
  if (split && roles.some(k => !stack.services[k]?.container_name)) throw Error('Incomplete services');
  function inspect(role) {
    if (!roles.includes(role)) throw Error('Unknown service');
    const format = '{{.State.Health.Status}} {{.Image}} {{index .Config.Labels "org.opencontainers.image.revision"}}';
    const [state, image, sha] = docker(['inspect','--type','container','--format',format,
      stack.services[role].container_name]).split(' ');
    return { state, image, sha: /^[a-f0-9]{40}$/.test(sha) ? sha : undefined };
  }
  function healthy(role, release) {
    try {
      const row = inspect(role);
      return row.state === 'healthy' && row.sha === release.sha &&
        row.image === docker(['image','inspect','--format','{{.Id}}',release.digest]);
    } catch { return false; }
  }
  let serviceTime = 0;
  let services;
  function serviceStatus() {
    if (!split) return;
    if (Date.now() - serviceTime > 15000) {
      services = roles.map(role => {
        try {
          const { state, sha } = inspect(role);
          return { role, state, sha };
        } catch { return { role, state: 'unavailable' }; }
      });
      serviceTime = Date.now();
    }
    return services;
  }
  const names = Array.from({ length: count }, (_, i) => stack.services['slot' + (i + 1)].container_name);
  if (names.some(name => !/^[a-zA-Z0-9][a-zA-Z0-9_.-]+$/.test(name)) || new Set(names).size !== count) {
    throw Error('Explicit worker names required');
  }
  let sampled = 0;
  let stats = new Map();
  function inventory() {
    // Request only lifecycle and revision fields, never the environment.
    const format = '{{json .Name}} {{.State.Status}} {{.State.StartedAt}} {{index .Config.Labels "org.opencontainers.image.revision"}} {{.RestartCount}}';
    const existing = new Set(docker(['ps','-a','--format','{{.Names}}']).split('\n'));
    const present = names.filter(name => existing.has(name));
    const rows = new Map();
    if (present.length) {
      for (const line of docker(['inspect','--type','container','--format',format,...present]).split('\n')) {
        const [name, state, started, build, restarts] = line.split(' ');
        rows.set(JSON.parse(name).slice(1), { state, started: Date.parse(started), restarts:Number(restarts), build });
      }
    }
    if (Date.now() - sampled > 30000) {
      const running = names.filter(name => rows.get(name)?.state === 'running');
      sampled = Date.now();
      stats = new Map();
      if (running.length) {
        try {
          const output = docker(['stats','--no-stream','--format','{{json .}}',...running]);
          for (const line of output.split('\n')) {
            const row = JSON.parse(line);
            stats.set(row.Name, { cpu: row.CPUPerc, memory: row.MemUsage.split(' / ')[0] });
          }
        } catch { /* Resource samples must never block admission recovery. */ }
      }
    }
    return names.map((name, index) => {
      const row = rows.get(name) ?? { state: 'missing', started: 0, build: '' };
      return { slot: index + 1, ...row, ...(row.state === 'running' && stats.get(name)) };
    });
  }
  function change(slot, action) {
    const name = names[slot - 1];
    if (!name) throw Error('Invalid slot');
    if (action === 'Replace') {
      docker(['compose','-p',stack.name,'-f',stackFile,'up','-d','--no-deps','--pull','never',
        '--force-recreate','slot'+slot],undefined,90000);
    } else if (action === 'Start') {
      docker(['compose','-p',stack.name,'-f',stackFile,'up','-d','--no-deps','--pull','never',
        '--no-recreate','slot' + slot], undefined, 90000);
    } else if (action === 'Stop' || action === 'Restart') {
      docker([action.toLowerCase(),'--time','30',name], undefined, 60000);
    } else throw Error('Invalid lifecycle action');
    sampled = 0;
  }
  function call(operation, report) {
    return JSON.parse(docker(['exec','-i',lobby,'node','--input-type=module','-e',probe],
      JSON.stringify({ operation, report })));
  }
  // A Compose one-off avoids reconciling or stopping the active service.
  // Use container IDs through promotion so a resumed journal can distinguish
  // the two processes even after the stable Unraid name has changed hands.
  const warm = lobby + '-standby';
  const idOf = name => docker(['ps','-aq','--no-trunc','--filter','name=^/'+name+'$']);
  const removeLobby = id => {
    if (!id || !/^[a-f0-9]{64}$/.test(id)) throw Error('Missing lobby');
    docker(['stop','-t','30',id],undefined,45000);
    docker(['rm',id]);
  };
  const failures = new Map();
  return {
    async stage(release) {
      const file = '/state/standby.json';
      const config = structuredClone(stack);
      config.services.lobby.image = release.digest;
      const existing = idOf(warm);
      if (existing) {
        const owner = docker(['inspect','-f','{{index .Config.Labels "wr.standby.owner"}}',existing]);
        if (owner !== stack.name) throw Error('Occupied standby name');
        removeLobby(existing);
      }
      persist(file, config);
      let id;
      try { id = docker(['compose','-p',stack.name,'-f',file,'run','-d','--no-deps','--pull','never',
        '--name',warm,'--label','wr.standby.owner='+stack.name,'-e','WR_STANDBY=1','lobby'],undefined,60000); } finally { unlinkSync(file); }
      if (!id || id !== idOf(warm)) throw Error('Invalid candidate');
      for (let i=0;i<40;i++) {
        await wait(500);
        try { docker(['exec',id,'test','-f','/tmp/wr-ready']); return id; } catch {}
      }
      removeLobby(id);
      throw Error('Standby unavailable');
    },
    promote(id,release) {
      const old = idOf(lobby);
      if (old !== id) {
        if (!id || idOf(warm)!==id) throw Error('Standby missing');
        docker(['exec',id,'test','-f','/tmp/wr-ready']);
        if (old) removeLobby(old);
        docker(['rename',id,lobby]);
      }
      stack.services.lobby.image = release.digest;
      persist(stackFile, stack);
      docker(['update','--restart','unless-stopped',id]);
      docker(['exec',id,'touch','/tmp/wr-promoted']);
      serviceTime = 0;
    },
    restartLobby() { docker(['restart','-t','30',lobby],undefined,60000); },
    recover(policy,guard) {
      if (!split || !policy?.autoRecover) { failures.clear(); return; }
      for (const {role,state} of serviceStatus()) {
        if (role==='lobby') continue;
        if (state!=='unhealthy') {
          if (state==='healthy' && failures.get(role)>Date.now()) guard?.log('Restart '+role,'healthy');
          failures.delete(role);
          continue;
        }
        const now = Date.now();
        if (!failures.has(role)) failures.set(role,now);
        if (now-failures.get(role)<60000) continue;
        if (inspect(role).state!=='unhealthy' || (guard && (!guard.allowed('services') || !guard.due(role,600000)))) continue;
        failures.set(role,now+540000);
        guard?.start(role,'Restart '+role);
        try {
          docker(['restart','-t','30',stack.services[role].container_name],undefined,45000);
          guard?.log('Restart '+role,'awaiting health check');
        } catch { guard?.log('Restart '+role,'failed'); throw Error('Restart failed'); }
      }
    },
    count, call, discover, inventory, change, split, healthy, serviceStatus,
    async waitService(role, release) {
      const end = Date.now() + 90000;
      do {
        await wait(2000);
        if (healthy(role, release)) return;
      } while (Date.now() < end);
      throw Error('Service readiness deadline exceeded');
    },
    initial: () => identify(stack.services.lobby.image),
    ensure(release) {
      try { if (identify(release.digest).sha === release.sha) return; } catch {}
      docker(['pull',release.digest], undefined, 300000);
      if (identify(release.digest).sha !== release.sha) throw Error('Missing image');
    },
    replace(service, release) {
      if (!['lobby','frontend','replay'].includes(service) && !/^slot[1-9][0-9]*$/.test(service)) {
        throw Error('Unexpected service');
      }
      serviceTime = 0;
      const config = stack.services[service];
      config.image = release.digest;
      if (service === 'lobby') {
        config.environment.WR_UPDATE_UNTIL = String(Date.now() + 240000);
        const id = idOf(lobby);
        if (id && docker(['inspect','-f','{{index .Config.Labels "wr.standby.owner"}}',id])===stack.name) removeLobby(id);
      }
      persist(stackFile, stack);
      docker(['compose','-p',stack.name,'-f',stackFile,'up','-d','--no-deps','--pull','never',
        '--force-recreate',service], undefined, 60000);
    },
    async ready(sha, port) {
      const deadline = Date.now() + 45000;
      do {
        await wait(2000);
        try {
          const status = call('health');
          if (status.build === sha && (!port || status.workers.some(w =>
            w.port === port && w.online && w.build === sha))) return status;
        } catch {}
      } while (Date.now() < deadline);
      throw Error('Health deadline exceeded');
    },
  };
}
