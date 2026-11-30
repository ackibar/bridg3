// Oturum içeriğinde arama (sohbet listesinin arama kutusu): dökümlerdeki kullanıcı mesajları ve Claude'un metinleri.
// Her dökümün mesajları bellekte tutulur (dosya boyutu/zamanı değişmedikçe yeniden okunmaz; büyüyen dosyanın yalnız
// eklenen kısmı okunur), arama her tuşta bellekte yürür. Araç çıktıları, alt ajanlar ve çok büyük satırlar (görsel,
// uzun araç sonucu) taranmaz. Eşleşme Türkçe büyük/küçük harf ve aksan duyarsızdır (katla; arayüzdeki eşi
// arayuz/bilesen/oturum-listesi-duzen.js katla ile aynı, test/oturum-ara.test.js ikisini karşılaştırır).

const fs = require('fs');
const { cevir } = require('./motor');

const AZAMI_SATIR = 512 * 1024; // bundan uzun satır (görsel, büyük araç sonucu) taranmaz
const AZAMI_MESAJ = 20000; // mesajın ilk bu kadar karakteri aranır
const AZAMI_OTURUM_METNI = 4 * 1024 * 1024; // oturum başına bellekte tutulan metin

// Karakter karakter katlama (uzunluk korunur, eşleşme konumu asıl metinde de geçerli): Türkçe küçük harf, ı → i,
// aksanlar düşer (ş → s, ç → c, ğ → g, ö → o, ü → u, â → a).
function katla(s) {
  const m = String(s ?? '');
  let r = '';
  for (let i = 0; i < m.length; i++) {
    const c = m[i];
    let k = c.toLocaleLowerCase('tr');
    if (k.length !== 1) k = c.toLowerCase().length === 1 ? c.toLowerCase() : c;
    if (k === '\u0131') k = 'i'; // noktasız ı
    else if (k.charCodeAt(0) > 127) { const n = k.normalize('NFD'); if (n.length > 1 && n.charCodeAt(0) < 0x0300) k = n[0]; }
    r += k;
  }
  return r;
}
const kelimeler = q => katla(q).split(/\s+/).filter(Boolean);

const onbellek = new Map(); // dosya → { boyut, zaman, konum, mesajlar: [{ uuid, metin, katli }], toplam }

function satirMesajlari(satir) {
  if (satir.length > AZAMI_SATIR || (!satir.includes('"type":"user"') && !satir.includes('"type":"assistant"'))) return [];
  if (satir.includes('"tool_result"') && !satir.includes('"type":"text"')) return [];
  let o;
  try { o = JSON.parse(satir); } catch { return []; }
  return cevir(o).filter(e => (e.tur === 'ben' || e.tur === 'metin') && e.metin)
    .map(e => { const metin = String(e.metin).slice(0, AZAMI_MESAJ); return { uuid: e.uuid || null, ben: e.tur === 'ben', metin, katli: katla(metin) }; });
}

// Dökümün mesajları (önbellekten; dosya büyüdüyse eklenen kısım okunur).
async function mesajlar(dosya) {
  let st;
  try { st = await fs.promises.stat(dosya); } catch { onbellek.delete(dosya); return []; }
  let k = onbellek.get(dosya);
  if (k && k.boyut === st.size && k.zaman === st.mtimeMs) return k.mesajlar;
  if (!k || st.size < k.konum) k = { boyut: 0, zaman: 0, konum: 0, mesajlar: [], toplam: 0 };
  const fh = await fs.promises.open(dosya, 'r');
  try {
    const n = st.size - k.konum;
    const b = Buffer.alloc(n);
    await fh.read(b, 0, n, k.konum);
    const son = b.lastIndexOf(0x0a); // yarım son satır sonraki okumaya kalır
    if (son >= 0) {
      for (const satir of b.subarray(0, son).toString('utf8').split('\n')) {
        if (k.toplam > AZAMI_OTURUM_METNI) break;
        for (const m of satirMesajlari(satir)) { k.mesajlar.push(m); k.toplam += m.metin.length; }
      }
      k.konum += son + 1;
    }
  } finally { await fh.close(); }
  k.boyut = st.size; k.zaman = st.mtimeMs;
  onbellek.set(dosya, k);
  return k.mesajlar;
}

// Eşleşen yerin çevresinden tek satırlık kısa parça.
function parcaCikar(metin, konum, uzunluk, { once = 28, sonra = 70 } = {}) {
  const bas = Math.max(0, konum - once), son = Math.min(metin.length, konum + uzunluk + sonra);
  return `${bas > 0 ? '…' : ''}${metin.slice(bas, son).replace(/\s+/g, ' ').trim()}${son < metin.length ? '…' : ''}`;
}

// Arar. oturumlar: [{ id, dosya }] (en yeniden eskiye). Her kelime aynı mesajda geçmeli. Oturum başına en yeni eşleşen
// mesaj. Döner: [{ oturum, uuid, parca, ben, adet }].
async function ara(sorgu, oturumlar, { azami = 60 } = {}) {
  const k = kelimeler(sorgu);
  if (!k.length) return [];
  const sonuc = [];
  for (const o of oturumlar) {
    if (sonuc.length >= azami) break;
    if (!o?.dosya) continue;
    let l;
    try { l = await mesajlar(o.dosya); } catch { continue; }
    let bulunan = null, adet = 0;
    for (let i = l.length - 1; i >= 0; i--) {
      const m = l[i];
      if (!k.every(w => m.katli.includes(w))) continue;
      adet++;
      if (!bulunan) bulunan = m;
    }
    if (bulunan) sonuc.push({ oturum: o.id, uuid: bulunan.uuid, ben: bulunan.ben, adet, parca: parcaCikar(bulunan.metin, bulunan.katli.indexOf(k[0]), k[0].length) });
  }
  return sonuc;
}

module.exports = { ara, katla, parcaCikar, mesajlar, _onbellek: onbellek };
