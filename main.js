// Головний процес: вікно, OAuth (Desktop app, loopback) та збереження токенів.
const { app, BrowserWindow, ipcMain, shell, session, safeStorage } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');

const SCOPE = 'https://www.googleapis.com/auth/youtube.readonly';

/* ---------- Конфіг на диску (секрети зашифровані через safeStorage) ---------- */
const cfgPath = () => path.join(app.getPath('userData'), 'config.json');
function readCfg() {
  try { return JSON.parse(fs.readFileSync(cfgPath(), 'utf8')); } catch { return {}; }
}
function writeCfg(c) {
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  fs.writeFileSync(cfgPath(), JSON.stringify(c, null, 2));
}
const enc = s => safeStorage.encryptString(s).toString('base64');
const dec = s => safeStorage.decryptString(Buffer.from(s, 'base64'));

function getClientSecret() {
  const c = readCfg();
  return c.sec ? dec(c.sec) : null;
}
function getRefresh() {
  const c = readCfg();
  return c.rt ? dec(c.rt) : null;
}
function saveRefresh(t) {
  const c = readCfg(); c.rt = enc(t); writeCfg(c);
}

/* ---------- Access token ---------- */
let access = null, exp = 0;

async function tokenRequest(params) {
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params)
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error_description || j.error || 'token error');
  return j;
}

async function getAccessToken() {
  if (access && Date.now() < exp) return access;
  const c = readCfg();
  const rt = getRefresh();
  const secret = getClientSecret();
  if (!c.client_id || !secret) throw new Error('NO_CONFIG');
  if (!rt) throw new Error('AUTH');
  try {
    const j = await tokenRequest({
      client_id: c.client_id, client_secret: secret,
      refresh_token: rt, grant_type: 'refresh_token'
    });
    access = j.access_token;
    exp = Date.now() + (Number(j.expires_in) - 60) * 1000;
    return access;
  } catch (e) {
    throw new Error('AUTH'); // refresh token відкликано або недійсний
  }
}

/* ---------- Вхід: системний браузер + локальний callback на 127.0.0.1 ---------- */
// Google не дозволяє входити у вбудованому вікні, тому відкривається браузер
// лише для першого входу. Після цього токен зберігається і браузер не потрібен.
function login() {
  return new Promise((resolve, reject) => {
    const c = readCfg();
    const secret = getClientSecret();
    if (!c.client_id || !secret) return reject(new Error('NO_CONFIG'));

    const verifier = crypto.randomBytes(32).toString('base64url');
    const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
    const state = crypto.randomBytes(16).toString('hex');
    let redirect = '';

    const server = http.createServer(async (req, res) => {
      const u = new URL(req.url, 'http://127.0.0.1');
      if (u.pathname !== '/callback') { res.statusCode = 404; res.end(); return; }
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.end('<h3>Готово. Можна повернутися до застосунку Music.</h3>');
      server.close();

      const code = u.searchParams.get('code');
      if (!code || u.searchParams.get('state') !== state) return reject(new Error('Вхід скасовано'));
      try {
        const j = await tokenRequest({
          client_id: c.client_id, client_secret: secret, code,
          code_verifier: verifier, grant_type: 'authorization_code', redirect_uri: redirect
        });
        if (!j.refresh_token) throw new Error('Google не повернув refresh token. Спробуйте ще раз.');
        saveRefresh(j.refresh_token);
        access = j.access_token;
        exp = Date.now() + (Number(j.expires_in) - 60) * 1000;
        resolve();
      } catch (e) { reject(e); }
    });

    server.listen(0, '127.0.0.1', () => {
      redirect = `http://127.0.0.1:${server.address().port}/callback`;
      const url = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
        client_id: c.client_id, redirect_uri: redirect, response_type: 'code', scope: SCOPE,
        state, code_challenge: challenge, code_challenge_method: 'S256',
        access_type: 'offline', prompt: 'consent'
      });
      shell.openExternal(url);
    });
  });
}

/* ---------- Оновлення з GitHub Releases ---------- */
const REPO = 'proektlastivka/music-app';
function isNewer(a, b) {
  const pa = a.split('.').map(Number), pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) > (pb[i] || 0)) return true;
    if ((pa[i] || 0) < (pb[i] || 0)) return false;
  }
  return false;
}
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

/* ---------- IPC ---------- */
ipcMain.handle('cfg:get', () => {
  const c = readCfg();
  return { client_id: c.client_id || '', hasSecret: !!c.sec, signedIn: !!c.rt };
});
ipcMain.handle('cfg:set', (_e, { client_id, client_secret }) => {
  const c = readCfg();
  c.client_id = client_id.trim();
  if (client_secret) c.sec = enc(client_secret.trim());
  writeCfg(c);
  return true;
});
ipcMain.handle('auth:login', () => login());
ipcMain.handle('auth:logout', () => {
  const c = readCfg(); delete c.rt; writeCfg(c);
  access = null; exp = 0;
  return true;
});
ipcMain.handle('api:token', () => getAccessToken());

/* ---------- Локальний http-сервер для інтерфейсу ---------- */
// Завантажуємо UI з http://127.0.0.1, а не з file://, бо YouTube-плеєр
// без нормального джерела відмовляє (помилка 153).
let appUrl = '';
function startLocalServer() {
  return new Promise(resolve => {
    const file = path.join(__dirname, 'index.html');
    const srv = http.createServer((req, res) => {
      const target = req.url.startsWith('/shim-android.js')
        ? path.join(__dirname, 'shim-android.js') : file;
      fs.readFile(target, (err, data) => {
        if (err) { res.statusCode = 500; return res.end(); }
        res.setHeader('Content-Type', target.endsWith('.js') ? 'text/javascript; charset=utf-8' : 'text/html; charset=utf-8');
        res.end(data);
      });
    });
    srv.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${srv.address().port}/`));
  });
}

/* ---------- Вікно ---------- */
function createWindow() {
  const win = new BrowserWindow({
    width: 1100, height: 760, backgroundColor: '#0f0f0f', title: 'Music',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  win.setMenuBarVisibility(false);
  win.loadURL(appUrl);
}

app.whenReady().then(async () => {
  appUrl = await startLocalServer();
  // Запити до YouTube мають Referer, що збігається з адресою застосунку.
  session.defaultSession.webRequest.onBeforeSendHeaders(
    { urls: ['https://www.youtube.com/*', 'https://*.youtube.com/*'] },
    (details, cb) => {
      details.requestHeaders['Referer'] = appUrl;
      cb({ requestHeaders: details.requestHeaders });
    }
  );
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => app.quit());
