'use strict';
const { ipcRenderer } = require('electron');

// Handle the existing Field guide links before the website opens its fallback
// panel. The main process chooses the destination, never the page.
window.addEventListener('click', event => {
  if (!event.isTrusted || event.defaultPrevented) return;
  const link = event.target.closest?.('a[href]');
  if (link?.href !== location.origin + '/#guide') return;
  event.preventDefault();
  event.stopImmediatePropagation();
  ipcRenderer.send('desktop:guide');
}, true);

// Let the lobby handle disabled links and second-launch confirmation first.
window.addEventListener('click', event => {
  const link = event.target.closest?.('a[href]');
  if (!link || link.protocol !== 'within-reason:' || event.defaultPrevented) return;
  event.preventDefault();
  if (event.isTrusted) ipcRenderer.send('desktop:join', link.href);
});
