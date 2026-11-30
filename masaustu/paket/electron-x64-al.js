// x64 paket için Electron.app: kurulu electron sürümünün darwin-x64 zip'ini resmi GitHub sürümünden (electron/electron releases) indirir,
// aynı sürümün SHASUMS256.txt dosyasıyla doğrular, önbelleğe (~/Library/Caches/bridg3-paket/, BRIDG3_ONBELLEK ile değişir) açar.
// İndirme YALNIZ paket derlemesinde yapılır; ikinci çalıştırmada önbellekten gelir. Son satır: Electron.app yolu.
//   node masaustu/paket/electron-x64-al.js [sürüm]   (paket-mac.sh BRIDG3_MIMARI=x64 iken çağırır)
// Windows paketi için (paket-win.sh): --platform win32 → electron-v<sürüm>-win32-x64.zip; SHASUMS256'ya ek olarak electron
// paketinin kendi checksums.json'ıyla da karşılaştırılır (ikisi de tutmalı). Son satır: açılan klasör (electron.exe içinde).
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const KAYNAK = 'https://github.com/electron/electron/releases/download';
const sha256 = b => crypto.createHash('sha256').update(b).digest('hex');
const zipAdi = (s, platform = 'darwin') => `electron-v${s}-${platform}-x64.zip`;
// Platforma göre: önbellek alt klasörü içinde aranan ve döndürülen yol.
const HEDEF = { darwin: 'Electron.app', win32: 'electron.exe' };
// node_modules/electron/checksums.json (npm paketiyle gelir): ikinci, bağımsız özet kaynağı; yoksa null.
function yerelOzet(dosya, oku = () => require('electron/checksums.json')) {
  try { const o = oku()[dosya]; return /^[0-9a-f]{64}$/.test(o || '') ? o : null; } catch { return null; }
}

// SHASUMS256.txt satırı: "<sha256> *<dosya>" → özet ya da null.
function ozetBul(metin, dosya) {
  for (const s of String(metin).split('\n')) {
    const m = /^([0-9a-f]{64}) [ *](.+)$/.exec(s.trim());
    if (m && m[2] === dosya) return m[1];
  }
  return null;
}

async function al({ surum, platform = 'darwin', ikinciOzet = yerelOzet, onbellek = process.env.BRIDG3_ONBELLEK || path.join(os.homedir(), 'Library', 'Caches', 'bridg3-paket'), fetch: f = globalThis.fetch, gunluk = console.error, ac = (zip, hedef) => execFileSync('/usr/bin/ditto', ['-x', '-k', zip, hedef]) } = {}) {
  if (!/^\d+\.\d+\.\d+$/.test(surum || '')) throw new Error(`gecersiz electron surumu: ${surum}`);
  if (!HEDEF[platform]) throw new Error(`desteklenmeyen platform: ${platform}`);
  const dizin = path.join(onbellek, `electron-v${surum}-${platform}-x64`);
  const uygulama = platform === 'win32' ? dizin : path.join(dizin, 'Electron.app');
  const isaret = path.join(dizin, HEDEF[platform]);
  if (platform === 'win32' && fs.existsSync(path.join(dizin, '.tamam')) && fs.existsSync(isaret)) return uygulama;
  if (fs.existsSync(path.join(dizin, '.tamam')) && fs.existsSync(uygulama)) return uygulama;
  const al1 = async url => { const y = await f(url); if (!y.ok) throw new Error(`indirilemedi ${url}: ${y.status}`); return Buffer.from(await y.arrayBuffer()); };
  const taban = `${KAYNAK}/v${surum}/`;
  gunluk(`electron ${surum} ${platform}-x64 indiriliyor`);
  const zad = zipAdi(surum, platform);
  const beklenen = ozetBul((await al1(`${taban}SHASUMS256.txt`)).toString('utf8'), zad);
  if (!beklenen) throw new Error('SHASUMS256.txt icinde zip yok');
  if (platform === 'win32') {
    const ikinci = ikinciOzet(zad);
    if (!ikinci) throw new Error('electron/checksums.json icinde zip yok');
    if (ikinci !== beklenen) throw new Error('SHASUMS256 ile checksums.json ozeti farkli');
  }
  const govde = await al1(taban + zad);
  if (sha256(govde) !== beklenen) throw new Error('electron ozeti tutmadi');
  fs.mkdirSync(onbellek, { recursive: true });
  const gecici = `${dizin}.kuruluyor-${process.pid}`;
  const zip = `${gecici}.zip`;
  fs.mkdirSync(gecici, { recursive: true });
  fs.writeFileSync(zip, govde);
  ac(zip, gecici);
  fs.renameSync(zip, path.join(gecici, '.indirilen.zip'));
  if (!fs.existsSync(path.join(gecici, HEDEF[platform]))) throw new Error(`zip icinde ${HEDEF[platform]} yok`);
  fs.writeFileSync(path.join(gecici, '.tamam'), `${beklenen}\n`);
  if (fs.existsSync(dizin)) fs.renameSync(dizin, path.join(os.homedir(), '.Trash', `bridg3-electron-${Date.now()}`));
  fs.renameSync(gecici, dizin);
  return uygulama;
}

module.exports = { al, ozetBul, zipAdi, yerelOzet };

if (require.main === module) {
  const a = process.argv.slice(2);
  const i = a.indexOf('--platform');
  const platform = i >= 0 ? a[i + 1] : 'darwin';
  const surum = a.find((x, j) => !x.startsWith('--') && a[j - 1] !== '--platform') || require('electron/package.json').version;
  al({ surum, platform }).then(y => console.log(y)).catch(h => { console.error(`electron x64 alinamadi: ${h.message}`); process.exit(1); });
}
