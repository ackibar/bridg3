-- goc-043-abonelik.sql: kural E1 (kendi kipi) abonelik hesabı başına eşzamanlı iş. Görevi başlatan işçinin abonelik
-- hesabı ('anthropic:claude', 'openai:codex', 'google:gemini'); API işçisi ve bizim kipi boş bırakır.
ALTER TABLE gorevler ADD COLUMN abonelik TEXT;
CREATE INDEX IF NOT EXISTS gorev_abonelik ON gorevler(abonelik, durum) WHERE abonelik IS NOT NULL;
