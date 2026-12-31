import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, renameSync } from 'node:fs';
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
  function call(operation, report) {
    return JSON.parse(docker(['exec','-i',lobby,'node','--input-type=module','-e',probe],
      JSON.stringify({ operation, report })));
  }
  return {
    count, call, discover,
    initial: () => identify(stack.services.lobby.image),
    ensure(release) {
      try { if (identify(release.digest).sha === release.sha) return; } catch {}
      docker(['pull',release.digest], undefined, 300000);
      if (identify(release.digest).sha !== release.sha) throw Error('Missing image');
    },
    replace(service, release) {
      const config = stack.services[service];
      config.image = release.digest;
      if (service === 'lobby') config.environment.WR_UPDATE_UNTIL = String(Date.now() + 240000);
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
