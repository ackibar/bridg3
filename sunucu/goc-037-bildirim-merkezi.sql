-- goc-037-bildirim-merkezi.sql: bütün cihazlardan gelen bildirimler ve cihazlar arası okundu durumu.
-- Elle çalıştır: wrangler d1 execute <db> --remote --file=goc-037-bildirim-merkezi.sql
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
