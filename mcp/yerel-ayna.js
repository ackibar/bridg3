// Mac içi görevlerin telefon özeti (sunucu/src/gorev-yerel.js). Görev yerelde durur; sunucuya yalnız DURUM DEĞİŞİNCE
// (oluşma, başladı, bitti/reddedildi/iptal) tek özet yazılır. Nabız, ilerleme ve model değişimi yazılmaz. Sunucu
// erişilemezse kayıt "bekleyen" kalır ve bir sonraki fırsatta (sunucuya ilk başarılı yoklama) boşaltılır.

const yerel = require('./yerel-gorev');

const ozet = k => ({ id: k.id, kimden: k.kimden, gonderen: k.kimden, kime: k.kime, baslik: k.baslik, metin: k.metin, proje: k.proje, durum: k.durum, rapor: k.rapor, olusma: k.olusma, guncel: k.guncel,
  hesap: k.hesap, makine: k.makine, sabit: k.sabit, neden: k.neden, kullanici: k.kullanici, kaynak: k.kaynak, model: k.model, oturum: k.oturum, imzali: !!k.ekip_imza });

let gunluk = () => {};
const gunlukAyarla = f => { gunluk = f; };

// Tek kaydın özetini sunucuya yazar. Yazma işareti kayıt dosyasındadır (süreçler arası); başka süreç yazıyorsa null döner.
// Başarılıysa ayna işareti güncellenir: yazılan durum kaydın o anki durumundan eskiyse yeni durum hemen ardından yazılır.
// Sunucu 'iptal' ya da 'reddedildi' dönerse (telefon karar verdi) yerele uygulanır. Sunucu 4xx dönerse kayıt bırakılır (tekrar denenmez).
async function yaz(istemci, kayit) {
  if (!kayit?.ayna?.bekleyen || kayit.ayna.hata) return false;
  if (!yerel.aynaTut(kayit.id)) return null;
  try {
    const y = await istemci.json('POST', '/gorev-yerel', ozet(kayit));
    if ((y?.durum === 'iptal' || y?.durum === 'reddedildi') && kayit.durum !== y.durum && yerel.iptalUygula(kayit.id, y.durum)) return true;
    yerel.aynaIsaretle(kayit.id, kayit.durum, false);
    const son = yerel.getir(kayit.id);
    if (son?.ayna.bekleyen && !son.ayna.hata && son.durum !== kayit.durum && son.ayna.yazan === istemci.cihaz) await yaz(istemci, son);
    return true;
  } catch (e) {
    try {
      if (/^4\d\d /.test(e.message)) { yerel.aynaHata(kayit.id, e.message); gunluk('telefon özeti sunucuca reddedildi, kayıt bırakıldı:', kayit.id, e.message); } else yerel.aynaBirak(kayit.id);
    } catch {}
    return false;
  }
}

// Bu yuvanın yazması gereken bekleyen özetleri boşaltır (sunucu açıkken, durum yoklamasının ardından).
// Başka süreç yazıyorsa o kayıt atlanır; ağ ya da sunucu hatasında dururuz.
async function bosalt(istemci) {
  let n = 0;
  for (const k of yerel.aynaBekleyenler(istemci.cihaz)) { const r = await yaz(istemci, k); if (r) n++; else if (r === false && !yerel.getir(k.id)?.ayna.hata) break; }
  return n;
}

module.exports = { ozet, yaz, bosalt, gunlukAyarla };
