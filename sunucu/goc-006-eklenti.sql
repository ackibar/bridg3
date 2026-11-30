-- Mac'teki VS Code eklentilerinin (Önbellek Bekçisi, Claude Ekip) durumu, cihaz başına JSON.
CREATE TABLE IF NOT EXISTS eklenti (cihaz TEXT PRIMARY KEY, veri TEXT, guncel INTEGER);
-- Telefondan başlatılan oturumda Claude in Chrome bağlansın mı.
ALTER TABLE komutlar ADD COLUMN chrome INTEGER;
