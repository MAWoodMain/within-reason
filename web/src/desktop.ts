import { el } from './dom.js';
import { isDesktopClient as matchesDesktop } from '@within-reason/shared';

// A presentation hint only. Authentication, permissions and launch tokens still
// come from the same server routes as any other browser.
export function isDesktopClient(userAgent = globalThis.navigator?.userAgent ?? ''): boolean {
  return matchesDesktop(userAgent);
}

export function shouldShowLightweightLauncher(enabled?: boolean): boolean {
  return enabled === true && !isDesktopClient();
}

export function desktopDownloadUrl(configured?: string): string | null {
  if (!configured || isDesktopClient()) return null;
  try {
    const url = new URL(configured);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

type Installer = { name: string; bytes: number };
declare const __DESKTOP_INSTALLERS__: Installer[];

export function orderedInstallers(files: Installer[], agent: string): Installer[] {
  const linux = /Linux/i.test(agent) && !/Android/i.test(agent);
  return [...files].sort((a,b) => Number(b.name.endsWith('.AppImage') === linux) -
    Number(a.name.endsWith('.AppImage') === linux));
}

function packages(): Installer[] {
  return typeof __DESKTOP_INSTALLERS__ === 'undefined' ? [] : __DESKTOP_INSTALLERS__;
}

export function hasDesktopDownloads(): boolean {
  return !isDesktopClient() && (packages().length > 0 ||
    Boolean(desktopDownloadUrl(import.meta.env.VITE_DESKTOP_DOWNLOAD_URL)));
}

export function desktopDownloadPanel(variant: 'welcome' | 'compact'): HTMLElement | null {
  if (!hasDesktopDownloads()) return null;
  const welcome = variant === 'welcome';
  const links = el('div', { className: 'desktop-actions' });
  const files = orderedInstallers(packages(), globalThis.navigator?.userAgent || '');
  files.forEach(({ name, bytes }, i) => {
    const platform = name.endsWith('.AppImage') ? 'Linux' : 'Windows';
    links.append(el('a', {
      className: 'btn ' + (i ? 'btn-secondary' : 'btn-primary'),
      attrs: { href: '/desktop/' + name, download: name },
    }, el('span', { text: 'Download for ' + platform }),
    el('span', { className: 'desktop-file-size', text: 'x64 · ' + Math.ceil(bytes / 1048576) + ' MiB' })));
  });
  const external = desktopDownloadUrl(import.meta.env.VITE_DESKTOP_DOWNLOAD_URL);
  if (!files.length && external) links.append(el('a', {
    className: 'btn btn-primary', text: 'Download Within Reason Desktop',
    attrs: { href: external, target: '_blank', rel: 'noopener noreferrer' },
  }));
  return el('section', { className: 'panel desktop-offer desktop-' + variant },
    el('div', { className: 'desktop-intro' },
      el('span', { className: 'account-eyebrow', text: 'Recommended · Desktop beta' }),
      el('h2', { text: 'Within Reason Desktop' }),
      el('p', { text: (welcome
        ? 'Play online, try Tower Defense offline or host a LAN duel. Desktop installs BAR or finds your existing engine.'
        : 'Play online and offline in one app.') +
        ' Desktop also serves as your launcher for invite links and browser lobbies. Open it once after installation to enable game links.' }),
    ),
    links,
    el('div', { className: 'desktop-trust' },
      welcome && !!files.length && el('p', { className: 'desktop-note',
        text: 'Unsigned beta installers. On Linux, mark the AppImage as executable before opening it.' }),
      el('a', { className: 'privacy-link', text: 'Code signing policy', attrs: { href: '/code-signing.html' } }),
    ),
  );
}
