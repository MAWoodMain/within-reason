import { MapCachePanel } from '../src/features/admin/MapCachePanel.js';
import { adminLocation, adminPath } from '../src/features/admin/navigation.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReplayServiceStatus } from '@within-reason/shared';
import { ReplayAnalysis } from '../src/features/admin/ReplayAnalysis.js';
import { AdminPortal } from '../src/components/AdminPortal.js';
import { type FakeNode, createFakeDom, collectText, flushMicrotasks, findNodes } from './fixtures/admin.js';

const status: ReplayServiceStatus = {
  now: 100_000, blocked: 'live', settings: { enabled: true, minRating: 31.8, intervalMinutes: 120, dailyLimit: 10 },
  lastSeen: 90_000, lastScan: null, nextScan: null, storageBytes: null, active: null,
  queued: 21, retrying: 2, importedToday: 3, imported24h: 6, failed24h: 1,
  upcoming: [{ map: 'Ravaged Remake', rating: 42, uncertainty: 2.5 }],
  recent: [{ time: 80_000, kind: 'observe', map: 'Ravaged Remake', reason: 'lua_error' }],
  reviews: [{ map: 'Test map', build: 'Build 3', count: 15 }],
  quarantine: { modifiers: 1 },
  library: { games: 30, bytes: 512, maps: [{ map: 'Canis & River', games: 30 }], ratings: [{ label: '30+', games: 30 }] },
};
const respond = (data: unknown, code = 200) => new Response(JSON.stringify(data), { status: code });
const button = (root: HTMLElement, label: string) =>
  findNodes(root, n => ['BUTTON', 'A'].includes(n.tagName) && n.textContent === label)[0];

afterEach(() => vi.unstubAllGlobals());

describe('replay analysis administration', () => {
  it('keeps the tab behind the admin session and expires the portal on unauthorized access', async () => {
    const { root } = createFakeDom();
    const fetch = vi.fn<typeof globalThis.fetch>(async input => {
      if (input === '/api/admin/auth/status') return respond({ configured: true, authenticated: false });
      return respond({}, 401);
    });
    vi.stubGlobal('fetch', fetch);
    const portal = new AdminPortal(root);
    await portal.init();
    expect(button(root, 'Replay analysis')).toBeUndefined();
    expect(fetch).toHaveBeenCalledTimes(1);
    portal.destroy();

    const authed = new AdminPortal(root);
    const authorized = vi.fn<typeof globalThis.fetch>(async input => {
      if (input === '/api/admin/auth/status') return respond({ configured: true, authenticated: true });
      if (input === '/api/admin/replay-analysis') return respond({}, 401);
      return respond({}, 503);
    });
    vi.stubGlobal('fetch', authorized);
    await authed.init();
    expect(authorized.mock.calls.some(([url]) => url === '/api/admin/replay-analysis')).toBe(false);
    button(root, 'Replay analysis').click();
    await flushMicrotasks();
    expect(collectText(root as unknown as FakeNode)).toContain('Admin session expired');
    expect(button(root, 'Replay analysis')).toBeUndefined();
    authed.destroy();
  });

  it('reports the live guard, map links and failure reasons and keeps unsaved edits across refresh', async () => {
    createFakeDom();
    const fetch = vi.fn<typeof globalThis.fetch>(async (_, init) => respond({
      ...status, settings: init?.method === 'PUT' ? JSON.parse(String(init.body)) : status.settings,
    }));
    vi.stubGlobal('fetch', fetch);
    const panel = new ReplayAnalysis(vi.fn());
    const root = panel.root as unknown as FakeNode;
    try {
      await flushMicrotasks();
      expect(fetch).toHaveBeenCalledWith('/api/admin/replay-analysis', expect.objectContaining({ credentials: 'same-origin' }));
      expect(collectText(root)).toContain('Paused for live games');
      expect(collectText(root)).toContain('Worker online');
      expect(collectText(root)).toContain('lua error');
      expect(collectText(root)).toContain('42.0 · σ 2.5');
      expect(findNodes(root, n => n.attrs.href === '/#strategies?map=Canis%20%26%20River')).toHaveLength(1);
      button(panel.root, 'Request scan').click();
      await flushMicrotasks();
      expect(fetch).toHaveBeenLastCalledWith('/api/admin/replay-analysis/scan',
        expect.objectContaining({ method: 'POST', body: '{}' }));
      const form = root.querySelector('form')!;
      const [enabled, rating] = form.querySelectorAll('input');
      rating.value = '36.5';
      enabled.checked = false;
      form.dispatch('input');
      button(panel.root, 'Refresh').click();
      await flushMicrotasks();
      expect(rating.value).toBe('36.5');
      form.dispatch('submit');
      await flushMicrotasks();
      expect(fetch).toHaveBeenLastCalledWith('/api/admin/replay-analysis', expect.objectContaining({
        method: 'PUT', body: JSON.stringify({ ...status.settings, enabled: false, minRating: 36.5 }),
      }));
      expect(button(panel.root, 'Request scan').disabled).toBe(true);
    } finally {
      panel.destroy();
    }
    expect(fetch.mock.calls[0][1]?.signal?.aborted).toBe(true);
  });

  it('marks stale workers offline and suppresses updates after leaving the tab', async () => {
    createFakeDom();
    let resolve!: (r: Response) => void;
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(respond({ ...status, lastSeen: 30_000 }))
      .mockImplementationOnce(() => new Promise(r => { resolve = r; }));
    vi.stubGlobal('fetch', fetch);
    const expire = vi.fn();
    const panel = new ReplayAnalysis(expire);
    await flushMicrotasks();
    expect(collectText(panel.root as unknown as FakeNode)).toContain('Worker offline');
    button(panel.root, 'Refresh').click();
    panel.destroy();
    resolve(respond({}, 401));
    await flushMicrotasks();
    expect(expire).not.toHaveBeenCalled();
  });
});


