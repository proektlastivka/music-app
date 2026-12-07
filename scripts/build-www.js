// Копіює веб-частину застосунку в папку www/ для Capacitor (Android).
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const out = path.join(root, 'www');
fs.mkdirSync(out, { recursive: true });
for (const f of ['index.html', 'shim-android.js']) {
  fs.copyFileSync(path.join(root, f), path.join(out, f));
}
console.log('www/ готова');
