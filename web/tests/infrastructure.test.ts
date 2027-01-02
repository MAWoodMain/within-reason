import { afterEach, expect, it, vi } from 'vitest';
import { InfrastructurePanel } from '../src/features/admin/InfrastructurePanel.js';
import { type FakeNode, createFakeDom, collectText, flushMicrotasks, findNodes } from './fixtures/admin.js';

afterEach(() => vi.unstubAllGlobals());

it('shows draining capacity and saves changes and resets with the displayed revision', async () => {
  createFakeDom();
  const defaults = { maxGameServers: 4, lobbyIdleTimeoutMinutes: 15, hostDisconnectGraceSeconds: 60 };
  const settings = { ...defaults, maxGameServers: 2 };
  let revision = 1;
  const writes: unknown[] = [];
  vi.stubGlobal('fetch', vi.fn<typeof fetch>(async (url, init) => {
    expect(url).toBe('/api/admin/infrastructure');
    if (init?.method === 'PUT') {
      writes.push(JSON.parse(String(init.body)));
      revision++;
    }
    return new Response(JSON.stringify({
      defaults, settings, overrides: {}, revision, history: [],
      capacity: { inUse: 3, available: 0, basePort: 8452, maxPort: 8455 },
      system: { loadAvg1m: 1, cpuCount: 4, totalMemBytes: 100, freeMemBytes: 20, processRssBytes: 40 },
    }));
  }));
  const panel = new InfrastructurePanel(vi.fn());
  const root = panel.root as unknown as FakeNode;
  try {
    await flushMicrotasks();
    expect(collectText(root)).toContain('Draining');
    const form = findNodes(root, node => node.tagName === 'FORM')[0]!;
    const input = findNodes(form, node => node.tagName === 'INPUT')[0]!;
    expect(input.value).toBe('2');
    input.value = '3';
    form.dispatch('input');
    form.dispatch('submit', { preventDefault() {} });
    await flushMicrotasks();
    expect(writes[0]).toEqual({ revision: 1, settings: { ...settings, maxGameServers: 3 } });
    findNodes(form, node => node.textContent === 'Use host defaults')[0]!.click();
    expect(input.value).toBe('4');
    expect(writes).toHaveLength(1);
    form.dispatch('submit', { preventDefault() {} });
    await flushMicrotasks();
    expect(writes[1]).toEqual({ revision: 2, settings: null });
  } finally {
    panel.destroy();
  }
});

it('confirms rollback via accessible modal and submits only the displayed revision and action', async () => {
  const { body } = createFakeDom();
  const writes: unknown[] = [];
  const defaults = { maxGameServers: 2, lobbyIdleTimeoutMinutes: 15, hostDisconnectGraceSeconds: 60 };
  vi.stubGlobal('fetch', vi.fn<typeof fetch>(async (url, init) => {
    if (url === '/api/admin/releases') {
      writes.push(JSON.parse(String(init?.body)));
      return new Response('Accepted', { status: 202 });
    }
    return Response.json({
      defaults, settings: defaults, overrides: {}, revision: 1, history: [],
      capacity: { inUse: 0, available: 2, basePort: 8452, maxPort: 8453 },
      system: { loadAvg1m: 1, cpuCount: 4, totalMemBytes: 100, freeMemBytes: 20, processRssBytes: 40 },
      releases: { revision: 17, current: '1234', previous: 'abcd', heartbeat: Date.now(),
        services: [{ role: 'frontend', state: 'healthy', sha: '1234' },
          { role: 'lobby', state: 'healthy', sha: 'abcd' }, { role: 'replay', state: 'starting' }],
        automatic: true, history: [], message: 'Ready' },
    });
  }));
  const panel = new InfrastructurePanel(vi.fn());
  try {
    await flushMicrotasks();
    const text = collectText(panel.root as unknown as FakeNode);
    expect(text).toContain('2 of 3 healthy');
    expect(text).toContain('Website · 1234');
    expect(text).toContain('Lobby · abcd');
    const rollback = findNodes(panel.root, node => node.textContent === 'Roll back to abcd')[0]!;
    rollback.click();
    await flushMicrotasks();
    expect(body.querySelector('.admin-confirm-dialog')).not.toBeNull();
    body.querySelector('.admin-confirm-cancel')!.click();
    await flushMicrotasks();
    expect(writes).toEqual([]);
    rollback.click();
    await flushMicrotasks();
    body.querySelector('.admin-confirm-accept')!.click();
    await flushMicrotasks();
    expect(writes).toEqual([{ action: 'rollback', revision: 17 }]);
  } finally { panel.destroy(); }
});