it('links replay analysis to the infrastructure cache with independent actions and confirms low free space', async () => {
  const { body } = createFakeDom();
  const cache = { enabled: false, ready: 12, total: 229, bytes: 2048, failed: 0, phase: 'off', maps: [], freeBytes: 3000, diskBytes: 2048 };
  const fetch = vi.fn<typeof globalThis.fetch>(async (url, init) =>
    respond(
      String(url).includes('infrastructure')
        ? { ...cache, enabled: init?.method === 'POST' }
        : { ...status, mapCache: cache },
    ),
  );
  vi.stubGlobal('fetch', fetch);
  const panel = new ReplayAnalysis(vi.fn());
  const page = new MapCachePanel(vi.fn());
  try {
    await flushMicrotasks();
    expect(collectText(panel.root as unknown as FakeNode)).toContain('12 / 229');
    expect(button(panel.root, 'Preload all maps')).toBeUndefined();
    expect(button(panel.root, 'Manage in Infrastructure').attrs.href).toBe('/admin/infrastructure/map-cache');
    expect(adminLocation({ pathname: adminPath('map-cache'), hash: '', search: '' }).tab).toBe('map-cache');

    // Low free space (< 26 GiB) opens accessible confirmation modal first
    button(page.root, 'Preload all maps').click();
    await flushMicrotasks();
    const dialog = body.querySelector('.admin-confirm-dialog');
    expect(dialog).not.toBeNull();
    expect(collectText(dialog!)).toContain('26.0 GiB');
    // Cancelling prevents POST
    dialog!.querySelector('.admin-confirm-cancel')!.click();
    await flushMicrotasks();
    expect(fetch.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false);

    // Accepting sends POST enable
    button(page.root, 'Preload all maps').click();
    await flushMicrotasks();
    body.querySelector('.admin-confirm-accept')!.click();
    await flushMicrotasks();
    expect(fetch).toHaveBeenLastCalledWith(
      '/api/admin/infrastructure/map-cache',
      expect.objectContaining({ method: 'POST', body: '{"action":"enable"}' }),
    );
    expect(button(page.root, 'Stop preloading')).toBeDefined();
  } finally {
    panel.destroy();
    page.destroy();
  }
});

it('keeps database recovery separate from settings snapshots in browser history',()=>{
  expect(adminPath('recovery')).toBe('/admin/infrastructure/backups');
  for(const tab of ['backups','recovery']){
    expect(adminLocation({pathname:adminPath(tab),hash:'',search:''}).tab).toBe(tab);
  }
});
