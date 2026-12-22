'use strict';
const { ipcRenderer } = require('electron');

// Let the lobby handle disabled links and second-launch confirmation first.
window.addEventListener('click', event => {
  const link = event.target.closest?.('a[href]');
  if (!link || link.protocol !== 'within-reason:' || event.defaultPrevented) return;
  event.preventDefault();
  if (event.isTrusted) ipcRenderer.send('desktop:join', link.href);
});
