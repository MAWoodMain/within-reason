import { desktopDownloadPanel, detectHostPlatform } from '../desktop.js';
import { el, makeCopyButton } from '../dom.js';

export const LAUNCHER_WINDOWS_DOWNLOAD_PATH =
  '/downloads/within-reason-launcher-windows-amd64.exe';
export const LAUNCHER_LINUX_DOWNLOAD_PATH =
  '/downloads/within-reason-launcher-linux-amd64';
export const LAUNCHER_STATE_STORAGE_KEY = 'within_reason_launcher_state';

export interface LauncherInstallState {
  status: 'unknown' | 'downloaded' | 'verified';
  version?: string | null;
  outdated?: boolean;
}

function resolveLocalStorage(): Storage | undefined {
  if (typeof window !== 'undefined' && window.localStorage) {
    return window.localStorage;
  }
  if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis) {
    return (globalThis as { localStorage?: Storage }).localStorage;
  }
  return undefined;
}

export function loadLauncherState(): LauncherInstallState {
  try {
    const storage = resolveLocalStorage();
    if (!storage) return { status: 'unknown' };
    const raw = storage.getItem(LAUNCHER_STATE_STORAGE_KEY);
    if (!raw) return { status: 'unknown' };
    const parsed = JSON.parse(raw) as Partial<LauncherInstallState>;
    if (
      parsed &&
      (parsed.status === 'unknown' ||
        parsed.status === 'downloaded' ||
        parsed.status === 'verified')
    ) {
      return {
        status: parsed.status,
        ...(parsed.version !== undefined ? { version: parsed.version } : {}),
        ...(typeof parsed.outdated === 'boolean'
          ? { outdated: parsed.outdated }
          : {}),
      };
    }
    return { status: 'unknown' };
  } catch {
    return { status: 'unknown' };
  }
}

