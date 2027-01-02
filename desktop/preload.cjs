'use strict';
const { contextBridge, ipcRenderer } = require('electron');

// The remote lobby gets a different preload with no access to these methods.
const actions = [
  'settings', 'scope', 'pickBarFolder', 'importSettings', 'status', 'scan', 'connect',
  'openHome', 'openLobby', 'cancelReconnect', 'library', 'folder', 'register',
  'play', 'replay', 'lan', 'invite', 'install', 'cancel', 'clearInstallStatus',
  'managed', 'updates', 'installOnExit', 'check', 'cancelUpdate', 'upgrade',
  'minimizeOnLaunch',
];
const api = Object.fromEntries(actions.map(name => [name, (...args) => ipcRenderer.invoke('desktop:' + name, ...args)]));
api.onChange = callback => { ipcRenderer.on('desktop:change', (_, state) => callback(state)); };
api.onPage = callback => { ipcRenderer.on('desktop:page', (_, page) => callback(page)); };
contextBridge.exposeInMainWorld('desktop', api);
