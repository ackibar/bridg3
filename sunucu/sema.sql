CREATE TABLE IF NOT EXISTS cihazlar (ad TEXT PRIMARY KEY, platform TEXT, son INTEGER NOT NULL, bosta INTEGER, tailscale TEXT, erisim TEXT, yetenek TEXT);
CREATE TABLE IF NOT EXISTS gorevler (
  id TEXT PRIMARY KEY, kimden TEXT NOT NULL, kime TEXT NOT NULL,
  baslik TEXT NOT NULL, metin TEXT NOT NULL, proje TEXT,
  durum TEXT NOT NULL, rapor TEXT, olusma INTEGER NOT NULL, guncel INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS gorev_guncel ON gorevler(guncel);
CREATE TABLE IF NOT EXISTS dosyalar (
  id TEXT PRIMARY KEY, kimden TEXT NOT NULL, kime TEXT NOT NULL,
  ad TEXT NOT NULL, grup TEXT, gorev TEXT, boyut INTEGER NOT NULL,
  durum TEXT NOT NULL, olusma INTEGER NOT NULL, guncel INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS dosya_guncel ON dosyalar(guncel);

-- Uzaktan denetim: Claude oturumları, olay akışı, izin istekleri, telefondan mesajlar ve komutlar.
CREATE TABLE IF NOT EXISTS oturumlar (
  id TEXT PRIMARY KEY, cihaz TEXT NOT NULL, cwd TEXT, baslik TEXT, durum TEXT NOT NULL,
  son_mesaj TEXT, kaynak TEXT, birak INTEGER NOT NULL DEFAULT 0, olusma INTEGER NOT NULL, guncel INTEGER NOT NULL,
  baslik_tur TEXT -- 'ozel' (/rename), 'ai' (Claude'un verdiği ad), NULL (ilk istem)
);
CREATE INDEX IF NOT EXISTS oturum_guncel ON oturumlar(guncel);
CREATE TABLE IF NOT EXISTS olaylar (
  id INTEGER PRIMARY KEY AUTOINCREMENT, oturum TEXT NOT NULL, tur TEXT NOT NULL, metin TEXT, zaman INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS olay_oturum ON olaylar(oturum, id);
CREATE TABLE IF NOT EXISTS izinler (
  id TEXT PRIMARY KEY, oturum TEXT NOT NULL, cihaz TEXT NOT NULL, arac TEXT NOT NULL, ozet TEXT,
  durum TEXT NOT NULL, mesaj TEXT, olusma INTEGER NOT NULL, guncel INTEGER NOT NULL,
  veri TEXT, yanit TEXT, niyet TEXT, imza TEXT -- veri: AskUserQuestion soruları (JSON); yanit: telefondan seçilen cevaplar (JSON)
);
CREATE INDEX IF NOT EXISTS izin_durum ON izinler(durum, guncel);
CREATE TABLE IF NOT EXISTS mesajlar (
  id TEXT PRIMARY KEY, oturum TEXT NOT NULL, metin TEXT NOT NULL, ekler TEXT, durum TEXT NOT NULL, olusma INTEGER NOT NULL, guncel INTEGER NOT NULL, telefon TEXT, niyet TEXT, imza TEXT
);
CREATE INDEX IF NOT EXISTS mesaj_oturum ON mesajlar(oturum, durum);
CREATE TABLE IF NOT EXISTS komutlar (
  id TEXT PRIMARY KEY, cihaz TEXT NOT NULL, tur TEXT NOT NULL, cwd TEXT, oturum TEXT, hedef TEXT, metin TEXT, ekler TEXT, mod TEXT, yer TEXT, chrome INTEGER, model TEXT, efor TEXT,
  durum TEXT NOT NULL, sonuc TEXT, olusma INTEGER NOT NULL, guncel INTEGER NOT NULL, telefon TEXT, niyet TEXT, imza TEXT
);
CREATE INDEX IF NOT EXISTS komut_cihaz ON komutlar(cihaz, durum);
CREATE TABLE IF NOT EXISTS telefonlar (
  id TEXT PRIMARY KEY, ad TEXT NOT NULL, ozet TEXT NOT NULL UNIQUE, olusma INTEGER NOT NULL, son INTEGER, iptal INTEGER NOT NULL DEFAULT 0, bildirim TEXT,
  onayli INTEGER NOT NULL DEFAULT 1,
  kilit_id TEXT, kilit_acik TEXT, kilit_alg INTEGER, onay_ozet TEXT, onay_bas INTEGER, onay_son INTEGER,
  imza_acik TEXT
);
CREATE TABLE IF NOT EXISTS meydanlar (deger TEXT PRIMARY KEY, telefon TEXT NOT NULL, tur TEXT NOT NULL, bitis INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS eslestirmeler (kod TEXT PRIMARY KEY, cihaz TEXT NOT NULL, bitis INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS abonelikler (
  endpoint TEXT PRIMARY KEY, telefon TEXT NOT NULL, p256dh TEXT NOT NULL, auth TEXT NOT NULL, olusma INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS ayarlar (anahtar TEXT PRIMARY KEY, deger TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS kayit (
  id INTEGER PRIMARY KEY AUTOINCREMENT, zaman INTEGER NOT NULL, kim TEXT NOT NULL, islem TEXT NOT NULL, ayrinti TEXT
);
CREATE INDEX IF NOT EXISTS kayit_zaman ON kayit(zaman);
-- Telefondan yüklenen ekler (referans görseller vb.); içerik R2'de "ek/<id>" anahtarında.
CREATE TABLE IF NOT EXISTS ekler (
  id TEXT PRIMARY KEY, telefon TEXT NOT NULL, ad TEXT NOT NULL, tur TEXT NOT NULL, boyut INTEGER NOT NULL, olusma INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS eklenti (cihaz TEXT PRIMARY KEY, veri TEXT, guncel INTEGER);
CREATE TABLE IF NOT EXISTS makineler (cihaz TEXT PRIMARY KEY, ozet TEXT NOT NULL UNIQUE, olusma INTEGER NOT NULL, son INTEGER);
CREATE TABLE IF NOT EXISTS makine_davetleri (ozet TEXT PRIMARY KEY, cihazlar TEXT NOT NULL, olusturan TEXT NOT NULL, bitis INTEGER NOT NULL);
-- Kütüphane: kategorili MD talimatları. İçerik ekip anahtarıyla (makine) ya da güvenilen telefonun
-- imzasıyla imzalıdır; sunucu doğrulamaz, işi yapan makine doğrular (mcp/ekip.js).
CREATE TABLE IF NOT EXISTS kutuphane (
  id TEXT PRIMARY KEY, kategori TEXT NOT NULL, ad TEXT NOT NULL, icerik TEXT NOT NULL,
  imza TEXT NOT NULL, kaynak TEXT NOT NULL, guncel INTEGER NOT NULL, UNIQUE (kategori, ad)
);
CREATE TABLE IF NOT EXISTS erisim_istekleri (
  id TEXT PRIMARY KEY, kimden TEXT NOT NULL, hedef TEXT NOT NULL, ne TEXT NOT NULL,
  durum TEXT NOT NULL, komut TEXT, telefon TEXT, olusma INTEGER NOT NULL, guncel INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS erisim_istek_olusma ON erisim_istekleri(olusma);
-- Rutinler (goc-021-rutin.sql): zamanı gelince kendiliğinden görev olan işler; imzayı işçi doğrular.
CREATE TABLE IF NOT EXISTS rutinler (
  id TEXT PRIMARY KEY, ad TEXT NOT NULL, metin TEXT NOT NULL, zaman TEXT NOT NULL, saat_dilimi TEXT NOT NULL,
  kime TEXT NOT NULL, model TEXT, efor TEXT, kutuphane TEXT, bildir INTEGER NOT NULL, onay_iste INTEGER NOT NULL,
  acik INTEGER NOT NULL, imza TEXT NOT NULL, kaynak TEXT NOT NULL, sonraki INTEGER, son_calisma INTEGER,
  son_gorev TEXT, son_durum TEXT, olusma INTEGER NOT NULL, guncel INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS rutin_sonraki ON rutinler(acik, sonraki);
-- Telefondan terminal (goc-025-terminal.sql, sunucu/src/terminal.js): imzalı komut makinede çalışır, çıktı canlı akar.
-- Geçici tablolar: niyet (komut metni) makine işi alınca silinir; çıktı en çok 1 saat durur
-- (5 dakikalık cron terminalTemizle). Kalıcı kayıt makinededir (<köprü dizini>/terminal.log).
-- durum: bekliyor | alindi | calisiyor | bitti | hata | durduruldu | zaman_asimi; durdur: telefon durdurmak istedi.
CREATE TABLE IF NOT EXISTS terminal_isler (
  id TEXT PRIMARY KEY, cihaz TEXT NOT NULL, telefon TEXT NOT NULL, niyet TEXT, imza TEXT,
  durum TEXT NOT NULL, durdur INTEGER NOT NULL DEFAULT 0, kod INTEGER, sure INTEGER,
  kesildi INTEGER NOT NULL DEFAULT 0, boyut INTEGER NOT NULL DEFAULT 0, neden TEXT,
  olusma INTEGER NOT NULL, guncel INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS terminal_isler_cihaz ON terminal_isler(cihaz, durum);
CREATE INDEX IF NOT EXISTS terminal_isler_guncel ON terminal_isler(guncel);
CREATE TABLE IF NOT EXISTS terminal_cikti (
  is_id TEXT NOT NULL, sira INTEGER NOT NULL, akis TEXT NOT NULL, veri TEXT NOT NULL, PRIMARY KEY (is_id, sira)
);
-- Telefondan dosyalar (goc-029-dosyalar.sql, sunucu/src/dosyalar.js): makinenin izinli klasörlerinde göz atma, arama, dosya alma ve gönderme.
-- Geçici tablolar: niyet makine işi alınca silinir; iş ve içeriği (R2: dosya-is/al/<id>, dosya-is/yukle/<id>)
-- en çok 1 saat durur (5 dakikalık cron dosyaIsTemizle). Kalıcı kayıt makinededir (<köprü dizini>/dosya.log).
-- tur: dosya_liste | dosya_al | dosya_yaz; durum: bekliyor | alindi | bitti | hata.
-- sonuc: makinenin JSON yanıtı (liste, arama sonucu, dosya bilgisi); yukleme: dosya_yaz'da telefonun yüklediği içerik.
CREATE TABLE IF NOT EXISTS dosya_isler (
  id TEXT PRIMARY KEY, cihaz TEXT NOT NULL, telefon TEXT NOT NULL, tur TEXT NOT NULL, niyet TEXT, imza TEXT,
  durum TEXT NOT NULL, sonuc TEXT, neden TEXT, yukleme TEXT, boyut INTEGER,
  olusma INTEGER NOT NULL, guncel INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS dosya_isler_cihaz ON dosya_isler(cihaz, durum);
CREATE INDEX IF NOT EXISTS dosya_isler_guncel ON dosya_isler(guncel);
CREATE INDEX IF NOT EXISTS dosya_isler_telefon ON dosya_isler(telefon, tur, olusma);
-- Telefondan makineye gidecek içerik önce buraya yüklenir; dosya_yaz niyeti id'sini ve SHA-256 özetini imzalar.
CREATE TABLE IF NOT EXISTS dosya_yuklemeler (
  id TEXT PRIMARY KEY, telefon TEXT NOT NULL, boyut INTEGER NOT NULL, olusma INTEGER NOT NULL
);
ALTER TABLE gorevler ADD COLUMN kutuphane TEXT;
ALTER TABLE gorevler ADD COLUMN ekip_imza TEXT;
ALTER TABLE gorevler ADD COLUMN model TEXT;
ALTER TABLE gorevler ADD COLUMN efor TEXT;
ALTER TABLE gorevler ADD COLUMN gerekenler TEXT;
ALTER TABLE gorevler ADD COLUMN rutin TEXT;
ALTER TABLE kutuphane ADD COLUMN ara TEXT;
ALTER TABLE oturumlar ADD COLUMN model TEXT;
-- goc-026-hesap.sql: hesap odaklı model. Yuva (cihaz satırı) = hesap × makine; arayüzde çalışan hesaptır.
CREATE TABLE IF NOT EXISTS hesaplar (id TEXT PRIMARY KEY, ad TEXT NOT NULL, tur TEXT NOT NULL, sira INTEGER NOT NULL DEFAULT 0, olusma INTEGER NOT NULL);
INSERT OR IGNORE INTO hesaplar (id, ad, tur, sira, olusma) VALUES ('gemini', 'Gemini', 'gemini', 9, unixepoch() * 1000);
ALTER TABLE cihazlar ADD COLUMN makine TEXT;
ALTER TABLE cihazlar ADD COLUMN hesap TEXT;
ALTER TABLE cihazlar ADD COLUMN bilgisayar TEXT;
ALTER TABLE gorevler ADD COLUMN hesap TEXT;
ALTER TABLE gorevler ADD COLUMN makine TEXT;
ALTER TABLE gorevler ADD COLUMN sabit INTEGER NOT NULL DEFAULT 0;
ALTER TABLE gorevler ADD COLUMN neden TEXT;
ALTER TABLE oturumlar ADD COLUMN hesap TEXT;
ALTER TABLE oturumlar ADD COLUMN devam TEXT;
-- goc-027-kullanici.sql: çok kullanıcı. Kişiler, kayıtların sahibi (boş = 'yerel') ve yuvanın yerel kullanıcısı.
CREATE TABLE IF NOT EXISTS kullanicilar (
  id TEXT PRIMARY KEY, ad TEXT NOT NULL UNIQUE, yonetici INTEGER NOT NULL DEFAULT 0,
  gorebilen TEXT, -- JSON: işlerimi salt okunur görebilen kullanıcılar
  olusma INTEGER NOT NULL
);
INSERT OR IGNORE INTO kullanicilar (id, ad, yonetici, olusma) VALUES ('yerel', 'Orhan', 1, unixepoch() * 1000);
ALTER TABLE telefonlar ADD COLUMN kullanici TEXT;
ALTER TABLE gorevler ADD COLUMN kullanici TEXT;
ALTER TABLE gorevler ADD COLUMN oturum TEXT;
ALTER TABLE oturumlar ADD COLUMN kullanici TEXT;
ALTER TABLE izinler ADD COLUMN kullanici TEXT;
ALTER TABLE komutlar ADD COLUMN kullanici TEXT;
ALTER TABLE mesajlar ADD COLUMN kullanici TEXT;
ALTER TABLE ekler ADD COLUMN kullanici TEXT;
ALTER TABLE erisim_istekleri ADD COLUMN kullanici TEXT;
ALTER TABLE rutinler ADD COLUMN kullanici TEXT;
ALTER TABLE kutuphane ADD COLUMN kullanici TEXT;
ALTER TABLE eslestirmeler ADD COLUMN kullanici TEXT;
ALTER TABLE abonelikler ADD COLUMN kullanici TEXT;
ALTER TABLE cihazlar ADD COLUMN yerel TEXT;
CREATE INDEX IF NOT EXISTS gorev_kullanici ON gorevler(kullanici, guncel);
CREATE INDEX IF NOT EXISTS oturum_kullanici ON oturumlar(kullanici, guncel);
CREATE INDEX IF NOT EXISTS gorev_oturum ON gorevler(oturum);
CREATE INDEX IF NOT EXISTS komut_oturum ON komutlar(oturum);
-- goc-030-masaustu-terminal.sql: Bridg3 masaüstünden uzak terminal (telefonlar.tur) ve masaüstünün ayrı eşleştirme kodu.
ALTER TABLE telefonlar ADD COLUMN tur TEXT NOT NULL DEFAULT 'telefon';
ALTER TABLE eslestirmeler ADD COLUMN tur TEXT NOT NULL DEFAULT 'telefon';
-- goc-031-dil.sql: telefonun arayüz dili (bildirim ve hata metinleri bu dilde, boş = 'tr').
ALTER TABLE telefonlar ADD COLUMN dil TEXT;
-- goc-032-guvenlik.sql: dosyaların sahibi (boş = 'yerel') ve sunucuda tüketilen imzalı niyetler (tekrar kullanılamaz).
ALTER TABLE dosyalar ADD COLUMN kullanici TEXT;
CREATE TABLE IF NOT EXISTS tuketilen_niyetler (id TEXT PRIMARY KEY, telefon TEXT NOT NULL, tur TEXT NOT NULL, zaman INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS tuketilen_zaman ON tuketilen_niyetler(zaman);
-- goc-033-istasyon.sql: istasyon özetleri (Mac okur ve yollar, telefon son bilinen değeri alır; src/istasyon.js).
CREATE TABLE IF NOT EXISTS istasyon_ozet (
  kullanici TEXT NOT NULL,
  ad TEXT NOT NULL,
  cihaz TEXT NOT NULL,
  klasor TEXT,
  oturum TEXT,
  ozet TEXT,
  zaman INTEGER,
  hata TEXT,
  guncel INTEGER NOT NULL,
  bildirilen TEXT,
  PRIMARY KEY (kullanici, ad)
);
-- goc-034-kutuphane-sahip.sql: kişi başı kütüphane (sahip ve paylasilan; ad benzersizliği kişi başına, tablo yeniden kurulur).
CREATE TABLE kutuphane_yeni (
  id TEXT PRIMARY KEY, kategori TEXT NOT NULL, ad TEXT NOT NULL, icerik TEXT NOT NULL,
  imza TEXT NOT NULL, kaynak TEXT NOT NULL, guncel INTEGER NOT NULL, ara TEXT,
  kullanici TEXT NOT NULL DEFAULT 'yerel', paylasilan INTEGER NOT NULL DEFAULT 0,
  UNIQUE (kullanici, kategori, ad)
);
INSERT INTO kutuphane_yeni (id, kategori, ad, icerik, imza, kaynak, guncel, ara, kullanici, paylasilan)
  SELECT id, kategori, ad, icerik, imza, kaynak, guncel, ara,
    CASE WHEN json_extract(imza, '$.tur') = 'telefon' THEN COALESCE(kullanici, 'yerel') ELSE 'yerel' END, 0 FROM kutuphane;
DROP TABLE kutuphane;
ALTER TABLE kutuphane_yeni RENAME TO kutuphane;
CREATE INDEX IF NOT EXISTS kutuphane_paylasilan ON kutuphane(paylasilan) WHERE paylasilan = 1;

-- goc-035-baglam.sql: oturumun bağlam boyutu (token), rengi ve önbellek bitişi. Mac bildirir (POST /gecmis/oturumlar, baglam dizisi),
-- telefon oturum satırında "182k" çipi olarak gösterir. Elle çalıştır: wrangler d1 execute <db> --remote --file=goc-035-baglam.sql
ALTER TABLE oturumlar ADD COLUMN baglam_token INTEGER;
ALTER TABLE oturumlar ADD COLUMN baglam_renk TEXT;
ALTER TABLE oturumlar ADD COLUMN baglam_bitis INTEGER;
ALTER TABLE oturumlar ADD COLUMN baglam_zaman INTEGER;
-- goc-036-gorev-kaynagi.sql: görevin hangi akıştan geldiği; havuz görevleri telefona push göndermez.
ALTER TABLE gorevler ADD COLUMN kaynak TEXT NOT NULL DEFAULT 'devir';
UPDATE gorevler SET kaynak = 'rutin' WHERE rutin IS NOT NULL;
-- goc-037-bildirim-merkezi.sql: bütün cihazlardan gelen bildirimler ve cihazlar arası okundu durumu.
CREATE TABLE IF NOT EXISTS bildirimler (
  id TEXT PRIMARY KEY,
  kullanici TEXT NOT NULL DEFAULT 'yerel',
  cihaz TEXT,
  tur TEXT NOT NULL,
  durum TEXT,
  baslik TEXT NOT NULL,
  govde TEXT,
  baslik_kod TEXT,
  govde_kod TEXT,
  oturum TEXT,
  gorev_id TEXT,
  izin_id TEXT,
  erisim_id TEXT,
  ozet_hash TEXT,
  okundu INTEGER NOT NULL DEFAULT 0,
  olusma INTEGER NOT NULL,
  guncel INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_bildirimler_kullanici_guncel ON bildirimler(kullanici, guncel DESC);

-- goc-037-pano.sql: Ortak pano (Mac ↔ Windows), kullanıcı başına son 20 uçtan uca şifreli pano öğesi.
CREATE TABLE IF NOT EXISTS pano (
  id TEXT PRIMARY KEY,
  cihaz TEXT NOT NULL,
  kullanici TEXT NOT NULL DEFAULT 'yerel',
  tur TEXT NOT NULL,
  mime TEXT,
  boyut INTEGER NOT NULL,
  ozet TEXT NOT NULL,
  imza TEXT NOT NULL,
  sifreli TEXT,
  telefon INTEGER NOT NULL DEFAULT 0,
  telefon_metin TEXT,
  zaman INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS pano_kullanici_zaman ON pano(kullanici, zaman DESC);

-- goc-038-oturum-esitleme.sql: kullanıcının oturum düzeni ve masaüstü tercihleri (cihazlar arası eşitleme).
CREATE TABLE IF NOT EXISTS kullanici_ayar (
  kullanici TEXT PRIMARY KEY,
  duzen TEXT,
  tercihler TEXT,
  guncel INTEGER NOT NULL
);

-- goc-039-devam.sql: "Kaldığın işler" kayıtları (devam notu, klasör, disk etiketi, kimin aldığı).
CREATE TABLE IF NOT EXISTS devam_kayit (
  oturum TEXT PRIMARY KEY,
  kullanici TEXT NOT NULL,
  cihaz TEXT NOT NULL,
  makine TEXT,
  baslik TEXT,
  cwd TEXT,
  disk TEXT,
  git TEXT,
  notu TEXT,
  jsonl INTEGER NOT NULL DEFAULT 0,
  ev TEXT,
  platform TEXT,
  zaman INTEGER NOT NULL,
  alan_cihaz TEXT,
  alma_zaman INTEGER,
  bitti INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS devam_kayit_kullanici_zaman ON devam_kayit(kullanici, zaman DESC);

-- goc-040-indeksler.sql: D1 tam tablo taramalarını önleyen eksik indeksler.
CREATE INDEX IF NOT EXISTS olay_zaman ON olaylar(zaman);
CREATE INDEX IF NOT EXISTS bildirim_izin ON bildirimler(izin_id) WHERE izin_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS bildirim_gorev ON bildirimler(gorev_id) WHERE gorev_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS bildirim_erisim ON bildirimler(erisim_id) WHERE erisim_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS abonelik_telefon ON abonelikler(telefon);

-- goc-041-havuz-sahip.sql: havuz sahipliği kirası (tek satır; sahip, bitiş, sürüm, devir isteği).
CREATE TABLE IF NOT EXISTS havuz_sahip (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  sahip TEXT NOT NULL,
  bitis INTEGER NOT NULL,
  surum INTEGER NOT NULL,
  istek TEXT,
  guncel INTEGER NOT NULL
);
INSERT OR IGNORE INTO havuz_sahip (id, sahip, bitis, surum, istek, guncel) VALUES (1, 'Mac', 0, 0, NULL, 0);

-- goc-042-havuz-kayit.sql: bekleyen ve süren havuz kayıtlarının kısa özeti (metin yok; metin Drive'da).
CREATE TABLE IF NOT EXISTS havuz_kayit (
  id TEXT PRIMARY KEY,
  baslik TEXT,
  durum TEXT NOT NULL,
  kime TEXT,
  isci TEXT,
  yuva TEXT,
  makine TEXT,
  gorev_id TEXT,
  oncelik INTEGER,
  kademe TEXT,
  dal TEXT,
  proje TEXT,
  eklenme TEXT,
  guncel INTEGER NOT NULL
);

-- goc-043-abonelik.sql: kural E1 (kendi kipi) abonelik hesabı başına eşzamanlı iş. Görevi başlatan işçinin abonelik
-- hesabı ('anthropic:claude', 'openai:codex', 'google:gemini'); API işçisi ve bizim kipi boş bırakır.
ALTER TABLE gorevler ADD COLUMN abonelik TEXT;
CREATE INDEX IF NOT EXISTS gorev_abonelik ON gorevler(abonelik, durum) WHERE abonelik IS NOT NULL;
