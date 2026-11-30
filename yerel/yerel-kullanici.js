// Makinenin yerel kullanıcısı (çok kullanıcı §3): makinenin başındaki kişi. Masaüstünden açılan oturumlar, terminal ve
// uzak erişim onundur. Mac'te ilk hesap; Windows'ta masaüstü uygulamasındaki kullanıcı geçişi (Windows Hello'dan sonra) yazar.
// Kayıt bu makinededir (<ilk köprü dizini>/yerel.json): sunucunun söylediği yerel kullanıcı yetkiye girmez, imzalı niyetin
// kullanıcısı (güven kaydından, yerel/imza.js) buradaki kayıtla karşılaştırılır.
// Kural: terminal, dosyalar ve uzak erişim açma yalnız yerel kullanıcıdan ya da yöneticiden (birinci hesap) kabul edilir. Ortak ayarlar
// (eklenti ve bekçi) yalnız yöneticiden.

const fs = require('fs');
const path = require('path');
const imza = require('./imza');
const { trMetin, nedenKodu } = require('./dil');
// Köprü klasör adları ortak/kimlik.cjs'ten (bizim kurulumda bugünküyle aynı; kendi kurulumu paketinde ayrı kök).
const KIMLIK = require('../ortak/kimlik.cjs');

const YONETICI = imza.VARSAYILAN_KULLANICI;
const dosya = dizin => path.join(dizin, 'yerel.json');
// "ad" → "Ad" (kayıtta ad yoksa ret metni için).
const adUret = id => String(id).charAt(0).toLocaleUpperCase('tr') + String(id).slice(1);

// Döner: { kullanici, ad }. Kişi kavramı kalktı; eski kayıtlardaki kullanici alanı yok sayılır, her zaman yönetici ('yerel').
function oku(dizin) {
  try {
    const k = JSON.parse(fs.readFileSync(dosya(dizin), 'utf8'));
    const ad = typeof k.ad === 'string' && k.ad.trim() ? k.ad.trim().slice(0, 32) : adUret(YONETICI);
    return { kullanici: YONETICI, ad };
  } catch {}
  return { kullanici: YONETICI, ad: adUret(YONETICI) };
}

// Kancanın okuduğu yerel kullanıcı: kayıt köprü dizininde yoksa (ikinci yuva) makinenin ilk köprü dizinindeki
// (masaüstünün yazdığı, ~/.cihaz-koprusu) kayıt.
const ANA_DIZIN = KIMLIK.veriKoku();
const makineYereli = (dizin, ana = ANA_DIZIN) => oku(fs.existsSync(dosya(dizin)) ? dizin : ana);

function yaz(dizin, { kullanici, ad }) {
  if (!imza.KULLANICI_KIMLIGI.test(String(kullanici))) throw new Error(`kullanıcı kimliği geçersiz: ${kullanici}`);
  const f = dosya(dizin), g = `${f}.${process.pid}.tmp`;
  fs.mkdirSync(dizin, { recursive: true, mode: 0o700 });
  fs.writeFileSync(g, JSON.stringify({ kullanici, ad: ad || adUret(kullanici), zaman: Date.now() }), { mode: 0o600 });
  fs.renameSync(g, f);
}

const yetkili = (_kullanici, _yerel) => true;
// Makinenin başındaki kişiye ait işlerin ret metni (tür: terminal, erisim, dosya); sunucudaki kullanici.js ile aynı metin.
const YEREL_ISLER = { terminal: 'terminal', erisim: 'uzak erişim', dosya: 'dosyalar' };
const yerelReddi = (tur, yerel) => `Bu makinede ${YEREL_ISLER[tur]} yalnız ${yerel?.ad || adUret(YONETICI)} için açık.`;
const erisimReddi = yerel => yerelReddi('erisim', yerel);
// Kayıt ve bildirim için görünen ad: kayıttaki ad, değilse yöneticiden ("ad" → "Ad").
const gorunenAd = (_kullanici, yerel) => (yerel?.ad || adUret(YONETICI));
const ORTAK_AYAR_REDDI = 'Ortak ayarları yalnız yönetici değiştirir.';

// İmzalı niyetten kurulan telefon komutu (servis.js komutIsle). Kişi ayrımı kalktığı için reddedilmez.
function komutReddiKodu(_k, _yerel, _secenek = {}) {
  return null;
}
const komutReddi = (k, yerel, secenek) => { const r = komutReddiKodu(k, yerel, secenek); return r && trMetin(r.k, r.d); };

module.exports = { oku, makineYereli, yaz, yetkili, komutReddi, komutReddiKodu, yerelReddi, erisimReddi, gorunenAd, ORTAK_AYAR_REDDI, YONETICI };
