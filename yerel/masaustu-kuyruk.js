// Telefondan gelen oturum komutlarının masaüstü kuyruğu (servis ↔ Bridg3 masaüstü uygulaması).
// Servis (yerel/servis.js masaustuAc) komutu <köprü dizini>/masaustu-bekleyen/<id>.json olarak bırakır (0600, önce geçici
// dosyaya yazılıp yeniden adlandırılır: izleyen yarım dosya okumaz). Masaüstü ana süreci klasörü izler, dosyayı
// <id>.alindi'ya yeniden adlandırarak sahiplenir, işler ve siler. 15 sn içinde alınmazsa servis dosyayı silerek geri alır
// ve arka planda çalıştırır. Sahiplenme (rename) ile geri alma (unlink) aynı dosya için yalnız birinde başarılı olur.
// Komut alanları: id, tur (yeni|surdur|ad|model|sikistir), kullanici (komutu veren; null: imzasız kurulum), cwd, oturum,
// model, efor, mod, istem, ad, acik (oturum bu makinede başka bir yerde açık mı). Elektron'a ve servise bağımlı değildir.

const fs = require('fs');
const path = require('path');

const KLASOR = 'masaustu-bekleyen';
const BEKLEME_MS = 15000;
const BAYAT_MS = 10 * 60000; // çökmüş masaüstünden kalan .alindi dosyaları
const TURLER = ['yeni', 'surdur', 'ad', 'model', 'sikistir'];
const KIMLIK = /^\w[\w-]{0,63}$/;

const klasor = dizin => path.join(dizin, KLASOR);

// Yalnız tanınan alanlar ve geçerli kimlikler; geçersizse null.
function temizle(k) {
  if (!k || typeof k !== 'object' || !KIMLIK.test(String(k.id)) || !TURLER.includes(k.tur)) return null;
  if (k.oturum != null && !KIMLIK.test(String(k.oturum))) return null;
  if (k.kullanici != null && !KIMLIK.test(String(k.kullanici))) return null;
  const metin = (v, n) => (typeof v === 'string' ? v.slice(0, n) : null);
  return {
    id: String(k.id), tur: k.tur, kullanici: k.kullanici ?? null, cwd: metin(k.cwd, 1000), oturum: k.oturum ?? null,
    model: metin(k.model, 20), efor: metin(k.efor, 20), mod: metin(k.mod, 20), istem: metin(k.istem, 200000), ad: metin(k.ad, 120), acik: !!k.acik,
  };
}

// Servis: komutu kuyruğa yazar. Döner: dosyanın yolu.
function yaz(dizin, k) {
  const temiz = temizle(k);
  if (!temiz) throw new Error('geçersiz kuyruk komutu');
  const d = klasor(dizin);
  fs.mkdirSync(d, { recursive: true, mode: 0o700 });
  const dosya = path.join(d, `${temiz.id}.json`), gecici = path.join(d, `.${temiz.id}.${process.pid}.tmp`);
  fs.writeFileSync(gecici, JSON.stringify(temiz), { mode: 0o600 });
  fs.renameSync(gecici, dosya);
  return dosya;
}

// Servis: masaüstü almadıysa dosyayı geri alır. true: geri alındı (masaüstü almadı); false: masaüstü almış.
function geriAl(dosya) {
  try { fs.unlinkSync(dosya); return true; } catch { return false; }
}

// Servis: ms sonra geri almayı dener. Döner: Promise<boolean> (geriAl gibi). zamanla: test için setTimeout yerine.
function geriDusus(dosya, { ms = BEKLEME_MS, zamanla = setTimeout } = {}) {
  return new Promise(coz => zamanla(() => coz(geriAl(dosya)), ms));
}

// Masaüstü: bekleyen dosya adları (<id>.json).
function bekleyenler(dizin) {
  try { return fs.readdirSync(klasor(dizin)).filter(f => /^\w[\w-]{0,63}\.json$/.test(f)); } catch { return []; }
}

// Masaüstü: dosyayı sahiplenmeden okur (süzgeç için). Bozuk ya da yoksa null.
function oku(dosya) {
  try { return temizle(JSON.parse(fs.readFileSync(dosya, 'utf8'))); } catch { return null; }
}

// Masaüstü: rename ile sahiplenir. Döner: .alindi dosyasının yolu ya da null (başkası aldı / servis geri aldı).
function sahiplen(dosya) {
  const alindi = dosya.replace(/\.json$/, '.alindi');
  try { fs.renameSync(dosya, alindi); return alindi; } catch { return null; }
}


// Masaüstü açılışta: eski .alindi ve geçici dosyaları siler.
function bayatTemizle(dizin, simdi = Date.now()) {
  let l = [];
  try { l = fs.readdirSync(klasor(dizin)); } catch { return; }
  for (const f of l) {
    if (!f.endsWith('.alindi') && !f.endsWith('.tmp')) continue;
    const tam = path.join(klasor(dizin), f);
    try { if (simdi - fs.statSync(tam).mtimeMs > BAYAT_MS) fs.unlinkSync(tam); } catch {}
  }
}

module.exports = { KLASOR, BEKLEME_MS, TURLER, klasor, temizle, yaz, geriAl, geriDusus, bekleyenler, oku, sahiplen, bayatTemizle };