it('re-enables release action buttons on failure and shows an alert banner', async () => {
  createFakeDom();
  const defaults = { maxGameServers: 2, lobbyIdleTimeoutMinutes: 15, hostDisconnectGraceSeconds: 60 };
  vi.stubGlobal('fetch', vi.fn<typeof fetch>(async (url) => {
    if (url === '/api/admin/releases') {
      return new Response('Failed', { status: 500 });
    }
    return Response.json({
      defaults, settings: defaults, overrides: {}, revision: 1, history: [],
      capacity: { inUse: 0, available: 2, basePort: 8452, maxPort: 8453 },
      system: { loadAvg1m: 1, cpuCount: 4, totalMemBytes: 100, freeMemBytes: 20, processRssBytes: 40 },
      releases: { revision: 17, current: '1234', previous: 'abcd', heartbeat: Date.now(),
        automatic: true, history: [], message: 'Ready' },
    });
  }));
  const panel = new InfrastructurePanel(vi.fn(), 'releases');
  try {
    await flushMicrotasks();
    const checkBtn = findNodes(panel.root, node => node.textContent === 'Check now')[0]!;
    checkBtn.click();
    await flushMicrotasks();
    expect(checkBtn.disabled).toBe(false);
    expect(checkBtn.textContent).toBe('Check now');
    const alert = (panel.root as unknown as FakeNode).querySelector('.alert-banner');
    expect(alert).not.toBeNull();
    expect(alert?.attrs.role).toBe('alert');
  } finally { panel.destroy(); }
});

it('shows sleeping workers and submits the scaling policy separately from lobby timeouts', async () => {
  createFakeDom();
  const defaults = { maxGameServers: 3, lobbyIdleTimeoutMinutes: 15, hostDisconnectGraceSeconds: 60,
    scaling: { automatic: true, minimum: 1, spare: 1, idleMinutes: 15 } };
  const writes: unknown[] = [];
  vi.stubGlobal('fetch', vi.fn<typeof fetch>(async (_, init) => {
    if (init?.method === 'PUT') writes.push(JSON.parse(String(init.body)));
    return Response.json({
      defaults, settings: defaults, overrides: {}, revision: 4, history: [],
      capacity: { inUse: 0, available: 1, basePort: 8452, maxPort: 8454 },
      workers: [{ port: 8452, online: true, compatible: true, build: 'abc', phase: 'idle' }],
      system: { loadAvg1m: 1, cpuCount: 4, totalMemBytes: 100, freeMemBytes: 20, processRssBytes: 40 },
      releases: { revision: 17, current: 'abc', heartbeat: Date.now(), history: [], message: 'Ready',
        pool: { target: 1, message: 'Monitoring demand', slots: [
          { slot: 1, state: 'running', cpu: '2%', memory: '75MiB', started: Date.now() },
          { slot: 2, state: 'exited', build: 'abc' },
        ] } },
    });
  }));
  const panel = new InfrastructurePanel(vi.fn());
  try {
    await flushMicrotasks();
    const root = panel.root as unknown as FakeNode;
    expect(collectText(root)).toContain('Stopped');
    expect(collectText(root)).toContain('CPU 2% · RAM 75MiB');
    const form = findNodes(root, node => node.tagName === 'FORM')[0]!;
    const inputs = findNodes(form, node => node.tagName === 'INPUT');
    inputs.at(-1)!.value = '7';
    form.dispatch('input');
    form.dispatch('submit', { preventDefault() {} });
    await flushMicrotasks();
    expect(writes[0]).toEqual({ revision: 4, settings: { ...defaults, scaling: { ...defaults.scaling, idleMinutes: 7 } } });
  } finally { panel.destroy(); }
});

