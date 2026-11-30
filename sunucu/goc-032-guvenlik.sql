-- Güvenlik incelemesi (guvenlik-2). Yalnız ekleme var: eski kod yeni sütunu ve tabloyu görmez.
-- Dosyaların sahibi (index.js dosyaYukle, dosyaDogrudan): göndericinin kullanıcısı (görev ekiyse görevin sahibi), yoksa
-- gönderen yuvanın yerel kullanıcısı. Boş (NULL) = 'yerel' (göçten önceki kayıtlar). /durum ve GET /dosya/:id buna göre süzer.
ALTER TABLE dosyalar ADD COLUMN kullanici TEXT;
-- Sunucuda doğrudan tüketilen imzalı niyetler (cihazı at, rutin yaz/aç-kapat/sil/çalıştır; src/imza.js niyetTuket): aynı
-- niyet ikinci kez kullanılamaz. Niyet 10 dakika geçerlidir; kayıt bir gün sonra temizlenir (index.js temizle).
CREATE TABLE IF NOT EXISTS tuketilen_niyetler (id TEXT PRIMARY KEY, telefon TEXT NOT NULL, tur TEXT NOT NULL, zaman INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS tuketilen_zaman ON tuketilen_niyetler(zaman);
