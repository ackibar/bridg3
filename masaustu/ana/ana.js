// Bridg3 masaüstü: Electron ana süreci. Pencere, Windows'ta sistem tepsisi, Mac'te menü çubuğu,
// arayüzün dosyaları (bridg3://) ve yerel medya önizlemesi (medya://), sohbet motoru ve terminal.
// Arayüz Node'a erişemez (contextIsolation, sandbox); yalnız onyukle.js'in açtığı dar API'yi kullanır.

const { app, BrowserWindow, Tray, Menu, ipcMain, dialog, shell, clipboard, nativeImage, protocol, session, safeStorage, powerMonitor, systemPreferences, Notification, nativeTheme, screen, globalShortcut, desktopCapturer } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Readable } = require('stream');

// Yerel hesaplar (hesaplar.js): Hesap 1 ve varsa Ek hesap tek uygulamada; sohbet, gelen görev, komut kuyruğu ve kurulum
// hesap başınadır. veri.js Hesap 1'in köprüsüdür (KOPRU_DIZIN ortamda verilmişse o: deneme örneği).
const hesaplar = require('./hesaplar');
const HESAPLAR = hesaplar.hesaplariCoz();
const hesapBul = no => HESAPLAR.find(h => h.no === Number(no)) || HESAPLAR[0];
const veri = require('./veri');
const motor = require('./motor');
const CliOturum = require('./cli-oturum');
let cliKayitMod = null; // Claude dışı sohbetlerin kalıcı kaydı (cli-kayit.js; köprü dizininde)
const cliKayit = () => (cliKayitMod ||= require('./cli-kayit').kur(veri.AYAR_DIZINI));
let bolumKayitMod = null; // Aynı sohbette devir bölümleri (sohbet-bolum.js; köprü dizininde)
const bolumKayit = () => (bolumKayitMod ||= require('./sohbet-bolum').kur(veri.AYAR_DIZINI));
const oturumlar = require('./oturumlar');
const oturumDiziniMod = require('./oturum-dizini');
const { arsivBagla } = require('./oturum-arsiv-bagla');
const devamNotuMod = require('./devam-notu');
const ekler = require('./ekler');
const medya = require('./medya');
const terminal = require('./terminal');
const kilitMod = require('./kilit');
const biyometriMod = require('./biyometri');
const oturumDuzen = require('./oturum-duzen');
const uzakOturum = require('./uzak-oturum');
const ses = require('./ses');
let sesCanli = null; // canlı sesle yazma; ilk kullanımda kurulur
const kurulum = require('./kurulum');
const ilkKurulum = require('./ilk-kurulum');
const { ciz } = require('./simge');
const { ayarDeposu, TERCIH_ALANLARI } = require('./ayar');
const { tepsiSablonu, macUygulamaSablonu } = require('./menu');
const { baglamMenuSablonu } = require('./baglam-menu');
const { t, dilKur, etkinDil } = require('./dil');
const { gorselIzni: gorselIzniModulu } = require('./gorsel-izin');
const { olayMedyasi: olayMedyasiModulu } = require('./medya-secim');
const altAjan = require('./alt-ajan');
const { oneGetir, ilkGosterimBagla } = require('./one-getir');
const { bekciKur } = require('./bekci');
const { guvenliKipKur } = require('./guvenli-kip');
const saglamKopya = require('./saglam');

const MAC = process.platform === 'darwin', WIN = process.platform === 'win32';
const ARAYUZ = path.join(__dirname, '..', 'arayuz');
const ORTAK = path.join(veri.DEPO, 'sunucu', 'public'); // telefonla ortak: simge.js ve yazi/ (fontlar)
const MODULLER = path.join(__dirname, '..', 'node_modules');
const { surumDegisti } = require('./ipc-uyari-mantik');
const anaKodMtime = () => fs.readdirSync(__dirname).filter(ad => ad.endsWith('.js'))
  .reduce((enYeni, ad) => Math.max(enYeni, fs.statSync(path.join(__dirname, ad)).mtimeMs), 0);
let anaBaslangicSurumu = 0;
setImmediate(() => { try { anaBaslangicSurumu ||= anaKodMtime(); } catch {} });
// Arayüz kökleri tek nesnede: güvenli kipte "Son sağlam sürümle aç" bridg3:// kökünü geçici olarak sağlam kopyaya çevirir (guvenli-kip.js).
const kokler = { arayuz: ARAYUZ, ortak: ORTAK };
// İstasyonlar (istasyon.js ortak altyapı): gömülü canlı arayüz ve durum şeridi.
// Yayın Merkezi (istasyon-ym.js) ve Tezgâh (istasyon-tezgah.js).
const istasyon = require('./istasyon');
const istasyonYm = require('./istasyon-ym');
const istasyonTezgah = require('./istasyon-tezgah');
let faturaFisNesne = null;
const faturaFis = () => (faturaFisNesne ||= require('./fatura-fis').faturaFis());
const ISTASYONLAR = { [istasyonYm.AD]: istasyonYm, tezgah: istasyonTezgah };
// Telefona giden istasyon özeti (istasyon-ozet.js; anahtar Mac'te kalır).
// Açılış teşhisi (acilis-teshis.js): ~/.cihaz-koprusu-masaustu/acilis.log (deneme örneğinde BRIDG3_USERDATA altında).
const acilisTeshis = require('./acilis-teshis');
// Kişiye özel kimlikler (ortak/kimlik.cjs): bayraksız (bizim kurulum) değerler bugünküyle aynı; kendi kurulumu paketinde ayrı klasör ve kimlik.
const PAKET_KIMLIGI = require('../../ortak/kimlik.cjs').paketKimligi();
const MASAUSTU_DIZINI = process.env.BRIDG3_USERDATA ? path.resolve(process.env.BRIDG3_USERDATA) : path.join(os.homedir(), PAKET_KIMLIGI.masaustuDizini); // günlük ve son sağlam sürümler (saglam/)
const acilisYaz = acilisTeshis.gunlukYazici({ dizin: MASAUSTU_DIZINI });
let bekci = null, guvenli = null; // bekci.js (pencere başına) ve guvenli-kip.js (whenReady'de kurulur)
let istasyonOzeti = null;

protocol.registerSchemesAsPrivileged([
  { scheme: 'bridg3', privileges: { standard: true, secure: true, supportFetchAPI: true } },
  { scheme: 'medya', privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true } },
]);

// Windows: görev çubuğu, Alt+Tab ve sistem bildirimleri sabit Bridg3 kimliğini kullanır.
const windowsKimlik = require('./windows-kimlik');
windowsKimlik.kur({ app, platform: process.platform });
const UYGULAMA_KIMLIGI = windowsKimlik.KIMLIK;
// Deneme örneği (BRIDG3_KANCASIZ=1) ayrı userData ister: tek örnek kilidi userData'dadır, yoksa çalışan uygulamayı öne getirip çıkar.
if (process.env.BRIDG3_KANCASIZ === '1' && process.env.BRIDG3_USERDATA) app.setPath('userData', path.resolve(process.env.BRIDG3_USERDATA));
// Kendi kurulumu paketi kendi userData'sını kullanır (ayar, tek örnek kilidi, kilit, tünel ikilisi): bizim Bridg3'le aynı Mac'te çakışmaz.
else if (PAKET_KIMLIGI.userData) app.setPath('userData', path.join(app.getPath('appData'), PAKET_KIMLIGI.userData));
// Deneme sürücüsü (BRIDG3_DENEME): pencere başka pencerelerin arkasındayken de çizilsin (ekran görüntüsü bayat kalmasın).
// mute-audio: deneme kopyası hiç ses çıkarmaz (bildirim sesi, medya önizlemesi).
if (process.env.BRIDG3_DENEME) for (const a of ['disable-backgrounding-occluded-windows', 'disable-renderer-backgrounding', 'mute-audio']) app.commandLine.appendSwitch(a);
// Tek kopya: ikinci açılış var olan pencereyi öne getirir (second-instance). Eski "--profil=2" (Bridg3 2 başlatıcısı)
// artık ayrı örnek açmaz: aynı kilide takılır, açık uygulama öne gelir; ilk açılışsa bayrak yok sayılır.
if (!app.requestSingleInstanceLock()) app.exit(0);

// --- Uygulama ayarı (userData/ayar.json): görünüm, dil, SSH hedefleri, son seçimler (ayar.js) ---
const VARSAYILAN = { acilirDuzey: 'onemli', acilirSes: true, sessizBitis: 0, yaziBoyu: 'orta', durumGosterge: 'adimlar', ssh: [{ ad: 'Mac', ssh: 'mac' }], model: 'sonnet', efor: 'medium', kip: 'auto', cwd: os.homedir(), terminalAcik: false, chrome: true, bilgisayar: false, otomatikModel: false, bostaOtomatikSikistir: false, panoAcik: true, panoTelefon: false, oturumDevirAcik: false, oturumDevirEsikToken: 150000, oturumDevirEsikSikistirma: 3,
  // Kendi kurulumu paketinde otomatik oturum arşivi (eski Claude kayıtlarını nota çevirip SİLER) kullanıcı Ayarlar'dan açana dek kapalı:
  // yeni kurulumda ilk açılıştan 5 dk sonra kullanıcının ~/.claude kayıtlarına sormadan dokunmasın. Bizim kurulumda değişmez (açık).
  // Oturum dizini (oturum-dizini.js: oturumların başlık ve özeti için konuşma metni ücretsiz OpenCode modellerine gider) de kendi
  // paketinde kullanıcı açana dek kapalı: kendi kurulumunda hiçbir arka plan işi kullanıcının verisini sormadan dış modele göndermez.
  // Kendi paketinde hazır SSH hedefi de yok ('mac' bizim makinenin adı); kullanıcı kendi hedefini Ayarlar'dan ekler.
  ...(PAKET_KIMLIGI.tur === 'kendi' ? { ssh: [], oturumArsivAcik: false, oturumDiziniAcik: false } : {}) }; // otomatik devir varsayılan kapalı (oturum-devir.js)
const ayarlar = ayarDeposu({ yol: () => path.join(app.getPath('userData'), 'ayar.json'), varsayilan: VARSAYILAN, kopruAyari: () => veri.ayarOku(), sistemDili: () => app.getLocale() });
const ayarAl = () => ayarlar.al();
// Ek bölümler (ortak/moduller.cjs): sunucu_modu 'yerel' değilse hepsi açık (bizim kurulum, davranış değişmez).
const modulAcikMi = ad => ayarAl().moduller?.[require('../../ortak/moduller.cjs').ISTASYON_MODUL[ad] || ad] !== false;
// Tek kullanıcı (23 Eki 2026 kararı): kullanıcı geçişi ve kişi ayrımı yok. KULLANICI yalnız eski kayıtlarla uyumlu anahtardır
// (ayar.json tercihleri, oturum-duzen.json, kilit.json, sunucudaki kullanici_ayar satırı).
const KULLANICI = 'yerel';
let uzakTerminal = null; // uzak-terminal.js UzakTerminal (ipcBagla)
let canli = null; // canli.js CanliBaglanti (sunucunun canlı yayını → arayüze 'canli-olay')
let gorevAlici = null; // gorev-alici.js: bu makinenin yuvalarına (hesap başına) gelen görevler (VS Code eklentisinin yerine)
let apiAnahtar = null; // ana/api-anahtar.js
let apiAnahtarSunucu = null; // Mac-API anahtar soketi (ana/api-anahtar.js)
let gaAnahtar = null; // ana/ga-anahtar.js
let gaAnahtarSunucu = null; // Mac-GA anahtar soketi (ana/ga-anahtar.js)
let iscilerVeri = null; // isciler.js kur(): işçiler ekranının verisi (kota önbelleği ilk çağrıda kurulur)
let oturumDizini = null; // oturum-dizini.js kur(): özet/anahtar kelime dizini (arka planda, dakikada 1)
let katman = null; // katman.js: her uygulamanın üstündeki yarı saydam Bridg3 katmanı (genel kısayol, hap / panel)
let acilir = null; // acilir-bagla.js: sağ alt köşedeki açılır bildirim (iş bitti, izin, soru, istasyon olayları)
let pano = null; // pano.js: ortak pano eşitleyicisi (Mac ↔ Windows, uçtan uca şifreli)
let driveBag = null; // drive-bagla.js: Google Drive eşitleyicisi (devam notları, oturum aynası, md yedeği)
// Kendi sunucun (yerel-sunucu.js): yalnız köprü ayarında sunucu_modu 'yerel' varsa; yoksa hiçbir yeni kanal ve süreç yok.
const yerelSunucu = require('./yerel-sunucu');
const yerelSunucuEtkin = () => yerelSunucu.etkinMi(veri.ayarOku());
let yerelSunucuNesne = null;
// Deneme örneği (BRIDG3_KANCASIZ) çalışan uygulamanın işini almaz; ortamda ayrı KOPRU_DIZIN verilirse onu kullanır.
const denemeOrnegi = (h = HESAPLAR[0]) => process.env.BRIDG3_KANCASIZ === '1' && !h.ortamdanKopru;
// Deneme sürücüsünde (BRIDG3_SAHTE_SUNUCU) sunucuyla eşitleme yapılmaz.
const SAHTE_SUNUCU = !!(process.env.BRIDG3_DENEME && process.env.BRIDG3_SAHTE_SUNUCU);
// Kilit (kilit.js): whenReady'de kurulur.
let kilit = null;
const kilitli = () => !!kilit?.kilitli();

// Dil değişince ana sürecin dili ve menüler yeniden kurulur (arayüz kendini yeniden yükler).
// Kullanıcıya bağlı tercihler değiştiyse sunucuyla da eşitlenir.
function ayarYaz(yama) {
  const a = ayarlar.guncelle(yama);
  if (yama.dil !== undefined) { dilKur(a.dilTercih, app.getLocale()); if (tepsi) menuleriKur(); }
  if (yama.katmanKisayol !== undefined) katman?.ayarDegisti(); else if (Object.keys(yama).some(k => k.startsWith('katman'))) katman?.yayinla();
  if (veri.kurulu() && !SAHTE_SUNUCU && Object.keys(yama || {}).some(k => TERCIH_ALANLARI.includes(k))) {
    veri.kullaniciAyarYaz({ kullanici: KULLANICI, tercihler: ayarlar.tercihlerAl() }).catch(() => {});
  }
  if (yama.moduller !== undefined) {
    // Servis (yerel/servis.js) köprü ayarını okur: kullanıcının seçimi oraya da yazılır; telefon için tercihler eşitlenir.
    try {
      const istemci = require(path.join(veri.DEPO, 'mcp', 'istemci.js'));
      const secim = require('../../ortak/moduller.cjs').temizle(JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'ayar.json'), 'utf8')).moduller);
      if (secim) istemci.ayarYaz({ ...istemci.ayarOku(), moduller: secim });
    } catch {}
    if (veri.kurulu() && !SAHTE_SUNUCU) veri.kullaniciAyarYaz({ kullanici: KULLANICI, tercihler: ayarlar.tercihlerAl() }).catch(() => {});
  }
  if (yama.panoAcik !== undefined || yama.panoTelefon !== undefined) pano?.ayarDegisti();
  return a;
}

function duzenEsitle() {
  if (!veri.kurulu() || SAHTE_SUNUCU) return;
  veri.kullaniciAyarYaz({ kullanici: KULLANICI, duzen: oturumDuzen.oku(veri.AYAR_DIZINI) }).catch(() => {});
}

