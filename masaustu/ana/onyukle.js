// Arayüzün tek kapısı: window.kopru. Yalnız buradaki işlevler var; Node ve ipcRenderer arayüze açılmaz.
// Aynı adlarla bir telefon arka ucu yazılırsa arayüz bileşenleri değişmeden çalışır (bkz. arayuz/README).

const { contextBridge, ipcRenderer, webUtils } = require('electron');

const cagir = (kanal, ...a) => ipcRenderer.invoke(kanal, ...a);
// Liste bekleyen girdiler: dizi ya da FileList gibi yinelenebilir (metin değil) kabul edilir, aksi halde boş liste.
const liste = v => (v && typeof v !== 'string' && typeof v[Symbol.iterator] === 'function' ? [...v] : []);
const dinle = (kanal, fn) => {
  const f = (_e, ...a) => fn(...a);
  ipcRenderer.on(kanal, f);
  return () => ipcRenderer.removeListener(kanal, f);
};

contextBridge.exposeInMainWorld('kopru', {
  platform: process.platform,
  anaSurumDurumu: () => cagir('ana-surum-durumu'),
  yenidenBaslat: () => cagir('uygulama-yeniden-baslat'),
  // Bekçi (ana/bekci.js): arayüz 10 sn'de bir nabız yollar; güvenli kip sayfasının (arayuz/guvenli.html) üç kanalı (ana/guvenli-kip.js).
  nabiz: cizildi => ipcRenderer.send('nabiz', { cizildi: cizildi === true }),
  guvenliBilgi: () => cagir('guvenli-bilgi'),
  guvenliYenile: () => cagir('guvenli-yenile'),
  guvenliSaglamAc: () => cagir('guvenli-saglam-ac'),
  guvenlikAgi: () => cagir('guvenlik-agi'),
  saglamSurumAc: commit => cagir('saglam-surum-ac', commit),
  acilisGunluguGoster: () => cagir('acilis-gunlugu-goster'),
  // Köprü
  ozet: () => cagir('ozet'),
  kutuphane: () => cagir('kutuphane'),
  kutuphaneKaydi: idler => cagir('kutuphane-kaydi', idler),
  kutuphaneAra: q => cagir('kutuphane-ara', q),
  sunucuDurumu: () => cagir('sunucu-durumu'),
  acilDurdur: () => cagir('acil-durdur'),
  // Kilit (ana/kilit.js): durum, aç (o: { pin } | { yeniPin }; yoksa Touch ID / Hello), kilitle,
  // PIN (o: { eski, yeni }; yeni null: kaldır), "Touch ID / Hello ile aç" anahtarı.
  kilitDurum: () => cagir('kilit-durum'),
  kilitAc: o => cagir('kilit-ac', o || {}),
  kilitle: () => cagir('kilitle'),
  pinDegistir: o => cagir('pin-degistir', o || {}),
  biyometriAyarla: acik => cagir('biyometri-ayarla', acik === true),
  onKilit: fn => dinle('kilit', fn),
  erisimIste: ne => cagir('erisim-iste', ne),
  tamKilit: () => cagir('tam-kilit'),
  gorevGonder: o => cagir('gorev-gonder', o),
  secimOnizle: o => cagir('secim-onizle', o),
  hesapAdlandir: (id, ad) => cagir('hesap-ad', id, ad),
  makineAdlandir: (eski, ad) => cagir('makine-ad', eski, ad),
  disAc: ad => cagir('dis-ac', ad),
  // İstasyonlar (ana/istasyon.js; ad: 'yayin' | 'tezgah'): adres ve durum şeridi.
  istasyonAdres: ad => cagir('istasyon-adres', ad),
  istasyonSerit: ad => cagir('istasyon-serit', ad),
  faturaFisListe: () => cagir('fatura-fis-liste'),
  faturaFisUret: ad => cagir('fatura-fis-uret', ad),
  faturaFisBirlesik: ogeler => cagir('fatura-fis-birlesik', ogeler),
  faturaFisFinder: () => cagir('fatura-fis-finder'),
  // Tezgâh ürün görselleri (ana/tezgah-gorsel.js): ürün klasörü, fotoğraf ekleme/düzenleme/sıralama/kapak ve Dolap dışa aktarımı.
  tezgahGorselListe: () => cagir('tezgah-gorsel-liste'),
  tezgahGorselAc: (kod, ad) => cagir('tezgah-gorsel-ac', kod, ad),
  tezgahGorselEkle: (kod, dosyalar) => cagir('tezgah-gorsel-ekle', kod, [...(dosyalar || [])].map(f => (typeof f === 'string' ? f : webUtils.getPathForFile(f))).filter(Boolean)),
  tezgahGorselSec: kod => cagir('tezgah-gorsel-sec', kod),
  tezgahGorselDuzenle: (kod, id, yama) => cagir('tezgah-gorsel-duzenle', kod, id, yama),
  tezgahGorselSirala: (kod, idler) => cagir('tezgah-gorsel-sirala', kod, idler),
  tezgahGorselKapak: (kod, id) => cagir('tezgah-gorsel-kapak', kod, id),
  tezgahGorselSil: (kod, id) => cagir('tezgah-gorsel-sil', kod, id),
  tezgahGorselDisaAktar: kod => cagir('tezgah-gorsel-disa-aktar', kod),
  tezgahGorselAiUret: () => cagir('tezgah-gorsel-ai-uret'),
  tezgahGorselFinder: (kod, alt) => cagir('tezgah-gorsel-finder', kod, alt),
  // Yayın Merkezi'ne özel (ana/istasyon-ym.js): bu pencerenin eşleşmesi
  ymEsles: () => cagir('ym-esles'),
  ayarAl: () => cagir('ayar-al'),
  ayarYaz: yama => cagir('ayar-yaz', yama),
  katmanUygulamalar: () => cagir('katman-uygulamalar'),
  kopyala: metin => cagir('kopyala', metin),
  panoListe: () => cagir('pano-liste'),
  panoYenile: () => cagir('pano-yenile'),
  panoKopyala: id => cagir('pano-kopyala', id),
  panoTemizle: () => cagir('pano-temizle'),
  onPano: fn => dinle('pano:guncel', fn),
  yoluAc: yol => cagir('yolu-ac', yol),
  yoluGoster: yol => cagir('yolu-goster', yol), // dosyayı Finder'da / Gezgin'de gösterir (yalnız izinli yollar)
  gelenKlasoruAc: hesap => cagir('gelen-klasoru-ac', hesap), // gelen dosyalar klasörü (ana/dosya-alici.js; hesap no, yoksa 1)
  // Köprüyü kur / onar (ana/kurulum.js), yerel hesap başına: durum, kurulum (kopru kur + MCP kaydı), satır satır çıktı
  kurulumDurumu: hesap => cagir('kurulum-durumu', hesap),
  kurulumCalistir: hesap => cagir('kurulum-calistir', hesap),
  onKurulumCikti: fn => dinle('kurulum-cikti', fn),
  // Ayarlar > İşçi ekle (ana/isci-ekle-ana.js): satır durumu, ekle/kaldır (kopru isci-ekle/isci-kaldir), satır satır çıktı
  isciDurum: () => cagir('isci-durum'),
  isciEkle: saglayici => cagir('isci-ekle', saglayici),
  isciKaldir: saglayici => cagir('isci-kaldir', saglayici),
  onIsciCikti: fn => dinle('isci-cikti', fn),
  // İlk kurulum ekranı (ana/ilk-kurulum.js): yalnız paketli uygulamada ve köprü kurulu değilken çizilir
  ilkKurulumDurum: () => cagir('ilk-kurulum-durum'),
  ilkKurulumCalistir: davet => cagir('ilk-kurulum-calistir', davet),
  ilkKurulumYenidenAc: () => cagir('ilk-kurulum-yeniden-ac'),
  // İlk kurulum sihirbazı (ana/sihirbaz.js) ve Ayarlar > Güvenlik durumu.
  sihirbazDurum: () => cagir('sihirbaz-durum'),
  sihirbazBasla: () => cagir('sihirbaz-basla'),
  sihirbazModeller: () => cagir('sihirbaz-modeller'),
  sihirbazRollerYaz: (ad, secili) => cagir('sihirbaz-roller-yaz', String(ad || ''), Array.isArray(secili) ? secili.map(String) : []),
  sihirbazSunucuAc: () => cagir('sihirbaz-sunucu-ac'),
  sihirbazBitir: () => cagir('sihirbaz-bitir'),
  guvenlikDurum: () => cagir('guvenlik-durum'),
  onIlkKurulumCikti: fn => dinle('ilk-kurulum-cikti', fn),
  // Sohbet
  oturumlar: () => cagir('oturumlar'),
  gecmis: id => cagir('gecmis', id),
  uzakOturumYokla: (id, sonra) => cagir('uzak-oturum-yokla', id, sonra),
  uzakOturumGonder: (id, o) => cagir('uzak-oturum-gonder', id, o),
  sohbetAc: o => cagir('sohbet-ac', o),
  sohbetDevamNotu: id => cagir('sohbet-devam-notu', id),
  // Google Drive (drive-bagla.js): başka cihazda devam, Kaldığın işler, yol eşlemeleri, md yedeği.
  baskaCihazdaDevam: id => cagir('baska-cihazda-devam', id),
  kaldiginIsler: () => cagir('kaldigin-isler'),
  kaldiginIsDevam: (id, o) => cagir('kaldigin-is-devam', id, o),
  kaldiginIsBitir: id => cagir('kaldigin-is-bitir', id),
  yolEslemeEkle: (kaynak, hedef) => cagir('yol-esleme-ekle', kaynak, hedef),
  yolEslemeSil: kaynak => cagir('yol-esleme-sil', kaynak),
  driveDurum: () => cagir('drive-durum'),
  // Kendi sunucun (yalnız sunucu_modu 'yerel' iken ana süreçte bağlı; yerel-sunucu.js).
  yerelKod: () => cagir('yerel-kod'),
  yerelBekleyen: () => cagir('yerel-bekleyen'),
  yerelKarar: (id, izin) => cagir('yerel-karar', String(id || ''), izin === true),
  yerelCihazlar: () => cagir('yerel-cihazlar'),
  yerelKaldir: (tur, id) => cagir('yerel-kaldir', String(tur || ''), String(id || '')),
  onYerelBekleyen: fn => dinle('yerel-bekleyen', fn),
  // Tünel (dışarıdan erişim): durum, ayar (tur / kalıcı adres / token), değişince haber, sabit bağlantıyı tarayıcıda aç.
  yerelTunel: () => cagir('yerel-tunel'),
  yerelTunelAyar: yama => cagir('yerel-tunel-ayar', yama && typeof yama === 'object' ? { tur: String(yama.tur || ''), ...(yama.adres !== undefined ? { adres: String(yama.adres) } : {}), ...(yama.token !== undefined ? { token: String(yama.token) } : {}) } : {}),
  yerelTunelAc: ad => cagir('yerel-tunel-ac', String(ad || '')),
  onYerelTunel: fn => dinle('yerel-tunel', fn),
  driveKlasorSec: () => cagir('drive-klasor-sec'),
  depolamaListe: () => cagir('depolama-liste'),
  depolamaSec: (tur, yol) => cagir('depolama-sec', String(tur || ''), typeof yol === 'string' ? yol : ''),
  driveKlasorSifirla: () => cagir('drive-klasor-sifirla'),
  mdYedekle: () => cagir('md-yedekle'),
  sohbetGonder: (anahtar, metin, ekler) => cagir('sohbet-gonder', anahtar, metin, ekler),
  sohbetIzin: (anahtar, id, karar) => cagir('sohbet-izin', anahtar, id, karar),
  kotaGec: (anahtar, saglayici) => cagir('kota-gec', anahtar, saglayici),
  sohbetDurdur: anahtar => cagir('sohbet-durdur', anahtar),
  sohbetDegistir: (anahtar, o) => cagir('sohbet-degistir', anahtar, o),
  sohbetKapat: anahtar => cagir('sohbet-kapat', anahtar),
  calisanlar: () => cagir('calisanlar'),
  oturumDuzen: () => cagir('oturum-duzen'),
  oturumDuzenDegistir: islem => cagir('oturum-duzen-degistir', islem),
  oturumAra: sorgu => cagir('oturum-ara', sorgu), // [{ oturum, uuid, parca, ben, adet }]
  oturumAdi: (id, ad) => cagir('oturum-adi', id, ad), // { baslik }; boş ad varsayılana döner
  oturumGorunur: id => cagir('oturum-gorunur', id),
  // Oturum arşivi (oturum-arsiv-bagla.js): Sil (onay ana süreçte), N günden eskileri temizle, arşiv notu ve "bu notla devam et".
  oturumSil: (id, secim) => cagir('oturum-sil', id, secim), // secim: { notUret } (sağ tık: Özetle ve sil / Sil) // { durum: 'arsiv' | 'silindi' | 'zayif' | 'acik' | 'yeni' | 'vazgecildi' | 'yok' ... }
  oturumDenemeTemizle: () => cagir('oturum-deneme-temizle'), // { durum: 'yok' | 'vazgecildi' | 'bitti', silinen }
  oturumTemizle: gun => cagir('oturum-temizle', gun), // { durum, arsiv, zayif, ... }
  oturumArsivNot: id => cagir('oturum-arsiv-not', id), // { id, metin, baslik, cwd, durum } | null
  arsivNotuylaYeni: id => cagir('arsiv-notuyla-yeni', id), // { istem, cwd, baslik, oturum } | null
  oturumNotKategoriler: () => cagir('oturum-not-kategoriler'), // { kategoriler, altKonular, notlar }
  oturumNotKategoriAta: (id, secim) => cagir('oturum-not-kategori-ata', id, secim), // { kategori, alt_konu } | null
  oturumNotKategoriAra: sorgu => cagir('oturum-not-kategori-ara', sorgu), // [{ oturum, parca }]
  kullanimOzet: () => cagir('kullanim-ozet'),
  kullanimTahmin: () => cagir('kullanim-tahmin'),
  tokenMaliyet: () => cagir('token-maliyet'),
  // Bağlam paneli (baglam-izle.js): liste [{ hesap, oturum, baslik, proje, token, renk, onbellek, kalanDk, ttlDk, kota }]; eylem { ok, neden? }.
  baglamListe: () => cagir('baglam:liste'),
  baglamEylem: e => cagir('baglam:eylem', e), // e: { oturum, eylem: 'compact' | 'yonetici', hedef?: 'ekhesap' | 'gemini' | 'codex' }
  onBaglam: fn => dinle('baglam:guncel', fn),
  isciler: () => cagir('isciler'),
  apiDurum: () => cagir('api-durum'), // { var, maske, acik, sinir, sifrelemeVar, harcama } (anahtarın kendisi hiç gelmez)
  apiKaydet: anahtar => cagir('api-kaydet', anahtar),
  apiSil: () => cagir('api-sil'),
  apiAyarla: secim => cagir('api-ayarla', secim), // { acik?, sinir? }
  dagitimDurum: () => cagir('dagitim-durum'), // { kendi, havuzOtomatik, vitesKip, rutinlerAcik, aboneEszamanli, saatlikSinir, terminalTelefon }
  dagitimAyarla: yama => cagir('dagitim-ayarla', yama),
  gaDurum: () => cagir('ga-durum'), // { var, maske, acik, sinir, model, modelGuclu, sifrelemeVar, harcama }
  gaKaydet: anahtar => cagir('ga-kaydet', anahtar),
  gaSil: () => cagir('ga-sil'),
  gaAyarla: secim => cagir('ga-ayarla', secim), // { acik?, sinir?, model?, modelGuclu? }
  rollerDurum: () => cagir('roller-durum'), // Ayarlar > Roller: { kaynak, saltOkunur, ayar, hatalar[], sablonlar, taban, ... }
  rollerSablon: ad => cagir('roller-sablon', ad),
  rollerKaydet: taslak => cagir('roller-kaydet', taslak), // { tamam, hatalar?[{ rol?, baglanti?, metin }], yenidenGerekli }
  rollerKaldir: () => cagir('roller-kaldir'),
  isciKipYaz: secim => cagir('isci-kip-yaz', secim),
  isciHavuzYaz: secim => cagir('isci-havuz-yaz', secim),
  havuzEkle: girdi => cagir('havuz-ekle', girdi),
  havuzIptal: girdi => cagir('havuz-iptal', girdi),
  havuzRapor: girdi => cagir('havuz-rapor', girdi),
  // Bekleyen görev başlatma onayları (ana/onay-izleyici.js): { simdi, liste: [{ id, kimden, kime, baslik, metin, zaman }] }; onOnaylar aynı biçimde canlı gelir.
  onayListe: () => cagir('onay-liste'),
  onayCevapla: (id, karar) => cagir('onay-cevapla', id, karar), // karar: 'basla' | 'reddet' → bool
  onayKartGoster: id => cagir('onay-kart-goster', id), // kapatılan kartı hemen yeniden göster → bool
  onOnaylar: fn => dinle('onaylar', fn),
  bildirimListe: o => cagir('bildirim-liste', o || {}),
  bildirimOku: o => cagir('bildirim-oku', o || {}),
  bildirimOnay: o => cagir('bildirim-onay', o || {}),
  onBildirimler: fn => dinle('bildirimler', fn),
  bekciDurum: () => cagir('bekci:durum'), // { sonUyari: { tur, t, oturum } | null } (ana/bekci-durum.js; bekçi dosyalarını yalnız okur)
  sohbetCevap: (anahtar, id, cevaplar) => cagir('sohbet-cevap', anahtar, id, cevaplar), // cevaplar: { "<soru metni>": "<cevap>" }
  sohbetSorular: (anahtar, id) => cagir('sohbet-sorular', anahtar, id),
  desifre: (ses, tur, dil) => cagir('desifre', ses, tur, dil), // ses: Uint8Array (mikrofon kaydı)
  sesCanliDurum: isit => cagir('ses-canli-durum', !!isit), // { canli, yol: sunucu|cli, vad }; isit: sunucuyu önceden aç
  sesCanli: (wav, dil) => cagir('ses-canli', wav, dil), // wav: Uint8Array 16 kHz mono
  klasorSec: () => cagir('klasor-sec'),
  dosyaSec: () => cagir('dosya-sec'),
  // Sürüklenen File nesnesinin diskteki yolu (sandbox'ta yalnız webUtils verir).
  // Bu kanal izin kümesine ekler; yalnız gerçek File nesnesinin yolu gider (elle kurulan File'ın yolu boştur).
  ekBilgisi: dosyalar => cagir('ek-surukle', liste(dosyalar).map(f => webUtils.getPathForFile(f)).filter(Boolean)),
  // Diskteki yollarla ek (ileride Dosyalar ekranı ve tepsiden "sohbete gönder" için). İzin vermez: yalnız önceden
  // seçilmiş, sürüklenmiş ya da yanıtta geçmiş dosyalar döner.
  ekYollari: yollar => cagir('ek-yollari', liste(yollar).filter(y => y != null).map(String)),
  onSohbet: fn => dinle('sohbet', fn),
  onCalisanlar: fn => dinle('calisanlar', fn),
  onGelenKomut: fn => dinle('gelen-komut', fn), // telefondan gelen oturum komutu (ana/komut-kuyrugu.js)
  onGit: fn => dinle('git', fn),
  // Açılır bildirim (ana/acilir-bagla.js): görünür yerler ('s:<anahtar>' sohbet bölmesi, 'i:<ad>' istasyon) kullanıcının
  // baktığı sohbet için bildirim çıkmasın diye bildirilir; karta tıklanınca hedef ({ bolum, anahtar?, sohbet? }) açılır.
  gorunurBildir: l => ipcRenderer.send('gorunur-bildir', Array.isArray(l) ? l.filter(y => y != null).map(String) : []),
  onAcilirAc: fn => dinle('acilir-ac', fn),
  onKatmanGorev: fn => dinle('katman-gorev', fn), // üst katmandan görev taslağı (ana/katman.js): { metin, yollar }
  acilirDene: () => cagir('acilir-dene'),
  // Canlı bağlantı (ana/canli.js): sunucunun haberleri ve bağlantı durumu tek kanaldan
  canliDurum: () => cagir('canli-durum'),
  onCanli: fn => dinle('canli-olay', fn),
  // Terminal
  terminalHedefler: () => cagir('terminal-hedefler'),
  terminalAc: (hedef, cols, rows) => cagir('terminal-ac', hedef, cols, rows),
  terminalYaz: (id, v) => ipcRenderer.send('terminal-yaz', id, v),
  terminalBoyut: (id, c, r) => ipcRenderer.send('terminal-boyut', id, c, r),
  terminalKapat: id => cagir('terminal-kapat', id),
  terminalCalistir: (id, metin) => cagir('terminal-calistir', id, metin),
  onTerminalKomut: fn => dinle('terminal-komut', fn),
  onTerminal: fn => dinle('terminal', fn),
  // Uzak cihaz terminali (köprü üzerinden, Windows Hello imzalı; ana/uzak-terminal.js)
  uzakDurum: o => cagir('uzak-durum', o),
  uzakHedefler: () => cagir('uzak-hedefler'),
  uzakKaydol: () => cagir('uzak-kaydol'),
  uzakKilitAc: () => cagir('uzak-kilit-ac'),
  uzakKilitle: () => cagir('uzak-kilitle'),
  uzakCalistir: o => cagir('uzak-calistir', o),
  uzakOku: (id, sonra) => cagir('uzak-oku', id, sonra),
  uzakDurdur: id => cagir('uzak-durdur', id),
  uzakGecmis: () => cagir('uzak-gecmis'),
  // Bu yuvaya gelen görevler (ana/gorev-alici.js): Başlat / Oku / Reddet
  gelenGorevler: () => cagir('gelen-gorevler'),
  gelenGorevBaslat: id => cagir('gelen-gorev-baslat', id),
  gelenGorevReddet: (id, neden) => cagir('gelen-gorev-reddet', id, neden),
  gelenGorevOku: id => cagir('gelen-gorev-oku', id),
  onGelenGorevler: fn => dinle('gelen-gorevler', fn),
  onGelenGorevBasladi: fn => dinle('gelen-gorev-basladi', fn),
  onGelenGorevOdak: fn => dinle('gelen-gorev-odak', fn),
  onGelenGorevHata: fn => dinle('gelen-gorev-hata', fn),
  // Bağlam (yerel/baglam.js & ana süreç): oturum token boyutu, önbellek süresi ve compact/devir eylemleri
  baglam: {
    liste: () => cagir('baglam:liste'),
    eylem: o => cagir('baglam:eylem', o),
    dinle: fn => dinle('baglam:guncel', fn),
  },
});

contextBridge.exposeInMainWorld('baglam', {
  liste: () => cagir('baglam:liste'),
  eylem: o => cagir('baglam:eylem', o),
  dinle: fn => dinle('baglam:guncel', fn),
});
