'use strict';
// Kişiye özel kimlikler: bizim kurulumun sabitleri ile "kendi kurulumu" (üçüncü kişiye dağıtılan paket) ayrımı.
// İki katman var:
//   paketKimligi(): yalnız paket bayrağına bakar (deponun kökündeki paket.json'da tur: 'kendi'; npm run paket:kendi yazar).
//     Uygulama kimliği, launchd etiketleri, userData ve masaüstü durum klasörü buradan gelir. Bu değerler sunucu_modu'na
//     bakmaz: kaynaktan çalışan bizim uygulamada sunucu_modu değişse de servis etiketi ve ayar yolları değişmez.
//   veriKimligi(ayar): paket bayrağı YA DA köprü ayarında sunucu_modu 'yerel' ise kendi kurulumudur. İstasyon (Worker)
//     adresleri, eski Drive kök klasörleri (Orhan/Sema) ve kişi adı burada; kendi kurulumunda boş gelir.
//   durumKimligi(): yalnız paket bayrağına bakar. Köprü durum klasörleri (~/.cihaz-koprusu, -2, -ag, -sunucu, -masaustu...),
//     gelen dosya klasörü, MCP sunucu adları, Chrome aracı ve yerel portlar. Kendi kurulumu paketi bizim kurulumla aynı Mac'te
//     çakışmasın diye ayrı köke (~/.bridg3*, ~/Bridg3-Gelen) ve ayrı MCP adlarına geçer. sunucu_modu'na BAKMAZ: kaynaktan
//     çalışan, sunucu_modu 'yerel' bizim kurulumunun ayarı zaten ~/.cihaz-koprusu'da durur, yolları değişmez.
//     Dağınık sabitler buradan okur: veriKoku(), kopruDizini(ek), sunucuDizini(), gelenKlasoru(), mcpAdi(), chromeMcpAdi().
// Bayrak yoksa kaynaktan çalışan kopya 'kendi' kipindedir; BRIDG3_KIP=bizim ile eski (bulut Worker) kip değerleri gelir.
// Bağımlılıksız, dosyaya YAZMAZ. CommonJS (yerel/, mcp/, masaustu/ana/).

const fs = require('fs');
const path = require('path');

const DEPO = path.resolve(__dirname, '..');
const KENDI = 'kendi';

const BIZIM_PAKET = Object.freeze({
  tur: 'bizim',
  uygulamaKimligi: 'com.bridg3.app',
  servisEtiketi: 'com.bridg3.kopru-servis',
  sunucuEtiketi: 'com.bridg3.kopru-sunucu',
  userData: null, // Electron varsayılanı (~/Library/Application Support/Bridg3)
  masaustuDizini: '.cihaz-koprusu-masaustu',
  gunlukKlasoru: 'Bridg3',
  winServisAdi: 'kopru-servis.vbs', // Windows: Başlangıç klasöründeki servis betiği (launchd etiketinin karşılığı)
});
const KENDI_PAKET = Object.freeze({
  tur: KENDI,
  uygulamaKimligi: 'app.bridg3.desktop',
  servisEtiketi: 'app.bridg3.kopru-servis',
  sunucuEtiketi: 'app.bridg3.kopru-sunucu',
  userData: 'Bridg3 Desktop',
  masaustuDizini: '.bridg3-masaustu',
  gunlukKlasoru: 'Bridg3 Desktop',
  winServisAdi: 'bridg3-kopru-servis.vbs',
});

