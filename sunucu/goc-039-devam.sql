-- goc-039-devam.sql: "Kaldığın işler" kayıtları. Bir cihazda devam notu yazılınca kayıt buraya düşer; öbür cihaz (kaynak
-- cihaz kapalı olsa da) listeyi buradan okur. Notun tamamı ve oturum dökümü Google Drive'da (Bridg3/<Kullanıcı>/).
-- Elle çalıştır: wrangler d1 execute cihaz-koprusu --remote --file=goc-039-devam.sql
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