it('edits forwarded ports on their own page and previews reduced worker limits', async () => {
  createFakeDom();
  const defaults = { maxGameServers: 2, lobbyIdleTimeoutMinutes: 15, hostDisconnectGraceSeconds: 60,
    scaling: { automatic: true, minimum: 2, spare: 2, idleMinutes: 15 } };
  const writes: unknown[] = [];
  vi.stubGlobal('fetch', vi.fn<typeof fetch>(async (_, init) => {
    if (init?.method === 'PUT') writes.push(JSON.parse(String(init.body)));
    return Response.json({ defaults, settings: defaults, reservedPorts: [8452], revision: 3,
      capacity: { inUse: 1, available: 1, basePort: 8452, maxPort: 8453 } });
  }));
  const panel = new InfrastructurePanel(vi.fn(), 'ports');
  try {
    await flushMicrotasks();
    const form = findNodes(panel.root, n => n.tagName === 'FORM')[0]!;
    const inputs = findNodes(form, n => n.tagName === 'INPUT');
    expect(inputs[0]!.disabled).toBe(true);
    inputs[2]!.value = '8452';
    inputs[2]!.dispatch('input');
    expect(collectText(form)).toContain('only once');
    form.dispatch('submit', { preventDefault() {} });
    expect(writes).toHaveLength(0);
    findNodes(form, n => n.textContent === 'Remove')[1]!.click();
    expect(collectText(form)).toContain('reduce concurrent games to 1');
    form.dispatch('submit', { preventDefault() {} });
    await flushMicrotasks();
    expect(writes).toEqual([{ revision: 3, settings: { ...defaults, maxGameServers: 1,
      forwardedPorts: [{ publicPort: 8452, containerPort: 8452 }],
      scaling: { ...defaults.scaling, minimum: 1, spare: 1 } } }]);
  } finally { panel.destroy(); }
});

it('merges a router range with existing rows and counts only provisioned slots', async () => {
  createFakeDom();
  const defaults = { maxGameServers: 2, lobbyIdleTimeoutMinutes: 15, hostDisconnectGraceSeconds: 60,
    scaling: { automatic: true, minimum: 1, spare: 1, idleMinutes: 15 } };
  const writes: unknown[] = [];
  vi.stubGlobal('fetch', vi.fn<typeof fetch>(async (_, init) => {
    if (init?.method === 'PUT') writes.push(JSON.parse(String(init.body)));
    return Response.json({ defaults, settings: defaults, revision: 0,
      capacity: { inUse: 0, available: 2, basePort: 8452, maxPort: 8453 } });
  }));
  const panel = new InfrastructurePanel(vi.fn(), 'ports');
  try {
    await flushMicrotasks();
    const form = findNodes(panel.root, n => n.tagName === 'FORM')[0]!;
    findNodes(form, n => n.textContent === '+ Add range')[0]!.click();
    const inputs = findNodes(form, n => n.tagName === 'INPUT');
    inputs[0]!.value = '8452';
    inputs[1]!.value = '8460';
    findNodes(form, n => n.textContent === 'Add to list')[0]!.click();
    expect(collectText(form)).toContain('9 mappings · Maximum 2 concurrent games');
    form.dispatch('submit', { preventDefault() {} });
    expect(writes[0]).toMatchObject({ settings: { forwardedPorts: Array.from({ length: 9 },
      (_, i) => ({ publicPort: 8452 + i, containerPort: 8452 + i })) } });
  } finally { panel.destroy(); }
});
