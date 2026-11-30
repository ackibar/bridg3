// Bağlam izlemenin telefona gidişi (baglam-izle.js çıktısı): oturum listesi köprünün mevcut oturum eşitlemesine
// (POST /gecmis/oturumlar, "baglam" dizisi) eklenir; telefon bunu sessizce gösterir. BİLDİRİM YOK: eski /uyari (push/FCM)
// yolu kaldırıldı (token tasarrufu kuralı, 26 Eki: tasarruf sistemi telefona bildirim göndermez).
// Liste yalnız değişen oturumlar için yollanır (10 dk'da bir hepsi tazelenir); köprü kurulmamışsa ya da sunucu yanıt
// vermezse sessizce geçilir (bir sonraki taramada yeniden denenir).

const AZAMI_SURE = 15000;
const TAZELE_MS = 10 * 60 * 1000;
const PARCA = 50;

function kur({ ayarOku, erisimBasliklari = () => ({}), fetchFn = fetch, gunluk = () => {}, saat = Date.now }) {
  const gonderilen = new Map(); // oturum → imza
  let sonTazele = 0;

  async function yolla(yol, govde) {
    const ayar = ayarOku() || {};
    if (!ayar.sunucu || !ayar.anahtar || !ayar.cihaz) return false;
    const y = await fetchFn(ayar.sunucu.replace(/\/+$/, '') + yol, {
      method: 'POST',
      headers: { authorization: `Bearer ${ayar.anahtar}`, 'content-type': 'application/json', ...erisimBasliklari(ayar) },
      body: JSON.stringify({ cihaz: ayar.cihaz, ...govde }),
      signal: AbortSignal.timeout(AZAMI_SURE),
    });
    if (!y.ok) throw new Error(`HTTP ${y.status}`);
    return true;
  }

  // liste: baglam-izle.js listesi ({ oturum, token, renk, onbellek, kalanDk }).
  async function liste(l) {
    const simdi = saat(), hepsi = simdi - sonTazele >= TAZELE_MS;
    const imza = r => `${r.token}|${r.renk}|${r.onbellek}`;
    const degisen = (l || []).filter(r => hepsi || gonderilen.get(r.oturum) !== imza(r));
    for (const k of gonderilen.keys()) if (!(l || []).some(r => r.oturum === k)) gonderilen.delete(k);
    if (!degisen.length) return;
    try {
      for (let i = 0; i < degisen.length; i += PARCA) {
        const kayitlar = degisen.slice(i, i + PARCA).map(r => ({ id: r.oturum, token: r.token, renk: r.renk, onbellek: r.onbellek, kalanDk: r.kalanDk }));
        if (!(await yolla('/gecmis/oturumlar', { oturumlar: [], baglam: kayitlar }))) return;
      }
      for (const r of degisen) gonderilen.set(r.oturum, imza(r));
      if (hepsi) sonTazele = simdi;
    } catch (e) { gunluk('telefon-liste-hata', e.message); }
  }

  return { liste };
}

module.exports = { kur };