// Bizim istasyon (Worker) adresleri ayrı dosyada (kimlik-bizim.json): kendi kurulumu paketine girmez (paket/agac.js KENDI_DISI),
// böylece dağıtılan pakette kişisel adres kalmaz. Dosya yoksa adresler boştur.
// BRIDG3_KIMLIK_BIZIM: dosyanın başka yolu (örn. testlerde ortak/kimlik-bizim.example.json).
const bizimDosyasi = () => (process.env.BRIDG3_KIMLIK_BIZIM ? path.resolve(DEPO, process.env.BRIDG3_KIMLIK_BIZIM) : './kimlik-bizim.json');
function bizimAdresleri(oku = () => require(bizimDosyasi())) {
  let a = {};
  try { a = oku().istasyonAdresleri || {}; } catch { /* kendi paketinde dosya yok */ }
  return Object.freeze({ yayin: typeof a.yayin === 'string' ? a.yayin : '', tezgah: typeof a.tezgah === 'string' ? a.tezgah : '' });
}
// Bizim yerel MLX işçisinin (Mac-Yerel) modeli de aynı dosyada: id (model kimliği), baglam/cikti (token sınırları), sunucu (lamq başlatma tarifi), ad (OpenCode'da görünen), kart (İşçiler
// ekranındaki kart adı). Kendi paketinde dosya yok: hepsi boş, yerel işçi kartı genel "Yerel model" adıyla kalır.
function bizimYerelModel(oku = () => require(bizimDosyasi())) {
  let m = {};
  try { m = oku().yerelModel || {}; } catch { /* kendi paketinde dosya yok */ }
  const metin = v => (typeof v === 'string' ? v : '');
  const sayi = v => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : 0);
  const liste = v => Object.freeze(Array.isArray(v) ? v.map(String) : []);
  const s = m.sunucu && typeof m.sunucu === 'object' ? m.sunucu : null;
  const sunucu = s && typeof s.komut === 'string' && s.komut ? Object.freeze({
    komut: s.komut, arg: liste(s.arg), gerekli: liste(s.gerekli), port: sayi(s.port) || 8090, hazir_sn: sayi(s.hazir_sn) || 300,
    ortam: Object.freeze(Object.fromEntries(Object.entries(s.ortam && typeof s.ortam === 'object' ? s.ortam : {}).map(([k, v]) => [k, String(v)]))),
  }) : null;
  return Object.freeze({ id: metin(m.id), ad: metin(m.ad), kart: metin(m.kart), baglam: sayi(m.baglam), cikti: sayi(m.cikti), sunucu });
}
const BIZIM_VERI = Object.freeze({
  kendi: false,
  istasyonAdresleri: bizimAdresleri(),
  driveEskiKokler: Object.freeze(['Orhan', 'Sema']),
  kisiAdi: 'Orhan',
});
const KENDI_VERI = Object.freeze({
  kendi: true,
  istasyonAdresleri: Object.freeze({ yayin: '', tezgah: '' }),
  driveEskiKokler: Object.freeze([]),
  kisiAdi: '',
});

// Köprü durum kimliği (yollar ev dizinine göre). kopruOnek: bütün köprü klasörlerinin öneki (yuva ekleri -2, -ag, -sunucu,
// -masaustu bunun ardına gelir). yerelPort: masaüstü yerel sunucusunun tercih ettiği port (telefon 6 rakamla bunu arar);
// portSirali: tercih dolu ise önce sıradaki portlar denenir. sunucuPort: mac-sunucu (kopru sunucu) varsayılan portu.
// komutAdi: `kopru kur`un ~/.local/bin altına koyduğu komut (iki kurulum birbirinin komutunu ezmesin).
// dogrudanPort: servisin Tailscale adresinde dinlediği doğrudan dosya aktarımı portu (yerel/dogrudan.js; gönderen de bunu kullanır).
// chromeAraci: 'acik' her zaman başlar; 'bizimYoksa' bizim kurulumun Chrome soketi bu Mac'te varsa başlamaz (aynı Chrome'a iki
// CDP istemcisi bağlanmasın; ayar.chrome_araci true/false ezer).
const BIZIM_DURUM = Object.freeze({
  kopruOnek: '.cihaz-koprusu',
  gelen: 'Kopru-Gelen',
  mcpAdi: 'cihaz-koprusu',
  komutAdi: 'kopru',
  chromeMcpAdi: 'bridg3-chrome',
  yerelPort: 47321,
  portSirali: false,
  sunucuPort: 8790,
  dogrudanPort: 8791,
  chromeAraci: 'acik',
});
const KENDI_DURUM = Object.freeze({
  kopruOnek: '.bridg3',
  gelen: 'Bridg3-Gelen',
  mcpAdi: 'bridg3',
  komutAdi: 'bridg3-kopru',
  chromeMcpAdi: 'bridg3-tarayici',
  yerelPort: 47321,
  portSirali: true,
  sunucuPort: 8792,
  dogrudanPort: 8793,
  chromeAraci: 'bizimYoksa',
});

const onbellek = new Map();
// Deponun kökündeki paket.json: 'bizim' (paket-mac.sh), 'kendi' (paket:kendi); yoksa 'kendi' (BRIDG3_KIP=bizim ise null).
function paketTuru(depo = DEPO, fsMod = fs) {
  const anahtar = path.resolve(depo);
  if (fsMod === fs && onbellek.has(anahtar)) return onbellek.get(anahtar);
  let tur = null;
  try {
    const b = JSON.parse(fsMod.readFileSync(path.join(anahtar, 'paket.json'), 'utf8'));
    tur = b && typeof b === 'object' ? (b.tur === KENDI ? KENDI : 'bizim') : null;
  } catch {}
  // Açık kaynak kopya: deponun kendisinde paket.json yoksa (kaynaktan çalışma) varsayılan kip 'kendi'dir: sihirbaz, QR eşleşme,
  // yerel sunucu, ayrı ~/.bridg3* klasörleri. Eski çok cihazlı (bulut Worker) kipi için BRIDG3_KIP=bizim verilir.
  if (tur === null && fsMod === fs && anahtar === DEPO && process.env.BRIDG3_KIP !== 'bizim') tur = KENDI;
  if (fsMod === fs) onbellek.set(anahtar, tur);
  return tur;
}

