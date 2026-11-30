// Sohbet akışında (ana/ana.js) mesaj ya da araç sonucundan medya kartı seçimi.
// Asistanın kendi metninde (tur === 'metin') açıkça yazdığı yollar eskisi gibi kart olur.
// Araç sonucunda (tur === 'arac-sonuc') geçen yollar ise yalnız bu turda üretilmiş ya da değişmişse
// (mtime >= turBaslangic - SAAT_PAYI_MS) ve sohbette daha önce gösterilmemişse kart olur; böylece
// Claude eski bir not/günlük dosyasını okuduğunda içindeki eski medya yolları rastgele kart olarak düşmez.
// Alt ajan (Agent aracı) sonucu (altAjan: true, ana/alt-ajan.js isaretle) ve alt ajanın içindeki olaylar (alt-*) kart üretmez:
// onların metni ajan kartının içinde kalır.

const fs = require('fs');
const medya = require('./medya');

const SAAT_PAYI_MS = 2000;
const KART_SINIRI = 6;

function degismeZamani(yol, statFn = fs.statSync) {
  try {
    const st = statFn(yol);
    return typeof st?.mtimeMs === 'number' ? st.mtimeMs : st?.mtime instanceof Date ? st.mtime.getTime() : NaN;
  } catch {
    return NaN;
  }
}

function olayMedyasi(e, gosterilenVeyaSec = new Set(), turBaslangic = null, ek = {}) {
  if (!e?.metin || e.altAjan || (e.tur !== 'metin' && e.tur !== 'arac-sonuc')) return [];
  const sec = gosterilenVeyaSec instanceof Set
    ? { gosterilen: gosterilenVeyaSec, turBaslangic, ...ek }
    : (gosterilenVeyaSec || {});
  const gosterilen = sec.gosterilen || new Set();
  const baslangic = sec.turBaslangic ?? turBaslangic;
  if (e.tur === 'arac-sonuc' && (!Number.isFinite(baslangic) || baslangic <= 0)) return [];
  const statFn = sec.statFn || fs.statSync;
  const medyaBul = sec.medyaBul || medya.medyaBul;
  const izinVer = sec.izinVer || (b => b);
  const payMs = sec.payMs ?? SAAT_PAYI_MS;
  const sinir = sec.sinir ?? KART_SINIRI;
  const altSinir = Number(baslangic) - payMs;

  const adaylar = medyaBul(e.metin, {
    ...(sec.ev ? { ev: sec.ev } : {}),
    ...(sec.statFn ? { statFn: sec.statFn } : {}),
    ...(sec.realpathFn ? { realpathFn: sec.realpathFn } : {}),
    ...(sec.readdirFn ? { readdirFn: sec.readdirFn } : {}),
    ...(sec.kokler ? { kokler: sec.kokler } : {}),
  });

  const secilen = adaylar.filter(b => {
    if (e.tur === 'metin') return true;
    if (gosterilen.has(b.yol)) return false;
    const mtime = Number.isFinite(b.mtimeMs) ? b.mtimeMs : degismeZamani(b.yol, statFn);
    return mtime >= altSinir;
  }).slice(0, sinir);

  secilen.forEach(b => gosterilen.add(b.yol));
  return secilen.map(izinVer);
}

module.exports = { olayMedyasi, degismeZamani, SAAT_PAYI_MS, KART_SINIRI };
