// Üst katman sohbetinin mesaj dökümü: sohbet motorunun olayları (motor.js cevir) küçük bir döküme çevrilir.
// Saf; durum: { mesajlar: [{ rol: 'ben' | 'o' | 'arac' | 'bilgi' | 'hata', metin, canli?, ekler? }], mesgul, izinler: [{ id, ozet, soru }] }.

const AZAMI_MESAJ = 60;

const yeniDurum = () => ({ mesajlar: [], mesgul: false, izinler: [] });

function ekle(d, m) {
  d.mesajlar.push(m);
  if (d.mesajlar.length > AZAMI_MESAJ) d.mesajlar.splice(0, d.mesajlar.length - AZAMI_MESAJ);
}
const canliBitir = d => { const s = d.mesajlar[d.mesajlar.length - 1]; if (s?.canli) s.canli = false; };

// Kullanıcının gönderdiği mesaj (ekranda yazdığı metin ve ek adları; bağlam/pano ayrıntısı gösterilmez).
function benEkle(d, metin, ekler = []) {
  canliBitir(d);
  ekle(d, { rol: 'ben', metin: String(metin || ''), ...(ekler.length ? { ekler } : {}) });
  d.mesgul = true;
}

// Bir motor olayını uygular; döküm değiştiyse true.
function olayUygula(d, e) {
  switch (e?.tur) {
    case 'parca': {
      const s = d.mesajlar[d.mesajlar.length - 1];
      if (s?.rol === 'o' && s.canli) s.metin += e.metin; else ekle(d, { rol: 'o', metin: String(e.metin || ''), canli: true });
      d.mesgul = true;
      return true;
    }
    case 'metin': {
      const s = d.mesajlar[d.mesajlar.length - 1];
      if (s?.rol === 'o' && s.canli) { s.metin = String(e.metin || ''); s.canli = false; } else ekle(d, { rol: 'o', metin: String(e.metin || '') });
      return true;
    }
    case 'arac': ekle(d, { rol: 'arac', metin: String(e.ozet || e.ad || '') }); return true;
    case 'izin':
      d.izinler.push({ id: e.id, ozet: String(e.ozet || e.arac || ''), soru: Array.isArray(e.sorular) });
      return true;
    case 'izin-iptal': case 'izin-karar': {
      const once = d.izinler.length;
      d.izinler = d.izinler.filter(i => i.id !== e.id);
      return d.izinler.length !== once;
    }
    case 'bilgi': ekle(d, { rol: 'bilgi', metin: String(e.metin || '') }); return true;
    case 'bitti':
      canliBitir(d);
      d.mesgul = false;
      d.izinler = [];
      if (e.hata) ekle(d, { rol: 'hata', metin: String(e.sonuc || '') });
      return true;
    case 'kapandi': canliBitir(d); d.mesgul = false; return true;
    default: return false;
  }
}

module.exports = { yeniDurum, benEkle, olayUygula, AZAMI_MESAJ };
