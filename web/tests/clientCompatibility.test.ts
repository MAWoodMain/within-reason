import { expect, it, vi } from 'vitest';
import { ClientCompatibility, launcherUpdateMessage } from '../src/clientCompatibility.js';
import { LobbyApp } from '../src/main.js';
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
    if (input === '/api/rooms/room-1') return Response.json({ state: makeRoomState() });
    return Response.json({ maps: [], options: [], sections: [], luaAIs: [], skirmishAIs: [], presets: [], mutators: [], units: [] });
  });
  const app = new LobbyApp(dom.root);
  try {
    await app.init();
    events.open({});
    const banner = dom.rootNode.querySelector('.client-compatibility')!;
    expect(banner.hidden).toBe(false);
    expect(collectAllText(banner)).toContain('Missing mission maps.');
    expect(collectAllText(banner)).toContain('Settings → Desktop → Updates');
    expect(collectAllText(banner)).toContain('If no update is available yet');
    banner.querySelector('.btn')!.click();
    expect(banner.hidden).toBe(true);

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
