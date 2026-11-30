// Yayın Merkezi istasyonu (ana süreç): canlı arayüzün gömülü görünümü (webview) için güvenlik ve üst durum şeridinin verisi.
// API anahtarı ym ile aynı yerden (macOS Anahtar Zinciri "yayin-merkezi" / "api") okunur; arayüze hiç gitmez.
// Buradan yalnız okunur (durum, reklam ölçümü); tek yazma, kullanıcı düğmeye basınca bu pencere için eşleşme bağlantısıdır.
// Webview güvenliği, anahtar ve çağrı ortak altyapıdan (istasyon.js).

const os = require('os');
const istasyon = require('./istasyon');

const AD = 'yayin';
const DIL = 'masaustu.ym';
// Adres ortak/kimlik.cjs'ten; kendi kurulumu paketinde boş (bizim Worker'a hiç gidilmez, modül de varsayılan kapalı).
const CANLI = require('../../ortak/kimlik.cjs').veriKimligi().istasyonAdresleri.yayin;
// Deneme örneği (BRIDG3_KANCASIZ=1) yerel sunucuya bakabilir (wrangler dev): BRIDG3_YM_ADRES=http://localhost:8799
const ADRES = istasyon.adresSec(CANLI, 'BRIDG3_YM_ADRES');
const BOLUM = 'persist:yayin-merkezi'; // gömülü görünümün kalıcı oturumu (cihaz token'ı orada, Bridg3'ünkünden ayrı)
// İncelemedeki kanal türleri sunucudan gelir (/api/durum incelemede, wrangler.toml INCELEMEDE); eski sunucu vermezse bu yedek.
const INCELEMEDE = ['tiktok'];
const SIRA = ['instagram', 'facebook', 'youtube', 'tiktok', 'x', 'meta_reklam'];

// Adres yalnız Yayın Merkezi'nin kendisi mi (alt alan ya da benzer ad değil).
const bizimMi = istasyon.kokenDenetcisi(ADRES);

// /api/durum yanıtından şerit özeti: marka başına kanallar; durum bagli | yenilenmeli | incelemede.
function durumOzeti(d, { incelemede = Array.isArray(d?.incelemede) ? d.incelemede : INCELEMEDE } = {}) {
  const kanallar = Array.isArray(d?.kanallar) ? d.kanallar : [];
  const sira = k => (SIRA.includes(k.tur) ? SIRA.indexOf(k.tur) : SIRA.length);
  return (Array.isArray(d?.markalar) ? d.markalar : []).map(m => ({
    id: m.id, ad: m.ad, renk: m.renk || null,
    kanallar: kanallar.filter(k => k.marka === m.id).sort((a, b) => sira(a) - sira(b)).map(k => ({
      id: k.id, tur: k.tur, ad: k.ad,
      durum: k.durum !== 'bagli' ? 'yenilenmeli' : incelemede.includes(k.tur) ? 'incelemede' : 'bagli',
    })),
  }));
}

// Reklam hesabının harcama özeti: 30 gün ve bugün (iki ayrı ölçüm yanıtı). Para birimi hesap adının sonundaki "(TRY)".
// Bugün yanıtı dönemi "today" diye doğrulamıyorsa (eski sunucu ?donem'i bilmez, 30 günü döner) bugün bilinmiyor sayılır.
const toplam = l => Math.round((Array.isArray(l) ? l : []).reduce((t, k) => t + (Number(k.harcama) || 0), 0) * 100) / 100;
function harcamaOzeti(otuzGun, bugun, hesapAdi) {
  const l = Array.isArray(otuzGun?.kampanyalar) ? otuzGun.kampanyalar : [];
  return {
    otuz: toplam(l),
    bugun: bugun?.donem === 'today' ? toplam(bugun.kampanyalar) : null,
    para: (/\(([A-Z]{3})\)\s*$/.exec(String(hesapAdi || '')) || [])[1] || null,
    aktif: l.filter(k => k.durum === 'ACTIVE').length,
  };
}

// Anahtar Zinciri'nden API anahtarı; ortamda YM_ANAHTAR verilmişse o (ym ile aynı).
const cagir = istasyon.cagirici({ adres: ADRES, anahtar: istasyon.anahtarOkuyucu({ ortam: 'YM_ANAHTAR', servis: 'yayin-merkezi', hesap: 'api' }) });

