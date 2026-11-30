// Dönem klasörü tarayıcı (Finans istasyonu): klasördeki PDF'leri salt okunur tarar, pdftotext çıktısından no, tarih, tutar,
// KDV ve para birimini ayıklar. Dosya taşımaz, silmez, yazmaz. Modelsiz: yalnız kalıp eşleştirme. Okunamayan alan null kalır;
// kullanıcı ekranda elle düzeltir. Daha önce kaydedilmiş (aynı imza) dosyalar yeniden okunmaz. Tur başına en çok 300 PDF.
// Biçimler: GİB e-Arşiv (Fatura No / Ödenecek Tutar / Hesaplanan KDV), Meta reklam makbuzu (Reference number), İngilizce
// fatura (Invoice number / Date of issue / Amount due).

const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const AZAMI_PDF = 300;
const AYLAR_EN = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const PARA = { '$': 'USD', '€': 'EUR', '£': 'GBP', '₺': 'TRY', TL: 'TRY' };
const iso = (y, m, g) => (m >= 1 && m <= 12 && g >= 1 && g <= new Date(y, m, 0).getDate() ? `${y}-${String(m).padStart(2, '0')}-${String(g).padStart(2, '0')}` : null);

// "1.234,56" (TR) ya da "1,234.56" (EN) → 1234.56
function tutarCoz(s) {
  let t = String(s).replace(/[^\d.,]/g, '');
  if (!t) return null;
  const nokta = t.lastIndexOf('.'), virgul = t.lastIndexOf(',');
  if (nokta >= 0 && virgul >= 0) t = nokta > virgul ? t.replace(/,/g, '') : t.replace(/\./g, '').replace(',', '.');
  else if (virgul >= 0) t = /,\d{1,2}$/.test(t) ? t.replace(',', '.') : t.replace(/,/g, '');
  else if (nokta >= 0 && !/\.\d{1,2}$/.test(t)) t = t.replace(/\./g, '');
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

function tarihCoz(s) {
  s = String(s || '');
  let m = /(\d{1,2})[-./](\d{1,2})[-./](\d{4})/.exec(s);
  if (m) return iso(+m[3], +m[2], +m[1]);
  m = /(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = /(\d{1,2})\s+([A-Za-z]{3})[a-z]*\.?,?\s+(\d{4})/.exec(s); // 21 Oct 2026
  if (m && AYLAR_EN[m[2].toLowerCase()]) return iso(+m[3], AYLAR_EN[m[2].toLowerCase()], +m[1]);
  m = /([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})/.exec(s); // October 21, 2026
  if (m && AYLAR_EN[m[1].toLowerCase()]) return iso(+m[3], AYLAR_EN[m[1].toLowerCase()], +m[2]);
  return null;
}

// "Etiket: değer" ya da etiketten sonraki ilk dolu satır.
function etiketDeger(satirlar, etiket) {
  const i = satirlar.findIndex(s => s.toLowerCase().includes(etiket.toLowerCase()));
  if (i < 0) return '';
  const s = satirlar[i], k = s.toLowerCase().indexOf(etiket.toLowerCase());
  const ayni = s.slice(k + etiket.length).replace(/^[\s:]+/, '').split(/ {2,}/)[0].trim();
  if (ayni) return ayni;
  return (satirlar.slice(i + 1).find(x => x.trim()) || '').trim().split(/ {2,}/)[0];
}

const paraBirimi = s => { const m = /(TRY|USD|EUR|GBP)\b/.exec(s) || /([$€£₺])/.exec(s) || /\bTL\b/.exec(s); return m ? (PARA[m[1]] || m[1]) : null; };

// metin: pdftotext -layout çıktısı. Döner: { kaynak, no, tarih, tutar, kdv, para_birimi, tur, bicim }; bulunamayan alan null/''.
function ayikla(metin) {
  const satirlar = String(metin || '').replace(/­/g, '-').replace(/ /g, ' ').split('\n').map(s => s.replace(/\s+$/, ''));
  const hepsi = satirlar.join('\n');
  const r = { kaynak: '', no: '', tarih: null, tutar: null, kdv: null, para_birimi: null, tur: 'gider', bicim: 'bilinmiyor' };

  if (/Fatura No\s*:/i.test(hepsi) || /e-Ar[s\u015f]iv Fatura/i.test(hepsi)) {
    r.bicim = 'e-arsiv';
    r.no = etiketDeger(satirlar, 'Fatura No:');
    r.tarih = tarihCoz(etiketDeger(satirlar, 'D\u00fczenleme Tarihi:'));
    const od = etiketDeger(satirlar, '\u00d6denecek Tutar');
    r.tutar = tutarCoz(od); r.para_birimi = paraBirimi(od) || 'TRY';
    const kdvler = satirlar.filter(s => /Hesaplanan KDV/i.test(s)).map(s => tutarCoz((/([\d.]+,\d{2})\s*TL\s*$/i.exec(s.trim()) || [])[1] ?? ''));
    r.kdv = kdvler.length ? Math.round(kdvler.reduce((a, b) => a + (b || 0), 0) * 100) / 100 : null;
    const i = satirlar.findIndex(s => /Son \u00d6deme Tarihi/i.test(s));
    const bitis = satirlar.findIndex(s => /e-Ar[s\u015f]iv Fatura/i.test(s));
    const satici = i >= 0 && bitis > i ? satirlar.slice(i + 2, bitis).find(s => s.trim()) : '';
    r.kaynak = (satici || satirlar.find(s => s.trim()) || '').trim().split(/ {2,}/)[0];
  } else if (/Reference number\s*:/i.test(hepsi)) { // Meta: işlem makbuzu, resmî fatura değil
    r.bicim = 'makbuz'; r.tur = 'makbuz'; r.kaynak = 'Meta';
    r.no = (/Reference number\s*:\s*(\S+)/i.exec(hepsi) || [])[1] || '';
    r.tarih = tarihCoz(etiketDeger(satirlar, 'Invoice/payment date'));
    const m = /\b(TRY|USD|EUR|GBP)\s?(\d[\d,]*\.\d{2})/.exec(hepsi);
    if (m) { r.para_birimi = m[1]; r.tutar = tutarCoz(m[2]); }
  } else if (/Invoice number/i.test(hepsi)) {
    r.bicim = 'fatura-en';
    r.no = etiketDeger(satirlar, 'Invoice number');
    r.tarih = tarihCoz(etiketDeger(satirlar, 'Date of issue'));
    const od = /(?:Amount due|Total)\s+([$€£]?\s?[\d.,]+)\s*([A-Z]{3})?/.exec(hepsi) || [];
    r.tutar = tutarCoz(od[1] || ''); r.para_birimi = od[2] || paraBirimi(od[1] || '') || null;
    const i = satirlar.findIndex(s => /Date due/i.test(s));
    const satici = i >= 0 ? satirlar.slice(i + 1).find(s => s.trim()) : '';
    r.kaynak = (satici || '').trim().split(/ {2,}/)[0].replace(/\s+@\S+$/, '').replace(/,?\s*(Inc|LLC|Ltd)\.?$/i, '').trim();
    r.kdv = /reverse charge/i.test(hepsi) || /\b0%/.test(hepsi) ? 0 : null; // ters yük ya da %0: KDV yok, sonra kontrol edilmeli
  }
  return r;
}

function pdfMetni(yol, calistir = execFile) {
  return new Promise(coz => calistir('pdftotext', ['-layout', '-enc', 'UTF-8', yol, '-'], { timeout: 15000, maxBuffer: 4e6 }, (h, cikti) => coz(h ? null : String(cikti))));
}

// klasor: dönem klasörü; bilinen: Set(imza) (daha önce kaydedilmiş dosyalar atlanır). Döner: { kayitlar, okunamayan, atlanan, sinir }.
async function tara(klasor, { bilinen = new Set(), metinAl = pdfMetni } = {}) {
  let adlar;
  try { adlar = fs.readdirSync(klasor).filter(a => /\.pdf$/i.test(a) && !a.startsWith('.')).sort(); } catch { return { hata: 'klasor', kayitlar: [], okunamayan: [], atlanan: 0, sinir: false }; }
  const donem = path.basename(klasor), kayitlar = [], okunamayan = [];
  let atlanan = 0;
  for (const ad of adlar.slice(0, AZAMI_PDF)) {
    const yol = path.join(klasor, ad);
    let st; try { st = fs.statSync(yol); } catch { continue; }
    const imza = `${st.size}-${Math.floor(st.mtimeMs)}`;
    if (bilinen.has(`${ad}|${imza}`)) { atlanan++; continue; }
    const metin = await metinAl(yol);
    if (!metin || !metin.trim()) { okunamayan.push(ad); kayitlar.push({ kaynak: '', tur: 'gider', tarih: null, no: '', tutar: null, kdv: null, para_birimi: 'TRY', kategori: '', dosya: ad, donem, imza: `${ad}|${imza}` }); continue; }
    const { bicim: _b, ...a } = ayikla(metin);
    kayitlar.push({ ...a, kategori: '', dosya: ad, donem, imza: `${ad}|${imza}` });
  }
  return { kayitlar, okunamayan, atlanan, sinir: adlar.length > AZAMI_PDF };
}

module.exports = { tutarCoz, tarihCoz, ayikla, tara, pdfMetni, AZAMI_PDF };
