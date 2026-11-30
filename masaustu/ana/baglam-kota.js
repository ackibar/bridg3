// Bağlam çipinin haftalık kota yüzdesi (token tasarrufu 1. aşama: yalnız gösterim). Modelsiz ve ağsız: yerel/kota-oku.js'in
// Claude kaynaklarını okur ve genel haftalık pencerenin (model kapsamsız) en taze ölçümünü seçer:
//   · <ev>/.claude.json (2. hesapta <dizin>/.claude.json) → cachedUsageUtilization (Claude Code ara sıra çeker; günlerce eski kalabilir)
//   · <dizin>/kopru-limit.json → durum satırının rate_limits'i (yalnız terminaldeki etkileşimli oturum)
//   · <dizin>/kopru-oran.json → köprünün claude -p görevlerinin rate_limit_event'i
// Döner: { yuzde, okunma, sifirlanma, eski, yenilendi } ya da null. eski: ölçüm 30 dk'dan eski; yenilendi: sıfırlanma anı geçti
// (yüzde artık geçersiz, yeni ölçüm bekleniyor). Hesap → dizin eşlemesi kota-oku varsayilanHesaplar ile aynı.

const fs = require('fs');
const path = require('path');

const ESKI_MS = 30 * 60 * 1000;
const ONBELLEK_MS = 60 * 1000;

const jsonOku = (dosya, fsMod = fs) => { try { return JSON.parse(fsMod.readFileSync(dosya, 'utf8')); } catch { return null; } };

// Saf: kota-oku claudeAdaylari çıktısından genel haftalık pencerenin en tazesi.
function haftalikSec(adaylar, simdi = Date.now(), eskiMs = ESKI_MS) {
  const a = (adaylar || []).filter(x => x && x.pencere === 'hafta' && !x.kapsam && Number.isFinite(Number(x.yuzde)) && x.okunma > 0)
    .sort((x, y) => y.okunma - x.okunma)[0];
  if (!a) return null;
  const yenilendi = a.sifirlanma != null && a.sifirlanma <= simdi;
  return { yuzde: Math.max(0, Math.min(100, Math.round(Number(a.yuzde)))), okunma: a.okunma, sifirlanma: a.sifirlanma ?? null,
    eski: simdi - a.okunma > eskiMs, yenilendi };
}

// o: { kotaOku (yerel/kota-oku.js), hesaplar (varsayilanHesaplar().claude), saat, fs, onbellekMs }.
// Döner: dizin → kota | null. Sonuç dizin başına onbellekMs saklanır (tarama 3 dk'da bir; dosyalar küçük).
function kotaOkuyucu({ kotaOku, hesaplar = null, saat = Date.now, fsMod = fs, onbellekMs = ONBELLEK_MS } = {}) {
  const bellek = new Map();
  let liste = hesaplar;
  return function kota(dizin) {
    if (!dizin || !kotaOku) return null;
    const simdi = saat();
    const b = bellek.get(dizin);
    if (b && simdi - b.zaman < onbellekMs) return b.deger;
    let deger = null;
    try {
      liste ||= kotaOku.varsayilanHesaplar().claude || [];
      const c = liste.find(h => path.resolve(h.dizin) === path.resolve(dizin));
      if (c) {
        const adaylar = kotaOku.claudeAdaylari({
          claudeJson: jsonOku(c.claudeJson, fsMod),
          limitDosya: jsonOku(path.join(c.dizin, 'kopru-limit.json'), fsMod),
          oranDosya: jsonOku(path.join(c.dizin, 'kopru-oran.json'), fsMod),
        });
        deger = haftalikSec(adaylar, simdi);
      }
    } catch { deger = null; }
    bellek.set(dizin, { zaman: simdi, deger });
    return deger;
  };
}

module.exports = { haftalikSec, kotaOkuyucu, ESKI_MS };
