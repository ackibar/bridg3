// Kütüphane kapakları: her belgeye koddan üretilen tipografik kapak (resim yok, yapay zekâ yok, dosya önbelleği yok).
// Bu dosya modeli kurar (renk ailesi, başlık satırları, tür, doku); HTML ve CSS kapak-cizim.js'tedir.
// Deterministik: aynı kategori + ad her zaman aynı kapağı verir (FNV-1a karması + mulberry32). Yeni belge kendi
// kapağını kendiliğinden alır. Masaüstü /ortak/kapak.js, telefon ./kapak.js yolundan aynı dosyayı kullanır.
// Metin içermez: tür adları sözlükten (kutuphane.tur.*) gelir, kategori ve belge adları veridir (çevrilmez).

import { katla } from './katla.js';

// Kapak tasarım yönü. Değiştirmek için yalnız bu sabit yeter: 'dergi' (editoryal dergi), 'kitap' (kitap sırtı),
// 'blok' (geometrik blok). Üç yön de kapak-cizim.js'te çizilir; ekran görüntüleri ve açıklama: görev raporu.
export const KAPAK_YONU = 'dergi';
export const YONLER = ['dergi', 'kitap', 'blok'];

// Renk aileleri: OKLCH ton açısı ve kroma çarpanı. İlk dördü Bridg3 renklerinin tonudur (stil.css :root):
// --mavi #4C8DFF ≈ 260°, --yesil #3FB97A ≈ 156°, --turuncu #FF7A59 ≈ 35°, --kirmizi #C2353B ≈ 23° (turuncuyla
// karışmasın diye gül tarafına, 8°'ye kaydırıldı). Kalanlar bunların aradaki tonlarıdır: mor (mavi↔kırmızı),
// hardal (turuncu↔yeşil), deniz (yeşil↔mavi); kum ise turuncunun neredeyse renksiz hâlidir. Doygunluk düşük tutulur.
export const AILELER = {
  mavi: { h: 260, c: 1 },
  deniz: { h: 208, c: 0.9 },
  yesil: { h: 156, c: 0.85 },
  hardal: { h: 74, c: 0.75 }, // 90° civarı koyu zeminde zeytine kaçıyor: kehribara çekildi
  turuncu: { h: 42, c: 1 },
  kirmizi: { h: 8, c: 0.9 },
  mor: { h: 312, c: 0.85 },
  kum: { h: 55, c: 0.3 },
};
const AILE_ADLARI = Object.keys(AILELER);

// Koyu ve açık tema tonları (L, C): zemin, mürekkep (başlık), soluk (ikincil yazı), vurgu, çizgi.
const TON = {
  zemin: [[0.29, 0.045], [0.925, 0.032]],
  zemin2: [[0.24, 0.035], [0.885, 0.045]],
  murekkep: [[0.955, 0.012], [0.235, 0.035]],
  soluk: [[0.79, 0.03], [0.44, 0.045]],
  vurgu: [[0.79, 0.1], [0.47, 0.12]],
  kagit: [[0.25, 0.014], [0.972, 0.01]], // kitap ve blok yönlerinde yazı alanı: neredeyse renksiz
};
const oklch = (l, c, h) => `oklch(${l} ${+c.toFixed(3)} ${h})`;
// Ailenin CSS değişkenleri: light-dark() sayfanın color-scheme'ine uyar (Bridg3 bugün koyu; açık temada kendiliğinden).
export function aileRenkleri(aile) {
  const { h, c } = AILELER[aile] || AILELER.kum;
  const r = {};
  for (const [ad, [k, a]] of Object.entries(TON)) r[ad] = `light-dark(${oklch(a[0], a[1] * c, h)}, ${oklch(k[0], k[1] * c, h)})`;
  return r;
}

