-- Uçtan uca imza: telefonun imza anahtarı; komut, mesaj ve izin kararlarının imzalı niyeti.
ALTER TABLE telefonlar ADD COLUMN imza_acik TEXT;
ALTER TABLE komutlar ADD COLUMN niyet TEXT;
ALTER TABLE komutlar ADD COLUMN imza TEXT;
ALTER TABLE mesajlar ADD COLUMN niyet TEXT;
ALTER TABLE mesajlar ADD COLUMN imza TEXT;
ALTER TABLE izinler ADD COLUMN niyet TEXT;
ALTER TABLE izinler ADD COLUMN imza TEXT;
