-- Ortak pano (Mac ↔ Windows): aynı kullanıcının cihazları arasında uçtan uca şifreli pano geçmişi (son 20).
-- Küçük şifreli içerik (<= 64 KB) doğrudan sifreli sütununda, büyük içerik (<= 5 MB, ör. görsel) R2'de (pano/<id>) tutulur.
-- Elle çalıştır: wrangler d1 execute cihaz-koprusu --remote --file=goc-037-pano.sql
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
