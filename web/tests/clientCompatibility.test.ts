import { expect, it, vi } from 'vitest';
import { ClientCompatibility, launcherUpdateMessage } from '../src/clientCompatibility.js';
import { LobbyApp } from '../src/main.js';
import { ACTIVE_LAUNCH_STORAGE_KEY } from '../src/components/LaunchPanel.js';
import { collectAllText, createFakeDom, flushMicrotasks, makeRoomState } from './fixtures/roomBrowser.js';

it('shows a dismissible feature notice and checks again when the lobby reconnects', async () => {
  vi.useFakeTimers();
  const dom = createFakeDom({ pathname: '/room/room-1' });
  vi.stubGlobal('navigator', { userAgent: 'WithinReasonDesktop/1' });
  const events: Record<string, (event: unknown) => void> = {};
  vi.stubGlobal('WebSocket', class {
    static OPEN = 1;
    readyState = 1;
    addEventListener(type: string, callback: (event: unknown) => void) { events[type] = callback; }
    send() {}
    close() {}
  });
  let notices: string[] | undefined = ['Missing mission maps.'];
  vi.stubGlobal('fetch', async (input: string) => {
    if (input === '/api/auth/status') return Response.json({
      missingDesktopFeatures: notices,
      authenticated: true, role: 'none',
      roomMemberships: { 'room-1': { memberId: 'mem-1' } },
    });
    if (input === '/api/rooms/room-1') return Response.json({ state: makeRoomState({matchStatus: 'WAITING_FOR_CLIENTS'}) });
    return Response.json({ maps: [], options: [], sections: [], luaAIs: [], skirmishAIs: [], presets: [], mutators: [], units: [] });
  });
  const app = new LobbyApp(dom.root);
  try {
    await app.init();
    events.open({});
    const banner = dom.rootNode.querySelector('.client-compatibility')!;
    expect(banner.hidden).toBe(false);
    expect(collectAllText(banner)).toContain('Missing mission maps.');
    expect(collectAllText(banner)).toContain('Settings → Updates & Desktop');
    expect(collectAllText(banner)).toContain('Ctrl+,');
    expect(collectAllText(banner)).toContain('If no update is available yet');
    banner.querySelector('.btn')!.click();
    expect(banner.hidden).toBe(true);

    // An older Desktop only displays a generic launcher error. The lobby must
    // identify the map and remedy even if the original warning was dismissed.
    dom.localStorage.setItem(ACTIVE_LAUNCH_STORAGE_KEY, JSON.stringify({roomId: 'room-1', launchedAt: Date.now()}));
    const handshake = (outdated: boolean) => events.message({data: JSON.stringify({
      type: 'launcher_handshake', launcherVersion: outdated ? '0.4.0' : '0.5.0',
      minRecommendedVersion: '0.5.0', outdated, blockedMap: outdated ? 'Muster Yard 1.0' : undefined,
    })});
    handshake(true);
    const warning = dom.rootNode.querySelector('.launch-version-error')!;
    expect(collectAllText(warning)).toContain('Muster Yard 1.0 could not launch');
    expect(collectAllText(warning)).toContain('Settings → Updates & Desktop');
    expect(dom.localStorage.getItem(ACTIVE_LAUNCH_STORAGE_KEY)).toBeNull();
    handshake(false);
    expect(dom.rootNode.querySelector('.launch-version-error')).toBeNull();

    const reconnect = async () => {
      events.close({ code: 1006 });
      await vi.advanceTimersByTimeAsync(500);
      events.open({});
      await flushMicrotasks();
    };
    await reconnect();
    expect(banner.hidden).toBe(true);
    notices = ['Missing new feature.'];
    await reconnect();
    expect(banner.hidden).toBe(false);
    expect(collectAllText(banner)).toContain('Missing new feature.');
    notices = undefined;
    await reconnect();
    expect(banner.hidden).toBe(true);
    expect(collectAllText(banner)).toBe('');
  } finally {
    app.destroy();
  }
});

it('ignores stale reconnect results after a newer check and tolerates older servers', async () => {
  createFakeDom();
  vi.stubGlobal('navigator', { userAgent: 'WithinReasonDesktop/1' });
  let resolve!: (response: Response) => void;
  vi.stubGlobal('fetch', () => new Promise<Response>(done => { resolve = done; }));
  const banner = new ClientCompatibility();
  const request = banner.refresh();
  banner.update(undefined);
  resolve(Response.json({ missingDesktopFeatures: ['Old status'] }));
  await request;
  expect(banner.element.hidden).toBe(true);
  expect(collectAllText(banner.element)).toBe('');
});

it('names the affected launcher features and suggests the available update path', () => {
  expect(launcherUpdateMessage(true, '0.3.0')).toContain('custom unit support');
  expect(launcherUpdateMessage(true, '0.4.0')).toContain('Whaletail Pier');
  expect(launcherUpdateMessage(false, '0.5.0')).toContain('Desktop for The Forty-First Answer mission maps');
  expect(launcherUpdateMessage(true, '0.6.0')).toContain('launcher 0.6.0 or newer');
});

it('warns returning browser players before launching and clears the warning on a newer handshake', async () => {
  const dom = createFakeDom({ pathname: '/' });
  vi.stubGlobal('navigator', { userAgent: 'Chrome/122' });
  dom.localStorage.setItem('within_reason_launcher_state', JSON.stringify({
    status: 'verified', version: '0.4.0', outdated: false,
  }));
  vi.stubGlobal('fetch', async (url: string) => Response.json(url === '/api/auth/status'
    ? { authenticated: true, showLightweightLauncher: true }
    : { rooms: [] }));
  const app = new LobbyApp(dom.root);
  try {
    await app.init();
    const banner = dom.rootNode.querySelector('.client-compatibility')!;
    expect(banner.hidden).toBe(false);
    expect(collectAllText(banner)).toContain('last launcher used in this browser');
    expect(collectAllText(banner)).toContain('The Forty-First Answer');
    expect(collectAllText(banner)).not.toContain('Whaletail Pier');
    expect(collectAllText(banner)).toContain('Update Launcher');
  } finally {
    app.destroy();
  }
  const compatibility = new ClientCompatibility();
  compatibility.updateBrowser('0.4.0', true);
  expect(compatibility.element.hidden).toBe(false);
  compatibility.updateBrowser('0.5.0', true);
  expect(compatibility.element.hidden).toBe(true);
  for (const version of [undefined, null, {}, '']) {
    compatibility.updateBrowser(version, false);
    expect(compatibility.element.hidden).toBe(true);
  }
});

it('renders an Open Desktop updates button when the Desktop settings bridge is available', () => {
  createFakeDom();
  vi.stubGlobal('navigator', { userAgent: 'WithinReasonDesktop/1' });
  const openSettings = vi.fn();
  (globalThis.window as unknown as { withinReasonDesktopOpenSettings?: (section?: string) => void })
    .withinReasonDesktopOpenSettings = openSettings;
  const compatibility = new ClientCompatibility();
  compatibility.update(['Missing feature.']);
  const openBtn = compatibility.element.querySelector('.btn-primary') as HTMLButtonElement | null;
  expect(openBtn?.textContent).toBe('Open Desktop updates');
  openBtn?.click();
  expect(openSettings).toHaveBeenCalledWith('updates');
});