// Sunucudaki oturum düzenini ve tercihlerini çeker; sunucuda henüz kayıt yoksa yereldeki dolu veriyi yükler.
async function kullaniciEsitle() {
  if (!veri.kurulu() || SAHTE_SUNUCU) return;
  try {
    const r = await Promise.race([
      veri.kullaniciAyarOku({ kullanici: KULLANICI }),
      new Promise((_, ret) => setTimeout(() => ret(new Error('timeout')), 1500)),
    ]);
    const yama = {};
    if (r?.duzen && typeof r.duzen === 'object') {
      oturumDuzen.yazKullanici(veri.AYAR_DIZINI, r.duzen);
    } else if (oturumDuzen.doluMu(oturumDuzen.oku(veri.AYAR_DIZINI))) {
      yama.duzen = oturumDuzen.oku(veri.AYAR_DIZINI);
    }
    if (r?.tercihler && typeof r.tercihler === 'object') {
      const a = ayarlar.tercihlerUygula(r.tercihler);
      dilKur(a.dilTercih, app.getLocale());
      if (tepsi) menuleriKur();
    } else {
      const yerelTercih = ayarlar.tercihlerAl();
      if (Object.keys(yerelTercih).length) yama.tercihler = yerelTercih;
    }
    if (Object.keys(yama).length) veri.kullaniciAyarYaz({ kullanici: KULLANICI, ...yama }).catch(() => {});
  } catch {}
}

// --- Dosya sunumu ---
const TURLER = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json', '.map': 'application/json', '.m4a': 'audio/mp4' };
const MEDYA_TURU = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', svg: 'image/svg+xml', avif: 'image/avif', mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mkv: 'video/x-matroska', mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg', flac: 'audio/flac', opus: 'audio/ogg', pdf: 'application/pdf' };
const CSP = "default-src 'none'; script-src bridg3:; style-src bridg3: 'unsafe-inline'; font-src bridg3:; img-src bridg3: medya: data:; media-src medya:; frame-src medya:; object-src medya:; connect-src bridg3:; base-uri 'none'; form-action 'none'";
const icinde = (kok, tam) => tam === kok || tam.startsWith(kok + path.sep);

// bridg3://uygulama/<yol>: arayüz; /ortak/ ve /yazi/ telefonun dosyaları; /modul/ xterm.
function uygulamaDosyasi(url) {
  const yol = decodeURIComponent(new URL(url).pathname);
  // Güvenli kip sayfası her zaman güncel kaynaktan (sağlam kopyaya geçilmiş olsa da); öbür dosyalar geçerli köklerden.
  let kok = yol === '/guvenli.html' || yol === '/guvenli.js' ? ARAYUZ : kokler.arayuz, ic = yol;
  if (yol.startsWith('/ortak/')) { kok = kokler.ortak; ic = yol.slice(6); }
  else if (yol.startsWith('/yazi/')) { kok = path.join(kokler.ortak, 'yazi'); ic = yol.slice(5); }
  else if (yol.startsWith('/modul/@xterm/')) { kok = path.join(MODULLER, '@xterm'); ic = yol.slice(13); }
  const tam = path.resolve(kok, '.' + (ic === '/' ? '/index.html' : ic));
  if (!icinde(kok, tam) || !fs.existsSync(tam) || !fs.statSync(tam).isFile()) return new Response('yok', { status: 404 });
  // no-store: ⌘R her zaman diskteki güncel arayüzü yükler.
  const basliklar = { 'content-type': TURLER[path.extname(tam)] || 'application/octet-stream', 'cache-control': 'no-store' };
  if (tam.endsWith('.html')) basliklar['content-security-policy'] = CSP;
  return new Response(fs.readFileSync(tam), { headers: basliklar });
}

// medya://dosya/<kodlu yol>: yalnız arayüze verilen (ek ya da yanıtta geçen) dosyalar. Video için Range desteklenir.
const izinler = ekler.izinKumeleri(() => KULLANICI);
const medyaIzni = izinler.ver;
// Mesajda ya da araç sonucunda geçen medya (ana/medya-secim.js) izin kümesine girer; araç sonucundan yalnız bu turda
// üretilen ve sohbette önce gösterilmemiş olanlar kart olur.
function olayMedyasi(e, gosterilen, turBaslangic) {
  return olayMedyasiModulu(e, { gosterilen, turBaslangic, medyaBul: medya.medyaBul, izinVer: medyaIzni });
}
function gorselIzni(g) {
  return gorselIzniModulu(g, { uzantiTuru: medya.uzantiTuru, medyaBul: medya.medyaBul, izinVer: medyaIzni });
}
function medyaDosyasi(istek) {
  const istenen = path.resolve(decodeURIComponent(new URL(istek.url).pathname.slice(1)));
  const tur = MEDYA_TURU[path.extname(istenen).slice(1).toLowerCase()];
  if (!izinler.var(istenen) || !tur) return new Response('izin yok', { status: 403 });
  // Gerçek yol da medya olmalı (izinden sonra bağ başka dosyaya çevrilmişse sunulmaz).
  const yol = medya.sunulabilir(istenen, Object.keys(MEDYA_TURU));
  if (!yol) return new Response('yok', { status: 404 });
  let st;
  try { st = fs.statSync(yol); } catch { return new Response('yok', { status: 404 }); }
  const aralik = /bytes=(\d*)-(\d*)/.exec(istek.headers.get('range') || '');
  if (aralik) {
    const bas = aralik[1] ? Number(aralik[1]) : 0;
    const son = Math.min(aralik[2] ? Number(aralik[2]) : st.size - 1, st.size - 1);
    if (bas > son) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${st.size}` } });
    return new Response(Readable.toWeb(fs.createReadStream(yol, { start: bas, end: son })), { status: 206, headers: {
      'content-type': tur, 'content-length': String(son - bas + 1), 'content-range': `bytes ${bas}-${son}/${st.size}`, 'accept-ranges': 'bytes' } });
  }
  return new Response(Readable.toWeb(fs.createReadStream(yol)), { headers: { 'content-type': tur, 'content-length': String(st.size), 'accept-ranges': 'bytes' } });
}

// --- Pencere, tepsi, menü ---
let pencere = null, tepsi = null, cikiliyor = false;
// Uygulama simgesi tek yerden: simge/bridg3-1024.png (logo değişince yalnız o dosya; paket simgeleri simge/simge-uret.sh).
// Dosya yoksa ya da okunamazsa çizilen logo (simge.js). Mac menü çubuğundaki tek renkli şablon simge simge.js'ten çizilir.
const SIMGE_PNG = path.join(veri.DEPO, 'simge', 'bridg3-1024.png');
let simgeKaynak;
function simgeResmi(boy) {
  simgeKaynak ??= (() => { try { const r = nativeImage.createFromPath(SIMGE_PNG); return r.isEmpty() ? null : r; } catch { return null; } })();
  return simgeKaynak ? simgeKaynak.resize({ width: boy, height: boy, quality: 'best' }) : nativeImage.createFromBuffer(ciz(boy));
}

let ilkAcilis = true;
function pencereAc() {
  if (pencere && !pencere.isDestroyed()) return oneGetir(pencere, { app, screen });
  const gizli = ilkAcilis && process.argv.includes('--gizli');
  ilkAcilis = false;
  pencere = new BrowserWindow({
    width: 1280, height: 820, minWidth: 900, minHeight: 600, show: false, backgroundColor: '#0A0A0B', title: 'Bridg3',
    icon: WIN ? simgeResmi(256) : undefined,
    titleBarStyle: 'hidden',
    ...(WIN ? { titleBarOverlay: { color: '#0A0A0B', symbolColor: '#9A9AA2', height: 36 } } : { trafficLightPosition: { x: 24, y: 14 } }),
    webPreferences: { preload: path.join(__dirname, 'onyukle.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, spellcheck: false, webviewTag: true },
  });
  // webview yalnız istasyonlar için: adresi, oturumu ve tercihleri istasyon.js zorlar (her istasyon kendi kökeni ve oturumu).
  istasyon.webviewKoru(pencere.webContents, { shell, session, istasyonlar: Object.values(ISTASYONLAR), anaPencereYenile: () => anaPencereYenile() });
  // Başlığı ana süreç yazar (pencereBasligi); sayfanın <title>'ı onu ezmez.
  pencere.on('page-title-updated', e => e.preventDefault());
  pencere.loadURL('bridg3://uygulama/index.html');
  ilkGosterimBagla(pencere, { app, screen, gizli });
  // ready-to-show 8 sn içinde gelmezse de gösterilir; çökme / yükleme hatasında bir kez yeniden yüklenir (acilis-teshis.js).
  // Bekçi (bekci.js): nabız, çökme ve takılmada yeniden yükleme; art arda 2 başarısız yüklemede güvenli kip. Yeniden yükleme kararı onda.
  bekci = bekciKur(pencere, { yaz: acilisYaz, guvenliAc: neden => guvenli.ac(neden) });
  // Duman testi (duman/calistir.js): yalnız ayrı userData'lı kancasız deneme kopyasında; gerçek uygulamada hiçbir zaman çalışmaz.
  if (process.env.BRIDG3_DUMAN && process.env.BRIDG3_KANCASIZ === '1' && process.env.BRIDG3_USERDATA) {
    require('./duman').bagla(pencere, { app, bekci: () => bekci, rapor: process.env.BRIDG3_DUMAN, beklenen: process.env.BRIDG3_DUMAN_BEKLENEN || 'ana', yaz: acilisYaz, kapanis: () => { try { driveBag?.kapat(); } catch {} } });
  }
  acilisTeshis.izle(pencere, { yaz: acilisYaz, goster: () => pencere && oneGetir(pencere, { app, screen }), gizli, kurtar: neden => bekci.yenile(neden) });
  // Geliştirme: betikle gezip ekran görüntüsü alma (deneme/surucu.js).
  if (process.env.BRIDG3_DENEME) pencere.webContents.once('did-finish-load', () => require('../deneme/surucu')(pencere, app, { acilir: () => acilir }));
  acilir?.pencereBagla(pencere);
  // Kapatınca uygulama tepside / menü çubuğunda yaşamaya devam eder.
  pencere.on('close', e => { if (!cikiliyor) { e.preventDefault(); pencere.hide(); } });
  pencere.on('closed', () => { sohbetAkisi.temizle(); pencere = null; });
  pencere.webContents.on('did-start-loading', () => sohbetAkisi.temizle());
  // Dış bağlantılar pencere içinde açılmaz.
  pencere.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  pencere.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('bridg3://')) e.preventDefault(); });
  pencere.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && (input.key === 'r' || input.key === 'R')) {
      const mod = MAC ? (input.meta && !input.control && !input.alt && !input.shift) : (input.control && !input.meta && !input.alt && !input.shift);
      if (mod) {
        event.preventDefault();
        anaPencereYenile();
      }
    }
  });
  pencere.webContents.on('context-menu', (_e, params) => {
    const sablon = baglamMenuSablonu(params, {
      t,
      platform: process.platform,
      eylem: {
        yeniSohbetteSor: metin => { pencereAc(); gonderArayuze('katman-gorev', { metin }); },
        tarayicidaAc: url => { if (/^https?:\/\//i.test(url)) shell.openExternal(url); },
        baglantiKopyala: url => clipboard.writeText(url),
        googledaAra: metin => shell.openExternal(`https://www.google.com/search?q=${encodeURIComponent(metin.slice(0, 500))}`),
        finderdanGoster: yol => shell.showItemInFolder(yol),
        varsayilanUygulamaylaAc: yol => shell.openPath(yol),
        yoluKopyala: yol => clipboard.writeText(yol),
        terminaldeYaz: komut => { pencereAc(); gonderArayuze('terminal-komut', komut); },
        gorseliKopyala: (x, y) => { try { pencere?.webContents.copyImageAt(x, y); } catch {} },
        gorseliFarkliKaydet: srcURL => { if (srcURL) { try { pencere?.webContents.downloadURL(srcURL); } catch {} } },
        yenile: () => anaPencereYenile(),
        panoKopyala: metin => clipboard.writeText(metin),
      },
    });
    if (sablon.length > 0) {
      Menu.buildFromTemplate(sablon).popup({ window: pencere, x: params.x, y: params.y });
    }
  });
  return pencere;
}

let sonYenilemeZamani = 0;
function anaPencereYenile() {
  if (!pencere || pencere.isDestroyed() || !pencere.isVisible() || pencere.isMinimized()) return;
  const simdi = Date.now();
  if (simdi - sonYenilemeZamani < 500) return;
  sonYenilemeZamani = simdi;
  pencere.webContents.reload();
}

function git(bolum) { pencereAc(); pencere.webContents.send('git', bolum); }

// Tepsi bir kez kurulur; menüleri (tepsi + Mac uygulama menüsü) dil değişince menuleriKur yeniden kurar (menu.js).
const menuEylemi = { ac: () => pencereAc(), git: b => git(b), cik: () => { cikiliyor = true; app.quit(); }, katmanDegistir: () => katman?.degistir(katman.kip() === 'gizli' ? 'ac' : 'kapat'), yenile: () => anaPencereYenile() };
let bildirimDurumu = { sessiz: false, sayi: 0, kritik: 0 };
function tepsiKur() {
  // Mac: menü çubuğunda tek renkli şablon simge; Windows: renkli tepsi simgesi.
  const resim = MAC ? nativeImage.createFromBuffer(ciz(32, { tek: [0, 0, 0] }), { scaleFactor: 2 }) : simgeResmi(32).resize({ width: 16, height: 16 });
  if (MAC) resim.setTemplateImage(true);
  tepsi = new Tray(resim);
  if (WIN) tepsi.on('click', () => (pencere?.isVisible() && pencere.isFocused() ? pencere.hide() : pencereAc()));
  menuleriKur();
}
function menuleriKur() {
  tepsi.setContextMenu(Menu.buildFromTemplate(tepsiSablonu(t, { ...menuEylemi, sessiziDegistir: () => acilir?.sessiziDegistir() }, { ...bildirimDurumu, katman: katman ? katman.kip() !== 'gizli' : null })));
  Menu.setApplicationMenu(MAC ? Menu.buildFromTemplate(macUygulamaSablonu(t, menuEylemi)) : null);
  tepsi.setTitle?.(bildirimDurumu.kritik ? '!' : bildirimDurumu.sessiz && bildirimDurumu.sayi ? String(bildirimDurumu.sayi) : '');
  tepsi.setToolTip(bildirimDurumu.kritik ? `${t('masaustu.acilir.onay_bekliyor', { n: bildirimDurumu.kritik })}`
    : bildirimDurumu.sessiz && bildirimDurumu.sayi ? t('masaustu.acilir.sessiz_sayi', { n: bildirimDurumu.sayi }) : 'Bridg3');
}

