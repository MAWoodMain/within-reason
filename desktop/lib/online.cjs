'use strict';
const electron = require('electron');
const { ipcRenderer, contextBridge } = electron;

const GUIDE_HASH_RE = /^#guide(?:\/[a-zA-Z0-9._/-]{1,200})?$/;

// Handle the existing Field guide links (including deep links like /#guide/unit)
// before the website opens its fallback panel. The main process validates the hash.
window.addEventListener('click', event => {
  if (!event.isTrusted || event.defaultPrevented) return;
  const link = event.target.closest?.('a[href]');
  if (!link) return;
  let url;
  try { url = new URL(link.href, location.origin); } catch { return; }
  if (url.origin !== location.origin || url.pathname !== '/' || url.search !== '' ||
      !GUIDE_HASH_RE.test(url.hash) || url.hash.includes('..')) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  ipcRenderer.send('desktop:guide', url.hash);
}, true);

// Allow trusted-origin compatibility banners to open Settings -> Updates & Desktop directly.
window.addEventListener('click', event => {
  if (!event.isTrusted || event.defaultPrevented) return;
  const trigger = event.target.closest?.('[data-desktop-action="open-updates"], a[href="#desktop-updates"], a[href="/#desktop-updates"]');
  if (!trigger) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  ipcRenderer.send('desktop:open-updates');
}, true);

// Let the lobby handle disabled links and second-launch confirmation first.
window.addEventListener('click', event => {
  const link = event.target.closest?.('a[href]');
  if (!link || link.protocol !== 'within-reason:' || event.defaultPrevented) return;
  event.preventDefault();
  if (event.isTrusted) ipcRenderer.send('desktop:join', link.href);
});

if (contextBridge && typeof contextBridge.exposeInMainWorld === 'function') {
  contextBridge.exposeInMainWorld('withinReasonDesktop', Object.freeze({
    openUpdates: () => { ipcRenderer.send('desktop:open-updates'); },
  }));
}
