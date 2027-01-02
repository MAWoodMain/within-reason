import { el, makeCopyButton } from './dom.js';
import { isDesktopClient as matchesDesktop } from '@within-reason/shared';

export const DESKTOP_BANNER_DISMISSED_KEY = 'within_reason_desktop_banner_dismissed';

export type HostPlatform = 'windows' | 'linux' | 'unsupported' | 'unknown';

// A presentation hint only. Authentication, permissions and launch tokens still
// come from the same server routes as any other browser.
export function isDesktopClient(userAgent = globalThis.navigator?.userAgent ?? ''): boolean {
  return matchesDesktop(userAgent);
}

export function detectHostPlatform(userAgent = globalThis.navigator?.userAgent ?? ''): HostPlatform {
  if (/Android|iPhone|iPad|iPod|Macintosh|Mac OS X/i.test(userAgent)) return 'unsupported';
  if (/Linux/i.test(userAgent)) return 'linux';
  if (/Windows/i.test(userAgent)) return 'windows';
  return 'unknown';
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

export interface DesktopDownloadPanelOptions {
  dismissible?: boolean;
  onDismiss?: () => void;
}

export function desktopDownloadPanel(
  variant: 'welcome' | 'compact',
  options?: DesktopDownloadPanelOptions,
): HTMLElement | null {
  if (!hasDesktopDownloads()) return null;
  const welcome = variant === 'welcome';
  const ua = globalThis.navigator?.userAgent || '';
  const hostPlatform = detectHostPlatform(ua);
  const unsupported = hostPlatform === 'unsupported';
  const links = el('div', { className: 'desktop-actions' });
  const files = orderedInstallers(packages(), ua);
  files.forEach(({ name, bytes }, i) => {
    const isLinuxFile = name.endsWith('.AppImage');
    const platform = isLinuxFile ? 'Linux' : 'Windows';
    const isPrimary =
      !unsupported &&
      (hostPlatform === 'unknown'
        ? i === 0
        : isLinuxFile
          ? hostPlatform === 'linux'
          : hostPlatform === 'windows');
    links.append(el('a', {
      className: 'btn ' + (isPrimary ? 'btn-primary' : 'btn-secondary'),
      attrs: { href: '/desktop/' + name, download: name },
    }, el('span', { text: 'Download for ' + platform }),
    el('span', { className: 'desktop-file-size', text: 'x64 · ' + Math.ceil(bytes / 1048576) + ' MiB' })));
  });
  const external = desktopDownloadUrl(import.meta.env.VITE_DESKTOP_DOWNLOAD_URL);
  if (!files.length && external) links.append(el('a', {
    className: 'btn ' + (unsupported ? 'btn-secondary' : 'btn-primary'),
    text: 'Download Within Reason Desktop',
    attrs: { href: external, target: '_blank', rel: 'noopener noreferrer' },
  }));

  const linuxFile = files.find((f) => f.name.endsWith('.AppImage'));
  const chmodCommand = linuxFile
    ? `chmod +x ${linuxFile.name} && ./${linuxFile.name}`
    : 'chmod +x Within-Reason-*.AppImage';

  const trust = el('div', { className: 'desktop-trust' });
  if (welcome || files.length > 0) {
    trust.append(el('p', {
      className: 'desktop-note',
      text: 'Unsigned beta installers. On Windows, if SmartScreen appears, click More info → Run anyway. On Linux, mark the AppImage as executable before opening it.',
    }));
  }
  if ((welcome || hostPlatform === 'linux') && linuxFile) {
    trust.append(
      el('div', { className: 'desktop-linux-cmd' },
        el('pre', { className: 'cli-pre' }, el('code', { text: chmodCommand })),
        makeCopyButton(chmodCommand, 'Copy Linux AppImage setup command'),
      ),
    );
  }
  trust.append(el('a', { className: 'privacy-link', text: 'Code signing policy', attrs: { href: '/code-signing.html' } }));

  const section = el('section', { className: 'panel desktop-offer desktop-' + variant },
    el('div', { className: 'desktop-intro' },
      el('div', { className: 'desktop-eyebrow-row' },
        el('span', { className: 'account-eyebrow', text: unsupported ? 'Windows & Linux x64 · Desktop beta' : 'Recommended · Desktop beta' }),
      ),
      el('h2', { text: 'Within Reason Desktop' }),
      el('p', { text: (welcome
        ? 'Play online, try Tower Defense offline or host a LAN duel. Desktop installs BAR or finds your existing engine.'
        : 'Play online and offline in one app.') +
        ' Desktop also serves as your launcher for invite links and browser lobbies. Open it once after installation to enable game links.' }),
      unsupported && el('p', {
        className: 'desktop-unsupported-note',
        text: 'Desktop & launcher require Windows or Linux x64.',
        attrs: { role: 'note' },
      }),
    ),
    links,
    trust,
  );

  if (options?.dismissible) {
    const dismissBtn = el('button', {
      className: 'btn btn-ghost btn-xs desktop-dismiss-btn',
      text: '×',
      attrs: {
        type: 'button',
        'aria-label': 'Dismiss Desktop download banner',
        title: 'Dismiss',
      },
    });
    dismissBtn.addEventListener('click', () => {
      options.onDismiss?.();
      section.remove();
    });
    section.querySelector('.desktop-eyebrow-row')?.append(dismissBtn);
  }

  return section;
}
