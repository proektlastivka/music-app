// Головний процес: маленьке вікно з кнопками «Відкрити YouTube Music» (у браузері за замовчуванням)
// і «Оновити» (перевірка GitHub Releases).
const { app, BrowserWindow, ipcMain, shell } = require('electron');
const path = require('path');
const fs = require('fs');

const REPO = 'proektlastivka/music-app';
const APP_URL = 'https://music.youtube.com';

/* ---------- Оновлення з GitHub Releases ---------- */
// Читаємо сторінки github.com, а не api.github.com: на API є ліміт 60 запитів на годину з IP.
async function latestRelease() {
  const H = { 'User-Agent': 'Mozilla/5.0 music-app' };
  const page = await fetch(`https://github.com/${REPO}/releases/latest`, { headers: H });
  if (!page.ok) throw new Error('GitHub відповів ' + page.status);
  const m = (await page.text()).match(new RegExp(`/${REPO}/releases/tag/([^"?#<\\s]+)`));
  if (!m) throw new Error('Не знайдено останній реліз');
  const tag = m[1];
  const ex = await fetch(`https://github.com/${REPO}/releases/expanded_assets/${tag}`, { headers: H });
  const html = ex.ok ? await ex.text() : '';
  const files = [...html.matchAll(new RegExp(`href="/${REPO}/releases/download/${tag}/([^"?#]+)"`, 'g'))].map(x => x[1]);
  return { tag, files };
}
function isNewer(a, b) {
  const pa = a.split('.').map(Number), pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) > (pb[i] || 0)) return true;
    if ((pa[i] || 0) < (pb[i] || 0)) return false;
  }
  return false;
}
ipcMain.handle('upd:check', async () => {
  const { tag, files } = await latestRelease();
  const latest = tag.replace(/^v/, '');
  const exe = files.find(f => /\.exe$/i.test(decodeURIComponent(f)));
  const current = app.getVersion();
  return {
    current, latest,
    hasUpdate: !!exe && isNewer(latest, current),
    url: exe ? `https://github.com/${REPO}/releases/download/${tag}/${exe}` : '',
    name: exe ? decodeURIComponent(exe) : ''
  };
});
ipcMain.handle('upd:install', async (_e, { url, name }) => {
  const r = await fetch(url, { headers: { 'User-Agent': 'music-app' } });
  if (!r.ok) throw new Error('Не вдалося завантажити: ' + r.status);
  const buf = Buffer.from(await r.arrayBuffer());
  // Портативна збірка запускається з тимчасової папки, тому беремо папку оригінального exe
  const dir = process.env.PORTABLE_EXECUTABLE_DIR || path.dirname(process.execPath);
  const dest = path.join(dir, name);
  fs.writeFileSync(dest, buf);
  shell.showItemInFolder(dest);
  return dest;
});
ipcMain.handle('open:music', () => shell.openExternal(APP_URL));

/* ---------- Вікно-лаунчер ---------- */
const PAGE = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
  body{margin:0;background:#0f0f0f;color:#fff;font:600 14px system-ui;display:flex;flex-direction:column;
       gap:12px;align-items:center;justify-content:center;height:100vh}
  button{width:250px;padding:12px;border:none;border-radius:20px;background:#272727;color:#fff;
         font:600 14px system-ui;cursor:pointer}
  button:hover{background:#3a3a3a}
  button:disabled{opacity:.5}
</style></head><body>
  <h3 style="margin:0 0 4px">Music</h3>
  <button id="open">▶ Відкрити YouTube Music</button>
  <button id="upd">⬇ Оновити</button>
<script>
  document.getElementById('open').onclick = () => window.ytapp.openMusic();
  document.getElementById('upd').onclick = async () => {
    const b = document.getElementById('upd'); b.disabled = true;
    try {
      const info = await window.ytapp.checkUpdate();
      if (!info.hasUpdate) { alert('У вас найновіша версія (' + info.current + ').'); return; }
      if (!confirm('Доступна версія ' + info.latest + ' (зараз ' + info.current + '). Завантажити?')) return;
      await window.ytapp.installUpdate({ url: info.url, name: info.name });
      alert('Файл завантажено в папку застосунку. Закрийте застосунок і запустіть новий .exe.');
    } catch (e) { alert('Оновлення: ' + e.message); }
    finally { b.disabled = false; }
  };
</script></body></html>`;

function createWindow() {
  const win = new BrowserWindow({
    width: 360, height: 260, resizable: false, backgroundColor: '#0f0f0f', title: 'Music',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(PAGE));
}

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => app.quit());