export function saveLauncherState(state: LauncherInstallState): void {
  try {
    const storage = resolveLocalStorage();
    if (!storage) return;
    storage.setItem(LAUNCHER_STATE_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota / private-browsing failures
  }
}

declare const __WITHIN_REASON_GIT_SHA__: string | undefined;

const LAUNCHER_REPO_URL = 'https://github.com/MAWoodMain/within-reason';
const LINUX_INSTALL_CMD =
  'chmod +x within-reason-launcher-linux-amd64 && ./within-reason-launcher-linux-amd64';

function getLauncherSourceLink(): { href: string; label: string } {
  const raw =
    typeof __WITHIN_REASON_GIT_SHA__ === 'string' &&
    __WITHIN_REASON_GIT_SHA__.trim().length > 0
      ? __WITHIN_REASON_GIT_SHA__.trim()
      : 'master';
  const safeRef = /^[0-9a-fA-F]{7,40}$/.test(raw) || raw === 'master' ? raw : 'master';
  const shortRef = /^[0-9a-fA-F]{8,40}$/.test(safeRef)
    ? safeRef.slice(0, 7)
    : safeRef;
  return {
    href: `${LAUNCHER_REPO_URL}/tree/${encodeURIComponent(safeRef)}/launcher`,
    label: `MAWoodMain/within-reason/launcher @ ${shortRef}`,
  };
}

export interface LauncherDownloadBoxOptions {
  variant?: 'panel' | 'details';
  embedded?: boolean;
  open?: boolean;
  omitDesktopOffer?: boolean;
  onToggle?: (open: boolean) => void;
}

export interface DetectedLauncherPlatform {
  platform: 'windows' | 'linux';
  supported: boolean;
  href: string;
  fileName: string;
  shortLabel: string;
}

export function detectLauncherPlatform(): DetectedLauncherPlatform {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const plat = typeof navigator !== 'undefined' ? navigator.platform : '';
  const hostPlatform = detectHostPlatform(ua);
  const isUnsupported = hostPlatform === 'unsupported';
  const isLinux =
    !isUnsupported &&
    ((/linux/i.test(ua) || /linux/i.test(plat)) && !/android/i.test(ua));

  if (isLinux) {
    return {
      platform: 'linux',
      supported: true,
      href: LAUNCHER_LINUX_DOWNLOAD_PATH,
      fileName: 'within-reason-launcher-linux-amd64',
      shortLabel: 'Linux',
    };
  }

  return {
    platform: 'windows',
    supported: !isUnsupported,
    href: LAUNCHER_WINDOWS_DOWNLOAD_PATH,
    fileName: 'within-reason-launcher-windows-amd64.exe',
    shortLabel: 'Windows',
  };
}

function buildLauncherGuide(): HTMLDivElement {
  const guide = el('div', { className: 'launcher-guide' });

  guide.append(
    el(
      'div',
      { className: 'launcher-guide-section' },
      el('h3', {
        className: 'launcher-guide-heading',
        text: 'How the lightweight launcher works',
      }),
      el('p', {
        className: 'launcher-guide-text',
        text: 'Beyond All Reason’s built-in lobby cannot connect directly to custom web-hosted rooms or mid-game replay-resume servers. The Within Reason Launcher (~5.5 MB single-file helper) bridges both Custom Lobbies and Replay Resume to your existing stock BAR install—automatically fetching missing maps, game versions, and custom unit packs into its own isolated cache without modifying your stock BAR files or settings.',
      }),
    ),
    el(
      'div',
      { className: 'launcher-guide-section' },
      el('h3', {
        className: 'launcher-guide-heading',
        text: 'One-time installation',
      }),
      el(
        'ol',
        { className: 'launcher-guide-steps' },
        el('li', {
          text: 'Windows: Download the .exe below and double-click it once (if Windows SmartScreen appears, click More info → Run anyway). It copies itself to AppData and registers within-reason:// links automatically—no terminal needed.',
        }),
        el('li', {
          text: 'Linux: Download the Linux binary below and run the one-line terminal command once to install to ~/.local/bin and register within-reason:// links.',
        }),
      ),
    ),
    el(
      'div',
      { className: 'launcher-guide-section' },
      el('h3', {
        className: 'launcher-guide-heading',
        text: 'How to use it',
      }),
      el('p', {
        className: 'launcher-guide-text',
        text: 'Join a room, claim a slot, and click Ready. When the host starts the match, click Launch BAR—the launcher prepares required maps/custom units and opens your stock BAR client directly into the game.',
      }),
    ),
  );

  return guide;
}

export interface LauncherHelpNotice {
  tone: 'info' | 'warning';
  text: string;
}

function buildLauncherDownloadBody(
  className: string,
  options?: {
    showLightweightLauncher?: boolean;
    downloadsUnlocked?: boolean;
    omitDesktopOffer?: boolean;
    notice?: LauncherHelpNotice;
  },
): HTMLDivElement {
  const body = el('div', { className });
  const locked = options?.downloadsUnlocked === false;
  const unsupported = detectHostPlatform() === 'unsupported';

  if (options?.notice?.text) {
    body.append(
      el('div', {
        className: `launcher-help-notice tone-${options.notice.tone}`,
        text: options.notice.text,
        attrs: {
          role: options.notice.tone === 'warning' ? 'alert' : 'status',
        },
      }),
    );
  }

  const desktopLink = options?.omitDesktopOffer ? null : desktopDownloadPanel('compact');
  if (desktopLink) body.append(desktopLink);
  if (!options?.showLightweightLauncher) return body;

  if (unsupported && !desktopLink) {
    body.append(
      el('p', {
        className: 'desktop-unsupported-note',
        text: 'Desktop & launcher require Windows or Linux x64.',
        attrs: { role: 'note' },
      }),
    );
  }

  if (desktopLink) {
    body.append(el('p', {
      className: 'launcher-guide-text',
      text: 'Desktop handles browser launches by default and removes the standard lightweight launcher on first run. Only install the launcher below if you play without Desktop.',
    }));
  }

  if (locked) {
    body.append(
      el('p', {
        className: 'launcher-unlock-notice',
        text: 'Sign in to unlock direct launcher downloads.',
      }),
    );
  }

  const makeDownloadBtn = (label: string, href: string, fileName: string) => {
    const link = el('a', {
      className: `btn btn-secondary btn-sm${locked ? ' is-disabled' : ''}`,
      text: label,
      attrs: {
        href,
        download: fileName,
        ...(locked
          ? {
              'aria-disabled': 'true',
              tabindex: '-1',
              title: 'Sign in to unlock direct downloads',
            }
          : {}),
      },
    });
    if (locked) {
      link.addEventListener('click', (e) => {
        e.preventDefault();
      });
    }
    return link;
  };

  body.append(
    buildLauncherGuide(),
    el(
      'div',
      { className: 'launcher-download-links' },
      makeDownloadBtn(
        'Windows (.exe)',
        LAUNCHER_WINDOWS_DOWNLOAD_PATH,
        'within-reason-launcher-windows-amd64.exe',
      ),
      makeDownloadBtn(
        'Linux (amd64)',
        LAUNCHER_LINUX_DOWNLOAD_PATH,
        'within-reason-launcher-linux-amd64',
      ),
    ),
    el(
      'div',
      { className: 'launcher-cmd-group' },
      el('span', {
        className: 'cli-label',
        text: 'Linux one-time setup:',
      }),
      el(
        'div',
        { className: 'cli-row' },
        el(
          'pre',
          { className: 'cli-pre' },
          el('code', { text: LINUX_INSTALL_CMD }),
        ),
        makeCopyButton(LINUX_INSTALL_CMD, 'Copy Linux setup command'),
      ),
    ),
    (() => {
      const src = getLauncherSourceLink();
      return el(
        'div',
        { className: 'launcher-source-row' },
        el('span', { className: 'launcher-source-label', text: 'Source code:' }),
        el('a', {
          className: 'launcher-source-link',
          text: src.label,
          attrs: {
            href: src.href,
            target: '_blank',
            rel: 'noopener noreferrer',
          },
        }),
      );
    })(),
  );

  return body;
}

export function buildLauncherHelpModalBody(options?: {
  showLightweightLauncher?: boolean;
  downloadsUnlocked?: boolean;
  omitDesktopOffer?: boolean;
  notice?: LauncherHelpNotice;
}): HTMLElement {
  return buildLauncherDownloadBody('launcher-help-modal-body', options);
}

export function buildLauncherDownloadBox(
  options?: LauncherDownloadBoxOptions,
): HTMLElement {
  const isPanel = options?.variant === 'panel' || options?.embedded === true;

  if (isPanel) {
    const section = el('section', {
      className: 'panel launcher-download-panel',
      attrs: { 'aria-labelledby': 'launcher-download-heading' },
    });
    const header = el(
      'div',
      { className: 'launcher-panel-header' },
      el('h2', {
        className: 'panel-title',
        text: 'Launcher Download & Setup',
        attrs: { id: 'launcher-download-heading' },
      }),
      el('span', {
        className: 'launcher-panel-badge',
        text: 'Windows / Linux',
      }),
    );
    section.append(header, buildLauncherDownloadBody('launcher-download-panel-body', {
      showLightweightLauncher: true,
      omitDesktopOffer: options?.omitDesktopOffer,
    }));
    return section;
  }

  const details = el('details', {
    className: 'launcher-download-box',
    attrs: options?.open ? { open: '' } : undefined,
  });

  if (options?.onToggle) {
    details.addEventListener('toggle', () => {
      options.onToggle?.(details.open);
    });
  }

  const summary = el('summary', {
    className: 'launcher-download-summary',
    text: 'Launcher Download & Setup Guide (Windows / Linux)',
  });

  details.append(summary, buildLauncherDownloadBody('launcher-download-body', {
    showLightweightLauncher: true,
    omitDesktopOffer: options?.omitDesktopOffer,
  }));
  return details;
}
