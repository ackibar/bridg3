require('../ortak/test-kip-bizim'); // bizim kipi değerlerini denetler; kipi kendisi ayarlar (ortak/test-kip-bizim.js)
// Windows'ta "kopru durum": process.getuid yok, servis launchd'de değil. Mac'te çalışan Node'da win32 benzetilir
// (önyükleme betiği platformu win32 yapar ve getuid'i siler). node --test yerel/durum-win.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const kur = () => {
  const ev = fs.mkdtempSync(path.join(os.tmpdir(), 'kopru-durum-win-'));
  const dizin = path.join(ev, '.cihaz-koprusu');
  fs.mkdirSync(dizin);
  fs.writeFileSync(path.join(dizin, 'ayar.json'), JSON.stringify({ anahtar: 'deneme', cihaz: 'Deneme', sunucu: 'http://127.0.0.1:9' }));
  const onyukleme = path.join(ev, 'win32-benzetim.js');
  fs.writeFileSync(onyukleme, "Object.defineProperty(process, 'platform', { value: 'win32' });\ndelete process.getuid;\n");
  const appdata = path.join(ev, 'AppData', 'Roaming');
  const durum = () => spawnSync(process.execPath, ['--require', onyukleme, path.join(__dirname, 'kopru.js'), 'durum'], {
    encoding: 'utf8',
    env: { ...process.env, KOPRU_DENEME_WIN_SUREC: '0', HOME: ev, USERPROFILE: ev, APPDATA: appdata, LOCALAPPDATA: path.join(ev, 'Local') },
  });
  const vbs = path.join(appdata, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'kopru-servis.vbs');
  return { ev, durum, vbs, bitir: () => fs.rmSync(ev, { recursive: true, force: true }) };
};

test('win32: durum getuid hatası vermez; servis kurulu değilse bunu söyler', () => {
  const t = kur();
  try {
    const r = t.durum();
    assert.equal(r.status, 0, r.stderr);
    assert.doesNotMatch(r.stdout + r.stderr, /getuid/);
    assert.match(r.stdout, /servis: kurulu değil \(kopru kur\)/);
  } finally { t.bitir(); }
});

test('win32: Başlangıç klasöründe kopru-servis.vbs varsa kurulu; süreç yoksa çalışmıyor', () => {
  const t = kur();
  try {
    fs.mkdirSync(path.dirname(t.vbs), { recursive: true });
    fs.writeFileSync(t.vbs, 'x');
    const r = t.durum();
    assert.equal(r.status, 0, r.stderr);
    assert.doesNotMatch(r.stdout + r.stderr, /getuid/);
    assert.match(r.stdout, /servis: çalışmıyor/);
    assert.doesNotMatch(r.stdout, /sunucu:/);
  } finally { t.bitir(); }
});
