import { el } from './dom.js';

// A presentation hint only. Authentication, permissions and launch tokens still
// come from the same server routes as any other browser.
export function isDesktopClient(userAgent = globalThis.navigator?.userAgent ?? ''): boolean {
  return /(?:^|\s)WithinReasonDesktop\/\d+(?:\.\d+)*(?:\s|$)/.test(userAgent);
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

export function desktopDownloadLink(): HTMLAnchorElement | null {
  const href = desktopDownloadUrl(import.meta.env.VITE_DESKTOP_DOWNLOAD_URL);
  return href ? el('a', {
    className: 'btn btn-secondary btn-sm',
    text: 'Download Within Reason Desktop',
    attrs: { href, target: '_blank', rel: 'noopener noreferrer' },
  }) : null;
}
