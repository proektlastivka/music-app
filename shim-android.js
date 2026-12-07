// Шим для Android (Capacitor). Дає той самий API window.ytapp, що й preload.js в ПК-версії.
// У ПК-версії window.ytapp вже є (з preload.js), тому цей файл нічого не змінює.
(function () {
  if (window.ytapp) return;

  // Версія застосунку. GitHub Actions підставляє сюди номер тега при кожному релізі.
  const APP_VERSION = '1.0.0';
  const REPO = 'proektlastivka/music-app';
  const SCOPE = 'https://www.googleapis.com/auth/youtube.readonly';

  const P = () => window.Capacitor.Plugins;
  const getPref = async key => (await P().Preferences.get({ key })).value || '';
  const setPref = (key, value) => P().Preferences.set({ key, value });
  const delPref = key => P().Preferences.remove({ key });

  // Запити йдуть через нативний HTTP-клієнт Capacitor (CapacitorHttp), тому CORS не заважає
  const postForm = async (url, params) => {
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(params)
    });
    return r.json().catch(() => ({}));
  };
  const sleep = ms => new Promise(res => setTimeout(res, ms));

  let access = null, exp = 0;

  async function refreshAccess() {
    const cid = await getPref('cid'), sec = await getPref('sec'), rt = await getPref('rt');
    if (!cid || !sec) throw new Error('NO_CONFIG');
    if (!rt) throw new Error('AUTH');
    const j = await postForm('https://oauth2.googleapis.com/token', {
      client_id: cid, client_secret: sec, refresh_token: rt, grant_type: 'refresh_token'
    });
    if (!j.access_token) throw new Error('AUTH');
    access = j.access_token;
    exp = Date.now() + (Number(j.expires_in) - 60) * 1000;
    return access;
  }

  // Вхід за кодом: користувач вводить код на google.com/device (з будь-якого браузера)
  function showCode(userCode, url) {
    let ov = document.getElementById('codeOv');
    if (!ov) {
      ov = document.createElement('div');
      ov.id = 'codeOv';
      ov.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.85);display:flex;align-items:center;justify-content:center;z-index:99;padding:20px;text-align:center;color:#fff;font-family:system-ui';
      document.body.appendChild(ov);
    }
    ov.innerHTML = `<div><p>Відкрийте у браузері:<br><b style="font-size:18px">${url}</b></p>
      <p>і введіть код:</p><p style="font-size:34px;letter-spacing:4px;font-weight:bold">${userCode}</p>
      <p style="color:#aaa">Після підтвердження застосунок увійде автоматично.</p></div>`;
    ov.hidden = false;
  }
  const hideCode = () => { const ov = document.getElementById('codeOv'); if (ov) ov.hidden = true; };

  const ytapp = {
    getCfg: async () => ({
      client_id: await getPref('cid'),
      hasSecret: !!(await getPref('sec')),
      signedIn: !!(await getPref('rt'))
    }),

    setCfg: async ({ client_id, client_secret }) => {
      await setPref('cid', client_id.trim());
      if (client_secret) await setPref('sec', client_secret.trim());
      return true;
    },

    login: async () => {
      const cid = await getPref('cid'), sec = await getPref('sec');
      if (!cid || !sec) throw new Error('NO_CONFIG');
      const dc = await postForm('https://oauth2.googleapis.com/device/code', { client_id: cid, scope: SCOPE });
      if (!dc.device_code) throw new Error(dc.error_description || 'Не вдалося отримати код входу');
      showCode(dc.user_code, dc.verification_url);
      const end = Date.now() + Number(dc.expires_in) * 1000;
      try {
        while (Date.now() < end) {
          await sleep((Number(dc.interval) || 5) * 1000);
          const r = await postForm('https://oauth2.googleapis.com/token', {
            client_id: cid, client_secret: sec, device_code: dc.device_code,
            grant_type: 'urn:ietf:params:oauth:grant-type:device_code'
          });
          if (r.access_token) {
            await setPref('rt', r.refresh_token);
            access = r.access_token;
            exp = Date.now() + (Number(r.expires_in) - 60) * 1000;
            return true;
          }
          if (r.error === 'authorization_pending' || r.error === 'slow_down') continue;
          throw new Error(r.error_description || r.error || 'Помилка входу');
        }
        throw new Error('Час для входу минув, спробуйте ще раз');
      } finally { hideCode(); }
    },

    logout: async () => { await delPref('rt'); access = null; exp = 0; return true; },

    token: async () => {
      if (access && Date.now() < exp) return access;
      return refreshAccess();
    },

    checkUpdate: async () => {
      // Читаємо сторінки github.com, а не api.github.com: на API є ліміт запитів з IP
      const page = await fetch(`https://github.com/${REPO}/releases/latest`);
      if (!page.ok) throw new Error('GitHub відповів ' + page.status);
      const m = (await page.text()).match(new RegExp(`/${REPO}/releases/tag/([^"?#<\\s]+)`));
      if (!m) throw new Error('Не знайдено останній реліз');
      const tag = m[1];
      const ex = await fetch(`https://github.com/${REPO}/releases/expanded_assets/${tag}`);
      const html = ex.ok ? await ex.text() : '';
      const files = [...html.matchAll(new RegExp(`href="/${REPO}/releases/download/${tag}/([^"?#]+)"`, 'g'))].map(x => x[1]);
      const latest = tag.replace(/^v/, '');
      const apk = files.find(f => /\.apk$/i.test(decodeURIComponent(f)));
      const isNewer = (a, b) => {
        const pa = a.split('.').map(Number), pb = b.split('.').map(Number);
        for (let i = 0; i < 3; i++) {
          if ((pa[i] || 0) > (pb[i] || 0)) return true;
          if ((pa[i] || 0) < (pb[i] || 0)) return false;
        }
        return false;
      };
      return {
        current: APP_VERSION, latest,
        hasUpdate: !!apk && isNewer(latest, APP_VERSION),
        url: apk ? `https://github.com/${REPO}/releases/download/${tag}/${apk}` : '',
        name: apk ? decodeURIComponent(apk) : ''
      };
    },

    // Відкриває завантаження APK у системному браузері; далі Android пропонує встановити
    installUpdate: async ({ url }) => {
      await P().Browser.open({ url });
      return url;
    }
  };

  window.ytapp = ytapp;
})();
