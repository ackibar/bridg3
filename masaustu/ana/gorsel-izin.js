const GORSEL_ONEK = require('../../ortak/gorsel.json').GORSEL_ONEK;

// Görsel görevlerinin bitmiş JSON raporundaki dosyaları, medya denetiminden sonra izin listesine alır.
function gorselIzni(g, { uzantiTuru, medyaBul, izinVer }) {
  if (g?.durum !== 'bitti' || !String(g.baslik || '').startsWith(GORSEL_ONEK)) return;
  let sonuc;
  try { sonuc = JSON.parse(g.rapor); } catch { return; }
  if (sonuc?.tur !== 'gorsel' || !Array.isArray(sonuc.dosyalar)) return;

  const yollar = sonuc.dosyalar.filter(yol => typeof yol === 'string'
    && !/["\r\n\0]/.test(yol)
    && uzantiTuru(yol) === 'gorsel');
  if (!yollar.length) return;
  medyaBul(yollar.map(yol => `"${yol}"`).join('\n')).forEach(izinVer);
}

module.exports = { gorselIzni };
