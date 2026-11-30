-- goc-042-havuz-kayit.sql: bekleyen ve süren havuz kayıtlarının özeti (src/havuz-kayit.js, belgeler/mac-kapali-devam.md adım 5).
-- Yalnız kısa alanlar; görev metni YOK (metin Drive'da Bridg3/<Kullanıcı>/havuz/<id>.txt).
-- Canlı D1'e uygulanmadı (kullanıcı yapar; tablo yokken uçlar 404 döner, yerel taraf sessizce atlar):
--   wrangler d1 execute cihaz-koprusu --remote --file=goc-042-havuz-kayit.sql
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
