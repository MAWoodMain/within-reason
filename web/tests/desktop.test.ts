import { afterEach, describe, expect, it, vi } from 'vitest';
import { desktopDownloadUrl, isDesktopClient, orderedInstallers } from '../src/desktop.js';

describe('desktop presentation', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('recognizes only the explicit desktop product token', () => {
    expect(isDesktopClient('Chrome/125 Electron/30')).toBe(false);
    expect(isDesktopClient('AnotherWithinReasonDesktop/1')).toBe(false);
    expect(isDesktopClient('WithinReasonDesktop/1.2.3 Chrome/125')).toBe(true);
  });

  it('only offers a configured HTTPS installer link outside desktop', () => {
    expect(desktopDownloadUrl()).toBeNull();
    expect(desktopDownloadUrl('javascript:alert(1)')).toBeNull();
    expect(desktopDownloadUrl('http://example.org')).toBeNull();
    expect(desktopDownloadUrl('https://me@example.org')).toBeNull();
    const link = 'https://example.org/releases';
    expect(desktopDownloadUrl(link)).toBe(link);
    vi.stubGlobal('navigator', { userAgent: 'WithinReasonDesktop/1' });
    expect(desktopDownloadUrl(link)).toBeNull();
  });
});

describe('desktop installer order', () => {
  const windows = { name: 'Within-Reason-0.2.0-beta.1-win-x64.exe', bytes: 123 };
  const linux = { name: 'Within-Reason-0.2.0-beta.1-linux-x86_64.AppImage', bytes: 127 };
  it('puts the matching OS first and retains the other download', () => {
    const files = [windows, linux];
    expect(orderedInstallers(files, 'X11; Linux x86_64')).toEqual([linux, windows]);
    expect(orderedInstallers([linux,windows], 'Windows NT 10.0')).toEqual(files);
    expect(orderedInstallers(files, 'Linux; Android 14')).toEqual([windows,linux]);
    expect(files[0]).toBe(windows);
  });
  it('never invents a missing download', () => {
    expect(orderedInstallers([linux], 'Windows')).toEqual([linux]);
    expect(orderedInstallers([], 'Linux')).toEqual([]);
  });
});
