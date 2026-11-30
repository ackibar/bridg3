// Boşta kalma süresi (Mac'te ioreg) pahalı bir ölçüm: servis her yoklama turunda çağırmasın diye
// sonuç 10 dakika önbellekte tutulur. Ölçüm hatası 0 (dokunulmuş) sayılır; davranış değişmez.

const VARSAYILAN_TTL_MS = 10 * 60 * 1000;

function bostaSuresiOlustur({ olc, simdi = Date.now, ttlMs = VARSAYILAN_TTL_MS } = {}) {
  if (typeof olc !== 'function') throw new Error('bostaSuresiOlustur: olc gerekli');
  let bellek = null;
  return function bostaSuresi() {
    const an = Number(simdi()) || 0;
    if (bellek && an - bellek.zaman < ttlMs) return bellek.deger;
    let deger = 0;
    try { deger = Number(olc()) || 0; } catch { deger = 0; }
    bellek = { zaman: an, deger };
    return deger;
  };
}

module.exports = { bostaSuresiOlustur, VARSAYILAN_TTL_MS };
