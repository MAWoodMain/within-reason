import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { Infrastructure } from '../src/orchestrator/infrastructure.js';

it('replays overrides at startup, respects a smaller host and durably resets defaults', () => {
  const dir = mkdtempSync(join(tmpdir(), 'wr-policy-'));
  const file = join(dir, 'settings.sqlite');
  const apply = vi.fn();
  const defaults = { maxGameServers: 5, lobbyIdleTimeoutMinutes: 15, hostDisconnectGraceSeconds: 60 };
  const open = (maxGameServers: number) => new Infrastructure(file, { ...defaults, maxGameServers }, apply, Date.now);
  try {
    const first = open(5);
    const settings = { ...defaults, maxGameServers: 3, lobbyIdleTimeoutMinutes: 7 };
    expect(first.update({ revision: 0, settings }, 'test')).toBe(200);
    first.close();
    const limited = open(2);
    expect(apply).toHaveBeenLastCalledWith({ ...settings, maxGameServers: 2 });
    expect(limited.snapshot().overrides).toEqual({ maxGameServers: 3, lobbyIdleTimeoutMinutes: 7 });
    limited.close();
    const restored = open(5);
    expect(apply).toHaveBeenLastCalledWith(settings);
    expect(restored.update({ revision: 1, settings: null }, 'test')).toBe(200);
    restored.close();
    const reset = open(5);
    expect(apply).toHaveBeenLastCalledWith(defaults);
    expect(reset.snapshot().history[0]).toMatchObject({ revision: 2, before: settings, after: defaults, reset: true });
    reset.close();
  } finally {
    rmSync(dir, { recursive: true });
  }
});

it('only accepts one fixed release action against a fresh controller revision', () => {
  let now = Date.now();
  const policy = new Infrastructure(':memory:', {
    maxGameServers: 2, lobbyIdleTimeoutMinutes: 15, hostDisconnectGraceSeconds: 60,
  }, vi.fn(), () => now);
  try {
    const report = { revision: 7, current: 'abc', history: [], message: 'Ready', heartbeat: 0, automatic: false };
    const request = { revision: 7, action: 'enable' } as const;
    expect(policy.requestRelease(request)).toBe(409);
    expect(policy.reportRelease(report)).toEqual({});
    expect(policy.requestRelease({ ...request, ...{ image: 'other' } })).toBe(400);
    expect(policy.requestRelease({ ...request, revision: 6 })).toBe(409);
    expect(policy.requestRelease(request)).toBe(202);
    expect(policy.requestRelease({ ...request, action: 'pause' })).toBe(409);
    expect(policy.reportRelease(report)).toEqual(request);
    expect(policy.reportRelease({ ...report, revision: 8, automatic: true })).toEqual({});
    expect(policy.releaseStatus()?.pending).toBeUndefined();
    now += 121000;
    expect(policy.requestRelease({ revision: 8, action: 'rollback' })).toBe(409);
  } finally { policy.close(); }
});

it('validates the worker policy against admission and preserves the previous revision on errors', () => {
  const defaults = { maxGameServers: 3, lobbyIdleTimeoutMinutes: 15, hostDisconnectGraceSeconds: 60,
    scaling: { minimum: 1, spare: 1, idleMinutes: 15, automatic: true } };
  const infra = new Infrastructure(':memory:', defaults, vi.fn(), Date.now);
  try {
    const update = (patch: object) => infra.update({ revision: 0, settings: { ...defaults, maxGameServers: 2,
      scaling: { ...defaults.scaling, ...patch } } }, 'test');
    for (const patch of [{ minimum: 0 }, { minimum: 3 }, { spare: 3 }, { spare: -1 }, { idleMinutes: 0 },
      { automatic: 'true' }, { unknown: 1 }, { idleMinutes: 1.5 }]) expect(update(patch)).toBe(400);
    expect(update({ spare: 0, automatic: false })).toBe(200);
    expect(infra.snapshot().settings.scaling).toMatchObject({ spare: 0, automatic: false });
    expect(update({})).toBe(409);
    expect(infra.update({ revision: 1, settings: null }, 'test')).toBe(200);
    expect(infra.snapshot().settings).toEqual(defaults);
  } finally { infra.close(); }
});

it('limits admission to forwarded worker slots and protects occupied mappings', async () => {
  const { ServerPool } = await import('../src/orchestrator/serverPool.js');
  const pool = new ServerPool(8452, 3);
  pool.useWorkers(() => new Set([8452, 8453, 8454]));
  const defaults = { maxGameServers: 3, lobbyIdleTimeoutMinutes: 15, hostDisconnectGraceSeconds: 60,
    scaling: { minimum: 1, spare: 1, idleMinutes: 15, automatic: true } };
  const infra = new Infrastructure(':memory:', defaults,
    s => pool.setAdmissionLimit(s.maxGameServers, s.forwardedPorts), Date.now, pool);
  const pair = { publicPort: 30007, containerPort: 8454 };
  const save = (forwardedPorts: unknown, maxGameServers = 1) => infra.update({
    revision: infra.snapshot().revision, settings: { ...defaults, maxGameServers, forwardedPorts },
  }, 'test');
  try {
    for (const invalid of [[], null, [null], [pair, { ...pair, containerPort: 8452 }],
      [pair, { ...pair, publicPort: 9000 }], [{ ...pair, containerPort: 8455 }],
      ...[0, 65536, 0.1, '123'].map(publicPort => [{ ...pair, publicPort }])]) expect(save(invalid)).toBe(400);
    expect(save([pair], 3)).toBe(400);
    expect(save([pair])).toBe(200);
    expect(pool.getCapacity().available).toBe(1);
    const lease = pool.reserve('one')!;
    expect(lease.port).toBe(8454);
    expect(pool.publicPort(lease.port)).toBe(30007);
    expect(save([{ ...pair, publicPort: 9000 }])).toBe(423);
    expect(infra.update({ revision: 1, settings: null }, 'test')).toBe(423);
    expect(infra.snapshot().revision).toBe(1);
    lease.release();
    expect(infra.update({ revision: 1, settings: null }, 'test')).toBe(200);
    expect(pool.getCapacity().available).toBe(3);
  } finally { infra.close(); }
});