// Windows: kur-bridg3.ps1'in Başlat menüsü / masaüstü kısayollarına uygulama kimliği yazılır (bir kez; WScript kısayola
// kimlik yazamaz). Böylece bildirimler ve görev çubuğu "Bridg3" adı ve simgesiyle görünür.
function kisayolKimligi() {
  for (const yer of [path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs'), app.getPath('desktop')]) {
    const yol = path.join(yer, 'Bridg3.lnk');
    try {
      if (!fs.existsSync(yol) || shell.readShortcutLink(yol).appUserModelId === UYGULAMA_KIMLIGI) continue;
      shell.writeShortcutLink(yol, 'update', { appUserModelId: UYGULAMA_KIMLIGI });
    } catch {}
  }
}

// --- Sohbet oturumları (bu makinede çalışan claude süreçleri) ---
const sohbetler = new Map(); // anahtar → { o: Oturum, baslik, durum, sonEylem, baslangic, izinler }
let sohbetSayac = 0;
// Kilitliyken arayüze yalnız kilit haberi gider (sohbet akışı, görev kartı, canlı olay gitmez; açılınca arayüz yeniden yüklenir).
const dogrudanGonder = (kanal, ...a) => { if (pencere && !pencere.isDestroyed() && (!kilitli() || kanal === 'kilit')) pencere.webContents.send(kanal, ...a); };
const sohbetAkisi = require('./sohbet-akis').akisKur({ gonder: (anahtar, e) => dogrudanGonder('sohbet', anahtar, e) });
const gonderArayuze = (kanal, ...a) => {
  if (kanal === 'kilit') sohbetAkisi.temizle();
  if (kanal === 'sohbet') {
    if (pencere && !pencere.isDestroyed() && !kilitli()) sohbetAkisi.olay(...a);
  } else dogrudanGonder(kanal, ...a);
};

function claudeYolu() {
  const a = veri.ayarOku();
  if (a.claude_yol && fs.existsSync(a.claude_yol)) return a.claude_yol;
  // Bilinen kurulum yerleri; hiçbiri yoksa PATH'teki claude.
  const adaylar = WIN ? [path.join(os.homedir(), '.local', 'bin', 'claude.exe')]
    : [path.join(os.homedir(), '.local', 'bin', 'claude'), path.join(os.homedir(), '.claude', 'local', 'claude'), '/opt/homebrew/bin/claude', '/usr/local/bin/claude'];
  return adaylar.find(y => fs.existsSync(y)) || 'claude';
}
// Sohbet sürecinin ortamı: hesabın Claude ve köprü dizini (hesaplar.js hesapOrtami).
function claudeOrtami(h = HESAPLAR[0]) {
  const o = hesaplar.hesapOrtami(h, process.env);
  o.BRIDG3 = '1';
  for (const k of Object.keys(o)) if (k.startsWith('ELECTRON_')) delete o[k];
  // Finder'dan açılınca PATH kısa gelir; claude'un MCP sunucuları (node) bulunamaz.
  if (!WIN) o.PATH = [...new Set([path.join(os.homedir(), '.local', 'bin'), '/opt/homebrew/bin', '/usr/local/bin', ...(o.PATH || '/usr/bin:/bin:/usr/sbin:/sbin').split(':')])].join(':');
  delete o.KOPRU_KULLANICI; // tek kullanıcı: oturum sahibi ayrımı yok
  return o;
}
// Bildirimlerde hesabın yeri (cihaz adı, "Mac-2"); tek hesapta yazılmaz.
const hesapAdi = no => (HESAPLAR.length < 2 ? null : hesaplar.hesapOzeti(hesapBul(no)).cihaz || t('masaustu.profil.hesap', { no }));
// BRIDG3_KANCASIZ=1: deneme sırasında köprü kancaları çalışmasın (sunucuya olay gitmez).
const ekArg = () => [...(process.env.BRIDG3_KANCASIZ === '1' ? ['--settings', '{"disableAllHooks":true}'] : []), ...bilgisayarArg()];
// Bilgisayar kullanımı (computer use, yalnız Mac): claude 2.1.296'da yalnız etkileşimli oturumda çalışır (belge: "not available
// in non-interactive mode with the -p flag"). Yerleşik "computer-use" sunucusu -p'de kurulmaz, --mcp-config'te o ad ayrılmıştır;
// başka adla eklenen "claude --computer-use-mcp" ise oturuma bağlanmayan saplamadır (her çağrı "not wired to a session" döner).
// Bu yüzden varsayılan KAPALI; yalnız Ayarlar'dan açıkça açılırsa eklenir (claude ileride -p desteği verirse denemek için).
const bilgisayarArg = () => (MAC && ayarAl().bilgisayar === true
  ? ['--mcp-config', JSON.stringify({ mcpServers: { bilgisayar: { type: 'stdio', command: claudeYolu(), args: ['--computer-use-mcp'] } } })] : []);

function calisanOzeti() {
  return [...sohbetler.entries()].map(([anahtar, s]) => ({
    anahtar, baslik: s.baslik, durum: s.izinler.length ? 'izin' : s.o.mesgul ? 'calisiyor' : 'bosta', model: s.o.model, efor: s.o.efor,
    baslangic: s.baslangic, sonEylem: s.sonEylem, izinler: s.izinler.map(i => ({ id: i.id, ozet: i.ozet })), oturum: s.o.kimlik,
    mesgul: s.o.mesgul, cwd: s.o.cwd, kip: s.o.kip, // pencere yenilenince arayüz bu süreçlere yeniden bağlanır
    hesap: s.hesap, saglayici: s.saglayici || null, hedef: s.hedef || null,
    bolumlu: !!(s.o.kimlik && bolumKayit().bul(s.o.kimlik)), // aynı sohbette devir: geçmiş kayıttan birleşir (yenilenince arayüz yükler)
    // Gelen görevin sohbeti (gorev-alici.js): kullanıcı Başlat'a bastıysa 'elle', kendiliğinden başladıysa 'oto' (listede işçi).
    gorev: s.gorev ? (s.gorevElle ? 'elle' : 'oto') : null,
  }));
}
const calisanBildir = () => gonderArayuze('calisanlar', calisanOzeti());

// hesap: yerel hesap no (1 | 2). Geçmiş oturum sürdürülürken döküm hangi hesabın Claude dizinindeyse o hesap (oturum
// başka hesabın dizininde sürdürülemez); döküm bulunamazsa verilen hesap, o da yoksa Hesap 1.
// ek: yalnız ana süreçten (istasyon sohbeti): { ekArg, chrome }; arayüzün 'sohbet-ac' isteği bunu veremez.
// saglayici: Claude dışı hesabın canlı sohbeti (codex | opencode | gemini): bu makinedeki CLI cli-oturum.js ile
// sürer, olaylar Claude oturumuyla aynı yoldan akar. hedef: seçicideki hesap kimliği (pencere yenilenince geri yüklenir).
// ek.kullaniciActi: sohbeti kullanıcı açtı (masaüstü, üst katman, istasyon, telefon); oturum kimliği sohbet listesine yazılır
// (kullanici-oturum.js). Görev alıcısının açtığı işçi sohbeti bunu vermez.
function sohbetAc({ oturum, cwd, model, efor, kip, baslik, hesap, saglayici, hedef }, ek = {}) {
  const var_ = motor.acikOturum(sohbetler, oturum);
  if (var_) return { anahtar: var_, cwd: sohbetler.get(var_).o.cwd, mevcut: true, hesap: sohbetler.get(var_).hesap };
  const anahtar = `s${++sohbetSayac}`;
  const klasor = cwd && fs.existsSync(cwd) ? cwd : os.homedir();
  const h = (oturum && oturumHesabi(oturum)) || (hesap ? hesapBul(hesap) : HESAPLAR[0]);
  // Geçmişten açılan Claude dışı sohbet: sağlayıcı ve hedef kayıttan (cli-kayit.js).
  const kayitli = oturum && !saglayici ? cliKayit().bul(oturum) : null;
  if (kayitli) { saglayici = kayitli.saglayici; hedef = hedef || kayitli.hedef; }
  const cli = CliOturum.TURLER.includes(saglayici) ? saglayici : null;
  const o = oturumOlustur({ cli, klasor, model, efor, kip, oturum, h, ek });
  const simdi = Date.now();
  const s = { o, baslik: baslik || t('masaustu.sohbet.yeni_sohbet'), baslangic: simdi, turBaslangic: simdi, sonEylem: null, izinler: [], hesap: h.no,
    saglayici: cli, hedef: cli && typeof hedef === 'string' ? hedef.slice(0, 80) : null, ek, kullaniciActi: !!ek.kullaniciActi };
  if (s.kullaniciActi && oturum) kullaniciKaydet(oturum, ek.kaynak);
  sohbetler.set(anahtar, s);
  olayBagla(anahtar, s, o, { h, cli, ek });
  calisanBildir();
  return { anahtar, cwd: klasor, hesap: h.no };
}
// Sohbetin süreci: Claude (motor.Oturum) ya da Claude dışı CLI (cli-oturum.js). Devirde aynı sohbete yenisi de buradan kurulur.
function oturumOlustur({ cli, klasor, model, efor, kip, oturum, h, ek = {} }) {
  return cli
    ? new CliOturum.CliOturum({ tur: cli, cwd: klasor, model, efor, kip, oturum: oturum || null, ortam: claudeOrtami(h), depo: veri.DEPO })
    : new motor.Oturum({ claude: claudeYolu(), cwd: klasor, model, efor, kip, oturum: oturum || null, ortam: claudeOrtami(h), ekArg: [...ekArg(), ...(ek.ekArg || [])], chrome: ek.chrome ?? ayarAl().chrome !== false });
}
function olayBagla(anahtar, s, o, { h, cli, ek }) {
  o.on('olay', e => {
    if (s.o !== o) return; // devirle değişen eski sürecin artçı olayları (kapandı vb.) sohbete karışmaz
    devirOlayi(anahtar, s, e);
    if (e.tur === 'basladi' && e.oturum && s.bolumBagi) { try { bolumKayit().bagla(s.bolumBagi, e.oturum); } catch {} } // aynı sohbette devir: yeni bölümün oturumu
    if (e.tur === 'bitti') setImmediate(() => oturumDevirIzleyici?.notlariDenetle()); // devir notu istendiyse tur bitince hemen bak (15 sn'lik taramayı bekleme); tur olayları işlendikten sonra
    if (cli) cliKaydet(s, e);
    if (e.tur === 'ben-islendi' || e.tur === 'ben') s.turBaslangic = Date.now();
    if (e.tur === 'basladi' && e.oturum && s.kullaniciActi) kullaniciKaydet(e.oturum, ek.kaynak); // yeni sohbet ve elle Devret'in yeni bölümü
    if (e.tur === 'basladi' && e.oturum && s.gorevElle) gorunurYaz(e.oturum); // Başlat ile açılan görev listede kullanıcınındır
    if (e.tur === 'arac') s.sonEylem = e.ozet;
    driveBag?.sohbetOlayi(anahtar, e); // yuvarlanan devam notu (drive-bagla.js)
    // Kullanım paneli: Bridg3 sohbetlerinde durum satırı çalışmaz; turun limit bilgisi köprü servisinin okuduğu
    // <claude dizini>/kopru-oran.json'a yazılır (yerel/limit.js oranKaydet, servis /eklenti ile sunucuya taşır).
    if (e.tur === 'limit') try { require(path.join(veri.DEPO, 'yerel', 'limit.js')).oranKaydet({ claude_dizin: h.claude || undefined }, e.bilgi); } catch {}
    kotaIzle(anahtar, s, e);
    if (e.tur === 'izin') s.izinler.push({ id: e.id, ozet: e.ozet });
    if (e.tur === 'izin-iptal') s.izinler = s.izinler.filter(i => i.id !== e.id);
    if (e.tur === 'izin') pencereUyar(s, e);
    acilir?.sohbetOlayi(anahtar, s, e);
    katman?.sohbetOlayi(anahtar, e);
    // Agent aracının sonucu kartın içinde metin kalır (altAjan): medya-secim kart üretmez, metni arayüze gider.
    const ae = altAjan.isaretle(e, s.altAjanlar ??= new Set(), s.isciAraclar ??= new Set());
    gonderArayuze('sohbet', anahtar, ae.tur === 'arac-sonuc' && !ae.altAjan ? { ...ae, metin: undefined } : ae);
    const m = olayMedyasi(ae, s.gosterilen ??= new Set(), s.turBaslangic);
    if (m.length) gonderArayuze('sohbet', anahtar, { tur: 'medya', ogeler: m });
    if (['izin', 'izin-iptal', 'bitti', 'kapandi', 'arac', 'basladi'].includes(e.tur)) calisanBildir();
  });
}
// Kota dolunca onaylı geçiş + kayan devir notu (kota-gecis.js). Kayan not: seyrek (her 20 mesajda), OpenRouter şeridiyle (Inkling,
// günlük sınırda atlanır); kota hatasında sohbette tek kart çıkar, geçiş yalnız kullanıcı düğmeye basınca ('kota-gec') yapılır.
let kayanNotNesnesi = null;
function kayanNot() {
  return (kayanNotNesnesi ||= require('./kota-gecis').kayanNotKur({
    istem: onceki => t('masaustu.kota_gecis.not_istem', { onceki: onceki || '-' }),
    uygunMu: () => { try { return require(path.join(veri.DEPO, 'yerel', 'openrouter-serit.js')).durum().uygun; } catch { return false; } },
    ozetle: istem => new Promise((coz, red) => {
      const serit = require(path.join(veri.DEPO, 'yerel', 'openrouter-serit.js')), arka = require(path.join(veri.DEPO, 'yerel', 'opencode-arka.js'));
      require('child_process').execFile(arka.komutYolu(ayarAl()), arka.arglar(serit.OR_MODEL, istem), { timeout: 60000, maxBuffer: 1 << 20, windowsHide: true }, (hata, cikti) => {
        serit.sonucuSay(serit.OR_MODEL, { kod: hata ? 1 : 0, hata: hata?.message, cikti: String(cikti || '') });
        hata ? red(hata) : coz(String(cikti || '').trim());
      });
    }),
    gunluk: (...p) => console.error('[kayan-not]', ...p),
  }));
}
function kotaIzle(anahtar, s, e) {
  try {
    if (e.tur === 'ben' && e.metin) kayanNot().mesaj(anahtar, 'ben', e.metin);
    else if (e.tur === 'metin' && e.metin) kayanNot().mesaj(anahtar, 'model', e.metin);
    const kg = require('./kota-gecis');
    if (s.kotaKartiVar || !((e.tur === 'bitti' && e.hata) || e.tur === 'hata') || !kg.kotaHatasiMi(`${e.hata || ''} ${e.metin || ''} ${e.mesaj || ''}`)) return;
    s.kotaKartiVar = true; // sohbet başına tek kart
    const mevcut = s.saglayici || 'claude';
    (iscilerVeri ||= require('./isciler').kur({ veri, kullanici: () => KULLANICI }))().then(r => {
      const sira = kg.siradakiSaglayici(r?.kota, mevcut);
      if (!sira) { s.kotaKartiVar = false; return; }
      gonderArayuze('sohbet', anahtar, { tur: 'kota-gecis', saglayici: sira.tur, ad: SAGLAYICI_AD[sira.tur] || sira.tur });
    }).catch(() => { s.kotaKartiVar = false; });
  } catch {}
}
const SAGLAYICI_AD = { claude: 'Claude', codex: 'Codex', opencode: 'OpenCode', gemini: 'Gemini' };
// Devir (oturum-devir.js, "Devret" düğmesi): AYNI sohbette yeni bölüm. Eski mesajlar Bridg3 kaydına kopyalanır, arayüze ayırıcı gider,
// yeni süreç aynı başlık ve anahtarla sürer; ilk mesaj devir notudur. Yeni bölümün kimliği 'basladi'da, "tuttu" ilk yanıtta (bitti) yazılır.
function sohbetDevret({ anahtar, kimlik, notMetni, secim }) {
  const s = sohbetler.get(anahtar);
  if (!s || s.o.kimlik !== kimlik || s.o.mesgul) return false;
  const eskiO = s.o, h = hesapBul(s.hesap), eskiSag = s.saglayici || 'claude';
  // Kota geçişi: onaylanan farklı sağlayıcıda yeni bölüm (model/efor o sağlayıcının varsayılanı).
  const yeniSag = secim?.saglayici && secim.saglayici !== eskiSag ? secim.saglayici : eskiSag;
  const degisti = yeniSag !== eskiSag;
  if (degisti) { s.saglayici = yeniSag === 'claude' ? null : yeniSag; s.hedef = yeniSag; }
  const klasor = eskiO.cwd && fs.existsSync(eskiO.cwd) ? eskiO.cwd : os.homedir();
  const yeniO = oturumOlustur({ cli: s.saglayici, klasor, model: degisti ? undefined : eskiO.model, efor: degisti ? undefined : eskiO.efor, kip: eskiO.kip, oturum: null, h, ek: s.ek || {} });
  const kok = arsivAl().bolum.devirBaslat({ eskiId: kimlik, eskiSaglayici: eskiSag, yeniSaglayici: yeniSag, baslik: s.baslik, cwd: klasor, olaylar: arsivAl().eskiMesajlar(kimlik), notId: kimlik });
  s.devir = { kok, eskiId: kimlik, notId: kimlik, yeniId: null, tuttu: false };
  s.o = yeniO;
  s.baslangic = Date.now(); s.turBaslangic = s.baslangic; s.cliBekleyen = [];
  olayBagla(anahtar, s, yeniO, { h, cli: s.saglayici, ek: s.ek || {} });
  try { eskiO.kapat(); } catch {}
  gonderArayuze('sohbet', anahtar, { tur: 'devir', onceki: kimlik, notId: kimlik, eski: eskiSag, yeni: yeniSag, zaman: Date.now() });
  yeniO.gonder(notMetni, []);
  calisanBildir();
  return true;
}
// Devir bölümünün kimliği ve "tuttu" (ilk yanıt) haberi: sohbetAc'taki olay döngüsünden.
function devirOlayi(anahtar, s, e) {
  const d = s.devir;
  if (!d) return;
  if (e.tur === 'basladi' && e.oturum && !d.yeniId) { d.yeniId = e.oturum; try { arsivAl().bolum.bolumEkle(d.kok, e.oturum); } catch (x) { console.error('[oturum-devir]', x.message); } }
  else if (e.tur === 'bitti' && !e.hata && d.yeniId && !d.tuttu) arsivAl().devirTuttu(s).catch(x => console.error('[oturum-devir]', x.message));
}
// Claude dışı sohbetin kaydı: oturum kimliği gelince meta ve bekleyen ilk mesaj yazılır; yanıtlar eklenir.
function cliKaydet(s, e) {
  try {
    const k = cliKayit(), id = s.o.kimlik;
    if (e.tur === 'basladi' && id) {
      k.yaz(id, { saglayici: s.saglayici, hedef: s.hedef, baslik: s.baslik, cwd: s.o.cwd, model: s.o.model, efor: s.o.efor });
      for (const m of s.cliBekleyen || []) k.ekle(id, 'ben', m);
      s.cliBekleyen = [];
    } else if (e.tur === 'metin' && id) k.ekle(id, 'metin', e.metin);
    else if (e.tur === 'bitti' && id) k.yaz(id, { baslik: s.baslik, model: s.o.model, efor: s.o.efor });
  } catch {}
}
// Kullanıcının açtığı oturumlar ve donmuş adlar (kullanici-oturum.js): sohbet listesi yalnız bunları gösterir.
let kullaniciKaydi = null;
const kullaniciKayit = () => (kullaniciKaydi ||= require('./kullanici-oturum').kur(veri.AYAR_DIZINI));
function kullaniciKaydet(oturum, kaynak = 'masaustu') { try { kullaniciKayit().ekle(oturum, kaynak || 'masaustu'); } catch (e) { console.error('[kullanici-oturum]', e.message); } }
// Görev oturumunu kullanıcının sayar (oturum-duzen.js gorunur): listede işçi diye gizlenmez. Kayıt bir kez yazılır.
function gorunurYaz(oturum) {
  try {
    if (!oturumDuzen.oku(veri.AYAR_DIZINI).gorunur.includes(oturum)) {
      oturumDuzen.degistir(veri.AYAR_DIZINI, { tur: 'gorunur', oturum });
      duzenEsitle();
    }
  } catch {}
}
// Hesabın oturum dökümleri (<claude dizini>/projects); claude dizini yoksa ortamınki (~/.claude).
const oturumKoku = h => oturumlar.kok(h.claude || undefined);
const oturumHesabi = id => HESAPLAR.find(h => oturumlar.bul(id, oturumKoku(h))) || null;
// İki hesap aynı Claude dizinini gösteriyorsa oturum bir kez (ilk hesapta) listelenir.
// Sohbet listesi yalnız kullanıcının açtığı oturumları alır (kabul; işçi, görev, alt ajan, betik süzülür, sınırı doldurmaz).
// Devir zinciri kullanıcı oturumunu gizlemez (devamGizle: false).
function oturumListesi(sinir = 80) {
  const gorulen = new Set();
  const duzen = (() => { try { return oturumDuzen.oku(veri.AYAR_DIZINI); } catch { return null; } })();
  const kabul = o => kullaniciKayit().kullaniciMi(o, duzen);
  const cliler = cliKayit().listele().filter(kabul);
  return [...HESAPLAR.flatMap(h => oturumlar.listele({ dizin: oturumKoku(h), kabul, devamGizle: false }).map(o => ({ ...o, hesap: h.no }))), ...cliler]
    .filter(o => !gorulen.has(o.id) && gorulen.add(o.id)).sort((a, b) => b.guncel - a.guncel).slice(0, sinir);
}
// Dizin taraması için daha derin liste (hesap başına 300): eski oturumlar da bir kez özetlenir; Claude dışı CLI sohbetleri de girer.
function dizinOturumlari() {
  const gorulen = new Set();
  const cliler = cliKayit().listele();
  return [...HESAPLAR.flatMap(h => oturumlar.listele({ dizin: oturumKoku(h), sinir: 300, devamGizle: false }).map(o => ({ ...o, hesap: h.no }))), ...cliler]
    .filter(o => !gorulen.has(o.id) && gorulen.add(o.id)).sort((a, b) => b.guncel - a.guncel).slice(0, 300);
}
const sohbet = anahtar => { const s = sohbetler.get(anahtar); if (!s) throw new Error(t('masaustu.hata.sohbet_kapali')); return s; };

// İzin kararı ve soru cevabı (arayüzün sohbet-izin / sohbet-cevap'ı ve açılır bildirimin düğmeleri aynı yoldan).
// Karar nereden verildiyse (Ana, Sohbet ya da açılır kart) sohbetteki kart da kapanır.
function izinKarari(anahtar, id, karar) {
  const s = sohbet(anahtar);
  const ok = s.o.izinYanit(id, karar === 'izin' ? 'izin' : 'red');
  s.izinler = s.izinler.filter(i => i.id !== id);
  acilir?.izinCevaplandi(anahtar, id);
  gonderArayuze('sohbet', anahtar, { tur: 'izin-karar', id, karar: karar === 'izin' ? 'izin' : 'red' });
  calisanBildir();
  return ok;
}
// Mesaj gönder (arayüzün 'sohbet-gonder'i ve üst katman). Ek yalnız izin kümesindeki dosya (seçilen, sürüklenen, yanıtta geçen ya da
// katmanın aldığı ekran görüntüsü); arayüzün düz yolu Claude'a gitmez.
function sohbetGonder(anahtar, metin, ekListesi = []) {
  const s = sohbet(anahtar);
  const l = ekler.izinliYollar(izinler, ekListesi).map(y => ekler.ekBilgisi(y));
  if (s.baslik === t('masaustu.sohbet.yeni_sohbet') && metin) s.baslik = String(metin).trim().split('\n')[0].slice(0, 60);
  s.turBaslangic = Date.now();
  if (s.saglayici) { try { if (s.o.kimlik) cliKayit().ekle(s.o.kimlik, 'ben', metin); else (s.cliBekleyen ||= []).push(metin); } catch {} }
  s.o.gonder(metin, l);
  calisanBildir();
  return true;
}
function soruCevabi(anahtar, id, cevaplar) {
  const s = sohbet(anahtar);
  const ok = s.o.soruYanit(id, cevaplar);
  s.izinler = s.izinler.filter(i => i.id !== id);
  acilir?.izinCevaplandi(anahtar, id);
  gonderArayuze('sohbet', anahtar, { tur: 'izin-karar', id, karar: 'izin', cevap: true });
  calisanBildir();
  return ok;
}
// Açılır kartın cevabı için: açık izin kimlikleri ve (soruysa) motorun tuttuğu sorular.
function izinDurumu(anahtar, id) {
  const s = sohbetler.get(anahtar);
  if (!s) return null;
  return { acikIzinler: s.izinler.map(i => i.id), sorular: s.o.sorular(id) };
}

// Pencere arkadaysa izin isteği görev çubuğunda / Dock'ta dikkat çeker.
function pencereUyar() {
  if (!pencere || pencere.isFocused()) return;
  if (WIN) pencere.flashFrame(true);
  if (MAC) app.dock?.bounce('informational');
}

// --- Görev başlatma onayı (onay-izleyici.js; servisin <ana köprü dizini>/gorev-onay kuyruğu) ---
// İşçi yuvalarına gelen görevlerin Başlat / Reddet sorusu açılır bildirimde kart olur; telefonla aynı soru, ilk cevap geçer.
// İstekleri servis ana köprü dizinine (Hesap 1) bırakır; her hesabın dizini izlenir (aynı yol bir kez).
// Bekleyen onaylar listesi (Bridg3 > İşçiler, sol paneldeki rozet): izleyicilerin listesi birleşir, değişince arayüze 'onaylar' olayı gider.
const onayIzleyicileri = [];
const onayListesi = () => onayIzleyicileri.flatMap(i => i.liste()).sort((a, b) => a.zaman - b.zaman);
const onayYayinla = () => gonderArayuze('onaylar', { simdi: Date.now(), liste: onayListesi() });
function onayIzleyiciKur() {
  const onay = require(path.join(veri.DEPO, 'yerel', 'gorev-onay.js'));
  const gorulen = new Set();
  for (const h of HESAPLAR) {
    if (denemeOrnegi(h) || gorulen.has(path.resolve(h.kopru))) continue; // deneme örneği çalışan uygulamanın kuyruğunu almaz
    gorulen.add(path.resolve(h.kopru));
    onayIzleyicileri.push(require('./onay-izleyici').izleyici({ dizin: h.kopru, onay, etkin: () => KULLANICI, degisti: onayYayinla,
      goster: k => acilir.onayGoster(k), kaldir: id => acilir.onayKaldir(id), gunluk: (...p) => console.error('[onay-izleyici]', ...p) }));
  }
  onayYayinla(); // izleyicilerin ilk taraması kendileri listeye girmeden bitti: pencere zaten açıksa güncel liste gitsin
}

// --- Bağlam izleme (baglam-izle.js; çekirdek yerel/baglam.js): açık oturumların bağlam boyutu, önbellek ve haftalık kota ---
// Bildirim yok (token tasarrufu kuralı); çip sessiz gösterir. Elle eylem yalnız uygulamada açık ve bu kullanıcının oturumuna gider.
// baglamBildir yalnız kullanıcının elle başlattığı yönetici devrinin sonucunu söyler.
let baglamIzleyici = null, devirAkisi = null, sunucuBildirimIzleyici = null, sistemUykuda = false;
function baglamBildir(baslik, govde) {
  if (!KilitliSessizBildirim.isSupported()) return;
  const b = new KilitliSessizBildirim({ title: baslik, body: govde, silent: true });
  b.on('click', () => git('sohbet'));
  b.show();
}
// Yönetici devri (yonetici-devir.js): paket gönderilmeden önce tek onay penceresi.
// yerel/yonetici.js yoksa (eski kurulum) null: bağlam izleyici yine kurulur, devir seçeneği gizlenir.
function yoneticiDevir() {
  if (devirAkisi === undefined) return null;
  try { require(path.join(veri.DEPO, 'yerel', 'yonetici.js')); } catch (e) { console.error('[yonetici-devir] yok:', e.message); devirAkisi = undefined; return null; }
  return (devirAkisi ||= require('./yonetici-devir').kur({ veri, oturumaYaz: sohbetGonder, bildir: baglamBildir,
    gunluk: (...p) => console.error('[yonetici-devir]', ...p),
    onayla: async yone => (await dialog.showMessageBox(pencere, { type: 'question', buttons: [t('ortak.vazgec'), t('masaustu.devir.onay_dugme')], defaultId: 0, cancelId: 0,
      noLink: true, title: t('masaustu.devir.bildirim_baslik'), message: t('masaustu.devir.onay_soru', { yone }) })).response === 1 }));
}
function baglamIzleyiciAl() {
  return (baglamIzleyici ||= require('./baglam-izle').kur({
    veri, ayar: () => veri.ayarOku() || {}, gunluk: (...p) => console.error('[baglam-izle]', ...p),
    acikAnahtar: oturum => { const a = motor.acikOturum(sohbetler, oturum); return a || null; },
    gonder: sohbetGonder,
    devret: yoneticiDevir(),
    yayinla: liste => gonderArayuze('baglam:guncel', liste),
    telefon: require('./baglam-telefon').kur({ ayarOku: veri.ayarOku, gunluk: (...p) => console.error('[baglam-telefon]', ...p),
      erisimBasliklari: a => require(path.join(veri.DEPO, 'mcp', 'istemci.js')).erisimBasliklari(a) }),
  }));
}
let oturumDevirIzleyici = null;
function oturumDevirAl() {
  return (oturumDevirIzleyici ||= require('./oturum-devir').oturumDevriKur({
    sohbetler,
    oturumKoku: h => oturumKoku(hesapBul(h) || HESAPLAR[0]),
    oturumlarMod: oturumlar,
    cliKayitMod: cliKayit(),
    // Otomatik devir bu sürümde kapalı: kullanıcı oturumu kendiliğinden devredilmez (kullanıcı kararı 25 Eki). Ayar açık olsa da
    // izleyici yalnız elle istenen devirleri (Devret) tamamlar.
    ayar: () => ({ ...(ayarAl() || {}), oturumDevirAcik: false }),
    gonder: sohbetGonder,
    devret: sohbetDevret,
    bildir: metin => baglamBildir(t('masaustu.sohbet.oturum'), metin),
    gunluk: (...p) => console.error('[oturum-devir]', ...p),
  }));
}
// Oturum arşivi (oturum-arsiv-bagla.js): eski kayıtlar nota çevrilip silinir, devir bölümleri aynı sohbette tutulur.
let arsivBaglantisi = null;
function arsivAl() {
  return (arsivBaglantisi ||= arsivBagla({
    veri, sohbetler, cliKayit, kokler: () => [...new Set(HESAPLAR.map(oturumKoku))], ayar: ayarAl,
    gunluk: (...p) => console.error('[oturum-arsiv]', ...p),
    silindi: () => duzenEsitle(),
    kutuphaneYaz: veri.kurulu() && !denemeOrnegi() ? o => veri.baglanti().kutuphaneYaz(o) : null,
    onayla: async k => {
      if (k.tur === 'deneme') {
        const ilk = k.basliklar.slice(0, 12).map(b => `• ${String(b).slice(0, 60)}`);
        const fazla = k.adet > ilk.length ? `\n${t('masaustu.arsiv.deneme_fazla', { adet: k.adet - ilk.length })}` : '';
        const d = await dialog.showMessageBox(pencere, { type: 'warning', buttons: [t('ortak.vazgec'), t('masaustu.arsiv.deneme_dugme')], defaultId: 0, cancelId: 0, noLink: true,
          title: t('masaustu.arsiv.baslik'), message: t('masaustu.arsiv.deneme_soru', { adet: k.adet }), detail: `${ilk.join('\n')}${fazla}\n\n${t('masaustu.arsiv.deneme_detay')}` });
        return { onay: d.response === 1, notUret: false };
      }
      const r = await dialog.showMessageBox(pencere, k.tur === 'sil'
        ? { type: 'warning', buttons: [t('ortak.vazgec'), t(k.notUret ? 'masaustu.arsiv.ozetle_sil' : 'masaustu.arsiv.sil_dugme')], defaultId: 0, cancelId: 0, noLink: true, title: t('masaustu.arsiv.baslik'),
          message: t(k.sabit ? 'masaustu.arsiv.sil_soru_sabit' : 'masaustu.arsiv.sil_soru', { baslik: k.baslik || '' }),
          detail: t(k.notUret ? 'masaustu.arsiv.ozetle_sil_detay' : 'masaustu.arsiv.sil_detay') }
        : { type: 'warning', buttons: [t('ortak.vazgec'), t('masaustu.arsiv.temizle_dugme')], defaultId: 0, cancelId: 0, noLink: true, title: t('masaustu.arsiv.baslik'),
          message: t('masaustu.arsiv.temizle_soru', { gun: k.gun }), detail: t('masaustu.arsiv.temizle_detay') });
      return { onay: r.response === 1 };
    },
  }));
}

// --- Telefondan gelen oturum komutları (komut-kuyrugu.js; servisin masaustu-bekleyen kuyruğu) ---
// Hesap başına bir izleyici: her hesabın köprü dizinindeki kuyruk; açılan sohbet o hesabın ortamıyla, "model" ve
// "surdur" yalnız o hesabın sohbetlerine dokunur (eskiden ayrı Bridg3 2 örneğinin yaptığı gibi).
const komutKuyruklari = [];
function komutKuyruguKur() {
  for (const h of HESAPLAR) {
    // Deneme örneği (BRIDG3_KANCASIZ) çalışan uygulamanın kuyruğunu almaz; ortamda ayrı köprü dizini verilen hesabı izler.
    if (denemeOrnegi(h)) continue;
    komutKuyruklari.push(komutKuyruguHesap(h));
  }
}
function komutKuyruguHesap(h) {
  const buHesap = s => (s.hesap || 1) === h.no;
  const kopruVerisi = { DEPO: veri.DEPO, AYAR_DIZINI: h.kopru, ayarOku: () => require(path.join(veri.DEPO, 'mcp', 'istemci.js')).ayarOku(h.kopru) };
  return require('./komut-kuyrugu').kur({
    veri: kopruVerisi, ayar: ayarAl, sohbetler, sohbet, benimMi: buHesap, calisanBildir,
    sohbetAc: o => sohbetAc({ ...o, hesap: h.no }, { kullaniciActi: true, kaynak: 'telefon' }),
    acikAnahtar: oturum => { const a = motor.acikOturum(sohbetler, oturum); return a && buHesap(sohbetler.get(a)) ? a : null; },
    arayuz: o => gonderArayuze('gelen-komut', o),
    bildirim: (baslik, _govde) => {
      // KESİN KURAL: oturum açıldı/kapandı sistem bildirimi üretmez.
      try {
        const { bildirimKaydet } = require('../../yerel/bildirim-kayit');
        bildirimKaydet({
          tur: 'oturum',
          kaynak: 'masaustu:komut-kuyrugu',
          karar: 'engellendi',
          neden: 'kural: oturum_acildi bildirim uretmez',
          baslik,
        });
      } catch {}
    },
  });
}

// --- Terminal ---
let terminaller = null;
function terminalYoneticisi() {
  if (!terminaller) {
    // Mac: npm bazen node-pty'nin spawn-helper'ının çalıştırma iznini düşürür (posix_spawnp hatası).
    if (MAC) for (const d of ['darwin-arm64', 'darwin-x64']) { try { fs.chmodSync(path.join(MODULLER, 'node-pty', 'prebuilds', d, 'spawn-helper'), 0o755); } catch {} }
    const pty = require('node-pty');
    terminaller = new terminal.Terminaller({ pty, olay: (id, tur, v) => gonderArayuze('terminal', id, tur, v) });
  }
  return terminaller;
}

// Biyometri: Mac'te Touch ID (systemPreferences), Windows'ta Windows Hello (hello.js); yoksa PIN. Deneme sürücüsünde
// BRIDG3_BIYOMETRI=yok ile PIN yolu, =sahte ile (Touch ID'siz bilgisayarda) her zaman geçen Touch ID denenir.
async function biyometriBul() {
  if (process.env.BRIDG3_DENEME && process.env.BRIDG3_BIYOMETRI === 'yok') return { tur: null };
  if (process.env.BRIDG3_DENEME && process.env.BRIDG3_BIYOMETRI === 'sahte') return { tur: 'touchid', dogrula: async () => {} };
  if (MAC) {
    try { if (systemPreferences.canPromptTouchID()) return { tur: 'touchid', dogrula: neden => systemPreferences.promptTouchID(neden) }; } catch {}
    return { tur: null };
  }
  if (WIN) {
    const hello = require('./hello');
    if (await hello.kullanilabilirMi().catch(() => false)) return { tur: 'hello', dogrula: neden => hello.helloDogrula(neden) };
  }
  return { tur: null };
}

// Kilit kurulur; açık başlar (bilerek konmuş kilit dışında). Kilitlenince açık
// bildirimler kalkar, arayüz kilit ekranına döner. Biyometri yer tutucusu hemen verilir (tur: null); yetenek arka planda
// belirlenip yer tutucu güncellenir (biyometriBaslat): Touch ID sorgusu pencere açılışını beklemez.
const biyometri = { tur: null };
async function kilitKur() {
  kilit = new kilitMod.Kilit({
    depo: new kilitMod.PinDeposu(path.join(app.getPath('userData'), 'kilit.json')),
    biyometri,
    degisti: k => {
      if (k) { katman?.degistir('kapat'); acilir?.acilir.kaldirSuz(() => true); terminaller?.hepsiniKapat(); uzakTerminal?.kilitle(); }
      pano?.kilitDegisti();
      pencereBasligi();
      gonderArayuze('kilit', { kilitli: k });
    },
  });
  await kilit.basla();
  pencereBasligi();
  kilitMod.bostaIzle({ powerMonitor, sure: () => ayarAl().kilitSure, uyku: () => ayarAl().kilitUyku === true, kilitle: () => kilit.bostaKilitle() });
}

// Yeteneği arka planda belirler (en çok 3 sn); pencere çoktan açılmıştır. Sonuç gelince kilit ekranı yeniden çizilir
// (Touch ID düğmesi görünsün), kilit davranışı aynı kalır.
function biyometriBaslat() {
  const { bitti } = biyometriMod.arkaPlanda(biyometriBul, { hedef: biyometri });
  bitti.then(sonuc => {
    acilisYaz('biyometri-bitti', sonuc.zamanAsimi ? 'zaman asimi (yok sayildi)' : (sonuc.tur || 'yok'));
    if (sonuc.tur && kilit?.kilitli()) gonderArayuze('kilit', { kilitli: true });
    pencereBasligi();
  });
  return bitti;
}

// Pencere başlığı: "Bridg3" (güvenli kipte sürüm eki).
function pencereBasligi() {
  if (!pencere || pencere.isDestroyed()) return;
  pencere.setTitle(guvenli?.saglamKipi() ? `Bridg3 · ${t('masaustu.guvenli.surum')}` : 'Bridg3');
}

// --- IPC: arayüzün kullanabildiği her şey burada ---
// Kilitliyken yalnız kilit ekranının kanalları çalışır; öbür modüllerin kanalları da (korunanIpc) aynı kurala bağlıdır.
const KILITSIZ_KANALLAR = new Set(['kilit-durum', 'kilit-ac', 'ayar-al']);
const korunanIpc = new Proxy(ipcMain, { get(hedef, ad) {
  if (ad === 'handle') return (kanal, fn) => hedef.handle(kanal, (e, ...a) => { if (kilitli() && !KILITSIZ_KANALLAR.has(kanal)) throw new Error(t('masaustu.kilit.kilitli')); return fn(e, ...a); });
  if (ad === 'on') return (kanal, fn) => hedef.on(kanal, (e, ...a) => { if (!kilitli()) fn(e, ...a); });
  const v = hedef[ad];
  return typeof v === 'function' ? v.bind(hedef) : v;
} });
// Kilitliyken sistem bildirimi çıkmaz (görev ve dosya bildiriminde başlık, kimden görünürdü).
const KilitliSessizBildirim = Object.assign(function (...a) { return new Notification(...a); }, { isSupported: () => !kilitli() && Notification.isSupported() });

// Yerel sunucuyu başlatır (bir kez; açılışta sunucu_modu 'yerel' ise, ya da sihirbazın telefon adımında). Döner: sunucu nesnesi.
let yerelSunucuBasliyor = null;
function yerelSunucuBaslat() {
  if (yerelSunucuBasliyor) return yerelSunucuBasliyor;
  if (yerelSunucuEtkin()) {
    // Yeni cihaz bağlanmak isteyince: bildirim + izin penceresi (izin verilmeden cihazın hiçbir anahtarı yok, eslesme.mjs).
    const sor = async b => {
      gonderArayuze('yerel-bekleyen', b);
      const metin = t('masaustu.yerel.istek', { ad: b.ad });
      if (KilitliSessizBildirim.isSupported()) new KilitliSessizBildirim({ title: 'Bridg3', body: metin, silent: false }).show();
      const r = await dialog.showMessageBox(pencere && !pencere.isDestroyed() ? pencere : undefined, { type: 'question', message: metin,
        detail: b.ip ? t('masaustu.yerel.istek_adres', { ip: b.ip }) : undefined, buttons: [t('masaustu.yerel.reddet'), t('masaustu.yerel.izin_ver')], defaultId: 1, cancelId: 0, noLink: true });
      gonderArayuze('yerel-bekleyen', null);
      return r.response === 1;
    };
    // Tünel (tunel.js): ikili paket içinde (resources/bin) ya da userData/bin; token safeStorage ile şifreli.
    yerelSunucuBasliyor =
      yerelSunucu.baslat({ ayarDizini: veri.AYAR_DIZINI, node: kurulum.nodeBul(), sor, gunluk: m => acilisYaz('yerel-sunucu', String(m).trim().slice(0, 300)),
        tunelDizini: path.join(app.getPath('userData'), 'bin'), kaynakDizini: process.resourcesPath, safeStorage, tunelHaber: d => gonderArayuze('yerel-tunel', d) })
        .then(s => { yerelSunucuNesne = s; return s; }, e => { yerelSunucuBasliyor = null; acilisYaz('yerel-sunucu', e.message); throw e; });
  }
  return yerelSunucuBasliyor || Promise.reject(new Error(t('masaustu.sihirbaz.hata.sunucu')));
}
// yerel-* IPC kanalları (yerel-sunucu.js ipcBagla): bir kez, ipcKur'un h'siyle.
let yerelIpcH = null, yerelIpcBagli = false;
function yerelKanallarBagla() {
  if (yerelIpcBagli || !yerelIpcH || !yerelSunucuEtkin()) return;
  yerelIpcBagli = true;
  if (yerelSunucuEtkin()) yerelSunucu.ipcBagla({ h: yerelIpcH, sunucu: () => yerelSunucuNesne, hata: anahtar => t(anahtar), ac: url => shell.openExternal(url) });
}

function ipcKur() {
  const h = (kanal, fn) => korunanIpc.handle(kanal, async (_e, ...a) => fn(...a));
  arsivAl().ipcKur(h, { devir: oturumDevirAl, sabitMi: id => oturumDuzen.oku(veri.AYAR_DIZINI).sabitler.includes(id) });
  ipcMain.handle('ana-surum-durumu', e => {
    if (!pencere || e.sender !== pencere.webContents) return null;
    anaBaslangicSurumu ||= anaKodMtime();
    return { degisti: surumDegisti(anaBaslangicSurumu, anaKodMtime()) };
  });
  ipcMain.handle('uygulama-yeniden-baslat', e => {
    if (!pencere || e.sender !== pencere.webContents) return false;
    app.relaunch();
    app.exit(0);
    return true;
  });
  // Deneme kopyasında BRIDG3_SAHTE_OZET (JSON dosyası) sunucu özetinin yerine geçer (görsel denetim).
  const sahteOzet = process.env.BRIDG3_DENEME && process.env.BRIDG3_SAHTE_OZET;
  h('ozet', () => (sahteOzet ? JSON.parse(fs.readFileSync(sahteOzet, 'utf8')) : veri.kurulu() ? veri.ozet().then(o => {
    (o.gorevler || []).forEach(gorselIzni);
    gorevAlici?.ozetGordu(o); return o;
  }) : { kurulu: false }));
  h('kutuphane', () => veri.kutuphane());
  h('kutuphane-kaydi', idler => veri.kutuphaneKaydi(idler));
  h('kutuphane-ara', q => veri.kutuphaneAra(q));
  h('sunucu-durumu', () => veri.sunucuDurumu());
  h('acil-durdur', async () => {
    const { response } = await dialog.showMessageBox(pencere, { type: 'warning', buttons: [t('ortak.vazgec'), t('masaustu.diyalog.acil.dugme')], defaultId: 0, cancelId: 0, title: t('masaustu.diyalog.acil.baslik'),
      message: t('masaustu.diyalog.acil.soru'), detail: t('masaustu.diyalog.acil.ayrinti') });
    if (response !== 1) return { iptal: true };
    for (const s of sohbetler.values()) s.o.durdur();
    // Yerel kilit her hesabın köprü dizinine (Ek hesabın servisi de ağ yokken durur).
    return veri.acilDurdur({ ekDizinler: HESAPLAR.slice(1).map(h => h.kopru) });
  });
  h('erisim-iste', ne => veri.erisimIste(ne));
  h('tam-kilit', () => veri.tamKilit());
  // İşçi seçilemediyse { hata, hataKod } döner (IPC hatası yalnız metni taşır; arayüz kodu kendi dilinde gösterir).
  // Görev ekleri başka cihaza yüklenir: yalnız izin kümesindeki dosyalar (arayüz düz yolla ~/.ssh gibi bir dosya gönderemez).
  h('gorev-gonder', o => Promise.resolve().then(() => veri.gorevGonder({ ...(o || {}), ekler: ekler.izinliYollar(izinler, o?.ekler) })).catch(e => { if (e.hataKod) return { hata: e.message, hataKod: e.hataKod }; throw e; }));
  h('secim-onizle', o => veri.secimOnizle(o || {}));
  h('hesap-ad', (id, ad) => veri.hesapAdlandir(id, ad));
  h('makine-ad', (eski, ad) => veri.makineAdlandir(eski, ad));
  h('dis-ac', ad => { if (Object.hasOwn(ISTASYONLAR, ad)) return shell.openExternal(ISTASYONLAR[ad].ADRES); throw new Error(t('masaustu.hata.bilinmeyen_baglanti')); });
  // hesaplar: bu makinedeki yerel hesaplar (tek hesapta bir öğe; arayüz hesap seçimini yalnız ikiden çoksa gösterir).
  h('ayar-al', () => ({ ...ayarAl(), platform: process.platform, surum: app.getVersion(), kopru: { cihaz: veri.ayarOku().cihaz || null, dizin: veri.AYAR_DIZINI },
    ...(yerelSunucuEtkin() ? { sunucuModu: 'yerel' } : {}),
    hesaplar: HESAPLAR.map(x => hesaplar.hesapOzeti(x)) }));
  h('ayar-yaz', yama => ayarYaz(yama || {}));
  h('katman-uygulamalar', () => require('./katman-baglam').acikUygulamalar({ platform: process.platform }));
  // Köprüyü kur / onar (kurulum.js), hesap başına: kopru kur alt süreçte (hesabın KOPRU_DIZIN ve CLAUDE_CONFIG_DIR'iyle),
  // sonra MCP kaydı; çıktı satır satır 'kurulum-cikti' ile (hesap no'suyla). Aynı anda tek kurulum.
  const kurulumOrtami = x => ({ dizin: x.kopru, claudeDizin: x.claude || (x.no === 1 ? process.env.CLAUDE_CONFIG_DIR : undefined) || undefined });
  h('kurulum-durumu', no => ({ ...kurulum.kurulumDurumu(kurulumOrtami(hesapBul(no))), hesap: hesapBul(no).no }));
  let kuruluyor = false;
  h('kurulum-calistir', async no => {
    const x = hesapBul(no);
    if (denemeOrnegi(x)) throw new Error(t('masaustu.kurulum.deneme'));
    if (kuruluyor) throw new Error(t('masaustu.kurulum.suruyor'));
    if (!kurulum.kurulumDurumu(kurulumOrtami(x)).katilmis) throw new Error(t('masaustu.kurulum.katilmamis'));
    kuruluyor = true;
    try {
      const ortam = { ...hesaplar.hesapOrtami(x, process.env), BRIDG3_DIL: etkinDil() }; // kopru kur çıktısı arayüz dilinde (yerel/dil.js)
      const r = await kurulum.kurVeKaydet({ depo: veri.DEPO, dizin: x.kopru, env: ortam, node: kurulum.nodeBul(), claude: kurulum.claudeBul({ ayar: veri.ayarOku() }),
        satir: (metin, tur) => gonderArayuze('kurulum-cikti', { metin, tur, hesap: x.no }) });
      return { ...r, hesap: x.no, mcpAdi: kurulum.MCP_ADI, durum: kurulum.kurulumDurumu(kurulumOrtami(x)) };
    } finally { kuruluyor = false; }
  });
  // İlk kurulum ekranı (ilk-kurulum.js): yalnız paketli uygulamada (deponun kökünde paket.json) ve köprü kurulu değilken çıkar.
  ilkKurulum.ipcBagla({ h, depo: veri.DEPO, kurulumOrtami, hesap: () => HESAPLAR[0], ortamAl: x => ({ ...hesaplar.hesapOrtami(x, process.env), BRIDG3_DIL: etkinDil() }), appYolu: () => app.getAppPath(),
    deneme: () => denemeOrnegi(), claudeAyar: () => veri.ayarOku(), gonder: gonderArayuze, hata: anahtar => t(anahtar), yeniden: () => { app.relaunch(); cikiliyor = true; app.quit(); },
    zorla: process.env.BRIDG3_ILK_KURULUM === '1' });
  // Ayarlar > İşçi ekle (isci-ekle-ana.js): Codex/Gemini/OpenCode/API işçisi için kopru isci-ekle/isci-kaldir (hesap 1).
  require('./isci-ekle-ana').ipcBagla({ h, depo: veri.DEPO, t, gonder: gonderArayuze, engelli: () => denemeOrnegi(),
    ortamAl: () => ({ ...hesaplar.hesapOrtami(HESAPLAR[0], process.env), BRIDG3_DIL: etkinDil() }) });
  yerelIpcH = h;
  if (yerelSunucuEtkin()) yerelKanallarBagla();
  // İlk kurulum sihirbazı (sihirbaz.js): yalnız köprü hiç kurulmamışken (kendi kurulumu) çıkar; bulut köprüsünde görünmez.
  require('./sihirbaz').ipcBagla({ h, ayarAl, ayarYaz, kopruAyar: () => veri.ayarOku(), ayarDizini: () => veri.AYAR_DIZINI,
    deneme: () => denemeOrnegi() || !!process.env.BRIDG3_DENEME || !!process.env.BRIDG3_DUMAN, zorla: process.env.BRIDG3_SIHIRBAZ === '1' || PAKET_KIMLIGI.tur === 'kendi', // kendi kurulumu paketinde ilk açılışta (userData ayrı) sihirbaz çıkar
    sunucuAc: async () => { yerelKanallarBagla(); await yerelSunucuBaslat(); }, sunucu: () => yerelSunucuNesne, hata: anahtar => t(anahtar) });
  h('kopyala', metin => { clipboard.writeText(String(metin ?? '')); return true; });
  h('pano-liste', () => (pano ? pano.liste() : []));
  h('pano-yenile', () => (pano ? pano.uzaktanYenile() : []));
  h('pano-kopyala', id => (pano ? pano.kopyala(String(id || '')) : { ok: false }));
  h('pano-temizle', () => (pano ? pano.temizle() : { ok: false }));
  // Yalnız arayüze verilmiş dosyalar açılır; çalıştırılabilir türler açılmaz, klasörde gösterilir.
  // Karar ekler.acmaKarari'da: sembolik bağlantının hedefi, klasör/paket ve çalıştırma izinli dosya da gösterilir.
  // Medya kartındaki "Finder'da göster": yalnız arayüze verilmiş yollar.
  h('yolu-goster', yol => {
    if (!izinler.var(yol)) throw new Error(t('masaustu.hata.izin_yok'));
    shell.showItemInFolder(path.resolve(String(yol)));
    return true;
  });
  h('yolu-ac', yol => {
    if (!izinler.var(yol)) throw new Error(t('masaustu.hata.izin_yok'));
    const tam = path.resolve(String(yol));
    if (ekler.acmaKarari(tam) === 'goster') { shell.showItemInFolder(tam); return ''; }
    return shell.openPath(tam);
  });
  // Güvenlik ağı (Ayarlar → Güvenlik ağı; ana/saglam.js, ana/guvenli-kip.js): saklanan sağlam sürümler, son duman testi, seçilen sürümle açma, acilis.log.
  h('guvenlik-agi', () => saglamKopya.guvenlikAgiDurumu({ depo: veri.DEPO, kok: path.join(MASAUSTU_DIZINI, 'saglam'), gunlukYolu: path.join(MASAUSTU_DIZINI, 'acilis.log'), saglamKipi: guvenli?.saglamKipi() || null }));
  h('saglam-surum-ac', commit => guvenli.saglamAc(commit ? String(commit) : undefined));
  h('acilis-gunlugu-goster', () => {
    const y = path.join(MASAUSTU_DIZINI, 'acilis.log');
    if (fs.existsSync(y)) shell.showItemInFolder(y);
    else shell.openPath(MASAUSTU_DIZINI);
    return true;
  });

  // Sohbet
  // Her hesabın Claude dizininden okunur, öğe hesap no'suyla etiketlenir; sunucudaki uzak oturumlarla birleşik liste en yeniden eskiye.
  const yerelCihazlar = () => new Set(HESAPLAR.map(x => hesaplar.hesapOzeti(x).cihaz).filter(Boolean));
  const gecmisIstenenler = new Map(); // oturumId → son istem zamanı
  async function uzakOturumGecmisi(id, sonra = 0) {
    if (!veri.kurulu()) throw new Error(t('masaustu.hata.oturum_yok'));
    const r = await veri.uzakOturumDetay(id, { sonra });
    const o = r?.oturum;
    if (!o) throw new Error(t('masaustu.hata.oturum_yok'));
    const hamOlaylar = Array.isArray(r.olaylar) ? r.olaylar : [];
    const sonOlayId = hamOlaylar.reduce((m, e) => Math.max(m, Number(e.id) || 0), Number(sonra) || 0);
    // İlk açılışta sunucuda henüz tam döküm yoksa kaynak makineden geçmiş dökümünü iste.
    if (!sonra && hamOlaylar.length < 2 && o.cihaz && !yerelCihazlar().has(o.cihaz) && Date.now() - (gecmisIstenenler.get(id) || 0) > 30000) {
      gecmisIstenenler.set(id, Date.now());
      veri.uzakOturumGecmisIste(id, { hedefCihaz: o.cihaz }).catch(() => {});
    }
    return {
      cwd: o.cwd || '',
      olaylar: uzakOturum.sunucuOlaylariniCevir(hamOlaylar),
      model: o.model || null,
      uzak: true,
      cihaz: o.cihaz || null,
      makine: o.makine || o.cihaz || null,
      durum: o.durum || 'kapandi',
      baslik: o.baslik || null,
      sonOlayId,
      izinler: r.izinler || [],
      komutlar: r.komutlar || [],
    };
  }
  // Liste satırlarına oturum dizinindeki kısa başlık ve anahtar kelimeler eklenir (elle verilen başlık üstün).
  const dizinli = l => { try { return oturumDiziniMod.baslikUygula(l, oturumDiziniMod.okuBellekli(veri.AYAR_DIZINI)); } catch { return l; } };
  h('oturumlar', async () => {
    // Arşivlenmiş oturumlar "arşiv" satırı, zayıf notlular "notZayif" işaretiyle gelir (oturum-arsiv-bagla.js).
    // Liste yalnız kullanıcının açtığı oturumlar (kullanici-oturum.js). Kendiliğinden aktarma yok: devir zinciri sabit/etiket
    // taşımaz, eski oturumu gizlemez; adlar donmuştur (ilk ad; yalnız elle yeniden adlandırma değiştirir).
    const duzen = (() => { try { return oturumDuzen.oku(veri.AYAR_DIZINI); } catch { return null; } })();
    const son = l => { try { return kullaniciKayit().uygula(dizinli(l), { duzen }); } catch (e) { console.error('[kullanici-oturum]', e.message); return dizinli(l); } };
    // Sunucu listesi önce alınır: telefondan açılan oturum (kaynak 'telefon') yerel listeye girmeden kayda yazılır.
    let uzak = null;
    if (veri.kurulu() && !SAHTE_SUNUCU) {
      try {
        const r = await Promise.race([
          veri.uzakOturumlar(),
          new Promise((_, ret) => setTimeout(() => ret(new Error('timeout')), 2000)),
        ]);
        uzak = r?.oturumlar || [];
        for (const u of uzak) if (u?.kaynak === 'telefon' && u.id) kullaniciKaydet(u.id, 'telefon');
      } catch {}
    }
    let yerel = oturumListesi();
    try { yerel = arsivAl().listeZenginlestir(yerel, { sinir: 1000 }); } catch (e) { console.error('[oturum-arsiv]', e.message); }
    if (!uzak) return son(yerel);
    // Bu makinedeki bütün oturum kimlikleri: süzgeçten geçmeyen yerel işçi oturumu ve arşivlenip silinen oturum sunucudan uzak satır olarak geri gelmez.
    const yerelKimlikler = new Set(HESAPLAR.flatMap(h => [...oturumlar.kimlikler(oturumKoku(h))]));
    try { for (const id of Object.keys(arsivAl().arsiv.oku().kayitlar)) yerelKimlikler.add(id); } catch {}
    return son(uzakOturum.oturumListesiBirlestir(yerel, uzak, { yerelCihazlar: yerelCihazlar(), yerelKimlikler }));
  });
  h('gecmis', async id => {
    const cliG = cliKayit().gecmis(String(id || ''));
    if (cliG) return cliG;
    const hHesap = oturumHesabi(id);
    if (hHesap) {
      const g = oturumlar.gecmis(id, { dizin: oturumKoku(hHesap) });
      // Geçmişteki yanıtlarda geçen medya da önizlenir.
      // isciler: gorev_gonder / havuz araçları; sonuçları görev künyesi alır, süren işler "Arka planda çalışıyor" alanına döner.
      const olaylar = [], gosterilen = new Set(), altlar = new Set(), isciler = new Set();
      for (const o of g.olaylar) {
        const e = altAjan.isaretle(o, altlar, isciler);
        const m = olayMedyasi(e, gosterilen);
        olaylar.push(e.tur === 'arac-sonuc' && !e.altAjan ? { ...e, metin: undefined } : e);
        if (m.length) olaylar.push({ tur: 'medya', ogeler: m });
      }
      return { ...g, olaylar };
    }
    return uzakOturumGecmisi(String(id || ''), 0);
  });
  h('uzak-oturum-yokla', (id, sonra) => uzakOturumGecmisi(String(id || ''), Number(sonra) || 0));
  h('uzak-oturum-gonder', (id, o) => veri.uzakOturumSurdur(String(id || ''), { ...(o || {}) }));
  h('sohbet-ac', o => sohbetAc(o || {}, { kullaniciActi: true }));
  h('sohbet-devam-notu', async id => {
    const hHesap = oturumHesabi(id) || HESAPLAR[0];
    const g = oturumlar.gecmis(id, { dizin: oturumKoku(hHesap) });
    const r = await devamNotuMod.devamNotuUret(g, {
      claude: claudeYolu(),
      cwd: g.cwd && fs.existsSync(g.cwd) ? g.cwd : os.homedir(),
      ortam: claudeOrtami(hHesap),
    });
    return { ...r, oturum: id, hesap: hHesap.no };
  });
  // Finans modülü kapalıysa fiş işleri çalışmaz (kod duruyor, yalnız koşul arkasında).
  const finansKapali = () => { if (!modulAcikMi('finans')) throw new Error('modul_kapali'); };
  h('fatura-fis-liste', () => (modulAcikMi('finans') ? faturaFis().listele() : []));
  h('fatura-fis-uret', ad => { finansKapali(); return faturaFis().fisYap(ad); });
  h('fatura-fis-birlesik', ogeler => { finansKapali(); return faturaFis().birlesik(ogeler); });
  h('fatura-fis-finder', () => { shell.showItemInFolder(path.join(os.homedir(), 'Desktop')); return true; });
  h('sohbet-gonder', (anahtar, metin, ekListesi) => sohbetGonder(anahtar, metin, ekListesi));
  // Kota kartındaki onay düğmesi: kayan notla (kota dolu ana model not yazamaz) aynı sayfada yeni bölüm; görev olarak gitmez.
  h('kota-gec', async (anahtar, saglayici) => {
    const s = sohbetler.get(anahtar);
    if (!s?.o?.kimlik || !['claude', 'codex', 'opencode', 'gemini'].includes(saglayici)) return { hata: 'yok' };
    const n = await kayanNot().hazirla(anahtar).catch(() => '') || kayanNot().sonNot(anahtar);
    if (!n) return { hata: 'not-yok' };
    s.kotaKartiVar = false;
    return sohbetDevret({ anahtar, kimlik: s.o.kimlik, notMetni: t('masaustu.oturum_devir.ilk_mesaj', { not: n }), secim: { saglayici } }) ? { ok: true } : { hata: 'mesgul' };
  });
  h('sohbet-izin', (anahtar, id, karar) => izinKarari(anahtar, id, karar));
  h('sohbet-durdur', anahtar => { const s = sohbet(anahtar); if (s.o.mesgul) s.durduruldu = true; s.o.durdur(); return true; }); // durdurulan tur açılır bildirim vermez
  h('sohbet-degistir', (anahtar, o) => sohbet(anahtar).o.degistir(o || {}));
  h('sohbet-kapat', anahtar => { const s = sohbetler.get(anahtar); if (s) { s.o.kapat(); sohbetler.delete(anahtar); acilir?.sohbetKapandi(anahtar); calisanBildir(); } return true; });
  h('calisanlar', () => calisanOzeti());
  // Kilit (kilit.js): doğrulama, kilitleme, PIN. Kilit hataları kodla döner ({ hata, saniye? }): arayüz kendi dilinde gösterir.
  const kilitYanit = fn => (...a) => Promise.resolve().then(() => fn(...a)).catch(e => { if (e instanceof kilitMod.KilitHatasi) return { hata: e.kod, ...(e.saniye ? { saniye: e.saniye } : {}) }; throw e; });
  h('kilit-durum', () => kilit.durum());
  h('kilit-ac', kilitYanit(o => kilit.ac({ ...(o?.pin !== undefined ? { pin: String(o.pin) } : {}), ...(o?.yeniPin !== undefined ? { yeniPin: String(o.yeniPin) } : {}), neden: t('masaustu.kilit.neden') })));
  h('kilitle', () => { kilit.kilitle(); return true; });
  h('biyometri-ayarla', kilitYanit(acik => kilit.biyometriAyarla(acik === true)));
  h('pin-degistir', kilitYanit(o => kilit.pinDegistir({ eski: o?.eski === undefined ? undefined : String(o.eski), yeni: o?.yeni === null ? null : String(o?.yeni ?? '') })));
  // Oturum listesi düzeni: etiketler, sabitlenenler, gruplama (köprü dizininde oturum-duzen.json; sunucuyla eşitli)
  h('oturum-duzen', () => oturumDuzen.oku(veri.AYAR_DIZINI));
  h('oturum-duzen-degistir', islem => {
    const yeni = oturumDuzen.degistir(veri.AYAR_DIZINI, islem || {});
    duzenEsitle();
    return yeni;
  });
  // Liste araması: oturum içeriğinde (oturum-ara.js) ve özet/anahtar kelime dizininde (oturum-dizini.js); başlıklar
  // arayüzde aranır. İçerik eşleşmesi varsa parça odur; yoksa dizinden gelen özet/kelime parçası gösterilir.
  h('oturum-ara', async sorgu => {
    const q = String(sorgu || '').slice(0, 200);
    const l = oturumListesi();
    const icerik = await require('./oturum-ara').ara(q, l);
    let dizin = [];
    try { dizin = oturumDiziniMod.ara(q, l, { dizin: veri.AYAR_DIZINI }); } catch {}
    const varOlan = new Set(icerik.map(x => x.oturum));
    const digerleri = [...icerik, ...dizin.filter(x => !varOlan.has(x.oturum))];
    // Arşiv notlarında da aranır (notAra: önbellekli, yalnız not dosyaları); aynı oturum iki kez çıkmaz.
    let notlar = [];
    try { const var2 = new Set(digerleri.map(x => x.oturum)); notlar = arsivAl().arsiv.notAra(q, arsivAl().arsiv.satirlar({ sinir: 300 })).filter(x => !var2.has(x.oturum)); } catch {}
    return [...digerleri, ...notlar];
  });
  // Oturumu yeniden adlandırma (oturumlar.adYaz: dökümde custom-title, telefondaki ad değiştirmeyle aynı yol; uzak oturumda sunucu üzerinden).
  // Açık sohbetin başlığı da değişir. Boş ad varsayılan başlığa döner. Döner: { baslik }.
  h('oturum-adi', async (id, ad) => {
    const hHesap = oturumHesabi(id);
    if (hHesap) {
      const baslik = oturumlar.adYaz(id, ad, { dizin: oturumKoku(hHesap) });
      try { kullaniciKayit().adElle(id, String(ad || '').trim() ? baslik : ''); } catch {} // elle ad donmuş adın yerine geçer; boş ad donmuş adı siler
      for (const s of sohbetler.values()) if (s.o.kimlik === id) s.baslik = baslik;
      calisanBildir();
      if (veri.kurulu() && !SAHTE_SUNUCU && baslik) {
        veri.uzakOturumAdYaz(id, baslik).catch(() => {});
      }
      return { baslik };
    }
    if (!veri.kurulu()) throw new Error(t('masaustu.hata.oturum_yok'));
    const temizAd = String(ad || '').trim().slice(0, 120);
    if (!temizAd) throw new Error(t('masaustu.hata.oturum_yok'));
    await veri.uzakOturumAdYaz(id, temizAd);
    try { kullaniciKayit().adElle(id, temizAd); } catch {}
    return { baslik: temizAd };
  });
  // Kullanıcı görev oturumuna kendisi yazdı: artık işçi oturumu sayılmaz.
  h('oturum-gorunur', id => { gorunurYaz(String(id || '')); return oturumDuzen.oku(veri.AYAR_DIZINI); });
  // Sol menünün kullanım paneli: hesap başına 5 saatlik / haftalık yüzde (kullanim.js; cihazlar bilgisi, 30 sn önbellek)
  h('kullanim-ozet', () => require('./kullanim').ozet());
  h('kullanim-tahmin', () => require('./kullanim-tahmin').oku());
  h('token-maliyet', () => require('./token-maliyet').topla());
  // Bağlam paneli: oturum listesi ve compact / devir eylemi (baglam-izle.js); olay "baglam:guncel" ile aynı diziyi taşır.
  h('baglam:liste', () => baglamIzleyiciAl().liste());
  h('baglam:eylem', e => baglamIzleyiciAl().eylem(e || {}));
  // İşçiler ekranı: yuva başına durum, oturumlar, kota (60 sn önbellek; Gemini 5 dk) ve varsa vites (ana/isciler.js)
  h('isciler', () => (iscilerVeri ||= require('./isciler').kur({ veri, kullanici: () => KULLANICI }))());
  // Bekleyen görev onayları (ana/onay-izleyici.js): liste, listeden Başlat / Reddet, kapatılan kartı hemen yeniden göster.
  h('onay-liste', () => ({ simdi: Date.now(), liste: onayListesi() }));
  h('onay-cevapla', (id, karar) => onayIzleyicileri.some(i => i.cevapla(String(id), String(karar), 'liste')));
  h('onay-kart-goster', id => onayIzleyicileri.some(i => i.kartGoster(String(id))));
  let bildirimMerkezi = null;
  const bildirimAl = () => (bildirimMerkezi ||= require('./bildirimler').kur({
    veri,
    kullanici: () => KULLANICI,
    dil: () => etkinDil(),
    onayListesi,
    onayCevapla: (id, karar) => onayIzleyicileri.some(i => i.cevapla(String(id), String(karar), 'liste')),
    gorevAlici: {
      liste: () => gorevAlici?.liste?.() || [],
      baslatGorev: id => gorevAlici?.baslatGorev?.(id),
      reddet: (id, neden) => gorevAlici?.reddet?.(id, neden),
    },
    calisanOzeti,
    izinKarari,
    gonder: gonderArayuze,
  }));
  h('bildirim-liste', o => bildirimAl().liste(o || {}));
  h('bildirim-oku', o => bildirimAl().oku(o || {}));
  h('bildirim-onay', o => bildirimAl().onay(o || {}));
  // Telefona giden sunucu uyarıları (Önbellek Bekçisi, disk, hata, güvenlik) Bridg3'te de: bildirim-izle.js. Bekçi durum satırı: bekci-durum.js (yalnız okur).
  h('bekci:durum', () => require('./bekci-durum').durumOku());
  if (!denemeOrnegi()) {
    sunucuBildirimIzleyici = require('./bildirim-izle').izle({
      liste: o => bildirimAl().liste(o), ayar: () => veri.ayarOku() || {}, gonder: gonderArayuze, gunluk: (...p) => console.error('[bildirim-izle]', ...p),
      odakta: () => !!(pencere && !pencere.isDestroyed() && pencere.isVisible() && pencere.isFocused()),
      aktif: () => !sistemUykuda && !!(pencere && !pencere.isDestroyed() && pencere.isVisible() && !pencere.isMinimized()),
      bildir: (baslik, govde) => {
        if (!KilitliSessizBildirim.isSupported()) return;
        const b = new KilitliSessizBildirim({ title: baslik, body: govde, silent: false });
        b.on('click', () => git('bildirimler'));
        b.show();
      },
    });
    powerMonitor.on('suspend', () => { sistemUykuda = true; pano?.durdur(); });
    powerMonitor.on('resume', () => { sistemUykuda = false; pano?.kilitDegisti(); });
    sunucuBildirimIzleyici.baslat();
  }
  // Mac-API (Claude API): anahtar şifreli kalır, arayüze yalnız maske gider (ana/api-anahtar.js).
  apiAnahtar = require('./api-anahtar').kur({ safeStorage, dizin: app.getPath('userData'), anaDizin: veri.AYAR_DIZINI, ayarOku: () => veri.ayarOku(), ayarGuncelle: require('./isciler').atomikAyarGuncelle });
  if (!process.env.BRIDG3_DUMAN) {
    try { apiAnahtarSunucu = apiAnahtar.sunucuBaslat(); } catch (e) { console.error('[api-anahtar] socket could not open'); }
  }
  h('api-durum', () => apiAnahtar.durum());
  h('api-kaydet', anahtar => apiAnahtar.kaydet(anahtar));
  h('api-sil', () => apiAnahtar.sil());
  h('api-ayarla', secim => apiAnahtar.ayarla(secim || {}));
  // Ayarlar > Dağıtım ve sınırlar (ana/dagitim-ayar.js): otomatik dağıtım, vites, rutinler, eşzamanlı/saatlik sınır, telefondan terminal.
  const dagitimAyar = require('./dagitim-ayar').kur({ anaDizin: veri.AYAR_DIZINI, ayarOku: () => veri.ayarOku(), ayarGuncelle: require('./isciler').atomikAyarGuncelle,
    yuvaDizinleri: () => { try { return require('../../ortak/roller.cjs').yuvaIscileri().map(y => y.dizin); } catch { return []; } } });
  h('dagitim-durum', () => dagitimAyar.durum());
  h('dagitim-ayarla', yama => dagitimAyar.ayarla(yama || {}));
  // Mac-GA (Gemini API): anahtar şifreli kalır, arayüze yalnız maske gider (ana/ga-anahtar.js).
  gaAnahtar = require('./ga-anahtar').kur({ safeStorage, dizin: app.getPath('userData'), anaDizin: veri.AYAR_DIZINI, ayarOku: () => veri.ayarOku(), ayarGuncelle: require('./isciler').atomikAyarGuncelle });
  if (!process.env.BRIDG3_DUMAN) {
    try { gaAnahtarSunucu = gaAnahtar.sunucuBaslat(); } catch (e) { console.error('[ga-anahtar] socket could not open'); }
  }
  h('ga-durum', () => gaAnahtar.durum());
  h('ga-kaydet', anahtar => gaAnahtar.kaydet(anahtar));
  h('ga-sil', () => gaAnahtar.sil());
  h('ga-ayarla', secim => gaAnahtar.ayarla(secim || {}));
  // Ayarlar > Roller (ana/roller-ayar.js): roller.json okur/yazar; yeniden baslatmaz, degisiklik yeniden baslatinca gecerli.
  const rollerAyar = require('./roller-ayar').kur();
  h('roller-durum', () => rollerAyar.durum());
  h('roller-sablon', ad => rollerAyar.sablon(String(ad || '')));
  h('roller-kaydet', taslak => rollerAyar.kaydet(taslak));
  h('roller-kaldir', () => rollerAyar.kaldir());
  h('isci-kip-yaz', secim => require('./isciler').kipAyarla({ dizin: veri.AYAR_DIZINI, ...(secim || {}) }));
  h('isci-havuz-yaz', secim => require('./isciler').isciHavuzAyarla({ dizin: veri.AYAR_DIZINI, ...(secim || {}) }));
  h('havuz-ekle', girdi => require('./isciler').havuzEkle(girdi || {}, { veri }));
  h('havuz-iptal', girdi => require('./isciler').havuzIptal(girdi || {}, { veri }));
  h('havuz-rapor', girdi => require('./isciler').havuzRapor(girdi || {}, { veri }));
  // Claude'un sorusuna (AskUserQuestion) cevap: izin cevabı gibi kartı kapatır; sorular pencere yenilenince kartı yeniden çizer.
  h('sohbet-cevap', (anahtar, id, cevaplar) => soruCevabi(anahtar, id, cevaplar));
  h('sohbet-sorular', (anahtar, id) => sohbet(anahtar).o.sorular(id));
  // Mikrofon kaydı → yerel whisper (telefonun mac-sunucu deşifresiyle aynı adaptör)
  h('desifre', (ses_, tur, dil) => ses.desifre({ ses: ses_, tur, dil: dil || app.getLocale() }, { depo: veri.DEPO, model: veri.ayarOku().whisper_model || undefined }));
  // Canlı sesle yazma (ses-canli.js): araçlar ilk çağrıda bulunur; whisper-server boşta kalınca kendisi kapanır.
  const canliSes = () => (sesCanli ||= require('./ses-canli').sesCanli(require('./ses-canli').araclar({ model: veri.ayarOku().whisper_model || undefined })));
  h('ses-canli-durum', isit => canliSes().durum(!!isit));
  h('ses-canli', (wav, dil) => canliSes().cevir(wav, dil || app.getLocale()));
  h('klasor-sec', async () => {
    const r = await dialog.showOpenDialog(pencere, { title: t('masaustu.diyalog.klasor'), properties: ['openDirectory'] });
    return r.canceled ? null : r.filePaths[0];
  });
  h('dosya-sec', async () => {
    const r = await dialog.showOpenDialog(pencere, { title: t('masaustu.diyalog.dosya'), properties: ['openFile', 'multiSelections'] });
    return r.canceled ? [] : izinler.bilgiler(r.filePaths, { izinVer: true });
  });
  // Sürüklenen dosyalar: yollar önyüklemede webUtils.getPathForFile'dan gelir (arayüz bu kanalı doğrudan çağıramaz).
  h('ek-surukle', yollar => izinler.bilgiler(Array.isArray(yollar) ? yollar.map(String) : [], { izinVer: true }));
  // Düz yollarla ek: izin vermez, yalnız önceden izinli dosyaların bilgisini döner.
  h('ek-yollari', yollar => izinler.bilgiler(Array.isArray(yollar) ? yollar.map(String) : []));

  // Terminal
  h('terminal-hedefler', () => terminal.hedefler(ayarAl().ssh));
  h('terminal-ac', (hedefId, cols, rows) => {
    const hedef = terminal.hedefler(ayarAl().ssh).find(x => x.id === hedefId);
    if (!hedef) throw new Error(t('masaustu.hata.hedef_yok'));
    return terminalYoneticisi().ac(hedef, { cols, rows });
  });
  korunanIpc.on('terminal-yaz', (e, id, v) => { if (pencere && !pencere.isDestroyed() && e.sender === pencere.webContents) terminaller?.yaz(id, v); });
  korunanIpc.on('terminal-boyut', (e, id, c, r) => { if (pencere && !pencere.isDestroyed() && e.sender === pencere.webContents) terminaller?.boyut(id, c, r); });
  h('terminal-kapat', id => { terminaller?.kapat(id); return true; });
  // Kod bloğundan çalıştırma: komut ana süreçteki onay penceresinde gösterilir, kabul edilmeden yazılmaz.
  h('terminal-calistir', (id, metin) => {
    const tr = terminalYoneticisi();
    if (!tr.sekmeler.has(id)) throw new Error(t('masaustu.hata.terminal_kapali'));
    return terminal.komutCalistir({
      metin, sekmeAdi: tr.ad(id), yaz: v => tr.yaz(id, v),
      sor: async (komut, ad) => (await dialog.showMessageBox(pencere, { type: 'question', buttons: [t('ortak.vazgec'), t('masaustu.diyalog.calistir.dugme')], defaultId: 0, cancelId: 0, noLink: true,
        title: t('masaustu.diyalog.calistir.baslik'), message: t('masaustu.diyalog.calistir.soru', { ad }), detail: komut })).response === 1,
    });
  });
}

app.whenReady().then(async () => {
  acilisYaz('uygulama-hazir', `electron ${process.versions.electron} pid ${process.pid}`);
  acilisTeshis.uygulamayiIzle(app, acilisYaz);
  dilKur(ayarAl().dilTercih, app.getLocale());
  // Arayüz yalnız koyu: gömülü sayfalar (Yayın Merkezi webview) da prefers-color-scheme: dark görür, sistem açık olsa bile.
  nativeTheme.themeSource = 'dark';
  protocol.handle('bridg3', istek => uygulamaDosyasi(istek.url));
  protocol.handle('medya', istek => medyaDosyasi(istek));
  // Yalnız pano yazma, video tam ekranı (medya kartı) ve (mikrofon düğmesi için) yalnız ses; Mac'te sistem mikrofon izni de istenir.
  session.defaultSession.setPermissionRequestHandler((_wc, izin, cb, ayrinti) => {
    if (izin === 'media') {
      const yalnizSes = (ayrinti?.mediaTypes || []).every(t => t === 'audio') && (ayrinti?.mediaTypes || []).length > 0;
      if (!yalnizSes) return cb(false);
      if (MAC) return systemPreferences.askForMediaAccess('microphone').then(cb, () => cb(false));
      return cb(true);
    }
    cb(izin === 'clipboard-sanitized-write' || izin === 'fullscreen');
  });
  if (MAC) app.dock?.setIcon(simgeResmi(512));
  if (WIN) kisayolKimligi();
  ipcKur();
  // Kural D (kendi kipi): aynı şirketten iki bağlantı varsa ilki kalır, ikincisi kapatılır; bir kez bildirilir.
  if (!process.env.BRIDG3_DENEME && !denemeOrnegi()) require('./isci-ekle-ana').acilisCakisma({ depo: veri.DEPO, t,
    bildir: govde => { try { if (Notification.isSupported()) new Notification({ title: 'Bridg3', body: govde }).show(); } catch {} } });
  if (yerelSunucuEtkin()) yerelSunucuBaslat().catch(() => {}); // hata acilis.log'da
  // Güvenli kip ve bekçi nabzı: kilitten bağımsız düz ipcMain (kilit ekranı da nabız yollar; kanallar yalnız kendi pencerelerinden).
  guvenli = guvenliKipKur({ ipcMain, pencere: () => pencere, bekci: () => bekci, kokler, saglam: commit => saglamKopya.sonSaglam({ kok: path.join(MASAUSTU_DIZINI, 'saglam'), commit }),
    yaz: acilisYaz, gunlukYolu: path.join(MASAUSTU_DIZINI, 'acilis.log'), baslikYenile: pencereBasligi });
  ipcMain.on('nabiz', (e, v) => { if (pencere && !pencere.isDestroyed() && e.sender === pencere.webContents) bekci?.nabiz(v); });
  powerMonitor.on('resume', () => bekci?.uyandi());
  istasyon.ipcBagla({ ipcMain: korunanIpc, t, istasyonlar: ISTASYONLAR });
  istasyonYm.ipcBagla({ ipcMain: korunanIpc, t });
  istasyonTezgah.gorselIpcBagla({ ipcMain: korunanIpc, dialog, pencere: () => pencere, shell, izinVer: medyaIzni });
  // Uzak cihaz terminali (Windows Hello).
  uzakTerminal = require('./uzak-terminal').ipcBagla({ ipcMain: korunanIpc, app, safeStorage, powerMonitor, veri, kullanici: () => KULLANICI });
  pano = new (require('./pano').PanoEsitleyici)({
    clipboard, nativeImage, kopruAyar: () => veri.ayarOku(), etkinKullanici: () => KULLANICI,
    kilitliMi: () => kilitli() || sistemUykuda, ayarOku: ayarAl, bildir: liste => gonderArayuze('pano:guncel', liste), devreDisi: denemeOrnegi(),
  });
  // Google Drive (drive-bagla.js): "Başka cihazda devam et", Kaldığın işler, yuvarlanan devam notu, md yedeği.
  driveBag = require('./drive-bagla').ipcBagla({
    ipcMain: korunanIpc, dialog, pencere: () => pencere, ayarAl, ayarYaz,
    hesaplar: HESAPLAR, oturumKoku, oturumHesabi, oturumlar, devamNotuMod, claudeYolu, claudeOrtami, veri, sunucuVar: () => veri.kurulu() && !SAHTE_SUNUCU,
    sohbetler, devreDisi: denemeOrnegi(),
    sahipliMi: id => !!oturumHesabi(id),
  });
  canli = require('./canli').ipcBagla({ ipcMain: korunanIpc, veri, uzakTerminal: () => uzakTerminal, gonder: (k, o) => {
    if (o?.tur === 'degisti' && o.kaynak === 'ayar' && (!o.id || o.id === KULLANICI)) kullaniciEsitle();
    gonderArayuze(k, o); gorevAlici?.canliOlay(o); acilir?.canliOlay(o); pano?.canliOlay(o);
  } });
  // Yerel hesap başına görev alıcısı (kendi köprü dizini, gorev_yeri kararı ve masaustu-acik işareti); kartlar birleşik.
  gorevAlici = require('./gorev-alici').ipcBagla({ ipcMain: korunanIpc, Notification: KilitliSessizBildirim, ayarAl, hesaplar: HESAPLAR.map(x => ({ no: x.no, dizin: x.kopru, kapali: denemeOrnegi(x) })),
    sohbetAc: (o, no) => sohbetAc({ ...o, hesap: no }), sohbetBul: a => sohbetler.get(a), varsayilan: ayarAl, gonder: gonderArayuze, pencereAc, hesapAdi });
  // Bu yuvalara gelen dosyalar (dosya-alici.js, VS Code eklentisinin yerine): her hesabın görev alıcısının yoklamasından beslenir.
  // Gelen dosya gelen klasörüne iner (dosya-alici.js).
  require('./dosya-alici').ipcBagla({ ipcMain: korunanIpc, Notification: KilitliSessizBildirim, kullanici: () => KULLANICI, shell, hesapAdi,
    hesaplar: HESAPLAR.map((x, i) => ({ no: x.no, dizin: x.kopru, gorevAlici: gorevAlici.alicilar[i], kapali: denemeOrnegi(x) })) });
  // Açılır bildirim (acilir-bagla.js). Arka plan ölçümü (istasyon şeritleri, uzak görevler) deneme örneğinde kapalı.
  acilir = require('./acilir-bagla').bagla({
    // Kilitliyken açılır bildirim çıkmaz (düzey kapalı sayılır).
    electron: { BrowserWindow, screen, ipcMain, app }, MAC, t, kilitli, ayar: () => (kilitli() ? { ...ayarAl(), acilirDuzey: 'kapali' } : ayarAl()), pencere: () => pencere,
    ac: hedef => { pencereAc(); gonderArayuze('acilir-ac', hedef); },
    hesapBilgisi: no => (HESAPLAR.length < 2 ? null : { no: hesapBul(no).no, ad: hesapAdi(no) }),
    istasyonlar: { tezgah: ISTASYONLAR.tezgah, yayin: istasyonYm }, istasyonAktif: modulAcikMi, izle: !denemeOrnegi(),
    yanit: { durum: izinDurumu, izin: izinKarari, soru: soruCevabi },
    onay: { cevapla: (id, karar) => onayIzleyicileri.some(i => i.cevapla(id, karar)), kapandi: id => onayIzleyicileri.some(i => i.kapandi(id)) },
    sessizBitisYaz: bitis => ayarlar.guncelle({ sessizBitis: bitis }),
    bildirimDurumu: d => { bildirimDurumu = d; if (tepsi) menuleriKur(); },
    sessiz: !!process.env.BRIDG3_DENEME, // deneme kopyası ses çalmaz
    gorev: veri.kurulu() ? { olcum: () => veri.ozet(), // yerel: Bridg3'ün kendisi çalıştırdığı yuvalar (onların görevi sohbet bitişinden duyurulur)
      yerel: () => HESAPLAR.map(x => hesaplar.hesapOzeti(x)).filter(x => x.gorevYeri !== 'terminal').map(x => x.cihaz).filter(Boolean) } : null,
  });
  // Üst katman (katman.js): kendi penceresi, genel kısayol; ana pencere kapalıyken de çalışır. Sohbet, ana sohbet altyapısını kullanır.
  katman = require('./katman').kur({
    BrowserWindow, screen, globalShortcut, ipcMain, MAC, WIN, platform: process.platform, t, ayarAl, ayarYaz, kilitli,
    konumYolu: path.join(app.getPath('userData'), 'katman-konum.json'), oturumYolu: path.join(app.getPath('userData'), 'katman-oturum.json'),
    tmpDizin: path.join(app.getPath('temp'), 'bridg3-katman'),
    sesDesifre: (ses_, tur, dil) => ses.desifre({ ses: ses_, tur, dil: dil || app.getLocale() }, { depo: veri.DEPO, model: veri.ayarOku().whisper_model || undefined }),
    sesCanliDurum: isit => canliSes().durum(!!isit), sesCanli: (wav, dil) => canliSes().cevir(wav, dil || app.getLocale()),
    hesaplar: () => HESAPLAR.map(x => ({ no: x.no })),
    sohbet: { ac: o => sohbetAc(o, { kullaniciActi: true }), gonder: sohbetGonder, izin: izinKarari, durdur: a => { const s = sohbet(a); if (s.o.mesgul) s.durduruldu = true; s.o.durdur(); }, kapat: a => { const s = sohbetler.get(a); if (s) { s.o.kapat(); sohbetler.delete(a); acilir?.sohbetKapandi(a); calisanBildir(); } } },
    ekIzni: medyaIzni, ac: hedef => { pencereAc(); gonderArayuze('acilir-ac', hedef); }, gorevAc: o => { pencereAc(); gonderArayuze('katman-gorev', o); },
    clipboard, desktopCapturer, ekranIzni: () => (MAC ? systemPreferences.getMediaAccessStatus('screen') : 'granted'),
    uyar: govde => {
      try {
        const { bildirimKaydet } = require('../../yerel/bildirim-kayit');
        bildirimKaydet({
          tur: 'hata',
          kaynak: 'masaustu:katman',
          karar: 'gonderildi',
          neden: 'kural: kisayol_ariza',
          baslik: govde,
        });
      } catch {}
      try { if (Notification.isSupported()) new Notification({ title: 'Bridg3', body: govde }).show(); } catch {}
    },
    anaPencereYenile: () => anaPencereYenile(),
    degisti: () => { if (tepsi) menuleriKur(); },
  });
  katman.kisayolKur();
  tepsiKur();
  acilisYaz('kilit-kur-basla');
  await kilitKur();
  acilisYaz('kilit-hazir', kilitli() ? 'kilitli' : 'acik');
  if (!kilitli()) kullaniciEsitle();
  pencereAc();
  pencereBasligi();
  biyometriBaslat();
  komutKuyruguKur();
  onayIzleyiciKur();
  if (!denemeOrnegi()) {
    baglamIzleyiciAl().baslat();
    oturumDevirAl().baslat();
    arsivAl().arsiv.baslat();    pano?.baslat();
  }
  // Telefona istasyon özeti: deneme örneği (kendi köprü dizini verilmemişse) çalışan uygulamanın yerine yollamaz.
  if (!denemeOrnegi()) {
    const { erisimBasliklari } = require(path.join(veri.DEPO, 'mcp', 'istemci.js'));
    istasyonOzeti = new (require('./istasyon-ozet').IstasyonOzeti)({ istasyonlar: ISTASYONLAR, aktif: modulAcikMi, ayarOku: veri.ayarOku, erisimBasliklari,
      gunluk: (...a) => console.log(...a) }).baslat();
  }
  // Oturum dizini (özet + anahtar kelime): açılışı bekletmeden, 30 sn sonra ve dakikada en çok bir oturum.
  try {
    oturumDizini = oturumDiziniMod.kur({
      dizin: veri.AYAR_DIZINI,
      oturumlar: () => dizinOturumlari(),
      ayar: () => veri.ayarOku(),
      acik: () => ayarAl().oturumDiziniAcik !== false,
      gunluk: acilisYaz,
    });
    if (!denemeOrnegi() && !process.env.BRIDG3_DUMAN && !process.env.BRIDG3_DENEME) oturumDizini.baslat();
  } catch (e) { acilisYaz('oturum dizini kurulamadı', e.message); }
});

// Eski "Bridg3 2" başlatıcısından (--profil=2) gelinirse pencere Sohbet'te öne gelir: Ek hesap sohbeti oradan açılır.
app.on('second-instance', (_e, argv) => (hesaplar.eskiProfilMi(argv, {}) ? git('sohbet') : pencereAc()));
app.on('activate', () => pencereAc());
// Drive kapanış notları alt süreçte yazılır: en çok 3 sn beklenir (Drive yavaşsa bırakılır), sonra yeniden kapanılır.
let driveKapanis = null;
app.on('before-quit', e => {
  if (!driveBag || driveKapanis === 'bitti') return;
  e.preventDefault();
  if (driveKapanis) return;
  driveKapanis = 'suruyor';
  Promise.resolve().then(() => driveBag.kapanis()).catch(() => {}).finally(() => { try { driveBag.kapat(); } catch {} driveKapanis = 'bitti'; app.quit(); });
});
let kapanisTemizlendi = false;
app.on('before-quit', () => { cikiliyor = true; if (kapanisTemizlendi) return; kapanisTemizlendi = true; try { yerelSunucuNesne?.durdur(); } catch {} try { apiAnahtar?.sunucuDurdur?.(); } catch {} try { apiAnahtarSunucu?.close(); } catch {} try { gaAnahtar?.sunucuDurdur?.(); } catch {} try { gaAnahtarSunucu?.close(); } catch {} try { driveBag?.durdur(); } catch {} try { driveBag?.kapat(); } catch {} oturumDizini?.durdur(); for (const i of onayIzleyicileri) i.durdur(); baglamIzleyici?.durdur(); sunucuBildirimIzleyici?.durdur(); oturumDevirIzleyici?.durdur(); pano?.durdur(); acilir?.kapat(); katman?.kapat(); sesCanli?.kapat(); for (const k of komutKuyruklari) k.durdur(); gorevAlici?.kapat(); for (const s of sohbetler.values()) s.o.kapat(); terminaller?.hepsiniKapat(); });
// Pencere kapansa da uygulama tepside kalır; çıkış tepsi menüsünden.
app.on('window-all-closed', () => {});
