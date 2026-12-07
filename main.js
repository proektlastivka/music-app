// Головний процес: відкриває YouTube Music у вікні застосунку, вхід Google всередині вікна,
// перевірка оновлень з GitHub Releases.
const { app, BrowserWindow, ipcMain, shell, session } = require('electron');
const path = require('path');
const fs = require('fs');

const REPO = 'proektlastivka/music-app';
const APP_URL = 'https://music.youtube.com';
// Google блокує вхід у вбудованих браузерах, тому для accounts.google.com підставляємо звичайний User-Agent
const GOOGLE_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:90.0) Gecko/20100101 Firefox/90.0';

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

/* ---------- Вікно ---------- */
function createWindow() {
  const win = new BrowserWindow({
    width: 1200, height: 800, backgroundColor: '#0f0f0f', title: 'Music',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  // Вхід Google відкривається в цьому ж вікні або у дочірньому вікні Google; решту посилань відкриваємо в браузері
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://accounts.google.com')) return { action: 'allow' };
    shell.openExternal(url);
    return { action: 'deny' };
  });

  win.loadURL(APP_URL);
}

app.whenReady().then(() => {
  session.defaultSession.webRequest.onBeforeSendHeaders(
    { urls: ['https://accounts.google.com/*'] },
    (details, cb) => {
      details.requestHeaders['User-Agent'] = GOOGLE_UA;
      cb({ requestHeaders: details.requestHeaders });
    }
  );
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => app.quit());
