// Міст між маленьким вікном і головним процесом.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('ytapp', {
  openMusic: () => ipcRenderer.invoke('open:music'),
  checkUpdate: () => ipcRenderer.invoke('upd:check'),
  installUpdate: u => ipcRenderer.invoke('upd:install', u)
});
