import { afterEach, describe, expect, it, vi } from 'vitest';
import { desktopDownloadUrl, isDesktopClient } from '../src/desktop.js';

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
