// Servisin canlı haber süzgeci (servis.js canliBaglan). Servis her türde haberle uyanır; bu makineyi
// ilgilendirmeyeni yoklamaya gitmeden, yalnız haberin alanlarına bakarak atlar (sunucu/src/yayin.js biçimi):
//   cihaz: haber yalnız o makineyi ilgilendirir (terminal/dosya işi, rutin görevi) → başkasınınki atlanır
//   kim: haberi yazan makine → kendi yazdığının yankısı atlanır (görev ve dosya hariç: aynı makinedeki
//        başka yuvaya, ör. Claude'dan Gemini CLI'ya gidiyor olabilir; acil hiç atlanmaz)
// Eski sunucu (kaynak alanı yok): yola bakılır.

const ESKI_YOL = /^\/(t\/|gorev|dosya|acil|olay|izin|komut|terminal|kutuphane|erisim)/;
const YANKI_GECER = new Set(['gorev', 'dosya', 'acil']);

// cihazlar: bu servisin köprü kimlikleri (ayar.cihaz). Döner: true → yoklama hemen yapılsın.
function ilgiliMi(o, cihazlar = []) {
  if (!o || typeof o !== 'object' || o.tur !== 'degisti') return false;
  if (!o.kaynak) return ESKI_YOL.test(String(o.yol || ''));
  if (o.kaynak === 'acil') return true;
  if (o.cihaz && !cihazlar.includes(o.cihaz)) return false;
  if (o.kim && cihazlar.includes(o.kim) && !YANKI_GECER.has(o.kaynak)) return false;
  return true;
}

// Ham WebSocket mesajı: 'pong' ve bozuk JSON atlanır.
function mesajIlgiliMi(veri, cihazlar) {
  if (veri === 'pong') return false;
  try { return ilgiliMi(JSON.parse(String(veri)), cihazlar); } catch { return false; }
}

module.exports = { ilgiliMi, mesajIlgiliMi };
