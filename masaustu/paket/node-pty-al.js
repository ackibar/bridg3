// Windows paketi için node-pty ön derlemesi (prebuilds/win32-x64): kurulu node-pty sürümünün npm tarball'ını package-lock.json'daki
// adres ve sha512 "integrity" değeriyle indirir, doğrular, içinden yalnız package/prebuilds/win32-x64/ altını (.pdb hata ayıklama
// dosyaları hariç) önbelleğe (~/Library/Caches/bridg3-paket/, BRIDG3_ONBELLEK ile değişir) çıkarır. Ön derleme yoksa açıkça hata verir,
// yerine bir şey uydurmaz. İndirme YALNIZ paket derlemesinde; testler sahte fetch ile sınar. Son satır: ön derleme klasörü.
//   node masaustu/paket/node-pty-al.js     (paket-win.sh çağırır)
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');

const ON_EK = 'package/prebuilds/win32-x64/';
const ATLANAN = /\.pdb$/i;

// package-lock.json'dan node-pty kaydı: { surum, adres, integrity }.
function kilitBilgisi(kilit) {
  const k = (kilit.packages || {})['node_modules/node-pty'];
  if (!k || !k.version || !k.resolved || !k.integrity) throw new Error('package-lock.json icinde node-pty kaydi eksik');
  if (!/^https:\/\/registry\.npmjs\.org\//.test(k.resolved)) throw new Error(`beklenmeyen node-pty adresi: ${k.resolved}`);
  return { surum: k.version, adres: k.resolved, integrity: k.integrity };
}

// "sha512-<base64>" doğrulaması (npm'in kullandığı biçim). Yalnız sha512 kabul edilir.
function integrityTutar(govde, integrity) {
  const m = /^sha512-([A-Za-z0-9+/=]+)$/.exec(String(integrity || '').trim());
  if (!m) throw new Error('integrity sha512 degil');
  return crypto.createHash('sha512').update(govde).digest('base64') === m[1];
}

// Küçük tar okuyucu: ustar (ad + önek) ve pax "path" kayıtlarını anlar; [{ ad, tur, veri }] döndürür.
function tarOku(tar) {
  const sonuc = [];
  let i = 0;
  let paxAd = null;
  const metin = (b, s, u) => b.subarray(s, s + u).toString('utf8').replace(/\0.*$/s, '');
  while (i + 512 <= tar.length) {
    const bas = tar.subarray(i, i + 512);
    if (bas.every(b => b === 0)) break;
    const boy = parseInt(metin(bas, 124, 12).trim() || '0', 8);
    const tur = String.fromCharCode(bas[156] || 48);
    const onek = metin(bas, 345, 155);
    let ad = metin(bas, 0, 100);
    if (onek) ad = `${onek}/${ad}`;
    const veri = tar.subarray(i + 512, i + 512 + boy);
    i += 512 + Math.ceil(boy / 512) * 512;
    if (tur === 'x') { const m = /\d+ path=([^\n]*)\n/.exec(veri.toString('utf8')); paxAd = m ? m[1] : null; continue; }
    if (tur === 'g') continue;
    if (paxAd) { ad = paxAd; paxAd = null; }
    sonuc.push({ ad, tur, veri });
  }
  return sonuc;
}

// Tarball içinden win32-x64 ön derleme dosyaları: göreli ad → veri. Güvensiz ad (.., mutlak) reddedilir.
function onDerlemeleriAyikla(tgz) {
  const dosyalar = new Map();
  for (const g of tarOku(zlib.gunzipSync(tgz))) {
    if (!g.ad.startsWith(ON_EK) || (g.tur !== '0' && g.tur !== '\0')) continue;
    const goreli = g.ad.slice(ON_EK.length);
    if (!goreli || ATLANAN.test(goreli)) continue;
    if (goreli.split('/').some(p => p === '..' || p === '') || path.isAbsolute(goreli)) throw new Error(`guvensiz ad: ${g.ad}`);
    dosyalar.set(goreli, Buffer.from(g.veri));
  }
  if (!dosyalar.has('pty.node') || !dosyalar.has('conpty.node')) throw new Error('node-pty paketinde win32-x64 on derlemesi yok');
  return dosyalar;
}

async function al({
  kilit = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package-lock.json'), 'utf8')),
  onbellek = process.env.BRIDG3_ONBELLEK || path.join(os.homedir(), 'Library', 'Caches', 'bridg3-paket'),
  fetch: f = globalThis.fetch, gunluk = console.error,
} = {}) {
  const { surum, adres, integrity } = kilitBilgisi(kilit);
  const dizin = path.join(onbellek, `node-pty-${surum}-win32-x64`);
  if (fs.existsSync(path.join(dizin, '.tamam')) && fs.existsSync(path.join(dizin, 'pty.node'))) return dizin;
  gunluk(`node-pty ${surum} indiriliyor`);
  const y = await f(adres);
  if (!y.ok) throw new Error(`indirilemedi ${adres}: ${y.status}`);
  const govde = Buffer.from(await y.arrayBuffer());
  if (!integrityTutar(govde, integrity)) throw new Error('node-pty ozeti (sha512) tutmadi');
  const dosyalar = onDerlemeleriAyikla(govde);
  fs.mkdirSync(onbellek, { recursive: true });
  const gecici = `${dizin}.kuruluyor-${process.pid}`;
  for (const [ad, veri] of dosyalar) {
    const hedef = path.join(gecici, ...ad.split('/'));
    fs.mkdirSync(path.dirname(hedef), { recursive: true });
    fs.writeFileSync(hedef, veri);
  }
  fs.writeFileSync(path.join(gecici, '.tamam'), `${integrity}\n`);
  if (fs.existsSync(dizin)) fs.renameSync(dizin, path.join(os.homedir(), '.Trash', `bridg3-node-pty-${Date.now()}`));
  fs.renameSync(gecici, dizin);
  return dizin;
}

module.exports = { al, kilitBilgisi, integrityTutar, tarOku, onDerlemeleriAyikla };

if (require.main === module) {
  al().then(y => console.log(y)).catch(h => { console.error(`node-pty win32-x64 alinamadi: ${h.message}`); process.exit(1); });
}
