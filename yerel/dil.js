// Makine metinleri (Mac ve Windows bildirimleri, kopru komut çıktıları): dil köprü ayarındaki "dil" alanından
// ('tr' | 'en'; yoksa 'tr'). Değiştirmek: kopru dil en|tr. Sözlük ortak/dil (makine.* anahtarları).
// ortak/dil/dil.js ES modülüdür; CommonJS'ten require(esm) ile yüklenir (Node 22.12+). Yüklenemezse sözlük dosyaları
// düz nesne olarak okunur (yalnız metin ve {degisken}; çoğul "other").

const fs = require('fs');
const path = require('path');

const DIL_KOK = path.join(__dirname, '..', 'ortak', 'dil');

let cevirici;
try {
  ({ cevirici } = require(path.join(DIL_KOK, 'dil.js')));
} catch {
  const sozluk = ad => {
    try { return new Function(fs.readFileSync(path.join(DIL_KOK, `${ad}.js`), 'utf8').replace(/^export default/m, 'return'))(); } catch { return {}; }
  };
  const s = { tr: sozluk('tr'), en: sozluk('en') };
  cevirici = dil => (k, d) => {
    let v = s[dil]?.[k] ?? s.tr[k];
    if (v === undefined) return k;
    if (typeof v === 'object') v = (Number(d?.n) === 1 && v.one) || v.other;
    return d ? v.replace(/\{(\w+)\}/g, (tam, a) => (d[a] == null ? tam : String(d[a]))) : v;
  };
}

// Ayarda dil yoksa BRIDG3_DIL ortamı (masaüstü kurulum adımları arayüz dilini verir: "kopru kur" çıktısı ekranla aynı dilde).
const makineDili = (ayar, env = process.env) => (ayar?.dil === 'en' ? 'en' : ayar?.dil === 'tr' ? 'tr' : env.BRIDG3_DIL === 'en' ? 'en' : 'tr');
const onbellek = new Map();
const ceviri = dil => { if (!onbellek.has(dil)) onbellek.set(dil, cevirici(dil)); return onbellek.get(dil); };

// Değişkenin değeri yine kodlu metin olabilir ({ k, d }; ör. "İmza doğrulanamadı ({hata})" içinde imza hatasının
// kodu): önce o çevrilir.
const coz = (c, d) => d && Object.fromEntries(Object.entries(d).map(([a, v]) => [a, v && typeof v === 'object' && typeof v.k === 'string' ? c(v.k, coz(c, v.d)) : v]));
// mt(ayar, anahtar, degiskenler): makinenin dilinde metin.
const mt = (ayar, anahtar, d) => { const c = ceviri(makineDili(ayar)); return c(anahtar, coz(c, d)); };
// trMetin: her zaman Türkçe (sunucuya giden eski "neden" alanı; telefon kodla gelen nedeni kendi dilinde gösterir).
const trMetin = (anahtar, d) => { const c = ceviri('tr'); return c(anahtar, coz(c, d)); };

// Kodlu hata: message Türkçe (günlük, kopru çıktısı, eski istemci), kod { k: 'neden.*', d } sunucuya gider; telefon ve
// masaüstü kendi dilinde gösterir. hataDegeri: üst nedenin değişkeni olarak hatanın kodu (kodsuz hatada metni).
const nedenKodu = (kod, d) => (d ? { k: `neden.${kod}`, d } : { k: `neden.${kod}` });
class KodluHata extends Error {
  constructor(kod, d) { super(trMetin(`neden.${kod}`, d)); this.kod = nedenKodu(kod, d); }
}
const hataDegeri = e => (typeof e?.kod?.k === 'string' ? e.kod : e?.message ?? String(e));

module.exports = { mt, trMetin, makineDili, nedenKodu, KodluHata, hataDegeri };
