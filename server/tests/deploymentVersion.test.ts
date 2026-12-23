import { afterEach, expect, it, vi } from 'vitest';
import { createVersionCheck } from '../src/archive/deploymentVersion.js';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

it('shares checks until expiry and refreshes the master revision', async () => {
  vi.useFakeTimers();
  const deployed = 'a'.repeat(40);
  const newer = 'b'.repeat(40);
  vi.stubEnv('GIT_SHA', deployed);
  const request = vi.fn()
    .mockResolvedValueOnce(new Response(deployed + '\n'))
    .mockResolvedValueOnce(new Response(newer));
  vi.stubGlobal('fetch', request);
  const check = createVersionCheck();
  const first = check();
  expect(check()).toBe(first);
  expect(await first).toMatchObject({ deployed, master: deployed });
  vi.advanceTimersByTime(65_000);
  expect(await check()).toMatchObject({ deployed, master: newer });
  expect(request).toHaveBeenCalledTimes(2);
});

it('treats branch names, malformed responses and network failures as unknown', async () => {
  vi.stubEnv('GIT_SHA', 'master');
  vi.stubEnv('WITHIN_REASON_GIT_SHA', '');
  vi.stubEnv('VITE_GIT_SHA', '');
  vi.stubGlobal('fetch', vi.fn()
    .mockResolvedValueOnce(new Response('master'))
    .mockResolvedValueOnce(new Response('a'.repeat(40), { status: 403 }))
    .mockRejectedValueOnce(new Error('offline')));
  for (let i = 0; i < 3; i++) {
    expect(await createVersionCheck()()).toMatchObject({ deployed: null, master: null });
  }
});