const kendiPaketi = (depo, fsMod) => paketTuru(depo, fsMod) === KENDI;
const kendiKurulumu = (ayar, depo, fsMod) => ayar?.sunucu_modu === 'yerel' || kendiPaketi(depo, fsMod);
const paketKimligi = (depo, fsMod) => (kendiPaketi(depo, fsMod) ? KENDI_PAKET : BIZIM_PAKET);
const veriKimligi = (ayar, depo, fsMod) => (kendiKurulumu(ayar, depo, fsMod) ? KENDI_VERI : BIZIM_VERI);
const durumKimligi = (depo, fsMod) => (kendiPaketi(depo, fsMod) ? KENDI_DURUM : BIZIM_DURUM);
const sifirla = () => onbellek.clear();

// Köprü klasörü: ek boşsa ana kök (~/.cihaz-koprusu | ~/.bridg3), değilse yuva/yan klasör (~/.cihaz-koprusu-2, -ag, -sunucu...).
const ev0 = ev => ev || require('os').homedir();
const kopruDizini = (ek = '', ev, depo, fsMod) => path.join(ev0(ev), durumKimligi(depo, fsMod).kopruOnek + (ek ? `-${ek}` : ''));
const veriKoku = (ev, depo, fsMod) => kopruDizini('', ev, depo, fsMod);
const sunucuDizini = (ev, depo, fsMod) => kopruDizini('sunucu', ev, depo, fsMod);
const gelenKlasoru = (ev, depo, fsMod) => path.join(ev0(ev), durumKimligi(depo, fsMod).gelen);
const mcpAdi = (depo, fsMod) => durumKimligi(depo, fsMod).mcpAdi;
const chromeMcpAdi = (depo, fsMod) => durumKimligi(depo, fsMod).chromeMcpAdi;
// Köprü dizinine kopyalanan MCP (ortak/ yanında yok) kökü bilemez: kendi kurulumunda MCP kaydına bu ortam eklenir.
// Bizim kurulumda boş (kayıt bugünküyle aynı).
const mcpOrtami = (ev, depo, fsMod) => (kendiPaketi(depo, fsMod)
  ? { BRIDG3_VERI_KOKU: veriKoku(ev, depo, fsMod), BRIDG3_GELEN: gelenKlasoru(ev, depo, fsMod), BRIDG3_DOGRUDAN_PORT: String(KENDI_DURUM.dogrudanPort),
    BRIDG3_MCP_ADI: KENDI_DURUM.mcpAdi }
  : {});

// Servis ortak Chrome aracını (yerel/chrome-araci.js, Chrome'a tek CDP bağlantısı) başlatsın mı. Bizim kurulumda hep evet.
// Kendi kurulumu paketinde: ayar.chrome_araci true/false ise o; yoksa bizim kurulumun Chrome soketi bu Mac'te varsa hayır
// (aynı Chrome'a iki servis bağlanırsa sekme kilidi ve izin istemi ikiye bölünür), yoksa evet.
// Windows'ta soket dosyası yoktur (adlandırılmış boru; boruyu yoklamak bir bağlantı örneğini tüketir): bizim Chrome aracının
// açılışta yazdığı anahtar dosyasına bakılır.
function chromeAraciAcikMi(ayar, { ev, varMi = f => fs.existsSync(f), depo, fsMod, platform = process.platform } = {}) {
  if (durumKimligi(depo, fsMod).chromeAraci === 'acik') return true;
  if (typeof ayar?.chrome_araci === 'boolean') return ayar.chrome_araci;
  return !varMi(path.join(ev0(ev), BIZIM_DURUM.kopruOnek, 'chrome', platform === 'win32' ? 'anahtar' : 'arac.sock'));
}

module.exports = { DEPO, chromeAraciAcikMi, bizimAdresleri, bizimYerelModel, KENDI, BIZIM_PAKET, KENDI_PAKET, BIZIM_VERI, KENDI_VERI, BIZIM_DURUM, KENDI_DURUM, paketTuru, kendiPaketi,
  kendiKurulumu, paketKimligi, veriKimligi, durumKimligi, sifirla, kopruDizini, veriKoku, sunucuDizini, gelenKlasoru, mcpAdi, chromeMcpAdi,
  mcpOrtami };
