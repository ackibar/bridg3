-- goc-041-havuz-sahip.sql: havuz sahipliği kirası (src/havuz-sahip.js, belgeler/mac-kapali-devam.md adım 3).
-- Tek satır: kirayı tutan makine, kira bitişi (ms), sürüm (her yazmada artar) ve devir isteği bayrağı.
-- Canlı D1'e uygulanmadı (kullanıcı yapar; tablo yokken uç 404 döner, yerel taraf sahip Mac sayar):
--   wrangler d1 execute cihaz-koprusu --remote --file=goc-041-havuz-sahip.sql
CREATE TABLE IF NOT EXISTS havuz_sahip (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  sahip TEXT NOT NULL,
  bitis INTEGER NOT NULL,
  surum INTEGER NOT NULL,
  istek TEXT,
  guncel INTEGER NOT NULL
);
INSERT OR IGNORE INTO havuz_sahip (id, sahip, bitis, surum, istek, guncel) VALUES (1, 'Mac', 0, 0, NULL, 0);
