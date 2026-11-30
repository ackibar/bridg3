// Ana sürecin dili (menüler, tepsi, diyaloglar, Windows Hello, hata metinleri): ortak sözlük (ortak/dil). ana.js açılışta
// ve dil ayarı değişince dilKur ile kurar ('oto' → app.getLocale()). Kurulmadan Türkçedir (testler de öyle çalışır).

const dil = require('../../ortak/dil/dil.js');

module.exports = {
  t: (anahtar, d) => dil.t(anahtar, d),
  dilKur: (tercih, sistem) => dil.dilAyarla(dil.dilCoz(tercih, sistem)),
  etkinDil: () => dil.etkinDil(),
  dilCoz: dil.dilCoz,
  cevirici: dil.cevirici,
  // Sunucu hatası (src/ortak.js hata: { hata, kod, d }): kod sözlükteyse etkin dilde, yoksa sunucunun metni.
  sunucuHatasi: (veri, durum) => (veri?.kod && dil.anahtarVarMi(`hata.${veri.kod}`) ? dil.t(`hata.${veri.kod}`, veri.d) : veri?.hata || `HTTP ${durum}`),
};
