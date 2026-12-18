import { el, makeCopyButton } from '../dom.js';

export const LAUNCHER_WINDOWS_DOWNLOAD_PATH =
  '/downloads/bar-resume-launcher-windows-amd64.exe';
export const LAUNCHER_LINUX_DOWNLOAD_PATH =
  '/downloads/bar-resume-launcher-linux-amd64';

const WINDOWS_INSTALL_CMD = '.\\bar-resume-launcher-windows-amd64.exe install-uri';
const LINUX_INSTALL_CMD =
  'chmod +x bar-resume-launcher-linux-amd64 && ./bar-resume-launcher-linux-amd64 install-uri';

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
          text: 'Download the binary for your OS below and keep it in a permanent folder (e.g. C:\\BAR-Resume\\ or ~/.local/bin/).',
        }),
        el('li', {
          text: 'Run the install-uri command below once to register bar-resume:// links in your browser (on Windows SmartScreen, click More info → Run anyway).',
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
        text: 'Windows PowerShell:',
      }),
      el(
        'div',
        { className: 'cli-row' },
        el(
          'pre',
          { className: 'cli-pre' },
          el('code', { text: WINDOWS_INSTALL_CMD }),
        ),
        makeCopyButton(WINDOWS_INSTALL_CMD, 'Copy Windows install-uri command'),
      ),
    ),
    el(
      'div',
      { className: 'launcher-cmd-group' },
      el('span', {
        className: 'cli-label',
        text: 'Linux terminal:',
      }),
      el(
        'div',
        { className: 'cli-row' },
        el(
          'pre',
          { className: 'cli-pre' },
          el('code', { text: LINUX_INSTALL_CMD }),
        ),
        makeCopyButton(LINUX_INSTALL_CMD, 'Copy Linux install-uri command'),
      ),
    ),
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
    text: 'Get Launcher (Windows / Linux)',
  });

  details.append(summary, buildLauncherDownloadBody('launcher-download-body'));
  return details;
}
