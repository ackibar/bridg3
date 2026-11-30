// Sohbette geçen yerel medya: Claude'un mesajında ya da araç sonucunda geçen dosya ve klasör yollarından önizlenecek
// ses, video ve görseller. Yalnız ev dizini, /tmp, /private/tmp ve /Volumes altı (gerçek yola göre: sembolik bağla
// dışarı çıkılamaz); ".." içeren yol, medya olmayan uzantı ve bulunamayan dosya atlanır. Klasörün yalnız ilk düzeyi.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { TURLER } = require('./ekler');

const ONIZLEME_TURLERI = ['gorsel', 'video', 'ses'];
const UZANTILAR = new Map(ONIZLEME_TURLERI.flatMap(t => TURLER[t].map(u => [u, t])));
const AZAMI_ADAY = 60; // metindeki yol adayı (her biri stat)
const AZAMI_KLASOR = 200; // klasör başına dosya
const AZAMI_TOPLAM = 300;

const uzantiTuru = y => UZANTILAR.get(path.extname(String(y)).slice(1).toLowerCase()) || null;
const icinde = (kok, tam) => tam === kok || tam.startsWith(kok.endsWith(path.sep) ? kok : kok + path.sep);

// İzinli kökler, gerçek yollarıyla (Mac'te /tmp → /private/tmp). Kökün kendisi önizlenecek klasör sayılmaz.
function kokler({ ev = os.homedir(), realpathFn = fs.realpathSync, platform = process.platform } = {}) {
  const adaylar = [ev, os.tmpdir(), ...(platform === 'win32' ? [] : ['/tmp', '/private/tmp', '/Volumes'])];
  const l = [];
  for (const k of adaylar) {
    if (!k) continue;
    try { const g = realpathFn(path.resolve(k)); if (!l.includes(g)) l.push(g); } catch {}
  }
  return l;
}

// Yolun gerçek hâli izinli köklerden birinin altındaysa onu döner, değilse null. ".." içeren yol baştan reddedilir.
function izinliGercek(yol, { kokler: kl, realpathFn = fs.realpathSync } = {}) {
  const y = String(yol || '');
  if (!y || y.includes('\0') || y.split(/[\\/]+/).includes('..')) return null;
  let gercek;
  try { gercek = realpathFn(path.resolve(y)); } catch { return null; }
  return (kl || kokler({ realpathFn })).some(k => icinde(k, gercek)) ? gercek : null;
}

// Metindeki yol adayları (Unix "/…", "~/…", Windows "C:\…"): tırnak/ters tırnak içinde boşluklu, yoksa boşluğa kadar.
// Sondaki noktalama atılır; "~" ev dizinine açılır.
const KOK = String.raw`(?:[A-Za-z]:[\\/]|~[\\/]|/)`;
const ADAY_DESENLERI = [
  new RegExp(String.raw`[\`"'“(\[](${KOK}[^\`"'”\n<>|*?]*?)[\`"'”)\]]`, 'g'),
  new RegExp(String.raw`(?:^|[\s(*])(${KOK}[^\s\`"'”<>|*?()\[\]]*)`, 'gm'),
];
function adaylar(metin, ev = os.homedir()) {
  const l = [];
  for (const d of ADAY_DESENLERI) {
    for (const m of String(metin || '').matchAll(d)) {
      let y = m[1].trim().replace(/[.,;:!?]+$/, '');
      if (y.length < 2 || /^\/\//.test(y)) continue;
      if (/^~[\\/]/.test(y)) y = path.join(ev, y.slice(2));
      if (!l.includes(y)) l.push(y);
      if (l.length >= AZAMI_ADAY) return l;
    }
  }
  return l;
}

// Önizleme bilgisi; dosya değilse, medya değilse ya da izinli değilse null. yol: verilen (gerçeği değil) yol.
function dosyaBilgisi(yol, o) {
  const tur = uzantiTuru(yol);
  if (!tur) return null;
  const gercek = izinliGercek(yol, o);
  if (!gercek || uzantiTuru(gercek) !== tur) return null;
  let st;
  try { st = (o.statFn || fs.statSync)(gercek); } catch { return null; }
  if (!st.isFile()) return null;
  return { yol: path.resolve(yol), gercek, ad: path.basename(yol), boyut: st.size, tur, etiket: path.extname(yol).slice(1).toUpperCase() };
}

// Klasörün ilk düzeyindeki medya dosyaları, ada göre (sayılar doğal sırada). Gizli dosyalar atlanır.
function klasorMedyasi(yol, o) {
  const gercek = izinliGercek(yol, o);
  if (!gercek || o.kokler.includes(gercek)) return [];
  let adlar;
  try { adlar = (o.readdirFn || fs.readdirSync)(gercek); } catch { return []; }
  return adlar.filter(a => !a.startsWith('.') && uzantiTuru(a))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }))
    .slice(0, AZAMI_KLASOR)
    .map(a => dosyaBilgisi(path.join(path.resolve(yol), a), o)).filter(Boolean);
}

// Metinde geçen önizlenebilir medya: dosyalar ve (klasorGenislet ise) klasörlerin içindekiler, geçiş sırasıyla, tekrarsız.
function medyaBul(metin, { ev = os.homedir(), statFn = fs.statSync, realpathFn = fs.realpathSync, readdirFn = fs.readdirSync, kokler: kl, klasorGenislet = false } = {}) {
  const o = { statFn, realpathFn, readdirFn, kokler: kl || kokler({ ev, realpathFn }) };
  const sonuc = [], gorulen = new Set();
  const ekle = b => { if (b && !gorulen.has(b.gercek) && sonuc.length < AZAMI_TOPLAM) { gorulen.add(b.gercek); sonuc.push(b); } };
  for (const y of adaylar(metin, ev)) {
    if (uzantiTuru(y)) { ekle(dosyaBilgisi(y, o)); continue; }
    if (!klasorGenislet) continue;
    const g = izinliGercek(y, o);
    let st;
    try { st = g && statFn(g); } catch { continue; }
    if (st && st.isDirectory()) klasorMedyasi(y, o).forEach(ekle);
  }
  return sonuc.map(({ gercek, ...b }) => b);
}

// medya:// isteğinde son denetim: gerçek yol da izinli uzantılı olmalı ("a.png" → başka bir dosyaya bağ sunulmaz).
// Döner: okunacak gerçek yol ya da null.
function sunulabilir(yol, uzantilar, { realpathFn = fs.realpathSync } = {}) {
  try { const g = realpathFn(path.resolve(String(yol))); return uzantilar.includes(path.extname(g).slice(1).toLowerCase()) ? g : null; } catch { return null; }
}

// Claude'un tool_result içeriğindeki metin (dize ya da [{ type: 'text', text }]); taramaya yetecek kadarı.
function sonucMetni(icerik, azami = 20000) {
  const m = typeof icerik === 'string' ? icerik : Array.isArray(icerik) ? icerik.filter(p => p?.type === 'text').map(p => p.text).join('\n') : '';
  return m.slice(0, azami);
}

module.exports = { ONIZLEME_TURLERI, uzantiTuru, kokler, izinliGercek, adaylar, dosyaBilgisi, klasorMedyasi, medyaBul, sunulabilir, sonucMetni };
