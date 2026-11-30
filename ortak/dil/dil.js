// Bridg3 dil katmanı: telefon (sunucu/public/dil), masaüstü (arayüz /ortak/dil, ana süreç), sunucu (bildirim ve hata
// metinleri) ve makine (yerel) aynı sözlüğü kullanır. Kaynak ortak/dil; telefon kopyası "node ortak/dil/kopyala.mjs" ile
// yazılır (dil.test.mjs aynılığını denetler). Kütüphane yok: anahtar → metin, {degisken} yerleştirme, çoğul ve Intl biçimleri.
//
// Sözlük değerleri düz metin ya da çoğul nesnesidir: { one: '{n} görev', other: '{n} görev' } (seçim Intl.PluralRules ile,
// sayı d.n'den). Değerler arayüzde HTML olarak da kullanılabilir; değişkenler olduğu gibi yerleşir, kullanıcıdan gelen
// metni çağıran esc() ile verir.

import tr from './tr.js';
import en from './en.js';

export const SOZLUKLER = { tr, en };
export const DIL_KODLARI = ['tr', 'en'];

// Tercih ('oto' | 'tr' | 'en') ve sistem dili (navigator.language, app.getLocale()) → etkin dil.
// Türkçe dışındaki her dil İngilizce açılır.
export function dilCoz(tercih, sistem) {
  if (DIL_KODLARI.includes(tercih)) return tercih;
  return /^tr(\b|[-_])/i.test(String(sistem || '')) ? 'tr' : 'en';
}

// Intl yerel kodu: tarih, saat ve sayı biçimleri bununla.
export const yerelKod = dil => (dil === 'en' ? 'en-US' : 'tr-TR');

const cogulKurali = new Map();
function cogul(dil, n) {
  if (!cogulKurali.has(dil)) cogulKurali.set(dil, new Intl.PluralRules(yerelKod(dil)));
  return cogulKurali.get(dil).select(Number(n) || 0);
}

function yerlestir(metin, d) {
  if (!d) return metin;
  return metin.replace(/\{(\w+)\}/g, (tam, ad) => (d[ad] === undefined || d[ad] === null ? tam : String(d[ad])));
}

// Bir dile bağlı çevirici: t(anahtar, degiskenler). Anahtar o dilde yoksa Türkçesi, o da yoksa anahtarın kendisi döner.
export function cevirici(dil) {
  const s = SOZLUKLER[dil] || tr;
  const kod = SOZLUKLER[dil] ? dil : 'tr';
  return (anahtar, d) => {
    let v = s[anahtar] ?? tr[anahtar];
    if (v === undefined) return anahtar;
    if (typeof v === 'object') v = v[cogul(kod, d?.n)] ?? v.other;
    return yerlestir(v, d);
  };
}

// --- Etkin dil (arayüzler): bir kez dilAyarla ile seçilir, t() onu kullanır ---
let etkin = 'tr', etkinT = cevirici('tr');
export function dilAyarla(dil) {
  etkin = SOZLUKLER[dil] ? dil : 'tr';
  etkinT = cevirici(etkin);
  if (typeof document !== 'undefined') document.documentElement.lang = etkin;
  return etkin;
}
export const t = (anahtar, d) => etkinT(anahtar, d);
export const etkinDil = () => etkin;
export const anahtarVarMi = anahtar => anahtar in (SOZLUKLER[etkin] || tr);

// Biçimler etkin dile göre. İngilizce 12 saatlikte saat başında sıfır olmaz ("2:57 AM", "02:57 AM" değil);
// Türkçe 24 saatlik biçim olduğu gibi kalır.
const saatSecenek = secenek => (etkin === 'en' && secenek?.hour === '2-digit' ? { ...secenek, hour: 'numeric' } : secenek);
const bicimle = (zaman, secenek) => new Intl.DateTimeFormat(yerelKod(etkin), saatSecenek(secenek)).format(new Date(zaman));
export const tarih = (zaman, secenek = { day: 'numeric', month: 'short' }) => bicimle(zaman, secenek);
export const saat = (zaman, secenek = { hour: '2-digit', minute: '2-digit' }) => bicimle(zaman, secenek);
export const tarihSaat = (zaman, secenek = { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) => bicimle(zaman, secenek);
export const sayi = (n, secenek) => new Intl.NumberFormat(yerelKod(etkin), secenek).format(n);

// Veri olarak gelen kodlu metin (sunucu ve makine Türkçe metnin yanında kodu da verir): { k, d }. d değeri metin, sayı,
// yine kodlu metin ya da onların dizisi olabilir (dizi ", " ile birleşir). ad: d.ad için gösterim (ör. hesap adı çevirisi).
// Değer dile göre de olabilir: { tr, en } (Türkçe ek alan ad, ör. "Mac'te"; push.js metinCoz ile aynı biçim; dil: ceviri'nin
// dili, varsayılan etkin dil; başka dilde en, yoksa tr). Kod sözlükte yoksa null döner (çağıran eski Türkçe metni gösterir).
export function kodluCevir(x, { ceviri = t, ad = v => v, dil = etkin } = {}) {
  if (Array.isArray(x)) { const l = x.map(y => kodluCevir(y, { ceviri, ad, dil })); return l.includes(null) ? null : l.join(', '); }
  if (!x || typeof x !== 'object' || typeof x.k !== 'string' || !(x.k in tr)) return null;
  const d = {};
  for (const [a, v] of Object.entries(x.d || {})) {
    d[a] = v && typeof v === 'object' && !Array.isArray(v) && typeof v.tr === 'string' ? String(v[dil] ?? v.en ?? v.tr)
      : v && typeof v === 'object' ? kodluCevir(v, { ceviri, ad, dil }) : a === 'ad' ? ad(v) : v;
    if (d[a] === null) return null;
  }
  return ceviri(x.k, d);
}
// Türkçe metin ve kodu (komut sonucu: sonuc / sonucKod, terminal işi: neden / nedenKod): kod çevrilebiliyorsa etkin dilde.
export const kodluMetin = (metin, kod, secenek) => (kod ? kodluCevir(kod, secenek) ?? metin : metin) ?? '';
// Seçim gerekçesi (isci-sec): kodları (nedenler) varsa etkin dilde, yoksa Türkçe metin (neden). haric: gösterilmeyen kodlar.
export function gerekceMetni(x, { ceviri = t, ad, haric = [], dil } = {}) {
  const l = (x?.nedenler || []).filter(n => !haric.includes(n.k));
  const m = x?.nedenler?.length ? l.map(n => kodluCevir(n, { ceviri, ad, dil })) : null;
  return m && !m.includes(null) ? m.join(' · ') : String(x?.neden || '');
}

// Sayfadaki sabit metinler (index.html): data-t → textContent, data-t-aria → aria-label, data-t-title → title.
export function sayfayiCevir(kok = typeof document !== 'undefined' ? document : null) {
  if (!kok) return;
  kok.querySelectorAll('[data-t]').forEach(e => { e.textContent = t(e.dataset.t); });
  kok.querySelectorAll('[data-t-aria]').forEach(e => { e.setAttribute('aria-label', t(e.dataset.tAria)); });
  kok.querySelectorAll('[data-t-title]').forEach(e => { e.title = t(e.dataset.tTitle); });
}
