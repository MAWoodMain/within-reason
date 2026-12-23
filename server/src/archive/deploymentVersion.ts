import type { AdminDeploymentVersion } from '@within-reason/shared';

function revision(value?: string): string | null {
  const sha = value?.trim();
  return sha && /^[a-f0-9]{40}$/i.test(sha) ? sha.toLowerCase() : null;
}

async function readMaster(): Promise<string | null> {
  try {
    const response = await fetch(
      'https://api.github.com/repos/MAWoodMain/within-reason/commits/master',
      {
        headers: { Accept: 'application/vnd.github.sha', 'User-Agent': 'within-reason' },
        signal: AbortSignal.timeout(5000),
      },
    );
    return response.ok ? revision(await response.text()) : null;
  } catch {
    return null;
  }
}

// Share concurrent requests and stay below GitHub's anonymous hourly quota.
export function createVersionCheck() {
  const deployed = revision(process.env.GIT_SHA)
    ?? revision(process.env.WITHIN_REASON_GIT_SHA)
    ?? revision(process.env.VITE_GIT_SHA);
  let cached: Promise<AdminDeploymentVersion> | undefined;
  let expires = 0;
  return () => {
    if (!cached || Date.now() >= expires) {
      expires = Date.now() + 65_000;
      cached = readMaster().then(master => ({ deployed, master, checkedAt: Date.now() }));
    }
    return cached;
  };
}
