// Açılır bildirimin arka plan ölçümleri (ana süreç): istasyon şeritleri (Tezgâh, Yayın Merkezi) ve kullanıcının başka
// yuvadaki görevleri dakikada bir okunur; iki ölçüm arasındaki değişim (acilir-kural.js) olay olarak verilir.
// İstasyon ekranı açık olmasa da çalışır (şerit arayüzde yalnız ekran görünürken yenilenir). Anahtarı olmayan istasyon
// (Windows'ta Anahtar Zinciri yok, ya da kurulmamış) sessizce atlanır; ilk ölçüm yalnız tabandır.

const kural = require('./acilir-kural');

const ARALIK_MS = 60 * 1000;
const GOREV_ARA_MS = 4000; // canlı görev haberleri arasında en az bu kadar (aynı anda gelen haberler tek okumada)

// istasyonlar: [{ ad, olcum() → Promise<veri>, olaylar(onceki, simdi) → [] }]; gorev: { olcum() → Promise<ozet>, yerel() → [yuva adları] } | null;
// aktif(ad): kapalı modülün istasyonu ölçülmez (varsayılan hepsi açık);
// olay(o): bulunan her olay ({ istasyon, tur, ... } ya da { tur: 'gorev' | 'gorev-hata', ... }).
function izle({ istasyonlar = [], aktif = () => true, gorev = null, olay, aralik = ARALIK_MS, zamanla = setInterval, iptal = clearInterval, gecikme = setTimeout }) {
  const son = new Map(); // istasyon adı → son ölçüm
  let gorevDurum = null, gorevSuruyor = false, gorevZaman = null, kapali = false;

  async function istasyonYokla(m) {
    let v;
    try { v = await m.olcum(); } catch { return; } // anahtar yok / ağ: bu tur atlanır, taban korunur
    if (kapali || !v || v.hata) return;
    const onceki = son.get(m.ad);
    son.set(m.ad, v);
    if (onceki) for (const o of m.olaylar(onceki, v)) olay(o);
  }

  async function gorevYokla() {
    if (!gorev || gorevSuruyor || kapali) return;
    gorevSuruyor = true;
    try {
      const oz = await gorev.olcum();
      const r = kural.gorevGecisleri(gorevDurum, oz?.gorevler || [], { yerel: gorev.yerel() });
      gorevDurum = r.durumlar;
      for (const o of r.olaylar) olay(o);
    } catch {} finally { gorevSuruyor = false; }
  }
  // Canlı haber (görev değişti): kısa gecikmeyle tek okuma.
  function gorevHaberi() {
    if (gorevZaman || kapali) return;
    gorevZaman = gecikme(() => { gorevZaman = null; gorevYokla(); }, GOREV_ARA_MS);
  }

  const tur = () => { for (const m of istasyonlar) if (aktif(m.ad)) istasyonYokla(m); gorevYokla(); };
  tur();
  const z = zamanla(tur, aralik);
  return { tur, gorevHaberi, gorevYokla, istasyonYokla, kapat: () => { kapali = true; iptal(z); } };
}

module.exports = { izle, ARALIK_MS };
