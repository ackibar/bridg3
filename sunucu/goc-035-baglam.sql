-- goc-035-baglam.sql: oturumun bağlam boyutu (token), rengi ve önbellek bitişi. Mac bildirir (POST /gecmis/oturumlar, baglam dizisi),
-- telefon oturum satırında "182k" çipi olarak gösterir. Elle çalıştır: wrangler d1 execute <db> --remote --file=goc-035-baglam.sql
ALTER TABLE oturumlar ADD COLUMN baglam_token INTEGER;
ALTER TABLE oturumlar ADD COLUMN baglam_renk TEXT;
ALTER TABLE oturumlar ADD COLUMN baglam_bitis INTEGER;
ALTER TABLE oturumlar ADD COLUMN baglam_zaman INTEGER;