// FNV-1a (32 bit): kısa ve hızlı, tarayıcıda ve Node'da aynı sonuç.
export function karma(metin) {
  let h = 0x811c9dc5;
  const s = String(metin ?? '');
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}
// mulberry32: tohumdan belirlenimli [0, 1) dizisi (doku parametreleri).
export function rastgele(tohum) {
  let a = tohum >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// Kategori → renk ailesi. Anlamlı gruplar sabit aileye gider; geri kalan kategori adının karmasıyla dağılır.
const ANLAMLI = [
  [/^skill/, 'mavi'], [/^hafiza/, 'mor'], [/^(plan|taslak)/, 'hardal'], [/^(kural|rol)/, 'kirmizi'],
  [/^(sablon|belge)/, 'kum'], [/^proje/, 'yesil'], [/^(uygulama|masaustu)/, 'deniz'],
];
export function aileBul(kategori) {
  const k = katla(kategori).replace(/^[.\s]+/, '');
  for (const [d, aile] of ANLAMLI) if (d.test(k)) return aile;
  return AILE_ADLARI[karma(k) % AILE_ADLARI.length];
}

// Belge türü (kapakta altta, sözlükte kutuphane.tur.<tür>). Önce addaki dosya adı, sonra kategori belirler.
const GENEL_AD = /^(skill|readme|agents|claude|gemini|index|content|talimat|notlar|memory|changelog)$/i;
export function turBul(kategori, ad) {
  const k = katla(kategori), son = (adParcalari(ad).pop() || '').replace(/\s*~\w+$/, '');
  if (/^skill$/i.test(son) || /^skill/.test(k)) return 'skill';
  if (/^hafiza/.test(k) || /^memory$/i.test(son)) return 'hafiza';
  if (/^(claude|agents|gemini)$/i.test(son)) return 'talimat';
  if (/^readme$/i.test(son)) return 'okuma';
  if (/^plan/.test(k)) return 'plan';
  if (/^kural/.test(k)) return 'kural';
  if (/^rol/.test(k)) return 'rol';
  if (/^sablon/.test(k)) return 'sablon';
  if (/^taslak/.test(k)) return 'taslak';
  if (/(^|\/)agents\//.test(ad || '')) return 'ajan';
  return 'belge';
}

// "a/b/c · d" biçimli adı parçalara ayırır (Mac'teki yol ve kutuphane-senkron.js'in " · " birleştirmesi).
const adParcalari = ad => String(ad ?? '').split(/\s*\/\s*|\s+·\s+/).map(x => x.trim()).filter(Boolean);
// Başlık + üst satır (yolun kalanı) + ek ("~0f37" gibi ayırt edici son ek ya da genel dosya adı).
export function adCoz(ad) {
  const p = adParcalari(ad);
  let ek = '';
  const son = p.length ? p[p.length - 1] : '';
  const m = /^(.*?)\s*~(\w+)$/.exec(son);
  if (m) { p[p.length - 1] = m[1]; ek = `~${m[2]}`; }
  if (p.length > 1 && GENEL_AD.test(p[p.length - 1])) ek = [p.pop(), ek].filter(Boolean).join(' ');
  // Kırpılmış ("…") ya da kimlik gibi (uuid, uzun onaltılık) parça başlık olmaz: yolda bir öncekine geçilir.
  while (p.length > 1 && (/…$/.test(p[p.length - 1]) || /^[0-9a-f-]{16,}$/i.test(p[p.length - 1]))) p.pop();
  const baslik = guzellestir(p.pop() || String(ad ?? '').trim() || '—');
  return { baslik, ust: p.slice(-2).join(' / '), ek };
}
// Harfler arasındaki - ve _ boşluk olur ("dolap-luca-fatura" → "dolap luca fatura"); baştaki nokta/tire atılır.
const guzellestir = s => s.replace(/^[-_.\s]+/, '').replace(/(?<=[\p{L}\p{N}])[-_]+(?=[\p{L}])/gu, ' ').replace(/\s+/g, ' ').trim() || s;

// Geologica (600) karakter genişliği, em cinsinden yaklaşık. Satır kırma için yeter; CSS taşmayı ayrıca keser.
function genislik(c) {
  if (/[ilj\u0131.,:;'|!`]/.test(c)) return 0.28;
  if (/[ftrI()[\]{}\-/ ]/.test(c)) return 0.38;
  if (/[mwMW@%]/.test(c)) return 0.86;
  if (/[\p{Lu}0-9]/u.test(c)) return 0.66;
  return 0.56;
}
// %8 pay: tahmin iyimser kalırsa CSS satırın ortasını keserdi.
const olc = s => [...s].reduce((t, c) => t + genislik(c), 0) * 1.08;

// Metni en çok `satir` satıra böler, her satır `em` genişliğini aşmaz. Sözcük satıra sığmıyorsa harf harf kırılır.
// Sığmayan kalırsa son satır "…" ile biter. Döner: { satirlar, kesik }.
export function satirla(metin, { em, satir }) {
  const sozcukler = String(metin).split(/\s+/).filter(Boolean);
  const satirlar = [];
  let simdiki = '', kesik = false;
  const it = s => { satirlar.push(s); simdiki = ''; };
  for (let i = 0; i < sozcukler.length; i++) {
    let w = sozcukler[i];
    const aday = simdiki ? `${simdiki} ${w}` : w;
    if (olc(aday) <= em) { simdiki = aday; continue; }
    if (simdiki) it(simdiki);
    while (olc(w) > em) { // tek sözcük satırdan uzun: sığan kadarını al
      let n = 1;
      while (n < w.length && olc(w.slice(0, n + 1)) <= em) n++;
      it(w.slice(0, n)); w = w.slice(n);
      if (satirlar.length >= satir) break;
    }
    if (satirlar.length >= satir) { kesik = true; break; }
    simdiki = w;
  }
  if (!kesik && simdiki) { if (satirlar.length < satir) satirlar.push(simdiki); else kesik = true; }
  if (satirlar.length > satir) { satirlar.length = satir; kesik = true; }
  if (kesik) {
    let s = satirlar[satir - 1] || '';
    while (s && olc(`${s}…`) > em) s = s.slice(0, -1);
    satirlar[satir - 1] = `${s.replace(/[\s·\-/]+$/, '')}…`;
  }
  return { satirlar, kesik };
}

// Başlık boyu kademeleri: kısa ad büyük ve iki satır, uzun ad küçük ve dört satır. `em`: satır genişliği / font boyu
// (kart içi genişlik %84; font boyu kapak-cizim.js'te kartın genişliğine oranla cqw olarak verilir).
export const KADEMELER = [
  { boy: 'b', cqw: 15, em: 84 / 15, satir: 2 },
  { boy: 'o', cqw: 12, em: 84 / 12, satir: 3 },
  { boy: 'k', cqw: 9.6, em: 84 / 9.6, satir: 4 },
];
export function baslikYerlesimi(baslik) {
  for (const k of KADEMELER) {
    const r = satirla(baslik, k);
    if (!r.kesik) return { boy: k.boy, satirlar: r.satirlar, kesik: false };
  }
  const k = KADEMELER[KADEMELER.length - 1];
  return { boy: k.boy, ...satirla(baslik, k) };
}

// Doku: belge karmasından ince bir desen. Tür ve ölçüler tohumdan; renk aileden gelir (kapak-cizim.js).
const DESENLER = ['nokta', 'cizgi', 'izgara', 'yay'];
function desenKur(tohum) {
  const r = rastgele(tohum);
  const sec = l => l[Math.floor(r() * l.length)];
  return {
    tip: sec(DESENLER),
    aci: sec([0, 45, 90, 135]), // ara açılar ince çizgide kademelenir
    aralik: 10 + 2 * Math.floor(r() * 5), // px (tam sayı: çizgi kalınlığı her yerde aynı)
    konum: [Math.round(r() * 100), Math.round(r() * 100)],
    bloklar: Array.from({ length: 6 }, () => Math.floor(r() * 6)), // blok yönü: 3×2 modül
    sirt: Array.from({ length: 7 }, () => +(r() * 0.8 + 0.2).toFixed(2)), // kitap yönü: sırttaki çizgiler
  };
}

// Kayıt ({ kategori, ad, boyut?, guncel?, parca? }) → kapak modeli. Aynı kategori + ad her zaman aynı modeli verir.
export function kapakModeli(kayit) {
  const kategori = String(kayit?.kategori ?? '');
  const ad = String(kayit?.ad ?? '');
  const tohum = karma(`${kategori}\n${ad}`);
  const { baslik, ust, ek } = adCoz(ad);
  // Etiket büyük harfle yazılır; Türkçe harf yoksa İngilizce kurallı (".cline" → ".CLINE", ".CLİNE" değil).
  const etiket = kategori.toLocaleUpperCase(/[\u00e7\u011f\u0131\u00f6\u015f\u00fc\u00c7\u011e\u0130\u00d6\u015e\u00dc]/.test(kategori) ? 'tr' : 'en');
  return {
    tohum, kategori, etiket, baslik, ust, ek,
    aile: aileBul(kategori),
    tur: turBul(kategori, ad),
    no: String(tohum % 1000).padStart(3, '0'),
    ...baslikYerlesimi(baslik),
    desen: desenKur(tohum),
  };
}
