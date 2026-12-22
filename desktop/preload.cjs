'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktop', {
  status: () => ipcRenderer.invoke('desktop:status'),
  connect: origin => ipcRenderer.invoke('desktop:connect', origin),
  library: () => ipcRenderer.invoke('desktop:library'),
  folder: () => ipcRenderer.invoke('desktop:folder'),
  register: () => ipcRenderer.invoke('desktop:register'),
  play: (map, side) => ipcRenderer.invoke('desktop:play', { map, side }),
});
