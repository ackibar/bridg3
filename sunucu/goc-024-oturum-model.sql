-- Oturumun Claude modeli ("claude-opus-5-5"): Mac servisi oturum dökümündeki message.model'den bildirir
-- (yerel/izleyici.js; POST /olay olay=model ve /gecmis/oturumlar). Telefon başlığında kısa adı görünür ("Mac · Opus").
ALTER TABLE oturumlar ADD COLUMN model TEXT;
