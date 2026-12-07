// Міст між сторінкою YouTube Music і головним процесом.
// Додає кнопку «⬇ Оновити» поверх сторінки.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('ytapp', {
  checkUpdate: () => ipcRenderer.invoke('upd:check'),
  installUpdate: u => ipcRenderer.invoke('upd:install', u)
});

function addUpdateButton() {
  if (document.getElementById('ytapp-upd')) return;
  const btn = document.createElement('button');
  btn.id = 'ytapp-upd';
  btn.textContent = '⬇ Оновити';
  btn.style.cssText = 'position:fixed;right:16px;bottom:96px;z-index:99999;padding:8px 14px;' +
    'border:none;border-radius:18px;background:#272727;color:#fff;font:600 13px system-ui;cursor:pointer;opacity:.85';
  btn.onmouseenter = () => { btn.style.opacity = '1'; };
  btn.onmouseleave = () => { btn.style.opacity = '.85'; };
  btn.onclick = async () => {
    btn.disabled = true;
    try {
      const info = await window.ytapp.checkUpdate();
      if (!info.hasUpdate) { alert(`У вас найновіша версія (${info.current}).`); return; }
      if (!confirm(`Доступна версія ${info.latest} (зараз ${info.current}). Завантажити?`)) return;
      await window.ytapp.installUpdate({ url: info.url, name: info.name });
      alert('Файл завантажено в папку застосунку. Закрийте застосунок і запустіть новий .exe.');
    } catch (e) {
      alert('Оновлення: ' + e.message);
    } finally {
      btn.disabled = false;
    }
  };
  document.body.appendChild(btn);
}

window.addEventListener('DOMContentLoaded', () => {
  addUpdateButton();
  // YouTube Music змінює сторінку без перезавантаження, тому стежимо, щоб кнопка не зникла
  new MutationObserver(addUpdateButton).observe(document.body, { childList: true });
});
