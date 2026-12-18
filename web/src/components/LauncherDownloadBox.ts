import { el, makeCopyButton } from '../dom.js';

export const LAUNCHER_WINDOWS_DOWNLOAD_PATH =
  '/downloads/bar-resume-launcher-windows-amd64.exe';
export const LAUNCHER_LINUX_DOWNLOAD_PATH =
  '/downloads/bar-resume-launcher-linux-amd64';

const WINDOWS_INSTALL_CMD = '.\\bar-resume-launcher-windows-amd64.exe install-uri';
const LINUX_INSTALL_CMD =
  'chmod +x bar-resume-launcher-linux-amd64 && ./bar-resume-launcher-linux-amd64 install-uri';

export interface LauncherDownloadBoxOptions {
  open?: boolean;
  onToggle?: (open: boolean) => void;
}

export function buildLauncherDownloadBox(
  options?: LauncherDownloadBoxOptions,
): HTMLDetailsElement {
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
    text: 'First time? Download Launcher (Windows / Linux)',
  });

  const body = el('div', { className: 'launcher-download-body' });

  body.append(
    el('p', {
      className: 'hint-note',
      text: 'Download the launcher binary for your OS, move it to a permanent folder, and run the one-time setup command so Launch BAR works from your browser:',
    }),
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
        text: 'One-time setup — Windows PowerShell:',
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
        text: 'One-time setup — Linux terminal:',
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

  details.append(summary, body);
  return details;
}
