import { el, makeCopyButton } from '../dom.js';

export const LAUNCHER_WINDOWS_DOWNLOAD_PATH =
  '/downloads/bar-resume-launcher-windows-amd64.exe';
export const LAUNCHER_LINUX_DOWNLOAD_PATH =
  '/downloads/bar-resume-launcher-linux-amd64';

declare const __BAR_RESUME_GIT_SHA__: string | undefined;

const LAUNCHER_REPO_URL = 'https://github.com/MAWoodMain/bar-resume';
const LINUX_INSTALL_CMD =
  'chmod +x bar-resume-launcher-linux-amd64 && ./bar-resume-launcher-linux-amd64';

function getLauncherSourceLink(): { href: string; label: string } {
  const raw =
    typeof __BAR_RESUME_GIT_SHA__ === 'string' &&
    __BAR_RESUME_GIT_SHA__.trim().length > 0
      ? __BAR_RESUME_GIT_SHA__.trim()
      : 'master';
  const safeRef = /^[0-9a-fA-F]{7,40}$/.test(raw) || raw === 'master' ? raw : 'master';
  const shortRef = /^[0-9a-fA-F]{8,40}$/.test(safeRef)
    ? safeRef.slice(0, 7)
    : safeRef;
  return {
    href: `${LAUNCHER_REPO_URL}/tree/${encodeURIComponent(safeRef)}/launcher`,
    label: `MAWoodMain/bar-resume/launcher @ ${shortRef}`,
  };
}

export interface LauncherDownloadBoxOptions {
  variant?: 'panel' | 'details';
  embedded?: boolean;
  open?: boolean;
  onToggle?: (open: boolean) => void;
}

function buildLauncherGuide(): HTMLDivElement {
  const guide = el('div', { className: 'launcher-guide' });

  guide.append(
    el(
      'div',
      { className: 'launcher-guide-section' },
      el('h3', {
        className: 'launcher-guide-heading',
        text: 'What it is & why you need it',
      }),
      el('p', {
        className: 'launcher-guide-text',
        text: 'Beyond All Reason’s built-in lobby cannot connect directly to a mid-game replay-resume server. The BAR Resume Launcher is a small (~5.5 MB) single-file helper that bridges this web lobby to your existing stock BAR install—fetching any missing map or game version into its own cache without touching your BAR files or settings.',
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
          text: 'Windows: Download the .exe below and double-click it once (if Windows SmartScreen appears, click More info → Run anyway). It copies itself to AppData and registers bar-resume:// links automatically—no terminal needed.',
        }),
        el('li', {
          text: 'Linux: Download the Linux binary below and run the one-line terminal command once to install to ~/.local/bin and register bar-resume:// links.',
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
        text: 'Join a room, claim your original player slot, and click Ready. When the host starts the match, click Launch BAR & Join Match—the launcher handles asset prep and opens your stock BAR client directly into the resumed game.',
      }),
    ),
  );

  return guide;
}

function buildLauncherDownloadBody(className: string): HTMLDivElement {
  const body = el('div', { className });

  body.append(
    buildLauncherGuide(),
    el(
      'div',
      { className: 'launcher-download-links' },
      el('a', {
        className: 'btn btn-secondary btn-sm',
        text: 'Windows (.exe)',
        attrs: {
          href: LAUNCHER_WINDOWS_DOWNLOAD_PATH,
          download: 'bar-resume-launcher-windows-amd64.exe',
        },
      }),
      el('a', {
        className: 'btn btn-secondary btn-sm',
        text: 'Linux (amd64)',
        attrs: {
          href: LAUNCHER_LINUX_DOWNLOAD_PATH,
          download: 'bar-resume-launcher-linux-amd64',
        },
      }),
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
    section.append(header, buildLauncherDownloadBody('launcher-download-panel-body'));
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

  details.append(summary, buildLauncherDownloadBody('launcher-download-body'));
  return details;
}
