// Ana JSONL'nin çevrilmiş olayları için sınırlı LRU. Alt ajan ve başlık/zincir bilgisi burada tutulmaz.
// İçerik değişimi (aynı boyutta yeniden yazma ve dosya değiştirme dahil) stat imzasıyla geçersizleşir.
const fs = require('fs');
const ALANLAR = ['size', 'mtimeMs', 'ctimeMs', 'ino', 'dev'];
const ayni = (a, b) => ALANLAR.every(k => a[k] === b[k]);

function bellekKur({ azami = 32 * 1024 * 1024, adet = 8, fsm = fs } = {}) {
  const kayitlar = new Map();
  let toplam = 0;
  function sil(yol) {
    const k = kayitlar.get(yol);
    if (k) toplam -= k.boyut;
    kayitlar.delete(yol);
  }
  function oku(yol, anahtar, cevir) {
    let st;
    try { st = fsm.statSync(yol); } catch (e) { sil(yol); throw e; }
    const eski = kayitlar.get(yol);
    if (eski && eski.anahtar === anahtar && ayni(eski.st, st)) {
      kayitlar.delete(yol); kayitlar.set(yol, eski);
      // Tüketiciler olaylara alan ekleyebilir; önbellekteki kopya değişmez.
      return structuredClone(eski.olaylar);
    }
    sil(yol);
    const olaylar = cevir();
    // Dizgeler UTF-16, olay başına nesne/dizi payı. Aşırı büyük tek döküm bellekte tutulmaz.
    const boyut = st.size * 2 + olaylar.length * 512;
    if (boyut <= azami && adet > 0 && ayni(st, fsm.statSync(yol))) {
      while (kayitlar.size >= adet || toplam + boyut > azami) sil(kayitlar.keys().next().value);
      kayitlar.set(yol, { st, anahtar, boyut, olaylar: structuredClone(olaylar) });
      toplam += boyut;
    }
    return olaylar;
  }
  return { oku };
}

module.exports = { bellekKur };
