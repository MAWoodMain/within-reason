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

function buildLauncherDownloadBody(className: string): HTMLDivElement {
  const body = el('div', { className });

  body.append(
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
