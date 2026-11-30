// Yalnız arayüze giden metin deltalarını birleştirir; motor ve kayıt tüketicileri özgün olayları alır.
// Yapısal olaydan önce boşaltılır: metin/arac/izin/bitti hiçbir parçanın önüne geçmez.
const BEKLEME_MS = 32;
const AZAMI_METIN = 64 * 1024;

function akisKur({ gonder, zamanla = setTimeout, iptal = clearTimeout }) {
  const bekleyen = new Map();
  function bosalt(anahtar) {
    const b = bekleyen.get(anahtar);
    if (!b) return;
    bekleyen.delete(anahtar);
    iptal(b.zaman);
    gonder(anahtar, { tur: 'parca', metin: b.parcalar.join('') });
  }
  function olay(anahtar, e) {
    // Ek alan taşıyan gelecekteki olayları birleştirip anlamlarını kaybetme.
    if (e?.tur !== 'parca' || typeof e.metin !== 'string' || Object.keys(e).some(k => k !== 'tur' && k !== 'metin')) {
      bosalt(anahtar);
      gonder(anahtar, e);
      return;
    }
    let b = bekleyen.get(anahtar);
    if (!b) {
      b = { parcalar: [], boyut: 0, zaman: null };
      bekleyen.set(anahtar, b);
      b.zaman = zamanla(() => bosalt(anahtar), BEKLEME_MS);
      b.zaman?.unref?.();
    }
    b.parcalar.push(e.metin);
    b.boyut += e.metin.length;
    if (b.boyut >= AZAMI_METIN) bosalt(anahtar);
  }
  function temizle() {
    for (const b of bekleyen.values()) iptal(b.zaman);
    bekleyen.clear();
  }
  return { olay, temizle };
}

module.exports = { akisKur, BEKLEME_MS, AZAMI_METIN };
