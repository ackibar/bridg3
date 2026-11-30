-- Telefondan terminal (sunucu/src/terminal.js): imzalı komut makinede çalışır, çıktı canlı akar.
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
