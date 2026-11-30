-- goc-040-indeksler.sql: D1 tam tablo taramalarını önleyen eksik indeksler (olaylar.zaman, bildirimler, abonelikler.telefon).
-- Canlı D1'e uygulanmadı (kullanıcı onayı gerekli):
--   wrangler d1 execute cihaz-koprusu --remote --file=goc-040-indeksler.sql
CREATE INDEX IF NOT EXISTS olay_zaman ON olaylar(zaman);
CREATE INDEX IF NOT EXISTS bildirim_izin ON bildirimler(izin_id) WHERE izin_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS bildirim_gorev ON bildirimler(gorev_id) WHERE gorev_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS bildirim_erisim ON bildirimler(erisim_id) WHERE erisim_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS abonelik_telefon ON abonelikler(telefon);
