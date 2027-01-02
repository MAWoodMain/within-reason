import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  desktopDownloadPanel,
  desktopDownloadUrl,
  detectHostPlatform,
  isDesktopClient,
  orderedInstallers,
} from '../src/desktop.js';
import { collectAllText, createFakeDom, findNodes } from './fakeDom.js';

describe('desktop presentation', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('recognizes only the explicit desktop product token', () => {
    expect(isDesktopClient('Chrome/125 Electron/30')).toBe(false);
    expect(isDesktopClient('AnotherWithinReasonDesktop/1')).toBe(false);
    expect(isDesktopClient('WithinReasonDesktop/1.2.3 Chrome/125')).toBe(true);
  });

  it('detects supported desktop OSes and unsupported macOS/iOS/Android user agents', () => {
    expect(detectHostPlatform('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe('windows');
    expect(detectHostPlatform('Mozilla/5.0 (X11; Linux x86_64)')).toBe('linux');
    expect(detectHostPlatform('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)')).toBe('unsupported');
    expect(detectHostPlatform('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)')).toBe('unsupported');
    expect(detectHostPlatform('Mozilla/5.0 (Linux; Android 14)')).toBe('unsupported');
  });

  it('does not promote downloads as btn-primary on macOS/mobile and shows OS requirement note', () => {
    createFakeDom();
    vi.stubEnv('VITE_DESKTOP_DOWNLOAD_URL', 'https://example.org/releases');
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' });
    const panel = desktopDownloadPanel('compact', { dismissible: true });
    expect(panel).not.toBeNull();
    expect(collectAllText(panel)).toContain('Desktop & launcher require Windows or Linux x64.');
    expect(findNodes(panel, (n) => n.className.includes('btn-primary'))).toHaveLength(0);
    expect(findNodes(panel, (n) => n.className.includes('desktop-dismiss-btn'))).toHaveLength(1);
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