// Harcama yavaş (Meta'ya gider): 5 dakikada bir tazelenir; durum her istekte.
let harcamaZaman = 0, harcamaSon = null;
async function serit({ fetchFn } = {}) {
  const d = await cagir('/api/durum', { fetchFn });
  const markalar = durumOzeti(d);
  const reklam = (d.kanallar || []).filter(k => k.tur === 'meta_reklam' && k.durum === 'bagli');
  if (Date.now() - harcamaZaman > 5 * 60e3 || !harcamaSon) {
    harcamaSon = await Promise.all(reklam.map(k => Promise.all([cagir(`/api/reklam/${k.id}?donem=last_30d`, { fetchFn }), cagir(`/api/reklam/${k.id}?donem=today`, { fetchFn }).catch(() => null)])
      .then(([otuz, bugun]) => ({ hesap: k.ad, marka: k.marka, ...harcamaOzeti(otuz, bugun, k.ad) }))
      .catch(() => ({ hesap: k.ad, marka: k.marka, hata: true }))));
    harcamaZaman = Date.now();
  }
  return { markalar, harcama: harcamaSon, zaman: Date.now() };
}

// Açılır bildirimin ölçümü (acilir-izle.js, dakikada bir): kanal durumu ve onay bekleyen gönderiler; harcama (Meta) okunmaz.
// Onay kuyruğu okunamazsa onay null (o turda onay olayı çıkmaz). Başlık kısaltılır, yalnız gereken alanlar geçer.
async function olaySerit({ fetchFn } = {}) {
  const [d, k] = await Promise.all([cagir('/api/durum', { fetchFn }), cagir('/api/onay-kuyrugu', { fetchFn }).catch(() => null)]);
  const markalar = durumOzeti(d);
  const ad = id => markalar.find(m => m.id === id)?.ad || '';
  const onay = Array.isArray(k?.gonderiler) ? k.gonderiler.filter(Boolean).map(g => ({ id: String(g.id), baslik: String(g.baslik || '').slice(0, 200), marka: ad(g.marka) })) : null;
  return { markalar, onay, zaman: Date.now() };
}

// Telefonun özeti (istasyon-ozet.js yollar, sunucu süzer): kanallar, reklam harcaması ve onay bekleyen gönderi sayısı
// (salt okunur /api/onay-kuyrugu; okunamazsa null, telefon göstermez).
async function telefonOzeti({ fetchFn } = {}) {
  const v = await serit({ fetchFn });
  const onay = await cagir('/api/onay-kuyrugu', { fetchFn }).then(r => (Array.isArray(r.gonderiler) ? r.gonderiler.length : null), () => null);
  return {
    markalar: v.markalar.map(m => ({ ad: m.ad, kanallar: m.kanallar.map(k => ({ tur: k.tur, durum: k.durum })) })),
    harcama: (v.harcama || []).filter(h => !h.hata).map(h => ({ bugun: h.bugun, otuz: h.otuz, para: h.para, aktif: h.aktif })),
    onay,
  };
}

const hataMetni = (h, t) => (h.kod === 'anahtar' ? t('masaustu.ym.hata_anahtar') : h.name === 'TimeoutError' ? t('masaustu.ym.hata_zaman') : t('masaustu.ym.hata_sunucu', { hata: h.message }));

// Yalnız bu istasyonun webview'ı (testler ve tek istasyonlu kullanım); uygulama bütün istasyonları birlikte korur (istasyon.js).
const webviewKoru = (wc, o) => istasyon.webviewKoru(wc, { ...o, istasyonlar: [module.exports] });

// IPC: adres ve şerit ortak (istasyon.js ipcBagla); burada yalnız (kullanıcı isteyince) bu pencerenin eşleşme bağlantısı.
function ipcBagla({ ipcMain, t }) {
  ipcMain.handle('ym-esles', async () => {
    const v = await cagir('/api/eslesme', { yontem: 'POST', govde: { ad: `Bridg3 ${os.hostname().replace(/\.local$/, '')}`.slice(0, 40) } }).catch(h => { throw new Error(hataMetni(h, t)); });
    if (!bizimMi(v.baglanti)) throw new Error(t('masaustu.ym.hata_sunucu', { hata: 'baglanti' }));
    return { baglanti: v.baglanti };
  });
}

module.exports = { AD, DIL, ADRES, BOLUM, bizimMi, durumOzeti, harcamaOzeti, cagir, serit, olaySerit, telefonOzeti, hataMetni, webviewKoru, ipcBagla };
