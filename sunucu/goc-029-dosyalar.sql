-- Telefondan dosyalar (sunucu/src/dosyalar.js): makinenin izinli klasörlerinde göz atma, arama, dosya alma ve gönderme.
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
