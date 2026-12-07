// Безпечний міст між інтерфейсом і головним процесом.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('ytapp', {
  getCfg: () => ipcRenderer.invoke('cfg:get'),
  setCfg: v => ipcRenderer.invoke('cfg:set', v),
  login: () => ipcRenderer.invoke('auth:login'),
  logout: () => ipcRenderer.invoke('auth:logout'),
  token: () => ipcRenderer.invoke('api:token'),
  checkUpdate: () => ipcRenderer.invoke('upd:check'),
  installUpdate: u => ipcRenderer.invoke('upd:install', u)
});
