// Tezgâh istasyonu (ana süreç): ikinci el çevre birimi envanteri (~/tezgah, Cloudflare Worker + D1). Gömülü canlı arayüz
// ve üst durum şeridinin verisi (stok, bu ayın satışı, açık siparişler). Webview güvenliği, anahtar ve çağrı ortak altyapıdan (istasyon.js).
// Şerit verisi Tezgâh'ın salt okunur özet ucundan (GET /api/ozet) gelir; çerez yerine Anahtar Zinciri'ndeki özet anahtarı
// ("tezgah" / "ozet", yayinla.sh kurar) kullanılır. Bu anahtar Tezgâh'ta yalnız özet ucunu açar; arayüze hiç gitmez.

const istasyon = require('./istasyon');
const gorsel = require('./tezgah-gorsel');

const AD = 'tezgah';
const DIL = 'masaustu.tezgah';
// Adres ortak/kimlik.cjs'ten; kendi kurulumu paketinde boş.
const CANLI = require('../../ortak/kimlik.cjs').veriKimligi().istasyonAdresleri.tezgah;
// Deneme örneği (BRIDG3_KANCASIZ=1) yerel sunucuya bakabilir (wrangler dev): BRIDG3_TEZGAH_ADRES=http://localhost:8788
const ADRES = istasyon.adresSec(CANLI, 'BRIDG3_TEZGAH_ADRES');
const BOLUM = 'persist:tezgah'; // gömülü görünümün kalıcı oturumu (Tezgâh giriş çerezi orada, 180 gün)
const GORSEL_KLASOR = gorsel.kok();

const bizimMi = istasyon.kokenDenetcisi(ADRES);
const cagir = istasyon.cagirici({ adres: ADRES, anahtar: istasyon.anahtarOkuyucu({ ortam: 'TEZGAH_ANAHTAR', servis: 'tezgah', hesap: 'ozet' }) });

const sayi = v => (Number.isFinite(Number(v)) ? Number(v) : 0);
// /api/ozet yanıtından şerit: yalnız beklenen sayılar geçer (sunucu başka alan eklese de şeride sızmaz).
function ozetSerit(o) {
  const s = o?.stok || {}, b = o?.buAy || {}, p = o?.siparis || {};
  return {
    ay: /^\d{4}-\d{2}$/.test(o?.ay) ? o.ay : null,
    stok: { toplam: sayi(s.toplam), satista: sayi(s.satista), tezgahta: sayi(s.once) + sayi(s.tamir) },
    buAy: { satis: sayi(b.satis), yatan: sayi(b.yatan), kdvHaric: sayi(b.kdvHaric), ...(b.faturasiz != null ? { faturasiz: sayi(b.faturasiz) } : {}) }, // faturasiz: Tezgâh bildirirse faturası kesilmemiş satış sayısı
    siparis: { kargoBekliyor: sayi(p.kargoBekliyor), kargoda: sayi(p.kargoda), teslim: sayi(p.teslim), odeme: sayi(p.odeme), iade: sayi(p.iade) },
  };
}

async function serit({ fetchFn } = {}) {
  return { ...ozetSerit(await cagir('/api/ozet', { fetchFn })), zaman: Date.now() };
}

// Telefonun özeti (istasyon-ozet.js yollar, sunucu süzer): şeritle aynı sayılar.
async function telefonOzeti({ fetchFn } = {}) {
  const { ay, stok, buAy, siparis } = await serit({ fetchFn });
  return { ay, stok, buAy, siparis };
}

// 401: sunucuda OZET_ANAHTARI yok ya da Anahtar Zinciri'ndekiyle aynı değil; 404: özet ucu henüz yayınlanmamış.
const hataMetni = (h, t) => (h.kod === 'anahtar' ? t('masaustu.tezgah.hata_anahtar')
  : h.durum === 401 ? t('masaustu.tezgah.hata_yetki') : h.durum === 404 ? t('masaustu.tezgah.hata_uc_yok')
    : h.name === 'TimeoutError' ? t('masaustu.tezgah.hata_zaman') : t('masaustu.tezgah.hata_sunucu', { hata: h.message }));

module.exports = {
  AD, DIL, ADRES, BOLUM, GORSEL_KLASOR,
  bizimMi, ozetSerit, cagir, serit, telefonOzeti, hataMetni,
  gorsel, gorselIpcBagla: gorsel.ipcBagla,
};
